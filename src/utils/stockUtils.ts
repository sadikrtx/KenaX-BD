import type { Product, ProductVariant, VariantLibraryType } from '../types/index.ts';
import {
  areAllVariantsUntracked,
  canonicalizeColorKey,
  countPlaceholderStockProducts,
  getAuthoritativeProductStock,
  hasAnyUntrackedVariant,
  hasPlaceholderStock999Or1000,
  isPlaceholderStock999,
  isProductStockUntracked,
  isVariantStockTracked,
  isVariantUnavailableOnStorefront,
  sanitizeProductTextTypos,
} from './catalogueSanitizer.ts';
import {
  findMatchingVariantIndexForOrderItem,
  generateVariantCombinations,
  isColorAxis,
  isSizeAxis,
  resolveProductVariantSchema,
} from './variantSystem.ts';

export {
  areAllVariantsUntracked,
  countPlaceholderStockProducts,
  getAuthoritativeProductStock,
  hasAnyUntrackedVariant,
  hasPlaceholderStock999Or1000,
  isPlaceholderStock999,
  isProductStockUntracked,
  isVariantStockTracked,
  isVariantUnavailableOnStorefront,
};

export type StockStatus = 'in_stock' | 'out_of_stock' | 'upcoming';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaStockDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

/**
 * Returns true if the product maintains per-variant stock rows.
 */
export function hasVariantStockMatrix(product?: Partial<Product> | null): boolean {
  return Boolean(product && Array.isArray(product.variants) && product.variants.length > 0);
}

/**
 * Normalizes a single variant's stock count to a non-negative integer.
 */
