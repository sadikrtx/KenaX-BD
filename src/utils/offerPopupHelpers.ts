import {
  OfferSlideItem,
  OfferPopupSettings,
  OfferPopupFrequencyType,
  OfferPopupTriggerType,
  Product,
  Coupon,
} from '../types';

export type SlideLifecycleStatus = 'active' | 'scheduled' | 'expired' | 'disabled';

export interface SlideStatusMeta {
  status: SlideLifecycleStatus;
  labelBn: string;
  chipClass: string;
  dotClass: string;
}

/**
 * Computes the lifecycle status of a slide at a given timestamp:
 * - 'disabled' -> বন্ধ (Muted Slate)
 * - 'scheduled' -> নির্ধারিত (Muted Amber) when startDate > now
 * - 'expired' -> মেয়াদোত্তীর্ণ (Muted Red) when endDate < now
 * - 'active' -> সক্রিয় (Muted Green)
 */
export function getSlideLifecycleStatus(
  slide: OfferSlideItem,
  nowMs: number = Date.now()
): SlideStatusMeta {
  if (slide.enabled === false) {
    return {
      status: 'disabled',
      labelBn: 'বন্ধ',
      chipClass: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
      dotClass: 'bg-slate-400',
    };
  }

  if (slide.startDate && slide.startDate.trim() !== '') {
    const startMs = Date.parse(slide.startDate);
    if (!Number.isNaN(startMs) && startMs > nowMs) {
      return {
        status: 'scheduled',
        labelBn: 'নির্ধারিত',
        chipClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
        dotClass: 'bg-amber-500',
      };
    }
  }

  if (slide.endDate && slide.endDate.trim() !== '') {
    const endMs = Date.parse(slide.endDate);
    if (!Number.isNaN(endMs) && endMs < nowMs) {
      return {
        status: 'expired',
        labelBn: 'মেয়াদোত্তীর্ণ',
        chipClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
        dotClass: 'bg-rose-500',
      };
    }
  }

  return {
    status: 'active',
    labelBn: 'সক্রিয়',
    chipClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    dotClass: 'bg-emerald-500',
  };
}

/**
 * Normalizes a slide's highlightType to one of the 4 clean rebuild types:
 * 'coupon' | 'countdown' | 'free_delivery' | 'none'
 */
export function getNormalizedHighlightType(
  slide: OfferSlideItem
): 'coupon' | 'countdown' | 'free_delivery' | 'none' {
  const ht = slide.highlightType;
  if (ht === 'coupon' || ht === 'countdown' || ht === 'free_delivery' || ht === 'none') {
    return ht;
  }
  if (slide.couponCode && slide.couponCode.trim() !== '') {
    return 'coupon';
  }
  return 'none';
}

/**
 * Checks whether the current storefront view is excluded from showing the popup or floating button.
 * Cart, Checkout, Order Success, and Admin views are ALWAYS excluded.
 */
export function isPopupExcludedView(
  currentView?: string,
  isCartOpen?: boolean,
  isCheckoutOpen?: boolean
): boolean {
  if (isCartOpen || isCheckoutOpen) return true;
  if (!currentView) return false;
  const excludedViews = new Set([
    'checkout',
    'cart',
    'order-success',
    'landing-page',
    'lp',
    'admin',
    'admin-dashboard',
    'auth',
    'login',
    'register',
  ]);
  return excludedViews.has(currentView);
}

/**
 * Filters slides that are currently active (enabled, within schedule) AND match P3 pageTarget.
 */
export function filterActiveStorefrontSlides(
  slides: OfferSlideItem[],
  currentView: string = 'home',
  currentProductId?: string,
  nowMs: number = Date.now()
): OfferSlideItem[] {
  return (slides || []).filter((slide) => {
    const lifecycle = getSlideLifecycleStatus(slide, nowMs);
    if (lifecycle.status !== 'active') return false;

    const target = slide.pageTarget || 'all';
    if (target === 'all') return true;
    if (target === 'home') return currentView === 'home';
    if (target === 'shop') return currentView === 'shop';
    if (target === 'specific_product') {
      if (currentView !== 'product' && currentView !== 'landing') return false;
      if (!slide.actionTarget) return true;
      return currentProductId === slide.actionTarget;
    }
    return true;
  });
}

