/**
 * KenaX BD — Cloudflare Worker `kenax-bd` Admin, Meta CAPI & Courier API Routes
 *
 * Uses Web Crypto API (AES-256-GCM + SHA-256) with server-side Worker secrets:
 *   - INTEGRATIONS_ENCRYPTION_KEY (32-byte hex/base64 or >=16-char passphrase secret)
 *   - STEADFAST_API_KEY / STEADFAST_SECRET_KEY (optional Worker secrets for fraud check)
 *   - META_CAPI_ACCESS_TOKEN / META_PIXEL_ID (optional Worker secrets for CAPI fallback)
 *   - ADMIN_API_TOKEN (optional Worker secret for bearer auth when calling Worker admin routes)
 *   - INTEGRATIONS_KV (optional KV namespace binding for persisting encrypted secrets & dedup keys)
 *
 * Routes handled:
 *   GET    /api/meta/status
 *   POST   /api/meta/events
 *   POST   /api/meta/test-event
 *   POST   /api/admin/integrations/meta_ads/capi-token
 *   POST   /api/admin/integrations/pathao/connect
 *   POST   /api/admin/integrations/steadfast/connect
 *   DELETE /api/admin/integrations/:id/revoke-key
 *   POST   /api/courier/check-fraud
 */

const DEFAULT_META_PIXEL_ID = '1860090335274653';
const RETIRED_META_PIXEL_IDS = new Set(['666689477545450']);
const META_GRAPH_VERSION = 'v20.0';
const ENC_PREFIX = 'enc:v1:';
const DEDUP_TTL_SECONDS = 24 * 60 * 60;

const ALLOWED_ORIGINS = new Set([
  'https://kenaxbd.web.app',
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
  'portal.steadfast.com.bd',
]);

const inMemoryDedup = new Map();

function buildCorsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const isAllowed =
    origin &&
    (ALLOWED_ORIGINS.has(origin) ||
      /^https:\/\/ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9.-]+\.run\.app$/i.test(origin));
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-App-Env',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  if (isAllowed) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(payload, status, request) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...buildCorsHeaders(request),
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

function isAuthorizedAdmin(request, env) {
  const auth = String(request.headers.get('Authorization') || '').trim();
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice(7).trim();
  if (token.length < 20) return false;
  const configuredToken = String((env && env.ADMIN_API_TOKEN) || '').trim();
  if (configuredToken) {
    if (token.length !== configuredToken.length) return false;
    let diff = 0;
    for (let i = 0; i < token.length; i++) {
      diff |= token.charCodeAt(i) ^ configuredToken.charCodeAt(i);
    }
    return diff === 0;
  }
  // If no static ADMIN_API_TOKEN is configured, require a well-formed Firebase JWT to be verified
  // strictly via Cloud Functions (reject honestly with 401 rather than trusting unverified tokens).
  return false;
}

function checkMemoryDedup(key) {
  const now = Date.now();
  const exp = inMemoryDedup.get(key);
  if (exp && exp > now) return true;
  if (inMemoryDedup.size > 2000) {
    for (const [k, v] of inMemoryDedup.entries()) {
      if (v <= now) inMemoryDedup.delete(k);
    }
  }
  inMemoryDedup.set(key, now + DEDUP_TTL_SECONDS * 1000);
  return false;
}

async function safeReadJson(request) {
  try {
    return { ok: true, data: await request.json() };
  } catch {
    return { ok: false, data: null };
  }
}

