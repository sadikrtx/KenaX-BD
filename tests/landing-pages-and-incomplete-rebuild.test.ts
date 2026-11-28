import assert from 'node:assert/strict';
import {
  RETIRED_PRODUCT_LANDING_PAGE_FIELDS,
  computeCountdownRemaining,
  computeLandingPageBundleTotal,
  computeLandingPageStats,
  classifyIncompleteProgressStage,
  findMatchingConvertedOrderForIncomplete,
  generateLandingPageSlug,
  getDefaultLandingPageDraft,
  getIncompleteStageLabelBn,
  isIncompleteOrderExpired,
  resolveAdsConnectionStatus,
  resolveLandingPageEffectiveProduct,
  resolveLandingPageRoute,
  validateLandingPageSlug,
} from '../src/lib/landingPageHelpers.ts';
import { isPopupExcludedView } from '../src/utils/offerPopupHelpers.ts';
import { getOrderSourceInfo } from '../src/utils/orderSourceTimeUtils.ts';
import { resolveOrderSourceDisplay } from '../src/utils/orderStatusMachine.ts';
import type {
  IncompleteOrderRecord,
  LandingPageRecord,
  Order,
  Product,
  SiteSettings,
} from '../src/types/index.ts';

const baseProduct: Product = {
  id: 'prod_smartwatch_01',
  name: 'Smart Watch Ultra',
  banglaName: 'স্মার্টওয়াচ আল্ট্রা',
  category: 'Electronics',
  brand: 'KenaX',
  price: 1500,
  originalPrice: 2000,
  stock: 25,
  sku: 'SW-01',
  images: ['https://example.com/watch.jpg'],
  description: 'Waterproof smartwatch',
  productType: 'own_stock',
  rating: 4.9,
  reviewsCount: 12,
  status: 'published',
  slug: 'smart-watch-ultra',
  landingPage: {
    enabled: true,
    slug: 'legacy-watch-offer',
  },
};

