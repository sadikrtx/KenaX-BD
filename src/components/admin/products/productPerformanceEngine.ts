import type {
  CartActivity,
  CustomerRecord,
  Order,
  Product,
  Review,
  StockLog,
} from '../../../types';
import {
  deduplicateOrdersById,
  getCanonicalOrderBucket,
  isNonRevenueOrder,
  resolveOrderSalesChannel,
} from '../../../utils/salesAnalytics';
import {
  getEffectivePhysicalStock,
  getNormalizedOrderItems,
  isUnverifiedStock,
  matchProductForOrderItem,
  resolveProductThreshold,
  toBnDigits,
} from '../../../utils/inventoryEngine';
import {
  findMatchingVariantIndexForOrderItem,
  formatOrderItemVariantLabel,
  formatVariantValueDisplay,
  resolveProductVariantSchema,
} from '../../../utils/variantSystem';
import {
  UNRECORDED_RETURN_REASON,
  buildTestOrderIdSet,
  computeReturnRatePercent,
  isDamageReturnReason,
  isStockLogExcludedAsTestOrder,
  isTestOrderUnified,
  resolveItemReturnReason,
} from '../../../utils/returnAnalytics';

export type PerformanceDateRange = '7d' | '30d' | '90d' | 'all';

export type ProductPerformanceTab =
  | 'overview'
  | 'orders'
  | 'variants'
  | 'landing-page'
  | 'traffic-funnel'
  | 'stock-log'
  | 'returns'
  | 'damage-lost'
  | 'reviews';

export interface ProductOrderLine {
  order: Order;
  orderId: string;
  createdAt: string;
  timestampMs: number;
  customerName: string;
  customerPhoneRaw: string;
  quantity: number;
  unitPrice: number;
  lineAmount: number;
  unitCost: number | null;
  bucket: ReturnType<typeof getCanonicalOrderBucket>;
  statusGroup: 'delivered' | 'in_progress' | 'cancelled' | 'returned';
  variantLabels: string[];
  note: string;
  returnReason: string;
  isDamagedReturn: boolean;
  isLostOrder: boolean;
  isLandingPageOrder: boolean;
  channel: string;
}

export interface OrdersOverTimePoint {
  key: string;
  label: string;
  total: number;
  delivered: number;
  cancelled: number;
  returned: number;
}

export interface ProductCustomerRow {
  key: string;
  customerName: string;
  maskedPhone: string;
  ordersCount: number;
  totalUnits: number;
  totalSpent: number;
  lastOrderAt: string;
}

export interface ProductVariantRow {
  id: string;
  name: string;
  size: string;
  color: string;
  attributes?: Record<string, string>;
  sku: string;
  stock: number | null;
  unitsSold: number;
  deliveredUnits: number;
  returnedUnits: number;
  returnRatePct: number;
  revenue: number;
}

export interface ProductLandingPageStats {
  configured: boolean;
  enabled: boolean;
  slug: string;
  headline: string;
  visits: number | null;
  orders: number;
  conversionRate: number | null;
  attributedOrders: ProductOrderLine[];
}

export interface ProductTrafficSourceRow {
  channel: string;
  orders: number;
  units: number;
  revenue: number;
  color: string;
}

export interface ProductTrafficFunnelStats {
  viewsTracked: boolean;
  viewsCount: number | null;
  wishlistCount: number;
  cartSessionsCount: number;
  cartUnitsCount: number;
  checkoutCount: number;
  ordersCount: number;
  deliveredOrdersCount: number;
  trafficSources: ProductTrafficSourceRow[];
}

export interface ProductPerformanceData {
  // All-time headline metrics (header)
  physicalStock: number;
  reservedStock: number;
  availableStock: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
  isUnverified: boolean;
  totalSoldUnitsAllTime: number;
  deliveredLast30Days: number;
  estimatedDaysToStockOut: number | null;
  dailySellRate30d: number;

  // Date-range filtered metrics (Overview, Orders, Traffic & Funnel)
  rangeOrderLines: ProductOrderLine[];
  totalOrdersInRange: number;
  totalUnitsInRange: number;
  recentOrders: ProductOrderLine[];
  statusCounts: {
    delivered: number;
    inProgress: number;
    cancelled: number;
    returned: number;
  };
  ordersOverTime: OrdersOverTimePoint[];

  // Financial margin (from real delivered orders in range + real cost price)
  deliveredOrdersCountInRange: number;
  deliveredUnitsInRange: number;
  deliveredRevenue: number;
  deliveredCost: number | null;
  grossMargin: number | null;
  marginPercent: number | null;
  hasRealCostPrice: boolean;
  unitCostPrice: number | null;

