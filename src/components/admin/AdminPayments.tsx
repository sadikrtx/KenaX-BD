import React, { useMemo, useState, useEffect, useCallback } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  ExternalLink,
  History,
  Layers,
  Loader2,
  Lock,
  MapPin,
  Package,
  Receipt,
  RotateCcw,
  Search,
  TrendingUp,
  Truck,
  X,
} from 'lucide-react';
import type {
  CodCollectionEntry,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  SiteSettings,
  StaffUser,
  UserRole,
} from '../../types';
import type { AdminTab } from './AdminSidebar';
import { hasPermission } from '../../lib/permissions';
import { formatTakaBn, toBanglaDigits as toBanglaNum } from '../../utils/formatters';
import {
  computeCodDashboardMetrics,
  computeCodDistrictBreakdown,
  computeOrderCodLedger,
  formatDateShortBn,
  getTodayDhakaKey,
  isCodOrderForCollection,
  isDateKeyWithinRange,
  resolveCodDateRange,
  validateSingleCodCollect,
  type AgeingBucketRow,
  type CodDateRangePreset,
  type OrderCodLedger,
} from '../../utils/codCollectionEngine';
import {
  executeBulkCodCollect,
  executeCodReversal,
  executeSingleCodCollect,
} from '../../lib/codCollectionService';
import { CodPaymentsSkeleton } from '../PageSkeletons';
import { useLanguage } from '../../context/LanguageContext';
import { printCodCollectionReceipt } from '../../utils/premiumPdfTemplate';

export interface AdminPaymentsProps {
  orders: Order[];
  products?: Product[];
  onVerifyPayment: (orderId: string) => void;
  onUpdateOrderStatus?: (
    orderId: string,
    status: OrderStatus,
    courier?: string,
    tracking?: string,
    staff?: { id?: string; name?: string; role?: string },
    adminNotes?: string,
    trackingUrl?: string,
    options?: any
  ) => void;
  onUpdateOrder?: (orderId: string, updates: Partial<Order>) => void;
  onOpenOrderDetails?: (order: Order) => void;
  currentRole?: UserRole;
  currentStaff?: StaffUser | null;
  effectivePermissions?: string[];
  settings?: SiteSettings;
  onSelectTab?: (tab: AdminTab) => void;
  onOpenCourierKhata?: (courierKey?: 'all' | 'steadfast' | 'pathao' | 'redx' | 'carrybee') => void;
  isLoading?: boolean;
}

type StatusChipFilter =
  | 'all'
  | 'collectable'
  | 'pending'
  | 'partial'
  | 'collected'
  | 'not_delivered'
  | 'returned';

type SortOption = 'date_desc' | 'date_asc' | 'amount_desc' | 'age_desc';

interface CodRowItem {
  order: Order;
  ledger: OrderCodLedger;
}

