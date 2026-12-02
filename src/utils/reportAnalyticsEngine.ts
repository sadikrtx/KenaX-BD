import type {
  Category,
  CustomerRecord,
  ExpenseCategory,
  ExpenseRecord,
  Order,
  OtherProfitRecord,
  Product,
  SiteSettings,
  StaffUser,
  StockLog,
} from '../types/index.ts';
import {
  computeUnifiedAverageOrderValue,
  DashboardDateRange,
  DashboardDateRangePreset,
  formatDashboardNumber,
  formatDashboardTaka,
  getDashboardDateRangeLabel,
  isRealTestOrder,
  isWithinDashboardDateRange,
  toBanglaDigits,
  toLocalDateKey,
} from './dashboardOverviewHelpers.ts';
import {
  deduplicateOrdersById,
  getCanonicalOrderBucket,
  getOrderItemsList,
  getOrderPendingCODAmount,
  isNonRevenueOrder,
  normalizeStatusKey,
} from './salesAnalytics.ts';
import {
  computeCourierKhataSummary,
  CourierKhataSummaryResult,
  getOrderAssignmentState,
  normalizeCourierBrandName,
  resolveAreaToDeliveryZone,
} from './deliveryZoneHelper.ts';
import {
  buildInventoryDataset,
  inferLogMovementType,
  INVENTORY_LOW_STOCK_THRESHOLD,
} from './inventoryEngine.ts';
import { EXPENSE_CATEGORY_META } from './costsAnalytics.ts';
import {
  getOrderPrimaryPhone,
  normalizeCustomerEmail,
} from '../components/admin/customers/customerIdentityEngine.ts';
import {
  UNRECORDED_RETURN_REASON,
  buildTestOrderIdSet,
  computeUnifiedReturnAndDamageStats,
  isStockLogExcludedAsTestOrder,
  isTestOrderUnified,
  resolveEffectiveDamageLogQty,
  sanitizeReturnReasonText,
  type ProductReturnSummary,
  type ReturnReasonBreakdownRow,
} from './returnAnalytics.ts';

export type ReportDatePreset = DashboardDateRangePreset;
export type DeadStockWindowDays = 30 | 60 | 90;

export interface ReportFilters {
  dateRange: DashboardDateRange;
  compareEnabled: boolean;
  category: string; // 'all' | '__uncategorized__' | categoryName
  courier: string; // 'all' | '__unassigned__' | canonicalCourierName
  paymentMethod: string; // 'all' | 'cod' | 'bkash' | 'nagad' | 'rocket' | 'other'
  orderStatus: string; // 'all' | OrderStatusBucket
  excludeTestOrders: boolean;
  deadStockDays: DeadStockWindowDays;
}

export interface ComparisonDelta {
  pct: number | null;
  direction: 'up' | 'down' | 'flat';
  textBn: string;
}

export interface ReportSummaryStrip {
  grossSales: number;
  netProductSales: number;
  netProfit: number;
  netProfitMarginPct: number;
  totalExpenses: number;
  ordersCount: number;
  totalPlacedOrdersCount: number;
  averageOrderValue: number;
  deltas?: {
    labelBn: string;
    grossSales: ComparisonDelta;
    netProductSales: ComparisonDelta;
    netProfit: ComparisonDelta;
    totalExpenses: ComparisonDelta;
    ordersCount: ComparisonDelta;
    averageOrderValue: ComparisonDelta;
  } | null;
}

export interface ReportDailyTrendPoint {
  dateKey: string;
  label: string;
  fullLabel: string;
  revenue: number;
  orders: number;
}

export interface ReportProductRow {
  productId: string;
  name: string;
  sku: string;
  category: string;
  unitsSold: number;
  revenue: number;
  cost: number;
  hasCostData: boolean;
  profit: number;
  marginPct: number | null;
  rank: number;
  tier: 'top5' | 'mid' | 'lowest';
}

export interface ReportCategoryRow {
  name: string;
  unitsSold: number;
  revenue: number;
  ordersCount: number;
  sharePct: number;
  exactSharePct: number;
  color: string;
}

export interface ReportOrderSourceRow {
  key: string;
  labelBn: string;
  ordersCount: number;
  revenue: number;
  sharePct: number;
}

export interface ReportPaymentGatewayRow {
  key: 'cod' | 'bkash' | 'nagad' | 'rocket' | 'other';
  labelBn: string;
  count: number;
  revenue: number;
  sharePct: number;
  isActive: boolean;
  color: string;
}

export interface ReportRegionalSplit {
  insideDhaka: {
    ordersCount: number;
    revenue: number;
    deliveryFee: number;
    avgOrder: number;
    sharePct: number;
  };
  outsideDhaka: {
    ordersCount: number;
    revenue: number;
    deliveryFee: number;
    avgOrder: number;
    sharePct: number;
  };
  totalAmount: number;
  totalOrders: number;
}

export interface ReportCollectionSplit {
  paidAmount: number;
  paidCount: number;
  pendingCodAmount: number;
  pendingCodCount: number;
  totalAmount: number;
  paidSharePct: number;
  pendingSharePct: number;
}

export interface PnLRowContributor {
  id: string;
  label: string;
  sublabel?: string;
  date: string;
  amount: number;
}

export interface PnLStatementRow {
  id: string;
  labelBn: string;
  operator: 'base' | 'minus' | 'plus' | 'subtotal' | 'total';
  amount: number;
  marginPct?: number;
  contributors: PnLRowContributor[];
}

export interface ReportCourierRow {
  courierId: string;
  courierName: string;
  totalParcels: number;
  deliveredCount: number;
  returnedCount: number;
  failedCount: number;
  inTransitCount: number;
  successRatePct: number | null;
  codCollected: number;
  codPending: number;
  avgDeliveryDays: number | null;
  isBest: boolean;
}

export interface ReportCustomerRow {
  identityKey: string;
  name: string;
  phone: string;
  ordersCount: number;
  totalSpend: number;
  lastOrderDate: string;
}

export interface ReportAreaRow {
  areaName: string;
  ordersCount: number;
  revenue: number;
  sharePct: number;
}

export interface ReportLowStockItem {
  productId: string;
  name: string;
  sku: string;
  category: string;
  physical: number;
  reserved: number;
  available: number;
  threshold: number;
  unitCost: number | null;
}

export interface ReportDeadStockItem {
  productId: string;
  name: string;
  sku: string;
  category: string;
  available: number;
  daysIdle: number;
  unitCost: number | null;
  trappedCapital: number;
  lastMovementAt: string | null;
}

export interface ReportFastDepletingItem {
  productId: string;
  name: string;
  sku: string;
  available: number;
  soldLast30Days: number;
  dailyVelocity: number;
  daysLeft: number;
}

export interface ReportReturnedOrderRow {
  orderId: string;
  customerName: string;
  itemsSummary: string;
  reason: string;
  amount: number;
  deliveryFeeLoss: number;
  date: string;
  statusBucket: 'returned' | 'failed_delivery';
}

export interface ReportCancelledOrderRow {
  orderId: string;
  customerName: string;
  itemsSummary: string;
  reason: string;
  amount: number;
  date: string;
  statusBucket: 'cancelled' | 'spam';
}

export interface ReportMostReturnedProductRow {
  productId: string;
  name: string;
  returnedUnits: number;
  returnedOrdersCount: number;
  returnedAmount: number;
}

export interface ReportDamageLogRow {
  logId: string;
  productId: string;
  productName: string;
  sku: string;
  typeLabelBn: string;
  qty: number;
  unitCost: number | null;
  lossValue: number;
  reason: string;
  date: string;
}

export interface ReportExpenseCategoryRow {
  category: ExpenseCategory;
  labelBn: string;
  color: string;
  count: number;
  amount: number;
  sharePct: number;
}

export interface ReportStaffRow {
  staffId: string;
  name: string;
  roleLabelBn: string;
  handledOrdersCount: number;
  deliveredOrdersCount: number;
  totalSales: number;
  sharePct: number;
}

export interface ReportAnalyticsDataset {
  filtersAppliedCount: number;
  activePeriodLabelBn: string;
  periodCoverageNoteBn: string | null;
  hasAnyOrdersInPeriod: boolean;
  hasTestOrdersIncluded: boolean;
  includedTestOrdersCount: number;
  detectedTestOrdersTotal: number;
  excludedTestOrderIds: string[];
  availableCategories: string[];
  availableCouriers: string[];

  summaryStrip: ReportSummaryStrip;

  salesReport: {
    dailyTrend: ReportDailyTrendPoint[];
    productsTable: ReportProductRow[];
    categoryBreakdown: ReportCategoryRow[];
    orderSourceBreakdown: ReportOrderSourceRow[];
    collectionSplit: ReportCollectionSplit;
    regionalSplit: ReportRegionalSplit;
    paymentGateways: ReportPaymentGatewayRow[];
  };

  pnlReport: {
    rows: PnLStatementRow[];
    grossPlacedAmount: number;
    returnedAmount: number;
    cancelledAmount: number;
    discountAmount: number;
    netSalesAmount: number;
    cogsAmount: number;
    grossProfitAmount: number;
    otherProfitsAmount: number;
    deliveryExpensesAmount: number;
    otherExpensesAmount: number;
    netProfitAmount: number;
    netProfitMarginPct: number;
    missingCostItemsCount: number;
  };

  courierReport: {
    rows: ReportCourierRow[];
    khataSummary: CourierKhataSummaryResult;
    totalParcels: number;
    totalDelivered: number;
    totalReturned: number;
    totalCodCollected: number;
    totalCodPending: number;
  };

  customerReport: {
    topCustomers: ReportCustomerRow[];
    uniqueCustomersInPeriod: number;
    newCustomersCount: number;
    repeatCustomersCount: number;
    repeatRatePct: number;
    topAreas: ReportAreaRow[];
  };

  stockReport: {
    totalCostValue: number;
    totalSkuCount: number;
    verifiedSkuCount: number;
    unverifiedSkuCount: number;
    costedSkuCount: number;
    lowStockThreshold: number;
    lowStockItems: ReportLowStockItem[];
    deadStockItems: ReportDeadStockItem[];
    totalDeadStockCapital: number;
    fastDepletingItems: ReportFastDepletingItem[];
  };

