import assert from 'node:assert/strict';
import type { Coupon, FlashSaleBannerSettings, Product } from '../src/types/index.ts';
import {
  normalizeMidPromoBanner,
  evaluateMidPromoStatus,
  matchesMidPromoDevice,
  extractDiscountPercentagesFromText,
  computeDestinationMaxDiscount,
  checkDiscountTagHonesty,
  checkCategoryEmptyWarning,
  resolveActiveBannerCoupon,
  computeCountdownParts,
  resolveMobileOverlayPlacement,
  computeContrastRatio,
  resolveTextOnlyColors,
  suggestOverlayFromLuminance,
  checkBannerImageAspectRatio,
  formatBytesAsKbBn,
  toBanglaDigits,
} from '../src/utils/midPromoBannerEngine.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'p-1',
    name: 'Test Product',
    category: 'Fashion',
    price: 800,
    originalPrice: 1000,
    image: 'https://example.com/p1.jpg',
    description: 'Test',
    stock: 10,
    rating: 4.8,
    reviews: 12,
    status: 'published',
    ...overrides,
  } as Product;
}

const sampleProducts: Product[] = [
  makeProduct({ id: 'p-1', name: 'Panjabi', category: 'Fashion', price: 800, originalPrice: 1000 }), // 20% off
  makeProduct({ id: 'p-2', name: 'Sharee', category: 'Fashion', price: 1800, originalPrice: 2000 }), // 10% off
  makeProduct({ id: 'p-3', name: 'Honey', category: 'Organic', price: 500, originalPrice: 500 }), // 0% off
  makeProduct({ id: 'p-draft', name: 'Draft Item', category: 'EmptyCat', price: 100, originalPrice: 1000, status: 'draft' }), // unpublished
];

const sampleCoupons: Coupon[] = [
  {
    id: 'c-1',
    code: 'SAVE15',
    discountType: 'percentage',
    discountValue: 15,
    minSpend: 500,
    expiryDate: '2099-12-31',
    validUntil: '2099-12-31',
    usageLimit: 100,
    usedCount: 5,
    isActive: true,
  },
  {
    id: 'c-2',
    code: 'OLD50',
    discountType: 'percentage',
    discountValue: 50,
    minSpend: 500,
    expiryDate: '2020-01-01',
    validUntil: '2020-01-01',
    usageLimit: 100,
    usedCount: 5,
    isActive: true,
  },
  {
    id: 'c-3',
    code: 'OFF20',
    discountType: 'percentage',
    discountValue: 20,
    minSpend: 500,
    expiryDate: '2099-12-31',
    validUntil: '2099-12-31',
    usageLimit: 100,
    usedCount: 5,
    isActive: false,
  },
];

// 1. Single shared object migration preserves owner's existing stored content verbatim (zero silent rewrites)
{
  const legacyRaw: Partial<FlashSaleBannerSettings> = {
    enabled: true,
    badge: 'Limited Time Offer',
    title: 'Mega Gadget Fest 2026',
    subtitle: 'Up to 50% discount on all trending smart devices & accessories.',
    discount: 'Save 50%',
    buttonText: 'Shop Sale',
    buttonLink: 'flash-sale',
    image: 'https://images.unsplash.com/photo-1550009158-9ebf69173e03?w=1200',
  };

  const normalized = normalizeMidPromoBanner(legacyRaw);
  assert.equal(normalized.title, 'Mega Gadget Fest 2026', 'Owner title must be preserved verbatim');
  assert.equal(normalized.subtitle, 'Up to 50% discount on all trending smart devices & accessories.');
  assert.equal(normalized.image, 'https://images.unsplash.com/photo-1550009158-9ebf69173e03?w=1200');
  assert.equal(normalized.discountTag, 'Save 50%', 'Legacy discount must hydrate discountTag');
  assert.equal(normalized.discount, 'Save 50%', 'discount and discountTag must stay synced');
  assert.equal(normalized.layout, 'image_beside');
  assert.equal(normalized.destinationType, 'shop');

  const sanitized = sanitizeSiteSettings({ flashSaleBanner: legacyRaw });
  assert.equal(sanitized.flashSaleBanner?.title, 'Mega Gadget Fest 2026');
  assert.equal(sanitized.flashSaleBanner?.discountTag, 'Save 50%');
  assert.equal(sanitized.flashSaleBanner?.discount, 'Save 50%');
}

