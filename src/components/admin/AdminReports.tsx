import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Award,
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Filter,
  Package,
  Pin,
  PinOff,
  Printer,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  Category,
  CustomerRecord,
  ExpenseRecord,
  Order,
  OtherProfitRecord,
  Product,
  SiteSettings,
  StaffUser,
  StockLog,
  UserRole,
} from '../../types';
import type { AdminTab } from './AdminSidebar';
import { DashboardDateRange, DashboardDateRangePreset } from '../../utils/dashboardOverviewHelpers';
import {
  buildReportAnalyticsDataset,
  DeadStockWindowDays,
  formatReportBnDate,
  formatReportBnDateTime,
  formatReportPercent,
  ReportAnalyticsDataset,
  ReportFilters,
  ReportProductRow,
  toBanglaDigits,
  UNASSIGNED_COURIER_KEY,
  UNASSIGNED_COURIER_LABEL_BN,
  UNCATEGORIZED_KEY,
  UNCATEGORIZED_LABEL_BN,
} from '../../utils/reportAnalyticsEngine';
import {
  formatReportCount,
  formatReportTaka,
  ReportCategoryShareCard,
  ReportDailyRevenueChart,
  ReportPaymentGatewayCard,
  ReportSplitCard,
  SplitBarItem,
} from './AdminReportCharts';
import { downloadReportStatementPng } from '../../utils/reportStatementPng';

interface AdminReportsProps {
  orders: Order[];
  products: Product[];
  categories?: Category[];
  expenses?: ExpenseRecord[];
  otherProfits?: OtherProfitRecord[];
  customers?: CustomerRecord[];
  stockLogs?: StockLog[];
  staffList?: StaffUser[];
  settings?: SiteSettings | null;
  currentRole: UserRole;
  onSelectTab?: (tab: AdminTab) => void;
  onOpenProductPerformance?: (product: Product) => void;
}

const PINNED_REPORT_STORAGE_KEY = 'kenax_pinned_report_view_v1';

const DATE_PRESETS: Array<{ id: DashboardDateRangePreset; labelBn: string }> = [
  { id: 'today', labelBn: 'আজ' },
  { id: 'yesterday', labelBn: 'গতকাল' },
  { id: '7d', labelBn: '৭ দিন' },
  { id: '30d', labelBn: '৩০ দিন' },
  { id: 'month', labelBn: 'চলতি মাস' },
  { id: 'all', labelBn: 'সব দিন' },
  { id: 'custom', labelBn: 'কাস্টম' },
];

const ORDER_STATUS_OPTIONS: Array<{ value: string; labelBn: string }> = [
  { value: 'all', labelBn: 'সব স্ট্যাটাস' },
  { value: 'delivered', labelBn: 'ডেলিভার্ড' },
  { value: 'confirmed', labelBn: 'কনফার্মড' },
  { value: 'pending', labelBn: 'পেন্ডিং' },
  { value: 'processing', labelBn: 'প্রসেসিং' },
  { value: 'ready_to_ship', labelBn: 'রেডি টু শিপ' },
  { value: 'in_transit', labelBn: 'কুরিয়ারে / পথে' },
  { value: 'hold', labelBn: 'হোল্ড' },
  { value: 'returned', labelBn: 'ফেরত' },
  { value: 'failed_delivery', labelBn: 'ব্যর্থ ডেলিভারি' },
  { value: 'cancelled', labelBn: 'বাতিল' },
  { value: 'spam', labelBn: 'স্প্যাম' },
];

const SECTION_NAV_LINKS: Array<{ id: string; labelBn: string }> = [
  { id: 'rpt-summary', labelBn: 'সারসংক্ষেপ' },
  { id: 'rpt-sales', labelBn: 'বিক্রয়' },
  { id: 'rpt-pnl', labelBn: 'লাভ-ক্ষতি' },
  { id: 'rpt-courier', labelBn: 'কুরিয়ার' },
  { id: 'rpt-customers', labelBn: 'কাস্টমার' },
  { id: 'rpt-stock', labelBn: 'স্টক' },
  { id: 'rpt-returns', labelBn: 'রিটার্ন ও ড্যামেজ' },
  { id: 'rpt-expenses', labelBn: 'খরচ' },
  { id: 'rpt-staff', labelBn: 'স্টাফ' },
];

type ProductSortKey = 'name' | 'unitsSold' | 'revenue' | 'cost' | 'profit' | 'marginPct';

interface PinnedReportConfig {
  dateRange: DashboardDateRange;
  compareEnabled: boolean;
  category: string;
  courier: string;
  paymentMethod: string;
  orderStatus: string;
  excludeTestOrders: boolean;
  deadStockDays: DeadStockWindowDays;
}

