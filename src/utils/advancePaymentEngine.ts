import type {
  AdvanceEntryStatus,
  AdvanceGateway,
  AdvanceHistoryEvent,
  AdvancePaymentEntry,
  AdvanceSource,
  Order,
  OrderPaymentRecord,
  OrderTimelineEvent,
  StaffUser,
} from '../types/index.ts';
import { isTestOrderRecord } from './codCollectionEngine.ts';
import { normalizeCanonicalStage } from './orderStatusMachine.ts';
import { formatTakaBn } from './formatters.ts';

// ============================================================================
// ADVANCE PAYMENT DOMAIN ENGINE — SINGLE SOURCE OF TRUTH
// ============================================================================

export const CANONICAL_ADVANCE_GATEWAYS: readonly AdvanceGateway[] = [
  'bKash',
  'Nagad',
  'Rocket',
  'Bank Transfer',
  'Cash',
] as const;

export type AdvanceDisplayStatus =
  | 'pending_verification'
  | 'verified'
  | 'adjusted'
  | 'cancelled'
  | 'refunded';

export interface NormalizedAdvanceRecord {
  key: string; // `${order.id}::${entry.id}`
  entry: AdvancePaymentEntry;
  order: Order;
  displayStatus: AdvanceDisplayStatus;
  gateway: AdvanceGateway;
  gatewayLabelBn: string;
  source: AdvanceSource;
  sourceLabelBn: string;
  advanceType: 'delivery_only' | 'full';
  amount: number;
  orderTotal: number;
  linkedCodDue: number;
  senderNumber: string;
  transactionId: string;
  canVerify: boolean;
  canCancel: boolean;
  canRefund: boolean;
  isDelivered: boolean;
  isOrderCancelledOrReturned: boolean;
  isSyntheticLegacy: boolean;
}

export interface AdvanceStaffActor {
  id?: string;
  name?: string;
  role?: string;
}

export function resolveStaffActor(
  staff?: StaffUser | AdvanceStaffActor | null,
  fallbackRole: string = 'admin'
): { id: string; name: string; role: string } {
  return {
    id: String(staff?.id || 'staff-admin').trim() || 'staff-admin',
    name: String(staff?.name || 'Admin Staff').trim() || 'Admin Staff',
    role: String(staff?.role || fallbackRole || 'admin').trim() || 'admin',
  };
}

export function normalizeAdvanceGateway(raw?: string | null): AdvanceGateway {
  const cleaned = String(raw || '').trim().toLowerCase();
  if (cleaned.includes('bkash') || cleaned.includes('বিকাশ')) return 'bKash';
  if (cleaned.includes('nagad') || cleaned.includes('নগদ')) return 'Nagad';
  if (cleaned.includes('rocket') || cleaned.includes('রকেট')) return 'Rocket';
  if (cleaned === 'cash' || cleaned.includes('ক্যাশ')) return 'Cash';
  if (
    cleaned.includes('bank') ||
    cleaned.includes('transfer') ||
    cleaned.includes('card') ||
    cleaned.includes('ssl') ||
    cleaned.includes('ব্যাংক')
  ) {
    return 'Bank Transfer';
  }
  return 'Bank Transfer';
}

export function getAdvanceGatewayLabel(gw: AdvanceGateway | string, isBn: boolean = true): string {
  const canonical = normalizeAdvanceGateway(gw);
  if (!isBn) return canonical;
  switch (canonical) {
    case 'bKash':
      return 'বিকাশ';
    case 'Nagad':
      return 'নগদ';
    case 'Rocket':
      return 'রকেট';
    case 'Bank Transfer':
      return 'ব্যাংক ট্রান্সফার';
    case 'Cash':
      return 'ক্যাশ';
    default:
      return canonical;
  }
}

export function isWalletAdvanceGateway(gw: AdvanceGateway | string): boolean {
  const canonical = normalizeAdvanceGateway(gw);
  return canonical === 'bKash' || canonical === 'Nagad' || canonical === 'Rocket';
}

export function isCashAdvanceGateway(gw: AdvanceGateway | string): boolean {
  return normalizeAdvanceGateway(gw) === 'Cash';
}

export function getAdvanceSourceLabel(src: AdvanceSource, isBn: boolean = true): string {
  if (!isBn) {
    if (src === 'landing_page') return 'Landing Page';
    if (src === 'manual') return 'Manual';
    return 'Checkout';
  }
  if (src === 'landing_page') return 'ল্যান্ডিং পেজ';
  if (src === 'manual') return 'ম্যানুয়াল';
  return 'চেকআউট';
}

export function resolveOrderAdvanceSource(order: Order): AdvanceSource {
  if (
    order.advanceSource === 'checkout' ||
    order.advanceSource === 'landing_page' ||
    order.advanceSource === 'manual'
  ) {
    return order.advanceSource;
  }
  const ordSrc = String(order.orderSource || '').toLowerCase().trim();
  const src = String((order as any).source || '').toLowerCase().trim();
  const srcCh = String((order as any).sourceChannel || '').toLowerCase().trim();

  if (
    ordSrc === 'landing_page' ||
    ordSrc === 'landing' ||
    src.includes('landing') ||
    srcCh.includes('landing') ||
    Boolean(order.landingPageId || order.landingPageName || order.landingPageSlug) ||
    Boolean((order as any).isLandingPageOrder)
  ) {
    return 'landing_page';
  }

  if (
    ordSrc === 'manual' &&
    !order.isAiBotOrder &&
    (src.includes('admin') || Boolean(order.createdByStaffId || order.createdByStaffName))
  ) {
    return 'manual';
  }

  return 'checkout';
}

export function isOrderTerminalCancelledOrReturned(order: Order): boolean {
  const canonical = normalizeCanonicalStage(order.orderStatus || (order as any).status);
  const low = String(order.orderStatus || (order as any).status || '').trim().toLowerCase();
  return (
    canonical === 'Cancelled' ||
    canonical === 'Returned' ||
    low === 'rejected' ||
    low === 'fake order' ||
    low === 'spam' ||
    low.includes('cancel') ||
    low.includes('return')
  );
}

export function isOrderDeliveredStage(order: Order): boolean {
  return normalizeCanonicalStage(order.orderStatus || (order as any).status) === 'Delivered';
}

/**
 * Legacy heuristic for orders created prior to structured `advanceEntries`.
 */
