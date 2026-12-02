import type { Order, OrderItem, Product, StockLog } from '../types/index.ts';
import { isRealTestOrder } from './dashboardOverviewHelpers.ts';
import {
  deduplicateOrdersById,
  getCanonicalOrderBucket,
  isUnifiedTestOrder,
} from './salesAnalytics.ts';

// ============================================================================
// Single Source of Truth for Return Reasons, Return Rates & Damage Analytics
// Shared by Product List, Product Performance, Order Return Picker, and Reports
// ============================================================================

export const RETURN_REASON_OPTIONS = [
  'ড্যামেজ',
  'কাস্টমার নেয়নি',
  'ভুল প্রোডাক্ট গেছে',
  'সাইজ-কালার সমস্যা',
  'কোয়ালিটি সমস্যা',
  'অন্যান্য',
] as const;

export type CanonicalReturnReason = (typeof RETURN_REASON_OPTIONS)[number];

export const UNRECORDED_RETURN_REASON = 'কারণ নেই';

export const RETURN_REASON_BREAKDOWN_ORDER: readonly string[] = [
  ...RETURN_REASON_OPTIONS,
  UNRECORDED_RETURN_REASON,
];

export function isDamageReturnReason(reason: string | undefined | null): boolean {
  return String(reason || '').trim() === 'ড্যামেজ';
}

export function isTestOrderUnified(order: Order | null | undefined | any): boolean {
  return isUnifiedTestOrder(order) || isRealTestOrder(order);
}

export function isReturnedOrderBucket(order: Order | null | undefined): boolean {
  if (!order) return false;
  const b = getCanonicalOrderBucket(order);
  return b === 'returned' || b === 'failed_delivery';
}

export function isDeliveredOrderBucket(order: Order | null | undefined): boolean {
  if (!order) return false;
  return getCanonicalOrderBucket(order) === 'delivered';
}

/**
 * Sanitizes a stored return reason string.
 * Rejects empty values and raw numeric/error codes (e.g. "544", "#544", "ERR_544")
 * that contain no meaningful text, returning null so callers fall back to "কারণ নেই".
 */
