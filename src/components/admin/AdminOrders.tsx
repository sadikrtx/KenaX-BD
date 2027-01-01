import React, { useState, useMemo, useEffect, useCallback, useRef, useDeferredValue } from 'react';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  CheckCircle,
  Clock,
  CreditCard,
  AlertCircle,
  X,
  Plus,
  ShoppingBag,
  Trash2,
  UserCheck,
  User,
  Phone,
  MapPin,
  ShieldX,
  Edit3,
  Package,
  RefreshCw,
  CheckCheck,
  Star,
  Copy,
  MessageSquare,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { hasPermission } from '../../lib/permissions';
import { MobileActionOverflowMenu } from './MobileActionOverflowMenu';
import type {
  Order,
  OrderStatus,
  UserRole,
  StaffUser,
  Product,
  OrderItem,
  SiteSettings,
  CourierFraudReport,
  ActivityLog,
  BlockedIpEntry,
  StockLog,
  IncompleteOrderRecord,
  CartActivity,
  OrderPresenceRecord,
} from '../../types/index.ts';
import {
  computeSuggestedModerator,
  type LiveTeamMemberStatus,
} from '../../lib/staffPresenceService';
import {
  acquireOrderLock,
  buildOrderLockedErrorMessage,
  createPresenceSessionId,
  forceOrExpiredTakeoverOrderLock,
  getOrderActiveLock,
  joinOrderWaitQueue,
  sendTakeoverRequest,
  type PresenceActor,
} from '../../lib/orderPresenceService';
import {
  buildOrderIdGapReport,
  groupMissingGapEntriesIntoRanges,
} from '../../utils/orderIntegrityAudit';
import {
  buildContinuousOrderTrendSeries,
  computeConfirmedOrdersKpis,
  type OrderTrendRangeDays,
} from '../../utils/ordersAnalyticsHelpers';
import { getOptimizedImageUrl, handleImageError } from '../../utils/imageOptimizer';
import {
  checkCourierFraud,
  formatAdvanceDeliveryMessage,
  normalizePhoneForCourier,
  hasConfiguredCourierApi,
  getCachedCourierFraud,
} from '../../lib/courierFraudService';
import {
  getStaffOrdersTableLayoutFromDB,
  saveStaffOrdersTableLayoutToDB,
} from '../../lib/firebase';
import { dispatchFakeOrderAlerts } from '../../lib/fakeOrderAlertService';
import { generateWhatsAppDirectLink } from '../../lib/whatsappService';
import { useOrderSeenState } from '../../lib/orderSeenService';
import { toBanglaDigits } from '../../utils/orderStatusMachine';
import { buildPhoneCustomerId, normalizePhoneKey } from '../../utils/customerPhoneIdentity';
import {
  resolveAreaToDeliveryZone,
  computeCourierKhataSummary,
} from '../../utils/deliveryZoneHelper';
import { isUnifiedTestOrder } from '../../utils/salesAnalytics';
import {
  RETURN_REASON_OPTIONS,
  applyReturnReasonsToOrderItems,
  summarizeReturnReasonsForOrder,
} from '../../utils/returnAnalytics';
import { useCourierIntegrationStatus } from '../../hooks/useCourierIntegrationStatus';
import {
  loadCappedRecentChecks,
  saveToCappedRecentChecks,
} from './AdminCourierFraudChecker';

import {
  type OrderTabId,
  type OrderColumnId,
  type OrderColumnLayout,
  type OrderFiltersState,
  type OrderDateRangePreset,
  ORDER_STATUS_TABS,
  ESSENTIAL_ORDER_COLUMNS,
  DEFAULT_ORDER_COLUMN_LAYOUT,
  INITIAL_ORDER_FILTERS,
  sanitizeOrderColumnLayout,
  getOrderedVisibleColumns,
  reorderColumnList,
  computeOrderStatusCounts,
  computeDuplicateMaps,
  applyOrderFilters,
  validateStatusTransition,
  isCriticalStatus,
  exportOrdersToCsv,
  getOrderTabBucket,
  scopeOrdersForStaff,
  filterOrdersByDate,
  compareOrderIds,
  mergeFraudReportMapIfChanged,
  pruneOrderSelectionIfChanged,
} from './orders/orderHelpers';
import { OrderStatusTabs } from './orders/OrderStatusTabs';
import { OrderFilterToolbar } from './orders/OrderFilterToolbar';
import { OrderBulkActionBar } from './orders/OrderBulkActionBar';
import { OrderTable } from './orders/OrderTable';
import { OrderTeamStrip } from './orders/OrderTeamStrip';
import { OrderLockedModal } from './orders/OrderLockedModal';
import { CourierCheckDetailsModal } from './orders/CourierCheckDonut';
import { CourierSelectorModal } from './orders/CourierSelectorModal';
import {
  OrderDetailWorkspace,
  type OrderStatusUpdateOptions,
  type OrderWorkspaceMode,
} from './orders/detail';
import { BatchInvoiceModal } from './orders/BatchInvoiceModal';
import {
  SaasKpiBarsCard,
  SaasLineAreaChart,
  CollapsibleAnalyticsPanel,
  SAAS_CHART_COLORS,
} from './charts/AdminCharts';
import { searchOrdersInFirestore } from '../../lib/firestorePagination';
import { adminDataCache } from '../../lib/adminCache';
import { buildAdminUrlWithDestination } from '../../utils/adminRoutingGuard';
import {
  getCurrentNavId,
  loadNavViewSnapshot,
  saveNavViewSnapshot,
  loadRouteStateFallback,
  saveRouteStateFallback,
  pushNavHistory,
  replaceNavHistory,
  navigateBackOrFallback,
  useHistoryModal,
  restoreNavScroll,
} from '../../utils/navigationHistory';

interface AdminOrdersProps {
  orders: Order[];
  products?: Product[];
  staffList?: StaffUser[];
  onUpdateOrderStatus: (
    orderId: string,
    newStatus: OrderStatus,
    courierName?: string,
    trackingNumber?: string,
    handledByStaff?: { id?: string; name?: string; role?: string },
    adminNotes?: string,
    trackingUrl?: string,
    options?: OrderStatusUpdateOptions
  ) => void;
  onUpdateOrder?: (orderId: string, updates: Partial<Order>) => void;
  onVerifyPayment: (orderId: string) => void;
  onPrintInvoice: (order: Order) => void;
  onAddOrder?: (newOrder: Order) => Promise<Order | void> | Order | void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  initialScope?:
    | 'all'
    | 'pending'
    | 'confirmed'
    | 'processing'
    | 'delivered'
    | 'cancelled'
    | 'rejected'
    | 'fake_order'
    | 'my_orders';
  settings?: SiteSettings;
  onUpdateSettings?: (settings: SiteSettings) => Promise<void> | void;
  blockedIps?: BlockedIpEntry[];
  onBlockIp?: (params: {
    ip: string;
    customerName?: string;
    reason?: string;
    sourceOrderId?: string;
  }) => Promise<void>;
  isConfirmedOrdersTab?: boolean;
  initialSearchQuery?: string;
  initialOpenOrderId?: string | null;
  onClearInitialOpenOrderId?: () => void;
  initialCreatePrefill?: Order | null;
  onClearInitialCreatePrefill?: () => void;
  onNavigateToOrdersWithSearch?: (searchQuery: string) => void;
  onNavigateToIntegration?: () => void;
  onOpenProductPerformance?: (productId: string) => void;
  onOpenCustomerPerformance?: (customerKey: string) => void;
  activityLogs?: ActivityLog[];
  stockLogs?: StockLog[];
  incompleteOrders?: IncompleteOrderRecord[];
  cartActivities?: CartActivity[];
  onCancelCreatePrefill?: () => void;
  onRecordAudit?: (
    action: string,
    module: string,
    targetId: string,
    details: string,
    meta?: {
      orderId?: string;
      productId?: string;
      fromStatus?: string;
      toStatus?: string;
      staffEmail?: string;
      source?: string;
    }
  ) => void;
  initialTabOverride?: OrderTabId | null;
  onClearInitialTabOverride?: () => void;
  initialOpenCreateModal?: boolean;
  onClearInitialOpenCreateModal?: () => void;
  cacheScope?: string;
  isLoading?: boolean;
  liveTeamPresence?: LiveTeamMemberStatus[];
  allOrderPresencesMap?: Record<string, OrderPresenceRecord>;
  presenceNowTick?: number;
  liveNewOrdersCount?: number;
  onDismissLiveNewOrders?: () => void;
}

const COLUMNS_LAYOUT_STORAGE_PREFIX = 'kenax_admin_order_columns_v4';

const VALID_ORDER_TAB_IDS = new Set<string>(ORDER_STATUS_TABS.map((t) => t.id));
const VALID_DATE_PRESETS = new Set<OrderDateRangePreset>([
  'all',
  'today',
  'yesterday',
  'last_7_days',
  'last_30_days',
  'custom',
]);

interface ParsedOrdersUrlState {
  hasExplicitParams: boolean;
  activeTab?: OrderTabId;
  searchQuery?: string;
  dateRange?: OrderDateRangePreset;
  dateFrom?: string;
  dateTo?: string;
  showTestOrdersOnly?: boolean;
  sortBy?: 'createdAt' | 'totalAmount' | 'id';
  sortDir?: 'asc' | 'desc';
  currentPage?: number;
  rowsPerPage?: number;
  ipFilterOverride?: string;
  filters?: OrderFiltersState;
}

function parseOrdersStateFromUrl(searchStr?: string): ParsedOrdersUrlState {
  try {
    const raw =
      typeof searchStr === 'string'
        ? searchStr
        : typeof window !== 'undefined'
        ? window.location.search
        : '';
    const params = new URLSearchParams(raw);
    const filterKeys: Array<keyof OrderFiltersState> = [
      'payment',
      'channel',
      'address',
      'onlinePayment',
      'adNetwork',
      'siteUpdate',
      'duplicates',
      'orderCheck',
    ];
    const orderParamKeys = [
      'status',
      'q',
      'date',
      'from',
      'to',
      'test',
      'sortBy',
      'sortDir',
      'page',
      'limit',
      'ipFilter',
      ...filterKeys,
    ];
    const hasExplicitParams = orderParamKeys.some((k) => params.has(k));

    const statusParam = (params.get('status') || '').toLowerCase();
    const activeTab = VALID_ORDER_TAB_IDS.has(statusParam)
      ? (statusParam as OrderTabId)
      : undefined;

    const searchQuery = params.has('q') ? params.get('q') || '' : undefined;

    const dateParam = (params.get('date') || '').toLowerCase() as OrderDateRangePreset;
    const dateRange = VALID_DATE_PRESETS.has(dateParam) ? dateParam : undefined;
    const dateFrom = params.get('from') || undefined;
    const dateTo = params.get('to') || undefined;

    const testParam = params.get('test');
    const showTestOrdersOnly =
      testParam === null ? undefined : testParam === '1' || testParam === 'true';

    const sortByParam = params.get('sortBy');
    const sortBy =
      sortByParam === 'createdAt' || sortByParam === 'totalAmount' || sortByParam === 'id'
        ? sortByParam
        : undefined;

    const sortDirParam = params.get('sortDir');
    const sortDir =
      sortDirParam === 'asc' || sortDirParam === 'desc' ? sortDirParam : undefined;

    const pageNum = parseInt(params.get('page') || '', 10);
    const currentPage = Number.isFinite(pageNum) && pageNum > 0 ? pageNum : undefined;

    const limitNum = parseInt(params.get('limit') || '', 10);
    const rowsPerPage =
      [10, 25, 50, 100].includes(limitNum) ? limitNum : undefined;

    const ipFilterOverride = params.get('ipFilter') || undefined;

    const hasAnyFilterParam = filterKeys.some((k) => params.has(k));
    const filters: OrderFiltersState | undefined = hasAnyFilterParam
      ? {
          payment: params.get('payment') || 'all',
          channel: params.get('channel') || 'all',
          address: params.get('address') || 'all',
          onlinePayment: params.get('onlinePayment') || 'all',
          adNetwork: params.get('adNetwork') || 'all',
          siteUpdate: params.get('siteUpdate') || 'all',
          duplicates: params.get('duplicates') || 'all',
          orderCheck: params.get('orderCheck') || 'all',
        }
      : undefined;

    return {
      hasExplicitParams,
      activeTab,
      searchQuery,
      dateRange,
      dateFrom,
      dateTo,
      showTestOrdersOnly,
      sortBy,
      sortDir,
      currentPage,
      rowsPerPage,
      ipFilterOverride,
      filters,
    };
  } catch {
    return { hasExplicitParams: false };
  }
}

