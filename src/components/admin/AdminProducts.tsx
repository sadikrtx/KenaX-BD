import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Plus,
  Edit2,
  Trash2,
  Copy,
  CopyPlus,
  ExternalLink,
  Package,
  X,
  Sparkles,
  Flame,
  Award,
  Zap,
  Star,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  FileText,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Building2,
  Eye,
  EyeOff,
  Lock,
  ShoppingCart,
  ShoppingBag,
  BarChart3,
  ImageOff,
  RotateCcw,
  CheckCircle,
  AlertTriangle,
  FlaskConical,
} from 'lucide-react';
import { AdminProductPriorityManager } from './AdminProductPriorityManager';
import {
  MobileActionOverflowMenu,
  type MobileOverflowActionItem,
} from './MobileActionOverflowMenu';
import {
  BrandRecord,
  CartActivity,
  Order,
  Product,
  UserRole,
  StaffUser,
  Category,
  Supplier,
  SourcingLocation,
} from '../../types';
import { hasPermission } from '../../lib/permissions';
import {
  buildUnifiedSupplierDropdownOptions,
  canViewProductSupplierInfo,
  doesProductMatchSupplierFilter,
  getSafeExternalHref,
  resolveProductAssignedSupplier,
} from '../../utils/supplierContactUtils';
import {
  getSynchronouslyResolvedMedia,
  resolveOriginalImageMedia,
  seedAllDataToFirestore,
} from '../../lib/firebase';
import { IS_TEST_ENV } from '../../lib/appEnv.ts';
import { FormattedText } from '../FormattedText';
import {
  getOptimizedImageUrl,
  extractGoogleDriveFileId,
} from '../../utils/imageOptimizer';
import {
  countPlaceholderStockProducts,
  getAuthoritativeProductStock,
  getProductStockStatus,
  isPlaceholderStock999,
  isProductStockUntracked,
} from '../../utils/stockUtils';
import { isGibberishOrEmptyText, isGibberishText } from '../../utils/catalogueSanitizer';
import { computeProductOrderAndCartCounters } from '../../utils/inventoryEngine';
import { computeUnifiedReturnAndDamageStats } from '../../utils/returnAnalytics';
import { searchProductsInFirestore } from '../../lib/firestorePagination';
import { adminDataCache } from '../../lib/adminCache';
import { useLanguage } from '../../context/LanguageContext';
import {
  CategoryFilterTarget,
  doesProductMatchNodePath,
  getUnifiedMainCategoryOptions,
} from '../../utils/categoryTaxonomy';
import {
  doesProductBelongToBrand,
  mergeBrandsWithProducts,
} from '../../utils/brandSystem';
import {
  getCurrentNavId,
  loadNavViewSnapshot,
  saveNavViewSnapshot,
  loadRouteStateFallback,
  saveRouteStateFallback,
  useHistoryModal,
} from '../../utils/navigationHistory';
import {
  buildBadgeFilterOptionsWithCounts,
  detectTestProductFlag,
  doesProductMatchBadgeFilter,
  formatDhakaDateTimeParts,
  matchesProductSearchQuery,
  safeLocaleCompare,
} from '../../utils/adminProductsHelpers';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function formatNum(n: number, isBn: boolean): string {
  const safe = Math.round(Number.isFinite(n) ? n : 0).toLocaleString('en-BD');
  return isBn ? toBnDigits(safe) : safe;
}

function formatTaka(n: number, isBn: boolean): string {
  return `৳${formatNum(n, isBn)}`;
}

function getEffectiveDiscountPercent(p: Product): number {
  const price = Number(p?.price ?? 0);
  const orig = Number(p?.originalPrice ?? 0);
  if (Number.isFinite(orig) && Number.isFinite(price) && orig > price && orig > 0) {
    return Math.max(0, Math.round(((orig - price) / orig) * 100));
  }
  if (typeof p?.discountPercent === 'number' && p.discountPercent > 0) {
    return Math.round(p.discountPercent);
  }
  return 0;
}

/* ============================================================================
 * Fix 1: Resilient Product Thumbnail with Explicit "ছবি নেই" Warning State
 * ========================================================================== */
const INVALID_IMAGE_PLACEHOLDERS = new Set(['null', 'undefined', 'none', 'n/a', 'na', '#', 'placeholder']);

function isValidProductImageRef(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (INVALID_IMAGE_PLACEHOLDERS.has(trimmed.toLowerCase())) return false;
  return true;
}

const ProductListThumb: React.FC<{
  product: Product;
  isBn: boolean;
  sizeClassName?: string;
  onMissingChange?: (isMissing: boolean) => void;
}> = ({ product, isBn, sizeClassName = 'w-11 h-11 rounded-lg', onMissingChange }) => {
  const rawCandidates = useMemo(() => {
    const list: string[] = [];
    const pushIfValid = (u?: string) => {
      if (!isValidProductImageRef(u)) return;
      const trimmed = (u as string).trim();
      if (!list.includes(trimmed)) list.push(trimmed);
    };
    (product.images || []).forEach((img) => pushIfValid(img));
    return list;
  }, [product.images]);

  const [resolvedUrls, setResolvedUrls] = useState<string[]>([]);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [isResolved, setIsResolved] = useState(false);

  useEffect(() => {
    let active = true;
    setCandidateIdx(0);
    setIsResolved(false);

    const resolveAll = async () => {
      const urls: string[] = [];
      const addUrl = (u: string) => {
        if (!u || u.startsWith('media://')) return;
        if (!urls.includes(u)) urls.push(u);
      };

      for (const raw of rawCandidates) {
        let finalRaw = raw;
        if (raw.startsWith('media://')) {
          const syncVal = getSynchronouslyResolvedMedia(raw);
          if (syncVal && !syncVal.startsWith('media://')) {
            finalRaw = syncVal;
          } else {
            try {
              const asyncVal = await resolveOriginalImageMedia(raw, product.id);
              if (asyncVal && !asyncVal.startsWith('media://')) {
                finalRaw = asyncVal;
              } else {
                continue;
              }
            } catch {
              continue;
            }
          }
        }

        if (finalRaw.startsWith('data:') || finalRaw.startsWith('blob:')) {
          addUrl(finalRaw);
        } else {
          const opt = getOptimizedImageUrl(finalRaw, 140);
          addUrl(opt);
          const fileId = extractGoogleDriveFileId(finalRaw);
          if (fileId) {
            addUrl(`https://drive.google.com/thumbnail?id=${fileId}&sz=w300`);
            addUrl(`https://drive.google.com/uc?export=view&id=${fileId}`);
          } else if (finalRaw !== opt) {
            addUrl(finalRaw);
          }
        }
      }

      if (active) {
        setResolvedUrls(urls);
        setIsResolved(true);
      }
    };

    resolveAll();
    return () => {
      active = false;
    };
  }, [rawCandidates, product.id]);

  const activeSrc = resolvedUrls[candidateIdx];
  const isMissing = isResolved && !activeSrc;
  const onMissingChangeRef = useRef(onMissingChange);
  onMissingChangeRef.current = onMissingChange;

  useEffect(() => {
    if (!isResolved || !onMissingChangeRef.current) return;
    onMissingChangeRef.current(isMissing);
  }, [isResolved, isMissing]);

  if (isMissing) {
    return (
      <div
        className={`${sizeClassName} bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex flex-col items-center justify-center text-center px-1 shrink-0`}
        title={isBn ? 'পণ্যের ছবি লোড হয়নি বা অনুপস্থিত' : 'Product image failed to load or is missing'}
      >
        <ImageOff className="w-3.5 h-3.5 text-[#BE123C] dark:text-rose-400 shrink-0" />
        <span className="text-[8px] font-bold leading-tight text-[#BE123C] dark:text-rose-300 mt-0.5">
          {isBn ? 'ছবি নেই' : 'No img'}
        </span>
      </div>
    );
  }

  if (!activeSrc) {
    return (
      <div
        className={`${sizeClassName} bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 shrink-0 animate-pulse`}
        aria-hidden="true"
      />
    );
  }

  return (
    <img
      src={activeSrc}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => {
        setCandidateIdx((prev) => prev + 1);
      }}
      className={`${sizeClassName} object-cover bg-[#FFF9EC] dark:bg-slate-800 shrink-0 border border-[#EAE0C8] dark:border-slate-700`}
    />
  );
};

/* ============================================================================
 * C3: Data-Driven Discount Band Chart (Products-level chart only)
 * ========================================================================== */
interface DiscountBandDatum {
  id: string;
  label: string;
  min: number;
  max: number;
  count: number;
}

