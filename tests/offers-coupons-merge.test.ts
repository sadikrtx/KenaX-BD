import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_COUPONS } from '../src/data/initialSettings.ts';
import { DEFAULT_OFFER_POPUP_SETTINGS, DEFAULT_OFFER_SLIDES, type Coupon } from '../src/types/index.ts';
import { ADMIN_NAV_SECTION_DEFS } from '../src/utils/adminTabCatalog.ts';
import { findSectionKeyForTab, isSidebarItemActive } from '../src/utils/adminSidebarNav.ts';
import {
  MERGED_OFFERS_COUPONS_TAB_ID,
  isMergedOffersCouponsTab,
  isOffersCouponsSubTabAllowed,
  resolveAllowedOffersCouponsSubTab,
  resolveOffersCouponsPermissions,
  resolveOffersCouponsSubTabFromRoute,
} from '../src/utils/offersCouponsHub.ts';
import {
  buildFreeDeliveryHighlightText,
  createBlankOfferSlide,
  formatCouponAutoDiscountNoteBn,
  getCouponPickerStatusMeta,
  isCouponSelectableForPopup,
  validateOfferSlideBeforeSave,
} from '../src/utils/offerPopupHelpers.ts';

console.log('Running Merged অফার ও কুপন + Popup Editor Rebuild Verification Suite...');

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

// 1. Data Preservation: All 3 slides + all 3 coupons + timing settings untouched
assert.equal(DEFAULT_OFFER_SLIDES.length, 3);
assert.equal(DEFAULT_OFFER_SLIDES[0].couponCode, 'OFFER50');
assert.equal(DEFAULT_OFFER_SLIDES[0].couponDiscountText, '৫০% পর্যন্ত ছাড়');
assert.equal(DEFAULT_OFFER_POPUP_SETTINGS.enabled, true);
assert.equal(DEFAULT_OFFER_POPUP_SETTINGS.delaySeconds, 2.5);
assert.equal(DEFAULT_OFFER_POPUP_SETTINGS.autoSlideInterval, 4.5);
assert.deepEqual(
  INITIAL_COUPONS.map((c) => c.code),
  ['KENAX10', 'WELCOME100', 'EID500']
);

// 2. PART 1 — Single merged sidebar entry "অফার ও কুপন" in পণ্য ও ক্যাটালগ ('catalog')
const catalogSection = ADMIN_NAV_SECTION_DEFS.find((s) => s.key === 'catalog');
assert.ok(catalogSection, 'catalog section must exist');
assert.equal(
  catalogSection.items.some((i) => i.id === ('coupons' as any) || i.id === ('get-offers' as any)),
  false,
  'Legacy coupons and get-offers sidebar entries must be removed from পণ্য ও ক্যাটালগ'
);
const mergedItem = catalogSection.items.find((i) => i.id === MERGED_OFFERS_COUPONS_TAB_ID);
assert.ok(mergedItem, 'Merged offers-coupons item must exist in পণ্য ও ক্যাটালগ');
assert.equal(mergedItem.labelBn, 'অফার ও কুপন');

// Verify standalone sales-pop is removed from all sidebar groups and merged into offers-coupons
assert.equal(
  ADMIN_NAV_SECTION_DEFS.some((s) => s.items.some((i) => i.id === ('sales-pop' as any))),
  false,
  'Legacy standalone sales-pop sidebar item must be removed from sidebar catalog'
);

// Active state & section mapping for legacy routes
assert.equal(isMergedOffersCouponsTab('offers-coupons'), true);
assert.equal(isMergedOffersCouponsTab('coupons'), true);
assert.equal(isMergedOffersCouponsTab('get-offers'), true);
assert.equal(isMergedOffersCouponsTab('sales-pop'), true);
assert.equal(isSidebarItemActive('offers-coupons', 'get-offers'), true);
assert.equal(isSidebarItemActive('offers-coupons', 'coupons'), true);
assert.equal(isSidebarItemActive('offers-coupons', 'sales-pop'), true);
assert.equal(
  findSectionKeyForTab(
    ADMIN_NAV_SECTION_DEFS.map((s) => ({
      key: s.key,
      title: s.titleBn,
      items: s.items.map((it) => ({ ...it, label: it.labelBn })),
    })),
    'coupons'
  ),
  'catalog'
);

