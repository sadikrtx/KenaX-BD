import type {
  Coupon,
  FlashSaleBannerSettings,
  MidPromoDestinationType,
  MidPromoDeviceTarget,
  MidPromoLayoutType,
  MidPromoTextAlign,
  MidPromoTextPosition,
  Product,
} from '../types/index.ts';
import { classifyCouponStatus } from './couponUtils.ts';
import { isProductPublished } from './storefrontHelpers.ts';

import { toBanglaDigits as _toBanglaDigits, normalizeAsciiDigits as _normalizeAsciiDigits } from './formatters.ts';

export function toBanglaDigits(input: string | number): string {
  return _toBanglaDigits(input);
}

export function normalizeAsciiDigits(input: string): string {
  return _normalizeAsciiDigits(input);
}

export const MID_PROMO_LAYOUT_OPTIONS: Array<{
  id: MidPromoLayoutType;
  labelBn: string;
}> = [
  { id: 'text_over_image', labelBn: 'ছবির উপর লেখা' },
  { id: 'image_beside', labelBn: 'পাশে ছবি' },
  { id: 'text_only', labelBn: 'শুধু লেখা' },
  { id: 'image_only', labelBn: 'শুধু ছবি' },
];

export const MID_PROMO_TEXT_POSITIONS: Array<{
  id: MidPromoTextPosition;
  row: 'top' | 'center' | 'bottom';
  col: 'left' | 'center' | 'right';
  labelBn: string;
}> = [
  { id: 'top-left', row: 'top', col: 'left', labelBn: 'উপর-বাম' },
  { id: 'top-center', row: 'top', col: 'center', labelBn: 'উপর-মাঝ' },
  { id: 'top-right', row: 'top', col: 'right', labelBn: 'উপর-ডান' },
  { id: 'center-left', row: 'center', col: 'left', labelBn: 'মাঝ-বাম' },
  { id: 'center-center', row: 'center', col: 'center', labelBn: 'মাঝ-মাঝ' },
  { id: 'center-right', row: 'center', col: 'right', labelBn: 'মাঝ-ডান' },
  { id: 'bottom-left', row: 'bottom', col: 'left', labelBn: 'নিচ-বাম' },
  { id: 'bottom-center', row: 'bottom', col: 'center', labelBn: 'নিচ-মাঝ' },
  { id: 'bottom-right', row: 'bottom', col: 'right', labelBn: 'নিচ-ডান' },
];

export const TEXT_ONLY_BG_PRESETS: Record<
  'deep_teal' | 'marigold' | 'warm_ivory',
  { hex: string; labelBn: string; defaultTextColor: 'white' | 'dark' }
> = {
  deep_teal: { hex: '#0E6B5C', labelBn: 'ডিপ টিল', defaultTextColor: 'white' },
  marigold: { hex: '#F2A007', labelBn: 'মেরিগোল্ড', defaultTextColor: 'dark' },
  warm_ivory: { hex: '#FFF9EC', labelBn: 'ওয়ার্ম আইভরি', defaultTextColor: 'dark' },
};

/**
 * Infers destinationType & destinationValue from a legacy buttonLink without overwriting owner values.
 */
function inferLegacyDestination(
  raw?: Partial<FlashSaleBannerSettings> | null
): {
  destinationType: MidPromoDestinationType;
  destinationValue: string;
  destinationLabel: string;
} {
  if (raw?.destinationType) {
    return {
      destinationType: raw.destinationType,
      destinationValue: String(raw.destinationValue || ''),
      destinationLabel: String(raw.destinationLabel || ''),
    };
  }

  const legacyLink = String(raw?.buttonLink || '').trim();
  if (!legacyLink) {
    // Legacy storefront hardcoded onNavigateToShop when buttonText existed
    if (String(raw?.buttonText || '').trim()) {
      return { destinationType: 'shop', destinationValue: 'shop', destinationLabel: 'শপ' };
    }
    return { destinationType: 'none', destinationValue: '', destinationLabel: '' };
  }

  const lower = legacyLink.toLowerCase();
  if (lower === 'home' || lower === '/') {
    return { destinationType: 'home', destinationValue: 'home', destinationLabel: 'হোম' };
  }
  if (lower === 'shop' || lower === 'flash-sale' || lower === '/shop') {
    return { destinationType: 'shop', destinationValue: 'shop', destinationLabel: 'শপ' };
  }
  if (lower.startsWith('category:')) {
    const val = legacyLink.slice('category:'.length).trim();
    return { destinationType: 'category', destinationValue: val, destinationLabel: val };
  }
  if (lower.startsWith('product:')) {
    const val = legacyLink.slice('product:'.length).trim();
    return { destinationType: 'product', destinationValue: val, destinationLabel: val };
  }
  return {
    destinationType: 'custom',
    destinationValue: legacyLink,
    destinationLabel: legacyLink,
  };
}

