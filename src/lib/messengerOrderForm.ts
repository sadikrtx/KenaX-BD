import type { Coupon, Product, SiteSettings } from '../types';
import { findProductBySlugOrId } from '../utils/urlRouter';

export const MESSENGER_ORDER_FORM_PATH = '/order-form';
export const MAX_ORDER_FORM_QTY = 20;

export type OrderFormArea = 'inside_dhaka' | 'outside_dhaka';

export interface OrderFormQueryParams {
  product: string;
  variant?: string;
  color?: string;
  size?: string;
  qty: number;
  coupon?: string;
  conv?: string;
  channel: 'messenger' | 'website' | 'whatsapp';
  src?: string;
}

export interface BuildOrderFormUrlInput {
  product?: string;
  variant?: string;
  color?: string;
  size?: string;
  qty?: number;
  coupon?: string;
  conv?: string;
  channel?: 'messenger' | 'website' | 'whatsapp';
  src?: string;
}

export function buildOrderFormUrl(
  input: BuildOrderFormUrlInput,
  origin?: string
): string {
  const params = new URLSearchParams();
  if (input.product && String(input.product).trim()) {
    params.set('product', String(input.product).trim());
  }
  if (input.variant && String(input.variant).trim()) {
    params.set('variant', String(input.variant).trim());
  }
  if (input.color && String(input.color).trim()) {
    params.set('color', String(input.color).trim());
  }
  if (input.size && String(input.size).trim()) {
    params.set('size', String(input.size).trim());
  }
  if (typeof input.qty === 'number' && Number.isFinite(input.qty) && input.qty > 1) {
    params.set('qty', String(Math.min(MAX_ORDER_FORM_QTY, Math.max(1, Math.round(input.qty)))));
  }
  if (input.coupon && String(input.coupon).trim()) {
    params.set('coupon', String(input.coupon).trim().toUpperCase());
  }
  if (input.conv && String(input.conv).trim()) {
    params.set('conv', String(input.conv).trim());
  }
  if (input.channel === 'messenger' || input.channel === 'website' || input.channel === 'whatsapp') {
    params.set('channel', input.channel);
  }
  if (input.src && String(input.src).trim()) {
    params.set('src', String(input.src).trim());
  }
  const qs = params.toString();
  const base = origin ? String(origin).replace(/\/+$/, '') : '';
  return `${base}${MESSENGER_ORDER_FORM_PATH}${qs ? `?${qs}` : ''}`;
}

export function parseOrderFormParams(search: string): OrderFormQueryParams {
  const raw = String(search || '').replace(/^\?/, '');
  const p = new URLSearchParams(raw);
  const product = String(
    p.get('product') || p.get('productId') || p.get('p') || p.get('slug') || p.get('id') || ''
  ).trim();
  const variant = String(p.get('variant') || '').trim() || undefined;
  let color = String(p.get('color') || p.get('colour') || '').trim() || undefined;
  let size = String(p.get('size') || '').trim() || undefined;

  // Support combined variant format like "Black/L" or "Black - L"
  if (variant && !color && !size) {
    const parts = variant.split(/[\/|,-]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      color = parts[0];
      size = parts[1];
    }
  }

  const parsedQty = Number(p.get('qty') || 1);
  const qty = Number.isFinite(parsedQty)
    ? Math.min(MAX_ORDER_FORM_QTY, Math.max(1, Math.round(parsedQty)))
    : 1;

  const coupon = String(p.get('coupon') || p.get('code') || '').trim().toUpperCase() || undefined;
  const conv =
    String(p.get('conv') || p.get('conversationId') || p.get('ref') || '').trim() || undefined;
  const rawCh = String(p.get('channel') || '').trim().toLowerCase();
  const channel: 'messenger' | 'website' | 'whatsapp' =
    rawCh === 'whatsapp' ? 'whatsapp' : rawCh === 'website' ? 'website' : 'messenger';
  const src = String(p.get('src') || '').trim() || undefined;

  return { product, variant, color, size, qty, coupon, conv, channel, src };
}

/**
 * Resolves a product from URL parameter (accepts product ID, explicit slug, name-derived slug, or SKU).
 */
export function resolveOrderFormProduct<T extends Product>(
  productParam: string,
  products: T[]
): T | null {
  const active = (Array.isArray(products) ? products : []).filter(
    (p) => p && p.id && p.status !== 'draft' && (p as any).status !== 'archived'
  );
  const q = String(productParam || '').trim();
  if (!q) return null;
  return findProductBySlugOrId(q, active) || null;
}

export function resolveOrderFormDeliveryCharge(
  area: OrderFormArea,
  siteSettings?: Partial<SiteSettings> | null
): number {
  const s = (siteSettings || {}) as any;
  const rawZones = Array.isArray(s.deliveryZones) ? s.deliveryZones : [];
  const insideZone = rawZones.find(
    (z: any) =>
      z &&
      (z.id === 'inside_dhaka' || String(z.name || '').toLowerCase().includes('inside dhaka'))
  );
  const outsideZone = rawZones.find(
    (z: any) =>
      z &&
      (z.id === 'outside_dhaka' || String(z.name || '').toLowerCase().includes('outside dhaka'))
  );

  const insideCandidate =
    s.insideDhakaDeliveryCharge ??
    (insideZone && Number.isFinite(Number(insideZone.charge)) ? insideZone.charge : undefined) ??
    s.insideDhakaDeliveryFee ??
    s.deliveryInsideDhaka ??
    s.deliveryChargeInsideDhaka ??
    s.shippingCostInsideDhaka ??
    s.deliveryCharges?.insideDhaka ??
    70;

  const outsideCandidate =
    s.outsideDhakaDeliveryCharge ??
    (outsideZone && Number.isFinite(Number(outsideZone.charge)) ? outsideZone.charge : undefined) ??
    s.outsideDhakaDeliveryFee ??
    s.deliveryOutsideDhaka ??
    s.deliveryChargeOutsideDhaka ??
    s.shippingCostOutsideDhaka ??
    s.deliveryCharges?.outsideDhaka ??
    130;

  const insideRaw = Number(insideCandidate);
  const outsideRaw = Number(outsideCandidate);
  const inside = Number.isFinite(insideRaw) && insideRaw >= 0 ? Math.round(insideRaw) : 70;
  const outside = Number.isFinite(outsideRaw) && outsideRaw >= 0 ? Math.round(outsideRaw) : 130;
  return area === 'inside_dhaka' ? inside : outside;
}

