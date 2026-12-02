import type {
  DeliveryZoneItem,
  IncompleteOrderProgressStage,
  IncompleteOrderRecord,
  LandingPageRecord,
  LandingPageSectionKey,
  LandingPageStandaloneProduct,
  LandingPageTemplateId,
  LandingPageTrustFactId,
  Order,
  Product,
  SiteSettings,
  StorePolicy,
} from '../types/index.ts';
import { getConfiguredDeliveryZones } from '../utils/deliveryZoneHelper.ts';
import { getStorefrontFooterPolicies } from '../utils/policyRichTextEngine.ts';
import { normalizeBDPhoneNumber } from '../utils/phoneUtils.ts';
import type { GatedTabsSnapshot } from './integrationsApiClient.ts';
import { isIncompleteOrderExpired } from './landingPageRouteUtils.ts';
import {
  getCheckoutEligibleGateways,
  resolveEffectivePaymentGateways,
  type EffectivePaymentGatewayConfig,
  type PayVerifyPublicSyncState,
} from '../utils/payverifySyncHelper.ts';
import { resolveSurfacePaymentOptions } from '../utils/paymentOptionsMaster.ts';
import { DEFAULT_PAYMENT_GATEWAYS } from '../data/initialSettings.ts';

/**
 * Legacy per-product Landing Page fields retired in the 2026-11-23 Dedicated Landing Pages Rebuild.
 * Existing stored product and order documents are NEVER destructively mutated; the app simply stops
 * auto-listing products from `product.landingPage` and uses `/landingPages/{pageId}` instead.
 */
export const RETIRED_PRODUCT_LANDING_PAGE_FIELDS: readonly string[] = [
  'product.landingPage.enabled',
  'product.landingPage.slug',
  'product.landingPage.headline',
  'product.landingPage.subHeadline',
  'product.landingPage.accentColor',
  'product.landingPage.topBannerText',
  'product.landingPage.topBadgeText',
  'product.landingPage.showCountdown',
  'product.landingPage.countdownHours',
  'product.landingPage.countdownEndDate',
  'product.landingPage.countdownTitle',
  'product.landingPage.countdownSubtitle',
  'product.landingPage.priceSectionTitle',
  'product.landingPage.stockStatusText',
  'product.landingPage.savingsBadgeText',
  'product.landingPage.colorSelectLabel',
  'product.landingPage.variantSelectLabel',
  'product.landingPage.customColors',
  'product.landingPage.descriptionSectionTitle',
  'product.landingPage.descriptionSectionSubtitle',
  'product.landingPage.customDescription',
  'product.landingPage.showProductOverview',
  'product.landingPage.videoUrl',
  'product.landingPage.videoTitle',
  'product.landingPage.videoSubtitle',
  'product.landingPage.videoAspectRatio',
  'product.landingPage.galleryImages',
  'product.landingPage.showFeatures',
  'product.landingPage.featuresSectionTitle',
  'product.landingPage.featuresSectionSubtitle',
  'product.landingPage.features',
  'product.landingPage.whyUsSectionTitle',
  'product.landingPage.whyUsSectionSubtitle',
  'product.landingPage.whyChooseUs',
  'product.landingPage.badges',
  'product.landingPage.customTrustBadges',
  'product.landingPage.reviewsSectionTitle',
  'product.landingPage.reviewsSectionSubtitle',
  'product.landingPage.customReviews',
  'product.landingPage.customOrderTitle',
  'product.landingPage.customOrderSubtitle',
  'product.landingPage.orderFormBadgeText',
  'product.landingPage.step1Title',
  'product.landingPage.step2Title',
  'product.landingPage.step3Title',
  'product.landingPage.insideDhakaLabel',
  'product.landingPage.outsideDhakaLabel',
  'product.landingPage.nameInputLabel',
  'product.landingPage.nameInputPlaceholder',
  'product.landingPage.phoneInputLabel',
  'product.landingPage.phoneInputPlaceholder',
  'product.landingPage.addressInputLabel',
  'product.landingPage.addressInputPlaceholder',
  'product.landingPage.noteInputLabel',
  'product.landingPage.noteInputPlaceholder',
  'product.landingPage.customButtonText',
  'product.landingPage.orderSecurityNotice',
  'product.landingPage.orderSuccessTitle',
  'product.landingPage.orderSuccessSubtitle',
  'product.landingPage.freeDeliveryNote',
  'product.landingPage.showSimilarProducts',
  'product.landingPage.similarSectionTitle',
  'product.landingPage.similarSectionSubtitle',
  'product.landingPage.similarProductIds',
  'product.landingPage.guaranteeText',
  'product.landingPage.stickyBarButtonText',
  'product.landingPage.stickyBarSubtext',
  'product.landingPage.deliveryInsideDhakaFee',
  'product.landingPage.deliveryOutsideDhakaFee',
  'product.landingPage.allowCashOnDelivery',
  'product.landingPage.allowDeliveryAdvance',
  'product.landingPage.allowFullAdvance',
  'product.landingPage.paymentMode',
  'product.landingPage.viewsCount',
  'product.landingPage.ordersCount',
  'product.landingPage.updatedAt',
];

