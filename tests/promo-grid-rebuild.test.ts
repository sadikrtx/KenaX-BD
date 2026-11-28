import assert from 'node:assert/strict';
import type { Product, PromoBannerItem, PromoGridSettings } from '../src/types/index.ts';
import {
  normalizePromoCard,
  normalizePromoGridSettings,
  evaluatePromoCardStatus,
  getLiveStorefrontPromoCards,
  getPromoGridCounts,
  checkPromoDiscountHonesty,
  checkPromoEmptyCategoryWarning,
  getPromoSlotRecommendedSize,
  checkPromoCardImageAspectRatio,
  resolvePromoDestinationName,
  formatPromoBytesAsKbBn,
  toBanglaDigitsPromo,
} from '../src/utils/promoGridEngine.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'p-1',
    name: 'Premium Cotton Panjabi',
    category: 'Fashion & Clothing',
    price: 800,
    originalPrice: 1000, // 20% off
    image: 'https://example.com/panjabi.jpg',
    description: 'Test',
    stock: 15,
    rating: 4.9,
    reviews: 10,
    status: 'published',
    ...overrides,
  } as Product;
}

const sampleProducts: Product[] = [
  makeProduct({ id: 'p-1', name: 'Panjabi', category: 'Fashion & Clothing', price: 800, originalPrice: 1000 }), // 20% off
  makeProduct({ id: 'p-2', name: 'Sharee', category: 'Fashion & Clothing', price: 1800, originalPrice: 2000 }), // 10% off
  makeProduct({ id: 'p-3', name: 'Cushion', category: 'Home & Living', price: 600, originalPrice: 600 }), // 0% off
  makeProduct({ id: 'p-draft', name: 'Old Earbuds', category: 'Electronics & Gadgets', price: 500, originalPrice: 2000, status: 'draft' }), // unpublished -> 0 published in Electronics & Gadgets
];

// 1. Single shared object verbatim migration (zero silent rewrites of owner copy/links)
{
  const legacyGadgetCard: PromoBannerItem = {
    id: 'legacy-1',
    badge: 'Flash Deal',
    title: 'Smart Gadgets Mega Sale',
    highlightText: 'UP TO 70% OFF',
    subtitle: 'Latest smartwatches and earbuds',
    buttonLink: 'category:Electronics & Gadgets',
    backgroundImage: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e',
    enabled: true,
  };

  const normalizedCard = normalizePromoCard(legacyGadgetCard, 0);
  assert.equal(normalizedCard.title, 'Smart Gadgets Mega Sale', 'Owner title must migrate verbatim');
  assert.equal(normalizedCard.discountLine, 'UP TO 70% OFF', 'Legacy highlightText must hydrate discountLine verbatim');
  assert.equal(normalizedCard.highlightText, 'UP TO 70% OFF');
  assert.equal(normalizedCard.destinationType, 'category');
  assert.equal(normalizedCard.destinationValue, 'Electronics & Gadgets');
  assert.equal(normalizedCard.buttonLink, 'category:Electronics & Gadgets');

  const sanitized = sanitizeSiteSettings({
    promoGrid: {
      enabled: true,
      layout: 'three_equal',
      banners: [legacyGadgetCard],
    },
  });
  assert.equal(sanitized.promoGrid?.layout, 'three_equal');
  assert.equal(sanitized.promoGrid?.banners?.[0]?.title, 'Smart Gadgets Mega Sale');
  assert.equal(sanitized.promoGrid?.banners?.[0]?.discountLine, 'UP TO 70% OFF');
}

