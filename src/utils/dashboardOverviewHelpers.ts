import type {
  AdminNotification,
  CustomerRecord,
  Order,
  Product,
  UserRole,
} from '../types/index.ts';
import { hasPermission } from '../lib/permissions.ts';
import {
  deduplicateOrdersById,
  getCanonicalOrderBucket,
  isNonRevenueOrder,
} from './salesAnalytics.ts';
import {
  getOrderPrimaryPhone,
  normalizeCustomerEmail,
  normalizeCustomerPhone,
  resolveCustomerIdentities,
} from '../components/admin/customers/customerIdentityEngine.ts';
import { toBanglaDigits } from './formatters.ts';

export { toBanglaDigits };

export type DashboardDateRangePreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'month'
  | 'all'
  | 'custom';

export interface DashboardDateRange {
  preset: DashboardDateRangePreset;
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
}

export interface DashboardTrendPoint {
  label: string;
  fullLabel: string;
  revenue: number;
  orders: number;
}

export interface TodayDashboardSummary {
  todayOrdersCount: number;
  todaySalesTotal: number;
  todayPendingVerifyCount: number;
  todayDeliveredCount: number;
}

export interface DashboardPermissions {
  canViewFinancials: boolean;
  canManageCosts: boolean;
  canViewPayments: boolean;
  canViewOrders: boolean;
  canCreateOrders: boolean;
  canViewCustomers: boolean;
  canViewInventory: boolean;
  canViewProducts: boolean;
}

/**
 * Formats an integer/number using Bangladesh grouping (`en-BD`) and Bangla digits when `isBn`.
 */
export function formatDashboardNumber(value: number | null | undefined, isBn = true): string {
  const safe = Number.isFinite(Number(value)) ? Math.round(Number(value)) : 0;
  const formatted = safe.toLocaleString('en-BD');
  return isBn ? toBanglaDigits(formatted) : formatted;
}

/**
 * Formats BDT currency cleanly (`৳১,২৫০` or `−৳৫০০`) in Bangla or English digits.
 */
export function formatDashboardTaka(value: number | null | undefined, isBn = true): string {
  const num = Number(value);
  const safe = Number.isFinite(num) ? Math.round(num) : 0;
  const sign = safe < 0 ? '−' : '';
  const absStr = Math.abs(safe).toLocaleString('en-BD');
  return `${sign}৳${isBn ? toBanglaDigits(absStr) : absStr}`;
}

/**
 * Compact Taka formatter (`৳১.৫L`, `৳১২.৫k`, `৳৪,৮১০`) in Bangla digits for chart axes/callouts.
 */
export function formatCompactDashboardTaka(value: number, isBn = true): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '−' : '';
  let out: string;
  if (abs >= 10_000_000) out = `${sign}৳${(abs / 10_000_000).toFixed(1)}Cr`;
  else if (abs >= 100_000) out = `${sign}৳${(abs / 100_000).toFixed(1)}L`;
  else if (abs >= 10_000) out = `${sign}৳${(abs / 1_000).toFixed(1)}k`;
  else out = `${sign}৳${Math.round(abs).toLocaleString('en-BD')}`;
  return isBn ? toBanglaDigits(out) : out;
}

export function formatTimeHHMMSSBangla(date: Date, isBn = true): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const raw = `${hh}:${mm}:${ss}`;
  return isBn ? toBanglaDigits(raw) : raw;
}

/**
 * D3: Strict real-flag test-order check.
 * ONLY marks an order as a test order when the order carries an explicit test flag
 * (`isTestOrder`, `isTest`, `isVerificationOrder`, `dataMode === 'test'`, `isDemo`).
 * Never misflags real customers just because "test" or "verification" appears in a name/note.
 */
export function isRealTestOrder(order: Order | null | undefined): boolean {
  if (!order) return false;
  const anyOrder = order as unknown as Record<string, unknown>;
  return (
    anyOrder.isTestOrder === true ||
    anyOrder.isTest === true ||
    anyOrder.isVerificationOrder === true ||
    anyOrder.dataMode === 'test' ||
    anyOrder.isDemo === true
  );
}

/**
 * Unified local date helper (YYYY-MM-DD).
 */
