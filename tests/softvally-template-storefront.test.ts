import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Category, Product, Review } from '../src/types/index.ts';
import {
  DEFAULT_TEMPLATE_HOME_SECTIONS,
  TEMPLATE_RECOMMENDED_DEFAULTS,
  resolveSingleTemplateConfig,
} from '../src/utils/storefrontTemplates.ts';
import {
  XADIK_CREDIT_URL,
  computeSoftvallyDiscountPercent,
  filterSoftvallyProducts,
  formatSoftvallyDiscountBadge,
  getSoftvallyAnnouncementText,
  getSoftvallyApprovedReviews,
  getSoftvallyCategoryCarousels,
  getSoftvallyHeroSlides,
  getSoftvallyLiveHeroSlides,
  getSoftvallyMidBanner,
  getSoftvallyPromoCards,
  getSoftvallyPromoPair,
  getSoftvallyRailProducts,
  getSoftvallyTrendingProducts,
  getSoftvallyVisibleCategories,
  isSoftvallyOutOfStock,
  isTestProofProduct,
  productNeedsVariantChoice,
} from '../src/components/templates/softvally/softvallyHelpers.ts';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

// 1. Recommended colours & legacy leak repair (rose #BE3E6D, dark maroon #20151C, rose announcement bar)
assert.equal(TEMPLATE_RECOMMENDED_DEFAULTS.softvally.colors.primary, '#BE3E6D');
assert.equal(TEMPLATE_RECOMMENDED_DEFAULTS.softvally.colors.accent, '#BE3E6D');
assert.equal(TEMPLATE_RECOMMENDED_DEFAULTS.softvally.colors.background, '#FFF7F9');
assert.equal(TEMPLATE_RECOMMENDED_DEFAULTS.softvally.colors.headerBg, '#FFFBFD');
assert.equal(TEMPLATE_RECOMMENDED_DEFAULTS.softvally.colors.footerBg, '#20151C');
assert.equal(TEMPLATE_RECOMMENDED_DEFAULTS.softvally.announcementBg, '#BE3E6D');

const repaired = resolveSingleTemplateConfig(
  {
    storefrontTemplateSettings: {
      softvally: {
        templateId: 'softvally',
        colors: {
          primary: '#F2A007',
          accent: '#F2A007',
          background: '#FFF7F9',
          headerBg: '#FFFFFF',
          footerBg: '#FFFFFF',
        },
        announcement: { enabled: true, text: 'COD available', bgColor: '#6E2642' },
        banner: { heroBanners: [], promoGridEnabled: true },
        sectionOrder: [],
      },
    },
  },
  'softvally'
);
assert.equal(repaired.colors.primary, '#BE3E6D');
assert.equal(repaired.colors.accent, '#BE3E6D');
assert.equal(repaired.colors.headerBg, '#FFFBFD');
assert.equal(repaired.colors.footerBg, '#20151C');
assert.equal(repaired.announcement?.bgColor, '#BE3E6D');

// Promo sits directly beneath Categories in default section order
assert.equal(DEFAULT_TEMPLATE_HOME_SECTIONS[0]?.id, 'categories');
assert.equal(DEFAULT_TEMPLATE_HOME_SECTIONS[1]?.id, 'promo_strip');

// 2. Discount badge math strictly from price vs originalPrice
assert.equal(computeSoftvallyDiscountPercent(800, 1000), 20);
assert.equal(formatSoftvallyDiscountBadge(800, 1000), '-20%');
assert.equal(computeSoftvallyDiscountPercent(1000, 1000), null);
assert.equal(formatSoftvallyDiscountBadge(1000, 1000), null);
assert.equal(computeSoftvallyDiscountPercent(1000, 800), null);
assert.equal(formatSoftvallyDiscountBadge(1000, 0), null);

// 3. Stock & variant helpers
assert.equal(isSoftvallyOutOfStock({ stock: 0 }), false);
assert.equal(isSoftvallyOutOfStock({ stock: 25, manualOutOfStock: false }), false);
assert.equal(isSoftvallyOutOfStock({ stock: 25, manualOutOfStock: true }), true);
assert.equal(isSoftvallyOutOfStock({ stockStatus: 'out_of_stock' }), true);
assert.equal(productNeedsVariantChoice({}), false);
assert.equal(productNeedsVariantChoice({ sizes: ['M', 'L'] }), true);
assert.equal(productNeedsVariantChoice({ colors: [{ name: 'Rose', hex: '#BE3E6D' }, { name: 'Cream', hex: '#FFF7F9' }] as any }), true);