export const DEFAULT_LANDING_PAGE_SECTION_ORDER: LandingPageSectionKey[] = [
  'hero',
  'pricing',
  'trust',
  'features',
  'why_us',
  'how_to_order',
  'reviews',
  'qa',
  'similar',
  'order_form',
];

export const LANDING_PAGE_SECTION_LABELS_BN: Record<LandingPageSectionKey, string> = {
  hero: 'হিরো ও ছবি/ভিডিও',
  pricing: 'দাম ও অফার',
  trust: 'ভরসার স্ট্রিপ',
  features: 'বৈশিষ্ট্য ও সুবিধা',
  why_us: 'কেন আমাদের থেকে কিনবেন',
  how_to_order: 'কীভাবে অর্ডার করবেন',
  reviews: 'কাস্টমার রিভিউ',
  qa: 'প্রশ্নোত্তর',
  similar: 'একই ধরনের আরও পণ্য',
  order_form: 'অর্ডার ফর্ম',
};

export const LANDING_PAGE_TEMPLATES: Array<{
  id: LandingPageTemplateId;
  nameBn: string;
  tagBn: string;
}> = [
  { id: 'classic_teal', nameBn: 'ক্ল্যাসিক স্টোর', tagBn: 'পরিষ্কার ২-কলাম' },
  { id: 'bold_hero', nameBn: 'বোল্ড অফার', tagBn: 'বড় হিরো ব্যানার' },
  { id: 'editorial_warm', nameBn: 'ওয়ার্ম প্রিমিয়াম', tagBn: 'গল্প ও বিবরণভিত্তিক' },
  { id: 'minimal_card', nameBn: 'মিনিমাল ফোকাস', tagBn: 'স্লিম ও দ্রুত' },
];

export const LANDING_PAGE_THEME_PRESETS: Array<{ id: string; labelBn: string; hex: string }> = [
  { id: 'teal', labelBn: 'ডিপ টিল', hex: '#0F766E' },
  { id: 'marigold', labelBn: 'মেরিগোল্ড', hex: '#D97706' },
  { id: 'ruby', labelBn: 'রুবি রেড', hex: '#BE123C' },
  { id: 'indigo', labelBn: 'ইন্ডিগো', hex: '#3730A3' },
  { id: 'obsidian', labelBn: 'চারকোল', hex: '#1E293B' },
];

export {
  INCOMPLETE_ORDER_RETENTION_DAYS,
  INCOMPLETE_ORDER_RETENTION_MS,
  isIncompleteOrderExpired,
  resolveLandingPageEffectiveProduct,
  resolveLandingPageRoute,
  type LandingPageRouteResolution,
} from './landingPageRouteUtils.ts';

export function generateLandingPageSlug(rawName: string): string {
  const cleaned = String(rawName || '')
    .trim()
    .toLowerCase()
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9\u0980-\u09FF]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

  if (cleaned) return cleaned;
  return `offer-${Date.now().toString(36).slice(-5)}`;
}

export function sanitizeLandingPageSlugTyping(rawInput: string): string {
  return String(rawInput || '')
    .toLowerCase()
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9\u0980-\u09FF-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '')
    .slice(0, 80);
}

