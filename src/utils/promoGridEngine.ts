import type {
  Product,
  PromoBannerItem,
  PromoCardDestinationType,
  PromoGridLayoutType,
  PromoGridSettings,
} from '../types/index.ts';
import { isProductPublished } from './storefrontHelpers.ts';

import { toBanglaDigits as _toBanglaDigits, normalizeAsciiDigits } from './formatters.ts';

export function toBanglaDigitsPromo(input: string | number): string {
  return _toBanglaDigits(input);
}

export const PROMO_GRID_LAYOUT_OPTIONS: Array<{
  id: PromoGridLayoutType;
  labelBn: string;
}> = [
  { id: 'classic_1_2', labelBn: 'একটা বড় + দুটো ছোট' },
  { id: 'three_equal', labelBn: 'তিনটা সমান' },
  { id: 'two_equal', labelBn: 'দুটো সমান' },
];

export type PromoCardRuntimeStatus = 'active' | 'scheduled' | 'expired' | 'off';

export interface PromoCardStatusResult {
  status: PromoCardRuntimeStatus;
  labelBn: string;
  isLiveOnStorefront: boolean;
}

function inferPromoDestination(raw?: Partial<PromoBannerItem> | null): {
  destinationType: PromoCardDestinationType;
  destinationValue: string;
  destinationLabel: string;
} {
  if (raw?.destinationType) {
    return {
      destinationType: raw.destinationType,
      destinationValue: String(raw.destinationValue || '').trim(),
      destinationLabel: String(raw.destinationLabel || '').trim(),
    };
  }

  const link = String(raw?.buttonLink || '').trim();
  if (!link) {
    return { destinationType: 'none', destinationValue: '', destinationLabel: '' };
  }

  const lower = link.toLowerCase();
  if (lower === 'home' || lower === '/') {
    return { destinationType: 'home', destinationValue: 'home', destinationLabel: 'হোম' };
  }
  if (lower === 'shop' || lower === '/shop') {
    return { destinationType: 'shop', destinationValue: 'shop', destinationLabel: 'শপ' };
  }
  if (lower.startsWith('category:')) {
    const cat = link.slice('category:'.length).trim();
    return { destinationType: 'category', destinationValue: cat, destinationLabel: cat };
  }
  if (lower.startsWith('product:')) {
    const prodId = link.slice('product:'.length).trim();
    return { destinationType: 'product', destinationValue: prodId, destinationLabel: prodId };
  }
  return {
    destinationType: 'custom',
    destinationValue: link,
    destinationLabel: link,
  };
}

export function buildButtonLinkFromDestination(
  destinationType: PromoCardDestinationType,
  destinationValue: string
): string {
  const val = String(destinationValue || '').trim();
  if (destinationType === 'none') return '';
  if (destinationType === 'home') return 'home';
  if (destinationType === 'shop') return 'shop';
  if (destinationType === 'category') return val ? `category:${val}` : '';
  if (destinationType === 'product') return val ? `product:${val}` : '';
  return val;
}

export type NormalizedPromoCard = PromoBannerItem & {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  discountLine: string;
  backgroundImage: string;
  mobileBackgroundImage: string;
  focalPoint: { x: number; y: number };
  enabled: boolean;
  scheduleStartAt: string;
  scheduleEndAt: string;
  destinationType: PromoCardDestinationType;
  destinationValue: string;
  destinationLabel: string;
  buttonLink: string;
};

/**
 * Normalizes a PromoBannerItem WITHOUT ever modifying or rewriting the owner's stored copy, images, or links.
 */
