import React, { useEffect, useMemo, useState } from 'react';
import { KenaXLogo } from '../KenaXLogo';
import {
  AlertTriangle,
  Banknote,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coins,
  Download,
  Eye,
  Filter,
  HandCoins,
  Info,
  Package,
  Plus,
  Printer,
  Receipt,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  ActivityLog,
  CustomerRecord,
  ExpenseRecord,
  isDemoOtherProfit,
  Order,
  OtherProfitRecord,
  Product,
  SiteSettings,
  StaffUser,
  UserRole,
} from '../../types';
import { AdminTab } from './AdminSidebar';
import {
  MobileActionOverflowMenu,
  type MobileOverflowActionItem,
} from './MobileActionOverflowMenu';
import { getOptimizedImageUrl, handleImageError } from '../../utils/imageOptimizer';
import { useLanguage } from '../../context/LanguageContext';
import {
  computeStoreSalesSummary,
  deduplicateOrdersById,
  getCanonicalOrderBucket,
  isNonRevenueOrder,
} from '../../utils/salesAnalytics';
import { computeCourierKhataSummary } from '../../utils/deliveryZoneHelper';
import { printPremiumReportDocument } from '../../utils/premiumPdfTemplate';
import {
  OVERVIEW_DONUT_COLORS,
  OVERVIEW_PALETTE,
  OverviewDonutChart,
  OverviewFinancialBarChart,
  OverviewSalesTrendChart,
} from './AdminOverviewCharts';
import {
  buildDashboardTrendSeries,
  computeDashboardPermissions,
  computeTodayDashboardSummary,
  computeUnifiedAverageOrderValue,
  computeUniqueDashboardCustomersCount,
  DashboardDateRange,
  DashboardDateRangePreset,
  formatDashboardNumber,
  formatDashboardOrderStatusLabel,
  formatDashboardTaka,
  formatTimeHHMMSSBangla,
  getDashboardDateRangeLabel,
  isRealTestOrder,
  isWithinDashboardDateRange,
  toBanglaDigits,
} from '../../utils/dashboardOverviewHelpers';
import { useHistoryModal } from '../../utils/navigationHistory';
import { AdminAdsChannelOverviewCard } from './ads/AdminAdsChannelOverviewCard';
import { IS_TEST_ENV } from '../../lib/appEnv';

export interface AdminOverviewProps {
  orders: Order[];
  products: Product[];
  customers: CustomerRecord[];
  activityLogs: ActivityLog[];
  expenses?: ExpenseRecord[];
  otherProfits?: OtherProfitRecord[];
  onAddExpense?: (expense: ExpenseRecord) => void;
  onSelectTab: (tab: AdminTab) => void;
  onViewOrder: (order: Order) => void;
  onPrintInvoice: (order: Order) => void;
  onOpenPendingOrders?: () => void;
  onOpenLowStockInventory?: () => void;
  onOpenCreateOrder?: () => void;
  isInitialLoading?: boolean;
  currentRole: UserRole;
  currentStaff?: StaffUser | null;
  lowStockThreshold?: number;
  totalCustomersCount?: number | null;
  settings?: SiteSettings;
}