export interface OrderFormPricingResult {
  unitPrice: number;
  subtotal: number;
  couponDiscount: number;
  deliveryCharge: number;
  totalAmount: number;
  appliedCouponCode: string | null;
  couponError: string | null;
}

function isCouponExpiredNow(coupon: Coupon, nowMs: number): boolean {
  const iso = String(coupon.expiresAt || '').trim();
  if (iso) {
    const t = Date.parse(iso);
    if (Number.isFinite(t) && t < nowMs) return true;
  }
  const rawDate = String(coupon.expiryDate || coupon.validUntil || '').trim();
  if (rawDate) {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? Date.parse(`${rawDate}T23:59:59+06:00`)
      : Date.parse(rawDate);
    if (Number.isFinite(t) && t < nowMs) return true;
  }
  return false;
}

export function computeOrderFormPricing(input: {
  product?: Product | null;
  qty: number;
  area: OrderFormArea;
  couponCode?: string;
  coupons?: Coupon[];
  siteSettings?: Partial<SiteSettings> | null;
  nowMs?: number;
}): OrderFormPricingResult {
  const nowMs = input.nowMs ?? Date.now();
  const qty = Math.min(MAX_ORDER_FORM_QTY, Math.max(1, Math.round(input.qty || 1)));
  const rawPrice = Number(
    (input.product as any)?.discountPrice ?? input.product?.price ?? 0
  );
  const unitPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0;
  const subtotal = unitPrice * qty;
  const deliveryCharge = resolveOrderFormDeliveryCharge(input.area, input.siteSettings);

  let couponDiscount = 0;
  let appliedCouponCode: string | null = null;
  let couponError: string | null = null;

  const code = String(input.couponCode || '').trim().toUpperCase();
  if (code) {
    const match = (input.coupons || []).find(
      (c) => c && String(c.code || '').trim().toUpperCase() === code
    );
    if (!match) {
      couponError = 'কুপন কোডটি সঠিক নয়।';
    } else if (match.isActive === false) {
      couponError = 'এই কুপনটি বর্তমানে বন্ধ আছে।';
    } else if (isCouponExpiredNow(match, nowMs)) {
      couponError = 'এই কুপনের মেয়াদ শেষ হয়ে গেছে।';
    } else {
      const used = Number(match.usedCount ?? match.usageCount ?? 0);
      const limit = Number(match.usageLimit ?? 0);
      const exhausted =
        Boolean(match.singleUse && (match.usedAt || match.usedOrderId)) ||
        (limit > 0 && used >= limit);
      const minSpend = Number(match.minSpend ?? match.minPurchase ?? 0);

      if (exhausted) {
        couponError = 'এই কুপনের ব্যবহার সীমা শেষ হয়ে গেছে।';
      } else if (minSpend > 0 && subtotal < minSpend) {
        couponError = `এই কুপনের জন্য ন্যূনতম ৳${Math.round(minSpend).toLocaleString('en-US')} অর্ডার করতে হবে।`;
      } else {
        const percent =
          match.discountType === 'percentage'
            ? Number(match.discountValue ?? match.discountPercent ?? 0)
            : Number(match.discountPercent ?? 0);
        const fixed =
          match.discountType === 'fixed'
            ? Number(match.discountValue ?? match.discountAmount ?? 0)
            : Number(match.discountAmount ?? 0);

        if (match.discountType === 'percentage' || (!match.discountType && percent > 0)) {
          couponDiscount = Math.round((subtotal * Math.max(0, percent)) / 100);
        } else if (fixed > 0) {
          couponDiscount = Math.round(fixed);
        }
        const maxDisc = Number((match as any).maxDiscount ?? 0);
        if (maxDisc > 0) couponDiscount = Math.min(couponDiscount, Math.round(maxDisc));
        couponDiscount = Math.min(subtotal, Math.max(0, couponDiscount));
        if (couponDiscount > 0) {
          appliedCouponCode = code;
        }
      }
    }
  }

  const totalAmount = Math.max(0, subtotal - couponDiscount + deliveryCharge);
  return {
    unitPrice,
    subtotal,
    couponDiscount,
    deliveryCharge,
    totalAmount,
    appliedCouponCode,
    couponError,
  };
}

export function buildOrderFormDuplicateKey(input: {
  phone: string;
  productId: string;
  qty: number;
  conv?: string;
  color?: string;
  size?: string;
}): string {
  const parts = [
    String(input.phone || '').replace(/\D+/g, ''),
    String(input.productId || '').trim(),
    String(Math.max(1, Math.round(input.qty || 1))),
    String(input.conv || '').trim(),
    String(input.color || '').trim().toLowerCase(),
    String(input.size || '').trim().toLowerCase(),
  ];
  return `kenax_order_form_dup_${parts.join('|')}`;
}
