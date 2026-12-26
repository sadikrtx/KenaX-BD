import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Mock browser globals BEFORE importing pixelTracker
const localStore = new Map<string, string>();
const sessionStore = new Map<string, string>();
const makeStorage = (map: Map<string, string>) => ({
  getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
  setItem: (k: string, v: string) => map.set(k, String(v)),
  removeItem: (k: string) => map.delete(k),
  clear: () => map.clear(),
  key: (i: number) => Array.from(map.keys())[i] ?? null,
  get length() {
    return map.size;
  },
});

const mockWindow: any = {
  location: {
    hostname: 'kenaxbd.web.app',
    href: 'https://kenaxbd.web.app/',
    origin: 'https://kenaxbd.web.app',
    pathname: '/',
    search: '',
  },
  localStorage: makeStorage(localStore),
  sessionStorage: makeStorage(sessionStore),
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
  fbq: () => {},
};
(globalThis as any).window = mockWindow;
(globalThis as any).localStorage = mockWindow.localStorage;
(globalThis as any).sessionStorage = mockWindow.sessionStorage;

import {
  buildMetaCatalogXmlFromProducts,
  collectPublicHttpFallbackImages,
  decodeProductImageDataUri,
  filterEligibleCatalogProducts,
  getValidCatalogImageUrls,
  parseCatalogFeedXmlForVerify,
  resolvePublicCatalogImageUrl,
} from '../src/lib/metaCatalogService.ts';
import {
  getMetaConnectionStatus,
  sendServerPurchaseEvent,
} from '../src/lib/metaAdsService.ts';
import {
  isAdminOrStaffBrowsingSession,
  shouldSuppressAdminStaffMetaTraffic,
} from '../src/utils/pixelTracker.ts';