export const AdminOverview: React.FC<AdminOverviewProps> = ({
  orders = [],
  products = [],
  customers = [],
  expenses = [],
  otherProfits = [],
  onAddExpense,
  onSelectTab,
  onViewOrder,
  onPrintInvoice,
  onOpenPendingOrders,
  onOpenLowStockInventory,
  onOpenCreateOrder,
  isInitialLoading = false,
  currentRole,
  currentStaff,
  lowStockThreshold = 5,
  totalCustomersCount = null,
  settings,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  // D6: Role & Permission flags for Dashboard visibility
  const perms = useMemo(
    () => computeDashboardPermissions(currentRole, currentStaff?.permissions),
    [currentRole, currentStaff?.permissions]
  );

  // A6 + C: ONE unified global Date Filter driving KPIs, Financials, Charts, Trend & Recent Orders
  const todayIso = new Date().toISOString().split('T')[0];
  const [dateRange, setDateRange] = useState<DashboardDateRange>({
    preset: 'all',
    startDate: todayIso,
    endDate: todayIso,
  });

  // D3: Toggle to exclude real-flagged test orders from Overview metrics
  const [excludeTestOrders, setExcludeTestOrders] = useState(false);

  // Gross vs Net Sales Breakdown Popover
  const [showGrossBreakdown, setShowGrossBreakdown] = useState(false);

  // Live "Last updated" timestamp (always rendered with Bangla digits when isBn)
  const [lastUpdatedTime, setLastUpdatedTime] = useState<string>(() =>
    formatTimeHHMMSSBangla(new Date(), isBn)
  );

  useEffect(() => {
    setLastUpdatedTime(formatTimeHHMMSSBangla(new Date(), isBn));
  }, [orders, expenses, products, customers, dateRange, excludeTestOrders, isBn]);

  // Quick Add Delivery Expense Modal State
  const [isDeliveryModalOpen, setIsDeliveryModalOpen] = useState(false);
  const [deliveryFormData, setDeliveryFormData] = useState({
    title: '',
    amount: '',
    date: new Date().toISOString().split('T')[0],
    courier: 'Steadfast Courier',
    location: 'Inside Dhaka',
    orderId: '',
    note: '',
    paymentMethod: 'Cash',
  });
  const [modalError, setModalError] = useState<string | null>(null);

  // Overview Receipt Modal & PNG Download State
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [isGeneratingReceipt, setIsGeneratingReceipt] = useState(false);

  useHistoryModal(
    isDeliveryModalOpen,
    () => setIsDeliveryModalOpen(false),
    'admin-overview-delivery-modal'
  );
  useHistoryModal(
    isReceiptModalOpen,
    () => {
      if (!isGeneratingReceipt) setIsReceiptModalOpen(false);
    },
    'admin-overview-receipt-modal'
  );

  const periodLabel = getDashboardDateRangeLabel(dateRange, isBn);

  const formatPaymentMethodLabel = (rawMethod?: string): string => {
    const raw = (rawMethod || 'Cash on Delivery').trim();
    const lower = raw.toLowerCase();
    if (lower.includes('delivery charge only')) {
      return isBn ? 'শুধুমাত্র ডেলিভারি চার্জ' : 'Delivery Charge Only';
    }
    if (lower.includes('cash on delivery') || lower === 'cod') {
      return isBn ? 'ক্যাশ অন ডেলিভারি' : 'Cash on Delivery';
    }
    if (lower.includes('bkash')) {
      return isBn ? 'বিকাশ' : 'bKash';
    }
    if (lower.includes('nagad')) {
      return isBn ? 'নগদ' : 'Nagad';
    }
    if (lower.includes('rocket')) {
      return isBn ? 'রকেট' : 'Rocket';
    }
    if (lower.includes('upay')) {
      return isBn ? 'উপায়' : 'Upay';
    }
    if (lower.includes('delivery')) {
      return isBn ? 'ক্যাশ অন ডেলিভারি' : 'Cash on Delivery';
    }
    return raw;
  };

  // Helper function to resolve original cost price for an item
  const getItemOriginalCost = (item: any): number => {
    if (item.costPrice !== undefined && item.costPrice !== null && Number(item.costPrice) > 0) {
      return Number(item.costPrice);
    }
    const matched = (products || []).find(
      (p) => p.id === item.productId || p.name === item.name || p.name === item.productName
    );
    if (matched?.costPrice && matched.costPrice > 0) {
      return Number(matched.costPrice);
    }
    return Math.round((item.price || 0) * 0.75);
  };

  const getOrderOriginalCost = (order: Order): number => {
    if (!order?.items || !Array.isArray(order.items) || order.items.length === 0) return 0;
    return order.items.reduce((sum, item) => {
      const unitCost = getItemOriginalCost(item);
      return sum + unitCost * (item.quantity || 1);
    }, 0);
  };

  // Deduplicate orders by ID before all aggregations
  const allUniqueOrders = useMemo(() => deduplicateOrdersById(orders || []), [orders]);

  // D3: Strict real-flag test orders count
  const detectedTestOrdersCount = useMemo(
    () => allUniqueOrders.filter((o) => isRealTestOrder(o)).length,
    [allUniqueOrders]
  );

  // Apply test-order exclusion toggle cleanly across the entire Overview
  const uniqueOrders = useMemo(
    () => (excludeTestOrders ? allUniqueOrders.filter((o) => !isRealTestOrder(o)) : allUniqueOrders),
    [allUniqueOrders, excludeTestOrders]
  );

  // D1: Fixed Today Summary Strip (always today regardless of global dateRange)
  const todaySummary = useMemo(
    () => computeTodayDashboardSummary(uniqueOrders, excludeTestOrders),
    [uniqueOrders, excludeTestOrders]
  );

  // Global Date-Filtered Collections (single source across all sections)
  const finFilteredOrders = useMemo(
    () =>
      uniqueOrders.filter((o) =>
        isWithinDashboardDateRange(
          o.createdAt || (o as unknown as { date?: string }).date,
          dateRange
        )
      ),
    [uniqueOrders, dateRange]
  );

  const finFilteredExpenses = useMemo(
    () =>
      (expenses || []).filter((e) =>
        isWithinDashboardDateRange(e.date || e.createdAt, dateRange)
      ),
    [expenses, dateRange]
  );

  const cleanOtherProfits = useMemo(
    () => (otherProfits || []).filter((p) => !isDemoOtherProfit(p)),
    [otherProfits]
  );
  const finFilteredOtherProfits = useMemo(
    () =>
      cleanOtherProfits.filter((p) =>
        isWithinDashboardDateRange(p.date || p.createdAt, dateRange)
      ),
    [cleanOtherProfits, dateRange]
  );

  const courierKhataSummary = useMemo(
    () => computeCourierKhataSummary(uniqueOrders, settings),
    [uniqueOrders, settings]
  );

  // 1. Delivered Orders (Actual Realized Financial Metrics)
  const deliveredOrders = finFilteredOrders.filter((o) => getCanonicalOrderBucket(o) === 'delivered');

  const totalMoneyReceived = deliveredOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
  const totalDeliveredCost = deliveredOrders.reduce((sum, o) => sum + getOrderOriginalCost(o), 0);
  const totalDeliveredProductSales = deliveredOrders.reduce(
    (sum, o) =>
      sum +
      (o.subtotal !== undefined && o.subtotal > 0
        ? o.subtotal
        : Math.max(0, (o.totalAmount || 0) - (o.deliveryCharge || 0))),
    0
  );
  const totalProductProfit = totalDeliveredProductSales - totalDeliveredCost;
  const productProfitMarginPercent =
    totalDeliveredProductSales > 0 ? Math.round((totalProductProfit / totalDeliveredProductSales) * 100) : 0;

  const totalDeliveredDeliveryChargesCollected = deliveredOrders.reduce(
    (sum, o) => sum + (o.deliveryCharge || 0),
    0
  );
  const freeDeliveryDeliveredCount = deliveredOrders.filter(
    (o) => !o.deliveryCharge || o.deliveryCharge === 0
  ).length;

  const totalDeliveryExpenses = finFilteredExpenses
    .filter((e) => e.category === 'delivery' || e.category === 'shipping')
    .reduce((sum, e) => sum + e.amount, 0);

  const totalOtherExpenses = finFilteredExpenses
    .filter((e) => e.category !== 'delivery' && e.category !== 'shipping')
    .reduce((sum, e) => sum + e.amount, 0);

  const totalAllExpenses = totalDeliveryExpenses + totalOtherExpenses;

  const todayDateStr = new Date().toISOString().split('T')[0];

  // Delivery Advance Calculations
  const isAdvanceOrder = (o: Order) =>
    o.paymentOptionType === 'delivery_only' ||
    (o.paidAmount !== undefined && o.paidAmount > 0 && o.paidAmount < o.totalAmount) ||
    o.paymentMethod === 'Delivery Charge Only' ||
    Boolean((o as unknown as { advancePaymentMethod?: string }).advancePaymentMethod);

  const verifiedAdvanceOrders = finFilteredOrders.filter(
    (o) =>
      isAdvanceOrder(o) &&
      !isNonRevenueOrder(o) &&
      (o.paymentStatus === 'Verified' || o.advancePaidVerified === true || getCanonicalOrderBucket(o) === 'delivered')
  );

  const totalVerifiedDeliveryAdvance = verifiedAdvanceOrders.reduce(
    (sum, o) => sum + (o.paidAmount && o.paidAmount > 0 ? o.paidAmount : o.deliveryCharge || 0),
    0
  );

  const pendingAdvanceOrders = finFilteredOrders.filter(
    (o) =>
      isAdvanceOrder(o) &&
      o.paymentStatus !== 'Verified' &&
      o.advancePaidVerified !== true &&
      !isNonRevenueOrder(o) &&
      getCanonicalOrderBucket(o) !== 'delivered'
  );

  const totalPendingDeliveryAdvance = pendingAdvanceOrders.reduce(
    (sum, o) => sum + (o.paidAmount && o.paidAmount > 0 ? o.paidAmount : o.deliveryCharge || 0),
    0
  );

  // Other Profits
  const totalOtherProfits = finFilteredOtherProfits.reduce((sum, p) => sum + (p.amount || 0), 0);
  const todayOtherProfits = cleanOtherProfits
    .filter(
      (p) => (p.date && p.date.startsWith(todayDateStr)) || (p.createdAt && p.createdAt.startsWith(todayDateStr))
    )
    .reduce((sum, p) => sum + (p.amount || 0), 0);

  // Realized Net Profit
  const totalNetRevenue = totalMoneyReceived + totalOtherProfits - totalDeliveredCost - totalAllExpenses;
  const netProfitMarginPercent =
    totalMoneyReceived > 0 ? Math.round((totalNetRevenue / totalMoneyReceived) * 100) : 0;

  // 2. Upcoming / Pipeline Forecast (Active non-delivered orders — NOT YET REALIZED)
  const upcomingOrders = finFilteredOrders.filter((o) => {
    const b = getCanonicalOrderBucket(o);
    return (
      b === 'pending' ||
      b === 'follow_up' ||
      b === 'confirmed' ||
      b === 'processing' ||
      b === 'ready_to_ship' ||
      b === 'in_transit' ||
      b === 'hold'
    );
  });
  const upcomingTotalAmount = upcomingOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
  const upcomingTotalCost = upcomingOrders.reduce((sum, o) => sum + getOrderOriginalCost(o), 0);
  const upcomingExpectedProfit = upcomingTotalAmount - upcomingTotalCost;

  const upcomingPendingOrders = upcomingOrders.filter((o) => {
    const b = getCanonicalOrderBucket(o);
    return b === 'pending' || b === 'follow_up' || b === 'hold';
  });
  const upcomingPendingAmount = upcomingPendingOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);

  const upcomingProcessingOrders = upcomingOrders.filter((o) => {
    const b = getCanonicalOrderBucket(o);
    return b === 'confirmed' || b === 'processing' || b === 'ready_to_ship';
  });
  const upcomingProcessingAmount = upcomingProcessingOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);

  const upcomingShippedOrders = upcomingOrders.filter((o) => getCanonicalOrderBucket(o) === 'in_transit');
  const upcomingShippedAmount = upcomingShippedOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);

  // Shared Single-Source-of-Truth Sales Summary (respecting D3 toggle)
  const finSalesSummary = useMemo(
    () => computeStoreSalesSummary(finFilteredOrders, products, { includeTestOrders: !excludeTestOrders }),
    [finFilteredOrders, products, excludeTestOrders]
  );

  // B1: Unified Average Order Value (`সক্রিয় বিক্রয় ÷ সক্রিয় অর্ডার`, বাতিল/ফেরত বাদে) — identical to Reports
  const averageOrderValue = computeUnifiedAverageOrderValue(
    finSalesSummary.grossSales,
    finSalesSummary.validOrdersCount
  );
  const excludedHeroOrders = useMemo(
    () => finFilteredOrders.filter((o) => isNonRevenueOrder(o)),
    [finFilteredOrders]
  );
  const excludedHeroOrdersCount = excludedHeroOrders.length;
  const excludedHeroOrdersAmount = useMemo(
    () => excludedHeroOrders.reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0),
    [excludedHeroOrders]
  );

  const lowStockProducts = useMemo(
    () => products.filter((p) => Number(p.stock || 0) <= lowStockThreshold),
    [products, lowStockThreshold]
  );

  // Live pending verification count across active queue
  const pendingVerifyCount = useMemo(
    () =>
      uniqueOrders.filter((o) => {
        const b = getCanonicalOrderBucket(o);
        return b === 'pending' || b === 'follow_up';
      }).length,
    [uniqueOrders]
  );

  // Today's Delivered Snapshot (used inside PNG Receipt)
  const todayDelivered = deliveredOrders.filter(
    (o) => (o.updatedAt && o.updatedAt.startsWith(todayDateStr)) || (o.createdAt && o.createdAt.startsWith(todayDateStr))
  );
  const todayMoneyReceived = todayDelivered.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
  const todayDeliveredCost = todayDelivered.reduce((sum, o) => sum + getOrderOriginalCost(o), 0);

  // B3: Unique Customer Summary aligned with Customers tab (`customerIdentityEngine`)
  const customerStats = useMemo(
    () =>
      computeUniqueDashboardCustomersCount({
        customers,
        orders: uniqueOrders,
        excludeTestOrders,
        totalCustomersServerCount: totalCustomersCount,
      }),
    [customers, uniqueOrders, excludeTestOrders, totalCustomersCount]
  );

  // Pending COD order count
  const pendingCodOrdersCount = finFilteredOrders.filter(
    (o) => !isNonRevenueOrder(o) && getCanonicalOrderBucket(o) !== 'delivered' && o.paymentStatus !== 'Verified'
  ).length;

  // D4: Best selling products (Top 5) & category item counts
  const { topProductsDisplay, topCategories, maxTopProductRevenue } = useMemo(() => {
    const productSalesMap = new Map<
      string,
      { id: string; name: string; category: string; price: number; image?: string; quantity: number; revenue: number }
    >();
    const categorySalesCountMap = new Map<string, number>();

    finFilteredOrders.forEach((o) => {
      if (!isNonRevenueOrder(o) && o.items) {
        o.items.forEach((item) => {
          const prod = (products || []).find(
            (p) =>
              p.id === item.productId ||
              (item.sku && p.sku && p.sku.toLowerCase() === item.sku.toLowerCase()) ||
              (item.productName && p.name && p.name.trim().toLowerCase() === item.productName.trim().toLowerCase())
          );
          // TEST products (e.g. TEST-PROOF) never belong in Top 5 / category sales.
          const isTestItem =
            /test/i.test(String(item.productName || '')) ||
            /test/i.test(String(item.sku || '')) ||
            /test/i.test(String(prod?.name || '')) ||
            /test/i.test(String(prod?.sku || ''));
          if (isTestItem) return;

          const qty = item.quantity || 1;
          const catName =
            prod?.category ||
            (prod as unknown as { categoryName?: string })?.categoryName ||
            (isBn ? 'সাধারণ' : 'General');
          categorySalesCountMap.set(catName, (categorySalesCountMap.get(catName) || 0) + qty);

          const key = prod?.id || item.productId || item.productName || 'unknown-item';
          const existing = productSalesMap.get(key) || {
            id: key,
            name: prod?.name || item.productName || (isBn ? 'অজানা পণ্য' : 'Unnamed Product'),
            category: catName,
            price: prod?.price ?? item.price ?? 0,
            image: prod?.images?.[0] || item.image,
            quantity: 0,
            revenue: 0,
          };
          existing.quantity += qty;
          existing.revenue += (item.price || prod?.price || 0) * qty;
          productSalesMap.set(key, existing);
        });
      }
    });

    const sortedProducts = Array.from(productSalesMap.values())
      .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue)
      .slice(0, 5);

    const maxRev = Math.max(1, ...sortedProducts.map((p) => p.quantity));

    const sortedCats: [string, number][] = Array.from(categorySalesCountMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    return { topProductsDisplay: sortedProducts, topCategories: sortedCats, maxTopProductRevenue: maxRev };
  }, [finFilteredOrders, products, isBn]);

  // Recent Orders Sorted: Active orders on top (latest first), delivered at the bottom
  const sortedRecentOrders = useMemo(() => {
    return finFilteredOrders.filter((o) => getCanonicalOrderBucket(o) !== 'spam').sort((a, b) => {
      const aIsDelivered = getCanonicalOrderBucket(a) === 'delivered';
      const bIsDelivered = getCanonicalOrderBucket(b) === 'delivered';

      if (!aIsDelivered && bIsDelivered) return -1;
      if (aIsDelivered && !bIsDelivered) return 1;

      const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      if (bTime !== aTime) {
        return bTime - aTime;
      }
      return b.id.localeCompare(a.id);
    });
  }, [finFilteredOrders]);

  // Sales & Order Trend Data built strictly from the SAME global dateRange + filtered orders (A6)
  const chartData = useMemo(
    () => buildDashboardTrendSeries(finFilteredOrders, dateRange, isBn),
    [finFilteredOrders, dateRange, isBn]
  );

  const peakPeriodRevenue = Math.max(0, ...chartData.map((d) => d.revenue));

  // Moderator personal stats
  const isModeratorRole = currentRole === 'moderator';
  const myModeratorOrders = uniqueOrders.filter((o) => {
    if (!currentStaff) return true;
    const anyOrder = o as unknown as Record<string, unknown>;
    return (
      anyOrder.assignedStaffId === currentStaff.id ||
      anyOrder.approvedByStaffId === currentStaff.id ||
      anyOrder.processedByStaffId === currentStaff.id
    );
  });
  const myApprovedOrders = myModeratorOrders.filter((o) =>
    ['Confirmed', 'Processing', 'Packed', 'Shipped', 'Delivered'].includes(o.orderStatus)
  );
  const myApprovedRevenue = myApprovedOrders.reduce((sum, o) => sum + o.totalAmount, 0);
  const myRejectedOrders = myModeratorOrders.filter((o) => o.orderStatus === 'Cancelled');

  // 4-Stage Fulfilment Pipeline metrics (B6: emphasizes order counts cleanly)
  const pipelineTotalCount = Math.max(
    1,
    upcomingPendingOrders.length +
      upcomingProcessingOrders.length +
      upcomingShippedOrders.length +
      deliveredOrders.length
  );

  const pipelineStages = [
    {
      step: isBn ? '০১' : '01',
      title: isBn ? 'অপেক্ষমাণ ও যাচাই' : 'Pending & Verify',
      count: upcomingPendingOrders.length,
      amount: upcomingPendingAmount,
      pct: Math.round((upcomingPendingOrders.length / pipelineTotalCount) * 100),
      barColor: OVERVIEW_PALETTE.marigold,
    },
    {
      step: isBn ? '০২' : '02',
      title: isBn ? 'নিশ্চিত ও প্রক্রিয়াধীন' : 'Confirmed & Processing',
      count: upcomingProcessingOrders.length,
      amount: upcomingProcessingAmount,
      pct: Math.round((upcomingProcessingOrders.length / pipelineTotalCount) * 100),
      barColor: OVERVIEW_PALETTE.tealMid,
    },
    {
      step: isBn ? '০৩' : '03',
      title: isBn ? 'কুরিয়ারে ট্রানজিট' : 'In Courier Transit',
      count: upcomingShippedOrders.length,
      amount: upcomingShippedAmount,
      pct: Math.round((upcomingShippedOrders.length / pipelineTotalCount) * 100),
      barColor: OVERVIEW_PALETTE.slate,
    },
    {
      step: isBn ? '০৪' : '04',
      title: isBn ? 'ডেলিভার্ড সম্পন্ন' : 'Delivered Complete',
      count: deliveredOrders.length,
      amount: totalMoneyReceived,
      pct: Math.round((deliveredOrders.length / pipelineTotalCount) * 100),
      barColor: OVERVIEW_PALETTE.teal,
    },
  ];

  // Financial Comparison Chart Data
  const financialComparisonData = [
    {
      id: 'gross',
      label: isBn ? 'মোট বিক্রয়' : 'Gross Sales',
      value: Math.max(0, finSalesSummary.grossSales),
      color: OVERVIEW_PALETTE.teal,
    },
    {
      id: 'net-product',
      label: isBn ? 'নিট পণ্য' : 'Net Product',
      value: Math.max(0, finSalesSummary.netProductSales),
      color: OVERVIEW_PALETTE.tealMid,
    },
    {
      id: 'received',
      label: isBn ? 'প্রাপ্ত নগদ' : 'Cash In',
      value: Math.max(0, totalMoneyReceived),
      color: OVERVIEW_PALETTE.tealDark,
    },
    {
      id: 'pipeline',
      label: isBn ? 'পাইপলাইন' : 'Pipeline',
      value: Math.max(0, upcomingTotalAmount),
      color: OVERVIEW_PALETTE.marigold,
    },
    {
      id: 'expenses',
      label: isBn ? 'মোট খরচ' : 'Expenses',
      value: Math.max(0, totalAllExpenses),
      color: OVERVIEW_PALETTE.slate,
    },
    {
      id: 'net-profit',
      label: isBn ? 'প্রকৃত লাভ' : 'Net Profit',
      value: totalNetRevenue,
      color: OVERVIEW_PALETTE.marigoldDark,
    },
  ];

  // B4: Order Status Donut Data — Cancelled ('বাতিল') & Returned ('ফেরত') cleanly separated!
  const orderStatusDonutData = useMemo(() => {
    let pending = 0;
    let processing = 0;
    let inTransit = 0;
    let delivered = 0;
    let hold = 0;
    let cancelled = 0;
    let returned = 0;
    let spam = 0;
    let failedDelivery = 0;

    finFilteredOrders.forEach((o) => {
      const b = getCanonicalOrderBucket(o);
      if (b === 'pending' || b === 'follow_up') pending += 1;
      else if (b === 'confirmed' || b === 'processing' || b === 'ready_to_ship') processing += 1;
      else if (b === 'in_transit') inTransit += 1;
      else if (b === 'delivered') delivered += 1;
      else if (b === 'hold') hold += 1;
      else if (b === 'cancelled') cancelled += 1;
      else if (b === 'returned') returned += 1;
      else if (b === 'spam') spam += 1;
      else if (b === 'failed_delivery') failedDelivery += 1;
    });

    const slices = [
      {
        label: isBn ? 'অপেক্ষমাণ' : 'Pending',
        value: pending,
        color: OVERVIEW_PALETTE.marigold,
      },
      {
        label: isBn ? 'নিশ্চিত ও প্রক্রিয়াধীন' : 'Confirmed & Processing',
        value: processing,
        color: OVERVIEW_PALETTE.tealMid,
      },
      {
        label: isBn ? 'ট্রানজিটে' : 'In Transit',
        value: inTransit,
        color: OVERVIEW_PALETTE.slate,
      },
      {
        label: isBn ? 'ডেলিভার্ড' : 'Delivered',
        value: delivered,
        color: OVERVIEW_PALETTE.teal,
      },
      {
        label: isBn ? 'বাতিল' : 'Cancelled',
        value: cancelled,
        color: '#DC2626',
      },
      {
        label: isBn ? 'ফেরত' : 'Returned',
        value: returned,
        color: OVERVIEW_PALETTE.marigoldDark,
      },
      {
        label: isBn ? 'স্প্যাম' : 'Spam',
        value: spam,
        color: '#7C3AED',
      },
      {
        label: isBn ? 'ডেলিভারি ব্যর্থ' : 'Failed Delivery',
        value: failedDelivery,
        color: '#64748B',
      },
    ];

    if (hold > 0) {
      slices.splice(3, 0, {
        label: isBn ? 'হোল্ড' : 'On Hold',
        value: hold,
        color: '#6366F1',
      });
    }

    return slices;
  }, [finFilteredOrders, isBn]);

  // Save Delivery Expense Handler
  const handleSaveDeliveryExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryFormData.title.trim()) {
      setModalError(isBn ? 'খরচের শিরোনাম লিখুন।' : 'Please enter a descriptive title for this expense.');
      return;
    }
    const amountNum = parseFloat(deliveryFormData.amount);
    if (isNaN(amountNum) || amountNum <= 0) {
      setModalError(isBn ? 'সঠিক খরচের পরিমাণ লিখুন।' : 'Please enter a valid expense amount.');
      return;
    }

    if (onAddExpense) {
      const newExp: ExpenseRecord = {
        id: `EXP-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        category: 'delivery',
        title: deliveryFormData.title.trim(),
        amount: amountNum,
        date: deliveryFormData.date,
        courier: deliveryFormData.courier.trim(),
        location: deliveryFormData.location.trim(),
        orderId: deliveryFormData.orderId.trim(),
        note: deliveryFormData.note.trim(),
        paymentMethod: deliveryFormData.paymentMethod,
        recordedBy: currentStaff?.name || (currentRole === 'super_admin' ? 'Sadik (Super Admin)' : 'Admin Staff'),
        recordedByRole: currentStaff?.role || currentRole,
        createdAt: new Date().toISOString(),
      };
      onAddExpense(newExp);
    }

    setModalError(null);
    setIsDeliveryModalOpen(false);
    setDeliveryFormData({
      title: '',
      amount: '',
      date: new Date().toISOString().split('T')[0],
      courier: 'Steadfast Courier',
      location: 'Inside Dhaka',
      orderId: '',
      note: '',
      paymentMethod: 'Cash',
    });
  };

  // ============================================================================
  // Official Receipt PNG Canvas Generation (Preserved 100% Working)
  // ============================================================================
  const drawRoundRect = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    fill?: string,
    stroke?: string
  ) => {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  };

  const drawCurvedSealText = (
    ctx: CanvasRenderingContext2D,
    text: string,
    cx: number,
    cy: number,
    radius: number,
    startAngle: number,
    angleStep: number
  ) => {
    ctx.save();
    ctx.font = 'bold 10px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#0F766E';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const angle = startAngle + i * angleStep;
      ctx.save();
      ctx.translate(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
      ctx.rotate(angle + Math.PI / 2);
      ctx.fillText(char, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  };

  const drawSadikSignature = (ctx: CanvasRenderingContext2D, centerX: number, centerY: number) => {
    ctx.save();
    ctx.strokeStyle = '#0F766E';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(centerX - 48, centerY + 8);
    ctx.bezierCurveTo(centerX - 56, centerY + 4, centerX - 62, centerY - 8, centerX - 56, centerY - 18);
    ctx.bezierCurveTo(centerX - 50, centerY - 28, centerX - 38, centerY - 28, centerX - 36, centerY - 16);
    ctx.bezierCurveTo(centerX - 34, centerY - 6, centerX - 50, centerY + 6, centerX - 40, centerY + 12);
    ctx.bezierCurveTo(centerX - 32, centerY + 15, centerX - 24, centerY + 8, centerX - 26, centerY - 2);
    ctx.stroke();

    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(centerX - 26, centerY - 2);
    ctx.bezierCurveTo(centerX - 22, centerY - 8, centerX - 12, centerY - 8, centerX - 12, centerY);
    ctx.bezierCurveTo(centerX - 12, centerY + 8, centerX - 24, centerY + 8, centerX - 18, centerY + 10);
    ctx.bezierCurveTo(centerX - 14, centerY + 12, centerX - 8, centerY + 8, centerX - 6, centerY + 2);
    ctx.stroke();

    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(centerX - 6, centerY + 2);
    ctx.bezierCurveTo(centerX - 4, centerY - 6, centerX + 4, centerY - 6, centerX + 6, centerY);
    ctx.bezierCurveTo(centerX + 8, centerY + 6, centerX - 2, centerY + 8, centerX + 6, centerY + 9);
    ctx.bezierCurveTo(centerX + 8, centerY + 9, centerX + 9, centerY + 2, centerX + 11, centerY - 22);
    ctx.bezierCurveTo(centerX + 12, centerY - 30, centerX + 16, centerY - 28, centerX + 15, centerY - 20);
    ctx.lineTo(centerX + 15, centerY + 9);
    ctx.bezierCurveTo(centerX + 15, centerY + 12, centerX + 20, centerY + 11, centerX + 22, centerY + 5);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(centerX + 22, centerY + 5);
    ctx.bezierCurveTo(centerX + 25, centerY - 3, centerX + 28, centerY - 5, centerX + 30, centerY);
    ctx.lineTo(centerX + 30, centerY + 9);
    ctx.bezierCurveTo(centerX + 30, centerY + 12, centerX + 34, centerY + 12, centerX + 37, centerY + 6);
    ctx.stroke();

    ctx.beginPath();
    ctx.fillStyle = '#0F766E';
    ctx.arc(centerX + 31, centerY - 13, 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(centerX + 37, centerY + 6);
    ctx.bezierCurveTo(centerX + 40, centerY - 4, centerX + 44, centerY - 20, centerX + 47, centerY - 26);
    ctx.bezierCurveTo(centerX + 49, centerY - 32, centerX + 53, centerY - 30, centerX + 52, centerY - 20);
    ctx.lineTo(centerX + 49, centerY + 9);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(centerX + 49, centerY);
    ctx.bezierCurveTo(centerX + 54, centerY - 5, centerX + 60, centerY - 2, centerX + 56, centerY + 4);
    ctx.bezierCurveTo(centerX + 54, centerY + 8, centerX + 62, centerY + 11, centerX + 70, centerY + 12);
    ctx.stroke();

    ctx.beginPath();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#115E59';
    ctx.moveTo(centerX + 70, centerY + 12);
    ctx.bezierCurveTo(centerX + 84, centerY + 14, centerX + 95, centerY + 6, centerX + 90, centerY - 4);
    ctx.bezierCurveTo(centerX + 84, centerY - 14, centerX + 65, centerY - 2, centerX + 30, centerY + 16);
    ctx.bezierCurveTo(centerX - 2, centerY + 25, centerX - 42, centerY + 24, centerX - 75, centerY + 19);
    ctx.bezierCurveTo(centerX - 82, centerY + 18, centerX - 88, centerY + 15, centerX - 84, centerY + 12);
    ctx.bezierCurveTo(centerX - 80, centerY + 9, centerX - 60, centerY + 13, centerX - 30, centerY + 18);
    ctx.bezierCurveTo(centerX + 15, centerY + 22, centerX + 60, centerY + 19, centerX + 92, centerY + 16);
    ctx.stroke();

    ctx.beginPath();
    ctx.fillStyle = '#115E59';
    ctx.arc(centerX + 99, centerY + 16, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  };

  const drawBlackKenaXLogo = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number) => {
    ctx.save();
    ctx.strokeStyle = '#FFFFFF';
    ctx.fillStyle = '#FFFFFF';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const cartStartX = x + 92;
    const cartStartY = y + 10;
    ctx.beginPath();
    ctx.moveTo(cartStartX - 16, cartStartY + 3);
    ctx.lineTo(cartStartX - 4, cartStartY + 3);
    ctx.moveTo(cartStartX - 22, cartStartY + 8);
    ctx.lineTo(cartStartX - 6, cartStartY + 8);
    ctx.moveTo(cartStartX - 17, cartStartY + 13);
    ctx.lineTo(cartStartX - 4, cartStartY + 13);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cartStartX, cartStartY);
    ctx.lineTo(cartStartX + 6, cartStartY);
    ctx.lineTo(cartStartX + 12, cartStartY + 13);
    ctx.lineTo(cartStartX + 34, cartStartY + 13);
    ctx.lineTo(cartStartX + 38, cartStartY + 3);
    ctx.lineTo(cartStartX + 9, cartStartY + 3);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cartStartX + 15, cartStartY + 18, 2.4, 0, Math.PI * 2);
    ctx.arc(cartStartX + 31, cartStartY + 18, 2.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '900 36px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Kena', x + 24, y + 54);

    const xPos = x + 118;
    ctx.fillStyle = '#F2A007';
    ctx.fillText('X', xPos, y + 54);

    ctx.font = '900 13px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText('BD', x + w / 2, y + 70);

    ctx.strokeStyle = '#F2A007';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + w / 2 - 40, y + 66);
    ctx.lineTo(x + w / 2 - 16, y + 66);
    ctx.moveTo(x + w / 2 + 16, y + 66);
    ctx.lineTo(x + w / 2 + 40, y + 66);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.restore();
  };

  const drawProceduralSeal = (ctx: CanvasRenderingContext2D, cx: number, cy: number) => {
    ctx.save();
    ctx.strokeStyle = '#0F766E';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 76, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, 71, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, 54, 0, Math.PI * 2);
    ctx.stroke();

    drawCurvedSealText(ctx, '★ KENAX BD OFFICIAL SEAL ★', cx, cy, 62, -Math.PI * 0.85, 0.12);

    ctx.font = '900 13px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#0F766E';
    ctx.textAlign = 'center';
    ctx.fillText('KenaX BD', cx, cy - 24);

    ctx.font = '700 8px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#B46900';
    ctx.fillText('SMART SHOPPING', cx, cy - 14);

    drawSadikSignature(ctx, cx, cy + 12);

    ctx.font = 'bold 8px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#0F766E';
    ctx.textAlign = 'center';
    ctx.fillText('★ AUTHORIZED & VERIFIED ★', cx, cy + 42);

    ctx.restore();
  };

  const handleDownloadOverviewReceipt = async () => {
    setIsGeneratingReceipt(true);
    try {
      const canvas = document.createElement('canvas');
      const width = 1200;
      const height = 1750;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const receiptPeriodEn = getDashboardDateRangeLabel(dateRange, false).toUpperCase();

      const [logoImg, sealImg] = await Promise.all([
        new Promise<HTMLImageElement | null>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = '/kenax-logo.svg';
        }),
        new Promise<HTMLImageElement | null>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = '/kenax-seal.svg';
        }),
      ]);

      ctx.fillStyle = '#FFF9EC';
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = '#EAE0C8';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, width - 8, height - 8);

      drawRoundRect(ctx, 40, 40, width - 80, 210, 24, '#0F766E');

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 23px system-ui, -apple-system, sans-serif';
      ctx.fillText('FINANCIAL PERFORMANCE & REVENUE STATEMENT', 65, 110);

      ctx.fillStyle = '#F2A007';
      ctx.font = 'bold 15px system-ui, -apple-system, sans-serif';
      ctx.fillText(`OFFICIAL BALANCE & PROFIT STATEMENT (${receiptPeriodEn})`, 65, 142);

      ctx.fillStyle = '#E6F4F1';
      ctx.font = '13px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `Generated On: ${new Date().toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })} | Period: ${receiptPeriodEn} | Signatory: Sadik`,
        65,
        175
      );

      const targetHeight = 88;
      const naturalAspect =
        logoImg && logoImg.naturalWidth && logoImg.naturalHeight
          ? logoImg.naturalWidth / logoImg.naturalHeight
          : 250 / 105;
      const targetWidth = targetHeight * naturalAspect;
      const logoX = width - targetWidth - 65;
      const logoY = 105 - targetHeight / 2;

      if (logoImg) {
        try {
          ctx.drawImage(logoImg, logoX, logoY, targetWidth, targetHeight);
        } catch {
          drawBlackKenaXLogo(ctx, logoX, logoY, targetWidth);
        }
      } else {
        drawBlackKenaXLogo(ctx, logoX, logoY, targetWidth);
      }

      let startY = 280;
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(`1. ACTUAL REVENUE, COSTS & NET PROFIT (${receiptPeriodEn})`, 40, startY);
      startY += 20;

      // Row 1
      drawRoundRect(ctx, 40, startY, 540, 115, 16, '#FFFFFF', '#EAE0C8');
      ctx.fillStyle = '#0F766E';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText('MONEY RECEIVED (DELIVERED ORDERS CASH)', 65, startY + 36);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 32px system-ui, -apple-system, sans-serif';
      ctx.fillText(`৳${totalMoneyReceived.toLocaleString('en-BD')}`, 65, startY + 76);
      ctx.fillStyle = '#64748B';
      ctx.font = '12px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `${deliveredOrders.length} Delivered Orders • Today: ৳${todayMoneyReceived.toLocaleString('en-BD')}`,
        65,
        startY + 98
      );

      drawRoundRect(ctx, 620, startY, 540, 115, 16, '#FFFFFF', '#EAE0C8');
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText('PRODUCT COSTS (SUPPLIER / WHOLESALE SOURCING)', 645, startY + 36);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 32px system-ui, -apple-system, sans-serif';
      ctx.fillText(`৳${totalDeliveredCost.toLocaleString('en-BD')}`, 645, startY + 76);
      ctx.fillStyle = '#64748B';
      ctx.font = '12px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `Sourcing Cost of Delivered Goods • Today: ৳${todayDeliveredCost.toLocaleString('en-BD')}`,
        645,
        startY + 98
      );

      startY += 130;

      // Row 2
      drawRoundRect(ctx, 40, startY, 540, 115, 16, '#FFFFFF', '#EAE0C8');
      ctx.fillStyle = '#0F766E';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText('PRODUCT PROFIT (GROSS PRODUCT MARGIN)', 65, startY + 36);
      ctx.fillStyle = '#0F766E';
      ctx.font = 'bold 32px system-ui, -apple-system, sans-serif';
      ctx.fillText(`৳${totalProductProfit.toLocaleString('en-BD')}`, 65, startY + 76);
      ctx.fillStyle = '#64748B';
      ctx.font = '12px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `Margin: ${productProfitMarginPercent}% • Sales: ৳${totalDeliveredProductSales.toLocaleString('en-BD')}`,
        65,
        startY + 98
      );

      drawRoundRect(ctx, 620, startY, 540, 115, 16, '#FFFFFF', '#EAE0C8');
      ctx.fillStyle = '#B46900';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText('TOTAL OPERATING & COURIER EXPENSES', 645, startY + 36);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 32px system-ui, -apple-system, sans-serif';
      ctx.fillText(`৳${totalAllExpenses.toLocaleString('en-BD')}`, 645, startY + 76);
      ctx.fillStyle = '#64748B';
      ctx.font = '12px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `Courier Cost: ৳${totalDeliveryExpenses.toLocaleString('en-BD')} | Others: ৳${totalOtherExpenses.toLocaleString('en-BD')}`,
        645,
        startY + 98
      );

      startY += 130;

      // Row 3
      drawRoundRect(ctx, 40, startY, 540, 115, 16, '#FFFFFF', '#EAE0C8');
      ctx.fillStyle = '#0F766E';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText('VERIFIED ADVANCE DELIVERY CHARGES', 65, startY + 36);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 32px system-ui, -apple-system, sans-serif';
      ctx.fillText(`৳${totalVerifiedDeliveryAdvance.toLocaleString('en-BD')}`, 65, startY + 76);
      ctx.fillStyle = '#64748B';
      ctx.font = '12px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `${verifiedAdvanceOrders.length} Approved • Pending: ৳${totalPendingDeliveryAdvance.toLocaleString('en-BD')}`,
        65,
        startY + 98
      );

      drawRoundRect(ctx, 620, startY, 540, 115, 16, '#FFFFFF', '#EAE0C8');
      ctx.fillStyle = '#0F766E';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText('OTHER BUSINESS INCOME (NON-ORDER)', 645, startY + 36);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 32px system-ui, -apple-system, sans-serif';
      ctx.fillText(`৳${totalOtherProfits.toLocaleString('en-BD')}`, 645, startY + 76);
      ctx.fillStyle = '#64748B';
      ctx.font = '12px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `${finFilteredOtherProfits.length} Entries • Today Added: ৳${todayOtherProfits.toLocaleString('en-BD')}`,
        645,
        startY + 98
      );

      startY += 130;

      // Row 4: Actual Net Profit vs Pipeline Forecast
      drawRoundRect(ctx, 40, startY, 540, 130, 18, '#0F766E', '#115E59');
      ctx.fillStyle = '#F2A007';
      ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
      ctx.fillText('★ ACTUAL NET PROFIT (REALIZED FROM DELIVERED) ★', 65, startY + 36);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 38px system-ui, -apple-system, sans-serif';
      ctx.fillText(`৳${totalNetRevenue.toLocaleString('en-BD')}`, 65, startY + 80);
      ctx.fillStyle = '#E6F4F1';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `Received (৳${totalMoneyReceived.toLocaleString('en-BD')}) + Other (৳${totalOtherProfits.toLocaleString('en-BD')}) - Costs - Expenses`,
        65,
        startY + 110
      );

      drawRoundRect(ctx, 620, startY, 540, 130, 18, '#FFF6DF', '#F2A007');
      ctx.fillStyle = '#B46900';
      ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
      ctx.fillText('PIPELINE FORECAST (IN PROGRESS — NOT YET REALIZED)', 645, startY + 36);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 38px system-ui, -apple-system, sans-serif';
      ctx.fillText(`৳${upcomingTotalAmount.toLocaleString('en-BD')}`, 645, startY + 80);
      ctx.fillStyle = '#334155';
      ctx.font = '13px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `${upcomingOrders.length} Active Orders • Est. Profit: ৳${upcomingExpectedProfit.toLocaleString('en-BD')}`,
        645,
        startY + 110
      );

      // Section 2
      startY += 170;
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(`2. ${receiptPeriodEn} HIGHLIGHTS & ORDER FULFILLMENT SUMMARY`, 40, startY);
      startY += 20;

      drawRoundRect(ctx, 40, startY, 540, 200, 18, '#FFFFFF', '#EAE0C8');
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 17px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${receiptPeriodEn} Financial Summary`, 65, startY + 38);
      ctx.fillStyle = '#334155';
      ctx.font = '14px system-ui, -apple-system, sans-serif';
      ctx.fillText(`• Gross Sales: ৳${finSalesSummary.grossSales.toLocaleString('en-BD')}`, 65, startY + 72);
      ctx.fillText(`• Net Product Sales: ৳${finSalesSummary.netProductSales.toLocaleString('en-BD')}`, 65, startY + 102);
      ctx.fillText(`• Money Received (Delivered): ৳${totalMoneyReceived.toLocaleString('en-BD')}`, 65, startY + 132);
      ctx.fillText(`• Operating Expenses: ৳${totalAllExpenses.toLocaleString('en-BD')}`, 65, startY + 162);
      ctx.fillStyle = '#0F766E';
      ctx.font = 'bold 15px system-ui, -apple-system, sans-serif';
      ctx.fillText(`★ Actual Net Profit: ৳${totalNetRevenue.toLocaleString('en-BD')}`, 65, startY + 188);

      drawRoundRect(ctx, 620, startY, 540, 200, 18, '#FFFFFF', '#EAE0C8');
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 17px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${receiptPeriodEn} Order Status & Pipeline`, 645, startY + 38);
      ctx.fillStyle = '#334155';
      ctx.font = '14px system-ui, -apple-system, sans-serif';
      ctx.fillText(`• Total Orders: ${finFilteredOrders.length} orders`, 645, startY + 72);
      ctx.fillText(`• Delivered Orders: ${deliveredOrders.length} orders (Realized)`, 645, startY + 102);
      ctx.fillText(
        `• Active Pipeline: ${upcomingOrders.length} orders (৳${upcomingTotalAmount.toLocaleString('en-BD')})`,
        645,
        startY + 132
      );
      ctx.fillText(`• Avg Order Value: ৳${averageOrderValue.toLocaleString('en-BD')}`, 645, startY + 162);
      ctx.fillStyle = '#B46900';
      ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `• Customer Delivery Fees Collected: ৳${totalDeliveredDeliveryChargesCollected.toLocaleString('en-BD')}`,
        645,
        startY + 188
      );

      // Section 3: Certification
      startY += 235;
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
      ctx.fillText('3. OFFICIAL AUTHORIZATION & EXECUTIVE CERTIFICATION', 40, startY);
      startY += 20;
      drawRoundRect(ctx, 40, startY, 1120, 240, 20, '#FFFFFF', '#EAE0C8');

      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
      ctx.fillText('Official Financial Statement Certification', 70, startY + 40);
      ctx.fillStyle = '#475569';
      ctx.font = '14px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `This document is an authorized, verified Financial Performance & Revenue Statement of KenaX BD (${receiptPeriodEn}).`,
        70,
        startY + 70
      );
      ctx.fillText(
        'Includes real-time synchronized cash receipts, logistics costs, and Other Income reconciliation.',
        70,
        startY + 94
      );

      drawRoundRect(ctx, 70, startY + 115, 520, 44, 10, '#FFF9EC', '#EAE0C8');
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 12px monospace';
      const reportHash = `KENAX-OVERVIEW-${dateRange.preset.toUpperCase()}-${Date.now().toString(36).toUpperCase()}-${Math.random()
        .toString(36)
        .substring(2, 7)
        .toUpperCase()}`;
      ctx.fillText(`VERIFICATION HASH: ${reportHash}`, 85, startY + 142);

      drawRoundRect(ctx, 70, startY + 172, 240, 36, 10, '#E6F4F1', '#0F766E');
      ctx.fillStyle = '#0F766E';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText('✓ AUDITED & VERIFIED', 85, startY + 195);

      const sealSize = 168;
      const sealX = 860;
      const sealY = startY + 10;
      const sealCenterX = sealX + sealSize / 2;

      if (sealImg) {
        try {
          ctx.save();
          ctx.globalAlpha = 0.98;
          ctx.drawImage(sealImg, sealX, sealY, sealSize, sealSize);
          ctx.restore();
        } catch {
          drawProceduralSeal(ctx, sealCenterX, sealY + sealSize / 2);
        }
      } else {
        drawProceduralSeal(ctx, sealCenterX, sealY + sealSize / 2);
      }

      ctx.beginPath();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.6;
      ctx.moveTo(sealCenterX - 85, startY + 190);
      ctx.lineTo(sealCenterX + 85, startY + 190);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText('Authorized Signature: Sadik', sealCenterX, startY + 208);
      ctx.fillStyle = '#64748B';
      ctx.font = '11px system-ui, -apple-system, sans-serif';
      ctx.fillText('KenaX BD Executive Authority', sealCenterX, startY + 224);
      ctx.textAlign = 'left';

      startY += 265;
      drawRoundRect(ctx, 40, startY, 1120, 56, 14, '#0F766E');
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `KENAX BD E-COMMERCE PLATFORM • FINANCIAL OVERVIEW RECEIPT (${receiptPeriodEn})`,
        65,
        startY + 34
      );
      ctx.fillStyle = '#F2A007';
      ctx.fillText('OFFICIAL EXECUTIVE DOCUMENT', width - 310, startY + 34);

      const imageURI = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `KenaxBD_Financial_Receipt_${dateRange.preset}_${new Date().toISOString().split('T')[0]}.png`;
      link.href = imageURI;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Error downloading overview receipt:', err);
    } finally {
      setIsGeneratingReceipt(false);
    }
  };

  // Live payment ratio helper (consistent Bangla)
  const paymentShareStats = useMemo(() => {
    const totalOrd = finFilteredOrders.length;
    const mobileWalletCount = finFilteredOrders.filter((o) => {
      const pm = (o.paymentMethod || '').toLowerCase();
      return pm.includes('bkash') || pm.includes('nagad') || pm.includes('rocket') || pm.includes('upay');
    }).length;
    const walletPct = totalOrd > 0 ? Math.round((mobileWalletCount / totalOrd) * 100) : 0;
    const codPct = totalOrd > 0 ? 100 - walletPct : 0;
    return { totalOrd, walletPct, codPct };
  }, [finFilteredOrders]);

  const grossDeliveryDiff = Math.max(0, finSalesSummary.deliveryCollected || 0);
  const grossDiscountDiff = Math.max(0, finSalesSummary.discountsGiven || 0);

  // D7: Loading skeleton before initial data hydration (prevents flashing "৳০")
  if (isInitialLoading && orders.length === 0 && products.length === 0) {
    return (
      <div
        data-testid="dashboard-loading-skeleton"
        className="w-full max-w-full rounded-2xl bg-[#FFF9EC] dark:bg-slate-950/70 border border-[#EAE0C8] dark:border-slate-800 p-3 sm:p-5 lg:p-6 space-y-5 animate-pulse"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EAE0C8] dark:border-slate-800">
          <div className="h-10 w-80 max-w-full rounded-xl bg-[#EAE0C8]/70 dark:bg-slate-800" />
          <div className="flex items-center gap-2">
            <div className="h-9 w-28 rounded-xl bg-[#EAE0C8]/70 dark:bg-slate-800" />
            <div className="h-9 w-32 rounded-xl bg-[#EAE0C8]/70 dark:bg-slate-800" />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-16 rounded-xl bg-white/80 dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 p-3 space-y-2"
            >
              <div className="h-3 w-20 rounded bg-[#EAE0C8]/70 dark:bg-slate-800" />
              <div className="h-5 w-16 rounded bg-[#EAE0C8] dark:bg-slate-700" />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-32 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 p-5 space-y-3"
            >
              <div className="h-3.5 w-24 rounded bg-[#EAE0C8]/80 dark:bg-slate-800" />
              <div className="h-8 w-32 rounded bg-[#EAE0C8] dark:bg-slate-700" />
              <div className="h-3 w-28 rounded bg-[#EAE0C8]/60 dark:bg-slate-800" />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-72 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800" />
          <div className="h-72 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800" />
        </div>
      </div>
    );
  }

  const dateFilterOptions: { id: DashboardDateRangePreset; labelBn: string; labelEn: string }[] = [
    { id: 'today', labelBn: 'আজ', labelEn: 'Today' },
    { id: 'yesterday', labelBn: 'গতকাল', labelEn: 'Yesterday' },
    { id: '7d', labelBn: 'বিগত ৭ দিন', labelEn: 'Last 7 Days' },
    { id: '30d', labelBn: 'বিগত ৩০ দিন', labelEn: 'Last 30 Days' },
    { id: 'month', labelBn: 'চলতি মাস', labelEn: 'This Month' },
    { id: 'all', labelBn: 'সব দিন', labelEn: 'All Days' },
    { id: 'custom', labelBn: 'কাস্টম', labelEn: 'Custom' },
  ];

  const handleTriggerPendingOrders = () => {
    if (onOpenPendingOrders) onOpenPendingOrders();
    else onSelectTab('orders');
  };

  const handleTriggerLowStock = () => {
    if (onOpenLowStockInventory) onOpenLowStockInventory();
    else onSelectTab('inventory');
  };

  const handleTriggerCreateOrder = () => {
    if (onOpenCreateOrder) onOpenCreateOrder();
    else onSelectTab('orders');
  };

  const visibleHeroKpiCount =
    (perms.canViewFinancials ? 1 : 0) +
    (perms.canViewOrders ? 1 : 0) +
    (perms.canViewPayments && perms.canViewFinancials ? 1 : 0) +
    (perms.canViewCustomers ? 1 : 0);

  const heroGridColsClass =
    visibleHeroKpiCount <= 1
      ? 'grid-cols-1'
      : visibleHeroKpiCount === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : visibleHeroKpiCount === 3
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
      : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4';

  const visibleChartsCount =
    (perms.canViewFinancials ? 1 : 0) + (perms.canViewOrders ? 1 : 0);

  return (
    <div className="w-full max-w-full overflow-x-hidden rounded-2xl bg-[#FFF9EC] dark:bg-slate-950/70 border border-[#EAE0C8] dark:border-slate-800 p-3 sm:p-5 lg:p-6 space-y-5">
      {/* Moderator Personal Performance Banner */}
      {(isModeratorRole || currentStaff?.role === 'moderator') && (
        <div className="p-4 sm:p-5 rounded-2xl bg-[#0F766E] text-white space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/15">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#F2A007] shrink-0" />
                <h2 className="text-base font-bold truncate">
                  {isBn ? 'মডারেটর কার্যক্রম সংক্ষিপ্তসার' : 'Moderator Performance Summary'}
                </h2>
              </div>
              <p className="text-xs text-teal-100 mt-0.5 truncate">
                {isBn ? 'স্টাফ আইডি:' : 'Staff ID:'}{' '}
                <span className="font-mono font-bold text-white">{currentStaff?.id || 'MOD-ACTIVE'}</span>
                <span className="mx-1.5 opacity-60">·</span>
                <span>{currentStaff?.name || (isBn ? 'মডারেটর' : 'Moderator')}</span>
              </p>
            </div>
            <span className="self-start sm:self-auto px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white/10 text-[#FFF9EC] border border-white/15 shrink-0">
              {isBn ? 'ব্যক্তিগত রেকর্ড' : 'Personal View'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
            <div className="p-3 rounded-xl bg-white/10 border border-white/10">
              <span className="text-[11px] font-medium text-teal-100 block">
                {isBn ? 'অনুমোদিত অর্ডার' : 'Approved Orders'}
              </span>
              <p className="text-xl font-extrabold text-white mt-1">
                {formatDashboardNumber(myApprovedOrders.length, isBn)}
              </p>
            </div>
            {perms.canViewFinancials && (
              <div className="p-3 rounded-xl bg-white/10 border border-white/10">
                <span className="text-[11px] font-medium text-teal-100 block">
                  {isBn ? 'অনুমোদিত বিক্রয়' : 'Approved Sales'}
                </span>
                <p className="text-xl font-extrabold text-[#F2A007] mt-1">
                  {formatDashboardTaka(myApprovedRevenue, isBn)}
                </p>
              </div>
            )}
            <div className="p-3 rounded-xl bg-white/10 border border-white/10">
              <span className="text-[11px] font-medium text-teal-100 block">
                {isBn ? 'বাতিল অর্ডার' : 'Cancelled Orders'}
              </span>
              <p className="text-xl font-extrabold text-white mt-1">
                {formatDashboardNumber(myRejectedOrders.length, isBn)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-white/10 border border-white/10">
              <span className="text-[11px] font-medium text-teal-100 block">
                {isBn ? 'মোট পরিচালিত' : 'Total Handled'}
              </span>
              <p className="text-xl font-extrabold text-white mt-1">
                {formatDashboardNumber(myModeratorOrders.length, isBn)}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          1. PART C TOP TOOLBAR — Single Global Date Range, Quick Action Pills, Toggle & Live Clock
         ===================================================================== */}
      <div
        data-testid="dashboard-top-toolbar"
        className="flex flex-col gap-3 pb-4 border-b border-[#EAE0C8] dark:border-slate-800"
      >
        {/* Row 1: Global Date Selector + Quick Pills + Test Toggle + Timestamp */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
          {/* Left: Global Date Filter Pills */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="max-w-full overflow-x-auto scrollbar-none">
              <div className="inline-flex items-center p-1 bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 whitespace-nowrap">
                {dateFilterOptions.map((tf) => {
                  const active = dateRange.preset === tf.id;
                  return (
                    <button
                      key={tf.id}
                      type="button"
                      onClick={() =>
                        setDateRange((prev) => ({
                          ...prev,
                          preset: tf.id,
                        }))
                      }
                      className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#0F766E] text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-[#FFF9EC] dark:hover:bg-slate-800'
                      }`}
                    >
                      {isBn ? tf.labelBn : tf.labelEn}
                    </button>
                  );
                })}
              </div>
            </div>

            {dateRange.preset === 'custom' && (
              <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs">
                <Calendar className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                <input
                  type="date"
                  aria-label={isBn ? 'শুরুর তারিখ' : 'Start Date'}
                  value={dateRange.startDate || ''}
                  onChange={(e) =>
                    setDateRange((prev) => ({ ...prev, startDate: e.target.value }))
                  }
                  className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none"
                />
                <span className="text-slate-400">→</span>
                <input
                  type="date"
                  aria-label={isBn ? 'শেষ তারিখ' : 'End Date'}
                  value={dateRange.endDate || ''}
                  onChange={(e) =>
                    setDateRange((prev) => ({ ...prev, endDate: e.target.value }))
                  }
                  className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Mobile Tidy Action Row: ONE primary action + ONE "⋯" overflow menu */}
          <div className="flex md:hidden items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {perms.canCreateOrders ? (
                <button
                  type="button"
                  onClick={handleTriggerCreateOrder}
                  className="flex-1 min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>{isBn ? 'অর্ডার তৈরি' : 'Create Order'}</span>
                </button>
              ) : perms.canViewFinancials ? (
                <button
                  type="button"
                  onClick={handleDownloadOverviewReceipt}
                  disabled={isGeneratingReceipt}
                  className="flex-1 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>{isBn ? 'রসিদ ডাউনলোড' : 'Download Receipt'}</span>
                </button>
              ) : null}
            </div>

            <MobileActionOverflowMenu
              testId="overview-mobile-overflow"
              ariaLabel={isBn ? 'ড্যাশবোর্ডের আরও অ্যাকশন' : 'More dashboard actions'}
              sheetTitle={isBn ? 'ড্যাশবোর্ড অ্যাকশন' : 'Dashboard Actions'}
              items={([
                ...(perms.canViewInventory || perms.canViewProducts
                  ? [
                      {
                        id: 'low-stock',
                        label: isBn ? 'কম স্টক পণ্য দেখুন' : 'Low Stock Products',
                        icon: <Package className="w-4 h-4 text-amber-600" />,
                        badge: formatDashboardNumber(lowStockProducts.length, isBn),
                        tone: lowStockProducts.length > 0 ? ('amber' as const) : ('default' as const),
                        onClick: handleTriggerLowStock,
                      },
                    ]
                  : []),
                ...(perms.canViewFinancials
                  ? [
                      {
                        id: 'cash-balance',
                        label: `${isBn ? 'হাতে নগদ' : 'Cash Balance'}: ${formatDashboardTaka(totalMoneyReceived, isBn)}`,
                        icon: <Wallet className="w-4 h-4 text-[#0F766E]" />,
                        tone: 'primary' as const,
                        onClick: () => onSelectTab('payments'),
                      },
                    ]
                  : []),
                {
                  id: 'exclude-test',
                  label: isBn ? 'টেস্ট অর্ডার বাদে দেখুন' : 'Exclude Test Orders',
                  icon: <Filter className="w-4 h-4 text-amber-600" />,
                  active: excludeTestOrders,
                  badge:
                    detectedTestOrdersCount > 0
                      ? formatDashboardNumber(detectedTestOrdersCount, isBn)
                      : undefined,
                  onClick: () => setExcludeTestOrders((prev) => !prev),
                },
                ...(perms.canViewFinancials
                  ? [
                      {
                        id: 'download-receipt',
                        label: isGeneratingReceipt
                          ? isBn
                            ? 'রসিদ তৈরি হচ্ছে...'
                            : 'Generating Receipt...'
                          : isBn
                          ? 'রসিদ ডাউনলোড'
                          : 'Download Receipt',
                        icon: <Download className="w-4 h-4 text-[#0F766E]" />,
                        disabled: isGeneratingReceipt,
                        onClick: handleDownloadOverviewReceipt,
                      },
                      {
                        id: 'view-receipt',
                        label: isBn ? 'রসিদ প্রিভিউ দেখুন' : 'View Receipt',
                        icon: <Receipt className="w-4 h-4 text-[#0F766E]" />,
                        onClick: () => setIsReceiptModalOpen(true),
                      },
                    ]
                  : []),
                ...(perms.canManageCosts
                  ? [
                      {
                        id: 'log-cost',
                        label: isBn ? 'খরচ যুক্ত করুন' : 'Log Cost',
                        icon: <Plus className="w-4 h-4 text-[#F2A007]" />,
                        tone: 'amber' as const,
                        onClick: () => {
                          setModalError(null);
                          setIsDeliveryModalOpen(true);
                        },
                      },
                    ]
                  : []),
              ] satisfies MobileOverflowActionItem[])}
            />
          </div>

          {/* Desktop Middle & Right: Stock Pill + Create Order + Cash Chip + Test Toggle */}
          <div className="hidden md:flex flex-wrap items-center gap-2 min-w-0">
            {(perms.canViewInventory || perms.canViewProducts) && (
              <button
                type="button"
                onClick={handleTriggerLowStock}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer shrink-0 tabular-nums ${
                  lowStockProducts.length > 0
                    ? 'bg-[#FFF6DF] dark:bg-amber-950/60 text-[#B46900] dark:text-[#F2A007] border-[#F2A007]'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200/70'
                }`}
              >
                <Package className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isBn
                    ? `কম স্টক (${formatDashboardNumber(lowStockProducts.length, true)})`
                    : `Low Stock (${lowStockProducts.length})`}
                </span>
              </button>
            )}

            {perms.canCreateOrders && (
              <button
                type="button"
                onClick={handleTriggerCreateOrder}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 text-xs font-extrabold transition-colors cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                <span>{isBn ? 'অর্ডার তৈরি' : 'Create Order'}</span>
              </button>
            )}

            {perms.canViewFinancials && (
              <button
                type="button"
                onClick={() => onSelectTab('payments')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#E6F4F1] dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/25 text-xs font-bold tabular-nums cursor-pointer shrink-0 hover:bg-[#d8eee9]"
              >
                <Wallet className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isBn ? 'হাতে নগদ:' : 'Cash Balance:'}{' '}
                  <strong className="font-extrabold">
                    {formatDashboardTaka(totalMoneyReceived, isBn)}
                  </strong>
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setExcludeTestOrders((prev) => !prev)}
              aria-pressed={excludeTestOrders}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer shrink-0 ${
                excludeTestOrders
                  ? 'bg-[#F2A007] text-slate-950 border-[#D98E04]'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-[#EAE0C8] dark:border-slate-800 hover:border-[#F2A007]'
              }`}
              title={
                isBn
                  ? 'ফ্ল্যাগ করা টেস্ট অর্ডার হিসাব থেকে বাদ দিন'
                  : 'Exclude flagged test orders from dashboard totals'
              }
            >
              <Filter className="w-3.5 h-3.5 shrink-0" />
              <span>{isBn ? 'টেস্ট বাদে দেখুন' : 'Exclude Test'}</span>
              {detectedTestOrdersCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                    excludeTestOrders
                      ? 'bg-slate-950/15 text-slate-950'
                      : 'bg-[#FFF6DF] text-[#B46900] dark:bg-amber-950/70 dark:text-[#F2A007]'
                  }`}
                >
                  {formatDashboardNumber(detectedTestOrdersCount, isBn)}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Row 2: Desktop Quick Utility Actions + Live Timestamp (Mobile shows clean timestamp only) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="hidden md:flex flex-wrap items-center gap-2">
            {perms.canViewFinancials && (
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsReceiptModalOpen(true)}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span>{isBn ? 'রসিদ দেখুন' : 'View Receipt'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadOverviewReceipt}
                  disabled={isGeneratingReceipt}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
                  <span>
                    {isGeneratingReceipt
                      ? isBn
                        ? 'তৈরি হচ্ছে...'
                        : 'Generating...'
                      : isBn
                      ? 'রসিদ ডাউনলোড'
                      : 'Download Receipt'}
                  </span>
                </button>
              </div>
            )}

            {perms.canManageCosts && (
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setIsDeliveryModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F2A007] hover:bg-[#DE9104] text-slate-950 text-xs font-bold transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? 'খরচ যুক্ত' : 'Log Cost'}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            <Clock className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <span>
              {isBn ? 'সর্বশেষ আপডেট: ' : 'Last updated: '}
              <strong className="font-semibold text-slate-700 dark:text-slate-200">
                {lastUpdatedTime}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* =====================================================================
          D1. FIXED "TODAY" SUMMARY STRIP (Always shows আজ independent of dateRange)
         ===================================================================== */}
      {(perms.canViewOrders || perms.canViewFinancials) && (
        <div
          data-testid="today-summary-strip"
          className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3"
        >
          {perms.canViewOrders && (
            <button
              type="button"
              onClick={() => onSelectTab('orders')}
              className="text-left px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 hover:border-[#0F766E]/60 transition-colors cursor-pointer flex items-center justify-between gap-2 min-w-0"
            >
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block truncate">
                  {isBn ? 'আজকের অর্ডার' : "Today's Orders"}
                </span>
                <strong className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {formatDashboardNumber(todaySummary.todayOrdersCount, isBn)}
                </strong>
              </div>
              <ShoppingCart className="w-4 h-4 text-[#0F766E] shrink-0" />
            </button>
          )}

          {perms.canViewFinancials && (
            <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block truncate">
                  {isBn ? 'আজকের বিক্রয়' : "Today's Sales"}
                </span>
                <strong className="text-base sm:text-lg font-extrabold text-[#0F766E] dark:text-teal-400 tabular-nums">
                  {formatDashboardTaka(todaySummary.todaySalesTotal, isBn)}
                </strong>
              </div>
              <TrendingUp className="w-4 h-4 text-[#0F766E] shrink-0" />
            </div>
          )}

          {perms.canViewOrders && (
            <button
              type="button"
              onClick={handleTriggerPendingOrders}
              className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 min-w-0 ${
                todaySummary.todayPendingVerifyCount > 0
                  ? 'bg-[#FFF6DF] dark:bg-amber-950/40 border-[#F2A007] hover:bg-[#fdebbf]'
                  : 'bg-white dark:bg-slate-900 border-[#EAE0C8] dark:border-slate-800 hover:border-[#0F766E]/60'
              }`}
            >
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block truncate">
                  {isBn ? 'আজ ভেরিফাই বাকি' : 'Today Verify Pending'}
                </span>
                <strong
                  className={`text-base sm:text-lg font-extrabold tabular-nums ${
                    todaySummary.todayPendingVerifyCount > 0
                      ? 'text-[#B46900] dark:text-[#F2A007]'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatDashboardNumber(todaySummary.todayPendingVerifyCount, isBn)}
                </strong>
              </div>
              <AlertTriangle
                className={`w-4 h-4 shrink-0 ${
                  todaySummary.todayPendingVerifyCount > 0 ? 'text-[#B46900]' : 'text-slate-400'
                }`}
              />
            </button>
          )}

          {perms.canViewOrders && (
            <button
              type="button"
              onClick={() => onSelectTab('confirmed-orders')}
              className="text-left px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 hover:border-[#0F766E]/60 transition-colors cursor-pointer flex items-center justify-between gap-2 min-w-0"
            >
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block truncate">
                  {isBn ? 'আজ ডেলিভার্ড' : 'Delivered Today'}
                </span>
                <strong className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {formatDashboardNumber(todaySummary.todayDeliveredCount, isBn)}
                </strong>
              </div>
              <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0" />
            </button>
          )}
        </div>
      )}

      {/* =====================================================================
          A1. ONE SMART CONDITIONAL ALERT STRIP (Hidden completely when 0 actions needed)
         ===================================================================== */}
      {((pendingVerifyCount > 0 && perms.canViewOrders) ||
        (lowStockProducts.length > 0 && (perms.canViewInventory || perms.canViewProducts))) && (
        <div
          data-testid="smart-conditional-alert-strip"
          className="px-3.5 py-2.5 rounded-xl bg-[#FFF6DF] dark:bg-amber-950/40 border border-[#F2A007]/80 dark:border-amber-700/70 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900 dark:text-amber-100">
            <AlertTriangle className="w-4 h-4 text-[#B46900] dark:text-[#F2A007] shrink-0" />
            <span>{isBn ? 'করণীয় সতর্কতা:' : 'Action Required:'}</span>

            {pendingVerifyCount > 0 && perms.canViewOrders && (
              <button
                type="button"
                onClick={handleTriggerPendingOrders}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#F2A007] text-[#B46900] dark:text-[#F2A007] hover:bg-[#FFF9EC] transition-colors cursor-pointer"
              >
                <span>
                  {isBn
                    ? `${formatDashboardNumber(pendingVerifyCount, true)}টি অর্ডার ফোন ভেরিফিকেশনের অপেক্ষায়`
                    : `${pendingVerifyCount} orders awaiting phone verification`}
                </span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}

            {lowStockProducts.length > 0 && (perms.canViewInventory || perms.canViewProducts) && (
              <button
                type="button"
                onClick={handleTriggerLowStock}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#F2A007] text-[#B46900] dark:text-[#F2A007] hover:bg-[#FFF9EC] transition-colors cursor-pointer"
              >
                <span>
                  {isBn
                    ? `${formatDashboardNumber(lowStockProducts.length, true)}টি পণ্যের স্টক কম`
                    : `${lowStockProducts.length} ${lowStockProducts.length === 1 ? 'item' : 'items'} low on stock`}
                </span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          2. EXECUTIVE HERO STRIP (Permission-gated, Clickable D2, Single AOV B1, Unique Customers B3)
         ===================================================================== */}
      {visibleHeroKpiCount > 0 && (
        <div className={`grid ${heroGridColsClass} gap-3.5 sm:gap-4`}>
          {/* KPI 1: Gross Sales + Net Product Sales with interactive ৳ breakdown */}
          {perms.canViewFinancials && (
            <div className="relative p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block">
                    {isBn ? 'মোট বিক্রয় (সক্রিয় অর্ডার)' : 'Gross Sales (Active Orders)'}
                  </span>
                  <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-2 tabular-nums">
                    {formatDashboardTaka(finSalesSummary.grossSales, isBn)}
                  </h3>
                  {excludedHeroOrdersCount > 0 && (
                    <p className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      {isBn
                        ? `− বাদ (স্প্যাম/বাতিল/ফেরত): ${formatDashboardNumber(excludedHeroOrdersCount, true)}টি (${formatDashboardTaka(excludedHeroOrdersAmount, true)})`
                        : `Excl. ${excludedHeroOrdersCount} spam/cancelled/returned excluded (${formatDashboardTaka(excludedHeroOrdersAmount, false)})`}
                    </p>
                  )}
                </div>
                <div className="w-9 h-9 rounded-xl bg-[#E6F4F1] dark:bg-teal-950/70 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>

              <div className="mt-3 pt-3 border-t border-[#F1E8D3] dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300 tabular-nums truncate">
                  {isBn ? 'নিট পণ্য:' : 'Net product:'}{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {formatDashboardTaka(finSalesSummary.netProductSales, isBn)}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setShowGrossBreakdown((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer shrink-0"
                  aria-expanded={showGrossBreakdown}
                >
                  <Info className="w-3.5 h-3.5" />
                  <span>{isBn ? 'পার্থক্য' : 'Breakdown'}</span>
                </button>
              </div>

              {showGrossBreakdown && (
                <div className="mt-2.5 p-3 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs space-y-1.5 tabular-nums">
                  <div className="flex items-center justify-between text-slate-700 dark:text-slate-200">
                    <span>{isBn ? 'নিট পণ্য মূল্য' : 'Net Product Sales'}</span>
                    <strong className="font-bold">
                      {formatDashboardTaka(finSalesSummary.netProductSales, isBn)}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-[#0F766E] dark:text-teal-400">
                    <span>{isBn ? '+ ডেলিভারি চার্জ' : '+ Delivery Charge'}</span>
                    <strong className="font-bold">
                      +{formatDashboardTaka(grossDeliveryDiff, isBn)}
                    </strong>
                  </div>
                  {grossDiscountDiff > 0 && (
                    <div className="flex items-center justify-between text-[#B46900] dark:text-[#F2A007]">
                      <span>{isBn ? '− ছাড় / ডিসকাউন্ট' : '− Discounts'}</span>
                      <strong className="font-bold">
                        −{formatDashboardTaka(grossDiscountDiff, isBn)}
                      </strong>
                    </div>
                  )}
                  <div className="pt-1.5 border-t border-[#E6DAC0] dark:border-slate-700 flex items-center justify-between font-bold text-slate-900 dark:text-white">
                    <span>{isBn ? 'মোট বিক্রয় (সক্রিয় অর্ডার)' : 'Gross Sales (Active Orders)'}</span>
                    <span>{formatDashboardTaka(finSalesSummary.grossSales, isBn)}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* KPI 2: Active Orders (same denominator as Gross Sales & AOV) + Total Orders context */}
          {perms.canViewOrders && (
            <button
              type="button"
              onClick={() => onSelectTab('orders')}
              className="text-left p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 hover:border-[#0F766E] hover:-translate-y-0.5 hover:shadow-xs transition-all cursor-pointer flex flex-col justify-between min-w-0"
            >
              <div className="flex items-start justify-between gap-2 w-full">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block">
                    {isBn ? 'সক্রিয় অর্ডার' : 'Active Orders'}
                  </span>
                  <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-2 tabular-nums">
                    {formatDashboardNumber(finSalesSummary.validOrdersCount, isBn)}
                  </h3>
                  <p className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    {excludedHeroOrdersCount > 0
                      ? isBn
                        ? `মোট ${formatDashboardNumber(finFilteredOrders.length, true)}টি · বাদ (স্প্যাম/বাতিল/ফেরত) ${formatDashboardNumber(excludedHeroOrdersCount, true)}টি`
                        : `Total ${finFilteredOrders.length} · ${excludedHeroOrdersCount} spam/cancelled/returned excluded`
                      : isBn
                        ? `মোট অর্ডার: ${formatDashboardNumber(finFilteredOrders.length, true)}টি`
                        : `Total orders: ${finFilteredOrders.length}`}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-xl bg-[#FFF6DF] dark:bg-amber-950/60 text-[#B46900] dark:text-[#F2A007] flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-4 h-4" />
                </div>
              </div>

              <div className="mt-3 pt-3 border-t border-[#F1E8D3] dark:border-slate-800 space-y-1 text-xs tabular-nums w-full">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-300 truncate">
                    {isBn ? 'গড় অর্ডার (সক্রিয়):' : 'Avg / active order:'}{' '}
                    <strong className="text-[#0F766E] dark:text-teal-400">
                      {formatDashboardTaka(averageOrderValue, isBn)}
                    </strong>
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">
                    {formatDashboardNumber(deliveredOrders.length, isBn)}{' '}
                    {isBn ? 'ডেলিভার্ড' : 'delivered'}
                  </span>
                </div>
                <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate">
                  {isBn
                    ? `সক্রিয় বিক্রয় ÷ ${formatDashboardNumber(finSalesSummary.validOrdersCount, true)} সক্রিয় অর্ডার`
                    : `Active sales ÷ ${finSalesSummary.validOrdersCount} active orders`}
                </p>
              </div>
            </button>
          )}

          {/* KPI 3: Pending COD */}
          {perms.canViewPayments && perms.canViewFinancials && (
            <button
              type="button"
              onClick={() => onSelectTab('payments')}
              className="text-left p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 hover:border-[#F2A007] hover:-translate-y-0.5 hover:shadow-xs transition-all cursor-pointer flex flex-col justify-between min-w-0"
            >
              <div className="flex items-start justify-between gap-2 w-full">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block">
                    {isBn ? 'বকেয়া সিওডি' : 'Pending COD'}
                  </span>
                  <h3 className="text-2xl sm:text-3xl font-extrabold text-[#B46900] dark:text-[#F2A007] tracking-tight mt-2 tabular-nums">
                    {formatDashboardTaka(finSalesSummary.pendingCOD, isBn)}
                  </h3>
                </div>
                <div className="w-9 h-9 rounded-xl bg-[#FFF6DF] dark:bg-amber-950/60 text-[#B46900] dark:text-[#F2A007] flex items-center justify-center shrink-0">
                  <Wallet className="w-4 h-4" />
                </div>
              </div>

              <div className="mt-3 pt-3 border-t border-[#F1E8D3] dark:border-slate-800 flex items-center justify-between gap-2 text-xs tabular-nums w-full">
                <span className="text-slate-600 dark:text-slate-300 truncate">
                  {isBn ? 'আদায় বাকি অর্ডার:' : 'Awaiting collection:'}{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {formatDashboardNumber(pendingCodOrdersCount, isBn)}
                  </strong>
                </span>
                <span className="text-[#0F766E] dark:text-teal-400 font-semibold shrink-0">
                  {isBn ? 'পেমেন্ট দেখুন' : 'Payments'}
                </span>
              </div>
            </button>
          )}

          {/* KPI 4: B3 Unique Customers aligned with Customers Tab */}
          {perms.canViewCustomers && (
            <button
              type="button"
              onClick={() => onSelectTab('customers')}
              className="text-left p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 hover:border-[#0F766E] hover:-translate-y-0.5 hover:shadow-xs transition-all cursor-pointer flex flex-col justify-between min-w-0"
            >
              <div className="flex items-start justify-between gap-2 w-full">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block">
                    {isBn ? 'মোট গ্রাহক' : 'Total Customers'}
                  </span>
                  <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-2 tabular-nums">
                    {formatDashboardNumber(customerStats.totalUniqueCustomers, isBn)}
                  </h3>
                </div>
                <div className="w-9 h-9 rounded-xl bg-[#E6F4F1] dark:bg-teal-950/70 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
              </div>

              <div className="mt-3 pt-3 border-t border-[#F1E8D3] dark:border-slate-800 flex items-center justify-between gap-2 text-xs tabular-nums w-full">
                <span className="text-slate-600 dark:text-slate-300 truncate">
                  {isBn
                    ? `নিবন্ধিত: ${formatDashboardNumber(customerStats.registeredCount, true)} · অর্ডারকারী: ${formatDashboardNumber(customerStats.orderingUniqueCount, true)}`
                    : `Registered: ${customerStats.registeredCount} · Ordering: ${customerStats.orderingUniqueCount}`}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
              </div>
            </button>
          )}
        </div>
      )}

      {/* Courier-Held COD Money Card (Shared Single Ledger Source -> কুরিয়ার খাতা, permission-gated D6) */}
      {perms.canViewFinancials && (
        <button
          type="button"
          onClick={() => onSelectTab('courier-khata')}
          className="w-full text-left p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 hover:border-[#0F766E] transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#E6F4F1] dark:bg-teal-950/70 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block">
                {isBn ? 'কুরিয়ারের কাছে পাওনা (কুরিয়ার খাতা)' : 'Held by Couriers (Courier Khata)'}
              </span>
              <p className="text-xl sm:text-2xl font-extrabold text-[#0F766E] dark:text-teal-400 tabular-nums mt-0.5">
                {formatDashboardTaka(courierKhataSummary.totalNetReceivableAllCouriers, isBn)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            {courierKhataSummary.courierList.map((c) => (
              <span
                key={c.courierId}
                className="px-2.5 py-1 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold"
              >
                {c.courierName}: {formatDashboardTaka(c.netReceivableNow, isBn)}
              </span>
            ))}
            <span className="px-3 py-1 rounded-lg bg-[#0F766E] text-white font-bold">
              {isBn ? 'কুরিয়ার খাতা →' : 'Courier Khata →'}
            </span>
          </div>
        </button>
      )}

      {/* =====================================================================
          3. ALL 9 FINANCE CARDS — ACTUAL vs FORECAST (Permission-gated D6 + B5 Rule + A5 Single All Costs)
         ===================================================================== */}
      {perms.canViewFinancials && (
        <div className="space-y-4">
          {/* Section A: Actual Realized Income & Profit (Cards 1–8) */}
          <div className="space-y-3">
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E]" />
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isBn
                      ? 'প্রকৃত আয় ও লাভ (ডেলিভার্ড অর্ডার — অর্জিত)'
                      : 'Actual Realized Income & Profit (Delivered)'}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatDashboardNumber(deliveredOrders.length, isBn)}{' '}
                    {isBn ? 'টি ডেলিভার্ড অর্ডার' : 'delivered orders'}
                  </span>
                  {perms.canManageCosts && (
                    <button
                      type="button"
                      onClick={() => onSelectTab('accounting')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-[#F3EBD8]/60 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold transition-colors cursor-pointer tabular-nums"
                    >
                      <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {isBn
                          ? `সব খরচ (${formatDashboardNumber(finFilteredExpenses.length, true)})`
                          : `All Costs (${finFilteredExpenses.length})`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
              {/* B5: 1-line Returned/Cancelled deduction clarity */}
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 pl-4">
                {isBn
                  ? 'ফেরত (Returned) ও বাতিল অর্ডার বিক্রয়ের মোট থেকে বাদ যায়'
                  : 'Returned and cancelled orders are excluded from total sales.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
              {/* Finance Card 1: Money Received */}
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                    {isBn ? 'প্রাপ্ত নগদ টাকা' : 'Cash Received'}
                  </span>
                  <Banknote className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                </div>
                <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2.5 tabular-nums">
                  {formatDashboardTaka(totalMoneyReceived, isBn)}
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                  {isBn
                    ? `আজ আদায়: ${formatDashboardTaka(todayMoneyReceived, true)}`
                    : `Today: ${formatDashboardTaka(todayMoneyReceived, false)}`}
                </span>
              </div>

              {/* Finance Card 2: Product Costs */}
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                    {isBn ? 'পণ্যের ক্রয়মূল্য' : 'Product Cost (COGS)'}
                  </span>
                  <Package className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                </div>
                <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2.5 tabular-nums">
                  {formatDashboardTaka(totalDeliveredCost, isBn)}
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                  {isBn
                    ? `ডেলিভার্ড পণ্যের বিক্রয়: ${formatDashboardTaka(totalDeliveredProductSales, true)}`
                    : `Delivered item sales: ${formatDashboardTaka(totalDeliveredProductSales, false)}`}
                </span>
              </div>

              {/* Finance Card 3: Gross Product Profit */}
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                    {isBn ? 'পণ্যের গ্রস লাভ' : 'Gross Product Profit'}
                  </span>
                  <TrendingUp className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                </div>
                <p className="text-2xl font-extrabold text-[#0F766E] dark:text-teal-400 mt-2.5 tabular-nums">
                  {formatDashboardTaka(totalProductProfit, isBn)}
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                  {isBn
                    ? `গ্রস মার্জিন: ${formatDashboardNumber(productProfitMarginPercent, true)}%`
                    : `Gross margin: ${productProfitMarginPercent}%`}
                </span>
              </div>

              {/* Finance Card 4: Total Operating Expenses */}
              <button
                type="button"
                onClick={() => onSelectTab('accounting')}
                className="text-left p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 hover:border-[#0F766E]/60 transition-colors cursor-pointer flex flex-col justify-between min-w-0"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                    {isBn ? 'মোট পরিচালনা খরচ' : 'Total Operating Expenses'}
                  </span>
                  <TrendingDown className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" />
                </div>
                <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2.5 tabular-nums">
                  {formatDashboardTaka(totalAllExpenses, isBn)}
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums truncate w-full">
                  {isBn
                    ? `অন্যান্য খরচ: ${formatDashboardTaka(totalOtherExpenses, true)} · ${formatDashboardNumber(finFilteredExpenses.length, true)} এন্ট্রি`
                    : `Other costs: ${formatDashboardTaka(totalOtherExpenses, false)} · ${finFilteredExpenses.length} entries`}
                </span>
              </button>

              {/* Finance Card 5: Courier & Delivery Expenses */}
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                    {isBn ? 'কুরিয়ার ও ডেলিভারি ব্যয়' : 'Courier & Delivery Cost'}
                  </span>
                  <Truck className="w-4 h-4 text-[#B46900] dark:text-[#F2A007] shrink-0" />
                </div>
                <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2.5 tabular-nums">
                  {formatDashboardTaka(totalDeliveryExpenses, isBn)}
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                  {isBn
                    ? `গ্রাহক থেকে চার্জ আদায়: ${formatDashboardTaka(totalDeliveredDeliveryChargesCollected, true)}`
                    : `Fee collected from buyers: ${formatDashboardTaka(totalDeliveredDeliveryChargesCollected, false)}`}
                  {freeDeliveryDeliveredCount > 0
                    ? isBn
                      ? ` (${formatDashboardNumber(freeDeliveryDeliveredCount, true)} ফ্রি)`
                      : ` (${freeDeliveryDeliveredCount} free)`
                    : ''}
                </span>
              </div>

              {/* Finance Card 6: Other Income */}
              <button
                type="button"
                onClick={() => onSelectTab('accounting')}
                className="text-left p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 hover:border-[#0F766E]/60 transition-colors cursor-pointer flex flex-col justify-between min-w-0"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                    {isBn ? 'অন্যান্য আয়' : 'Other Income'}
                  </span>
                  <Coins className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                </div>
                <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2.5 tabular-nums">
                  +{formatDashboardTaka(totalOtherProfits, isBn)}
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                  {formatDashboardNumber(finFilteredOtherProfits.length, isBn)}{' '}
                  {isBn ? 'টি রেকর্ড' : 'records'}
                </span>
              </button>

              {/* Finance Card 7: Verified Delivery Advance */}
              <button
                type="button"
                onClick={() => onSelectTab('delivery-advance')}
                className="text-left p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 hover:border-[#0F766E]/60 transition-colors cursor-pointer flex flex-col justify-between min-w-0"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                    {isBn ? 'যাচাইকৃত অগ্রিম ডেলিভারি' : 'Verified Delivery Advance'}
                  </span>
                  <HandCoins className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                </div>
                <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2.5 tabular-nums">
                  {formatDashboardTaka(totalVerifiedDeliveryAdvance, isBn)}
                </p>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums truncate w-full">
                  {isBn
                    ? `${formatDashboardNumber(verifiedAdvanceOrders.length, true)} অনুমোদিত · বকেয়া ${formatDashboardTaka(totalPendingDeliveryAdvance, true)}`
                    : `${verifiedAdvanceOrders.length} verified · pending ${formatDashboardTaka(totalPendingDeliveryAdvance, false)}`}
                </span>
              </button>

              {/* Finance Card 8: Featured ACTUAL Net Profit */}
              <div className="p-4 rounded-2xl bg-[#0F766E] text-white border border-[#115E59] flex flex-col justify-between min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-teal-100 truncate">
                    {isBn ? 'প্রকৃত নিট লাভ (অর্জিত)' : 'Actual Net Profit (Realized)'}
                  </span>
                  <CheckCircle2 className="w-4 h-4 text-[#F2A007] shrink-0" />
                </div>
                <p className="text-2xl sm:text-[26px] font-extrabold text-white mt-2 tabular-nums leading-tight">
                  {formatDashboardTaka(totalNetRevenue, isBn)}
                </p>
                <span className="text-[11px] text-teal-100 mt-1.5 tabular-nums">
                  {isBn
                    ? `মার্জিন ${formatDashboardNumber(netProfitMarginPercent, true)}% · নগদ + আয় − ক্রয় − খরচ`
                    : `Margin ${netProfitMarginPercent}% · Cash + Other − Cost − Exp`}
                </span>
              </div>
            </div>
          </div>

          {/* Section B: Forecast / Unrealized Pipeline */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[#FFF6DF] dark:bg-amber-950/25 border border-[#F2A007]/60 dark:border-amber-700/60">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-[#F2A007] text-slate-950 text-[10px] font-extrabold tracking-wide uppercase">
                    {isBn ? 'সম্ভাব্য ফোরকাস্ট · অর্জিত নয়' : 'Forecast · Not Yet Realized'}
                  </span>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isBn ? 'পাইপলাইন ফোরকাস্ট (চলমান অর্ডার)' : 'Pipeline Forecast (Active Orders)'}
                  </h3>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  {isBn
                    ? `${formatDashboardNumber(upcomingOrders.length, true)} টি চলমান অর্ডার ডেলিভারি সম্পন্ন হলে প্রকৃত লাভে যুক্ত হবে`
                    : `${upcomingOrders.length} active orders — moves into Actual Profit once delivered`}
                </p>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 sm:gap-6 tabular-nums">
                <div>
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block">
                    {isBn ? 'চলমান অর্ডার মূল্য' : 'Pipeline Value'}
                  </span>
                  <p className="text-2xl font-extrabold text-slate-900 dark:text-white">
                    {formatDashboardTaka(upcomingTotalAmount, isBn)}
                  </p>
                </div>
                <div className="pl-4 sm:pl-6 border-l border-[#E6C775] dark:border-amber-800">
                  <span className="text-[11px] font-bold text-[#B46900] dark:text-[#F2A007] block">
                    {isBn ? 'সম্ভাব্য লাভ' : 'Estimated Profit'}
                  </span>
                  <p className="text-2xl font-extrabold text-[#B46900] dark:text-[#F2A007]">
                    {formatDashboardTaka(upcomingExpectedProfit, isBn)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          4. 4-STAGE FULFILMENT PIPELINE (Permission-gated D6 + Count-first B6)
         ===================================================================== */}
      {perms.canViewOrders && (
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {isBn ? 'অর্ডার ফুলফিলমেন্ট পাইপলাইন' : 'Order Fulfilment Pipeline'}
            </h2>
            <button
              type="button"
              onClick={() => onSelectTab('orders')}
              className="text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              <span>{isBn ? 'সব অর্ডার' : 'All Orders'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {pipelineStages.map((stage) => (
              <button
                key={stage.step}
                type="button"
                onClick={() => onSelectTab('orders')}
                className="text-left p-4 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]/60 transition-colors cursor-pointer flex flex-col justify-between gap-3 min-w-0"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-snug">
                    <span className="text-[#0F766E] dark:text-teal-400 font-extrabold mr-1">
                      {stage.step}.
                    </span>
                    {stage.title}
                  </span>
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {formatDashboardNumber(stage.pct, isBn)}%
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2 tabular-nums">
                  <span className="text-2xl font-extrabold text-slate-900 dark:text-white leading-none">
                    {formatDashboardNumber(stage.count, isBn)}{' '}
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                      {isBn ? 'টি' : ''}
                    </span>
                  </span>
                  {perms.canViewFinancials && (
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      {formatDashboardTaka(stage.amount, isBn)}
                    </span>
                  )}
                </div>

                <div className="w-full h-1.5 rounded-full bg-[#EAE0C8] dark:bg-slate-700 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${stage.count > 0 ? Math.max(8, stage.pct) : 0}%`,
                      backgroundColor: stage.barColor,
                    }}
                  />
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          5. CHARTS ROW — A3: 2 Balanced Charts (Financial Comparison + Order Status Mix)
             Payment Method Split donut REMOVED (1-line ratio bar kept under Top Categories)
             B4: Cancelled ('বাতিল') & Returned ('ফেরত') separated cleanly
         ===================================================================== */}
      {visibleChartsCount > 0 && (
        <div
          className={`grid grid-cols-1 ${visibleChartsCount === 2 ? 'lg:grid-cols-2' : ''} gap-4`}
        >
          {perms.canViewFinancials && (
            <OverviewFinancialBarChart
              title={isBn ? 'আর্থিক সারসংক্ষেপ তুলনা' : 'Financial Comparison'}
              data={financialComparisonData}
              emptyText={isBn ? 'এই সময়কালে কোনো আর্থিক তথ্য পাওয়া যায়নি' : 'No financial data in this period'}
              isBn={isBn}
            />
          )}

          {perms.canViewOrders && (
            <OverviewDonutChart
              title={isBn ? 'অর্ডার স্ট্যাটাস বিভাজন' : 'Order Status Mix'}
              centerLabel={isBn ? 'মোট অর্ডার' : 'Orders'}
              data={orderStatusDonutData}
              emptyText={isBn ? 'কোনো অর্ডার পাওয়া যায়নি' : 'No orders found'}
              onSelectSlice={() => onSelectTab('orders')}
              isBn={isBn}
            />
          )}
        </div>
      )}

      {/* =====================================================================
          6. SALES TREND (Driven by Global Filter A6 + D5 Interactive Tooltip + B1 Unified AOV)
             & TOP CATEGORIES + PAYMENT RATIO BAR (A3 kept)
         ===================================================================== */}
      {(perms.canViewOrders || perms.canViewFinancials) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Sales Trend Card (2 cols) */}
          <div className="lg:col-span-2 p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#F1E8D3] dark:border-slate-800">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'বিক্রয় ও অর্ডার ট্রেন্ড' : 'Sales & Order Trend'}
              </h2>
              <span className="px-2.5 py-1 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-[11px] font-bold text-[#0F766E] dark:text-teal-400">
                {periodLabel}
              </span>
            </div>

            <div className="pt-4">
              <OverviewSalesTrendChart
                data={chartData}
                revenueLabel={isBn ? 'বিক্রয় (৳)' : 'Sales (৳)'}
                ordersLabel={isBn ? 'অর্ডার সংখ্যা' : 'Orders'}
                emptyText={isBn ? 'এই সময়ে কোনো বিক্রয় রেকর্ড পাওয়া যায়নি' : 'No sales recorded in this period'}
                isBn={isBn}
              />
            </div>

            {/* B1 + B6: Concise Footer with Unified Average Order Value */}
            <div className="mt-4 pt-4 border-t border-[#F1E8D3] dark:border-slate-800 grid grid-cols-3 gap-2 text-center tabular-nums">
              <div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  {isBn ? 'সময়ের অর্ডার' : 'Period Orders'}
                </span>
                <p className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {formatDashboardNumber(finFilteredOrders.length, isBn)} {isBn ? 'টি' : ''}
                </p>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  {isBn ? 'গড় অর্ডার মূল্য' : 'Avg Order Value'}
                </span>
                <p className="text-sm font-extrabold text-[#0F766E] dark:text-teal-400 mt-0.5">
                  {formatDashboardTaka(averageOrderValue, isBn)}
                </p>
                <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-0.5">
                  {isBn ? 'সক্রিয় বিক্রয় ÷ সক্রিয় অর্ডার' : 'Active sales ÷ active orders'}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  {isBn ? 'সর্বোচ্চ বিক্রয়' : 'Peak Interval'}
                </span>
                <p className="text-sm font-extrabold text-[#B46900] dark:text-[#F2A007] mt-0.5">
                  {formatDashboardTaka(peakPeriodRevenue, isBn)}
                </p>
              </div>
            </div>
          </div>

          {/* Top Categories & Payment Ratio (1 col — A3: 1-line Payment Ratio card kept!) */}
          <div className="flex flex-col gap-4 min-w-0">
            <OverviewDonutChart
              title={isBn ? 'ক্যাটাগরি অনুযায়ী বিক্রয়' : 'Top Categories'}
              centerLabel={isBn ? 'বিক্রিত আইটেম' : 'Items Sold'}
              data={topCategories.map(([catName, count], idx) => ({
                label: catName,
                value: count,
                color: OVERVIEW_DONUT_COLORS[idx % OVERVIEW_DONUT_COLORS.length],
              }))}
              emptyText={isBn ? 'এখনো কোনো ক্যাটাগরি বিক্রয় নেই' : 'No category sales yet'}
              onSelectSlice={() => onSelectTab('reports')}
              isBn={isBn}
            />

            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                  {isBn ? 'পেমেন্ট অনুপাত' : 'Payment Mix Ratio'}
                </span>
                <Wallet className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
              </div>

              {paymentShareStats.totalOrd === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isBn ? 'কোনো অর্ডার পাওয়া যায়নি' : 'No orders yet'}
                </p>
              ) : (
                <>
                  <div className="w-full h-2 rounded-full bg-[#FFF6DF] dark:bg-slate-800 overflow-hidden flex">
                    <div
                      className="h-full bg-[#0F766E]"
                      style={{ width: `${paymentShareStats.walletPct}%` }}
                    />
                    <div
                      className="h-full bg-[#F2A007]"
                      style={{ width: `${paymentShareStats.codPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                    <span>
                      {isBn ? 'মোবাইল ওয়ালেট:' : 'Mobile Wallet:'}{' '}
                      {formatDashboardNumber(paymentShareStats.walletPct, isBn)}%
                    </span>
                    <span>
                      {isBn ? 'ক্যাশ অন ডেলিভারি:' : 'COD:'}{' '}
                      {formatDashboardNumber(paymentShareStats.codPct, isBn)}%
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Compact Cross-Channel Ads Overview (Summary only — details stay inside each platform tab) */}
      {(perms.canViewOrders || perms.canViewFinancials) && (
        <AdminAdsChannelOverviewCard
          orders={finFilteredOrders}
          isBn={isBn}
          onSelectTab={onSelectTab}
        />
      )}

      {/* =====================================================================
          7. RECENT ORDERS & TOP 5 SELLING PRODUCTS (D4 with Revenue Progress Bars + Permission-gated D6)
         ===================================================================== */}
      {(perms.canViewOrders || perms.canViewProducts) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {/* Recent Orders (2 cols) */}
          {perms.canViewOrders && (
            <div
              className={`${
                perms.canViewProducts || perms.canViewOrders ? 'lg:col-span-2' : 'lg:col-span-3'
              } p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 min-w-0`}
            >
              <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-[#F1E8D3] dark:border-slate-800">
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {isBn ? 'সাম্প্রতিক অর্ডার' : 'Recent Orders'}
                </h2>
                <button
                  type="button"
                  onClick={() => onSelectTab('orders')}
                  className="text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                >
                  <span>{isBn ? 'সকল অর্ডার' : 'Manage All'}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {sortedRecentOrders.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {isBn ? 'এই ফিল্টারে কোনো অর্ডার পাওয়া যায়নি।' : 'No orders match the selected filter.'}
                  </p>
                </div>
              ) : (
                <>
                  {/* Mobile Stacked Cards (< md) */}
                  <div className="md:hidden divide-y divide-[#F1E8D3] dark:divide-slate-800 mt-2">
                    {sortedRecentOrders.slice(0, 6).map((order) => {
                      const isTest = IS_TEST_ENV || isRealTestOrder(order);
                      const itemCount =
                        order?.items?.reduce((sum, it) => sum + (it.quantity || 1), 0) || 0;
                      const bucket = getCanonicalOrderBucket(order);
                      return (
                        <div key={order.id} className="py-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-mono text-xs font-extrabold text-[#0F766E] dark:text-teal-400 truncate">
                                #{order.id}
                              </span>
                              {isTest && (
                                <span className="px-1.5 py-0.5 rounded bg-[#FFF6DF] border border-[#F2A007] text-[#B46900] text-[10px] font-extrabold shrink-0">
                                  {isBn ? 'টেস্ট' : 'TEST'}
                                </span>
                              )}
                            </div>
                            <span className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
                              {formatDashboardTaka(order.totalAmount, isBn)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                {order.customerName}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {order.customerMobile} · {formatDashboardNumber(itemCount, isBn)}{' '}
                                {isBn ? 'টি আইটেম' : itemCount === 1 ? 'item' : 'items'}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                                bucket === 'delivered'
                                  ? 'bg-[#E6F4F1] text-[#0F766E] dark:bg-teal-950/70 dark:text-teal-300'
                                  : bucket === 'cancelled' || bucket === 'returned'
                                  ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                  : 'bg-[#FFF6DF] text-[#B46900] dark:bg-amber-950/70 dark:text-[#F2A007]'
                              }`}
                            >
                              {formatDashboardOrderStatusLabel(order.orderStatus, isBn)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 truncate">
                              {formatPaymentMethodLabel(order.paymentMethod)}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onViewOrder(order)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-[11px] font-bold text-[#0F766E] dark:text-teal-400 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{isBn ? 'দেখুন' : 'View'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onPrintInvoice(order)}
                                className="p-1.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
                                title={isBn ? 'ইনভয়েস প্রিন্ট' : 'Print Invoice'}
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop / Tablet Clean Table (md+) */}
                  <div className="hidden md:block mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#EAE0C8] dark:border-slate-800 text-slate-500 dark:text-slate-400 text-[11px] font-bold">
                          <th className="py-2.5 pr-2">{isBn ? 'অর্ডার আইডি' : 'Order ID'}</th>
                          <th className="py-2.5 px-2">{isBn ? 'গ্রাহক' : 'Customer'}</th>
                          <th className="py-2.5 px-2">{isBn ? 'আইটেম' : 'Items'}</th>
                          <th className="py-2.5 px-2">{isBn ? 'মোট টাকা' : 'Amount'}</th>
                          <th className="py-2.5 px-2">{isBn ? 'পেমেন্ট' : 'Payment'}</th>
                          <th className="py-2.5 px-2">{isBn ? 'স্ট্যাটাস' : 'Status'}</th>
                          <th className="py-2.5 pl-2 text-right">{isBn ? 'অ্যাকশন' : 'Action'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1E8D3] dark:divide-slate-800">
                        {sortedRecentOrders.slice(0, 6).map((order) => {
                          const isTest = IS_TEST_ENV || isRealTestOrder(order);
                          const bucket = getCanonicalOrderBucket(order);
                          const itemCount =
                            order?.items?.reduce((sum, item) => sum + (item.quantity || 1), 0) || 0;
                          return (
                            <tr
                              key={order.id}
                              onClick={() => onViewOrder(order)}
                              className="group kx-order-row cursor-pointer"
                            >
                              <td className="py-3 pr-2 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono font-bold text-[#0F766E] dark:text-teal-400">
                                    #{order.id}
                                  </span>
                                  {isTest && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#FFF6DF] border border-[#F2A007] text-[#B46900] text-[10px] font-extrabold">
                                      {isBn ? 'টেস্ট' : 'TEST'}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-2">
                                <p className="font-semibold text-slate-900 dark:text-slate-100">
                                  {order.customerName}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  {order.customerMobile}
                                </p>
                              </td>
                              <td className="py-3 px-2 text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                                {formatDashboardNumber(itemCount, isBn)} {isBn ? 'টি' : itemCount === 1 ? 'item' : 'items'}
                              </td>
                              <td className="py-3 px-2 font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                                {formatDashboardTaka(order.totalAmount, isBn)}
                              </td>
                              <td className="py-3 px-2 text-slate-700 dark:text-slate-300">
                                {formatPaymentMethodLabel(order.paymentMethod)}
                              </td>
                              <td className="py-3 px-2 whitespace-nowrap">
                                <span
                                  className={`inline-block px-2 py-0.5 text-[11px] font-bold rounded-md ${
                                    bucket === 'delivered'
                                      ? 'bg-[#E6F4F1] text-[#0F766E] dark:bg-teal-950/80 dark:text-teal-300'
                                      : bucket === 'cancelled' || bucket === 'returned'
                                      ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                      : 'bg-[#FFF6DF] text-[#B46900] dark:bg-amber-950/80 dark:text-[#F2A007]'
                                  }`}
                                >
                                  {formatDashboardOrderStatusLabel(order.orderStatus, isBn)}
                                </span>
                              </td>
                              <td
                                className="py-3 pl-2 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => onViewOrder(order)}
                                    className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-[#0F766E] dark:hover:text-teal-400 hover:bg-[#E6F4F1] dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                    title={isBn ? 'বিস্তারিত দেখুন' : 'View Details'}
                                  >
                                    <Eye className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onPrintInvoice(order)}
                                    className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-[#FFF9EC] dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                    title={isBn ? 'ইনভয়েস প্রিন্ট' : 'Print Invoice'}
                                  >
                                    <Printer className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* D4: Top 5 Selling Products with Rank Badge + Proportional Progress Bar */}
          {(perms.canViewProducts || perms.canViewOrders) && (
            <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between min-w-0">
              <div>
                <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-[#F1E8D3] dark:border-slate-800">
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isBn ? 'শীর্ষ ৫ বিক্রিত পণ্য' : 'Top 5 Selling Products'}
                  </h2>
                  {perms.canViewProducts && (
                    <button
                      type="button"
                      onClick={() => onSelectTab('products')}
                      className="text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                    >
                      <span>{isBn ? 'সব দেখুন' : 'View All'}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="mt-3 space-y-3">
                  {topProductsDisplay.length === 0 ? (
                    <div className="py-8 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/50 border border-dashed border-[#E6DAC0] dark:border-slate-700">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {isBn ? 'এখনো কোনো পণ্য বিক্রয় হয়নি।' : 'No product sales yet.'}
                      </p>
                    </div>
                  ) : (
                    topProductsDisplay.map((item, idx) => {
                      const pctWidth = Math.max(
                        8,
                        Math.round((item.quantity / maxTopProductRevenue) * 100)
                      );
                      return (
                        <div
                          key={item.id}
                          className="p-2.5 rounded-xl hover:bg-[#FFF9EC] dark:hover:bg-slate-800/60 transition-colors space-y-2"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="w-6 h-6 rounded-lg bg-[#E6F4F1] dark:bg-teal-950/70 text-[#0F766E] dark:text-teal-400 flex items-center justify-center text-[11px] font-extrabold tabular-nums shrink-0">
                              {formatDashboardNumber(idx + 1, isBn)}
                            </span>

                            {item.image ? (
                              <img
                                src={getOptimizedImageUrl(item.image, 100)}
                                alt={item.name}
                                referrerPolicy="no-referrer"
                                onError={(e) => handleImageError(e, item.image)}
                                className="w-10 h-10 rounded-xl object-cover bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-center text-[#0F766E] dark:text-teal-400 shrink-0">
                                <Package className="w-4 h-4" />
                              </div>
                            )}

                            <div className="flex-1 min-w-0">
                              <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                {item.name}
                              </h4>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {item.category}
                              </p>
                            </div>

                            <div className="text-right shrink-0 tabular-nums">
                              <span className="text-xs font-extrabold text-[#0F766E] dark:text-teal-400 block">
                                {formatDashboardTaka(item.revenue, isBn)}
                              </span>
                              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                {formatDashboardNumber(item.quantity, isBn)}
                                {isBn ? 'টি বিক্রিত' : ' sold'}
                              </span>
                            </div>
                          </div>

                          {/* D4: Proportional Revenue Progress Bar */}
                          <div className="w-full h-1.5 rounded-full bg-[#F1E8D3] dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#0F766E] dark:bg-teal-500 transition-all duration-300"
                              style={{ width: `${pctWidth}%` }}
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {lowStockProducts.length > 0 && (perms.canViewInventory || perms.canViewProducts) && (
                <div className="mt-4 p-3 rounded-xl bg-[#FFF6DF] dark:bg-amber-950/40 border border-[#F2A007]/60 dark:border-amber-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-[#B46900] dark:text-[#F2A007] shrink-0" />
                    <span className="text-xs font-bold text-slate-900 dark:text-amber-100 truncate">
                      {isBn
                        ? `${formatDashboardNumber(lowStockProducts.length, true)}টি পণ্যের স্টক কম`
                        : `${lowStockProducts.length} ${lowStockProducts.length === 1 ? 'item' : 'items'} low on stock`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleTriggerLowStock}
                    className="text-xs font-extrabold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer shrink-0"
                  >
                    {isBn ? 'পুনরায় স্টক' : 'Restock'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          8. QUICK ADD DELIVERY EXPENSE MODAL
         ===================================================================== */}
      {isDeliveryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg shadow-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 bg-[#0F766E] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/15 text-[#F2A007] flex items-center justify-center shrink-0">
                  <Truck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-sm sm:text-base text-white truncate">
                    {isBn ? 'ডেলিভারি খরচ সংরক্ষণ' : 'Record Delivery Expense'}
                  </h3>
                  <p className="text-[11px] text-teal-100 truncate">
                    {isBn ? 'স্থায়ী হিসাব ও অ্যাক্টিভিটি লগে যুক্ত হবে' : 'Saves directly to expenses & activity logs'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDeliveryModalOpen(false)}
                className="w-8 h-8 rounded-lg bg-white/15 text-white hover:bg-white/25 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDeliveryExpense} className="p-5 overflow-y-auto space-y-4 text-xs">
              {modalError && (
                <div className="p-3 bg-[#FFF6DF] border border-[#F2A007] rounded-xl text-[#B46900] flex items-center gap-2 text-xs font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  {isBn ? 'খরচের শিরোনাম / বিবরণ *' : 'Expense Title / Description *'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={
                    isBn
                      ? 'যেমন: ডেলিভারি ব্যাচ #১২ এর কুরিয়ার বিল'
                      : 'e.g. Steadfast Courier Charges for Batch #12'
                  }
                  value={deliveryFormData.title}
                  onChange={(e) => setDeliveryFormData({ ...deliveryFormData, title: e.target.value })}
                  className="w-full py-2.5 px-3 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#0F766E] focus:outline-none text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    {isBn ? 'খরচের পরিমাণ (৳ টাকা) *' : 'Amount Spent (৳ BDT) *'}
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-bold">৳</span>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      required
                      placeholder="0.00"
                      value={deliveryFormData.amount}
                      onChange={(e) => setDeliveryFormData({ ...deliveryFormData, amount: e.target.value })}
                      className="w-full pl-8 pr-3 py-2.5 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#0F766E] focus:outline-none text-xs font-extrabold text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    {isBn ? 'তারিখ *' : 'Date *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={deliveryFormData.date}
                    onChange={(e) => setDeliveryFormData({ ...deliveryFormData, date: e.target.value })}
                    className="w-full py-2.5 px-3 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#0F766E] focus:outline-none text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    {isBn ? 'কুরিয়ার প্রতিষ্ঠান' : 'Courier Provider'}
                  </label>
                  <select
                    value={deliveryFormData.courier}
                    onChange={(e) => setDeliveryFormData({ ...deliveryFormData, courier: e.target.value })}
                    className="w-full py-2.5 px-3 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#0F766E] focus:outline-none text-xs text-slate-900 dark:text-white"
                  >
                    <option value="Steadfast Courier">Steadfast Courier</option>
                    <option value="Pathao Courier">Pathao Courier</option>
                    <option value="RedX Delivery">RedX Delivery</option>
                    <option value="Paperfly">Paperfly</option>
                    <option value="Sundarban Courier">Sundarban Courier</option>
                    <option value="In-House Rider">In-House Rider</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    {isBn ? 'ডেলিভারি এলাকা / লোকেশন' : 'Delivery Location / Area'}
                  </label>
                  <input
                    type="text"
                    placeholder={isBn ? 'যেমন: ঢাকা সিটির ভেতর, ধানমন্ডি হাব' : 'e.g. Inside Dhaka, Dhanmondi Hub'}
                    value={deliveryFormData.location}
                    onChange={(e) => setDeliveryFormData({ ...deliveryFormData, location: e.target.value })}
                    className="w-full py-2.5 px-3 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#0F766E] focus:outline-none text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  {isBn ? 'মন্তব্য / বিস্তারিত নোট' : 'Side Note / Breakdown Notes'}
                </label>
                <textarea
                  rows={3}
                  placeholder={
                    isBn
                      ? 'কনসাইনমেন্ট নম্বর বা ভাউচার নোট ইত্যাদি লিখুন...'
                      : 'Add specific details, consignment numbers, or voucher notes...'
                  }
                  value={deliveryFormData.note}
                  onChange={(e) => setDeliveryFormData({ ...deliveryFormData, note: e.target.value })}
                  className="w-full p-3 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#0F766E] focus:outline-none text-xs text-slate-900 dark:text-white resize-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsDeliveryModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 hover:bg-[#F3EBD8] text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 font-bold transition-colors cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white font-extrabold transition-colors cursor-pointer"
                >
                  {isBn ? 'ডেলিভারি খরচ সংরক্ষণ' : 'Save Delivery Cost'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          9. OFFICIAL FINANCIAL STATEMENT RECEIPT PREVIEW MODAL
         ===================================================================== */}
      {isReceiptModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-[#EAE0C8] w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="p-4 sm:px-6 bg-[#0F766E] text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center text-[#F2A007] shrink-0">
                  <Receipt className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold truncate">
                    {isBn ? 'অফিসিয়াল আর্থিক বিবরণী স্টেটমেন্ট' : 'Official Financial Performance Statement'}
                  </h3>
                  <p className="text-xs text-teal-100 truncate">
                    {isBn ? 'নিরীক্ষিত আর্থিক ও রাজস্ব ওভারভিউ রসিদ' : 'Audited Financial & Revenue Overview Receipt'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void printPremiumReportDocument({
                      settings,
                      language: isBn ? 'bn' : 'en',
                      documentTitle: isBn ? 'আর্থিক বিবরণী রসিদ' : 'Financial Statement Receipt',
                      documentNumber: `KENAX-FIN-${dateRange.preset.toUpperCase()}`,
                      statusPill: { label: periodLabel, tone: 'paid' },
                      kpiCards: [
                        { label: isBn ? 'প্রাপ্ত নগদ টাকা' : 'Cash Received', value: formatDashboardTaka(totalMoneyReceived, isBn), tone: 'teal' },
                        { label: isBn ? 'পণ্যের ক্রয়মূল্য' : 'Product Cost', value: formatDashboardTaka(totalDeliveredCost, isBn) },
                        { label: isBn ? 'পরিচালনা খরচ' : 'Operating Expenses', value: formatDashboardTaka(totalAllExpenses, isBn) },
                        { label: isBn ? 'প্রকৃত নিট লাভ' : 'Actual Net Profit', value: formatDashboardTaka(totalNetRevenue, isBn), tone: 'teal' },
                      ],
                      tables: [
                        {
                          title: isBn ? 'আর্থিক সারসংক্ষেপ' : 'Financial Summary',
                          columns: [
                            { label: isBn ? 'খাত' : 'Metric', align: 'left' },
                            { label: isBn ? 'বিবরণ' : 'Details', align: 'left' },
                            { label: isBn ? 'পরিমাণ' : 'Amount', align: 'right' },
                          ],
                          rows: [
                            { cells: [{ text: isBn ? 'প্রাপ্ত নগদ টাকা' : 'Cash Received', tone: 'bold' }, { text: `${formatDashboardNumber(deliveredOrders.length, isBn)} ${isBn ? 'টি ডেলিভার্ড অর্ডার' : 'Delivered Orders'}` }, { text: formatDashboardTaka(totalMoneyReceived, isBn), tone: 'teal' }] },
                            { cells: [{ text: isBn ? 'পণ্যের ক্রয়মূল্য' : 'Product Cost' }, { text: isBn ? 'পাইকারি সোর্সিং' : 'Wholesale' }, { text: formatDashboardTaka(totalDeliveredCost, isBn) }] },
                            { cells: [{ text: isBn ? 'পণ্যের গ্রস লাভ' : 'Gross Product Profit' }, { text: isBn ? `মার্জিন ${formatDashboardNumber(productProfitMarginPercent, true)}%` : `Margin ${productProfitMarginPercent}%` }, { text: formatDashboardTaka(totalProductProfit, isBn), tone: 'teal' }] },
                            { cells: [{ text: isBn ? 'কুরিয়ার ও ডেলিভারি ব্যয়' : 'Courier & Delivery Cost' }, { text: isBn ? `আদায়কৃত ডেলিভারি চার্জ: ${formatDashboardTaka(totalDeliveredDeliveryChargesCollected, true)}` : `Collected: ${formatDashboardTaka(totalDeliveredDeliveryChargesCollected, false)}` }, { text: formatDashboardTaka(totalDeliveryExpenses, isBn) }] },
                            { cells: [{ text: isBn ? 'মোট পরিচালনা খরচ' : 'Operating Expenses' }, { text: isBn ? `অন্যান্য ব্যয়: ${formatDashboardTaka(totalOtherExpenses, true)}` : `Other: ${formatDashboardTaka(totalOtherExpenses, false)}` }, { text: formatDashboardTaka(totalAllExpenses, isBn) }] },
                            { cells: [{ text: isBn ? 'অন্যান্য আয়' : 'Other Income' }, { text: `${formatDashboardNumber(finFilteredOtherProfits.length, isBn)} ${isBn ? 'টি রেকর্ড' : 'Records'}` }, { text: `+${formatDashboardTaka(totalOtherProfits, isBn)}`, tone: 'teal' }] },
                            { cells: [{ text: isBn ? 'যাচাইকৃত অগ্রিম ডেলিভারি' : 'Verified Advance' }, { text: `${formatDashboardNumber(verifiedAdvanceOrders.length, isBn)} ${isBn ? 'টি অনুমোদিত' : 'Verified'}` }, { text: formatDashboardTaka(totalVerifiedDeliveryAdvance, isBn) }] },
                            { cells: [{ text: isBn ? 'পাইপলাইন ফোরকাস্ট' : 'Pipeline Forecast' }, { text: `${formatDashboardNumber(upcomingOrders.length, isBn)} ${isBn ? 'টি চলমান অর্ডার' : 'active orders'}` }, { text: formatDashboardTaka(upcomingTotalAmount, isBn) }] },
                          ],
                        },
                      ],
                      totalsRows: [
                        { label: isBn ? 'প্রকৃত নিট লাভ (অর্জিত)' : 'Actual Net Profit', value: formatDashboardTaka(totalNetRevenue, isBn), variant: 'grand' },
                      ],
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{isBn ? 'PDF / প্রিন্ট' : 'PDF / Print'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadOverviewReceipt}
                  disabled={isGeneratingReceipt}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F2A007] hover:bg-[#DE9104] text-slate-950 font-extrabold text-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {isGeneratingReceipt
                      ? isBn
                        ? 'তৈরি হচ্ছে...'
                        : 'Generating...'
                      : isBn
                      ? 'রসিদ ডাউনলোড'
                      : 'Download Receipt'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsReceiptModalOpen(false)}
                  className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#FFF9EC] space-y-5">
              <div className="kx-preserve-light bg-white rounded-2xl border border-[#EAE0C8] p-5 sm:p-7 space-y-6">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-5 border-b border-[#EAE0C8]">
                  <div className="flex items-center gap-3.5">
                    <KenaXLogo size="md" theme="light" />
                    <div>
                      <span className="px-2.5 py-0.5 rounded-md bg-[#E6F4F1] text-[#0F766E] text-[11px] font-extrabold uppercase tracking-wider">
                        {isBn ? 'অফিসিয়াল রিপোর্ট' : 'OFFICIAL REPORT'}
                      </span>
                      <p className="text-xs text-slate-500 mt-1">
                        {isBn ? 'অনুমোদিত নির্বাহী ব্যালেন্স স্টেটমেন্ট' : 'Authorized Executive Balance Statement'}
                      </p>
                    </div>
                  </div>
                  <div className="text-left sm:text-right space-y-1 text-xs text-slate-500">
                    <p>
                      {isBn ? 'তারিখ:' : 'Date:'}{' '}
                      <strong className="text-slate-800">
                        {isBn
                          ? toBanglaDigits(new Date().toLocaleDateString('en-BD'))
                          : new Date().toLocaleDateString('en-US', { dateStyle: 'long' })}
                      </strong>
                    </p>
                    <p className="font-mono">
                      Ref:{' '}
                      <span className="font-bold text-slate-800">
                        KENAX-FIN-{dateRange.preset.toUpperCase()}-{Date.now().toString(36).toUpperCase()}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="bg-[#0F766E] rounded-xl p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-base font-extrabold">
                        {isBn ? 'আর্থিক বিবরণ ও রাজস্ব স্টেটমেন্ট' : 'Financial Performance Statement'}
                      </h4>
                      <span className="px-2.5 py-0.5 rounded-md text-[10px] font-extrabold uppercase bg-[#F2A007] text-slate-950">
                        {periodLabel}
                      </span>
                    </div>
                    <span className="text-xs text-teal-100 mt-1 block">
                      {isBn ? 'রিয়েল-টাইম নিরীক্ষিত আর্থিক ও লাভ রিপোর্ট' : 'Real-Time Audited Financial Report'}
                    </span>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-left sm:text-right tabular-nums">
                      <span className="text-xs text-[#F2A007] font-bold block uppercase">
                        {isBn ? 'প্রকৃত নিট লাভ (অর্জিত)' : 'Actual Net Profit'}
                      </span>
                      <span className="text-2xl font-extrabold text-white">
                        {formatDashboardTaka(totalNetRevenue, isBn)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
                  <div className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8]">
                    <span className="text-[11px] font-bold text-slate-500 block">
                      {isBn ? 'প্রাপ্ত নগদ টাকা' : 'Cash Received'}
                    </span>
                    <p className="text-lg font-extrabold text-[#0F766E] mt-0.5">
                      {formatDashboardTaka(totalMoneyReceived, isBn)}
                    </p>
                    <span className="text-[10px] text-slate-500">
                      {formatDashboardNumber(deliveredOrders.length, isBn)}{' '}
                      {isBn ? 'টি ডেলিভার্ড অর্ডার' : 'Delivered Orders'}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8]">
                    <span className="text-[11px] font-bold text-slate-500 block">
                      {isBn ? 'পণ্যের ক্রয়মূল্য' : 'Product Cost'}
                    </span>
                    <p className="text-lg font-extrabold text-slate-900 mt-0.5">
                      {formatDashboardTaka(totalDeliveredCost, isBn)}
                    </p>
                    <span className="text-[10px] text-slate-500">{isBn ? 'পাইকারি সোর্সিং' : 'Wholesale'}</span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8]">
                    <span className="text-[11px] font-bold text-slate-500 block">
                      {isBn ? 'পণ্যের গ্রস লাভ' : 'Gross Product Profit'}
                    </span>
                    <p className="text-lg font-extrabold text-[#0F766E] mt-0.5">
                      {formatDashboardTaka(totalProductProfit, isBn)}
                    </p>
                    <span className="text-[10px] text-slate-500">
                      {isBn
                        ? `মার্জিন ${formatDashboardNumber(productProfitMarginPercent, true)}%`
                        : `Margin ${productProfitMarginPercent}%`}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8]">
                    <span className="text-[11px] font-bold text-slate-500 block">
                      {isBn ? 'মোট পরিচালনা খরচ' : 'Operating Expenses'}
                    </span>
                    <p className="text-lg font-extrabold text-slate-900 mt-0.5">
                      {formatDashboardTaka(totalAllExpenses, isBn)}
                    </p>
                    <span className="text-[10px] text-slate-500">
                      {isBn
                        ? `কুরিয়ার: ${formatDashboardTaka(totalDeliveryExpenses, true)} · অন্যান্য: ${formatDashboardTaka(totalOtherExpenses, true)}`
                        : `Courier: ${formatDashboardTaka(totalDeliveryExpenses, false)} · Other: ${formatDashboardTaka(totalOtherExpenses, false)}`}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8]">
                    <span className="text-[11px] font-bold text-slate-500 block">
                      {isBn ? 'কুরিয়ার ও ডেলিভারি ব্যয়' : 'Courier & Delivery Cost'}
                    </span>
                    <p className="text-lg font-extrabold text-slate-900 mt-0.5">
                      {formatDashboardTaka(totalDeliveryExpenses, isBn)}
                    </p>
                    <span className="text-[10px] text-slate-500">
                      {isBn
                        ? `গ্রাহক থেকে চার্জ আদায়: ${formatDashboardTaka(totalDeliveredDeliveryChargesCollected, true)}`
                        : `Collected from buyers: ${formatDashboardTaka(totalDeliveredDeliveryChargesCollected, false)}`}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8]">
                    <span className="text-[11px] font-bold text-slate-500 block">
                      {isBn ? 'অন্যান্য আয়' : 'Other Income'}
                    </span>
                    <p className="text-lg font-extrabold text-[#0F766E] mt-0.5">
                      +{formatDashboardTaka(totalOtherProfits, isBn)}
                    </p>
                    <span className="text-[10px] text-slate-500">
                      {formatDashboardNumber(finFilteredOtherProfits.length, isBn)}{' '}
                      {isBn ? 'টি রেকর্ড' : 'Records'}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8]">
                    <span className="text-[11px] font-bold text-slate-500 block">
                      {isBn ? 'যাচাইকৃত অগ্রিম ডেলিভারি' : 'Verified Advance'}
                    </span>
                    <p className="text-lg font-extrabold text-slate-900 mt-0.5">
                      {formatDashboardTaka(totalVerifiedDeliveryAdvance, isBn)}
                    </p>
                    <span className="text-[10px] text-slate-500">
                      {formatDashboardNumber(verifiedAdvanceOrders.length, isBn)}{' '}
                      {isBn ? 'টি অনুমোদিত' : 'Verified'}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#0F766E] text-white border border-[#115E59]">
                    <span className="text-[11px] font-extrabold text-[#F2A007] block">
                      ★ {isBn ? 'প্রকৃত নিট লাভ (অর্জিত)' : 'Actual Net Profit'}
                    </span>
                    <p className="text-xl font-extrabold text-white mt-0.5">
                      {formatDashboardTaka(totalNetRevenue, isBn)}
                    </p>
                    <span className="text-[10px] text-teal-100 block truncate">
                      {isBn ? 'নগদ + অন্যান্য আয় − ক্রয় − খরচ' : 'Cash + Other − Cost − Expenses'}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#FFF6DF] border border-[#F2A007]">
                    <span className="text-[11px] font-extrabold text-[#B46900] block">
                      {isBn ? 'পাইপলাইন ফোরকাস্ট (সম্ভাব্য)' : 'Pipeline Forecast'}
                    </span>
                    <p className="text-lg font-extrabold text-slate-900 mt-0.5">
                      {formatDashboardTaka(upcomingTotalAmount, isBn)}
                    </p>
                    <span className="text-[10px] text-[#B46900] font-semibold">
                      {formatDashboardNumber(upcomingOrders.length, isBn)}{' '}
                      {isBn ? 'টি চলমান · সম্ভাব্য লাভ' : 'active · est. profit'}{' '}
                      {formatDashboardTaka(upcomingExpectedProfit, isBn)}
                    </span>
                  </div>
                </div>

                <div className="pt-5 border-t border-[#EAE0C8] flex flex-col sm:flex-row items-center justify-between gap-6">
                  <div className="space-y-2 text-left max-w-md">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#E6F4F1] text-[#0F766E] text-xs font-extrabold">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{isBn ? 'অফিসিয়ালি নিরীক্ষিত ও প্রত্যয়িত' : 'OFFICIALLY AUDITED & CERTIFIED'}</span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {isBn
                        ? 'এই আর্থিক রসিদটি কেনাএক্স বিডি ই-কমার্সের রিয়েল-টাইম অডিট সততার সাথে প্রত্যয়িত।'
                        : 'This financial receipt is certified with real-time audit integrity of KenaX BD operations.'}
                    </p>
                  </div>

                  <div className="flex flex-col items-center justify-center p-3 rounded-2xl bg-[#FFF9EC] border border-[#EAE0C8]">
                    <div className="relative w-32 h-32 rounded-full border-4 border-[#0F766E] flex items-center justify-center bg-white p-2">
                      <div className="absolute inset-1 rounded-full border border-dashed border-[#0F766E] pointer-events-none" />
                      <div className="text-center">
                        <span className="block text-[7px] font-black text-[#0F766E] uppercase tracking-wider">
                          {isBn ? 'কেনাএক্স বিডি অফিসিয়াল সিল' : 'KENAX BD OFFICIAL SEAL'}
                        </span>
                        <span
                          className="font-serif italic font-black text-2xl text-[#0F766E] tracking-wide block my-0.5"
                          style={{ fontFamily: 'Brush Script MT, cursive, serif' }}
                        >
                          Sadik
                        </span>
                        <span className="block text-[7px] font-bold text-[#B46900] uppercase">
                          {isBn ? 'অনুমোদিত স্বাক্ষর' : 'AUTHORIZED SIGNATURE'}
                        </span>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-slate-800 mt-2">
                      {isBn ? 'অনুমোদিত স্বাক্ষরকারী' : 'Authorized Signatory'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-white border-t border-[#EAE0C8] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <span className="text-xs text-slate-500">
                {isBn ? 'কেনাএক্স বিডি ফিন্যান্সিয়াল সিস্টেম' : 'KenaX BD Financial System'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsReceiptModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#FFF9EC] hover:bg-[#F3EBD8] text-slate-700 border border-[#EAE0C8] font-bold text-xs transition-colors cursor-pointer"
                >
                  {isBn ? 'বন্ধ করুন' : 'Close'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadOverviewReceipt}
                  disabled={isGeneratingReceipt}
                  className="px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white font-extrabold text-xs transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 text-[#F2A007]" />
                  <span>
                    {isGeneratingReceipt
                      ? isBn
                        ? 'পিএনজি তৈরি হচ্ছে...'
                        : 'Generating PNG...'
                      : isBn
                      ? 'অফিসিয়াল রসিদ ডাউনলোড'
                      : 'Download Official Receipt'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
