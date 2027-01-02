import type { ChatOfferCardSnapshot, Coupon, SiteSettings } from '../types';
import { toBanglaDigits } from '../utils/formatters';

export interface StaffOfferListItem {
  id: string;
  coupon: Coupon;
  snapshot: ChatOfferCardSnapshot;
  sendable: boolean;
  isExpired: boolean;
  isInactive: boolean;
  isUsedUp: boolean;
  statusLabelBn: string;
}

const BN_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

function parseCouponExpiryMs(coupon: Coupon): number | null {
  const iso = String(coupon.expiresAt || '').trim();
  if (iso) {
    const t = Date.parse(iso);
    if (Number.isFinite(t)) return t;
  }
  const rawDate = String(coupon.expiryDate || coupon.validUntil || '').trim();
  if (!rawDate) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    const t = Date.parse(`${rawDate}T23:59:59+06:00`);
    if (Number.isFinite(t)) return t;
  }
  const t = Date.parse(rawDate);
  return Number.isFinite(t) ? t : null;
}

export function formatOfferExpiryBn(rawIsoOrDate?: string | null): string {
  if (!rawIsoOrDate) return 'সীমিত সময়';
  const str = String(rawIsoOrDate).trim();
  if (!str) return 'সীমিত সময়';
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(str)
    ? Date.parse(`${str}T12:00:00+06:00`)
    : Date.parse(str);
  if (!Number.isFinite(ms)) return str;
  const d = new Date(ms);
  const day = toBanglaDigits(d.getDate());
  const month = BN_MONTHS[d.getMonth()] || '';
  const year = toBanglaDigits(d.getFullYear());
  return `মেয়াদ: ${day} ${month} ${year}`;
}

export function formatOfferDiscountLabel(coupon: Coupon): {
  discountLabel: string;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
} {
  const percent =
    coupon.discountType === 'percentage'
      ? Number(coupon.discountValue ?? coupon.discountPercent ?? 0)
      : Number(coupon.discountPercent ?? 0);
  const fixed =
    coupon.discountType === 'fixed'
      ? Number(coupon.discountValue ?? coupon.discountAmount ?? 0)
      : Number(coupon.discountAmount ?? 0);

  if (coupon.discountType === 'percentage' || (!coupon.discountType && percent > 0)) {
    const val = Math.max(0, Math.round(percent));
    return {
      discountLabel: val > 0 ? `${toBanglaDigits(val)}% ছাড়` : 'বিশেষ ছাড়',
      discountType: 'percentage',
      discountValue: val,
    };
  }
  if (fixed > 0) {
    const val = Math.max(0, Math.round(fixed));
    return {
      discountLabel: `৳${toBanglaDigits(val.toLocaleString('en-US'))} ছাড়`,
      discountType: 'fixed',
      discountValue: val,
    };
  }
  return { discountLabel: 'বিশেষ অফার' };
}

export function buildOfferOrderHref(couponCode: string, origin?: string): string {
  const code = String(couponCode || '').trim().toUpperCase();
  const base = origin ? String(origin).replace(/\/+$/, '') : '';
  return code ? `${base}/shop?coupon=${encodeURIComponent(code)}` : `${base}/shop`;
}

function findBannerImageForCoupon(coupon: Coupon, siteSettings?: SiteSettings): string | undefined {
  const direct = String((coupon as any).bannerImage || (coupon as any).imageUrl || '').trim();
  if (direct && /^(https?:\/\/|data:image\/|\/)/i.test(direct)) return direct;

  const codeUpper = String(coupon.code || '').trim().toUpperCase();
  const banners = Array.isArray((siteSettings as any)?.promoBanners)
    ? ((siteSettings as any).promoBanners as Array<Record<string, any>>)
    : [];
  for (const b of banners) {
    const img = String(b?.image || b?.imageUrl || '').trim();
    if (!img || !/^(https?:\/\/|data:image\/|\/)/i.test(img)) continue;
    const text = `${b?.title || ''} ${b?.subtitle || ''} ${b?.link || ''}`.toUpperCase();
    if (codeUpper && text.includes(codeUpper)) return img;
  }
  return undefined;
}

