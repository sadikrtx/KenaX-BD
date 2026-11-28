import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_OFFER_POPUP_SETTINGS,
  DEFAULT_OFFER_SLIDES,
  OfferSlideItem,
  Product,
  Coupon,
} from '../src/types';
import {
  getSlideLifecycleStatus,
  filterActiveStorefrontSlides,
  isPopupExcludedView,
  computeMaxStoreDiscountPercent,
  extractClaimedDiscountPercent,
  isCouponRegisteredInStore,
  isExternalImageUrl,
  getEffectivePopupFrequency,
  getEffectivePopupTrigger,
} from '../src/utils/offerPopupHelpers';

console.log('Running Special Offers & Popup Rebuild + Addendum (P) Verification Suite...');

// 1. Data Safety: All 3 existing slides and stored settings preserved untouched
assert.equal(DEFAULT_OFFER_POPUP_SETTINGS.enabled, true, 'Master toggle must remain ON (true)');
assert.equal(DEFAULT_OFFER_POPUP_SETTINGS.delaySeconds, 2.5, 'Delay must remain 2.5s');
assert.equal(DEFAULT_OFFER_POPUP_SETTINGS.autoSlideInterval, 4.5, 'Rotation must remain 4.5s');
assert.equal(DEFAULT_OFFER_SLIDES.length, 3, 'All 3 owner slides must be preserved');
assert.equal(DEFAULT_OFFER_SLIDES[0].couponCode, 'OFFER50', 'Slide 1 couponCode OFFER50 preserved');
assert.equal(DEFAULT_OFFER_SLIDES[0].couponDiscountText, '৫০% পর্যন্ত ছাড়', 'Slide 1 discount text preserved');
assert.equal(DEFAULT_OFFER_SLIDES[1].highlightType, 'countdown', 'Slide 2 countdown highlight preserved');
assert.equal(DEFAULT_OFFER_SLIDES[2].highlightType, 'free_delivery', 'Slide 3 free_delivery highlight preserved');

// 2. Slide Lifecycle Status (সক্রিয় / নির্ধারিত / মেয়াদোত্তীর্ণ / বন্ধ)
const nowMs = Date.parse('2026-11-24T12:00:00Z');
const activeSlide: OfferSlideItem = { ...DEFAULT_OFFER_SLIDES[0], enabled: true };
assert.equal(getSlideLifecycleStatus(activeSlide, nowMs).status, 'active');
assert.equal(getSlideLifecycleStatus(activeSlide, nowMs).labelBn, 'সক্রিয়');

const disabledSlide: OfferSlideItem = { ...DEFAULT_OFFER_SLIDES[0], enabled: false };
assert.equal(getSlideLifecycleStatus(disabledSlide, nowMs).status, 'disabled');
assert.equal(getSlideLifecycleStatus(disabledSlide, nowMs).labelBn, 'বন্ধ');

const scheduledSlide: OfferSlideItem = {
  ...DEFAULT_OFFER_SLIDES[0],
  enabled: true,
  startDate: '2026-12-01T00:00:00Z',
};
assert.equal(getSlideLifecycleStatus(scheduledSlide, nowMs).status, 'scheduled');
assert.equal(getSlideLifecycleStatus(scheduledSlide, nowMs).labelBn, 'নির্ধারিত');

const expiredSlide: OfferSlideItem = {
  ...DEFAULT_OFFER_SLIDES[0],
  enabled: true,
  endDate: '2026-11-01T00:00:00Z',
};
assert.equal(getSlideLifecycleStatus(expiredSlide, nowMs).status, 'expired');
assert.equal(getSlideLifecycleStatus(expiredSlide, nowMs).labelBn, 'মেয়াদোত্তীর্ণ');

// 3. P3 Page Targeting & Cart/Checkout Exclusion
assert.equal(isPopupExcludedView('checkout', false, false), true, 'Checkout view excluded');
assert.equal(isPopupExcludedView('order-success', false, false), true, 'Order success view excluded');
assert.equal(isPopupExcludedView('home', true, false), true, 'Open cart drawer excluded');
assert.equal(isPopupExcludedView('home', false, true), true, 'Open checkout modal excluded');
assert.equal(isPopupExcludedView('home', false, false), false, 'Home view allowed');

const targetedSlides: OfferSlideItem[] = [
  { ...DEFAULT_OFFER_SLIDES[0], id: 's_all', pageTarget: 'all' },
  { ...DEFAULT_OFFER_SLIDES[1], id: 's_home', pageTarget: 'home' },
  { ...DEFAULT_OFFER_SLIDES[2], id: 's_shop', pageTarget: 'shop' },
  {
    ...DEFAULT_OFFER_SLIDES[0],
    id: 's_prod',
    pageTarget: 'specific_product',
    actionTarget: 'prod_123',
  },
];

const homeVisible = filterActiveStorefrontSlides(targetedSlides, 'home', undefined, nowMs);
assert.deepEqual(
  homeVisible.map((s) => s.id),
  ['s_all', 's_home'],
  'Home page shows only all + home slides'
);

const shopVisible = filterActiveStorefrontSlides(targetedSlides, 'shop', undefined, nowMs);
assert.deepEqual(
  shopVisible.map((s) => s.id),
  ['s_all', 's_shop'],
  'Shop page shows only all + shop slides'
);

