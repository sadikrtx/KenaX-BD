import type { Order, UserRole } from '../types/index.ts';
import { hasPermission } from '../lib/permissions.ts';
import type { AdminTab } from '../components/admin/AdminSidebar.tsx';
import {
  computeOrderCodLedger,
  isCodOrderForCollection,
  isTestOrderRecord,
} from './codCollectionEngine.ts';
import {
  buildNormalizedAdvanceRecords,
  computeAdvanceSummaryMetrics,
} from './advancePaymentEngine.ts';

export const MERGED_PAYMENTS_ADVANCE_TAB_ID: AdminTab = 'payments-advance';

export type PaymentsAdvanceSubTab = 'cod' | 'advance';

export const ORDERED_PAYMENTS_ADVANCE_SUBTABS: readonly PaymentsAdvanceSubTab[] = [
  'cod',
  'advance',
] as const;

export const PAYMENTS_ADVANCE_SUBTAB_STORAGE_KEY =
  'kenax_admin_payments_advance_subtab_v1';

export const LEGACY_PAYMENTS_ADVANCE_TABS: ReadonlySet<string> = new Set([
  'payments-advance',
  'payments',
  'delivery-advance',
]);

export function isMergedPaymentsAdvanceTab(tab: string | null | undefined): boolean {
  return Boolean(tab && LEGACY_PAYMENTS_ADVANCE_TABS.has(tab));
}

export function normalizePaymentsAdvanceSubTab(
  raw?: string | null
): PaymentsAdvanceSubTab | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'cod' || cleaned === 'payments') {
    return 'cod';
  }
  if (cleaned === 'advance' || cleaned === 'delivery-advance') {
    return 'advance';
  }
  return null;
}

export function loadSavedPaymentsAdvanceSubTab(): PaymentsAdvanceSubTab | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return normalizePaymentsAdvanceSubTab(
      window.localStorage.getItem(PAYMENTS_ADVANCE_SUBTAB_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

export function savePaymentsAdvanceSubTab(subTab: PaymentsAdvanceSubTab): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(PAYMENTS_ADVANCE_SUBTAB_STORAGE_KEY, subTab);
  } catch {}
}

/**
 * Resolves the target sub-tab from a route tab ID, explicit subtab query param, or remembered sub-tab:
 * - `delivery-advance` -> `'advance'` (unless explicitSubTab overrides)
 * - `payments` -> `'cod'` (unless explicitSubTab overrides)
 * - `payments-advance` -> explicitSubTab || savedSubTab || `'cod'` (first sub-tab is default)
 */
export function resolvePaymentsAdvanceSubTabFromRoute(
  tab: string | null | undefined,
  explicitSubTab?: string | null,
  savedSubTab?: string | null
): PaymentsAdvanceSubTab | null {
  const explicit = normalizePaymentsAdvanceSubTab(explicitSubTab);
  if (explicit) return explicit;
  if (tab === 'delivery-advance') return 'advance';
  if (tab === 'payments') return 'cod';
  if (tab === 'payments-advance') {
    return normalizePaymentsAdvanceSubTab(savedSubTab) || loadSavedPaymentsAdvanceSubTab() || 'cod';
  }
  return null;
}

export interface PaymentsAdvancePermissionMatrix {
  canViewCodPayments: boolean;
  canCollectCodPayments: boolean;
  canViewAdvancePayments: boolean;
  canViewMergedTab: boolean;
}

/**
 * Preserves each sub-tab's exact existing permission gate:
 * - Sub-tab 1 ("পেমেন্ট (COD আদায়)"): gated by `payments.view`; collect/reverse actions gated by `payments.collect`
 * - Sub-tab 2 ("অগ্রিম পেমেন্ট"): gated by `payments.verify`
 * - Sidebar entry ("পেমেন্ট ও অগ্রিম"): visible if the staff member has EITHER `payments.view` OR `payments.verify`
 */
export function resolvePaymentsAdvancePermissions(
  currentRole: UserRole,
  staffPermissions?: string[]
): PaymentsAdvancePermissionMatrix {
  const canViewCodPayments = hasPermission(currentRole, staffPermissions, 'payments.view');
  const canCollectCodPayments = hasPermission(currentRole, staffPermissions, 'payments.collect');
  const canViewAdvancePayments = hasPermission(currentRole, staffPermissions, 'payments.verify');

  return {
    canViewCodPayments,
    canCollectCodPayments,
    canViewAdvancePayments,
    canViewMergedTab: canViewCodPayments || canViewAdvancePayments,
  };
}