  // Customers who ordered this product (within selected range)
  customers: ProductCustomerRow[];

  // Variants (all-time stock + all-time delivered/valid sold units)
  hasVariants: boolean;
  variantRows: ProductVariantRow[];

  // Landing page (separate tab)
  landingPage: ProductLandingPageStats;

  // Traffic & Funnel (separate tab, range-aware)
  trafficFunnel: ProductTrafficFunnelStats;

  // Stock Log (all-time, newest first)
  stockLogs: StockLog[];

  // Returns (separate tab, all-time)
  returnedOrders: ProductOrderLine[];
  returnedUnitsTotal: number;
  returnRatePct: number;
  cancelledOrders: ProductOrderLine[];
  cancelledUnitsTotal: number;

  // Damage & Lost (shared tab, two distinct sections, all-time)
  damageLogs: StockLog[];
  totalDamagedUnits: number;
  damagedValue: number | null;
  lostLogs: StockLog[];
  lostOrders: ProductOrderLine[];
  totalLostUnits: number;
  lostValue: number | null;

  // Reviews (all-time, non-demo)
  reviews: Review[];
  averageRating: number | null;
  reviewCount: number;
  ratingDistribution: Array<{ stars: number; count: number; percent: number }>;
}

const DHAKA_TZ = 'Asia/Dhaka';

export function formatPerfNumber(value: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const formatted = safe.toLocaleString('en-US');
  return isBn ? toBnDigits(formatted) : formatted;
}

export function formatPerfDecimal(value: number, digits: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = safe.toFixed(digits);
  return isBn ? toBnDigits(formatted) : formatted;
}

export function formatPerfTaka(value: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const prefix = safe < 0 ? '-৳' : '৳';
  const formatted = Math.abs(safe).toLocaleString('en-US');
  return `${prefix}${isBn ? toBnDigits(formatted) : formatted}`;
}

export function formatPerfDate(iso: string | null | undefined, isBn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return isBn ? toBnDigits(d.toISOString().slice(0, 10)) : d.toISOString().slice(0, 10);
  }
}

export function formatPerfDateTime(iso: string | null | undefined, isBn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function maskPhoneBangla(raw?: string, isBn = false): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '—';
  const digits = cleaned.replace(/[^\d+]/g, '');
  if (digits.length < 7) return isBn ? toBnDigits(digits) : digits;
  const prefix = digits.slice(0, 5);
  const suffix = digits.slice(-3);
  const masked = `${prefix}•••${suffix}`;
  return isBn ? toBnDigits(masked) : masked;
}

export function getStatusLabelAndTone(
  status: string,
  isBn: boolean
): { label: string; bg: string; text: string; border: string } {
  const bucket = getCanonicalOrderBucket({ orderStatus: status });
  if (bucket === 'delivered') {
    return {
      label: isBn ? 'ডেলিভার্ড' : 'Delivered',
      bg: 'bg-teal-50 dark:bg-teal-950/40',
      text: 'text-[#0F766E] dark:text-teal-300',
      border: 'border-teal-200 dark:border-teal-800',
    };
  }
  if (bucket === 'returned' || bucket === 'failed_delivery') {
    return {
      label: isBn ? 'রিটার্ন' : 'Returned',
      bg: 'bg-orange-50 dark:bg-orange-950/40',
      text: 'text-orange-700 dark:text-orange-300',
      border: 'border-orange-200 dark:border-orange-800',
    };
  }
  if (bucket === 'cancelled' || bucket === 'spam') {
    return {
      label: isBn ? 'বাতিল' : 'Cancelled',
      bg: 'bg-rose-50 dark:bg-rose-950/40',
      text: 'text-[#BE123C] dark:text-rose-300',
      border: 'border-rose-200 dark:border-rose-800',
    };
  }
  if (bucket === 'in_transit' || bucket === 'ready_to_ship') {
    return {
      label: isBn ? 'পথে আছে' : 'In Transit',
      bg: 'bg-sky-50 dark:bg-sky-950/40',
      text: 'text-sky-700 dark:text-sky-300',
      border: 'border-sky-200 dark:border-sky-800',
    };
  }
  if (bucket === 'confirmed' || bucket === 'processing') {
    return {
      label: isBn ? 'কনফার্মড' : 'Confirmed',
      bg: 'bg-indigo-50 dark:bg-indigo-950/40',
      text: 'text-indigo-700 dark:text-indigo-300',
      border: 'border-indigo-200 dark:border-indigo-800',
    };
  }
  return {
    label: isBn ? 'অপেক্ষমাণ' : 'Pending',
    bg: 'bg-amber-50 dark:bg-amber-950/40',
    text: 'text-amber-800 dark:text-amber-300',
    border: 'border-amber-200 dark:border-amber-800',
  };
}

