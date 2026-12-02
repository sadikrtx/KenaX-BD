import type { CustomerRecord, DeliveryAddress, Order } from '../types/index.ts';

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

const PLACEHOLDER_EMAILS = new Set([
  'guest@kenaxbd.com',
  'admin@kenaxbd.com',
  'noemail@kenaxbd.com',
  'n/a',
  'none',
  '-',
]);

const GENERIC_CUSTOMER_NAMES = new Set([
  'customer',
  'guest',
  'guest customer',
  'unknown',
  'n/a',
  'অতিথি',
  'কাস্টমার',
]);

const EXCLUDED_ORDER_STATUSES = new Set([
  'cancelled',
  'canceled',
  'returned',
  'return',
  'refunded',
  'fake',
  'fake order',
  'spam',
  'incomplete',
  'deleted',
  'trash',
]);

export function toAsciiDigits(raw?: string | number | null): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).replace(/[০-৯]/g, (ch) => BENGALI_DIGITS[ch] ?? ch);
}

/**
 * Canonical phone identity key for KenaX BD.
 * Normalizes Bangladesh numbers (+8801..., 8801..., 01..., 1...) to 11-digit `01XXXXXXXXX`.
 * Returns '' if no valid phone digits exist.
 */
export function normalizePhoneKey(raw?: string | number | null): string {
  const digits = toAsciiDigits(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 13 && digits.startsWith('8801')) {
    return digits.slice(2);
  }
  if (digits.length === 14 && digits.startsWith('08801')) {
    return digits.slice(3);
  }
  if (digits.length === 11 && digits.startsWith('01')) {
    return digits;
  }
  if (digits.length === 10 && digits.startsWith('1')) {
    return `0${digits}`;
  }
  if (digits.length > 11 && digits.slice(-11).startsWith('01')) {
    return digits.slice(-11);
  }
  if (digits.length >= 10) {
    return digits;
  }
  return '';
}

export function isPseudoStaffCustomerId(id?: string | null): boolean {
  const s = String(id || '').trim().toLowerCase();
  return s.startsWith('staff-cust-');
}

export function buildPhoneCustomerId(rawPhone?: string | number | null): string {
  const normalized = normalizePhoneKey(rawPhone);
  if (normalized) return `cust-phone-${normalized}`;
  return '';
}

export function cleanCustomerEmail(raw?: string | null): string {
  const email = String(raw || '').trim().toLowerCase();
  if (!email || PLACEHOLDER_EMAILS.has(email) || !email.includes('@')) return '';
  return email;
}

export function isGenericCustomerName(name?: string | null): boolean {
  const trimmed = String(name || '').trim().toLowerCase();
  if (!trimmed) return true;
  return GENERIC_CUSTOMER_NAMES.has(trimmed);
}

/**
 * Single canonical rule for Registered vs Guest customer accounts.
 * A customer is Registered ONLY if they actually registered/claimed an account
 * (explicit customerType === 'registered', or non-guest record with passwordHash / real password / uid).
 */
export function isRegisteredCustomerAccount(c?: Partial<CustomerRecord> | any | null): boolean {
  if (!c || !c.id || isPseudoStaffCustomerId(c.id)) return false;
  if (c.customerType === 'registered') return true;
  if (c.customerType === 'guest' || c.isGuest === true || c.isGuestAccount === true) {
    return false;
  }
  const hasPasswordHash = typeof c.passwordHash === 'string' && c.passwordHash.trim().length > 0;
  const hasRealPassword =
    typeof c.password === 'string' && c.password.trim().length > 0 && c.password !== '1234';
  const hasUid = typeof c.uid === 'string' && c.uid.trim().length > 0;
  return hasPasswordHash || hasRealPassword || hasUid;
}

export function parseTimestampMs(raw?: any): number {
  if (!raw) return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'object') {
    if (typeof raw.toDate === 'function') {
      try {
        return raw.toDate().getTime();
      } catch {
        return 0;
      }
    }
    if (typeof raw.seconds === 'number') {
      return raw.seconds * 1000;
    }
  }
  const parsed = Date.parse(String(raw));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function getOrderCanonicalPhone(order?: Partial<Order> | any | null): string {
  if (!order) return '';
  return (
    normalizePhoneKey(order.customerMobile) ||
    normalizePhoneKey(order.deliveryMobile) ||
    normalizePhoneKey((order as any).customerPhone) ||
    normalizePhoneKey((order as any).phone) ||
    ''
  );
}

export function isOrderCountedInComputedStats(order?: Partial<Order> | any | null): boolean {
  if (!order) return false;
  if (order.isFakeOrder) return false;
  const status = String(order.orderStatus || (order as any).status || 'pending')
    .trim()
    .toLowerCase();
  return !EXCLUDED_ORDER_STATUSES.has(status);
}

export function getOrderComputedTotal(order?: Partial<Order> | any | null): number {
  if (!order) return 0;
  const total = Number(order.totalAmount ?? (order as any).total ?? 0);
  if (Number.isFinite(total) && total > 0) return total;
  const sub = Number(order.subtotal ?? 0);
  const del = Number(order.deliveryCharge ?? (order as any).deliveryFee ?? 0);
  const disc = Number(order.discount ?? 0);
  return Math.max(0, sub + del - disc);
}

