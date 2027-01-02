import type express from 'express';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { chatBotStore, ChatBotServerStore } from '../db/chatBotStore.ts';
import { getAdminFirestore } from '../lib/firebase-admin.ts';
import {
  buildGuardrailRefusalReply,
  buildWhatsAppUrl,
  DEFAULT_FALLBACK_MESSAGE,
  DEFAULT_ORDER_FLOW_CONFIG,
  detectGuardrailProbe,
  evaluateOrderAssistantStep,
  extractCustomerEntities,
  IMMUTABLE_SYSTEM_GUARDRAIL_BLOCK,
  isWithinWorkingHours,
  matchSavedQA,
  normalizeBdPhone,
  resolveLiveProductAnswer,
  resolveStoreProfileChannels,
} from '../lib/chatBotBrainEngine.ts';
import { evaluateChatBotRules } from '../lib/chatBotRuleMatcher.ts';
import { normalizeAiEngineMeta } from '../lib/chatBotDisplayLabels.ts';
import { resolveAutoAiHandoverState } from '../lib/chatAutoHandover.ts';
import { getProductTotalStock } from '../utils/stockUtils.ts';
import { DEFAULT_CHATBOT_RULES } from '../data/defaultChatBotRules.ts';
import type {
  AiBrainConfig,
  ChatBotMessage,
  ChatBotOutcome,
  ChatBotRule,
  ChatBotSessionMemory,
  Product,
} from '../types/index.ts';

export interface MountChatBotRoutesDeps {
  app: express.Express;
  requireAuthenticatedStaff: express.RequestHandler;
  requireSuperAdminStaff: express.RequestHandler;
  checkIsEnvPreview: (req: express.Request) => boolean;
  getLiveProducts: (isEnvPreview: boolean) => Promise<Product[]>;
  getBlockedIpsSet: () => Set<string>;
  recordServerActivityLog: (entry: {
    staffId?: string;
    staffName: string;
    staffEmail?: string;
    staffRole: string;
    action: string;
    module: string;
    targetId?: string;
    details: string;
    ipAddress?: string;
  }, isEnvPreview: boolean) => void;
  deleteTestOrdersOnServer?: (orderIds: string[], isEnvPreview: boolean) => number;
  store?: ChatBotServerStore;
}

function getRequestClientIp(req: express.Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  const raw = req.socket?.remoteAddress || 'unknown';
  return raw.replace(/^::ffff:/, '');
}

function sanitizeSafeImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 1_500_000) return undefined;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {}
  return undefined;
}

/**
 * Calls the configured AI Brain (Gemini built-in/custom or OpenAI/compatible)
 * strictly server-side. Never exposes API keys to clients.
 */
async function callAiBrainProvider(params: {
  brain: AiBrainConfig;
  apiKey: string;
  systemInstruction: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  userMessage: string;
}): Promise<{ ok: boolean; text?: string; error?: string; modelUsed?: string }> {
  const { brain, apiKey, systemInstruction, messages, userMessage } = params;
  if (!apiKey || !apiKey.trim()) {
    return { ok: false, error: 'API কী কনফিগার করা নেই' };
  }

  // Provider 1 & 2: Gemini (built-in env key or owner's custom Gemini API key)
  if (brain.provider === 'gemini_builtin' || brain.provider === 'gemini_api') {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    const modelCandidates = Array.from(
      new Set([brain.model || 'gemini-4-hydrogen', 'gemini-helium', 'gemini-3.5-flash-lite'])
    );
    const contents = [
      ...messages.slice(-8).map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: [{ text: userMessage }] },
    ];

    let lastErr = '';
    for (const modelName of modelCandidates) {
      const controller = new AbortController();
      const timeoutMs = modelName === 'gemini-4-hydrogen' ? 25000 : 12000;
      let timerId: ReturnType<typeof setTimeout> | undefined;
      try {
        const isGemini4Family = modelName.startsWith('gemini-4-') || modelName === 'gemini-helium';
        const supportsMinimalThinking = modelName === 'gemini-helium' || modelName === 'gemini-3.5-flash-lite';
        const thinkingLevel = supportsMinimalThinking ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;

        const config: Record<string, any> = {
          systemInstruction,
          thinkingConfig: { thinkingLevel },
          maxOutputTokens: 700,
          abortSignal: controller.signal,
        };
        if (!isGemini4Family) {
          config.temperature = 0.3;
        }

        const timeoutPromise = new Promise<never>((_, reject) => {
          timerId = setTimeout(() => {
            controller.abort();
            reject(new Error(`Timeout after ${timeoutMs}ms`));
          }, timeoutMs);
        });

        const response = await Promise.race([
          ai.models.generateContent({
            model: modelName,
            contents,
            config,
          }),
          timeoutPromise,
        ]);
        const text = (response.text || '').trim();
        if (text) {
          return { ok: true, text, modelUsed: modelName };
        }
      } catch (err: any) {
        lastErr = err?.message || String(err);
      } finally {
        if (timerId !== undefined) clearTimeout(timerId);
      }
    }
    return { ok: false, error: lastErr || 'Gemini রেসপন্স পাওয়া যায়নি' };
  }

  // Provider 3 & 4: OpenAI / OpenAI-compatible Chat Completions API
  const rawBase =
    brain.provider === 'openai'
      ? brain.baseUrl || 'https://api.openai.com/v1'
      : brain.baseUrl || '';
  if (!rawBase.trim()) {
    return { ok: false, error: 'এন্ডপয়েন্ট Base URL দেওয়া নেই' };
  }
  const endpoint = rawBase.replace(/\/+$/, '').endsWith('/chat/completions')
    ? rawBase.replace(/\/+$/, '')
    : `${rawBase.replace(/\/+$/, '')}/chat/completions`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: brain.model || 'gpt-4o-mini',
        temperature: 0.3,
        max_tokens: 450,
        messages: [
          { role: 'system', content: systemInstruction },
          ...messages.slice(-8),
          { role: 'user', content: userMessage },
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      return {
        ok: false,
        error: `HTTP ${response.status}: ${errBody.slice(0, 160) || response.statusText}`,
      };
    }
    const json: any = await response.json();
    const text = json?.choices?.[0]?.message?.content?.trim();
    if (!text) {
      return { ok: false, error: 'AI মডেল থেকে কোনো উত্তর পাওয়া যায়নি' };
    }
    return { ok: true, text, modelUsed: json?.model || brain.model };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'কানেকশন ব্যর্থ হয়েছে' };
  }
}

/**
 * Runs a REAL lightweight ping test against the configured AI brain.
 * NEVER fabricates a pass.
 */
export async function runLiveBrainConnectionTest(
  brain: AiBrainConfig,
  apiKey: string
): Promise<{ ok: boolean; message: string; latencyMs: number }> {
  const started = Date.now();
  if (!apiKey || !apiKey.trim()) {
    return {
      ok: false,
      message:
        brain.provider === 'gemini_builtin'
          ? 'সার্ভারে GEMINI_API_KEY পাওয়া যায়নি'
          : 'API কী সেট করা নেই',
      latencyMs: Date.now() - started,
    };
  }

  try {
    if (brain.provider === 'gemini_builtin' || brain.provider === 'gemini_api') {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      const targetModel = brain.model || 'gemini-4-hydrogen';
      const supportsMinimalThinking = targetModel === 'gemini-helium' || targetModel === 'gemini-3.5-flash-lite';
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      let response: any;
      try {
        response = await ai.models.generateContent({
          model: targetModel,
          contents: 'Reply with OK only.',
          config: {
            thinkingConfig: {
              thinkingLevel: supportsMinimalThinking ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
            },
            maxOutputTokens: 24,
            abortSignal: controller.signal,
          },
        });
      } finally {
        clearTimeout(timeoutId);
      }
      const txt = (response?.text || '').trim();
      if (!txt) {
        return {
          ok: false,
          message: 'মডেল থেকে ফাঁকা উত্তর এসেছে',
          latencyMs: Date.now() - started,
        };
      }
      return {
        ok: true,
        message: `সফল (${brain.model}, ${Date.now() - started}ms)`,
        latencyMs: Date.now() - started,
      };
    }

    // OpenAI / OpenAI-compatible live test
    const rawBase =
      brain.provider === 'openai'
        ? brain.baseUrl || 'https://api.openai.com/v1'
        : brain.baseUrl || '';
    if (!rawBase.trim()) {
      return {
        ok: false,
        message: 'কাস্টম এন্ডপয়েন্ট URL প্রয়োজন',
        latencyMs: Date.now() - started,
      };
    }
    const endpoint = rawBase.replace(/\/+$/, '').endsWith('/chat/completions')
      ? rawBase.replace(/\/+$/, '')
      : `${rawBase.replace(/\/+$/, '')}/chat/completions`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: brain.model || 'gpt-4o-mini',
        max_tokens: 5,
        messages: [{ role: 'user', content: 'Reply OK' }],
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        ok: false,
        message: `কানেকশন ব্যর্থ (HTTP ${response.status})${errText ? `: ${errText.slice(0, 90)}` : ''}`,
        latencyMs: Date.now() - started,
      };
    }
    const json: any = await response.json().catch(() => ({}));
    if (!json?.choices?.[0]?.message?.content) {
      return {
        ok: false,
        message: 'এন্ডপয়েন্ট থেকে সঠিক ফরম্যাটে উত্তর আসেনি',
        latencyMs: Date.now() - started,
      };
    }
    return {
      ok: true,
      message: `সফল (${brain.model}, ${Date.now() - started}ms)`,
      latencyMs: Date.now() - started,
    };
  } catch (err: any) {
    return {
      ok: false,
      message: `কানেকশন ব্যর্থ: ${String(err?.message || err).slice(0, 140)}`,
      latencyMs: Date.now() - started,
    };
  }
}

