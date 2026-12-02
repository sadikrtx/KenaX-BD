import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Edit2,
  Printer,
  LayoutDashboard,
  ShoppingBag,
  SlidersHorizontal,
  Globe,
  Filter,
  Warehouse,
  RotateCcw,
  ShieldAlert,
  MessageSquareQuote,
  Star,
  Plus,
  Package,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  Users,
  X,
  Wrench,
  PackageX,
  Lock,
  TrendingUp,
  Building2,
  ExternalLink,
} from 'lucide-react';
import type {
  CartActivity,
  CustomerRecord,
  Order,
  Product,
  Review,
  SourcingLocation,
  StaffUser,
  StockLog,
  StockMovementType,
  Supplier,
  UserRole,
} from '../../../types';
import { useLanguage } from '../../../context/LanguageContext';
import { hasPermission } from '../../../lib/permissions';
import {
  getSynchronouslyResolvedMedia,
  resolveOriginalImageMedia,
} from '../../../lib/firebase';
import {
  extractGoogleDriveFileId,
  getOptimizedImageUrl,
} from '../../../utils/imageOptimizer';
import { AdjustStockDrawer, StockAdjustmentPayload } from '../inventory/AdjustStockDrawer';
import type { UnifiedSupplierOption } from '../../../utils/inventoryEngine';
import {
  PerformanceDateRange,
  ProductPerformanceTab,
  computeProductPerformance,
  formatPerfDate,
  formatPerfDateTime,
  formatPerfDecimal,
  formatPerfNumber,
  formatPerfTaka,
  getStatusLabelAndTone,
} from './productPerformanceEngine';
import {
  HorizontalMetricBars,
  OrdersTrendGraph,
  SoftDonutChart,
} from './ProductPerformanceCharts';
import { buildAdminUrlWithDestination } from '../../../utils/adminRoutingGuard';
import {
  getCurrentNavId,
  loadNavViewSnapshot,
  saveNavViewSnapshot,
  replaceNavHistory,
  useHistoryModal,
} from '../../../utils/navigationHistory';

import {
  canViewProductSupplierInfo,
  getSafeExternalHref,
  resolveProductAssignedSupplier,
} from '../../../utils/supplierContactUtils';

export interface ProductPerformancePageProps {
  product: Product | null;
  orders: Order[];
  stockLogs: StockLog[];
  reviews: Review[];
  customers: CustomerRecord[];
  cartActivities: CartActivity[];
  suppliers: Supplier[];
  sourcingLocations?: SourcingLocation[];
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  onBackToProducts: () => void;
  onEditProduct: (product: Product) => void;
  onNavigateToOrder: (orderId: string) => void;
  onOpenSupplier?: (supplierId: string) => void;
  onAdjustStock: (
    productId: string,
    changeAmount: number,
    reason: string,
    details?: StockAdjustmentPayload
  ) => Promise<void> | void;
}

const DATE_RANGES: Array<{ key: PerformanceDateRange; bn: string; en: string }> = [
  { key: '7d', bn: '৭ দিন', en: '7 Days' },
  { key: '30d', bn: '৩০ দিন', en: '30 Days' },
  { key: '90d', bn: '৯০ দিন', en: '90 Days' },
  { key: 'all', bn: 'সর্বমোট', en: 'All Time' },
];

interface TabDefinition {
  id: ProductPerformanceTab;
  bn: string;
  en: string;
  icon: React.FC<{ className?: string }>;
  activeBg: string;
  activeText: string;
  activeBorder: string;
  iconColor: string;
}

const TABS: TabDefinition[] = [
  {
    id: 'overview',
    bn: 'ওভারভিউ',
    en: 'Overview',
    icon: LayoutDashboard,
    activeBg: 'bg-teal-50 dark:bg-teal-950/50',
    activeText: 'text-[#0F766E] dark:text-teal-300',
    activeBorder: 'border-[#0F766E]',
    iconColor: 'text-[#0F766E] dark:text-teal-400',
  },
  {
    id: 'orders',
    bn: 'অর্ডার',
    en: 'Orders',
    icon: ShoppingBag,
    activeBg: 'bg-indigo-50 dark:bg-indigo-950/50',
    activeText: 'text-indigo-700 dark:text-indigo-300',
    activeBorder: 'border-indigo-500',
    iconColor: 'text-indigo-600 dark:text-indigo-400',
  },
  {
    id: 'variants',
    bn: 'ভ্যারিয়েন্ট',
    en: 'Variants',
    icon: SlidersHorizontal,
    activeBg: 'bg-violet-50 dark:bg-violet-950/50',
    activeText: 'text-violet-700 dark:text-violet-300',
    activeBorder: 'border-violet-500',
    iconColor: 'text-violet-600 dark:text-violet-400',
  },
  {
    id: 'landing-page',
    bn: 'ল্যান্ডিং পেজ',
    en: 'Landing Page',
    icon: Globe,
    activeBg: 'bg-sky-50 dark:bg-sky-950/50',
    activeText: 'text-sky-700 dark:text-sky-300',
    activeBorder: 'border-sky-500',
    iconColor: 'text-sky-600 dark:text-sky-400',
  },
  {
    id: 'traffic-funnel',
    bn: 'ট্র্যাফিক ও ফানেল',
    en: 'Traffic & Funnel',
    icon: Filter,
    activeBg: 'bg-amber-50 dark:bg-amber-950/50',
    activeText: 'text-amber-800 dark:text-amber-300',
    activeBorder: 'border-[#F2A007]',
    iconColor: 'text-amber-600 dark:text-amber-400',
  },
  {
    id: 'stock-log',
    bn: 'স্টক লগ',
    en: 'Stock Log',
    icon: Warehouse,
    activeBg: 'bg-emerald-50 dark:bg-emerald-950/50',
    activeText: 'text-emerald-700 dark:text-emerald-300',
    activeBorder: 'border-emerald-500',
    iconColor: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    id: 'returns',
    bn: 'রিটার্ন',
    en: 'Returns',
    icon: RotateCcw,
    activeBg: 'bg-orange-50 dark:bg-orange-950/50',
    activeText: 'text-orange-700 dark:text-orange-300',
    activeBorder: 'border-orange-500',
    iconColor: 'text-orange-600 dark:text-orange-400',
  },
  {
    id: 'damage-lost',
    bn: 'ড্যামেজ ও লস্ট',
    en: 'Damage & Lost',
    icon: ShieldAlert,
    activeBg: 'bg-rose-50 dark:bg-rose-950/50',
    activeText: 'text-[#BE123C] dark:text-rose-300',
    activeBorder: 'border-rose-500',
    iconColor: 'text-[#BE123C] dark:text-rose-400',
  },
  {
    id: 'reviews',
    bn: 'রিভিউ',
    en: 'Reviews',
    icon: MessageSquareQuote,
    activeBg: 'bg-yellow-50 dark:bg-yellow-950/40',
    activeText: 'text-yellow-800 dark:text-yellow-300',
    activeBorder: 'border-yellow-600',
    iconColor: 'text-yellow-700 dark:text-yellow-400',
  },
];

const VARIANT_PALETTE = [
  '#7C3AED',
  '#0F766E',
  '#4F46E5',
  '#0284C7',
  '#D97706',
  '#059669',
  '#EA580C',
  '#BE123C',
];

function getMovementBadge(type: StockMovementType | undefined, qty: number, isBn: boolean) {
  switch (type) {
    case 'stock_in':
      return {
        label: isBn ? 'স্টক যোগ' : 'Restock',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
      };
    case 'sale_delivery':
    case 'order_reserved':
      return {
        label: isBn ? 'অর্ডার' : 'Order',
        cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
      };
    case 'damage':
      return {
        label: isBn ? 'ড্যামেজ' : 'Damage',
        cls: 'bg-rose-50 text-[#BE123C] border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
      };
    case 'lost':
      return {
        label: isBn ? 'লস্ট' : 'Lost',
        cls: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800',
      };
    case 'return_to_stock':
    case 'order_cancelled_release':
      return {
        label: isBn ? 'রিটার্ন ফেরত' : 'Return Restock',
        cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
      };
    default:
      return {
        label: qty >= 0 ? (isBn ? 'সমন্বয় (+)' : 'Adjustment (+)') : isBn ? 'সমন্বয় (−)' : 'Adjustment (−)',
        cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
      };
  }
}

