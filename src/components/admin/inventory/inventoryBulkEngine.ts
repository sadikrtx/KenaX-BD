import type { Product, ProductVariant, StockMovementType } from '../../../types/index.ts';
import { getEffectivePhysicalStock } from '../../../utils/inventoryEngine.ts';
import { isVariantStockTracked, reconcileProductStockFields } from '../../../utils/stockUtils.ts';

export type BulkStockAdjustMode = 'set' | 'add' | 'subtract';

export interface InventoryBulkUpdateItem {
  previousProduct: Product;
  nextProduct: Product;
  log: {
    movementType: StockMovementType;
    previousStock: number;
    newStock: number;
    quantityChanged: number;
    reason: string;
    isVerification?: boolean;
    supplierId?: string;
    supplierName?: string;
  };
}

export interface InventoryBulkExecutionPayload {
  actionLabel: string;
  auditAction: string;
  items: InventoryBulkUpdateItem[];
}

/**
 * Computes resulting stock for a single product under Set / Add / Subtract mode.
 */
export function computeBulkAdjustedStock(
  currentStock: number,
  mode: BulkStockAdjustMode,
  amount: number
): number {
  const safeCurrent = Math.max(0, Math.round(Number(currentStock) || 0));
  const safeAmount = Math.max(0, Math.round(Number(amount) || 0));
  if (mode === 'set') return safeAmount;
  if (mode === 'add') return safeCurrent + safeAmount;
  return Math.max(0, safeCurrent - safeAmount);
}

/**
 * 1) Bulk stock adjustment (set / add / subtract) with reason and per-product history.
 * - Simple products update `product.stock`.
 * - Products with variants update each variant row cleanly (`set` sets each variant to `amount`,
 *   `add`/`subtract` adjusts each tracked variant or initializes untracked variants only on `set`/`add`).
 */
export function buildBulkStockAdjustUpdates(
  products: Product[],
  mode: BulkStockAdjustMode,
  amount: number,
  reason: string,
  staffName: string,
  nowISO: string = new Date().toISOString()
): InventoryBulkUpdateItem[] {
  const safeAmount = Math.max(0, Math.round(Number(amount) || 0));
  const cleanReason =
    reason.trim() ||
    (mode === 'set'
      ? `বাল্ক স্টক সেট (${safeAmount})`
      : mode === 'add'
      ? `বাল্ক স্টক যোগ (+${safeAmount})`
      : `বাল্ক স্টক বিয়োগ (-${safeAmount})`);

  const movementType: StockMovementType =
    mode === 'add' ? 'stock_in' : mode === 'subtract' ? 'manual_adjustment' : 'manual_adjustment';

  return products.map((product) => {
    const prevStock = getEffectivePhysicalStock(product);
    const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;

    let nextVariants: ProductVariant[] | undefined;
    let targetTotalStock = computeBulkAdjustedStock(prevStock, mode, safeAmount);

    if (hasVariants) {
      nextVariants = product.variants!.map((v) => {
        const tracked = isVariantStockTracked(v);
        const curV = tracked ? Math.max(0, Math.round(Number(v.stock))) : 0;
        let nextV: number | null;
        if (mode === 'set') {
          nextV = safeAmount;
        } else if (mode === 'add') {
          nextV = curV + safeAmount;
        } else {
          // Subtract only affects tracked variants (untracked remains untracked)
          nextV = tracked ? Math.max(0, curV - safeAmount) : null;
        }
        return {
          ...v,
          stock: nextV,
          ...(typeof nextV === 'number' ? { stockVerified: true, stockVerifiedAt: nowISO } : {}),
        };
      });
      targetTotalStock = nextVariants.reduce(
        (sum, v) => sum + (isVariantStockTracked(v) ? Math.max(0, Math.round(Number(v.stock))) : 0),
        0
      );
    }

    const nextProduct = reconcileProductStockFields({
      ...product,
      stock: targetTotalStock,
      ...(nextVariants ? { variants: nextVariants } : {}),
      stockVerified: true,
      stockVerifiedAt: nowISO,
      stockVerifiedBy: staffName,
      lastStockUpdatedAt: nowISO,
      updatedAt: nowISO,
    });

    return {
      previousProduct: product,
      nextProduct,
      log: {
        movementType,
        previousStock: prevStock,
        newStock: nextProduct.stock,
        quantityChanged: nextProduct.stock - prevStock,
        reason: cleanReason,
      },
    };
  });
}