const ProductDiscountBandChart: React.FC<{
  bands: DiscountBandDatum[];
  activeBandId: string;
  onSelectBand: (bandId: string) => void;
  isBn: boolean;
}> = ({ bands, activeBandId, onSelectBand, isBn }) => {
  const [expanded, setExpanded] = useState(false);
  const maxCount = Math.max(...bands.map((b) => b.count), 0);
  const discountedTotal = useMemo(
    () => bands.filter((b) => b.min > 0).reduce((s, b) => s + b.count, 0),
    [bands]
  );
  const activeBand = bands.find((b) => b.id === activeBandId);
  const highestNonEmptyId = useMemo(() => {
    for (let i = bands.length - 1; i >= 0; i--) {
      if (bands[i].count > 0) return bands[i].id;
    }
    return null;
  }, [bands]);

  return (
    <div
      data-testid="discount-band-collapsible"
      className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:text-[#0F766E] dark:hover:text-teal-400 cursor-pointer transition-colors"
        >
          <BarChart3 className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
          <span>{isBn ? 'ডিসকাউন্ট বিশ্লেষণ' : 'Discount Bands'}</span>
          <span className="px-1.5 py-0.5 rounded bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
            {isBn
              ? `${formatNum(discountedTotal, true)}টি ডিসকাউন্টেড`
              : `${discountedTotal} discounted`}
          </span>
          {activeBand && (
            <span className="px-1.5 py-0.5 rounded bg-[#0F766E]/10 text-[#0F766E] dark:text-teal-300 text-[10px] font-bold">
              {activeBand.label}
            </span>
          )}
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          )}
        </button>

        {activeBandId !== 'all' && (
          <button
            type="button"
            onClick={() => onSelectBand('all')}
            className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{isBn ? 'ফিল্টার মুছুন' : 'Clear'}</span>
          </button>
        )}
      </div>

      {expanded && (
        <div className="px-3.5 pb-3 pt-2 border-t border-[#EAE0C8]/70 dark:border-slate-800">
          {maxCount === 0 ? (
            <p className="py-2 text-center text-xs text-slate-500 dark:text-slate-400">
              {isBn
                ? 'ডিসকাউন্ট স্তর দেখানোর মতো কোনো পণ্য নেই।'
                : 'No products available to display discount bands.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {bands.map((band) => {
                const pct = band.count > 0 ? Math.max(6, (band.count / maxCount) * 100) : 0;
                const isHighest = highestNonEmptyId === band.id;
                const isSelected = activeBandId === band.id;

                return (
                  <button
                    key={band.id}
                    type="button"
                    disabled={band.count === 0}
                    onClick={() => onSelectBand(isSelected ? 'all' : band.id)}
                    className={`w-full text-left rounded-lg px-2.5 py-2 transition-colors border ${
                      isSelected
                        ? 'bg-[#FFF9EC] dark:bg-slate-800 border-[#0F766E]'
                        : 'border-[#EAE0C8]/70 dark:border-slate-800 hover:bg-[#FFF9EC]/60 dark:hover:bg-slate-800/50'
                    } ${band.count > 0 ? 'cursor-pointer' : 'cursor-default opacity-55'}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                        {band.label}
                      </span>
                      <span
                        className={`font-bold tabular-nums shrink-0 ${
                          isHighest
                            ? 'text-[#B45309] dark:text-[#F2A007]'
                            : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {formatNum(band.count, isBn)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#FFF9EC] dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: isHighest ? '#F2A007' : '#0F766E',
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface AdminProductsProps {
  products: Product[];
  orders?: Order[];
  cartActivities?: CartActivity[];
  categories: Category[];
  brands?: BrandRecord[];
  suppliers?: Supplier[];
  sourcingLocations?: SourcingLocation[];
  onUpdateProduct: (product: Product) => void;
  onDeleteProduct: (productId: string) => void;
  onOpenAddProduct: () => void;
  onOpenEditProduct: (product: Product) => void;
  onOpenProductPerformance: (product: Product) => void;
  onDuplicateProduct: (product: Product) => void;
  onOpenSupplier?: (supplierId: string) => void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  cacheScope?: string;
  lowStockThreshold?: number;
  targetCategoryFilter?: CategoryFilterTarget | null;
  onClearTargetCategoryFilter?: () => void;
  targetVariantTypeFilter?: {
    typeId: string;
    typeName: string;
    productIds: string[];
  } | null;
  onClearTargetVariantTypeFilter?: () => void;
}

export const AdminProducts: React.FC<AdminProductsProps> = ({
  products,
  orders = [],
  cartActivities = [],
  categories,
  brands: passedBrands,
  suppliers = [],
  sourcingLocations = [],
  onUpdateProduct,
  onDeleteProduct,
  onOpenAddProduct,
  onOpenEditProduct,
  onOpenProductPerformance,
  onDuplicateProduct,
  onOpenSupplier,
  currentRole,
  currentStaff,
  cacheScope,
  lowStockThreshold = 5,
  targetCategoryFilter = null,
  onClearTargetCategoryFilter,
  targetVariantTypeFilter = null,
  onClearTargetVariantTypeFilter,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const effectiveCacheScope =
    cacheScope || adminDataCache.makeScope(currentStaff?.id || currentStaff?.email || 'staff', currentRole);
  const staffPermissions = currentStaff?.permissions || [];
  const canCreate = hasPermission(currentRole, staffPermissions, 'products.create');
  const canEdit = hasPermission(currentRole, staffPermissions, 'products.edit');
  const canDelete = hasPermission(currentRole, staffPermissions, 'products.delete');
  const canViewSupplier = canViewProductSupplierInfo(currentRole, staffPermissions);
  const isSuperAdmin = currentRole === 'super_admin';

  const [isSeedingTestCatalog, setIsSeedingTestCatalog] = useState(false);
  const [testSeedNotice, setTestSeedNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const handleTriggerTestSeedCatalog = async () => {
    if (!IS_TEST_ENV || !isSuperAdmin || isSeedingTestCatalog) return;
    setIsSeedingTestCatalog(true);
    setTestSeedNotice(null);
    try {
      const res = await seedAllDataToFirestore(true);
      setTestSeedNotice({ ok: res.success, text: res.message });
    } catch (err: any) {
      setTestSeedNotice({ ok: false, text: err?.message || 'টেস্ট ডেটা লোড করতে ব্যর্থ হয়েছে।' });
    } finally {
      setIsSeedingTestCatalog(false);
    }
  };

  const initialProductsSnap = useMemo(() => {
    const navSnap = loadNavViewSnapshot(getCurrentNavId())?.productsState;
    if (navSnap) return navSnap;
    return loadRouteStateFallback<Record<string, any>>('admin:products');
  }, []);

  const [searchQuery, setSearchQuery] = useState<string>(initialProductsSnap?.searchQuery || '');
  const [categoryFilter, setCategoryFilter] = useState<string>(initialProductsSnap?.categoryFilter || 'all');
  const [brandFilter, setBrandFilter] = useState<string>(initialProductsSnap?.brandFilter || 'all');
  const [supplierFilter, setSupplierFilter] = useState<string>(initialProductsSnap?.supplierFilter || 'all');
  const [subcategoryPathFilter, setSubcategoryPathFilter] = useState<string[] | null>(
    Array.isArray(initialProductsSnap?.subcategoryPathFilter) ? initialProductsSnap.subcategoryPathFilter : null
  );
  const [stockFilter, setStockFilter] = useState<string>(initialProductsSnap?.stockFilter || 'all');
  const [baseTagFilter, setBaseTagFilter] = useState<string>(initialProductsSnap?.baseTagFilter || 'all');
  const [discountBandFilter, setDiscountBandFilter] = useState<string>(initialProductsSnap?.discountBandFilter || 'all');
  const [sortByPopularity, setSortByPopularity] = useState<boolean>(Boolean(initialProductsSnap?.sortByPopularity));
  const [productSort, setProductSort] = useState<{
    key:
      | 'default'
      | 'popularity'
      | 'returns'
      | 'returnRate'
      | 'updated_desc'
      | 'price_asc'
      | 'price_desc'
      | 'stock_asc'
      | 'name_asc';
    dir: 'asc' | 'desc';
  }>(() => {
    const saved = initialProductsSnap?.productSort;
    if (saved && saved.key) return saved;
    return {
      key: initialProductsSnap?.sortByPopularity ? 'popularity' : 'default',
      dir: 'desc',
    };
  });

  const [variantTypeFilter, setVariantTypeFilter] = useState<{
    typeId: string;
    typeName: string;
    productIds: string[];
  } | null>(
    initialProductsSnap?.variantTypeFilter && Array.isArray(initialProductsSnap.variantTypeFilter.productIds)
      ? initialProductsSnap.variantTypeFilter
      : null
  );

  // Sync deep category filter triggered from Categories tab charts or node counts
  useEffect(() => {
    if (!targetCategoryFilter) return;
    setCategoryFilter(targetCategoryFilter.category || 'all');
    const path: string[] = [];
    if (targetCategoryFilter.category) path.push(targetCategoryFilter.category);
    if (targetCategoryFilter.subcategory) path.push(targetCategoryFilter.subcategory);
    if (targetCategoryFilter.child) {
      targetCategoryFilter.child
        .split('>')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((part) => path.push(part));
    }
    setSubcategoryPathFilter(path.length > 1 ? path : null);
    if (onClearTargetCategoryFilter) onClearTargetCategoryFilter();
  }, [targetCategoryFilter, onClearTargetCategoryFilter]);

  // Sync deep variant-type filter triggered from Variants tab ("Xটি পণ্যে ব্যবহৃত")
  useEffect(() => {
    if (!targetVariantTypeFilter) return;
    setVariantTypeFilter(targetVariantTypeFilter);
    setSearchQuery('');
    setCategoryFilter('all');
    setSubcategoryPathFilter(null);
    setBrandFilter('all');
    setSupplierFilter('all');
    setStockFilter('all');
    setBaseTagFilter('all');
    setDiscountBandFilter('all');
    setCurrentPage(1);
    if (onClearTargetVariantTypeFilter) onClearTargetVariantTypeFilter();
  }, [targetVariantTypeFilter, onClearTargetVariantTypeFilter]);

  // Fix 6: Super-Admin-only Staff Cost column toggle (default OFF for everyone)
  const [showStaffCostColumn, setShowStaffCostColumn] = useState<boolean>(
    Boolean(initialProductsSnap?.showStaffCostColumn)
  );
  const staffCostVisible = isSuperAdmin && showStaffCostColumn;

  // Improvements (B): Read-only Description preview expanded row ID
  const [expandedDescriptionId, setExpandedDescriptionId] = useState<string | null>(null);
  const [copyToast, setCopyToast] = useState<string | null>(null);

  // Priority Manager & Delete confirmation
  const [showPriorityManager, setShowPriorityManager] = useState<boolean>(
    Boolean(initialProductsSnap?.showPriorityManager)
  );
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);

  useHistoryModal(Boolean(productToDelete), () => setProductToDelete(null), 'products-delete-confirm-modal');

  // Pagination state (default 15 per page for clean desktop view)
  const [currentPage, setCurrentPage] = useState<number>(
    Number(initialProductsSnap?.currentPage) > 0 ? Number(initialProductsSnap?.currentPage) : 1
  );
  const [pageSize, setPageSize] = useState<number>(
    Number(initialProductsSnap?.pageSize) > 0 ? Number(initialProductsSnap?.pageSize) : 15
  );

  // Persist current Products filters & pagination to history snapshot + route fallback
  useEffect(() => {
    const productsState = {
      searchQuery,
      categoryFilter,
      brandFilter,
      supplierFilter,
      subcategoryPathFilter,
      variantTypeFilter,
      stockFilter,
      baseTagFilter,
      discountBandFilter,
      sortByPopularity,
      productSort,
      showStaffCostColumn,
      showPriorityManager,
      currentPage,
      pageSize,
    };
    saveNavViewSnapshot(getCurrentNavId(), { productsState });
    saveRouteStateFallback('admin:products', productsState);
  }, [
    searchQuery,
    categoryFilter,
    brandFilter,
    supplierFilter,
    subcategoryPathFilter,
    variantTypeFilter,
    stockFilter,
    baseTagFilter,
    discountBandFilter,
    sortByPopularity,
    productSort,
    showStaffCostColumn,
    showPriorityManager,
    currentPage,
    pageSize,
  ]);

  // Targeted single-field Firestore SKU/ID product search without full-collection scans
  const [remoteProductMatches, setRemoteProductMatches] = useState<Product[]>([]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 3) {
      setRemoteProductMatches([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchProductsInFirestore(effectiveCacheScope, q)
        .then((matches) => {
          if (!cancelled) setRemoteProductMatches(matches);
        })
        .catch(() => {});
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, effectiveCacheScope]);

  // Per-product cart & order counters computed directly from real cartActivities and orders
  // (active & delivered orders; excluding Cancelled, Returned, Refunded, Spam, Failed Delivery, and Test orders;
  // uncatalogued/deleted order items are safely skipped).
  const productActivityCounters = useMemo(
    () => computeProductOrderAndCartCounters(products, orders, cartActivities),
    [products, orders, cartActivities]
  );

  const productReturnSummaries = useMemo(
    () => computeUnifiedReturnAndDamageStats({ products, orders, excludeTestOrders: true }),
    [products, orders]
  );

  // Track products whose thumbnails resolved to missing/broken images so rows display an explicit inline warning badge.
  const [brokenImageMap, setBrokenImageMap] = useState<Record<string, boolean>>({});
  const handleProductThumbMissing = (productId: string, isMissing: boolean) => {
    setBrokenImageMap((prev) => {
      if (Boolean(prev[productId]) === isMissing) return prev;
      return { ...prev, [productId]: isMissing };
    });
  };
  const isProductMissingImage = (product: Product): boolean => {
    if (brokenImageMap[product.id]) return true;
    return !(product.images || []).some((img) => isValidProductImageRef(img));
  };

  // C3: Compute discount bands dynamically from product data (no hard-coded maximum discount claims)
  const discountBands = useMemo<DiscountBandDatum[]>(() => {
    const percents = products.map((p) => getEffectiveDiscountPercent(p));
    const maxPct = percents.length > 0 ? Math.max(...percents) : 0;
    const hasZero = percents.some((pct) => pct === 0);

    const defs: { id: string; label: string; min: number; max: number }[] = hasZero
      ? [
          { id: 'd_0', label: isBn ? '০% (ডিসকাউন্ট নেই)' : '0% (No Discount)', min: 0, max: 0 },
          { id: 'd_1_15', label: isBn ? '১–১৫%' : '1–15%', min: 1, max: 15 },
          { id: 'd_16_25', label: isBn ? '১৬–২৫%' : '16–25%', min: 16, max: 25 },
          ...(maxPct > 40
            ? [
                { id: 'd_26_40', label: isBn ? '২৬–৪০%' : '26–40%', min: 26, max: 40 },
                { id: 'd_41_plus', label: isBn ? '৪১%+' : '41%+', min: 41, max: Infinity },
              ]
            : [{ id: 'd_26_plus', label: isBn ? '২৬%+' : '26%+', min: 26, max: Infinity }]),
        ]
      : [
          { id: 'd_0_15', label: isBn ? '০–১৫%' : '0–15%', min: 0, max: 15 },
          { id: 'd_16_25', label: isBn ? '১৬–২৫%' : '16–25%', min: 16, max: 25 },
          ...(maxPct > 40
            ? [
                { id: 'd_26_40', label: isBn ? '২৬–৪০%' : '26–40%', min: 26, max: 40 },
                { id: 'd_41_plus', label: isBn ? '৪১%+' : '41%+', min: 41, max: Infinity },
              ]
            : [{ id: 'd_26_plus', label: isBn ? '২৬%+' : '26%+', min: 26, max: Infinity }]),
        ];

    return defs.map((d) => ({
      ...d,
      count: percents.filter((pct) => pct >= d.min && pct <= d.max).length,
    }));
  }, [products, isBn]);

  // Single taxonomy source shared with the Categories tab (identical main categories & counts)
  const availableCategories = useMemo(
    () => getUnifiedMainCategoryOptions(categories, products),
    [categories, products]
  );

  // Brand filter options (active brands synced with Brands library + unbranded count)
  const mergedBrands = useMemo(
    () => mergeBrandsWithProducts(passedBrands || [], products),
    [passedBrands, products]
  );
  const activeBrandFilterOptions = useMemo(() => {
    return mergedBrands
      .filter((b) => b.isActive !== false)
      .map((b) => ({
        brand: b,
        count: products.filter((p) => doesProductBelongToBrand(p, b)).length,
      }));
  }, [mergedBrands, products]);
  const unbrandedProductsCount = useMemo(
    () => products.filter((p) => !(p.brand || '').trim()).length,
    [products]
  );

  // Data-driven badge options WITH accurate matching product counts
  const availableBadgeOptions = useMemo(
    () => buildBadgeFilterOptionsWithCounts(products, isBn),
    [products, isBn]
  );

  const filteredProducts = useMemo(() => {
    const sourceList =
      remoteProductMatches.length > 0 && searchQuery.trim().length >= 3
        ? (() => {
            const byId = new Map<string, Product>();
            products.forEach((p) => {
              if (p?.id) byId.set(p.id, p);
            });
            remoteProductMatches.forEach((p) => {
              if (p?.id && !byId.has(p.id)) byId.set(p.id, p);
            });
            return Array.from(byId.values());
          })()
        : products;

    const activeBand =
      discountBandFilter !== 'all'
        ? discountBands.find((b) => b.id === discountBandFilter)
        : undefined;

    let list = sourceList.filter((p) => {
      if (!p) return false;
      const matchesSearch = matchesProductSearchQuery(p, searchQuery);

      const matchesCategory = subcategoryPathFilter
        ? doesProductMatchNodePath(p, subcategoryPathFilter)
        : categoryFilter === 'all' ||
          String(p.category || '').trim().toLowerCase() === categoryFilter.trim().toLowerCase();

      let matchesStock = true;
      const pStatus = getProductStockStatus(p);
      const isDraftProduct = p.publishStatus === 'draft' || p.status === 'draft';
      if (stockFilter === 'draft') matchesStock = isDraftProduct;
      else if (stockFilter === 'in_stock') matchesStock = pStatus === 'in_stock';
      else if (stockFilter === 'out_of_stock') matchesStock = pStatus === 'out_of_stock';
      else if (stockFilter === 'upcoming') matchesStock = pStatus === 'upcoming';

      const matchesBaseTag = doesProductMatchBadgeFilter(p, baseTagFilter);

      let matchesDiscountBand = true;
      if (activeBand) {
        const pct = getEffectiveDiscountPercent(p);
        matchesDiscountBand = pct >= activeBand.min && pct <= activeBand.max;
      }

      let matchesBrand = true;
      if (brandFilter === '__unbranded__') {
        matchesBrand = !String(p.brand || '').trim();
      } else if (brandFilter !== 'all') {
        const selectedBrand = mergedBrands.find((b) => b.id === brandFilter);
        matchesBrand = selectedBrand
          ? doesProductBelongToBrand(p, selectedBrand)
          : String(p.brand || '').trim().toLowerCase() === brandFilter.trim().toLowerCase();
      }

      const matchesSupplier = canViewSupplier
        ? doesProductMatchSupplierFilter(p, supplierFilter, suppliers, sourcingLocations)
        : true;

      const matchesVariantType = variantTypeFilter
        ? variantTypeFilter.productIds.includes(p.id)
        : true;

      return (
        matchesSearch &&
        matchesCategory &&
        matchesBrand &&
        matchesSupplier &&
        matchesVariantType &&
        matchesStock &&
        matchesBaseTag &&
        matchesDiscountBand
      );
    });

    if (productSort.key === 'returns') {
      list = [...list].sort((a, b) => {
        const retA = productReturnSummaries.byProductId[a.id]?.returnedUnits || 0;
        const retB = productReturnSummaries.byProductId[b.id]?.returnedUnits || 0;
        if (retA !== retB) return productSort.dir === 'asc' ? retA - retB : retB - retA;
        const rateA = productReturnSummaries.byProductId[a.id]?.returnRatePct || 0;
        const rateB = productReturnSummaries.byProductId[b.id]?.returnRatePct || 0;
        if (rateA !== rateB) return productSort.dir === 'asc' ? rateA - rateB : rateB - rateA;
        return safeLocaleCompare(a.name, b.name);
      });
    } else if (productSort.key === 'returnRate') {
      list = [...list].sort((a, b) => {
        const rateA = productReturnSummaries.byProductId[a.id]?.returnRatePct || 0;
        const rateB = productReturnSummaries.byProductId[b.id]?.returnRatePct || 0;
        if (rateA !== rateB) return productSort.dir === 'asc' ? rateA - rateB : rateB - rateA;
        const retA = productReturnSummaries.byProductId[a.id]?.returnedUnits || 0;
        const retB = productReturnSummaries.byProductId[b.id]?.returnedUnits || 0;
        if (retA !== retB) return productSort.dir === 'asc' ? retA - retB : retB - retA;
        return safeLocaleCompare(a.name, b.name);
      });
    } else if (productSort.key === 'updated_desc') {
      list = [...list].sort((a, b) => {
        const ta = new Date(a.updatedAt || a.createdAt || 0).getTime() || 0;
        const tb = new Date(b.updatedAt || b.createdAt || 0).getTime() || 0;
        return tb - ta;
      });
    } else if (productSort.key === 'price_asc') {
      list = [...list].sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
    } else if (productSort.key === 'price_desc') {
      list = [...list].sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
    } else if (productSort.key === 'stock_asc') {
      list = [...list].sort((a, b) => {
        const sa = isProductStockUntracked(a) ? Number.MAX_SAFE_INTEGER : getAuthoritativeProductStock(a);
        const sb = isProductStockUntracked(b) ? Number.MAX_SAFE_INTEGER : getAuthoritativeProductStock(b);
        return sa - sb;
      });
    } else if (productSort.key === 'name_asc') {
      list = [...list].sort((a, b) => safeLocaleCompare(a.name, b.name));
    } else if (sortByPopularity || productSort.key === 'popularity') {
      list = [...list].sort((a, b) => {
        const statA = productActivityCounters[a.id];
        const statB = productActivityCounters[b.id];
        const actionsA = (statA?.orderUnits || 0) + (statA?.cartCount || 0);
        const actionsB = (statB?.orderUnits || 0) + (statB?.cartCount || 0);
        if (actionsB !== actionsA) return actionsB - actionsA;
        const ordersA = statA?.orderUnits || 0;
        const ordersB = statB?.orderUnits || 0;
        if (ordersB !== ordersA) return ordersB - ordersA;
        return (b.rating || 0) - (a.rating || 0);
      });
    }

    return list;
  }, [
    products,
    remoteProductMatches,
    searchQuery,
    categoryFilter,
    brandFilter,
    canViewSupplier,
    supplierFilter,
    suppliers,
    sourcingLocations,
    mergedBrands,
    subcategoryPathFilter,
    variantTypeFilter,
    stockFilter,
    baseTagFilter,
    discountBandFilter,
    discountBands,
    sortByPopularity,
    productSort,
    productActivityCounters,
    productReturnSummaries,
  ]);

  const supplierFilterOptions = useMemo(() => {
    if (!canViewSupplier) {
      return { options: [] as Array<{ id: string; name: string; typeLabelBn: string; count: number }>, unsourcedCount: 0 };
    }
    const baseOpts = buildUnifiedSupplierDropdownOptions(suppliers, sourcingLocations, false);
    const options = baseOpts.map((opt) => ({
      id: opt.id,
      name: opt.name,
      typeLabelBn: opt.typeLabelBn,
      count: products.filter((p) =>
        doesProductMatchSupplierFilter(p, opt.id, suppliers, sourcingLocations)
      ).length,
    }));
    const unsourcedCount = products.filter((p) =>
      doesProductMatchSupplierFilter(p, '__unsourced__', suppliers, sourcingLocations)
    ).length;
    return { options, unsourcedCount };
  }, [canViewSupplier, products, suppliers, sourcingLocations]);

  // Reset page to 1 when filters change (skipping initial mount so Back navigation preserves page)
  const didMountProductsFiltersRef = useRef(false);
  useEffect(() => {
    if (!didMountProductsFiltersRef.current) {
      didMountProductsFiltersRef.current = true;
      return;
    }
    setCurrentPage(1);
  }, [searchQuery, categoryFilter, brandFilter, supplierFilter, stockFilter, baseTagFilter, discountBandFilter, sortByPopularity, productSort, pageSize]);

  const totalFilteredCount = filteredProducts.length;
  const totalPages = Math.max(1, Math.ceil(totalFilteredCount / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedProducts = useMemo(() => {
    if (pageSize >= 9999) return filteredProducts;
    const startIndex = (safeCurrentPage - 1) * pageSize;
    return filteredProducts.slice(startIndex, startIndex + pageSize);
  }, [filteredProducts, safeCurrentPage, pageSize]);

  // Inventory KPI counts for quick filter buttons
  const stockMetrics = useMemo(() => {
    return {
      all: products.length,
      inStock: products.filter((p) => getProductStockStatus(p) === 'in_stock').length,
      outOfStock: products.filter((p) => getProductStockStatus(p) === 'out_of_stock').length,
      upcoming: products.filter((p) => getProductStockStatus(p) === 'upcoming').length,
      draft: products.filter((p) => p.publishStatus === 'draft' || p.status === 'draft').length,
    };
  }, [products]);

  const handleCopyAdLink = (product: Product) => {
    const slugOrId = product.slug || product.id;
    const fullAdLink = `${window.location.origin}/?product=${encodeURIComponent(slugOrId)}`;
    try {
      navigator.clipboard.writeText(fullAdLink);
      setCopyToast(
        isBn
          ? `অ্যাড লিংক কপি হয়েছে: ${product.name}`
          : `Ad link copied: ${product.name}`
      );
      setTimeout(() => setCopyToast(null), 3000);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const toggleReturnColumnSort = (key: 'returns' | 'returnRate') => {
    setSortByPopularity(false);
    setProductSort((prev) => {
      if (prev.key !== key) return { key, dir: 'desc' };
      if (prev.dir === 'desc') return { key, dir: 'asc' };
      return { key: 'default', dir: 'desc' };
    });
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    categoryFilter !== 'all' ||
    brandFilter !== 'all' ||
    (canViewSupplier && supplierFilter !== 'all') ||
    stockFilter !== 'all' ||
    baseTagFilter !== 'all' ||
    discountBandFilter !== 'all' ||
    sortByPopularity ||
    productSort.key !== 'default';

  const resetAllFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setBrandFilter('all');
    setSupplierFilter('all');
    setStockFilter('all');
    setBaseTagFilter('all');
    setDiscountBandFilter('all');
    setSortByPopularity(false);
    setProductSort({ key: 'default', dir: 'desc' });
  };

  const priorityTooltip = isBn
    ? 'হোম, শপ, ক্যাটাগরি এবং ট্যাগ পেজে কোন পণ্য কত নম্বরে (১, ২, ৩...) দেখাবে তা নির্ধারণ করে'
    : 'Sets manual product display order (1, 2, 3...) separately for Home, Shop, Category, and Tag pages';

  const visibleColCount = 10 + (staffCostVisible ? 1 : 0) + (canViewSupplier ? 1 : 0);

  const renderBadgePill = (product: Product) => {
    if (product.saleBadge === 'Trending' || product.isTrending) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-400 border border-[#0F766E]/30">
          <Flame className="w-2.5 h-2.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span>{isBn ? 'ট্রেন্ডিং' : 'Trending'}</span>
        </span>
      );
    }
    if (product.saleBadge === 'New' || product.isNew) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FFF9EC] dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700">
          <Sparkles className="w-2.5 h-2.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span>{isBn ? 'নতুন' : 'New'}</span>
        </span>
      );
    }
    if (product.saleBadge === 'Best Seller' || product.isBestSeller) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          <Award className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
          <span>{isBn ? 'বেস্ট সেলার' : 'Best Seller'}</span>
        </span>
      );
    }
    if (product.saleBadge === 'Hot' || product.isHot) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/50 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800">
          <Zap className="w-2.5 h-2.5 text-[#BE123C] shrink-0" />
          <span>{isBn ? 'হট ডিল' : 'Hot Deal'}</span>
        </span>
      );
    }
    if (product.saleBadge === 'Featured' || product.isFeatured) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-[#F2A007]/50">
          <Star className="w-2.5 h-2.5 text-[#F2A007] fill-[#F2A007] shrink-0" />
          <span>{isBn ? 'ফিচার্ড' : 'Featured'}</span>
        </span>
      );
    }
    return (
      <span className="inline-block px-2 py-0.5 rounded text-[10px] font-medium text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800">
        {isBn ? 'সাধারণ' : 'Regular'}
      </span>
    );
  };

  const placeholderStockReport = useMemo(
    () => countPlaceholderStockProducts(products),
    [products]
  );

  const renderStockCell = (product: Product) => {
    const status = getProductStockStatus(product);
    const qty = getAuthoritativeProductStock(product);
    const isUntracked = isProductStockUntracked(product);
    const isManualOut = Boolean(product.manualOutOfStock);
    const isUncountedPlaceholder = !isUntracked && isPlaceholderStock999(product);
    const isLowStock =
      status === 'in_stock' &&
      !isUntracked &&
      !isUncountedPlaceholder &&
      qty > 0 &&
      qty <= lowStockThreshold;

    const statusBadge =
      isManualOut ? (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/50 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-[#BE123C]" />
          <span>{isBn ? 'স্টক আউট (ম্যানুয়াল)' : 'Out (Manual)'}</span>
        </span>
      ) : status === 'out_of_stock' ? (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/50 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-[#BE123C]" />
          <span>{isBn ? 'স্টক আউট' : 'Out of Stock'}</span>
        </span>
      ) : status === 'upcoming' ? (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          <span>{isBn ? 'আপকামিং' : 'Upcoming'}</span>
        </span>
      ) : isLowStock ? (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          <span>{isBn ? 'কম স্টক' : 'Low Stock'}</span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
          <span>{isBn ? 'ইন স্টক' : 'In Stock'}</span>
        </span>
      );

    return (
      <div className="flex flex-col items-start gap-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          {statusBadge}
          <span
            className={`text-xs font-bold tabular-nums ${
              isUntracked
                ? 'text-slate-400 dark:text-slate-500'
                : status === 'out_of_stock'
                ? 'text-[#BE123C] dark:text-rose-400'
                : isLowStock
                ? 'text-amber-800 dark:text-amber-300'
                : 'text-slate-800 dark:text-slate-200'
            }`}
            title={isUntracked ? (isBn ? 'ভ্যারিয়েশন স্টক ট্র্যাক করা হয়নি' : 'Stock not tracked') : undefined}
          >
            {isUntracked ? '—' : isBn ? `${formatNum(qty, true)}টি` : `${qty} pcs`}
          </span>
        </div>
        {isUncountedPlaceholder && (
          <span className="inline-flex items-center rounded-md border border-[#F2A007]/60 bg-[#FEF7E6] dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-bold text-amber-950 dark:text-amber-300 whitespace-nowrap">
            স্টক যাচাই প্রয়োজন
          </span>
        )}
      </div>
    );
  };

  const renderDisplayBrand = (product: Product): string => {
    const raw = String(product.brand || '').trim();
    if (!raw) return '—';
    return raw;
  };

  const mobileOverflowActions: MobileOverflowActionItem[] = [
    {
      id: 'sort-popularity',
      label: isBn ? 'জনপ্রিয়তা অনুযায়ী সাজান' : 'Sort by Popularity',
      icon: (
        <Flame
          className={`w-4 h-4 ${
            sortByPopularity ? 'text-[#F2A007] fill-[#F2A007]' : 'text-[#F2A007]'
          }`}
        />
      ),
      active: sortByPopularity,
      onClick: () => {
        setSortByPopularity((prev) => {
          const next = !prev;
          setProductSort(
            next ? { key: 'popularity', dir: 'desc' } : { key: 'default', dir: 'desc' }
          );
          return next;
        });
      },
    },
    {
      id: 'priority-ranking',
      label: showPriorityManager
        ? isBn
          ? 'র‍্যাংকিং ম্যানেজার লুকান'
          : 'Hide Priority Manager'
        : isBn
        ? 'পেইজ অগ্রাধিকার ও র‍্যাংকিং'
        : 'Page Priority & Ranking',
      icon: <ArrowUpDown className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />,
      active: showPriorityManager,
      tone: 'primary',
      onClick: () => setShowPriorityManager((prev) => !prev),
    },
    ...(isSuperAdmin
      ? [
          {
            id: 'staff-info',
            label: isBn ? 'স্টাফ তথ্য (খরচ ও লাভ)' : 'Staff Info (Cost & Profit)',
            icon: <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
            active: showStaffCostColumn,
            tone: 'amber' as const,
            onClick: () => setShowStaffCostColumn((prev) => !prev),
          },
        ]
      : []),
    ...(hasActiveFilters
      ? [
          {
            id: 'reset-filters',
            label: isBn ? 'সব ফিল্টার মুছুন' : 'Reset Filters',
            icon: <RotateCcw className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
            tone: 'danger' as const,
            onClick: resetAllFilters,
          },
        ]
      : []),
  ];

  return (
    <div className="bg-[#FFF9EC] dark:bg-slate-950/60 rounded-3xl border border-[#EAE0C8] dark:border-slate-800 p-3 sm:p-5 space-y-4 sm:space-y-5 min-w-0 max-w-full overflow-x-hidden">
      {/* Non-blocking copy toast (lifted above mobile bottom nav) */}
      {copyToast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-5 right-4 sm:right-5 z-50 max-w-sm bg-[#0F766E] text-white px-4 py-3 rounded-xl shadow-lg flex items-center gap-2 text-xs sm:text-sm font-semibold"
        >
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span className="truncate">{copyToast}</span>
        </div>
      )}

      {/* Products Page Header: Title + Mobile Overflow Menu + Marigold Primary Add Product Button */}
      <div
        data-testid="products-page-header"
        className="flex flex-col md:flex-row md:items-center md:justify-between gap-3"
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
              {isBn ? 'পণ্য তালিকা' : 'Products'}
            </h2>
            <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 text-xs font-bold text-[#0F766E] dark:text-teal-400 tabular-nums shrink-0">
              {formatNum(stockMetrics.all, isBn)}
            </span>
          </div>

          <MobileActionOverflowMenu
            items={mobileOverflowActions}
            ariaLabel={isBn ? 'পণ্য পৃষ্ঠার আরও অ্যাকশন' : 'More product actions'}
            sheetTitle={isBn ? 'পণ্য অ্যাকশন' : 'Product Actions'}
            testId="products-mobile-overflow"
          />
        </div>

        {canCreate && (
          <button
            type="button"
            data-testid="products-page-add-btn"
            onClick={onOpenAddProduct}
            className="w-full md:w-auto min-h-[44px] md:min-h-[40px] px-4 py-2.5 md:py-2 rounded-xl bg-[#F2A007] hover:bg-[#D98F06] active:bg-[#C27F05] text-slate-950 font-extrabold text-sm md:text-xs inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
            <span>{isBn ? 'পণ্য যোগ করুন' : 'Add Product'}</span>
          </button>
        )}
      </div>

      {/* Single Stock Status Tab Row Only (no duplicate stock dropdown below) */}
      <div
        data-testid="products-stock-tabs-row"
        className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
      >
        <button
          type="button"
          onClick={() => setStockFilter('all')}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer border ${
            stockFilter === 'all'
              ? 'bg-[#0F766E] text-white border-[#0F766E]'
              : 'bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-200 border-[#EAE0C8] dark:border-slate-800 hover:border-[#0F766E]'
          }`}
        >
          <Package className="w-3.5 h-3.5 shrink-0" />
          <span>{isBn ? 'সব পণ্য' : 'All Products'}</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
              stockFilter === 'all'
                ? 'bg-white/20 text-white'
                : 'bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {formatNum(stockMetrics.all, isBn)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStockFilter('in_stock')}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer border ${
            stockFilter === 'in_stock'
              ? 'bg-emerald-700 text-white border-emerald-700'
              : 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 border-[#EAE0C8] dark:border-slate-800 hover:border-emerald-600'
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-emerald-600" />
          <span>{isBn ? 'ইন স্টক' : 'In Stock'}</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
              stockFilter === 'in_stock'
                ? 'bg-white/20 text-white'
                : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {formatNum(stockMetrics.inStock, isBn)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStockFilter('out_of_stock')}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer border ${
            stockFilter === 'out_of_stock'
              ? 'bg-[#BE123C] text-white border-[#BE123C]'
              : 'bg-white dark:bg-slate-900 text-[#BE123C] dark:text-rose-400 border-[#EAE0C8] dark:border-slate-800 hover:border-[#BE123C]'
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-[#BE123C]" />
          <span>{isBn ? 'আউট অফ স্টক' : 'Out of Stock'}</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
              stockFilter === 'out_of_stock'
                ? 'bg-white/20 text-white'
                : 'bg-rose-50 dark:bg-rose-950/60 text-[#BE123C] dark:text-rose-300'
            }`}
          >
            {formatNum(stockMetrics.outOfStock, isBn)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStockFilter('upcoming')}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer border ${
            stockFilter === 'upcoming'
              ? 'bg-amber-600 text-white border-amber-600'
              : 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-300 border-[#EAE0C8] dark:border-slate-800 hover:border-amber-500'
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-amber-500" />
          <span>{isBn ? 'আপকামিং' : 'Upcoming'}</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
              stockFilter === 'upcoming'
                ? 'bg-white/20 text-white'
                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
            }`}
          >
            {formatNum(stockMetrics.upcoming, isBn)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStockFilter('draft')}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer border ${
            stockFilter === 'draft'
              ? 'bg-slate-800 text-white border-slate-800'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-[#EAE0C8] dark:border-slate-800 hover:border-slate-500'
          }`}
        >
          <FileText className="w-3.5 h-3.5 shrink-0" />
          <span>{isBn ? 'খসড়া' : 'Drafts'}</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
              stockFilter === 'draft'
                ? 'bg-white/20 text-white'
                : 'bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {formatNum(stockMetrics.draft, isBn)}
          </span>
        </button>
      </div>

      {/* C3: Product-Level Discount Band Chart (C1 Stock Donut & C2 Category Bar removed) */}
      <ProductDiscountBandChart
        bands={discountBands}
        activeBandId={discountBandFilter}
        onSelectBand={(id) => setDiscountBandFilter(id)}
        isBn={isBn}
      />

      {/* Single Clean Labelled Filter Bar: Search · Category · Brand · Supplier · Badge · Sort */}
      <div
        data-testid="products-filter-toolbar"
        className="p-3 sm:p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-3"
      >
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${
            canViewSupplier ? 'xl:grid-cols-6' : 'xl:grid-cols-5'
          } gap-2.5 items-end`}
        >
          {/* Search */}
          <div className="min-w-0 sm:col-span-2 lg:col-span-1">
            <label
              htmlFor="admin-products-search"
              className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1"
            >
              {isBn ? 'অনুসন্ধান' : 'Search'}
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                id="admin-products-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isBn ? 'নাম, SKU বা ব্র্যান্ড...' : 'Title, SKU, brand...'
                }
                className="w-full h-9 pl-8 pr-8 rounded-lg border border-[#EAE0C8] dark:border-slate-700 text-xs text-slate-900 dark:text-white bg-[#FFF9EC]/40 dark:bg-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={isBn ? 'অনুসন্ধান মুছুন' : 'Clear search'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Category */}
          <div className="min-w-0">
            <label
              htmlFor="admin-products-category"
              className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1"
            >
              {isBn ? 'ক্যাটাগরি' : 'Category'}
            </label>
            <select
              id="admin-products-category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setSubcategoryPathFilter(null);
              }}
              className="w-full h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-[#FFF9EC]/40 dark:bg-slate-800 cursor-pointer focus:outline-none focus:border-[#0F766E]"
            >
              <option value="all">
                {isBn
                  ? `সকল (${formatNum(availableCategories.length, true)})`
                  : `All (${availableCategories.length})`}
              </option>
              {availableCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name} ({formatNum(c.count, isBn)})
                </option>
              ))}
            </select>
          </div>

          {/* Brand */}
          <div className="min-w-0">
            <label
              htmlFor="admin-products-brand"
              className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1"
            >
              {isBn ? 'ব্র্যান্ড' : 'Brand'}
            </label>
            <select
              id="admin-products-brand"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-[#FFF9EC]/40 dark:bg-slate-800 cursor-pointer focus:outline-none focus:border-[#0F766E]"
            >
              <option value="all">{isBn ? 'সব ব্র্যান্ড' : 'All Brands'}</option>
              {activeBrandFilterOptions.map(({ brand, count }) => (
                <option key={brand.id} value={brand.id}>
                  {brand.name} ({formatNum(count, isBn)})
                </option>
              ))}
              <option value="__unbranded__">
                {isBn
                  ? `ব্র্যান্ড নেই (${formatNum(unbrandedProductsCount, true)})`
                  : `No Brand (${unbrandedProductsCount})`}
              </option>
            </select>
          </div>

          {/* Supplier (strictly RBAC-gated) */}
          {canViewSupplier && (
            <div className="min-w-0">
              <label
                htmlFor="admin-products-supplier"
                className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1"
              >
                {isBn ? 'সাপ্লায়ার' : 'Supplier'}
              </label>
              <select
                id="admin-products-supplier"
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-[#FFF9EC]/40 dark:bg-slate-800 cursor-pointer focus:outline-none focus:border-[#0F766E]"
              >
                <option value="all">{isBn ? 'সব সাপ্লায়ার' : 'All Suppliers'}</option>
                {supplierFilterOptions.options.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name} ({formatNum(opt.count, isBn)})
                  </option>
                ))}
                <option value="__unsourced__">
                  {isBn
                    ? `সাপ্লায়ার ছাড়া (${formatNum(supplierFilterOptions.unsourcedCount, true)})`
                    : `No Supplier (${supplierFilterOptions.unsourcedCount})`}
                </option>
              </select>
            </div>
          )}

          {/* Badge (with accurate counts) */}
          <div className="min-w-0">
            <label
              htmlFor="admin-products-badge"
              className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1"
            >
              {isBn ? 'ব্যাজ' : 'Badge'}
            </label>
            <select
              id="admin-products-badge"
              value={baseTagFilter}
              onChange={(e) => setBaseTagFilter(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-[#FFF9EC]/40 dark:bg-slate-800 cursor-pointer focus:outline-none focus:border-[#0F766E]"
            >
              <option value="all">{isBn ? 'সকল ব্যাজ' : 'All Badges'}</option>
              {availableBadgeOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} ({formatNum(opt.count, isBn)})
                </option>
              ))}
            </select>
          </div>

          {/* Sort */}
          <div className="min-w-0">
            <label
              htmlFor="admin-products-sort"
              className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1"
            >
              {isBn ? 'সাজান' : 'Sort'}
            </label>
            <select
              id="admin-products-sort"
              value={productSort.key}
              onChange={(e) => {
                const nextKey = e.target.value as typeof productSort.key;
                setSortByPopularity(nextKey === 'popularity');
                setProductSort({
                  key: nextKey,
                  dir: nextKey === 'price_asc' || nextKey === 'stock_asc' || nextKey === 'name_asc' ? 'asc' : 'desc',
                });
              }}
              className="w-full h-9 px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-[#FFF9EC]/40 dark:bg-slate-800 cursor-pointer focus:outline-none focus:border-[#0F766E]"
            >
              <option value="default">{isBn ? 'ডিফল্ট ক্রম' : 'Default Order'}</option>
              <option value="popularity">{isBn ? 'জনপ্রিয়তা' : 'Popularity'}</option>
              <option value="updated_desc">{isBn ? 'সর্বশেষ আপডেট' : 'Recently Updated'}</option>
              <option value="price_asc">{isBn ? 'দাম: কম → বেশি' : 'Price: Low → High'}</option>
              <option value="price_desc">{isBn ? 'দাম: বেশি → কম' : 'Price: High → Low'}</option>
              <option value="stock_asc">{isBn ? 'স্টক: কম → বেশি' : 'Stock: Low → High'}</option>
              <option value="returns">{isBn ? 'বেশি রিটার্ন' : 'Most Returned'}</option>
              <option value="returnRate">{isBn ? 'রিটার্ন রেট (%)' : 'Return Rate (%)'}</option>
              <option value="name_asc">{isBn ? 'নাম (A → Z)' : 'Name (A → Z)'}</option>
            </select>
          </div>
        </div>

        {/* Active Subcategory / Variant Chips (when applied) */}
        {(subcategoryPathFilter || variantTypeFilter) && (
          <div className="flex flex-wrap items-center gap-2">
            {subcategoryPathFilter && (
              <button
                type="button"
                onClick={() => {
                  setSubcategoryPathFilter(null);
                  setCategoryFilter('all');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F766E]/10 border border-[#0F766E]/30 text-xs font-semibold text-[#0F766E] dark:text-[#5EEAD4] cursor-pointer"
              >
                <span>{subcategoryPathFilter.join(' › ')}</span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {variantTypeFilter && (
              <button
                type="button"
                onClick={() => setVariantTypeFilter(null)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F766E]/10 border border-[#0F766E]/30 text-xs font-semibold text-[#0F766E] dark:text-[#5EEAD4] cursor-pointer"
              >
                <span>
                  {isBn
                    ? `ভ্যারিয়েন্ট: ${variantTypeFilter.typeName}`
                    : `Variant: ${variantTypeFilter.typeName}`}
                </span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Non-destructive placeholder stock (999/1000) summary banner */}
        {placeholderStockReport.totalProductsWithPlaceholder > 0 && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#FEF7E6] dark:bg-amber-950/30 border border-[#F2A007]/45 text-xs text-amber-950 dark:text-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span className="font-semibold">
              {isBn
                ? `${formatNum(placeholderStockReport.totalProductsWithPlaceholder, true)}টি পণ্যে ৯৯৯/১০০০ প্লেসহোল্ডার স্টক রয়েছে${
                    placeholderStockReport.totalPlaceholderVariants > 0
                      ? ` (${formatNum(placeholderStockReport.totalPlaceholderVariants, true)}টি ভ্যারিয়েশনে)`
                      : ''
                  } — পূর্বের মান পরিবর্তন করা হয়নি, চাইলে এডিট করে পরিষ্কার করতে পারবেন।`
                : `${placeholderStockReport.totalProductsWithPlaceholder} product(s) carry 999/1000 placeholder stock — existing values were left untouched for your review.`}
            </span>
          </div>
        )}

        {/* Row 3: Desktop Secondary Action Buttons (Mobile accesses these cleanly via top-right "⋯" menu) */}
        <div className="hidden md:flex flex-wrap items-center gap-2 pt-2.5 border-t border-[#EAE0C8]/70 dark:border-slate-800">
          {/* Sort by Popularity Switch */}
          <button
            type="button"
            onClick={() => {
              setSortByPopularity((prev) => {
                const next = !prev;
                setProductSort(next ? { key: 'popularity', dir: 'desc' } : { key: 'default', dir: 'desc' });
                return next;
              });
            }}
            className={`px-3 py-2 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer border ${
              sortByPopularity
                ? 'bg-[#0F766E] text-white border-[#0F766E]'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]'
            }`}
            title={
              isBn
                ? 'কাস্টমারদের কার্ট যোগ এবং অর্ডার সংখ্যার ভিত্তিতে পণ্য সাজান'
                : 'Sort products by customer cart additions and orders'
            }
          >
            <Flame
              className={`w-3.5 h-3.5 shrink-0 ${
                sortByPopularity ? 'text-[#F2A007] fill-[#F2A007]' : 'text-[#F2A007]'
              }`}
            />
            <span>{isBn ? 'জনপ্রিয়তা অনুযায়ী সাজান' : 'Sort by Popularity'}</span>
          </button>

          {/* Page Priority & Ranking in Deep Teal #0F766E */}
          <button
            type="button"
            onClick={() => setShowPriorityManager(!showPriorityManager)}
            title={priorityTooltip}
            aria-label={priorityTooltip}
            className={`px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 border ${
              showPriorityManager
                ? 'bg-[#0B5D56] text-white border-[#F2A007]'
                : 'bg-[#0F766E] hover:bg-[#0B5D56] text-white border-[#0F766E]'
            }`}
          >
            <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
            <span>
              {showPriorityManager
                ? isBn
                  ? 'র‍্যাংকিং ম্যানেজার লুকান'
                  : 'Hide Priority Manager'
                : isBn
                ? 'পেইজ অগ্রাধিকার ও র‍্যাংকিং'
                : 'Page Priority & Ranking'}
            </span>
          </button>

          {/* Super-Admin-only Staff Cost column toggle */}
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setShowStaffCostColumn((prev) => !prev)}
              aria-pressed={showStaffCostColumn}
              title={
                isBn
                  ? 'শুধুমাত্র সুপার অ্যাডমিনের জন্য আসল খরচ ও লাভের কলাম দেখান বা লুকান'
                  : 'Super Admin only: show or hide original cost and profit column'
              }
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-colors inline-flex items-center gap-1.5 cursor-pointer border shrink-0 ${
                showStaffCostColumn
                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]'
              }`}
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{isBn ? 'স্টাফ তথ্য' : 'Staff Info'}</span>
              {showStaffCostColumn ? (
                <Eye className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <EyeOff className="w-3.5 h-3.5 shrink-0 text-slate-400" />
              )}
            </button>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-400 border border-[#0F766E]/30 hover:bg-[#0F766E] hover:text-white transition-colors inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isBn ? 'ফিল্টার মুছুন' : 'Reset'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Visual Priority Ranking Manager View */}
      {showPriorityManager && (
        <div>
          <AdminProductPriorityManager
            products={products}
            categories={categories}
            onUpdateProduct={onUpdateProduct}
            onClose={() => setShowPriorityManager(false)}
          />
        </div>
      )}

      {/* Products Table - Desktop (sticky header, compact rows) / Stacked Mobile Cards */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
        {/* Desktop View */}
        <div className="hidden md:block overflow-auto max-h-[70vh]">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-20 bg-[#FFF9EC] dark:bg-slate-800 shadow-[0_1px_0_0_rgba(234,224,200,1)] dark:shadow-[0_1px_0_0_rgba(30,41,59,1)]">
              <tr className="text-slate-600 dark:text-slate-300 text-[11px] font-bold">
                <th className="py-2.5 px-3 min-w-[230px]">{isBn ? 'পণ্য ও SKU' : 'Product & SKU'}</th>
                <th className="py-2.5 px-2.5 min-w-[155px]">{isBn ? 'ক্যাটাগরি' : 'Category'}</th>
                <th className="py-2.5 px-2 min-w-[80px]">{isBn ? 'ব্র্যান্ড' : 'Brand'}</th>
                <th
                  className="py-3 px-2.5 min-w-[130px]"
                  title={
                    isBn
                      ? 'কার্ট = কার্ট অ্যাক্টিভিটি থেকে · অর্ডার = সক্রিয় ও ডেলিভার্ড অর্ডারের মোট ইউনিট (বাতিল/ফেরত/স্প্যাম/টেস্ট বাদে)'
                      : 'Cart = from cart activities · Orders = total units across active & delivered orders (excluding Cancelled/Returned/Spam/Test)'
                  }
                >
                  {isBn ? 'ব্যাজ ও অ্যাক্টিভিটি' : 'Badge & Activity'}
                </th>
                <th className="py-3 px-2.5 min-w-[115px]">{isBn ? 'মূল্য ও ডিসকাউন্ট' : 'Selling & Offer'}</th>
                {staffCostVisible && (
                  <th className="py-3 px-2.5 min-w-[125px]">
                    <div className="inline-flex items-center gap-1 text-amber-900 dark:text-amber-300">
                      <Lock className="w-3 h-3 shrink-0" />
                      <span>{isBn ? 'আসল খরচ ও লাভ' : 'Original Cost'}</span>
                    </div>
                  </th>
                )}
                <th className="py-3 px-2.5 min-w-[125px]">{isBn ? 'স্টক' : 'Stock'}</th>
                <th className="py-3 px-2.5 min-w-[80px] text-right">
                  <button
                    type="button"
                    onClick={() => toggleReturnColumnSort('returns')}
                    className="inline-flex items-center justify-end gap-1 hover:text-[#0F766E] cursor-pointer font-bold"
                  >
                    <span>{isBn ? 'রিটার্ন' : 'Returns'}</span>
                    {productSort.key === 'returns' ? (
                      productSort.dir === 'asc' ? (
                        <ArrowUp className="w-3 h-3 text-[#0F766E]" />
                      ) : (
                        <ArrowDown className="w-3 h-3 text-[#0F766E]" />
                      )
                    ) : (
                      <ArrowUpDown className="w-3 h-3 opacity-50" />
                    )}
                  </button>
                </th>
                <th className="py-3 px-2.5 min-w-[100px] text-right">
                  <button
                    type="button"
                    onClick={() => toggleReturnColumnSort('returnRate')}
                    className="inline-flex items-center justify-end gap-1 hover:text-[#0F766E] cursor-pointer font-bold"
                  >
                    <span>{isBn ? 'রিটার্ন রেট (%)' : 'Return Rate (%)'}</span>
                    {productSort.key === 'returnRate' ? (
                      productSort.dir === 'asc' ? (
                        <ArrowUp className="w-3 h-3 text-[#0F766E]" />
                      ) : (
                        <ArrowDown className="w-3 h-3 text-[#0F766E]" />
                      )
                    ) : (
                      <ArrowUpDown className="w-3 h-3 opacity-50" />
                    )}
                  </button>
                </th>
                {canViewSupplier && (
                  <th className="py-3 px-3 min-w-[145px]">{isBn ? 'সোর্স' : 'Source'}</th>
                )}
                <th className="py-2.5 px-2.5 min-w-[140px]">{isBn ? 'তৈরি ও আপডেট (সময়সহ)' : 'Created & Updated'}</th>
                <th className="py-2.5 px-3 text-right min-w-[240px]">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
              {paginatedProducts.length === 0 ? (
                <tr>
                  <td colSpan={visibleColCount} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    <Package className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
                    <p className="font-bold text-sm text-slate-700 dark:text-slate-200">
                      {products.length === 0 && !hasActiveFilters
                        ? isBn
                          ? 'কোনো পণ্য নেই'
                          : 'No products yet'
                        : isBn
                        ? 'কোনো পণ্য পাওয়া যায়নি'
                        : 'No products found'}
                    </p>
                    {products.length === 0 && !hasActiveFilters && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {isBn
                          ? 'নতুন পণ্য যোগ করতে উপরের "নতুন পণ্য" বাটনে ক্লিক করুন।'
                          : 'Click "Add Product" above to add your first product.'}
                      </p>
                    )}
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetAllFilters}
                        className="mt-3 px-4 py-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                      >
                        {isBn ? 'সব ফিল্টার মুছুন' : 'Reset Filters'}
                      </button>
                    )}
                    {IS_TEST_ENV && isSuperAdmin && products.length === 0 && !hasActiveFilters && (
                      <div className="mt-4 flex flex-col items-center gap-2">
                        <button
                          type="button"
                          data-testid="test-only-seed-products-btn"
                          disabled={isSeedingTestCatalog}
                          onClick={handleTriggerTestSeedCatalog}
                          className="px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {isSeedingTestCatalog
                            ? isBn
                              ? 'টেস্ট ডেটা লোড হচ্ছে...'
                              : 'Loading test data...'
                            : isBn
                            ? 'টেস্ট ডেটা লোড করুন (শুধুমাত্র TEST মোড)'
                            : 'Load Test Seed Data (TEST mode only)'}
                        </button>
                        {testSeedNotice && (
                          <p
                            className={`text-xs font-semibold ${
                              testSeedNotice.ok ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {testSeedNotice.text}
                          </p>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedProducts.map((product) => {
                  const cost = product.costPrice || Math.round(product.price * 0.75);
                  const margin = product.price - cost;
                  const marginPercent = product.price > 0 ? Math.round((margin / product.price) * 100) : 0;
                  const stat = productActivityCounters[product.id];
                  const cartQty = stat?.cartCount || 0;
                  const orderUnits = stat?.orderUnits || 0;
                  const orderCount = stat?.orderCount || 0;
                  const missingImg = isProductMissingImage(product);
                  const thirdLevel = String(product.subSubcategory || product.childSubcategory || '').trim();
                  const secondLevel = String(product.subcategory || '').trim();
                  const isExpanded = expandedDescriptionId === product.id;
                  const descPreviewText = String(product.description || product.shortDescription || '').trim();
                  const createdDt = formatDhakaDateTimeParts(product.createdAt, isBn);
                  const updatedDt = formatDhakaDateTimeParts(product.updatedAt, isBn);
                  const rowStockQty = getAuthoritativeProductStock(product);
                  const rowStockStatus = getProductStockStatus(product);
                  const rowIsUntracked = isProductStockUntracked(product);
                  const rowIsPlaceholder = !rowIsUntracked && isPlaceholderStock999(product);
                  const rowIsLow =
                    rowStockStatus === 'in_stock' &&
                    !rowIsUntracked &&
                    !rowIsPlaceholder &&
                    rowStockQty > 0 &&
                    rowStockQty <= lowStockThreshold;
                  const rowTestFlag = detectTestProductFlag(product);
                  const rowHighlightClass = rowTestFlag.isTest
                    ? 'bg-violet-50/45 dark:bg-violet-950/15 border-l-2 border-l-violet-500'
                    : rowIsPlaceholder
                    ? 'bg-amber-50/35 dark:bg-amber-950/10 border-l-2 border-l-[#F2A007]'
                    : rowIsLow
                    ? 'bg-amber-50/25 dark:bg-amber-950/10 border-l-2 border-l-amber-400'
                    : '';

                  return (
                    <React.Fragment key={product.id}>
                      <tr
                        onClick={() => onOpenProductPerformance(product)}
                        className={`hover:bg-[#FFF9EC]/70 dark:hover:bg-slate-800/50 transition-colors cursor-pointer group ${rowHighlightClass}`}
                      >
                        {/* 1. Product & SKU */}
                        <td className="py-2.5 px-3 align-top max-w-[265px]">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <ProductListThumb
                              product={product}
                              isBn={isBn}
                              sizeClassName="w-10 h-10 rounded-lg"
                              onMissingChange={(missing) => handleProductThumbMissing(product.id, missing)}
                            />
                            <div className="min-w-0 flex-1">
                              <p
                                className="font-bold text-slate-900 dark:text-white group-hover:text-[#0F766E] dark:group-hover:text-teal-400 transition-colors line-clamp-2 text-xs leading-snug break-words"
                                title={product.name || ''}
                              >
                                {product.name || (isBn ? 'নামহীন পণ্য' : 'Untitled Product')}
                              </p>
                              <div className="flex items-center gap-1 mt-1 flex-wrap">
                                <span className="font-mono text-[10px] font-bold text-slate-700 dark:text-slate-300 bg-[#FFF9EC] dark:bg-slate-800 px-1.5 py-0.5 rounded border border-[#EAE0C8] dark:border-slate-700">
                                  #{product.sku || '—'}
                                </span>
                                {rowTestFlag.isTest && (
                                  <span
                                    data-testid="admin-product-test-flag"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-300 border border-violet-300 dark:border-violet-700"
                                    title={isBn ? rowTestFlag.reasonBn : rowTestFlag.reasonEn}
                                  >
                                    <FlaskConical className="w-2.5 h-2.5 shrink-0" />
                                    <span>{isBn ? 'টেস্ট' : 'Test'}</span>
                                  </span>
                                )}
                                {rowIsPlaceholder && (
                                  <span
                                    data-testid="admin-product-placeholder-flag"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#FEF7E6] dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border border-[#F2A007]/60"
                                    title={isBn ? 'প্লেসহোল্ডার স্টক (৯৯৯) — যাচাই প্রয়োজন' : 'Placeholder stock (999) — verify count'}
                                  >
                                    <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                                    <span>{isBn ? '৯৯৯?' : 'Placeholder'}</span>
                                  </span>
                                )}
                                {rowIsLow && (
                                  <span
                                    data-testid="admin-product-low-flag"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                                  >
                                    <span>{isBn ? 'কম স্টক' : 'Low'}</span>
                                  </span>
                                )}
                                {product.isPreOrder && (
                                  <span
                                    data-testid="admin-product-preorder-label"
                                    className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#F2A007] text-[#1B1B1B]"
                                  >
                                    প্রি অর্ডার
                                  </span>
                                )}
                                {(product.publishStatus === 'draft' || product.status === 'draft') && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                    {isBn ? 'খসড়া' : 'Draft'}
                                  </span>
                                )}
                                {missingImg && (
                                  <span
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50 dark:bg-rose-950/50 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                                    title={isBn ? 'পণ্যের ছবি অনুপস্থিত বা লোড হয়নি' : 'Product image is missing or broken'}
                                  >
                                    <ImageOff className="w-2.5 h-2.5 shrink-0" />
                                    <span>{isBn ? 'ছবি নেই' : 'No image'}</span>
                                  </span>
                                )}
                                {(isGibberishOrEmptyText(product.description) || isGibberishText(product.shortDescription)) && (
                                  <span
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                                    title={isBn ? 'পণ্যের বিবরণ অসম্পূর্ণ বা এলোমেলো' : 'Product description is missing or needs editing'}
                                  >
                                    <span>{isBn ? 'বিবরণ বাকি' : 'Copy pending'}</span>
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedDescriptionId(isExpanded ? null : product.id);
                                  }}
                                  className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                                >
                                  <FileText className="w-3 h-3 shrink-0" />
                                  <span>
                                    {isExpanded
                                      ? isBn
                                        ? 'বিবরণ লুকান'
                                        : 'Hide desc'
                                      : isBn
                                      ? 'বিবরণ'
                                      : 'Preview'}
                                  </span>
                                </button>
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 2. Category — Fix 7 consistent 3-level path with muted "—" at missing levels */}
                        <td className="py-3 px-3 align-top text-slate-700 dark:text-slate-300">
                          <div className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                            {product.category || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1 leading-snug">
                            <span className={secondLevel ? 'text-slate-600 dark:text-slate-300' : 'text-slate-400'}>
                              › {secondLevel || '—'}
                            </span>
                            <span
                              className={
                                thirdLevel
                                  ? 'font-semibold text-[#0F766E] dark:text-teal-400'
                                  : 'text-slate-400'
                              }
                            >
                              › {thirdLevel || '—'}
                            </span>
                          </div>
                        </td>

                        {/* 3. Brand (Improvements B + Fix 8) */}
                        <td className="py-3 px-2.5 align-top text-xs text-slate-700 dark:text-slate-300">
                          <span className={renderDisplayBrand(product) === '—' ? 'text-slate-400' : 'font-semibold'}>
                            {renderDisplayBrand(product)}
                          </span>
                        </td>

                        {/* 4. Badge & Activity — Explicit labels */}
                        <td className="py-2.5 px-2.5 align-top whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <div className="flex items-center gap-1">
                              <span className="text-[9.5px] font-semibold text-slate-400">
                                {isBn ? 'ব্যাজ:' : 'Badge:'}
                              </span>
                              {renderBadgePill(product)}
                            </div>
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold border tabular-nums ${
                                cartQty + orderUnits > 0
                                  ? 'bg-[#FFF9EC] dark:bg-amber-950/30 text-amber-900 dark:text-amber-300 border-[#F2A007]/50'
                                  : 'bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                              }`}
                              title={
                                isBn
                                  ? `কার্ট অ্যাক্টিভিটি: ${formatNum(cartQty, true)} ইউনিট · অর্ডার: ${formatNum(orderUnits, true)} ইউনিট (${formatNum(orderCount, true)}টি সক্রিয়/ডেলিভার্ড অর্ডার; বাতিল/ফেরত/স্প্যাম/টেস্ট বাদে)`
                                  : `Cart activity: ${cartQty} units · Orders: ${orderUnits} units (${orderCount} active/delivered orders; excludes Cancelled/Returned/Spam/Test)`
                              }
                            >
                              <span className="inline-flex items-center gap-0.5">
                                <ShoppingCart className="w-2.5 h-2.5 shrink-0" />
                                {isBn ? `কার্ট: ${formatNum(cartQty, true)}` : `Cart: ${cartQty}`}
                              </span>
                              <span className="opacity-40">·</span>
                              <span className="inline-flex items-center gap-0.5">
                                <ShoppingBag className="w-2.5 h-2.5 shrink-0" />
                                {isBn ? `অর্ডার: ${formatNum(orderUnits, true)}` : `Orders: ${orderUnits}`}
                              </span>
                            </span>
                          </div>
                        </td>

                        {/* 5. Selling Price & Discount */}
                        <td className="py-3 px-2.5 align-top whitespace-nowrap tabular-nums">
                          <div className="flex flex-col">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {formatTaka(product.price, isBn)}
                            </span>
                            {product.originalPrice > product.price && (
                              <div className="flex items-center gap-1 mt-0.5 text-[10px]">
                                <span className="text-slate-400 line-through">
                                  {formatTaka(product.originalPrice, isBn)}
                                </span>
                                {product.discountType === 'flat' && product.discountValue ? (
                                  <span className="px-1 py-0.5 rounded font-bold bg-rose-50 dark:bg-rose-950/60 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[9px]">
                                    -{formatTaka(product.discountValue, isBn)}
                                  </span>
                                ) : getEffectiveDiscountPercent(product) > 0 ? (
                                  <span className="px-1 py-0.5 rounded font-bold bg-rose-50 dark:bg-rose-950/60 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[9px]">
                                    -{formatNum(getEffectiveDiscountPercent(product), isBn)}%
                                  </span>
                                ) : null}
                              </div>
                            )}
                          </div>
                        </td>

                        {/* 6. Staff Cost & Profit (Fix 6 — renders ONLY for Super Admin with toggle ON) */}
                        {staffCostVisible && (
                          <td className="py-3 px-2.5 align-top whitespace-nowrap tabular-nums">
                            <div className="flex flex-col text-[11px]">
                              <span className="text-slate-900 dark:text-white font-bold">
                                {formatTaka(cost, isBn)}
                              </span>
                              <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                                +{formatTaka(margin, isBn)} ({formatNum(marginPercent, isBn)}%)
                              </span>
                            </div>
                          </td>
                        )}

                        {/* 7. Stock — Fix 2 numeric quantity + status badge + muted-amber low-stock state */}
                        <td className="py-3 px-2.5 align-top">{renderStockCell(product)}</td>

                        {/* 7b. Returns & Return Rate (%) */}
                        {(() => {
                          const retStat = productReturnSummaries.byProductId[product.id];
                          const retCount = retStat?.returnedUnits || 0;
                          const retRate = retStat?.returnRatePct || 0;
                          const rateLabel =
                            retRate === 0
                              ? isBn
                                ? '০%'
                                : '0%'
                              : `${isBn ? toBnDigits(retRate.toFixed(1)) : retRate.toFixed(1)}%`;
                          return (
                            <>
                              <td className="py-3 px-2.5 align-top text-right whitespace-nowrap tabular-nums">
                                <span
                                  className={`font-bold ${
                                    retCount > 0
                                      ? 'text-orange-700 dark:text-orange-300'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {formatNum(retCount, isBn)}
                                </span>
                              </td>
                              <td className="py-3 px-2.5 align-top text-right whitespace-nowrap tabular-nums">
                                <span
                                  className={`font-bold ${
                                    retRate > 0
                                      ? 'text-rose-700 dark:text-rose-300'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {rateLabel}
                                </span>
                              </td>
                            </>
                          );
                        })()}

                        {/* 8. Source — Strictly RBAC-gated clickable supplier + খুলুন button */}
                        {canViewSupplier && (() => {
                          const resolvedSource = resolveProductAssignedSupplier(
                            product,
                            suppliers,
                            sourcingLocations
                          );
                          const safeSourceHref = getSafeExternalHref(resolvedSource.supplierProductUrl);
                          return (
                            <td className="py-3 px-3 align-top whitespace-normal break-words max-w-[205px]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {resolvedSource.supplierName ? (
                                  resolvedSource.canNavigateToSupplier && onOpenSupplier ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenSupplier(resolvedSource.supplierId);
                                      }}
                                      className="inline-flex items-start gap-1 px-2 py-1 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 hover:border-[#0F766E] text-[#0F766E] dark:text-teal-400 border border-[#EAE0C8] dark:border-slate-700 text-[11px] font-bold transition-colors leading-snug text-left cursor-pointer"
                                    >
                                      <Building2 className="w-3 h-3 shrink-0 mt-0.5" />
                                      <span className="break-words">{resolvedSource.supplierName}</span>
                                    </button>
                                  ) : (
                                    <span className="inline-flex items-start gap-1 px-2 py-1 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 text-[11px] font-semibold leading-snug break-words">
                                      <Building2 className="w-3 h-3 shrink-0 mt-0.5 text-[#0F766E]" />
                                      <span>{resolvedSource.supplierName}</span>
                                    </span>
                                  )
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-medium">
                                    {isBn ? 'নিজস্ব স্টক' : 'Own Stock'}
                                  </span>
                                )}

                                {safeSourceHref && (
                                  <a
                                    href={safeSourceHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0F766E] hover:bg-[#0B5D56] text-white text-[10px] font-bold transition-colors whitespace-nowrap"
                                    title={isBn ? 'সাপ্লায়ারের প্রোডাক্ট লিংক খুলুন' : 'Open supplier link'}
                                  >
                                    <span>{isBn ? 'খুলুন' : 'Open'}</span>
                                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                  </a>
                                )}
                              </div>
                            </td>
                          );
                        })()}

                        {/* 9. Dates (Created + Updated with BOTH Date AND Time) */}
                        <td className="py-2.5 px-2.5 align-top whitespace-nowrap text-[10.5px] tabular-nums">
                          <div className="space-y-1">
                            <div>
                              <span className="text-[9.5px] font-semibold text-slate-400 mr-1">
                                {isBn ? 'তৈরি:' : 'Created:'}
                              </span>
                              <span className="font-semibold text-slate-700 dark:text-slate-200">
                                {createdDt.hasValue ? createdDt.date : '—'}
                              </span>
                              {createdDt.time && (
                                <div className="text-[10px] text-slate-500 dark:text-slate-400 pl-0">
                                  {createdDt.time}
                                </div>
                              )}
                            </div>
                            <div className="pt-0.5 border-t border-slate-100 dark:border-slate-800">
                              <span className="text-[9.5px] font-semibold text-slate-400 mr-1">
                                {isBn ? 'আপডেট:' : 'Updated:'}
                              </span>
                              <span className="font-semibold text-slate-700 dark:text-slate-200">
                                {updatedDt.hasValue ? updatedDt.date : '—'}
                              </span>
                              {updatedDt.time && (
                                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                  {updatedDt.time}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* 10. Actions — Labelled Edit/Duplicate/Copy + separate red Delete */}
                        <td
                          className="py-2.5 px-3 align-top text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <div className="inline-flex items-center gap-1">
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => onOpenEditProduct(product)}
                                  className="px-2 py-1 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-[10.5px] font-bold text-[#0F766E] dark:text-teal-400 hover:bg-[#FFF9EC] dark:hover:bg-slate-700 transition-colors inline-flex items-center gap-1 cursor-pointer"
                                  title={isBn ? 'পণ্য এডিট করুন' : 'Edit Product'}
                                >
                                  <Edit2 className="w-3 h-3 shrink-0" />
                                  <span>{isBn ? 'এডিট' : 'Edit'}</span>
                                </button>
                              )}
                              {canCreate && (
                                <button
                                  type="button"
                                  onClick={() => onDuplicateProduct(product)}
                                  className="px-2 py-1 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#0F766E] hover:text-[#0F766E] transition-colors inline-flex items-center gap-1 cursor-pointer"
                                  title={isBn ? 'কপি করে নতুন পণ্য' : 'Duplicate Product'}
                                >
                                  <CopyPlus className="w-3 h-3 shrink-0" />
                                  <span>{isBn ? 'ডুপ্লিকেট' : 'Duplicate'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleCopyAdLink(product)}
                                className="px-2 py-1 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#0F766E] hover:text-[#0F766E] transition-colors inline-flex items-center gap-1 cursor-pointer"
                                title={isBn ? 'অ্যাড লিংক কপি করুন' : 'Copy Product Ad Link'}
                              >
                                <Copy className="w-3 h-3 shrink-0" />
                                <span>{isBn ? 'কপি' : 'Copy'}</span>
                              </button>
                            </div>
                            {canDelete && (
                              <span className="pl-1.5 ml-0.5 border-l border-[#EAE0C8] dark:border-slate-700">
                                <button
                                  type="button"
                                  onClick={() => setProductToDelete(product)}
                                  className="px-2 py-1 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-[10.5px] font-bold text-[#BE123C] dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors inline-flex items-center gap-1 cursor-pointer"
                                  title={isBn ? 'পণ্য মুছুন' : 'Delete Product'}
                                >
                                  <Trash2 className="w-3 h-3 shrink-0" />
                                  <span>{isBn ? 'ডিলিট' : 'Delete'}</span>
                                </button>
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Improvements (B): Read-only Description Preview Row */}
                      {isExpanded && (
                        <tr className="bg-[#FFF9EC]/70 dark:bg-slate-800/50">
                          <td colSpan={visibleColCount} className="px-4 py-3">
                            <div className="flex items-start justify-between gap-4">
                              <div className="space-y-1.5 max-w-3xl">
                                <p className="text-[11px] font-bold text-[#0F766E] dark:text-teal-400">
                                  {isBn ? 'পণ্যের বিবরণ (শুধু পড়ার জন্য)' : 'Product Description (Read-only)'}
                                </p>
                                {product.shortDescription && (
                                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                    <FormattedText content={product.shortDescription} className="text-xs" />
                                  </div>
                                )}
                                <div className="text-xs text-slate-700 dark:text-slate-300 max-h-48 overflow-y-auto">
                                  {descPreviewText ? (
                                    <FormattedText content={descPreviewText} className="text-xs" />
                                  ) : (
                                    <span>
                                      {isBn
                                        ? 'এই পণ্যের কোনো বিবরণ যুক্ত করা হয়নি।'
                                        : 'No description provided for this product.'}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setExpandedDescriptionId(null)}
                                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                                aria-label={isBn ? 'বন্ধ করুন' : 'Close preview'}
                              >
                                <X className="w-4 h-4" />
                              </button>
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

        {/* Mobile View: Stacked 360px-safe Cards (zero horizontal overflow) */}
        <div className="md:hidden divide-y divide-[#EAE0C8] dark:divide-slate-800">
          {paginatedProducts.length > 0 && (
            <div className="px-3.5 py-2.5 bg-[#FFF9EC]/60 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-slate-600 dark:text-slate-300">
                {isBn ? 'রিটার্ন অনুযায়ী সাজান:' : 'Sort returns:'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleReturnColumnSort('returns')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${
                    productSort.key === 'returns'
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-[#EAE0C8] dark:border-slate-700'
                  }`}
                >
                  <span>{isBn ? 'রিটার্ন' : 'Returns'}</span>
                  {productSort.key === 'returns' &&
                    (productSort.dir === 'asc' ? (
                      <ArrowUp className="w-3 h-3" />
                    ) : (
                      <ArrowDown className="w-3 h-3" />
                    ))}
                </button>
                <button
                  type="button"
                  onClick={() => toggleReturnColumnSort('returnRate')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${
                    productSort.key === 'returnRate'
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-[#EAE0C8] dark:border-slate-700'
                  }`}
                >
                  <span>{isBn ? 'রিটার্ন রেট (%)' : 'Return Rate (%)'}</span>
                  {productSort.key === 'returnRate' &&
                    (productSort.dir === 'asc' ? (
                      <ArrowUp className="w-3 h-3" />
                    ) : (
                      <ArrowDown className="w-3 h-3" />
                    ))}
                </button>
              </div>
            </div>
          )}
          {paginatedProducts.length === 0 ? (
            <div className="py-12 px-4 text-center text-slate-500 dark:text-slate-400 text-xs">
              <Package className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
              <p className="font-bold text-sm text-slate-700 dark:text-slate-200">
                {products.length === 0 && !hasActiveFilters
                  ? isBn
                    ? 'কোনো পণ্য নেই'
                    : 'No products yet'
                  : isBn
                  ? 'কোনো পণ্য পাওয়া যায়নি'
                  : 'No products found'}
              </p>
              {products.length === 0 && !hasActiveFilters && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {isBn
                    ? 'নতুন পণ্য যোগ করতে উপরের "নতুন পণ্য" বাটনে ক্লিক করুন।'
                    : 'Click "Add Product" above to add your first product.'}
                </p>
              )}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="mt-3 px-4 py-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                >
                  {isBn ? 'সব ফিল্টার মুছুন' : 'Reset Filters'}
                </button>
              )}
              {IS_TEST_ENV && isSuperAdmin && products.length === 0 && !hasActiveFilters && (
                <div className="mt-4 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    data-testid="test-only-seed-products-btn-mobile"
                    disabled={isSeedingTestCatalog}
                    onClick={handleTriggerTestSeedCatalog}
                    className="px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {isSeedingTestCatalog
                      ? isBn
                        ? 'টেস্ট ডেটা লোড হচ্ছে...'
                        : 'Loading test data...'
                      : isBn
                      ? 'টেস্ট ডেটা লোড করুন (শুধুমাত্র TEST মোড)'
                      : 'Load Test Seed Data (TEST mode only)'}
                  </button>
                  {testSeedNotice && (
                    <p
                      className={`text-xs font-semibold ${
                        testSeedNotice.ok ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {testSeedNotice.text}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            paginatedProducts.map((product) => {
              const cost = product.costPrice || Math.round(product.price * 0.75);
              const margin = product.price - cost;
              const marginPercent = product.price > 0 ? Math.round((margin / product.price) * 100) : 0;
              const stat = productActivityCounters[product.id];
              const cartQty = stat?.cartCount || 0;
              const orderUnits = stat?.orderUnits || 0;
              const orderCount = stat?.orderCount || 0;
              const retStat = productReturnSummaries.byProductId[product.id];
              const retCount = retStat?.returnedUnits || 0;
              const retRate = retStat?.returnRatePct || 0;
              const retRateLabel =
                retRate === 0
                  ? isBn
                    ? '০%'
                    : '0%'
                  : `${isBn ? toBnDigits(retRate.toFixed(1)) : retRate.toFixed(1)}%`;
              const missingImg = isProductMissingImage(product);
              const secondLevel = (product.subcategory || '').trim();
              const thirdLevel = (product.subSubcategory || product.childSubcategory || '').trim();
              const isExpanded = expandedDescriptionId === product.id;
              const descPreviewText = (product.description || product.shortDescription || '').trim();
              const displayBrand = renderDisplayBrand(product);
              const mobileCreated = formatDhakaDateTimeParts(product.createdAt, isBn);
              const mobileUpdated = formatDhakaDateTimeParts(product.updatedAt, isBn);
              const mStockQty = getAuthoritativeProductStock(product);
              const mStockStatus = getProductStockStatus(product);
              const mIsUntracked = isProductStockUntracked(product);
              const mIsPlaceholder = !mIsUntracked && isPlaceholderStock999(product);
              const mIsLow =
                mStockStatus === 'in_stock' &&
                !mIsUntracked &&
                !mIsPlaceholder &&
                mStockQty > 0 &&
                mStockQty <= lowStockThreshold;
              const mTestFlag = detectTestProductFlag(product);
              const mHighlightClass = mTestFlag.isTest
                ? 'bg-violet-50/40 dark:bg-violet-950/15 border-l-2 border-l-violet-500'
                : mIsPlaceholder
                ? 'bg-amber-50/35 dark:bg-amber-950/10 border-l-2 border-l-[#F2A007]'
                : mIsLow
                ? 'bg-amber-50/25 dark:bg-amber-950/10 border-l-2 border-l-amber-400'
                : '';

              return (
                <div
                  key={product.id}
                  onClick={() => onOpenProductPerformance(product)}
                  className={`p-3.5 space-y-2.5 hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer ${mHighlightClass}`}
                >
                  {/* Top: Image + Name + SKU + Category Path */}
                  <div className="flex items-start gap-2.5 min-w-0">
                    <ProductListThumb
                      product={product}
                      isBn={isBn}
                      sizeClassName="w-12 h-12 rounded-xl"
                      onMissingChange={(missing) => handleProductThumbMissing(product.id, missing)}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900 dark:text-white text-xs leading-snug line-clamp-2 break-words">
                        {product.name || (isBn ? 'নামহীন পণ্য' : 'Untitled Product')}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap text-[10px]">
                        <span className="font-mono font-bold text-slate-700 dark:text-slate-300 bg-[#FFF9EC] dark:bg-slate-800 px-1.5 py-0.5 rounded border border-[#EAE0C8] dark:border-slate-700">
                          #{product.sku || '—'}
                        </span>
                        {mTestFlag.isTest && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-bold bg-violet-100 text-violet-800 border border-violet-300">
                            <FlaskConical className="w-2.5 h-2.5 shrink-0" />
                            <span>{isBn ? 'টেস্ট' : 'Test'}</span>
                          </span>
                        )}
                        {mIsPlaceholder && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-bold bg-[#FEF7E6] text-amber-900 border border-[#F2A007]/60">
                            <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                            <span>{isBn ? '৯৯৯?' : 'Placeholder'}</span>
                          </span>
                        )}
                        {mIsLow && (
                          <span className="px-1.5 py-0.5 rounded font-bold bg-amber-50 text-amber-800 border border-amber-300">
                            {isBn ? 'কম স্টক' : 'Low'}
                          </span>
                        )}
                        {product.isPreOrder && (
                          <span
                            data-testid="admin-product-preorder-label-mobile"
                            className="px-1.5 py-0.5 rounded font-bold bg-[#F2A007] text-[#1B1B1B]"
                          >
                            প্রি অর্ডার
                          </span>
                        )}
                        {(product.publishStatus === 'draft' || product.status === 'draft') && (
                          <span className="px-1.5 py-0.5 rounded font-bold bg-amber-100 text-amber-900 border border-amber-300">
                            {isBn ? 'খসড়া' : 'Draft'}
                          </span>
                        )}
                        {missingImg && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-bold bg-rose-50 dark:bg-rose-950/50 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                            title={isBn ? 'পণ্যের ছবি অনুপস্থিত বা লোড হয়নি' : 'Product image is missing or broken'}
                          >
                            <ImageOff className="w-2.5 h-2.5 shrink-0" />
                            <span>{isBn ? 'ছবি নেই' : 'No image'}</span>
                          </span>
                        )}
                        {displayBrand !== '—' && (
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">
                            {displayBrand}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 break-words">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          {product.category || '—'}
                        </span>
                        {' › '}
                        <span>{secondLevel || '—'}</span>
                        {' › '}
                        <span className={thirdLevel ? 'text-[#0F766E] dark:text-teal-400 font-semibold' : 'text-slate-400'}>
                          {thirdLevel || '—'}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Badges, Always-visible Cart/Order Activity, & Stock */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {renderBadgePill(product)}
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-[#EAE0C8] dark:border-slate-700 text-[10px] font-semibold tabular-nums"
                        title={
                          isBn
                            ? `কার্ট অ্যাক্টিভিটি: ${formatNum(cartQty, true)} ইউনিট · অর্ডার: ${formatNum(orderUnits, true)} ইউনিট (${formatNum(orderCount, true)}টি সক্রিয়/ডেলিভার্ড অর্ডার; বাতিল/ফেরত/স্প্যাম/টেস্ট বাদে)`
                            : `Cart activity: ${cartQty} units · Orders: ${orderUnits} units (${orderCount} active/delivered orders; excludes Cancelled/Returned/Spam/Test)`
                        }
                      >
                        {isBn
                          ? `কার্ট: ${formatNum(cartQty, true)} · অর্ডার: ${formatNum(orderUnits, true)}`
                          : `Cart: ${cartQty} · Ord: ${orderUnits}`}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-50/70 dark:bg-orange-950/30 text-orange-800 dark:text-orange-300 border border-orange-200/80 dark:border-orange-800 text-[10px] font-semibold tabular-nums">
                        {isBn
                          ? `রিটার্ন: ${formatNum(retCount, true)} · রিটার্ন রেট: ${retRateLabel}`
                          : `Returns: ${retCount} · Rate: ${retRateLabel}`}
                      </span>
                    </div>
                    {renderStockCell(product)}
                  </div>

                  {/* Source (RBAC-gated) + Dates */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                    {canViewSupplier ? (() => {
                      const resolvedMobileSource = resolveProductAssignedSupplier(
                        product,
                        suppliers,
                        sourcingLocations
                      );
                      const safeMobileHref = getSafeExternalHref(resolvedMobileSource.supplierProductUrl);
                      return (
                        <div className="min-w-0 flex flex-wrap items-center gap-1.5 break-words">
                          <span className="font-semibold text-slate-500">{isBn ? 'সোর্স:' : 'Source:'}</span>
                          {resolvedMobileSource.supplierName ? (
                            resolvedMobileSource.canNavigateToSupplier && onOpenSupplier ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenSupplier(resolvedMobileSource.supplierId);
                                }}
                                className="font-bold text-[#0F766E] dark:text-teal-400 hover:underline break-words cursor-pointer"
                              >
                                {resolvedMobileSource.supplierName}
                              </button>
                            ) : (
                              <span className="font-semibold text-slate-700 dark:text-slate-200">
                                {resolvedMobileSource.supplierName}
                              </span>
                            )
                          ) : (
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {isBn ? 'নিজস্ব স্টক' : 'Own Stock'}
                            </span>
                          )}
                          {safeMobileHref && (
                            <a
                              href={safeMobileHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0F766E] text-white text-[10px] font-bold whitespace-nowrap"
                            >
                              <span>{isBn ? 'খুলুন' : 'Open'}</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                            </a>
                          )}
                        </div>
                      );
                    })() : <span />}
                    <div className="text-[10px] text-slate-500 shrink-0 tabular-nums space-y-0.5 text-right">
                      <div>
                        <span className="font-semibold text-slate-400">{isBn ? 'তৈরি: ' : 'Created: '}</span>
                        <span>{mobileCreated.full}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-slate-400">{isBn ? 'আপডেট: ' : 'Updated: '}</span>
                        <span>{mobileUpdated.full}</span>
                      </div>
                    </div>
                  </div>

                  {/* Description Preview Expandable */}
                  <div onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setExpandedDescriptionId(isExpanded ? null : product.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] dark:text-teal-400 cursor-pointer"
                    >
                      <FileText className="w-3 h-3" />
                      <span>
                        {isExpanded
                          ? isBn
                            ? 'বিবরণ লুকান'
                            : 'Hide Description'
                          : isBn
                          ? 'বিবরণ দেখুন'
                          : 'Preview Description'}
                      </span>
                    </button>
                    {isExpanded && (
                      <div className="mt-1.5 p-2.5 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 max-h-44 overflow-y-auto">
                        {descPreviewText ? (
                          <FormattedText content={descPreviewText} className="text-xs" />
                        ) : (
                          <span>{isBn ? 'এই পণ্যের কোনো বিবরণ নেই।' : 'No description provided.'}</span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Price (+ Staff Cost only when Super Admin toggle is ON) & Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FFF9EC]/70 dark:bg-slate-800/60 p-2.5 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs">
                    <div className="tabular-nums">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-900 dark:text-white text-sm">
                          {formatTaka(product.price, isBn)}
                        </span>
                        {product.originalPrice > product.price && (
                          <span className="text-[10px] text-slate-400 line-through">
                            {formatTaka(product.originalPrice, isBn)}
                          </span>
                        )}
                        {getEffectiveDiscountPercent(product) > 0 && (
                          <span className="px-1 py-0.5 rounded bg-rose-50 text-[#BE123C] text-[9px] font-bold">
                            -{formatNum(getEffectiveDiscountPercent(product), isBn)}%
                          </span>
                        )}
                      </div>
                      {staffCostVisible && (
                        <div className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                          {isBn ? 'খরচ:' : 'Cost:'} {formatTaka(cost, isBn)}{' '}
                          <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                            (+{formatTaka(margin, isBn)} / {formatNum(marginPercent, isBn)}%)
                          </span>
                        </div>
                      )}
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => onOpenEditProduct(product)}
                          className="px-2.5 py-1.5 rounded-lg text-[#0F766E] dark:text-teal-400 bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>{isBn ? 'এডিট' : 'Edit'}</span>
                        </button>
                      )}
                      {canCreate && (
                        <button
                          type="button"
                          onClick={() => onDuplicateProduct(product)}
                          className="px-2.5 py-1.5 rounded-lg text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CopyPlus className="w-3 h-3" />
                          <span>{isBn ? 'ডুপ্লিকেট' : 'Duplicate'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopyAdLink(product)}
                        className="px-2.5 py-1.5 rounded-lg text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{isBn ? 'কপি' : 'Copy'}</span>
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setProductToDelete(product)}
                          className="ml-auto px-2.5 py-1.5 rounded-lg text-[#BE123C] bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{isBn ? 'ডিলিট' : 'Delete'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Compact Pagination & Count Footer */}
        <div className="p-3 sm:px-4 bg-[#FFF9EC] dark:bg-slate-800/90 border-t border-[#EAE0C8] dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="tabular-nums">
              {isBn ? (
                <>
                  দেখানো হচ্ছে{' '}
                  <strong className="font-bold text-slate-900 dark:text-white">
                    {formatNum(totalFilteredCount === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1, true)}
                  </strong>
                  –
                  <strong className="font-bold text-slate-900 dark:text-white">
                    {formatNum(Math.min(safeCurrentPage * pageSize, totalFilteredCount), true)}
                  </strong>{' '}
                  / মোট{' '}
                  <strong className="font-bold text-slate-900 dark:text-white">
                    {formatNum(totalFilteredCount, true)}
                  </strong>
                  টি পণ্য
                </>
              ) : (
                <>
                  Showing{' '}
                  <strong className="font-bold text-slate-900 dark:text-white">
                    {totalFilteredCount === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1}
                  </strong>{' '}
                  to{' '}
                  <strong className="font-bold text-slate-900 dark:text-white">
                    {Math.min(safeCurrentPage * pageSize, totalFilteredCount)}
                  </strong>{' '}
                  of <strong className="font-bold text-slate-900 dark:text-white">{totalFilteredCount}</strong> products
                </>
              )}
            </span>

            <div className="flex items-center gap-1.5 sm:pl-3 sm:border-l border-[#EAE0C8] dark:border-slate-700 text-slate-500 dark:text-slate-400">
              <span>{isBn ? 'প্রতি পৃষ্ঠায়:' : 'Per page:'}</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                aria-label={isBn ? 'প্রতি পৃষ্ঠায় পণ্য সংখ্যা' : 'Products per page'}
                className="px-2 py-1 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-[#0F766E]"
              >
                <option value={15}>{isBn ? '১৫' : '15'}</option>
                <option value={30}>{isBn ? '৩০' : '30'}</option>
                <option value={50}>{isBn ? '৫০' : '50'}</option>
                <option value={9999}>{isBn ? 'সব' : 'All'}</option>
              </select>
            </div>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safeCurrentPage === 1}
                className="px-2.5 py-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-[#0F766E] disabled:opacity-40 disabled:cursor-not-allowed font-medium text-xs flex items-center gap-1 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>{isBn ? 'পূর্ববর্তী' : 'Prev'}</span>
              </button>

              <span className="px-2.5 py-1 font-bold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 rounded-lg border border-[#EAE0C8] dark:border-slate-700 tabular-nums">
                {isBn
                  ? `পৃষ্ঠা ${formatNum(safeCurrentPage, true)} / ${formatNum(totalPages, true)}`
                  : `Page ${safeCurrentPage} of ${totalPages}`}
              </span>

              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safeCurrentPage === totalPages}
                className="px-2.5 py-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-[#0F766E] disabled:opacity-40 disabled:cursor-not-allowed font-medium text-xs flex items-center gap-1 transition-colors cursor-pointer"
              >
                <span>{isBn ? 'পরবর্তী' : 'Next'}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {productToDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mb-4">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900">Delete Product?</h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Are you sure you want to permanently delete <strong className="text-slate-800">{productToDelete.name}</strong> ({productToDelete.sku}) from KenaX BD? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2.5 mt-6">
              <button
                onClick={() => setProductToDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onDeleteProduct(productToDelete.id);
                  setProductToDelete(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
