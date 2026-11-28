import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  CATALOGUE_BY_ID,
  INTEGRATION_CATALOGUE,
  getDerivedPermissionFoldersForIntegration,
} from '../src/lib/integrationCatalogue.ts';
import { IntegrationsStore } from '../src/db/integrationsStore.ts';
import { mountIntegrationRoutes } from '../src/server/integrationRoutes.ts';

function startHttpServer(app: express.Express): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function reqJson(
  baseUrl: string,
  route: string,
  options: { method?: string; headers?: Record<string, string>; body?: any } = {}
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-payverify-xadik-'));
  const museCfgPath = path.join(process.cwd(), 'data', 'muse_integration_config.json');
  const hadMuseCfg = fs.existsSync(museCfgPath);
  const originalMuseCfg = hadMuseCfg ? fs.readFileSync(museCfgPath, 'utf-8') : null;

  let server: http.Server | null = null;

  try {
    console.log('1. Checking PayVerify & XADIK AI catalogue definitions and permission folders...');
    const payverifyCat = CATALOGUE_BY_ID.payverify;
    assert.ok(payverifyCat, 'PayVerify must exist in INTEGRATION_CATALOGUE');
    assert.equal(payverifyCat.kind, 'payment');
    assert.deepEqual(
      payverifyCat.fields.map((f) => f.key),
      ['workerUrl', 'storeKey'],
      'PayVerify connect modal must ask ONLY PayVerify Worker URL and Store Key'
    );
    assert.equal(
      INTEGRATION_CATALOGUE.filter((x) => x.id === 'payverify').length,
      1,
      'Must have only a single PayVerify connector entry'
    );

    const pvFolders = getDerivedPermissionFoldersForIntegration('payverify');
    const pvKeys = pvFolders.flatMap((f) => f.items.map((i) => i.key));
    assert.ok(pvKeys.includes('sync_numbers'), 'PayVerify permissions must include sync_numbers');
    assert.ok(pvKeys.includes('verify_checkout_payment'), 'PayVerify permissions must include verify_checkout_payment');

    const xadikCat = CATALOGUE_BY_ID.xadik_ai;
    assert.ok(xadikCat, 'XADIK AI must exist in INTEGRATION_CATALOGUE');
    assert.equal(xadikCat.kind, 'ai');

    const store = new IntegrationsStore(tmpDir);
    const app = express();
    app.use(express.json());
    app.get('/api/health', (_req, res) => res.json({ status: 'ok', app: 'KenaX BD' }));

    const requireSuperAdminStaff: express.RequestHandler = (req: any, res, next) => {
      const role = String(req.headers['x-test-role'] || 'super_admin');
      if (role !== 'super_admin') {
        return res.status(403).json({ ok: false, error: 'super_admin_only' });
      }
      req.verifiedStaff = { staffId: 'staff-1', name: 'Test Super Admin', role: 'super_admin' };
      next();
    };
    const requireAuthenticatedStaff: express.RequestHandler = (req: any, _res, next) => {
      req.verifiedStaff = { staffId: 'staff-2', name: 'Staff', role: 'manager' };
      next();
    };

    let nextPayverifyProbeMode: 'pass' | 'bad_key' | 'empty_numbers' | 'unreachable' = 'pass';
    const mockedFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('127.0.0.1') && url.endsWith('/api/health')) {
        return new Response(JSON.stringify({ status: 'ok', app: 'KenaX BD' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://payverify.example.workers.dev/health')) {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        if (nextPayverifyProbeMode === 'unreachable') {
          throw new Error('ECONNREFUSED');
        }
        if (nextPayverifyProbeMode === 'bad_key' || hdrs['x-store-key'] !== 'pv_live_secret_9876') {
          return new Response(JSON.stringify({ ok: false, error: 'Invalid Store Key' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (nextPayverifyProbeMode === 'empty_numbers') {
          return new Response(JSON.stringify({ ok: true, numbers: {} }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            ok: true,
            numbers: {
              bkash: '01711112222',
              nagad: '01811113333',
              rocket: '01911114444',
              upay: '01611115555',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected outbound fetch to ${url}`);
    };

    mountIntegrationRoutes(app, {
      store,
      requireSuperAdminStaff,
      requireAuthenticatedStaff,
      checkIsEnvPreview: () => true,
      fetchImpl: mockedFetch,
    });

    const started = await startHttpServer(app);
    server = started.server;
    const baseUrl = started.baseUrl;

    console.log('2. Testing PayVerify SSRF guard & failure modes...');
    const ssrfRes = await reqJson(baseUrl, '/api/admin/integrations/payverify/connect', {
      method: 'POST',
      body: { publicConfig: { workerUrl: 'http://127.0.0.1:8787' }, secrets: { storeKey: 'pv_live_secret_9876' } },
    });
    assert.equal(ssrfRes.status, 400);
    assert.equal(ssrfRes.data.result?.messageBn, 'Worker পৌঁছানো যাচ্ছে না');

    nextPayverifyProbeMode = 'unreachable';
    const unreachRes = await reqJson(baseUrl, '/api/admin/integrations/payverify/connect', {
      method: 'POST',
      body: { publicConfig: { workerUrl: 'https://payverify.example.workers.dev' }, secrets: { storeKey: 'pv_live_secret_9876' } },
    });
    assert.equal(unreachRes.status, 400);
    assert.equal(unreachRes.data.result?.messageBn, 'Worker পৌঁছানো যাচ্ছে না');

    nextPayverifyProbeMode = 'bad_key';
    const badKeyRes = await reqJson(baseUrl, '/api/admin/integrations/payverify/connect', {
      method: 'POST',
      body: { publicConfig: { workerUrl: 'https://payverify.example.workers.dev' }, secrets: { storeKey: 'wrong_key_0000' } },
    });
    assert.equal(badKeyRes.status, 400);
    assert.equal(badKeyRes.data.result?.messageBn, 'Store Key সঠিক নয়');

    nextPayverifyProbeMode = 'empty_numbers';
    const emptyRes = await reqJson(baseUrl, '/api/admin/integrations/payverify/connect', {
      method: 'POST',
      body: { publicConfig: { workerUrl: 'https://payverify.example.workers.dev' }, secrets: { storeKey: 'pv_live_secret_9876' } },
    });
    assert.equal(emptyRes.status, 400);
    assert.equal(emptyRes.data.result?.messageBn, 'কোনো নম্বর সেট নেই');
    assert.equal(store.isUsable('payverify'), false, 'Failed connect MUST NOT mark PayVerify usable');

    console.log('3. Testing PayVerify connect PASS, masked secret, permissions, and clean disconnect...');
    nextPayverifyProbeMode = 'pass';
    const passRes = await reqJson(baseUrl, '/api/admin/integrations/payverify/connect', {
      method: 'POST',
      body: { publicConfig: { workerUrl: 'https://payverify.example.workers.dev/' }, secrets: { storeKey: 'pv_live_secret_9876' } },
    });
    assert.equal(passRes.status, 200);
    assert.equal(passRes.data.ok, true);
    assert.equal(passRes.data.result?.status, 'connected');
    assert.deepEqual(passRes.data.result?.extraMetrics?.methods, {
      bkash: '01711112222',
      nagad: '01811113333',
      rocket: '01911114444',
      upay: '01611115555',
    });

    const hubAfterConnect = await reqJson(baseUrl, '/api/admin/integrations');
    const pvCard = hubAfterConnect.data.integrations.find((x: any) => x.id === 'payverify');
    assert.equal(pvCard.status, 'connected');
    assert.equal(pvCard.secretMeta?.storeKey?.configured, true);
    assert.equal(pvCard.secretMeta?.storeKey?.last4, '9876');
    assert.equal(JSON.stringify(hubAfterConnect.data).includes('pv_live_secret_9876'), false, 'Secret must NEVER appear in hub response');

    const pvPermUpdate = await reqJson(baseUrl, '/api/admin/integrations/payverify/permissions', {
      method: 'PUT',
      body: { permissions: { sync_numbers: false, verify_checkout_payment: true } },
    });
    assert.equal(pvPermUpdate.status, 200);
    assert.equal(pvPermUpdate.data.permissions.sync_numbers, false);
    assert.equal(pvPermUpdate.data.permissions.verify_checkout_payment, true);

    const nonAdminRes = await reqJson(baseUrl, '/api/admin/integrations/payverify/disconnect', {
      method: 'POST',
      headers: { 'x-test-role': 'manager' },
      body: {},
    });
    assert.equal(nonAdminRes.status, 403, 'Non-Super-Admin must be blocked from PayVerify disconnect');

    const disconnectRes = await reqJson(baseUrl, '/api/admin/integrations/payverify/disconnect', {
      method: 'POST',
      body: {},
    });
    assert.equal(disconnectRes.status, 200);
    assert.equal(store.getSecret('payverify', 'storeKey'), '', 'PayVerify Store Key must be removed on disconnect');
    const pvAfterDisconnect = disconnectRes.data.snapshot.integrations.find((x: any) => x.id === 'payverify');
    assert.equal(pvAfterDisconnect.disconnected, true);
    assert.equal(pvAfterDisconnect.secretMeta?.storeKey, undefined);
    assert.equal(pvAfterDisconnect.publicConfig?.methods, undefined);

    console.log('4. Testing XADIK AI honest status, Super Admin key issue/reveal, widget toggle & /api/health probe...');
    const xadikNonAdminReveal = await reqJson(baseUrl, '/api/admin/integrations/xadik_ai/reveal-key', {
      method: 'POST',
      headers: { 'x-test-role': 'admin' },
      body: {},
    });
    assert.equal(xadikNonAdminReveal.status, 403, 'Only Super Admin may reveal XADIK Integration API Key');

    const issueRes = await reqJson(baseUrl, '/api/admin/integrations/xadik_ai/issue-key', {
      method: 'POST',
      body: {},
    });
    assert.equal(issueRes.status, 200);
    assert.ok(String(issueRes.data.apiKey || '').startsWith('knx_muse_'));

    const revealRes = await reqJson(baseUrl, '/api/admin/integrations/xadik_ai/reveal-key', {
      method: 'POST',
      body: {},
    });
    assert.equal(revealRes.status, 200);
    assert.equal(revealRes.data.apiKey, issueRes.data.apiKey);

    // Ensure raw Integration Key does NOT leak into GET /api/admin/integrations
    const hubWithXadik = await reqJson(baseUrl, '/api/admin/integrations');
    assert.equal(JSON.stringify(hubWithXadik.data).includes(issueRes.data.apiKey), false, 'Plaintext API key must only return on explicit tap-to-reveal');
    const xadikCard = hubWithXadik.data.integrations.find((x: any) => x.id === 'xadik_ai');
    assert.equal(xadikCard.status, 'not_connected', 'XADIK AI must never auto-mark connected');
    assert.equal(xadikCard.extraMetrics?.storeBaseUrl, 'https://kenax-bd.sadikrtx3060.workers.dev');
    assert.equal(xadikCard.extraMetrics?.integrationKeyMeta?.configured, true);
    assert.equal(xadikCard.extraMetrics?.integrationKeyMeta?.last4, issueRes.data.apiKey.slice(-4));
    assert.equal(xadikCard.extraMetrics?.integrationKeyMeta?.revealable, true);

    // Reject enabling widget without ID
    const badWidgetEnable = await reqJson(baseUrl, '/api/admin/integrations/xadik_ai/widget', {
      method: 'PUT',
      body: { widgetId: '', widgetEnabled: true },
    });
    assert.equal(badWidgetEnable.status, 400);

    // Reject malformed widget ID
    const invalidWidgetId = await reqJson(baseUrl, '/api/admin/integrations/xadik_ai/widget', {
      method: 'PUT',
      body: { widgetId: '<script>alert(1)</script>', widgetEnabled: true },
    });
    assert.equal(invalidWidgetId.status, 400);

    // Save + enable valid widget ID
    const enableWidget = await reqJson(baseUrl, '/api/admin/integrations/xadik_ai/widget', {
      method: 'PUT',
      body: { widgetId: 'xdk_store_kenax_01', widgetEnabled: true },
    });
    assert.equal(enableWidget.status, 200);
    const xadikAfterWidget = enableWidget.data.snapshot.integrations.find((x: any) => x.id === 'xadik_ai');
    assert.equal(xadikAfterWidget.status, 'not_connected', 'Saving XADIK widget must never set status=connected');
    assert.equal(xadikAfterWidget.extraMetrics?.widgetEnabled, true);

    const storefrontOn = await reqJson(baseUrl, '/api/storefront/xadik-widget');
    assert.equal(storefrontOn.status, 200);
    assert.deepEqual(storefrontOn.data, { ok: true, enabled: true, widgetId: 'xdk_store_kenax_01' });

    const disableWidget = await reqJson(baseUrl, '/api/admin/integrations/xadik_ai/widget', {
      method: 'PUT',
      body: { widgetId: 'xdk_store_kenax_01', widgetEnabled: false },
    });
    assert.equal(disableWidget.status, 200);

    const storefrontOff = await reqJson(baseUrl, '/api/storefront/xadik-widget');
    assert.equal(storefrontOff.status, 200);
    assert.deepEqual(storefrontOff.data, { ok: true, enabled: false, widgetId: 'xdk_store_kenax_01' });

    const healthTest = await reqJson(baseUrl, '/api/admin/integrations/xadik_ai/test', {
      method: 'POST',
      body: {},
    });
    assert.equal(healthTest.status, 200);
    assert.equal(healthTest.data.ok, true);
    assert.equal(healthTest.data.result?.status, 'not_connected', 'XADIK test probes local /api/health and must not claim external connected');

    console.log('5. Verifying zero browser storage secret writes & official logo asset references...');
    const xadikCardSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/integrations/XadikAiCard.tsx'), 'utf-8');
    const storefrontWidgetSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/StorefrontXadikWidget.tsx'), 'utf-8');
    const logoSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/integrations/IntegrationLogo.tsx'), 'utf-8');
    assert.equal(/localStorage|sessionStorage/i.test(xadikCardSrc), false);
    assert.equal(/localStorage|sessionStorage/i.test(storefrontWidgetSrc), false);
    assert.ok(logoSrc.includes('/assets/aistudio/pay-verify-icon-transparent__1__152f91a2.png'));
    assert.ok(logoSrc.includes('/assets/aistudio/d681f3163512e0d81fa850a0762e56192343d9122f64fb89eaa9cbe0b044f650_d681f316.png'));

    console.log('✅ All PayVerify & XADIK AI integration tests passed!');
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    if (hadMuseCfg && originalMuseCfg !== null) {
      fs.writeFileSync(museCfgPath, originalMuseCfg, 'utf-8');
    } else if (!hadMuseCfg && fs.existsSync(museCfgPath)) {
      fs.unlinkSync(museCfgPath);
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