export function toLocalDateKey(dt: Date): string {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

/**
 * Single Global Date Range matcher shared across ALL Dashboard sections.
 */
export function isWithinDashboardDateRange(
  dateVal: string | number | undefined,
  range: DashboardDateRange,
  referenceNow: Date = new Date()
): boolean {
  if (range.preset === 'all') return true;
  if (!dateVal) return false;
  const itemDate = new Date(dateVal);
  if (Number.isNaN(itemDate.getTime())) return false;

  const itemKey = toLocalDateKey(itemDate);
  const nowKey = toLocalDateKey(referenceNow);

  if (range.preset === 'today') {
    return itemKey === nowKey;
  }

  if (range.preset === 'yesterday') {
    const yest = new Date(referenceNow);
    yest.setDate(referenceNow.getDate() - 1);
    return itemKey === toLocalDateKey(yest);
  }

  if (range.preset === '7d') {
    const start = new Date(referenceNow);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 6);
    const end = new Date(referenceNow);
    end.setHours(23, 59, 59, 999);
    return itemDate >= start && itemDate <= end;
  }

  if (range.preset === '30d') {
    const start = new Date(referenceNow);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 29);
    const end = new Date(referenceNow);
    end.setHours(23, 59, 59, 999);
    return itemDate >= start && itemDate <= end;
  }

  if (range.preset === 'month') {
    return (
      itemDate.getFullYear() === referenceNow.getFullYear() &&
      itemDate.getMonth() === referenceNow.getMonth()
    );
  }

  if (range.preset === 'custom') {
    const startKey = (range.startDate || '').trim();
    const endKey = (range.endDate || '').trim();
    if (!startKey && !endKey) return true;
    if (startKey && itemKey < startKey) return false;
    if (endKey && itemKey > endKey) return false;
    return true;
  }

  return true;
}

export function getDashboardDateRangeLabel(range: DashboardDateRange, isBn = true): string {
  switch (range.preset) {
    case 'today':
      return isBn ? 'আজ' : 'Today';
    case 'yesterday':
      return isBn ? 'গতকাল' : 'Yesterday';
    case '7d':
      return isBn ? 'বিগত ৭ দিন' : 'Last 7 Days';
    case '30d':
      return isBn ? 'বিগত ৩০ দিন' : 'Last 30 Days';
    case 'month':
      return isBn ? 'চলতি মাস' : 'This Month';
    case 'custom': {
      const from = range.startDate || '...';
      const to = range.endDate || '...';
      const raw = `${from} → ${to}`;
      return isBn ? toBanglaDigits(raw) : raw;
    }
    case 'all':
    default:
      return isBn ? 'সব দিন' : 'All Days';
  }
}

/**
 * B4: Canonical Bangla Order Status labels (matching Orders page and keeping Cancelled & Returned separate).
 */
export function formatDashboardOrderStatusLabel(status?: string, isBn = true): string {
  const raw = String(status || '').trim();
  if (!isBn) return raw || 'Pending';
  const lower = raw.toLowerCase();
  if (lower === 'delivered' || lower === 'completed') return 'ডেলিভার্ড';
  if (lower === 'cancelled' || lower === 'canceled' || lower === 'rejected') return 'বাতিল';
  if (lower === 'spam' || lower === 'fake order' || lower === 'fake') return 'স্প্যাম';
  if (lower === 'returned' || lower === 'refunded' || lower === 'failed delivery' || lower === 'failed_delivery') {
    return 'ফেরত';
  }
  if (lower === 'follow up' || lower === 'follow-up' || lower === 'followup' || lower === 'follow_up') {
    return 'ফলো-আপ';
  }
  if (lower === 'confirmed') return 'নিশ্চিত';
  if (lower === 'processing') return 'প্রক্রিয়াধীন';
  if (lower === 'ready to ship' || lower === 'ready_to_ship' || lower === 'packed' || lower === 'picked') {
    return 'প্রেরণ প্রস্তুত';
  }
  if (lower === 'in transit' || lower === 'in_transit' || lower === 'shipped' || lower === 'out for delivery' || lower === 'out_for_delivery') {
    return 'ট্রানজিটে';
  }
  if (lower === 'hold' || lower === 'on hold' || lower === 'on_hold') return 'হোল্ড';
  if (lower === 'payment verification') return 'পেমেন্ট যাচাই';
  if (lower === 'incomplete') return 'অসম্পূর্ণ';
  if (lower === 'pending' || !lower) return 'অপেক্ষমাণ';
  return raw;
}

/**
 * B1: Single canonical Average Order Value definition across KPI Card & Analytics Footer:
 * `মোট বিক্রয় ÷ ওই সময়ের মোট অর্ডার`
 */
