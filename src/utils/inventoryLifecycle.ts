import { Order, Product, StockLog, StockMovementType } from '../types';
import {
  classifyStockStatus,
  getEffectivePhysicalStock,
  getNormalizedOrderItems,
  isUnverifiedStock,
  matchProductForOrderItem,
  resolveProductThreshold,
} from './inventoryEngine';
import { findMatchingVariantIndexForOrderItem } from './variantSystem';
import {
  areAllVariantsUntracked,
  isProductStockUntracked,
  isVariantStockTracked,
  reconcileProductStockFields,
} from './stockUtils';

// ============================================================================
// N3: Pure Order -> Stock Lifecycle Transition Engine (Idempotent, Zero Double Counting)
// ============================================================================

export type ReturnStockDisposition = 'restock' | 'damaged';

export interface OrderStockTransitionResult {
  action:
    | 'none'
    | 'deduct_on_order'
    | 'deduct_on_delivery'
    | 'release_reserved_on_cancel'
    | 'restore_on_return'
    | 'route_return_to_damage';
  orderStockUpdates: Partial<Order>;
  updatedProducts: Product[];
  stockLogsToWrite: Array<Omit<StockLog, 'id' | 'timestamp'>>;
  lowStockCrossings: Array<{
    product: Product;
    previousAvailable: number;
    newAvailable: number;
    threshold: number;
  }>;
}

const DELIVERED_STATUSES = new Set(['delivered', 'completed']);
const CANCELLED_PRE_DELIVERY_STATUSES = new Set([
  'cancelled',
  'canceled',
  'rejected',
  'spam',
  'fake order',
  'failed delivery',
]);
const RETURNED_STATUSES = new Set(['returned', 'refunded']);

function applyQuantityDeltaToProduct(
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
  nowISO: string
): {
  updatedProduct: Product;
  previousStock: number;
  newStock: number;
  variantId?: string;
  variantName?: string;
  skippedUntracked?: boolean;
} {
  const variants = Array.isArray(product.variants) ? [...product.variants] : [];
  const prevTotal = getEffectivePhysicalStock(product);

  if (variants.length > 0) {
    const idx = findMatchingVariantIndexForOrderItem(variants, item);
    if (idx !== -1) {
      const target = variants[idx];
      // Untracked variation (`stock: null/undefined`) is NEVER decremented or turned into 0.
      if (!isVariantStockTracked(target)) {
        return {
          updatedProduct: product,
          previousStock: prevTotal,
          newStock: prevTotal,
          variantId: target.id,
          variantName: target.name,
          skippedUntracked: true,
        };
      }
      const nextVarStock = Math.max(0, Math.round(target.stock as number) + delta);
      variants[idx] = { ...target, stock: nextVarStock };
      const nextTotal = variants.reduce(
        (sum, v) => sum + (isVariantStockTracked(v) ? Math.max(0, Math.round(v.stock as number)) : 0),
        0
      );
      const reconciled = reconcileProductStockFields({
        ...product,
        variants,
        stock: nextTotal,
        lastStockUpdatedAt: nowISO,
        updatedAt: nowISO,
      });
      return {
        updatedProduct: reconciled,
        previousStock: prevTotal,
        newStock: reconciled.stock,
        variantId: target.id,
        variantName: target.name,
      };
    }
    if (areAllVariantsUntracked(product)) {
      return {
        updatedProduct: product,
        previousStock: prevTotal,
        newStock: prevTotal,
        skippedUntracked: true,
      };
    }
  }

  if (isProductStockUntracked(product)) {
    return {
      updatedProduct: product,
      previousStock: prevTotal,
      newStock: prevTotal,
      skippedUntracked: true,
    };
  }

  const nextStock = Math.max(0, prevTotal + delta);
  const reconciled = reconcileProductStockFields({
    ...product,
    stock: nextStock,
    lastStockUpdatedAt: nowISO,
    updatedAt: nowISO,
  });
  return {
    updatedProduct: reconciled,
    previousStock: prevTotal,
    newStock: reconciled.stock,
  };
}