export function isGibberishLandingPageSlug(rawSlug: string): boolean {
  const cleaned = sanitizeLandingPageSlugTyping(rawSlug || '').replace(/-+$/g, '');
  if (!cleaned) return false;
  // Contains Bangla characters -> treat as intentional Bangla word/phrase
  if (/[\u0980-\u09FF]/.test(cleaned)) return false;
  const tokens = cleaned.split('-').filter(Boolean);
  if (tokens.length === 0) return false;

  for (const token of tokens) {
    // Same character repeated 3+ times consecutively (e.g. "aaa", "rrtrt" doesn't repeat 3x, "zzzz" does)
    if (/(.)\1{2,}/.test(token)) {
      return true;
    }
    // Pure ASCII letter token of length >= 4 without any vowel (e.g. "rrtrt", "sdfgh", "bcdfg", "zxvc")
    if (/^[a-z]{4,}$/.test(token) && !/[aeiouy]/.test(token)) {
      return true;
    }
    // 6+ consecutive consonants inside a token (keyboard mash)
    if (/[bcdfghjklmnpqrstvwxz]{6,}/.test(token)) {
      return true;
    }
  }
  return false;
}

export function validateLandingPageSlug(
  candidateSlug: string,
  allPages: LandingPageRecord[],
  excludePageId?: string
): {
  valid: boolean;
  normalizedSlug: string;
  errorBn?: string;
  conflictingPageId?: string;
  conflictingPageName?: string;
} {
  const cleanedInput = sanitizeLandingPageSlugTyping(candidateSlug).replace(/-+$/g, '');
  if (!cleanedInput || cleanedInput.length < 2) {
    return {
      valid: false,
      normalizedSlug: cleanedInput,
      errorBn: 'কমপক্ষে ২ অক্ষরের একটি স্লাগ লিখুন।',
    };
  }
  const normalizedSlug = generateLandingPageSlug(cleanedInput);
  if (!normalizedSlug || normalizedSlug.length < 2) {
    return {
      valid: false,
      normalizedSlug,
      errorBn: 'কমপক্ষে ২ অক্ষরের একটি স্লাগ লিখুন।',
    };
  }
  if (isGibberishLandingPageSlug(normalizedSlug)) {
    return {
      valid: false,
      normalizedSlug,
      errorBn: 'অর্থবোধক স্লাগ লিখুন (যেমন: eid-panjabi-offer) — অর্থহীন অক্ষরের স্লাগ ব্যবহার করা যাবে না।',
    };
  }
  const normalizedLower = normalizedSlug.toLowerCase();
  const duplicate = (allPages || []).find((p) => {
    if (p.id === excludePageId) return false;
    const rawOther = String(p.slug || '').trim().toLowerCase();
    const normalizedOther = sanitizeLandingPageSlugTyping(p.slug || '')
      .replace(/-+$/g, '')
      .toLowerCase();
    return rawOther === normalizedLower || normalizedOther === normalizedLower;
  });
  if (duplicate) {
    return {
      valid: false,
      normalizedSlug,
      conflictingPageId: duplicate.id,
      conflictingPageName: duplicate.name,
      errorBn: `এই স্লাগটি ("${normalizedSlug}") আগে থেকেই "${duplicate.name}" পেজে ব্যবহৃত হয়েছে — অন্য একটি স্লাগ দিন।`,
    };
  }
  return { valid: true, normalizedSlug };
}

export function buildLandingPagePublicUrl(slug: string, origin?: string): string {
  const safeOrigin =
    origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://kenaxbd.com');
  return `${safeOrigin.replace(/\/$/, '')}/lp/${encodeURIComponent(slug)}`;
}

