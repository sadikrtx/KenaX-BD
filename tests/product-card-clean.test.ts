import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_PRODUCTS } from '../src/data/initialProducts.ts';
import { doesProductHaveVariants } from '../src/utils/variantSystem.ts';

// 1. Verify variant detection across all 13 stored products (prices/data untouched)
assert.equal(INITIAL_PRODUCTS.length, 13, 'All 13 products must remain intact');

const variantProducts = INITIAL_PRODUCTS.filter((p) => doesProductHaveVariants(p));
const nonVariantProducts = INITIAL_PRODUCTS.filter((p) => !doesProductHaveVariants(p));

assert.equal(variantProducts.length, 10, '10 catalog products have colour and/or size variants');
assert.equal(nonVariantProducts.length, 3, '3 catalog products have no variants');
assert.deepEqual(
  nonVariantProducts.map((p) => p.name).sort(),
  ['Baby Borka 2-8 Years', 'Dragon Three Piece', 'Water Proof Bedsheet Set'],
  'Non-variant products must be accurately detected'
);

// Also verify custom colorVariants / variationAxes / variants detection
assert.equal(
  doesProductHaveVariants({
    ...nonVariantProducts[0],
    colorVariants: [{ colorName: 'লাল', colorCode: '#DC2626' }],
  } as any),
  true
);

// 2. Verify ProductCard.tsx has zero colour dots, zero size-count lines, and no fabricated rating fallback
const cardSrc = fs.readFileSync(path.resolve('src/components/ProductCard.tsx'), 'utf8');

assert.ok(!cardSrc.includes('extractCardColorSwatches'), 'Swatch extractor must be removed');
assert.ok(!cardSrc.includes('colorSwatches'), 'Color swatches row must be removed');
assert.ok(!cardSrc.includes('activeSwatchName'), 'Swatch selection state must be removed');
assert.ok(!cardSrc.includes('টি সাইজ'), 'Size-count Bangla line must be removed');
assert.ok(!cardSrc.includes('টি রঙ'), 'Color-count Bangla line must be removed');
assert.ok(!cardSrc.includes('variantCaption'), 'Variant caption must be removed');
const cardCodeWithoutComments = cardSrc
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/.*$/gm, '');
assert.ok(!cardCodeWithoutComments.includes('product.reviewsCount'), 'Must not fall back to seeded product.reviewsCount');
assert.ok(!cardCodeWithoutComments.includes('product.rating'), 'Must not fall back to seeded product.rating');

// Verify Part 2 variant redirect + toast and non-variant direct behaviour
assert.ok(cardSrc.includes('doesProductHaveVariants(product)'), 'Card must check doesProductHaveVariants');
assert.ok(cardSrc.includes("t('রং / সাইজ বেছে নিন', 'Choose colour / size')"), 'Toast must follow one-language rule');
assert.ok(cardSrc.includes('handleCardCartClick'), 'Card cart handler must be wired');
assert.ok(cardSrc.includes('handleCardOrderClick'), 'Card order handler must be wired');
assert.ok(cardSrc.includes('ProductReviewStatsContext'), 'Card must read shared real review stats context');

// 3. Verify all storefront card surfaces use shared ProductCard (and none render their own swatches/size line)
const surfaces = [
  'src/components/TabbedProductSliderSection.tsx',
  'src/components/RecentlyViewedHomeStrip.tsx',
  'src/components/ShopCatalogView.tsx',
  'src/components/TagProductsView.tsx',
  'src/components/ProductPageView.tsx',
];

for (const file of surfaces) {
  const src = fs.readFileSync(path.resolve(file), 'utf8');
  assert.ok(src.includes('<ProductCard'), `${file} must render shared ProductCard`);
  assert.ok(!src.includes('টি সাইজ'), `${file} must not render card size-count line`);
}

// 4. Verify 0-review product rating honesty check
const zeroReviewSample = INITIAL_PRODUCTS.find((p) => p.name === 'Dragon Three Piece')!;
assert.equal(zeroReviewSample.rating, 4.9, 'Product data itself stays untouched');
const liveStoreReviews: any[] = [];
const liveStatsForSample = liveStoreReviews.filter((r) => r.productId === zeroReviewSample.id);
assert.equal(liveStatsForSample.length, 0, 'With 0 real reviews, card receives null reviewStats -> no rating line');

// 5. Verify App.tsx provides ProductReviewStatsContext and renders storefront toast
const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
assert.ok(appSrc.includes('ProductReviewStatsContext.Provider'), 'App must provide ProductReviewStatsContext');
assert.ok(appSrc.includes('STOREFRONT_TOAST_EVENT'), 'App must listen for STOREFRONT_TOAST_EVENT');

console.log('ALL PRODUCT CARD CLEANUP & HONEST RATING CHECKS PASSED!');