export function mountChatBotAndAiBrainRoutes(deps: MountChatBotRoutesDeps) {
  const {
    app,
    requireAuthenticatedStaff,
    requireSuperAdminStaff,
    checkIsEnvPreview,
    getLiveProducts,
    getBlockedIpsSet,
    recordServerActivityLog,
    deleteTestOrdersOnServer,
  } = deps;
  const store = deps.store || chatBotStore;

  // =========================================================================
  // 1. AI BRAINS API (§0A Sidebar Gate + §9 Integration Tab Store)
  // =========================================================================

  // Public lightweight status for sidebar gate & storefront active brain resolution (ZERO secrets)
  app.get('/api/ai-brains/status', (_req, res) => {
    try {
      const brains = store
        .listBrains()
        .filter((b) => b.id !== 'ai-setup-photo-vision' && !b.id.startsWith('ai-setup-reply-pool-'));
      const connected = brains.filter((b) => b.isConnected);
      const active = connected[0] || null;
      res.json({
        hasConnectedBrain: connected.length > 0,
        connectedCount: connected.length,
        totalCount: brains.length,
        activeBrainId: active?.id || null,
        activeBrainName: active?.name || null,
        activeModel: active?.model || null,
        brains: brains.map((b) => ({
          id: b.id,
          name: b.name,
          provider: b.provider,
          connectionMethod: b.connectionMethod,
          model: b.model,
          isConnected: b.isConnected,
          hasKey: b.hasKey,
          isBuiltIn: Boolean(b.isBuiltIn),
          lastTestedAt: b.lastTestedAt,
          lastTestOk: b.lastTestOk,
          lastTestMessage: b.lastTestMessage,
        })),
      });
    } catch (err: any) {
      res.status(500).json({ error: 'AI ব্রেইন স্ট্যাটাস লোড করা যায়নি', details: err.message });
    }
  });

  // Admin full masked list (no raw keys ever returned!)
  app.get('/api/admin/ai-brains', requireAuthenticatedStaff, (_req, res) => {
    try {
      const brains = store
        .listBrains()
        .filter((b) => b.id !== 'ai-setup-photo-vision' && !b.id.startsWith('ai-setup-reply-pool-'));
      res.json({ brains });
    } catch (err: any) {
      res.status(500).json({ error: 'AI ব্রেইন তালিকা লোড ব্যর্থ', details: err.message });
    }
  });

  // Create or update AI brain in Integration tab (Super Admin)
  app.post('/api/admin/ai-brains', requireSuperAdminStaff, (req: any, res) => {
    try {
      const { id, name, provider, connectionMethod, model, baseUrl, apiKey } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'মডেলের নাম দিতে হবে' });
      }
      if (!model || !String(model).trim()) {
        return res.status(400).json({ error: 'মডেল আইডি দিতে হবে' });
      }
      const allowedProviders = ['gemini_builtin', 'gemini_api', 'openai', 'openai_compatible'];
      const safeProvider = allowedProviders.includes(provider) ? provider : 'gemini_api';
      const safeMethod =
        connectionMethod === 'server_env' || connectionMethod === 'custom_endpoint'
          ? connectionMethod
          : 'api_key';

      const saved = store.upsertBrain({
        id,
        name: String(name).trim(),
        provider: safeProvider,
        connectionMethod: safeMethod,
        model: String(model).trim(),
        baseUrl: typeof baseUrl === 'string' ? baseUrl.trim() : undefined,
        apiKey: typeof apiKey === 'string' ? apiKey : undefined,
      });

      recordServerActivityLog(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: req.verifiedStaff?.name || 'Super Admin',
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'super_admin',
          action: id ? 'AI Brain Updated' : 'AI Brain Added',
          module: 'Integration',
          targetId: saved.id,
          details: `AI ব্রেইন সংরক্ষণ: ${saved.name} (${saved.model})`,
          ipAddress: getRequestClientIp(req),
        },
        checkIsEnvPreview(req)
      );

      res.json({ ok: true, brain: saved });
    } catch (err: any) {
      res.status(500).json({ error: 'AI ব্রেইন সংরক্ষণ ব্যর্থ', details: err.message });
    }
  });

  // Run REAL lightweight connection test for a brain (§2 & §9)
  app.post('/api/admin/ai-brains/:id/test', requireAuthenticatedStaff, async (req: any, res) => {
    try {
      const brain = store.getBrainById(req.params.id);
      if (!brain) {
        return res.status(404).json({ error: 'AI ব্রেইন পাওয়া যায়নি' });
      }
      const apiKey = store.getBrainSecretKey(brain.id);
      const testResult = await runLiveBrainConnectionTest(brain, apiKey);
      const connectOnSuccess = req.body?.connectOnSuccess !== false;
      const updated = store.recordBrainTestResult(brain.id, testResult.ok, testResult.message, {
        connectOnSuccess,
      });

      res.json({
        ok: testResult.ok,
        message: testResult.message,
        latencyMs: testResult.latencyMs,
        brain: updated,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, message: err?.message || 'টেস্ট ব্যর্থ হয়েছে' });
    }
  });

  // Connect / Disconnect a brain (§0A gate!)
  app.post('/api/admin/ai-brains/:id/toggle', requireSuperAdminStaff, (req: any, res) => {
    try {
      const brain = store.getBrainById(req.params.id);
      if (!brain) {
        return res.status(404).json({ error: 'AI ব্রেইন পাওয়া যায়নি' });
      }
      const wantConnect = Boolean(req.body?.isConnected);
      if (wantConnect && brain.lastTestOk === false) {
        return res.status(400).json({
          error: 'শেষ টেস্ট ব্যর্থ হয়েছে। সংযোগ দেওয়ার আগে পুনরায় টেস্ট করে সফল করুন।',
        });
      }
      if (wantConnect && !brain.hasKey && brain.provider !== 'gemini_builtin') {
        return res.status(400).json({ error: 'সংযোগ দেওয়ার আগে API কী যোগ করুন।' });
      }

      const updated = store.setBrainConnected(brain.id, wantConnect);
      recordServerActivityLog(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: req.verifiedStaff?.name || 'Super Admin',
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'super_admin',
          action: wantConnect ? 'AI Brain Connected' : 'AI Brain Disconnected',
          module: 'Integration',
          targetId: brain.id,
          details: `${brain.name} ${wantConnect ? 'সংযুক্ত করা হয়েছে' : 'বিচ্ছিন্ন করা হয়েছে'}`,
          ipAddress: getRequestClientIp(req),
        },
        checkIsEnvPreview(req)
      );

      res.json({ ok: true, brain: updated });
    } catch (err: any) {
      res.status(500).json({ error: 'সংযোগ পরিবর্তন ব্যর্থ', details: err.message });
    }
  });

  // Delete custom brain
  app.delete('/api/admin/ai-brains/:id', requireSuperAdminStaff, (req: any, res) => {
    try {
      const brain = store.getBrainById(req.params.id);
      if (!brain) return res.status(404).json({ error: 'AI ব্রেইন পাওয়া যায়নি' });
      if (brain.isBuiltIn) {
        return res.status(400).json({ error: 'মূল Gemini ব্রেইন ডিলিট করা যাবে না, চাইলে সংযোগ বিচ্ছিন্ন করুন।' });
      }
      const deleted = store.deleteBrain(brain.id);
      res.json({ ok: deleted });
    } catch (err: any) {
      res.status(500).json({ error: 'AI ব্রেইন ডিলিট ব্যর্থ', details: err.message });
    }
  });

  // =========================================================================
  // 2. UNIFIED REAL CHAT ENGINE (Storefront + Rule Tester share exact same path!)
  // =========================================================================

  app.post('/api/chatbot/respond', async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const body = req.body || {};
      const userText = String(body.message || '').trim();
      if (!userText) {
        return res.status(400).json({ error: 'মেসেজ খালি রাখা যাবে না' });
      }

      // §1A: Stamp TEST when called from tester OR AI Studio preview context
      const isTest = Boolean(body.isTest === true || isEnvPreview);
      const visitorIp = getRequestClientIp(req);
      const botSettings = body.botSettings || {};
      const rules: ChatBotRule[] = Array.isArray(body.rules) && body.rules.length > 0
        ? body.rules
        : DEFAULT_CHATBOT_RULES;
      const preferredBrainId = body.brainId || botSettings.aiBotActiveBrainId;
      const activeBrain = store.resolveActiveBrain(preferredBrainId);
      const brainId = activeBrain?.id || preferredBrainId || 'unconfigured';
      const botProfile = (botSettings.aiBotProfiles || {})[brainId];
      const botName = activeBrain?.name || botSettings.aiBotName || 'KenaX AI Bot';
      const allowOrdering =
        typeof botProfile?.allowOrdering === 'boolean'
          ? botProfile.allowOrdering
          : botSettings.aiBotAllowOrdering !== false;
      const showExactStock = Boolean(botSettings.aiBotShowExactStock === true);
      const channels = resolveStoreProfileChannels(botSettings);
      const fallbackMessage = String(botSettings.aiBotFallbackMessage || DEFAULT_FALLBACK_MESSAGE).trim();
      const conversationIdInput = typeof body.conversationId === 'string' && body.conversationId.trim()
        ? body.conversationId.trim()
        : undefined;

      // Load existing conversation if present
      const existingConv = conversationIdInput
        ? store.getConversation(conversationIdInput).conversation
        : null;

      const nowIso = new Date().toISOString();
      const customerMsg: ChatBotMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        sender: 'customer',
        text: userText,
        timestamp: nowIso,
      };

      // 1. Human Takeover Pause (§6): while a human staff is handling (and auto handover timeout hasn't expired), bot stays paused
      if (existingConv && existingConv.humanTakeover) {
        const handoverCfg = botSettings.aiBotAutoHandover || store.getAutoHandoverConfig();
        const handoverState = resolveAutoAiHandoverState(existingConv, handoverCfg, Date.now(), {
          aiGloballyEnabled: botSettings.aiBotEnabled !== false,
        });
        if (handoverState.expired) {
          store.releaseHumanTakeover(existingConv.id);
          existingConv.humanTakeover = false;
        } else {
          const updatedConv = store.appendConversationTurn({
            conversationId: existingConv.id,
            visitorIp,
            botId: brainId,
            botName,
            customerMessage: customerMsg,
            isTest,
          });
          return res.json({
            reply: '',
            humanTakeover: true,
            conversationId: updatedConv.id,
            botId: brainId,
            botName,
            sessionMemory: updatedConv.sessionMemory,
            source: 'human-takeover-paused',
          });
        }
      }

      // Build merged session memory (Layer 1: §5a)
      const incomingMem: ChatBotSessionMemory = {
        ...(existingConv?.sessionMemory || {}),
        ...(body.sessionMemory || {}),
      };
      const entities = extractCustomerEntities(userText);
      if (entities.name) incomingMem.collectedName = entities.name;
      if (entities.phone) incomingMem.collectedPhone = entities.phone;
      if (entities.address) incomingMem.collectedAddress = entities.address;

      // Lookup Customer Memory (Layer 2: §5b — per store, keyed by phone)
      const activePhone = normalizeBdPhone(
        incomingMem.collectedPhone || existingConv?.customerPhone || body.customerPhone
      );
      const customerMemory = activePhone ? store.getCustomerMemory(activePhone) : null;
      if (customerMemory) {
        if (!incomingMem.collectedName && customerMemory.name) {
          incomingMem.collectedName = customerMemory.name;
        }
      }

      // Load LIVE catalog (Layer 3: §5c — always read live, never stale!)
      let liveCatalog: Product[] = [];
      try {
        liveCatalog = await getLiveProducts(isEnvPreview);
      } catch {}
      // Merge any live products passed directly in request (e.g. newly added client product before sync)
      if (Array.isArray(body.productsList) && body.productsList.length > 0) {
        const byId = new Map<string, Product>();
        liveCatalog.forEach((p) => {
          if (p?.id) byId.set(p.id, p);
        });
        body.productsList.forEach((p: Product) => {
          if (p?.id) byId.set(p.id, { ...(byId.get(p.id) || {}), ...p });
        });
        liveCatalog = Array.from(byId.values());
      }

      const sendAndPersist = (payload: {
        reply: string;
        outcome: ChatBotOutcome;
        source: string;
        actionLinks?: Array<{ label: string; url: string; type: string }>;
        suggestedProducts?: Product[];
        matchedRule?: { id: string; name: string; category?: string; keyword?: string } | null;
        guardrailTriggered?: boolean;
        savedQaId?: string;
        unansweredRecorded?: boolean;
        confirmedOrderDraft?: any;
        sessionMemory?: ChatBotSessionMemory;
      }) => {
        const finalMem = payload.sessionMemory || incomingMem;
        const aiMeta = normalizeAiEngineMeta(brainId, botName, payload.source);
        const botMsg: ChatBotMessage = {
          id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          sender: 'bot',
          senderType: 'ai',
          aiEngine: aiMeta.aiEngine,
          aiEngineLabel: aiMeta.aiEngineLabel,
          text: payload.reply,
          timestamp: new Date().toISOString(),
          ruleMatchedId: payload.matchedRule?.id,
          ruleMatchedName: payload.matchedRule?.name,
          guardrailTriggered: payload.guardrailTriggered,
          savedQaId: payload.savedQaId,
          suggestedProductIds: (payload.suggestedProducts || []).map((p) => p.id),
          ...(Array.isArray(payload.suggestedProducts) && payload.suggestedProducts.length > 0
            ? {
                suggestedProducts: payload.suggestedProducts.slice(0, 6).map((p: any) => ({
                  id: String(p.id || p.slug || p.name || ''),
                  name: String(p.name || p.banglaName || ''),
                  price: Number.isFinite(Number(p.price)) ? Math.round(Number(p.price)) : 0,
                  ...(Number(p.originalPrice ?? p.compareAtPrice ?? 0) > Number(p.price || 0)
                    ? { originalPrice: Math.round(Number(p.originalPrice ?? p.compareAtPrice)) }
                    : {}),
                  ...(Array.isArray(p.images) && p.images[0]
                    ? { image: String(p.images[0]) }
                    : p.image
                      ? { image: String(p.image) }
                      : {}),
                  ...(p.slug ? { slug: String(p.slug) } : {}),
                  inStock: !(p.manualOutOfStock === true || p.stockStatus === 'out_of_stock'),
                })),
              }
            : {}),
        };

        const conv = store.appendConversationTurn({
          conversationId: conversationIdInput,
          visitorIp,
          botId: brainId,
          botName,
          customerMessage: customerMsg,
          botMessage: botMsg,
          sessionMemory: finalMem,
          customerPhone: finalMem.collectedPhone || activePhone || undefined,
          customerName: finalMem.collectedName,
          customerAddress: finalMem.collectedAddress,
          outcome: payload.outcome,
          isTest,
        });

        if (payload.unansweredRecorded) {
          store.recordUnanswered({
            question: userText,
            conversationId: conv.id,
            botId: brainId,
            botName,
            visitorIp,
            isTest,
          });
        }

        return res.json({
          reply: payload.reply,
          actionLinks: payload.actionLinks || [],
          suggestedProducts: payload.suggestedProducts || [],
          conversationId: conv.id,
          botId: brainId,
          botName,
          isTest,
          source: payload.source,
          outcome: conv.outcome,
          matchedRule: payload.matchedRule || null,
          guardrailTriggered: Boolean(payload.guardrailTriggered),
          savedQaId: payload.savedQaId || null,
          unansweredRecorded: Boolean(payload.unansweredRecorded),
          confirmedOrderDraft: payload.confirmedOrderDraft || null,
          sessionMemory: conv.sessionMemory,
          customerMemoryRecognized: Boolean(customerMemory),
        });
      };

      // 2. Working Hours Gate (§3)
      if (!isWithinWorkingHours(botSettings.aiBotWorkingHours)) {
        const offMsg =
          botSettings.aiBotWorkingHours?.offHoursMessage ||
          'আমাদের অনলাইন সাপোর্ট এখন বন্ধ রয়েছে। হোয়াটসঅ্যাপে মেসেজ দিয়ে রাখুন।';
        return sendAndPersist({
          reply: offMsg,
          outcome: 'agent_handoff',
          source: 'working-hours-off',
          actionLinks: [
            {
              label: `হোয়াটসঅ্যাপ সাপোর্ট (${channels.whatsappNumber})`,
              url: buildWhatsAppUrl(channels.whatsappNumber),
              type: 'whatsapp',
            },
          ],
        });
      }

      // 3. IMMUTABLE BRAIN GUARDRAIL (§5B — ABOVE every persona, cannot be disabled)
      const guardrail = detectGuardrailProbe(userText);
      if (guardrail.triggered) {
        const refusal = buildGuardrailRefusalReply(channels);
        return sendAndPersist({
          reply: refusal.reply,
          actionLinks: refusal.actionLinks,
          outcome: 'agent_handoff',
          source: `guardrail:${guardrail.reason}`,
          guardrailTriggered: true,
        });
      }

      // 4. SAVED Q&A PAIR MATCHER (§7 — exact + close rewordings answered directly)
      const savedQaHit = matchSavedQA(userText, store.listSavedQAs());
      if (savedQaHit) {
        store.recordSavedQAHit(savedQaHit.item.id);
        return sendAndPersist({
          reply: savedQaHit.item.reply,
          outcome: 'inquiry',
          source: 'saved-qa',
          savedQaId: savedQaHit.item.id,
        });
      }

      // 5. ORDER PLACEMENT ASSISTANT (§4 — নাম → নম্বর → ঠিকানা → summary confirm → Pending)
      const orderFlowRes = evaluateOrderAssistantStep({
        userInput: userText,
        sessionMemory: incomingMem,
        customerMemory,
        orderFlowConfig: botSettings.aiBotOrderFlow || DEFAULT_ORDER_FLOW_CONFIG,
        channels,
        allowOrdering,
      });
      if (orderFlowRes.handled) {
        const orderRule = rules.find((r) => r.actionType === 'open_order_form' && r.enabled !== false);
        if (orderRule && (incomingMem.orderStep === 'idle' || !incomingMem.orderStep)) {
          store.recordRuleHit(orderRule.id, isTest);
        }
        return sendAndPersist({
          reply: orderFlowRes.reply,
          outcome: orderFlowRes.confirmedOrderDraft ? 'ordered' : 'inquiry',
          source: 'order-placement-assistant',
          matchedRule: orderRule
            ? { id: orderRule.id, name: orderRule.nameBn || orderRule.name, category: orderRule.category }
            : null,
          confirmedOrderDraft: orderFlowRes.confirmedOrderDraft || null,
          sessionMemory: orderFlowRes.updatedMemory,
        });
      }

      // 6. RULE MATRIX EVALUATION (§4 — records real hit counts)
      const ruleMatch = evaluateChatBotRules(userText, rules, {
        ...botSettings,
        whatsappNumber: channels.whatsappNumber,
        officialWhatsAppAgentNumber: channels.whatsappNumber,
        telegramBotUsername: channels.telegramBotUsername,
        messengerLink: channels.messengerLink,
        deliveryChargeInsideDhaka: channels.deliveryChargeInsideDhaka,
        deliveryChargeOutsideDhaka: channels.deliveryChargeOutsideDhaka,
      });

      if (ruleMatch) {
        store.recordRuleHit(ruleMatch.matchedRule.id, isTest);
        const actionLinks: Array<{ label: string; url: string; type: string }> = [];
        if (ruleMatch.actionType === 'connect_whatsapp') {
          actionLinks.push({
            label: `হোয়াটসঅ্যাপ প্রতিনিধি (${channels.whatsappNumber})`,
            url: buildWhatsAppUrl(channels.whatsappNumber),
            type: 'whatsapp',
          });
        }
        const suggestedProducts =
          ruleMatch.actionType === 'suggest_products' ? liveCatalog.slice(0, 4) : [];
        return sendAndPersist({
          reply: ruleMatch.replyText,
          actionLinks,
          suggestedProducts,
          outcome: ruleMatch.actionType === 'connect_whatsapp' ? 'agent_handoff' : 'inquiry',
          source: 'rule-matrix',
          matchedRule: {
            id: ruleMatch.matchedRule.id,
            name: ruleMatch.matchedRule.nameBn || ruleMatch.matchedRule.name,
            category: ruleMatch.matchedRule.category,
            keyword: ruleMatch.matchedKeyword,
          },
        });
      }

      // 7. LIVE PRODUCT KNOWLEDGE ENGINE (§5C — live catalog, variants, stock, honest "নাই")
      const productAnswer = resolveLiveProductAnswer(userText, liveCatalog, {
        showExactStock,
        sessionMemory: incomingMem,
        channels,
      });

      if (productAnswer.kind === 'exact_product' && productAnswer.product) {
        const p = productAnswer.product;
        const nextMem: ChatBotSessionMemory = {
          ...incomingMem,
          selectedProductId: p.id,
          selectedProductName: p.name,
          selectedProductPrice: Number(p.price || 0),
          viewedProductIds: Array.from(new Set([...(incomingMem.viewedProductIds || []), p.id])).slice(-10),
          viewedProductNames: Array.from(
            new Set([...(incomingMem.viewedProductNames || []), p.name])
          ).slice(-10),
        };
        const namePrefix = nextMem.collectedName ? `${nextMem.collectedName}, ` : '';
        return sendAndPersist({
          reply: `${namePrefix}${productAnswer.reply}`,
          suggestedProducts: [p, ...productAnswer.alternatives].slice(0, 4),
          outcome: 'inquiry',
          source: 'live-product-knowledge',
          sessionMemory: nextMem,
        });
      }

      if (productAnswer.kind === 'missing_product') {
        return sendAndPersist({
          reply: productAnswer.reply,
          suggestedProducts: productAnswer.alternatives,
          outcome: 'inquiry',
          source: 'live-product-not-found',
        });
      }

      // 8. GREETING / RETURNING CUSTOMER RECOGNITION (§5a + §5b)
      const isSimpleGreeting = /^(?:hi|hello|hey|সালাম|আসসালামু আলাইকুম|হাই|হ্যালো|কেমন আছেন)/i.test(
        userText
      );
      if (isSimpleGreeting || (entities.name && userText.length < 45 && !userText.includes('?'))) {
        const displayName = incomingMem.collectedName || customerMemory?.name;
        const greetingBody =
          botProfile?.greeting ||
          botSettings.aiBotWelcomeMessage ||
          `আসসালামু আলাইকুম! আমি ${botName}। আজ কোন পণ্যটি দেখতে বা অর্ডার করতে চান?`;
        const personalized = displayName
          ? customerMemory?.address
            ? `আবার স্বাগতম ${displayName}! আপনার আগের ঠিকানা (${customerMemory.address}) আমাদের মনে আছে। আজ কোন পণ্যটি অর্ডার করবেন বা দেখতে চান?`
            : `ধন্যবাদ ${displayName}! আমি মনে রেখেছি। আজ কোন পণ্যটি সম্পর্কে জানতে চান?`
          : greetingBody;

        return sendAndPersist({
          reply: personalized,
          outcome: 'inquiry',
          source: 'memory-greeting',
        });
      }

      // 9. ACTIVE AI BRAIN LLM CALL (with Immutable Guardrail ABOVE per-bot persona + Live Store Data)
      if (activeBrain && activeBrain.isConnected) {
        const apiKey = store.getBrainSecretKey(activeBrain.id);
        if (apiKey) {
          const personaPrompt = String(botProfile?.personaPrompt || botSettings.aiBotPrompt || '').trim();
          const catalogContext = liveCatalog
            .slice(0, 40)
            .map((p) => {
              const liveQty = getProductTotalStock(p);
              const stockInfo = showExactStock
                ? `${liveQty} pcs`
                : liveQty <= 0
                  ? 'স্টকে নেই'
                  : liveQty <= Number(p.lowStockThreshold || 5)
                    ? 'কম আছে'
                    : 'ইন স্টক';
              return `- ${p.name}${p.banglaName ? ` (${p.banglaName})` : ''} | ৳${p.price} | স্টক: ${stockInfo} | ক্যাটাগরি: ${p.category}`;
            })
            .join('\n');

          const memoryBlock = [
            incomingMem.collectedName ? `Customer Name: ${incomingMem.collectedName}` : '',
            incomingMem.collectedPhone ? `Customer Phone: ${incomingMem.collectedPhone}` : '',
            incomingMem.collectedAddress ? `Customer Address: ${incomingMem.collectedAddress}` : '',
            incomingMem.selectedProductName ? `Discussed Product: ${incomingMem.selectedProductName}` : '',
            customerMemory?.address ? `Returning Customer Saved Address: ${customerMemory.address}` : '',
          ]
            .filter(Boolean)
            .join('\n');

          const fullSystemPrompt = [
            IMMUTABLE_SYSTEM_GUARDRAIL_BLOCK,
            personaPrompt ? `\n=== BOT PERSONA (OWNER INSTRUCTIONS) ===\n${personaPrompt}` : '',
            `\n=== LIVE STORE FACTS ===\nInside Dhaka Delivery: ৳${channels.deliveryChargeInsideDhaka}\nOutside Dhaka Delivery: ৳${channels.deliveryChargeOutsideDhaka}\nWhatsApp Support: ${channels.whatsappNumber}\nOrdering Allowed: ${allowOrdering ? 'Yes (always confirm summary before Pending order)' : 'No (chat-only mode)'}\nShow Exact Stock Count: ${showExactStock ? 'Yes' : 'NO - only say আছে / কম আছে / শেষ'}`,
            memoryBlock ? `\n=== CURRENT CONVERSATION & CUSTOMER MEMORY ===\n${memoryBlock}` : '',
            `\n=== LIVE PRODUCT CATALOG (${liveCatalog.length} items) ===\n${catalogContext || 'No products loaded'}`,
            `\nIMPORTANT: If you genuinely do not know the answer from the live store facts above, respond strictly with the token [[UNANSWERED]] so the store owner can review and answer it.`,
          ]
            .filter(Boolean)
            .join('\n');

          const historyMsgs = (existingConv?.messages || [])
            .filter((m) => m.sender === 'customer' || m.sender === 'bot')
            .slice(-8)
            .map((m) => ({
              role: (m.sender === 'bot' ? 'assistant' : 'user') as 'user' | 'assistant',
              content: m.text,
            }));

          const aiRes = await callAiBrainProvider({
            brain: activeBrain,
            apiKey,
            systemInstruction: fullSystemPrompt,
            messages: historyMsgs,
            userMessage: userText,
          });

          if (aiRes.ok && aiRes.text) {
            if (aiRes.text.includes('[[UNANSWERED]]')) {
              return sendAndPersist({
                reply: fallbackMessage,
                actionLinks: [
                  {
                    label: `হোয়াটসঅ্যাপ প্রতিনিধি (${channels.whatsappNumber})`,
                    url: buildWhatsAppUrl(channels.whatsappNumber),
                    type: 'whatsapp',
                  },
                ],
                outcome: 'unanswered',
                source: 'unanswered-fallback',
                unansweredRecorded: true,
              });
            }

            return sendAndPersist({
              reply: aiRes.text,
              outcome: 'inquiry',
              source: `${activeBrain.provider}:${aiRes.modelUsed || activeBrain.model}`,
            });
          }
        }
      }

      // 10. HONEST UNANSWERED FALLBACK (§7 — never invents an answer; logs exact customer question!)
      return sendAndPersist({
        reply: fallbackMessage,
        actionLinks: [
          {
            label: `হোয়াটসঅ্যাপ প্রতিনিধি (${channels.whatsappNumber})`,
            url: buildWhatsAppUrl(channels.whatsappNumber),
            type: 'whatsapp',
          },
        ],
        outcome: 'unanswered',
        source: 'unanswered-fallback',
        unansweredRecorded: true,
      });
    } catch (err: any) {
      res.status(500).json({ error: 'চ্যাট প্রসেস করতে সমস্যা হয়েছে', details: err?.message });
    }
  });

  // Record a bot-converted order link (§8 + §1A)
  app.post('/api/chatbot/record-order', (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { orderId, conversationId, botId, botName, customerPhone, customerName, customerAddress, isTest } =
        req.body || {};
      if (!orderId) return res.status(400).json({ error: 'orderId প্রয়োজন' });

      store.recordBotOrderConversion({
        orderId: String(orderId),
        conversationId: conversationId ? String(conversationId) : undefined,
        botId: String(botId || store.resolveActiveBrain()?.id || 'brain-gemini-default'),
        botName: String(botName || store.resolveActiveBrain()?.name || 'KenaX AI Bot'),
        customerPhone,
        customerName,
        customerAddress,
        isTest: Boolean(isTest === true || isEnvPreview),
      });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: 'বট অর্ডার লিংক সংরক্ষণ ব্যর্থ', details: err.message });
    }
  });

  // Lightweight polling for storefront widget to display live human takeover replies (§6)
  app.get('/api/chatbot/conversation/:id/poll', (req, res) => {
    try {
      let { conversation } = store.getConversation(req.params.id);
      const serverTime = new Date().toISOString();
      if (!conversation) {
        return res.json({ found: false, exists: false, humanTakeover: false, messages: [], serverTime });
      }
      if (conversation.humanTakeover) {
        const blockedIps = getBlockedIpsSet();
        const isIpBlocked = Boolean(conversation.visitorIp && blockedIps.has(conversation.visitorIp));
        const handoverState = resolveAutoAiHandoverState(
          isIpBlocked ? { ...conversation, isBlockedIp: true } : conversation,
          store.getAutoHandoverConfig(),
          Date.now()
        );
        if (handoverState.expired) {
          conversation = store.releaseHumanTakeover(conversation.id) || conversation;
        }
      }
      res.json({
        found: true,
        exists: true,
        humanTakeover: Boolean(conversation.humanTakeover),
        aiEnabled: (conversation as any).aiEnabled !== false,
        takenOverBy: conversation.takenOverBy,
        messages: conversation.messages.slice(-50),
        serverTime,
      });
    } catch (err: any) {
      res.status(500).json({ error: 'চ্যাট পোলিং ব্যর্থ', details: err.message });
    }
  });

  // Persist storefront exchange cleanly when handled client-side (e.g. rules or paused human takeover)
  app.post('/api/chatbot/log-exchange', (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const body = req.body || {};
      const customerText = String(body.customerText || '').trim();
      const botReplyText = String(body.botReplyText || '').trim();
      const nowIso = new Date().toISOString();
      const reqConvId =
        typeof body.conversationId === 'string' && body.conversationId.trim()
          ? body.conversationId.trim()
          : undefined;
      const phoneNorm = normalizeBdPhone(body.customerPhone || '');
      const existingConv =
        (reqConvId ? store.getConversation(reqConvId).conversation : null) ||
        (phoneNorm ? store.getConversation(`cust-${phoneNorm}`).conversation : null);
      const targetConvId = existingConv?.id || reqConvId || (phoneNorm ? `cust-${phoneNorm}` : undefined);

      if (!customerText && !botReplyText) {
        return res.json({ ok: true, conversationId: targetConvId, serverTime: nowIso });
      }
      const saved = store.appendConversationTurn({
        conversationId: targetConvId,
        visitorIp: getRequestClientIp(req),
        botId: String(body.botId || 'kenax'),
        botName: String(body.botName || 'KenaX AI Assistant'),
        customerMessage: {
          id: body.customerMessageId ? String(body.customerMessageId) : `u-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          sender: 'customer',
          sourceBot: 'customer',
          text: customerText || '—',
          timestamp: nowIso,
        },
        botMessage: botReplyText
          ? (() => {
              const aiMeta = normalizeAiEngineMeta(
                String(body.aiEngine || body.sourceBot || body.botId || 'kenax'),
                body.botName ? String(body.botName) : undefined,
                body.aiEngineLabel ? String(body.aiEngineLabel) : body.sourceBotLabel ? String(body.sourceBotLabel) : undefined
              );
              return {
              id: body.botMessageId ? String(body.botMessageId) : `b-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              sender: 'bot' as const,
              senderType: 'ai' as const,
              aiEngine: aiMeta.aiEngine,
              aiEngineLabel: aiMeta.aiEngineLabel,
              sourceBot: String(body.sourceBot || body.botId || 'kenax'),
              sourceBotLabel: body.sourceBotLabel ? String(body.sourceBotLabel) : undefined,
              text: botReplyText,
              ruleMatchedId: body.matchedRuleId ? String(body.matchedRuleId) : undefined,
              timestamp: new Date(Date.now() + 1).toISOString(),
              ...(Array.isArray(body.suggestedProductIds) && body.suggestedProductIds.length > 0
                ? { suggestedProductIds: body.suggestedProductIds.map((id: any) => String(id)).slice(0, 8) }
                : {}),
              ...(() => {
                const rawCards =
                  Array.isArray(body.suggestedProducts) && body.suggestedProducts.length > 0
                    ? body.suggestedProducts
                    : Array.isArray(body.productCards) && body.productCards.length > 0
                      ? body.productCards
                      : [];
                if (rawCards.length === 0) return {};
                const normalized = rawCards.slice(0, 6).map((p: any) => ({
                  id: String(p?.id || p?.slug || p?.name || ''),
                  name: String(p?.name || ''),
                  price: Number.isFinite(Number(p?.price)) ? Math.round(Number(p.price)) : 0,
                  ...(Number(p?.originalPrice) > Number(p?.price || 0)
                    ? { originalPrice: Math.round(Number(p.originalPrice)) }
                    : {}),
                  ...(p?.image ? { image: String(p.image) } : {}),
                  ...(p?.slug ? { slug: String(p.slug) } : {}),
                  inStock: p?.inStock !== false,
                }));
                return { suggestedProducts: normalized, productCards: normalized };
              })(),
              };
            })()
          : undefined,
        customerPhone: phoneNorm || (body.customerPhone ? String(body.customerPhone) : undefined),
        customerName: body.customerName ? String(body.customerName) : undefined,
        outcome: body.outcome as ChatBotOutcome | undefined,
        isTest: Boolean(body.isTest === true || isEnvPreview),
      });
      res.json({
        ok: true,
        conversationId: saved.id,
        serverTime: nowIso,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: 'চ্যাট লগ সংরক্ষণ ব্যর্থ', details: err?.message });
    }
  });

  // =========================================================================
  // 3. ADMIN CHAT BOT MANAGEMENT APIS (§2, §4, §5, §5A, §6, §7, §8, §1A)
  // =========================================================================

  // Overview + triggers honest retention cleanup on Chat Bot tab open (§5A)
  app.get('/api/admin/chatbot/overview', requireAuthenticatedStaff, (req, res) => {
    try {
      const cleanup = store.runRetentionCleanup();
      const brains = store
        .listBrains()
        .filter((b) => b.id !== 'ai-setup-photo-vision' && !b.id.startsWith('ai-setup-reply-pool-'));
      const connectedBrains = brains.filter((b) => b.isConnected);
      const fromYmd = typeof req.query.from === 'string' ? req.query.from : undefined;
      const toYmd = typeof req.query.to === 'string' ? req.query.to : undefined;
      const analytics = store.getAnalyticsSummary(fromYmd, toYmd);
      const ruleStats = store.getRuleStats();
      const testSummary = store.getTestDataSummary();
      const unansweredOpen = store.listUnanswered(true).filter((u) => u.status === 'open').length;

      res.json({
        brains,
        connectedCount: connectedBrains.length,
        retention: cleanup.retention,
        cleanupJustRan: cleanup.ran,
        cleanupJustRemoved: cleanup.removedCount,
        ruleStats,
        analytics,
        testSummary,
        unansweredOpen,
        serverTime: new Date().toISOString(),
      });
    } catch (err: any) {
      res.status(500).json({ error: 'চ্যাটবট ওভারভিউ লোড ব্যর্থ', details: err.message });
    }
  });

  // Paginated Conversations Inbox (§6)
  app.get('/api/admin/chatbot/conversations', requireAuthenticatedStaff, (req, res) => {
    try {
      const page = Number(req.query.page || 1);
      const limit = Number(req.query.limit || 20);
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const outcome = typeof req.query.outcome === 'string' ? req.query.outcome : 'all';
      const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
      const botId = typeof req.query.botId === 'string' ? req.query.botId : 'all';
      const includeTest = req.query.includeTest === 'true';
      const onlyTest = req.query.onlyTest === 'true';

      const result = store.listConversations({
        page,
        limit,
        search,
        outcome,
        filter,
        botId,
        includeTest,
        onlyTest,
        blockedIpsSet: getBlockedIpsSet(),
      });
      res.json({ ...result, serverTime: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ error: 'কথোপকথন লোড ব্যর্থ', details: err.message });
    }
  });

  // Single conversation transcript (handles deleted chat boundary §5A!)
  app.get('/api/admin/chatbot/conversations/:id', requireAuthenticatedStaff, (req, res) => {
    try {
      const { conversation, wasDeleted } = store.getConversation(req.params.id);
      if (!conversation) {
        return res.json({ conversation: null, deleted: true, wasDeleted, serverTime: new Date().toISOString() });
      }
      const blocked = Boolean(conversation.customerBlocked || getBlockedIpsSet().has(conversation.visitorIp));
      res.json({ conversation: { ...conversation, isBlockedIp: blocked }, deleted: false, serverTime: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ error: 'চ্যাট লোড ব্যর্থ', details: err.message });
    }
  });

  const resolveXadikPushTarget = async (
    adminDb: ReturnType<typeof getAdminFirestore>,
    explicitWidgetId?: string
  ): Promise<{ widgetId: string; apiKey: string; baseUrl: string }> => {
    let widgetId = String(explicitWidgetId || process.env.XADIK_WIDGET_ID_TEST || '').trim();
    let apiKey = String(process.env.XADIK_STORE_API_KEY_TEST || '').trim();
    const baseUrl = String(
      process.env.XADIK_API_BASE_URL_TEST ||
        process.env.XADIK_API_BASE_URL ||
        'https://xadik-ai.mbnobab52.workers.dev'
    )
      .trim()
      .replace(/\/+$/, '');

    if (adminDb && !widgetId) {
      try {
        const stateSnap = await adminDb
          .collection('integrations')
          .doc('worker_test_xadik_ai_widget')
          .get();
        if (stateSnap.exists) {
          const d = stateSnap.data() || {};
          const raw = typeof d.payload === 'string' ? JSON.parse(d.payload) : d;
          if (raw?.widgetId) widgetId = String(raw.widgetId).trim();
        }
      } catch {}
    }

    if (adminDb && !apiKey && process.env.INTEGRATIONS_ENCRYPTION_KEY) {
      try {
        const secSnap = await adminDb
          .collection('integrations')
          .doc('worker_test_xadik_handshake_secret')
          .get();
        if (secSnap.exists) {
          const d = secSnap.data() || {};
          const raw = typeof d.payload === 'string' ? JSON.parse(d.payload) : d;
          if (raw?.encryptedSecret && typeof raw.encryptedSecret === 'string') {
            const parts = raw.encryptedSecret.split('.');
            if (parts.length === 3) {
              const cryptoMod = await import('crypto');
              const keyBytes = cryptoMod
                .createHash('sha256')
                .update(String(process.env.INTEGRATIONS_ENCRYPTION_KEY))
                .digest();
              const iv = Buffer.from(parts[0], 'base64url');
              const dataBuf = Buffer.from(parts[1], 'base64url');
              const tag = Buffer.from(parts[2], 'base64url');
              const decipher = cryptoMod.createDecipheriv('aes-256-gcm', keyBytes, iv);
              decipher.setAuthTag(tag);
              const plain = Buffer.concat([decipher.update(dataBuf), decipher.final()]).toString('utf8');
              const parsed = JSON.parse(plain);
              if (parsed?.apiKey) apiKey = String(parsed.apiKey).trim();
              if (!widgetId && parsed?.widgetId) widgetId = String(parsed.widgetId).trim();
            }
          }
        }
      } catch {}
    }

    return { widgetId, apiKey, baseUrl };
  };

  const pushKenaXStateToXadikAndFirestore = async (params: {
    isEnvPreview: boolean;
    conversationId: string;
    customerPhone?: string;
    customerName?: string;
    humanTakeover: boolean;
    staffName?: string;
    widgetId?: string;
    timestamp?: string;
  }): Promise<{ ok: boolean; firestoreWritten: boolean; xadikSynced: boolean; eventId: string; timestamp: string }> => {
    const nowIso =
      params.timestamp && !Number.isNaN(Date.parse(params.timestamp))
        ? new Date(params.timestamp).toISOString()
        : new Date().toISOString();
    const canonPhone = normalizeBdPhone(params.customerPhone || '');
    const eventType = params.humanTakeover ? 'human_takeover' : 'ai_resumed';
    const eventId = `kenax_state_${params.conversationId}_${params.humanTakeover ? 'human' : 'ai'}_${Date.now().toString(36)}`;
    if (!params.isEnvPreview) {
      return { ok: true, firestoreWritten: false, xadikSynced: false, eventId, timestamp: nowIso };
    }

    const adminDb = getAdminFirestore();
    const target = await resolveXadikPushTarget(adminDb, params.widgetId);
    let firestoreWritten = false;
    let xadikSynced = false;

    const payload = {
      environment: 'test',
      eventId,
      eventType,
      kind: 'conversation',
      direction: 'kenax_to_xadik',
      source: 'kenax',
      sourceBot: 'xadik_ai',
      threadId: params.conversationId,
      conversationId: params.conversationId,
      ...(canonPhone ? { customerPhone: canonPhone, customerKey: `phone:${canonPhone}` } : {}),
      ...(params.customerName ? { customerName: params.customerName } : {}),
      humanTakeover: Boolean(params.humanTakeover),
      aiEnabled: !params.humanTakeover,
      aiStatus: params.humanTakeover ? 'paused' : 'active',
      staffName: params.staffName || 'Admin',
      ...(target.widgetId ? { widgetId: target.widgetId, storeId: target.widgetId } : {}),
      timestamp: nowIso,
    };

    if (adminDb) {
      try {
        await adminDb.collection('storeSyncEvents').doc(eventId).set(payload, { merge: true });
        firestoreWritten = true;
      } catch {}
    }

    if (target.widgetId && target.apiKey && target.baseUrl) {
      try {
        const resp = await fetch(`${target.baseUrl}/api/store-connection/sync/event`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json; charset=utf-8',
            'X-KenaX-Env': 'test',
            'X-Store-API-Key': target.apiKey,
            'X-API-Key': target.apiKey,
            Authorization: `Bearer ${target.apiKey}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(5000),
        });
        const ct = String(resp.headers.get('content-type') || '').toLowerCase();
        if (resp.ok && ct.includes('application/json')) {
          const data: any = await resp.json().catch(() => null);
          if (data && (data.ok === true || data.synced === true || data.accepted === true)) {
            xadikSynced = true;
          }
        }
      } catch {}
    }

    return { ok: true, firestoreWritten, xadikSynced, eventId, timestamp: nowIso };
  };

  // Staff human takeover reply (§6)
  app.post('/api/admin/chatbot/conversations/:id/staff-reply', requireAuthenticatedStaff, (req: any, res) => {
    try {
      const text = String(req.body?.text || '').trim();
      const imageUrl = sanitizeSafeImageUrl(req.body?.imageUrl);
      if (!text && !imageUrl) {
        return res.status(400).json({ error: 'রিপ্লাই টেক্সট বা ছবি দিতে হবে' });
      }
      const isGenericName = (val?: string) => {
        const low = String(val || '').trim().toLowerCase();
        return !low || low === 'admin' || low === 'staff' || low === 'support team' || low === 'সাপোর্ট টিম' || low === 'xadik';
      };
      const verifiedName = String(req.verifiedStaff?.name || '').trim();
      const bodyStaffName = String(req.body?.staffName || '').trim();
      const staffName = !isGenericName(verifiedName)
        ? verifiedName
        : !isGenericName(bodyStaffName)
          ? bodyStaffName.slice(0, 80)
          : verifiedName || 'Admin';
      const messageId =
        typeof req.body?.messageId === 'string' && req.body.messageId.trim()
          ? req.body.messageId.trim()
          : undefined;
      const timestamp =
        typeof req.body?.timestamp === 'string' && req.body.timestamp.trim()
          ? req.body.timestamp.trim()
          : undefined;
      const verifiedStaffId = String(req.verifiedStaff?.id || req.verifiedStaff?.uid || req.body?.staffId || '').trim() || undefined;
      const updated = store.addStaffReply(req.params.id, text || '📷 ছবি', staffName, imageUrl, {
        messageId,
        timestamp,
        staffId: verifiedStaffId,
      });
      if (!updated) return res.status(404).json({ error: 'কথোপকথন পাওয়া যায়নি' });
      void pushKenaXStateToXadikAndFirestore({
        isEnvPreview: checkIsEnvPreview(req),
        conversationId: updated.id,
        customerPhone: updated.customerPhone,
        customerName: updated.customerName,
        humanTakeover: true,
        staffName,
        timestamp,
      });
      res.json({ ok: true, conversation: updated, serverTime: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ error: 'রিপ্লাই পাঠানো যায়নি', details: err.message });
    }
  });

  // Take over conversation without sending a reply yet
  app.post('/api/admin/chatbot/conversations/:id/takeover', requireAuthenticatedStaff, (req: any, res) => {
    try {
      const isGenericName = (val?: string) => {
        const low = String(val || '').trim().toLowerCase();
        return !low || low === 'admin' || low === 'staff' || low === 'support team' || low === 'সাপোর্ট টিম' || low === 'xadik';
      };
      const verifiedName = String(req.verifiedStaff?.name || '').trim();
      const bodyStaffName = String(req.body?.staffName || '').trim();
      const staffName = !isGenericName(verifiedName)
        ? verifiedName
        : !isGenericName(bodyStaffName)
          ? bodyStaffName.slice(0, 80)
          : verifiedName || 'Admin';
      const updated = store.takeoverConversation(req.params.id, staffName);
      if (!updated) return res.status(404).json({ error: 'কথোপকথন পাওয়া যায়নি' });
      void pushKenaXStateToXadikAndFirestore({
        isEnvPreview: checkIsEnvPreview(req),
        conversationId: updated.id,
        customerPhone: updated.customerPhone,
        customerName: updated.customerName,
        humanTakeover: true,
        staffName,
      });
      res.json({ ok: true, conversation: updated, serverTime: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ error: 'টেকওভার ব্যর্থ', details: err.message });
    }
  });

  // Mark conversation as read
  app.post('/api/admin/chatbot/conversations/:id/mark-read', requireAuthenticatedStaff, (req, res) => {
    try {
      const updated = store.markConversationRead(req.params.id);
      if (!updated) return res.status(404).json({ error: 'কথোপকথন পাওয়া যায়নি' });
      res.json({ ok: true, conversation: updated, serverTime: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ error: 'আপডেট ব্যর্থ', details: err.message });
    }
  });

  // Block/unblock customer on conversation
  app.post('/api/admin/chatbot/conversations/:id/block', requireAuthenticatedStaff, (req, res) => {
    try {
      const blocked = req.body?.blocked !== false;
      const updated = store.setCustomerBlocked(req.params.id, blocked);
      if (!updated) return res.status(404).json({ error: 'কথোপকথন পাওয়া যায়নি' });
      res.json({ ok: true, conversation: { ...updated, isBlockedIp: blocked }, serverTime: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ error: 'ব্লক আপডেট ব্যর্থ', details: err.message });
    }
  });

  // Release human takeover back to bot (§6)
  app.post('/api/admin/chatbot/conversations/:id/release', requireAuthenticatedStaff, (req: any, res) => {
    try {
      const updated = store.releaseHumanTakeover(req.params.id);
      if (!updated) return res.status(404).json({ error: 'কথোপকথন পাওয়া যায়নি' });
      const staffName = req.verifiedStaff?.name || 'Admin';
      void pushKenaXStateToXadikAndFirestore({
        isEnvPreview: checkIsEnvPreview(req),
        conversationId: updated.id,
        customerPhone: updated.customerPhone,
        customerName: updated.customerName,
        humanTakeover: false,
        staffName,
      });
      res.json({ ok: true, conversation: updated, serverTime: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ error: 'রিলিজ ব্যর্থ', details: err.message });
    }
  });

  // TEST-only explicit bidirectional Human/AI state sync push to XADIK & Firestore
  app.post('/api/admin/chatbot/xadik/sync-state', requireAuthenticatedStaff, async (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req) || req.body?.env === 'test';
      const convId = String(req.body?.conversationId || '').trim();
      if (!convId) {
        return res.status(400).json({ ok: false, error: 'conversationId প্রয়োজন' });
      }
      const nextTakeover =
        typeof req.body?.humanTakeover === 'boolean'
          ? Boolean(req.body.humanTakeover)
          : req.body?.aiEnabled === false;
      const staffName = String(req.body?.staffName || req.verifiedStaff?.name || 'Admin').trim();
      const updated = nextTakeover
        ? store.takeoverConversation(convId, staffName)
        : store.releaseHumanTakeover(convId);

      const syncRes = await pushKenaXStateToXadikAndFirestore({
        isEnvPreview,
        conversationId: updated?.id || convId,
        customerPhone: updated?.customerPhone || req.body?.customerPhone,
        customerName: updated?.customerName || req.body?.customerName,
        humanTakeover: nextTakeover,
        staffName,
        widgetId: req.body?.widgetId,
        timestamp: req.body?.timestamp,
      });

      return res.json({
        ...syncRes,
        humanTakeover: nextTakeover,
        aiEnabled: !nextTakeover,
        conversation: updated || undefined,
        serverTime: new Date().toISOString(),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'স্টেট সিঙ্ক ব্যর্থ', details: err?.message });
    }
  });

  // TEST-only inbound merchant_reply / human_reply & state sync reader from XADIK Firestore storeSyncEvents
  const handleReadXadikStoreSyncEvents = async (req: express.Request, res: express.Response) => {
    const serverTime = new Date().toISOString();
    const isEnvPreview = checkIsEnvPreview(req);
    if (!isEnvPreview && req.query.env !== 'test') {
      return res.json({ ok: true, skipped: true, events: [], serverTime });
    }
    try {
      const widgetIdFilter = typeof req.query.widgetId === 'string' ? req.query.widgetId.trim() : '';
      const storeKeyQuery = typeof req.query.storeKey === 'string' ? req.query.storeKey.trim() : '';
      const convIdFilter = typeof req.query.conversationId === 'string' ? req.query.conversationId.trim() : '';
      const phoneFilter = normalizeBdPhone(
        typeof req.query.phone === 'string' ? req.query.phone : ''
      );

      const adminDb = getAdminFirestore();
      const events: Array<{
        eventId: string;
        eventType: string;
        conversationId: string;
        customerPhone: string;
        text: string;
        staffName: string;
        timestamp: string;
        widgetId: string;
        storeKey?: string;
        humanTakeover?: boolean;
        aiEnabled?: boolean;
      }> = [];

      const parseDocTimestamp = (data: Record<string, any>): string => {
        const candidates = [data.timestamp, data.createdAt, data.updatedAt, data.sentAt];
        for (const rawTs of candidates) {
          if (typeof rawTs === 'string' && !Number.isNaN(Date.parse(rawTs))) {
            return rawTs;
          }
          if (typeof rawTs === 'number' && Number.isFinite(rawTs) && rawTs > 0) {
            return new Date(rawTs).toISOString();
          }
          if (rawTs && typeof rawTs.toDate === 'function') {
            try {
              return rawTs.toDate().toISOString();
            } catch {}
          }
        }
        return serverTime;
      };

      if (adminDb) {
        const scannedDocs: Array<{
          docSnap: FirebaseFirestore.QueryDocumentSnapshot<FirebaseFirestore.DocumentData>;
          pathStoreKey: string;
          isNested: boolean;
        }> = [];
        const seenDocPaths = new Set<string>();
        const pushDocs = (
          docs: FirebaseFirestore.QueryDocumentSnapshot<FirebaseFirestore.DocumentData>[],
          isNested: boolean
        ) => {
          for (const d of docs) {
            const path = d.ref.path;
            if (!path || seenDocPaths.has(path)) continue;
            if (isNested && !path.startsWith('storeSyncEvents/')) continue;
            seenDocPaths.add(path);
            const pathStoreKey = isNested ? String(d.ref.parent?.parent?.id || '') : '';
            scannedDocs.push({ docSnap: d, pathStoreKey, isNested });
          }
        };

        const target = await resolveXadikPushTarget(adminDb, widgetIdFilter);
        const candidateKeys = new Set<string>();
        for (const k of [widgetIdFilter, storeKeyQuery, target.widgetId, 'default']) {
          if (k && k.trim()) candidateKeys.add(k.trim());
        }

        // Discover actual parent storeKey documents in storeSyncEvents (even when empty shell docs)
        try {
          const parentRefs = await adminDb.collection('storeSyncEvents').listDocuments();
          for (const ref of parentRefs) {
            if (ref?.id) candidateKeys.add(ref.id);
          }
        } catch {}

        const inboundTypes = [
          'merchant_reply',
          'human_reply',
          'human_takeover',
          'ai_resumed',
          'human_release',
          'ai_enabled',
          'conversation_state',
          'state_sync',
        ];

        // 1. Read nested subcollections: storeSyncEvents/{storeKey}/events
        for (const key of candidateKeys) {
          try {
            const filteredSnap = await adminDb
              .collection('storeSyncEvents')
              .doc(key)
              .collection('events')
              .where('eventType', 'in', inboundTypes)
              .limit(150)
              .get();
            pushDocs(filteredSnap.docs, true);
          } catch {}
          try {
            const subSnap = await adminDb
              .collection('storeSyncEvents')
              .doc(key)
              .collection('events')
              .limit(150)
              .get();
            pushDocs(subSnap.docs, true);
          } catch {}
        }

        // 2. Collection group fallback across all storeSyncEvents/*/events
        try {
          const cgSnap = await adminDb.collectionGroup('events').limit(200).get();
          pushDocs(cgSnap.docs, true);
        } catch {}

        // 3. Legacy flat storeSyncEvents/{eventId} fallback
        try {
          const flatSnap = await adminDb.collection('storeSyncEvents').limit(120).get();
          pushDocs(flatSnap.docs, false);
        } catch {}

        const seenEventIds = new Set<string>();
        for (const { docSnap, pathStoreKey } of scannedDocs) {
          const data = docSnap.data() || {};
          const docEnv = String(data.environment || data.env || 'test').toLowerCase();
          if (docEnv === 'production' || docEnv === 'prod') continue;

          // Ignore outbound events echoed by KenaX itself
          const direction = String(data.direction || '').trim().toLowerCase();
          const source = String(data.source || '').trim().toLowerCase();
          if (direction === 'kenax_to_xadik' || source === 'kenax') continue;

          const docWidgetId = String(
            data.widgetId || data.storeId || data.storeKey || pathStoreKey || ''
          ).trim();
          if (widgetIdFilter && docWidgetId && docWidgetId !== widgetIdFilter) continue;

          const rawType = String(data.eventType || data.type || data.kind || '')
            .trim()
            .toLowerCase();
          const isReplyEvent = rawType === 'merchant_reply' || rawType === 'human_reply';
          const isTakeoverEvent =
            rawType === 'human_takeover' || rawType === 'takeover' || rawType === 'ai_paused';
          const isResumeEvent =
            rawType === 'ai_resumed' ||
            rawType === 'human_release' ||
            rawType === 'bot_resumed' ||
            rawType === 'release' ||
            rawType === 'ai_enabled';
          const isStateSyncEvent = rawType === 'conversation_state' || rawType === 'state_sync';

          if (!isReplyEvent && !isTakeoverEvent && !isResumeEvent && !isStateSyncEvent) continue;

          const text = String(
            data.text ||
              data.replyText ||
              data.botReplyText ||
              data.staffReplyText ||
              data.reply ||
              data.message ||
              ''
          ).trim();
          if (isReplyEvent && !text) continue;

          const evId = String(data.eventId || data.externalMessageId || docSnap.id).trim();
          if (!evId || seenEventIds.has(evId)) continue;
          seenEventIds.add(evId);

          const convId = String(data.conversationId || data.threadId || '').trim();
          const custPhone = normalizeBdPhone(
            String(data.customerPhone || data.phone || data.mobile || data.customerMobile || '')
          );

          if (convIdFilter || phoneFilter) {
            const matchesConv = convIdFilter && convId && convId === convIdFilter;
            const matchesPhone = phoneFilter && custPhone && custPhone === phoneFilter;
            if (!matchesConv && !matchesPhone) continue;
          }

          const ts = parseDocTimestamp(data);
          const staffName = String(
            data.staffName || data.senderName || data.agentName || 'XADIK'
          ).trim();
          const resolvedTakeover = isTakeoverEvent
            ? true
            : isResumeEvent
              ? false
              : isStateSyncEvent
                ? typeof data.humanTakeover === 'boolean'
                  ? Boolean(data.humanTakeover)
                  : data.aiEnabled === false
                : undefined;

          const targetId = convId || (custPhone ? `cust-${custPhone}` : '');
          const normalizedEventType = isReplyEvent
            ? rawType === 'human_reply'
              ? 'human_reply'
              : 'merchant_reply'
            : rawType;

          events.push({
            eventId: evId,
            eventType: normalizedEventType,
            conversationId: targetId,
            customerPhone: custPhone,
            text,
            staffName,
            timestamp: ts,
            widgetId: docWidgetId,
            ...(pathStoreKey ? { storeKey: pathStoreKey } : {}),
            ...(typeof resolvedTakeover === 'boolean'
              ? { humanTakeover: resolvedTakeover, aiEnabled: !resolvedTakeover }
              : {}),
          });

          // Idempotently apply into server store so /poll and inbox stay consistent
          if (targetId || custPhone) {
            if (isReplyEvent) {
              store.addStaffReply(targetId, text, staffName || 'XADIK', undefined, {
                messageId: evId,
                externalMessageId: evId,
                sourceBot: 'xadik_human',
                sourceBotLabel: 'মানুষ · XADIK',
                eventType: normalizedEventType,
                timestamp: ts,
                createIfMissing: true,
                customerPhone: custPhone,
              });
            } else if (resolvedTakeover === true && targetId) {
              store.takeoverConversation(targetId, staffName || 'XADIK');
            } else if (resolvedTakeover === false && targetId) {
              store.releaseHumanTakeover(targetId);
            }
          }
        }
      }

      events.sort((a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0));
      return res.json({ ok: true, events, count: events.length, serverTime });
    } catch (err: any) {
      return res.json({ ok: false, events: [], error: err?.message || 'store_sync_events_failed', serverTime });
    }
  };

  app.get('/api/chatbot/xadik/store-sync-events', handleReadXadikStoreSyncEvents);
  app.get('/api/admin/chatbot/xadik/store-sync-events', requireAuthenticatedStaff, handleReadXadikStoreSyncEvents);

  // Delete single conversation (§5A — preserves orders & customer memory)
  app.delete('/api/admin/chatbot/conversations/:id', requireAuthenticatedStaff, (req, res) => {
    try {
      const ok = store.deleteConversation(req.params.id);
      res.json({ ok });
    } catch (err: any) {
      res.status(500).json({ error: 'কথোপকথন মুছতে ব্যর্থ', details: err.message });
    }
  });

  // Delete all conversations of one customer (§5A — preserves orders & customer memory)
  app.delete('/api/admin/chatbot/conversations/by-customer/:phone', requireAuthenticatedStaff, (req, res) => {
    try {
      const removed = store.deleteConversationsByCustomer(req.params.phone);
      res.json({ ok: true, removedCount: removed });
    } catch (err: any) {
      res.status(500).json({ error: 'গ্রাহকের চ্যাট মুছতে ব্যর্থ', details: err.message });
    }
  });

  // Clear ALL chat history (§5A — writes Activity Log entry, preserves orders & customer memory!)
  app.delete('/api/admin/chatbot/conversations', requireAuthenticatedStaff, (req: any, res) => {
    try {
      const removedCount = store.clearAllConversations();
      recordServerActivityLog(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: req.verifiedStaff?.name || 'Admin',
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'admin',
          action: 'Chat History Cleared All',
          module: 'Chat Bot',
          targetId: 'chatbot-conversations-all',
          details: `চ্যাট বটের সব কথোপকথন (${removedCount}টি) মুছে ফেলা হয়েছে (অর্ডার ও কাস্টমার মেমরি অক্ষত আছে)`,
          ipAddress: getRequestClientIp(req),
        },
        checkIsEnvPreview(req)
      );
      res.json({ ok: true, removedCount });
    } catch (err: any) {
      res.status(500).json({ error: 'সব চ্যাট মুছতে ব্যর্থ', details: err.message });
    }
  });

  // Update chatbot settings (incl. Auto AI Handover timeout + engineEnabled rotation flags)
  app.put('/api/admin/chatbot/settings', requireAuthenticatedStaff, (req, res) => {
    try {
      const body = req.body || {};
      const autoHandover = body.aiBotAutoHandover
        ? store.updateAutoHandoverConfig(body.aiBotAutoHandover)
        : store.getAutoHandoverConfig();
      res.json({
        ok: true,
        settings: {
          ...body,
          aiBotAutoHandover: autoHandover,
          ...(body.engineEnabled && typeof body.engineEnabled === 'object'
            ? { engineEnabled: body.engineEnabled }
            : {}),
          ...(Array.isArray(body.customAiEngines)
            ? {
                customAiEngines: body.customAiEngines
                  .filter((item: any) => item && /^customEngine_[a-zA-Z0-9_-]{3,48}$/.test(String(item?.id || '').trim()))
                  .map((item: any) => {
                    const id = String(item.id).trim();
                    const pType = String(item.providerType || 'gemini').trim().toLowerCase();
                    const validType =
                      pType === 'openai' || pType === 'grok' || pType === 'claude' || pType === 'custom'
                        ? pType
                        : 'gemini';
                    const rawMasked = String(item.maskedKey || '').trim();
                    const tail = rawMasked.split('••••').pop()?.replace(/[^a-zA-Z0-9_-]/g, '').slice(-4) || '';
                    const maskedKey = tail.length >= 2 ? `••••${tail}` : rawMasked ? '••••' : '';
                    return {
                      id,
                      name: String(item.name || '').trim().slice(0, 60) || id,
                      providerType: validType,
                      ...(typeof item.model === 'string' && item.model.trim()
                        ? { model: item.model.trim().slice(0, 80) }
                        : {}),
                      ...(typeof item.customApiEndpoint === 'string' && item.customApiEndpoint.trim()
                        ? { customApiEndpoint: item.customApiEndpoint.trim().slice(0, 260) }
                        : {}),
                      enabled: item.enabled !== false,
                      hasKey: Boolean(item.hasKey || maskedKey),
                      ...(maskedKey ? { maskedKey } : {}),
                      ...(typeof item.createdAt === 'string' ? { createdAt: item.createdAt } : {}),
                      ...(typeof item.updatedAt === 'string' ? { updatedAt: item.updatedAt } : {}),
                    };
                  }),
              }
            : {}),
          ...(body.aiChannelRouting && typeof body.aiChannelRouting === 'object'
            ? { aiChannelRouting: body.aiChannelRouting }
            : {}),
          ...(Array.isArray(body.replyKeyPool)
            ? {
                replyKeyPool: body.replyKeyPool
                  .filter((item: any) => {
                    const s = String(item?.slot || item?.id || '').trim();
                    return (
                      s === 'gemini' ||
                      s === 'kenax_default' ||
                      /^replyPool(10|[1-9])$/.test(s)
                    );
                  })
                  .map((item: any) => {
                    const s = String(item?.slot || item?.id || '').trim();
                    return {
                      id: s,
                      slot: s,
                      label: String(item?.label || '').trim().slice(0, 60) || s,
                      enabled: item?.enabled !== false,
                      model:
                        typeof item?.model === 'string' && item.model.trim()
                          ? item.model.trim().slice(0, 80)
                          : 'gemini-4-hydrogen',
                      ...(typeof item?.createdAt === 'string' ? { createdAt: item.createdAt } : {}),
                      ...(typeof item?.updatedAt === 'string' ? { updatedAt: item.updatedAt } : {}),
                    };
                  }),
              }
            : {}),
          ...(body.messengerButtons && typeof body.messengerButtons === 'object'
            ? {
                messengerButtons: {
                  iceBreakersEnabled: body.messengerButtons.iceBreakersEnabled !== false,
                  iceBreakers: Array.isArray(body.messengerButtons.iceBreakers)
                    ? body.messengerButtons.iceBreakers.slice(0, 4).map((item: any, idx: number) => ({
                        id: String(item?.id || `ib-${idx + 1}`).trim().slice(0, 64),
                        question: String(item?.question || '').trim().slice(0, 80),
                        enabled: item?.enabled !== false,
                        replyMode: item?.replyMode === 'ai' ? 'ai' : 'fixed',
                        fixedReply: String(item?.fixedReply || '').trim().slice(0, 640),
                        payload: String(item?.payload || `IB_${idx + 1}`).trim().slice(0, 80),
                      }))
                    : [],
                  quickRepliesEnabled: body.messengerButtons.quickRepliesEnabled !== false,
                  quickReplies: Array.isArray(body.messengerButtons.quickReplies)
                    ? body.messengerButtons.quickReplies.slice(0, 10).map((item: any, idx: number) => ({
                        id: String(item?.id || `qr-${idx + 1}`).trim().slice(0, 64),
                        label: String(item?.label || '').trim().slice(0, 30),
                        enabled: item?.enabled !== false,
                        payload: String(item?.payload || `QR_${idx + 1}`).trim().slice(0, 80),
                        ...(item?.isDefault ? { isDefault: true } : {}),
                      }))
                    : [],
                  persistentMenuEnabled: body.messengerButtons.persistentMenuEnabled !== false,
                  persistentMenu: Array.isArray(body.messengerButtons.persistentMenu)
                    ? body.messengerButtons.persistentMenu.slice(0, 5).map((item: any, idx: number) => ({
                        id: String(item?.id || `pm-${idx + 1}`).trim().slice(0, 64),
                        title: String(item?.title || '').trim().slice(0, 30),
                        url: String(item?.url || '').trim().slice(0, 300),
                        enabled: item?.enabled !== false,
                      }))
                    : [],
                  ...(typeof body.messengerButtons.updatedAt === 'string'
                    ? { updatedAt: body.messengerButtons.updatedAt }
                    : {}),
                  ...(typeof body.messengerButtons.updatedBy === 'string'
                    ? { updatedBy: body.messengerButtons.updatedBy }
                    : {}),
                  messengerSyncStatus:
                    body.messengerButtons.messengerSyncStatus === 'synced' ||
                    body.messengerButtons.messengerSyncStatus === 'out_of_sync' ||
                    body.messengerButtons.messengerSyncStatus === 'error'
                      ? body.messengerButtons.messengerSyncStatus
                      : 'not_synced',
                  messengerSyncedAt:
                    typeof body.messengerButtons.messengerSyncedAt === 'string'
                      ? body.messengerButtons.messengerSyncedAt
                      : null,
                  messengerSyncError:
                    typeof body.messengerButtons.messengerSyncError === 'string'
                      ? body.messengerButtons.messengerSyncError
                      : null,
                  messengerSyncedConfigHash:
                    typeof body.messengerButtons.messengerSyncedConfigHash === 'string'
                      ? body.messengerButtons.messengerSyncedConfigHash
                      : null,
                },
              }
            : {}),
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: 'সেটিংস সংরক্ষণ ব্যর্থ', details: err.message });
    }
  });

  // Update retention settings (§5 & §5A)
  app.put('/api/admin/chatbot/retention', requireAuthenticatedStaff, (req, res) => {
    try {
      const { autoDeleteEnabled, autoDeletePeriod, memoryRetentionDays } = req.body || {};
      const updated = store.updateRetentionConfig({
        ...(typeof autoDeleteEnabled === 'boolean' ? { autoDeleteEnabled } : {}),
        ...(autoDeletePeriod ? { autoDeletePeriod } : {}),
        ...(memoryRetentionDays !== undefined ? { memoryRetentionDays: Number(memoryRetentionDays) } : {}),
      });
      const cleanup = updated.autoDeleteEnabled
        ? store.runRetentionCleanup()
        : { ran: false, removedCount: 0, retention: updated };
      res.json({ ok: true, retention: cleanup.retention, removedCount: cleanup.removedCount });
    } catch (err: any) {
      res.status(500).json({ error: 'রিটেনশন সেটিংস সংরক্ষণ ব্যর্থ', details: err.message });
    }
  });

  // Customer Memory view & "ভুলে যাও" (§5b)
  app.get('/api/admin/chatbot/memory', requireAuthenticatedStaff, (req, res) => {
    try {
      const includeTest = req.query.includeTest === 'true';
      const memories = store.listCustomerMemories(includeTest);
      const retention = store.getRetentionConfig();
      res.json({ memories, retention });
    } catch (err: any) {
      res.status(500).json({ error: 'মেমরি লোড ব্যর্থ', details: err.message });
    }
  });

  app.delete('/api/admin/chatbot/memory/:phone', requireAuthenticatedStaff, (req, res) => {
    try {
      const ok = store.forgetCustomerMemory(req.params.phone);
      res.json({ ok });
    } catch (err: any) {
      res.status(500).json({ error: 'কাস্টমার মেমরি মুছতে ব্যর্থ', details: err.message });
    }
  });

  // Unanswered queue & Saved Q&A pairs (§7)
  app.get('/api/admin/chatbot/unanswered', requireAuthenticatedStaff, (req, res) => {
    try {
      const includeTest = req.query.includeTest === 'true';
      res.json({
        unanswered: store.listUnanswered(includeTest),
        savedQAs: store.listSavedQAs(),
      });
    } catch (err: any) {
      res.status(500).json({ error: 'উত্তর হয়নি তালিকা লোড ব্যর্থ', details: err.message });
    }
  });

  app.post('/api/admin/chatbot/unanswered/:id/resolve', requireAuthenticatedStaff, (req, res) => {
    try {
      const reply = String(req.body?.reply || '').trim();
      const question = typeof req.body?.question === 'string' ? req.body.question.trim() : undefined;
      if (!reply) return res.status(400).json({ error: 'উত্তর লিখুন' });
      const resolved = store.resolveUnansweredWithQA(req.params.id, reply, question);
      if (!resolved) return res.status(404).json({ error: 'এন্ট্রি পাওয়া যায়নি' });
      res.json({ ok: true, ...resolved });
    } catch (err: any) {
      res.status(500).json({ error: 'উত্তর সংরক্ষণ ব্যর্থ', details: err.message });
    }
  });

  app.post('/api/admin/chatbot/qa', requireAuthenticatedStaff, (req, res) => {
    try {
      const { id, question, reply } = req.body || {};
      if (!question || !reply) return res.status(400).json({ error: 'প্রশ্ন এবং উত্তর দুটোই প্রয়োজন' });
      const qa = store.upsertSavedQA({ id, question, reply });
      res.json({ ok: true, qa });
    } catch (err: any) {
      res.status(500).json({ error: 'প্রশ্ন-উত্তর সংরক্ষণ ব্যর্থ', details: err.message });
    }
  });

  app.delete('/api/admin/chatbot/qa/:id', requireAuthenticatedStaff, (req, res) => {
    try {
      const ok = store.deleteSavedQA(req.params.id);
      res.json({ ok });
    } catch (err: any) {
      res.status(500).json({ error: 'প্রশ্ন-উত্তর মুছতে ব্যর্থ', details: err.message });
    }
  });

  // §1A Purge ALL Bot Test Data (conversations, memories, unanswered) — NEVER deletes any store orders
  app.post('/api/admin/chatbot/test-data/purge', requireAuthenticatedStaff, (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const purged = store.purgeAllTestData();
      const serverOrdersDeleted = 0;

      recordServerActivityLog(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: req.verifiedStaff?.name || 'Admin',
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'admin',
          action: 'Chat Bot Test Data Purged',
          module: 'Chat Bot',
          targetId: 'chatbot-test-data',
          details: `চ্যাটবট টেস্ট ডেটা মুছে ফেলা হয়েছে: ${purged.removedConversations}টি কথোপকথন, ${purged.removedUnanswered}টি উত্তর হয়নি প্রশ্ন, ${purged.removedMemories}টি কাস্টমার মেমরি (কোনো অর্ডার মুছানো হয়নি)`,
          ipAddress: getRequestClientIp(req),
        },
        isEnvPreview
      );

      res.json({
        ok: true,
        ...purged,
        removedOrderIds: [],
        serverOrdersDeleted,
      });
    } catch (err: any) {
      res.status(500).json({ error: 'টেস্ট ডেটা মুছতে ব্যর্থ', details: err.message });
    }
  });

  // Storefront human-request escalation flag
  app.post('/api/chatbot/human-request', (req, res) => {
    try {
      const conversationId = String(req.body?.conversationId || '').trim();
      if (!conversationId) return res.status(400).json({ error: 'conversationId required' });
      const customerName = typeof req.body?.customerName === 'string' ? req.body.customerName.trim() : undefined;
      const customerPhone = typeof req.body?.customerPhone === 'string' ? req.body.customerPhone.trim() : undefined;
      const updated = store.flagHumanRequest(conversationId, customerName, customerPhone);
      res.json({ ok: Boolean(updated), conversation: updated });
    } catch (err: any) {
      res.status(500).json({ error: 'হিউম্যান রিকোয়েস্ট আপডেট ব্যর্থ', details: err.message });
    }
  });

  // Masked write-only AI Assistant provider key management (NEVER returns plain text!)
  const PROVIDER_BRAIN_IDS: Record<
    string,
    { id: string; brainProvider: AiBrainConfig['provider']; label: string; envKey?: string; defaultBaseUrl?: string }
  > = {
    kenax_default: {
      id: 'brain-gemini-default',
      brainProvider: 'gemini_builtin',
      label: 'KenaX Built-in AI',
      envKey: 'GEMINI_API_KEY',
    },
    gemini: {
      id: 'ai-setup-gemini',
      brainProvider: 'gemini_api',
      label: 'Google Gemini',
      envKey: 'GEMINI_API_KEY',
    },
    openai: {
      id: 'ai-setup-openai',
      brainProvider: 'openai',
      label: 'OpenAI',
      envKey: 'OPENAI_API_KEY',
      defaultBaseUrl: 'https://api.openai.com/v1',
    },
    xai_grok: {
      id: 'ai-setup-xai_grok',
      brainProvider: 'openai_compatible',
      label: 'xAI Grok',
      envKey: 'XAI_API_KEY',
      defaultBaseUrl: 'https://api.x.ai/v1',
    },
    anthropic: {
      id: 'ai-setup-anthropic',
      brainProvider: 'openai_compatible',
      label: 'Anthropic Claude',
      envKey: 'ANTHROPIC_API_KEY',
      defaultBaseUrl: 'https://api.anthropic.com/v1',
    },
    muse_custom: {
      id: 'ai-setup-muse_custom',
      brainProvider: 'openai_compatible',
      label: 'Muse AI / Custom Provider',
    },
    xadik_ai: {
      id: 'ai-setup-xadik_ai',
      brainProvider: 'openai_compatible',
      label: 'XADIK AI',
    },
    photoVision: {
      id: 'ai-setup-photo-vision',
      brainProvider: 'gemini_api',
      label: 'Photo Recognition (Vision Only)',
    },
    ...Object.fromEntries(
      Array.from({ length: 10 }, (_, idx) => {
        const n = idx + 1;
        return [
          `replyPool${n}`,
          {
            id: `ai-setup-reply-pool-${n}`,
            brainProvider: 'gemini_api' as const,
            label: `Reply Key Pool ${n}`,
          },
        ];
      })
    ),
  };
  const PHOTO_VISION_SLOT = 'photoVision';
  const PHOTO_VISION_BRAIN_ID = 'ai-setup-photo-vision';
  const isReplyPoolSlot = (key: string): boolean => /^replyPool(10|[1-9])$/.test(key);
  const isCustomEngineKey = (key: string): boolean => /^customEngine_[a-zA-Z0-9_-]{3,48}$/.test(key);

  function resolveProviderMeta(
    providerKey: string,
    providerTypeHint?: unknown,
    engineNameHint?: unknown
  ): {
    id: string;
    brainProvider: AiBrainConfig['provider'];
    label: string;
    envKey?: string;
    defaultBaseUrl?: string;
    effectiveProbeType?: string;
  } | undefined {
    const staticMeta = PROVIDER_BRAIN_IDS[providerKey];
    if (staticMeta) return staticMeta;
    if (!isCustomEngineKey(providerKey)) return undefined;

    const pt = String(providerTypeHint || '').trim().toLowerCase();
    const cleanName = String(engineNameHint || '').trim().slice(0, 60) || providerKey;
    if (pt === 'openai') {
      return {
        id: `ai-setup-${providerKey}`,
        brainProvider: 'openai',
        label: cleanName,
        defaultBaseUrl: 'https://api.openai.com/v1',
        effectiveProbeType: 'openai',
      };
    }
    if (pt === 'grok' || pt === 'xai_grok') {
      return {
        id: `ai-setup-${providerKey}`,
        brainProvider: 'openai_compatible',
        label: cleanName,
        defaultBaseUrl: 'https://api.x.ai/v1',
        effectiveProbeType: 'xai_grok',
      };
    }
    if (pt === 'claude' || pt === 'anthropic') {
      return {
        id: `ai-setup-${providerKey}`,
        brainProvider: 'openai_compatible',
        label: cleanName,
        defaultBaseUrl: 'https://api.anthropic.com/v1',
        effectiveProbeType: 'anthropic',
      };
    }
    if (pt === 'custom' || pt === 'muse_custom') {
      return {
        id: `ai-setup-${providerKey}`,
        brainProvider: 'openai_compatible',
        label: cleanName,
        effectiveProbeType: 'muse_custom',
      };
    }
    return {
      id: `ai-setup-${providerKey}`,
      brainProvider: 'gemini_api',
      label: cleanName,
      effectiveProbeType: 'gemini',
    };
  }

  function formatMaskedLast4(raw: string): string {
    const tail = String(raw || '')
      .split('••••')
      .pop()
      ?.replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(-4) || '';
    return tail.length >= 2 ? `••••${tail}` : raw ? '••••' : '';
  }

  function validateSafeExternalEndpoint(raw: unknown): string | undefined {
    if (typeof raw !== 'string') return undefined;
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (!trimmed) return undefined;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
      const host = parsed.hostname.toLowerCase();
      if (
        host === 'localhost' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host.endsWith('.local') ||
        /^127\./.test(host) ||
        /^10\./.test(host) ||
        /^169\.254\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
      ) {
        return undefined;
      }
      return parsed.toString().replace(/\/+$/, '');
    } catch {
      return undefined;
    }
  }

  async function runProviderProbe(params: {
    providerKey: string;
    providerTypeHint?: string;
    engineNameHint?: string;
    model: string;
    apiKey: string;
    customApiEndpoint?: string;
    promptText: string;
    systemPrompt?: string;
    maxTokens?: number;
  }): Promise<{ ok: boolean; reply?: string; message: string; latencyMs: number; engineLabel: string }> {
    const start = Date.now();
    const meta = resolveProviderMeta(
      params.providerKey,
      params.providerTypeHint,
      params.engineNameHint
    );
    const engineLabel = meta?.label || params.providerKey;

    if (!meta) {
      return { ok: false, message: 'Invalid AI provider.', latencyMs: 0, engineLabel };
    }

    const probeType =
      meta.effectiveProbeType ||
      (params.providerKey === PHOTO_VISION_SLOT || isReplyPoolSlot(params.providerKey)
        ? 'gemini'
        : params.providerKey);

    // KenaX Built-in AI uses existing server Gemini integration
    if (params.providerKey === 'kenax_default') {
      const activeKey = params.apiKey || String(process.env.GEMINI_API_KEY || '').trim();
      if (!activeKey) {
        return {
          ok: true,
          reply: params.promptText
            ? 'KenaX Built-in rule & catalog engine is active (no external API key required for rule/catalog replies). Connect GEMINI_API_KEY to enable full generative replies.'
            : undefined,
          message: 'KenaX Built-in engine ready (rule + catalog fallback active).',
          latencyMs: Date.now() - start,
          engineLabel,
        };
      }
      try {
        const modelName = params.model && params.model !== 'default' ? params.model : 'gemini-4-hydrogen';
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': activeKey },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            ...(params.systemPrompt
              ? { systemInstruction: { parts: [{ text: params.systemPrompt }] } }
              : {}),
            contents: [{ role: 'user', parts: [{ text: params.promptText || 'Reply with OK' }] }],
            generationConfig: {
              maxOutputTokens: params.maxTokens || 256,
              thinkingConfig: {
                thinkingLevel:
                  modelName === 'gemini-helium' || modelName === 'gemini-3.5-flash-lite'
                    ? 'MINIMAL'
                    : 'LOW',
              },
            },
          }),
        });
        const data: any = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const msg =
            resp.status === 429
              ? 'Gemini rate limit reached (HTTP 429). Wait a moment or try gemini-helium.'
              : resp.status === 404
                ? `Gemini model "${modelName}" is unavailable (HTTP 404). Choose gemini-4-hydrogen or gemini-helium.`
                : data?.error?.message || `HTTP ${resp.status} from Gemini API`;
          return {
            ok: false,
            message: msg,
            latencyMs: Date.now() - start,
            engineLabel,
          };
        }
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || 'Connected.';
        return { ok: true, reply, message: `Connected to ${engineLabel} (${modelName})`, latencyMs: Date.now() - start, engineLabel };
      } catch (err: any) {
        return { ok: false, message: err?.message || 'Connection failed', latencyMs: Date.now() - start, engineLabel };
      }
    }

    if (!params.apiKey) {
      return {
        ok: false,
        message: `No API key saved for ${engineLabel}. Enter an API key and click Save & Test Connection.`,
        latencyMs: Date.now() - start,
        engineLabel,
      };
    }

    try {
      if (probeType === 'gemini') {
        const modelName = params.model || 'gemini-4-hydrogen';
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': params.apiKey },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            ...(params.systemPrompt
              ? { systemInstruction: { parts: [{ text: params.systemPrompt }] } }
              : {}),
            contents: [{ role: 'user', parts: [{ text: params.promptText || 'Reply with OK' }] }],
            generationConfig: {
              maxOutputTokens: params.maxTokens || 256,
              thinkingConfig: {
                thinkingLevel:
                  modelName === 'gemini-helium' || modelName === 'gemini-3.5-flash-lite'
                    ? 'MINIMAL'
                    : 'LOW',
              },
            },
          }),
        });
        const data: any = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const msg =
            resp.status === 429
              ? 'Gemini rate limit reached (HTTP 429). Wait a moment or try gemini-helium.'
              : resp.status === 404
                ? `Gemini model "${modelName}" is unavailable (HTTP 404). Choose gemini-4-hydrogen or gemini-helium.`
                : data?.error?.message || `HTTP ${resp.status}`;
          return { ok: false, message: msg, latencyMs: Date.now() - start, engineLabel };
        }
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || 'OK';
        return {
          ok: true,
          reply,
          message:
            params.providerKey === PHOTO_VISION_SLOT
              ? `ছবি চেনার কী সফলভাবে কাজ করছে (${modelName})`
              : isReplyPoolSlot(params.providerKey)
                ? `রিপ্লাই কী সফলভাবে কাজ করছে (${modelName})`
                : isCustomEngineKey(params.providerKey)
                  ? `${engineLabel} সফলভাবে সংযুক্ত হয়েছে (${modelName})`
                  : `Connected to Google Gemini (${modelName})`,
          latencyMs: Date.now() - start,
          engineLabel,
        };
      }

      if (probeType === 'anthropic') {
        const modelName = params.model || 'claude-sonnet-5-6';
        const resp = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': params.apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: modelName,
            max_tokens: params.maxTokens || 256,
            ...(params.systemPrompt ? { system: params.systemPrompt } : {}),
            messages: [{ role: 'user', content: params.promptText || 'Reply with OK' }],
          }),
        });
        const data: any = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          return { ok: false, message: data?.error?.message || `HTTP ${resp.status}`, latencyMs: Date.now() - start, engineLabel };
        }
        const reply = data?.content?.[0]?.text || 'OK';
        return { ok: true, reply, message: `Connected to ${engineLabel} (${modelName})`, latencyMs: Date.now() - start, engineLabel };
      }

      // OpenAI, xAI Grok, Muse AI / Custom Provider (OpenAI-compatible)
      const baseUrl =
        validateSafeExternalEndpoint(params.customApiEndpoint) ||
        meta.defaultBaseUrl;
      if (!baseUrl) {
        return {
          ok: false,
          message: 'Please provide a valid public HTTPS Custom API Base Endpoint.',
          latencyMs: Date.now() - start,
          engineLabel,
        };
      }
      const modelName =
        params.model ||
        (probeType === 'openai' ? 'gpt-4o-mini' : probeType === 'xai_grok' ? 'grok-4.7' : 'default');
      const messages: Array<{ role: string; content: string }> = [];
      if (params.systemPrompt) messages.push({ role: 'system', content: params.systemPrompt });
      messages.push({ role: 'user', content: params.promptText || 'Reply with OK' });

      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify({
          model: modelName,
          messages,
          max_tokens: params.maxTokens || 256,
        }),
      });
      const data: any = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return { ok: false, message: data?.error?.message || `HTTP ${resp.status}`, latencyMs: Date.now() - start, engineLabel };
      }
      const reply = data?.choices?.[0]?.message?.content || 'OK';
      return { ok: true, reply, message: `Connected to ${engineLabel} (${modelName})`, latencyMs: Date.now() - start, engineLabel };
    } catch (err: any) {
      return { ok: false, message: err?.message || 'Connection failed', latencyMs: Date.now() - start, engineLabel };
    }
  }

  app.get('/api/admin/ai-assistant/key-status', requireAuthenticatedStaff, (_req, res) => {
    try {
      const brains = store.listBrains();
      const providers: Record<string, { provider: string; configured: boolean; hasKey?: boolean; maskedKey: string; updatedAt?: string }> = {};
      for (const [key, meta] of Object.entries(PROVIDER_BRAIN_IDS)) {
        const directMatch = brains.find((b) => b.id === meta.id);
        const geminiFallback =
          key === 'kenax_default' && (!directMatch || !directMatch.hasKey)
            ? brains.find(
                (b) =>
                  b.id !== PHOTO_VISION_BRAIN_ID &&
                  !b.id.startsWith('ai-setup-reply-pool-') &&
                  !b.id.startsWith('ai-setup-customEngine_') &&
                  (b.id === 'ai-setup-gemini' || b.provider === 'gemini_api')
              )
            : undefined;
        const match = directMatch?.hasKey ? directMatch : geminiFallback || directMatch;
        const envVal = meta.envKey ? String(process.env[meta.envKey] || '').trim() : '';
        const hasEnv = envVal.length > 5;
        const hasRealKey = Boolean(match?.hasKey || hasEnv);
        providers[key] = {
          provider: key,
          configured: hasRealKey,
          hasKey: hasRealKey,
          maskedKey:
            match?.maskedKey ||
            (hasEnv ? 'Server env configured' : ''),
          updatedAt: match?.updatedAt,
        };
      }
      for (const b of brains) {
        if (!b.id.startsWith('ai-setup-customEngine_')) continue;
        const ceKey = b.id.slice('ai-setup-'.length);
        const hasRealKey = Boolean(b.hasKey);
        providers[ceKey] = {
          provider: ceKey,
          configured: hasRealKey,
          hasKey: hasRealKey,
          maskedKey: formatMaskedLast4(b.maskedKey || ''),
          updatedAt: b.updatedAt,
        };
      }
      res.json({ ok: true, providers });
    } catch (err: any) {
      res.status(500).json({ error: 'কী স্ট্যাটাস লোড ব্যর্থ', details: err.message });
    }
  });

  app.delete('/api/admin/ai-assistant/key/:provider', requireSuperAdminStaff, (req: any, res) => {
    try {
      const providerKey = String(req.params?.provider || '').trim();
      const meta = resolveProviderMeta(providerKey);
      if (!meta) return res.status(400).json({ ok: false, error: 'অবৈধ AI প্রোভাইডার' });
      store.clearBrainSecretKey(meta.id);
      recordServerActivityLog(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: req.verifiedStaff?.name || 'Admin',
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'super_admin',
          action: 'AI Assistant API Key Removed',
          module: 'Integrations',
          targetId: meta.id,
          details: `${meta.label} এর সংযোগ ও API কী মুছে ফেলা হয়েছে`,
          ipAddress: getRequestClientIp(req),
        },
        checkIsEnvPreview(req)
      );
      res.json({ ok: true, provider: providerKey, message: `${meta.label} সংযোগ মুছে ফেলা হয়েছে` });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: 'সংযোগ মুছতে ব্যর্থ', details: err.message });
    }
  });

  app.post('/api/admin/ai-assistant/save-key', requireSuperAdminStaff, (req: any, res) => {
    try {
      const providerKey = String(req.body?.provider || '').trim();
      const apiKey = String(req.body?.apiKey || '').trim();
      const model = String(req.body?.model || '').trim();
      const providerTypeHint = req.body?.providerType;
      const engineNameHint = req.body?.engineName;
      const rawEndpoint = req.body?.customApiEndpoint;
      const safeEndpoint = validateSafeExternalEndpoint(rawEndpoint);
      if (typeof rawEndpoint === 'string' && rawEndpoint.trim() && !safeEndpoint) {
        return res.status(400).json({ error: 'অবৈধ Custom API Endpoint URL (শুধুমাত্র পাবলিক HTTPS/HTTP অনুমোদিত)' });
      }
      const meta = resolveProviderMeta(providerKey, providerTypeHint, engineNameHint);
      if (!meta) return res.status(400).json({ error: 'অবৈধ AI প্রোভাইডার' });
      if (!apiKey || apiKey.length < 8) {
        return res.status(400).json({ error: 'সঠিক API কী লিখুন (কমপক্ষে ৮ অক্ষর)' });
      }
      const saved = store.upsertBrain({
        id: meta.id,
        name: meta.label,
        provider: meta.brainProvider,
        connectionMethod: 'api_key',
        model: model || 'default',
        apiKey,
        ...(safeEndpoint ? { baseUrl: safeEndpoint } : {}),
      });
      const maskedLast4 = formatMaskedLast4(saved.maskedKey || apiKey);
      const isEnvPreview = checkIsEnvPreview(req);
      recordServerActivityLog(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: req.verifiedStaff?.name || 'Admin',
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'super_admin',
          action: 'AI Assistant API Key Saved',
          module: 'Integrations',
          targetId: meta.id,
          details: `${meta.label} এর API কী নিরাপদে সংরক্ষণ করা হয়েছে (${maskedLast4 || 'masked'})`,
          ipAddress: getRequestClientIp(req),
        },
        isEnvPreview
      );
      res.json({
        ok: true,
        provider: providerKey,
        configured: Boolean(saved.hasKey),
        maskedKey: isCustomEngineKey(providerKey) ? maskedLast4 : saved.maskedKey || '••••',
        updatedAt: saved.updatedAt,
      });
    } catch (err: any) {
      res.status(500).json({ error: 'API কী সংরক্ষণ ব্যর্থ', details: err.message });
    }
  });

  app.post('/api/admin/ai-assistant/test-connection', requireSuperAdminStaff, async (req: any, res) => {
    try {
      const providerKey = String(req.body?.provider || 'kenax_default').trim();
      const model = String(req.body?.model || '').trim();
      const inlineKey = String(req.body?.apiKey || '').trim();
      const providerTypeHint = typeof req.body?.providerType === 'string' ? req.body.providerType : undefined;
      const engineNameHint = typeof req.body?.engineName === 'string' ? req.body.engineName : undefined;
      const customApiEndpoint = validateSafeExternalEndpoint(req.body?.customApiEndpoint);
      const meta = resolveProviderMeta(providerKey, providerTypeHint, engineNameHint);
      if (!meta) return res.status(400).json({ ok: false, message: 'Invalid AI provider.' });

      const existingBrain = isCustomEngineKey(providerKey)
        ? store.listBrains().find((b) => b.id === meta.id)
        : undefined;
      const savedKey = store.getBrainSecretKey(meta.id);
      const envKey =
        !isReplyPoolSlot(providerKey) && providerKey !== PHOTO_VISION_SLOT && meta.envKey && !isCustomEngineKey(providerKey)
          ? String(process.env[meta.envKey] || '').trim()
          : '';
      const resolvedKey = inlineKey || savedKey || envKey;
      const resolvedEndpoint = customApiEndpoint || validateSafeExternalEndpoint(existingBrain?.baseUrl);
      if (providerKey === PHOTO_VISION_SLOT && !resolvedKey) {
        return res.json({
          ok: false,
          message: 'ছবি চেনার কী দেওয়া হয়নি',
          latencyMs: 0,
          engineLabel: meta.label,
        });
      }
      if ((isReplyPoolSlot(providerKey) || isCustomEngineKey(providerKey)) && !resolvedKey) {
        return res.json({
          ok: false,
          message: isCustomEngineKey(providerKey)
            ? 'এই ইঞ্জিনে কোনো API কী সংরক্ষিত নেই'
            : 'এই স্লটে কোনো API কী সংরক্ষিত নেই',
          latencyMs: 0,
          engineLabel: meta.label,
        });
      }

      const result = await runProviderProbe({
        providerKey,
        providerTypeHint,
        engineNameHint,
        model,
        apiKey: resolvedKey,
        customApiEndpoint: resolvedEndpoint,
        promptText: 'Reply with OK',
        maxTokens: 16,
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ ok: false, message: err?.message || 'Connection test failed.' });
    }
  });

  app.post('/api/admin/ai-assistant/sync-products', requireAuthenticatedStaff, (req: any, res) => {
    try {
      const count = Math.max(0, Math.min(100000, Math.floor(Number(req.body?.productCount) || 0)));
      const syncedAt = new Date().toISOString();
      recordServerActivityLog(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: req.verifiedStaff?.name || 'Admin',
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'admin',
          action: 'AI Product Catalog Synced',
          module: 'Integrations',
          targetId: 'ai-product-sync',
          details: `Synced ${count} products to AI Sales Assistant knowledge index.`,
          ipAddress: getRequestClientIp(req),
        },
        checkIsEnvPreview(req)
      );
      res.json({
        ok: true,
        syncedCount: count,
        syncedAt,
        message: `Synced ${count} products to AI Assistant.`,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, message: err?.message || 'Product sync failed.' });
    }
  });

  app.post('/api/admin/ai-assistant/simulate', requireAuthenticatedStaff, async (req: any, res) => {
    try {
      const question = String(req.body?.question || '').trim();
      if (!question) return res.status(400).json({ ok: false, reply: 'Please enter a test question.' });
      const providerKey = String(req.body?.provider || 'kenax_default').trim();
      if (providerKey === PHOTO_VISION_SLOT) {
        return res.status(400).json({
          ok: false,
          reply: 'ছবি চেনার কী শুধু ছবি চেনার জন্য ব্যবহার হবে, reply-তে না',
        });
      }
      const model = String(req.body?.model || '').trim();
      const systemPrompt = typeof req.body?.systemPrompt === 'string' ? req.body.systemPrompt.slice(0, 4000) : '';
      const knowledgeBase = typeof req.body?.knowledgeBase === 'string' ? req.body.knowledgeBase.slice(0, 6000) : '';
      const customApiEndpoint = validateSafeExternalEndpoint(req.body?.customApiEndpoint);
      const productsList = Array.isArray(req.body?.productsList) ? req.body.productsList.slice(0, 40) : [];

      const catalogSummary = productsList
        .map((p: any) => `- ${String(p?.name || '').slice(0, 80)}: ৳${Number(p?.price || 0)} (${p?.category || 'General'})`)
        .join('\n');

      const combinedSystem = [
        systemPrompt || 'You are KenaX BD sales assistant. Answer in the customer language (Bangla or English) concisely using only provided catalog facts.',
        knowledgeBase ? `\n\nStore Knowledge Base / FAQ:\n${knowledgeBase}` : '',
        catalogSummary ? `\n\nSample Live Catalog:\n${catalogSummary}` : '',
      ].join('');

      const meta = PROVIDER_BRAIN_IDS[providerKey];
      const savedKey = meta ? store.getBrainSecretKey(meta.id) : '';
      const envKey = meta?.envKey ? String(process.env[meta.envKey] || '').trim() : '';
      const resolvedKey = savedKey || envKey;

      const result = await runProviderProbe({
        providerKey,
        model,
        apiKey: resolvedKey,
        customApiEndpoint,
        promptText: question,
        systemPrompt: combinedSystem,
        maxTokens: 320,
      });

      res.json({
        ok: result.ok,
        reply: result.reply || result.message,
        engineLabel: result.engineLabel,
        latencyMs: result.latencyMs,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, reply: err?.message || 'Simulation failed.' });
    }
  });
}