// 2. Master switch OFF & schedule truthfulness
{
  const now = new Date('2026-11-25T12:00:00Z');

  const offBanner = normalizeMidPromoBanner({ enabled: false, title: 'Hidden Banner' });
  const offStatus = evaluateMidPromoStatus(offBanner, now);
  assert.equal(offStatus.status, 'off');
  assert.equal(offStatus.labelBn, 'বন্ধ');
  assert.equal(offStatus.shouldRenderOnStorefront, false);

  const scheduledBanner = normalizeMidPromoBanner({
    enabled: true,
    scheduleStartAt: '2026-12-01T00:00:00Z',
    scheduleEndAt: '2026-12-10T00:00:00Z',
  });
  const schedStatus = evaluateMidPromoStatus(scheduledBanner, now);
  assert.equal(schedStatus.status, 'scheduled');
  assert.equal(schedStatus.labelBn, 'নির্ধারিত');
  assert.equal(schedStatus.shouldRenderOnStorefront, false);

  const liveBanner = normalizeMidPromoBanner({
    enabled: true,
    scheduleStartAt: '2026-11-20T00:00:00Z',
    scheduleEndAt: '2026-11-30T00:00:00Z',
  });
  const liveStatus = evaluateMidPromoStatus(liveBanner, now);
  assert.equal(liveStatus.status, 'active');
  assert.equal(liveStatus.labelBn, 'চলছে');
  assert.equal(liveStatus.shouldRenderOnStorefront, true);

  const expiredBanner = normalizeMidPromoBanner({
    enabled: true,
    scheduleStartAt: '2026-11-01T00:00:00Z',
    scheduleEndAt: '2026-11-20T00:00:00Z',
  });
  const expStatus = evaluateMidPromoStatus(expiredBanner, now);
  assert.equal(expStatus.status, 'expired');
  assert.equal(expStatus.labelBn, 'মেয়াদ শেষ');
  assert.equal(expStatus.shouldRenderOnStorefront, false);
}

// 3. All 4 layouts, mobile focal-point fallback, and text-only contrast guard
{
  const layouts: Array<FlashSaleBannerSettings['layout']> = [
    'text_over_image',
    'image_beside',
    'text_only',
    'image_only',
  ];
  for (const layout of layouts) {
    const b = normalizeMidPromoBanner({ layout, title: 'শীতকালীন অফার' });
    assert.equal(b.layout, layout);
  }

  // Mobile fallback when focal point conflicts with text position
  const conflictPlacement = resolveMobileOverlayPlacement('middle-left', { x: 20, y: 50 });
  assert.equal(conflictPlacement.effectivePosition, 'bottom-center', 'Conflicting focal point on mobile must fall back to bottom-center');
  assert.equal(conflictPlacement.fellBackToBottomCenter, true);

  const safePlacement = resolveMobileOverlayPlacement('bottom-left', { x: 80, y: 20 });
  assert.equal(safePlacement.effectivePosition, 'bottom-left');
  assert.equal(safePlacement.fellBackToBottomCenter, false);

  // Text-only contrast check
  const goodColors = resolveTextOnlyColors('deep_teal', undefined, 'white');
  assert.ok(goodColors.contrastRatio >= 4.5, 'Deep Teal + white text must have strong contrast');
  assert.equal(goodColors.lowContrastWarningBn, null);

  const badColors = resolveTextOnlyColors('custom', '#FFF9EC', 'white');
  assert.ok(badColors.contrastRatio < 4.5);
  assert.ok(badColors.lowContrastWarningBn && badColors.lowContrastWarningBn.length > 0);
  assert.ok(computeContrastRatio('#FFFFFF', '#000000') > 20);
}

// 4. Discount honesty check + one-tap fill (never auto-rewrites owner string)
{
  assert.deepEqual(extractDiscountPercentagesFromText('৪০% পর্যন্ত ছাড়'), [40]);
  assert.deepEqual(extractDiscountPercentagesFromText('Save 50%'), [50]);

  const fashionMax = computeDestinationMaxDiscount('category', 'Fashion', sampleProducts);
  assert.equal(fashionMax.realMaxPercent, 20);

  const honestyExaggerated = checkDiscountTagHonesty('40% OFF', 'category', 'Fashion', sampleProducts);
  assert.equal(honestyExaggerated.exceedsRealMax, true);
  assert.equal(honestyExaggerated.realMaxPercent, 20);
  assert.equal(honestyExaggerated.warningBn, 'আসল সর্বোচ্চ ছাড় ২০% — লেখাটা মিলিয়ে নিন');
  assert.equal(honestyExaggerated.suggestedTagBn, '২০% পর্যন্ত ছাড়');

  const honestyTruthful = checkDiscountTagHonesty('২০% পর্যন্ত ছাড়', 'category', 'Fashion', sampleProducts);
  assert.equal(honestyTruthful.exceedsRealMax, false);
  assert.equal(honestyTruthful.warningBn, null);

  const zeroDiscountDest = checkDiscountTagHonesty('15% OFF', 'category', 'Organic', sampleProducts);
  assert.equal(zeroDiscountDest.exceedsRealMax, true);
  assert.equal(zeroDiscountDest.realMaxPercent, 0);
  assert.equal(zeroDiscountDest.warningBn, 'আসল সর্বোচ্চ ছাড় ০% — লেখাটা মিলিয়ে নিন');
}

