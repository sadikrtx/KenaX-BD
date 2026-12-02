import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  History,
  Search,
  SlidersHorizontal,
  ShieldCheck,
  Download,
  Printer,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  RotateCcw,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Layers,
  Building2,
  PackagePlus,
  ExternalLink,
  CheckSquare,
  Square,
  CalendarClock,
} from 'lucide-react';
import { Order, Product, StaffUser, StockLog, StockMovementType, Supplier, UserRole } from '../../../types';
import { useLanguage } from '../../../context/LanguageContext';
import {
  MobileActionOverflowMenu,
  type MobileOverflowActionItem,
} from '../MobileActionOverflowMenu';
import { getOptimizedImageUrl, handleImageError } from '../../../utils/imageOptimizer';
import { fetchStockLogsPage, type PaginatedResult } from '../../../lib/firestorePagination';
import { adminDataCache } from '../../../lib/adminCache';
import { getDealers } from '../../../lib/dealerStorage';
import {
  EnrichedInventoryRow,
  INVENTORY_LOW_STOCK_THRESHOLD,
  MOVEMENT_TYPE_META,
  buildInventoryDataset,
  buildUnifiedSuppliersList,
  exportInventoryToCsv,
  formatInvDateTime,
  formatInvNumber,
  formatInvTaka,
  inferLogMovementType,
} from '../../../utils/inventoryEngine';
import {
  CategoryStockBreakdownCard,
  InventoryStatusStrip,
  StockMovementChartCard,
} from './InventoryCharts';
import { AdjustStockDrawer, StockAdjustmentPayload } from './AdjustStockDrawer';
import { resolveOrderByAnyId } from '../../../utils/orderIntegrityAudit';
import { useHistoryModal } from '../../../utils/navigationHistory';

export interface InventoryWorkspaceProps {
  products: Product[];
  orders?: Order[];
  stockLogs: StockLog[];
  suppliers?: Supplier[];
  onAdjustStock: (
    productId: string,
    changeAmount: number,
    reason: string,
    details?: StockAdjustmentPayload
  ) => Promise<void> | void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  lowStockThreshold?: number;
  onUpdateLowStockThreshold?: (nextThreshold: number) => Promise<void> | void;
  onNavigateToOrdersWithSearch?: (query: string) => void;
  cacheScope?: string;
  initialStatusFilter?: string | null;
  onClearInitialStatusFilter?: () => void;
}

