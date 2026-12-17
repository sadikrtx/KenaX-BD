import type { CartActivity, Order, Product, ProductVariant, StockLog, StockMovementType, Supplier } from '../types/index.ts';
import {
  deduplicateOrdersById,
  getCanonicalOrderBucket,
  isNonRevenueOrder,
  isUnifiedTestOrder,
} from './salesAnalytics.ts';
import type { Dealer } from '../types/dealer.ts';
import {
  formatVariantValueDisplay,
  isColorAxis,
  isSizeAxis,
  resolveProductVariantSchema,
  resolveVariantColorHex,
} from './variantSystem.ts';
import { getLocalizedColorLabel } from './colorBilingual.ts';
import {
  areAllVariantsUntracked,
  getProductTotalStock,
  isPlaceholderStock999,
  isProductStockUntracked,
  isVariantStockTracked,
} from './stockUtils.ts';

// ============================================================================
// Unified Inventory Threshold & Status Engine (Fix 3)
// Single source of truth: Healthy > 10, Low Stock 1-10, Out of Stock 0.
// ============================================================================

export const INVENTORY_LOW_STOCK_THRESHOLD = 10;

export type InventoryStatus = 'healthy' | 'low' | 'out' | 'unverified' | 'untracked';

export interface ProductOrderMetrics {
  reserved: number;
  delivered: number;
  deliveredLast30Days: number;
  lastDeliveredAt: string | null;
}

export interface EnrichedInventoryRow {
  product: Product;
  physical: number;
  reserved: number;
  available: number;
  delivered: number;
  deliveredLast30Days: number;
  threshold: number;
  hasProductOverrideThreshold: boolean;
  isUnverified: boolean;
  isUntracked: boolean;
  status: InventoryStatus;
  variants: ProductVariant[];
  hasVariantDefinitions: boolean;
  variantOptionLabels: string[];
  estimatedDaysOfStock: number | null;
  unitCost: number | null;
  costValue: number | null;
  lastUpdatedAt: string | null;
  lastSupplierName: string | null;
  lastMovementAt: string | null;
  daysSinceLastMovement: number | null;
  ageingSource: 'delivered_order' | 'stock_log' | 'product_created' | 'insufficient';
}

export interface CategoryInventorySummary {
  category: string;
  skuCount: number;
  physicalTotal: number;
  verifiedPhysical: number;
  unverifiedPhysical: number;
  reserved: number;
  available: number;
}

export interface StockMovementBucket {
  dateKey: string;
  label: string;
  inCount: number;
  outCount: number;
  totalEntries: number;
  netUnits: number;
}

export interface UnifiedSupplierOption {
  id: string;
  name: string;
  source: 'supplier' | 'dealer';
  phone?: string;
}

// ============================================================================
// Bangla Digit & Currency Helpers
// ============================================================================

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatInvNumber(value: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const formatted = safe.toLocaleString('en-US');
  return isBn ? toBnDigits(formatted) : formatted;
}

export function formatInvTaka(value: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const formatted = safe.toLocaleString('en-US');
  return `৳${isBn ? toBnDigits(formatted) : formatted}`;
}

