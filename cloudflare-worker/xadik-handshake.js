/**
 * KenaX BD — XADIK AI Two-Way Store Connection Handshake (TEST only).
 *
 * Security & honesty guarantees:
 * - Strictly isolated to the `test` bucket; never touches production config or data.
 * - Generated store API keys are encrypted with AES-256-GCM (INTEGRATIONS_ENCRYPTION_KEY)
 *   before persistence; only SHA-256 hashes are stored for incoming X-API-Key verification.
 * - Raw store API keys are NEVER returned to browsers, NEVER logged, and redacted from errors.
 * - Marks XADIK as `connected` ONLY when the XADIK merchant endpoint explicitly confirms
 *   with a 2xx JSON response (`ok: true` and `connected: true` / `status: 'connected'|'online'`).
 * - HTML SPA fallbacks (e.g. Firebase Hosting returning 200 text/html) are rejected honestly.
 * - Disconnecting from either KenaX or XADIK revokes the key and marks the connection disconnected.
 */

import {
  isTestFirestoreAvailable,
  readTestFirestoreDoc,
  writeTestFirestoreDoc,
} from './firestore-store.js';

export const TEST_STORE_BASE_URL = 'https://gen-lang-client-0077501500.web.app';
export const TEST_WORKER_BASE_URL = 'https://kenax-bd.sadikrtx3060.workers.dev/test';
export const DEFAULT_XADIK_API_BASE = 'https://xadik-ai.mbnobab52.workers.dev';
export const DEFAULT_XADIK_ALLOWED_HOSTS = new Set([
  'xadik-ai.mbnobab52.workers.dev',
  'xadik-ai.web.app',
  'xadik-bd.web.app',
]);
export const XADIK_WIDGET_ID_RE = /^[A-Za-z0-9_-]{3,80}$/;

export const XADIK_TEST_STATE_DOC = 'worker_test_xadik_ai_widget';
export const XADIK_TEST_SECRET_DOC = 'worker_test_xadik_handshake_secret';

const inMemoryState = { test: null, production: null };
const inMemorySecret = { test: null, production: null };

export function resetXadikHandshakeCacheForTest() {
  inMemoryState.test = null;
  inMemoryState.production = null;
  inMemorySecret.test = null;
  inMemorySecret.production = null;
}

export function resolveBucket(envName) {
  return String(envName || '').toLowerCase() === 'production' ? 'production' : 'test';
}

export function getXadikStateKvKey(bucket) {
  return `${resolveBucket(bucket)}:xadik_ai_widget`;
}

export function getXadikSecretKvKey(bucket) {
  return `${resolveBucket(bucket)}:xadik_ai_secret`;
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(String(text || '').trim())
  );
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeEqual(a, b) {
  const left = String(a || '');
  const right = String(b || '');
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

export function redactSecret(text, secret) {
  let out = String(text || '');
  if (secret && String(secret).length >= 6) {
    out = out.split(String(secret)).join('[REDACTED]');
  }
  return out.slice(0, 260);
}

function isBlockedHostname(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '::1' ||
    host === '[::1]'
  ) {
    return true;
  }
  // IPv4 literal check (block loopback, private, link-local metadata)
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function validateXadikRemoteUrl(rawUrl, env = {}) {
  const candidate = String(rawUrl || '').trim();
  if (!candidate) return { ok: false, error: 'xadik_url_missing' };
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: 'xadik_url_invalid' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'xadik_url_must_be_https' };
  }
  const host = parsed.hostname.toLowerCase();
  if (isBlockedHostname(host)) {
    return { ok: false, error: 'xadik_url_host_blocked' };
  }
  const allowedHosts = new Set(DEFAULT_XADIK_ALLOWED_HOSTS);
  const extraHostsRaw = String(env.XADIK_ALLOWED_HOSTS || '').trim();
  if (extraHostsRaw) {
    for (const part of extraHostsRaw.split(',')) {
      const h = part.trim().toLowerCase();
      if (h && !isBlockedHostname(h)) allowedHosts.add(h);
    }
  }
  if (!allowedHosts.has(host)) {
    return { ok: false, error: 'xadik_url_host_not_allowed' };
  }
  return { ok: true, url: parsed.toString() };
}

export function formatSafeUrlForDiag(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return String(rawUrl || '').split('?')[0].slice(0, 180);
  }
}

