/**
 * KenaX BD — TEST-only strongly consistent Firestore REST store for Cloudflare Worker.
 *
 * Used strictly as a mirror / fallback for `test:*` Worker state when
 * INTEGRATIONS_KV experiences eventual-consistency lag or hits daily read/write limits.
 *
 * Safety guarantees:
 * - Strictly refuses any environment other than `test` (project `gen-lang-client-0077501500`).
 * - Stores payloads under `integration_secrets/<docId>`, which `firestore.rules`
 *   denies completely (`allow read, write: if false;`) to all client SDKs.
 * - Never prints, logs, or returns service-account credentials, OAuth tokens, or API keys.
 */

const TEST_PROJECT_ID = 'gen-lang-client-0077501500';
const FIRESTORE_DB_ID = '(default)';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';

let cachedAccessToken = null;

function b64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToDer(pem) {
  const body = String(pem || '')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(body);
  const der = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) der[i] = bin.charCodeAt(i);
  return der.buffer;
}

function parseTestServiceAccount(env) {
  const raw = env && env.FIREBASE_SERVICE_ACCOUNT_JSON_TEST;
  if (!raw || typeof raw !== 'string') return null;
  try {
    const sa = JSON.parse(raw);
    if (
      !sa ||
      sa.project_id !== TEST_PROJECT_ID ||
      typeof sa.client_email !== 'string' ||
      !sa.client_email ||
      typeof sa.private_key !== 'string' ||
      !sa.private_key
    ) {
      return null;
    }
    return sa;
  } catch {
    return null;
  }
}

export function isTestFirestoreAvailable(env) {
  return Boolean(parseTestServiceAccount(env));
}

async function getTestFirestoreAccessToken(sa, fetchImpl = fetch) {
  if (cachedAccessToken && cachedAccessToken.email === sa.client_email && cachedAccessToken.exp > Date.now() + 60_000) {
    return cachedAccessToken.token;
  }
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: OAUTH_TOKEN_URL,
        iat: now,
        exp: now + 3600,
      })
    )
  );
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(`${header}.${claim}`)
  );
  const jwt = `${header}.${claim}.${b64url(sig)}`;

  const res = await fetchImpl(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(jwt)}`,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`firestore_oauth_failed_${res.status}`);
  }
  cachedAccessToken = {
    email: sa.client_email,
    token: data.access_token,
    exp: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
  return cachedAccessToken.token;
}

function buildDocUrl(docId) {
  const safeId = String(docId || '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 120);
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    TEST_PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/integration_secrets/${encodeURIComponent(safeId)}`;
}

/**
 * Strongly consistent read from `integration_secrets/<docId>` (TEST project only).
 * Returns `{ ok: true, payload: string | null }` or `{ ok: false, error: string }`.
 */
export async function readTestFirestoreDoc(env, docId, fetchImpl = fetch) {
  const sa = parseTestServiceAccount(env);
  if (!sa) return { ok: false, available: false, payload: null, error: 'firestore_test_secret_missing' };

  try {
    const token = await getTestFirestoreAccessToken(sa, fetchImpl);
    const res = await fetchImpl(buildDocUrl(docId), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    if (res.status === 404) {
      return { ok: true, available: true, payload: null };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, available: true, payload: null, error: `firestore_get_http_${res.status}` };
    }
    const payload = data?.fields?.payload?.stringValue ?? null;
    const updatedAt = data?.fields?.updatedAt?.stringValue ?? null;
    return { ok: true, available: true, payload, updatedAt };
  } catch (err) {
    return {
      ok: false,
      available: true,
      payload: null,
      error: String((err && err.message) || 'firestore_get_failed').slice(0, 120),
    };
  }
}

/**
 * Strongly consistent write + immediate read-back verification in
 * `integration_secrets/<docId>` (TEST project only).
 */
export async function writeTestFirestoreDoc(env, docId, payloadString, fetchImpl = fetch) {
  const sa = parseTestServiceAccount(env);
  if (!sa) return { ok: false, available: false, error: 'firestore_test_secret_missing' };

  try {
    const token = await getTestFirestoreAccessToken(sa, fetchImpl);
    const updatedAt = new Date().toISOString();
    const url = buildDocUrl(docId);

    const writeRes = await fetchImpl(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        fields: {
          payload: { stringValue: String(payloadString) },
          updatedAt: { stringValue: updatedAt },
          env: { stringValue: 'test' },
          source: { stringValue: 'kenax_worker' },
        },
      }),
    });
    if (!writeRes.ok) {
      return { ok: false, available: true, error: `firestore_write_http_${writeRes.status}` };
    }

    // Strongly consistent read-back verify
    const verifyRes = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    const verifyData = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok) {
      return { ok: false, available: true, error: `firestore_verify_http_${verifyRes.status}` };
    }
    const readBack = verifyData?.fields?.payload?.stringValue ?? null;
    if (readBack !== String(payloadString)) {
      return { ok: false, available: true, error: 'firestore_verify_mismatch' };
    }

    return { ok: true, available: true, payload: readBack, updatedAt };
  } catch (err) {
    return {
      ok: false,
      available: true,
      error: String((err && err.message) || 'firestore_write_failed').slice(0, 120),
    };
  }
}

export function resetFirestoreTokenCacheForTest() {
  cachedAccessToken = null;
}