export function normalizePromoCard(
  raw?: Partial<PromoBannerItem> | null,
  index: number = 0
): NormalizedPromoCard {
  const src = raw && typeof raw === 'object' ? raw : {};
  const dest = inferPromoDestination(src);

  const rawDiscount =
    typeof src.discountLine === 'string'
      ? src.discountLine
      : typeof src.highlightText === 'string'
      ? src.highlightText
      : '';

  const fx =
    typeof src.focalPoint?.x === 'number' && Number.isFinite(src.focalPoint.x)
      ? Math.max(0, Math.min(100, Math.round(src.focalPoint.x)))
      : 50;
  const fy =
    typeof src.focalPoint?.y === 'number' && Number.isFinite(src.focalPoint.y)
      ? Math.max(0, Math.min(100, Math.round(src.focalPoint.y)))
      : 50;

  return {
    ...src,
    id: typeof src.id === 'string' && src.id.trim() ? src.id.trim() : `promo-card-${index + 1}`,
    title: typeof src.title === 'string' ? src.title : '',
    subtitle: typeof src.subtitle === 'string' ? src.subtitle : '',
    badge: typeof src.badge === 'string' ? src.badge : '',
    discountLine: rawDiscount,
    highlightText: rawDiscount,
    backgroundImage:
      typeof src.backgroundImage === 'string' && src.backgroundImage.trim()
        ? src.backgroundImage.trim()
        : typeof (src as any).image === 'string' && (src as any).image.trim()
        ? (src as any).image.trim()
        : typeof (src as any).imageUrl === 'string' && (src as any).imageUrl.trim()
        ? (src as any).imageUrl.trim()
        : '',
    mobileBackgroundImage:
      typeof src.mobileBackgroundImage === 'string' && src.mobileBackgroundImage.trim()
        ? src.mobileBackgroundImage.trim()
        : typeof (src as any).mobileImage === 'string' && (src as any).mobileImage.trim()
        ? (src as any).mobileImage.trim()
        : '',
    focalPoint: { x: fx, y: fy },
    enabled: src.enabled !== false,
    scheduleStartAt: typeof src.scheduleStartAt === 'string' ? src.scheduleStartAt : '',
    scheduleEndAt: typeof src.scheduleEndAt === 'string' ? src.scheduleEndAt : '',
    destinationType: dest.destinationType,
    destinationValue: dest.destinationValue,
    destinationLabel: dest.destinationLabel,
    buttonLink:
      typeof src.buttonLink === 'string' && src.buttonLink.trim() && !src.destinationType
        ? src.buttonLink.trim()
        : buildButtonLinkFromDestination(dest.destinationType, dest.destinationValue),
    showOnDesktop: src.showOnDesktop !== false,
    showOnMobile: src.showOnMobile !== false,
    customBgColor:
      typeof src.customBgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(src.customBgColor.trim())
        ? src.customBgColor.trim()
        : '',
    customTextColor:
      typeof src.customTextColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(src.customTextColor.trim())
        ? src.customTextColor.trim()
        : '',
  };
}

export interface NormalizedPromoGridSettings extends PromoGridSettings {
  enabled: boolean;
  layout: PromoGridLayoutType;
  banners: NormalizedPromoCard[];
}

/**
 * Normalizes PromoGridSettings into ONE canonical object without altering stored owner content.
 * Preserves an explicit empty `banners: []` array when provided; only uses fallbackBanners if missing.
 */
export function normalizePromoGridSettings(
  raw?: Partial<PromoGridSettings> | PromoBannerItem[] | null,
  fallbackBanners: PromoBannerItem[] = []
): NormalizedPromoGridSettings {
  if (!raw) {
    return {
      enabled: true,
      layout: 'classic_1_2',
      showOnDesktop: true,
      showOnMobile: true,
      sectionTitle: '',
      banners: fallbackBanners.map((b, i) => normalizePromoCard(b, i)),
    };
  }

  if (Array.isArray(raw)) {
    return {
      enabled: true,
      layout: 'classic_1_2',
      showOnDesktop: true,
      showOnMobile: true,
      sectionTitle: '',
      banners: raw
        .filter((b): b is PromoBannerItem => Boolean(b && typeof b === 'object'))
        .map((b, i) => normalizePromoCard(b, i)),
    };
  }

  const rawLayout = raw.layout;
  const layout: PromoGridLayoutType =
    rawLayout === 'three_equal' || rawLayout === 'two_equal' || rawLayout === 'classic_1_2'
      ? rawLayout
      : 'classic_1_2';

  const hasExplicitBanners = Array.isArray(raw.banners);
  const sourceList = hasExplicitBanners
    ? raw.banners!.filter((b): b is PromoBannerItem => Boolean(b && typeof b === 'object'))
    : fallbackBanners;

  return {
    ...raw,
    enabled: raw.enabled !== false,
    layout,
    showOnDesktop: raw.showOnDesktop !== false,
    showOnMobile: raw.showOnMobile !== false,
    sectionTitle: typeof raw.sectionTitle === 'string' ? raw.sectionTitle : '',
    banners: sourceList.map((b, i) => normalizePromoCard(b, i)),
    updatedAt: raw.updatedAt,
  };
}