export function getDefaultLandingPageDraft(params: {
  name: string;
  slug: string;
  productSource: 'store' | 'standalone';
  storeProduct?: Product | null;
  standaloneProduct?: LandingPageStandaloneProduct;
}): LandingPageRecord {
  const nowIso = new Date().toISOString();
  const baseProd = params.storeProduct;
  const sp = params.standaloneProduct;
  const resolvedName = params.name.trim() || baseProd?.name || sp?.name || 'নতুন ল্যান্ডিং পেজ';
  const resolvedImages =
    params.productSource === 'store'
      ? (baseProd?.images && baseProd.images.length > 0 ? [...baseProd.images] : [])
      : (sp?.photos && sp.photos.length > 0 ? [...sp.photos] : []);

  return {
    id: `lp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: resolvedName,
    slug: generateLandingPageSlug(params.slug || resolvedName),
    status: 'draft',
    productSource: params.productSource,
    ...(params.productSource === 'store' && baseProd ? { productId: baseProd.id } : {}),
    ...(params.productSource === 'standalone'
      ? {
          standaloneProduct: sp || {
            name: resolvedName,
            description: '',
            photos: [],
            price: 0,
            variants: [],
          },
        }
      : {}),
    templateId: 'classic_teal',
    themeColor: '#0F766E',
    sectionOrder: [...DEFAULT_LANDING_PAGE_SECTION_ORDER],
    sectionsEnabled: {
      hero: true,
      pricing: true,
      trust: true,
      features: true,
      why_us: true,
      how_to_order: true,
      reviews: true,
      qa: true,
      similar: false,
      order_form: true,
    },
    hero: {
      headline: baseProd?.banglaName || baseProd?.name || sp?.name || resolvedName,
      supportLine:
        baseProd?.shortDescription ||
        'সারা বাংলাদেশে নির্ভরযোগ্য ক্যাশ অন ডেলিভারি সুবিধা।',
      badgeText: 'অফার',
      galleryImages: resolvedImages,
      videoUrl: baseProd?.videoUrl || '',
      videoSourceType: baseProd?.videoSourceType || 'link',
    },
    pricing: {
      price: params.productSource === 'store' ? baseProd?.price : sp?.price,
      oldPrice:
        params.productSource === 'store'
          ? baseProd?.originalPrice || baseProd?.compareAtPrice
          : sp?.oldPrice,
      bundleDiscount: {
        enabled: false,
        minQty: 2,
        discountPercent: 10,
      },
      countdownEndAt: '',
      countdownTitle: 'অফার শেষ হতে বাকি',
      stockMessageOverride: '',
    },
    features: [],
    whyChooseUs: [],
    qaItems: [],
    howToOrderSteps: [
      { id: 'step_1', title: 'পছন্দ করুন', detail: 'পরিমাণ ও রঙ/ভ্যারিয়েন্ট বাছাই করুন' },
      { id: 'step_2', title: 'তথ্য দিন', detail: 'নাম, মোবাইল নম্বর ও ঠিকানা লিখুন' },
      { id: 'step_3', title: 'হাতে পেয়ে পেমেন্ট', detail: 'পণ্য বুঝে পেয়ে মূল্য পরিশোধ করুন' },
    ],
    trustFacts: ['cod', 'nationwide', 'easy_return'],
    reviews: [],
    similarProducts: {
      enabled: false,
      title: 'আপনার পছন্দের আরও পণ্য',
      productIds: [],
    },
    delivery: {
      mode: baseProd?.freeDelivery ? 'free' : 'zones',
      freeNote: 'সারা বাংলাদেশে ফ্রি ডেলিভারি',
    },
    payment: {
      mode: 'store_gateways',
    },
    share: {
      title: resolvedName,
      imageUrl: resolvedImages[0] || '',
    },
    tracking: {
      facebook: false,
      tiktok: false,
      google: false,
    },
    viewsCount: 0,
    viewsCountStartedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export interface BundleComputationResult {
  unitPrice: number;
  quantity: number;
  rawSubtotal: number;
  bundleApplied: boolean;
  discountAmount: number;
  finalSubtotal: number;
  bundleSummaryBn?: string;
}

export function computeLandingPageBundleTotal(
  unitPrice: number,
  quantity: number,
  bundleDiscount?: LandingPageRecord['pricing']['bundleDiscount']
): BundleComputationResult {
  const safePrice = Math.max(0, Number(unitPrice) || 0);
  const safeQty = Math.max(1, Math.floor(Number(quantity) || 1));
  const rawSubtotal = safePrice * safeQty;

  if (
    !bundleDiscount?.enabled ||
    safeQty < Math.max(2, Number(bundleDiscount.minQty) || 2) ||
    !(Number(bundleDiscount.discountPercent) > 0)
  ) {
    return {
      unitPrice: safePrice,
      quantity: safeQty,
      rawSubtotal,
      bundleApplied: false,
      discountAmount: 0,
      finalSubtotal: rawSubtotal,
    };
  }

  const pct = Math.min(90, Math.max(0, Number(bundleDiscount.discountPercent)));
  const discountAmount = Math.round((rawSubtotal * pct) / 100);
  const minQty = Math.max(2, Number(bundleDiscount.minQty) || 2);
  return {
    unitPrice: safePrice,
    quantity: safeQty,
    rawSubtotal,
    bundleApplied: discountAmount > 0,
    discountAmount,
    finalSubtotal: Math.max(0, rawSubtotal - discountAmount),
    bundleSummaryBn:
      bundleDiscount.labelBn?.trim() ||
      `${minQty}টি বা তার বেশি নিলে ${pct}% ছাড় প্রযোজ্য হয়েছে`,
  };
}

export interface CountdownRemaining {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  expired: boolean;
}

/**
 * Returns null unless the owner has configured a valid end date-time string.
 * Never invents a fake rolling timer.
 */
export function computeCountdownRemaining(
  countdownEndAt?: string | null,
  nowMs: number = Date.now()
): CountdownRemaining | null {
  const raw = String(countdownEndAt || '').trim();
  if (!raw) return null;
  const targetMs = new Date(raw).getTime();
  if (!Number.isFinite(targetMs)) return null;

  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { days, hours, minutes, seconds, expired: false };
}

// resolveLandingPageEffectiveProduct and resolveLandingPageRoute are re-exported from ./landingPageRouteUtils.ts

export function isRealNonTestOrder(order: Order): boolean {
  return Boolean(order && !order.isTest && !order.isTestOrder && !order.isIncompleteOrder);
}

export function doesOrderBelongToLandingPage(
  order: Order,
  page: LandingPageRecord
): boolean {
  if (!isRealNonTestOrder(order)) return false;
  if (order.landingPageId && order.landingPageId === page.id) return true;
  if (
    order.landingPageSlug &&
    page.slug &&
    order.landingPageSlug.trim().toLowerCase() === page.slug.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

export interface LandingPageStatsSummary {
  visits: number;
  todayOrders: number;
  last7DaysOrders: number;
  totalOrders: number;
  totalRevenue: number;
  conversionPercent: number;
  incompleteCount: number;
  todayIncompleteCount: number;
  dailySeries: Array<{ dateKey: string; labelBn: string; count: number; revenue: number }>;
}

const BANGLA_DIGIT_MAP = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
export function toBanglaDigits(input: number | string): string {
  return String(input).replace(/[0-9]/g, (d) => BANGLA_DIGIT_MAP[Number(d)] || d);
}

export function computeLandingPageStats(
  page: LandingPageRecord,
  orders: Order[],
  incompleteOrders: IncompleteOrderRecord[],
  nowMs: number = Date.now()
): LandingPageStatsSummary {
  const todayStart = new Date(nowMs);
  todayStart.setHours(0, 0, 0, 0);
  const todayStartMs = todayStart.getTime();
  const sevenDaysStartMs = todayStartMs - 6 * 24 * 60 * 60 * 1000;

  const pageOrders = (orders || []).filter((o) => doesOrderBelongToLandingPage(o, page));
  let todayOrders = 0;
  let last7DaysOrders = 0;
  let totalRevenue = 0;

  const dayBuckets = new Map<string, { count: number; revenue: number }>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(todayStartMs - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    dayBuckets.set(key, { count: 0, revenue: 0 });
  }

  for (const ord of pageOrders) {
    const ts = new Date(ord.createdAt || ord.orderDate || 0).getTime();
    const amt = Number(ord.totalAmount || 0);
    totalRevenue += amt;
    if (Number.isFinite(ts)) {
      if (ts >= todayStartMs) todayOrders += 1;
      if (ts >= sevenDaysStartMs) last7DaysOrders += 1;
      const dayKey = new Date(ts).toISOString().slice(0, 10);
      const existing = dayBuckets.get(dayKey);
      if (existing) {
        existing.count += 1;
        existing.revenue += amt;
      }
    }
  }

  const pageIncompletes = (incompleteOrders || []).filter(
    (inc) =>
      !isIncompleteOrderExpired(inc, nowMs) &&
      (inc.landingPageId === page.id ||
        (inc.landingPageSlug && inc.landingPageSlug.toLowerCase() === page.slug.toLowerCase()))
  );

  const todayIncompleteCount = pageIncompletes.filter((inc) => {
    const ts = new Date(inc.createdAt || inc.updatedAt || 0).getTime();
    return Number.isFinite(ts) && ts >= todayStartMs;
  }).length;

  const visits = Math.max(0, Number(page.viewsCount || 0));
  const totalOrders = pageOrders.length;
  const conversionPercent =
    visits > 0 ? Math.min(100, Number(((totalOrders / visits) * 100).toFixed(1))) : 0;

  const dailySeries = Array.from(dayBuckets.entries()).map(([dateKey, vals]) => {
    const [, m, d] = dateKey.split('-');
    return {
      dateKey,
      labelBn: `${toBanglaDigits(Number(d))}/${toBanglaDigits(Number(m))}`,
      count: vals.count,
      revenue: vals.revenue,
    };
  });

  return {
    visits,
    todayOrders,
    last7DaysOrders,
    totalOrders,
    totalRevenue,
    conversionPercent,
    incompleteCount: pageIncompletes.length,
    todayIncompleteCount,
    dailySeries,
  };
}

export function classifyIncompleteProgressStage(input: {
  customerName?: string;
  customerMobile?: string;
  fullAddress?: string;
}): IncompleteOrderProgressStage {
  const addr = String(input.fullAddress || '').trim();
  const mobile = String(input.customerMobile || '').replace(/[^0-9]/g, '');
  if (addr.length >= 4) return 'address_reached';
  if (mobile.length >= 5) return 'phone_reached';
  return 'name_only';
}

export function getIncompleteStageLabelBn(stage: IncompleteOrderProgressStage): string {
  switch (stage) {
    case 'address_reached':
      return 'ঠিকানা পর্যন্ত';
    case 'phone_reached':
      return 'নম্বর পর্যন্ত';
    default:
      return 'শুধু নাম';
  }
}

// isIncompleteOrderExpired is re-exported from ./landingPageRouteUtils.ts

export function findMatchingConvertedOrderForIncomplete(
  entry: IncompleteOrderRecord,
  orders: Order[]
): Order | null {
  const normPhone = normalizeBDPhoneNumber(
    entry.normalizedPhone || entry.customerMobile || ''
  );
  if (!normPhone || normPhone.length < 10) return null;

  const leadCreatedMs = new Date(entry.createdAt || 0).getTime();
  const candidates = (orders || []).filter((ord) => {
    if (!isRealNonTestOrder(ord)) return false;
    const ordPhone = normalizeBDPhoneNumber(
      ord.deliveryMobile || ord.customerMobile || ord.customerPhone || ord.phone || ''
    );
    if (!ordPhone || ordPhone !== normPhone) return false;
    const ordMs = new Date(ord.createdAt || ord.orderDate || 0).getTime();
    return Number.isFinite(ordMs) && (!Number.isFinite(leadCreatedMs) || ordMs >= leadCreatedMs);
  });

  if (candidates.length === 0) return null;
  candidates.sort(
    (a, b) =>
      new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
  return candidates[0];
}

export function resolveLandingPageDeliveryOptions(
  page: LandingPageRecord,
  siteSettings?: SiteSettings | null
): { isFree: boolean; freeNote?: string; zones: DeliveryZoneItem[] } {
  const zones = getConfiguredDeliveryZones(siteSettings);
  if (page.delivery?.mode === 'free') {
    return {
      isFree: true,
      freeNote: page.delivery.freeNote || 'ফ্রি ডেলিভারি',
      zones,
    };
  }
  return {
    isFree: false,
    zones,
  };
}

export function resolveLandingPagePaymentMethods(
  page: LandingPageRecord,
  siteSettings?: SiteSettings | null,
  payverifyState?: PayVerifyPublicSyncState | null
): {
  codEnabled: boolean;
  deliveryOnlyEnabled: boolean;
  fullEnabled: boolean;
  gateways: EffectivePaymentGatewayConfig[];
} {
  const surface = resolveSurfacePaymentOptions(siteSettings, {
    perPageMode: page.payment?.mode,
  });

  if (!surface.deliveryOnlyAllowed && !surface.fullAllowed) {
    return {
      codEnabled: surface.codAllowed,
      deliveryOnlyEnabled: false,
      fullEnabled: false,
      gateways: [],
    };
  }

  const gatewaysRaw =
    Array.isArray(siteSettings?.paymentGateways) && siteSettings!.paymentGateways!.length > 0
      ? siteSettings!.paymentGateways!
      : payverifyState?.connected
      ? []
      : DEFAULT_PAYMENT_GATEWAYS;
  const effectiveGateways = resolveEffectivePaymentGateways(gatewaysRaw, payverifyState);
  const enabledGateways = getCheckoutEligibleGateways(effectiveGateways);

  return {
    codEnabled: surface.codAllowed,
    deliveryOnlyEnabled: surface.deliveryOnlyAllowed,
    fullEnabled: surface.fullAllowed,
    gateways: enabledGateways,
  };
}

export interface AdsPlatformConnectionStatus {
  connected: boolean;
  labelBn: string;
}

export interface AdsConnectionMatrix {
  facebook: AdsPlatformConnectionStatus;
  tiktok: AdsPlatformConnectionStatus;
  google: AdsPlatformConnectionStatus;
}

/**
 * Single source of truth for Ads connection state: reads Hub gated tabs if loaded
 * AND advertiserSettings pixel/tag IDs in siteSettings.
 * If not connected globally, returns connected: false with "সংযুক্ত নয়".
 */
export function resolveAdsConnectionStatus(
  siteSettings?: SiteSettings | null,
  gatedTabs?: GatedTabsSnapshot['gatedTabs'] | null
): AdsConnectionMatrix {
  const adv = siteSettings?.advertiserSettings;

  const fbHub = gatedTabs?.metaAds;
  const fbSettings = Boolean(adv?.meta?.enabled && adv?.meta?.pixelId?.trim());
  const fbConnected = fbHub !== undefined ? Boolean(fbHub && fbSettings) : fbSettings;

  const ttHub = gatedTabs?.tiktokAds;
  const ttSettings = Boolean(adv?.tiktok?.enabled && adv?.tiktok?.pixelId?.trim());
  const ttConnected = ttHub !== undefined ? Boolean(ttHub && ttSettings) : ttSettings;

  const ggHub = gatedTabs?.googleAds;
  const ggSettings = Boolean(
    adv?.google?.enabled &&
      (adv?.google?.ga4MeasurementId?.trim() ||
        adv?.google?.googleAdsConversionId?.trim() ||
        adv?.google?.gtmContainerId?.trim())
  );
  const ggConnected = ggHub !== undefined ? Boolean(ggHub && ggSettings) : ggSettings;

  return {
    facebook: {
      connected: fbConnected,
      labelBn: fbConnected ? 'সংযুক্ত' : 'সংযুক্ত নয়',
    },
    tiktok: {
      connected: ttConnected,
      labelBn: ttConnected ? 'সংযুক্ত' : 'সংযুক্ত নয়',
    },
    google: {
      connected: ggConnected,
      labelBn: ggConnected ? 'সংযুক্ত' : 'সংযুক্ত নয়',
    },
  };
}

export interface RealStoreTrustFact {
  id: LandingPageTrustFactId;
  titleBn: string;
  policySlug?: string;
}

/**
 * Derives trust strip options strictly from real store settings and published policies.
 */
export function getRealStoreTrustFacts(
  siteSettings?: SiteSettings | null,
  fallbackPolicies: StorePolicy[] = []
): RealStoreTrustFact[] {
  const policies = getStorefrontFooterPolicies(siteSettings?.storePolicies, fallbackPolicies);
  const returnPolicy = policies.find(
    (p) => p.slug.includes('return') || p.slug.includes('refund') || p.id.includes('return')
  );
  const shippingPolicy = policies.find((p) => p.slug.includes('shipping') || p.id.includes('shipping'));

  const facts: RealStoreTrustFact[] = [];
  if (siteSettings?.enableCod !== false && siteSettings?.enableCOD !== false) {
    facts.push({ id: 'cod', titleBn: 'ক্যাশ অন ডেলিভারি' });
  }
  const zones = getConfiguredDeliveryZones(siteSettings);
  if (zones.length > 0 || shippingPolicy) {
    facts.push({
      id: 'nationwide',
      titleBn: 'সারা দেশে ডেলিভারি',
      policySlug: shippingPolicy?.slug,
    });
  }
  facts.push({
    id: 'easy_return',
    titleBn: returnPolicy ? `${returnPolicy.title}` : 'সহজ রিটার্ন সুবিধা',
    policySlug: returnPolicy?.slug,
  });

  return facts;
}