function loadPinnedReportConfig(): PinnedReportConfig | null {
  try {
    const raw = localStorage.getItem(PINNED_REPORT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PinnedReportConfig>;
    if (!parsed?.dateRange?.preset) return null;
    return {
      dateRange: parsed.dateRange,
      compareEnabled: Boolean(parsed.compareEnabled),
      category: parsed.category || 'all',
      courier: parsed.courier || 'all',
      paymentMethod: parsed.paymentMethod || 'all',
      orderStatus: parsed.orderStatus || 'all',
      excludeTestOrders: parsed.excludeTestOrders !== false,
      deadStockDays: parsed.deadStockDays === 60 || parsed.deadStockDays === 90 ? parsed.deadStockDays : 30,
    };
  } catch {
    return null;
  }
}

export const AdminReports: React.FC<AdminReportsProps> = ({
  orders,
  products,
  categories = [],
  expenses = [],
  otherProfits = [],
  customers = [],
  stockLogs = [],
  staffList = [],
  settings = null,
  currentRole: _currentRole,
  onSelectTab,
  onOpenProductPerformance,
}) => {
  const [initialPinned] = useState<PinnedReportConfig | null>(() => loadPinnedReportConfig());

  const [dateRange, setDateRange] = useState<DashboardDateRange>(
    () => initialPinned?.dateRange || { preset: '30d' }
  );
  const [compareEnabled, setCompareEnabled] = useState<boolean>(
    () => initialPinned?.compareEnabled ?? false
  );
  const [categoryFilter, setCategoryFilter] = useState<string>(
    () => initialPinned?.category || 'all'
  );
  const [courierFilter, setCourierFilter] = useState<string>(
    () => initialPinned?.courier || 'all'
  );
  const [paymentFilter, setPaymentFilter] = useState<string>(
    () => initialPinned?.paymentMethod || 'all'
  );
  const [statusFilter, setStatusFilter] = useState<string>(
    () => initialPinned?.orderStatus || 'all'
  );
  const [excludeTestOrders, setExcludeTestOrders] = useState<boolean>(
    () => initialPinned?.excludeTestOrders ?? true
  );
  const [deadStockDays, setDeadStockDays] = useState<DeadStockWindowDays>(
    () => initialPinned?.deadStockDays || 30
  );

  const [isPinned, setIsPinned] = useState<boolean>(() => Boolean(initialPinned));
  const [pinToast, setPinToast] = useState<string | null>(null);
  const [isDownloadingPng, setIsDownloadingPng] = useState<boolean>(false);

  // Interactive states inside sections
  const [productSortKey, setProductSortKey] = useState<ProductSortKey>('revenue');
  const [productSortDir, setProductSortDir] = useState<'asc' | 'desc'>('desc');
  const [expandedPnlRowId, setExpandedPnlRowId] = useState<string | null>(null);
  const [returnRankingTab, setReturnRankingTab] = useState<'returns' | 'damage'>('returns');
  const [activeNavId, setActiveNavId] = useState<string>('rpt-summary');

  const filters: ReportFilters = useMemo(
    () => ({
      dateRange,
      compareEnabled,
      category: categoryFilter,
      courier: courierFilter,
      paymentMethod: paymentFilter,
      orderStatus: statusFilter,
      excludeTestOrders,
      deadStockDays,
    }),
    [
      dateRange,
      compareEnabled,
      categoryFilter,
      courierFilter,
      paymentFilter,
      statusFilter,
      excludeTestOrders,
      deadStockDays,
    ]
  );

  const dataset: ReportAnalyticsDataset = useMemo(
    () =>
      buildReportAnalyticsDataset({
        orders,
        products,
        categories,
        expenses,
        otherProfits,
        customers,
        stockLogs,
        staffList,
        settings,
        filters,
      }),
    [orders, products, categories, expenses, otherProfits, customers, stockLogs, staffList, settings, filters]
  );

  const isCustomDirty =
    dateRange.preset !== '30d' ||
    compareEnabled ||
    categoryFilter !== 'all' ||
    courierFilter !== 'all' ||
    paymentFilter !== 'all' ||
    statusFilter !== 'all' ||
    !excludeTestOrders;

  const handleResetFilters = () => {
    setDateRange({ preset: '30d' });
    setCompareEnabled(false);
    setCategoryFilter('all');
    setCourierFilter('all');
    setPaymentFilter('all');
    setStatusFilter('all');
    setExcludeTestOrders(true);
    setDeadStockDays(30);
  };

  const handleTogglePinReport = () => {
    if (isPinned) {
      try {
        localStorage.removeItem(PINNED_REPORT_STORAGE_KEY);
      } catch {}
      setIsPinned(false);
      setPinToast('পিন সরানো হয়েছে');
      window.setTimeout(() => setPinToast(null), 2200);
      return;
    }
    const payload: PinnedReportConfig = {
      dateRange,
      compareEnabled,
      category: categoryFilter,
      courier: courierFilter,
      paymentMethod: paymentFilter,
      orderStatus: statusFilter,
      excludeTestOrders,
      deadStockDays,
    };
    try {
      localStorage.setItem(PINNED_REPORT_STORAGE_KEY, JSON.stringify(payload));
      setIsPinned(true);
      setPinToast('বর্তমান রিপোর্ট ভিউ পিন করা হয়েছে');
      window.setTimeout(() => setPinToast(null), 2400);
    } catch {}
  };

  const handleDownloadStatementPng = async () => {
    if (isDownloadingPng) return;
    setIsDownloadingPng(true);
    try {
      await downloadReportStatementPng(dataset, dateRange.preset);
    } finally {
      setIsDownloadingPng(false);
    }
  };

  const handlePrintReport = () => {
    window.print();
  };

  const scrollToSection = (sectionId: string) => {
    setActiveNavId(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleSortProductColumn = (key: ProductSortKey) => {
    if (productSortKey === key) {
      setProductSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setProductSortKey(key);
      setProductSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const sortedProducts = useMemo(() => {
    const list = [...dataset.salesReport.productsTable];
    list.sort((a: ReportProductRow, b: ReportProductRow) => {
      if (productSortKey === 'name') {
        return productSortDir === 'asc'
          ? a.name.localeCompare(b.name)
          : b.name.localeCompare(a.name);
      }
      const va =
        productSortKey === 'marginPct'
          ? a.marginPct ?? -999999
          : Number(a[productSortKey]) || 0;
      const vb =
        productSortKey === 'marginPct'
          ? b.marginPct ?? -999999
          : Number(b[productSortKey]) || 0;
      return productSortDir === 'asc' ? va - vb : vb - va;
    });
    return list;
  }, [dataset.salesReport.productsTable, productSortKey, productSortDir]);

  // Build F2 Split Card payloads
  const collectionSplitItems: SplitBarItem[] = useMemo(() => {
    const cs = dataset.salesReport.collectionSplit;
    return [
      {
        id: 'paid',
        label: 'আদায় হয়েছে (পরিশোধিত)',
        value: cs.paidAmount,
        count: cs.paidCount,
        sharePct: cs.paidSharePct,
        color: '#0F766E',
        emptyLineText: 'পরিশোধিত অর্ডার: এই সময়ে কোনো লেনদেন নেই',
      },
      {
        id: 'pending_cod',
        label: 'ক্যাশ অন ডেলিভারি বাকি',
        value: cs.pendingCodAmount,
        count: cs.pendingCodCount,
        sharePct: cs.pendingSharePct,
        color: '#F2A007',
        emptyLineText: 'বাকি সিওডি: এই সময়ে কোনো বাকি নেই',
      },
    ];
  }, [dataset.salesReport.collectionSplit]);

  const regionalSplitItems: SplitBarItem[] = useMemo(() => {
    const rs = dataset.salesReport.regionalSplit;
    return [
      {
        id: 'inside_dhaka',
        label: 'ঢাকার ভিতরে',
        value: rs.insideDhaka.revenue,
        count: rs.insideDhaka.ordersCount,
        sharePct: rs.insideDhaka.sharePct,
        color: '#0F766E',
        emptyLineText: 'ঢাকার ভিতরে: এই সময়ে কোনো অর্ডার নেই',
      },
      {
        id: 'outside_dhaka',
        label: 'ঢাকার বাইরে',
        value: rs.outsideDhaka.revenue,
        count: rs.outsideDhaka.ordersCount,
        sharePct: rs.outsideDhaka.sharePct,
        color: '#14B8A6',
        emptyLineText: 'ঢাকার বাইরে: এই সময়ে কোনো অর্ডার নেই',
      },
    ];
  }, [dataset.salesReport.regionalSplit]);

  const {
    summaryStrip,
    salesReport,
    pnlReport,
    courierReport,
    customerReport,
    stockReport,
    returnsAndDamageReport,
    expensesSummary,
    staffSummary,
    statementMeta,
  } = dataset;

  const renderSortIcon = (key: ProductSortKey) => {
    if (productSortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400 inline-block mr-1" />;
    }
    return productSortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-[#0F766E] inline-block mr-1" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[#0F766E] inline-block mr-1" />
    );
  };

  return (
    <div className="space-y-5 pb-10 min-w-0 max-w-full">
      {/* =====================================================================
       * UNIFIED TOP TOOLBAR (Title + Pin/PNG/Print + Date Presets + Compare + Filters)
       * ===================================================================== */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-4">
        {/* Title Row + Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#0F766E]/10 dark:bg-teal-900/40 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5 text-[#0F766E] dark:text-teal-400" />
            </div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              রিপোর্ট ও বিশ্লেষণ
            </h1>
            {isPinned && (
              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-[#B46900] dark:text-[#F2A007]">
                পিন করা
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {pinToast && (
              <span className="text-xs font-bold text-[#0F766E] dark:text-teal-400 bg-[#E6F4F1] dark:bg-teal-900/40 px-2.5 py-1 rounded-lg">
                {pinToast}
              </span>
            )}
            <button
              type="button"
              onClick={handleTogglePinReport}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
                isPinned
                  ? 'bg-[#FFF9EC] dark:bg-slate-800 border-[#F2A007] text-[#B46900] dark:text-[#F2A007]'
                  : 'bg-white dark:bg-slate-900 border-[#EAE0C8] dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
              <span>{isPinned ? 'পিন সরান' : 'পিন রিপোর্ট'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrintReport}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadStatementPng}
              disabled={isDownloadingPng}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-[#0F766E] hover:bg-[#115E59] text-white transition-colors disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isDownloadingPng ? 'তৈরি হচ্ছে...' : 'রিপোর্ট ডাউনলোড'}</span>
            </button>
          </div>
        </div>

        {/* Date Presets + Compare Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[#EAE0C8]/70 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <Calendar className="w-4 h-4 text-[#0F766E] dark:text-teal-400 mr-1 shrink-0" />
            {DATE_PRESETS.map((p) => {
              const active = dateRange.preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    setDateRange((prev) =>
                      p.id === 'custom'
                        ? {
                            preset: 'custom',
                            startDate: prev.startDate || new Date().toISOString().split('T')[0],
                            endDate: prev.endDate || new Date().toISOString().split('T')[0],
                          }
                        : { preset: p.id }
                    )
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]/40'
                  }`}
                >
                  {p.labelBn}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 cursor-pointer text-xs font-bold text-slate-800 dark:text-slate-100 select-none">
              <input
                type="checkbox"
                checked={compareEnabled}
                onChange={(e) => setCompareEnabled(e.target.checked)}
                className="accent-[#0F766E] w-3.5 h-3.5 rounded"
              />
              <span>আগের সময়ের সাথে তুলনা</span>
            </label>
            {compareEnabled && dateRange.preset === 'all' && (
              <span className="text-[11px] font-semibold text-[#B46900] dark:text-[#F2A007]">
                সব দিনের জন্য তুলনা প্রযোজ্য নয়
              </span>
            )}
          </div>
        </div>

        {/* Custom Date Range Pickers */}
        {dateRange.preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700">
            <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              <span>শুরুর তারিখ:</span>
              <input
                type="date"
                value={dateRange.startDate || ''}
                onChange={(e) =>
                  setDateRange((prev) => ({ ...prev, preset: 'custom', startDate: e.target.value }))
                }
                className="px-2.5 py-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white"
              />
            </label>
            <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              <span>শেষের তারিখ:</span>
              <input
                type="date"
                value={dateRange.endDate || ''}
                onChange={(e) =>
                  setDateRange((prev) => ({ ...prev, preset: 'custom', endDate: e.target.value }))
                }
                className="px-2.5 py-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white"
              />
            </label>
          </div>
        )}

        {/* Multi-Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 print:hidden">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Filter className="w-3 h-3" />
              <span>ক্যাটাগরি</span>
            </span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="ক্যাটাগরি ফিল্টার"
              className="h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              <option value="all">সব ক্যাটাগরি</option>
              {dataset.availableCategories.map((cat) => (
                <option
                  key={cat}
                  value={cat === UNCATEGORIZED_LABEL_BN ? UNCATEGORIZED_KEY : cat}
                >
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              কুরিয়ার
            </span>
            <select
              value={courierFilter}
              onChange={(e) => setCourierFilter(e.target.value)}
              aria-label="কুরিয়ার ফিল্টার"
              className="h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              <option value="all">সব কুরিয়ার</option>
              <option value={UNASSIGNED_COURIER_KEY}>{UNASSIGNED_COURIER_LABEL_BN}</option>
              {dataset.availableCouriers.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              পেমেন্ট মাধ্যম
            </span>
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              aria-label="পেমেন্ট মাধ্যম ফিল্টার"
              className="h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              <option value="all">সব মাধ্যম</option>
              <option value="cod">ক্যাশ অন ডেলিভারি</option>
              <option value="bkash">বিকাশ</option>
              <option value="nagad">নগদ</option>
              <option value="rocket">রকেট</option>
              <option value="other">অন্যান্য</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              অর্ডার স্ট্যাটাস
            </span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="অর্ডার স্ট্যাটাস ফিল্টার"
              className="h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              {ORDER_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.labelBn}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col justify-end gap-1.5">
            <div className="flex items-center gap-2">
              <label className="flex-1 h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800/60 flex items-center justify-between gap-2 cursor-pointer text-xs font-bold text-slate-800 dark:text-slate-100 select-none">
                <span>টেস্ট বাদে</span>
                <input
                  type="checkbox"
                  checked={excludeTestOrders}
                  onChange={(e) => setExcludeTestOrders(e.target.checked)}
                  className="accent-[#0F766E] w-3.5 h-3.5"
                />
              </label>

              {isCustomDirty && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  title="ফিল্টার রিসেট"
                  className="h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>রিসেট</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Coverage Note + Test Warning Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EAE0C8]/70 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300 font-semibold">
            <span>
              {dataset.periodCoverageNoteBn || `${dataset.activePeriodLabelBn}: এই সময়ে কোনো অর্ডার পাওয়া যায়নি`}
            </span>
            {dataset.filtersAppliedCount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-[#E6F4F1] dark:bg-teal-900/40 text-[#0F766E] dark:text-teal-300 font-bold tabular-nums">
                {toBanglaDigits(dataset.filtersAppliedCount)}টি ফিল্টার সক্রিয়
              </span>
            )}
          </div>

          {dataset.hasTestOrdersIncluded ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-bold tabular-nums">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                টেস্ট অর্ডার অন্তর্ভুক্ত ({formatReportCount(dataset.includedTestOrdersCount)}টি) — স্টেটমেন্ট পরীক্ষাধীন হিসেবে চিহ্নিত হবে
              </span>
            </span>
          ) : dataset.excludedTestOrderIds.length > 0 || dataset.detectedTestOrdersTotal > 0 ? (
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
              {dataset.excludedTestOrderIds.length > 0
                ? `টেস্ট অর্ডার বাদ: ${dataset.excludedTestOrderIds.join(', ')}`
                : `${formatReportCount(dataset.detectedTestOrdersTotal)}টি টেস্ট অর্ডার হিসাবের বাইরে রাখা হয়েছে`}
            </span>
          ) : null}
        </div>
      </div>

      {/* =====================================================================
       * SECTION NAVIGATION PILLS (Scroll jump inside Reporting Hub)
       * ===================================================================== */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 print:hidden">
        {SECTION_NAV_LINKS.map((sec) => {
          const isActive = activeNavId === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => scrollToSection(sec.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors border ${
                isActive
                  ? 'bg-[#0F766E] border-[#0F766E] text-white'
                  : 'bg-white dark:bg-slate-900 border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#0F766E]/50'
              }`}
            >
              {sec.labelBn}
            </button>
          );
        })}
      </div>

      {/* =====================================================================
       * SECTION 1: সারসংক্ষেপ (Slim 6-Metric Strip — NOT giant Dashboard hero cards)
       * ===================================================================== */}
      <section id="rpt-summary" className="scroll-mt-4">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              ১. সারসংক্ষেপ ({dataset.activePeriodLabelBn})
            </h2>
            {summaryStrip.deltas && (
              <span className="text-[11px] font-bold text-[#0F766E] dark:text-teal-400">
                {summaryStrip.deltas.labelBn}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 tabular-nums">
            {[
              {
                label: 'মোট বিক্রয়',
                value: formatReportTaka(summaryStrip.grossSales),
                delta: summaryStrip.deltas?.grossSales,
                accent: 'text-[#0F766E] dark:text-teal-400',
              },
              {
                label: 'নিট বিক্রয় (পণ্য)',
                value: formatReportTaka(summaryStrip.netProductSales),
                delta: summaryStrip.deltas?.netProductSales,
                accent: 'text-slate-900 dark:text-white',
              },
              {
                label: 'নিট লাভ',
                value: formatReportTaka(summaryStrip.netProfit),
                delta: summaryStrip.deltas?.netProfit,
                accent:
                  summaryStrip.netProfit >= 0
                    ? 'text-[#0F766E] dark:text-teal-400'
                    : 'text-rose-600 dark:text-rose-400',
              },
              {
                label: 'মোট খরচ',
                value: formatReportTaka(summaryStrip.totalExpenses),
                delta: summaryStrip.deltas?.totalExpenses,
                accent: 'text-[#B46900] dark:text-[#F2A007]',
              },
              {
                label: 'সক্রিয় অর্ডার',
                value: `${formatReportCount(summaryStrip.ordersCount)}টি`,
                delta: summaryStrip.deltas?.ordersCount,
                accent: 'text-slate-900 dark:text-white',
              },
              {
                label: 'গড় অর্ডার মূল্য',
                value: formatReportTaka(summaryStrip.averageOrderValue),
                delta: summaryStrip.deltas?.averageOrderValue,
                accent: 'text-slate-900 dark:text-white',
                definition: 'সক্রিয় বিক্রয় ÷ সক্রিয় অর্ডার (বাতিল/ফেরত বাদে)',
              },
            ].map((cell) => (
              <div
                key={cell.label}
                className="p-3 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700/80 min-w-0"
              >
                <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-snug">
                  {cell.label}
                </p>
                <p className={`text-base sm:text-lg font-extrabold mt-1 ${cell.accent}`}>
                  {cell.value}
                </p>
                {'definition' in cell && cell.definition && (
                  <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    {cell.definition}
                  </p>
                )}
                {cell.delta && (
                  <p
                    className={`text-[11px] font-bold mt-0.5 ${
                      cell.delta.direction === 'up'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : cell.delta.direction === 'down'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {cell.delta.direction === 'up' ? '▲ ' : cell.delta.direction === 'down' ? '▼ ' : ''}
                    {cell.delta.textBn}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
       * SECTION 2: বিক্রয় রিপোর্ট
       * ===================================================================== */}
      <section id="rpt-sales" className="scroll-mt-4 space-y-4">
        <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
          ২. বিক্রয় রিপোর্ট
        </h2>

        {/* Dual-axis Daily Trend + Category Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7">
            <ReportDailyRevenueChart data={salesReport.dailyTrend} />
          </div>
          <div className="lg:col-span-5">
            <ReportCategoryShareCard categories={salesReport.categoryBreakdown} />
          </div>
        </div>

        {/* F2: TWO SEPARATE Split Cards + F7 Payment Gateway + Order Source */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <ReportSplitCard
            title="আদায় বনাম বাকি"
            icon="payment"
            items={collectionSplitItems}
            totalAmount={salesReport.collectionSplit.totalAmount}
          />
          <ReportSplitCard
            title="ঢাকার ভিতরে বনাম বাইরে"
            icon="region"
            items={regionalSplitItems}
            totalAmount={salesReport.regionalSplit.totalAmount}
          />
          <ReportPaymentGatewayCard
            gateways={salesReport.paymentGateways}
            totalOrders={summaryStrip.ordersCount}
          />

          {/* Order Source Breakdown Card */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 h-full">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2 min-w-0">
                <ShoppingBag className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                  অর্ডারের উৎস অনুযায়ী
                </h3>
              </div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                {formatReportCount(summaryStrip.ordersCount)}টি অর্ডার
              </span>
            </div>

            {salesReport.orderSourceBreakdown.length === 0 ? (
              <div className="py-8 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/40 border border-dashed border-[#E6DAC0] dark:border-slate-700 my-auto">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  এই সময়ে কোনো ডেটা নেই
                </p>
              </div>
            ) : (
              <div className="space-y-2 flex-1 flex flex-col justify-center tabular-nums">
                {salesReport.orderSourceBreakdown.map((src) => (
                  <div
                    key={src.key}
                    className="p-2.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-bold">
                      <span className="text-slate-800 dark:text-slate-100 truncate">{src.labelBn}</span>
                      <span className="text-slate-900 dark:text-white shrink-0">
                        {formatReportCount(src.ordersCount)}টি ({toBanglaDigits(src.sharePct)}%)
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <div className="flex-1 h-1.5 rounded-full bg-[#EAE0C8] dark:bg-slate-700 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0F766E]"
                          style={{ width: `${Math.max(4, src.sharePct)}%` }}
                        />
                      </div>
                      <span className="shrink-0 text-[#0F766E] dark:text-teal-400 font-bold">
                        {formatReportTaka(src.revenue)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Sortable Product Breakdown Table (Top 5 + Lowest in same table) */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              পণ্য অনুযায়ী বিক্রয় ও লাভ (শীর্ষ থেকে সর্বনিম্ন)
            </h3>
            <div className="flex items-center gap-2">
              {/* Mobile sort dropdown */}
              <select
                value={productSortKey}
                onChange={(e) => handleSortProductColumn(e.target.value as ProductSortKey)}
                aria-label="পণ্য সাজানোর ক্রম"
                className="sm:hidden h-8 px-2 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100"
              >
                <option value="revenue">আয় অনুযায়ী</option>
                <option value="unitsSold">বিক্রির সংখ্যা</option>
                <option value="profit">লাভ অনুযায়ী</option>
                <option value="marginPct">মার্জিন %</option>
                <option value="name">নাম অনুযায়ী</option>
              </select>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                মোট {formatReportCount(sortedProducts.length)}টি পণ্য
              </span>
            </div>
          </div>

          {sortedProducts.length === 0 ? (
            <div className="py-8 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/40 border border-dashed border-[#E6DAC0] dark:border-slate-700">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                এই সময়ে কোনো পণ্য বিক্রির ডেটা নেই
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="sm:hidden space-y-2.5 tabular-nums">
                {sortedProducts.map((row) => (
                  <div
                    key={row.productId}
                    className={`p-3 rounded-lg border ${
                      row.tier === 'lowest'
                        ? 'bg-slate-50/70 dark:bg-slate-800/30 border-slate-200 dark:border-slate-800'
                        : 'bg-[#FFF9EC]/70 dark:bg-slate-800/50 border-[#EAE0C8] dark:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                          {toBanglaDigits(row.rank)}. {row.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {row.category} · SKU: {row.sku}
                        </p>
                      </div>
                      {row.tier === 'top5' && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-[#E6F4F1] text-[#0F766E] shrink-0">
                          শীর্ষ ৫
                        </span>
                      )}
                      {row.tier === 'lowest' && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-600 shrink-0">
                          সর্বনিম্ন
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2 mt-2.5 pt-2 border-t border-[#EAE0C8]/70 dark:border-slate-700 text-[11px]">
                      <div>
                        <span className="text-slate-500 block">বিক্রি</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {formatReportCount(row.unitsSold)} পিস
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">আয়</span>
                        <span className="font-bold text-[#0F766E] dark:text-teal-400">
                          {formatReportTaka(row.revenue)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">লাভ / মার্জিন</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {row.hasCostData
                            ? `${formatReportTaka(row.profit)} (${formatReportPercent(row.marginPct || 0)})`
                            : 'ক্রয়মূল্য নেই'}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Sortable Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#EAE0C8] dark:border-slate-800 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 bg-[#FFF9EC]/70 dark:bg-slate-800/50">
                      <th className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => handleSortProductColumn('name')}
                          className="inline-flex items-center hover:text-[#0F766E]"
                        >
                          {renderSortIcon('name')}
                          <span>পণ্যের নাম</span>
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortProductColumn('unitsSold')}
                          className="inline-flex items-center justify-end hover:text-[#0F766E]"
                        >
                          {renderSortIcon('unitsSold')}
                          <span>বিক্রির সংখ্যা</span>
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortProductColumn('revenue')}
                          className="inline-flex items-center justify-end hover:text-[#0F766E]"
                        >
                          {renderSortIcon('revenue')}
                          <span>আয়</span>
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortProductColumn('cost')}
                          className="inline-flex items-center justify-end hover:text-[#0F766E]"
                        >
                          {renderSortIcon('cost')}
                          <span>ক্রয়মূল্য</span>
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortProductColumn('profit')}
                          className="inline-flex items-center justify-end hover:text-[#0F766E]"
                        >
                          {renderSortIcon('profit')}
                          <span>লাভ</span>
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSortProductColumn('marginPct')}
                          className="inline-flex items-center justify-end hover:text-[#0F766E]"
                        >
                          {renderSortIcon('marginPct')}
                          <span>মার্জিন %</span>
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/60 dark:divide-slate-800">
                    {sortedProducts.map((row) => (
                      <tr
                        key={row.productId}
                        className={
                          row.tier === 'lowest'
                            ? 'bg-slate-50/70 dark:bg-slate-800/20 text-slate-600 dark:text-slate-300'
                            : 'hover:bg-[#FFF9EC]/60 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {toBanglaDigits(row.rank)}. {row.name}
                            </span>
                            {row.tier === 'top5' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-[#E6F4F1] text-[#0F766E] shrink-0">
                                শীর্ষ ৫
                              </span>
                            )}
                            {row.tier === 'lowest' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                                সর্বনিম্ন
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {row.category} · {row.sku}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-800 dark:text-slate-200">
                          {formatReportCount(row.unitsSold)} পিস
                        </td>
                        <td className="py-2.5 px-3 text-right font-extrabold text-[#0F766E] dark:text-teal-400">
                          {formatReportTaka(row.revenue)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-700 dark:text-slate-300">
                          {row.hasCostData ? formatReportTaka(row.cost) : 'ক্রয়মূল্য নেই'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-white">
                          {row.hasCostData ? formatReportTaka(row.profit) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-extrabold">
                          {row.marginPct !== null ? (
                            <span
                              className={
                                row.marginPct >= 25
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : row.marginPct >= 10
                                  ? 'text-[#B46900] dark:text-[#F2A007]'
                                  : 'text-rose-600 dark:text-rose-400'
                              }
                            >
                              {formatReportPercent(row.marginPct)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </section>

      {/* =====================================================================
       * SECTION 3: লাভ-ক্ষতি রিপোর্ট (Interactive P&L + Statement Preview)
       * ===================================================================== */}
      <section id="rpt-pnl" className="scroll-mt-4 space-y-4">
        <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
          ৩. লাভ-ক্ষতি বিবরণী ও অফিসিয়াল স্টেটমেন্ট
        </h2>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Interactive P&L Step Breakdown */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                ধাপে ধাপে লাভ-ক্ষতি হিসাব
              </h3>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                সারিতে ক্লিক করে বিস্তারিত তালিকা দেখুন
              </span>
            </div>

            {pnlReport.missingCostItemsCount > 0 && (
              <div className="mb-3 px-3 py-2 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 text-[11px] font-semibold text-[#B46900] dark:text-[#F2A007]">
                সতর্কতা: {formatReportCount(pnlReport.missingCostItemsCount)}টি অর্ডার আইটেমে ক্রয়মূল্য সেট করা নেই — প্রকৃত ক্রয়মূল্য হিসেবে শুধু সংরক্ষিত মূল্য গণনা হয়েছে।
              </div>
            )}

            <div className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800 text-xs tabular-nums">
              {pnlReport.rows.map((row) => {
                const isSubtotal = row.operator === 'subtotal';
                const isTotal = row.operator === 'total';
                const canExpand = row.contributors.length > 0;
                const isExpanded = expandedPnlRowId === row.id;
                const opBadge =
                  row.operator === 'minus'
                    ? '(−)'
                    : row.operator === 'plus'
                    ? '(+)'
                    : isSubtotal || isTotal
                    ? '(=)'
                    : '';

                return (
                  <div key={row.id} className="py-1">
                    <button
                      type="button"
                      disabled={!canExpand}
                      onClick={() =>
                        canExpand && setExpandedPnlRowId(isExpanded ? null : row.id)
                      }
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${
                        isTotal
                          ? 'bg-[#0F766E]/10 dark:bg-teal-900/30 border border-[#0F766E]/30 font-extrabold'
                          : isSubtotal
                          ? 'bg-[#FFF9EC] dark:bg-slate-800/70 font-extrabold'
                          : canExpand
                          ? 'hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer'
                          : 'cursor-default'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {canExpand ? (
                          isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )
                        ) : (
                          <span className="w-3.5 inline-block shrink-0" />
                        )}
                        {opBadge && (
                          <span
                            className={`font-extrabold shrink-0 ${
                              row.operator === 'minus'
                                ? 'text-[#B46900] dark:text-[#F2A007]'
                                : 'text-[#0F766E] dark:text-teal-400'
                            }`}
                          >
                            {opBadge}
                          </span>
                        )}
                        <span className="text-slate-900 dark:text-white truncate">
                          {row.labelBn}
                        </span>
                        {canExpand && (
                          <span className="text-[10px] font-bold text-slate-400 shrink-0">
                            ({formatReportCount(row.contributors.length)}টি)
                          </span>
                        )}
                      </span>

                      <span
                        className={`font-extrabold shrink-0 ${
                          isTotal
                            ? row.amount >= 0
                              ? 'text-[#0F766E] dark:text-teal-400 text-sm'
                              : 'text-rose-600 dark:text-rose-400 text-sm'
                            : row.operator === 'minus'
                            ? 'text-[#B46900] dark:text-[#F2A007]'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {formatReportTaka(row.amount)}
                        {row.marginPct !== undefined && (
                          <span className="ml-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            ({formatReportPercent(row.marginPct)})
                          </span>
                        )}
                      </span>
                    </button>

                    {isExpanded && row.contributors.length > 0 && (
                      <div className="mt-1 mb-2 mx-3 p-2.5 rounded-lg bg-[#FFF9EC]/70 dark:bg-slate-800/50 border border-[#EAE0C8] dark:border-slate-700 space-y-1.5 max-h-56 overflow-y-auto">
                        {row.contributors.map((c) => (
                          <div
                            key={c.id}
                            className="flex items-center justify-between gap-2 text-[11px] py-1 border-b last:border-b-0 border-[#EAE0C8]/60 dark:border-slate-700/60"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                {c.label}
                              </p>
                              <p className="text-slate-500 dark:text-slate-400 truncate">
                                {[c.sublabel, c.date].filter(Boolean).join(' · ')}
                              </p>
                            </div>
                            <span className="font-extrabold text-slate-900 dark:text-white shrink-0">
                              {formatReportTaka(c.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Official Statement Preview Card (Strict TEST vs Official Seal Rule) */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  অফিসিয়াল স্টেটমেন্ট প্রিভিউ
                </h3>
                {statementMeta.hasTestOrdersIncluded ? (
                  <span className="px-2.5 py-0.5 rounded-md text-[11px] font-extrabold bg-rose-50 dark:bg-rose-900/30 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300">
                    TEST — অফিসিয়াল সিল প্রযোজ্য নয়
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-extrabold bg-[#E6F4F1] dark:bg-teal-900/40 text-[#0F766E] dark:text-teal-300">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>প্রত্যয়িত স্টেটমেন্ট</span>
                  </span>
                )}
              </div>

              {/* Paper-like Statement Preview */}
              <div className="relative overflow-hidden rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800/70 p-4 space-y-3 tabular-nums">
                {statementMeta.hasTestOrdersIncluded && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute inset-0 flex items-center justify-center -rotate-12 opacity-10 text-4xl font-black tracking-widest text-rose-700"
                  >
                    TEST DATA
                  </div>
                )}

                <div className="flex items-center gap-3 pb-3 border-b border-[#EAE0C8] dark:border-slate-700">
                  {statementMeta.storeLogo ? (
                    <img
                      src={statementMeta.storeLogo}
                      alt={statementMeta.storeName}
                      className="w-11 h-11 rounded-lg object-contain bg-white border border-[#EAE0C8] p-1 shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-lg bg-[#0F766E] text-white flex items-center justify-center font-extrabold text-sm shrink-0">
                      {statementMeta.storeName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {statementMeta.storeName}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                      {[statementMeta.storePhone, statementMeta.storeAddress]
                        .filter(Boolean)
                        .join(' · ') || 'লাভ-ক্ষতি ও বিক্রয় স্টেটমেন্ট'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">সময়কাল</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {statementMeta.periodLabelBn}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">তৈরির তারিখ</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {formatReportBnDateTime(new Date(statementMeta.generatedAtIso))}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">
                      টেস্ট ডেটা অন্তর্ভুক্ত
                    </span>
                    <span
                      className={`font-extrabold ${
                        statementMeta.hasTestOrdersIncluded
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-[#0F766E] dark:text-teal-400'
                      }`}
                    >
                      {statementMeta.hasTestOrdersIncluded ? 'হ্যাঁ' : 'না'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">রেফারেন্স</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {statementMeta.refCode}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#EAE0C8] dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                      নিট লাভ (সকল খরচ বাদে)
                    </span>
                    <span
                      className={`text-lg font-extrabold ${
                        pnlReport.netProfitAmount >= 0
                          ? 'text-[#0F766E] dark:text-teal-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatReportTaka(pnlReport.netProfitAmount)}
                    </span>
                  </div>

                  {/* Seal Badge: Never marks official seal if test data included */}
                  <div
                    className={`w-20 h-20 rounded-full border-2 flex flex-col items-center justify-center text-center p-1 shrink-0 ${
                      statementMeta.hasTestOrdersIncluded
                        ? 'border-rose-500 text-rose-700 dark:text-rose-300 bg-rose-50/70 dark:bg-rose-950/30'
                        : 'border-[#0F766E] text-[#0F766E] dark:text-teal-300 bg-white/80 dark:bg-slate-900/60'
                    }`}
                  >
                    <span className="text-[9px] font-extrabold leading-tight">
                      {statementMeta.hasTestOrdersIncluded ? 'TEST' : 'অনুমোদিত'}
                    </span>
                    <span className="text-[10px] font-black leading-tight mt-0.5">
                      {statementMeta.hasTestOrdersIncluded ? 'পরীক্ষাধীন' : 'প্রত্যয়িত'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownloadStatementPng}
              disabled={isDownloadingPng}
              className="w-full py-2.5 px-4 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors print:hidden disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              <span>
                {isDownloadingPng ? 'স্টেটমেন্ট তৈরি হচ্ছে...' : 'অফিসিয়াল স্টেটমেন্ট ডাউনলোড (PNG)'}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* =====================================================================
       * SECTION 4: কুরিয়ার রিপোর্ট
       * ===================================================================== */}
      <section id="rpt-courier" className="scroll-mt-4">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                ৪. কুরিয়ার রিপোর্ট
              </h2>
            </div>
            {onSelectTab && (
              <button
                type="button"
                onClick={() => onSelectTab('courier-khata')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline print:hidden"
              >
                <span>কুরিয়ার খাতা খুলুন</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {courierReport.rows.length === 0 ? (
            <div className="py-8 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/40 border border-dashed border-[#E6DAC0] dark:border-slate-700">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                এই সময়ে কোনো কুরিয়ার পার্সেলের ডেটা নেই
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="sm:hidden space-y-2.5 tabular-nums">
                {courierReport.rows.map((row) => (
                  <div
                    key={row.courierId}
                    className="p-3 rounded-lg bg-[#FFF9EC]/70 dark:bg-slate-800/50 border border-[#EAE0C8] dark:border-slate-700 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                        {row.courierName}
                        {row.isBest && (
                          <span className="px-1.5 py-0.5 rounded bg-[#E6F4F1] text-[#0F766E] text-[10px] font-extrabold inline-flex items-center gap-0.5">
                            <Award className="w-3 h-3" /> সেরা
                          </span>
                        )}
                      </span>
                      <span className="text-xs font-extrabold text-[#0F766E] dark:text-teal-400">
                        {row.successRatePct !== null
                          ? `${formatReportPercent(row.successRatePct)} সফল`
                          : 'অপেক্ষমাণ'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[11px]">
                      <div>
                        <span className="text-slate-500 block">পার্সেল / ডেলিভার্ড</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {formatReportCount(row.totalParcels)} / {formatReportCount(row.deliveredCount)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">ফেরত / ব্যর্থ</span>
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          {formatReportCount(row.returnedCount)} / {formatReportCount(row.failedCount)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">গড় সময়</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          {row.avgDeliveryDays !== null
                            ? `${toBanglaDigits(row.avgDeliveryDays)} দিন`
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">COD আদায়</span>
                        <span className="font-bold text-[#0F766E] dark:text-teal-400">
                          {formatReportTaka(row.codCollected)}
                        </span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-slate-500 block">COD বাকি</span>
                        <span className="font-bold text-[#B46900] dark:text-[#F2A007]">
                          {formatReportTaka(row.codPending)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#EAE0C8] dark:border-slate-800 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 bg-[#FFF9EC]/70 dark:bg-slate-800/50">
                      <th className="py-2.5 px-3">কুরিয়ার</th>
                      <th className="py-2.5 px-3 text-right">মোট পার্সেল</th>
                      <th className="py-2.5 px-3 text-right">ডেলিভার্ড</th>
                      <th className="py-2.5 px-3 text-right">ফেরত</th>
                      <th className="py-2.5 px-3 text-right">ব্যর্থ</th>
                      <th className="py-2.5 px-3 text-right">সফল %</th>
                      <th className="py-2.5 px-3 text-right">COD আদায় হয়েছে</th>
                      <th className="py-2.5 px-3 text-right">COD বাকি</th>
                      <th className="py-2.5 px-3 text-right">গড় ডেলিভারি সময়</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/60 dark:divide-slate-800">
                    {courierReport.rows.map((row) => (
                      <tr key={row.courierId} className="hover:bg-[#FFF9EC]/60 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3 font-extrabold text-slate-900 dark:text-white">
                          <span className="inline-flex items-center gap-1.5">
                            <span>{row.courierName}</span>
                            {row.isBest && (
                              <span className="px-1.5 py-0.5 rounded bg-[#E6F4F1] text-[#0F766E] text-[10px] font-extrabold inline-flex items-center gap-0.5">
                                <Award className="w-3 h-3" /> সেরা
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold">
                          {formatReportCount(row.totalParcels)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-emerald-700 dark:text-emerald-400">
                          {formatReportCount(row.deliveredCount)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-rose-600 dark:text-rose-400">
                          {formatReportCount(row.returnedCount)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-600 dark:text-slate-300">
                          {formatReportCount(row.failedCount)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-extrabold text-[#0F766E] dark:text-teal-400">
                          {row.successRatePct !== null
                            ? formatReportPercent(row.successRatePct)
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-white">
                          {formatReportTaka(row.codCollected)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-extrabold text-[#B46900] dark:text-[#F2A007]">
                          {formatReportTaka(row.codPending)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-600 dark:text-slate-300">
                          {row.avgDeliveryDays !== null
                            ? `${toBanglaDigits(row.avgDeliveryDays)} দিন`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800/60 font-extrabold text-slate-900 dark:text-white">
                      <td className="py-2.5 px-3">মোট</td>
                      <td className="py-2.5 px-3 text-right">
                        {formatReportCount(courierReport.totalParcels)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-emerald-700 dark:text-emerald-400">
                        {formatReportCount(courierReport.totalDelivered)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-rose-600 dark:text-rose-400">
                        {formatReportCount(courierReport.totalReturned)}
                      </td>
                      <td className="py-2.5 px-3 text-right">—</td>
                      <td className="py-2.5 px-3 text-right">—</td>
                      <td className="py-2.5 px-3 text-right">
                        {formatReportTaka(courierReport.totalCodCollected)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-[#B46900] dark:text-[#F2A007]">
                        {formatReportTaka(courierReport.totalCodPending)}
                      </td>
                      <td className="py-2.5 px-3 text-right">—</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}
        </div>
      </section>

      {/* =====================================================================
       * SECTION 5: কাস্টমার রিপোর্ট (New vs Repeat + Top Customers + Top 5 Areas)
       * ===================================================================== */}
      <section id="rpt-customers" className="scroll-mt-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              ৫. কাস্টমার রিপোর্ট
            </h2>
          </div>
          {onSelectTab && (
            <button
              type="button"
              onClick={() => onSelectTab('customers')}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline print:hidden"
            >
              <span>কাস্টমার তালিকা খুলুন</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Top Customers Table + New/Repeat Bar */}
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-4">
            {/* New vs Repeat 3-Cell Summary */}
            <div className="grid grid-cols-3 gap-2.5 tabular-nums">
              <div className="p-3 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                  নতুন কাস্টমার
                </span>
                <span className="text-lg font-extrabold text-[#0F766E] dark:text-teal-400">
                  {formatReportCount(customerReport.newCustomersCount)}জন
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                  পুরনো (রিপিট) কাস্টমার
                </span>
                <span className="text-lg font-extrabold text-slate-900 dark:text-white">
                  {formatReportCount(customerReport.repeatCustomersCount)}জন
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                  রিপিট রেট %
                </span>
                <span className="text-lg font-extrabold text-[#B46900] dark:text-[#F2A007]">
                  {formatReportPercent(customerReport.repeatRatePct)}
                </span>
              </div>
            </div>

            {customerReport.topCustomers.length === 0 ? (
              <div className="py-8 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/40 border border-dashed border-[#E6DAC0] dark:border-slate-700">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  এই সময়ে কোনো কাস্টমার অর্ডার নেই
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#EAE0C8] dark:border-slate-800 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 bg-[#FFF9EC]/70 dark:bg-slate-800/50">
                      <th className="py-2 px-3">নাম</th>
                      <th className="py-2 px-3">ফোন</th>
                      <th className="py-2 px-3 text-right">অর্ডার সংখ্যা</th>
                      <th className="py-2 px-3 text-right">মোট কেনাকাটা</th>
                      <th className="py-2 px-3 text-right">শেষ অর্ডারের তারিখ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/60 dark:divide-slate-800">
                    {customerReport.topCustomers.map((c) => (
                      <tr key={c.identityKey} className="hover:bg-[#FFF9EC]/60 dark:hover:bg-slate-800/40">
                        <td className="py-2 px-3 font-bold text-slate-900 dark:text-white">
                          {c.name}
                        </td>
                        <td className="py-2 px-3 font-semibold text-slate-600 dark:text-slate-300">
                          {toBanglaDigits(c.phone)}
                        </td>
                        <td className="py-2 px-3 text-right font-bold">
                          {formatReportCount(c.ordersCount)}টি
                        </td>
                        <td className="py-2 px-3 text-right font-extrabold text-[#0F766E] dark:text-teal-400">
                          {formatReportTaka(c.totalSpend)}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400">
                          {c.lastOrderDate ? formatReportBnDate(new Date(c.lastOrderDate), false) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Top 5 Areas */}
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white mb-3">
                শীর্ষ ৫ এলাকা অনুযায়ী অর্ডার
              </h3>
              {customerReport.topAreas.length === 0 ? (
                <div className="py-8 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/40 border border-dashed border-[#E6DAC0] dark:border-slate-700">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    এই সময়ে কোনো এলাকার ডেটা নেই
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5 tabular-nums">
                  {customerReport.topAreas.map((area, idx) => (
                    <div
                      key={area.areaName}
                      className="p-2.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-bold">
                        <span className="text-slate-900 dark:text-white truncate">
                          {toBanglaDigits(idx + 1)}. {area.areaName}
                        </span>
                        <span className="text-[#0F766E] dark:text-teal-400 shrink-0">
                          {formatReportCount(area.ordersCount)}টি · {formatReportTaka(area.revenue)}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#EAE0C8] dark:bg-slate-700 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0F766E]"
                          style={{ width: `${Math.max(4, area.sharePct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
       * SECTION 6: স্টক রিপোর্ট (Valuation + Low Stock + Dead Stock 30/60/90d + Fast Depleting)
       * ===================================================================== */}
      <section id="rpt-stock" className="scroll-mt-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              ৬. স্টক রিপোর্ট
            </h2>
          </div>
          {onSelectTab && (
            <button
              type="button"
              onClick={() => onSelectTab('inventory')}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline print:hidden"
            >
              <span>ইনভেন্টরি খুলুন</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Valuation Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
              বর্তমান স্টক মূল্য (ক্রয়মূল্য অনুযায়ী)
            </span>
            <span className="text-lg font-extrabold text-[#0F766E] dark:text-teal-400 mt-1 block">
              {formatReportTaka(stockReport.totalCostValue)}
            </span>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
              মোট SKU / যাচাইকৃত
            </span>
            <span className="text-lg font-extrabold text-slate-900 dark:text-white mt-1 block">
              {formatReportCount(stockReport.totalSkuCount)}টি ({formatReportCount(stockReport.verifiedSkuCount)} যাচাইকৃত)
            </span>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
              কম স্টক (≤ {formatReportCount(stockReport.lowStockThreshold)} পিস)
            </span>
            <span className="text-lg font-extrabold text-[#B46900] dark:text-[#F2A007] mt-1 block">
              {formatReportCount(stockReport.lowStockItems.length)}টি পণ্য
            </span>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
              অচল স্টক ({toBanglaDigits(deadStockDays)} দিন+) পুঁজি
            </span>
            <span className="text-lg font-extrabold text-rose-600 dark:text-rose-400 mt-1 block">
              {formatReportTaka(stockReport.totalDeadStockCapital)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Low Stock Table */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              কম স্টকের পণ্য তালিকা
            </h3>
            {stockReport.lowStockItems.length === 0 ? (
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 py-4 text-center bg-[#FFF9EC] dark:bg-slate-800/40 rounded-lg">
                কোনো পণ্যে কম স্টক সতর্কতা নেই
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto tabular-nums">
                {stockReport.lowStockItems.slice(0, 12).map((item) => (
                  <div
                    key={item.productId}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white truncate">{item.name}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.category} · সীমা: {formatReportCount(item.threshold)}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-extrabold shrink-0 ${
                        item.available <= 0
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      বাকি {formatReportCount(item.available)} পিস
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Dead Stock (with 30/60/90d selector) */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                বিক্রিহীন (অচল) স্টক
              </h3>
              <div className="inline-flex rounded-lg border border-[#EAE0C8] dark:border-slate-700 overflow-hidden print:hidden">
                {([30, 60, 90] as DeadStockWindowDays[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDeadStockDays(d)}
                    className={`px-2 py-1 text-[11px] font-bold transition-colors ${
                      deadStockDays === d
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-[#FFF9EC]'
                    }`}
                  >
                    {toBanglaDigits(d)} দিন
                  </button>
                ))}
              </div>
            </div>

            {stockReport.deadStockItems.length === 0 ? (
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 py-4 text-center bg-[#FFF9EC] dark:bg-slate-800/40 rounded-lg">
                গত {toBanglaDigits(deadStockDays)} দিনে কোনো অচল স্টক নেই
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto tabular-nums">
                {stockReport.deadStockItems.slice(0, 12).map((item) => (
                  <div
                    key={item.productId}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white truncate">{item.name}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatReportCount(item.daysIdle)} দিন স্থির · মজুদ {formatReportCount(item.available)} পিস
                      </p>
                    </div>
                    <span className="font-extrabold text-rose-600 dark:text-rose-400 shrink-0">
                      {item.unitCost !== null ? formatReportTaka(item.trappedCapital) : 'মূল্য নেই'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Fast-Depleting Products */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              দ্রুত ফুরিয়ে যাচ্ছে (গত ৩০ দিনের গতি)
            </h3>
            {stockReport.fastDepletingItems.length === 0 ? (
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 py-4 text-center bg-[#FFF9EC] dark:bg-slate-800/40 rounded-lg">
                এই মুহূর্তে দ্রুত ফুরিয়ে যাওয়ার মতো পণ্য নেই
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto tabular-nums">
                {stockReport.fastDepletingItems.slice(0, 12).map((item) => (
                  <div
                    key={item.productId}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white truncate">{item.name}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        মজুদ {formatReportCount(item.available)} পিস · বিক্রি {formatReportCount(item.soldLast30Days)} পিস
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-extrabold shrink-0 ${
                        item.daysLeft <= 7
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-[#E6F4F1] text-[#0F766E]'
                      }`}
                    >
                      ~{formatReportCount(item.daysLeft)} দিন বাকি
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* =====================================================================
       * SECTION 7: রিটার্ন ও ড্যামেজ রিপোর্ট (Returned vs Cancelled STRICTLY SEPARATE)
       * ===================================================================== */}
      <section id="rpt-returns" className="scroll-mt-4 space-y-4">
        <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
          ৭. রিটার্ন ও ড্যামেজ রিপোর্ট
        </h2>

        {/* 4 Summary Cards (Labels & Numbers Only, No Subtitles) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4">
            <span className="text-xs font-extrabold text-[#0F766E] dark:text-teal-400 block">
              মোট রিটার্ন
            </span>
            <span className="text-xl font-extrabold text-slate-900 dark:text-white mt-1 block">
              {formatReportCount(returnsAndDamageReport.totalReturnedUnits)}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4">
            <span className="text-xs font-extrabold text-[#B46900] dark:text-[#F2A007] block">
              সার্বিক রিটার্ন রেট
            </span>
            <span className="text-xl font-extrabold text-slate-900 dark:text-white mt-1 block">
              {returnsAndDamageReport.returnRatePct === 0
                ? '০%'
                : formatReportPercent(returnsAndDamageReport.returnRatePct, 1)}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4">
            <span className="text-xs font-extrabold text-rose-700 dark:text-rose-400 block">
              মোট ড্যামেজ
            </span>
            <span className="text-xl font-extrabold text-slate-900 dark:text-white mt-1 block">
              {formatReportCount(returnsAndDamageReport.totalDamageQty)}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 min-w-0">
            <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 block">
              সবচেয়ে বেশি রিটার্ন হওয়া প্রোডাক্ট
            </span>
            {returnsAndDamageReport.topReturnedProduct ? (
              (() => {
                const top = returnsAndDamageReport.topReturnedProduct!;
                const matchedProd = products.find((p) => p.id === top.productId);
                return matchedProd && onOpenProductPerformance ? (
                  <button
                    type="button"
                    onClick={() => onOpenProductPerformance(matchedProd)}
                    className="mt-1 text-left w-full group cursor-pointer"
                  >
                    <span className="text-sm font-extrabold text-[#0F766E] dark:text-teal-400 group-hover:underline truncate block">
                      {top.name}
                    </span>
                    <span className="text-base font-extrabold text-slate-900 dark:text-white block">
                      {formatReportCount(top.returnedUnits)}
                    </span>
                  </button>
                ) : (
                  <div className="mt-1">
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate block">
                      {top.name}
                    </span>
                    <span className="text-base font-extrabold text-slate-900 dark:text-white block">
                      {formatReportCount(top.returnedUnits)}
                    </span>
                  </div>
                );
              })()
            ) : (
              <span className="text-xl font-extrabold text-slate-400 mt-1 block">—</span>
            )}
          </div>
        </div>

        {/* Switchable Product Return / Damage Ranking + Reason Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setReturnRankingTab('returns')}
                  className={`px-3 py-1.5 rounded-md text-xs font-extrabold transition-colors cursor-pointer ${
                    returnRankingTab === 'returns'
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-white/70 dark:hover:bg-slate-700'
                  }`}
                >
                  সবচেয়ে বেশি রিটার্ন
                </button>
                <button
                  type="button"
                  onClick={() => setReturnRankingTab('damage')}
                  className={`px-3 py-1.5 rounded-md text-xs font-extrabold transition-colors cursor-pointer ${
                    returnRankingTab === 'damage'
                      ? 'bg-[#F2A007] text-slate-950'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-white/70 dark:hover:bg-slate-700'
                  }`}
                >
                  সবচেয়ে বেশি ড্যামেজ
                </button>
              </div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                {formatReportCount(
                  (returnRankingTab === 'returns'
                    ? returnsAndDamageReport.allProductReturnRanking
                    : returnsAndDamageReport.allProductDamageRanking
                  ).length
                )}
              </span>
            </div>

            {(() => {
              const rankingRows =
                returnRankingTab === 'returns'
                  ? returnsAndDamageReport.allProductReturnRanking
                  : returnsAndDamageReport.allProductDamageRanking;
              const maxCount = Math.max(
                1,
                ...rankingRows.map((r) =>
                  returnRankingTab === 'returns' ? r.returnedUnits : r.damagedUnits
                )
              );
              if (rankingRows.length === 0) {
                return (
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 py-6 text-center bg-[#FFF9EC] dark:bg-slate-800/40 rounded-lg">
                    কোনো পণ্য নেই
                  </p>
                );
              }
              return (
                <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1 tabular-nums">
                  {rankingRows.map((item, idx) => {
                    const count =
                      returnRankingTab === 'returns' ? item.returnedUnits : item.damagedUnits;
                    const widthPct = count > 0 ? Math.max(4, (count / maxCount) * 100) : 0;
                    const matchedProd = products.find((p) => p.id === item.productId);
                    const canOpen = Boolean(matchedProd && onOpenProductPerformance);
                    const fillColor = returnRankingTab === 'returns' ? '#0F766E' : '#F2A007';

                    const content = (
                      <>
                        <div className="flex items-center justify-between gap-3 text-xs font-bold">
                          <span className="text-slate-900 dark:text-white truncate">
                            {toBanglaDigits(idx + 1)}. {item.name}
                          </span>
                          <span className="text-slate-900 dark:text-white shrink-0">
                            {formatReportCount(count)}
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[#F3EFE3] dark:bg-slate-800 overflow-hidden mt-1.5">
                          <div
                            className="h-2 rounded-full transition-all duration-300"
                            style={{ width: `${widthPct}%`, backgroundColor: fillColor }}
                          />
                        </div>
                      </>
                    );

                    return canOpen ? (
                      <button
                        key={`${returnRankingTab}-${item.productId}`}
                        type="button"
                        onClick={() => onOpenProductPerformance!(matchedProd!)}
                        className="w-full text-left p-2.5 rounded-lg bg-[#FFF9EC]/60 dark:bg-slate-800/50 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E] transition-colors cursor-pointer"
                      >
                        {content}
                      </button>
                    ) : (
                      <div
                        key={`${returnRankingTab}-${item.productId}`}
                        className="w-full text-left p-2.5 rounded-lg bg-[#FFF9EC]/60 dark:bg-slate-800/50 border border-[#EAE0C8] dark:border-slate-700"
                      >
                        {content}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              কারণ অনুযায়ী ভাগ
            </h3>
            <div className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800 tabular-nums">
              {returnsAndDamageReport.reasonBreakdown.map((row) => (
                <div
                  key={row.reason}
                  className="py-2.5 flex items-center justify-between gap-2 text-xs font-bold"
                >
                  <span className="text-slate-800 dark:text-slate-200">{row.reason}</span>
                  <span className="text-slate-900 dark:text-white shrink-0">
                    {formatReportCount(row.units)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Returned Orders List */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            ফেরত অর্ডারের বিস্তারিত তালিকা
          </h3>
          {returnsAndDamageReport.returnedOrders.length === 0 ? (
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 py-6 text-center bg-[#FFF9EC] dark:bg-slate-800/40 rounded-lg">
              এই সময়ে কোনো ফেরত অর্ডার নেই
            </p>
          ) : (
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#EAE0C8] dark:border-slate-800 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 bg-[#FFF9EC]/70 dark:bg-slate-800/50">
                    <th className="py-2 px-3">অর্ডার</th>
                    <th className="py-2 px-3">পণ্য</th>
                    <th className="py-2 px-3">কারণ</th>
                    <th className="py-2 px-3 text-right">টাকা</th>
                    <th className="py-2 px-3 text-right">তারিখ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0C8]/60 dark:divide-slate-800">
                  {returnsAndDamageReport.returnedOrders.map((ro) => (
                    <tr key={ro.orderId}>
                      <td className="py-2 px-3 font-bold text-slate-900 dark:text-white">
                        #{ro.orderId}
                        <span className="block text-[11px] font-normal text-slate-500">
                          {ro.customerName}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-700 dark:text-slate-300">
                        {ro.itemsSummary}
                      </td>
                      <td className="py-2 px-3 text-rose-700 dark:text-rose-400 font-semibold">
                        {ro.reason}
                      </td>
                      <td className="py-2 px-3 text-right font-extrabold text-slate-900 dark:text-white">
                        {formatReportTaka(ro.amount)}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400">
                        {ro.date ? formatReportBnDate(new Date(ro.date), true) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Cancelled Orders List & Damage Stock Logs (strictly separate from Returned!) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              বাতিল অর্ডারের তালিকা
            </h3>
            {returnsAndDamageReport.cancelledOrders.length === 0 ? (
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 py-6 text-center bg-[#FFF9EC] dark:bg-slate-800/40 rounded-lg">
                এই সময়ে কোনো বাতিল অর্ডার নেই
              </p>
            ) : (
              <div className="overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#EAE0C8] dark:border-slate-800 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 bg-[#FFF9EC]/70 dark:bg-slate-800/50">
                      <th className="py-2 px-3">অর্ডার</th>
                      <th className="py-2 px-3">কারণ</th>
                      <th className="py-2 px-3 text-right">টাকা</th>
                      <th className="py-2 px-3 text-right">তারিখ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/60 dark:divide-slate-800">
                    {returnsAndDamageReport.cancelledOrders.map((co) => (
                      <tr key={co.orderId}>
                        <td className="py-2 px-3 font-bold text-slate-900 dark:text-white">
                          #{co.orderId}
                          <span className="block text-[11px] font-normal text-slate-500">
                            {co.customerName} · {co.itemsSummary}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-[#B46900] dark:text-[#F2A007] font-semibold">
                          {co.reason}
                        </td>
                        <td className="py-2 px-3 text-right font-bold">
                          {formatReportTaka(co.amount)}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400">
                          {co.date ? formatReportBnDate(new Date(co.date), true) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              ড্যামেজ ও হারানো স্টকের তালিকা
            </h3>
            {returnsAndDamageReport.damageLogs.length === 0 ? (
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 py-6 text-center bg-[#FFF9EC] dark:bg-slate-800/40 rounded-lg">
                এই সময়ে কোনো ড্যামেজ বা লস্ট স্টক রেকর্ড নেই
              </p>
            ) : (
              <div className="overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#EAE0C8] dark:border-slate-800 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 bg-[#FFF9EC]/70 dark:bg-slate-800/50">
                      <th className="py-2 px-3">পণ্য</th>
                      <th className="py-2 px-3">ধরন ও কারণ</th>
                      <th className="py-2 px-3 text-right">সংখ্যা</th>
                      <th className="py-2 px-3 text-right">ক্ষতির মূল্য</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/60 dark:divide-slate-800">
                    {returnsAndDamageReport.damageLogs.map((dl) => (
                      <tr key={dl.logId}>
                        <td className="py-2 px-3 font-bold text-slate-900 dark:text-white">
                          {dl.productName}
                          <span className="block text-[11px] font-normal text-slate-500">
                            {formatReportBnDate(new Date(dl.date), true)}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                          <span className="font-bold text-rose-600 dark:text-rose-400">
                            {dl.typeLabelBn}
                          </span>
                          <span className="block text-[11px]">{dl.reason}</span>
                        </td>
                        <td className="py-2 px-3 text-right font-bold">
                          {formatReportCount(dl.qty)} পিস
                        </td>
                        <td className="py-2 px-3 text-right font-extrabold text-rose-600 dark:text-rose-400">
                          {dl.unitCost !== null ? formatReportTaka(dl.lossValue) : 'ক্রয়মূল্য নেই'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* =====================================================================
       * SECTION 8: খরচের সারসংক্ষেপ & SECTION 9: স্টাফ সারসংক্ষেপ
       * ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Section 8: Expenses Summary (1:1 parity with Section 3 P&L) */}
        <section
          id="rpt-expenses"
          className="scroll-mt-4 bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                ৮. খরচের সারসংক্ষেপ
              </h2>
            </div>
            {onSelectTab && (
              <button
                type="button"
                onClick={() => onSelectTab('accounting')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline print:hidden"
              >
                <span>হিসাবখাতা খুলুন</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {expensesSummary.rows.length === 0 ? (
            <div className="py-8 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/40 border border-dashed border-[#E6DAC0] dark:border-slate-700">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                এই সময়ে কোনো খরচের এন্ট্রি নেই
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 tabular-nums">
              {expensesSummary.rows.map((exp) => (
                <div
                  key={exp.category}
                  className="p-2.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span className="text-slate-900 dark:text-white">
                      {exp.labelBn} ({formatReportCount(exp.count)}টি)
                    </span>
                    <span className="text-[#B46900] dark:text-[#F2A007] font-extrabold">
                      {formatReportTaka(exp.amount)} ({toBanglaDigits(exp.sharePct)}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#EAE0C8] dark:bg-slate-700 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.max(4, exp.sharePct)}%`, backgroundColor: exp.color }}
                    />
                  </div>
                </div>
              ))}
              <div className="pt-2 border-t border-[#EAE0C8] dark:border-slate-800 flex items-center justify-between text-xs font-extrabold text-slate-900 dark:text-white">
                <span>মোট খরচ ({formatReportCount(expensesSummary.entriesCount)}টি এন্ট্রি)</span>
                <span className="text-[#B46900] dark:text-[#F2A007]">
                  {formatReportTaka(expensesSummary.totalAmount)}
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Section 9: Staff Summary */}
        <section
          id="rpt-staff"
          className="scroll-mt-4 bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                ৯. স্টাফ সারসংক্ষেপ
              </h2>
            </div>
            {onSelectTab && (
              <button
                type="button"
                onClick={() => onSelectTab('performance')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline print:hidden"
              >
                <span>টিম পারফরম্যান্স খুলুন</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {staffSummary.rows.length === 0 ? (
            <div className="py-8 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/40 border border-dashed border-[#E6DAC0] dark:border-slate-700">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                এই সময়ে স্টাফ-ভিত্তিক কোনো অর্ডার রেকর্ড নেই
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#EAE0C8] dark:border-slate-800 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 bg-[#FFF9EC]/70 dark:bg-slate-800/50">
                    <th className="py-2 px-3">স্টাফ</th>
                    <th className="py-2 px-3 text-right">হ্যান্ডল অর্ডার</th>
                    <th className="py-2 px-3 text-right">ডেলিভার্ড</th>
                    <th className="py-2 px-3 text-right">বিক্রয়</th>
                    <th className="py-2 px-3 text-right">অংশ %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0C8]/60 dark:divide-slate-800">
                  {staffSummary.rows.map((st) => (
                    <tr key={st.staffId} className="hover:bg-[#FFF9EC]/60 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-3 font-bold text-slate-900 dark:text-white">
                        {st.name}
                        <span className="block text-[11px] font-normal text-slate-500">
                          {st.roleLabelBn}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-bold">
                        {formatReportCount(st.handledOrdersCount)}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-emerald-700 dark:text-emerald-400">
                        {formatReportCount(st.deliveredOrdersCount)}
                      </td>
                      <td className="py-2 px-3 text-right font-extrabold text-[#0F766E] dark:text-teal-400">
                        {formatReportTaka(st.totalSales)}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-slate-700 dark:text-slate-300">
                        {formatReportPercent(st.sharePct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