/**
 * Pure idempotent stock deduction on Order Placement.
 * Deducts exact variant (or product) stock immediately when an order is placed,
 * clamped to >= 0, reconciling `product.stock` and `product.stockStatus` in lockstep.
 * Subsequent delivery transition checks `stockDeducted` so stock is NEVER double-deducted,
 * and cancellation/return restores the exact same variant's stock cleanly.
 */
export function applyOrderPlacementStockDeduction(params: {
  order: Order | undefined;
  products: Product[];
  staffId?: string;
  staffName?: string;
  staffRole?: string;
  nowISO: string;
}): OrderStockTransitionResult {
  const {
    order,
    products,
    staffId = 'storefront-order',
    staffName = 'অর্ডার প্লেসমেন্ট',
    staffRole = 'System',
    nowISO,
  } = params;

  const empty: OrderStockTransitionResult = {
    action: 'none',
    orderStockUpdates: {},
    updatedProducts: [],
    stockLogsToWrite: [],
    lowStockCrossings: [],
  };

  if (!order) return empty;
  if (order.isIncompleteOrder) return empty;
  if (order.stockDeducted || order.stockLifecycleState === 'deducted') return empty;

  const statusLower = String(order.orderStatus || order.status || '').trim().toLowerCase();
  if (CANCELLED_PRE_DELIVERY_STATUSES.has(statusLower) || RETURNED_STATUSES.has(statusLower)) {
    return empty;
  }

  const orderItems = getNormalizedOrderItems(order);
  if (orderItems.length === 0) return empty;

  const workingProducts = new Map<string, Product>();
  products.forEach((p) => workingProducts.set(p.id, p));

  const touchedProductIds = new Set<string>();
  const stockLogsToWrite: Array<Omit<StockLog, 'id' | 'timestamp'>> = [];
  const lowStockCrossings: OrderStockTransitionResult['lowStockCrossings'] = [];

  for (const item of orderItems) {
    const matched = matchProductForOrderItem(Array.from(workingProducts.values()), item);
    if (!matched) continue;
    if (matched.isPreOrder) continue;

    const qty = Math.max(1, item.quantity);
    const prevStock = getEffectivePhysicalStock(matched);
    const applied = applyQuantityDeltaToProduct(matched, -qty, item, nowISO);
    if (applied.skippedUntracked) continue;
    workingProducts.set(matched.id, applied.updatedProduct);
    touchedProductIds.add(matched.id);

    stockLogsToWrite.push({
      productId: matched.id,
      productName: matched.name,
      sku: matched.sku,
      variantId: applied.variantId,
      variantName: applied.variantName,
      movementType: 'sale_delivery',
      staffId,
      staffName,
      staffRole,
      previousStock: applied.previousStock,
      newStock: applied.newStock,
      quantityChanged: -qty,
      reason: `অর্ডার প্লেস: #${order.id} (${qty}টি পণ্য স্টক থেকে কর্তন)`,
      orderId: order.id,
    });

    const { threshold } = resolveProductThreshold(applied.updatedProduct);
    if (!isUnverifiedStock(applied.updatedProduct) && !isProductStockUntracked(applied.updatedProduct)) {
      const prevStatus = classifyStockStatus(prevStock, threshold, false);
      const nextStatusClass = classifyStockStatus(applied.newStock, threshold, false);
      if (
        (prevStatus === 'healthy' && (nextStatusClass === 'low' || nextStatusClass === 'out')) ||
        (prevStatus === 'low' && nextStatusClass === 'out') ||
        (applied.newStock <= threshold && prevStock > threshold)
      ) {
        lowStockCrossings.push({
          product: applied.updatedProduct,
          previousAvailable: prevStock,
          newAvailable: applied.newStock,
          threshold,
        });
      }
    }
  }

  if (touchedProductIds.size === 0) return empty;

  return {
    action: 'deduct_on_order',
    orderStockUpdates: {
      stockDeducted: true,
      stockDeductedAt: nowISO,
      stockLifecycleState: 'deducted',
    },
    updatedProducts: Array.from(touchedProductIds).map((id) => workingProducts.get(id)!),
    stockLogsToWrite,
    lowStockCrossings,
  };
}

