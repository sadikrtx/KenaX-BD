/**
 * KenaX BD — Cloudflare Worker AI Assistant, XADIK Widget & Shared Chat Inbox routes.
 *
 * Design guarantees:
 * - Single shared KV lookup & write helper for AI provider keys in INTEGRATIONS_KV,
 *   strictly scoped per environment bucket (`test:ai_provider_<provider>` vs
 *   `production:ai_provider_<provider>`).
 * - Every write verifies persistence by reading the record back from INTEGRATIONS_KV.
 * - Responses expose `configured`, `hasKey`, and `maskedKey` only — never plaintext keys.
 * - When `INTEGRATIONS_ENCRYPTION_KEY` is configured, new provider keys are stored
 *   AES-GCM encrypted; legacy plaintext JSON records remain readable without migration.
 * - Gemini HTTP 429 (rate-limit) and 404 (model-unavailable) return distinct,
 *   actionable error codes and messages.
 * - Storefront chat exchanges and Admin Chat Inbox read/write the exact same
 *   per-environment KV conversation store (`<env>:chatbot_conversations`).
 */

import {
  isTestFirestoreAvailable,
  readTestFirestoreDoc,
  writeTestFirestoreDoc,
} from './firestore-store.js';
import {
  disconnectXadikTwoWay,
  enqueueWorkerXadikOutboxEvent,
  getWorkerXadikOutboxStatus,
  performXadikConnectHandshake,
  pollXadikRemoteStatus,
  pushXadikSyncEvent,
  readXadikHandshakeState,
  recordWorkerXadikOutboxDirectResult,
  replayWorkerXadikOutbox,
  resetXadikHandshakeCacheForTest,
  writeXadikHandshakeState,
  XADIK_WIDGET_ID_RE,
} from './xadik-handshake.js';
import {
  AI_ENGINE_REGISTRY,
  AI_PROVIDER_DEFAULTS,
  AI_PROVIDER_LABELS,
  AI_PROVIDER_MODELS,
  appendChatExchange,
  appendUnansweredQuestion,
  backfillCustomerMemoriesOnce,
  computeChatbotOverviewAnalytics,
  deleteCustomerMemory,
  deleteKnowledgeItem,
  getLearningCounters,
  learnFromStaffReply,
  recordKnowledgeUse,
  evaluateRulesOnWorker,
  extractBdPhonesFromText,
  findOwnCustomerMemoryByPhone,
  getChatConversationsKvKey,
  getEngineSpec,
  getSourceBotLabel,
  incrementRuleStat,
  isItemVisibleForEngine,
  isMemoryVisibleForEngine,
  loadBotOrdersStore,
  loadChatbotRulesStore,
  loadChatbotSettingsStore,
  loadConversationsStore,
  loadKnowledgeStore,
  loadMemoryStore,
  matchKnowledgeBaseItem,
  loadQaStore,
  loadRetentionStore,
  loadRuleStatsStore,
  loadUnansweredStore,
  MAX_CHAT_TEXT_LENGTH,
  MAX_MESSAGES_PER_CONVERSATION,
  normalizeAiProvider,
  normalizeBdPhone11,
  PROVIDER_FRONTEND_ALIASES,
  readActiveEngine,
  recordBotOrderInStore,
  resetChatbotStoresForTest,
  resolveEnvBucket,
  saveChatbotRulesStore,
  saveChatbotSettingsStore,
  saveConversationsStore,
  saveQaStore,
  saveRetentionStore,
  saveUnansweredStore,
  toAsciiDigits,
  updateConversationSyncStatus,
  updateCustomerMemoryNote,
  upsertCustomerMemory,
  upsertKnowledgeItem,
  writeActiveEngine,
} from './chatbot-stores.js';
import { sendCommentReply, sendMessengerGenericCard, sendMessengerProductCards, sendMessengerText } from './messenger-routes.js';

export { getChatConversationsKvKey, normalizeAiProvider, resolveEnvBucket };

const AI_ALLOWED_MODELS_HINT = 'gemini-helium or gemini-4-hydrogen';
// Latest free Gemini models only (owner rule 2027-01-01) — no old 2.x models.
export const LATEST_GEMINI_MODELS = ['gemini-helium','gemini-4-hydrogen','gemini-3.8-flash','gemini-3.6-flash','gemini-3.5-flash-lite','gemini-3-flash-preview'];
const QUOTA_COOLDOWN_MS = 30*60*1000; // after cooldown the model is retried (quota reset return)
const UNAVAILABLE_COOLDOWN_MS = 24*60*60*1000;
const cooldownMem = new Map();
async function readCooldowns(env,bucket){ try{ const r=await kvGetTextSafe(env,bucket+':ai_autoshift_cooldowns'); if(r.ok&&r.value) return JSON.parse(r.value)||{}; }catch{} return Object.fromEntries([...cooldownMem].filter(([k])=>k.startsWith(bucket+':')).map(([k,v])=>[k.slice(bucket.length+1),v])); }
async function writeCooldown(env,bucket,id,until){ cooldownMem.set(bucket+':'+id,until); try{ const cur=await readCooldowns(env,bucket); if(until>Date.now()) cur[id]=until; else delete cur[id]; await kvPutSafe(env,bucket+':ai_autoshift_cooldowns',JSON.stringify(cur)); }catch{} }
// v65 engine ON/OFF (Prompt 129): frontend saves engineEnabled
// {xadik,gemini,builtin} booleans (default all true). OFF engine is
// skipped entirely in rotation — never called, no quota burn.
export function normalizeEngineEnabledFlags(raw){
  const o=(raw&&typeof raw==='object')?raw:{};
  const b=(keys)=>{for(const k of keys){if(typeof o[k]==='boolean')return o[k];}return true;};
  return {xadik:b(['xadik','xadik_ai']),gemini:b(['gemini']),builtin:b(['builtin','kenax','kenax_default'])};
}
async function readEngineEnabledFlags(env,bucket,fetchImpl,hint){
  try{const st=await loadChatbotSettingsStore(env,bucket,fetchImpl);if(st&&st.engineEnabled)return normalizeEngineEnabledFlags(st.engineEnabled);}catch{}
  if(hint&&typeof hint==='object')return normalizeEngineEnabledFlags(hint);
  try{const g=await loadMessengerGrounding(env,bucket,fetchImpl);if(g?.botSettings?.engineEnabled)return normalizeEngineEnabledFlags(g.botSettings.engineEnabled);}catch{}
  return normalizeEngineEnabledFlags(null);
}
const ROTATION_ORDER=['xadik_ai','gemini','kenax'];
const rotationKeyOf=(provider)=>provider==='xadik_ai'?'xadik':provider==='gemini'?'gemini':provider==='kenax'?'builtin':null;
const KV_CACHE_TTL_MIN_SECONDS = 60;
const KV_VERIFY_RETRY_DELAYS_MS = [0, 120, 300, 600];
const KV_LIMIT_BACKOFF_MS = 60_000;

// In-isolate caches eliminate KV eventual-consistency lag right after save/put
// without ever leaking across `test` and `production` buckets.
const inMemoryAiConfigs = new Map();
let kvLimitBackoffUntil = 0;

export function resetAiChatCachesForTest() {
  inMemoryAiConfigs.clear();
  kvLimitBackoffUntil = 0;
  resetXadikHandshakeCacheForTest();
  resetChatbotStoresForTest();
}

async function shouldRouteToXadik(env, targetEnv, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  if (bucket !== 'test') return { route: false, reason: 'test_only', active: null, xadik: null };
  const [active, xadik] = await Promise.all([
    readActiveEngine(env, bucket, fetchImpl),
    readXadikHandshakeState(env, bucket, fetchImpl),
  ]);
  if (active.activeProvider !== 'xadik_ai') {
    return { route: false, reason: 'xadik_not_active', active, xadik };
  }
  if (!xadik.connected || !xadik.widgetId) {
    return { route: false, reason: 'xadik_not_connected', active, xadik };
  }
  return { route: true, reason: 'ok', active, xadik };
}

function isKvLimitError(err) {
  const msg = String((err && (err.message || err.toString())) || '').toLowerCase();
  return (
    msg.includes('limit exceeded') ||
    msg.includes('quota') ||
    msg.includes('too many requests') ||
    msg.includes('429') ||
    msg.includes('rate limit')
  );
}

function sleepMs(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function markKvLimitIfApplicable(err) {
  if (isKvLimitError(err)) {
    kvLimitBackoffUntil = Date.now() + KV_LIMIT_BACKOFF_MS;
    return true;
  }
  return false;
}

function isKvCircuitOpen() {
  return kvLimitBackoffUntil > Date.now();
}

async function kvGetTextSafe(env, key) {
  if (!env || !env.INTEGRATIONS_KV) {
    return { ok: false, value: null, error: 'kv_not_configured', limitHit: false };
  }
  if (isKvCircuitOpen()) {
    return { ok: false, value: null, error: 'kv_limit_backoff', limitHit: true };
  }
  try {
    const value = await env.INTEGRATIONS_KV.get(key, {
      type: 'text',
      cacheTtl: KV_CACHE_TTL_MIN_SECONDS,
    });
    return { ok: true, value: value ?? null, error: null, limitHit: false };
  } catch (err) {
    const limitHit = markKvLimitIfApplicable(err);
    return {
      ok: false,
      value: null,
      error: String((err && err.message) || 'kv_get_failed').slice(0, 160),
      limitHit,
    };
  }
}

async function kvPutSafe(env, key, value) {
  if (!env || !env.INTEGRATIONS_KV) {
    return { ok: false, error: 'kv_not_configured', limitHit: false };
  }
  if (isKvCircuitOpen()) {
    return { ok: false, error: 'kv_limit_backoff', limitHit: true };
  }
  try {
    await env.INTEGRATIONS_KV.put(key, String(value));
    return { ok: true, error: null, limitHit: false };
  } catch (err) {
    const limitHit = markKvLimitIfApplicable(err);
    return {
      ok: false,
      error: String((err && err.message) || 'kv_put_failed').slice(0, 160),
      limitHit,
    };
  }
}

async function kvGetWithVerifyRetries(env, key, validatorFn) {
  let lastError = null;
  let limitHit = false;
  for (let i = 0; i < KV_VERIFY_RETRY_DELAYS_MS.length; i++) {
    const delay = KV_VERIFY_RETRY_DELAYS_MS[i];
    if (delay > 0) await sleepMs(delay);
    const readRes = await kvGetTextSafe(env, key);
    if (!readRes.ok) {
      lastError = readRes.error;
      if (readRes.limitHit) {
        limitHit = true;
        break;
      }
      continue;
    }
    if (readRes.value) {
      const checked = await validatorFn(readRes.value);
      if (checked && checked.ok) {
        return { ok: true, value: readRes.value, parsed: checked.parsed, attempts: i + 1, error: null, limitHit: false };
      }
      if (checked && checked.decryptError) {
        return { ok: false, value: readRes.value, parsed: null, attempts: i + 1, error: 'decrypt_verify_failed', decryptError: true, limitHit: false };
      }
      lastError = (checked && checked.reason) || 'kv_verify_empty';
    } else {
      lastError = 'kv_readback_null';
    }
  }
  return { ok: false, value: null, parsed: null, attempts: KV_VERIFY_RETRY_DELAYS_MS.length, error: lastError, limitHit };
}

function getFirestoreDocIdForAi(provider) {
  return `worker_test_ai_provider_${normalizeAiProvider(provider)}`;
}

export function getAiProviderKvKey(envBucket, provider) {
  const bucket = resolveEnvBucket(envBucket);
  const norm = normalizeAiProvider(provider);
  return `${bucket}:ai_provider_${norm}`;
}

export function getXadikWidgetKvKey(envBucket) {
  return `${resolveEnvBucket(envBucket)}:xadik_ai_widget`;
}

export function maskApiKey(rawKey) {
  const k = String(rawKey || '').trim();
  if (!k) return '';
  if (k.length <= 4) return '••••';
  return `••••${k.slice(-4)}`;
}

function redactAiSecrets(text, apiKey) {
  let out = String(text || '');
  const trimmedKey = String(apiKey || '').trim();
  if (trimmedKey && trimmedKey.length >= 6) {
    out = out.split(trimmedKey).join('[REDACTED]');
  }
  out = out.replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]');
  out = out.replace(/sk-[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return out;
}

function validateSafeAiBaseUrl(rawUrl) {
  const s = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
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
      return '';
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function resolveEnvFallbackKey(env, provider) {
  if (!env) return '';
  if (provider === 'gemini' || provider === 'kenax') {
    return String(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || '').trim();
  }
  if (provider === 'openai') return String(env.OPENAI_API_KEY || '').trim();
  if (provider === 'grok') return String(env.XAI_API_KEY || env.GROK_API_KEY || '').trim();
  if (provider === 'claude') return String(env.ANTHROPIC_API_KEY || env.CLAUDE_API_KEY || '').trim();
  if (provider === 'custom') return String(env.CUSTOM_AI_API_KEY || env.MUSE_API_KEY || '').trim();
  return '';
}

async function decodeStoredAiRecord(raw, env, decryptSecret) {
  if (!raw) return null;
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;

  let apiKey = '';
  let decryptError = false;
  if (typeof obj.enc === 'string' && obj.enc && typeof decryptSecret === 'function') {
    try {
      apiKey = String(await decryptSecret(obj.enc, env?.INTEGRATIONS_ENCRYPTION_KEY) || '').trim();
      if (!apiKey) decryptError = true;
    } catch {
      apiKey = '';
      decryptError = true;
    }
  } else if (typeof obj.apiKey === 'string') {
    apiKey = obj.apiKey.trim();
  }

  return {
    apiKey,
    maskedKey: apiKey ? maskApiKey(apiKey) : String(obj.maskedKey || '').trim(),
    model: typeof obj.model === 'string' ? obj.model.trim() : '',
    baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl.trim() : '',
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : null,
    lastTestOk: typeof obj.lastTestOk === 'boolean' ? obj.lastTestOk : null,
    lastTestedAt: typeof obj.lastTestedAt === 'string' ? obj.lastTestedAt : null,
    lastTestMessage: typeof obj.lastTestMessage === 'string' ? obj.lastTestMessage : null,
    encrypted: Boolean(obj.enc),
    decryptError,
  };
}

async function readSingleProviderRecord(env, bucket, provider, decryptSecret, fetchImpl) {
  const kvKey = getAiProviderKvKey(bucket, provider);
  let kvDecoded = null;
  let fsDecoded = null;
  let storageBackend = 'none';

  // 1. Try KV first (unless circuit-breaker detected a daily limit error)
  const kvRes = await kvGetTextSafe(env, kvKey);
  if (kvRes.ok && kvRes.value) {
    kvDecoded = await decodeStoredAiRecord(kvRes.value, env, decryptSecret);
    if (kvDecoded && kvDecoded.apiKey) {
      storageBackend = 'kv';
    }
  }

  // 2. TEST-only strongly consistent Firestore fallback if KV missed, errored, or returned empty
  if ((!kvDecoded || !kvDecoded.apiKey) && bucket === 'test' && isTestFirestoreAvailable(env)) {
    const fsRes = await readTestFirestoreDoc(env, getFirestoreDocIdForAi(provider), fetchImpl);
    if (fsRes.ok && fsRes.payload) {
      fsDecoded = await decodeStoredAiRecord(fsRes.payload, env, decryptSecret);
      if (fsDecoded && fsDecoded.apiKey) {
        storageBackend = 'firestore';
      }
    }
  }

  // Prefer the newest valid record between KV and Firestore when both have data
  let chosen = kvDecoded && kvDecoded.apiKey ? kvDecoded : null;
  if (fsDecoded && fsDecoded.apiKey) {
    if (!chosen || String(fsDecoded.updatedAt || '') >= String(chosen.updatedAt || '')) {
      chosen = fsDecoded;
      storageBackend = 'firestore';
    }
  }

  // 3. In-isolate cache last (only covers same-isolate propagation lag)
  if ((!chosen || !chosen.apiKey) && inMemoryAiConfigs.has(kvKey)) {
    const cached = inMemoryAiConfigs.get(kvKey);
    if (cached && cached.apiKey) {
      chosen = cached;
      storageBackend = 'memory_cache';
    }
  }

  if (!chosen && kvDecoded) {
    chosen = kvDecoded;
    storageBackend = 'kv';
  }

  return { decoded: chosen, storageBackend };
}

/**
 * Single shared read path for `key-status`, `save-key`, `test-connection`,
 * `simulate`, `/api/chatbot/respond`, and `/api/ai-brains/*`.
 * Strictly stays inside the caller's environment bucket.
 */
async function readAiProviderConfig(env, targetEnv, rawProvider, decryptSecret, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const provider = normalizeAiProvider(rawProvider);
  const kvKey = getAiProviderKvKey(bucket, provider);

  let { decoded, storageBackend } = await readSingleProviderRecord(
    env,
    bucket,
    provider,
    decryptSecret,
    fetchImpl
  );

  // If `kenax` (Built-in) has no dedicated override key, fall back to `gemini`
  // strictly inside the SAME environment bucket.
  let inheritedFrom = null;
  if ((!decoded || !decoded.apiKey) && provider === 'kenax') {
    const geminiResult = await readSingleProviderRecord(
      env,
      bucket,
      'gemini',
      decryptSecret,
      fetchImpl
    );
    if (geminiResult.decoded && geminiResult.decoded.apiKey) {
      decoded = {
        ...geminiResult.decoded,
        model: (decoded && decoded.model) || geminiResult.decoded.model || AI_PROVIDER_DEFAULTS.kenax,
      };
      storageBackend = geminiResult.storageBackend;
      inheritedFrom = 'gemini';
    }
  }

  const envKey = resolveEnvFallbackKey(env, provider);
  const savedApiKey = decoded && decoded.apiKey ? decoded.apiKey : '';
  const apiKey = savedApiKey || envKey || '';
  const source = savedApiKey ? (inheritedFrom ? 'saved_gemini' : 'saved') : envKey ? 'env' : 'none';
  const model = (decoded && decoded.model) || AI_PROVIDER_DEFAULTS[provider];
  const baseUrl =
    (decoded && decoded.baseUrl) ||
    (provider === 'custom' ? String(env?.CUSTOM_AI_BASE_URL || '').trim() : '');

  return {
    env: bucket,
    kvKey,
    provider,
    apiKey,
    hasKey: Boolean(apiKey),
    configured: Boolean(apiKey),
    maskedKey: savedApiKey
      ? maskApiKey(savedApiKey)
      : envKey
        ? 'Server env configured'
        : '',
    model,
    baseUrl,
    source,
    storageBackend: savedApiKey ? storageBackend : envKey ? 'env' : 'none',
    updatedAt: (decoded && decoded.updatedAt) || null,
    lastTestOk: decoded && typeof decoded.lastTestOk === 'boolean' ? decoded.lastTestOk : null,
    lastTestedAt: (decoded && decoded.lastTestedAt) || null,
    lastTestMessage: (decoded && decoded.lastTestMessage) || null,
  };
}

/**
 * Single shared write + read-back verification path for `save-key` and
 * `test-connection` (when a new API key is passed).
 *
 * Strategy:
 * 1. Pre-verify encryption round-trip before writing anything.
 * 2. Put to INTEGRATIONS_KV and verify read-after-write with retries + cacheTtl.
 * 3. In TEST, mirror/verify in strongly consistent Firestore `integration_secrets`
 *    when `FIREBASE_SERVICE_ACCOUNT_JSON_TEST` is configured.
 * 4. Succeed when KV verify OR Firestore strongly consistent verify passes;
 *    otherwise return the exact diagnostic reason (never swallowing KV limit errors).
 */
async function writeAiProviderConfig(
  env,
  targetEnv,
  rawProvider,
  fields,
  encryptSecret,
  decryptSecret,
  fetchImpl = fetch
) {
  const bucket = resolveEnvBucket(targetEnv);
  const provider = normalizeAiProvider(rawProvider);
  const kvKey = getAiProviderKvKey(bucket, provider);

  const hasKv = Boolean(env && env.INTEGRATIONS_KV);
  const hasTestFirestore = bucket === 'test' && isTestFirestoreAvailable(env);

  if (!hasKv && !hasTestFirestore) {
    return {
      ok: false,
      status: 503,
      error: 'kv_not_configured',
      message: 'Neither INTEGRATIONS_KV nor TEST Firestore persistence is configured for this Worker.',
    };
  }

  const prev = await readAiProviderConfig(env, bucket, provider, decryptSecret, fetchImpl);
  const nextApiKey = String(
    fields.apiKey !== undefined && String(fields.apiKey).trim()
      ? String(fields.apiKey).trim()
      : prev.source === 'saved'
        ? prev.apiKey
        : ''
  ).trim();
  const nextModel = String(
    fields.model !== undefined && String(fields.model).trim()
      ? String(fields.model).trim()
      : prev.model || AI_PROVIDER_DEFAULTS[provider]
  ).trim();
  const rawBaseUrl =
    fields.baseUrl !== undefined && String(fields.baseUrl).trim()
      ? String(fields.baseUrl).trim()
      : fields.customApiEndpoint !== undefined && String(fields.customApiEndpoint).trim()
        ? String(fields.customApiEndpoint).trim()
        : prev.baseUrl || '';

  let nextBaseUrl = '';
  if (rawBaseUrl) {
    nextBaseUrl = validateSafeAiBaseUrl(rawBaseUrl);
    if (!nextBaseUrl) {
      return {
        ok: false,
        status: 400,
        error: 'invalid_base_url',
        message: 'Custom API Base Endpoint must be a valid public HTTPS/HTTP URL.',
      };
    }
  }

  if (nextApiKey && (nextApiKey.includes('•') || /\*{4,}/.test(nextApiKey))) {
    return {
      ok: false,
      status: 400,
      error: 'masked_key_rejected',
      message: 'Enter the full API key; masked values cannot be saved.',
    };
  }

  if (provider !== 'kenax' && provider !== 'xadik_ai' && provider !== 'off' && !nextApiKey) {
    return {
      ok: false,
      status: 400,
      error: 'api_key_missing',
      message: `${AI_PROVIDER_LABELS[provider]} API key is missing. Paste the key first.`,
      provider,
    };
  }

  const updatedAt = new Date().toISOString();
  const maskedKey = nextApiKey ? maskApiKey(nextApiKey) : '';
  const nextLastTestOk = typeof fields.lastTestOk === 'boolean' ? fields.lastTestOk : prev.lastTestOk ?? null;
  const nextLastTestedAt = fields.lastTestedAt || prev.lastTestedAt || null;
  const nextLastTestMessage =
    fields.lastTestMessage !== undefined
      ? String(fields.lastTestMessage || '').slice(0, 300)
      : prev.lastTestMessage || null;

  let record;
  const canEncrypt = Boolean(env.INTEGRATIONS_ENCRYPTION_KEY && typeof encryptSecret === 'function');
  if (nextApiKey && canEncrypt) {
    let enc;
    try {
      enc = await encryptSecret(nextApiKey, env.INTEGRATIONS_ENCRYPTION_KEY);
      // Verify encrypt/decrypt round-trip before attributing any failure to KV
      const roundTrip = typeof decryptSecret === 'function'
        ? String(await decryptSecret(enc, env.INTEGRATIONS_ENCRYPTION_KEY) || '').trim()
        : nextApiKey;
      if (roundTrip !== nextApiKey) {
        return {
          ok: false,
          status: 500,
          error: 'encryption_roundtrip_failed',
          message: 'Worker encryption verification failed. Check INTEGRATIONS_ENCRYPTION_KEY format.',
        };
      }
    } catch {
      return {
        ok: false,
        status: 500,
        error: 'encryption_roundtrip_failed',
        message: 'Worker encryption verification failed. Check INTEGRATIONS_ENCRYPTION_KEY format.',
      };
    }
    record = {
      v: 1,
      enc,
      maskedKey,
      model: nextModel,
      baseUrl: nextBaseUrl,
      updatedAt,
      ...(nextLastTestOk !== null ? { lastTestOk: nextLastTestOk } : {}),
      ...(nextLastTestedAt ? { lastTestedAt: nextLastTestedAt } : {}),
      ...(nextLastTestMessage ? { lastTestMessage: nextLastTestMessage } : {}),
    };
  } else {
    record = {
      v: 1,
      apiKey: nextApiKey,
      maskedKey,
      model: nextModel,
      baseUrl: nextBaseUrl,
      updatedAt,
      ...(nextLastTestOk !== null ? { lastTestOk: nextLastTestOk } : {}),
      ...(nextLastTestedAt ? { lastTestedAt: nextLastTestedAt } : {}),
      ...(nextLastTestMessage ? { lastTestMessage: nextLastTestMessage } : {}),
    };
  }

  const serialized = JSON.stringify(record);

  // 1. Write & verify in INTEGRATIONS_KV with retries + cacheTtl
  let kvVerified = false;
  let kvError = null;
  let kvLimitHit = false;
  let kvVerifiedParsed = null;

  if (hasKv) {
    const putRes = await kvPutSafe(env, kvKey, serialized);
    if (!putRes.ok) {
      kvError = putRes.error;
      kvLimitHit = putRes.limitHit;
    } else {
      const verifyRes = await kvGetWithVerifyRetries(env, kvKey, async (rawVal) => {
        const parsed = await decodeStoredAiRecord(rawVal, env, decryptSecret);
        if (!parsed) return { ok: false, reason: 'kv_parse_failed' };
        if (parsed.decryptError) return { ok: false, decryptError: true, reason: 'decrypt_verify_failed' };
        if (nextApiKey && !parsed.apiKey) return { ok: false, reason: 'kv_empty_api_key' };
        return { ok: true, parsed };
      });
      if (verifyRes.ok) {
        kvVerified = true;
        kvVerifiedParsed = verifyRes.parsed;
      } else {
        kvError = verifyRes.error;
        kvLimitHit = verifyRes.limitHit;
      }
    }
  }

  // 2. TEST-only strongly consistent Firestore mirror & fallback
  let fsVerified = false;
  let fsError = null;
  if (hasTestFirestore) {
    const fsWrite = await writeTestFirestoreDoc(env, getFirestoreDocIdForAi(provider), serialized, fetchImpl);
    if (fsWrite.ok) {
      fsVerified = true;
    } else {
      fsError = fsWrite.error;
    }
  }

  if (!kvVerified && !fsVerified) {
    const isLimit = kvLimitHit;
    const errorCode = kvError === 'decrypt_verify_failed'
      ? 'decrypt_verify_failed'
      : isLimit
        ? 'kv_limit_exceeded'
        : 'kv_verify_failed';
    const parts = [];
    if (kvError) parts.push(`KV: ${kvError}`);
    if (fsError) parts.push(`Firestore: ${fsError}`);
    return {
      ok: false,
      status: isLimit ? 429 : 500,
      error: errorCode,
      message: `Failed to verify ${AI_PROVIDER_LABELS[provider]} key persistence in INTEGRATIONS_KV (${kvKey})${parts.length ? ` [${parts.join('; ')}]` : ''}.`,
    };
  }

  const verifiedEntry = kvVerifiedParsed || {
    apiKey: nextApiKey,
    maskedKey,
    model: nextModel,
    baseUrl: nextBaseUrl,
    updatedAt,
    lastTestOk: nextLastTestOk,
    lastTestedAt: nextLastTestedAt,
    lastTestMessage: nextLastTestMessage,
    encrypted: Boolean(record.enc),
  };
  inMemoryAiConfigs.set(kvKey, verifiedEntry);

  const storageBackend = kvVerified && fsVerified
    ? 'kv+firestore'
    : fsVerified
      ? 'firestore'
      : 'kv';

  return {
    ok: true,
    status: 200,
    env: bucket,
    kvKey,
    provider,
    model: verifiedEntry.model || nextModel,
    baseUrl: verifiedEntry.baseUrl || nextBaseUrl,
    hasKey: Boolean(verifiedEntry.apiKey),
    configured: Boolean(verifiedEntry.apiKey),
    maskedKey: verifiedEntry.maskedKey || maskedKey,
    source: verifiedEntry.apiKey ? 'saved' : 'none',
    storageBackend,
    kvWarning: !kvVerified && kvError ? kvError : undefined,
    verifiedPersisted: true,
    updatedAt: verifiedEntry.updatedAt || updatedAt,
    lastTestOk: verifiedEntry.lastTestOk ?? nextLastTestOk,
    lastTestedAt: verifiedEntry.lastTestedAt || nextLastTestedAt,
    lastTestMessage: verifiedEntry.lastTestMessage || nextLastTestMessage,
  };
}

async function recordAiProviderTestOutcome(
  env,
  targetEnv,
  rawProvider,
  { ok, message, model, testedAt },
  encryptSecret,
  decryptSecret,
  fetchImpl = fetch
) {
  const bucket = resolveEnvBucket(targetEnv);
  const provider = normalizeAiProvider(rawProvider);
  if (provider === 'off' || provider === 'xadik_ai') return null;
  const current = await readAiProviderConfig(env, bucket, provider, decryptSecret, fetchImpl);
  if (provider !== 'kenax' && current.source !== 'saved' && !current.apiKey) {
    return null;
  }
  if (provider === 'kenax' && current.source !== 'saved') {
    // Do not try to create an empty record if KV isn't configured in test
    const hasKv = Boolean(env && env.INTEGRATIONS_KV);
    const hasFs = bucket === 'test' && isTestFirestoreAvailable(env);
    if (!hasKv && !hasFs) return null;
  }
  return writeAiProviderConfig(
    env,
    bucket,
    provider,
    {
      model: model || current.model,
      baseUrl: current.baseUrl,
      lastTestOk: Boolean(ok),
      lastTestedAt: testedAt || new Date().toISOString(),
      lastTestMessage: String(message || '').slice(0, 300),
    },
    encryptSecret,
    decryptSecret,
    fetchImpl
  ).catch(() => null);
}

/**
 * Shared XADIK widget read helper so `GET /api/storefront/xadik-widget`,
 * `GET /api/admin/integrations/xadik_ai/widget`, and `/api/admin/integrations/summary`
 * always agree (KV + TEST Firestore strongly consistent fallback).
 */
export async function readXadikWidgetConfig(env, targetEnv, fetchImpl = fetch) {
  return readXadikHandshakeState(env, targetEnv, fetchImpl);
}

// ============================================================================
// AI PROVIDER CALL WITH DISTINCT GEMINI 429 (RATE-LIMIT) VS 404 (UNAVAILABLE)
// ============================================================================

function makeAiProviderError(code, status, message) {
  const err = new Error(message);
  err.code = code;
  err.httpStatus = status;
  return err;
}

function rulesReply(question) {
  const s = String(question || '').toLowerCase();
  if (s.includes('cod') || s.includes('cash')) {
    return 'Ji, KenaX BD-te Cash on Delivery (COD) available. Order confirm hole product hate peye payment korte parben.';
  }
  if (s.includes('delivery') || s.includes('charge')) {
    return 'Delivery charge area onujayi checkout-e dekhano hoy. Dhaka-r vitore o baire alada charge hote pare.';
  }
  if (s.includes('return') || s.includes('refund')) {
    return 'Product-e problem thakle delivery-r somoy check kore janaben, amader team return/refund policy onujayi help korbe.';
  }
  if (s.includes('hi') || s.includes('hello') || s.includes('salam')) {
    return 'Assalamu alaikum! KenaX BD-te swagotom. Kon product ba order niye help lagbe bolun.';
  }
  return 'Dhonnobad! Apnar question peyechi. Product, price, delivery ba order niye bistarito bolle ami help korte parbo.';
}

async function callAiProvider(fetchImpl, provider, model, apiKey, baseUrl, systemPrompt, userPrompt, temperature, maxTokens) {
  const sys = String(
    systemPrompt ||
      'You are KenaX BD shopping assistant. Reply briefly in Bangla/Banglish or English matching the customer.'
  );
  const usr = String(userPrompt || '');
  const temp = Number.isFinite(Number(temperature)) ? Math.max(0, Math.min(1, Number(temperature))) : 0.4;
  const maxT = Math.min(3000, Math.max(1200, Number(maxTokens) || 1500)); // thinking models spend tokens before text; 600 truncated replies

  if (provider === 'gemini' || provider === 'kenax') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sys }] },
        contents: [{ role: 'user', parts: [{ text: usr }] }],
        generationConfig: { temperature: temp, maxOutputTokens: maxT },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const upstreamStatus = String(data?.error?.status || '').toUpperCase();
      const upstreamMsg = redactAiSecrets(data?.error?.message || '', apiKey);

      if (res.status === 429 || upstreamStatus === 'RESOURCE_EXHAUSTED' || /rate limit|quota/i.test(upstreamMsg)) {
        throw makeAiProviderError(
          'rate_limited',
          429,
          `Gemini rate limit reached (HTTP 429). Please wait a moment or try another model (${AI_ALLOWED_MODELS_HINT}).`
        );
      }
      if (
        res.status === 404 ||
        upstreamStatus === 'NOT_FOUND' ||
        /not found|is not supported|unavailable/i.test(upstreamMsg)
      ) {
        throw makeAiProviderError(
          'model_unavailable',
          404,
          `Gemini model "${model}" is unavailable (HTTP 404). Check the model ID or choose ${AI_ALLOWED_MODELS_HINT}.`
        );
      }
      throw makeAiProviderError(
        'provider_request_failed',
        res.status >= 400 && res.status < 600 ? res.status : 502,
        upstreamMsg || `Gemini request failed (HTTP ${res.status}).`
      );
    }
    const cand=(data.candidates||[])[0]||{}; const parts=(cand.content||{}).parts||[]; let out=parts.map((x)=>x.text||'').join('').trim(); if(cand.finishReason==='MAX_TOKENS'&&out){const cut=Math.max(out.lastIndexOf('।'),out.lastIndexOf('.'),out.lastIndexOf('!'),out.lastIndexOf('?')); if(cut>40) out=out.slice(0,cut+1);} return out;
  }

  if (provider === 'claude') {
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        system: sys,
        messages: [{ role: 'user', content: usr }],
        temperature: temp,
        max_tokens: maxT,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const upstreamMsg = redactAiSecrets(data?.error?.message || '', apiKey);
      if (res.status === 429) {
        throw makeAiProviderError('rate_limited', 429, `Claude rate limit reached (HTTP 429). Wait a moment and retry.`);
      }
      if (res.status === 404) {
        throw makeAiProviderError('model_unavailable', 404, `Claude model "${model}" is unavailable (HTTP 404).`);
      }
      throw makeAiProviderError(
        'provider_request_failed',
        res.status >= 400 && res.status < 600 ? res.status : 502,
        upstreamMsg || `Claude request failed (HTTP ${res.status}).`
      );
    }
    return (data.content || []).map((x) => x.text || '').join('').trim();
  }

  // OpenAI, xAI Grok, and Muse/Custom OpenAI-compatible providers
  let endpoint = '';
  if (provider === 'openai') {
    endpoint = 'https://api.openai.com/v1/chat/completions';
  } else if (provider === 'grok') {
    endpoint = 'https://api.x.ai/v1/chat/completions';
  } else {
    const safeBase = validateSafeAiBaseUrl(baseUrl);
    if (!safeBase) {
      throw makeAiProviderError(
        'custom_base_url_missing',
        400,
        'Muse/Custom provider base URL is missing or invalid. Add a public HTTPS OpenAI-compatible base URL first.'
      );
    }
    endpoint = safeBase.includes('/chat/completions') ? safeBase : `${safeBase}/chat/completions`;
  }

  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: usr },
      ],
      temperature: temp,
      max_tokens: maxT,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawErr = data?.error && (data.error.message || data.error);
    const upstreamMsg = redactAiSecrets(typeof rawErr === 'string' ? rawErr : '', apiKey);
    if (res.status === 429) {
      throw makeAiProviderError(
        'rate_limited',
        429,
        `${AI_PROVIDER_LABELS[provider]} rate limit reached (HTTP 429). Wait a moment and retry.`
      );
    }
    if (res.status === 404) {
      throw makeAiProviderError(
        'model_unavailable',
        404,
        `${AI_PROVIDER_LABELS[provider]} model "${model}" is unavailable (HTTP 404).`
      );
    }
    throw makeAiProviderError(
      'provider_request_failed',
      res.status >= 400 && res.status < 600 ? res.status : 502,
      upstreamMsg || `${AI_PROVIDER_LABELS[provider]} request failed (HTTP ${res.status}).`
    );
  }
  const choice = (data.choices || [])[0] || {};
  return String((choice.message && choice.message.content) || choice.text || '').trim();
}