export function isLegacyDeliveryAdvanceOrder(o: Order): boolean {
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

export function isLegacyFullAdvanceOrder(o: Order): boolean {
  if (o.paymentOptionType === 'full') return true;
  if (
    o.paymentOptionType === 'cod' ||
    o.paymentOptionType === 'delivery_only' ||
    o.paymentMethod === 'Cash on Delivery' ||
    o.paymentMethod === 'Delivery Charge Only'
  ) {
    return false;
  }
  if (o.paidAmount !== undefined && o.paidAmount >= o.totalAmount && o.totalAmount > 0) {
    return true;
  }
  if (o.transactionId || (o.paidAmount && o.paidAmount > (o.deliveryCharge || 0))) {
    return true;
  }
  return false;
}

export function isLegacyAdvanceOrder(o: Order): boolean {
  return isLegacyDeliveryAdvanceOrder(o) || isLegacyFullAdvanceOrder(o);
}

/**
 * Extracts all structured `AdvancePaymentEntry` items for an order,
 * preserving backward compatibility with legacy orders that have no `advanceEntries`.
 */
export function extractOrderAdvanceEntries(
  order: Order
): { entries: AdvancePaymentEntry[]; isSyntheticLegacy: boolean } {
  if (Array.isArray(order.advanceEntries) && order.advanceEntries.length > 0) {
    const cleaned = order.advanceEntries.filter((e): e is AdvancePaymentEntry =>
      Boolean(e && e.id && Number(e.amount) > 0)
    );
    if (cleaned.length > 0) {
      return { entries: cleaned, isSyntheticLegacy: false };
    }
  }

  if (!isLegacyAdvanceOrder(order)) {
    return { entries: [], isSyntheticLegacy: false };
  }

  const isDeliv = isLegacyDeliveryAdvanceOrder(order);
  const advanceType: 'delivery_only' | 'full' = isDeliv ? 'delivery_only' : 'full';
  const rawPaid = Number(order.paidAmount || 0);
  const amount =
    rawPaid > 0
      ? rawPaid
      : isDeliv
      ? Math.max(0, Number(order.deliveryCharge || 0))
      : Math.max(0, Number(order.totalAmount || 0));

  if (amount <= 0) {
    return { entries: [], isSyntheticLegacy: false };
  }

  const source = resolveOrderAdvanceSource(order);
  const pStatus = String(order.paymentStatus || '').trim().toLowerCase();
  const isPaidOrVerified =
    pStatus === 'verified' || pStatus === 'paid' || order.advancePaidVerified === true;
  const isRefunded = pStatus === 'refunded';
  const isFailed = pStatus === 'failed' || pStatus === 'rejected';
  const orderDead = isOrderTerminalCancelledOrReturned(order);

  let status: AdvanceEntryStatus = 'pending_verification';
  if (isRefunded) {
    status = 'refunded';
  } else if (isFailed) {
    status = 'cancelled';
  } else if (isPaidOrVerified) {
    status = 'verified';
  } else if (orderDead) {
    status = 'cancelled';
  }

  const gateway = normalizeAdvanceGateway(
    order.paymentMethod && order.paymentMethod !== 'Delivery Charge Only'
      ? order.paymentMethod
      : 'bKash'
  );

  const synthetic: AdvancePaymentEntry = {
    id: `legacy-adv-${order.id}`,
    orderId: order.id,
    advanceType,
    amount,
    gateway,
    senderNumber: order.senderMobileNumber?.trim() || undefined,
    transactionId: order.transactionId?.trim() || undefined,
    source,
    status,
    recordedById: order.createdByStaffId,
    recordedByName:
      source === 'manual'
        ? order.createdByStaffName || 'স্টাফ'
        : source === 'landing_page'
        ? 'কাস্টমার (ল্যান্ডিং পেজ)'
        : 'কাস্টমার (চেকআউট)',
    recordedByRole: order.createdByStaffRole,
    recordedAt: order.createdAt || order.updatedAt || new Date().toISOString(),
    verifiedById: isPaidOrVerified ? order.handledByStaffId || order.confirmedByStaffId : undefined,
    verifiedByName: isPaidOrVerified
      ? order.handledByStaffName || order.confirmedByStaffName || 'স্টাফ'
      : undefined,
    verifiedByRole: isPaidOrVerified
      ? order.handledByStaffRole || order.confirmedByStaffRole
      : undefined,
    verifiedAt: isPaidOrVerified ? order.paymentVerifiedAt || order.updatedAt : undefined,
  };

  return { entries: [synthetic], isSyntheticLegacy: true };
}

export function resolveAdvanceDisplayStatus(
  entry: AdvancePaymentEntry,
  order: Order
): AdvanceDisplayStatus {
  if (entry.status === 'cancelled') return 'cancelled';
  if (entry.status === 'refunded') return 'refunded';
  if (entry.status === 'verified') {
    if (isOrderDeliveredStage(order)) {
      return 'adjusted';
    }
    return 'verified';
  }
  return 'pending_verification';
}

export function getAdvanceStatusLabel(
  status: AdvanceDisplayStatus,
  isBn: boolean = true
): string {
  switch (status) {
    case 'pending_verification':
      return isBn ? 'যাচাই বাকি' : 'Pending Verification';
    case 'verified':
      return isBn ? 'যাচাইকৃত' : 'Verified';
    case 'adjusted':
      return isBn ? 'সমন্বিত' : 'Adjusted';
    case 'cancelled':
      return isBn ? 'বাতিল' : 'Cancelled';
    case 'refunded':
      return isBn ? 'ফেরত' : 'Refunded';
  }
}

/**
 * Computes the active verified advance amount currently credited on an order
 * (sum of entries in `verified` / `adjusted` state).
 */
export function getActiveVerifiedAdvanceTotalForOrder(order: Order): number {
  const { entries } = extractOrderAdvanceEntries(order);
  return entries
    .filter((e) => e.status === 'verified')
    .reduce((sum, e) => sum + Math.max(0, Number(e.amount || 0)), 0);
}

/**
 * Builds the flat normalized advance ledger across all non-test orders.
 */
export function buildNormalizedAdvanceRecords(orders: Order[]): NormalizedAdvanceRecord[] {
  const safeOrders = (Array.isArray(orders) ? orders : []).filter(
    (o) => Boolean(o && o.id && !isTestOrderRecord(o))
  );

  const records: NormalizedAdvanceRecord[] = [];

  for (const order of safeOrders) {
    const { entries, isSyntheticLegacy } = extractOrderAdvanceEntries(order);
    if (entries.length === 0) continue;

    const isDelivered = isOrderDeliveredStage(order);
    const isOrderCancelledOrReturned = isOrderTerminalCancelledOrReturned(order);
    const orderTotal = Math.max(0, Math.round(Number(order.totalAmount || 0)));
    const activeVerifiedOnOrder = entries
      .filter((e) => e.status === 'verified')
      .reduce((sum, e) => sum + Math.max(0, Number(e.amount || 0)), 0);

    for (const entry of entries) {
      const displayStatus = resolveAdvanceDisplayStatus(entry, order);
      const gateway = normalizeAdvanceGateway(entry.gateway);
      const source: AdvanceSource = entry.source || resolveOrderAdvanceSource(order);
      const amount = Math.max(0, Math.round(Number(entry.amount || 0)));

      let linkedCodDue = 0;
      if (displayStatus === 'cancelled' || displayStatus === 'refunded' || displayStatus === 'pending_verification') {
        linkedCodDue = Math.max(0, orderTotal - activeVerifiedOnOrder);
      } else if (entry.advanceType === 'full') {
        linkedCodDue = Math.max(0, orderTotal - Math.max(amount, activeVerifiedOnOrder));
      } else {
        linkedCodDue = Math.max(0, orderTotal - activeVerifiedOnOrder);
      }

      const canVerify =
        displayStatus === 'pending_verification' && !isOrderCancelledOrReturned;
      const canCancel =
        (displayStatus === 'verified' || displayStatus === 'pending_verification') &&
        !isDelivered;
      const canRefund =
        displayStatus === 'verified' && isOrderCancelledOrReturned && !isDelivered;

      records.push({
        key: `${order.id}::${entry.id}`,
        entry: {
          ...entry,
          gateway,
          source,
        },
        order,
        displayStatus,
        gateway,
        gatewayLabelBn: getAdvanceGatewayLabel(gateway, true),
        source,
        sourceLabelBn: getAdvanceSourceLabel(source, true),
        advanceType: entry.advanceType || 'delivery_only',
        amount,
        orderTotal,
        linkedCodDue,
        senderNumber: String(entry.senderNumber || '').trim(),
        transactionId: isCashAdvanceGateway(gateway)
          ? ''
          : String(entry.transactionId || '').trim(),
        canVerify,
        canCancel,
        canRefund,
        isDelivered,
        isOrderCancelledOrReturned,
        isSyntheticLegacy,
      });
    }
  }

  records.sort(
    (a, b) =>
      (new Date(b.entry.recordedAt || b.order.createdAt || 0).getTime() || 0) -
      (new Date(a.entry.recordedAt || a.order.createdAt || 0).getTime() || 0)
  );

  return records;
}

/* ============================================================================
 * DUPLICATE TrxID GUARD (Non-test, Non-cancelled Advances)
 * ========================================================================== */

export interface DuplicateTrxCollision {
  orderId: string;
  entryId: string;
  customerName: string;
  status: AdvanceDisplayStatus | 'payment_record';
}

export function normalizeTrxId(raw?: string | null): string {
  return String(raw || '').trim().toUpperCase();
}

/**
 * Checks whether `trxId` already exists on ANY other non-test, non-cancelled advance
 * (either in `advanceEntries` or in legacy `order.transactionId` / `paymentRecords`).
 */
export function findDuplicateAdvanceTrxId(
  trxId: string | undefined | null,
  allOrders: Order[],
  options?: { excludeOrderId?: string; excludeEntryId?: string }
): DuplicateTrxCollision | null {
  const norm = normalizeTrxId(trxId);
  if (!norm) return null;

  const excludeOrderId = options?.excludeOrderId;
  const excludeEntryId = options?.excludeEntryId;

  for (const ord of allOrders) {
    if (!ord || !ord.id || isTestOrderRecord(ord)) continue;

    const { entries } = extractOrderAdvanceEntries(ord);
    for (const ent of entries) {
      if (ent.status === 'cancelled') continue;
      if (ord.id === excludeOrderId && ent.id === excludeEntryId) continue;
      const entTrx = normalizeTrxId(ent.transactionId);
      if (entTrx && entTrx === norm) {
        return {
          orderId: ord.id,
          entryId: ent.id,
          customerName: ord.customerName || ord.deliveryName || '—',
          status: resolveAdvanceDisplayStatus(ent, ord),
        };
      }
    }

    // Fallback check against paymentRecords for other orders
    if (ord.id !== excludeOrderId && Array.isArray(ord.paymentRecords)) {
      const hit = ord.paymentRecords.find(
        (r) =>
          r.type === 'payment' &&
          normalizeTrxId(r.transactionId) === norm
      );
      if (hit) {
        return {
          orderId: ord.id,
          entryId: hit.id,
          customerName: ord.customerName || ord.deliveryName || '—',
          status: 'payment_record',
        };
      }
    }
  }

  return null;
}

/* ============================================================================
 * PURE ACTION ENGINE: MANUAL ADD, VERIFY, CANCEL (REVERSAL), REFUND
 * ========================================================================== */

export type AdvanceMutationResult =
  | {
      ok: true;
      orderId: string;
      entry: AdvancePaymentEntry;
      orderUpdates: Partial<Order>;
      auditAction: string;
      auditDetails: string;
      triggerWhatsApp?: boolean;
    }
  | {
      ok: false;
      errorBn: string;
      errorEn: string;
      duplicateOrderId?: string;
    };

export interface CreateManualAdvancePayload {
  advanceType: 'delivery_only' | 'full';
  amount: number;
  gateway: AdvanceGateway;
  senderNumber?: string;
  transactionId?: string;
  note?: string;
}

export function getSuggestedManualAdvanceAmount(
  order: Order,
  advanceType: 'delivery_only' | 'full'
): number {
  const total = Math.max(0, Math.round(Number(order.totalAmount || 0)));
  const activeVerified = getActiveVerifiedAdvanceTotalForOrder(order);
  const remaining = Math.max(0, total - activeVerified);
  if (advanceType === 'delivery_only') {
    const deliv = Math.max(0, Math.round(Number(order.deliveryCharge || 0)));
    if (deliv > 0 && deliv <= remaining) return deliv;
    return remaining;
  }
  return remaining;
}

/**
 * PART 2: Creates a manual advance entry in `যাচাই বাকি` state, stamped with
 * source = `manual` + staff + timestamp. Changes NO order balance until verified!
 */
export function createManualAdvanceEntry(params: {
  order: Order;
  allOrders: Order[];
  payload: CreateManualAdvancePayload;
  staff?: StaffUser | AdvanceStaffActor | null;
  nowIso?: string;
}): AdvanceMutationResult {
  const { order, allOrders, payload, staff } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const actor = resolveStaffActor(staff);

  if (!order || !order.id) {
    return {
      ok: false,
      errorBn: 'অর্ডার নির্বাচন করা হয়নি।',
      errorEn: 'No order selected.',
    };
  }
  if (isTestOrderRecord(order)) {
    return {
      ok: false,
      errorBn: 'টেস্ট অর্ডারে অগ্রিম যোগ করা যাবে না।',
      errorEn: 'Cannot add advance to a test order.',
    };
  }
  if (isOrderTerminalCancelledOrReturned(order)) {
    return {
      ok: false,
      errorBn: 'বাতিল বা ফেরত অর্ডারে অগ্রিম যোগ করা যাবে না।',
      errorEn: 'Cannot add advance to a cancelled or returned order.',
    };
  }

  const orderTotal = Math.max(0, Math.round(Number(order.totalAmount || 0)));
  const amount = Math.round(Number(payload.amount || 0));
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      ok: false,
      errorBn: 'সঠিক টাকার পরিমাণ লিখুন।',
      errorEn: 'Enter a valid advance amount.',
    };
  }
  if (amount > orderTotal) {
    return {
      ok: false,
      errorBn: `অগ্রিমের পরিমাণ অর্ডারের মোট বিল (${formatTakaBn(orderTotal)}) এর বেশি হতে পারবে না।`,
      errorEn: `Advance amount cannot exceed order total (৳${orderTotal}).`,
    };
  }

  const existingActiveVerified = getActiveVerifiedAdvanceTotalForOrder(order);
  if (existingActiveVerified + amount > orderTotal) {
    const remaining = Math.max(0, orderTotal - existingActiveVerified);
    return {
      ok: false,
      errorBn: `এই অর্ডারে অবশিষ্ট পাওনা মাত্র ${formatTakaBn(remaining)} — এর বেশি অগ্রিম যোগ করা যাবে না।`,
      errorEn: `Remaining balance on this order is only ৳${remaining}.`,
    };
  }

  const gateway = normalizeAdvanceGateway(payload.gateway);
  const senderNumber = String(payload.senderNumber || '').trim();
  const transactionId = isCashAdvanceGateway(gateway)
    ? ''
    : String(payload.transactionId || '').trim();

  if (isWalletAdvanceGateway(gateway)) {
    if (!senderNumber) {
      return {
        ok: false,
        errorBn: `${getAdvanceGatewayLabel(gateway, true)} পেমেন্টের জন্য প্রেরকের নম্বর আবশ্যক।`,
        errorEn: `Sender number is required for ${gateway}.`,
      };
    }
    if (!transactionId) {
      return {
        ok: false,
        errorBn: `${getAdvanceGatewayLabel(gateway, true)} পেমেন্টের জন্য TrxID আবশ্যক।`,
        errorEn: `TrxID is required for ${gateway}.`,
      };
    }
  }

  if (transactionId) {
    const dup = findDuplicateAdvanceTrxId(transactionId, allOrders);
    if (dup) {
      return {
        ok: false,
        errorBn: `এই TrxID ইতিমধ্যে অর্ডার #${dup.orderId}-এ ব্যবহৃত হয়েছে। একই TrxID পুনরায় ব্যবহার করা যাবে না।`,
        errorEn: `This TrxID is already used on Order #${dup.orderId}.`,
        duplicateOrderId: dup.orderId,
      };
    }
  }

  const { entries: existingEntries } = extractOrderAdvanceEntries(order);
  const newEntry: AdvancePaymentEntry = {
    id: `adv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    orderId: order.id,
    advanceType: payload.advanceType,
    amount,
    gateway,
    ...(senderNumber ? { senderNumber } : {}),
    ...(transactionId ? { transactionId } : {}),
    source: 'manual',
    ...(payload.note?.trim() ? { note: payload.note.trim() } : {}),
    status: 'pending_verification',
    recordedById: actor.id,
    recordedByName: actor.name,
    recordedByRole: actor.role,
    recordedAt: nowIso,
  };

  const historyEvent: AdvanceHistoryEvent = {
    id: `advhist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    entryId: newEntry.id,
    action: 'recorded',
    amount,
    gateway,
    ...(senderNumber ? { senderNumber } : {}),
    ...(transactionId ? { transactionId } : {}),
    source: 'manual',
    ...(payload.note?.trim() ? { note: payload.note.trim() } : {}),
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    timestamp: nowIso,
  };

  const nextEntries = [...existingEntries, newEntry];
  const nextHistory = [...(Array.isArray(order.advanceHistory) ? order.advanceHistory : []), historyEvent];

  // CRITICAL RULE: Changes NO order balance (`paidAmount` / `dueAmount` / `paymentStatus`) until verified!
  const orderUpdates: Partial<Order> = {
    advanceEntries: nextEntries,
    advanceHistory: nextHistory,
    updatedAt: nowIso,
  };

  const gwBn = getAdvanceGatewayLabel(gateway, true);
  const typeBn = payload.advanceType === 'full' ? 'সম্পূর্ণ অগ্রিম' : 'ডেলিভারি অগ্রিম';
  const auditDetails = `স্টাফ ${actor.name} (${actor.role}) অর্ডার #${order.id}-এ ম্যানুয়াল ${typeBn} ${formatTakaBn(amount)} (${gwBn}${senderNumber ? `, নম্বর: ${senderNumber}` : ''}${transactionId ? `, TrxID: ${transactionId}` : ''}) যোগ করেছেন (যাচাই বাকি)।`;

  return {
    ok: true,
    orderId: order.id,
    entry: newEntry,
    orderUpdates,
    auditAction: 'Manual Advance Recorded',
    auditDetails,
  };
}

