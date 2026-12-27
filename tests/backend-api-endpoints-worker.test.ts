import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const express = require('express');
const {
  mountAdminApiRoutes,
  encryptSecret,
  decryptSecret,
  validateAllowedBaseUrl,
  ALLOWED_PATHAO_HOSTS,
} = require('../functions/adminApiRoutes.js');

const TEST_ENC_KEY = crypto.randomBytes(32).toString('hex');

function createInMemoryVault() {
  const secrets = new Map<string, any>();
  const integrations = new Map<string, any>();
  const dedup = new Map<string, number>();
  const logs: any[] = [];
  return {
    secrets,
    integrations,
    dedup,
    logs,
    async readSecretDoc(id: string) {
      return secrets.get(id) ? { ...secrets.get(id) } : null;
    },
    async writeSecretDoc(id: string, data: any) {
      secrets.set(id, { ...(secrets.get(id) || {}), ...data });
    },
    async deleteSecretDoc(id: string) {
      secrets.delete(id);
    },
    async readIntegrationDoc(id: string) {
      return integrations.get(id) ? { ...integrations.get(id) } : null;
    },
    async writeIntegrationDoc(id: string, data: any) {
      integrations.set(id, { ...(integrations.get(id) || {}), ...data });
    },
    async listIntegrations() {
      return Array.from(integrations.entries()).map(([id, data]) => ({ id, ...data }));
    },
    async checkAndMarkEventDedup(hash: string, ttlMs: number) {
      const exp = dedup.get(hash);
      if (exp && exp > Date.now()) return true;
      dedup.set(hash, Date.now() + ttlMs);
      return false;
    },
    async appendMetaLog(entry: any) {
      logs.unshift(entry);
    },
    async readMetaLogs(limit = 50) {
      return logs.slice(0, limit);
    },
    async clearMetaLogs() {
      logs.length = 0;
    },
  };
}

function startTestServer(app: any): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
}