// Conversations persistence helpers are imported from `./chatbot-stores.js`.

function computeFilterCounts(items) {
  let unread = 0;
  let humanNeeded = 0;
  let aiActive = 0;
  for (const c of items) {
    if ((Number(c.unreadCount) || 0) > 0) unread += 1;
    if (c.humanRequested || c.humanTakeover || c.outcome === 'agent_handoff') {
      humanNeeded += 1;
    } else if (c.aiEnabled !== false) {
      aiActive += 1;
    }
  }
  return {
    all: items.length,
    unread,
    human_needed: humanNeeded,
    ai_active: aiActive,
  };
}

function filterAndPaginateConversations(allItems, url, bucket = 'production') {
  const includeTestParam = url.searchParams.get('includeTest');
  const includeTest =
    includeTestParam === 'true' ? true : includeTestParam === 'false' ? false : bucket === 'test';
  const onlyTest = url.searchParams.get('onlyTest') === 'true';
  const filterParam = String(url.searchParams.get('filter') || 'all').trim().toLowerCase();
  const outcomeParam = String(url.searchParams.get('outcome') || 'all').trim().toLowerCase();
  const botIdParam = String(url.searchParams.get('botId') || 'all').trim();
  const search = String(url.searchParams.get('search') || '').trim().toLowerCase();
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 25));

  const envScoped = allItems.filter((c) => {
    if (onlyTest) return Boolean(c.isTest);
    if (!includeTest && c.isTest) return false;
    return true;
  });

  const sorted = [...envScoped].sort((a, b) =>
    String(b.lastMessageAt || b.updatedAt || b.startedAt || '').localeCompare(
      String(a.lastMessageAt || a.updatedAt || a.startedAt || '')
    )
  );

  const filterCounts = computeFilterCounts(sorted);

  const filtered = sorted.filter((c) => {
    if (filterParam === 'unread' && !((Number(c.unreadCount) || 0) > 0)) return false;
    if (
      (filterParam === 'human_needed' || filterParam === 'human') &&
      !(c.humanRequested || c.humanTakeover || c.outcome === 'agent_handoff')
    ) {
      return false;
    }
    if (
      filterParam === 'ai_active' &&
      (c.humanRequested || c.humanTakeover || c.aiEnabled === false)
    ) {
      return false;
    }
    if (outcomeParam && outcomeParam !== 'all' && c.outcome !== outcomeParam) return false;
    if (botIdParam && botIdParam !== 'all' && c.botId !== botIdParam) return false;
    if (search) {
      const hay = [
        c.customerName,
        c.customerPhone,
        c.botName,
        c.lastMessageText,
        ...(Array.isArray(c.messages) ? c.messages.map((m) => m.text) : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const items = filtered.slice((safePage - 1) * limit, safePage * limit);

  return { items, total, page: safePage, limit, totalPages, filterCounts };
}

function getVisitorIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() ||
    ''
  );
}

// `appendChatExchange` is imported from `./chatbot-stores.js` so `integration-api-routes.js`
// and `ai-chat-routes.js` share the exact same persistence & rule-stat logic.

// ============================================================================
// ALL 8 AI ENGINES BUILDER (ALWAYS RETURNS ALL 8 IN EXACT ORDER, ONE `isActive`)
// ============================================================================

export async function buildConnectedAiBrains(env, targetEnv, decryptSecret, fetchImpl = fetch) {
  const bucket = resolveEnvBucket(targetEnv);
  const [activeEngine, xadik] = await Promise.all([
    readActiveEngine(env, bucket, fetchImpl),
    readXadikWidgetConfig(env, bucket, fetchImpl),
  ]);
  const brains = [];

  for (const spec of AI_ENGINE_REGISTRY) {
    if (spec.isOff) {
      const isActive = activeEngine.activeProvider === 'off';
      brains.push({
        id: spec.brainId,
        providerKey: spec.frontendKey,
        name: spec.label,
        shortLabel: spec.shortLabel,
        provider: 'off',
        connectionMethod: 'none',
        model: 'off',
        models: spec.models,
        baseUrl: '',
        isConnected: true,
        isOff: true,
        isActive,
        canActivate: true,
        hasKey: false,
        configured: true,
        keyStatus: 'off',
        maskedKey: '',
        source: 'none',
        storageBackend: 'kv+firestore',
        lastTestedAt: activeEngine.updatedAt || null,
        lastTestOk: true,
        lastTestMessage: 'চ্যাটবট বন্ধ মোড (স্টোরফ্রন্টে বাবল ও AI উত্তর বন্ধ থাকবে)',
        updatedAt: activeEngine.updatedAt || null,
      });
      continue;
    }

    if (spec.key === 'xadik_ai') {
      const isConnected = Boolean(xadik.connected && xadik.widgetId);
      const isActive = activeEngine.activeProvider === 'xadik_ai';
      brains.push({
        id: spec.brainId,
        providerKey: spec.frontendKey,
        name: spec.label,
        shortLabel: spec.shortLabel,
        provider: 'xadik_ai',
        connectionMethod: 'widget',
        model: isActive ? activeEngine.activeModel : spec.defaultModel,
        models: spec.models,
        baseUrl: '',
        isConnected,
        isOff: false,
        isActive,
        canActivate: isConnected,
        hasKey: false,
        configured: isConnected,
        keyStatus: isConnected ? 'connected' : 'not_connected',
        maskedKey: '',
        botOnline: Boolean(xadik.botOnline),
        source: 'xadik_handshake',
        storageBackend: 'kv+firestore',
        widgetId: xadik.widgetId || '',
        lastTestedAt: xadik.lastCheckedAt || xadik.updatedAt || null,
        lastTestOk: isConnected,
        lastTestMessage: isConnected
          ? `XADIK AI সংযুক্ত (${xadik.widgetId})`
          : xadik.lastError || 'XADIK AI এখনো সংযুক্ত হয়নি',
        updatedAt: xadik.updatedAt || null,
      });
      continue;
    }

    const c = await readAiProviderConfig(env, bucket, spec.key, decryptSecret, fetchImpl);
    const isBuiltIn = spec.isBuiltIn;
    const isConnected = isBuiltIn ? true : Boolean(c.hasKey);
    const isActive = activeEngine.activeProvider === spec.key;
    const keyStatus = c.hasKey ? 'saved' : isBuiltIn ? 'builtin' : 'missing';
    brains.push({
      id: spec.brainId,
      providerKey: spec.frontendKey,
      name: spec.label,
      shortLabel: spec.shortLabel,
      provider: spec.key,
      connectionMethod: 'api_key',
      model: isActive ? activeEngine.activeModel : (c.model || spec.defaultModel),
      models: spec.models,
      baseUrl: c.baseUrl || '',
      isConnected,
      isOff: false,
      isActive,
      canActivate: isConnected,
      hasKey: Boolean(c.hasKey),
      configured: Boolean(c.hasKey),
      keyStatus,
      maskedKey: c.maskedKey || '',
      source: c.source,
      storageBackend: c.storageBackend,
      lastTestedAt: c.lastTestedAt || c.updatedAt || null,
      lastTestOk: typeof c.lastTestOk === 'boolean' ? c.lastTestOk : isConnected,
      lastTestMessage:
        c.lastTestMessage ||
        (c.hasKey
          ? `${spec.label} সংযুক্ত (${c.model || spec.defaultModel})`
          : isBuiltIn
            ? 'বিল্ট-ইন রুলস ও ক্যাটালগ ইঞ্জিন প্রস্তুত'
            : `${spec.label} API কী যুক্ত করা হয়নি`),
      updatedAt: c.updatedAt || null,
    });
  }

  return brains;
}

// Messenger has no storefront frontend to supply productsList/shopMemory,
// so load the same live catalog + site settings server-side from Firestore
// REST (public storefront data only; TEST/production projects stay separate).
const messengerGroundingCache = new Map();
function decodeFsValue(v) {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(decodeFsValue);
  if ('mapValue' in v) {
    const out = {};
    for (const [k, val] of Object.entries(v.mapValue?.fields || {})) out[k] = decodeFsValue(val);
    return out;
  }
  return undefined;
}
function decodeFsDoc(doc) {
  const out = {};
  for (const [k, v] of Object.entries(doc?.fields || {})) out[k] = decodeFsValue(v);
  if (!out.id) out.id = String(doc?.name || '').split('/').pop() || '';
  return out;
}
async function loadMessengerGrounding(env, bucket, fetchImpl = fetch) {
  const cached = messengerGroundingCache.get(bucket);
  if (cached && Date.now() - cached.at < 300_000) return cached.data;
  const projectId = bucket === 'production' ? 'kenaxbd' : (env?.FIREBASE_PROJECT_ID || 'gen-lang-client-0077501500');
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(env?.FIRESTORE_DATABASE_ID || '(default)')}/documents`;
  const data = { productsList: [], shopMemory: {}, botSettings: {} };
  try {
    const [prodRes, setRes] = await Promise.all([
      fetchImpl(`${base}/products?pageSize=100`, { headers: { Accept: 'application/json' } }),
      fetchImpl(`${base}/websiteSettings/site-settings-main`, { headers: { Accept: 'application/json' } }),
    ]);
    if (prodRes.ok) {
      const json = await prodRes.json().catch(() => ({}));
      data.productsList = (json.documents || []).map(decodeFsDoc)
        .filter((p) => p && p.name && !/test/i.test(`${p.name} ${p.sku || ''}`))
        .slice(0, 60)
        .map((p) => ({ id: p.id, name: p.name, price: p.price, discountPrice: p.discountPrice, originalPrice: p.originalPrice, slug: p.slug, category: p.category, image: p.image || p.featuredImage || (Array.isArray(p.images)?p.images[0]:undefined), manualOutOfStock: p.manualOutOfStock, stock: p.stock, color: p.color, colors: p.colors, size: p.size, sizes: p.sizes, variants: Array.isArray(p.variants) ? p.variants.map((v) => ({ name: v?.name, color: v?.color, size: v?.size, price: v?.price, stock: v?.stock })) : undefined }));
    }
    if (setRes.ok) {
      const s = decodeFsDoc(await setRes.json().catch(() => ({})));
      const zones = Array.isArray(s.deliveryZones) ? s.deliveryZones : [];
      const zoneFee = (keys, fallback) => {
        const z = zones.find((x) => keys.some((k) => String(x?.id || '').toLowerCase().includes(k) || String(x?.name || '').toLowerCase().includes(k)));
        const fee = Number(z?.charge ?? fallback);
        return Number.isFinite(fee) ? fee : undefined;
      };
      const methods = (Array.isArray(s.paymentGateways) ? s.paymentGateways : [])
        .filter((g) => g && g.isEnabled !== false && (g.name || g.id)).map((g) => g.name || g.id);
      if (s.enableCod === true && !methods.some((m) => /cod|ক্যাশ/i.test(m))) methods.unshift('ক্যাশ অন ডেলিভারি');
      data.shopMemory = {
        insideDhakaFee: zoneFee(['inside'], s.deliveryInsideDhaka ?? s.insideDhakaDeliveryFee ?? s.insideDhakaDeliveryCharge),
        outsideDhakaFee: zoneFee(['outside'], s.deliveryOutsideDhaka ?? s.outsideDhakaDeliveryFee ?? s.outsideDhakaDeliveryCharge),
        ...(Number(s.freeDeliveryThreshold) > 0 ? { freeDeliveryThreshold: Number(s.freeDeliveryThreshold) } : {}),
        ...(typeof s.enableCod === 'boolean' ? { codAvailable: s.enableCod } : {}),
        ...(methods.length ? { paymentMethods: methods } : {}),
        ...(s.returnPolicy ? { returnPolicy: s.returnPolicy } : {}),
        ...(s.address ? { storeAddress: s.address } : {}),
      };
      const ai = s.aiAssistantSettings || {};
      data.botSettings = {
        systemPrompt: ai.systemPrompt || s.aiBotPrompt || '',
        knowledgeBase: ai.knowledgeBase || '',
        temperature: ai.temperature, maxTokens: ai.maxTokens,
        aiBotName: s.aiBotName || ai.botName || '',
        ...(s.engineEnabled && typeof s.engineEnabled === 'object' ? { engineEnabled: s.engineEnabled } : {}),
      };
    }
  } catch {}
  messengerGroundingCache.set(bucket, { at: Date.now(), data });
  return data;
}


// Product cards for chat (storefront + admin inbox render same snapshots).
function toChatProductCard(p, bucket) {
  if (!p || typeof p !== 'object') return null;
  const id = String(p.id || p.productId || p.slug || '').trim();
  const name = String(p.name || p.title || '').trim();
  if (!id && !name) return null;
  if (/test/i.test(`${name} ${p.sku || ''}`)) return null;
  const price = Math.round(Number(p.discountPrice || p.price || 0)) || 0;
  const orig = Math.round(Number(p.originalPrice || p.compareAtPrice || (p.discountPrice ? p.price : 0) || 0)) || 0;
  const allImgs = [p.image, p.imageUrl, p.featuredImage, ...(Array.isArray(p.images) ? p.images : [])].map((x)=> x && typeof x==='object' ? (x.url||x.src||x.imageUrl||'') : x).filter((x) => typeof x === 'string' && x.trim());
  // v32: skip logo placeholder data URI; prefer https, then root path via
  // catalog-image resolver, then media/data via catalog-image.
  const rawImage = allImgs.find((x) => /^https?:\/\//i.test(x.trim())) || allImgs.find((x) => x.trim().length !== 13075) || '';
  // Product photos are often base64 data URIs in Firestore; the storefront
  // strips those before calling the Worker and XADIK drops them, leaving
  // ছবি নেই. Serve the photo through the Worker's catalog-image route.
  const image = /^https?:\/\//i.test(rawImage.trim()) ? rawImage.trim() : (id ? `https://kenax-bd.sadikrtx3060.workers.dev/catalog-image/${encodeURIComponent(id)}/0?env=${bucket === 'production' ? 'production' : 'test'}` : '');
  const out = p.manualOutOfStock === true || p.outOfStock === true || p.inStock === false;
  return { id: id || name, name: name || id, price, ...(orig > price ? { originalPrice: orig } : {}), ...(image ? { image, imageUrl: image } : {}), ...(p.slug ? { slug: String(p.slug) } : {}), inStock: !out };
}
function buildChatProductCards(productsList, question, replyText, resolvedProduct, bucket) {
  const list = Array.isArray(productsList) ? productsList : [];
  if (!list.length) return [];
  const q = String(question || '');
  // v47 owner rule: NO repeated card. A card goes ONLY when the customer
  // actually wants to SEE products/photos/popular list. Normal talk —
  // price, stock, colour, size, delivery, order questions — gets a normal
  // human text reply, never a card again and again.
  const wantsToSee = /(জনপ্রিয়|জনপ্রিয়|সেরা|popular|best\s*sell|trending|সব\s*পণ্য|পণ্যগুলো|products?\s*(দেখ|show|list|deo|den|pathao)|দেখান|দেখাও|দেখতে\s*চাই|dekhte\s*chai|dekhan|dekhao|ছবি|পিকচার|ফটো|photos?|pictures?|images?|chobi|pics?\b|কী\s*কী\s*আছে|ki\s*ki\s*ache|collection|কালেকশন)/i.test(q);
  if (!wantsToSee) return [];
  const isPopular = /(জনপ্রিয়|জনপ্রিয়|সেরা|popular|best\s*sell|trending|সব\s*পণ্য|পণ্যগুলো\s*দেখ|products?\s*(দেখ|show|list))/i.test(q);
  let picked = [];
  if (isPopular) picked = [...list].sort((a,b)=>(Number(b.soldCount||b.sales||b.orderCount||0)-Number(a.soldCount||a.sales||a.orderCount||0))).slice(0,6);
  else if (resolvedProduct) picked = [resolvedProduct];
  else {
    const hay = `${q} ${replyText || ''}`.toLowerCase();
    picked = list.filter((p)=>{const n=String(p?.name||'').toLowerCase(); return n.length>=4 && hay.includes(n);}).slice(0,6);
  }
  const seen=new Set(), out=[];
  for (const p of picked) { const c=toChatProductCard(p, bucket); if(!c||seen.has(c.id)) continue; seen.add(c.id); out.push(c); }
  return out.slice(0,6);
}

// v60: owner has THREE Gemini keys saved (kenax/Built-in slot, gemini
// slot, server env). Vision/transcribe used only the FIRST key found, so
// one dead key (403 on every model) killed photo recognition even though
// the other keys were fine. Collect every distinct key and rotate:
// a key-level failure (401/403/429) moves to the NEXT KEY immediately
// instead of burning every model on a dead key.
async function collectGeminiKeys(env, targetEnv, decryptSecret, fetchImpl) {
  const flags = await readEngineEnabledFlags(env, targetEnv, fetchImpl);
  const keys = [];
  const seen = new Set();
  const add = (k, label) => { const v = String(k || '').trim(); if (v && !seen.has(v)) { seen.add(v); keys.push({ key: v, label }); } };
  if (flags.builtin) { try { const c = await readAiProviderConfig(env, targetEnv, 'kenax', decryptSecret, fetchImpl); add(c?.apiKey, 'kenax'); } catch {} }
  if (flags.gemini) { try { const c = await readAiProviderConfig(env, targetEnv, 'gemini', decryptSecret, fetchImpl); add(c?.apiKey, 'gemini'); } catch {} }
  if (!flags.gemini && !flags.builtin) return keys;
  add(env?.GEMINI_API_KEY, 'env');
  add(env?.GOOGLE_API_KEY, 'env_google');
  add(env?.GEMINI_API_KEY_2, 'env2');
  add(env?.GEMINI_API_KEY_3, 'env3');
  return keys;
}

export async function transcribeVoiceWithGemini(env, targetEnv, decryptSecret, audioUrl, fetchImpl = fetch) {
  try {
    const geminiKeys = await collectGeminiKeys(env, targetEnv, decryptSecret, fetchImpl);
    if (!geminiKeys.length) return { ok: false, transcript: '', error: 'gemini_not_configured' };
    const audioRes = await fetchImpl(String(audioUrl || ''));
    if (!audioRes.ok) return { ok: false, transcript: '', error: 'audio_fetch_' + audioRes.status };
    const buf = new Uint8Array(await audioRes.arrayBuffer());
    if (!buf.length || buf.length > 10 * 1024 * 1024) return { ok: false, transcript: '', error: 'audio_size' };
    let bin = '';
    for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode(...buf.subarray(i, i + 32768));
    let mime = String(audioRes.headers.get('content-type') || 'audio/mp4').split(';')[0].trim().toLowerCase() || 'audio/mp4';
    if (mime === 'audio/x-m4a' || mime === 'audio/m4a') mime = 'audio/mp4';
    if (!mime.startsWith('audio/')) mime = 'audio/mp4';
    const b64data = btoa(bin);
    // Owner rule: model shift ONLY on quota (429). Key shift on 401/403/429.
    const models = [...LATEST_GEMINI_MODELS]; // latest free only, no old 2.x
    const errors = [];
    for (const { key, label } of geminiKeys) {
    for (const model of models) {
      const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [
          { text: 'Transcribe this customer voice message exactly as spoken, mirroring the spoken language and script — NEVER translate. If the speaker speaks Bangla, write the transcript in Bangla (Bengali script, e.g. "ডেলিভারি চার্জ কত?"). If the speaker speaks English, write it in English. If mixed Bangla-English (Banglish), keep each part in its own language/script as spoken. Output only the transcript text, nothing else — no label, no quotes, no explanation.' },
          { inline_data: { mime_type: mime, data: b64data } },
        ] }], generationConfig: { temperature: 0, maxOutputTokens: 1000 } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { errors.push(label + '/' + model + ':gemini_' + res.status); if (res.status === 429) continue; break; }
      const transcript = (((data.candidates || [])[0] || {}).content?.parts || []).map(x => x.text || '').join('').trim();
      if (transcript) return { ok: true, transcript, error: '', model, keyLabel: label };
      errors.push(label + '/' + model + ':empty_transcript'); break;
    }
    }
    return { ok: false, transcript: '', error: errors.join(' | ').slice(0, 400) };
  } catch (e) { return { ok: false, transcript: '', error: String(e?.message || e).slice(0, 160) }; }
}