// 2. Schedule gating & All-cards-off vanishing
{
  const nowMs = new Date('2026-11-26T12:00:00Z').getTime();

  const cards: PromoBannerItem[] = [
    { id: 'c-live', title: 'Live Card', enabled: true, scheduleStartAt: '2026-11-20T00:00:00Z', scheduleEndAt: '2026-12-01T00:00:00Z' },
    { id: 'c-future', title: 'Future Card', enabled: true, scheduleStartAt: '2026-12-05T00:00:00Z', scheduleEndAt: '2026-12-15T00:00:00Z' },
    { id: 'c-expired', title: 'Expired Card', enabled: true, scheduleStartAt: '2026-11-01T00:00:00Z', scheduleEndAt: '2026-11-25T00:00:00Z' },
    { id: 'c-off', title: 'Off Card', enabled: false },
  ];

  assert.equal(evaluatePromoCardStatus(cards[0], nowMs).status, 'active');
  assert.equal(evaluatePromoCardStatus(cards[0], nowMs).labelBn, 'চলছে');
  assert.equal(evaluatePromoCardStatus(cards[0], nowMs).isLiveOnStorefront, true);

  assert.equal(evaluatePromoCardStatus(cards[1], nowMs).status, 'scheduled');
  assert.equal(evaluatePromoCardStatus(cards[1], nowMs).labelBn, 'নির্ধারিত');
  assert.equal(evaluatePromoCardStatus(cards[1], nowMs).isLiveOnStorefront, false);

  assert.equal(evaluatePromoCardStatus(cards[2], nowMs).status, 'expired');
  assert.equal(evaluatePromoCardStatus(cards[2], nowMs).labelBn, 'মেয়াদ শেষ');
  assert.equal(evaluatePromoCardStatus(cards[2], nowMs).isLiveOnStorefront, false);

  assert.equal(evaluatePromoCardStatus(cards[3], nowMs).status, 'off');
  assert.equal(evaluatePromoCardStatus(cards[3], nowMs).labelBn, 'বন্ধ');
  assert.equal(evaluatePromoCardStatus(cards[3], nowMs).isLiveOnStorefront, false);

  const live = getLiveStorefrontPromoCards({ enabled: true, banners: cards }, nowMs);
  assert.equal(live.length, 1);
  assert.equal(live[0].id, 'c-live');

  // Master switch OFF -> 0 cards (whole section vanishes)
  const masterOff = getLiveStorefrontPromoCards({ enabled: false, banners: cards }, nowMs);
  assert.equal(masterOff.length, 0);

  // All cards disabled -> 0 cards (whole section vanishes)
  const allOff = getLiveStorefrontPromoCards(
    { enabled: true, banners: cards.map((c) => ({ ...c, enabled: false })) },
    nowMs
  );
  assert.equal(allOff.length, 0);

  // Explicit empty banners array stays empty (never refilled silently)
  const emptyExplicit = normalizePromoGridSettings({ enabled: true, banners: [] }, cards);
  assert.equal(emptyExplicit.banners.length, 0);
}

// 3. Plain count line (replaces deleted donut & broken placement bar)
{
  const nowMs = new Date('2026-11-26T12:00:00Z').getTime();
  const sample: PromoBannerItem[] = [
    { id: '1', title: 'A', enabled: true },
    { id: '2', title: 'B', enabled: true },
    { id: '3', title: 'C', enabled: false },
  ];
  const counts = getPromoGridCounts(sample, nowMs);
  assert.equal(counts.liveCount, 2);
  assert.equal(counts.totalCount, 3);
  assert.equal(counts.summaryBn, 'চলছে ২ · মোট ৩');
}

// 4. Discount honesty check + one-tap fill (never auto-rewrites owner text)
{
  const exaggerated = checkPromoDiscountHonesty(
    '70% OFF',
    'category',
    'Fashion & Clothing',
    sampleProducts
  );
  assert.equal(exaggerated.exceedsRealMax, true);
  assert.equal(exaggerated.realMaxPercent, 20);
  assert.equal(
    exaggerated.warningBn,
    'এই ক্যাটাগরিতে সর্বোচ্চ আসল ছাড় ২০% — লেখাটা মিলিয়ে নিন'
  );
  assert.equal(exaggerated.suggestedLineBn, '২০% পর্যন্ত ছাড়');

  const truthful = checkPromoDiscountHonesty(
    '২০% পর্যন্ত ছাড়',
    'category',
    'Fashion & Clothing',
    sampleProducts
  );
  assert.equal(truthful.exceedsRealMax, false);
  assert.equal(truthful.warningBn, null);

  const zeroDiscountCat = checkPromoDiscountHonesty(
    '25% OFF',
    'category',
    'Home & Living',
    sampleProducts
  );
  assert.equal(zeroDiscountCat.exceedsRealMax, true);
  assert.equal(zeroDiscountCat.realMaxPercent, 0);
  assert.equal(
    zeroDiscountCat.warningBn,
    'এই ক্যাটাগরিতে সর্বোচ্চ আসল ছাড় ০% — লেখাটা মিলিয়ে নিন'
  );
}