export function computeUnifiedAverageOrderValue(
  grossSales: number,
  totalOrdersInPeriod: number
): number {
  if (!Number.isFinite(grossSales) || !Number.isFinite(totalOrdersInPeriod) || totalOrdersInPeriod <= 0) {
    return 0;
  }
  return Math.round(grossSales / totalOrdersInPeriod);
}

/**
 * B3: Unique Customer Count aligned with Customers tab (`customerIdentityEngine.ts`).
 * Counts unique customers across registered accounts + ordering phone/email buyers without double-counting.
 */
export function computeUniqueDashboardCustomersCount(params: {
  customers: CustomerRecord[];
  orders: Order[];
  excludeTestOrders: boolean;
  totalCustomersServerCount?: number | null;
}): {
  totalUniqueCustomers: number;
  registeredCount: number;
  orderingUniqueCount: number;
} {
  const baseOrders = deduplicateOrdersById(params.orders || []).filter((o) =>
    params.excludeTestOrders ? !isRealTestOrder(o) : true
  );
  const realCustomers = (params.customers || []).filter(
    (c) => Boolean(c && c.id && !c.id.startsWith('staff-cust-'))
  );

  // Union-find identity resolution across accounts + orders (same rules as Customers tab)
  const identities = resolveCustomerIdentities(realCustomers, baseOrders);

  // Also count distinct ordering keys cleanly by normalized phone first (then email/customerId)
  const orderingKeys = new Set<string>();
  for (const o of baseOrders) {
    const phone = getOrderPrimaryPhone(o);
    const email = normalizeCustomerEmail(o.customerEmail);
    const cid = String(o.customerId || '').trim();
    const key = phone
      ? `phone:${phone}`
      : email
      ? `email:${email}`
      : cid && cid !== 'cust-guest'
      ? `id:${cid}`
      : `ord:${o.id}`;
    if (key) orderingKeys.add(key);
  }

  // Unique phone count across registered customers as baseline when server count isn't loaded into array
  const registeredPhoneSet = new Set<string>();
  for (const c of realCustomers) {
    const p = normalizeCustomerPhone(c.mobile || c.phone);
    const e = normalizeCustomerEmail(c.email);
    registeredPhoneSet.add(p ? `phone:${p}` : e ? `email:${e}` : `id:${c.id}`);
  }

  const registeredCount =
    params.totalCustomersServerCount !== null && params.totalCustomersServerCount !== undefined
      ? Math.max(params.totalCustomersServerCount, registeredPhoneSet.size)
      : registeredPhoneSet.size;

  // If full customer records aren't loaded yet but server count reports additional accounts, combine safely
  const unresolvedExtraRegistered = Math.max(0, registeredCount - registeredPhoneSet.size);
  const totalUniqueCustomers = identities.length + unresolvedExtraRegistered;

  return {
    totalUniqueCustomers,
    registeredCount,
    orderingUniqueCount: orderingKeys.size,
  };
}

/**
 * D1: Fixed "Today" summary strip independent of the global date filter.
 */
export function computeTodayDashboardSummary(
  orders: Order[],
  excludeTestOrders: boolean,
  referenceNow: Date = new Date()
): TodayDashboardSummary {
  const uniqueOrders = deduplicateOrdersById(orders || []).filter((o) =>
    excludeTestOrders ? !isRealTestOrder(o) : true
  );
  const todayKey = toLocalDateKey(referenceNow);

  const todayOrders = uniqueOrders.filter((o) => {
    const rawDate = o.createdAt || (o as unknown as { date?: string }).date;
    if (!rawDate) return false;
    const d = new Date(rawDate);
    return !Number.isNaN(d.getTime()) && toLocalDateKey(d) === todayKey;
  });

  let todaySalesTotal = 0;
  let todayPendingVerifyCount = 0;
  let todayDeliveredCount = 0;

  for (const o of todayOrders) {
    const bucket = getCanonicalOrderBucket(o);
    if (!isNonRevenueOrder(o)) {
      todaySalesTotal += Math.max(0, Number(o.totalAmount) || 0);
    }
    if (bucket === 'pending' || bucket === 'follow_up') {
      todayPendingVerifyCount += 1;
    }
    if (bucket === 'delivered') {
      todayDeliveredCount += 1;
    }
  }

  return {
    todayOrdersCount: todayOrders.length,
    todaySalesTotal,
    todayPendingVerifyCount,
    todayDeliveredCount,
  };
}