/**
 * 2) Bulk Stock Verify confirm:
 * - Marks all selected products (and their variants) as `stockVerified: true`.
 * - Keeps quantities 100% UNCHANGED unless the owner explicitly edited a product's count in `countOverrides`.
 * - Typed count is ALWAYS the exact final stock (never delta-subtracted).
 */
export function buildBulkVerifyUpdates(
  products: Product[],
  countOverrides: Record<string, number | undefined>,
  reason: string,
  staffName: string,
  nowISO: string = new Date().toISOString()
): InventoryBulkUpdateItem[] {
  const cleanReason = reason.trim() || 'বাল্ক স্টক যাচাই নিশ্চিতকরণ';

  return products.map((product) => {
    const prevStock = getEffectivePhysicalStock(product);
    const overrideRaw = countOverrides[product.id];
    const hasOverride = typeof overrideRaw === 'number' && Number.isFinite(overrideRaw) && overrideRaw >= 0;
    const finalStock = hasOverride ? Math.max(0, Math.round(overrideRaw)) : prevStock;

    const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
    let nextVariants: ProductVariant[] | undefined;

    if (hasVariants) {
      nextVariants = product.variants!.map((v, idx) => {
        // Keep variant counts completely untouched when owner didn't edit the total
        if (!hasOverride || finalStock === prevStock) {
          return {
            ...v,
            stockVerified: true,
            stockVerifiedAt: nowISO,
          };
        }
        // If owner edited total count on a single-variant product, apply exact final count directly
        if (product.variants!.length === 1) {
          return {
            ...v,
            stock: finalStock,
            stockVerified: true,
            stockVerifiedAt: nowISO,
          };
        }
        // For multi-variant products with edited total, adjust proportionally or place delta on first row cleanly
        const diff = finalStock - prevStock;
        if (idx === 0) {
          const cur0 = isVariantStockTracked(v) ? Math.max(0, Math.round(Number(v.stock))) : 0;
          return {
            ...v,
            stock: Math.max(0, cur0 + diff),
            stockVerified: true,
            stockVerifiedAt: nowISO,
          };
        }
        return {
          ...v,
          stockVerified: true,
          stockVerifiedAt: nowISO,
        };
      });
    }

    const nextProduct = reconcileProductStockFields({
      ...product,
      stock: finalStock,
      ...(nextVariants ? { variants: nextVariants } : {}),
      stockVerified: true,
      stockVerifiedAt: nowISO,
      stockVerifiedBy: staffName,
      lastStockUpdatedAt: nowISO,
      updatedAt: nowISO,
    });

    return {
      previousProduct: product,
      nextProduct,
      log: {
        movementType: 'verification_correction',
        previousStock: prevStock,
        newStock: nextProduct.stock,
        quantityChanged: nextProduct.stock - prevStock,
        reason: cleanReason,
        isVerification: true,
      },
    };
  });
}

/**
 * 3) Bulk manual stock-out ON/OFF toggle (from Part 1 Rule 7).
 */
export function buildBulkManualStockOutUpdates(
  products: Product[],
  manualOutOfStock: boolean,
  reason: string,
  nowISO: string = new Date().toISOString()
): InventoryBulkUpdateItem[] {
  const cleanReason =
    reason.trim() ||
    (manualOutOfStock
      ? 'বাল্ক ম্যানুয়াল স্টক আউট চালু করা হয়েছে'
      : 'বাল্ক ম্যানুয়াল স্টক আউট বন্ধ (ইন স্টক) করা হয়েছে');

  return products.map((product) => {
    const prevStock = getEffectivePhysicalStock(product);
    const nextProduct = reconcileProductStockFields({
      ...product,
      manualOutOfStock: manualOutOfStock ? true : undefined,
      lastStockUpdatedAt: nowISO,
      updatedAt: nowISO,
    });

    return {
      previousProduct: product,
      nextProduct,
      log: {
        movementType: 'manual_adjustment',
        previousStock: prevStock,
        newStock: nextProduct.stock,
        quantityChanged: 0,
        reason: cleanReason,
      },
    };
  });
}

/**
 * 4) Bulk pre-order ON/OFF toggle (with optional release/delivery date).
 */