async function main() {
  const baseUrl = 'https://ais-dev-test.run.app';
  const sampleJpegDataUri =
    'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
  const svgPlaceholder =
    'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"><text>No Image</text></svg>';

  // 1. Catalog image URL resolver rewrites base64 raster photos, skips SVG placeholders, preserves http(s)
  assert.equal(
    resolvePublicCatalogImageUrl('https://cdn.example.com/a.jpg', 'p1', 0, baseUrl),
    'https://cdn.example.com/a.jpg'
  );
  assert.equal(
    resolvePublicCatalogImageUrl('/uploads/a.png', 'p1', 0, baseUrl),
    `${baseUrl}/uploads/a.png`
  );
  assert.equal(
    resolvePublicCatalogImageUrl(sampleJpegDataUri, 'prod-b64', 0, baseUrl),
    `${baseUrl}/api/meta/product-image/prod-b64/0`
  );
  assert.equal(resolvePublicCatalogImageUrl(svgPlaceholder, 'prod-svg', 0, baseUrl), '');
  const decoded = decodeProductImageDataUri(sampleJpegDataUri);
  assert.ok(decoded && decoded.contentType === 'image/jpeg' && decoded.buffer.length > 0);
  assert.equal(decodeProductImageDataUri(svgPlaceholder), null);
  console.log('✓ 1. Catalog image URL resolver & base64 decoder verified');

  // 2. Catalog XML excludes draft/unpublished/deleted/hidden/SVG-only products & emits strictly ONE <g:price>
  const fixtureProducts: any[] = [
    {
      id: 'ok-discount',
      name: 'Cotton Panjabi',
      price: 1200,
      originalPrice: 1500,
      stock: 5,
      stockStatus: 'in_stock',
      images: ['https://cdn.example.com/panjabi.jpg'],
    },
    {
      id: 'ok-b64',
      name: 'Dining Cover Set',
      price: 850,
      stock: 0,
      stockStatus: 'out_of_stock',
      images: [sampleJpegDataUri, svgPlaceholder],
    },
    {
      id: 'bad-svg-only',
      name: 'No Real Photo',
      price: 900,
      stock: 3,
      images: [svgPlaceholder],
    },
    {
      id: 'bad-draft',
      name: 'Draft Item',
      price: 500,
      status: 'draft',
      stock: 3,
      images: ['https://cdn.example.com/draft.jpg'],
    },
    {
      id: 'bad-unpublished',
      name: 'Unpublished Item',
      price: 500,
      isPublished: false,
      stock: 3,
      images: ['https://cdn.example.com/unpub.jpg'],
    },
    {
      id: 'bad-hidden',
      name: 'Hidden Item',
      price: 500,
      isHidden: true,
      stock: 3,
      images: ['https://cdn.example.com/hidden.jpg'],
    },
  ];

  const eligible = filterEligibleCatalogProducts(fixtureProducts, baseUrl);
  assert.deepEqual(
    eligible.map((p) => p.id),
    ['ok-discount', 'ok-b64'],
    'Only published visible products with valid non-SVG images may enter catalog'
  );

  const xml = buildMetaCatalogXmlFromProducts(fixtureProducts, baseUrl);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.equal(xml.includes('data:image/'), false, 'XML feed must NEVER embed data:image/ URIs');
  assert.ok(xml.includes(`${baseUrl}/api/meta/product-image/ok-b64/0`));

  const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  assert.equal(items.length, 2);
  for (const item of items) {
    const priceMatches = item.match(/<g:price>/g) || [];
    assert.equal(priceMatches.length, 1, 'Each <item> must contain strictly ONE <g:price> tag');
  }
  assert.ok(items[0].includes('<g:price>1500.00 BDT</g:price>'));
  assert.ok(items[0].includes('<g:sale_price>1200.00 BDT</g:sale_price>'));
  assert.ok(items[0].includes('<g:availability>in stock</g:availability>'));
  assert.ok(items[1].includes('<g:availability>out of stock</g:availability>'));
  console.log('✓ 2. Catalog XML single <g:price>, auto-filtering, and zero data:image URIs verified');

  // 3. Purchase CAPI guards: skip fake/spam/cancelled/failed + idempotent dedup
  const fakeRes = await sendServerPurchaseEvent(
    { id: 'ORD-FAKE-9', orderStatus: 'Fake Order', isFakeOrder: true, totalAmount: 999, items: [] } as any,
    '1.2.3.4',
    'UA',
    true
  );
  assert.equal(fakeRes.success, false);
  const spamRes = await sendServerPurchaseEvent(
    { id: 'ORD-SPAM-9', orderStatus: 'Spam', totalAmount: 999, items: [] } as any,
    '1.2.3.4',
    'UA',
    true
  );
  assert.equal(spamRes.success, false);
  const dupRes = await sendServerPurchaseEvent(
    {
      id: 'ORD-ALREADY-1',
      orderStatus: 'Confirmed',
      metaPurchaseSent: true,
      metaPurchaseStatus: 'sent',
      metaPurchaseEventId: 'ORD-ALREADY-1',
      totalAmount: 1500,
      items: [],
    } as any,
    '1.2.3.4',
    'UA',
    true
  );
  assert.equal(dupRes.success, true);
  assert.equal(dupRes.eventId, 'ORD-ALREADY-1');
  assert.ok(dupRes.message.includes('already sent'));
  console.log('✓ 3. Purchase CAPI guards (fake/spam skip + idempotent dedup) verified');

  // 4. Honest Meta status (no false "Connected" when CAPI token is missing)
  const metaStatus = getMetaConnectionStatus(true);
  assert.equal((metaStatus as any).accessToken, undefined, 'Never expose accessToken');
  if (!metaStatus.hasToken) {
    assert.equal(metaStatus.status, 'not_configured');
    assert.equal(metaStatus.capiStatus, 'not_configured');
  }
  const reg = JSON.parse(fs.readFileSync(path.resolve('data/integrations_registry.json'), 'utf8'));
  assert.notEqual(
    reg.records.meta_ads.status,
    'connected',
    'integrations_registry.json must not claim connected without CAPI token'
  );
  assert.equal(reg.records.meta_ads.lastTestOk, null);
  const adminIntSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminIntegrationSettings.tsx'),
    'utf8'
  );
  assert.ok(adminIntSrc.includes("const desiredStatus = hasCapi ? 'connected' : 'partial';"));
  const resolverSrc = fs.readFileSync(
    path.resolve('src/lib/notificationChannelsResolver.ts'),
    'utf8'
  );
  assert.ok(resolverSrc.includes("status = hasCapi ? 'connected' : 'partial';"));
  console.log('✓ 4. Honest Meta CAPI status across server, registry, and admin UI verified');

  // 5. excludeAdminStaffTraffic defaults ON, strictly suppresses BOTH prod and TEST admin browsing (toggle controls)
  mockWindow.localStorage.setItem('kenax_active_staff', JSON.stringify({ id: 'staff-1', role: 'admin' }));
  assert.equal(isAdminOrStaffBrowsingSession(), true);
  mockWindow.location.hostname = 'kenaxbd.web.app';
  mockWindow.location.search = '';
  assert.equal(
    shouldSuppressAdminStaffMetaTraffic({ meta: { enabled: true, pixelId: '1860090335274653' } } as any),
    true,
    'Default ON must suppress admin/staff browsing on production'
  );
  assert.equal(
    shouldSuppressAdminStaffMetaTraffic({
      meta: { enabled: true, pixelId: '1860090335274653', excludeAdminStaffTraffic: false },
    } as any),
    false,
    'Turning toggle OFF disables admin/staff suppression'
  );
  mockWindow.location.hostname = 'ais-dev-test.run.app';
  mockWindow.location.search = '';
  assert.equal(
    shouldSuppressAdminStaffMetaTraffic({ meta: { enabled: true, pixelId: '1860090335274653' } } as any),
    true,
    'On TEST without test_event_code, admin/staff browsing stays suppressed by default'
  );
  mockWindow.location.search = '?test_event_code=LIVE_TEST_99';
  assert.equal(
    shouldSuppressAdminStaffMetaTraffic({ meta: { enabled: true, pixelId: '1860090335274653' } } as any),
    true,
    'On TEST even with test_event_code, toggle ON must strictly suppress admin/staff browsing'
  );
  assert.equal(
    shouldSuppressAdminStaffMetaTraffic({
      meta: { enabled: true, pixelId: '1860090335274653', excludeAdminStaffTraffic: false },
    } as any),
    false,
    'On TEST with toggle OFF, admin/staff test events are allowed'
  );
  mockWindow.localStorage.clear();
  mockWindow.sessionStorage.clear();
  assert.equal(isAdminOrStaffBrowsingSession(), false);
  console.log('✓ 5. excludeAdminStaffTraffic strict toggle (ON suppresses even TEST, OFF allows) verified');

  // 6. Cloudflare Worker catalog-feed-worker.js + AdminFacebookAds worker-only URL & serverCount=0 when CAPI off
  const { handleCatalogFeedRequest } = await import('../cloudflare-worker/catalog-feed-worker.js');
  const mockFirestoreFetch = async (url: string) => {
    if (String(url).includes('/documents/products/prod-w-b64')) {
      return new Response(
        JSON.stringify({
          name: 'projects/p/databases/(default)/documents/products/prod-w-b64',
          fields: {
            id: { stringValue: 'prod-w-b64' },
            name: { stringValue: 'Base64 Katua' },
            images: { arrayValue: { values: [{ stringValue: sampleJpegDataUri }] } },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        documents: [
          {
            name: 'projects/p/databases/(default)/documents/products/prod-w-1',
            fields: {
              id: { stringValue: 'prod-w-1' },
              name: { stringValue: 'Bedsheet Set' },
              price: { integerValue: '1900' },
              originalPrice: { integerValue: '2400' },
              stock: { integerValue: '12' },
              images: { arrayValue: { values: [{ stringValue: 'https://cdn.example.com/sheet.jpg' }] } },
            },
          },
          {
            name: 'projects/p/databases/(default)/documents/products/prod-w-b64',
            fields: {
              id: { stringValue: 'prod-w-b64' },
              name: { stringValue: 'Base64 Katua' },
              price: { integerValue: '800' },
              stock: { integerValue: '0' },
              images: { arrayValue: { values: [{ stringValue: sampleJpegDataUri }] } },
            },
          },
          {
            name: 'projects/p/databases/(default)/documents/products/prod-w-draft',
            fields: {
              id: { stringValue: 'prod-w-draft' },
              name: { stringValue: 'Draft Hidden' },
              price: { integerValue: '500' },
              status: { stringValue: 'draft' },
              images: { arrayValue: { values: [{ stringValue: 'https://cdn.example.com/d.jpg' }] } },
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const wXmlRes = await handleCatalogFeedRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/catalog.xml'),
    {},
    mockFirestoreFetch as any
  );
  assert.ok(wXmlRes && wXmlRes.status === 200);
  assert.ok(String(wXmlRes.headers.get('content-type')).includes('application/xml'));
  const wXml = await wXmlRes.text();
  const wItems = wXml.match(/<item>[\s\S]*?<\/item>/g) || [];
  assert.equal(wItems.length, 2, 'Worker XML must include 2 visible products and exclude draft');
  assert.equal(wXml.includes('data:image/'), false, 'Worker XML must never embed data URIs');
  assert.ok(wXml.includes('https://kenax-bd.sadikrtx3060.workers.dev/catalog-image/prod-w-b64/0'));
  for (const it of wItems) {
    assert.equal((it.match(/<g:price>/g) || []).length, 1, 'Worker XML item must have strictly 1 <g:price>');
  }

  const wImgRes = await handleCatalogFeedRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/catalog-image/prod-w-b64/0'),
    {},
    mockFirestoreFetch as any
  );
  assert.ok(wImgRes && wImgRes.status === 200 && wImgRes.headers.get('content-type') === 'image/jpeg');

  const wMiss = await handleCatalogFeedRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/some-other-route'),
    {},
    mockFirestoreFetch as any
  );
  assert.equal(wMiss, null, 'Non-catalog routes must return null so existing Worker routes are preserved');

  const adminSrc = fs.readFileSync(path.resolve('src/components/admin/AdminFacebookAds.tsx'), 'utf8');
  assert.ok(adminSrc.includes('${MUSE_CLOUDFLARE_WORKER_ORIGIN}/catalog.xml'));
  assert.equal(adminSrc.includes('jsonFeedUrl'), false, 'Admin must show Worker XML feed URL only');
  assert.ok(adminSrc.includes("savedHasToken && s.status === 'sent'"));
  assert.ok(adminSrc.includes('if (!savedHasToken) {\n        bucket.serverCount = 0;'));
  console.log('✓ 6. Cloudflare Worker /catalog.xml, /catalog-image, worker-only admin URL & serverCount=0 verified');

  // 7. Catalog Verify parser + gallery/color HTTP fallback (never base64)
  const sampleFeedXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0"><channel>
<item><g:id>KB-OK-1</g:id><g:title>Valid Item</g:title><g:image_link>https://drive.google.com/thumbnail?id=abc&amp;sz=w800</g:image_link></item>
<item><g:id>KB-MISS-1</g:id><g:title>Missing Img</g:title></item>
<item><g:id>KB-B64-1</g:id><g:title>Base64 Img</g:title><g:image_link>${sampleJpegDataUri}</g:image_link></item>
</channel></rss>`;
  const parsed = parseCatalogFeedXmlForVerify(sampleFeedXml);
  assert.ok(parsed);
  assert.equal(parsed.itemCount, 3);
  assert.equal(parsed.validImageCount, 1);
  assert.equal(parsed.missingImageItems.length, 2);
  assert.equal(parsed.hasBase64Image, true);
  assert.equal(parsed.missingImageItems[0].reason, 'missing');
  assert.equal(parsed.missingImageItems[1].reason, 'base64');
  assert.equal(parseCatalogFeedXmlForVerify('<html>not xml</html>'), null);

  // Colour/variant HTTP fallback beats base64/empty primary image
  const colorFallbackProduct: any = {
    id: 'color-fb-1',
    name: 'Color Fallback Shirt',
    price: 950,
    stock: 4,
    images: [sampleJpegDataUri, 'media://productImageMedia/abc'],
    colors: [{ name: 'Navy', image: 'https://cdn.example.com/navy.jpg' }],
    variants: [{ color: 'Black', imageUrl: 'https://cdn.example.com/black.jpg' }],
  };
  const fallbackHttp = collectPublicHttpFallbackImages(colorFallbackProduct);
  assert.deepEqual(fallbackHttp, [
    'https://cdn.example.com/navy.jpg',
    'https://cdn.example.com/black.jpg',
  ]);
  const validUrls = getValidCatalogImageUrls(colorFallbackProduct, baseUrl);
  assert.equal(validUrls[0], 'https://cdn.example.com/navy.jpg', 'First public http colour image must be primary');
  assert.ok(validUrls.every((u) => !u.startsWith('data:image/')), 'Never emit base64');

  // Worker also uses colour HTTP fallback first
  const wColorRes = await handleCatalogFeedRequest(
    new Request('https://kenax-bd.sadikrtx3060.workers.dev/catalog.xml'),
    {},
    async () =>
      new Response(
        JSON.stringify({
          documents: [
            {
              name: 'projects/p/databases/(default)/documents/products/w-color-1',
              fields: {
                id: { stringValue: 'w-color-1' },
                name: { stringValue: 'Color Shirt' },
                price: { integerValue: '950' },
                images: { arrayValue: { values: [{ stringValue: sampleJpegDataUri }] } },
                colors: {
                  arrayValue: {
                    values: [
                      {
                        mapValue: {
                          fields: {
                            name: { stringValue: 'Navy' },
                            image: { stringValue: 'https://cdn.example.com/navy-worker.jpg' },
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
  );
  const wColorXml = await wColorRes!.text();
  assert.ok(wColorXml.includes('<g:image_link>https://cdn.example.com/navy-worker.jpg</g:image_link>'));
  assert.equal(wColorXml.includes('data:image/'), false);

  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert.ok(serverSrc.includes('app.get("/api/meta/catalog/verify"'), 'Server verify route must exist');
  assert.ok(adminSrc.includes('const directResp = await fetch(xmlFeedUrl'), 'Admin must fetch live feed XML directly first');
  assert.ok(adminSrc.includes('parseCatalogXmlClient(xmlText)'), 'Admin must parse <item> directly on HTTP 200 XML');
  assert.ok(adminSrc.includes("ct.includes('application/json')"), 'Proxy fallback must reject SPA HTML HTTP 200 fallback');
  assert.ok(adminSrc.includes('/api/meta/catalog/verify'), 'Admin keeps server endpoint as CORS fallback');
  assert.ok(adminSrc.includes('enrichedMissingImages'), 'Admin must list products missing public image URL');
  assert.ok(adminSrc.includes('onEditProduct(item.product!)'), 'Missing-image items must provide Edit link');
  const portalSrc = fs.readFileSync(path.resolve('src/components/AdminPortal.tsx'), 'utf8');
  assert.ok(portalSrc.includes('onEditProduct={(prod) => openEditProductPage(prod)}'), 'AdminPortal must wire onEditProduct to AdminFacebookAds');
  console.log('✓ 7. Direct-first Catalog Verify, SPA HTML guard, gallery/color HTTP fallback & Edit link verified');

  console.log('\nALL 7 META CATALOG FEED, WORKER, PURCHASE & CAPI FIX CHECKS PASSED!');
}

main().catch((err) => {
  console.error('META CATALOG/CAPI TEST FAILED:', err);
  process.exit(1);
});
