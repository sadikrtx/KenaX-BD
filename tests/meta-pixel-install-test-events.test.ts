import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Mock browser globals BEFORE importing pixelTracker
type FbqCall = [string, string, ...any[]];
const fbqCalls: FbqCall[] = [];
const fetchCalls: Array<{ url: string; body: any }> = [];
const localStore = new Map<string, string>();
const sessionStore = new Map<string, string>();
const windowListeners = new Map<string, Array<(ev: any) => void>>();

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
  addEventListener: (type: string, cb: (ev: any) => void) => {
    const list = windowListeners.get(type) || [];
    list.push(cb);
    windowListeners.set(type, list);
  },
  removeEventListener: (type: string, cb: (ev: any) => void) => {
    const list = windowListeners.get(type) || [];
    windowListeners.set(
      type,
      list.filter((fn) => fn !== cb)
    );
  },
  dispatchEvent: (ev: any) => {
    const list = windowListeners.get(ev?.type) || [];
    list.forEach((fn) => fn(ev));
    return true;
  },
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
    json: async () => ({ ok: true, success: true }),
  };
};

import {
  CANONICAL_META_PIXEL_ID,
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
  getRecentEventLogs,
  subscribeToEventLogs,
  clearEventLogs,
  resetMetaPixelTrackerStateForTests,
} from '../src/utils/pixelTracker.ts';
import { getMetaConfig, getMetaConnectionStatus } from '../src/lib/metaAdsService.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings.ts';
import { getEnvStorageKey } from '../src/lib/appEnv.ts';

function walkFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, acc);
    } else if (/\.(ts|tsx|js|jsx|json|html)$/i.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

async function main() {
  const staleId = ['666689', '477545450'].join('');

  const settingsWithStaleId: any = {
    advertiserSettings: {
      meta: {
        enabled: true,
        pixelId: staleId,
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

  // 1. Zero occurrences of retired Pixel ID anywhere in runtime code, defaults, data, index.html, or server.ts
  const filesToScan = [
    ...walkFiles(path.resolve('src')),
    ...walkFiles(path.resolve('data')),
    path.resolve('index.html'),
    path.resolve('server.ts'),
  ];
  const offendingFiles = filesToScan.filter((filePath) => {
    try {
      return fs.readFileSync(filePath, 'utf8').includes(staleId);
    } catch {
      return false;
    }
  });
  assert.deepEqual(offendingFiles, [], `Retired Pixel ID must not appear anywhere: ${offendingFiles.join(', ')}`);
  assert.equal(CANONICAL_META_PIXEL_ID, '1860090335274653');
  assert.equal(INITIAL_WEBSITE_SETTINGS.advertiserSettings?.meta?.pixelId, '1860090335274653');
  assert.equal(resolveSingleMetaPixelId(staleId), '1860090335274653');
  assert.equal(resolveSingleMetaPixelId('1860090335274653'), '1860090335274653');
  assert.equal(resolveSingleMetaPixelId(''), '');

  // sanitizeSiteSettings immediately normalizes any stale cached/Firestore pixel ID on frame 1
  const sanitized = sanitizeSiteSettings({
    ...INITIAL_WEBSITE_SETTINGS,
    advertiserSettings: {
      meta: {
        enabled: true,
        pixelId: staleId,
        additionalPixelIds: ['999999999999999'],
      },
    },
  } as any);
  assert.equal(sanitized.advertiserSettings?.meta?.pixelId, '1860090335274653');
  assert.deepEqual(sanitized.advertiserSettings?.meta?.additionalPixelIds, []);
  console.log('✓ 1. Zero old Pixel ID occurrences + frame-1 sanitize + defaults all canonical (1860090335274653)');

  // 2. Single Pixel Rule: init called strictly once with 1860090335274653
  resetMetaPixelTrackerStateForTests();
  fbqCalls.length = 0;
  initTrackingPixels(settingsWithStaleId);
  initTrackingPixels({
    advertiserSettings: {
      meta: { enabled: true, pixelId: '1860090335274653', additionalPixelIds: ['222222222222222'] },
    },
  } as any);
  const initCalls = fbqCalls.filter((c) => c[0] === 'init');
  assert.equal(initCalls.length, 1, 'fbq init must be called strictly ONCE');
  assert.equal(initCalls[0][1], '1860090335274653', 'Only canonical Pixel ID may be initialized');
  console.log('✓ 2. Single Pixel Rule (1860090335274653 only, additionalPixelIds ignored)');

  // 3. Child-before-parent init race: trackPixelViewContent when window.fbq is undefined
  clearEventLogs();
  resetMetaPixelTrackerStateForTests();
  delete mockWindow.fbq;
  const raceProduct: any = {
    id: 'prod-race-1',
    name: 'Race Test Saree',
    category: 'Saree',
    price: 1200,
  };
  await trackPixelViewContent(raceProduct, settingsWithStaleId);
  assert.equal(typeof mockWindow.fbq, 'function', 'ensureMetaPixelInitialized must stub window.fbq synchronously');
  assert.equal(mockWindow.__kenaxMetaPixelInitializedId, '1860090335274653');
  assert.ok(Array.isArray(mockWindow.fbq.queue), 'fbq stub queue must exist');
  const queuedArgs = mockWindow.fbq.queue.map((item: any) => Array.from(item));
  assert.equal(queuedArgs[0][0], 'init');
  assert.equal(queuedArgs[0][1], '1860090335274653');
  assert.equal(queuedArgs[1][0], 'track');
  assert.equal(queuedArgs[1][1], 'ViewContent');
  const raceLogs = getRecentEventLogs();
  assert.equal(raceLogs.length, 1, 'Event log must record immediately even before fbevents.js finishes loading');
  assert.equal(raceLogs[0].eventName, 'ViewContent');
  assert.ok(!Number.isNaN(Date.parse(raceLogs[0].timestamp)), 'Logged event must have valid ISO timestamp');
  console.log('✓ 3. Child-before-parent init race fixed (auto-stubs fbq, queues event, logs immediately)');

  // Restore mock fbq spy for remaining tests
  mockWindow.fbq = (...args: any[]) => {
    fbqCalls.push(args as FbqCall);
  };

  // 4. Full TEST guest flow: Home PageView -> Product PageView + ViewContent -> AddToCart -> InitiateCheckout -> Purchase
  clearEventLogs();
  resetMetaPixelTrackerStateForTests();
  fbqCalls.length = 0;
  fetchCalls.length = 0;

  const sampleProduct: any = {
    id: 'prod-abc-123',
    sku: 'SKU-99',
    name: 'Premium Cotton Three Piece',
    category: 'Three Piece',
    price: 1650,
  };
  const checkoutItems = [
    { id: 'prod-abc-123', name: 'Three Piece', price: 1650, quantity: 2 },
    { id: 'prod-xyz-456', name: 'Scarf', price: 450, quantity: 1 },
  ];
  const realOrder: any = {
    id: 'KB-TEST-9001',
    orderStatus: 'Pending',
    totalAmount: 3870,
    items: [
      { productId: 'prod-abc-123', productName: 'Three Piece', quantity: 2, price: 1650 },
      { productId: 'prod-xyz-456', productName: 'Scarf', quantity: 1, price: 450 },
    ],
  };

  await trackPixelPageView('Home', 'https://ais-dev-test.run.app/', settingsWithStaleId);
  await trackPixelPageView('Home', 'https://ais-dev-test.run.app/', settingsWithStaleId); // dup ignored
  await trackPixelPageView('Home', 'https://ais-dev-test.run.app/#top', settingsWithStaleId); // hash ignored
  await trackPixelPageView('Product', 'https://ais-dev-test.run.app/?product=prod-abc-123', settingsWithStaleId);
  await trackPixelViewContent(sampleProduct, settingsWithStaleId);
  await trackPixelViewContent(sampleProduct, settingsWithStaleId); // dup ignored
  await trackPixelAddToCart(sampleProduct, 2, 'Red / L', settingsWithStaleId);
  await trackPixelInitiateCheckout(checkoutItems, 3750, settingsWithStaleId);
  await trackPixelInitiateCheckout(checkoutItems, 3750, settingsWithStaleId); // dup ignored
  await trackPixelPurchase(realOrder, settingsWithStaleId);
  resetMetaPixelTrackerStateForTests(); // simulate refresh of success page
  await trackPixelPurchase(realOrder, settingsWithStaleId); // persistent dedup blocks repeat

  const metaLogs = getRecentEventLogs().filter((l) => l.platform === 'meta');
  const countEvent = (name: string) => metaLogs.filter((l) => l.eventName === name).length;
  assert.equal(countEvent('PageView'), 2, 'PageView log count: 1 home + 1 product');
  assert.equal(countEvent('ViewContent'), 1, 'ViewContent log count: exactly 1');
  assert.equal(countEvent('AddToCart'), 1, 'AddToCart log count: exactly 1');
  assert.equal(countEvent('InitiateCheckout'), 1, 'InitiateCheckout log count: exactly 1');
  assert.equal(countEvent('Purchase'), 1, 'Purchase log count: exactly 1 (even after refresh)');
  metaLogs.forEach((l) => {
    assert.ok(!Number.isNaN(Date.parse(l.timestamp)), `Invalid timestamp on ${l.eventName}`);
  });

  const pvCalls = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'PageView');
  const vcCalls = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'ViewContent');
  const atcCalls = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'AddToCart');
  const icCalls = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'InitiateCheckout');
  const pCalls = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'Purchase');

  assert.equal(pvCalls.length, 2);
  assert.equal(pvCalls[0][3]?.test_event_code, 'TEST12345');
  assert.deepEqual(vcCalls[0][2].content_ids, ['SKU-99']);
  assert.equal(vcCalls[0][2].value, 1650);
  assert.equal(vcCalls[0][2].currency, 'BDT');
  assert.deepEqual(atcCalls[0][2].contents, [{ id: 'SKU-99', quantity: 2, item_price: 1650 }]);
  assert.equal(atcCalls[0][2].value, 3300);
  assert.equal(atcCalls[0][2].currency, 'BDT');
  assert.equal(icCalls[0][2].value, 3750);
  assert.equal(icCalls[0][2].currency, 'BDT');
  assert.equal(pCalls[0][3].eventID, 'KB-TEST-9001');
  assert.equal(pCalls[0][2].value, 3870);
  assert.equal(pCalls[0][2].currency, 'BDT');
  assert.equal(hasMetaPurchaseFired('KB-TEST-9001'), true);
  console.log('✓ 4. Full TEST guest flow (product -> cart -> checkout -> purchase) increments counts once each');

  // 5. Cross-tab localStorage sync delivers new storefront event immediately to Admin subscribers
  let receivedEvents: any[] = [];
  const unsubscribe = subscribeToEventLogs((logs) => {
    receivedEvents = logs;
  });
  const envKey = getEnvStorageKey('kenax_pixel_event_logs', 'test');
  const externalEvent = {
    id: 'ev-cross-tab-1',
    eventName: 'ViewContent',
    platform: 'meta',
    channel: 'Meta Pixel (TEST)',
    timestamp: new Date().toISOString(),
    payload: { content_ids: ['cross-tab-prod'], value: 999, currency: 'BDT' },
    status: 'sent',
    eventId: 'vc-cross-tab-1',
  };
  mockWindow.localStorage.setItem(envKey, JSON.stringify([externalEvent, ...metaLogs]));
  mockWindow.dispatchEvent({ type: 'storage', key: envKey });
  assert.equal(receivedEvents[0]?.id, 'ev-cross-tab-1', 'Cross-tab storage event must push immediately to Admin subscriber');
  unsubscribe();
  console.log('✓ 5. Cross-tab storage sync updates Admin event log subscribers immediately');

  // 6. COD fake & cancelled order guards
  fbqCalls.length = 0;
  await trackPixelPurchase({ id: 'ORD-FAKE-1', isFakeOrder: true, orderStatus: 'Fake Order', totalAmount: 1700, items: [] } as any, settingsWithStaleId);
  await trackPixelPurchase({ id: 'ORD-CAN-1', orderStatus: 'Cancelled', totalAmount: 1700, items: [] } as any, settingsWithStaleId);
  assert.equal(fbqCalls.length, 0, 'Fake and cancelled orders must NOT fire Purchase');
  console.log('✓ 6. Fake & cancelled order guards verified');

  // 7. TEST vs PRODUCTION separation & CAPI untagged guard
  assert.deepEqual(resolveMetaEnvironment('ais-dev-test.run.app'), { env: 'test', isTest: true });
  assert.deepEqual(resolveMetaEnvironment('localhost'), { env: 'test', isTest: true });
  assert.deepEqual(resolveMetaEnvironment('kenaxbd.web.app'), { env: 'production', isTest: false });
  assert.equal(resolveEffectiveMetaTestCode(settingsWithStaleId.advertiserSettings, 'ais-dev-test.run.app'), 'TEST12345');
  assert.equal(resolveEffectiveMetaTestCode(settingsWithStaleId.advertiserSettings, 'kenaxbd.web.app'), undefined);

  const noCodeTestSettings: any = {
    advertiserSettings: { meta: { enabled: true, pixelId: '1860090335274653', testEventCode: '' } },
  };
  fetchCalls.length = 0;
  resetMetaPixelTrackerStateForTests();
  initTrackingPixels(noCodeTestSettings);
  await trackPixelPageView('Home', 'https://ais-dev-test.run.app/test-no-code', noCodeTestSettings);
  assert.equal(
    fetchCalls.filter(
      (c) =>
        c.url.includes('/api/meta/events') ||
        c.url.includes('/api/admin/integrations/meta_ads/capi-event')
    ).length,
    0
  );
  console.log('✓ 7. TEST vs production separation & untagged CAPI guard verified');

  // 8. Search & Contact toggles
  const togglesOffSettings: any = {
    advertiserSettings: {
      meta: {
        enabled: true,
        pixelId: '1860090335274653',
        events: { pageView: true, viewContent: true, addToCart: true, initiateCheckout: true, purchase: true, search: false, contact: false },
      },
    },
  };
  fbqCalls.length = 0;
  await trackPixelSearch('cotton', 5, togglesOffSettings);
  await trackPixelContact('whatsapp', 'Help', togglesOffSettings);
  assert.equal(fbqCalls.length, 0);
  await trackPixelSearch('cotton', 5, settingsWithStaleId);
  await trackPixelSearch('cotton', 5, settingsWithStaleId);
  await trackPixelContact('lead_form', 'Inquiry', settingsWithStaleId);
  assert.equal(fbqCalls.filter((c) => c[1] === 'Search').length, 1);
  assert.equal(fbqCalls.filter((c) => c[1] === 'Contact').length, 1);
  console.log('✓ 8. Search & Contact toggle-gating and dedup verified');

  // 9. Config files, index.html real Meta Pixel base code, boot PageView coordination, honest blocked logging, status API, Admin role/masking
  const previewSettings = JSON.parse(fs.readFileSync(path.resolve('data/preview_server_settings.json'), 'utf8'));
  const prodSettings = JSON.parse(fs.readFileSync(path.resolve('data/server_settings.json'), 'utf8'));
  assert.equal(previewSettings.advertiserSettings.meta.pixelId, '1860090335274653');
  assert.equal(prodSettings.advertiserSettings.meta.pixelId, '1860090335274653');
  assert.equal(previewSettings.advertiserSettings.meta.hasCapiToken, false);
  const regData = JSON.parse(fs.readFileSync(path.resolve('data/integrations_registry.json'), 'utf8'));
  assert.equal(regData.records.meta_ads.publicConfig.pixelId, '1860090335274653');

  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.ok(
    indexHtml.includes('https://connect.facebook.net/en_US/fbevents.js'),
    'index.html MUST load real Meta Pixel fbevents.js base code'
  );
  assert.ok(
    indexHtml.includes("var PIXEL_ID = '1860090335274653';") && indexHtml.includes("window.fbq('init', PIXEL_ID);"),
    'index.html MUST initialize canonical Pixel ID 1860090335274653'
  );
  assert.ok(
    indexHtml.includes('https://www.facebook.com/tr?id=1860090335274653&ev=PageView&noscript=1'),
    'index.html MUST include noscript facebook.com/tr beacon for 1860090335274653'
  );
  assert.equal(indexHtml.includes(staleId), false, 'index.html must never contain retired pixel ID');

  // Verify boot PageView coordination prevents double PageView while mirroring to Admin log once
  clearEventLogs();
  resetMetaPixelTrackerStateForTests();
  fbqCalls.length = 0;
  const injectedScripts: any[] = [];
  (globalThis as any).document.createElement = (tag: string) => {
    const el: any = { tagName: tag };
    if (tag === 'script') injectedScripts.push(el);
    return el;
  };
  (globalThis as any).document.querySelector = () => null;
  mockWindow.__kenaxMetaPixelInitializedId = '1860090335274653';
  mockWindow.__kenaxMetaPixelInitialPageViewUrl = '/boot-test';
  mockWindow.__kenaxMetaPixelInitialPageViewEventId = 'pageview-boot-999';
  mockWindow.__kenaxMetaPixelInitialPageViewTestCode = 'TEST12345';
  mockWindow.__kenaxMetaPixelScriptStatus = 'loaded';
  await trackPixelPageView('Boot Home', 'https://ais-dev-test.run.app/boot-test', settingsWithStaleId);
  assert.equal(
    injectedScripts.some((s) => String(s.src || '').includes('connect.facebook.net/en_US/fbevents.js')),
    true,
    'ensureMetaPixelInitialized must inject fbevents.js if missing from DOM even when fbq already exists'
  );
  assert.equal(
    fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'PageView').length,
    0,
    'Boot PageView already sent by index.html must NOT be fired a second time'
  );
  const bootLogs = getRecentEventLogs();
  assert.equal(bootLogs.length, 1, 'Boot PageView must be mirrored once in Admin Event Log');
  assert.equal(bootLogs[0].eventId, 'pageview-boot-999');
  assert.equal(bootLogs[0].status, 'sent');
  assert.equal(bootLogs[0].payload.source, 'index_html_boot');
  assert.equal(
    mockWindow.localStorage.getItem(getEnvStorageKey('kenax_meta_test_event_code', 'test')),
    null,
    'Stale localStorage test_event_code must stay purged'
  );

  // Verify index.html reads ?test_event_code= from URL into sessionStorage and never hardcodes a code
  assert.equal(indexHtml.includes("if (enabledPref === 'false') return;"), false, 'index.html must not suppress pixel on stale localStorage');
  assert.ok(indexHtml.includes("params.get('test_event_code')"), 'index.html must read ?test_event_code= from URL query');
  assert.ok(indexHtml.includes('sessionStorage.setItem(codeKey, savedTestCode)'), 'index.html must store test_event_code in sessionStorage');
  assert.ok(indexHtml.includes("console.error('[Meta Pixel] Failed to load connect.facebook.net/en_US/fbevents.js"), 'index.html must log script load errors');
  assert.ok(indexHtml.includes("console.error('[Meta Pixel] Bootstrap error:'"), 'index.html must log bootstrap errors');

  // Verify URL ?test_event_code= populates sessionStorage, purges stale localStorage, and passes to every fbq track call
  clearEventLogs();
  resetMetaPixelTrackerStateForTests();
  fbqCalls.length = 0;
  mockWindow.localStorage.setItem(getEnvStorageKey('kenax_meta_test_event_code', 'test'), 'STALE_OLD_CODE');
  mockWindow.sessionStorage.clear();
  mockWindow.location.search = '?test_event_code=FRESH_URL_77';
  await trackPixelViewContent(sampleProduct, undefined);
  await trackPixelAddToCart(sampleProduct, 1, 'Blue', undefined);
  mockWindow.location.search = ''; // simulate SPA navigation dropping query param
  await trackPixelInitiateCheckout(checkoutItems, 3750, undefined);
  assert.equal(
    mockWindow.localStorage.getItem(getEnvStorageKey('kenax_meta_test_event_code', 'test')),
    null,
    'Stale localStorage test_event_code must be purged'
  );
  assert.equal(
    mockWindow.sessionStorage.getItem(getEnvStorageKey('kenax_meta_test_event_code', 'test')),
    'FRESH_URL_77',
    'URL test_event_code must persist in sessionStorage across SPA flow'
  );
  assert.equal(fbqCalls.find((c) => c[1] === 'ViewContent')?.[3]?.test_event_code, 'FRESH_URL_77');
  assert.equal(fbqCalls.find((c) => c[1] === 'AddToCart')?.[3]?.test_event_code, 'FRESH_URL_77');
  assert.equal(fbqCalls.find((c) => c[1] === 'InitiateCheckout')?.[3]?.test_event_code, 'FRESH_URL_77');

  // Verify Admin setting overrides URL/session code on TEST
  assert.equal(
    resolveEffectiveMetaTestCode(settingsWithStaleId.advertiserSettings, 'ais-dev-test.run.app', '?test_event_code=FRESH_URL_77'),
    'TEST12345',
    'Admin setting must override URL/session code on TEST'
  );

  // Verify Production ignores admin setting and sends NO test_event_code unless URL has it
  mockWindow.sessionStorage.clear();
  assert.equal(
    resolveEffectiveMetaTestCode(settingsWithStaleId.advertiserSettings, 'kenaxbd.web.app', ''),
    undefined,
    'Production must send NO test_event_code when URL does not have it'
  );
  assert.equal(
    resolveEffectiveMetaTestCode(settingsWithStaleId.advertiserSettings, 'kenaxbd.web.app', '?test_event_code=PROD_URL_88'),
    'PROD_URL_88',
    'Production must allow URL ?test_event_code= for live verification'
  );
  mockWindow.sessionStorage.clear();

  // Honest mirror check: blocked fbevents.js MUST log status='failed' AND emit console.error
  clearEventLogs();
  resetMetaPixelTrackerStateForTests();
  const capturedErrors: any[] = [];
  const origConsoleError = console.error;
  console.error = (...args: any[]) => {
    capturedErrors.push(args.join(' '));
  };
  try {
    mockWindow.__kenaxMetaPixelScriptStatus = 'blocked';
    await trackPixelAddToCart(sampleProduct, 1, 'Black', settingsWithStaleId);
  } finally {
    console.error = origConsoleError;
  }
  const blockedLogs = getRecentEventLogs();
  assert.equal(blockedLogs[0].status, 'failed', 'Blocked fbevents.js must honestly log status=failed');
  assert.ok(blockedLogs[0].errorMessage?.includes('blocked'));
  assert.ok(
    capturedErrors.some((msg) => msg.includes('[Meta Pixel]') && msg.includes('blocked')),
    'Blocked fbevents.js must log error to console'
  );

  assert.equal(getMetaConfig(true).pixelId, '1860090335274653');
  assert.equal((getMetaConnectionStatus(true) as any).accessToken, undefined);
  const adminSrc = fs.readFileSync(path.resolve('src/components/admin/AdminFacebookAds.tsx'), 'utf8');
  assert.ok(adminSrc.includes('canManageMeta'));
  assert.ok(adminSrc.includes('maskPixelId'));
  assert.ok(adminSrc.includes('visibilitychange'));
  assert.ok(adminSrc.includes('__kenaxMetaPixelScriptStatus'));
  console.log('✓ 9. Real fbevents.js base code, URL test_event_code sessionStorage, TEST override, production guard, and error logging verified');

  console.log('\nALL 9 REAL META PIXEL (FBQ) CHECKS PASSED!');
}

main().catch((err) => {
  console.error('META PIXEL TEST FAILED:', err);
  process.exit(1);
});
