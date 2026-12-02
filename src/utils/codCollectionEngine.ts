import type { CodCollectionEntry, Order } from '../types/index.ts';
import { normalizeCanonicalStage, computeOrderFinancials } from './orderStatusMachine.ts';
import { formatTakaBn, toBanglaDigits as toBanglaNum } from './formatters.ts';

// ============================================================================
// COD COLLECTION DOMAIN ENGINE — SINGLE SOURCE OF TRUTH
// Shared by: AdminPayments.tsx, paymentsAdvanceHub.ts, accountingEngine.ts,
// codCollectionService.ts, and server.ts validation endpoints.
// ============================================================================

export type CodDeliveryStage = 'delivered' | 'in_courier' | 'pending' | 'returned';
export type CodPaymentState = 'pending' | 'partial' | 'collected';
export type CodDateRangePreset = 'all' | 'today' | '7d' | '30d' | 'custom';

export const DHAKA_TZ = 'Asia/Dhaka';

/**
 * Returns YYYY-MM-DD in Asia/Dhaka timezone for any date/ISO string.
 */
export function toDhakaDateKey(input?: string | Date | null): string {
  if (!input) return '';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    // Fallback: UTC+6
    const shifted = new Date(dt.getTime() + 6 * 3600 * 1000);
    return shifted.toISOString().slice(0, 10);
  }
}

export function getTodayDhakaKey(now: Date = new Date()): string {
  return toDhakaDateKey(now);
}

/**
 * Shifts a YYYY-MM-DD key by `deltaDays` (can be negative).
 */
export function shiftDateKey(ymd: string, deltaDays: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Exact calendar-day difference between two YYYY-MM-DD keys (end - start).
 */
export function diffDateKeysDays(startYmd: string, endYmd: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(endYmd)) {
    return 0;
  }
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.max(0, Math.round((endUtc - startUtc) / 86400000));
}

/**
 * Strictly excludes test/sandbox orders from EVERY COD calculation, chart, courier card & list.
 */
export function isTestOrderRecord(order: Order | null | undefined): boolean {
  if (!order) return true;
  if ((order as any).isTest === true) return true;
  if ((order as any).isTestOrder === true) return true;
  if (String((order as any).dataMode || '').toLowerCase() === 'test') return true;
  return false;
}

/**
 * Identifies full-prepaid orders (no COD component to collect).
 */
export function isFullPrepaidOrder(order: Order): boolean {
  const fin = computeOrderFinancials(order);
  const total = Math.max(0, Math.round(fin.totalAmount));
  if (order.paymentOptionType === 'full') return true;
  if (order.paymentOptionType === 'cod') return false;

  const methodLower = String(order.paymentMethod || '').trim().toLowerCase();
  const isDeliveryOnly =
    order.paymentOptionType === 'delivery_only' ||
    methodLower.includes('delivery charge') ||
    methodLower.includes('delivery only');
  if (isDeliveryOnly) return false;

  const isCodMethod =
    !methodLower ||
    methodLower === 'cash on delivery' ||
    methodLower.includes('cod') ||
    methodLower.includes('cash');

  if (!isCodMethod) {
    // Non-COD method (bKash/Nagad/Rocket/SSLCommerz/PayVerify full payment)
    const paid = Math.max(0, Math.round(Number(order.paidAmount || 0)));
    if (total > 0 && paid >= total) return true;
    // If no explicit dueAmount > 0 and it's a pure prepaid gateway, treat as prepaid
    if (order.dueAmount === undefined || Number(order.dueAmount) <= 0) return true;
  }

  return false;
}

/**
 * Determines whether an order belongs in the COD Collection ledger.
 * - Excludes test orders
 * - Excludes full prepaid orders
 * - Includes pure COD orders and delivery-only-advance orders with remaining COD collectable > 0
 */
export function isCodOrderForCollection(order: Order | null | undefined): boolean {
  if (!order || !order.id) return false;
  if (isTestOrderRecord(order)) return false;
  if (isFullPrepaidOrder(order)) return false;

  const methodLower = String(order.paymentMethod || '').trim().toLowerCase();
  const isDeliveryOnly =
    order.paymentOptionType === 'delivery_only' ||
    methodLower.includes('delivery charge') ||
    methodLower.includes('delivery only');

  if (isDeliveryOnly) {
    const fin = computeOrderFinancials(order);
    const total = Math.max(0, Math.round(fin.totalAmount));
    const advance = Math.max(
      0,
      Math.round(Number(order.paidAmount || order.deliveryCharge || 0))
    );
    return Math.max(0, total - advance) > 0;
  }

  return true;
}

export interface OrderCourierInfo {
  hasCourier: boolean;
  courierKey: string;
  courierNameRaw: string;
  courierDisplayBn: string;
  trackingNumber: string;
}

const KNOWN_COURIER_LABELS: Record<string, string> = {
  steadfast: 'SteadFast',
  pathao: 'Pathao',
  redx: 'RedX',
  carrybee: 'Carrybee',
  paperfly: 'Paperfly',
  ecourier: 'eCourier',
  sundarban: 'Sundarban',
  sa_paribahan: 'SA Paribahan',
};

export const PRIMARY_COURIER_KEYS = ['steadfast', 'pathao', 'redx', 'carrybee'] as const;

export function normalizeCourierKey(raw?: string | null): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return 'unassigned';
  const low = cleaned.toLowerCase();
  if (
    low === 'unassigned' ||
    low === 'none' ||
    low === 'n/a' ||
    low === '-' ||
    low === '—' ||
    low === 'null' ||
    low === 'undefined' ||
    low === 'not assigned' ||
    low === 'কুরিয়ার নির্ধারিত নয়'
  ) {
    return 'unassigned';
  }
  if (low.includes('steadfast') || low.includes('stead fast')) return 'steadfast';
  if (low.includes('pathao')) return 'pathao';
  if (low.includes('redx') || low.includes('red x')) return 'redx';
  if (low.includes('carrybee') || low.includes('carry bee')) return 'carrybee';
  if (low.includes('paperfly')) return 'paperfly';
  if (low.includes('ecourier')) return 'ecourier';
  if (low.includes('sundarban')) return 'sundarban';
  if (low.includes('sa paribahan')) return 'sa_paribahan';
  return low.replace(/[^a-z0-9]+/g, '_');
}

export function getCourierDisplayLabel(courierKey: string, rawFallback?: string): string {
  if (courierKey === 'unassigned') return 'কুরিয়ার নির্ধারিত নয়';
  if (KNOWN_COURIER_LABELS[courierKey]) return KNOWN_COURIER_LABELS[courierKey];
  return rawFallback?.trim() || courierKey;
}

