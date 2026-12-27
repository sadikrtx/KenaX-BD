import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearEventLogs,
  getRecentEventLogs,
  registerCatalogProductSkus,
  resetMetaPixelTrackerStateForTests,
  resolveCatalogContentId,
  trackPixelAddToCart,
  trackPixelInitiateCheckout,
  trackPixelPageView,
  trackPixelPurchase,
  trackPixelViewContent,
} from '../src/utils/pixelTracker.ts';
import {
  buildAnalyticsEventsFromMetaLogs,
  computeTrackingAnalyticsSummary,
  mergeAnalyticsEvents,
  resetTrackingAnalyticsForTests,
} from '../src/utils/trackingAnalytics.ts';
import { handleCatalogFeedRequest } from '../cloudflare-worker/catalog-feed-worker.js';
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

  const metaGraphPayloads: any[] = [];
  const workerFetchImpl = async (input: any, init?: any): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input?.url || '';
    if (urlStr.includes('graph.facebook.com/') && urlStr.includes('/events')) {
      const parsedBody = JSON.parse(String(init?.body || '{}'));
      metaGraphPayloads.push({ url: urlStr, headers: init?.headers, body: parsedBody });
      return new Response(
        JSON.stringify({ events_received: 1, messages: [], fbtrace_id: 'trace-kb404416' }),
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

  // Save Meta CAPI token via Worker Admin API (TEST env)
  const saveTokenReq = new Request(
    'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        token: 'EAA_TEST_WORKER_CAPI_TOKEN_KB404416_VALID',
        pixelId: '1860090335274653',
      }),
    }
  );
  const saveTokenRes = await handleAdminApiRequest(saveTokenReq, workerEnv, workerFetchImpl as any);
  assert.ok(saveTokenRes && saveTokenRes.status === 200, 'Worker must save Meta CAPI token cleanly');

  // Verify Worker catalog XML uses exact product SKU as <g:id>
  const productRow = {
    id: 'prod-internal-9988',
    sku: 'SKU-KB-0099',
    name: 'Premium Polo T-Shirt',
    banglaName: 'প্রিমিয়াম পোলো টি-শার্ট',
    price: 1450,
    images: ['https://cdn.example.com/polo.jpg'],
    status: 'active',
    category: 'Fashion',
    stock: 25,
  };
  const mockFirestoreFetch = async () =>
    new Response(
      JSON.stringify({
        documents: [
          {
            name: `projects/kenaxbd/databases/(default)/documents/products/${productRow.id}`,
            fields: {
              id: { stringValue: productRow.id },
              sku: { stringValue: productRow.sku },
              name: { stringValue: productRow.name },
              price: { integerValue: String(productRow.price) },
              status: { stringValue: 'active' },
              stock: { integerValue: '25' },
              category: { stringValue: 'Fashion' },
              images: { arrayValue: { values: [{ stringValue: 'https://cdn.example.com/polo.jpg' }] } },
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const catalogRes = await handleCatalogFeedRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/catalog.xml'),
    {},
    mockFirestoreFetch as any
  );
  assert.ok(catalogRes && catalogRes.status === 200);
  const catalogXml = await catalogRes.text();
  assert.ok(catalogXml.includes('<g:id>SKU-KB-0099</g:id>'), 'Catalog feed <g:id> must be SKU-KB-0099');

  // Intercept global.fetch: forward Worker API calls to handleAdminApiRequest
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as any).window;
  const originalDocument = (globalThis as any).document;
  const fbqCalls: any[] = [];

  const mockWindow: any = {
    location: {
      hostname: 'ais-dev-test.run.app',
      href: 'https://ais-dev-test.run.app/checkout',
      pathname: '/checkout',
      search: '?test_event_code=TEST40416',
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
  const originalStorage = (globalThis as any).localStorage;
  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = mockWindow.localStorage;
  (globalThis as any).document = {
    title: 'Checkout | KenaX BD',
    referrer: '',
    querySelector: () => ({}),
    getElementsByTagName: () => [{}],
  };

  const workerCapiFetchCalls: Array<{ url: string; body: any }> = [];

  globalThis.fetch = (async (input: any, init?: any): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input?.url || '';
    if (urlStr.includes('graph.facebook.com/')) {
      return workerFetchImpl(input, init);
    }
    if (urlStr.startsWith('https://kenax-bd.sadikrtx3060.workers.dev')) {
      if (urlStr.includes('/api/admin/integrations/meta_ads/capi-event')) {
        workerCapiFetchCalls.push({
          url: urlStr,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
      }
      const req = new Request(urlStr, {
        method: init?.method || 'GET',
        headers: init?.headers || {},
        body: init?.body,
      });
      const handled = await handleAdminApiRequest(req, workerEnv, workerFetchImpl as any);
      if (handled) return handled;
    }
    return new Response(JSON.stringify({ ok: false }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as any;

  try {
    resetMetaPixelTrackerStateForTests();
    resetTrackingAnalyticsForTests();
    clearEventLogs();

    // Register catalog SKUs (simulating App.tsx product load)
    registerCatalogProductSkus([productRow]);
    assert.equal(resolveCatalogContentId({ productId: productRow.id }), 'SKU-KB-0099');

    const settings: any = {
      advertiserSettings: {
        meta: {
          enabled: true,
          capiEnabled: true,
          pixelId: '1860090335274653',
          testEventCode: 'TEST40416',
          excludeAdminStaffTraffic: false,
          events: {
            pageView: true,
            viewContent: true,
            addToCart: true,
            initiateCheckout: true,
            purchase: true,
          },
        },
      },
    };

    // 1. Fire all 5 funnel events including order KB-404416
    await trackPixelPageView('Home', 'https://ais-dev-test.run.app/?test_event_code=TEST40416', settings);
    await trackPixelViewContent(productRow as any, settings);
    await trackPixelAddToCart(productRow as any, 2, 'Black / M', settings);
    await trackPixelInitiateCheckout(
      [
        {
          id: productRow.id,
          productId: productRow.id,
          name: productRow.name,
          price: productRow.price,
          quantity: 2,
        },
      ],
      2900,
      settings
    );
    await trackPixelPurchase(
      {
        id: 'KB-404416',
        customerName: 'Karim Ahmed',
        customerMobile: '01712345678',
        customerEmail: 'karim@example.com',
        district: 'Dhaka',
        totalAmount: 2960,
        deliveryCharge: 60,
        items: [
          {
            productId: productRow.id,
            productName: productRow.name,
            price: productRow.price,
            quantity: 2,
            total: 2900,
          },
        ],
      } as any,
      settings
    );

    // 2. Assert every funnel event POSTed to Worker /api/admin/integrations/meta_ads/capi-event with nested { event, test_event_code } & client-hashed PII
    assert.equal(workerCapiFetchCalls.length, 5, 'Every Meta funnel event must POST to Worker capi-event endpoint');
    for (const c of workerCapiFetchCalls) {
      assert.equal(
        c.url,
        'https://kenax-bd.sadikrtx3060.workers.dev/api/admin/integrations/meta_ads/capi-event',
        'TEST env must target Worker capi-event URL'
      );
      assert.ok(c.body?.event?.event_name && c.body?.event?.event_id, 'Must send nested event object');
      assert.equal(c.body?.event?.custom_data?.currency, 'BDT', 'Must send currency BDT');
      assert.equal(c.body?.test_event_code, 'TEST40416', 'Must include test_event_code');
    }
    const purchaseReqBody = workerCapiFetchCalls[4].body;
    assert.equal(purchaseReqBody.event.event_name, 'Purchase');
    assert.equal(purchaseReqBody.event.event_id, 'KB-404416');
    assert.equal(purchaseReqBody.event.custom_data.value, 2960);
    assert.deepEqual(purchaseReqBody.event.custom_data.content_ids, ['SKU-KB-0099']);
    assert.equal(purchaseReqBody.event.user_data.ph[0], sha256('8801712345678'), 'Client must pre-hash phone before sending to Worker');
    assert.equal(purchaseReqBody.event.user_data.em[0], sha256('karim@example.com'), 'Client must pre-hash email before sending to Worker');
    assert.equal(JSON.stringify(purchaseReqBody).includes('01712345678'), false, 'Raw phone must not leave client');
    assert.equal(JSON.stringify(purchaseReqBody).includes('karim@example.com'), false, 'Raw email must not leave client');

    // Assert all 5 events delivered to Meta Graph API via Worker with exact event_id, BDT, test_event_code, hashed phone/email, and catalog SKU <g:id>
    assert.equal(metaGraphPayloads.length, 5, 'All 5 funnel events must reach Meta Graph API via Worker');
    const names = metaGraphPayloads.map((p) => p.body?.data?.[0]?.event_name);
    assert.deepEqual(names, ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase']);

    const purchaseGraph = metaGraphPayloads[4].body;
    const purchaseEvent = purchaseGraph.data[0];
    assert.equal(purchaseEvent.event_id, 'KB-404416', 'Purchase Server CAPI event_id must match order KB-404416');
    assert.equal(purchaseGraph.test_event_code, 'TEST40416', 'test_event_code must be forwarded to Meta');
    assert.equal(purchaseEvent.custom_data.currency, 'BDT');
    assert.equal(purchaseEvent.custom_data.value, 2960);
    assert.deepEqual(purchaseEvent.custom_data.content_ids, ['SKU-KB-0099']);
    assert.equal(purchaseEvent.user_data.ph[0], sha256('8801712345678'));
    assert.equal(purchaseEvent.user_data.em[0], sha256('karim@example.com'));

    // Browser fbq Purchase also shares exact same eventID and content_ids
    const fbqPurchase = fbqCalls.find((c) => c[0] === 'track' && c[1] === 'Purchase');
    assert.ok(fbqPurchase);
    assert.equal(fbqPurchase[3].eventID, 'KB-404416');
    assert.deepEqual(fbqPurchase[2].content_ids, ['SKU-KB-0099']);
    assert.equal(fbqPurchase[2].currency, 'BDT');

    // 3. Assert client logs reflect capiStatus === 'sent' on ALL 5 events (fixes Server = 0!)
    const recentLogs = getRecentEventLogs().filter((l) => l.platform === 'meta');
    assert.equal(recentLogs.length, 5);
    for (const log of recentLogs) {
      assert.equal(log.capiStatus, 'sent', `Client event log ${log.eventName} must update capiStatus to 'sent'`);
    }
    const kbPurchaseLog = recentLogs.find((l) => l.eventId === 'KB-404416');
    assert.ok(kbPurchaseLog && kbPurchaseLog.capiStatus === 'sent');

    // 4. Assert Worker /api/meta/logs returns all 5 sent CAPI events with KB-404416
    const logsRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/meta/logs'),
      workerEnv,
      workerFetchImpl as any
    );
    assert.ok(logsRes && logsRes.status === 200);
    const logsJson = await logsRes.json();
    assert.equal(logsJson.logs.length, 5);
    assert.equal(logsJson.logs[0].eventId, 'KB-404416');
    assert.equal(logsJson.logs[0].status, 'sent');

    // 5. Assert Overview dashboard aggregates real events (NOT zeros) and matches product by ID or SKU
    const bridged = buildAnalyticsEventsFromMetaLogs(recentLogs, logsJson.logs, 'test');
    const storedAnalyticsRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/api/analytics/events'),
      workerEnv,
      workerFetchImpl as any
    );
    const storedAnalyticsJson = await storedAnalyticsRes!.json();
    const combined = mergeAnalyticsEvents(bridged, storedAnalyticsJson.events || []);

    const overview = computeTrackingAnalyticsSummary(combined, {
      platform: 'meta',
      scope: 'website',
      period: 'today',
      excludeRivalPlatforms: true,
      productsCatalog: [productRow],
    });
    assert.equal(overview.hasData, true);
    assert.equal(overview.funnel[0].count, 1, 'Overview PageView = 1');
    assert.equal(overview.funnel[1].count, 1, 'Overview ViewContent = 1');
    assert.equal(overview.funnel[2].count, 1, 'Overview AddToCart = 1');
    assert.equal(overview.funnel[3].count, 1, 'Overview InitiateCheckout = 1');
    assert.equal(overview.funnel[4].count, 1, 'Overview Purchase = 1 (KB-404416)');
    assert.equal(overview.totalRevenue, 2960, 'Overview revenue = 2960 BDT');
    assert.equal(overview.topOrdered[0]?.name, 'প্রিমিয়াম পোলো টি-শার্ট');

    // Filtering Overview by internal product.id matches events recorded under catalog SKU
    const productFiltered = computeTrackingAnalyticsSummary(combined, {
      platform: 'meta',
      scope: 'product',
      productId: productRow.id,
      period: 'today',
      excludeRivalPlatforms: true,
      productsCatalog: [productRow],
    });
    assert.equal(productFiltered.funnel[1].count, 1);
    assert.equal(productFiltered.funnel[4].count, 1);
    assert.equal(productFiltered.totalRevenue, 2960);

    // 6. Verify retry after missing-token CAPI skip/fail (dedup must NOT block once token is valid) & strict ok:true count check
    const prevProdHost = mockWindow.location.hostname;
    mockWindow.location.hostname = 'kenaxbd.web.app';
    mockWindow.location.href = 'https://kenaxbd.web.app/checkout';
    clearEventLogs();
    const callsBeforeNoToken = workerCapiFetchCalls.length;
    await trackPixelPurchase(
      {
        id: 'KB-NO-TOKEN-01',
        customerName: 'Rahim Mia',
        customerMobile: '01812345678',
        totalAmount: 1450,
        items: [{ productId: productRow.id, productName: productRow.name, price: 1450, quantity: 1 }],
      } as any,
      settings
    );
    const prodCapiReq = workerCapiFetchCalls[callsBeforeNoToken];
    assert.equal(
      prodCapiReq?.url,
      'https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/meta_ads/capi-event',
      'Production hostname must use /production/api/admin/integrations/meta_ads/capi-event'
    );
    const noTokenLog = getRecentEventLogs().find((l) => l.eventId === 'KB-NO-TOKEN-01');
    assert.ok(noTokenLog && noTokenLog.capiStatus !== 'sent', 'Server count/capiStatus MUST NOT become sent when Worker returns ok:false');
    mockWindow.location.hostname = prevProdHost;
    mockWindow.location.href = 'https://ais-dev-test.run.app/?test_event_code=TEST40416';

    const prodEnvRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/meta_ads/capi-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: {
            event_name: 'Purchase',
            event_id: 'KB-RETRY-01',
            custom_data: { value: 500, currency: 'BDT', content_ids: ['SKU-KB-0099'] },
          },
          pixelId: '1860090335274653',
        }),
      }),
      workerEnv,
      workerFetchImpl as any
    );
    const prodEnvJson = await prodEnvRes!.json();
    assert.equal(prodEnvJson.ok, false);
    assert.equal(prodEnvJson.skipped, true);
    assert.equal(prodEnvJson.error, 'capi_token_not_configured');

    const saveProdTokenRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/meta_ads/capi-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ token: 'EAA_PROD_RETRY_VALID_TOKEN_XYZ', pixelId: '1860090335274653' }),
      }),
      workerEnv,
      workerFetchImpl as any
    );
    assert.equal(saveProdTokenRes!.status, 200);

    const retryRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/meta_ads/capi-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: {
            event_name: 'Purchase',
            event_id: 'KB-RETRY-01',
            custom_data: { value: 500, currency: 'BDT', content_ids: ['SKU-KB-0099'] },
          },
          pixelId: '1860090335274653',
        }),
      }),
      workerEnv,
      workerFetchImpl as any
    );
    const retryJson = await retryRes!.json();
    assert.equal(retryRes!.status, 200, 'Retry with same event_id must succeed after token is saved');
    assert.equal(retryJson.ok, true);

    const dupWorkerRes = await handleAdminApiRequest(
      new Request('https://kenax-bd.sadikrtx3060.workers.dev/production/api/admin/integrations/meta_ads/capi-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: {
            event_name: 'Purchase',
            event_id: 'KB-RETRY-01',
            custom_data: { value: 500, currency: 'BDT', content_ids: ['SKU-KB-0099'] },
          },
          pixelId: '1860090335274653',
        }),
      }),
      workerEnv,
      workerFetchImpl as any
    );
    const dupWorkerJson = await dupWorkerRes!.json();
    assert.equal(dupWorkerJson.ok, true);
    assert.equal(dupWorkerJson.deduped, true, 'Repeat POST with same event_id must deduplicate cleanly on Worker');

    // 7. Verify Purchase fires ONLY upon confirmed order placement (never in CheckoutModal open)
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    const orderWriteIdx = appSrc.indexOf("createOrderTransactionallyInDB(preparedOrder, 'KB')");
    const purchaseTrackIdx = appSrc.indexOf('trackPixelPurchase(newOrder, siteSettings)');
    assert.ok(orderWriteIdx > 0 && purchaseTrackIdx > orderWriteIdx, 'Purchase must fire strictly AFTER confirmed Firestore write');

    console.log('ALL SERVER CAPI + OVERVIEW AGGREGATION + CATALOG SKU MATCH TESTS PASSED!');
  } finally {
    globalThis.fetch = originalFetch;
    (globalThis as any).window = originalWindow;
    (globalThis as any).localStorage = originalStorage;
    (globalThis as any).document = originalDocument;
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
