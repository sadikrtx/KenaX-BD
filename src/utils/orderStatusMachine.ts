import type {
  ManualOrderSourceChannel,
  Order,
  OrderItem,
  OrderPaymentRecord,
  OrderStatus,
  OrderTimelineEvent,
  Product,
  SiteSettings,
  UserRole,
} from '../types/index.ts';
import { normalizeBDPhoneNumber, isValidBDMobileNumber } from './phoneUtils.ts';
import { getEffectivePhysicalStock, matchProductForOrderItem } from './inventoryEngine.ts';

// ============================================================================
// KenaX BD — Single Source of Truth: Order Workflow State Machine (R1–R15)
// + Financial Reconciliation + Intelligence Helpers
// ============================================================================

export type CanonicalOrderStage =
  | 'Pending'
  | 'Confirmed'
  | 'Processing'
  | 'Packed'
  | 'Shipped'
  | 'Delivered'
  | 'Hold'
  | 'Failed Delivery'
  | 'Cancelled'
  | 'Returned';

export const MAIN_FLOW_STAGES: CanonicalOrderStage[] = [
  'Pending',
  'Confirmed',
  'Processing',
  'Packed',
  'Shipped',
  'Delivered',
];

export const ALL_CANONICAL_STAGES: CanonicalOrderStage[] = [
  'Pending',
  'Confirmed',
  'Processing',
  'Packed',
  'Shipped',
  'Delivered',
  'Hold',
  'Failed Delivery',
  'Cancelled',
  'Returned',
];

export interface StageMeta {
  stage: CanonicalOrderStage;
  labelBn: string;
  labelEn: string;
  badgeClass: string;
  dotClass: string;
}

export const STAGE_META: Record<CanonicalOrderStage, StageMeta> = {
  Pending: {
    stage: 'Pending',
    labelBn: 'পেন্ডিং',
    labelEn: 'Pending',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  Confirmed: {
    stage: 'Confirmed',
    labelBn: 'কনফার্মড',
    labelEn: 'Confirmed',
    badgeClass: 'bg-teal-50 text-[#0F766E] border-teal-200',
    dotClass: 'bg-[#0F766E]',
  },
  Processing: {
    stage: 'Processing',
    labelBn: 'প্রসেসিং',
    labelEn: 'Processing',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    dotClass: 'bg-sky-600',
  },
  Packed: {
    stage: 'Packed',
    labelBn: 'প্যাকড',
    labelEn: 'Packed',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    dotClass: 'bg-cyan-600',
  },
  Shipped: {
    stage: 'Shipped',
    labelBn: 'শিপড',
    labelEn: 'Shipped',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    dotClass: 'bg-indigo-600',
  },
  Delivered: {
    stage: 'Delivered',
    labelBn: 'ডেলিভার্ড',
    labelEn: 'Delivered',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-600',
  },
  Hold: {
    stage: 'Hold',
    labelBn: 'হোল্ড',
    labelEn: 'On Hold',
    badgeClass: 'bg-amber-100/80 text-amber-900 border-amber-300',
    dotClass: 'bg-[#F2A007]',
  },
  'Failed Delivery': {
    stage: 'Failed Delivery',
    labelBn: 'ডেলিভারি ব্যর্থ',
    labelEn: 'Delivery Failed',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-600',
  },
  Cancelled: {
    stage: 'Cancelled',
    labelBn: 'বাতিল',
    labelEn: 'Cancelled',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-600',
  },
  Returned: {
    stage: 'Returned',
    labelBn: 'রিটার্নড',
    labelEn: 'Returned',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
    dotClass: 'bg-slate-600',
  },
};

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BN_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];
const BN_WEEKDAYS = [
  'রবিবার',
  'সোমবার',
  'মঙ্গলবার',
  'বুধবার',
  'বৃহস্পতিবার',
  'শুক্রবার',
  'শনিবার',
];

export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatMoney(amount: number, isBn: boolean): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  const formatted = rounded.toLocaleString('en-BD');
  return `৳${isBn ? toBanglaDigits(formatted) : formatted}`;
}

export function formatCount(count: number, isBn: boolean): string {
  const rounded = Math.round(Number.isFinite(count) ? count : 0);
  const formatted = rounded.toLocaleString('en-BD');
  return isBn ? toBanglaDigits(formatted) : formatted;
}