export function resolveOrderCourierInfo(order: Order): OrderCourierInfo {
  const rawName = String(order.courierName || '').trim();
  const key = normalizeCourierKey(rawName);
  const tracking = String(order.trackingNumber || order.courierConsignmentId || '').trim();
  const hasCourier = key !== 'unassigned';
  return {
    hasCourier,
    courierKey: key,
    courierNameRaw: hasCourier ? rawName : '',
    courierDisplayBn: hasCourier
      ? getCourierDisplayLabel(key, rawName)
      : 'কুরিয়ার নির্ধারিত নয়',
    trackingNumber: tracking,
  };
}

export interface DeliveryStageInfo {
  stage: CodDeliveryStage;
  pillLabelBn: string;
  pillTone: 'teal' | 'marigold' | 'neutral' | 'danger';
  canonicalStatus: string;
}

/**
 * Resolves the strict delivery stage and pill style for the COD table.
 * - 'delivered' ONLY when canonical status is Delivered (or legacy Completed).
 * - 'in_courier' for Shipped / In Courier / In Transit / Out for Delivery.
 * - 'returned' for Returned / Cancelled / Rejected / Fake Order / Spam.
 * - 'pending' for Pending / Confirmed / Processing / Packing / On Hold.
 */
export function resolveCodDeliveryStage(order: Order): DeliveryStageInfo {
  const raw = String(order.orderStatus || (order as any).status || '').trim();
  const low = raw.toLowerCase();
  const canonical = normalizeCanonicalStage(raw);

  if (
    canonical === 'Returned' ||
    canonical === 'Cancelled' ||
    low === 'fake order' ||
    low === 'rejected' ||
    low === 'spam' ||
    low.includes('return') ||
    low.includes('cancel')
  ) {
    const isReturn = canonical === 'Returned' || low.includes('return');
    return {
      stage: 'returned',
      pillLabelBn: isReturn ? 'ফেরত' : 'বাতিল',
      pillTone: 'danger',
      canonicalStatus: canonical,
    };
  }

  if (canonical === 'Delivered') {
    return {
      stage: 'delivered',
      pillLabelBn: 'ডেলিভার্ড',
      pillTone: 'teal',
      canonicalStatus: 'Delivered',
    };
  }

  if (
    canonical === 'Shipped' ||
    low === 'shipped' ||
    low === 'in courier' ||
    low === 'in transit' ||
    low === 'out for delivery' ||
    low === 'handed to courier' ||
    low === 'partial delivered'
  ) {
    return {
      stage: 'in_courier',
      pillLabelBn: 'কুরিয়ারে',
      pillTone: 'marigold',
      canonicalStatus: 'Shipped',
    };
  }

  // Pending / Confirmed / Processing / Hold
  let pillLabelBn = 'পেন্ডিং';
  if (canonical === 'Confirmed' || low === 'confirmed') pillLabelBn = 'কনফার্মড';
  else if (canonical === 'Hold' || low.includes('hold')) pillLabelBn = 'হোল্ড';
  else if (low === 'processing' || low === 'packing' || low === 'packed') pillLabelBn = 'প্রসেসিং';

  return {
    stage: 'pending',
    pillLabelBn,
    pillTone: 'neutral',
    canonicalStatus: canonical,
  };
}

export function resolveOrderDeliveredDateKey(order: Order): string {
  const timeline = Array.isArray(order.timeline) ? order.timeline : [];
  for (let i = timeline.length - 1; i >= 0; i--) {
    const ev = timeline[i];
    if (normalizeCanonicalStage(ev?.status) === 'Delivered' && ev?.timestamp) {
      const key = toDhakaDateKey(ev.timestamp);
      if (key) return key;
    }
  }
  return toDhakaDateKey(order.updatedAt) || toDhakaDateKey(order.createdAt);
}

export interface OrderCodLedger {
  orderId: string;
  isTestOrder: boolean;
  isCodOrder: boolean;
  delivery: DeliveryStageInfo;
  courier: OrderCourierInfo;
  // Financial breakdown
  productSubtotal: number;
  deliveryCharge: number;
  discount: number;
  advancePaid: number;
  totalBill: number;
  /** Net COD amount expected to be collected from courier/customer */
  collectableTotal: number;
  /** Net COD collected so far (computed strictly from entries, zero drift) */
  collectedAmount: number;
  /** Remaining COD still to be collected */
  remainingAmount: number;
  paymentState: CodPaymentState;
  paymentPillLabelBn: string;
  /** TRUE ONLY when Delivered + COD + remainingAmount > 0 + non-test */
  isCollectable: boolean;
  /** Plain Bangla explanation if not collectable */
  collectBlockReasonBn: string | null;
  /** Append-only ledger entries sorted newest first */
  entries: CodCollectionEntry[];
  /** Active (non-reversed) collect entries that can be reversed */
  activeCollectEntries: CodCollectionEntry[];
  /** Set of collect entry IDs that have been reversed */
  reversedEntryIds: Set<string>;
  /** True if this order was marked paid before codCollections ledger existed */
  isLegacyCollected: boolean;
  /** True if there is any collected amount eligible for reversal */
  canReverse: boolean;
  /** Order date key in Asia/Dhaka */
  orderDateYmd: string;
  /** Delivered date key (if delivered) */
  deliveredDateYmd: string;
  /** Latest collection date key (if collected) */
  lastCollectedDateYmd: string;
  /** Plain age in days from order date (or delivered date for delivered) to today */
  ageDays: number;
  /** Plain age label in Bangla: 'আজ' or '৩ দিন হয়েছে' (never 'দিন বাকি') */
  ageLabelBn: string;
  /** District string normalized */
  district: string;
}

/**
 * Computes the complete, zero-drift COD collection state of a single order.
 * Preserves 100% backward compatibility with legacy `paymentStatus === 'Paid'` orders.
 */
