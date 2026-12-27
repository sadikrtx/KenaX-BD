import type { Order } from '../types/index.ts';

function getOrderBucket(order: Order | any): string {
  if (!order) return 'pending';
  const raw = (order.orderStatus || order.status || 'Pending').toString().trim().toLowerCase();
  if (order.isFakeOrder || raw === 'spam' || raw === 'fake order' || raw === 'fake') return 'spam';
  if (raw === 'pending' || raw === 'new' || raw === 'placed' || raw === 'payment verification' || raw === 'unconfirmed' || raw === 'incomplete') return 'pending';
  if (raw === 'follow up' || raw === 'followup' || raw === 'follow_up') return 'follow_up';
  if (raw === 'confirmed') return 'confirmed';
  if (raw === 'processing') return 'processing';
  if (raw === 'ready to ship' || raw === 'ready_to_ship' || raw === 'packed' || raw === 'picked') return 'ready_to_ship';
  if (raw === 'in transit' || raw === 'in_transit' || raw === 'shipped' || raw === 'out for delivery' || raw === 'out_for_delivery') return 'in_transit';
  if (raw === 'delivered' || raw === 'completed') return 'delivered';
  if (raw === 'hold' || raw === 'on hold' || raw === 'on_hold') return 'hold';
  if (raw === 'cancelled' || raw === 'canceled' || raw === 'rejected') return 'cancelled';
  if (raw === 'returned' || raw === 'refunded') return 'returned';
  if (raw === 'failed delivery' || raw === 'failed_delivery') return 'failed_delivery';
  return 'pending';
}

export type OrderTrendRangeDays = 7 | 30 | 90;

export interface ContinuousOrderTrendPoint {
  isoDate: string; // YYYY-MM-DD in Asia/Dhaka
  label: string; // Short axis label, e.g. "Dec 27"
  tooltipLabel: string; // Full date label for hover tooltip
  primary: number; // Revenue (BDT)
  secondary: number; // Order count
  cancelledCount: number;
}

const DHAKA_TZ = 'Asia/Dhaka';

function toDhakaDateKey(dt: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC date key
  }
  return dt.toISOString().slice(0, 10);
}

function formatAxisDate(isoDate: string, isBn: boolean): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: 'numeric',
      month: 'short',
    }).format(dt);
  } catch {
    return isoDate.slice(5);
  }
}

function formatTooltipDate(isoDate: string, isBn: boolean): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(dt);
  } catch {
    return isoDate;
  }
}

/**
 * Generates a continuous daily time series for the last N days (zero-filled
 * for dates without orders) anchored to Asia/Dhaka dates.
 * Revenue excludes Cancelled / Returned / Spam / Failed Delivery orders.
 */
export function buildContinuousOrderTrendSeries(
  orders: Order[],
  days: OrderTrendRangeDays,
  isBn: boolean,
  anchorDate: Date = new Date()
): {
  points: ContinuousOrderTrendPoint[];
  totalRevenue: number;
  totalOrders: number;
  fromIsoDate: string;
  toIsoDate: string;
} {
  const safeDays: OrderTrendRangeDays = days === 7 || days === 90 ? days : 30;
  const todayKey = toDhakaDateKey(anchorDate);
  const anchorMid = new Date(`${todayKey}T12:00:00Z`);

  const buckets = new Map<string, ContinuousOrderTrendPoint>();
  const orderedKeys: string[] = [];

  for (let i = safeDays - 1; i >= 0; i--) {
    const d = new Date(anchorMid.getTime() - i * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    orderedKeys.push(key);
    buckets.set(key, {
      isoDate: key,
      label: formatAxisDate(key, isBn),
      tooltipLabel: formatTooltipDate(key, isBn),
      primary: 0,
      secondary: 0,
      cancelledCount: 0,
    });
  }

  const excludedBuckets = new Set(['cancelled', 'returned', 'failed_delivery', 'spam']);

  for (const o of Array.isArray(orders) ? orders : []) {
    if (!o?.createdAt) continue;
    const dt = new Date(o.createdAt);
    if (Number.isNaN(dt.getTime())) continue;
    const key = toDhakaDateKey(dt);
    const point = buckets.get(key);
    if (!point) continue;

    const bucket = getOrderBucket(o);
    point.secondary += 1;
    if (excludedBuckets.has(bucket)) {
      point.cancelledCount += 1;
    } else {
      const amt = Number(o.totalAmount ?? 0);
      point.primary += Number.isFinite(amt) && amt > 0 ? amt : 0;
    }
  }

  const points = orderedKeys.map((k) => buckets.get(k)!);
  const totalRevenue = points.reduce((s, p) => s + p.primary, 0);
  const totalOrders = points.reduce((s, p) => s + p.secondary, 0);

  return {
    points,
    totalRevenue,
    totalOrders,
    fromIsoDate: orderedKeys[0] || todayKey,
    toIsoDate: orderedKeys[orderedKeys.length - 1] || todayKey,
  };
}

export interface ConfirmedOrdersKpiSummary {
  count: number;
  totalValue: number;
  avgOrderValue: number;
  codCount: number;
  prepaidCount: number;
  uniqueCustomers: number;
}

/**
 * Computes KPI metrics strictly from orders currently in the Confirmed stage.
 */
export function computeConfirmedOrdersKpis(orders: Order[]): ConfirmedOrdersKpiSummary {
  const confirmed = (Array.isArray(orders) ? orders : []).filter(
    (o) => o && getOrderBucket(o) === 'confirmed'
  );
  const count = confirmed.length;
  const totalValue = confirmed.reduce((s, o) => {
    const amt = Number(o.totalAmount ?? 0);
    return s + (Number.isFinite(amt) && amt > 0 ? amt : 0);
  }, 0);
  const avgOrderValue = count > 0 ? Math.round(totalValue / count) : 0;

  let codCount = 0;
  let prepaidCount = 0;
  const customers = new Set<string>();

  for (const o of confirmed) {
    const pm = String(o.paymentMethod || '').trim().toLowerCase();
    const isPaid =
      String(o.paymentStatus || '').toLowerCase() === 'paid' ||
      (pm !== '' && pm !== 'cod' && !pm.includes('cash on delivery'));
    if (isPaid) prepaidCount += 1;
    else codCount += 1;

    const mob = String(o.customerMobile || o.deliveryMobile || '').replace(/\D+/g, '');
    if (mob) customers.add(mob);
  }

  return {
    count,
    totalValue,
    avgOrderValue,
    codCount,
    prepaidCount,
    uniqueCustomers: customers.size,
  };
}