export function toOfferCardSnapshot(
  coupon: Coupon,
  siteSettings?: SiteSettings
): ChatOfferCardSnapshot {
  const code = String(coupon.code || '').trim().toUpperCase();
  const { discountLabel, discountType, discountValue } = formatOfferDiscountLabel(coupon);
  const rawExpiry = coupon.expiresAt || coupon.expiryDate || coupon.validUntil || undefined;
  const minSpend = Number(coupon.minSpend ?? coupon.minPurchase ?? 0);
  const title =
    String((coupon as any).title || '').trim() ||
    (coupon.productName
      ? `${coupon.productName} — ${discountLabel}`
      : `বিশেষ অফার: ${discountLabel}`);
  const bannerImage = findBannerImageForCoupon(coupon, siteSettings);

  return {
    id: String(coupon.id || code),
    offerId: String(coupon.id || code),
    couponCode: code,
    title,
    discountLabel,
    ...(discountType ? { discountType } : {}),
    ...(typeof discountValue === 'number' && discountValue > 0 ? { discountValue } : {}),
    ...(Number.isFinite(minSpend) && minSpend > 0 ? { minSpend: Math.round(minSpend) } : {}),
    expiryLabel: formatOfferExpiryBn(rawExpiry),
    ...(rawExpiry ? { expiresAt: String(rawExpiry) } : {}),
    ...(bannerImage ? { bannerImage } : {}),
    ctaUrl: buildOfferOrderHref(code),
    ctaLabel: 'অর্ডার করুন',
    source: coupon.source === 'negotiation_ai' ? 'negotiation_ai' : 'offer',
  };
}

/**
 * Converts real অফার ও কুপন records into picker items.
 * Expired, inactive, or exhausted coupons stay visible as disabled (never sendable).
 */
export function buildStaffOfferItems(
  coupons: Coupon[] | undefined,
  siteSettings?: SiteSettings,
  nowMs = Date.now()
): StaffOfferListItem[] {
  const list = Array.isArray(coupons) ? coupons : [];
  const items: StaffOfferListItem[] = list
    .filter((c) => c && (c.id || c.code))
    .map((coupon) => {
      const expiryMs = parseCouponExpiryMs(coupon);
      const isExpired = expiryMs !== null && expiryMs < nowMs;
      const used = Number(coupon.usedCount ?? coupon.usageCount ?? 0);
      const limit = Number(coupon.usageLimit ?? 0);
      const isUsedUp =
        Boolean(coupon.singleUse && (coupon.usedAt || coupon.usedOrderId)) ||
        (limit > 0 && used >= limit);
      const isInactive = coupon.isActive === false;
      const sendable = !isExpired && !isInactive && !isUsedUp;

      const statusLabelBn = isExpired
        ? 'মেয়াদ শেষ'
        : isUsedUp
          ? 'ব্যবহার শেষ'
          : isInactive
            ? 'নিষ্ক্রিয়'
            : 'চালু';

      return {
        id: String(coupon.id || coupon.code),
        coupon,
        snapshot: toOfferCardSnapshot(coupon, siteSettings),
        sendable,
        isExpired,
        isInactive,
        isUsedUp,
        statusLabelBn,
      };
    });

  // Sort active sendable offers first, then inactive/expired below
  items.sort((a, b) => Number(b.sendable) - Number(a.sendable));
  return items;
}

export function normalizeMessageOfferCards(msg: any): ChatOfferCardSnapshot[] {
  if (!msg || typeof msg !== 'object') return [];
  const rawList: any[] = [];
  if (Array.isArray(msg.offerCards) && msg.offerCards.length > 0) {
    rawList.push(...msg.offerCards);
  } else if (msg.offerCard && typeof msg.offerCard === 'object') {
    rawList.push(msg.offerCard);
  }

  const out: ChatOfferCardSnapshot[] = [];
  const seen = new Set<string>();
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const couponCode = String(raw.couponCode || raw.code || '').trim().toUpperCase();
    const id = String(raw.id || raw.offerId || couponCode || '').trim();
    if (!id && !couponCode) continue;
    const dedupeKey = id || couponCode;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const title = String(raw.title || '').trim() || `বিশেষ অফার: ${couponCode}`;
    const discountLabel = String(raw.discountLabel || raw.discount || 'বিশেষ ছাড়').trim();
    out.push({
      id: id || couponCode,
      offerId: String(raw.offerId || id || couponCode),
      couponCode,
      title,
      discountLabel,
      ...(raw.discountType === 'percentage' || raw.discountType === 'fixed'
        ? { discountType: raw.discountType }
        : {}),
      ...(typeof raw.discountValue === 'number' && Number.isFinite(raw.discountValue)
        ? { discountValue: raw.discountValue }
        : {}),
      ...(typeof raw.minSpend === 'number' && Number.isFinite(raw.minSpend) && raw.minSpend > 0
        ? { minSpend: Math.round(raw.minSpend) }
        : {}),
      expiryLabel: raw.expiryLabel
        ? String(raw.expiryLabel)
        : formatOfferExpiryBn(raw.expiresAt || raw.expiryDate),
      ...(raw.expiresAt ? { expiresAt: String(raw.expiresAt) } : {}),
      ...(raw.bannerImage ? { bannerImage: String(raw.bannerImage) } : {}),
      ctaUrl: raw.ctaUrl ? String(raw.ctaUrl) : buildOfferOrderHref(couponCode),
      ctaLabel: raw.ctaLabel ? String(raw.ctaLabel) : 'অর্ডার করুন',
      ...(raw.source ? { source: raw.source } : {}),
    });
  }
  return out;
}