  returnsAndDamageReport: {
    returnedOrders: ReportReturnedOrderRow[];
    cancelledOrders: ReportCancelledOrderRow[];
    mostReturnedProducts: ReportMostReturnedProductRow[];
    allProductReturnRanking: ProductReturnSummary[];
    allProductDamageRanking: ProductReturnSummary[];
    reasonBreakdown: ReturnReasonBreakdownRow[];
    topReturnedProduct: ProductReturnSummary | null;
    totalReturnedUnits: number;
    returnRatePct: number;
    cancelledRatePct: number;
    totalReturnedAmount: number;
    totalCancelledAmount: number;
    totalReturnDeliveryLoss: number;
    damageLogs: ReportDamageLogRow[];
    totalDamageQty: number;
    totalDamageValue: number;
  };

  expensesSummary: {
    rows: ReportExpenseCategoryRow[];
    totalAmount: number;
    entriesCount: number;
  };

  staffSummary: {
    rows: ReportStaffRow[];
    totalAttributedOrders: number;
    totalAttributedSales: number;
  };

  statementMeta: {
    storeName: string;
    storeLogo: string;
    storePhone: string;
    storeAddress: string;
    refCode: string;
    periodLabelBn: string;
    generatedAtIso: string;
    hasTestOrdersIncluded: boolean;
    includedTestOrdersCount: number;
  };
}

export const UNCATEGORIZED_KEY = '__uncategorized__';
export const UNCATEGORIZED_LABEL_BN = 'ক্যাটাগরি নেই';
export const UNASSIGNED_COURIER_KEY = '__unassigned__';
export const UNASSIGNED_COURIER_LABEL_BN = 'অনির্ধারিত';

const REPORT_CHART_COLORS = [
  '#0F766E',
  '#F2A007',
  '#14B8A6',
  '#334155',
  '#B46900',
  '#64748B',
  '#0284C7',
  '#15803D',
] as const;

const BN_MONTHS_SHORT = [
  'জানু',
  'ফেব্রু',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টে',
  'অক্টো',
  'নভে',
  'ডিসে',
];