/**
 * Normalizes a stored FlashSaleBannerSettings record WITHOUT editing or altering the owner's stored text/image.
 * Preserves legacy `discount` and `discountTag` by keeping them synchronized under one single object.
 */
export function normalizeMidPromoBanner(
  raw?: Partial<FlashSaleBannerSettings> | null
): Required<
  Pick<
    FlashSaleBannerSettings,
    | 'enabled'
    | 'layout'
    | 'badge'
    | 'discountTag'
    | 'discount'
    | 'title'
    | 'subtitle'
    | 'buttonText'
    | 'buttonLink'
    | 'image'
    | 'mobileImage'
    | 'overlayOpacity'
    | 'textPosition'
    | 'textAlign'
    | 'panelSide'
    | 'panelTheme'
    | 'bgPreset'
    | 'customBgColor'
    | 'customTextColor'
    | 'textColorPreset'
    | 'focalPoint'
    | 'couponCode'
    | 'destinationType'
    | 'destinationValue'
    | 'destinationLabel'
    | 'countdownEnabled'
    | 'countdownEndAt'
    | 'scheduleStartAt'
    | 'scheduleEndAt'
    | 'deviceTarget'
  >
> & { updatedAt?: string } {
  const src = raw && typeof raw === 'object' ? raw : {};

  // Preserve exact stored discount text whether saved in discountTag or legacy discount field
  const effectiveDiscount =
    typeof src.discountTag === 'string'
      ? src.discountTag
      : typeof src.discount === 'string'
      ? src.discount
      : '';

  const dest = inferLegacyDestination(src);

  const layout: MidPromoLayoutType =
    src.layout === 'text_over_image' ||
    src.layout === 'image_beside' ||
    src.layout === 'text_only' ||
    src.layout === 'image_only'
      ? src.layout
      : 'image_beside';

  const validPositions: MidPromoTextPosition[] = MID_PROMO_TEXT_POSITIONS.map((p) => p.id);
  const textPosition: MidPromoTextPosition =
    src.textPosition && validPositions.includes(src.textPosition)
      ? src.textPosition
      : 'center-left';

  const textAlign: MidPromoTextAlign =
    src.textAlign === 'left' || src.textAlign === 'center' || src.textAlign === 'right'
      ? src.textAlign
      : 'left';

  const overlayOpacity =
    typeof src.overlayOpacity === 'number' && Number.isFinite(src.overlayOpacity)
      ? Math.max(0, Math.min(100, Math.round(src.overlayOpacity)))
      : 45;

  const fx =
    typeof src.focalPoint?.x === 'number' && Number.isFinite(src.focalPoint.x)
      ? Math.max(0, Math.min(100, Math.round(src.focalPoint.x)))
      : 50;
  const fy =
    typeof src.focalPoint?.y === 'number' && Number.isFinite(src.focalPoint.y)
      ? Math.max(0, Math.min(100, Math.round(src.focalPoint.y)))
      : 50;

  const deviceTarget: MidPromoDeviceTarget =
    src.deviceTarget === 'desktop' || src.deviceTarget === 'mobile' ? src.deviceTarget : 'all';

  return {
    enabled: src.enabled !== false,
    layout,
    badge: typeof src.badge === 'string' ? src.badge : '',
    discountTag: effectiveDiscount,
    discount: effectiveDiscount,
    title: typeof src.title === 'string' ? src.title : '',
    subtitle: typeof src.subtitle === 'string' ? src.subtitle : '',
    buttonText: typeof src.buttonText === 'string' ? src.buttonText : '',
    buttonLink:
      typeof src.buttonLink === 'string' && src.buttonLink.trim()
        ? src.buttonLink
        : dest.destinationValue,
    image: typeof src.image === 'string' ? src.image : '',
    mobileImage: typeof src.mobileImage === 'string' ? src.mobileImage : '',
    overlayOpacity,
    textPosition,
    textAlign,
    panelSide: src.panelSide === 'image_left' ? 'image_left' : 'image_right',
    panelTheme: src.panelTheme === 'deep_teal' ? 'deep_teal' : 'warm_ivory',
    bgPreset:
      src.bgPreset === 'deep_teal' ||
      src.bgPreset === 'marigold' ||
      src.bgPreset === 'warm_ivory' ||
      src.bgPreset === 'custom'
        ? src.bgPreset
        : 'deep_teal',
    customBgColor:
      typeof src.customBgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(src.customBgColor.trim())
        ? src.customBgColor.trim()
        : '#0E6B5C',
    customTextColor:
      typeof src.customTextColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(src.customTextColor.trim())
        ? src.customTextColor.trim()
        : '',
    textColorPreset: src.textColorPreset === 'dark' ? 'dark' : 'white',
    focalPoint: { x: fx, y: fy },
    couponCode: typeof src.couponCode === 'string' ? src.couponCode.trim() : '',
    destinationType: dest.destinationType,
    destinationValue: dest.destinationValue,
    destinationLabel: dest.destinationLabel,
    countdownEnabled: Boolean(src.countdownEnabled),
    countdownEndAt: typeof src.countdownEndAt === 'string' ? src.countdownEndAt : '',
    scheduleStartAt: typeof src.scheduleStartAt === 'string' ? src.scheduleStartAt : '',
    scheduleEndAt: typeof src.scheduleEndAt === 'string' ? src.scheduleEndAt : '',
    deviceTarget,
    updatedAt: src.updatedAt,
  };
}

