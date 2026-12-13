import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { LandingPageRecord, Product } from '../src/types/index.ts';
import {
  findActiveLandingPageForProduct,
  resolveLandingPageEffectiveProduct,
  resolveLandingPageRoute,
} from '../src/lib/landingPageRouteUtils.ts';
import { getDefaultLandingPageDraft } from '../src/lib/landingPageHelpers.ts';
import { isLandingPageContentIncomplete } from '../src/utils/catalogueSanitizer.ts';

function makeStoreProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prod_three_piece_01',
    name: 'Digital Print Three Piece',
    banglaName: 'ডিজিটাল প্রিন্টের থ্রি পিস',
    category: 'Fashion & Clothing',
    brand: 'KenaX',
    price: 1450,
    originalPrice: 1850,
    stock: 25,
    sku: 'DP3P-01',
    images: ['https://example.com/three-piece.jpg'],
    description: 'প্রিমিয়াম কটন ডিজিটাল প্রিন্ট থ্রি পিস।',
    productType: 'own',
    rating: 4.9,
    reviewsCount: 12,
    status: 'published',
    ...overrides,
  };
}

function runTests() {
  console.log('=== LANDING PAGE STOREFRONT LINK & PRODUCT ROUTING TESTS ===');

  const product = makeStoreProduct();

  // 1. Draft landing page must NOT hijack storefront product page
  const draftLp: LandingPageRecord = getDefaultLandingPageDraft({
    name: 'ডিজিটাল প্রিন্ট অফার',
    slug: 'digital-print-offer',
    productSource: 'store',
    storeProduct: product,
  });
  assert.equal(draftLp.status, 'draft');
  assert.equal(
    findActiveLandingPageForProduct(product.id, [draftLp]),
    null,
    'Draft landing page must not override normal store product page'
  );

  // 2. Published (active) landing page MUST resolve for its store product (even with "Test" in name or empty optional rows)
  const publishedLp: LandingPageRecord = {
    ...draftLp,
    name: 'Test Digital Print Offer',
    slug: 'test-digital-print-offer',
    status: 'active',
    features: [{ id: 'f1', title: '', detail: '' }],
    whyChooseUs: [''],
    qaItems: [{ id: 'q1', question: '', answer: '' }],
    reviews: [],
  };
  assert.equal(
    isLandingPageContentIncomplete(publishedLp).incomplete,
    false,
    'Published page with normal words (like Test) and blank optional rows must NOT be blocked as incomplete'
  );

  const matched = findActiveLandingPageForProduct(product.id, [publishedLp]);
  assert.ok(matched, 'Published landing page must match its linked store product');
  assert.equal(matched?.id, publishedLp.id);

  // Case/whitespace tolerance on product ID
  const matchedLoose = findActiveLandingPageForProduct('  PROD_THREE_PIECE_01 ', [publishedLp]);
  assert.equal(matchedLoose?.id, publishedLp.id, 'Product ID matching should tolerate case/whitespace');

  // Route resolution for /lp/<slug> must return active
  const routeRes = resolveLandingPageRoute(publishedLp.slug, [publishedLp], [product]);
  assert.equal(routeRes.kind, 'active', 'Published landing page route must resolve as active');
  if (routeRes.kind === 'active') {
    assert.equal(routeRes.page.id, publishedLp.id);
    assert.equal(routeRes.product.id, product.id);
  }

  // Effective product resolution works case-insensitively
  const effProd = resolveLandingPageEffectiveProduct(
    { ...publishedLp, productId: 'PROD_THREE_PIECE_01' },
    [product]
  );
  assert.equal(effProd?.id, product.id);

  // 3. Keyboard-smash garbage page is still flagged as incomplete
  const garbageLp: LandingPageRecord = {
    ...draftLp,
    id: 'lp_garbage',
    name: 'rrtrt',
    slug: 'rrtrt',
    status: 'active',
  };
  assert.equal(
    isLandingPageContentIncomplete(garbageLp).incomplete,
    true,
    'Genuine keyboard-smash landing page must still be flagged as incomplete'
  );
  assert.equal(
    findActiveLandingPageForProduct(product.id, [garbageLp]),
    null,
    'Keyboard-smash garbage landing page must remain blocked on storefront'
  );

  // 4. Draft/closed pages still return unavailable for public route resolution
  const closedLp: LandingPageRecord = { ...publishedLp, status: 'closed' };
  assert.equal(
    findActiveLandingPageForProduct(product.id, [closedLp]),
    null,
    'Closed landing page must not override store product page'
  );
  assert.equal(
    resolveLandingPageRoute(closedLp.slug, [closedLp], [product]).kind,
    'unavailable',
    'Closed landing page must remain unavailable on public route'
  );

  // 5. Verify UI & wiring contracts across AdminLandingPages, AdminPortal, and App (no window.open)
  const adminLpSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminLandingPages.tsx'),
    'utf8'
  );
  const adminPortalSrc = fs.readFileSync(
    path.resolve('src/components/AdminPortal.tsx'),
    'utf8'
  );
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');

  assert.ok(adminLpSrc.includes('ExternalLink'), 'AdminLandingPages must use ExternalLink icon');
  assert.ok(
    adminLpSrc.includes('title="স্টোরে দেখুন"') && adminLpSrc.includes('aria-label="স্টোরে দেখুন"'),
    'AdminLandingPages must expose accessible স্টোরে দেখুন action icons/buttons'
  );
  assert.ok(
    adminLpSrc.includes('onOpenInStore?: (page: LandingPageRecord) => void'),
    'AdminLandingPagesProps must accept onOpenInStore callback'
  );
  assert.equal(
    adminLpSrc.includes('window.open('),
    false,
    'AdminLandingPages must never use window.open inside AI Studio iframe'
  );
  assert.ok(
    adminLpSrc.includes('cleanLandingPageForSave'),
    'AdminLandingPages must clean blank optional rows before saving/publishing'
  );

  assert.ok(
    adminPortalSrc.includes('onLandingPageSaved') &&
      adminPortalSrc.includes('onLandingPageDeleted') &&
      adminPortalSrc.includes('onOpenLandingPageInStore') &&
      adminPortalSrc.includes('onOpenInStore={onOpenLandingPageInStore}'),
    'AdminPortal must sync saved/deleted landing pages and pass onOpenInStore'
  );

  assert.ok(
    appSrc.includes('handleLandingPageSaved') &&
      appSrc.includes('handleLandingPageDeleted') &&
      appSrc.includes('handleOpenLandingPageInStore'),
    'App.tsx must immediately sync landing page updates and support direct storefront view'
  );

  console.log('ALL LANDING PAGE STOREFRONT LINK & PRODUCT ROUTING TESTS PASSED.');
}

runTests();