/**
 * Deduplicate earlier names/aliases while excluding the current primary name (case-insensitive).
 */
export function mergeAliasList(
  primaryName: string,
  ...candidateLists: Array<string | string[] | undefined | null>
): string[] {
  const primaryKey = String(primaryName || '').trim().toLowerCase();
  const seen = new Set<string>();
  if (primaryKey) seen.add(primaryKey);

  const aliases: string[] = [];
  for (const list of candidateLists) {
    const items = Array.isArray(list) ? list : list ? [list] : [];
    for (const raw of items) {
      const cleaned = String(raw || '').trim();
      if (!cleaned) continue;
      if (isGenericCustomerName(cleaned)) continue;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        aliases.push(cleaned);
      }
    }
  }
  return aliases;
}

export function mergeDeliveryAddresses(
  ...addressLists: Array<Array<DeliveryAddress | any> | undefined | null>
): DeliveryAddress[] {
  const result: DeliveryAddress[] = [];
  const seen = new Set<string>();

  for (const list of addressLists) {
    if (!Array.isArray(list)) continue;
    for (const addr of list) {
      if (!addr || typeof addr !== 'object') continue;
      const full = String(addr.fullAddress || addr.address || '').trim();
      if (!full) continue;
      const key = `${full.toLowerCase()}|${String(addr.district || '').trim().toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(addr);
    }
  }

  return result;
}

export function buildAddressFromOrder(order?: Partial<Order> | any | null): DeliveryAddress | null {
  if (!order) return null;
  const fullAddress = String(order.fullAddress || order.deliveryAddress || '').trim();
  if (!fullAddress || fullAddress.length < 2) return null;
  const recipient = String(order.deliveryName || order.customerName || 'Customer').trim();
  const phone = getOrderCanonicalPhone(order);
  return {
    id: `addr-${phone || Date.now()}`,
    label: 'Delivery Address',
    fullName: recipient,
    recipientName: recipient,
    mobileNumber: phone,
    recipientPhone: phone,
    division: String(order.division || ''),
    district: String(order.district || ''),
    upazila: String(order.upazila || ''),
    area: String(order.area || ''),
    houseRoad: String(order.houseRoad || ''),
    fullAddress,
    postalCode: order.postalCode ? String(order.postalCode) : undefined,
    deliveryInstructions: order.deliveryInstructions ? String(order.deliveryInstructions) : undefined,
    isDefault: true,
  };
}

export interface ComputedCustomerOrderStats {
  orderIds: string[];
  totalOrders: number;
  ordersCount: number;
  totalSpent: number;
  lastOrderDate?: string;
  latestOrderName?: string;
  latestOrderEmail?: string;
  allOrderNames: string[];
  matchingOrders: Order[];
}

/**
 * Computes customer order stats STRICTLY from real existing orders.
 * Never trusts stale stored counters or deleted/orphaned order IDs.
 */
export function computeCustomerStatsFromOrders(
  normalizedPhone: string,
  allOrders: Order[],
  candidateCustomerIds?: Set<string>
): ComputedCustomerOrderStats {
  const uniqueOrdersById = new Map<string, Order>();
  for (const o of allOrders || []) {
    if (!o || !o.id) continue;
    const prev = uniqueOrdersById.get(o.id);
    if (!prev || parseTimestampMs(o.updatedAt || o.createdAt) >= parseTimestampMs(prev.updatedAt || prev.createdAt)) {
      uniqueOrdersById.set(o.id, o);
    }
  }

  const matched: Order[] = [];
  for (const o of uniqueOrdersById.values()) {
    const orderPhone = getOrderCanonicalPhone(o);
    if (normalizedPhone && orderPhone) {
      if (orderPhone === normalizedPhone) {
        matched.push(o);
      }
      continue;
    }
    if (
      !orderPhone &&
      candidateCustomerIds &&
      o.customerId &&
      candidateCustomerIds.has(o.customerId)
    ) {
      matched.push(o);
    }
  }

  matched.sort(
    (a, b) => parseTimestampMs(b.createdAt || b.updatedAt) - parseTimestampMs(a.createdAt || a.updatedAt)
  );

  const orderIds = matched.map((o) => o.id);
  const countedOrders = matched.filter(isOrderCountedInComputedStats);
  const totalOrders = countedOrders.length;
  const totalSpent = countedOrders.reduce((sum, o) => sum + getOrderComputedTotal(o), 0);
  const lastOrderDate = matched[0]?.createdAt || matched[0]?.updatedAt || undefined;

  const allOrderNames: string[] = [];
  for (const o of matched) {
    const n = String(o.customerName || o.deliveryName || '').trim();
    if (n && !isGenericCustomerName(n)) {
      allOrderNames.push(n);
    }
  }

  const latestOrderName = allOrderNames[0];
  let latestOrderEmail = '';
  for (const o of matched) {
    const em = cleanCustomerEmail(o.customerEmail);
    if (em) {
      latestOrderEmail = em;
      break;
    }
  }

  return {
    orderIds,
    totalOrders,
    ordersCount: totalOrders,
    totalSpent,
    lastOrderDate,
    latestOrderName,
    latestOrderEmail: latestOrderEmail || undefined,
    allOrderNames,
    matchingOrders: matched,
  };
}

/**
 * Picks the single surviving record ID when merging multiple records for one phone number.
 * Priority:
 *   1. Registered customer record (preferring oldest createdAt / most orders referenced)
 *   2. Record referenced by the most existing real orders
 *   3. Canonical `cust-phone-01XXXXXXXXX` ID
 *   4. Oldest created record
 */
export function selectSurvivingCustomerRecord(
  records: CustomerRecord[],
  normalizedPhone: string,
  realOrders: Order[] = []
): CustomerRecord | null {
  if (!records || records.length === 0) return null;
  if (records.length === 1) return records[0];

  const orderRefCount = new Map<string, number>();
  for (const o of realOrders) {
    if (o && o.customerId) {
      orderRefCount.set(o.customerId, (orderRefCount.get(o.customerId) || 0) + 1);
    }
  }
  const canonicalId = buildPhoneCustomerId(normalizedPhone);

  const sorted = [...records].sort((a, b) => {
    const regDiff = Number(isRegisteredCustomerAccount(b)) - Number(isRegisteredCustomerAccount(a));
    if (regDiff !== 0) return regDiff;

    const refDiff = (orderRefCount.get(b.id) || 0) - (orderRefCount.get(a.id) || 0);
    if (refDiff !== 0) return refDiff;

    const canonDiff = Number(b.id === canonicalId) - Number(a.id === canonicalId);
    if (canonDiff !== 0) return canonDiff;

    const aTs = parseTimestampMs(a.createdAt || a.registeredAt) || Number.MAX_SAFE_INTEGER;
    const bTs = parseTimestampMs(b.createdAt || b.registeredAt) || Number.MAX_SAFE_INTEGER;
    if (aTs !== bTs) return aTs - bTs;

    return a.id.localeCompare(b.id);
  });

  return sorted[0];
}

export interface UpsertCustomerForOrderOptions {
  isRegisteredCheckout?: boolean;
  existingRealOrders?: Order[];
  nowIso?: string;
}

export interface UpsertCustomerForOrderResult {
  customer: CustomerRecord;
  mergedDuplicateIds: string[];
  isNew: boolean;
}

/**
 * ONE WRITE PATH for order -> customer upsert.
 * Enforces: customer = normalized phone number.
 * - Creates a guest record if none exists for that phone.
 * - Updates name to the latest order's name and keeps previous names in `aliases`.
 * - Never downgrades a registered customer to guest.
 * - Merges any duplicate records sharing the same phone into one surviving record.
 */
export function upsertCustomerForOrder(
  existingCustomers: CustomerRecord[],
  order: Partial<Order> & { id?: string },
  options: UpsertCustomerForOrderOptions = {}
): UpsertCustomerForOrderResult | null {
  const normalizedPhone = getOrderCanonicalPhone(order);
  if (!normalizedPhone) return null;

  const nowIso = options.nowIso || order.createdAt || new Date().toISOString();
  const realCustomers = (existingCustomers || []).filter(
    (c) => Boolean(c && c.id && !isPseudoStaffCustomerId(c.id))
  );

  const matchingDocs = realCustomers.filter(
    (c) => normalizePhoneKey(c.mobile || c.phone || c.normalizedPhone) === normalizedPhone
  );

  const survivor = selectSurvivingCustomerRecord(
    matchingDocs,
    normalizedPhone,
    options.existingRealOrders || []
  );

  const mergedDuplicateIds = matchingDocs
    .filter((c) => survivor && c.id !== survivor.id)
    .map((c) => c.id);

  const registeredDoc = matchingDocs.find(isRegisteredCustomerAccount) || null;
  const isRegistered = Boolean(registeredDoc || options.isRegisteredCheckout);

  const rawOrderName = String(order.customerName || order.deliveryName || '').trim();
  const fallbackExistingName =
    survivor?.name || matchingDocs.find((c) => c.name && !isGenericCustomerName(c.name))?.name || '';
  const nextName =
    rawOrderName && !isGenericCustomerName(rawOrderName)
      ? rawOrderName
      : fallbackExistingName || rawOrderName || 'Guest Customer';

  const priorNames = [
    ...matchingDocs.map((c) => c.name),
    ...matchingDocs.flatMap((c) => (Array.isArray(c.aliases) ? c.aliases : [])),
    ...matchingDocs.flatMap((c) => (Array.isArray(c.previousNames) ? c.previousNames : [])),
  ];
  const aliases = mergeAliasList(nextName, priorNames);

  const bestEmail =
    cleanCustomerEmail(registeredDoc?.email) ||
    cleanCustomerEmail(survivor?.email) ||
    matchingDocs.map((c) => cleanCustomerEmail(c.email)).find(Boolean) ||
    cleanCustomerEmail(order.customerEmail) ||
    '';

  const orderAddr = buildAddressFromOrder(order);
  const mergedAddresses = mergeDeliveryAddresses(
    orderAddr ? [orderAddr] : [],
    ...matchingDocs.map((c) => c.addresses),
    ...matchingDocs.map((c) => c.savedAddresses)
  );

  const isPlaceholderOrderId =
    !order.id ||
    order.id === 'KB-PENDING' ||
    order.id === 'INC-PENDING' ||
    order.id.startsWith('TEMP-');

  // Recompute stats strictly from real orders when provided, otherwise union orderIds cleanly
  const allKnownOrders = Array.isArray(options.existingRealOrders)
    ? [
        ...options.existingRealOrders.filter((o) => o && o.id && o.id !== order.id),
        ...(!isPlaceholderOrderId ? [order as Order] : []),
      ]
    : null;

  let orderIds: string[];
  let totalOrders: number;
  let totalSpent: number;
  let lastOrderDate: string | undefined;

  if (allKnownOrders) {
    const stats = computeCustomerStatsFromOrders(
      normalizedPhone,
      allKnownOrders,
      new Set(matchingDocs.map((c) => c.id))
    );
    orderIds = stats.orderIds;
    totalOrders = stats.totalOrders;
    totalSpent = stats.totalSpent;
    lastOrderDate = stats.lastOrderDate;
  } else {
    const idSet = new Set<string>();
    if (!isPlaceholderOrderId && order.id) idSet.add(order.id);
    for (const c of matchingDocs) {
      if (Array.isArray(c.orderIds)) {
        for (const oid of c.orderIds) {
          if (oid) idSet.add(oid);
        }
      }
    }
    orderIds = Array.from(idSet);
    totalOrders = orderIds.length;
    totalSpent = Number(survivor?.totalSpent || 0);
    lastOrderDate = nowIso;
  }

  const mergedWishlist = matchingDocs.flatMap((c) => (Array.isArray(c.wishlist) ? c.wishlist : []));
  const dedupedWishlist = Array.from(
    new Map(mergedWishlist.filter((w: any) => w && w.id).map((w: any) => [w.id, w])).values()
  );
  const mergedCart =
    (survivor?.cart && survivor.cart.length > 0
      ? survivor.cart
      : matchingDocs.find((c) => Array.isArray(c.cart) && c.cart.length > 0)?.cart) || [];

  const earliestCreatedAt =
    matchingDocs
      .map((c) => c.createdAt || c.registeredAt)
      .filter(Boolean)
      .sort((a, b) => parseTimestampMs(a) - parseTimestampMs(b))[0] || nowIso;

  const customerId = survivor?.id || buildPhoneCustomerId(normalizedPhone);
  const isBlocked = matchingDocs.some((c) => Boolean(c.isBlocked));
  const blockReason = matchingDocs.find((c) => c.blockReason)?.blockReason;
  const manualTag =
    (matchingDocs.find((c) => c.manualTag)?.manualTag as CustomerRecord['manualTag']) || '';
  const isTest = Boolean(
    matchingDocs.some((c) => Boolean((c as any).isTest)) || (order as any).isTest === true
  );

  const baseRecord: any = {
    ...(survivor || {}),
    id: customerId,
    name: nextName,
    email: bestEmail,
    mobile: normalizedPhone,
    phone: normalizedPhone,
    normalizedPhone,
    customerType: isRegistered ? 'registered' : 'guest',
    isGuest: !isRegistered,
    isGuestAccount: !isRegistered,
    aliases,
    previousNames: aliases,
    orderIds,
    totalOrders,
    ordersCount: totalOrders,
    totalSpent,
    ...(lastOrderDate ? { lastOrderDate } : {}),
    addresses: mergedAddresses,
    savedAddresses: mergedAddresses,
    wishlist: dedupedWishlist,
    cart: mergedCart,
    isBlocked,
    ...(blockReason ? { blockReason } : {}),
    ...(manualTag ? { manualTag } : {}),
    ...(isTest ? { isTest: true } : {}),
    status: isBlocked ? 'blocked' : 'active',
    registeredAt: registeredDoc?.registeredAt || survivor?.registeredAt || earliestCreatedAt,
    createdAt: earliestCreatedAt,
    updatedAt: nowIso,
    isV2Account: true,
  };

  if (registeredDoc?.passwordHash) baseRecord.passwordHash = registeredDoc.passwordHash;
  if (registeredDoc?.password && !baseRecord.passwordHash) baseRecord.password = registeredDoc.password;
  if (registeredDoc?.uid) baseRecord.uid = registeredDoc.uid;
  if (matchingDocs.find((c) => c.telegramChatId)?.telegramChatId) {
    baseRecord.telegramChatId = matchingDocs.find((c) => c.telegramChatId)?.telegramChatId;
  }
  if (matchingDocs.find((c) => c.telegramUsername)?.telegramUsername) {
    baseRecord.telegramUsername = matchingDocs.find((c) => c.telegramUsername)?.telegramUsername;
  }

  return {
    customer: baseRecord as CustomerRecord,
    mergedDuplicateIds,
    isNew: !survivor,
  };
}

export interface AttachGuestRegistrationPayload {
  mobile: string;
  name?: string;
  email?: string;
  passwordHash?: string;
  uid?: string;
  nowIso?: string;
}

export interface AttachGuestRegistrationResult {
  conflict: boolean;
  conflictReason?: 'duplicate_account';
  customer?: CustomerRecord;
  mergedDuplicateIds: string[];
  orderIdsToRelink: string[];
  attachedFromGuest: boolean;
}

/**
 * REGISTRATION ATTACH:
 * When a guest registers or claims their phone number, attach ALL guest records & order history
 * for that phone into ONE registered customer record. Never creates a duplicate.
 */
export function attachGuestOnRegistration(
  existingCustomers: CustomerRecord[],
  allOrders: Order[],
  payload: AttachGuestRegistrationPayload
): AttachGuestRegistrationResult {
  const normalizedPhone = normalizePhoneKey(payload.mobile);
  const cleanedEmail = cleanCustomerEmail(payload.email);
  const nowIso = payload.nowIso || new Date().toISOString();

  const realCustomers = (existingCustomers || []).filter(
    (c) => Boolean(c && c.id && !isPseudoStaffCustomerId(c.id))
  );

  const registeredConflict = realCustomers.find((c) => {
    if (!isRegisteredCustomerAccount(c)) return false;
    const phoneHit =
      normalizedPhone && normalizePhoneKey(c.mobile || c.phone || c.normalizedPhone) === normalizedPhone;
    const emailHit = cleanedEmail && cleanCustomerEmail(c.email) === cleanedEmail;
    return Boolean(phoneHit || emailHit);
  });

  if (registeredConflict) {
    return {
      conflict: true,
      conflictReason: 'duplicate_account',
      mergedDuplicateIds: [],
      orderIdsToRelink: [],
      attachedFromGuest: false,
    };
  }

  const matchingGuests = realCustomers.filter(
    (c) =>
      !isRegisteredCustomerAccount(c) &&
      normalizedPhone &&
      normalizePhoneKey(c.mobile || c.phone || c.normalizedPhone) === normalizedPhone
  );

  const survivor = selectSurvivingCustomerRecord(matchingGuests, normalizedPhone, allOrders);
  const mergedDuplicateIds = matchingGuests
    .filter((c) => survivor && c.id !== survivor.id)
    .map((c) => c.id);

  const stats = computeCustomerStatsFromOrders(
    normalizedPhone,
    allOrders,
    new Set(matchingGuests.map((c) => c.id))
  );

  const regName = String(payload.name || '').trim();
  const nextName =
    regName ||
    stats.latestOrderName ||
    survivor?.name ||
    matchingGuests.find((c) => c.name && !isGenericCustomerName(c.name))?.name ||
    'Customer';

  const aliases = mergeAliasList(
    nextName,
    stats.allOrderNames,
    matchingGuests.map((c) => c.name),
    matchingGuests.flatMap((c) => (Array.isArray(c.aliases) ? c.aliases : [])),
    matchingGuests.flatMap((c) => (Array.isArray(c.previousNames) ? c.previousNames : []))
  );

  const bestEmail =
    cleanedEmail ||
    cleanCustomerEmail(survivor?.email) ||
    matchingGuests.map((c) => cleanCustomerEmail(c.email)).find(Boolean) ||
    stats.latestOrderEmail ||
    '';

  const orderAddresses = stats.matchingOrders
    .map((o) => buildAddressFromOrder(o))
    .filter(Boolean) as DeliveryAddress[];
  const mergedAddresses = mergeDeliveryAddresses(
    ...matchingGuests.map((c) => c.addresses),
    ...matchingGuests.map((c) => c.savedAddresses),
    orderAddresses
  );

  const mergedWishlist = Array.from(
    new Map(
      matchingGuests
        .flatMap((c) => (Array.isArray(c.wishlist) ? c.wishlist : []))
        .filter((w: any) => w && w.id)
        .map((w: any) => [w.id, w])
    ).values()
  );
  const mergedCart =
    matchingGuests.find((c) => Array.isArray(c.cart) && c.cart.length > 0)?.cart || [];

  const earliestCreatedAt =
    matchingGuests
      .map((c) => c.createdAt || c.registeredAt)
      .filter(Boolean)
      .sort((a, b) => parseTimestampMs(a) - parseTimestampMs(b))[0] || nowIso;

  const customerId = survivor?.id || buildPhoneCustomerId(normalizedPhone);
  const isBlocked = matchingGuests.some((c) => Boolean(c.isBlocked));
  const blockReason = matchingGuests.find((c) => c.blockReason)?.blockReason;
  const manualTag =
    (matchingGuests.find((c) => c.manualTag)?.manualTag as CustomerRecord['manualTag']) || '';
  const isTest = matchingGuests.some((c) => Boolean((c as any).isTest));

  const registeredCustomer: any = {
    ...(survivor || {}),
    id: customerId,
    name: nextName,
    email: bestEmail,
    mobile: normalizedPhone,
    phone: normalizedPhone,
    normalizedPhone,
    customerType: 'registered',
    isGuest: false,
    isGuestAccount: false,
    aliases,
    previousNames: aliases,
    orderIds: stats.orderIds,
    totalOrders: stats.totalOrders,
    ordersCount: stats.ordersCount,
    totalSpent: stats.totalSpent,
    ...(stats.lastOrderDate ? { lastOrderDate: stats.lastOrderDate } : {}),
    addresses: mergedAddresses,
    savedAddresses: mergedAddresses,
    wishlist: mergedWishlist,
    cart: mergedCart,
    isBlocked,
    ...(blockReason ? { blockReason } : {}),
    ...(manualTag ? { manualTag } : {}),
    ...(isTest ? { isTest: true } : {}),
    status: isBlocked ? 'blocked' : 'active',
    registeredAt: nowIso,
    createdAt: earliestCreatedAt,
    updatedAt: nowIso,
    isV2Account: true,
  };

  if (payload.passwordHash) registeredCustomer.passwordHash = payload.passwordHash;
  if (payload.uid) registeredCustomer.uid = payload.uid;
  delete registeredCustomer.password;

  const orderIdsToRelink = stats.matchingOrders
    .filter((o) => o.customerId !== customerId)
    .map((o) => o.id);

  return {
    conflict: false,
    customer: registeredCustomer as CustomerRecord,
    mergedDuplicateIds,
    orderIdsToRelink,
    attachedFromGuest: matchingGuests.length > 0 || stats.matchingOrders.length > 0,
  };
}

export interface OrderCustomerRepair {
  orderId: string;
  previousCustomerId?: string;
  nextCustomerId: string;
  phone: string;
}

export interface CustomerMigrationPlan {
  needsMigration: boolean;
  survivingCustomers: CustomerRecord[];
  customersToUpsert: CustomerRecord[];
  duplicateIdsToDelete: string[];
  staffPseudoIdsToDelete: string[];
  orderRepairs: OrderCustomerRepair[];
  summary: {
    inputCustomerDocs: number;
    survivingCustomerCount: number;
    duplicatesMerged: number;
    staffPseudoRemoved: number;
    missingCustomersCreated: number;
    ordersRepaired: number;
  };
}

function sameStringArray(a?: string[], b?: string[]): boolean {
  const la = Array.isArray(a) ? a : [];
  const lb = Array.isArray(b) ? b : [];
  if (la.length !== lb.length) return false;
  for (let i = 0; i < la.length; i++) {
    if (la[i] !== lb[i]) return false;
  }
  return true;
}

function customerNeedsPersistence(existing: CustomerRecord | null, next: CustomerRecord): boolean {
  if (!existing) return true;
  if (existing.name !== next.name) return true;
  if (normalizePhoneKey(existing.mobile) !== normalizePhoneKey(next.mobile)) return true;
  if (existing.mobile !== next.mobile) return true;
  if (existing.normalizedPhone !== next.normalizedPhone) return true;
  if (existing.customerType !== next.customerType) return true;
  if (Boolean(existing.isGuest) !== Boolean(next.isGuest)) return true;
  if (Boolean(existing.isGuestAccount) !== Boolean(next.isGuestAccount)) return true;
  if (!sameStringArray(existing.aliases, next.aliases)) return true;
  if (!sameStringArray(existing.orderIds, next.orderIds)) return true;
  if (Number(existing.totalOrders || 0) !== Number(next.totalOrders || 0)) return true;
  if (Number(existing.ordersCount ?? -1) !== Number(next.ordersCount ?? 0)) return true;
  if (Number(existing.totalSpent || 0) !== Number(next.totalSpent || 0)) return true;
  if ((existing.lastOrderDate || '') !== (next.lastOrderDate || '')) return true;
  return false;
}

/**
 * Idempotent one-time migration planner:
 * 1. Removes `staff-cust-*` pseudo-customers from `customers`.
 * 2. Merges duplicate customer records sharing a normalized phone into ONE surviving record.
 * 3. Creates missing guest customer records for any real orders whose phone has no customer doc.
 * 4. Drops orphaned/non-existent order references and recomputes counters strictly from real orders.
 * 5. Repairs `order.customerId` on every real order so no order references a missing/pseudo/duplicate doc.
 */
export function buildCustomerDeduplicationMigrationPlan(
  rawCustomers: CustomerRecord[],
  rawOrders: Order[],
  nowIso: string = new Date().toISOString()
): CustomerMigrationPlan {
  const staffPseudoIdsToDelete: string[] = [];
  const validCustomers: CustomerRecord[] = [];
  const seenCustIds = new Set<string>();

  for (const c of rawCustomers || []) {
    if (!c || !c.id) continue;
    if (seenCustIds.has(c.id)) continue;
    seenCustIds.add(c.id);
    if (isPseudoStaffCustomerId(c.id)) {
      staffPseudoIdsToDelete.push(c.id);
    } else {
      validCustomers.push(c);
    }
  }

  // Deduplicate orders by ID
  const ordersById = new Map<string, Order>();
  for (const o of rawOrders || []) {
    if (!o || !o.id) continue;
    const prev = ordersById.get(o.id);
    if (!prev || parseTimestampMs(o.updatedAt || o.createdAt) >= parseTimestampMs(prev.updatedAt || prev.createdAt)) {
      ordersById.set(o.id, o);
    }
  }
  const uniqueOrders = Array.from(ordersById.values());

  // Group customer docs and orders by normalized phone
  const docsByPhone = new Map<string, CustomerRecord[]>();
  const phonelessDocs: CustomerRecord[] = [];

  for (const c of validCustomers) {
    const phone = normalizePhoneKey(c.mobile || c.phone || c.normalizedPhone);
    if (!phone) {
      phonelessDocs.push(c);
      continue;
    }
    const bucket = docsByPhone.get(phone) || [];
    bucket.push(c);
    docsByPhone.set(phone, bucket);
  }

  const allPhoneKeys = new Set<string>(docsByPhone.keys());
  for (const o of uniqueOrders) {
    const phone = getOrderCanonicalPhone(o);
    if (phone) allPhoneKeys.add(phone);
  }

  const survivingCustomers: CustomerRecord[] = [];
  const customersToUpsert: CustomerRecord[] = [];
  const duplicateIdsToDelete: string[] = [];
  const survivingIdByPhone = new Map<string, string>();
  let missingCustomersCreated = 0;

  for (const phone of allPhoneKeys) {
    const groupDocs = docsByPhone.get(phone) || [];
    const survivor = selectSurvivingCustomerRecord(groupDocs, phone, uniqueOrders);

    for (const doc of groupDocs) {
      if (survivor && doc.id !== survivor.id) {
        duplicateIdsToDelete.push(doc.id);
      }
    }

    const candidateIds = new Set(groupDocs.map((c) => c.id));
    const stats = computeCustomerStatsFromOrders(phone, uniqueOrders, candidateIds);
    const registeredDoc = groupDocs.find(isRegisteredCustomerAccount) || null;
    const isRegistered = Boolean(registeredDoc);

    // Owner's rule: name merges/updates to the most recent order's name; earlier names stay as aliases.
    const latestDocByTime = [...groupDocs].sort(
      (a, b) =>
        parseTimestampMs(b.updatedAt || b.createdAt || b.registeredAt) -
        parseTimestampMs(a.updatedAt || a.createdAt || a.registeredAt)
    )[0];

    const primaryName =
      stats.latestOrderName ||
      (latestDocByTime?.name && !isGenericCustomerName(latestDocByTime.name)
        ? latestDocByTime.name.trim()
        : '') ||
      (survivor?.name && !isGenericCustomerName(survivor.name) ? survivor.name.trim() : '') ||
      latestDocByTime?.name?.trim() ||
      survivor?.name?.trim() ||
      'Guest Customer';

    const aliases = mergeAliasList(
      primaryName,
      stats.allOrderNames,
      groupDocs.map((c) => c.name),
      groupDocs.flatMap((c) => (Array.isArray(c.aliases) ? c.aliases : [])),
      groupDocs.flatMap((c) => (Array.isArray(c.previousNames) ? c.previousNames : []))
    );

    const bestEmail =
      cleanCustomerEmail(registeredDoc?.email) ||
      cleanCustomerEmail(survivor?.email) ||
      groupDocs.map((c) => cleanCustomerEmail(c.email)).find(Boolean) ||
      stats.latestOrderEmail ||
      '';

    const orderAddresses = stats.matchingOrders
      .map((o) => buildAddressFromOrder(o))
      .filter(Boolean) as DeliveryAddress[];
    const mergedAddresses = mergeDeliveryAddresses(
      ...groupDocs.map((c) => c.addresses),
      ...groupDocs.map((c) => c.savedAddresses),
      orderAddresses
    );

    const mergedWishlist = Array.from(
      new Map(
        groupDocs
          .flatMap((c) => (Array.isArray(c.wishlist) ? c.wishlist : []))
          .filter((w: any) => w && w.id)
          .map((w: any) => [w.id, w])
      ).values()
    );
    const mergedCart =
      (survivor?.cart && survivor.cart.length > 0
        ? survivor.cart
        : groupDocs.find((c) => Array.isArray(c.cart) && c.cart.length > 0)?.cart) || [];

    const earliestDate =
      [
        ...groupDocs.map((c) => c.createdAt || c.registeredAt),
        ...stats.matchingOrders.map((o) => o.createdAt),
      ]
        .filter(Boolean)
        .sort((a, b) => parseTimestampMs(a) - parseTimestampMs(b))[0] || nowIso;

    const customerId = survivor?.id || buildPhoneCustomerId(phone);
    survivingIdByPhone.set(phone, customerId);

    const isBlocked = groupDocs.some((c) => Boolean(c.isBlocked));
    const blockReason = groupDocs.find((c) => c.blockReason)?.blockReason;
    const manualTag =
      (groupDocs.find((c) => c.manualTag)?.manualTag as CustomerRecord['manualTag']) || '';
    const allMatchingOrdersAreTest =
      stats.matchingOrders.length > 0 &&
      stats.matchingOrders.every((o) => Boolean((o as any).isTest));
    const isTest = Boolean(
      groupDocs.some((c) => Boolean((c as any).isTest)) || allMatchingOrdersAreTest
    );

    const mergedRecord: any = {
      ...(survivor || {}),
      id: customerId,
      name: primaryName,
      email: bestEmail,
      mobile: phone,
      phone,
      normalizedPhone: phone,
      customerType: isRegistered ? 'registered' : 'guest',
      isGuest: !isRegistered,
      isGuestAccount: !isRegistered,
      aliases,
      previousNames: aliases,
      orderIds: stats.orderIds,
      totalOrders: stats.totalOrders,
      ordersCount: stats.ordersCount,
      totalSpent: stats.totalSpent,
      ...(stats.lastOrderDate ? { lastOrderDate: stats.lastOrderDate } : {}),
      addresses: mergedAddresses,
      savedAddresses: mergedAddresses,
      wishlist: mergedWishlist,
      cart: mergedCart,
      isBlocked,
      ...(blockReason ? { blockReason } : {}),
      ...(manualTag ? { manualTag } : {}),
      ...(isTest ? { isTest: true } : {}),
      status: isBlocked ? 'blocked' : 'active',
      registeredAt: registeredDoc?.registeredAt || survivor?.registeredAt || earliestDate,
      createdAt: earliestDate,
      updatedAt: survivor?.updatedAt || nowIso,
      isV2Account: true,
    };

    // Strip stale lastOrderDate if there are no real orders
    if (!stats.lastOrderDate) {
      delete mergedRecord.lastOrderDate;
    }

    if (registeredDoc?.passwordHash) mergedRecord.passwordHash = registeredDoc.passwordHash;
    if (registeredDoc?.password && !mergedRecord.passwordHash) {
      mergedRecord.password = registeredDoc.password;
    }
    if (registeredDoc?.uid) mergedRecord.uid = registeredDoc.uid;
    const tgChatId = groupDocs.find((c) => c.telegramChatId)?.telegramChatId;
    const tgUsername = groupDocs.find((c) => c.telegramUsername)?.telegramUsername;
    if (tgChatId) mergedRecord.telegramChatId = tgChatId;
    if (tgUsername) mergedRecord.telegramUsername = tgUsername;

    const finalRecord = mergedRecord as CustomerRecord;
    survivingCustomers.push(finalRecord);

    if (!survivor) {
      missingCustomersCreated += 1;
      finalRecord.updatedAt = nowIso;
      customersToUpsert.push(finalRecord);
    } else if (groupDocs.length > 1 || customerNeedsPersistence(survivor, finalRecord)) {
      finalRecord.updatedAt = nowIso;
      customersToUpsert.push(finalRecord);
    }
  }

  // Keep any phoneless legacy docs untouched (only cleaning stale stats from real orders)
  for (const doc of phonelessDocs) {
    const stats = computeCustomerStatsFromOrders('', uniqueOrders, new Set([doc.id]));
    const isReg = isRegisteredCustomerAccount(doc);
    const cleaned: CustomerRecord = {
      ...doc,
      customerType: isReg ? 'registered' : 'guest',
      isGuest: !isReg,
      isGuestAccount: !isReg,
      orderIds: stats.orderIds,
      totalOrders: stats.totalOrders,
      ordersCount: stats.ordersCount,
      totalSpent: stats.totalSpent,
      lastOrderDate: stats.lastOrderDate,
      aliases: mergeAliasList(doc.name, doc.aliases, doc.previousNames),
      previousNames: mergeAliasList(doc.name, doc.aliases, doc.previousNames),
      isV2Account: true,
    };
    if (!stats.lastOrderDate) delete cleaned.lastOrderDate;
    survivingCustomers.push(cleaned);
    if (customerNeedsPersistence(doc, cleaned)) {
      cleaned.updatedAt = nowIso;
      customersToUpsert.push(cleaned);
    }
  }

  // Repair every real order whose customerId does not point to its phone's surviving customer record
  const orderRepairs: OrderCustomerRepair[] = [];
  for (const o of uniqueOrders) {
    const phone = getOrderCanonicalPhone(o);
    if (!phone) continue;
    const survivingId = survivingIdByPhone.get(phone);
    if (!survivingId) continue;
    if (o.customerId !== survivingId) {
      orderRepairs.push({
        orderId: o.id,
        previousCustomerId: o.customerId,
        nextCustomerId: survivingId,
        phone,
      });
    }
  }

  const needsMigration =
    customersToUpsert.length > 0 ||
    duplicateIdsToDelete.length > 0 ||
    staffPseudoIdsToDelete.length > 0 ||
    orderRepairs.length > 0;

  return {
    needsMigration,
    survivingCustomers,
    customersToUpsert,
    duplicateIdsToDelete,
    staffPseudoIdsToDelete,
    orderRepairs,
    summary: {
      inputCustomerDocs: (rawCustomers || []).length,
      survivingCustomerCount: survivingCustomers.length,
      duplicatesMerged: duplicateIdsToDelete.length,
      staffPseudoRemoved: staffPseudoIdsToDelete.length,
      missingCustomersCreated,
      ordersRepaired: orderRepairs.length,
    },
  };
}
