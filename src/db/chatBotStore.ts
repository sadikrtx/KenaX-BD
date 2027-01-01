import fs from 'fs';
import path from 'path';
import type {
  AiBrainConfig,
  AiBrainConnectionMethod,
  AiBrainProvider,
  ChatBotConversation,
  ChatBotCustomerMemory,
  ChatBotDailyAggregate,
  ChatBotMessage,
  ChatBotOutcome,
  ChatBotRetentionConfig,
  ChatBotRetentionPeriod,
  ChatBotRuleStat,
  ChatBotSavedQA,
  ChatBotSessionMemory,
  ChatBotUnansweredItem,
} from '../types/index.ts';
import { DEFAULT_RETENTION_CONFIG, normalizeBdPhone } from '../lib/chatBotBrainEngine.ts';
import {
  DEFAULT_AUTO_HANDOVER_CONFIG,
  normalizeAutoHandoverConfig,
  type ChatBotAutoHandoverConfig,
} from '../lib/chatAutoHandover.ts';

// ============================================================================
// SERVER-SIDE PERSISTENT STORE FOR AI BRAINS & CHAT BOT DATA
// - API keys stay strictly in server-only `ai_brain_secrets.json` (NEVER sent to client)
// - Auto-migrates existing live Gemini connection on first load so day-one visibility works
// - Supports honest retention cleanup (no fake cron!) + pre-computed aggregates
// ============================================================================

export const DEFAULT_GEMINI_BRAIN_ID = 'brain-gemini-default';
export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

interface ChatBotPersistentState {
  conversations: ChatBotConversation[];
  customerMemory: Record<string, ChatBotCustomerMemory>;
  unanswered: ChatBotUnansweredItem[];
  savedQAs: ChatBotSavedQA[];
  ruleStats: Record<string, ChatBotRuleStat>;
  retention: ChatBotRetentionConfig;
  autoHandover?: ChatBotAutoHandoverConfig;
  dailyAggregates: ChatBotDailyAggregate[];
  deletedConversationIds: string[];
  storageStartedAt: string;
}