/**
 * Builds the Sales & Order Trend chart points from the SAME global date range & filtered orders.
 */
export function buildDashboardTrendSeries(
  filteredOrders: Order[],
  range: DashboardDateRange,
  isBn: boolean,
  referenceNow: Date = new Date()
): DashboardTrendPoint[] {
  const validOrders = filteredOrders.filter((o) => !isNonRevenueOrder(o));
  const sumRev = (list: Order[]) =>
    list.reduce((sum, o) => sum + Math.max(0, Number(o.totalAmount) || 0), 0);

  const bnWeekdays = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];
  const bnMonths = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];
  const enMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  if (range.preset === 'today' || range.preset === 'yesterday') {
    const targetDay = new Date(referenceNow);
    if (range.preset === 'yesterday') targetDay.setDate(referenceNow.getDate() - 1);
    const targetKey = toLocalDateKey(targetDay);
    const dayOrders = validOrders.filter((o) => {
      const d = new Date(o.createdAt);
      return !Number.isNaN(d.getTime()) && toLocalDateKey(d) === targetKey;
    });
    const slots = [
      { start: 0, end: 3, en: '12–3 AM', bn: 'রাত ১২–৩' },
      { start: 3, end: 6, en: '3–6 AM', bn: 'ভোর ৩–৬' },
      { start: 6, end: 9, en: '6–9 AM', bn: 'সকাল ৬–৯' },
      { start: 9, end: 12, en: '9–12 PM', bn: 'সকাল ৯–১২' },
      { start: 12, end: 15, en: '12–3 PM', bn: 'দুপুর ১২–৩' },
      { start: 15, end: 18, en: '3–6 PM', bn: 'বিকাল ৩–৬' },
      { start: 18, end: 21, en: '6–9 PM', bn: 'সন্ধ্যা ৬–৯' },
      { start: 21, end: 24, en: '9–12 AM', bn: 'রাত ৯–১২' },
    ];
    const dayPrefix =
      range.preset === 'today' ? (isBn ? 'আজ' : 'Today') : isBn ? 'গতকাল' : 'Yesterday';
    return slots.map((slot) => {
      const slotOrders = dayOrders.filter((o) => {
        const h = new Date(o.createdAt).getHours();
        return h >= slot.start && h < slot.end;
      });
      return {
        label: isBn ? slot.bn : slot.en,
        fullLabel: `${dayPrefix} ${isBn ? slot.bn : slot.en}`,
        revenue: sumRev(slotOrders),
        orders: slotOrders.length,
      };
    });
  }

  if (range.preset === '7d') {
    const pts: DashboardTrendPoint[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(referenceNow);
      d.setDate(referenceNow.getDate() - i);
      const dayKey = toLocalDateKey(d);
      const dayStr = isBn ? bnWeekdays[d.getDay()] : d.toLocaleDateString('en-US', { weekday: 'short' });
      const fullDateStr = isBn
        ? `${toBanglaDigits(d.getDate())} ${bnMonths[d.getMonth()]}`
        : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const dayOrders = validOrders.filter((o) => {
        const od = new Date(o.createdAt);
        return !Number.isNaN(od.getTime()) && toLocalDateKey(od) === dayKey;
      });
      pts.push({
        label: dayStr,
        fullLabel: fullDateStr,
        revenue: sumRev(dayOrders),
        orders: dayOrders.length,
      });
    }
    return pts;
  }

  if (range.preset === '30d') {
    const pts: DashboardTrendPoint[] = [];
    for (let i = 4; i >= 0; i--) {
      const endD = new Date(referenceNow);
      endD.setDate(referenceNow.getDate() - i * 6);
      endD.setHours(23, 59, 59, 999);
      const startD = new Date(endD);
      startD.setDate(endD.getDate() - 5);
      startD.setHours(0, 0, 0, 0);
      const endMonthLabel = isBn ? bnMonths[endD.getMonth()] : enMonths[endD.getMonth()];
      const fullLabel = isBn
        ? `${toBanglaDigits(startD.getDate())}–${toBanglaDigits(endD.getDate())} ${endMonthLabel}`
        : `${startD.getDate()}–${endD.getDate()} ${endMonthLabel}`;
      const groupOrders = validOrders.filter((o) => {
        const d = new Date(o.createdAt);
        return !Number.isNaN(d.getTime()) && d >= startD && d <= endD;
      });
      pts.push({
        label: isBn ? `${toBanglaDigits(endD.getDate())} ${endMonthLabel}` : `${endD.getDate()} ${endMonthLabel}`,
        fullLabel,
        revenue: sumRev(groupOrders),
        orders: groupOrders.length,
      });
    }
    return pts;
  }

  if (range.preset === 'month') {
    const currentMonth = referenceNow.getMonth();
    const currentYear = referenceNow.getFullYear();
    const monthName = isBn
      ? bnMonths[currentMonth]
      : referenceNow.toLocaleDateString('en-US', { month: 'long' });
    return [1, 2, 3, 4].map((w) => {
      const label = isBn ? `সপ্তাহ ${toBanglaDigits(w)}` : `Week ${w}`;
      const weekOrders = validOrders.filter((o) => {
        const d = new Date(o.createdAt);
        return (
          !Number.isNaN(d.getTime()) &&
          d.getMonth() === currentMonth &&
          d.getFullYear() === currentYear &&
          Math.min(4, Math.ceil(d.getDate() / 7)) === w
        );
      });
      return {
        label,
        fullLabel: `${monthName} · ${label}`,
        revenue: sumRev(weekOrders),
        orders: weekOrders.length,
      };
    });
  }

  // 'all' or 'custom': group chronologically by day (<= 14 days span) or by month (> 14 days span)
  const dated = validOrders
    .map((o) => ({ o, d: new Date(o.createdAt || '') }))
    .filter((x) => !Number.isNaN(x.d.getTime()))
    .sort((a, b) => a.d.getTime() - b.d.getTime());

  if (dated.length === 0) {
    // Return current month / empty series fallback
    const currentMonth = referenceNow.getMonth();
    return [
      {
        label: isBn ? bnMonths[currentMonth] : enMonths[currentMonth],
        fullLabel: isBn
          ? `${bnMonths[currentMonth]} ${toBanglaDigits(referenceNow.getFullYear())}`
          : `${enMonths[currentMonth]} ${referenceNow.getFullYear()}`,
        revenue: 0,
        orders: 0,
      },
    ];
  }

  const spanDays =
    (dated[dated.length - 1].d.getTime() - dated[0].d.getTime()) / (24 * 60 * 60 * 1000);

  if (spanDays <= 14) {
    const dayMap = new Map<string, { label: string; fullLabel: string; orders: Order[] }>();
    for (const { o, d } of dated) {
      const key = toLocalDateKey(d);
      const shortLabel = isBn
        ? `${toBanglaDigits(d.getDate())} ${bnMonths[d.getMonth()]}`
        : `${d.getDate()} ${enMonths[d.getMonth()]}`;
      const fullLabel = isBn
        ? `${toBanglaDigits(d.getDate())} ${bnMonths[d.getMonth()]} ${toBanglaDigits(d.getFullYear())}`
        : `${d.getDate()} ${enMonths[d.getMonth()]} ${d.getFullYear()}`;
      const existing = dayMap.get(key) || { label: shortLabel, fullLabel, orders: [] };
      existing.orders.push(o);
      dayMap.set(key, existing);
    }
    return Array.from(dayMap.values()).map((v) => ({
      label: v.label,
      fullLabel: v.fullLabel,
      revenue: sumRev(v.orders),
      orders: v.orders.length,
    }));
  }

  const monthMap = new Map<string, { label: string; fullLabel: string; orders: Order[] }>();
  for (const { o, d } of dated) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = isBn ? bnMonths[d.getMonth()] : enMonths[d.getMonth()];
    const fullLabel = isBn
      ? `${label} ${toBanglaDigits(d.getFullYear())}`
      : `${label} ${d.getFullYear()}`;
    const existing = monthMap.get(key) || { label, fullLabel, orders: [] };
    existing.orders.push(o);
    monthMap.set(key, existing);
  }
  return Array.from(monthMap.values()).map((v) => ({
    label: v.label,
    fullLabel: v.fullLabel,
    revenue: sumRev(v.orders),
    orders: v.orders.length,
  }));
}