/**
 * PART 3: Verifies a `যাচাই বাকি` advance entry.
 * Enforces `payments.verify`, duplicate TrxID guard, and amount <= order.totalAmount.
 * Updates order paidAmount, drops dueAmount, updates paymentStatus, records history & triggers WA.
 */
export function verifyAdvanceEntry(params: {
  order: Order;
  entryId: string;
  allOrders: Order[];
  staff?: StaffUser | AdvanceStaffActor | null;
  canVerify: boolean;
  nowIso?: string;
}): AdvanceMutationResult {
  const { order, entryId, allOrders, staff, canVerify } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const actor = resolveStaffActor(staff);

  if (!canVerify) {
    return {
      ok: false,
      errorBn: 'আপনার অগ্রিম পেমেন্ট যাচাই করার অনুমতি নেই।',
      errorEn: 'You do not have permission to verify advance payments.',
    };
  }

  const { entries } = extractOrderAdvanceEntries(order);
  const targetIdx = entries.findIndex((e) => e.id === entryId);
  if (targetIdx === -1) {
    return {
      ok: false,
      errorBn: 'অগ্রিম রেকর্ডটি খুঁজে পাওয়া যায়নি।',
      errorEn: 'Advance entry not found.',
    };
  }

  const target = entries[targetIdx];
  if (target.status === 'verified') {
    return {
      ok: false,
      errorBn: 'এই অগ্রিমটি ইতিমধ্যেই যাচাইকৃত।',
      errorEn: 'This advance is already verified.',
    };
  }
  if (target.status === 'cancelled' || target.status === 'refunded') {
    return {
      ok: false,
      errorBn: 'বাতিল বা ফেরত দেওয়া অগ্রিম যাচাই করা যাবে না।',
      errorEn: 'Cancelled or refunded advance cannot be verified.',
    };
  }
  if (isOrderTerminalCancelledOrReturned(order)) {
    return {
      ok: false,
      errorBn: 'বাতিল বা ফেরত অর্ডারের অগ্রিম যাচাই করা যাবে না।',
      errorEn: 'Cannot verify advance on a cancelled or returned order.',
    };
  }

  const orderTotal = Math.max(0, Math.round(Number(order.totalAmount || 0)));
  const amount = Math.round(Number(target.amount || 0));
  if (!Number.isFinite(amount) || amount <= 0 || amount > orderTotal) {
    return {
      ok: false,
      errorBn: `অগ্রিমের পরিমাণ (${formatTakaBn(amount)}) অর্ডারের মোট বিল (${formatTakaBn(orderTotal)}) এর বেশি বা অবৈধ হওয়ায় যাচাই করা যাবে না।`,
      errorEn: `Advance amount (৳${amount}) exceeds order total (৳${orderTotal}).`,
    };
  }

  const otherVerifiedTotal = entries
    .filter((e) => e.id !== target.id && e.status === 'verified')
    .reduce((sum, e) => sum + Math.max(0, Number(e.amount || 0)), 0);

  if (otherVerifiedTotal + amount > orderTotal) {
    return {
      ok: false,
      errorBn: `মোট যাচাইকৃত অগ্রিম অর্ডারের মোট বিল (${formatTakaBn(orderTotal)}) ছাড়িয়ে যাবে।`,
      errorEn: `Total verified advance would exceed order total (৳${orderTotal}).`,
    };
  }

  // Duplicate TrxID Guard — never verify the same TrxID twice across non-test advances
  if (!isCashAdvanceGateway(target.gateway) && target.transactionId?.trim()) {
    const dup = findDuplicateAdvanceTrxId(target.transactionId, allOrders, {
      excludeOrderId: order.id,
      excludeEntryId: target.id,
    });
    if (dup) {
      return {
        ok: false,
        errorBn: `সতর্কতা: এই TrxID (${target.transactionId}) ইতিমধ্যে অর্ডার #${dup.orderId}-এ ব্যবহৃত হয়েছে। একই TrxID দুইবার যাচাই করা যাবে না।`,
        errorEn: `Duplicate TrxID: already used on Order #${dup.orderId}.`,
        duplicateOrderId: dup.orderId,
      };
    }
  }

  const verifiedEntry: AdvancePaymentEntry = {
    ...target,
    status: 'verified',
    verifiedById: actor.id,
    verifiedByName: actor.name,
    verifiedByRole: actor.role,
    verifiedAt: nowIso,
  };

  const nextEntries = entries.map((e, i) => (i === targetIdx ? verifiedEntry : e));
  const totalVerifiedPaid = nextEntries
    .filter((e) => e.status === 'verified')
    .reduce((sum, e) => sum + Math.max(0, Number(e.amount || 0)), 0);
  const clampedPaid = Math.min(orderTotal, totalVerifiedPaid);
  const nextDue = Math.max(0, orderTotal - clampedPaid);
  const nextOptionType: Order['paymentOptionType'] =
    clampedPaid >= orderTotal && orderTotal > 0 ? 'full' : 'delivery_only';

  const gw = normalizeAdvanceGateway(target.gateway);
  const nextPaymentRecords = syncOrderPaymentRecordsWithAdvances(order, nextEntries, {
    verifiedEntry,
    actor,
    nowIso,
  });

  const historyEvent: AdvanceHistoryEvent = {
    id: `advhist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    entryId: verifiedEntry.id,
    action: 'verified',
    amount,
    gateway: gw,
    ...(target.senderNumber ? { senderNumber: target.senderNumber } : {}),
    ...(target.transactionId ? { transactionId: target.transactionId } : {}),
    source: target.source,
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    timestamp: nowIso,
  };

  const timelineEvent: OrderTimelineEvent = {
    id: `tl-adv-${Date.now()}`,
    status: 'Payment Verification',
    eventType: 'payment',
    amount,
    timestamp: nowIso,
    updatedBy: actor.name,
    staffId: actor.id,
    staffRole: actor.role,
    note: `${getAdvanceGatewayLabel(gw, true)} অগ্রিম ${formatTakaBn(amount)} যাচাইকৃত (${actor.name})${
      target.transactionId ? ` · TrxID: ${target.transactionId}` : ''
    } · বাকি COD: ${formatTakaBn(nextDue)}`,
  };

  const orderUpdates: Partial<Order> = {
    advanceEntries: nextEntries,
    advanceHistory: [
      ...(Array.isArray(order.advanceHistory) ? order.advanceHistory : []),
      historyEvent,
    ],
    advanceSource: order.advanceSource || verifiedEntry.source,
    paymentStatus: 'Verified',
    advancePaidVerified: true,
    paymentVerifiedAt: nowIso,
    paidAmount: clampedPaid,
    dueAmount: nextDue,
    paymentOptionType: nextOptionType,
    paymentMethod:
      !order.paymentMethod ||
      order.paymentMethod === 'Cash on Delivery' ||
      order.paymentMethod === 'Delivery Charge Only'
        ? gw
        : order.paymentMethod,
    senderMobileNumber: target.senderNumber || order.senderMobileNumber,
    transactionId: target.transactionId || order.transactionId,
    paymentRecords: nextPaymentRecords,
    orderStatus:
      order.orderStatus === 'Payment Verification' ? 'Confirmed' : order.orderStatus,
    handledByStaffId: actor.id,
    handledByStaffName: actor.name,
    handledByStaffRole: actor.role,
    timeline: [...(Array.isArray(order.timeline) ? order.timeline : []), timelineEvent],
    updatedAt: nowIso,
  };

  const auditDetails = `স্টাফ ${actor.name} (${actor.role}) অর্ডার #${order.id}-এর ${
    target.advanceType === 'full' ? 'সম্পূর্ণ অগ্রিম' : 'ডেলিভারি অগ্রিম'
  } ${formatTakaBn(amount)} (${getAdvanceGatewayLabel(gw, true)}${
    target.transactionId ? `, TrxID: ${target.transactionId}` : ''
  }) যাচাই করেছেন। অবশিষ্ট COD বাকি: ${formatTakaBn(nextDue)}।`;

  return {
    ok: true,
    orderId: order.id,
    entry: verifiedEntry,
    orderUpdates,
    auditAction: 'Payment Verified',
    auditDetails,
    triggerWhatsApp: true,
  };
}

/**
 * PART 3: Cancels/reverses an advance entry (`বাতিল করুন`) with a mandatory reason.
 * Restores order COD dueAmount, keeps BOTH original + cancellation records in history.
 */
export function cancelAdvanceEntry(params: {
  order: Order;
  entryId: string;
  reason: string;
  staff?: StaffUser | AdvanceStaffActor | null;
  canVerify: boolean;
  nowIso?: string;
}): AdvanceMutationResult {
  const { order, entryId, reason, staff, canVerify } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const actor = resolveStaffActor(staff);

  if (!canVerify) {
    return {
      ok: false,
      errorBn: 'আপনার অগ্রিম পেমেন্ট বাতিল করার অনুমতি নেই।',
      errorEn: 'You do not have permission to cancel advance payments.',
    };
  }

  const trimmedReason = String(reason || '').trim();
  if (!trimmedReason) {
    return {
      ok: false,
      errorBn: 'বাতিলের কারণ লেখা আবশ্যক।',
      errorEn: 'Cancellation reason is required.',
    };
  }

  if (isOrderDeliveredStage(order)) {
    return {
      ok: false,
      errorBn: 'ডেলিভার্ড অর্ডারের সমন্বিত অগ্রিম এখান থেকে বাতিল করা যাবে না।',
      errorEn: 'Adjusted advances on delivered orders cannot be cancelled here.',
    };
  }

  const { entries } = extractOrderAdvanceEntries(order);
  const targetIdx = entries.findIndex((e) => e.id === entryId);
  if (targetIdx === -1) {
    return {
      ok: false,
      errorBn: 'অগ্রিম রেকর্ডটি খুঁজে পাওয়া যায়নি।',
      errorEn: 'Advance entry not found.',
    };
  }

  const target = entries[targetIdx];
  if (target.status === 'cancelled' || target.status === 'refunded') {
    return {
      ok: false,
      errorBn: 'এই অগ্রিমটি ইতিমধ্যেই বাতিল বা ফেরত দেওয়া হয়েছে।',
      errorEn: 'This advance is already cancelled or refunded.',
    };
  }

  const wasVerified = target.status === 'verified';
  const cancelledEntry: AdvancePaymentEntry = {
    ...target,
    status: 'cancelled',
    cancelledById: actor.id,
    cancelledByName: actor.name,
    cancelledByRole: actor.role,
    cancelledAt: nowIso,
    cancelReason: trimmedReason,
  };

  // Preserve original entry (now marked cancelled) inside advanceEntries AND append reversal event in advanceHistory
  const nextEntries = entries.map((e, i) => (i === targetIdx ? cancelledEntry : e));

  const orderTotal = Math.max(0, Math.round(Number(order.totalAmount || 0)));
  const remainingVerifiedPaid = nextEntries
    .filter((e) => e.status === 'verified')
    .reduce((sum, e) => sum + Math.max(0, Number(e.amount || 0)), 0);
  const clampedPaid = Math.min(orderTotal, remainingVerifiedPaid);
  const restoredDue = Math.max(0, orderTotal - clampedPaid);

  const hasRemainingPending = nextEntries.some((e) => e.status === 'pending_verification');
  const nextOptionType: Order['paymentOptionType'] =
    clampedPaid >= orderTotal && orderTotal > 0
      ? 'full'
      : clampedPaid > 0
      ? 'delivery_only'
      : hasRemainingPending && order.paymentOptionType === 'delivery_only'
      ? 'delivery_only'
      : 'cod';

  const nextPaymentStatus: Order['paymentStatus'] =
    clampedPaid > 0
      ? 'Verified'
      : hasRemainingPending
      ? 'Pending Verification'
      : 'Pending';

  const existingRecords = Array.isArray(order.paymentRecords) ? order.paymentRecords : [];
  const nextPaymentRecords = existingRecords.filter(
    (r) => r.id !== target.id && r.id !== `legacy-pay-${order.id}`
  );

  // If no explicit recorded event existed for a legacy entry, preserve both original & cancelled event in history
  const prevHistory = Array.isArray(order.advanceHistory) ? [...order.advanceHistory] : [];
  if (!prevHistory.some((h) => h.entryId === target.id && h.action === 'recorded')) {
    prevHistory.push({
      id: `advhist-orig-${target.id}`,
      entryId: target.id,
      action: wasVerified ? 'verified' : 'recorded',
      amount: target.amount,
      gateway: target.gateway,
      ...(target.senderNumber ? { senderNumber: target.senderNumber } : {}),
      ...(target.transactionId ? { transactionId: target.transactionId } : {}),
      source: target.source,
      actorId: target.verifiedById || target.recordedById,
      actorName: target.verifiedByName || target.recordedByName,
      actorRole: target.verifiedByRole || target.recordedByRole,
      timestamp: target.verifiedAt || target.recordedAt,
    });
  }
  prevHistory.push({
    id: `advhist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    entryId: cancelledEntry.id,
    action: 'cancelled',
    amount: target.amount,
    gateway: target.gateway,
    ...(target.senderNumber ? { senderNumber: target.senderNumber } : {}),
    ...(target.transactionId ? { transactionId: target.transactionId } : {}),
    source: target.source,
    reason: trimmedReason,
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    timestamp: nowIso,
  });

  const timelineEvent: OrderTimelineEvent = {
    id: `tl-adv-cancel-${Date.now()}`,
    status: order.orderStatus || 'Pending',
    eventType: 'adjustment',
    amount: target.amount,
    timestamp: nowIso,
    updatedBy: actor.name,
    staffId: actor.id,
    staffRole: actor.role,
    note: `অগ্রিম ${formatTakaBn(target.amount)} বাতিল (${actor.name}) — কারণ: ${trimmedReason} · COD বাকি পুনরুদ্ধার: ${formatTakaBn(restoredDue)}`,
  };

  const orderUpdates: Partial<Order> = {
    advanceEntries: nextEntries,
    advanceHistory: prevHistory,
    paidAmount: clampedPaid,
    dueAmount: restoredDue,
    paymentStatus: nextPaymentStatus,
    advancePaidVerified: clampedPaid > 0,
    paymentOptionType: nextOptionType,
    paymentRecords: nextPaymentRecords,
    ...(clampedPaid === 0
      ? {
          paymentVerifiedAt: undefined,
          paymentMethod: nextOptionType === 'cod' ? 'Cash on Delivery' : order.paymentMethod,
          transactionId: undefined,
          senderMobileNumber: undefined,
        }
      : {}),
    timeline: [...(Array.isArray(order.timeline) ? order.timeline : []), timelineEvent],
    updatedAt: nowIso,
  };

  const auditDetails = `স্টাফ ${actor.name} (${actor.role}) অর্ডার #${order.id}-এর অগ্রিম ${formatTakaBn(target.amount)} বাতিল করেছেন (কারণ: ${trimmedReason})। COD বাকি পুনরুদ্ধার: ${formatTakaBn(restoredDue)}।`;

  return {
    ok: true,
    orderId: order.id,
    entry: cancelledEntry,
    orderUpdates,
    auditAction: 'Advance Payment Cancelled',
    auditDetails,
  };
}