/**
 * Converts Bangla digits (০-৯) in a string to English digits (0-9).
 */
export function banglaToEnglishDigits(input: string): string {
  const map: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  return (input || '').replace(/[০-৯]/g, (d) => map[d] || d);
}

/**
 * Converts English digits (0-9) to Bangla digits (০-৯).
 */
export function toBanglaDigits(input: number | string): string {
  const map: Record<string, string> = {
    '0': '০',
    '1': '১',
    '2': '২',
    '3': '৩',
    '4': '৪',
    '5': '৫',
    '6': '৬',
    '7': '৭',
    '8': '৮',
    '9': '৯',
  };
  return String(input).replace(/[0-9]/g, (d) => map[d] || d);
}

/**
 * Extracts the highest claimed discount percentage from slide text
 * (e.g., "৫০% পর্যন্ত ছাড়", "50% ছাড়", "30% OFF").
 */
export function extractClaimedDiscountPercent(text: string): number | null {
  if (!text) return null;
  const normalized = banglaToEnglishDigits(text);
  const regex = /(\d+(?:\.\d+)?)\s*%/g;
  let match: RegExpExecArray | null;
  let maxFound: number | null = null;
  while ((match = regex.exec(normalized)) !== null) {
    const val = parseFloat(match[1]);
    if (!Number.isNaN(val) && val > 0 && val <= 100) {
      if (maxFound === null || val > maxFound) {
        maxFound = val;
      }
    }
  }
  return maxFound;
}

/**
 * Computes the maximum real product discount percentage across the store's products.
 */
export function computeMaxStoreDiscountPercent(products: Product[] = []): number {
  let maxDiscount = 0;
  for (const p of products) {
    const original = Number(p.originalPrice || 0);
    const price = Number(p.price || 0);
    if (original > price && original > 0 && price >= 0) {
      const pct = Math.round(((original - price) / original) * 100);
      if (pct > maxDiscount) {
        maxDiscount = pct;
      }
    }
    if (typeof p.discount === 'number' && p.discount > maxDiscount && p.discount <= 100) {
      maxDiscount = Math.round(p.discount);
    }
  }
  return maxDiscount;
}

/**
 * Checks if a coupon code exists and is active in the store's Coupons list.
 */
export function isCouponRegisteredInStore(
  couponCode: string | undefined,
  coupons: Coupon[] = []
): boolean {
  if (!couponCode || !couponCode.trim()) return false;
  const normalized = couponCode.trim().toUpperCase();
  return coupons.some((c) => c.code && c.code.trim().toUpperCase() === normalized);
}

/**
 * Checks if an image URL is an external third-party hotlink (not uploaded data URL or local asset).
 */
export function isExternalImageUrl(url?: string): boolean {
  if (!url || !url.trim()) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('data:') || trimmed.startsWith('/') || trimmed.startsWith('blob:')) {
    return false;
  }
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

/**
 * Resolves the effective frequency setting from OfferPopupSettings (supporting legacy showOncePerSession).
 */
export function getEffectivePopupFrequency(
  settings?: OfferPopupSettings
): OfferPopupFrequencyType {
  if (settings?.frequency) return settings.frequency;
  if (settings?.showOncePerSession === false) return 'always';
  return 'once_per_session';
}

/**
 * Resolves the effective triggerType from OfferPopupSettings (defaulting to 'delay').
 */
export function getEffectivePopupTrigger(
  settings?: OfferPopupSettings
): OfferPopupTriggerType {
  return settings?.triggerType || 'delay';
}