// Sub-tab resolution from routes
assert.equal(resolveOffersCouponsSubTabFromRoute('offers-coupons'), 'slides');
assert.equal(resolveOffersCouponsSubTabFromRoute('offers-coupons', 'coupons'), 'coupons');
assert.equal(resolveOffersCouponsSubTabFromRoute('offers-coupons', 'sales-pop'), 'sales-pop');
assert.equal(resolveOffersCouponsSubTabFromRoute('get-offers'), 'slides');
assert.equal(resolveOffersCouponsSubTabFromRoute('coupons'), 'coupons');
assert.equal(resolveOffersCouponsSubTabFromRoute('sales-pop'), 'sales-pop');

// 3. Permissions Matrix (per sub-tab)
const superPerms = resolveOffersCouponsPermissions('super_admin', []);
assert.equal(superPerms.canViewMergedTab, true);
assert.equal(superPerms.canViewPopupSlides, true);
assert.equal(superPerms.canViewCoupons, true);
assert.equal(superPerms.canViewSalesPop, true);

const popupOnlyPerms = resolveOffersCouponsPermissions('staff', ['offer_popup.view']);
assert.equal(popupOnlyPerms.canViewMergedTab, true);
assert.equal(popupOnlyPerms.canViewPopupSlides, true);
assert.equal(popupOnlyPerms.canViewCoupons, false);
assert.equal(isOffersCouponsSubTabAllowed('coupons', popupOnlyPerms), false);
assert.equal(resolveAllowedOffersCouponsSubTab('coupons', popupOnlyPerms), 'slides');

const noPerms = resolveOffersCouponsPermissions('staff', ['orders.view']);
assert.equal(noPerms.canViewMergedTab, false);
assert.equal(resolveAllowedOffersCouponsSubTab('slides', noPerms), null);

// 4. PART 4 — Blank new slide starts completely empty (nothing pre-loaded from Slide #1)
const blank = createBlankOfferSlide('slide_test');
assert.equal(blank.title, '');
assert.equal(blank.subtitle, '');
assert.equal(blank.badgeText, '');
assert.equal(blank.imageUrl, '');
assert.equal(blank.couponCode, '');
assert.equal(blank.highlightType, 'none');

// 5. PART 5 — Coupon Picker: only সক্রিয় selectable, expired/disabled blocked, auto-note formatted, OFFER50 blocked on save
const nowMs = Date.parse('2026-11-28T12:00:00Z');
const activeCoupon = INITIAL_COUPONS[0]; // KENAX10 (10%)
const fixedCoupon = INITIAL_COUPONS[1]; // WELCOME100 (৳100)
const expiredCoupon: Coupon = {
  ...activeCoupon,
  id: 'cpn-exp',
  code: 'OLD20',
  expiryDate: '2026-01-01',
  validUntil: '2026-01-01',
  isActive: true,
};
const disabledCoupon: Coupon = {
  ...activeCoupon,
  id: 'cpn-dis',
  code: 'PAUSED10',
  isActive: false,
};

assert.equal(isCouponSelectableForPopup(activeCoupon, nowMs), true);
assert.equal(getCouponPickerStatusMeta(activeCoupon, nowMs).labelBn, 'সক্রিয়');
assert.equal(isCouponSelectableForPopup(expiredCoupon, nowMs), false);
assert.equal(getCouponPickerStatusMeta(expiredCoupon, nowMs).labelBn, 'মেয়াদোত্তীর্ণ');
assert.equal(isCouponSelectableForPopup(disabledCoupon, nowMs), false);
assert.equal(getCouponPickerStatusMeta(disabledCoupon, nowMs).labelBn, 'নিষ্ক্রিয়');

assert.equal(formatCouponAutoDiscountNoteBn(activeCoupon), '১০% ছাড়');
assert.equal(formatCouponAutoDiscountNoteBn(fixedCoupon), '৳১০০ ফ্ল্যাট ছাড়');

// Slide #1 (`OFFER50`) must fail validation until a real active coupon is selected or OFFER50 is created
const slide1Validation = validateOfferSlideBeforeSave(
  DEFAULT_OFFER_SLIDES[0],
  INITIAL_COUPONS,
  nowMs
);
assert.equal(slide1Validation.valid, false);
assert.equal(slide1Validation.errorBn, 'কুপনটি তালিকায় নেই');