function getDateCutoffMs(range: PerformanceDateRange, nowMs: number): number | null {
  if (range === 'all') return null;
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  return nowMs - days * 24 * 60 * 60 * 1000;
}

function getDhakaDateKey(ms: number): string {
  const d = new Date(ms);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const day = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${day}`;
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function formatBucketLabel(dateKey: string, mode: 'day' | 'week' | 'month', isBn: boolean): string {
  if (mode === 'month') {
    const [y, m] = dateKey.split('-');
    const dt = new Date(Number(y), Math.max(0, Number(m) - 1), 1);
    try {
      return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
        month: 'short',
        year: '2-digit',
      }).format(dt);
    } catch {
      return dateKey;
    }
  }
  const dt = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateKey;
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
    }).format(dt);
  } catch {
    return dateKey.slice(5);
  }
}

function isOrderMarkedLost(order: Order): boolean {
  const fields = [
    order.orderStatus,
    order.fulfillmentStatus,
    order.adminNotes,
    order.notes,
    ...(Array.isArray(order.timeline) ? order.timeline.map((t) => `${t.status} ${t.note || ''}`) : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return (
    /\blost\b/.test(fields) ||
    fields.includes('parcel lost') ||
    fields.includes('হারানো') ||
    fields.includes('লস্ট')
  );
}

function isOrderFromProductLandingPage(order: Order, product: Product): boolean {
  const lpSlug = (product.landingPage?.slug || '').trim().toLowerCase();
  const attr = order.attribution;
  const urls = [
    attr?.firstTouch?.landingUrl,
    attr?.firstTouch?.landingPage,
    attr?.lastTouch?.landingUrl,
    attr?.lastTouch?.landingPage,
    (order as any).landingPageSlug,
    (order as any).landingUrl,
  ]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase());

  if (urls.length === 0) return false;
  return urls.some((u) => {
    if (lpSlug && (u.includes(`lp=${lpSlug}`) || u.includes(`/${lpSlug}`))) return true;
    if (u.includes(`lp=${product.id.toLowerCase()}`)) return true;
    return false;
  });
}

function extractOrderNote(order: Order): string {
  const direct = String(order.adminNotes || order.notes || '').trim();
  if (direct) return direct;
  if (Array.isArray(order.timeline) && order.timeline.length > 0) {
    for (let i = order.timeline.length - 1; i >= 0; i--) {
      const n = String(order.timeline[i]?.note || '').trim();
      if (n) return n;
    }
  }
  return '';
}

const CHANNEL_COLORS: Record<string, string> = {
  Website: '#0F766E',
  'Facebook Ads': '#4F46E5',
  'TikTok Ads': '#7C3AED',
  'Google Ads': '#0284C7',
  WhatsApp: '#059669',
  'Facebook Messenger': '#2563EB',
  'Website ChatBot': '#D97706',
  'Phone / Manual': '#EA580C',
  Telegram: '#0EA5E9',
};

export function computeProductPerformance(params: {
  product: Product;
  orders: Order[];
  stockLogs: StockLog[];
  reviews: Review[];
  customers: CustomerRecord[];
  cartActivities: CartActivity[];
  dateRange: PerformanceDateRange;
  isBn: boolean;
  nowMs?: number;
}): ProductPerformanceData {
  const {
    product,
    orders,
    stockLogs,
    reviews,
    customers,
    cartActivities,
    dateRange,
    isBn,
    nowMs = Date.now(),
  } = params;

  const uniqueOrders = deduplicateOrdersById(orders || []);
  const testOrderIds = buildTestOrderIdSet(uniqueOrders);
  const cutoffMs = getDateCutoffMs(dateRange, nowMs);
  const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;

  const realProductCost =
    typeof product.costPrice === 'number' && Number.isFinite(product.costPrice) && product.costPrice > 0
      ? product.costPrice
      : null;

  const allOrderLines: ProductOrderLine[] = [];

  for (const order of uniqueOrders) {
    if (!order || isTestOrderUnified(order)) continue;

    const rawItems = Array.isArray(order.items) && order.items.length > 0
      ? order.items
      : getNormalizedOrderItems(order);

    let qtySum = 0;
    let amountSum = 0;
    let firstUnitPrice = Number(product.price) || 0;
    let resolvedCost: number | null = realProductCost;
    const variantLabels: string[] = [];
    const matchedReasons: string[] = [];
    let hasDamagedReasonItem = false;

    for (const rawItem of rawItems as any[]) {
      const matched = matchProductForOrderItem([product], rawItem);
      if (!matched) continue;
      const qty = Math.max(1, Number(rawItem.quantity) || 1);
      const uPrice = Number(rawItem.price ?? rawItem.unitPrice ?? product.price) || 0;
      const lineTotal = Number(rawItem.total) > 0 ? Number(rawItem.total) : uPrice * qty;
      qtySum += qty;
      amountSum += lineTotal;
      firstUnitPrice = uPrice;
      if (typeof rawItem.costPrice === 'number' && rawItem.costPrice > 0) {
        resolvedCost = rawItem.costPrice;
      }

      const itemReason = resolveItemReturnReason(rawItem, order);
      if (itemReason && itemReason !== UNRECORDED_RETURN_REASON && !matchedReasons.includes(itemReason)) {
        matchedReasons.push(itemReason);
      }
      if (isDamageReturnReason(itemReason)) {
        hasDamagedReasonItem = true;
      }

      const vParts = [
        rawItem.variant,
        rawItem.selectedVariation,
        rawItem.selectedColor,
        rawItem.selectedSize,
      ]
        .filter((s) => typeof s === 'string' && s.trim().length > 0)
        .map((s) => String(s).trim());
      if (vParts.length > 0) {
        const joined = Array.from(new Set(vParts)).join(' / ');
        if (!variantLabels.includes(joined)) variantLabels.push(joined);
      }
    }

    if (qtySum <= 0) continue;

    const bucket = getCanonicalOrderBucket(order);
    let statusGroup: ProductOrderLine['statusGroup'] = 'in_progress';
    if (bucket === 'delivered') statusGroup = 'delivered';
    else if (bucket === 'returned' || bucket === 'failed_delivery') statusGroup = 'returned';
    else if (bucket === 'cancelled' || bucket === 'spam') statusGroup = 'cancelled';

    const createdAt = order.createdAt || order.updatedAt || '';
    const tsMs = createdAt ? new Date(createdAt).getTime() : 0;
    const resolvedReturnReason =
      matchedReasons.length > 0
        ? matchedReasons.join(', ')
        : typeof order.returnReason === 'string' && order.returnReason.trim()
        ? order.returnReason.trim()
        : UNRECORDED_RETURN_REASON;
    const isDamagedReturn =
      statusGroup === 'returned' &&
      (hasDamagedReasonItem ||
        isDamageReturnReason(resolvedReturnReason) ||
        (order.returnStockDisposition === 'damaged' && matchedReasons.length === 0));

    allOrderLines.push({
      order,
      orderId: order.id,
      createdAt,
      timestampMs: Number.isFinite(tsMs) ? tsMs : 0,
      customerName: String(order.customerName || order.deliveryName || 'Customer').trim(),
      customerPhoneRaw: String(
        order.customerMobile || order.deliveryMobile || order.customerPhone || order.phone || ''
      ).trim(),
      quantity: qtySum,
      unitPrice: firstUnitPrice,
      lineAmount: amountSum,
      unitCost: resolvedCost,
      bucket,
      statusGroup,
      variantLabels,
      note: extractOrderNote(order),
      returnReason: resolvedReturnReason,
      isDamagedReturn,
      isLostOrder: isOrderMarkedLost(order),
      isLandingPageOrder: isOrderFromProductLandingPage(order, product),
      channel: resolveOrderSalesChannel(order),
    });
  }

  // Sort all orders newest first
  allOrderLines.sort((a, b) => b.timestampMs - a.timestampMs);

  // All-time inventory & velocity metrics
  const physicalStock = getEffectivePhysicalStock(product);
  const unverified = isUnverifiedStock(product);
  const { threshold: lowStockThreshold } = resolveProductThreshold(product);

  let reservedStock = 0;
  let totalSoldUnitsAllTime = 0;
  let deliveredLast30Days = 0;

  for (const line of allOrderLines) {
    if (line.statusGroup === 'delivered') {
      totalSoldUnitsAllTime += line.quantity;
      if (line.timestampMs >= thirtyDaysAgoMs) {
        deliveredLast30Days += line.quantity;
      }
    } else if (!isNonRevenueOrder(line.order)) {
      reservedStock += line.quantity;
    }
  }

  const availableStock = Math.max(0, physicalStock - reservedStock);
  const isOutOfStock = !unverified && availableStock <= 0;
  const isLowStock = !unverified && availableStock > 0 && availableStock <= lowStockThreshold;
  const dailySellRate30d = deliveredLast30Days / 30;
  const estimatedDaysToStockOut =
    !unverified && availableStock > 0 && deliveredLast30Days > 0
      ? Math.max(1, Math.round(availableStock / dailySellRate30d))
      : null;

  // Date-range filtered orders (Overview, Orders, Traffic & Funnel)
  const rangeOrderLines = cutoffMs
    ? allOrderLines.filter((l) => l.timestampMs >= cutoffMs)
    : allOrderLines;

  const statusCounts = { delivered: 0, inProgress: 0, cancelled: 0, returned: 0 };
  let totalUnitsInRange = 0;
  let deliveredOrdersCountInRange = 0;
  let deliveredUnitsInRange = 0;
  let deliveredRevenue = 0;
  let deliveredCostSum = 0;
  let hasCostForDelivered = realProductCost !== null;

  for (const line of rangeOrderLines) {
    totalUnitsInRange += line.quantity;
    if (line.statusGroup === 'delivered') {
      statusCounts.delivered += 1;
      deliveredOrdersCountInRange += 1;
      deliveredUnitsInRange += line.quantity;
      deliveredRevenue += line.lineAmount;
      if (line.unitCost !== null && line.unitCost > 0) {
        deliveredCostSum += line.unitCost * line.quantity;
        hasCostForDelivered = true;
      }
    } else if (line.statusGroup === 'cancelled') {
      statusCounts.cancelled += 1;
    } else if (line.statusGroup === 'returned') {
      statusCounts.returned += 1;
    } else {
      statusCounts.inProgress += 1;
    }
  }

  const deliveredCost =
    deliveredUnitsInRange > 0 && hasCostForDelivered ? deliveredCostSum : realProductCost !== null ? 0 : null;
  const grossMargin =
    deliveredCost !== null ? deliveredRevenue - deliveredCost : null;
  const marginPercent =
    grossMargin !== null && deliveredRevenue > 0
      ? Math.round((grossMargin / deliveredRevenue) * 1000) / 10
      : null;

  // Build time-series graph points (only if rangeOrderLines.length > 0)
  const ordersOverTime: OrdersOverTimePoint[] = [];
  if (rangeOrderLines.length > 0) {
    const mode: 'day' | 'week' | 'month' =
      dateRange === '7d' || dateRange === '30d'
        ? 'day'
        : dateRange === '90d'
        ? 'week'
        : 'month';

    const bucketMap = new Map<string, OrdersOverTimePoint>();

    if (mode === 'day') {
      const daysCount = dateRange === '7d' ? 7 : 30;
      for (let i = daysCount - 1; i >= 0; i--) {
        const ms = nowMs - i * 24 * 60 * 60 * 1000;
        const key = getDhakaDateKey(ms);
        bucketMap.set(key, {
          key,
          label: formatBucketLabel(key, 'day', isBn),
          total: 0,
          delivered: 0,
          cancelled: 0,
          returned: 0,
        });
      }
    }

    for (const line of rangeOrderLines) {
      if (!line.timestampMs) continue;
      let key = getDhakaDateKey(line.timestampMs);
      if (mode === 'week') {
        const dt = new Date(line.timestampMs);
        const dayOfWeek = dt.getUTCDay();
        const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
        const weekStartMs = line.timestampMs + mondayOffset * 24 * 60 * 60 * 1000;
        key = getDhakaDateKey(weekStartMs);
      } else if (mode === 'month') {
        key = key.slice(0, 7);
      }

      if (!bucketMap.has(key)) {
        bucketMap.set(key, {
          key,
          label: formatBucketLabel(key, mode, isBn),
          total: 0,
          delivered: 0,
          cancelled: 0,
          returned: 0,
        });
      }
      const pt = bucketMap.get(key)!;
      pt.total += 1;
      if (line.statusGroup === 'delivered') pt.delivered += 1;
      else if (line.statusGroup === 'cancelled') pt.cancelled += 1;
      else if (line.statusGroup === 'returned') pt.returned += 1;
    }

    const sortedKeys = Array.from(bucketMap.keys()).sort();
    for (const k of sortedKeys) {
      ordersOverTime.push(bucketMap.get(k)!);
    }
  }

  // Customers breakdown (within selected range)
  const customerMap = new Map<string, ProductCustomerRow>();
  for (const line of rangeOrderLines) {
    const phoneDigits = line.customerPhoneRaw.replace(/[^\d]/g, '');
    const key = phoneDigits || line.order.customerId || line.customerName.toLowerCase();
    const existing = customerMap.get(key);
    if (!existing) {
      customerMap.set(key, {
        key,
        customerName: line.customerName,
        maskedPhone: maskPhoneBangla(line.customerPhoneRaw, isBn),
        ordersCount: 1,
        totalUnits: line.quantity,
        totalSpent: line.statusGroup === 'cancelled' || line.statusGroup === 'returned' ? 0 : line.lineAmount,
        lastOrderAt: line.createdAt,
      });
    } else {
      existing.ordersCount += 1;
      existing.totalUnits += line.quantity;
      if (line.statusGroup !== 'cancelled' && line.statusGroup !== 'returned') {
        existing.totalSpent += line.lineAmount;
      }
      if (line.createdAt && (!existing.lastOrderAt || line.createdAt > existing.lastOrderAt)) {
        existing.lastOrderAt = line.createdAt;
      }
    }
  }
  const customersList = Array.from(customerMap.values()).sort(
    (a, b) => b.totalSpent - a.totalSpent || b.ordersCount - a.ordersCount
  );

  // Variants breakdown (all-time stock + sold units via unified schema)
  const variantRows: ProductVariantRow[] = [];
  const resolvedSchema = resolveProductVariantSchema(product);
  const baseVariants = resolvedSchema.variants;

  // Build synthetic rows from axes only if product defines axes without variant stock rows
  const effectiveList =
    baseVariants.length > 0
      ? baseVariants.map((v, idx) => ({
          id: v.id || `var-${idx + 1}`,
          name: v.name || `Variant ${idx + 1}`,
          size: v.size || v.attributes?.['সাইজ'] || v.attributes?.['Size'] || '—',
          color: v.color || v.attributes?.['রং'] || v.attributes?.['Color'] || '—',
          attributes: v.attributes,
          sku: v.sku || product.sku || '—',
          stock: typeof v.stock === 'number' ? Math.max(0, v.stock) : null,
          isSynthetic: false,
        }))
      : (() => {
          if (resolvedSchema.axes.length === 0) return [];
          // Build simple flat labels from axes
          let combos: Array<Record<string, string>> = [{}];
          for (const ax of resolvedSchema.axes) {
            const next: Array<Record<string, string>> = [];
            for (const c of combos) {
              for (const val of ax.values) {
                const disp = formatVariantValueDisplay(val, ax.unit, ax.kind);
                if (disp) next.push({ ...c, [ax.typeName]: disp });
              }
            }
            combos = next;
          }
          return combos.map((attrs, idx) => ({
            id: `axis-var-${idx + 1}`,
            name: resolvedSchema.axes.map((ax) => attrs[ax.typeName]).filter(Boolean).join(' · '),
            size: attrs['সাইজ'] || attrs['Size'] || '—',
            color: attrs['রং'] || attrs['Color'] || '—',
            attributes: attrs,
            sku: product.sku || '—',
            stock: null as number | null,
            isSynthetic: true,
          }));
        })();

  const salesByVariantId = new Map<
    string,
    { units: number; delivered: number; returned: number; revenue: number }
  >();

  for (const line of allOrderLines) {
    if (line.statusGroup === 'cancelled') continue;
    const isRet = line.statusGroup === 'returned';
    const isDel = line.statusGroup === 'delivered';

    for (const rawItem of (Array.isArray(line.order.items) ? line.order.items : []) as any[]) {
      if (!matchProductForOrderItem([product], rawItem)) continue;
      const qty = Math.max(1, Number(rawItem.quantity) || 1);
      const rev = Number(rawItem.total) > 0 ? Number(rawItem.total) : (Number(rawItem.price) || 0) * qty;

      const idx = findMatchingVariantIndexForOrderItem(
        effectiveList.map((e) => ({
          id: e.id,
          name: e.name,
          size: e.size !== '—' ? e.size : undefined,
          color: e.color !== '—' ? e.color : undefined,
          attributes: e.attributes,
          sku: e.sku,
          stock: e.stock ?? 0,
        })),
        rawItem
      );

      if (idx !== -1) {
        const key = effectiveList[idx].id;
        const prev = salesByVariantId.get(key) || { units: 0, delivered: 0, returned: 0, revenue: 0 };
        if (isRet) {
          prev.returned += qty;
        } else {
          prev.units += qty;
          prev.revenue += rev;
          if (isDel) prev.delivered += qty;
        }
        salesByVariantId.set(key, prev);
      } else {
        const orphanLabel = formatOrderItemVariantLabel(rawItem);
        if (orphanLabel && effectiveList.length > 0) {
          const orphanKey = `deleted:${orphanLabel.toLowerCase()}`;
          const prev = salesByVariantId.get(orphanKey) || { units: 0, delivered: 0, returned: 0, revenue: 0 };
          if (isRet) {
            prev.returned += qty;
          } else {
            prev.units += qty;
            prev.revenue += rev;
            if (isDel) prev.delivered += qty;
          }
          salesByVariantId.set(orphanKey, prev);
        }
      }
    }
  }

  effectiveList.forEach((v) => {
    const sold = salesByVariantId.get(v.id) || { units: 0, delivered: 0, returned: 0, revenue: 0 };
    variantRows.push({
      id: v.id,
      name: v.name,
      size: v.size,
      color: v.color,
      attributes: v.attributes,
      sku: v.sku,
      stock: v.stock,
      unitsSold: sold.units,
      deliveredUnits: sold.delivered,
      returnedUnits: sold.returned,
      returnRatePct: computeReturnRatePercent(sold.returned, sold.delivered),
      revenue: sold.revenue,
    });
  });

  // Landing Page (separate tab)
  const lp = product.landingPage;
  const lpConfigured = Boolean(lp);
  const lpAttributedOrders = allOrderLines.filter((l) => l.isLandingPageOrder);
  const lpVisits =
    typeof lp?.viewsCount === 'number' && Number.isFinite(lp.viewsCount) && lp.viewsCount > 0
      ? lp.viewsCount
      : null;
  const lpOrdersCount =
    lpAttributedOrders.length > 0
      ? lpAttributedOrders.length
      : typeof lp?.ordersCount === 'number' && lp.ordersCount > 0
      ? lp.ordersCount
      : 0;
  const lpConversion =
    lpVisits !== null && lpVisits > 0
      ? Math.round((lpOrdersCount / lpVisits) * 1000) / 10
      : null;

  const landingPage: ProductLandingPageStats = {
    configured: lpConfigured,
    enabled: Boolean(lp?.enabled),
    slug: lp?.slug || product.slug || product.id,
    headline: lp?.headline || product.banglaName || product.name,
    visits: lpVisits,
    orders: lpOrdersCount,
    conversionRate: lpConversion,
    attributedOrders: lpAttributedOrders,
  };

  // Traffic & Funnel (separate tab, range-aware where timestamps exist)
  let wishlistCount = 0;
  for (const cust of customers || []) {
    if (!Array.isArray(cust?.wishlist)) continue;
    const hasMatch = cust.wishlist.some((w: any) =>
      typeof w === 'string'
        ? w === product.id
        : Boolean(w && (w.id === product.id || (w.sku && product.sku && w.sku === product.sku)))
    );
    if (hasMatch) {
      // Customer wishlist does not store per-item timestamps; if wishlistUpdatedAt exists and range is set, honor it when available
      const updatedAt = (cust as any).wishlistUpdatedAt;
      if (cutoffMs && updatedAt) {
        const ts = new Date(updatedAt).getTime();
        if (Number.isFinite(ts) && ts < cutoffMs) continue;
      }
      wishlistCount += 1;
    }
  }

  let cartSessionsCount = 0;
  let cartUnitsCount = 0;
  for (const cart of cartActivities || []) {
    if (!cart || !Array.isArray(cart.items)) continue;
    if (cutoffMs) {
      const ts = new Date(cart.updatedAt || cart.createdAt || 0).getTime();
      if (Number.isFinite(ts) && ts > 0 && ts < cutoffMs) continue;
    }
    const matchingItems = cart.items.filter(
      (it) =>
        it &&
        (it.productId === product.id ||
          (it.sku && product.sku && it.sku.toLowerCase() === product.sku.toLowerCase()))
    );
    if (matchingItems.length > 0) {
      cartSessionsCount += 1;
      cartUnitsCount += matchingItems.reduce((s, it) => s + Math.max(1, Number(it.quantity) || 1), 0);
    }
  }

  const channelMap = new Map<string, ProductTrafficSourceRow>();
  for (const line of rangeOrderLines) {
    const ch = line.channel || 'Website';
    const prev = channelMap.get(ch) || {
      channel: ch,
      orders: 0,
      units: 0,
      revenue: 0,
      color: CHANNEL_COLORS[ch] || '#64748B',
    };
    prev.orders += 1;
    prev.units += line.quantity;
    if (line.statusGroup !== 'cancelled' && line.statusGroup !== 'returned') {
      prev.revenue += line.lineAmount;
    }
    channelMap.set(ch, prev);
  }
  const trafficSources = Array.from(channelMap.values()).sort((a, b) => b.orders - a.orders);

  const trafficFunnel: ProductTrafficFunnelStats = {
    viewsTracked: false,
    viewsCount: null,
    wishlistCount,
    cartSessionsCount,
    cartUnitsCount,
    checkoutCount: rangeOrderLines.length,
    ordersCount: rangeOrderLines.filter((l) => !l.order.isIncompleteOrder).length,
    deliveredOrdersCount: statusCounts.delivered,
    trafficSources,
  };

  // Stock Log (all-time for this product, newest first; excluding test orders)
  const productStockLogs = (stockLogs || [])
    .filter(
      (l) =>
        l &&
        !isStockLogExcludedAsTestOrder(l, testOrderIds) &&
        (l.productId === product.id ||
          (l.sku && product.sku && l.sku.toLowerCase() === product.sku.toLowerCase()))
    )
    .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());

  // Returns vs Cancelled (strictly separated)
  const returnedOrders = allOrderLines.filter((l) => l.statusGroup === 'returned');
  const returnedUnitsTotal = returnedOrders.reduce((s, l) => s + l.quantity, 0);
  const returnRatePct = computeReturnRatePercent(returnedUnitsTotal, totalSoldUnitsAllTime);
  const cancelledOrders = allOrderLines.filter((l) => l.statusGroup === 'cancelled');
  const cancelledUnitsTotal = cancelledOrders.reduce((s, l) => s + l.quantity, 0);

  // Damage & Lost (all-time, deduped against stock logs for damaged returns)
  const damageLogs = productStockLogs.filter((l) => l.movementType === 'damage');
  const loggedDamagedOrderIds = new Set(damageLogs.map((l) => l.orderId).filter(Boolean));
  const loggedDamagedUnits = damageLogs.reduce(
    (s, l) => s + (typeof l.damagedQty === 'number' && l.damagedQty > 0 ? l.damagedQty : Math.abs(l.quantityChanged || 0)),
    0
  );
  const unloggedReturnedDamagedUnits = returnedOrders
    .filter((o) => o.isDamagedReturn && !loggedDamagedOrderIds.has(o.orderId))
    .reduce((s, o) => s + o.quantity, 0);
  const storedDamagedStock = Math.max(0, Number(product.damagedStock) || 0);
  const totalDamagedUnits = Math.max(loggedDamagedUnits + unloggedReturnedDamagedUnits, storedDamagedStock);
  const damagedValue = realProductCost !== null ? totalDamagedUnits * realProductCost : null;

  const lostLogs = productStockLogs.filter((l) => l.movementType === 'lost');
  const lostOrders = allOrderLines.filter((l) => l.isLostOrder);
  const loggedLostOrderIds = new Set(lostLogs.map((l) => l.orderId).filter(Boolean));
  const loggedLostUnits = lostLogs.reduce((s, l) => s + Math.abs(l.quantityChanged || 0), 0);
  const unloggedLostOrderUnits = lostOrders
    .filter((o) => !loggedLostOrderIds.has(o.orderId))
    .reduce((s, o) => s + o.quantity, 0);
  const storedLostStock = Math.max(0, Number(product.lostStock) || 0);
  const totalLostUnits = Math.max(loggedLostUnits + unloggedLostOrderUnits, storedLostStock);
  const lostValue = realProductCost !== null ? totalLostUnits * realProductCost : null;

  // Reviews (all-time, real non-demo reviews only)
  const productReviews = (reviews || [])
    .filter((r) => r && !r.isDemo && r.productId === product.id)
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  const reviewCount = productReviews.length;
  const averageRating =
    reviewCount > 0
      ? Math.round(
          (productReviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) / reviewCount) * 10
        ) / 10
      : null;

  const ratingDistribution = [5, 4, 3, 2, 1].map((stars) => {
    const count = productReviews.filter((r) => Math.round(Number(r.rating) || 0) === stars).length;
    return {
      stars,
      count,
      percent: reviewCount > 0 ? Math.round((count / reviewCount) * 100) : 0,
    };
  });

  return {
    physicalStock,
    reservedStock,
    availableStock,
    lowStockThreshold,
    isLowStock,
    isOutOfStock,
    isUnverified: unverified,
    totalSoldUnitsAllTime,
    deliveredLast30Days,
    estimatedDaysToStockOut,
    dailySellRate30d,

    rangeOrderLines,
    totalOrdersInRange: rangeOrderLines.length,
    totalUnitsInRange,
    recentOrders: rangeOrderLines.slice(0, 10),
    statusCounts,
    ordersOverTime,

    deliveredOrdersCountInRange,
    deliveredUnitsInRange,
    deliveredRevenue,
    deliveredCost,
    grossMargin,
    marginPercent,
    hasRealCostPrice: realProductCost !== null,
    unitCostPrice: realProductCost,

    customers: customersList,
    hasVariants: variantRows.length > 0,
    variantRows,
    landingPage,
    trafficFunnel,
    stockLogs: productStockLogs,
    returnedOrders,
    returnedUnitsTotal,
    returnRatePct,
    cancelledOrders,
    cancelledUnitsTotal,
    damageLogs,
    totalDamagedUnits,
    damagedValue,
    lostLogs,
    lostOrders,
    totalLostUnits,
    lostValue,
    reviews: productReviews,
    averageRating,
    reviewCount,
    ratingDistribution,
  };
}
