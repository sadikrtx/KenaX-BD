export type OrderProtectionAction =
  | 'warning_popup'
  | 'advance_delivery'
  | 'advance_full'
  | 'block_order';

export type OrderProtectionStrikeEvent =
  | 'failed_order'
  | 'invalid_attempts'
  | 'fraud_history'
  | 'same_ip_velocity'
  | 'same_phone_velocity'
  | 'gibberish_pattern';

export interface OrderProtectionRule {
  id: string;
  name: string;
  enabled: boolean;
  strikeEvents: OrderProtectionStrikeEvent[];
  strikeThreshold: number;
  windowDays: number;
  windowHours?: number;
  fraudReturnRateThreshold?: number;
  action: OrderProtectionAction;
  popupTitle: string;
  popupMessage: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderProtectionSettings {
  strikeExpiryDays: number;
  invalidAttemptWindowMinutes: number;
}

export interface OrderProtectionOverride {
  phone: string;
  whitelisted?: boolean;
  whitelistedAt?: string;
  whitelistedBy?: string;
  forgivenAt?: string;
  forgivenBy?: string;
  manualAction?: OrderProtectionAction | null;
  manualReason?: string;
  manualSetAt?: string;
  manualSetBy?: string;
  updatedAt: string;
}

export interface OrderProtectionInvalidSignal {
  id: string;
  phone?: string;
  rawPhone?: string;
  deviceId?: string;
  deviceHash?: string;
  reason: 'invalid_phone' | 'invalid_address' | 'both';
  createdAt: string;
}

export interface OrderProtectionDeviceLink {
  deviceKey: string;
  phones: string[];
  lastSeenAt: string;
}

export interface OrderProtectionState {
  rules: OrderProtectionRule[];
  starterRulesSeeded?: boolean;
  settings: OrderProtectionSettings;
  overrides: Record<string, OrderProtectionOverride>;
  invalidSignals: OrderProtectionInvalidSignal[];
  deviceLinks: Record<string, OrderProtectionDeviceLink>;
  updatedAt: string;
}

export interface FraudSignalSummary {
  totalParcels: number;
  deliveredParcels: number;
  cancelledParcels: number;
  returnRate: number;
  successRate: number;
  checkedAt?: string;
}

export interface OrderProtectionEvaluation {
  restricted: boolean;
  bypassReason?: 'test_order' | 'whitelisted' | 'none';
  phone: string;
  matchedBy: 'phone' | 'device' | 'manual' | 'none';
  matchedSourcePhone?: string;
  action: OrderProtectionAction | null;
  ruleId?: string;
  ruleName?: string;
  popupTitle: string;
  popupMessage: string;
  strikeCount: number;
  breakdown: {
    failedOrders: number;
    invalidAttempts: number;
    fraudHistoryStrikes: number;
    fraudReturnRate: number | null;
  };
  lastEventAt?: string | null;
  lastDeliveredAt?: string | null;
  forgivenAt?: string | null;
  isManual?: boolean;
}

export interface FlaggedCustomerRow {
  phone: string;
  strikeCount: number;
  breakdown: {
    failedOrders: number;
    invalidAttempts: number;
    fraudHistoryStrikes: number;
    fraudReturnRate: number | null;
  };
  action: OrderProtectionAction;
  ruleId?: string;
  ruleName: string;
  source: 'rule' | 'manual';
  manualReason?: string;
  lastEventAt: string | null;
  linkedDeviceCount: number;
}

export const ACTION_PRIORITY: Record<OrderProtectionAction, number> = {
  warning_popup: 1,
  advance_delivery: 2,
  advance_full: 3,
  block_order: 4,
};

export const ACTION_LABELS_BN: Record<OrderProtectionAction, string> = {
  warning_popup: 'সতর্ক পপআপ',
  advance_delivery: 'COD বন্ধ, ডেলিভারি চার্জ অগ্রিম',
  advance_full: 'COD বন্ধ, সম্পূর্ণ অগ্রিম পেমেন্ট',
  block_order: 'অর্ডার বন্ধ',
};

export const STRIKE_EVENT_LABELS_BN: Record<OrderProtectionStrikeEvent, string> = {
  failed_order: 'ফেক / বাতিল / রিটার্ন হওয়া অর্ডার',
  invalid_attempts: 'ভুল ফোন নম্বর বা অসম্পূর্ণ ঠিকানায় বারবার চেষ্টা',
  fraud_history: 'ফ্রড চেকারে অতিরিক্ত রিটার্ন হিস্টোরি',
  same_ip_velocity: 'একই IP থেকে নির্দিষ্ট সময়ে একাধিক অর্ডার',
  same_phone_velocity: 'একই ফোন নম্বর থেকে নির্দিষ্ট সময়ে একাধিক অর্ডার',
  gibberish_pattern: 'নাম বা ঠিকানায় অসংলগ্ন/গিবরিশ প্যাটার্ন',
};

export const DEFAULT_ORDER_PROTECTION_TEXTS: Record<
  OrderProtectionAction,
  { title: string; message: string }
> = {
  warning_popup: {
    title: 'অর্ডার নিশ্চিত করার আগে একটু যাচাই করুন',
    message:
      'দুঃখিত, আপনার আগের কিছু অর্ডার ডেলিভারি সম্পন্ন করা যায়নি। এই অর্ডারটি সঠিকভাবে পৌঁছাতে আপনার ফোন নম্বর ও সম্পূর্ণ ঠিকানা ঠিক আছে কিনা যাচাই করে নিশ্চিত করুন। কোনো সাহায্যের জন্য আমাদের সাথে যোগাযোগ করতে পারেন।',
  },
  advance_delivery: {
    title: 'ডেলিভারি চার্জ অগ্রিম পরিশোধ প্রয়োজন',
    message:
      'দুঃখিত, আগের অর্ডারগুলো সম্পন্ন না হওয়ায় এই অর্ডারের জন্য ক্যাশ অন ডেলিভারি সাময়িকভাবে বন্ধ রাখা হয়েছে। অর্ডারটি নিশ্চিত করতে অনুগ্রহ করে শুধুমাত্র ডেলিভারি চার্জটি নিচের বিকাশ বা নগদ নম্বরে অগ্রিম পাঠিয়ে ট্রানজেকশন আইডি দিন। কোনো প্রশ্ন থাকলে আমাদের সাথে যোগাযোগ করুন।',
  },
  advance_full: {
    title: 'সম্পূর্ণ মূল্য অগ্রিম পরিশোধ প্রয়োজন',
    message:
      'দুঃখিত, আগের অর্ডারগুলো সম্পন্ন না হওয়ায় এই অর্ডারের জন্য ক্যাশ অন ডেলিভারি সাময়িকভাবে বন্ধ রাখা হয়েছে। অর্ডারটি নিশ্চিত করতে অনুগ্রহ করে সম্পূর্ণ মূল্য নিচের বিকাশ বা নগদ নম্বরে অগ্রিম পরিশোধ করে ট্রানজেকশন আইডি দিন। কোনো সাহায্যের জন্য আমাদের সাথে যোগাযোগ করুন।',
  },
  block_order: {
    title: 'অনলাইন অর্ডার সাময়িকভাবে স্থগিত রয়েছে',
    message:
      'দুঃখিত, আগের কিছু অর্ডার সম্পন্ন না হওয়ায় এই নম্বর থেকে সরাসরি অনলাইন অর্ডার এখন নেওয়া যাচ্ছে না। অর্ডার করতে বা বিষয়টি সমাধান করতে অনুগ্রহ করে নিচের যেকোনো মাধ্যমে সরাসরি আমাদের সাথে যোগাযোগ করুন।',
  },
};

export const DEFAULT_ORDER_PROTECTION_SETTINGS: OrderProtectionSettings = {
  strikeExpiryDays: 90,
  invalidAttemptWindowMinutes: 60,
};

export function buildStarterOrderProtectionRules(
  nowIso = new Date().toISOString()
): OrderProtectionRule[] {
  return [
    {
      id: 'starter_ip_velocity',
      name: 'একই IP থেকে ১ ঘণ্টায় ৩+ অর্ডার (ফ্ল্যাগ)',
      enabled: true,
      strikeEvents: ['same_ip_velocity'],
      strikeThreshold: 3,
      windowDays: 1,
      windowHours: 1,
      fraudReturnRateThreshold: 40,
      action: 'warning_popup',
      popupTitle: DEFAULT_ORDER_PROTECTION_TEXTS.warning_popup.title,
      popupMessage: DEFAULT_ORDER_PROTECTION_TEXTS.warning_popup.message,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'starter_phone_velocity',
      name: 'একই ফোন থেকে ২৪ ঘণ্টায় ৩+ অর্ডার (ফ্ল্যাগ)',
      enabled: true,
      strikeEvents: ['same_phone_velocity'],
      strikeThreshold: 3,
      windowDays: 1,
      windowHours: 24,
      fraudReturnRateThreshold: 40,
      action: 'warning_popup',
      popupTitle: DEFAULT_ORDER_PROTECTION_TEXTS.warning_popup.title,
      popupMessage: DEFAULT_ORDER_PROTECTION_TEXTS.warning_popup.message,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'starter_gibberish_pattern',
      name: 'নাম বা ঠিকানায় অসংলগ্ন/গিবরিশ প্যাটার্ন (ফ্ল্যাগ)',
      enabled: true,
      strikeEvents: ['gibberish_pattern'],
      strikeThreshold: 1,
      windowDays: 30,
      fraudReturnRateThreshold: 40,
      action: 'warning_popup',
      popupTitle: DEFAULT_ORDER_PROTECTION_TEXTS.warning_popup.title,
      popupMessage: DEFAULT_ORDER_PROTECTION_TEXTS.warning_popup.message,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

export function createEmptyOrderProtectionState(): OrderProtectionState {
  const nowIso = new Date().toISOString();
  return {
    rules: buildStarterOrderProtectionRules(nowIso),
    starterRulesSeeded: true,
    settings: { ...DEFAULT_ORDER_PROTECTION_SETTINGS },
    overrides: {},
    invalidSignals: [],
    deviceLinks: {},
    updatedAt: nowIso,
  };
}

const BENGALI_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function toAsciiDigits(input: unknown): string {
  return String(input || '').replace(/[০-৯]/g, (d) => BENGALI_DIGITS[d] || d);
}

export function normalizeProtectionPhone(phone: unknown): string {
  const digits = toAsciiDigits(phone).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('8801') && digits.length >= 13) {
    return digits.slice(2, 13);
  }
  if (digits.startsWith('880') && digits.length === 13) {
    return '0' + digits.slice(3);
  }
  if (digits.length === 10 && digits.startsWith('1')) {
    return '0' + digits;
  }
  if (digits.startsWith('01') && digits.length >= 11) {
    return digits.slice(0, 11);
  }
  return digits;
}

export function isValidBangladeshPhone(phone: unknown): boolean {
  const normalized = normalizeProtectionPhone(phone);
  return /^01[3-9]\d{8}$/.test(normalized);
}

export function isGibberishOrTooShortAddress(address: unknown): boolean {
  const raw = String(address || '').trim();
  if (!raw) return true;
  const compact = raw.replace(/\s+/g, ' ');
  // Too short overall (less than 6 meaningful characters)
  const meaningfulChars = compact.replace(/[^\p{L}\p{N}]/gu, '');
  if (meaningfulChars.length < 6) return true;

  // Repeated same character spam like "aaaaaaa" or "11111111"
  if (/^(.)\1{4,}$/u.test(meaningfulChars.toLowerCase())) return true;
  const uniqueChars = new Set(meaningfulChars.toLowerCase().split(''));
  if (meaningfulChars.length >= 6 && uniqueChars.size <= 2) return true;

  // Common keyboard smash / dummy text
  const lower = compact.toLowerCase();
  const knownGibberish = new Set([
    'asdf',
    'asdfg',
    'asdfgh',
    'asdfghj',
    'asdfghjk',
    'qwerty',
    'qwertyui',
    'zxcvbn',
    'test',
    'testing',
    'test address',
    'dummy',
    'fake',
    'none',
    'n/a',
    'na',
    'abcde',
    'abcdef',
    '123456',
    '1234567',
    '12345678',
    '000000',
    'xxxxxx',
    'zzzzzz',
  ]);
  if (knownGibberish.has(lower)) return true;

  // Single token of pure digits (not a real address)
  if (/^\d+$/.test(meaningfulChars)) return true;

  // Latin consonant-only smash (e.g. "sdfghjkl" with >=7 letters and zero vowels)
  if (/^[a-z]{7,}$/i.test(meaningfulChars) && !/[aeiouy]/i.test(meaningfulChars)) {
    return true;
  }

  return false;
}

export function isGibberishNameOrAddress(name: unknown, address: unknown): boolean {
  const cleanAddr = String(address || '').trim();
  if (cleanAddr && isGibberishOrTooShortAddress(cleanAddr)) return true;
  const cleanName = String(name || '').trim();
  if (!cleanName) return false;
  const compactName = cleanName.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  if (/^(.)\1{3,}$/u.test(compactName)) return true;
  if (/^[a-z]{6,}$/i.test(compactName) && !/[aeiouy]/i.test(compactName)) return true;
  if (new Set(['asdf', 'asdfg', 'qwerty', 'test', 'testing', 'zzzzzz', 'xxxxxx']).has(compactName)) {
    return true;
  }
  return false;
}

export function isOrderProtectionTestOrder(order: any): boolean {
  if (!order || typeof order !== 'object') return false;
  if (
    order.isTestOrder === true ||
    order.isTest === true ||
    order.testOrder === true ||
    order.isPreview === true
  ) {
    return true;
  }
  const modeFields = [
    order.dataMode,
    order.environment,
    order.env,
    order.orderMode,
    order.sourceMode,
  ];
  for (const val of modeFields) {
    const s = String(val || '').trim().toLowerCase();
    if (s === 'test' || s === 'preview' || s === 'sandbox') return true;
  }
  const idStr = String(order.orderId || order.id || '').trim().toUpperCase();
  if (idStr.startsWith('TEST-') || idStr.startsWith('TEST_') || idStr.includes('-TEST-')) {
    return true;
  }
  const tags = Array.isArray(order.tags) ? order.tags : [];
  if (
    tags.some((t: any) => {
      const s = String(t || '').trim().toLowerCase();
      return s === 'test' || s === 'test-order' || s === 'test order';
    })
  ) {
    return true;
  }
  const note = String(order.adminNote || order.internalNote || order.note || '')
    .trim()
    .toUpperCase();
  if (note.startsWith('[TEST]') || note.includes('TEST_ORDER')) {
    return true;
  }
  return false;
}

export function parseOrderTimestamp(order: any): number {
  const candidates = [
    order?.updatedAt,
    order?.statusUpdatedAt,
    order?.deliveredAt,
    order?.returnedAt,
    order?.cancelledAt,
    order?.createdAt,
    order?.date,
  ];
  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === 'number' && Number.isFinite(c)) return c;
    if (typeof c === 'object' && typeof c.seconds === 'number') return c.seconds * 1000;
    const parsed = Date.parse(String(c));
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

export function parseOrderCreatedTimestamp(order: any): number {
  const candidates = [order?.createdAt, order?.date, order?.updatedAt];
  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === 'number' && Number.isFinite(c)) return c;
    if (typeof c === 'object' && typeof c.seconds === 'number') return c.seconds * 1000;
    const parsed = Date.parse(String(c));
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

export function isDeliveredOrder(order: any): boolean {
  if (!order || isOrderProtectionTestOrder(order)) return false;
  const raw = String(order.status || order.orderStatus || '').trim().toLowerCase();
  const courierRaw = String(order.courierStatus || '').trim().toLowerCase();
  if (
    raw === 'delivered' ||
    raw === 'completed' ||
    raw === 'ডেলিভারড' ||
    raw === 'ডেলিভারি সম্পন্ন' ||
    courierRaw === 'delivered'
  ) {
    return true;
  }
  return false;
}

export function isStrikeOrder(order: any): boolean {
  if (!order || isOrderProtectionTestOrder(order)) return false;
  if (isDeliveredOrder(order)) return false;

  if (order.isFakeOrder === true || order.markedFake === true || order.fakeOrder === true) {
    return true;
  }

  const rawStatus = String(order.status || order.orderStatus || '').trim().toLowerCase();
  const courierStatus = String(order.courierStatus || '').trim().toLowerCase();
  const reasonText = [
    order.cancelReason,
    order.cancellationReason,
    order.returnReason,
    order.failedReason,
    order.adminNote,
    order.internalNote,
    order.courierNote,
    order.note,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // Explicit fake / spam statuses
  if (
    rawStatus.includes('fake') ||
    rawStatus.includes('spam') ||
    rawStatus.includes('fraud') ||
    rawStatus.includes('ফেক') ||
    rawStatus.includes('ভুয়া')
  ) {
    return true;
  }

  // Failed delivery / Returned statuses
  const isReturnedOrFailed =
    rawStatus === 'returned' ||
    rawStatus === 'return' ||
    rawStatus === 'partial return' ||
    rawStatus === 'failed delivery' ||
    rawStatus === 'delivery failed' ||
    rawStatus === 'unreached' ||
    rawStatus === 'রিটার্ন' ||
    rawStatus === 'রিটার্নড' ||
    courierStatus.includes('return') ||
    courierStatus.includes('failed') ||
    courierStatus.includes('hold_cancel');

  if (isReturnedOrFailed) {
    // Exclude benign exchange or merchant-side stock/damage returns if explicitly marked
    const benignMerchantReason =
      reasonText.includes('size exchange') ||
      reasonText.includes('damaged in transit') ||
      reasonText.includes('wrong item sent') ||
      reasonText.includes('stock out');
    if (!benignMerchantReason) {
      return true;
    }
  }

  // Cancelled by store / unreachable / wrong address
  const isCancelled =
    rawStatus === 'cancelled' ||
    rawStatus === 'canceled' ||
    rawStatus === 'rejected' ||
    rawStatus === 'বাতিল';

  if (isCancelled) {
    // Customer voluntary cancellation before shipping shouldn't count unless unreachable/fake/store-cancelled
    const customerVoluntary =
      order.cancelledBy === 'customer' &&
      !reasonText.includes('fake') &&
      !reasonText.includes('unreachable') &&
      !reasonText.includes('wrong address') &&
      !reasonText.includes('phone off');
    if (!customerVoluntary) {
      return true;
    }
  }

  return false;
}

export function extractFraudSignalFromOrderOrCache(
  phone: string,
  orders: any[],
  fraudCache?: Record<string, any> | null
): FraudSignalSummary | null {
  const norm = normalizeProtectionPhone(phone);
  if (!norm) return null;

  // 1. Check serverCourierFraudCache entry
  const cacheEntry = fraudCache?.[norm] || fraudCache?.['+88' + norm] || fraudCache?.['88' + norm];
  const candidateSources: any[] = [];
  if (cacheEntry?.data) candidateSources.push(cacheEntry.data);
  if (cacheEntry) candidateSources.push(cacheEntry);

  // 2. Check orders for saved courierCheckSummary / fraudCheckData
  for (const order of orders) {
    if (!order || isOrderProtectionTestOrder(order)) continue;
    const oPhone = normalizeProtectionPhone(order.phone || order.customerPhone || order.mobile);
    if (oPhone !== norm) continue;
    if (order.courierCheckSummary) candidateSources.push(order.courierCheckSummary);
    if (order.fraudCheckSummary) candidateSources.push(order.fraudCheckSummary);
    if (order.fraudCheck) candidateSources.push(order.fraudCheck);
  }

  let best: FraudSignalSummary | null = null;
  for (const src of candidateSources) {
    if (!src || typeof src !== 'object') continue;
    const total = Number(
      src.total_parcel ??
        src.totalParcels ??
        src.total_orders ??
        src.totalOrders ??
        src.total ??
        src.summary?.total_parcel ??
        src.summary?.total ??
        0
    );
    const delivered = Number(
      src.success_parcel ??
        src.deliveredParcels ??
        src.delivered ??
        src.success ??
        src.summary?.success_parcel ??
        src.summary?.delivered ??
        0
    );
    const cancelled = Number(
      src.cancelled_parcel ??
        src.cancelledParcels ??
        src.returnedParcels ??
        src.cancelled ??
        src.returned ??
        src.summary?.cancelled_parcel ??
        src.summary?.cancelled ??
        Math.max(0, total - delivered)
    );

    let successRate = Number(
      src.success_ratio ??
        src.successRate ??
        src.summary?.success_ratio ??
        (total > 0 ? Math.round((delivered / total) * 100) : NaN)
    );
    if (!Number.isFinite(successRate) && total > 0) {
      successRate = Math.round((delivered / total) * 100);
    }
    if (total <= 0 && !Number.isFinite(successRate)) continue;

    const clampedSuccess = Math.max(0, Math.min(100, Number.isFinite(successRate) ? successRate : 100));
    const returnRate =
      total > 0
        ? Math.max(0, Math.min(100, Math.round((cancelled / total) * 100)))
        : Math.max(0, Math.min(100, Math.round(100 - clampedSuccess)));

    const candidate: FraudSignalSummary = {
      totalParcels: total,
      deliveredParcels: delivered,
      cancelledParcels: cancelled,
      returnRate,
      successRate: clampedSuccess,
      checkedAt: src.checkedAt || src.updatedAt,
    };

    if (!best || candidate.totalParcels > best.totalParcels) {
      best = candidate;
    }
  }

  return best;
}

export function collectDeviceLinkedPhones(
  state: OrderProtectionState,
  deviceKeys: string[],
  primaryPhone: string
): string[] {
  const result = new Set<string>();
  const normPrimary = normalizeProtectionPhone(primaryPhone);
  for (const key of deviceKeys) {
    if (!key) continue;
    const link = state.deviceLinks?.[key];
    if (!link || !Array.isArray(link.phones)) continue;
    for (const p of link.phones) {
      const norm = normalizeProtectionPhone(p);
      if (norm && norm !== normPrimary) {
        result.add(norm);
      }
    }
  }
  return Array.from(result);
}

interface SinglePhoneEvalResult {
  phone: string;
  whitelisted: boolean;
  action: OrderProtectionAction | null;
  ruleId?: string;
  ruleName?: string;
  popupTitle: string;
  popupMessage: string;
  strikeCount: number;
  breakdown: {
    failedOrders: number;
    invalidAttempts: number;
    fraudHistoryStrikes: number;
    fraudReturnRate: number | null;
  };
  lastEventAt: string | null;
  lastDeliveredAt: string | null;
  forgivenAt: string | null;
  isManual: boolean;
  manualReason?: string;
}

function evaluateSinglePhone(params: {
  phone: string;
  clientIp?: string;
  customerName?: string;
  fullAddress?: string;
  deviceKeys: string[];
  state: OrderProtectionState;
  orders: any[];
  fraudCache?: Record<string, any> | null;
  nowMs: number;
}): SinglePhoneEvalResult {
  const { phone, clientIp, customerName, fullAddress, deviceKeys, state, orders, fraudCache, nowMs } = params;
  const normPhone = normalizeProtectionPhone(phone);
  const override = normPhone ? state.overrides?.[normPhone] : undefined;

  if (override?.whitelisted) {
    return {
      phone: normPhone,
      whitelisted: true,
      action: null,
      popupTitle: '',
      popupMessage: '',
      strikeCount: 0,
      breakdown: {
        failedOrders: 0,
        invalidAttempts: 0,
        fraudHistoryStrikes: 0,
        fraudReturnRate: null,
      },
      lastEventAt: null,
      lastDeliveredAt: null,
      forgivenAt: override.forgivenAt || null,
      isManual: false,
    };
  }

  const expiryDays = Math.max(
    1,
    Number(state.settings?.strikeExpiryDays || DEFAULT_ORDER_PROTECTION_SETTINGS.strikeExpiryDays)
  );
  const globalExpiryCutoffMs = nowMs - expiryDays * 24 * 60 * 60 * 1000;

  // Find latest Delivered real order for this phone
  let lastDeliveredMs = 0;
  const phoneOrders: any[] = [];
  if (normPhone) {
    for (const order of orders) {
      if (!order || isOrderProtectionTestOrder(order)) continue;
      const oPhone = normalizeProtectionPhone(order.phone || order.customerPhone || order.mobile);
      if (oPhone !== normPhone) continue;
      phoneOrders.push(order);
      if (isDeliveredOrder(order)) {
        const ts = parseOrderTimestamp(order);
        if (ts > lastDeliveredMs) lastDeliveredMs = ts;
      }
    }
  }

  const forgivenMs = override?.forgivenAt ? Date.parse(override.forgivenAt) || 0 : 0;
  // Both a successfully Delivered order AND a manual "মাফ করুন" clear prior strikes
  const resetCutoffMs = Math.max(lastDeliveredMs, forgivenMs);

  // Collect all strike timestamps for failed_order
  const failedOrderTimestamps: number[] = [];
  for (const order of phoneOrders) {
    if (!isStrikeOrder(order)) continue;
    const ts = parseOrderTimestamp(order) || parseOrderCreatedTimestamp(order) || nowMs;
    if (ts <= resetCutoffMs) continue;
    if (ts < globalExpiryCutoffMs) continue;
    failedOrderTimestamps.push(ts);
  }

  // Collect invalid attempt timestamps matching this phone or these deviceKeys
  const invalidAttemptTimestamps: number[] = [];
  const deviceKeySet = new Set(deviceKeys.filter(Boolean));
  for (const sig of state.invalidSignals || []) {
    const sigPhone = normalizeProtectionPhone(sig.phone);
    const phoneMatch = normPhone && sigPhone === normPhone;
    const deviceMatch =
      (sig.deviceId && deviceKeySet.has(sig.deviceId)) ||
      (sig.deviceHash && deviceKeySet.has(sig.deviceHash));
    if (!phoneMatch && !deviceMatch) continue;
    const ts = Date.parse(sig.createdAt) || 0;
    if (!ts) continue;
    if (ts <= resetCutoffMs) continue;
    if (ts < globalExpiryCutoffMs) continue;
    invalidAttemptTimestamps.push(ts);
  }

  // Fraud checker signal (only applies if not forgiven or cleared by a delivered order after last check)
  const fraudSummary = normPhone ? extractFraudSignalFromOrderOrCache(normPhone, orders, fraudCache) : null;
  const fraudCheckedMs = fraudSummary?.checkedAt ? Date.parse(fraudSummary.checkedAt) || 0 : 0;
  const fraudClearedByReset =
    resetCutoffMs > 0 && (fraudCheckedMs === 0 ? true : resetCutoffMs >= fraudCheckedMs);

  // Determine overall breakdown (within global expiry)
  const allEventTimestamps = [...failedOrderTimestamps, ...invalidAttemptTimestamps];
  const latestEventMs = allEventTimestamps.length > 0 ? Math.max(...allEventTimestamps) : 0;

  // Evaluate manual restriction first as a candidate
  let winningAction: OrderProtectionAction | null = null;
  let winningPriority = 0;
  let winningRuleId: string | undefined;
  let winningRuleName: string | undefined;
  let winningTitle = '';
  let winningMessage = '';
  let winningStrikeCount = failedOrderTimestamps.length + invalidAttemptTimestamps.length;
  let winningBreakdown = {
    failedOrders: failedOrderTimestamps.length,
    invalidAttempts: invalidAttemptTimestamps.length,
    fraudHistoryStrikes: 0,
    fraudReturnRate: fraudSummary ? fraudSummary.returnRate : null,
  };
  let isManual = false;
  let manualReason: string | undefined;

  if (override?.manualAction && ACTION_PRIORITY[override.manualAction]) {
    winningAction = override.manualAction;
    winningPriority = ACTION_PRIORITY[override.manualAction];
    winningRuleId = 'manual';
    winningRuleName = 'ম্যানুয়াল সীমাবদ্ধতা';
    winningTitle = DEFAULT_ORDER_PROTECTION_TEXTS[override.manualAction].title;
    winningMessage = DEFAULT_ORDER_PROTECTION_TEXTS[override.manualAction].message;
    isManual = true;
    manualReason = override.manualReason;
  }

  // Evaluate all enabled owner-built rules
  const enabledRules = (state.rules || []).filter((r) => r && r.enabled);
  const normalizedClientIp = String(clientIp || '').trim().toLowerCase();
  const recentPhoneIps = new Set(
    phoneOrders
      .map((o) => String(o?.customerIp || o?.ip || '').trim().toLowerCase())
      .filter(Boolean)
  );
  if (normalizedClientIp) recentPhoneIps.add(normalizedClientIp);

  for (const rule of enabledRules) {
    const ruleHours =
      typeof rule.windowHours === 'number' && rule.windowHours > 0
        ? rule.windowHours
        : Math.max(1, Number(rule.windowDays || expiryDays)) * 24;
    const effectiveWindowMs = Math.min(ruleHours * 60 * 60 * 1000, expiryDays * 24 * 60 * 60 * 1000);
    const ruleCutoffMs = Math.max(resetCutoffMs, nowMs - effectiveWindowMs);
    const events = Array.isArray(rule.strikeEvents) ? rule.strikeEvents : [];

    let failedCount = 0;
    if (events.includes('failed_order')) {
      failedCount = failedOrderTimestamps.filter((ts) => ts >= ruleCutoffMs).length;
    }

    let invalidCount = 0;
    if (events.includes('invalid_attempts')) {
      // Count invalid attempts within the rule window (or short window if configured)
      invalidCount = invalidAttemptTimestamps.filter((ts) => ts >= ruleCutoffMs).length;
    }

    let fraudStrikes = 0;
    if (events.includes('fraud_history') && fraudSummary && !fraudClearedByReset) {
      const rateThreshold = Math.max(1, Math.min(100, Number(rule.fraudReturnRateThreshold ?? 40)));
      const hasEnoughParcels = fraudSummary.totalParcels >= 2 || fraudSummary.cancelledParcels >= 2;
      if (hasEnoughParcels && fraudSummary.returnRate >= rateThreshold) {
        // Count cancelled parcels (at least 1 strike) so thresholds work naturally
        fraudStrikes = Math.max(1, fraudSummary.cancelledParcels);
      }
    }

    let ipVelocityCount = 0;
    if (events.includes('same_ip_velocity') && recentPhoneIps.size > 0) {
      ipVelocityCount = orders.filter((o) => {
        if (!o || isOrderProtectionTestOrder(o)) return false;
        const oIp = String(o.customerIp || o.ip || '').trim().toLowerCase();
        if (!oIp || !recentPhoneIps.has(oIp)) return false;
        const ts = parseOrderCreatedTimestamp(o) || parseOrderTimestamp(o);
        return ts > 0 && ts >= ruleCutoffMs;
      }).length;
    }

    let phoneVelocityCount = 0;
    if (events.includes('same_phone_velocity') && normPhone) {
      phoneVelocityCount = phoneOrders.filter((o) => {
        const ts = parseOrderCreatedTimestamp(o) || parseOrderTimestamp(o);
        return ts > 0 && ts >= ruleCutoffMs;
      }).length;
    }

    let gibberishStrikes = 0;
    if (events.includes('gibberish_pattern')) {
      const incomingMatch =
        (customerName || fullAddress) && isGibberishNameOrAddress(customerName, fullAddress);
      const recentOrderMatch = phoneOrders.some((o) => {
        const ts = parseOrderCreatedTimestamp(o) || parseOrderTimestamp(o) || nowMs;
        if (ts < ruleCutoffMs) return false;
        return isGibberishNameOrAddress(o.customerName || o.deliveryName, o.fullAddress);
      });
      if (incomingMatch || recentOrderMatch) {
        gibberishStrikes = 1;
      }
    }

    const totalForRule =
      failedCount + invalidCount + fraudStrikes + ipVelocityCount + phoneVelocityCount + gibberishStrikes;
    const threshold = Math.max(1, Number(rule.strikeThreshold || 1));

    if (totalForRule >= threshold) {
      const prio = ACTION_PRIORITY[rule.action] || 0;
      if (prio > winningPriority) {
        winningPriority = prio;
        winningAction = rule.action;
        winningRuleId = rule.id;
        winningRuleName = rule.name;
        const defaults = DEFAULT_ORDER_PROTECTION_TEXTS[rule.action];
        winningTitle = (rule.popupTitle || '').trim() || defaults.title;
        winningMessage = (rule.popupMessage || '').trim() || defaults.message;
        winningStrikeCount = totalForRule;
        winningBreakdown = {
          failedOrders: failedCount,
          invalidAttempts: invalidCount,
          fraudHistoryStrikes: fraudStrikes,
          fraudReturnRate: fraudSummary ? fraudSummary.returnRate : null,
        };
        isManual = false;
        manualReason = undefined;
      }
    }
  }

  return {
    phone: normPhone,
    whitelisted: false,
    action: winningAction,
    ruleId: winningRuleId,
    ruleName: winningRuleName,
    popupTitle: winningTitle,
    popupMessage: winningMessage,
    strikeCount: winningStrikeCount,
    breakdown: winningBreakdown,
    lastEventAt:
      latestEventMs > 0
        ? new Date(latestEventMs).toISOString()
        : override?.manualSetAt || null,
    lastDeliveredAt: lastDeliveredMs > 0 ? new Date(lastDeliveredMs).toISOString() : null,
    forgivenAt: override?.forgivenAt || null,
    isManual,
    manualReason,
  };
}

export function evaluateOrderProtectionForCustomer(params: {
  phone?: string;
  clientIp?: string;
  customerName?: string;
  fullAddress?: string;
  deviceId?: string;
  deviceHash?: string;
  isTestOrder?: boolean;
  state: OrderProtectionState;
  orders: any[];
  fraudCache?: Record<string, any> | null;
  nowMs?: number;
}): OrderProtectionEvaluation {
  const nowMs = params.nowMs ?? Date.now();
  const normPhone = normalizeProtectionPhone(params.phone);

  // TEST-stamped orders NEVER create strikes and are NEVER restricted
  if (params.isTestOrder) {
    return {
      restricted: false,
      bypassReason: 'test_order',
      phone: normPhone,
      matchedBy: 'none',
      action: null,
      popupTitle: '',
      popupMessage: '',
      strikeCount: 0,
      breakdown: {
        failedOrders: 0,
        invalidAttempts: 0,
        fraudHistoryStrikes: 0,
        fraudReturnRate: null,
      },
      lastEventAt: null,
    };
  }

  const deviceKeys = [params.deviceId || '', params.deviceHash || ''].filter(Boolean);

  // 1. Evaluate primary phone directly
  const primaryEval = evaluateSinglePhone({
    phone: normPhone,
    clientIp: params.clientIp,
    customerName: params.customerName,
    fullAddress: params.fullAddress,
    deviceKeys,
    state: params.state,
    orders: params.orders,
    fraudCache: params.fraudCache,
    nowMs,
  });

  // Explicit whitelist on the entering phone overrides everything
  if (primaryEval.whitelisted) {
    return {
      restricted: false,
      bypassReason: 'whitelisted',
      phone: normPhone,
      matchedBy: 'none',
      action: null,
      popupTitle: '',
      popupMessage: '',
      strikeCount: 0,
      breakdown: primaryEval.breakdown,
      lastEventAt: null,
      forgivenAt: primaryEval.forgivenAt,
    };
  }

  // 2. Also check linked phones on the same device/browser (secondary signal)
  // so changing phone number on the same device does not escape an active restriction.
  let bestEval = primaryEval;
  let matchedBy: 'phone' | 'device' | 'manual' | 'none' = primaryEval.action
    ? primaryEval.isManual
      ? 'manual'
      : 'phone'
    : 'none';
  let matchedSourcePhone = normPhone || undefined;

  const linkedPhones = collectDeviceLinkedPhones(params.state, deviceKeys, normPhone);
  for (const linkedPhone of linkedPhones) {
    const linkedEval = evaluateSinglePhone({
      phone: linkedPhone,
      deviceKeys: [],
      state: params.state,
      orders: params.orders,
      fraudCache: params.fraudCache,
      nowMs,
    });
    if (!linkedEval.action) continue;
    const linkedPrio = ACTION_PRIORITY[linkedEval.action] || 0;
    const currentPrio = bestEval.action ? ACTION_PRIORITY[bestEval.action] || 0 : 0;
    if (linkedPrio > currentPrio) {
      bestEval = linkedEval;
      matchedBy = 'device';
      matchedSourcePhone = linkedPhone;
    }
  }

  if (!bestEval.action) {
    return {
      restricted: false,
      bypassReason: 'none',
      phone: normPhone,
      matchedBy: 'none',
      action: null,
      popupTitle: '',
      popupMessage: '',
      strikeCount: primaryEval.strikeCount,
      breakdown: primaryEval.breakdown,
      lastEventAt: primaryEval.lastEventAt,
      lastDeliveredAt: primaryEval.lastDeliveredAt,
      forgivenAt: primaryEval.forgivenAt,
    };
  }

  return {
    restricted: true,
    bypassReason: 'none',
    phone: normPhone,
    matchedBy,
    matchedSourcePhone,
    action: bestEval.action,
    ruleId: bestEval.ruleId,
    ruleName: bestEval.ruleName,
    popupTitle: bestEval.popupTitle,
    popupMessage: bestEval.popupMessage,
    strikeCount: bestEval.strikeCount,
    breakdown: bestEval.breakdown,
    lastEventAt: bestEval.lastEventAt,
    lastDeliveredAt: bestEval.lastDeliveredAt,
    forgivenAt: bestEval.forgivenAt,
    isManual: bestEval.isManual,
  };
}

export function computeFlaggedCustomersList(params: {
  state: OrderProtectionState;
  orders: any[];
  fraudCache?: Record<string, any> | null;
  nowMs?: number;
}): FlaggedCustomerRow[] {
  const { state, orders, fraudCache } = params;
  const nowMs = params.nowMs ?? Date.now();

  const candidatePhones = new Set<string>();

  // Gather phones from orders
  for (const order of orders) {
    if (!order || isOrderProtectionTestOrder(order)) continue;
    const norm = normalizeProtectionPhone(order.phone || order.customerPhone || order.mobile);
    if (norm) candidatePhones.add(norm);
  }

  // Gather phones from overrides
  for (const phone of Object.keys(state.overrides || {})) {
    const norm = normalizeProtectionPhone(phone);
    if (norm) candidatePhones.add(norm);
  }

  // Gather phones from invalid signals
  for (const sig of state.invalidSignals || []) {
    const norm = normalizeProtectionPhone(sig.phone);
    if (norm) candidatePhones.add(norm);
  }

  // Gather phones from fraud cache
  if (fraudCache && typeof fraudCache === 'object') {
    for (const phone of Object.keys(fraudCache)) {
      const norm = normalizeProtectionPhone(phone);
      if (norm) candidatePhones.add(norm);
    }
  }

  // Count linked devices per phone
  const phoneDeviceCounts = new Map<string, number>();
  for (const link of Object.values(state.deviceLinks || {})) {
    if (!link || !Array.isArray(link.phones)) continue;
    for (const p of link.phones) {
      const norm = normalizeProtectionPhone(p);
      if (!norm) continue;
      phoneDeviceCounts.set(norm, (phoneDeviceCounts.get(norm) || 0) + 1);
    }
  }

  const flagged: FlaggedCustomerRow[] = [];
  for (const phone of candidatePhones) {
    const evalResult = evaluateSinglePhone({
      phone,
      deviceKeys: [],
      state,
      orders,
      fraudCache,
      nowMs,
    });
    if (!evalResult.action || evalResult.whitelisted) continue;
    flagged.push({
      phone,
      strikeCount: evalResult.strikeCount,
      breakdown: evalResult.breakdown,
      action: evalResult.action,
      ruleId: evalResult.ruleId,
      ruleName: evalResult.ruleName || ACTION_LABELS_BN[evalResult.action],
      source: evalResult.isManual ? 'manual' : 'rule',
      manualReason: evalResult.manualReason,
      lastEventAt: evalResult.lastEventAt,
      linkedDeviceCount: phoneDeviceCounts.get(phone) || 0,
    });
  }

  flagged.sort((a, b) => {
    const prioDiff = (ACTION_PRIORITY[b.action] || 0) - (ACTION_PRIORITY[a.action] || 0);
    if (prioDiff !== 0) return prioDiff;
    const tA = a.lastEventAt ? Date.parse(a.lastEventAt) || 0 : 0;
    const tB = b.lastEventAt ? Date.parse(b.lastEventAt) || 0 : 0;
    return tB - tA;
  });

  return flagged;
}