export function formatBanglaOrderDateTime(
  isoString: string | undefined,
  isBn: boolean,
  options: { includeWeekday?: boolean; includeTime?: boolean } = {}
): string {
  const { includeWeekday = true, includeTime = true } = options;
  if (!isoString) return '—';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '—';

  if (isBn) {
    const weekday = BN_WEEKDAYS[dt.getDay()];
    const day = toBanglaDigits(dt.getDate());
    const month = BN_MONTHS[dt.getMonth()];
    const year = toBanglaDigits(dt.getFullYear());
    const datePart = includeWeekday
      ? `${weekday}, ${day} ${month} ${year}`
      : `${day} ${month} ${year}`;
    if (!includeTime) return datePart;
    const h = dt.getHours();
    const m = String(dt.getMinutes()).padStart(2, '0');
    const period = h >= 12 ? 'পিএম' : 'এএম';
    const hour12 = h % 12 || 12;
    return `${datePart} · ${toBanglaDigits(hour12)}:${toBanglaDigits(m)} ${period}`;
  }

  try {
    const datePart = new Intl.DateTimeFormat('en-GB', {
      weekday: includeWeekday ? 'short' : undefined,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(dt);
    if (!includeTime) return datePart;
    const timePart = new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt);
    return `${datePart} · ${timePart}`;
  } catch {
    return dt.toLocaleString();
  }
}

export function formatShortClockTime(isoString: string | undefined, isBn: boolean): string {
  if (!isoString) return '—';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '—';
  const h = dt.getHours();
  const m = String(dt.getMinutes()).padStart(2, '0');
  const hour12 = h % 12 || 12;
  if (isBn) {
    return `${toBanglaDigits(hour12)}:${toBanglaDigits(m)} ${h >= 12 ? 'পিএম' : 'এএম'}`;
  }
  return `${hour12}:${m} ${h >= 12 ? 'PM' : 'AM'}`;
}

/**
 * Normalizes any legacy or current OrderStatus string into one of the 9 canonical stages.
 */
export function normalizeCanonicalStage(rawStatus?: OrderStatus | string): CanonicalOrderStage {
  const s = String(rawStatus || 'Pending').trim().toLowerCase();
  if (
    s === 'pending' ||
    s === 'follow up' ||
    s === 'payment verification' ||
    s === 'incomplete' ||
    s === 'in review'
  ) {
    return 'Pending';
  }
  if (s === 'confirmed') return 'Confirmed';
  if (s === 'processing') return 'Processing';
  if (s === 'packed' || s === 'ready to ship') return 'Packed';
  if (
    s === 'shipped' ||
    s === 'in transit' ||
    s === 'out for delivery' ||
    s === 'in courier'
  ) {
    return 'Shipped';
  }
  if (s === 'delivered' || s === 'completed') return 'Delivered';
  if (s === 'hold' || s === 'on hold') return 'Hold';
  if (s === 'failed delivery' || s === 'delivery failed') return 'Failed Delivery';
  if (s === 'returned' || s === 'refunded') return 'Returned';
  if (
    s === 'cancelled' ||
    s === 'canceled' ||
    s === 'rejected' ||
    s === 'spam' ||
    s === 'fake order'
  ) {
    return 'Cancelled';
  }
  return 'Pending';
}

export function getStageLabel(status: OrderStatus | string, isBn: boolean): string {
  const canonical = normalizeCanonicalStage(status);
  return isBn ? STAGE_META[canonical].labelBn : STAGE_META[canonical].labelEn;
}

export function isTerminalOrderStage(status?: OrderStatus | string): boolean {
  const c = normalizeCanonicalStage(status);
  return c === 'Cancelled' || c === 'Returned';
}

export function isOrderEditLocked(order?: Order | null): boolean {
  if (!order) return false;
  const c = normalizeCanonicalStage(order.orderStatus);
  return c === 'Delivered' || c === 'Returned' || c === 'Cancelled';
}

/**
 * Resolves what stage an On Hold order should resume back to (R11).
 */
export function resolveHoldResumeStage(order: Order): CanonicalOrderStage {
  if (order.holdPreviousStatus) {
    const prev = normalizeCanonicalStage(order.holdPreviousStatus);
    if (prev === 'Pending' || prev === 'Confirmed' || prev === 'Processing' || prev === 'Packed') {
      return prev;
    }
  }
  // Inspect timeline backwards for last pre-ship stage before Hold
  const timeline = Array.isArray(order.timeline) ? [...order.timeline].reverse() : [];
  for (const ev of timeline) {
    const c = normalizeCanonicalStage(ev.status);
    if (c === 'Pending' || c === 'Confirmed' || c === 'Processing' || c === 'Packed') {
      return c;
    }
  }
  return 'Pending';
}

export interface AllowedOrderTransition {
  targetStage: CanonicalOrderStage;
  actionType:
    | 'advance'
    | 'hold'
    | 'resume'
    | 'cancel'
    | 'delivery_failed'
    | 'reschedule'
    | 'rto_return'
    | 'return';
  labelBn: string;
  labelEn: string;
  tone: 'primary' | 'amber' | 'danger' | 'neutral';
  requiresNote: boolean;
  requiresConfirmation: boolean;
  requiresCourier: boolean;
  isCodDeliveryCheck: boolean;
  requiresReturnCondition: boolean;
  disabled: boolean;
  disabledReasonBn?: string;
  disabledReasonEn?: string;
}

export interface TransitionPermissionContext {
  role: UserRole;
  canChangeStatus: boolean;
  canCancelOrder: boolean;
  isSuperAdmin?: boolean;
}

export function isOrderCOD(order: Order): boolean {
  const method = String(order.paymentMethod || '').toLowerCase();
  if (order.paymentOptionType === 'cod') return true;
  if (method.includes('cash') || method.includes('cod')) return true;
  const fin = computeOrderFinancials(order);
  return fin.dueAmount > 0;
}

/**
 * Computes the EXACT set of valid moves from the order's current stage (R1–R7, R11, R14).
 * Never returns backward transitions or invalid jumps.
 */
export function getAllowedOrderTransitions(
  order: Order,
  ctx: TransitionPermissionContext
): AllowedOrderTransition[] {
  if (!ctx.canChangeStatus && !ctx.canCancelOrder) return [];
  const stage = normalizeCanonicalStage(order.orderStatus);
  const hasCourier = Boolean((order.courierName || '').trim());
  const codPending = isOrderCOD(order) && computeOrderFinancials(order).dueAmount > 0;
  const moves: AllowedOrderTransition[] = [];

  if (stage === 'Pending') {
    if (ctx.canChangeStatus) {
      moves.push({
        targetStage: 'Confirmed',
        actionType: 'advance',
        labelBn: 'কনফার্ম করুন',
        labelEn: 'Confirm Order',
        tone: 'primary',
        requiresNote: false,
        requiresConfirmation: false, // R7: 1-tap
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
      moves.push({
        targetStage: 'Hold',
        actionType: 'hold',
        labelBn: 'হোল্ড করুন',
        labelEn: 'Put On Hold',
        tone: 'amber',
        requiresNote: true, // R11
        requiresConfirmation: false,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
    }
    if (ctx.canCancelOrder || ctx.isSuperAdmin) {
      moves.push({
        targetStage: 'Cancelled',
        actionType: 'cancel',
        labelBn: 'বাতিল করুন',
        labelEn: 'Cancel Order',
        tone: 'danger',
        requiresNote: true, // R2
        requiresConfirmation: true, // R7
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
    }
    return moves;
  }

  if (stage === 'Confirmed') {
    if (ctx.canChangeStatus) {
      moves.push({
        targetStage: 'Processing',
        actionType: 'advance',
        labelBn: 'প্রসেসিং শুরু করুন',
        labelEn: 'Start Processing',
        tone: 'primary',
        requiresNote: false,
        requiresConfirmation: false, // R7: 1-tap
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
      moves.push({
        targetStage: 'Hold',
        actionType: 'hold',
        labelBn: 'হোল্ড করুন',
        labelEn: 'Put On Hold',
        tone: 'amber',
        requiresNote: true, // R11
        requiresConfirmation: false,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
    }
    if (ctx.canCancelOrder || ctx.isSuperAdmin) {
      moves.push({
        targetStage: 'Cancelled',
        actionType: 'cancel',
        labelBn: 'বাতিল করুন',
        labelEn: 'Cancel Order',
        tone: 'danger',
        requiresNote: true,
        requiresConfirmation: true,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
    }
    return moves;
  }

  if (stage === 'Hold') {
    const resumeTarget = resolveHoldResumeStage(order);
    if (ctx.canChangeStatus) {
      moves.push({
        targetStage: resumeTarget,
        actionType: 'resume',
        labelBn: `রিজিউম (${STAGE_META[resumeTarget].labelBn})`,
        labelEn: `Resume (${STAGE_META[resumeTarget].labelEn})`,
        tone: 'primary',
        requiresNote: false,
        requiresConfirmation: false,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
    }
    if (ctx.canCancelOrder || ctx.isSuperAdmin) {
      moves.push({
        targetStage: 'Cancelled',
        actionType: 'cancel',
        labelBn: 'বাতিল করুন',
        labelEn: 'Cancel Order',
        tone: 'danger',
        requiresNote: true,
        requiresConfirmation: true,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
    }
    return moves;
  }

  if (stage === 'Processing') {
    if (ctx.canChangeStatus) {
      moves.push({
        targetStage: 'Packed',
        actionType: 'advance',
        labelBn: 'প্যাকড করুন',
        labelEn: 'Mark Packed',
        tone: 'primary',
        requiresNote: false,
        requiresConfirmation: false,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
      moves.push({
        targetStage: 'Hold',
        actionType: 'hold',
        labelBn: 'হোল্ড করুন',
        labelEn: 'Put On Hold',
        tone: 'amber',
        requiresNote: true,
        requiresConfirmation: false,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
    }
    if (ctx.canCancelOrder || ctx.isSuperAdmin) {
      moves.push({
        targetStage: 'Cancelled',
        actionType: 'cancel',
        labelBn: 'বাতিল করুন',
        labelEn: 'Cancel Order',
        tone: 'danger',
        requiresNote: true,
        requiresConfirmation: true,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
    }
    return moves;
  }

  if (stage === 'Packed') {
    if (ctx.canChangeStatus) {
      moves.push({
        targetStage: 'Shipped',
        actionType: 'advance',
        labelBn: 'শিপড করুন',
        labelEn: 'Mark Shipped',
        tone: 'primary',
        requiresNote: false,
        requiresConfirmation: true, // R7 irreversible
        requiresCourier: true, // R6
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: !hasCourier,
        disabledReasonBn: !hasCourier ? 'শিপড করতে আগে কুরিয়ার নির্ধারণ করুন' : undefined,
        disabledReasonEn: !hasCourier ? 'Assign a courier before marking as Shipped' : undefined,
      });
    }
    if (ctx.canCancelOrder || ctx.isSuperAdmin) {
      moves.push({
        targetStage: 'Cancelled',
        actionType: 'cancel',
        labelBn: 'বাতিল করুন',
        labelEn: 'Cancel Order',
        tone: 'danger',
        requiresNote: true,
        requiresConfirmation: true,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
    }
    return moves;
  }

  if (stage === 'Shipped') {
    if (ctx.canChangeStatus) {
      moves.push({
        targetStage: 'Delivered',
        actionType: 'advance',
        labelBn: 'ডেলিভার্ড করুন',
        labelEn: 'Mark Delivered',
        tone: 'primary',
        requiresNote: false,
        requiresConfirmation: true, // R7
        requiresCourier: false,
        isCodDeliveryCheck: codPending, // R6
        requiresReturnCondition: false,
        disabled: false,
      });
      moves.push({
        targetStage: 'Failed Delivery',
        actionType: 'delivery_failed',
        labelBn: 'ডেলিভারি ব্যর্থ',
        labelEn: 'Delivery Failed',
        tone: 'danger',
        requiresNote: true, // R4
        requiresConfirmation: true,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: false,
      });
    }
    // R2: NEVER allow Cancel from Shipped onward!
    return moves;
  }

  if (stage === 'Failed Delivery') {
    if (ctx.canChangeStatus) {
      moves.push({
        targetStage: 'Shipped',
        actionType: 'reschedule',
        labelBn: 'আবার ডেলিভারি (শিপড)',
        labelEn: 'Reschedule Delivery',
        tone: 'primary',
        requiresNote: false,
        requiresConfirmation: true,
        requiresCourier: true,
        isCodDeliveryCheck: false,
        requiresReturnCondition: false,
        disabled: !hasCourier,
        disabledReasonBn: !hasCourier ? 'পুনরায় পাঠাতে কুরিয়ার নির্ধারণ করুন' : undefined,
        disabledReasonEn: !hasCourier ? 'Assign courier to reschedule' : undefined,
      });
      moves.push({
        targetStage: 'Returned',
        actionType: 'rto_return',
        labelBn: 'ফেরত এসেছে (RTO)',
        labelEn: 'Returned to Warehouse (RTO)',
        tone: 'danger',
        requiresNote: true, // R4
        requiresConfirmation: true,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: true, // R4 sellable vs damaged
        disabled: false,
      });
    }
    return moves;
  }

  if (stage === 'Delivered') {
    // R3: Final for main flow — only Return flow allowed
    if (ctx.canChangeStatus || ctx.isSuperAdmin) {
      moves.push({
        targetStage: 'Returned',
        actionType: 'return',
        labelBn: 'রিটার্ন শুরু করুন',
        labelEn: 'Start Return',
        tone: 'danger',
        requiresNote: true,
        requiresConfirmation: true,
        requiresCourier: false,
        isCodDeliveryCheck: false,
        requiresReturnCondition: true,
        disabled: false,
      });
    }
    return moves;
  }

  // R5: Cancelled & Returned are terminal
  return [];
}

export interface OrderTransitionValidationResult {
  allowed: boolean;
  reason?: string;
  reasonBn?: string;
  requiresConfirmation?: boolean;
  requiresNote?: boolean;
  isSuperAdminCorrection?: boolean;
}

/**
 * Validates any proposed status transition against R1–R11.
 * Used BOTH by Order Details AND by Orders/Confirmed lists (R10 consistency!).
 */
export function validateOrderStatusTransition(
  order: Order,
  nextStatus: OrderStatus,
  options: {
    isSuperAdmin?: boolean;
    isCorrectionOverride?: boolean;
    note?: string;
    courierNameOverride?: string;
    canCancelOrder?: boolean;
  } = {}
): OrderTransitionValidationResult {
  const {
    isSuperAdmin = false,
    isCorrectionOverride = false,
    note = '',
    courierNameOverride,
    canCancelOrder = true,
  } = options;

  const currentStage = normalizeCanonicalStage(order.orderStatus);
  const targetStage = normalizeCanonicalStage(nextStatus);

  if (currentStage === targetStage && !isCorrectionOverride) {
    return {
      allowed: false,
      reason: `Order is already in "${targetStage}".`,
      reasonBn: `অর্ডারটি ইতিমধ্যে "${STAGE_META[targetStage].labelBn}" অবস্থায় আছে।`,
    };
  }

  // R8: Super Admin Correction Override
  if (isCorrectionOverride) {
    if (!isSuperAdmin) {
      return {
        allowed: false,
        reason: 'Only Super Admin can perform a Status Correction override.',
        reasonBn: 'শুধুমাত্র সুপার অ্যাডমিন স্ট্যাটাস সংশোধন করতে পারবেন।',
      };
    }
    if (!note.trim()) {
      return {
        allowed: false,
        reason: 'A reason note is mandatory for Status Correction.',
        reasonBn: 'স্ট্যাটাস সংশোধনের জন্য কারণ লেখা আবশ্যক।',
      };
    }
    return {
      allowed: true,
      requiresConfirmation: true,
      requiresNote: true,
      isSuperAdminCorrection: true,
    };
  }

  const effectiveOrder: Order = courierNameOverride
    ? { ...order, courierName: courierNameOverride }
    : order;

  const allowedMoves = getAllowedOrderTransitions(effectiveOrder, {
    role: isSuperAdmin ? 'super_admin' : 'manager',
    canChangeStatus: true,
    canCancelOrder,
    isSuperAdmin,
  });

  const match = allowedMoves.find((m) => m.targetStage === targetStage);
  if (!match) {
    // Specific helpful error messages for R1–R5
    if (currentStage === 'Cancelled' || currentStage === 'Returned') {
      return {
        allowed: false,
        reason: `${currentStage} orders are terminal and cannot change status. Create a new order instead.`,
        reasonBn: `${STAGE_META[currentStage].labelBn} অর্ডারের স্ট্যাটাস পরিবর্তন করা যায় না — প্রয়োজনে নতুন অর্ডার তৈরি করুন।`,
      };
    }
    if (currentStage === 'Delivered') {
      return {
        allowed: false,
        reason: 'Delivered orders can only move to Returned via the Return flow.',
        reasonBn: 'ডেলিভার্ড অর্ডার শুধু রিটার্ন প্রক্রিয়ায় পরিবর্তন করা যাবে।',
      };
    }
    if (
      (currentStage === 'Shipped' || currentStage === 'Failed Delivery') &&
      targetStage === 'Cancelled'
    ) {
      return {
        allowed: false,
        reason: 'Shipped orders cannot be cancelled. Use Delivery Failed → RTO instead.',
        reasonBn: 'শিপড অর্ডার বাতিল করা যাবে না — প্রয়োজনে "ডেলিভারি ব্যর্থ → ফেরত" ব্যবহার করুন।',
      };
    }
    return {
      allowed: false,
      reason: `Cannot move from "${currentStage}" to "${targetStage}". Follow the forward workflow step by step.`,
      reasonBn: `"${STAGE_META[currentStage].labelBn}" থেকে সরাসরি "${STAGE_META[targetStage].labelBn}" করা যাবে না — ধাপে ধাপে এগিয়ে যান।`,
    };
  }

  if (match.disabled) {
    return {
      allowed: false,
      reason: match.disabledReasonEn || 'Transition requirement not met.',
      reasonBn: match.disabledReasonBn || 'এই ধাপের শর্ত পূরণ হয়নি।',
    };
  }

  return {
    allowed: true,
    requiresConfirmation: match.requiresConfirmation,
    requiresNote: match.requiresNote,
  };
}

/**
 * Extracts earliest reached timestamp for each main flow stage from actual timeline / createdAt.
 * Never fabricates timestamps for stages not present in real order history.
 */
export function getReachedStageTimestamps(order: Order): Partial<Record<CanonicalOrderStage, string>> {
  const map: Partial<Record<CanonicalOrderStage, string>> = {};
  if (order.createdAt) {
    map.Pending = order.createdAt;
  }
  if (order.confirmedAt) {
    map.Confirmed = order.confirmedAt;
  }

  const timeline = Array.isArray(order.timeline) ? order.timeline : [];
  for (const ev of timeline) {
    if (!ev?.timestamp || !ev?.status) continue;
    const stage = normalizeCanonicalStage(ev.status);
    if (!map[stage]) {
      map[stage] = ev.timestamp;
    }
  }

  return map;
}

// ============================================================================
// FINANCIAL RECONCILIATION (Section 4, 5, 11, R12, R13)
// ============================================================================

export type ReconciledPaymentState = 'Unpaid' | 'Partial' | 'Paid';
export type CodDeliveredMoneyState = 'paid' | 'courier_held' | 'customer_due' | 'pending';

export interface ReconciledOrderFinancials {
  subtotal: number;
  deliveryCharge: number;
  discount: number;
  totalAmount: number;
  paidAmount: number;
  refundedAmount: number;
  netCollected: number;
  dueAmount: number;
  /** Amount currently held by courier awaiting settlement in Courier Khata (A10 option ii) */
  courierHeldAmount: number;
  /** Amount still due directly from customer (A10 option iii or pre-delivery COD) */
  customerDueAmount: number;
  /** True when Courier Khata ledger marks this order's COD as settled */
  isSettledInCourierKhata: boolean;
  /** Distinct A10 state for UI badges & money summary */
  codMoneyState: CodDeliveredMoneyState;
  paymentState: ReconciledPaymentState;
  refundPending: boolean;
  refundDueAmount: number;
}

export function getNormalizedPaymentRecords(order: Order): OrderPaymentRecord[] {
  if (Array.isArray(order.paymentRecords) && order.paymentRecords.length > 0) {
    return [...order.paymentRecords].sort(
      (a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime()
    );
  }

  // Synthesize single read-only view entry ONLY if real stored paidAmount > 0 or verified advance exists
  const storedPaid = Math.max(0, Number(order.paidAmount || 0));
  const isLegacyPaid =
    storedPaid > 0 ||
    order.paymentStatus === 'Paid' ||
    order.paymentStatus === 'Verified';
  if (!isLegacyPaid) return [];

  const amount =
    storedPaid > 0
      ? storedPaid
      : order.paymentStatus === 'Paid'
      ? Math.max(0, Number(order.totalAmount || 0))
      : 0;
  if (amount <= 0) return [];

  return [
    {
      id: `legacy-pay-${order.id}`,
      type: 'payment',
      amount,
      method: order.paymentMethod || 'Cash on Delivery',
      senderNumber: order.senderMobileNumber,
      transactionId: order.transactionId,
      note: order.paymentVerifiedAt ? 'যাচাইকৃত পেমেন্ট' : undefined,
      recordedBy: order.handledByStaffName || order.confirmedByStaffName || 'স্টোর রেকর্ড',
      recordedAt: order.paymentVerifiedAt || order.createdAt || '',
    },
  ];
}

/**
 * Strictly reconciles:
 *   subtotal + deliveryCharge - discount = totalAmount
 *   dueAmount = max(0, totalAmount - paidAmount)
 *   paymentState = independent of orderStatus (R12)
 *   refundPending = paidAmount > refundedAmount on Cancelled or Returned order (R13)
 *   A10: Distinguishes Paid vs Courier-Held (synced with Courier Khata) vs Customer Due.
 */
export function computeOrderFinancials(
  order: Order,
  settings?: SiteSettings | null
): ReconciledOrderFinancials {
  const items = Array.isArray(order.items) ? order.items : [];
  const itemsSubtotal = items.reduce(
    (sum, item) => sum + Math.max(0, Number(item.price || 0)) * Math.max(1, Number(item.quantity || 1)),
    0
  );
  const deliveryCharge = Math.max(0, Number(order.deliveryCharge ?? 0));
  const discount = Math.max(0, Number(order.discount ?? order.discountAmount ?? 0));

  const subtotal = itemsSubtotal > 0 ? itemsSubtotal : Math.max(0, Number(order.subtotal || 0));
  // Reconcile grand total — honor explicit totalAmount if stored with an override, otherwise strict formula
  const formulaTotal = Math.max(0, subtotal + deliveryCharge - discount);
  const storedTotal = Number(order.totalAmount);
  const totalAmount =
    Number.isFinite(storedTotal) && storedTotal >= 0 && Math.abs(storedTotal - formulaTotal) > 0.5 && items.length === 0
      ? storedTotal
      : formulaTotal;

  // Compute paid and refunded from paymentRecords if present, else stored fields
  let paidAmount = 0;
  let refundedAmount = Math.max(0, Number(order.refundedAmount || 0));

  if (Array.isArray(order.paymentRecords) && order.paymentRecords.length > 0) {
    paidAmount = order.paymentRecords
      .filter((r) => r.type === 'payment')
      .reduce((s, r) => s + Math.max(0, Number(r.amount || 0)), 0);
    refundedAmount = order.paymentRecords
      .filter((r) => r.type === 'refund')
      .reduce((s, r) => s + Math.max(0, Number(r.amount || 0)), 0);
  } else if (order.paidAmount !== undefined && order.paidAmount !== null) {
    paidAmount = Math.max(0, Number(order.paidAmount || 0));
  } else if (order.paymentStatus === 'Paid') {
    paidAmount = totalAmount;
  } else {
    paidAmount = 0;
  }

  const canonicalStage = normalizeCanonicalStage(order.orderStatus);
  const khataLedgerEntry = (settings as any)?.courierKhataData?.orderLedgerMap?.[order.id];
  const isSettledInCourierKhata = Boolean(
    khataLedgerEntry?.codSettled || (order as any).codSettled || (order as any).courierSettled
  );

  // If marked courier_held and later settled in Courier Khata, auto-reflect settled/Paid!
  if (
    canonicalStage === 'Delivered' &&
    order.codCollectionState === 'courier_held' &&
    isSettledInCourierKhata &&
    paidAmount < totalAmount
  ) {
    paidAmount = totalAmount;
  }

  const netCollected = Math.max(0, paidAmount - refundedAmount);
  const rawRemaining = Math.max(0, totalAmount - paidAmount);

  let courierHeldAmount = 0;
  let customerDueAmount = rawRemaining;
  let codMoneyState: CodDeliveredMoneyState = 'pending';

  if (rawRemaining <= 0 && totalAmount > 0) {
    codMoneyState = 'paid';
    customerDueAmount = 0;
    courierHeldAmount = 0;
  } else if (
    canonicalStage === 'Delivered' &&
    order.codCollectionState === 'courier_held' &&
    !isSettledInCourierKhata
  ) {
    codMoneyState = 'courier_held';
    courierHeldAmount =
      typeof order.courierHeldAmount === 'number' && order.courierHeldAmount > 0
        ? Math.min(totalAmount, order.courierHeldAmount)
        : rawRemaining;
    customerDueAmount = 0;
  } else if (
    canonicalStage === 'Delivered' &&
    rawRemaining > 0
  ) {
    codMoneyState = 'customer_due';
    customerDueAmount = rawRemaining;
    courierHeldAmount = 0;
  } else {
    codMoneyState = 'pending';
    customerDueAmount = rawRemaining;
    courierHeldAmount = 0;
  }

  const dueAmount = codMoneyState === 'courier_held' ? 0 : rawRemaining;

  // R12: Independent Payment Status
  let paymentState: ReconciledPaymentState = 'Unpaid';
  if (paidAmount <= 0) {
    paymentState = 'Unpaid';
  } else if (rawRemaining <= 0 && totalAmount > 0) {
    paymentState = 'Paid';
  } else {
    paymentState = 'Partial';
  }

  // R13: Computed Refund Pending flag on Cancelled / Returned orders
  const isCancelledOrReturned = canonicalStage === 'Cancelled' || canonicalStage === 'Returned';
  const refundDueAmount = isCancelledOrReturned ? Math.max(0, paidAmount - refundedAmount) : 0;
  const refundPending = refundDueAmount > 0;

  return {
    subtotal,
    deliveryCharge,
    discount,
    totalAmount,
    paidAmount,
    refundedAmount,
    netCollected,
    dueAmount,
    courierHeldAmount,
    customerDueAmount,
    isSettledInCourierKhata,
    codMoneyState,
    paymentState,
    refundPending,
    refundDueAmount,
  };
}

export interface OrderProfitSnapshot {
  totalCost: number;
  sellingNet: number;
  grossMargin: number;
  marginPercent: number;
}

/**
 * Super Admin ONLY Profit Snapshot (Section 11).
 * Returns null if ANY item lacks a valid costPrice (never fakes/guesses missing cost).
 */
export function computeOrderProfitSnapshot(
  order: Order,
  products: Product[]
): OrderProfitSnapshot | null {
  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length === 0) return null;

  let totalCost = 0;
  for (const item of items) {
    const qty = Math.max(1, Number(item.quantity || 1));
    let unitCost = typeof item.costPrice === 'number' && item.costPrice > 0 ? item.costPrice : undefined;
    if (unitCost === undefined) {
      const matched = matchProductForOrderItem(products, item);
      if (matched && typeof matched.costPrice === 'number' && matched.costPrice > 0) {
        unitCost = matched.costPrice;
      }
    }
    if (unitCost === undefined || !Number.isFinite(unitCost) || unitCost <= 0) {
      return null;
    }
    totalCost += unitCost * qty;
  }

  const fin = computeOrderFinancials(order);
  const sellingNet = Math.max(0, fin.subtotal - fin.discount);
  const grossMargin = sellingNet - totalCost;
  const marginPercent = sellingNet > 0 ? (grossMargin / sellingNet) * 100 : 0;

  return {
    totalCost,
    sellingNet,
    grossMargin,
    marginPercent,
  };
}

// ============================================================================
// SMART INTELLIGENCE HELPERS (Sections 11 & 12)
// ============================================================================

export interface OrderAgeInfo {
  hoursInStage: number;
  labelBn: string;
  labelEn: string;
  severity: 'normal' | 'amber' | 'red';
  badgeClass: string;
}

/**
 * Computes Order Age chip (Section 12) — computed dynamically, never stored.
 * Escalates to amber >24h in Pending/Confirmed or On Hold, and red >48h.
 */
export function computeOrderAgeInfo(order: Order, nowMs: number = Date.now()): OrderAgeInfo {
  const stage = normalizeCanonicalStage(order.orderStatus);
  const timeline = Array.isArray(order.timeline) ? order.timeline : [];

  // Find latest timestamp where the order entered its current stage
  let enteredAtMs = new Date(order.createdAt || nowMs).getTime();
  for (let i = timeline.length - 1; i >= 0; i--) {
    const ev = timeline[i];
    if (ev?.timestamp && normalizeCanonicalStage(ev.status) === stage) {
      const parsed = new Date(ev.timestamp).getTime();
      if (!Number.isNaN(parsed)) {
        enteredAtMs = parsed;
        break;
      }
    }
  }
  if (Number.isNaN(enteredAtMs)) enteredAtMs = nowMs;

  const diffMs = Math.max(0, nowMs - enteredAtMs);
  const diffMins = Math.floor(diffMs / 60000);
  const hoursInStage = diffMs / 3600000;
  const days = Math.floor(hoursInStage / 24);
  const hours = Math.floor(hoursInStage % 24);

  let durationBn = '';
  let durationEn = '';
  if (diffMins < 60) {
    const m = Math.max(1, diffMins);
    durationBn = `${toBanglaDigits(m)} মিনিট`;
    durationEn = `${m}m`;
  } else if (days < 1) {
    durationBn = `${toBanglaDigits(Math.max(1, Math.floor(hoursInStage)))} ঘণ্টা`;
    durationEn = `${Math.max(1, Math.floor(hoursInStage))}h`;
  } else {
    durationBn = hours > 0 ? `${toBanglaDigits(days)} দিন ${toBanglaDigits(hours)} ঘণ্টা` : `${toBanglaDigits(days)} দিন`;
    durationEn = hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }

  const stageLabelBn = STAGE_META[stage].labelBn;
  const stageLabelEn = STAGE_META[stage].labelEn;

  const isEscalatable = stage === 'Pending' || stage === 'Confirmed' || stage === 'Hold';
  let severity: 'normal' | 'amber' | 'red' = 'normal';
  if (isEscalatable) {
    if (hoursInStage >= 48) {
      severity = 'red';
    } else if (hoursInStage >= 24 || stage === 'Hold') {
      severity = 'amber';
    }
  }

  const badgeClass =
    severity === 'red'
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : severity === 'amber'
      ? 'bg-amber-50 text-amber-800 border-amber-300'
      : 'bg-slate-100 text-slate-700 border-slate-200';

  return {
    hoursInStage,
    labelBn: `${stageLabelBn}-এ ${durationBn}`,
    labelEn: `${durationEn} in ${stageLabelEn}`,
    severity,
    badgeClass,
  };
}

export interface OrderListAgeDisplay {
  hoursOld: number;
  textBn: string;
  textEn: string;
  severity: 'normal' | 'amber' | 'red';
}

/**
 * Computes relative age for Orders List rows ("১ দিন ১৭ ঘণ্টা আগে" / "1d 17h ago")
 * and Pending/Hold escalation severity (amber >= 24h, red >= 48h).
 */
export function computeOrderListAgeDisplay(
  order: Order,
  nowMs: number = Date.now()
): OrderListAgeDisplay {
  const stage = normalizeCanonicalStage(order?.orderStatus);
  const createdMs = order?.createdAt ? new Date(order.createdAt).getTime() : NaN;
  const ageInfo = computeOrderAgeInfo(order, nowMs);

  const effectiveStartMs = Number.isFinite(createdMs) ? createdMs : nowMs;
  const diffMs = Math.max(0, nowMs - effectiveStartMs);
  const diffMins = Math.floor(diffMs / 60000);
  const hoursOld = diffMs / 3600000;
  const days = Math.floor(hoursOld / 24);
  const hours = Math.floor(hoursOld % 24);

  let textBn = '';
  let textEn = '';
  if (!Number.isFinite(createdMs)) {
    textBn = 'অজানা';
    textEn = 'Unknown';
  } else if (diffMins < 1) {
    textBn = 'এইমাত্র';
    textEn = 'Just now';
  } else if (diffMins < 60) {
    textBn = `${toBanglaDigits(diffMins)} মিনিট আগে`;
    textEn = `${diffMins}m ago`;
  } else if (days < 1) {
    const wholeHours = Math.max(1, Math.floor(hoursOld));
    textBn = `${toBanglaDigits(wholeHours)} ঘণ্টা আগে`;
    textEn = `${wholeHours}h ago`;
  } else {
    textBn =
      hours > 0
        ? `${toBanglaDigits(days)} দিন ${toBanglaDigits(hours)} ঘণ্টা আগে`
        : `${toBanglaDigits(days)} দিন আগে`;
    textEn = hours > 0 ? `${days}d ${hours}h ago` : `${days}d ago`;
  }

  // Pending escalation: > 6h yellow/amber badge, > 24h red "দেরি হচ্ছে" badge (Hold >= 24h red, else amber)
  let severity: 'normal' | 'amber' | 'red' = 'normal';
  if (stage === 'Pending') {
    if (hoursOld > 24) {
      severity = 'red';
    } else if (hoursOld > 6) {
      severity = 'amber';
    }
  } else if (stage === 'Hold') {
    const checkHours = Math.max(hoursOld, ageInfo.hoursInStage);
    if (checkHours > 24) {
      severity = 'red';
    } else {
      severity = 'amber';
    }
  }

  return {
    hoursOld,
    textBn,
    textEn,
    severity,
  };
}

export interface CompletenessIssue {
  key: 'phone' | 'address' | 'items' | 'delivery_charge' | 'name';
  sectionId: string;
  labelBn: string;
  labelEn: string;
}

/**
 * Completeness Check (Section 12): flags missing essential fields before confirmation/dispatch.
 */
export function computeOrderCompleteness(order: Order): CompletenessIssue[] {
  const issues: CompletenessIssue[] = [];
  const name = (order.deliveryName || order.customerName || '').trim();
  const phone = normalizeBDPhoneNumber(order.deliveryMobile || order.customerMobile || order.phone || '');
  const address = (order.fullAddress || order.deliveryAddress || order.address || '').trim();
  const items = Array.isArray(order.items) ? order.items : [];

  if (!name || name.toLowerCase() === 'guest') {
    issues.push({
      key: 'name',
      sectionId: 'order-section-customer',
      labelBn: 'কাস্টমারের নাম অনুপস্থিত',
      labelEn: 'Customer name missing',
    });
  }
  if (!phone || !isValidBDMobileNumber(phone)) {
    issues.push({
      key: 'phone',
      sectionId: 'order-section-customer',
      labelBn: 'সঠিক ১১ সংখ্যার মোবাইল নম্বর নেই',
      labelEn: 'Valid 11-digit phone number missing',
    });
  }
  if (address.length < 6) {
    issues.push({
      key: 'address',
      sectionId: 'order-section-customer',
      labelBn: 'পূর্ণাঙ্গ ডেলিভারি ঠিকানা অসম্পূর্ণ',
      labelEn: 'Complete delivery address missing',
    });
  }
  if (items.length === 0) {
    issues.push({
      key: 'items',
      sectionId: 'order-section-items',
      labelBn: 'কোনো পণ্য যোগ করা হয়নি',
      labelEn: 'No order items added',
    });
  }
  if (order.deliveryCharge === undefined || order.deliveryCharge === null || Number(order.deliveryCharge) < 0) {
    issues.push({
      key: 'delivery_charge',
      sectionId: 'order-section-items',
      labelBn: 'ডেলিভারি চার্জ নির্ধারিত নয়',
      labelEn: 'Delivery charge not set',
    });
  }

  return issues;
}

export interface OrderDuplicateMatchInfo {
  matchedOrder: Order;
  matchedOrderId: string;
  matchedProductName: string;
  diffMinutes: number;
  windowMinutes: number;
  reasonBn: string;
  reasonEn: string;
}

/**
 * Resolves the configured Order Protection duplicate-order time window (in minutes).
 * Defaults to 15 minutes when not explicitly set in settings.orderSecuritySettings.
 */
export function getDuplicateOrderWindowMinutes(
  settings?: { orderSecuritySettings?: { duplicateOrderBlockMinutes?: number } } | null
): number {
  const raw = Number(settings?.orderSecuritySettings?.duplicateOrderBlockMinutes);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 15;
}

function getOrderProductMatchKeys(order: Order): Array<{ key: string; label: string }> {
  const result: Array<{ key: string; label: string }> = [];
  const seen = new Set<string>();
  for (const item of order.items || []) {
    if (!item) continue;
    const label = String(item.productName || item.name || item.productId || item.id || '').trim();
    const idKey = String(item.productId || item.id || '').trim().toLowerCase();
    const nameKey = String(item.productName || item.name || '').trim().toLowerCase();
    if (idKey && !seen.has(`id:${idKey}`)) {
      seen.add(`id:${idKey}`);
      result.push({ key: `id:${idKey}`, label: label || idKey });
    }
    if (nameKey && !seen.has(`name:${nameKey}`)) {
      seen.add(`name:${nameKey}`);
      result.push({ key: `name:${nameKey}`, label: label || nameKey });
    }
  }
  return result;
}

/**
 * Unified Order Protection Duplicate Match:
 * Flags an order as duplicate ONLY when another non-cancelled/non-spam order has:
 *  1) the same normalized mobile number,
 *  2) at least one matching product (by productId or productName), AND
 *  3) timestamps within the configured duplicateOrderBlockMinutes window (default 15 min).
 * Returns structured match metadata explaining WHY the order was flagged.
 */
export function findDuplicateOrderMatch(
  order: Order,
  allOrders: Order[],
  settings?: { orderSecuritySettings?: { duplicateOrderBlockMinutes?: number } } | null
): OrderDuplicateMatchInfo | null {
  if (!order) return null;
  const myStage = normalizeCanonicalStage(order.orderStatus);
  const myRawStatus = String(order.orderStatus || '').toLowerCase().trim();
  if (myStage === 'Cancelled' || order.isFakeOrder || myRawStatus === 'spam' || myRawStatus === 'fake order') {
    return null;
  }

  const myPhone = normalizeBDPhoneNumber(order.deliveryMobile || order.customerMobile || order.phone || '');
  if (!myPhone || myPhone.length < 10) return null;

  const myTime = new Date(order.createdAt || '').getTime();
  if (!Number.isFinite(myTime)) return null;

  const myProducts = getOrderProductMatchKeys(order);
  if (myProducts.length === 0) return null;
  const myProductMap = new Map<string, string>(myProducts.map((p) => [p.key, p.label]));

  const windowMinutes = getDuplicateOrderWindowMinutes(settings);
  const windowMs = windowMinutes * 60 * 1000;

  let bestMatch: {
    other: Order;
    diffMs: number;
    matchedProductName: string;
  } | null = null;

  for (const other of allOrders || []) {
    if (!other || other.id === order.id) continue;
    const otherStage = normalizeCanonicalStage(other.orderStatus);
    const otherRawStatus = String(other.orderStatus || '').toLowerCase().trim();
    if (
      otherStage === 'Cancelled' ||
      other.isFakeOrder ||
      otherRawStatus === 'spam' ||
      otherRawStatus === 'fake order'
    ) {
      continue;
    }

    const otherPhone = normalizeBDPhoneNumber(other.deliveryMobile || other.customerMobile || other.phone || '');
    if (otherPhone !== myPhone) continue;

    const otherTime = new Date(other.createdAt || '').getTime();
    if (!Number.isFinite(otherTime)) continue;

    const diffMs = Math.abs(myTime - otherTime);
    if (diffMs > windowMs) continue;

    const otherProducts = getOrderProductMatchKeys(other);
    const matchedEntry = otherProducts.find((p) => myProductMap.has(p.key));
    if (!matchedEntry) continue;

    if (!bestMatch || diffMs < bestMatch.diffMs) {
      bestMatch = {
        other,
        diffMs,
        matchedProductName: myProductMap.get(matchedEntry.key) || matchedEntry.label,
      };
    }
  }

  if (!bestMatch) return null;

  const diffMinutes = Math.max(0, Math.round(bestMatch.diffMs / 60000));
  const matchedOrderId = bestMatch.other.siteOrderNumber || bestMatch.other.id;
  const timeGapBn =
    diffMinutes < 1
      ? '১ মিনিটের কম'
      : `${toBanglaDigits(diffMinutes)} মিনিট`;
  const timeGapEn =
    diffMinutes < 1
      ? '< 1 min'
      : `${diffMinutes} ${diffMinutes === 1 ? 'min' : 'mins'}`;

  return {
    matchedOrder: bestMatch.other,
    matchedOrderId,
    matchedProductName: bestMatch.matchedProductName,
    diffMinutes,
    windowMinutes,
    reasonBn: `ডুপ্লিকেট: একই নম্বর + একই পণ্য (${bestMatch.matchedProductName}) — #${matchedOrderId} এর সাথে ${timeGapBn} ব্যবধানে (সীমা: ${toBanglaDigits(windowMinutes)} মিনিট)`,
    reasonEn: `Duplicate: same phone + same product (${bestMatch.matchedProductName}) as #${matchedOrderId}, ${timeGapEn} apart (window: ${windowMinutes}m)`,
  };
}

/**
 * Duplicate-Order Warning (Section 11):
 * Uses the unified Order Protection duplicate rule (same mobile + same product within configured window).
 */
export function findDuplicateOrderWarning(
  order: Order,
  allOrders: Order[],
  settings?: { orderSecuritySettings?: { duplicateOrderBlockMinutes?: number } } | null
): Order | null {
  return findDuplicateOrderMatch(order, allOrders, settings)?.matchedOrder || null;
}

/**
 * Customer's Other Orders (Section 11): matches by normalized phone number.
 */
export function getCustomerOtherOrders(order: Order, allOrders: Order[]): Order[] {
  const myPhone = normalizeBDPhoneNumber(order.deliveryMobile || order.customerMobile || order.phone || '');
  if (!myPhone || myPhone.length < 10) return [];

  return allOrders
    .filter((other) => {
      if (!other || other.id === order.id) return false;
      const otherPhone = normalizeBDPhoneNumber(other.deliveryMobile || other.customerMobile || other.phone || '');
      return otherPhone === myPhone;
    })
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
}

/**
 * Duplicate Transaction ID Warning (Section 12):
 * Scans all other orders' top-level transactionId AND paymentRecords[].transactionId.
 */
export function findDuplicateTransactionOrder(
  trxId: string,
  currentOrderId: string,
  allOrders: Order[]
): Order | null {
  const normalized = trxId.trim().toLowerCase();
  if (normalized.length < 4) return null;

  for (const ord of allOrders) {
    if (!ord || ord.id === currentOrderId) continue;
    if ((ord.transactionId || '').trim().toLowerCase() === normalized) {
      return ord;
    }
    if (Array.isArray(ord.paymentRecords)) {
      const hit = ord.paymentRecords.some(
        (r) => (r.transactionId || '').trim().toLowerCase() === normalized
      );
      if (hit) return ord;
    }
  }
  return null;
}

// ============================================================================
// ONE-TAP COPY FORMATTERS (Sections 11 & 12)
// ============================================================================

export function buildWhatsAppCustomerSummary(order: Order, isBn: boolean = true): string {
  const fin = computeOrderFinancials(order);
  const itemsText = (order.items || [])
    .map((item, i) => {
      const variant = [item.selectedColor, item.selectedSize, item.variant]
        .filter(Boolean)
        .join(' / ');
      const qty = isBn ? toBanglaDigits(item.quantity) : String(item.quantity);
      return `${isBn ? toBanglaDigits(i + 1) : i + 1}. ${item.productName}${variant ? ` (${variant})` : ''} × ${qty} — ${formatMoney(item.price * item.quantity, isBn)}`;
    })
    .join('\n');

  if (isBn) {
    return [
      `আসসালামু আলাইকুম ${order.deliveryName || order.customerName},`,
      `KenaX BD-এ আপনার অর্ডার #${order.id} এর বিবরণ:`,
      itemsText,
      `ডেলিভারি চার্জ: ${formatMoney(fin.deliveryCharge, true)}`,
      fin.discount > 0 ? `ডিসকাউন্ট: -${formatMoney(fin.discount, true)}` : null,
      `সর্বমোট: ${formatMoney(fin.totalAmount, true)}`,
      fin.paidAmount > 0 ? `অগ্রিম পরিশোধিত: ${formatMoney(fin.paidAmount, true)}` : null,
      `বকেয়া (COD): ${formatMoney(fin.dueAmount, true)}`,
      `ঠিকানা: ${order.fullAddress || order.deliveryAddress || '—'}${order.district ? `, ${order.district}` : ''}`,
      order.trackingNumber ? `ট্র্যাকিং আইডি: ${order.trackingNumber}${order.courierName ? ` (${order.courierName})` : ''}` : null,
      `ধন্যবাদ!`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `Hello ${order.deliveryName || order.customerName},`,
    `Order #${order.id} Summary — KenaX BD:`,
    itemsText,
    `Delivery Charge: ${formatMoney(fin.deliveryCharge, false)}`,
    fin.discount > 0 ? `Discount: -${formatMoney(fin.discount, false)}` : null,
    `Total: ${formatMoney(fin.totalAmount, false)}`,
    fin.paidAmount > 0 ? `Paid: ${formatMoney(fin.paidAmount, false)}` : null,
    `Due (COD): ${formatMoney(fin.dueAmount, false)}`,
    `Address: ${order.fullAddress || order.deliveryAddress || '—'}${order.district ? `, ${order.district}` : ''}`,
    order.trackingNumber ? `Tracking: ${order.trackingNumber}${order.courierName ? ` (${order.courierName})` : ''}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildCourierHandoverText(order: Order): string {
  const fin = computeOrderFinancials(order);
  const phone = normalizeBDPhoneNumber(order.deliveryMobile || order.customerMobile || order.phone || '') || order.customerMobile || '—';
  const addressParts = [order.fullAddress || order.deliveryAddress, order.upazila, order.district, order.division]
    .filter((v, idx, arr) => v && v.trim() && arr.indexOf(v) === idx)
    .join(', ');
  return [
    `Order: #${order.id}`,
    `Name: ${order.deliveryName || order.customerName || '—'}`,
    `Phone: ${phone}`,
    `Address: ${addressParts || '—'}`,
    `COD / Due: ৳${Math.round(fin.dueAmount)}`,
    order.deliveryInstructions ? `Note: ${order.deliveryInstructions}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

// ============================================================================
// EDIT MODE STOCK CHECK + DIFF BUILDER (Section 9)
// ============================================================================

export interface EditStockWarning {
  productId: string;
  productName: string;
  requestedDelta: number;
  availableStock: number;
}

export function checkEditItemsStockWarnings(
  prevItems: OrderItem[],
  nextItems: OrderItem[],
  products: Product[],
  allOrders: Order[],
  currentOrderId?: string
): EditStockWarning[] {
  const prevQtyByProduct = new Map<string, number>();
  for (const item of prevItems) {
    const matched = matchProductForOrderItem(products, item);
    if (!matched) continue;
    prevQtyByProduct.set(matched.id, (prevQtyByProduct.get(matched.id) || 0) + Math.max(1, Number(item.quantity || 1)));
  }

  const nextQtyByProduct = new Map<string, number>();
  for (const item of nextItems) {
    const matched = matchProductForOrderItem(products, item);
    if (!matched) continue;
    nextQtyByProduct.set(matched.id, (nextQtyByProduct.get(matched.id) || 0) + Math.max(1, Number(item.quantity || 1)));
  }

  // Compute reserved stock across OTHER active orders
  const reservedOther = new Map<string, number>();
  for (const o of allOrders) {
    if (!o || o.id === currentOrderId) continue;
    const st = normalizeCanonicalStage(o.orderStatus);
    if (st === 'Delivered' || st === 'Cancelled' || st === 'Returned') continue;
    for (const item of o.items || []) {
      const matched = matchProductForOrderItem(products, item);
      if (!matched) continue;
      reservedOther.set(matched.id, (reservedOther.get(matched.id) || 0) + Math.max(1, Number(item.quantity || 1)));
    }
  }

  const warnings: EditStockWarning[] = [];
  for (const [prodId, nextQty] of nextQtyByProduct.entries()) {
    const prevQty = prevQtyByProduct.get(prodId) || 0;
    const delta = nextQty - prevQty;
    if (delta <= 0) continue;
    const product = products.find((p) => p.id === prodId);
    if (!product) continue;
    const physical = getEffectivePhysicalStock(product);
    const available = Math.max(0, physical - (reservedOther.get(prodId) || 0) - prevQty);
    if (delta > available) {
      warnings.push({
        productId: prodId,
        productName: product.name,
        requestedDelta: delta,
        availableStock: available,
      });
    }
  }

  return warnings;
}

export function maskPhoneForTimeline(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  let norm = digits;
  if (norm.startsWith('880') && norm.length === 13) norm = '0' + norm.slice(3);
  if (norm.length >= 6) {
    return `${norm.slice(0, 3)}••••••${norm.slice(-2)}`;
  }
  return norm ? '•••' : '—';
}

export function buildOrderEditDiffSummary(prev: Order, next: Partial<Order>): string[] {
  const diffs: string[] = [];
  const cmp = (label: string, a: unknown, b: unknown, isPhone = false) => {
    const sa = String(a ?? '').trim();
    const sb = String(b ?? '').trim();
    if (b !== undefined && sa !== sb) {
      const dispA = isPhone ? maskPhoneForTimeline(sa) : sa || '—';
      const dispB = isPhone ? maskPhoneForTimeline(sb) : sb || '—';
      diffs.push(`${label}: "${dispA}" → "${dispB}"`);
    }
  };

  cmp('নাম', prev.customerName, next.customerName);
  cmp('ফোন', prev.customerMobile, next.customerMobile, true);
  cmp('ইমেইল', prev.customerEmail, next.customerEmail);
  cmp('ঠিকানা', prev.fullAddress, next.fullAddress);
  cmp('জেলা', prev.district, next.district);
  cmp('বিভাগ', prev.division, next.division);
  cmp('পেমেন্ট মাধ্যম', prev.paymentMethod, next.paymentMethod);
  cmp('কাস্টমার নোট', prev.deliveryInstructions || prev.customerNotes, next.deliveryInstructions);

  if (next.deliveryCharge !== undefined && Number(next.deliveryCharge) !== Number(prev.deliveryCharge || 0)) {
    diffs.push(`ডেলিভারি চার্জ: ৳${prev.deliveryCharge || 0} → ৳${next.deliveryCharge}`);
  }
  if (next.discount !== undefined && Number(next.discount) !== Number(prev.discount || 0)) {
    diffs.push(`ডিসকাউন্ট: ৳${prev.discount || 0} → ৳${next.discount}`);
  }
  if (next.totalAmount !== undefined && Number(next.totalAmount) !== Number(prev.totalAmount || 0)) {
    diffs.push(`সর্বমোট: ৳${prev.totalAmount || 0} → ৳${next.totalAmount}`);
  }
  if (next.orderSourceChannel && next.orderSourceChannel !== prev.orderSourceChannel) {
    diffs.push(`সোর্স: ${prev.orderSourceChannel || 'manual'} → ${next.orderSourceChannel}`);
  }

  if (Array.isArray(next.items)) {
    const prevSig = (prev.items || []).map((i) => `${i.productName}×${i.quantity}`).join(', ');
    const nextSig = next.items.map((i) => `${i.productName}×${i.quantity}`).join(', ');
    if (prevSig !== nextSig) {
      diffs.push(`পণ্য তালিকা: [${prevSig || 'খালি'}] → [${nextSig || 'খালি'}]`);
    }
  }

  return diffs;
}

// ============================================================================
// MANUAL ORDER SOURCE CHANNELS (Section 10)
// ============================================================================

export interface ManualSourceOption {
  id: ManualOrderSourceChannel;
  labelBn: string;
  labelEn: string;
  badgeClass: string;
}

export const MANUAL_ORDER_SOURCE_OPTIONS: ManualSourceOption[] = [
  { id: 'whatsapp', labelBn: 'হোয়াটসঅ্যাপ', labelEn: 'WhatsApp', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { id: 'messenger', labelBn: 'মেসেঞ্জার', labelEn: 'Messenger', badgeClass: 'bg-sky-50 text-sky-800 border-sky-200' },
  { id: 'facebook', labelBn: 'ফেসবুক', labelEn: 'Facebook', badgeClass: 'bg-blue-50 text-blue-800 border-blue-200' },
  { id: 'phone_call', labelBn: 'ফোন কল', labelEn: 'Phone Call', badgeClass: 'bg-teal-50 text-[#0F766E] border-teal-200' },
  { id: 'website', labelBn: 'ওয়েবসাইট', labelEn: 'Website', badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { id: 'walk_in', labelBn: 'শপ / ওয়াক-ইন', labelEn: 'Walk-in / Shop', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  { id: 'other', labelBn: 'অন্যান্য', labelEn: 'Other', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
];

export function isManualOrder(order?: Order | null): boolean {
  if (!order) return false;
  const src = String(order.orderSource || '').toLowerCase();
  return src === 'manual' || Boolean(order.orderSourceChannel);
}

export function resolveOrderSourceDisplay(order: Order, isBn: boolean): {
  channelKey: string;
  label: string;
  badgeClass: string;
} {
  if (order.orderSourceChannel) {
    const found = MANUAL_ORDER_SOURCE_OPTIONS.find((o) => o.id === order.orderSourceChannel);
    if (found) {
      const customSuffix =
        order.orderSourceChannel === 'other' && order.orderSourceCustomText?.trim()
          ? ` (${order.orderSourceCustomText.trim()})`
          : '';
      return {
        channelKey: found.id,
        label: `${isBn ? found.labelBn : found.labelEn}${customSuffix}`,
        badgeClass: found.badgeClass,
      };
    }
  }

  const ordSrc = String(order.orderSource || '').toLowerCase();
  const src = String(order.source || order.channel || '').toLowerCase();

  if (ordSrc.includes('landing') || src.includes('landing') || order.landingPageSlug || order.landingPageId || order.isLandingPageOrder) {
    const lpLabel = order.landingPageName?.trim();
    return {
      channelKey: 'landing_page',
      label: lpLabel
        ? isBn
          ? `ল্যান্ডিং পেজ: ${lpLabel}`
          : `Landing Page: ${lpLabel}`
        : isBn
        ? 'ল্যান্ডিং পেজ'
        : 'Landing Page',
      badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
    };
  }
  if (ordSrc === 'chatbot' || order.isAiBotOrder) {
    return {
      channelKey: 'chatbot',
      label: isBn ? 'চ্যাটবট' : 'Chatbot',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  if (ordSrc === 'manual') {
    return {
      channelKey: 'manual',
      label: isBn ? 'ম্যানুয়াল অর্ডার' : 'Manual Order',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    };
  }
  return {
    channelKey: 'website',
    label: isBn ? 'ওয়েবসাইট স্টোর' : 'Website Store',
    badgeClass: 'bg-teal-50 text-[#0F766E] border-teal-200',
  };
}

/**
 * Creates a standardized OrderTimelineEvent with staff attribution & timestamp.
 */
export function createTimelineEvent(params: {
  status: OrderStatus;
  eventType: NonNullable<OrderTimelineEvent['eventType']>;
  note?: string;
  staffName: string;
  staffId?: string;
  staffRole?: string;
  isCorrection?: boolean;
  fromStatus?: string;
  toStatus?: string;
  amount?: number;
  diffSummary?: string;
  timestamp?: string;
}): OrderTimelineEvent {
  return {
    id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    status: params.status,
    timestamp: params.timestamp || new Date().toISOString(),
    note: params.note,
    updatedBy: params.staffName,
    staffId: params.staffId,
    staffRole: params.staffRole,
    eventType: params.eventType,
    isCorrection: params.isCorrection,
    fromStatus: params.fromStatus,
    toStatus: params.toStatus,
    amount: params.amount,
    diffSummary: params.diffSummary,
  };
}