export function formatInvDateTime(iso: string | null | undefined, isBn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    const formatted = d.toLocaleString(isBn ? 'bn-BD' : 'en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    return formatted;
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatInvShortDate(iso: string | null | undefined, isBn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleDateString(isBn ? 'bn-BD' : 'en-GB', {
      day: '2-digit',
      month: 'short',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

// ============================================================================
// Core Classification & Verification Helpers
// ============================================================================

/**
 * Formats a clear, unambiguous before -> after stock summary.
 * Example (bn): "আগে ৯৯৯ → পরে ১০০০ · পরিবর্তন +১"
 * Example (en): "Before 999 → After 1000 · Change +1"
 */
export function formatStockChangeSummary(
  oldStock: number,
  newStock: number,
  isBn: boolean
): string {
  const safeOld = Math.max(0, Math.round(Number(oldStock) || 0));
  const safeNew = Math.max(0, Math.round(Number(newStock) || 0));
  const diff = safeNew - safeOld;
  if (isBn) {
    const diffStr =
      diff > 0
        ? `+${toBnDigits(diff)}`
        : diff < 0
        ? `-${toBnDigits(Math.abs(diff))}`
        : '০';
    return `আগে ${toBnDigits(safeOld)} → পরে ${toBnDigits(safeNew)} · পরিবর্তন ${diffStr}`;
  }
  const diffStr = diff > 0 ? `+${diff}` : String(diff);
  return `Before ${safeOld} → After ${safeNew} · Change ${diffStr}`;
}

export interface InventoryVariantColorGroupItem {
  variant: ProductVariant;
  sizeLabel: string;
  tracked: boolean;
  stock: number | null;
  isManualOut: boolean;
  isZeroTracked: boolean;
}

export interface InventoryVariantColorGroup {
  colorKey: string;
  colorLabel: string;
  colorHex?: string;
  hasColor: boolean;
  items: InventoryVariantColorGroupItem[];
  trackedTotal: number | null; // null when all sizes in this colour group are untracked
  outCount: number;
}

/**
 * Groups a product's variants by colour for clean expanded inventory rows.
 * Variants without a colour fall into a single "সাধারণ" / "General" group.
 */
export function groupInventoryVariantsByColor(
  product: Product,
  variants: ProductVariant[],
  isBn: boolean
): InventoryVariantColorGroup[] {
  if (!Array.isArray(variants) || variants.length === 0) return [];

  const colorHexLookup = new Map<string, string>();
  const colorLabelLookup = new Map<string, { labelBn?: string; labelEn?: string }>();

  (product.colors || []).forEach((c) => {
    const rawName = (c.name || c.colorName || '').trim();
    const hex = (c.hexCode || c.colorCode || '').trim();
    if (rawName) {
      const k = rawName.toLowerCase();
      if (hex) colorHexLookup.set(k, hex);
      colorLabelLookup.set(k, { labelBn: c.nameBn, labelEn: c.nameEn });
    }
  });

  (product.variationAxes || []).forEach((ax) => {
    if (ax.kind === 'color' || isColorAxis(ax)) {
      (ax.values || []).forEach((val) => {
        const lbl = (val.label || '').trim();
        if (lbl) {
          const k = lbl.toLowerCase();
          if (val.colorHex) colorHexLookup.set(k, val.colorHex);
          colorLabelLookup.set(k, {
            labelBn: val.labelBn || colorLabelLookup.get(k)?.labelBn,
            labelEn: val.labelEn || colorLabelLookup.get(k)?.labelEn,
          });
        }
      });
    }
  });

  const groupMap = new Map<string, InventoryVariantColorGroup>();
  const lang: 'bn' | 'en' = isBn ? 'bn' : 'en';

  for (const v of variants) {
    const attrs = v.attributes || {};
    let rawColor = (v.color || '').trim();
    let rawSize = (v.size || '').trim();

    for (const [k, val] of Object.entries(attrs)) {
      if (!val) continue;
      if (!rawColor && isColorAxis(k)) rawColor = String(val).trim();
      else if (!rawSize && isSizeAxis(k)) rawSize = String(val).trim();
    }

    // Fallback: parse "Color / Size" or "Color · Size" from variant.name if structured fields missing
    if (!rawColor && !rawSize && v.name) {
      const parts = v.name
        .split(/\s*(?:\/|·|\||—|-)\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        if (colorHexLookup.has(parts[0].toLowerCase())) {
          rawColor = parts[0];
          rawSize = parts.slice(1).join(' / ');
        } else if (colorHexLookup.has(parts[parts.length - 1].toLowerCase())) {
          rawColor = parts[parts.length - 1];
          rawSize = parts.slice(0, -1).join(' / ');
        }
      }
    }

    const hasColor = Boolean(rawColor);
    const colorKey = hasColor ? rawColor.toLowerCase() : '__general__';
    const meta = hasColor ? colorLabelLookup.get(colorKey) : undefined;
    const displayColor = hasColor
      ? getLocalizedColorLabel(
          {
            label: rawColor,
            labelBn: v.colorBn || meta?.labelBn,
            labelEn: v.colorEn || meta?.labelEn,
          },
          lang
        ) || rawColor
      : isBn
      ? 'সাধারণ'
      : 'General';

    const colorHex = hasColor
      ? colorHexLookup.get(colorKey) || resolveVariantColorHex(rawColor)
      : undefined;

    const tracked = isVariantStockTracked(v);
    const numericStock = tracked ? Math.max(0, Math.round(Number(v.stock))) : null;
    const isManualOut = Boolean(v.manualOutOfStock);
    const isZeroTracked = tracked && numericStock === 0;

    let sizeLabel = rawSize;
    if (!sizeLabel) {
      if (hasColor && v.name) {
        const stripped = v.name
          .replace(new RegExp(`^${rawColor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(?:\\/|·|\\||—|-)?\\s*`, 'i'), '')
          .trim();
        sizeLabel = stripped || (isBn ? 'স্ট্যান্ডার্ড' : 'Standard');
      } else {
        sizeLabel = v.name?.trim() || (isBn ? 'স্ট্যান্ডার্ড' : 'Standard');
      }
    }

    let group = groupMap.get(colorKey);
    if (!group) {
      group = {
        colorKey,
        colorLabel: displayColor,
        colorHex,
        hasColor,
        items: [],
        trackedTotal: null,
        outCount: 0,
      };
      groupMap.set(colorKey, group);
    }

    group.items.push({
      variant: v,
      sizeLabel,
      tracked,
      stock: numericStock,
      isManualOut,
      isZeroTracked,
    });
    if (tracked && numericStock !== null) {
      group.trackedTotal = (group.trackedTotal ?? 0) + numericStock;
    }
    if (isManualOut || isZeroTracked) {
      group.outCount += 1;
    }
  }

  return Array.from(groupMap.values());
}

/**
 * Determines whether a product's stock is flagged as unverified.
 * Explicit `stockVerified` flag ALWAYS takes precedence over numeric values (999, 2000, 20000, etc.).
 * Legacy seed products without `stockVerified` carrying placeholder 999 remain flagged until verified once.
 */
export function isUnverifiedStock(product: Product): boolean {
  if (!product) return false;
  if (product.stockVerified === true) return false;
  if (product.stockVerified === false) return true;
  // Intentionally untracked variation products (all variants empty/null) are NOT 999 placeholders
  if (areAllVariantsUntracked(product)) return false;
  if (product.stock === null || product.stock === undefined) return false;
  return isPlaceholderStock999(product);
}

/**
 * Resolves the effective low-stock threshold for a product.
 * If a per-product numeric `lowStockThreshold` field already exists on the record, it overrides the global 10;
 * otherwise the unified global rule (10: Healthy > 10, Low 1-10, Out 0) applies.
 */
export function resolveProductThreshold(product: Product): {
  threshold: number;
  hasOverride: boolean;
} {
  const rawOverride = (product as any)?.lowStockThreshold;
  if (typeof rawOverride === 'number' && Number.isFinite(rawOverride) && rawOverride >= 0) {
    return { threshold: Math.round(rawOverride), hasOverride: true };
  }
  return { threshold: INVENTORY_LOW_STOCK_THRESHOLD, hasOverride: false };
}

export function classifyStockStatus(
  available: number,
  threshold: number,
  unverified: boolean,
  untracked = false
): InventoryStatus {
  if (untracked) return 'untracked';
  if (unverified) return 'unverified';
  if (available <= 0) return 'out';
  if (available <= threshold) return 'low';
  return 'healthy';
}

// ============================================================================
// Variant Extraction Helpers (N1)
// ============================================================================

export function extractProductVariantOptions(product: Product): string[] {
  const labels: string[] = [];
  const seen = new Set<string>();
  const addLabel = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      labels.push(clean);
    }
  };

  const schema = resolveProductVariantSchema(product);
  if (schema.variants.length > 0) {
    schema.variants.forEach((v) => addLabel(v.name));
  }

  if (schema.axes.length > 0 && labels.length === 0) {
    if (schema.axes.length === 1) {
      const ax = schema.axes[0];
      ax.values.forEach((v) => addLabel(formatVariantValueDisplay(v, ax.unit, ax.kind)));
    } else {
      schema.axes.forEach((ax) => {
        ax.values.forEach((v) => {
          const disp = formatVariantValueDisplay(v, ax.unit, ax.kind);
          if (disp) addLabel(`${ax.typeName}: ${disp}`);
        });
      });
    }
  }

  return labels;
}

export function getEffectivePhysicalStock(product: Product): number {
  return getProductTotalStock(product);
}

// ============================================================================
// Order Metrics & Enrichment (Reserved, Delivered, Velocity, Ageing, Cost)
// ============================================================================

export function matchProductForOrderItem(products: Product[], item: any): Product | undefined {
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

export interface ProductRealActivityCounter {
  cartCount: number;
  orderUnits: number;
  orderCount: number;
}

/**
 * Single source of truth for per-product Cart & Order counters on the Admin Products list.
 * - Order counter: sums units ordered (`item.quantity`) across deduplicated real orders
 *   (all active & delivered statuses: Pending, Follow Up, Confirmed, Processing, Ready to Ship,
 *   In Transit, Shipped, Out for Delivery, Delivered, Completed, Hold; excluding Cancelled,
 *   Returned, Refunded, Spam, Failed Delivery, and Test orders).
 * - Cart counter: sums item quantities from real `cartActivities` records for each product.
 * - Orders/cart items referencing deleted or uncatalogued items (e.g. verification items)
 *   are safely ignored and never attributed to any catalogue row.
 */
export function computeProductOrderAndCartCounters(
  products: Product[],
  orders: Order[] = [],
  cartActivities: CartActivity[] = []
): Record<string, ProductRealActivityCounter> {
  const result: Record<string, ProductRealActivityCounter> = {};
  if (!Array.isArray(products) || products.length === 0) return result;

  const orderIdsByProduct = new Map<string, Set<string>>();
  for (const p of products) {
    if (!p?.id) continue;
    result[p.id] = { cartCount: 0, orderUnits: 0, orderCount: 0 };
    orderIdsByProduct.set(p.id, new Set<string>());
  }

  const uniqueOrders = deduplicateOrdersById(orders || []);
  for (const order of uniqueOrders) {
    if (!order) continue;
    if (isNonRevenueOrder(order) || isUnifiedTestOrder(order)) continue;

    const items = getNormalizedOrderItems(order);
    for (const item of items) {
      const matched = matchProductForOrderItem(products, item);
      if (!matched || !result[matched.id]) continue;
      result[matched.id].orderUnits += item.quantity;
      orderIdsByProduct.get(matched.id)?.add(order.id);
    }
  }

  for (const [productId, idSet] of orderIdsByProduct.entries()) {
    if (result[productId]) {
      result[productId].orderCount = idSet.size;
    }
  }

  for (const activity of cartActivities || []) {
    if (!activity || !Array.isArray(activity.items)) continue;
    for (const cartItem of activity.items) {
      if (!cartItem) continue;
      const matched = matchProductForOrderItem(products, {
        productId: cartItem.productId,
        sku: cartItem.sku,
        productName: cartItem.name,
        name: cartItem.name,
      });
      if (!matched || !result[matched.id]) continue;
      result[matched.id].cartCount += Math.max(1, Number(cartItem.quantity) || 1);
    }
  }

  return result;
}

export function getNormalizedOrderItems(order: Order): Array<{
  productId?: string;
  sku?: string;
  productName?: string;
  variant?: string;
  variantId?: string;
  variantAttributes?: Record<string, string>;
  selectedColor?: string;
  selectedSize?: string;
  selectedVariation?: string;
  quantity: number;
}> {
  if (Array.isArray(order.items) && order.items.length > 0) {
    return order.items.map((i) => ({
      productId: i.productId || i.id,
      sku: i.sku,
      productName: i.productName || i.name,
      variant: i.variant,
      variantId: i.variantId,
      variantAttributes: i.variantAttributes,
      selectedColor: i.selectedColor,
      selectedSize: i.selectedSize,
      selectedVariation: i.selectedVariation,
      quantity: Math.max(1, Number(i.quantity) || 1),
    }));
  }
  const legacy = order as any;
  if (legacy.productId || legacy.productName || legacy.sku) {
    return [
      {
        productId: legacy.productId,
        sku: legacy.sku,
        productName: legacy.productName,
        variant: legacy.variant,
        variantId: legacy.variantId,
        variantAttributes: legacy.variantAttributes,
        quantity: Math.max(1, Number(legacy.quantity) || 1),
      },
    ];
  }
  return [];
}

export function buildInventoryDataset(
  products: Product[],
  orders: Order[],
  stockLogs: StockLog[],
  nowMs: number = Date.now()
): {
  rows: EnrichedInventoryRow[];
  totalReservedOverall: number;
  totalDeliveredOverall: number;
  verifiedUnitsTotal: number;
  unverifiedUnitsTotal: number;
  grandPhysicalTotal: number;
  verifiedSkuCount: number;
  unverifiedSkuCount: number;
  healthyCount: number;
  lowCount: number;
  outCount: number;
  totalCostValue: number;
  costedSkuCount: number;
  categorySummaries: CategoryInventorySummary[];
  categoryScaleRatio: number;
  useCategoryTable: boolean;
  deadStockRows: EnrichedInventoryRow[];
  watchlistRows: EnrichedInventoryRow[];
  movementBuckets: StockMovementBucket[];
} {
  const uniqueOrders = deduplicateOrdersById(orders);
  const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;

  const orderMetricsMap = new Map<string, ProductOrderMetrics>();
  products.forEach((p) => {
    orderMetricsMap.set(p.id, {
      reserved: 0,
      delivered: 0,
      deliveredLast30Days: 0,
      lastDeliveredAt: null,
    });
  });

  for (const order of uniqueOrders) {
    const bucket = getCanonicalOrderBucket(order);
    const isDelivered = bucket === 'delivered';
    const isCancelledOrReturned = isNonRevenueOrder(order);
    const alreadyDeductedOnPlacement =
      Boolean(order.stockDeducted) || order.stockLifecycleState === 'deducted';
    const isReserved = !isDelivered && !isCancelledOrReturned && !alreadyDeductedOnPlacement;

    const orderDateIso = order.stockDeductedAt || order.updatedAt || order.createdAt || null;
    const orderTimeMs = orderDateIso ? new Date(orderDateIso).getTime() : NaN;
    const isWithin30Days = Number.isFinite(orderTimeMs) && orderTimeMs >= thirtyDaysAgoMs;

    const items = getNormalizedOrderItems(order);
    for (const item of items) {
      const qty = item.quantity;
      const matched = matchProductForOrderItem(products, item);
      if (!matched) continue;
      const entry = orderMetricsMap.get(matched.id) || {
        reserved: 0,
        delivered: 0,
        deliveredLast30Days: 0,
        lastDeliveredAt: null,
      };
      if (isReserved) {
        entry.reserved += qty;
      } else if (isDelivered) {
        entry.delivered += qty;
        if (isWithin30Days) {
          entry.deliveredLast30Days += qty;
        }
        if (
          orderDateIso &&
          (!entry.lastDeliveredAt ||
            new Date(orderDateIso).getTime() > new Date(entry.lastDeliveredAt).getTime())
        ) {
          entry.lastDeliveredAt = orderDateIso;
        }
      }
      orderMetricsMap.set(matched.id, entry);
    }
  }

  // Index latest stock log per product (last updated, last supplier, last sale_delivery movement)
  const latestLogByProduct = new Map<string, StockLog>();
  const latestSupplierByProduct = new Map<string, string>();
  const latestSaleLogByProduct = new Map<string, string>();

  const sortedLogs = [...stockLogs].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  for (const log of sortedLogs) {
    if (!log?.productId) continue;
    if (!latestLogByProduct.has(log.productId)) {
      latestLogByProduct.set(log.productId, log);
    }
    if (log.supplierName && !latestSupplierByProduct.has(log.productId)) {
      latestSupplierByProduct.set(log.productId, log.supplierName);
    }
    if (
      !latestSaleLogByProduct.has(log.productId) &&
      (log.movementType === 'sale_delivery' ||
        (log.quantityChanged < 0 &&
          (Boolean(log.orderId) ||
            log.reason?.toLowerCase().includes('ডেলিভার') ||
            log.reason?.toLowerCase().includes('deliver'))))
    ) {
      latestSaleLogByProduct.set(log.productId, log.timestamp);
    }
  }

  let verifiedUnitsTotal = 0;
  let unverifiedUnitsTotal = 0;
  let verifiedSkuCount = 0;
  let unverifiedSkuCount = 0;
  let healthyCount = 0;
  let lowCount = 0;
  let outCount = 0;
  let totalCostValue = 0;
  let costedSkuCount = 0;

  const categoryMap = new Map<string, CategoryInventorySummary>();

  const rows: EnrichedInventoryRow[] = products.map((product) => {
    const om = orderMetricsMap.get(product.id) || {
      reserved: 0,
      delivered: 0,
      deliveredLast30Days: 0,
      lastDeliveredAt: null,
    };
    const untracked = isProductStockUntracked(product);
    const unverified = !untracked && isUnverifiedStock(product);
    const physical = getEffectivePhysicalStock(product);
    const available = Math.max(0, physical - om.reserved);
    const { threshold, hasOverride } = resolveProductThreshold(product);
    const status = product.manualOutOfStock
      ? 'out'
      : classifyStockStatus(available, threshold, unverified, untracked);

    if (untracked) {
      // Untracked products are skipped from low-stock alerts and unverified 999 queues
      if (product.manualOutOfStock) outCount += 1;
    } else if (unverified) {
      unverifiedUnitsTotal += physical;
      unverifiedSkuCount += 1;
    } else {
      verifiedUnitsTotal += physical;
      verifiedSkuCount += 1;
      if (status === 'healthy') healthyCount += 1;
      else if (status === 'low') lowCount += 1;
      else if (status === 'out') outCount += 1;
    }

    // Cost value (N12): strictly from product.costPrice, never invented
    const rawCost = Number(product.costPrice);
    const unitCost = Number.isFinite(rawCost) && rawCost > 0 ? rawCost : null;
    const costValue = !unverified && !untracked && unitCost !== null ? physical * unitCost : null;
    if (costValue !== null) {
      totalCostValue += costValue;
      costedSkuCount += 1;
    }

    // Last updated strictly from history log (N12)
    const latestLog = latestLogByProduct.get(product.id);
    const lastUpdatedAt = latestLog?.timestamp || null;
    const lastSupplierName =
      latestSupplierByProduct.get(product.id) || product.lastSupplierName || product.supplierName || null;

    // Dead-stock / Ageing (N7)
    let lastMovementAt: string | null = null;
    let ageingSource: EnrichedInventoryRow['ageingSource'] = 'insufficient';
    const saleLogTs = latestSaleLogByProduct.get(product.id) || null;
    if (om.lastDeliveredAt && saleLogTs) {
      lastMovementAt =
        new Date(om.lastDeliveredAt).getTime() >= new Date(saleLogTs).getTime()
          ? om.lastDeliveredAt
          : saleLogTs;
      ageingSource = lastMovementAt === om.lastDeliveredAt ? 'delivered_order' : 'stock_log';
    } else if (om.lastDeliveredAt) {
      lastMovementAt = om.lastDeliveredAt;
      ageingSource = 'delivered_order';
    } else if (saleLogTs) {
      lastMovementAt = saleLogTs;
      ageingSource = 'stock_log';
    } else if (product.createdAt) {
      const createdMs = new Date(product.createdAt).getTime();
      if (Number.isFinite(createdMs)) {
        lastMovementAt = product.createdAt;
        ageingSource = 'product_created';
      }
    }

    let daysSinceLastMovement: number | null = null;
    if (lastMovementAt) {
      const tsMs = new Date(lastMovementAt).getTime();
      if (Number.isFinite(tsMs)) {
        daysSinceLastMovement = Math.max(0, Math.floor((nowMs - tsMs) / (24 * 60 * 60 * 1000)));
      }
    }

    // Days-of-stock estimate (N8) — velocity first, then all-time velocity, then holding/aging fallback
    let estimatedDaysOfStock: number | null = null;
    if (!unverified && !untracked) {
      if (available <= 0) {
        estimatedDaysOfStock = 0;
      } else if (om.deliveredLast30Days > 0) {
        const dailySpeed = om.deliveredLast30Days / 30;
        estimatedDaysOfStock = Math.max(1, Math.round(available / dailySpeed));
      } else if (om.delivered > 0) {
        const spanDays = Math.max(30, daysSinceLastMovement ?? 90);
        const allTimeDailySpeed = om.delivered / spanDays;
        estimatedDaysOfStock = Math.max(1, Math.round(available / Math.max(0.03, allTimeDailySpeed)));
      } else {
        // No deliveries yet: conservative holding estimate from aging or baseline 7d/unit (capped at 365d)
        estimatedDaysOfStock =
          daysSinceLastMovement !== null && daysSinceLastMovement > 0
            ? Math.min(365, Math.max(daysSinceLastMovement, Math.min(365, available * 7)))
            : Math.min(365, Math.max(7, available * 7));
      }
    }

    // Category aggregation (C2)
    const catName = (product.category || 'অন্যান্য').trim() || 'অন্যান্য';
    const catCur = categoryMap.get(catName) || {
      category: catName,
      skuCount: 0,
      physicalTotal: 0,
      verifiedPhysical: 0,
      unverifiedPhysical: 0,
      reserved: 0,
      available: 0,
    };
    catCur.skuCount += 1;
    catCur.physicalTotal += physical;
    if (unverified) {
      catCur.unverifiedPhysical += physical;
    } else {
      catCur.verifiedPhysical += physical;
      catCur.available += available;
    }
    catCur.reserved += om.reserved;
    categoryMap.set(catName, catCur);

    const variants = Array.isArray(product.variants) ? product.variants : [];
    const variantOptionLabels = extractProductVariantOptions(product);

    return {
      product,
      physical,
      reserved: om.reserved,
      available,
      delivered: om.delivered,
      deliveredLast30Days: om.deliveredLast30Days,
      threshold,
      hasProductOverrideThreshold: hasOverride,
      isUnverified: unverified,
      isUntracked: untracked,
      status,
      variants,
      hasVariantDefinitions: variants.length > 0 || variantOptionLabels.length > 0,
      variantOptionLabels,
      estimatedDaysOfStock,
      unitCost,
      costValue,
      lastUpdatedAt,
      lastSupplierName,
      lastMovementAt,
      daysSinceLastMovement,
      ageingSource,
    };
  });

  const categorySummaries = Array.from(categoryMap.values()).sort(
    (a, b) => b.physicalTotal - a.physicalTotal || b.reserved - a.reserved
  );

  // Detect severe scale skew (C2): e.g. 6,374 vs 45 (ratio ~141x) makes small category bars illegible
  const nonZeroPhys = categorySummaries.map((c) => c.physicalTotal).filter((v) => v > 0);
  const maxCat = nonZeroPhys.length > 0 ? Math.max(...nonZeroPhys) : 0;
  const minCat = nonZeroPhys.length > 0 ? Math.min(...nonZeroPhys) : 0;
  const categoryScaleRatio = minCat > 0 ? maxCat / minCat : 1;
  const useCategoryTable = categorySummaries.length >= 2 && categoryScaleRatio > 15;

  // Watchlist (N11): Low or Out verified products
  const watchlistRows = rows
    .filter((r) => !r.isUnverified && (r.status === 'out' || r.status === 'low'))
    .sort((a, b) => a.available - b.available);

  // Dead-stock / Ageing (N7): verified products with available > 0 and >= 60 days since last movement
  const deadStockRows = rows
    .filter(
      (r) =>
        !r.isUnverified &&
        r.available > 0 &&
        r.daysSinceLastMovement !== null &&
        r.daysSinceLastMovement >= 60
    )
    .sort((a, b) => (b.daysSinceLastMovement || 0) - (a.daysSinceLastMovement || 0));

  // Movement chart buckets from real stockLogs ONLY (C3)
  const bucketMap = new Map<string, StockMovementBucket>();
  sortedLogs.forEach((log) => {
    const d = new Date(log.timestamp);
    if (Number.isNaN(d.getTime())) return;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    const existing = bucketMap.get(key) || {
      dateKey: key,
      label: key.slice(5),
      inCount: 0,
      outCount: 0,
      totalEntries: 0,
      netUnits: 0,
    };
    existing.totalEntries += 1;
    existing.netUnits += Number(log.quantityChanged) || 0;
    if ((Number(log.quantityChanged) || 0) >= 0) {
      existing.inCount += 1;
    } else {
      existing.outCount += 1;
    }
    bucketMap.set(key, existing);
  });

  const movementBuckets = Array.from(bucketMap.values())
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
    .slice(-14);

  // One computation, one number everywhere: derive headline totals strictly from the catalogue rows
  const totalReservedOverall = rows.reduce((sum, r) => sum + r.reserved, 0);
  const totalDeliveredOverall = rows.reduce((sum, r) => sum + r.delivered, 0);

  return {
    rows,
    totalReservedOverall,
    totalDeliveredOverall,
    verifiedUnitsTotal,
    unverifiedUnitsTotal,
    grandPhysicalTotal: verifiedUnitsTotal + unverifiedUnitsTotal,
    verifiedSkuCount,
    unverifiedSkuCount,
    healthyCount,
    lowCount,
    outCount,
    totalCostValue,
    costedSkuCount,
    categorySummaries,
    categoryScaleRatio,
    useCategoryTable,
    deadStockRows,
    watchlistRows,
    movementBuckets,
  };
}

// ============================================================================
// Unified Suppliers + Dealers List (N4)
// ============================================================================

export function buildUnifiedSuppliersList(
  suppliers: Supplier[],
  dealers: Dealer[]
): UnifiedSupplierOption[] {
  const result: UnifiedSupplierOption[] = [];
  const seen = new Set<string>();

  suppliers.forEach((s) => {
    if (!s?.name?.trim()) return;
    const key = `sup:${s.id || s.name.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({
      id: s.id,
      name: s.name.trim(),
      source: 'supplier',
      phone: s.whatsapp || s.personalPhone || s.managerPhone,
    });
  });

  dealers.forEach((d) => {
    if (!d || d.status === 'archived') return;
    const label = d.shopName ? `${d.shopName} (${d.name})` : d.name;
    if (!label?.trim()) return;
    const key = `dlr:${d.id || label.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({
      id: d.id,
      name: label.trim(),
      source: 'dealer',
      phone: d.primaryPhone,
    });
  });

  return result.sort((a, b) => a.name.localeCompare(b.name));
}

// ============================================================================
// Movement Type Labels (N2 / Fix 4)
// ============================================================================

export const MOVEMENT_TYPE_META: Record<
  StockMovementType,
  { bn: string; en: string; tone: 'teal' | 'slate' | 'amber' | 'red' | 'marigold' }
> = {
  stock_in: { bn: 'মাল ঢুকেছে', en: 'Stock In', tone: 'teal' },
  sale_delivery: { bn: 'বিক্রি / ডেলিভারি', en: 'Sale / Delivery', tone: 'slate' },
  damage: { bn: 'ড্যামেজ', en: 'Damage', tone: 'red' },
  lost: { bn: 'লস্ট', en: 'Lost', tone: 'red' },
  return_to_stock: { bn: 'রিটার্ন থেকে ফেরত', en: 'Return to Stock', tone: 'teal' },
  verification_correction: { bn: 'যাচাই সংশোধন', en: 'Verification', tone: 'marigold' },
  order_reserved: { bn: 'অর্ডার রিজার্ভড', en: 'Order Reserved', tone: 'slate' },
  order_cancelled_release: { bn: 'বাতিল রিজার্ভ মুক্ত', en: 'Cancelled Release', tone: 'slate' },
  manual_adjustment: { bn: 'স্টক সমন্বয়', en: 'Manual Adjust', tone: 'amber' },
};

export function inferLogMovementType(log: StockLog): StockMovementType {
  if (log.movementType && MOVEMENT_TYPE_META[log.movementType]) {
    return log.movementType;
  }
  const reason = (log.reason || '').toLowerCase();
  if (log.isVerification || reason.includes('যাচাই') || reason.includes('verify')) {
    return 'verification_correction';
  }
  if (reason.includes('ড্যামেজ') || reason.includes('damage')) {
    return 'damage';
  }
  if (reason.includes('লস্ট') || reason.includes('lost') || reason.includes('হারানো')) {
    return 'lost';
  }
  if (reason.includes('বাতিল') && reason.includes('রিজার্ভ')) {
    return 'order_cancelled_release';
  }
  if (reason.includes('রিজার্ভ')) {
    return 'order_reserved';
  }
  if (reason.includes('রিটার্ন') || reason.includes('ফেরত') || reason.includes('restor')) {
    return 'return_to_stock';
  }
  if (
    log.quantityChanged < 0 &&
    (Boolean(log.orderId) || reason.includes('ডেলিভার') || reason.includes('deliver'))
  ) {
    return 'sale_delivery';
  }
  if (log.quantityChanged > 0) {
    return 'stock_in';
  }
  return 'manual_adjustment';
}

// ============================================================================
// CSV Export Generator (N10)
// ============================================================================

function escapeCsvCell(val: string | number | null | undefined): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportInventoryToCsv(
  rows: EnrichedInventoryRow[],
  isBn: boolean,
  filenamePrefix = 'kenax-inventory'
): void {
  const headers = isBn
    ? [
        'SKU',
        'পণ্যের নাম',
        'ক্যাটাগরি',
        'ফিজিক্যাল স্টক',
        'রিজার্ভড',
        'বিক্রিযোগ্য',
        'ডেলিভার্ড',
        'অবস্থা',
        'সম্ভাব্য মজুদ (দিন - আনুমানিক)',
        'একক ক্রয়মূল্য (৳)',
        'স্টক ক্রয়মূল্য (৳)',
        'সর্বশেষ সরবরাহকারী',
        'সর্বশেষ আপডেট',
      ]
    : [
        'SKU',
        'Product Name',
        'Category',
        'Physical Stock',
        'Reserved',
        'Available',
        'Delivered',
        'Status',
        'Est. Days of Stock',
        'Unit Cost (BDT)',
        'Cost Value (BDT)',
        'Last Supplier',
        'Last Updated',
      ];

  const statusText = (r: EnrichedInventoryRow) => {
    if (r.product.manualOutOfStock) return isBn ? 'স্টক আউট (ম্যানুয়াল)' : 'Out (Manual)';
    const s = r.status;
    if (isBn) {
      if (s === 'untracked') return 'ট্র্যাক নেই';
      if (s === 'unverified') return 'যাচাই বাকি';
      if (s === 'healthy') return 'ইন স্টক';
      if (s === 'low') return 'কম স্টক';
      return 'স্টক শেষ';
    }
    if (s === 'untracked') return 'Not Tracked';
    if (s === 'unverified') return 'Verify Stock';
    if (s === 'healthy') return 'In Stock';
    if (s === 'low') return 'Low Stock';
    return 'Out of Stock';
  };

  const lines = [headers.map(escapeCsvCell).join(',')];
  rows.forEach((r) => {
    lines.push(
      [
        r.product.sku,
        r.product.name,
        r.product.category || '',
        r.isUntracked ? '—' : r.physical,
        r.reserved,
        r.isUntracked ? '—' : r.isUnverified ? (isBn ? 'যাচাই বাকি' : 'Unverified') : r.available,
        r.delivered,
        statusText(r),
        r.estimatedDaysOfStock !== null ? r.estimatedDaysOfStock : '—',
        r.unitCost !== null ? r.unitCost : '—',
        r.costValue !== null ? r.costValue : '—',
        r.lastSupplierName || '—',
        formatInvDateTime(r.lastUpdatedAt, isBn),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  const csvContent = `\uFEFF${lines.join('\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
