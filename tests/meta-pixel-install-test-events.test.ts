import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Mock browser globals BEFORE importing pixelTracker
type FbqCall = [string, string, ...any[]];
const fbqCalls: FbqCall[] = [];
const fetchCalls: Array<{ url: string; body: any }> = [];
const localStore = new Map<string, string>();
const sessionStore = new Map<string, string>();

const makeStorage = (map: Map<string, string>) => ({
  getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
  setItem: (k: string, v: string) => {
    map.set(k, String(v));
  },
  removeItem: (k: string) => {
    map.delete(k);
  },
  clear: () => {
    map.clear();
  },
  key: (i: number) => Array.from(map.keys())[i] ?? null,
  get length() {
    return map.size;
  },
});

const mockWindow: any = {
  location: {
    hostname: 'ais-dev-test.run.app',
    href: 'https://ais-dev-test.run.app/',
    origin: 'https://ais-dev-test.run.app',
    pathname: '/',
    search: '',
  },
  localStorage: makeStorage(localStore),
  sessionStorage: makeStorage(sessionStore),
  fbq: (...args: any[]) => {
    fbqCalls.push(args as FbqCall);
  },
};

(globalThis as any).window = mockWindow;
(globalThis as any).localStorage = mockWindow.localStorage;
(globalThis as any).sessionStorage = mockWindow.sessionStorage;
(globalThis as any).document = {
  title: 'KenaX BD Test',
  cookie: '',
  createElement: () => ({}),
  getElementsByTagName: () => [{ parentNode: { insertBefore: () => {} } }],
  getElementById: () => null,
  head: { appendChild: () => {} },
};
(globalThis as any).fetch = async (url: string, opts?: any) => {
  fetchCalls.push({ url: String(url), body: opts?.body ? JSON.parse(opts.body) : undefined });
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: async () => ({ success: true }),
  };
};

import {
  CANONICAL_META_PIXEL_ID,
  DEPRECATED_META_PIXEL_IDS,
  resolveSingleMetaPixelId,
  resolveMetaEnvironment,
  resolveEffectiveMetaTestCode,
  initTrackingPixels,
  trackPixelPageView,
  trackPixelViewContent,
  trackPixelAddToCart,
  trackPixelInitiateCheckout,
  trackPixelPurchase,
  trackPixelSearch,
  trackPixelContact,
  hasMetaPurchaseFired,
  resetMetaPixelTrackerStateForTests,
} from '../src/utils/pixelTracker.ts';
import { getMetaConfig, getMetaConnectionStatus } from '../src/lib/metaAdsService.ts';