export async function handleAdminApiRequest(request, env = {}, fetchImpl = fetch) {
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

  if (!pathname.startsWith('/api/admin/') && !pathname.startsWith('/api/meta/') && !pathname.startsWith('/api/courier/')) {
    return null;
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
  }

  // --- GET /api/meta/status ---
  if (pathname === '/api/meta/status' && request.method === 'GET') {
    let capiMeta = null;
    if (env && env.INTEGRATIONS_KV) {
      const raw =
        (await env.INTEGRATIONS_KV.get(`${kvPrefix}meta_ads_meta`, { type: 'json' }).catch(() => null)) ||
        (targetEnv === 'test' ? await env.INTEGRATIONS_KV.get('meta_ads_meta', { type: 'json' }).catch(() => null) : null);
      capiMeta = raw || null;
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
      },
      200,
      request
    );
  }

  // --- POST /api/admin/integrations/meta_ads/capi-token ---
  if (pathname === '/api/admin/integrations/meta_ads/capi-token' && request.method === 'POST') {
    if (!isAuthorizedAdmin(request, env)) {
      return jsonResponse(
        {
          ok: false,
          error: 'unauthorized',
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

    await env.INTEGRATIONS_KV.put(`${kvPrefix}meta_ads_secret`, encrypted);
    await env.INTEGRATIONS_KV.put(
      `${kvPrefix}meta_ads_meta`,
      JSON.stringify({
        configured: true,
        env: targetEnv,
        last4: maskLast4(rawToken),
        pixelId,
        status,
        verified,
        updatedAt: new Date().toISOString(),
      })
    );

    return jsonResponse(
      { ok: true, set: true, configured: true, env: targetEnv, last4: maskLast4(rawToken), verified, status, httpStatus, messageBn },
      200,
      request
    );
  }

  // --- POST /api/admin/integrations/pathao/connect ---
  if (pathname === '/api/admin/integrations/pathao/connect' && request.method === 'POST') {
    if (!isAuthorizedAdmin(request, env)) {
      return jsonResponse(
        { ok: false, tested: false, error: 'unauthorized', messageBn: 'অননুমোদিত অনুরোধ।' },
        401,
        request
      );
    }
    const parsed = await safeReadJson(request);
    if (!parsed.ok) {
      return jsonResponse({ ok: false, tested: true, error: 'invalid_json' }, 400, request);
    }
    const publicConfig = (parsed.data && parsed.data.publicConfig) || {};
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
      publicConfig.baseUrl,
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
            messageBn: 'Pathao OAuth টোকেন যাচাই সফল হয়েছে।',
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

  // --- POST /api/meta/events ---
  if (pathname === '/api/meta/events' && request.method === 'POST') {
    const parsed = await safeReadJson(request);
    if (!parsed.ok) {
      return jsonResponse({ success: false, ok: false, error: 'invalid_json' }, 400, request);
    }
    const body = parsed.data || {};
    const eventName = String(body.eventName || '').trim();
    const eventId = String(body.eventId || '').trim();
    if (!eventName || !eventId) {
      return jsonResponse({ success: false, ok: false, error: 'eventName and eventId are required' }, 400, request);
    }

    const dedupKey = await sha256Hex(`${targetEnv}:${eventName}:${eventId}`);
    if (checkMemoryDedup(dedupKey)) {
      return jsonResponse({ success: true, ok: true, deduped: true, eventId, eventName }, 200, request);
    }
    if (env && env.INTEGRATIONS_KV) {
      const seen = await env.INTEGRATIONS_KV.get(`dedup:${dedupKey}`).catch(() => null);
      if (seen) {
        return jsonResponse({ success: true, ok: true, deduped: true, eventId, eventName }, 200, request);
      }
      await env.INTEGRATIONS_KV.put(`dedup:${dedupKey}`, '1', { expirationTtl: DEDUP_TTL_SECONDS }).catch(() => {});
    }

    let capiToken = String((env && env.META_CAPI_ACCESS_TOKEN) || '').trim();
    let pixelId = safePixelId(body.pixelId || (env && env.META_PIXEL_ID));
    if (!capiToken && env && env.INTEGRATIONS_KV) {
      const enc =
        (await env.INTEGRATIONS_KV.get(`${kvPrefix}meta_ads_secret`).catch(() => null)) ||
        (targetEnv === 'test' ? await env.INTEGRATIONS_KV.get('meta_ads_secret').catch(() => null) : null);
      if (enc) {
        capiToken = await decryptSecret(enc, env.INTEGRATIONS_ENCRYPTION_KEY).catch(() => '');
      }
      const meta =
        (await env.INTEGRATIONS_KV.get(`${kvPrefix}meta_ads_meta`, { type: 'json' }).catch(() => null)) ||
        (targetEnv === 'test' ? await env.INTEGRATIONS_KV.get('meta_ads_meta', { type: 'json' }).catch(() => null) : null);
      if (meta && meta.pixelId) pixelId = safePixelId(meta.pixelId);
    }
    if (!capiToken) {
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

    const userInput = (body.userData && typeof body.userData === 'object') ? body.userData : {};
    const customInput = (body.customData && typeof body.customData === 'object') ? body.customData : {};
    const userData = {
      ...(userInput.email ? { em: [await sha256Hex(userInput.email)] } : {}),
      ...(userInput.phone ? { ph: [await sha256Hex(normalizePhoneForMeta(userInput.phone))] } : {}),
      ...(userInput.fbp ? { fbp: String(userInput.fbp) } : {}),
      ...(userInput.fbc ? { fbc: String(userInput.fbc) } : {}),
      ...(request.headers.get('CF-Connecting-IP') ? { client_ip_address: request.headers.get('CF-Connecting-IP') } : {}),
      ...(request.headers.get('User-Agent') ? { client_user_agent: request.headers.get('User-Agent') } : {}),
    };

    const resp = await fetchImpl(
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
              event_time: Math.floor(Date.now() / 1000),
              event_id: eventId,
              action_source: 'website',
              ...(body.eventSourceUrl ? { event_source_url: String(body.eventSourceUrl) } : {}),
              user_data: userData,
              custom_data: { currency: 'BDT', ...customInput },
            },
          ],
          ...(body.testEventCode ? { test_event_code: String(body.testEventCode).trim() } : {}),
        }),
      }
    );
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || json.error) {
      return jsonResponse(
        {
          success: false,
          ok: false,
          eventId,
          error: redactSecret((json.error && json.error.message) || `HTTP ${resp.status}`, capiToken),
        },
        resp.status >= 400 && resp.status < 500 ? resp.status : 502,
        request
      );
    }

    return jsonResponse(
      { success: true, ok: true, eventId, eventName, deduped: false, eventsReceived: Number(json.events_received || 1) },
      200,
      request
    );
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
      return jsonResponse({ success: false, ok: false, error: 'invalid_json' }, 400, request);
    }
    const cleanPhone = normalizeBdPhone(parsed.data && parsed.data.phone);
    if (!cleanPhone || cleanPhone.length < 10) {
      return jsonResponse(
        { success: false, ok: false, error: 'invalid_phone', message: 'সঠিক মোবাইল নম্বর দিন (কমপক্ষে ১০ ডিজিট)।' },
        400,
        request
      );
    }
    const apiKey = String((parsed.data && parsed.data.apiKey) || (env && env.STEADFAST_API_KEY) || '').trim();
    const secretKey = String((parsed.data && parsed.data.secretKey) || (env && env.STEADFAST_SECRET_KEY) || '').trim();
    if (!apiKey || !secretKey) {
      return jsonResponse(
        {
          success: false,
          ok: false,
          error: 'steadfast_keys_not_configured',
          message: 'Steadfast API Key / Secret Key কনফিগার করা নেই।',
        },
        503,
        request
      );
    }

    const endpoints = [
      `https://portal.packzy.com/api/v1/fraud_check/${encodeURIComponent(cleanPhone)}`,
      `https://portal.steadfast.com.bd/api/v1/fraud_check/${encodeURIComponent(cleanPhone)}`,
    ];
    for (const endpoint of endpoints) {
      try {
        const sfRes = await fetchImpl(endpoint, {
          method: 'GET',
          headers: { 'Api-Key': apiKey, 'Secret-Key': secretKey, Accept: 'application/json' },
        });
        if (sfRes.ok) {
          const rawJson = await sfRes.json().catch(() => ({}));
          const sfData = rawJson && rawJson.data ? { ...rawJson, ...rawJson.data } : rawJson || {};
          const delivered = Number(sfData.total_delivered ?? sfData.delivered ?? 0);
          const cancelled = Number(sfData.total_cancelled ?? sfData.total_returned ?? sfData.cancelled ?? 0);
          const total = Number(sfData.Total_parcels ?? sfData.total_parcels ?? delivered + cancelled);
          const rate = total > 0 ? Math.round((delivered / total) * 100) : 0;
          return jsonResponse(
            {
              success: true,
              phone: cleanPhone,
              totalOrders: total,
              deliveredOrders: delivered,
              cancelledOrders: cancelled,
              returnedOrders: cancelled,
              successRate: rate,
              cancelledRate: total > 0 ? Math.round((cancelled / total) * 100) : 0,
              riskLevel: total === 0 ? 'unknown' : rate >= 80 ? 'safe' : rate >= 60 ? 'moderate' : 'high_risk',
              courierSource: 'Steadfast Live Courier API',
            },
            200,
            request
          );
        }
        if (sfRes.status === 401 || sfRes.status === 403) {
          return jsonResponse(
            { success: false, ok: false, error: 'steadfast_auth_failed', message: 'Steadfast API Key বা Secret Key সঠিক নয়।' },
            sfRes.status,
            request
          );
        }
        if (sfRes.status === 404) {
          return jsonResponse(
            {
              success: true,
              phone: cleanPhone,
              totalOrders: 0,
              deliveredOrders: 0,
              cancelledOrders: 0,
              returnedOrders: 0,
              successRate: 0,
              cancelledRate: 0,
              riskLevel: 'unknown',
              courierSource: 'Steadfast Live Courier API',
            },
            200,
            request
          );
        }
      } catch {
        // try fallback gateway
      }
    }

    return jsonResponse(
      { success: false, ok: false, error: 'steadfast_api_failed', message: 'Steadfast ফ্রড চেক সার্ভারে সংযোগ করা যায়নি।' },
      502,
      request
    );
  }

  return jsonResponse({ ok: false, error: 'api_route_not_found', message: `Not found: ${pathname}` }, 404, request);
}