export function buildBulkPreOrderUpdates(
  products: Product[],
  isPreOrder: boolean,
  preOrderDate: string,
  reason: string,
  nowISO: string = new Date().toISOString()
): InventoryBulkUpdateItem[] {
  const trimmedDate = preOrderDate.trim();
  const cleanReason =
    reason.trim() ||
    (isPreOrder
      ? trimmedDate
        ? `বাল্ক প্রি-অর্ডার চালু করা হয়েছে (তারিখ: ${trimmedDate})`
        : 'বাল্ক প্রি-অর্ডার চালু করা হয়েছে'
      : 'বাল্ক প্রি-অর্ডার বন্ধ করা হয়েছে');

  return products.map((product) => {
    const prevStock = getEffectivePhysicalStock(product);
    const nextProduct = reconcileProductStockFields({
      ...product,
      isPreOrder,
      preOrderDate: isPreOrder && trimmedDate ? trimmedDate : undefined,
      updatedAt: nowISO,
    });

    return {
      previousProduct: product,
      nextProduct,
      log: {
        movementType: 'manual_adjustment',
        previousStock: prevStock,
        newStock: nextProduct.stock,
        quantityChanged: 0,
        reason: cleanReason,
      },
    };
  });
}

/**
 * 5a) Bulk category change.
 */
export function buildBulkCategoryUpdates(
  products: Product[],
  categoryName: string,
  categorySlug: string | undefined,
  reason: string,
  nowISO: string = new Date().toISOString()
): InventoryBulkUpdateItem[] {
  const cleanCat = categoryName.trim();
  const cleanReason = reason.trim() || `বাল্ক ক্যাটাগরি পরিবর্তন: ${cleanCat}`;

  return products.map((product) => {
    const prevStock = getEffectivePhysicalStock(product);
    const nextProduct: Product = {
      ...product,
      category: cleanCat,
      ...(categorySlug ? { categorySlug } : {}),
      updatedAt: nowISO,
    };

    return {
      previousProduct: product,
      nextProduct,
      log: {
        movementType: 'manual_adjustment',
        previousStock: prevStock,
        newStock: prevStock,
        quantityChanged: 0,
        reason: `${cleanReason} (${product.category || '—'} → ${cleanCat})`,
      },
    };
  });
}

/**
 * 5b) Bulk supplier assignment (or clear to Own Stock).
 */
export function buildBulkSupplierUpdates(
  products: Product[],
  supplier: { id: string; name: string; source?: 'supplier' | 'dealer' } | null,
  reason: string,
  nowISO: string = new Date().toISOString()
): InventoryBulkUpdateItem[] {
  const cleanReason =
    reason.trim() ||
    (supplier
      ? `বাল্ক সাপ্লায়ার নির্ধারণ: ${supplier.name}`
      : 'বাল্ক সাপ্লায়ার সরানো হয়েছে (নিজস্ব স্টক)');

  return products.map((product) => {
    const prevStock = getEffectivePhysicalStock(product);
    const nextProduct: Product = {
      ...product,
      supplierId: supplier ? supplier.id : undefined,
      supplierName: supplier ? supplier.name : undefined,
      lastSupplierId: supplier ? supplier.id : undefined,
      lastSupplierName: supplier ? supplier.name : undefined,
      updatedAt: nowISO,
    };

    return {
      previousProduct: product,
      nextProduct,
      log: {
        movementType: 'manual_adjustment',
        previousStock: prevStock,
        newStock: prevStock,
        quantityChanged: 0,
        reason: cleanReason,
        supplierId: supplier?.id,
        supplierName: supplier?.name,
      },
    };
  });
}

/**
 * Safe Undo builder: restores previous product snapshots and logs an explicit revert entry.
 */
export function buildBulkUndoUpdates(
  previousItems: InventoryBulkUpdateItem[],
  actionLabel: string,
  nowISO: string = new Date().toISOString()
): InventoryBulkUpdateItem[] {
  return previousItems.map((item) => {
    const currentStock = getEffectivePhysicalStock(item.nextProduct);
    const restoredStock = getEffectivePhysicalStock(item.previousProduct);
    const restoredProduct = reconcileProductStockFields({
      ...item.previousProduct,
      updatedAt: nowISO,
    });

    return {
      previousProduct: item.nextProduct,
      nextProduct: restoredProduct,
      log: {
        movementType: 'manual_adjustment',
        previousStock: currentStock,
        newStock: restoredProduct.stock,
        quantityChanged: restoredProduct.stock - currentStock,
        reason: `পূর্বাবস্থায় ফেরানো হয়েছে (Undo): ${actionLabel}`,
      },
    };
  });
}