export const POPUP_SUPPRESS_30D_KEY = 'kenax_offer_popup_suppress_until_ms';
export const POPUP_LAST_SHOWN_MS_KEY = 'kenax_offer_popup_last_shown_ms';
export const POPUP_SESSION_SHOWN_KEY = 'kenax_offer_popup_session_shown';
export const POPUP_SESSION_CTA_CLICKED_KEY = 'kenax_offer_popup_session_cta_clicked';

/**
 * Checks if the visitor clicked "আর দেখাবেন না" within the last 30 days (P4).
 */
export function isPopupSuppressedFor30Days(nowMs: number = Date.now()): boolean {
  try {
    const raw = localStorage.getItem(POPUP_SUPPRESS_30D_KEY);
    if (!raw) return false;
    const untilMs = Number(raw);
    return !Number.isNaN(untilMs) && untilMs > nowMs;
  } catch {
    return false;
  }
}

/**
 * Sets 30-day suppression when visitor clicks "আর দেখাবেন না" (P4).
 */
export function suppressPopupFor30Days(nowMs: number = Date.now()): void {
  try {
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    localStorage.setItem(POPUP_SUPPRESS_30D_KEY, String(nowMs + thirtyDaysMs));
  } catch {}
}

/**
 * Checks if the popup is allowed to auto-open based on frequency and 30-day suppression.
 */
export function canAutoOpenOfferPopup(
  settings?: OfferPopupSettings,
  nowMs: number = Date.now()
): boolean {
  if (isPopupSuppressedFor30Days(nowMs)) return false;

  const freq = getEffectivePopupFrequency(settings);
  try {
    if (freq === 'always') return true;
    if (freq === 'once_per_session') {
      return sessionStorage.getItem(POPUP_SESSION_SHOWN_KEY) !== 'true';
    }
    const lastRaw = localStorage.getItem(POPUP_LAST_SHOWN_MS_KEY);
    if (!lastRaw) return true;
    const lastMs = Number(lastRaw);
    if (Number.isNaN(lastMs)) return true;

    if (freq === 'once_per_day') {
      return nowMs - lastMs >= 24 * 60 * 60 * 1000;
    }
    if (freq === 'once_per_week') {
      return nowMs - lastMs >= 7 * 24 * 60 * 60 * 1000;
    }
  } catch {}
  return true;
}

/**
 * Marks the popup as shown in storage according to frequency rules.
 */
export function markOfferPopupShown(nowMs: number = Date.now()): void {
  try {
    sessionStorage.setItem(POPUP_SESSION_SHOWN_KEY, 'true');
    localStorage.setItem(POPUP_LAST_SHOWN_MS_KEY, String(nowMs));
  } catch {}
}

/**
 * Checks whether a coupon is currently active (সক্রিয়) and selectable in the Offer Popup coupon picker.
 */
export function isCouponSelectableForPopup(
  coupon: Coupon | undefined | null,
  nowMs: number = Date.now()
): boolean {
  if (!coupon || coupon.isActive === false) return false;
  const expiryRaw = String(coupon.validUntil || coupon.expiryDate || '').trim();
  if (!expiryRaw) return true;
  const match = expiryRaw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let expiryEndMs: number;
  if (match) {
    expiryEndMs = new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
      23,
      59,
      59,
      999
    ).getTime();
  } else {
    const parsed = Date.parse(expiryRaw);
    if (Number.isNaN(parsed)) return true;
    expiryEndMs = parsed;
  }
  return expiryEndMs >= nowMs;
}

export function getCouponPickerStatusMeta(
  coupon: Coupon,
  nowMs: number = Date.now()
): { selectable: boolean; labelBn: string; tone: 'active' | 'expired' | 'disabled' } {
  if (coupon.isActive === false) {
    return { selectable: false, labelBn: 'নিষ্ক্রিয়', tone: 'disabled' };
  }
  if (!isCouponSelectableForPopup(coupon, nowMs)) {
    return { selectable: false, labelBn: 'মেয়াদোত্তীর্ণ', tone: 'expired' };
  }
  return { selectable: true, labelBn: 'সক্রিয়', tone: 'active' };
}