export const AdminOrders: React.FC<AdminOrdersProps> = ({
  orders = [],
  products = [],
  staffList = [],
  onUpdateOrderStatus,
  onUpdateOrder,
  onVerifyPayment,
  onPrintInvoice,
  onAddOrder,
  currentRole,
  currentStaff,
  initialScope,
  settings,
  onUpdateSettings,
  blockedIps = [],
  onBlockIp,
  isConfirmedOrdersTab = false,
  initialSearchQuery = '',
  initialOpenOrderId = null,
  onClearInitialOpenOrderId,
  initialCreatePrefill = null,
  onClearInitialCreatePrefill,
  onNavigateToOrdersWithSearch,
  onNavigateToIntegration,
  onOpenProductPerformance,
  onOpenCustomerPerformance,
  activityLogs = [],
  stockLogs = [],
  incompleteOrders = [],
  cartActivities = [],
  onCancelCreatePrefill,
  initialTabOverride = null,
  onClearInitialTabOverride,
  initialOpenCreateModal = false,
  onClearInitialOpenCreateModal,
  cacheScope,
  isLoading = false,
  liveTeamPresence = [],
  allOrderPresencesMap = {},
  presenceNowTick = Date.now(),
  liveNewOrdersCount = 0,
  onDismissLiveNewOrders,
}) => {
  const [myOrdersOnly, setMyOrdersOnly] = useState<boolean>(initialScope === 'my_orders');
  const [lockedModalOrderId, setLockedModalOrderId] = useState<string | null>(null);
  const [lockedModalBusyAction, setLockedModalBusyAction] = useState<'wait' | 'takeover' | 'force' | null>(null);
  const [claimingOrderId, setClaimingOrderId] = useState<string | null>(null);
  const [openOrderReadOnly, setOpenOrderReadOnly] = useState<boolean>(false);
  const listSessionIdRef = useRef<string>(createPresenceSessionId());

  const currentPresenceActor: PresenceActor | null = useMemo(() => {
    if (!currentStaff?.id) return null;
    return {
      staffId: currentStaff.id,
      staffName: currentStaff.name || currentStaff.email || 'স্টাফ',
      staffRole: String(currentStaff.role || currentRole || 'moderator'),
      avatar: currentStaff.avatar,
      sessionId: listSessionIdRef.current,
    };
  }, [currentStaff?.id, currentStaff?.name, currentStaff?.email, currentStaff?.role, currentStaff?.avatar, currentRole]);

  const suggestedModerator = useMemo(
    () => computeSuggestedModerator(liveTeamPresence),
    [liveTeamPresence]
  );

  const [isGapReportOpen, setIsGapReportOpen] = useState(false);
  const [gapReferencedOnly, setGapReferencedOnly] = useState(false);
  const [expandedGapRangeIds, setExpandedGapRangeIds] = useState<Record<string, boolean>>({});
  const [trendRangeDays, setTrendRangeDays] = useState<OrderTrendRangeDays>(30);
  const gapReport = useMemo(
    () =>
      buildOrderIdGapReport({
        orders,
        stockLogs,
        incompleteOrders,
        cartActivities,
        activityLogs,
      }),
    [orders, stockLogs, incompleteOrders, cartActivities, activityLogs]
  );
  const gapRanges = useMemo(
    () =>
      groupMissingGapEntriesIntoRanges(
        [...gapReport.missingEntries, ...gapReport.otherMissingReferencedIds],
        { referencedOnly: gapReferencedOnly }
      ),
    [gapReport.missingEntries, gapReport.otherMissingReferencedIds, gapReferencedOnly]
  );
  const effectiveCacheScope =
    cacheScope || adminDataCache.makeScope(currentStaff?.id || currentStaff?.email || 'staff', currentRole);
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const isConfirmedOrdersSection = isConfirmedOrdersTab || initialScope === 'confirmed';

  // RBAC capabilities
  const isSuperAdmin = currentRole === 'super_admin' || currentStaff?.role === 'super_admin';
  const staffCustomPerms = currentStaff?.permissions;

  const canCreateOrder = hasPermission(currentRole, staffCustomPerms, 'orders.create');
  const canEditOrder = hasPermission(currentRole, staffCustomPerms, 'orders.edit');
  const canChangeStatus = hasPermission(currentRole, staffCustomPerms, 'orders.status');
  const canCancelOrder = hasPermission(currentRole, staffCustomPerms, 'orders.cancel');
  const canVerifyPayment = hasPermission(currentRole, staffCustomPerms, 'payments.verify');
  const canMarkSpam =
    isSuperAdmin ||
    currentRole === 'admin' ||
    currentRole === 'manager' ||
    hasPermission(currentRole, staffCustomPerms, 'orders.manage');

  // Core UI state (URL params take priority on load/reload over fallback snapshot)
  const ordersRouteFallbackKey = isConfirmedOrdersSection ? 'admin:confirmed-orders' : 'admin:orders';
  const initialUrlState = useMemo(() => parseOrdersStateFromUrl(), []);
  const initialOrdersSnapshot = useMemo(() => {
    const navSnap = loadNavViewSnapshot(getCurrentNavId())?.ordersState;
    if (navSnap) return navSnap;
    return loadRouteStateFallback<Record<string, any>>(ordersRouteFallbackKey);
  }, [ordersRouteFallbackKey]);

  const resolveInitialTab = (): OrderTabId => {
    if (initialTabOverride) return initialTabOverride;
    if (initialSearchQuery) return 'all';
    if (initialUrlState.activeTab) return initialUrlState.activeTab;
    if (initialOrdersSnapshot?.activeTab) return initialOrdersSnapshot.activeTab as OrderTabId;
    if (isConfirmedOrdersSection) return 'confirmed';
    if (initialScope === 'processing') return 'processing';
    if (initialScope === 'delivered') return 'delivered';
    if (initialScope === 'cancelled' || initialScope === 'rejected') return 'cancelled';
    if (initialScope === 'fake_order') return 'spam';
    return 'all';
  };

  const [activeTab, setActiveTab] = useState<OrderTabId>(resolveInitialTab);

  useEffect(() => {
    if (initialTabOverride) {
      setActiveTab(initialTabOverride);
      setCurrentPage(1);
      onClearInitialTabOverride?.();
    }
  }, [initialTabOverride, onClearInitialTabOverride]);

  const [searchQuery, setSearchQuery] = useState(
    initialSearchQuery ||
      (initialUrlState.searchQuery !== undefined
        ? initialUrlState.searchQuery
        : !initialTabOverride
        ? initialOrdersSnapshot?.searchQuery || ''
        : '')
  );
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [filters, setFilters] = useState<OrderFiltersState>(
    initialSearchQuery
      ? INITIAL_ORDER_FILTERS
      : initialUrlState.filters || initialOrdersSnapshot?.filters || INITIAL_ORDER_FILTERS
  );
  const [dateRange, setDateRange] = useState<OrderDateRangePreset>(
    initialSearchQuery
      ? 'all'
      : initialUrlState.dateRange || initialOrdersSnapshot?.dateRange || 'all'
  );
  const [dateFrom, setDateFrom] = useState<string>(
    initialSearchQuery
      ? ''
      : initialUrlState.dateFrom ?? initialOrdersSnapshot?.dateFrom ?? ''
  );
  const [dateTo, setDateTo] = useState<string>(
    initialSearchQuery
      ? ''
      : initialUrlState.dateTo ?? initialOrdersSnapshot?.dateTo ?? ''
  );
  const [ipFilterOverride, setIpFilterOverride] = useState<string>(
    initialSearchQuery
      ? 'all'
      : initialUrlState.ipFilterOverride || initialOrdersSnapshot?.ipFilterOverride || 'all'
  );
  const [sortBy, setSortBy] = useState<'createdAt' | 'totalAmount' | 'id'>(
    initialUrlState.sortBy || initialOrdersSnapshot?.sortBy || 'createdAt'
  );
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(
    initialUrlState.sortDir || initialOrdersSnapshot?.sortDir || 'desc'
  );
  const [currentPage, setCurrentPage] = useState<number>(
    initialUrlState.currentPage ||
      (Number(initialOrdersSnapshot?.currentPage) > 0 ? Number(initialOrdersSnapshot?.currentPage) : 1)
  );
  const [rowsPerPage, setRowsPerPage] = useState<number>(
    initialUrlState.rowsPerPage ||
      (Number(initialOrdersSnapshot?.rowsPerPage) > 0 ? Number(initialOrdersSnapshot?.rowsPerPage) : 10)
  );

  // Per-staff column layout (order + visibility), persisted in localStorage + Firestore
  const staffPrefKey = useMemo(() => {
    const raw = currentStaff?.id || currentStaff?.email || currentRole || 'default';
    return String(raw).replace(/[^a-zA-Z0-9._-]/g, '_');
  }, [currentStaff?.id, currentStaff?.email, currentRole]);

  const localLayoutStorageKey = `${COLUMNS_LAYOUT_STORAGE_PREFIX}:${staffPrefKey}`;

  const readLocalColumnLayout = useCallback((storageKey: string): OrderColumnLayout => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        return sanitizeOrderColumnLayout(parsed);
      }
    } catch {}
    return DEFAULT_ORDER_COLUMN_LAYOUT;
  }, []);

  const [columnLayout, setColumnLayout] = useState<OrderColumnLayout>(() =>
    readLocalColumnLayout(`${COLUMNS_LAYOUT_STORAGE_PREFIX}:${String(currentStaff?.id || currentStaff?.email || currentRole || 'default').replace(/[^a-zA-Z0-9._-]/g, '_')}`)
  );

  // Sync per-staff saved layout from localStorage and Firestore when staff identity changes
  useEffect(() => {
    let cancelled = false;
    setColumnLayout(readLocalColumnLayout(localLayoutStorageKey));

    const remoteStaffId = currentStaff?.id || currentStaff?.email || '';
    if (remoteStaffId) {
      getStaffOrdersTableLayoutFromDB(remoteStaffId)
        .then((remoteLayout) => {
          if (cancelled || !remoteLayout) return;
          const sanitized = sanitizeOrderColumnLayout(remoteLayout);
          setColumnLayout(sanitized);
          try {
            localStorage.setItem(localLayoutStorageKey, JSON.stringify(sanitized));
          } catch {}
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [localLayoutStorageKey, currentStaff?.id, currentStaff?.email, readLocalColumnLayout]);

  const persistColumnLayout = useCallback(
    (nextLayout: OrderColumnLayout) => {
      const sanitized = sanitizeOrderColumnLayout(nextLayout);
      try {
        localStorage.setItem(localLayoutStorageKey, JSON.stringify(sanitized));
      } catch {}
      const remoteStaffId = currentStaff?.id || currentStaff?.email || '';
      if (remoteStaffId) {
        saveStaffOrdersTableLayoutToDB(remoteStaffId, sanitized).catch(() => {});
      }
    },
    [localLayoutStorageKey, currentStaff?.id, currentStaff?.email]
  );

  const orderedVisibleColumns = useMemo(
    () => getOrderedVisibleColumns(columnLayout),
    [columnLayout]
  );

  const handleToggleColumn = useCallback(
    (colId: OrderColumnId) => {
      if (ESSENTIAL_ORDER_COLUMNS.includes(colId)) return;
      setColumnLayout((prev) => {
        const isHidden = prev.hidden.includes(colId);
        const nextHidden = isHidden
          ? prev.hidden.filter((id) => id !== colId)
          : [...prev.hidden, colId];
        const next = sanitizeOrderColumnLayout({
          order: prev.order,
          hidden: nextHidden,
          layoutVersion: prev.layoutVersion,
        });
        persistColumnLayout(next);
        return next;
      });
    },
    [persistColumnLayout]
  );

  const handleReorderColumns = useCallback(
    (fromIndex: number, toIndex: number) => {
      setColumnLayout((prev) => {
        const nextOrder = reorderColumnList(prev.order, fromIndex, toIndex);
        if (nextOrder === prev.order) return prev;
        const next = sanitizeOrderColumnLayout({
          order: nextOrder,
          hidden: prev.hidden,
          layoutVersion: prev.layoutVersion,
        });
        persistColumnLayout(next);
        return next;
      });
    },
    [persistColumnLayout]
  );

  const handleResetColumns = useCallback(() => {
    const next = sanitizeOrderColumnLayout(DEFAULT_ORDER_COLUMN_LAYOUT);
    setColumnLayout(next);
    persistColumnLayout(next);
  }, [persistColumnLayout]);

  useEffect(() => {
    if (initialSearchQuery) {
      setSearchQuery(initialSearchQuery);
      setActiveTab('all');
      setFilters(INITIAL_ORDER_FILTERS);
      setIpFilterOverride('all');
      setCurrentPage(1);
    }
  }, [initialSearchQuery]);

  // Targeted single-field Firestore order lookup for searches (ID, tracking, mobile) without full-collection reads
  const [remoteSearchedOrders, setRemoteSearchedOrders] = useState<Order[]>([]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 4) {
      setRemoteSearchedOrders([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchOrdersInFirestore(effectiveCacheScope, q)
        .then((matches) => {
          if (!cancelled) setRemoteSearchedOrders(matches);
        })
        .catch(() => {});
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, effectiveCacheScope]);

  const [showTestOrdersOnly, setShowTestOrdersOnly] = useState<boolean>(
    Boolean(
      !initialSearchQuery &&
        (initialUrlState.showTestOrdersOnly !== undefined
          ? initialUrlState.showTestOrdersOnly
          : initialOrdersSnapshot?.showTestOrdersOnly)
    )
  );

  // Per-staff seen state ("নতুন" badge + header count + Mark all read)
  const { isOrderSeen, markOrderSeen, markAllSeen } = useOrderSeenState(currentStaff, currentRole);

  // Live refresh timestamp & manual refresh state
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date>(() => new Date());
  const [isRefreshingOrders, setIsRefreshingOrders] = useState(false);

  useEffect(() => {
    setLastUpdatedAt(new Date());
  }, [orders]);

  // Scoped base orders BEFORE test-only toggle (Reseller exclusion + Moderator isolation + targeted Firestore search merge)
  const baseScopedOrders = useMemo(() => {
    const mergedInput =
      remoteSearchedOrders.length > 0 && searchQuery.trim().length >= 4
        ? (() => {
            const byId = new Map<string, Order>();
            (orders || []).forEach((o) => {
              if (o?.id) byId.set(o.id, o);
            });
            remoteSearchedOrders.forEach((o) => {
              if (o?.id && !byId.has(o.id)) byId.set(o.id, o);
            });
            return Array.from(byId.values());
          })()
        : orders || [];

    return scopeOrdersForStaff(mergedInput, currentRole, currentStaff);
  }, [orders, remoteSearchedOrders, searchQuery, currentRole, currentStaff]);

  const testOrdersCount = useMemo(
    () => baseScopedOrders.filter((o) => isUnifiedTestOrder(o)).length,
    [baseScopedOrders]
  );

  const unseenOrdersCount = useMemo(
    () => baseScopedOrders.filter((o) => !isOrderSeen(o)).length,
    [baseScopedOrders, isOrderSeen]
  );

  // Apply test-only toggle
  const scopedOrders = useMemo(() => {
    if (!showTestOrdersOnly) return baseScopedOrders;
    return baseScopedOrders.filter((o) => isUnifiedTestOrder(o));
  }, [baseScopedOrders, showTestOrdersOnly]);

  // Apply Date Filter BEFORE status counts so BOTH status tab counts and rows reflect date filter
  const dateFilteredOrders = useMemo(
    () => filterOrdersByDate(scopedOrders, dateRange, dateFrom, dateTo),
    [scopedOrders, dateRange, dateFrom, dateTo]
  );

  // Courier fraud checks map (by orderId and session-cached by phone)
  const [fraudReports, setFraudReports] = useState<Record<string, CourierFraudReport>>({});
  const [fraudReportsByPhone, setFraudReportsByPhone] = useState<Record<string, CourierFraudReport>>({});
  const [loadingCourierPhones, setLoadingCourierPhones] = useState<Set<string>>(() => new Set());
  const [checkingFraudFor, setCheckingFraudFor] = useState<string | null>(null);
  const [selectedFraudModalReport, setSelectedFraudModalReport] = useState<{
    report: CourierFraudReport | null;
    order: Order;
  } | null>(null);

  const { hubStatusMap: courierHubStatusMap } = useCourierIntegrationStatus();
  const courierApiConfigured = useMemo(
    () => hasConfiguredCourierApi(settings, courierHubStatusMap, orders),
    [settings, courierHubStatusMap, orders]
  );

  // Toast notifications
  const [toastMessage, setToastMessage] = useState<{ text: string; tone?: 'success' | 'error' } | null>(null);
  const showSaveNotification = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    setToastMessage({ text, tone });
    setTimeout(() => {
      setToastMessage((curr) => (curr?.text === text ? null : curr));
    }, 3600);
  }, []);

  // Confirmation Modal for critical operations (no browser alert/confirm)
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'danger' | 'primary';
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  // Return Reason Picker Modal when marking Returned from table / bulk bar
  const [returnReasonDialog, setReturnReasonDialog] = useState<{
    mode: 'single' | 'bulk';
    order?: Order;
    nextStatus: OrderStatus;
    sharedReason: string;
    perItemReasons: Record<number, string>;
    error: string | null;
  } | null>(null);

  // Server query sync state for paginated endpoint verification
  const [serverQueryInfo, setServerQueryInfo] = useState<{
    orders: Order[];
    total: number;
    page: number;
    totalPages: number;
    counts: Record<OrderTabId, number>;
    active: boolean;
  } | null>(null);

  const [refreshTick, setRefreshTick] = useState(0);

  const handleManualRefresh = useCallback(() => {
    setIsRefreshingOrders(true);
    setRefreshTick((t) => t + 1);
    setLastUpdatedAt(new Date());
    try {
      window.dispatchEvent(new CustomEvent('kenax_orders_manual_refresh'));
    } catch {}
    window.setTimeout(() => {
      setIsRefreshingOrders(false);
    }, 650);
  }, []);

  // Periodic background refresh pulse while viewing list so timestamps and fresh orders stay current
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setRefreshTick((t) => t + 1);
      setLastUpdatedAt(new Date());
      try {
        window.dispatchEvent(new CustomEvent('kenax_orders_manual_refresh'));
      } catch {}
    }, 45000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({
      status: activeTab,
      search: searchQuery.trim(),
      date: dateRange,
      dateFrom: dateFrom.trim(),
      dateTo: dateTo.trim(),
      testOnly: showTestOrdersOnly ? '1' : '0',
      payment: filters.payment,
      channel: filters.channel,
      address: filters.address,
      onlinePayment: filters.onlinePayment,
      adNetwork: filters.adNetwork,
      siteUpdate: filters.siteUpdate,
      duplicates: filters.duplicates,
      orderCheck: filters.orderCheck,
      sortBy,
      sortDir,
      page: String(currentPage),
      limit: String(rowsPerPage),
      role: String(currentRole || 'super_admin'),
      staffId: String(currentStaff?.id || ''),
      staffName: String(currentStaff?.name || ''),
    });

    fetch(`/api/orders/manage?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.orders)) return;
        setServerQueryInfo({
          orders: data.orders,
          total: data.total ?? data.orders.length,
          page: data.page ?? currentPage,
          totalPages: data.totalPages ?? 1,
          counts: data.counts,
          active: true,
        });
      })
      .catch(() => {
        // Keep client fallback seamlessly
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    searchQuery,
    filters,
    dateRange,
    dateFrom,
    dateTo,
    showTestOrdersOnly,
    sortBy,
    sortDir,
    currentPage,
    rowsPerPage,
    currentRole,
    currentStaff?.id,
    currentStaff?.name,
    orders.length,
    refreshTick,
  ]);

  // Client computed duplicate map, status counts & filtered list (always synced with live React state)
  const duplicateMaps = useMemo(
    () => computeDuplicateMaps(scopedOrders, settings),
    [scopedOrders, settings]
  );
  const clientStatusCounts = useMemo(
    () => computeOrderStatusCounts(dateFilteredOrders),
    [dateFilteredOrders]
  );

  const myOrdersCount = useMemo(() => {
    if (!currentStaff?.id) return 0;
    return dateFilteredOrders.filter(
      (o) =>
        o.handledByStaffId === currentStaff.id ||
        o.lockByStaffId === currentStaff.id ||
        (currentStaff.name &&
          o.handledByStaffName &&
          o.handledByStaffName.trim().toLowerCase() === currentStaff.name.trim().toLowerCase())
    ).length;
  }, [dateFilteredOrders, currentStaff?.id, currentStaff?.name]);

  const filteredOrders = useMemo(() => {
    let list = applyOrderFilters(
      dateFilteredOrders,
      activeTab,
      deferredSearchQuery,
      filters,
      duplicateMaps,
      fraudReports,
      ipFilterOverride,
      fraudReportsByPhone,
      blockedIps
    );

    if (myOrdersOnly && currentStaff?.id) {
      list = list.filter(
        (o) =>
          o.handledByStaffId === currentStaff.id ||
          o.lockByStaffId === currentStaff.id ||
          (currentStaff.name &&
            o.handledByStaffName &&
            o.handledByStaffName.trim().toLowerCase() === currentStaff.name.trim().toLowerCase())
      );
    }

    const sorted = [...list].sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      if (sortBy === 'totalAmount') {
        return ((a.totalAmount || 0) - (b.totalAmount || 0)) * dir;
      }
      if (sortBy === 'id') {
        return compareOrderIds(a, b) * dir;
      }
      const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      if (bTime !== aTime) return (aTime - bTime) * dir;
      return compareOrderIds(a, b) * dir;
    });

    return sorted;
  }, [
    dateFilteredOrders,
    activeTab,
    deferredSearchQuery,
    filters,
    duplicateMaps,
    fraudReports,
    ipFilterOverride,
    fraudReportsByPhone,
    blockedIps,
    myOrdersOnly,
    currentStaff?.id,
    currentStaff?.name,
    sortBy,
    sortDir,
  ]);

  // Status tab counts always reflect the exact same date-filtered, staff-scoped dataset shown in the list
  const effectiveCounts = clientStatusCounts;

  const totalFilteredRows = filteredOrders.length;
  const totalPages = Math.max(1, Math.ceil(totalFilteredRows / rowsPerPage));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedOrders = useMemo(() => {
    const start = (safeCurrentPage - 1) * rowsPerPage;
    return filteredOrders.slice(start, start + rowsPerPage);
  }, [filteredOrders, safeCurrentPage, rowsPerPage]);

  // Automatic background Courier Check per unique phone number when a courier API is configured
  useEffect(() => {
    if (!courierApiConfigured) return;

    let cancelled = false;
    const phoneToOrderIds = new Map<string, string[]>();

    for (const order of paginatedOrders) {
      const rawPhone = order.deliveryMobile || order.customerMobile || order.phone || '';
      const normPhone = normalizePhoneForCourier(rawPhone);
      if (!normPhone || normPhone.length < 10) continue;
      const list = phoneToOrderIds.get(normPhone) || [];
      list.push(order.id);
      phoneToOrderIds.set(normPhone, list);
    }

    if (phoneToOrderIds.size === 0) return;

    // 1. Hydrate immediately from session cache without network calls
    const hydratedByPhone: Record<string, CourierFraudReport> = {};
    const hydratedByOrder: Record<string, CourierFraudReport> = {};
    const uncachedPhones: string[] = [];

    for (const [normPhone, orderIds] of phoneToOrderIds.entries()) {
      const cached = getCachedCourierFraud(normPhone);
      if (cached) {
        hydratedByPhone[normPhone] = cached;
        for (const oid of orderIds) {
          hydratedByOrder[oid] = cached;
        }
      } else {
        uncachedPhones.push(normPhone);
      }
    }

    if (Object.keys(hydratedByPhone).length > 0) {
      setFraudReportsByPhone((prev) => mergeFraudReportMapIfChanged(prev, hydratedByPhone));
      setFraudReports((prev) => mergeFraudReportMapIfChanged(prev, hydratedByOrder));
    }

    if (uncachedPhones.length === 0) return;

    // 2. Fetch uncached unique phones in small batches (5 concurrent)
    const runBatches = async () => {
      const BATCH_SIZE = 5;
      for (let i = 0; i < uncachedPhones.length; i += BATCH_SIZE) {
        if (cancelled) return;
        const batch = uncachedPhones.slice(i, i + BATCH_SIZE);

        setLoadingCourierPhones((prev) => {
          if (batch.every((p) => prev.has(p))) return prev;
          const next = new Set(prev);
          batch.forEach((p) => next.add(p));
          return next;
        });

        await Promise.all(
          batch.map(async (normPhone) => {
            try {
              const rep = await checkCourierFraud(normPhone);
              if (cancelled || rep.checkFailed || !rep.checkedAt) return;
              const orderIds = phoneToOrderIds.get(normPhone) || [];
              setFraudReportsByPhone((prev) =>
                mergeFraudReportMapIfChanged(prev, { [normPhone]: rep })
              );
              setFraudReports((prev) => {
                if (orderIds.length === 0) return prev;
                const patch: Record<string, CourierFraudReport> = {};
                for (const oid of orderIds) {
                  patch[oid] = rep;
                }
                return mergeFraudReportMapIfChanged(prev, patch);
              });
              saveToCappedRecentChecks(rep, loadCappedRecentChecks(orders));
            } catch {
              // Silent fallback: neutral grey ring remains intact
            } finally {
              if (!cancelled) {
                setLoadingCourierPhones((prev) => {
                  if (!prev.has(normPhone)) return prev;
                  const next = new Set(prev);
                  next.delete(normPhone);
                  return next;
                });
              }
            }
          })
        );
      }
    };

    runBatches();

    return () => {
      cancelled = true;
    };
  }, [
    paginatedOrders,
    courierApiConfigured,
  ]);

  // Row selection & Bulk operations
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [isBulkBusy, setIsBulkBusy] = useState(false);
  const [batchPrintOrders, setBatchPrintOrders] = useState<Order[]>([]);
  const [batchPrintDocType, setBatchPrintDocType] = useState<import('../../types').OrderPrintDocumentType>('half_invoice');
  const [bulkBookingOrders, setBulkBookingOrders] = useState<Order[]>([]);

  // Clear invalid selections when page/filter changes
  useEffect(() => {
    const validIds = new Set(scopedOrders.map((o) => o.id));
    setSelectedOrderIds((prev) => pruneOrderSelectionIfChanged(prev, validIds));
  }, [scopedOrders]);

  const handleToggleSelectAll = () => {
    const pageIds = paginatedOrders.map((o) => o.id);
    const allChecked = pageIds.length > 0 && pageIds.every((id) => selectedOrderIds.includes(id));
    if (allChecked) {
      setSelectedOrderIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedOrderIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleToggleSelectRow = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  // Rebuilt Order Details Workspace State (view | edit | create on the same page)
  const targetOrdersTab = isConfirmedOrdersSection ? 'confirmed-orders' : 'orders';
  const [drawerOrder, setDrawerOrder] = useState<Order | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlOrderId = params.get('orderId');
      const targetId = initialOpenOrderId || urlOrderId;
      if (targetId) {
        return orders.find((o) => o.id === targetId) || null;
      }
    } catch {}
    return null;
  });
  const [workspaceMode, setWorkspaceMode] = useState<OrderWorkspaceMode>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const mode = params.get('orderMode');
      if (mode === 'edit' || mode === 'create') return mode;
    } catch {}
    return 'view';
  });
  const [isWorkspaceCreateOpen, setIsWorkspaceCreateOpen] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('orderMode') === 'create';
    } catch {}
    return false;
  });
  const [createPrefillOrder, setCreatePrefillOrder] = useState<Order | null>(null);

  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const ordersListStateRef = useRef<Record<string, any>>({});
  ordersListStateRef.current = {
    activeTab,
    searchQuery,
    filters,
    dateRange,
    dateFrom,
    dateTo,
    ipFilterOverride,
    sortBy,
    sortDir,
    currentPage,
    rowsPerPage,
    showTestOrdersOnly,
  };

  // Persist current list filters/pagination & sync cleanly to URL query params (bidirectional)
  const didSyncInitialListUrlRef = useRef(false);
  useEffect(() => {
    const stateSnapshot = {
      activeTab,
      searchQuery,
      filters,
      dateRange,
      dateFrom,
      dateTo,
      ipFilterOverride,
      sortBy,
      sortDir,
      currentPage,
      rowsPerPage,
      showTestOrdersOnly,
    };
    saveRouteStateFallback(ordersRouteFallbackKey, stateSnapshot);
    if (!drawerOrder && !isWorkspaceCreateOpen) {
      saveNavViewSnapshot(getCurrentNavId(), { ordersState: stateSnapshot });
      if (!didSyncInitialListUrlRef.current) {
        didSyncInitialListUrlRef.current = true;
      }
      try {
        const defaultTab: OrderTabId = isConfirmedOrdersSection ? 'confirmed' : 'all';
        const nextUrl = buildAdminUrlWithDestination(window.location.href, {
          tab: targetOrdersTab,
          extraParams: {
            status: activeTab !== defaultTab ? activeTab : null,
            q: searchQuery.trim() ? searchQuery.trim() : null,
            date: dateRange !== 'all' ? dateRange : null,
            from: dateRange === 'custom' && dateFrom ? dateFrom : null,
            to: dateRange === 'custom' && dateTo ? dateTo : null,
            test: showTestOrdersOnly ? '1' : null,
            sortBy: sortBy !== 'createdAt' ? sortBy : null,
            sortDir: sortBy !== 'createdAt' || sortDir !== 'desc' ? sortDir : null,
            page: currentPage > 1 ? String(currentPage) : null,
            limit: rowsPerPage !== 10 ? String(rowsPerPage) : null,
            ipFilter: ipFilterOverride !== 'all' ? ipFilterOverride : null,
            payment: filters.payment !== 'all' ? filters.payment : null,
            channel: filters.channel !== 'all' ? filters.channel : null,
            address: filters.address !== 'all' ? filters.address : null,
            onlinePayment: filters.onlinePayment !== 'all' ? filters.onlinePayment : null,
            adNetwork: filters.adNetwork !== 'all' ? filters.adNetwork : null,
            siteUpdate: filters.siteUpdate !== 'all' ? filters.siteUpdate : null,
            duplicates: filters.duplicates !== 'all' ? filters.duplicates : null,
            orderCheck: filters.orderCheck !== 'all' ? filters.orderCheck : null,
          },
        });
        const currentRelative = `${window.location.pathname}${window.location.search}`;
        if (nextUrl !== currentRelative) {
          replaceNavHistory(nextUrl, {
            routeKey: `admin:${targetOrdersTab}`,
            snapshotPatch: { view: 'admin-dashboard', tab: targetOrdersTab, ordersState: stateSnapshot },
          });
        }
      } catch {}
    }
  }, [
    activeTab,
    searchQuery,
    filters,
    dateRange,
    dateFrom,
    dateTo,
    ipFilterOverride,
    sortBy,
    sortDir,
    currentPage,
    rowsPerPage,
    showTestOrdersOnly,
    drawerOrder,
    isWorkspaceCreateOpen,
    ordersRouteFallbackKey,
    targetOrdersTab,
    isConfirmedOrdersSection,
  ]);

  // Open prefilled create workspace when navigated from Incomplete Orders
  useEffect(() => {
    if (!initialCreatePrefill) return;
    const nextUrl = buildAdminUrlWithDestination(window.location.href, {
      tab: targetOrdersTab,
      extraParams: { orderId: null, orderMode: 'create' },
    });
    pushNavHistory(nextUrl, {
      routeKey: 'admin:order-create',
      snapshotBeforeLeave: {
        view: 'admin-dashboard',
        tab: targetOrdersTab,
        ordersState: ordersListStateRef.current,
      },
    });
    setDrawerOrder(null);
    setWorkspaceMode('create');
    setCreatePrefillOrder(initialCreatePrefill);
    setIsWorkspaceCreateOpen(true);
    onClearInitialCreatePrefill?.();
  }, [initialCreatePrefill, onClearInitialCreatePrefill, targetOrdersTab]);

  // Open order directly when navigated from Customer Performance / Payments / Cart Activities / Refresh URL
  useEffect(() => {
    let targetId = initialOpenOrderId;
    if (!targetId) {
      try {
        const params = new URLSearchParams(window.location.search);
        const urlOrderId = params.get('orderId');
        if (urlOrderId && !drawerOrder && !isWorkspaceCreateOpen) {
          targetId = urlOrderId;
        }
      } catch {}
    }
    if (!targetId) return;
    const match = orders.find((o) => o.id === targetId);
    if (match) {
      let nextMode: OrderWorkspaceMode = 'view';
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('orderMode') === 'edit') nextMode = 'edit';
      } catch {}
      markOrderSeen(match.id);
      setIsWorkspaceCreateOpen(false);
      setCreatePrefillOrder(null);
      setWorkspaceMode(nextMode);
      setDrawerOrder(match);
      if (initialOpenOrderId) {
        onClearInitialOpenOrderId?.();
      }
    }
  }, [initialOpenOrderId, orders, onClearInitialOpenOrderId, drawerOrder, isWorkspaceCreateOpen, markOrderSeen]);

  // Sync browser Back/Forward inside Orders (order details <-> list, restoring filters & scroll, unmounting workspace to release lock)
  useEffect(() => {
    const onOrdersPopState = (event: PopStateEvent) => {
      try {
        const params = new URLSearchParams(window.location.search);
        const urlTab = params.get('tab');
        if (urlTab && urlTab !== targetOrdersTab && urlTab !== 'orders' && urlTab !== 'confirmed-orders') {
          return;
        }
        const urlOrderId = params.get('orderId');
        const urlOrderMode = params.get('orderMode');
        if (urlOrderMode === 'create') {
          setDrawerOrder(null);
          setWorkspaceMode('create');
          setIsWorkspaceCreateOpen(true);
        } else if (urlOrderId) {
          const match = ordersRef.current.find((o) => o.id === urlOrderId) || null;
          if (match) markOrderSeen(match.id);
          setIsWorkspaceCreateOpen(false);
          setCreatePrefillOrder(null);
          setWorkspaceMode(urlOrderMode === 'edit' ? 'edit' : 'view');
          setDrawerOrder(match);
        } else {
          setDrawerOrder(null);
          setIsWorkspaceCreateOpen(false);
          setCreatePrefillOrder(null);
          setWorkspaceMode('view');
          const snap = loadNavViewSnapshot((event.state as any)?.__knxNavId || getCurrentNavId());
          const restored = snap?.ordersState;
          const parsedFromUrl = parseOrdersStateFromUrl(window.location.search);
          if (parsedFromUrl.hasExplicitParams) {
            const defaultTab: OrderTabId = isConfirmedOrdersSection ? 'confirmed' : 'all';
            setActiveTab(parsedFromUrl.activeTab || defaultTab);
            setSearchQuery(parsedFromUrl.searchQuery || '');
            setFilters(parsedFromUrl.filters || INITIAL_ORDER_FILTERS);
            setDateRange(parsedFromUrl.dateRange || 'all');
            setDateFrom(parsedFromUrl.dateFrom || '');
            setDateTo(parsedFromUrl.dateTo || '');
            setIpFilterOverride(parsedFromUrl.ipFilterOverride || 'all');
            setSortBy(parsedFromUrl.sortBy || 'createdAt');
            setSortDir(parsedFromUrl.sortDir || 'desc');
            setCurrentPage(parsedFromUrl.currentPage || 1);
            setRowsPerPage(parsedFromUrl.rowsPerPage || 10);
            setShowTestOrdersOnly(Boolean(parsedFromUrl.showTestOrdersOnly));
          } else if (restored) {
            if (restored.activeTab) setActiveTab(restored.activeTab as OrderTabId);
            if (typeof restored.searchQuery === 'string') setSearchQuery(restored.searchQuery);
            if (restored.filters) setFilters(restored.filters);
            if (restored.dateRange) setDateRange(restored.dateRange);
            if (typeof restored.dateFrom === 'string') setDateFrom(restored.dateFrom);
            if (typeof restored.dateTo === 'string') setDateTo(restored.dateTo);
            if (typeof restored.ipFilterOverride === 'string') setIpFilterOverride(restored.ipFilterOverride);
            if (restored.sortBy) setSortBy(restored.sortBy);
            if (restored.sortDir) setSortDir(restored.sortDir);
            if (typeof restored.currentPage === 'number') setCurrentPage(restored.currentPage);
            if (typeof restored.rowsPerPage === 'number') setRowsPerPage(restored.rowsPerPage);
            if (typeof restored.showTestOrdersOnly === 'boolean') setShowTestOrdersOnly(restored.showTestOrdersOnly);
          }
          if (snap) {
            restoreNavScroll(snap.scrollY ?? 0, snap.mainScrollTop ?? 0);
          }
        }
      } catch {}
    };
    window.addEventListener('popstate', onOrdersPopState);
    return () => window.removeEventListener('popstate', onOrdersPopState);
  }, [targetOrdersTab, isConfirmedOrdersSection, markOrderSeen]);

  // Keep drawerOrder synced when orders update
  useEffect(() => {
    if (!drawerOrder) return;
    const latest = orders.find((o) => o.id === drawerOrder.id);
    if (latest && latest !== drawerOrder) setDrawerOrder(latest);
  }, [orders, drawerOrder]);

  const enterOrderWorkspace = useCallback(
    (order: Order, mode: OrderWorkspaceMode, readOnly: boolean) => {
      markOrderSeen(order.id);
      const nextUrl = buildAdminUrlWithDestination(window.location.href, {
        tab: targetOrdersTab,
        extraParams: { orderId: order.id, orderMode: readOnly ? 'view' : mode },
      });
      pushNavHistory(nextUrl, {
        routeKey: 'admin:order-detail',
        snapshotBeforeLeave: {
          view: 'admin-dashboard',
          tab: targetOrdersTab,
          ordersState: ordersListStateRef.current,
        },
      });
      setIsWorkspaceCreateOpen(false);
      setOpenOrderReadOnly(readOnly);
      setWorkspaceMode(readOnly ? 'view' : mode);
      setDrawerOrder(order);
    },
    [markOrderSeen, targetOrdersTab]
  );

  // If the current staff has the OrderLockedModal open and a takeover request is accepted, auto-enter the order!
  useEffect(() => {
    if (!lockedModalOrderId || !currentStaff?.id) return;
    const ord = orders.find((o) => o.id === lockedModalOrderId);
    if (!ord) {
      setLockedModalOrderId(null);
      return;
    }
    const activeLock = getOrderActiveLock(ord, presenceNowTick);
    if (activeLock && activeLock.staffId === currentStaff.id) {
      setLockedModalOrderId(null);
      enterOrderWorkspace(ord, 'view', false);
    }
  }, [lockedModalOrderId, orders, currentStaff?.id, presenceNowTick, enterOrderWorkspace]);

  const handleOpenOrderDrawer = async (
    order: Order,
    _focus: 'overview' | 'notes' | 'timeline' = 'overview',
    requestedMode: OrderWorkspaceMode = 'view'
  ) => {
    const activeLock = getOrderActiveLock(order, presenceNowTick);
    if (activeLock && currentStaff?.id && activeLock.staffId !== currentStaff.id) {
      setLockedModalOrderId(order.id);
      return;
    }

    if (currentPresenceActor) {
      const lockRes = await acquireOrderLock(order.id, currentPresenceActor, {
        inEditMode: requestedMode === 'edit',
        claimHandledBy: true,
      });
      if (!lockRes.acquired && lockRes.holder && lockRes.holder.staffId !== currentPresenceActor.staffId) {
        setLockedModalOrderId(order.id);
        return;
      }
    }

    enterOrderWorkspace(order, requestedMode, false);
  };

  // Part 3.1: "আমি নিচ্ছি" claim button on free orders without opening page
  const handleClaimOrder = async (order: Order) => {
    if (!currentPresenceActor) return;
    setClaimingOrderId(order.id);
    try {
      const res = await acquireOrderLock(order.id, currentPresenceActor, {
        claimHandledBy: true,
        inEditMode: false,
      });
      if (res.acquired) {
        showSaveNotification(`অর্ডার #${order.siteOrderNumber || order.id} আপনার হাতে নেওয়া হয়েছে।`);
      } else if (res.holder) {
        showSaveNotification(buildOrderLockedErrorMessage(res.holder.staffName), 'error');
        setLockedModalOrderId(order.id);
      }
    } finally {
      setClaimingOrderId(null);
    }
  };

  // Handlers for Staff Assignment, Status Change, Fulfillment Change, Internal Notes
  const handleAssignStaff = async (order: Order, staff: StaffUser | null) => {
    const activeLock = getOrderActiveLock(order, presenceNowTick);
    if (activeLock && currentStaff?.id && activeLock.staffId !== currentStaff.id) {
      showSaveNotification(buildOrderLockedErrorMessage(activeLock.staffName), 'error');
      return;
    }
    const staffId = staff?.id || '';
    const staffName = staff?.name || '';
    const staffRole = staff?.role || '';

    if (onUpdateOrder) {
      onUpdateOrder(order.id, {
        handledByStaffId: staffId,
        handledByStaffName: staffName,
        handledByStaffRole: staffRole,
      });
    }

    try {
      await fetch(`/api/orders/${encodeURIComponent(order.id)}/assign`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staffId,
          staffName,
          staffRole,
          actorName: currentStaff?.name || 'Admin',
        }),
      });
      setRefreshTick((t) => t + 1);
    } catch {}

    showSaveNotification(
      staff
        ? `Order #${order.id} assigned to ${staff.name}.`
        : `Order #${order.id} unassigned.`
    );
  };

  const executeStatusChange = (
    order: Order,
    nextStatus: OrderStatus,
    extraOptions?: OrderStatusUpdateOptions,
    adminNotesOverride?: string
  ) => {
    const activeStaff = currentStaff
      ? { id: currentStaff.id, name: currentStaff.name, role: currentStaff.role }
      : undefined;

    onUpdateOrderStatus(
      order.id,
      nextStatus,
      order.courierName,
      order.trackingNumber,
      activeStaff,
      adminNotesOverride,
      order.trackingUrl,
      extraOptions
    );

    if (nextStatus === 'Spam' || nextStatus === 'Fake Order') {
      dispatchFakeOrderAlerts({
        order: { ...order, isFakeOrder: true, orderStatus: nextStatus },
        staff: currentStaff,
        note: `Marked as ${nextStatus} by Staff`,
      }).catch(() => {});
    }

    setRefreshTick((t) => t + 1);
    showSaveNotification(`Order #${order.id} updated to "${nextStatus}".`);
  };

  const handleChangeStatus = (order: Order, nextStatus: OrderStatus) => {
    const activeLock = getOrderActiveLock(order, presenceNowTick);
    if (activeLock && currentStaff?.id && activeLock.staffId !== currentStaff.id) {
      showSaveNotification(buildOrderLockedErrorMessage(activeLock.staffName), 'error');
      return;
    }

    if (!canChangeStatus) {
      showSaveNotification('You do not have permission to change order status.', 'error');
      return;
    }

    if ((order.orderStatus || '').toLowerCase() === (nextStatus || '').toLowerCase()) {
      return;
    }

    const validation = validateStatusTransition(order, nextStatus, isSuperAdmin, currentRole, isBn);
    if (!validation.allowed) {
      showSaveNotification(validation.reason || 'Status transition not allowed.', 'error');
      return;
    }

    if (String(nextStatus || '').trim().toLowerCase() === 'returned') {
      setReturnReasonDialog({
        mode: 'single',
        order,
        nextStatus,
        sharedReason: '',
        perItemReasons: {},
        error: null,
      });
      return;
    }

    const critical = isCriticalStatus(nextStatus);
    const displayNum = order.siteOrderNumber ? `#${order.siteOrderNumber}` : `#${order.id}`;
    setConfirmDialog({
      title: isBn ? `স্ট্যাটাস পরিবর্তন নিশ্চিত করুন (${nextStatus})` : `Confirm Status Change to ${nextStatus}`,
      description: isBn
        ? `অর্ডার ${displayNum}-এর স্ট্যাটাস "${order.orderStatus || 'Pending'}" থেকে "${nextStatus}"-এ পরিবর্তন করতে চান?`
        : `Are you sure you want to change order ${displayNum} from "${order.orderStatus || 'Pending'}" to "${nextStatus}"?`,
      confirmLabel: isBn ? `হ্যাঁ, ${nextStatus} করুন` : `Yes, Set ${nextStatus}`,
      tone: critical ? 'danger' : 'primary',
      onConfirm: () => {
        executeStatusChange(order, nextStatus);
        setConfirmDialog(null);
      },
    });
  };

  const handleChangeFulfillment = (order: Order, nextFulfillment: string) => {
    if (!onUpdateOrder) return;
    onUpdateOrder(order.id, {
      fulfillmentStatus: nextFulfillment,
    });
    setRefreshTick((t) => t + 1);
    showSaveNotification(`Order #${order.id} fulfillment set to "${nextFulfillment}".`);
  };

  const handleUnfakeOrder = (order: Order) => {
    if (!isSuperAdmin) {
      showSaveNotification('Only Super Admin can restore Spam / Fake orders.', 'error');
      return;
    }
    const activeStaff = currentStaff
      ? { id: currentStaff.id, name: currentStaff.name, role: currentStaff.role }
      : { id: 'super_admin', name: 'Super Admin', role: 'super_admin' };
    onUpdateOrderStatus(
      order.id,
      'Pending',
      order.courierName,
      order.trackingNumber,
      activeStaff,
      'Restored from Spam / Fake Order to Valid Order by Super Admin'
    );
    setRefreshTick((t) => t + 1);
    showSaveNotification(`Order #${order.id} restored to Pending.`);
  };

  // Bulk handlers using /api/orders/bulk + local App state sync
  const runBulkAction = async (
    payload: {
      action: 'assign_staff' | 'change_status' | 'mark_spam';
      status?: OrderStatus;
      staffId?: string;
      staffName?: string;
      staffRole?: string;
      returnReason?: string;
    }
  ) => {
    if (selectedOrderIds.length === 0) return;
    setIsBulkBusy(true);
    try {
      const res = await fetch('/api/orders/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderIds: selectedOrderIds,
          ...payload,
          actorName: currentStaff?.name || 'Admin',
          actorRole: currentStaff?.role || currentRole || 'super_admin',
        }),
      });
      const data = await res.json();

      const updatedIds: string[] = Array.isArray(data?.updatedIds) ? data.updatedIds : selectedOrderIds;
      const skipped: Array<{ id: string; reason: string }> = Array.isArray(data?.skipped) ? data.skipped : [];

      // Sync React App state immediately
      updatedIds.forEach((id) => {
        const ord = scopedOrders.find((o) => o.id === id);
        if (!ord) return;
        if (payload.action === 'assign_staff' && onUpdateOrder) {
          onUpdateOrder(id, {
            handledByStaffId: payload.staffId || '',
            handledByStaffName: payload.staffName || '',
            handledByStaffRole: payload.staffRole || '',
          });
        } else if (payload.action === 'change_status' || payload.action === 'mark_spam') {
          const target = payload.action === 'mark_spam' ? 'Spam' : (payload.status || 'Confirmed');
          const bulkReason = payload.returnReason?.trim();
          const isReturnTarget = String(target).toLowerCase() === 'returned' && Boolean(bulkReason);
          const updatedItems = isReturnTarget
            ? applyReturnReasonsToOrderItems(ord, {}, bulkReason)
            : undefined;
          onUpdateOrderStatus(
            id,
            target,
            ord.courierName,
            ord.trackingNumber,
            currentStaff ? { id: currentStaff.id, name: currentStaff.name, role: currentStaff.role } : undefined,
            isReturnTarget ? bulkReason : undefined,
            ord.trackingUrl,
            isReturnTarget
              ? {
                  returnDisposition: bulkReason === 'ড্যামেজ' ? 'damaged' : 'restock',
                  preservePayment: true,
                  extraUpdates: {
                    ...(updatedItems && updatedItems.length > 0 ? { items: updatedItems } : {}),
                    returnReason: bulkReason,
                  },
                }
              : undefined
          );
        }
      });

      setSelectedOrderIds([]);
      setRefreshTick((t) => t + 1);

      if (skipped.length > 0) {
        showSaveNotification(
          `Updated ${updatedIds.length} orders. Skipped ${skipped.length} (${skipped[0].reason}).`
        );
      } else {
        showSaveNotification(`Successfully updated ${updatedIds.length} selected orders.`);
      }
    } catch (err) {
      console.error('Bulk order update failed:', err);
      showSaveNotification('Bulk order update failed. Please try again.', 'error');
    } finally {
      setIsBulkBusy(false);
    }
  };

  const handleBulkAssignStaff = (staff: StaffUser | null) => {
    runBulkAction({
      action: 'assign_staff',
      staffId: staff?.id || '',
      staffName: staff?.name || '',
      staffRole: staff?.role || '',
    });
  };

  const handleBulkChangeStatus = (nextStatus: OrderStatus) => {
    if (String(nextStatus || '').trim().toLowerCase() === 'returned') {
      setReturnReasonDialog({
        mode: 'bulk',
        nextStatus,
        sharedReason: '',
        perItemReasons: {},
        error: null,
      });
      return;
    }
    const isCritical = isCriticalStatus(nextStatus);
    setConfirmDialog({
      title: isBn
        ? `বাল্ক স্ট্যাটাস পরিবর্তন: ${nextStatus}`
        : `Bulk Change to ${nextStatus}`,
      description: isBn
        ? `নির্বাচিত ${toBanglaDigits(selectedOrderIds.length)}টি অর্ডারে "${nextStatus}" প্রয়োগ করতে চান?`
        : `Apply "${nextStatus}" to ${selectedOrderIds.length} selected orders? Protected terminal orders will be skipped safely.`,
      confirmLabel: isBn ? `নিশ্চিত করুন (${nextStatus})` : `Confirm ${nextStatus}`,
      tone: isCritical ? 'danger' : 'primary',
      onConfirm: () => {
        setConfirmDialog(null);
        runBulkAction({ action: 'change_status', status: nextStatus });
      },
    });
  };

  const handleBulkMarkSpam = () => {
    setConfirmDialog({
      title: 'Mark Selected Orders as Spam',
      description: `Mark ${selectedOrderIds.length} selected order(s) as Spam? Delivered orders will be protected and skipped.`,
      confirmLabel: 'Mark as Spam',
      tone: 'danger',
      onConfirm: () => {
        setConfirmDialog(null);
        runBulkAction({ action: 'mark_spam' });
      },
    });
  };

  const handleBulkExport = () => {
    const selected = scopedOrders.filter((o) => selectedOrderIds.includes(o.id));
    exportOrdersToCsv(selected, 'kenax-selected-orders');
    showSaveNotification(`Exported ${selected.length} orders to CSV.`);
  };

  const handleBulkPrint = (
    docType: import('../../types').OrderPrintDocumentType = 'half_invoice'
  ) => {
    const selected = scopedOrders.filter((o) => selectedOrderIds.includes(o.id));
    if (selected.length === 0) return;
    setBatchPrintDocType(docType);
    setBatchPrintOrders(selected);
  };

  const handleBulkPrintInvoices = () => {
    handleBulkPrint('half_invoice');
  };

  // Open Courier Check details modal immediately on donut click
  const handleOpenCourierDetails = (
    order: Order,
    existingReport: CourierFraudReport | null,
    e?: React.MouseEvent
  ) => {
    if (e) e.stopPropagation();
    const rawPhone = order.deliveryMobile || order.customerMobile || order.phone || '';
    const normPhone = normalizePhoneForCourier(rawPhone);
    const resolvedReport =
      existingReport ||
      fraudReports[order.id] ||
      (normPhone ? fraudReportsByPhone[normPhone] : null) ||
      (normPhone ? getCachedCourierFraud(normPhone) : null) ||
      null;

    setSelectedFraudModalReport({ order, report: resolvedReport });

    // If courier API is configured and we don't have a session report yet, fetch silently for the modal
    if (courierApiConfigured && normPhone.length >= 10 && !resolvedReport) {
      handleCheckFraud(order, undefined, false);
    }
  };

  // Courier Fraud & Check handler (manual refresh or action menu trigger)
  const handleCheckFraud = async (
    order: Order,
    e?: React.MouseEvent,
    forceFresh: boolean = true
  ) => {
    if (e) e.stopPropagation();
    const phone = order.deliveryMobile || order.customerMobile || order.phone || '';
    const normPhone = normalizePhoneForCourier(phone);
    if (!normPhone || normPhone.length < 10) {
      setSelectedFraudModalReport({ order, report: null });
      return;
    }

    if (!courierApiConfigured) {
      setSelectedFraudModalReport({
        order,
        report: fraudReports[order.id] || fraudReportsByPhone[normPhone] || null,
      });
      return;
    }

    setCheckingFraudFor(order.id);
    try {
      const rep = await checkCourierFraud(normPhone, {
        forceFresh,
      });
      if (rep.checkFailed || !rep.checkedAt) {
        setSelectedFraudModalReport({ order, report: null });
        showSaveNotification(
          rep.riskReason ||
            (isBn
              ? 'কুরিয়ার ফ্রড চেক API এখন সাড়া দিচ্ছে না।'
              : 'Courier fraud check API did not respond.'),
          'error'
        );
        return;
      }
      setFraudReportsByPhone((prev) => ({ ...prev, [normPhone]: rep }));
      setFraudReports((prev) => ({ ...prev, [order.id]: rep }));
      saveToCappedRecentChecks(rep, loadCappedRecentChecks(orders));
      if (onUpdateOrder && rep.totalOrders > 0) {
        onUpdateOrder(order.id, {
          courierCheckStatus:
            rep.riskLevel === 'safe'
              ? 'verified'
              : rep.riskLevel === 'high_risk'
              ? 'risky'
              : 'unverified',
          courierCheckSummary: {
            successRate: rep.successRate,
            totalOrders: rep.totalOrders,
            deliveredOrders: rep.deliveredOrders,
            cancelledOrders: rep.cancelledOrders,
            returnedOrders: rep.returnedOrders,
            riskLevel: rep.riskLevel,
            checkedAt: rep.checkedAt,
          },
        });
      }
      setSelectedFraudModalReport({ report: rep, order });
    } catch (err: any) {
      console.error('Fraud check error:', err);
      showSaveNotification(err?.message || 'Courier fraud check failed.', 'error');
      setSelectedFraudModalReport((prev) => prev || { order, report: null });
    } finally {
      setCheckingFraudFor(null);
    }
  };

  // A6: Inline Courier Fraud Check for Order Details (strictly inline — NEVER opens popup, NEVER writes timeline)
  const handleRunInlineFraudCheck = async (order: Order, forceFresh: boolean = false) => {
    const phone = order.deliveryMobile || order.customerMobile || order.phone || '';
    const normPhone = normalizePhoneForCourier(phone);
    if (!normPhone || normPhone.length < 10) return;

    setCheckingFraudFor(order.id);
    try {
      const rep = await checkCourierFraud(normPhone, {
        forceFresh,
      });
      if (rep.checkFailed || !rep.checkedAt) {
        setFraudReports((prev) => ({ ...prev, [order.id]: rep }));
        showSaveNotification(
          rep.riskReason || (isBn ? 'ফ্রড চেক ব্যর্থ হয়েছে।' : 'Fraud check failed.'),
          'error'
        );
        return;
      }
      setFraudReportsByPhone((prev) => ({ ...prev, [normPhone]: rep }));
      setFraudReports((prev) => ({ ...prev, [order.id]: rep }));
      saveToCappedRecentChecks(rep, loadCappedRecentChecks(orders));
      if (onUpdateOrder && rep.totalOrders > 0) {
        onUpdateOrder(order.id, {
          courierCheckStatus:
            rep.riskLevel === 'safe'
              ? 'verified'
              : rep.riskLevel === 'high_risk'
              ? 'risky'
              : 'unverified',
          courierCheckSummary: {
            successRate: rep.successRate,
            totalOrders: rep.totalOrders,
            deliveredOrders: rep.deliveredOrders,
            cancelledOrders: rep.cancelledOrders,
            returnedOrders: rep.returnedOrders,
            riskLevel: rep.riskLevel,
            checkedAt: rep.checkedAt,
          },
        });
      }
    } catch (err) {
      console.error('Inline fraud check error:', err);
    } finally {
      setCheckingFraudFor(null);
    }
  };

  const handleSendAdvanceFeeWhatsApp = (order: Order, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const phone = order.customerMobile || order.deliveryMobile;
    if (!phone) return;
    const cleanPhone = normalizePhoneForCourier(phone);
    const intlPhone = cleanPhone.startsWith('0') ? `88${cleanPhone}` : `880${cleanPhone}`;
    const amount = settings?.advanceDeliveryFeeAmount || 120;
    const bkashNumberForMsg =
      settings?.paymentGateways?.find((g) => g.id === 'bkash' || g.name.toLowerCase().includes('bkash'))?.accountNumber ||
      settings?.bkashNumber ||
      settings?.whatsappNumber ||
      '01887713212';
    const nagadNumberForMsg =
      settings?.paymentGateways?.find((g) => g.id === 'nagad' || g.name.toLowerCase().includes('nagad'))?.accountNumber ||
      settings?.nagadNumber ||
      settings?.whatsappNumber ||
      '01887713212';
    const msg = formatAdvanceDeliveryMessage(order.customerName, amount, order.id, {
      siteName: settings?.siteName || 'KenaX BD',
      bkash: bkashNumberForMsg,
      nagad: nagadNumberForMsg,
    });
    window.open(`https://wa.me/${intlPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  // IP & Map helpers (preserved cleanly)
  const getOrderEffectiveIp = (ord?: Order | null): string => {
    if (!ord) return '';
    const raw = (ord.customerIp || '').trim();
    return raw && raw !== 'N/A' && raw !== 'unknown' && raw !== 'undefined' && raw !== 'null' ? raw : '';
  };

  const [ipBlockModalTarget, setIpBlockModalTarget] = useState<string | null>(null);
  const [ipBlockReasonSelection, setIpBlockReasonSelection] = useState('Fake Orders / Fraud Investigation');
  const [ipCustomReasonText, setIpCustomReasonText] = useState('');

  // Quick Complete Incomplete Order Modal State
  const [quickCompleteOrder, setQuickCompleteOrder] = useState<Order | null>(null);
  const [completeName, setCompleteName] = useState('');
  const [completeMobile, setCompleteMobile] = useState('');
  const [completeAddress, setCompleteAddress] = useState('');
  const [completeDistrict, setCompleteDistrict] = useState('');
  const [completeDivision, setCompleteDivision] = useState('Dhaka');
  const [completeDeliveryCharge, setCompleteDeliveryCharge] = useState<number>(() =>
    resolveAreaToDeliveryZone({ district: 'Dhaka', division: 'Dhaka' }, settings).charge
  );
  const [completeNotes, setCompleteNotes] = useState('');

  const handleOpenQuickComplete = (order: Order) => {
    setQuickCompleteOrder(order);
    setCompleteName(order.deliveryName || order.customerName || '');
    setCompleteMobile(order.deliveryMobile || order.customerMobile || order.phone || '');
    setCompleteAddress(order.fullAddress || order.deliveryAddress || order.address || '');
    setCompleteDistrict(order.district || '');
    setCompleteDivision(order.division || 'Dhaka');
    const resolvedZone = resolveAreaToDeliveryZone(
      {
        district: order.district,
        division: order.division,
        upazila: order.upazila,
        area: order.area,
        fullAddress: order.fullAddress || order.deliveryAddress,
      },
      settings
    );
    setCompleteDeliveryCharge(order.deliveryCharge || resolvedZone.charge);
    setCompleteNotes(order.deliveryInstructions || order.adminNotes || '');
  };

  // Review Request Modal State (Delivered/Completed orders)
  const [reviewRequestOrder, setReviewRequestOrder] = useState<Order | null>(null);
  const [reviewRequestMessage, setReviewRequestMessage] = useState('');
  const [copiedReviewMsg, setCopiedReviewMsg] = useState(false);

  const handleOpenReviewRequest = (order: Order) => {
    const custName = order.deliveryName || order.customerName || 'সম্মানিত গ্রাহক';
    const firstItemName = order.items?.[0]?.name || 'আপনার অর্ডারকৃত পণ্যটি';
    const storeName = settings?.brandName || 'KenaX BD';
    const defaultMsg = `আসসালামু আলাইকুম ${custName}, ${storeName} থেকে অর্ডার (${order.id}) করা "${firstItemName}" নিশ্চয়ই হাতে পেয়েছেন। পণ্যটি কেমন লেগেছে তা আমাদের ওয়েবসাইটে ছোট একটি রিভিউ দিয়ে জানালে খুব উপকৃত হব! ধন্যবাদ।`;
    setReviewRequestMessage(defaultMsg);
    setCopiedReviewMsg(false);
    setReviewRequestOrder(order);
  };

  const handleCopyReviewMessage = async () => {
    try {
      await navigator.clipboard.writeText(reviewRequestMessage);
      setCopiedReviewMsg(true);
      setTimeout(() => setCopiedReviewMsg(false), 2000);
    } catch {}
  };

  const handleSaveQuickComplete = (targetStatus: 'Pending' | 'Confirmed' = 'Confirmed') => {
    if (!quickCompleteOrder) return;
    const finalName = completeName.trim() || 'Customer';
    const finalMobile = completeMobile.trim();
    const finalAddress = completeAddress.trim();
    const finalDistrict = completeDistrict.trim() || 'Dhaka';
    const finalDivision = completeDivision.trim() || 'Dhaka';
    const baseSubtotal =
      quickCompleteOrder.subtotal ||
      (quickCompleteOrder.items || []).reduce((s, i) => s + i.price * i.quantity, 0);
    const newTotal = baseSubtotal + completeDeliveryCharge - (quickCompleteOrder.discount || 0);

    if (onUpdateOrder) {
      onUpdateOrder(quickCompleteOrder.id, {
        customerName: finalName,
        deliveryName: finalName,
        customerMobile: finalMobile,
        deliveryMobile: finalMobile,
        phone: finalMobile,
        mobile: finalMobile,
        fullAddress: finalAddress,
        deliveryAddress: finalAddress,
        shippingAddress: finalAddress,
        district: finalDistrict,
        division: finalDivision,
        deliveryCharge: completeDeliveryCharge,
        totalAmount: newTotal,
        isIncompleteOrder: false,
        incompleteReason: undefined,
        missingFields: [],
        adminNotes: completeNotes || quickCompleteOrder.adminNotes,
      });
    }

    onUpdateOrderStatus(
      quickCompleteOrder.id,
      targetStatus,
      quickCompleteOrder.courierName,
      quickCompleteOrder.trackingNumber,
      currentStaff ? { id: currentStaff.id, name: currentStaff.name, role: currentStaff.role } : undefined,
      `Incomplete order details completed & saved as ${targetStatus}`
    );

    showSaveNotification(`Order #${quickCompleteOrder.id} updated and moved to ${targetStatus}.`);
    setQuickCompleteOrder(null);
  };

  // 1-Click Courier Booking Modal State
  const [bookingModalOrder, setBookingModalOrder] = useState<Order | null>(null);

  const handleOpenBookingModal = (order: Order) => {
    setBookingModalOrder(order);
  };

  // Manual Order Creation Modal State (preserved cleanly)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(Boolean(initialOpenCreateModal));

  useEffect(() => {
    if (initialOpenCreateModal) {
      setIsCreateModalOpen(true);
      onClearInitialOpenCreateModal?.();
    }
  }, [initialOpenCreateModal, onClearInitialOpenCreateModal]);
  const [custName, setCustName] = useState('');
  const [custMobile, setCustMobile] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [custDivision, setCustDivision] = useState('Dhaka');
  const [custDistrict, setCustDistrict] = useState('Dhaka');
  const [paymentOptionType, setPaymentOptionType] = useState<'cod' | 'full' | 'delivery_only'>('cod');
  const [payMethod, setPayMethod] = useState<'Cash on Delivery' | 'bKash' | 'Nagad' | 'Rocket'>('Cash on Delivery');
  const [senderMobileNumber, setSenderMobileNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [copiedPaymentNumber, setCopiedPaymentNumber] = useState<string | null>(null);
  const [delivCharge, setDelivCharge] = useState<number>(() =>
    resolveAreaToDeliveryZone({ district: 'Dhaka', division: 'Dhaka' }, settings).charge
  );
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [initialOrderStatus, setInitialOrderStatus] = useState<OrderStatus>('Confirmed');
  const [manualOrderError, setManualOrderError] = useState<string | null>(null);

  useEffect(() => {
    const resolved = resolveAreaToDeliveryZone(
      { district: custDistrict, division: custDivision, fullAddress: custAddress },
      settings
    );
    setDelivCharge(resolved.charge);
  }, [custDistrict, custDivision, custAddress, settings]);

  const courierKhataSummary = useMemo(
    () => computeCourierKhataSummary(orders, settings),
    [orders, settings]
  );

  const [productSearchQuery, setProductSearchQuery] = useState('');
  const [orderItems, setOrderItems] = useState<
    Array<{
      productId: string;
      name: string;
      price: number;
      quantity: number;
      image: string;
      selectedVariant?: string;
      selectedColor?: string;
      selectedSize?: string;
    }>
  >([]);
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [selectedQty, setSelectedQty] = useState<number>(1);
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [selectedSize, setSelectedSize] = useState<string>('');

  const activeSelectedProduct = products.find((p) => p.id === selectedProductId);

  const availableColors: string[] = useMemo(() => {
    if (!activeSelectedProduct) return [];
    const list: string[] = [];
    if (activeSelectedProduct.colors && activeSelectedProduct.colors.length > 0) {
      activeSelectedProduct.colors.forEach((c) => {
        const name = typeof c === 'string' ? c : c.name || c.colorName;
        if (name && !list.includes(name)) list.push(name);
      });
    }
    const colorVar = activeSelectedProduct.variations?.find(
      (v) => v.type === 'color' || v.name.toLowerCase() === 'color'
    );
    if (colorVar) {
      (colorVar.options || colorVar.values || []).forEach((opt) => {
        if (opt && !list.includes(opt)) list.push(opt);
      });
    }
    return list;
  }, [activeSelectedProduct]);

  const availableSizes: string[] = useMemo(() => {
    if (!activeSelectedProduct) return [];
    const list: string[] = [];
    if (activeSelectedProduct.sizes && activeSelectedProduct.sizes.length > 0) {
      activeSelectedProduct.sizes.forEach((s) => {
        if (s && !list.includes(s)) list.push(s);
      });
    }
    const sizeVar = activeSelectedProduct.variations?.find(
      (v) => v.type === 'size' || v.name.toLowerCase() === 'size'
    );
    if (sizeVar) {
      (sizeVar.options || sizeVar.values || []).forEach((opt) => {
        if (opt && !list.includes(opt)) list.push(opt);
      });
    }
    return list;
  }, [activeSelectedProduct]);

  useEffect(() => {
    if (activeSelectedProduct) {
      setSelectedColor(availableColors.length > 0 ? availableColors[0] : '');
      setSelectedSize(availableSizes.length > 0 ? availableSizes[0] : '');
    } else {
      setSelectedColor('');
      setSelectedSize('');
    }
  }, [selectedProductId, availableColors, availableSizes]);

  const bkashGw = settings?.paymentGateways?.find((g) => g.id === 'bkash' || g.name.toLowerCase().includes('bkash'));
  const nagadGw = settings?.paymentGateways?.find((g) => g.id === 'nagad' || g.name.toLowerCase().includes('nagad'));
  const rocketGw = settings?.paymentGateways?.find((g) => g.id === 'rocket' || g.name.toLowerCase().includes('rocket'));

  const paymentGatewaysInfo: Record<
    'bKash' | 'Nagad' | 'Rocket',
    { name: string; number: string; type: string; themeColor: string; borderActive: string }
  > = {
    bKash: {
      name: bkashGw?.name || 'bKash',
      number: bkashGw?.accountNumber || settings?.bkashNumber || '01887713212',
      type: `${bkashGw?.accountType || settings?.bkashType || 'Personal'} (${bkashGw?.txType || 'Send Money'})`,
      themeColor: 'text-pink-600',
      borderActive: 'border-pink-500 bg-pink-50/50 text-pink-900',
    },
    Nagad: {
      name: nagadGw?.name || 'Nagad',
      number: nagadGw?.accountNumber || settings?.nagadNumber || '01887713212',
      type: `${nagadGw?.accountType || settings?.nagadType || 'Merchant'} (${nagadGw?.txType || 'Payment'})`,
      themeColor: 'text-orange-600',
      borderActive: 'border-orange-500 bg-orange-50/50 text-orange-900',
    },
    Rocket: {
      name: rocketGw?.name || 'Rocket',
      number: rocketGw?.accountNumber || settings?.rocketNumber || '01887713212',
      type: `${rocketGw?.accountType || 'Personal'} (${rocketGw?.txType || 'Send Money'})`,
      themeColor: 'text-purple-600',
      borderActive: 'border-purple-500 bg-purple-50/50 text-purple-900',
    },
  };

  const handleSelectPaymentOptionType = (type: 'cod' | 'full' | 'delivery_only') => {
    setPaymentOptionType(type);
    if (type === 'cod') {
      setPayMethod('Cash on Delivery');
    } else if (payMethod === 'Cash on Delivery') {
      setPayMethod('bKash');
    }
  };

  const handleCopyPaymentNumber = (num: string) => {
    const cleanNum = num.replace(/[^0-9]/g, '');
    navigator.clipboard.writeText(cleanNum).catch(() => {});
    setCopiedPaymentNumber(num);
    setTimeout(() => setCopiedPaymentNumber(null), 2000);
  };

  const searchedProducts = products.filter((p) => {
    if (!productSearchQuery.trim()) return false;
    const q = productSearchQuery.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      (p.sku && p.sku.toLowerCase().includes(q)) ||
      (p.category && p.category.toLowerCase().includes(q))
    );
  });

  const handleAddProductToOrder = () => {
    if (!activeSelectedProduct) return;
    setManualOrderError(null);
    const variantParts: string[] = [];
    if (selectedColor) variantParts.push(`Color: ${selectedColor}`);
    if (selectedSize) variantParts.push(`Size: ${selectedSize}`);
    const combinedVariant = variantParts.length > 0 ? variantParts.join(' | ') : undefined;

    let itemImage =
      activeSelectedProduct.images?.[0] || 'https://images.unsplash.com/photo-1523275335684-37898b6baf30';
    if (selectedColor && activeSelectedProduct.colors) {
      const matchingColorObj = activeSelectedProduct.colors.find(
        (c) => typeof c === 'object' && (c.name === selectedColor || c.colorName === selectedColor) && c.imageUrl
      );
      if (matchingColorObj?.imageUrl) itemImage = matchingColorObj.imageUrl;
    }

    const existingIdx = orderItems.findIndex(
      (item) => item.productId === activeSelectedProduct.id && item.selectedVariant === combinedVariant
    );
    if (existingIdx > -1) {
      const updated = [...orderItems];
      updated[existingIdx].quantity += selectedQty;
      setOrderItems(updated);
    } else {
      setOrderItems([
        ...orderItems,
        {
          productId: activeSelectedProduct.id,
          name: activeSelectedProduct.name,
          price: activeSelectedProduct.price,
          quantity: selectedQty,
          image: itemImage,
          selectedVariant: combinedVariant,
          selectedColor: selectedColor || undefined,
          selectedSize: selectedSize || undefined,
        },
      ]);
    }
    setProductSearchQuery('');
    setSelectedProductId('');
    setSelectedQty(1);
    setSelectedColor('');
    setSelectedSize('');
  };

  const calculateSubtotal = () =>
    (orderItems || []).reduce((sum, item) => sum + (item?.price || 0) * (item?.quantity || 1), 0);
  const calculateTotal = () => Math.max(0, calculateSubtotal() + delivCharge - discountAmount);
  const calculateAdvancePaid = () => {
    const total = calculateTotal();
    if (paymentOptionType === 'full') return total;
    if (paymentOptionType === 'delivery_only') return delivCharge;
    return 0;
  };
  const calculateDueAmount = () => Math.max(0, calculateTotal() - calculateAdvancePaid());

  const handleCreateOrderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (orderItems.length === 0) {
      setManualOrderError('Please select at least 1 product to create this order.');
      return;
    }
    if (!custName.trim() || !custMobile.trim() || !custAddress.trim()) {
      setManualOrderError('Please fill in the customer name, mobile number, and delivery address.');
      return;
    }
    setManualOrderError(null);

    const orderId = 'ORD-' + Math.floor(100000 + Math.random() * 900000);
    const nowISO = new Date().toISOString();
    const formattedItems: OrderItem[] = orderItems.map((item) => ({
      productId: item.productId,
      productName: item.name,
      productImage: item.image,
      price: item.price,
      quantity: item.quantity,
      total: item.price * item.quantity,
      variant: item.selectedVariant,
      selectedColor: item.selectedColor,
      selectedSize: item.selectedSize,
    }));

    const computedPaid = calculateAdvancePaid();
    const computedDue = calculateDueAmount();
    const staffName = currentStaff?.name || 'Super Admin';
    const staffRole = currentStaff?.role || currentRole || 'super_admin';

    const normalizedManualPhone = normalizePhoneKey(custMobile.trim()) || custMobile.trim();
    const newOrder: Order = {
      id: orderId,
      customerId: buildPhoneCustomerId(normalizedManualPhone) || `cust-phone-${normalizedManualPhone}`,
      customerName: custName.trim(),
      customerMobile: normalizedManualPhone,
      customerEmail: '',
      deliveryName: custName.trim(),
      deliveryMobile: normalizedManualPhone,
      division: custDivision,
      district: custDistrict,
      upazila: custDistrict,
      area: custDistrict,
      fullAddress: custAddress.trim(),
      items: formattedItems,
      subtotal: calculateSubtotal(),
      deliveryCharge: delivCharge,
      discount: discountAmount,
      totalAmount: calculateTotal(),
      paymentMethod: payMethod,
      paymentOptionType,
      senderMobileNumber: senderMobileNumber.trim() || undefined,
      transactionId: transactionId.trim() || undefined,
      paidAmount: computedPaid,
      dueAmount: computedDue,
      paymentStatus:
        paymentOptionType === 'full' || paymentOptionType === 'delivery_only'
          ? transactionId.trim()
            ? 'Verified'
            : 'Pending Verification'
          : 'Paid on Delivery',
      orderStatus: initialOrderStatus,
      fulfillmentStatus: 'Unfulfilled',
      timeline: [
        {
          status: initialOrderStatus,
          timestamp: nowISO,
          note: `Manual order created by ${staffName} (${staffRole}). Advance: ৳${computedPaid}, Due: ৳${computedDue}.`,
          updatedBy: staffName,
        },
      ],
      createdAt: nowISO,
      updatedAt: nowISO,
      orderSource: 'manual',
      isAiBotOrder: false,
      source: 'Admin Manual Entry',
      sourceChannel: 'Admin Manual Entry',
      createdByStaffId: currentStaff?.id || 'staff-root',
      createdByStaffName: staffName,
      createdByStaffRole: staffRole,
      handledByStaffId: currentStaff?.id || 'staff-root',
      handledByStaffName: staffName,
      handledByStaffRole: staffRole,
    };

    if (onAddOrder) onAddOrder(newOrder);

    setIsCreateModalOpen(false);
    setCustName('');
    setCustMobile('');
    setCustAddress('');
    setOrderItems([]);
    setDiscountAmount(0);
    setSenderMobileNumber('');
    setTransactionId('');
    setProductSearchQuery('');
    setPaymentOptionType('cod');
    setPayMethod('Cash on Delivery');
    showSaveNotification(`Order #${newOrder.id} created successfully and assigned to ${staffName}!`);
  };

  // Handler wrappers for filters & pagination
  const handleSelectTab = (tabId: OrderTabId) => {
    setActiveTab(tabId);
    setCurrentPage(1);
  };

  const handleSearchChange = (q: string) => {
    setSearchQuery(q);
    setCurrentPage(1);
  };

  const handleFilterChange = (key: keyof OrderFiltersState, value: string) => {
    setFilters((prev) => {
      if (value === 'all') {
        return { ...prev, [key]: 'all' };
      }
      const existing = prev[key] === 'all' ? [] : prev[key].split(',').filter(Boolean);
      const next = existing.includes(value)
        ? existing.filter((item) => item !== value)
        : [...existing, value];
      return {
        ...prev,
        [key]: next.length === 0 ? 'all' : next.join(','),
      };
    });
    setCurrentPage(1);
  };

  const handleDateRangeChange = (preset: OrderDateRangePreset, from?: string, to?: string) => {
    setDateRange(preset);
    if (from !== undefined) setDateFrom(from);
    if (to !== undefined) setDateTo(to);
    setCurrentPage(1);
  };

  const handleClearAllFilters = () => {
    setSearchQuery('');
    setFilters(INITIAL_ORDER_FILTERS);
    setDateRange('all');
    setDateFrom('');
    setDateTo('');
    setIpFilterOverride('all');
    setMyOrdersOnly(false);
    setCurrentPage(1);
  };

  const handleSortSelect = (field: 'createdAt' | 'totalAmount' | 'id', dir: 'asc' | 'desc') => {
    setSortBy(field);
    setSortDir(dir);
    setCurrentPage(1);
  };

  const handleToggleSort = (field: 'createdAt' | 'totalAmount' | 'id') => {
    if (sortBy === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(field);
      setSortDir('desc');
    }
    setCurrentPage(1);
  };

  // LIFO browser-Back handling for all Orders modals & drawers
  useHistoryModal(isCreateModalOpen, () => {
    setIsCreateModalOpen(false);
    setManualOrderError(null);
  }, 'orders-manual-create-modal');
  useHistoryModal(Boolean(selectedFraudModalReport), () => setSelectedFraudModalReport(null), 'orders-fraud-details-modal');
  useHistoryModal(Boolean(bookingModalOrder), () => setBookingModalOrder(null), 'orders-single-booking-modal');
  useHistoryModal(bulkBookingOrders.length > 0, () => setBulkBookingOrders([]), 'orders-bulk-booking-modal');
  useHistoryModal(Boolean(quickCompleteOrder), () => setQuickCompleteOrder(null), 'orders-quick-complete-modal');
  useHistoryModal(Boolean(ipBlockModalTarget), () => setIpBlockModalTarget(null), 'orders-ip-block-modal');
  useHistoryModal(Boolean(confirmDialog), () => setConfirmDialog(null), 'orders-confirm-dialog');
  useHistoryModal(batchPrintOrders.length > 0, () => setBatchPrintOrders([]), 'orders-batch-invoice-modal');
  useHistoryModal(isGapReportOpen, () => setIsGapReportOpen(false), 'orders-id-gap-report-modal');

  return (
    <div className="space-y-3.5">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-[160] px-4 py-2.5 rounded-xl shadow-xl border text-xs font-semibold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-3 ${
            toastMessage.tone === 'error'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {toastMessage.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {drawerOrder || isWorkspaceCreateOpen ? (
        <OrderDetailWorkspace
          initialMode={isWorkspaceCreateOpen ? 'create' : workspaceMode}
          initialReadOnlyMode={isWorkspaceCreateOpen ? false : openOrderReadOnly}
          presenceRecord={drawerOrder ? allOrderPresencesMap[drawerOrder.id] || null : null}
          presenceNowTick={presenceNowTick}
          order={isWorkspaceCreateOpen ? null : drawerOrder}
          prefillOrder={isWorkspaceCreateOpen ? createPrefillOrder : null}
          allOrders={orders}
          orderedListIds={filteredOrders.map((o) => o.id)}
          products={products}
          deliveryZones={(settings?.deliveryZones || []).map((z) => ({
            id: z.id,
            name: z.name,
            division: z.name,
            charge: z.charge,
            estimatedTime: z.deliveryTime || '2-3 days',
            isActive: true,
          }))}
          settings={settings}
          currentRole={currentRole}
          currentStaff={currentStaff}
          fraudReport={
            drawerOrder
              ? fraudReports[drawerOrder.id] ||
                fraudReportsByPhone[
                  normalizePhoneForCourier(
                    drawerOrder.deliveryMobile || drawerOrder.customerMobile || drawerOrder.phone || ''
                  )
                ] ||
                undefined
              : undefined
          }
          checkingFraud={Boolean(drawerOrder && checkingFraudFor === drawerOrder.id)}
          courierApiConfigured={courierApiConfigured}
          blockedIps={blockedIps}
          canEditOrder={canEditOrder}
          canChangeStatus={canChangeStatus}
          canCancelOrder={canCancelOrder}
          canVerifyPayment={canVerifyPayment}
          isSuperAdmin={isSuperAdmin}
          isBn={isBn}
          onBack={() => {
            navigateBackOrFallback(
              (prev) =>
                (prev.routeKey === `admin:${targetOrdersTab}` ||
                  prev.routeKey === 'admin:orders' ||
                  prev.routeKey === 'admin:confirmed-orders') &&
                !prev.url.includes('orderId=') &&
                !prev.url.includes('orderMode=create'),
              () => {
                setDrawerOrder(null);
                setIsWorkspaceCreateOpen(false);
                setCreatePrefillOrder(null);
                onCancelCreatePrefill?.();
                setWorkspaceMode('view');
                const listUrl = buildAdminUrlWithDestination(window.location.href, {
                  tab: targetOrdersTab,
                  extraParams: { orderId: null, orderMode: null },
                });
                replaceNavHistory(listUrl, { routeKey: `admin:${targetOrdersTab}` });
              }
            );
          }}
          onSelectOrder={(nextOrd) => {
            markOrderSeen(nextOrd.id);
            const nextUrl = buildAdminUrlWithDestination(window.location.href, {
              tab: targetOrdersTab,
              extraParams: { orderId: nextOrd.id, orderMode: 'view' },
            });
            pushNavHistory(nextUrl, { routeKey: 'admin:order-detail' });
            setIsWorkspaceCreateOpen(false);
            setWorkspaceMode('view');
            setDrawerOrder(nextOrd);
          }}
          onUpdateOrder={async (orderId, updates) => {
            if (onUpdateOrder) {
              await onUpdateOrder(orderId, updates);
            }
            setRefreshTick((t) => t + 1);
          }}
          onUpdateOrderStatus={async (orderId, status, courier, tracking, staff, note, trackingUrl, options) => {
            await onUpdateOrderStatus(orderId, status, courier, tracking, staff, note, trackingUrl, options);
            setRefreshTick((t) => t + 1);
          }}
          onUpdateSettings={onUpdateSettings}
          onBlockIp={onBlockIp}
          onAddOrder={onAddOrder}
          onCheckCourier={(ord) => handleRunInlineFraudCheck(ord, true)}
          onRunInlineFraudCheck={handleRunInlineFraudCheck}
          onOpenCourierBooking={(ord) => handleOpenBookingModal(ord)}
          onNavigateToIntegration={onNavigateToIntegration}
          onOpenProductPerformance={onOpenProductPerformance}
          onOpenCustomerPerformance={onOpenCustomerPerformance}
          onRefreshOrder={() => setRefreshTick((t) => t + 1)}
        />
      ) : (
        <>
          {/* Part 1.3: Live Online Team Strip at top of Orders page */}
          <OrderTeamStrip
            teamMembers={liveTeamPresence}
            currentStaffId={currentStaff?.id}
            onClickLockedOrder={(ordId) => {
              const target = orders.find((o) => o.id === ordId || o.siteOrderNumber === ordId);
              if (target) handleOpenOrderDrawer(target, 'overview');
            }}
          />

          {/* Clean Page Top Header Bar outside the table card */}
          <div
            data-testid="orders-page-header"
            className="flex flex-wrap items-center justify-between gap-2 px-0.5"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1 md:flex-initial">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight truncate">
                {isConfirmedOrdersSection
                  ? isBn
                    ? 'কনফার্মড অর্ডার'
                    : 'Confirmed Orders'
                  : isBn
                  ? 'অর্ডার ম্যানেজমেন্ট'
                  : 'Orders Management'}
              </h1>

              {/* Part 3.8: Live Newly Arrived Orders Badge */}
              {liveNewOrdersCount > 0 && (
                <button
                  type="button"
                  data-testid="live-new-orders-badge"
                  onClick={() => {
                    setSortBy('createdAt');
                    setSortDir('desc');
                    setCurrentPage(1);
                    onDismissLiveNewOrders?.();
                  }}
                  className="h-7 px-2.5 rounded-full bg-[#0F766E] hover:bg-[#0D655E] text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer shrink-0"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#F2A007] animate-pulse" />
                  <span>+{toBanglaDigits(liveNewOrdersCount)} নতুন অর্ডার</span>
                </button>
              )}

              {/* Unseen / New Orders Summary Chip */}
              <span
                className={`h-7 px-2.5 rounded-lg border text-[11.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 ${
                  unseenOrdersCount > 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                    : 'bg-slate-50 border-slate-200 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
                }`}
              >
                <span>
                  {isBn
                    ? `নতুন: ${toBanglaDigits(unseenOrdersCount)}`
                    : `New: ${unseenOrdersCount}`}
                </span>
              </span>

              {/* Desktop-only Mark All Read button (Mobile houses this inside "⋯" overflow menu) */}
              <button
                type="button"
                disabled={unseenOrdersCount === 0}
                onClick={() => {
                  markAllSeen(baseScopedOrders);
                  showSaveNotification(
                    isBn ? 'সব অর্ডার দেখা হয়েছে হিসেবে চিহ্নিত করা হয়েছে।' : 'All orders marked as read.'
                  );
                }}
                className="hidden md:inline-flex h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed items-center gap-1 cursor-pointer transition-colors"
              >
                <CheckCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>{isBn ? 'সব দেখা হয়েছে' : 'Mark all read'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Desktop Secondary Controls (hidden on mobile; available inside "⋯" menu) */}
              <div className="hidden md:flex items-center gap-2">
                {/* Live Last-Updated Timestamp + Refresh Button */}
                <div className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                  <span className="tabular-nums whitespace-nowrap">
                    {isBn
                      ? `শেষ আপডেট ${lastUpdatedAt.toLocaleTimeString('en-GB', { hour12: false })}`
                      : `Updated ${lastUpdatedAt.toLocaleTimeString('en-GB', { hour12: false })}`}
                  </span>
                  <button
                    type="button"
                    onClick={handleManualRefresh}
                    title={isBn ? 'তালিকা রিফ্রেশ করুন' : 'Refresh orders list'}
                    aria-label={isBn ? 'রিফ্রেশ' : 'Refresh orders'}
                    className="p-0.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingOrders ? 'animate-spin text-[#EA580C]' : ''}`} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setIsGapReportOpen(true)}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  title={
                    isBn
                      ? 'হারানো বা রেফারেন্স-ওনলি অর্ডার আইডি দেখুন (শুধু পড়ার জন্য)'
                      : 'View missing Order IDs and references (read-only)'
                  }
                >
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>{isBn ? 'আইডি গ্যাপ রিপোর্ট' : 'ID Gap Report'}</span>
                  {gapReport.totalMissingCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-800 border border-slate-200 dark:bg-slate-700 dark:text-slate-200 dark:border-slate-600 text-[10px] font-mono font-semibold tabular-nums">
                      {isBn ? toBanglaDigits(gapReport.totalMissingCount) : gapReport.totalMissingCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowTestOrdersOnly((prev) => !prev);
                    setCurrentPage(1);
                  }}
                  className={`h-8 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                    showTestOrdersOnly
                      ? 'bg-[#F2A007] border-[#D98B00] text-slate-950 shadow-xs'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>টেস্ট</span>
                  {testOrdersCount > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                        showTestOrdersOnly
                          ? 'bg-slate-950/15 text-slate-950'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                      }`}
                    >
                      {testOrdersCount}
                    </span>
                  )}
                </button>
              </div>

              {/* Primary Page Action (visible on both phone and desktop) */}
              {canCreateOrder && (
                <button
                  type="button"
                  data-testid="orders-primary-create-btn"
                  onClick={() => {
                    const nextUrl = buildAdminUrlWithDestination(window.location.href, {
                      tab: targetOrdersTab,
                      extraParams: { orderId: null, orderMode: 'create' },
                    });
                    pushNavHistory(nextUrl, {
                      routeKey: 'admin:order-create',
                      snapshotBeforeLeave: {
                        view: 'admin-dashboard',
                        tab: targetOrdersTab,
                        ordersState: ordersListStateRef.current,
                      },
                    });
                    setDrawerOrder(null);
                    setWorkspaceMode('create');
                    setIsWorkspaceCreateOpen(true);
                  }}
                  className="h-10 md:h-8 px-3.5 rounded-xl md:rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>{isBn ? 'অর্ডার তৈরি' : 'Create Order'}</span>
                </button>
              )}

              {/* Mobile Overflow Menu ("⋯") for secondary top-bar actions */}
              <MobileActionOverflowMenu
                testId="orders-mobile-overflow"
                ariaLabel={isBn ? 'অর্ডার পৃষ্ঠার আরও অ্যাকশন' : 'More order actions'}
                sheetTitle={isBn ? 'অর্ডার অ্যাকশন' : 'Order Actions'}
                items={[
                  {
                    id: 'mark-all-read',
                    label: isBn ? 'সব দেখা হয়েছে হিসেবে চিহ্নিত করুন' : 'Mark all as read',
                    icon: <CheckCheck className="w-4 h-4 text-emerald-600" />,
                    disabled: unseenOrdersCount === 0,
                    badge: unseenOrdersCount > 0 ? (isBn ? toBanglaDigits(unseenOrdersCount) : unseenOrdersCount) : undefined,
                    onClick: () => {
                      markAllSeen(baseScopedOrders);
                      showSaveNotification(
                        isBn ? 'সব অর্ডার দেখা হয়েছে হিসেবে চিহ্নিত করা হয়েছে।' : 'All orders marked as read.'
                      );
                    },
                  },
                  {
                    id: 'refresh-orders',
                    label: isBn
                      ? `তালিকা রিফ্রেশ করুন (${lastUpdatedAt.toLocaleTimeString('en-GB', { hour12: false })})`
                      : `Refresh list (${lastUpdatedAt.toLocaleTimeString('en-GB', { hour12: false })})`,
                    icon: <RefreshCw className={`w-4 h-4 text-slate-600 dark:text-slate-300 ${isRefreshingOrders ? 'animate-spin' : ''}`} />,
                    onClick: handleManualRefresh,
                  },
                  {
                    id: 'order-id-gap-report',
                    label: isBn ? 'অর্ডার আইডি গ্যাপ রিপোর্ট' : 'Order ID Gap Report',
                    icon: <AlertCircle className="w-4 h-4 text-amber-600" />,
                    badge:
                      gapReport.totalMissingCount > 0
                        ? isBn
                          ? toBanglaDigits(gapReport.totalMissingCount)
                          : gapReport.totalMissingCount
                        : undefined,
                    tone: 'amber',
                    onClick: () => setIsGapReportOpen(true),
                  },
                  {
                    id: 'toggle-test-orders',
                    label: isBn ? 'শুধু টেস্ট অর্ডার দেখুন' : 'Show Test Orders Only',
                    icon: <AlertCircle className="w-4 h-4 text-amber-600" />,
                    active: showTestOrdersOnly,
                    badge: testOrdersCount > 0 ? (isBn ? toBanglaDigits(testOrdersCount) : testOrdersCount) : undefined,
                    tone: 'amber',
                    onClick: () => {
                      setShowTestOrdersOnly((prev) => !prev);
                      setCurrentPage(1);
                    },
                  },
                ]}
              />
            </div>
          </div>

          {/* Analytics: Confirmed-only KPIs on Confirmed Orders page, OR Compact KPI Bars + Continuous 7/30/90d Trend Chart on All Orders */}
          {isConfirmedOrdersSection ? (
            (() => {
              const kpi = computeConfirmedOrdersKpis(scopedOrders);
              return (
                <div
                  data-testid="confirmed-orders-kpi-strip"
                  className="grid grid-cols-2 lg:grid-cols-4 gap-3"
                >
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-3">
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {isBn ? 'কনফার্মড অর্ডার' : 'Confirmed Orders'}
                    </p>
                    <p className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      {isBn ? toBanglaDigits(kpi.count) : kpi.count}
                    </p>
                    <p className="text-[10.5px] text-slate-400 mt-0.5">
                      {isBn ? `${toBanglaDigits(kpi.uniqueCustomers)} জন গ্রাহক` : `${kpi.uniqueCustomers} customers`}
                    </p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-3">
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {isBn ? 'মোট কনফার্মড মূল্য' : 'Confirmed Value'}
                    </p>
                    <p className="text-xl font-extrabold text-[#0F766E] dark:text-teal-400 mt-0.5 tabular-nums">
                      ৳{Math.round(kpi.totalValue).toLocaleString()}
                    </p>
                    <p className="text-[10.5px] text-slate-400 mt-0.5">
                      {isBn ? 'শুধু কনফার্মড ধাপের অর্ডার' : 'Confirmed stage only'}
                    </p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-3">
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {isBn ? 'গড় অর্ডার মূল্য' : 'Avg. Order Value'}
                    </p>
                    <p className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      ৳{kpi.avgOrderValue.toLocaleString()}
                    </p>
                    <p className="text-[10.5px] text-slate-400 mt-0.5">
                      {isBn ? 'প্রতি কনফার্মড অর্ডার' : 'Per confirmed order'}
                    </p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-3">
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {isBn ? 'COD বনাম প্রিপেইড' : 'COD vs Prepaid'}
                    </p>
                    <p className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      {isBn
                        ? `${toBanglaDigits(kpi.codCount)} / ${toBanglaDigits(kpi.prepaidCount)}`
                        : `${kpi.codCount} / ${kpi.prepaidCount}`}
                    </p>
                    <p className="text-[10.5px] text-slate-400 mt-0.5">
                      {isBn ? 'ক্যাশ অন ডেলিভারি / পেইড' : 'COD / Paid split'}
                    </p>
                  </div>
                </div>
              );
            })()
          ) : (
            <CollapsibleAnalyticsPanel
              title={isBn ? 'অর্ডার বিশ্লেষণ ও ট্রেন্ড চার্ট' : 'Order KPI Bars & Trend Analytics'}
              defaultOpen={false}
            >
              {(() => {
                const trend = buildContinuousOrderTrendSeries(scopedOrders, trendRangeDays, isBn);
                const scopeNote = isBn
                  ? `স্কোপ: ${showTestOrdersOnly ? 'শুধুমাত্র টেস্ট অর্ডার' : 'বর্তমান তালিকার অর্ডার'} · গত ${toBanglaDigits(trendRangeDays)} দিন (${trend.fromIsoDate} – ${trend.toIsoDate}) · মোট ${toBanglaDigits(trend.totalOrders)}টি অর্ডার · বিক্রয় হিসাবে বাতিল/ফেরত/স্প্যাম বাদ`
                  : `Scope: ${showTestOrdersOnly ? 'Test orders only' : 'Current scoped orders (non-test)'} · Last ${trendRangeDays} days (${trend.fromIsoDate} – ${trend.toIsoDate}) · ${trend.totalOrders} orders · Revenue excludes Cancelled/Returned/Spam`;
                return (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-4 space-y-4">
                      <SaasKpiBarsCard
                        title={isBn ? 'অর্ডার স্ট্যাটাস বিভাজন' : 'Status Breakdown'}
                        subtitle={
                          isBn
                            ? `মোট ${toBanglaDigits(scopedOrders.length)}টি অর্ডার (ক্লিক করে ফিল্টার করুন)`
                            : `${scopedOrders.length} orders (click a bar to filter)`
                        }
                        activeId={activeTab}
                        onSelectBar={(item) => {
                          if (item.id) handleSelectTab(item.id as OrderTabId);
                        }}
                        data={[
                          { id: 'pending', label: isBn ? 'অপেক্ষমাণ' : 'Pending', value: scopedOrders.filter((o) => getOrderTabBucket(o) === 'pending').length, color: '#D97706' },
                          { id: 'confirmed', label: isBn ? 'নিশ্চিত' : 'Confirmed', value: scopedOrders.filter((o) => getOrderTabBucket(o) === 'confirmed').length, color: '#0284C7' },
                          { id: 'processing', label: isBn ? 'প্রক্রিয়াধীন' : 'Processing', value: scopedOrders.filter((o) => getOrderTabBucket(o) === 'processing').length, color: '#2563EB' },
                          { id: 'in_transit', label: isBn ? 'ট্রানজিটে' : 'In Transit', value: scopedOrders.filter((o) => getOrderTabBucket(o) === 'in_transit').length, color: '#7C3AED' },
                          { id: 'delivered', label: isBn ? 'ডেলিভার্ড' : 'Delivered', value: scopedOrders.filter((o) => getOrderTabBucket(o) === 'delivered').length, color: '#059669' },
                          { id: 'cancelled', label: isBn ? 'বাতিল / ফেরত' : 'Cancelled / Returned', value: scopedOrders.filter((o) => ['cancelled', 'returned', 'failed_delivery', 'spam'].includes(getOrderTabBucket(o))).length, color: '#E11D48' },
                        ]}
                      />

                      <SaasKpiBarsCard
                        title={isBn ? 'অর্ডার সোর্স চ্যানেল' : 'Channel Share'}
                        subtitle={isBn ? 'উৎস অনুযায়ী অর্ডার সংখ্যা' : 'Orders by acquisition channel'}
                        data={(() => {
                          const map = new Map<string, number>();
                          scopedOrders.forEach((o) => {
                            const ch = (o.sourceChannel || o.source || o.orderSource || 'Website').trim();
                            map.set(ch, (map.get(ch) || 0) + 1);
                          });
                          return Array.from(map.entries())
                            .sort((a, b) => b[1] - a[1])
                            .slice(0, 6)
                            .map(([label, value], idx) => ({
                              label,
                              value,
                              color: SAAS_CHART_COLORS[idx % SAAS_CHART_COLORS.length],
                            }));
                        })()}
                      />
                    </div>

                    <div className="lg:col-span-8">
                      <SaasLineAreaChart
                        className="h-full"
                        title={isBn ? 'দৈনিক অর্ডার ও বিক্রয় ট্রেন্ড' : 'Daily Orders & Revenue Trend'}
                        subtitle={
                          isBn
                            ? `মোট বিক্রয়: ৳${Math.round(trend.totalRevenue).toLocaleString()} · অর্ডার: ${toBanglaDigits(trend.totalOrders)}`
                            : `Total revenue: ৳${Math.round(trend.totalRevenue).toLocaleString()} · Orders: ${trend.totalOrders}`
                        }
                        scopeText={scopeNote}
                        primaryLabel={isBn ? 'বিক্রয় (৳)' : 'Revenue'}
                        secondaryLabel={isBn ? 'অর্ডার' : 'Orders'}
                        yAxisLabel={isBn ? 'বিক্রয় (৳)' : 'Revenue (BDT)'}
                        xAxisLabel={isBn ? 'তারিখ (ঢাকা সময়)' : 'Date (Dhaka)'}
                        primaryFormat="currency"
                        secondaryFormat="number"
                        headerExtra={
                          <div
                            data-testid="orders-trend-range-selector"
                            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5"
                            role="group"
                            aria-label={isBn ? 'ট্রেন্ড সময়সীমা' : 'Trend date range'}
                          >
                            {([7, 30, 90] as OrderTrendRangeDays[]).map((d) => (
                              <button
                                key={d}
                                type="button"
                                onClick={() => setTrendRangeDays(d)}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                                  trendRangeDays === d
                                    ? 'bg-[#0F766E] text-white shadow-xs'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {isBn ? `${toBanglaDigits(d)} দিন` : `${d}d`}
                              </button>
                            ))}
                          </div>
                        }
                        data={trend.points}
                      />
                    </div>
                  </div>
                );
              })()}
            </CollapsibleAnalyticsPanel>
          )}

          {/* Quick Confirm from Pending card on Confirmed Orders page */}
          {isConfirmedOrdersSection && (() => {
            const pendingToConfirm = scopedOrders
              .filter((o) => getOrderTabBucket(o) === 'pending')
              .slice(0, 8);
            return (
              <div
                data-testid="confirmed-orders-quick-confirm"
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isBn ? 'পেন্ডিং থেকে কনফার্ম করুন' : 'Confirm from Pending'}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800">
                    {isBn ? `${toBanglaDigits(pendingToConfirm.length)}টি পেন্ডিং` : `${pendingToConfirm.length} pending`}
                  </span>
                </div>
                {pendingToConfirm.length === 0 ? (
                  <p className="text-xs text-slate-500 py-1">
                    {isBn ? 'অপেক্ষমাণ কোনো অর্ডার নেই' : 'No pending orders waiting to confirm'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {pendingToConfirm.map((order) => (
                      <div
                        key={order.id}
                        className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                            #{order.siteOrderNumber || order.id} · {order.customerName || order.deliveryName || 'গ্রাহক'}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono truncate">
                            {order.customerMobile || order.deliveryMobile || '—'} · ৳{Number(order.totalAmount || 0).toLocaleString()}
                          </p>
                        </div>
                        {canChangeStatus && (
                          <button
                            type="button"
                            onClick={() => handleChangeStatus(order, 'Confirmed')}
                            className="h-8 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {isBn ? 'কনফার্ম করুন' : 'Confirm'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Main Clean White Card Container matching Reference Screenshot */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            {/* 1. Top Horizontal Scrollable Status Bar (13 Operational Statuses + Live Counts) */}
            <OrderStatusTabs
              activeTab={activeTab}
              onSelectTab={handleSelectTab}
              counts={effectiveCounts}
              isBn={isBn}
            />

            {/* 2. Single-Line Search + Date Filter + 8 Compact Multi-Select Filter Buttons + Sort + Columns */}
            <OrderFilterToolbar
              searchQuery={searchQuery}
              onSearchChange={handleSearchChange}
              filters={filters}
              onFilterChange={handleFilterChange}
              dateRange={dateRange}
              dateFrom={dateFrom}
              dateTo={dateTo}
              onDateRangeChange={handleDateRangeChange}
              sortBy={sortBy}
              sortDir={sortDir}
              onSortSelect={handleSortSelect}
              onClearAllFilters={handleClearAllFilters}
              columnOrder={columnLayout.order}
              hiddenColumns={columnLayout.hidden}
              onToggleColumn={handleToggleColumn}
              onReorderColumns={handleReorderColumns}
              onResetColumns={handleResetColumns}
              myOrdersOnly={myOrdersOnly}
              onToggleMyOrdersOnly={() => {
                setMyOrdersOnly((prev) => !prev);
                setCurrentPage(1);
              }}
              myOrdersCount={myOrdersCount}
              isBn={isBn}
            />

            {/* 3. Contextual Bulk Action Bar */}
            <OrderBulkActionBar
              selectedCount={selectedOrderIds.length}
              staffList={staffList}
              canMarkSpam={canMarkSpam}
              isBusy={isBulkBusy}
              onClearSelection={() => setSelectedOrderIds([])}
              onBulkAssignStaff={handleBulkAssignStaff}
              onBulkChangeStatus={handleBulkChangeStatus}
              onBulkCourierBooking={() => {
                const selected = scopedOrders.filter((o) => selectedOrderIds.includes(o.id));
                if (selected.length > 0) {
                  setBulkBookingOrders(selected);
                }
              }}
              onBulkExport={handleBulkExport}
              onBulkPrintInvoices={handleBulkPrintInvoices}
              onBulkPrint={handleBulkPrint}
              onBulkMarkSpam={handleBulkMarkSpam}
            />

        {/* 4. Data Table, Loading Skeleton, or Clean Empty State */}
        {isLoading && orders.length === 0 ? (
          <div className="p-4 sm:p-5 space-y-3 animate-pulse" data-testid="admin-orders-loading-skeleton">
            {Array.from({ length: 7 }).map((_, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-4 py-3 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="h-4 w-4 rounded bg-slate-200 dark:bg-slate-800 shrink-0" />
                  <div className="h-10 w-10 rounded-lg bg-slate-200 dark:bg-slate-800 shrink-0" />
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="h-3.5 w-36 bg-slate-200 dark:bg-slate-800 rounded" />
                    <div className="h-3 w-24 bg-slate-100 dark:bg-slate-800/70 rounded" />
                  </div>
                </div>
                <div className="hidden sm:block h-4 w-28 bg-slate-100 dark:bg-slate-800/70 rounded" />
                <div className="h-6 w-20 bg-slate-200 dark:bg-slate-800 rounded-full" />
                <div className="h-4 w-16 bg-slate-200 dark:bg-slate-800 rounded" />
              </div>
            ))}
          </div>
        ) : paginatedOrders.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
              <Package className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {isBn ? 'কোনো অর্ডার পাওয়া যায়নি' : 'No orders match the current view'}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Try adjusting your search query, status tab, date filter, or active filters to see matching orders.
              </p>
            </div>
            {(searchQuery || dateRange !== 'all' || Object.values(filters).some((v) => v !== 'all') || activeTab !== 'all' || showTestOrdersOnly) && (
              <button
                type="button"
                onClick={() => {
                  handleClearAllFilters();
                  setShowTestOrdersOnly(false);
                  setActiveTab('all');
                }}
                className="h-8 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Reset Filters & View All Orders
              </button>
            )}
          </div>
        ) : (
          <OrderTable
            orders={paginatedOrders}
            settings={settings}
            blockedIps={blockedIps}
            duplicateMaps={duplicateMaps}
            visibleColumns={orderedVisibleColumns}
            selectedOrderIds={selectedOrderIds}
            onToggleSelectAll={handleToggleSelectAll}
            onToggleSelectRow={handleToggleSelectRow}
            sortBy={sortBy}
            sortDir={sortDir}
            onToggleSort={handleToggleSort}
            isOrderSeen={isOrderSeen}
            staffList={staffList}
            fraudReports={fraudReports}
            fraudReportsByPhone={fraudReportsByPhone}
            loadingCourierPhones={loadingCourierPhones}
            courierApiConfigured={courierApiConfigured}
            checkingFraudFor={checkingFraudFor}
            canEditOrder={canEditOrder}
            canChangeStatus={canChangeStatus}
            canCancelOrder={canCancelOrder}
            canMarkSpam={canMarkSpam}
            canVerifyPayment={canVerifyPayment}
            isSuperAdmin={isSuperAdmin}
            isBn={isBn}
            onOpenOrderDrawer={handleOpenOrderDrawer}
            onEditOrder={(order) => {
              handleOpenOrderDrawer(order, 'overview', 'edit');
            }}
            onAssignStaff={handleAssignStaff}
            onChangeStatus={handleChangeStatus}
            onChangeFulfillment={handleChangeFulfillment}
            onVerifyPayment={onVerifyPayment}
            onCheckCourier={handleCheckFraud}
            onOpenCourierDetails={handleOpenCourierDetails}
            onOpenCourierBooking={(order) => handleOpenBookingModal(order)}
            onPrintInvoice={onPrintInvoice}
            onUnfakeOrder={handleUnfakeOrder}
            onQuickCompleteOrder={handleOpenQuickComplete}
            onRequestReview={handleOpenReviewRequest}
            currentStaffId={currentStaff?.id}
            presenceNowTick={presenceNowTick}
            suggestedModerator={suggestedModerator}
            claimingOrderId={claimingOrderId}
            onClaimOrder={handleClaimOrder}
          />
        )}

        {/* 5. Footer Pagination & Rows Per Page Controls matching Reference Screenshot */}
        <div className="px-4 sm:px-5 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
          <div className="tabular-nums font-medium">
            {paginatedOrders.length} of {totalFilteredRows} row(s) showing.
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Rows Per Page */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Rows per page</span>
              <select
                value={rowsPerPage}
                onChange={(e) => {
                  setRowsPerPage(Number(e.target.value) || 10);
                  setCurrentPage(1);
                }}
                aria-label="Rows per page"
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-white cursor-pointer"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>

            {/* Page Navigation */}
            {totalPages > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safeCurrentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2.5 text-xs font-medium tabular-nums text-slate-700 dark:text-slate-200">
                  Page {safeCurrentPage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safeCurrentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                  className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
          </div>
        </>
      )}

      {/* Confirmation Dialog Modal */}
      {confirmDialog && (
        <div className="fixed inset-0 z-[150] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {confirmDialog.title}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {confirmDialog.description}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDialog.onConfirm}
                className={`h-9 px-4 rounded-lg text-xs font-semibold text-white cursor-pointer ${
                  confirmDialog.tone === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-[#EA580C] hover:bg-[#C2410C]'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Return Reason Picker Modal */}
      {returnReasonDialog && (
        <div className="fixed inset-0 z-[155] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {isBn ? 'রিটার্নের কারণ নির্বাচন করুন' : 'Select Return Reason'}
            </h3>

            {returnReasonDialog.error && (
              <p className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                {returnReasonDialog.error}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              {RETURN_REASON_OPTIONS.map((opt) => {
                const active = returnReasonDialog.sharedReason === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      const nextPerItem: Record<number, string> = {};
                      if (returnReasonDialog.order?.items) {
                        returnReasonDialog.order.items.forEach((_, idx) => {
                          nextPerItem[idx] = opt;
                        });
                      }
                      setReturnReasonDialog((prev) =>
                        prev
                          ? { ...prev, sharedReason: opt, perItemReasons: nextPerItem, error: null }
                          : null
                      );
                    }}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-bold text-left cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#0F766E] border-[#0F766E] text-white'
                        : 'bg-[#FFF9EC]/50 dark:bg-slate-800 border-[#EAE0C8] dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-[#0F766E]'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>

            {returnReasonDialog.mode === 'single' &&
              returnReasonDialog.order &&
              Array.isArray(returnReasonDialog.order.items) &&
              returnReasonDialog.order.items.length > 1 && (
                <div className="space-y-2 pt-2 border-t border-[#EAE0C8] dark:border-slate-800 max-h-48 overflow-y-auto">
                  {returnReasonDialog.order.items.map((item, idx) => (
                    <div
                      key={`${item.productId || idx}-${idx}`}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {item.productName} × {toBanglaDigits(item.quantity || 1)}
                      </span>
                      <select
                        value={
                          returnReasonDialog.perItemReasons[idx] ||
                          returnReasonDialog.sharedReason ||
                          ''
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          setReturnReasonDialog((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  perItemReasons: { ...prev.perItemReasons, [idx]: val },
                                  error: null,
                                }
                              : null
                          );
                        }}
                        className="h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                      >
                        <option value="">{isBn ? 'কারণ বাছুন *' : 'Select reason *'}</option>
                        {RETURN_REASON_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReturnReasonDialog(null)}
                className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!returnReasonDialog) return;
                  if (returnReasonDialog.mode === 'bulk') {
                    if (!returnReasonDialog.sharedReason.trim()) {
                      setReturnReasonDialog((prev) =>
                        prev
                          ? { ...prev, error: isBn ? 'রিটার্নের কারণ নির্বাচন করুন।' : 'Select a return reason.' }
                          : null
                      );
                      return;
                    }
                    const reason = returnReasonDialog.sharedReason.trim();
                    const target = returnReasonDialog.nextStatus;
                    setReturnReasonDialog(null);
                    runBulkAction({ action: 'change_status', status: target, returnReason: reason });
                    return;
                  }

                  const targetOrder = returnReasonDialog.order;
                  if (!targetOrder) return;
                  const items = Array.isArray(targetOrder.items) ? targetOrder.items : [];
                  const missing =
                    items.length > 0
                      ? items.some(
                          (_, idx) =>
                            !(
                              returnReasonDialog.perItemReasons[idx] ||
                              returnReasonDialog.sharedReason
                            ).trim()
                        )
                      : !returnReasonDialog.sharedReason.trim();
                  if (missing) {
                    setReturnReasonDialog((prev) =>
                      prev
                        ? { ...prev, error: isBn ? 'রিটার্নের কারণ নির্বাচন করুন।' : 'Select a return reason.' }
                        : null
                    );
                    return;
                  }

                  const updatedItems = applyReturnReasonsToOrderItems(
                    targetOrder,
                    returnReasonDialog.perItemReasons,
                    returnReasonDialog.sharedReason
                  );
                  const summaryReason = summarizeReturnReasonsForOrder(
                    updatedItems,
                    returnReasonDialog.sharedReason
                  );
                  const allDamaged =
                    updatedItems.length > 0
                      ? updatedItems.every((it) => it.returnReason === 'ড্যামেজ')
                      : summaryReason === 'ড্যামেজ';

                  executeStatusChange(
                    targetOrder,
                    returnReasonDialog.nextStatus,
                    {
                      returnDisposition: allDamaged ? 'damaged' : 'restock',
                      preservePayment: true,
                      extraUpdates: {
                        ...(updatedItems.length > 0 ? { items: updatedItems } : {}),
                        returnReason: summaryReason,
                      },
                    },
                    summaryReason
                  );
                  setReturnReasonDialog(null);
                }}
                className="h-9 px-4 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 cursor-pointer"
              >
                {isBn ? 'নিশ্চিত করুন' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Print Modal (Half Invoices / Packing Slips / Shipping Labels) */}
      {batchPrintOrders.length > 0 && (
        <BatchInvoiceModal
          orders={batchPrintOrders}
          products={products}
          settings={settings}
          initialDocumentType={batchPrintDocType}
          onClose={() => setBatchPrintOrders([])}
          onPrintSingle={(ord) => {
            setBatchPrintOrders([]);
            onPrintInvoice(ord);
          }}
        />
      )}

      {/* Manual Order Creation Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-[115] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden my-auto border border-slate-200 dark:border-slate-800">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Plus className="w-5 h-5 text-emerald-400" />
                  <span>Create Manual Order</span>
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Staff: <strong>{currentStaff?.name || 'Super Admin'}</strong> ({currentStaff?.role || currentRole})
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCreateModalOpen(false);
                  setManualOrderError(null);
                }}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateOrderSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {manualOrderError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2 text-xs font-semibold">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="flex-1">{manualOrderError}</span>
                  <button type="button" onClick={() => setManualOrderError(null)}>
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-[#EA580C]" />
                  <span>1. Customer Details</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Customer Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={custName}
                      onChange={(e) => setCustName(e.target.value)}
                      placeholder="e.g. Anik Rahman"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Mobile Number *
                    </label>
                    <input
                      type="tel"
                      required
                      value={custMobile}
                      onChange={(e) => setCustMobile(e.target.value)}
                      placeholder="e.g. 01700000000"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Full Delivery Address *
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={custAddress}
                    onChange={(e) => setCustAddress(e.target.value)}
                    placeholder="House no, road no, area details..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Division</label>
                    <select
                      value={custDivision}
                      onChange={(e) => {
                        setCustDivision(e.target.value);
                        setDelivCharge(e.target.value === 'Dhaka' ? 70 : 130);
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs bg-white dark:bg-slate-800"
                    >
                      <option value="Dhaka">Dhaka</option>
                      <option value="Chittagong">Chittagong</option>
                      <option value="Rajshahi">Rajshahi</option>
                      <option value="Khulna">Khulna</option>
                      <option value="Barisal">Barisal</option>
                      <option value="Sylhet">Sylhet</option>
                      <option value="Rangpur">Rangpur</option>
                      <option value="Mymensingh">Mymensingh</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">District</label>
                    <input
                      type="text"
                      value={custDistrict}
                      onChange={(e) => setCustDistrict(e.target.value)}
                      placeholder="District"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <ShoppingBag className="w-4 h-4 text-[#EA580C]" />
                    <span>2. Select Products *</span>
                  </h4>
                  <span className="text-[11px] font-semibold text-slate-500">
                    {orderItems.length} Selected
                  </span>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={productSearchQuery}
                      onChange={(e) => setProductSearchQuery(e.target.value)}
                      placeholder="Search product by name, SKU or category..."
                      className="w-full pl-9 pr-4 py-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                    />
                    {productSearchQuery.trim().length > 0 && (
                      <div className="absolute z-30 left-0 right-0 top-full mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-slate-100">
                        {searchedProducts.length === 0 ? (
                          <div className="p-3 text-xs text-slate-400 text-center">No matching products</div>
                        ) : (
                          searchedProducts.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                setSelectedProductId(p.id);
                                setProductSearchQuery('');
                              }}
                              className="w-full p-2.5 hover:bg-slate-50 flex items-center justify-between text-left text-xs cursor-pointer"
                            >
                              <div className="flex items-center gap-2.5">
                                <img
                                  src={getOptimizedImageUrl(p.images?.[0] || '', 100)}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  onError={(e) => handleImageError(e, p.images?.[0])}
                                  className="w-8 h-8 rounded object-cover"
                                />
                                <div>
                                  <p className="font-semibold text-slate-800">{p.name}</p>
                                  <p className="text-[10px] text-slate-400">৳{p.price} · Stock: {p.stock}</p>
                                </div>
                              </div>
                              <span className="text-[11px] font-semibold text-[#EA580C]">Select</span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {products.length > 0 && (
                    <select
                      value={selectedProductId}
                      onChange={(e) => setSelectedProductId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs bg-white dark:bg-slate-900"
                    >
                      <option value="">-- Choose a product --</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (৳{p.price} - Stock: {p.stock})
                        </option>
                      ))}
                    </select>
                  )}

                  {activeSelectedProduct && (
                    <div className="flex flex-wrap items-end gap-2 pt-1">
                      <div className="w-24">
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">Qty</label>
                        <input
                          type="number"
                          min={1}
                          value={selectedQty}
                          onChange={(e) => setSelectedQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                          className="w-full h-9 px-2 rounded-lg border border-slate-300 text-xs text-center font-bold bg-white"
                        />
                      </div>
                      {availableColors.length > 0 && (
                        <div className="flex-1 min-w-[100px]">
                          <label className="block text-[10px] font-bold text-slate-600 mb-1">Color</label>
                          <select
                            value={selectedColor}
                            onChange={(e) => setSelectedColor(e.target.value)}
                            className="w-full h-9 px-2 rounded-lg border border-slate-300 text-xs bg-white"
                          >
                            {availableColors.map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      {availableSizes.length > 0 && (
                        <div className="flex-1 min-w-[90px]">
                          <label className="block text-[10px] font-bold text-slate-600 mb-1">Size</label>
                          <select
                            value={selectedSize}
                            onChange={(e) => setSelectedSize(e.target.value)}
                            className="w-full h-9 px-2 rounded-lg border border-slate-300 text-xs bg-white"
                          >
                            {availableSizes.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={handleAddProductToOrder}
                        className="h-9 px-4 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Item</span>
                      </button>
                    </div>
                  )}

                  {orderItems.length > 0 && (
                    <div className="divide-y divide-slate-200 pt-2 border-t border-slate-200">
                      {orderItems.map((item, idx) => (
                        <div key={idx} className="py-2 flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <img
                              src={getOptimizedImageUrl(item.image, 100)}
                              alt={item.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => handleImageError(e, item.image)}
                              className="w-8 h-8 rounded object-cover"
                            />
                            <div>
                              <p className="font-semibold text-slate-900">{item.name}</p>
                              <p className="text-[11px] text-slate-500">
                                ৳{item.price} × {item.quantity} {item.selectedVariant ? `(${item.selectedVariant})` : ''}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold">৳{item.price * item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => setOrderItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-rose-500 hover:text-rose-700 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-[#EA580C]" />
                  <span>3. Payment & Status</span>
                </h4>
                <div className="grid grid-cols-3 gap-2">
                  {(['full', 'delivery_only', 'cod'] as const).map((plan) => (
                    <button
                      key={plan}
                      type="button"
                      onClick={() => handleSelectPaymentOptionType(plan)}
                      className={`p-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                        paymentOptionType === plan
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {plan === 'full' ? 'Full Advance' : plan === 'delivery_only' ? 'Delivery Charge' : 'Cash on Delivery'}
                    </button>
                  ))}
                </div>

                {(paymentOptionType === 'full' || paymentOptionType === 'delivery_only') && (
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5 text-xs">
                    <div className="grid grid-cols-3 gap-2">
                      {(['bKash', 'Nagad', 'Rocket'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPayMethod(m)}
                          className={`p-2 rounded-lg border font-semibold cursor-pointer ${
                            payMethod === m ? paymentGatewaysInfo[m].borderActive : 'bg-white border-slate-300'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    {payMethod !== 'Cash on Delivery' && (
                      <div className="flex items-center justify-between bg-white p-2 rounded-lg border border-slate-200">
                        <span className="font-mono font-bold">
                          {paymentGatewaysInfo[payMethod].number}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyPaymentNumber(paymentGatewaysInfo[payMethod].number)}
                          className="text-xs font-semibold text-[#EA580C] cursor-pointer"
                        >
                          {copiedPaymentNumber ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="tel"
                        value={senderMobileNumber}
                        onChange={(e) => setSenderMobileNumber(e.target.value)}
                        placeholder="Sender Mobile"
                        className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                      />
                      <input
                        type="text"
                        value={transactionId}
                        onChange={(e) => setTransactionId(e.target.value)}
                        placeholder="Transaction ID"
                        className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white uppercase"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Delivery (৳)</label>
                    <input
                      type="number"
                      value={delivCharge}
                      onChange={(e) => setDelivCharge(Math.max(0, parseInt(e.target.value, 10) || 0))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Discount (৳)</label>
                    <input
                      type="number"
                      value={discountAmount}
                      onChange={(e) => setDiscountAmount(Math.max(0, parseInt(e.target.value, 10) || 0))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Initial Status</label>
                    <select
                      value={initialOrderStatus}
                      onChange={(e) => setInitialOrderStatus(e.target.value as OrderStatus)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                    >
                      <option value="Confirmed">Confirmed</option>
                      <option value="Pending">Pending</option>
                      <option value="Follow Up">Follow Up</option>
                      <option value="Processing">Processing</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-900 text-white flex items-center justify-between text-xs">
                <div>
                  <span className="text-slate-400">Total Bill</span>
                  <p className="text-lg font-bold tabular-nums">৳{calculateTotal().toLocaleString()}</p>
                </div>
                <div className="text-right tabular-nums">
                  <p className="text-emerald-400">Advance: ৳{calculateAdvancePaid().toLocaleString()}</p>
                  <p className="text-amber-300">Due: ৳{calculateDueAmount().toLocaleString()}</p>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={orderItems.length === 0}
                  className="px-5 py-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  Create & Save Order
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Courier Check Details Modal */}
      {selectedFraudModalReport && (
        <CourierCheckDetailsModal
          order={selectedFraudModalReport.order}
          report={selectedFraudModalReport.report}
          isConfigured={courierApiConfigured}
          isRefreshing={checkingFraudFor === selectedFraudModalReport.order.id}
          onRefresh={() => handleCheckFraud(selectedFraudModalReport.order, undefined, true)}
          onSendAdvanceFeeWhatsApp={handleSendAdvanceFeeWhatsApp}
          onClose={() => setSelectedFraudModalReport(null)}
        />
      )}

      {/* Single Order Courier Booking Modal */}
      {bookingModalOrder && (
        <CourierSelectorModal
          mode="single"
          order={bookingModalOrder}
          settings={settings}
          courierKhataSummary={courierKhataSummary}
          actor={
            currentStaff
              ? { id: currentStaff.id, staffId: currentStaff.id, staffName: currentStaff.name, staffRole: currentStaff.role } as any
              : { staffName: isSuperAdmin ? 'Super Admin' : 'Admin', staffRole: currentRole }
          }
          onClose={() => setBookingModalOrder(null)}
          onNavigateToIntegration={onNavigateToIntegration}
          onBookingOrderUpdate={async (orderId, updates) => {
            if (onUpdateOrder) {
              await onUpdateOrder(orderId, updates);
            }
            setRefreshTick((t) => t + 1);
            if (updates.trackingNumber) {
              showSaveNotification(
                `#${orderId} বুকিং সম্পন্ন · ট্র্যাকিং: ${updates.trackingNumber}`
              );
            } else if (updates.courierBookingError) {
              showSaveNotification(updates.courierBookingError, 'error');
            }
          }}
        />
      )}

      {/* Bulk Orders Courier Booking Modal */}
      {bulkBookingOrders.length > 0 && (
        <CourierSelectorModal
          mode="bulk"
          orders={bulkBookingOrders}
          settings={settings}
          courierKhataSummary={courierKhataSummary}
          actor={
            currentStaff
              ? { staffId: currentStaff.id, staffName: currentStaff.name, staffRole: currentStaff.role }
              : { staffName: isSuperAdmin ? 'Super Admin' : 'Admin', staffRole: currentRole }
          }
          onClose={() => setBulkBookingOrders([])}
          onNavigateToIntegration={onNavigateToIntegration}
          onBookingOrderUpdate={async (orderId, updates) => {
            if (onUpdateOrder) {
              await onUpdateOrder(orderId, updates);
            }
            setRefreshTick((t) => t + 1);
          }}
          onBulkComplete={(results) => {
            const okCount = results.filter((r) => r.success).length;
            const failCount = results.length - okCount;
            setSelectedOrderIds([]);
            showSaveNotification(
              failCount === 0
                ? `${okCount}টি অর্ডার কুরিয়ারে বুকিং সম্পন্ন হয়েছে`
                : `${okCount}টি বুকিং সম্পন্ন, ${failCount}টি ব্যর্থ`
            );
          }}
        />
      )}

      {/* Quick Complete Incomplete Order Modal */}
      {quickCompleteOrder && (
        <div className="fixed inset-0 z-[125] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-bold">Complete Order #{quickCompleteOrder.id}</h3>
              </div>
              <button type="button" onClick={() => setQuickCompleteOrder(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Customer Name</label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={completeName}
                    onChange={(e) => setCompleteName(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phone Number</label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="tel"
                    value={completeMobile}
                    onChange={(e) => setCompleteMobile(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Delivery Address</label>
                <div className="relative">
                  <MapPin className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" />
                  <textarea
                    rows={2}
                    value={completeAddress}
                    onChange={(e) => setCompleteAddress(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">District</label>
                  <input
                    type="text"
                    value={completeDistrict}
                    onChange={(e) => setCompleteDistrict(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Delivery Charge (৳)</label>
                  <input
                    type="number"
                    value={completeDeliveryCharge}
                    onChange={(e) => setCompleteDeliveryCharge(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={completeNotes}
                  onChange={(e) => setCompleteNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSaveQuickComplete('Confirmed')}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span>Save & Confirm</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveQuickComplete('Pending')}
                  className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Save as Pending</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setQuickCompleteOrder(null)}
                className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Block IP Modal */}
      {ipBlockModalTarget && (
        <div className="fixed inset-0 z-[140] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="w-10 h-10 rounded-xl bg-rose-100 flex items-center justify-center">
                <ShieldX className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                  Confirm Block Customer IP
                </h3>
                <p className="font-mono text-xs font-bold text-rose-600">{ipBlockModalTarget}</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Blocking this IP will prevent any new checkouts from this network address.
            </p>
            <div className="space-y-2 text-xs">
              <label className="font-semibold text-slate-700 dark:text-slate-300 block">Reason</label>
              <select
                value={ipBlockReasonSelection}
                onChange={(e) => setIpBlockReasonSelection(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
              >
                <option value="Fake Orders / Fraud Investigation">Fake Orders / Fraud Investigation</option>
                <option value="Spam Orders / Bot Activity">Spam Orders / Bot Activity</option>
                <option value="Multiple COD Return & Refusal">Multiple COD Return & Refusal</option>
                <option value="Payment Verification Abuse">Payment Verification Abuse</option>
                <option value="custom">Other / Custom Reason</option>
              </select>
              {ipBlockReasonSelection === 'custom' && (
                <input
                  type="text"
                  value={ipCustomReasonText}
                  onChange={(e) => setIpCustomReasonText(e.target.value)}
                  placeholder="Specify reason..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIpBlockModalTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const finalReason =
                    ipBlockReasonSelection === 'custom'
                      ? ipCustomReasonText || 'Custom Security Reason'
                      : ipBlockReasonSelection;
                  try {
                    await fetch('/api/ip-management/block', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        ip: ipBlockModalTarget,
                        reason: finalReason,
                        blockedBy: currentStaff?.name || 'Admin',
                      }),
                    });
                    const matchingOrders = orders.filter(
                      (o) => getOrderEffectiveIp(o) === ipBlockModalTarget
                    );
                    matchingOrders.forEach((m) => {
                      if (onUpdateOrder) {
                        onUpdateOrder(m.id, { ipStatus: 'Blocked', ipBlockReason: finalReason });
                      }
                    });
                    showSaveNotification(`IP ${ipBlockModalTarget} has been blocked.`);
                  } catch {
                    showSaveNotification('Failed to block IP.', 'error');
                  }
                  setIpBlockModalTarget(null);
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldX className="w-3.5 h-3.5" />
                <span>Confirm Block IP</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Read-only Order ID Gap Report Modal */}
      {isGapReportOpen && (
        <div
          className="fixed inset-0 z-[150] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => setIsGapReportOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{isBn ? 'অর্ডার আইডি গ্যাপ রিপোর্ট' : 'Order ID Gap Report'}</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isBn
                    ? 'শুধু পড়ার জন্য — কোনো অর্ডার তৈরি বা মুছা হয় না। অনুপস্থিত অর্ডার আইডি ও সেগুলোর রেফারেন্স দেখানো হচ্ছে।'
                    : 'Read-only audit — no orders are invented or deleted. Lists missing Order IDs and where they are referenced.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsGapReportOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Summary Strip — unified counts anchored to real (non-test) orders */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                  <div className="text-[11px] font-medium text-slate-500">
                    {isBn ? 'আইডি রেঞ্জ (রিয়েল)' : 'ID Range (real)'}
                  </div>
                  <div className="text-xs font-mono font-semibold text-slate-900 dark:text-white mt-1 tabular-nums">
                    {gapReport.minOrderId && gapReport.maxOrderId
                      ? `${gapReport.minOrderId} – ${gapReport.maxOrderId}`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                  <div className="text-[11px] font-medium text-slate-500">
                    {isBn ? 'অনুপস্থিত আইডি' : 'Missing IDs'}
                  </div>
                  <div className="text-sm font-mono font-semibold text-slate-900 dark:text-white mt-1 tabular-nums">
                    {isBn ? toBanglaDigits(gapReport.totalMissingCount) : gapReport.totalMissingCount}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                  <div className="text-[11px] font-medium text-slate-500">
                    {isBn ? 'অন্যত্র রেফারেন্সড' : 'Referenced'}
                  </div>
                  <div
                    className={`text-sm font-mono font-semibold mt-1 tabular-nums ${
                      gapReport.totalReferencedCount > 0
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {isBn
                      ? toBanglaDigits(gapReport.totalReferencedCount)
                      : gapReport.totalReferencedCount}
                  </div>
                </div>
              </div>

              {/* Concise technical note */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 px-3 py-2.5 text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  {isBn ? 'আইডি গ্যাপ নোট: ' : 'Scope: '}
                </span>
                {isBn
                  ? 'রেঞ্জ শুধু রিয়েল (নন-টেস্ট) অর্ডার থেকে গণনা করা হয়েছে। চেকআউট বাতিল বা ডিলিটেড টেস্ট অর্ডারের কারণে ফাঁকা নম্বর থাকতে পারে — শুধু "রেফারেন্সড" আইডিগুলো যাচাই করুন।'
                  : 'Sequence range is anchored strictly to real (non-test) orders. Aborted checkouts or deleted test records can leave gaps; review only IDs marked Referenced.'}
              </div>

              {/* Filter Toggle: All Missing vs Referenced Only */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  data-testid="gap-report-filter-group"
                  className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setGapReferencedOnly(false)}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                      !gapReferencedOnly
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {isBn
                      ? `সব গ্যাপ (${toBanglaDigits(gapReport.totalMissingCount)})`
                      : `All Missing (${gapReport.totalMissingCount})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setGapReferencedOnly(true)}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                      gapReferencedOnly
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {isBn
                      ? `শুধু রেফারেন্সড (${toBanglaDigits(gapReport.totalReferencedCount)})`
                      : `Referenced Only (${gapReport.totalReferencedCount})`}
                  </button>
                </div>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {(() => {
                    const shownIds = gapReferencedOnly
                      ? gapReport.totalReferencedCount
                      : gapReport.totalMissingCount;
                    return isBn
                      ? `${toBanglaDigits(shownIds)}টি আইডি · ${toBanglaDigits(gapRanges.length)}টি রেঞ্জ`
                      : `${shownIds} IDs · ${gapRanges.length} ranges`;
                  })()}
                </span>
              </div>

              {gapRanges.length === 0 ? (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/30 p-4 text-center text-xs font-medium text-slate-600 dark:text-slate-300">
                  {gapReferencedOnly
                    ? isBn
                      ? 'কোনো রেফারেন্সড অনুপস্থিত অর্ডার আইডি পাওয়া যায়নি।'
                      : 'No referenced missing Order IDs found.'
                    : isBn
                    ? 'কোনো অর্ডার আইডি গ্যাপ বা অনুপস্থিত রেফারেন্স পাওয়া যায়নি।'
                    : 'No missing Order ID gaps or broken references found.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {gapRanges.map((range) => {
                    const isSingle = range.count === 1;
                    const isExpanded = Boolean(expandedGapRangeIds[range.id]) || (isSingle && range.hasReferences);
                    return (
                      <div
                        key={range.id}
                        className="p-3 sm:p-3.5 bg-white dark:bg-slate-900 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-mono text-xs font-extrabold text-slate-900 dark:text-white">
                              {isSingle
                                ? range.startOrderId
                                : `${range.startOrderId} – ${range.endOrderId}`}
                            </span>
                            {!isSingle && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10.5px] font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                                {isBn
                                  ? `${toBanglaDigits(range.count)}টি আইডি`
                                  : `${range.count} IDs`}
                              </span>
                            )}
                            {range.hasReferences ? (
                              <span className="px-2 py-0.5 rounded-md text-[10.5px] font-bold border bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 tabular-nums">
                                {isBn
                                  ? `রেফারেন্সড (${toBanglaDigits(range.referencedCount)})`
                                  : `Referenced (${range.referencedCount})`}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-slate-50 dark:bg-slate-800/70 text-slate-500 border border-slate-200 dark:border-slate-700">
                                {isBn ? 'কোনো রেফারেন্স নেই' : 'Unreferenced'}
                              </span>
                            )}
                          </div>

                          {(!isSingle || range.entries[0]?.references.length > 0) && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedGapRangeIds((prev) => ({
                                  ...prev,
                                  [range.id]: !prev[range.id],
                                }))
                              }
                              className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                            >
                              {isExpanded
                                ? isBn
                                  ? 'লুকান'
                                  : 'Hide details'
                                : isBn
                                ? 'বিস্তারিত দেখুন'
                                : 'View details'}
                            </button>
                          )}
                        </div>

                        {isExpanded && (
                          <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                            {range.entries.map((entry) => (
                              <div key={entry.orderId} className="space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                                    {entry.orderId}
                                  </span>
                                  <span className="text-slate-500">
                                    {isBn ? entry.summaryBn : entry.summaryEn}
                                  </span>
                                </div>
                                {entry.references.length > 0 && (
                                  <ul className="space-y-1 pl-3 border-l-2 border-amber-200 text-[11px] text-slate-600 dark:text-slate-300">
                                    {entry.references.slice(0, 5).map((ref, idx) => (
                                      <li key={`${entry.orderId}-ref-${idx}`}>
                                        {isBn ? ref.detailBn : ref.detailEn}
                                      </li>
                                    ))}
                                    {entry.references.length > 5 && (
                                      <li className="text-slate-400">
                                        {isBn
                                          ? `আরও ${toBanglaDigits(entry.references.length - 5)}টি রেফারেন্স`
                                          : `+${entry.references.length - 5} more references`}
                                      </li>
                                    )}
                                  </ul>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex justify-end">
              <button
                type="button"
                onClick={() => setIsGapReportOpen(false)}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
              >
                {isBn ? 'বন্ধ করুন' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Review Request Modal (for Delivered orders) */}
      {reviewRequestOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setReviewRequestOrder(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center">
                  <Star className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    গ্রাহকের কাছে রিভিউ চান
                  </h3>
                  <p className="text-xs text-slate-500">
                    {reviewRequestOrder.deliveryName || reviewRequestOrder.customerName} · {reviewRequestOrder.id}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewRequestOrder(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  মেসেজ
                </label>
                <textarea
                  rows={4}
                  value={reviewRequestMessage}
                  onChange={(e) => setReviewRequestMessage(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCopyReviewMessage}
                  className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedReviewMsg ? 'কপি হয়েছে ✓' : 'মেসেজ কপি করুন'}</span>
                </button>

                {reviewRequestOrder.deliveryMobile || reviewRequestOrder.customerMobile || reviewRequestOrder.phone ? (
                  <a
                    href={generateWhatsAppDirectLink(
                      reviewRequestOrder.deliveryMobile ||
                        reviewRequestOrder.customerMobile ||
                        reviewRequestOrder.phone ||
                        '',
                      reviewRequestMessage
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>WhatsApp-এ পাঠান</span>
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Part 2B: Locked Order Popup (centered desktop / mobile bottom sheet) */}
      {lockedModalOrderId && (() => {
        const modalOrder = orders.find((o) => o.id === lockedModalOrderId);
        if (!modalOrder) return null;
        const activeLock = getOrderActiveLock(modalOrder, presenceNowTick);
        if (!activeLock || activeLock.staffId === currentStaff?.id) return null;
        return (
          <OrderLockedModal
            order={modalOrder}
            lock={activeLock}
            presenceRecord={allOrderPresencesMap[modalOrder.id] || null}
            currentStaffId={currentStaff?.id}
            isSuperAdmin={isSuperAdmin}
            nowMs={presenceNowTick}
            busyAction={lockedModalBusyAction}
            onClose={() => setLockedModalOrderId(null)}
            onViewReadOnly={() => {
              setLockedModalOrderId(null);
              enterOrderWorkspace(modalOrder, 'view', true);
            }}
            onJoinWaitQueue={async () => {
              if (!currentPresenceActor) return;
              setLockedModalBusyAction('wait');
              try {
                await joinOrderWaitQueue(modalOrder.id, currentPresenceActor);
                showSaveNotification('অপেক্ষা তালিকায় যুক্ত হয়েছেন।');
              } finally {
                setLockedModalBusyAction(null);
              }
            }}
            onRequestTakeover={async () => {
              if (!currentPresenceActor) return;
              setLockedModalBusyAction('takeover');
              try {
                await sendTakeoverRequest(modalOrder.id, currentPresenceActor, activeLock);
                showSaveNotification(`${activeLock.staffName}-কে টেকওভার অনুরোধ পাঠানো হয়েছে।`);
              } finally {
                setLockedModalBusyAction(null);
              }
            }}
            onForceTakeover={async () => {
              if (!currentPresenceActor || !isSuperAdmin) return;
              setLockedModalBusyAction('force');
              try {
                const res = await forceOrExpiredTakeoverOrderLock(
                  modalOrder.id,
                  currentPresenceActor,
                  { allowForceAsSuperAdmin: true }
                );
                if (res.success) {
                  setLockedModalOrderId(null);
                  enterOrderWorkspace(modalOrder, 'view', false);
                }
              } finally {
                setLockedModalBusyAction(null);
              }
            }}
          />
        );
      })()}
    </div>
  );
};