async function runTests() {
  let passed = 0;

  // Test 1: AES-256-GCM encryption round-trip & missing-key rejection
  {
    const sample = 'EAAGm0PX4ZCpsTEST_SECRET_TOKEN_987654';
    const encrypted = encryptSecret(sample, TEST_ENC_KEY);
    assert.ok(encrypted.startsWith('enc:v1:'), 'Encrypted value must use enc:v1 prefix');
    assert.ok(!encrypted.includes(sample), 'Encrypted value must never contain plaintext token');
    assert.equal(decryptSecret(encrypted, TEST_ENC_KEY), sample, 'Round-trip decryption must match');
    assert.throws(() => encryptSecret(sample, ''), /INTEGRATIONS_ENCRYPTION_KEY/, 'Must refuse encryption without env key');
    passed++;
    console.log('✓ Test 1: AES-256-GCM encrypt/decrypt round-trip and missing-key guard passed');
  }

  // Test 2: SSRF allowlist rejects loopback/private/unknown domains
  {
    assert.equal(
      validateAllowedBaseUrl('https://api-hermes.pathao.com', '', ALLOWED_PATHAO_HOSTS, 'Pathao').ok,
      true
    );
    assert.equal(
      validateAllowedBaseUrl('http://api-hermes.pathao.com', '', ALLOWED_PATHAO_HOSTS, 'Pathao').ok,
      false
    );
    assert.equal(
      validateAllowedBaseUrl('https://127.0.0.1:8080', '', ALLOWED_PATHAO_HOSTS, 'Pathao').ok,
      false
    );
    assert.equal(
      validateAllowedBaseUrl('https://169.254.169.254/latest/meta-data', '', ALLOWED_PATHAO_HOSTS, 'Pathao').ok,
      false
    );
    assert.equal(
      validateAllowedBaseUrl('https://evil.example.com', '', ALLOWED_PATHAO_HOSTS, 'Pathao').ok,
      false
    );
    passed++;
    console.log('✓ Test 2: SSRF allowlist validation passed');
  }

  // Test 3: firebase.json rewrites /api/admin/**, /api/meta/**, /api/courier/** BEFORE **
  {
    const fbJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase.json'), 'utf8'));
    const rewrites: Array<{ source: string; function?: any; destination?: string }> = fbJson.hosting.rewrites;
    const spaIdx = rewrites.findIndex((r) => r.source === '**');
    assert.ok(spaIdx > 0, 'SPA fallback rewrite must exist');
    for (const required of ['/api/admin/**', '/api/meta/**', '/api/courier/**', '/api/integrations/gated-tabs']) {
      const idx = rewrites.findIndex((r) => r.source === required);
      assert.ok(idx >= 0 && idx < spaIdx, `${required} must rewrite to Cloud Function BEFORE ** fallback`);
      assert.equal(rewrites[idx].function?.functionId, 'museIntegrationApi');
    }
    passed++;
    console.log('✓ Test 3: firebase.json API rewrites precede SPA fallback');
  }

  // Test 4: Functions mountAdminApiRoutes — CAPI token save, redaction, dedup, Pathao reject, Steadfast fraud
  {
    const vault = createInMemoryVault();
    const capturedCalls: Array<{ url: string; init: any }> = [];
    const mockFetch = async (url: string, init: any = {}) => {
      capturedCalls.push({ url, init });
      if (url.includes('graph.facebook.com') && url.includes('?fields=id,name')) {
        return new Response(JSON.stringify({ id: '1860090335274653', name: 'KenaX Pixel' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('graph.facebook.com') && url.includes('/events')) {
        return new Response(JSON.stringify({ events_received: 1, fbtrace_id: 'trace_123' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('pathao.com/aladdin/api/v1/issue-token')) {
        return new Response(JSON.stringify({ message: 'The user credentials were incorrect.' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('fraud_check/01711223344')) {
        return new Response(
          JSON.stringify({
            total_parcels: 10,
            total_delivered: 9,
            total_cancelled: 1,
            courierData: {
              steadfast: { total_parcel: 6, success_parcel: 5, cancelled_parcel: 1 },
              pathao: { total_parcel: 4, success_parcel: 4, cancelled_parcel: 0 },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ message: 'Not mocked' }), { status: 404 });
    };

    const app = express();
    app.use(express.json());
    const authGuard = (req: any, res: any, next: any) => {
      if (req.headers.authorization === 'Bearer valid-super-admin-token-123456') {
        req.superAdminActor = { email: 'admin@kenaxbd.com' };
        return next();
      }
      return res.status(401).json({ ok: false, error: 'unauthorized' });
    };
    mountAdminApiRoutes(app, {
      vault,
      requireSuperAdmin: authGuard,
      verifyAuthenticatedStaff: authGuard,
      fetchImpl: mockFetch,
      getEncryptionKey: () => TEST_ENC_KEY,
    });

    const srv = await startTestServer(app);
    try {
      // 4a. Unauthenticated CAPI save rejected with JSON 401
      const unauth = await fetch(`${srv.baseUrl}/api/admin/integrations/meta_ads/capi-token`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'EAAGdummyToken123456' }),
      });
      assert.equal(unauth.status, 401);
      assert.match(unauth.headers.get('content-type') || '', /application\/json/);

      // 4b. Authenticated CAPI save encrypts token at rest & returns Set + last4 (never raw token)
      const rawCapi = 'EAAGsuperSecretTokenValue9876';
      const saveRes = await fetch(`${srv.baseUrl}/api/admin/integrations/meta_ads/capi-token`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer valid-super-admin-token-123456',
        },
        body: JSON.stringify({ token: rawCapi, pixelId: '1860090335274653' }),
      });
      const saveJson: any = await saveRes.json();
      assert.equal(saveRes.status, 200);
      assert.equal(saveJson.ok, true);
      assert.equal(saveJson.configured, true);
      assert.equal(saveJson.last4, '9876');
      assert.equal(saveJson.verified, true);
      assert.ok(!JSON.stringify(saveJson).includes(rawCapi), 'Response must never expose raw token');
      const storedDoc = vault.secrets.get('meta_ads');
      assert.ok(storedDoc.encryptedSecrets.capiToken.startsWith('enc:v1:'));
      assert.ok(!storedDoc.encryptedSecrets.capiToken.includes(rawCapi));
      const graphVerifyCall = capturedCalls.find((c) => c.url.includes('?fields=id,name'));
      assert.equal(graphVerifyCall?.init?.headers?.Authorization, `Bearer ${rawCapi}`);
      assert.ok(!graphVerifyCall?.url.includes('access_token='), 'Must use Bearer header, never URL param');

      // 4c. /api/meta/status reports configured without exposing raw token
      const statusRes = await fetch(`${srv.baseUrl}/api/meta/status`);
      const statusJson: any = await statusRes.json();
      assert.equal(statusJson.configured, true);
      assert.equal(statusJson.last4, '9876');
      assert.ok(!JSON.stringify(statusJson).includes(rawCapi));

      // 4d. /api/meta/events sends hashed PII, BDT currency, Bearer header, and deduplicates repeat event_id
      const evPayload = {
        eventName: 'Purchase',
        eventId: 'pur_dedup_001',
        customData: { value: 1450 },
        userData: { email: 'BUYER@EXAMPLE.COM', phone: '01711223344' },
        testEventCode: 'TEST1234',
      };
      const ev1 = await (
        await fetch(`${srv.baseUrl}/api/meta/events`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(evPayload),
        })
      ).json();
      assert.equal(ev1.success, true);
      assert.equal(ev1.deduped, false);

      const capiCall = capturedCalls.find((c) => c.url.includes('/events'));
      const sentBody = JSON.parse(capiCall?.init?.body);
      assert.equal(sentBody.test_event_code, 'TEST1234');
      assert.equal(sentBody.data[0].custom_data.currency, 'BDT');
      assert.equal(sentBody.data[0].event_id, 'pur_dedup_001');
      assert.equal(
        sentBody.data[0].user_data.em[0],
        crypto.createHash('sha256').update('buyer@example.com').digest('hex')
      );
      assert.equal(
        sentBody.data[0].user_data.ph[0],
        crypto.createHash('sha256').update('8801711223344').digest('hex')
      );

      const ev2 = await (
        await fetch(`${srv.baseUrl}/api/meta/events`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(evPayload),
        })
      ).json();
      assert.equal(ev2.success, true);
      assert.equal(ev2.deduped, true);

      // 4d-2. /api/admin/integrations/meta_ads/capi-event supports nested { event, test_event_code } & pre-hashed user_data
      const hashedEm = crypto.createHash('sha256').update('nested@example.com').digest('hex');
      const hashedPh = crypto.createHash('sha256').update('8801911223344').digest('hex');
      const capiEvRes = await fetch(`${srv.baseUrl}/api/admin/integrations/meta_ads/capi-event`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          event: {
            event_name: 'Purchase',
            event_id: 'KB-998877',
            event_source_url: 'https://kenaxbd.web.app/checkout',
            user_data: { em: [hashedEm], ph: [hashedPh], fbp: 'fb.1.123.456' },
            custom_data: { value: 1990, currency: 'BDT', content_ids: ['SKU-FN-1'] },
          },
          test_event_code: 'TEST9988',
        }),
      });
      const capiEvJson: any = await capiEvRes.json();
      assert.equal(capiEvRes.status, 200);
      assert.equal(capiEvJson.ok, true);
      assert.equal(capiEvJson.deduped, false);
      const lastGraphBody = JSON.parse(capturedCalls[capturedCalls.length - 1]?.init?.body);
      assert.equal(lastGraphBody.test_event_code, 'TEST9988');
      assert.equal(lastGraphBody.data[0].event_id, 'KB-998877');
      assert.equal(lastGraphBody.data[0].user_data.em[0], hashedEm);
      assert.equal(lastGraphBody.data[0].user_data.ph[0], hashedPh);
      assert.deepEqual(lastGraphBody.data[0].custom_data.content_ids, ['SKU-FN-1']);

      // 4e. Pathao dummy credentials rejected honestly with HTTP 401 JSON
      const pathaoRes = await fetch(`${srv.baseUrl}/api/admin/integrations/pathao/connect`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer valid-super-admin-token-123456',
        },
        body: JSON.stringify({
          publicConfig: { clientId: 'dummy', username: 'dummy@example.com', storeId: '123' },
          secrets: { clientSecret: 'dummy_secret', password: 'dummy_password' },
        }),
      });
      const pathaoJson: any = await pathaoRes.json();
      assert.equal(pathaoRes.status, 401);
      assert.equal(pathaoJson.ok, false);
      assert.equal(pathaoJson.tested, true);
      assert.equal(pathaoJson.result.ok, false);

      // 4f. Steadfast fraud check returns honest 503 when keys missing, real data when provided (/api/admin/courier/fraud-check & /api/courier/check-fraud)
      const sfMissing = await fetch(`${srv.baseUrl}/api/admin/courier/fraud-check`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: '01711223344' }),
      });
      assert.equal(sfMissing.status, 503);
      assert.equal(((await sfMissing.json()) as any).success, false);

      const sfLive = await fetch(`${srv.baseUrl}/api/admin/courier/fraud-check`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: '01711223344', apiKey: 'testkey123', secretKey: 'testsecret123' }),
      });
      const sfJson: any = await sfLive.json();
      assert.equal(sfLive.status, 200);
      assert.equal(sfJson.success, true);
      assert.equal(sfJson.totalOrders, 10);
      assert.equal(sfJson.deliveredOrders, 9);
      assert.equal(sfJson.successRate, 90);
      assert.equal(sfJson.riskLevel, 'safe');
      assert.equal(sfJson.courierBreakdown.length, 2);
      assert.equal(saveJson.set, true);
    } finally {
      await srv.close();
    }
    passed++;
    console.log('✓ Test 4: Functions CAPI encryption, dedup, Pathao reject, and Steadfast fraud check passed');
  }

  // Test 5: Cloudflare Worker admin-api-routes handles /production prefix + /api/admin/courier/fraud-check + honest JSON
  {
    const { handleAdminApiRequest } = await import('../cloudflare-worker/admin-api-routes.js');
    const unauthRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/pathao/connect', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      {}
    );
    assert.equal(unauthRes.status, 401);
    assert.match(unauthRes.headers.get('content-type') || '', /application\/json/);

    const pathaoRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/pathao/connect', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer worker-admin-token-1234567890',
        },
        body: JSON.stringify({
          publicConfig: { clientId: 'bad', username: 'bad@example.com', storeId: '1' },
          secrets: { clientSecret: 'bad_secret', password: 'bad_password' },
        }),
      }),
      { ADMIN_API_TOKEN: 'worker-admin-token-1234567890' },
      async () =>
        new Response(JSON.stringify({ message: 'Invalid client credentials' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })
    );
    assert.equal(pathaoRes.status, 401);
    const pJson: any = await pathaoRes.json();
    assert.equal(pJson.ok, false);
    assert.equal(pJson.tested, true);

    const fraudMissingRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/admin/courier/fraud-check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: '01711223344' }),
      }),
      {}
    );
    assert.equal(fraudMissingRes.status, 503);
    assert.equal(((await fraudMissingRes.json()) as any).ok, false);

    const statusRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/meta/status'),
      {}
    );
    assert.equal(statusRes.status, 200);
    assert.equal(((await statusRes.json()) as any).configured, false);
    passed++;
    console.log('✓ Test 5: Cloudflare Worker /production prefix & admin API routes return honest JSON passed');
  }

  // Test 6: Frontend Worker base URL routing (TEST root vs PRODUCTION /production prefix) + CORS header safety
  {
    const { getBackendWorkerBaseUrl, buildBackendApiUrl } = await import('../src/lib/appEnv.ts');
    assert.equal(getBackendWorkerBaseUrl('test'), 'https://kenax-bd.sadikrtx3060.workers.dev');
    assert.equal(
      getBackendWorkerBaseUrl('production'),
      'https://kenax-bd.sadikrtx3060.workers.dev/production'
    );
    assert.equal(
      buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-token', 'test'),
      'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token'
    );
    assert.equal(
      buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-token', 'production'),
      'https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/meta_ads/capi-token'
    );
    assert.equal(
      buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-event', 'test'),
      'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-event'
    );
    assert.equal(
      buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-event', 'production'),
      'https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/meta_ads/capi-event'
    );
    assert.equal(
      buildBackendApiUrl('/api/admin/integrations/pathao/connect', 'test'),
      'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/pathao/connect'
    );
    assert.equal(
      buildBackendApiUrl('/api/admin/courier/fraud-check', 'production'),
      'https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/courier/fraud-check'
    );

    const apiClientSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/integrationsApiClient.ts'),
      'utf8'
    );
    assert.ok(apiClientSource.includes('buildBackendApiUrl'), 'integrationsApiClient must use buildBackendApiUrl');
    assert.ok(
      apiClientSource.includes('buildWorkerSafeHeaders'),
      'integrationsApiClient must strip disallowed CORS headers like X-App-Env'
    );
    const fraudSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/courierFraudService.ts'),
      'utf8'
    );
    assert.ok(
      fraudSource.includes("buildBackendApiUrl('/api/admin/courier/fraud-check')"),
      'courierFraudService must target Worker /api/admin/courier/fraud-check'
    );
    passed++;
    console.log('✓ Test 6: Client Worker URL routing & CORS-safe headers passed');
  }

  console.log(`\nALL ${passed}/6 BACKEND API ENDPOINT TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