const RETENTION_PERIOD_MS: Record<ChatBotRetentionPeriod, number> = {
  '1h': 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
  '1d': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

function getDhakaYmd(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function maskSecretKey(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.length <= 8) return `${s.slice(0, 2)}••••`;
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export class ChatBotServerStore {
  private dataDir: string;
  private brainsFile: string;
  private secretsFile: string;
  private stateFile: string;

  constructor(customDataDir?: string) {
    this.dataDir = customDataDir || path.join(process.cwd(), 'data');
    this.brainsFile = path.join(this.dataDir, 'ai_brains.json');
    this.secretsFile = path.join(this.dataDir, 'ai_brain_secrets.json');
    this.stateFile = path.join(this.dataDir, 'chatbot_state.json');
    this.ensureDir();
  }

  private ensureDir() {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  private readJsonSafe<T>(filePath: string, fallback: T): T {
    try {
      if (!fs.existsSync(filePath)) return fallback;
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (!raw.trim()) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJsonAtomic(filePath: string, data: unknown) {
    this.ensureDir();
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, filePath);
  }

  // --------------------------------------------------------------------------
  // AI BRAINS (Integration Tab Store — §0A & §9)
  // --------------------------------------------------------------------------

  private readSecrets(): Record<string, string> {
    return this.readJsonSafe<Record<string, string>>(this.secretsFile, {});
  }

  private writeSecrets(secrets: Record<string, string>) {
    this.writeJsonAtomic(this.secretsFile, secrets);
  }

  public getBrainSecretKey(brainId: string): string {
    const brain = this.getBrainById(brainId);
    if (!brain) return '';
    if (brain.provider === 'gemini_builtin' && brain.connectionMethod === 'server_env') {
      return process.env.GEMINI_API_KEY || '';
    }
    const secrets = this.readSecrets();
    return secrets[brainId] || '';
  }

  public listBrains(): AiBrainConfig[] {
    let brains = this.readJsonSafe<AiBrainConfig[]>(this.brainsFile, []);
    const now = new Date().toISOString();
    const hasEnvGemini = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 5);

    // Day-one automatic migration of owner's existing LIVE Gemini bot connection
    if (!Array.isArray(brains) || brains.length === 0) {
      const migrated: AiBrainConfig = {
        id: DEFAULT_GEMINI_BRAIN_ID,
        name: 'KenaX Gemini (মূল বট)',
        provider: 'gemini_builtin',
        connectionMethod: 'server_env',
        model: DEFAULT_GEMINI_MODEL,
        isConnected: true,
        hasKey: hasEnvGemini,
        maskedKey: hasEnvGemini ? 'SERVER_ENV (GEMINI_API_KEY)' : undefined,
        isBuiltIn: true,
        createdAt: now,
        updatedAt: now,
      };
      brains = [migrated];
      this.writeJsonAtomic(this.brainsFile, brains);
    } else {
      // Keep server_env key presence honest in real time
      let dirty = false;
      brains = brains.map((b) => {
        if (b.provider === 'gemini_builtin' && b.connectionMethod === 'server_env') {
          if (b.hasKey !== hasEnvGemini) {
            dirty = true;
            return {
              ...b,
              hasKey: hasEnvGemini,
              maskedKey: hasEnvGemini ? 'SERVER_ENV (GEMINI_API_KEY)' : undefined,
            };
          }
        }
        return b;
      });
      if (dirty) this.writeJsonAtomic(this.brainsFile, brains);
    }

    return brains;
  }

  public getBrainById(id: string): AiBrainConfig | undefined {
    return this.listBrains().find((b) => b.id === id);
  }

  public getConnectedBrains(): AiBrainConfig[] {
    return this.listBrains().filter((b) => b.isConnected);
  }

  public resolveActiveBrain(preferredBrainId?: string): AiBrainConfig | undefined {
    const connected = this.getConnectedBrains();
    if (connected.length === 0) return undefined;
    if (preferredBrainId) {
      const exact = connected.find((b) => b.id === preferredBrainId);
      if (exact) return exact;
    }
    return connected[0];
  }

  public upsertBrain(input: {
    id?: string;
    name: string;
    provider: AiBrainProvider;
    connectionMethod: AiBrainConnectionMethod;
    model: string;
    baseUrl?: string;
    apiKey?: string;
    isConnected?: boolean;
  }): AiBrainConfig {
    const brains = this.listBrains();
    const secrets = this.readSecrets();
    const now = new Date().toISOString();

    const existingIdx = input.id ? brains.findIndex((b) => b.id === input.id) : -1;
    const id =
      existingIdx >= 0
        ? brains[existingIdx].id
        : input.id || `brain-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    let trimmedKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
    if (trimmedKey) {
      secrets[id] = trimmedKey;
      this.writeSecrets(secrets);
    } else if (existingIdx >= 0) {
      trimmedKey = secrets[id] || '';
    }

    const isServerEnv = input.provider === 'gemini_builtin' && input.connectionMethod === 'server_env';
    const hasKey = isServerEnv
      ? Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 5)
      : Boolean(trimmedKey);

    const maskedKey = isServerEnv
      ? hasKey
        ? 'SERVER_ENV (GEMINI_API_KEY)'
        : undefined
      : trimmedKey
        ? maskSecretKey(trimmedKey)
        : undefined;

    const existing = existingIdx >= 0 ? brains[existingIdx] : undefined;

    // Newly added external brain starts disconnected until a real test passes (honest state!)
    const nextConnected =
      typeof input.isConnected === 'boolean'
        ? input.isConnected
        : existing
          ? existing.isConnected
          : false;

    const record: AiBrainConfig = {
      id,
      name: input.name.trim() || 'AI Brain',
      provider: input.provider,
      connectionMethod: input.connectionMethod,
      model: input.model.trim() || DEFAULT_GEMINI_MODEL,
      baseUrl: input.baseUrl?.trim() || undefined,
      isConnected: nextConnected,
      hasKey,
      maskedKey,
      isBuiltIn: existing?.isBuiltIn || false,
      lastTestedAt: existing?.lastTestedAt,
      lastTestOk: existing?.lastTestOk,
      lastTestMessage: existing?.lastTestMessage,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      brains[existingIdx] = record;
    } else {
      brains.push(record);
    }

    this.writeJsonAtomic(this.brainsFile, brains);
    return record;
  }

  public recordBrainTestResult(
    brainId: string,
    ok: boolean,
    message: string,
    options?: { connectOnSuccess?: boolean }
  ): AiBrainConfig | null {
    const brains = this.listBrains();
    const idx = brains.findIndex((b) => b.id === brainId);
    if (idx < 0) return null;

    const now = new Date().toISOString();
    const prev = brains[idx];
    // §9 rule: a brain whose test fails NEVER shows as connected
    const nextConnected = ok
      ? options?.connectOnSuccess !== false
        ? true
        : prev.isConnected
      : false;

    brains[idx] = {
      ...prev,
      isConnected: nextConnected,
      lastTestedAt: now,
      lastTestOk: ok,
      lastTestMessage: message,
      updatedAt: now,
    };

    this.writeJsonAtomic(this.brainsFile, brains);
    return brains[idx];
  }

  public setBrainConnected(brainId: string, isConnected: boolean): AiBrainConfig | null {
    const brains = this.listBrains();
    const idx = brains.findIndex((b) => b.id === brainId);
    if (idx < 0) return null;

    // Cannot force-connect an external brain that has no key or failed its last test
    const prev = brains[idx];
    if (isConnected && !prev.hasKey && prev.provider !== 'gemini_builtin') {
      return prev;
    }
    if (isConnected && prev.lastTestOk === false) {
      return prev;
    }

    brains[idx] = {
      ...prev,
      isConnected,
      updatedAt: new Date().toISOString(),
    };
    this.writeJsonAtomic(this.brainsFile, brains);
    return brains[idx];
  }

  public deleteBrain(brainId: string): boolean {
    const brains = this.listBrains();
    const target = brains.find((b) => b.id === brainId);
    if (!target || target.isBuiltIn) return false;

    const next = brains.filter((b) => b.id !== brainId);
    this.writeJsonAtomic(this.brainsFile, next);

    const secrets = this.readSecrets();
    if (secrets[brainId]) {
      delete secrets[brainId];
      this.writeSecrets(secrets);
    }
    return true;
  }

  public clearBrainSecretKey(brainId: string): boolean {
    const brains = this.listBrains();
    const idx = brains.findIndex((b) => b.id === brainId);
    const secrets = this.readSecrets();
    const hadSecret = Boolean(secrets[brainId]);
    if (hadSecret) {
      delete secrets[brainId];
      this.writeSecrets(secrets);
    }
    if (idx >= 0) {
      const prev = brains[idx];
      brains[idx] = {
        ...prev,
        hasKey: false,
        maskedKey: undefined,
        isConnected: false,
        updatedAt: new Date().toISOString(),
      };
      this.writeJsonAtomic(this.brainsFile, brains);
    }
    return hadSecret || idx >= 0;
  }

  // --------------------------------------------------------------------------
  // CHAT BOT DATA STATE (Conversations, Memory, Unanswered, Q&A, Rules, Retention)
  // --------------------------------------------------------------------------

  private readState(): ChatBotPersistentState {
    const fallback: ChatBotPersistentState = {
      conversations: [],
      customerMemory: {},
      unanswered: [],
      savedQAs: [],
      ruleStats: {},
      retention: { ...DEFAULT_RETENTION_CONFIG },
      autoHandover: { ...DEFAULT_AUTO_HANDOVER_CONFIG },
      dailyAggregates: [],
      deletedConversationIds: [],
      storageStartedAt: new Date().toISOString(),
    };
    const loaded = this.readJsonSafe<Partial<ChatBotPersistentState>>(this.stateFile, fallback);
    return {
      conversations: Array.isArray(loaded.conversations) ? loaded.conversations : [],
      customerMemory:
        loaded.customerMemory && typeof loaded.customerMemory === 'object' ? loaded.customerMemory : {},
      unanswered: Array.isArray(loaded.unanswered) ? loaded.unanswered : [],
      savedQAs: Array.isArray(loaded.savedQAs) ? loaded.savedQAs : [],
      ruleStats: loaded.ruleStats && typeof loaded.ruleStats === 'object' ? loaded.ruleStats : {},
      retention: { ...DEFAULT_RETENTION_CONFIG, ...(loaded.retention || {}) },
      autoHandover: normalizeAutoHandoverConfig(loaded.autoHandover),
      dailyAggregates: Array.isArray(loaded.dailyAggregates) ? loaded.dailyAggregates : [],
      deletedConversationIds: Array.isArray(loaded.deletedConversationIds)
        ? loaded.deletedConversationIds
        : [],
      storageStartedAt: loaded.storageStartedAt || fallback.storageStartedAt,
    };
  }

  public getAutoHandoverConfig(): ChatBotAutoHandoverConfig {
    return normalizeAutoHandoverConfig(this.readState().autoHandover);
  }

  public updateAutoHandoverConfig(
    next: Partial<ChatBotAutoHandoverConfig> | null | undefined
  ): ChatBotAutoHandoverConfig {
    const state = this.readState();
    const normalized = normalizeAutoHandoverConfig({
      ...(state.autoHandover || DEFAULT_AUTO_HANDOVER_CONFIG),
      ...(next || {}),
    });
    state.autoHandover = normalized;
    this.writeState(state);
    return normalized;
  }

  private writeState(state: ChatBotPersistentState) {
    this.writeJsonAtomic(this.stateFile, state);
  }

  private bumpDailyAggregate(
    state: ChatBotPersistentState,
    botId: string,
    botName: string,
    field: 'conversations' | 'orders' | 'unanswered' | 'agentHandoffs',
    isTest?: boolean
  ) {
    // §1A: Test records NEVER enter live conversion figures or totals!
    if (isTest) return;
    const date = getDhakaYmd();
    let row = state.dailyAggregates.find((a) => a.date === date && a.botId === botId);
    if (!row) {
      row = {
        date,
        botId,
        botName,
        conversations: 0,
        orders: 0,
        unanswered: 0,
        agentHandoffs: 0,
      };
      state.dailyAggregates.push(row);
    }
    row.botName = botName || row.botName;
    row[field] = (row[field] || 0) + 1;
    // Keep last 180 days of pre-computed aggregates bounded
    if (state.dailyAggregates.length > 500) {
      state.dailyAggregates = state.dailyAggregates.slice(-500);
    }
  }

  // §5A Honest retention cleanup (runs when Chat Bot tab opens + lazy expiry on read)
  // NEVER deletes orders and NEVER erases customer memory!
  public runRetentionCleanup(nowMs: number = Date.now()): {
    ran: boolean;
    removedCount: number;
    retention: ChatBotRetentionConfig;
  } {
    const state = this.readState();
    const { autoDeleteEnabled, autoDeletePeriod } = state.retention;

    if (!autoDeleteEnabled) {
      return { ran: false, removedCount: 0, retention: state.retention };
    }

    const ttlMs = RETENTION_PERIOD_MS[autoDeletePeriod] || RETENTION_PERIOD_MS['7d'];
    const cutoff = nowMs - ttlMs;

    const kept: ChatBotConversation[] = [];
    const removedIds: string[] = [];

    for (const conv of state.conversations) {
      const ts = new Date(conv.updatedAt || conv.createdAt).getTime();
      if (!Number.isNaN(ts) && ts < cutoff) {
        removedIds.push(conv.id);
      } else {
        kept.push(conv);
      }
    }

    state.conversations = kept;
    if (removedIds.length > 0) {
      state.deletedConversationIds = Array.from(
        new Set([...state.deletedConversationIds, ...removedIds])
      ).slice(-2000);
    }
    state.retention.lastCleanupAt = new Date(nowMs).toISOString();
    state.retention.lastCleanupRemovedCount = removedIds.length;

    this.writeState(state);
    return {
      ran: true,
      removedCount: removedIds.length,
      retention: state.retention,
    };
  }

  public updateRetentionConfig(patch: Partial<ChatBotRetentionConfig>): ChatBotRetentionConfig {
    const state = this.readState();
    state.retention = {
      ...state.retention,
      ...patch,
      memoryRetentionDays: Math.max(
        1,
        Math.min(3650, Number(patch.memoryRetentionDays ?? state.retention.memoryRetentionDays ?? 90))
      ),
    };
    this.writeState(state);
    return state.retention;
  }

  public getRetentionConfig(): ChatBotRetentionConfig {
    return this.readState().retention;
  }

  // Record rule execution (§4 real hit counts)
  public recordRuleHit(ruleId: string, isTest?: boolean) {
    if (!ruleId || isTest) return;
    const state = this.readState();
    const existing = state.ruleStats[ruleId] || { ruleId, hitCount: 0 };
    state.ruleStats[ruleId] = {
      ruleId,
      hitCount: existing.hitCount + 1,
      lastTriggeredAt: new Date().toISOString(),
    };
    this.writeState(state);
  }

  public getRuleStats(): Record<string, ChatBotRuleStat> {
    return this.readState().ruleStats;
  }

  // Conversations
  private findConversationWithSiblings(
    conversations: ChatBotConversation[],
    conversationId: string
  ): { primary: ChatBotConversation | null; siblings: ChatBotConversation[] } {
    const direct = conversations.find((c) => c.id === conversationId) || null;
    const phoneInput = conversationId.startsWith('cust-') ? conversationId.slice(5) : '';
    const normPhone = normalizeBdPhone(direct?.customerPhone || phoneInput || '');
    if (normPhone) {
      const siblings = conversations.filter(
        (c) => normalizeBdPhone(c.customerPhone) === normPhone || c.id === conversationId
      );
      if (siblings.length > 0) {
        return { primary: direct || siblings[0], siblings };
      }
    }
    return { primary: direct, siblings: direct ? [direct] : [] };
  }

  public getConversation(conversationId: string): {
    conversation: ChatBotConversation | null;
    wasDeleted: boolean;
  } {
    this.runRetentionCleanup();
    const state = this.readState();
    const { primary, siblings } = this.findConversationWithSiblings(state.conversations, conversationId);
    const wasDeleted = !primary && state.deletedConversationIds.includes(conversationId);
    if (!primary) {
      return { conversation: null, wasDeleted };
    }
    if (siblings.length <= 1) {
      return { conversation: primary, wasDeleted };
    }
    const sortedSiblings = [...siblings].sort(
      (a, b) =>
        (Date.parse(a.updatedAt || a.createdAt || '') || 0) -
        (Date.parse(b.updatedAt || b.createdAt || '') || 0)
    );
    const seenIds = new Set<string>();
    const combinedMessages: ChatBotMessage[] = [];
    let latestTakeover = false;
    let takenOverBy = primary.takenOverBy;
    for (const s of sortedSiblings) {
      if (s.humanTakeover === true) {
        latestTakeover = true;
        takenOverBy = s.takenOverBy || takenOverBy;
      } else if (s.humanTakeover === false) {
        latestTakeover = false;
        takenOverBy = undefined;
      }
      for (const m of s.messages || []) {
        if (!m || !m.id || seenIds.has(m.id)) continue;
        seenIds.add(m.id);
        combinedMessages.push(m);
      }
    }
    combinedMessages.sort(
      (a, b) => (Date.parse(a.timestamp || '') || 0) - (Date.parse(b.timestamp || '') || 0)
    );
    return {
      conversation: {
        ...primary,
        humanTakeover: latestTakeover,
        takenOverBy,
        messages: combinedMessages,
      },
      wasDeleted,
    };
  }

  public appendConversationTurn(params: {
    conversationId?: string;
    visitorIp: string;
    botId: string;
    botName: string;
    customerMessage: ChatBotMessage;
    botMessage?: ChatBotMessage;
    sessionMemory?: ChatBotSessionMemory;
    customerPhone?: string;
    customerName?: string;
    customerAddress?: string;
    outcome?: ChatBotOutcome;
    isTest?: boolean;
    createdAtOverride?: string;
  }): ChatBotConversation {
    const state = this.readState();
    const now = params.createdAtOverride || new Date().toISOString();
    const convId =
      params.conversationId || `conv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    let conv = state.conversations.find((c) => c.id === convId);
    const isNew = !conv;

    if (!conv) {
      conv = {
        id: convId,
        visitorIp: params.visitorIp || 'unknown',
        botId: params.botId,
        botName: params.botName,
        outcome: params.outcome || 'inquiry',
        humanTakeover: false,
        isTest: Boolean(params.isTest),
        messages: [],
        sessionMemory: params.sessionMemory || {},
        createdAt: now,
        updatedAt: now,
      };
      state.conversations.unshift(conv);
      this.bumpDailyAggregate(state, params.botId, params.botName, 'conversations', params.isTest);
    }

    const custMsg = { ...params.customerMessage };
    const custMs = Date.parse(custMsg.timestamp || '') || 0;
    conv.messages.push(custMsg);
    if (params.botMessage) {
      const botMsg = { ...params.botMessage };
      const botMs = Date.parse(botMsg.timestamp || '') || 0;
      if (custMs > 0 && (botMs === 0 || botMs <= custMs)) {
        botMsg.timestamp = new Date(custMs + 1).toISOString();
      }
      conv.messages.push(botMsg);
    }
    conv.unreadCount = (conv.unreadCount || 0) + 1;
    if (params.sessionMemory) {
      conv.sessionMemory = { ...conv.sessionMemory, ...params.sessionMemory };
    }
    const normalizedPhone = normalizeBdPhone(
      params.customerPhone || conv.sessionMemory.collectedPhone || conv.customerPhone
    );
    if (normalizedPhone) conv.customerPhone = normalizedPhone;
    if (params.customerName || conv.sessionMemory.collectedName) {
      conv.customerName = params.customerName || conv.sessionMemory.collectedName;
    }
    if (params.customerAddress || conv.sessionMemory.collectedAddress) {
      conv.customerAddress = params.customerAddress || conv.sessionMemory.collectedAddress;
    }
    if (params.outcome && conv.outcome !== 'ordered') {
      const prevOutcome = conv.outcome;
      conv.outcome = params.outcome;
      if (params.outcome === 'agent_handoff') {
        conv.humanRequested = true;
        conv.humanRequestedAt = conv.humanRequestedAt || now;
        if (prevOutcome !== 'agent_handoff') {
          this.bumpDailyAggregate(state, conv.botId, conv.botName, 'agentHandoffs', conv.isTest);
        }
      }
      if (params.outcome === 'unanswered' && prevOutcome !== 'unanswered') {
        this.bumpDailyAggregate(state, conv.botId, conv.botName, 'unanswered', conv.isTest);
      }
    }
    conv.updatedAt = now;

    // Move to top (newest first)
    if (!isNew) {
      state.conversations = [conv, ...state.conversations.filter((c) => c.id !== conv!.id)];
    }

    // Update Customer Memory (§5b — separate from chat history, keyed by phone)
    if (normalizedPhone) {
      const existingMem = state.customerMemory[normalizedPhone];
      state.customerMemory[normalizedPhone] = {
        phone: normalizedPhone,
        name: conv.customerName || existingMem?.name,
        address: conv.customerAddress || existingMem?.address,
        lastBotId: conv.botId,
        pastOrderIds: existingMem?.pastOrderIds || [],
        lastSeenAt: now,
        updatedAt: now,
        isTest: existingMem ? Boolean(existingMem.isTest && conv.isTest) : Boolean(conv.isTest),
      };
    }

    // Keep storage bounded cleanly (max 1500 conversations in local JSON)
    if (state.conversations.length > 1500) {
      state.conversations = state.conversations.slice(0, 1500);
    }

    this.writeState(state);
    return conv;
  }

  public addStaffReply(
    conversationId: string,
    text: string,
    staffName: string,
    imageUrl?: string,
    options?: {
      messageId?: string;
      externalMessageId?: string;
      sourceBot?: string;
      sourceBotLabel?: string;
      timestamp?: string;
      eventType?: string;
      seq?: number;
      createIfMissing?: boolean;
      customerPhone?: string;
      customerName?: string;
      botId?: string;
      botName?: string;
      isTest?: boolean;
      staffId?: string;
    }
  ): ChatBotConversation | null {
    const state = this.readState();
    const canonPhone = normalizeBdPhone(options?.customerPhone || '');
    const { primary: foundPrimary, siblings } = this.findConversationWithSiblings(
      state.conversations,
      conversationId
    );
    let conv = foundPrimary;

    if (!conv && canonPhone) {
      const byPhone = state.conversations.find(
        (c) => normalizeBdPhone(c.customerPhone || c.sessionMemory?.collectedPhone || '') === canonPhone
      );
      if (byPhone) {
        conv = byPhone;
        if (!siblings.includes(byPhone)) siblings.push(byPhone);
      }
    }

    const now =
      options?.timestamp && !Number.isNaN(Date.parse(options.timestamp))
        ? options.timestamp
        : new Date().toISOString();

    if (!conv && options?.createIfMissing && (conversationId || canonPhone)) {
      const newConv: ChatBotConversation = {
        id: conversationId || `cust-${canonPhone}`,
        visitorIp: 'xadik-sync',
        botId: options.botId || 'brain-xadik_ai',
        botName: options.botName || 'XADIK AI',
        sourceBot: 'xadik_ai',
        sourceBotLabel: 'XADIK',
        customerPhone: canonPhone || 'ভিজিটর',
        customerName: options.customerName || 'স্টোরফ্রন্ট ক্রেতা',
        outcome: 'inquiry',
        humanTakeover: true,
        aiEnabled: false,
        unreadCount: 0,
        isTest: options.isTest ?? true,
        messages: [],
        sessionMemory: canonPhone ? { collectedPhone: canonPhone } : {},
        createdAt: now,
        updatedAt: now,
      };
      state.conversations.unshift(newConv);
      conv = newConv;
      siblings.push(newConv);
    }

    if (!conv) return null;

    const cleanText = text.trim();
    const msgId =
      options?.messageId || `staff-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const extId = options?.externalMessageId || options?.messageId || undefined;
    const alreadyHas = conv.messages.some(
      (m) =>
        m.id === msgId ||
        (extId && (m.externalMessageId === extId || m.id === extId)) ||
        (m.sender === 'staff' &&
          m.text.trim() === cleanText &&
          Math.abs((Date.parse(m.timestamp || '') || 0) - (Date.parse(now) || 0)) <= 120_000)
    );
    if (!alreadyHas) {
      conv.messages.push({
        id: msgId,
        externalMessageId: extId,
        sender: 'staff',
        senderType: 'staff',
        sourceBot: options?.sourceBot || 'human',
        sourceBotLabel: options?.sourceBotLabel || 'Human',
        eventType: options?.eventType,
        seq: options?.seq,
        text: cleanText,
        timestamp: now,
        staffName: staffName || 'Staff',
        ...(options?.staffId ? { staffId: options.staffId } : {}),
        imageUrl: imageUrl || undefined,
        readStatus: 'read',
      });
      conv.messages.sort((a, b) => {
        const ta = Date.parse(a.timestamp || '') || 0;
        const tb = Date.parse(b.timestamp || '') || 0;
        if (ta !== tb) return ta - tb;
        const rank = (s?: string) => (s === 'customer' ? 0 : s === 'bot' ? 1 : 2);
        return rank(a.sender) - rank(b.sender);
      });
    }
    for (const s of siblings) {
      s.humanTakeover = true;
      s.humanRequested = false;
      (s as any).aiEnabled = false;
      s.unreadCount = 0;
      s.takenOverBy = staffName || 'Staff';
      s.takenOverAt = s.takenOverAt || now;
      s.updatedAt = now;
    }
    this.writeState(state);
    return conv;
  }

  public takeoverConversation(
    conversationId: string,
    staffName: string
  ): ChatBotConversation | null {
    const state = this.readState();
    const { primary: conv, siblings } = this.findConversationWithSiblings(
      state.conversations,
      conversationId
    );
    if (!conv) return null;

    const now = new Date().toISOString();
    for (const s of siblings) {
      const wasHuman = Boolean(s.humanTakeover);
      s.humanTakeover = true;
      s.humanRequested = false;
      (s as any).aiEnabled = false;
      s.unreadCount = 0;
      s.takenOverBy = staffName || 'Staff';
      s.takenOverAt = !wasHuman || !s.takenOverAt ? now : s.takenOverAt;
      s.updatedAt = now;
    }
    this.writeState(state);
    return conv;
  }

  public markConversationRead(conversationId: string): ChatBotConversation | null {
    const state = this.readState();
    const conv = state.conversations.find((c) => c.id === conversationId);
    if (!conv) return null;
    conv.unreadCount = 0;
    this.writeState(state);
    return conv;
  }

  public flagHumanRequest(
    conversationId: string,
    customerName?: string,
    customerPhone?: string
  ): ChatBotConversation | null {
    const state = this.readState();
    const conv = state.conversations.find((c) => c.id === conversationId);
    if (!conv) return null;
    const now = new Date().toISOString();
    conv.humanRequested = true;
    conv.humanRequestedAt = now;
    conv.unreadCount = (conv.unreadCount || 0) + 1;
    if (conv.outcome !== 'ordered') {
      conv.outcome = 'agent_handoff';
    }
    if (customerName) conv.customerName = customerName;
    if (customerPhone) conv.customerPhone = normalizeBdPhone(customerPhone) || customerPhone;
    conv.updatedAt = now;
    this.writeState(state);
    return conv;
  }

  public setCustomerBlocked(
    conversationId: string,
    blocked: boolean
  ): ChatBotConversation | null {
    const state = this.readState();
    const conv = state.conversations.find((c) => c.id === conversationId);
    if (!conv) return null;
    conv.customerBlocked = blocked;
    conv.updatedAt = new Date().toISOString();
    this.writeState(state);
    return conv;
  }

  public releaseHumanTakeover(conversationId: string): ChatBotConversation | null {
    const state = this.readState();
    const { primary: conv, siblings } = this.findConversationWithSiblings(
      state.conversations,
      conversationId
    );
    if (!conv) return null;

    const now = new Date().toISOString();
    for (const s of siblings) {
      s.humanTakeover = false;
      s.humanRequested = false;
      (s as any).aiEnabled = true;
      s.takenOverBy = undefined;
      s.takenOverAt = undefined;
      s.updatedAt = now;
    }
    this.writeState(state);
    return conv;
  }

  public recordBotOrderConversion(params: {
    orderId: string;
    conversationId?: string;
    botId: string;
    botName: string;
    customerPhone?: string;
    customerName?: string;
    customerAddress?: string;
    isTest?: boolean;
  }) {
    const state = this.readState();
    const now = new Date().toISOString();
    let isTest = Boolean(params.isTest);

    if (params.conversationId) {
      const conv = state.conversations.find((c) => c.id === params.conversationId);
      if (conv) {
        if (conv.isTest) isTest = true;
        conv.outcome = 'ordered';
        conv.orderId = params.orderId;
        conv.updatedAt = now;
        if (params.customerPhone) conv.customerPhone = normalizeBdPhone(params.customerPhone) || conv.customerPhone;
        if (params.customerName) conv.customerName = params.customerName;
        if (params.customerAddress) conv.customerAddress = params.customerAddress;
      }
    }

    const phone = normalizeBdPhone(params.customerPhone);
    if (phone) {
      const existing = state.customerMemory[phone];
      const pastOrderIds = Array.from(new Set([params.orderId, ...(existing?.pastOrderIds || [])]));
      state.customerMemory[phone] = {
        phone,
        name: params.customerName || existing?.name,
        address: params.customerAddress || existing?.address,
        lastBotId: params.botId,
        pastOrderIds,
        lastSeenAt: now,
        updatedAt: now,
        isTest: existing ? Boolean(existing.isTest && isTest) : isTest,
      };
    }

    this.bumpDailyAggregate(state, params.botId, params.botName, 'orders', isTest);
    this.writeState(state);
  }

  public listConversations(params: {
    page?: number;
    limit?: number;
    search?: string;
    outcome?: string;
    filter?: string;
    botId?: string;
    includeTest?: boolean;
    onlyTest?: boolean;
    blockedIpsSet?: Set<string>;
  }) {
    // Lazy expiry check on read (§5A)
    this.runRetentionCleanup();
    const state = this.readState();

    // Count IP frequencies to flag repeat-IP visitors (§6)
    const ipCounts = new Map<string, number>();
    for (const c of state.conversations) {
      if (c.visitorIp && c.visitorIp !== 'unknown') {
        ipCounts.set(c.visitorIp, (ipCounts.get(c.visitorIp) || 0) + 1);
      }
    }

    const baseItems = state.conversations.filter((c) => {
      if (params.onlyTest) return Boolean(c.isTest);
      if (!params.includeTest && c.isTest) return false;
      return true;
    });

    const isHumanNeeded = (c: ChatBotConversation) =>
      !c.humanTakeover &&
      (c.humanRequested === true ||
        (c.outcome === 'agent_handoff' && c.humanRequested !== false));
    const isHuman = (c: ChatBotConversation) => Boolean(c.humanTakeover) || isHumanNeeded(c);

    const filterCounts = {
      all: baseItems.length,
      unread: baseItems.filter((c) => (c.unreadCount || 0) > 0).length,
      human_needed: baseItems.filter(isHumanNeeded).length,
      human_takeover: baseItems.filter((c) => Boolean(c.humanTakeover)).length,
      ai_active: baseItems.filter((c) => !isHuman(c) && (c as any).aiEnabled !== false).length,
    };

    let items = baseItems;
    if (params.filter === 'unread') {
      items = items.filter((c) => (c.unreadCount || 0) > 0);
    } else if (params.filter === 'human') {
      items = items.filter(isHuman);
    } else if (params.filter === 'human_needed') {
      items = items.filter(isHumanNeeded);
    } else if (params.filter === 'ai_active') {
      items = items.filter((c) => !isHuman(c) && (c as any).aiEnabled !== false);
    }

    if (params.outcome && params.outcome !== 'all') {
      items = items.filter((c) => c.outcome === params.outcome);
    }
    if (params.botId && params.botId !== 'all') {
      items = items.filter((c) => c.botId === params.botId);
    }
    if (params.search && params.search.trim()) {
      const q = params.search.trim().toLowerCase();
      items = items.filter((c) => {
        if ((c.customerPhone || '').toLowerCase().includes(q)) return true;
        if ((c.customerName || '').toLowerCase().includes(q)) return true;
        if ((c.visitorIp || '').toLowerCase().includes(q)) return true;
        if ((c.orderId || '').toLowerCase().includes(q)) return true;
        return c.messages.some((m) => (m.text || '').toLowerCase().includes(q));
      });
    }

    const total = items.length;
    const limit = Math.max(1, Math.min(100, Number(params.limit || 20)));
    const page = Math.max(1, Number(params.page || 1));
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;

    const paginated = items.slice(start, start + limit).map((c) => ({
      ...c,
      isRepeatIp: Boolean(c.visitorIp && c.visitorIp !== 'unknown' && (ipCounts.get(c.visitorIp) || 0) > 1),
      isBlockedIp: Boolean(
        c.customerBlocked || (params.blockedIpsSet && c.visitorIp && params.blockedIpsSet.has(c.visitorIp))
      ),
    }));

    return {
      items: paginated,
      total,
      page: safePage,
      limit,
      totalPages,
      filterCounts,
      storageStartedAt: state.storageStartedAt,
    };
  }

  // Manual deletion (§5A) — NEVER deletes orders or customer memory!
  public deleteConversation(conversationId: string): boolean {
    const state = this.readState();
    const exists = state.conversations.some((c) => c.id === conversationId);
    if (!exists) return false;

    state.conversations = state.conversations.filter((c) => c.id !== conversationId);
    state.deletedConversationIds = Array.from(
      new Set([...state.deletedConversationIds, conversationId])
    ).slice(-2000);
    this.writeState(state);
    return true;
  }

  public deleteConversationsByCustomer(phone: string): number {
    const normalized = normalizeBdPhone(phone) || phone.trim();
    const state = this.readState();
    const matching = state.conversations.filter(
      (c) => (c.customerPhone || '') === normalized || (c.customerPhone || '') === phone.trim()
    );
    if (matching.length === 0) return 0;

    const removedIds = matching.map((c) => c.id);
    const removedSet = new Set(removedIds);
    state.conversations = state.conversations.filter((c) => !removedSet.has(c.id));
    state.deletedConversationIds = Array.from(
      new Set([...state.deletedConversationIds, ...removedIds])
    ).slice(-2000);
    this.writeState(state);
    return removedIds.length;
  }

  public clearAllConversations(): number {
    const state = this.readState();
    const count = state.conversations.length;
    if (count === 0) return 0;
    const removedIds = state.conversations.map((c) => c.id);
    state.conversations = [];
    state.deletedConversationIds = Array.from(
      new Set([...state.deletedConversationIds, ...removedIds])
    ).slice(-2000);
    this.writeState(state);
    return count;
  }

  // Customer Memory (§5b — separate from chat history, cleared ONLY via "ভুলে যাও")
  public getCustomerMemory(phone: string): ChatBotCustomerMemory | null {
    const norm = normalizeBdPhone(phone);
    if (!norm) return null;
    const state = this.readState();
    return state.customerMemory[norm] || null;
  }

  public listCustomerMemories(includeTest = false): ChatBotCustomerMemory[] {
    const state = this.readState();
    return Object.values(state.customerMemory)
      .filter((m) => (includeTest ? true : !m.isTest))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  public forgetCustomerMemory(phone: string): boolean {
    const norm = normalizeBdPhone(phone) || phone.trim();
    const state = this.readState();
    if (!state.customerMemory[norm]) return false;
    delete state.customerMemory[norm];
    this.writeState(state);
    return true;
  }

  // Unanswered Queue & Saved Q&A Pairs (§7)
  public recordUnanswered(params: {
    question: string;
    conversationId?: string;
    botId?: string;
    botName?: string;
    visitorIp?: string;
    isTest?: boolean;
  }): ChatBotUnansweredItem {
    const state = this.readState();
    const item: ChatBotUnansweredItem = {
      id: `unans-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      question: params.question.trim(),
      conversationId: params.conversationId,
      botId: params.botId,
      botName: params.botName,
      visitorIp: params.visitorIp,
      createdAt: new Date().toISOString(),
      status: 'open',
      isTest: Boolean(params.isTest),
    };
    state.unanswered.unshift(item);
    if (state.unanswered.length > 500) {
      state.unanswered = state.unanswered.slice(0, 500);
    }
    this.writeState(state);
    return item;
  }

  public listUnanswered(includeTest = false): ChatBotUnansweredItem[] {
    const state = this.readState();
    return state.unanswered.filter((u) => (includeTest ? true : !u.isTest));
  }

  public listSavedQAs(): ChatBotSavedQA[] {
    return this.readState().savedQAs;
  }

  public upsertSavedQA(input: { id?: string; question: string; reply: string }): ChatBotSavedQA {
    const state = this.readState();
    const now = new Date().toISOString();
    const idx = input.id ? state.savedQAs.findIndex((q) => q.id === input.id) : -1;

    if (idx >= 0) {
      state.savedQAs[idx] = {
        ...state.savedQAs[idx],
        question: input.question.trim(),
        reply: input.reply.trim(),
        updatedAt: now,
      };
      this.writeState(state);
      return state.savedQAs[idx];
    }

    const created: ChatBotSavedQA = {
      id: `qa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      question: input.question.trim(),
      reply: input.reply.trim(),
      hitCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    state.savedQAs.unshift(created);
    this.writeState(state);
    return created;
  }

  public recordSavedQAHit(qaId: string) {
    const state = this.readState();
    const item = state.savedQAs.find((q) => q.id === qaId);
    if (!item) return;
    item.hitCount = (item.hitCount || 0) + 1;
    this.writeState(state);
  }

  public deleteSavedQA(qaId: string): boolean {
    const state = this.readState();
    const before = state.savedQAs.length;
    state.savedQAs = state.savedQAs.filter((q) => q.id !== qaId);
    if (state.savedQAs.length === before) return false;
    this.writeState(state);
    return true;
  }

  public resolveUnansweredWithQA(
    unansweredId: string,
    reply: string,
    customQuestion?: string
  ): { item: ChatBotUnansweredItem; qa: ChatBotSavedQA } | null {
    const state = this.readState();
    const item = state.unanswered.find((u) => u.id === unansweredId);
    if (!item) return null;

    const now = new Date().toISOString();
    const qa: ChatBotSavedQA = {
      id: `qa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      question: (customQuestion || item.question).trim(),
      reply: reply.trim(),
      hitCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    state.savedQAs.unshift(qa);
    item.status = 'resolved';
    item.resolvedPairId = qa.id;
    this.writeState(state);
    return { item, qa };
  }

  // §1A Purge ALL Test Data ("সব টেস্ট ডেটা মুছুন")
  public getTestDataSummary(): {
    testConversations: number;
    testUnanswered: number;
    testMemories: number;
    testOrderIds: string[];
  } {
    const state = this.readState();
    const testConvs = state.conversations.filter((c) => c.isTest);
    const testOrderIds = Array.from(
      new Set(testConvs.map((c) => c.orderId).filter(Boolean) as string[])
    );
    const testUnans = state.unanswered.filter((u) => u.isTest);
    const testMems = Object.values(state.customerMemory).filter((m) => m.isTest);
    return {
      testConversations: testConvs.length,
      testUnanswered: testUnans.length,
      testMemories: testMems.length,
      testOrderIds,
    };
  }

  public purgeAllTestData(): {
    removedConversations: number;
    removedUnanswered: number;
    removedMemories: number;
    removedOrderIds: string[];
  } {
    const state = this.readState();
    const testConvs = state.conversations.filter((c) => c.isTest);
    const removedOrderIds = Array.from(
      new Set(testConvs.map((c) => c.orderId).filter(Boolean) as string[])
    );
    const removedConversations = testConvs.length;
    state.conversations = state.conversations.filter((c) => !c.isTest);

    const beforeUnans = state.unanswered.length;
    state.unanswered = state.unanswered.filter((u) => !u.isTest);
    const removedUnanswered = beforeUnans - state.unanswered.length;

    let removedMemories = 0;
    for (const [phone, mem] of Object.entries(state.customerMemory)) {
      if (mem.isTest) {
        delete state.customerMemory[phone];
        removedMemories++;
      }
    }

    this.writeState(state);
    return {
      removedConversations,
      removedUnanswered,
      removedMemories,
      removedOrderIds,
    };
  }

  // Pre-computed Analytics (§8 & §9 — reads pre-computed aggregates, never scans all chats!)
  public getAnalyticsSummary(fromYmd?: string, toYmd?: string): {
    daily: ChatBotDailyAggregate[];
    byBot: Array<{
      botId: string;
      botName: string;
      conversations: number;
      orders: number;
      unanswered: number;
      agentHandoffs: number;
      conversionRate: number;
    }>;
    totals: {
      conversations: number;
      orders: number;
      unanswered: number;
      agentHandoffs: number;
      conversionRate: number;
    };
    deletedConversationIds: string[];
  } {
    const state = this.readState();
    const daily = state.dailyAggregates
      .filter((row) => {
        if (fromYmd && row.date < fromYmd) return false;
        if (toYmd && row.date > toYmd) return false;
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    const botMap = new Map<
      string,
      { botId: string; botName: string; conversations: number; orders: number; unanswered: number; agentHandoffs: number }
    >();

    let totalConversations = 0;
    let totalOrders = 0;
    let totalUnanswered = 0;
    let totalAgentHandoffs = 0;

    for (const row of daily) {
      totalConversations += row.conversations || 0;
      totalOrders += row.orders || 0;
      totalUnanswered += row.unanswered || 0;
      totalAgentHandoffs += row.agentHandoffs || 0;

      const cur = botMap.get(row.botId) || {
        botId: row.botId,
        botName: row.botName,
        conversations: 0,
        orders: 0,
        unanswered: 0,
        agentHandoffs: 0,
      };
      cur.conversations += row.conversations || 0;
      cur.orders += row.orders || 0;
      cur.unanswered += row.unanswered || 0;
      cur.agentHandoffs += row.agentHandoffs || 0;
      botMap.set(row.botId, cur);
    }

    const byBot = Array.from(botMap.values()).map((b) => ({
      ...b,
      conversionRate:
        b.conversations > 0 ? Number(((b.orders / b.conversations) * 100).toFixed(1)) : 0,
    }));

    return {
      daily,
      byBot,
      totals: {
        conversations: totalConversations,
        orders: totalOrders,
        unanswered: totalUnanswered,
        agentHandoffs: totalAgentHandoffs,
        conversionRate:
          totalConversations > 0
            ? Number(((totalOrders / totalConversations) * 100).toFixed(1))
            : 0,
      },
      deletedConversationIds: state.deletedConversationIds,
    };
  }
}

export const chatBotStore = new ChatBotServerStore();