// Selecting a real active coupon (KENAX10) makes save valid
const validSlideValidation = validateOfferSlideBeforeSave(
  { ...DEFAULT_OFFER_SLIDES[0], couponCode: 'KENAX10' },
  INITIAL_COUPONS,
  nowMs
);
assert.equal(validSlideValidation.valid, true);

// Changing offer type away from coupon (e.g. countdown) also makes save valid
const countdownValidation = validateOfferSlideBeforeSave(
  { ...DEFAULT_OFFER_SLIDES[0], highlightType: 'countdown' },
  INITIAL_COUPONS,
  nowMs
);
assert.equal(countdownValidation.valid, true);

// 6. PART 6 — Free-delivery strictly uses entered fields (never invents default conditions)
assert.equal(
  buildFreeDeliveryHighlightText(
    { ...createBlankOfferSlide('fd1'), highlightType: 'free_delivery' },
    true
  ),
  'ফ্রি ডেলিভারি',
  'Empty free-delivery inputs must NOT invent a default condition line'
);
assert.equal(
  buildFreeDeliveryHighlightText(
    {
      ...createBlankOfferSlide('fd2'),
      highlightType: 'free_delivery',
      freeDeliveryMinOrder: 1000,
      freeDeliveryTerms: 'শুধু ঢাকার ভেতরে প্রযোজ্য',
    },
    true
  ),
  'সর্বনিম্ন অর্ডার ৳১০০০ • শুধু ঢাকার ভেতরে প্রযোজ্য'
);

// 7. Source Structure Checks across Hub, Editor, Modal, and Portal
const hubSrc = read('src/components/admin/AdminOffersCouponsHub.tsx');
const editorSrc = read('src/components/admin/AdminOfferPopupManager.tsx');
const portalSrc = read('src/components/AdminPortal.tsx');

assert.ok(hubSrc.includes('পপআপ স্লাইড'), 'Hub must render পপআপ স্লাইড sub-tab');
assert.ok(hubSrc.includes('কুপনসমূহ'), 'Hub must render কুপনসমূহ sub-tab');
assert.ok(hubSrc.includes('ক্রয় নোটিফিকেশন'), 'Hub must render ক্রয় নোটিফিকেশন sub-tab');
assert.ok(hubSrc.includes('data-testid="offers-coupons-subtab-sales-pop"'), 'Hub must expose sales-pop sub-tab testid');
assert.ok(hubSrc.includes('অফার ও কুপন'), 'Hub must display unified title অফার ও কুপন');

assert.ok(
  editorSrc.includes('useState<OfferSlideItem | null>(null)'),
  'Editor must start closed (editorDraft === null) by default'
);
assert.ok(editorSrc.includes('← তালিকায় ফিরুন'), 'Focused editor must have back control');
assert.ok(editorSrc.includes('data-testid="slide-editor-save"'), 'Focused editor must have save footer action');
assert.ok(editorSrc.includes('data-testid="offer-slide-coupon-picker"'), 'Editor must use real Coupon Picker');
assert.ok(editorSrc.includes('CouponFormModal'), 'Picker shortcut must open CouponFormModal');
assert.ok(editorSrc.includes('compressMidPromoImageFile'), 'Device upload must compress image');
assert.ok(editorSrc.includes('saveOriginalImageMedia'), 'Device upload must persist to media store');
assert.ok(editorSrc.includes('badge-char-count'), 'Live character count for badge');
assert.ok(editorSrc.includes('title-char-count'), 'Live character count for title');
assert.ok(editorSrc.includes('subtitle-char-count'), 'Live character count for subtitle');
assert.equal(
  editorSrc.includes('window.confirm') || editorSrc.includes('window.alert'),
  false,
  'AdminOfferPopupManager must use clean in-app confirm dialogs instead of window.alert/confirm'
);
assert.ok(portalSrc.includes('AdminOffersCouponsHub'), 'AdminPortal must render AdminOffersCouponsHub');

console.log('✓ All Merged অফার ও কুপন + Popup Editor Rebuild assertions passed!');