function formatDateTimeBn(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('bn-BD', {
      timeZone: 'Asia/Dhaka',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

function formatDateOnlyBn(ymd?: string): string {
  if (!ymd) return '—';
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  const [, , d] = parts;
  return `${formatDateShortBn(ymd)} ${toBanglaNum(Number(parts[0]))}`.replace(
    `${toBanglaNum(Number(d))} `,
    `${toBanglaNum(Number(d))} `
  );
}

function getDeliveryPillClasses(tone: OrderCodLedger['delivery']['pillTone']): string {
  if (tone === 'teal') {
    return 'bg-[#0F766E] text-white border border-[#0F766E]';
  }
  if (tone === 'marigold') {
    return 'bg-[#F2A007] text-slate-950 border border-[#F2A007]';
  }
  if (tone === 'danger') {
    return 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 border border-rose-500';
  }
  return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700';
}

function getPaymentPillClasses(ledger: OrderCodLedger): string {
  if (ledger.delivery.stage === 'returned') {
    return 'bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700';
  }
  if (ledger.paymentState === 'collected') {
    return 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800';
  }
  if (ledger.paymentState === 'partial') {
    return 'bg-[#FFF9EC] dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border border-[#F2A007]';
  }
  return 'bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800';
}

interface ResolvedOrderProductItem {
  name: string;
  image: string;
  variantLabel: string;
  quantity: number;
  price: number;
}

function extractItemVariantLabel(item: OrderItem): string {
  const parts: string[] = [];
  const pushUnique = (val?: string | null) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    if (!parts.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      parts.push(clean);
    }
  };

  if (item.variantAttributes && typeof item.variantAttributes === 'object') {
    for (const val of Object.values(item.variantAttributes)) {
      pushUnique(val);
    }
  }
  pushUnique(item.selectedColor);
  pushUnique(item.selectedSize);
  pushUnique(item.selectedVariation);
  pushUnique(item.variant);

  return parts.join(' · ');
}

function resolveOrderProductItems(
  order: Order,
  productMap: Map<string, Product>
): ResolvedOrderProductItem[] {
  const rawItems = Array.isArray(order.items) ? order.items : [];
  return rawItems.map((item) => {
    const catalog =
      productMap.get(String(item.productId || '').trim()) ||
      productMap.get(String(item.id || '').trim());
    const name =
      String(item.productName || item.name || catalog?.name || 'পণ্য').trim() || 'পণ্য';
    const image = String(
      item.selectedColorImage ||
        item.productImage ||
        item.image ||
        catalog?.image ||
        (Array.isArray(catalog?.images) ? catalog?.images[0] : '') ||
        ''
    ).trim();
    const variantLabel = extractItemVariantLabel(item);
    const quantity = Math.max(1, Math.round(Number(item.quantity) || 1));
    const price = Math.max(0, Math.round(Number(item.price) || 0));
    return { name, image, variantLabel, quantity, price };
  });
}

export const AdminPayments: React.FC<AdminPaymentsProps> = ({
  orders,
  products = [],
  onUpdateOrder,
  onOpenOrderDetails,
  currentRole = 'moderator',
  currentStaff = null,
  effectivePermissions,
  settings,
  onSelectTab,
  onOpenCourierKhata,
  isLoading = false,
}) => {
  const { language } = useLanguage();
  const pdfLang = language === 'en' ? 'en' : 'bn';
  const todayYmd = useMemo(() => getTodayDhakaKey(), []);

  const handleDownloadCodReceipt = useCallback(
    (order: Order, ledger: OrderCodLedger, entry?: CodCollectionEntry | null) => {
      printCodCollectionReceipt({
        order,
        ledger,
        entry,
        settings,
        products,
        language: pdfLang,
      });
    },
    [settings, products, pdfLang]
  );

  const handleOpenCourierKhata = useCallback(
    (courierKey?: string) => {
      const normalized =
        courierKey === 'steadfast' ||
        courierKey === 'pathao' ||
        courierKey === 'redx' ||
        courierKey === 'carrybee'
          ? courierKey
          : 'all';
      if (onOpenCourierKhata) {
        onOpenCourierKhata(normalized);
      } else if (onSelectTab) {
        onSelectTab('courier-khata');
      }
    },
    [onOpenCourierKhata, onSelectTab]
  );

  const productLookupMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products || []) {
      if (p && p.id) map.set(String(p.id).trim(), p);
    }
    return map;
  }, [products]);

  // Strict permission gate (`payments.collect`, super_admin always allowed)
  const canCollectCod = useMemo(
    () =>
      hasPermission(
        currentRole,
        effectivePermissions ?? currentStaff?.permissions,
        'payments.collect'
      ),
    [currentRole, effectivePermissions, currentStaff?.permissions]
  );

  // Optimistic local patches so UI updates instantaneously alongside Firestore listener
  const [localPatches, setLocalPatches] = useState<Record<string, Partial<Order>>>({});

  // Clear local patch once upstream `orders` reflects the new `codLastCollectedAt`
  useEffect(() => {
    setLocalPatches((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      for (const id of keys) {
        const upstream = (orders || []).find((o) => o.id === id);
        if (
          upstream &&
          prev[id]?.codLastCollectedAt &&
          upstream.codLastCollectedAt === prev[id].codLastCollectedAt
        ) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [orders]);

  const applyOptimisticPatch = useCallback(
    (orderId: string, patch: Partial<Order>) => {
      setLocalPatches((prev) => ({ ...prev, [orderId]: { ...(prev[orderId] || {}), ...patch } }));
      onUpdateOrder?.(orderId, patch);
    },
    [onUpdateOrder]
  );

  // Filters & Controls
  const [datePreset, setDatePreset] = useState<CodDateRangePreset>('all');
  const [customFrom, setCustomFrom] = useState<string>(todayYmd);
  const [customTo, setCustomTo] = useState<string>(todayYmd);
  const [courierFilter, setCourierFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusChipFilter>('all');
  const [ageingFilter, setAgeingFilter] = useState<AgeingBucketRow['id'] | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');

  // Bulk selection state (order IDs)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Dialog states
  const [collectTarget, setCollectTarget] = useState<CodRowItem | null>(null);
  const [collectAmountInput, setCollectAmountInput] = useState<string>('');
  const [collectReasonInput, setCollectReasonInput] = useState<string>('');
  const [collectSubmitting, setCollectSubmitting] = useState<boolean>(false);
  const [collectError, setCollectError] = useState<string | null>(null);

  const [bulkModalOpen, setBulkModalOpen] = useState<boolean>(false);
  const [bulkNoteInput, setBulkNoteInput] = useState<string>('');
  const [bulkSubmitting, setBulkSubmitting] = useState<boolean>(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const [reverseTarget, setReverseTarget] = useState<{
    row: CodRowItem;
    entry?: CodCollectionEntry;
  } | null>(null);
  const [reverseReasonInput, setReverseReasonInput] = useState<string>('');
  const [reverseSubmitting, setReverseSubmitting] = useState<boolean>(false);
  const [reverseError, setReverseError] = useState<string | null>(null);

  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // 1. Deduplicate live orders, merge optimistic patches & exclude test/prepaid orders
  const allCodRows = useMemo<CodRowItem[]>(() => {
    const safe = Array.isArray(orders) ? orders : [];
    const dedupMap = new Map<string, Order>();
    for (const raw of safe) {
      if (!raw || !raw.id) continue;
      dedupMap.set(raw.id, raw);
    }
    const out: CodRowItem[] = [];
    for (const raw of dedupMap.values()) {
      const merged = localPatches[raw.id] ? ({ ...raw, ...localPatches[raw.id] } as Order) : raw;
      if (!isCodOrderForCollection(merged)) continue;
      const ledger = computeOrderCodLedger(merged, todayYmd);
      if (ledger.isTestOrder || !ledger.isCodOrder) continue;
      out.push({ order: merged, ledger });
    }
    return out;
  }, [orders, localPatches, todayYmd]);

  const dateRange = useMemo(
    () => resolveCodDateRange(datePreset, customFrom, customTo, todayYmd),
    [datePreset, customFrom, customTo, todayYmd]
  );

  // 2. Date-filtered COD rows (drives Courier Card tiles & courier dropdown options)
  const dateFilteredRows = useMemo<CodRowItem[]>(() => {
    if (dateRange.preset === 'all') return allCodRows;
    return allCodRows.filter(({ ledger }) => {
      if (isDateKeyWithinRange(ledger.orderDateYmd, dateRange)) return true;
      if (ledger.lastCollectedDateYmd && isDateKeyWithinRange(ledger.lastCollectedDateYmd, dateRange)) {
        return true;
      }
      return ledger.entries.some((e) =>
        isDateKeyWithinRange(e.collectedDateYmd || '', dateRange)
      );
    });
  }, [allCodRows, dateRange]);

  // 2b. Unified scoped order set (Date + Courier filter + Search)
  // Drives Summary Cards, Totals Card, Ageing Buckets, Filter Chips, and Table consistently
  const scopedRows = useMemo<CodRowItem[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateFilteredRows.filter(({ order, ledger }) => {
      if (courierFilter === '__not_delivered__') {
        if (ledger.delivery.stage === 'delivered' || ledger.delivery.stage === 'returned') {
          return false;
        }
        if (ledger.remainingAmount <= 0) return false;
      } else if (courierFilter !== 'all') {
        if (ledger.courier.courierKey !== courierFilter) return false;
      }

      if (q) {
        const productNames = Array.isArray(order.items)
          ? order.items.map((it) => it?.productName || it?.name || '').filter(Boolean).join(' ')
          : '';
        const hay = [
          order.id,
          order.customerName,
          order.deliveryName,
          order.customerPhone,
          order.deliveryPhone,
          ledger.district,
          ledger.courier.courierDisplayBn,
          ledger.courier.trackingNumber,
          productNames,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [dateFilteredRows, courierFilter, searchQuery]);

  // 3. Dashboard metrics computed from the EXACT SAME scopedRows order set as the list
  const metrics = useMemo(
    () =>
      computeCodDashboardMetrics({
        allCodLedgers: allCodRows.map((r) => r.ledger),
        dateFilteredLedgers: scopedRows.map((r) => r.ledger),
        range: dateRange,
        todayYmd,
      }),
    [allCodRows, scopedRows, dateRange, todayYmd]
  );

  // Courier Card summary kept on full date range so all 4 courier tiles stay visible
  const courierCardMetrics = useMemo(
    () =>
      computeCodDashboardMetrics({
        allCodLedgers: allCodRows.map((r) => r.ledger),
        dateFilteredLedgers: dateFilteredRows.map((r) => r.ledger),
        range: dateRange,
        todayYmd,
      }),
    [allCodRows, dateFilteredRows, dateRange, todayYmd]
  );

  // Available courier options for dropdown filter
  const courierFilterOptions = useMemo(() => {
    const map = new Map<string, string>([
      ['steadfast', 'SteadFast'],
      ['pathao', 'Pathao'],
      ['redx', 'RedX'],
      ['carrybee', 'Carrybee'],
    ]);
    for (const { ledger } of dateFilteredRows) {
      if (!map.has(ledger.courier.courierKey)) {
        map.set(ledger.courier.courierKey, ledger.courier.courierDisplayBn);
      }
    }
    const items = Array.from(map.entries()).map(([key, label]) => ({ key, label }));
    items.sort((a, b) => {
      if (a.key === 'unassigned') return 1;
      if (b.key === 'unassigned') return -1;
      return 0;
    });
    return items;
  }, [dateFilteredRows]);

  // Status filter counts (from the SAME scopedRows set)
  const filterCounts = useMemo(() => {
    let collectable = 0;
    let pending = 0;
    let partial = 0;
    let collected = 0;
    let notDelivered = 0;
    let returned = 0;

    for (const { ledger } of scopedRows) {
      if (ledger.delivery.stage === 'returned') {
        returned += 1;
        continue;
      }
      if (ledger.isCollectable) collectable += 1;
      if (ledger.remainingAmount > 0) pending += 1;
      if (ledger.paymentState === 'partial') partial += 1;
      if (ledger.paymentState === 'collected') collected += 1;
      if (ledger.delivery.stage !== 'delivered') notDelivered += 1;
    }

    return {
      all: scopedRows.length,
      collectable,
      pending,
      partial,
      collected,
      notDelivered,
      returned,
    };
  }, [scopedRows]);

  // 4. Table filtered & sorted rows (derived from the SAME scopedRows set)
  const filteredRows = useMemo<CodRowItem[]>(() => {
    const matched = scopedRows.filter(({ ledger }) => {
      // Status chip filter
      if (statusFilter === 'collectable' && !ledger.isCollectable) return false;
      if (
        statusFilter === 'pending' &&
        (ledger.delivery.stage === 'returned' || ledger.remainingAmount <= 0)
      ) {
        return false;
      }
      if (statusFilter === 'partial' && ledger.paymentState !== 'partial') return false;
      if (
        statusFilter === 'collected' &&
        (ledger.delivery.stage === 'returned' || ledger.paymentState !== 'collected')
      ) {
        return false;
      }
      if (
        statusFilter === 'not_delivered' &&
        (ledger.delivery.stage === 'delivered' || ledger.delivery.stage === 'returned')
      ) {
        return false;
      }
      if (statusFilter === 'returned' && ledger.delivery.stage !== 'returned') return false;

      // Ageing bucket filter
      if (ageingFilter !== 'all') {
        if (ledger.delivery.stage === 'returned' || ledger.remainingAmount <= 0) return false;
        if (ageingFilter === 'today' && ledger.ageDays !== 0) return false;
        if (ageingFilter === '1_3' && (ledger.ageDays < 1 || ledger.ageDays > 3)) return false;
        if (ageingFilter === '4_7' && (ledger.ageDays < 4 || ledger.ageDays > 7)) return false;
        if (ageingFilter === '7_plus' && ledger.ageDays <= 7) return false;
      }

      return true;
    });

    matched.sort((a, b) => {
      if (sortBy === 'date_asc') {
        return String(a.order.createdAt || '').localeCompare(String(b.order.createdAt || ''));
      }
      if (sortBy === 'amount_desc') {
        return b.ledger.remainingAmount - a.ledger.remainingAmount || b.ledger.collectableTotal - a.ledger.collectableTotal;
      }
      if (sortBy === 'age_desc') {
        return b.ledger.ageDays - a.ledger.ageDays;
      }
      return String(b.order.createdAt || '').localeCompare(String(a.order.createdAt || ''));
    });

    return matched;
  }, [scopedRows, statusFilter, ageingFilter, sortBy]);

  // 5. District breakdown computed directly from the EXACT filtered table dataset
  const districtStats = useMemo(
    () => computeCodDistrictBreakdown(filteredRows.map((r) => r.ledger)),
    [filteredRows]
  );

  // Collectable rows in current filtered view
  const collectableFilteredRows = useMemo(
    () => filteredRows.filter((r) => r.ledger.isCollectable),
    [filteredRows]
  );

  // Prune selection so only currently collectable orders remain selected
  const validSelectedRows = useMemo(() => {
    if (!canCollectCod || selectedIds.size === 0) return [];
    return allCodRows.filter(
      (r) => selectedIds.has(r.order.id) && r.ledger.isCollectable
    );
  }, [allCodRows, selectedIds, canCollectCod]);

  const validSelectedIdSet = useMemo(
    () => new Set(validSelectedRows.map((r) => r.order.id)),
    [validSelectedRows]
  );

  const selectedGrandTotal = useMemo(
    () => validSelectedRows.reduce((s, r) => s + r.ledger.remainingAmount, 0),
    [validSelectedRows]
  );

  const allVisibleCollectableSelected =
    collectableFilteredRows.length > 0 &&
    collectableFilteredRows.every((r) => validSelectedIdSet.has(r.order.id));

  const someVisibleCollectableSelected =
    collectableFilteredRows.some((r) => validSelectedIdSet.has(r.order.id)) &&
    !allVisibleCollectableSelected;

  const toggleRowSelection = (orderId: string) => {
    if (!canCollectCod) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    if (!canCollectCod || collectableFilteredRows.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleCollectableSelected) {
        for (const r of collectableFilteredRows) next.delete(r.order.id);
      } else {
        for (const r of collectableFilteredRows) next.add(r.order.id);
      }
      return next;
    });
  };

  const selectAllInCurrentFilter = () => {
    if (!canCollectCod || collectableFilteredRows.length === 0) return;
    setSelectedIds(new Set(collectableFilteredRows.map((r) => r.order.id)));
  };

  // Open Single Collect Dialog
  const openCollectDialog = (row: CodRowItem) => {
    if (!canCollectCod || !row.ledger.isCollectable) return;
    setCollectTarget(row);
    setCollectAmountInput(String(row.ledger.remainingAmount));
    setCollectReasonInput('');
    setCollectError(null);
  };

  // Live single-collect validation state
  const singleCollectCheck = useMemo(() => {
    if (!collectTarget) return null;
    const numeric = Number(collectAmountInput);
    return validateSingleCodCollect({
      order: collectTarget.order,
      amount: numeric,
      reason: collectReasonInput,
      canCollect: canCollectCod,
    });
  }, [collectTarget, collectAmountInput, collectReasonInput, canCollectCod]);

  const enteredCollectAmount = Math.round(Number(collectAmountInput) || 0);
  const isCollectPartial =
    Boolean(collectTarget) &&
    enteredCollectAmount > 0 &&
    enteredCollectAmount < (collectTarget?.ledger.remainingAmount || 0);
  const isCollectOverLimit =
    Boolean(collectTarget) &&
    enteredCollectAmount > (collectTarget?.ledger.remainingAmount || 0);

  const handleConfirmSingleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget || collectSubmitting) return;
    const check = validateSingleCodCollect({
      order: collectTarget.order,
      amount: Number(collectAmountInput),
      reason: collectReasonInput,
      canCollect: canCollectCod,
    });
    if (!check.ok) {
      setCollectError(check.errorBn || 'সঠিক তথ্য দিন।');
      return;
    }

    setCollectSubmitting(true);
    setCollectError(null);
    try {
      const result = await executeSingleCodCollect({
        order: collectTarget.order,
        amount: check.normalizedAmount!,
        reason: collectReasonInput.trim() || undefined,
        ctx: {
          role: currentRole,
          staff: currentStaff,
          effectivePermissions,
        },
        onOptimisticOrderUpdate: applyOptimisticPatch,
      });

      setSelectedIds((prev) => {
        if (!prev.has(collectTarget.order.id)) return prev;
        const next = new Set(prev);
        next.delete(collectTarget.order.id);
        return next;
      });
      setCollectTarget(null);
      showToast(
        'success',
        result.isPartial
          ? `অর্ডার #${result.orderId} — ${formatTakaBn(result.entry.amount)} আংশিক আদায় সম্পন্ন`
          : `অর্ডার #${result.orderId} — ${formatTakaBn(result.entry.amount)} আদায় সম্পন্ন`
      );
    } catch (err: any) {
      setCollectError(err?.message || 'COD আদায় সম্পন্ন করা যায়নি।');
    } finally {
      setCollectSubmitting(false);
    }
  };

  const handleConfirmBulkCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkSubmitting || validSelectedRows.length === 0) return;

    setBulkSubmitting(true);
    setBulkError(null);
    try {
      const res = await executeBulkCodCollect({
        orders: validSelectedRows.map((r) => r.order),
        note: bulkNoteInput.trim() || undefined,
        ctx: {
          role: currentRole,
          staff: currentStaff,
          effectivePermissions,
        },
        onOptimisticOrderUpdate: applyOptimisticPatch,
      });
      setSelectedIds(new Set());
      setBulkModalOpen(false);
      setBulkNoteInput('');
      showToast(
        'success',
        `${toBanglaNum(res.count)}টি অর্ডার (${formatTakaBn(res.grandTotal)}) একসাথে আদায় সম্পন্ন · ব্যাচ ${res.batchId}`
      );
    } catch (err: any) {
      setBulkError(err?.message || 'একসাথে আদায় সম্পন্ন করা যায়নি।');
    } finally {
      setBulkSubmitting(false);
    }
  };

  const openReversalDialog = (row: CodRowItem, entry?: CodCollectionEntry) => {
    if (!canCollectCod || !row.ledger.canReverse) return;
    const targetEntry = entry || row.ledger.activeCollectEntries[0];
    setReverseTarget({ row, entry: targetEntry });
    setReverseReasonInput('');
    setReverseError(null);
  };

  const handleConfirmReversal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget || reverseSubmitting) return;
    const reason = reverseReasonInput.trim();
    if (reason.length < 3) {
      setReverseError('আদায় বাতিল করতে কমপক্ষে ৩ অক্ষরের কারণ লিখুন।');
      return;
    }

    setReverseSubmitting(true);
    setReverseError(null);
    try {
      const res = await executeCodReversal({
        order: reverseTarget.row.order,
        entryId: reverseTarget.entry?.id,
        reason,
        ctx: {
          role: currentRole,
          staff: currentStaff,
          effectivePermissions,
        },
        onOptimisticOrderUpdate: applyOptimisticPatch,
      });
      setReverseTarget(null);
      setReverseReasonInput('');
      showToast(
        'success',
        `অর্ডার #${res.orderId} — ${formatTakaBn(res.entry.amount)} আদায় বাতিল সম্পন্ন`
      );
    } catch (err: any) {
      setReverseError(err?.message || 'আদায় বাতিল সম্পন্ন করা যায়নি।');
    } finally {
      setReverseSubmitting(false);
    }
  };

  // CSV Export of current filtered rows
  const handleExportCsv = () => {
    const headers = [
      'Order ID',
      'Date',
      'Customer',
      'Phone',
      'District',
      'Courier',
      'Tracking',
      'Delivery Status',
      'Payment Status',
      'Collectable',
      'Collected',
      'Remaining',
      'Age',
    ];
    const escapeCell = (val: string | number) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [
      headers.map(escapeCell).join(','),
      ...filteredRows.map(({ order, ledger }) =>
        [
          order.id,
          ledger.orderDateYmd,
          order.deliveryName || order.customerName || '',
          order.deliveryPhone || order.customerPhone || '',
          ledger.district,
          ledger.courier.courierDisplayBn,
          ledger.courier.trackingNumber,
          ledger.delivery.pillLabelBn,
          ledger.paymentPillLabelBn,
          ledger.collectableTotal,
          ledger.collectedAmount,
          ledger.remainingAmount,
          ledger.ageLabelBn,
        ]
          .map(escapeCell)
          .join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kenax-cod-${todayYmd}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const detailRow = useMemo(
    () => (detailOrderId ? allCodRows.find((r) => r.order.id === detailOrderId) || null : null),
    [detailOrderId, allCodRows]
  );

  // Trend chart max value
  const trendMaxValue = useMemo(() => {
    let max = 0;
    for (const pt of metrics.trendSeries) {
      if (pt.collectedAmount > max) max = pt.collectedAmount;
      if (pt.pendingAmount > max) max = pt.pendingAmount;
    }
    return Math.max(max, 1);
  }, [metrics.trendSeries]);

  const hasActiveSubFilters =
    courierFilter !== 'all' ||
    statusFilter !== 'all' ||
    ageingFilter !== 'all' ||
    searchQuery.trim().length > 0;

  if (isLoading && orders.length === 0) {
    return <CodPaymentsSkeleton />;
  }

  return (
    <div
      data-testid="admin-payments-cod-tab"
      className={`space-y-4 ${validSelectedRows.length > 0 ? 'pb-20 sm:pb-6' : ''}`}
    >
      {/* Feedback Toast */}
      {toast && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-bold shadow-xs ${
            toast.type === 'success'
              ? 'bg-[#0F766E] text-[#FFF9EC] border-[#0F766E]'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded-lg hover:bg-black/10 cursor-pointer shrink-0"
            aria-label="বন্ধ করুন"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* 1. SUMMARY CARDS                                                    */}
      {/* =================================================================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Card 1: মোট আদায় সম্পন্ন */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
              আদায় সম্পন্ন
            </span>
            <span className="w-8 h-8 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 text-lg sm:text-xl font-black text-[#0F766E] dark:text-teal-300 tabular-nums">
            {formatTakaBn(metrics.collectedTotal)}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span>{toBanglaNum(metrics.collectedCount)}টি পূর্ণ</span>
            {metrics.partialCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#FFF9EC] text-amber-800 border border-[#F2A007]/60">
                {toBanglaNum(metrics.partialCount)}টি আংশিক
              </span>
            )}
          </div>
        </div>

        {/* Card 2: আদায় বাকি */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
              আদায় বাকি
            </span>
            <span className="w-8 h-8 rounded-xl bg-[#F2A007]/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 text-lg sm:text-xl font-black text-amber-700 dark:text-amber-300 tabular-nums">
            {formatTakaBn(metrics.pendingTotal)}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span>{toBanglaNum(metrics.deliveredPendingCount)}টি ডেলিভার্ড</span>
            <span>·</span>
            <span>{toBanglaNum(metrics.notYetDeliveredPendingCount)}টি চলমান</span>
          </div>
        </div>

        {/* Card 3: আজকের আদায় */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
              আজকের আদায়
            </span>
            <span className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Banknote className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 text-lg sm:text-xl font-black text-slate-900 dark:text-white tabular-nums">
            {formatTakaBn(metrics.todayCollectedTotal)}
          </div>
          <div className="mt-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {toBanglaNum(metrics.todayCollectedCount)}টি অর্ডার
          </div>
        </div>

        {/* Card 4: আদায়ের হার */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
              আদায়ের হার
            </span>
            <span className="w-8 h-8 rounded-xl bg-[#FFF9EC] dark:bg-slate-900 text-[#0F766E] flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 text-lg sm:text-xl font-black text-slate-900 dark:text-white tabular-nums">
            {toBanglaNum(metrics.collectionRate)}%
          </div>
          <div className="mt-2 w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#0F766E] transition-all"
              style={{ width: `${Math.min(100, Math.max(0, metrics.collectionRate))}%` }}
            />
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 2. ক্যাশ অন ডেলিভারি BANNER + DATE RANGE + COURIER FILTER + CSV       */}
      {/* =================================================================== */}
      <div className="bg-[#FFF9EC] dark:bg-slate-800 rounded-2xl border border-[#0F766E]/20 dark:border-slate-700 p-4 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
              ক্যাশ অন ডেলিভারি
            </h2>
            {!canCollectCod && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                <Lock className="w-3 h-3" />
                শুধু দেখার অনুমতি
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] transition-colors cursor-pointer self-start sm:self-auto"
          >
            <Download className="w-3.5 h-3.5" />
            CSV এক্সপোর্ট
          </button>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-2 border-t border-[#0F766E]/10 dark:border-slate-700">
          {/* Date Range Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'সব সময়' },
                { id: 'today', label: 'আজ' },
                { id: '7d', label: '৭ দিন' },
                { id: '30d', label: '৩০ দিন' },
                { id: 'custom', label: 'কাস্টম' },
              ] as Array<{ id: CodDateRangePreset; label: string }>
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setDatePreset(btn.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  datePreset === btn.id
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E]/50'
                }`}
              >
                {btn.label}
              </button>
            ))}

            {datePreset === 'custom' && (
              <div className="flex flex-wrap items-center gap-1.5 ml-0 sm:ml-1">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  aria-label="শুরুর তারিখ"
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                />
                <span className="text-xs font-bold text-slate-500">–</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  aria-label="শেষের তারিখ"
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                />
              </div>
            )}
          </div>

          {/* Courier Filter Dropdown */}
          <div className="flex items-center gap-2">
            <label
              htmlFor="cod-courier-filter"
              className="text-xs font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap"
            >
              কুরিয়ার:
            </label>
            <select
              id="cod-courier-filter"
              value={courierFilter}
              onChange={(e) => setCourierFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
            >
              <option value="all">সব কুরিয়ার</option>
              {courierFilterOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
              <option value="__not_delivered__">এখনো কুরিয়ারে যায়নি</option>
            </select>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 3. COURIER CARD + RECONCILED TOTALS CARD                            */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Courier Card: Tappable Courier Tiles (open কুরিয়ার খাতা filtered to courier) + Full-Width Opener */}
        <div
          data-testid="cod-courier-card"
          className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 sm:p-5 shadow-2xs flex flex-col justify-between gap-3.5"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  কুরিয়ারদের কাছে পাওনা
                </h3>
              </div>
              <span className="text-sm font-black text-[#0F766E] dark:text-teal-300 tabular-nums">
                {formatTakaBn(courierCardMetrics.totalCourierDeliveredDue)}
              </span>
            </div>

            {/* Tappable Courier Tiles — tap any tile to open কুরিয়ার খাতা filtered to that courier */}
            <div className="grid grid-cols-2 gap-2.5">
              {courierCardMetrics.courierDeliveredDueRows.map((c) => {
                const isPrimaryKhataCourier =
                  c.courierKey === 'steadfast' ||
                  c.courierKey === 'pathao' ||
                  c.courierKey === 'redx' ||
                  c.courierKey === 'carrybee';
                return (
                  <button
                    key={c.courierKey}
                    type="button"
                    data-testid={`cod-courier-tile-${c.courierKey}`}
                    onClick={() => {
                      if (onOpenCourierKhata || onSelectTab) {
                        handleOpenCourierKhata(isPrimaryKhataCourier ? c.courierKey : 'all');
                      } else {
                        setCourierFilter((prev) =>
                          prev === c.courierKey ? 'all' : c.courierKey
                        );
                      }
                    }}
                    className="group flex flex-col justify-between gap-2 p-3 rounded-xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/90 dark:border-slate-700 hover:border-[#0F766E] hover:bg-[#FFF9EC]/80 dark:hover:bg-teal-950/30 text-left transition-all cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        {c.courierLabel}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#0F766E] group-hover:translate-x-0.5 transition-all shrink-0" />
                    </div>
                    <div className="flex items-baseline justify-between gap-1.5">
                      <span className="text-sm font-black text-[#0F766E] dark:text-teal-300 tabular-nums">
                        {formatTakaBn(c.dueAmount)}
                      </span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 shrink-0">
                        {toBanglaNum(c.parcelCount)}টি
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Separate line for uncollected non-delivered orders + Full-Width কুরিয়ার খাতা Opener */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() =>
                setCourierFilter((prev) =>
                  prev === '__not_delivered__' ? 'all' : '__not_delivered__'
                )
              }
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                courierFilter === '__not_delivered__'
                  ? 'bg-[#FFF9EC] border-[#F2A007] text-amber-950'
                  : 'bg-[#FFF9EC]/70 dark:bg-slate-900/70 border-amber-200/80 dark:border-slate-700 hover:border-[#F2A007]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                  এখনো কুরিয়ারে যায়নি
                </span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  {toBanglaNum(courierCardMetrics.notYetDeliveredDue.count)}টি
                </span>
              </div>
              <span className="text-xs font-black text-amber-800 dark:text-amber-300 tabular-nums shrink-0">
                {formatTakaBn(courierCardMetrics.notYetDeliveredDue.amount)}
              </span>
            </button>

            {(onOpenCourierKhata || onSelectTab) && (
              <button
                type="button"
                data-testid="cod-open-courier-khata-btn"
                onClick={() => handleOpenCourierKhata('all')}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-extrabold bg-[#0F766E] text-white hover:bg-[#0c615a] shadow-2xs transition-colors cursor-pointer"
              >
                <span>কুরিয়ার খাতা খুলুন</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Reconciled Totals Card */}
        <div
          data-testid="cod-totals-card"
          className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 sm:p-5 shadow-2xs space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              আদায়ের হিসাব
            </h3>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
              {toBanglaNum(metrics.totalOrdersCount)}টি অর্ডার
            </span>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-700/70">
              <span className="font-bold text-slate-600 dark:text-slate-400">
                সর্বমোট বিল
              </span>
              <span className="font-black text-slate-900 dark:text-white tabular-nums">
                {formatTakaBn(metrics.grossBill)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-700/70">
              <span className="font-bold text-rose-700 dark:text-rose-400">
                − ফেরত/বাতিল বিল ({toBanglaNum(metrics.returnedCancelledCount)}টি)
              </span>
              <span className="font-black text-rose-700 dark:text-rose-400 tabular-nums">
                −{formatTakaBn(metrics.returnedCancelledBill)}
              </span>
            </div>

            <div className="flex items-center justify-between py-2 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700">
              <span className="font-extrabold text-slate-800 dark:text-slate-200">
                = আদায়যোগ্য বিল
              </span>
              <span className="font-black text-slate-900 dark:text-white tabular-nums">
                {formatTakaBn(metrics.collectableBill)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-700/70">
              <span className="font-bold text-[#0F766E] dark:text-teal-300">
                − আদায় সম্পন্ন
              </span>
              <span className="font-black text-[#0F766E] dark:text-teal-300 tabular-nums">
                −{formatTakaBn(metrics.collectedTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between py-2 px-2.5 rounded-xl bg-[#FFF9EC] dark:bg-amber-950/30 border border-[#F2A007]/60">
              <span className="font-extrabold text-amber-950 dark:text-amber-200">
                = আদায় বাকি
              </span>
              <span className="text-sm font-black text-amber-900 dark:text-amber-300 tabular-nums">
                {formatTakaBn(metrics.pendingTotal)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 4. AGEING BUCKETS + DAILY TREND CHART (ALWAYS INCLUDES TODAY)       */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Ageing Card */}
        <div
          data-testid="cod-ageing-card"
          className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 sm:p-5 shadow-2xs space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#0F766E]" />
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                বকেয়ার বয়স
              </h3>
            </div>
            {ageingFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setAgeingFilter('all')}
                className="text-[11px] font-bold text-[#0F766E] hover:underline cursor-pointer"
              >
                সব দেখুন
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {metrics.ageingBuckets.map((b) => {
              const active = ageingFilter === b.id;
              const ringClass =
                b.tone === 'teal'
                  ? 'border-[#0F766E]/30 bg-teal-50/50 dark:bg-teal-950/20'
                  : b.tone === 'marigold'
                  ? 'border-[#F2A007]/40 bg-[#FFF9EC] dark:bg-amber-950/20'
                  : b.tone === 'amber'
                  ? 'border-amber-300 bg-amber-50/70 dark:bg-amber-950/30'
                  : 'border-rose-300 bg-rose-50/70 dark:bg-rose-950/30';

              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setAgeingFilter((prev) => (prev === b.id ? 'all' : b.id))}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${ringClass} ${
                    active ? 'ring-2 ring-[#0F766E]' : ''
                  }`}
                >
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    {b.labelBn}
                  </div>
                  <div className="mt-1 text-sm font-black text-slate-900 dark:text-white tabular-nums">
                    {formatTakaBn(b.amount)}
                  </div>
                  <div className="mt-0.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {toBanglaNum(b.count)}টি
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Daily Trend Chart */}
        <div
          data-testid="cod-trend-chart"
          className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 sm:p-5 shadow-2xs space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#0F766E]" />
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                দৈনিক COD ট্রেন্ড
              </h3>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-bold text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E]" />
                আদায়
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#F2A007]" />
                বাকি
              </span>
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div
              className="flex items-end gap-1.5 h-36 pt-4 px-1"
              style={{
                minWidth: `${Math.max(metrics.trendSeries.length * 34, 260)}px`,
              }}
            >
              {metrics.trendSeries.map((pt) => {
                const colH =
                  pt.collectedAmount > 0
                    ? Math.max(8, Math.round((pt.collectedAmount / trendMaxValue) * 96))
                    : 2;
                const penH =
                  pt.pendingAmount > 0
                    ? Math.max(8, Math.round((pt.pendingAmount / trendMaxValue) * 96))
                    : 2;

                return (
                  <div
                    key={pt.dateYmd}
                    title={`${pt.labelShort}${pt.isToday ? ' (আজ)' : ''} · আদায়: ${formatTakaBn(
                      pt.collectedAmount
                    )} · বাকি: ${formatTakaBn(pt.pendingAmount)}`}
                    className="flex-1 flex flex-col items-center justify-end gap-1 min-w-[28px]"
                  >
                    <div className="w-full flex items-end justify-center gap-0.5 h-24">
                      <div
                        className="w-2.5 sm:w-3 rounded-t-sm bg-[#0F766E] transition-all"
                        style={{ height: `${colH}%` }}
                      />
                      <div
                        className="w-2.5 sm:w-3 rounded-t-sm bg-[#F2A007] transition-all"
                        style={{ height: `${penH}%` }}
                      />
                    </div>
                    <span
                      className={`text-[10px] font-bold whitespace-nowrap ${
                        pt.isToday
                          ? 'text-[#0F766E] dark:text-teal-300 font-black'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {pt.isToday ? 'আজ' : pt.labelShort}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 5. DISTRICT CARD (COMPUTED FROM SAME FILTERED SET AS TABLE)         */}
      {/* =================================================================== */}
      <div
        data-testid="cod-district-card"
        className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 sm:p-5 shadow-2xs space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#0F766E]" />
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              জেলা অনুযায়ী COD
            </h3>
          </div>
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {toBanglaNum(districtStats.length)}টি জেলা
          </span>
        </div>

        {districtStats.length === 0 ? (
          <div className="text-xs font-bold text-slate-500 dark:text-slate-400 py-3">
            কোনো সক্রিয় COD অর্ডার নেই
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {districtStats.slice(0, 8).map((d) => {
              const pct =
                d.collectableTotal > 0
                  ? Math.round((d.collectedAmount / d.collectableTotal) * 100)
                  : 0;
              return (
                <div
                  key={d.district}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                      {d.district}
                    </span>
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
                      {toBanglaNum(d.orderCount)}টি
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-bold tabular-nums">
                    <span className="text-[#0F766E] dark:text-teal-300">
                      {formatTakaBn(d.collectedAmount)}
                    </span>
                    <span className="text-amber-700 dark:text-amber-300">
                      বাকি {formatTakaBn(d.pendingAmount)}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0F766E]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* 6. FILTER CHIPS + SEARCH + SORT + "এই ফিল্টারের সবগুলো"              */}
      {/* =================================================================== */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-2xs space-y-3">
        {/* Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'সব', count: filterCounts.all },
              { id: 'collectable', label: 'আদায়যোগ্য (ডেলিভার্ড)', count: filterCounts.collectable },
              { id: 'pending', label: 'আদায় বাকি', count: filterCounts.pending },
              { id: 'partial', label: 'আংশিক আদায়', count: filterCounts.partial },
              { id: 'collected', label: 'আদায় সম্পন্ন', count: filterCounts.collected },
              { id: 'not_delivered', label: 'কুরিয়ারে / পেন্ডিং', count: filterCounts.notDelivered },
              { id: 'returned', label: 'ফেরত / বাতিল', count: filterCounts.returned },
            ] as Array<{ id: StatusChipFilter; label: string; count: number }>
          ).map((chip) => {
            const active = statusFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setStatusFilter(chip.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                }`}
              >
                <span>{chip.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                    active ? 'bg-white/20 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {toBanglaNum(chip.count)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search + Sort + Select All In Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="অর্ডার আইডি, ক্রেতার নাম, ফোন, জেলা বা কুরিয়ার খুঁজুন..."
              className="w-full pl-9 pr-3 py-2 rounded-xl text-xs font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="সাজানোর ক্রম"
              className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
            >
              <option value="date_desc">তারিখ (নতুন আগে)</option>
              <option value="date_asc">তারিখ (পুরনো আগে)</option>
              <option value="amount_desc">বাকি টাকা (বেশি আগে)</option>
              <option value="age_desc">বয়স (বেশি আগে)</option>
            </select>

            {canCollectCod && collectableFilteredRows.length > 0 && (
              <button
                type="button"
                data-testid="cod-select-all-filter-btn"
                onClick={selectAllInCurrentFilter}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[#FFF9EC] text-[#0F766E] border border-[#0F766E]/30 hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" />
                এই ফিল্টারের সবগুলো ({toBanglaNum(collectableFilteredRows.length)})
              </button>
            )}

            {hasActiveSubFilters && (
              <button
                type="button"
                onClick={() => {
                  setCourierFilter('all');
                  setStatusFilter('all');
                  setAgeingFilter('all');
                  setSearchQuery('');
                }}
                className="px-3 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                রিসেট
              </button>
            )}
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 7. ORDERS TABLE (DESKTOP) + RESPONSIVE CARDS (MOBILE < md)          */}
      {/* =================================================================== */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xs overflow-hidden">
        {/* Clean Table Header Bar with Exact Count + Mobile Select All */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 dark:border-slate-700/80">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              অর্ডার তালিকা
            </h3>
            <span
              data-testid="cod-orders-visible-count"
              className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 tabular-nums"
            >
              {toBanglaNum(filteredRows.length)}টি
            </span>
          </div>

          {canCollectCod && collectableFilteredRows.length > 0 && (
            <label className="md:hidden inline-flex items-center gap-2 text-xs font-bold text-[#0F766E] cursor-pointer">
              <input
                type="checkbox"
                checked={allVisibleCollectableSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someVisibleCollectableSelected;
                }}
                onChange={toggleSelectAllVisible}
                className="w-4 h-4 rounded border-slate-300 accent-[#0F766E] cursor-pointer"
              />
              <span>সব নির্বাচন ({toBanglaNum(collectableFilteredRows.length)})</span>
            </label>
          )}
        </div>

        {filteredRows.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <Banknote className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <div className="text-sm font-bold text-slate-700 dark:text-slate-300">
              কোনো COD অর্ডার পাওয়া যায়নি
            </div>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-700 text-[11px] font-extrabold text-slate-600 dark:text-slate-400">
                    {canCollectCod && (
                      <th className="py-3 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          data-testid="cod-select-all-checkbox"
                          aria-label="সব আদায়যোগ্য অর্ডার নির্বাচন করুন"
                          disabled={collectableFilteredRows.length === 0}
                          checked={allVisibleCollectableSelected}
                          ref={(el) => {
                            if (el) el.indeterminate = someVisibleCollectableSelected;
                          }}
                          onChange={toggleSelectAllVisible}
                          className="w-4 h-4 rounded border-slate-300 accent-[#0F766E] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        />
                      </th>
                    )}
                    <th className="py-3 px-3">অর্ডার ও তারিখ</th>
                    <th className="py-3 px-3">পণ্য</th>
                    <th className="py-3 px-3">ক্রেতা ও জেলা</th>
                    <th className="py-3 px-3">কুরিয়ার</th>
                    <th className="py-3 px-3">অবস্থা</th>
                    <th className="py-3 px-3 text-right">হিসাব</th>
                    <th className="py-3 pl-3 pr-4 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70 text-xs">
                  {filteredRows.map((row) => {
                    const { order, ledger } = row;
                    const checked = validSelectedIdSet.has(order.id);
                    const orderProducts = resolveOrderProductItems(order, productLookupMap);
                    const primaryProduct = orderProducts[0] || null;
                    const extraProductsCount = Math.max(0, orderProducts.length - 1);
                    const fullAddress = String(order.deliveryAddress || order.address || '').trim();

                    return (
                      <tr
                        key={order.id}
                        data-testid={`cod-row-${order.id}`}
                        className={`transition-colors ${
                          checked
                            ? 'bg-[#FFF9EC]/70 dark:bg-teal-950/20'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-700/30'
                        }`}
                      >
                        {canCollectCod && (
                          <td className="py-3.5 pl-4 pr-2 align-top">
                            <input
                              type="checkbox"
                              data-testid={`cod-row-checkbox-${order.id}`}
                              aria-label={`অর্ডার #${order.id} নির্বাচন করুন`}
                              disabled={!ledger.isCollectable}
                              checked={ledger.isCollectable && checked}
                              onChange={() => {
                                if (ledger.isCollectable) toggleRowSelection(order.id);
                              }}
                              title={
                                ledger.isCollectable
                                  ? 'আদায়ের জন্য নির্বাচন করুন'
                                  : ledger.collectBlockReasonBn || 'শুধুমাত্র ডেলিভার্ড অর্ডার'
                              }
                              className="w-4 h-4 mt-0.5 rounded border-slate-300 accent-[#0F766E] cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                            />
                          </td>
                        )}

                        {/* Order & Date + Plain Age */}
                        <td className="py-3.5 px-3 align-top">
                          <div className="font-black text-slate-900 dark:text-white">
                            #{order.id}
                          </div>
                          <div className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {formatDateOnlyBn(ledger.orderDateYmd)}
                          </div>
                          {ledger.delivery.stage !== 'returned' && ledger.remainingAmount > 0 && (
                            <span className="mt-1 inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
                              {ledger.ageLabelBn}
                            </span>
                          )}
                        </td>

                        {/* পণ্য: Thumbnail + Name + Variant + "+ আরও Nটি" */}
                        <td className="py-3.5 px-3 align-top max-w-[230px]" data-testid={`cod-row-product-${order.id}`}>
                          {primaryProduct ? (
                            <div className="flex items-start gap-2.5 min-w-0">
                              <div className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 shrink-0 flex items-center justify-center">
                                {primaryProduct.image ? (
                                  <img
                                    src={primaryProduct.image}
                                    alt={primaryProduct.name}
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Package className="w-4 h-4 text-slate-400" />
                                )}
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <div className="font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug">
                                  {primaryProduct.name}
                                </div>
                                {(primaryProduct.variantLabel || primaryProduct.quantity > 1) && (
                                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                                    {[
                                      primaryProduct.variantLabel,
                                      primaryProduct.quantity > 1
                                        ? `×${toBanglaNum(primaryProduct.quantity)}`
                                        : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </div>
                                )}
                                {extraProductsCount > 0 && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FFF9EC] dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/25">
                                    + আরও {toBanglaNum(extraProductsCount)}টি
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-400">—</span>
                          )}
                        </td>

                        {/* Customer & District / Address */}
                        <td className="py-3.5 px-3 align-top max-w-[190px]">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {order.deliveryName || order.customerName || '—'}
                          </div>
                          <div className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                            {order.deliveryPhone || order.customerPhone || '—'}
                          </div>
                          <div className="mt-0.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 truncate" title={fullAddress || ledger.district}>
                            {fullAddress ? `${fullAddress}, ${ledger.district}` : ledger.district}
                          </div>
                        </td>

                        {/* Courier */}
                        <td className="py-3.5 px-3 align-top">
                          {ledger.courier.hasCourier ? (
                            <div>
                              <div className="font-bold text-slate-800 dark:text-slate-200">
                                {ledger.courier.courierDisplayBn}
                              </div>
                              {ledger.courier.trackingNumber && (
                                <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  {ledger.courier.trackingNumber}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                              কুরিয়ার নির্ধারিত নয়
                            </span>
                          )}
                        </td>

                        {/* অবস্থা: TWO pills per row (Delivery Status + Payment Status) */}
                        <td className="py-3.5 px-3 align-top">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              data-testid={`cod-delivery-pill-${order.id}`}
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${getDeliveryPillClasses(
                                ledger.delivery.pillTone
                              )}`}
                            >
                              {ledger.delivery.pillLabelBn}
                            </span>
                            <span
                              data-testid={`cod-payment-pill-${order.id}`}
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${getPaymentPillClasses(
                                ledger
                              )}`}
                            >
                              {ledger.paymentPillLabelBn}
                            </span>
                          </div>
                        </td>

                        {/* Financial Amounts */}
                        <td className="py-3.5 px-3 align-top text-right tabular-nums">
                          <div className="font-black text-slate-900 dark:text-white">
                            {formatTakaBn(ledger.collectableTotal)}
                          </div>
                          {ledger.collectedAmount > 0 && (
                            <div className="mt-0.5 text-[11px] font-bold text-[#0F766E] dark:text-teal-300">
                              আদায়: {formatTakaBn(ledger.collectedAmount)}
                            </div>
                          )}
                          {ledger.remainingAmount > 0 && ledger.collectedAmount > 0 && (
                            <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                              বাকি: {formatTakaBn(ledger.remainingAmount)}
                            </div>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3.5 pl-3 pr-4 align-top text-right">
                          <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => setDetailOrderId(order.id)}
                              title="বিস্তারিত ও ইতিহাস"
                              aria-label={`অর্ডার #${order.id} বিস্তারিত`}
                              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#0F766E] hover:text-[#0F766E] transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {ledger.collectedAmount > 0 && (
                              <button
                                type="button"
                                data-testid={`cod-receipt-btn-${order.id}`}
                                onClick={() => handleDownloadCodReceipt(order, ledger)}
                                title={pdfLang === 'en' ? 'Download COD Receipt' : 'COD রসিদ ডাউনলোড'}
                                aria-label={`অর্ডার #${order.id} রসিদ ডাউনলোড`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-[#0F766E]/30 bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                <span>{pdfLang === 'en' ? 'Receipt' : 'রসিদ'}</span>
                              </button>
                            )}

                            {canCollectCod && ledger.isCollectable && (
                              <button
                                type="button"
                                data-testid={`cod-collect-btn-${order.id}`}
                                onClick={() => openCollectDialog(row)}
                                className="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-[#0F766E] text-white hover:bg-[#0c615a] transition-colors cursor-pointer whitespace-nowrap"
                              >
                                আদায়
                              </button>
                            )}

                            {canCollectCod && ledger.canReverse && (
                              <button
                                type="button"
                                data-testid={`cod-reverse-btn-${order.id}`}
                                onClick={() => openReversalDialog(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-700 dark:text-rose-400 border border-rose-300 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <RotateCcw className="w-3 h-3" />
                                আদায় বাতিল করুন
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List (< md, cleanly usable down to 375px) */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-700/70">
              {filteredRows.map((row) => {
                const { order, ledger } = row;
                const checked = validSelectedIdSet.has(order.id);
                const orderProducts = resolveOrderProductItems(order, productLookupMap);
                const primaryProduct = orderProducts[0] || null;
                const extraProductsCount = Math.max(0, orderProducts.length - 1);
                const fullAddress = String(order.deliveryAddress || order.address || '').trim();

                return (
                  <div
                    key={order.id}
                    data-testid={`cod-card-${order.id}`}
                    className={`p-3.5 space-y-2.5 ${
                      checked ? 'bg-[#FFF9EC]/70 dark:bg-teal-950/20' : ''
                    }`}
                  >
                    {/* Top: Product Thumbnail + Name + Variant + Amount */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {canCollectCod && ledger.isCollectable && (
                          <input
                            type="checkbox"
                            aria-label={`অর্ডার #${order.id} নির্বাচন করুন`}
                            checked={checked}
                            onChange={() => toggleRowSelection(order.id)}
                            className="w-4 h-4 mt-1 rounded border-slate-300 accent-[#0F766E] shrink-0"
                          />
                        )}
                        <div className="w-11 h-11 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 shrink-0 flex items-center justify-center">
                          {primaryProduct?.image ? (
                            <img
                              src={primaryProduct.image}
                              alt={primaryProduct.name}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Package className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-2 leading-snug">
                            {primaryProduct ? primaryProduct.name : `#${order.id}`}
                          </div>
                          {primaryProduct && (primaryProduct.variantLabel || primaryProduct.quantity > 1 || extraProductsCount > 0) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(primaryProduct.variantLabel || primaryProduct.quantity > 1) && (
                                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                  {[
                                    primaryProduct.variantLabel,
                                    primaryProduct.quantity > 1
                                      ? `×${toBanglaNum(primaryProduct.quantity)}`
                                      : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              )}
                              {extraProductsCount > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FFF9EC] dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/25">
                                  + আরও {toBanglaNum(extraProductsCount)}টি
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-sm font-black text-slate-900 dark:text-white">
                          {formatTakaBn(ledger.collectableTotal)}
                        </div>
                        {ledger.collectedAmount > 0 && (
                          <div className="text-[11px] font-bold text-[#0F766E]">
                            আদায় {formatTakaBn(ledger.collectedAmount)}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Order ID + Date + Age + Customer + Address */}
                    <div className="space-y-0.5 pl-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-black text-slate-900 dark:text-white">
                          #{order.id}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-500">
                          {formatDateOnlyBn(ledger.orderDateYmd)}
                        </span>
                        {ledger.delivery.stage !== 'returned' && ledger.remainingAmount > 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
                            {ledger.ageLabelBn}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                        {order.deliveryName || order.customerName || '—'} ·{' '}
                        {order.deliveryPhone || order.customerPhone || '—'}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                        {fullAddress ? `${fullAddress}, ${ledger.district}` : ledger.district}
                      </div>
                    </div>

                    {/* Two status pills + courier */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        data-testid={`cod-card-delivery-pill-${order.id}`}
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${getDeliveryPillClasses(
                          ledger.delivery.pillTone
                        )}`}
                      >
                        {ledger.delivery.pillLabelBn}
                      </span>
                      <span
                        data-testid={`cod-card-payment-pill-${order.id}`}
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${getPaymentPillClasses(
                          ledger
                        )}`}
                      >
                        {ledger.paymentPillLabelBn}
                      </span>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
                        {ledger.courier.courierDisplayBn}
                      </span>
                    </div>

                    {/* Mobile actions */}
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setDetailOrderId(order.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        বিস্তারিত
                      </button>
                      {ledger.collectedAmount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleDownloadCodReceipt(order, ledger)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-[#0F766E]/30 bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>{pdfLang === 'en' ? 'Receipt' : 'রসিদ'}</span>
                        </button>
                      )}
                      {canCollectCod && ledger.isCollectable && (
                        <button
                          type="button"
                          onClick={() => openCollectDialog(row)}
                          className="px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-[#0F766E] text-white"
                        >
                          আদায়
                        </button>
                      )}
                      {canCollectCod && ledger.canReverse && (
                        <button
                          type="button"
                          onClick={() => openReversalDialog(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-700 border border-rose-300"
                        >
                          <RotateCcw className="w-3 h-3" />
                          আদায় বাতিল করুন
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* =================================================================== */}
      {/* STICKY BULK COLLECT BAR (DEEP TEAL #0F766E + WARM IVORY #FFF9EC)    */}
      {/* =================================================================== */}
      {canCollectCod && validSelectedRows.length > 0 && (
        <div
          data-testid="cod-bulk-action-bar"
          className="fixed bottom-3 inset-x-3 sm:sticky sm:bottom-4 z-40 rounded-2xl bg-[#0F766E] text-[#FFF9EC] px-4 py-3 shadow-lg flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <Check className="w-4 h-4" />
            </span>
            <div className="text-xs sm:text-sm font-black truncate tabular-nums">
              {toBanglaNum(validSelectedRows.length)}টি অর্ডার · মোট{' '}
              {formatTakaBn(selectedGrandTotal)}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="cod-bulk-open-modal-btn"
              onClick={() => {
                setBulkError(null);
                setBulkModalOpen(true);
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-black bg-[#F2A007] text-slate-950 hover:brightness-95 transition cursor-pointer whitespace-nowrap"
            >
              একসাথে আদায় করুন
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              aria-label="নির্বাচন বাতিল করুন"
              className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 1: SINGLE COLLECT DIALOG (BOTTOM SHEET ON MOBILE)             */}
      {/* =================================================================== */}
      {collectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="cod-single-collect-dialog"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleConfirmSingleCollect}
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden max-h-[92vh] flex flex-col"
          >
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-[#FFF9EC] dark:bg-slate-800">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                COD টাকা আদায়
              </h3>
              <button
                type="button"
                onClick={() => setCollectTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-black/5 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              {/* Order & Customer & Courier Info */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-slate-900 dark:text-white">
                    #{collectTarget.order.id}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${getDeliveryPillClasses(
                      collectTarget.ledger.delivery.pillTone
                    )}`}
                  >
                    {collectTarget.ledger.delivery.pillLabelBn}
                  </span>
                </div>
                <div className="text-slate-600 dark:text-slate-300 font-semibold">
                  {formatDateOnlyBn(collectTarget.ledger.orderDateYmd)}
                </div>
                <div className="font-bold text-slate-800 dark:text-slate-100">
                  {collectTarget.order.deliveryName || collectTarget.order.customerName || '—'} ·{' '}
                  {collectTarget.order.deliveryPhone || collectTarget.order.customerPhone || '—'}
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-slate-200/70 dark:border-slate-700">
                  <span className="font-bold text-slate-500">কুরিয়ার</span>
                  <span className="font-extrabold text-slate-800 dark:text-slate-200">
                    {collectTarget.ledger.courier.courierDisplayBn}
                  </span>
                </div>
              </div>

              {/* Financial Breakdown */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="font-bold text-slate-600 dark:text-slate-400">পণ্যের মূল্য</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {formatTakaBn(collectTarget.ledger.productSubtotal)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold text-slate-600 dark:text-slate-400">ডেলিভারি চার্জ</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {formatTakaBn(collectTarget.ledger.deliveryCharge)}
                  </span>
                </div>
                {collectTarget.ledger.discount > 0 && (
                  <div className="flex justify-between text-rose-700 dark:text-rose-400">
                    <span className="font-bold">ছাড়</span>
                    <span className="font-bold">
                      −{formatTakaBn(collectTarget.ledger.discount)}
                    </span>
                  </div>
                )}
                {collectTarget.ledger.advancePaid > 0 && (
                  <div className="flex justify-between text-[#0F766E] dark:text-teal-300">
                    <span className="font-bold">অগ্রিম পরিশোধিত</span>
                    <span className="font-bold">
                      −{formatTakaBn(collectTarget.ledger.advancePaid)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800 font-black text-slate-900 dark:text-white">
                  <span>আদায়যোগ্য মোট</span>
                  <span>{formatTakaBn(collectTarget.ledger.collectableTotal)}</span>
                </div>
                {collectTarget.ledger.collectedAmount > 0 && (
                  <>
                    <div className="flex justify-between text-[#0F766E] dark:text-teal-300 font-bold">
                      <span>পূর্বের আদায়</span>
                      <span>−{formatTakaBn(collectTarget.ledger.collectedAmount)}</span>
                    </div>
                    <div className="flex justify-between text-amber-800 dark:text-amber-300 font-black">
                      <span>বাকি আদায়যোগ্য</span>
                      <span>{formatTakaBn(collectTarget.ledger.remainingAmount)}</span>
                    </div>
                  </>
                )}
              </div>

              {/* Editable Amount Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="cod-collect-amount"
                    className="text-xs font-extrabold text-slate-800 dark:text-slate-200"
                  >
                    আদায়ের পরিমাণ (৳) *
                  </label>
                  {isCollectPartial && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#FFF9EC] text-amber-900 border border-[#F2A007]">
                      আংশিক আদায় · বাকি{' '}
                      {formatTakaBn(collectTarget.ledger.remainingAmount - enteredCollectAmount)}
                    </span>
                  )}
                </div>
                <input
                  id="cod-collect-amount"
                  data-testid="cod-collect-amount-input"
                  type="number"
                  min={1}
                  max={collectTarget.ledger.remainingAmount}
                  step={1}
                  required
                  value={collectAmountInput}
                  onChange={(e) => {
                    setCollectAmountInput(e.target.value);
                    setCollectError(null);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm font-black tabular-nums bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40"
                />
              </div>

              {/* Mandatory Reason when Partial (optional when full) */}
              {isCollectPartial && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="cod-collect-reason"
                    className="text-xs font-extrabold text-slate-800 dark:text-slate-200"
                  >
                    কারণ (আংশিক আদায়ের জন্য বাধ্যতামূলক) *
                  </label>
                  <textarea
                    id="cod-collect-reason"
                    data-testid="cod-collect-reason-input"
                    rows={2}
                    required
                    value={collectReasonInput}
                    onChange={(e) => {
                      setCollectReasonInput(e.target.value);
                      setCollectError(null);
                    }}
                    placeholder="আংশিক আদায়ের কারণ লিখুন..."
                    className="w-full px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40"
                  />
                </div>
              )}

              {/* Validation Error */}
              {(collectError || isCollectOverLimit) && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {collectError ||
                      `আদায়ের পরিমাণ বাকি টাকার (${formatTakaBn(
                        collectTarget.ledger.remainingAmount
                      )}) চেয়ে বেশি হতে পারবে না।`}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
              <button
                type="button"
                onClick={() => setCollectTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                data-testid="cod-collect-confirm-btn"
                disabled={
                  collectSubmitting ||
                  isCollectOverLimit ||
                  !singleCollectCheck?.ok
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-[#0F766E] text-white hover:bg-[#0c615a] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {collectSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                আদায় নিশ্চিত করুন
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 2: BULK COLLECT CONFIRM DIALOG                                */}
      {/* =================================================================== */}
      {bulkModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="cod-bulk-collect-dialog"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleConfirmBulkCollect}
            className="w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-[#FFF9EC] dark:bg-slate-800">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                একসাথে COD আদায় ({toBanglaNum(validSelectedRows.length)}টি অর্ডার)
              </h3>
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-black/5 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                {validSelectedRows.map(({ order, ledger }) => (
                  <div
                    key={order.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-black text-slate-900 dark:text-white">
                        #{order.id}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-500 truncate">
                        {order.deliveryName || order.customerName || '—'} ·{' '}
                        {ledger.courier.courierDisplayBn}
                      </div>
                    </div>
                    <span className="font-black text-[#0F766E] dark:text-teal-300 tabular-nums shrink-0">
                      {formatTakaBn(ledger.remainingAmount)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-[#0F766E] text-[#FFF9EC]">
                <span className="text-xs font-extrabold">সর্বমোট আদায়</span>
                <span className="text-base font-black tabular-nums">
                  {formatTakaBn(selectedGrandTotal)}
                </span>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="cod-bulk-note"
                  className="text-xs font-extrabold text-slate-800 dark:text-slate-200"
                >
                  ব্যাচ নোট (ঐচ্ছিক)
                </label>
                <input
                  id="cod-bulk-note"
                  type="text"
                  value={bulkNoteInput}
                  onChange={(e) => setBulkNoteInput(e.target.value)}
                  placeholder="যেমন: SteadFast ব্যাংক সেটেলমেন্ট..."
                  className="w-full px-3.5 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40"
                />
              </div>

              {bulkError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{bulkError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                data-testid="cod-bulk-confirm-btn"
                disabled={bulkSubmitting || validSelectedRows.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-[#0F766E] text-white hover:bg-[#0c615a] disabled:opacity-50 cursor-pointer"
              >
                {bulkSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                আদায় নিশ্চিত করুন
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 3: REVERSAL DIALOG (MANDATORY REASON)                         */}
      {/* =================================================================== */}
      {reverseTarget && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="cod-reverse-dialog"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleConfirmReversal}
            className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-rose-100 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30">
              <h3 className="text-sm font-black text-rose-900 dark:text-rose-200">
                আদায় বাতিল করুন
              </h3>
              <button
                type="button"
                onClick={() => setReverseTarget(null)}
                className="p-1.5 rounded-lg text-rose-700 hover:bg-black/5 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="font-bold text-slate-500">অর্ডার</span>
                  <span className="font-black text-slate-900 dark:text-white">
                    #{reverseTarget.row.order.id}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold text-slate-500">বাতিলযোগ্য পরিমাণ</span>
                  <span className="font-black text-rose-700 dark:text-rose-400 tabular-nums">
                    {formatTakaBn(
                      reverseTarget.entry
                        ? reverseTarget.entry.amount
                        : reverseTarget.row.ledger.collectedAmount
                    )}
                  </span>
                </div>
                {reverseTarget.entry && (
                  <div className="flex justify-between">
                    <span className="font-bold text-slate-500">আদায়কারী</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {reverseTarget.entry.staffName} ·{' '}
                      {formatDateTimeBn(reverseTarget.entry.collectedAt)}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="cod-reverse-reason"
                  className="text-xs font-extrabold text-slate-800 dark:text-slate-200"
                >
                  বাতিলের কারণ *
                </label>
                <textarea
                  id="cod-reverse-reason"
                  data-testid="cod-reverse-reason-input"
                  rows={3}
                  required
                  value={reverseReasonInput}
                  onChange={(e) => {
                    setReverseReasonInput(e.target.value);
                    setReverseError(null);
                  }}
                  placeholder="আদায় বাতিলের সুনির্দিষ্ট কারণ লিখুন..."
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/40"
                />
              </div>

              {reverseError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{reverseError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
              <button
                type="button"
                onClick={() => setReverseTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                ফিরে যান
              </button>
              <button
                type="submit"
                data-testid="cod-reverse-confirm-btn"
                disabled={reverseSubmitting || reverseReasonInput.trim().length < 3}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {reverseSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                আদায় বাতিল নিশ্চিত করুন
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 4: ORDER PAYMENT DETAIL & IMMUTABLE LOCKED HISTORY            */}
      {/* =================================================================== */}
      {detailRow && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="cod-detail-dialog"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-[#FFF9EC] dark:bg-slate-800">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  অর্ডার #{detailRow.order.id}
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${getDeliveryPillClasses(
                    detailRow.ledger.delivery.pillTone
                  )}`}
                >
                  {detailRow.ledger.delivery.pillLabelBn}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${getPaymentPillClasses(
                    detailRow.ledger
                  )}`}
                >
                  {detailRow.ledger.paymentPillLabelBn}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDetailOrderId(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-black/5 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              {/* Summary Grid */}
              <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] font-bold text-slate-500">আদায়যোগ্য</div>
                  <div className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                    {formatTakaBn(detailRow.ledger.collectableTotal)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-teal-50/60 dark:bg-teal-950/30 border border-[#0F766E]/25">
                  <div className="text-[11px] font-bold text-[#0F766E]">আদায় সম্পন্ন</div>
                  <div className="mt-0.5 text-sm font-black text-[#0F766E] dark:text-teal-300">
                    {formatTakaBn(detailRow.ledger.collectedAmount)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[#FFF9EC] dark:bg-amber-950/30 border border-[#F2A007]/50">
                  <div className="text-[11px] font-bold text-amber-800">বাকি</div>
                  <div className="mt-0.5 text-sm font-black text-amber-900 dark:text-amber-300">
                    {formatTakaBn(detailRow.ledger.remainingAmount)}
                  </div>
                </div>
              </div>

              {/* Full Product List inside বিস্তারিত */}
              {(() => {
                const detailProducts = resolveOrderProductItems(detailRow.order, productLookupMap);
                if (detailProducts.length === 0) return null;
                return (
                  <div className="space-y-2" data-testid="cod-detail-products">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-black text-slate-900 dark:text-white">
                        <Package className="w-4 h-4 text-[#0F766E]" />
                        পণ্য তালিকা
                      </div>
                      <span className="text-[11px] font-bold text-slate-500">
                        {toBanglaNum(detailProducts.length)}টি পণ্য
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                      {detailProducts.map((prod, idx) => (
                        <div
                          key={`${detailRow.order.id}_prod_${idx}`}
                          className="flex items-center justify-between gap-2.5 p-2.5 bg-white dark:bg-slate-800/60"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 shrink-0 flex items-center justify-center">
                              {prod.image ? (
                                <img
                                  src={prod.image}
                                  alt={prod.name}
                                  loading="lazy"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Package className="w-4 h-4 text-slate-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {prod.name}
                              </div>
                              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                {[
                                  prod.variantLabel,
                                  `পরিমাণ: ${toBanglaNum(prod.quantity)}`,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </div>
                          </div>
                          <div className="text-xs font-black text-slate-900 dark:text-white tabular-nums shrink-0">
                            {formatTakaBn(prod.price * prod.quantity)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Immutable Locked Collection & Reversal History */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-black text-slate-900 dark:text-white">
                    <History className="w-4 h-4 text-[#0F766E]" />
                    আদায় ও বাতিলের ইতিহাস
                  </div>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    <Lock className="w-3 h-3" />
                    লকড রেকর্ড
                  </span>
                </div>

                {detailRow.ledger.entries.length === 0 ? (
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-500">
                    {detailRow.ledger.isLegacyCollected
                      ? `পূর্বের আদায় রেকর্ড: ${formatTakaBn(detailRow.ledger.collectedAmount)}`
                      : 'এখনো কোনো আদায় রেকর্ড নেই'}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detailRow.ledger.entries.map((entry) => {
                      const isRev = entry.type === 'reverse';
                      const wasReversed =
                        !isRev && detailRow.ledger.reversedEntryIds.has(entry.id);
                      return (
                        <div
                          key={entry.id}
                          className={`p-3 rounded-xl border text-xs space-y-1 ${
                            isRev
                              ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900'
                              : wasReversed
                              ? 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 opacity-75'
                              : 'bg-white dark:bg-slate-800 border-[#0F766E]/30'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  isRev
                                    ? 'bg-rose-600 text-white'
                                    : wasReversed
                                    ? 'bg-slate-200 text-slate-700 line-through'
                                    : 'bg-[#0F766E] text-white'
                                }`}
                              >
                                {isRev ? 'আদায় বাতিল' : wasReversed ? 'বাতিলকৃত' : 'আদায়'}
                              </span>
                              {entry.batchId && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#FFF9EC] text-amber-900 border border-[#F2A007]/60">
                                  {entry.batchId}
                                </span>
                              )}
                            </div>
                            <span
                              className={`font-black tabular-nums ${
                                isRev
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-[#0F766E] dark:text-teal-300'
                              }`}
                            >
                              {isRev ? '−' : '+'}
                              {formatTakaBn(entry.amount)}
                            </span>
                          </div>

                          <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            {entry.staffName} ({entry.staffRole}) ·{' '}
                            {formatDateTimeBn(entry.collectedAt)}
                          </div>

                          {entry.reason && (
                            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                              কারণ: {entry.reason}
                            </div>
                          )}

                          {!isRev && !wasReversed && (
                            <div className="pt-1 flex items-center justify-end gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() =>
                                  handleDownloadCodReceipt(detailRow.order, detailRow.ledger, entry)
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-[#0F766E] border border-[#0F766E]/30 bg-[#FFF9EC] hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
                              >
                                <Receipt className="w-3 h-3" />
                                {pdfLang === 'en' ? 'Download Receipt' : 'রসিদ ডাউনলোড'}
                              </button>
                              {canCollectCod && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetailOrderId(null);
                                    openReversalDialog(detailRow, entry);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-rose-700 border border-rose-300 hover:bg-rose-50 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  আদায় বাতিল করুন
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
              {onOpenOrderDetails ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailRow.order;
                    setDetailOrderId(null);
                    onOpenOrderDetails(target);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  অর্ডার পেজে দেখুন
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2 flex-wrap">
                {detailRow.ledger.collectedAmount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadCodReceipt(detailRow.order, detailRow.ledger)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold border border-[#0F766E]/30 bg-[#FFF9EC] text-[#0F766E] hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>{pdfLang === 'en' ? 'Download Receipt' : 'রসিদ ডাউনলোড'}</span>
                  </button>
                )}
                {canCollectCod && detailRow.ledger.isCollectable && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailRow;
                      setDetailOrderId(null);
                      openCollectDialog(target);
                    }}
                    className="px-3.5 py-2 rounded-xl text-xs font-extrabold bg-[#0F766E] text-white cursor-pointer"
                  >
                    আদায়
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailOrderId(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  বন্ধ করুন
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
