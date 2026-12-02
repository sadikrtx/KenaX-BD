import type { BrandRecord, Order, Product } from '../types/index.ts';
import { deduplicateOrdersById, getCanonicalOrderBucket } from './salesAnalytics.ts';
import { getNormalizedOrderItems, matchProductForOrderItem } from './inventoryEngine.ts';

/**
 * Normalize a brand name for case-insensitive trimmed matching & duplicate prevention.
 */
export function normalizeBrandKey(raw?: string | null): string {
  return String(raw || '').trim().toLowerCase();
}

/**
 * Deterministic, Unicode/Bangla-safe Firestore document ID for a brand name.
 */
export function buildBrandId(name: string): string {
  const cleaned = name.trim().toLowerCase();
  const asciiSlug = cleaned
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  let hash = 5381;
  for (let i = 0; i < cleaned.length; i++) {
    hash = ((hash << 5) + hash) ^ cleaned.charCodeAt(i);
  }
  const hashHex = (hash >>> 0).toString(36);
  return asciiSlug ? `brand_${asciiSlug}_${hashHex}` : `brand_${hashHex}`;
}

/**
 * Extract all distinct non-empty brand names currently present on products,
 * preserving exact original spelling & casing of the first occurrence.
 */
export function extractDistinctProductBrands(products: Product[]): string[] {
  const seen = new Map<string, string>();
  for (const p of products || []) {
    if (!p || (p as any).isDeleted) continue;
    const trimmed = String(p.brand || '').trim();
    if (!trimmed) continue;
    const key = normalizeBrandKey(trimmed);
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  }
  return Array.from(seen.values());
}

/**
 * Merge persisted BrandRecord entries with distinct brands found on existing products.
 * Guarantees NO product ever loses its brand or becomes orphaned before seeding persists.
 */