/**
 * Formats a coupon's real discount into clean Bangla text for auto-filling ছাড়ের নোট
 * (e.g. KENAX10 -> "১০% ছাড়", WELCOME100 -> "৳১০০ ফ্ল্যাট ছাড়").
 */
export function formatCouponAutoDiscountNoteBn(coupon: Coupon): string {
  const isFixed =
    coupon.discountType === 'fixed' ||
    (typeof coupon.discountAmount === 'number' && coupon.discountAmount > 0);
  if (isFixed) {
    const val = Math.max(
      0,
      Number(
        typeof coupon.discountAmount === 'number' && coupon.discountAmount > 0
          ? coupon.discountAmount
          : coupon.discountValue ?? 0
      ) || 0
    );
    return `৳${toBanglaDigits(val.toLocaleString('en-US'))} ফ্ল্যাট ছাড়`;
  }
  const pct = Math.max(
    0,
    Number(
      typeof coupon.discountPercent === 'number' && coupon.discountPercent > 0
        ? coupon.discountPercent
        : coupon.discountValue ?? 0
    ) || 0
  );
  return `${toBanglaDigits(pct)}% ছাড়`;
}

/**
 * Validates a slide before saving in the Slide Editor.
 * When offer type is 'coupon', blocks saving if the coupon code is missing from the store's real coupons list
 * (e.g. legacy "OFFER50") or if the chosen coupon is not সক্রিয়.
 */
export function validateOfferSlideBeforeSave(
  slide: OfferSlideItem,
  coupons: Coupon[] = [],
  nowMs: number = Date.now()
): { valid: boolean; errorBn: string | null } {
  const ht = getNormalizedHighlightType(slide);
  if (ht !== 'coupon') {
    return { valid: true, errorBn: null };
  }
  const code = String(slide.couponCode || '').trim().toUpperCase();
  if (!code) {
    return { valid: false, errorBn: 'কুপনটি তালিকায় নেই' };
  }
  const matched = coupons.find((c) => c.code && c.code.trim().toUpperCase() === code);
  if (!matched) {
    return { valid: false, errorBn: 'কুপনটি তালিকায় নেই' };
  }
  if (!isCouponSelectableForPopup(matched, nowMs)) {
    return { valid: false, errorBn: 'শুধুমাত্র সক্রিয় কুপন নির্বাচন করা যাবে' };
  }
  return { valid: true, errorBn: null };
}

/**
 * Builds the free-delivery highlight text strictly from the entered
 * শর্তের এক লাইন / সর্বনিম্ন অর্ডার — never inventing an unentered default condition line.
 */
export function buildFreeDeliveryHighlightText(
  slide: OfferSlideItem,
  isBn: boolean
): string {
  const parts: string[] = [];
  const minOrder = Number(slide.freeDeliveryMinOrder);
  if (Number.isFinite(minOrder) && minOrder > 0) {
    parts.push(
      isBn
        ? `সর্বনিম্ন অর্ডার ৳${toBanglaDigits(minOrder)}`
        : `Min Order ৳${minOrder}`
    );
  }
  const terms = String(slide.freeDeliveryTerms || '').trim();
  if (terms) {
    parts.push(terms);
  }
  if (parts.length === 0) {
    return isBn ? 'ফ্রি ডেলিভারি' : 'Free Delivery';
  }
  return parts.join(' • ');
}

/**
 * Creates a completely blank Offer Slide (nothing pre-loaded from Slide #1).
 */
export function createBlankOfferSlide(id?: string): OfferSlideItem {
  return {
    id: id || `slide_${Date.now()}`,
    enabled: true,
    badgeText: '',
    title: '',
    subtitle: '',
    imageUrl: '',
    highlightType: 'none',
    couponCode: '',
    couponDiscountText: '',
    freeDeliveryMinOrder: '',
    freeDeliveryTerms: '',
    buttonText: '',
    actionType: 'shop',
    actionTarget: '',
    pageTarget: 'all',
    startDate: '',
    endDate: '',
    viewsCount: 0,
    clicksCount: 0,
  };
}