export function getVariantStock(variant?: Partial<ProductVariant> | null): number {
  if (!variant) return 0;
  const n = Number(variant.stock ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/**
 * Single Source of Truth for product total stock:
 * - Products with variants -> computed sum of all variant stocks.
 * - Products without variants -> `product.stock`.
 */
export function getProductTotalStock(product?: Partial<Product> | null): number {
  return getAuthoritativeProductStock(product);
}

/**
 * Normalizes a variant token for forgiving cross-format matching
 * (handles case, whitespace, typos like "Lite perple" -> "light purple", and Bangla/English colors).
 */
function normalizeStockMatchToken(raw?: string | null): string {
  const fixed = sanitizeProductTextTypos(String(raw || ''))
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return canonicalizeColorKey(fixed);
}

/**
 * Helper to resolve a matched variant row's storefront stock limit:
 * - Manually out of stock -> `0` (unavailable)
 * - Untracked (`null` / `undefined`) -> `null` (orderable without numeric cap)
 * - Tracked numeric -> non-negative integer
 */
function resolveMatchedVariantLimit(variant: Partial<ProductVariant>): number | null {
  if (variant.manualOutOfStock) return 0;
  if (!isVariantStockTracked(variant)) return null;
  return getVariantStock(variant);
}

/**
 * Resolves exact available stock for a product + optional variant selection.
 * - Pre-order products return `null` (not capped by physical stock).
 * - Whole-product manual stock-out (`product.manualOutOfStock`) returns `0`.
 * - Untracked variations (`stock: null | undefined`) return `null` (always orderable, no cap).
 * - Manually stock-out variations (`variant.manualOutOfStock`) return `0` (only that combo unavailable).
 * - Tracked variations return their exact integer stock (admin/cart cap; storefront never renders numbers).
 */
export function resolveVariantStockForProduct(
  product: Partial<Product> | null | undefined,
  selection?: {
    variantId?: string;
    variant?: string;
    selectedColor?: string;
    selectedSize?: string;
    variantAttributes?: Record<string, string>;
  } | null
): number | null {
  if (!product) return null;
  if (product.isPreOrder) return null;
  if (product.manualOutOfStock) return 0;

  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variants.length > 0) {
    if (!selection) {
      if (variants.some((v) => !v.manualOutOfStock && !isVariantStockTracked(v))) {
        return null;
      }
      const availableTracked = variants.reduce((sum, v) => {
        if (v.manualOutOfStock || !isVariantStockTracked(v)) return sum;
        return sum + getVariantStock(v);
      }, 0);
      return availableTracked;
    }

    // 1. Direct variantId match
    if (selection.variantId) {
      const byId = variants.find((v) => v && v.id === selection.variantId);
      if (byId) return resolveMatchedVariantLimit(byId);
    }

    // 2. Match by structured variantAttributes (using canonical token matching)
    const itemAttrs = selection.variantAttributes || {};
    const attrEntries = Object.entries(itemAttrs).filter(([, val]) =>
      Boolean(String(val || '').trim())
    );
    if (attrEntries.length > 0) {
      const byAttrs = variants.find((v) => {
        const vAttrs = v?.attributes || {};
        const vVals = [
          v?.color,
          v?.size,
          ...Object.values(vAttrs),
          ...(String(v?.name || '').split(/\s*[·\/|]\s*/)),
        ]
          .filter(Boolean)
          .map((x) => normalizeStockMatchToken(String(x)));

        return attrEntries.every(([k, val]) => {
          const want = normalizeStockMatchToken(val);
          if (!want) return true;
          const direct = vAttrs[k];
          if (direct && normalizeStockMatchToken(direct) === want) return true;
          return vVals.includes(want);
        });
      });
      if (byAttrs) return resolveMatchedVariantLimit(byAttrs);
    }

    // 3. Match by selectedColor / selectedSize / variant label string
    const targetColor = normalizeStockMatchToken(selection.selectedColor);
    const targetSize = normalizeStockMatchToken(selection.selectedSize);
    const targetVariantTokens = String(selection.variant || '')
      .split(/\s*[·\/|]\s*/)
      .map((s) => normalizeStockMatchToken(s))
      .filter(Boolean);

    if (targetColor || targetSize || targetVariantTokens.length > 0) {
      const byLegacy = variants.find((v) => {
        const vTokens = [
          v?.color,
          v?.size,
          ...Object.values(v?.attributes || {}),
          ...String(v?.name || '').split(/\s*[·\/|]\s*/),
        ]
          .filter(Boolean)
          .map((x) => normalizeStockMatchToken(String(x)));

        if (targetColor && targetSize) {
          return vTokens.includes(targetColor) && vTokens.includes(targetSize);
        }
        if (targetColor) return vTokens.includes(targetColor);
        if (targetSize) return vTokens.includes(targetSize);
        if (targetVariantTokens.length > 0) {
          return targetVariantTokens.every((t) => vTokens.includes(t));
        }
        return false;
      });
      if (byLegacy) return resolveMatchedVariantLimit(byLegacy);

      // A specific variant was requested on a variant-matrix product but no row matched -> 0
      return 0;
    }

    if (variants.some((v) => !v.manualOutOfStock && !isVariantStockTracked(v))) {
      return null;
    }
    return variants.reduce((sum, v) => {
      if (v.manualOutOfStock || !isVariantStockTracked(v)) return sum;
      return sum + getVariantStock(v);
    }, 0);
  }

  if (product.stock === null || product.stock === undefined) return null;
  return getProductTotalStock(product);
}

/**
 * Single Source of Truth for product stock status.
 * - Pre-order -> `in_stock`
 * - Upcoming -> `upcoming`
 * - Whole-product manual stock-out toggle -> `out_of_stock`
 * - Products with variants -> `in_stock` if ANY variant is orderable (untracked or tracked > 0, and not manually out of stock); else `out_of_stock`.
 * - Simple products -> `in_stock` if untracked or `stock > 0`, else `out_of_stock`.
 */
export function getProductStockStatus(product?: Partial<Product> | null): StockStatus {
  if (!product) return 'out_of_stock';
  if (product.isPreOrder) return 'in_stock';
  if (product.stockStatus === 'upcoming') return 'upcoming';
  if (product.manualOutOfStock) return 'out_of_stock';

  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variants.length > 0) {
    const anyAvailable = variants.some((v) => !isVariantUnavailableOnStorefront(v, product));
    return anyAvailable ? 'in_stock' : 'out_of_stock';
  }

  if (product.stock === null || product.stock === undefined) return 'in_stock';
  const totalStock = getProductTotalStock(product);
  return totalStock > 0 ? 'in_stock' : 'out_of_stock';
}