export function mergeBrandsWithProducts(
  storedBrands: BrandRecord[],
  products: Product[]
): BrandRecord[] {
  const byKey = new Map<string, BrandRecord>();

  for (const b of storedBrands || []) {
    if (!b || !b.name || !b.name.trim()) continue;
    const key = normalizeBrandKey(b.name);
    if (!byKey.has(key)) {
      byKey.set(key, {
        ...b,
        id: b.id || buildBrandId(b.name),
        name: b.name.trim(),
        isActive: b.isActive !== false,
      });
    }
  }

  for (const rawName of extractDistinctProductBrands(products)) {
    const key = normalizeBrandKey(rawName);
    if (!byKey.has(key)) {
      byKey.set(key, {
        id: buildBrandId(rawName),
        name: rawName,
        isActive: true,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
}

/**
 * Check whether a product belongs to a given brand library entry.
 * Links by stored brandId OR exact case-insensitive trimmed brand name.
 */
export function doesProductBelongToBrand(product: Product, brand: BrandRecord): boolean {
  if (!product || (product as any).isDeleted) return false;
  if (product.brandId && brand.id && product.brandId === brand.id) return true;
  const prodKey = normalizeBrandKey(product.brand);
  if (!prodKey) return false;
  return prodKey === normalizeBrandKey(brand.name);
}

/**
 * Return all non-deleted products linked to a specific brand.
 */
export function getProductsForBrand(brand: BrandRecord, products: Product[]): Product[] {
  return (products || []).filter((p) => doesProductBelongToBrand(p, brand));
}

/**
 * Return all non-deleted products with NO brand set (empty/missing brand string).
 */
export function getUnbrandedProducts(products: Product[]): Product[] {
  return (products || []).filter((p) => {
    if (!p || (p as any).isDeleted) return false;
    return normalizeBrandKey(p.brand).length === 0;
  });
}

/**
 * Counting rule for brand sales:
 * - Delivered sales: strictly orders whose canonical bucket is 'delivered'.
 * - All-orders sales: all active/non-cancelled orders (pending, follow_up, hold, confirmed,
 *   processing, ready_to_ship, in_transit, delivered), excluding cancelled, returned,
 *   failed_delivery, spam, and incomplete orders.
 */
export function isBrandSalesEligibleOrder(order: Order): boolean {
  if (!order || order.isIncompleteOrder) return false;
  const bucket = getCanonicalOrderBucket(order);
  return (
    bucket === 'delivered' ||
    bucket === 'confirmed' ||
    bucket === 'processing' ||
    bucket === 'ready_to_ship' ||
    bucket === 'in_transit'
  );
}

export function isBrandAllOrdersEligibleOrder(order: Order): boolean {
  if (!order || order.isIncompleteOrder) return false;
  const bucket = getCanonicalOrderBucket(order);
  return (
    bucket !== 'cancelled' &&
    bucket !== 'returned' &&
    bucket !== 'failed_delivery' &&
    bucket !== 'spam'
  );
}

export interface BrandCardMetrics {
  productCount: number;
  totalSales: number;
  deliveredSales: number;
  allOrdersSales: number;
  eligibleOrderCount: number;
  unitsSold: number;
}

/**
 * Compute real summary metrics per brand ID in a single pass over products & orders.
 */
export function computeAllBrandCardMetrics(
  brands: BrandRecord[],
  products: Product[],
  orders: Order[]
): Record<string, BrandCardMetrics> {
  const result: Record<string, BrandCardMetrics> = {};
  const activeProducts = (products || []).filter((p) => p && !(p as any).isDeleted);
  const productToBrandId = new Map<string, string>();
  const productsByBrandId = new Map<string, Product[]>();

  for (const brand of brands) {
    result[brand.id] = {
      productCount: 0,
      totalSales: 0,
      deliveredSales: 0,
      allOrdersSales: 0,
      eligibleOrderCount: 0,
      unitsSold: 0,
    };
    const linked = getProductsForBrand(brand, activeProducts);
    result[brand.id].productCount = linked.length;
    productsByBrandId.set(brand.id, linked);
    for (const p of linked) {
      productToBrandId.set(p.id, brand.id);
    }
  }

  const uniqueOrders = deduplicateOrdersById(orders || []);
  for (const order of uniqueOrders) {
    if (!isBrandAllOrdersEligibleOrder(order)) continue;
    const isDelivered = getCanonicalOrderBucket(order) === 'delivered';
    const rawItems =
      Array.isArray(order.items) && order.items.length > 0
        ? order.items
        : getNormalizedOrderItems(order);

    const touchedBrandsInOrder = new Set<string>();

    for (const rawItem of rawItems as any[]) {
      const matched = matchProductForOrderItem(activeProducts, rawItem);
      if (!matched) continue;
      const brandId = productToBrandId.get(matched.id);
      if (!brandId || !result[brandId]) continue;

      const qty = Math.max(1, Number(rawItem.quantity) || 1);
      const uPrice = Number(rawItem.price ?? rawItem.unitPrice ?? matched.price) || 0;
      const lineTotal = Number(rawItem.total) > 0 ? Number(rawItem.total) : uPrice * qty;

      result[brandId].allOrdersSales += lineTotal;
      result[brandId].totalSales += lineTotal;
      if (isDelivered) {
        result[brandId].deliveredSales += lineTotal;
      }
      result[brandId].unitsSold += qty;
      touchedBrandsInOrder.add(brandId);
    }

    touchedBrandsInOrder.forEach((bId) => {
      result[bId].eligibleOrderCount += 1;
    });
  }

  return result;
}

const SOFT_AVATAR_PALETTES = [
  { bg: 'bg-teal-50 border-teal-200', text: 'text-[#0F766E]' },
  { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-800' },
  { bg: 'bg-indigo-50 border-indigo-200', text: 'text-indigo-700' },
  { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700' },
  { bg: 'bg-sky-50 border-sky-200', text: 'text-sky-700' },
  { bg: 'bg-violet-50 border-violet-200', text: 'text-violet-700' },
  { bg: 'bg-rose-50 border-rose-200', text: 'text-rose-700' },
];

export function getBrandAvatarStyle(name: string): {
  initial: string;
  bg: string;
  text: string;
} {
  const trimmed = String(name || '?').trim();
  const initial = Array.from(trimmed)[0]?.toUpperCase() || '?';
  let sum = 0;
  for (let i = 0; i < trimmed.length; i++) {
    sum = (sum + trimmed.charCodeAt(i) * (i + 1)) % SOFT_AVATAR_PALETTES.length;
  }
  const palette = SOFT_AVATAR_PALETTES[sum] || SOFT_AVATAR_PALETTES[0];
  return { initial, ...palette };
}