/**
 * Pure transition calculator for Order Status -> Inventory Stock Lifecycle.
 * Guarantees idempotency:
 * - Delivered/Completed deducts Physical stock ONCE (`!existing.stockDeducted && stockLifecycleState !== 'deducted'`).
 * - Cancelled before delivery leaves Physical untouched, releases Reserved dynamically, and logs ONCE (`stockLifecycleState !== 'released'`).
 * - Returned after delivery either restores Physical ONCE (`returnDisposition: 'restock'`) OR routes to Damage (`returnDisposition: 'damaged'`) without re-adding to sellable stock.
 */
export function evaluateOrderStockTransition(params: {
  existingOrder: Order | undefined;
  nextStatus: string;
  products: Product[];
  staffId: string;
  staffName: string;
  staffRole: string;
  nowISO: string;
  returnDisposition?: ReturnStockDisposition;
  reservedByProductBefore?: Map<string, number>;
}): OrderStockTransitionResult {
  const {
    existingOrder,
    nextStatus,
    products,
    staffId,
    staffName,
    staffRole,
    nowISO,
    returnDisposition = 'restock',
    reservedByProductBefore,
  } = params;

  const empty: OrderStockTransitionResult = {
    action: 'none',
    orderStockUpdates: {},
    updatedProducts: [],
    stockLogsToWrite: [],
    lowStockCrossings: [],
  };

  if (!existingOrder) return empty;
  const orderItems = getNormalizedOrderItems(existingOrder);
  if (orderItems.length === 0) return empty;

  const nextLower = String(nextStatus || '').trim().toLowerCase();
  const isDelivered = DELIVERED_STATUSES.has(nextLower);
  const isReturned = RETURNED_STATUSES.has(nextLower);
  const isCancelled = CANCELLED_PRE_DELIVERY_STATUSES.has(nextLower);

  const alreadyDeducted =
    Boolean(existingOrder.stockDeducted) || existingOrder.stockLifecycleState === 'deducted';
  const alreadyReleased = existingOrder.stockLifecycleState === 'released';
  const alreadyReturnedRestocked = existingOrder.stockLifecycleState === 'returned_to_stock';
  const alreadyReturnedDamaged = existingOrder.stockLifecycleState === 'returned_damaged';

  const workingProducts = new Map<string, Product>();
  products.forEach((p) => workingProducts.set(p.id, p));

  const touchedProductIds = new Set<string>();
  const stockLogsToWrite: Array<Omit<StockLog, 'id' | 'timestamp'>> = [];
  const lowStockCrossings: OrderStockTransitionResult['lowStockCrossings'] = [];

  // -------------------------------------------------------------------------
  // Case 1: Order DELIVERED / COMPLETED (Deduct from Physical stock ONCE)
  // -------------------------------------------------------------------------
  if (isDelivered && !alreadyDeducted && !alreadyReturnedDamaged) {
    for (const item of orderItems) {
      const matched = matchProductForOrderItem(Array.from(workingProducts.values()), item);
      if (!matched) continue;

      const qty = Math.max(1, item.quantity);
      const prevReserved = reservedByProductBefore?.get(matched.id) ?? qty;
      const prevAvail = Math.max(0, getEffectivePhysicalStock(matched) - prevReserved);

      const applied = applyQuantityDeltaToProduct(matched, -qty, item, nowISO);
      if (applied.skippedUntracked) continue;
      workingProducts.set(matched.id, applied.updatedProduct);
      touchedProductIds.add(matched.id);

      stockLogsToWrite.push({
        productId: matched.id,
        productName: matched.name,
        sku: matched.sku,
        variantId: applied.variantId,
        variantName: applied.variantName,
        movementType: 'sale_delivery',
        staffId: staffId || 'staff-delivery',
        staffName: staffName || 'ডেলিভারি কনফার্মেশন',
        staffRole: staffRole || 'Staff',
        previousStock: applied.previousStock,
        newStock: applied.newStock,
        quantityChanged: -qty,
        reason: `অর্ডার ডেলিভার্ড: #${existingOrder.id} (${qty}টি পণ্য স্টক থেকে কর্তন)`,
        orderId: existingOrder.id,
      });

      // After delivery, both physical and reserved drop by qty, so available stays equal
      // unless reserved was not counted yet. Check crossing cleanly.
      const nextReserved = Math.max(0, prevReserved - qty);
      const nextAvail = Math.max(0, applied.newStock - nextReserved);
      const { threshold } = resolveProductThreshold(applied.updatedProduct);
      if (!isUnverifiedStock(applied.updatedProduct) && !isProductStockUntracked(applied.updatedProduct)) {
        const prevStatus = classifyStockStatus(prevAvail, threshold, false);
        const nextStatusClass = classifyStockStatus(nextAvail, threshold, false);
        if (
          (prevStatus === 'healthy' && (nextStatusClass === 'low' || nextStatusClass === 'out')) ||
          (prevStatus === 'low' && nextStatusClass === 'out') ||
          (nextAvail <= threshold && applied.previousStock > threshold)
        ) {
          lowStockCrossings.push({
            product: applied.updatedProduct,
            previousAvailable: prevAvail,
            newAvailable: nextAvail,
            threshold,
          });
        }
      }
    }

    return {
      action: 'deduct_on_delivery',
      orderStockUpdates: {
        stockDeducted: true,
        stockDeductedAt: nowISO,
        stockLifecycleState: 'deducted',
      },
      updatedProducts: Array.from(touchedProductIds).map((id) => workingProducts.get(id)!),
      stockLogsToWrite,
      lowStockCrossings,
    };
  }

  // -------------------------------------------------------------------------
  // Case 2: Order CANCELLED BEFORE DELIVERY (Release Reserved, Physical untouched)
  // -------------------------------------------------------------------------
  if (isCancelled && !alreadyDeducted && !alreadyReleased && !alreadyReturnedDamaged) {
    for (const item of orderItems) {
      const matched = matchProductForOrderItem(Array.from(workingProducts.values()), item);
      if (!matched) continue;
      const qty = Math.max(1, item.quantity);
      const currentPhysical = getEffectivePhysicalStock(matched);

      stockLogsToWrite.push({
        productId: matched.id,
        productName: matched.name,
        sku: matched.sku,
        movementType: 'order_cancelled_release',
        staffId: staffId || 'staff-cancel',
        staffName: staffName || 'অর্ডার বাতিল',
        staffRole: staffRole || 'Staff',
        previousStock: currentPhysical,
        newStock: currentPhysical,
        quantityChanged: 0,
        reason: `অর্ডার বাতিল (${nextStatus}): #${existingOrder.id} (${qty}টি রিজার্ভড ইউনিট বিক্রিযোগ্য স্টকে মুক্ত)`,
        orderId: existingOrder.id,
      });
    }

    return {
      action: 'release_reserved_on_cancel',
      orderStockUpdates: {
        stockDeducted: false,
        stockLifecycleState: 'released',
      },
      updatedProducts: [],
      stockLogsToWrite,
      lowStockCrossings: [],
    };
  }

  // -------------------------------------------------------------------------
  // Case 3: Order RETURNED / CANCELLED AFTER DELIVERY (plus damaged returns pre-deduction)
  // -------------------------------------------------------------------------
  if (isReturned || (alreadyDeducted && isCancelled)) {
    const itemIsDamaged = (item: any) =>
      returnDisposition === 'damaged' ||
      String(item?.returnReason || '').trim() === 'ড্যামেজ' ||
      (!item?.returnReason && String(existingOrder.returnReason || '').trim() === 'ড্যামেজ');

    // Subcase 3A: Any returned item is DAMAGED (routes to damagedStock + damage StockLog even if parcel wasn't marked Delivered first)
    if (isReturned && !alreadyReturnedDamaged) {
      const damagedItems = orderItems.filter(itemIsDamaged);
      const restockItems = alreadyDeducted && !alreadyReturnedRestocked
        ? orderItems.filter((it) => !itemIsDamaged(it))
        : [];

      if (damagedItems.length > 0 || restockItems.length > 0) {
        for (const item of damagedItems) {
          const matched = matchProductForOrderItem(Array.from(workingProducts.values()), item);
          if (!matched) continue;
          const qty = Math.max(1, item.quantity);
          const currentPhysical = getEffectivePhysicalStock(matched);
          const nextDamaged = (Number(matched.damagedStock) || 0) + qty;
          const updatedProd: Product = {
            ...matched,
            damagedStock: nextDamaged,
            lastStockUpdatedAt: nowISO,
            updatedAt: nowISO,
          };
          workingProducts.set(matched.id, updatedProd);
          touchedProductIds.add(matched.id);

          stockLogsToWrite.push({
            productId: matched.id,
            productName: matched.name,
            sku: matched.sku,
            movementType: 'damage',
            staffId: staffId || 'staff-return',
            staffName: staffName || 'রিটার্ন ড্যামেজ',
            staffRole: staffRole || 'Staff',
            previousStock: currentPhysical,
            newStock: currentPhysical,
            quantityChanged: 0,
            damagedQty: qty,
            reason: `রিটার্ন ড্যামেজড: #${existingOrder.id} (${qty}টি পণ্য ক্ষতিগ্রস্ত — বিক্রিযোগ্য স্টকে যোগ হয়নি)`,
            orderId: existingOrder.id,
          });
        }

        for (const item of restockItems) {
          const matched = matchProductForOrderItem(Array.from(workingProducts.values()), item);
          if (!matched) continue;
          const qty = Math.max(1, item.quantity);
          const applied = applyQuantityDeltaToProduct(matched, +qty, item, nowISO);
          if (applied.skippedUntracked) continue;
          workingProducts.set(matched.id, applied.updatedProduct);
          touchedProductIds.add(matched.id);

          stockLogsToWrite.push({
            productId: matched.id,
            productName: matched.name,
            sku: matched.sku,
            variantId: applied.variantId,
            variantName: applied.variantName,
            movementType: 'return_to_stock',
            staffId: staffId || 'staff-return',
            staffName: staffName || 'স্টক রিস্টোর',
            staffRole: staffRole || 'Staff',
            previousStock: applied.previousStock,
            newStock: applied.newStock,
            quantityChanged: +qty,
            reason: `রিটার্ন থেকে স্টকে ফেরত (${nextStatus}): #${existingOrder.id} (+${qty}টি পণ্য)`,
            orderId: existingOrder.id,
          });
        }

        const allDamaged = damagedItems.length === orderItems.length;
        return {
          action: damagedItems.length > 0 && restockItems.length === 0 ? 'route_return_to_damage' : 'restore_on_return',
          orderStockUpdates: {
            stockDeducted: allDamaged ? existingOrder.stockDeducted : false,
            stockLifecycleState: allDamaged ? 'returned_damaged' : 'returned_to_stock',
            returnStockDisposition: allDamaged ? 'damaged' : 'restocked',
            returnStockHandledAt: nowISO,
            returnStockHandledBy: staffName,
          },
          updatedProducts: Array.from(touchedProductIds).map((id) => workingProducts.get(id)!),
          stockLogsToWrite,
          lowStockCrossings: [],
        };
      }
    }

    // Subcase 3B: Cancelled after delivery -> Return to Physical/Available ONCE
    if (alreadyDeducted && isCancelled && !alreadyReturnedRestocked && !alreadyReturnedDamaged) {
      for (const item of orderItems) {
        const matched = matchProductForOrderItem(Array.from(workingProducts.values()), item);
        if (!matched) continue;
        const qty = Math.max(1, item.quantity);
        const applied = applyQuantityDeltaToProduct(matched, +qty, item, nowISO);
        if (applied.skippedUntracked) continue;
        workingProducts.set(matched.id, applied.updatedProduct);
        touchedProductIds.add(matched.id);

        stockLogsToWrite.push({
          productId: matched.id,
          productName: matched.name,
          sku: matched.sku,
          variantId: applied.variantId,
          variantName: applied.variantName,
          movementType: 'return_to_stock',
          staffId: staffId || 'staff-return',
          staffName: staffName || 'স্টক রিস্টোর',
          staffRole: staffRole || 'Staff',
          previousStock: applied.previousStock,
          newStock: applied.newStock,
          quantityChanged: +qty,
          reason: `রিটার্ন থেকে স্টকে ফেরত (${nextStatus}): #${existingOrder.id} (+${qty}টি পণ্য)`,
          orderId: existingOrder.id,
        });
      }

      return {
        action: 'restore_on_return',
        orderStockUpdates: {
          stockDeducted: false,
          stockLifecycleState: 'released',
        },
        updatedProducts: Array.from(touchedProductIds).map((id) => workingProducts.get(id)!),
        stockLogsToWrite,
        lowStockCrossings: [],
      };
    }
  }

  return empty;
}