export function getStockStatusInfo(status: StockStatus) {
  switch (status) {
    case 'out_of_stock':
      return {
        status: 'out_of_stock' as const,
        labelEn: 'Out of Stock',
        labelBn: 'স্টকে নেই',
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
        dotClass: 'bg-rose-500',
        canPurchase: false,
        buttonText: 'Out of Stock',
        buttonTextBn: 'স্টকে নেই',
      };
    case 'upcoming':
      return {
        status: 'upcoming' as const,
        labelEn: 'Upcoming',
        labelBn: 'আপকামিং',
        badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
        dotClass: 'bg-purple-500 animate-pulse',
        canPurchase: false,
        buttonText: 'Upcoming',
        buttonTextBn: 'আপকামিং',
      };
    case 'in_stock':
    default:
      return {
        status: 'in_stock' as const,
        labelEn: 'In Stock',
        labelBn: 'ইন স্টক',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        dotClass: 'bg-emerald-500',
        canPurchase: true,
        buttonText: 'Add to Cart',
        buttonTextBn: 'কার্টে যোগ করুন',
      };
  }
}

/**
 * Non-numeric storefront stock-limit notice (customers never see raw stock counts).
 */
export function formatStorefrontUnavailableMessage(isZero = false): string {
  return isZero
    ? 'এই অপশনটি বর্তমানে স্টক আউট'
    : 'দুঃখিত, এই অপশনে চাহিদামতো পরিমাণ পাওয়া যাচ্ছে না';
}

/**
 * Exact Bangla validation message kept for backward compatibility (internal/tests).
 */
export function formatInsufficientStockMessage(available: number): string {
  const safe = Math.max(0, Math.round(Number(available) || 0));
  return `দুঃখিত, এই অপশনে মাত্র ${toBanglaStockDigits(safe)}টি আছে`;
}

/**
 * Reconciles a product record before persisting:
 * - Preserves `stock: null` on untracked variation rows (NEVER coerces empty/untracked into `0`).
 * - Preserves `manualOutOfStock` flags on variants and product.
 * - Computes `product.stock` as the sum of tracked numeric variant stocks (when variants exist)
 *   and derives `stockStatus` via `getProductStockStatus` so untracked variants remain `in_stock`.
 */
export function reconcileProductStockFields(product: Product): Product {
  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variants.length > 0) {
    const cleanVariants: ProductVariant[] = variants.map((v) => ({
      ...v,
      stock: isVariantStockTracked(v) ? getVariantStock(v) : null,
      ...(v.manualOutOfStock ? { manualOutOfStock: true } : {}),
    }));
    const computedTotal = cleanVariants.reduce(
      (sum, v) => sum + (isVariantStockTracked(v) ? getVariantStock(v) : 0),
      0
    );
    const nextCandidate: Product = {
      ...product,
      variants: cleanVariants,
      stock: computedTotal,
    };
    const nextStatus = getProductStockStatus(nextCandidate);
    return {
      ...nextCandidate,
      stockStatus: nextStatus,
    };
  }

  const cleanStock = Math.max(0, Math.round(Number(product.stock) || 0));
  const nextCandidate: Product = {
    ...product,
    stock: cleanStock,
  };
  const nextStatus = getProductStockStatus(nextCandidate);

  return {
    ...nextCandidate,
    stockStatus: nextStatus,
  };
}

/**
 * Evenly distributes an integer total across `count` buckets so the sum equals `total` exactly.
 * Single bucket receives the full total.
 */
export function distributeStockAcrossVariants(total: number, count: number): number[] {
  const safeTotal = Math.max(0, Math.round(Number(total) || 0));
  if (count <= 0) return [];
  if (count === 1) return [safeTotal];
  const base = Math.floor(safeTotal / count);
  const rem = safeTotal % count;
  return Array.from({ length: count }, (_, i) => base + (i < rem ? 1 : 0));
}

export interface ProductStockRepairReport {
  productId: string;
  productName: string;
  changed: boolean;
  reason: string;
  beforeProductStock: number;
  beforeVariantSum: number;
  beforeVariantCount: number;
  afterProductStock: number;
  afterVariantSum: number;
  afterVariantCount: number;
  repairedProduct: Product;
}

/**
 * Safe one-time stock repair for an existing product:
 * - NEVER resets, deletes, or zeroes out admin-entered stock.
 * - NEVER auto-changes placeholder `999` stock values on products without variant rows.
 * - If a product has `variants` rows whose sum is 0 while `product.stock > 0`, distributes
 *   the admin stock across its variants (single variant gets the full number).
 * - If a product has `variants` rows with real stock (e.g. 9 + 49 + 41 = 99) while top-level
 *   `product.stock` is stale `999` (or mismatches), reconciles `product.stock` to the real variant sum.
 * - If two non-999 fields disagree (before migration), keeps the LARGER admin-entered value.
 * - If a product has legacy `sizes`/`colors`/`variationAxes` with real non-999 stock (> 0) and
 *   empty `variants: []`, optionally materializes variant rows when `generatedVariants` are passed.
 */
