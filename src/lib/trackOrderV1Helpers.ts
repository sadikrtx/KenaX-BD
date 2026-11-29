import type { Order } from '../types';

export type TrackingStepKey = 'ordered' | 'confirmed' | 'shipped' | 'delivered';

export interface TrackingStepDef {
  key: TrackingStepKey;
  labelBn: string;
}

export const TRACKING_STEPS_V1: TrackingStepDef[] = [
  { key: 'ordered', labelBn: 'অর্ডার করা হয়েছে' },
  { key: 'confirmed', labelBn: 'নিশ্চিত করা হয়েছে' },
  { key: 'shipped', labelBn: 'কুরিয়ারে পাঠানো হয়েছে' },
  { key: 'delivered', labelBn: 'ডেলিভারি সম্পন্ন' },
];

export type SpecialTrackingState =
  | { kind: 'cancelled'; messageBn: string }
  | { kind: 'delivery_failed'; messageBn: string }
  | { kind: 'returned'; messageBn: string };

export interface ResolvedTrackingProgress {
  specialState: SpecialTrackingState | null;
  /** 0 = ordered, 1 = confirmed, 2 = shipped, 3 = delivered */
  currentStepIndex: number;
  /** True when the final step (ডেলিভারি সম্পন্ন) is reached */
  isCompleted: boolean;
  /** Real ISO/date string per step key, ONLY when present on actual order data */
  stepTimestamps: Partial<Record<TrackingStepKey, string>>;
}

export const LAST_TRACKED_STORAGE_KEY = 'kenax_last_tracked_order';