export function resolveXadikEndpoints(env = {}, bucket = 'test') {
  const b = resolveBucket(bucket);
  if (b !== 'test') {
    return { ok: false, error: 'xadik_handshake_test_only' };
  }
  const envBase = String(env.XADIK_API_BASE_URL_TEST || env.XADIK_API_BASE_URL || '').trim();
  const baseRaw = (envBase || DEFAULT_XADIK_API_BASE).replace(/\/+$/, '');
  const connectRaw = String(env.XADIK_CONNECT_URL_TEST || '').trim() || `${baseRaw}/api/store-connection/connect`;
  const statusRaw = String(env.XADIK_STATUS_URL_TEST || '').trim() || `${baseRaw}/api/store-connection/status`;
  const disconnectRaw = String(env.XADIK_DISCONNECT_URL_TEST || '').trim() || `${baseRaw}/api/store-connection/disconnect`;

  const cCheck = validateXadikRemoteUrl(connectRaw, env);
  if (!cCheck.ok) return { ok: false, error: cCheck.error };
  const sCheck = validateXadikRemoteUrl(statusRaw, env);
  if (!sCheck.ok) return { ok: false, error: sCheck.error };
  const dCheck = validateXadikRemoteUrl(disconnectRaw, env);
  if (!dCheck.ok) return { ok: false, error: dCheck.error };

  const workerBaseRaw = String(env.KENAX_WORKER_PUBLIC_URL_TEST || TEST_WORKER_BASE_URL).trim().replace(/\/+$/, '');
  const storeBaseRaw = String(env.KENAX_STORE_BASE_URL_TEST || TEST_STORE_BASE_URL).trim().replace(/\/+$/, '');

  return {
    ok: true,
    apiBaseUrl: baseRaw,
    storeBaseUrl: storeBaseRaw,
    workerBaseUrl: workerBaseRaw,
    connectUrl: cCheck.url,
    statusUrl: sCheck.url,
    disconnectUrl: dCheck.url,
    syncMessageUrl: `${baseRaw}/api/store-connection/sync/message`,
    syncSettingsUrl: `${baseRaw}/api/store-connection/sync/settings`,
    syncTemplatesUrl: `${baseRaw}/api/store-connection/sync/templates`,
    syncMemoryUrl: `${baseRaw}/api/store-connection/sync/memory`,
    syncKnowledgeUrl: `${baseRaw}/api/store-connection/sync/knowledge`,
    syncOrderUrl: `${baseRaw}/api/store-connection/sync/order`,
    healthEndpoint: `${workerBaseRaw}/api/integration/health`,
    permissionsEndpoint: `${workerBaseRaw}/api/integration/permissions`,
    confirmWebhookUrl: `${workerBaseRaw}/api/integration/xadik/confirm`,
    disconnectWebhookUrl: `${workerBaseRaw}/api/integration/xadik/disconnect`,
  };
}

export function generateXadikStoreApiKey(bucket = 'test') {
  const b = resolveBucket(bucket);
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (const byte of bytes) bin += String.fromCharCode(byte);
  const suffix = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `kx_xadik_${b}_${suffix}`;
}

function buildPublicState(raw, bucket) {
  const b = resolveBucket(bucket);
  const cfg = raw && typeof raw === 'object' ? raw : {};
  const widgetId = String(cfg.widgetId || cfg.storeId || '').trim();
  const xadikConfirmed = cfg.xadikConfirmed === true;
  const remoteStatus = String(
    cfg.remoteStatus ||
      (xadikConfirmed
        ? 'connected'
        : cfg.lastDisconnectedAt && !xadikConfirmed
          ? 'disconnected'
          : 'not_connected')
  ).toLowerCase();
  const enabled = Boolean(widgetId && xadikConfirmed && cfg.widgetEnabled !== false && remoteStatus === 'connected');
  const botOnline = Boolean(enabled && cfg.botOnline !== false);
  let status = 'not_connected';
  if (enabled) status = 'connected';
  else if (remoteStatus === 'pending') status = 'pending';
  else if (remoteStatus === 'error') status = 'error';
  else status = 'not_connected';
  const lastErrorCode = String(cfg.lastErrorCode || '');
  const lastError = String(cfg.lastError || '');

  return {
    env: b,
    widgetId,
    storeId: widgetId,
    widgetEnabled: enabled,
    enabled,
    connected: enabled,
    botOnline,
    error: enabled ? null : (lastErrorCode || lastError || null),
    xadikConfirmed,
    remoteStatus,
    status,
    storeBaseUrl: String(cfg.storeBaseUrl || (b === 'test' ? TEST_STORE_BASE_URL : 'https://kenaxbd.web.app')),
    workerBaseUrl: String(cfg.workerBaseUrl || (b === 'test' ? TEST_WORKER_BASE_URL : 'https://kenax-bd.sadikrtx3060.workers.dev/production')),
    apiKeyConfigured: Boolean(cfg.apiKeyConfigured),
    apiKeyLast4: cfg.apiKeyConfigured ? String(cfg.apiKeyLast4 || '').slice(-4) : '',
    healthChecked: Boolean(cfg.healthChecked),
    permissionsChecked: Boolean(cfg.permissionsChecked),
    lastCheckedAt: cfg.lastCheckedAt || null,
    lastSyncedAt: cfg.lastSyncedAt || null,
    lastConnectedAt: cfg.lastConnectedAt || null,
    lastDisconnectedAt: cfg.lastDisconnectedAt || null,
    lastAttemptedUrl: String(cfg.lastAttemptedUrl || ''),
    productsSynced: Number.isFinite(Number(cfg.productsSynced)) ? Number(cfg.productsSynced) : undefined,
    healthScore: cfg.healthScore ? String(cfg.healthScore) : undefined,
    lastError,
    lastErrorCode,
    updatedAt: cfg.updatedAt || null,
  };
}

async function kvGetSafe(env, key) {
  if (!env || !env.INTEGRATIONS_KV) return null;
  try {
    return await env.INTEGRATIONS_KV.get(key, { cacheTtl: 60 });
  } catch {
    return null;
  }
}

async function kvPutSafe(env, key, value) {
  if (!env || !env.INTEGRATIONS_KV) return false;
  try {
    await env.INTEGRATIONS_KV.put(key, value);
    return true;
  } catch {
    return false;
  }
}