export function computeOrderCodLedger(
  order: Order,
  todayYmd: string = getTodayDhakaKey()
): OrderCodLedger {
  const isTestOrder = isTestOrderRecord(order);
  const isCodOrder = isCodOrderForCollection(order);
  const delivery = resolveCodDeliveryStage(order);
  const courier = resolveOrderCourierInfo(order);

  const fin = computeOrderFinancials(order);
  const productSubtotal = Math.max(0, Math.round(fin.subtotal));
  const deliveryCharge = Math.max(0, Math.round(fin.deliveryCharge));
  const discount = Math.max(
    0,
    Math.round(Number((fin as any).discount ?? order.discountAmount ?? order.discount ?? 0))
  );
  const totalBill = Math.max(0, Math.round(fin.totalAmount));

  // For delivery-only advance orders, subtract verified/paid advance from COD collectable
  const methodLower = String(order.paymentMethod || '').trim().toLowerCase();
  const isDeliveryOnly =
    order.paymentOptionType === 'delivery_only' ||
    methodLower.includes('delivery charge') ||
    methodLower.includes('delivery only');
  const rawAdvance = isDeliveryOnly
    ? Math.max(0, Math.round(Number(order.paidAmount ?? order.deliveryCharge ?? 0)))
    : 0;
  const advancePaid = Math.min(totalBill, rawAdvance);
  const collectableTotal = Math.max(0, totalBill - advancePaid);

  const rawEntries: CodCollectionEntry[] = Array.isArray(order.codCollections)
    ? order.codCollections.filter((e): e is CodCollectionEntry => Boolean(e && e.id && e.type))
    : [];

  const reversedEntryIds = new Set<string>();
  for (const e of rawEntries) {
    if (e.type === 'reverse' && e.reversedEntryId) {
      reversedEntryIds.add(e.reversedEntryId);
    }
  }

  const activeCollectEntries = rawEntries.filter(
    (e) => e.type === 'collect' && !reversedEntryIds.has(e.id)
  );

  // Determine if a legacy reversal happened (reversedEntryId === 'legacy_paid')
  const hasLegacyReversal = reversedEntryIds.has('legacy_paid');

  // Legacy already-collected order (before codCollections existed)
  const isLegacyCollected =
    rawEntries.length === 0 &&
    !hasLegacyReversal &&
    order.paymentStatus === 'Paid' &&
    order.codCollectionState !== 'courier_held' &&
    collectableTotal > 0;

  let collectedAmount = 0;
  if (rawEntries.length > 0) {
    // If legacy was paid and then new entries were added without reversing legacy, sum active entries only
    // (When codCollections exists, it is the sole authoritative ledger)
    const ledgerSum = activeCollectEntries.reduce(
      (sum, e) => sum + Math.max(0, Math.round(Number(e.amount) || 0)),
      0
    );
    collectedAmount = Math.min(collectableTotal, Math.max(0, ledgerSum));
  } else if (isLegacyCollected) {
    collectedAmount = collectableTotal;
  } else if (
    !hasLegacyReversal &&
    typeof order.codCollectedAmount === 'number' &&
    order.codCollectedAmount > 0 &&
    order.codCollectionState !== 'courier_held'
  ) {
    collectedAmount = Math.min(collectableTotal, Math.round(order.codCollectedAmount));
  }

  const remainingAmount = Math.max(0, collectableTotal - collectedAmount);

  let paymentState: CodPaymentState = 'pending';
  let paymentPillLabelBn = 'আদায় বাকি';
  if (delivery.stage === 'returned') {
    paymentState = collectedAmount > 0 ? 'collected' : 'pending';
    paymentPillLabelBn = collectedAmount > 0 ? 'আদায় সম্পন্ন' : 'প্রযোজ্য নয়';
  } else if (collectableTotal > 0 && remainingAmount <= 0) {
    paymentState = 'collected';
    paymentPillLabelBn = 'আদায় সম্পন্ন';
  } else if (collectedAmount > 0 && remainingAmount > 0) {
    paymentState = 'partial';
    paymentPillLabelBn = 'আংশিক আদায়';
  }

  // THE COLLECTION RULE (NO EXCEPTIONS):
  // Only Delivered + COD + remainingAmount > 0 + non-test
  let isCollectable = false;
  let collectBlockReasonBn: string | null = null;

  if (isTestOrder) {
    collectBlockReasonBn = 'টেস্ট অর্ডার';
  } else if (!isCodOrder || collectableTotal <= 0) {
    collectBlockReasonBn = 'COD আদায়যোগ্য নয়';
  } else if (delivery.stage === 'returned') {
    collectBlockReasonBn = delivery.pillLabelBn === 'ফেরত' ? 'অর্ডার ফেরত এসেছে' : 'অর্ডার বাতিল হয়েছে';
  } else if (delivery.stage !== 'delivered') {
    collectBlockReasonBn = courier.hasCourier
      ? 'ডেলিভারি সম্পন্ন হলে আদায় করা যাবে'
      : 'কুরিয়ার নির্ধারিত নয়';
  } else if (remainingAmount <= 0) {
    collectBlockReasonBn = 'আদায় সম্পন্ন';
  } else {
    isCollectable = true;
    collectBlockReasonBn = null;
  }

  const entriesSorted = [...rawEntries].sort((a, b) =>
    String(b.collectedAt || '').localeCompare(String(a.collectedAt || ''))
  );

  const orderDateYmd = toDhakaDateKey(order.createdAt) || todayYmd;
  const deliveredDateYmd =
    delivery.stage === 'delivered' ? resolveOrderDeliveredDateKey(order) : '';

  let lastCollectedDateYmd = '';
  if (activeCollectEntries.length > 0) {
    const latest = [...activeCollectEntries].sort((a, b) =>
      String(b.collectedAt || '').localeCompare(String(a.collectedAt || ''))
    )[0];
    lastCollectedDateYmd =
      latest.collectedDateYmd || toDhakaDateKey(latest.collectedAt) || '';
  } else if (isLegacyCollected) {
    lastCollectedDateYmd =
      toDhakaDateKey(order.codLastCollectedAt) ||
      toDhakaDateKey(order.paymentVerifiedAt) ||
      deliveredDateYmd ||
      orderDateYmd;
  }

  // Plain age in days: from deliveredDate if delivered, otherwise from orderDate
  const referenceYmd = delivery.stage === 'delivered' && deliveredDateYmd
    ? deliveredDateYmd
    : orderDateYmd;
  const ageDays = diffDateKeysDays(referenceYmd, todayYmd);
  const ageLabelBn = ageDays === 0 ? 'আজ' : `${toBanglaNum(ageDays)} দিন হয়েছে`;

  const district = String(order.deliveryDistrict || order.district || 'অন্যান্য').trim() || 'অন্যান্য';

  const canReverse = activeCollectEntries.length > 0 || isLegacyCollected;

  return {
    orderId: order.id,
    isTestOrder,
    isCodOrder,
    delivery,
    courier,
    productSubtotal,
    deliveryCharge,
    discount,
    advancePaid,
    totalBill,
    collectableTotal,
    collectedAmount,
    remainingAmount,
    paymentState,
    paymentPillLabelBn,
    isCollectable,
    collectBlockReasonBn,
    entries: entriesSorted,
    activeCollectEntries,
    reversedEntryIds,
    isLegacyCollected,
    canReverse,
    orderDateYmd,
    deliveredDateYmd,
    lastCollectedDateYmd,
    ageDays,
    ageLabelBn,
    district,
  };
}