/**
 * D6: Permission evaluation for Dashboard sections.
 * Super Admin sees everything; roles without finance/accounting (`costs.view` / `payments.gateways`)
 * never see financial profit/cash cards or empty placeholder gaps.
 */
export function computeDashboardPermissions(
  role: UserRole,
  customPermissions?: string[]
): DashboardPermissions {
  const isSuper = role === 'super_admin';
  const canViewFinancials =
    isSuper ||
    hasPermission(role, customPermissions, 'costs.view') ||
    hasPermission(role, customPermissions, 'expenses.view') ||
    hasPermission(role, customPermissions, 'expenses.reports') ||
    hasPermission(role, customPermissions, 'payments.gateways');

  return {
    canViewFinancials,
    canManageCosts:
      isSuper ||
      hasPermission(role, customPermissions, 'costs.manage') ||
      hasPermission(role, customPermissions, 'costs.view') ||
      hasPermission(role, customPermissions, 'expenses.view') ||
      hasPermission(role, customPermissions, 'expenses.reports'),
    canViewPayments: isSuper || hasPermission(role, customPermissions, 'payments.view'),
    canViewOrders: isSuper || hasPermission(role, customPermissions, 'orders.view'),
    canCreateOrders: isSuper || hasPermission(role, customPermissions, 'orders.create'),
    canViewCustomers: isSuper || hasPermission(role, customPermissions, 'customers.view'),
    canViewInventory: isSuper || hasPermission(role, customPermissions, 'inventory.view'),
    canViewProducts: isSuper || hasPermission(role, customPermissions, 'products.view'),
  };
}

