/**
 * KenaX BD — Cloudflare Worker `kenax-bd` Admin, Meta CAPI & Courier API Routes
 *
 * Uses Web Crypto API (AES-256-GCM + SHA-256) with server-side Worker secrets:
 *   - INTEGRATIONS_ENCRYPTION_KEY (32-byte hex/base64 or >=16-char passphrase secret)
 *   - STEADFAST_API_KEY / STEADFAST_SECRET_KEY (optional Worker secrets for fraud check)
 *   - META_CAPI_ACCESS_TOKEN / META_PIXEL_ID (optional Worker secrets for CAPI fallback)
 *   - ADMIN_API_TOKEN (optional Worker secret for static bearer auth when calling Worker admin routes)
 *   - STAFF_AUTH_TOKEN_SECRET (optional >=32-char secret matching Express server HMAC staff tokens)
 *   - ADMIN_EMAILS (optional comma-separated admin email allowlist; defaults to sadikrtx3060@gmail.com)
 *   - FIREBASE_PROJECT_ID (optional extra allowed Firebase project ID alongside test+prod)
 *   - INTEGRATIONS_KV (optional KV namespace binding for persisting encrypted secrets & dedup keys)
 *
 * Routes handled:
 *   GET    /api/meta/status
 *   POST   /api/meta/events
 *   POST   /api/meta/test-event
 *   GET    /api/meta/logs
 *   DELETE /api/meta/logs
 *   GET    /api/analytics/events
 *   POST   /api/analytics/events
 *   POST   /api/admin/integrations/meta_ads/capi-token
 *   POST   /api/admin/integrations/meta_ads/capi-event
 *   POST   /api/admin/integrations/pathao/connect
 *   POST   /api/admin/integrations/steadfast/connect
 *   DELETE /api/admin/integrations/:id/revoke-key
 *   POST   /api/courier/check-fraud
 */

import { handleAiAndChatRoutes, readXadikWidgetConfig, buildConnectedAiBrains, transcribeVoiceWithGemini, recognizeProductPhotoWithGemini } from './ai-chat-routes.js';
import { handleMessengerRoutes, messengerSummaryEntry } from './messenger-routes.js';

const DEFAULT_META_PIXEL_ID = '1860090335274653';
const RETIRED_META_PIXEL_IDS = new Set(['666689477545450']);
const META_GRAPH_VERSION = 'v20.0';
const ENC_PREFIX = 'enc:v1:';
const DEDUP_TTL_SECONDS = 24 * 60 * 60;
const META_LOGS_MAX = 100;
const ANALYTICS_EVENTS_MAX = 1200;

const ALLOWED_ORIGINS = new Set([
  'https://kenaxbd.web.app',  'https://kena-x-bd.vercel.app',
  'https://kenaxbd.firebaseapp.com',
  'https://gen-lang-client-0077501500.web.app',
  'https://gen-lang-client-0077501500.firebaseapp.com',
  'https://kenaxbd.com',
  'https://www.kenaxbd.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

const ALLOWED_PATHAO_HOSTS = new Set([
  'api-hermes.pathao.com',
  'courier-api-sandbox.pathao.com',
]);

const ALLOWED_STEADFAST_HOSTS = new Set([
  'portal.packzy.com',
]);

const inMemoryDedup = new Map();
const inMemoryMetaLogs = { test: [], production: [] };
const inMemoryAnalyticsEvents = { test: [], production: [] };
const META_SECRET_CACHE_TTL_MS = 120 * 1000;
const inMemoryMetaSecret = { test: null, production: null };
const inMemoryMetaMeta = { test: null, production: null };

function readCachedMetaMeta(targetEnv) {
  const entry = inMemoryMetaMeta[targetEnv];
  if (!entry || !entry.meta) return null;
  if (Date.now() - entry.savedAt > META_SECRET_CACHE_TTL_MS) {
    inMemoryMetaMeta[targetEnv] = null;
    return null;
  }
  return entry.meta;
}

function readCachedMetaSecret(targetEnv) {
  const entry = inMemoryMetaSecret[targetEnv];
  if (!entry || !entry.encrypted) return null;
  if (Date.now() - entry.savedAt > META_SECRET_CACHE_TTL_MS) {
    inMemoryMetaSecret[targetEnv] = null;
    return null;
  }
  return entry.encrypted;
}

export function buildCorsHeaders(request, env = {}) {
  const origin = (request && request.headers && request.headers.get('Origin')) || '';
  const extraAllowed = new Set(
    String((env && env.ALLOWED_ORIGINS) || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const isAllowed =
    origin &&
    (ALLOWED_ORIGINS.has(origin) ||
      extraAllowed.has(origin) ||
      /^https:\/\/ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9.-]+\.run\.app$/i.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin));
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Authorization, Accept, Cache-Control, Pragma, X-Requested-With, X-App-Env, X-Environment, X-KenaX-Env, X-Admin-Token, X-Admin-Session, X-Admin-Email, X-Admin-Uid, X-Staff-Token, X-Firebase-Auth' + (((request && request.headers && request.headers.get('Access-Control-Request-Headers')) || '').split(',').map((h) => h.trim()).filter((h) => h && !['content-type','authorization','accept','cache-control','pragma','x-requested-with','x-app-env','x-environment','x-kenax-env','x-admin-token','x-admin-session','x-admin-email','x-admin-uid','x-staff-token','x-firebase-auth'].includes(h.toLowerCase())).map((h) => ', ' + h).join('')),
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
    Vary: 'Origin, Access-Control-Request-Headers',
  };
  if (isAllowed) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(payload, status, request, env = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...buildCorsHeaders(request, env),
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function maskLast4(val) {
  const s = String(val || '').trim();
  return s.length <= 4 ? s : s.slice(-4);
}

function redactSecret(text, secret) {
  let out = String(text || '');
  if (secret && String(secret).length >= 6) {
    out = out.split(String(secret)).join('[REDACTED]');
  }
  out = out.replace(/EAA[A-Za-z0-9_-]{12,}/g, '[REDACTED_TOKEN]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return out;
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function sha256Hex(value) {
  const clean = String(value || '').trim().toLowerCase();
  if (!clean) return '';
  const data = new TextEncoder().encode(clean);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKey(rawKey) {
  const raw = String(rawKey || '').trim();
  if (!raw) return null;
  let keyBytes = null;
  if (/^[0-9a-f]{64}$/i.test(raw)) {
    keyBytes = hexToBytes(raw);
  } else {
    try {
      const candidate = base64ToBytes(raw);
      if (candidate.length === 32) keyBytes = candidate;
    } catch {
      // ignore invalid base64
    }
  }
  if (!keyBytes) {
    if (raw.length < 16) return null;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    keyBytes = new Uint8Array(digest);
  }
  return crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptSecret(plaintext, rawEnvKey) {
  const key = await deriveAesKey(rawEnvKey);
  if (!key) {
    const err = new Error('Worker secret INTEGRATIONS_ENCRYPTION_KEY is not configured.');
    err.statusCode = 503;
    throw err;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(String(plaintext));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded));
  return `${ENC_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(ct)}`;
}

async function decryptSecret(stored, rawEnvKey) {
  const s = String(stored || '');
  if (!s.startsWith(ENC_PREFIX)) return '';
  const key = await deriveAesKey(rawEnvKey);
  if (!key) return '';
  const [ivB64, ctB64] = s.slice(ENC_PREFIX.length).split(':');
  if (!ivB64 || !ctB64) return '';
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
    key,
    base64ToBytes(ctB64)
  );
  return new TextDecoder().decode(plain);
}

function validateAllowedBaseUrl(rawUrl, defaultUrl, allowedHosts, providerName) {
  const candidate = String(rawUrl || defaultUrl || '').trim().replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: `${providerName} Base URL সঠিক নয়।` };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: `${providerName} Base URL অবশ্যই https:// হতে হবে।` };
  }
  const host = parsed.hostname.toLowerCase();
  if (!allowedHosts.has(host)) {
    return { ok: false, error: `অননুমোদিত ${providerName} হোস্ট (${host}) ব্লক করা হয়েছে।` };
  }
  return { ok: true, url: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}` };
}

function normalizePhoneForMeta(phone) {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('880') && digits.length >= 12) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;
  return digits;
}

function normalizeBdPhone(phone) {
  const raw = String(phone || '').replace(/[^0-9]/g, '');
  if (raw.startsWith('880') && raw.length === 13) return `0${raw.slice(3)}`;
  if (raw.length === 10 && raw.startsWith('1')) return `0${raw}`;
  return raw;
}

function safePixelId(candidate) {
  const clean = String(candidate || '').trim();
  if (clean && /^\d{8,20}$/.test(clean) && !RETIRED_META_PIXEL_IDS.has(clean)) return clean;
  return DEFAULT_META_PIXEL_ID;
}

const DEFAULT_ALLOWED_FIREBASE_PROJECTS = Object.freeze([
  'gen-lang-client-0077501500', // TEST Firebase project
  'kenaxbd', // PRODUCTION Firebase project
]);
const DEFAULT_ADMIN_EMAILS = Object.freeze(['sadikrtx3060@gmail.com']);
const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const FIREBASE_JWKS_DEFAULT_TTL_MS = 60 * 60 * 1000;
const FIREBASE_JWKS_MAX_TTL_MS = 6 * 60 * 60 * 1000;
const FIREBASE_JWKS_MIN_REFRESH_GAP_MS = 30 * 1000;
const CLOCK_SKEW_SECONDS = 300;
const ADMIN_ROLE_SET = new Set(['super_admin', 'admin']);

let firebaseJwksCache = {
  keysByKid: null,
  expiresAtMs: 0,
  lastFetchedAtMs: 0,
};

function base64UrlToBytes(input) {
  const clean = String(input || '').replace(/-/g, '+').replace(/_/g, '/');
  if (!clean || /[^A-Za-z0-9+/=]/.test(clean)) return null;
  const padLen = (4 - (clean.length % 4)) % 4;
  try {
    return base64ToBytes(clean + '='.repeat(padLen));
  } catch {
    return null;
  }
}

function decodeBase64UrlJson(segment) {
  const bytes = base64UrlToBytes(segment);
  if (!bytes) return null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function timingSafeEqualStrings(aStr, bStr) {
  const a = new TextEncoder().encode(String(aStr || ''));
  const b = new TextEncoder().encode(String(bStr || ''));
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function getAllowedFirebaseProjects(env) {
  const set = new Set(DEFAULT_ALLOWED_FIREBASE_PROJECTS);
  const envProj = String((env && env.FIREBASE_PROJECT_ID) || '').trim();
  if (envProj) set.add(envProj);
  const extraList = String((env && env.FIREBASE_PROJECT_IDS) || '').trim();
  if (extraList) {
    for (const item of extraList.split(',')) {
      const clean = item.trim();
      if (clean) set.add(clean);
    }
  }
  return set;
}

function getAllowedAdminEmails(env) {
  const set = new Set(DEFAULT_ADMIN_EMAILS);
  const extra = String((env && env.ADMIN_EMAILS) || '').trim();
  if (extra) {
    for (const item of extra.split(',')) {
      const clean = item.trim().toLowerCase();
      if (clean) set.add(clean);
    }
  }
  return set;
}

function parseCacheControlMaxAgeMs(headerVal) {
  const m = String(headerVal || '').match(/max-age\s*=\s*(\d+)/i);
  if (!m) return FIREBASE_JWKS_DEFAULT_TTL_MS;
  const sec = Number.parseInt(m[1], 10);
  if (!Number.isFinite(sec) || sec <= 0) return FIREBASE_JWKS_DEFAULT_TTL_MS;
  return Math.min(Math.max(sec * 1000, 60 * 1000), FIREBASE_JWKS_MAX_TTL_MS);
}

async function fetchFirebaseJwksMap(forceRefresh, fetchImpl) {
  const now = Date.now();
  if (
    !forceRefresh &&
    firebaseJwksCache.keysByKid &&
    now < firebaseJwksCache.expiresAtMs
  ) {
    return firebaseJwksCache.keysByKid;
  }
  if (
    forceRefresh &&
    firebaseJwksCache.keysByKid &&
    now - firebaseJwksCache.lastFetchedAtMs < FIREBASE_JWKS_MIN_REFRESH_GAP_MS
  ) {
    return firebaseJwksCache.keysByKid;
  }
  const jwksRes = await fetchImpl(FIREBASE_JWKS_URL, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!jwksRes || !jwksRes.ok) {
    throw new Error(`jwks_fetch_failed_${jwksRes ? jwksRes.status : 0}`);
  }
  const jwksJson = await jwksRes.json().catch(() => null);
  const list = jwksJson && Array.isArray(jwksJson.keys) ? jwksJson.keys : [];
  const map = new Map();
  for (const jwk of list) {
    if (jwk && typeof jwk.kid === 'string' && jwk.kty === 'RSA') {
      map.set(jwk.kid, jwk);
    }
  }
  if (map.size === 0) {
    throw new Error('jwks_empty');
  }
  const ttlMs = parseCacheControlMaxAgeMs(
    jwksRes.headers && typeof jwksRes.headers.get === 'function'
      ? jwksRes.headers.get('Cache-Control')
      : ''
  );
  firebaseJwksCache = {
    keysByKid: map,
    expiresAtMs: now + ttlMs,
    lastFetchedAtMs: now,
  };
  return map;
}

async function verifyFirebaseIdToken(token, env, fetchImpl) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed_jwt' };
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);
  if (!header || !payload) return { ok: false, reason: 'invalid_jwt_encoding' };
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    return { ok: false, reason: 'unsupported_jwt_alg' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  if (!Number.isFinite(exp) || exp <= nowSec) {
    return { ok: false, reason: 'token_expired' };
  }
  if (!Number.isFinite(iat) || iat > nowSec + CLOCK_SKEW_SECONDS) {
    return { ok: false, reason: 'invalid_iat' };
  }
  if (payload.auth_time !== undefined) {
    const authTime = Number(payload.auth_time);
    if (!Number.isFinite(authTime) || authTime > nowSec + CLOCK_SKEW_SECONDS) {
      return { ok: false, reason: 'invalid_auth_time' };
    }
  }

  const allowedProjects = getAllowedFirebaseProjects(env);
  const aud = String(payload.aud || '').trim();
  const iss = String(payload.iss || '').trim();
  if (!aud || !allowedProjects.has(aud)) {
    return { ok: false, reason: 'invalid_audience' };
  }
  if (iss !== `https://securetoken.google.com/${aud}`) {
    return { ok: false, reason: 'invalid_issuer' };
  }
  const sub = String(payload.sub || '').trim();
  if (!sub || sub.length > 128) {
    return { ok: false, reason: 'invalid_subject' };
  }

  let keysMap;
  try {
    keysMap = await fetchFirebaseJwksMap(false, fetchImpl);
  } catch {
    return { ok: false, reason: 'jwks_unavailable' };
  }
  let jwk = keysMap.get(header.kid);
  if (!jwk) {
    try {
      keysMap = await fetchFirebaseJwksMap(true, fetchImpl);
      jwk = keysMap.get(header.kid);
    } catch {
      return { ok: false, reason: 'jwks_unavailable' };
    }
  }
  if (!jwk) {
    return { ok: false, reason: 'unknown_kid' };
  }

  const sigBytes = base64UrlToBytes(sigB64);
  if (!sigBytes || sigBytes.length === 0) {
    return { ok: false, reason: 'invalid_signature_encoding' };
  }

  let validSig = false;
  try {
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    validSig = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      sigBytes,
      signingInput
    );
  } catch {
    return { ok: false, reason: 'signature_verify_error' };
  }
  if (!validSig) {
    return { ok: false, reason: 'invalid_signature' };
  }

  const emailLower = String(payload.email || '').trim().toLowerCase();
  const emailVerified = payload.email_verified === true;
  const roleLower = String(payload.role || '').trim().toLowerCase();
  const allowedEmails = getAllowedAdminEmails(env);
  const isAdmin =
    (emailVerified && Boolean(emailLower) && allowedEmails.has(emailLower)) ||
    payload.admin === true ||
    ADMIN_ROLE_SET.has(roleLower);

  if (!isAdmin) {
    return { ok: false, reason: 'forbidden_not_admin' };
  }
  return { ok: true, method: 'firebase_jwt', email: emailLower || undefined, uid: sub, projectId: aud };
}

async function verifyHmacStaffToken(token, env) {
  const secret = String((env && env.STAFF_AUTH_TOKEN_SECRET) || '').trim();
  if (secret.length < 32) return { ok: false, reason: 'staff_secret_not_configured' };

  const parts = String(token || '').split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed_staff_jwt' };
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);
  if (!header || !payload) return { ok: false, reason: 'invalid_staff_jwt_encoding' };
  if (header.alg !== 'HS256') return { ok: false, reason: 'unsupported_staff_alg' };
  if (payload.iss !== 'kenaxbd-staff-auth' || !payload.sub) {
    return { ok: false, reason: 'invalid_staff_issuer' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = Number(payload.exp);
  if (!Number.isFinite(exp) || exp <= nowSec) {
    return { ok: false, reason: 'staff_token_expired' };
  }

  const sigBytes = base64UrlToBytes(sigB64);
  if (!sigBytes || sigBytes.length === 0) {
    return { ok: false, reason: 'invalid_staff_sig_encoding' };
  }
  let validSig = false;
  try {
    const hmacKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    validSig = await crypto.subtle.verify(
      'HMAC',
      hmacKey,
      sigBytes,
      new TextEncoder().encode(`${headerB64}.${payloadB64}`)
    );
  } catch {
    return { ok: false, reason: 'staff_sig_verify_error' };
  }
  if (!validSig) {
    return { ok: false, reason: 'invalid_staff_signature' };
  }

  const roleLower = String(payload.role || '').trim().toLowerCase();
  const emailLower = String(payload.email || '').trim().toLowerCase();
  const allowedEmails = getAllowedAdminEmails(env);
  if (!ADMIN_ROLE_SET.has(roleLower) && !(emailLower && allowedEmails.has(emailLower))) {
    return { ok: false, reason: 'forbidden_staff_role' };
  }
  return { ok: true, method: 'hmac_staff_jwt', email: emailLower || undefined, staffId: String(payload.sub) };
}

async function authorizeAdminRequest(request, env, fetchImpl = fetch) {
  const auth = String(request.headers.get('Authorization') || '').trim();
  if (!/^Bearer\s+/i.test(auth)) {
    return { ok: false, reason: 'missing_bearer' };
  }
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (token.length < 20) {
    return { ok: false, reason: 'token_too_short' };
  }

  // 1. Static ADMIN_API_TOKEN (constant-time match)
  const configuredToken = String((env && env.ADMIN_API_TOKEN) || '').trim();
  if (configuredToken && timingSafeEqualStrings(token, configuredToken)) {
    return { ok: true, method: 'static_admin_token' };
  }

  // 2. Signed JWT (Firebase Auth RS256 ID token via JWKS, or HMAC-SHA256 staff token)
  const parts = token.split('.');
  if (parts.length === 3) {
    const header = decodeBase64UrlJson(parts[0]);
    if (header && header.alg === 'RS256') {
      return verifyFirebaseIdToken(token, env, fetchImpl);
    }
    if (header && header.alg === 'HS256') {
      return verifyHmacStaffToken(token, env);
    }
    return { ok: false, reason: 'unsupported_jwt_alg' };
  }

  return { ok: false, reason: 'invalid_credentials' };
}

async function isAuthorizedAdmin(request, env, fetchImpl = fetch) {
  const result = await authorizeAdminRequest(request, env, fetchImpl);
  return result.ok === true;
}

export function _resetFirebaseJwksCacheForTests() {
  firebaseJwksCache = {
    keysByKid: null,
    expiresAtMs: 0,
    lastFetchedAtMs: 0,
  };
}

function isSha256Hex(value) {
  return /^[0-9a-f]{64}$/i.test(String(value || '').trim());
}

function isMemoryDeduped(key) {
  const now = Date.now();
  const exp = inMemoryDedup.get(key);
  if (exp && exp > now) return true;
  if (inMemoryDedup.size > 2000) {
    for (const [k, v] of inMemoryDedup.entries()) {
      if (v <= now) inMemoryDedup.delete(k);
    }
  }
  return false;
}

function markMemoryDedup(key) {
  inMemoryDedup.set(key, Date.now() + DEDUP_TTL_SECONDS * 1000);
}

async function appendWorkerMetaLog(env, targetEnv, entry) {
  const bucketKey = targetEnv === 'production' ? 'production' : 'test';
  const memList = inMemoryMetaLogs[bucketKey];
  memList.unshift(entry);
  if (memList.length > META_LOGS_MAX) memList.length = META_LOGS_MAX;

  if (env && env.INTEGRATIONS_KV) {
    const kvKey = `${bucketKey}:meta_event_logs`;
    try {
      const existing = await env.INTEGRATIONS_KV.get(kvKey, { type: 'json' }).catch(() => null);
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, META_LOGS_MAX);
      await env.INTEGRATIONS_KV.put(kvKey, JSON.stringify(next));
    } catch {
      // ignore KV write errors cleanly
    }
  }
}