export async function readXadikHandshakeState(env, targetEnv, fetchImpl = fetch) {
  const bucket = resolveBucket(targetEnv);
  let kvCfg = null;
  let fsCfg = null;

  const kvRaw = await kvGetSafe(env, getXadikStateKvKey(bucket));
  if (kvRaw) {
    try { kvCfg = JSON.parse(kvRaw); } catch { kvCfg = null; }
  }
  if (!kvCfg && bucket === 'test') {
    const legacy = await kvGetSafe(env, 'xadik_ai_widget');
    if (legacy) {
      try { kvCfg = JSON.parse(legacy); } catch { kvCfg = null; }
    }
  }
  if (bucket === 'test' && isTestFirestoreAvailable(env)) {
    const fsRes = await readTestFirestoreDoc(env, XADIK_TEST_STATE_DOC, fetchImpl);
    if (fsRes.ok && fsRes.payload) {
      try { fsCfg = JSON.parse(fsRes.payload); } catch { fsCfg = null; }
    }
  }

  let latest = kvCfg;
  if (fsCfg && (!latest || String(fsCfg.updatedAt || '') >= String(latest.updatedAt || ''))) {
    latest = fsCfg;
  }
  if (inMemoryState[bucket] && (!latest || String(inMemoryState[bucket].updatedAt || '') > String(latest.updatedAt || ''))) {
    latest = inMemoryState[bucket];
  }

  return buildPublicState(latest, bucket);
}

export async function writeXadikHandshakeState(env, targetEnv, nextState, fetchImpl = fetch) {
  const bucket = resolveBucket(targetEnv);
  const nowIso = new Date().toISOString();
  const normalized = buildPublicState({ ...nextState, env: bucket, updatedAt: nowIso }, bucket);
  const serialized = JSON.stringify(normalized);

  const hasKv = Boolean(env && env.INTEGRATIONS_KV);
  const hasFs = bucket === 'test' && isTestFirestoreAvailable(env);

  let kvOk = false;
  if (hasKv) kvOk = await kvPutSafe(env, getXadikStateKvKey(bucket), serialized);
  let fsOk = false;
  if (hasFs) {
    const fsRes = await writeTestFirestoreDoc(env, XADIK_TEST_STATE_DOC, serialized, fetchImpl);
    fsOk = Boolean(fsRes && fsRes.ok);
  }
  if (!kvOk && !fsOk && (hasKv || hasFs)) {
    return { ok: false, status: 500, error: 'xadik_state_persist_failed', state: normalized };
  }
  inMemoryState[bucket] = normalized;
  return { ok: true, status: 200, state: normalized, storage: fsOk ? (kvOk ? 'kv+firestore' : 'firestore') : kvOk ? 'kv' : 'memory' };
}

export async function storeEncryptedXadikSecret(env, targetEnv, { apiKey, widgetId }, encryptSecret, fetchImpl = fetch) {
  const bucket = resolveBucket(targetEnv);
  if (bucket !== 'test') {
    return { ok: false, status: 503, error: 'xadik_handshake_test_only' };
  }
  if (!env || !env.INTEGRATIONS_ENCRYPTION_KEY) {
    return { ok: false, status: 503, error: 'encryption_key_missing', message: 'INTEGRATIONS_ENCRYPTION_KEY is required to encrypt the generated XADIK store API key.' };
  }
  if (typeof encryptSecret !== 'function') {
    return { ok: false, status: 500, error: 'encryption_helper_missing' };
  }

  const nowIso = new Date().toISOString();
  const apiKeyHash = await sha256Hex(apiKey);
  const last4 = String(apiKey).slice(-4);
  const encryptedSecret = await encryptSecret(
    JSON.stringify({ apiKey, widgetId, apiKeyHash, last4, createdAt: nowIso }),
    env.INTEGRATIONS_ENCRYPTION_KEY
  );
  const record = {
    env: bucket,
    widgetId,
    apiKeyHash,
    last4,
    encryptedSecret,
    revoked: false,
    updatedAt: nowIso,
  };
  const serialized = JSON.stringify(record);

  const kvOk = await kvPutSafe(env, getXadikSecretKvKey(bucket), serialized);
  let fsOk = false;
  if (isTestFirestoreAvailable(env)) {
    const fsRes = await writeTestFirestoreDoc(env, XADIK_TEST_SECRET_DOC, serialized, fetchImpl);
    fsOk = Boolean(fsRes && fsRes.ok);
  }
  if (!kvOk && !fsOk && (env.INTEGRATIONS_KV || isTestFirestoreAvailable(env))) {
    return { ok: false, status: 500, error: 'xadik_secret_persist_failed' };
  }
  inMemorySecret[bucket] = record;
  return { ok: true, apiKeyHash, last4, updatedAt: nowIso };
}

async function readXadikSecretEnvelope(env, bucket, fetchImpl = fetch) {
  const b = resolveBucket(bucket);
  let kvRec = null;
  let fsRec = null;
  const kvRaw = await kvGetSafe(env, getXadikSecretKvKey(b));
  if (kvRaw) {
    try { kvRec = JSON.parse(kvRaw); } catch { kvRec = null; }
  }
  if (b === 'test' && isTestFirestoreAvailable(env)) {
    const fsRes = await readTestFirestoreDoc(env, XADIK_TEST_SECRET_DOC, fetchImpl);
    if (fsRes.ok && fsRes.payload) {
      try { fsRec = JSON.parse(fsRes.payload); } catch { fsRec = null; }
    }
  }
  let latest = kvRec;
  if (fsRec && (!latest || String(fsRec.updatedAt || '') >= String(latest.updatedAt || ''))) {
    latest = fsRec;
  }
  if (inMemorySecret[b] && (!latest || String(inMemorySecret[b].updatedAt || '') > String(latest.updatedAt || ''))) {
    latest = inMemorySecret[b];
  }
  return latest;
}

