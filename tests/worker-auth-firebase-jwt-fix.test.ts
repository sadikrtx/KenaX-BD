import assert from 'node:assert/strict';
import {
  handleAdminApiRequest,
  _resetFirebaseJwksCacheForTests,
} from '../cloudflare-worker/admin-api-routes.js';

function toBase64Url(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function signRs256Jwt(
  privateKey: CryptoKey,
  kid: string,
  payload: Record<string, any>,
  headerOverride: Record<string, any> = {}
): Promise<string> {
  const headerB64 = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid, ...headerOverride }));
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const sigBuf = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, signingInput);
  return `${headerB64}.${payloadB64}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

async function signHs256Jwt(secret: string, payload: Record<string, any>): Promise<string> {
  const headerB64 = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${headerB64}.${payloadB64}`)
  );
  return `${headerB64}.${payloadB64}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

function createMockKv() {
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

async function runTests() {
  console.log('--- Running Prompt 38: Worker Firebase JWT + HMAC Staff Auth Tests ---');
  _resetFirebaseJwksCacheForTests();

  // Generate real RS256 keypair for JWKS testing
  const rsaPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );
  const publicJwk = (await crypto.subtle.exportKey('jwk', rsaPair.publicKey)) as Record<string, any>;
  const kid = 'test-firebase-kid-01';
  const jwksPayload = {
    keys: [{ ...publicJwk, kid, use: 'sig', alg: 'RS256' }],
  };

  const staffSecret = 'super-secret-staff-hmac-key-at-least-32-chars-long!!';
  const staticAdminToken = 'static-worker-admin-token-1234567890';
  const kv = createMockKv();
  const workerEnv = {
    INTEGRATIONS_KV: kv,
    INTEGRATIONS_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    STAFF_AUTH_TOKEN_SECRET: staffSecret,
    ADMIN_API_TOKEN: staticAdminToken,
    ADMIN_EMAILS: 'sadikrtx3060@gmail.com',
  };

  const metaGraphCalls: Array<{ url: string; body?: any }> = [];
  const mockFetch = async (url: string, init: RequestInit = {}) => {
    const u = String(url);
    if (u.includes('securetoken@system.gserviceaccount.com')) {
      return new Response(JSON.stringify(jwksPayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
      });
    }
    metaGraphCalls.push({
      url: u,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    if (u.includes('/events')) {
      return new Response(JSON.stringify({ events_received: 1 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ id: '1860090335274653', name: 'KenaX BD' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const nowSec = Math.floor(Date.now() / 1000);

  // 1. Valid TEST Firebase ID token (NO static ADMIN_API_TOKEN needed!) saves token ok:true & sends Server PageView ok:true
  const testAdminJwt = await signRs256Jwt(rsaPair.privateKey, kid, {
    aud: 'gen-lang-client-0077501500',
    iss: 'https://securetoken.google.com/gen-lang-client-0077501500',
    sub: 'uid-super-admin-1',
    email: 'sadikrtx3060@gmail.com',
    email_verified: true,
    iat: nowSec - 10,
    auth_time: nowSec - 10,
    exp: nowSec + 3600,
  });

  const envWithoutStatic = {
    INTEGRATIONS_KV: kv,
    INTEGRATIONS_ENCRYPTION_KEY: workerEnv.INTEGRATIONS_ENCRYPTION_KEY,
    STAFF_AUTH_TOKEN_SECRET: staffSecret,
  };

  const saveTestRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${testAdminJwt}` },
      body: JSON.stringify({ token: 'EAA_FIREBASE_JWT_TEST_TOKEN_7777', pixelId: '1860090335274653' }),
    }),
    envWithoutStatic,
    mockFetch as any
  );
  assert.equal(saveTestRes?.status, 200);
  const saveTestJson = await saveTestRes!.json();
  assert.equal(saveTestJson.ok, true);
  assert.equal(saveTestJson.configured, true);
  assert.equal(saveTestJson.last4, '7777');

  // Verify Server PageView succeeds immediately with saved token
  const pvRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: {
          event_name: 'PageView',
          event_id: 'pageview-jwt-verify-01',
          event_source_url: 'https://ais-pre-nziktgpe56nlsqktopppvl-693170375322.asia-southeast1.run.app/',
        },
        test_event_code: 'TESTJWT1',
      }),
    }),
    envWithoutStatic,
    mockFetch as any
  );
  assert.equal(pvRes?.status, 200);
  const pvJson = await pvRes!.json();
  assert.equal(pvJson.ok, true);
  assert.equal(pvJson.eventName, 'PageView');
  assert.equal(pvJson.eventsReceived, 1);
  console.log('✓ Test 1 passed: TEST Firebase RS256 JWT saves CAPI token ok:true & delivers Server PageView ok:true');

  // 2. Valid PRODUCTION Firebase ID token (kenaxbd) works on /production route
  const prodAdminJwt = await signRs256Jwt(rsaPair.privateKey, kid, {
    aud: 'kenaxbd',
    iss: 'https://securetoken.google.com/kenaxbd',
    sub: 'uid-prod-admin',
    email: 'sadikrtx3060@gmail.com',
    email_verified: true,
    iat: nowSec - 10,
    exp: nowSec + 3600,
  });
  const saveProdRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/meta_ads/capi-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${prodAdminJwt}` },
      body: JSON.stringify({ token: 'EAA_FIREBASE_JWT_PROD_TOKEN_8888' }),
    }),
    envWithoutStatic,
    mockFetch as any
  );
  assert.equal(saveProdRes?.status, 200);
  assert.equal((await saveProdRes!.json()).ok, true);
  console.log('✓ Test 2 passed: PRODUCTION Firebase RS256 JWT (kenaxbd) verified');

  // 3. Rejects unauthorized/forged/expired/wrong-aud/unverified/non-admin JWTs
  const cases: Array<{ label: string; header?: string; expectedReason: string }> = [
    { label: 'missing header', expectedReason: 'missing_bearer' },
    {
      label: 'non-admin verified email',
      header: `Bearer ${await signRs256Jwt(rsaPair.privateKey, kid, {
        aud: 'gen-lang-client-0077501500',
        iss: 'https://securetoken.google.com/gen-lang-client-0077501500',
        sub: 'uid-customer',
        email: 'random@example.com',
        email_verified: true,
        iat: nowSec - 10,
        exp: nowSec + 3600,
      })}`,
      expectedReason: 'forbidden_not_admin',
    },
    {
      label: 'unverified admin email',
      header: `Bearer ${await signRs256Jwt(rsaPair.privateKey, kid, {
        aud: 'gen-lang-client-0077501500',
        iss: 'https://securetoken.google.com/gen-lang-client-0077501500',
        sub: 'uid-unverified',
        email: 'sadikrtx3060@gmail.com',
        email_verified: false,
        iat: nowSec - 10,
        exp: nowSec + 3600,
      })}`,
      expectedReason: 'forbidden_not_admin',
    },
    {
      label: 'wrong audience project',
      header: `Bearer ${await signRs256Jwt(rsaPair.privateKey, kid, {
        aud: 'evil-other-project',
        iss: 'https://securetoken.google.com/evil-other-project',
        sub: 'uid-evil',
        email: 'sadikrtx3060@gmail.com',
        email_verified: true,
        iat: nowSec - 10,
        exp: nowSec + 3600,
      })}`,
      expectedReason: 'invalid_audience',
    },
    {
      label: 'expired JWT',
      header: `Bearer ${await signRs256Jwt(rsaPair.privateKey, kid, {
        aud: 'gen-lang-client-0077501500',
        iss: 'https://securetoken.google.com/gen-lang-client-0077501500',
        sub: 'uid-expired',
        email: 'sadikrtx3060@gmail.com',
        email_verified: true,
        iat: nowSec - 7200,
        exp: nowSec - 60,
      })}`,
      expectedReason: 'token_expired',
    },
    {
      label: 'tampered signature',
      header: `Bearer ${testAdminJwt.slice(0, -6)}AAAAAA`,
      expectedReason: 'invalid_signature',
    },
    {
      label: 'alg:none attack',
      header: `Bearer ${toBase64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }))}.${toBase64Url(
        JSON.stringify({ email: 'sadikrtx3060@gmail.com', email_verified: true, exp: nowSec + 3600 })
      )}.aaaaaaaaaaaaaaaaaaaaaaaa`,
      expectedReason: 'unsupported_jwt_alg',
    },
  ];

  for (const c of cases) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (c.header) headers.Authorization = c.header;
    const res = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
        method: 'POST',
        headers,
        body: JSON.stringify({ token: 'EAA_SHOULD_NOT_SAVE_0000' }),
      }),
      envWithoutStatic,
      mockFetch as any
    );
    assert.equal(res?.status, 401, `${c.label} must return 401`);
    const json = await res!.json();
    assert.equal(json.reason, c.expectedReason, `${c.label} expected reason ${c.expectedReason}, got ${json.reason}`);
  }
  console.log('✓ Test 3 passed: All invalid/forged/non-admin JWT cases rejected with 401');

  // 4. HMAC Staff Token verification
  const validStaffJwt = await signHs256Jwt(staffSecret, {
    iss: 'kenaxbd-staff-auth',
    sub: 'staff-super-2',
    email: 'sadikrtx3060@gmail.com',
    role: 'super_admin',
    tv: 1,
    iat: nowSec - 10,
    exp: nowSec + 3600,
  });
  const staffSaveRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validStaffJwt}` },
      body: JSON.stringify({ token: 'EAA_HMAC_STAFF_SAVE_TOKEN_5555' }),
    }),
    envWithoutStatic,
    mockFetch as any
  );
  assert.equal(staffSaveRes?.status, 200);
  assert.equal((await staffSaveRes!.json()).ok, true);

  const wrongSecretJwt = await signHs256Jwt('wrong-hmac-secret-at-least-32-characters-long!!', {
    iss: 'kenaxbd-staff-auth',
    sub: 'staff-super-2',
    email: 'sadikrtx3060@gmail.com',
    role: 'super_admin',
    iat: nowSec - 10,
    exp: nowSec + 3600,
  });
  const wrongSecretRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${wrongSecretJwt}` },
      body: JSON.stringify({ token: 'EAA_WRONG_HMAC_0000' }),
    }),
    envWithoutStatic,
    mockFetch as any
  );
  assert.equal(wrongSecretRes?.status, 401);
  assert.equal((await wrongSecretRes!.json()).reason, 'invalid_staff_signature');

  const moderatorJwt = await signHs256Jwt(staffSecret, {
    iss: 'kenaxbd-staff-auth',
    sub: 'staff-mod-1',
    email: 'mod@kenaxbd.com',
    role: 'moderator',
    iat: nowSec - 10,
    exp: nowSec + 3600,
  });
  const modRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${moderatorJwt}` },
      body: JSON.stringify({ token: 'EAA_MOD_BLOCKED_0000' }),
    }),
    envWithoutStatic,
    mockFetch as any
  );
  assert.equal(modRes?.status, 401);
  assert.equal((await modRes!.json()).reason, 'forbidden_staff_role');
  console.log('✓ Test 4 passed: HMAC staff JWT accepted for admin, rejected for wrong secret/moderator');

  // 5. Static ADMIN_API_TOKEN & revoke-key via Firebase JWT both work
  const staticRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staticAdminToken}` },
      body: JSON.stringify({ token: 'EAA_STATIC_ADMIN_SAVE_1111' }),
    }),
    workerEnv,
    mockFetch as any
  );
  assert.equal(staticRes?.status, 200);

  const revokeRes = await handleAdminApiRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/revoke-key', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${testAdminJwt}` },
    }),
    workerEnv,
    mockFetch as any
  );
  assert.equal(revokeRes?.status, 200);
  assert.equal((await revokeRes!.json()).revoked, true);
  console.log('✓ Test 5 passed: Static ADMIN_API_TOKEN & Firebase JWT revoke-key work cleanly');

  console.log('ALL PROMPT 38 TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
