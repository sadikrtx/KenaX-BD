import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import workerEntry from '../cloudflare-worker/catalog-feed-worker.js';
import {
  _resetFirebaseJwksCacheForTests,
  handleAdminApiRequest,
} from '../cloudflare-worker/admin-api-routes.js';

function createMemoryKv() {
  const store = new Map<string, string>();
  return {
    async get(key: string, opts?: { type?: string }) {
      const val = store.get(key);
      if (val === undefined) return null;
      return opts?.type === 'json' ? JSON.parse(val) : val;
    },
    async put(key: string, value: string) {
      store.set(key, String(value));
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function signFirebaseJwt(
  privateKey: crypto.KeyObject,
  kid: string,
  claims: Record<string, any>
): string {
  const header = { alg: 'RS256', typ: 'JWT', kid };
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(input), privateKey);
  return `${input}.${b64url(sig)}`;
}

async function run() {
  const devOrigin =
    'https://ais-dev-nziktgpe56nlsqktopppvl-693170375322.asia-southeast1.run.app';
  const sharedOrigin =
    'https://ais-pre-nziktgpe56nlsqktopppvl-693170375322.asia-southeast1.run.app';
  const prodOrigin = 'https://kenaxbd.web.app';
  const evilOrigin = 'https://attacker.example';

  const env = {
    INTEGRATIONS_KV: createMemoryKv(),
    INTEGRATIONS_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    FIREBASE_PROJECT_IDS: 'gen-lang-client-0077501500,kenaxbd',
    ADMIN_EMAILS: 'sadikrtx3060@gmail.com',
  };

  // 1. CORS preflight on capi-token, capi-event, and /production prefix
  for (const [path, origin] of [
    ['/api/admin/integrations/meta_ads/capi-token', devOrigin],
    ['/api/admin/integrations/meta_ads/capi-event', sharedOrigin],
    ['/production/api/admin/integrations/meta_ads/capi-token', prodOrigin],
    ['/api/meta/status', devOrigin],
  ]) {
    const res = await handleAdminApiRequest(
      new Request(`https://kenax-bd.sadikrtx3060.workers.dev${path}`, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'authorization, content-type, x-app-env, accept, cache-control',
        },
      }),
      env
    );
    assert.ok(res, `OPTIONS ${path} should return a Response`);
    assert.equal(res.status, 204, `OPTIONS ${path} should return 204`);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), origin);
    assert.notEqual(res.headers.get('Access-Control-Allow-Origin'), '*');
    const allowHeaders = (res.headers.get('Access-Control-Allow-Headers') || '').toLowerCase();
    for (const h of ['authorization', 'content-type', 'x-app-env', 'accept', 'cache-control', 'x-requested-with']) {
      assert.ok(allowHeaders.includes(h), `Allow-Headers missing ${h}`);
    }
    const allowMethods = (res.headers.get('Access-Control-Allow-Methods') || '').toUpperCase();
    assert.ok(allowMethods.includes('POST') && allowMethods.includes('DELETE') && allowMethods.includes('OPTIONS'));
    assert.equal(res.headers.get('Access-Control-Max-Age'), '86400');
  }

  // 2. Unlisted origin must not get ACAO echoed
  const evilRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
      method: 'OPTIONS',
      headers: { Origin: evilOrigin, 'Access-Control-Request-Method': 'POST' },
    }),
    env
  );
  assert.ok(evilRes);
  assert.equal(evilRes.headers.get('Access-Control-Allow-Origin'), null);

  // 3. Unauthenticated POST capi-token must return 401 WITH CORS headers
  const unauthRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
      method: 'POST',
      headers: { Origin: devOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'short' }),
    }),
    env
  );
  assert.ok(unauthRes);
  assert.equal(unauthRes.status, 401);
  assert.equal(unauthRes.headers.get('Access-Control-Allow-Origin'), devOrigin);
  const unauthJson = await unauthRes.json();
  assert.equal(unauthJson.ok, false);

  // 4. Signed Firebase RS256 ID token saves CAPI token & fires Server PageView
  _resetFirebaseJwksCacheForTests();
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-kid-cors-1', use: 'sig', alg: 'RS256' };
  const nowSec = Math.floor(Date.now() / 1000);
  const adminJwt = signFirebaseJwt(privateKey, 'test-kid-cors-1', {
    iss: 'https://securetoken.google.com/gen-lang-client-0077501500',
    aud: 'gen-lang-client-0077501500',
    sub: 'uid-admin-1',
    email: 'sadikrtx3060@gmail.com',
    email_verified: true,
    iat: nowSec - 10,
    auth_time: nowSec - 10,
    exp: nowSec + 3600,
  });

  const mockFetch = async (url: string) => {
    if (String(url).includes('securetoken@system.gserviceaccount.com')) {
      return new Response(JSON.stringify({ keys: [jwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
      });
    }
    if (String(url).includes('graph.facebook.com') && String(url).includes('?fields=id,name')) {
      return new Response(JSON.stringify({ id: '1860090335274653', name: 'KenaX Pixel' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (String(url).includes('/events')) {
      return new Response(JSON.stringify({ events_received: 1 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const saveRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
      method: 'POST',
      headers: {
        Origin: devOrigin,
        Authorization: `Bearer ${adminJwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token: 'EAATestValidToken1234567890' }),
    }),
    env,
    mockFetch
  );
  assert.ok(saveRes);
  assert.equal(saveRes.status, 200);
  assert.equal(saveRes.headers.get('Access-Control-Allow-Origin'), devOrigin);
  const saveJson = await saveRes.json();
  assert.equal(saveJson.ok, true);
  assert.equal(saveJson.configured, true);
  assert.equal(saveJson.verified, true);

  // Server PageView
  const pvRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-event', {
      method: 'POST',
      headers: { Origin: devOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: {
          event_name: 'PageView',
          event_id: 'pv_cors_test_1',
          event_source_url: `${devOrigin}/`,
          user_data: {},
        },
        test_event_code: 'TEST12345',
      }),
    }),
    env,
    mockFetch
  );
  assert.ok(pvRes);
  assert.equal(pvRes.status, 200);
  assert.equal(pvRes.headers.get('Access-Control-Allow-Origin'), devOrigin);
  const pvJson = await pvRes.json();
  assert.equal(pvJson.ok, true);
  assert.equal(pvJson.eventsReceived, 1);

  // 5. Upstream Meta Graph API network error returns 502 JSON WITH CORS headers
  const failFetch = async () => {
    throw new Error('network down');
  };
  const failRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-event', {
      method: 'POST',
      headers: { Origin: devOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: { event_name: 'PageView', event_id: 'pv_net_fail_2', user_data: {} },
      }),
    }),
    env,
    failFetch
  );
  assert.ok(failRes);
  assert.equal(failRes.status, 502);
  assert.equal(failRes.headers.get('Access-Control-Allow-Origin'), devOrigin);
  const failJson = await failRes.json();
  assert.equal(failJson.ok, false);

  // 6. GET /api/meta/status and /api/meta/logs return 200 WITH CORS headers
  for (const p of ['/api/meta/status', '/api/meta/logs']) {
    const r = await handleAdminApiRequest(
      new Request(`https://kenax-bd.sadikrtx3060.workers.dev${p}`, {
        method: 'GET',
        headers: { Origin: devOrigin },
      }),
      env
    );
    assert.ok(r);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), devOrigin);
  }

  // 7. /api/meta/catalog.xml bypasses handleAdminApiRequest
  const catPass = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/meta/catalog.xml', { method: 'GET' }),
    env
  );
  assert.equal(catPass, null);

  // 8. Unknown /api/* route via default worker entry still includes CORS headers
  const nfRes = await workerEntry.fetch(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/unknown-route', {
      method: 'GET',
      headers: { Origin: devOrigin },
    }),
    env
  );
  assert.equal(nfRes.status, 404);
  assert.equal(nfRes.headers.get('Access-Control-Allow-Origin'), devOrigin);

  console.log('PASS worker-cors-failed-fetch-fix (8/8 assertions)');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
