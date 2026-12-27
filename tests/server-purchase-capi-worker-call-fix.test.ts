import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearEventLogs,
  getRecentEventLogs,
  registerCatalogProductSkus,
  resetMetaPixelTrackerStateForTests,
  trackOrderConfirmPurchaseCapi,
  trackPixelPurchase,
} from '../src/utils/pixelTracker.ts';
import { connectIntegration, saveMetaCapiToken } from '../src/lib/integrationsApiClient.ts';
import { handleAdminApiRequest } from '../cloudflare-worker/admin-api-routes.js';

function createMemoryKV() {
  const store = new Map<string, string>();
  return {
    async get(key: string, opts?: { type?: string }) {
      if (!store.has(key)) return null;
      const val = store.get(key)!;
      if (opts?.type === 'json') {
        try {
          return JSON.parse(val);
        } catch {
          return null;
        }
      }
      return val;
    },
    async put(key: string, val: string) {
      store.set(key, String(val));
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val.trim().toLowerCase()).digest('hex');
}

function createStorageMock() {
  const map = new Map<string, string>();
  return {
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
    removeItem(k: string) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
  };
}

async function runTests() {
  const kv = createMemoryKV();
  const adminToken = 'kenax-test-admin-api-token-32chars-valid';
  const workerEnv: any = {
    INTEGRATIONS_KV: kv,
    INTEGRATIONS_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
    ADMIN_API_TOKEN: adminToken,
  };

  let failGraphApiNext = false;
  const metaGraphPayloads: any[] = [];
  const workerFetchImpl = async (input: any, init?: any): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input?.url || '';
    if (urlStr.includes('graph.facebook.com/') && urlStr.includes('/events')) {
      if (failGraphApiNext) {
        failGraphApiNext = false;
        return new Response(
          JSON.stringify({ error: { message: 'Invalid OAuth access token (190)', code: 190 } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      const parsedBody = JSON.parse(String(init?.body || '{}'));
      metaGraphPayloads.push({ url: urlStr, headers: init?.headers, body: parsedBody });
      return new Response(
        JSON.stringify({ events_received: 1, messages: [], fbtrace_id: 'trace-kb404418' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('graph.facebook.com/')) {
      return new Response(JSON.stringify({ id: '1860090335274653', name: 'KenaX BD Pixel' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  };

  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as any).window;
  const originalDocument = (globalThis as any).document;
  const originalStorage = (globalThis as any).localStorage;
  const originalSessionStorage = (globalThis as any).sessionStorage;

  const fbqCalls: any[] = [];
  const workerCalls: Array<{ url: string; method: string; body: any }> = [];

  const mockWindow: any = {
    location: {
      hostname: 'ais-dev-test.run.app',
      href: 'https://ais-dev-test.run.app/checkout',
      pathname: '/checkout',
      search: '',
    },
    localStorage: createStorageMock(),
    sessionStorage: createStorageMock(),
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    __kenaxMetaPixelScriptStatus: 'loaded',
    fbq: Object.assign(
      (...args: any[]) => {
        fbqCalls.push(args);
      },
      { callMethod: () => {}, loaded: true, version: '2.0', queue: [] }
    ),
  };

  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = mockWindow.localStorage;
  (globalThis as any).sessionStorage = mockWindow.sessionStorage;
  (globalThis as any).document = {
    title: 'Checkout | KenaX BD',
    referrer: '',
    querySelector: () => ({}),
    getElementsByTagName: () => [{}],
  };

  globalThis.fetch = (async (input: any, init?: any): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input?.url || '';
    if (urlStr.startsWith('https://kenax-bd.sadikrtx3060.workers.dev')) {
      workerCalls.push({
        url: urlStr,
        method: init?.method || 'GET',
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      const headers = new Headers(init?.headers || {});
      if (urlStr.includes('capi-token') && !headers.get('Authorization')) {
        headers.set('Authorization', `Bearer ${adminToken}`);
      }
      const req = new Request(urlStr, {
        method: init?.method || 'GET',
        headers,
        body: init?.body,
      });
      const handled = await handleAdminApiRequest(req, workerEnv, workerFetchImpl as any);
      if (handled) return handled;
    }
    return new Response(JSON.stringify({ ok: false, error: 'not_found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as any;

  try {
    resetMetaPixelTrackerStateForTests();
    clearEventLogs();

    const productRow: any = {
      id: 'prod-kb-404418',
      sku: 'SKU-KB-404418',
      name: 'KenaX Watch Pro',
      price: 1850,
    };
    registerCatalogProductSkus([productRow]);

    // 1. Token save via Integrations Hub connectIntegration('meta_ads', ...) MUST POST to Worker capi-token (never /connect 404)
    const hubConnectRes = await connectIntegration(
      'meta_ads',
      { pixelId: '1860090335274653' },
      { capiToken: 'EAA_TEST_KB404418_TOKEN_VALID' }
    );
    assert.equal(hubConnectRes.ok, true, 'meta_ads connectIntegration must succeed via capi-token');
    assert.equal(
      workerCalls[0]?.url,
      'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token',
      'TEST token save must POST directly to Worker capi-token endpoint'
    );
    assert.equal(
      workerCalls.some((c) => c.url.includes('/meta_ads/connect')),
      false,
      'Must never call non-existent /meta_ads/connect endpoint'
    );

    // Save production token too for prod URL check
    mockWindow.location.hostname = 'kenaxbd.web.app';
    await saveMetaCapiToken('EAA_PROD_KB404418_TOKEN_VALID', '1860090335274653');
    const prodSaveCall = workerCalls[workerCalls.length - 1];
    assert.equal(
      prodSaveCall?.url,
      'https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/meta_ads/capi-token',
      'Production token save must use /production prefix on Worker'
    );
    mockWindow.location.hostname = 'ais-dev-test.run.app';

    // 2. Order Create (KB-404418) even when capiEnabled is false & testEventCode is unset STILL POSTs Purchase to Worker capi-event!
    const settingsStaleToggle: any = {
      advertiserSettings: {
        meta: {
          enabled: true,
          capiEnabled: false,
          pixelId: '1860090335274653',
          testEventCode: 'TEST40418',
          excludeAdminStaffTraffic: true,
          events: { purchase: true },
        },
      },
    };
    const order404418: any = {
      id: 'KB-404418',
      orderStatus: 'Pending',
      customerName: 'Hasan Ali',
      customerMobile: '01755512345',
      customerEmail: 'hasan@example.com',
      district: 'Dhaka',
      totalAmount: 1910,
      deliveryCharge: 60,
      items: [
        {
          productId: productRow.id,
          productName: productRow.name,
          price: 1850,
          quantity: 1,
          total: 1850,
        },
      ],
    };

    workerCalls.length = 0;
    fbqCalls.length = 0;
    await trackPixelPurchase(order404418, settingsStaleToggle);

    const createCapiCall = workerCalls.find((c) => c.url.includes('/api/admin/integrations/meta_ads/capi-event'));
    assert.ok(createCapiCall, 'Order create MUST POST Purchase to Worker capi-event endpoint');
    assert.equal(
      createCapiCall!.url,
      'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-event'
    );
    assert.equal(createCapiCall!.body.event.event_name, 'Purchase');
    assert.equal(createCapiCall!.body.event.event_id, 'KB-404418');
    assert.equal(createCapiCall!.body.event.event_source_url, 'https://ais-dev-test.run.app/checkout');
    assert.equal(createCapiCall!.body.event.custom_data.value, 1910);
    assert.equal(createCapiCall!.body.event.custom_data.currency, 'BDT');
    assert.deepEqual(createCapiCall!.body.event.custom_data.content_ids, ['SKU-KB-404418']);
    assert.equal(createCapiCall!.body.event.user_data.ph[0], sha256('8801755512345'));
    assert.equal(createCapiCall!.body.event.user_data.em[0], sha256('hasan@example.com'));
    assert.equal(createCapiCall!.body.test_event_code, 'TEST40418');

    const fbqPurchase = fbqCalls.find((c) => c[0] === 'track' && c[1] === 'Purchase');
    assert.ok(fbqPurchase, 'Browser fbq Purchase must fire');
    assert.equal(fbqPurchase[3].eventID, 'KB-404418', 'Browser eventID must match Server event_id for deduplication');

    let logs = getRecentEventLogs().filter((l) => l.eventId === 'KB-404418');
    assert.equal(logs.length, 1);
    assert.equal(logs[0].capiStatus, 'sent', 'CAPI ok:true increments server pair status to sent');

    // 3. Order Confirm (KB-404418) in an ADMIN session:
    // Must bypass admin suppression, NOT fire Browser fbq, POST to Worker capi-event, and deduplicate on Worker!
    mockWindow.localStorage.setItem('kenax_active_staff', JSON.stringify({ id: 'staff-1', role: 'super_admin' }));
    workerCalls.length = 0;
    fbqCalls.length = 0;
    const confirmDedupRes = await trackOrderConfirmPurchaseCapi(
      { ...order404418, orderStatus: 'Confirmed' },
      settingsStaleToggle,
      [productRow]
    );
    assert.equal(fbqCalls.length, 0, 'Order Confirm from Admin must NEVER fire Browser fbq');
    assert.equal(confirmDedupRes.success, true);
    assert.equal(confirmDedupRes.deduped, true, 'Confirm after successful Create must dedup cleanly on Worker');
    assert.equal(
      workerCalls.filter((c) => c.url.includes('/capi-event')).length,
      1,
      'Order Confirm must POST to Worker capi-event endpoint'
    );

    // 4. Order Confirm for an order created via mobile/another device where local logs have no browser entry:
    // Verify Worker delivers to Meta (ok:true), creates Server-only log, and surfaces errors when Worker returns ok:false
    clearEventLogs();
    const freshOrder: any = {
      id: 'KB-404419',
      orderStatus: 'Confirmed',
      customerName: 'Nadia Islam',
      customerMobile: '01822223333',
      customerEmail: 'nadia@example.com',
      totalAmount: 2400,
      items: [{ productId: productRow.id, productName: productRow.name, price: 2400, quantity: 1 }],
    };

    failGraphApiNext = true; // Simulate Meta Graph 400 token error
    const failRes = await trackOrderConfirmPurchaseCapi(freshOrder, settingsStaleToggle, [productRow]);
    assert.equal(failRes.success, false, 'Server count MUST NOT increment when Worker returns ok:false');
    logs = getRecentEventLogs().filter((l) => l.eventId === 'KB-404419');
    assert.equal(logs.length, 1, 'Failed CAPI confirm must record log entry so Catalog & Events displays the error');
    assert.equal(logs[0].capiStatus, 'failed');
    assert.equal(logs[0].status, 'failed');
    assert.ok(
      logs[0].errorMessage?.includes('Invalid OAuth access token'),
      'Exact CAPI failure message must be persisted for Catalog & Events'
    );

    // Retry same order once Graph API succeeds: Worker did NOT mark dedup on failed attempt, so retry delivers!
    const retryRes = await trackOrderConfirmPurchaseCapi(freshOrder, settingsStaleToggle, [productRow]);
    assert.equal(retryRes.success, true, 'Retry after failed attempt must deliver ok:true');
    assert.equal(retryRes.deduped, false);
    logs = getRecentEventLogs().filter((l) => l.eventId === 'KB-404419');
    assert.equal(logs.length, 1, 'Updated existing log in-place without inflating count');
    assert.equal(logs[0].capiStatus, 'sent');
    assert.equal(logs[0].status, 'sent');

    // 5. Verify App.tsx, AdminFacebookAds.tsx, and IntegrationSetupModal.tsx wiring
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.ok(
      appSrc.includes('trackOrderConfirmPurchaseCapi(updatedOrder, siteSettings, products)'),
      'App.tsx must trigger trackOrderConfirmPurchaseCapi on Confirmed status update'
    );
    assert.ok(
      appSrc.includes('trackOrderConfirmPurchaseCapi(savedOrder, siteSettings, products)'),
      'App.tsx must trigger trackOrderConfirmPurchaseCapi on manual Confirmed order creation'
    );

    const fbAdsSrc = fs.readFileSync(path.resolve('src/components/admin/AdminFacebookAds.tsx'), 'utf8');
    assert.ok(
      fbAdsSrc.includes('data-testid="catalog-events-capi-error-banner"'),
      'AdminFacebookAds Catalog & Events must render visible CAPI error banner on failures'
    );

    const modalSrc = fs.readFileSync(
      path.resolve('src/components/admin/integrations/IntegrationSetupModal.tsx'),
      'utf8'
    );
    assert.ok(
      modalSrc.includes("if (item.id === 'meta_ads')") && modalSrc.includes('saveMetaCapiToken('),
      'IntegrationSetupModal must save meta_ads token directly to Worker capi-token endpoint'
    );

    console.log('ALL SERVER PURCHASE CAPI WORKER CALL & ERROR SURFACING TESTS PASSED!');
  } finally {
    globalThis.fetch = originalFetch;
    (globalThis as any).window = originalWindow;
    (globalThis as any).localStorage = originalStorage;
    (globalThis as any).sessionStorage = originalSessionStorage;
    (globalThis as any).document = originalDocument;
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