export type MidPromoRuntimeStatus = 'active' | 'scheduled' | 'expired' | 'off';

export interface MidPromoStatusResult {
  status: MidPromoRuntimeStatus;
  labelBn: string;
  shouldRenderOnStorefront: boolean;
}

/**
 * Evaluates the truthful live status of the Mid Promo Banner:
 * - বন্ধ: master switch OFF
 * - নির্ধারিত: before scheduleStartAt
 * - মেয়াদ শেষ: after scheduleEndAt
 * - চলছে: master switch ON and inside schedule window (or unscheduled)
 */
export function evaluateMidPromoStatus(
  banner?: Partial<FlashSaleBannerSettings> | null,
  nowMs: number = Date.now()
): MidPromoStatusResult {
  if (!banner || banner.enabled === false) {
    return { status: 'off', labelBn: 'বন্ধ', shouldRenderOnStorefront: false };
  }

  const startStr = String(banner.scheduleStartAt || '').trim();
  const endStr = String(banner.scheduleEndAt || '').trim();

  if (startStr) {
    const startMs = new Date(startStr).getTime();
    if (Number.isFinite(startMs) && nowMs < startMs) {
      return { status: 'scheduled', labelBn: 'নির্ধারিত', shouldRenderOnStorefront: false };
    }
  }

  if (endStr) {
    const endMs = new Date(endStr).getTime();
    if (Number.isFinite(endMs) && nowMs >= endMs) {
      return { status: 'expired', labelBn: 'মেয়াদ শেষ', shouldRenderOnStorefront: false };
    }
  }

  return { status: 'active', labelBn: 'চলছে', shouldRenderOnStorefront: true };
}

/**
 * Checks if a banner matches a given viewport device ('desktop' | 'mobile').
 */
export function matchesMidPromoDevice(
  deviceTarget: MidPromoDeviceTarget | undefined,
  viewport: 'desktop' | 'mobile'
): boolean {
  if (!deviceTarget || deviceTarget === 'all') return true;
  return deviceTarget === viewport;
}

/**
 * Extracts all numeric percentage claims from text (supports ASCII and Bangla numerals).
 */
