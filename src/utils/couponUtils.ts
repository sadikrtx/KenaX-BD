import { Coupon, Order } from '../types';
import { deduplicateOrdersById, isNonRevenueOrder } from './salesAnalytics';
import { toBanglaDigits as _toBanglaDigits } from './formatters.ts';

export type CouponComputedStatus = 'active' | 'expiring_soon' | 'expired' | 'disabled';

export interface ResolvedCouponDiscount {
  type: 'percentage' | 'fixed';
  value: number;
  shortLabel: (isBn: boolean) => string;
  headlineLabel: (isBn: boolean) => string;
}

export interface CouponDailyRedemption {
  dateKey: string;
  label: string;
  count: number;
}

export interface OrderCouponAnalytics {
  usageByCode: Map<string, number>;
  discountGivenByCode: Map<string, number>;
  dailyRedemptions: CouponDailyRedemption[];
  totalDatedRedemptions: number;
}

export function toBnDigits(input: string | number): string {
  return _toBanglaDigits(input);
}

export function formatCouponNumber(value: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const formatted = safe.toLocaleString('en-US');
  return isBn ? toBnDigits(formatted) : formatted;
}

export function formatCouponTaka(value: number, isBn: boolean): string {
  return `৳${formatCouponNumber(value, isBn)}`;
}

export function formatCouponDateDisplay(isoDate: string | undefined, isBn: boolean): string {
  if (!isoDate || !isoDate.trim()) return isBn ? 'নির্ধারিত নয়' : 'No expiry';
  const trimmed = isoDate.trim().slice(0, 10);
  return isBn ? toBnDigits(trimmed) : trimmed;
}

/**
 * Resolves a coupon's TRUE discount type and value from its stored fields.
 * Flat-amount coupons are NEVER treated or labelled as percentages.
 */
export function resolveCouponDiscount(coupon: Coupon): ResolvedCouponDiscount {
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
    return {
      type: 'fixed',
      value: val,
      shortLabel: (isBn) => formatCouponTaka(val, isBn),
      headlineLabel: (isBn) =>
        isBn ? `${formatCouponTaka(val, true)} ফ্ল্যাট ছাড়` : `৳${val.toLocaleString('en-US')} Flat Off`,
    };
  }

  const pct = Math.max(
    0,
    Number(
      typeof coupon.discountPercent === 'number' && coupon.discountPercent > 0
        ? coupon.discountPercent
        : coupon.discountValue ?? 0
    ) || 0
  );

  return {
    type: 'percentage',
    value: pct,
    shortLabel: (isBn) => `${formatCouponNumber(pct, isBn)}%`,
    headlineLabel: (isBn) =>
      isBn ? `${formatCouponNumber(pct, true)}% ছাড়` : `${pct}% Off`,
  };
}

export function getCouponMinPurchase(coupon: Coupon): number {
  const raw =
    typeof coupon.minPurchase === 'number'
      ? coupon.minPurchase
      : typeof coupon.minSpend === 'number'
      ? coupon.minSpend
      : 0;
  return Math.max(0, Number(raw) || 0);
}

export function getCouponExpiryDate(coupon: Coupon): string {
  return String(coupon.validUntil || coupon.expiryDate || '').trim();
}

/**
 * Computes integer calendar days remaining until expiry date from `now` at runtime.
 * Returns null if no valid expiry date exists.
 * - `> 0`: days remaining (e.g. 38)
 * - `0`: expires today
 * - `< 0`: expired N days ago
 */
export function getCouponDaysRemaining(expiryIso: string, now: Date = new Date()): number | null {
  if (!expiryIso) return null;
  const match = expiryIso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  let expiryMidnight: Date;
  if (match) {
    expiryMidnight = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  } else {
    const parsed = new Date(expiryIso);
    if (Number.isNaN(parsed.getTime())) return null;
    expiryMidnight = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = expiryMidnight.getTime() - todayMidnight.getTime();
  return Math.round(diffMs / (24 * 60 * 60 * 1000));
}

export const EXPIRING_SOON_DAYS = 30;

/**
 * Classifies a coupon's runtime status:
 * - `!isActive` => 'disabled'
 * - `daysRemaining < 0` => 'expired'
 * - `0 <= daysRemaining <= 30` => 'expiring_soon'
 * - otherwise => 'active'
 */
export function classifyCouponStatus(
  coupon: Coupon,
  now: Date = new Date()
): { status: CouponComputedStatus; daysRemaining: number | null } {
  const expiry = getCouponExpiryDate(coupon);
  const daysRemaining = getCouponDaysRemaining(expiry, now);

  if (!coupon.isActive) {
    return { status: 'disabled', daysRemaining };
  }
  if (daysRemaining !== null && daysRemaining < 0) {
    return { status: 'expired', daysRemaining };
  }
  if (daysRemaining !== null && daysRemaining <= EXPIRING_SOON_DAYS) {
    return { status: 'expiring_soon', daysRemaining };
  }
  return { status: 'active', daysRemaining };
}

/**
 * Computes real coupon usage, total discount given, and dated redemptions strictly
 * from non-cancelled/non-returned/non-fake orders.
 * Never fabricates redemption dates from lifetime counters.
 */
export function computeOrderCouponAnalytics(
  orders: Order[],
  isBn: boolean
): OrderCouponAnalytics {
  const usageByCode = new Map<string, number>();
  const discountGivenByCode = new Map<string, number>();
  const byDate = new Map<string, number>();
  let totalDatedRedemptions = 0;

  const uniqueOrders = deduplicateOrdersById(orders);
  for (const order of uniqueOrders) {
    if (isNonRevenueOrder(order)) continue;
    const code = String(order.couponCode || '').trim().toUpperCase();
    if (!code) continue;

    usageByCode.set(code, (usageByCode.get(code) || 0) + 1);

    const disc = Number(order.discountAmount ?? order.discount ?? 0) || 0;
    if (disc > 0) {
      discountGivenByCode.set(code, (discountGivenByCode.get(code) || 0) + disc);
    }

    if (order.createdAt) {
      const parsed = new Date(order.createdAt);
      if (!Number.isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, '0');
        const d = String(parsed.getDate()).padStart(2, '0');
        const dateKey = `${y}-${m}-${d}`;
        byDate.set(dateKey, (byDate.get(dateKey) || 0) + 1);
        totalDatedRedemptions += 1;
      }
    }
  }

  const dailyRedemptions: CouponDailyRedemption[] = Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([dateKey, count]) => {
      const parsed = new Date(`${dateKey}T00:00:00`);
      let label = dateKey.slice(5);
      try {
        label = parsed.toLocaleDateString(isBn ? 'bn-BD' : 'en-GB', {
          day: '2-digit',
          month: 'short',
        });
      } catch {
        label = isBn ? toBnDigits(dateKey.slice(5)) : dateKey.slice(5);
      }
      return { dateKey, label, count };
    });

  return {
    usageByCode,
    discountGivenByCode,
    dailyRedemptions,
    totalDatedRedemptions,
  };
}

/**
 * Returns the displayed usage count for a coupon without mutating stored data.
 * Matches existing AdminCoupons behaviour (derived strictly from non-cancelled orders).
 */
export function getCouponUsageCount(
  coupon: Coupon,
  usageByCode: Map<string, number>
): number {
  const key = String(coupon.code || '').trim().toUpperCase();
  return usageByCode.get(key) || 0;
}
