import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  INTEGRATION_CATALOGUE,
  generateCustomWorkerTemplate,
} from '../src/lib/integrationCatalogue.ts';
import {
  IntegrationsStore,
  sanitizeSiteSettingsPayload,
} from '../src/db/integrationsStore.ts';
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-integrations-test-'));
  console.log('1. Testing catalogue completeness, worker template & legacy scrubbing...');

  const expectedIds = [
    'bkash',
    'nagad',
    'rocket',
    'sslcommerz',
    'shurjopay',
    'aamarpay',
    'steadfast',
    'pathao',
    'redx',
    'carrybee',
    'whatsapp',
    'telegram',
    'sms_gateway',
    'gmail',
    'resend',
    'mailchimp',
    'messenger',
    'fcm_push',
    'meta_ads',
    'tiktok_ads',
    'google_ads',
    'meta_catalogue',
    'muse',
    'gemini',
    'openai',
    'cloudinary',
    'imgbb',
    'google_drive',
    'turnstile',
  ];

  for (const id of expectedIds) {
    assert.ok(
      INTEGRATION_CATALOGUE.some((c) => c.id === id),
      `Missing catalogue item: ${id}`
    );
  }

  const workerTpl = generateCustomWorkerTemplate({
    name: 'Order Sync Worker',
    integrationId: 'custom_order_sync_worker',
    permissionsSectionKey: 'OrderSyncWorker',
  });
  assert.ok(workerTpl.includes('/health'));
  assert.ok(workerTpl.includes('/api/integration/worker-guard/custom_order_sync_worker'));

  // Test sanitizeSiteSettingsPayload scrubs secrets & legacy Sheets
  const dirtySettings = {
    siteName: 'KenaX BD',
    steadfastApiKey: 'sf_raw_key_1234',
    steadfastSecretKey: 'sf_raw_sec_5678',
    googleSpreadsheetId: 'sheet_123',
    googleSpreadsheetUrl: 'https://docs.google.com/spreadsheets/d/abc',
    courierCredentials: {
      steadfastApiKey: 'sf_raw_key_1234',
      pathaoPassword: 'secret_pw',
      customCouriers: [{ id: 'c1', name: 'X', apiKey: 'secret123', secretKey: 'secret456' }],
    },
    advertiserSettings: {
      meta: { pixelId: '123456789012345', capiToken: 'EAAG_SECRET_TOKEN_9999' },
      tiktok: { pixelId: 'C123456', eventsApiToken: 'TT_SECRET_8888' },
    },
  };
  const scrubbed = sanitizeSiteSettingsPayload(dirtySettings);
  assert.equal(scrubbed.steadfastApiKey, undefined);
  assert.equal(scrubbed.googleSpreadsheetId, undefined);
  assert.equal(scrubbed.courierCredentials.steadfastApiKey, undefined);
  assert.equal(scrubbed.courierCredentials.pathaoPassword, undefined);
  assert.equal(scrubbed.courierCredentials.customCouriers[0].apiKey, undefined);
  assert.equal(scrubbed.advertiserSettings.meta.capiToken, undefined);
  assert.equal(scrubbed.advertiserSettings.meta.hasCapiToken, true);
  assert.equal(scrubbed.advertiserSettings.meta.capiTokenLast4, '9999');
  assert.equal(scrubbed.advertiserSettings.tiktok.eventsApiToken, undefined);
  assert.equal(scrubbed.advertiserSettings.tiktok.eventsApiTokenLast4, '8888');

  // Seed legacy settings file in isolated tmpDir and verify migration
  fs.writeFileSync(
    path.join(tmpDir, 'server_settings.json'),
    JSON.stringify(dirtySettings, null, 2),
    'utf-8'
  );
  const store = new IntegrationsStore(tmpDir);
  const initialSnapshot = store.getAllPublicStates();
  assert.equal(store.getSecret('steadfast', 'apiKey'), 'sf_raw_key_1234');
  assert.equal(store.getSecret('meta_ads', 'capiToken'), 'EAAG_SECRET_TOKEN_9999');
  const scrubbedDisk = JSON.parse(fs.readFileSync(path.join(tmpDir, 'server_settings.json'), 'utf-8'));
  assert.equal(scrubbedDisk.steadfastApiKey, undefined);
  assert.equal(scrubbedDisk.advertiserSettings.meta.capiToken, undefined);
  assert.ok(initialSnapshot.integrations.length >= expectedIds.length);

  console.log('2. Booting Express router with deterministic mock upstream fetch...');
  const mockFetchImpl: typeof fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    // Telegram getMe
    if (url.includes('api.telegram.org/bot')) {
      if (url.includes('botBAD_TOKEN')) {
        return new Response(JSON.stringify({ ok: false, description: 'Unauthorized' }), { status: 401 });
      }
      return new Response(
        JSON.stringify({ ok: true, result: { id: 123, username: 'kenax_test_bot', first_name: 'KenaX Bot' } }),
        { status: 200 }
      );
    }

    // Turnstile siteverify
    if (url.includes('challenges.cloudflare.com/turnstile/v0/siteverify')) {
      const bodyStr = init?.body ? init.body.toString() : '';
      const params = new URLSearchParams(bodyStr);
      const sec = params.get('secret') || '';
      const tok = params.get('response') || '';
      if (sec !== '0x4_VALID_SECRET') {
        return new Response(
          JSON.stringify({ success: false, 'error-codes': ['invalid-input-secret'] }),
          { status: 200 }
        );
      }
      if (tok === 'DUMMY_SITEVERIFY_PROBE_TOKEN') {
        return new Response(
          JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }),
          { status: 200 }
        );
      }
      if (tok === 'CF_VALID_CLIENT_TOKEN') {
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }),
        { status: 200 }
      );
    }

    // Mailchimp
    if (url.includes('api.mailchimp.com/3.0/lists/') && !url.includes('/members/')) {
      return new Response(
        JSON.stringify({ id: 'aud_123', name: 'KenaX VIP List', stats: { member_count: 42 } }),
        { status: 200 }
      );
    }
    if (url.includes('api.mailchimp.com/3.0/lists/') && url.includes('/members/')) {
      return new Response(JSON.stringify({ id: 'mem_1', status: 'subscribed' }), { status: 200 });
    }
    if (url.includes('api.mailchimp.com/3.0/campaigns') && url.endsWith('/campaigns')) {
      return new Response(JSON.stringify({ id: 'camp_999' }), { status: 200 });
    }
    if (url.includes('/campaigns/camp_999/content') || url.includes('/campaigns/camp_999/actions/send')) {
      return new Response(null, { status: 204 });
    }

    // Custom Courier / Custom Integration endpoints
    if (url === 'https://courier-ok.example/health') {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url === 'https://courier-bad.example/health') {
      return new Response(JSON.stringify({ error: 'bad' }), { status: 500 });
    }
    if (url === 'https://worker-ok.example/health') {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url === 'https://worker-bad.example/health') {
      return new Response(JSON.stringify({ ok: false }), { status: 502 });
    }
    if (url === 'https://nenoba-api.example/v1/health') {
      const authHeader = (init?.headers as any)?.Authorization || (init?.headers as any)?.['X-API-Key'] || '';
      if (String(authHeader).includes('nenoba_live_7711')) {
        return new Response(JSON.stringify({ ok: true, model: 'nenoba-v1' }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
    }
    if (url === 'https://hooks.example.com/kenax-order-webhook') {
      const secHeader = (init?.headers as any)?.['X-Webhook-Secret'] || '';
      if (secHeader === 'whsec_test_3322') {
        return new Response(JSON.stringify({ received: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'invalid_signature' }), { status: 401 });
    }

    return new Response(JSON.stringify({ error: `Unhandled mock URL: ${url}` }), { status: 404 });
  };

  const app = express();
  app.use(express.json());

  const requireSuperAdminStaff: express.RequestHandler = (req: any, res, next) => {
    const role = String(req.headers['x-test-role'] || '');
    if (role !== 'super_admin') {
      return res.status(403).json({ ok: false, error: 'Super Admin required' });
    }
    req.verifiedStaff = { staffId: 'staff_sa', name: 'Owner', role: 'super_admin' };
    next();
  };

  const requireAuthenticatedStaff: express.RequestHandler = (req: any, res, next) => {
    const role = String(req.headers['x-test-role'] || '');
    if (!role) {
      return res.status(401).json({ ok: false, error: 'Auth required' });
    }
    req.verifiedStaff = { staffId: 'staff_mod', name: 'Moderator', role };
    next();
  };

  mountIntegrationRoutes(app, {
    store,
    requireSuperAdminStaff,
    requireAuthenticatedStaff,
    checkIsEnvPreview: () => false,
    fetchImpl: mockFetchImpl,
  });

  const { server, baseUrl } = await startHttpServer(app);
  const SA = { 'x-test-role': 'super_admin' };
  const MOD = { 'x-test-role': 'moderator' };

  try {
    console.log('3. Testing RBAC enforcement & zero-secret exposure...');
    const nonSaHub = await reqJson(baseUrl, '/api/admin/integrations', { headers: MOD });
    assert.equal(nonSaHub.status, 403);

    const modGated = await reqJson(baseUrl, '/api/integrations/gated-tabs', { headers: MOD });
    assert.equal(modGated.status, 200);
    assert.equal(modGated.data.gatedTabs.telegram, false);

    console.log('4. Testing connect-and-test-first, alert warnings & key rotation...');
    // Fail connect telegram
    const tgFail = await reqJson(baseUrl, '/api/admin/integrations/telegram/connect', {
      method: 'POST',
      headers: SA,
      body: { secrets: { botToken: 'BAD_TOKEN_1111' } },
    });
    assert.equal(tgFail.status, 400);
    assert.equal(tgFail.data.ok, false);

    // Must NOT be connected; warning must be created
    const warningsAfterFail = await reqJson(baseUrl, '/api/admin/alert-warnings', { headers: SA });
    assert.ok(
      warningsAfterFail.data.warnings.some((w: any) => w.integrationId === 'telegram' && !w.resolved),
      'Expected unresolved warning for failed telegram test'
    );

    const hubAfterFail = await reqJson(baseUrl, '/api/admin/integrations', { headers: SA });
    const tgCardFail = hubAfterFail.data.integrations.find((x: any) => x.id === 'telegram');
    assert.equal(tgCardFail.status, 'not_connected');

    // Pass connect telegram
    const tgPass = await reqJson(baseUrl, '/api/admin/integrations/telegram/connect', {
      method: 'POST',
      headers: SA,
      body: { secrets: { botToken: 'GOOD_TOKEN_9876' } },
    });
    assert.equal(tgPass.status, 200);
    assert.equal(tgPass.data.ok, true);

    // Raw secret MUST NOT appear anywhere in public state or summary
    const hubAfterPass = await reqJson(baseUrl, '/api/admin/integrations', { headers: SA });
    assert.equal(JSON.stringify(hubAfterPass.data).includes('GOOD_TOKEN_9876'), false);
    const tgCardPass = hubAfterPass.data.integrations.find((x: any) => x.id === 'telegram');
    assert.equal(tgCardPass.status, 'connected');
    assert.equal(tgCardPass.publicConfig.botUsername, 'kenax_test_bot');
    assert.equal(tgCardPass.secretMeta.botToken.last4, '9876');
    assert.equal(hubAfterPass.data.gatedTabs.telegram, true);

    // Prior warning resolved automatically
    const warningsAfterPass = await reqJson(baseUrl, '/api/admin/alert-warnings', { headers: SA });
    const tgWarn = warningsAfterPass.data.warnings.find((w: any) => w.integrationId === 'telegram');
    assert.equal(tgWarn.resolved, true);

    // Replace key fails -> preserves old key
    const replaceFail = await reqJson(baseUrl, '/api/admin/integrations/telegram/replace-key', {
      method: 'POST',
      headers: SA,
      body: { secrets: { botToken: 'BAD_TOKEN_NEW' } },
    });
    assert.equal(replaceFail.status, 400);
    assert.equal(store.getSecret('telegram', 'botToken'), 'GOOD_TOKEN_9876');

    // Replace key succeeds -> rotates key
    const replaceOk = await reqJson(baseUrl, '/api/admin/integrations/telegram/replace-key', {
      method: 'POST',
      headers: SA,
      body: { secrets: { botToken: 'GOOD_TOKEN_5544' } },
    });
    assert.equal(replaceOk.status, 200);
    assert.equal(store.getSecret('telegram', 'botToken'), 'GOOD_TOKEN_5544');

    // Disconnect -> sets disconnected flag, preserves secret, flips gatedTabs.telegram false
    const disc = await reqJson(baseUrl, '/api/admin/integrations/telegram/disconnect', {
      method: 'POST',
      headers: SA,
    });
    assert.equal(disc.status, 200);
    assert.equal(disc.data.snapshot.gatedTabs.telegram, false);
    assert.equal(store.getSecret('telegram', 'botToken'), 'GOOD_TOKEN_5544');

    // Reconnect restores it
    const reconn = await reqJson(baseUrl, '/api/admin/integrations/telegram/reconnect', {
      method: 'POST',
      headers: SA,
    });
    assert.equal(reconn.status, 200);
    assert.equal(reconn.data.snapshot.gatedTabs.telegram, true);

    // Revoke key removes secret completely
    const revoke = await reqJson(baseUrl, '/api/admin/integrations/telegram/revoke-key', {
      method: 'DELETE',
      headers: SA,
    });
    assert.equal(revoke.status, 200);
    assert.equal(store.getSecret('telegram', 'botToken'), '');

    console.log('5. Testing partial status (Google Ads GA4 only) & Turnstile verification...');
    const gadsPartial = await reqJson(baseUrl, '/api/admin/integrations/google_ads/connect', {
      method: 'POST',
      headers: SA,
      body: { publicConfig: { ga4MeasurementId: 'G-TEST123456' } },
    });
    assert.equal(gadsPartial.status, 200);
    assert.equal(gadsPartial.data.result.status, 'partial');

    const gadsFull = await reqJson(baseUrl, '/api/admin/integrations/google_ads/connect', {
      method: 'POST',
      headers: SA,
      body: {
        publicConfig: {
          ga4MeasurementId: 'G-TEST123456',
          googleAdsConversionId: 'AW-123456789',
          googleAdsPurchaseLabel: 'AbCdEf123',
        },
      },
    });
    assert.equal(gadsFull.status, 200);
    assert.equal(gadsFull.data.result.status, 'connected');

    // Turnstile bypassed when not connected
    const tsBefore = await reqJson(baseUrl, '/api/security/turnstile/config');
    assert.equal(tsBefore.data.enabled, false);
    assert.equal(tsBefore.data.siteKey, '');
    const tsBypass = await reqJson(baseUrl, '/api/security/turnstile/verify', {
      method: 'POST',
      body: { token: '' },
    });
    assert.equal(tsBypass.status, 200);
    assert.equal(tsBypass.data.bypassed, true);

    // Connect Turnstile with bad secret fails
    const tsBad = await reqJson(baseUrl, '/api/admin/integrations/turnstile/connect', {
      method: 'POST',
      headers: SA,
      body: {
        publicConfig: { siteKey: '0x4_SITE_KEY', protectCheckout: true, protectLogin: true, protectRegister: true },
        secrets: { secretKey: '0x4_WRONG' },
      },
    });
    assert.equal(tsBad.status, 400);

    // Connect Turnstile with valid secret passes
    const tsGood = await reqJson(baseUrl, '/api/admin/integrations/turnstile/connect', {
      method: 'POST',
      headers: SA,
      body: {
        publicConfig: { siteKey: '0x4_SITE_KEY', protectCheckout: true, protectLogin: true, protectRegister: false },
        secrets: { secretKey: '0x4_VALID_SECRET' },
      },
    });
    assert.equal(tsGood.status, 200);

    const tsCfg = await reqJson(baseUrl, '/api/security/turnstile/config');
    assert.equal(tsCfg.data.enabled, true);
    assert.equal(tsCfg.data.siteKey, '0x4_SITE_KEY');
    assert.equal(tsCfg.data.forms.checkout, true);
    assert.equal(tsCfg.data.forms.register, false);
    assert.equal(JSON.stringify(tsCfg.data).includes('0x4_VALID_SECRET'), false);

    const tsVerifyMissing = await reqJson(baseUrl, '/api/security/turnstile/verify', {
      method: 'POST',
      body: {},
    });
    assert.equal(tsVerifyMissing.status, 400);

    const tsVerifyFail = await reqJson(baseUrl, '/api/security/turnstile/verify', {
      method: 'POST',
      body: { token: 'BOT_FAKE_TOKEN' },
    });
    assert.equal(tsVerifyFail.status, 403);

    const tsVerifyPass = await reqJson(baseUrl, '/api/security/turnstile/verify', {
      method: 'POST',
      body: { token: 'CF_VALID_CLIENT_TOKEN' },
    });
    assert.equal(tsVerifyPass.status, 200);
    assert.equal(tsVerifyPass.data.ok, true);

    console.log('6. Testing Mailchimp subscribe, sync, bulk offer & FCM push subscribe...');
    const subRes = await reqJson(baseUrl, '/api/newsletter/subscribe', {
      method: 'POST',
      body: { email: 'buyer@example.com', source: 'footer' },
    });
    assert.equal(subRes.status, 200);
    assert.equal(subRes.data.added, true);

    const mcConnect = await reqJson(baseUrl, '/api/admin/integrations/mailchimp/connect', {
      method: 'POST',
      headers: SA,
      body: {
        publicConfig: { audienceId: 'aud_123' },
        secrets: { apiKey: 'mc_key_9999-us21' },
      },
    });
    assert.equal(mcConnect.status, 200);

    const mcSync = await reqJson(baseUrl, '/api/admin/integrations/mailchimp/sync', {
      method: 'POST',
      headers: SA,
    });
    assert.equal(mcSync.status, 200);
    assert.equal(mcSync.data.syncedCount, 1);

    const mcOfferUnconfirmed = await reqJson(baseUrl, '/api/admin/integrations/mailchimp/send-offer', {
      method: 'POST',
      headers: SA,
      body: { subject: 'Eid Offer', html: '<p>20% Off</p>', confirmed: false },
    });
    assert.equal(mcOfferUnconfirmed.status, 400);

    const mcOfferConfirmed = await reqJson(baseUrl, '/api/admin/integrations/mailchimp/send-offer', {
      method: 'POST',
      headers: SA,
      body: { subject: 'Eid Offer', html: '<p>20% Off</p>', confirmed: true },
    });
    assert.equal(mcOfferConfirmed.status, 200);
    assert.equal(mcOfferConfirmed.data.campaignId, 'camp_999');

    const pushRes = await reqJson(baseUrl, '/api/push/subscribe', {
      method: 'POST',
      body: { token: 'fcm_device_token_1' },
    });
    assert.equal(pushRes.status, 200);
    assert.equal(pushRes.data.subscribedDevices, 1);

    console.log('7. Testing Custom API Courier, Manual Courier & §3 Custom Integration Wizard...');
    const manualAdd = await reqJson(baseUrl, '/api/admin/couriers/custom', {
      method: 'POST',
      headers: SA,
      body: { entryType: 'manual', name: 'Sundarban Local', phone: '01700000001', hubAddress: 'Motijheel Hub' },
    });
    assert.equal(manualAdd.status, 200);
    assert.equal(manualAdd.data.manualCourier.name, 'Sundarban Local');

    const apiCourierBad = await reqJson(baseUrl, '/api/admin/couriers/custom', {
      method: 'POST',
      headers: SA,
      body: { name: 'Bad Courier', mode: 'api_key', baseUrl: 'https://courier-bad.example/health', apiKey: 'k1' },
    });
    assert.equal(apiCourierBad.status, 400);

    const apiCourierOk = await reqJson(baseUrl, '/api/admin/couriers/custom', {
      method: 'POST',
      headers: SA,
      body: { name: 'Good Courier', mode: 'api_key', baseUrl: 'https://courier-ok.example/health', apiKey: 'k_ok_1234' },
    });
    assert.equal(apiCourierOk.status, 200);
    assert.equal(apiCourierOk.data.courier.status, 'connected');

    const customWizBad = await reqJson(baseUrl, '/api/admin/integrations/custom', {
      method: 'POST',
      headers: SA,
      body: {
        name: 'Failing Worker',
        kind: 'ai',
        connectionType: 'worker_url_key',
        publicConfig: { workerUrl: 'https://worker-bad.example' },
        secrets: { workerKey: 'wk_bad' },
      },
    });
    assert.equal(customWizBad.status, 400);

    const customWizOk = await reqJson(baseUrl, '/api/admin/integrations/custom', {
      method: 'POST',
      headers: SA,
      body: {
        name: 'Order Sync Worker',
        kind: 'ai',
        connectionType: 'worker_url_key',
        publicConfig: { workerUrl: 'https://worker-ok.example' },
        secrets: { workerKey: 'wk_live_8888' },
      },
    });
    assert.equal(customWizOk.status, 200);
    assert.equal(customWizOk.data.integration.permissionsSectionKey, 'OrderSyncWorker');

    // Dummy API-Key Integration (e.g. Nenoba AI) passing a real test
    const dummyApiKeyWiz = await reqJson(baseUrl, '/api/admin/integrations/custom', {
      method: 'POST',
      headers: SA,
      body: {
        name: 'Nenoba AI',
        kind: 'ai',
        connectionType: 'api_key',
        publicConfig: { endpointUrl: 'https://nenoba-api.example/v1/health' },
        secrets: { apiKey: 'nenoba_live_7711' },
      },
    });
    assert.equal(dummyApiKeyWiz.status, 200);
    assert.equal(dummyApiKeyWiz.data.integration.status, 'connected');
    assert.equal(dummyApiKeyWiz.data.integration.permissionsSectionKey, 'NenobaAI');
    assert.equal(dummyApiKeyWiz.data.integration.secretMeta.apiKey.last4, '7711');
    assert.equal(JSON.stringify(dummyApiKeyWiz.data).includes('nenoba_live_7711'), false);

    // Dummy Webhook Integration passing a real test
    const dummyWebhookWiz = await reqJson(baseUrl, '/api/admin/integrations/custom', {
      method: 'POST',
      headers: SA,
      body: {
        name: 'Order Webhook Sync',
        kind: 'communication',
        connectionType: 'webhook',
        publicConfig: { webhookUrl: 'https://hooks.example.com/kenax-order-webhook' },
        secrets: { webhookSecret: 'whsec_test_3322' },
      },
    });
    assert.equal(dummyWebhookWiz.status, 200);
    assert.equal(dummyWebhookWiz.data.integration.status, 'connected');
    assert.equal(dummyWebhookWiz.data.integration.permissionsSectionKey, 'OrderWebhookSync');
    assert.equal(dummyWebhookWiz.data.integration.secretMeta.webhookSecret.last4, '3322');
    assert.equal(JSON.stringify(dummyWebhookWiz.data).includes('whsec_test_3322'), false);

    // Worker guard validates workerKey & disconnect flag
    const guardFail = await reqJson(baseUrl, '/api/integration/worker-guard/custom_order_sync_worker', {
      headers: { 'x-api-key': 'wrong' },
    });
    assert.equal(guardFail.status, 401);

    const guardPass = await reqJson(baseUrl, '/api/integration/worker-guard/custom_order_sync_worker', {
      headers: { 'x-api-key': 'wk_live_8888' },
    });
    assert.equal(guardPass.status, 200);
    assert.equal(guardPass.data.disconnected, false);

    await reqJson(baseUrl, '/api/admin/integrations/custom_order_sync_worker/disconnect', {
      method: 'POST',
      headers: SA,
    });
    const guardDisc = await reqJson(baseUrl, '/api/integration/worker-guard/custom_order_sync_worker', {
      headers: { 'x-api-key': 'wk_live_8888' },
    });
    assert.equal(guardDisc.status, 200);
    assert.equal(guardDisc.data.disconnected, true);

    console.log('8. Running static architecture, deletion & rules audit...');
    const root = process.cwd();
    const exists = (rel: string) => fs.existsSync(path.join(root, rel));
    const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf-8');

    // Legacy files deleted
    assert.equal(exists('src/components/admin/AdminGoogleSheets.tsx'), false);
    assert.equal(exists('src/lib/googleSheetsService.ts'), false);
    assert.equal(exists('src/components/admin/CourierIntegrationSection.tsx'), false);
    assert.equal(exists('src/components/admin/GmailIntegrationSection.tsx'), false);
    assert.equal(exists('src/components/admin/AiBrainIntegrationSection.tsx'), false);

    // Firestore rules deny client access to integration_secrets & googleSheetsSync
    const rules = read('firestore.rules');
    assert.ok(rules.includes('match /integration_secrets/{docId}'));
    assert.ok(rules.includes('match /googleSheetsSync/{syncId}'));

    // Storefront Turnstile & Footer Mailchimp wiring present
    assert.ok(read('src/components/CheckoutModal.tsx').includes('TurnstileWidget'));
    assert.ok(read('src/components/CustomerAuthModal.tsx').includes('TurnstileWidget'));
    assert.ok(read('src/components/AuthPageView.tsx').includes('TurnstileWidget'));
    assert.ok(read('src/components/ProductLandingPageView.tsx').includes('TurnstileWidget'));
    assert.ok(read('src/components/Footer.tsx').includes('/api/newsletter/subscribe'));

    // Admin Settings & Sidebar clean + Integrations lives solely under SYSTEM (not inside সেটিংস)
    assert.ok(!read('src/components/admin/AdminSidebar.tsx').includes('google-sheets'));
    assert.ok(!read('src/components/admin/AdminMusePermissions.tsx').includes('GoogleSheetsSync'));
    assert.ok(!read('src/components/admin/AdminSettings.tsx').includes('tab-muse-integration'));
    assert.ok(read('src/utils/adminTabCatalog.ts').includes("id: 'integration-settings'"));

    // Server endpoints: /api/sheets/sync removed and 401 Steadfast webhook check
    const serverSrc = read('server.ts');
    assert.ok(!serverSrc.includes('/api/sheets/sync'));
    assert.ok(serverSrc.includes('httpStatus = 401'));

    console.log('ALL INTEGRATION CATALOGUE TESTS PASSED.');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