// 4. TEST-PROOF filtering & empty categories hidden
const sampleProducts = [
  {
    id: 'p1',
    name: 'Silk Kurti',
    banglaName: 'সিল্ক কুর্তি',
    category: 'Fashion',
    price: 1200,
    originalPrice: 1500,
    stock: 10,
    images: ['https://example.com/kurti.jpg'],
    status: 'published',
    isTrending: true,
    isNew: true,
    createdAt: '2026-10-01T00:00:00Z',
  },
  {
    id: 'p2',
    name: 'Cotton Saree',
    banglaName: 'কটন শাড়ি',
    category: 'Saree',
    price: 1800,
    originalPrice: 1800,
    stock: 5,
    images: ['https://example.com/saree.jpg'],
    status: 'published',
    isBestSeller: true,
    createdAt: '2026-10-05T00:00:00Z',
  },
  {
    id: 'p-test',
    name: 'TEST-PROOF Product',
    sku: 'TEST-PROOF-01',
    category: 'Fashion',
    price: 10,
    stock: 99,
    images: ['https://example.com/test.jpg'],
    status: 'published',
  },
  {
    id: 'p-draft',
    name: 'Draft Item',
    category: 'EmptyCat',
    price: 500,
    originalPrice: 700,
    stock: 10,
    images: [],
    status: 'draft',
  },
] as unknown as Product[];

assert.equal(isTestProofProduct(sampleProducts[2]), true);
assert.equal(isTestProofProduct(sampleProducts[0]), false);
assert.equal(filterSoftvallyProducts(sampleProducts).length, 2);

const sampleCategories = [
  { id: 'c1', name: 'Fashion', banglaName: 'ফ্যাশন', slug: 'fashion', icon: '', itemCount: 1, priority: 1 },
  { id: 'c2', name: 'EmptyCat', banglaName: 'খালি', slug: 'empty', icon: '', itemCount: 0, priority: 2 },
  { id: 'c3', name: 'Saree', banglaName: 'শাড়ি', slug: 'saree', icon: '', itemCount: 1, priority: 3, hidden: false },
  { id: 'c4', name: 'Hidden', banglaName: 'গোপন', slug: 'hidden', icon: '', itemCount: 1, priority: 0, hidden: true },
] as unknown as Category[];

const visibleCats = getSoftvallyVisibleCategories(sampleCategories, sampleProducts);
assert.deepEqual(
  visibleCats.map((c) => c.name),
  ['Fashion', 'Saree']
);
assert.equal(visibleCats[0]?.image, 'https://example.com/kurti.jpg');

// 5. Trending (incl. sale filter), arrivals, category carousels & mid banner
assert.equal(getSoftvallyTrendingProducts(sampleProducts, 'all')[0]?.id, 'p1');
assert.equal(getSoftvallyTrendingProducts(sampleProducts, 'Saree').length, 1);
assert.equal(getSoftvallyTrendingProducts(sampleProducts, 'sale').length, 1);
assert.equal(getSoftvallyRailProducts(sampleProducts, 'bestsellers')[0]?.id, 'p2');
assert.equal(getSoftvallyRailProducts(sampleProducts, 'new')[0]?.id, 'p1');

const carousels = getSoftvallyCategoryCarousels(sampleCategories, sampleProducts);
assert.equal(carousels.length, 2);
assert.ok(getSoftvallyMidBanner({ siteName: 'KenaX BD' }, sampleProducts, sampleCategories));

// 6. Real approved reviews only (hide when none)
assert.equal(getSoftvallyApprovedReviews([]).length, 0);
const sampleReviews = [
  { id: 'r1', productId: 'p1', customerName: 'Nadia', rating: 5, comment: 'দারুণ কাপড়!', verifiedPurchase: true, status: 'approved', createdAt: '2026-10-02T00:00:00Z' },
  { id: 'r2', productId: 'p1', customerName: 'Demo', rating: 5, comment: 'Fake', verifiedPurchase: false, status: 'approved', isDemo: true, createdAt: '2026-10-03T00:00:00Z' },
  { id: 'r3', productId: 'p1', customerName: 'Pending', rating: 4, comment: 'Pending', verifiedPurchase: false, status: 'pending', createdAt: '2026-10-04T00:00:00Z' },
] as unknown as Review[];
const approved = getSoftvallyApprovedReviews(sampleReviews);
assert.equal(approved.length, 1);
assert.equal(approved[0]?.id, 'r1');

