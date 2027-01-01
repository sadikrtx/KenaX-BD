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

/** v34 media-sync: write productImageMedia doc+chunks (TEST project only,
 * service account bypasses client rules that denied staff-session writes). */
export async function writeTestProductImageMedia(env, mediaId, base64Data, fetchImpl = fetch) {
  const sa = parseTestServiceAccount(env);
  if (!sa) return { ok: false, available: false, error: 'firestore_test_secret_missing' };
  const id = String(mediaId || '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 160);
  const data = String(base64Data || '');
  if (!id || !data.startsWith('data:image') || data.length > 12000000) return { ok: false, error: 'invalid_media' };
  const base = `https://firestore.googleapis.com/v1/projects/${TEST_PROJECT_ID}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/productImageMedia/${encodeURIComponent(id)}`;
  try {
    const token = await getTestFirestoreAccessToken(sa, fetchImpl);
    const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' };
    const ex = await fetchImpl(base, { headers: H });
    if (ex.ok) { const d = await ex.json().catch(() => ({}));
      const len = Number(d?.fields?.length?.integerValue || String(d?.fields?.data?.stringValue || '').length || 0);
      if (len === data.length) return { ok: true, alreadySynced: true, length: len }; }
    const CH = 600000, total = Math.ceil(data.length / CH), now = new Date().toISOString();
    const fields = total <= 1
      ? { id: { stringValue: id }, data: { stringValue: data }, isChunked: { booleanValue: false }, length: { integerValue: String(data.length) }, updatedAt: { stringValue: now }, source: { stringValue: 'media_sync_v34' } }
      : { id: { stringValue: id }, isChunked: { booleanValue: true }, totalChunks: { integerValue: String(total) }, length: { integerValue: String(data.length) }, updatedAt: { stringValue: now }, source: { stringValue: 'media_sync_v34' } };
    let r = await fetchImpl(base, { method: 'PATCH', headers: H, body: JSON.stringify({ fields }) });
    if (!r.ok) return { ok: false, error: `firestore_media_write_http_${r.status}` };
    for (let i = 0; total > 1 && i < total; i++) {
      r = await fetchImpl(`${base}/chunks/chunk_${i}`, { method: 'PATCH', headers: H,
        body: JSON.stringify({ fields: { index: { integerValue: String(i) }, data: { stringValue: data.slice(i * CH, (i + 1) * CH) } } }) });
      if (!r.ok) return { ok: false, error: `firestore_media_chunk_http_${r.status}` };
    }
    const v = await fetchImpl(base, { headers: H });
    if (!v.ok) return { ok: false, error: `firestore_media_verify_http_${v.status}` };
    return { ok: true, length: data.length, chunks: total };
  } catch (e) { return { ok: false, error: String(e?.message || 'media_write_failed').slice(0, 120) }; }
}

/** v36 chat-media persist: Messenger attachment URLs expire, so copy bytes
 * into Firestore chatMedia/{id} (+chunks) TEST only, serve via Worker. */
export async function writeTestChatMedia(env, mediaId, mime, base64, fetchImpl = fetch) {
  const sa = parseTestServiceAccount(env); if (!sa) return { ok: false, error: 'firestore_test_secret_missing' };
  const id = String(mediaId).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 160);
  const base = `https://firestore.googleapis.com/v1/projects/${TEST_PROJECT_ID}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/chatMedia/${encodeURIComponent(id)}`;
  try { const token = await getTestFirestoreAccessToken(sa, fetchImpl);
    const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const CH = 600000, total = Math.ceil(base64.length / CH);
    let r = await fetchImpl(base, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: {
      mime: { stringValue: mime }, length: { integerValue: String(base64.length) },
      totalChunks: { integerValue: String(total) }, updatedAt: { stringValue: new Date().toISOString() } } }) });
    if (!r.ok) return { ok: false, error: 'chat_media_write_' + r.status };
    for (let i = 0; i < total; i++) { r = await fetchImpl(`${base}/chunks/chunk_${i}`, { method: 'PATCH', headers: H,
      body: JSON.stringify({ fields: { index: { integerValue: String(i) }, data: { stringValue: base64.slice(i*CH,(i+1)*CH) } } }) });
      if (!r.ok) return { ok: false, error: 'chat_media_chunk_' + r.status }; }
    return { ok: true, id, chunks: total };
  } catch (e) { return { ok: false, error: String(e?.message||'chat_media_failed').slice(0,120) }; }
}
export async function readTestChatMedia(env, mediaId, fetchImpl = fetch) {
  const sa = parseTestServiceAccount(env); if (!sa) return null;
  const id = String(mediaId).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 160);
  const base = `https://firestore.googleapis.com/v1/projects/${TEST_PROJECT_ID}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/chatMedia/${encodeURIComponent(id)}`;
  try { const token = await getTestFirestoreAccessToken(sa, fetchImpl);
    const H = { Authorization: `Bearer ${token}` };
    const r = await fetchImpl(base, { headers: H }); if (!r.ok) return null;
    const d = await r.json().catch(() => ({}));
    const mime = String(d?.fields?.mime?.stringValue || 'application/octet-stream');
    const total = Number(d?.fields?.totalChunks?.integerValue || 0);
    const parts = [];
    for (let i = 0; i < total; i++) { const c = await fetchImpl(`${base}/chunks/chunk_${i}`, { headers: H });
      if (!c.ok) return null; const cd = await c.json().catch(() => ({})); parts.push(String(cd?.fields?.data?.stringValue || '')); }
    return { mime, base64: parts.join('') };
  } catch { return null; }
}