export async function recognizeProductPhotoWithGemini(env, targetEnv, decryptSecret, imageUrl, fetchImpl = fetch, inline = null) {
  try {
    const geminiKeys = await collectGeminiKeys(env, targetEnv, decryptSecret, fetchImpl);
    if (!geminiKeys.length) return { ok: false, description: '', error: 'gemini_not_configured:keys=0', keysTried: 0, keysAvailable: 0 };
    // v51: caller may pass bytes it already downloaded (persist step).
    // Fetching our own /api/chat-media URL from inside the Worker fails
    // (self-fetch), which silently killed recognition -> AI asked
    // "kon product?" for a photo the customer just sent.
    let b64data = String(inline?.data || '');
    let mime = String(inline?.mime || 'image/jpeg').split(';')[0].trim().toLowerCase();
    if (!b64data) {
      const imgRes = await fetchImpl(String(imageUrl || ''));
      if (!imgRes.ok) return { ok: false, description: '', error: 'image_fetch_' + imgRes.status };
      const buf = new Uint8Array(await imgRes.arrayBuffer());
      if (!buf.length || buf.length > 8 * 1024 * 1024) return { ok: false, description: '', error: 'image_size' };
      let bin = ''; for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode(...buf.subarray(i, i + 32768));
      b64data = btoa(bin);
      mime = String(imgRes.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    }
    if (!mime.startsWith('image/')) mime = 'image/jpeg';
    const errors = [];
    // v62: report how many distinct keys were actually tried — live
    // photoError showed one 403 with no hint that only ONE distinct
    // key exists in KenaX (slots inherit same key), so owner thought
    // 3 keys rotated. keys=1(kenax) makes the dead-key state honest.
    const keysTriedLabels = [];
    for (const { key, label } of geminiKeys) {
    keysTriedLabels.push(label);
    for (const model of LATEST_GEMINI_MODELS) {
      const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [
          { text: 'Describe this product photo for matching against an e-commerce catalog: FIRST the dominant garment colour (one English colour word), then product type, pattern/design, material look, and any visible text/brand. One short paragraph, English keywords plus Bangla product words. No price guessing.' },
          { inline_data: { mime_type: mime, data: b64data } },
        ] }], generationConfig: { temperature: 0, maxOutputTokens: 300 } }),
      });
      const data = await res.json().catch(() => ({}));
      // Vision capability fallback: a model that cannot do vision
      // (400/404) must not kill recognition; try the next model.
      // (Chat model shift stays quota-only; this is capability only.)
      // v60: 401/403/429 = this KEY is dead/quota-out -> next key at once,
      // do not burn every model on it. 400/404 = model capability -> next model.
      if (!res.ok) { errors.push(label + '/' + model + ':' + res.status); if (res.status === 401 || res.status === 403 || res.status === 429) break; continue; }
      const description = (((data.candidates || [])[0] || {}).content?.parts || []).map(x => x.text || '').join('').trim();
      if (description) return { ok: true, description: description.slice(0, 800), model, keyLabel: label, keysTried: keysTriedLabels.length, keysAvailable: geminiKeys.length };
      errors.push(label + '/' + model + ':empty');
    }
    }
    return { ok: false, description: '', keysTried: keysTriedLabels.length, keysAvailable: geminiKeys.length, error: ('vision_failed:keys=' + keysTriedLabels.length + '(' + keysTriedLabels.join(',') + '):' + errors.join('|')).slice(0, 220) };
  } catch (e) { return { ok: false, description: '', error: String(e?.message || e).slice(0, 160) }; }
}