export function sanitizeReturnReasonText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (!cleaned) return null;
  // Reject strings with no Bengali or Latin letters (e.g. "544", "#544", "12-34")
  if (!/[A-Za-z\u0980-\u09FF]/.test(cleaned)) return null;
  // Reject raw code-like tokens such as "ERR_544", "CODE-544", "STATUS:544"
  if (/^(?:err|error|code|status|ref|id)[\s:#_-]*\d+$/i.test(cleaned)) return null;
  return cleaned;
}

/**
 * Resolves the stored return reason for an order item without ever guessing.
 * Checks item.returnReason first, then order.returnReason.
 * Past returns without an explicit valid text reason strictly resolve to "কারণ নেই".
 */
export function resolveItemReturnReason(
  item: Partial<OrderItem> | Record<string, any> | null | undefined,
  order: Partial<Order> | null | undefined
): string {
  const itemReason = sanitizeReturnReasonText(item?.returnReason);
  if (itemReason) return itemReason;
  const orderReason = sanitizeReturnReasonText(order?.returnReason);
  if (orderReason) return orderReason;
  return UNRECORDED_RETURN_REASON;
}

/**
 * Maps a resolved return reason into one of the 6 canonical reasons or "কারণ নেই".
 * Never guesses a canonical category when reason is missing/empty/numeric code;
 * non-empty legacy custom text maps cleanly to "অন্যান্য" in the breakdown.
 */
export function classifyReturnReasonBucket(reason: string | null | undefined): string {
  const trimmed = sanitizeReturnReasonText(reason);
  if (!trimmed || trimmed === UNRECORDED_RETURN_REASON) {
    return UNRECORDED_RETURN_REASON;
  }
  for (const opt of RETURN_REASON_OPTIONS) {
    if (trimmed === opt) return opt;
  }
  return 'অন্যান্য';
}

/**
 * Computes Return Rate (%) bounded cleanly in [0, 100]:
 * returnedQty / (deliveredQty + returnedQty) * 100, rounded to 1 decimal place.
 */
export function computeReturnRatePercent(returnedQty: number, deliveredQty: number): number {
  const ret = Math.max(0, Number(returnedQty) || 0);
  const del = Math.max(0, Number(deliveredQty) || 0);
  if (ret <= 0) return 0;
  const denom = del + ret;
  if (denom <= 0) return 0;
  return Math.round((ret / denom) * 1000) / 10;
}

export function applyReturnReasonsToOrderItems(
  order: Order | undefined,
  perItemReasons: Record<number, string>,
  fallbackReason?: string
): OrderItem[] {
  const items = Array.isArray(order?.items) ? order!.items : [];
  const cleanFallback = String(fallbackReason || '').trim();
  return items.map((item, idx) => {
    const picked = String(perItemReasons[idx] || cleanFallback || item.returnReason || '').trim();
    if (!picked) {
      const { returnReason: _omit, ...rest } = item;
      return rest as OrderItem;
    }
    return {
      ...item,
      returnReason: picked,
    };
  });
}

export function summarizeReturnReasonsForOrder(
  items: OrderItem[],
  fallbackReason?: string
): string {
  const reasons = Array.from(
    new Set(
      items
        .map((it) => sanitizeReturnReasonText(it.returnReason))
        .filter((v): v is string => Boolean(v))
    )
  );
  if (reasons.length > 0) return reasons.join(', ');
  return sanitizeReturnReasonText(fallbackReason) || '';
}

export function buildTestOrderIdSet(orders: Order[] = []): Set<string> {
  const set = new Set<string>();
  for (const o of orders || []) {
    if (!o) continue;
    if (isTestOrderUnified(o)) {
      if (o.id) set.add(String(o.id).trim());
      if (o.siteOrderNumber) set.add(String(o.siteOrderNumber).trim());
    }
  }
  return set;
}

export function isStockLogExcludedAsTestOrder(
  log: StockLog | null | undefined,
  testOrderIds: Set<string>
): boolean {
  if (!log) return true;
  const oid = String(log.orderId || '').trim();
  if (!oid) return false;
  if (testOrderIds.has(oid)) return true;
  return /\b(test|testing|demo|verify|verification|qa|sample|dummy)\b|টেস্ট|পরীক্ষা|ডেমো/i.test(
    oid
  );
}

export function matchCatalogProductForItem(products: Product[], item: any): Product | undefined {
  if (!item || !Array.isArray(products) || products.length === 0) return undefined;
  const itemId = String(item.productId || item.id || '').trim();
  const itemSku = String(item.sku || '').trim().toLowerCase();
  const itemName = String(item.productName || item.name || '').trim().toLowerCase();

  return products.find((p) => {
    if (!p) return false;
    if (itemId && p.id === itemId) return true;
    if (itemSku && p.sku && p.sku.trim().toLowerCase() === itemSku) return true;
    if (itemName) {
      if (p.name && p.name.trim().toLowerCase() === itemName) return true;
      if (p.banglaName && p.banglaName.trim().toLowerCase() === itemName) return true;
    }
    return false;
  });
}

export function getNormalizedReturnOrderItems(order: Order | any): Array<{
  productId: string;
  sku: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  returnReason?: string;
  rawItem: any;
}> {
  if (Array.isArray(order?.items) && order.items.length > 0) {
    return order.items.map((item: any) => ({
      productId: String(item.productId || item.id || ''),
      sku: String(item.sku || ''),
      productName: String(item.productName || item.name || 'Product'),
      quantity: Math.max(1, Number(item.quantity) || 1),
      unitPrice: Number(item.price ?? item.unitPrice ?? 0) || 0,
      returnReason: typeof item.returnReason === 'string' ? item.returnReason : undefined,
      rawItem: item,
    }));
  }
  if (order?.productId || order?.productName || order?.sku) {
    return [
      {
        productId: String(order.productId || ''),
        sku: String(order.sku || ''),
        productName: String(order.productName || 'Product'),
        quantity: Math.max(1, Number(order.quantity) || 1),
        unitPrice: Number(order.price ?? order.totalAmount ?? 0) || 0,
        returnReason: typeof order.returnReason === 'string' ? order.returnReason : undefined,
        rawItem: order,
      },
    ];
  }
  return [];
}

export function inferStockLogMovementTypeSimple(log: StockLog): string {
  if (log.movementType) return log.movementType;
  const reason = String(log.reason || '').toLowerCase();
  if (reason.includes('ড্যামেজ') || reason.includes('damage')) return 'damage';
  if (reason.includes('লস্ট') || reason.includes('lost') || reason.includes('হারানো')) return 'lost';
  return 'other';
}

export interface ProductReturnSummary {
  productId: string;
  name: string;
  deliveredUnits: number;
  returnedUnits: number;
  returnedOrdersCount: number;
  returnRatePct: number;
  damagedUnits: number;
  returnedAmount: number;
}

export interface ReturnReasonBreakdownRow {
  reason: string;
  units: number;
  ordersCount: number;
}

export interface UnifiedReturnAndDamageDataset {
  byProductId: Record<string, ProductReturnSummary>;
  rankingByReturns: ProductReturnSummary[];
  rankingByDamage: ProductReturnSummary[];
  reasonBreakdown: ReturnReasonBreakdownRow[];
  totalDeliveredUnits: number;
  totalReturnedUnits: number;
  totalReturnedOrdersCount: number;
  overallReturnRatePct: number;
  totalDamagedUnits: number;
  topReturnedProduct: ProductReturnSummary | null;
}

/**
 * Resolves the effective damaged unit count for a stock log entry.
 * 0-change manual damage logs (e.g. 99 -> 99, quantityChanged === 0) are treated
 * as notes only and return 0 so they never inflate Reports damage totals.
 * Only explicit return-order-to-damage routing (with orderId + damagedQty > 0)
 * may count when stock was already deducted upon delivery.
 */
export function resolveEffectiveDamageLogQty(log?: StockLog | null): number {
  if (!log) return 0;
  const hasExplicitChange =
    typeof log.quantityChanged === 'number' && Number.isFinite(log.quantityChanged);
  const hasStockPair =
    typeof log.previousStock === 'number' &&
    Number.isFinite(log.previousStock) &&
    typeof log.newStock === 'number' &&
    Number.isFinite(log.newStock);

  const actualDelta = hasExplicitChange
    ? Math.abs(Math.round(log.quantityChanged))
    : hasStockPair
    ? Math.abs(Math.round(log.previousStock - log.newStock))
    : 0;

  if (actualDelta > 0) {
    return actualDelta;
  }

  // Zero stock change: only allow if explicitly routed from a Returned order
  const reasonLower = String(log.reason || '').toLowerCase();
  const isReturnRoutedDamage =
    Boolean(log.orderId) &&
    (reasonLower.includes('রিটার্ন') || reasonLower.includes('return'));
  if (isReturnRoutedDamage && Number(log.damagedQty) > 0) {
    return Math.abs(Math.round(Number(log.damagedQty)));
  }

  return 0;
}

/**
 * Single shared calculation for per-product returns, return rate (%), damage count,
 * rankings across ALL products, and reason breakdown ("কারণ অনুযায়ী ভাগ").
 */
export function computeUnifiedReturnAndDamageStats(params: {
  products: Product[];
  orders: Order[];
  stockLogs?: StockLog[];
  excludeTestOrders?: boolean;
  includeAllProductsInRankings?: boolean;
  isWithinDateFn?: (iso?: string) => boolean;
  productFilterFn?: (product: Product) => boolean;
  orderFilterFn?: (order: Order) => boolean;
  useProductStoredDamagedBaseline?: boolean;
}): UnifiedReturnAndDamageDataset {
  const {
    products = [],
    orders = [],
    stockLogs = [],
    excludeTestOrders = true,
    isWithinDateFn = () => true,
    productFilterFn = () => true,
    orderFilterFn = () => true,
    useProductStoredDamagedBaseline = true,
  } = params;

  const uniqueOrders = deduplicateOrdersById(orders || []);
  const testOrderIds = buildTestOrderIdSet(uniqueOrders);

  const byProductId: Record<string, ProductReturnSummary> = {};
  const returnedOrderSets = new Map<string, Set<string>>();

  const filteredProducts = products.filter((p) => Boolean(p && p.id && productFilterFn(p)));
  for (const p of filteredProducts) {
    byProductId[p.id] = {
      productId: p.id,
      name: p.banglaName || p.name || 'পণ্য',
      deliveredUnits: 0,
      returnedUnits: 0,
      returnedOrdersCount: 0,
      returnRatePct: 0,
      damagedUnits: 0,
      returnedAmount: 0,
    };
    returnedOrderSets.set(p.id, new Set<string>());
  }

  const reasonCounts = new Map<string, { units: number; orderIds: Set<string> }>();
  for (const label of RETURN_REASON_BREAKDOWN_ORDER) {
    reasonCounts.set(label, { units: 0, orderIds: new Set<string>() });
  }

  let totalDeliveredUnits = 0;
  let totalReturnedUnits = 0;
  let totalReturnedOrdersCount = 0;

  // Track orderId+productId already logged as damage in stockLogs to prevent double counting
  const loggedDamagedOrderProductKeys = new Set<string>();
  const loggedDamageByProduct = new Map<string, number>();

  for (const log of stockLogs || []) {
    if (!log) continue;
    if (excludeTestOrders && isStockLogExcludedAsTestOrder(log, testOrderIds)) continue;
    if (!isWithinDateFn(log.timestamp)) continue;
    const mType = inferStockLogMovementTypeSimple(log);
    if (mType !== 'damage') continue;

    const qty = resolveEffectiveDamageLogQty(log);
    if (qty <= 0) continue;

    const matchedProd = products.find(
      (p) => p.id === log.productId || (log.sku && p.sku && p.sku === log.sku)
    );
    if (matchedProd && !productFilterFn(matchedProd)) continue;

    const targetId = matchedProd?.id || log.productId;
    if (targetId && byProductId[targetId]) {
      loggedDamageByProduct.set(targetId, (loggedDamageByProduct.get(targetId) || 0) + qty);
      byProductId[targetId].damagedUnits += qty;
    }
    if (log.orderId && targetId) {
      loggedDamagedOrderProductKeys.add(`${log.orderId}::${targetId}`);
    }
  }

  const unloggedDamagedByProduct = new Map<string, number>();

  for (const order of uniqueOrders) {
    if (!order) continue;
    if (excludeTestOrders && isTestOrderUnified(order)) continue;
    if (!isWithinDateFn(order.createdAt || (order as any).date || order.updatedAt)) continue;
    if (!orderFilterFn(order)) continue;

    const items = getNormalizedReturnOrderItems(order);
    if (isDeliveredOrderBucket(order)) {
      for (const item of items) {
        const matched = matchCatalogProductForItem(products, item);
        if (matched && !productFilterFn(matched)) continue;
        totalDeliveredUnits += item.quantity;
        if (matched && byProductId[matched.id]) {
          byProductId[matched.id].deliveredUnits += item.quantity;
        }
      }
      continue;
    }

    if (isReturnedOrderBucket(order)) {
      totalReturnedOrdersCount += 1;
      for (const item of items) {
        const matched = matchCatalogProductForItem(products, item);
        if (matched && !productFilterFn(matched)) continue;

        const qty = item.quantity;
        totalReturnedUnits += qty;

        const rawReason = resolveItemReturnReason(item.rawItem, order);
        const bucketReason = classifyReturnReasonBucket(rawReason);
        const rStat = reasonCounts.get(bucketReason) || { units: 0, orderIds: new Set<string>() };
        rStat.units += qty;
        rStat.orderIds.add(order.id);
        reasonCounts.set(bucketReason, rStat);

        if (matched && byProductId[matched.id]) {
          const entry = byProductId[matched.id];
          entry.returnedUnits += qty;
          entry.returnedAmount += item.unitPrice * qty;
          returnedOrderSets.get(matched.id)?.add(order.id);

          const isDamagedItem =
            isDamageReturnReason(rawReason) ||
            (order.returnStockDisposition === 'damaged' &&
              (!item.returnReason || isDamageReturnReason(item.returnReason)));

          if (isDamagedItem && !loggedDamagedOrderProductKeys.has(`${order.id}::${matched.id}`)) {
            entry.damagedUnits += qty;
            unloggedDamagedByProduct.set(
              matched.id,
              (unloggedDamagedByProduct.get(matched.id) || 0) + qty
            );
          }
        }
      }
    }
  }

  for (const [productId, idSet] of returnedOrderSets.entries()) {
    const entry = byProductId[productId];
    if (!entry) continue;
    entry.returnedOrdersCount = idSet.size;
    entry.returnRatePct = computeReturnRatePercent(entry.returnedUnits, entry.deliveredUnits);

    if (useProductStoredDamagedBaseline) {
      const prod = filteredProducts.find((p) => p.id === productId);
      const storedDamaged = Math.max(0, Number(prod?.damagedStock) || 0);
      if (storedDamaged > entry.damagedUnits) {
        entry.damagedUnits = storedDamaged;
      }
    }
  }

  const allSummaries = Object.values(byProductId);
  const rankingByReturns = [...allSummaries].sort(
    (a, b) =>
      b.returnedUnits - a.returnedUnits ||
      b.returnRatePct - a.returnRatePct ||
      a.name.localeCompare(b.name)
  );
  const rankingByDamage = [...allSummaries].sort(
    (a, b) =>
      b.damagedUnits - a.damagedUnits ||
      b.returnedUnits - a.returnedUnits ||
      a.name.localeCompare(b.name)
  );

  const reasonBreakdown: ReturnReasonBreakdownRow[] = RETURN_REASON_BREAKDOWN_ORDER.map((reason) => {
    const stat = reasonCounts.get(reason);
    return {
      reason,
      units: stat?.units || 0,
      ordersCount: stat?.orderIds.size || 0,
    };
  });

  const totalDamagedUnits = allSummaries.reduce((sum, r) => sum + r.damagedUnits, 0);
  const topReturnedProduct =
    rankingByReturns.length > 0 && rankingByReturns[0].returnedUnits > 0
      ? rankingByReturns[0]
      : null;

  return {
    byProductId,
    rankingByReturns,
    rankingByDamage,
    reasonBreakdown,
    totalDeliveredUnits,
    totalReturnedUnits,
    totalReturnedOrdersCount,
    overallReturnRatePct: computeReturnRatePercent(totalReturnedUnits, totalDeliveredUnits),
    totalDamagedUnits,
    topReturnedProduct,
  };
}