// ============================================================================
// STRICT VALIDATORS (USED IDENTICALLY ON BOTH SERVER & CLIENT)
// ============================================================================

export interface CodValidationResult {
  ok: boolean;
  errorBn?: string;
  ledger?: OrderCodLedger;
  isPartial?: boolean;
  normalizedAmount?: number;
}

export function validateSingleCodCollect(params: {
  order: Order | null | undefined;
  amount: number;
  reason?: string;
  canCollect: boolean;
}): CodValidationResult {
  const { order, amount, reason, canCollect } = params;

  if (!canCollect) {
    return {
      ok: false,
      errorBn: 'আপনার COD টাকা আদায়ের অনুমতি নেই।',
    };
  }

  if (!order || !order.id) {
    return {
      ok: false,
      errorBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।',
    };
  }

  if (isTestOrderRecord(order)) {
    return {
      ok: false,
      errorBn: 'টেস্ট অর্ডারের COD টাকা আদায় করা যাবে না।',
    };
  }

  const ledger = computeOrderCodLedger(order);

  if (!ledger.isCodOrder || ledger.collectableTotal <= 0) {
    return {
      ok: false,
      errorBn: 'এই অর্ডারটি COD আদায়ের আওতাভুক্ত নয়।',
      ledger,
    };
  }

  if (ledger.delivery.stage === 'returned') {
    return {
      ok: false,
      errorBn: 'ফেরত বা বাতিল অর্ডারের টাকা আদায় করা যাবে না।',
      ledger,
    };
  }

  if (ledger.delivery.stage !== 'delivered') {
    return {
      ok: false,
      errorBn: 'শুধুমাত্র ডেলিভার্ড অর্ডারের COD টাকা আদায় করা যাবে। এই অর্ডারটি এখনো ডেলিভার্ড নয়।',
      ledger,
    };
  }

  if (ledger.remainingAmount <= 0) {
    return {
      ok: false,
      errorBn: 'এই অর্ডারের পুরো টাকা আগেই আদায় সম্পন্ন হয়েছে।',
      ledger,
    };
  }

  const normalizedAmount = Math.round(Number(amount));
  if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) {
    return {
      ok: false,
      errorBn: 'সঠিক আদায়ের পরিমাণ লিখুন (কমপক্ষে ৳১)।',
      ledger,
    };
  }

  if (normalizedAmount > ledger.remainingAmount) {
    return {
      ok: false,
      errorBn: `আদায়ের পরিমাণ বাকি টাকার (${formatTakaBn(ledger.remainingAmount)}) চেয়ে বেশি হতে পারবে না।`,
      ledger,
    };
  }

  const isPartial = normalizedAmount < ledger.remainingAmount;
  const trimmedReason = String(reason || '').trim();
  if (isPartial && trimmedReason.length < 2) {
    return {
      ok: false,
      errorBn: 'আংশিক আদায়ের ক্ষেত্রে কারণ লেখা বাধ্যতামূলক।',
      ledger,
      isPartial: true,
    };
  }

  return {
    ok: true,
    ledger,
    isPartial,
    normalizedAmount,
  };
}

export interface BulkCodValidationResult {
  ok: boolean;
  errorBn?: string;
  items: Array<{
    order: Order;
    ledger: OrderCodLedger;
    amount: number;
  }>;
  grandTotal: number;
}

export function validateBulkCodCollect(params: {
  orders: Order[];
  canCollect: boolean;
}): BulkCodValidationResult {
  const { orders, canCollect } = params;

  if (!canCollect) {
    return {
      ok: false,
      errorBn: 'আপনার COD টাকা আদায়ের অনুমতি নেই।',
      items: [],
      grandTotal: 0,
    };
  }

  if (!Array.isArray(orders) || orders.length === 0) {
    return {
      ok: false,
      errorBn: 'একসাথে আদায়ের জন্য কমপক্ষে একটি ডেলিভার্ড অর্ডার নির্বাচন করুন।',
      items: [],
      grandTotal: 0,
    };
  }

  const seen = new Set<string>();
  const items: BulkCodValidationResult['items'] = [];
  let grandTotal = 0;

  for (const order of orders) {
    if (!order || !order.id || seen.has(order.id)) continue;
    seen.add(order.id);
    const ledger = computeOrderCodLedger(order);
    const check = validateSingleCodCollect({
      order,
      amount: ledger.remainingAmount,
      canCollect: true,
    });
    if (!check.ok) {
      return {
        ok: false,
        errorBn: `অর্ডার #${order.id}: ${check.errorBn}`,
        items: [],
        grandTotal: 0,
      };
    }
    items.push({
      order,
      ledger,
      amount: ledger.remainingAmount,
    });
    grandTotal += ledger.remainingAmount;
  }

  if (items.length === 0) {
    return {
      ok: false,
      errorBn: 'কোনো আদায়যোগ্য ডেলিভার্ড অর্ডার পাওয়া যায়নি।',
      items: [],
      grandTotal: 0,
    };
  }

  return {
    ok: true,
    items,
    grandTotal,
  };
}

export interface CodReversalValidationResult {
  ok: boolean;
  errorBn?: string;
  ledger?: OrderCodLedger;
  targetEntryId?: string;
  reverseAmount?: number;
}