const BN_MONTHS_FULL = [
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

export function formatReportBnDate(dt: Date, short = false): string {
  if (Number.isNaN(dt.getTime())) return '—';
  const d = toBanglaDigits(dt.getDate());
  const m = short ? BN_MONTHS_SHORT[dt.getMonth()] : BN_MONTHS_FULL[dt.getMonth()];
  const y = toBanglaDigits(dt.getFullYear());
  return short ? `${d} ${m}` : `${d} ${m}, ${y}`;
}

export function formatReportBnDateTime(dt: Date): string {
  if (Number.isNaN(dt.getTime())) return '—';
  const hh = toBanglaDigits(String(dt.getHours()).padStart(2, '0'));
  const mm = toBanglaDigits(String(dt.getMinutes()).padStart(2, '0'));
  return `${formatReportBnDate(dt, false)} · ${hh}:${mm}`;
}

export function formatReportPercent(value: number, decimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  const fixed = decimals > 0 ? safe.toFixed(decimals).replace(/\.0$/, '') : String(Math.round(safe));
  return `${toBanglaDigits(fixed)}%`;
}

export function classifyPaymentGatewayKey(
  rawMethod?: string | null
): 'cod' | 'bkash' | 'nagad' | 'rocket' | 'other' {
  const lower = String(rawMethod || '').trim().toLowerCase();
  if (!lower || lower.includes('cash') || lower.includes('cod') || lower.includes('delivery')) {
    return 'cod';
  }
  if (lower.includes('bkash') || lower.includes('বিকাশ')) return 'bkash';
  if (lower.includes('nagad') || lower.includes('নগদ')) return 'nagad';
  if (lower.includes('rocket') || lower.includes('রকেট')) return 'rocket';
  return 'other';
}

export function getPaymentGatewayLabelBn(key: 'cod' | 'bkash' | 'nagad' | 'rocket' | 'other'): string {
  switch (key) {
    case 'cod':
      return 'ক্যাশ অন ডেলিভারি';
    case 'bkash':
      return 'বিকাশ';
    case 'nagad':
      return 'নগদ';
    case 'rocket':
      return 'রকেট';
    case 'other':
    default:
      return 'অন্যান্য';
  }
}

export function getStaffRoleLabelBn(role?: string): string {
  const r = String(role || '').toLowerCase();
  if (r === 'super_admin') return 'সুপার অ্যাডমিন';
  if (r === 'admin') return 'অ্যাডমিন';
  if (r === 'manager') return 'ম্যানেজার';
  if (r === 'moderator') return 'মডারেটর';
  return role || 'স্টাফ';
}

/**
 * Resolves a product's real category strictly from store taxonomy (`Product.category` or `Category` list).
 * Never returns `"General"` — uncategorized products resolve to `"ক্যাটাগরি নেই"`.
 */
export function resolveProductCategoryName(
  product: Product | undefined,
  itemCategoryFallback?: string,
  categories: Category[] = []
): string {
  const raw = String(product?.category || product?.categoryName || itemCategoryFallback || '').trim();
  if (!raw || raw.toLowerCase() === 'uncategorized') {
    if (product && (product as any).categoryId) {
      const catMatch = categories.find((c) => c.id === (product as any).categoryId);
      if (catMatch?.name?.trim()) return catMatch.name.trim();
    }
    return UNCATEGORIZED_LABEL_BN;
  }
  return raw;
}

function matchProductStrict(
  products: Product[],
  item: { productId?: string; sku?: string; productName?: string }
): Product | undefined {
  return products.find(
    (p) =>
      (item.productId && p.id === item.productId) ||
      (item.sku && p.sku && p.sku.toLowerCase() === item.sku.toLowerCase()) ||
      (item.productName &&
        p.name &&
        p.name.trim().toLowerCase() === item.productName.trim().toLowerCase())
  );
}

/**
 * Computes paid vs pending amount for a single active (non-cancelled, non-returned) order
 * so that `paidAmount + pendingAmount === orderTotal` cleanly across all reports.
 */
function resolveActiveOrderPaidAndPending(order: Order): {
  total: number;
  paid: number;
  pending: number;
} {
  const total = Math.max(0, Number(order.totalAmount ?? (order as any).total ?? 0) || 0);
  const bucket = getCanonicalOrderBucket(order);
  const payStatus = normalizeStatusKey(order.paymentStatus);
  const explicitPaid = Number(order.paidAmount);

  if (payStatus === 'paid' || payStatus === 'verified' || payStatus === 'paid on delivery') {
    return { total, paid: total, pending: 0 };
  }

  if (bucket === 'delivered') {
    const codDue = getOrderPendingCODAmount(order);
    if (codDue > 0 && (order as any).codCollectionState === 'courier_held') {
      const paidVal = Math.max(0, total - codDue);
      return { total, paid: paidVal, pending: codDue };
    }
    if (payStatus === 'partial' && Number.isFinite(explicitPaid) && explicitPaid > 0) {
      const paidVal = Math.min(total, explicitPaid);
      return { total, paid: paidVal, pending: Math.max(0, total - paidVal) };
    }
    return { total, paid: total, pending: 0 };
  }

  const paidVal =
    Number.isFinite(explicitPaid) && explicitPaid > 0 ? Math.min(total, explicitPaid) : 0;
  const pendingVal = Math.max(0, total - paidVal);
  return { total, paid: paidVal, pending: pendingVal };
}

/**
 * Computes equal-length preceding date bounds for period-over-period comparisons.
 */
export function computePreviousPeriodBounds(
  range: DashboardDateRange,
  referenceNow: Date = new Date()
): { start: Date; end: Date; labelBn: string } | null {
  if (range.preset === 'all') return null;

  const startOfDay = (d: Date) => {
    const c = new Date(d);
    c.setHours(0, 0, 0, 0);
    return c;
  };
  const endOfDay = (d: Date) => {
    const c = new Date(d);
    c.setHours(23, 59, 59, 999);
    return c;
  };

  if (range.preset === 'today') {
    const yest = new Date(referenceNow);
    yest.setDate(referenceNow.getDate() - 1);
    return { start: startOfDay(yest), end: endOfDay(yest), labelBn: 'গতকালের তুলনায়' };
  }
  if (range.preset === 'yesterday') {
    const dayBefore = new Date(referenceNow);
    dayBefore.setDate(referenceNow.getDate() - 2);
    return { start: startOfDay(dayBefore), end: endOfDay(dayBefore), labelBn: 'তার আগের দিনের তুলনায়' };
  }
  if (range.preset === '7d') {
    // Exact 7-day window right before the current 7-day window (now-6..now => now-13..now-7)
    const curStart = startOfDay(referenceNow);
    curStart.setDate(curStart.getDate() - 6);
    const prevEnd = new Date(curStart.getTime() - 1);
    const prevStart = startOfDay(new Date(prevEnd));
    prevStart.setDate(prevStart.getDate() - 6);
    return { start: prevStart, end: prevEnd, labelBn: 'পূর্ববর্তী ৭ দিনের তুলনায়' };
  }
  if (range.preset === '30d') {
    const curStart = startOfDay(referenceNow);
    curStart.setDate(curStart.getDate() - 29);
    const prevEnd = new Date(curStart.getTime() - 1);
    const prevStart = startOfDay(new Date(prevEnd));
    prevStart.setDate(prevStart.getDate() - 29);
    return { start: prevStart, end: prevEnd, labelBn: 'পূর্ববর্তী ৩০ দিনের তুলনায়' };
  }
  if (range.preset === 'month') {
    const start = new Date(referenceNow.getFullYear(), referenceNow.getMonth() - 1, 1, 0, 0, 0, 0);
    const end = new Date(referenceNow.getFullYear(), referenceNow.getMonth(), 0, 23, 59, 59, 999);
    return { start, end, labelBn: 'গত মাসের তুলনায়' };
  }
  if (range.preset === 'custom') {
    const curStart = range.startDate
      ? startOfDay(new Date(`${range.startDate}T00:00:00`))
      : startOfDay(referenceNow);
    const curEnd = range.endDate
      ? endOfDay(new Date(`${range.endDate}T00:00:00`))
      : endOfDay(referenceNow);
    if (Number.isNaN(curStart.getTime()) || Number.isNaN(curEnd.getTime())) return null;
    const spanMs = Math.max(24 * 3600 * 1000, curEnd.getTime() - curStart.getTime() + 1);
    const prevEnd = new Date(curStart.getTime() - 1);
    const prevStart = new Date(curStart.getTime() - spanMs);
    return { start: prevStart, end: prevEnd, labelBn: 'পূর্ববর্তী সমান সময়ের তুলনায়' };
  }
  return null;
}

function buildComparisonDelta(current: number, previous: number): ComparisonDelta {
  if (previous === 0) {
    if (current === 0) {
      return { pct: 0, direction: 'flat', textBn: '০%' };
    }
    return { pct: null, direction: current > 0 ? 'up' : 'down', textBn: current > 0 ? 'নতুন' : '−১০০%' };
  }
  const pct = Math.round(((current - previous) / Math.abs(previous)) * 100);
  if (pct === 0) return { pct: 0, direction: 'flat', textBn: '০%' };
  const sign = pct > 0 ? '+' : '−';
  return {
    pct,
    direction: pct > 0 ? 'up' : 'down',
    textBn: `${sign}${toBanglaDigits(Math.abs(pct))}%`,
  };
}

/**
 * Largest-remainder percentage allocation so slice % totals sum cleanly to 100%.
 */
function allocateRoundedPercentages(values: number[]): number[] {
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  if (total <= 0) return values.map(() => 0);
  const raw = values.map((v) => (Math.max(0, v) / total) * 100);
  const floors = raw.map((r) => Math.floor(r));
  let remainder = 100 - floors.reduce((s, f) => s + f, 0);
  const indexed = raw
    .map((r, i) => ({ i, frac: r - floors[i] }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < indexed.length && remainder > 0; k++) {
    floors[indexed[k].i] += 1;
    remainder -= 1;
  }
  return floors;
}

function isOrderInsideDhaka(order: Order, settings?: SiteSettings | null): boolean {
  const zone = resolveAreaToDeliveryZone(
    {
      division: order.division || order.customerDivision,
      district: order.district,
      upazila: order.upazila,
      area: order.area,
      address: order.fullAddress || order.deliveryAddress || order.address,
      deliveryZone:
        order.deliveryZoneName || (order as any).deliveryZone || (order as any).deliveryType,
    },
    settings
  );
  return zone.id === 'inside_dhaka';
}

function resolveOrderSourceGroup(order: Order): { key: string; labelBn: string } {
  const rawSource = String(order.orderSource || (order as any).source || '')
    .trim()
    .toLowerCase();
  if (
    rawSource.includes('landing') ||
    rawSource.includes('funnel') ||
    Boolean(order.landingPageId || order.landingPageSlug)
  ) {
    return { key: 'landing_page', labelBn: 'ল্যান্ডিং পেজ' };
  }
  if (
    rawSource === 'manual' ||
    rawSource === 'admin' ||
    Boolean(order.orderSourceChannel) ||
    rawSource.includes('whatsapp') ||
    rawSource.includes('messenger') ||
    rawSource.includes('phone')
  ) {
    return { key: 'manual', labelBn: 'ম্যানুয়াল / ফোন / ইনবক্স' };
  }
  if (rawSource.includes('chatbot') || order.isAiBotOrder) {
    return { key: 'chatbot', labelBn: 'চ্যাটবট' };
  }
  return { key: 'storefront', labelBn: 'স্টোরফ্রন্ট (ওয়েবসাইট)' };
}

const DHAKA_CANONICAL_PATTERNS = new Set([
  'dhaka',
  'dhaka city',
  'dhaka metro',
  'dhaka metropolitan',
  'dhaka north',
  'dhaka south',
  'inside dhaka',
  'inside dhaka city',
  'dhaka inside',
  'ঢাকা',
  'ঢাকা সিটি',
  'ঢাকা মেট্রো',
  'ঢাকা মহানগর',
  'ঢাকার ভেতরে',
  'ঢাকার ভিতরে',
  'ঢাকার ভেতর',
  'ঢাকার ভিতর',
  'ঢাকা শহরের ভেতরে',
  'ঢাকা শহরের ভিতরে',
]);

function normalizeAreaToken(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (DHAKA_CANONICAL_PATTERNS.has(lower)) {
    return 'ঢাকা';
  }
  return cleaned;
}

function resolveOrderAreaLabel(order: Order): string {
  const rawDistrict = String(order.district || '').trim();
  const rawDivision = String(order.division || order.customerDivision || '').trim();
  const rawArea = String(order.area || '').trim();

  const district = normalizeAreaToken(rawDistrict);
  const division = normalizeAreaToken(rawDivision);
  const area = normalizeAreaToken(rawArea);

  if (district === 'ঢাকা' || (!district && (division === 'ঢাকা' || area === 'ঢাকা'))) {
    return 'ঢাকা';
  }
  if (district && division && district.toLowerCase() !== division.toLowerCase()) {
    return `${district} (${division})`;
  }
  if (district) return district;
  if (division) return division;
  if (area) return area;
  return 'এলাকা উল্লেখ নেই';
}

function extractOrderIssueReasonBn(order: Order, fallbackBn: string): string {
  const direct = String(
    order.returnReason ||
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
  return fallbackBn;
}

function summarizeOrderItemsBn(order: Order): string {
  const items = getOrderItemsList(order);
  if (items.length === 0) return 'পণ্য উল্লেখ নেই';
  if (items.length === 1) {
    return `${items[0].productName} × ${toBanglaDigits(items[0].quantity)}`;
  }
  const totalQty = items.reduce((s, it) => s + it.quantity, 0);
  return `${items[0].productName} + আরও ${toBanglaDigits(items.length - 1)}টি (মোট ${toBanglaDigits(totalQty)} পিস)`;
}

function computeOrderCostWithReport(
  order: Order,
  products: Product[]
): { cost: number; missingCostCount: number } {
  const items = getOrderItemsList(order);
  let cost = 0;
  let missingCostCount = 0;
  for (const item of items) {
    const rawItemCost = Number((order.items || []).find((i) => i.productId === item.productId)?.costPrice);
    if (Number.isFinite(rawItemCost) && rawItemCost > 0) {
      cost += rawItemCost * item.quantity;
      continue;
    }
    const matched = matchProductStrict(products, item);
    if (matched?.costPrice && Number(matched.costPrice) > 0) {
      cost += Number(matched.costPrice) * item.quantity;
    } else {
      missingCostCount += 1;
    }
  }
  return { cost, missingCostCount };
}

export function buildReportAnalyticsDataset(params: {
  orders: Order[];
  products: Product[];
  categories?: Category[];
  expenses?: ExpenseRecord[];
  otherProfits?: OtherProfitRecord[];
  customers?: CustomerRecord[];
  stockLogs?: StockLog[];
  staffList?: StaffUser[];
  settings?: SiteSettings | null;
  filters: ReportFilters;
  referenceNow?: Date;
}): ReportAnalyticsDataset {
  const {
    orders = [],
    products = [],
    categories = [],
    expenses = [],
    otherProfits = [],
    customers = [],
    stockLogs = [],
    staffList = [],
    settings = null,
    filters,
    referenceNow = new Date(),
  } = params;

  const allUniqueOrders = deduplicateOrdersById(orders);
  const allDetectedTestOrders = allUniqueOrders.filter((o) => isTestOrderUnified(o));
  const detectedTestOrdersTotal = allDetectedTestOrders.length;

  // Test-filter base
  const testScopedOrders = filters.excludeTestOrders
    ? allUniqueOrders.filter((o) => !isTestOrderUnified(o))
    : allUniqueOrders;

  // Real excluded test order IDs for the active period (e.g. ["KB-404410"])
  const excludedTestOrderIds = filters.excludeTestOrders
    ? Array.from(
        new Set(
          allDetectedTestOrders
            .filter((o) =>
              isWithinDashboardDateRange(
                o.createdAt || (o as any).date,
                filters.dateRange,
                referenceNow
              )
            )
            .map((o) => String(o.siteOrderNumber || o.id || '').trim())
            .filter(Boolean)
        )
      )
    : [];

  // Available filter options from real products & orders
  const catSet = new Set<string>();
  let hasUncategorized = false;
  for (const p of products) {
    const c = resolveProductCategoryName(p, undefined, categories);
    if (c === UNCATEGORIZED_LABEL_BN) hasUncategorized = true;
    else catSet.add(c);
  }
  const availableCategories = Array.from(catSet).sort((a, b) => a.localeCompare(b));
  if (hasUncategorized) availableCategories.push(UNCATEGORIZED_LABEL_BN);

  const courierSet = new Set<string>(['SteadFast', 'Pathao', 'RedX', 'Carrybee']);
  for (const o of testScopedOrders) {
    const c = normalizeCourierBrandName(o.courierName || (o as any).courier);
    if (c) courierSet.add(c);
  }
  const availableCouriers = Array.from(courierSet);

  const orderMatchesNonDateFilters = (order: Order): boolean => {
    // Category filter
    if (filters.category !== 'all') {
      const items = getOrderItemsList(order);
      const matchesCat = items.some((it) => {
        const matched = matchProductStrict(products, it);
        const cat = resolveProductCategoryName(matched, (it as any).category, categories);
        if (filters.category === UNCATEGORIZED_KEY || filters.category === UNCATEGORIZED_LABEL_BN) {
          return cat === UNCATEGORIZED_LABEL_BN;
        }
        return cat === filters.category;
      });
      if (!matchesCat) return false;
    }

    // Courier filter
    if (filters.courier !== 'all') {
      const assignment = getOrderAssignmentState(order);
      if (filters.courier === UNASSIGNED_COURIER_KEY || filters.courier === UNASSIGNED_COURIER_LABEL_BN) {
        if (assignment.canonicalCourierName) return false;
      } else if (
        assignment.canonicalCourierName.toLowerCase() !== filters.courier.toLowerCase()
      ) {
        return false;
      }
    }

    // Payment method filter
    if (filters.paymentMethod !== 'all') {
      const gw = classifyPaymentGatewayKey(order.paymentMethod);
      if (gw !== filters.paymentMethod) return false;
    }

    // Order status filter
    if (filters.orderStatus !== 'all') {
      const bucket = getCanonicalOrderBucket(order);
      if (bucket !== filters.orderStatus) return false;
    }

    return true;
  };

  const dateFilteredOrders = testScopedOrders.filter((o) =>
    isWithinDashboardDateRange(o.createdAt || (o as any).date, filters.dateRange, referenceNow)
  );
  const filteredOrders = dateFilteredOrders.filter(orderMatchesNonDateFilters);

  const includedTestOrdersCount = filteredOrders.filter((o) => isTestOrderUnified(o)).length;
  const hasTestOrdersIncluded = !filters.excludeTestOrders && includedTestOrdersCount > 0;

  // Date-filtered expenses & other profits
  const filteredExpenses = (expenses || []).filter((e) => {
    if (!e) return false;
    if (!isWithinDashboardDateRange(e.date || e.createdAt, filters.dateRange, referenceNow)) {
      return false;
    }
    if (filters.courier !== 'all' && filters.courier !== UNASSIGNED_COURIER_KEY) {
      const expCourier = normalizeCourierBrandName(e.courier);
      if (expCourier && expCourier.toLowerCase() !== filters.courier.toLowerCase()) {
        return false;
      }
    }
    return true;
  });

  const filteredOtherProfits = (otherProfits || []).filter(
    (p) => p && isWithinDashboardDateRange(p.date || p.createdAt, filters.dateRange, referenceNow)
  );

  // Separate orders cleanly (F1: NEVER mix Cancelled or Returned into sales!)
  const activeOrders = filteredOrders.filter((o) => !isNonRevenueOrder(o));
  const returnedOrdersRaw = filteredOrders.filter((o) => {
    const b = getCanonicalOrderBucket(o);
    return b === 'returned' || b === 'failed_delivery';
  });
  const cancelledOrdersRaw = filteredOrders.filter((o) => {
    const b = getCanonicalOrderBucket(o);
    return b === 'cancelled' || b === 'spam';
  });

  // ============================================================================
  // FINANCIAL CORE + SECTION 3 P&L
  // ============================================================================
  let grossSales = 0;
  let netProductSales = 0;
  let discountsGiven = 0;
  let totalCogs = 0;
  let missingCostItemsCount = 0;

  const activeContributorsGross: PnLRowContributor[] = [];
  const discountContributors: PnLRowContributor[] = [];
  const cogsContributors: PnLRowContributor[] = [];

  for (const o of activeOrders) {
    const total = Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0);
    const delivery = Math.max(0, Number(o.deliveryCharge ?? 0) || 0);
    const discount = Math.max(0, Number(o.discountAmount ?? o.discount ?? 0) || 0);
    const prodSales = Math.max(0, total - delivery);
    const { cost, missingCostCount } = computeOrderCostWithReport(o, products);

    grossSales += total;
    netProductSales += prodSales;
    discountsGiven += discount;
    totalCogs += cost;
    missingCostItemsCount += missingCostCount;

    const dtStr = o.createdAt ? formatReportBnDate(new Date(o.createdAt), true) : '—';
    activeContributorsGross.push({
      id: o.id,
      label: `#${o.siteOrderNumber || o.id} · ${o.customerName || 'গ্রাহক'}`,
      sublabel: summarizeOrderItemsBn(o),
      date: dtStr,
      amount: total,
    });
    if (discount > 0) {
      discountContributors.push({
        id: `disc-${o.id}`,
        label: `#${o.siteOrderNumber || o.id} · ${o.couponCode || 'সরাসরি ছাড়'}`,
        sublabel: o.customerName || 'গ্রাহক',
        date: dtStr,
        amount: discount,
      });
    }
    if (cost > 0) {
      cogsContributors.push({
        id: `cogs-${o.id}`,
        label: `#${o.siteOrderNumber || o.id} · ${o.customerName || 'গ্রাহক'}`,
        sublabel: summarizeOrderItemsBn(o),
        date: dtStr,
        amount: cost,
      });
    }
  }

  let returnedAmount = 0;
  const returnedContributors: PnLRowContributor[] = [];
  for (const o of returnedOrdersRaw) {
    const total = Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0);
    returnedAmount += total;
    returnedContributors.push({
      id: `ret-${o.id}`,
      label: `#${o.siteOrderNumber || o.id} · ${o.customerName || 'গ্রাহক'}`,
      sublabel: extractOrderIssueReasonBn(o, 'ফেরত অর্ডার'),
      date: o.createdAt ? formatReportBnDate(new Date(o.createdAt), true) : '—',
      amount: total,
    });
  }

  let cancelledAmount = 0;
  const cancelledContributors: PnLRowContributor[] = [];
  for (const o of cancelledOrdersRaw) {
    const total = Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0);
    cancelledAmount += total;
    cancelledContributors.push({
      id: `can-${o.id}`,
      label: `#${o.siteOrderNumber || o.id} · ${o.customerName || 'গ্রাহক'}`,
      sublabel: extractOrderIssueReasonBn(o, 'বাতিল অর্ডার'),
      date: o.createdAt ? formatReportBnDate(new Date(o.createdAt), true) : '—',
      amount: total,
    });
  }

  const grossPlacedAmount = grossSales + discountsGiven + returnedAmount + cancelledAmount;
  const grossProfitAmount = grossSales - totalCogs;

  const allPlacedContributors: PnLRowContributor[] = [
    ...activeOrders.map((o) => {
      const total = Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0);
      const discount = Math.max(0, Number(o.discountAmount ?? o.discount ?? 0) || 0);
      return {
        id: `placed-${o.id}`,
        label: `#${o.siteOrderNumber || o.id} · ${o.customerName || 'গ্রাহক'}`,
        sublabel: summarizeOrderItemsBn(o),
        date: o.createdAt ? formatReportBnDate(new Date(o.createdAt), true) : '—',
        amount: total + discount,
      };
    }),
    ...returnedContributors,
    ...cancelledContributors,
  ];

  const otherProfitsAmount = filteredOtherProfits.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const deliveryExpensesList = filteredExpenses.filter(
    (e) => e.category === 'delivery' || e.category === 'shipping'
  );
  const otherExpensesList = filteredExpenses.filter(
    (e) => e.category !== 'delivery' && e.category !== 'shipping'
  );
  const deliveryExpensesAmount = deliveryExpensesList.reduce(
    (s, e) => s + (Number(e.amount) || 0),
    0
  );
  const otherExpensesAmount = otherExpensesList.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const totalExpenses = deliveryExpensesAmount + otherExpensesAmount;

  const netProfitAmount = grossProfitAmount + otherProfitsAmount - totalExpenses;
  const netProfitMarginPct = grossSales > 0 ? Math.round((netProfitAmount / grossSales) * 100) : 0;

  const pnlRows: PnLStatementRow[] = [
    {
      id: 'gross_placed',
      labelBn: 'মোট বিক্রয় (ছাড়, ফেরত ও বাতিলের আগে)',
      operator: 'base',
      amount: grossPlacedAmount,
      contributors: allPlacedContributors,
    },
    {
      id: 'returned_deduction',
      labelBn: 'ফেরত অর্ডারের টাকা',
      operator: 'minus',
      amount: returnedAmount,
      contributors: returnedContributors,
    },
    {
      id: 'cancelled_deduction',
      labelBn: 'বাতিল অর্ডারের টাকা',
      operator: 'minus',
      amount: cancelledAmount,
      contributors: cancelledContributors,
    },
    {
      id: 'discount_deduction',
      labelBn: 'ছাড় (কুপন ও প্রোমো)',
      operator: 'minus',
      amount: discountsGiven,
      contributors: discountContributors,
    },
    {
      id: 'net_sales',
      labelBn: 'নিট বিক্রয় (সক্রিয় অর্ডার)',
      operator: 'subtotal',
      amount: grossSales,
      contributors: activeContributorsGross,
    },
    {
      id: 'cogs',
      labelBn: 'পণ্যের ক্রয়মূল্য',
      operator: 'minus',
      amount: totalCogs,
      contributors: cogsContributors,
    },
    {
      id: 'gross_profit',
      labelBn: 'গ্রস লাভ',
      operator: 'subtotal',
      amount: grossProfitAmount,
      marginPct: grossSales > 0 ? Math.round((grossProfitAmount / grossSales) * 100) : 0,
      contributors: [],
    },
    ...(otherProfitsAmount > 0
      ? [
          {
            id: 'other_profits',
            labelBn: 'অন্যান্য আয়',
            operator: 'plus' as const,
            amount: otherProfitsAmount,
            contributors: filteredOtherProfits.map((p) => ({
              id: p.id,
              label: p.title || 'অন্যান্য আয়',
              sublabel: p.sourceOrigin,
              date: formatReportBnDate(new Date(p.date || p.createdAt), true),
              amount: Number(p.amount) || 0,
            })),
          },
        ]
      : []),
    {
      id: 'delivery_expenses',
      labelBn: 'ডেলিভারি খরচ',
      operator: 'minus',
      amount: deliveryExpensesAmount,
      contributors: deliveryExpensesList.map((e) => ({
        id: e.id,
        label: e.title || 'ডেলিভারি খরচ',
        sublabel: e.courier || EXPENSE_CATEGORY_META[e.category]?.bn,
        date: formatReportBnDate(new Date(e.date || e.createdAt), true),
        amount: Number(e.amount) || 0,
      })),
    },
    {
      id: 'other_expenses',
      labelBn: 'অন্যান্য খরচ',
      operator: 'minus',
      amount: otherExpensesAmount,
      contributors: otherExpensesList.map((e) => ({
        id: e.id,
        label: e.title || 'খরচ',
        sublabel: EXPENSE_CATEGORY_META[e.category]?.bn || e.category,
        date: formatReportBnDate(new Date(e.date || e.createdAt), true),
        amount: Number(e.amount) || 0,
      })),
    },
    {
      id: 'net_profit',
      labelBn: 'নিট লাভ',
      operator: 'total',
      amount: netProfitAmount,
      marginPct: netProfitMarginPct,
      contributors: [],
    },
  ];

  // ============================================================================
  // SECTION 1 COMPARISON DELTAS (when Compare toggle ON)
  // ============================================================================
  const averageOrderValue = computeUnifiedAverageOrderValue(grossSales, activeOrders.length);
  let deltas: ReportSummaryStrip['deltas'] = null;

  if (filters.compareEnabled) {
    const prevBounds = computePreviousPeriodBounds(filters.dateRange, referenceNow);
    if (prevBounds) {
      const prevOrders = testScopedOrders.filter((o) => {
        const dt = o.createdAt || (o as any).date;
        if (!dt) return false;
        const d = new Date(dt);
        if (Number.isNaN(d.getTime())) return false;
        return d >= prevBounds.start && d <= prevBounds.end && orderMatchesNonDateFilters(o);
      });
      const prevActive = prevOrders.filter((o) => !isNonRevenueOrder(o));
      const prevGross = prevActive.reduce(
        (s, o) => s + Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0),
        0
      );
      const prevNetProduct = prevActive.reduce(
        (s, o) =>
          s +
          Math.max(
            0,
            (Number(o.totalAmount ?? (o as any).total ?? 0) || 0) - (Number(o.deliveryCharge) || 0)
          ),
        0
      );
      const prevCogs = prevActive.reduce(
        (s, o) => s + computeOrderCostWithReport(o, products).cost,
        0
      );
      const prevExp = (expenses || [])
        .filter((e) => {
          const dt = e?.date || e?.createdAt;
          if (!dt) return false;
          const d = new Date(dt);
          return !Number.isNaN(d.getTime()) && d >= prevBounds.start && d <= prevBounds.end;
        })
        .reduce((s, e) => s + (Number(e.amount) || 0), 0);
      const prevOtherProfits = (otherProfits || [])
        .filter((p) => {
          const dt = p?.date || p?.createdAt;
          if (!dt) return false;
          const d = new Date(dt);
          return !Number.isNaN(d.getTime()) && d >= prevBounds.start && d <= prevBounds.end;
        })
        .reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const prevNetProfit = prevGross - prevCogs + prevOtherProfits - prevExp;
      const prevAov = computeUnifiedAverageOrderValue(prevGross, prevActive.length);

      deltas = {
        labelBn: prevBounds.labelBn,
        grossSales: buildComparisonDelta(grossSales, prevGross),
        netProductSales: buildComparisonDelta(netProductSales, prevNetProduct),
        netProfit: buildComparisonDelta(netProfitAmount, prevNetProfit),
        totalExpenses: buildComparisonDelta(totalExpenses, prevExp),
        ordersCount: buildComparisonDelta(activeOrders.length, prevActive.length),
        averageOrderValue: buildComparisonDelta(averageOrderValue, prevAov),
      };
    }
  }

  // ============================================================================
  // SECTION 2: SALES REPORT (Daily Trend, Products Table, Category, Source, Splits)
  // ============================================================================
  const byDayMap = new Map<string, { dt: Date; revenue: number; orders: number }>();
  for (const o of activeOrders) {
    const raw = o.createdAt || (o as any).date;
    if (!raw) continue;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) continue;
    const key = toLocalDateKey(d);
    const cur = byDayMap.get(key) || {
      dt: new Date(d.getFullYear(), d.getMonth(), d.getDate()),
      revenue: 0,
      orders: 0,
    };
    cur.revenue += Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0);
    cur.orders += 1;
    byDayMap.set(key, cur);
  }
  const dailyTrend: ReportDailyTrendPoint[] = Array.from(byDayMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dateKey, v]) => ({
      dateKey,
      label: formatReportBnDate(v.dt, true),
      fullLabel: formatReportBnDate(v.dt, false),
      revenue: v.revenue,
      orders: v.orders,
    }));

  // Product Breakdown + Category Breakdown (same single taxonomy, zero "General"!)
  const prodAgg = new Map<
    string,
    {
      productId: string;
      name: string;
      sku: string;
      category: string;
      unitsSold: number;
      revenue: number;
      cost: number;
      hasCostData: boolean;
    }
  >();
  const catAgg = new Map<string, { unitsSold: number; revenue: number; orderIds: Set<string> }>();

  for (const o of activeOrders) {
    const items = getOrderItemsList(o);
    const oSubtotal = items.reduce((s, it) => s + it.unitPrice * it.quantity, 0);
    const oOrderNetProduct = Math.max(
      0,
      (Number(o.totalAmount ?? (o as any).total ?? 0) || 0) - (Number(o.deliveryCharge) || 0)
    );
    // Scale item lines proportionally if order discount exists so category/product net sums tie cleanly
    const scaleFactor = oSubtotal > 0 ? oOrderNetProduct / oSubtotal : 1;

    for (const item of items) {
      const matched = matchProductStrict(products, item);
      const catName = resolveProductCategoryName(matched, (item as any).category, categories);

      // If category filter is set, skip items from other categories inside multi-item orders
      if (filters.category !== 'all') {
        const targetCat =
          filters.category === UNCATEGORIZED_KEY ? UNCATEGORIZED_LABEL_BN : filters.category;
        if (catName !== targetCat) continue;
      }

      const lineRevenue = Math.round(item.unitPrice * item.quantity * scaleFactor);
      const orderItemCost = Number(
        (o.items || []).find((i) => i.productId === item.productId)?.costPrice
      );
      const unitCost =
        Number.isFinite(orderItemCost) && orderItemCost > 0
          ? orderItemCost
          : matched?.costPrice && Number(matched.costPrice) > 0
          ? Number(matched.costPrice)
          : 0;

      const pKey = matched?.id || item.sku || item.productName;
      const pCur = prodAgg.get(pKey) || {
        productId: matched?.id || item.productId || pKey,
        name: matched?.banglaName || matched?.name || item.productName,
        sku: matched?.sku || item.sku || '—',
        category: catName,
        unitsSold: 0,
        revenue: 0,
        cost: 0,
        hasCostData: false,
      };
      pCur.unitsSold += item.quantity;
      pCur.revenue += lineRevenue;
      if (unitCost > 0) {
        pCur.cost += unitCost * item.quantity;
        pCur.hasCostData = true;
      }
      prodAgg.set(pKey, pCur);

      const cCur = catAgg.get(catName) || { unitsSold: 0, revenue: 0, orderIds: new Set<string>() };
      cCur.unitsSold += item.quantity;
      cCur.revenue += lineRevenue;
      cCur.orderIds.add(o.id);
      catAgg.set(catName, cCur);
    }
  }

  const sortedProdList = Array.from(prodAgg.values()).sort(
    (a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold
  );
  const productsTable: ReportProductRow[] = sortedProdList.map((p, idx) => {
    const profit = p.revenue - p.cost;
    const marginPct =
      p.hasCostData && p.revenue > 0 ? Math.round((profit / p.revenue) * 100) : null;
    const tier: ReportProductRow['tier'] =
      idx < 5
        ? 'top5'
        : sortedProdList.length > 6 && idx >= sortedProdList.length - Math.min(3, Math.floor(sortedProdList.length / 3))
        ? 'lowest'
        : 'mid';
    return {
      ...p,
      profit,
      marginPct,
      rank: idx + 1,
      tier,
    };
  });

  const sortedCatEntries = Array.from(catAgg.entries())
    .map(([name, info]) => ({
      name,
      unitsSold: info.unitsSold,
      revenue: info.revenue,
      ordersCount: info.orderIds.size,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const catDenominator =
    sortedCatEntries.reduce((s, c) => s + c.revenue, 0) || netProductSales;
  const allocatedCatShares = allocateRoundedPercentages(sortedCatEntries.map((c) => c.revenue));

  const categoryBreakdown: ReportCategoryRow[] = sortedCatEntries.map((cat, idx) => ({
    ...cat,
    sharePct: allocatedCatShares[idx] ?? 0,
    exactSharePct:
      catDenominator > 0 ? Math.round((cat.revenue / catDenominator) * 1000) / 10 : 0,
    color: REPORT_CHART_COLORS[idx % REPORT_CHART_COLORS.length],
  }));

  // Order Source Breakdown
  const sourceMap = new Map<string, { labelBn: string; ordersCount: number; revenue: number }>();
  for (const o of activeOrders) {
    const src = resolveOrderSourceGroup(o);
    const cur = sourceMap.get(src.key) || { labelBn: src.labelBn, ordersCount: 0, revenue: 0 };
    cur.ordersCount += 1;
    cur.revenue += Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0);
    sourceMap.set(src.key, cur);
  }
  const sourceListRaw = Array.from(sourceMap.entries())
    .map(([key, v]) => ({ key, ...v }))
    .sort((a, b) => b.revenue - a.revenue || b.ordersCount - a.ordersCount);
  const sourceShares = allocateRoundedPercentages(sourceListRaw.map((s) => s.ordersCount));
  const orderSourceBreakdown: ReportOrderSourceRow[] = sourceListRaw.map((s, idx) => ({
    ...s,
    sharePct: sourceShares[idx] ?? 0,
  }));

  // F2: Collection Split (separate Paid vs Pending COD)
  let paidAmount = 0;
  let paidCount = 0;
  let pendingCodAmount = 0;
  let pendingCodCount = 0;
  for (const o of activeOrders) {
    const { paid, pending } = resolveActiveOrderPaidAndPending(o);
    paidAmount += paid;
    pendingCodAmount += pending;
    if (pending <= 0 && paid > 0) paidCount += 1;
    else if (pending > 0) pendingCodCount += 1;
  }
  const collectionTotal = paidAmount + pendingCodAmount;
  const [paidSharePct, pendingSharePct] = allocateRoundedPercentages([paidAmount, pendingCodAmount]);
  const collectionSplit: ReportCollectionSplit = {
    paidAmount,
    paidCount,
    pendingCodAmount,
    pendingCodCount,
    totalAmount: collectionTotal,
    paidSharePct,
    pendingSharePct,
  };

  // F2: Regional Split (separate Inside Dhaka vs Outside Dhaka)
  let inCount = 0;
  let inRev = 0;
  let inDel = 0;
  let outCount = 0;
  let outRev = 0;
  let outDel = 0;
  for (const o of activeOrders) {
    const total = Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0);
    const del = Math.max(0, Number(o.deliveryCharge ?? 0) || 0);
    if (isOrderInsideDhaka(o, settings)) {
      inCount += 1;
      inRev += total;
      inDel += del;
    } else {
      outCount += 1;
      outRev += total;
      outDel += del;
    }
  }
  const [inSharePct, outSharePct] = allocateRoundedPercentages([inRev, outRev]);
  const regionalSplit: ReportRegionalSplit = {
    insideDhaka: {
      ordersCount: inCount,
      revenue: inRev,
      deliveryFee: inDel,
      avgOrder: inCount > 0 ? Math.round(inRev / inCount) : 0,
      sharePct: inSharePct,
    },
    outsideDhaka: {
      ordersCount: outCount,
      revenue: outRev,
      deliveryFee: outDel,
      avgOrder: outCount > 0 ? Math.round(outRev / outCount) : 0,
      sharePct: outSharePct,
    },
    totalAmount: inRev + outRev,
    totalOrders: inCount + outCount,
  };

  // F1 & F7: Payment Gateways (active orders ONLY; zero gateways collapse cleanly)
  const gatewayDefs: Array<{
    key: 'cod' | 'bkash' | 'nagad' | 'rocket' | 'other';
    color: string;
  }> = [
    { key: 'cod', color: '#0F766E' },
    { key: 'bkash', color: '#E2136E' },
    { key: 'nagad', color: '#F2A007' },
    { key: 'rocket', color: '#7C3AED' },
    { key: 'other', color: '#475569' },
  ];
  const gwAgg = new Map<string, { count: number; revenue: number }>();
  for (const o of activeOrders) {
    const k = classifyPaymentGatewayKey(o.paymentMethod);
    const cur = gwAgg.get(k) || { count: 0, revenue: 0 };
    cur.count += 1;
    cur.revenue += Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0);
    gwAgg.set(k, cur);
  }
  const gwCounts = gatewayDefs.map((g) => gwAgg.get(g.key)?.count ?? 0);
  const gwShares = allocateRoundedPercentages(gwCounts);
  const paymentGateways: ReportPaymentGatewayRow[] = gatewayDefs.map((g, idx) => {
    const info = gwAgg.get(g.key) || { count: 0, revenue: 0 };
    return {
      key: g.key,
      labelBn: getPaymentGatewayLabelBn(g.key),
      count: info.count,
      revenue: info.revenue,
      sharePct: gwShares[idx] ?? 0,
      isActive: info.count > 0,
      color: g.color,
    };
  });

  // ============================================================================
  // SECTION 4: COURIER REPORT (Single Source: computeCourierKhataSummary)
  // ============================================================================
  const khataSummary = computeCourierKhataSummary(filteredOrders, settings, referenceNow.getTime());
  const courierRowsBase: ReportCourierRow[] = khataSummary.courierList
    .map((c) => {
      const cEnriched = khataSummary.allEnrichedOrders.filter((eo) => eo.courierId === c.courierId);
      const deliveredEnriched = cEnriched.filter((eo) => eo.isDelivered);
      const failedCount = cEnriched.filter(
        (eo) => getCanonicalOrderBucket(eo.order) === 'failed_delivery'
      ).length;

      // Average delivery time in days (order createdAt -> deliveredAt / updatedAt)
      const deliveryDurationsDays: number[] = [];
      for (const eo of deliveredEnriched) {
        if (eo.deliveredDateMs >= eo.createdDateMs && eo.createdDateMs > 0) {
          const days = (eo.deliveredDateMs - eo.createdDateMs) / (24 * 3600 * 1000);
          if (days <= 60) {
            deliveryDurationsDays.push(Math.max(0.5, days));
          }
        }
      }
      const avgDeliveryDays =
        deliveryDurationsDays.length > 0
          ? Math.round(
              (deliveryDurationsDays.reduce((s, d) => s + d, 0) / deliveryDurationsDays.length) * 10
            ) / 10
          : null;

      return {
        courierId: c.courierId,
        courierName: c.courierName,
        totalParcels: c.totalAssignedOrders,
        deliveredCount: c.deliveredCount,
        returnedCount: c.returnedCount,
        failedCount,
        inTransitCount: c.runningCount,
        successRatePct: c.successRatePercent,
        codCollected: c.totalSettledAllTime,
        codPending: c.netReceivableNow,
        avgDeliveryDays,
        isBest: false,
      };
    })
    .filter((r) => r.totalParcels > 0);

  // Mark "সেরা" courier (highest success rate with at least 1 completed parcel, tie-break deliveredCount)
  let bestCourierIdx = -1;
  let bestScore = -1;
  courierRowsBase.forEach((r, idx) => {
    if (r.successRatePct !== null) {
      const score = r.successRatePct * 1000 + r.deliveredCount;
      if (score > bestScore) {
        bestScore = score;
        bestCourierIdx = idx;
      }
    }
  });
  if (bestCourierIdx >= 0) {
    courierRowsBase[bestCourierIdx] = { ...courierRowsBase[bestCourierIdx], isBest: true };
  }

  const totalParcels = courierRowsBase.reduce((s, r) => s + r.totalParcels, 0);
  const totalDelivered = courierRowsBase.reduce((s, r) => s + r.deliveredCount, 0);
  const totalReturned = courierRowsBase.reduce((s, r) => s + r.returnedCount, 0);
  const totalCodCollected = courierRowsBase.reduce((s, r) => s + r.codCollected, 0);
  const totalCodPending = courierRowsBase.reduce((s, r) => s + r.codPending, 0);

  // ============================================================================
  // SECTION 5: CUSTOMER REPORT (Phone-deduplicated + New vs Repeat + Top Areas)
  // ============================================================================
  // Build customer key lookup across ALL historical non-cancelled orders to identify New vs Repeat accurately
  const resolveOrderCustKey = (o: Order): string => {
    const p = getOrderPrimaryPhone(o);
    if (p) return `phone:${p}`;
    const e = normalizeCustomerEmail(o.customerEmail);
    if (e) return `email:${e}`;
    const cid = String(o.customerId || '').trim();
    if (cid && cid !== 'cust-guest') return `id:${cid}`;
    return `ord:${o.id}`;
  };

  // Pre-index registered accounts by phone/email for canonical name lookup
  const accountByPhone = new Map<string, CustomerRecord>();
  for (const c of customers || []) {
    if (!c || c.id?.startsWith('staff-cust-')) continue;
    const cp = getOrderPrimaryPhone({ customerMobile: c.mobile || c.phone } as Order);
    if (cp && !accountByPhone.has(cp)) accountByPhone.set(cp, c);
  }

  const historyByCustKey = new Map<string, { earliestMs: number; count: number }>();
  for (const o of testScopedOrders) {
    const key = resolveOrderCustKey(o);
    const ms = new Date(o.createdAt || (o as any).date || 0).getTime() || 0;
    const prev = historyByCustKey.get(key) || { earliestMs: ms || Number.MAX_SAFE_INTEGER, count: 0 };
    if (ms > 0 && ms < prev.earliestMs) prev.earliestMs = ms;
    prev.count += 1;
    historyByCustKey.set(key, prev);
  }

  const periodCustMap = new Map<
    string,
    {
      name: string;
      phone: string;
      ordersCount: number;
      totalSpend: number;
      lastOrderMs: number;
      lastOrderDate: string;
      minOrderMsInPeriod: number;
    }
  >();
  const areaMap = new Map<string, { ordersCount: number; revenue: number }>();

  for (const o of filteredOrders) {
    const key = resolveOrderCustKey(o);
    const phone = getOrderPrimaryPhone(o) || 'ফোন নেই';
    const acc = phone !== 'ফোন নেই' ? accountByPhone.get(phone) : undefined;
    const displayName =
      String(o.customerName || o.deliveryName || acc?.name || '').trim() || phone;
    const ms = new Date(o.createdAt || (o as any).date || 0).getTime() || 0;
    const isRevOrder = !isNonRevenueOrder(o);
    const amt = isRevOrder ? Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0) : 0;

    const cur = periodCustMap.get(key) || {
      name: displayName,
      phone,
      ordersCount: 0,
      totalSpend: 0,
      lastOrderMs: ms,
      lastOrderDate: o.createdAt || '',
      minOrderMsInPeriod: ms || Number.MAX_SAFE_INTEGER,
    };
    cur.ordersCount += 1;
    cur.totalSpend += amt;
    if (ms >= cur.lastOrderMs) {
      cur.lastOrderMs = ms;
      cur.lastOrderDate = o.createdAt || cur.lastOrderDate;
      if (displayName && displayName !== 'ফোন নেই') cur.name = displayName;
    }
    if (ms > 0 && ms < cur.minOrderMsInPeriod) {
      cur.minOrderMsInPeriod = ms;
    }
    periodCustMap.set(key, cur);

    if (isRevOrder) {
      const areaName = resolveOrderAreaLabel(o);
      const aCur = areaMap.get(areaName) || { ordersCount: 0, revenue: 0 };
      aCur.ordersCount += 1;
      aCur.revenue += amt;
      areaMap.set(areaName, aCur);
    }
  }

  let newCustomersCount = 0;
  let repeatCustomersCount = 0;
  for (const [key, cust] of periodCustMap.entries()) {
    const hist = historyByCustKey.get(key);
    const hadOrderBeforePeriod =
      hist &&
      hist.earliestMs > 0 &&
      cust.minOrderMsInPeriod < Number.MAX_SAFE_INTEGER &&
      hist.earliestMs < cust.minOrderMsInPeriod;
    if (hadOrderBeforePeriod || cust.ordersCount >= 2) {
      repeatCustomersCount += 1;
    } else {
      newCustomersCount += 1;
    }
  }
  const uniqueCustomersInPeriod = periodCustMap.size;
  const repeatRatePct =
    uniqueCustomersInPeriod > 0
      ? Math.round((repeatCustomersCount / uniqueCustomersInPeriod) * 100)
      : 0;

  const topCustomers: ReportCustomerRow[] = Array.from(periodCustMap.entries())
    .map(([identityKey, c]) => ({
      identityKey,
      name: c.name,
      phone: c.phone,
      ordersCount: c.ordersCount,
      totalSpend: c.totalSpend,
      lastOrderDate: c.lastOrderDate,
    }))
    .sort((a, b) => b.totalSpend - a.totalSpend || b.ordersCount - a.ordersCount)
    .slice(0, 15);

  const areaSorted = Array.from(areaMap.entries())
    .map(([areaName, v]) => ({ areaName, ...v }))
    .sort((a, b) => b.ordersCount - a.ordersCount || b.revenue - a.revenue)
    .slice(0, 5);
  const areaShares = allocateRoundedPercentages(areaSorted.map((a) => a.revenue));
  const topAreas: ReportAreaRow[] = areaSorted.map((a, idx) => ({
    ...a,
    sharePct: areaShares[idx] ?? 0,
  }));

  // ============================================================================
  // SECTION 6: STOCK REPORT (Inventory single source + 30/60/90d Dead Stock)
  // ============================================================================
  const inventoryData = buildInventoryDataset(
    products,
    testScopedOrders,
    stockLogs,
    referenceNow.getTime()
  );
  const globalLowThreshold =
    Number(settings?.lowStockThreshold) > 0
      ? Math.round(Number(settings?.lowStockThreshold))
      : INVENTORY_LOW_STOCK_THRESHOLD;

  const lowStockItems: ReportLowStockItem[] = [];
  const deadStockItems: ReportDeadStockItem[] = [];
  const fastDepletingItems: ReportFastDepletingItem[] = [];

  for (const row of inventoryData.rows) {
    const effectiveThreshold = row.hasProductOverrideThreshold ? row.threshold : globalLowThreshold;
    if (!row.isUnverified && row.available <= effectiveThreshold) {
      lowStockItems.push({
        productId: row.product.id,
        name: row.product.banglaName || row.product.name,
        sku: row.product.sku || '—',
        category: resolveProductCategoryName(row.product, undefined, categories),
        physical: row.physical,
        reserved: row.reserved,
        available: row.available,
        threshold: effectiveThreshold,
        unitCost: row.unitCost,
      });
    }

    if (
      !row.isUnverified &&
      row.available > 0 &&
      row.daysSinceLastMovement !== null &&
      row.daysSinceLastMovement >= filters.deadStockDays
    ) {
      const trappedCapital = row.unitCost !== null ? row.available * row.unitCost : 0;
      deadStockItems.push({
        productId: row.product.id,
        name: row.product.banglaName || row.product.name,
        sku: row.product.sku || '—',
        category: resolveProductCategoryName(row.product, undefined, categories),
        available: row.available,
        daysIdle: row.daysSinceLastMovement,
        unitCost: row.unitCost,
        trappedCapital,
        lastMovementAt: row.lastMovementAt,
      });
    }

    if (!row.isUnverified && row.available > 0 && row.deliveredLast30Days > 0) {
      const dailyVelocity = Math.round((row.deliveredLast30Days / 30) * 100) / 100;
      const daysLeft = row.estimatedDaysOfStock ?? Math.round(row.available / Math.max(0.03, dailyVelocity));
      fastDepletingItems.push({
        productId: row.product.id,
        name: row.product.banglaName || row.product.name,
        sku: row.product.sku || '—',
        available: row.available,
        soldLast30Days: row.deliveredLast30Days,
        dailyVelocity,
        daysLeft,
      });
    }
  }

  lowStockItems.sort((a, b) => a.available - b.available);
  deadStockItems.sort((a, b) => b.daysIdle - a.daysIdle || b.trappedCapital - a.trappedCapital);
  fastDepletingItems.sort((a, b) => a.daysLeft - b.daysLeft || b.soldLast30Days - a.soldLast30Days);

  const totalDeadStockCapital = deadStockItems.reduce((s, d) => s + d.trappedCapital, 0);

  // ============================================================================
  // SECTION 7: RETURNS & DAMAGE REPORT (Cancelled vs Returned strictly separate!)
  // ============================================================================
  const testOrderIds = buildTestOrderIdSet(allUniqueOrders);
  const extractReturnedOrderReasonBn = (order: Order): string => {
    const itemReasons = Array.from(
      new Set(
        (Array.isArray(order.items) ? order.items : [])
          .map((it) => sanitizeReturnReasonText(it?.returnReason))
          .filter((v): v is string => Boolean(v))
      )
    );
    if (itemReasons.length > 0) return itemReasons.join(', ');
    const direct = sanitizeReturnReasonText(order.returnReason);
    if (direct) return direct;
    return UNRECORDED_RETURN_REASON;
  };

  const productMatchesCategoryFilter = (p: Product): boolean => {
    if (filters.category === 'all') return true;
    const cat = resolveProductCategoryName(p, undefined, categories);
    if (filters.category === UNCATEGORIZED_KEY || filters.category === UNCATEGORIZED_LABEL_BN) {
      return cat === UNCATEGORIZED_LABEL_BN;
    }
    return cat === filters.category;
  };

  const isAllTimeUnfilteredForDamagedBaseline =
    filters.dateRange.preset === 'all' &&
    filters.category === 'all' &&
    filters.courier === 'all' &&
    filters.paymentMethod === 'all' &&
    filters.orderStatus === 'all';

  const unifiedReturnStats = computeUnifiedReturnAndDamageStats({
    products,
    orders: allUniqueOrders,
    stockLogs,
    excludeTestOrders: filters.excludeTestOrders,
    isWithinDateFn: (iso) => isWithinDashboardDateRange(iso, filters.dateRange, referenceNow),
    productFilterFn: productMatchesCategoryFilter,
    orderFilterFn: orderMatchesNonDateFilters,
    useProductStoredDamagedBaseline: isAllTimeUnfilteredForDamagedBaseline,
  });

  const returnedProductMap = new Map<
    string,
    { productId: string; name: string; returnedUnits: number; orderIds: Set<string>; returnedAmount: number }
  >();
  let totalReturnDeliveryLoss = 0;

  const returnedOrdersList: ReportReturnedOrderRow[] = returnedOrdersRaw.map((o) => {
    const bucket = getCanonicalOrderBucket(o);
    const total = Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0);
    const delLoss = Math.max(
      0,
      Number((o as any).courierBill ?? o.deliveryCharge ?? 0) || 0
    );
    totalReturnDeliveryLoss += delLoss;

    const items = getOrderItemsList(o);
    for (const item of items) {
      const matched = matchProductStrict(products, item);
      const pKey = matched?.id || item.sku || item.productName;
      const cur = returnedProductMap.get(pKey) || {
        productId: matched?.id || item.productId || pKey,
        name: matched?.banglaName || matched?.name || item.productName,
        returnedUnits: 0,
        orderIds: new Set<string>(),
        returnedAmount: 0,
      };
      cur.returnedUnits += item.quantity;
      cur.orderIds.add(o.id);
      cur.returnedAmount += item.unitPrice * item.quantity;
      returnedProductMap.set(pKey, cur);
    }

    return {
      orderId: o.siteOrderNumber || o.id,
      customerName: o.customerName || 'গ্রাহক',
      itemsSummary: summarizeOrderItemsBn(o),
      reason: extractReturnedOrderReasonBn(o),
      amount: total,
      deliveryFeeLoss: delLoss,
      date: o.createdAt || '',
      statusBucket: bucket === 'failed_delivery' ? 'failed_delivery' : 'returned',
    };
  });

  const cancelledOrdersList: ReportCancelledOrderRow[] = cancelledOrdersRaw.map((o) => {
    const bucket = getCanonicalOrderBucket(o);
    return {
      orderId: o.siteOrderNumber || o.id,
      customerName: o.customerName || 'গ্রাহক',
      itemsSummary: summarizeOrderItemsBn(o),
      reason: extractOrderIssueReasonBn(
        o,
        bucket === 'spam' ? 'স্প্যাম / ভুয়া অর্ডার' : 'অর্ডার বাতিল'
      ),
      amount: Math.max(0, Number(o.totalAmount ?? (o as any).total ?? 0) || 0),
      date: o.createdAt || '',
      statusBucket: bucket === 'spam' ? 'spam' : 'cancelled',
    };
  });

  const mostReturnedProducts: ReportMostReturnedProductRow[] = Array.from(
    returnedProductMap.values()
  )
    .map((v) => ({
      productId: v.productId,
      name: v.name,
      returnedUnits: v.returnedUnits,
      returnedOrdersCount: v.orderIds.size,
      returnedAmount: v.returnedAmount,
    }))
    .sort((a, b) => b.returnedUnits - a.returnedUnits || b.returnedAmount - a.returnedAmount);

  // Damage & Lost Stock from StockLogs within active date range (excluding test orders)
  const damageLogs: ReportDamageLogRow[] = [];
  for (const log of stockLogs || []) {
    if (!log) continue;
    if (filters.excludeTestOrders && isStockLogExcludedAsTestOrder(log, testOrderIds)) continue;
    if (!isWithinDashboardDateRange(log.timestamp, filters.dateRange, referenceNow)) continue;
    const mType = inferLogMovementType(log);
    if (mType !== 'damage' && mType !== 'lost') continue;
    const matchedProd = products.find(
      (p) => p.id === log.productId || (log.sku && p.sku === log.sku)
    );
    if (filters.category !== 'all' && matchedProd && !productMatchesCategoryFilter(matchedProd)) {
      continue;
    }
    const qty = resolveEffectiveDamageLogQty(log);
    if (qty <= 0) continue;
    const unitCost =
      matchedProd?.costPrice && Number(matchedProd.costPrice) > 0
        ? Number(matchedProd.costPrice)
        : null;
    damageLogs.push({
      logId: log.id,
      productId: log.productId,
      productName: matchedProd?.banglaName || matchedProd?.name || log.productName || 'পণ্য',
      sku: matchedProd?.sku || log.sku || '—',
      typeLabelBn: mType === 'lost' ? 'হারানো (লস্ট)' : 'ড্যামেজ',
      qty,
      unitCost,
      lossValue: unitCost !== null ? qty * unitCost : 0,
      reason: log.reason || (mType === 'lost' ? 'পার্সেল হারানো' : 'ক্ষতিগ্রস্ত স্টক'),
      date: log.timestamp,
    });
  }
  damageLogs.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const totalDamageQty = unifiedReturnStats.totalDamagedUnits;
  const totalDamageValue = damageLogs.reduce((s, d) => s + d.lossValue, 0);

  const returnRatePct =
    filteredOrders.length > 0
      ? Math.round((returnedOrdersRaw.length / filteredOrders.length) * 1000) / 10
      : 0;
  const cancelledRatePct =
    filteredOrders.length > 0
      ? Math.round((cancelledOrdersRaw.length / filteredOrders.length) * 1000) / 10
      : 0;

  // ============================================================================
  // SECTION 8: EXPENSES SUMMARY (Matches Section 3 1:1)
  // ============================================================================
  const expCatMap = new Map<ExpenseCategory, { count: number; amount: number }>();
  for (const e of filteredExpenses) {
    const cat = (e.category || 'other') as ExpenseCategory;
    const cur = expCatMap.get(cat) || { count: 0, amount: 0 };
    cur.count += 1;
    cur.amount += Number(e.amount) || 0;
    expCatMap.set(cat, cur);
  }
  const expSorted = Array.from(expCatMap.entries())
    .map(([category, info]) => {
      const meta = EXPENSE_CATEGORY_META[category] || EXPENSE_CATEGORY_META.other;
      return {
        category,
        labelBn: meta.bn,
        color: meta.chartColor,
        count: info.count,
        amount: info.amount,
      };
    })
    .sort((a, b) => b.amount - a.amount);
  const expShares = allocateRoundedPercentages(expSorted.map((e) => e.amount));
  const expenseRows: ReportExpenseCategoryRow[] = expSorted.map((e, idx) => ({
    ...e,
    sharePct: expShares[idx] ?? 0,
  }));

  // ============================================================================
  // SECTION 9: STAFF SUMMARY (Real staff records ONLY; unmatched -> অনির্ধারিত)
  // ============================================================================
  const UNASSIGNED_STAFF_KEY = '__unassigned__';
  const staffMap = new Map<
    string,
    {
      staffId: string;
      name: string;
      roleLabelBn: string;
      handledOrdersCount: number;
      deliveredOrdersCount: number;
      totalSales: number;
    }
  >();
  const staffEmailToId = new Map<string, string>();
  const staffNameToId = new Map<string, string>();

  for (const st of staffList || []) {
    if (!st || st.isRemoved) continue;
    staffMap.set(st.id, {
      staffId: st.id,
      name: st.name,
      roleLabelBn: getStaffRoleLabelBn(st.role),
      handledOrdersCount: 0,
      deliveredOrdersCount: 0,
      totalSales: 0,
    });
    const normEmail = String(st.email || '').trim().toLowerCase();
    if (normEmail) staffEmailToId.set(normEmail, st.id);
    const normName = String(st.name || '').trim().toLowerCase();
    if (normName && !staffNameToId.has(normName)) {
      staffNameToId.set(normName, st.id);
    }
  }

  let totalAttributedOrders = 0;
  let totalAttributedSales = 0;

  for (const o of filteredOrders) {
    const anyOrder = o as any;
    const actorId = String(
      anyOrder.handledByStaffId ||
        anyOrder.confirmedByStaffId ||
        anyOrder.createdByStaffId ||
        ''
    ).trim();
    const actorName = String(
      anyOrder.handledByStaffName ||
        anyOrder.confirmedByStaffName ||
        anyOrder.createdByStaffName ||
        ''
    ).trim();
    const actorEmail = String(
      anyOrder.handledByStaffEmail ||
        anyOrder.confirmedByStaffEmail ||
        ''
    )
      .trim()
      .toLowerCase();

    // Match STRICTLY against real staff records in staffList (ID -> email -> exact name).
    // Never invent a phantom staff person from a stale or unrecognized name.
    let matchedKey: string | undefined;
    if (actorId && staffMap.has(actorId)) {
      matchedKey = actorId;
    } else if (actorEmail && staffEmailToId.has(actorEmail)) {
      matchedKey = staffEmailToId.get(actorEmail);
    } else if (actorName) {
      const lower = actorName.toLowerCase();
      if (staffEmailToId.has(lower)) {
        matchedKey = staffEmailToId.get(lower);
      } else if (staffNameToId.has(lower)) {
        matchedKey = staffNameToId.get(lower);
      }
    }

    const key = matchedKey || UNASSIGNED_STAFF_KEY;
    const entry = staffMap.get(key) || {
      staffId: UNASSIGNED_STAFF_KEY,
      name: 'অনির্ধারিত',
      roleLabelBn: 'নির্ধারিত নয়',
      handledOrdersCount: 0,
      deliveredOrdersCount: 0,
      totalSales: 0,
    };

    entry.handledOrdersCount += 1;
    const bucket = getCanonicalOrderBucket(o);
    if (bucket === 'delivered') entry.deliveredOrdersCount += 1;
    if (!isNonRevenueOrder(o)) {
      const amt = Math.max(0, Number(o.totalAmount ?? anyOrder.total ?? 0) || 0);
      entry.totalSales += amt;
      if (matchedKey) totalAttributedSales += amt;
    }
    if (matchedKey) totalAttributedOrders += 1;
    staffMap.set(key, entry);
  }

  const staffRowsRaw = Array.from(staffMap.values())
    .filter((s) => s.handledOrdersCount > 0)
    .sort((a, b) => {
      if (a.staffId === UNASSIGNED_STAFF_KEY && b.staffId !== UNASSIGNED_STAFF_KEY) return 1;
      if (b.staffId === UNASSIGNED_STAFF_KEY && a.staffId !== UNASSIGNED_STAFF_KEY) return -1;
      return b.totalSales - a.totalSales || b.handledOrdersCount - a.handledOrdersCount;
    });
  const staffShares = allocateRoundedPercentages(staffRowsRaw.map((s) => s.totalSales));
  const staffRows: ReportStaffRow[] = staffRowsRaw.map((s, idx) => ({
    ...s,
    sharePct: staffShares[idx] ?? 0,
  }));

  // Period metadata & coverage note
  const activePeriodLabelBn = getDashboardDateRangeLabel(filters.dateRange, true);
  const validDates = filteredOrders
    .map((o) => (o.createdAt ? new Date(o.createdAt) : null))
    .filter((d): d is Date => Boolean(d && !Number.isNaN(d.getTime())))
    .sort((a, b) => a.getTime() - b.getTime());

  let periodCoverageNoteBn: string | null = null;
  if (validDates.length > 0) {
    const distinctDays = Array.from(new Set(validDates.map((d) => toLocalDateKey(d))));
    if (distinctDays.length === 1) {
      periodCoverageNoteBn = `${activePeriodLabelBn}: শুধু ${formatReportBnDate(validDates[0], false)} — ১ দিনের অর্ডার`;
    } else {
      periodCoverageNoteBn = `${activePeriodLabelBn}: ${formatReportBnDate(validDates[0], true)} – ${formatReportBnDate(
        validDates[validDates.length - 1],
        false
      )} — ${toBanglaDigits(distinctDays.length)} দিনের অর্ডার`;
    }
  }

  let filtersAppliedCount = 0;
  if (filters.category !== 'all') filtersAppliedCount += 1;
  if (filters.courier !== 'all') filtersAppliedCount += 1;
  if (filters.paymentMethod !== 'all') filtersAppliedCount += 1;
  if (filters.orderStatus !== 'all') filtersAppliedCount += 1;

  const storeName = String(settings?.siteNameBn || settings?.siteName || 'KenaX BD').trim();
  const refPrefix = hasTestOrdersIncluded ? 'TEST-RPT' : 'KENAX-RPT';
  const refCode = `${refPrefix}-${toBanglaDigits(filteredOrders.length)}-${filters.dateRange.preset.toUpperCase()}`;

  return {
    filtersAppliedCount,
    activePeriodLabelBn,
    periodCoverageNoteBn,
    hasAnyOrdersInPeriod: filteredOrders.length > 0,
    hasTestOrdersIncluded,
    includedTestOrdersCount,
    detectedTestOrdersTotal,
    excludedTestOrderIds,
    availableCategories,
    availableCouriers,

    summaryStrip: {
      grossSales,
      netProductSales,
      netProfit: netProfitAmount,
      netProfitMarginPct,
      totalExpenses,
      ordersCount: activeOrders.length,
      totalPlacedOrdersCount: filteredOrders.length,
      averageOrderValue,
      deltas,
    },

    salesReport: {
      dailyTrend,
      productsTable,
      categoryBreakdown,
      orderSourceBreakdown,
      collectionSplit,
      regionalSplit,
      paymentGateways,
    },

    pnlReport: {
      rows: pnlRows,
      grossPlacedAmount,
      returnedAmount,
      cancelledAmount,
      discountAmount: discountsGiven,
      netSalesAmount: grossSales,
      cogsAmount: totalCogs,
      grossProfitAmount,
      otherProfitsAmount,
      deliveryExpensesAmount,
      otherExpensesAmount,
      netProfitAmount,
      netProfitMarginPct,
      missingCostItemsCount,
    },

    courierReport: {
      rows: courierRowsBase,
      khataSummary,
      totalParcels,
      totalDelivered,
      totalReturned,
      totalCodCollected,
      totalCodPending,
    },

    customerReport: {
      topCustomers,
      uniqueCustomersInPeriod,
      newCustomersCount,
      repeatCustomersCount,
      repeatRatePct,
      topAreas,
    },

    stockReport: {
      totalCostValue: inventoryData.totalCostValue,
      totalSkuCount: products.length,
      verifiedSkuCount: inventoryData.verifiedSkuCount,
      unverifiedSkuCount: inventoryData.unverifiedSkuCount,
      costedSkuCount: inventoryData.costedSkuCount,
      lowStockThreshold: globalLowThreshold,
      lowStockItems,
      deadStockItems,
      totalDeadStockCapital,
      fastDepletingItems,
    },

    returnsAndDamageReport: {
      returnedOrders: returnedOrdersList,
      cancelledOrders: cancelledOrdersList,
      mostReturnedProducts,
      allProductReturnRanking: unifiedReturnStats.rankingByReturns,
      allProductDamageRanking: unifiedReturnStats.rankingByDamage,
      reasonBreakdown: unifiedReturnStats.reasonBreakdown,
      topReturnedProduct: unifiedReturnStats.topReturnedProduct,
      totalReturnedUnits: unifiedReturnStats.totalReturnedUnits,
      returnRatePct,
      cancelledRatePct,
      totalReturnedAmount: returnedAmount,
      totalCancelledAmount: cancelledAmount,
      totalReturnDeliveryLoss,
      damageLogs,
      totalDamageQty,
      totalDamageValue,
    },

    expensesSummary: {
      rows: expenseRows,
      totalAmount: totalExpenses,
      entriesCount: filteredExpenses.length,
    },

    staffSummary: {
      rows: staffRows,
      totalAttributedOrders,
      totalAttributedSales,
    },

    statementMeta: {
      storeName,
      storeLogo: String(settings?.customLogo || '').trim(),
      storePhone: String(settings?.phone || '').trim(),
      storeAddress: String(settings?.address || settings?.experienceCenterAddress || '').trim(),
      refCode,
      periodLabelBn: activePeriodLabelBn,
      generatedAtIso: referenceNow.toISOString(),
      hasTestOrdersIncluded,
      includedTestOrdersCount,
    },
  };
}

export { formatDashboardTaka, formatDashboardNumber, toBanglaDigits };