/**
 * B2: Builds the single canonical list of notifications shown in BOTH
 * the Bell Badge and the Notification Panel so unread badge === unread rendered items 1:1.
 */
export function buildSyncedAdminNotifications(params: {
  dbNotifications: AdminNotification[];
  orders: Order[];
  products: Product[];
  lowStockThreshold?: number;
  localReadIds?: Set<string>;
}): AdminNotification[] {
  const {
    dbNotifications = [],
    orders = [],
    products = [],
    lowStockThreshold = 5,
    localReadIds = new Set<string>(),
  } = params;

  const uniqueOrders = deduplicateOrdersById(orders);
  const pendingVerifyOrders = uniqueOrders.filter((o) => {
    const b = getCanonicalOrderBucket(o);
    return b === 'pending' || b === 'follow_up';
  });

  const lowStockProducts = (products || []).filter(
    (p) => Number(p.stock ?? 0) <= Math.max(0, lowStockThreshold)
  );

  const combined: AdminNotification[] = [];
  const seenIds = new Set<string>();

  // 1. Live actionable Pending Orders alert (when count > 0)
  if (pendingVerifyOrders.length > 0) {
    const latestOrder = [...pendingVerifyOrders].sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    )[0];
    const id = `live-pending-orders-${pendingVerifyOrders.length}`;
    seenIds.add(id);
    combined.push({
      id,
      type: 'order',
      title: `${toBanglaDigits(pendingVerifyOrders.length)}টি অর্ডার ফোন ভেরিফিকেশনের অপেক্ষায়`,
      message: `সর্বশেষ অর্ডার #${latestOrder?.id || ''} (${latestOrder?.customerName || 'গ্রাহক'}) যাচাই ও কনফার্ম করুন।`,
      isRead: localReadIds.has(id),
      createdAt: latestOrder?.createdAt || new Date().toISOString(),
    });
  }

  // 2. Live Low Stock alert (when count > 0)
  if (lowStockProducts.length > 0) {
    const id = `live-low-stock-${lowStockProducts.length}`;
    seenIds.add(id);
    const sampleNames = lowStockProducts
      .slice(0, 2)
      .map((p) => p.banglaName || p.name)
      .filter(Boolean)
      .join(', ');
    combined.push({
      id,
      type: 'stock',
      title: `${toBanglaDigits(lowStockProducts.length)}টি পণ্যের স্টক কম`,
      message: sampleNames
        ? `${sampleNames}${lowStockProducts.length > 2 ? ' এবং আরও পণ্য' : ''} পুনরায় স্টক করুন।`
        : 'ইনভেন্টরি পেজ থেকে কম স্টকের পণ্যগুলো দেখুন।',
      isRead: localReadIds.has(id),
      createdAt: new Date().toISOString(),
    });
  }

  // 3. Valid persisted DB notifications (cleaned, never ghost/empty)
  for (const n of dbNotifications) {
    if (!n || !n.id || seenIds.has(n.id)) continue;
    if (!String(n.title || '').trim() && !String(n.message || '').trim()) continue;
    seenIds.add(n.id);
    combined.push({
      ...n,
      title: n.title || 'বিজ্ঞপ্তি',
      message: n.message || '',
      isRead: Boolean(n.isRead) || localReadIds.has(n.id),
      createdAt: n.createdAt || new Date().toISOString(),
    });
  }

  return combined;
}