export function validateCodReversal(params: {
  order: Order | null | undefined;
  entryId?: string;
  reason: string;
  canCollect: boolean;
}): CodReversalValidationResult {
  const { order, entryId, reason, canCollect } = params;

  if (!canCollect) {
    return {
      ok: false,
      errorBn: 'আপনার COD আদায় বাতিলের অনুমতি নেই।',
    };
  }

  if (!order || !order.id) {
    return {
      ok: false,
      errorBn: 'অর্ডারটি খুঁজে পাওয়া যায়নি।',
    };
  }

  const trimmedReason = String(reason || '').trim();
  if (trimmedReason.length < 3) {
    return {
      ok: false,
      errorBn: 'আদায় বাতিল করতে কমপক্ষে ৩ অক্ষরের কারণ লিখুন।',
    };
  }

  const ledger = computeOrderCodLedger(order);

  if (!ledger.canReverse) {
    return {
      ok: false,
      errorBn: 'এই অর্ডারে বাতিল করার মতো কোনো আদায় রেকর্ড নেই।',
      ledger,
    };
  }

  // Case A: Reversing a specific entry from codCollections
  if (ledger.activeCollectEntries.length > 0) {
    const target = entryId
      ? ledger.activeCollectEntries.find((e) => e.id === entryId)
      : ledger.activeCollectEntries[0];

    if (!target) {
      if (entryId && ledger.reversedEntryIds.has(entryId)) {
        return {
          ok: false,
          errorBn: 'এই আদায় রেকর্ডটি আগেই বাতিল করা হয়েছে।',
          ledger,
        };
      }
      return {
        ok: false,
        errorBn: 'নির্বাচিত আদায় রেকর্ডটি পাওয়া যায়নি।',
        ledger,
      };
    }

    return {
      ok: true,
      ledger,
      targetEntryId: target.id,
      reverseAmount: Math.max(0, Math.round(Number(target.amount) || 0)),
    };
  }

  // Case B: Legacy collected order without codCollections entries yet
  if (ledger.isLegacyCollected && ledger.collectedAmount > 0) {
    return {
      ok: true,
      ledger,
      targetEntryId: 'legacy_paid',
      reverseAmount: ledger.collectedAmount,
    };
  }

  return {
    ok: false,
    errorBn: 'বাতিল করার মতো কোনো সক্রিয় আদায় পাওয়া যায়নি।',
    ledger,
  };
}

// ============================================================================
// IMMUTABLE PATCH BUILDERS (APPEND-ONLY — NEVER EDITS OR DELETES HISTORY)
// ============================================================================

export function buildCodCollectOrderPatch(params: {
  order: Order;
  amount: number;
  reason?: string;
  batchId?: string;
  entryId: string;
  accountingIncomeId: string;
  collectedAtIso: string;
  staff: { id?: string; name: string; role: string };
}): {
  entry: CodCollectionEntry;
  orderPatch: Partial<Order>;
  newCollectedAmount: number;
  newRemainingAmount: number;
  newPaymentState: CodPaymentState;
} {
  const { order, amount, reason, batchId, entryId, accountingIncomeId, collectedAtIso, staff } =
    params;
  const prevLedger = computeOrderCodLedger(order);
  const normalizedAmount = Math.round(Number(amount));
  const collectedDateYmd = toDhakaDateKey(collectedAtIso) || getTodayDhakaKey();

  const entry: CodCollectionEntry = {
    id: entryId,
    type: 'collect',
    amount: normalizedAmount,
    collectedAt: collectedAtIso,
    collectedDateYmd,
    staffId: staff.id || undefined,
    staffName: staff.name || 'Staff',
    staffRole: staff.role || 'admin',
    reason: reason?.trim() || undefined,
    batchId: batchId || undefined,
    accountingIncomeId,
  };

  // Preserve all existing entries append-only
  const existingEntries: CodCollectionEntry[] = Array.isArray(order.codCollections)
    ? [...order.codCollections]
    : [];
  const nextEntries = [...existingEntries, entry];

  const newCollectedAmount = Math.min(
    prevLedger.collectableTotal,
    prevLedger.collectedAmount + normalizedAmount
  );
  const newRemainingAmount = Math.max(0, prevLedger.collectableTotal - newCollectedAmount);
  const newPaymentState: CodPaymentState =
    newRemainingAmount <= 0 ? 'collected' : 'partial';

  const prevTimeline = Array.isArray(order.timeline) ? [...order.timeline] : [];
  const noteParts = [
    `COD আদায়: ${formatTakaBn(normalizedAmount)}`,
    newPaymentState === 'partial'
      ? `আংশিক (বাকি ${formatTakaBn(newRemainingAmount)})`
      : 'আদায় সম্পন্ন',
    reason?.trim() ? `কারণ: ${reason.trim()}` : '',
    batchId ? `ব্যাচ: ${batchId}` : '',
    `স্টাফ: ${staff.name}`,
  ].filter(Boolean);

  prevTimeline.push({
    status: order.orderStatus || 'Delivered',
    timestamp: collectedAtIso,
    note: noteParts.join(' · '),
    updatedBy: staff.name,
  });

  const orderPatch: Partial<Order> = {
    codCollections: nextEntries,
    codCollectedAmount: newCollectedAmount,
    codRemainingAmount: newRemainingAmount,
    codLastCollectedAt: collectedAtIso,
    codLastCollectedBy: staff.name,
    codCollectionState: newPaymentState === 'collected' ? 'paid' : 'courier_held',
    courierHeldAmount: newRemainingAmount,
    paymentStatus: newPaymentState === 'collected' ? 'Paid' : 'Pending',
    paidAmount: prevLedger.advancePaid + newCollectedAmount,
    dueAmount: newRemainingAmount,
    paymentVerifiedAt: newPaymentState === 'collected' ? collectedAtIso : order.paymentVerifiedAt,
    timeline: prevTimeline,
    updatedAt: collectedAtIso,
  };

  return {
    entry,
    orderPatch,
    newCollectedAmount,
    newRemainingAmount,
    newPaymentState,
  };
}