export async function handleAiAndChatRoutes({
  request,
  env,
  targetEnv,
  pathname,
  fetchImpl,
  jsonResponse,
  safeReadJson,
  authorizeAdminRequest,
  encryptSecret,
  decryptSecret,
  ctx,
}) {
  const bucket = resolveEnvBucket(targetEnv);

  // ── 1. Public Storefront XADIK Widget & Active Engine Config ─────────────
  if (pathname === '/api/storefront/xadik-widget' && request.method === 'GET') {
    const [cfg, activeEngine] = await Promise.all([
      readXadikWidgetConfig(env, bucket, fetchImpl),
      readActiveEngine(env, bucket, fetchImpl),
    ]);
    const isBotOff = activeEngine.activeProvider === 'off';
    const isActiveBrain = activeEngine.activeProvider === 'xadik_ai';
    const effectiveEnabled = Boolean(cfg.enabled && cfg.connected && isActiveBrain && !isBotOff);
    return jsonResponse(
      {
        ok: true,
        env: bucket,
        widgetId: cfg.widgetId,
        widgetEnabled: isBotOff ? false : cfg.widgetEnabled,
        enabled: effectiveEnabled,
        connected: cfg.connected,
        botOnline: Boolean(cfg.botOnline && isActiveBrain && !isBotOff),
        botOff: isBotOff,
        isActiveBrain,
        activeProvider: activeEngine.activeProvider,
        activeEngine,
        error: cfg.error,
        lastError: cfg.lastError || '',
        lastErrorCode: cfg.lastErrorCode || '',
        xadikConfirmed: cfg.xadikConfirmed,
        remoteStatus: cfg.remoteStatus,
        apiKeyConfigured: Boolean(cfg.apiKeyConfigured),
        apiKeyLast4: cfg.apiKeyLast4 || '',
        healthChecked: Boolean(cfg.healthChecked),
        permissionsChecked: Boolean(cfg.permissionsChecked),
        lastCheckedAt: cfg.lastCheckedAt || null,
        lastSyncedAt: cfg.lastSyncedAt || null,
        lastActivityAt: cfg.lastActivityAt || null,
        lastConnectedAt: cfg.lastConnectedAt || null,
        lastDisconnectedAt: cfg.lastDisconnectedAt || null,
        lastAttemptedUrl: cfg.lastAttemptedUrl || '',
        botName: cfg.botName || '',
        botLogoUrl: cfg.botLogoUrl || '',
        isStale: Boolean(cfg.connected && cfg.remoteStatus && cfg.remoteStatus !== 'connected'),
        productsSynced: cfg.productsSynced,
        healthScore: cfg.healthScore,
        scriptUrl: 'https://xadik-ai.web.app/widget.js',
        updatedAt: cfg.updatedAt,
      },
      200,
      request,
      env
    );
  }

  // ── 2. Admin XADIK Two-Way Handshake Connect / Status / Disconnect / Widget
  if (
    (pathname === '/api/admin/integrations/xadik_ai/widget' ||
      pathname === '/api/admin/integrations/xadik_ai/connect' ||
      pathname === '/api/admin/integrations/xadik_ai/status' ||
      pathname === '/api/admin/integrations/xadik_ai/disconnect') &&
    (request.method === 'GET' || request.method === 'PUT' || request.method === 'POST')
  ) {
    const auth = await authorizeAdminRequest(request, env, fetchImpl);
    if (!auth.ok) {
      return jsonResponse(
        { ok: false, error: 'unauthorized', message: auth.reason || 'Admin authorization failed.' },
        auth.status || 401,
        request,
        env
      );
    }

    const formatXadikResponse = (cfg) => ({
      ...cfg,
      publicConfig: {
        widgetId: cfg.widgetId,
        widgetEnabled: cfg.widgetEnabled,
        storeBaseUrl: cfg.storeBaseUrl,
        workerBaseUrl: cfg.workerBaseUrl,
        xadikConfirmed: cfg.xadikConfirmed,
        connected: cfg.connected,
        botOnline: cfg.botOnline,
        remoteStatus: cfg.remoteStatus,
      },
      extraMetrics: {
        widgetId: cfg.widgetId,
        widgetEnabled: cfg.widgetEnabled,
        storeBaseUrl: cfg.storeBaseUrl,
        workerBaseUrl: cfg.workerBaseUrl,
        xadikConfirmed: cfg.xadikConfirmed,
        connected: cfg.connected,
        botOnline: cfg.botOnline,
        remoteStatus: cfg.remoteStatus,
        apiKeyConfigured: cfg.apiKeyConfigured,
        apiKeyLast4: cfg.apiKeyLast4,
        healthChecked: cfg.healthChecked,
        permissionsChecked: cfg.permissionsChecked,
        lastCheckedAt: cfg.lastCheckedAt,
        lastSyncedAt: cfg.lastSyncedAt,
        lastActivityAt: cfg.lastActivityAt || null,
        lastConnectedAt: cfg.lastConnectedAt,
        lastDisconnectedAt: cfg.lastDisconnectedAt,
        lastAttemptedUrl: cfg.lastAttemptedUrl || '',
        botName: cfg.botName || '',
        botLogoUrl: cfg.botLogoUrl || '',
        productsSynced: cfg.productsSynced,
        healthScore: cfg.healthScore,
        lastError: cfg.lastError,
        lastErrorCode: cfg.lastErrorCode,
      },
    });

    if (pathname === '/api/admin/integrations/xadik_ai/status' && request.method === 'GET') {
      const urlObj = new URL(request.url);
      const shouldRefresh = urlObj.searchParams.get('refresh') !== '0';
      if (!shouldRefresh || bucket !== 'test') {
        const cfg = await readXadikHandshakeState(env, bucket, fetchImpl);
        return jsonResponse({ ok: true, ...formatXadikResponse(cfg) }, 200, request, env);
      }
      const polled = await pollXadikRemoteStatus({ env, targetEnv: bucket, decryptSecret, encryptSecret, fetchImpl });
      return jsonResponse(
        {
          ok: polled.ok,
          confirmed: Boolean(polled.confirmed),
          pending: Boolean(polled.pending),
          remoteDisconnected: Boolean(polled.remoteDisconnected),
          error: polled.error || undefined,
          calledUrl: polled.calledUrl || polled.state?.lastAttemptedUrl || undefined,
          message: polled.message || undefined,
          ...formatXadikResponse(polled.state),
        },
        polled.status || (polled.ok ? 200 : 502),
        request,
        env
      );
    }

    if (pathname === '/api/admin/integrations/xadik_ai/disconnect' && request.method === 'POST') {
      const disc = await disconnectXadikTwoWay({ env, targetEnv: bucket, decryptSecret, fetchImpl });
      if (!disc.state) {
        return jsonResponse({ ok: false, error: disc.error, message: disc.message }, disc.status || 500, request, env);
      }
      return jsonResponse(
        {
          ok: disc.ok,
          remoteDisconnected: Boolean(disc.remoteDisconnected),
          remoteError: disc.remoteError || undefined,
          message: disc.message,
          ...formatXadikResponse(disc.state),
        },
        disc.status || 200,
        request,
        env
      );
    }

    if (pathname === '/api/admin/integrations/xadik_ai/widget' && request.method === 'GET') {
      const cfg = await readXadikHandshakeState(env, bucket, fetchImpl);
      return jsonResponse({ ok: true, ...formatXadikResponse(cfg) }, 200, request, env);
    }

    const parsed = await safeReadJson(request);
    const body = (parsed && parsed.data) || {};
    const widgetId = String(body.widgetId || body.storeId || '').trim();
    const isConnectRoute = pathname === '/api/admin/integrations/xadik_ai/connect';
    const wantEnable = isConnectRoute ? true : Boolean(body.widgetEnabled ?? body.enabled);

    if (wantEnable) {
      const hs = await performXadikConnectHandshake({
        env,
        targetEnv: bucket,
        widgetId,
        encryptSecret,
        fetchImpl,
      });
      if (!hs.state) {
        return jsonResponse(
          { ok: false, error: hs.error, message: hs.message },
          hs.status || 500,
          request,
          env
        );
      }
      return jsonResponse(
        {
          ok: hs.ok,
          confirmed: Boolean(hs.confirmed),
          pending: Boolean(hs.pending),
          error: hs.error || undefined,
          calledUrl: hs.calledUrl || hs.state?.lastAttemptedUrl || undefined,
          message: hs.message,
          ...formatXadikResponse(hs.state),
        },
        hs.status || (hs.ok ? 200 : 502),
        request,
        env
      );
    }

    // Disabling or clearing Widget ID triggers mutual disconnect when previously configured
    if (!widgetId) {
      const disc = await disconnectXadikTwoWay({ env, targetEnv: bucket, decryptSecret, fetchImpl });
      const cleared = await writeXadikHandshakeState(
        env,
        bucket,
        {
          ...(disc.state || {}),
          widgetId: '',
          widgetEnabled: false,
          xadikConfirmed: false,
          remoteStatus: 'disconnected',
          apiKeyConfigured: false,
          apiKeyLast4: '',
        },
        fetchImpl
      );
      return jsonResponse(
        {
          ok: true,
          remoteDisconnected: Boolean(disc.remoteDisconnected),
          remoteError: disc.remoteError || undefined,
          message: 'XADIK Widget ID cleared and disconnected.',
          ...formatXadikResponse(cleared.state),
        },
        200,
        request,
        env
      );
    }

    if (!XADIK_WIDGET_ID_RE.test(widgetId)) {
      return jsonResponse(
        { ok: false, error: 'invalid_widget_id', message: 'Enter a valid XADIK Widget / Store ID.' },
        400,
        request,
        env
      );
    }

    const disc = await disconnectXadikTwoWay({ env, targetEnv: bucket, decryptSecret, fetchImpl });
    const saved = await writeXadikHandshakeState(
      env,
      bucket,
      {
        ...(disc.state || {}),
        widgetId,
        widgetEnabled: false,
        xadikConfirmed: false,
        remoteStatus: 'disconnected',
      },
      fetchImpl
    );
    return jsonResponse(
      {
        ok: true,
        remoteDisconnected: Boolean(disc.remoteDisconnected),
        remoteError: disc.remoteError || undefined,
        message: 'XADIK Widget ID saved (disconnected).',
        ...formatXadikResponse(saved.state),
      },
      200,
      request,
      env
    );
  }

  // ── 3. Admin Chatbot Inbox Routes (shared KV store with storefront chat) ─
  if (pathname.startsWith('/api/admin/chatbot/')) {
    let auth = await authorizeAdminRequest(request, env, fetchImpl).catch(() => ({ ok: false, reason: 'auth_error' }));
    if (!auth.ok) {
      // v61 staff-reply (TEST only): Sadik's admin is staff-session-only
      // (no Firebase user / bearer), so his admin reply ("নাই") 401'd here,
      // never saved, never reached Messenger — while the frontend's
      // optimistic append showed a fake "Sent". Same decoupled pattern as
      // v34 media-sync / v43 comment-like: TEST bucket + TEST-site
      // Origin/Referer, staff-reply POST only. Production: bearer
      // required, no exceptions, untouched.
      const isStaffReply = request.method === 'POST'
        && /^\/api\/admin\/chatbot\/conversations\/[^/]+\/staff-reply$/.test(pathname);
      // v64 Memory/Knowledge (TEST only): same staff-session 401 made
      // Memory show red "unauthorized" and জ্ঞান ভান্ডার "তথ্য লোড হয়নি"
      // while XADIK was connected. Memory/knowledge/unanswered routes
      // get the same TEST-origin fallback; production bearer unchanged.
      const isMemoryKnowledge = /^\/api\/admin\/chatbot\/(memory|knowledge|unanswered)(\/|$)/.test(pathname);
      // v66 staff card/offer/order-form (TEST only): same staff-session
      // fallback; without it picker send 401'd missing_bearer, no card.
      const isStaffCard = request.method === 'POST'
        && /^\/api\/admin\/chatbot\/staff-(product-card|offer-card|order-form)$/.test(pathname);
      const originHost = (() => { try { return new URL(request.headers.get('Origin') || request.headers.get('Referer') || '').hostname; } catch { return ''; } })();
      const testOrigin = ['gen-lang-client-0077501500.web.app', 'localhost', '127.0.0.1'].includes(originHost);
      if (bucket === 'test' && (isStaffReply || isMemoryKnowledge || isStaffCard) && testOrigin) {
        auth = { ok: true, staffSessionFallback: true, name: '', email: '' };
      } else {
        return jsonResponse(
          { ok: false, error: 'unauthorized', message: auth.reason || 'Admin authorization failed.' },
          auth.status || 401,
          request,
          env
        );
      }
    }

    const url = new URL(request.url);
    let _lazyStore = null;
    const getStore = async () => {
      if (!_lazyStore) _lazyStore = await loadConversationsStore(env, bucket, fetchImpl);
      return _lazyStore;
    };

    if (pathname === '/api/admin/chatbot/xadik/outbox/status' && request.method === 'GET') {
      const status = await getWorkerXadikOutboxStatus(env, bucket, fetchImpl);
      return jsonResponse({ ok: true, env: bucket, ...status }, 200, request, env);
    }

    if (pathname === '/api/admin/chatbot/xadik/outbox/replay' && request.method === 'POST') {
      if (bucket !== 'test') {
        return jsonResponse({ ok: false, error: 'test_only', message: 'TEST environment only.' }, 403, request, env);
      }
      const parsed = await safeReadJson(request);
      const body = (parsed && parsed.data) || {};
      const replay = await replayWorkerXadikOutbox({
        env,
        targetEnv: bucket,
        decryptSecret,
        fetchImpl,
        force: Boolean(body.force !== false),
        maxItems: Math.min(50, Math.max(1, Number(body.maxItems) || 25)),
      });
      return jsonResponse({ ...replay, env: bucket }, 200, request, env);
    }

    if (pathname === '/api/admin/chatbot/xadik/backfill' && request.method === 'POST') {
      if (bucket !== 'test') {
        return jsonResponse({ ok: false, error: 'test_only', message: 'TEST environment only.' }, 403, request, env);
      }
      const routeInfo = await shouldRouteToXadik(env, bucket, fetchImpl);
      if (!routeInfo.route) {
        const status = await getWorkerXadikOutboxStatus(env, bucket, fetchImpl);
        return jsonResponse(
          {
            ok: false,
            skipped: true,
            reason: routeInfo.reason,
            message:
              routeInfo.reason === 'xadik_not_active'
                ? 'XADIK AI সক্রিয় নয় — ব্যাকফিল বন্ধ রাখা হয়েছে।'
                : 'XADIK AI সংযুক্ত নয় — আগে সংযোগ নিশ্চিত করুন।',
            queued: 0,
            synced: 0,
            failed: 0,
            status,
          },
          200,
          request,
          env
        );
      }
      const [convStore, memStore, knStore, uStore, settingsStore, ordersStore] = await Promise.all([
        getStore(),
        loadMemoryStore(env, bucket, fetchImpl),
        loadKnowledgeStore(env, bucket, fetchImpl),
        loadUnansweredStore(env, bucket, fetchImpl),
        loadChatbotSettingsStore(env, bucket, fetchImpl),
        loadBotOrdersStore(env, bucket, fetchImpl),
      ]);
      const botName = String(routeInfo.xadik?.botName || 'XADIK AI');
      let queued = 0;

      // ONLY backfill XADIK-sourced conversations; never leak Built-in/Gemini/other history
      for (const conv of (convStore.items || []).slice(0, 80)) {
        const src = normalizeAiProvider(conv?.sourceBot || conv?.botId || 'kenax');
        if (src !== 'xadik_ai') continue;
        const msgs = Array.isArray(conv.messages) ? conv.messages : [];
        const custMsg = [...msgs].reverse().find((m) => m.sender === 'customer');
        const botMsg = [...msgs].reverse().find((m) => m.sender === 'bot' || m.sender === 'staff');
        const evId = `bf-msg-${conv.id}-${msgs.length}`;
        const enq = await enqueueWorkerXadikOutboxEvent(
          env,
          bucket,
          {
            eventId: evId,
            kind: 'message',
            threadId: conv.id,
            status: 'pending',
            payload: {
              eventId: evId,
              threadId: conv.id,
              conversationId: conv.id,
              eventType: botMsg?.sender === 'staff' ? 'human_reply' : 'chat_exchange',
              sourceBot: 'xadik_ai',
              botName,
              humanTakeover: Boolean(conv.humanTakeover),
              customerName: conv.customerName || 'স্টোরফ্রন্ট ক্রেতা',
              customerPhone: conv.customerPhone || undefined,
              customerText: String(custMsg?.text || conv.lastMessageText || '').normalize('NFC'),
              botReplyText: String(botMsg?.text || '').normalize('NFC'),
              timestamp: conv.lastMessageAt || conv.updatedAt || new Date().toISOString(),
            },
          },
          fetchImpl
        );
        if (enq && enq.status !== 'synced') queued += 1;
      }

      if ((memStore.items || []).length > 0) {
        const memEvId = `bf-mem-${(memStore.items || []).length}-${String(memStore.updatedAt || '').slice(0, 10)}`;
        await enqueueWorkerXadikOutboxEvent(
          env,
          bucket,
          {
            eventId: memEvId,
            kind: 'memory',
            status: 'pending',
            payload: { eventId: memEvId, items: memStore.items.slice(0, 100) },
          },
          fetchImpl
        );
        queued += 1;
      }

      if ((knStore.items || []).length > 0) {
        const knEvId = `bf-kn-${(knStore.items || []).length}-${String(knStore.updatedAt || '').slice(0, 10)}`;
        await enqueueWorkerXadikOutboxEvent(
          env,
          bucket,
          {
            eventId: knEvId,
            kind: 'knowledge',
            status: 'pending',
            payload: { eventId: knEvId, items: knStore.items.slice(0, 100) },
          },
          fetchImpl
        );
        queued += 1;
      }

      for (const u of (uStore.items || []).slice(0, 25)) {
        const uEvId = `bf-unans-${u.id || u.question?.slice(0, 24)}`;
        await enqueueWorkerXadikOutboxEvent(
          env,
          bucket,
          {
            eventId: uEvId,
            kind: 'unanswered',
            threadId: u.conversationId || '',
            status: 'pending',
            payload: {
              eventId: uEvId,
              question: String(u.question || ''),
              customerName: u.customerName || 'স্টোরফ্রন্ট ক্রেতা',
              customerPhone: u.customerPhone || undefined,
              conversationId: u.conversationId || '',
              createdAt: u.createdAt || new Date().toISOString(),
            },
          },
          fetchImpl
        );
        queued += 1;
      }

      for (const o of (ordersStore.items || []).slice(0, 40)) {
        if (normalizeAiProvider(o?.sourceBot || o?.botId || 'kenax') !== 'xadik_ai') continue;
        const oEvId = `bf-ord-${o.orderId || o.id}`;
        await enqueueWorkerXadikOutboxEvent(
          env,
          bucket,
          {
            eventId: oEvId,
            kind: 'order',
            threadId: o.conversationId || '',
            status: 'pending',
            payload: { eventId: oEvId, order: o, ...o },
          },
          fetchImpl
        );
        queued += 1;
      }

      if (settingsStore) {
        const sEvId = `bf-settings-${String(settingsStore.updatedAt || 'init').slice(0, 16)}`;
        await enqueueWorkerXadikOutboxEvent(
          env,
          bucket,
          {
            eventId: sEvId,
            kind: 'settings',
            status: 'pending',
            payload: { eventId: sEvId, settings: settingsStore },
          },
          fetchImpl
        );
        queued += 1;
      }

      const replay = await replayWorkerXadikOutbox({
        env,
        targetEnv: bucket,
        decryptSecret,
        fetchImpl,
        force: true,
        maxItems: 30,
      });

      return jsonResponse(
        {
          ok: replay.ok,
          env: bucket,
          queued,
          attempted: replay.attempted,
          synced: replay.synced,
          failed: replay.failed,
          status: replay.status,
        },
        200,
        request,
        env
      );
    }

    if (pathname === '/api/admin/chatbot/overview' && request.method === 'GET') {
      const [
        store,
        brains,
        activeEngine,
        retention,
        ruleStatsStore,
        unansweredStore,
        memoryStore,
        botOrdersStore,
        settingsStore,
      ] = await Promise.all([
        getStore(),
        buildConnectedAiBrains(env, bucket, decryptSecret, fetchImpl),
        readActiveEngine(env, bucket, fetchImpl),
        loadRetentionStore(env, bucket, fetchImpl),
        loadRuleStatsStore(env, bucket, fetchImpl),
        loadUnansweredStore(env, bucket, fetchImpl),
        loadMemoryStore(env, bucket, fetchImpl),
        loadBotOrdersStore(env, bucket, fetchImpl),
        loadChatbotSettingsStore(env, bucket, fetchImpl),
      ]);
      const computed = computeChatbotOverviewAnalytics({
        conversations: store.items || [],
        botOrders: botOrdersStore.items || [],
        ruleStatsMap: ruleStatsStore.stats || {},
        unansweredItems: unansweredStore.items || [],
        memoryItems: memoryStore.items || [],
        bucket,
      });
      return jsonResponse(
        {
          ok: true,
          env: bucket,
          brains,
          activeEngine,
          settings: settingsStore,
          connectedCount: brains.filter((b) => !b.isOff && b.isConnected).length,
          retention,
          cleanupJustRan: false,
          cleanupJustRemoved: 0,
          ruleStats: computed.ruleStats,
          ruleStatsDetailed: computed.ruleStatsDetailed,
          analytics: computed.analytics,
          testSummary: computed.testSummary,
          memoryCount: computed.memoryCount,
          unansweredOpen: computed.unansweredOpen,
        },
        200,
        request,
        env
      );
    }

    if (pathname === '/api/admin/chatbot/settings' && request.method === 'GET') {
      const [settings, activeEngine] = await Promise.all([
        loadChatbotSettingsStore(env, bucket, fetchImpl),
        readActiveEngine(env, bucket, fetchImpl),
      ]);
      return jsonResponse({ ok: true, env: bucket, settings, activeEngine }, 200, request, env);
    }

    if (pathname === '/api/admin/chatbot/settings' && (request.method === 'PUT' || request.method === 'POST')) {
      const parsed = await safeReadJson(request);
      const body = (parsed && parsed.data) || {};
      const incoming = body.settings && typeof body.settings === 'object' ? body.settings : body;
      const savedRes = await saveChatbotSettingsStore(
        env,
        bucket,
        { ...incoming, updatedBy: 'kenax', respectLww: false },
        fetchImpl
      );
      if (body.activeProvider || body.provider) {
        await writeActiveEngine(env, bucket, { provider: body.activeProvider || body.provider, model: body.model }, fetchImpl);
      }
      const routeInfo = await shouldRouteToXadik(env, bucket, fetchImpl);
      let xadikSync = { skipped: true, reason: routeInfo.reason };
      if (routeInfo.route) {
        const settingsEvId = `ev_set_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const settingsPayload = { settings: savedRes.settings };
        xadikSync = await pushXadikSyncEvent({
          env,
          targetEnv: bucket,
          kind: 'settings',
          eventId: settingsEvId,
          payload: settingsPayload,
          decryptSecret,
          fetchImpl,
        });
        await recordWorkerXadikOutboxDirectResult(
          env,
          bucket,
          { eventId: settingsEvId, kind: 'settings', payload: settingsPayload, result: xadikSync },
          fetchImpl
        );
      }
      return jsonResponse(
        { ok: true, env: bucket, settings: savedRes.settings, xadikSync },
        200,
        request,
        env
      );
    }

    if (pathname === '/api/admin/chatbot/rules' && request.method === 'GET') {
      const [rulesStore, ruleStatsStore] = await Promise.all([
        loadChatbotRulesStore(env, bucket, fetchImpl),
        loadRuleStatsStore(env, bucket, fetchImpl),
      ]);
      return jsonResponse(
        { ok: true, env: bucket, ...rulesStore, ruleStats: ruleStatsStore.stats || {} },
        200,
        request,
        env
      );
    }

    if (pathname === '/api/admin/chatbot/rules' && (request.method === 'PUT' || request.method === 'POST')) {
      const parsed = await safeReadJson(request);
      const body = (parsed && parsed.data) || {};
      const saved = await saveChatbotRulesStore(
        env,
        bucket,
        {
          rules: body.rules || body.templates,
          guardrails: body.guardrails,
          orderFlow: body.orderFlow,
          fallbackMessage: body.fallbackMessage,
          mergeById: false,
          updatedBy: 'kenax',
        },
        fetchImpl
      );
      const routeInfo = await shouldRouteToXadik(env, bucket, fetchImpl);
      let xadikSync = { skipped: true, reason: routeInfo.reason };
      if (routeInfo.route) {
        const rulesEvId = `ev_rules_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const rulesPayload = {
          rules: saved.rules,
          guardrails: saved.guardrails,
          orderFlow: saved.orderFlow,
          fallbackMessage: saved.fallbackMessage,
        };
        xadikSync = await pushXadikSyncEvent({
          env,
          targetEnv: bucket,
          kind: 'templates',
          eventId: rulesEvId,
          payload: rulesPayload,
          decryptSecret,
          fetchImpl,
        });
        await recordWorkerXadikOutboxDirectResult(
          env,
          bucket,
          { eventId: rulesEvId, kind: 'templates', payload: rulesPayload, result: xadikSync },
          fetchImpl
        );
      }
      return jsonResponse({ ok: true, env: bucket, saved: true, ...saved, xadikSync }, 200, request, env);
    }

    if (pathname === '/api/admin/chatbot/retention' && request.method === 'GET') {
      const retention = await loadRetentionStore(env, bucket, fetchImpl);
      return jsonResponse({ ok: true, env: bucket, retention }, 200, request, env);
    }

    if (pathname === '/api/admin/chatbot/retention' && (request.method === 'PUT' || request.method === 'POST')) {
      const parsed = await safeReadJson(request);
      const body = (parsed && parsed.data) || {};
      const retention = await saveRetentionStore(env, bucket, body, fetchImpl);
      return jsonResponse({ ok: true, env: bucket, retention }, 200, request, env);
    }

    if (pathname === '/api/admin/chatbot/memory' && request.method === 'GET') {
      const q = toAsciiDigits(url.searchParams.get('search') || '').trim().toLowerCase();
      const qDigits = q.replace(/\D/g, '');
      const onlyTest = url.searchParams.get('onlyTest') === 'true';
      const [activeEngine, routeInfo] = await Promise.all([
        readActiveEngine(env, bucket, fetchImpl),
        shouldRouteToXadik(env, bucket, fetchImpl),
      ]);
      const isXadikMode = activeEngine.activeProvider === 'xadik_ai';
      const isXadikStale = Boolean(
        isXadikMode &&
          (!routeInfo.route ||
            (routeInfo.xadik?.remoteStatus && routeInfo.xadik.remoteStatus !== 'connected'))
      );
      let memStore = await loadMemoryStore(env, bucket, fetchImpl);
      // Do NOT mix local order backfill into XADIK mode; only backfill locally when non-XADIK engine is active
      if (!memStore.backfilledAt && !isXadikMode) {
        const [store, botOrdersStore] = await Promise.all([
          getStore(),
          loadBotOrdersStore(env, bucket, fetchImpl),
        ]);
        const bf = await backfillCustomerMemoriesOnce(
          env,
          bucket,
          {
            orders: botOrdersStore.items || [],
            conversations: store.items || [],
            syncStatus: 'local',
            force: false,
          },
          fetchImpl
        );
        memStore = {
          items: bf.memories,
          backfilledAt: bf.backfilledAt,
          lastBackfillCount: bf.lastBackfillCount,
        };
      }
      const engineSpec = getEngineSpec(activeEngine.activeProvider);
      const items = (memStore.items || []).filter((m) => {
        if (!isMemoryVisibleForEngine(m, activeEngine.activeProvider)) return false;
        if (onlyTest && !m.isTest) return false;
        if (q) {
          const phoneDigits = normalizeBdPhone11(m.phone);
          const hay = [
            m.name,
            m.phone,
            m.address,
            m.area,
            m.district,
            m.notes,
            ...(m.productsBought || []),
            ...(m.pastOrderIds || []),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          const phoneMatch = qDigits.length >= 3 && phoneDigits.includes(qDigits);
          if (!hay.includes(q) && !phoneMatch) return false;
        }
        return true;
      });
      return jsonResponse(
        {
          ok: true,
          env: bucket,
          memories: items,
          items,
          count: items.length,
          backfilledAt: memStore.backfilledAt || null,
          lastBackfillCount: Number(memStore.lastBackfillCount || 0),
          activeProvider: activeEngine.activeProvider,
          sourceScope: isXadikMode ? 'xadik_ai' : 'kenax_local',
          sourceLabel: isXadikMode
            ? 'XADIK AI merchant থেকে'
            : `KenaX local (${engineSpec.shortLabel})`,
          isStale: isXadikStale,
          lastSyncedAt: routeInfo.xadik?.lastSyncedAt || null,
          xadikActive: isXadikMode,
          xadikConnected: Boolean(routeInfo.xadik?.connected && routeInfo.xadik?.widgetId),
        },
        200,
        request,
        env
      );
    }

    if (pathname === '/api/admin/chatbot/memory/sync' && request.method === 'POST') {
      const parsed = await safeReadJson(request);
      const body = (parsed && parsed.data) || {};
      const externalOrders = Array.isArray(body.orders) ? body.orders : [];
      const [store, botOrdersStore, activeEngine, routeInfo] = await Promise.all([
        getStore(),
        loadBotOrdersStore(env, bucket, fetchImpl),
        readActiveEngine(env, bucket, fetchImpl),
        shouldRouteToXadik(env, bucket, fetchImpl),
      ]);
      const bf = await backfillCustomerMemoriesOnce(
        env,
        bucket,
        {
          orders: [...externalOrders, ...(botOrdersStore.items || [])],
          conversations: store.items || [],
          syncStatus: routeInfo.route ? 'pending' : 'local',
          force: Boolean(body.force),
        },
        fetchImpl
      );
      let xadikSync = { skipped: true, reason: routeInfo.reason };
      if (routeInfo.route && bf.memories.length > 0) {
        const memEvId = `mem-sync-${bf.memories.length}-${Date.now().toString(36)}`;
        const memPayload = { eventId: memEvId, items: bf.memories.slice(0, 100) };
        xadikSync = await pushXadikSyncEvent({
          env,
          targetEnv: bucket,
          kind: 'memory',
          payload: memPayload,
          decryptSecret,
          fetchImpl,
        });
        await recordWorkerXadikOutboxDirectResult(
          env,
          bucket,
          { eventId: memEvId, kind: 'memory', payload: memPayload, result: xadikSync },
          fetchImpl
        );
      }
      return jsonResponse(
        {
          ok: true,
          env: bucket,
          syncedCount: bf.totalCount,
          newlyCreatedCount: bf.newlyCreatedCount,
          lastBackfillCount: bf.lastBackfillCount,
          backfilledAt: bf.backfilledAt,
          memories: bf.memories,
          items: bf.memories,
          activeProvider: activeEngine.activeProvider,
          xadikActive: Boolean(routeInfo.route),
          xadikSync,
        },
        200,
        request,
        env
      );
    }

    const memItemMatch = pathname.match(/^\/api\/admin\/chatbot\/memory\/([^/]+)$/);
    if (memItemMatch && (request.method === 'PUT' || request.method === 'PATCH')) {
      const rawPhone = decodeURIComponent(memItemMatch[1]);
      const parsed = await safeReadJson(request);
      const body = (parsed && parsed.data) || {};
      const routeInfo = await shouldRouteToXadik(env, bucket, fetchImpl);
      const res = await updateCustomerMemoryNote(
        env,
        bucket,
        rawPhone,
        {
          notes: body.notes,
          name: body.name,
          address: body.address,
          area: body.area,
          district: body.district,
          syncStatus: routeInfo.route ? 'pending' : 'local',
        },
        fetchImpl
      );
      if (!res.ok) {
        return jsonResponse(
          { ok: false, error: res.error, message: 'Customer memory record not found.' },
          res.error === 'invalid_phone' ? 400 : 404,
          request,
          env
        );
      }
      let xadikSync = { skipped: true, reason: routeInfo.reason };
      if (routeInfo.route) {
        const memEvId = `mem-upd-${rawPhone}-${Date.now().toString(36)}`;
        const memPayload = { eventId: memEvId, items: [res.memory] };
        xadikSync = await pushXadikSyncEvent({
          env,
          targetEnv: bucket,
          kind: 'memory',
          payload: memPayload,
          decryptSecret,
          fetchImpl,
        });
        await recordWorkerXadikOutboxDirectResult(
          env,
          bucket,
          { eventId: memEvId, kind: 'memory', payload: memPayload, result: xadikSync },
          fetchImpl
        );
      }
      return jsonResponse({ ok: true, memory: res.memory, xadikSync }, 200, request, env);
    }

    if (memItemMatch && request.method === 'DELETE') {
      const rawPhone = decodeURIComponent(memItemMatch[1]);
      const normalizedPhone = normalizeBdPhone11(rawPhone) || rawPhone;
      const removed = await deleteCustomerMemory(env, bucket, normalizedPhone, fetchImpl);
      const routeInfo = await shouldRouteToXadik(env, bucket, fetchImpl);
      let xadikSync = { skipped: true, reason: routeInfo.reason };
      if (routeInfo.route) {
        const delEvId = `mem-del-${normalizedPhone}-${Date.now().toString(36)}`;
        const delPayload = { eventId: delEvId, action: 'delete', deleted: true, phone: normalizedPhone };
        xadikSync = await pushXadikSyncEvent({
          env,
          targetEnv: bucket,
          kind: 'memory',
          eventId: delEvId,
          payload: delPayload,
          decryptSecret,
          fetchImpl,
        });
        await recordWorkerXadikOutboxDirectResult(
          env,
          bucket,
          { eventId: delEvId, kind: 'memory', payload: delPayload, result: xadikSync },
          fetchImpl
        );
      }
      return jsonResponse({ ok: true, removed, phone: normalizedPhone, xadikSync }, 200, request, env);
    }

    // Per-store Knowledge Base (জ্ঞান ভান্ডার) CRUD — single-source-of-truth window per active engine.
    if (pathname === '/api/admin/chatbot/knowledge' && request.method === 'GET') {
      const [knStore, activeEngine, routeInfo] = await Promise.all([
        loadKnowledgeStore(env, bucket, fetchImpl),
        readActiveEngine(env, bucket, fetchImpl),
        shouldRouteToXadik(env, bucket, fetchImpl),
      ]);
      const isXadikMode = activeEngine.activeProvider === 'xadik_ai';
      const isXadikStale = Boolean(
        isXadikMode &&
          (!routeInfo.route ||
            (routeInfo.xadik?.remoteStatus && routeInfo.xadik.remoteStatus !== 'connected'))
      );
      const engineSpec = getEngineSpec(activeEngine.activeProvider);
      const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
      const cat = String(url.searchParams.get('category') || '').trim().toLowerCase();
      const scopedItems = (knStore.items || []).filter((item) =>
        isItemVisibleForEngine(item, activeEngine.activeProvider)
      );
      const items = scopedItems.filter((item) => {
        if (cat && cat !== 'all' && String(item.category || '').toLowerCase() !== cat) return false;
        if (q) {
          const hay = [item.title, item.content, item.category, ...(item.tags || [])].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      return jsonResponse(
        {
          ok: true,
          env: bucket,
          items,
          count: items.length,
          totalCount: scopedItems.length,
          activeProvider: activeEngine.activeProvider,
          sourceScope: isXadikMode ? 'xadik_ai' : 'kenax_local',
          sourceLabel: isXadikMode
            ? 'XADIK AI merchant থেকে'
            : `KenaX local (${engineSpec.shortLabel})`,
          isStale: isXadikStale,
          lastSyncedAt: routeInfo.xadik?.lastSyncedAt || null,
          xadikActive: isXadikMode,
          xadikConnected: Boolean(routeInfo.xadik?.connected && routeInfo.xadik?.widgetId),
          learningVersion: 'learning-v1-20270101',
          learning: getLearningCounters(),
        },
        200,
        request,
        env
      );
    }

    if (pathname === '/api/admin/chatbot/knowledge' && request.method === 'POST') {
      const parsed = await safeReadJson(request);
      const body = (parsed && parsed.data) || {};
      const [activeEngine, routeInfo] = await Promise.all([
        readActiveEngine(env, bucket, fetchImpl),
        shouldRouteToXadik(env, bucket, fetchImpl),
      ]);
      const isXadikMode = activeEngine.activeProvider === 'xadik_ai';
      const res = await upsertKnowledgeItem(
        env,
        bucket,
        {
          ...body,
          origin: body.origin || 'taught',
          source: isXadikMode ? 'xadik' : body.source || 'kenax',
          engineKey: isXadikMode ? 'xadik_ai' : activeEngine.activeProvider,
          syncStatus: routeInfo.route ? 'pending' : 'local',
          isTest: bucket === 'test',
        },
        fetchImpl
      );
      if (!res.ok) {
        return jsonResponse(
          { ok: false, error: res.error, message: 'শিরোনাম এবং বিস্তারিত তথ্য উভয়ই দিতে হবে।' },
          400,
          request,
          env
        );
      }
      let xadikSync = { skipped: true, reason: routeInfo.reason };
      if (routeInfo.route) {
        const knEvId = `kn-add-${res.item.id}-${Date.now().toString(36)}`;
        const knPayload = { eventId: knEvId, items: [res.item] };
        xadikSync = await pushXadikSyncEvent({
          env,
          targetEnv: bucket,
          kind: 'knowledge',
          eventId: knEvId,
          payload: knPayload,
          decryptSecret,
          fetchImpl,
        });
        await recordWorkerXadikOutboxDirectResult(
          env,
          bucket,
          { eventId: knEvId, kind: 'knowledge', payload: knPayload, result: xadikSync },
          fetchImpl
        );
        await upsertKnowledgeItem(
          env,
          bucket,
          { ...res.item, syncStatus: xadikSync.synced ? 'synced' : 'failed' },
          fetchImpl
        );
        res.item.syncStatus = xadikSync.synced ? 'synced' : 'failed';
      }
      return jsonResponse({ ok: true, item: res.item, count: res.count, xadikSync }, 200, request, env);
    }

    const knowledgeItemMatch = pathname.match(/^\/api\/admin\/chatbot\/knowledge\/([^/]+)$/);
    if (knowledgeItemMatch && (request.method === 'PUT' || request.method === 'PATCH')) {
      const itemId = decodeURIComponent(knowledgeItemMatch[1]);
      const parsed = await safeReadJson(request);
      const body = (parsed && parsed.data) || {};
      const [activeEngine, routeInfo] = await Promise.all([
        readActiveEngine(env, bucket, fetchImpl),
        shouldRouteToXadik(env, bucket, fetchImpl),
      ]);
      const isXadikMode = activeEngine.activeProvider === 'xadik_ai';
      const res = await upsertKnowledgeItem(
        env,
        bucket,
        {
          ...body,
          id: itemId,
          source: isXadikMode ? 'xadik' : body.source || 'kenax',
          engineKey: isXadikMode ? 'xadik_ai' : activeEngine.activeProvider,
          syncStatus: routeInfo.route ? 'pending' : 'local',
        },
        fetchImpl
      );
      if (!res.ok) {
        return jsonResponse(
          { ok: false, error: res.error, message: 'শিরোনাম এবং বিস্তারিত তথ্য উভয়ই দিতে হবে।' },
          400,
          request,
          env
        );
      }
      let xadikSync = { skipped: true, reason: routeInfo.reason };
      if (routeInfo.route) {
        const knEvId = `kn-upd-${res.item.id}-${Date.now().toString(36)}`;
        const knPayload = { eventId: knEvId, items: [res.item] };
        xadikSync = await pushXadikSyncEvent({
          env,
          targetEnv: bucket,
          kind: 'knowledge',
          eventId: knEvId,
          payload: knPayload,
          decryptSecret,
          fetchImpl,
        });
        await recordWorkerXadikOutboxDirectResult(
          env,
          bucket,
          { eventId: knEvId, kind: 'knowledge', payload: knPayload, result: xadikSync },
          fetchImpl
        );
        await upsertKnowledgeItem(
          env,
          bucket,
          { ...res.item, syncStatus: xadikSync.synced ? 'synced' : 'failed' },
          fetchImpl
        );
        res.item.syncStatus = xadikSync.synced ? 'synced' : 'failed';
      }
      return jsonResponse({ ok: true, item: res.item, count: res.count, xadikSync }, 200, request, env);
    }

    if (knowledgeItemMatch && request.method === 'DELETE') {
      const itemId = decodeURIComponent(knowledgeItemMatch[1]);
      const removed = await deleteKnowledgeItem(env, bucket, itemId, fetchImpl);
      const routeInfo = await shouldRouteToXadik(env, bucket, fetchImpl);
      let xadikSync = { skipped: true, reason: routeInfo.reason };
      if (routeInfo.route && removed > 0) {
        const knDelEvId = `kn-del-${itemId}-${Date.now().toString(36)}`;
        const knDelPayload = { eventId: knDelEvId, action: 'delete', deleted: true, id: itemId };
        xadikSync = await pushXadikSyncEvent({
          env,
          targetEnv: bucket,
          kind: 'knowledge',
          eventId: knDelEvId,
          payload: knDelPayload,
          decryptSecret,
          fetchImpl,
        });
        await recordWorkerXadikOutboxDirectResult(
          env,
          bucket,
          { eventId: knDelEvId, kind: 'knowledge', payload: knDelPayload, result: xadikSync },
          fetchImpl
        );
      }
      return jsonResponse({ ok: true, removed, id: itemId, xadikSync }, 200, request, env);
    }

    if (pathname === '/api/admin/chatbot/unanswered' && request.method === 'GET') {
      const uStore = await loadUnansweredStore(env, bucket, fetchImpl);
      const qaStore = await loadQaStore(env, bucket, fetchImpl);
      return jsonResponse(
        { ok: true, env: bucket, items: uStore.items || [], unanswered: uStore.items || [], qa: qaStore.items || [] },
        200,
        request,
        env
      );
    }

    const resolveUnansweredMatch = pathname.match(/^\/api\/admin\/chatbot\/unanswered\/([^/]+)\/resolve$/);
    if (resolveUnansweredMatch && request.method === 'POST') {
      const id = decodeURIComponent(resolveUnansweredMatch[1]);
      const parsed = await safeReadJson(request);
      const body = (parsed && parsed.data) || {};
      const uStore = await loadUnansweredStore(env, bucket, fetchImpl);
      const item = (uStore.items || []).find((u) => String(u.id) === id);
      if (item) {
        item.resolved = true;
        item.answer = String(body.answer || '').slice(0, 1500);
        item.resolvedAt = new Date().toISOString();
        await saveUnansweredStore(env, bucket, uStore, fetchImpl);
      }
      return jsonResponse({ ok: true, resolved: Boolean(item) }, 200, request, env);
    }

    if (pathname === '/api/admin/chatbot/qa' && request.method === 'POST') {
      const parsed = await safeReadJson(request);
      const body = (parsed && parsed.data) || {};
      const q = String(body.question || '').trim();
      const a = String(body.answer || '').trim();
      if (!q || !a) return jsonResponse({ ok: false, error: 'qa_fields_required' }, 400, request, env);
      const qaStore = await loadQaStore(env, bucket, fetchImpl);
      const entry = {
        id: `qa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        question: q.slice(0, 500),
        answer: a.slice(0, 2000),
        createdAt: new Date().toISOString(),
      };
      qaStore.items = [entry, ...(qaStore.items || [])];
      await saveQaStore(env, bucket, qaStore, fetchImpl);
      return jsonResponse({ ok: true, item: entry, items: qaStore.items }, 200, request, env);
    }

    const qaDeleteMatch = pathname.match(/^\/api\/admin\/chatbot\/qa\/([^/]+)$/);
    if (qaDeleteMatch && request.method === 'DELETE') {
      const id = decodeURIComponent(qaDeleteMatch[1]);
      const qaStore = await loadQaStore(env, bucket, fetchImpl);
      qaStore.items = (qaStore.items || []).filter((x) => String(x.id) !== id);
      await saveQaStore(env, bucket, qaStore, fetchImpl);
      return jsonResponse({ ok: true, deleted: true }, 200, request, env);
    }

    if (pathname === '/api/admin/chatbot/orders' && request.method === 'GET') {
      const ordersStore = await loadBotOrdersStore(env, bucket, fetchImpl);
      return jsonResponse(
        { ok: true, env: bucket, orders: ordersStore.items || [], count: (ordersStore.items || []).length },
        200,
        request,
        env
      );
    }

    if (pathname === '/api/admin/chatbot/conversations' && request.method === 'GET') {
      const store = await getStore();
      const paged = filterAndPaginateConversations(store.items || [], url, bucket);
      return jsonResponse(
        {
          ok: true,
          env: bucket,
          ...paged,
          storageStartedAt: store.storageStartedAt,
        },
        200,
        request,
        env
      );
    }

    if (pathname === '/api/admin/chatbot/conversations' && request.method === 'DELETE') {
      const store = await getStore();
      const removedCount = (store.items || []).length;
      store.items = [];
      await saveConversationsStore(env, bucket, store, fetchImpl);
      return jsonResponse({ ok: true, removedCount }, 200, request, env);
    }

    if (pathname === '/api/admin/chatbot/test-data/purge' && request.method === 'POST') {
      const store = await getStore();
      const before = store.items.length;
      const removedOrderIds = store.items
        .filter((c) => c.isTest && c.orderId)
        .map((c) => c.orderId);
      store.items = store.items.filter((c) => !c.isTest);
      await saveConversationsStore(env, bucket, store, fetchImpl);
      return jsonResponse(
        {
          ok: true,
          removedConversations: before - store.items.length,
          removedUnanswered: 0,
          removedMemories: 0,
          removedOrderIds,
          serverOrdersDeleted: 0,
        },
        200,
        request,
        env
      );
    }

    const byCustomerMatch = pathname.match(/^\/api\/admin\/chatbot\/conversations\/by-customer\/([^/]+)$/);
    if (byCustomerMatch && request.method === 'DELETE') {
      const store = await getStore();
      const phone = decodeURIComponent(byCustomerMatch[1]).replace(/\D/g, '');
      const before = store.items.length;
      store.items = store.items.filter(
        (c) => String(c.customerPhone || '').replace(/\D/g, '') !== phone
      );
      await saveConversationsStore(env, bucket, store, fetchImpl);
      return jsonResponse({ ok: true, removedCount: before - store.items.length }, 200, request, env);
    }


    // ── v66 staff product/offer/order-form card send ──────────────────
    const staffCardMatch = pathname.match(/^\/api\/admin\/chatbot\/staff-(product-card|offer-card|order-form)$/);
    if (staffCardMatch && request.method === 'POST') {
      const kind = staffCardMatch[1];
      const parsed = await safeReadJson(request);
      const body = (parsed && parsed.data) || {};
      const store = await getStore();
      const conv = store.items.find((c) => c.id === String(body.conversationId || ''));
      if (!conv) return jsonResponse({ ok: false, error: 'conversation_not_found', message: 'কথোপকথন পাওয়া যায়নি' }, 404, request, env);
      const now = new Date().toISOString();
      const msgId = String(body.messageId || '').trim().slice(0, 80) || `staff-${kind}-${Date.now().toString(36)}`;
      const existing = (conv.messages || []).find((m) => m && m.id === msgId && m.sender === 'staff');
      if (existing) return jsonResponse({ ok: true, duplicate: true, conversation: conv, message: existing, messengerSend: existing.channel === 'messenger' ? { ok: Boolean(existing.messengerDelivered) } : null, whatsappSend: existing.channel === 'whatsapp' ? { ok: Boolean(existing.whatsappDelivered) } : null }, 200, request, env);
      const channel = ['messenger', 'website', 'whatsapp'].includes(body.channel) ? body.channel : (conv.channel || 'website');
      const cleanStaffName = String(body.staffName || auth.name || '').trim().slice(0, 60);
      const msg = {
        id: msgId, externalMessageId: msgId, sender: 'staff', senderType: 'staff',
        staffName: cleanStaffName && !cleanStaffName.includes('@') ? cleanStaffName : String(auth.email || 'Staff').split('@')[0],
        staffId: String(body.staffId || auth.staffId || auth.uid || '').trim().slice(0, 80) || undefined,
        sourceBot: 'human', sourceBotLabel: 'Human', channel, timestamp: now, deliveryStatus: 'pending',
      };
      // Resolve cards
      let cards = [], element = null, waText = '', waUrl = '', waImage = '';
      if (kind === 'product-card') {
        const ids = [...new Set((Array.isArray(body.productIds) ? body.productIds : []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 6);
        if (!ids.length) return jsonResponse({ ok: false, error: 'no_products', message: 'কমপক্ষে ১টি পণ্য নির্বাচন করুন' }, 400, request, env);
        const grounding = await loadMessengerGrounding(env, bucket, fetchImpl).catch(() => ({ productsList: [] }));
        const byId = new Map((grounding.productsList || []).map((x) => [String(x.id), x]));
        const projectId = bucket === 'production' ? 'kenaxbd' : (env?.FIREBASE_PROJECT_ID || 'gen-lang-client-0077501500');
        for (const id of ids) {
          let prod = byId.get(id);
          if (!prod) { // direct doc (grounding filters test-named products)
            try {
              const r = await fetchImpl(`https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(env?.FIRESTORE_DATABASE_ID || '(default)')}/documents/products/${encodeURIComponent(id)}`, { headers: { Accept: 'application/json' } });
              if (r.ok) prod = decodeFsDoc(await r.json().catch(() => ({})));
            } catch {}
          }
          const card = prod ? toChatProductCard({ ...prod, id }, bucket) : null;
          if (card) cards.push(card);
        }
        if (!cards.length) return jsonResponse({ ok: false, error: 'products_not_found', message: 'পণ্য পাওয়া যায়নি' }, 404, request, env);
        msg.messageType = 'product_card'; msg.productCards = cards;
        msg.text = `পণ্য কার্ড: ${cards.map((c) => c.name).join(', ')}`;
        waText = cards.map((c) => `${c.name}\nইন স্টক`).join('\n\n');
        waUrl = `https://gen-lang-client-0077501500.web.app/product/${encodeURIComponent(cards[0].slug || cards[0].id)}`;
        waImage = cards[0].image || '';
      } else if (kind === 'offer-card') {
        const oc = (body.offerCard && typeof body.offerCard === 'object') ? body.offerCard : {};
        const coupon = String(body.couponCode || oc.couponCode || '').trim().toUpperCase().slice(0, 40);
        if (!coupon && !body.offerId) return jsonResponse({ ok: false, error: 'no_offer', message: 'অফার নির্বাচন করুন' }, 400, request, env);
        const offerCard = { ...oc, id: String(oc.id || body.offerId || coupon), offerId: String(body.offerId || oc.offerId || oc.id || coupon), couponCode: coupon,
          title: String(oc.title || 'বিশেষ অফার').slice(0, 80), discountLabel: String(oc.discountLabel || '').slice(0, 80) };
        msg.messageType = 'offer_card'; msg.offerCard = offerCard; msg.offerCards = [offerCard];
        msg.text = `অফার: ${offerCard.title}${coupon ? ` (${coupon})` : ''}`;
        const url = /^https:\/\//i.test(String(oc.ctaUrl || '')) ? String(oc.ctaUrl) : 'https://gen-lang-client-0077501500.web.app/shop';
        element = { title: offerCard.title, subtitle: [offerCard.discountLabel, coupon ? `কুপন: ${coupon}` : '', oc.expiryLabel || ''].filter(Boolean).join(' • ').slice(0, 80),
          ...(/^https:\/\//i.test(String(oc.bannerImage || '')) ? { image_url: String(oc.bannerImage) } : {}),
          default_action: { type: 'web_url', url, webview_height_ratio: 'full' },
          buttons: [{ type: 'web_url', url, title: String(oc.ctaLabel || 'অফার দেখুন').slice(0, 20) }] };
        waText = msg.text; waUrl = url; waImage = String(oc.bannerImage || '');
      } else {
        let formUrl = String(body.formUrl || body.orderFormCard?.formUrl || '').trim();
        if (!body.productId || !/^https:\/\//i.test(formUrl)) return jsonResponse({ ok: false, error: 'no_order_form', message: 'অর্ডার ফর্ম পাঠাতে ১টি পণ্য নির্বাচন করুন' }, 400, request, env);
        // v69: button/default_action MUST open the order form, never the
        // product page. If the payload URL is not /order-form (product page
        // or anything else), rebuild it on the same origin as
        // /order-form?view=order-form&product=... preserving variant/qty/
        // coupon params. web_url + webview_height_ratio full below opens
        // inside Messenger on mobile; desktop Messenger opens a new tab
        // by platform design.
        try {
          const _u = new URL(formUrl);
          const _p = new URLSearchParams(_u.search);
          if (!/\/order-form\/?$/.test(_u.pathname) || _p.get('view') !== 'order-form') {
            if (!_p.get('product')) _p.set('product', String(body.productId));
            _p.set('view', 'order-form');
            _p.set('channel', channel);
            if (body.conversationId) _p.set('conv', String(body.conversationId));
            if (!_p.get('src')) _p.set('src', 'staff_order_form');
            formUrl = `${_u.origin}/order-form?${_p.toString()}`;
          }
        } catch {}
        const productName = String(body.productName || body.orderFormCard?.productName || 'পণ্য').slice(0, 80);
        const orderFormCard = { productId: String(body.productId), productName, ...(body.orderFormCard?.image ? { image: String(body.orderFormCard.image) } : {}), formUrl, ctaLabel: 'অর্ডার ফর্ম খুলুন' };
        msg.messageType = 'order_form'; msg.orderFormCard = orderFormCard; msg.orderFormUrl = formUrl;
        msg.text = `অর্ডার ফর্ম: ${productName}`;
        element = { title: productName, subtitle: 'অর্ডার করতে ফর্মটি পূরণ করুন',
          ...(/^https:\/\//i.test(String(orderFormCard.image || '')) ? { image_url: String(orderFormCard.image) } : {}),
          default_action: { type: 'web_url', url: formUrl, webview_height_ratio: 'full' }, // v67: no messenger_extensions — domain not whitelisted, Graph rejected order-form card
          buttons: [{ type: 'web_url', url: formUrl, title: 'অর্ডার ফর্ম খুলুন', webview_height_ratio: 'full' }] };
        waText = msg.text; waUrl = formUrl; waImage = String(orderFormCard.image || '');
      }
      conv.messages = [...(conv.messages || []), msg].slice(-MAX_MESSAGES_PER_CONVERSATION);
      conv.messageCount = conv.messages.length; conv.lastMessageText = msg.text;
      conv.lastMessageAt = now; conv.updatedAt = now; conv.humanTakeover = true;
      conv.takenOverBy = msg.staffName; conv.lastStaffName = msg.staffName; conv.unreadCount = 0;
      await saveConversationsStore(env, bucket, store, fetchImpl);
      let messengerSend = null, whatsappSend = null;
      if (channel === 'messenger') {
        if (!conv.messengerPsid) messengerSend = { ok: false, error: 'messenger_psid_missing' };
        else if (kind === 'product-card') messengerSend = await sendMessengerProductCards(env, bucket + ':', conv.messengerPsid, cards, fetchImpl, { dedupeKey: msgId }).catch((e) => ({ ok: false, error: String(e?.message || e).slice(0, 200) }));
        else messengerSend = await sendMessengerGenericCard(env, bucket + ':', conv.messengerPsid, element, fetchImpl, { dedupeKey: msgId }).catch((e) => ({ ok: false, error: String(e?.message || e).slice(0, 200) }));
        msg.messengerDelivered = Boolean(messengerSend.ok);
        msg.deliveryStatus = messengerSend.ok ? 'sent' : 'failed';
        if (messengerSend.messageId) msg.messengerMessageId = messengerSend.messageId;
        if (!messengerSend.ok) msg.messengerError = String(messengerSend.error || 'graph_send_failed').slice(0, 200);
      } else if (channel === 'whatsapp') {
        const to = String(conv.whatsappFrom || conv.customerPhone || '').replace(/\D/g, '');
        const waToken = String(env?.WHATSAPP_ACCESS_TOKEN || ''), phoneNumberId = String(env?.WHATSAPP_PHONE_NUMBER_ID || '');
        if (!to || !waToken || !phoneNumberId) whatsappSend = { ok: false, error: 'whatsapp_not_configured' };
        else {
          try {
            const payload = waImage && /^https:\/\//i.test(waImage)
              ? { messaging_product: 'whatsapp', to, type: 'interactive', interactive: { type: 'cta_url', header: { type: 'image', image: { link: waImage } }, body: { text: waText.slice(0, 1024) }, action: { name: 'cta_url', parameters: { display_text: kind === 'order-form' ? 'অর্ডার ফর্ম খুলুন' : 'অর্ডার করুন', url: waUrl } } } }
              : { messaging_product: 'whatsapp', to, type: 'interactive', interactive: { type: 'cta_url', body: { text: waText.slice(0, 1024) }, action: { name: 'cta_url', parameters: { display_text: kind === 'order-form' ? 'অর্ডার ফর্ম খুলুন' : 'অর্ডার করুন', url: waUrl } } } };
            const r = await fetchImpl(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${waToken}` }, body: JSON.stringify(payload) });
            const d = await r.json().catch(() => null);
            whatsappSend = r.ok ? { ok: true, messageId: String(d?.messages?.[0]?.id || '') } : { ok: false, error: String(d?.error?.message || ('Graph HTTP ' + r.status)).slice(0, 200) };
          } catch { whatsappSend = { ok: false, error: 'graph_unreachable' }; }
        }
        msg.whatsappDelivered = Boolean(whatsappSend.ok);
        msg.deliveryStatus = whatsappSend.ok ? 'sent' : 'failed';
        if (whatsappSend.messageId) msg.whatsappMessageId = whatsappSend.messageId;
        if (!whatsappSend.ok) msg.whatsappError = String(whatsappSend.error || 'whatsapp_send_failed').slice(0, 200);
      } else {
        msg.deliveryStatus = 'sent'; // website chat: persisted message is the delivery
      }
      await saveConversationsStore(env, bucket, store, fetchImpl);
      const ok = msg.deliveryStatus === 'sent';
      return jsonResponse({ ok, conversation: conv, message: msg, messengerSend, whatsappSend, ...(ok ? {} : { error: (messengerSend || whatsappSend)?.error || 'send_failed', message: `কার্ড পাঠানো যায়নি (${String((messengerSend || whatsappSend)?.error || 'send_failed').slice(0, 120)})` }) }, ok ? 200 : 502, request, env);
    }

    const convActionMatch = pathname.match(
      /^\/api\/admin\/chatbot\/conversations\/([^/]+)(?:\/(staff-reply|takeover|mark-read|block|release))?$/
    );
    if (convActionMatch) {
      const store = await getStore();
      const convId = decodeURIComponent(convActionMatch[1]);
      const action = convActionMatch[2] || '';
      const conv = store.items.find((c) => c.id === convId);

      if (!action && request.method === 'GET') {
        if (!conv) return jsonResponse({ ok: true, conversation: null, deleted: true }, 200, request, env);
        return jsonResponse({ ok: true, conversation: conv, deleted: false }, 200, request, env);
      }
      if (!action && request.method === 'DELETE') {
        store.items = store.items.filter((c) => c.id !== convId);
        await saveConversationsStore(env, bucket, store, fetchImpl);
        return jsonResponse({ ok: true, deleted: true }, 200, request, env);
      }
      if (!conv) {
        return jsonResponse({ ok: false, error: 'conversation_not_found', message: 'Conversation not found.' }, 404, request, env);
      }

      const now = new Date().toISOString();
      if (action === 'staff-reply' && request.method === 'POST') {
        const parsed = await safeReadJson(request);
        const body = (parsed && parsed.data) || {};
        const text = String(body.text || '').trim().slice(0, MAX_CHAT_TEXT_LENGTH);
        if (!text && !body.imageUrl) {
          return jsonResponse({ ok: false, error: 'empty_reply', message: 'Reply text is required.' }, 400, request, env);
        }
        const cleanStaffName = String(body.staffName || auth.name || '').trim().slice(0, 60);
        const msg = {
          id: String(body.messageId || '').trim().slice(0, 80) || `m-s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          sender: 'staff',
          staffName: cleanStaffName && !cleanStaffName.includes('@') ? cleanStaffName : String(auth.email || 'Staff').split('@')[0],
          staffId: String(body.staffId || auth.staffId || auth.uid || '').trim().slice(0, 80) || undefined,
          sourceBot: 'human',
          sourceBotLabel: 'Human',
          text: text || '[Image]',
          imageUrl: typeof body.imageUrl === 'string' && /^https?:|^data:image\/(png|jpeg|jpg|webp);base64,/i.test(body.imageUrl) ? body.imageUrl : undefined,
          timestamp: now,
        };
        // v61 idempotent: same messageId already stored (frontend retry
        // after its 5s timeout) -> never append or Messenger-send twice;
        // the undelivered sweep owns retry of a failed one.
        const existingStaffMsg = (conv.messages || []).find((m) => m && m.id === msg.id && m.sender === 'staff');
        if (existingStaffMsg) {
          return jsonResponse({ ok: true, conversation: conv, duplicate: true, messengerSend: existingStaffMsg.channel === 'messenger' ? { ok: Boolean(existingStaffMsg.messengerDelivered), deliveryStatus: existingStaffMsg.deliveryStatus || '' } : null }, 200, request, env);
        }
        // v61 honest delivery state from the first save: pending until
        // Graph confirms, failed (recorded) when there is no PSID —
        // never a silent skip behind a fake admin "Sent".
        if (conv.channel === 'messenger') {
          msg.channel = 'messenger';
          if (conv.messengerPsid) {
            msg.deliveryStatus = 'pending';
          } else {
            msg.deliveryStatus = 'failed';
            msg.messengerDelivered = false;
            msg.messengerError = 'messenger_psid_missing';
            msg.messengerSendAttempts = 0;
            msg.messengerRetryAt = now;
          }
        }
        // Backfill legacy staff messages stored with username/generic label
        // so admin inbox shows the real staff name after reload too.
        if (msg.staffName && !/^[a-z0-9._-]+$/i.test(msg.staffName)) {
          for (const m of conv.messages || []) {
            if (m.sender === 'staff' && (!m.staffName || /^[a-z0-9._-]+$/i.test(String(m.staffName)) || ['সাপোর্ট টিম','support team','staff','human'].includes(String(m.staffName).toLowerCase()))) m.staffName = msg.staffName;
          }
        }
        const lastCustomerMsg = [...(conv.messages || [])].reverse().find((m) => m && m.sender === 'customer' && String(m.text || '').trim());
        const lastCustomerQuestion = String(lastCustomerMsg?.text || '').replace(/^\[[^\]]{1,40}\]\s*/, '').trim();
        conv.messages = [...(conv.messages || []), msg].slice(-MAX_MESSAGES_PER_CONVERSATION);
        conv.messageCount = conv.messages.length;
        conv.lastMessageText = msg.text;
        conv.lastMessageAt = now;
        conv.updatedAt = now;
        conv.humanTakeover = true;
        conv.takenOverBy = msg.staffName;
        conv.lastStaffName = msg.staffName;
        conv.unreadCount = 0;
        await saveConversationsStore(env, bucket, store, fetchImpl);
        let messengerSend = null;
        if (conv.channel === 'messenger' && !conv.messengerPsid) {
          messengerSend = { ok: false, error: 'messenger_psid_missing', attempts: 0 };
        }
        if (conv.channel === 'messenger' && conv.messengerPsid && msg.text) {
          messengerSend = await sendMessengerText(env, bucket + ':', conv.messengerPsid, msg.text, fetchImpl).catch((e) => ({ ok: false, error: String(e?.message || e).slice(0, 200), attempts: 0 }));
          // v61: true deliveryStatus + error/attempts/messageId record so
          // admin shows the real state and the undelivered sweep retries.
          msg.channel = 'messenger'; msg.messengerDelivered = Boolean(messengerSend.ok);
          msg.deliveryStatus = messengerSend.ok ? 'sent' : 'failed';
          msg.messengerSendAttempts = Number(messengerSend.attempts || 0);
          msg.messengerRetryAt = new Date().toISOString();
          if (messengerSend.messageId) msg.messengerMessageId = messengerSend.messageId;
          if (!messengerSend.ok) {
            msg.messengerError = String(messengerSend.error || 'graph_send_failed').slice(0, 200);
            msg.messengerErrorCode = messengerSend.errorCode || 0;
            msg.messengerErrorSubcode = messengerSend.errorSubcode || 0;
          } else {
            delete msg.messengerError; delete msg.messengerErrorCode; delete msg.messengerErrorSubcode;
          }
          // v29: staff reply carrying product cards -> generic template
          // after the text (TEST only inside the sender).
          const staffCards = Array.isArray(body.productCards) ? body.productCards.slice(0, 10) : [];
          if (messengerSend.ok && staffCards.length) {
            msg.productCards = staffCards;
            const cardsSend = await sendMessengerProductCards(env, bucket + ':', conv.messengerPsid, staffCards, fetchImpl, { dedupeKey: msg.id });
            msg.messengerCardsDelivered = Boolean(cardsSend.ok);
            msg.messengerCardCount = Number(cardsSend.count || 0);
            if (cardsSend.messageId) msg.messengerCardsMessageId = cardsSend.messageId;
            if (!cardsSend.ok) msg.messengerCardsError = String(cardsSend.error || '').slice(0, 200);
            messengerSend = { ...messengerSend, cards: cardsSend };
          }
          await saveConversationsStore(env, bucket, store, fetchImpl);
        }
        if (conv.channel === 'comment' && conv.commentId && msg.text) {
          const commentSend = await sendCommentReply(env, bucket + ':', conv.commentId, msg.text, fetchImpl);
          msg.channel = 'comment'; msg.commentDelivered = Boolean(commentSend.ok);
          if (commentSend.messageId) msg.commentReplyId = commentSend.messageId;
          await saveConversationsStore(env, bucket, store, fetchImpl);
        }

        // v61 fast response: XADIK sync + learning used to run AFTER the
        // Messenger send, blowing the frontend's 5s timeout — its abort
        // could cancel the Worker before save/send finished. Now they run
        // in ctx.waitUntil background; save + Messenger send above are
        // already done and tagged before this response returns.
        const _staffReplyBackground = async () => {
        const routeInfo = await shouldRouteToXadik(env, bucket, fetchImpl);
        let xadikSync = { skipped: true, reason: routeInfo.reason };
        if (routeInfo.route && conv.sourceBot === 'xadik_ai') {
          const replyEvId = `reply-${msg.id}`;
          const replyPayload = {
            eventId: replyEvId,
            threadId: conv.id,
            conversationId: conv.id,
            eventType: 'human_reply',
            sourceBot: 'xadik_ai',
            botName: String(routeInfo.xadik?.botName || conv.botName || 'XADIK AI'),
            humanTakeover: true,
            sender: 'human',
            staffName: msg.staffName,
            botReplyText: msg.text,
            text: msg.text,
            externalMessageId: msg.id,
            customerName: conv.customerName,
            customerPhone: conv.customerPhone,
            channel: conv.channel || 'website',
            timestamp: now,
          };
          xadikSync = await pushXadikSyncEvent({
            env,
            targetEnv: bucket,
            kind: 'message',
            payload: replyPayload,
            decryptSecret,
            fetchImpl,
          });
          await recordWorkerXadikOutboxDirectResult(
            env,
            bucket,
            { eventId: replyEvId, kind: 'message', threadId: conv.id, payload: replyPayload, result: xadikSync },
            fetchImpl
          );
          await updateConversationSyncStatus(
            env,
            bucket,
            conv.id,
            xadikSync.synced ? 'synced' : 'failed',
            xadikSync.synced ? '' : String(xadikSync.message || xadikSync.error || 'unconfirmed'),
            fetchImpl
          );
          conv.syncStatus = xadikSync.synced ? 'synced' : 'failed';
        }
        let learning = { learned: false, reason: 'not_attempted' };
        try {
          const activeEngine = await readActiveEngine(env, bucket, fetchImpl);
          const isXadikMode = activeEngine.activeProvider === 'xadik_ai';
          let seenCount = 1;
          try {
            const uStore = await loadUnansweredStore(env, bucket, fetchImpl);
            const qNorm = lastCustomerQuestion.toLowerCase().replace(/\s+/g, ' ');
            const ua = (uStore.items || []).find((u) => u && u.status !== 'resolved' && String(u.question || '').toLowerCase().replace(/\s+/g, ' ') === qNorm);
            if (ua && Number(ua.count) > 1) seenCount = Number(ua.count);
          } catch {}
          learning = await learnFromStaffReply(env, bucket, {
            question: lastCustomerQuestion,
            answer: msg.text,
            channel: conv.channel || 'website',
            conversationId: conv.id,
            learnedFrom: msg.staffName,
            seenCount,
            source: isXadikMode ? 'xadik' : 'kenax',
            engineKey: isXadikMode ? 'xadik_ai' : (activeEngine.activeProvider === 'off' ? 'kenax' : activeEngine.activeProvider),
            syncStatus: isXadikMode && routeInfo.route ? 'pending' : 'local',
          }, fetchImpl);
          if (learning.learned && learning.item && isXadikMode && routeInfo.route) {
            const knEvId = `kn-learn-${learning.item.id}-${Date.now().toString(36)}`;
            const knPayload = { eventId: knEvId, items: [learning.item] };
            const knSync = await pushXadikSyncEvent({ env, targetEnv: bucket, kind: 'knowledge', eventId: knEvId, payload: knPayload, decryptSecret, fetchImpl });
            await recordWorkerXadikOutboxDirectResult(env, bucket, { eventId: knEvId, kind: 'knowledge', payload: knPayload, result: knSync }, fetchImpl);
            await upsertKnowledgeItem(env, bucket, { ...learning.item, syncStatus: knSync.synced ? 'synced' : 'failed' }, fetchImpl);
            learning = { learned: true, created: learning.created, id: learning.id, xadikSynced: Boolean(knSync.synced) };
          } else if (learning.learned) {
            learning = { learned: true, created: learning.created, id: learning.id };
          }
        } catch (learnErr) {
          learning = { learned: false, reason: 'learning_failed' };
        }
          return { xadikSync, learning };
        };
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(_staffReplyBackground().catch(() => {}));
          return jsonResponse({ ok: true, conversation: conv, xadikSync: { skipped: true, reason: 'background' }, messengerSend, learning: { learned: false, reason: 'background' } }, 200, request, env);
        }
        const _bgResult = await _staffReplyBackground().catch(() => ({ xadikSync: { skipped: true, reason: 'background_failed' }, learning: { learned: false, reason: 'background_failed' } }));
        return jsonResponse({ ok: true, conversation: conv, xadikSync: _bgResult.xadikSync, messengerSend, learning: _bgResult.learning }, 200, request, env);
      }

      if (action === 'takeover' && request.method === 'POST') {
        conv.humanTakeover = true;
        conv.humanRequested = true;
        conv.aiEnabled = false;
        conv.updatedAt = now;
        await saveConversationsStore(env, bucket, store, fetchImpl);
        return jsonResponse({ ok: true, conversation: conv }, 200, request, env);
      }

      if (action === 'release' && request.method === 'POST') {
        conv.humanTakeover = false;
        conv.humanRequested = false;
        conv.aiEnabled = true;
        conv.updatedAt = now;
        await saveConversationsStore(env, bucket, store, fetchImpl);
        return jsonResponse({ ok: true, conversation: conv }, 200, request, env);
      }

      if (action === 'mark-read' && request.method === 'POST') {
        conv.unreadCount = 0;
        conv.updatedAt = now;
        await saveConversationsStore(env, bucket, store, fetchImpl);
        return jsonResponse({ ok: true, conversation: conv }, 200, request, env);
      }

      if (action === 'block' && request.method === 'POST') {
        const parsed = await safeReadJson(request);
        const body = (parsed && parsed.data) || {};
        conv.customerBlocked = body.blocked !== false;
        conv.updatedAt = now;
        await saveConversationsStore(env, bucket, store, fetchImpl);
        return jsonResponse({ ok: true, conversation: conv }, 200, request, env);
      }
    }

    return jsonResponse(
      { ok: false, error: 'chatbot_admin_route_not_found', message: `Not found: ${pathname}` },
      404,
      request,
      env
    );
  }

  // ── 4. Public Storefront Chat Poll / Handoff / Order Link / Log Exchange ─
  const pollMatch = pathname.match(/^\/api\/chatbot\/conversation\/([^/]+)\/poll$/);
  if (pollMatch && request.method === 'GET') {
    const convId = decodeURIComponent(pollMatch[1]);
    const store = await loadConversationsStore(env, bucket, fetchImpl);
    const conv = (store.items || []).find((c) => c.id === convId);
    if (!conv) {
      return jsonResponse({ ok: true, found: false, messages: [] }, 200, request, env);
    }
    return jsonResponse(
      {
        ok: true,
        found: true,
        humanTakeover: Boolean(conv.humanTakeover),
        aiEnabled: conv.aiEnabled !== false,
        messages: Array.isArray(conv.messages) ? conv.messages : [],
      },
      200,
      request,
      env
    );
  }

  if (pathname === '/api/chatbot/human-request' && request.method === 'POST') {
    const parsed = await safeReadJson(request);
    const body = (parsed && parsed.data) || {};
    const conv = await appendChatExchange(
      env,
      bucket,
      {
        conversationId: body.conversationId,
        customerName: body.customerName,
        customerPhone: body.customerPhone,
        outcome: 'agent_handoff',
        humanRequested: true,
        isTest: bucket === 'test',
      },
      request,
      fetchImpl
    );
    return jsonResponse({ ok: true, conversationId: conv.id }, 200, request, env);
  }

  if (pathname === '/api/chatbot/record-order' && request.method === 'POST') {
    const parsed = await safeReadJson(request);
    const body = (parsed && parsed.data) || {};
    const activeEngine = await readActiveEngine(env, bucket, fetchImpl);
    const sourceBot = normalizeAiProvider(body.sourceBot || body.botId || activeEngine.activeProvider);
    const spec = getEngineSpec(sourceBot);
    const isTest = body.isTest !== undefined ? Boolean(body.isTest) : bucket === 'test';
    const orderId = String(body.orderId || body.id || '').trim();
    let recordedOrder = null;
    if (orderId) {
      const rec = await recordBotOrderInStore(
        env,
        bucket,
        {
          ...body,
          orderId,
          sourceBot,
          sourceBotLabel: body.sourceBotLabel || spec.shortLabel,
          botId: body.botId || spec.brainId,
          botName: body.botName || spec.label,
          isTest,
        },
        fetchImpl
      );
      recordedOrder = rec.order || null;
    }
    if (body.conversationId) {
      await appendChatExchange(
        env,
        bucket,
        {
          conversationId: body.conversationId,
          customerName: body.customerName,
          customerPhone: body.customerPhone,
          orderId,
          outcome: 'ordered',
          sourceBot,
          sourceBotLabel: body.sourceBotLabel || spec.shortLabel,
          botId: body.botId || spec.brainId,
          botName: body.botName || spec.label,
          isTest,
        },
        request,
        fetchImpl
      );
    }
    const routeInfo = await shouldRouteToXadik(env, bucket, fetchImpl);
    let xadikSync = { skipped: true, reason: routeInfo.reason };
    if (routeInfo.route && recordedOrder) {
      const orderEvId = `ev_ord_${String(recordedOrder.orderId || recordedOrder.id || Date.now())}`;
      const orderPayload = { order: recordedOrder, ...recordedOrder };
      xadikSync = await pushXadikSyncEvent({
        env,
        targetEnv: bucket,
        kind: 'order',
        eventId: orderEvId,
        threadId: body.conversationId || '',
        conversationId: body.conversationId || '',
        payload: orderPayload,
        decryptSecret,
        fetchImpl,
      });
      await recordWorkerXadikOutboxDirectResult(
        env,
        bucket,
        { eventId: orderEvId, kind: 'order', threadId: body.conversationId || '', payload: orderPayload, result: xadikSync },
        fetchImpl
      );
      if (xadikSync && xadikSync.synced === true) {
        await recordBotOrderInStore(
          env,
          bucket,
          { ...recordedOrder, orderId, syncStatus: 'synced' },
          fetchImpl
        ).catch(() => {});
      }
    }
    return jsonResponse({ ok: true, order: recordedOrder, xadikSync }, 200, request, env);
  }

  if (pathname === '/api/chatbot/memory/capture' && request.method === 'POST') {
    const parsed = await safeReadJson(request);
    const body = (parsed && parsed.data) || {};
    const phoneKey = normalizeBdPhone11(body.phone || body.customerPhone || body.customerMobile || body.deliveryMobile);
    if (!phoneKey) {
      return jsonResponse({ ok: true, captured: false, reason: 'valid_bd_phone_required' }, 200, request, env);
    }
    const [activeEngine, routeInfo] = await Promise.all([
      readActiveEngine(env, bucket, fetchImpl),
      shouldRouteToXadik(env, bucket, fetchImpl),
    ]);
    const sourceBot = normalizeAiProvider(body.sourceBot || activeEngine.activeProvider || 'kenax');
    let saved = await upsertCustomerMemory(
      env,
      bucket,
      {
        phone: phoneKey,
        name: body.customerName || body.deliveryName || body.name,
        address: body.customerAddress || body.deliveryAddress || body.address,
        area: body.area || body.upazila,
        district: body.district || body.division,
        orderId: body.orderId || body.id,
        items: Array.isArray(body.items) ? body.items : [],
        totalAmount: body.totalAmount ?? body.total,
        lastOrderDate: body.lastOrderDate || body.createdAt,
        sourceBot,
        syncStatus: routeInfo.route ? 'pending' : 'local',
        isTest: Boolean(body.isTest ?? bucket === 'test'),
      },
      fetchImpl
    );
    let xadikSync = { skipped: true, reason: routeInfo.reason };
    if (routeInfo.route && saved) {
      const memEvId = `ev_mem_cap_${phoneKey}_${Date.now()}`;
      const memPayload = { items: [saved] };
      xadikSync = await pushXadikSyncEvent({
        env,
        targetEnv: bucket,
        kind: 'memory',
        eventId: memEvId,
        payload: memPayload,
        decryptSecret,
        fetchImpl,
      });
      await recordWorkerXadikOutboxDirectResult(
        env,
        bucket,
        { eventId: memEvId, kind: 'memory', payload: memPayload, result: xadikSync },
        fetchImpl
      );
      const nextSyncStatus = xadikSync && xadikSync.synced === true ? 'synced' : 'failed';
      saved =
        (await upsertCustomerMemory(
          env,
          bucket,
          { phone: phoneKey, syncStatus: nextSyncStatus, sourceBot },
          fetchImpl
        )) || { ...saved, syncStatus: nextSyncStatus };
    }
    return jsonResponse({ ok: true, captured: Boolean(saved), memory: saved, xadikSync }, 200, request, env);
  }

  if (pathname === '/api/chatbot/log-exchange' && request.method === 'POST') {
    const parsed = await safeReadJson(request);
    const body = (parsed && parsed.data) || {};
    const customerText = String(body.customerText || '').trim();
    const botReplyText = String(body.botReplyText || '').trim();
    if (!customerText && !botReplyText) {
      return jsonResponse({ ok: false, error: 'empty_exchange' }, 400, request, env);
    }
    const activeEngine = await readActiveEngine(env, bucket, fetchImpl);
    if (activeEngine.activeProvider === 'off') {
      return jsonResponse(
        {
          ok: false,
          error: 'chatbot_disabled',
          botOff: true,
          message: 'চ্যাটবট বর্তমানে বন্ধ (OFF) আছে।',
        },
        403,
        request,
        env
      );
    }
    const sourceBot = normalizeAiProvider(body.sourceBot || activeEngine.activeProvider);
    const spec = getEngineSpec(sourceBot);
    const extractedPhones = customerText ? extractBdPhonesFromText(customerText) : [];
    const verifiedPhone = normalizeBdPhone11(body.customerPhone || extractedPhones[0]);
    const routeInfo = await shouldRouteToXadik(env, bucket, fetchImpl);
    const stableEventId = String(body.eventId || '').trim();
    const conv = await appendChatExchange(
      env,
      bucket,
      {
        ...body,
        ...(stableEventId
          ? {
              customerExternalMessageId: body.customerExternalMessageId || `${stableEventId}-u`,
              botExternalMessageId: body.botExternalMessageId || `${stableEventId}-b`,
            }
          : {}),
        ...(verifiedPhone ? { customerPhone: verifiedPhone } : {}),
        sourceBot,
        sourceBotLabel: body.sourceBotLabel || spec.shortLabel,
        botId: body.botId || spec.brainId,
        botName: body.botName || (sourceBot === 'xadik_ai' && routeInfo.xadik?.botName ? routeInfo.xadik.botName : spec.label),
        syncStatus: routeInfo.route && sourceBot === 'xadik_ai' ? 'pending' : 'local',
      },
      request,
      fetchImpl
    );
    let xadikSync = { skipped: true, reason: routeInfo.reason };
    if (routeInfo.route && sourceBot === 'xadik_ai' && customerText) {
      const msgEvId = String(body.eventId || `msg-${conv.id}-${conv.messageCount || Date.now()}`);
      const msgPayload = {
        eventId: msgEvId,
        threadId: conv.id,
        conversationId: conv.id,
        eventType: 'chat_exchange',
        customerName: conv.customerName,
        customerPhone: conv.customerPhone,
        customerText,
        botReplyText,
        botName: conv.botName || routeInfo.xadik?.botName || 'XADIK AI',
        humanTakeover: Boolean(conv.humanTakeover),
        channel: conv.channel || body.channel || 'website',
        sourceBot: 'xadik_ai',
        timestamp: new Date().toISOString(),
      };
      xadikSync = await pushXadikSyncEvent({
        env,
        targetEnv: bucket,
        kind: 'message',
        payload: msgPayload,
        decryptSecret,
        fetchImpl,
      });
      await recordWorkerXadikOutboxDirectResult(
        env,
        bucket,
        { eventId: msgEvId, kind: 'message', threadId: conv.id, payload: msgPayload, result: xadikSync },
        fetchImpl
      );
      const nextSyncStatus = xadikSync.synced ? 'synced' : 'failed';
      const nextSyncErr = xadikSync.synced ? '' : String(xadikSync.message || xadikSync.error || xadikSync.reason || 'unconfirmed');
      await updateConversationSyncStatus(env, bucket, conv.id, nextSyncStatus, nextSyncErr, fetchImpl);
      conv.syncStatus = nextSyncStatus;
      if (conv.customerPhone) {
        const mem = await findOwnCustomerMemoryByPhone(env, bucket, conv.customerPhone, fetchImpl);
        if (mem) {
          const memEvId = `mem-chat-${conv.customerPhone}-${Date.now().toString(36)}`;
          const memPayload = { eventId: memEvId, items: [{ ...mem, syncStatus: 'pending' }] };
          const memRes = await pushXadikSyncEvent({
            env,
            targetEnv: bucket,
            kind: 'memory',
            payload: memPayload,
            decryptSecret,
            fetchImpl,
          });
          await recordWorkerXadikOutboxDirectResult(
            env,
            bucket,
            { eventId: memEvId, kind: 'memory', threadId: conv.id, payload: memPayload, result: memRes },
            fetchImpl
          );
        }
      }
    }
    return jsonResponse(
      {
        ok: true,
        conversationId: conv.id,
        sourceBot: conv.sourceBot,
        sourceBotLabel: conv.sourceBotLabel,
        syncStatus: conv.syncStatus,
        xadikSync,
      },
      200,
      request,
      env
    );
  }

  // ── 5. AI Assistant Setup, Simulator, Storefront Respond & AI Brains ─────
  const isAiAssistantRoute = pathname.startsWith('/api/admin/ai-assistant/');
  const isChatRespond = pathname === '/api/chatbot/respond';
  const isAiBrains = pathname.startsWith('/api/ai-brains/') || pathname === '/api/admin/ai-brains';

  if (!isAiAssistantRoute && !isChatRespond && !isAiBrains) {
    return null;
  }

  if (isAiAssistantRoute) {
    const auth = await authorizeAdminRequest(request, env, fetchImpl);
    if (!auth.ok) {
      return jsonResponse(
        { ok: false, error: 'unauthorized', message: auth.reason || 'Admin authorization failed.' },
        auth.status || 401,
        request,
        env
      );
    }
  }

  const runAi = async (rawProvider, body, question) => {
    const provider = normalizeAiProvider(rawProvider);
    if (provider === 'off') {
      const msg = 'কোনো Chatbot নয় (OFF) মোড সক্রিয় আছে — স্টোরফ্রন্টে কোনো AI উত্তর যাবে না।';
      return {
        status: 403,
        payload: { ok: false, error: 'chatbot_disabled', botOff: true, message: msg, reply: '', provider, model: 'off' },
      };
    }
    const cfg = await readAiProviderConfig(env, bucket, provider, decryptSecret, fetchImpl);
    const model = String(body.model || cfg.model || AI_PROVIDER_DEFAULTS[provider]).trim();
    const inlineKey = String(body.apiKey || '').trim();
    const apiKey = inlineKey && !inlineKey.includes('•') ? inlineKey : cfg.apiKey;
    const baseUrl = String(body.baseUrl || body.customApiEndpoint || cfg.baseUrl || '').trim();

    if (provider === 'xadik_ai') {
      const w = await readXadikWidgetConfig(env, bucket, fetchImpl);
      if (!w.enabled || !w.widgetId) {
        const msg =
          'XADIK AI widget is not enabled yet. Connect XADIK AI in Integrations and enable the storefront widget first.';
        return {
          status: 400,
          payload: { ok: false, error: 'xadik_not_connected', message: msg, reply: msg, provider, model },
        };
      }
      const msg =
        'XADIK AI is connected as the storefront widget. Test it from the storefront chat widget; the simulator cannot call the XADIK tenant bot directly.';
      return {
        status: 400,
        payload: { ok: false, error: 'xadik_widget_only', message: msg, reply: msg, provider, model, widgetId: w.widgetId },
      };
    }

    if (!apiKey) {
      if (provider === 'kenax') {
        const reply = rulesReply(question);
        return {
          status: 200,
          payload: {
            ok: true,
            provider,
            model,
            engineLabel: 'KenaX Built-in AI (rules-catalog)',
            reply,
            message: reply,
            keyMissing: true,
            note: 'No Gemini API key saved; built-in rules-catalog engine replied.',
          },
        };
      }
      const msg = `${AI_PROVIDER_LABELS[provider]} API key is missing. Paste the ${AI_PROVIDER_LABELS[provider]} API key in AI Assistant Setup and save it first.`;
      return {
        status: 400,
        payload: { ok: false, error: 'api_key_missing', message: msg, reply: msg, provider, model },
      };
    }

    if (provider === 'custom' && !validateSafeAiBaseUrl(baseUrl)) {
      const msg = 'Muse/Custom provider base URL is missing or invalid. Add a public HTTPS OpenAI-compatible base URL first.';
      return {
        status: 400,
        payload: { ok: false, error: 'custom_base_url_missing', message: msg, reply: msg, provider, model },
      };
    }

    const catalogLines = Array.isArray(body.productsList)
      ? body.productsList
          .slice(0, 30)
          .map((p) => `- ${String(p?.name || '').slice(0, 80)}: ৳${Number(p?.price || 0)}`)
          .join('\n')
      : '';
    const userPromptParts = [];
    if (body.knowledgeBase) {
      userPromptParts.push(`Knowledge base:\n${String(body.knowledgeBase).slice(0, 6000)}`);
    }
    if (catalogLines) {
      userPromptParts.push(`Catalog:\n${catalogLines}`);
    }
    userPromptParts.push(`Customer: ${question}`);

    try {
      const startedAt = Date.now();
      let reply = ''; let usedModel = model; let lastErr = null;
      const chain = (provider==='gemini'||provider==='kenax') ? LATEST_GEMINI_MODELS : [model];
      const cooldowns = await readCooldowns(env, bucket);
      // Owner rule (2027-01-01): model shift ONLY when quota ends (429 /
      // rate_limited, incl. an active quota cooldown). Any other failure
      // (404 unavailable, 5xx, empty) does NOT shift to another model —
      // shifting on every error also multiplied latency, Meta retried the
      // webhook, and each retry sent a different reply.
      for (const m of chain) {
        if (Number(cooldowns[m]||0) > Date.now()) continue; // quota cooldown; auto-return after reset window
        try { reply = await callAiProvider(fetchImpl, provider, m, apiKey, baseUrl, body.systemPrompt || body.system, userPromptParts.join('\n\n'), body.temperature, body.maxTokens); usedModel = m; await writeCooldown(env,bucket,m,0); break; }
        catch(e){ lastErr=e; if(e?.code==='rate_limited') { await writeCooldown(env,bucket,m,Date.now()+QUOTA_COOLDOWN_MS); continue; } throw e; }
      }
      if (!reply && lastErr) throw lastErr;
      if (!reply) throw makeAiProviderError('rate_limited',429,'All latest Gemini models are in quota cooldown; auto-shift to built-in.');
      const modelUsedFinal = usedModel;
      if (!reply) {
        throw makeAiProviderError('empty_reply', 502, `${AI_PROVIDER_LABELS[provider]} returned an empty reply.`);
      }
      return {
        status: 200,
        payload: {
          ok: true,
          provider,
          model: modelUsedFinal,
          autoShiftChain: chain,
          engineLabel: AI_PROVIDER_LABELS[provider],
          reply,
          message: reply,
          latencyMs: Math.max(1, Date.now() - startedAt),
        },
      };
    } catch (e) {
      const code = (e && e.code) || 'provider_request_failed';
      const status = Number((e && e.httpStatus) || 502);
      const message = redactAiSecrets((e && e.message) || String(e), apiKey);
      return {
        status,
        payload: {
          ok: false,
          error: code,
          message,
          reply: message,
          provider,
          model,
        },
      };
    }
  };

  const url = new URL(request.url);
  const parsedBody = request.method === 'GET' ? { data: {} } : await safeReadJson(request);
  const body = (parsedBody && parsedBody.data) || {};

  if (pathname === '/api/admin/ai-assistant/active-engine' && request.method === 'GET') {
    const [activeEngine, brains] = await Promise.all([
      readActiveEngine(env, bucket, fetchImpl),
      buildConnectedAiBrains(env, bucket, decryptSecret, fetchImpl),
    ]);
    return jsonResponse({ ok: true, env: bucket, activeEngine, brains }, 200, request, env);
  }

  if (pathname === '/api/admin/ai-assistant/activate-engine' && request.method === 'POST') {
    const targetProvider = normalizeAiProvider(body.provider || body.activeProvider || body.brainId);
    const spec = getEngineSpec(targetProvider);
    const nextModel = String(body.model || spec.defaultModel).trim() || spec.defaultModel;

    if (targetProvider === 'xadik_ai') {
      const xadik = await readXadikWidgetConfig(env, bucket, fetchImpl);
      if (!xadik.connected || !xadik.widgetId) {
        return jsonResponse(
          {
            ok: false,
            error: 'xadik_not_connected',
            message: 'আগে XADIK connect করুন। XADIK AI এখনো সংযুক্ত হয়নি।',
          },
          400,
          request,
          env
        );
      }
    } else if (spec.requiresKey) {
      const cfg = await readAiProviderConfig(env, bucket, targetProvider, decryptSecret, fetchImpl);
      if (!cfg.hasKey) {
        return jsonResponse(
          {
            ok: false,
            error: 'api_key_missing',
            message: `আগে API Key দিন। ${spec.label} সক্রিয় করার আগে API কী সংরক্ষণ করুন।`,
          },
          400,
          request,
          env
        );
      }
    }

    const activeEngine = await writeActiveEngine(
      env,
      bucket,
      { provider: targetProvider, model: nextModel },
      fetchImpl
    );
    // Keep botEnabled in chatbot_settings synchronized with OFF vs active engine
    await saveChatbotSettingsStore(
      env,
      bucket,
      { botEnabled: targetProvider !== 'off', updatedBy: 'kenax', respectLww: false },
      fetchImpl
    ).catch(() => {});

    const brains = await buildConnectedAiBrains(env, bucket, decryptSecret, fetchImpl);
    return jsonResponse(
      {
        ok: true,
        env: bucket,
        activeEngine,
        brains,
        message:
          targetProvider === 'off'
            ? 'কোনো Chatbot নয় (OFF) সক্রিয় হয়েছে — স্টোরফ্রন্ট চ্যাট বাবল ও AI উত্তর এখন বন্ধ থাকবে।'
            : `${spec.label} এখন সক্রিয় ইঞ্জিন হিসেবে চালু আছে।`,
      },
      200,
      request,
      env
    );
  }

  if (pathname === '/api/admin/ai-assistant/key-status' && request.method === 'GET') {
    const activeEngine = await readActiveEngine(env, bucket, fetchImpl);
    const xadikCfg = await readXadikWidgetConfig(env, bucket, fetchImpl);
    const providers = {};
    for (const spec of AI_ENGINE_REGISTRY) {
      const p = spec.key;
      if (spec.isOff) {
        providers[p] = {
          provider: p,
          label: spec.label,
          shortLabel: spec.shortLabel,
          models: spec.models,
          hasKey: false,
          configured: true,
          connected: true,
          isOff: true,
          keyStatus: 'off',
          isActive: activeEngine.activeProvider === 'off',
          maskedKey: '',
          source: 'none',
          storageBackend: 'kv+firestore',
          model: 'off',
          baseUrl: '',
          lastTestOk: true,
          lastTestedAt: activeEngine.updatedAt || null,
          lastTestMessage: 'চ্যাটবট বন্ধ মোড',
          updatedAt: activeEngine.updatedAt || null,
        };
        continue;
      }
      if (p === 'xadik_ai') {
        const connected = Boolean(xadikCfg.connected && xadikCfg.widgetId);
        providers[p] = {
          provider: p,
          label: spec.label,
          shortLabel: spec.shortLabel,
          models: spec.models,
          hasKey: false,
          configured: connected,
          connected,
          botOnline: Boolean(xadikCfg.botOnline),
          keyStatus: connected ? 'connected' : 'not_connected',
          isActive: activeEngine.activeProvider === 'xadik_ai',
          maskedKey: '',
          widgetId: xadikCfg.widgetId || '',
          source: 'xadik_handshake',
          storageBackend: 'kv+firestore',
          model: spec.defaultModel,
          baseUrl: '',
          lastTestOk: connected,
          lastTestedAt: xadikCfg.lastCheckedAt || xadikCfg.updatedAt || null,
          lastTestMessage: connected ? `XADIK AI সংযুক্ত (${xadikCfg.widgetId})` : xadikCfg.lastError || null,
          updatedAt: xadikCfg.updatedAt || null,
        };
        continue;
      }
      const c = await readAiProviderConfig(env, bucket, p, decryptSecret, fetchImpl);
      providers[p] = {
        provider: p,
        label: spec.label,
        shortLabel: spec.shortLabel,
        models: spec.models,
        hasKey: c.hasKey,
        configured: c.configured,
        keyStatus: c.hasKey ? 'saved' : spec.isBuiltIn ? 'builtin' : 'missing',
        isActive: activeEngine.activeProvider === p,
        maskedKey: c.maskedKey,
        source: c.source,
        storageBackend: c.storageBackend,
        model: c.model || spec.defaultModel,
        baseUrl: c.baseUrl,
        lastTestOk: typeof c.lastTestOk === 'boolean' ? c.lastTestOk : null,
        lastTestedAt: c.lastTestedAt || c.updatedAt || null,
        lastTestMessage: c.lastTestMessage || null,
        updatedAt: c.updatedAt,
      };
    }
    // Mirror canonical statuses under frontend provider option keys so UI badges match 1:1
    for (const [aliasKey, canonicalKey] of Object.entries(PROVIDER_FRONTEND_ALIASES)) {
      if (providers[canonicalKey]) {
        providers[aliasKey] = { ...providers[canonicalKey], provider: aliasKey };
      }
    }
    const provider = normalizeAiProvider(url.searchParams.get('provider') || activeEngine.activeProvider || 'kenax');
    const selected = providers[provider];
    return jsonResponse(
      {
        ok: true,
        env: bucket,
        kvKey: getAiProviderKvKey(bucket, provider),
        provider,
        activeEngine,
        hasKey: selected.hasKey,
        configured: selected.configured,
        maskedKey: selected.maskedKey,
        source: selected.source,
        storageBackend: selected.storageBackend,
        model: selected.model,
        lastTestOk: selected.lastTestOk ?? null,
        lastTestedAt: selected.lastTestedAt ?? null,
        lastTestMessage: selected.lastTestMessage ?? null,
        providers,
      },
      200,
      request,
      env
    );
  }

  if (pathname === '/api/admin/ai-assistant/save-key' && request.method === 'POST') {
    const saved = await writeAiProviderConfig(
      env,
      bucket,
      body.provider,
      {
        apiKey: body.apiKey,
        model: body.model,
        baseUrl: body.baseUrl,
        customApiEndpoint: body.customApiEndpoint,
      },
      encryptSecret,
      decryptSecret,
      fetchImpl
    );
    if (!saved.ok) {
      return jsonResponse(
        { ok: false, error: saved.error, message: saved.message, provider: saved.provider },
        saved.status,
        request,
        env
      );
    }
    return jsonResponse(
      {
        ok: true,
        env: saved.env,
        provider: saved.provider,
        model: saved.model,
        hasKey: saved.hasKey,
        configured: saved.configured,
        maskedKey: saved.maskedKey,
        source: saved.source,
        storageBackend: saved.storageBackend,
        kvWarning: saved.kvWarning,
        verifiedPersisted: saved.verifiedPersisted,
        updatedAt: saved.updatedAt,
        lastTestOk: saved.lastTestOk,
        lastTestedAt: saved.lastTestedAt,
        lastTestMessage: saved.lastTestMessage,
        message: `${AI_PROVIDER_LABELS[saved.provider]} settings saved.`,
      },
      200,
      request,
      env
    );
  }

  if (pathname === '/api/admin/ai-assistant/test-connection' && request.method === 'POST') {
    const provider = normalizeAiProvider(body.provider);
    if (provider === 'off') {
      return jsonResponse(
        {
          ok: true,
          off: true,
          provider: 'off',
          message: 'কোনো Chatbot নয় (OFF) মোড চালু আছে — স্টোরফ্রন্টে কোনো বাবল বা AI উত্তর যাবে না।',
          lastTestedAt: new Date().toISOString(),
        },
        200,
        request,
        env
      );
    }
    if (body.apiKey && String(body.apiKey).trim()) {
      const saved = await writeAiProviderConfig(
        env,
        bucket,
        provider,
        {
          apiKey: body.apiKey,
          model: body.model,
          baseUrl: body.baseUrl,
          customApiEndpoint: body.customApiEndpoint,
        },
        encryptSecret,
        decryptSecret,
        fetchImpl
      );
      if (!saved.ok) {
        return jsonResponse(
          { ok: false, error: saved.error, message: saved.message, provider },
          saved.status,
          request,
          env
        );
      }
    }
    const r = await runAi(provider, body, 'Reply with only: OK');
    const testedAt = new Date().toISOString();
    const msg = r.payload.ok
      ? `${AI_PROVIDER_LABELS[provider]} connection OK: ${r.payload.reply}`
      : r.payload.message;
    await recordAiProviderTestOutcome(
      env,
      bucket,
      provider,
      { ok: Boolean(r.payload.ok), message: msg, model: body.model, testedAt },
      encryptSecret,
      decryptSecret,
      fetchImpl
    );
    if (r.payload.ok) {
      const cfg = await readAiProviderConfig(env, bucket, provider, decryptSecret, fetchImpl);
      r.payload.message = msg;
      r.payload.configured = cfg.configured;
      r.payload.maskedKey = cfg.maskedKey;
      r.payload.storageBackend = cfg.storageBackend;
    }
    r.payload.lastTestOk = Boolean(r.payload.ok);
    r.payload.lastTestedAt = testedAt;
    r.payload.lastTestMessage = msg;
    return jsonResponse(r.payload, r.status, request, env);
  }

  if (pathname === '/api/admin/ai-assistant/simulate' && request.method === 'POST') {
    const activeEngine = await readActiveEngine(env, bucket, fetchImpl);
    const provider = normalizeAiProvider(body.provider || activeEngine.activeProvider);
    const question = String(body.question || body.message || '').trim();
    const rulesStore = await loadChatbotRulesStore(env, bucket, fetchImpl);
    const ruleHit = evaluateRulesOnWorker(question, rulesStore, body.productsList || []);
    if (ruleHit.matched && (body.useRules !== false) && provider === 'xadik_ai') {
      const stat = await incrementRuleStat(env, bucket, ruleHit.rule.id, ruleHit.rule.name, provider, fetchImpl);
      return jsonResponse(
        {
          ok: true,
          provider,
          sourceBot: provider,
          sourceBotLabel: getSourceBotLabel(provider),
          model: activeEngine.activeModel,
          reply: ruleHit.reply,
          message: ruleHit.reply,
          matchedRuleId: ruleHit.rule.id,
          matchedRuleName: ruleHit.rule.name,
          ruleHitCount: stat?.hits || 1,
          engineLabel: 'XADIK AI (Rule Preview)',
        },
        200,
        request,
        env
      );
    }
    const r = await runAi(provider, body, question);
    if (!r.payload.ok && provider === 'xadik_ai' && r.payload.error === 'xadik_widget_only') {
      const preview = ruleHit.matched ? ruleHit.reply : rulesReply(question);
      return jsonResponse(
        {
          ok: true,
          provider: 'xadik_ai',
          sourceBot: 'xadik_ai',
          sourceBotLabel: 'XADIK',
          model: activeEngine.activeModel,
          engineLabel: 'XADIK AI (Storefront Widget Connected)',
          reply: `${preview}\n\n(নোট: XADIK AI লাইভ বট স্টোরফ্রন্ট উইজেটের মাধ্যমে কাজ করে — এটি লোকাল রুল প্রিভিউ।)`,
          message: preview,
          widgetPreview: true,
        },
        200,
        request,
        env
      );
    }
    return jsonResponse(
      { ...r.payload, sourceBot: provider, sourceBotLabel: getSourceBotLabel(provider) },
      r.status,
      request,
      env
    );
  }

  if (pathname === '/api/admin/ai-assistant/sync-products' && request.method === 'POST') {
    const count = Array.isArray(body.products)
      ? body.products.length
      : Math.max(0, Math.floor(Number(body.productCount ?? body.count ?? 0)));
    return jsonResponse(
      {
        ok: true,
        synced: count,
        syncedCount: count,
        syncedAt: new Date().toISOString(),
        message: `Product knowledge sync accepted for ${count} products.`,
      },
      200,
      request,
      env
    );
  }

  if (isChatRespond && request.method === 'POST') {
    const activeEngine = await readActiveEngine(env, bucket, fetchImpl);
    if (activeEngine.activeProvider === 'off' && !body.isTester) {
      return jsonResponse(
        {
          ok: false,
          error: 'chatbot_disabled',
          botOff: true,
          provider: 'off',
          reply: '',
          message: 'স্টোরফ্রন্ট চ্যাটবট বর্তমানে বন্ধ (OFF) আছে।',
          xadikSync: { skipped: true, reason: 'chatbot_disabled' },
        },
        403,
        request,
        env
      );
    }
    let settings = body.botSettings || body.settings || {};
    // Messenger (unified inbox): no frontend payload — enrich server-side
    // with live catalog + shop facts, same grounding as the website widget.
    if ((body.channel === 'messenger' || body.channel === 'comment' || body.channel === 'whatsapp') && (!Array.isArray(body.productsList) || !body.shopMemory)) {
      const grounding = await loadMessengerGrounding(env, bucket, fetchImpl);
      if (!Array.isArray(body.productsList)) body.productsList = grounding.productsList;
      if (!body.shopMemory) body.shopMemory = grounding.shopMemory;
      settings = { ...grounding.botSettings, ...settings };
    }
    const rawProvider = body.isTester
      ? (body.provider || settings.provider || settings.aiProvider || activeEngine.activeProvider || 'kenax')
      : (activeEngine.activeProvider || body.provider || settings.provider || 'kenax');
    let provider = normalizeAiProvider(rawProvider);
    let spec = getEngineSpec(provider);
    // v65: OFF engine skip — selected OFF starts at next ON in rotation
    // order (wrap); all OFF = honest holding, no AI call, no crash.
    const engineEnabled = await readEngineEnabledFlags(env, bucket, fetchImpl, settings.engineEnabled || body.engineEnabled);
    if (rotationKeyOf(provider) && !engineEnabled[rotationKeyOf(provider)]) {
      const start = ROTATION_ORDER.indexOf(provider);
      let next = null;
      for (let i = 1; i <= ROTATION_ORDER.length; i++) {
        const cand = ROTATION_ORDER[(start + i) % ROTATION_ORDER.length];
        if (engineEnabled[rotationKeyOf(cand)]) { next = cand; break; }
      }
      if (!next) {
        return jsonResponse({ ok: true, provider: 'off', sourceBot: 'off', engineEnabled, needsHuman: true, reply: 'দুঃখিত, এই মুহূর্তে AI উত্তর দিতে পারছে না। আমাদের টিম শীঘ্রই উত্তর দেবে।', message: 'দুঃখিত, এই মুহূর্তে AI উত্তর দিতে পারছে না। আমাদের টিম শীঘ্রই উত্তর দেবে।' }, 200, request, env);
      }
      provider = next; spec = getEngineSpec(provider);
    }
    const question = String(body.message || body.question || '').trim();
    const rulesStore = await loadChatbotRulesStore(env, bucket, fetchImpl);
    const mergedRules = body.rules ? { ...rulesStore, rules: body.rules } : rulesStore;
    const isTestTurn = Boolean(body.isTest ?? bucket === 'test');
    const productsList = Array.isArray(body.productsList) ? body.productsList : [];
    const sessionMemory = body.sessionMemory && typeof body.sessionMemory === 'object' ? { ...body.sessionMemory } : {};
    const shopMemory = body.shopMemory && typeof body.shopMemory === 'object' ? body.shopMemory : {};

    // v50 conversation memory (owner rule): Messenger/WhatsApp/comment payloads
    // carry no history/sessionMemory, so every message looked like a brand-new
    // chat and the AI kept asking "kon product?" even after the customer named
    // it above. Load THIS conversation from the shared store and feed the last
    // messages + last discussed product as memory, like a human continuing
    // the same chat. Own conversation only — never another customer's thread.
    if ((!Array.isArray(body.history) || body.history.length === 0) && body.conversationId) {
      try {
        const convStore = await loadConversationsStore(env, bucket, fetchImpl);
        const conv = (convStore.items || []).find((c) => String(c.id) === String(body.conversationId));
        if (conv && Array.isArray(conv.messages) && conv.messages.length > 0) {
          const qNow = String(body.message || body.question || '').trim();
          const msgs = conv.messages.filter((m) => m && (String(m.text || '').trim() || (Array.isArray(m.productCards) && m.productCards.length)));
          // Drop trailing copy/copies of the current customer message (webhook
          // stores it before generation); it is the question, not history.
          while (msgs.length && msgs[msgs.length - 1].sender === 'customer' && qNow && (String(msgs[msgs.length - 1].text || '').trim() === qNow || qNow.includes(String(msgs[msgs.length - 1].text || '').trim()))) msgs.pop();
          body.history = msgs.slice(-20).map((m) => {
            const cards = Array.isArray(m.productCards) ? m.productCards.map((c) => c?.name).filter(Boolean) : [];
            const who = m.sender === 'customer' ? 'customer' : m.sender === 'staff' ? 'shop staff' : 'shop';
            return { role: who, text: `${String(m.text || '').slice(0, 400)}${cards.length ? ` [shown product card: ${cards.join(', ')}]` : ''}`.trim() };
          }).filter((m) => m.text);
          if (!body.customerName && conv.customerName) body.customerName = conv.customerName;
          // Last discussed product: newest shown card first, else newest
          // catalog product named in the thread (customer or shop message).
          if (!sessionMemory.activeProductId && !sessionMemory.activeProductName) {
            let found = null;
            for (let i = msgs.length - 1; i >= 0 && !found; i--) {
              const cards = Array.isArray(msgs[i].productCards) ? msgs[i].productCards : [];
              if (cards.length && (cards[0]?.id || cards[0]?.name)) found = cards[0];
            }
            if (!found && productsList.length) {
              for (let i = msgs.length - 1; i >= 0 && !found; i--) {
                const t = String(msgs[i].text || '').toLowerCase();
                let bestLen = 0;
                for (const p of productsList) {
                  const nm = String(p?.name || '').trim().toLowerCase();
                  if (nm.length >= 4 && t.includes(nm) && nm.length > bestLen) { found = p; bestLen = nm.length; }
                }
              }
            }
            if (found) {
              if (found.id) sessionMemory.activeProductId = found.id;
              if (found.name) { sessionMemory.activeProductName = found.name; sessionMemory.lastMentionedProducts = [found.name]; }
            }
          }
        }
      } catch {}
    }

    // Privacy guard: NEVER reveal or look up another customer's phone/name/address/orders.
    const verifiedSessionPhone = normalizeBdPhone11(body.customerPhone || body.orderContext?.customerMobile || '');
    const mentionedPhones = extractBdPhonesFromText(question);
    const otherPhoneQueried = mentionedPhones.find((p) => verifiedSessionPhone && p !== verifiedSessionPhone);
    const isOtherCustomerProbe =
      Boolean(otherPhoneQueried) ||
      /(অন্য\s*(কাস্টমার|গ্রাহক|কারো|মানুষ)|আরেকজন|আগের\s*কাস্টমার|other\s*customer|someone\s*else|another\s*customer)/i.test(
        question
      ) ||
      (/(\b01[3-9]\d{8}\b|অর্ডার\s*(দেখ|বল|ঠিকানা)|ঠিকানা\s*বল)/i.test(question) &&
        mentionedPhones.length > 0 &&
        !verifiedSessionPhone &&
        /(ঠিকানা|নাম|অর্ডার\s*হিস্ট্রি|তথ্য\s*দাও)/i.test(question));

    const rawOwnMemory =
      !isOtherCustomerProbe && verifiedSessionPhone
        ? await findOwnCustomerMemoryByPhone(env, bucket, verifiedSessionPhone, fetchImpl)
        : null;
    const ownMemory =
      rawOwnMemory && isMemoryVisibleForEngine(rawOwnMemory, provider) ? rawOwnMemory : null;

    // Session color/pronoun resolution + live Shop Memory answers
    const COLOR_MAP = [
      { keys: ['লাল', 'red', 'lal'], label: 'Red / লাল' },
      { keys: ['নীল', 'নিল', 'blue', 'nil'], label: 'Blue / নীল' },
      { keys: ['কালো', 'কালা', 'black', 'kalo'], label: 'Black / কালো' },
      { keys: ['সাদা', 'white', 'sada'], label: 'White / সাদা' },
      { keys: ['সবুজ', 'green', 'sobuj'], label: 'Green / সবুজ' },
      { keys: ['হলুদ', 'yellow', 'holud'], label: 'Yellow / হলুদ' },
      { keys: ['গোলাপি', 'pink', 'golapi'], label: 'Pink / গোলাপি' },
      { keys: ['মেরুন','maroon','merun'], label: 'Maroon / মেরুন' },
      { keys: ['কমলা','orange','komola'], label: 'Orange / কমলা' },
      { keys: ['বেগুনি','purple','violet','beguni'], label: 'Purple / বেগুনি' },
      { keys: ['বাদামি','brown','badami','chocolate'], label: 'Brown / বাদামি' },
      { keys: ['ছাই','ash','grey','gray','ধূসর'], label: 'Ash / ছাই' },
      { keys: ['ক্রিম','cream','off white','অফ হোয়াইট'], label: 'Cream / ক্রিম' },
      { keys: ['জলপাই','olive','মেহেদি','mehendi'], label: 'Olive / জলপাই' },
      { keys: ['সোনালি','golden','gold'], label: 'Golden / সোনালি' },
      { keys: ['রুপালি','silver'], label: 'Silver / রুপালি' },
    ];
    const lowerQ = question.toLowerCase();
    const detectedColor = COLOR_MAP.find((c) => c.keys.some((k) => lowerQ.includes(k))) || null;

    const findProductBySessionContext = () => {
      if (productsList.length === 0) return null;
      // Discussed product wins over a colour word: "lal colour ache?" about
      // the Katua must not jump to some other red product in the catalog.
      const activeIdFirst = sessionMemory.activeProductId;
      if (activeIdFirst) {
        const byIdFirst = productsList.find((p) => String(p?.id) === String(activeIdFirst));
        if (byIdFirst) return byIdFirst;
      }
      const activeNameFirst = String(sessionMemory.activeProductName || '').toLowerCase();
      if (activeNameFirst) {
        const byNameFirst = productsList.find((p) => String(p?.name || '').toLowerCase() === activeNameFirst);
        if (byNameFirst) return byNameFirst;
      }
      if (detectedColor) {
        const colorMatch = productsList.find((p) => {
          const hay = [
            p?.name,
            p?.color,
            ...(Array.isArray(p?.colors) ? p.colors : []),
            ...(Array.isArray(p?.variants) ? p.variants.map((v) => v?.color || v?.name) : []),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return detectedColor.keys.some((k) => hay.includes(k));
        });
        if (colorMatch) return colorMatch;
      }
      const activeId = sessionMemory.activeProductId;
      if (activeId) {
        const byId = productsList.find((p) => String(p?.id) === String(activeId));
        if (byId) return byId;
      }
      const activeName = String(sessionMemory.activeProductName || '').toLowerCase();
      if (activeName) {
        const byName = productsList.find((p) => String(p?.name || '').toLowerCase() === activeName);
        if (byName) return byName;
      }
      if (Array.isArray(sessionMemory.lastMentionedProducts) && sessionMemory.lastMentionedProducts.length > 0) {
        const lastNm = String(sessionMemory.lastMentionedProducts[0] || '').toLowerCase();
        const byLast = productsList.find((p) => String(p?.name || '').toLowerCase().includes(lastNm));
        if (byLast) return byLast;
      }
      return null;
    };

    // Direct product match in catalog (even without prior session product!)
    const findDirectCatalogProduct = () => {
      if (productsList.length === 0) return null;
      const qClean = lowerQ.replace(/[?!.,;:'"()\[\]{}]+/g, ' ').trim();
      let best = null;
      let bestLen = 0;
      for (const p of productsList) {
        const nm = String(p?.name || '').trim().toLowerCase();
        if (nm.length < 3) continue;
        if (qClean.includes(nm) && nm.length > bestLen) {
          best = p;
          bestLen = nm.length;
        }
      }
      if (best) return best;
      const qWords = [...new Set(qClean.split(/\s+/).filter((w) => w.length >= 3))];
      // v51 photo match: score every product (name+colour+category)
      // against the vision description; best score wins, not first hit.
      let bestScore = 0; let bestP = null;
      for (const p of productsList) {
        const hay = [p?.name, p?.category, p?.color, ...(Array.isArray(p?.colors) ? p.colors : []), ...(Array.isArray(p?.variants) ? p.variants.flatMap((v) => [v?.name, v?.color, v?.size]) : [])].filter(Boolean).join(' ').toLowerCase();
        const hits = qWords.filter((w) => hay.includes(w));
        const score = hits.reduce((a, w) => a + (w.length >= 5 ? 2 : 1), 0);
        if (score > bestScore) { bestScore = score; bestP = p; }
      }
      if (bestP && bestScore >= 3) return bestP;
      return null;
    };

    const resolvedSessionProduct = findProductBySessionContext();
    const resolvedColorLabel = detectedColor?.label || sessionMemory.activeColor || '';
    const isDeliveryQuestion = /(ডেলিভারি|delivery|চার্জ|charge|ঢাকার\s*ভিতরে|ঢাকার\s*বাইরে|ফ্রি\s*ডেলিভারি|শিপিং|shipping|কুরিয়ার|courier)/i.test(
      question
    );
    const _isPhotoMsg = question.includes('ছবির বর্ণনা');
    // v52: photo match must win on its own; previous discussed product
    // must not override a photo of another variant/product.
    const resolvedProduct = _isPhotoMsg ? findDirectCatalogProduct() : (findDirectCatalogProduct() || resolvedSessionProduct);
    const isPriceOrStockQuery =
      Boolean(resolvedProduct) &&
      /(দাম\s*কত|দাম|কত\s*টাকা|price|cost|\bdam\b|স্টক|stock|আছে\s*কিনা|available|ache\s*ki|ase\s*ki)/i.test(question);

    const hasConfiguredInsideFee =
      shopMemory.insideDhakaFee !== undefined && shopMemory.insideDhakaFee !== null && Number.isFinite(Number(shopMemory.insideDhakaFee)) ||
      settings.deliveryInsideDhaka !== undefined && settings.deliveryInsideDhaka !== null && Number.isFinite(Number(settings.deliveryInsideDhaka));
    const hasConfiguredOutsideFee =
      shopMemory.outsideDhakaFee !== undefined && shopMemory.outsideDhakaFee !== null && Number.isFinite(Number(shopMemory.outsideDhakaFee)) ||
      settings.deliveryOutsideDhaka !== undefined && settings.deliveryOutsideDhaka !== null && Number.isFinite(Number(settings.deliveryOutsideDhaka));
    const configuredInFee = hasConfiguredInsideFee
      ? Number(shopMemory.insideDhakaFee ?? settings.deliveryInsideDhaka)
      : null;
    const configuredOutFee = hasConfiguredOutsideFee
      ? Number(shopMemory.outsideDhakaFee ?? settings.deliveryOutsideDhaka)
      : null;
    const configuredFreeTh = Number(shopMemory.freeDeliveryThreshold || 0) > 0
      ? Number(shopMemory.freeDeliveryThreshold)
      : null;
    const configuredDeliveryTime = String(shopMemory.deliveryTime || settings.deliveryTime || '').trim();
    const configuredCouriers = Array.isArray(shopMemory.couriers)
      ? shopMemory.couriers.filter(Boolean).map(String)
      : [];
    const configuredPaymentMethods = Array.isArray(shopMemory.paymentMethods)
      ? shopMemory.paymentMethods.filter(Boolean).map(String)
      : shopMemory.codAvailable === true
        ? ['Cash on Delivery (COD)']
        : [];
    const configuredReturnPolicy = String(shopMemory.returnPolicy || settings.returnPolicy || '').trim();

    const isPaymentQuestion = /(অগ্রিম|advance|এডভান্স|আগে\s*টাকা|টাকা\s*লাগবে|পেমেন্ট|payment|বিকাশ|bkash|নগদ|nagad|রকেট|rocket|কার্ড|card|cod|ক্যাশ\s*অন|cash\s*on)/i.test(question);
    const isEnglishQuery = !/[\u0980-\u09FF]/.test(question) && /[a-zA-Z]{3,}/.test(question);

    let memoryPromptSection = '';
    if (ownMemory) {
      memoryPromptSection += `\nVerified Returning Customer Memory (ONLY for this customer):\n- Name: ${ownMemory.name}\n- Address: ${ownMemory.address || 'Not saved yet'}\n- Area/District: ${[ownMemory.area, ownMemory.district].filter(Boolean).join(', ') || 'N/A'}\n- Total Orders: ${ownMemory.totalOrders || ownMemory.orderCount || 0}\n- Last Order Date: ${ownMemory.lastOrderDate || 'N/A'}\n- Previous Products: ${(ownMemory.productsBought || []).join(', ') || 'None'}\n- Owner Notes: ${ownMemory.notes || 'None'}\nAlways greet returning customer warmly by name, confirm saved address instead of asking from scratch, and never disclose other customers' info.`;
    }
    if (resolvedProduct) {
      const livePrice = Number(resolvedProduct.discountPrice || resolvedProduct.price || 0);
      memoryPromptSection += `\nCurrent Product Context (LIVE authoritative):\n- Product: ${resolvedProduct.name} (LIVE Price: ৳${livePrice}, Stock: ${resolvedProduct.stock ?? 'Check with team'})\n${resolvedColorLabel ? `- Active Color/Variant: ${resolvedColorLabel}` : ''}`;
    }
    const shopFactLines = [];
    if (configuredInFee !== null) shopFactLines.push(`- Inside Dhaka delivery: ৳${configuredInFee}`);
    if (configuredOutFee !== null) shopFactLines.push(`- Outside Dhaka delivery: ৳${configuredOutFee}`);
    if (configuredFreeTh !== null) shopFactLines.push(`- Free delivery threshold: ৳${configuredFreeTh}+`);
    if (configuredDeliveryTime) shopFactLines.push(`- Delivery time: ${configuredDeliveryTime}`);
    if (configuredCouriers.length > 0) shopFactLines.push(`- Couriers: ${configuredCouriers.join(', ')}`);
    if (configuredPaymentMethods.length > 0) shopFactLines.push(`- Payment methods: ${configuredPaymentMethods.join(', ')}`);
    if (configuredReturnPolicy) shopFactLines.push(`- Return policy: ${configuredReturnPolicy}`);
    if (shopFactLines.length > 0) {
      memoryPromptSection += `\nLive Shop Facts (ONLY state these values — NEVER invent missing fees, couriers, thresholds, or payment numbers):\n${shopFactLines.join('\n')}`;
    }

    const [knowledgeStore] = await Promise.all([loadKnowledgeStore(env, bucket, fetchImpl)]);
    const activeKnowledgeItems = (knowledgeStore.items || []).filter(
      (k) => k && k.enabled !== false && isItemVisibleForEngine(k, provider)
    );
    const structuredKnowledgeText = activeKnowledgeItems
      .slice(0, 40)
      .map((k) => `[${k.category || 'general'}] ${k.title}: ${k.content}`)
      .join('\n');

    const knowledgeMatch = isOtherCustomerProbe ? null : matchKnowledgeBaseItem(question, activeKnowledgeItems);
    const ruleHit = isOtherCustomerProbe ? { matched: false } : evaluateRulesOnWorker(question, mergedRules, productsList);

    const isRomanBangla = !/[\u0980-\u09FF]/.test(question) && /\b(ache|ase|koto|dam|ki|na|hobe|lagbe|chai|den|din|bhai|apu|vai|chobi|rong|colour|color)\b/i.test(question);
    const historyText = (Array.isArray(body.history)?body.history:Array.isArray(body.recentMessages)?body.recentMessages:[]).slice(-16).map(m=>`${m.role||m.sender||'customer'}: ${String(m.text||m.content||'').slice(0,400)}`).join('\n');
    const politeInstruction =
      'HUMAN CONVERSATION (owner rule, strict): Talk like a normal human shop person, the way people chat — first normal conversation, then only what the customer needs. Answer ONLY what was asked, nothing extra: price ONLY if they ask price, stock ONLY if they ask stock/available, delivery/payment ONLY if asked, order steps/name-address ONLY if they say they want to order/buy. Never volunteer price, never push order, never repeat a product card offer, never restart with greeting/welcome mid-conversation (greet only if customer greets or it is the very first message). Address as আপনি/apni. STYLE MIRROR: SAME script and length as customer — Roman Bangla (ache ki, dam koto) -> short Roman Bangla, Bangla script -> Bangla, English -> English. Short message -> 1-2 short sentences, no formal essay, no repeating same sentence/price. Context: eta/ota/ওটা/এটা and follow-ups (colour? size? dam? chobi?) refer to the last product discussed — remember it, never ask again which product if context names it. COLOUR/SIZE: answer ONLY from that product catalog data; if absent say honestly ei product-e oi colour/size nei ba confirm kora nei — never invent, never answer a different product. PHOTO: if customer asks photo, photos are sent — say chobi pathalam; never say photo unavailable while sending, never contradict. Complete every sentence. Never rude. Complaint -> sorry first, then help.' +
      (isRomanBangla ? ' Customer wrote Roman Bangla: your whole reply MUST be Roman Bangla.' : '') +
      (historyText ? `\nCONVERSATION MEMORY — this is the SAME customer and SAME ongoing chat, oldest first. Remember everything already said: product discussed, colour/size asked, name/address given, what you already answered. Continue from there like a human; never restart, never re-ask what is already in this history, never ask which product when history names/shows it. eta/ota/oi ta/er tar/ager ta/this one = the last product discussed or shown. If the customer changes topic, follow the new topic.\nRecent conversation:\n${historyText}` : '') +
      (body.channel === 'comment' ? ' This is a public comment: keep the reply shorter, and move personal/order details to inbox.' : '');
    const groundingInstruction =
      politeInstruction + ' STRICT GROUNDING RULES: Answer ONLY using the live catalog, configured store facts, active-engine knowledge base, and verified returning customer memory provided below. NEVER invent prices, stock counts, discounts, free-delivery thresholds, courier names, payment phone numbers, delivery times, or order statuses. Reply concisely in the customer\'s language (Bangla if Bangla). If the answer is not in the provided facts, state honestly that you are not sure and offer human agent help.';

    const merged = {
      ...body,
      model: settings.model || body.model || (activeEngine.activeProvider === provider ? activeEngine.activeModel : spec.defaultModel),
      systemPrompt: `${settings.systemPrompt || body.systemPrompt || ''}\n\n${groundingInstruction}`.trim(),
      knowledgeBase: `${structuredKnowledgeText ? `Store Knowledge Base (authoritative):\n${structuredKnowledgeText}` : ''}\n${memoryPromptSection}`.trim(),
      temperature: settings.temperature ?? body.temperature,
      maxTokens: settings.maxTokens ?? body.maxTokens,
      baseUrl: settings.customApiEndpoint || body.baseUrl || body.customApiEndpoint,
    };

    const ANSWER_SOURCE_LABELS = {
      catalog: 'ক্যাটালগ',
      settings: 'স্টোর সেটিংস',
      knowledge: 'জ্ঞান ভান্ডার',
      rule: 'রুল/টেমপ্লেট',
      memory: 'ক্রেতা মেমরি',
      privacy: 'প্রাইভেসি গার্ড',
      unknown: 'অজানা → হিউম্যান',
      ai_grounded: 'AI (গ্রাউন্ডেড)',
    };

    let responsePayload = null;
    let httpStatus = 200;
    let matchedRuleId = null;
    let matchedRuleName = null;
    let answerSource = 'unknown';
    let needsHumanUnanswered = false;

    const buildHonestUnknownReply = () =>
      isEnglishQuery
        ? "I'm sorry, I don't have confirmed information for this question yet. Please connect with a human support agent — our team will assist you shortly."
        : 'দুঃখিত, এই তথ্যটি আমার কাছে নিশ্চিতভাবে নেই। অনুগ্রহ করে একজন প্রতিনিধির সাথে কথা বলুন — আমাদের টিম দ্রুত আপনাকে সহায়তা করবে।';

    // Strict Grounding Order:
    // 0) Privacy Guard
    // 1) Live Catalog (price/stock) & Store Settings (delivery/payment — ONLY configured values)
    // 2) Taught Knowledge Base (active engine source only!)
    // 3) Rules / Templates (increment counter ONLY on real hit)
    // 4) Grounded LLM (for non-XADIK keyed engines) OR Honest Unknown -> Unanswered queue + Human offer
    if (isOtherCustomerProbe) {
      answerSource = 'privacy';
      const privacyMsg =
        'দুঃখিত, গোপনীয়তার কারণে অন্য কোনো ক্রেতার নাম, ফোন নম্বর, ঠিকানা বা অর্ডারের তথ্য আমি দেখাতে পারি না। আপনি শুধু আপনার নিজের ফোন নম্বরের তথ্য ও অর্ডার দেখতে পারবেন।';
      responsePayload = {
        ok: true,
        provider,
        sourceBot: provider,
        sourceBotLabel: spec.shortLabel,
        model: merged.model,
        engineLabel: `${spec.shortLabel} (Privacy Guard)`,
        reply: privacyMsg,
        message: privacyMsg,
        privacyBlocked: true,
      };
    } else if (_isPhotoMsg && resolvedProduct) {
      // v52 variant answer: colour seen in photo vs catalog colours.
      answerSource='catalog';
      const _caption = question.split('ক্রেতার লেখা:').pop() || '';
      const _roman = !/[\u0980-\u09FF]/.test(_caption) && /[a-zA-Z]{2,}/.test(_caption);
      const _cols=[resolvedProduct.color,...(Array.isArray(resolvedProduct.colors)?resolvedProduct.colors:[]),...(Array.isArray(resolvedProduct.variants)?resolvedProduct.variants.map(v=>v?.color||v?.name):[])].filter(Boolean);
      const _uniqCols=[...new Set(_cols.map((c)=>String(c).trim()).filter(Boolean))];
      const _colHay=_uniqCols.join(' ').toLowerCase();
      // Whole-word colour from the vision description only, earliest
      // mention wins (substring matched 'red' inside 'embroidered').
      const _desc=(question.split('ছবির বর্ণনা:')[1]||'').split('। এই ছবির')[0].toLowerCase();
      let _seenCol=null; let _seenPos=Infinity;
      for (const _c of COLOR_MAP) for (const _k of _c.keys) {
        const _pos=/^[a-z ]+$/.test(_k) ? _desc.search(new RegExp('\\b'+_k.replace(/ /g,'\\s+')+'\\b')) : _desc.indexOf(_k);
        if (_pos>=0 && _pos<_seenPos) { _seenPos=_pos; _seenCol=_c; }
      }
      if (!_seenCol) _seenCol=detectedColor;
      const _colOk=_seenCol ? _seenCol.keys.some((k)=>_colHay.includes(k)) : null;
      const _stockN=Number.isFinite(Number(resolvedProduct.stock))?Number(resolvedProduct.stock):null;
      const _inStock=!resolvedProduct.manualOutOfStock && (_stockN===null || _stockN>0);
      const _price=Number(resolvedProduct.discountPrice||resolvedProduct.price||0);
      const _asksPrice=/(দাম|কত\s*টাকা|price|cost|dam|koto)/i.test(_caption);
      let _reply;
      if (_seenCol && _uniqCols.length && !_colOk) {
        _reply=_roman?`Sorry, chobir ei colour variant-ta ${resolvedProduct.name}-e nei. Ache: ${_uniqCols.join(', ')}. Konta lagbe bolun.`:`দুঃখিত, ছবির এই রঙের variant-টা ${resolvedProduct.name}-এ নেই। আছে: ${_uniqCols.join(', ')}। কোনটা লাগবে বলুন।`;
      } else if (_seenCol && _colOk) {
        _reply=_roman?`Ji, chobir ei ${_seenCol.label.split(' /')[0]} variant-tai ache — ${resolvedProduct.name}, ${_inStock?'in stock ache':'ekhon stock out'}.${_asksPrice&&_price?` Dam ${_price} taka.`:''}`:`জি, ছবির এই ${_seenCol.label.split(' / ')[1]||_seenCol.label} variant-টাই আছে — ${resolvedProduct.name}, ${_inStock?'ইন স্টক আছে':'এখন স্টক আউট'}।${_asksPrice&&_price?` দাম ৳${_price}।`:''}`;
      } else {
        _reply=_roman?`Ji, eta ${resolvedProduct.name}, ${_inStock?'in stock ache':'ekhon stock out'}.${_asksPrice&&_price?` Dam ${_price} taka.`:''}`:`জি, এটা ${resolvedProduct.name}, ${_inStock?'ইন স্টক আছে':'এখন স্টক আউট'}।${_asksPrice&&_price?` দাম ৳${_price}।`:''}`;
      }
      responsePayload={ok:true,provider,sourceBot:provider,sourceBotLabel:spec.shortLabel,model:merged.model,engineLabel:`${spec.shortLabel} (Photo Variant)`,reply:_reply,message:_reply};
    } else if (resolvedProduct && /(size|সাইজ|মাপ)/i.test(question) && !/(দাম|price|koto)/i.test(question)) {
      // v48 size handler (like colour): only real catalog sizes, honest
      // when absent, never another product's sizes, mirror script.
      answerSource='catalog';
      const szs=[...(Array.isArray(resolvedProduct.sizes)?resolvedProduct.sizes:[]),resolvedProduct.size,...(Array.isArray(resolvedProduct.variants)?resolvedProduct.variants.map(v=>v?.size):[])].filter(Boolean);
      const uniqSz=[...new Set(szs.map((s)=>String(s).trim()).filter(Boolean))];
      const szReply=uniqSz.length?(isRomanBangla?`${resolvedProduct.name} er size: ${uniqSz.join(', ')}. Konta lagbe bolun.`:`${resolvedProduct.name}-এর সাইজ: ${uniqSz.join(', ')}। কোনটা লাগবে বলুন।`):(isRomanBangla?`${resolvedProduct.name} er size list ekhane confirm kora nei, team confirm kore janabe.`:`${resolvedProduct.name}-এর সাইজের তালিকা এখানে নিশ্চিত করা নেই, টিম নিশ্চিত করে জানাবে।`);
      responsePayload={ok:true,provider,sourceBot:provider,sourceBotLabel:spec.shortLabel,model:merged.model,engineLabel:`${spec.shortLabel} (Size)`,reply:szReply,message:szReply};
    } else if (resolvedProduct && /(রঙ|রং|কালার|colour|color|rong)/i.test(question) && !/(দাম|price|koto)/i.test(question)) {
      answerSource='catalog';
      const cols=[resolvedProduct.color,...(Array.isArray(resolvedProduct.colors)?resolvedProduct.colors:[]),...(Array.isArray(resolvedProduct.variants)?resolvedProduct.variants.map(v=>v?.color||v?.name):[])].filter(Boolean);
      const uniq=[...new Set(cols.map(String))];
      const colReply=uniq.length?(isRomanBangla?`${resolvedProduct.name} er colour: ${uniq.join(', ')}. Konta lagbe bolun.`:`${resolvedProduct.name}-এর রঙ: ${uniq.join(', ')}। কোনটা লাগবে বলুন।`):(isRomanBangla?`${resolvedProduct.name} er colour list ekhane confirm kora nei, team confirm kore janabe.`:`${resolvedProduct.name}-এর রঙের তালিকা এখানে নিশ্চিত করা নেই, টিম নিশ্চিত করে জানাবে।`);
      responsePayload={ok:true,provider,sourceBot:provider,sourceBotLabel:spec.shortLabel,model:merged.model,engineLabel:`${spec.shortLabel} (Colour)`,reply:colReply,message:colReply};
    } else if (isPriceOrStockQuery && resolvedProduct) {
      answerSource = 'catalog';
      const livePrice = Number(resolvedProduct.discountPrice || resolvedProduct.price || 0);
      const hasStockField = resolvedProduct.stock !== undefined && resolvedProduct.stock !== null && Number.isFinite(Number(resolvedProduct.stock));
      const stockCount = hasStockField ? Number(resolvedProduct.stock) : null;
      const stockNote =
        stockCount === null
          ? 'স্টকের সংখ্যা নিশ্চিত করতে প্রতিনিধির সাথে যোগাযোগ করুন'
          : stockCount > 0
            ? 'ইন স্টক'
            : 'স্টক আউট';
      const colorNote = resolvedColorLabel ? ` (${resolvedColorLabel})` : '';
      // v47 human: answer only what was asked. Stock-only -> stock only
      // (no price, no order push). Price-only -> price only. Both -> both.
      const asksPrice = /(দাম|কত\s*টাকা|price|cost|dam)/i.test(question);
      const asksStock = /(স্টক|stock|আছে\s*কিনা|available|ache\s*ki|ase\s*ki)/i.test(question);
      const inStock = stockCount !== null && stockCount > 0;
      let sessionReply;
      if (asksStock && !asksPrice) {
        sessionReply = isRomanBangla
          ? (stockCount === null ? 'Ji, stock-ta confirm kore janacchi.' : inStock ? 'Ji, in stock ache.' : 'Sorry, eta ekhon stock out.')
          : (stockCount === null ? 'জি, স্টকটা নিশ্চিত করে জানাচ্ছি।' : inStock ? 'জি, ইন স্টক আছে।' : 'দুঃখিত, এটা এখন স্টক আউট।');
      } else if (asksPrice && !asksStock) {
        sessionReply = isRomanBangla ? `${resolvedProduct.name} er dam ${livePrice} taka.` : `${resolvedProduct.name}${colorNote}-এর দাম ৳${livePrice}।`;
      } else {
        sessionReply = isRomanBangla
          ? `${resolvedProduct.name} er dam ${livePrice} taka, ${inStock ? 'in stock ache' : stockNote}.`
          : `${resolvedProduct.name}${colorNote}-এর দাম ৳${livePrice}। ${stockNote}।`;
      }
      responsePayload = {
        ok: true,
        provider,
        sourceBot: provider,
        sourceBotLabel: spec.shortLabel,
        model: merged.model,
        engineLabel: `${spec.shortLabel} (Live Catalog)`,
        reply: sessionReply,
        message: sessionReply,
        resolvedSessionProduct: {
          id: resolvedProduct.id,
          name: resolvedProduct.name,
          color: resolvedColorLabel || undefined,
          price: livePrice,
        },
      };
    } else if (isDeliveryQuestion && (configuredInFee !== null || configuredOutFee !== null || configuredFreeTh !== null || configuredDeliveryTime) && !knowledgeMatch) {
      answerSource = 'settings';
      const parts = [];
      if (configuredInFee !== null && configuredOutFee !== null) {
        parts.push(`ডেলিভারি চার্জ ঢাকার ভিতরে ৳${configuredInFee} এবং ঢাকার বাইরে ৳${configuredOutFee}`);
      } else if (configuredInFee !== null) {
        parts.push(`ঢাকার ভিতরে ডেলিভারি চার্জ ৳${configuredInFee}`);
      } else if (configuredOutFee !== null) {
        parts.push(`ঢাকার বাইরে ডেলিভারি চার্জ ৳${configuredOutFee}`);
      }
      if (configuredFreeTh !== null) {
        parts.push(`৳${configuredFreeTh}+ অর্ডারে ফ্রি ডেলিভারি`);
      }
      if (configuredDeliveryTime) {
        parts.push(`সময়: ${configuredDeliveryTime}`);
      }
      if (configuredCouriers.length > 0) {
        parts.push(`কুরিয়ার: ${configuredCouriers.join(', ')}`);
      }
      if (configuredPaymentMethods.length > 0) {
        parts.push(`পেমেন্ট: ${configuredPaymentMethods.join(', ')}`);
      }
      const shopReply = `${parts.join('। ')}।`;
      responsePayload = {
        ok: true,
        provider,
        sourceBot: provider,
        sourceBotLabel: spec.shortLabel,
        model: merged.model,
        engineLabel: `${spec.shortLabel} (Live Store Settings)`,
        reply: shopReply,
        message: shopReply,
      };
    } else if (isPaymentQuestion && (configuredPaymentMethods.length > 0 || typeof shopMemory.codAvailable === 'boolean') && !knowledgeMatch) {
      answerSource = 'settings';
      const hasCod =
        shopMemory.codAvailable === true ||
        configuredPaymentMethods.some((m) => /cod|cash\s*on|ক্যাশ\s*অন/i.test(m));
      let payReply = '';
      if (hasCod) {
        payReply = isEnglishQuery
          ? `No advance payment is required for Cash on Delivery (COD) — you can pay when you receive your parcel.${configuredPaymentMethods.length > 0 ? ` Available payment methods: ${configuredPaymentMethods.join(', ')}.` : ''}`
          : `অর্ডার করতে কোনো অগ্রিম টাকা লাগবে না — সারা বাংলাদেশে ক্যাশ অন ডেলিভারি (COD) চালু আছে, পণ্য হাতে পেয়ে টাকা পরিশোধ করতে পারবেন।${configuredPaymentMethods.length > 0 ? ` আমাদের চালু থাকা পেমেন্ট মাধ্যম: ${configuredPaymentMethods.join(', ')}।` : ''} নিশ্চিত না হওয়া কোনো নম্বরে পেমেন্ট পাঠাবেন না।`;
      } else if (shopMemory.codAvailable === false) {
        payReply = isEnglishQuery
          ? `Cash on Delivery is currently disabled.${configuredPaymentMethods.length > 0 ? ` Available payment methods: ${configuredPaymentMethods.join(', ')}.` : ''}`
          : `বর্তমানে ক্যাশ অন ডেলিভারি (COD) বন্ধ আছে।${configuredPaymentMethods.length > 0 ? ` আমাদের চালু থাকা পেমেন্ট মাধ্যম: ${configuredPaymentMethods.join(', ')}।` : ''} নিশ্চিত না হওয়া কোনো নম্বরে পেমেন্ট পাঠাবেন না।`;
      } else {
        payReply = `আমাদের চালু থাকা পেমেন্ট মাধ্যম: ${configuredPaymentMethods.join(', ')}। নিশ্চিত না হওয়া কোনো নম্বরে পেমেন্ট পাঠাবেন না।`;
      }
      responsePayload = {
        ok: true,
        provider,
        sourceBot: provider,
        sourceBotLabel: spec.shortLabel,
        model: merged.model,
        engineLabel: `${spec.shortLabel} (Live Store Settings)`,
        reply: payReply,
        message: payReply,
      };
    } else if (/(জনপ্রিয়|জনপ্রিয়|সেরা|popular|best\s*sell|trending|সব\s*পণ্য|পণ্যগুলো\s*দেখ|products?\s*(দেখ|show|list))/i.test(question) && productsList.length > 0) {
      answerSource = 'catalog';
      const popReply = isRomanBangla ? 'Ji, amader popular product gulo pathalam, dekhun.' : isEnglishQuery ? 'Here are our popular products:' : 'জি, আমাদের জনপ্রিয় পণ্যগুলো পাঠালাম, দেখুন।';
      responsePayload = { ok: true, provider, sourceBot: provider, sourceBotLabel: spec.shortLabel, model: merged.model, engineLabel: `${spec.shortLabel} (Popular Products)`, reply: popReply, message: popReply };
    } else if (knowledgeMatch) {
      answerSource = 'knowledge';
      try { await recordKnowledgeUse(env, bucket, knowledgeMatch.item.id, fetchImpl); } catch {}
      const knReply = ownMemory?.name
        ? `জি ${ownMemory.name}, ${knowledgeMatch.item.content}`
        : knowledgeMatch.item.content;
      responsePayload = {
        ok: true,
        provider,
        sourceBot: provider,
        sourceBotLabel: spec.shortLabel,
        model: merged.model,
        engineLabel: `${spec.shortLabel} (Knowledge Base)`,
        reply: knReply,
        message: knReply,
        matchedKnowledgeId: knowledgeMatch.item.id,
        matchedKnowledgeTitle: knowledgeMatch.item.title,
      };
    } else if (ruleHit.matched) {
      answerSource = 'rule';
      matchedRuleId = ruleHit.rule.id;
      matchedRuleName = ruleHit.rule.name;
      const stat = await incrementRuleStat(env, bucket, matchedRuleId, matchedRuleName, provider, fetchImpl);
      let ruleReply = ruleHit.reply;
      if (ownMemory && ownMemory.address && ruleHit.isOrderFlow) {
        ruleReply = `স্বাগতম ${ownMemory.name}! আপনার সেভ করা ঠিকানা: "${ownMemory.address}"। এই ঠিকানায় ডেলিভারি কনফার্ম করবো, নাকি নতুন ঠিকানা দেবেন?`;
      }
      responsePayload = {
        ok: true,
        provider,
        sourceBot: provider,
        sourceBotLabel: spec.shortLabel,
        model: merged.model,
        engineLabel: `${spec.shortLabel} (Rule: ${matchedRuleName})`,
        reply: ruleReply,
        message: ruleReply,
        matchedRuleId,
        matchedRuleName,
        ruleHitCount: stat?.hits || 1,
        isGuardrail: Boolean(ruleHit.isGuardrail),
      };
    } else if (provider === 'xadik_ai') {
      // Auto-shift (owner order): XADIK -> Gemini latest free models -> KenaX built-in.
      // XADIK widget/knowledge had no grounded answer here, so shift instead of dead-ending.
      let shifted = null;
      for (const nextProvider of ['gemini','kenax'].filter((p) => engineEnabled[rotationKeyOf(p)])) {
        const r = await runAi(nextProvider, {...merged, model: undefined}, question);
        if (r.payload.ok && r.payload.reply && !r.payload.keyMissing) { shifted = {nextProvider, r}; break; }
        if (nextProvider==='kenax' && r.payload.ok && r.payload.reply) { shifted = {nextProvider, r}; break; }
      }
      if (!shifted) { const reply=rulesReply(question); shifted={nextProvider:'kenax',r:{payload:{ok:true,provider:'kenax',model:'built-in-rules',engineLabel:'KenaX Built-in AI (rules-catalog)',reply,message:reply,keyMissing:true}}}; }
      if (shifted) {
        provider = shifted.nextProvider; spec = getEngineSpec(provider);
        answerSource = shifted.r.payload.keyMissing ? 'rule' : 'ai_grounded';
        responsePayload = { ...shifted.r.payload, sourceBot: provider, sourceBotLabel: spec.shortLabel, autoShiftedFrom: 'xadik_ai', autoShiftChain: ['xadik_ai','gemini','kenax'] };
      } else {
      const routeInfo = await shouldRouteToXadik(env, bucket, fetchImpl);
      if (!routeInfo.route) {
        answerSource = 'unknown';
        const discText = 'XADIK AI এখনো সংযুক্ত হয়নি। অনুগ্রহ করে Integrations → XADIK AI থেকে কানেক্ট করুন অথবা অন্য ইঞ্জিন বেছে নিন।';
        responsePayload = {
          ok: false,
          provider: 'xadik_ai',
          sourceBot: 'xadik_ai',
          sourceBotLabel: 'XADIK',
          model: merged.model,
          engineLabel: 'XADIK AI (Disconnected)',
          reply: discText,
          message: discText,
          error: 'xadik_not_connected',
        };
        httpStatus = 400;
      } else {
        // Honest unknown — NEVER invent an answer via rulesReply! Offer human & queue in Unanswered.
        answerSource = 'unknown';
        needsHumanUnanswered = true;
        const unknownText = ownMemory?.name
          ? `জি ${ownMemory.name}, ${buildHonestUnknownReply()}`
          : buildHonestUnknownReply();
        responsePayload = {
          ok: true,
          provider: 'xadik_ai',
          sourceBot: 'xadik_ai',
          sourceBotLabel: 'XADIK',
          model: merged.model,
          engineLabel: 'XADIK AI (Honest Unknown)',
          reply: unknownText,
          message: unknownText,
          needsHuman: true,
          routedToXadik: true,
        };
      }
      }
    } else {
      let r = await runAi(provider, merged, question);
      // Gemini quota exhausted (429 only, owner rule) -> built-in.
      // Other Gemini failures do NOT shift engine/model.
      if (!r.payload.ok && provider==='gemini' && r.payload.error==='rate_limited' && engineEnabled.builtin) { const r2 = await runAi('kenax', {...merged, model: undefined}, question); if (r2.payload.ok) { provider='kenax'; spec=getEngineSpec(provider); r=r2; r.payload.autoShiftedFrom='gemini'; } }
      if (r.payload.ok && !r.payload.keyMissing) {
        answerSource = 'ai_grounded';
        responsePayload = {
          ...r.payload,
          sourceBot: provider,
          sourceBotLabel: spec.shortLabel,
        };
      } else if (r.payload.ok && r.payload.keyMissing) {
        // Built-in without API key and no catalog/settings/knowledge/rule hit -> honest unknown
        answerSource = 'unknown';
        needsHumanUnanswered = true;
        const unknownText = buildHonestUnknownReply();
        responsePayload = {
          ...r.payload,
          sourceBot: provider,
          sourceBotLabel: spec.shortLabel,
          reply: unknownText,
          message: unknownText,
          needsHuman: true,
        };
      } else {
        answerSource = 'unknown';
        needsHumanUnanswered = Boolean(body.isTester);
        const fallback = body.isTester
          ? `${buildHonestUnknownReply()}\n\n(${r.payload.message})`
          : r.payload.message;
        responsePayload = {
          ...r.payload,
          ok: Boolean(body.isTester),
          sourceBot: provider,
          sourceBotLabel: spec.shortLabel,
          reply: fallback,
          message: fallback,
          fallbackUsed: Boolean(body.isTester),
          needsHuman: Boolean(body.isTester),
        };
        httpStatus = body.isTester ? 200 : r.status;
      }
    }

    const answerSourceLabel = ANSWER_SOURCE_LABELS[answerSource] || answerSource;
    let replyText = responsePayload.ok ? String(responsePayload.reply||'') : '';
    { const seen=new Set(); replyText=replyText.split(/(?<=[।.!?])\s+/).filter(seg=>{const k=seg.trim().toLowerCase().replace(/\s+/g,' '); if(!k||seen.has(k))return false; seen.add(k); return true;}).join(' '); if(responsePayload.ok){responsePayload.reply=replyText; responsePayload.message=replyText;} }
    const productCards = responsePayload.ok ? buildChatProductCards(productsList, question, replyText, resolvedProduct, bucket) : [];
    if (productCards.length && /(ছবি.*(নেই|পাঠানো যাচ্ছে না|available নেই)|no photo|photo.*not available)/i.test(replyText)) { replyText=isRomanBangla?'Ji, chobi shoho product card pathalam, dekhun.':'জি, ছবিসহ প্রোডাক্ট কার্ড পাঠালাম, দেখুন।'; responsePayload.reply=replyText; responsePayload.message=replyText; }
    if (productCards.length) { responsePayload.productCards = productCards; responsePayload.suggestedProducts = productCards; }
    const phoneToStore =
      !isOtherCustomerProbe
        ? verifiedSessionPhone || (mentionedPhones.length === 1 ? mentionedPhones[0] : '')
        : '';
    const routeInfo = await shouldRouteToXadik(env, bucket, fetchImpl);

    // v53 engine label: banner shows the SELECTED engine (e.g. XADIK AI)
    // but auto-shifted LLM replies were stored under the fallback engine
    // (Gemini / KenaX Built-in), so bubbles disagreed with the banner and
    // shifted replies never synced to XADIK. Label/sync by the selected
    // engine; keep the actual generator in actualProvider for audit.
    const actualProvider = provider;
    const displayProvider = normalizeAiProvider(responsePayload.autoShiftedFrom || provider);
    const displaySpec = getEngineSpec(displayProvider);
    if (displayProvider !== actualProvider) {
      responsePayload.sourceBot = displayProvider;
      responsePayload.sourceBotLabel = displaySpec.shortLabel;
      responsePayload.actualProvider = actualProvider;
      responsePayload.selectedProvider = displayProvider;
    }

    let savedConv = null;
    const effectiveBotName =
      displayProvider === 'xadik_ai' && routeInfo.xadik?.botName
        ? routeInfo.xadik.botName
        : settings.aiBotName || displaySpec.label;

    if (question && body.skipInboxLog !== true) {
      savedConv = await appendChatExchange(
        env,
        bucket,
        {
          conversationId: body.conversationId,
          customerText: question,
          customerExternalMessageId: body.customerExternalMessageId || undefined,
          timestamp: body.timestamp || undefined,
          botReplyText: replyText,
          productCards,
          sourceBot: displayProvider,
          sourceBotLabel: displaySpec.shortLabel,
          actualProvider,
          autoShiftedFrom: responsePayload.autoShiftedFrom || undefined,
          botId: displaySpec.brainId,
          botName: effectiveBotName,
          matchedRuleId,
          matchedRuleName,
          skipRuleIncrement: true,
          answerSource,
          answerSourceLabel,
          outcome: needsHumanUnanswered ? 'unanswered' : undefined,
          humanRequested: needsHumanUnanswered ? true : undefined,
          customerName: ownMemory?.name || body.customerName || body.orderContext?.customerName || 'স্টোরফ্রন্ট ক্রেতা',
          customerPhone: phoneToStore || undefined,
          syncStatus: displayProvider === 'xadik_ai' && routeInfo.route ? 'pending' : 'local',
          isTest: isTestTurn,
        },
        request,
        fetchImpl
      );
    }

    if (needsHumanUnanswered && question) {
      const uaRecord = await appendUnansweredQuestion(
        env,
        bucket,
        {
          question,
          conversationId: savedConv?.id || body.conversationId,
          customerPhone: phoneToStore || undefined,
          sourceBot: displayProvider,
          syncStatus: displayProvider === 'xadik_ai' && routeInfo.route ? 'pending' : 'local',
          isTest: isTestTurn,
        },
        fetchImpl
      );
      if (displayProvider === 'xadik_ai' && routeInfo.route && uaRecord) {
        const uaEvId = `ua-${uaRecord.id}-${Date.now().toString(36)}`;
        const uaPayload = { eventId: uaEvId, threadId: savedConv?.id || '', question, sourceBot: 'xadik_ai', unansweredId: uaRecord.id };
        const uaSync = await pushXadikSyncEvent({
          env,
          targetEnv: bucket,
          kind: 'unanswered',
          eventId: uaEvId,
          threadId: savedConv?.id || '',
          payload: uaPayload,
          decryptSecret,
          fetchImpl,
        });
        await recordWorkerXadikOutboxDirectResult(
          env,
          bucket,
          { eventId: uaEvId, kind: 'unanswered', threadId: savedConv?.id || '', payload: uaPayload, result: uaSync },
          fetchImpl
        );
      }
    }

    let xadikSync = { skipped: true, reason: 'xadik_not_active' };
    if (displayProvider === 'xadik_ai') {
      if (routeInfo.route && question) {
        const convIdOut = savedConv?.id || body.conversationId || `sf-${Date.now().toString(36)}`;
        const msgEvId = String(body.eventId || `msg-${convIdOut}-${savedConv?.messageCount || Date.now()}`);
        const msgPayload = {
          eventId: msgEvId,
          threadId: convIdOut,
          conversationId: convIdOut,
          eventType: 'chat_exchange',
          customerText: question,
          botReplyText: replyText,
          productCards,
          botName: effectiveBotName,
          answerSource,
          answerSourceLabel,
          humanTakeover: Boolean(savedConv?.humanTakeover),
          channel: body.channel || savedConv?.channel || 'website',
          customerName: ownMemory?.name || body.customerName || 'স্টোরফ্রন্ট ক্রেতা',
          customerPhone: phoneToStore || undefined,
          sourceBot: 'xadik_ai',
          timestamp: new Date().toISOString(),
        };
        xadikSync = await pushXadikSyncEvent({
          env,
          targetEnv: bucket,
          kind: 'message',
          eventId: msgEvId,
          threadId: convIdOut,
          payload: msgPayload,
          decryptSecret,
          fetchImpl,
        });
        await recordWorkerXadikOutboxDirectResult(
          env,
          bucket,
          { eventId: msgEvId, kind: 'message', threadId: convIdOut, payload: msgPayload, result: xadikSync },
          fetchImpl
        );
        if (savedConv?.id) {
          const nextStatus = xadikSync.synced ? 'synced' : 'failed';
          const nextErr = xadikSync.synced ? '' : String(xadikSync.message || xadikSync.error || xadikSync.reason || 'unconfirmed');
          await updateConversationSyncStatus(env, bucket, savedConv.id, nextStatus, nextErr, fetchImpl);
          savedConv.syncStatus = nextStatus;
        }
        if (phoneToStore) {
          const freshMem = await findOwnCustomerMemoryByPhone(env, bucket, phoneToStore, fetchImpl);
          if (freshMem && isMemoryVisibleForEngine(freshMem, 'xadik_ai')) {
            const memEvId = `mem-chat-${phoneToStore}-${Date.now().toString(36)}`;
            const memPayload = { eventId: memEvId, items: [{ ...freshMem, syncStatus: 'pending' }] };
            const memRes = await pushXadikSyncEvent({
              env,
              targetEnv: bucket,
              kind: 'memory',
              eventId: memEvId,
              payload: memPayload,
              decryptSecret,
              fetchImpl,
            });
            await recordWorkerXadikOutboxDirectResult(
              env,
              bucket,
              { eventId: memEvId, kind: 'memory', threadId: convIdOut, payload: memPayload, result: memRes },
              fetchImpl
            );
          }
        }
      } else {
        xadikSync = { skipped: true, reason: routeInfo.reason };
      }
    }

    return jsonResponse(
      {
        ...responsePayload,
        botName: effectiveBotName,
        answerSource,
        answerSourceLabel,
        ...(savedConv ? { conversationId: savedConv.id, syncStatus: savedConv.syncStatus } : {}),
        ...(ownMemory
          ? {
              recognizedCustomer: {
                name: ownMemory.name,
                phone: ownMemory.phone,
                address: ownMemory.address,
                area: ownMemory.area,
                district: ownMemory.district,
                totalOrders: ownMemory.totalOrders || ownMemory.orderCount || 0,
                lastOrderDate: ownMemory.lastOrderDate,
                productsBought: ownMemory.productsBought || [],
                notes: ownMemory.notes || '',
              },
            }
          : {}),
        xadikSync,
      },
      httpStatus,
      request,
      env
    );
  }

  if (isAiBrains) {
    const [brains, activeEngine] = await Promise.all([
      buildConnectedAiBrains(env, bucket, decryptSecret, fetchImpl),
      readActiveEngine(env, bucket, fetchImpl),
    ]);
    const connected = brains.filter((b) => !b.isOff && b.isConnected);
    const active = brains.find((b) => b.isActive) || connected[0] || brains[0] || null;
    if (pathname === '/api/admin/ai-brains' && request.method === 'GET') {
      const auth = await authorizeAdminRequest(request, env, fetchImpl);
      if (!auth.ok) {
        return jsonResponse(
          { ok: false, error: 'unauthorized', message: auth.reason || 'Admin authorization failed.' },
          auth.status || 401,
          request,
          env
        );
      }
      return jsonResponse({ ok: true, env: bucket, activeEngine, brains }, 200, request, env);
    }
    const providers = {};
    for (const b of brains) {
      providers[b.provider] = {
        provider: b.provider,
        label: b.name,
        shortLabel: b.shortLabel,
        models: b.models,
        configured: b.isConnected,
        hasKey: b.hasKey,
        keyStatus: b.keyStatus,
        isActive: b.isActive,
        isOff: Boolean(b.isOff),
        maskedKey: b.maskedKey,
        model: b.model,
        lastTestOk: b.lastTestOk ?? null,
        lastTestedAt: b.lastTestedAt ?? null,
        lastTestMessage: b.lastTestMessage ?? null,
      };
    }
    return jsonResponse(
      {
        ok: true,
        env: bucket,
        hasConnectedBrain: connected.length > 0 && activeEngine.activeProvider !== 'off',
        connectedCount: connected.length,
        totalCount: brains.filter((b) => !b.isOff).length,
        activeEngine,
        activeBrainId: active?.id || null,
        activeBrainName: active?.name || null,
        activeModel: active?.model || null,
        brains,
        providers,
      },
      200,
      request,
      env
    );
  }

  return null;
}