export function isPaymentsAdvanceSubTabAllowed(
  subTab: PaymentsAdvanceSubTab,
  perms: PaymentsAdvancePermissionMatrix
): boolean {
  if (subTab === 'cod') return perms.canViewCodPayments;
  if (subTab === 'advance') return perms.canViewAdvancePayments;
  return false;
}

export function resolveAllowedPaymentsAdvanceSubTab(
  requested: PaymentsAdvanceSubTab | null | undefined,
  perms: PaymentsAdvancePermissionMatrix,
  savedSubTab?: PaymentsAdvanceSubTab | string | null
): PaymentsAdvanceSubTab | null {
  if (requested && isPaymentsAdvanceSubTabAllowed(requested, perms)) {
    return requested;
  }
  const normalizedSaved = normalizePaymentsAdvanceSubTab(savedSubTab as string | null);
  if (normalizedSaved && isPaymentsAdvanceSubTabAllowed(normalizedSaved, perms)) {
    return normalizedSaved;
  }
  for (const candidate of ORDERED_PAYMENTS_ADVANCE_SUBTABS) {
    if (isPaymentsAdvanceSubTabAllowed(candidate, perms)) {
      return candidate;
    }
  }
  return null;
}

/* ============================================================================
 * Shared Exact Financial Calculations for the Combined Summary Strip
 * Reuses the exact definitions from AdminPayments.tsx and AdminDeliveryAdvance.tsx
 * with zero redefinition or new math.
 * ========================================================================== */

export function isPaymentsLedgerAdvanceOrder(o: Order): boolean {
  if (o.paymentOptionType === 'delivery_only' || o.paymentOptionType === 'full') return true;
  const methodLower = (o.paymentMethod || '').toLowerCase();
  if (
    methodLower.includes('delivery charge') ||
    methodLower.includes('advance') ||
    methodLower.includes('delivery only')
  ) {
    return true;
  }
  if (
    o.paymentMethod &&
    o.paymentMethod !== 'Cash on Delivery' &&
    !methodLower.includes('cod') &&
    !methodLower.includes('cash')
  ) {
    return true;
  }
  if (o.paidAmount && o.paidAmount > 0) return true;
  return false;
}

export function isPaymentsLedgerCODOrder(o: Order): boolean {
  return !isPaymentsLedgerAdvanceOrder(o);
}

export function isPaymentsLedgerOrderCollected(o: Order): boolean {
  return (
    o.orderStatus === 'Delivered' ||
    o.orderStatus === 'Completed' ||
    o.paymentStatus === 'Paid'
  );
}

export function isPaymentsLedgerOrderCancelledOrReturned(o: Order): boolean {
  return (
    o.orderStatus === 'Cancelled' ||
    o.orderStatus === 'Returned' ||
    o.orderStatus === 'Rejected' ||
    o.orderStatus === 'Fake Order'
  );
}

export function getPaymentsLedgerOrderFinancials(o: Order) {
  const total = Math.max(0, Number(o.totalAmount || 0));
  const delivery = Math.max(0, Number(o.deliveryCharge ?? 0));
  const discount = Math.max(0, Number(o.discountAmount ?? o.discount ?? 0));
  const rawSubtotal = Number(o.subtotal || 0);
  const subtotal =
    rawSubtotal > 0 ? rawSubtotal : Math.max(0, total - delivery + discount);
  const paidAmount = Math.max(0, Number(o.paidAmount || 0));
  const codDue = isPaymentsLedgerCODOrder(o)
    ? total
    : Math.max(0, Number(o.dueAmount ?? Math.max(0, total - paidAmount)));
  return { total, subtotal, delivery, discount, paidAmount, codDue };
}

export function isAdvanceLedgerDeliveryAdvanceOrder(o: Order): boolean {
  if (o.paymentOptionType === 'delivery_only') return true;
  if (o.paymentMethod === 'Delivery Charge Only') return true;
  if (
    o.paymentOptionType !== 'full' &&
    o.paymentOptionType !== 'cod' &&
    o.paidAmount !== undefined &&
    o.paidAmount > 0 &&
    o.paidAmount === o.deliveryCharge &&
    o.deliveryCharge > 0
  ) {
    return true;
  }
  return false;
}