const baseSettings: SiteSettings = {
  siteName: 'KenaX BD',
  heroTitle: 'Welcome',
  heroSubtitle: 'Shop',
  insideDhakaDeliveryFee: 60,
  outsideDhakaDeliveryFee: 120,
  deliveryZones: [
    { id: 'inside_dhaka', name: 'ঢাকার ভেতরে', charge: 60, deliveryTime: '১-২ দিন' },
    { id: 'outside_dhaka', name: 'ঢাকার বাইরে', charge: 120, deliveryTime: '২-৪ দিন' },
  ],
  enableCod: true,
  enableCOD: true,
};

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: `KB-${Math.floor(100000 + Math.random() * 900000)}`,
    customerId: 'cust_1',
    customerName: 'Tariqul Islam',
    customerEmail: '',
    customerMobile: '01712345678',
    deliveryName: 'Tariqul Islam',
    deliveryMobile: '01712345678',
    division: 'Dhaka',
    district: 'Dhaka',
    upazila: 'Mirpur',
    area: 'Mirpur 10',
    fullAddress: 'House 12, Mirpur 10, Dhaka',
    items: [
      {
        productId: baseProduct.id,
        productName: baseProduct.name,
        quantity: 1,
        price: 1500,
        total: 1500,
      },
    ],
    subtotal: 1500,
    deliveryCharge: 60,
    discount: 0,
    totalAmount: 1560,
    paymentMethod: 'Cash on Delivery',
    paymentStatus: 'unpaid',
    orderStatus: 'Pending',
    timeline: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function runTests() {
  console.log('=== LANDING PAGES + INCOMPLETE ORDERS REBUILD TESTS ===');

  // 1. Clean empty start & retired fields catalog + slug uniqueness validation
  assert.ok(RETIRED_PRODUCT_LANDING_PAGE_FIELDS.length >= 60, 'Retired legacy fields catalogued cleanly');
  const existingPage = getDefaultLandingPageDraft({
    name: 'Winter Jacket Offer',
    slug: 'winter-jacket',
    productSource: 'store',
    storeProduct: baseProduct,
  });
  existingPage.id = 'lp_existing_1';
  existingPage.status = 'active';

  const dupSlugCheck = validateLandingPageSlug('Winter Jacket!', [existingPage]);
  assert.equal(dupSlugCheck.valid, false, 'Duplicate normalized slug must fail');
  assert.ok(dupSlugCheck.errorBn?.includes('আগে থেকেই'), 'Duplicate error message should be plain Bangla');

  const selfSaveCheck = validateLandingPageSlug('winter-jacket', [existingPage], existingPage.id);
  assert.equal(selfSaveCheck.valid, true, 'Same page updating its own slug should pass');
  assert.equal(generateLandingPageSlug('ঈদ স্পেশাল অফার!'), 'ঈদ-স্পেশাল-অফার');
  console.log('PASS 1: Slug generation, uniqueness error in Bangla, and retired fields list verified');

  // 2. Store-linked vs standalone resolution + promotion to store keeps slug/page identity
  const storeResolved = resolveLandingPageEffectiveProduct(existingPage, [baseProduct]);
  assert.ok(storeResolved, 'Store-linked page must resolve store product');
  assert.equal(storeResolved?.id, baseProduct.id);

  const standaloneDraft = getDefaultLandingPageDraft({
    name: 'Magic Blender Deal',
    slug: 'magic-blender',
    productSource: 'standalone',
    standaloneProduct: {
      name: 'ম্যাজিক ব্লেন্ডার',
      photos: ['https://example.com/blender.jpg'],
      price: 1290,
      oldPrice: 1650,
      description: 'শক্তিশালী মোটর',
      variants: [{ id: 'v1', label: 'কালো' }],
    },
  });
  standaloneDraft.id = 'lp_standalone_1';
  standaloneDraft.status = 'active';

  const standaloneResolved = resolveLandingPageEffectiveProduct(standaloneDraft, [baseProduct]);
  assert.ok(standaloneResolved, 'Standalone page must resolve virtual product without touching store products');
  assert.equal(standaloneResolved?.price, 1290);
  assert.equal(standaloneResolved?.variants?.length, 1);

  const promotedStoreProduct: Product = {
    ...baseProduct,
    id: 'prod_promoted_blender',
    name: standaloneDraft.standaloneProduct!.name,
    price: standaloneDraft.standaloneProduct!.price,
  };
  const promotedPage: LandingPageRecord = {
    ...standaloneDraft,
    productSource: 'store',
    productId: promotedStoreProduct.id,
    promotedProductId: promotedStoreProduct.id,
    promotedFromStandaloneAt: new Date().toISOString(),
  };
  assert.equal(promotedPage.slug, 'magic-blender', 'Promotion keeps original landing page slug');
  const postPromoProduct = resolveLandingPageEffectiveProduct(promotedPage, [baseProduct, promotedStoreProduct]);
  assert.equal(postPromoProduct?.id, promotedStoreProduct.id);
  console.log('PASS 2: Store-linked, standalone, and standalone-to-store promotion verified');

  // 3. Order source attribution & exact landingPageName surfacing
  const lpOrder = makeOrder({
    orderSource: 'landing_page',
    landingPageId: promotedPage.id,
    landingPageSlug: promotedPage.slug,
    landingPageName: promotedPage.name,
    source: promotedPage.name,
  });
  const srcInfo = getOrderSourceInfo(lpOrder);
  assert.equal(srcInfo.sourceKey, 'landing_page');
  assert.ok(srcInfo.badgeTitleBn.includes('Magic Blender Deal'));
  const machineDisp = resolveOrderSourceDisplay(lpOrder);
  assert.equal(machineDisp.channelKey, 'landing_page');
  assert.ok(machineDisp.label.includes('Magic Blender Deal'));
  console.log('PASS 3: Order source attribution surfaces exact landing page name');

  // 4. Stats exclude test & incomplete orders, bundle discount math, real-date countdown ONLY
  const nonTestOrder = makeOrder({
    id: 'KB-200001',
    landingPageId: existingPage.id,
    landingPageSlug: existingPage.slug,
    totalAmount: 1500,
    createdAt: new Date().toISOString(),
  });
  const testOrder = makeOrder({
    id: 'KB-200002',
    landingPageId: existingPage.id,
    landingPageSlug: existingPage.slug,
    totalAmount: 9999,
    isTest: true,
    createdAt: new Date().toISOString(),
  });
  const legacyIncOrder = makeOrder({
    id: 'INC-100',
    landingPageId: existingPage.id,
    isIncompleteOrder: true,
    totalAmount: 1500,
  });

  existingPage.viewsCount = 40;
  const stats = computeLandingPageStats(
    existingPage,
    [nonTestOrder, testOrder, legacyIncOrder],
    [
      {
        id: 'inc_1',
        sessionKey: 's1',
        sourceType: 'landing_page',
        landingPageId: existingPage.id,
        landingPageSlug: existingPage.slug,
        progressStage: 'phone_reached',
        status: 'abandoned',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]
  );
  assert.equal(stats.totalOrders, 1, 'Test and legacy INC orders must not count as real orders');
  assert.equal(stats.totalRevenue, 1500);
  assert.equal(stats.visits, 40);
  assert.equal(stats.conversionPercent, 2.5);
  assert.equal(stats.todayIncompleteCount, 1);

  const bundleSingle = computeLandingPageBundleTotal(1000, 1, {
    enabled: true,
    minQty: 2,
    discountPercent: 10,
  });
  assert.equal(bundleSingle.bundleApplied, false);
  assert.equal(bundleSingle.finalSubtotal, 1000);

  const bundleTwo = computeLandingPageBundleTotal(1000, 2, {
    enabled: true,
    minQty: 2,
    discountPercent: 10,
  });
  assert.equal(bundleTwo.bundleApplied, true);
  assert.equal(bundleTwo.discountAmount, 200);
  assert.equal(bundleTwo.finalSubtotal, 1800);

  assert.equal(computeCountdownRemaining(''), null, 'Unset countdown must return null (no fake timer)');
  assert.equal(computeCountdownRemaining(undefined), null);
  const futureDate = new Date(Date.now() + 90_000).toISOString();
  const realCountdown = computeCountdownRemaining(futureDate, Date.now());
  assert.ok(realCountdown && !realCountdown.expired && realCountdown.minutes >= 1);
  console.log('PASS 4: Real non-test KPIs, bundle math, and real-date-only countdown verified');

  // 5. Public routing safety: closed/draft blocked, unknown never falls back, legacy product redirects cleanly
  const activeRoute = resolveLandingPageRoute('winter-jacket', [existingPage, standaloneDraft], [baseProduct]);
  assert.equal(activeRoute.kind, 'active');

  const closedPage: LandingPageRecord = { ...existingPage, id: 'lp_closed', slug: 'closed-deal', status: 'closed' };
  const closedRoute = resolveLandingPageRoute('closed-deal', [closedPage], [baseProduct]);
  assert.equal(closedRoute.kind, 'unavailable', 'Closed page must be blocked from ordering');
  if (closedRoute.kind === 'unavailable') {
    assert.equal(closedRoute.linkedStoreProduct?.id, baseProduct.id);
  }

  const draftPage: LandingPageRecord = { ...existingPage, id: 'lp_draft', slug: 'draft-deal', status: 'draft' };
  const draftRoute = resolveLandingPageRoute('draft-deal', [draftPage], [baseProduct]);
  assert.equal(draftRoute.kind, 'unavailable', 'Draft page must be blocked from ordering');

  const unknownRoute = resolveLandingPageRoute('totally-non-existent-slug', [existingPage], [baseProduct]);
  assert.equal(unknownRoute.kind, 'not_found', 'Unknown slug must NEVER fall back to first published product');

  const legacyRoute = resolveLandingPageRoute('legacy-watch-offer', [existingPage], [baseProduct]);
  assert.equal(legacyRoute.kind, 'legacy_product_redirect', 'Legacy product ?lp= redirects cleanly to store product');
  if (legacyRoute.kind === 'legacy_product_redirect') {
    assert.equal(legacyRoute.product.id, baseProduct.id);
  }
  console.log('PASS 5: Route isolation, closed/draft block, no first-product fallback, and legacy redirect verified');

  // 6. Ads connection gating returns "সংযুক্ত নয়" when disconnected globally
  const disconnectedAds = resolveAdsConnectionStatus(baseSettings, {
    metaAds: false,
    tiktokAds: false,
    googleAds: false,
  });
  assert.equal(disconnectedAds.facebook.connected, false);
  assert.equal(disconnectedAds.facebook.labelBn, 'সংযুক্ত নয়');
  assert.equal(disconnectedAds.tiktok.labelBn, 'সংযুক্ত নয়');
  assert.equal(disconnectedAds.google.labelBn, 'সংযুক্ত নয়');

  const connectedAds = resolveAdsConnectionStatus(
    {
      ...baseSettings,
      advertiserSettings: {
        meta: { enabled: true, pixelId: '1234567890' },
        tiktok: { enabled: false, pixelId: '' },
        google: { enabled: true, ga4MeasurementId: 'G-TEST123' },
      },
    },
    { metaAds: true, tiktokAds: false, googleAds: true }
  );
  assert.equal(connectedAds.facebook.connected, true);
  assert.equal(connectedAds.tiktok.connected, false);
  assert.equal(connectedAds.google.connected, true);
  console.log('PASS 6: Per-platform Ads tracking connection gating verified');

  // 7. Offer popup never appears on landing pages
  assert.equal(isPopupExcludedView('landing-page'), true);
  assert.equal(isPopupExcludedView('lp'), true);
  assert.equal(isPopupExcludedView('home'), false);
  console.log('PASS 7: Offer popup suppression on landing pages verified');

  // 8. Incomplete orders progress stages, same-phone auto conversion, and 30-day expiry
  assert.equal(classifyIncompleteProgressStage({ customerName: 'Karim' }), 'name_only');
  assert.equal(getIncompleteStageLabelBn('name_only'), 'শুধু নাম');
  assert.equal(
    classifyIncompleteProgressStage({ customerName: 'Karim', customerMobile: '0171234' }),
    'phone_reached'
  );
  assert.equal(getIncompleteStageLabelBn('phone_reached'), 'নম্বর পর্যন্ত');
  assert.equal(
    classifyIncompleteProgressStage({
      customerName: 'Karim',
      customerMobile: '01712345678',
      fullAddress: 'Dhanmondi 27, Dhaka',
    }),
    'address_reached'
  );
  assert.equal(getIncompleteStageLabelBn('address_reached'), 'ঠিকানা পর্যন্ত');

  const leadCreatedAt = new Date(Date.now() - 3600_000).toISOString();
  const abandonedLead: IncompleteOrderRecord = {
    id: 'inc_lead_1',
    sessionKey: 'sess_1',
    customerName: 'Rahim',
    customerMobile: '+8801712-345678',
    sourceType: 'store',
    progressStage: 'phone_reached',
    status: 'abandoned',
    createdAt: leadCreatedAt,
    updatedAt: leadCreatedAt,
  };
  const laterRealOrder = makeOrder({
    id: 'KB-333001',
    customerMobile: '01712345678',
    deliveryMobile: '01712345678',
    createdAt: new Date().toISOString(),
  });
  const testLaterOrder = makeOrder({
    id: 'KB-333002',
    customerMobile: '01712345678',
    deliveryMobile: '01712345678',
    isTest: true,
    createdAt: new Date().toISOString(),
  });
  assert.equal(findMatchingConvertedOrderForIncomplete(abandonedLead, [testLaterOrder]), null);
  const matchedOrder = findMatchingConvertedOrderForIncomplete(abandonedLead, [
    testLaterOrder,
    laterRealOrder,
  ]);
  assert.equal(matchedOrder?.id, 'KB-333001', 'Same-phone later real order marks lead converted_later');

  const oldLead: IncompleteOrderRecord = {
    ...abandonedLead,
    createdAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString(),
  };
  assert.equal(isIncompleteOrderExpired(oldLead), true, 'Leads older than 30 days are expired for purge');
  assert.equal(isIncompleteOrderExpired(abandonedLead), false);
  console.log('PASS 8: Incomplete stages, same-phone auto-conversion, and 30-day retention verified');

  console.log('\nALL LANDING PAGES & INCOMPLETE ORDERS TESTS PASSED.');
}

runTests();