/**
 * Evaluates a single promo card's truthful status:
 * - বন্ধ: active switch OFF
 * - নির্ধারিত: before scheduleStartAt
 * - মেয়াদ শেষ: at/after scheduleEndAt
 * - চলছে: active and inside schedule window (or unscheduled)
 */
export function evaluatePromoCardStatus(
  card?: Partial<PromoBannerItem> | null,
  nowMs: number = Date.now()
): PromoCardStatusResult {
  if (!card || card.enabled === false) {
    return { status: 'off', labelBn: 'বন্ধ', isLiveOnStorefront: false };
  }

  const startStr = String(card.scheduleStartAt || '').trim();
  const endStr = String(card.scheduleEndAt || '').trim();

  if (startStr) {
    const startMs = new Date(startStr).getTime();
    if (Number.isFinite(startMs) && nowMs < startMs) {
      return { status: 'scheduled', labelBn: 'নির্ধারিত', isLiveOnStorefront: false };
    }
  }

  if (endStr) {
    const endMs = new Date(endStr).getTime();
    if (Number.isFinite(endMs) && nowMs >= endMs) {
      return { status: 'expired', labelBn: 'মেয়াদ শেষ', isLiveOnStorefront: false };
    }
  }

  return { status: 'active', labelBn: 'চলছে', isLiveOnStorefront: true };
}

/**
 * Returns ONLY the cards that should render on the live storefront right now,
 * in the editor's exact order. Returns [] if section is disabled or no card is active/in-window.
 */
export function getLiveStorefrontPromoCards(
  settings?: Partial<PromoGridSettings> | null,
  nowMs: number = Date.now()
): NormalizedPromoCard[] {
  const normalized = normalizePromoGridSettings(settings);
  if (normalized.enabled === false) return [];
  return normalized.banners.filter((card) => evaluatePromoCardStatus(card, nowMs).isLiveOnStorefront);
}

/**
 * Plain count summary replacing the deleted donut & broken bar charts: "চলছে N · মোট M"
 */
export function getPromoGridCounts(
  cards: PromoBannerItem[] = [],
  nowMs: number = Date.now()
): { liveCount: number; totalCount: number; summaryBn: string } {
  const totalCount = cards.length;
  const liveCount = cards.filter((c) => evaluatePromoCardStatus(c, nowMs).isLiveOnStorefront).length;
  return {
    liveCount,
    totalCount,
    summaryBn: `চলছে ${toBanglaDigitsPromo(liveCount)} · মোট ${toBanglaDigitsPromo(totalCount)}`,
  };
}

/**
 * Resolves a human-readable destination label for list rows and picker badges.
 */
export function resolvePromoDestinationName(
  card: Partial<PromoBannerItem>,
  products: Product[] = []
): string {
  const norm = normalizePromoCard(card);
  if (norm.destinationType === 'none') return 'কোনোটিই নয়';
  if (norm.destinationType === 'home') return 'হোম';
  if (norm.destinationType === 'shop') return 'শপ';
  if (norm.destinationType === 'category') {
    return norm.destinationLabel || norm.destinationValue || 'ক্যাটাগরি';
  }
  if (norm.destinationType === 'product') {
    const matched = products.find((p) => p.id === norm.destinationValue);
    return matched?.name || norm.destinationLabel || norm.destinationValue || 'পণ্য';
  }
  return norm.destinationLabel || norm.destinationValue || 'কাস্টম লিংক';
}

/**
 * Extracts all numeric percentage claims from free text (supports English & Bangla numerals).
 */
export function extractPromoDiscountPercentages(text?: string | null): number[] {
  const ascii = normalizeAsciiDigits(String(text || ''));
  const matches: number[] = [];
  const regex = /(\d+(?:\.\d+)?)\s*%/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(ascii)) !== null) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val >= 0) {
      matches.push(val);
    }
  }
  return matches;
}

function getPublishedProducts(products: Product[] = []): Product[] {
  return products.filter((p) => isProductPublished(p));
}

function computeProductDiscountPercent(p: Product): number {
  const orig = Number(p.originalPrice || 0);
  const price = Number(p.price || 0);
  if (!Number.isFinite(orig) || !Number.isFinite(price) || orig <= price || orig <= 0) return 0;
  return Math.round(((orig - price) / orig) * 100);
}