async function readWorkerMetaLogs(env, targetEnv) {
  const bucketKey = targetEnv === 'production' ? 'production' : 'test';
  const memList = inMemoryMetaLogs[bucketKey] || [];
  if (env && env.INTEGRATIONS_KV) {
    try {
      const fromKv = await env.INTEGRATIONS_KV.get(`${bucketKey}:meta_event_logs`, { type: 'json' }).catch(() => null);
      if (Array.isArray(fromKv)) {
        const seen = new Set();
        const combined = [];
        for (const item of [...memList, ...fromKv]) {
          if (!item || !item.id || seen.has(item.id)) continue;
          seen.add(item.id);
          combined.push(item);
        }
        return combined.slice(0, META_LOGS_MAX);
      }
    } catch {
      // fall through to memory list
    }
  }
  return memList.slice(0, META_LOGS_MAX);
}

async function clearWorkerMetaLogs(env, targetEnv) {
  const bucketKey = targetEnv === 'production' ? 'production' : 'test';
  inMemoryMetaLogs[bucketKey] = [];
  if (env && env.INTEGRATIONS_KV) {
    try {
      await env.INTEGRATIONS_KV.delete(`${bucketKey}:meta_event_logs`);
    } catch {}
  }
}

function normalizeWorkerMetaCustomData(rawInput) {
  const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
  const out = { ...input, currency: 'BDT' };
  if (input.value !== undefined && input.value !== null && input.value !== '') {
    const numVal = Number(input.value);
    if (Number.isFinite(numVal) && numVal >= 0) {
      out.value = Math.round(numVal * 100) / 100;
    }
  }
  if (Array.isArray(input.contents)) {
    const cleanContents = input.contents
      .map((c) => {
        if (!c || typeof c !== 'object') return null;
        const id = String(c.id || c.sku || c.productId || '').trim();
        if (!id) return null;
        return {
          id,
          quantity: Math.max(1, Number(c.quantity) || 1),
          ...(c.item_price !== undefined ? { item_price: Number(c.item_price) || 0 } : {}),
        };
      })
      .filter(Boolean);
    if (cleanContents.length > 0) {
      out.contents = cleanContents;
    }
  }
  if (Array.isArray(input.content_ids)) {
    const cleanIds = input.content_ids.map((id) => String(id || '').trim()).filter(Boolean);
    if (cleanIds.length > 0) {
      out.content_ids = cleanIds;
    }
  } else if (Array.isArray(out.contents) && out.contents.length > 0) {
    out.content_ids = out.contents.map((c) => c.id);
  }
  if (Array.isArray(out.content_ids) && out.content_ids.length > 0 && !out.content_type) {
    out.content_type = 'product';
  }
  if (input.order_id) {
    out.order_id = String(input.order_id).trim();
  }
  return out;
}

const ALLOWED_META_CAPI_EVENTS = new Set([
  'PageView',
  'ViewContent',
  'AddToCart',
  'InitiateCheckout',
  'Purchase',
  'Search',
  'Contact',
  'CompleteRegistration',
]);

function sanitizeEventSourceUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return undefined;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    // ignore invalid URL
  }
  return undefined;
}

function sanitizeTestEventCode(rawCode) {
  const clean = String(rawCode || '').trim();
  return /^[A-Za-z0-9_-]{3,64}$/.test(clean) ? clean : undefined;
}

function extractSha256List(rawVal) {
  const arr = Array.isArray(rawVal) ? rawVal : rawVal !== undefined && rawVal !== null ? [rawVal] : [];
  const hashes = arr
    .map((v) => String(v || '').trim().toLowerCase())
    .filter((v) => isSha256Hex(v));
  return hashes.length > 0 ? hashes : null;
}

async function buildWorkerMetaUserData(userInput, request) {
  const input = userInput && typeof userInput === 'object' ? userInput : {};
  const userData = {};

  const preHashedEm = extractSha256List(input.em);
  if (preHashedEm) {
    userData.em = preHashedEm;
  } else {
    const rawEmail = Array.isArray(input.em) ? input.em[0] : input.em ?? input.email;
    if (rawEmail) {
      const cleanEmail = String(rawEmail).trim().toLowerCase();
      if (cleanEmail) {
        userData.em = [isSha256Hex(cleanEmail) ? cleanEmail : await sha256Hex(cleanEmail)];
      }
    }
  }

  const preHashedPh = extractSha256List(input.ph);
  if (preHashedPh) {
    userData.ph = preHashedPh;
  } else {
    const rawPhoneVal = Array.isArray(input.ph) ? input.ph[0] : input.ph ?? input.phone;
    if (rawPhoneVal) {
      const rawPhone = String(rawPhoneVal).trim();
      if (isSha256Hex(rawPhone)) {
        userData.ph = [rawPhone.toLowerCase()];
      } else {
        const normalizedPh = normalizePhoneForMeta(rawPhone);
        if (normalizedPh.length >= 10) {
          userData.ph = [await sha256Hex(normalizedPh)];
        }
      }
    }
  }

  const preHashedFn = extractSha256List(input.fn);
  const preHashedLn = extractSha256List(input.ln);
  if (preHashedFn) userData.fn = preHashedFn;
  if (preHashedLn) userData.ln = preHashedLn;
  if (!userData.fn && input.fn && typeof input.fn === 'string') {
    const cleanFn = input.fn.trim().toLowerCase();
    if (cleanFn) userData.fn = [await sha256Hex(cleanFn)];
  }
  if (!userData.ln && input.ln && typeof input.ln === 'string') {
    const cleanLn = input.ln.trim().toLowerCase();
    if (cleanLn) userData.ln = [await sha256Hex(cleanLn)];
  }
  if (!userData.fn && input.name) {
    const cleanName = String(input.name).trim().toLowerCase().replace(/\s+/g, ' ');
    if (cleanName) {
      const parts = cleanName.split(' ');
      if (parts[0]) userData.fn = [await sha256Hex(parts[0])];
      if (!userData.ln && parts.length > 1) userData.ln = [await sha256Hex(parts.slice(1).join(' '))];
    }
  }

  const preHashedCt = extractSha256List(input.ct);
  if (preHashedCt) {
    userData.ct = preHashedCt;
  } else {
    const rawCity = Array.isArray(input.ct) ? input.ct[0] : input.ct ?? input.city;
    if (rawCity) {
      const cleanCity = String(rawCity).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      if (cleanCity) {
        userData.ct = [isSha256Hex(cleanCity) ? cleanCity : await sha256Hex(cleanCity)];
      }
    }
  }

  const preHashedCountry = extractSha256List(input.country);
  if (preHashedCountry) {
    userData.country = preHashedCountry;
  } else if (typeof input.country === 'string' && input.country.trim()) {
    userData.country = [await sha256Hex(input.country.trim().toLowerCase().slice(0, 2))];
  } else if (userData.em || userData.ph || userData.fn || userData.ct) {
    userData.country = [await sha256Hex('bd')];
  }

  if (input.fbp) userData.fbp = String(input.fbp).slice(0, 200);
  if (input.fbc) userData.fbc = String(input.fbc).slice(0, 200);

  const preHashedExt = extractSha256List(input.external_id);
  if (preHashedExt) {
    userData.external_id = preHashedExt;
  } else {
    const rawExt = Array.isArray(input.external_id)
      ? input.external_id[0]
      : input.external_id ?? input.externalId;
    if (rawExt) {
      const cleanExt = String(rawExt).trim();
      if (cleanExt) {
        userData.external_id = [isSha256Hex(cleanExt) ? cleanExt.toLowerCase() : await sha256Hex(cleanExt)];
      }
    }
  }

  const ip = request.headers.get('CF-Connecting-IP') || input.clientIp;
  const ua = request.headers.get('User-Agent') || input.clientUserAgent;
  if (ip) userData.client_ip_address = String(ip);
  if (ua) userData.client_user_agent = String(ua);

  return userData;
}

const VALID_ANALYTICS_PLATFORMS = new Set(['meta', 'tiktok', 'google']);
const VALID_ANALYTICS_EVENTS = new Set([
  'PageView',
  'ViewContent',
  'AddToCart',
  'InitiateCheckout',
  'Purchase',
  'Search',
  'Contact',
]);

function sanitizeWorkerAnalyticsEvent(raw, envName) {
  if (!raw || typeof raw !== 'object') return null;
  const platform = String(raw.platform || '').trim().toLowerCase();
  const eventName = String(raw.eventName || '').trim();
  if (!VALID_ANALYTICS_PLATFORMS.has(platform) || !VALID_ANALYTICS_EVENTS.has(eventName)) return null;
  const rawTs = typeof raw.timestamp === 'string' ? Date.parse(raw.timestamp) : NaN;
  const timestamp = Number.isFinite(rawTs) ? new Date(rawTs).toISOString() : new Date().toISOString();
  const eventId = String(raw.eventId || `${platform}_${eventName}_${Date.now()}`).trim().slice(0, 120);
  const valNum = Number(raw.value);
  const value = Number.isFinite(valNum) && valNum > 0 ? Math.round(valNum * 100) / 100 : undefined;
  const qtyNum = Number(raw.quantity);
  const quantity = Number.isFinite(qtyNum) && qtyNum > 0 ? Math.floor(qtyNum) : undefined;
  const items = Array.isArray(raw.items)
    ? raw.items
        .slice(0, 30)
        .map((it) => {
          const id = String(it?.id || '').trim().slice(0, 100);
          if (!id) return null;
          return {
            id,
            ...(it?.name ? { name: String(it.name).trim().slice(0, 140) } : {}),
            quantity: Math.max(1, Math.floor(Number(it?.quantity) || 1)),
            ...(Number(it?.price) > 0 ? { price: Number(it.price) } : {}),
          };
        })
        .filter(Boolean)
    : undefined;
  const productIds = Array.isArray(raw.productIds)
    ? raw.productIds.map((p) => String(p || '').trim().slice(0, 100)).filter(Boolean).slice(0, 30)
    : undefined;

  return {
    eventId,
    platform,
    eventName,
    timestamp,
    visitorId: String(raw.visitorId || 'anon_unknown').trim().slice(0, 64),
    device: ['mobile', 'desktop', 'tablet'].includes(String(raw.device || '').toLowerCase())
      ? String(raw.device).toLowerCase()
      : 'desktop',
    source: ['Facebook', 'Instagram', 'TikTok', 'Google / YouTube', 'Direct', 'Other'].includes(String(raw.source || ''))
      ? String(raw.source)
      : 'Direct',
    ...(raw.sourceRaw ? { sourceRaw: String(raw.sourceRaw).trim().slice(0, 60) } : {}),
    ...(raw.productId ? { productId: String(raw.productId).trim().slice(0, 100) } : {}),
    ...(raw.productName ? { productName: String(raw.productName).trim().slice(0, 140) } : {}),
    ...(productIds && productIds.length > 0 ? { productIds } : {}),
    ...(items && items.length > 0 ? { items } : {}),
    ...(raw.landingPageSlug ? { landingPageSlug: String(raw.landingPageSlug).trim().toLowerCase().slice(0, 120) } : {}),
    ...(value !== undefined ? { value } : {}),
    ...(quantity !== undefined ? { quantity } : {}),
    currency: 'BDT',
    env: envName,
    isTest: envName === 'test',
  };
}

async function safeReadJson(request) {
  try {
    const buf = await request.arrayBuffer();
    if (!buf || buf.byteLength === 0) return { ok: false, data: null };
    const text = new TextDecoder('utf-8').decode(buf);
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, data: null };
  }
}