export async function readDecryptedXadikApiKey(env, targetEnv, decryptSecret, fetchImpl = fetch) {
  const bucket = resolveBucket(targetEnv);
  const envRec = await readXadikSecretEnvelope(env, bucket, fetchImpl);
  if (!envRec || envRec.revoked || !envRec.encryptedSecret || !envRec.apiKeyHash) {
    return { ok: false, apiKey: '', apiKeyHash: '', last4: '', revoked: Boolean(envRec?.revoked) };
  }
  if (!env?.INTEGRATIONS_ENCRYPTION_KEY || typeof decryptSecret !== 'function') {
    return { ok: false, apiKey: '', apiKeyHash: envRec.apiKeyHash, last4: envRec.last4 || '', error: 'encryption_key_missing' };
  }
  try {
    const parsed = JSON.parse(await decryptSecret(envRec.encryptedSecret, env.INTEGRATIONS_ENCRYPTION_KEY));
    const apiKey = String(parsed?.apiKey || '');
    if (!apiKey) return { ok: false, apiKey: '', apiKeyHash: '', last4: '' };
    return { ok: true, apiKey, apiKeyHash: envRec.apiKeyHash, last4: String(envRec.last4 || apiKey.slice(-4)), widgetId: String(envRec.widgetId || '') };
  } catch {
    return { ok: false, apiKey: '', apiKeyHash: '', last4: '', error: 'decrypt_failed' };
  }
}

export async function revokeXadikStoredKey(env, targetEnv, fetchImpl = fetch) {
  const bucket = resolveBucket(targetEnv);
  const nowIso = new Date().toISOString();
  const revokedRecord = {
    env: bucket,
    widgetId: '',
    apiKeyHash: '',
    last4: '',
    encryptedSecret: '',
    revoked: true,
    updatedAt: nowIso,
  };
  const serialized = JSON.stringify(revokedRecord);
  await kvPutSafe(env, getXadikSecretKvKey(bucket), serialized);
  if (bucket === 'test' && isTestFirestoreAvailable(env)) {
    await writeTestFirestoreDoc(env, XADIK_TEST_SECRET_DOC, serialized, fetchImpl);
  }
  inMemorySecret[bucket] = revokedRecord;
  return { ok: true, revokedAt: nowIso };
}

export async function verifyIncomingXadikApiKey(env, targetEnv, providedKey, fetchImpl = fetch) {
  const bucket = resolveBucket(targetEnv);
  const clean = String(providedKey || '').trim();
  if (!clean) return false;
  const envRec = await readXadikSecretEnvelope(env, bucket, fetchImpl);
  if (!envRec || envRec.revoked || !envRec.apiKeyHash) return false;
  const providedHash = await sha256Hex(clean);
  return timingSafeEqual(String(envRec.apiKeyHash).toLowerCase(), providedHash.toLowerCase());
}