// 5. 0-product category warning
{
  const emptyCat = checkPromoEmptyCategoryWarning(
    'category',
    'Electronics & Gadgets',
    sampleProducts
  );
  assert.equal(emptyCat.isEmptyCategory, true);
  assert.equal(emptyCat.productCount, 0);
  assert.equal(
    emptyCat.warningBn,
    'এই ক্যাটাগরিতে এখন কোনো পণ্য নেই — কার্ডে ক্লিক করলে খালি পেজ দেখাবে'
  );

  const populatedCat = checkPromoEmptyCategoryWarning(
    'category',
    'Fashion & Clothing',
    sampleProducts
  );
  assert.equal(populatedCat.isEmptyCategory, false);
  assert.equal(populatedCat.productCount, 2);
  assert.equal(populatedCat.warningBn, null);
}

// 6. All 3 layouts (ক/খ/গ) + recommended slot sizes + aspect ratio checks
{
  const layouts: Array<NonNullable<PromoGridSettings['layout']>> = [
    'classic_1_2',
    'three_equal',
    'two_equal',
  ];
  for (const layout of layouts) {
    const cfg = normalizePromoGridSettings({ layout, banners: [{ id: 'x', title: 'T' }] });
    assert.equal(cfg.layout, layout);
  }

  const bigSlot = getPromoSlotRecommendedSize('classic_1_2', 0, 'desktop');
  assert.equal(bigSlot.width, 1200);
  assert.equal(bigSlot.height, 900);

  const smallSlot = getPromoSlotRecommendedSize('classic_1_2', 1, 'desktop');
  assert.equal(smallSlot.width, 1200);
  assert.equal(smallSlot.height, 520);

  const okSmall = checkPromoCardImageAspectRatio(1200, 520, 'classic_1_2', 1, 'desktop');
  assert.equal(okSmall.isOffRatio, false);
  assert.equal(okSmall.warningBn, null);

  const tallInSmallSlot = checkPromoCardImageAspectRatio(500, 1200, 'classic_1_2', 1, 'desktop');
  assert.equal(tallInSmallSlot.isOffRatio, true);
  assert.ok(tallInSmallSlot.warningBn && tallInSmallSlot.warningBn.includes('১২০০×৫২০'));
}

// 7. Destination label resolution & Bangla formatting
{
  assert.equal(resolvePromoDestinationName({ destinationType: 'home' }, sampleProducts), 'হোম');
  assert.equal(resolvePromoDestinationName({ destinationType: 'shop' }, sampleProducts), 'শপ');
  assert.equal(
    resolvePromoDestinationName(
      { destinationType: 'category', destinationValue: 'Fashion & Clothing', destinationLabel: 'Fashion & Clothing' },
      sampleProducts
    ),
    'Fashion & Clothing'
  );
  assert.equal(
    resolvePromoDestinationName(
      { destinationType: 'product', destinationValue: 'p-1' },
      sampleProducts
    ),
    'Panjabi'
  );
  assert.equal(resolvePromoDestinationName({ destinationType: 'none' }, sampleProducts), 'কোনোটিই নয়');

  assert.equal(toBanglaDigitsPromo(1200), '১২০০');
  assert.equal(formatPromoBytesAsKbBn(153600), '১৫০ KB');
}

console.log('ALL PROMO GRID REBUILD CHECKS PASSED (7/7 groups)');