export function repairProductStockSingleSource(
  product: Product,
  options?: {
    materializedVariants?: ProductVariant[];
    nowIso?: string;
  }
): ProductStockRepairReport {
  const rawProdStock = Math.max(0, Math.round(Number(product.stock) || 0));
  const existingVariants = Array.isArray(product.variants) ? product.variants : [];
  const beforeVariantCount = existingVariants.length;
  const beforeVariantSum = existingVariants.reduce((sum, v) => sum + getVariantStock(v), 0);

  // Case A: Product already has variant rows
  if (existingVariants.length > 0) {
    // A1: Variants exist, all have real non-999 stocks, while product.stock is stale 999
    const variantsHaveRealNon999 =
      beforeVariantSum > 0 &&
      existingVariants.some((v) => {
        const s = getVariantStock(v);
        return s > 0 && s !== 999;
      });

    if (variantsHaveRealNon999 && rawProdStock === 999) {
      const reconciled = reconcileProductStockFields(product);
      return {
        productId: product.id,
        productName: product.name,
        changed: reconciled.stock !== product.stock || reconciled.stockStatus !== product.stockStatus,
        reason: 'Reconciled stale 999 product total to real variant stock sum',
        beforeProductStock: rawProdStock,
        beforeVariantSum,
        beforeVariantCount,
        afterProductStock: reconciled.stock,
        afterVariantSum: beforeVariantSum,
        afterVariantCount: existingVariants.length,
        repairedProduct: reconciled,
      };
    }

    // A0: If ALL variants are intentionally untracked (`null`), NEVER auto-fill them from product.stock!
    if (areAllVariantsUntracked(product)) {
      const reconciled = reconcileProductStockFields(product);
      const changed =
        reconciled.stock !== product.stock || reconciled.stockStatus !== product.stockStatus;
      return {
        productId: product.id,
        productName: product.name,
        changed,
        reason: 'Preserved untracked variation stock (empty)',
        beforeProductStock: rawProdStock,
        beforeVariantSum: 0,
        beforeVariantCount,
        afterProductStock: reconciled.stock,
        afterVariantSum: 0,
        afterVariantCount: existingVariants.length,
        repairedProduct: reconciled,
      };
    }

    // A2: Variant sum is 0 (with tracked variants) while admin product.stock > 0 -> distribute admin stock into variants
    if (beforeVariantSum === 0 && rawProdStock > 0) {
      const splits = distributeStockAcrossVariants(rawProdStock, existingVariants.length);
      const nextVariants = existingVariants.map((v, i) => ({
        ...v,
        stock: splits[i],
      }));
      const reconciled = reconcileProductStockFields({
        ...product,
        variants: nextVariants,
        updatedAt: options?.nowIso || product.updatedAt,
      });
      return {
        productId: product.id,
        productName: product.name,
        changed: true,
        reason: `Distributed admin stock (${rawProdStock}) across ${existingVariants.length} zero-stock variant(s)`,
        beforeProductStock: rawProdStock,
        beforeVariantSum,
        beforeVariantCount,
        afterProductStock: reconciled.stock,
        afterVariantSum: reconciled.stock,
        afterVariantCount: nextVariants.length,
        repairedProduct: reconciled,
      };
    }

    // A3: Both > 0, disagreeing (non-999): keep the LARGER admin-entered value without zeroing anything
    if (beforeVariantSum > 0 && rawProdStock > beforeVariantSum && rawProdStock !== 999) {
      const diff = rawProdStock - beforeVariantSum;
      const zeroIndices = existingVariants
        .map((v, i) => (getVariantStock(v) === 0 ? i : -1))
        .filter((i) => i >= 0);
      const targetIndices =
        zeroIndices.length > 0 ? zeroIndices : existingVariants.map((_, i) => i);
      const addSplits = distributeStockAcrossVariants(diff, targetIndices.length);
      const nextVariants = existingVariants.map((v) => ({ ...v, stock: getVariantStock(v) }));
      targetIndices.forEach((vIdx, splitIdx) => {
        nextVariants[vIdx].stock += addSplits[splitIdx];
      });
      const reconciled = reconcileProductStockFields({
        ...product,
        variants: nextVariants,
        updatedAt: options?.nowIso || product.updatedAt,
      });
      return {
        productId: product.id,
        productName: product.name,
        changed: true,
        reason: `Preserved larger admin stock (${rawProdStock} > variant sum ${beforeVariantSum})`,
        beforeProductStock: rawProdStock,
        beforeVariantSum,
        beforeVariantCount,
        afterProductStock: reconciled.stock,
        afterVariantSum: reconciled.stock,
        afterVariantCount: nextVariants.length,
        repairedProduct: reconciled,
      };
    }

    // A4: Variant sum >= product.stock (or product.stock was smaller/stale) -> sync product.stock to variant sum
    const reconciled = reconcileProductStockFields(product);
    const changed =
      reconciled.stock !== product.stock || reconciled.stockStatus !== product.stockStatus;
    return {
      productId: product.id,
      productName: product.name,
      changed,
      reason: changed ? 'Synced product total & status to computed variant sum' : 'Already consistent',
      beforeProductStock: rawProdStock,
      beforeVariantSum,
      beforeVariantCount,
      afterProductStock: reconciled.stock,
      afterVariantSum: beforeVariantSum,
      afterVariantCount: existingVariants.length,
      repairedProduct: reconciled,
    };
  }

  // Case B: No variant rows yet, but caller supplied materialized variants from legacy sizes/colors
  // For 999 placeholders, do NOT auto-change 999; only materialize for real non-999 admin stock > 0.
  const materialized = options?.materializedVariants || [];
  if (materialized.length > 0 && rawProdStock > 0 && rawProdStock !== 999) {
    const splits = distributeStockAcrossVariants(rawProdStock, materialized.length);
    const nextVariants = materialized.map((v, i) => ({
      ...v,
      stock: splits[i],
    }));
    const reconciled = reconcileProductStockFields({
      ...product,
      hasVariants: true,
      variants: nextVariants,
      updatedAt: options?.nowIso || product.updatedAt,
    });
    return {
      productId: product.id,
      productName: product.name,
      changed: true,
      reason: `Materialized ${nextVariants.length} variants from legacy options and distributed admin stock (${rawProdStock})`,
      beforeProductStock: rawProdStock,
      beforeVariantSum: 0,
      beforeVariantCount: 0,
      afterProductStock: reconciled.stock,
      afterVariantSum: reconciled.stock,
      afterVariantCount: nextVariants.length,
      repairedProduct: reconciled,
    };
  }

  // Case C: Simple product (no variants) or 999 placeholder untouched
  const reconciled = reconcileProductStockFields(product);
  const changed =
    reconciled.stock !== product.stock || reconciled.stockStatus !== product.stockStatus;
  return {
    productId: product.id,
    productName: product.name,
    changed,
    reason: rawProdStock === 999 ? 'Preserved 999 placeholder stock untouched' : changed ? 'Synced stock status' : 'Already consistent',
    beforeProductStock: rawProdStock,
    beforeVariantSum: 0,
    beforeVariantCount: 0,
    afterProductStock: reconciled.stock,
    afterVariantSum: 0,
    afterVariantCount: 0,
    repairedProduct: reconciled,
  };
}