export function buildCodReversalOrderPatch(params: {
  order: Order;
  targetEntryId: string;
  reverseAmount: number;
  reason: string;
  reversalEntryId: string;
  accountingIncomeId: string;
  reversedAtIso: string;
  staff: { id?: string; name: string; role: string };
}): {
  entry: CodCollectionEntry;
  orderPatch: Partial<Order>;
  newCollectedAmount: number;
  newRemainingAmount: number;
  newPaymentState: CodPaymentState;
} {
  const {
    order,
    targetEntryId,
    reverseAmount,
    reason,
    reversalEntryId,
    accountingIncomeId,
    reversedAtIso,
    staff,
  } = params;

  const prevLedger = computeOrderCodLedger(order);
  const normalizedAmount = Math.round(Number(reverseAmount));
  const reversedDateYmd = toDhakaDateKey(reversedAtIso) || getTodayDhakaKey();

  const existingEntries: CodCollectionEntry[] = Array.isArray(order.codCollections)
    ? [...order.codCollections]
    : [];

  // If reversing a legacy paid order that had no codCollections entry yet,
  // snapshot the legacy collect record FIRST so BOTH original & reversal stay visible in history!
  if (targetEntryId === 'legacy_paid' && existingEntries.length === 0) {
    const legacyAt = order.codLastCollectedAt || order.paymentVerifiedAt || order.updatedAt || order.createdAt || reversedAtIso;
    existingEntries.push({
      id: 'legacy_paid',
      type: 'collect',
      amount: normalizedAmount,
      collectedAt: legacyAt,
      collectedDateYmd: toDhakaDateKey(legacyAt) || reversedDateYmd,
      staffName: order.codLastCollectedBy || order.handledByStaffName || 'পূর্বের রেকর্ড',
      staffRole: order.handledByStaffRole || 'admin',
      reason: 'পূর্বের আদায় রেকর্ড',
    });
  }

  const reversalEntry: CodCollectionEntry = {
    id: reversalEntryId,
    type: 'reverse',
    amount: normalizedAmount,
    collectedAt: reversedAtIso,
    collectedDateYmd: reversedDateYmd,
    staffId: staff.id || undefined,
    staffName: staff.name || 'Staff',
    staffRole: staff.role || 'admin',
    reason: reason.trim(),
    reversedEntryId: targetEntryId,
    accountingIncomeId,
  };

  const nextEntries = [...existingEntries, reversalEntry];
  const newCollectedAmount = Math.max(0, prevLedger.collectedAmount - normalizedAmount);
  const newRemainingAmount = Math.max(0, prevLedger.collectableTotal - newCollectedAmount);
  const newPaymentState: CodPaymentState =
    newCollectedAmount <= 0
      ? 'pending'
      : newRemainingAmount > 0
      ? 'partial'
      : 'collected';

  const prevTimeline = Array.isArray(order.timeline) ? [...order.timeline] : [];
  prevTimeline.push({
    status: order.orderStatus || 'Delivered',
    timestamp: reversedAtIso,
    note: `COD আদায় বাতিল: -${formatTakaBn(normalizedAmount)} · কারণ: ${reason.trim()} · স্টাফ: ${staff.name}`,
    updatedBy: staff.name,
  });

  const orderPatch: Partial<Order> = {
    codCollections: nextEntries,
    codCollectedAmount: newCollectedAmount,
    codRemainingAmount: newRemainingAmount,
    codLastCollectedAt: reversedAtIso,
    codLastCollectedBy: staff.name,
    codCollectionState:
      newPaymentState === 'collected'
        ? 'paid'
        : prevLedger.delivery.stage === 'delivered'
        ? 'courier_held'
        : 'customer_due',
    courierHeldAmount: newRemainingAmount,
    paymentStatus: newPaymentState === 'collected' ? 'Paid' : 'Pending',
    paidAmount: prevLedger.advancePaid + newCollectedAmount,
    dueAmount: newRemainingAmount,
    timeline: prevTimeline,
    updatedAt: reversedAtIso,
  };

  return {
    entry: reversalEntry,
    orderPatch,
    newCollectedAmount,
    newRemainingAmount,
    newPaymentState,
  };
}

// ============================================================================
// DATE RANGE & DASHBOARD METRICS (RECONCILED, ZERO-DRIFT, ALWAYS INCLUDES TODAY)
// ============================================================================

export interface ResolvedCodDateRange {
  preset: CodDateRangePreset;
  fromYmd: string | null;
  toYmd: string;
}

export function resolveCodDateRange(
  preset: CodDateRangePreset,
  customFrom: string,
  customTo: string,
  todayYmd: string = getTodayDhakaKey()
): ResolvedCodDateRange {
  if (preset === 'today') {
    return { preset, fromYmd: todayYmd, toYmd: todayYmd };
  }
  if (preset === '7d') {
    return { preset, fromYmd: shiftDateKey(todayYmd, -6), toYmd: todayYmd };
  }
  if (preset === '30d') {
    return { preset, fromYmd: shiftDateKey(todayYmd, -29), toYmd: todayYmd };
  }
  if (preset === 'custom') {
    const cleanFrom = /^\d{4}-\d{2}-\d{2}$/.test(customFrom) ? customFrom : null;
    const cleanTo = /^\d{4}-\d{2}-\d{2}$/.test(customTo) ? customTo : todayYmd;
    if (cleanFrom && cleanFrom > cleanTo) {
      return { preset, fromYmd: cleanTo, toYmd: cleanFrom };
    }
    return { preset, fromYmd: cleanFrom, toYmd: cleanTo };
  }
  return { preset: 'all', fromYmd: null, toYmd: todayYmd };
}

export function isDateKeyWithinRange(
  ymd: string,
  range: ResolvedCodDateRange
): boolean {
  if (!ymd) return false;
  if (range.fromYmd && ymd < range.fromYmd) return false;
  if (range.toYmd && ymd > range.toYmd) return false;
  return true;
}

export interface CourierDueRow {
  courierKey: string;
  courierLabel: string;
  parcelCount: number;
  dueAmount: number;
}

export interface AgeingBucketRow {
  id: 'today' | '1_3' | '4_7' | '7_plus';
  labelBn: string;
  count: number;
  amount: number;
  tone: 'teal' | 'marigold' | 'amber' | 'danger';
}

export interface CodDailyTrendPoint {
  dateYmd: string;
  labelShort: string;
  collectedAmount: number;
  pendingAmount: number;
  orderCount: number;
  isToday: boolean;
}

export interface CodDistrictStat {
  district: string;
  orderCount: number;
  collectableTotal: number;
  collectedAmount: number;
  pendingAmount: number;
}

export interface CodDashboardMetrics {
  // Reconciled Totals (guarantees: grossBill - returnedCancelledBill === collectableBill, collectableBill - collectedTotal === pendingTotal)
  totalOrdersCount: number;
  activeOrdersCount: number;
  returnedCancelledCount: number;
  grossBill: number;
  returnedCancelledBill: number;
  collectableBill: number;
  collectedTotal: number;
  collectedCount: number;
  partialCount: number;
  pendingTotal: number;
  pendingCount: number;
  // Split of pendingTotal: deliveredPendingTotal + notYetDeliveredPendingTotal === pendingTotal
  deliveredPendingTotal: number;
  deliveredPendingCount: number;
  notYetDeliveredPendingTotal: number;
  notYetDeliveredPendingCount: number;
  collectionRate: number;
  todayCollectedTotal: number;
  todayCollectedCount: number;
  // Courier Card (never shows ৳0 when money is uncollected)
  courierDeliveredDueRows: CourierDueRow[];
  totalCourierDeliveredDue: number;
  notYetDeliveredDue: {
    count: number;
    amount: number;
  };
  // Ageing buckets (computed from plain ageDays)
  ageingBuckets: AgeingBucketRow[];
  // Daily trend (ALWAYS includes today and full selected date range)
  trendSeries: CodDailyTrendPoint[];
}

