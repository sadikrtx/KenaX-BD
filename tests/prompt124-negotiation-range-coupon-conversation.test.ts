import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Coupon, Order, Product } from '../src/types';
import {
  DEFAULT_HUMAN_CONVERSATION_CONFIG,
  DEFAULT_NEGOTIATION_CONFIG,
  buildNegotiationCoupon,
  computeNegotiationPreview,
  computeProductNegotiationRange,
  evaluateCheckoutCoupon,
  extractProductVariantSummary,
  generateReadableNegotiationCode,
  isCouponConsumed,
  isCouponExpired,
  isCouponLiveForAi,
  normalizeHumanConversationConfig,
  validateNegotiationSettings,
  validateProductNegotiation,
} from '../src/lib/negotiationEngine';

function read(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

const makeProduct = (overrides: Partial<Product> = {}): Product => ({
  id: 'prod-1',
  name: 'Classic Watch',
  banglaName: 'ক্লাসিক ঘড়ি',
  category: 'Watch',
  price: 700,
  stock: 10,
  images: [],
  description: 'Test product',
  ...overrides,
});

// 1. Honest defaults
assert.equal(DEFAULT_NEGOTIATION_CONFIG.enabled, false, 'Negotiation must default OFF');
assert.equal(DEFAULT_NEGOTIATION_CONFIG.maxDiscountValue, 0, 'Max discount must default 0');
assert.equal(DEFAULT_NEGOTIATION_CONFIG.firstOfferValue, 0, 'First offer must default 0');
assert.equal(DEFAULT_NEGOTIATION_CONFIG.couponExpiryHours, 24, 'Coupon expiry must default 24h');
assert.equal(DEFAULT_NEGOTIATION_CONFIG.oneCouponPerCustomer, true, 'Single-use coupon must default ON');
assert.equal(DEFAULT_NEGOTIATION_CONFIG.allowCouponRoute, true, 'Coupon route must default ON');

assert.equal(DEFAULT_HUMAN_CONVERSATION_CONFIG.naturalHumanTone, true);
assert.equal(DEFAULT_HUMAN_CONVERSATION_CONFIG.priceOnlyWhenAsked, true);
assert.equal(DEFAULT_HUMAN_CONVERSATION_CONFIG.orderFlowOnlyWhenAsked, true);
assert.equal(DEFAULT_HUMAN_CONVERSATION_CONFIG.cardOnlyWhenRequested, true);
assert.equal(DEFAULT_HUMAN_CONVERSATION_CONFIG.singleReplyPerMessage, true);
assert.equal(DEFAULT_HUMAN_CONVERSATION_CONFIG.mirrorCustomerLanguage, true);
assert.equal(DEFAULT_HUMAN_CONVERSATION_CONFIG.shortReplyDefault, true);
// Locked natural human tone stays ON even if someone sends false
assert.equal(
  normalizeHumanConversationConfig({ naturalHumanTone: false }).naturalHumanTone,
  true,
  'naturalHumanTone must stay locked ON'
);

// 2. Bangla inline validation
{
  const errFirstGtMax = validateNegotiationSettings({
    ...DEFAULT_NEGOTIATION_CONFIG,
    enabled: true,
    discountType: 'fixed',
    maxDiscountValue: 50,
    firstOfferValue: 80,
  });
  assert.ok(errFirstGtMax.firstOfferValue, 'firstOffer > maxDiscount must be blocked');

  const errPctOver50 = validateNegotiationSettings({
    ...DEFAULT_NEGOTIATION_CONFIG,
    enabled: true,
    discountType: 'percentage',
    maxDiscountValue: 60,
    firstOfferValue: 10,
  });
  assert.ok(errPctOver50.maxDiscountValue, 'percentage > 50% must be blocked');

  const errFloorGtPrice = validateProductNegotiation({
    price: 700,
    mode: 'custom',
    discountType: 'fixed',
    maxDiscount: 50,
    floorPrice: 750,
  });
  assert.ok(errFloorGtPrice.negotiationFloorPrice, 'floorPrice > price must be blocked');

  const errFixedGePrice = validateProductNegotiation({
    price: 700,
    mode: 'custom',
    discountType: 'fixed',
    maxDiscount: 700,
  });
  assert.ok(errFixedGePrice.negotiationMaxDiscount, 'fixed discount >= price must be blocked');

  const errBadExpiry = validateNegotiationSettings({
    ...DEFAULT_NEGOTIATION_CONFIG,
    enabled: true,
    couponExpiryHours: 0,
  });
  assert.ok(errBadExpiry.couponExpiryHours, 'expiry < 1h must be blocked');
}

// 3. Live example preview math (৳700, max ৳100, first ৳50)
{
  const preview = computeNegotiationPreview(700, {
    ...DEFAULT_NEGOTIATION_CONFIG,
    enabled: true,
    discountType: 'fixed',
    maxDiscountValue: 100,
    firstOfferValue: 50,
  });
  assert.equal(preview.floorPrice, 600);
  assert.equal(preview.firstOfferPrice, 650);
  assert.equal(preview.maxDiscountPrice, 600);
  assert.equal(preview.maxDiscountAmount, 100);
  assert.equal(preview.firstOfferAmount, 50);
}

// 4. Per-product range computation
{
  const enabledGlobal = {
    ...DEFAULT_NEGOTIATION_CONFIG,
    enabled: true,
    discountType: 'fixed' as const,
    maxDiscountValue: 100,
    firstOfferValue: 50,
  };

  // Global OFF blocks all discounts
  const offRange = computeProductNegotiationRange(
    makeProduct({ negotiationMode: 'global' }),
    DEFAULT_NEGOTIATION_CONFIG
  );
  assert.equal(offRange.discountAllowed, false);
  assert.equal(offRange.reason, 'global_off');
  assert.equal(offRange.floorPrice, 700);

  // Mode 'none' blocks discount even when global ON
  const noneRange = computeProductNegotiationRange(
    makeProduct({ negotiationMode: 'none' }),
    enabledGlobal
  );
  assert.equal(noneRange.discountAllowed, false);
  assert.equal(noneRange.reason, 'product_no_discount');
  assert.equal(noneRange.floorPrice, 700);

  // Custom max ৳50 on ৳700 -> floor ৳650
  const customRange = computeProductNegotiationRange(
    makeProduct({
      negotiationMode: 'custom',
      negotiationDiscountType: 'fixed',
      negotiationMaxDiscount: 50,
    }),
    enabledGlobal
  );
  assert.equal(customRange.discountAllowed, true);
  assert.equal(customRange.floorPrice, 650);
  assert.equal(customRange.maxDiscountAmount, 50);

  // Explicit floorPrice enforces max(price - maxDiscount, floorPrice)
  const floorClampedRange = computeProductNegotiationRange(
    makeProduct({
      negotiationMode: 'global',
      negotiationFloorPrice: 660,
    }),
    enabledGlobal
  );
  assert.equal(floorClampedRange.floorPrice, 660);
  assert.equal(floorClampedRange.maxDiscountAmount, 40);
}

// 5. Coupon generation & code format
{
  for (let i = 0; i < 40; i++) {
    const code = generateReadableNegotiationCode();
    assert.match(code, /^KENAX-[A-HJ-NP-Z2-9]{6}$/, `Unexpected coupon code format: ${code}`);
  }

  const globalCfg = {
    ...DEFAULT_NEGOTIATION_CONFIG,
    enabled: true,
    discountType: 'fixed' as const,
    maxDiscountValue: 100,
    firstOfferValue: 50,
  };
  const prod = makeProduct({ negotiationMode: 'custom', negotiationDiscountType: 'fixed', negotiationMaxDiscount: 50 });

  // Reject discount below floor
  const blocked = buildNegotiationCoupon({
    product: prod,
    discountType: 'fixed',
    discountValue: 80,
    globalConfig: globalCfg,
    nowMs: Date.parse('2027-01-01T00:00:00.000Z'),
  });
  assert.equal(blocked.ok, false, 'Discount exceeding product range must be blocked');

  // Valid coupon
  const built = buildNegotiationCoupon({
    product: prod,
    discountType: 'fixed',
    discountValue: 50,
    globalConfig: globalCfg,
    expiryHours: 24,
    singleUse: true,
    customerPhone: '01700000000',
    conversationId: 'conv-123',
    nowMs: Date.parse('2027-01-01T00:00:00.000Z'),
  });
  assert.equal(built.ok, true);
  if (!built.ok) throw new Error('Expected built.ok');
  assert.match(built.coupon.code, /^KENAX-[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(built.coupon.productId, 'prod-1');
  assert.equal(built.coupon.singleUse, true);
  assert.equal(built.coupon.aiOfferEligible, true);
  assert.equal(built.coupon.expiresAt, '2027-01-02T00:00:00.000Z');
  assert.equal(built.coupon.expiryDate, '2027-01-02');
  assert.equal(built.coupon.validUntil, '2027-01-02');
  assert.equal(built.coupon.floorPriceSnapshot, 650);

  // 6. Checkout evaluation
  const prodMap = new Map<string, Product>([[prod.id, prod]]);
  const nowOk = Date.parse('2027-01-01T12:00:00.000Z');
  const nowExpired = Date.parse('2027-01-03T00:00:00.000Z');

  // Valid scoped coupon gives exact discount (৳700 - ৳50 = ৳650)
  const validEval = evaluateCheckoutCoupon({
    couponList: [built.coupon],
    code: built.coupon.code,
    cartItems: [{ productId: 'prod-1', price: 700, quantity: 1 }],
    productsById: prodMap,
    globalNegotiationConfig: globalCfg,
    nowMs: nowOk,
  });
  assert.equal(validEval.ok, true);
  assert.equal(validEval.discountAmount, 50);

  // Expired coupon blocked
  const expiredEval = evaluateCheckoutCoupon({
    couponList: [built.coupon],
    code: built.coupon.code,
    cartItems: [{ productId: 'prod-1', price: 700, quantity: 1 }],
    productsById: prodMap,
    globalNegotiationConfig: globalCfg,
    nowMs: nowExpired,
  });
  assert.equal(expiredEval.ok, false);
  assert.equal(expiredEval.reason, 'expired');
  assert.equal(isCouponExpired(built.coupon, nowExpired), true);
  assert.equal(isCouponLiveForAi(built.coupon, [], nowExpired), false);

  // Used coupon blocked via usedOrderId
  const usedCoupon: Coupon = { ...built.coupon, usedOrderId: 'ORD-99', usedCount: 1, usageCount: 1 };
  assert.equal(isCouponConsumed(usedCoupon, []), true);
  assert.equal(isCouponLiveForAi(usedCoupon, [], nowOk), false);
  const usedEval = evaluateCheckoutCoupon({
    couponList: [usedCoupon],
    code: usedCoupon.code,
    cartItems: [{ productId: 'prod-1', price: 700, quantity: 1 }],
    productsById: prodMap,
    globalNegotiationConfig: globalCfg,
    nowMs: nowOk,
  });
  assert.equal(usedEval.ok, false);
  assert.equal(usedEval.reason, 'used');

  // Used coupon blocked via orders list
  const activeOrder = { status: 'pending', couponCode: built.coupon.code } as Order;
  assert.equal(isCouponConsumed(built.coupon, [activeOrder]), true);
  assert.equal(isCouponLiveForAi(built.coupon, [activeOrder], nowOk), false);

  // Inactive coupon not live for AI
  assert.equal(isCouponLiveForAi({ ...built.coupon, isActive: false }, [], nowOk), false);

  // Wrong-product coupon blocked
  const wrongProdEval = evaluateCheckoutCoupon({
    couponList: [built.coupon],
    code: built.coupon.code,
    cartItems: [{ productId: 'prod-other', price: 700, quantity: 1 }],
    productsById: prodMap,
    globalNegotiationConfig: globalCfg,
    nowMs: nowOk,
  });
  assert.equal(wrongProdEval.ok, false);
  assert.equal(wrongProdEval.reason, 'wrong_product');

  // Floor clamping prevents dropping below floor
  const hugeCoupon: Coupon = {
    ...built.coupon,
    id: 'cpn-huge',
    code: 'KENAX-BIG999',
    discountAmount: 300,
    discountValue: 300,
    floorPriceSnapshot: 650,
  };
  const clampedEval = evaluateCheckoutCoupon({
    couponList: [hugeCoupon],
    code: hugeCoupon.code,
    cartItems: [{ productId: 'prod-1', price: 700, quantity: 1 }],
    productsById: prodMap,
    globalNegotiationConfig: globalCfg,
    nowMs: nowOk,
  });
  assert.equal(clampedEval.ok, true);
  assert.equal(clampedEval.discountAmount, 50, 'Must clamp discount to floor (৳700 - ৳650 = ৳50)');

  // No stacking: keeps single best discount with honest Bangla message
  const stackEval = evaluateCheckoutCoupon({
    couponList: [built.coupon],
    code: built.coupon.code,
    cartItems: [{ productId: 'prod-1', price: 700, quantity: 1 }],
    productsById: prodMap,
    globalNegotiationConfig: globalCfg,
    existingDiscountAmount: 80,
    nowMs: nowOk,
  });
  assert.equal(stackEval.ok, false);
  assert.equal(stackEval.reason, 'better_discount_active');
  assert.equal(stackEval.discountAmount, 80);
  assert.ok(stackEval.errorBn?.includes('একসাথে'));
}

// 7. Real variant summary — never invent colours/sizes
{
  const emptyProd = makeProduct({ colors: [], sizes: [], variationAxes: [] });
  const summary = extractProductVariantSummary(emptyProd);
  assert.deepEqual(summary.colors, []);
  assert.deepEqual(summary.sizes, []);
}

// 8. Static wiring checks
const adminChatBotSrc = read('src/components/admin/AdminChatBot.tsx');
assert.ok(adminChatBotSrc.includes("'negotiation'"));
assert.ok(adminChatBotSrc.includes('দরদাম সেটিংস'));
assert.ok(adminChatBotSrc.includes('ChatBotNegotiationPanel'));

const panelSrc = read('src/components/admin/chatbot/ChatBotNegotiationPanel.tsx');
assert.ok(panelSrc.includes('neg-global-enabled-toggle'));
assert.ok(panelSrc.includes('neg-live-preview-box'));
assert.ok(panelSrc.includes('negotiation-products-table-section'));
assert.ok(panelSrc.includes('negotiation-coupons-section'));
assert.ok(panelSrc.includes('নবায়ন'));

const productEditorSrc = read('src/components/admin/products/ProductEditorPage.tsx');
assert.ok(productEditorSrc.includes('product-editor-negotiation-section'));

const adminPortalSrc = read('src/components/AdminPortal.tsx');
assert.ok(adminPortalSrc.includes('getCouponsFromDB'));
assert.ok(adminPortalSrc.includes('saveCouponToDB'));

const appSrc = read('src/App.tsx');
assert.ok(appSrc.includes('evaluateCheckoutCoupon'));
assert.ok(appSrc.includes('saveCouponToDB') || appSrc.includes('recordCouponUsageInDB'));

const adminCouponsSrc = read('src/components/admin/AdminCoupons.tsx');
assert.ok(adminCouponsSrc.includes('নবায়ন'));
assert.ok(adminCouponsSrc.includes('aiOfferEligible'));

console.log('prompt124-negotiation-range-coupon-conversation.test.ts PASSED');
