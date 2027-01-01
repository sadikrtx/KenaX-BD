/**
 * KenaX BD — Shared Chatbot Persistence, 7-Engine Registry, Rules, Memory & Bot Orders Store.
 *
 * Shared by `ai-chat-routes.js` and `integration-api-routes.js` (zero circular imports).
 * Every store is strictly bucket-isolated (`test:*` vs `production:*`) and uses
 * KV + TEST Firestore strongly consistent fallback + in-isolate cache.
 */

import {
  isTestFirestoreAvailable,
  readTestFirestoreDoc,
  writeTestFirestoreDoc,
} from './firestore-store.js';

export const AI_ENGINE_REGISTRY = [
  {
    key: 'kenax',
    frontendKey: 'kenax_default',
    brainId: 'brain-kenax-default',
    label: 'KenaX Built-in AI',
    shortLabel: 'KenaX Built-in',
    models: ['gemini-helium','gemini-4-hydrogen','gemini-3.8-flash','gemini-3.6-flash','gemini-3.5-flash-lite','gemini-3-flash-preview'],
    defaultModel: 'gemini-helium',
    requiresKey: false,
    isBuiltIn: true,
    isWidget: false,
    isOff: false,
  },
  {
    key: 'gemini',
    frontendKey: 'gemini',
    brainId: 'brain-gemini',
    label: 'Google Gemini',
    shortLabel: 'Gemini',
    models: ['gemini-helium','gemini-4-hydrogen','gemini-3.8-flash','gemini-3.6-flash','gemini-3.5-flash-lite','gemini-3-flash-preview'],
    defaultModel: 'gemini-helium',
    requiresKey: true,
    isBuiltIn: false,
    isWidget: false,
    isOff: false,
  },
  {
    key: 'openai',
    frontendKey: 'openai',
    brainId: 'brain-openai',
    label: 'OpenAI',
    shortLabel: 'OpenAI',
    models: ['gpt-4o-mini', 'gpt-4o'],
    defaultModel: 'gpt-4o-mini',
    requiresKey: true,
    isBuiltIn: false,
    isWidget: false,
    isOff: false,
  },
  {
    key: 'grok',
    frontendKey: 'xai_grok',
    brainId: 'brain-grok',
    label: 'xAI Grok',
    shortLabel: 'Grok',
    models: ['grok-4.7', 'grok-420-reasoning'],
    defaultModel: 'grok-4.7',
    requiresKey: true,
    isBuiltIn: false,
    isWidget: false,
    isOff: false,
  },
  {
    key: 'claude',
    frontendKey: 'anthropic',
    brainId: 'brain-claude',
    label: 'Anthropic Claude',
    shortLabel: 'Claude',
    models: ['claude-sonnet-5-6', 'claude-opus-5-6'],
    defaultModel: 'claude-sonnet-5-6',
    requiresKey: true,
    isBuiltIn: false,
    isWidget: false,
    isOff: false,
  },
  {
    key: 'custom',
    frontendKey: 'muse_custom',
    brainId: 'brain-custom',
    label: 'Muse AI / Custom Provider',
    shortLabel: 'Muse AI',
    models: ['muse-pro', 'muse-mini'],
    defaultModel: 'muse-pro',
    requiresKey: true,
    isBuiltIn: false,
    isWidget: false,
    isOff: false,
  },
  {
    key: 'xadik_ai',
    frontendKey: 'xadik_ai',
    brainId: 'brain-xadik-ai',
    label: 'XADIK AI',
    shortLabel: 'XADIK',
    models: ['xadik-bot-v2', 'xadik-widget'],
    defaultModel: 'xadik-bot-v2',
    requiresKey: false,
    isBuiltIn: false,
    isWidget: true,
    isOff: false,
  },
  {
    key: 'off',
    frontendKey: 'off',
    brainId: 'brain-off',
    label: 'No Chatbot (OFF)',
    shortLabel: 'OFF (বন্ধ)',
    models: ['off'],
    defaultModel: 'off',
    requiresKey: false,
    isBuiltIn: false,
    isWidget: false,
    isOff: true,
  },
];

export const AI_PROVIDER_LABELS = Object.fromEntries(
  AI_ENGINE_REGISTRY.map((e) => [e.key, e.label])
);

export const AI_PROVIDER_DEFAULTS = Object.fromEntries(
  AI_ENGINE_REGISTRY.map((e) => [e.key, e.defaultModel])
);

export const AI_PROVIDER_MODELS = Object.fromEntries(
  AI_ENGINE_REGISTRY.map((e) => [e.key, e.models])
);

export const PROVIDER_FRONTEND_ALIASES = Object.fromEntries(
  AI_ENGINE_REGISTRY.map((e) => [e.frontendKey, e.key])
);

export const MAX_STORED_CONVERSATIONS = 100;
export const MAX_MESSAGES_PER_CONVERSATION = 80;
export const MAX_CHAT_TEXT_LENGTH = 2000;
export const MAX_STORED_ORDERS = 300;
export const MAX_STORED_MEMORIES = 300;
export const MAX_STORED_UNANSWERED = 150;
export const KV_CACHE_TTL_MIN_SECONDS = 60;

export function resolveEnvBucket(targetEnv) {
  return String(targetEnv || '').toLowerCase() === 'production' ? 'production' : 'test';
}

export function normalizeAiProvider(rawProvider) {
  const p = String(rawProvider || 'kenax').trim().toLowerCase();
  if (
    p === 'off' ||
    p === 'none' ||
    p === 'disabled' ||
    p === 'no_chatbot' ||
    p === 'no-chatbot' ||
    p === 'brain-off'
  ) {
    return 'off';
  }
  if (p === 'xadik' || p === 'xadik-ai' || p === 'xadik_ai' || p === 'brain-xadik-ai') return 'xadik_ai';
  if (p === 'muse' || p === 'muse_ai' || p === 'muse_custom' || p === 'custom' || p === 'brain-custom') return 'custom';
  if (p === 'xai_grok' || p === 'xai' || p === 'grok' || p === 'brain-grok') return 'grok';
  if (p === 'anthropic' || p === 'claude' || p === 'brain-claude') return 'claude';
  if (
    p === 'built-in' ||
    p === 'builtin' ||
    p === 'kenax_default' ||
    p === 'kenax_builtin' ||
    p === 'kenax' ||
    p === 'brain-kenax-default' ||
    p === 'kenax-default'
  ) {
    return 'kenax';
  }
  if (p === 'gemini' || p === 'google' || p === 'google_gemini' || p === 'brain-gemini') return 'gemini';
  if (p === 'openai' || p === 'chatgpt' || p === 'gpt' || p === 'brain-openai') return 'openai';
  return AI_PROVIDER_LABELS[p] ? p : 'custom';
}

export function getEngineSpec(rawProvider) {
  const key = normalizeAiProvider(rawProvider);
  return AI_ENGINE_REGISTRY.find((e) => e.key === key) || AI_ENGINE_REGISTRY[0];
}

export function getSourceBotLabel(sourceBot) {
  const raw = String(sourceBot || '').trim().toLowerCase();
  if (!raw) return 'KenaX Built-in';
  if (raw === 'human' || raw === 'staff' || raw === 'agent') return 'Human';
  if (raw === 'customer' || raw === 'user') return 'Customer';
  if (raw === 'system') return 'System';
  if (raw === 'rules' || raw === 'rule') return 'Rule';
  if (raw === 'off' || raw === 'none' || raw === 'disabled' || raw === 'brain-off') return 'OFF (বন্ধ)';
  const spec = AI_ENGINE_REGISTRY.find(
    (e) =>
      e.key === raw ||
      e.frontendKey === raw ||
      e.brainId === raw ||
      raw.includes(e.key)
  );
  if (spec) return spec.shortLabel;
  if (raw.includes('xadik')) return 'XADIK';
  if (raw.includes('gemini')) return 'Gemini';
  if (raw.includes('openai') || raw.includes('gpt')) return 'OpenAI';
  if (raw.includes('claude') || raw.includes('anthropic')) return 'Claude';
  if (raw.includes('grok') || raw.includes('xai')) return 'Grok';
  if (raw.includes('muse')) return 'Muse AI';
  return 'KenaX Built-in';
}

export function normalizePhoneKey(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('8801') && digits.length === 13) return '0' + digits.slice(3);
  if (digits.startsWith('880') && digits.length >= 12) return '0' + digits.slice(3);
  return digits.slice(-11);
}

// ============================================================================
// GENERIC PER-BUCKET JSON STORE (KV + TEST FIRESTORE + IN-MEMORY FALLBACK)
// ============================================================================

const inMemoryStores = new Map();
const inMemoryStoreLoadedAt = new Map();
const STORE_FAST_CACHE_TTL_MS = 5000;

export function resetChatbotStoresForTest() {
  inMemoryStores.clear();
  inMemoryStoreLoadedAt.clear();
}

function storeKey(bucket, name) {
  return `${bucket}:${name}`;
}

function fsDocIdFor(name) {
  return `worker_test_${name}`;
}