const BN_MONTHS_SHORT = [
  'জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে',
];

export function formatDateShortBn(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [, mStr, dStr] = ymd.split('-');
  const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
  const dayNum = Number(dStr);
  return `${toBanglaNum(dayNum)} ${BN_MONTHS_SHORT[mIdx]}`;
}

export function computeCodDashboardMetrics(params: {
  allCodLedgers: OrderCodLedger[];
  dateFilteredLedgers: OrderCodLedger[];
  range: ResolvedCodDateRange;
  todayYmd?: string;
}): CodDashboardMetrics {
  const { allCodLedgers, dateFilteredLedgers, range } = params;
  const todayYmd = params.todayYmd || getTodayDhakaKey();

  let grossBill = 0;
  let returnedCancelledBill = 0;
  let returnedCancelledCount = 0;
  let collectedTotal = 0;
  let collectedCount = 0;
  let partialCount = 0;
  let pendingTotal = 0;
  let pendingCount = 0;
  let deliveredPendingTotal = 0;
  let deliveredPendingCount = 0;
  let notYetDeliveredPendingTotal = 0;
  let notYetDeliveredPendingCount = 0;

  // Courier Delivered Due map
  const courierMap = new Map<string, CourierDueRow>();
  for (const key of PRIMARY_COURIER_KEYS) {
    courierMap.set(key, {
      courierKey: key,
      courierLabel: getCourierDisplayLabel(key),
      parcelCount: 0,
      dueAmount: 0,
    });
  }

  // Ageing buckets for all uncollected active orders in dateFilteredLedgers
  const ageing: Record<AgeingBucketRow['id'], { count: number; amount: number }> = {
    today: { count: 0, amount: 0 },
    '1_3': { count: 0, amount: 0 },
    '4_7': { count: 0, amount: 0 },
    '7_plus': { count: 0, amount: 0 },
  };

  for (const row of dateFilteredLedgers) {
    grossBill += row.collectableTotal;

    if (row.delivery.stage === 'returned') {
      returnedCancelledBill += row.collectableTotal;
      returnedCancelledCount += 1;
      continue;
    }

    collectedTotal += row.collectedAmount;
    if (row.paymentState === 'collected') {
      collectedCount += 1;
    } else if (row.paymentState === 'partial') {
      partialCount += 1;
    }

    if (row.remainingAmount > 0) {
      pendingTotal += row.remainingAmount;
      pendingCount += 1;

      if (row.delivery.stage === 'delivered') {
        deliveredPendingTotal += row.remainingAmount;
        deliveredPendingCount += 1;

        const cKey = row.courier.courierKey;
        const existing = courierMap.get(cKey) || {
          courierKey: cKey,
          courierLabel: row.courier.courierDisplayBn,
          parcelCount: 0,
          dueAmount: 0,
        };
        existing.parcelCount += 1;
        existing.dueAmount += row.remainingAmount;
        courierMap.set(cKey, existing);
      } else {
        notYetDeliveredPendingTotal += row.remainingAmount;
        notYetDeliveredPendingCount += 1;
      }

      if (row.ageDays === 0) {
        ageing.today.count += 1;
        ageing.today.amount += row.remainingAmount;
      } else if (row.ageDays <= 3) {
        ageing['1_3'].count += 1;
        ageing['1_3'].amount += row.remainingAmount;
      } else if (row.ageDays <= 7) {
        ageing['4_7'].count += 1;
        ageing['4_7'].amount += row.remainingAmount;
      } else {
        ageing['7_plus'].count += 1;
        ageing['7_plus'].amount += row.remainingAmount;
      }
    }
  }

  const collectableBill = Math.max(0, grossBill - returnedCancelledBill);
  // Mathematical identity check: pendingTotal === collectableBill - collectedTotal
  const reconciledPending = Math.max(0, collectableBill - collectedTotal);
  const collectionRate =
    collectableBill > 0 ? Math.round((collectedTotal / collectableBill) * 100) : 0;

  // Today's actual collections across ALL non-test COD orders (by collection date!)
  let todayCollectedTotal = 0;
  let todayCollectedCount = 0;
  const todayCollectedOrderIds = new Set<string>();

  for (const row of allCodLedgers) {
    if (row.entries.length > 0) {
      let netToday = 0;
      for (const e of row.entries) {
        const ymd = e.collectedDateYmd || toDhakaDateKey(e.collectedAt);
        if (ymd !== todayYmd) continue;
        if (e.type === 'collect') netToday += Math.max(0, Math.round(Number(e.amount) || 0));
        else if (e.type === 'reverse') netToday -= Math.max(0, Math.round(Number(e.amount) || 0));
      }
      if (netToday > 0) {
        todayCollectedTotal += netToday;
        todayCollectedOrderIds.add(row.orderId);
      }
    } else if (row.isLegacyCollected && row.lastCollectedDateYmd === todayYmd) {
      todayCollectedTotal += row.collectedAmount;
      todayCollectedOrderIds.add(row.orderId);
    }
  }
  todayCollectedCount = todayCollectedOrderIds.size;

  // Order courier rows: primary couriers first, then any custom courier with due > 0, then unassigned delivered if due > 0
  const courierDeliveredDueRows: CourierDueRow[] = [];
  for (const key of PRIMARY_COURIER_KEYS) {
    const item = courierMap.get(key);
    if (item) courierDeliveredDueRows.push(item);
  }
  for (const [key, item] of courierMap.entries()) {
    if ((PRIMARY_COURIER_KEYS as readonly string[]).includes(key)) continue;
    if (item.dueAmount > 0 || item.parcelCount > 0) {
      courierDeliveredDueRows.push(item);
    }
  }

  const ageingBuckets: AgeingBucketRow[] = [
    { id: 'today', labelBn: 'আজ', count: ageing.today.count, amount: ageing.today.amount, tone: 'teal' },
    { id: '1_3', labelBn: '১–৩ দিন', count: ageing['1_3'].count, amount: ageing['1_3'].amount, tone: 'marigold' },
    { id: '4_7', labelBn: '৪–৭ দিন', count: ageing['4_7'].count, amount: ageing['4_7'].amount, tone: 'amber' },
    { id: '7_plus', labelBn: '৭+ দিন', count: ageing['7_plus'].count, amount: ageing['7_plus'].amount, tone: 'danger' },
  ];

  // Build daily trend series that ALWAYS includes todayYmd and covers the selected range
  const trendSeries = buildCodDailyTrendSeries({
    allCodLedgers,
    range,
    todayYmd,
  });

  return {
    totalOrdersCount: dateFilteredLedgers.length,
    activeOrdersCount: dateFilteredLedgers.length - returnedCancelledCount,
    returnedCancelledCount,
    grossBill,
    returnedCancelledBill,
    collectableBill,
    collectedTotal,
    collectedCount,
    partialCount,
    pendingTotal: reconciledPending,
    pendingCount,
    deliveredPendingTotal,
    deliveredPendingCount,
    notYetDeliveredPendingTotal,
    notYetDeliveredPendingCount,
    collectionRate,
    todayCollectedTotal,
    todayCollectedCount,
    courierDeliveredDueRows,
    totalCourierDeliveredDue: deliveredPendingTotal,
    notYetDeliveredDue: {
      count: notYetDeliveredPendingCount,
      amount: notYetDeliveredPendingTotal,
    },
    ageingBuckets,
    trendSeries,
  };
}