export function extractDiscountPercentagesFromText(text?: string | null): number[] {
  const ascii = normalizeAsciiDigits(String(text || ''));
  const matches = Array.from(ascii.matchAll(/(\d{1,3})\s*%/g));
  const values: number[] = [];
  for (const m of matches) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0 && n <= 100) {
      values.push(n);
    }
  }
  return values;
}

/**
 * Computes real discount percentage of a single product.
 */
export function getSingleProductDiscountPercent(p: Product): number {
  const orig = Number(p.originalPrice || 0);
  const price = Number(p.price || 0);
  if (!Number.isFinite(orig) || !Number.isFinite(price) || orig <= price || orig <= 0 || price <= 0) {
    return 0;
  }
  const pct = Math.round(((orig - price) / orig) * 100);
  return Math.max(0, Math.min(99, pct));
}

/**
 * Computes real maximum discount % for the banner's chosen destination.
 * - category: only published products in that category
 * - product: that specific product
 * - home / shop / custom / none: storewide published products
 */
export function computeDestinationMaxDiscount(
  destinationType: MidPromoDestinationType | undefined,
  destinationValue: string | undefined,
  products: Product[] = []
): { realMaxPercent: number; matchingProductCount: number } {
  const published = products.filter((p) => isProductPublished(p));

  if (destinationType === 'product' && destinationValue) {
    const prod = published.find((p) => p.id === destinationValue);
    if (!prod) return { realMaxPercent: 0, matchingProductCount: 0 };
    return { realMaxPercent: getSingleProductDiscountPercent(prod), matchingProductCount: 1 };
  }

  if (destinationType === 'category' && destinationValue) {
    const target = destinationValue.trim().toLowerCase();
    const inCat = published.filter(
      (p) =>
        String(p.category || '').trim().toLowerCase() === target ||
        String(p.subcategory || '').trim().toLowerCase() === target
    );
    let maxPct = 0;
    for (const p of inCat) {
      const pct = getSingleProductDiscountPercent(p);
      if (pct > maxPct) maxPct = pct;
    }
    return { realMaxPercent: maxPct, matchingProductCount: inCat.length };
  }

  let maxPct = 0;
  for (const p of published) {
    const pct = getSingleProductDiscountPercent(p);
    if (pct > maxPct) maxPct = pct;
  }
  return { realMaxPercent: maxPct, matchingProductCount: published.length };
}

export interface DiscountHonestyCheck {
  typedMaxPercent: number | null;
  realMaxPercent: number;
  exceedsRealMax: boolean;
  warningBn: string | null;
  suggestedTagBn: string;
}

/**
 * Part 1 §5 HONESTY RULE:
 * Warns in Bangla when a typed percentage exceeds the real maximum discount in the destination,
 * and supplies a one-tap fill string ("আসল সর্বোচ্চ ছাড় বসান"). Never silently alters owner text.
 */
export function checkDiscountTagHonesty(
  discountText: string | undefined,
  destinationType: MidPromoDestinationType | undefined,
  destinationValue: string | undefined,
  products: Product[] = []
): DiscountHonestyCheck {
  const { realMaxPercent } = computeDestinationMaxDiscount(
    destinationType,
    destinationValue,
    products
  );
  const percentages = extractDiscountPercentagesFromText(discountText);
  const typedMaxPercent = percentages.length > 0 ? Math.max(...percentages) : null;
  const exceedsRealMax = typedMaxPercent !== null && typedMaxPercent > realMaxPercent;

  const warningBn = exceedsRealMax
    ? `আসল সর্বোচ্চ ছাড় ${toBanglaDigits(realMaxPercent)}% — লেখাটা মিলিয়ে নিন`
    : null;

  const suggestedTagBn =
    realMaxPercent > 0 ? `${toBanglaDigits(realMaxPercent)}% পর্যন্ত ছাড়` : '';

  return {
    typedMaxPercent,
    realMaxPercent,
    exceedsRealMax,
    warningBn,
    suggestedTagBn,
  };
}

/**
 * Part 1 §7: Checks if a chosen category has 0 published products.
 */