// ============================================================================
// N5: Low-Stock / Reorder Alert Hook
// Uses the existing Firestore `notifications` collection (`type: 'stock'`) and
// exposes a clearly marked integration point into the store's WhatsApp pinned-admin path.
// Does NOT create a second alert system.
// ============================================================================

export interface LowStockAlertResult {
  triggered: boolean;
  notificationCreated: boolean;
  whatsappDispatched: boolean;
  reason?: string;
}

export async function triggerLowStockAlertIfCrossed(params: {
  product: Product;
  previousAvailable: number;
  newAvailable: number;
  threshold: number;
  actorName?: string;
  actorRole?: string;
  movementType?: StockMovementType;
}): Promise<LowStockAlertResult> {
  const { product, previousAvailable, newAvailable, threshold, actorName, actorRole } = params;

  if (isUnverifiedStock(product) || isProductStockUntracked(product)) {
    return { triggered: false, notificationCreated: false, whatsappDispatched: false, reason: 'untracked_or_unverified_stock' };
  }

  const prevStatus = classifyStockStatus(previousAvailable, threshold, false);
  const nextStatus = classifyStockStatus(newAvailable, threshold, false);

  const crossedIntoLow = prevStatus === 'healthy' && nextStatus === 'low';
  const crossedIntoOut = (prevStatus === 'healthy' || prevStatus === 'low') && nextStatus === 'out';

  if (!crossedIntoLow && !crossedIntoOut) {
    return { triggered: false, notificationCreated: false, whatsappDispatched: false, reason: 'no_threshold_crossing' };
  }

  const isOut = nextStatus === 'out';
  const title = isOut ? 'স্টক শেষ সতর্কতা (Out of Stock)' : 'কম স্টক সতর্কতা (Low Stock)';
  const message = isOut
    ? `${product.name} (#${product.sku}) এর বিক্রিযোগ্য স্টক ০ হয়ে গেছে। দ্রুত রিস্টক করুন।`
    : `${product.name} (#${product.sku}) এর বিক্রিযোগ্য স্টক কমে ${newAvailable} ইউনিটে নেমেছে (সীমা: ${threshold})।`;

  let notificationCreated = false;
  try {
    const { addNotificationToDB } = await import('../lib/firebase');
    await addNotificationToDB({
      type: 'stock',
      title,
      message,
      link: '/?view=admin&tab=inventory',
      isRead: false,
    });
    notificationCreated = true;
  } catch (err) {
    console.warn('[Inventory Low-Stock Hook] Failed to write admin notification:', err);
  }

  // INTEGRATION POINT (N5): Existing WhatsApp Pinned-Admin alert path.
  // WhatsAppEventType does not yet include a dedicated `low_stock_alert` template,
  // so when WhatsApp automation + pinnedAdminNumber are enabled, we dispatch directly
  // through `sendWhatsAppReply` to the pinned admin number without building a second alert system.
  let whatsappDispatched = false;
  try {
    const { getWhatsAppSettingsFromDB, sendWhatsAppReply } = await import('../lib/whatsappService');
    const waSettings = await getWhatsAppSettingsFromDB();
    if (waSettings?.enabled && waSettings.pinnedAdminNumber && waSettings.autoSendToPinnedAdmin !== false) {
      const res = await sendWhatsAppReply({
        to: waSettings.pinnedAdminNumber,
        text: `⚠️ *${title}*\nপণ্য: ${product.name}\nSKU: #${product.sku}\nবিক্রিযোগ্য স্টক: ${newAvailable} (সীমা: ${threshold})`,
        staffMember: actorName || 'Inventory System',
        staffRole: actorRole || 'system',
      });
      whatsappDispatched = Boolean(res?.success);
    }
  } catch (waErr) {
    console.warn('[Inventory Low-Stock Hook] WhatsApp dispatch skipped:', waErr);
  }

  return {
    triggered: true,
    notificationCreated,
    whatsappDispatched,
  };
}