async function fetchJsonStrict(fetchImpl, url, init, secretToRedact = '') {
  const calledUrl = formatSafeUrlForDiag(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetchImpl(url, { ...init, signal: controller.signal });
    const ct = String(resp.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) {
      const sample = await resp.text().catch(() => '');
      const isHtml = sample.toLowerCase().includes('<html') || sample.toLowerCase().includes('<!doctype');
      return {
        ok: false,
        httpStatus: resp.status,
        calledUrl,
        code: isHtml ? 'xadik_endpoint_not_json' : 'xadik_invalid_content_type',
        message: isHtml
          ? `XADIK handshake endpoint returned HTML instead of JSON (xadik_endpoint_not_json) from ${calledUrl}. Confirm XADIK_API_BASE_URL_TEST points to the JSON Worker API origin (default: ${DEFAULT_XADIK_API_BASE}).`
          : `XADIK endpoint returned non-JSON response (HTTP ${resp.status}) from ${calledUrl}.`,
        data: null,
      };
    }
    const rawText = await resp.text().catch(() => '');
    let data = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      return {
        ok: false,
        httpStatus: resp.status,
        calledUrl,
        code: 'xadik_invalid_json',
        message: `XADIK endpoint returned malformed JSON (HTTP ${resp.status}) from ${calledUrl}.`,
        data: null,
      };
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return {
        ok: false,
        httpStatus: resp.status,
        calledUrl,
        code: 'xadik_invalid_json',
        message: `XADIK endpoint returned an empty or non-object JSON payload (HTTP ${resp.status}) from ${calledUrl}.`,
        data: null,
      };
    }
    if (!resp.ok) {
      const errText = redactSecret(
        data.message || data.error || `XADIK endpoint returned HTTP ${resp.status}.`,
        secretToRedact
      );
      return {
        ok: false,
        httpStatus: resp.status,
        calledUrl,
        code: (typeof data.error === 'string' && data.error) || `xadik_http_${resp.status}`,
        message: errText,
        data,
      };
    }
    return { ok: true, httpStatus: resp.status, calledUrl, code: '', message: '', data };
  } catch (err) {
    const isAbort = err && err.name === 'AbortError';
    return {
      ok: false,
      httpStatus: 0,
      calledUrl,
      code: isAbort ? 'xadik_timeout' : 'xadik_unreachable',
      message: isAbort
        ? `XADIK merchant store-connection endpoint timed out (${calledUrl}).`
        : redactSecret((err && err.message) || `Could not reach XADIK merchant endpoint (${calledUrl}).`, secretToRedact),
      data: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

function interpretXadikStatusPayload(data) {
  const safe = data && typeof data === 'object' ? data : {};
  const rawStatus = String(safe.status || '').trim().toLowerCase();
  const hasError = Boolean(typeof safe.error === 'string' ? safe.error.trim() : safe.error);
  const okNotFalse = safe.ok !== false;

  // Primary contract: { connected: true, botOnline, error: null } (ok optional)
  const isConfirmedOnline =
    okNotFalse &&
    !hasError &&
    (safe.connected === true ||
      (safe.ok === true && (rawStatus === 'connected' || rawStatus === 'online')));

  const isExplicitOffline =
    safe.connected === false ||
    (okNotFalse && (rawStatus === 'disconnected' || rawStatus === 'offline'));

  const isPending =
    okNotFalse &&
    !hasError &&
    safe.connected !== true &&
    safe.connected !== false &&
    (rawStatus === 'pending' || rawStatus === 'verifying' || rawStatus === 'checking');

  const botOnline = Boolean(isConfirmedOnline && (safe.botOnline !== false));
  return { isConfirmedOnline, isExplicitOffline, isPending, botOnline, rawStatus };
}

function buildXadikHeaders(env, apiKey, hasBody = false) {
  const headers = { Accept: 'application/json' };
  if (hasBody) headers['Content-Type'] = 'application/json';
  if (apiKey) {
    headers['X-Store-API-Key'] = apiKey;
    headers['X-API-Key'] = apiKey;
  }
  const merchantSecret = String(env.XADIK_MERCHANT_SECRET_TEST || '').trim();
  if (merchantSecret) {
    headers['X-Xadik-Handshake-Secret'] = merchantSecret;
  }
  return headers;
}

export async function performXadikConnectHandshake({
  env,
  targetEnv,
  widgetId,
  encryptSecret,
  fetchImpl = fetch,
}) {
  const bucket = resolveBucket(targetEnv);
  if (bucket !== 'test') {
    return {
      ok: false,
      status: 503,
      error: 'xadik_handshake_test_only',
      message: 'XADIK two-way handshake is enabled for TEST environment only; production is untouched.',
    };
  }

  const cleanId = String(widgetId || '').trim();
  if (!XADIK_WIDGET_ID_RE.test(cleanId)) {
    return {
      ok: false,
      status: 400,
      error: 'invalid_widget_id',
      message: 'Enter a valid XADIK Widget / Store ID (3–80 chars: letters, numbers, - or _).',
    };
  }

  const current = await readXadikHandshakeState(env, bucket, fetchImpl);
  const endpoints = resolveXadikEndpoints(env, bucket);
  if (!endpoints.ok) {
    return {
      ok: false,
      status: 503,
      error: endpoints.error,
      message: `Invalid XADIK endpoint configuration (${endpoints.error}).`,
    };
  }

  const calledUrl = formatSafeUrlForDiag(endpoints.connectUrl);
  const generatedKey = generateXadikStoreApiKey(bucket);
  const storeRes = await storeEncryptedXadikSecret(
    env,
    bucket,
    { apiKey: generatedKey, widgetId: cleanId },
    encryptSecret,
    fetchImpl
  );
  if (!storeRes.ok) {
    return {
      ok: false,
      status: storeRes.status || 503,
      error: storeRes.error,
      calledUrl,
      message: storeRes.message || 'Could not encrypt and persist generated XADIK store API key.',
    };
  }

  const nowIso = new Date().toISOString();
  const payload = {
    environment: 'test',
    storeBaseUrl: endpoints.storeBaseUrl,
    workerBaseUrl: endpoints.workerBaseUrl,
    healthEndpoint: endpoints.healthEndpoint,
    permissionsEndpoint: endpoints.permissionsEndpoint,
    confirmWebhookUrl: endpoints.confirmWebhookUrl,
    disconnectWebhookUrl: endpoints.disconnectWebhookUrl,
    widgetId: cleanId,
    storeId: cleanId,
    storeApiKey: generatedKey,
  };

  const remote = await fetchJsonStrict(
    fetchImpl,
    endpoints.connectUrl,
    {
      method: 'POST',
      headers: buildXadikHeaders(env, generatedKey, true),
      body: JSON.stringify(payload),
    },
    generatedKey
  );

  if (!remote.ok) {
    const saved = await writeXadikHandshakeState(
      env,
      bucket,
      {
        widgetId: cleanId,
        widgetEnabled: false,
        xadikConfirmed: false,
        remoteStatus: 'error',
        storeBaseUrl: endpoints.storeBaseUrl,
        workerBaseUrl: endpoints.workerBaseUrl,
        apiKeyConfigured: true,
        apiKeyLast4: storeRes.last4,
        healthChecked: false,
        permissionsChecked: false,
        lastCheckedAt: nowIso,
        lastSyncedAt: current.lastSyncedAt || null,
        lastConnectedAt: current.lastConnectedAt || null,
        lastAttemptedUrl: remote.calledUrl || calledUrl,
        lastError: remote.message,
        lastErrorCode: remote.code,
      },
      fetchImpl
    );
    return {
      ok: false,
      status: remote.httpStatus >= 400 && remote.httpStatus < 500 ? 400 : 502,
      error: remote.code,
      calledUrl: remote.calledUrl || calledUrl,
      message: remote.message,
      state: saved.state,
    };
  }

  const { isConfirmedOnline, isPending, isExplicitOffline, botOnline, rawStatus } = interpretXadikStatusPayload(remote.data);

  if (isConfirmedOnline) {
    const saved = await writeXadikHandshakeState(
      env,
      bucket,
      {
        widgetId: cleanId,
        widgetEnabled: true,
        xadikConfirmed: true,
        botOnline,
        remoteStatus: 'connected',
        storeBaseUrl: endpoints.storeBaseUrl,
        workerBaseUrl: endpoints.workerBaseUrl,
        apiKeyConfigured: true,
        apiKeyLast4: storeRes.last4,
        healthChecked: Boolean(remote.data.healthChecked ?? true),
        permissionsChecked: Boolean(remote.data.permissionsChecked ?? true),
        lastCheckedAt: nowIso,
        lastSyncedAt: nowIso,
        lastConnectedAt: nowIso,
        lastAttemptedUrl: remote.calledUrl || calledUrl,
        productsSynced: Number.isFinite(Number(remote.data.productsSynced)) ? Number(remote.data.productsSynced) : current.productsSynced,
        healthScore: remote.data.healthScore ? String(remote.data.healthScore) : current.healthScore,
        lastError: '',
        lastErrorCode: '',
      },
      fetchImpl
    );
    return {
      ok: true,
      status: 200,
      confirmed: true,
      pending: false,
      connected: true,
      botOnline,
      calledUrl: remote.calledUrl || calledUrl,
      error: null,
      message: 'XADIK AI confirmed the store connection on both sides.',
      state: saved.state,
    };
  }

  if (isPending) {
    const saved = await writeXadikHandshakeState(
      env,
      bucket,
      {
        widgetId: cleanId,
        widgetEnabled: false,
        xadikConfirmed: false,
        remoteStatus: 'pending',
        storeBaseUrl: endpoints.storeBaseUrl,
        workerBaseUrl: endpoints.workerBaseUrl,
        apiKeyConfigured: true,
        apiKeyLast4: storeRes.last4,
        healthChecked: Boolean(remote.data.healthChecked),
        permissionsChecked: Boolean(remote.data.permissionsChecked),
        lastCheckedAt: nowIso,
        lastSyncedAt: current.lastSyncedAt || null,
        lastConnectedAt: current.lastConnectedAt || null,
        lastAttemptedUrl: remote.calledUrl || calledUrl,
        lastError: '',
        lastErrorCode: '',
      },
      fetchImpl
    );
    return {
      ok: true,
      status: 202,
      confirmed: false,
      pending: true,
      calledUrl: remote.calledUrl || calledUrl,
      message: 'Handshake sent. Waiting for XADIK AI to finish health & permissions verification.',
      state: saved.state,
    };
  }

  const rejectMsg = redactSecret(
    (remote.data && (remote.data.message || remote.data.error)) ||
      (isExplicitOffline
        ? 'XADIK AI reported the store as disconnected.'
        : `XADIK AI did not confirm the connection (status: ${rawStatus || 'unknown'}).`),
    generatedKey
  );
  const saved = await writeXadikHandshakeState(
    env,
    bucket,
    {
      widgetId: cleanId,
      widgetEnabled: false,
      xadikConfirmed: false,
      remoteStatus: isExplicitOffline ? 'disconnected' : 'error',
      storeBaseUrl: endpoints.storeBaseUrl,
      workerBaseUrl: endpoints.workerBaseUrl,
      apiKeyConfigured: true,
      apiKeyLast4: storeRes.last4,
      healthChecked: Boolean(remote.data && remote.data.healthChecked),
      permissionsChecked: Boolean(remote.data && remote.data.permissionsChecked),
      lastCheckedAt: nowIso,
      lastSyncedAt: current.lastSyncedAt || null,
      lastConnectedAt: current.lastConnectedAt || null,
      lastAttemptedUrl: remote.calledUrl || calledUrl,
      lastError: rejectMsg,
      lastErrorCode: 'xadik_not_confirmed',
    },
    fetchImpl
  );
  return {
    ok: false,
    status: 502,
    error: 'xadik_not_confirmed',
    calledUrl: remote.calledUrl || calledUrl,
    message: rejectMsg,
    state: saved.state,
  };
}

export async function pollXadikRemoteStatus({
  env,
  targetEnv,
  decryptSecret,
  fetchImpl = fetch,
}) {
  const bucket = resolveBucket(targetEnv);
  if (bucket !== 'test') {
    return {
      ok: false,
      status: 503,
      error: 'xadik_handshake_test_only',
      message: 'XADIK status polling is enabled for TEST environment only.',
    };
  }

  const current = await readXadikHandshakeState(env, bucket, fetchImpl);
  if (!current.widgetId) {
    return {
      ok: true,
      status: 200,
      state: current,
      message: 'No XADIK Widget / Store ID configured yet.',
    };
  }

  const endpoints = resolveXadikEndpoints(env, bucket);
  if (!endpoints.ok) {
    return {
      ok: false,
      status: 503,
      error: endpoints.error,
      state: current,
      message: `Invalid XADIK endpoint configuration (${endpoints.error}).`,
    };
  }

  const secret = await readDecryptedXadikApiKey(env, bucket, decryptSecret, fetchImpl);
  if (!secret.ok || !secret.apiKey) {
    const saved = await writeXadikHandshakeState(
      env,
      bucket,
      {
        ...current,
        widgetEnabled: false,
        xadikConfirmed: false,
        remoteStatus: current.remoteStatus === 'disconnected' ? 'disconnected' : 'not_connected',
        apiKeyConfigured: false,
        apiKeyLast4: '',
        lastCheckedAt: new Date().toISOString(),
        lastError: current.remoteStatus === 'disconnected' ? current.lastError : 'No active store handshake API key. Click Save & Enable to connect.',
        lastErrorCode: current.remoteStatus === 'disconnected' ? '' : 'handshake_key_missing',
      },
      fetchImpl
    );
    return { ok: true, status: 200, state: saved.state };
  }

  const statusUrl = new URL(endpoints.statusUrl);
  statusUrl.searchParams.set('environment', 'test');
  statusUrl.searchParams.set('widgetId', current.widgetId);
  statusUrl.searchParams.set('storeId', current.widgetId);

  const nowIso = new Date().toISOString();
  const calledUrl = formatSafeUrlForDiag(endpoints.statusUrl);
  const remote = await fetchJsonStrict(
    fetchImpl,
    statusUrl.toString(),
    { method: 'GET', headers: buildXadikHeaders(env, secret.apiKey, false) },
    secret.apiKey
  );

  if (!remote.ok) {
    const saved = await writeXadikHandshakeState(
      env,
      bucket,
      {
        ...current,
        widgetEnabled: false,
        xadikConfirmed: false,
        remoteStatus: 'error',
        lastCheckedAt: nowIso,
        lastSyncedAt: current.lastSyncedAt || null,
        lastConnectedAt: current.lastConnectedAt || null,
        lastAttemptedUrl: remote.calledUrl || calledUrl,
        lastError: remote.message,
        lastErrorCode: remote.code,
      },
      fetchImpl
    );
    return {
      ok: false,
      status: 502,
      error: remote.code,
      calledUrl: remote.calledUrl || calledUrl,
      message: remote.message,
      state: saved.state,
    };
  }

  const { isConfirmedOnline, isExplicitOffline, isPending, botOnline, rawStatus } = interpretXadikStatusPayload(remote.data);

  if (isConfirmedOnline) {
    const saved = await writeXadikHandshakeState(
      env,
      bucket,
      {
        ...current,
        widgetEnabled: true,
        xadikConfirmed: true,
        botOnline,
        remoteStatus: 'connected',
        healthChecked: Boolean(remote.data.healthChecked ?? true),
        permissionsChecked: Boolean(remote.data.permissionsChecked ?? true),
        lastCheckedAt: nowIso,
        lastSyncedAt: nowIso,
        lastConnectedAt: current.lastConnectedAt || nowIso,
        lastError: '',
        lastErrorCode: '',
      },
      fetchImpl
    );
    return { ok: true, status: 200, confirmed: true, connected: true, botOnline, error: null, state: saved.state };
  }

  if (isExplicitOffline) {
    await revokeXadikStoredKey(env, bucket, fetchImpl);
    const saved = await writeXadikHandshakeState(
      env,
      bucket,
      {
        ...current,
        widgetEnabled: false,
        xadikConfirmed: false,
        remoteStatus: 'disconnected',
        apiKeyConfigured: false,
        apiKeyLast4: '',
        lastCheckedAt: nowIso,
        lastSyncedAt: nowIso,
        lastDisconnectedAt: nowIso,
        lastError: 'Disconnected from XADIK AI dashboard.',
        lastErrorCode: 'remote_disconnected',
      },
      fetchImpl
    );
    return { ok: true, status: 200, confirmed: false, remoteDisconnected: true, state: saved.state };
  }

  if (isPending) {
    const saved = await writeXadikHandshakeState(
      env,
      bucket,
      {
        ...current,
        widgetEnabled: false,
        xadikConfirmed: false,
        remoteStatus: 'pending',
        lastCheckedAt: nowIso,
        lastError: '',
        lastErrorCode: '',
      },
      fetchImpl
    );
    return { ok: true, status: 200, confirmed: false, pending: true, state: saved.state };
  }

  const saved = await writeXadikHandshakeState(
    env,
    bucket,
    {
      ...current,
      widgetEnabled: false,
      xadikConfirmed: false,
      remoteStatus: 'error',
      lastCheckedAt: nowIso,
      lastError: `Unexpected XADIK status response (${rawStatus || 'unknown'}).`,
      lastErrorCode: 'xadik_unexpected_status',
    },
    fetchImpl
  );
  return { ok: false, status: 502, error: 'xadik_unexpected_status', state: saved.state };
}

export async function disconnectXadikTwoWay({
  env,
  targetEnv,
  decryptSecret,
  fetchImpl = fetch,
}) {
  const bucket = resolveBucket(targetEnv);
  if (bucket !== 'test') {
    return {
      ok: false,
      status: 503,
      error: 'xadik_handshake_test_only',
      message: 'XADIK two-way disconnect is enabled for TEST environment only.',
    };
  }

  const current = await readXadikHandshakeState(env, bucket, fetchImpl);
  const endpoints = resolveXadikEndpoints(env, bucket);
  const secret = await readDecryptedXadikApiKey(env, bucket, decryptSecret, fetchImpl);

  let remoteDisconnected = false;
  let remoteError = '';
  if (endpoints.ok && current.widgetId && secret.ok && secret.apiKey) {
    const remote = await fetchJsonStrict(
      fetchImpl,
      endpoints.disconnectUrl,
      {
        method: 'POST',
        headers: buildXadikHeaders(env, secret.apiKey, true),
        body: JSON.stringify({
          environment: 'test',
          widgetId: current.widgetId,
          storeId: current.widgetId,
          storeBaseUrl: endpoints.storeBaseUrl,
          workerBaseUrl: endpoints.workerBaseUrl,
          reason: 'kenax_admin_disconnect',
        }),
      },
      secret.apiKey
    );
    if (
      remote.ok &&
      remote.data &&
      (remote.data.ok === true || remote.data.connected === false)
    ) {
      remoteDisconnected = true;
    } else {
      remoteError = remote.message || 'XADIK disconnect endpoint did not confirm disconnect.';
    }
  }

  await revokeXadikStoredKey(env, bucket, fetchImpl);
  const nowIso = new Date().toISOString();
  const saved = await writeXadikHandshakeState(
    env,
    bucket,
    {
      ...current,
      widgetEnabled: false,
      xadikConfirmed: false,
      remoteStatus: 'disconnected',
      apiKeyConfigured: false,
      apiKeyLast4: '',
      healthChecked: false,
      permissionsChecked: false,
      lastCheckedAt: nowIso,
      lastSyncedAt: remoteDisconnected ? nowIso : current.lastSyncedAt,
      lastDisconnectedAt: nowIso,
      lastError: remoteError,
      lastErrorCode: remoteError ? 'xadik_remote_disconnect_unconfirmed' : '',
    },
    fetchImpl
  );

  return {
    ok: true,
    status: 200,
    remoteDisconnected,
    remoteError,
    state: saved.state,
    message: remoteDisconnected
      ? 'Disconnected on both KenaX BD and XADIK AI.'
      : remoteError
        ? `Disconnected locally and revoked key. XADIK remote notice: ${remoteError}`
        : 'Disconnected locally and revoked store handshake key.',
  };
}

/**
 * Push a single per-store sync event to XADIK AI when (and ONLY when) XADIK is
 * confirmed connected in TEST. Never leaks secrets and never throws.
 */
export async function pushXadikSyncEvent({
  env,
  targetEnv,
  kind,
  payload,
  decryptSecret,
  fetchImpl = fetch,
}) {
  const bucket = resolveBucket(targetEnv);
  if (bucket !== 'test') {
    return { ok: false, synced: false, skipped: true, reason: 'xadik_sync_test_only' };
  }
  const state = await readXadikHandshakeState(env, bucket, fetchImpl);
  if (!state.connected || !state.widgetId) {
    return { ok: false, synced: false, skipped: true, reason: 'xadik_not_connected' };
  }
  const endpoints = resolveXadikEndpoints(env, bucket);
  if (!endpoints.ok) {
    return { ok: false, synced: false, skipped: true, reason: endpoints.error };
  }
  const urlMap = {
    message: endpoints.syncMessageUrl,
    settings: endpoints.syncSettingsUrl,
    templates: endpoints.syncTemplatesUrl,
    memory: endpoints.syncMemoryUrl,
    knowledge: endpoints.syncKnowledgeUrl,
    order: endpoints.syncOrderUrl,
  };
  const targetUrl = urlMap[String(kind || '').toLowerCase()];
  if (!targetUrl) {
    return { ok: false, synced: false, skipped: true, reason: 'invalid_sync_kind' };
  }
  const urlCheck = validateXadikRemoteUrl(targetUrl, env);
  if (!urlCheck.ok) {
    return { ok: false, synced: false, skipped: true, reason: urlCheck.error };
  }
  const secret = await readDecryptedXadikApiKey(env, bucket, decryptSecret, fetchImpl);
  if (!secret.ok || !secret.apiKey) {
    return { ok: false, synced: false, skipped: true, reason: 'handshake_key_missing' };
  }

  const remote = await fetchJsonStrict(
    fetchImpl,
    urlCheck.url,
    {
      method: 'POST',
      headers: buildXadikHeaders(env, secret.apiKey, true),
      body: JSON.stringify({
        environment: 'test',
        widgetId: state.widgetId,
        storeId: state.widgetId,
        storeBaseUrl: endpoints.storeBaseUrl,
        workerBaseUrl: endpoints.workerBaseUrl,
        source: 'kenax',
        timestamp: new Date().toISOString(),
        ...payload,
      }),
    },
    secret.apiKey
  );

  if (!remote.ok) {
    return {
      ok: false,
      synced: false,
      error: remote.code,
      message: remote.message,
    };
  }
  return {
    ok: true,
    synced: true,
    error: null,
    data: remote.data,
  };
}