/* Resilient Large Product Thumbnail with Branded Placeholder */
const PerformanceProductThumb: React.FC<{ product: Product; isBn: boolean }> = ({ product, isBn }) => {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const primaryRaw = useMemo(() => {
    const imgs = Array.isArray(product.images) ? product.images : [];
    const first = imgs.find((u) => typeof u === 'string' && u.trim().length > 0);
    return first ? first.trim() : null;
  }, [product.images]);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!primaryRaw) {
      setResolvedUrl(null);
      return;
    }

    const run = async () => {
      let src = primaryRaw;
      if (src.startsWith('media://')) {
        const sync = getSynchronouslyResolvedMedia(src);
        if (sync && !sync.startsWith('media://')) {
          src = sync;
        } else {
          try {
            const asyncUrl = await resolveOriginalImageMedia(src, product.id);
            if (asyncUrl && !asyncUrl.startsWith('media://')) {
              src = asyncUrl;
            } else {
              if (active) setResolvedUrl(null);
              return;
            }
          } catch {
            if (active) setResolvedUrl(null);
            return;
          }
        }
      }

      if (src.startsWith('data:') || src.startsWith('blob:')) {
        if (active) setResolvedUrl(src);
      } else {
        const fileId = extractGoogleDriveFileId(src);
        const finalUrl = fileId
          ? `https://drive.google.com/thumbnail?id=${fileId}&sz=w300`
          : getOptimizedImageUrl(src, 220);
        if (active) setResolvedUrl(finalUrl);
      }
    };

    run();
    return () => {
      active = false;
    };
  }, [primaryRaw, product.id]);

  if (!resolvedUrl || failed) {
    return (
      <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 flex flex-col items-center justify-center shrink-0 text-[#0F766E] dark:text-teal-400">
        <Package className="w-7 h-7 opacity-75" />
        <span className="text-[10px] font-bold mt-1 tracking-tight text-slate-500 dark:text-slate-400">
          KenaX BD
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={product.banglaName || product.name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover border border-[#EAE0C8] dark:border-slate-700 bg-white shrink-0"
    />
  );
};

export const ProductPerformancePage: React.FC<ProductPerformancePageProps> = ({
  product,
  orders,
  stockLogs,
  reviews,
  customers,
  cartActivities,
  suppliers,
  sourcingLocations = [],
  currentRole,
  currentStaff,
  onBackToProducts,
  onEditProduct,
  onNavigateToOrder,
  onOpenSupplier,
  onAdjustStock,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const [activeTab, setActiveTab] = useState<ProductPerformanceTab>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlPtab = params.get('ptab') as ProductPerformanceTab | null;
      if (urlPtab && TABS.some((t) => t.id === urlPtab)) return urlPtab;
    } catch {}
    const snap = loadNavViewSnapshot(getCurrentNavId());
    if (snap?.ptab && TABS.some((t) => t.id === snap.ptab)) {
      return snap.ptab as ProductPerformanceTab;
    }
    return 'overview';
  });
  const [dateRange, setDateRange] = useState<PerformanceDateRange>(() => {
    const snap = loadNavViewSnapshot(getCurrentNavId());
    if (snap?.pRange && DATE_RANGES.some((d) => d.key === snap.pRange)) {
      return snap.pRange as PerformanceDateRange;
    }
    return '30d';
  });

  // Stock Drawer state (used in Stock Log tab)
  const [stockDrawerOpen, setStockDrawerOpen] = useState(false);
  const [stockDrawerMode, setStockDrawerMode] = useState<StockMovementType>('stock_in');

  // Damage / Lost Modal state (used in Damage & Lost tab)
  const [lossModalMode, setLossModalMode] = useState<'damage' | 'lost' | null>(null);
  const [lossQty, setLossQty] = useState('1');
  const [lossNote, setLossNote] = useState('');
  const [lossOrderId, setLossOrderId] = useState('');
  const [lossVariantId, setLossVariantId] = useState('');
  const [lossSubmitting, setLossSubmitting] = useState(false);
  const [lossError, setLossError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useHistoryModal(stockDrawerOpen, () => setStockDrawerOpen(false), 'product-perf-stock-drawer');
  useHistoryModal(
    Boolean(lossModalMode),
    () => {
      if (!lossSubmitting) setLossModalMode(null);
    },
    'product-perf-loss-modal'
  );

  // Sync sub-tab & date range to current nav snapshot and restore on popstate
  useEffect(() => {
    saveNavViewSnapshot(getCurrentNavId(), { ptab: activeTab, pRange: dateRange });
  }, [activeTab, dateRange]);

  useEffect(() => {
    const onPerfPopState = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('tab') !== 'product-performance') return;
        const urlPtab = params.get('ptab') as ProductPerformanceTab | null;
        if (urlPtab && TABS.some((t) => t.id === urlPtab)) {
          setActiveTab(urlPtab);
        } else {
          const snap = loadNavViewSnapshot(getCurrentNavId());
          if (snap?.ptab && TABS.some((t) => t.id === snap.ptab)) {
            setActiveTab(snap.ptab as ProductPerformanceTab);
          } else {
            setActiveTab('overview');
          }
        }
        const snap = loadNavViewSnapshot(getCurrentNavId());
        if (snap?.pRange && DATE_RANGES.some((d) => d.key === snap.pRange)) {
          setDateRange(snap.pRange as PerformanceDateRange);
        }
      } catch {}
    };
    window.addEventListener('popstate', onPerfPopState);
    return () => window.removeEventListener('popstate', onPerfPopState);
  }, []);

  const handleSelectPerformanceTab = (tabId: ProductPerformanceTab) => {
    setActiveTab(tabId);
    try {
      const nextUrl = buildAdminUrlWithDestination(window.location.href, {
        tab: 'product-performance',
        extraParams: {
          product: product?.id || new URLSearchParams(window.location.search).get('product') || null,
          ptab: tabId,
        },
      });
      replaceNavHistory(nextUrl, {
        routeKey: 'admin:product-performance',
        snapshotPatch: { ptab: tabId, pRange: dateRange },
      });
    } catch {}
  };

  const staffPermissions = currentStaff?.permissions || [];
  const isSuperAdmin = currentRole === 'super_admin';
  const canEditProduct = hasPermission(currentRole, staffPermissions, 'products.edit');
  const canViewSupplierInfo = canViewProductSupplierInfo(currentRole, staffPermissions);
  const canAdjustStock =
    isSuperAdmin ||
    hasPermission(currentRole, staffPermissions, 'inventory.adjust') ||
    hasPermission(currentRole, staffPermissions, 'products.edit');

  const resolvedAssignedSupplier = useMemo(
    () =>
      canViewSupplierInfo
        ? resolveProductAssignedSupplier(product, suppliers, sourcingLocations)
        : {
            supplierId: '',
            supplierName: '',
            supplierProductUrl: '',
            canNavigateToSupplier: false,
          },
    [canViewSupplierInfo, product, suppliers, sourcingLocations]
  );
  const safeProductSourceHref = canViewSupplierInfo
    ? getSafeExternalHref(resolvedAssignedSupplier.supplierProductUrl)
    : '';

  const unifiedSuppliers: UnifiedSupplierOption[] = useMemo(
    () =>
      (suppliers || []).map((s) => ({
        id: s.id,
        name: s.name,
        source: 'supplier',
        phone: s.whatsapp || s.personalPhone,
      })),
    [suppliers]
  );

  const perf = useMemo(() => {
    if (!product) return null;
    return computeProductPerformance({
      product,
      orders,
      stockLogs,
      reviews,
      customers,
      cartActivities,
      dateRange,
      isBn,
    });
  }, [product, orders, stockLogs, reviews, customers, cartActivities, dateRange, isBn]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3200);
  };

  if (!product || !perf) {
    return (
      <div className="bg-[#FFF9EC] dark:bg-slate-950/60 rounded-3xl border border-[#EAE0C8] dark:border-slate-800 p-8 text-center space-y-4">
        <Package className="w-10 h-10 mx-auto text-slate-400" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {isBn ? 'পণ্যটি খুঁজে পাওয়া যায়নি' : 'Product not found'}
        </h2>
        <button
          type="button"
          onClick={onBackToProducts}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isBn ? 'পণ্য তালিকায় ফিরুন' : 'Back to Products'}</span>
        </button>
      </div>
    );
  }

  const displayName = (isBn ? product.banglaName || product.name : product.name || product.banglaName) || '—';
  const isDraft = product.publishStatus === 'draft' || product.status === 'draft';
  const isHidden = product.status === 'hidden' || product.status === 'archived';
  const statusBadge = isDraft
    ? {
        label: isBn ? 'খসড়া' : 'Draft',
        cls: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700',
      }
    : isHidden
    ? {
        label: isBn ? 'লুকানো' : 'Hidden',
        cls: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      }
    : {
        label: isBn ? 'প্রকাশিত' : 'Published',
        cls: 'bg-teal-50 text-[#0F766E] border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800',
      };

  const categoryParts = [
    product.category,
    product.subcategory,
    product.subSubcategory || product.childSubcategory,
  ].filter((c) => typeof c === 'string' && c.trim().length > 0);

  const openLossModal = (mode: 'damage' | 'lost') => {
    setLossModalMode(mode);
    setLossQty('1');
    setLossNote('');
    setLossOrderId('');
    setLossVariantId(
      Array.isArray(product.variants) && product.variants.length > 0 ? product.variants[0].id : ''
    );
    setLossError(null);
  };

  const handleSubmitLossEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lossModalMode) return;
    const qty = Math.round(Number(lossQty));
    if (!Number.isFinite(qty) || qty <= 0) {
      setLossError(isBn ? 'সঠিক সংখ্যা (কমপক্ষে ১) লিখুন।' : 'Enter a valid quantity (at least 1).');
      return;
    }
    const cleanNote = lossNote.trim();
    if (!cleanNote) {
      setLossError(isBn ? 'কারণ বা নোট লিখুন।' : 'Please enter a reason or note.');
      return;
    }

    setLossSubmitting(true);
    setLossError(null);
    try {
      const prevPhysical = perf.physicalStock;
      const newPhysical = Math.max(0, prevPhysical - qty);

      let nextVariants = product.variants;
      let variantChanges: StockAdjustmentPayload['variantChanges'] = undefined;

      if (Array.isArray(product.variants) && product.variants.length > 0 && lossVariantId) {
        const targetVar = product.variants.find((v) => v.id === lossVariantId);
        if (targetVar) {
          const prevVarStock = Math.max(0, Number(targetVar.stock) || 0);
          const nextVarStock = Math.max(0, prevVarStock - qty);
          nextVariants = product.variants.map((v) =>
            v.id === lossVariantId ? { ...v, stock: nextVarStock } : v
          );
          variantChanges = [
            {
              variantId: targetVar.id,
              variantName: targetVar.name,
              previousStock: prevVarStock,
              newStock: nextVarStock,
              changeAmount: -(prevVarStock - nextVarStock),
            },
          ];
        }
      }

      const payload: StockAdjustmentPayload = {
        productId: product.id,
        movementType: lossModalMode,
        previousStock: prevPhysical,
        newStock: nextVariants
          ? nextVariants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
          : newPhysical,
        changeAmount: -qty,
        reason: cleanNote,
        ...(lossOrderId ? { orderId: lossOrderId } : {}),
        ...(lossModalMode === 'damage' ? { damagedDelta: qty } : { lostDelta: qty }),
        ...(nextVariants ? { variants: nextVariants } : {}),
        ...(variantChanges ? { variantChanges } : {}),
      };

      await onAdjustStock(product.id, -qty, cleanNote, payload);
      showToast(
        lossModalMode === 'damage'
          ? isBn
            ? 'ড্যামেজ ও স্টক লগ সফলভাবে সংরক্ষিত হয়েছে'
            : 'Damage record & stock log saved'
          : isBn
          ? 'লস্ট ও স্টক লগ সফলভাবে সংরক্ষিত হয়েছে'
          : 'Lost record & stock log saved'
      );
      setLossModalMode(null);
    } catch {
      setLossError(isBn ? 'সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন।' : 'Failed to save. Please try again.');
    } finally {
      setLossSubmitting(false);
    }
  };

  const activeRangeLabel =
    DATE_RANGES.find((r) => r.key === dateRange)?.[isBn ? 'bn' : 'en'] || '';

  return (
    <div className="bg-[#FFF9EC] dark:bg-slate-950/60 rounded-3xl border border-[#EAE0C8] dark:border-slate-800 p-3 sm:p-5 space-y-4 sm:space-y-5 min-w-0 max-w-full overflow-x-hidden">
      {/* Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 max-w-sm bg-[#0F766E] text-white px-4 py-3 rounded-xl shadow-lg flex items-center gap-2 text-xs sm:text-sm font-semibold no-print"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* ====================================================================
       * ALWAYS-VISIBLE HEADER
       * ================================================================== */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-4 no-print">
        {/* Top Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onBackToProducts}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0F766E] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isBn ? 'পণ্য তালিকায় ফিরুন' : 'Back to Products'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#0F766E] hover:text-[#0F766E] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title={isBn ? 'রিপোর্ট প্রিন্ট / ডাউনলোড' : 'Print / Export Report'}
              aria-label={isBn ? 'রিপোর্ট প্রিন্ট / ডাউনলোড' : 'Print / Export Report'}
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">{isBn ? 'প্রিন্ট রিপোর্ট' : 'Print Report'}</span>
            </button>

            {canEditProduct && (
              <button
                type="button"
                onClick={() => onEditProduct(product)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>{isBn ? 'সম্পাদনা করুন' : 'Edit'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Product Identity + Stat Chips */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <PerformanceProductThumb product={product} isBn={isBn} />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-xl font-bold text-slate-900 dark:text-white leading-snug break-words">
                  {displayName}
                </h1>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold shrink-0 ${statusBadge.cls}`}
                >
                  {statusBadge.label}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                  #{product.sku || product.id}
                </span>
                {categoryParts.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300 break-words">
                      {categoryParts.join(' › ')}
                    </span>
                  </>
                )}
              </div>

              {canViewSupplierInfo &&
                (resolvedAssignedSupplier.supplierName || safeProductSourceHref) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-semibold">
                      <Building2 className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                      <span>{isBn ? 'সাপ্লায়ার:' : 'Supplier:'}</span>
                    </span>
                    {resolvedAssignedSupplier.supplierName ? (
                      resolvedAssignedSupplier.canNavigateToSupplier && onOpenSupplier ? (
                        <button
                          type="button"
                          onClick={() => onOpenSupplier(resolvedAssignedSupplier.supplierId)}
                          className="font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          {resolvedAssignedSupplier.supplierName}
                        </button>
                      ) : (
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          {resolvedAssignedSupplier.supplierName}
                        </span>
                      )
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">
                        {isBn ? 'নির্ধারিত নেই' : 'Not assigned'}
                      </span>
                    )}

                    {safeProductSourceHref && (
                      <a
                        href={safeProductSourceHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E] hover:bg-[#0B5D56] text-white text-[11px] font-bold transition-colors whitespace-nowrap"
                      >
                        <span>{isBn ? 'খুলুন' : 'Open'}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    )}
                  </div>
                )}
            </div>
          </div>

          {/* Key Figures Stat Chips */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:flex lg:flex-wrap items-stretch gap-2.5 shrink-0">
            {/* Selling Price */}
            <div className="px-3.5 py-2.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/70 min-w-[112px]">
              <div className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-400">
                {isBn ? 'বিক্রয় মূল্য' : 'Selling Price'}
              </div>
              <div className="text-base font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {formatPerfTaka(product.price, isBn)}
              </div>
            </div>

            {/* Cost Price (Staff-only / Super Admin) */}
            {isSuperAdmin && (
              <div className="px-3.5 py-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/70 min-w-[112px]">
                <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>{isBn ? 'ক্রয় মূল্য' : 'Cost / pc'}</span>
                </div>
                <div className="text-base font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {perf.unitCostPrice !== null
                    ? formatPerfTaka(perf.unitCostPrice, isBn)
                    : isBn
                    ? 'নেই'
                    : 'Not set'}
                </div>
              </div>
            )}

            {/* Available Stock */}
            <div
              className={`px-3.5 py-2.5 rounded-xl border min-w-[112px] ${
                perf.isOutOfStock
                  ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
                  : perf.isLowStock || perf.isUnverified
                  ? 'bg-amber-50/90 dark:bg-amber-950/30 border-[#F2A007]/70 dark:border-amber-700'
                  : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/70'
              }`}
            >
              <div
                className={`text-[11px] font-semibold flex items-center gap-1 ${
                  perf.isOutOfStock
                    ? 'text-[#BE123C] dark:text-rose-300'
                    : perf.isLowStock || perf.isUnverified
                    ? 'text-amber-800 dark:text-amber-300'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {(perf.isOutOfStock || perf.isLowStock || perf.isUnverified) && (
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                )}
                <span>{isBn ? 'ব্যবহারযোগ্য স্টক' : 'Available Stock'}</span>
              </div>
              <div className="text-base font-bold text-slate-900 dark:text-white tabular-nums mt-0.5 flex items-baseline gap-1.5">
                <span>{formatPerfNumber(perf.availableStock, isBn)}</span>
                {perf.isUnverified && (
                  <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300">
                    ({isBn ? 'অযাচাইকৃত' : 'Unverified'})
                  </span>
                )}
              </div>
            </div>

            {/* Total Sold Units */}
            <div className="px-3.5 py-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/70 min-w-[112px]">
              <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                {isBn ? 'মোট বিক্রিত' : 'Total Sold'}
              </div>
              <div className="text-base font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {formatPerfNumber(perf.totalSoldUnitsAllTime, isBn)} {isBn ? 'টি' : 'pcs'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
       * DATE-RANGE FILTER BAR + 9 SCROLLABLE TABS
       * ================================================================== */}
      <div className="space-y-3 no-print">
        {/* Date-Range Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 overflow-x-auto max-w-full">
            {DATE_RANGES.map((r) => {
              const isActive = dateRange === r.key;
              return (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => setDateRange(r.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-[#FFF9EC] dark:hover:bg-slate-800'
                  }`}
                >
                  {isBn ? r.bn : r.en}
                </button>
              );
            })}
          </div>
        </div>

        {/* 9 Tabs Strip (Scrollable on Mobile, Distinct Soft Accents & Unique Icons) */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-1.5 overflow-x-auto">
          <div className="flex items-center gap-1.5 min-w-max" role="tablist">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              let badgeCount: number | null = null;
              if (tab.id === 'orders' && perf.totalOrdersInRange > 0) badgeCount = perf.totalOrdersInRange;
              if (tab.id === 'variants' && perf.variantRows.length > 0) badgeCount = perf.variantRows.length;
              if (tab.id === 'returns' && perf.returnedOrders.length > 0) badgeCount = perf.returnedOrders.length;
              if (tab.id === 'damage-lost' && perf.totalDamagedUnits + perf.totalLostUnits > 0) {
                badgeCount = perf.totalDamagedUnits + perf.totalLostUnits;
              }
              if (tab.id === 'reviews' && perf.reviewCount > 0) badgeCount = perf.reviewCount;

              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectPerformanceTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? `${tab.activeBg} ${tab.activeText} ${tab.activeBorder}`
                      : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-[#FFF9EC] dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? tab.activeText : tab.iconColor}`} />
                  <span>{isBn ? tab.bn : tab.en}</span>
                  {badgeCount !== null && (
                    <span className="text-[10px] font-bold tabular-nums opacity-80">
                      ({formatPerfNumber(badgeCount, isBn)})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ====================================================================
       * TAB 1: ওভারভিউ (OVERVIEW)
       * ================================================================== */}
      {activeTab === 'overview' && (
        <div className="space-y-4 no-print">
          {/* Row 1: Orders Graph + Order Status Donut */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>{isBn ? 'সময় অনুযায়ী অর্ডার' : 'Orders Over Time'}</span>
                </h2>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                  {activeRangeLabel}
                </span>
              </div>
              <OrdersTrendGraph data={perf.ordersOverTime} isBn={isBn} />
            </div>

            <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white mb-4">
                {isBn ? 'অর্ডার স্ট্যাটাস অনুপাত' : 'Order Status Share'}
              </h2>
              <SoftDonutChart
                slices={[
                  { id: 'delivered', label: isBn ? 'ডেলিভার্ড' : 'Delivered', value: perf.statusCounts.delivered, color: '#0F766E' },
                  { id: 'in_progress', label: isBn ? 'চলমান' : 'In Progress', value: perf.statusCounts.inProgress, color: '#0284C7' },
                  { id: 'cancelled', label: isBn ? 'বাতিল' : 'Cancelled', value: perf.statusCounts.cancelled, color: '#E11D48' },
                  { id: 'returned', label: isBn ? 'রিটার্ন' : 'Returned', value: perf.statusCounts.returned, color: '#EA580C' },
                ]}
                centerLabel={isBn ? 'মোট অর্ডার' : 'Total Orders'}
                isBn={isBn}
                emptyText={isBn ? 'এই সময়ে কোনো অর্ডার নেই' : 'No orders in this period'}
              />
            </div>
          </div>

          {/* Row 2: Financial Margin + Stock Summary + Rating Chip */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Financial Margin Card */}
            <div className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  {isBn ? 'আর্থিক ও মার্জিন সারসংক্ষেপ' : 'Financial & Margin Summary'}
                </h2>
                {isSuperAdmin && perf.marginPercent !== null && (
                  <span
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums ${
                      perf.marginPercent >= 0
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'bg-rose-50 text-[#BE123C] dark:bg-rose-950/40 dark:text-rose-300'
                    }`}
                  >
                    {isBn ? 'মার্জিন' : 'Margin'} {formatPerfDecimal(perf.marginPercent, 1, isBn)}%
                  </span>
                )}
              </div>

              {perf.deliveredUnitsInRange === 0 ? (
                <div className="py-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {isBn ? 'এই সময়ে কোনো ডেলিভার্ড বিক্রি নেই' : 'No delivered sales in this period'}
                </div>
              ) : (
                <>
                  <div className={`grid gap-3 ${isSuperAdmin ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    <div className="p-3 rounded-xl bg-teal-50/60 dark:bg-teal-950/20 border border-teal-200/70 dark:border-teal-900">
                      <div className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-400">
                        {isBn ? 'আয় (ডেলিভার্ড)' : 'Revenue'}
                      </div>
                      <div className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                        {formatPerfTaka(perf.deliveredRevenue, isBn)}
                      </div>
                    </div>

                    {isSuperAdmin ? (
                      <>
                        <div className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900">
                          <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                            {isBn ? 'মোট খরচ' : 'Total Cost'}
                          </div>
                          <div className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                            {perf.deliveredCost !== null
                              ? formatPerfTaka(perf.deliveredCost, isBn)
                              : isBn
                              ? 'নেই'
                              : 'N/A'}
                          </div>
                        </div>

                        <div
                          className={`p-3 rounded-xl border ${
                            perf.grossMargin !== null && perf.grossMargin < 0
                              ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900'
                              : 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900'
                          }`}
                        >
                          <div
                            className={`text-[11px] font-semibold ${
                              perf.grossMargin !== null && perf.grossMargin < 0
                                ? 'text-[#BE123C] dark:text-rose-300'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {isBn ? 'গ্রস লাভ' : 'Gross Margin'}
                          </div>
                          <div className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                            {perf.grossMargin !== null
                              ? formatPerfTaka(perf.grossMargin, isBn)
                              : isBn
                              ? 'নেই'
                              : 'N/A'}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="p-3 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200/70 dark:border-indigo-900">
                        <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                          {isBn ? 'ডেলিভার্ড পিস' : 'Delivered Units'}
                        </div>
                        <div className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                          {formatPerfNumber(perf.deliveredUnitsInRange, isBn)} {isBn ? 'টি' : 'pcs'}
                        </div>
                      </div>
                    )}
                  </div>

                  {isSuperAdmin && perf.deliveredCost !== null && perf.grossMargin !== null && (
                    <HorizontalMetricBars
                      items={[
                        {
                          id: 'rev',
                          label: isBn ? 'বিক্রয় আয়' : 'Revenue',
                          value: perf.deliveredRevenue,
                          displayValue: formatPerfTaka(perf.deliveredRevenue, isBn),
                          color: '#0F766E',
                        },
                        {
                          id: 'cost',
                          label: isBn ? 'পণ্য খরচ' : 'Cost',
                          value: perf.deliveredCost,
                          displayValue: formatPerfTaka(perf.deliveredCost, isBn),
                          color: '#D97706',
                        },
                        {
                          id: 'margin',
                          label: isBn ? 'গ্রস মার্জিন' : 'Gross Margin',
                          value: Math.max(0, perf.grossMargin),
                          displayValue: formatPerfTaka(perf.grossMargin, isBn),
                          color: perf.grossMargin < 0 ? '#BE123C' : '#059669',
                        },
                      ]}
                      maxOverride={Math.max(perf.deliveredRevenue, perf.deliveredCost, 1)}
                    />
                  )}
                </>
              )}
            </div>

            {/* Stock Action Summary + Rating Chip */}
            <div className="lg:col-span-6 flex flex-col gap-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-4 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                    {isBn ? 'স্টক অবস্থা' : 'Inventory Summary'}
                  </h2>
                  {perf.estimatedDaysToStockOut !== null && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-[#F2A007]/50 text-xs font-bold text-amber-900 dark:text-amber-300 tabular-nums">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {isBn
                          ? `আনুমানিক ~${formatPerfNumber(perf.estimatedDaysToStockOut, true)} দিন চলবে`
                          : `~${perf.estimatedDaysToStockOut} days left`}
                      </span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      {isBn ? 'বর্তমান স্টক' : 'Physical'}
                    </div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {formatPerfNumber(perf.physicalStock, isBn)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800">
                    <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                      {isBn ? 'অর্ডারে রিজার্ভড' : 'Reserved'}
                    </div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {formatPerfNumber(perf.reservedStock, isBn)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800">
                    <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      {isBn ? 'ব্যবহারযোগ্য' : 'Available'}
                    </div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {formatPerfNumber(perf.availableStock, isBn)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Rating Summary Chip (tapping opens Reviews tab) */}
              <button
                type="button"
                onClick={() => setActiveTab('reviews')}
                className="w-full text-left bg-white dark:bg-slate-900 hover:border-[#F2A007] rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 flex items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-yellow-50 dark:bg-yellow-950/40 border border-yellow-200 dark:border-yellow-800 flex items-center justify-center shrink-0">
                    <Star className="w-5 h-5 text-[#F2A007] fill-[#F2A007]" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {isBn ? 'গ্রাহক রেটিং ও রিভিউ' : 'Customer Rating'}
                    </div>
                    <div className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                      {perf.averageRating !== null
                        ? `${formatPerfDecimal(perf.averageRating, 1, isBn)} / ${isBn ? '৫' : '5'} · ${formatPerfNumber(perf.reviewCount, isBn)} ${isBn ? 'টি রিভিউ' : 'reviews'}`
                        : isBn
                        ? 'এখনো কোনো রিভিউ নেই'
                        : 'No reviews yet'}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-bold text-[#0F766E] dark:text-teal-400 shrink-0">
                  {isBn ? 'রিভিউ দেখুন →' : 'View →'}
                </span>
              </button>
            </div>
          </div>

          {/* Compact Return Report Strip (Labels & Numbers Only) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-orange-600 shrink-0" />
                <span>{isBn ? 'রিটার্ন রিপোর্ট' : 'Return Report'}</span>
              </h2>
              <button
                type="button"
                onClick={() => handleSelectPerformanceTab('returns')}
                className="text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
              >
                {isBn ? 'বিস্তারিত দেখুন →' : 'View details →'}
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800">
                <div className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-300">
                  {isBn ? 'মোট বিক্রি' : 'Total Delivered'}
                </div>
                <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {formatPerfNumber(perf.totalSoldUnitsAllTime, isBn)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-orange-50/70 dark:bg-orange-950/30 border border-orange-200/80 dark:border-orange-800">
                <div className="text-[11px] font-semibold text-orange-700 dark:text-orange-300">
                  {isBn ? 'রিটার্ন এসেছে' : 'Returned'}
                </div>
                <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {formatPerfNumber(perf.returnedUnitsTotal, isBn)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800">
                <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                  {isBn ? 'রিটার্ন রেট' : 'Return Rate'}
                </div>
                <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {perf.returnRatePct === 0
                    ? isBn
                      ? '০%'
                      : '0%'
                    : `${formatPerfDecimal(perf.returnRatePct, 1, isBn)}%`}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-800">
                <div className="text-[11px] font-semibold text-[#BE123C] dark:text-rose-300">
                  {isBn ? 'ড্যামেজ' : 'Damaged'}
                </div>
                <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {formatPerfNumber(perf.totalDamagedUnits, isBn)}
                </div>
              </div>
            </div>
          </div>

          {/* Row 3: Recent Orders (~10 latest) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#EAE0C8] dark:border-slate-800 flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {isBn ? 'সাম্প্রতিক অর্ডার' : 'Recent Orders'}
              </h2>
              {perf.totalOrdersInRange > 10 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('orders')}
                  className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  {isBn ? 'সব অর্ডার দেখুন →' : 'View all →'}
                </button>
              )}
            </div>

            {perf.recentOrders.length === 0 ? (
              <div className="py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isBn ? 'এই সময়ে এই পণ্যের কোনো অর্ডার নেই' : 'No orders for this product in this period'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-600 dark:text-slate-300">
                      <th className="py-2.5 px-4 font-bold">{isBn ? 'অর্ডার আইডি' : 'Order ID'}</th>
                      <th className="py-2.5 px-3 font-bold">{isBn ? 'তারিখ' : 'Date'}</th>
                      <th className="py-2.5 px-3 font-bold">{isBn ? 'গ্রাহক' : 'Customer'}</th>
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'পরিমাণ' : 'Qty'}</th>
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'মূল্য' : 'Amount'}</th>
                      <th className="py-2.5 px-4 font-bold text-right">{isBn ? 'স্ট্যাটাস' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                    {perf.recentOrders.map((row) => {
                      const st = getStatusLabelAndTone(row.order.orderStatus, isBn);
                      return (
                        <tr key={row.orderId} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onNavigateToOrder(row.orderId)}
                              className="font-mono font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                            >
                              #{row.orderId}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                            {formatPerfDate(row.createdAt, isBn)}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white max-w-[180px] truncate">
                            {row.customerName}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatPerfNumber(row.quantity, isBn)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                            {formatPerfTaka(row.lineAmount, isBn)}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <span className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-bold ${st.bg} ${st.text} ${st.border}`}>
                              {st.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
       * TAB 2: অর্ডার (ORDERS + CUSTOMERS)
       * ================================================================== */}
      {activeTab === 'orders' && (
        <div className="space-y-4 no-print">
          {/* Header Figures */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-indigo-200/80 dark:border-indigo-900 p-4">
              <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                {isBn ? 'মোট অর্ডার সংখ্যা' : 'Total Times Ordered'}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {formatPerfNumber(perf.totalOrdersInRange, isBn)}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-teal-200/80 dark:border-teal-900 p-4">
              <div className="text-xs font-semibold text-[#0F766E] dark:text-teal-300">
                {isBn ? 'মোট পিস অর্ডার' : 'Total Units Ordered'}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {formatPerfNumber(perf.totalUnitsInRange, isBn)}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200/80 dark:border-emerald-900 p-4">
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                {isBn ? 'ডেলিভার্ড অর্ডার' : 'Delivered Orders'}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {formatPerfNumber(perf.statusCounts.delivered, isBn)}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-sky-200/80 dark:border-sky-900 p-4">
              <div className="text-xs font-semibold text-sky-700 dark:text-sky-300">
                {isBn ? 'মোট গ্রাহক' : 'Unique Customers'}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {formatPerfNumber(perf.customers.length, isBn)}
              </div>
            </div>
          </div>

          {/* Complete Orders Table */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#EAE0C8] dark:border-slate-800 flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-indigo-600" />
                <span>{isBn ? 'অর্ডার তালিকা' : 'Order List'}</span>
              </h2>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {activeRangeLabel}
              </span>
            </div>

            {perf.rangeOrderLines.length === 0 ? (
              <div className="py-12 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isBn ? 'এই সময়ে কোনো অর্ডার পাওয়া যায়নি' : 'No orders found for this period'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-indigo-50/60 dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      <th className="py-2.5 px-4 font-bold">{isBn ? 'অর্ডার আইডি' : 'Order ID'}</th>
                      <th className="py-2.5 px-3 font-bold">{isBn ? 'তারিখ' : 'Date'}</th>
                      <th className="py-2.5 px-3 font-bold">{isBn ? 'গ্রাহক' : 'Customer'}</th>
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'পিস' : 'Qty'}</th>
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'মোট টাকা' : 'Amount'}</th>
                      <th className="py-2.5 px-4 font-bold text-right">{isBn ? 'স্ট্যাটাস' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                    {perf.rangeOrderLines.map((row) => {
                      const st = getStatusLabelAndTone(row.order.orderStatus, isBn);
                      return (
                        <tr key={row.orderId} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onNavigateToOrder(row.orderId)}
                              className="font-mono font-bold text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer"
                            >
                              #{row.orderId}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                            {formatPerfDate(row.createdAt, isBn)}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white max-w-[200px] truncate">
                            {row.customerName}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatPerfNumber(row.quantity, isBn)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                            {formatPerfTaka(row.lineAmount, isBn)}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <span className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-bold ${st.bg} ${st.text} ${st.border}`}>
                              {st.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Customers Section inside Orders Tab */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#EAE0C8] dark:border-slate-800 flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-[#0F766E]" />
                <span>{isBn ? 'যারা এই পণ্য অর্ডার করেছেন' : 'Customers Who Ordered'}</span>
              </h2>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                {formatPerfNumber(perf.customers.length, isBn)} {isBn ? 'জন' : 'customers'}
              </span>
            </div>

            {perf.customers.length === 0 ? (
              <div className="py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isBn ? 'কোনো গ্রাহকের তথ্য নেই' : 'No customer records in this period'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-teal-50/50 dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      <th className="py-2.5 px-4 font-bold">{isBn ? 'গ্রাহকের নাম' : 'Customer'}</th>
                      <th className="py-2.5 px-3 font-bold">{isBn ? 'ফোন' : 'Phone'}</th>
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'অর্ডার সংখ্যা' : 'Orders'}</th>
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'মোট পিস' : 'Units'}</th>
                      <th className="py-2.5 px-4 font-bold text-right">{isBn ? 'মোট ব্যয়' : 'Total Spent'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                    {perf.customers.map((c) => (
                      <tr key={c.key} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white max-w-[200px] truncate">
                          {c.customerName}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {c.maskedPhone}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-white tabular-nums">
                          {formatPerfNumber(c.ordersCount, isBn)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                          {formatPerfNumber(c.totalUnits, isBn)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-bold text-[#0F766E] dark:text-teal-400 tabular-nums whitespace-nowrap">
                          {formatPerfTaka(c.totalSpent, isBn)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
       * TAB 3: ভ্যারিয়েন্ট (VARIANTS)
       * ================================================================== */}
      {activeTab === 'variants' && (
        <div className="space-y-4 no-print">
          {!perf.hasVariants ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 py-14 px-6 text-center space-y-2">
              <SlidersHorizontal className="w-9 h-9 mx-auto text-violet-400" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {isBn ? 'এই পণ্যের কোনো ভ্যারিয়েন্ট নেই' : 'This product has no variants'}
              </p>
            </div>
          ) : (
            <>
              {perf.variantRows.some((v) => v.unitsSold > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white mb-4">
                      {isBn ? 'ভ্যারিয়েন্ট অনুযায়ী বিক্রয় অনুপাত' : 'Sales Share by Variant'}
                    </h2>
                    <SoftDonutChart
                      slices={perf.variantRows.map((v, idx) => ({
                        id: v.id,
                        label: v.name,
                        value: v.unitsSold,
                        color: VARIANT_PALETTE[idx % VARIANT_PALETTE.length],
                      }))}
                      centerLabel={isBn ? 'বিক্রিত পিস' : 'Units Sold'}
                      isBn={isBn}
                      emptyText={isBn ? 'এখনো কোনো ভ্যারিয়েন্ট বিক্রি হয়নি' : 'No variant sales yet'}
                    />
                  </div>

                  <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white mb-4">
                      {isBn ? 'ভ্যারিয়েন্ট বিক্রয় তুলনা' : 'Variant Units Sold'}
                    </h2>
                    <HorizontalMetricBars
                      items={perf.variantRows.map((v, idx) => ({
                        id: v.id,
                        label: v.name,
                        value: v.unitsSold,
                        displayValue: `${formatPerfNumber(v.unitsSold, isBn)} ${isBn ? 'টি' : 'pcs'}`,
                        color: VARIANT_PALETTE[idx % VARIANT_PALETTE.length],
                      }))}
                    />
                  </div>
                </div>
              )}

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-[#EAE0C8] dark:border-slate-800 flex items-center justify-between">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-violet-600" />
                    <span>{isBn ? 'ভ্যারিয়েন্ট তালিকা' : 'Variants Breakdown'}</span>
                  </h2>
                  <span className="text-xs font-bold text-violet-700 dark:text-violet-300 tabular-nums">
                    {formatPerfNumber(perf.variantRows.length, isBn)} {isBn ? 'টি' : 'variants'}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-violet-50/60 dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300">
                        <th className="py-2.5 px-4 font-bold">{isBn ? 'ভ্যারিয়েন্ট' : 'Variant'}</th>
                        <th className="py-2.5 px-3 font-bold">{isBn ? 'বৈশিষ্ট্য' : 'Attributes'}</th>
                        <th className="py-2.5 px-3 font-bold">SKU</th>
                        <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'স্টক' : 'Stock'}</th>
                        <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'বিক্রিত পিস' : 'Units Sold'}</th>
                        <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'রিটার্ন' : 'Returns'}</th>
                        <th className="py-2.5 px-4 font-bold text-right">{isBn ? 'রিটার্ন রেট' : 'Return Rate'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                      {perf.variantRows.map((v) => {
                        const attrEntries = v.attributes && Object.keys(v.attributes).length > 0
                          ? Object.entries(v.attributes)
                          : [
                              ...(v.size && v.size !== '—' ? [[isBn ? 'সাইজ' : 'Size', v.size]] : []),
                              ...(v.color && v.color !== '—' ? [[isBn ? 'রং' : 'Color', v.color]] : []),
                            ];
                        return (
                          <tr key={v.id} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">{v.name}</td>
                            <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                              {attrEntries.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {attrEntries.map(([k, val]) => (
                                    <span
                                      key={k}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold"
                                    >
                                      <span className="text-slate-400">{k}:</span>
                                      <span>{val}</span>
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {v.sku}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                              {v.stock !== null ? (
                                <span
                                  className={
                                    v.stock <= 0
                                      ? 'text-[#BE123C]'
                                      : v.stock <= perf.lowStockThreshold
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                  }
                                >
                                  {formatPerfNumber(v.stock, isBn)}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-violet-700 dark:text-violet-300 tabular-nums">
                              {formatPerfNumber(v.unitsSold, isBn)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-orange-700 dark:text-orange-300 tabular-nums">
                              {formatPerfNumber(v.returnedUnits, isBn)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                              {v.returnRatePct === 0
                                ? isBn
                                  ? '০%'
                                  : '0%'
                                : `${formatPerfDecimal(v.returnRatePct, 1, isBn)}%`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ====================================================================
       * TAB 4: ল্যান্ডিং পেজ (LANDING PAGE — SEPARATE TAB)
       * ================================================================== */}
      {activeTab === 'landing-page' && (
        <div className="space-y-4 no-print">
          {!perf.landingPage.configured ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 py-14 px-6 text-center space-y-2">
              <Globe className="w-9 h-9 mx-auto text-sky-400" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {isBn ? 'এই পণ্যের কোনো ল্যান্ডিং পেজ নেই' : 'No landing page for this product'}
              </p>
            </div>
          ) : (
            <>
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Globe className="w-4 h-4 text-sky-600 shrink-0" />
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                      {perf.landingPage.headline}
                    </h2>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-md border text-[11px] font-bold ${
                      perf.landingPage.enabled
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                        : 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {perf.landingPage.enabled
                      ? isBn
                        ? 'সক্রিয়'
                        : 'Active'
                      : isBn
                      ? 'নিষ্ক্রিয়'
                      : 'Inactive'}
                  </span>
                </div>

                <div className="text-xs font-mono text-sky-700 dark:text-sky-400 break-all">
                  /lp/{perf.landingPage.slug}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800">
                    <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                      {isBn ? 'ভিজিট' : 'Visits'}
                    </div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                      {perf.landingPage.visits !== null
                        ? formatPerfNumber(perf.landingPage.visits, isBn)
                        : isBn
                        ? 'ট্র্যাক করা নেই'
                        : 'Not tracked'}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800">
                    <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                      {isBn ? 'অর্ডার' : 'Orders'}
                    </div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                      {formatPerfNumber(perf.landingPage.orders, isBn)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800">
                    <div className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-300">
                      {isBn ? 'কনভার্সন হার' : 'Conversion Rate'}
                    </div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                      {perf.landingPage.conversionRate !== null
                        ? `${formatPerfDecimal(perf.landingPage.conversionRate, 1, isBn)}%`
                        : '—'}
                    </div>
                  </div>
                </div>
              </div>

              {perf.landingPage.attributedOrders.length > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
                  <div className="px-4 sm:px-5 py-3.5 border-b border-[#EAE0C8] dark:border-slate-800">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {isBn ? 'ল্যান্ডিং পেজ থেকে প্রাপ্ত অর্ডার' : 'Landing Page Orders'}
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-sky-50/60 dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300">
                          <th className="py-2.5 px-4 font-bold">{isBn ? 'অর্ডার আইডি' : 'Order ID'}</th>
                          <th className="py-2.5 px-3 font-bold">{isBn ? 'তারিখ' : 'Date'}</th>
                          <th className="py-2.5 px-3 font-bold">{isBn ? 'গ্রাহক' : 'Customer'}</th>
                          <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'মূল্য' : 'Amount'}</th>
                          <th className="py-2.5 px-4 font-bold text-right">{isBn ? 'স্ট্যাটাস' : 'Status'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                        {perf.landingPage.attributedOrders.map((row) => {
                          const st = getStatusLabelAndTone(row.order.orderStatus, isBn);
                          return (
                            <tr key={row.orderId} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                              <td className="py-2.5 px-4 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => onNavigateToOrder(row.orderId)}
                                  className="font-mono font-bold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
                                >
                                  #{row.orderId}
                                </button>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                                {formatPerfDate(row.createdAt, isBn)}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                                {row.customerName}
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                                {formatPerfTaka(row.lineAmount, isBn)}
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                <span className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-bold ${st.bg} ${st.text} ${st.border}`}>
                                  {st.label}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ====================================================================
       * TAB 5: ট্র্যাফিক ও ফানেল (TRAFFIC & FUNNEL — SEPARATE TAB)
       * ================================================================== */}
      {activeTab === 'traffic-funnel' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 no-print">
          {/* Engagement Funnel */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Filter className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{isBn ? 'এনগেজমেন্ট ফানেল' : 'Engagement Funnel'}</span>
              </h2>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {activeRangeLabel}
              </span>
            </div>

            {perf.trafficFunnel.wishlistCount === 0 &&
            perf.trafficFunnel.cartSessionsCount === 0 &&
            perf.trafficFunnel.checkoutCount === 0 &&
            perf.trafficFunnel.ordersCount === 0 ? (
              <div className="py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isBn ? 'এই সময়ে কোনো ফানেল ডেটা পাওয়া যায়নি' : 'No funnel activity recorded in this period'}
              </div>
            ) : (
              <HorizontalMetricBars
                items={[
                  {
                    id: 'views',
                    label: isBn ? 'পণ্য দেখা (ভিউ)' : 'Product Views',
                    value: 0,
                    displayValue: isBn ? 'ট্র্যাক করা নেই' : 'Not tracked',
                    color: '#94A3B8',
                    muted: true,
                  },
                  {
                    id: 'wishlist',
                    label: isBn ? 'উইশলিস্ট' : 'Wishlist',
                    value: perf.trafficFunnel.wishlistCount,
                    displayValue: formatPerfNumber(perf.trafficFunnel.wishlistCount, isBn),
                    color: '#D97706',
                  },
                  {
                    id: 'cart',
                    label: isBn ? 'কার্টে যোগ' : 'Cart Sessions',
                    value: perf.trafficFunnel.cartSessionsCount,
                    displayValue: `${formatPerfNumber(perf.trafficFunnel.cartSessionsCount, isBn)} (${formatPerfNumber(perf.trafficFunnel.cartUnitsCount, isBn)} ${isBn ? 'পিস' : 'pcs'})`,
                    color: '#0284C7',
                  },
                  {
                    id: 'checkout',
                    label: isBn ? 'চেকআউট শুরু' : 'Checkout Started',
                    value: perf.trafficFunnel.checkoutCount,
                    displayValue: formatPerfNumber(perf.trafficFunnel.checkoutCount, isBn),
                    color: '#4F46E5',
                  },
                  {
                    id: 'orders',
                    label: isBn ? 'নিশ্চিত অর্ডার' : 'Orders Placed',
                    value: perf.trafficFunnel.ordersCount,
                    displayValue: formatPerfNumber(perf.trafficFunnel.ordersCount, isBn),
                    color: '#0F766E',
                  },
                ]}
              />
            )}
          </div>

          {/* Traffic Sources */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              {isBn ? 'ট্র্যাফিক সোর্স' : 'Traffic Sources'}
            </h2>
            <SoftDonutChart
              slices={perf.trafficFunnel.trafficSources.map((s) => ({
                id: s.channel,
                label: s.channel,
                value: s.orders,
                color: s.color,
              }))}
              centerLabel={isBn ? 'অর্ডার উৎস' : 'Sources'}
              isBn={isBn}
              emptyText={isBn ? 'এই সময়ে কোনো ট্র্যাফিক সোর্স ডেটা নেই' : 'No traffic source records yet'}
            />
          </div>
        </div>
      )}

      {/* ====================================================================
       * TAB 6: স্টক লগ (STOCK LOG + RESTOCK / ADJUSTMENT)
       * ================================================================== */}
      {activeTab === 'stock-log' && (
        <div className="space-y-4 no-print">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#EAE0C8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Warehouse className="w-4 h-4 text-emerald-600" />
                <span>{isBn ? 'স্টক পরিবর্তনের ইতিহাস' : 'Stock Movement History'}</span>
              </h2>

              {canAdjustStock && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStockDrawerMode('stock_in');
                      setStockDrawerOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isBn ? 'স্টক যোগ করুন' : 'Restock'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStockDrawerMode('verification_correction');
                      setStockDrawerOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0F766E] text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>{isBn ? 'স্টক সমন্বয়' : 'Adjust Stock'}</span>
                  </button>
                </div>
              )}
            </div>

            {perf.stockLogs.length === 0 ? (
              <div className="py-12 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isBn ? 'এই পণ্যের কোনো স্টক লগ নেই' : 'No stock movement logs yet'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-emerald-50/60 dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      <th className="py-2.5 px-4 font-bold">{isBn ? 'তারিখ ও সময়' : 'Date & Time'}</th>
                      <th className="py-2.5 px-3 font-bold">{isBn ? 'ধরন' : 'Type'}</th>
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'পরিবর্তন' : 'Change'}</th>
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'আগে → পরে' : 'Before → After'}</th>
                      <th className="py-2.5 px-3 font-bold">{isBn ? 'কারণ / নোট' : 'Reason'}</th>
                      <th className="py-2.5 px-4 font-bold">{isBn ? 'সম্পাদনকারী' : 'By'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                    {perf.stockLogs.map((log) => {
                      const badge = getMovementBadge(log.movementType, log.quantityChanged, isBn);
                      const isPositive = log.quantityChanged > 0;
                      return (
                        <tr key={log.id} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                            {formatPerfDateTime(log.timestamp, isBn)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-bold ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap ${
                              isPositive
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : log.quantityChanged < 0
                                ? 'text-[#BE123C] dark:text-rose-400'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {isPositive ? '+' : log.quantityChanged < 0 ? '−' : ''}
                            {formatPerfNumber(Math.abs(log.quantityChanged), isBn)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-200">
                            {formatPerfNumber(log.previousStock, isBn)} →{' '}
                            <strong className="font-bold text-slate-900 dark:text-white">
                              {formatPerfNumber(log.newStock, isBn)}
                            </strong>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 max-w-[260px] break-words">
                            <span>{log.reason || '—'}</span>
                            {log.orderId && (
                              <button
                                type="button"
                                onClick={() => onNavigateToOrder(log.orderId!)}
                                className="ml-1.5 font-mono text-[11px] font-bold text-[#0F766E] hover:underline cursor-pointer"
                              >
                                #{log.orderId}
                              </button>
                            )}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap font-semibold text-slate-700 dark:text-slate-200">
                            {log.staffName || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
       * TAB 7: রিটার্ন (RETURNS — SEPARATE FROM CANCELLED)
       * ================================================================== */}
      {activeTab === 'returns' && (
        <div className="space-y-4 no-print">
          {/* Per-Product Return Report Metrics (Labels & Numbers Only) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4">
              <div className="text-xs font-semibold text-[#0F766E] dark:text-teal-300">
                {isBn ? 'মোট বিক্রি' : 'Total Delivered'}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {formatPerfNumber(perf.totalSoldUnitsAllTime, isBn)}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4">
              <div className="text-xs font-semibold text-orange-700 dark:text-orange-300">
                {isBn ? 'রিটার্ন এসেছে' : 'Returned'}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {formatPerfNumber(perf.returnedUnitsTotal, isBn)}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4">
              <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                {isBn ? 'রিটার্ন রেট' : 'Return Rate'}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {perf.returnRatePct === 0
                  ? isBn
                    ? '০%'
                    : '0%'
                  : `${formatPerfDecimal(perf.returnRatePct, 1, isBn)}%`}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4">
              <div className="text-xs font-semibold text-[#BE123C] dark:text-rose-300">
                {isBn ? 'ড্যামেজ' : 'Damaged'}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {formatPerfNumber(perf.totalDamagedUnits, isBn)}
              </div>
            </div>
          </div>

          {/* Variant-level Return Share (when variants exist) */}
          {perf.hasVariants && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#EAE0C8] dark:border-slate-800">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  {isBn ? 'ভ্যারিয়েন্ট অনুযায়ী রিটার্ন' : 'Returns by Variant'}
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      <th className="py-2.5 px-4 font-bold">{isBn ? 'ভ্যারিয়েন্ট' : 'Variant'}</th>
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'মোট বিক্রি' : 'Delivered'}</th>
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'রিটার্ন এসেছে' : 'Returned'}</th>
                      <th className="py-2.5 px-4 font-bold text-right">{isBn ? 'রিটার্ন রেট' : 'Return Rate'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                    {perf.variantRows.map((v) => (
                      <tr key={`ret-var-${v.id}`} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">{v.name}</td>
                        <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                          {formatPerfNumber(v.deliveredUnits, isBn)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-orange-700 dark:text-orange-300 tabular-nums">
                          {formatPerfNumber(v.returnedUnits, isBn)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-bold tabular-nums">
                          {v.returnRatePct === 0
                            ? isBn
                              ? '০%'
                              : '0%'
                            : `${formatPerfDecimal(v.returnRatePct, 1, isBn)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Returned Orders Section (Return History) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#EAE0C8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-orange-600" />
                <span>{isBn ? 'রিটার্ন ইতিহাস' : 'Return History'}</span>
              </h2>
              <div className="flex items-center gap-3 text-xs font-bold tabular-nums">
                <span className="text-orange-700 dark:text-orange-300">
                  {formatPerfNumber(perf.returnedOrders.length, isBn)} {isBn ? 'টি অর্ডার' : 'orders'}
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-800 dark:text-slate-200">
                  {formatPerfNumber(perf.returnedUnitsTotal, isBn)} {isBn ? 'পিস' : 'pcs'}
                </span>
              </div>
            </div>

            {perf.returnedOrders.length === 0 ? (
              <div className="py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isBn ? 'এই পণ্যের কোনো রিটার্ন নেই' : 'No returned orders for this product'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-orange-50/60 dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      <th className="py-2.5 px-4 font-bold">{isBn ? 'তারিখ' : 'Date'}</th>
                      <th className="py-2.5 px-3 font-bold">{isBn ? 'অর্ডার আইডি' : 'Order ID'}</th>
                      {perf.hasVariants && (
                        <th className="py-2.5 px-3 font-bold">{isBn ? 'ভ্যারিয়েন্ট' : 'Variant'}</th>
                      )}
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'পরিমাণ' : 'Qty'}</th>
                      <th className="py-2.5 px-3 font-bold">{isBn ? 'কারণ' : 'Reason'}</th>
                      <th className="py-2.5 px-4 font-bold text-right">{isBn ? 'অবস্থা' : 'State'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                    {perf.returnedOrders.map((row) => {
                      const disp = row.order.returnStockDisposition;
                      const stateLabel =
                        disp === 'restocked'
                          ? isBn
                            ? 'স্টকে ফেরত'
                            : 'Restocked'
                          : disp === 'damaged' || row.isDamagedReturn
                          ? isBn
                            ? 'ড্যামেজ'
                            : 'Damaged'
                          : row.order.orderStatus === 'Refunded'
                          ? isBn
                            ? 'রিফান্ড সম্পন্ন'
                            : 'Refunded'
                          : isBn
                          ? 'রিটার্ন'
                          : 'Returned';
                      return (
                        <tr key={row.orderId} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                            {formatPerfDate(row.createdAt, isBn)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onNavigateToOrder(row.orderId)}
                              className="font-mono font-bold text-orange-700 dark:text-orange-400 hover:underline cursor-pointer"
                            >
                              #{row.orderId}
                            </button>
                          </td>
                          {perf.hasVariants && (
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">
                              {row.variantLabels.length > 0 ? row.variantLabels.join(', ') : '—'}
                            </td>
                          )}
                          <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                            {formatPerfNumber(row.quantity, isBn)}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-200 max-w-[220px]">
                            {row.returnReason}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                                disp === 'restocked'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                                  : disp === 'damaged' || row.isDamagedReturn
                                  ? 'bg-rose-50 text-[#BE123C] border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                                  : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                              }`}
                            >
                              {stateLabel}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Cancelled Orders (strictly separated from Returns) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#EAE0C8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <XCircle className="w-4 h-4 text-[#BE123C]" />
                <span>{isBn ? 'বাতিল অর্ডার (পৃথক তালিকা)' : 'Cancelled Orders (Separate)'}</span>
              </h2>
              <div className="flex items-center gap-3 text-xs font-bold tabular-nums">
                <span className="text-[#BE123C] dark:text-rose-300">
                  {formatPerfNumber(perf.cancelledOrders.length, isBn)} {isBn ? 'টি অর্ডার' : 'orders'}
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-800 dark:text-slate-200">
                  {formatPerfNumber(perf.cancelledUnitsTotal, isBn)} {isBn ? 'পিস' : 'pcs'}
                </span>
              </div>
            </div>

            {perf.cancelledOrders.length === 0 ? (
              <div className="py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isBn ? 'কোনো বাতিল অর্ডার নেই' : 'No cancelled orders'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-rose-50/60 dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      <th className="py-2.5 px-4 font-bold">{isBn ? 'অর্ডার আইডি' : 'Order ID'}</th>
                      <th className="py-2.5 px-3 font-bold">{isBn ? 'তারিখ' : 'Date'}</th>
                      <th className="py-2.5 px-3 font-bold">{isBn ? 'গ্রাহক' : 'Customer'}</th>
                      <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'পিস' : 'Qty'}</th>
                      <th className="py-2.5 px-4 font-bold">{isBn ? 'নোট' : 'Note'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                    {perf.cancelledOrders.map((row) => (
                      <tr key={row.orderId} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onNavigateToOrder(row.orderId)}
                            className="font-mono font-bold text-[#BE123C] dark:text-rose-400 hover:underline cursor-pointer"
                          >
                            #{row.orderId}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                          {formatPerfDate(row.createdAt, isBn)}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                          {row.customerName}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                          {formatPerfNumber(row.quantity, isBn)}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 max-w-[260px] truncate">
                          {row.note || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
       * TAB 8: ড্যামেজ ও লস্ট (DAMAGE & LOST — TWO SEPARATED SECTIONS)
       * ================================================================== */}
      {activeTab === 'damage-lost' && (
        <div className="space-y-5 no-print">
          {/* SECTION 1: ড্যামেজ (Damage) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-rose-200/80 dark:border-rose-900/70 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-rose-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 bg-rose-50/40 dark:bg-rose-950/20">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#BE123C]" />
                <span>{isBn ? 'ড্যামেজ (ক্ষতিগ্রস্ত পণ্য)' : 'Damage'}</span>
              </h2>
              {canAdjustStock && (
                <button
                  type="button"
                  onClick={() => openLossModal('damage')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#BE123C] hover:bg-rose-800 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBn ? 'ড্যামেজ যোগ করুন' : 'Add Damage'}</span>
                </button>
              )}
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className={`grid gap-3 ${isSuperAdmin ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}>
                <div className="p-3.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900">
                  <div className="text-[11px] font-semibold text-[#BE123C] dark:text-rose-300">
                    {isBn ? 'মোট ড্যামেজ পিস' : 'Total Damaged Units'}
                  </div>
                  <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatPerfNumber(perf.totalDamagedUnits, isBn)} {isBn ? 'টি' : 'pcs'}
                  </div>
                </div>
                {isSuperAdmin && (
                  <div className="p-3.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900">
                    <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                      {isBn ? 'ড্যামেজ মূল্য (ক্রয় মূল্য অনুযায়ী)' : 'Damaged Value (at Cost)'}
                    </div>
                    <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {perf.damagedValue !== null
                        ? formatPerfTaka(perf.damagedValue, isBn)
                        : isBn
                        ? 'ক্রয় মূল্য নেই'
                        : 'No cost set'}
                    </div>
                  </div>
                )}
              </div>

              {perf.damageLogs.length === 0 ? (
                <div className="py-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {isBn ? 'কোনো ড্যামেজ রেকর্ড নেই' : 'No damage records logged'}
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#EAE0C8]/70 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300">
                        <th className="py-2.5 px-4 font-bold">{isBn ? 'তারিখ' : 'Date'}</th>
                        <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'পিস' : 'Qty'}</th>
                        <th className="py-2.5 px-3 font-bold">{isBn ? 'নোট' : 'Note'}</th>
                        <th className="py-2.5 px-4 font-bold">{isBn ? 'নথিভুক্তকারী' : 'Recorded By'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                      {perf.damageLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                            {formatPerfDateTime(log.timestamp, isBn)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-[#BE123C] dark:text-rose-400 tabular-nums">
                            {formatPerfNumber(log.damagedQty || Math.abs(log.quantityChanged), isBn)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200 break-words max-w-[280px]">
                            {log.reason || '—'}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap font-semibold text-slate-700 dark:text-slate-200">
                            {log.staffName || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* SECTION 2: লস্ট (Lost) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-orange-200/80 dark:border-orange-900/70 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-orange-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 bg-orange-50/40 dark:bg-orange-950/20">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <PackageX className="w-4 h-4 text-orange-600" />
                <span>{isBn ? 'লস্ট (হারানো পণ্য / পার্সেল)' : 'Lost Units / Parcels'}</span>
              </h2>
              {canAdjustStock && (
                <button
                  type="button"
                  onClick={() => openLossModal('lost')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBn ? 'লস্ট যোগ করুন' : 'Add Lost'}</span>
                </button>
              )}
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className={`grid gap-3 ${isSuperAdmin ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}>
                <div className="p-3.5 rounded-xl bg-orange-50/60 dark:bg-orange-950/30 border border-orange-200/70 dark:border-orange-900">
                  <div className="text-[11px] font-semibold text-orange-700 dark:text-orange-300">
                    {isBn ? 'মোট লস্ট পিস' : 'Total Lost Units'}
                  </div>
                  <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatPerfNumber(perf.totalLostUnits, isBn)} {isBn ? 'টি' : 'pcs'}
                  </div>
                </div>
                {isSuperAdmin && (
                  <div className="p-3.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900">
                    <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                      {isBn ? 'লস্ট মূল্য (ক্রয় মূল্য অনুযায়ী)' : 'Lost Value (at Cost)'}
                    </div>
                    <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {perf.lostValue !== null
                        ? formatPerfTaka(perf.lostValue, isBn)
                        : isBn
                        ? 'ক্রয় মূল্য নেই'
                        : 'No cost set'}
                    </div>
                  </div>
                )}
              </div>

              {perf.lostLogs.length === 0 && perf.lostOrders.length === 0 ? (
                <div className="py-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {isBn ? 'কোনো লস্ট বা হারানো পার্সেল রেকর্ড নেই' : 'No lost items or parcels recorded'}
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#EAE0C8]/70 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-700 dark:text-slate-300">
                        <th className="py-2.5 px-4 font-bold">{isBn ? 'তারিখ' : 'Date'}</th>
                        <th className="py-2.5 px-3 font-bold">{isBn ? 'অর্ডার' : 'Order'}</th>
                        <th className="py-2.5 px-3 font-bold text-right">{isBn ? 'পিস' : 'Qty'}</th>
                        <th className="py-2.5 px-3 font-bold">{isBn ? 'নোট' : 'Note'}</th>
                        <th className="py-2.5 px-4 font-bold">{isBn ? 'নথিভুক্তকারী' : 'Recorded By'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                      {perf.lostLogs.map((log) => (
                        <tr key={`log-${log.id}`} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                            {formatPerfDateTime(log.timestamp, isBn)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {log.orderId ? (
                              <button
                                type="button"
                                onClick={() => onNavigateToOrder(log.orderId!)}
                                className="font-mono font-bold text-orange-700 dark:text-orange-400 hover:underline cursor-pointer"
                              >
                                #{log.orderId}
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-orange-700 dark:text-orange-400 tabular-nums">
                            {formatPerfNumber(Math.abs(log.quantityChanged), isBn)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200 max-w-[260px] break-words">
                            {log.reason || '—'}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap font-semibold text-slate-700 dark:text-slate-200">
                            {log.staffName || '—'}
                          </td>
                        </tr>
                      ))}
                      {perf.lostOrders
                        .filter((o) => !perf.lostLogs.some((l) => l.orderId === o.orderId))
                        .map((row) => (
                          <tr key={`ord-${row.orderId}`} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                              {formatPerfDate(row.createdAt, isBn)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onNavigateToOrder(row.orderId)}
                                className="font-mono font-bold text-orange-700 dark:text-orange-400 hover:underline cursor-pointer"
                              >
                                #{row.orderId}
                              </button>
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-orange-700 dark:text-orange-400 tabular-nums">
                              {formatPerfNumber(row.quantity, isBn)}
                            </td>
                            <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200 max-w-[260px] break-words">
                              {row.note || row.order.orderStatus}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap text-slate-500">
                              {isBn ? 'অর্ডার স্ট্যাটাস' : 'Order Status'}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
       * TAB 9: রিভিউ (REVIEWS — READ-ONLY)
       * ================================================================== */}
      {activeTab === 'reviews' && (
        <div className="space-y-4 no-print">
          {perf.reviewCount === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 py-14 px-6 text-center space-y-2">
              <MessageSquareQuote className="w-9 h-9 mx-auto text-yellow-600/60" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {isBn ? 'এই পণ্যের কোনো রিভিউ এখনো আসেনি' : 'No reviews for this product yet'}
              </p>
            </div>
          ) : (
            <>
              {/* Rating Distribution Summary */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
                <div className="md:col-span-4 flex flex-col items-center justify-center p-4 rounded-xl bg-yellow-50/70 dark:bg-yellow-950/30 border border-yellow-200/80 dark:border-yellow-900">
                  <div className="text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatPerfDecimal(perf.averageRating || 0, 1, isBn)}
                  </div>
                  <div className="flex items-center gap-0.5 mt-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`w-4 h-4 ${
                          n <= Math.round(perf.averageRating || 0)
                            ? 'text-[#F2A007] fill-[#F2A007]'
                            : 'text-slate-300 dark:text-slate-600'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mt-1.5 tabular-nums">
                    {formatPerfNumber(perf.reviewCount, isBn)} {isBn ? 'টি রিভিউ' : 'reviews'}
                  </div>
                </div>

                <div className="md:col-span-8 flex flex-col justify-center">
                  <HorizontalMetricBars
                    items={perf.ratingDistribution.map((row) => ({
                      id: `star-${row.stars}`,
                      label: `${formatPerfNumber(row.stars, isBn)} ★`,
                      value: row.count,
                      displayValue: `${formatPerfNumber(row.count, isBn)} (${formatPerfNumber(row.percent, isBn)}%)`,
                      color: '#F2A007',
                    }))}
                    maxOverride={Math.max(1, perf.reviewCount)}
                  />
                </div>
              </div>

              {/* Read-only Review List */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 divide-y divide-[#EAE0C8]/70 dark:divide-slate-800 overflow-hidden">
                {perf.reviews.map((rev) => {
                  const modBadge =
                    rev.status === 'approved'
                      ? { label: isBn ? 'অনুমোদিত' : 'Approved', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800' }
                      : rev.status === 'pending'
                      ? { label: isBn ? 'অপেক্ষমাণ' : 'Pending', cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800' }
                      : rev.status === 'hidden'
                      ? { label: isBn ? 'লুকানো' : 'Hidden', cls: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' }
                      : { label: isBn ? 'বাতিল' : 'Rejected', cls: 'bg-rose-50 text-[#BE123C] border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800' };

                  return (
                    <div key={rev.id} className="p-4 sm:p-5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-slate-900 dark:text-white">
                            {rev.customerName || rev.userName || 'Customer'}
                          </span>
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <Star
                                key={n}
                                className={`w-3.5 h-3.5 ${
                                  n <= Math.round(rev.rating)
                                    ? 'text-[#F2A007] fill-[#F2A007]'
                                    : 'text-slate-300 dark:text-slate-600'
                                }`}
                              />
                            ))}
                          </div>
                          {!rev.isAdminAdded && rev.source !== 'admin_manual' && rev.verifiedPurchase && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E] dark:text-teal-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{isBn ? 'যাচাইকৃত ক্রেতা' : 'Verified Buyer'}</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-xs">
                          <span className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-bold ${modBadge.cls}`}>
                            {modBadge.label}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatPerfDate(rev.createdAt, isBn)}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {rev.comment || '—'}
                      </p>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* ====================================================================
       * CLEAN PRINTABLE PRODUCT PERFORMANCE REPORT (Visible only on Print)
       * ================================================================== */}
      <div className="hidden print:block print-area space-y-5 text-slate-900">
        <div className="border-b-2 border-slate-800 pb-3 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold">KenaX BD — {isBn ? 'পণ্যের পারফরম্যান্স রিপোর্ট' : 'Product Performance Report'}</h1>
            <p className="text-sm font-semibold mt-1">{displayName}</p>
            <p className="text-xs text-slate-600">
              SKU: #{product.sku || product.id} · {categoryParts.join(' › ')} · {activeRangeLabel}
            </p>
          </div>
          <div className="text-right text-xs">
            <div>{formatPerfDateTime(new Date().toISOString(), isBn)}</div>
            <div>{statusBadge.label}</div>
          </div>
        </div>

        <table className="w-full text-xs border-collapse">
          <tbody>
            <tr>
              <th className="text-left">{isBn ? 'বিক্রয় মূল্য' : 'Selling Price'}</th>
              <td>{formatPerfTaka(product.price, isBn)}</td>
              <th className="text-left">{isBn ? 'ব্যবহারযোগ্য স্টক' : 'Available Stock'}</th>
              <td>{formatPerfNumber(perf.availableStock, isBn)}</td>
            </tr>
            <tr>
              <th className="text-left">{isBn ? 'মোট বিক্রিত (সর্বমোট)' : 'Total Sold (All Time)'}</th>
              <td>{formatPerfNumber(perf.totalSoldUnitsAllTime, isBn)}</td>
              <th className="text-left">{isBn ? 'অর্ডার (নির্বাচিত সময়)' : 'Orders (Selected Range)'}</th>
              <td>
                {formatPerfNumber(perf.totalOrdersInRange, isBn)} ({isBn ? 'ডেলিভার্ড' : 'Delivered'}:{' '}
                {formatPerfNumber(perf.statusCounts.delivered, isBn)}, {isBn ? 'বাতিল' : 'Cancelled'}:{' '}
                {formatPerfNumber(perf.statusCounts.cancelled, isBn)}, {isBn ? 'রিটার্ন' : 'Returned'}:{' '}
                {formatPerfNumber(perf.statusCounts.returned, isBn)})
              </td>
            </tr>
            <tr>
              <th className="text-left">{isBn ? 'আয় (ডেলিভার্ড)' : 'Delivered Revenue'}</th>
              <td>{formatPerfTaka(perf.deliveredRevenue, isBn)}</td>
              <th className="text-left">{isBn ? 'ড্যামেজ / লস্ট' : 'Damage / Lost'}</th>
              <td>
                {formatPerfNumber(perf.totalDamagedUnits, isBn)} / {formatPerfNumber(perf.totalLostUnits, isBn)}
              </td>
            </tr>
            <tr>
              <th className="text-left">{isBn ? 'রিটার্ন এসেছে' : 'Returned'}</th>
              <td>{formatPerfNumber(perf.returnedUnitsTotal, isBn)}</td>
              <th className="text-left">{isBn ? 'রিটার্ন রেট' : 'Return Rate'}</th>
              <td>
                {perf.returnRatePct === 0
                  ? isBn
                    ? '০%'
                    : '0%'
                  : `${formatPerfDecimal(perf.returnRatePct, 1, isBn)}%`}
              </td>
            </tr>
            {isSuperAdmin && (
              <tr>
                <th className="text-left">{isBn ? 'ক্রয় মূল্য / পিস' : 'Cost / pc'}</th>
                <td>{perf.unitCostPrice !== null ? formatPerfTaka(perf.unitCostPrice, isBn) : '—'}</td>
                <th className="text-left">{isBn ? 'গ্রস মার্জিন' : 'Gross Margin'}</th>
                <td>
                  {perf.grossMargin !== null
                    ? `${formatPerfTaka(perf.grossMargin, isBn)} (${perf.marginPercent !== null ? `${formatPerfDecimal(perf.marginPercent, 1, isBn)}%` : '—'})`
                    : '—'}
                </td>
              </tr>
            )}
          </tbody>
        </table>

        {perf.recentOrders.length > 0 && (
          <div>
            <h2 className="text-sm font-bold mb-2">{isBn ? 'সাম্প্রতিক অর্ডার' : 'Recent Orders'}</h2>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr>
                  <th className="text-left">{isBn ? 'অর্ডার আইডি' : 'Order ID'}</th>
                  <th className="text-left">{isBn ? 'তারিখ' : 'Date'}</th>
                  <th className="text-left">{isBn ? 'গ্রাহক' : 'Customer'}</th>
                  <th className="text-right">{isBn ? 'পিস' : 'Qty'}</th>
                  <th className="text-right">{isBn ? 'টাকা' : 'Amount'}</th>
                  <th className="text-right">{isBn ? 'স্ট্যাটাস' : 'Status'}</th>
                </tr>
              </thead>
              <tbody>
                {perf.recentOrders.map((row) => (
                  <tr key={`print-${row.orderId}`}>
                    <td>#{row.orderId}</td>
                    <td>{formatPerfDate(row.createdAt, isBn)}</td>
                    <td>{row.customerName}</td>
                    <td className="text-right">{formatPerfNumber(row.quantity, isBn)}</td>
                    <td className="text-right">{formatPerfTaka(row.lineAmount, isBn)}</td>
                    <td className="text-right">{getStatusLabelAndTone(row.order.orderStatus, isBn).label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ====================================================================
       * STOCK ADJUSTMENT DRAWER (Reused from Inventory for Atomic Stock+Log)
       * ================================================================== */}
      <AdjustStockDrawer
        open={stockDrawerOpen}
        product={product}
        reservedQty={perf.reservedStock}
        initialMode={stockDrawerMode}
        suppliers={unifiedSuppliers}
        returnedOrders={perf.returnedOrders.map((r) => r.order)}
        isBn={isBn}
        onClose={() => setStockDrawerOpen(false)}
        onSubmit={async (payload) => {
          await onAdjustStock(payload.productId, payload.changeAmount, payload.reason, payload);
          setStockDrawerOpen(false);
          showToast(isBn ? 'স্টক ও স্টক লগ হালনাগাদ হয়েছে' : 'Stock & log updated');
        }}
      />

      {/* ====================================================================
       * ADD DAMAGE / ADD LOST MODAL (Atomic Damage/Lost + Stock Log + Stock)
       * ================================================================== */}
      {lossModalMode && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 no-print"
          onClick={() => !lossSubmitting && setLossModalMode(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 max-w-md w-full p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                {lossModalMode === 'damage' ? (
                  <>
                    <ShieldAlert className="w-4 h-4 text-[#BE123C]" />
                    <span>{isBn ? 'ড্যামেজ যোগ করুন' : 'Add Damage'}</span>
                  </>
                ) : (
                  <>
                    <PackageX className="w-4 h-4 text-orange-600" />
                    <span>{isBn ? 'লস্ট যোগ করুন' : 'Add Lost'}</span>
                  </>
                )}
              </h3>
              <button
                type="button"
                onClick={() => !lossSubmitting && setLossModalMode(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitLossEntry} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isBn ? 'পরিমাণ (পিস)' : 'Quantity'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, perf.physicalStock)}
                  value={lossQty}
                  onChange={(e) => setLossQty(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/40 dark:bg-slate-800 text-sm font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-[#0F766E]"
                  required
                />
              </div>

              {Array.isArray(product.variants) && product.variants.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    {isBn ? 'ভ্যারিয়েন্ট' : 'Variant'}
                  </label>
                  <select
                    value={lossVariantId}
                    onChange={(e) => setLossVariantId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                  >
                    {product.variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({isBn ? 'স্টক' : 'Stock'}: {formatPerfNumber(v.stock, isBn)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {lossModalMode === 'lost' && perf.rangeOrderLines.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    {isBn ? 'সংশ্লিষ্ট অর্ডার (ঐচ্ছিক)' : 'Linked Order (Optional)'}
                  </label>
                  <select
                    value={lossOrderId}
                    onChange={(e) => setLossOrderId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                  >
                    <option value="">{isBn ? 'কোনো অর্ডার নির্বাচন করা হয়নি' : 'None'}</option>
                    {perf.rangeOrderLines.slice(0, 30).map((o) => (
                      <option key={o.orderId} value={o.orderId}>
                        #{o.orderId} — {o.customerName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {isBn ? 'কারণ / নোট' : 'Note / Reason'}
                </label>
                <textarea
                  rows={3}
                  value={lossNote}
                  onChange={(e) => setLossNote(e.target.value)}
                  placeholder={
                    lossModalMode === 'damage'
                      ? isBn
                        ? 'যেমন: ডেলিভারির পথে ভেঙে গেছে'
                        : 'e.g., Broken during transit'
                      : isBn
                      ? 'যেমন: কুরিয়ার পার্সেল হারিয়ে গেছে'
                      : 'e.g., Parcel lost by courier'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/40 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                  required
                />
              </div>

              {lossError && (
                <p className="text-xs font-semibold text-[#BE123C] dark:text-rose-400">{lossError}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={lossSubmitting}
                  onClick={() => setLossModalMode(null)}
                  className="px-4 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={lossSubmitting}
                  className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                    lossModalMode === 'damage'
                      ? 'bg-[#BE123C] hover:bg-rose-800'
                      : 'bg-orange-600 hover:bg-orange-700'
                  }`}
                >
                  {lossSubmitting
                    ? isBn
                      ? 'সংরক্ষণ হচ্ছে...'
                      : 'Saving...'
                    : isBn
                    ? 'সংরক্ষণ করুন'
                    : 'Save Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