/**
 * Pure server+client-safe helper to apply an integer delta (-qty or +qty) to a specific
 * product's matching variant (or product stock when no variants exist), clamping >= 0
 * and reconciling product total stock & stockStatus in lockstep.
 */
export function applyVariantStockDeltaToProduct(
  product: Product,
  delta: number,
  item: {
    variant?: string;
    variantId?: string;
    variantAttributes?: Record<string, string>;
    selectedColor?: string;
    selectedSize?: string;
    selectedVariation?: string;
  },
  nowISO: string = new Date().toISOString()
): Product {
  const variants = Array.isArray(product.variants) ? [...product.variants] : [];
  if (variants.length > 0) {
    const idx = findMatchingVariantIndexForOrderItem(variants, item);
    if (idx !== -1) {
      const target = variants[idx];
      // Untracked variation (`stock: null/undefined`) is NEVER decremented or turned into 0.
      if (!isVariantStockTracked(target)) {
        return product;
      }
      const nextVarStock = Math.max(0, getVariantStock(target) + delta);
      variants[idx] = { ...target, stock: nextVarStock };
      return reconcileProductStockFields({
        ...product,
        variants,
        lastStockUpdatedAt: nowISO,
        updatedAt: nowISO,
      });
    }
    // If variants exist and all are untracked, never mutate product-level stock into 0
    if (areAllVariantsUntracked(product)) {
      return product;
    }
  }
  if (isProductStockUntracked(product)) {
    return product;
  }
  const nextStock = Math.max(0, getProductTotalStock(product) + delta);
  return reconcileProductStockFields({
    ...product,
    stock: nextStock,
    lastStockUpdatedAt: nowISO,
    updatedAt: nowISO,
  });
}