export function checkCategoryEmptyWarning(
  destinationType: MidPromoDestinationType | undefined,
  destinationValue: string | undefined,
  products: Product[] = []
): { isEmptyCategory: boolean; productCount: number; warningBn: string | null } {
  if (destinationType !== 'category' || !destinationValue?.trim()) {
    return { isEmptyCategory: false, productCount: 0, warningBn: null };
  }
  const { matchingProductCount } = computeDestinationMaxDiscount(
    'category',
    destinationValue,
    products
  );
  if (matchingProductCount === 0) {
    return {
      isEmptyCategory: true,
      productCount: 0,
      warningBn: 'এই ক্যাটাগরিতে এখন কোনো পণ্য নেই',
    };
  }
  return {
    isEmptyCategory: false,
    productCount: matchingProductCount,
    warningBn: null,
  };
}

/**
 * Part 1 §6: Resolves a coupon code against the store's real coupons list.
 * An expired or disabled coupon warns in the editor and NEVER renders on the storefront.
 */
export function resolveActiveBannerCoupon(
  couponCode: string | undefined,
  coupons: Coupon[] = [],
  now: Date = new Date()
): {
  coupon: Coupon | null;
  isActive: boolean;
  status: 'none' | 'active' | 'expired' | 'disabled' | 'not_found';
  warningBn: string | null;
} {
  const clean = String(couponCode || '').trim().toUpperCase();
  if (!clean) {
    return { coupon: null, isActive: false, status: 'none', warningBn: null };
  }

  const found = coupons.find((c) => c.code && c.code.trim().toUpperCase() === clean);
  if (!found) {
    return {
      coupon: null,
      isActive: false,
      status: 'not_found',
      warningBn: `কুপন "${clean}" স্টোরে পাওয়া যায়নি — স্টোরফ্রন্টে দেখাবে না`,
    };
  }

  const { status } = classifyCouponStatus(found, now);
  if (status === 'expired') {
    return {
      coupon: found,
      isActive: false,
      status: 'expired',
      warningBn: `কুপন "${found.code}"-এর মেয়াদ শেষ — স্টোরফ্রন্টে দেখাবে না`,
    };
  }
  if (status === 'disabled') {
    return {
      coupon: found,
      isActive: false,
      status: 'disabled',
      warningBn: `কুপন "${found.code}" এখন নিষ্ক্রিয় — স্টোরফ্রন্টে দেখাবে না`,
    };
  }

  return {
    coupon: found,
    isActive: true,
    status: 'active',
    warningBn: null,
  };
}

