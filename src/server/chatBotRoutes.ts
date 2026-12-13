import type express from 'express';
import { GoogleGenAI } from '@google/genai';
import { chatBotStore, ChatBotServerStore } from '../db/chatBotStore.ts';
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
      new Set([brain.model || 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'])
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
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents,
          config: {
            systemInstruction,
            temperature: 0.3,
          },
        });
        const text = (response.text || '').trim();
        if (text) {
          return { ok: true, text, modelUsed: modelName };
        }
      } catch (err: any) {
        lastErr = err?.message || String(err);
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
      const response = await ai.models.generateContent({
        model: brain.model || 'gemini-4-hydrogen',
        contents: 'Reply with OK only.',
      });
      const txt = (response.text || '').trim();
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
      const brains = store.listBrains();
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
      const brains = store.listBrains();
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

      // 1. Human Takeover Pause (§6): while a human staff is handling, bot stays paused
      if (existingConv && existingConv.humanTakeover) {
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
        const botMsg: ChatBotMessage = {
          id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          sender: 'bot',
          text: payload.reply,
          timestamp: new Date().toISOString(),
          ruleMatchedId: payload.matchedRule?.id,
          ruleMatchedName: payload.matchedRule?.name,
          guardrailTriggered: payload.guardrailTriggered,
          savedQaId: payload.savedQaId,
          suggestedProductIds: (payload.suggestedProducts || []).map((p) => p.id),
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
      const { conversation } = store.getConversation(req.params.id);
      if (!conversation) {
        return res.json({ exists: false, humanTakeover: false, messages: [] });
      }
      res.json({
        exists: true,
        humanTakeover: conversation.humanTakeover,
        takenOverBy: conversation.takenOverBy,
        messages: conversation.messages.slice(-40),
      });
    } catch (err: any) {
      res.status(500).json({ error: 'চ্যাট পোলিং ব্যর্থ', details: err.message });
    }
  });

  // =========================================================================
  // 3. ADMIN CHAT BOT MANAGEMENT APIS (§2, §4, §5, §5A, §6, §7, §8, §1A)
  // =========================================================================

  // Overview + triggers honest retention cleanup on Chat Bot tab open (§5A)
  app.get('/api/admin/chatbot/overview', requireAuthenticatedStaff, (req, res) => {
    try {
      const cleanup = store.runRetentionCleanup();
      const brains = store.listBrains();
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
      const botId = typeof req.query.botId === 'string' ? req.query.botId : 'all';
      const includeTest = req.query.includeTest === 'true';
      const onlyTest = req.query.onlyTest === 'true';

      const result = store.listConversations({
        page,
        limit,
        search,
        outcome,
        botId,
        includeTest,
        onlyTest,
        blockedIpsSet: getBlockedIpsSet(),
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: 'কথোপকথন লোড ব্যর্থ', details: err.message });
    }
  });

  // Single conversation transcript (handles deleted chat boundary §5A!)
  app.get('/api/admin/chatbot/conversations/:id', requireAuthenticatedStaff, (req, res) => {
    try {
      const { conversation, wasDeleted } = store.getConversation(req.params.id);
      if (!conversation) {
        return res.json({ conversation: null, deleted: true, wasDeleted });
      }
      const blocked = getBlockedIpsSet().has(conversation.visitorIp);
      res.json({ conversation: { ...conversation, isBlockedIp: blocked }, deleted: false });
    } catch (err: any) {
      res.status(500).json({ error: 'চ্যাট লোড ব্যর্থ', details: err.message });
    }
  });

  // Staff human takeover reply (§6)
  app.post('/api/admin/chatbot/conversations/:id/staff-reply', requireAuthenticatedStaff, (req: any, res) => {
    try {
      const text = String(req.body?.text || '').trim();
      if (!text) return res.status(400).json({ error: 'রিপ্লাই টেক্সট দিতে হবে' });
      const staffName = req.verifiedStaff?.name || 'Admin';
      const updated = store.addStaffReply(req.params.id, text, staffName);
      if (!updated) return res.status(404).json({ error: 'কথোপকথন পাওয়া যায়নি' });
      res.json({ ok: true, conversation: updated });
    } catch (err: any) {
      res.status(500).json({ error: 'রিপ্লাই পাঠানো যায়নি', details: err.message });
    }
  });

  // Release human takeover back to bot (§6)
  app.post('/api/admin/chatbot/conversations/:id/release', requireAuthenticatedStaff, (req, res) => {
    try {
      const updated = store.releaseHumanTakeover(req.params.id);
      if (!updated) return res.status(404).json({ error: 'কথোপকথন পাওয়া যায়নি' });
      res.json({ ok: true, conversation: updated });
    } catch (err: any) {
      res.status(500).json({ error: 'রিলিজ ব্যর্থ', details: err.message });
    }
  });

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
}