export function isAdvanceLedgerFullAdvanceOrder(o: Order): boolean {
  if (o.paymentOptionType === 'full') return true;
  if (
    o.paidAmount !== undefined &&
    o.paidAmount >= o.totalAmount &&
    o.totalAmount > 0
  ) {
    return true;
  }
  if (
    o.paymentMethod !== 'Cash on Delivery' &&
    o.paymentMethod !== 'Delivery Charge Only' &&
    o.paymentOptionType !== 'delivery_only' &&
    o.paymentOptionType !== 'cod' &&
    (o.transactionId || (o.paidAmount && o.paidAmount > (o.deliveryCharge || 0)))
  ) {
    return true;
  }
  return false;
}

export function isAdvanceLedgerAnyAdvanceOrder(o: Order): boolean {
  return (
    isAdvanceLedgerDeliveryAdvanceOrder(o) || isAdvanceLedgerFullAdvanceOrder(o)
  );
}

export function isAdvanceLedgerVerified(o: Order): boolean {
  return o.paymentStatus === 'Verified' || o.paymentStatus === 'Paid';
}

export function getAdvanceLedgerAmount(o: Order): number {
  if (o.paidAmount !== undefined && o.paidAmount > 0) return Number(o.paidAmount);
  if (isAdvanceLedgerDeliveryAdvanceOrder(o)) return Number(o.deliveryCharge || 0);
  return Number(o.totalAmount || 0);
}

export interface CombinedPaymentsAdvanceSummary {
  codRecordCount: number;
  advanceRecordCount: number;
  /** মোট আদায় হয়েছে (COD collectedTotal) */
  collectedTotal: number;
  collectedCount: number;
  /** অগ্রিম গৃহীত (Advance verified + adjusted total, excluding refunded/cancelled) */
  advanceVerifiedTotal: number;
  advanceVerifiedCount: number;
  /** অগ্রিম যাচাই বাকি */
  advancePendingTotal: number;
  advancePendingCount: number;
  /** সমন্বিত অগ্রিম (ডেলিভার্ড অর্ডার) */
  advanceAdjustedTotal: number;
  advanceAdjustedCount: number;
  /** আদায় বাকি (COD pendingTotal) */
  pendingTotal: number;
  pendingCount: number;
}

/**
 * Computes the summary numbers for the Payments & Advance Hub strip:
 * - COD strip values from `codCollectionEngine`
 * - Advance strip values from `advancePaymentEngine`
 */
export function computeCombinedPaymentsAdvanceSummary(
  orders: Order[]
): CombinedPaymentsAdvanceSummary {
  const safeOrders = (Array.isArray(orders) ? orders : []).filter(
    (o) => !isTestOrderRecord(o)
  );
  const codOrders = safeOrders.filter(isCodOrderForCollection);

  let collectedTotal = 0;
  let collectedCount = 0;
  let pendingTotal = 0;
  let pendingCount = 0;

  for (const o of codOrders) {
    const ledger = computeOrderCodLedger(o);
    if (ledger.delivery.stage === 'returned') continue;
    if (ledger.collectedAmount > 0) {
      collectedTotal += ledger.collectedAmount;
      if (ledger.paymentState === 'collected') {
        collectedCount += 1;
      }
    }
    if (ledger.remainingAmount > 0) {
      pendingTotal += ledger.remainingAmount;
      pendingCount += 1;
    }
  }

  const advanceRecords = buildNormalizedAdvanceRecords(safeOrders);
  const advanceMetrics = computeAdvanceSummaryMetrics(advanceRecords);

  return {
    codRecordCount: codOrders.length,
    advanceRecordCount: advanceRecords.length,
    collectedTotal,
    collectedCount,
    advanceVerifiedTotal: advanceMetrics.verifiedTotal,
    advanceVerifiedCount: advanceMetrics.verifiedCount,
    advancePendingTotal: advanceMetrics.pendingTotal,
    advancePendingCount: advanceMetrics.pendingCount,
    advanceAdjustedTotal: advanceMetrics.adjustedTotal,
    advanceAdjustedCount: advanceMetrics.adjustedCount,
    pendingTotal,
    pendingCount,
  };
}