export function buildCodDailyTrendSeries(params: {
  allCodLedgers: OrderCodLedger[];
  range: ResolvedCodDateRange;
  todayYmd?: string;
}): CodDailyTrendPoint[] {
  const { allCodLedgers, range } = params;
  const todayYmd = params.todayYmd || getTodayDhakaKey();

  let startYmd: string;
  let endYmd: string = range.toYmd || todayYmd;

  if (range.preset === 'today') {
    // Show 7-day window ending today so chart always has trend context AND ends on today
    startYmd = shiftDateKey(todayYmd, -6);
    endYmd = todayYmd;
  } else if (range.preset === '7d') {
    startYmd = shiftDateKey(todayYmd, -6);
    endYmd = todayYmd;
  } else if (range.preset === '30d') {
    startYmd = shiftDateKey(todayYmd, -29);
    endYmd = todayYmd;
  } else if (range.preset === 'custom' && range.fromYmd) {
    startYmd = range.fromYmd;
    endYmd = range.toYmd || todayYmd;
    // Cap at 31 days if very wide custom span
    if (diffDateKeysDays(startYmd, endYmd) > 30) {
      startYmd = shiftDateKey(endYmd, -30);
    }
  } else {
    // 'all': show last 14 days ending strictly on todayYmd (always includes today!)
    const earliestOrderYmd = allCodLedgers
      .map((r) => r.orderDateYmd)
      .filter(Boolean)
      .sort()[0];
    const minWindowStart = shiftDateKey(todayYmd, -13);
    const maxWindowStart = shiftDateKey(todayYmd, -29);
    if (earliestOrderYmd && earliestOrderYmd < minWindowStart) {
      startYmd = earliestOrderYmd > maxWindowStart ? earliestOrderYmd : maxWindowStart;
    } else {
      startYmd = minWindowStart;
    }
    endYmd = todayYmd;
  }

  // Ensure todayYmd is never omitted when endYmd >= todayYmd or preset !== custom
  if (range.preset !== 'custom' && endYmd < todayYmd) {
    endYmd = todayYmd;
  }

  const dayKeys: string[] = [];
  let cursor = startYmd;
  let guard = 0;
  while (cursor <= endYmd && guard < 35) {
    dayKeys.push(cursor);
    cursor = shiftDateKey(cursor, 1);
    guard += 1;
  }
  if (dayKeys.length === 0) {
    dayKeys.push(todayYmd);
  }

  const bucketMap = new Map<
    string,
    { collectedAmount: number; pendingAmount: number; orderCount: number }
  >();
  for (const k of dayKeys) {
    bucketMap.set(k, { collectedAmount: 0, pendingAmount: 0, orderCount: 0 });
  }

  for (const row of allCodLedgers) {
    // Count order & uncollected COD on its orderDateYmd
    const orderBucket = bucketMap.get(row.orderDateYmd);
    if (orderBucket) {
      orderBucket.orderCount += 1;
      if (row.delivery.stage !== 'returned' && row.remainingAmount > 0) {
        orderBucket.pendingAmount += row.remainingAmount;
      }
    }

    // Count collected COD on actual collection/reversal dates
    if (row.entries.length > 0) {
      for (const e of row.entries) {
        const ymd = e.collectedDateYmd || toDhakaDateKey(e.collectedAt);
        const b = bucketMap.get(ymd);
        if (!b) continue;
        const amt = Math.max(0, Math.round(Number(e.amount) || 0));
        if (e.type === 'collect') b.collectedAmount += amt;
        else if (e.type === 'reverse') b.collectedAmount = Math.max(0, b.collectedAmount - amt);
      }
    } else if (row.isLegacyCollected && row.lastCollectedDateYmd) {
      const b = bucketMap.get(row.lastCollectedDateYmd);
      if (b) {
        b.collectedAmount += row.collectedAmount;
      }
    }
  }

  return dayKeys.map((dateYmd) => {
    const b = bucketMap.get(dateYmd) || {
      collectedAmount: 0,
      pendingAmount: 0,
      orderCount: 0,
    };
    return {
      dateYmd,
      labelShort: formatDateShortBn(dateYmd),
      collectedAmount: Math.max(0, Math.round(b.collectedAmount)),
      pendingAmount: Math.max(0, Math.round(b.pendingAmount)),
      orderCount: b.orderCount,
      isToday: dateYmd === todayYmd,
    };
  });
}

/**
 * Computes district breakdown directly from the CURRENT filtered table dataset.
 */
export function computeCodDistrictBreakdown(
  filteredLedgers: OrderCodLedger[]
): CodDistrictStat[] {
  const map = new Map<string, CodDistrictStat>();
  for (const row of filteredLedgers) {
    if (row.delivery.stage === 'returned') continue;
    const dist = row.district || 'অন্যান্য';
    const existing = map.get(dist) || {
      district: dist,
      orderCount: 0,
      collectableTotal: 0,
      collectedAmount: 0,
      pendingAmount: 0,
    };
    existing.orderCount += 1;
    existing.collectableTotal += row.collectableTotal;
    existing.collectedAmount += row.collectedAmount;
    existing.pendingAmount += row.remainingAmount;
    map.set(dist, existing);
  }
  return Array.from(map.values()).sort(
    (a, b) => b.collectableTotal - a.collectableTotal || b.orderCount - a.orderCount
  );
}