export interface CountdownParts {
  active: boolean;
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

/**
 * Part 1 §8 & Part 2 §14: Honest countdown to owner's exact deadline.
 * NEVER fakes or auto-resets: at <= 0 returns active: false, expired: true so countdown UI vanishes.
 */
export function computeCountdownParts(
  countdownEnabled: boolean | undefined,
  countdownEndAt: string | undefined,
  nowMs: number = Date.now()
): CountdownParts {
  if (!countdownEnabled || !countdownEndAt || !countdownEndAt.trim()) {
    return { active: false, expired: false, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const endMs = new Date(countdownEndAt).getTime();
  if (!Number.isFinite(endMs)) {
    return { active: false, expired: false, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const diffMs = endMs - nowMs;
  if (diffMs <= 0) {
    return { active: false, expired: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }

  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  return { active: true, expired: false, days, hours, minutes, seconds };
}

/**
 * Part 1 §2(ক): On mobile, if the chosen 3x3 text placement would overlap the focal point
 * or sit awkwardly on a narrow screen (e.g. side-pinned over the subject), falls back to 'bottom-center'.
 * Both the live storefront and the mobile preview call this exact function.
 */
export function resolveMobileOverlayPlacement(
  textPosition: MidPromoTextPosition,
  focalPoint: { x: number; y: number } = { x: 50, y: 50 }
): { effectivePosition: MidPromoTextPosition; fellBackToBottomCenter: boolean } {
  const posMeta = MID_PROMO_TEXT_POSITIONS.find((p) => p.id === textPosition);
  if (!posMeta) {
    return { effectivePosition: 'bottom-center', fellBackToBottomCenter: true };
  }

  // Approximate center of the 3x3 text zone
  const zoneX = posMeta.col === 'left' ? 22 : posMeta.col === 'right' ? 78 : 50;
  const zoneY = posMeta.row === 'top' ? 20 : posMeta.row === 'bottom' ? 80 : 50;

  const distX = Math.abs(zoneX - focalPoint.x);
  const distY = Math.abs(zoneY - focalPoint.y);

  // If the text zone directly covers the focal point (close in both axes) OR is pinned left/right on narrow 360px
  const coversFocalPoint = distX < 28 && distY < 26;
  const sideEdgeRisk = posMeta.col !== 'center' && posMeta.row !== 'bottom';

  if ((coversFocalPoint || sideEdgeRisk) && textPosition !== 'bottom-center') {
    return { effectivePosition: 'bottom-center', fellBackToBottomCenter: true };
  }

  return { effectivePosition: textPosition, fellBackToBottomCenter: false };
}

/**
 * WCAG 2.1 relative luminance & contrast ratio calculation for Layout (গ) "শুধু লেখা".
 */
function hexToRgb(hex: string): [number, number, number] | null {
  const clean = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function computeContrastRatio(bgHex: string, textHex: string): number {
  const bg = hexToRgb(bgHex);
  const fg = hexToRgb(textHex);
  if (!bg || !fg) return 7;
  const l1 = relativeLuminance(bg);
  const l2 = relativeLuminance(fg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function resolveTextOnlyColors(
  bgPreset: 'deep_teal' | 'marigold' | 'warm_ivory' | 'custom' | undefined,
  customBgColor: string | undefined,
  textColorPreset: 'white' | 'dark' | undefined
): {
  bgHex: string;
  textHex: string;
  mutedTextHex: string;
  contrastRatio: number;
  lowContrastWarningBn: string | null;
} {
  const bgHex =
    bgPreset === 'custom' && customBgColor && /^#[0-9a-fA-F]{6}$/.test(customBgColor)
      ? customBgColor
      : bgPreset === 'marigold'
      ? TEXT_ONLY_BG_PRESETS.marigold.hex
      : bgPreset === 'warm_ivory'
      ? TEXT_ONLY_BG_PRESETS.warm_ivory.hex
      : TEXT_ONLY_BG_PRESETS.deep_teal.hex;

  const isDarkText = textColorPreset === 'dark';
  const textHex = isDarkText ? '#1B1B1B' : '#FFFFFF';
  const mutedTextHex = isDarkText ? '#475569' : '#E2E8F0';
  const contrastRatio = computeContrastRatio(bgHex, textHex);
  const lowContrastWarningBn =
    contrastRatio < 4.5
      ? `রঙের কনট্রাস্ট কম (${toBanglaDigits(contrastRatio.toFixed(1))}:১) — লেখা পড়তে কষ্ট হতে পারে`
      : null;

  return { bgHex, textHex, mutedTextHex, contrastRatio, lowContrastWarningBn };
}

/**
 * Computes smart starting overlay darkness (0-100%) from an image's average luminance (0-255).
 * Bright images suggest stronger overlay (~55-68%), dark images suggest lighter overlay (~20-35%).
 */
export function suggestOverlayFromLuminance(avgLuminance0to255: number): number {
  const clamped = Math.max(0, Math.min(255, avgLuminance0to255));
  if (clamped >= 185) return 62;
  if (clamped >= 140) return 52;
  if (clamped >= 95) return 42;
  return 28;
}

/**
 * Checks desktop recommended aspect ratio (1600x500 = 3.2:1) and warns if far off.
 */
export function checkBannerImageAspectRatio(
  width: number,
  height: number,
  target: 'desktop' | 'mobile' = 'desktop'
): { ratio: number; warningBn: string | null } {
  if (!width || !height) return { ratio: 0, warningBn: null };
  const ratio = Math.round((width / height) * 100) / 100;

  if (target === 'desktop') {
    // Recommended 1600x500 (3.2:1); warn if narrower than 1.6:1 or wider than 5.0:1
    if (ratio < 1.6 || ratio > 5.0) {
      return {
        ratio,
        warningBn: `ছবির অনুপাত (${toBanglaDigits(width)}×${toBanglaDigits(height)}) প্রস্তাবিত ১৬০০×৫০০ থেকে অনেকটা ভিন্ন — ক্রপ হতে পারে`,
      };
    }
    return { ratio, warningBn: null };
  }

  // Mobile portrait/square: warn if overly wide (> 1.5:1)
  if (ratio > 1.5) {
    return {
      ratio,
      warningBn: `মোবাইলের ছবিটি চওড়া (${toBanglaDigits(width)}×${toBanglaDigits(height)}) — পোর্ট্রেট বা বর্গাকার ছবি ভালো দেখায়`,
    };
  }
  return { ratio, warningBn: null };
}

export interface CompressedBannerImageResult {
  dataUrl: string;
  width: number;
  height: number;
  originalBytes: number;
  compressedBytes: number;
  sizeKb: number;
  ratioWarningBn: string | null;
  suggestedOverlay: number;
}

/**
 * Resizes and compresses an uploaded banner image in the browser (maxWidth 1600px, quality 0.82),
 * computes average image luminance for smart overlay suggestion, and returns before/after byte sizes.
 */
export async function compressMidPromoImageFile(
  file: File,
  targetOrMaxWidth: 'desktop' | 'mobile' | number = 'desktop',
  maxWidthOrQuality = 1600,
  qualityArg = 0.82
): Promise<CompressedBannerImageResult> {
  const target: 'desktop' | 'mobile' =
    typeof targetOrMaxWidth === 'number'
      ? targetOrMaxWidth <= 1000
        ? 'mobile'
        : 'desktop'
      : targetOrMaxWidth;
  const maxWidth =
    typeof targetOrMaxWidth === 'number' ? targetOrMaxWidth : maxWidthOrQuality;
  const quality =
    typeof targetOrMaxWidth === 'number' && maxWidthOrQuality <= 1
      ? maxWidthOrQuality
      : qualityArg;

  const originalBytes = file.size;
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined') {
    return {
      dataUrl: rawDataUrl,
      width: 1600,
      height: 500,
      originalBytes,
      compressedBytes: originalBytes,
      sizeKb: Math.max(1, Math.round(originalBytes / 1024)),
      ratioWarningBn: null,
      suggestedOverlay: 45,
    };
  }

  return new Promise<CompressedBannerImageResult>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width || 1600;
        const srcH = img.naturalHeight || img.height || 500;
        const limitW = target === 'mobile' ? Math.min(maxWidth, 900) : maxWidth;
        const scale = srcW > limitW ? limitW / srcW : 1;
        const outW = Math.max(1, Math.round(srcW * scale));
        const outH = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            dataUrl: rawDataUrl,
            width: srcW,
            height: srcH,
            originalBytes,
            compressedBytes: originalBytes,
            sizeKb: Math.max(1, Math.round(originalBytes / 1024)),
            ratioWarningBn: checkBannerImageAspectRatio(srcW, srcH, target).warningBn,
            suggestedOverlay: 45,
          });
          return;
        }

        ctx.drawImage(img, 0, 0, outW, outH);

        // Sample average brightness across a small downscaled grid
        let suggestedOverlay = 45;
        try {
          const sampleCanvas = document.createElement('canvas');
          sampleCanvas.width = 24;
          sampleCanvas.height = 24;
          const sctx = sampleCanvas.getContext('2d');
          if (sctx) {
            sctx.drawImage(img, 0, 0, 24, 24);
            const pixels = sctx.getImageData(0, 0, 24, 24).data;
            let lumSum = 0;
            const count = pixels.length / 4;
            for (let i = 0; i < pixels.length; i += 4) {
              lumSum += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
            }
            suggestedOverlay = suggestOverlayFromLuminance(lumSum / Math.max(1, count));
          }
        } catch {
          // Ignore tainted canvas brightness errors
        }

        const mime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
        let dataUrl = canvas.toDataURL(mime, quality);
        if (!dataUrl || dataUrl.length < 32) {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        const base64Body = dataUrl.split(',')[1] || '';
        const compressedBytes = Math.round((base64Body.length * 3) / 4);
        const ratioCheck = checkBannerImageAspectRatio(outW, outH, target);

        resolve({
          dataUrl,
          width: outW,
          height: outH,
          originalBytes,
          compressedBytes,
          sizeKb: Math.max(1, Math.round(compressedBytes / 1024)),
          ratioWarningBn: ratioCheck.warningBn,
          suggestedOverlay,
        });
      } catch {
        resolve({
          dataUrl: rawDataUrl,
          width: img.width || 1600,
          height: img.height || 500,
          originalBytes,
          compressedBytes: originalBytes,
          sizeKb: Math.max(1, Math.round(originalBytes / 1024)),
          ratioWarningBn: null,
          suggestedOverlay: 45,
        });
      }
    };
    img.onerror = () => {
      resolve({
        dataUrl: rawDataUrl,
        width: 0,
        height: 0,
        originalBytes,
        compressedBytes: originalBytes,
        sizeKb: Math.max(1, Math.round(originalBytes / 1024)),
        ratioWarningBn: null,
        suggestedOverlay: 45,
      });
    };
    img.src = rawDataUrl;
  });
}

/**
 * Formats byte size as human-readable KB (Bangla numerals).
 */
export function formatBytesAsKbBn(bytes: number): string {
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${toBanglaDigits(kb)} KB`;
}

export const MID_PROMO_LAYOUT_CHOICES = MID_PROMO_LAYOUT_OPTIONS;

export const MID_PROMO_COLOR_PRESETS: Array<{
  id: 'deep_teal' | 'marigold' | 'warm_ivory';
  labelBn: string;
  hex: string;
}> = [
  { id: 'deep_teal', labelBn: 'ডিপ টিল', hex: '#0E6B5C' },
  { id: 'marigold', labelBn: 'মেরিগোল্ড', hex: '#F2A007' },
  { id: 'warm_ivory', labelBn: 'ওয়ার্ম আইভরি', hex: '#FFF9EC' },
];

export function resolveMidPromoColors(banner?: Partial<FlashSaleBannerSettings> | null): {
  bgHex: string;
  textHex: string;
} {
  const normalized = normalizeMidPromoBanner(banner);
  const resolved = resolveTextOnlyColors(
    normalized.bgPreset,
    normalized.customBgColor,
    normalized.textColorPreset
  );
  return { bgHex: resolved.bgHex, textHex: resolved.textHex };
}

export function resolveMidPromoDestinationSummary(
  banner: Partial<FlashSaleBannerSettings> | null | undefined,
  categories: Array<{ id?: string; name: string; banglaName?: string }> = [],
  products: Product[] = []
): { labelBn: string; resolvedHref: string } {
  const norm = normalizeMidPromoBanner(banner);
  if (norm.destinationType === 'home') {
    return { labelBn: 'হোম', resolvedHref: 'home' };
  }
  if (norm.destinationType === 'shop') {
    return { labelBn: 'সকল পণ্য (শপ)', resolvedHref: 'shop' };
  }
  if (norm.destinationType === 'none') {
    return { labelBn: 'লিংক নেই', resolvedHref: '' };
  }
  if (norm.destinationType === 'category') {
    const found = categories.find(
      (c) =>
        c.name.toLowerCase() === (norm.destinationValue || '').toLowerCase() ||
        c.id === norm.destinationValue
    );
    const val = found?.name || norm.destinationValue || '';
    return {
      labelBn: `ক্যাটাগরি: ${found?.banglaName || found?.name || norm.destinationValue || 'সব'}`,
      resolvedHref: val ? `category:${val}` : 'shop',
    };
  }
  if (norm.destinationType === 'product') {
    const found = products.find((p) => String(p.id) === String(norm.destinationValue));
    const val = found ? String(found.id) : norm.destinationValue || '';
    return {
      labelBn: `পণ্য: ${found?.banglaName || found?.name || norm.destinationValue || ''}`,
      resolvedHref: val ? `product:${val}` : 'shop',
    };
  }
  const customVal = norm.destinationValue || 'shop';
  return {
    labelBn: `লিংক: ${customVal}`,
    resolvedHref: customVal,
  };
}