const prodVisible = filterActiveStorefrontSlides(targetedSlides, 'product', 'prod_123', nowMs);
assert.deepEqual(
  prodVisible.map((s) => s.id),
  ['s_all', 's_prod'],
  'Specific product page shows all + matching product slide'
);

// 4. Live Validation Helpers (Coupon registration, Discount-% comparison, External image warning)
const mockProducts: Product[] = [
  {
    id: 'p1',
    name: 'Test Panjabi',
    price: 1700,
    originalPrice: 2000, // 15% discount
    category: 'Clothing',
    images: ['/local/img.jpg'],
    description: '',
    stock: 10,
    rating: 5,
    reviewsCount: 1,
  },
];
assert.equal(computeMaxStoreDiscountPercent(mockProducts), 15, 'Max store discount should be 15%');
assert.equal(
  extractClaimedDiscountPercent('৫০% পর্যন্ত ছাড়'),
  50,
  'Extracts 50% from Bangla text ৫০% পর্যন্ত ছাড়'
);

const mockCoupons: Coupon[] = [
  {
    id: 'c1',
    code: 'WELCOME10',
    discountType: 'percentage',
    discountValue: 10,
    minSpend: 500,
    expiryDate: '2027-01-01',
    usageLimit: 100,
    usedCount: 0,
    isActive: true,
  },
];
assert.equal(
  isCouponRegisteredInStore('OFFER50', mockCoupons),
  false,
  'OFFER50 is flagged as not in coupon list'
);
assert.equal(
  isCouponRegisteredInStore('WELCOME10', mockCoupons),
  true,
  'WELCOME10 is found in coupon list'
);
assert.equal(
  isExternalImageUrl(DEFAULT_OFFER_SLIDES[0].imageUrl),
  true,
  'Unsplash URL is flagged as external hotlink'
);
assert.equal(
  isExternalImageUrl('data:image/png;base64,iVBORw0KGgo='),
  false,
  'Uploaded data URL is not flagged as external'
);

// 5. P2 Trigger & Frequency Defaults
assert.equal(getEffectivePopupTrigger(DEFAULT_OFFER_POPUP_SETTINGS), 'delay');
assert.equal(getEffectivePopupFrequency(DEFAULT_OFFER_POPUP_SETTINGS), 'once_per_session');

// 6. Component Source Verification (No "গেট অফারস", No "৪.৫ সেকেন্ড পর পর", 1:1 shared OfferPopupSlideCard)
const adminSrc = fs.readFileSync(
  path.resolve('src/components/admin/AdminOfferPopupManager.tsx'),
  'utf8'
);
const modalSrc = fs.readFileSync(
  path.resolve('src/components/OfferPopupModal.tsx'),
  'utf8'
);
const headerSrc = fs.readFileSync(
  path.resolve('src/components/admin/AdminHeader.tsx'),
  'utf8'
);

assert.equal(adminSrc.includes('গেট অফারস'), false, 'Admin page must not contain গেট অফারস');
assert.equal(adminSrc.includes('Get Offers'), false, 'Admin page must not contain Get Offers');
assert.equal(adminSrc.includes('স্পেশাল অফার ও পপআপ'), false, 'Double naming স্পেশাল অফার ও পপআপ must be gone');
assert.equal(headerSrc.includes('Get Offers'), false, 'AdminHeader must not contain Get Offers');
assert.equal(headerSrc.includes('অফার ও কুপন'), true, 'AdminHeader must display unified title অফার ও কুপন');
assert.equal(adminSrc.includes('পর পর'), false, 'Admin page must not contain doubled পর পর');
assert.equal(adminSrc.includes('প্রতি ৪.৫ সেকেন্ডে'), true, 'Admin page uses প্রতি ৪.৫ সেকেন্ডে');
assert.equal(adminSrc.includes('কুপনটি তালিকায় নেই'), true, 'Unregistered coupon warning present');
assert.equal(adminSrc.includes('এই স্লাইডটি সক্রিয়'), false, 'Duplicate active checkbox inside editor must be removed');
assert.equal(
  adminSrc.includes('বাইরের ছবির লিংক — সাইট বন্ধ হলে পপআপে ছবি আসবে না'),
  true,
  'External image inline warning present'
);
assert.equal(
  adminSrc.includes('শেষ তারিখ নেই — কাউন্টডাউনটি ঘুরে ঘুরে চলবে'),
  true,
  'Countdown no-end-date inline warning present'
);
assert.equal(
  adminSrc.includes('OfferPopupSlideCard'),
  true,
  'Admin Live Preview renders the exact shared OfferPopupSlideCard component'
);
assert.equal(
  modalSrc.includes('আর দেখাবেন না'),
  true,
  'Storefront popup includes P4 আর দেখাবেন না link'
);
assert.equal(
  modalSrc.includes('পরে দেখবো'),
  true,
  'Storefront popup includes পরে দেখবো link'
);
assert.equal(
  modalSrc.includes('hidden md:flex'),
  false,
  'Mobile CTA must NOT be hidden via hidden md:flex'
);
assert.equal(
  modalSrc.includes('!isMobileStack'),
  false,
  'Mobile CTA must NOT be skipped when forceLayout is mobile'
);
assert.equal(
  modalSrc.includes('data-testid="offer-popup-cta-button"'),
  true,
  'Storefront and preview popup always render CTA button'
);

console.log('All Special Offers & Popup Rebuild + Addendum (P) checks PASSED!');