/**
 * Materializes explicit `ProductVariant[]` rows (with `stock: 0` ready for distribution)
 * for legacy products that define options (`sizes` / `colors` / `variations` / `variationAxes`)
 * and hold real non-999 admin stock (> 0), while leaving `999` placeholders untouched.
 */
export function materializeProductVariantsIfLegacy(
  product: Product,
  libraryTypes?: VariantLibraryType[]
): { materializedVariants: ProductVariant[]; variationAxes?: Product['variationAxes'] } {
  const existingVariants = Array.isArray(product.variants) ? product.variants : [];
  const rawStock = Math.round(Number(product.stock) || 0);
  if (existingVariants.length > 0 || rawStock <= 0 || rawStock === 999) {
    return { materializedVariants: [] };
  }

  const schema = resolveProductVariantSchema(product, libraryTypes);
  const nonEmptyAxes = schema.axes.filter((ax) => Array.isArray(ax.values) && ax.values.length > 0);
  if (nonEmptyAxes.length === 0) {
    return { materializedVariants: [] };
  }

  const drafts = generateVariantCombinations(nonEmptyAxes, [], '0');
  const baseSku = (product.sku || product.id || 'KX').trim();
  const materializedVariants: ProductVariant[] = drafts.map((d, idx) => {
    const attrs = d.attributes || {};
    let colorVal: string | undefined;
    let sizeVal: string | undefined;
    for (const [k, val] of Object.entries(attrs)) {
      if (isColorAxis(k) && val) colorVal = val;
      if (isSizeAxis(k) && val) sizeVal = val;
    }
    return {
      id: `var-${product.id || 'p'}-${idx + 1}`,
      name: d.label.trim(),
      attributes: attrs,
      ...(sizeVal ? { size: sizeVal } : {}),
      ...(colorVal ? { color: colorVal } : {}),
      stock: 0,
      sku: d.sku?.trim() || `${baseSku}-V${idx + 1}`,
    };
  });

  return {
    materializedVariants,
    variationAxes:
      Array.isArray(product.variationAxes) && product.variationAxes.length > 0
        ? product.variationAxes
        : nonEmptyAxes,
  };
}

/**
 * Runs a safe, non-destructive single-source stock repair pass across a product array.
 * Never deletes products, never zeroes out admin stock, and never auto-changes `999` placeholders.
 */
export function runCatalogStockSingleSourceRepair(
  products: Product[],
  options?: { libraryTypes?: VariantLibraryType[]; nowIso?: string }
): {
  repairedProducts: Product[];
  reports: ProductStockRepairReport[];
  changedReports: ProductStockRepairReport[];
} {
  const nowIso = options?.nowIso || new Date().toISOString();
  const reports: ProductStockRepairReport[] = [];
  const repairedProducts: Product[] = [];

  for (const product of products) {
    if (!product) continue;
    const { materializedVariants, variationAxes } = materializeProductVariantsIfLegacy(
      product,
      options?.libraryTypes
    );
    const report = repairProductStockSingleSource(product, {
      materializedVariants,
      nowIso,
    });
    const finalProduct =
      report.changed && variationAxes && variationAxes.length > 0
        ? { ...report.repairedProduct, variationAxes }
        : report.repairedProduct;
    const finalReport: ProductStockRepairReport =
      finalProduct !== report.repairedProduct
        ? { ...report, repairedProduct: finalProduct }
        : report;
    reports.push(finalReport);
    repairedProducts.push(finalProduct);
  }

  return {
    repairedProducts,
    reports,
    changedReports: reports.filter((r) => r.changed),
  };
}