/**
 * Computes the REAL maximum discount among published products in the card's destination.
 */
export function computePromoDestinationMaxDiscount(
  destinationType: PromoCardDestinationType | undefined,
  destinationValue: string | undefined,
  products: Product[] = []
): { realMaxPercent: number; matchingProductCount: number } {
  const published = getPublishedProducts(products);
  let scoped = published;

  if (destinationType === 'category' && destinationValue?.trim()) {
    const target = destinationValue.trim().toLowerCase();
    scoped = published.filter((p) => {
      const cat = String(p.category || '').trim().toLowerCase();
      const sub = String(p.subcategory || '').trim().toLowerCase();
      const subSub = String(p.subSubcategory || '').trim().toLowerCase();
      return cat === target || sub === target || subSub === target;
    });
  } else if (destinationType === 'product' && destinationValue?.trim()) {
    scoped = published.filter((p) => p.id === destinationValue.trim());
  }

  let maxPct = 0;
  for (const p of scoped) {
    const pct = computeProductDiscountPercent(p);
    if (pct > maxPct) maxPct = pct;
  }

  return { realMaxPercent: maxPct, matchingProductCount: scoped.length };
}

export interface PromoDiscountHonestyResult {
  typedMaxPercent: number | null;
  realMaxPercent: number;
  exceedsRealMax: boolean;
  warningBn: string | null;
  suggestedLineBn: string;
}

/**
 * Part 1 §2 HONESTY RULE:
 * Warns in Bangla when the typed percentage exceeds the real max discount in the card's destination.
 * Never mutates the owner's text; provides one-tap fill suggestion.
 */
export function checkPromoDiscountHonesty(
  discountText: string | undefined,
  destinationType: PromoCardDestinationType | undefined,
  destinationValue: string | undefined,
  products: Product[] = []
): PromoDiscountHonestyResult {
  const { realMaxPercent } = computePromoDestinationMaxDiscount(
    destinationType,
    destinationValue,
    products
  );
  const percentages = extractPromoDiscountPercentages(discountText);
  const typedMaxPercent = percentages.length > 0 ? Math.max(...percentages) : null;
  const exceedsRealMax = typedMaxPercent !== null && typedMaxPercent > realMaxPercent;

  const warningBn = exceedsRealMax
    ? destinationType === 'category'
      ? `এই ক্যাটাগরিতে সর্বোচ্চ আসল ছাড় ${toBanglaDigitsPromo(realMaxPercent)}% — লেখাটা মিলিয়ে নিন`
      : `সর্বোচ্চ আসল ছাড় ${toBanglaDigitsPromo(realMaxPercent)}% — লেখাটা মিলিয়ে নিন`
    : null;

  const suggestedLineBn =
    realMaxPercent > 0 ? `${toBanglaDigitsPromo(realMaxPercent)}% পর্যন্ত ছাড়` : '';

  return {
    typedMaxPercent,
    realMaxPercent,
    exceedsRealMax,
    warningBn,
    suggestedLineBn,
  };
}

/**
 * Part 1 §2 0-product category warning.
 */
export function checkPromoEmptyCategoryWarning(
  destinationType: PromoCardDestinationType | undefined,
  destinationValue: string | undefined,
  products: Product[] = []
): { isEmptyCategory: boolean; productCount: number; warningBn: string | null } {
  if (destinationType !== 'category' || !destinationValue?.trim()) {
    return { isEmptyCategory: false, productCount: 0, warningBn: null };
  }
  const { matchingProductCount } = computePromoDestinationMaxDiscount(
    'category',
    destinationValue,
    products
  );
  if (matchingProductCount === 0) {
    return {
      isEmptyCategory: true,
      productCount: 0,
      warningBn: 'এই ক্যাটাগরিতে এখন কোনো পণ্য নেই — কার্ডে ক্লিক করলে খালি পেজ দেখাবে',
    };
  }
  return { isEmptyCategory: false, productCount: matchingProductCount, warningBn: null };
}

export interface PromoSlotRecommendation {
  width: number;
  height: number;
  idealRatio: number;
  minRatio: number;
  maxRatio: number;
  labelBn: string;
}

/**
 * Recommended image size per layout slot for desktop (and portrait mobile).
 */