async function main() {
  const settingsWithOldId: any = {
    advertiserSettings: {
      meta: {
        enabled: true,
        pixelId: '666689477545450',
        additionalPixelIds: ['999999999999999', '111111111111111'],
        testEventCode: 'TEST12345',
        events: {
          pageView: true,
          viewContent: true,
          addToCart: true,
          initiateCheckout: true,
          purchase: true,
          search: true,
          contact: true,
        },
      },
    },
  };

  // 1. Single Pixel Rule: old ID migrates to canonical 1860090335274653, additionalPixelIds ignored
  assert.equal(CANONICAL_META_PIXEL_ID, '1860090335274653');
  assert.ok(DEPRECATED_META_PIXEL_IDS.has('666689477545450'));
  assert.equal(resolveSingleMetaPixelId('666689477545450'), '1860090335274653');
  assert.equal(resolveSingleMetaPixelId('1860090335274653'), '1860090335274653');
  assert.equal(resolveSingleMetaPixelId(''), '');

  resetMetaPixelTrackerStateForTests();
  fbqCalls.length = 0;
  initTrackingPixels(settingsWithOldId);
  initTrackingPixels({
    advertiserSettings: {
      meta: { enabled: true, pixelId: '1860090335274653', additionalPixelIds: ['222222222222222'] },
    },
  } as any);

  const initCalls = fbqCalls.filter((c) => c[0] === 'init');
  assert.equal(initCalls.length, 1, 'fbq init must be called strictly ONCE');
  assert.equal(initCalls[0][1], '1860090335274653', 'Only canonical Pixel ID may be initialized');
  console.log('✓ 1. Single Pixel Rule (1860090335274653 only, old ID migrated, additionalPixelIds ignored)');

  // 2. TEST vs PRODUCTION hostname separation
  assert.deepEqual(resolveMetaEnvironment('ais-dev-test.run.app'), { env: 'test', isTest: true });
  assert.deepEqual(resolveMetaEnvironment('localhost'), { env: 'test', isTest: true });
  assert.deepEqual(resolveMetaEnvironment('kenaxbd.web.app'), { env: 'production', isTest: false });
  assert.equal(resolveEffectiveMetaTestCode(settingsWithOldId.advertiserSettings, 'ais-dev-test.run.app'), 'TEST12345');
  assert.equal(resolveEffectiveMetaTestCode(settingsWithOldId.advertiserSettings, 'kenaxbd.web.app'), undefined);
  console.log('✓ 2. TEST vs Production hostname & test_event_code separation verified');

  // 3. PageView deduplication (once per URL, no double on re-render)
  fbqCalls.length = 0;
  fetchCalls.length = 0;
  await trackPixelPageView('Home', 'https://ais-dev-test.run.app/', settingsWithOldId);
  await trackPixelPageView('Home', 'https://ais-dev-test.run.app/', settingsWithOldId);
  await trackPixelPageView('Home', 'https://ais-dev-test.run.app/#top', settingsWithOldId);
  let pvCalls = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'PageView');
  assert.equal(pvCalls.length, 1, 'PageView must fire once per URL');
  assert.equal(pvCalls[0][3]?.test_event_code, 'TEST12345', 'TEST host attaches test_event_code');
  assert.ok(pvCalls[0][3]?.eventID, 'PageView has eventID');

  // Navigate to new page -> fires once more
  await trackPixelPageView('Product', 'https://ais-dev-test.run.app/?product=p1', settingsWithOldId);
  pvCalls = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'PageView');
  assert.equal(pvCalls.length, 2, 'PageView fires again when URL actually changes');
  console.log('✓ 3. PageView deduplicated once per page view');

  // 4. ViewContent exact payload + dedup
  const sampleProduct: any = {
    id: 'prod-abc-123',
    sku: 'SKU-99',
    name: 'Premium Cotton Three Piece',
    category: 'Three Piece',
    price: 1650,
  };
  fbqCalls.length = 0;
  await trackPixelViewContent(sampleProduct, settingsWithOldId);
  await trackPixelViewContent(sampleProduct, settingsWithOldId);
  const vcCalls = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'ViewContent');
  assert.equal(vcCalls.length, 1, 'ViewContent must deduplicate consecutive calls for same product');
  assert.deepEqual(vcCalls[0][2].content_ids, ['prod-abc-123']);
  assert.equal(vcCalls[0][2].content_type, 'product');
  assert.equal(vcCalls[0][2].value, 1650);
  assert.equal(vcCalls[0][2].currency, 'BDT');
  console.log('✓ 4. ViewContent exact schema + dedup verified');

  // 5. AddToCart with contents + value BDT
  fbqCalls.length = 0;
  await trackPixelAddToCart(sampleProduct, 2, 'Red / L', settingsWithOldId);
  const atcCalls = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'AddToCart');
  assert.equal(atcCalls.length, 1);
  assert.deepEqual(atcCalls[0][2].contents, [{ id: 'prod-abc-123', quantity: 2, item_price: 1650 }]);
  assert.deepEqual(atcCalls[0][2].content_ids, ['prod-abc-123']);
  assert.equal(atcCalls[0][2].value, 3300);
  assert.equal(atcCalls[0][2].currency, 'BDT');
  console.log('✓ 5. AddToCart contents + value BDT verified');

  // 6. InitiateCheckout with contents + value BDT + StrictMode dedup
  fbqCalls.length = 0;
  const checkoutItems = [
    { id: 'prod-abc-123', name: 'Three Piece', price: 1650, quantity: 2 },
    { id: 'prod-xyz-456', name: 'Scarf', price: 450, quantity: 1 },
  ];
  await trackPixelInitiateCheckout(checkoutItems, 3750, settingsWithOldId);
  await trackPixelInitiateCheckout(checkoutItems, 3750, settingsWithOldId);
  const icCalls = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'InitiateCheckout');
  assert.equal(icCalls.length, 1, 'InitiateCheckout must dedup duplicate calls');
  assert.deepEqual(icCalls[0][2].contents, [
    { id: 'prod-abc-123', quantity: 2, item_price: 1650 },
    { id: 'prod-xyz-456', quantity: 1, item_price: 450 },
  ]);
  assert.equal(icCalls[0][2].value, 3750);
  assert.equal(icCalls[0][2].currency, 'BDT');
  console.log('✓ 6. InitiateCheckout contents + value BDT + dedup verified');

  // 7. Purchase: exact event_id = order id, fake order protection, never twice across refresh
  fbqCalls.length = 0;
  const fakeOrder: any = {
    id: 'ORD-FAKE-1',
    isFakeOrder: true,
    orderStatus: 'Fake Order',
    totalAmount: 1700,
    items: [{ productId: 'prod-abc-123', quantity: 1, price: 1650 }],
  };
  await trackPixelPurchase(fakeOrder, settingsWithOldId);
  assert.equal(fbqCalls.length, 0, 'Fake order must NOT fire Purchase');

  const cancelledOrder: any = {
    id: 'ORD-CAN-1',
    orderStatus: 'Cancelled',
    totalAmount: 1700,
    items: [{ productId: 'prod-abc-123', quantity: 1, price: 1650 }],
  };
  await trackPixelPurchase(cancelledOrder, settingsWithOldId);
  assert.equal(fbqCalls.length, 0, 'Cancelled order must NOT fire Purchase');

  const realOrder: any = {
    id: 'KB-TEST-9001',
    orderStatus: 'Pending',
    totalAmount: 3870,
    items: [
      { productId: 'prod-abc-123', productName: 'Three Piece', quantity: 2, price: 1650 },
      { productId: 'prod-xyz-456', productName: 'Scarf', quantity: 1, price: 450 },
    ],
  };
  await trackPixelPurchase(realOrder, settingsWithOldId);
  // Simulate refresh of order success page (reset in-memory only, keeping localStorage)
  resetMetaPixelTrackerStateForTests();
  await trackPixelPurchase(realOrder, settingsWithOldId);

  const pCalls = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'Purchase');
  assert.equal(pCalls.length, 1, 'Purchase must fire strictly ONCE even after simulated page refresh');
  assert.equal(pCalls[0][2].value, 3870);
  assert.equal(pCalls[0][2].currency, 'BDT');
  assert.deepEqual(pCalls[0][2].content_ids, ['prod-abc-123', 'prod-xyz-456']);
  assert.equal(pCalls[0][3].eventID, 'KB-TEST-9001', 'Purchase eventID must equal exact order id');
  assert.equal(hasMetaPurchaseFired('KB-TEST-9001'), true);
  console.log('✓ 7. Purchase exact eventID=order.id, COD fake-order guard, refresh dedup verified');

  // 8. Search & Contact toggles
  const togglesOffSettings: any = {
    advertiserSettings: {
      meta: {
        enabled: true,
        pixelId: '1860090335274653',
        events: {
          pageView: true,
          viewContent: true,
          addToCart: true,
          initiateCheckout: true,
          purchase: true,
          search: false,
          contact: false,
        },
      },
    },
  };
  fbqCalls.length = 0;
  await trackPixelSearch('cotton', 5, togglesOffSettings);
  await trackPixelContact('whatsapp', 'Help', togglesOffSettings);
  assert.equal(fbqCalls.length, 0, 'Search and Contact must honor disabled toggles');

  await trackPixelSearch('cotton', 5, settingsWithOldId);
  await trackPixelSearch('cotton', 5, settingsWithOldId);
  await trackPixelContact('lead_form', 'Inquiry', settingsWithOldId);
  assert.equal(fbqCalls.filter((c) => c[1] === 'Search').length, 1);
  assert.equal(fbqCalls.filter((c) => c[1] === 'Contact').length, 1);
  console.log('✓ 8. Search & Contact toggle-gating and dedup verified');

  // 9. Server CAPI skipped on TEST when no test_event_code is configured
  const noCodeTestSettings: any = {
    advertiserSettings: {
      meta: { enabled: true, pixelId: '1860090335274653', testEventCode: '' },
    },
  };
  fetchCalls.length = 0;
  resetMetaPixelTrackerStateForTests();
  initTrackingPixels(noCodeTestSettings);
  await trackPixelPageView('Home', 'https://ais-dev-test.run.app/test-no-code', noCodeTestSettings);
  assert.equal(
    fetchCalls.filter((c) => c.url.includes('/api/meta/events')).length,
    0,
    'Untagged TEST traffic must NOT call server CAPI'
  );
  console.log('✓ 9. TEST env CAPI skip protection verified (no production dataset pollution)');

  // 10. Static file checks: TEST configs updated, index.html has no hardcoded pixel, no token exposure
  const previewSettings = JSON.parse(fs.readFileSync(path.resolve('data/preview_server_settings.json'), 'utf8'));
  assert.equal(previewSettings.advertiserSettings.meta.pixelId, '1860090335274653');
  assert.equal(previewSettings.advertiserSettings.meta.hasCapiToken, false);
  const regData = JSON.parse(fs.readFileSync(path.resolve('data/integrations_registry.json'), 'utf8'));
  assert.equal(regData.records.meta_ads.publicConfig.pixelId, '1860090335274653');
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.equal(indexHtml.includes('666689477545450'), false);
  assert.equal(indexHtml.includes('fbevents.js'), false, 'index.html must not hardcode a second pixel');

  const metaCfgPreview = getMetaConfig(true);
  assert.equal(metaCfgPreview.pixelId, '1860090335274653');
  const metaStatusPreview = getMetaConnectionStatus(true);
  assert.equal((metaStatusPreview as any).accessToken, undefined, 'Status endpoint must never leak token');

  const adminSrc = fs.readFileSync(path.resolve('src/components/admin/AdminFacebookAds.tsx'), 'utf8');
  assert.ok(adminSrc.includes('canManageMeta'), 'AdminFacebookAds must gate Pixel ID & token edits by role');
  assert.ok(adminSrc.includes('maskPixelId'), 'AdminFacebookAds must mask saved Pixel ID');
  assert.ok(adminSrc.includes("t('বাতিল', 'Cancel')"), 'AdminFacebookAds must offer Cancel preserving saved values');
  console.log('✓ 10. Config hygiene, index.html single-pixel, and Admin masking/role-gating verified');

  console.log('\nALL 10 META PIXEL CHECKS PASSED!');
}

main().catch((err) => {
  console.error('META PIXEL TEST FAILED:', err);
  process.exit(1);
});
