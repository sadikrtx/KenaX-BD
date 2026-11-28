import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import express from 'express';
import { IntegrationsStore } from '../src/db/integrationsStore.ts';
import { mountIntegrationRoutes } from '../src/server/integrationRoutes.ts';
import {
  STANDARD_INTEGRATION_PERMISSION_KEYS,
  generateCustomWorkerTemplate,
  generateExternalServerPermissionSnippet,
  MUSE_OWNER_ACTION_WORKER_SNIPPET,
  WHATSAPP_ALERT_WORKER_OWNER_ACTION,
} from '../src/lib/integrationCatalogue.ts';

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-system-3tabs-'));
  const store = new IntegrationsStore(tmpDir);

  const outboundCalls: Array<{ url: string; method: string; headers?: any; body?: any }> = [];

  const mockFetch: typeof fetch = (async (input: any, init?: any) => {
    const url = String(input);
    const method = String(init?.method || 'GET');
    outboundCalls.push({ url, method, headers: init?.headers, body: init?.body });

    if (url.includes('dummy-api.nenoba.test/health')) {
      const key = init?.headers?.['X-API-Key'] || init?.headers?.Authorization;
      if (String(key).includes('valid_nenoba_key')) {
        return new Response(JSON.stringify({ ok: true, service: 'Nenoba' }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
    }

    if (url.includes('hooks.nova.test/receive')) {
      return new Response(JSON.stringify({ received: true }), { status: 200 });
    }

    if (url.includes('worker.alpha.workers.dev/health')) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    if (url.includes('failing-service.test/health')) {
      return new Response(JSON.stringify({ error: 'down' }), { status: 503 });
    }

    if (url.includes('api.resend.com/emails')) {
      return new Response(JSON.stringify({ id: 're_test_123' }), { status: 200 });
    }

    if (url.includes('graph.facebook.com/v21.0/') && url.endsWith('/messages')) {
      const authHeader = String(init?.headers?.Authorization || '');
      if (authHeader.includes('EAAG_VALID_WA_TOKEN')) {
        return new Response(
          JSON.stringify({ messaging_product: 'whatsapp', messages: [{ id: 'wamid.test123' }] }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token' } }), {
        status: 401,
      });
    }

    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  }) as typeof fetch;

  const app = express();
  app.use(express.json());

  const passSuperAdmin: express.RequestHandler = (req: any, _res, next) => {
    req.verifiedStaff = { staffId: 'owner-1', name: 'Owner Test', role: 'super_admin' };
    next();
  };

  mountIntegrationRoutes(app, {
    store,
    requireSuperAdminStaff: passSuperAdmin,
    requireAuthenticatedStaff: passSuperAdmin,
    checkIsEnvPreview: () => false,
    fetchImpl: mockFetch,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;

  const reqJson = async (method: string, route: string, body?: any, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  try {
    console.log('=== PART 1: INTEGRATION TAB TESTS ===');

    // 1.1 Muse Disconnect -> Worker Guard refuses (disconnected: true) -> Reconnect restores access
    const discMuse = await reqJson('POST', '/api/admin/integrations/muse/disconnect', {});
    assert.strictEqual(discMuse.status, 200, 'Muse disconnect should succeed');
    assert.strictEqual(store.isDisconnected('muse'), true, 'Muse disconnected flag must be stored server-side');

    const reconMuse = await reqJson('POST', '/api/admin/integrations/muse/reconnect', {});
    assert.strictEqual(reconMuse.status, 200, 'Muse reconnect should succeed');
    assert.strictEqual(store.isDisconnected('muse'), false, 'Muse reconnect must clear disconnected flag');
    console.log('PASS 1.1: Muse disconnect + reconnect server flag verified');

    // 1.2 Add custom integration via API Key type ("Nenoba") -> passes real test, saves masked last4 only
    const nenobaFail = await reqJson('POST', '/api/admin/integrations/custom', {
      name: 'Nenoba',
      kind: 'ai',
      connectionType: 'api_key',
      publicConfig: { endpointUrl: 'https://dummy-api.nenoba.test/health' },
      secrets: { apiKey: 'wrong_key' },
    });
    assert.strictEqual(nenobaFail.status, 400, 'Failed test must NOT save as connected');
    assert.strictEqual(
      store.readRegistry().customConnectors.some((c) => c.id === 'custom_nenoba'),
      false,
      'Failed custom integration must not be saved as connected'
    );
    // Failed test MUST land in Alert Center System Warnings
    const warningsAfterFail = await reqJson('GET', '/api/admin/alert-warnings');
    assert.ok(
      warningsAfterFail.json.warnings.some((w: any) => w.integrationId === 'custom_nenoba'),
      'Failed integration test must write a warning to Alert Center System Warnings'
    );

    const nenobaOk = await reqJson('POST', '/api/admin/integrations/custom', {
      name: 'Nenoba',
      kind: 'ai',
      connectionType: 'api_key',
      publicConfig: { endpointUrl: 'https://dummy-api.nenoba.test/health' },
      secrets: { apiKey: 'valid_nenoba_key_9876' },
    });
    assert.strictEqual(nenobaOk.status, 200, 'Valid API key custom integration must pass real test');
    assert.strictEqual(nenobaOk.json.integration.id, 'custom_nenoba');
    assert.strictEqual(nenobaOk.json.integration.secretMeta.apiKey.last4, '9876', 'Only last4 stored in public meta');
    assert.strictEqual(
      JSON.stringify(nenobaOk.json).includes('valid_nenoba_key_9876'),
      false,
      'Raw API key secret must NEVER be returned in API response'
    );
    assert.strictEqual(
      nenobaOk.json.integration.enforcementState,
      'settings_only',
      'Non-worker integration must be honestly marked settings_only'
    );
    console.log('PASS 1.2: API Key custom integration (Nenoba) real fail + real pass + masked last4 + System Warning verified');

    // 1.3 Add custom integration via Webhook type (Incoming AND Outgoing)
    const incomingSecret = 'whsec_test_incoming_123456';
    const incomingRes = await reqJson('POST', '/api/admin/integrations/custom', {
      name: 'ShopHookIn',
      kind: 'communication',
      connectionType: 'webhook',
      publicConfig: { webhookDirection: 'incoming' },
      secrets: { webhookSecret: incomingSecret },
    });
    assert.strictEqual(incomingRes.status, 200, 'Incoming webhook integration must connect after secret validation');
    assert.strictEqual(incomingRes.json.integration.webhookDirection, 'incoming');
    assert.strictEqual(incomingRes.json.integration.incomingWebhookPath, '/api/webhooks/custom/custom_shophookin');

    // Fire real incoming webhook call -> rejects bad secret, accepts valid secret and increments real callCount
    const badPing = await reqJson(
      'POST',
      '/api/webhooks/custom/custom_shophookin',
      { event: 'order.sync' },
      { 'X-Webhook-Secret': 'wrong' }
    );
    assert.strictEqual(badPing.status, 401, 'Incoming webhook must reject wrong secret');

    const goodPing = await reqJson(
      'POST',
      '/api/webhooks/custom/custom_shophookin',
      { event: 'order.sync' },
      { 'X-Webhook-Secret': incomingSecret }
    );
    assert.strictEqual(goodPing.status, 200, 'Incoming webhook must accept valid secret');
    assert.strictEqual(goodPing.json.callCount, 1, 'Real call count must increment on real webhook event');

    // Outgoing webhook integration ("Nova")
    const outgoingRes = await reqJson('POST', '/api/admin/integrations/custom', {
      name: 'Nova',
      kind: 'ai',
      connectionType: 'webhook',
      publicConfig: { webhookDirection: 'outgoing', webhookUrl: 'https://hooks.nova.test/receive' },
      secrets: { webhookSecret: 'whsec_nova_outbound_1111' },
    });
    assert.strictEqual(outgoingRes.status, 200, 'Outgoing webhook integration (Nova) must pass ping test');
    assert.strictEqual(outgoingRes.json.integration.webhookDirection, 'outgoing');
    console.log('PASS 1.3: Incoming + Outgoing Webhook custom integrations verified');

    // 1.4 Worker URL + API key custom integration ("AlphaWorker") -> enforcementState === 'active'
    const workerRes = await reqJson('POST', '/api/admin/integrations/custom', {
      name: 'AlphaWorker',
      kind: 'ai',
      connectionType: 'worker_url_key',
      publicConfig: { workerUrl: 'https://worker.alpha.workers.dev' },
      secrets: { workerKey: 'alpha_worker_secret_4321' },
    });
    assert.strictEqual(workerRes.status, 200, 'Worker custom integration must pass /health check');
    assert.strictEqual(workerRes.json.integration.enforcementState, 'active', 'Worker template integration must be marked active');
    console.log('PASS 1.4: Worker URL + Key custom integration (active enforcement) verified');

    console.log('=== PART 2: PERMISSIONS TAB TESTS ===');

    // 2.1 Newly connected integration ("Nenoba") automatically gets ALL standard permissions starting OFF (false)
    const nenobaPermsRes = await reqJson('GET', '/api/admin/integrations/custom_nenoba/permissions');
    assert.strictEqual(nenobaPermsRes.status, 200);
    assert.strictEqual(nenobaPermsRes.json.enforcementState, 'settings_only');
    for (const key of STANDARD_INTEGRATION_PERMISSION_KEYS) {
      assert.strictEqual(
        nenobaPermsRes.json.permissions[key],
        false,
        `New integration permission "${key}" MUST start OFF (false)`
      );
    }

    // 2.2 Toggle one permission ON for AlphaWorker and verify /api/integration/worker-guard/:id honours BOTH OFF and ON keys
    const guardBefore = await reqJson(
      'GET',
      '/api/integration/worker-guard/custom_alphaworker',
      undefined,
      { 'X-API-Key': 'alpha_worker_secret_4321' }
    );
    assert.strictEqual(guardBefore.status, 200);
    assert.strictEqual(guardBefore.json.disconnected, false);
    assert.strictEqual(guardBefore.json.permissions.viewOrders, false, 'Guard must return OFF for newly added integration');

    const updatePerm = await reqJson('PUT', '/api/admin/integrations/custom_alphaworker/permissions', {
      permissions: { viewOrders: true },
    });
    assert.strictEqual(updatePerm.status, 200);
    assert.strictEqual(updatePerm.json.permissions.viewOrders, true);
    assert.strictEqual(updatePerm.json.permissions.updateStock, false, 'Untouched keys must remain OFF');

    const guardAfter = await reqJson(
      'GET',
      '/api/integration/worker-guard/custom_alphaworker',
      undefined,
      { 'X-API-Key': 'alpha_worker_secret_4321' }
    );
    assert.strictEqual(guardAfter.json.permissions.viewOrders, true, 'Guard must reflect toggled ON permission');
    assert.strictEqual(guardAfter.json.permissions.updateStock, false, 'Guard must keep OFF key blocked');

    // 2.3 Verify custom Worker template references integrationPermissions/{id} and disconnect check
    const tpl = generateCustomWorkerTemplate({
      name: 'AlphaWorker',
      integrationId: 'custom_alphaworker',
      permissionsSectionKey: 'AlphaWorker',
    });
    assert.ok(tpl.includes('/api/integration/worker-guard/custom_alphaworker'));
    assert.ok(tpl.includes('guard.disconnected === true'));
    assert.ok(tpl.includes('guard.permissions?.[requiredPermission] !== true'));
    const extSnippet = generateExternalServerPermissionSnippet('custom_nenoba', 'Nenoba');
    assert.ok(extSnippet.includes('/api/integration/worker-guard/custom_nenoba'));
    console.log('PASS 2.1–2.3: Per-integration permissions (all OFF default, live guard gating, honest enforcement) verified');

    console.log('=== PART 3: ALERT CENTER MULTI-CHANNEL TESTS ===');

    // 3.1 Channels row returns all 4 channels with honest status (WhatsApp unconnected until configured)
    const chInitial = await reqJson('GET', '/api/admin/alert-channels');
    assert.strictEqual(chInitial.status, 200);
    assert.strictEqual(chInitial.json.channels.length, 4);
    const waInit = chInitial.json.channels.find((c: any) => c.channel === 'WhatsApp');
    assert.strictEqual(waInit.connected, false, 'Unconfigured WhatsApp must honestly show not connected');

    // Enabling unconnected channel MUST be blocked
    const badToggle = await reqJson('POST', '/api/admin/alert-channels/WhatsApp/toggle', { enabled: true });
    assert.strictEqual(badToggle.status, 400, 'Cannot enable unconnected alert channel');

    // Testing unconfigured WhatsApp MUST return real failure (never fake success) + log System Warning
    const waFailTest = await reqJson('POST', '/api/admin/alert-channels/WhatsApp/test', { recipient: '01711000000' });
    assert.strictEqual(waFailTest.status, 400, 'Unconfigured WhatsApp test must fail honestly');
    assert.strictEqual(waFailTest.json.ok, false);
    assert.ok(waFailTest.json.result.ownerAction.includes('WA_PHONE_NUMBER_ID'));

    // 3.2 Configure Email (Resend) + WhatsApp (Meta Cloud API) and verify real tests succeed
    await reqJson('POST', '/api/admin/alert-channels/Email/configure', {
      publicConfig: { recipientEmail: 'owner@kenaxbd.com', fromEmail: 'alerts@kenaxbd.com' },
      secrets: { resendApiKey: 're_test_valid_1234' },
      enabled: true,
    });
    const emailTest = await reqJson('POST', '/api/admin/alert-channels/Email/test', { recipient: 'owner@kenaxbd.com' });
    assert.strictEqual(emailTest.status, 200, 'Configured Email channel test must succeed');
    assert.strictEqual(emailTest.json.ok, true);

    await reqJson('POST', '/api/admin/alert-channels/WhatsApp/configure', {
      publicConfig: {
        phoneNumberId: '109283746501928',
        templateName: 'kenax_alert_notice',
        templateLanguage: 'en_US',
        recipientPhone: '01711223344',
      },
      secrets: { accessToken: 'EAAG_VALID_WA_TOKEN_9999' },
      enabled: true,
    });
    const waOkTest = await reqJson('POST', '/api/admin/alert-channels/WhatsApp/test', { recipient: '01711223344' });
    assert.strictEqual(waOkTest.status, 200, 'Configured WhatsApp channel test must deliver via Meta Cloud API');
    assert.strictEqual(waOkTest.json.ok, true);

    // 3.3 Rule configured with TWO channels (Email + WhatsApp) fires ONCE to BOTH
    const callsBeforeDispatch = outboundCalls.length;
    const dispatchRes = await reqJson('POST', '/api/admin/alert-rules/dispatch', {
      ruleName: 'নতুন অর্ডার অ্যালার্ট',
      eventType: 'New Order',
      channels: ['Email', 'WhatsApp'],
      recipients: { Email: 'owner@kenaxbd.com', WhatsApp: '01711223344' },
    });
    assert.strictEqual(dispatchRes.status, 200, 'Multi-channel rule dispatch must succeed on both Email and WhatsApp');
    assert.strictEqual(dispatchRes.json.deliveries.length, 2);
    assert.strictEqual(dispatchRes.json.deliveries.every((d: any) => d.ok), true);
    const newCalls = outboundCalls.slice(callsBeforeDispatch);
    assert.strictEqual(newCalls.length, 2, 'Two-channel rule must fire exactly once per channel');
    assert.ok(newCalls.some((c) => c.url.includes('api.resend.com/emails')));
    assert.ok(newCalls.some((c) => c.url.includes('graph.facebook.com/v21.0/109283746501928/messages')));
    console.log('PASS 3.1–3.3: Channels row, honest unconfigured failure, real Email + WhatsApp tests, and 2-channel rule dispatch verified');

    console.log('=== PART 4: STATIC INTEGRITY & UI CONTRACT CHECKS ===');

    const sidebarSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/AdminSidebar.tsx'), 'utf8');
    const idxInt = sidebarSrc.indexOf("id: 'integration-settings'");
    const idxPerm = sidebarSrc.indexOf("id: 'muse-permissions'");
    const idxAlert = sidebarSrc.indexOf("id: 'alert-center'");
    const idxMaint = sidebarSrc.indexOf("id: 'system-maintenance'");
    const idxLogs = sidebarSrc.indexOf("id: 'logs'");
    assert.ok(
      idxInt > 0 && idxInt < idxPerm && idxPerm < idxAlert && idxAlert < idxMaint && idxMaint < idxLogs,
      'Sidebar SYSTEM order must be: 1) Integration, 2) Muse Permission, 3) Alert Center, 4) System Maintenance, 5) Activity Logs'
    );

    const intRoutesSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/integrationRoutes.ts'), 'utf8');
    assert.strictEqual(
      intRoutesSrc.includes("doc('musePermissions').set"),
      false,
      'integrationRoutes.ts must NEVER mutate settings/musePermissions for non-Muse integrations'
    );

    const keyModalSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/admin/integrations/IntegrationKeyModals.tsx'),
      'utf8'
    );
    assert.ok(
      keyModalSrc.includes('Disconnect করলে Muse আর দোকানের তথ্য পড়তে পারবে না, WhatsApp alert-এর তথ্যও থামবে'),
      'Muse disconnect modal must state exact Bangla consequence'
    );

    const intUiSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/AdminIntegrationSettings.tsx'), 'utf8');
    assert.ok(intUiSrc.includes("onNavigateToTab('payment-gateways')"), 'Payment cards must link to Payment Gateways tab');
    assert.ok(intUiSrc.includes('#0F766E') && intUiSrc.includes('#FFF9EC'), 'Palette Deep Teal & Warm Ivory present');

    const alertUiSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/AdminAlertCenter.tsx'), 'utf8');
    assert.ok(alertUiSrc.includes('alert-channels-row'), 'Alert Center must render top channels row');
    assert.ok(alertUiSrc.includes('সংযোগবিহীন চ্যানেল'), 'Alert Center must block saving enabled rule with unconnected channel');

    const rulesSrc = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    assert.ok(rulesSrc.includes('match /integrationPermissions/{integrationId}'), 'Firestore rules must secure integrationPermissions');
    assert.ok(rulesSrc.includes("data.channels.hasOnly(['Email', 'WhatsApp', 'Telegram', 'SMS'])"), 'Firestore rules must allow multi-channel alertRules');
    assert.ok(MUSE_OWNER_ACTION_WORKER_SNIPPET.includes('/api/integration/worker-guard/muse'));
    assert.ok(WHATSAPP_ALERT_WORKER_OWNER_ACTION.includes('graph.facebook.com/v21.0'));

    console.log('PASS 4: Sidebar order, untouched settings/musePermissions invariant, UI contracts, and Firestore rules verified');
    console.log('\nALL SYSTEM THREE-TABS REBUILD TESTS PASSED!');
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