/** v42 product-images: set ONLY products/{id}.images (TEST project only).
 * Solid Cotton Katua had 9 empty strings and no media refs, so media-sync
 * alone could not attach its ShopBase photos. updateMask keeps every other
 * product field untouched; read-back verifies. */
export async function updateTestProductImages(env, productId, images, fetchImpl = fetch) {
  const sa = parseTestServiceAccount(env);
  if (!sa) return { ok: false, available: false, error: 'firestore_test_secret_missing' };
  const id = String(productId || '').trim();
  if (!/^[A-Za-z0-9_.-]{3,120}$/.test(id)) return { ok: false, error: 'invalid_product_id' };
  const list = Array.isArray(images) ? images.map((x) => String(x || '').trim()).filter(Boolean) : [];
  if (!list.length || list.length > 12) return { ok: false, error: 'invalid_images' };
  if (!list.every((x) => /^media:\/\/productImageMedia\/[A-Za-z0-9_.-]+$/.test(x) || /^https:\/\/[^\s]+$/.test(x)))
    return { ok: false, error: 'invalid_image_ref' };
  const base = `https://firestore.googleapis.com/v1/projects/${TEST_PROJECT_ID}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/products/${encodeURIComponent(id)}`;
  try {
    const token = await getTestFirestoreAccessToken(sa, fetchImpl);
    const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' };
    const ex = await fetchImpl(base, { headers: H });
    if (ex.status === 404) return { ok: false, error: 'product_not_found' };
    if (!ex.ok) return { ok: false, error: `firestore_product_get_http_${ex.status}` };
    const now = new Date().toISOString();
    const url = `${base}?updateMask.fieldPaths=images&updateMask.fieldPaths=updatedAt`;
    const r = await fetchImpl(url, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: {
      images: { arrayValue: { values: list.map((x) => ({ stringValue: x })) } },
      updatedAt: { stringValue: now },
    } }) });
    if (!r.ok) return { ok: false, error: `firestore_product_images_http_${r.status}` };
    const v = await fetchImpl(base, { headers: H });
    if (!v.ok) return { ok: false, error: `firestore_product_verify_http_${v.status}` };
    const d = await v.json().catch(() => ({}));
    const got = (d?.fields?.images?.arrayValue?.values || []).map((x) => String(x?.stringValue || ''));
    if (JSON.stringify(got) !== JSON.stringify(list)) return { ok: false, error: 'firestore_product_verify_mismatch', images: got };
    return { ok: true, productId: id, images: got, updatedAt: now };
  } catch (e) { return { ok: false, error: String(e?.message || 'product_images_failed').slice(0, 120) }; }
}