export const InventoryWorkspace: React.FC<InventoryWorkspaceProps> = ({
  products,
  orders = [],
  stockLogs,
  suppliers = [],
  onAdjustStock,
  currentRole,
  currentStaff,
  lowStockThreshold = 5,
  onUpdateLowStockThreshold,
  onNavigateToOrdersWithSearch,
  cacheScope,
  initialStatusFilter = null,
  onClearInitialStatusFilter,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const effectiveScope =
    cacheScope ||
    adminDataCache.makeScope(currentStaff?.id || currentStaff?.email || 'staff', currentRole);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Sub-view state (no repeated "Inventory" label)
  const [activeSubTab, setActiveSubTab] = useState<'skus' | 'history'>('skus');

  // SKU filters & expansion
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter || 'all');

  useEffect(() => {
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter);
      setActiveSubTab('skus');
      onClearInitialStatusFilter?.();
    }
  }, [initialStatusFilter, onClearInitialStatusFilter]);
  const [expandedProductIds, setExpandedProductIds] = useState<Set<string>>(new Set());

  // Bulk Verify selection (N9)
  const [selectedVerifyIds, setSelectedVerifyIds] = useState<Set<string>>(new Set());
  const [bulkVerifyQueue, setBulkVerifyQueue] = useState<Product[]>([]);
  const [bulkVerifyIndex, setBulkVerifyIndex] = useState<number>(0);

  // Right-side Adjust / Verify Drawer state (E)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerProduct, setDrawerProduct] = useState<Product | null>(null);
  const [drawerMode, setDrawerMode] = useState<StockMovementType>('stock_in');

  // History sub-view filters & pagination (Fix 4)
  const [logSearchQuery, setLogSearchQuery] = useState('');
  const [logTypeFilter, setLogTypeFilter] = useState<string>('all');
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(25);
  const [isLoadingLogPage, setIsLoadingLogPage] = useState(false);
  const [stockLogPageResult, setStockLogPageResult] = useState<PaginatedResult<StockLog> | null>(
    null
  );

  // Toast feedback
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  // Store-wide Low Stock Threshold setting (same stored key lowStockThreshold, default 5)
  const [thresholdInput, setThresholdInput] = useState<number>(
    typeof lowStockThreshold === 'number' && Number.isFinite(lowStockThreshold)
      ? lowStockThreshold
      : 5
  );
  const [isSavingThreshold, setIsSavingThreshold] = useState(false);

  useEffect(() => {
    if (typeof lowStockThreshold === 'number' && Number.isFinite(lowStockThreshold)) {
      setThresholdInput(lowStockThreshold);
    }
  }, [lowStockThreshold]);

  const handleSaveThreshold = async (e: React.FormEvent) => {
    e.preventDefault();
    const safeVal = Math.max(0, Math.round(Number(thresholdInput) || 5));
    setThresholdInput(safeVal);
    if (!onUpdateLowStockThreshold) return;
    setIsSavingThreshold(true);
    try {
      await onUpdateLowStockThreshold(safeVal);
      showToast(
        isBn
          ? `কম স্টক সতর্কতা সীমা সংরক্ষিত হয়েছে (${formatInvNumber(safeVal, true)} ইউনিট)`
          : `Low Stock Threshold saved (${safeVal} units)`
      );
    } finally {
      setIsSavingThreshold(false);
    }
  };

  // Unified suppliers + dealers dropdown source (N4 - display/link only)
  const unifiedSuppliers = useMemo(() => {
    const dealers = getDealers();
    return buildUnifiedSuppliersList(suppliers, dealers);
  }, [suppliers]);

  // Returned orders list for N3 Damage / Return-to-Stock routing inside Adjust drawer
  const returnedOrders = useMemo(
    () =>
      orders.filter((o) => {
        const s = String(o.orderStatus || '').trim().toLowerCase();
        return s === 'returned' || s === 'refunded';
      }),
    [orders]
  );

  // Master enriched inventory dataset
  const dataset = useMemo(
    () => buildInventoryDataset(products, orders, stockLogs),
    [products, orders, stockLogs]
  );

  const uniqueCategories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort();
  }, [products]);

  const unverifiedRows = useMemo(
    () => dataset.rows.filter((r) => r.isUnverified),
    [dataset.rows]
  );

  // Keep selectedVerifyIds synced when products get verified
  useEffect(() => {
    const validIds = new Set(unverifiedRows.map((r) => r.product.id));
    setSelectedVerifyIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [unverifiedRows]);

  // Filtered SKU rows
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dataset.rows.filter((row) => {
      if (q) {
        const matchName = row.product.name.toLowerCase().includes(q);
        const matchSku = (row.product.sku || '').toLowerCase().includes(q);
        const matchCat = (row.product.category || '').toLowerCase().includes(q);
        const matchVariant = row.variants.some(
          (v) => v.name.toLowerCase().includes(q) || (v.sku || '').toLowerCase().includes(q)
        );
        if (!matchName && !matchSku && !matchCat && !matchVariant) return false;
      }
      if (categoryFilter !== 'all' && (row.product.category || 'অন্যান্য') !== categoryFilter) {
        return false;
      }
      if (statusFilter === 'low_or_out') {
        if (row.status !== 'low' && row.status !== 'out') return false;
      } else if (statusFilter !== 'all' && row.status !== statusFilter) {
        return false;
      }
      return true;
    });
  }, [dataset.rows, searchQuery, categoryFilter, statusFilter]);

  const filteredCostTotal = useMemo(
    () => filteredRows.reduce((sum, r) => sum + (r.costValue || 0), 0),
    [filteredRows]
  );

  // Drawer helpers
  const openAdjustDrawer = (product: Product, mode: StockMovementType = 'stock_in') => {
    setBulkVerifyQueue([]);
    setBulkVerifyIndex(0);
    setDrawerProduct(product);
    setDrawerMode(mode);
    setDrawerOpen(true);
  };

  const openBulkVerifyQueue = () => {
    const targets = unverifiedRows
      .filter((r) => selectedVerifyIds.has(r.product.id))
      .map((r) => r.product);
    if (targets.length === 0) return;
    setBulkVerifyQueue(targets);
    setBulkVerifyIndex(0);
    setDrawerProduct(targets[0]);
    setDrawerMode('verification_correction');
    setDrawerOpen(true);
  };

  const handleCloseDrawer = () => {
    setDrawerOpen(false);
    setDrawerProduct(null);
    setBulkVerifyQueue([]);
    setBulkVerifyIndex(0);
  };

  useHistoryModal(drawerOpen, handleCloseDrawer, 'inventory-adjust-stock-drawer');

  const handleSkipBulkItem = () => {
    const nextIdx = bulkVerifyIndex + 1;
    if (nextIdx < bulkVerifyQueue.length) {
      setBulkVerifyIndex(nextIdx);
      setDrawerProduct(bulkVerifyQueue[nextIdx]);
    } else {
      handleCloseDrawer();
    }
  };

  const handleDrawerSubmit = async (payload: StockAdjustmentPayload) => {
    await onAdjustStock(payload.productId, payload.changeAmount, payload.reason, payload);

    const targetName = drawerProduct?.name || '';
    const isVerify = payload.movementType === 'verification_correction';

    showToast(
      isVerify
        ? isBn
          ? `স্টক যাচাই সম্পন্ন: ${targetName} (${formatInvNumber(payload.newStock, true)} ইউনিট)`
          : `Stock verified: ${targetName} (${payload.newStock} units)`
        : isBn
        ? `স্টক আপডেট হয়েছে: ${targetName} (${formatInvNumber(payload.previousStock, true)} → ${formatInvNumber(payload.newStock, true)})`
        : `Stock updated: ${targetName} (${payload.previousStock} → ${payload.newStock})`
    );

    if (bulkVerifyQueue.length > 0) {
      setSelectedVerifyIds((prev) => {
        const next = new Set(prev);
        next.delete(payload.productId);
        return next;
      });
      const nextIdx = bulkVerifyIndex + 1;
      if (nextIdx < bulkVerifyQueue.length) {
        setBulkVerifyIndex(nextIdx);
        setDrawerProduct(bulkVerifyQueue[nextIdx]);
        return;
      }
    }

    handleCloseDrawer();
  };

  // N6: Rapid barcode-style SKU Enter shortcut
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const raw = searchQuery.trim().toLowerCase();
    if (!raw) return;

    const exactSkuMatch = dataset.rows.find(
      (r) =>
        (r.product.sku || '').trim().toLowerCase() === raw ||
        r.variants.some((v) => (v.sku || '').trim().toLowerCase() === raw)
    );
    const targetRow = exactSkuMatch || (filteredRows.length === 1 ? filteredRows[0] : null);
    if (targetRow) {
      e.preventDefault();
      openAdjustDrawer(
        targetRow.product,
        targetRow.isUnverified ? 'verification_correction' : 'stock_in'
      );
    }
  };

  const toggleExpandVariants = (productId: string) => {
    setExpandedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const toggleSelectVerifyId = (productId: string) => {
    setSelectedVerifyIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const toggleSelectAllUnverified = () => {
    if (selectedVerifyIds.size === unverifiedRows.length && unverifiedRows.length > 0) {
      setSelectedVerifyIds(new Set());
    } else {
      setSelectedVerifyIds(new Set(unverifiedRows.map((r) => r.product.id)));
    }
  };

  const handleViewProductHistory = (product: Product) => {
    setActiveSubTab('history');
    setLogSearchQuery(product.sku || product.name);
    setLogTypeFilter('all');
  };

  // Stock Logs pagination (Fix 4)
  const hasActiveLogFilters = logSearchQuery.trim().length > 0 || logTypeFilter !== 'all';

  const loadStockLogsPage = useCallback(
    async (targetPage: number, targetSize: number, forceRefresh = false) => {
      setIsLoadingLogPage(true);
      try {
        const res = await fetchStockLogsPage(effectiveScope, targetPage, targetSize, {
          forceRefresh,
          fallbackItems: stockLogs,
        });
        setStockLogPageResult(res);
        if (res.page !== targetPage) {
          setLogPage(res.page);
        }
      } finally {
        setIsLoadingLogPage(false);
      }
    },
    [effectiveScope, stockLogs]
  );

  useEffect(() => {
    if (activeSubTab === 'history' && !hasActiveLogFilters) {
      loadStockLogsPage(logPage, logPageSize, false);
    }
  }, [activeSubTab, logPage, logPageSize, hasActiveLogFilters, effectiveScope]);

  useEffect(() => {
    setLogPage(1);
  }, [logSearchQuery, logTypeFilter, logPageSize]);

  useEffect(() => {
    const onStockUpdated = () => {
      adminDataCache.invalidateCollection(effectiveScope, 'stockLogs');
      if (activeSubTab === 'history' && !hasActiveLogFilters) {
        setLogPage(1);
        loadStockLogsPage(1, logPageSize, true);
      }
    };
    window.addEventListener('kenax_stock_logs_updated', onStockUpdated);
    return () => window.removeEventListener('kenax_stock_logs_updated', onStockUpdated);
  }, [activeSubTab, effectiveScope, hasActiveLogFilters, logPageSize, loadStockLogsPage]);

  const filteredStockLogs = useMemo(() => {
    if (!hasActiveLogFilters) {
      if (logPage === 1 && stockLogPageResult?.items) {
        const byId = new Map<string, StockLog>();
        stockLogs.slice(0, logPageSize).forEach((l) => {
          if (l?.id) byId.set(l.id, l);
        });
        stockLogPageResult.items.forEach((l) => {
          if (l?.id && !byId.has(l.id)) byId.set(l.id, l);
        });
        return Array.from(byId.values())
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
          .slice(0, logPageSize);
      }
      if (stockLogPageResult?.items && stockLogPageResult.items.length > 0) {
        return stockLogPageResult.items;
      }
      const start = (logPage - 1) * logPageSize;
      return stockLogs.slice(start, start + logPageSize);
    }

    const q = logSearchQuery.trim().toLowerCase();
    return stockLogs.filter((log) => {
      if (q) {
        const hay = [
          log.sku,
          log.productName,
          log.variantName,
          log.reason,
          log.staffName,
          log.orderId,
          log.supplierName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (logTypeFilter !== 'all') {
        const inferred = inferLogMovementType(log);
        if (inferred !== logTypeFilter) return false;
      }
      return true;
    });
  }, [
    stockLogs,
    stockLogPageResult,
    hasActiveLogFilters,
    logPage,
    logPageSize,
    logSearchQuery,
    logTypeFilter,
  ]);

  const displayedStockLogs = useMemo(() => {
    if (!hasActiveLogFilters) return filteredStockLogs;
    const start = (logPage - 1) * logPageSize;
    return filteredStockLogs.slice(start, start + logPageSize);
  }, [filteredStockLogs, hasActiveLogFilters, logPage, logPageSize]);

  const totalKnownStockLogs = hasActiveLogFilters
    ? filteredStockLogs.length
    : Math.max(stockLogPageResult?.totalCount ?? 0, stockLogs.length);
  const totalStockLogPages = Math.max(1, Math.ceil(totalKnownStockLogs / logPageSize));
  const canLogPrev = logPage > 1;
  const canLogNext = hasActiveLogFilters
    ? logPage < totalStockLogPages
    : Boolean(stockLogPageResult?.hasNextPage) || logPage < totalStockLogPages;

  const drawerReservedQty = useMemo(() => {
    if (!drawerProduct) return 0;
    const found = dataset.rows.find((r) => r.product.id === drawerProduct.id);
    return found?.reserved || 0;
  }, [drawerProduct, dataset.rows]);

  const renderStatusCell = (row: EnrichedInventoryRow) => {
    if (row.isUnverified) {
      return (
        <button
          type="button"
          onClick={() => openAdjustDrawer(row.product, 'verification_correction')}
          className="inline-flex items-center gap-1 rounded-md border border-[#F2A007]/60 bg-[#FEF7E6] hover:bg-[#F2A007] px-2.5 py-1 text-[11px] font-bold text-amber-950 transition-colors cursor-pointer whitespace-nowrap"
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>{isBn ? 'স্টক যাচাই' : 'Verify Stock'}</span>
        </button>
      );
    }

    if (row.status === 'healthy') {
      return (
        <span className="inline-flex items-center rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
          {isBn ? 'স্বাভাবিক' : 'Healthy'}
        </span>
      );
    }

    if (row.status === 'low') {
      return (
        <span className="inline-flex items-center rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
          {isBn ? 'কম স্টক' : 'Low Stock'}
        </span>
      );
    }

    return (
      <span className="inline-flex items-center rounded-md border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 text-[11px] font-semibold text-rose-800 dark:text-rose-300 whitespace-nowrap">
        {isBn ? 'স্টক শেষ' : 'Out of Stock'}
      </span>
    );
  };

  // Consistent Reserved rendering (Fix 5) — identical neutral slate/teal treatment for 0, 1, 2, ...
  const renderReservedBadge = (reserved: number) => (
    <span className="inline-flex min-w-[2.25rem] items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
      {formatInvNumber(reserved, isBn)}
    </span>
  );

  const renderMovementBadge = (type: StockMovementType) => {
    const meta = MOVEMENT_TYPE_META[type] || MOVEMENT_TYPE_META.manual_adjustment;
    const toneClass =
      meta.tone === 'teal'
        ? 'border-teal-200 dark:border-teal-900 bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300'
        : meta.tone === 'marigold'
        ? 'border-[#F2A007]/50 bg-[#FEF7E6] dark:bg-amber-950/40 text-amber-900 dark:text-amber-300'
        : meta.tone === 'red'
        ? 'border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
        : meta.tone === 'amber'
        ? 'border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
        : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300';

    return (
      <span
        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${toneClass}`}
      >
        {isBn ? meta.bn : meta.en}
      </span>
    );
  };

  return (
    <div className="-m-4 sm:-m-6 lg:-m-8 p-4 sm:p-6 lg:p-8 min-h-full bg-[#FFF9EC] dark:bg-slate-950">
      {/* Main Interactive Screen Content (hidden in Print mode) */}
      <div className="space-y-5 print:hidden max-w-full overflow-x-clip">
        {/* Toast Feedback */}
        {toastMessage && (
          <div className="fixed top-5 right-5 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-[#0F766E]/30 bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* 1. Headline Summary Cards (4 clean cards — NO subtitles, NO standalone Delivered 6th card) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {/* Card 1: Total Verified Stock + Active SKUs merged + Separated Unverified (999) (Fix 1 & D) */}
          <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                {isBn ? 'যাচাইকৃত মোট স্টক' : 'Verified Stock'}
              </span>
              <Boxes className="h-4 w-4 text-[#0F766E] shrink-0" />
            </div>

            <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatInvNumber(dataset.verifiedUnitsTotal, isBn)}
              </span>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                {isBn
                  ? `· ${formatInvNumber(products.length, true)}টি SKU`
                  : `· ${products.length} Active SKUs`}
              </span>
            </div>

            {dataset.unverifiedSkuCount > 0 && (
              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold">
                <span className="text-amber-800 dark:text-amber-400">
                  {isBn
                    ? `যাচাই হয়নি (৯৯৯): ${formatInvNumber(dataset.unverifiedUnitsTotal, true)} (${formatInvNumber(dataset.unverifiedSkuCount, true)}টি)`
                    : `Unverified (999): ${dataset.unverifiedUnitsTotal.toLocaleString()} (${dataset.unverifiedSkuCount})`}
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {isBn
                    ? `সর্বমোট ${formatInvNumber(dataset.grandPhysicalTotal, true)}`
                    : `Total ${dataset.grandPhysicalTotal.toLocaleString()}`}
                </span>
              </div>
            )}
          </div>

          {/* Card 2: Low Stock (Fix 3 & Fix 7 — zero is calm neutral, no "Reorder required") */}
          <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                {isBn ? 'কম স্টক (১–১০)' : 'Low Stock (1–10)'}
              </span>
              <AlertTriangle
                className={`h-4 w-4 shrink-0 ${
                  dataset.lowCount > 0 ? 'text-amber-600' : 'text-slate-400'
                }`}
              />
            </div>
            <div className="mt-2">
              <span
                className={`text-2xl font-extrabold font-mono tabular-nums ${
                  dataset.lowCount > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {formatInvNumber(dataset.lowCount, isBn)}
              </span>
            </div>
          </div>

          {/* Card 3: Out of Stock (Fix 3 & Fix 7 — zero is calm neutral, muted red ONLY when > 0) */}
          <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                {isBn ? 'স্টক শেষ (০)' : 'Out of Stock (0)'}
              </span>
              <Boxes
                className={`h-4 w-4 shrink-0 ${
                  dataset.outCount > 0 ? 'text-rose-700' : 'text-slate-400'
                }`}
              />
            </div>
            <div className="mt-2">
              <span
                className={`text-2xl font-extrabold font-mono tabular-nums ${
                  dataset.outCount > 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {formatInvNumber(dataset.outCount, isBn)}
              </span>
            </div>
          </div>

          {/* Card 4: Reserved Orders (Neutral Slate/Teal) + Verified Cost Value (N12) */}
          <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                {isBn ? 'রিজার্ভড ইউনিট' : 'Reserved Units'}
              </span>
              <Clock className="h-4 w-4 text-slate-500 shrink-0" />
            </div>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-2xl font-extrabold font-mono tabular-nums text-slate-800 dark:text-slate-100">
                {formatInvNumber(dataset.totalReservedOverall, isBn)}
              </span>
              {dataset.costedSkuCount > 0 && (
                <span className="text-xs font-bold font-mono tabular-nums text-[#0F766E] dark:text-teal-400">
                  {isBn ? 'ক্রয়মূল্য: ' : 'Cost: '}
                  {formatInvTaka(dataset.totalCostValue, isBn)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Relocated Low Stock Threshold small card (stored key: settings.lowStockThreshold, default value: 5) */}
        <form
          onSubmit={handleSaveThreshold}
          data-testid="inventory-low-stock-threshold-card"
          className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <SlidersHorizontal className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                {isBn ? 'কম স্টক সতর্কতা সীমা (Low Stock Threshold)' : 'Low Stock Threshold'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isBn
                  ? `ডিফল্ট সতর্কতা সীমা: ${formatInvNumber(thresholdInput, true)} ইউনিট`
                  : `Default alert threshold: ${thresholdInput} units`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={1000}
              data-testid="inventory-low-stock-threshold-input"
              value={thresholdInput}
              onChange={(e) =>
                setThresholdInput(Math.max(0, Math.round(Number(e.target.value) || 0)))
              }
              className="w-24 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-xs font-bold font-mono text-slate-900 dark:text-white focus:border-[#0F766E] focus:bg-white focus:outline-hidden"
            />
            <button
              type="submit"
              disabled={isSavingThreshold}
              data-testid="inventory-low-stock-threshold-save"
              className="min-h-[34px] rounded-lg bg-[#0F766E] hover:bg-[#0D655E] px-3 py-1 text-xs font-bold text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSavingThreshold
                ? isBn
                  ? 'সেভ হচ্ছে...'
                  : 'Saving...'
                : isBn
                ? 'সেভ করুন'
                : 'Save'}
            </button>
          </div>
        </form>

        {/* 2. Sub-View Tabs + Export / Print / Bulk Verify Actions (No repeated "Inventory" label) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5DEC9] dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveSubTab('skus')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeSubTab === 'skus'
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-white dark:bg-slate-900 border border-[#E5DEC9] dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
              }`}
            >
              <Boxes className="h-4 w-4" />
              <span>{isBn ? 'পণ্য তালিকা (SKU)' : 'SKU List'}</span>
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                  activeSubTab === 'skus'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {formatInvNumber(products.length, isBn)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('history')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeSubTab === 'history'
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-white dark:bg-slate-900 border border-[#E5DEC9] dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
              }`}
            >
              <History className="h-4 w-4" />
              <span>{isBn ? 'স্টক ইতিহাস' : 'Stock History'}</span>
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                  activeSubTab === 'history'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {formatInvNumber(stockLogs.length, isBn)}
              </span>
            </button>
          </div>

          {/* Desktop Actions (all visible on md+) */}
          <div className="hidden md:flex flex-wrap items-center gap-2">
            {activeSubTab === 'skus' && selectedVerifyIds.size > 0 && (
              <button
                type="button"
                onClick={openBulkVerifyQueue}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F2A007] hover:bg-[#D98E04] px-3 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {isBn
                    ? `একাধিক যাচাই (${formatInvNumber(selectedVerifyIds.size, true)})`
                    : `Bulk Verify (${selectedVerifyIds.size})`}
                </span>
              </button>
            )}

            {activeSubTab === 'skus' && (
              <>
                <button
                  type="button"
                  onClick={() => exportInventoryToCsv(filteredRows, isBn)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5DEC9] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-[#0F766E]" />
                  <span>{isBn ? 'CSV রপ্তানি' : 'Export CSV'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5DEC9] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" />
                  <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
                </button>
              </>
            )}

            {activeSubTab === 'history' && logSearchQuery && (
              <button
                type="button"
                onClick={() => {
                  setLogSearchQuery('');
                  setLogTypeFilter('all');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F766E]/30 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-[#0F766E] hover:bg-teal-50 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>
                  {isBn ? `ফিল্টার সরান (${logSearchQuery})` : `Clear (${logSearchQuery})`}
                </span>
              </button>
            )}
          </div>

          {/* Mobile Actions: Primary Button + Single Overflow Menu ("⋯") */}
          <div className="flex md:hidden items-center gap-2 w-full sm:w-auto justify-end">
            {activeSubTab === 'skus' && selectedVerifyIds.size > 0 ? (
              <button
                type="button"
                onClick={openBulkVerifyQueue}
                className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F2A007] hover:bg-[#D98E04] px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>
                  {isBn
                    ? `একাধিক যাচাই (${formatInvNumber(selectedVerifyIds.size, true)})`
                    : `Bulk Verify (${selectedVerifyIds.size})`}
                </span>
              </button>
            ) : activeSubTab === 'skus' ? (
              <button
                type="button"
                onClick={() => exportInventoryToCsv(filteredRows, isBn)}
                className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] px-3.5 py-2 text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>{isBn ? 'CSV রপ্তানি' : 'Export CSV'}</span>
              </button>
            ) : null}

            <MobileActionOverflowMenu
              testId="inventory-mobile-overflow"
              ariaLabel={isBn ? 'ইনভেন্টরির আরও অ্যাকশন' : 'More inventory actions'}
              sheetTitle={isBn ? 'ইনভেন্টরি অ্যাকশন' : 'Inventory Actions'}
              items={([
                ...(activeSubTab === 'skus' && selectedVerifyIds.size > 0
                  ? [
                      {
                        id: 'export-csv',
                        label: isBn ? 'CSV রপ্তানি করুন' : 'Export CSV',
                        icon: <Download className="h-4 w-4 text-[#0F766E]" />,
                        onClick: () => exportInventoryToCsv(filteredRows, isBn),
                      },
                    ]
                  : []),
                ...(activeSubTab === 'skus'
                  ? [
                      {
                        id: 'print-inventory',
                        label: isBn ? 'তালিকা প্রিন্ট করুন' : 'Print List',
                        icon: <Printer className="h-4 w-4 text-slate-600 dark:text-slate-300" />,
                        onClick: () => window.print(),
                      },
                    ]
                  : []),
                ...(activeSubTab === 'history' && logSearchQuery
                  ? [
                      {
                        id: 'clear-history-filter',
                        label: isBn ? `ফিল্টার সরান (${logSearchQuery})` : `Clear (${logSearchQuery})`,
                        icon: <RotateCcw className="h-4 w-4 text-[#0F766E]" />,
                        onClick: () => {
                          setLogSearchQuery('');
                          setLogTypeFilter('all');
                        },
                      },
                    ]
                  : []),
              ] satisfies MobileOverflowActionItem[])}
            />
          </div>
        </div>

        {activeSubTab === 'skus' ? (
          <>
            {/* 3. Compact Status Summary Strip (C1 — replaces donut, includes Delivered Units + unified threshold) */}
            <InventoryStatusStrip
              healthyCount={dataset.healthyCount}
              lowCount={dataset.lowCount}
              outCount={dataset.outCount}
              unverifiedCount={dataset.unverifiedSkuCount}
              deliveredTotal={dataset.totalDeliveredOverall}
              activeStatusFilter={statusFilter}
              onSelectStatus={setStatusFilter}
              isBn={isBn}
            />

            {/* 4. Visual Analytics: C2 (Category Table / Bar Chart) + C3 (Real Movement History Chart) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <CategoryStockBreakdownCard
                categories={dataset.categorySummaries}
                useTable={dataset.useCategoryTable}
                activeCategory={categoryFilter}
                onSelectCategory={setCategoryFilter}
                isBn={isBn}
              />

              <StockMovementChartCard buckets={dataset.movementBuckets} isBn={isBn} />
            </div>

            {/* 5. Search (with Barcode-style Enter Rapid Entry N6) & Filters */}
            <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3">
              <div className="relative flex-1 min-w-0">
                <Search className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={
                    isBn
                      ? 'SKU স্ক্যান/টাইপ করে Enter চাপুন, অথবা পণ্যের নাম খুঁজুন...'
                      : 'Scan/type SKU + Enter to adjust, or search product...'
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-10 pr-16 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-hidden"
                />
                <span className="pointer-events-none hidden sm:inline-flex items-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2">
                  Enter ↵
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:flex md:flex-wrap items-stretch md:items-center gap-2 shrink-0">
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label={isBn ? 'ক্যাটাগরি ফিল্টার' : 'Filter by category'}
                  className="w-full md:w-auto min-w-0 min-h-[40px] md:min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <option value="all">{isBn ? 'সকল ক্যাটাগরি' : 'All Categories'}</option>
                  {uniqueCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label={isBn ? 'স্টক অবস্থা ফিল্টার' : 'Filter by status'}
                  className="w-full md:w-auto min-w-0 min-h-[40px] md:min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <option value="all">{isBn ? 'সকল অবস্থা' : 'All Statuses'}</option>
                  <option value="healthy">
                    {isBn
                      ? `স্বাভাবিক (>${formatInvNumber(INVENTORY_LOW_STOCK_THRESHOLD, true)})`
                      : `Healthy (>${INVENTORY_LOW_STOCK_THRESHOLD})`}
                  </option>
                  <option value="low_or_out">
                    {isBn
                      ? `কম ও শেষ স্টক (০–${formatInvNumber(INVENTORY_LOW_STOCK_THRESHOLD, true)})`
                      : `Low & Out of Stock (0–${INVENTORY_LOW_STOCK_THRESHOLD})`}
                  </option>
                  <option value="low">
                    {isBn
                      ? `কম স্টক (১–${formatInvNumber(INVENTORY_LOW_STOCK_THRESHOLD, true)})`
                      : `Low Stock (1–${INVENTORY_LOW_STOCK_THRESHOLD})`}
                  </option>
                  <option value="out">{isBn ? 'স্টক শেষ (০)' : 'Out of Stock (0)'}</option>
                  {dataset.unverifiedSkuCount > 0 && (
                    <option value="unverified">
                      {isBn
                        ? `যাচাই বাকি (${formatInvNumber(dataset.unverifiedSkuCount, true)})`
                        : `Verify Stock (${dataset.unverifiedSkuCount})`}
                    </option>
                  )}
                </select>

                {unverifiedRows.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAllUnverified}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#F2A007]/60 bg-[#FEF7E6] hover:bg-[#FDECC4] px-3 py-2.5 text-xs font-bold text-amber-950 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {selectedVerifyIds.size === unverifiedRows.length ? (
                      <CheckSquare className="h-3.5 w-3.5" />
                    ) : (
                      <Square className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {selectedVerifyIds.size === unverifiedRows.length
                        ? isBn
                          ? 'নির্বাচন সরান'
                          : 'Deselect 999'
                        : isBn
                        ? `সব ৯৯৯ নির্বাচন (${formatInvNumber(unverifiedRows.length, true)})`
                        : `Select All 999 (${unverifiedRows.length})`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* 6. SKU Table (Desktop) + Card Stack (Mobile — zero 360px overflow) */}
            <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {/* Desktop Table */}
              <div className="hidden lg:block overflow-x-auto visible-x-scrollbar">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#FAF5E8] dark:bg-slate-800/80 border-b border-[#E5DEC9] dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      <th className="py-3 pl-3.5 pr-1.5 w-8 text-center">
                        {unverifiedRows.length > 0 && (
                          <input
                            type="checkbox"
                            checked={
                              selectedVerifyIds.size === unverifiedRows.length &&
                              unverifiedRows.length > 0
                            }
                            onChange={toggleSelectAllUnverified}
                            aria-label={isBn ? 'সব যাচাই বাকি নির্বাচন' : 'Select all unverified'}
                            className="h-3.5 w-3.5 accent-[#F2A007] cursor-pointer"
                          />
                        )}
                      </th>
                      <th className="py-3 px-3">{isBn ? 'পণ্য ও SKU' : 'Product & SKU'}</th>
                      <th className="py-3 px-3">{isBn ? 'ক্যাটাগরি' : 'Category'}</th>
                      <th className="py-3 px-2.5 text-right whitespace-nowrap">
                        {isBn ? 'ফিজিক্যাল' : 'Physical'}
                      </th>
                      <th className="py-3 px-2.5 text-center whitespace-nowrap">
                        {isBn ? 'রিজার্ভড' : 'Reserved'}
                      </th>
                      <th className="py-3 px-2.5 text-right whitespace-nowrap">
                        {isBn ? 'বিক্রিযোগ্য' : 'Available'}
                      </th>
                      <th className="py-3 px-2.5 text-right whitespace-nowrap">
                        {isBn ? 'ডেলিভার্ড' : 'Delivered'}
                      </th>
                      <th className="py-3 px-2.5 text-right whitespace-nowrap">
                        {isBn ? 'আনুমানিক দিন' : 'Est. Days'}
                      </th>
                      <th className="py-3 px-2.5 text-right whitespace-nowrap">
                        {isBn ? 'ক্রয়মূল্য (৳)' : 'Cost Value'}
                      </th>
                      <th className="py-3 px-2.5 text-center whitespace-nowrap">
                        {isBn ? 'অবস্থা' : 'Status'}
                      </th>
                      <th className="py-3 px-2.5 whitespace-nowrap">
                        {isBn ? 'সর্বশেষ আপডেট' : 'Last Updated'}
                      </th>
                      <th className="py-3 pl-2.5 pr-4 text-right whitespace-nowrap">
                        {isBn ? 'অ্যাকশন' : 'Actions'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={12}
                          className="py-12 text-center text-xs font-semibold text-slate-500 dark:text-slate-400"
                        >
                          {isBn
                            ? 'আপনার ফিল্টারের সাথে কোনো পণ্য মেলেনি'
                            : 'No products match your filter criteria'}
                        </td>
                      </tr>
                    ) : (
                      filteredRows.map((row) => {
                        const p = row.product;
                        const isExpanded = expandedProductIds.has(p.id);
                        const hasStoredVariants = row.variants.length > 0;
                        const isChecked = selectedVerifyIds.has(p.id);

                        return (
                          <React.Fragment key={p.id}>
                            <tr className="hover:bg-[#FFF9EC]/60 dark:hover:bg-slate-800/40 transition-colors">
                              <td className="py-3 pl-3.5 pr-1.5 text-center">
                                {row.isUnverified ? (
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => toggleSelectVerifyId(p.id)}
                                    aria-label={isBn ? `${p.name} নির্বাচন` : `Select ${p.name}`}
                                    className="h-3.5 w-3.5 accent-[#F2A007] cursor-pointer"
                                  />
                                ) : null}
                              </td>

                              <td className="py-3 px-3">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {hasStoredVariants && (
                                    <button
                                      type="button"
                                      onClick={() => toggleExpandVariants(p.id)}
                                      aria-label={isBn ? 'ভ্যারিয়েন্ট দেখুন' : 'Toggle variants'}
                                      className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                                    >
                                      {isExpanded ? (
                                        <ChevronDown className="h-3.5 w-3.5" />
                                      ) : (
                                        <ChevronRight className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                  )}
                                  <img
                                    src={getOptimizedImageUrl(p.images?.[0] || '', 80)}
                                    alt={p.name}
                                    referrerPolicy="no-referrer"
                                    onError={(e) => handleImageError(e, p.images?.[0])}
                                    className="h-9 w-9 rounded-lg object-cover bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900 dark:text-white truncate max-w-[210px]">
                                      {p.name}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 dark:text-slate-400">
                                      <span className="font-mono font-semibold">#{p.sku}</span>
                                      {hasStoredVariants && (
                                        <span className="inline-flex items-center gap-0.5 text-[#0F766E] dark:text-teal-400 font-semibold">
                                          <Layers className="h-3 w-3" />
                                          {formatInvNumber(row.variants.length, isBn)}
                                        </span>
                                      )}
                                      {row.lastSupplierName && (
                                        <span className="inline-flex items-center gap-0.5 truncate max-w-[140px]">
                                          <Building2 className="h-3 w-3 shrink-0" />
                                          <span className="truncate">{row.lastSupplierName}</span>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>

                              <td className="py-3 px-3 text-slate-600 dark:text-slate-300 font-medium">
                                <span className="line-clamp-2 max-w-[140px]">
                                  {p.category || (isBn ? 'অন্যান্য' : 'General')}
                                </span>
                              </td>

                              {/* Read-Only Physical Stock (Fix 2) */}
                              <td className="py-3 px-2.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                <span className={row.isUnverified ? 'text-amber-700 dark:text-amber-400' : ''}>
                                  {formatInvNumber(row.physical, isBn)}
                                </span>
                              </td>

                              {/* Consistent Reserved Column (Fix 5) */}
                              <td className="py-3 px-2.5 text-center whitespace-nowrap">
                                {renderReservedBadge(row.reserved)}
                              </td>

                              {/* Available to Sell */}
                              <td className="py-3 px-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                                {row.isUnverified ? (
                                  <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                                    {isBn ? 'যাচাই বাকি' : 'Unverified'}
                                  </span>
                                ) : (
                                  <span
                                    className={
                                      row.status === 'healthy'
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : row.status === 'low'
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-rose-700 dark:text-rose-400'
                                    }
                                  >
                                    {formatInvNumber(row.available, isBn)}
                                  </span>
                                )}
                              </td>

                              {/* Delivered */}
                              <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {formatInvNumber(row.delivered, isBn)}
                              </td>

                              {/* Days-of-Stock Estimate (N8) */}
                              <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {row.estimatedDaysOfStock !== null
                                  ? isBn
                                    ? `~${formatInvNumber(row.estimatedDaysOfStock, true)} দিন`
                                    : `~${row.estimatedDaysOfStock}d`
                                  : row.isUnverified
                                  ? isBn
                                    ? 'যাচাই বাকি'
                                    : 'Unverified'
                                  : '—'}
                              </td>

                              {/* Cost Value (N12) */}
                              <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                {row.costValue !== null ? formatInvTaka(row.costValue, isBn) : '—'}
                              </td>

                              {/* Status / Verify Action (Fix 6) */}
                              <td className="py-3 px-2.5 text-center whitespace-nowrap">
                                {renderStatusCell(row)}
                              </td>

                              {/* Last Updated from History (N12) */}
                              <td className="py-3 px-2.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {formatInvDateTime(row.lastUpdatedAt, isBn)}
                              </td>

                              {/* Actions */}
                              <td className="py-3 pl-2.5 pr-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleViewProductHistory(p)}
                                    title={isBn ? 'এই পণ্যের স্টক ইতিহাস' : 'Product stock history'}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                                  >
                                    <History className="h-3.5 w-3.5 text-slate-500" />
                                    <span>{isBn ? 'ইতিহাস' : 'History'}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      openAdjustDrawer(
                                        p,
                                        row.isUnverified ? 'verification_correction' : 'stock_in'
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] hover:bg-[#0B5D57] px-2.5 py-1.5 text-xs font-bold text-white cursor-pointer"
                                  >
                                    <SlidersHorizontal className="h-3.5 w-3.5" />
                                    <span>{isBn ? 'অ্যাডজাস্ট' : 'Adjust'}</span>
                                  </button>
                                </div>
                              </td>
                            </tr>

                            {/* Expandable Variant Breakdown Row (N1) */}
                            {hasStoredVariants && isExpanded && (
                              <tr className="bg-[#FAF5E8]/55 dark:bg-slate-800/30">
                                <td colSpan={12} className="px-6 py-2.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mr-1">
                                      {isBn ? 'ভ্যারিয়েন্ট স্টক:' : 'Variant Stock:'}
                                    </span>
                                    {row.variants.map((v) => (
                                      <span
                                        key={v.id}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-[#E5DEC9] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-200"
                                      >
                                        <span>{v.name}</span>
                                        <span className="font-mono text-slate-400">({v.sku})</span>
                                        <span className="font-mono tabular-nums font-bold text-[#0F766E] dark:text-teal-400">
                                          {formatInvNumber(v.stock, isBn)}
                                        </span>
                                      </span>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List (Zero horizontal overflow at 360px) */}
              <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRows.length === 0 ? (
                  <div className="p-8 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'আপনার ফিল্টারের সাথে কোনো পণ্য মেলেনি'
                      : 'No products match your filter criteria'}
                  </div>
                ) : (
                  filteredRows.map((row) => {
                    const p = row.product;
                    const isChecked = selectedVerifyIds.has(p.id);
                    const hasStoredVariants = row.variants.length > 0;
                    const isExpanded = expandedProductIds.has(p.id);

                    return (
                      <div key={p.id} className="p-3.5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            {row.isUnverified && (
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleSelectVerifyId(p.id)}
                                className="mt-1 h-4 w-4 accent-[#F2A007] shrink-0"
                              />
                            )}
                            <img
                              src={getOptimizedImageUrl(p.images?.[0] || '', 80)}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => handleImageError(e, p.images?.[0])}
                              className="h-11 w-11 rounded-lg object-cover bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
                                {p.name}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="font-mono font-semibold">#{p.sku}</span>
                                <span>·</span>
                                <span className="truncate max-w-[140px]">
                                  {p.category || (isBn ? 'অন্যান্য' : 'General')}
                                </span>
                              </div>
                            </div>
                          </div>
                          <div className="shrink-0">{renderStatusCell(row)}</div>
                        </div>

                        {/* Read-only 4-metric bar */}
                        <div className="grid grid-cols-4 gap-1.5 rounded-lg border border-[#E5DEC9] dark:border-slate-800 bg-[#FFF9EC]/60 dark:bg-slate-800/50 p-2 text-center">
                          <div>
                            <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                              {isBn ? 'ফিজিক্যাল' : 'Physical'}
                            </span>
                            <span className="mt-0.5 block font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                              {formatInvNumber(row.physical, isBn)}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                              {isBn ? 'রিজার্ভড' : 'Reserved'}
                            </span>
                            <div className="mt-0.5">{renderReservedBadge(row.reserved)}</div>
                          </div>
                          <div>
                            <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                              {isBn ? 'বিক্রিযোগ্য' : 'Available'}
                            </span>
                            <span
                              className={`mt-0.5 block font-mono text-xs font-bold tabular-nums ${
                                row.isUnverified
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : row.status === 'healthy'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : row.status === 'low'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }`}
                            >
                              {row.isUnverified
                                ? isBn
                                  ? 'যাচাই বাকি'
                                  : 'Verify'
                                : formatInvNumber(row.available, isBn)}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                              {isBn ? 'ডেলিভার্ড' : 'Delivered'}
                            </span>
                            <span className="mt-0.5 block font-mono text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">
                              {formatInvNumber(row.delivered, isBn)}
                            </span>
                          </div>
                        </div>

                        {/* Secondary Metadata Row (Cost Value, Est. Days, Last Supplier, Last Updated) */}
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                          <span className="font-mono tabular-nums">
                            {isBn ? 'ক্রয়মূল্য:' : 'Cost:'}{' '}
                            <strong className="text-slate-900 dark:text-white">
                              {row.costValue !== null ? formatInvTaka(row.costValue, isBn) : '—'}
                            </strong>
                          </span>
                          <span className="font-mono tabular-nums">
                            {isBn ? 'আনুমানিক:' : 'Est:'}{' '}
                            {row.estimatedDaysOfStock !== null
                              ? isBn
                                ? `~${formatInvNumber(row.estimatedDaysOfStock, true)} দিন`
                                : `~${row.estimatedDaysOfStock}d`
                              : row.isUnverified
                              ? isBn
                                ? 'যাচাই বাকি'
                                : 'Unverified'
                              : '—'}
                          </span>
                          <span className="font-mono tabular-nums">
                            {isBn ? 'আপডেট:' : 'Updated:'} {formatInvDateTime(row.lastUpdatedAt, isBn)}
                          </span>
                        </div>

                        {/* Expandable Variant List on Mobile */}
                        {hasStoredVariants && (
                          <div>
                            <button
                              type="button"
                              onClick={() => toggleExpandVariants(p.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E] dark:text-teal-400 cursor-pointer"
                            >
                              <Layers className="h-3.5 w-3.5" />
                              <span>
                                {isBn
                                  ? `${formatInvNumber(row.variants.length, true)}টি ভ্যারিয়েন্ট`
                                  : `${row.variants.length} Variants`}
                              </span>
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                            {isExpanded && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {row.variants.map((v) => (
                                  <span
                                    key={v.id}
                                    className="inline-flex items-center gap-1 rounded border border-[#E5DEC9] dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold"
                                  >
                                    <span>{v.name}:</span>
                                    <span className="font-mono font-bold text-[#0F766E] dark:text-teal-400">
                                      {formatInvNumber(v.stock, isBn)}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Mobile Action Buttons */}
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleViewProductHistory(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            <History className="h-3.5 w-3.5" />
                            <span>{isBn ? 'ইতিহাস' : 'History'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              openAdjustDrawer(
                                p,
                                row.isUnverified ? 'verification_correction' : 'stock_in'
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] hover:bg-[#0B5D57] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            <span>{isBn ? 'অ্যাডজাস্ট' : 'Adjust'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* 7. Below-Table Intelligence: N11 Low-Stock Watchlist + N7 Dead-Stock & Ageing (60+ Days) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* N11: Low-Stock Watchlist */}
              <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {isBn ? 'কম স্টক ওয়াচলিস্ট' : 'Low-Stock Watchlist'}
                    </h3>
                  </div>
                  <span className="font-mono text-xs font-bold tabular-nums text-slate-600 dark:text-slate-300">
                    {formatInvNumber(dataset.watchlistRows.length, isBn)}
                  </span>
                </div>

                {dataset.watchlistRows.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-6 text-center text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {isBn ? 'কোনো পণ্য low stock-এ নেই' : 'No products in low stock'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {dataset.watchlistRows.map((row) => (
                      <div
                        key={row.product.id}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {row.product.name}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <span>#{row.product.sku}</span>
                            <span>·</span>
                            <span
                              className={
                                row.status === 'out'
                                  ? 'font-bold text-rose-700 dark:text-rose-400'
                                  : 'font-bold text-amber-700 dark:text-amber-400'
                              }
                            >
                              {isBn
                                ? `বাকি ${formatInvNumber(row.available, true)} / সীমা ${formatInvNumber(row.threshold, true)}`
                                : `${row.available} left / limit ${row.threshold}`}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openAdjustDrawer(row.product, 'stock_in')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#0F766E]/35 bg-[#0F766E]/8 hover:bg-[#0F766E] px-2.5 py-1.5 text-[11px] font-bold text-[#0F766E] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <PackagePlus className="h-3.5 w-3.5" />
                          <span>{isBn ? 'মাল যোগ' : 'Restock'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* N7: Dead-Stock + Ageing (60+ Days No Movement) */}
              <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 text-[#0F766E] shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {isBn ? 'ডেড-স্টক ও এজিং (৬০+ দিন)' : 'Dead-Stock & Ageing (60+ Days)'}
                    </h3>
                  </div>
                  <span className="font-mono text-xs font-bold tabular-nums text-slate-600 dark:text-slate-300">
                    {formatInvNumber(dataset.deadStockRows.length, isBn)}
                  </span>
                </div>

                {dataset.deadStockRows.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-6 text-center text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {dataset.totalDeliveredOverall === 0
                      ? isBn
                        ? '৬০+ দিন ধরে অবিক্রিত কোনো যাচাইকৃত পণ্য শনাক্ত হয়নি (পর্যাপ্ত ডেলিভারি ইতিহাস জমা হলে স্বয়ংক্রিয়ভাবে দেখাবে)'
                        : 'No verified products aged 60+ days without movement yet (updates automatically as delivery history accumulates)'
                      : isBn
                      ? '৬০+ দিন ধরে মুভমেন্টহীন কোনো পণ্য নেই'
                      : 'No products without movement for 60+ days'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {dataset.deadStockRows.slice(0, 8).map((row) => (
                      <div
                        key={row.product.id}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {row.product.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <span>#{row.product.sku}</span>
                            <span>·</span>
                            <span>
                              {isBn
                                ? `মজুদ ${formatInvNumber(row.available, true)}`
                                : `Avail ${row.available}`}
                            </span>
                            {row.costValue !== null && (
                              <>
                                <span>·</span>
                                <span>{formatInvTaka(row.costValue, isBn)}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <span className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 font-mono text-[11px] font-bold tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0">
                          {isBn
                            ? `${formatInvNumber(row.daysSinceLastMovement || 0, true)} দিন`
                            : `${row.daysSinceLastMovement}d`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          /* 8. Stock Adjustment History Sub-View (Fix 4) */
          <div className="space-y-4">
            <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1 min-w-0">
                <Search className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={logSearchQuery}
                  onChange={(e) => setLogSearchQuery(e.target.value)}
                  placeholder={
                    isBn
                      ? 'SKU, পণ্য, অর্ডার নম্বর, সরবরাহকারী বা স্টাফ খুঁজুন...'
                      : 'Search SKU, product, order ID, supplier, or staff...'
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-10 pr-3 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-hidden"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={logTypeFilter}
                  onChange={(e) => setLogTypeFilter(e.target.value)}
                  aria-label={isBn ? 'ইতিহাস ধরন ফিল্টার' : 'Filter history type'}
                  className="flex-1 sm:flex-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <option value="all">{isBn ? 'সকল ধরন' : 'All Types'}</option>
                  {(Object.keys(MOVEMENT_TYPE_META) as StockMovementType[]).map((key) => (
                    <option key={key} value={key}>
                      {isBn ? MOVEMENT_TYPE_META[key].bn : MOVEMENT_TYPE_META[key].en}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => loadStockLogsPage(1, logPageSize, true)}
                  disabled={isLoadingLogPage}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoadingLogPage ? 'animate-spin' : ''}`} />
                  <span>{isBn ? 'রিফ্রেশ' : 'Refresh'}</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {displayedStockLogs.length === 0 ? (
                <div className="px-4 py-14 text-center space-y-2">
                  <History className="h-7 w-7 text-[#0F766E]/60 mx-auto" />
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {logSearchQuery || logTypeFilter !== 'all'
                      ? isBn
                        ? 'এই ফিল্টারে কোনো স্টক ইতিহাস পাওয়া যায়নি'
                        : 'No stock history entries match this filter'
                      : isBn
                      ? 'এখনো কোনো স্টক পরিবর্তনের ইতিহাস নেই'
                      : 'No stock adjustment history recorded yet'}
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop History Table */}
                  <div className="hidden md:block overflow-x-auto visible-x-scrollbar">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#FAF5E8] dark:bg-slate-800/80 border-b border-[#E5DEC9] dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          <th className="py-3 px-4">{isBn ? 'তারিখ ও সময়' : 'Date & Time'}</th>
                          <th className="py-3 px-3">{isBn ? 'পণ্য ও ভ্যারিয়েন্ট' : 'Product & Variant'}</th>
                          <th className="py-3 px-3">{isBn ? 'ধরন' : 'Type'}</th>
                          <th className="py-3 px-3 text-right">{isBn ? 'পরিবর্তন' : 'Change'}</th>
                          <th className="py-3 px-3">{isBn ? 'কারণ ও রেফারেন্স' : 'Reason & Ref'}</th>
                          <th className="py-3 px-4">{isBn ? 'ব্যবহারকারী' : 'User'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {displayedStockLogs.map((log) => {
                          const inferredType = inferLogMovementType(log);
                          return (
                            <tr
                              key={log.id}
                              className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40"
                            >
                              <td className="py-3 px-4 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                {formatInvDateTime(log.timestamp, isBn)}
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-bold text-slate-900 dark:text-white max-w-[200px] truncate">
                                  {log.productName}
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  <span className="font-mono">#{log.sku}</span>
                                  {log.variantName && (
                                    <span className="font-semibold text-[#0F766E] dark:text-teal-400">
                                      · {log.variantName}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                {renderMovementBadge(inferredType)}
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                <div className="font-bold text-slate-800 dark:text-slate-100">
                                  {formatInvNumber(log.previousStock, isBn)} →{' '}
                                  {formatInvNumber(log.newStock, isBn)}
                                </div>
                                <div
                                  className={`text-[11px] font-bold ${
                                    log.quantityChanged > 0
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : log.quantityChanged < 0
                                      ? 'text-rose-700 dark:text-rose-400'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {log.quantityChanged > 0
                                    ? `+${formatInvNumber(log.quantityChanged, isBn)}`
                                    : formatInvNumber(log.quantityChanged, isBn)}
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <div className="text-xs text-slate-700 dark:text-slate-300 max-w-xs">
                                  {log.reason}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]">
                                  {log.orderId && (() => {
                                    const matchedOrder = resolveOrderByAnyId(orders, log.orderId);
                                    if (matchedOrder) {
                                      return (
                                        <button
                                          type="button"
                                          onClick={() => onNavigateToOrdersWithSearch?.(matchedOrder.id)}
                                          className="inline-flex items-center gap-1 font-mono font-bold text-[#0F766E] hover:underline cursor-pointer"
                                        >
                                          <span>#{matchedOrder.id}</span>
                                          <ExternalLink className="h-3 w-3" />
                                        </button>
                                      );
                                    }
                                    return (
                                      <span
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-300 text-amber-900 text-[10.5px] font-bold"
                                        title={
                                          isBn
                                            ? `অর্ডার #${log.orderId} অর্ডার তালিকায় নেই`
                                            : `Order #${log.orderId} not found in Orders`
                                        }
                                      >
                                        <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
                                        <span className="font-mono">#{log.orderId}</span>
                                        <span>{isBn ? 'পাওয়া যাচ্ছে না' : 'Not found'}</span>
                                      </span>
                                    );
                                  })()}
                                  {log.supplierName && (
                                    <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                                      <Building2 className="h-3 w-3" />
                                      <span>{log.supplierName}</span>
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <div className="font-semibold text-slate-800 dark:text-slate-200">
                                  {log.staffName}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {log.staffRole}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile History Cards */}
                  <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {displayedStockLogs.map((log) => {
                      const inferredType = inferLogMovementType(log);
                      return (
                        <div key={log.id} className="p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            {renderMovementBadge(inferredType)}
                            <span className="font-mono text-[11px] tabular-nums text-slate-500">
                              {formatInvDateTime(log.timestamp, isBn)}
                            </span>
                          </div>
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white">
                              {log.productName}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">
                              #{log.sku}
                              {log.variantName ? ` · ${log.variantName}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center justify-between rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-1.5 font-mono text-xs tabular-nums">
                            <span>
                              {formatInvNumber(log.previousStock, isBn)} →{' '}
                              <strong>{formatInvNumber(log.newStock, isBn)}</strong>
                            </span>
                            <span
                              className={`font-bold ${
                                log.quantityChanged > 0
                                  ? 'text-emerald-700'
                                  : log.quantityChanged < 0
                                  ? 'text-rose-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {log.quantityChanged > 0
                                ? `+${formatInvNumber(log.quantityChanged, isBn)}`
                                : formatInvNumber(log.quantityChanged, isBn)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300">{log.reason}</p>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span>
                              {log.staffName} ({log.staffRole})
                            </span>
                            {log.orderId && (() => {
                              const matchedOrder = resolveOrderByAnyId(orders, log.orderId);
                              if (matchedOrder) {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => onNavigateToOrdersWithSearch?.(matchedOrder.id)}
                                    className="inline-flex items-center gap-1 font-mono font-bold text-[#0F766E] cursor-pointer"
                                  >
                                    #{matchedOrder.id}
                                    <ExternalLink className="h-3 w-3" />
                                  </button>
                                );
                              }
                              return (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-300 text-amber-900 text-[10.5px] font-bold">
                                  <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
                                  <span className="font-mono">#{log.orderId}</span>
                                  <span>{isBn ? 'পাওয়া যাচ্ছে না' : 'Not found'}</span>
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Pagination Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-mono tabular-nums">
                      {isBn
                        ? `পৃষ্ঠা ${formatInvNumber(logPage, true)} / ${formatInvNumber(totalStockLogPages, true)} (মোট ${formatInvNumber(totalKnownStockLogs, true)})`
                        : `Page ${logPage} of ${totalStockLogPages} (${totalKnownStockLogs} total)`}
                    </span>
                    <div className="flex items-center gap-2">
                      <select
                        value={logPageSize}
                        onChange={(e) => setLogPageSize(Number(e.target.value))}
                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
                      >
                        <option value={25}>{formatInvNumber(25, isBn)}</option>
                        <option value={50}>{formatInvNumber(50, isBn)}</option>
                        <option value={100}>{formatInvNumber(100, isBn)}</option>
                      </select>
                      <button
                        type="button"
                        disabled={!canLogPrev}
                        onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={!canLogNext}
                        onClick={() => setLogPage((p) => p + 1)}
                        className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 9. Clean Print-Only Stock Report (N10 — zero admin chrome) */}
      <div className="hidden print:block print-area bg-white text-slate-950 p-2">
        <div className="mb-4 flex items-end justify-between border-b-2 border-slate-900 pb-2">
          <div>
            <h1 className="text-lg font-bold">
              {isBn ? 'KenaX BD — স্টক ইনভেন্টরি রিপোর্ট' : 'KenaX BD — Inventory Stock Report'}
            </h1>
            <p className="text-xs text-slate-600">
              {formatInvDateTime(new Date().toISOString(), isBn)}
            </p>
          </div>
          <div className="text-right text-xs font-mono tabular-nums space-y-0.5">
            <div>
              {isBn ? 'যাচাইকৃত স্টক:' : 'Verified Stock:'}{' '}
              <strong>{formatInvNumber(dataset.verifiedUnitsTotal, isBn)}</strong>
            </div>
            {dataset.unverifiedSkuCount > 0 && (
              <div>
                {isBn ? 'যাচাই হয়নি (৯৯৯):' : 'Unverified (999):'}{' '}
                <strong>{formatInvNumber(dataset.unverifiedUnitsTotal, isBn)}</strong>
              </div>
            )}
            <div>
              {isBn ? 'রিজার্ভড:' : 'Reserved:'}{' '}
              <strong>{formatInvNumber(dataset.totalReservedOverall, isBn)}</strong>
            </div>
            {dataset.costedSkuCount > 0 && (
              <div>
                {isBn ? 'ফিল্টারকৃত ক্রয়মূল্য:' : 'Filtered Cost Value:'}{' '}
                <strong>{formatInvTaka(filteredCostTotal, isBn)}</strong>
              </div>
            )}
          </div>
        </div>

        <table className="w-full text-left text-[11px] border-collapse">
          <thead>
            <tr>
              <th>{isBn ? 'SKU' : 'SKU'}</th>
              <th>{isBn ? 'পণ্য' : 'Product'}</th>
              <th>{isBn ? 'ক্যাটাগরি' : 'Category'}</th>
              <th className="text-right">{isBn ? 'ফিজিক্যাল' : 'Physical'}</th>
              <th className="text-right">{isBn ? 'রিজার্ভড' : 'Reserved'}</th>
              <th className="text-right">{isBn ? 'বিক্রিযোগ্য' : 'Available'}</th>
              <th className="text-right">{isBn ? 'ডেলিভার্ড' : 'Delivered'}</th>
              <th className="text-right">{isBn ? 'ক্রয়মূল্য' : 'Cost Value'}</th>
              <th>{isBn ? 'অবস্থা' : 'Status'}</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row) => (
              <tr key={row.product.id}>
                <td className="font-mono">#{row.product.sku}</td>
                <td>{row.product.name}</td>
                <td>{row.product.category || '—'}</td>
                <td className="text-right font-mono">{formatInvNumber(row.physical, isBn)}</td>
                <td className="text-right font-mono">{formatInvNumber(row.reserved, isBn)}</td>
                <td className="text-right font-mono">
                  {row.isUnverified ? '—' : formatInvNumber(row.available, isBn)}
                </td>
                <td className="text-right font-mono">{formatInvNumber(row.delivered, isBn)}</td>
                <td className="text-right font-mono">
                  {row.costValue !== null ? formatInvTaka(row.costValue, isBn) : '—'}
                </td>
                <td>
                  {row.isUnverified
                    ? isBn
                      ? 'যাচাই বাকি'
                      : 'Verify'
                    : row.status === 'healthy'
                    ? isBn
                      ? 'স্বাভাবিক'
                      : 'Healthy'
                    : row.status === 'low'
                    ? isBn
                      ? 'কম স্টক'
                      : 'Low'
                    : isBn
                    ? 'স্টক শেষ'
                    : 'Out'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 10. Right-Side Adjust / Verify Slide-Over Panel (E) */}
      <AdjustStockDrawer
        open={drawerOpen}
        product={drawerProduct}
        reservedQty={drawerReservedQty}
        initialMode={drawerMode}
        bulkVerifyQueue={bulkVerifyQueue}
        bulkVerifyIndex={bulkVerifyIndex}
        suppliers={unifiedSuppliers}
        returnedOrders={returnedOrders}
        isBn={isBn}
        onClose={handleCloseDrawer}
        onSkipBulkItem={bulkVerifyQueue.length > 0 ? handleSkipBulkItem : undefined}
        onSubmit={handleDrawerSubmit}
      />
    </div>
  );
};