export interface LastTrackedOrderRef {
  id: string;
  status?: string;
  updatedAt?: string;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function normalizeStatusToken(raw: string | undefined | null): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function isValidTimestamp(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  const parsed = new Date(trimmed);
  return !Number.isNaN(parsed.getTime());
}

function mapStatusToStepKey(statusRaw: string): TrackingStepKey | null {
  const s = normalizeStatusToken(statusRaw);
  if (!s) return null;
  if (s === 'delivered' || s === 'completed' || s === 'complete') return 'delivered';
  if (
    s === 'shipped' ||
    s === 'out for delivery' ||
    s === 'in transit' ||
    s === 'picked up' ||
    s === 'dispatched' ||
    s === 'courier handed over' ||
    s === 'handed to courier' ||
    s === 'in courier'
  ) {
    return 'shipped';
  }
  if (
    s === 'confirmed' ||
    s === 'processing' ||
    s === 'packed' ||
    s === 'ready to ship' ||
    s === 'ready for courier'
  ) {
    return 'confirmed';
  }
  if (
    s === 'pending' ||
    s === 'payment verification' ||
    s === 'unconfirmed' ||
    s === 'placed' ||
    s === 'new' ||
    s === 'created'
  ) {
    return 'ordered';
  }
  return null;
}

/**
 * Resolves the order's current 4-step progress or special state,
 * extracting ONLY real dates already stored on the order (never inventing dates).
 */
export function resolveOrderTrackingProgress(order: Order): ResolvedTrackingProgress {
  const anyOrder = order as any;
  const rawStatus = String(order.orderStatus || order.status || '').trim();
  const s = normalizeStatusToken(rawStatus);
  const courierRaw = normalizeStatusToken(
    anyOrder.courierStatus || anyOrder.deliveryStatus || anyOrder.steadfastStatus || ''
  );

  let specialState: SpecialTrackingState | null = null;

  if (
    s === 'cancelled' ||
    s === 'canceled' ||
    s === 'rejected' ||
    s === 'fake order' ||
    s === 'fake'
  ) {
    specialState = {
      kind: 'cancelled',
      messageBn: 'এই অর্ডারটি বাতিল করা হয়েছে',
    };
  } else if (
    s === 'returned' ||
    s === 'return' ||
    s === 'partial returned' ||
    s === 'partial return'
  ) {
    specialState = {
      kind: 'returned',
      messageBn: 'এই অর্ডারটি ফেরত এসেছে',
    };
  } else if (
    s === 'delivery failed' ||
    s === 'failed delivery' ||
    s === 'delivery attempt failed' ||
    s === 'failed' ||
    s === 'on hold' ||
    s === 'hold' ||
    courierRaw === 'delivery failed' ||
    courierRaw === 'failed delivery' ||
    courierRaw === 'delivery attempt failed'
  ) {
    specialState = {
      kind: 'delivery_failed',
      messageBn: 'ডেলিভারি চেষ্টা ব্যর্থ হয়েছে — আমরা আবার চেষ্টা করছি / আপনার সঙ্গে যোগাযোগ করা হবে',
    };
  }

  let currentStepIndex = 0;
  let isCompleted = false;

  const mappedStep = mapStatusToStepKey(rawStatus);
  if (mappedStep === 'delivered') {
    currentStepIndex = 3;
    isCompleted = true;
  } else if (mappedStep === 'shipped') {
    currentStepIndex = 2;
  } else if (mappedStep === 'confirmed') {
    currentStepIndex = 1;
  } else {
    currentStepIndex = 0;
  }

  // Extract ONLY real stored timestamps — never synthesize or invent dates.
  const stepTimestamps: Partial<Record<TrackingStepKey, string>> = {};

  const orderedTs =
    (isValidTimestamp(order.createdAt) && order.createdAt) ||
    (isValidTimestamp(order.orderDate) && order.orderDate) ||
    undefined;
  if (orderedTs) {
    stepTimestamps.ordered = orderedTs;
  }

  if (isValidTimestamp(anyOrder.confirmedAt)) {
    stepTimestamps.confirmed = anyOrder.confirmedAt;
  }
  if (isValidTimestamp(anyOrder.shippedAt) || isValidTimestamp(anyOrder.courierBookedAt)) {
    stepTimestamps.shipped = anyOrder.shippedAt || anyOrder.courierBookedAt;
  }
  if (isValidTimestamp(anyOrder.deliveredAt)) {
    stepTimestamps.delivered = anyOrder.deliveredAt;
  }

  // Inspect real timeline / statusHistory arrays if present on order
  const historyArrays: any[] = [];
  if (Array.isArray(anyOrder.statusHistory)) historyArrays.push(...anyOrder.statusHistory);
  if (Array.isArray(anyOrder.timeline)) historyArrays.push(...anyOrder.timeline);

  for (const entry of historyArrays) {
    if (!entry || typeof entry !== 'object') continue;
    const entryStatus = entry.status || entry.orderStatus || entry.step || entry.label || '';
    const entryTime = entry.timestamp || entry.at || entry.date || entry.createdAt || entry.updatedAt;
    if (!isValidTimestamp(entryTime)) continue;
    const key = mapStatusToStepKey(String(entryStatus));
    if (key && !stepTimestamps[key]) {
      stepTimestamps[key] = entryTime;
    }
  }

  // If current step is beyond ordered and no dedicated timestamp exists,
  // use order.updatedAt ONLY for the exact current step when updatedAt differs from createdAt
  const currentKey = TRACKING_STEPS_V1[currentStepIndex]?.key;
  if (
    !specialState &&
    currentKey &&
    currentKey !== 'ordered' &&
    !stepTimestamps[currentKey] &&
    isValidTimestamp(order.updatedAt) &&
    order.updatedAt !== orderedTs
  ) {
    stepTimestamps[currentKey] = order.updatedAt;
  }

  return {
    specialState,
    currentStepIndex,
    isCompleted,
    stepTimestamps,
  };
}

export function formatRealBanglaDateTime(iso?: string): string {
  if (!iso || !isValidTimestamp(iso)) return '';
  try {
    return new Date(iso).toLocaleString('bn-BD', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function formatRealBanglaDateOnly(iso?: string): string {
  if (!iso || !isValidTimestamp(iso)) return '';
  try {
    return new Date(iso).toLocaleDateString('bn-BD', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export function readLastTrackedOrder(): LastTrackedOrderRef | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(LAST_TRACKED_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.id === 'string' && parsed.id.trim()) {
      const sanitized: LastTrackedOrderRef = {
        id: parsed.id.trim().toUpperCase(),
        status: typeof parsed.status === 'string' ? parsed.status : undefined,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
      };
      // Scrub legacy stored phone number immediately from localStorage if present
      if ('phone' in parsed) {
        try {
          window.localStorage.setItem(LAST_TRACKED_STORAGE_KEY, JSON.stringify(sanitized));
        } catch {}
      }
      return sanitized;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastTrackedOrder(ref: LastTrackedOrderRef): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const id = String(ref.id || '').trim().toUpperCase();
  if (!id) return;
  const sanitized: LastTrackedOrderRef = {
    id,
    status: ref.status ? String(ref.status) : undefined,
    updatedAt: ref.updatedAt ? String(ref.updatedAt) : undefined,
  };
  try {
    window.localStorage.setItem(LAST_TRACKED_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage quota errors
  }
}

export function extractOrderCourierTracking(order: Order): {
  courierName: string;
  trackingCode: string;
} {
  const anyOrder = order as any;
  const courierName = String(
    order.courierName || anyOrder.courierPartner || anyOrder.courier || ''
  ).trim();
  const trackingCode = String(
    order.trackingNumber ||
      anyOrder.courierTrackingId ||
      anyOrder.courierTrackingCode ||
      anyOrder.consignmentId ||
      ''
  ).trim();
  return { courierName, trackingCode };
}