async function kvGetJsonSafe(env, key) {
  if (!env || !env.INTEGRATIONS_KV) return null;
  try {
    const raw = await env.INTEGRATIONS_KV.get(key, {
      type: 'text',
      cacheTtl: KV_CACHE_TTL_MIN_SECONDS,
    });
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function kvPutJsonSafe(env, key, value) {
  if (!env || !env.INTEGRATIONS_KV) return false;
  try {
    await env.INTEGRATIONS_KV.put(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function pickNewer(a, b) {
  if (!a) return b || null;
  if (!b) return a || null;
  const ta = String(a.updatedAt || '');
  const tb = String(b.updatedAt || '');
  if (tb > ta) return b;
  return a;
}

export async function loadBucketJsonStore(env, targetEnv, storeName, defaultFactory, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const key = storeKey(bucket, storeName);
  const mem = inMemoryStores.get(key);
  const loadedAt = inMemoryStoreLoadedAt.get(key) || 0;
  // Serve hot in-isolate reads instantly without redundant KV+Firestore roundtrips
  if (mem && Date.now() - loadedAt < STORE_FAST_CACHE_TTL_MS) {
    return mem;
  }

  const kvPromise = kvGetJsonSafe(env, key);
  const fsPromise =
    bucket === 'test' && isTestFirestoreAvailable(env)
      ? readTestFirestoreDoc(env, fsDocIdFor(storeName), fetchImpl)
          .then((fsRes) => {
            if (fsRes.ok && fsRes.payload) {
              try { return JSON.parse(fsRes.payload); } catch { return null; }
            }
            return null;
          })
          .catch(() => null)
      : Promise.resolve(null);

  const [kvData, fsData] = await Promise.all([kvPromise, fsPromise]);
  let chosen = pickNewer(kvData, fsData);
  if (mem) {
    chosen = pickNewer(chosen, mem);
  }
  if (!chosen || typeof chosen !== 'object') {
    const empty = defaultFactory();
    return empty;
  }
  inMemoryStores.set(key, chosen);
  inMemoryStoreLoadedAt.set(key, Date.now());
  return chosen;
}

export async function saveBucketJsonStore(env, targetEnv, storeName, data, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const key = storeKey(bucket, storeName);
  const nowIso = new Date().toISOString();
  const payload = {
    ...data,
    env: bucket,
    updatedAt: data?.updatedAt && data.updatedAt > nowIso ? data.updatedAt : nowIso,
  };
  inMemoryStores.set(key, payload);
  inMemoryStoreLoadedAt.set(key, Date.now());
  const kvWrite = kvPutJsonSafe(env, key, payload);
  const fsWrite =
    bucket === 'test' && isTestFirestoreAvailable(env)
      ? writeTestFirestoreDoc(env, fsDocIdFor(storeName), JSON.stringify(payload), fetchImpl).catch(() => null)
      : Promise.resolve(null);
  await Promise.all([kvWrite, fsWrite]);
  return payload;
}

// ============================================================================
// 1. ACTIVE ENGINE (SINGLE SOURCE OF TRUTH)
// ============================================================================

export async function readActiveEngine(env, targetEnv, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const data = await loadBucketJsonStore(
    env,
    bucket,
    'ai_active_engine',
    () => ({
      activeProvider: 'kenax',
      activeBrainId: 'brain-kenax-default',
      activeModel: AI_PROVIDER_DEFAULTS.kenax,
      updatedAt: null,
    }),
    fetchImpl
  );
  const activeProvider = normalizeAiProvider(data.activeProvider || 'kenax');
  const spec = getEngineSpec(activeProvider);
  return {
    env: bucket,
    activeProvider,
    activeFrontendKey: spec.frontendKey,
    activeBrainId: spec.brainId,
    activeLabel: spec.label,
    activeShortLabel: spec.shortLabel,
    activeModel: String(data.activeModel || spec.defaultModel).trim() || spec.defaultModel,
    models: spec.models,
    isOff: activeProvider === 'off',
    updatedAt: data.updatedAt || null,
  };
}

export async function writeActiveEngine(env, targetEnv, { provider, model }, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const activeProvider = normalizeAiProvider(provider);
  const spec = getEngineSpec(activeProvider);
  const activeModel = String(model || spec.defaultModel).trim() || spec.defaultModel;
  const saved = await saveBucketJsonStore(
    env,
    bucket,
    'ai_active_engine',
    {
      activeProvider,
      activeFrontendKey: spec.frontendKey,
      activeBrainId: spec.brainId,
      activeLabel: spec.label,
      activeShortLabel: spec.shortLabel,
      activeModel,
      isOff: activeProvider === 'off',
    },
    fetchImpl
  );
  return {
    env: bucket,
    activeProvider: saved.activeProvider,
    activeFrontendKey: saved.activeFrontendKey,
    activeBrainId: saved.activeBrainId,
    activeLabel: saved.activeLabel,
    activeShortLabel: saved.activeShortLabel,
    activeModel: saved.activeModel,
    models: spec.models,
    isOff: saved.activeProvider === 'off',
    updatedAt: saved.updatedAt,
  };
}

// ============================================================================
// 2. CONVERSATIONS STORE (IMMUTABLE SOURCE BOT PER CONVERSATION & MESSAGE)
// ============================================================================

export function getChatConversationsKvKey(envBucket) {
  return `${resolveEnvBucket(envBucket)}:chatbot_conversations`;
}

export async function loadConversationsStore(env, targetEnv, fetchImpl = fetch) {
  const data = await loadBucketJsonStore(
    env,
    targetEnv,
    'chatbot_conversations',
    () => ({ items: [], storageStartedAt: new Date().toISOString() }),
    fetchImpl
  );
  if (!Array.isArray(data.items)) {
    data.items = [];
  }
  return data;
}

export async function saveConversationsStore(env, targetEnv, store, fetchImpl = fetch) {
  const trimmed = {
    storageStartedAt: store.storageStartedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    items: (Array.isArray(store.items) ? store.items : [])
      .slice(0, MAX_STORED_CONVERSATIONS)
      .map((conv) => ({
        ...conv,
        messages: (Array.isArray(conv.messages) ? conv.messages : []).slice(-MAX_MESSAGES_PER_CONVERSATION),
      })),
  };
  return saveBucketJsonStore(env, targetEnv, 'chatbot_conversations', trimmed, fetchImpl);
}

// ============================================================================
// 3. BOT SETTINGS, KNOWLEDGE BASE, RULES & TEMPLATES, RETENTION
// ============================================================================

export async function loadChatbotSettingsStore(env, targetEnv, fetchImpl = fetch) {
  return loadBucketJsonStore(
    env,
    targetEnv,
    'chatbot_settings',
    () => ({
      botEnabled: true,
      botName: 'KenaX AI Assistant',
      welcomeMessage: 'আসসালামু আলাইকুম! আমি আপনার শপিং অ্যাসিস্ট্যান্ট। কীভাবে সাহায্য করতে পারি?',
      systemPrompt: '',
      knowledgeBase: '',
      fallbackMessage: 'দুঃখিত, এই প্রশ্নটি বুঝতে পারিনি। আপনি চাইলে আমাদের সাপোর্ট টিমের সাথে কথা বলতে পারেন।',
      brandTone: 'friendly',
      language: 'bn',
      orderTakingEnabled: true,
      updatedBy: 'kenax',
      updatedAt: null,
    }),
    fetchImpl
  );
}

export async function saveChatbotSettingsStore(env, targetEnv, nextSettings, fetchImpl = fetch) {
  const current = await loadChatbotSettingsStore(env, targetEnv, fetchImpl);
  const incomingUpdatedAt = nextSettings?.updatedAt ? String(nextSettings.updatedAt) : '';
  if (incomingUpdatedAt && current.updatedAt && incomingUpdatedAt < current.updatedAt && nextSettings.respectLww) {
    return { applied: false, settings: current };
  }
  const merged = {
    ...current,
    ...(nextSettings.botEnabled !== undefined || nextSettings.aiBotEnabled !== undefined
      ? { botEnabled: Boolean(nextSettings.botEnabled ?? nextSettings.aiBotEnabled) }
      : {}),
    ...(nextSettings.botName !== undefined || nextSettings.aiBotName !== undefined
      ? { botName: String(nextSettings.botName ?? nextSettings.aiBotName ?? '').trim().slice(0, 80) || current.botName }
      : {}),
    ...(nextSettings.welcomeMessage !== undefined || nextSettings.aiBotWelcomeMessage !== undefined
      ? { welcomeMessage: String(nextSettings.welcomeMessage ?? nextSettings.aiBotWelcomeMessage ?? '').slice(0, 600) }
      : {}),
    ...(nextSettings.systemPrompt !== undefined || nextSettings.aiBotPrompt !== undefined
      ? { systemPrompt: String(nextSettings.systemPrompt ?? nextSettings.aiBotPrompt ?? '').slice(0, 4000) }
      : {}),
    ...(nextSettings.knowledgeBase !== undefined ? { knowledgeBase: String(nextSettings.knowledgeBase || '').slice(0, 12000) } : {}),
    ...(nextSettings.fallbackMessage !== undefined ? { fallbackMessage: String(nextSettings.fallbackMessage || '').slice(0, 600) } : {}),
    ...(nextSettings.brandTone !== undefined ? { brandTone: String(nextSettings.brandTone || 'friendly').slice(0, 40) } : {}),
    ...(nextSettings.language !== undefined ? { language: String(nextSettings.language || 'bn').slice(0, 20) } : {}),
    ...(nextSettings.orderTakingEnabled !== undefined || nextSettings.aiBotAllowOrdering !== undefined
      ? { orderTakingEnabled: Boolean(nextSettings.orderTakingEnabled ?? nextSettings.aiBotAllowOrdering) }
      : {}),
    ...(nextSettings.aiBotShowExactStock !== undefined ? { showExactStock: Boolean(nextSettings.aiBotShowExactStock) } : {}),
    ...(nextSettings.aiBotWorkingHours !== undefined ? { workingHours: nextSettings.aiBotWorkingHours } : {}),
    ...(nextSettings.aiBotProfiles !== undefined ? { profiles: nextSettings.aiBotProfiles } : {}),
    ...(nextSettings.profileTemplates !== undefined ? { profileTemplates: nextSettings.profileTemplates } : {}),
    ...(nextSettings.updatedBy ? { updatedBy: String(nextSettings.updatedBy).slice(0, 40) } : {}),
    updatedAt: incomingUpdatedAt && incomingUpdatedAt > new Date().toISOString()
      ? incomingUpdatedAt
      : new Date().toISOString(),
  };
  const saved = await saveBucketJsonStore(env, targetEnv, 'chatbot_settings', merged, fetchImpl);
  return { applied: true, settings: saved };
}

export async function loadChatbotRulesStore(env, targetEnv, fetchImpl = fetch) {
  return loadBucketJsonStore(
    env,
    targetEnv,
    'chatbot_rules',
    () => ({
      rules: [],
      guardrails: [],
      orderFlow: {
        enabled: true,
        triggerKeywords: ['order', 'অর্ডার', 'কিনবো', 'নিবো', 'buy'],
        askNameMessage: 'অর্ডার কনফার্ম করতে আপনার পুরো নাম বলুন।',
        askPhoneMessage: 'আপনার ১১ সংখ্যার মোবাইল নম্বর দিন।',
        askAddressMessage: 'ডেলিভারি ঠিকানা (বাসা/এলাকা/জেলা) লিখুন।',
        confirmTemplate: 'ধন্যবাদ {name}! আপনার অর্ডারটি গ্রহণ করা হয়েছে। অর্ডার আইডি: {orderId}।',
      },
      fallbackMessage: 'দুঃখিত, এই বিষয়ে নিশ্চিত তথ্য পাইনি। আমাদের প্রতিনিধি আপনাকে শীঘ্রই সহায়তা করবেন।',
      updatedBy: 'kenax',
      updatedAt: null,
    }),
    fetchImpl
  );
}

export async function saveChatbotRulesStore(env, targetEnv, nextRules, fetchImpl = fetch) {
  const current = await loadChatbotRulesStore(env, targetEnv, fetchImpl);
  const incomingRules = Array.isArray(nextRules?.rules) ? nextRules.rules : null;
  let mergedRules = Array.isArray(current.rules) ? current.rules : [];
  if (incomingRules) {
    if (nextRules.mergeById) {
      const byId = new Map(mergedRules.map((r) => [String(r.id), r]));
      for (const r of incomingRules) {
        if (!r || !r.id) continue;
        byId.set(String(r.id), r);
      }
      mergedRules = [...byId.values()];
    } else {
      mergedRules = incomingRules;
    }
  }
  const merged = {
    ...current,
    rules: mergedRules.slice(0, 120),
    ...(Array.isArray(nextRules?.guardrails) ? { guardrails: nextRules.guardrails.slice(0, 60) } : {}),
    ...(nextRules?.orderFlow && typeof nextRules.orderFlow === 'object'
      ? { orderFlow: { ...(current.orderFlow || {}), ...nextRules.orderFlow } }
      : {}),
    ...(nextRules?.fallbackMessage !== undefined
      ? { fallbackMessage: String(nextRules.fallbackMessage || '').slice(0, 600) }
      : {}),
    ...(nextRules?.updatedBy ? { updatedBy: String(nextRules.updatedBy).slice(0, 40) } : {}),
    updatedAt: new Date().toISOString(),
  };
  return saveBucketJsonStore(env, targetEnv, 'chatbot_rules', merged, fetchImpl);
}

export async function loadRuleStatsStore(env, targetEnv, fetchImpl = fetch) {
  return loadBucketJsonStore(env, targetEnv, 'chatbot_rule_stats', () => ({ stats: {} }), fetchImpl);
}

export async function incrementRuleStat(env, targetEnv, ruleId, ruleName = '', sourceBot = 'kenax', fetchImpl = fetch) {
  const id = String(ruleId || '').trim();
  if (!id) return null;
  const store = await loadRuleStatsStore(env, targetEnv, fetchImpl);
  const stats = store.stats && typeof store.stats === 'object' ? { ...store.stats } : {};
  const prev = stats[id] && typeof stats[id] === 'object' ? stats[id] : { hits: 0, count: 0 };
  const nextCount = (Number(prev.hits ?? prev.count) || 0) + 1;
  stats[id] = {
    id,
    name: String(ruleName || prev.name || id).slice(0, 100),
    hits: nextCount,
    count: nextCount,
    lastHitAt: new Date().toISOString(),
    lastSourceBot: normalizeAiProvider(sourceBot),
  };
  await saveBucketJsonStore(env, targetEnv, 'chatbot_rule_stats', { stats }, fetchImpl);
  return stats[id];
}

export async function loadRetentionStore(env, targetEnv, fetchImpl = fetch) {
  return loadBucketJsonStore(
    env,
    targetEnv,
    'chatbot_retention',
    () => ({
      autoDeleteEnabled: false,
      autoDeletePeriod: '7d',
      memoryRetentionDays: 90,
      updatedAt: null,
    }),
    fetchImpl
  );
}

export async function saveRetentionStore(env, targetEnv, nextRetention, fetchImpl = fetch) {
  const cur = await loadRetentionStore(env, targetEnv, fetchImpl);
  return saveBucketJsonStore(
    env,
    targetEnv,
    'chatbot_retention',
    {
      ...cur,
      ...(nextRetention.autoDeleteEnabled !== undefined
        ? { autoDeleteEnabled: Boolean(nextRetention.autoDeleteEnabled) }
        : {}),
      ...(nextRetention.autoDeletePeriod
        ? { autoDeletePeriod: String(nextRetention.autoDeletePeriod).slice(0, 16) }
        : {}),
      ...(Number.isFinite(Number(nextRetention.memoryRetentionDays))
        ? { memoryRetentionDays: Math.max(7, Math.min(365, Math.floor(Number(nextRetention.memoryRetentionDays)))) }
        : {}),
    },
    fetchImpl
  );
}

// ============================================================================
// 4. CUSTOMER MEMORY STORE (PER-STORE, KEYED BY 11-DIGIT PHONE, 90D RETENTION)
// ============================================================================

const BANGLA_DIGITS_MAP = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function toAsciiDigits(raw) {
  return String(raw || '').replace(/[০-৯]/g, (ch) => BANGLA_DIGITS_MAP[ch] || ch);
}

export function normalizeBdPhone11(raw) {
  const digits = toAsciiDigits(raw).replace(/\D/g, '');
  if (!digits) return '';
  let normalized = digits;
  if (digits.startsWith('8801') && digits.length >= 13) {
    normalized = '0' + digits.slice(3, 13);
  } else if (digits.startsWith('1') && digits.length === 10) {
    normalized = '0' + digits;
  } else if (digits.length > 11) {
    normalized = digits.slice(-11);
  }
  return /^01[3-9]\d{8}$/.test(normalized) ? normalized : '';
}

export function extractBdPhonesFromText(text) {
  const ascii = toAsciiDigits(text).replace(/[\s\-().]+/g, '');
  const matches = ascii.match(/(?:\+?88)?01[3-9]\d{8}/g) || [];
  const out = [];
  for (const m of matches) {
    const clean = normalizeBdPhone11(m);
    if (clean && !out.includes(clean)) out.push(clean);
  }
  return out;
}

export function pruneExpiredMemories(store, retentionDays = 90) {
  const days = Math.max(1, Math.min(3650, Number(retentionDays) || 90));
  const cutoffMs = Date.now() - days * 86_400_000;
  const items = Array.isArray(store?.items) ? store.items : [];
  const kept = [];
  let removed = 0;
  for (const m of items) {
    if (!m || !normalizeBdPhone11(m.phone)) {
      removed += 1;
      continue;
    }
    const ts = Date.parse(m.lastSeenAt || m.updatedAt || m.lastOrderDate || '') || Date.now();
    if (ts < cutoffMs) {
      removed += 1;
      continue;
    }
    kept.push(m);
  }
  return { items: kept, removed };
}

function buildMemoryItemFromOrderLike(entry) {
  const rawItems = Array.isArray(entry?.items) ? entry.items : [];
  const products = [];
  const variants = [];
  for (const it of rawItems) {
    if (!it) continue;
    const pName = String(it.productName || it.name || it.title || '').trim();
    if (pName && !products.includes(pName)) products.push(pName);
    const varBits = [
      it.selectedColor || it.color || '',
      it.selectedSize || it.size || '',
      it.variant || '',
    ]
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    for (const v of varBits) {
      if (!variants.includes(v)) variants.push(v);
    }
  }
  if (entry?.productName && !products.includes(String(entry.productName).trim())) {
    products.push(String(entry.productName).trim());
  }
  if (Array.isArray(entry?.productsBought)) {
    for (const p of entry.productsBought) {
      const clean = String(p || '').trim();
      if (clean && !products.includes(clean)) products.push(clean);
    }
  }
  if (Array.isArray(entry?.preferredVariants)) {
    for (const v of entry.preferredVariants) {
      const clean = String(v || '').trim();
      if (clean && !variants.includes(clean)) variants.push(clean);
    }
  }
  const oid = entry?.orderId ? String(entry.orderId).trim() : '';
  const historyEntry = oid
    ? {
        orderId: oid,
        date: String(entry.lastOrderDate || entry.createdAt || entry.updatedAt || new Date().toISOString()),
        totalAmount: Number(entry.totalAmount ?? entry.total ?? 0) || 0,
        items: rawItems.slice(0, 10).map((it) => ({
          name: String(it.productName || it.name || 'পণ্য').slice(0, 100),
          quantity: Math.max(1, Number(it.quantity) || 1),
          price: Number(it.price) || 0,
          variant: [it.selectedColor || it.color, it.selectedSize || it.size, it.variant]
            .filter(Boolean)
            .join(' · ')
            .slice(0, 80) || undefined,
        })),
      }
    : null;

  return { products, variants, historyEntry };
}

function mergeMemoryRecord(prev, entry, phoneKey, bucket) {
  const nowIso = new Date().toISOString();
  const { products, variants, historyEntry } = buildMemoryItemFromOrderLike(entry);
  const incomingOrders = Array.isArray(entry?.pastOrderIds)
    ? entry.pastOrderIds.map(String).filter(Boolean)
    : entry?.orderId
      ? [String(entry.orderId).trim()]
      : [];

  const prevOrderIds = Array.isArray(prev?.pastOrderIds) ? prev.pastOrderIds.map(String) : [];
  const unionOrders = [...new Set([...prevOrderIds, ...incomingOrders])];

  const prevHistory = Array.isArray(prev?.orderHistory) ? [...prev.orderHistory] : [];
  if (historyEntry) {
    const hIdx = prevHistory.findIndex((h) => String(h?.orderId) === historyEntry.orderId);
    if (hIdx === -1) {
      prevHistory.unshift(historyEntry);
    } else if ((!prevHistory[hIdx].items || prevHistory[hIdx].items.length === 0) && historyEntry.items.length > 0) {
      prevHistory[hIdx] = { ...prevHistory[hIdx], ...historyEntry };
    }
  }
  if (Array.isArray(entry?.orderHistory)) {
    for (const h of entry.orderHistory) {
      if (!h?.orderId) continue;
      if (!prevHistory.some((x) => String(x?.orderId) === String(h.orderId))) {
        prevHistory.push(h);
      }
    }
  }
  prevHistory.sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')));

  const mergedProducts = [...new Set([...(Array.isArray(prev?.productsBought) ? prev.productsBought : []), ...products])].slice(0, 30);
  const mergedVariants = [...new Set([...(Array.isArray(prev?.preferredVariants) ? prev.preferredVariants : []), ...variants])].slice(0, 30);

  const incomingSourceBot = entry?.sourceBot ? normalizeAiProvider(entry.sourceBot) : undefined;
  const effectiveSource = incomingSourceBot || prev?.lastSourceBot || 'kenax';
  const incomingName = String(entry?.name || entry?.customerName || entry?.deliveryName || '').trim();
  const cleanPrevName = prev?.name && prev.name !== 'ক্রেতা' && prev.name !== 'স্টোরফ্রন্ট ক্রেতা' ? prev.name : '';
  const resolvedName =
    incomingName && incomingName !== 'ক্রেতা' && incomingName !== 'স্টোরফ্রন্ট ক্রেতা'
      ? incomingName
      : cleanPrevName || 'ক্রেতা';

  const resolvedAddress =
    String(entry?.address || entry?.customerAddress || entry?.deliveryAddress || entry?.fullAddress || '').trim() ||
    String(prev?.address || '').trim();
  const resolvedArea = String(entry?.area || entry?.upazila || prev?.area || '').trim();
  const resolvedDistrict = String(entry?.district || entry?.division || prev?.district || '').trim();
  const resolvedLastOrderDate =
    [prev?.lastOrderDate, entry?.lastOrderDate, historyEntry?.date].filter(Boolean).sort().pop() || undefined;
  const totalOrders = Math.max(unionOrders.length, prevHistory.length, Number(entry?.totalOrders) || 0, Number(prev?.orderCount) || 0);
  const activityTs = String(entry?.lastSeenAt || entry?.updatedAt || nowIso);

  return {
    ...(prev || {}),
    phone: phoneKey,
    name: resolvedName.slice(0, 100),
    address: resolvedAddress.slice(0, 260),
    area: resolvedArea.slice(0, 80),
    district: resolvedDistrict.slice(0, 80),
    notes: entry?.notes !== undefined ? String(entry.notes).slice(0, 600) : String(prev?.notes || '').slice(0, 600),
    pastOrderIds: unionOrders.slice(0, 40),
    orderHistory: prevHistory.slice(0, 25),
    productsBought: mergedProducts,
    preferredVariants: mergedVariants,
    orderCount: totalOrders,
    totalOrders,
    lastOrderDate: resolvedLastOrderDate,
    lastSourceBot: effectiveSource,
    sourceBotLabel: getSourceBotLabel(effectiveSource),
    syncStatus: entry?.syncStatus ? String(entry.syncStatus) : prev?.syncStatus || 'local',
    isTest: prev ? Boolean(prev.isTest && entry?.isTest !== false) : Boolean(entry?.isTest ?? bucket === 'test'),
    lastSeenAt: prev?.lastSeenAt && prev.lastSeenAt > activityTs ? prev.lastSeenAt : activityTs,
    updatedAt: entry?.updatedAt || nowIso,
  };
}

export async function loadMemoryStore(env, targetEnv, fetchImpl = fetch) {
  const data = await loadBucketJsonStore(
    env,
    targetEnv,
    'chatbot_memory',
    () => ({ items: [], backfilledAt: null, lastBackfillCount: 0 }),
    fetchImpl
  );
  if (!Array.isArray(data.items)) data.items = [];
  const retStore = await loadRetentionStore(env, targetEnv, fetchImpl);
  const days = Number(retStore?.memoryRetentionDays) || 90;
  const pruned = pruneExpiredMemories(data, days);
  data.items = pruned.items;
  return data;
}

export async function upsertCustomerMemory(env, targetEnv, entry, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const phoneKey = normalizeBdPhone11(entry?.phone || entry?.customerPhone || entry?.customerMobile || entry?.deliveryMobile);
  if (!phoneKey) return null;
  const store = await loadMemoryStore(env, bucket, fetchImpl);
  const idx = store.items.findIndex((m) => normalizeBdPhone11(m.phone) === phoneKey);
  const prev = idx === -1 ? null : store.items[idx];
  const record = mergeMemoryRecord(prev, entry, phoneKey, bucket);
  if (idx === -1) {
    store.items.unshift(record);
  } else {
    store.items[idx] = record;
  }
  store.items = store.items
    .sort((a, b) => String(b.lastSeenAt || b.updatedAt || '').localeCompare(String(a.lastSeenAt || a.updatedAt || '')))
    .slice(0, MAX_STORED_MEMORIES);
  await saveBucketJsonStore(env, bucket, 'chatbot_memory', store, fetchImpl);
  return record;
}

export async function updateCustomerMemoryNote(env, targetEnv, rawPhone, patch, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const phoneKey = normalizeBdPhone11(rawPhone);
  if (!phoneKey) return { ok: false, error: 'invalid_phone' };
  const store = await loadMemoryStore(env, bucket, fetchImpl);
  const idx = store.items.findIndex((m) => normalizeBdPhone11(m.phone) === phoneKey);
  if (idx === -1) return { ok: false, error: 'memory_not_found' };
  const nowIso = new Date().toISOString();
  const prev = store.items[idx];
  const updated = {
    ...prev,
    ...(patch.notes !== undefined ? { notes: String(patch.notes || '').slice(0, 600) } : {}),
    ...(patch.name !== undefined && String(patch.name).trim()
      ? { name: String(patch.name).trim().slice(0, 100) }
      : {}),
    ...(patch.address !== undefined ? { address: String(patch.address || '').trim().slice(0, 260) } : {}),
    ...(patch.area !== undefined ? { area: String(patch.area || '').trim().slice(0, 80) } : {}),
    ...(patch.district !== undefined ? { district: String(patch.district || '').trim().slice(0, 80) } : {}),
    ...(patch.syncStatus ? { syncStatus: String(patch.syncStatus) } : {}),
    lastSeenAt: nowIso,
    updatedAt: nowIso,
  };
  store.items[idx] = updated;
  await saveBucketJsonStore(env, bucket, 'chatbot_memory', store, fetchImpl);
  return { ok: true, memory: updated };
}

export async function findOwnCustomerMemoryByPhone(env, targetEnv, rawPhone, fetchImpl = fetch) {
  const phoneKey = normalizeBdPhone11(rawPhone);
  if (!phoneKey) return null;
  const store = await loadMemoryStore(env, targetEnv, fetchImpl);
  return store.items.find((m) => normalizeBdPhone11(m.phone) === phoneKey) || null;
}

export async function backfillCustomerMemoriesOnce(
  env,
  targetEnv,
  { orders = [], conversations = [], syncStatus = 'local', force = false } = {},
  fetchImpl = fetch
) {
  const bucket = resolveEnvBucket(targetEnv);
  const store = await loadMemoryStore(env, bucket, fetchImpl);
  const byPhone = new Map();
  for (const m of store.items) {
    const pk = normalizeBdPhone11(m.phone);
    if (pk) byPhone.set(pk, m);
  }
  const initialPhones = new Set(byPhone.keys());
  let mergedAny = false;

  for (const ord of (Array.isArray(orders) ? orders : []).slice(0, 350)) {
    const phoneKey = normalizeBdPhone11(
      ord?.customerPhone || ord?.customerMobile || ord?.deliveryMobile || ord?.phone || ord?.mobile
    );
    if (!phoneKey) continue;
    const prev = byPhone.get(phoneKey) || null;
    const nextRec = mergeMemoryRecord(
      prev,
      {
        ...ord,
        phone: phoneKey,
        name: ord.customerName || ord.deliveryName || ord.name,
        address: ord.deliveryAddress || ord.fullAddress || ord.customerAddress || ord.address,
        area: ord.area || ord.upazila,
        district: ord.district || ord.division,
        orderId: ord.orderId || ord.id,
        lastOrderDate: ord.createdAt || ord.updatedAt || ord.date,
        sourceBot: ord.sourceBot || ord.botId || (ord.orderSource === 'chatbot' ? 'kenax' : 'kenax'),
        syncStatus,
        isTest: Boolean(ord.isTest ?? bucket === 'test'),
        lastSeenAt: ord.updatedAt || ord.createdAt || ord.date || new Date().toISOString(),
      },
      phoneKey,
      bucket
    );
    byPhone.set(phoneKey, nextRec);
    mergedAny = true;
  }

  for (const conv of (Array.isArray(conversations) ? conversations : []).slice(0, 150)) {
    const candidatePhones = [];
    const direct = normalizeBdPhone11(conv?.customerPhone || conv?.sessionMemory?.collectedPhone);
    if (direct) candidatePhones.push(direct);
    if (candidatePhones.length === 0 && Array.isArray(conv?.messages)) {
      for (const m of conv.messages) {
        if (m?.sender !== 'customer') continue;
        for (const extracted of extractBdPhonesFromText(m.text)) {
          if (!candidatePhones.includes(extracted)) candidatePhones.push(extracted);
        }
      }
    }
    for (const phoneKey of candidatePhones) {
      const prev = byPhone.get(phoneKey) || null;
      const nextRec = mergeMemoryRecord(
        prev,
        {
          phone: phoneKey,
          name: conv?.customerName,
          address: conv?.customerAddress || conv?.sessionMemory?.collectedAddress,
          orderId: conv?.orderId,
          sourceBot: conv?.sourceBot || conv?.botId || 'kenax',
          syncStatus,
          isTest: Boolean(conv?.isTest ?? bucket === 'test'),
          lastSeenAt: conv?.lastMessageAt || conv?.updatedAt || conv?.createdAt || new Date().toISOString(),
        },
        phoneKey,
        bucket
      );
      byPhone.set(phoneKey, nextRec);
      mergedAny = true;
    }
  }

  const newlyCreatedCount = [...byPhone.keys()].filter((p) => !initialPhones.has(p)).length;
  const nowIso = new Date().toISOString();
  if (mergedAny || !store.backfilledAt || force) {
    store.items = [...byPhone.values()]
      .sort((a, b) => String(b.lastSeenAt || b.updatedAt || '').localeCompare(String(a.lastSeenAt || a.updatedAt || '')))
      .slice(0, MAX_STORED_MEMORIES);
    if (!store.backfilledAt || newlyCreatedCount > 0) {
      store.backfilledAt = nowIso;
      if (newlyCreatedCount > 0) {
        store.lastBackfillCount = newlyCreatedCount;
      }
    }
    await saveBucketJsonStore(env, bucket, 'chatbot_memory', store, fetchImpl);
  }

  return {
    newlyCreatedCount,
    totalCount: store.items.length,
    backfilledAt: store.backfilledAt,
    lastBackfillCount: Number(store.lastBackfillCount || 0),
    memories: store.items,
  };
}

export async function deleteCustomerMemory(env, targetEnv, rawPhone, fetchImpl = fetch) {
  const phoneKey = normalizeBdPhone11(rawPhone) || normalizePhoneKey(rawPhone);
  const store = await loadMemoryStore(env, targetEnv, fetchImpl);
  const before = store.items.length;
  store.items = store.items.filter((m) => (normalizeBdPhone11(m.phone) || normalizePhoneKey(m.phone)) !== phoneKey);
  await saveBucketJsonStore(env, targetEnv, 'chatbot_memory', store, fetchImpl);
  return before - store.items.length;
}

// ============================================================================
// 5. BOT ORDERS STORE (DEDUPED BY ORDER ID, TAGGED WITH SOURCE BOT)
// ============================================================================

export async function loadBotOrdersStore(env, targetEnv, fetchImpl = fetch) {
  const data = await loadBucketJsonStore(
    env,
    targetEnv,
    'chatbot_orders',
    () => ({ items: [] }),
    fetchImpl
  );
  if (!Array.isArray(data.items)) data.items = [];
  return data;
}

export async function recordBotOrderInStore(env, targetEnv, payload, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const orderId = String(payload?.orderId || payload?.id || '').trim();
  if (!orderId) return { ok: false, error: 'order_id_required' };
  const store = await loadBotOrdersStore(env, bucket, fetchImpl);
  const rawSource = payload.sourceBot || payload.botId || 'kenax';
  const sourceBot = normalizeAiProvider(rawSource);
  const spec = getEngineSpec(sourceBot);
  const nowIso = new Date().toISOString();
  const isTest = payload.isTest !== undefined ? Boolean(payload.isTest) : bucket === 'test';
  const orderRecord = {
    orderId,
    id: orderId,
    conversationId: payload.conversationId ? String(payload.conversationId) : undefined,
    customerName: String(payload.customerName || 'ক্রেতা').slice(0, 100),
    customerPhone: String(payload.customerPhone || payload.customerMobile || '').slice(0, 32),
    customerAddress: String(payload.customerAddress || payload.deliveryAddress || '').slice(0, 260),
    totalAmount: Number(payload.totalAmount ?? payload.total ?? 0) || 0,
    items: Array.isArray(payload.items) ? payload.items.slice(0, 20) : [],
    status: String(payload.status || 'pending').slice(0, 32),
    sourceBot,
    sourceBotLabel: String(payload.sourceBotLabel || spec.shortLabel),
    botId: String(payload.botId || spec.brainId),
    botName: String(payload.botName || spec.label),
    syncStatus: String(payload.syncStatus || 'local'),
    isTest,
    createdAt: payload.createdAt || nowIso,
    updatedAt: nowIso,
  };

  const idx = store.items.findIndex((o) => String(o.orderId || o.id) === orderId);
  let duplicate = false;
  if (idx === -1) {
    store.items.unshift(orderRecord);
  } else {
    duplicate = true;
    store.items[idx] = { ...store.items[idx], ...orderRecord, updatedAt: nowIso };
  }
  store.items = store.items.slice(0, MAX_STORED_ORDERS);
  await saveBucketJsonStore(env, bucket, 'chatbot_orders', store, fetchImpl);

  // Always keep customer memory up to date with order history & bought products when valid 11-digit phone exists
  if (normalizeBdPhone11(orderRecord.customerPhone)) {
    await upsertCustomerMemory(
      env,
      bucket,
      {
        phone: orderRecord.customerPhone,
        name: orderRecord.customerName,
        address: orderRecord.customerAddress,
        area: payload.area || payload.upazila,
        district: payload.district || payload.division,
        orderId,
        items: orderRecord.items,
        totalAmount: orderRecord.totalAmount,
        lastOrderDate: orderRecord.createdAt,
        sourceBot,
        syncStatus: orderRecord.syncStatus,
        isTest,
      },
      fetchImpl
    );
  }

  return { ok: true, duplicate, order: orderRecord };
}

// ============================================================================
// 6. UNANSWERED QUEUE & Q&A KNOWLEDGE STORE
// ============================================================================

export async function loadUnansweredStore(env, targetEnv, fetchImpl = fetch) {
  const data = await loadBucketJsonStore(env, targetEnv, 'chatbot_unanswered', () => ({ items: [] }), fetchImpl);
  if (!Array.isArray(data.items)) data.items = [];
  return data;
}

export async function saveUnansweredStore(env, targetEnv, store, fetchImpl = fetch) {
  return saveBucketJsonStore(
    env,
    targetEnv,
    'chatbot_unanswered',
    { items: (Array.isArray(store.items) ? store.items : []).slice(0, MAX_STORED_UNANSWERED) },
    fetchImpl
  );
}

export async function appendUnansweredQuestion(env, targetEnv, entry, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const question = String(entry?.question || '').trim().slice(0, 600);
  if (!question) return null;
  const store = await loadUnansweredStore(env, bucket, fetchImpl);
  const norm = question.toLowerCase().replace(/\s+/g, ' ');
  const nowIso = new Date().toISOString();
  const existing = store.items.find(
    (x) => x && x.status !== 'resolved' && String(x.question || '').toLowerCase().replace(/\s+/g, ' ') === norm
  );
  if (existing) {
    existing.count = (Number(existing.count) || 1) + 1;
    existing.lastAskedAt = nowIso;
    if (entry.conversationId) existing.conversationId = String(entry.conversationId);
    if (entry.sourceBot) existing.sourceBot = normalizeAiProvider(entry.sourceBot);
    await saveUnansweredStore(env, bucket, store, fetchImpl);
    return existing;
  }
  const record = {
    id: String(entry?.id || `ua-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`),
    question,
    conversationId: entry?.conversationId ? String(entry.conversationId) : undefined,
    customerPhone: entry?.customerPhone ? String(entry.customerPhone).slice(0, 32) : undefined,
    sourceBot: normalizeAiProvider(entry?.sourceBot || 'kenax'),
    status: 'open',
    count: 1,
    syncStatus: entry?.syncStatus || 'local',
    isTest: Boolean(entry?.isTest ?? bucket === 'test'),
    createdAt: nowIso,
    lastAskedAt: nowIso,
  };
  store.items.unshift(record);
  await saveUnansweredStore(env, bucket, store, fetchImpl);
  return record;
}

export async function loadQaStore(env, targetEnv, fetchImpl = fetch) {
  const data = await loadBucketJsonStore(env, targetEnv, 'chatbot_qa', () => ({ items: [] }), fetchImpl);
  if (!Array.isArray(data.items)) data.items = [];
  return data;
}

export async function saveQaStore(env, targetEnv, store, fetchImpl = fetch) {
  return saveBucketJsonStore(
    env,
    targetEnv,
    'chatbot_qa',
    { items: (Array.isArray(store.items) ? store.items : []).slice(0, 200) },
    fetchImpl
  );
}

// ============================================================================
// 6b. PER-STORE KNOWLEDGE BASE STORE (TEACH BOT -> SYNC TO XADIK WHEN ACTIVE)
// ============================================================================

export async function loadKnowledgeStore(env, targetEnv, fetchImpl = fetch) {
  const data = await loadBucketJsonStore(
    env,
    targetEnv,
    'chatbot_knowledge',
    () => ({ items: [] }),
    fetchImpl
  );
  if (!Array.isArray(data.items)) data.items = [];
  return data;
}

export async function saveKnowledgeStore(env, targetEnv, store, fetchImpl = fetch) {
  const items = (Array.isArray(store?.items) ? store.items : []).slice(0, 200);
  return saveBucketJsonStore(env, targetEnv, 'chatbot_knowledge', { items }, fetchImpl);
}

export function isItemVisibleForEngine(item, activeProvider) {
  if (!item || typeof item !== 'object') return false;
  const prov = normalizeAiProvider(activeProvider || 'kenax');
  if (prov === 'off') return false;
  const itemEngine = item.engineKey ? normalizeAiProvider(item.engineKey) : '';
  const isXadikTagged =
    itemEngine === 'xadik_ai' ||
    String(item.source || '').toLowerCase() === 'xadik' ||
    (!itemEngine && item.syncStatus === 'synced');
  if (prov === 'xadik_ai') {
    return isXadikTagged;
  }
  if (isXadikTagged) return false;
  if (itemEngine && itemEngine !== prov) return false;
  return true;
}

export function isMemoryVisibleForEngine(mem, activeProvider) {
  if (!mem || typeof mem !== 'object') return false;
  const prov = normalizeAiProvider(activeProvider || 'kenax');
  if (prov === 'off') return false;
  const memEngine = mem.engineKey ? normalizeAiProvider(mem.engineKey) : '';
  const memSrc = String(mem.source || '').toLowerCase();
  const memBot = String(mem.sourceBot || mem.lastSourceBot || '').toLowerCase();
  const isXadikTagged =
    memEngine === 'xadik_ai' ||
    memSrc === 'xadik' ||
    memBot === 'xadik_ai' ||
    (!memEngine && mem.syncStatus === 'synced');
  if (prov === 'xadik_ai') {
    return isXadikTagged;
  }
  if (memEngine && memEngine !== prov && memEngine !== 'kenax') return false;
  if (memEngine === 'xadik_ai' || memSrc === 'xadik' || memBot === 'xadik_ai') return false;
  return true;
}

const KNOWLEDGE_STOP_WORDS = new Set([
  'কি', 'কী', 'কত', 'কেন', 'কেমন', 'কোথায়', 'কখন', 'করে', 'করবো', 'করব', 'হবে', 'হয়', 'আছে', 'নেই',
  'এবং', 'অথবা', 'জন্য', 'দিয়ে', 'থেকে', 'এর', 'ও', 'এ', 'এই', 'সেই', 'আপনার', 'আপনাদের', 'আমার',
  'what', 'how', 'when', 'where', 'why', 'which', 'the', 'is', 'are', 'was', 'can', 'could', 'do',
  'does', 'your', 'you', 'for', 'and', 'with', 'about', 'tell', 'me', 'please', 'have', 'has', 'in', 'of', 'to', 'a', 'an',
]);

function tokenizeKnowledgeText(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[?!.,;:'"()\[\]{}\/\\|—–\-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !KNOWLEDGE_STOP_WORDS.has(t));
}

export function matchKnowledgeBaseItem(question, items = []) {
  const qRaw = String(question || '').trim().toLowerCase();
  if (!qRaw || !Array.isArray(items) || items.length === 0) return null;
  const qTokens = tokenizeKnowledgeText(qRaw);
  let bestItem = null;
  let bestScore = 0;

  for (const item of items) {
    if (!item || item.enabled === false) continue;
    const title = String(item.title || '').trim().toLowerCase();
    const content = String(item.content || '').trim();
    if (!title || !content) continue;
    const tags = Array.isArray(item.tags) ? item.tags.map((t) => String(t).toLowerCase().trim()).filter(Boolean) : [];
    let score = 0;

    // Exact phrase match against title or tag
    if (title.length >= 4 && (qRaw.includes(title) || title.includes(qRaw))) {
      score += 8;
    }
    for (const tag of tags) {
      if (tag.length >= 2 && qRaw.includes(tag)) {
        score += 4;
      }
    }

    const titleTokens = new Set(tokenizeKnowledgeText(title));
    const tagTokens = new Set(tags.flatMap((t) => tokenizeKnowledgeText(t)));
    const contentTokens = new Set(tokenizeKnowledgeText(content));
    for (const tok of qTokens) {
      if (titleTokens.has(tok)) score += 3;
      else if (tagTokens.has(tok)) score += 2.5;
      else if (contentTokens.has(tok)) score += 0.6;
    }

    if (score >= 3 && score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }
  return bestItem ? { item: bestItem, score: bestScore } : null;
}


// Learning-pipeline contract fields (Prompt 109): origin/learnSource/channel/
// conversationId/learnedFrom/learnedAt/verified/verifiedBy/verifiedAt/
// seenCount/useCount/lastUsedAt/lastAskedAt. Absent = hide, never fake 0.
const KNOWLEDGE_ORIGINS = new Set(['taught', 'self_learned']);
const KNOWLEDGE_LEARN_SOURCES = new Set(['staff_reply', 'customer_pattern', 'ai_observed']);
const KNOWLEDGE_CHANNELS = new Set(['website', 'messenger', 'comment', 'whatsapp', 'instagram', 'tiktok']);
function cleanKnowledgeContract(entry, prev) {
  const pick = (key) => (entry?.[key] !== undefined ? entry[key] : prev?.[key]);
  const out = {};
  const origin = String(pick('origin') || '').trim();
  if (KNOWLEDGE_ORIGINS.has(origin)) out.origin = origin;
  const learnSource = String(pick('learnSource') || '').trim();
  if (KNOWLEDGE_LEARN_SOURCES.has(learnSource)) out.learnSource = learnSource;
  const channel = String(pick('channel') || '').trim().toLowerCase();
  if (KNOWLEDGE_CHANNELS.has(channel)) out.channel = channel;
  for (const [key, cap] of [['conversationId', 120], ['learnedFrom', 60], ['verifiedBy', 60]]) {
    const v = String(pick(key) || '').trim().slice(0, cap);
    if (v) out[key] = v;
  }
  for (const key of ['learnedAt', 'verifiedAt', 'lastUsedAt', 'lastAskedAt']) {
    const v = String(pick(key) || '').trim().slice(0, 40);
    if (v && !Number.isNaN(Date.parse(v))) out[key] = v;
  }
  const verified = pick('verified');
  if (verified !== undefined && verified !== null) out.verified = Boolean(verified);
  else if (out.origin === 'taught') out.verified = true;
  for (const key of ['seenCount', 'useCount']) {
    const v = pick(key);
    if (v !== undefined && v !== null && Number.isFinite(Number(v))) {
      out[key] = Math.min(1000000, Math.max(0, Math.floor(Number(v))));
    }
  }
  return out;
}

const learningCounters = { learned: 0, updated: 0, skipped: 0, conflicts: 0, lastReason: '', lastAt: null };
export function getLearningCounters() { return { ...learningCounters }; }
function noteLearning(kind, reason) {
  if (kind === 'learned') learningCounters.learned++;
  else if (kind === 'updated') learningCounters.updated++;
  else if (kind === 'conflict') learningCounters.conflicts++;
  else learningCounters.skipped++;
  learningCounters.lastReason = String(reason || kind).slice(0, 60);
  learningCounters.lastAt = new Date().toISOString();
}

const LEARN_GREETING_RE = /^(hi|hello|hey|assalamu alaikum|আসসালামু আলাইকুম|সালাম|ধন্যবাদ|thanks|thank you|ok|okay|ঠিক আছে|আচ্ছা|জি|হ্যাঁ|না|👍|❤️|🙏)[\s!.।]*$/i;
const LEARN_PERSONAL_RE = /([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|(\+?880|0)1[3-9][\s-]?\d{4}[\s-]?\d{4}|\d[\d\s-]{6,}\d|\bKB-\d{4,}\b|(pin|otp|পিন|ওটিপি)\D{0,12}\d{3,}|(বাসা|হোল্ডিং|ফ্ল্যাট|house|holding|flat)\s*(নং|no\.?|#)?\s*\d)/i;
const LEARN_RUDE_RE = /(শালা|হারামি|বেয়াদব|চোর|বাটপার|fuck|shit|bastard|scam{2,}er)/i;
function learnRejectReason(question, answer) {
  const q = String(question || '').trim();
  const a = String(answer || '').trim();
  if (!q || !a) return 'empty';
  if (/^\[.*\]$/.test(q) || /^\[.*\]$/.test(a)) return 'placeholder';
  if (q.length < 4) return 'question_too_short';
  if (a.length < 10) return 'answer_too_short';
  if (LEARN_GREETING_RE.test(q) || LEARN_GREETING_RE.test(a)) return 'greeting_only';
  if (LEARN_PERSONAL_RE.test(q) || LEARN_PERSONAL_RE.test(a)) return 'personal_data';
  if (LEARN_RUDE_RE.test(q) || LEARN_RUDE_RE.test(a)) return 'rude_text';
  return '';
}
function normalizeLearnText(raw) {
  return String(raw || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Self-learning from a human/staff reply: last customer question + staff
// answer become a knowledge item (active first, verified=false; admin later
// verifies/edits/switches off). Never learns personal data, never re-enables
// an item admin switched off, never overwrites taught/verified content.
export async function learnFromStaffReply(env, targetEnv, input = {}, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const question = String(input.question || '').trim().slice(0, 600);
  const answer = String(input.answer || '').trim().slice(0, 2400);
  const reason = learnRejectReason(question, answer);
  if (reason) { noteLearning('skipped', reason); return { learned: false, reason }; }
  const title = question.slice(0, 140);
  const nowIso = new Date().toISOString();
  const channel = KNOWLEDGE_CHANNELS.has(String(input.channel || '').toLowerCase())
    ? String(input.channel).toLowerCase() : 'website';
  const store = await loadKnowledgeStore(env, bucket, fetchImpl);
  const qNorm = normalizeLearnText(title);
  const qTokens = new Set(tokenizeKnowledgeText(title));
  let existing = null;
  let bestRatio = 0;
  for (const item of store.items || []) {
    if (!item) continue;
    const tNorm = normalizeLearnText(item.title);
    if (tNorm && tNorm === qNorm) { existing = item; bestRatio = 1; break; }
    const tTokens = new Set(tokenizeKnowledgeText(item.title));
    if (qTokens.size < 2 || tTokens.size < 2) continue;
    let overlap = 0;
    for (const tok of qTokens) if (tTokens.has(tok)) overlap++;
    const ratio = overlap / Math.min(qTokens.size, tTokens.size);
    if (ratio >= 0.8 && ratio > bestRatio) { bestRatio = ratio; existing = item; }
  }
  const seenBase = Math.max(1, Math.floor(Number(input.seenCount) || 1));
  if (existing) {
    existing.seenCount = Math.max((Number(existing.seenCount) || 1) + 1, seenBase);
    existing.lastAskedAt = nowIso;
    if (!existing.channel) existing.channel = channel;
    if (!existing.conversationId && input.conversationId) existing.conversationId = String(input.conversationId).slice(0, 120);
    const sameAnswer = normalizeLearnText(existing.content) === normalizeLearnText(answer);
    const isProtected = existing.verified === true || !existing.origin || existing.origin === 'taught';
    if (!sameAnswer && isProtected) {
      existing.updatedAt = nowIso;
      await saveKnowledgeStore(env, bucket, store, fetchImpl);
      noteLearning('conflict', 'verified_conflict');
      return { learned: false, conflict: true, id: existing.id, reason: 'verified_conflict' };
    }
    if (!sameAnswer) {
      existing.content = answer;
      existing.learnedFrom = String(input.learnedFrom || existing.learnedFrom || '').slice(0, 60) || existing.learnedFrom;
      existing.learnedAt = nowIso;
      existing.channel = channel;
    }
    existing.updatedAt = nowIso;
    await saveKnowledgeStore(env, bucket, store, fetchImpl);
    noteLearning('updated', sameAnswer ? 'seen_count' : 'answer_updated');
    return { learned: true, created: false, id: existing.id, item: existing };
  }
  const record = {
    id: `kn-learn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    content: answer,
    category: channel === 'comment' ? 'comment' : 'general',
    tags: [...qTokens].slice(0, 8),
    enabled: true,
    source: String(input.source || 'kenax').slice(0, 32),
    engineKey: normalizeAiProvider(input.engineKey || 'kenax'),
    syncStatus: String(input.syncStatus || 'local').slice(0, 24),
    isTest: bucket === 'test',
    createdAt: nowIso,
    updatedAt: nowIso,
    origin: 'self_learned',
    learnSource: 'staff_reply',
    channel,
    conversationId: input.conversationId ? String(input.conversationId).slice(0, 120) : undefined,
    learnedFrom: input.learnedFrom ? String(input.learnedFrom).slice(0, 60) : undefined,
    learnedAt: nowIso,
    verified: false,
    seenCount: seenBase,
  };
  store.items.unshift(record);
  await saveKnowledgeStore(env, bucket, store, fetchImpl);
  noteLearning('learned', 'staff_reply');
  return { learned: true, created: true, id: record.id, item: record };
}

// Customer-pattern signal: AI answered from this item -> use/seen counters.
export async function recordKnowledgeUse(env, targetEnv, itemId, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const store = await loadKnowledgeStore(env, bucket, fetchImpl);
  const item = (store.items || []).find((x) => String(x.id) === String(itemId));
  if (!item) return false;
  item.useCount = (Number(item.useCount) || 0) + 1;
  item.seenCount = (Number(item.seenCount) || 0) + 1;
  item.lastUsedAt = new Date().toISOString();
  await saveKnowledgeStore(env, bucket, store, fetchImpl);
  return true;
}

export async function upsertKnowledgeItem(env, targetEnv, entry, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const title = String(entry?.title || entry?.question || '').trim().slice(0, 140);
  const content = String(entry?.content || entry?.answer || '').trim().slice(0, 2400);
  if (!title || !content) return { ok: false, error: 'title_and_content_required' };
  const store = await loadKnowledgeStore(env, bucket, fetchImpl);
  const nowIso = new Date().toISOString();
  const id = String(entry?.id || '').trim() || `kn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const idx = store.items.findIndex((x) => String(x.id) === id);
  const prev = idx === -1 ? null : store.items[idx];
  const tagsRaw = Array.isArray(entry?.tags)
    ? entry.tags
    : entry?.tags
      ? String(entry.tags).split(',').map((t) => t.trim()).filter(Boolean)
      : Array.isArray(prev?.tags)
        ? prev.tags
        : [];
  const rawSource = String(entry?.source || prev?.source || 'kenax').slice(0, 32);
  const rawEngineKey =
    entry?.engineKey ||
    prev?.engineKey ||
    (rawSource === 'xadik' ? 'xadik_ai' : 'kenax');
  const record = {
    id,
    title,
    content,
    category: String(entry?.category || prev?.category || 'general').trim().slice(0, 48) || 'general',
    tags: tagsRaw.map((t) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 10),
    enabled: entry?.enabled !== undefined ? Boolean(entry.enabled) : prev?.enabled !== false,
    source: rawSource,
    engineKey: normalizeAiProvider(rawEngineKey),
    syncStatus: String(entry?.syncStatus || prev?.syncStatus || 'local').slice(0, 24),
    isTest: prev ? Boolean(prev.isTest) : Boolean(entry?.isTest ?? bucket === 'test'),
    createdAt: prev?.createdAt || entry?.createdAt || nowIso,
    updatedAt: entry?.updatedAt || nowIso,
    ...cleanKnowledgeContract(entry, prev),
  };
  if (idx === -1) {
    store.items.unshift(record);
  } else {
    store.items[idx] = record;
  }
  await saveKnowledgeStore(env, bucket, store, fetchImpl);
  return { ok: true, item: record, count: store.items.length };
}

export async function deleteKnowledgeItem(env, targetEnv, id, fetchImpl = fetch) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return 0;
  const store = await loadKnowledgeStore(env, targetEnv, fetchImpl);
  const before = store.items.length;
  store.items = store.items.filter((x) => String(x.id) !== cleanId);
  await saveKnowledgeStore(env, targetEnv, store, fetchImpl);
  return before - store.items.length;
}

// ============================================================================
// 7. PURE RULE EVALUATOR (WORKS WITH OR WITHOUT EXTERNAL AI KEY)
// ============================================================================

export function evaluateRulesOnWorker(message, rulesStore, productsList = []) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase();
  if (!text) return { matched: false, isGuardrail: false, rule: null, reply: '' };

  const guardrails = Array.isArray(rulesStore?.guardrails) ? rulesStore.guardrails : [];
  for (const g of guardrails) {
    if (!g || g.enabled === false) continue;
    const triggers = Array.isArray(g.keywords)
      ? g.keywords
      : Array.isArray(g.patterns)
        ? g.patterns
        : String(g.pattern || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (triggers.some((kw) => kw && lower.includes(String(kw).toLowerCase()))) {
      return {
        matched: true,
        isGuardrail: true,
        rule: { id: g.id || 'guardrail', name: g.name || 'Guardrail' },
        reply: String(g.response || g.reply || g.replyMessageBn || g.replyMessage || 'দুঃখিত, এই বিষয়ে আমি সহায়তা করতে পারছি না।'),
      };
    }
  }

  const rules = Array.isArray(rulesStore?.rules) ? rulesStore.rules : [];
  const enabledRules = rules
    .filter((r) => r && r.enabled !== false && r.active !== false)
    .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));

  for (const r of enabledRules) {
    const rawKeywords = Array.isArray(r.keywords)
      ? r.keywords
      : Array.isArray(r.triggers)
        ? r.triggers
        : String(r.keyword || r.trigger || r.question || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
    const hit = rawKeywords.some((kw) => {
      const k = String(kw || '').trim().toLowerCase();
      return k && lower.includes(k);
    });
    if (hit) {
      const reply = String(r.reply || r.replyMessageBn || r.replyMessage || r.replyBn || r.replyEn || r.response || r.answer || '').trim();
      if (reply) {
        return {
          matched: true,
          isGuardrail: false,
          rule: { id: String(r.id || r.name || 'rule'), name: String(r.name || r.trigger || r.id || 'Rule') },
          reply,
        };
      }
    }
  }

  // Order flow trigger check — NEVER hijack payment/advance/delivery/policy/tracking/price questions!
  const flow = rulesStore?.orderFlow;
  if (flow && flow.enabled !== false) {
    const isPolicyOrQuestion =
      /(\?|কি\s|কী\s|কত|কখন|কেন|কোথায়|কেমন|অগ্রিম|advance|এডভান্স|আগে\s*টাকা|টাকা\s*লাগবে|পেমেন্ট|payment|বিকাশ|bkash|নগদ|nagad|রকেট|rocket|cod|ক্যাশ\s*অন|cash\s*on|ডেলিভারি|delivery|চার্জ|charge|রিটার্ন|return|এক্সচেঞ্জ|exchange|পলিসি|policy|ট্র্যাক|track|স্ট্যাটাস|status|দাম|price|স্টক|stock|কিভাবে|কীভাবে|how)/i.test(
        text
      );
    const hasExplicitOrderIntent =
      /(অর্ডার\s*(করবো|করতে\s*চাই|দিতে\s*চাই|দিন|কনফার্ম|প্লেস)|আমি\s*অর্ডার|এখনই\s*অর্ডার|কিনবো|নিবো|কিনতে\s*চাই|নিতে\s*চাই|place\s*order|confirm\s*order|order\s*now|want\s*to\s*order|i\s*want\s*to\s*buy)/i.test(
        text
      );
    const flowKws = Array.isArray(flow.triggerKeywords)
      ? flow.triggerKeywords
      : ['order', 'অর্ডার', 'কিনবো', 'নিবো', 'buy'];
    const kwHit = flowKws.some((kw) => kw && lower.includes(String(kw).toLowerCase()));
    if (!isPolicyOrQuestion && (hasExplicitOrderIntent || (kwHit && text.trim().split(/\s+/).length <= 3))) {
      return {
        matched: true,
        isGuardrail: false,
        isOrderFlow: true,
        rule: { id: 'rule-order-flow', name: 'Order Flow' },
        reply: String(flow.askNameMessage || 'অর্ডার কনফার্ম করতে আপনার পুরো নাম বলুন।'),
      };
    }
  }

  // Quick catalog match fallback when products are provided
  if (Array.isArray(productsList) && productsList.length > 0 && (lower.includes('price') || lower.includes('দাম') || lower.includes('কত'))) {
    const match = productsList.find((p) => {
      const nm = String(p?.name || '').toLowerCase();
      return nm && nm.split(/\s+/).some((w) => w.length >= 3 && lower.includes(w));
    });
    if (match) {
      return {
        matched: true,
        isGuardrail: false,
        rule: { id: 'rule-catalog-price', name: 'Catalog Price Lookup' },
        reply: `${match.name} এর দাম ৳${Number(match.price || 0)}। অর্ডার করতে চাইলে "অর্ডার" লিখে জানান।`,
      };
    }
  }

  return { matched: false, isGuardrail: false, rule: null, reply: '' };
}

// ============================================================================
// 8. APPEND CONVERSATION EXCHANGE (PRESERVES IMMUTABLE SOURCE BOT)
// ============================================================================

export function makeConversationId() {
  return `conv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function appendChatExchange(env, targetEnv, payload, request, fetchImpl = fetch) {
  const now = new Date().toISOString();
  const bucket = resolveEnvBucket(targetEnv);
  const store = await loadConversationsStore(env, bucket, fetchImpl);
  const convId = String(payload.conversationId || '').trim() || makeConversationId();
  const customerText = String(payload.customerText || '').trim().slice(0, MAX_CHAT_TEXT_LENGTH);
  const botReplyText = String(payload.botReplyText || '').trim().slice(0, MAX_CHAT_TEXT_LENGTH);
  const isTest = payload.isTest !== undefined ? Boolean(payload.isTest) : bucket === 'test';
  const visitorIp = String(
    payload.visitorIp ||
      request?.headers?.get?.('CF-Connecting-IP') ||
      (request?.headers?.get?.('X-Forwarded-For') || '').split(',')[0].trim() ||
      ''
  ).trim();

  const incomingSourceBot = payload.sourceBot
    ? normalizeAiProvider(payload.sourceBot)
    : payload.botId
      ? normalizeAiProvider(payload.botId)
      : 'kenax';
  const incomingSourceLabel = payload.sourceBotLabel || getSourceBotLabel(incomingSourceBot);
  const spec = getEngineSpec(incomingSourceBot);

  let idx = store.items.findIndex((c) => c.id === convId);
  let conv;
  if (idx === -1) {
    conv = {
      id: convId,
      botId: String(payload.botId || spec.brainId),
      botName: String(payload.botName || spec.label),
      sourceBot: incomingSourceBot,
      sourceBotLabel: incomingSourceLabel,
      customerName: String(payload.customerName || 'স্টোরফ্রন্ট ক্রেতা').slice(0, 100),
      customerPhone: payload.customerPhone ? String(payload.customerPhone).slice(0, 32) : undefined,
      visitorIp: visitorIp || undefined,
      startedAt: now,
      lastMessageAt: now,
      updatedAt: now,
      lastMessageText: '',
      messageCount: 0,
      unreadCount: 0,
      outcome: payload.outcome || 'inquiry',
      orderId: payload.orderId || undefined,
      humanRequested: Boolean(payload.humanRequested),
      humanTakeover: false,
      aiEnabled: true,
      customerBlocked: false,
      channel: String(payload.channel || 'website'),
      channelLabel: String(payload.channelLabel || ''),
      syncStatus: String(payload.syncStatus || 'local'),
      isTest,
      messages: [],
    };
    store.items.unshift(conv);
  } else {
    conv = store.items[idx];
    if (payload.customerName) conv.customerName = String(payload.customerName).slice(0, 100);
    if (payload.customerPhone) conv.customerPhone = String(payload.customerPhone).slice(0, 32);
    if (visitorIp && !conv.visitorIp) conv.visitorIp = visitorIp;
    // IMPORTANT: preserve original historical sourceBot on existing conversations!
    // Never relabel old conversations when the owner switches engines later.
    if (!conv.sourceBot) {
      conv.sourceBot = incomingSourceBot;
      conv.sourceBotLabel = incomingSourceLabel;
    }
    if (payload.orderId) {
      conv.orderId = String(payload.orderId);
      conv.outcome = 'ordered';
    } else if (payload.outcome && conv.outcome !== 'ordered') {
      conv.outcome = String(payload.outcome);
    }
    if (payload.humanRequested) conv.humanRequested = true;
    if (payload.channel) conv.channel = String(payload.channel);
    if (payload.channelLabel) conv.channelLabel = String(payload.channelLabel);
    if (payload.syncStatus) conv.syncStatus = String(payload.syncStatus);
  }

  const msgs = Array.isArray(conv.messages) ? conv.messages : [];
  const hasExternalId = (extId) => extId && msgs.some((m) => m.externalMessageId === extId || m.id === extId);
  const normCmp = (s) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const hasRecentSameMessage = (sender, text, tsIso) => {
    const normT = normCmp(text);
    if (!normT) return false;
    const refMs = Date.parse(tsIso || now) || Date.now();
    return msgs.some((m) => {
      if (m.sender !== sender) return false;
      if (normCmp(m.text) !== normT) return false;
      const mMs = Date.parse(m.timestamp || '') || 0;
      return !mMs || Math.abs(refMs - mMs) <= 120_000;
    });
  };

  let appended = false;
  if (customerText) {
    const extId = payload.customerExternalMessageId || payload.externalMessageId || undefined;
    const msgTs = payload.timestamp || now;
    if (!hasExternalId(extId) && !hasRecentSameMessage('customer', customerText, msgTs)) {
      msgs.push({
        id: extId || `m-c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        externalMessageId: extId,
        sender: 'customer',
        sourceBot: 'customer',
        sourceBotLabel: 'Customer',
        text: customerText.normalize('NFC'),
        timestamp: msgTs,
      });
      conv.unreadCount = (Number(conv.unreadCount) || 0) + 1;
      conv.lastMessageText = customerText.normalize('NFC');
      appended = true;
    }
  }

  if (payload.staffReplyText) {
    const staffText = String(payload.staffReplyText).trim().slice(0, MAX_CHAT_TEXT_LENGTH).normalize('NFC');
    const extId = payload.staffExternalMessageId || undefined;
    const msgTs = payload.timestamp || new Date(Date.now() + 1).toISOString();
    if (staffText && !hasExternalId(extId) && !hasRecentSameMessage('staff', staffText, msgTs)) {
      msgs.push({
        id: extId || `m-s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        externalMessageId: extId,
        sender: 'staff',
        staffName: String(payload.staffName || 'Human').slice(0, 60),
        sourceBot: 'human',
        sourceBotLabel: 'Human',
        text: staffText,
        timestamp: msgTs,
      });
      conv.humanTakeover = true;
      conv.unreadCount = 0;
      conv.lastMessageText = staffText;
      appended = true;
    }
  }

  if (botReplyText && (!conv.humanTakeover || payload.forceBotMessage)) {
    const extId = payload.botExternalMessageId || undefined;
    const msgTs = payload.timestamp || new Date(Date.now() + 1).toISOString();
    if (!hasExternalId(extId) && !hasRecentSameMessage('bot', botReplyText, msgTs)) {
      msgs.push({
        id: extId || `m-b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        externalMessageId: extId,
        sender: 'bot',
        sourceBot: incomingSourceBot,
        sourceBotLabel: incomingSourceLabel,
        ...(payload.actualProvider ? { actualProvider: String(payload.actualProvider).slice(0, 32) } : {}),
        ...(payload.autoShiftedFrom ? { autoShiftedFrom: String(payload.autoShiftedFrom).slice(0, 32) } : {}),
        matchedRuleId: payload.matchedRuleId ? String(payload.matchedRuleId) : undefined,
        answerSource: payload.answerSource ? String(payload.answerSource).slice(0, 32) : undefined,
        answerSourceLabel: payload.answerSourceLabel ? String(payload.answerSourceLabel).slice(0, 64) : undefined,
        ...(Array.isArray(payload.productCards) && payload.productCards.length ? { productCards: payload.productCards.slice(0, 6), suggestedProducts: payload.productCards.slice(0, 6) } : {}),
        text: botReplyText.normalize('NFC'),
        timestamp: msgTs,
      });
      conv.lastMessageText = botReplyText.normalize('NFC');
      appended = true;
    }
  }

  conv.messages = msgs.slice(-MAX_MESSAGES_PER_CONVERSATION);
  conv.messageCount = conv.messages.length;
  if (appended || !conv.lastMessageAt) {
    conv.lastMessageAt = now;
  }
  conv.updatedAt = now;

  store.items = [conv, ...store.items.filter((c) => c.id !== convId)];
  await saveConversationsStore(env, bucket, store, fetchImpl);

  if (payload.matchedRuleId && !payload.skipRuleIncrement) {
    await incrementRuleStat(
      env,
      bucket,
      payload.matchedRuleId,
      payload.matchedRuleName || payload.matchedRuleId,
      incomingSourceBot,
      fetchImpl
    );
  }
  if (conv.customerPhone) {
    await upsertCustomerMemory(
      env,
      bucket,
      {
        phone: conv.customerPhone,
        name: conv.customerName,
        orderId: payload.orderId,
        sourceBot: incomingSourceBot,
        isTest,
      },
      fetchImpl
    );
  }
  return conv;
}

export async function updateConversationSyncStatus(
  env,
  targetEnv,
  convId,
  syncStatus,
  lastSyncError = '',
  fetchImpl = fetch
) {
  const cleanId = String(convId || '').trim();
  if (!cleanId) return null;
  const bucket = resolveEnvBucket(targetEnv);
  const store = await loadConversationsStore(env, bucket, fetchImpl);
  const idx = store.items.findIndex((c) => c.id === cleanId);
  if (idx === -1) return null;
  const nowIso = new Date().toISOString();
  const next = {
    ...store.items[idx],
    syncStatus: String(syncStatus || 'pending'),
    lastSyncError: lastSyncError ? String(lastSyncError).slice(0, 260) : '',
    lastSyncedAt: syncStatus === 'synced' ? nowIso : store.items[idx].lastSyncedAt || null,
    updatedAt: nowIso,
  };
  store.items[idx] = next;
  await saveConversationsStore(env, bucket, store, fetchImpl);
  return next;
}

// ============================================================================
// 9. REAL ANALYTICS BUILDER FOR OVERVIEW
// ============================================================================

export function computeChatbotOverviewAnalytics({
  conversations,
  botOrders,
  ruleStatsMap,
  unansweredItems,
  memoryItems,
  bucket,
}) {
  const all = Array.isArray(conversations) ? conversations : [];
  const live = bucket === 'test' ? all : all.filter((c) => !c.isTest);
  const test = all.filter((c) => Boolean(c.isTest));
  const liveOrders = (Array.isArray(botOrders) ? botOrders : []).filter((o) =>
    bucket === 'test' ? true : !o.isTest
  );

  const orderedConvIds = new Set(
    live.filter((c) => c.outcome === 'ordered' || c.orderId).map((c) => c.id)
  );
  const orderCount = Math.max(orderedConvIds.size, liveOrders.length);
  const handoffs = live.filter((c) => c.humanRequested || c.outcome === 'agent_handoff').length;
  const conversionRate = live.length > 0 ? Math.round((orderCount / live.length) * 100) : 0;

  // Daily breakdown (last 14 days from real timestamps)
  const dayBuckets = new Map();
  const ensureDay = (iso) => {
    const day = String(iso || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
    if (!dayBuckets.has(day)) {
      dayBuckets.set(day, { date: day, conversations: 0, orders: 0, handoffs: 0 });
    }
    return dayBuckets.get(day);
  };
  for (const c of live) {
    const d = ensureDay(c.lastMessageAt || c.startedAt);
    d.conversations += 1;
    if (c.outcome === 'ordered') d.orders += 1;
    if (c.humanRequested || c.outcome === 'agent_handoff') d.handoffs += 1;
  }
  for (const o of liveOrders) {
    const d = ensureDay(o.createdAt);
    if (d.orders === 0) d.orders += 1;
  }
  const daily = [...dayBuckets.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-14);

  // By source bot breakdown
  const botMap = new Map();
  const ensureBot = (raw) => {
    const key = normalizeAiProvider(raw || 'kenax');
    const spec = getEngineSpec(key);
    if (!botMap.has(key)) {
      botMap.set(key, {
        botId: spec.brainId,
        sourceBot: key,
        botName: spec.shortLabel,
        conversations: 0,
        orders: 0,
        handoffs: 0,
      });
    }
    return botMap.get(key);
  };
  for (const c of live) {
    const b = ensureBot(c.sourceBot || c.botId);
    b.conversations += 1;
    if (c.outcome === 'ordered') b.orders += 1;
    if (c.humanRequested || c.outcome === 'agent_handoff') b.handoffs += 1;
  }
  for (const o of liveOrders) {
    const b = ensureBot(o.sourceBot || o.botId);
    b.orders = Math.max(b.orders, 0) + 1;
  }

  // Format ruleStats as flat numeric map while preserving detailed hits in ruleStatsDetailed
  const ruleStats = {};
  const ruleStatsDetailed = {};
  for (const [k, v] of Object.entries(ruleStatsMap || {})) {
    const count = typeof v === 'number' ? v : Number(v?.hits ?? v?.count ?? 0) || 0;
    ruleStats[k] = count;
    ruleStatsDetailed[k] = typeof v === 'object' && v ? v : { id: k, hits: count, count };
  }

  const unansweredOpen = (Array.isArray(unansweredItems) ? unansweredItems : []).filter(
    (u) => !u.resolved
  ).length;
  const testUnanswered = (Array.isArray(unansweredItems) ? unansweredItems : []).filter(
    (u) => u.isTest
  ).length;
  const testMemories = (Array.isArray(memoryItems) ? memoryItems : []).filter(
    (m) => m.isTest
  ).length;

  return {
    ruleStats,
    ruleStatsDetailed,
    analytics: {
      daily,
      byBot: [...botMap.values()],
      totals: {
        conversations: live.length,
        orders: orderCount,
        unanswered: unansweredOpen,
        agentHandoffs: handoffs,
        conversionRate,
      },
      deletedConversationIds: [],
    },
    testSummary: {
      testConversations: test.length,
      testUnanswered,
      testMemories,
      memoryCount: (Array.isArray(memoryItems) ? memoryItems : []).length,
      testOrderIds: [
        ...new Set([
          ...test.map((c) => c.orderId).filter(Boolean),
          ...(Array.isArray(botOrders) ? botOrders.filter((o) => o.isTest).map((o) => o.orderId) : []),
        ]),
      ],
    },
    memoryCount: (Array.isArray(memoryItems) ? memoryItems : []).length,
    unansweredOpen,
  };
}
