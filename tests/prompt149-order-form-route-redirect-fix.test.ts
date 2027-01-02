import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Polyfill minimal browser globals before importing modules
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => {
    store.set(k, String(v));
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => {
    store.clear();
  },
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};
(globalThis as any).window = {
  localStorage: (globalThis as any).localStorage,
  location: { origin: 'https://test.kenaxbd.com', hostname: 'test.kenaxbd.com', protocol: 'https:' },
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

async function run() {
  console.log('Testing Prompt 149 /order-form route & product slug/id attachment...');

  const { parseStorefrontRoute } = await import('../src/utils/urlRouter');
  const {
    computeOrderFormPricing,
    parseOrderFormParams,
    resolveOrderFormDeliveryCharge,
    resolveOrderFormProduct,
  } = await import('../src/lib/messengerOrderForm');

  // 1. Exact reported URL stays on 'order-form' and NEVER redirects to /product/...
  const exactRoute = parseStorefrontRoute(
    '/order-form',
    '?product=premium-solid-cotton-katua&view=order-form&channel=messenger&src=staff_order_form'
  );
  assert.equal(exactRoute.kind, 'order-form');
  assert.equal(exactRoute.productSlug, 'premium-solid-cotton-katua');
  assert.equal(exactRoute.canonicalRedirectPath, null);

  // Legacy query view=order-form at root redirects to /order-form (never /product/...)
  const rootQueryRoute = parseStorefrontRoute(
    '/',
    '?product=premium-solid-cotton-katua&view=order-form&channel=messenger&src=staff_order_form'
  );
  assert.equal(rootQueryRoute.kind, 'order-form');
  assert.ok(rootQueryRoute.canonicalRedirectPath?.startsWith('/order-form?'));
  assert.ok(!rootQueryRoute.canonicalRedirectPath?.includes('/product/'));

  // /order-form without product param parses cleanly
  const noProductRoute = parseStorefrontRoute('/order-form', '?channel=messenger');
  assert.equal(noProductRoute.kind, 'order-form');
  assert.equal(noProductRoute.productSlug, null);
  assert.equal(noProductRoute.canonicalRedirectPath, null);

  // Normal /product/<slug> still parses as product
  const normalProductRoute = parseStorefrontRoute('/product/premium-solid-cotton-katua', '');
  assert.equal(normalProductRoute.kind, 'product');
  assert.equal(normalProductRoute.productSlug, 'premium-solid-cotton-katua');

  // 2. Query param parsing (id, slug, p, product)
  assert.equal(parseOrderFormParams('?product=premium-solid-cotton-katua').product, 'premium-solid-cotton-katua');
  assert.equal(parseOrderFormParams('?id=prod-katua-1').product, 'prod-katua-1');
  assert.equal(parseOrderFormParams('?slug=premium-solid-cotton-katua').product, 'premium-solid-cotton-katua');
  assert.equal(parseOrderFormParams('?p=KAT-01').product, 'KAT-01');

  // 3. Product resolution accepts BOTH id AND slug (explicit slug OR name-derived slug OR sku)
  const catalog: any[] = [
    {
      id: 'prod-katua-101',
      name: 'Premium Solid Cotton Katua',
      price: 1250,
      discountPrice: 990,
      sku: 'KAT-101',
      status: 'published',
    },
    {
      id: 'prod-panjabi-202',
      name: 'ঈদ স্পেশাল পাঞ্জাবি',
      slug: 'eid-special-panjabi',
      price: 1850,
      sku: 'PNJ-202',
      status: 'active',
    },
    {
      id: 'prod-draft-999',
      name: 'Draft Hidden Katua',
      slug: 'draft-hidden-katua',
      price: 500,
      status: 'draft',
    },
  ];

  assert.equal(resolveOrderFormProduct('premium-solid-cotton-katua', catalog)?.id, 'prod-katua-101');
  assert.equal(resolveOrderFormProduct('prod-katua-101', catalog)?.id, 'prod-katua-101');
  assert.equal(resolveOrderFormProduct('KAT-101', catalog)?.id, 'prod-katua-101');
  assert.equal(resolveOrderFormProduct('eid-special-panjabi', catalog)?.id, 'prod-panjabi-202');
  assert.equal(resolveOrderFormProduct('prod-panjabi-202', catalog)?.id, 'prod-panjabi-202');
  assert.equal(resolveOrderFormProduct('draft-hidden-katua', catalog), null);
  assert.equal(resolveOrderFormProduct('non-existent-item', catalog), null);
  assert.equal(resolveOrderFormProduct('', catalog), null);

  // 4. COD total & store delivery charge resolution (deliveryZones + Fee + Charge)
  const zoneSettings: any = {
    deliveryZones: [
      { id: 'inside_dhaka', name: 'Inside Dhaka', charge: 60 },
      { id: 'outside_dhaka', name: 'Outside Dhaka', charge: 120 },
    ],
  };
  assert.equal(resolveOrderFormDeliveryCharge('inside_dhaka', zoneSettings), 60);
  assert.equal(resolveOrderFormDeliveryCharge('outside_dhaka', zoneSettings), 120);

  const feeSettings: any = {
    insideDhakaDeliveryFee: 65,
    outsideDhakaDeliveryFee: 115,
  };
  assert.equal(resolveOrderFormDeliveryCharge('inside_dhaka', feeSettings), 65);
  assert.equal(resolveOrderFormDeliveryCharge('outside_dhaka', feeSettings), 115);

  const codPricing = computeOrderFormPricing({
    product: catalog[0],
    qty: 2,
    area: 'inside_dhaka',
    siteSettings: zoneSettings,
  });
  assert.equal(codPricing.unitPrice, 990);
  assert.equal(codPricing.subtotal, 1980);
  assert.equal(codPricing.deliveryCharge, 60);
  assert.equal(codPricing.totalAmount, 2040);

  // 5. App.tsx & MessengerOrderFormPage.tsx static invariants
  const appSrc = read('src/App.tsx');
  const urlCheckStart = appSrc.indexOf('const handleUrlProductCheck = () => {');
  const lpCheckIdx = appSrc.indexOf('if (lpSlug) {', urlCheckStart);
  const orderFormShortCircuitIdx = appSrc.indexOf("parsedRoute.kind === 'order-form'", urlCheckStart);
  assert.ok(urlCheckStart > -1 && orderFormShortCircuitIdx > urlCheckStart, 'handleUrlProductCheck must short-circuit order-form');
  assert.ok(orderFormShortCircuitIdx < lpCheckIdx, 'order-form short-circuit must run BEFORE lpSlug and prodId redirect checks');

  const popStateStart = appSrc.indexOf('const onPopState = (event: PopStateEvent) => {');
  const popLpIdx = appSrc.indexOf('if (lpSlug) {', popStateStart);
  const popOrderFormIdx = appSrc.indexOf("parsedPopRoute.kind === 'order-form'", popStateStart);
  assert.ok(popStateStart > -1 && popOrderFormIdx > popStateStart, 'onPopState must short-circuit order-form');
  assert.ok(popOrderFormIdx < popLpIdx, 'onPopState order-form check must run BEFORE lpSlug and prodId checks');
  assert.ok(appSrc.includes('productsLoaded={productsLoaded}'), 'App.tsx must pass productsLoaded to MessengerOrderFormPage');

  const pageSrc = read('src/components/MessengerOrderFormPage.tsx');
  assert.ok(pageSrc.includes('min-h-[100dvh]'), 'MessengerOrderFormPage must use 100dvh full height');
  assert.ok(pageSrc.includes('resolveOrderFormProduct'), 'MessengerOrderFormPage must resolve product via resolveOrderFormProduct');
  assert.ok(pageSrc.includes('onError={() => setImgFailed(true)}'), 'Product image must handle load errors gracefully');
  assert.ok(pageSrc.includes('পণ্য নির্বাচন করুন'), 'No-product URL must provide inline product picker');

  console.log('PASS prompt149-order-form-route-redirect-fix');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