// 5. Category 0-product warning
{
  const emptyWarn = checkCategoryEmptyWarning('category', 'EmptyCat', sampleProducts);
  assert.equal(emptyWarn.isEmptyCategory, true);
  assert.equal(emptyWarn.warningBn, 'এই ক্যাটাগরিতে এখন কোনো পণ্য নেই');

  const populatedWarn = checkCategoryEmptyWarning('category', 'Fashion', sampleProducts);
  assert.equal(populatedWarn.isEmptyCategory, false);
  assert.equal(populatedWarn.warningBn, null);
}

// 6. Coupon picker honesty (active renders, expired/disabled warn & never render on storefront)
{
  const now = new Date('2026-11-25T12:00:00Z');

  const activeRes = resolveActiveBannerCoupon('SAVE15', sampleCoupons, now);
  assert.equal(activeRes.isActive, true);
  assert.equal(activeRes.warningBn, null);
  assert.equal(activeRes.coupon?.code, 'SAVE15');

  const expiredRes = resolveActiveBannerCoupon('OLD50', sampleCoupons, now);
  assert.equal(expiredRes.isActive, false);
  assert.equal(expiredRes.status, 'expired');
  assert.ok(expiredRes.warningBn && expiredRes.warningBn.includes('মেয়াদ শেষ'));

  const disabledRes = resolveActiveBannerCoupon('OFF20', sampleCoupons, now);
  assert.equal(disabledRes.isActive, false);
  assert.equal(disabledRes.status, 'disabled');
  assert.ok(disabledRes.warningBn && disabledRes.warningBn.includes('নিষ্ক্রিয়'));

  const missingRes = resolveActiveBannerCoupon('NOPE99', sampleCoupons, now);
  assert.equal(missingRes.isActive, false);
  assert.equal(missingRes.status, 'not_found');
  assert.ok(missingRes.warningBn);
}

// 7. Honest countdown (ticks accurately, vanishes at zero, never fakes or resets)
{
  const nowMs = new Date('2026-11-25T12:00:00Z').getTime();
  const futureEnd = '2026-11-27T14:30:15Z'; // 2d 2h 30m 15s
  const running = computeCountdownParts(true, futureEnd, nowMs);
  assert.equal(running.active, true);
  assert.equal(running.expired, false);
  assert.equal(running.days, 2);
  assert.equal(running.hours, 2);
  assert.equal(running.minutes, 30);
  assert.equal(running.seconds, 15);

  const pastEnd = '2026-11-25T11:59:59Z';
  const ended = computeCountdownParts(true, pastEnd, nowMs);
  assert.equal(ended.active, false);
  assert.equal(ended.expired, true);
  assert.equal(ended.days, 0);
  assert.equal(ended.seconds, 0);

  const disabled = computeCountdownParts(false, futureEnd, nowMs);
  assert.equal(disabled.active, false);
}

// 8. Image aspect ratio, overlay luminance suggestion, device targeting, Bangla digits
{
  const goodRatio = checkBannerImageAspectRatio(1600, 500);
  assert.equal(goodRatio.warningBn, null);

  const squareRatio = checkBannerImageAspectRatio(800, 800);
  assert.ok(squareRatio.warningBn && squareRatio.warningBn.includes('১৬০০×৫০০'));

  const brightOverlay = suggestOverlayFromLuminance(220);
  const darkOverlay = suggestOverlayFromLuminance(35);
  assert.ok(brightOverlay > darkOverlay, 'Bright image should receive darker overlay suggestion');

  assert.equal(matchesMidPromoDevice('all', 'mobile'), true);
  assert.equal(matchesMidPromoDevice('all', 'desktop'), true);
  assert.equal(matchesMidPromoDevice('desktop', 'desktop'), true);
  assert.equal(matchesMidPromoDevice('desktop', 'mobile'), false);
  assert.equal(matchesMidPromoDevice('mobile', 'mobile'), true);
  assert.equal(matchesMidPromoDevice('mobile', 'desktop'), false);

  assert.equal(toBanglaDigits(2026), '২০২৬');
  assert.equal(formatBytesAsKbBn(25600), '২৫ KB');
}

console.log('ALL MID PROMO BANNER REBUILD CHECKS PASSED (8/8 groups)');