const inMemorySteadfast = { secret: null, meta: null }; const inMemoryPathao = { secret: null, meta: null }; const inMemoryXadikWidget = { test: null, production: null }; async function persistPathaoConnection(env, targetEnv, creds) { const connectedAt = new Date().toISOString(); const meta = { status: 'connected', connectedAt, lastTestedAt: connectedAt, storeId: creds.storeId || '', username: creds.username || '', clientIdLast4: maskLast4(creds.clientId || ''), baseUrl: creds.baseUrl || '' }; inMemoryPathao.meta = meta; try { const encrypted = await encryptSecret(JSON.stringify(creds), env.INTEGRATIONS_ENCRYPTION_KEY); inMemoryPathao.secret = encrypted; if (env && env.INTEGRATIONS_KV) { await env.INTEGRATIONS_KV.put(`${targetEnv}:pathao_secret`, encrypted); await env.INTEGRATIONS_KV.put(`${targetEnv}:pathao_meta`, JSON.stringify(meta)); } } catch (e) { /* meta still records PASS */ } return connectedAt; } async function loadStoredPathaoCredentials(env, targetEnv) { try { let encrypted = inMemoryPathao.secret || null; if (!encrypted && env && env.INTEGRATIONS_KV) { encrypted = (await env.INTEGRATIONS_KV.get(`${targetEnv}:pathao_secret`).catch(() => null)) || (targetEnv === 'test' ? await env.INTEGRATIONS_KV.get('pathao_secret').catch(() => null) : null); } if (!encrypted || !env || !env.INTEGRATIONS_ENCRYPTION_KEY) return null; const parsed = JSON.parse(await decryptSecret(encrypted, env.INTEGRATIONS_ENCRYPTION_KEY)); if (!parsed || !parsed.clientId || !parsed.clientSecret || !parsed.username || !parsed.password) return null; inMemoryPathao.secret = encrypted; return { ...parsed, source: 'stored' }; } catch { return null; } } function pickSteadfastValue(body, keys) { const sources = [body?.secrets, body?.publicConfig, body?.config, body?.credentials, body]; for (const source of sources) { if (!source || typeof source !== 'object') continue; for (const key of keys) { const value = typeof source[key] === 'string' ? source[key].trim() : ''; if (value) return value; } } return ''; } function parseSteadfastCredentials(body) { const apiKey = pickSteadfastValue(body, ['apiKey', 'steadfastApiKey', 'api_key', 'Api-Key', 'x-api-key']); const secretKey = pickSteadfastValue(body, ['secretKey', 'steadfastSecretKey', 'secret_key', 'Secret-Key', 'x-secret-key']); const rawBaseUrl = pickSteadfastValue(body, ['baseUrl', 'steadfastBaseUrl', 'base_url']).replace(/\/+$/, '').replace(/\/api\/v1$/i, ''); const baseCheck = validateAllowedBaseUrl(rawBaseUrl, 'https://portal.packzy.com', ALLOWED_STEADFAST_HOSTS, 'Steadfast'); if (!baseCheck.ok) return { apiKey, secretKey, baseUrl: '', error: 'invalid_steadfast_base_url' }; return { apiKey, secretKey, baseUrl: baseCheck.url, error: '' }; } async function loadStoredSteadfastCredentials(env, targetEnv) { if (inMemorySteadfast.secret && inMemorySteadfast.meta?.targetEnv === targetEnv && inMemorySteadfast.meta?.enabled !== false) return { ...inMemorySteadfast.secret, baseUrl: inMemorySteadfast.meta.baseUrl || 'https://portal.packzy.com', source: 'stored' }; if (!env || !env.INTEGRATIONS_KV || !env.INTEGRATIONS_ENCRYPTION_KEY) return null; try { const prefix = `${targetEnv}:`; const encrypted = (await env.INTEGRATIONS_KV.get(`${prefix}steadfast_secret`).catch(() => null)) || (targetEnv === 'test' ? await env.INTEGRATIONS_KV.get('steadfast_secret').catch(() => null) : null); if (!encrypted) return null; const metaRaw = (await env.INTEGRATIONS_KV.get(`${prefix}steadfast_meta`).catch(() => null)) || (targetEnv === 'test' ? await env.INTEGRATIONS_KV.get('steadfast_meta').catch(() => null) : null); const meta = metaRaw ? JSON.parse(metaRaw) : {}; if (meta.enabled === false) return null; const parsed = JSON.parse(await decryptSecret(encrypted, env.INTEGRATIONS_ENCRYPTION_KEY)); const apiKey = typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : ''; const secretKey = typeof parsed?.secretKey === 'string' ? parsed.secretKey.trim() : ''; if (!apiKey || !secretKey) return null; const storedMeta = { ...meta, targetEnv, baseUrl: meta.baseUrl || 'https://portal.packzy.com' }; inMemorySteadfast.secret = { apiKey, secretKey }; inMemorySteadfast.meta = storedMeta; return { apiKey, secretKey, baseUrl: storedMeta.baseUrl, source: 'stored' }; } catch { return null; } } async function handleSteadfastSave(request, env, targetEnv, fetchImpl) { const authResult = await authorizeAdminRequest(request, env, fetchImpl); if (!authResult.ok) return jsonResponse({ ok: false, success: false, error: 'unauthorized', reason: authResult.reason }, 401, request); const parsed = await safeReadJson(request); if (!parsed.ok) return jsonResponse({ ok: false, success: false, error: 'invalid_json' }, 400, request); const body = parsed.data || {}; const credentials = parseSteadfastCredentials(body); if (credentials.error) return jsonResponse({ ok: false, success: false, error: credentials.error, message: 'Steadfast base URL must be an allowed https Steadfast/Packzy host.' }, 400, request); if (credentials.apiKey.includes('•') || credentials.secretKey.includes('•') || credentials.apiKey.includes('*') || credentials.secretKey.includes('*')) return jsonResponse({ ok: false, success: false, error: 'steadfast_credentials_masked', message: 'Re-enter the full Steadfast API key and secret key; masked values cannot be saved.' }, 400, request); if (!credentials.apiKey || !credentials.secretKey) return jsonResponse({ ok: false, success: false, error: 'steadfast_credentials_required', message: 'Steadfast API key and secret key are required.' }, 400, request); if (!env || !env.INTEGRATIONS_KV || !env.INTEGRATIONS_ENCRYPTION_KEY) return jsonResponse({ ok: false, success: false, error: 'integrations_storage_not_configured', message: 'INTEGRATIONS_KV binding and INTEGRATIONS_ENCRYPTION_KEY secret are required to store Steadfast credentials.' }, 503, request); const now = new Date().toISOString(); const meta = { provider: 'steadfast', targetEnv, env: targetEnv, baseUrl: credentials.baseUrl, connected: true, configured: true, enabled: body.enabled !== false, apiKeyLast4: maskLast4(credentials.apiKey), secretLast4: maskLast4(credentials.secretKey), last4: maskLast4(credentials.secretKey), connectedAt: now, updatedAt: now }; let encrypted; try { encrypted = await encryptSecret(JSON.stringify({ apiKey: credentials.apiKey, secretKey: credentials.secretKey }), env.INTEGRATIONS_ENCRYPTION_KEY); } catch (err) { return jsonResponse({ ok: false, success: false, error: 'encryption_key_missing', message: err.message }, 503, request); } const prefix = `${targetEnv}:`; await env.INTEGRATIONS_KV.put(`${prefix}steadfast_secret`, encrypted); await env.INTEGRATIONS_KV.put(`${prefix}steadfast_meta`, JSON.stringify(meta)); inMemorySteadfast.secret = { apiKey: credentials.apiKey, secretKey: credentials.secretKey }; inMemorySteadfast.meta = meta; return jsonResponse({ ok: true, success: true, provider: 'steadfast', targetEnv, env: targetEnv, connected: true, configured: true, enabled: meta.enabled, baseUrl: meta.baseUrl, apiKeyLast4: meta.apiKeyLast4, secretLast4: meta.secretLast4, last4: meta.last4, connectedAt: now, updatedAt: now }, 200, request); } // --- PayVerify (KV <env>:payverify_secret/meta) ---
// Real PayVerify Worker API: GET /health, POST /session/create (x-store-key),
// POST /session/:id/verify. There is no live numbers-sync endpoint yet
// (/store/numbers is tried first so it starts working if deployed).
const PV_METHOD_KEYS = ['bkash', 'nagad', 'rocket', 'upay'];
function pvValidateWorkerUrl(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    if (u.protocol !== 'https:' || !host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) return '';
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  } catch { return ''; }
}
function pvExtractMethods(payload) {
  const methods = {}; const empty = new Set();
  const sources = [payload?.numbers, payload?.methods, payload?.gateways, payload?.paymentNumbers, payload?.store?.numbers, payload?.store?.methods, payload?.data?.numbers, payload?.data?.methods, payload?.data?.gateways, payload].filter((s) => s && typeof s === 'object');
  for (const src of sources) {
    if (Array.isArray(src)) {
      for (const item of src) {
        const key = String(item?.method || item?.id || item?.key || '').toLowerCase();
        if (!PV_METHOD_KEYS.includes(key) || methods[key]) continue;
        const num = String(item?.number || item?.display || item?.account || item?.phone || (Array.isArray(item?.numbers) ? item.numbers[0]?.number || item.numbers[0] : '') || '').trim();
        if (num && item?.enabled !== false) methods[key] = num; else empty.add(key);
      }
      continue;
    }
    for (const key of PV_METHOD_KEYS) {
      if (methods[key]) continue;
      const cand = src[key] ?? src[key.toUpperCase()] ?? (key === 'bkash' ? src.bKash : key === 'upay' ? src.Upay : undefined);
      if (cand === undefined) continue;
      if (typeof cand === 'string') { if (cand.trim()) methods[key] = cand.trim(); else empty.add(key); }
      else if (cand && typeof cand === 'object') {
        const num = String(cand.display || cand.number || cand.account || cand.phone || (Array.isArray(cand.numbers) ? cand.numbers[0]?.number || cand.numbers[0] : '') || '').trim();
        if (num && cand.enabled !== false && cand.active !== false) methods[key] = num; else empty.add(key);
      }
    }
  }
  return { methods, emptyMethods: PV_METHOD_KEYS.filter((k) => empty.has(k) && !methods[k]) };
}
async function pvLoad(env, kvPrefix) {
  if (!env?.INTEGRATIONS_KV) return null;
  let meta = null; try { meta = await env.INTEGRATIONS_KV.get(kvPrefix + 'payverify_meta', { type: 'json' }).catch(() => null); } catch {}
  if (!meta?.configured) return null;
  let creds = null;
  try { const enc = await env.INTEGRATIONS_KV.get(kvPrefix + 'payverify_secret').catch(() => null); if (enc) creds = JSON.parse(await decryptSecret(enc, env.INTEGRATIONS_ENCRYPTION_KEY)); } catch {}
  if (!creds?.workerUrl || !creds?.storeKey) return null;
  return { meta, workerUrl: creds.workerUrl, storeKey: creds.storeKey, webhookSecret: String(creds.webhookSecret || '') };
}
async function pvSaveMeta(env, kvPrefix, meta) { if (env?.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.put(kvPrefix + 'payverify_meta', JSON.stringify(meta)); }
async function pvProbe(workerUrl, storeKey, fetchImpl) {
  let health;
  try { health = await fetchImpl(workerUrl + '/health', { headers: { Accept: 'application/json', 'x-store-key': storeKey } }); }
  catch { return { ok: false, errorBn: 'Worker পৌঁছানো যাচ্ছে না' }; }
  const healthJson = await health.json().catch(() => null);
  if (!health.ok || healthJson?.ok === false) return { ok: false, errorBn: 'Worker পৌঁছানো যাচ্ছে না' };
  let extracted = pvExtractMethods(healthJson);
  let numbersEndpoint = Object.keys(extracted.methods).length > 0;
  try {
    const r = await fetchImpl(workerUrl + '/store/numbers', { headers: { Accept: 'application/json', 'x-store-key': storeKey } });
    if (r.ok) { const j = await r.json().catch(() => null); const ex = pvExtractMethods(j); if (Object.keys(ex.methods).length || ex.emptyMethods.length) { extracted = ex; numbersEndpoint = true; } }
  } catch {}
  // Validate the store key without creating a session: auth runs before
  // body validation on /session/create, so a valid key yields bad_request.
  let probe;
  try { probe = await fetchImpl(workerUrl + '/session/create', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-store-key': storeKey }, body: '{}' }); }
  catch { return { ok: false, errorBn: 'Worker পৌঁছানো যাচ্ছে না' }; }
  const probeJson = await probe.json().catch(() => null);
  if (probe.status === 401 || probe.status === 403 && probeJson?.error === 'unauthorized') return { ok: false, errorBn: 'Store Key সঠিক নয়' };
  if (probe.status === 404) return { ok: false, errorBn: 'PayVerify Worker-এ session route নেই — Worker আপডেট করুন' };
  return { ok: true, methods: extracted.methods, emptyMethods: extracted.emptyMethods, numbersEndpoint, storeName: String(healthJson?.storeName || healthJson?.store?.name || '') };
}
function pvCheckoutMode(meta) { return meta?.checkoutMode === 'hosted' ? 'hosted' : 'onsite'; }
function pvSafeReturnUrl(raw) { try { const u = new URL(String(raw || '')); if ((u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === 'localhost')) || u.username || u.password) return ''; return u.toString(); } catch { return ''; } }
function pvCleanPaymentUrl(raw, sessionId) { const fallback = 'https://pay-verify-bd.web.app/pay/' + encodeURIComponent(String(sessionId || '')); try { const u = new URL(String(raw || fallback)); if (u.protocol !== 'https:' || u.username || u.password) return fallback; u.searchParams.delete('worker'); return u.toString(); } catch { return fallback; } }
function pvSyncPayload(targetEnv, meta, extra = {}) {
  return { ok: true, connected: Boolean(meta?.configured), stale: Boolean(extra.stale), environment: targetEnv, storeName: meta?.storeName || '', accountUrl: meta?.workerUrl || '', methods: meta?.methods || {}, emptyMethods: meta?.emptyMethods || [], lastSyncedAt: meta?.lastSyncedAt || null, errorMessageBn: extra.errorMessageBn || null, checkoutMode: pvCheckoutMode(meta), webhookConfigured: Boolean(meta?.webhookConfigured), webhookUrl: extra.webhookUrl || meta?.webhookUrl || '', lastWebhookAt: meta?.lastWebhookAt || null };
}

function pvWebhookUrl(request, targetEnv) { try { const u = new URL(request.url); return u.origin + (targetEnv === 'production' ? '/production' : '') + '/api/public/payverify/webhook'; } catch { return ''; } }
async function pvHmacHex(secret, raw) { const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)); return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join(''); }
function pvTimingSafeEqual(a, b) { const x = String(a || ''); const y = String(b || ''); if (x.length !== y.length) return false; let diff = 0; for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i); return diff === 0; }
async function pvSyncState(env, kvPrefix, targetEnv, fetchImpl, force, request) { const webhookUrl = request ? pvWebhookUrl(request, targetEnv) : '';
  const loaded = await pvLoad(env, kvPrefix);
  if (!loaded) {
    // One source of truth: Integrations summary reads payverify_meta, so if
    // meta says configured, sync-state must not contradict it with
    // connected:false just because the secret read/decrypt transiently
    // failed (KV eventual consistency). Report Connected + stale instead.
    let meta = null;
    try { meta = env?.INTEGRATIONS_KV ? await env.INTEGRATIONS_KV.get(kvPrefix + 'payverify_meta', { type: 'json' }).catch(() => null) : null; } catch {}
    if (meta?.configured) return pvSyncPayload(targetEnv, meta, { webhookUrl, stale: true, errorMessageBn: 'PayVerify connected আছে — সর্বশেষ সিঙ্ক করা তথ্য দেখানো হচ্ছে।' });
    return { ok: true, connected: false, stale: false, environment: targetEnv, storeName: '', accountUrl: '', methods: {}, emptyMethods: [], lastSyncedAt: null, errorMessageBn: null, checkoutMode: pvCheckoutMode(meta), webhookConfigured: Boolean(meta?.webhookConfigured), webhookUrl, lastWebhookAt: meta?.lastWebhookAt || null };
  }
  const meta = loaded.meta;
  const age = meta.lastSyncedAt ? Date.now() - new Date(meta.lastSyncedAt).getTime() : Infinity;
  if (!force && age < 60000) return pvSyncPayload(targetEnv, meta, { webhookUrl });
  const probe = await pvProbe(loaded.workerUrl, loaded.storeKey, fetchImpl);
  if (!probe.ok) return pvSyncPayload(targetEnv, meta, { webhookUrl, stale: true, errorMessageBn: probe.errorBn === 'Store Key সঠিক নয়' ? 'PayVerify Store Key মিলছে না — Integrations থেকে আবার connect করুন।' : 'PayVerify সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না — সর্বশেষ সিঙ্ক করা নম্বর দেখানো হচ্ছে।' });
  const now = new Date().toISOString();
  const next = { ...meta, storeName: probe.storeName || meta.storeName || '', methods: Object.keys(probe.methods).length ? probe.methods : (meta.methods || {}), emptyMethods: probe.numbersEndpoint ? probe.emptyMethods : (meta.emptyMethods || []), lastSyncedAt: probe.numbersEndpoint ? now : (meta.lastSyncedAt || null), updatedAt: now };
  await pvSaveMeta(env, kvPrefix, next);
  return pvSyncPayload(targetEnv, next, probe.numbersEndpoint ? { webhookUrl } : { webhookUrl, stale: !Object.keys(next.methods).length, errorMessageBn: Object.keys(next.methods).length ? null : 'PayVerify connected, কিন্তু নম্বর sync endpoint এখনো নেই — checkout session থেকে নম্বর আসবে, নম্বর না থাকলে default নম্বর দেখাবে।' });
}
export async function handleAdminApiRequest(request, env = {}, fetchImpl = fetch, ctx) {
  const url = new URL(request.url);
  let rawPath = url.pathname.replace(/\/+$/, '') || '/';
  let targetEnv = 'test';
  if (rawPath === '/production' || rawPath.startsWith('/production/')) {
    targetEnv = 'production';
    rawPath = rawPath.slice('/production'.length) || '/';
  } else if (rawPath === '/test' || rawPath.startsWith('/test/')) {
    targetEnv = 'test';
    rawPath = rawPath.slice('/test'.length) || '/';
  }
  const pathname = rawPath;
  const kvPrefix = `${targetEnv}:`;

  // Let catalog-feed-worker.js handle catalog feed routes (Meta/TikTok/Google)
  if (
    pathname === '/api/meta/catalog.xml' ||
    pathname === '/api/tiktok/catalog.xml' ||
    pathname === '/api/tiktok/catalog.json' ||
    pathname === '/api/google/merchant.xml' ||
    pathname === '/api/google/merchant.json'
  ) {
    return null;
  }

  if (
    !pathname.startsWith('/api/admin/') &&
    !pathname.startsWith('/api/meta/') &&
    !pathname.startsWith('/api/tiktok/') &&
    !pathname.startsWith('/api/courier/') &&
    !pathname.startsWith('/api/analytics/') && pathname !== '/api/messenger/webhook' && pathname !== '/api/whatsapp/webhook' && !pathname.startsWith('/api/public/payverify') && pathname !== '/api/storefront/xadik-widget' && !pathname.startsWith('/api/chatbot/') && !pathname.startsWith('/api/ai-brains/') && !pathname.startsWith('/api/chat-media/') /* v52: persisted chat photo/voice serve route was 404-gated here, admin photo unavailable */
  ) {
    return null;
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(request, env) });
  }

  const messengerRes = await handleMessengerRoutes({
    request, env, fetchImpl, pathname, targetEnv, kvPrefix, url, jsonResponse, authorizeAdminRequest, safeReadJson, ctx,
    // Messenger AI reply: reuse the exact website grounded/XADIK respond
    // handler (active engine, knowledge, rules, unanswered queue, XADIK sync).
    transcribeVoice: async (audioUrl) => transcribeVoiceWithGemini(env, targetEnv, decryptSecret, audioUrl, fetchImpl),
    recognizePhoto: async (imageUrl, inline) => recognizeProductPhotoWithGemini(env, targetEnv, decryptSecret, imageUrl, fetchImpl, inline),
    generateAiReply: async (payload) => {
      let transcript = '';
      if (payload?.audioUrl) {
        const tr = await transcribeVoiceWithGemini(env, targetEnv, decryptSecret, payload.audioUrl, fetchImpl);
        transcript = tr.transcript || '';
        payload = { ...payload, transcript, message: transcript || 'আমি একটি ভয়েস বার্তা পাঠিয়েছি।' };
      }
      const aiRequest = new Request(new URL('/api/chatbot/respond', url.origin), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const res = await handleAiAndChatRoutes({
        request: aiRequest, env, targetEnv, pathname: '/api/chatbot/respond',
        fetchImpl, jsonResponse, safeReadJson, authorizeAdminRequest, encryptSecret, decryptSecret, ctx,
      });
      if (!res) return null;
      const data = await res.json().catch(() => null);
      if (!data) return null;
      return {
        ok: Boolean(data.ok && data.reply),
        reply: data.reply || '',
        // Respond handler logs the exchange unless chatbot is OFF (403).
        appended: Boolean(data.conversationId),
        provider: data.provider, sourceBot: data.sourceBot, sourceBotLabel: data.sourceBotLabel, actualProvider: data.actualProvider, autoShiftedFrom: data.autoShiftedFrom, answerSource: data.answerSource, error: data.error, transcript,
        // v29: Messenger webhook sends these as generic-template cards;
        // previously dropped here, so customers only ever got text.
        productCards: Array.isArray(data.productCards) ? data.productCards : [],
      };
    },
  });
  if (messengerRes) return messengerRes;



  // --- PayVerify routes ---
  if (pathname === '/api/public/payverify-numbers' && request.method === 'GET') {
    return jsonResponse(await pvSyncState(env, kvPrefix, targetEnv, fetchImpl, false, request), 200, request);
  }
  if ((pathname === '/api/admin/payverify/sync-state' && request.method === 'GET') || (pathname === '/api/admin/payverify/sync' && request.method === 'POST')) {
    const authResult = await authorizeAdminRequest(request, env, fetchImpl);
    if (!authResult.ok) return jsonResponse({ ok: false, error: 'unauthorized', reason: authResult.reason }, 401, request);
    const force = pathname.endsWith('/sync') || url.searchParams.get('cached') !== '1';
    return jsonResponse(await pvSyncState(env, kvPrefix, targetEnv, fetchImpl, force, request), 200, request);
  }
  if (pathname === '/api/admin/payverify/checkout-mode' && request.method === 'POST') { const authResult = await authorizeAdminRequest(request, env, fetchImpl); if (!authResult.ok) return jsonResponse({ ok: false, error: 'unauthorized', reason: authResult.reason || 'unauthorized' }, 401, request); const parsed = await safeReadJson(request); const mode = String(parsed.data?.checkoutMode || '').trim().toLowerCase(); if (mode !== 'onsite' && mode !== 'hosted') return jsonResponse({ ok: false, error: 'invalid_checkout_mode' }, 400, request); if (!env?.INTEGRATIONS_KV) return jsonResponse({ ok: false, error: 'kv_unavailable' }, 503, request); let meta = null; try { meta = await env.INTEGRATIONS_KV.get(kvPrefix + 'payverify_meta', { type: 'json' }).catch(() => null); } catch {} const next = { ...(meta || {}), checkoutMode: mode, updatedAt: new Date().toISOString() }; await pvSaveMeta(env, kvPrefix, next); return jsonResponse(pvSyncPayload(targetEnv, next, { webhookUrl: pvWebhookUrl(request, targetEnv) }), 200, request); } if ((pathname === '/api/admin/integrations/payverify/connect' || pathname === '/api/admin/integrations/payverify/replace-key' || pathname === '/api/admin/integrations/payverify/test' || pathname === '/api/admin/integrations/payverify/reconnect') && request.method === 'POST') {
    const authResult = await authorizeAdminRequest(request, env, fetchImpl);
    if (!authResult.ok) return jsonResponse({ ok: false, tested: false, error: 'unauthorized', reason: authResult.reason }, 401, request);
    const parsed = await safeReadJson(request); const body = parsed.ok ? parsed.data || {} : {};
    const pc = body.publicConfig || {}; const sec = body.secrets || {};
    let workerUrl = pvValidateWorkerUrl(pc.workerUrl || body.workerUrl || '');
    let storeKey = String(sec.storeKey || body.storeKey || '').trim();
    if ((!workerUrl || !storeKey || storeKey.includes('•')) && (pathname.endsWith('/test') || pathname.endsWith('/reconnect') || pathname.endsWith('/replace-key'))) {
      const loaded = await pvLoad(env, kvPrefix);
      if (loaded) { workerUrl = workerUrl || loaded.workerUrl; if (!storeKey || storeKey.includes('•')) storeKey = loaded.storeKey; }
    }
    if (!workerUrl) return jsonResponse({ ok: false, tested: true, error: 'Worker পৌঁছানো যাচ্ছে না', result: { ok: false, status: 'error', messageBn: 'Worker পৌঁছানো যাচ্ছে না' } }, 400, request);
    if (!storeKey || storeKey.includes('•') || /\s/.test(storeKey)) return jsonResponse({ ok: false, tested: true, error: 'Store Key সঠিক নয়', result: { ok: false, status: 'error', messageBn: 'Store Key সঠিক নয়' } }, 400, request);
    if (!env?.INTEGRATIONS_KV || !env?.INTEGRATIONS_ENCRYPTION_KEY) return jsonResponse({ ok: false, tested: true, error: 'integrations_storage_not_configured', result: { ok: false, status: 'error', messageBn: 'Server Vault storage configured নয়।' } }, 503, request);
    const probe = await pvProbe(workerUrl, storeKey, fetchImpl);
    if (!probe.ok) return jsonResponse({ ok: false, tested: true, error: probe.errorBn, result: { ok: false, status: 'error', messageBn: probe.errorBn } }, 400, request);
    const now = new Date().toISOString();
    const prev = await pvLoad(env, kvPrefix).catch(() => null);
    const meta = { configured: true, verified: true, status: 'connected', env: targetEnv, workerUrl, storeName: probe.storeName || prev?.meta?.storeName || '', methods: Object.keys(probe.methods).length ? probe.methods : (prev?.meta?.methods || {}), emptyMethods: probe.numbersEndpoint ? probe.emptyMethods : (prev?.meta?.emptyMethods || []), lastSyncedAt: probe.numbersEndpoint ? now : (prev?.meta?.lastSyncedAt || null), last4: maskLast4(storeKey), connectedAt: prev?.meta?.connectedAt || now, updatedAt: now, checkoutMode: pvCheckoutMode(prev?.meta), webhookConfigured: Boolean(prev?.webhookSecret), webhookUrl: pvWebhookUrl(request, targetEnv), lastWebhookAt: prev?.meta?.lastWebhookAt || null };
    await env.INTEGRATIONS_KV.put(kvPrefix + 'payverify_secret', await encryptSecret(JSON.stringify({ workerUrl, storeKey, webhookSecret: prev?.webhookSecret || '' }), env.INTEGRATIONS_ENCRYPTION_KEY));
    await pvSaveMeta(env, kvPrefix, meta);
    const count = Object.keys(meta.methods).length;
    return jsonResponse({ ok: true, tested: true, configured: true, status: 'connected', last4: meta.last4, result: { ok: true, status: 'connected', messageBn: count ? `PayVerify যাচাই সফল হয়েছে (${count}টি নম্বর পাওয়া গেছে)।` : 'PayVerify connected হয়েছে। PayVerify store-এ পেমেন্ট নম্বর সেট থাকলে checkout-এ PayVerify session থেকে নম্বর আসবে; না থাকলে default নম্বর দেখাবে।', extraMetrics: { methods: meta.methods, configured: true, last4: meta.last4 } } }, 200, request);
  }
  if (pathname === '/api/admin/integrations/payverify/disconnect' && request.method === 'POST') {
    const authResult = await authorizeAdminRequest(request, env, fetchImpl);
    if (!authResult.ok) return jsonResponse({ ok: false, error: 'unauthorized', reason: authResult.reason }, 401, request);
    if (env?.INTEGRATIONS_KV) { await env.INTEGRATIONS_KV.delete(kvPrefix + 'payverify_secret'); await env.INTEGRATIONS_KV.delete(kvPrefix + 'payverify_meta'); }
    return jsonResponse({ ok: true, status: 'disconnected', result: { ok: true, status: 'disconnected', messageBn: 'PayVerify সংযোগ বিচ্ছিন্ন হয়েছে — default পেমেন্ট নম্বর দেখাবে।' } }, 200, request);
  }

  if (pathname === '/api/admin/payverify/webhook-secret' && request.method === 'POST') {
    const authResult = await authorizeAdminRequest(request, env, fetchImpl);
    if (!authResult.ok) return jsonResponse({ ok: false, error: 'unauthorized', reason: authResult.reason }, 401, request);
    const parsed = await safeReadJson(request); const secret = String(parsed.data?.webhookSecret || '').trim();
    if (secret.length < 16 || /\s/.test(secret)) return jsonResponse({ ok: false, error: 'Webhook secret কমপক্ষে 16 অক্ষর, space ছাড়া দিন।' }, 400, request);
    const loaded = await pvLoad(env, kvPrefix);
    if (!loaded) return jsonResponse({ ok: false, error: 'আগে PayVerify connect করুন।' }, 400, request);
    if (!env?.INTEGRATIONS_KV || !env?.INTEGRATIONS_ENCRYPTION_KEY) return jsonResponse({ ok: false, error: 'integrations_storage_not_configured' }, 503, request);
    await env.INTEGRATIONS_KV.put(kvPrefix + 'payverify_secret', await encryptSecret(JSON.stringify({ workerUrl: loaded.workerUrl, storeKey: loaded.storeKey, webhookSecret: secret }), env.INTEGRATIONS_ENCRYPTION_KEY));
    const meta = { ...loaded.meta, webhookConfigured: true, webhookUrl: pvWebhookUrl(request, targetEnv), updatedAt: new Date().toISOString() };
    await pvSaveMeta(env, kvPrefix, meta);
    return jsonResponse(pvSyncPayload(targetEnv, meta, { webhookUrl: meta.webhookUrl }), 200, request);
  }
  if (pathname === '/api/public/payverify/webhook' && request.method === 'POST') {
    const raw = await request.text().catch(() => '');
    let body = {}; try { body = JSON.parse(raw || '{}'); } catch { return jsonResponse({ ok: false, error: 'invalid_json' }, 400, request); }
    const loaded = await pvLoad(env, kvPrefix);
    if (!loaded?.webhookSecret) return jsonResponse({ ok: false, error: 'webhook_not_configured' }, 503, request);
    const given = String(request.headers.get('x-payverify-signature') || '').trim().replace(/^sha256=/i, '').toLowerCase();
    const expected = await pvHmacHex(loaded.webhookSecret, raw);
    if (!given || !pvTimingSafeEqual(given, expected)) return jsonResponse({ ok: false, error: 'invalid_signature' }, 401, request);
    const event = String(body.event || body.type || '');
    const sessionId = String(body.sessionId || body.session_id || body.data?.sessionId || body.data?.session_id || '');
    const status = String(body.status || body.data?.status || (event === 'payment.confirmed' ? 'paid' : ''));
    const eventKey = kvPrefix + 'payverify_webhook:' + (sessionId || 'test') + ':' + (event || status || 'event');
    const already = env?.INTEGRATIONS_KV ? await env.INTEGRATIONS_KV.get(eventKey).catch(() => null) : null;
    const now = new Date().toISOString();
    if (!already && env?.INTEGRATIONS_KV) {
      await env.INTEGRATIONS_KV.put(eventKey, JSON.stringify({ event, sessionId, status, orderId: String(body.orderId || body.data?.orderId || ''), amountPaisa: body.amountPaisa ?? body.data?.amountPaisa ?? null, trxId: String(body.trxId || body.data?.trxId || ''), receivedAt: now }), { expirationTtl: 2592000 }).catch(() => {});
      if (sessionId && (event === 'payment.confirmed' || status === 'paid')) {
        const entry = await env.INTEGRATIONS_KV.get(kvPrefix + 'payverify_session:' + sessionId, { type: 'json' }).catch(() => null);
        if (entry) await env.INTEGRATIONS_KV.put(kvPrefix + 'payverify_session:' + sessionId, JSON.stringify({ ...entry, webhookStatus: 'paid', webhookAt: now, trxId: String(body.trxId || body.data?.trxId || entry.trxId || '') }), { expirationTtl: 86400 }).catch(() => {});
      }
      await pvSaveMeta(env, kvPrefix, { ...loaded.meta, webhookConfigured: true, webhookUrl: pvWebhookUrl(request, targetEnv), lastWebhookAt: now, updatedAt: now }).catch(() => {});
    }
    return jsonResponse({ ok: true, received: true, duplicate: Boolean(already), test: Boolean(body.test) || event.includes('test') }, 200, request);
  }
  if (pathname === '/api/public/payverify/create-payment' && request.method === 'POST') {
    const parsed = await safeReadJson(request); const body = parsed.ok ? parsed.data || {} : {};
    const method = String(body.method || '').trim().toLowerCase();
    const amount = Number(body.amount || 0);
    if (!PV_METHOD_KEYS.includes(method)) return jsonResponse({ ok: false, error: 'অবৈধ পেমেন্ট মেথড।' }, 400, request);
    if (!Number.isFinite(amount) || amount <= 0) return jsonResponse({ ok: false, error: 'সঠিক পেমেন্ট পরিমাণ দিন।' }, 400, request);
    const loaded = await pvLoad(env, kvPrefix);
    if (!loaded) return jsonResponse({ ok: false, error: 'PayVerify সংযুক্ত নয়।' }, 400, request);
    const checkoutMode = pvCheckoutMode(loaded.meta);
    const existingId = String(body.sessionId || '').trim();
    if (existingId && env?.INTEGRATIONS_KV) { const prev = await env.INTEGRATIONS_KV.get(kvPrefix + 'payverify_session:' + existingId, { type: 'json' }).catch(() => null); if (prev && pvCheckoutMode(prev) === checkoutMode) return jsonResponse({ ok: true, ...prev, paymentUrl: pvCleanPaymentUrl(prev.paymentUrl, prev.sessionId || existingId) }, 200, request); }
    let resp;
    try { resp = await fetchImpl(loaded.workerUrl + '/session/create', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-store-key': loaded.storeKey }, body: JSON.stringify({ orderId: String(body.orderId || ('KENAX-' + targetEnv.toUpperCase() + '-' + Date.now())), amountPaisa: Math.round(amount * 100), ...(checkoutMode === 'onsite' ? { method } : {}), source: 'kenax', buyerName: String(body.buyerName || body.customerName || ''), buyerPhone: String(body.customerPhone || body.buyerPhone || ''), buyerEmail: String(body.buyerEmail || body.customerEmail || ''), successUrl: pvSafeReturnUrl(body.successUrl || body.returnUrl), failUrl: pvSafeReturnUrl(body.failUrl || body.returnUrl) }) }); }
    catch { return jsonResponse({ ok: false, unreachable: true, error: 'PayVerify সার্ভারের সাথে এই মুহূর্তে সংযোগ স্থাপন করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।' }, 503, request); }
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.sessionId || (checkoutMode === 'onsite' && !data?.number)) return jsonResponse({ ok: false, error: data?.error === 'method_not_configured' ? 'PayVerify-তে এই মেথডের কোনো নম্বর সেট করা হয়নি।' : 'PayVerify পেমেন্ট সেশন তৈরি করা যায়নি।' }, resp.status >= 500 ? 503 : 400, request);
    const paymentUrl = pvCleanPaymentUrl(data.paymentUrl || data.checkoutUrl || data.url, data.sessionId); const responseMethod = String(data.method || '').trim().toLowerCase(); const entryMethod = PV_METHOD_KEYS.includes(responseMethod) ? responseMethod : method; const entry = { sessionId: String(data.sessionId), orderId: String(body.orderId || ''), environment: targetEnv, method: entryMethod, methodName: String(data.methodName || body.methodName || entryMethod), receivingNumber: String(data.number || ''), accountType: String(body.accountType || 'Personal'), txType: String(body.txType || 'Send Money'), amount, payablePaisa: data.payablePaisa ?? Math.round(amount * 100), storeName: loaded.meta.storeName || '', lastSyncedAt: loaded.meta.lastSyncedAt || null, createdAt: new Date().toISOString(), expiresAt: data.expiresAt || null, checkoutMode, paymentUrl };
    if (env?.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.put(kvPrefix + 'payverify_session:' + entry.sessionId, JSON.stringify(entry), { expirationTtl: 86400 }).catch(() => {});
    if (entry.receivingNumber) { const meta = { ...loaded.meta, methods: { ...(loaded.meta.methods || {}), [entryMethod]: entry.receivingNumber }, emptyMethods: (loaded.meta.emptyMethods || []).filter((k) => k !== entryMethod), lastSyncedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }; await pvSaveMeta(env, kvPrefix, meta).catch(() => {}); }
    return jsonResponse({ ok: true, ...entry }, 200, request);
  }
  if (pathname.startsWith('/api/public/payverify/session/') && request.method === 'GET') {
    const sid = decodeURIComponent(pathname.slice('/api/public/payverify/session/'.length));
    const entry = env?.INTEGRATIONS_KV ? await env.INTEGRATIONS_KV.get(kvPrefix + 'payverify_session:' + sid, { type: 'json' }).catch(() => null) : null;
    if (!entry) return jsonResponse({ ok: false, error: 'পেমেন্ট সেশন পাওয়া যায়নি।' }, 404, request);
    let status = entry.webhookStatus === 'paid' ? 'paid' : 'waiting'; let trxId = null; let sender = null; let statusMethod = ''; let statusNumber = ''; const loaded = await pvLoad(env, kvPrefix); if (loaded) { try { const resp = await fetchImpl(loaded.workerUrl + '/session/' + encodeURIComponent(sid) + '/status', { headers: { Accept: 'application/json', 'x-store-key': loaded.storeKey } }); const data = await resp.json().catch(() => null); if (data?.status && status !== 'paid') status = String(data.status); trxId = data?.trxId || data?.transactionId || null; sender = data?.sender || data?.senderMobile || null; const sm = String(data?.method || '').trim().toLowerCase(); if (PV_METHOD_KEYS.includes(sm)) statusMethod = sm; statusNumber = String(data?.number || data?.receivingNumber || '').trim(); } catch {} } return jsonResponse({ ok: true, ...entry, paymentUrl: pvCleanPaymentUrl(entry.paymentUrl, sid), ...(statusMethod ? { method: statusMethod, methodName: statusMethod } : {}), ...(statusNumber ? { receivingNumber: statusNumber } : {}), status, verified: status === 'paid', trxId, sender }, 200, request);
  }
  if (pathname === '/api/public/payverify/verify-payment' && request.method === 'POST') {
    const parsed = await safeReadJson(request); const body = parsed.ok ? parsed.data || {} : {};
    const method = String(body.method || '').trim().toLowerCase();
    const sessionId = String(body.sessionId || '').trim();
    const senderMobile = String(body.senderMobile || '').trim();
    const transactionId = String(body.transactionId || '').trim().toUpperCase();
    if (!PV_METHOD_KEYS.includes(method) || !sessionId || !senderMobile || !transactionId) return jsonResponse({ ok: false, error: 'পেমেন্ট যাচাইয়ের সম্পূর্ণ তথ্য দিন।' }, 400, request);
    const loaded = await pvLoad(env, kvPrefix);
    if (!loaded) return jsonResponse({ ok: false, error: 'PayVerify সংযুক্ত নয়।' }, 400, request);
    const entry = env?.INTEGRATIONS_KV ? await env.INTEGRATIONS_KV.get(kvPrefix + 'payverify_session:' + sessionId, { type: 'json' }).catch(() => null) : null;
    const receivingNumber = entry?.receivingNumber || String(body.receivingNumber || loaded.meta.methods?.[method] || '');
    try {
      const resp = await fetchImpl(loaded.workerUrl + '/session/' + encodeURIComponent(sessionId) + '/verify', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-store-key': loaded.storeKey }, body: JSON.stringify({ method, trxId: transactionId, transactionId, sender: senderMobile, senderMobile }) });
      const data = await resp.json().catch(() => null);
      if (data?.status === 'paid') return jsonResponse({ ok: true, verified: true, pendingVerification: false, environment: targetEnv, receivingNumber, sessionId, messageBn: 'PayVerify দ্বারা পেমেন্ট যাচাই সফল হয়েছে।' }, 200, request);
      if (data?.status === 'failed' || data?.status === 'expired' || data?.status === 'cancelled') return jsonResponse({ ok: false, rejected: true, environment: targetEnv, receivingNumber, sessionId, messageBn: 'PayVerify TrxID খুঁজে পায়নি।' }, 400, request);
    } catch {}
    return jsonResponse({ ok: true, verified: false, pendingVerification: true, environment: targetEnv, receivingNumber, sessionId, messageBn: 'পেমেন্ট তথ্য জমা হয়েছে — PayVerify যাচাইয়ের জন্য অপেক্ষমাণ।' }, 200, request);
  }

  // --- TikTok Events API (KV test:tiktok_ads_secret) ---
  if (pathname === '/api/tiktok/status' && request.method === 'GET') {
    let meta=null; try{ const raw=env?.INTEGRATIONS_KV?await env.INTEGRATIONS_KV.get(kvPrefix+'tiktok_ads_meta',{type:'json'}).catch(()=>null):null; meta=raw||null; }catch{}
    const configured=Boolean(meta&&meta.configured);
    return jsonResponse({ok:true,env:targetEnv,configured,hasToken:configured,pixelId:meta?.pixelId||'',last4:meta?.last4||'',status:configured?(meta.status||'connected'):'not_connected',updatedAt:meta?.updatedAt||null},200,request);
  }
  if ((pathname==='/api/tiktok/events'||pathname==='/api/tiktok/test-event')&&request.method==='POST'){
    const parsed=await safeReadJson(request); if(!parsed.ok) return jsonResponse({success:false,ok:false,error:'invalid_json'},400,request);
    const body=parsed.data||{}; const allowed=new Set(['PageView','ViewContent','AddToCart','InitiateCheckout','CompletePayment','Search','CompleteRegistration','Contact','PlaceAnOrder']);
    const eventName=String(body.eventName||body.event_name||'').trim(); const eventId=String(body.eventId||body.event_id||('tt_'+Date.now())).trim().slice(0,120);
    if(!allowed.has(eventName)) return jsonResponse({success:false,ok:false,error:'invalid_event_name'},400,request);
    const dedupKey=await sha256Hex('tiktok:'+targetEnv+':'+eventName+':'+eventId);
    if(isMemoryDeduped(dedupKey)) return jsonResponse({success:true,ok:true,deduped:true,eventId,eventName},200,request);
    if(env?.INTEGRATIONS_KV){ const seen=await env.INTEGRATIONS_KV.get('dedup:'+dedupKey).catch(()=>null); if(seen) return jsonResponse({success:true,ok:true,deduped:true,eventId,eventName},200,request); }
    let meta=null,token=''; try{ meta=env?.INTEGRATIONS_KV?await env.INTEGRATIONS_KV.get(kvPrefix+'tiktok_ads_meta',{type:'json'}).catch(()=>null):null; const enc=env?.INTEGRATIONS_KV?await env.INTEGRATIONS_KV.get(kvPrefix+'tiktok_ads_secret').catch(()=>null):null; if(enc) token=await decryptSecret(enc,env.INTEGRATIONS_ENCRYPTION_KEY).catch(()=> ''); }catch{}
    const pixelId=String(meta?.pixelId||body.pixelId||'').trim();
    if(!token||!pixelId) return jsonResponse({success:false,ok:false,error:'tiktok_not_configured',message:'TikTok Events API token/Pixel ID not configured'},400,request);
    const cd=(body.customData&&typeof body.customData==='object')?body.customData:{};
    const props={}; if(cd.value!==undefined)props.value=Number(cd.value)||0; if(cd.currency)props.currency=String(cd.currency);
    // Normalize Meta-shaped contents ({id,item_price}) and TikTok-shaped
    // contents ({content_id,price}) into TikTok Events API contents, and
    // always derive content_id (diagnostics flagged it missing on Purchase,
    // whose payload carries content_ids[] instead of content_id).
    const rawContents=Array.isArray(cd.contents)?cd.contents:[];
    const normContents=rawContents.slice(0,20).map((c)=>{const cid=String((c&&(c.content_id||c.contentId||c.id))||'').trim(); if(!cid)return null; const out={content_id:cid,content_type:String((c&&c.content_type)||'product')}; const nm=String((c&&(c.content_name||c.name))||'').trim(); if(nm)out.content_name=nm; out.quantity=Math.max(1,Number(c&&c.quantity)||1); const pr=Number(c&&(c.price!==undefined?c.price:c.item_price)); if(Number.isFinite(pr))out.price=pr; return out;}).filter(Boolean);
    if(normContents.length)props.contents=normContents;
    const firstContentId=String(cd.content_id||cd.contentId||(Array.isArray(cd.content_ids)?cd.content_ids[0]:'')||(normContents[0]&&normContents[0].content_id)||'').trim();
    if(firstContentId)props.content_id=firstContentId;
    if(cd.content_name)props.content_name=String(cd.content_name); else if(normContents[0]&&normContents[0].content_name)props.content_name=normContents[0].content_name;
    props.content_type=String(cd.content_type||'product');
    if(cd.order_id||cd.orderId)props.order_id=String(cd.order_id||cd.orderId);
    if(cd.quantity!==undefined)props.quantity=Math.max(1,Number(cd.quantity)||1); else if(normContents.length)props.quantity=normContents.reduce((a,c)=>a+c.quantity,0);
    const ud=(body.userData&&typeof body.userData==='object')?body.userData:{};
    const user={}; if(ud.ttclid)user.ttclid=String(ud.ttclid); const ip=request.headers.get('cf-connecting-ip'); if(ip)user.ip=ip; const ua=request.headers.get('user-agent'); if(ua)user.user_agent=ua;
    if(ud.email)user.email=await sha256Hex(String(ud.email).trim().toLowerCase());
    if(ud.phone){let ph=String(ud.phone).replace(/\D/g,''); if(ph.startsWith('0'))ph='880'+ph.slice(1); user.phone_number=await sha256Hex('+'+ph);}
    if(ud.externalId||ud.external_id)user.external_id=await sha256Hex(String(ud.externalId||ud.external_id).trim().toLowerCase());
    const testCode=String(body.testEventCode||body.test_event_code||meta?.testEventCode||'').trim();
    const payload={event_source:'web',event_source_id:pixelId,data:[{event:eventName,event_time:Math.floor(Date.now()/1000),event_id:eventId,user,page:{url:String(body.eventSourceUrl||body.event_source_url||'https://gen-lang-client-0077501500.web.app/')},properties:props}],...(testCode?{test_event_code:testCode}:{})};
    try{
      const resp=await fetchImpl('https://business-api.tiktok.com/open_api/v1.3/event/track/',{method:'POST',headers:{'Content-Type':'application/json','Access-Token':token},body:JSON.stringify(payload)});
      const data=await resp.json().catch(()=>null); const code=data?.code;
      if(!resp.ok||(code!==undefined&&code!==0)) return jsonResponse({success:false,ok:false,error:'tiktok_api_error',message:redactSecret(String(data?.message||('TikTok HTTP '+resp.status)),token),tiktokCode:code??null},502,request);
      markMemoryDedup(dedupKey); if(env?.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.put('dedup:'+dedupKey,'1',{expirationTtl:86400}).catch(()=>{});
      return jsonResponse({success:true,ok:true,eventId,eventName,message:'Delivered to TikTok Events API'},200,request);
    }catch(e){ return jsonResponse({success:false,ok:false,error:'tiktok_unreachable',message:redactSecret(String(e?.message||'TikTok unreachable'),token)},502,request); }
  }
  if (pathname === '/api/tiktok/logs' && request.method === 'GET') return jsonResponse({ok:true,logs:[]},200,request);
  if (pathname === '/api/tiktok/logs' && request.method === 'DELETE') return jsonResponse({ok:true},200,request);

  // --- GET /api/meta/status ---
  if (pathname === '/api/meta/status' && request.method === 'GET') {
    let capiMeta = null;
    if (env && env.INTEGRATIONS_KV) {
      const raw =
        (await env.INTEGRATIONS_KV.get(`${kvPrefix}meta_ads_meta`, { type: 'json' }).catch(() => null)) ||
        (targetEnv === 'test' ? await env.INTEGRATIONS_KV.get('meta_ads_meta', { type: 'json' }).catch(() => null) : null);
      capiMeta = raw || readCachedMetaMeta(targetEnv) || null;
    }
    const configured = Boolean((capiMeta && capiMeta.configured) || (env && env.META_CAPI_ACCESS_TOKEN));
    return jsonResponse(
      {
        ok: true,
        env: targetEnv,
        configured,
        hasToken: configured,
        hasCapiToken: configured,
        last4: (capiMeta && capiMeta.last4) || '',
        tokenLast4: (capiMeta && capiMeta.last4) || '',
        pixelId: safePixelId((capiMeta && capiMeta.pixelId) || (env && env.META_PIXEL_ID)),
        status: configured ? (capiMeta && capiMeta.status) || 'partial' : 'not_connected',
        verified: Boolean(capiMeta && capiMeta.verified),
        updatedAt: (capiMeta && capiMeta.updatedAt) || null,
      },
      200,
      request
    );
  }

  // --- POST /api/admin/integrations/meta_ads/capi-token ---
  if (pathname === '/api/admin/integrations/meta_ads/capi-token' && request.method === 'POST') {
    const authResult = await authorizeAdminRequest(request, env, fetchImpl);
    if (!authResult.ok) {
      return jsonResponse(
        {
          ok: false,
          error: 'unauthorized',
          reason: authResult.reason,
          messageBn: 'অননুমোদিত অনুরোধ: বৈধ অ্যাডমিন টোকেন প্রয়োজন।',
        },
        401,
        request
      );
    }
    const parsed = await safeReadJson(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: 'invalid_json', messageBn: 'সঠিক JSON পাঠান।' }, 400, request);
    }
    const rawToken = String((parsed.data && (parsed.data.token ?? parsed.data.capiToken)) || '').trim();
    if (rawToken.length < 12 || /\s/.test(rawToken)) {
      return jsonResponse(
        { ok: false, error: 'invalid_token', messageBn: 'সঠিক CAPI Access Token দিন (কমপক্ষে ১২ অক্ষর, স্পেস ছাড়া)।' },
        400,
        request
      );
    }
    const pixelId = safePixelId(parsed.data && parsed.data.pixelId);
    if (!env || !env.INTEGRATIONS_KV) {
      return jsonResponse(
        {
          ok: false,
          error: 'kv_binding_missing',
          messageBn: 'Worker-এ INTEGRATIONS_KV বাইন্ডিং কনফিগার করা নেই।',
        },
        503,
        request
      );
    }
    let encrypted;
    try {
      encrypted = await encryptSecret(rawToken, env.INTEGRATIONS_ENCRYPTION_KEY);
    } catch (err) {
      return jsonResponse({ ok: false, error: 'encryption_key_missing', messageBn: err.message }, 503, request);
    }

    let verified = false;
    let httpStatus = 0;
    let status = 'partial';
    let messageBn = 'CAPI টোকেন এনক্রিপ্ট করে সংরক্ষিত হয়েছে।';
    try {
      const resp = await fetchImpl(
        `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(pixelId)}?fields=id,name`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${rawToken}`, Accept: 'application/json' },
        }
      );
      httpStatus = resp.status;
      const body = await resp.json().catch(() => ({}));
      if (resp.ok && !body.error) {
        verified = true;
        status = 'connected';
        messageBn = 'CAPI টোকেন এনক্রিপ্ট করে সংরক্ষণ ও Meta Graph API-তে যাচাই সম্পন্ন হয়েছে।';
      } else {
        messageBn = `টোকেন সংরক্ষিত হয়েছে, তবে Meta যাচাই ব্যর্থ: ${redactSecret(
          (body && body.error && body.error.message) || `HTTP ${resp.status}`,
          rawToken
        )}`;
      }
    } catch (err) {
      messageBn = `টোকেন সংরক্ষিত হয়েছে, কিন্তু যাচাই করা যায়নি: ${redactSecret(err.message, rawToken)}`;
    }

    const savedAtMs = Date.now();
    const metaPayload = {
      configured: true,
      env: targetEnv,
      last4: maskLast4(rawToken),
      pixelId,
      status,
      verified,
      updatedAt: new Date(savedAtMs).toISOString(),
    };
    await env.INTEGRATIONS_KV.put(`${kvPrefix}meta_ads_secret`, encrypted);
    await env.INTEGRATIONS_KV.put(`${kvPrefix}meta_ads_meta`, JSON.stringify(metaPayload));
    // Cache encrypted ciphertext + metadata in-isolate to survive KV eventual-consistency lag (~60s)
    inMemoryMetaSecret[targetEnv] = { encrypted, savedAt: savedAtMs };
    inMemoryMetaMeta[targetEnv] = { meta: metaPayload, savedAt: savedAtMs };

    return jsonResponse(
      {
        ok: true,
        set: true,
        configured: true,
        env: targetEnv,
        last4: maskLast4(rawToken),
        pixelId,
        verified,
        status,
        httpStatus,
        updatedAt: metaPayload.updatedAt,
        messageBn,
      },
      200,
      request
    );
  }

  // --- DELETE /api/admin/integrations/:id/revoke-key ---
  const revokeMatch = pathname.match(/^\/api\/admin\/integrations\/([^/]+)\/revoke-key$/);
  if (revokeMatch && request.method === 'DELETE') {
    const authResult = await authorizeAdminRequest(request, env, fetchImpl);
    if (!authResult.ok) {
      return jsonResponse(
        {
          ok: false,
          error: 'unauthorized',
          reason: authResult.reason,
          messageBn: 'অননুমোদিত অনুরোধ: বৈধ অ্যাডমিন টোকেন প্রয়োজন।',
        },
        401,
        request
      );
    }
    const rawId = decodeURIComponent(revokeMatch[1] || '').trim().toLowerCase();
    const cleanId = rawId.replace(/_(test|production)$/i, '');
    if (cleanId === 'meta_ads') {
      inMemoryMetaSecret[targetEnv] = null;
      inMemoryMetaMeta[targetEnv] = null;
      if (env && env.INTEGRATIONS_KV && typeof env.INTEGRATIONS_KV.delete === 'function') {
        await env.INTEGRATIONS_KV.delete(`${kvPrefix}meta_ads_secret`).catch(() => {});
        await env.INTEGRATIONS_KV.delete(`${kvPrefix}meta_ads_meta`).catch(() => {});
        if (targetEnv === 'test') {
          await env.INTEGRATIONS_KV.delete('meta_ads_secret').catch(() => {});
          await env.INTEGRATIONS_KV.delete('meta_ads_meta').catch(() => {});
        }
      }
      return jsonResponse(
        {
          ok: true,
          revoked: true,
          configured: false,
          hasCapiToken: false,
          env: targetEnv,
          messageBn: 'CAPI টোকেন মুছে ফেলা হয়েছে।',
        },
        200,
        request
      );
    }
    if (cleanId === 'steadfast' && env && env.INTEGRATIONS_KV && typeof env.INTEGRATIONS_KV.delete === 'function') {
      await env.INTEGRATIONS_KV.delete(`${kvPrefix}steadfast_secret`).catch(() => {});
      await env.INTEGRATIONS_KV.delete(`${kvPrefix}steadfast_meta`).catch(() => {});
      if (targetEnv === 'test') {
        await env.INTEGRATIONS_KV.delete('steadfast_secret').catch(() => {});
        await env.INTEGRATIONS_KV.delete('steadfast_meta').catch(() => {});
      }
      if (inMemorySteadfast.meta?.targetEnv === targetEnv) { inMemorySteadfast.secret = null; inMemorySteadfast.meta = null; } return jsonResponse({ ok: true, revoked: true, env: targetEnv }, 200, request);
    }
    return jsonResponse({ ok: false, error: 'unsupported_integration', env: targetEnv }, 404, request);
  }

  // --- CarryBee booking: POST /api/courier/create-consignment (courier=carrybee) ---
  if (pathname === '/api/courier/create-consignment' && request.method === 'POST') {
    const cbParsed = await safeReadJson(request.clone()); const cbBody = cbParsed && cbParsed.ok ? cbParsed.data || {} : cbParsed || {};
    if (cbBody && String(cbBody.courier || '').toLowerCase() === 'carrybee') {
      const authResult = await authorizeAdminRequest(request, env, fetchImpl);
      if (!authResult.ok) return jsonResponse({ ok: false, error: authResult.error || 'Unauthorized' }, 401, request);
      const cbMetaRaw = await env.INTEGRATIONS_KV.get(targetEnv + ':carrybee_meta').catch(() => null); const cbMeta = cbMetaRaw ? JSON.parse(cbMetaRaw) : null;
      if (!cbMeta || cbMeta.status !== 'connected' || cbMeta.verified !== true) return jsonResponse({ ok: false, error: 'CarryBee connection is not verified yet. Run Test Connection in Integrations first.' }, 409, request);
      const enc = (await env.INTEGRATIONS_KV.get(targetEnv + ':carrybee_secret')) || (await env.INTEGRATIONS_KV.get('carrybee_secret'));
      if (!enc) return jsonResponse({ ok: false, error: 'CarryBee credentials are missing on the server.' }, 409, request);
      let cbSecret = {};
      try { cbSecret = JSON.parse(await decryptSecret(enc, env.INTEGRATIONS_ENCRYPTION_KEY)); } catch (e) { return jsonResponse({ ok: false, error: 'CarryBee credentials could not be read on the server.' }, 500, request); }
      const cbBase = String(cbSecret.baseUrl || cbMeta.baseUrl || cbBody.carrybeeBaseUrl || 'https://sandbox.carrybee.com').replace(/\/+$/, '');
      const cbHeaders = { 'Content-Type': 'application/json', 'Client-ID': String(cbSecret.clientId || ''), 'Client-Secret': String(cbSecret.clientSecret || ''), 'Client-Context': String(cbSecret.clientContext || '') };
      if (!cbHeaders['Client-ID'] || !cbHeaders['Client-Secret'] || !cbHeaders['Client-Context']) return jsonResponse({ ok: false, error: 'CarryBee credentials are incomplete on the server.' }, 409, request);
      const recipientAddress = String(cbBody.recipientAddress || cbBody.recipient_address || 'Dhaka');
      const pickId = (obj, keys) => { if (!obj || typeof obj !== 'object') return null; for (const k of keys) { if (obj[k] != null && obj[k] !== '') return obj[k]; } for (const v of Object.values(obj)) { const r = pickId(v, keys); if (r != null) return r; } return null; };
      let cityId = cbBody.cityId || cbBody.city_id || null;
      let zoneId = cbBody.zoneId || cbBody.zone_id || null;
      let areaId = cbBody.areaId || cbBody.area_id || null;
      if (!cityId || !zoneId) {
        try {
          const adRes = await fetchImpl(cbBase + '/api/v2/address-details', { method: 'POST', headers: cbHeaders, body: JSON.stringify({ query: recipientAddress }) });
          const ad = await adRes.json().catch(() => null);
          const d = (ad && ad.data) || ad;
          cityId = cityId || pickId(d, ['city_id', 'cityId']);
          zoneId = zoneId || pickId(d, ['zone_id', 'zoneId']);
          areaId = areaId || pickId(d, ['area_id', 'areaId']);
        } catch (e) {}
      }
      if (!cityId || !zoneId) {
        try {
          const cRes = await fetchImpl(cbBase + '/api/v2/cities', { headers: cbHeaders, signal: AbortSignal.timeout(8000) });
          const cJson = await cRes.json().catch(() => null);
          const cities = (cJson && cJson.data && cJson.data.cities) || [];
          const addrLc = recipientAddress.toLowerCase();
          const city = cities.find((c) => c && c.name && addrLc.includes(String(c.name).toLowerCase())) || cities.find((c) => c && String(c.name).toLowerCase() === 'dhaka') || cities[0];
          if (city) {
            cityId = cityId || city.id;
            const zRes = await fetchImpl(cbBase + '/api/v2/cities/' + cityId + '/zones', { headers: cbHeaders, signal: AbortSignal.timeout(8000) });
            const zJson = await zRes.json().catch(() => null);
            const zones = (zJson && zJson.data && zJson.data.zones) || [];
            const zone = zones.find((z) => z && z.name && addrLc.includes(String(z.name).toLowerCase())) || zones[0];
            if (zone) zoneId = zoneId || zone.id;
          }
        } catch (e) {}
      }
      if (!cityId || !zoneId) return jsonResponse({ ok: false, error: 'CarryBee city/zone could not be resolved for this address.' }, 422, request);
      if (!areaId) { try { const aRes = await fetchImpl(cbBase + '/api/v2/cities/' + cityId + '/zones/' + zoneId + '/areas', { headers: cbHeaders, signal: AbortSignal.timeout(8000) }); const aJson = await aRes.json().catch(() => null); const areas = (aJson && aJson.data && (aJson.data.areas || aJson.data)) || []; if (Array.isArray(areas) && areas[0]) areaId = areas[0].id; } catch (e) {} }
      if (!areaId) { try { const aRes2 = await fetchImpl(cbBase + '/api/v2/zones/' + zoneId + '/areas', { headers: cbHeaders, signal: AbortSignal.timeout(8000) }); const aJson2 = await aRes2.json().catch(() => null); const areas2 = (aJson2 && aJson2.data && (aJson2.data.areas || aJson2.data)) || []; if (Array.isArray(areas2) && areas2[0]) areaId = areas2[0].id; } catch (e) {} }
      const orderPayload = { store_id: String(cbSecret.storeId || cbMeta.storeId || cbBody.carrybeeStoreId || 10053), merchant_order_id: String(cbBody.merchant_order_id || cbBody.invoice || cbBody.orderId || ''), delivery_type: 1, product_type: 1, recipient_name: String(cbBody.recipient_name || cbBody.recipientName || 'Customer'), recipient_phone: String(cbBody.recipient_phone || cbBody.recipientPhone || ''), recipient_address: (recipientAddress.length >= 10 ? recipientAddress : (recipientAddress + ', Dhaka, Bangladesh')).slice(0, 200), city_id: Number(cityId), zone_id: Number(zoneId), item_weight: Number(cbBody.item_weight || cbBody.itemWeight || 0.5), item_quantity: Number(cbBody.item_quantity || cbBody.itemQuantity || 1), collectable_amount: Number(cbBody.amount_to_collect || cbBody.collectable_amount || cbBody.codAmount || 0), item_description: String(cbBody.item_description || cbBody.note || cbBody.invoice || 'Parcel'), special_instruction: String(cbBody.special_instruction || cbBody.note || '') };
      if (areaId) if (areaId) orderPayload.area_id = Number(areaId); orderPayload.item_weight = Math.max(500, Math.round(orderPayload.item_weight <= 10 ? orderPayload.item_weight * 1000 : orderPayload.item_weight)); if (!orderPayload.special_instruction) delete orderPayload.special_instruction;
      let oRes; try { oRes = await fetchImpl(cbBase + '/api/v2/orders', { method: 'POST', headers: cbHeaders, body: JSON.stringify(orderPayload), signal: AbortSignal.timeout(20000) }); } catch (e) { return jsonResponse({ ok: false, error: 'CarryBee booking request failed: ' + (e && e.message ? e.message : 'network') }, 200, request); }
      const oJson = await oRes.json().catch(() => null);
      const order = (oJson && oJson.data && (oJson.data.order || oJson.data)) || null;
      const consignmentId = order && (order.consignment_id || order.consignmentId || order.order_id || order.tracking_code || order.trackingCode || order.id) || (oJson && oJson.data && (oJson.data.consignment_id || oJson.data.order_id || oJson.data.tracking_code));
      if (!oRes.ok || !oJson || oJson.error === true || !consignmentId) { const cbErr = ((oJson && typeof oJson.message === 'string' && oJson.message) || 'CarryBee booking failed') + ' ' + JSON.stringify((oJson && (oJson.errors || oJson.data)) || {}).slice(0, 300) + ' city=' + cityId + ' zone=' + zoneId + ' area=' + areaId + ' store=' + orderPayload.store_id + ' collect=' + orderPayload.collectable_amount + ' phone=' + orderPayload.recipient_phone || (oJson && oJson.error_message) || ('CarryBee booking failed (HTTP ' + oRes.status + ')'); return jsonResponse({ ok: false, error: cbErr, message: cbErr + ' resp=' + JSON.stringify(oJson).slice(0, 400), details: oJson }, 200, request); }
      return jsonResponse({ ok: true, success: true, courier: 'carrybee', consignmentId: String(consignmentId), trackingCode: String(order.tracking_id || order.tracking_code || consignmentId), order }, 200, request);
    }
  }
  // --- CarryBee test: POST /api/admin/integrations/carrybee/test ---
  if (pathname === '/api/admin/integrations/carrybee/test' && request.method === 'POST') {
    const authResult = await authorizeAdminRequest(request, env, fetchImpl);
    if (!authResult.ok) return jsonResponse({ ok: false, error: authResult.error || 'Unauthorized' }, 401, request);
    const cbMetaRaw = await env.INTEGRATIONS_KV.get(targetEnv + ':carrybee_meta').catch(() => null); const cbMeta = cbMetaRaw ? JSON.parse(cbMetaRaw) : {};
    const enc = (await env.INTEGRATIONS_KV.get(targetEnv + ':carrybee_secret')) || (await env.INTEGRATIONS_KV.get('carrybee_secret'));
    if (!enc) return jsonResponse({ ok: false, error: 'CarryBee credentials are missing on the server.' }, 409, request);
    let cbSecret = {};
    try { cbSecret = JSON.parse(await decryptSecret(enc, env.INTEGRATIONS_ENCRYPTION_KEY)); } catch (e) { return jsonResponse({ ok: false, error: 'CarryBee credentials could not be read on the server.' }, 500, request); }
    const cbBase = String(cbSecret.baseUrl || cbMeta.baseUrl || 'https://sandbox.carrybee.com').replace(/\/+$/, '');
    const cbHeaders = { 'Content-Type': 'application/json', 'Client-ID': String(cbSecret.clientId || ''), 'Client-Secret': String(cbSecret.clientSecret || ''), 'Client-Context': String(cbSecret.clientContext || '') };
    const testedAt = new Date().toISOString();
    let ok = false; let message = '';
    try {
      const r = await fetchImpl(cbBase + '/api/v2/cities', { headers: cbHeaders, signal: AbortSignal.timeout(8000) });
      const j = await r.json().catch(() => null);
      ok = r.ok && !!j && j.error !== true;
      message = ok ? 'CarryBee connection verified' : ((j && j.message) || ('CarryBee test failed (HTTP ' + r.status + ')'));
    } catch (e) { message = 'CarryBee test request failed'; }
    const storeId = Number(cbSecret.storeId || cbMeta.storeId || 10053);
    const nextMeta = { ...cbMeta, status: ok ? 'connected' : (cbMeta.status || 'disconnected'), verified: ok, baseUrl: cbBase, storeId, lastTestedAt: testedAt, lastTestStatus: ok ? 'passed' : 'failed', lastTestMessageBn: message, verifiedAt: ok ? testedAt : (cbMeta.verifiedAt || null) };
    await env.INTEGRATIONS_KV.put(targetEnv + ':carrybee_meta', JSON.stringify(nextMeta));
    return jsonResponse({ ok, verified: ok, baseUrl: cbBase, storeId, storeName: 'CarryBee store ' + storeId, lastTestedAt: testedAt, message, error: ok ? undefined : message }, 200, request);
  }
  // --- POST /api/admin/integrations/pathao/connect ---
  if (pathname === '/api/courier/create-consignment' && request.method === 'POST') { const authResult = await authorizeAdminRequest(request, env, fetchImpl); if (!authResult.ok) return jsonResponse({ success: false, error: authResult.error || 'Unauthorized' }, authResult.status || 401, request); const parsed = await safeReadJson(request); const body = parsed.ok ? parsed.data || {} : {}; if (String(body.courier || '').toLowerCase() === 'redx') { let rxToken = ''; let rxBase = 'https://sandbox.redx.com.bd/v1.0.0-beta'; let rxStore = ''; try { const enc = await env.INTEGRATIONS_KV.get(targetEnv + ':redx_secret'); if (enc) { const stored = JSON.parse(await decryptSecret(enc, env.INTEGRATIONS_ENCRYPTION_KEY)); rxToken = String(stored.accessToken || '').trim(); rxBase = stored.baseUrl || rxBase; rxStore = String(stored.storeId || ''); } } catch { /* ignore */ } if (!rxToken) return jsonResponse({ success: false, error: 'redx_not_configured', message: 'RedX credentials are not configured' }, 400, request); const rxHeaders = { 'API-ACCESS-TOKEN': 'Bearer ' + rxToken, 'Content-Type': 'application/json', Accept: 'application/json' }; const rxAreasRes = await fetchImpl(rxBase + '/areas', { headers: rxHeaders }); const rxAreasData = await rxAreasRes.json().catch(() => null); const rxAreas = Array.isArray(rxAreasData?.areas) ? rxAreasData.areas : []; const rxArea = rxAreas.find((a) => String(a.name || '').toLowerCase().includes('dhanmondi')) || rxAreas.find((a) => String(a.name || '').toLowerCase().includes('dhaka')) || rxAreas[0]; const rxStoresRes = await fetchImpl(rxBase + '/pickup-stores', { headers: rxHeaders }); const rxStoresData = await rxStoresRes.json().catch(() => null); const rxStores = Array.isArray(rxStoresData?.pickup_stores) ? rxStoresData.pickup_stores : (Array.isArray(rxStoresData?.data) ? rxStoresData.data : []); const rxPayload = { customer_name: String(body.recipientName || 'KenaX Test Customer'), customer_phone: String(body.recipientPhone || ''), delivery_area: rxArea?.name || 'Dhanmondi', delivery_area_id: rxArea?.id, customer_address: String(body.recipientAddress || ''), merchant_invoice_id: String(body.invoice || body.orderId || ('KENAX-TEST-' + Date.now())), cash_collection_amount: String(body.codAmount ?? 0), parcel_weight: 500, instruction: String(body.note || 'KenaX TEST sandbox booking - do not deliver'), value: Number(body.codAmount || 100), is_closed_box: true, pickup_store_id: Number(body.storeId || rxStore || rxStores[0]?.id || 0), parcel_details_json: [{ name: 'KenaX Test Parcel', category: 'general', value: Number(body.codAmount || 100) }] }; const rxResp = await fetchImpl(rxBase + '/parcel', { method: 'POST', headers: rxHeaders, body: JSON.stringify(rxPayload) }); const rxData = await rxResp.json().catch(() => null); const rxTracking = rxData?.tracking_id || rxData?.trackingId || ''; if (!rxResp.ok || !rxTracking) return jsonResponse({ success: false, error: 'redx_create_failed', message: rxData?.message || rxData?.error || ('RedX booking failed HTTP ' + rxResp.status) }, 502, request); return jsonResponse({ success: true, trackingCode: String(rxTracking), consignmentId: String(rxTracking), courierStatus: 'Pending', message: 'RedX parcel booked' }, 200, request); } if (String(body.courier || '').toLowerCase() !== 'pathao') return jsonResponse({ success: false, error: 'unsupported_courier', message: 'Only Pathao and RedX booking are supported by this route' }, 400, request); const creds = await loadStoredPathaoCredentials(env, targetEnv); if (!creds) return jsonResponse({ success: false, error: 'pathao_not_configured', message: 'Pathao credentials are not configured' }, 400, request); const base = String(creds.baseUrl || 'https://courier-api-sandbox.pathao.com').replace(/\/$/, ''); const tokenRes = await fetchImpl(`${base}/aladdin/api/v1/issue-token`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ client_id: Number(creds.clientId) || creds.clientId, client_secret: creds.clientSecret, username: creds.username, password: creds.password, grant_type: 'password' }) }); const tokenJson = await tokenRes.json().catch(() => ({})); const accessToken = tokenJson.access_token || tokenJson.data?.access_token; if (!tokenRes.ok || !accessToken) return jsonResponse({ success: false, error: 'pathao_auth_failed', message: tokenJson.message || 'Pathao authentication failed' }, 502, request); let pathaoStoreId = Number(body.storeId || body.store_id || 0); if (!pathaoStoreId) { try { const storesRes = await fetchImpl(`${base}/aladdin/api/v1/stores`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } }); const storesJson = await storesRes.json().catch(() => ({})); const storesList = Array.isArray(storesJson?.data?.data) ? storesJson.data.data : (Array.isArray(storesJson?.data) ? storesJson.data : []); const chosenStore = storesList.find((s) => s && (s.is_default_store || s.is_default) && s.is_active !== 0 && s.is_active !== false) || storesList.find((s) => s && s.is_active !== 0 && s.is_active !== false) || storesList[0] || null; pathaoStoreId = Number(chosenStore?.store_id || chosenStore?.id || creds.storeId || creds.store_id || 0); } catch {} } if (!pathaoStoreId) return jsonResponse({ ok: false, error: 'pathao_store_not_found', message: 'Pathao store not found for this account - create or select a Pathao store first' }, 422, request); const orderRes = await fetchImpl(`${base}/aladdin/api/v1/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ store_id: pathaoStoreId, merchant_order_id: String(body.invoice || body.orderId || ''), recipient_name: String(body.recipientName || ''), recipient_phone: String(body.recipientPhone || ''), recipient_address: String(body.recipientAddress || ''), recipient_city: 1, recipient_zone: 1, recipient_area: 1, delivery_type: 48, item_type: 2, special_instruction: String(body.note || ''), item_quantity: 1, item_weight: 0.5, amount_to_collect: Number(body.codAmount || 0), item_description: String(body.invoice || 'KenaX order') }) }); const orderJson = await orderRes.json().catch(() => ({})); const data = orderJson.data || orderJson; const trackingCode = data.consignment_id || data.tracking_id || data.merchant_order_id || ''; if (!orderRes.ok || !trackingCode) return jsonResponse({ success: false, error: 'pathao_create_failed', message: [orderJson.message, orderJson.errors ? JSON.stringify(orderJson.errors) : ''].filter(Boolean).join(' ') || JSON.stringify(orderJson.errors || orderJson) }, 502, request); return jsonResponse({ success: true, trackingCode: String(trackingCode), consignmentId: String(trackingCode), courierStatus: data.order_status || 'Pending', message: orderJson.message || 'Pathao parcel booked' }, 200, request); } if (pathname === '/api/admin/integrations/tiktok_ads/connect' && request.method === 'POST') { const authResult = await authorizeAdminRequest(request, env, fetchImpl); if (!authResult.ok) return jsonResponse({ ok:false, tested:false, error:'unauthorized', reason:authResult.reason },401,request); const parsed=await safeReadJson(request); if(!parsed.ok) return jsonResponse({ok:false,tested:true,error:'invalid_json'},400,request); const pc=(parsed.data&&parsed.data.publicConfig)||{}; const sec=(parsed.data&&parsed.data.secrets)||{}; const pixelId=String(pc.pixelId||'').trim(); const token=String(sec.eventsApiToken||sec.accessToken||'').trim(); const testEventCode=String(pc.testEventCode||'').trim(); if(!pixelId||token.length<12||/\s/.test(token)||token.includes('•')) return jsonResponse({ok:false,tested:true,error:'TikTok Pixel ID ও সঠিক Events API token দিন।',result:{ok:false,status:'error',messageBn:'TikTok Pixel ID ও সঠিক Events API token দিন।'}},400,request); if(!env||!env.INTEGRATIONS_KV||!env.INTEGRATIONS_ENCRYPTION_KEY) return jsonResponse({ok:false,tested:true,error:'integrations_storage_not_configured',result:{ok:false,status:'error',messageBn:'Server Vault storage configured নয়।'}},503,request); let encrypted; try{encrypted=await encryptSecret(token,env.INTEGRATIONS_ENCRYPTION_KEY);}catch(e){return jsonResponse({ok:false,tested:true,error:'encryption_key_missing'},503,request);} const now=new Date().toISOString(); const meta={configured:true,verified:false,status:'connected',env:targetEnv,pixelId,testEventCode,last4:maskLast4(token),updatedAt:now}; await env.INTEGRATIONS_KV.put(kvPrefix+'tiktok_ads_secret',encrypted); await env.INTEGRATIONS_KV.put(kvPrefix+'tiktok_ads_meta',JSON.stringify(meta)); return jsonResponse({ok:true,tested:true,configured:true,status:'connected',last4:meta.last4,pixelId,result:{ok:true,status:'connected',messageBn:'TikTok Events API token Server Vault-এ encrypted সংরক্ষিত হয়েছে।',extraMetrics:{configured:true,last4:meta.last4}}},200,request); } if (pathname === '/api/admin/integrations/tiktok_ads/replace-key' && request.method === 'POST') { const authResult = await authorizeAdminRequest(request, env, fetchImpl); if (!authResult.ok) return jsonResponse({ ok:false, error:'unauthorized', reason:authResult.reason },401,request); const parsed=await safeReadJson(request); const sec=(parsed.data&&parsed.data.secrets)||{}; const pc=(parsed.data&&parsed.data.publicConfig)||{}; const token=String(sec.eventsApiToken||sec.accessToken||sec.apiKey||'').trim(); if(token.length<12||/\s/.test(token)||token.includes('•')) return jsonResponse({ok:false,tested:true,error:'সঠিক TikTok Events API token দিন।'},400,request); if(!env||!env.INTEGRATIONS_KV||!env.INTEGRATIONS_ENCRYPTION_KEY) return jsonResponse({ok:false,error:'integrations_storage_not_configured'},503,request); let meta={}; try{const raw=await env.INTEGRATIONS_KV.get(kvPrefix+'tiktok_ads_meta'); if(raw) meta=JSON.parse(raw);}catch{} const pixelId=String(pc.pixelId||meta.pixelId||'').trim(); const now=new Date().toISOString(); const next={...meta,configured:true,status:'connected',env:targetEnv,pixelId,testEventCode:String(pc.testEventCode||meta.testEventCode||''),last4:maskLast4(token),updatedAt:now}; await env.INTEGRATIONS_KV.put(kvPrefix+'tiktok_ads_secret',await encryptSecret(token,env.INTEGRATIONS_ENCRYPTION_KEY)); await env.INTEGRATIONS_KV.put(kvPrefix+'tiktok_ads_meta',JSON.stringify(next)); return jsonResponse({ok:true,tested:true,configured:true,status:'connected',last4:next.last4,pixelId,result:{ok:true,status:'connected',messageBn:'TikTok Events API token Server Vault-এ encrypted সংরক্ষিত হয়েছে।',extraMetrics:{configured:true,last4:next.last4}}},200,request); } if ((pathname === '/api/admin/integrations/tiktok_ads/test' || pathname === '/api/admin/integrations/tiktok_ads/reconnect') && request.method === 'POST') { const authResult = await authorizeAdminRequest(request, env, fetchImpl); if (!authResult.ok) return jsonResponse({ ok:false, error:'unauthorized', reason:authResult.reason },401,request); let meta=null; try{const raw=env&&env.INTEGRATIONS_KV?await env.INTEGRATIONS_KV.get(kvPrefix+'tiktok_ads_meta'):null; if(raw) meta=JSON.parse(raw);}catch{} const configured=Boolean(meta&&meta.configured); return jsonResponse({ok:configured,tested:true,configured,status:configured?'connected':'not_configured',last4:meta?.last4||'',pixelId:meta?.pixelId||'',result:{ok:configured,status:configured?'connected':'not_configured',messageBn:configured?'TikTok Events API token সংরক্ষিত আছে।':'TikTok token এখনো সেভ হয়নি।'}},configured?200:400,request); } if (pathname === '/api/admin/integrations/tiktok_ads/disconnect' && request.method === 'POST') { const authResult = await authorizeAdminRequest(request, env, fetchImpl); if (!authResult.ok) return jsonResponse({ ok:false, error:'unauthorized', reason:authResult.reason },401,request); if(env&&env.INTEGRATIONS_KV){await env.INTEGRATIONS_KV.delete(kvPrefix+'tiktok_ads_secret'); await env.INTEGRATIONS_KV.delete(kvPrefix+'tiktok_ads_meta');} return jsonResponse({ok:true,status:'disconnected',result:{ok:true,status:'disconnected',messageBn:'TikTok সংযোগ বিচ্ছিন্ন হয়েছে।'}},200,request); }  if ((pathname === '/api/admin/integrations/sendx_bd/connect' || pathname === '/api/admin/integrations/sendx_bd/replace-key' || pathname === '/api/admin/integrations/sendx_bd/test' || pathname === '/api/admin/integrations/sendx_bd/reconnect') && request.method === 'POST') { const authResult = await authorizeAdminRequest(request, env, fetchImpl); if (!authResult.ok) return jsonResponse({ ok:false, tested:false, error:'unauthorized', reason:authResult.reason },401,request); const parsed = await safeReadJson(request); const pc=(parsed.data&&parsed.data.publicConfig)||{}; const sec=(parsed.data&&parsed.data.secrets)||{}; let apiKey=String(sec.apiKey||sec.sendxApiKey||'').trim().replace(/^Bearer\s+/i,''); const senderId=String(pc.senderId||'').trim(); if (!apiKey && env?.INTEGRATIONS_KV && env?.INTEGRATIONS_ENCRYPTION_KEY) { try { const enc=await env.INTEGRATIONS_KV.get(kvPrefix+'sendx_secret'); if(enc){ const s=JSON.parse(await decryptSecret(enc,env.INTEGRATIONS_ENCRYPTION_KEY)); apiKey=String(s.apiKey||'').trim(); } } catch {} } if (apiKey.length<8 || /\s/.test(apiKey) || apiKey.includes('•')) return jsonResponse({ok:false,tested:true,error:'সঠিক SendX API Key দিন।',result:{ok:false,status:'error',messageBn:'সঠিক SendX API Key দিন।'}},400,request); if (!env?.INTEGRATIONS_KV || !env?.INTEGRATIONS_ENCRYPTION_KEY) return jsonResponse({ok:false,tested:true,error:'integrations_storage_not_configured',result:{ok:false,status:'error',messageBn:'Server Vault storage configured নয়।'}},503,request); const base='https://sendxbd.sadikulislam45974.workers.dev'; let resp,data; try { resp=await fetchImpl(base+'/api/v1/balance',{headers:{Authorization:'Bearer '+apiKey,Accept:'application/json'}}); data=await resp.json().catch(()=>null); } catch(e){ return jsonResponse({ok:false,tested:true,error:'SendX server unreachable',result:{ok:false,status:'error',messageBn:'SendX server-এ পৌঁছানো যায়নি।'}},502,request); } if (!resp.ok) { const msg=redactSecret(String(data?.message||data?.error||('SendX verification failed HTTP '+resp.status)),apiKey); return jsonResponse({ok:false,tested:true,error:msg,result:{ok:false,status:'error',httpStatus:resp.status,messageBn:'SendX API Key যাচাই ব্যর্থ — সংযুক্ত করা হয়নি।'}},resp.status>=400&&resp.status<500?resp.status:502,request); } const bal=data?.data||data||{}; const remainingSms=Number(bal.remainingSms??bal.remaining_sms??bal.smsBalance??bal.balanceSms??bal.credits??NaN); const balanceBdt=Number(bal.balanceBdt??bal.balance_bdt??bal.balance??NaN); const isSandbox=Boolean((bal.isSandbox??bal.sandbox??/sandbox|test/i.test(String(bal.mode||bal.planName||bal.plan||'')))||targetEnv==='test'); const now=new Date().toISOString(); const meta={configured:true,verified:true,status:'connected',env:targetEnv,baseUrl:base,senderId,last4:maskLast4(apiKey),isSandbox,remainingSms:Number.isFinite(remainingSms)?remainingSms:null,lastBalanceBdt:Number.isFinite(balanceBdt)?balanceBdt:null,planName:String(bal.planName||bal.plan||''),gatewayOnline:typeof bal.gatewayOnline==='boolean'?bal.gatewayOnline:null,lastTestedAt:now,updatedAt:now}; await env.INTEGRATIONS_KV.put(kvPrefix+'sendx_secret',await encryptSecret(JSON.stringify({apiKey,senderId,baseUrl:base}),env.INTEGRATIONS_ENCRYPTION_KEY)); await env.INTEGRATIONS_KV.put(kvPrefix+'sendx_meta',JSON.stringify(meta)); return jsonResponse({ok:true,tested:true,configured:true,status:'connected',last4:meta.last4,publicConfig:{senderId,baseUrl:base,isSandbox,remainingSms:meta.remainingSms,lastBalanceBdt:meta.lastBalanceBdt,planName:meta.planName,gatewayOnline:meta.gatewayOnline},result:{ok:true,status:'connected',messageBn:isSandbox?'SendX Sandbox যাচাইকৃত ও সংযুক্ত হয়েছে — আসল SMS যাবে না।':'SendX BD যাচাইকৃত ও সংযুক্ত হয়েছে।',extraMetrics:{configured:true,last4:meta.last4,isSandbox,remainingSms:meta.remainingSms}}},200,request); } if (pathname === '/api/admin/integrations/sendx_bd/disconnect' && request.method === 'POST') { const authResult=await authorizeAdminRequest(request,env,fetchImpl); if(!authResult.ok) return jsonResponse({ok:false,error:'unauthorized',reason:authResult.reason},401,request); if(env?.INTEGRATIONS_KV){await env.INTEGRATIONS_KV.delete(kvPrefix+'sendx_secret'); await env.INTEGRATIONS_KV.delete(kvPrefix+'sendx_meta');} return jsonResponse({ok:true,status:'disconnected',result:{ok:true,status:'disconnected',messageBn:'SendX সংযোগ বিচ্ছিন্ন হয়েছে।'}},200,request); } if (pathname === '/api/admin/sendx/status' && request.method === 'GET') { const authResult=await authorizeAdminRequest(request,env,fetchImpl); if(!authResult.ok) return jsonResponse({ok:false,error:'unauthorized'},401,request); let meta=null; try{const raw=env?.INTEGRATIONS_KV?await env.INTEGRATIONS_KV.get(kvPrefix+'sendx_meta'):null; if(raw)meta=JSON.parse(raw);}catch{} const connected=Boolean(meta?.configured&&meta?.status==='connected'); return jsonResponse({ok:true,connected,status:connected?'connected':'not_configured',isSandbox:Boolean(meta?.isSandbox),remainingSms:meta?.remainingSms??null,lastBalanceBdt:meta?.lastBalanceBdt??null,planName:meta?.planName||'',gatewayOnline:meta?.gatewayOnline??null,last4:meta?.last4||'',baseUrl:meta?.baseUrl||'https://sendxbd.sadikulislam45974.workers.dev'},200,request); }
if (pathname === '/api/admin/sendx/test-sms' && request.method === 'POST') { const authResult=await authorizeAdminRequest(request,env,fetchImpl); if(!authResult.ok) return jsonResponse({ok:false,success:false,error:'Admin session মেয়াদ শেষ — আবার login করে চেষ্টা করুন।'},401,request); const parsed=await safeReadJson(request); const body=parsed.data||{}; const to=String(body.to||'').trim(); const message=String(body.message||'KenaX BD SendX টেস্ট মেসেজ।').trim(); if(!/^01[3-9]\d{8}$/.test(to.replace(/^\+?880/,''))) return jsonResponse({ok:false,success:false,error:'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (01XXXXXXXXX)।'},400,request); let apiKey='',senderId='',meta=null; try{ const raw=env?.INTEGRATIONS_KV?await env.INTEGRATIONS_KV.get(kvPrefix+'sendx_meta'):null; if(raw)meta=JSON.parse(raw); const enc=env?.INTEGRATIONS_KV?await env.INTEGRATIONS_KV.get(kvPrefix+'sendx_secret'):null; if(enc&&env?.INTEGRATIONS_ENCRYPTION_KEY){ const sec=JSON.parse(await decryptSecret(enc,env.INTEGRATIONS_ENCRYPTION_KEY)); apiKey=String(sec.apiKey||'').trim(); senderId=String(sec.senderId||meta?.senderId||'').trim(); } }catch{} if(!apiKey) return jsonResponse({ok:false,success:false,error:'SendX সংযুক্ত নয় — আগে Connect করুন।'},400,request); const base='https://sendxbd.sadikulislam45974.workers.dev'; let resp,data; try{ resp=await fetchImpl(base+'/api/v1/sms/send',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({to,message,...(senderId?{sender_id:senderId}:{}),category:'transactional',idempotency_key:'kenax-test-'+Date.now()})}); data=await resp.json().catch(()=>null); }catch(e){ return jsonResponse({ok:false,success:false,error:'SendX server-এ পৌঁছানো যায়নি।'},502,request); } const isSandbox=Boolean(meta?.isSandbox||data?.sandbox||data?.data?.sandbox||targetEnv==='test'); if(!resp.ok){ const detail=redactSecret(String(data?.message||data?.error||('HTTP '+resp.status)),apiKey); return jsonResponse({ok:false,success:false,isSandbox,error:'SendX টেস্ট SMS ব্যর্থ: '+detail,httpStatus:resp.status},502,request); } const messageId=String(data?.messageId||data?.message_id||data?.data?.messageId||data?.data?.id||data?.id||''); return jsonResponse({ok:true,success:true,isSandbox,status:isSandbox?'simulated':'sent',messageId,message:isSandbox?'Sandbox টেস্ট SMS সিমুলেটেড হয়েছে — আসল SMS যায়নি, ব্যালেন্স কাটেনি।':'টেস্ট SMS পাঠানো হয়েছে।'},200,request); } if (pathname === '/api/admin/integrations/summary' && request.method === 'GET') { const authResult = await authorizeAdminRequest(request, env, fetchImpl); if (!authResult.ok) return jsonResponse({ ok: false, error: authResult.error || 'Unauthorized' }, authResult.status || 401, request); const readMeta = async (id) => { try { const raw = env?.INTEGRATIONS_KV ? await env.INTEGRATIONS_KV.get(`${targetEnv}:${id}_meta`) : null; return raw ? JSON.parse(raw) : null; } catch { return null; } }; const integrations = []; for (const id of ['steadfast', 'pathao', 'carrybee', 'redx']) { const meta = await readMeta(id); integrations.push({ id, kind: 'courier', status: meta?.status || 'not_configured', disconnected: !meta || meta.status !== 'connected', lastTestedAt: meta?.lastTestedAt || null, lastTestMessageBn: meta?.lastTestMessageBn || '' }); } { const meta=await readMeta('payverify'); const pvConnected=Boolean(meta?.configured); integrations.push({id:'payverify',name:'PayVerify',kind:'payment',status:pvConnected?'connected':(meta?.status||'not_configured'),disconnected:!pvConnected,publicConfig:{workerUrl:meta?.workerUrl||'',storeName:meta?.storeName||'',methods:meta?.methods||{},emptyMethods:meta?.emptyMethods||[],lastSyncedAt:meta?.lastSyncedAt||null},secretMeta:meta?.configured?{storeKey:{configured:true,last4:meta.last4||'',updatedAt:meta.updatedAt}}:{},extraMetrics:{configured:Boolean(meta?.configured),last4:meta?.last4||'',methods:meta?.methods||{}},updatedAt:meta?.updatedAt||null}); } { const meta=await readMeta('tiktok_ads'); integrations.push({id:'tiktok_ads',kind:'ads',status:meta?.status||'not_configured',disconnected:!meta||meta.status!=='connected',publicConfig:{pixelId:meta?.pixelId||'',testEventCode:meta?.testEventCode||''},secretMeta:meta?.configured?{eventsApiToken:{configured:true,last4:meta.last4||'',updatedAt:meta.updatedAt}}:{},extraMetrics:{configured:Boolean(meta?.configured),last4:meta?.last4||''},updatedAt:meta?.updatedAt||null}); } { const meta=await readMeta('sendx'); const sx=Boolean(meta?.configured&&meta?.status==='connected'); integrations.push({id:'sendx_bd',name:'SendX BD',kind:'sms',status:sx?'connected':(meta?.status||'not_configured'),disconnected:!sx,publicConfig:{senderId:meta?.senderId||'',baseUrl:meta?.baseUrl||'https://sendxbd.sadikulislam45974.workers.dev',isSandbox:Boolean(meta?.isSandbox),remainingSms:meta?.remainingSms??null,lastBalanceBdt:meta?.lastBalanceBdt??null,planName:meta?.planName||'',gatewayOnline:meta?.gatewayOnline??null},secretMeta:meta?.configured?{apiKey:{configured:true,last4:meta.last4||'',updatedAt:meta.updatedAt}}:{},extraMetrics:{configured:Boolean(meta?.configured),last4:meta?.last4||'',isSandbox:Boolean(meta?.isSandbox),remainingSms:meta?.remainingSms??null},updatedAt:meta?.updatedAt||null}); } integrations.push(await messengerSummaryEntry(env, targetEnv)); const xadikState = await readXadikWidgetConfig(env, targetEnv, fetchImpl); integrations.push({ id: 'xadik_ai', kind: 'ai_widget', status: xadikState.status, disconnected: !xadikState.enabled, connected: xadikState.connected, botOnline: xadikState.botOnline, error: xadikState.error, lastTestOk: xadikState.xadikConfirmed ? true : xadikState.status === 'error' ? false : null, lastTestedAt: xadikState.lastCheckedAt || xadikState.updatedAt || null, lastTestMessageBn: xadikState.xadikConfirmed ? `XADIK AI দুই পাশে সংযুক্ত (${xadikState.widgetId})` : xadikState.status === 'pending' ? 'XADIK AI নিশ্চিতকরণের অপেক্ষায় আছে' : xadikState.lastError || '', publicConfig: { widgetId: xadikState.widgetId, widgetEnabled: xadikState.widgetEnabled, storeBaseUrl: xadikState.storeBaseUrl, workerBaseUrl: xadikState.workerBaseUrl, xadikConfirmed: xadikState.xadikConfirmed, connected: xadikState.connected, botOnline: xadikState.botOnline, remoteStatus: xadikState.remoteStatus }, extraMetrics: { widgetId: xadikState.widgetId, widgetEnabled: xadikState.widgetEnabled, storeBaseUrl: xadikState.storeBaseUrl, workerBaseUrl: xadikState.workerBaseUrl, xadikConfirmed: xadikState.xadikConfirmed, connected: xadikState.connected, botOnline: xadikState.botOnline, remoteStatus: xadikState.remoteStatus, apiKeyConfigured: xadikState.apiKeyConfigured, apiKeyLast4: xadikState.apiKeyLast4, healthChecked: xadikState.healthChecked, permissionsChecked: xadikState.permissionsChecked, lastCheckedAt: xadikState.lastCheckedAt, lastSyncedAt: xadikState.lastSyncedAt, lastConnectedAt: xadikState.lastConnectedAt, lastDisconnectedAt: xadikState.lastDisconnectedAt, lastError: xadikState.lastError, lastErrorCode: xadikState.lastErrorCode }, updatedAt: xadikState.updatedAt }); const aiBrains = await buildConnectedAiBrains(env, targetEnv, decryptSecret, fetchImpl); for (const b of aiBrains) { if (b.provider === 'xadik_ai') continue; const existingIdx = integrations.findIndex((it) => it.id === b.provider); const entry = { id: b.provider, name: b.name, kind: 'ai', status: 'connected', disconnected: false, lastTestedAt: b.lastTestedAt || null, lastTestOk: true, lastTestMessageBn: b.lastTestMessage || '', publicConfig: { model: b.model }, secretMeta: b.hasKey ? { apiKey: { configured: true, last4: String(b.maskedKey || '').slice(-4), updatedAt: b.updatedAt } } : {}, extraMetrics: { model: b.model, storageBackend: b.storageBackend } }; if (existingIdx >= 0) integrations[existingIdx] = entry; else integrations.push(entry); } return jsonResponse({ ok: true, integrations, customCouriers: [], manualCouriers: [] }, 200, request); } if (pathname === '/api/admin/integrations/carrybee/connect' && request.method === 'POST') { const authResult = await authorizeAdminRequest(request, env, fetchImpl); if (!authResult.ok) return jsonResponse({ ok: false, tested: false, error: 'unauthorized', reason: authResult.reason }, 401, request); const parsed = await safeReadJson(request); if (!parsed.ok) return jsonResponse({ ok: false, tested: true, error: 'invalid_json' }, 400, request); const pc = (parsed.data && parsed.data.publicConfig) || {}; const sec = (parsed.data && parsed.data.secrets) || {}; const clientId = String(pc.clientId || sec.clientId || '').trim(); const clientSecret = String(sec.apiKey || sec.clientSecret || '').trim(); const clientContext = String(sec.clientContext || pc.clientContext || '').trim(); const storeId = String(pc.storeId || '').trim(); if (!clientId || !clientSecret || !clientContext) return jsonResponse({ ok: false, tested: true, error: 'CarryBee Client ID, Client Secret and Client Context are required.', result: { ok: false, status: 'error', httpStatus: 400, messageBn: 'CarryBee Client ID, Client Secret and Client Context are required.' } }, 400, request); const baseCheck = validateAllowedBaseUrl(pc.baseUrl, 'https://sandbox.carrybee.com', new Set(['sandbox.carrybee.com', 'developers.carrybee.com']), 'CarryBee'); if (!baseCheck.ok) return jsonResponse({ ok: false, tested: true, error: baseCheck.error, result: { ok: false, status: 'error', messageBn: baseCheck.error } }, 400, request); try { const resp = await fetchImpl(baseCheck.url + '/api/v2/cities', { method: 'GET', headers: { 'Client-ID': clientId, 'Client-Secret': clientSecret, 'Client-Context': clientContext, Accept: 'application/json' } }); const json = await resp.json().catch(() => ({})); if (!resp.ok) { const msg = redactSecret(json.message || json.error || ('CarryBee verification failed (HTTP ' + resp.status + ')'), clientSecret); return jsonResponse({ ok: false, tested: true, error: msg, result: { ok: false, status: 'error', httpStatus: resp.status, messageBn: msg } }, resp.status >= 400 && resp.status < 500 ? resp.status : 502, request); } const connectedAt = new Date().toISOString(); if (env && env.INTEGRATIONS_KV) { const encrypted = await encryptSecret(JSON.stringify({ clientId, clientSecret, clientContext, storeId, baseUrl: baseCheck.url }), env.INTEGRATIONS_ENCRYPTION_KEY); await env.INTEGRATIONS_KV.put(kvPrefix + 'carrybee_secret', encrypted); await env.INTEGRATIONS_KV.put(kvPrefix + 'carrybee_meta', JSON.stringify({ configured: true, verified: true, status: 'connected', env: targetEnv, baseUrl: baseCheck.url, storeId, last4: maskLast4(clientSecret), updatedAt: connectedAt })); } return jsonResponse({ ok: true, tested: true, result: { ok: true, status: 'connected', httpStatus: resp.status, connectedAt, messageBn: 'CarryBee connected and verified (cities API).' } }, 200, request); } catch (err) { return jsonResponse({ ok: false, tested: true, error: redactSecret(err.message || 'CarryBee API unreachable', clientSecret), result: { ok: false, status: 'error', httpStatus: 502, messageBn: 'CarryBee server unreachable.' } }, 502, request); } } if ((pathname === '/api/admin/integrations/redx/connect' || pathname === '/api/admin/integrations/redx/test') && request.method === 'POST') { const auth = await authorizeAdminRequest(request, env); if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status || 401, request); const parsedRaw = await safeReadJson(request); const parsed = parsedRaw.data || parsedRaw || {}; const pc = parsed.publicConfig || parsed.config || {}; const sec = parsed.secrets || parsed.credentials || {}; const targetEnv = parsed.env === 'production' || parsed.targetEnv === 'production' ? 'production' : 'test'; const kvPrefix = targetEnv + ':'; let accessToken = String(sec.accessToken || sec.apiKey || pc.accessToken || parsed.accessToken || '').trim().replace(/^Bearer\s+/i, ''); let baseRaw = pc.baseUrl; let storeId = String(pc.storeId || pc.pickupStoreId || '').trim(); if (!accessToken && env?.INTEGRATIONS_KV && env?.INTEGRATIONS_ENCRYPTION_KEY) { try { const enc = await env.INTEGRATIONS_KV.get(kvPrefix + 'redx_secret'); if (enc) { const stored = JSON.parse(await decryptSecret(enc, env.INTEGRATIONS_ENCRYPTION_KEY)); accessToken = String(stored.accessToken || '').trim().replace(/^Bearer\s+/i, ''); baseRaw = baseRaw || stored.baseUrl; storeId = storeId || String(stored.storeId || ''); } } catch { /* stored config unreadable */ } } if (!accessToken) return jsonResponse({ ok: false, error: 'RedX accessToken required' }, 400, request); const baseCheck = validateAllowedBaseUrl(baseRaw, 'https://openapi.redx.com.bd/v1.0.0-beta', new Set(['openapi.redx.com.bd', 'sandbox.redx.com.bd']), 'RedX'); if (!baseCheck.ok) return jsonResponse({ ok: false, error: baseCheck.error }, 400, request); try { const resp = await fetchImpl(baseCheck.url + '/areas', { headers: { 'API-ACCESS-TOKEN': 'Bearer ' + accessToken, Accept: 'application/json' } }); const data = await resp.json().catch(() => null); if (!resp.ok) return jsonResponse({ ok: false, error: 'RedX validation failed: ' + (data?.message || data?.error || ('HTTP ' + resp.status)) }, 400, request); const areas = Array.isArray(data?.areas) ? data.areas : (Array.isArray(data?.data) ? data.data : []); const nowIso = new Date().toISOString(); if (env?.INTEGRATIONS_KV && env?.INTEGRATIONS_ENCRYPTION_KEY) { const encrypted = await encryptSecret(JSON.stringify({ accessToken, baseUrl: baseCheck.url, storeId }), env.INTEGRATIONS_ENCRYPTION_KEY); await env.INTEGRATIONS_KV.put(kvPrefix + 'redx_secret', encrypted); await env.INTEGRATIONS_KV.put(kvPrefix + 'redx_meta', JSON.stringify({ configured: true, verified: true, status: 'connected', env: targetEnv, baseUrl: baseCheck.url, storeId, last4: maskLast4(accessToken), lastTestedAt: nowIso, updatedAt: nowIso })); } return jsonResponse({ ok: true, tested: true, result: { ok: true, status: 'connected', messageBn: 'RedX connected' }, verified: true, status: 'connected', env: targetEnv, baseUrl: baseCheck.url, areaCount: areas.length, last4: maskLast4(accessToken), message: 'RedX connected and validated via /areas', messageBn: 'RedX connected' }, 200, request); } catch (err) { return jsonResponse({ ok: false, error: redactSecret(err.message || 'RedX API unreachable', accessToken) }, 502, request); } } if (pathname === '/api/admin/integrations/redx/book' && request.method === 'POST') { const auth = await authorizeAdminRequest(request, env); if (!auth.ok) return jsonResponse({ ok: false, error: auth.reason || 'unauthorized' }, 401, request); const parsedRaw = await safeReadJson(request); const parsed = parsedRaw.data || parsedRaw || {}; const targetEnv = parsed.appEnv === 'production' || parsed.env === 'production' ? 'production' : 'test'; const kvPrefix = targetEnv + ':'; let accessToken = ''; let baseUrl = 'https://sandbox.redx.com.bd/v1.0.0-beta'; let storeId = ''; try { const enc = await env.INTEGRATIONS_KV.get(kvPrefix + 'redx_secret'); if (enc) { const stored = JSON.parse(await decryptSecret(enc, env.INTEGRATIONS_ENCRYPTION_KEY)); accessToken = String(stored.accessToken || '').trim(); baseUrl = stored.baseUrl || baseUrl; storeId = String(stored.storeId || ''); } } catch { /* ignore */ } if (!accessToken) return jsonResponse({ ok: false, error: 'RedX not connected' }, 400, request); const headers = { 'API-ACCESS-TOKEN': 'Bearer ' + accessToken, 'Content-Type': 'application/json', Accept: 'application/json' }; try { const areasRes = await fetchImpl(baseUrl + '/areas', { headers }); const areasData = await areasRes.json().catch(() => null); const areas = Array.isArray(areasData?.areas) ? areasData.areas : []; const areaName = String(parsed.deliveryArea || parsed.area || 'Joydebpur'); const area = areas.find((a) => String(a.name || '').toLowerCase().includes(areaName.toLowerCase())) || areas.find((a) => String(a.name || '').toLowerCase().includes('gazipur')) || areas[0]; const storesRes = await fetchImpl(baseUrl + '/pickup-stores', { headers }); const storesData = await storesRes.json().catch(() => null); const stores = Array.isArray(storesData?.pickup_stores) ? storesData.pickup_stores : (Array.isArray(storesData?.data) ? storesData.data : []); const pickupStoreId = Number(parsed.pickupStoreId || storeId || stores[0]?.id || 0); const payload = { customer_name: String(parsed.customerName || parsed.name || 'KenaX Test Customer'), customer_phone: String(parsed.customerPhone || parsed.phone || '01887713212'), delivery_area: area?.name || areaName, delivery_area_id: area?.id, customer_address: String(parsed.customerAddress || parsed.address || 'Gazipur Chowrasta, Joydebpur, Gazipur'), merchant_invoice_id: String(parsed.merchantInvoiceId || parsed.orderId || ('KENAX-TEST-' + Date.now())), cash_collection_amount: String(parsed.cashCollectionAmount ?? parsed.codAmount ?? 0), parcel_weight: Number(parsed.parcelWeight || parsed.weight || 500), instruction: String(parsed.instruction || 'KenaX TEST sandbox booking - do not deliver'), value: Number(parsed.value || 100), is_closed_box: true, pickup_store_id: pickupStoreId, parcel_details_json: [{ name: 'KenaX Test Parcel', category: 'general', value: Number(parsed.value || 100) }] }; const resp = await fetchImpl(baseUrl + '/parcel', { method: 'POST', headers, body: JSON.stringify(payload) }); const data = await resp.json().catch(() => null); if (!resp.ok) return jsonResponse({ ok: false, error: 'RedX booking failed: ' + (data?.message || data?.error || ('HTTP ' + resp.status)), detail: data }, 400, request); return jsonResponse({ ok: true, booked: true, env: targetEnv, baseUrl, trackingId: data?.tracking_id || data?.trackingId || null, result: { ok: true, status: 'booked', messageBn: 'RedX parcel booked' }, messageBn: 'RedX parcel booked', data }, 200, request); } catch (err) { return jsonResponse({ ok: false, error: redactSecret(err.message || 'RedX booking unreachable', accessToken) }, 502, request); } } if ((pathname === '/api/admin/integrations/steadfast/connect' && request.method === 'POST') || (pathname === '/api/admin/integrations/steadfast' && (request.method === 'PUT' || request.method === 'POST' || request.method === 'PATCH'))) { return handleSteadfastSave(request, env, targetEnv, fetchImpl); } if (pathname === '/api/admin/integrations/pathao/connect' && request.method === 'POST') {
    const authResult = await authorizeAdminRequest(request, env, fetchImpl);
    if (!authResult.ok) {
      return jsonResponse(
        { ok: false, tested: false, error: 'unauthorized', reason: authResult.reason, messageBn: 'অননুমোদিত অনুরোধ।' },
        401,
        request
      );
    }
    const parsed = await safeReadJson(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, tested: true, error: 'invalid_json' }, 400, request);
    }
    if (pathname.includes('/pathao') && (parsed.data?.useStoredServerConfig || !parsed.data?.publicConfig?.clientId || !parsed.data?.secrets?.clientSecret || String(parsed.data?.secrets?.clientSecret).includes('•') || String(parsed.data?.secrets?.password || '').includes('•') || String(parsed.data?.publicConfig?.clientId || '').includes('•'))) { const storedPathao = await loadStoredPathaoCredentials(env, targetEnv); if (storedPathao) { parsed.data = parsed.data || {}; parsed.data.publicConfig = { ...(parsed.data.publicConfig || {}), clientId: storedPathao.clientId, username: storedPathao.username, storeId: storedPathao.storeId, baseUrl: storedPathao.baseUrl }; parsed.data.secrets = { ...(parsed.data.secrets || {}), clientSecret: storedPathao.clientSecret, password: storedPathao.password }; } } const publicConfig = (parsed.data && parsed.data.publicConfig) || {};
    const secrets = (parsed.data && parsed.data.secrets) || {};
    const clientId = String(publicConfig.clientId || '').trim();
    const username = String(publicConfig.username || '').trim();
    const storeId = String(publicConfig.storeId || '').trim();
    const clientSecret = String(secrets.clientSecret || '').trim();
    const password = String(secrets.password || '').trim();

    if (!clientId || !clientSecret || !username || !password || !storeId) {
      return jsonResponse(
        {
          ok: false,
          tested: true,
          error: 'Pathao Client ID, Client Secret, Username, Password ও Store ID সবগুলো দিন।',
          result: {
            ok: false,
            status: 'error',
            httpStatus: 400,
            messageBn: 'Pathao Client ID, Client Secret, Username, Password ও Store ID সবগুলো দিন।',
          },
        },
        400,
        request
      );
    }

    const baseCheck = validateAllowedBaseUrl(
      String(publicConfig.environment || '').toLowerCase() === 'sandbox' ? 'https://courier-api-sandbox.pathao.com' : publicConfig.baseUrl,
      'https://api-hermes.pathao.com',
      ALLOWED_PATHAO_HOSTS,
      'Pathao'
    );
    if (!baseCheck.ok) {
      return jsonResponse(
        { ok: false, tested: true, error: baseCheck.error, result: { ok: false, status: 'error', messageBn: baseCheck.error } },
        400,
        request
      );
    }

    try {
      const resp = await fetchImpl(`${baseCheck.url}/aladdin/api/v1/issue-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          username,
          password,
          grant_type: 'password',
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json.access_token) {
        const msg = redactSecret(json.message || json.error || `Pathao যাচাই ব্যর্থ (HTTP ${resp.status})`, clientSecret);
        return jsonResponse(
          {
            ok: false,
            tested: true,
            error: msg,
            result: { ok: false, status: 'error', httpStatus: resp.status || 401, messageBn: msg },
          },
          resp.status >= 400 && resp.status < 500 ? resp.status : 401,
          request
        );
      }

      return jsonResponse(
        {
          ok: true,
          tested: true,
          result: {
            ok: true,
            status: 'connected',
            httpStatus: resp.status,
            connectedAt: await persistPathaoConnection(env, targetEnv, { clientId, clientSecret, username, password, storeId, baseUrl: publicConfig.baseUrl }), messageBn: 'Pathao OAuth টোকেন যাচাই সফল হয়েছে।',
          },
        },
        200,
        request
      );
    } catch (err) {
      return jsonResponse(
        {
          ok: false,
          tested: true,
          error: err.message || 'Pathao API unreachable',
          result: { ok: false, status: 'error', httpStatus: 502, messageBn: 'Pathao সার্ভারে সংযোগ করা যায়নি।' },
        },
        502,
        request
      );
    }
  }

  // --- POST /api/admin/integrations/meta_ads/capi-event (plus /api/meta/events & /api/meta/test-event aliases) ---
  if (
    (pathname === '/api/admin/integrations/meta_ads/capi-event' ||
      pathname === '/api/meta/events' ||
      pathname === '/api/meta/test-event') &&
    request.method === 'POST'
  ) {
    const isManualTestRoute = pathname === '/api/meta/test-event';
    const parsed = await safeReadJson(request);
    if (!parsed.ok) {
      return jsonResponse({ success: false, ok: false, error: 'invalid_json' }, 400, request);
    }
    const body = parsed.data || {};
    const nestedEvent = body.event && typeof body.event === 'object' ? body.event : null;
    const rawEventName = String(
      (nestedEvent && (nestedEvent.event_name || nestedEvent.eventName)) ||
        body.eventName ||
        (isManualTestRoute ? 'PageView' : '')
    ).trim();
    const eventName = ALLOWED_META_CAPI_EVENTS.has(rawEventName) ? rawEventName : '';
    const eventId = String(
      (nestedEvent && (nestedEvent.event_id || nestedEvent.eventId)) ||
        body.eventId ||
        (isManualTestRoute ? `test-${Date.now()}` : '')
    )
      .trim()
      .slice(0, 120);
    if (!eventName || !eventId) {
      return jsonResponse(
        {
          success: false,
          ok: false,
          error: rawEventName && !eventName ? 'invalid_event_name' : 'event_name and event_id are required',
        },
        400,
        request
      );
    }

    const dedupKey = await sha256Hex(`${targetEnv}:${eventName}:${eventId}`);
    if (isMemoryDeduped(dedupKey)) {
      return jsonResponse({ success: true, ok: true, deduped: true, eventId, eventName }, 200, request);
    }
    if (env && env.INTEGRATIONS_KV) {
      const seen = await env.INTEGRATIONS_KV.get(`dedup:${dedupKey}`).catch(() => null);
      if (seen) {
        return jsonResponse({ success: true, ok: true, deduped: true, eventId, eventName }, 200, request);
      }
    }

    let capiToken = String((env && env.META_CAPI_ACCESS_TOKEN) || '').trim();
    let pixelId = safePixelId(body.pixelId || (env && env.META_PIXEL_ID));
    if (!capiToken && env && env.INTEGRATIONS_KV) {
      const enc =
        (await env.INTEGRATIONS_KV.get(`${kvPrefix}meta_ads_secret`).catch(() => null)) ||
        (targetEnv === 'test' ? await env.INTEGRATIONS_KV.get('meta_ads_secret').catch(() => null) : null) ||
        readCachedMetaSecret(targetEnv);
      if (enc) {
        capiToken = await decryptSecret(enc, env.INTEGRATIONS_ENCRYPTION_KEY).catch(() => '');
      }
      const meta =
        (await env.INTEGRATIONS_KV.get(`${kvPrefix}meta_ads_meta`, { type: 'json' }).catch(() => null)) ||
        (targetEnv === 'test' ? await env.INTEGRATIONS_KV.get('meta_ads_meta', { type: 'json' }).catch(() => null) : null) ||
        readCachedMetaMeta(targetEnv);
      if (meta && meta.pixelId) pixelId = safePixelId(meta.pixelId);
    }

    const rawCustomData =
      (nestedEvent && (nestedEvent.custom_data || nestedEvent.customData)) || body.customData;
    const normalizedCustomData = normalizeWorkerMetaCustomData(rawCustomData);
    const cleanTestCode = sanitizeTestEventCode(body.test_event_code || body.testEventCode);
    const safeSourceUrl = sanitizeEventSourceUrl(
      (nestedEvent && (nestedEvent.event_source_url || nestedEvent.eventSourceUrl)) ||
        body.eventSourceUrl
    );
    const rawEventTime = Number(nestedEvent && (nestedEvent.event_time || nestedEvent.eventTime));
    const eventTime =
      Number.isFinite(rawEventTime) && rawEventTime > 1577836800
        ? Math.floor(rawEventTime)
        : Math.floor(Date.now() / 1000);
    const orderId = normalizedCustomData.order_id || (eventName === 'Purchase' && eventId ? eventId : undefined);
    const nowIso = new Date().toISOString();

    if (!capiToken) {
      await appendWorkerMetaLog(env, targetEnv, {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        eventName,
        eventId,
        ...(orderId ? { orderId } : {}),
        status: 'skipped',
        errorMessage: 'Server CAPI Access Token কনফিগার করা নেই।',
        payloadSummary: {
          eventName,
          value: normalizedCustomData.value,
          currency: normalizedCustomData.currency,
          ...(Array.isArray(normalizedCustomData.content_ids) ? { content_ids: normalizedCustomData.content_ids } : {}),
          ...(cleanTestCode ? { testCode: cleanTestCode } : {}),
        },
        sentAt: nowIso,
        timestamp: nowIso,
        ...(cleanTestCode ? { testEventCode: cleanTestCode } : {}),
        isTest: targetEnv === 'test' || Boolean(cleanTestCode),
      });
      return jsonResponse(
        {
          success: false,
          ok: false,
          skipped: true,
          error: 'capi_token_not_configured',
          message: 'Server CAPI Access Token কনফিগার করা নেই।',
        },
        200,
        request
      );
    }

    const nestedUserData =
      nestedEvent && (nestedEvent.user_data || nestedEvent.userData);
    const rawUserInput =
      nestedUserData && typeof nestedUserData === 'object'
        ? nestedUserData
        : body.userData && typeof body.userData === 'object'
          ? body.userData
          : isManualTestRoute
            ? { email: 'test@kenaxbd.com', phone: '01700000000', name: 'KenaX Test Customer' }
            : {};
    const userData = await buildWorkerMetaUserData(rawUserInput, request);

    let resp;
    try {
      resp = await fetchImpl(
        `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(pixelId)}/events`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${capiToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            data: [
              {
                event_name: eventName,
                event_time: eventTime,
                event_id: eventId,
                action_source: 'website',
                ...(safeSourceUrl ? { event_source_url: safeSourceUrl } : {}),
                user_data: userData,
                custom_data: normalizedCustomData,
              },
            ],
            ...(cleanTestCode ? { test_event_code: cleanTestCode } : {}),
          }),
        }
      );
    } catch (err) {
      const errMsg = redactSecret((err && err.message) || 'Meta Graph API unreachable', capiToken);
      await appendWorkerMetaLog(env, targetEnv, {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        eventName,
        eventId,
        ...(orderId ? { orderId } : {}),
        status: 'failed',
        responseCode: 502,
        errorMessage: errMsg,
        payloadSummary: {
          eventName,
          value: normalizedCustomData.value,
          currency: normalizedCustomData.currency,
          ...(Array.isArray(normalizedCustomData.content_ids) ? { content_ids: normalizedCustomData.content_ids } : {}),
          ...(cleanTestCode ? { testCode: cleanTestCode } : {}),
        },
        sentAt: nowIso,
        timestamp: nowIso,
        ...(cleanTestCode ? { testEventCode: cleanTestCode } : {}),
        isTest: targetEnv === 'test' || Boolean(cleanTestCode),
      });
      return jsonResponse(
        { success: false, ok: false, eventId, message: errMsg, error: errMsg },
        502,
        request,
        env
      );
    }
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || json.error) {
      const errMsg = redactSecret((json.error && json.error.message) || `HTTP ${resp.status}`, capiToken);
      await appendWorkerMetaLog(env, targetEnv, {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        eventName,
        eventId,
        ...(orderId ? { orderId } : {}),
        status: 'failed',
        responseCode: resp.status,
        errorMessage: errMsg,
        payloadSummary: {
          eventName,
          value: normalizedCustomData.value,
          currency: normalizedCustomData.currency,
          ...(Array.isArray(normalizedCustomData.content_ids) ? { content_ids: normalizedCustomData.content_ids } : {}),
          ...(cleanTestCode ? { testCode: cleanTestCode } : {}),
        },
        sentAt: nowIso,
        timestamp: nowIso,
        ...(cleanTestCode ? { testEventCode: cleanTestCode } : {}),
        isTest: targetEnv === 'test' || Boolean(cleanTestCode),
      });
      return jsonResponse(
        {
          success: false,
          ok: false,
          eventId,
          message: errMsg,
          error: errMsg,
        },
        resp.status >= 400 && resp.status < 500 ? resp.status : 502,
        request
      );
    }

    // Mark dedup strictly after successful Meta Graph API delivery
    markMemoryDedup(dedupKey);
    if (env && env.INTEGRATIONS_KV) {
      await env.INTEGRATIONS_KV.put(`dedup:${dedupKey}`, '1', { expirationTtl: DEDUP_TTL_SECONDS }).catch(() => {});
    }

    const received = Number(json.events_received || 1);
    await appendWorkerMetaLog(env, targetEnv, {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      eventName,
      eventId,
      ...(orderId ? { orderId } : {}),
      status: 'sent',
      responseCode: resp.status,
      eventsReceived: received,
      payloadSummary: {
        eventName,
        value: normalizedCustomData.value,
        currency: normalizedCustomData.currency,
        ...(Array.isArray(normalizedCustomData.content_ids) ? { content_ids: normalizedCustomData.content_ids } : {}),
        ...(cleanTestCode ? { testCode: cleanTestCode } : {}),
      },
      sentAt: nowIso,
      timestamp: nowIso,
      ...(cleanTestCode ? { testEventCode: cleanTestCode } : {}),
      isTest: targetEnv === 'test' || Boolean(cleanTestCode),
    });

    return jsonResponse(
      {
        success: true,
        ok: true,
        eventId,
        eventName,
        deduped: false,
        eventsReceived: received,
        message: `Meta CAPI delivered: ${received} event(s) processed`,
      },
      200,
      request
    );
  }

  // --- GET /api/meta/logs & DELETE /api/meta/logs ---
  if (pathname === '/api/meta/logs' && request.method === 'GET') {
    const logs = await readWorkerMetaLogs(env, targetEnv);
    return jsonResponse({ ok: true, env: targetEnv, logs }, 200, request);
  }

  if (pathname === '/api/meta/logs' && request.method === 'DELETE') {
    await clearWorkerMetaLogs(env, targetEnv);
    return jsonResponse({ ok: true, success: true }, 200, request);
  }

  // --- GET / POST /api/analytics/events (Privacy-Safe Aggregated Analytics) ---
  if (pathname === '/api/analytics/events' && request.method === 'POST') {
    const parsed = await safeReadJson(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, error: 'invalid_json' }, 400, request);
    }
    const sanitized = sanitizeWorkerAnalyticsEvent(parsed.data, targetEnv);
    if (!sanitized) {
      return jsonResponse({ ok: false, error: 'Invalid analytics event payload' }, 400, request);
    }
    const bucketKey = targetEnv === 'production' ? 'production' : 'test';
    const mem = inMemoryAnalyticsEvents[bucketKey];
    const dedupeKey = `${sanitized.platform}:${sanitized.eventName}:${sanitized.eventId}`;
    let existing = mem;
    if (env && env.INTEGRATIONS_KV) {
      const kvList = await env.INTEGRATIONS_KV.get(`${kvPrefix}analytics_events`, { type: 'json' }).catch(() => null);
      if (Array.isArray(kvList) && kvList.length > 0) existing = kvList;
    }
    const alreadyExists = existing.some((ev) => `${ev.platform}:${ev.eventName}:${ev.eventId}` === dedupeKey);
    if (!alreadyExists) {
      const next = [sanitized, ...existing].slice(0, ANALYTICS_EVENTS_MAX);
      inMemoryAnalyticsEvents[bucketKey] = next;
      if (env && env.INTEGRATIONS_KV) {
        await env.INTEGRATIONS_KV.put(`${kvPrefix}analytics_events`, JSON.stringify(next)).catch(() => {});
      }
    }
    return jsonResponse({ ok: true, deduplicated: alreadyExists }, 201, request);
  }

  if (pathname === '/api/analytics/events' && request.method === 'GET') {
    const bucketKey = targetEnv === 'production' ? 'production' : 'test';
    let events = inMemoryAnalyticsEvents[bucketKey] || [];
    if (env && env.INTEGRATIONS_KV) {
      const kvList = await env.INTEGRATIONS_KV.get(`${kvPrefix}analytics_events`, { type: 'json' }).catch(() => null);
      if (Array.isArray(kvList)) {
        const seen = new Set();
        const combined = [];
        for (const ev of [...events, ...kvList]) {
          if (!ev) continue;
          const k = `${ev.platform}:${ev.eventName}:${ev.eventId}`;
          if (seen.has(k)) continue;
          seen.add(k);
          combined.push(ev);
        }
        events = combined.slice(0, ANALYTICS_EVENTS_MAX);
      }
    }
    return jsonResponse({ ok: true, env: targetEnv, events }, 200, request);
  }

  // --- POST /api/admin/courier/fraud-check (plus /api/courier/fraud-check & /api/courier/check-fraud) ---
  if (
    (pathname === '/api/admin/courier/fraud-check' ||
      pathname === '/api/courier/fraud-check' ||
      pathname === '/api/courier/check-fraud') &&
    request.method === 'POST'
  ) {
    const parsed = await safeReadJson(request);
    if (!parsed.ok) {
      return jsonResponse(
        { success: false, ok: false, error: 'invalid_json', message: 'Invalid JSON request body.' },
        400,
        request
      );
    }
    const cleanPhone = normalizeBdPhone(parsed.data && parsed.data.phone);
    if (!cleanPhone || !/^01[3-9]\d{8}$/.test(cleanPhone)) {
      return jsonResponse(
        {
          success: false,
          ok: false,
          error: 'invalid_phone',
          message: 'Valid 11-digit BD mobile number is required (01XXXXXXXXX).',
        },
        400,
        request
      );
    }

    // Strictly server-side keys only — NEVER accept apiKey/secretKey from client request body.
        const cacheKey = kvPrefix + ":fraud_cache:" + cleanPhone;
        try { const cached = await env.INTEGRATIONS_KV?.get(cacheKey); if (cached) return jsonResponse(JSON.parse(cached), 200, request); } catch {}
    const storedSteadfast = await loadStoredSteadfastCredentials(env, targetEnv); let apiKey = String(storedSteadfast?.apiKey || (env && env.STEADFAST_API_KEY) || '').trim();
    let secretKey = String(storedSteadfast?.secretKey || (env && env.STEADFAST_SECRET_KEY) || '').trim();

    if ((!apiKey || !secretKey) && env && env.INTEGRATIONS_KV && env.INTEGRATIONS_ENCRYPTION_KEY) {
      try {
        const encBlob =
          (await env.INTEGRATIONS_KV.get(`${kvPrefix}steadfast_secret`).catch(() => null)) ||
          (targetEnv === 'test'
            ? await env.INTEGRATIONS_KV.get('steadfast_secret').catch(() => null)
            : null);
        if (encBlob) {
          const decrypted = await decryptSecret(encBlob, env.INTEGRATIONS_ENCRYPTION_KEY);
          const kvCreds = decrypted ? JSON.parse(decrypted) : null;
          if (!apiKey && kvCreds && kvCreds.apiKey) apiKey = String(kvCreds.apiKey).trim();
          if (!secretKey && kvCreds && kvCreds.secretKey) secretKey = String(kvCreds.secretKey).trim();
        }
      } catch {
        // Leave missing so we respond with honest 503 below
      }
    }

    const isPlaceholderKey = (val) => {
      const clean = String(val || '').trim().toLowerCase();
      return (
        clean.length < 5 ||
        clean === 'your_api_key' ||
        clean === 'your_secret_key' ||
        clean.includes('placeholder')
      );
    };

    if (isPlaceholderKey(apiKey) || isPlaceholderKey(secretKey)) {
      return jsonResponse(
        {
          success: false,
          ok: false,
          error: 'steadfast_keys_not_configured',
          message: 'Steadfast credentials are not configured on the Worker server.',
        },
        503,
        request
      );
    }

    const toNonNegInt = (v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
    };

    const endpoints = [`https://portal.packzy.com/api/v1/fraud_check/score/${encodeURIComponent(cleanPhone)}`];

    let lastStatus = 502;
    let lastError = 'Steadfast upstream request failed.';

    for (const endpoint of endpoints) {
      try {
        const sfRes = await fetchImpl(endpoint, {
          method: 'GET',
          headers: { 'Api-Key': apiKey, 'Secret-Key': secretKey, Accept: 'application/json' },
        });
        if (sfRes.ok) {
          const rawJson = await sfRes.json().catch(() => null);
          if (!rawJson || typeof rawJson !== 'object') {
            lastStatus = 502;
            lastError = 'Steadfast returned an invalid JSON payload.';
            continue;
          }
          const sfData =
            rawJson.data && typeof rawJson.data === 'object'
              ? { ...rawJson, ...rawJson.data }
              : rawJson;

          const delivered = toNonNegInt(
            sfData.total_delivered ??
              sfData.Total_delivered ??
              sfData.delivered ??
              sfData.delivered_orders ??
              sfData.success_parcel ??
              0
          );
          const hasReturnedField =
            sfData.total_returned !== undefined ||
            sfData.Total_returned !== undefined ||
            sfData.returned !== undefined ||
            sfData.returned_orders !== undefined ||
            sfData.return_parcel !== undefined;
          const hasCancelledField =
            sfData.total_cancelled !== undefined ||
            sfData.Total_cancelled !== undefined ||
            sfData.cancelled !== undefined ||
            sfData.cancelled_orders !== undefined ||
            sfData.cancelled_parcel !== undefined;

          const returned = hasReturnedField
            ? toNonNegInt(
                sfData.total_returned ??
                  sfData.Total_returned ??
                  sfData.returned ??
                  sfData.returned_orders ??
                  sfData.return_parcel ??
                  0
              )
            : 0;
          const cancelled = hasCancelledField
            ? toNonNegInt(
                sfData.total_cancelled ??
                  sfData.Total_cancelled ??
                  sfData.cancelled ??
                  sfData.cancelled_orders ??
                  sfData.cancelled_parcel ??
                  0
              )
            : 0;

          const reportedTotal = toNonNegInt(
            sfData.Total_parcels ??
              sfData.total_parcels ??
              sfData.total_orders ??
              sfData.totalOrders ??
              sfData.total ??
              0
          );
          const sumParts = delivered + returned + cancelled;
          const total = reportedTotal > 0 ? Math.max(reportedTotal, sumParts) : sumParts;

          const rawRate =
            typeof sfData.delivery_rate === 'number'
              ? sfData.delivery_rate
              : typeof sfData.delivery_ratio === 'number'
                ? sfData.delivery_ratio
                : typeof sfData.success_rate === 'number'
                  ? sfData.success_rate
                  : null;
          const successRate =
            rawRate !== null && Number.isFinite(rawRate)
              ? Math.max(0, Math.min(100, Math.round(rawRate)))
              : total > 0
                ? Math.max(0, Math.min(100, Math.round((delivered / total) * 100)))
                : 0;
          const returnedRate =
            total > 0 ? Math.max(0, Math.min(100, Math.round((returned / total) * 100))) : 0;
          const cancelledRate =
            total > 0 ? Math.max(0, Math.min(100, Math.round((cancelled / total) * 100))) : 0;

          const nestedCouriers = sfData.courierData || sfData.couriers || sfData.breakdown || sfData;
          const knownCourierPairs = [
            ['steadfast', 'Steadfast'],
            ['pathao', 'Pathao'],
            ['redx', 'RedX'],
            ['paperfly', 'Paperfly'],
            ['parceldex', 'Parceldex'],
            ['ecourier', 'eCourier'],
            ['carrybee', 'Carrybee'],
          ];
          const courierBreakdown = [];
          if (nestedCouriers && typeof nestedCouriers === 'object') {
            for (const [k, label] of knownCourierPairs) {
              const entry = nestedCouriers[k] || nestedCouriers[label];
              if (!entry || typeof entry !== 'object') continue;
              const del = toNonNegInt(
                entry.success_parcel ?? entry.total_delivered ?? entry.delivered ?? 0
              );
              const ret = toNonNegInt(
                entry.return_parcel ?? entry.total_returned ?? entry.returned ?? 0
              );
              const can = toNonNegInt(
                entry.cancelled_parcel ?? entry.total_cancelled ?? entry.cancelled ?? 0
              );
              const entryTot = toNonNegInt(
                entry.total_parcel ?? entry.total_parcels ?? entry.total ?? del + ret + can
              );
              if (entryTot <= 0) continue;
              courierBreakdown.push({
                courier: label,
                totalOrders: entryTot,
                deliveredOrders: del,
                returnedOrders: ret,
                cancelledOrders: can,
                successRate: Math.round((del / entryTot) * 100),
                cancelledRate: Math.round(((can + ret) / entryTot) * 100),
              });
            }
          }

        const fraudResult = {
              success: true,
              ok: true,
              phone: cleanPhone,
              totalOrders: total,
              deliveredOrders: delivered,
              returnedOrders: returned,
              cancelledOrders: cancelled,
              successRate,
              returnedRate,
              cancelledRate,
              riskLevel:
                total === 0
                  ? 'unknown'
                  : successRate >= 80
                    ? 'safe'
                    : successRate >= 60
                      ? 'moderate'
                      : 'high_risk',
              courierSource: 'Steadfast Live Courier API',
              courierBreakdown,
              checkedAt: new Date().toISOString(),
              rawDetails: sfData,
            };
        try { await env.INTEGRATIONS_KV?.put(cacheKey, JSON.stringify(fraudResult), { expirationTtl: 86400 }); } catch {}
        return jsonResponse(fraudResult, 200, request);
        }
        if (sfRes.status === 401 || sfRes.status === 403) {
          return jsonResponse(
            {
              success: false,
              ok: false,
              error: 'steadfast_auth_failed',
              message: `Steadfast authentication rejected (HTTP ${sfRes.status}). Check Worker API credentials.`,
            },
            sfRes.status,
            request
          );
        }

        if (sfRes.status === 404) {
          return jsonResponse(
            {
              success: true,
              ok: true,
              phone: cleanPhone,
              totalOrders: 0,
              deliveredOrders: 0,
              returnedOrders: 0,
              cancelledOrders: 0,
              successRate: 0,
              returnedRate: 0,
              cancelledRate: 0,
              riskLevel: 'unknown',
              courierSource: 'Steadfast Live Courier API',
              courierBreakdown: [],
              checkedAt: new Date().toISOString(),
            },
            200,
            request
          );
        }

        const errText = await sfRes.text().catch(() => '');
        let upstreamMsg = `HTTP ${sfRes.status}`;
        if (errText) {
          try {
            const errJson = JSON.parse(errText);
            upstreamMsg = String(errJson.message || errJson.error || upstreamMsg);
          } catch {
            upstreamMsg = errText.slice(0, 160);
          }
        }
        lastStatus = sfRes.status === 429 ? 429 : 502;
        lastError = redactSecret(
          redactSecret(upstreamMsg, apiKey),
          secretKey
        );
      } catch (err) {
        lastStatus = 502;
        lastError = redactSecret(
          redactSecret((err && err.message) || 'Network error reaching Steadfast API.', apiKey),
          secretKey
        );
      }
    }

    return jsonResponse(
      {
        success: false,
        ok: false,
        error: lastStatus === 429 ? 'steadfast_rate_limited' : 'steadfast_api_failed',
        message: lastError,
      },
      lastStatus,
      request
    );
  }

  const aiChatRes = await handleAiAndChatRoutes({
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
  });
  if (aiChatRes) return aiChatRes;

  return jsonResponse({ ok: false, error: 'api_route_not_found', message: `Not found: ${pathname}` }, 404, request);
}