// 7. Live hero slides, 2-card promo pair with image fallbacks & announcement text
const heroSlides = getSoftvallyHeroSlides({
  heroBanners: [
    { id: 'h1', badge: '', title: 'Festive', subtitle: 'Now', buttonText: 'Shop', image: 'https://example.com/hero.jpg', enabled: true },
    { id: 'h2', badge: '', title: 'Off', subtitle: '', buttonText: '', image: 'https://example.com/hero2.jpg', enabled: false },
  ],
});
assert.equal(heroSlides.length, 1);
assert.equal(heroSlides[0]?.id, 'h1');

const liveSlides = getSoftvallyLiveHeroSlides(
  { siteName: 'KenaX BD', heroBanners: [] },
  sampleProducts,
  sampleCategories
);
assert.ok(liveSlides.length >= 1);
assert.equal(liveSlides[0]?.chipTopSubtitle?.includes('20%'), true);

const promoCards = getSoftvallyPromoCards({
  promoGrid: {
    enabled: true,
    banners: [{ id: 'pb1', title: 'Eid Offer', backgroundImage: 'https://example.com/p.jpg', enabled: true }],
  },
});
assert.equal(promoCards.length, 1);

const promoPair = getSoftvallyPromoPair({}, sampleProducts, sampleCategories);
assert.equal(promoPair.length, 2);
assert.ok(promoPair.every((card) => Boolean(card.image)));

assert.equal(getSoftvallyAnnouncementText({ freeDeliveryThreshold: 1500 }).includes('1,500'), true);

// 8. Static integrity checks on Softvally components & App wiring
assert.equal(XADIK_CREDIT_URL, 'https://xadik-bd.web.app');

const footerSrc = read('src/components/templates/softvally/SoftvallyFooter.tsx');
assert.ok(footerSrc.includes('lg:grid-cols-5'));
assert.ok(footerSrc.includes('softvally-payment-badges'));
assert.ok(footerSrc.includes('bKash'));
assert.ok(footerSrc.includes('Developed by'));
assert.ok(footerSrc.includes('XADIK_CREDIT_URL'));
assert.ok(footerSrc.includes('target="_blank"'));
assert.ok(footerSrc.includes('rel="noopener noreferrer"'));
assert.ok(!footerSrc.includes('softvally.ecomizar.com'));

const homeSrc = read('src/components/templates/softvally/SoftvallyHome.tsx');
assert.ok(!homeSrc.includes('softvally.ecomizar.com'));
assert.ok(homeSrc.includes('lg:grid-cols-5'));
assert.ok(homeSrc.includes('softvally-mid-banner'));
assert.ok(homeSrc.includes('softvally-scroll-top'));
assert.ok(homeSrc.includes('filterSoftvallyProducts'));
assert.ok(homeSrc.includes('approvedReviews.length === 0'));
assert.ok(homeSrc.includes('/api/newsletter/subscribe'));
assert.ok(homeSrc.includes('saveNewsletterSubscriber'));

const cardSrc = read('src/components/templates/softvally/SoftvallyProductCard.tsx');
assert.ok(!cardSrc.includes('ইন স্টক')); // Prompt 44 item 7: NO stock line on card!
assert.ok(!cardSrc.includes('product.stock')); // Never leak raw numeric stock count!
assert.ok(cardSrc.includes('softvally-buynow-btn'));
assert.ok(cardSrc.includes('productNeedsVariantChoice'));
assert.ok(!cardSrc.includes('কার্টে যোগ করুন')); // Single round Buy Now button only

const headerSrc = read('src/components/templates/softvally/SoftvallyHeader.tsx');
assert.ok(headerSrc.includes('KenaXLogo'));
assert.ok(headerSrc.includes('IS_TEST_ENV'));
assert.ok(headerSrc.includes('softvally-nav-sale'));
assert.ok(headerSrc.includes('softvally-header-cart-badge'));
assert.ok(headerSrc.includes('#BE3E6D'));

const appSrc = read('src/App.tsx');
assert.ok(appSrc.includes('isSoftvallyTemplate'));
assert.ok(appSrc.includes('!isSoftvallyTemplate && storefrontBrandCss'));
assert.ok(appSrc.includes('SoftvallyHeader'));
assert.ok(appSrc.includes('SoftvallyHome'));
assert.ok(appSrc.includes('SoftvallyFooter'));
assert.ok(appSrc.includes('SoftvallyBottomNav'));
assert.ok(appSrc.includes("currentView !== 'checkout' && currentView !== 'order-success' && !isCheckoutOpen"));

console.log('✅ softvally-template-storefront tests passed!');