export function getPromoSlotRecommendedSize(
  layout: PromoGridLayoutType,
  cardIndex: number,
  target: 'desktop' | 'mobile' = 'desktop'
): PromoSlotRecommendation {
  if (target === 'mobile') {
    return {
      width: 720,
      height: 900,
      idealRatio: 0.8,
      minRatio: 0.5,
      maxRatio: 1.35,
      labelBn: 'মোবাইল ৭২০×৯০০',
    };
  }

  if (layout === 'classic_1_2') {
    if (cardIndex === 0) {
      return {
        width: 1200,
        height: 900,
        idealRatio: 4 / 3,
        minRatio: 0.85,
        maxRatio: 2.1,
        labelBn: 'বড় কার্ড ১২০০×৯০০',
      };
    }
    return {
      width: 1200,
      height: 520,
      idealRatio: 1200 / 520,
      minRatio: 1.35,
      maxRatio: 3.4,
      labelBn: 'ছোট কার্ড ১২০০×৫২০',
    };
  }

  if (layout === 'two_equal') {
    return {
      width: 1000,
      height: 600,
      idealRatio: 1000 / 600,
      minRatio: 1.05,
      maxRatio: 2.6,
      labelBn: 'কার্ড ১০০০×৬০০',
    };
  }

  // three_equal
  return {
    width: 800,
    height: 600,
    idealRatio: 4 / 3,
    minRatio: 0.85,
    maxRatio: 2.1,
    labelBn: 'কার্ড ৮০০×৬০০',
  };
}

export function checkPromoCardImageAspectRatio(
  width: number,
  height: number,
  layout: PromoGridLayoutType,
  cardIndex: number,
  target: 'desktop' | 'mobile' = 'desktop'
): { ratio: number; isOffRatio: boolean; warningBn: string | null } {
  if (!width || !height) return { ratio: 0, isOffRatio: false, warningBn: null };
  const ratio = Math.round((width / height) * 100) / 100;
  const rec = getPromoSlotRecommendedSize(layout, cardIndex, target);
  if (ratio < rec.minRatio || ratio > rec.maxRatio) {
    return {
      ratio,
      isOffRatio: true,
      warningBn: `ছবির অনুপাত (${toBanglaDigitsPromo(width)}×${toBanglaDigitsPromo(height)}) প্রস্তাবিত ${rec.labelBn} থেকে অনেকটা ভিন্ন — ক্রপ হতে পারে`,
    };
  }
  return { ratio, isOffRatio: false, warningBn: null };
}

export function formatPromoBytesAsKbBn(bytes: number): string {
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${toBanglaDigitsPromo(kb)} KB`;
}

export interface CompressedPromoImageResult {
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  ratioWarningBn: string | null;
}

/**
 * Browser-side image resize & compression for Promo Grid cards (max width 1200px desktop / 900px mobile).
 */
export async function compressPromoCardImageFile(
  file: File,
  layout: PromoGridLayoutType,
  cardIndex: number,
  target: 'desktop' | 'mobile' = 'desktop',
  maxWidth: number = target === 'desktop' ? 1200 : 900,
  quality: number = 0.82
): Promise<CompressedPromoImageResult> {
  const originalBytes = file.size;

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('File read failed'));
    reader.onload = () => {
      const srcUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image'));
      img.onload = () => {
        const origW = img.naturalWidth || img.width;
        const origH = img.naturalHeight || img.height;
        const scale = origW > maxWidth ? maxWidth / origW : 1;
        const width = Math.max(1, Math.round(origW * scale));
        const height = Math.max(1, Math.round(origH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        let outUrl = '';
        try {
          outUrl = canvas.toDataURL('image/webp', quality);
          if (!outUrl.startsWith('data:image/webp')) {
            outUrl = canvas.toDataURL('image/jpeg', quality);
          }
        } catch {
          outUrl = canvas.toDataURL('image/jpeg', quality);
        }

        const base64Body = outUrl.split(',')[1] || '';
        const compressedBytes = Math.round((base64Body.length * 3) / 4);
        const aspect = checkPromoCardImageAspectRatio(width, height, layout, cardIndex, target);

        resolve({
          dataUrl: outUrl,
          originalBytes,
          compressedBytes,
          width,
          height,
          ratioWarningBn: aspect.warningBn,
        });
      };
      img.src = srcUrl;
    };
    reader.readAsDataURL(file);
  });
}