export interface RefundAdvancePayload {
  refundGateway: AdvanceGateway;
  refundNumber?: string;
  refundTrxId?: string;
  note?: string;
}

/**
 * PART 4: Refunds a `যাচাইকৃত` advance when the order is `Cancelled` or `Returned` BEFORE delivery.
 * Delivered (`সমন্বিত`) orders can NEVER be refunded here.
 */
export function refundAdvanceEntry(params: {
  order: Order;
  entryId: string;
  payload: RefundAdvancePayload;
  staff?: StaffUser | AdvanceStaffActor | null;
  canVerify: boolean;
  nowIso?: string;
}): AdvanceMutationResult {
  const { order, entryId, payload, staff, canVerify } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const actor = resolveStaffActor(staff);

  if (!canVerify) {
    return {
      ok: false,
      errorBn: 'আপনার অগ্রিম ফেরত দেওয়ার অনুমতি নেই।',
      errorEn: 'You do not have permission to refund advance payments.',
    };
  }

  if (isOrderDeliveredStage(order)) {
    return {
      ok: false,
      errorBn: 'ডেলিভার্ড অর্ডারের অগ্রিম সমন্বিত হয়ে গেছে — এখান থেকে ফেরত দেওয়া যাবে না।',
      errorEn: 'Delivered orders are already adjusted and cannot be refunded here.',
    };
  }

  if (!isOrderTerminalCancelledOrReturned(order)) {
    return {
      ok: false,
      errorBn: 'শুধু বাতিল বা ফেরত হওয়া অর্ডারের যাচাইকৃত অগ্রিম ফেরত দেওয়া যাবে।',
      errorEn: 'Only verified advances on Cancelled or Returned orders can be refunded.',
    };
  }

  const { entries } = extractOrderAdvanceEntries(order);
  const targetIdx = entries.findIndex((e) => e.id === entryId);
  if (targetIdx === -1) {
    return {
      ok: false,
      errorBn: 'অগ্রিম রেকর্ডটি খুঁজে পাওয়া যায়নি।',
      errorEn: 'Advance entry not found.',
    };
  }

  const target = entries[targetIdx];
  if (target.status !== 'verified') {
    return {
      ok: false,
      errorBn: 'শুধু যাচাইকৃত অগ্রিম ফেরত দেওয়া যাবে।',
      errorEn: 'Only verified advances can be refunded.',
    };
  }

  const refundGateway = normalizeAdvanceGateway(payload.refundGateway);
  const refundNumber = isCashAdvanceGateway(refundGateway)
    ? ''
    : String(payload.refundNumber || '').trim();
  const refundTrxId = isCashAdvanceGateway(refundGateway)
    ? ''
    : String(payload.refundTrxId || '').trim();

  if (isWalletAdvanceGateway(refundGateway)) {
    if (!refundNumber) {
      return {
        ok: false,
        errorBn: `${getAdvanceGatewayLabel(refundGateway, true)} রিফান্ডের জন্য প্রাপকের নম্বর আবশ্যক।`,
        errorEn: `Recipient number is required for ${refundGateway} refund.`,
      };
    }
    if (!refundTrxId) {
      return {
        ok: false,
        errorBn: `${getAdvanceGatewayLabel(refundGateway, true)} রিফান্ডের জন্য TrxID আবশ্যক।`,
        errorEn: `TrxID is required for ${refundGateway} refund.`,
      };
    }
  }

  const refundedEntry: AdvancePaymentEntry = {
    ...target,
    status: 'refunded',
    refundGateway,
    ...(refundNumber ? { refundNumber } : {}),
    ...(refundTrxId ? { refundTrxId } : {}),
    ...(payload.note?.trim() ? { refundNote: payload.note.trim() } : {}),
    refundedById: actor.id,
    refundedByName: actor.name,
    refundedByRole: actor.role,
    refundedAt: nowIso,
  };

  const nextEntries = entries.map((e, i) => (i === targetIdx ? refundedEntry : e));
  const orderTotal = Math.max(0, Math.round(Number(order.totalAmount || 0)));
  const remainingVerifiedPaid = nextEntries
    .filter((e) => e.status === 'verified')
    .reduce((sum, e) => sum + Math.max(0, Number(e.amount || 0)), 0);
  const nextRefundedAmount =
    Math.max(0, Number(order.refundedAmount || 0)) + Math.max(0, Number(target.amount || 0));

  // Keep payment record + append refund record so OrderDetail financials balance cleanly
  const baseRecords = Array.isArray(order.paymentRecords) && order.paymentRecords.length > 0
    ? [...order.paymentRecords]
    : [
        {
          id: target.id,
          type: 'payment' as const,
          amount: target.amount,
          method: target.gateway,
          senderNumber: target.senderNumber,
          transactionId: target.transactionId,
          recordedBy: target.verifiedByName || target.recordedByName,
          recordedAt: target.verifiedAt || target.recordedAt,
        },
      ];

  baseRecords.push({
    id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: 'refund',
    amount: target.amount,
    method: refundGateway,
    senderNumber: refundNumber || undefined,
    transactionId: refundTrxId || undefined,
    note: payload.note?.trim() || 'অগ্রিম ফেরত',
    recordedBy: actor.name,
    recordedById: actor.id,
    recordedByRole: actor.role,
    recordedAt: nowIso,
  });

  const historyEvent: AdvanceHistoryEvent = {
    id: `advhist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    entryId: refundedEntry.id,
    action: 'refunded',
    amount: target.amount,
    gateway: refundGateway,
    ...(refundNumber ? { senderNumber: refundNumber } : {}),
    ...(refundTrxId ? { transactionId: refundTrxId } : {}),
    source: target.source,
    ...(payload.note?.trim() ? { note: payload.note.trim() } : {}),
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    timestamp: nowIso,
  };

  const timelineEvent: OrderTimelineEvent = {
    id: `tl-adv-ref-${Date.now()}`,
    status: order.orderStatus || 'Cancelled',
    eventType: 'refund',
    amount: target.amount,
    timestamp: nowIso,
    updatedBy: actor.name,
    staffId: actor.id,
    staffRole: actor.role,
    note: `অগ্রিম ${formatTakaBn(target.amount)} ফেরত সম্পন্ন (${getAdvanceGatewayLabel(refundGateway, true)}${
      refundNumber ? `, নম্বর: ${refundNumber}` : ''
    }${refundTrxId ? `, TrxID: ${refundTrxId}` : ''})`,
  };

  const orderUpdates: Partial<Order> = {
    advanceEntries: nextEntries,
    advanceHistory: [
      ...(Array.isArray(order.advanceHistory) ? order.advanceHistory : []),
      historyEvent,
    ],
    paidAmount: Math.min(orderTotal, remainingVerifiedPaid),
    refundedAmount: nextRefundedAmount,
    paymentStatus: remainingVerifiedPaid > 0 ? 'Verified' : 'Refunded',
    advancePaidVerified: remainingVerifiedPaid > 0,
    paymentRecords: baseRecords,
    timeline: [...(Array.isArray(order.timeline) ? order.timeline : []), timelineEvent],
    updatedAt: nowIso,
  };

  const auditDetails = `স্টাফ ${actor.name} (${actor.role}) অর্ডার #${order.id}-এর অগ্রিম ${formatTakaBn(target.amount)} ফেরত দিয়েছেন (${getAdvanceGatewayLabel(refundGateway, true)}${
    refundNumber ? `, নম্বর: ${refundNumber}` : ''
  }${refundTrxId ? `, TrxID: ${refundTrxId}` : ''})।`;

  return {
    ok: true,
    orderId: order.id,
    entry: refundedEntry,
    orderUpdates,
    auditAction: 'Advance Payment Refunded',
    auditDetails,
  };
}

function syncOrderPaymentRecordsWithAdvances(
  order: Order,
  nextEntries: AdvancePaymentEntry[],
  opts: {
    verifiedEntry: AdvancePaymentEntry;
    actor: { id: string; name: string; role: string };
    nowIso: string;
  }
): OrderPaymentRecord[] {
  const existing = Array.isArray(order.paymentRecords) ? [...order.paymentRecords] : [];
  const verifiedIds = new Set(
    nextEntries.filter((e) => e.status === 'verified').map((e) => e.id)
  );
  const filtered = existing.filter((r) => r.id !== opts.verifiedEntry.id);
  const newPaymentRecord: OrderPaymentRecord = {
    id: opts.verifiedEntry.id,
    type: 'payment',
    amount: opts.verifiedEntry.amount,
    method: opts.verifiedEntry.gateway,
    senderNumber: opts.verifiedEntry.senderNumber,
    transactionId: opts.verifiedEntry.transactionId,
    note: opts.verifiedEntry.note || (opts.verifiedEntry.advanceType === 'full' ? 'সম্পূর্ণ অগ্রিম' : 'ডেলিভারি অগ্রিম'),
    recordedBy: opts.actor.name,
    recordedById: opts.actor.id,
    recordedByRole: opts.actor.role,
    recordedAt: opts.nowIso,
  };

  // Ensure any other verified entries are retained cleanly
  return [...filtered.filter((r) => r.type === 'refund' || verifiedIds.has(r.id) || !r.id.startsWith('adv-')), newPaymentRecord];
}

/* ============================================================================
 * SUMMARY METRICS & ANALYTICS (Shared by Hub Strip + AdminDeliveryAdvance)
 * ========================================================================== */

export interface AdvanceSummaryMetrics {
  /** Sum of verified + adjusted (সমন্বিত) advances — NEVER includes cancelled or refunded */
  verifiedTotal: number;
  verifiedCount: number;
  /** Verified + adjusted delivery advances */
  verifiedDeliveryTotal: number;
  verifiedDeliveryCount: number;
  /** Verified + adjusted full advances */
  verifiedFullTotal: number;
  verifiedFullCount: number;
  /** Subset of verified advances that are automatically সমন্বিত (order Delivered) */
  adjustedTotal: number;
  adjustedCount: number;
  /** Unverified advances (যাচাই বাকি) */
  pendingTotal: number;
  pendingCount: number;
  /** Refunded advances (ফেরত) */
  refundedTotal: number;
  refundedCount: number;
  /** Cancelled advances (বাতিল) */
  cancelledTotal: number;
  cancelledCount: number;
  /** Delivery-advance-linked remaining COD due */
  advanceLinkedCodDue: number;
  oldestPending: NormalizedAdvanceRecord | null;
}

export function computeAdvanceSummaryMetrics(
  records: NormalizedAdvanceRecord[]
): AdvanceSummaryMetrics {
  let verifiedDeliveryTotal = 0;
  let verifiedDeliveryCount = 0;
  let verifiedFullTotal = 0;
  let verifiedFullCount = 0;
  let adjustedTotal = 0;
  let adjustedCount = 0;
  let pendingTotal = 0;
  let pendingCount = 0;
  let refundedTotal = 0;
  let refundedCount = 0;
  let cancelledTotal = 0;
  let cancelledCount = 0;
  let oldestPending: NormalizedAdvanceRecord | null = null;
  let oldestPendingTs = Infinity;

  const deliveryOrdersSeen = new Set<string>();
  let advanceLinkedCodDue = 0;

  for (const r of records) {
    const isActiveVerified =
      r.displayStatus === 'verified' || r.displayStatus === 'adjusted';

    if (isActiveVerified) {
      if (r.advanceType === 'delivery_only') {
        verifiedDeliveryTotal += r.amount;
        verifiedDeliveryCount += 1;
      } else {
        verifiedFullTotal += r.amount;
        verifiedFullCount += 1;
      }
      if (r.displayStatus === 'adjusted') {
        adjustedTotal += r.amount;
        adjustedCount += 1;
      }
    } else if (r.displayStatus === 'pending_verification') {
      pendingTotal += r.amount;
      pendingCount += 1;
      const ts = new Date(r.entry.recordedAt || r.order.createdAt || 0).getTime();
      if (!Number.isNaN(ts) && ts > 0 && ts < oldestPendingTs) {
        oldestPendingTs = ts;
        oldestPending = r;
      }
    } else if (r.displayStatus === 'refunded') {
      refundedTotal += r.amount;
      refundedCount += 1;
    } else if (r.displayStatus === 'cancelled') {
      cancelledTotal += r.amount;
      cancelledCount += 1;
    }

    if (
      r.advanceType === 'delivery_only' &&
      isActiveVerified &&
      !r.isOrderCancelledOrReturned &&
      !deliveryOrdersSeen.has(r.order.id)
    ) {
      deliveryOrdersSeen.add(r.order.id);
      advanceLinkedCodDue += r.linkedCodDue;
    }
  }

  return {
    verifiedTotal: verifiedDeliveryTotal + verifiedFullTotal,
    verifiedCount: verifiedDeliveryCount + verifiedFullCount,
    verifiedDeliveryTotal,
    verifiedDeliveryCount,
    verifiedFullTotal,
    verifiedFullCount,
    adjustedTotal,
    adjustedCount,
    pendingTotal,
    pendingCount,
    refundedTotal,
    refundedCount,
    cancelledTotal,
    cancelledCount,
    advanceLinkedCodDue,
    oldestPending,
  };
}
