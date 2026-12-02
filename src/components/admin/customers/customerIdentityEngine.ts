import type {
  CustomerRecord,
  CustomerStaffNote,
  Order,
  Product,
  Review,
  StockLog,
} from '../../../types';
import {
  deduplicateOrdersById,
  getCanonicalOrderBucket,
} from '../../../utils/salesAnalytics';
import {
  getNormalizedOrderItems,
  matchProductForOrderItem,
  toBnDigits,
} from '../../../utils/inventoryEngine';
import {
  OrdersOverTimePoint,
  formatPerfDate,
  formatPerfDateTime,
  formatPerfNumber,
  formatPerfTaka,
  getStatusLabelAndTone,
  maskPhoneBangla,
} from '../products/productPerformanceEngine';
import { getRealCustomerEmail } from '../../../utils/customerEmailPlaceholder';
import {
  isRegisteredCustomerAccount,
  mergeAliasList,
} from '../../../utils/customerPhoneIdentity';

export type CustomerPerformanceTab =
  | 'overview'
  | 'spending'
  | 'payments'
  | 'landing-pages'
  | 'orders'
  | 'products'
  | 'delivery'
  | 'returns-issues'
  | 'reviews'
  | 'timeline';

export interface CustomerAddressUsage {
  key: string;
  fullAddress: string;
  district: string;
  division: string;
  usageCount: number;
  lastUsedAt: string;
  source: 'order' | 'saved';
}

export interface ResolvedCustomerIdentity {
  identityKey: string;
  primaryPhone: string;
  alternatePhones: string[];
  allPhones: string[];
  displayName: string;
  namesUsed: string[];
  email: string;
  allEmails: string[];
  isAccount: boolean;
  primaryAccount: CustomerRecord | null;
  accountRecords: CustomerRecord[];
  orders: Order[];
  firstOrderDate: string | null;
  lastOrderDate: string | null;
  accountCreatedAt: string | null;
  primaryAddress: string;
  primaryDistrict: string;
  addressesUsed: CustomerAddressUsage[];
  totalOrders: number;
  deliveredOrders: number;
  netSpend: number;
  isBlocked: boolean;
  blockReason?: string;
  wishlistCount: number;
  isPanelBuyer: boolean;
}

export interface MonthlySpendPoint {
  key: string;
  label: string;
  amount: number;
  ordersCount: number;
}

export interface CategorySpendRow {
  category: string;
  amount: number;
  units: number;
  ordersCount: number;
  color: string;
}

export interface CouponUsageRow {
  code: string;
  timesUsed: number;
  totalDiscount: number;
}

export interface CustomerLandingPageRow {
  key: string;
  slug: string;
  title: string;
  ordersCount: number;
  netSpend: number;
  orders: Order[];
}

export interface CustomerPurchasedProductRow {
  key: string;
  productId: string;
  name: string;
  category: string;
  image: string;
  timesBought: number;
  totalUnits: number;
  totalSpent: number;
  lastBoughtAt: string;
}

export interface CustomerDeliveryRow {
  orderId: string;
  orderDate: string;
  deliveredDate: string;
  courierName: string;
  trackingNumber: string;
  trackingUrl: string;
  address: string;
  district: string;
  totalAmount: number;
  placedName: string;
  placedPhoneRaw: string;
}

export interface CustomerIssueOrderRow {
  order: Order;
  orderId: string;
  createdAt: string;
  status: string;
  placedName: string;
  placedPhoneRaw: string;
  totalAmount: number;
  units: number;
  reason: string;
  disposition: string;
}

export interface CustomerOwnOrderNote {
  id: string;
  orderId: string;
  text: string;
  createdAt: string;
  orderStatus: string;
}

export interface CustomerTimelineItem {
  id: string;
  timestamp: string;
  timestampMs: number;
  kind:
    | 'account_created'
    | 'order_placed'
    | 'order_confirmed'
    | 'order_shipped'
    | 'order_delivered'
    | 'order_cancelled'
    | 'order_returned'
    | 'order_status'
    | 'staff_note'
    | 'review';
  title: string;
  detail: string;
  orderId?: string;
  actor?: string;
}

export interface CustomerPerformanceData {
  identity: ResolvedCustomerIdentity;

  // Exact 11 Overview stats
  totalOrders: number;
  deliveredCount: number;
  pendingCount: number;
  cancelledCount: number;
  returnedCount: number;
  confirmedCount: number;
  totalSpend: number;
  averageOrderValue: number;
  lastPurchaseDate: string | null;
  firstPurchaseDate: string | null;
  lifetimeValue: number;
  isRepeatBuyer: boolean;

  // Overview charts & recent
  ordersOverTime: OrdersOverTimePoint[];
  statusSlices: Array<{ label: string; value: number; color: string }>;
  recentOrders: Order[];

  // Spending Analytics
  monthlySpend: MonthlySpendPoint[];
  spendByCategory: CategorySpendRow[];

  // Payments & Finance
  totalValidOrderValue: number;
  totalPaid: number;
  totalDue: number;
  totalAdvance: number;
  couponsUsed: CouponUsageRow[];
  totalDiscountTaken: number;

  // Landing Page Orders
  landingPages: CustomerLandingPageRow[];
  landingPageOrdersTotal: number;

  // Purchased Products
  purchasedProducts: CustomerPurchasedProductRow[];

  // Delivery History
  deliveries: CustomerDeliveryRow[];

  // Returns & Issues (merged tab: Returns + Lost + Damage)
  returnedOrders: CustomerIssueOrderRow[];
  lostOrders: CustomerIssueOrderRow[];
  lostStockLogs: StockLog[];
  damagedOrders: CustomerIssueOrderRow[];
  damageStockLogs: StockLog[];
  totalIssuesCount: number;

  // Reviews
  reviews: Review[];
  averageReviewRating: number | null;

  // Notes (slide-over drawer)
  staffNotes: CustomerStaffNote[];
  customerOwnNotes: CustomerOwnOrderNote[];

  // Activity Timeline
  timeline: CustomerTimelineItem[];
}

const DHAKA_TZ = 'Asia/Dhaka';

const BN_TO_EN_DIGITS: Record<string, string> = {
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

const SOFT_CATEGORY_COLORS = [
  '#0F766E',
  '#4F46E5',
  '#D97706',
  '#0284C7',
  '#7C3AED',
  '#059669',
  '#E11D48',
  '#EA580C',
  '#0891B2',
];

/**
 * Normalizes any Bangladesh phone format into canonical 11-digit `01XXXXXXXXX`.
 * - `01712345678`, `8801712345678`, `+8801712345678`, `008801712345678`, `+880 1712-345678`,
 *   Bangla digits `০১৭১২৩৪৫৬৭৮`, and 10-digit `1712345678` all produce `01712345678`.
 */
export function normalizeCustomerPhone(raw: string | null | undefined): string {
  if (!raw) return '';
  const ascii = String(raw).replace(/[০-৯]/g, (ch) => BN_TO_EN_DIGITS[ch] || ch);
  let digits = ascii.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('008801') && digits.length === 15) {
    digits = digits.slice(4);
  } else if (digits.startsWith('8801') && digits.length === 13) {
    digits = digits.slice(2);
  } else if (digits.startsWith('880') && digits.length >= 12 && digits.slice(2).startsWith('01')) {
    digits = digits.slice(2, 13);
  } else if (digits.length === 10 && /^1[3-9]\d{8}$/.test(digits)) {
    digits = `0${digits}`;
  }

  if (/^01[3-9]\d{8}$/.test(digits)) {
    return digits;
  }

  return digits.length >= 7 ? digits : '';
}

export function normalizeCustomerEmail(raw: string | null | undefined): string {
  const real = getRealCustomerEmail(raw);
  if (!real || !real.includes('.')) return '';
  return real.toLowerCase();
}

export function getWhatsAppPhoneDigits(rawPhone: string | null | undefined): string {
  const normalized = normalizeCustomerPhone(rawPhone);
  if (!normalized) return '';
  if (/^01[3-9]\d{8}$/.test(normalized)) {
    return `88${normalized}`;
  }
  return normalized;
}

export function getOrderPrimaryPhone(order: Order): string {
  return normalizeCustomerPhone(
    order.customerMobile ||
      order.customerPhone ||
      order.phone ||
      order.mobile ||
      order.deliveryMobile
  );
}

export function getOrderRawPhone(order: Order): string {
  return String(
    order.customerMobile ||
      order.customerPhone ||
      order.phone ||
      order.mobile ||
      order.deliveryMobile ||
      ''
  ).trim();
}

export function isRegisteredCustomerRecord(c: CustomerRecord): boolean {
  return isRegisteredCustomerAccount(c);
}

function parseTs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function getDhakaDateKey(ms: number): string {
  const d = new Date(ms);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const day = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${day}`;
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function formatMonthLabel(monthKey: string, isBn: boolean): string {
  const [y, m] = monthKey.split('-');
  const dt = new Date(Number(y), Math.max(0, Number(m) - 1), 1);
  if (Number.isNaN(dt.getTime())) return monthKey;
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      month: 'short',
      year: '2-digit',
    }).format(dt);
  } catch {
    return monthKey;
  }
}

function formatDayLabel(dateKey: string, isBn: boolean): string {
  const dt = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateKey;
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
    }).format(dt);
  } catch {
    return dateKey.slice(5);
  }
}

function isOrderMarkedLost(order: Order): boolean {
  const fields = [
    order.orderStatus,
    (order as any).fulfillmentStatus,
    order.adminNotes,
    order.notes,
    ...(Array.isArray(order.timeline)
      ? order.timeline.map((t) => `${t.status} ${t.note || ''}`)
      : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return (
    /\blost\b/.test(fields) ||
    fields.includes('parcel lost') ||
    fields.includes('হারানো') ||
    fields.includes('লস্ট')
  );
}

function isOrderMarkedDamaged(order: Order): boolean {
  const disp = String((order as any).returnStockDisposition || '').toLowerCase();
  if (disp === 'damaged' || disp === 'damage') return true;
  const fields = [
    order.adminNotes,
    order.notes,
    ...(Array.isArray(order.timeline)
      ? order.timeline.map((t) => `${t.status} ${t.note || ''}`)
      : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return (
    /\bdamaged?\b/.test(fields) ||
    fields.includes('ড্যামেজ') ||
    fields.includes('ক্ষতিগ্রস্ত') ||
    fields.includes('নষ্ট')
  );
}

function extractOrderIssueReason(order: Order): string {
  const direct = String(
    (order as any).returnReason ||
      (order as any).cancelReason ||
      order.adminNotes ||
      order.notes ||
      ''
  ).trim();
  if (direct) return direct;
  if (Array.isArray(order.timeline)) {
    for (let i = order.timeline.length - 1; i >= 0; i--) {
      const note = String(order.timeline[i]?.note || '').trim();
      if (note) return note;
    }
  }
  return '';
}

function isPanelOrder(order: Order): boolean {
  const items = Array.isArray(order.items) ? order.items : [];
  return items.some((it: any) => {
    const name = String(it?.productName || it?.name || '').toLowerCase();
    return (
      name.includes('panel') ||
      name.includes('website') ||
      name.includes('software') ||
      name.includes('script') ||
      name.includes('subscription') ||
      name.includes('license') ||
      name.includes('package') ||
      name.includes('domain') ||
      name.includes('hosting')
    );
  });
}

function buildOrderAddressString(order: Order): {
  fullAddress: string;
  district: string;
  division: string;
} {
  const full = String(
    order.fullAddress ||
      order.deliveryAddress ||
      order.shippingAddress ||
      order.address ||
      [order.houseRoad, order.area, order.upazila, order.district, order.division]
        .filter(Boolean)
        .join(', ')
  ).trim();
  const district = String(order.district || '').trim();
  const division = String(order.division || order.customerDivision || '').trim();
  return { fullAddress: full, district, division };
}

/**
 * Union-Find (Disjoint-Set) Customer Identity Resolver
 *
 * Implements all 7 identity guarantees strictly at read/compute time without mutating stored orders:
 * 1. Guest orders create/contribute to a customer profile automatically.
 * 2. Same normalized phone with different names -> ONE customer profile; `namesUsed` keeps all names,
 *    latest name is `displayName`.
 * 3. Guest history + account with matching normalized phone -> auto-merged into Account profile.
 * 4. Account email attaches on phone match; same email appearing with a new phone attaches that
 *    number as an alternate phone on the same profile.
 * 5. Different phone + different email/account -> strictly separate customer profiles.
 * 6. Phone normalization treats 01..., 8801..., +8801... as identical.
 * 7. Stored orders are NEVER rewritten.
 */
export function resolveCustomerIdentities(
  customers: CustomerRecord[],
  orders: Order[]
): ResolvedCustomerIdentity[] {
  const realCustomers = (customers || []).filter(
    (c) => Boolean(c && c.id && !c.id.startsWith('staff-cust-'))
  );
  const uniqueOrders = deduplicateOrdersById(orders || []);

  type Node =
    | { kind: 'customer'; record: CustomerRecord; phone: string; email: string }
    | { kind: 'order'; record: Order; phone: string; email: string };

  const nodes: Node[] = [];
  for (const c of realCustomers) {
    const phone = normalizeCustomerPhone(c.mobile || c.phone);
    const email = normalizeCustomerEmail(c.email);
    nodes.push({ kind: 'customer', record: c, phone, email });
  }
  for (const o of uniqueOrders) {
    const phone = getOrderPrimaryPhone(o);
    const email = normalizeCustomerEmail(o.customerEmail);
    // Only create/link order nodes if they have at least a phone, email, or real non-guest customerId
    if (!phone && !email && (!o.customerId || o.customerId === 'cust-guest')) {
      continue;
    }
    nodes.push({ kind: 'order', record: o, phone, email });
  }

  const parent = nodes.map((_, i) => i);
  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    let cur = x;
    while (parent[cur] !== root) {
      const next = parent[cur];
      parent[cur] = root;
      cur = next;
    }
    return root;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // Identity merging rule: records merge ONLY on identical verified normalized mobile
  // (the store's canonical identity key). Never merge distinct people by email.
  const firstByPhone = new Map<string, number>();
  const customerIndexById = new Map<string, number>();

  nodes.forEach((node, idx) => {
    if (node.kind === 'customer') {
      customerIndexById.set(node.record.id, idx);
    }
    if (node.phone) {
      const prev = firstByPhone.get(node.phone);
      if (prev !== undefined) union(prev, idx);
      else firstByPhone.set(node.phone, idx);
    }
  });

  // Link orders that carry a real non-guest customerId directly matching a CustomerRecord
  // ONLY when they do not carry a conflicting different verified mobile number.
  nodes.forEach((node, idx) => {
    if (node.kind === 'order') {
      const cid = String(node.record.customerId || '').trim();
      if (cid && cid !== 'cust-guest' && !cid.toLowerCase().startsWith('guest')) {
        const custIdx = customerIndexById.get(cid);
        if (custIdx !== undefined) {
          const custPhone = nodes[custIdx].phone;
          if (!node.phone || !custPhone || node.phone === custPhone) {
            union(custIdx, idx);
          }
        }
      }
    }
  });

  // Group nodes by Union-Find root
  const clusters = new Map<number, { accounts: CustomerRecord[]; orders: Order[] }>();
  nodes.forEach((node, idx) => {
    const root = find(idx);
    let bucket = clusters.get(root);
    if (!bucket) {
      bucket = { accounts: [], orders: [] };
      clusters.set(root, bucket);
    }
    if (node.kind === 'customer') bucket.accounts.push(node.record);
    else bucket.orders.push(node.record);
  });

  const identities: ResolvedCustomerIdentity[] = [];

  for (const cluster of clusters.values()) {
    // Sort orders newest first (without mutating stored orders)
    const sortedOrders = [...cluster.orders].sort(
      (a, b) => parseTs(b.createdAt || b.updatedAt) - parseTs(a.createdAt || a.updatedAt)
    );

    // Sort accounts: registered accounts first, then newest
    const sortedAccounts = [...cluster.accounts].sort((a, b) => {
      const regDiff =
        Number(isRegisteredCustomerRecord(b)) - Number(isRegisteredCustomerRecord(a));
      if (regDiff !== 0) return regDiff;
      return (
        parseTs(b.createdAt || b.registeredAt) - parseTs(a.createdAt || a.registeredAt)
      );
    });

    const primaryAccount = sortedAccounts[0] || null;
    const isAccount = sortedAccounts.some(isRegisteredCustomerRecord);

    // Collect phones (prefer registered account phone or latest order phone as primary)
    const phoneOrder: string[] = [];
    const addPhone = (raw?: string) => {
      const p = normalizeCustomerPhone(raw);
      if (p && !phoneOrder.includes(p)) phoneOrder.push(p);
    };
    if (primaryAccount) addPhone(primaryAccount.mobile || primaryAccount.phone);
    for (const o of sortedOrders) addPhone(getOrderPrimaryPhone(o));
    for (const acc of sortedAccounts) addPhone(acc.mobile || acc.phone);

    const primaryPhone = phoneOrder[0] || '';
    const alternatePhones = phoneOrder.slice(1);

    // Collect emails (prefer registered account email, then latest order email)
    const emailList: string[] = [];
    const addEmail = (raw?: string) => {
      const e = normalizeCustomerEmail(raw);
      if (e && !emailList.includes(e)) emailList.push(e);
    };
    for (const acc of sortedAccounts) addEmail(acc.email);
    for (const o of sortedOrders) addEmail(o.customerEmail);
    const primaryEmail = emailList[0] || '';

    // Collect names chronologically: latest real order's name wins as displayName;
    // earlier order names, merged account names, and stored aliases remain visible under "আগের নাম".
    const orderNamesNewestFirst: string[] = [];
    for (const o of sortedOrders) {
      const n = String(o.customerName || o.deliveryName || '').trim();
      if (n) orderNamesNewestFirst.push(n);
    }

    const accountNamesNewestFirst = [...sortedAccounts]
      .sort(
        (a, b) =>
          parseTs((b as any).updatedAt || b.createdAt || b.registeredAt) -
          parseTs((a as any).updatedAt || a.createdAt || a.registeredAt)
      )
      .map((acc) => String(acc.name || '').trim())
      .filter(Boolean);

    const storedAliases = sortedAccounts.flatMap((acc) => [
      ...(Array.isArray(acc.aliases) ? acc.aliases : []),
      ...(Array.isArray(acc.previousNames) ? acc.previousNames : []),
    ]);

    const displayName =
      orderNamesNewestFirst[0] ||
      accountNamesNewestFirst[0] ||
      primaryPhone ||
      primaryEmail ||
      'Customer';

    const aliasNames = mergeAliasList(
      displayName,
      orderNamesNewestFirst.slice(1),
      accountNamesNewestFirst,
      storedAliases
    );
    const namesUsed = [displayName, ...aliasNames];

    // Dates
    const orderTimestamps = sortedOrders
      .map((o) => ({ iso: o.createdAt || o.updatedAt || '', ts: parseTs(o.createdAt || o.updatedAt) }))
      .filter((x) => x.ts > 0);
    const lastOrderDate = orderTimestamps.length > 0 ? orderTimestamps[0].iso : null;
    const firstOrderDate =
      orderTimestamps.length > 0 ? orderTimestamps[orderTimestamps.length - 1].iso : null;

    const accountDates = sortedAccounts
      .map((a) => ({ iso: a.registeredAt || a.createdAt || '', ts: parseTs(a.registeredAt || a.createdAt) }))
      .filter((x) => x.ts > 0)
      .sort((a, b) => a.ts - b.ts);
    const accountCreatedAt = accountDates.length > 0 ? accountDates[0].iso : null;

    // Addresses used (orders + saved addresses, deduplicated)
    const addrMap = new Map<string, CustomerAddressUsage>();
    for (const o of sortedOrders) {
      const { fullAddress, district, division } = buildOrderAddressString(o);
      if (!fullAddress && !district) continue;
      const addrText = fullAddress || [district, division].filter(Boolean).join(', ');
      const key = `${addrText.toLowerCase().replace(/\s+/g, ' ')}|${district.toLowerCase()}`;
      const existing = addrMap.get(key);
      if (existing) {
        existing.usageCount += 1;
        if (parseTs(o.createdAt) > parseTs(existing.lastUsedAt)) {
          existing.lastUsedAt = o.createdAt || existing.lastUsedAt;
        }
      } else {
        addrMap.set(key, {
          key,
          fullAddress: addrText,
          district,
          division,
          usageCount: 1,
          lastUsedAt: o.createdAt || '',
          source: 'order',
        });
      }
    }
    for (const acc of sortedAccounts) {
      const saved = [
        ...(Array.isArray(acc.addresses) ? acc.addresses : []),
        ...(Array.isArray(acc.savedAddresses) ? acc.savedAddresses : []),
      ];
      for (const a of saved as any[]) {
        const fullAddress = String(a?.fullAddress || a?.address || '').trim();
        const district = String(a?.district || '').trim();
        const division = String(a?.division || '').trim();
        if (!fullAddress && !district) continue;
        const addrText = fullAddress || [district, division].filter(Boolean).join(', ');
        const key = `${addrText.toLowerCase().replace(/\s+/g, ' ')}|${district.toLowerCase()}`;
        if (!addrMap.has(key)) {
          addrMap.set(key, {
            key,
            fullAddress: addrText,
            district,
            division,
            usageCount: 0,
            lastUsedAt: acc.createdAt || acc.registeredAt || '',
            source: 'saved',
          });
        }
      }
    }
    const addressesUsed = Array.from(addrMap.values()).sort(
      (a, b) => parseTs(b.lastUsedAt) - parseTs(a.lastUsedAt) || b.usageCount - a.usageCount
    );
    const primaryAddress = addressesUsed[0]?.fullAddress || '';
    const primaryDistrict =
      addressesUsed.find((a) => a.district)?.district ||
      addressesUsed.find((a) => a.division)?.division ||
      '';

    // Quick summary figures
    let deliveredOrders = 0;
    let netSpend = 0;
    for (const o of sortedOrders) {
      const b = getCanonicalOrderBucket(o);
      if (b === 'delivered') deliveredOrders += 1;
      if (b !== 'cancelled' && b !== 'spam' && b !== 'returned' && b !== 'failed_delivery') {
        netSpend += Math.max(0, Number(o.totalAmount) || 0);
      }
    }

    const identityKey = primaryPhone
      ? `phone:${primaryPhone}`
      : primaryEmail
      ? `email:${primaryEmail}`
      : `id:${primaryAccount?.id || sortedOrders[0]?.id || 'unknown'}`;

    const isBlocked = sortedAccounts.some((a) => Boolean(a.isBlocked));
    const blockReason = sortedAccounts.find((a) => a.blockReason)?.blockReason;
    const wishlistSet = new Set<string>();
    for (const acc of sortedAccounts) {
      if (Array.isArray(acc.wishlist)) {
        acc.wishlist.forEach((w: any) => {
          const wid = typeof w === 'string' ? w : w?.id;
          if (wid) wishlistSet.add(wid);
        });
      }
    }
    const isPanelBuyer =
      sortedAccounts.some(
        (a) => Boolean(a.isPanelPurchased) || (Array.isArray(a.panelPurchases) && a.panelPurchases.length > 0)
      ) || sortedOrders.some(isPanelOrder);

    identities.push({
      identityKey,
      primaryPhone,
      alternatePhones,
      allPhones: phoneOrder,
      displayName,
      namesUsed,
      email: primaryEmail,
      allEmails: emailList,
      isAccount,
      primaryAccount,
      accountRecords: sortedAccounts,
      orders: sortedOrders,
      firstOrderDate,
      lastOrderDate,
      accountCreatedAt,
      primaryAddress,
      primaryDistrict,
      addressesUsed,
      totalOrders: sortedOrders.length,
      deliveredOrders,
      netSpend,
      isBlocked,
      blockReason,
      wishlistCount: wishlistSet.size,
      isPanelBuyer,
    });
  }

  // Sort customers: most recent activity (lastOrderDate or accountCreatedAt) first
  identities.sort((a, b) => {
    const tsA = Math.max(parseTs(a.lastOrderDate), parseTs(a.accountCreatedAt));
    const tsB = Math.max(parseTs(b.lastOrderDate), parseTs(b.accountCreatedAt));
    return tsB - tsA || b.totalOrders - a.totalOrders;
  });

  return identities;
}

export function findCustomerIdentity(
  identities: ResolvedCustomerIdentity[],
  keyOrIdentifier: string | null | undefined
): ResolvedCustomerIdentity | null {
  const raw = String(keyOrIdentifier || '').trim();
  if (!raw) return null;

  // 1. Exact identityKey match
  const exact = identities.find((id) => id.identityKey === raw);
  if (exact) return exact;

  // 2. Normalized phone match (handles `phone:017...`, `017...`, `+88017...`, `88017...`)
  const strippedPhone = raw.startsWith('phone:') ? raw.slice(6) : raw;
  const normPhone = normalizeCustomerPhone(strippedPhone);
  if (normPhone) {
    const byPhone = identities.find((id) => id.allPhones.includes(normPhone));
    if (byPhone) return byPhone;
  }

  // 3. Normalized email match
  const strippedEmail = raw.startsWith('email:') ? raw.slice(6) : raw;
  const normEmail = normalizeCustomerEmail(strippedEmail);
  if (normEmail) {
    const byEmail = identities.find((id) => id.allEmails.includes(normEmail));
    if (byEmail) return byEmail;
  }

  // 4. CustomerRecord ID match
  const strippedId = raw.startsWith('id:') ? raw.slice(3) : raw;
  const byAccId = identities.find((id) =>
    id.accountRecords.some((a) => a.id === strippedId || a.id === raw)
  );
  if (byAccId) return byAccId;

  return null;
}

function detectOrderLandingPage(
  order: Order,
  products: Product[]
): { key: string; slug: string; title: string } | null {
  const explicitSlug = String((order as any).landingPageSlug || '').trim();
  if (explicitSlug) {
    const matchedProd = products.find(
      (p) =>
        (p.landingPage?.slug || '').toLowerCase() === explicitSlug.toLowerCase() ||
        p.id.toLowerCase() === explicitSlug.toLowerCase()
    );
    return {
      key: `lp:${explicitSlug.toLowerCase()}`,
      slug: explicitSlug,
      title:
        matchedProd?.landingPage?.headline ||
        matchedProd?.banglaName ||
        matchedProd?.name ||
        explicitSlug,
    };
  }

  const attr = order.attribution;
  const urls = [
    attr?.lastTouch?.landingUrl,
    attr?.lastTouch?.landingPage,
    attr?.firstTouch?.landingUrl,
    attr?.firstTouch?.landingPage,
    (order as any).landingUrl,
  ]
    .filter(Boolean)
    .map((v) => String(v).trim());

  // 1. Check explicit `lp=<slug>` query param or configured product landing page slug
  for (const url of urls) {
    const lower = url.toLowerCase();
    const lpMatch = lower.match(/[?&]lp=([^&#]+)/);
    if (lpMatch && lpMatch[1]) {
      const slug = decodeURIComponent(lpMatch[1]).trim();
      const matchedProd = products.find(
        (p) =>
          (p.landingPage?.slug || '').toLowerCase() === slug.toLowerCase() ||
          p.id.toLowerCase() === slug.toLowerCase()
      );
      return {
        key: `lp:${slug.toLowerCase()}`,
        slug,
        title:
          matchedProd?.landingPage?.headline ||
          matchedProd?.banglaName ||
          matchedProd?.name ||
          slug,
      };
    }

    for (const p of products) {
      const pSlug = (p.landingPage?.slug || '').trim().toLowerCase();
      if (pSlug && (lower.includes(`/${pSlug}`) || lower === pSlug)) {
        return {
          key: `lp:${pSlug}`,
          slug: p.landingPage?.slug || pSlug,
          title: p.landingPage?.headline || p.banglaName || p.name,
        };
      }
    }
  }

  // 2. Fallback: orderSource explicitly tagged as Landing Page
  const src = String(order.orderSource || '').toLowerCase();
  if (src.includes('landing') || src.includes('funnel')) {
    const firstItem = (Array.isArray(order.items) ? order.items[0] : null) as any;
    const matchedProd = firstItem ? matchProductForOrderItem(products, firstItem) : null;
    const slug = matchedProd?.landingPage?.slug || matchedProd?.slug || firstItem?.productId || 'landing-page';
    return {
      key: `lp:${String(slug).toLowerCase()}`,
      slug: String(slug),
      title:
        matchedProd?.landingPage?.headline ||
        matchedProd?.banglaName ||
        matchedProd?.name ||
        String(firstItem?.productName || firstItem?.name || 'Landing Page'),
    };
  }

  return null;
}

export function computeCustomerPerformance(params: {
  identity: ResolvedCustomerIdentity;
  products: Product[];
  reviews: Review[];
  stockLogs: StockLog[];
  staffNotes: CustomerStaffNote[];
  isBn: boolean;
}): CustomerPerformanceData {
  const { identity, products, reviews, stockLogs, staffNotes, isBn } = params;
  const orders = identity.orders; // Already sorted newest first, immutable

  // 1. Exact 11 Overview Stats
  let deliveredCount = 0;
  let pendingCount = 0;
  let cancelledCount = 0;
  let returnedCount = 0;
  let confirmedCount = 0;

  let totalSpend = 0; // Net of cancels & returns
  let validOrdersCount = 0;
  let lifetimeValue = 0; // Delivered revenue

  for (const order of orders) {
    const bucket = getCanonicalOrderBucket(order);
    const amount = Math.max(0, Number(order.totalAmount) || 0);

    if (bucket === 'delivered') {
      deliveredCount += 1;
      totalSpend += amount;
      validOrdersCount += 1;
      lifetimeValue += amount;
    } else if (bucket === 'cancelled' || bucket === 'spam') {
      cancelledCount += 1;
    } else if (bucket === 'returned' || bucket === 'failed_delivery') {
      returnedCount += 1;
    } else if (
      bucket === 'confirmed' ||
      bucket === 'processing' ||
      bucket === 'ready_to_ship' ||
      bucket === 'in_transit'
    ) {
      confirmedCount += 1;
      totalSpend += amount;
      validOrdersCount += 1;
    } else {
      pendingCount += 1;
      totalSpend += amount;
      validOrdersCount += 1;
    }
  }

  const totalOrders = orders.length;
  const averageOrderValue = validOrdersCount > 0 ? totalSpend / validOrdersCount : 0;
  const isRepeatBuyer = deliveredCount >= 3;

  // 2. Status Donut Slices
  const statusSlices = [
    { label: isBn ? 'ডেলিভার্ড' : 'Delivered', value: deliveredCount, color: '#0F766E' },
    { label: isBn ? 'কনফার্মড' : 'Confirmed', value: confirmedCount, color: '#4F46E5' },
    { label: isBn ? 'অপেক্ষমাণ' : 'Pending', value: pendingCount, color: '#D97706' },
    { label: isBn ? 'বাতিল' : 'Cancelled', value: cancelledCount, color: '#E11D48' },
    { label: isBn ? 'রিটার্ন' : 'Returned', value: returnedCount, color: '#EA580C' },
  ].filter((s) => s.value > 0);

  // 3. Orders Over Time Graph (chronological)
  const datedOrders = orders
    .map((o) => ({ order: o, ts: parseTs(o.createdAt || o.updatedAt) }))
    .filter((x) => x.ts > 0)
    .sort((a, b) => a.ts - b.ts);

  const spanDays =
    datedOrders.length >= 2
      ? (datedOrders[datedOrders.length - 1].ts - datedOrders[0].ts) / (24 * 60 * 60 * 1000)
      : 0;
  const useMonthlyOrdersBuckets = spanDays > 90;

  const orderTimeMap = new Map<string, OrdersOverTimePoint>();
  for (const { order, ts } of datedOrders) {
    const dayKey = getDhakaDateKey(ts);
    const key = useMonthlyOrdersBuckets ? dayKey.slice(0, 7) : dayKey;
    const label = useMonthlyOrdersBuckets
      ? formatMonthLabel(key, isBn)
      : formatDayLabel(dayKey, isBn);
    const bucket = getCanonicalOrderBucket(order);
    const pt = orderTimeMap.get(key) || {
      key,
      label,
      total: 0,
      delivered: 0,
      cancelled: 0,
      returned: 0,
    };
    pt.total += 1;
    if (bucket === 'delivered') pt.delivered += 1;
    else if (bucket === 'cancelled' || bucket === 'spam') pt.cancelled += 1;
    else if (bucket === 'returned' || bucket === 'failed_delivery') pt.returned += 1;
    orderTimeMap.set(key, pt);
  }
  const ordersOverTime = Array.from(orderTimeMap.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );

  // 4. Spending Analytics: Monthly Spend + Spend by Product Category
  const monthlyMap = new Map<string, MonthlySpendPoint>();
  const categoryMap = new Map<string, { amount: number; units: number; orderIds: Set<string> }>();

  for (const { order, ts } of datedOrders) {
    const bucket = getCanonicalOrderBucket(order);
    if (
      bucket === 'cancelled' ||
      bucket === 'spam' ||
      bucket === 'returned' ||
      bucket === 'failed_delivery'
    ) {
      continue;
    }

    const monthKey = getDhakaDateKey(ts).slice(0, 7);
    const mEntry = monthlyMap.get(monthKey) || {
      key: monthKey,
      label: formatMonthLabel(monthKey, isBn),
      amount: 0,
      ordersCount: 0,
    };
    mEntry.amount += Math.max(0, Number(order.totalAmount) || 0);
    mEntry.ordersCount += 1;
    monthlyMap.set(monthKey, mEntry);

    const items =
      Array.isArray(order.items) && order.items.length > 0
        ? order.items
        : getNormalizedOrderItems(order);

    for (const rawItem of items as any[]) {
      const matched = matchProductForOrderItem(products, rawItem);
      const cat = String(
        matched?.category || rawItem?.category || (isBn ? 'অন্যান্য' : 'Other')
      ).trim();
      const qty = Math.max(1, Number(rawItem?.quantity) || 1);
      const lineTotal =
        Number(rawItem?.total) > 0
          ? Number(rawItem.total)
          : (Number(rawItem?.price ?? rawItem?.unitPrice ?? matched?.price) || 0) * qty;
      const existing = categoryMap.get(cat) || { amount: 0, units: 0, orderIds: new Set<string>() };
      existing.amount += lineTotal;
      existing.units += qty;
      existing.orderIds.add(order.id);
      categoryMap.set(cat, existing);
    }
  }

  const monthlySpend = Array.from(monthlyMap.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );

  const spendByCategory: CategorySpendRow[] = Array.from(categoryMap.entries())
    .map(([category, info]) => ({
      category,
      amount: info.amount,
      units: info.units,
      ordersCount: info.orderIds.size,
      color: '#0F766E',
    }))
    .sort((a, b) => b.amount - a.amount)
    .map((row, idx) => ({
      ...row,
      color: SOFT_CATEGORY_COLORS[idx % SOFT_CATEGORY_COLORS.length],
    }));

  // 5. Payments & Finance (Paid / Due / Advance + Coupons Used & Total Discount)
  let totalValidOrderValue = 0;
  let totalPaid = 0;
  let totalAdvance = 0;
  let totalDue = 0;
  let totalDiscountTaken = 0;
  const couponMap = new Map<string, CouponUsageRow>();

  for (const order of orders) {
    const bucket = getCanonicalOrderBucket(order);
    if (
      bucket === 'cancelled' ||
      bucket === 'spam' ||
      bucket === 'returned' ||
      bucket === 'failed_delivery'
    ) {
      continue;
    }

    const totalAmt = Math.max(0, Number(order.totalAmount) || 0);
    totalValidOrderValue += totalAmt;

    const pStatus = String(order.paymentStatus || '').toLowerCase();
    const explicitPaid = Number(order.paidAmount);
    const explicitDue = Number(order.dueAmount);

    let paid = 0;
    let advance = 0;

    if (pStatus === 'paid' || bucket === 'delivered') {
      paid = Number.isFinite(explicitPaid) && explicitPaid > 0 ? Math.min(totalAmt, explicitPaid) : totalAmt;
      if (bucket === 'delivered' && paid < totalAmt && pStatus !== 'partial') {
        paid = totalAmt;
      }
      if (
        order.paymentOptionType === 'delivery_only' ||
        order.advancePaidVerified
      ) {
        advance =
          Number.isFinite(explicitPaid) && explicitPaid > 0 && explicitPaid < totalAmt
            ? explicitPaid
            : Math.min(totalAmt, Math.max(0, Number(order.deliveryCharge) || 0));
      }
    } else if (
      pStatus === 'partial' ||
      order.paymentOptionType === 'delivery_only' ||
      order.advancePaidVerified
    ) {
      paid =
        Number.isFinite(explicitPaid) && explicitPaid > 0
          ? Math.min(totalAmt, explicitPaid)
          : order.paymentOptionType === 'delivery_only'
          ? Math.min(totalAmt, Math.max(0, Number(order.deliveryCharge) || 0))
          : 0;
      advance = paid;
    } else if (Number.isFinite(explicitPaid) && explicitPaid > 0) {
      paid = Math.min(totalAmt, explicitPaid);
      if (paid < totalAmt) advance = paid;
    }

    const due =
      Number.isFinite(explicitDue) && explicitDue >= 0 && bucket !== 'delivered' && pStatus !== 'paid'
        ? Math.min(totalAmt, explicitDue)
        : Math.max(0, totalAmt - paid);

    totalPaid += paid;
    totalAdvance += advance;
    totalDue += due;

    const disc = Math.max(0, Number(order.discount ?? order.discountAmount) || 0);
    totalDiscountTaken += disc;

    const code = String(order.couponCode || '').trim().toUpperCase();
    if (code) {
      const prev = couponMap.get(code) || { code, timesUsed: 0, totalDiscount: 0 };
      prev.timesUsed += 1;
      prev.totalDiscount += disc;
      couponMap.set(code, prev);
    }
  }

  const couponsUsed = Array.from(couponMap.values()).sort(
    (a, b) => b.timesUsed - a.timesUsed || b.totalDiscount - a.totalDiscount
  );

  // 6. Landing Page Orders
  const lpMap = new Map<string, CustomerLandingPageRow>();
  let landingPageOrdersTotal = 0;

  for (const order of orders) {
    const lp = detectOrderLandingPage(order, products);
    if (!lp) continue;
    landingPageOrdersTotal += 1;
    const bucket = getCanonicalOrderBucket(order);
    const isNet =
      bucket !== 'cancelled' &&
      bucket !== 'spam' &&
      bucket !== 'returned' &&
      bucket !== 'failed_delivery';
    const existing = lpMap.get(lp.key) || {
      key: lp.key,
      slug: lp.slug,
      title: lp.title,
      ordersCount: 0,
      netSpend: 0,
      orders: [],
    };
    existing.ordersCount += 1;
    if (isNet) existing.netSpend += Math.max(0, Number(order.totalAmount) || 0);
    existing.orders.push(order);
    lpMap.set(lp.key, existing);
  }
  const landingPages = Array.from(lpMap.values()).sort(
    (a, b) => b.ordersCount - a.ordersCount || b.netSpend - a.netSpend
  );

  // 7. Purchased Products
  const prodMap = new Map<
    string,
    {
      productId: string;
      name: string;
      category: string;
      image: string;
      orderIds: Set<string>;
      totalUnits: number;
      totalSpent: number;
      lastBoughtAt: string;
    }
  >();

  for (const order of orders) {
    const bucket = getCanonicalOrderBucket(order);
    if (
      bucket === 'cancelled' ||
      bucket === 'spam' ||
      bucket === 'returned' ||
      bucket === 'failed_delivery'
    ) {
      continue;
    }
    const items =
      Array.isArray(order.items) && order.items.length > 0
        ? order.items
        : getNormalizedOrderItems(order);

    for (const rawItem of items as any[]) {
      const matched = matchProductForOrderItem(products, rawItem);
      const pid = String(matched?.id || rawItem?.productId || rawItem?.id || '').trim();
      const pName = String(
        (isBn ? matched?.banglaName || matched?.name : matched?.name || matched?.banglaName) ||
          rawItem?.productName ||
          rawItem?.name ||
          (isBn ? 'অজানা পণ্য' : 'Product')
      ).trim();
      const key = pid ? `pid:${pid}` : `name:${pName.toLowerCase()}`;
      const qty = Math.max(1, Number(rawItem?.quantity) || 1);
      const lineTotal =
        Number(rawItem?.total) > 0
          ? Number(rawItem.total)
          : (Number(rawItem?.price ?? rawItem?.unitPrice ?? matched?.price) || 0) * qty;
      const image =
        (matched?.images && matched.images[0]) ||
        rawItem?.productImage ||
        rawItem?.image ||
        '';
      const category = String(matched?.category || rawItem?.category || '—').trim();

      const existing = prodMap.get(key) || {
        productId: pid || key,
        name: pName,
        category,
        image,
        orderIds: new Set<string>(),
        totalUnits: 0,
        totalSpent: 0,
        lastBoughtAt: order.createdAt || '',
      };
      existing.orderIds.add(order.id);
      existing.totalUnits += qty;
      existing.totalSpent += lineTotal;
      if (!existing.image && image) existing.image = image;
      if (parseTs(order.createdAt) > parseTs(existing.lastBoughtAt)) {
        existing.lastBoughtAt = order.createdAt || existing.lastBoughtAt;
      }
      prodMap.set(key, existing);
    }
  }

  const purchasedProducts: CustomerPurchasedProductRow[] = Array.from(prodMap.entries())
    .map(([key, v]) => ({
      key,
      productId: v.productId,
      name: v.name,
      category: v.category,
      image: v.image,
      timesBought: v.orderIds.size,
      totalUnits: v.totalUnits,
      totalSpent: v.totalSpent,
      lastBoughtAt: v.lastBoughtAt,
    }))
    .sort((a, b) => b.totalSpent - a.totalSpent || b.totalUnits - a.totalUnits);

  // 8. Delivery History
  const deliveries: CustomerDeliveryRow[] = orders
    .filter((o) => getCanonicalOrderBucket(o) === 'delivered')
    .map((o) => {
      const deliveredEv = Array.isArray(o.timeline)
        ? [...o.timeline]
            .reverse()
            .find((ev) => String(ev?.status || '').toLowerCase().includes('deliver'))
        : null;
      const addr = buildOrderAddressString(o);
      return {
        orderId: o.id,
        orderDate: o.createdAt || '',
        deliveredDate: deliveredEv?.timestamp || o.updatedAt || o.createdAt || '',
        courierName: String(o.courierName || '').trim(),
        trackingNumber: String(o.trackingNumber || o.courierOrderId || '').trim(),
        trackingUrl: String(o.trackingUrl || '').trim(),
        address: addr.fullAddress,
        district: addr.district || addr.division,
        totalAmount: Math.max(0, Number(o.totalAmount) || 0),
        placedName: String(o.customerName || o.deliveryName || '').trim(),
        placedPhoneRaw: getOrderRawPhone(o),
      };
    });

  // 9. Returns & Issues (MERGED TAB: Returns + Lost + Damage)
  const customerOrderIds = new Set(orders.map((o) => o.id));
  const returnedOrders: CustomerIssueOrderRow[] = [];
  const lostOrders: CustomerIssueOrderRow[] = [];
  const damagedOrders: CustomerIssueOrderRow[] = [];

  for (const o of orders) {
    const bucket = getCanonicalOrderBucket(o);
    const items =
      Array.isArray(o.items) && o.items.length > 0 ? o.items : getNormalizedOrderItems(o);
    const units = items.reduce((s: number, it: any) => s + Math.max(1, Number(it?.quantity) || 1), 0);

    const row: CustomerIssueOrderRow = {
      order: o,
      orderId: o.id,
      createdAt: o.createdAt || o.updatedAt || '',
      status: String(o.orderStatus || ''),
      placedName: String(o.customerName || o.deliveryName || '').trim(),
      placedPhoneRaw: getOrderRawPhone(o),
      totalAmount: Math.max(0, Number(o.totalAmount) || 0),
      units,
      reason: extractOrderIssueReason(o),
      disposition: String((o as any).returnStockDisposition || '').trim(),
    };

    if (bucket === 'returned' || bucket === 'failed_delivery') {
      returnedOrders.push(row);
    }
    if (isOrderMarkedLost(o)) {
      lostOrders.push(row);
    }
    if (isOrderMarkedDamaged(o)) {
      damagedOrders.push(row);
    }
  }

  const lostStockLogs = (stockLogs || [])
    .filter((l) => l && l.movementType === 'lost' && l.orderId && customerOrderIds.has(l.orderId))
    .sort((a, b) => parseTs(b.timestamp) - parseTs(a.timestamp));

  const damageStockLogs = (stockLogs || [])
    .filter((l) => l && l.movementType === 'damage' && l.orderId && customerOrderIds.has(l.orderId))
    .sort((a, b) => parseTs(b.timestamp) - parseTs(a.timestamp));

  const uniqueIssueIds = new Set<string>([
    ...returnedOrders.map((r) => `ret:${r.orderId}`),
    ...lostOrders.map((r) => `lost:${r.orderId}`),
    ...lostStockLogs.map((l) => `lostlog:${l.id}`),
    ...damagedOrders.map((r) => `dmg:${r.orderId}`),
    ...damageStockLogs.map((l) => `dmglog:${l.id}`),
  ]);

  // 10. Reviews (non-demo reviews matched honestly to this customer)
  const lowerNames = new Set(identity.namesUsed.map((n) => n.trim().toLowerCase()).filter(Boolean));
  const lowerEmails = new Set(identity.allEmails.map((e) => e.trim().toLowerCase()).filter(Boolean));
  const boughtProductIds = new Set(purchasedProducts.map((p) => p.productId));

  const customerReviews = (reviews || [])
    .filter((r) => {
      if (!r || r.isDemo) return false;
      const rEmail = normalizeCustomerEmail(r.customerEmail);
      if (rEmail && lowerEmails.has(rEmail)) return true;
      const rPhone = normalizeCustomerPhone((r as any).customerPhone || (r as any).customerMobile);
      if (rPhone && identity.allPhones.includes(rPhone)) return true;
      const rName = String(r.customerName || r.userName || '').trim().toLowerCase();
      if (rName && lowerNames.has(rName) && boughtProductIds.has(r.productId)) return true;
      return false;
    })
    .sort((a, b) => parseTs(b.createdAt) - parseTs(a.createdAt));

  const averageReviewRating =
    customerReviews.length > 0
      ? Math.round(
          (customerReviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) /
            customerReviews.length) *
            10
        ) / 10
      : null;

  // 11. Notes (Staff Internal Notes + Customer's Own Order Notes)
  const matchedStaffNotes = (staffNotes || [])
    .filter((n) => {
      if (!n) return false;
      if (n.identityKey === identity.identityKey) return true;
      const nPhone = normalizeCustomerPhone(n.normalizedPhone);
      if (nPhone && identity.allPhones.includes(nPhone)) return true;
      const nEmail = normalizeCustomerEmail(n.customerEmail);
      if (nEmail && identity.allEmails.includes(nEmail)) return true;
      return false;
    })
    .sort((a, b) => parseTs(b.createdAt) - parseTs(a.createdAt));

  const customerOwnNotes: CustomerOwnOrderNote[] = [];
  for (const o of orders) {
    const candidates = [o.customerNotes, o.deliveryInstructions, o.notes]
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    const deduped = Array.from(new Set(candidates));
    if (deduped.length > 0) {
      customerOwnNotes.push({
        id: `own-${o.id}`,
        orderId: o.id,
        text: deduped.join(' — '),
        createdAt: o.createdAt || o.updatedAt || '',
        orderStatus: String(o.orderStatus || ''),
      });
    }
  }

  // 12. Activity Timeline (strictly real stored events, newest first)
  const timeline: CustomerTimelineItem[] = [];

  if (identity.isAccount && identity.accountCreatedAt) {
    timeline.push({
      id: `acc-created-${identity.primaryAccount?.id || identity.identityKey}`,
      timestamp: identity.accountCreatedAt,
      timestampMs: parseTs(identity.accountCreatedAt),
      kind: 'account_created',
      title: isBn ? 'গ্রাহক অ্যাকাউন্ট তৈরি হয়েছে' : 'Customer account created',
      detail: identity.email || maskPhoneBangla(identity.primaryPhone, isBn),
    });
  }

  for (const o of orders) {
    const orderPlacedTs = parseTs(o.createdAt);
    if (orderPlacedTs > 0) {
      timeline.push({
        id: `ord-placed-${o.id}`,
        timestamp: o.createdAt,
        timestampMs: orderPlacedTs,
        kind: 'order_placed',
        title: isBn ? `অর্ডার #${o.id} প্লেস হয়েছে` : `Order #${o.id} placed`,
        detail: `${formatPerfTaka(o.totalAmount || 0, isBn)} · ${o.customerName || identity.displayName}`,
        orderId: o.id,
      });
    }

    if (Array.isArray(o.timeline)) {
      o.timeline.forEach((ev, idx) => {
        const ts = parseTs(ev?.timestamp);
        if (!ts) return;
        const stLower = String(ev.status || '').toLowerCase();
        // Skip duplicate "order placed / pending" event at identical timestamp
        if (
          (stLower.includes('placed') || stLower === 'pending') &&
          Math.abs(ts - orderPlacedTs) < 5000
        ) {
          return;
        }
        let kind: CustomerTimelineItem['kind'] = 'order_status';
        if (stLower.includes('deliver')) kind = 'order_delivered';
        else if (stLower.includes('cancel')) kind = 'order_cancelled';
        else if (stLower.includes('return') || stLower.includes('refund')) kind = 'order_returned';
        else if (stLower.includes('ship') || stLower.includes('transit') || stLower.includes('dispatch'))
          kind = 'order_shipped';
        else if (stLower.includes('confirm')) kind = 'order_confirmed';

        timeline.push({
          id: `ord-tl-${o.id}-${idx}`,
          timestamp: ev.timestamp,
          timestampMs: ts,
          kind,
          title: isBn
            ? `অর্ডার #${o.id} — ${getStatusLabelAndTone(ev.status, true).label}`
            : `Order #${o.id} — ${ev.status}`,
          detail: String(ev.note || '').trim(),
          orderId: o.id,
        });
      });
    }
  }

  for (const note of matchedStaffNotes) {
    const ts = parseTs(note.createdAt);
    if (!ts) continue;
    timeline.push({
      id: `note-${note.id}`,
      timestamp: note.createdAt,
      timestampMs: ts,
      kind: 'staff_note',
      title: isBn ? 'স্টাফ নোট যুক্ত হয়েছে' : 'Staff note added',
      detail: note.text,
      actor: note.authorName,
    });
  }

  for (const rev of customerReviews) {
    const ts = parseTs(rev.createdAt);
    if (!ts) continue;
    timeline.push({
      id: `rev-${rev.id}`,
      timestamp: rev.createdAt,
      timestampMs: ts,
      kind: 'review',
      title: isBn
        ? `${toBnDigits(String(rev.rating))}★ রিভিউ প্রদান`
        : `${rev.rating}★ review submitted`,
      detail: `${rev.productName || ''} ${rev.comment ? `— ${rev.comment}` : ''}`.trim(),
    });
  }

  timeline.sort((a, b) => b.timestampMs - a.timestampMs);

  return {
    identity,
    totalOrders,
    deliveredCount,
    pendingCount,
    cancelledCount,
    returnedCount,
    confirmedCount,
    totalSpend,
    averageOrderValue,
    lastPurchaseDate: identity.lastOrderDate,
    firstPurchaseDate: identity.firstOrderDate,
    lifetimeValue,
    isRepeatBuyer,

    ordersOverTime,
    statusSlices,
    recentOrders: orders.slice(0, 8),

    monthlySpend,
    spendByCategory,

    totalValidOrderValue,
    totalPaid,
    totalDue,
    totalAdvance,
    couponsUsed,
    totalDiscountTaken,

    landingPages,
    landingPageOrdersTotal,

    purchasedProducts,
    deliveries,

    returnedOrders,
    lostOrders,
    lostStockLogs,
    damagedOrders,
    damageStockLogs,
    totalIssuesCount: uniqueIssueIds.size,

    reviews: customerReviews,
    averageReviewRating,

    staffNotes: matchedStaffNotes,
    customerOwnNotes,

    timeline,
  };
}

/**
 * Generates a clean, self-contained HTML report for downloading (zero admin chrome).
 */
export function buildDownloadableCustomerReportHtml(
  data: CustomerPerformanceData,
  isBn: boolean
): string {
  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const { identity } = data;
  const rowsHtml = identity.orders
    .map((o) => {
      const status = getStatusLabelAndTone(o.orderStatus, isBn).label;
      return `<tr>
        <td>#${esc(o.id)}</td>
        <td>${esc(formatPerfDate(o.createdAt, isBn))}</td>
        <td>${esc(o.customerName || '—')}</td>
        <td>${esc(maskPhoneBangla(getOrderRawPhone(o), isBn))}</td>
        <td>${esc(status)}</td>
        <td style="text-align:right;font-weight:700;">${esc(formatPerfTaka(o.totalAmount || 0, isBn))}</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="${isBn ? 'bn' : 'en'}">
<head>
  <meta charset="UTF-8" />
  <title>KenaX BD — ${esc(identity.displayName)}</title>
  <style>
    body { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; color: #0f172a; margin: 28px; background: #ffffff; }
    .header { border-bottom: 2px solid #0F766E; padding-bottom: 14px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
    .brand { font-size: 13px; font-weight: 700; color: #0F766E; letter-spacing: 0.04em; }
    h1 { margin: 4px 0 6px; font-size: 22px; }
    .meta { font-size: 12px; color: #475569; line-height: 1.6; }
    .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 22px; }
    .stat { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; }
    .stat-label { font-size: 11px; color: #64748b; }
    .stat-val { font-size: 16px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
    h2 { font-size: 15px; margin: 20px 0 10px; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
    th { background: #f8fafc; font-weight: 700; color: #334155; }
    @media print { body { margin: 12mm; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">KenaX BD — ${esc(isBn ? 'গ্রাহক পারফরম্যান্স রিপোর্ট' : 'Customer Performance Report')}</div>
      <h1>${esc(identity.displayName)}</h1>
      <div class="meta">
        ${esc(maskPhoneBangla(identity.primaryPhone, isBn))}${
    identity.email ? ` · ${esc(identity.email)}` : ''
  } · ${esc(identity.isAccount ? (isBn ? 'অ্যাকাউন্ট' : 'Account') : isBn ? 'গেস্ট' : 'Guest')}<br/>
        ${identity.namesUsed.length > 1 ? `${esc(isBn ? 'ব্যবহৃত নাম:' : 'Names used:')} ${esc(identity.namesUsed.join(', '))}<br/>` : ''}
        ${identity.primaryAddress ? `${esc(identity.primaryAddress)}` : ''}
      </div>
    </div>
    <div class="meta" style="text-align:right;">
      ${esc(isBn ? 'তারিখ:' : 'Generated:')} ${esc(formatPerfDateTime(new Date().toISOString(), isBn))}
    </div>
  </div>

  <div class="grid">
    <div class="stat"><div class="stat-label">${esc(isBn ? 'মোট অর্ডার' : 'Total Orders')}</div><div class="stat-val">${esc(formatPerfNumber(data.totalOrders, isBn))}</div></div>
    <div class="stat"><div class="stat-label">${esc(isBn ? 'ডেলিভার্ড' : 'Delivered')}</div><div class="stat-val">${esc(formatPerfNumber(data.deliveredCount, isBn))}</div></div>
    <div class="stat"><div class="stat-label">${esc(isBn ? 'কনফার্মড' : 'Confirmed')}</div><div class="stat-val">${esc(formatPerfNumber(data.confirmedCount, isBn))}</div></div>
    <div class="stat"><div class="stat-label">${esc(isBn ? 'অপেক্ষমাণ' : 'Pending')}</div><div class="stat-val">${esc(formatPerfNumber(data.pendingCount, isBn))}</div></div>
    <div class="stat"><div class="stat-label">${esc(isBn ? 'বাতিল' : 'Cancelled')}</div><div class="stat-val">${esc(formatPerfNumber(data.cancelledCount, isBn))}</div></div>
    <div class="stat"><div class="stat-label">${esc(isBn ? 'রিটার্ন' : 'Returned')}</div><div class="stat-val">${esc(formatPerfNumber(data.returnedCount, isBn))}</div></div>
    <div class="stat"><div class="stat-label">${esc(isBn ? 'মোট খরচ (নিট)' : 'Total Spend (Net)')}</div><div class="stat-val">${esc(formatPerfTaka(data.totalSpend, isBn))}</div></div>
    <div class="stat"><div class="stat-label">${esc(isBn ? 'গড় অর্ডার মূল্য' : 'Avg. Order Value')}</div><div class="stat-val">${esc(formatPerfTaka(data.averageOrderValue, isBn))}</div></div>
    <div class="stat"><div class="stat-label">${esc(isBn ? 'লাইফটাইম ভ্যালু' : 'Lifetime Value')}</div><div class="stat-val">${esc(formatPerfTaka(data.lifetimeValue, isBn))}</div></div>
    <div class="stat"><div class="stat-label">${esc(isBn ? 'প্রথম ক্রয়' : 'First Purchase')}</div><div class="stat-val">${esc(formatPerfDate(data.firstPurchaseDate, isBn))}</div></div>
    <div class="stat"><div class="stat-label">${esc(isBn ? 'সর্বশেষ ক্রয়' : 'Last Purchase')}</div><div class="stat-val">${esc(formatPerfDate(data.lastPurchaseDate, isBn))}</div></div>
    <div class="stat"><div class="stat-label">${esc(isBn ? 'পরিশোধিত / বকেয়া' : 'Paid / Due')}</div><div class="stat-val">${esc(formatPerfTaka(data.totalPaid, isBn))} / ${esc(formatPerfTaka(data.totalDue, isBn))}</div></div>
  </div>

  <h2>${esc(isBn ? 'অর্ডার ইতিহাস' : 'Order History')} (${esc(formatPerfNumber(identity.orders.length, isBn))})</h2>
  <table>
    <thead>
      <tr>
        <th>${esc(isBn ? 'অর্ডার আইডি' : 'Order ID')}</th>
        <th>${esc(isBn ? 'তারিখ' : 'Date')}</th>
        <th>${esc(isBn ? 'অর্ডারের নাম' : 'Placed Name')}</th>
        <th>${esc(isBn ? 'ফোন' : 'Phone')}</th>
        <th>${esc(isBn ? 'অবস্থা' : 'Status')}</th>
        <th style="text-align:right;">${esc(isBn ? 'পরিমাণ' : 'Amount')}</th>
      </tr>
    </thead>
    <tbody>${rowsHtml || `<tr><td colspan="6" style="text-align:center;color:#64748b;">${esc(isBn ? 'কোনো অর্ডার নেই' : 'No orders')}</td></tr>`}</tbody>
  </table>
</body>
</html>`;
}
