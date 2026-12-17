import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  CopyPlus,
  Edit3,
  ExternalLink,
  Eye,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Link2,
  Monitor,
  PackagePlus,
  Palette,
  Phone,
  Plus,
  Power,
  Save,
  Search,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Star,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { WhatsAppIcon as SiWhatsapp } from '../common/BrandSocialIcons';
import type {
  Category,
  IncompleteOrderRecord,
  LandingPageRecord,
  LandingPageSectionKey,
  LandingPageStandaloneVariant,
  LandingPageStatus,
  LandingPageTemplateId,
  LandingPageTrustFactId,
  Order,
  Product,
  SiteSettings,
  StaffUser,
  UserRole,
} from '../../types/index.ts';
import {
  DEFAULT_LANDING_PAGE_SECTION_ORDER,
  LANDING_PAGE_SECTION_LABELS_BN,
  LANDING_PAGE_TEMPLATES,
  LANDING_PAGE_THEME_PRESETS,
  buildLandingPagePublicUrl,
  computeLandingPageStats,
  doesOrderBelongToLandingPage,
  generateLandingPageSlug,
  getDefaultLandingPageDraft,
  getIncompleteStageLabelBn,
  getRealStoreTrustFacts,
  isGibberishLandingPageSlug,
  isIncompleteOrderExpired,
  isRealNonTestOrder,
  resolveAdsConnectionStatus,
  resolveLandingPageEffectiveProduct,
  sanitizeLandingPageSlugTyping,
  toBanglaDigits,
  validateLandingPageSlug,
} from '../../lib/landingPageHelpers';
import { findActiveLandingPageForProduct } from '../../lib/landingPageRouteUtils';
import { isLandingPageContentIncomplete } from '../../utils/catalogueSanitizer';
import { compressImage } from '../../lib/firebase';
import { fetchGatedTabs, type GatedTabsSnapshot } from '../../lib/integrationsApiClient';
import { hasPermission } from '../../lib/permissions';
import { getOptimizedImageUrl, handleImageError } from '../../utils/imageOptimizer';
import { formatBanglaOrderDateTime } from '../../utils/orderStatusMachine';
import { normalizeBDPhoneNumber } from '../../utils/phoneUtils';
import { ProductLandingPageView } from '../ProductLandingPageView';
import { buildAdminUrlWithDestination } from '../../utils/adminRoutingGuard';
import {
  loadLandingPagePreviewDevice,
  loadUserViewMode,
  saveLandingPagePreviewDevice,
  saveUserViewMode,
  type AdminListViewMode,
  type LandingPagePreviewDevice,
} from '../../utils/viewModePreference';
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

export interface AdminLandingPagesProps {
  landingPages: LandingPageRecord[];
  incompleteOrders: IncompleteOrderRecord[];
  orders: Order[];
  products: Product[];
  categories: Category[];
  settings: SiteSettings;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  userScope?: string;
  onSaveLandingPage: (page: LandingPageRecord) => Promise<LandingPageRecord | void> | void;
  onDeleteLandingPage: (pageId: string) => Promise<void> | void;
  onCreateStoreProduct: (product: Product) => Promise<Product | void> | void;
  onOpenOrder?: (orderId: string) => void;
  onOpenInStore?: (page: LandingPageRecord) => void;
  onConvertIncompleteToOrder?: (lead: IncompleteOrderRecord) => void;
  onDeleteIncompleteOrder?: (leadId: string) => Promise<void> | void;
  onRecordAudit?: (action: string, module: string, targetId: string, details: string) => void;
}

type DetailTabId = 'summary' | 'design' | 'analytics' | 'incomplete';
type SortOption = 'newest' | 'most_orders';
type StatusFilterOption = 'all' | LandingPageStatus;

const STATUS_META: Record<LandingPageStatus, { labelBn: string; badgeClass: string }> = {
  draft: {
    labelBn: 'খসড়া',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  active: {
    labelBn: 'লাইভ',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  closed: {
    labelBn: 'বন্ধ',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি'));
    reader.readAsDataURL(file);
  });
}

const ScaledLivePreviewFrame: React.FC<{
  device: LandingPagePreviewDevice;
  children: React.ReactNode;
}> = ({ device, children }) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState<number>(0);
  const [contentHeight, setContentHeight] = useState<number>(0);

  const virtualWidth = device === 'desktop' ? 1024 : 375;

  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl || typeof ResizeObserver === 'undefined') return;
    const updateStage = () => {
      const nextWidth = stageEl.clientWidth;
      if (nextWidth > 0) setStageWidth(nextWidth);
    };
    updateStage();
    const ro = new ResizeObserver(updateStage);
    ro.observe(stageEl);
    return () => ro.disconnect();
  }, [device]);

  useEffect(() => {
    const contentEl = contentRef.current;
    if (!contentEl || typeof ResizeObserver === 'undefined') return;
    const updateHeight = () => {
      const nextHeight = contentEl.scrollHeight || contentEl.offsetHeight;
      if (nextHeight > 0) setContentHeight(nextHeight);
    };
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(contentEl);
    return () => ro.disconnect();
  }, [device, children]);

  const scale = stageWidth > 0 ? Math.min(1, stageWidth / virtualWidth) : 1;
  const displayWidth =
    stageWidth > 0 ? Math.min(stageWidth, Math.floor(virtualWidth * scale)) : virtualWidth;
  const displayHeight = contentHeight > 0 ? Math.ceil(contentHeight * scale) : undefined;

  return (
    <div ref={stageRef} className="w-full min-w-0 flex justify-center overflow-x-hidden">
      <div
        className="bg-white rounded-xl overflow-hidden border border-slate-300 shadow-md shrink-0"
        style={{
          width: `${displayWidth}px`,
          maxWidth: '100%',
          height: displayHeight ? `${displayHeight}px` : 'auto',
        }}
      >
        <div
          ref={contentRef}
          style={{
            width: `${virtualWidth}px`,
            transform: scale < 1 ? `scale(${scale})` : undefined,
            transformOrigin: 'top left',
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};

export const AdminLandingPages: React.FC<AdminLandingPagesProps> = ({
  landingPages = [],
  incompleteOrders = [],
  orders = [],
  products = [],
  categories = [],
  settings,
  currentRole,
  currentStaff,
  userScope,
  onSaveLandingPage,
  onDeleteLandingPage,
  onCreateStoreProduct,
  onOpenOrder,
  onOpenInStore,
  onConvertIncompleteToOrder,
  onDeleteIncompleteOrder,
  onRecordAudit,
}) => {
  const effectiveUserScope = userScope || currentStaff?.id || currentStaff?.email || currentRole;

  const canManagePages =
    currentRole === 'super_admin' ||
    currentRole === 'admin' ||
    currentRole === 'manager' ||
    hasPermission(currentRole, currentStaff?.permissions, 'landing_pages.view');

  const initialLpListSnap = useMemo(() => {
    const navSnap = loadNavViewSnapshot(getCurrentNavId())?.lpListState;
    if (navSnap) return navSnap;
    return loadRouteStateFallback<Record<string, any>>('admin:landing-pages');
  }, []);

  const [selectedPageId, setSelectedPageId] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('lpId') || null;
    } catch {
      return null;
    }
  });
  const [detailTab, setDetailTab] = useState<DetailTabId>(() => {
    try {
      const t = new URLSearchParams(window.location.search).get('lpTab') as DetailTabId | null;
      if (t === 'summary' || t === 'design' || t === 'analytics' || t === 'incomplete') return t;
    } catch {}
    return 'summary';
  });
  const [searchQuery, setSearchQuery] = useState<string>(initialLpListSnap?.searchQuery || '');
  const [sortBy, setSortBy] = useState<SortOption>(initialLpListSnap?.sortBy || 'newest');
  const [statusFilter, setStatusFilter] = useState<StatusFilterOption>(
    initialLpListSnap?.statusFilter || 'all'
  );
  const [copiedPageId, setCopiedPageId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  // Create Modal state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [newProductSource, setNewProductSource] = useState<'store' | 'standalone'>('store');
  const [storeSearchQuery, setStoreSearchQuery] = useState('');
  const [pickedStoreProductId, setPickedStoreProductId] = useState<string>('');
  const [standaloneName, setStandaloneName] = useState('');
  const [standalonePrice, setStandalonePrice] = useState('');
  const [standaloneOldPrice, setStandaloneOldPrice] = useState('');
  const [standaloneDescription, setStandaloneDescription] = useState('');
  const [standaloneStockText, setStandaloneStockText] = useState('');
  const [standalonePhotos, setStandalonePhotos] = useState<string[]>([]);
  const [standalonePhotoUrlInput, setStandalonePhotoUrlInput] = useState('');
  const [standaloneVariants, setStandaloneVariants] = useState<LandingPageStandaloneVariant[]>([]);
  const [newVariantLabel, setNewVariantLabel] = useState('');
  const [newVariantPrice, setNewVariantPrice] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Standalone -> Store Promotion Modal
  const [promotePage, setPromotePage] = useState<LandingPageRecord | null>(null);
  const [promoteCategory, setPromoteCategory] = useState<string>('');
  const [promoteStock, setPromoteStock] = useState<string>('50');
  const [promoteSku, setPromoteSku] = useState<string>('');
  const [isPromoting, setIsPromoting] = useState(false);

  // Delete Confirm Modal
  const [deleteTargetPage, setDeleteTargetPage] = useState<LandingPageRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [viewMode, setViewMode] = useState<AdminListViewMode>(() =>
    loadUserViewMode('landing-pages', effectiveUserScope)
  );
  useEffect(() => {
    setViewMode(loadUserViewMode('landing-pages', effectiveUserScope));
  }, [effectiveUserScope]);

  const handleChangeViewMode = (mode: AdminListViewMode) => {
    setViewMode(mode);
    saveUserViewMode('landing-pages', mode, effectiveUserScope);
  };

  // Full Preview Modal & Inline Live Preview Device (remembered per user)
  const [previewModalPage, setPreviewModalPage] = useState<LandingPageRecord | null>(null);
  const [previewDevice, setPreviewDevice] = useState<LandingPagePreviewDevice>(() =>
    loadLandingPagePreviewDevice(effectiveUserScope)
  );
  useEffect(() => {
    setPreviewDevice(loadLandingPagePreviewDevice(effectiveUserScope));
  }, [effectiveUserScope]);

  const handleChangePreviewDevice = (device: LandingPagePreviewDevice) => {
    setPreviewDevice(device);
    saveLandingPagePreviewDevice(device, effectiveUserScope);
  };

  const [mobileDesignPane, setMobileDesignPane] = useState<'editor' | 'preview'>('editor');

  // Detail Design Draft state
  const [draft, setDraft] = useState<LandingPageRecord | null>(null);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [designSlugError, setDesignSlugError] = useState<string | null>(null);
  const [isSlugUnlocked, setIsSlugUnlocked] = useState(false);
  const designSlugInputRef = useRef<HTMLInputElement | null>(null);
  const [activeConflictModal, setActiveConflictModal] = useState<{
    targetPage: LandingPageRecord;
    existingActivePage: LandingPageRecord;
    productName: string;
    mode: 'activate' | 'save' | 'create';
  } | null>(null);
  const [isResolvingConflict, setIsResolvingConflict] = useState(false);
  const [similarProductSearch, setSimilarProductSearch] = useState('');
  const [gatedTabs, setGatedTabs] = useState<GatedTabsSnapshot['gatedTabs'] | null>(null);

  const lpListStateRef = useRef<Record<string, any>>({});
  lpListStateRef.current = { searchQuery, sortBy, statusFilter };

  useEffect(() => {
    const lpListState = { searchQuery, sortBy, statusFilter };
    saveRouteStateFallback('admin:landing-pages', lpListState);
    if (!selectedPageId) {
      saveNavViewSnapshot(getCurrentNavId(), { lpListState });
    }
  }, [searchQuery, sortBy, statusFilter, selectedPageId]);

  useEffect(() => {
    const onLpPopState = (event: PopStateEvent) => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('tab') !== 'landing-pages') return;
        const urlLpId = params.get('lpId');
        const urlLpTab = params.get('lpTab') as DetailTabId | null;
        if (urlLpId) {
          setSelectedPageId(urlLpId);
          setDetailTab(
            urlLpTab === 'summary' || urlLpTab === 'design' || urlLpTab === 'analytics' || urlLpTab === 'incomplete'
              ? urlLpTab
              : 'summary'
          );
        } else {
          setSelectedPageId(null);
          setDraft(null);
          const snap = loadNavViewSnapshot((event.state as any)?.__knxNavId || getCurrentNavId());
          if (snap?.lpListState) {
            if (typeof snap.lpListState.searchQuery === 'string') setSearchQuery(snap.lpListState.searchQuery);
            if (snap.lpListState.sortBy) setSortBy(snap.lpListState.sortBy);
            if (snap.lpListState.statusFilter) setStatusFilter(snap.lpListState.statusFilter);
          }
          if (snap) {
            restoreNavScroll(snap.scrollY ?? 0, snap.mainScrollTop ?? 0);
          }
        }
      } catch {}
    };
    window.addEventListener('popstate', onLpPopState);
    return () => window.removeEventListener('popstate', onLpPopState);
  }, []);

  const openLandingPageEditor = (pageId: string, tab: DetailTabId) => {
    try {
      const nextUrl = buildAdminUrlWithDestination(window.location.href, {
        tab: 'landing-pages',
        extraParams: { lpId: pageId, lpTab: tab },
      });
      pushNavHistory(nextUrl, {
        routeKey: 'admin:landing-page-editor',
        snapshotBeforeLeave: {
          view: 'admin-dashboard',
          tab: 'landing-pages',
          lpListState: lpListStateRef.current,
        },
      });
    } catch {}
    setSelectedPageId(pageId);
    setDetailTab(tab);
  };

  const handleSelectDetailTab = (tab: DetailTabId) => {
    setDetailTab(tab);
    if (!selectedPageId) return;
    try {
      const nextUrl = buildAdminUrlWithDestination(window.location.href, {
        tab: 'landing-pages',
        extraParams: { lpId: selectedPageId, lpTab: tab },
      });
      replaceNavHistory(nextUrl, {
        routeKey: 'admin:landing-page-editor',
        snapshotPatch: { lpId: selectedPageId, lpTab: tab },
      });
    } catch {}
  };

  useHistoryModal(isCreateModalOpen, () => setIsCreateModalOpen(false), 'lp-create-modal');
  useHistoryModal(Boolean(promotePage), () => setPromotePage(null), 'lp-promote-modal');
  useHistoryModal(Boolean(deleteTargetPage), () => setDeleteTargetPage(null), 'lp-delete-modal');
  useHistoryModal(Boolean(previewModalPage), () => setPreviewModalPage(null), 'lp-preview-modal');

  const showToast = (text: string, tone: 'success' | 'error' = 'success') => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3000);
  };

  useEffect(() => {
    let active = true;
    fetchGatedTabs()
      .then((res) => {
        if (active && res?.ok && res.gatedTabs) {
          setGatedTabs(res.gatedTabs);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const adsMatrix = useMemo(
    () => resolveAdsConnectionStatus(settings, gatedTabs),
    [settings, gatedTabs]
  );

  const realTrustFacts = useMemo(
    () => getRealStoreTrustFacts(settings),
    [settings]
  );

  const selectedPage = useMemo(
    () => landingPages.find((p) => p.id === selectedPageId) || null,
    [landingPages, selectedPageId]
  );

  // Sync draft when switching selected page or tab
  useEffect(() => {
    setDesignSlugError(null);
    setIsSlugUnlocked(false);
    if (selectedPage) {
      setDraft(JSON.parse(JSON.stringify(selectedPage)));
    } else {
      setDraft(null);
    }
  }, [selectedPage?.id]);

  // Precompute stats per page from real orders + incomplete leads
  const statsByPageId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeLandingPageStats>>();
    for (const lp of landingPages) {
      map.set(lp.id, computeLandingPageStats(lp, orders, incompleteOrders));
    }
    return map;
  }, [landingPages, orders, incompleteOrders]);

  // Top KPI summary across all created landing pages (real non-test orders only)
  const kpiSummary = useMemo(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayMs = todayStart.getTime();

    const totalPages = landingPages.length;
    const livePages = landingPages.filter((p) => p.status === 'active').length;

    const todayPageOrders = (orders || []).filter((ord) => {
      if (!isRealNonTestOrder(ord)) return false;
      const ts = new Date(ord.createdAt || ord.orderDate || 0).getTime();
      if (!Number.isFinite(ts) || ts < todayMs) return false;
      return landingPages.some((lp) => doesOrderBelongToLandingPage(ord, lp));
    }).length;

    const todayIncomplete = (incompleteOrders || []).filter((inc) => {
      if (isIncompleteOrderExpired(inc)) return false;
      const ts = new Date(inc.createdAt || inc.updatedAt || 0).getTime();
      return Number.isFinite(ts) && ts >= todayMs;
    }).length;

    return {
      totalPages,
      livePages,
      todayPageOrders,
      todayIncomplete,
    };
  }, [landingPages, orders, incompleteOrders]);

  // Filtered & sorted list
  const visiblePages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = landingPages.filter((lp) => {
      if (statusFilter !== 'all' && lp.status !== statusFilter) return false;
      if (!q) return true;
      const eff = resolveLandingPageEffectiveProduct(lp, products);
      const prodTitle = (eff?.banglaName || eff?.name || lp.standaloneProduct?.name || '').toLowerCase();
      return (
        lp.name.toLowerCase().includes(q) ||
        lp.slug.toLowerCase().includes(q) ||
        prodTitle.includes(q)
      );
    });

    return list.sort((a, b) => {
      if (sortBy === 'most_orders') {
        const oa = statsByPageId.get(a.id)?.totalOrders || 0;
        const ob = statsByPageId.get(b.id)?.totalOrders || 0;
        if (ob !== oa) return ob - oa;
      }
      return (
        new Date(b.createdAt || b.updatedAt || 0).getTime() -
        new Date(a.createdAt || a.updatedAt || 0).getTime()
      );
    });
  }, [landingPages, searchQuery, statusFilter, sortBy, products, statsByPageId]);

  const storeProductsFiltered = useMemo(() => {
    const q = storeSearchQuery.trim().toLowerCase();
    return (products || []).filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.banglaName || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q)
      );
    });
  }, [products, storeSearchQuery]);

  const resetCreateForm = () => {
    setNewName('');
    setNewSlug('');
    setSlugTouched(false);
    setNewProductSource('store');
    setStoreSearchQuery('');
    setPickedStoreProductId('');
    setStandaloneName('');
    setStandalonePrice('');
    setStandaloneOldPrice('');
    setStandaloneDescription('');
    setStandaloneStockText('');
    setStandalonePhotos([]);
    setStandalonePhotoUrlInput('');
    setStandaloneVariants([]);
    setNewVariantLabel('');
    setNewVariantPrice('');
    setCreateError(null);
  };

  const handleCopySlugUrl = (lp: LandingPageRecord) => {
    const url = buildLandingPagePublicUrl(lp.slug);
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedPageId(lp.id);
    window.setTimeout(() => {
      setCopiedPageId((prev) => (prev === lp.id ? null : prev));
    }, 1800);
    showToast('লিংক কপি হয়েছে');
  };

  const handleCreatePageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setCreateError('ল্যান্ডিং পেজের নাম লিখুন।');
      return;
    }

    const slugCheck = validateLandingPageSlug(newSlug || trimmedName, landingPages);
    if (!slugCheck.valid) {
      setCreateError(slugCheck.errorBn || 'সঠিক লিংক লিখুন।');
      return;
    }

    let storeProd: Product | undefined;
    if (newProductSource === 'store') {
      storeProd = products.find((p) => p.id === pickedStoreProductId);
      if (!storeProd) {
        setCreateError('স্টোর থেকে একটি পণ্য বাছাই করুন।');
        return;
      }
    } else {
      if (!standaloneName.trim()) {
        setCreateError('আলাদা পণ্যের নাম লিখুন।');
        return;
      }
      const priceNum = Number(standalonePrice);
      if (!Number.isFinite(priceNum) || priceNum <= 0) {
        setCreateError('পণ্যের সঠিক দাম লিখুন।');
        return;
      }
    }

    const resolveProductDisplayName = (prodId?: string) => {
      const p = products.find((item) => item.id === prodId);
      return p?.banglaName || p?.name || 'এই পণ্য';
    };

    const draftPage = getDefaultLandingPageDraft({
      name: trimmedName,
      slug: slugCheck.normalizedSlug,
      productSource: newProductSource,
      storeProduct: storeProd || null,
      standaloneProduct:
        newProductSource === 'standalone'
          ? {
              name: standaloneName.trim(),
              banglaName: standaloneName.trim(),
              description: standaloneDescription.trim(),
              photos: standalonePhotos,
              price: Math.max(0, Number(standalonePrice) || 0),
              oldPrice:
                Number(standaloneOldPrice) > Number(standalonePrice)
                  ? Number(standaloneOldPrice)
                  : undefined,
              variants: standaloneVariants,
              stockText: standaloneStockText.trim() || undefined,
            }
          : undefined,
    });

    if (newProductSource === 'store' && storeProd) {
      const existingActive = findActiveLandingPageForProduct(storeProd.id, landingPages);
      if (existingActive) {
        setActiveConflictModal({
          targetPage: draftPage,
          existingActivePage: existingActive,
          productName: resolveProductDisplayName(storeProd.id),
          mode: 'create',
        });
        return;
      }
    }

    setIsCreating(true);
    try {
      const saved = await Promise.resolve(onSaveLandingPage(draftPage));
      const finalRecord = (saved && typeof saved === 'object' ? saved : draftPage) as LandingPageRecord;
      onRecordAudit?.(
        'Landing Page Created',
        'landing_pages',
        finalRecord.id,
        `Created landing page "${finalRecord.name}" (/lp/${finalRecord.slug})`
      );
      setIsCreateModalOpen(false);
      resetCreateForm();
      openLandingPageEditor(finalRecord.id, 'design');
      setDraft(JSON.parse(JSON.stringify(finalRecord)));
      setIsSlugUnlocked(false);
      showToast('নতুন ল্যান্ডিং পেজ তৈরি হয়েছে');
    } catch (err: any) {
      setCreateError(err?.message || 'পেজ তৈরি করা যায়নি — আবার চেষ্টা করুন।');
    } finally {
      setIsCreating(false);
    }
  };

  const cleanLandingPageForSave = (page: LandingPageRecord): LandingPageRecord => {
    const cleanFeatures = (Array.isArray(page.features) ? page.features : []).filter(
      (f) => String(f?.title || '').trim() || String(f?.detail || '').trim()
    );
    const cleanWhy = (Array.isArray(page.whyChooseUs) ? page.whyChooseUs : []).filter((w) =>
      String(w || '').trim()
    );
    const cleanQa = (Array.isArray(page.qaItems) ? page.qaItems : []).filter(
      (q) => String(q?.question || '').trim() || String(q?.answer || '').trim()
    );
    const cleanReviews = (Array.isArray(page.reviews) ? page.reviews : []).filter(
      (r) => String(r?.name || '').trim() || String(r?.comment || '').trim()
    );
    return {
      ...page,
      features: cleanFeatures,
      whyChooseUs: cleanWhy,
      qaItems: cleanQa,
      reviews: cleanReviews,
    };
  };

  const handleOpenInStorefront = (lp: LandingPageRecord) => {
    const targetPage =
      draft && draft.id === lp.id
        ? cleanLandingPageForSave({
            ...lp,
            ...draft,
            status: lp.status,
          })
        : lp;
    if (onOpenInStore) {
      onOpenInStore(targetPage);
      return;
    }
    showToast('স্টোরফ্রন্টে যাওয়ার অপশন পাওয়া যায়নি', 'error');
  };

  const handleToggleStatus = async (lp: LandingPageRecord) => {
    const sourcePage =
      draft && draft.id === lp.id
        ? cleanLandingPageForSave({ ...lp, ...draft, status: lp.status })
        : cleanLandingPageForSave(lp);
    const nextStatus: LandingPageStatus = sourcePage.status === 'active' ? 'closed' : 'active';
    let normalizedSlug = sourcePage.slug;
    if (nextStatus === 'active') {
      const slugCheck = validateLandingPageSlug(sourcePage.slug, landingPages, sourcePage.id);
      if (!slugCheck.valid) {
        showToast(slugCheck.errorBn || 'সঠিক ইংরেজি বা বাংলা স্লাগ ঠিক করে তবেই লাইভ করুন', 'error');
        openLandingPageEditor(sourcePage.id, 'design');
        setIsSlugUnlocked(true);
        setDesignSlugError(slugCheck.errorBn || 'স্লাগ ঠিক করুন');
        return;
      }
      normalizedSlug = slugCheck.normalizedSlug;
      const contentCheck = isLandingPageContentIncomplete({
        ...sourcePage,
        slug: normalizedSlug,
      });
      if (contentCheck.incomplete) {
        showToast(
          contentCheck.reasonsBn[0] || 'পেজের নাম বা স্লাগ সঠিকভাবে লিখে তারপর লাইভ করুন',
          'error'
        );
        openLandingPageEditor(sourcePage.id, 'design');
        return;
      }
    }
    if (nextStatus === 'active' && sourcePage.productSource === 'store' && sourcePage.productId) {
      const existingActive = findActiveLandingPageForProduct(
        sourcePage.productId,
        landingPages,
        sourcePage.id
      );
      if (existingActive) {
        const linkedProd = products.find((p) => p.id === sourcePage.productId);
        setActiveConflictModal({
          targetPage: { ...sourcePage, slug: normalizedSlug, status: 'active' },
          existingActivePage: existingActive,
          productName: linkedProd?.banglaName || linkedProd?.name || 'এই পণ্য',
          mode: 'activate',
        });
        return;
      }
    }
    const updated: LandingPageRecord = {
      ...sourcePage,
      slug: normalizedSlug,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };
    const saved = await Promise.resolve(onSaveLandingPage(updated));
    const finalRecord = (saved && typeof saved === 'object' ? saved : updated) as LandingPageRecord;
    if (draft?.id === lp.id) setDraft(JSON.parse(JSON.stringify(finalRecord)));
    onRecordAudit?.(
      nextStatus === 'active' ? 'Landing Page Activated' : 'Landing Page Closed',
      'landing_pages',
      lp.id,
      `Set landing page "${finalRecord.name}" to ${nextStatus}`
    );
    showToast(
      nextStatus === 'active'
        ? finalRecord.productSource === 'store'
          ? 'পেজ এখন লাইভ — স্টোরে এই পণ্যে ঢুকলে ল্যান্ডিং পেজ দেখাবে'
          : 'পেজ এখন লাইভ'
        : 'পেজ বন্ধ করা হয়েছে'
    );
  };

  const handleResolveActiveConflict = async (choice: 'keep_existing' | 'activate_target') => {
    if (!activeConflictModal) return;
    const { targetPage, existingActivePage, mode } = activeConflictModal;
    setIsResolvingConflict(true);
    try {
      const nowIso = new Date().toISOString();
      if (choice === 'keep_existing') {
        if (mode === 'create') {
          const draftRecord: LandingPageRecord = {
            ...targetPage,
            status: 'draft',
            updatedAt: nowIso,
          };
          const saved = await Promise.resolve(onSaveLandingPage(draftRecord));
          const finalRecord = (saved && typeof saved === 'object' ? saved : draftRecord) as LandingPageRecord;
          onRecordAudit?.(
            'Landing Page Created',
            'landing_pages',
            finalRecord.id,
            `Created draft landing page "${finalRecord.name}" (/lp/${finalRecord.slug}); kept "${existingActivePage.name}" active`
          );
          setIsCreateModalOpen(false);
          resetCreateForm();
          openLandingPageEditor(finalRecord.id, 'design');
          setDraft(JSON.parse(JSON.stringify(finalRecord)));
          setIsSlugUnlocked(false);
          showToast('নতুন পেজ ড্রাফট হিসেবে তৈরি হয়েছে — আগের পেজ চালু আছে');
        } else if (mode === 'save') {
          const pausedTarget: LandingPageRecord = {
            ...targetPage,
            status: 'closed',
            updatedAt: nowIso,
          };
          await Promise.resolve(onSaveLandingPage(pausedTarget));
          if (draft?.id === pausedTarget.id) {
            setDraft(JSON.parse(JSON.stringify(pausedTarget)));
            setIsSlugUnlocked(false);
          }
          showToast('আগের পেজ চালু রাখা হয়েছে');
        }
        setActiveConflictModal(null);
        return;
      }

      // choice === 'activate_target': deactivate existing active page first so two active pages are impossible
      const closedExisting: LandingPageRecord = {
        ...existingActivePage,
        status: 'closed',
        updatedAt: nowIso,
      };
      await Promise.resolve(onSaveLandingPage(closedExisting));

      const activatedTarget: LandingPageRecord = {
        ...targetPage,
        status: 'active',
        updatedAt: nowIso,
      };
      const savedTarget = await Promise.resolve(onSaveLandingPage(activatedTarget));
      const finalRecord = (
        savedTarget && typeof savedTarget === 'object' ? savedTarget : activatedTarget
      ) as LandingPageRecord;

      onRecordAudit?.(
        'Landing Page Activated (Replaced Previous)',
        'landing_pages',
        finalRecord.id,
        `Activated "${finalRecord.name}" (/lp/${finalRecord.slug}) and paused "${existingActivePage.name}"`
      );

      if (mode === 'create') {
        setIsCreateModalOpen(false);
        resetCreateForm();
        openLandingPageEditor(finalRecord.id, 'design');
        setDraft(JSON.parse(JSON.stringify(finalRecord)));
        setIsSlugUnlocked(false);
      } else if (draft?.id === finalRecord.id) {
        setDraft(JSON.parse(JSON.stringify(finalRecord)));
        setIsSlugUnlocked(false);
      }

      setActiveConflictModal(null);
      showToast(`"${finalRecord.name}" চালু হয়েছে এবং আগের পেজ বন্ধ করা হয়েছে`);
    } catch (err: any) {
      showToast(err?.message || 'পরিবর্তন সংরক্ষণ করা যায়নি', 'error');
    } finally {
      setIsResolvingConflict(false);
    }
  };

  const handleDuplicatePage = async (lp: LandingPageRecord) => {
    let baseSlug = `${lp.slug}-copy`;
    let counter = 2;
    while (!validateLandingPageSlug(baseSlug, landingPages).valid && counter < 50) {
      baseSlug = `${lp.slug}-copy-${counter}`;
      counter += 1;
    }
    if (!validateLandingPageSlug(baseSlug, landingPages).valid) {
      baseSlug = `${lp.slug}-copy-${Date.now().toString(36)}`;
    }
    const nowIso = new Date().toISOString();
    const copy: LandingPageRecord = {
      ...JSON.parse(JSON.stringify(lp)),
      id: `lp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${lp.name} (কপি)`,
      slug: baseSlug,
      status: 'draft',
      viewsCount: 0,
      viewsCountStartedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await Promise.resolve(onSaveLandingPage(copy));
    showToast('পেজের কপি তৈরি হয়েছে');
  };

  const handleConfirmDeletePage = async () => {
    if (!deleteTargetPage) return;
    setIsDeleting(true);
    try {
      await Promise.resolve(onDeleteLandingPage(deleteTargetPage.id));
      onRecordAudit?.(
        'Landing Page Deleted',
        'landing_pages',
        deleteTargetPage.id,
        `Deleted landing page "${deleteTargetPage.name}"`
      );
      if (selectedPageId === deleteTargetPage.id) {
        setSelectedPageId(null);
        setDraft(null);
        try {
          const listUrl = buildAdminUrlWithDestination(window.location.href, {
            tab: 'landing-pages',
            extraParams: { lpId: null, lpTab: null },
          });
          replaceNavHistory(listUrl, { routeKey: 'admin:landing-pages' });
        } catch {}
      }
      setDeleteTargetPage(null);
      showToast('পেজ মুছে ফেলা হয়েছে');
    } finally {
      setIsDeleting(false);
    }
  };

  const openPromoteModal = (lp: LandingPageRecord) => {
    setPromotePage(lp);
    setPromoteCategory(categories[0]?.name || 'General');
    setPromoteStock('50');
    setPromoteSku(`LP-${lp.slug.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'ITEM'}`);
  };

  const handleConfirmPromoteToStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promotePage || promotePage.productSource !== 'standalone' || !promotePage.standaloneProduct) return;
    const sp = promotePage.standaloneProduct;
    const catName = promoteCategory.trim() || categories[0]?.name || 'General';
    const price = Number(promotePage.pricing?.price ?? sp.price ?? 0);
    const oldPrice = Number(promotePage.pricing?.oldPrice ?? sp.oldPrice ?? 0);
    const stockNum = Math.max(0, Number(promoteStock) || 0);
    const images =
      Array.isArray(promotePage.hero?.galleryImages) && promotePage.hero.galleryImages.length > 0
        ? promotePage.hero.galleryImages
        : sp.photos || [];

    setIsPromoting(true);
    try {
      const nowIso = new Date().toISOString();
      const newProdId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newProduct: Product = {
        id: newProdId,
        name: sp.name || promotePage.name,
        banglaName: sp.banglaName || sp.name || promotePage.name,
        category: catName,
        brand: '',
        price,
        originalPrice: oldPrice > price ? oldPrice : price,
        stock: stockNum,
        sku: promoteSku.trim() || `LP-${Date.now().toString().slice(-5)}`,
        images,
        videoUrl: promotePage.hero?.videoUrl || undefined,
        videoSourceType: promotePage.hero?.videoSourceType || 'link',
        description: sp.description || '',
        productType: 'own',
        rating: 5,
        reviewsCount: promotePage.reviews?.length || 0,
        freeDelivery: promotePage.delivery?.mode === 'free',
        status: 'published',
        variationAxes:
          sp.variants && sp.variants.length > 0
            ? [
                {
                  typeId: 'option',
                  typeName: 'ভ্যারিয়েন্ট',
                  kind: 'text',
                  values: sp.variants.map((v) => ({ label: v.label })),
                },
              ]
            : [],
        variants:
          sp.variants && sp.variants.length > 0
            ? sp.variants.map((v) => ({
                id: v.id,
                name: v.label,
                sku: v.id,
                attributes: { 'ভ্যারিয়েন্ট': v.label },
                priceOverride: v.price && v.price > 0 ? v.price : price,
                stock: v.stock ?? stockNum,
              }))
            : [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const savedProd = await Promise.resolve(onCreateStoreProduct(newProduct));
      const finalProdId =
        savedProd && typeof savedProd === 'object' && 'id' in savedProd ? savedProd.id : newProdId;

      const updatedPage: LandingPageRecord = {
        ...promotePage,
        productSource: 'store',
        productId: finalProdId,
        promotedFromStandaloneAt: nowIso,
        promotedProductId: finalProdId,
        updatedAt: nowIso,
      };
      await Promise.resolve(onSaveLandingPage(updatedPage));
      if (draft?.id === updatedPage.id) {
        setDraft(JSON.parse(JSON.stringify(updatedPage)));
      }
      onRecordAudit?.(
        'Standalone Product Promoted to Store',
        'landing_pages',
        updatedPage.id,
        `Added standalone product "${newProduct.name}" to store catalog & linked page ${updatedPage.slug}`
      );
      setPromotePage(null);
      showToast('পণ্যটি স্টোরে যোগ হয়েছে এবং এই পেজের সাথে যুক্ত হয়েছে');
    } catch (err: any) {
      showToast(err?.message || 'স্টোরে যোগ করা যায়নি', 'error');
    } finally {
      setIsPromoting(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!draft) return;
    const slugCheck = validateLandingPageSlug(draft.slug, landingPages, draft.id);
    if (!slugCheck.valid) {
      const msg = slugCheck.errorBn || 'স্লাগ (/lp/) সঠিক নয়।';
      setDesignSlugError(msg);
      showToast(msg, 'error');
      setIsSlugUnlocked(true);
      window.setTimeout(() => {
        designSlugInputRef.current?.focus();
        designSlugInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 0);
      return;
    }
    setDesignSlugError(null);
    const oldSlug = String(selectedPage?.slug || '').trim();
    const nextPreviousSlugs = Array.from(
      new Set([
        ...(Array.isArray(draft.previousSlugs) ? draft.previousSlugs : []),
        ...(oldSlug && oldSlug.toLowerCase() !== slugCheck.normalizedSlug.toLowerCase()
          ? [oldSlug]
          : []),
      ])
    ).filter((s) => s && s.toLowerCase() !== slugCheck.normalizedSlug.toLowerCase());

    const normalizedDraft: LandingPageRecord = cleanLandingPageForSave({
      ...draft,
      status: selectedPage?.status || draft.status,
      slug: slugCheck.normalizedSlug,
      ...(nextPreviousSlugs.length > 0 ? { previousSlugs: nextPreviousSlugs } : {}),
      updatedAt: new Date().toISOString(),
    });
    if (
      normalizedDraft.status === 'active' &&
      normalizedDraft.productSource === 'store' &&
      normalizedDraft.productId
    ) {
      const existingActive = findActiveLandingPageForProduct(
        normalizedDraft.productId,
        landingPages,
        normalizedDraft.id
      );
      if (existingActive) {
        const linkedProd = products.find((p) => p.id === normalizedDraft.productId);
        setActiveConflictModal({
          targetPage: normalizedDraft,
          existingActivePage: existingActive,
          productName: linkedProd?.banglaName || linkedProd?.name || 'এই পণ্য',
          mode: 'save',
        });
        return;
      }
    }
    setIsSavingDraft(true);
    try {
      await Promise.resolve(onSaveLandingPage(normalizedDraft));
      setDraft(JSON.parse(JSON.stringify(normalizedDraft)));
      setIsSlugUnlocked(false);
      onRecordAudit?.(
        'Landing Page Design Saved',
        'landing_pages',
        normalizedDraft.id,
        `Updated landing page "${normalizedDraft.name}" (/lp/${normalizedDraft.slug})`
      );
      showToast('ডিজাইন সংরক্ষণ হয়েছে');
    } catch (err: any) {
      showToast(err?.message || 'সংরক্ষণ ব্যর্থ হয়েছে', 'error');
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleUploadImageFiles = async (
    files: FileList | null,
    onAddUrls: (urls: string[]) => void
  ) => {
    if (!files || files.length === 0) return;
    const urls: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const raw = await readFileAsDataUrl(file);
        const compressed = await compressImage(raw, 1400, 1400, 0.86);
        if (compressed) urls.push(compressed);
      } catch {
        // Skip invalid image
      }
    }
    if (urls.length > 0) onAddUrls(urls);
  };

  if (!canManagePages) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
        <p className="text-sm font-bold text-slate-700">এই সেকশনটি দেখার অনুমতি আপনার নেই।</p>
      </div>
    );
  }

  const activeConflictModalNode = activeConflictModal ? (
    <div className="fixed inset-0 z-[70] bg-slate-950/60 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-extrabold text-slate-900">
              একই পণ্যে দুটি চালু ল্যান্ডিং পেজ রাখা যাবে না
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              "{activeConflictModal.productName}" পণ্যের জন্য "{activeConflictModal.existingActivePage.name}" পেজটি ইতিমধ্যে চালু আছে। কোন পেজটি চালু রাখতে চান?
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            disabled={isResolvingConflict}
            onClick={() => handleResolveActiveConflict('activate_target')}
            className="w-full h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            {isResolvingConflict
              ? 'পরিবর্তন হচ্ছে...'
              : `"${activeConflictModal.targetPage.name}" চালু করুন (আগেরটি বন্ধ হবে)`}
          </button>
          <button
            type="button"
            disabled={isResolvingConflict}
            onClick={() => handleResolveActiveConflict('keep_existing')}
            className="w-full h-10 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            {activeConflictModal.mode === 'create'
              ? `"${activeConflictModal.existingActivePage.name}" চালু রাখুন (নতুনটি ড্রাফট থাকবে)`
              : `"${activeConflictModal.existingActivePage.name}" চালু রাখুন`}
          </button>
          <button
            type="button"
            disabled={isResolvingConflict}
            onClick={() => setActiveConflictModal(null)}
            className="w-full h-9 px-4 rounded-xl text-slate-500 hover:text-slate-700 text-xs font-semibold cursor-pointer"
          >
            বাতিল
          </button>
        </div>
      </div>
    </div>
  ) : null;

  // ============================================================================
  // DETAIL WORKSPACE VIEW (4 TABS: সারাংশ · ডিজাইন · হিসাব · Incomplete)
  // ============================================================================
  if (selectedPage && draft) {
    const pageStats = statsByPageId.get(selectedPage.id) || computeLandingPageStats(selectedPage, orders, incompleteOrders);
    const activePageOrders = orders
      .filter((o) => doesOrderBelongToLandingPage(o, selectedPage))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    const activePageIncompletes = incompleteOrders
      .filter(
        (inc) =>
          !isIncompleteOrderExpired(inc) &&
          (inc.landingPageId === selectedPage.id ||
            (inc.landingPageSlug && inc.landingPageSlug.toLowerCase() === selectedPage.slug.toLowerCase()))
      )
      .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime());

    const draftEffectiveProduct = resolveLandingPageEffectiveProduct(draft, products);
    const sectionOrderList: LandingPageSectionKey[] =
      draft.sectionOrder && draft.sectionOrder.length > 0
        ? draft.sectionOrder
        : DEFAULT_LANDING_PAGE_SECTION_ORDER;

    const moveSection = (index: number, delta: -1 | 1) => {
      const targetIdx = index + delta;
      if (targetIdx < 0 || targetIdx >= sectionOrderList.length) return;
      const next = [...sectionOrderList];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      setDraft({ ...draft, sectionOrder: next });
    };

    const toggleSectionEnabled = (key: LandingPageSectionKey) => {
      setDraft({
        ...draft,
        sectionsEnabled: {
          ...draft.sectionsEnabled,
          [key]: !(draft.sectionsEnabled?.[key] !== false),
        },
      });
    };

    const statusMeta = STATUS_META[draft.status || 'draft'];
    const publicUrl = buildLandingPagePublicUrl(draft.slug);
    const liveSlugCheck = validateLandingPageSlug(draft.slug, landingPages, draft.id);
    const activeSlugError =
      designSlugError ||
      (!liveSlugCheck.valid && liveSlugCheck.conflictingPageId ? liveSlugCheck.errorBn || null : null);

    return (
      <div className="space-y-4 min-w-0">
        {toast && (
          <div
            role="status"
            className={`fixed bottom-5 right-5 z-[180] px-4 py-2.5 rounded-xl shadow-lg border text-xs font-bold flex items-center gap-2 ${
              toast.tone === 'error'
                ? 'bg-rose-600 text-white border-rose-500'
                : 'bg-[#0F766E] text-white border-teal-700'
            }`}
          >
            {toast.tone === 'error' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>{toast.text}</span>
          </div>
        )}

        {/* Workspace Header Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  navigateBackOrFallback(
                    (prev) => prev.routeKey === 'admin:landing-pages' && !prev.url.includes('lpId='),
                    () => {
                      setSelectedPageId(null);
                      setDraft(null);
                      try {
                        const listUrl = buildAdminUrlWithDestination(window.location.href, {
                          tab: 'landing-pages',
                          extraParams: { lpId: null, lpTab: null },
                        });
                        replaceNavHistory(listUrl, { routeKey: 'admin:landing-pages' });
                      } catch {}
                    }
                  );
                }}
                className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>সব পেজ</span>
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                    {draft.name}
                  </h1>
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${statusMeta.badgeClass}`}>
                    {statusMeta.labelBn}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold">
                    {draft.productSource === 'store' ? 'স্টোরের পণ্য' : 'আলাদা পণ্য'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {draft.productSource === 'standalone' && (
                <button
                  type="button"
                  onClick={() => openPromoteModal(selectedPage)}
                  className="h-9 px-3 rounded-xl border border-[#F2A007] bg-[#FFF9EC] hover:bg-amber-100 text-xs font-bold text-amber-900 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <PackagePlus className="w-4 h-4 text-[#D97706]" />
                  <span>স্টোরে যোগ করুন</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleToggleStatus(selectedPage)}
                className={`h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  selectedPage.status === 'active'
                    ? 'border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700'
                    : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                <span>{selectedPage.status === 'active' ? 'বন্ধ করুন' : 'চালু করুন'}</span>
              </button>

              <button
                type="button"
                onClick={() => setPreviewModalPage(draft)}
                className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span>প্রিভিউ</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenInStorefront(selectedPage)}
                title="স্টোরে দেখুন"
                aria-label="স্টোরে দেখুন"
                className="h-9 px-3 rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-100/80 text-xs font-bold text-[#0F766E] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
                <span>স্টোরে দেখুন</span>
              </button>

              {detailTab === 'design' && (
                <button
                  type="button"
                  disabled={isSavingDraft}
                  onClick={handleSaveDraft}
                  className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSavingDraft ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Copyable Link + 4 Sub-tabs */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 min-w-0">
              <Link2 className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
              <button
                type="button"
                onClick={() => handleOpenInStorefront(selectedPage)}
                className="text-[13px] font-mono text-slate-700 hover:text-[#0F766E] hover:underline truncate cursor-pointer text-left"
                title={`স্টোরে দেখুন: ${publicUrl}`}
              >
                {publicUrl}
              </button>
              <button
                type="button"
                onClick={() => handleOpenInStorefront(selectedPage)}
                title="স্টোরে দেখুন"
                aria-label="স্টোরে দেখুন"
                className="p-1 rounded-lg bg-white border border-slate-300 text-slate-700 hover:text-[#0F766E] hover:border-[#0F766E] hover:bg-teal-50 inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                <ExternalLink className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => handleCopySlugUrl(draft)}
                className="px-2 py-0.5 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:text-[#0F766E] hover:border-[#0F766E] hover:bg-teal-50 inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copiedPageId === draft.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedPageId === draft.id ? 'কপি হয়েছে' : 'কপি'}</span>
              </button>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 min-w-0 shrink-0">
              {(
                [
                  { id: 'summary', label: 'সারাংশ' },
                  { id: 'design', label: 'ডিজাইন' },
                  { id: 'analytics', label: 'হিসাব' },
                  { id: 'incomplete', label: 'Incomplete লিড', badge: activePageIncompletes.length },
                ] as Array<{ id: DetailTabId; label: string; badge?: number }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectDetailTab(tab.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    detailTab === tab.id
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums leading-none ${
                        detailTab === tab.id
                          ? 'bg-white/20 text-white'
                          : 'bg-amber-100 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {toBanglaDigits(tab.badge)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* TAB 1: সারাংশ */}
        {detailTab === 'summary' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500">আজকের অর্ডার</p>
                <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                  {toBanglaDigits(pageStats.todayOrders)}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500">৭ দিনের অর্ডার</p>
                <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                  {toBanglaDigits(pageStats.last7DaysOrders)}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500">মোট অর্ডার</p>
                <p className="text-xl font-extrabold text-[#0F766E] mt-1 tabular-nums">
                  {toBanglaDigits(pageStats.totalOrders)}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500">মোট বিক্রি</p>
                <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                  ৳{toBanglaDigits(pageStats.totalRevenue.toLocaleString())}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500">মোট ভিজিট</p>
                <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                  {toBanglaDigits(pageStats.visits)}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500">Incomplete লিড</p>
                <p className="text-xl font-extrabold text-[#D97706] mt-1 tabular-nums">
                  {toBanglaDigits(pageStats.incompleteCount)}
                </p>
              </div>
            </div>

            {selectedPage.productSource === 'standalone' && (
              <div className="bg-[#FFF9EC] rounded-2xl border border-[#F2A007]/45 p-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs sm:text-sm font-bold text-slate-900">
                  এই পণ্যটি এখনো স্টোর ক্যাটালগে নেই — চাইলে মূল স্টোরে যোগ করতে পারেন।
                </p>
                <button
                  type="button"
                  onClick={() => openPromoteModal(selectedPage)}
                  className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <PackagePlus className="w-4 h-4" />
                  <span>স্টোরে যোগ করুন</span>
                </button>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-slate-900">সাম্প্রতিক অর্ডারসমূহ</h2>
                <span className="text-xs font-semibold text-slate-500">
                  {toBanglaDigits(activePageOrders.length)}টি অর্ডার
                </span>
              </div>
              {activePageOrders.length === 0 ? (
                <div className="p-8 text-center text-xs font-semibold text-slate-500">
                  এই ল্যান্ডিং পেজ থেকে এখনো কোনো অর্ডার আসেনি।
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {activePageOrders.slice(0, 20).map((ord) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => onOpenOrder?.(ord.id)}
                      className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold font-mono text-[#0F766E]">#{ord.id}</span>
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {ord.deliveryName || ord.customerName}
                          </span>
                          <span className="text-xs text-slate-500 font-mono">
                            {ord.deliveryMobile || ord.customerMobile}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {formatBanglaOrderDateTime(ord.createdAt, true)} · {ord.fullAddress}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-extrabold text-slate-900 tabular-nums">
                          ৳{toBanglaDigits(Number(ord.totalAmount || 0).toLocaleString())}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold">
                          {ord.orderStatus}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: ডিজাইন (BUILDER + LIVE PREVIEW) */}
        {detailTab === 'design' && (
          <div className="space-y-3">
            {/* Mobile / Tablet switcher */}
            <div className="flex lg:hidden items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200">
              <button
                type="button"
                onClick={() => setMobileDesignPane('editor')}
                className={`flex-1 h-9 rounded-xl text-xs font-bold cursor-pointer ${
                  mobileDesignPane === 'editor'
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                সম্পাদনা
              </button>
              <button
                type="button"
                onClick={() => setMobileDesignPane('preview')}
                className={`flex-1 h-9 rounded-xl text-xs font-bold cursor-pointer ${
                  mobileDesignPane === 'preview'
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                লাইভ প্রিভিউ
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start min-w-0">
              {/* LEFT: CLEAN STACKED EDITOR CARDS */}
              <div
                className={`lg:col-span-6 min-w-0 space-y-4 ${
                  mobileDesignPane === 'preview' ? 'hidden lg:block' : 'block'
                }`}
              >
                {/* Basic Info & Link */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-[#0F766E]" />
                    <span>পেজের নাম ও লিংক</span>
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">পেজের নাম *</label>
                      <input
                        type="text"
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold focus:border-[#0F766E] outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">স্লাগ (/lp/) *</label>
                      <div className="flex items-center gap-1.5">
                        <div
                          className={`flex-1 flex items-center h-10 rounded-xl border overflow-hidden ${
                            activeSlugError
                              ? 'border-rose-400 bg-rose-50/40'
                              : isSlugUnlocked
                                ? 'border-[#0F766E] bg-white'
                                : 'border-slate-200 bg-slate-50'
                          }`}
                        >
                          <span className="pl-3 pr-1 text-xs font-mono text-slate-500 select-none shrink-0">
                            /lp/
                          </span>
                          <input
                            ref={designSlugInputRef}
                            type="text"
                            value={draft.slug}
                            disabled={!isSlugUnlocked}
                            onChange={(e) => {
                              setDesignSlugError(null);
                              setDraft({ ...draft, slug: sanitizeLandingPageSlugTyping(e.target.value) });
                            }}
                            onBlur={(e) => {
                              const trimmed = e.target.value.trim();
                              if (trimmed) {
                                setDraft((prev) =>
                                  prev ? { ...prev, slug: generateLandingPageSlug(trimmed) } : prev
                                );
                              }
                            }}
                            aria-invalid={Boolean(activeSlugError)}
                            className="w-full h-full pr-2.5 bg-transparent text-xs font-mono text-slate-800 outline-none disabled:text-slate-600 disabled:cursor-not-allowed"
                          />
                        </div>
                        {!isSlugUnlocked ? (
                          <button
                            type="button"
                            onClick={() => {
                              setIsSlugUnlocked(true);
                              window.setTimeout(() => designSlugInputRef.current?.focus(), 0);
                            }}
                            className="h-10 px-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>সম্পাদনা</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setDesignSlugError(null);
                              setDraft((prev) =>
                                prev && selectedPage ? { ...prev, slug: selectedPage.slug } : prev
                              );
                              setIsSlugUnlocked(false);
                            }}
                            className="h-10 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer shrink-0"
                          >
                            বাতিল
                          </button>
                        )}
                      </div>
                      {activeSlugError && (
                        <p className="mt-1.5 text-[11px] font-bold text-rose-600 flex items-start gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{activeSlugError}</span>
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Template & Theme Color */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <Palette className="w-4 h-4 text-[#0F766E]" />
                    <span>টেমপ্লেট ও রঙ</span>
                  </h2>
                  <div className="grid grid-cols-2 gap-2">
                    {LANDING_PAGE_TEMPLATES.map((tpl) => {
                      const active = (draft.templateId || 'classic_teal') === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => setDraft({ ...draft, templateId: tpl.id as LandingPageTemplateId })}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                            active
                              ? 'border-[#0F766E] bg-teal-50/70 ring-1 ring-[#0F766E]'
                              : 'border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <p className="text-xs font-extrabold text-slate-900">{tpl.nameBn}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">{tpl.tagBn}</p>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {LANDING_PAGE_THEME_PRESETS.map((preset) => {
                      const active = (draft.themeColor || '#0F766E').toLowerCase() === preset.hex.toLowerCase();
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setDraft({ ...draft, themeColor: preset.hex })}
                          className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                            active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: preset.hex }} />
                          <span>{preset.labelBn}</span>
                        </button>
                      );
                    })}
                    <input
                      type="color"
                      value={draft.themeColor || '#0F766E'}
                      onChange={(e) => setDraft({ ...draft, themeColor: e.target.value })}
                      aria-label="কাস্টম রঙ"
                      className="w-8 h-8 rounded-lg border border-slate-200 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Section ON/OFF & Reorder */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
                  <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#0F766E]" />
                    <span>সেকশন সাজান ও চালু/বন্ধ</span>
                  </h2>
                  <div className="space-y-1.5">
                    {sectionOrderList.map((secKey, idx) => {
                      const enabled = draft.sectionsEnabled?.[secKey] !== false;
                      return (
                        <div
                          key={secKey}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={() => toggleSectionEnabled(secKey)}
                              className="w-4 h-4 accent-[#0F766E] cursor-pointer"
                            />
                            <span className="text-xs font-bold text-slate-800 truncate">
                              {LANDING_PAGE_SECTION_LABELS_BN[secKey] || secKey}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveSection(idx, -1)}
                              className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                              aria-label="উপরে নিন"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === sectionOrderList.length - 1}
                              onClick={() => moveSection(idx, 1)}
                              className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                              aria-label="নিচে নিন"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Hero & Photos / Video */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#0F766E]" />
                    <span>হিরো, ছবি ও ভিডিও</span>
                  </h2>
                  <div className="space-y-2.5">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">মূল শিরোনাম</label>
                      <input
                        type="text"
                        value={draft.hero?.headline || ''}
                        onChange={(e) =>
                          setDraft({ ...draft, hero: { ...draft.hero, headline: e.target.value } })
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold focus:border-[#0F766E] outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-xs font-semibold text-slate-700 block mb-1">সংক্ষিপ্ত সহায়ক লাইন</label>
                        <input
                          type="text"
                          value={draft.hero?.supportLine || ''}
                          onChange={(e) =>
                            setDraft({ ...draft, hero: { ...draft.hero, supportLine: e.target.value } })
                          }
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs focus:border-[#0F766E] outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-slate-700 block mb-1">অফার ব্যাজ</label>
                        <input
                          type="text"
                          value={draft.hero?.badgeText || ''}
                          onChange={(e) =>
                            setDraft({ ...draft, hero: { ...draft.hero, badgeText: e.target.value } })
                          }
                          placeholder="যেমন: হট ডিল"
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs focus:border-[#0F766E] outline-none"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">ভিডিও লিংক (YouTube বা MP4, ঐচ্ছিক)</label>
                      <input
                        type="url"
                        value={draft.hero?.videoUrl || ''}
                        onChange={(e) =>
                          setDraft({ ...draft, hero: { ...draft.hero, videoUrl: e.target.value } })
                        }
                        placeholder="https://youtube.com/watch?v=..."
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono focus:border-[#0F766E] outline-none"
                      />
                    </div>

                    {/* Hero Gallery Images */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-slate-700">পণ্যের ছবি গ্যালারি</label>
                        <label className="h-8 px-2.5 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>ছবি আপলোড</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={(e) => {
                              handleUploadImageFiles(e.target.files, (urls) => {
                                setDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        hero: {
                                          ...prev.hero,
                                          galleryImages: [...(prev.hero?.galleryImages || []), ...urls],
                                        },
                                      }
                                    : prev
                                );
                              });
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {(draft.hero?.galleryImages || []).map((img, i) => (
                          <div key={`${img}-${i}`} className="relative w-16 h-16 rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                            <img
                              src={getOptimizedImageUrl(img, 180)}
                              alt={`ছবি ${i + 1}`}
                              className="w-full h-full object-cover"
                              onError={handleImageError}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  hero: {
                                    ...draft.hero,
                                    galleryImages: (draft.hero?.galleryImages || []).filter((_, idx) => idx !== i),
                                  },
                                })
                              }
                              className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                              aria-label="ছবি সরান"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Pricing, Bundle Discount, Countdown, Stock Text */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <h2 className="text-sm font-extrabold text-slate-900">দাম, বান্ডেল ও সময়সীমা</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">অফার দাম (৳)</label>
                      <input
                        type="number"
                        value={draft.pricing?.price ?? ''}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            pricing: {
                              ...draft.pricing,
                              price: e.target.value === '' ? undefined : Number(e.target.value),
                            },
                          })
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">আগের দাম (৳)</label>
                      <input
                        type="number"
                        value={draft.pricing?.oldPrice ?? ''}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            pricing: {
                              ...draft.pricing,
                              oldPrice: e.target.value === '' ? undefined : Number(e.target.value),
                            },
                          })
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">স্টক বার্তা (ঐচ্ছিক)</label>
                      <input
                        type="text"
                        value={draft.pricing?.stockMessageOverride || ''}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            pricing: { ...draft.pricing, stockMessageOverride: e.target.value },
                          })
                        }
                        placeholder="যেমন: সীমিত স্টক"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                      />
                    </div>
                  </div>

                  {/* Bundle discount */}
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.pricing?.bundleDiscount?.enabled)}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            pricing: {
                              ...draft.pricing,
                              bundleDiscount: {
                                enabled: e.target.checked,
                                minQty: draft.pricing?.bundleDiscount?.minQty || 2,
                                discountPercent: draft.pricing?.bundleDiscount?.discountPercent || 10,
                                labelBn: draft.pricing?.bundleDiscount?.labelBn || '',
                              },
                            },
                          })
                        }
                        className="w-4 h-4 accent-[#0F766E]"
                      />
                      <span>বান্ডেল ছাড় চালু করুন (যেমন: ২টা নিলে ১০% ছাড়)</span>
                    </label>
                    {draft.pricing?.bundleDiscount?.enabled && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 block mb-1">কমপক্ষে কয়টি</label>
                          <input
                            type="number"
                            min={2}
                            value={draft.pricing.bundleDiscount.minQty}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                pricing: {
                                  ...draft.pricing,
                                  bundleDiscount: {
                                    ...draft.pricing.bundleDiscount!,
                                    minQty: Math.max(2, Number(e.target.value) || 2),
                                  },
                                },
                              })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 block mb-1">ছাড় (%)</label>
                          <input
                            type="number"
                            min={1}
                            max={90}
                            value={draft.pricing.bundleDiscount.discountPercent}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                pricing: {
                                  ...draft.pricing,
                                  bundleDiscount: {
                                    ...draft.pricing.bundleDiscount!,
                                    discountPercent: Math.min(90, Math.max(1, Number(e.target.value) || 1)),
                                  },
                                },
                              })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 block mb-1">কাস্টম লেখা</label>
                          <input
                            type="text"
                            value={draft.pricing.bundleDiscount.labelBn || ''}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                pricing: {
                                  ...draft.pricing,
                                  bundleDiscount: {
                                    ...draft.pricing.bundleDiscount!,
                                    labelBn: e.target.value,
                                  },
                                },
                              })
                            }
                            placeholder="২টা নিলে ১০% ছাড়!"
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Real Countdown End Date-Time */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        কাউন্টডাউন শেষের তারিখ ও সময় (খালি রাখলে বন্ধ)
                      </label>
                      <input
                        type="datetime-local"
                        value={draft.pricing?.countdownEndAt ? draft.pricing.countdownEndAt.slice(0, 16) : ''}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            pricing: { ...draft.pricing, countdownEndAt: e.target.value },
                          })
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                      />
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={draft.pricing?.countdownTitle || ''}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            pricing: { ...draft.pricing, countdownTitle: e.target.value },
                          })
                        }
                        placeholder="অফার শেষ হতে বাকি"
                        className="flex-1 h-10 px-3 rounded-xl border border-slate-200 text-xs"
                      />
                      {draft.pricing?.countdownEndAt && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({ ...draft, pricing: { ...draft.pricing, countdownEndAt: '' } })
                          }
                          className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          মুছুন
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Standalone Product Editor (if standalone) */}
                {draft.productSource === 'standalone' && draft.standaloneProduct && (
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                    <h2 className="text-sm font-extrabold text-slate-900">আলাদা পণ্যের তথ্য ও ভ্যারিয়েন্ট</h2>
                    <div className="space-y-2.5">
                      <div>
                        <label className="text-xs font-semibold text-slate-700 block mb-1">পণ্যের নাম</label>
                        <input
                          type="text"
                          value={draft.standaloneProduct.name}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              standaloneProduct: {
                                ...draft.standaloneProduct!,
                                name: e.target.value,
                                banglaName: e.target.value,
                              },
                            })
                          }
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-slate-700 block mb-1">পণ্যের বিবরণ</label>
                        <textarea
                          rows={3}
                          value={draft.standaloneProduct.description}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              standaloneProduct: {
                                ...draft.standaloneProduct!,
                                description: e.target.value,
                              },
                            })
                          }
                          className="w-full p-3 rounded-xl border border-slate-200 text-xs"
                        />
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-700">হাতে লেখা ভ্যারিয়েন্ট</span>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...draft,
                                standaloneProduct: {
                                  ...draft.standaloneProduct!,
                                  variants: [
                                    ...(draft.standaloneProduct!.variants || []),
                                    { id: `sv_${Date.now()}`, label: 'নতুন অপশন' },
                                  ],
                                },
                              })
                            }
                            className="h-7 px-2.5 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>যোগ করুন</span>
                          </button>
                        </div>
                        {(draft.standaloneProduct.variants || []).map((sv, idx) => (
                          <div key={sv.id} className="flex items-center gap-2">
                            <input
                              type="text"
                              value={sv.label}
                              onChange={(e) => {
                                const next = [...(draft.standaloneProduct!.variants || [])];
                                next[idx] = { ...next[idx], label: e.target.value };
                                setDraft({
                                  ...draft,
                                  standaloneProduct: { ...draft.standaloneProduct!, variants: next },
                                });
                              }}
                              placeholder="যেমন: লাল · বড়"
                              className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                            />
                            <input
                              type="number"
                              value={sv.price ?? ''}
                              onChange={(e) => {
                                const next = [...(draft.standaloneProduct!.variants || [])];
                                next[idx] = {
                                  ...next[idx],
                                  price: e.target.value === '' ? undefined : Number(e.target.value),
                                };
                                setDraft({
                                  ...draft,
                                  standaloneProduct: { ...draft.standaloneProduct!, variants: next },
                                });
                              }}
                              placeholder="দাম (ঐচ্ছিক)"
                              className="w-28 h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const next = (draft.standaloneProduct!.variants || []).filter((_, i) => i !== idx);
                                setDraft({
                                  ...draft,
                                  standaloneProduct: { ...draft.standaloneProduct!, variants: next },
                                });
                              }}
                              className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              aria-label="মুছুন"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Features, Why Choose Us, How to Order, Q&A */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
                  {/* Features */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-extrabold text-slate-900">বৈশিষ্ট্য ও সুবিধা</h3>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            features: [
                              ...(draft.features || []),
                              { id: `feat_${Date.now()}`, title: '', detail: '' },
                            ],
                          })
                        }
                        className="h-7 px-2.5 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>নতুন বৈশিষ্ট্য</span>
                      </button>
                    </div>
                    {(draft.features || []).map((f, idx) => (
                      <div key={f.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-xl border border-slate-200">
                        <input
                          type="text"
                          value={f.title}
                          onChange={(e) => {
                            const next = [...(draft.features || [])];
                            next[idx] = { ...next[idx], title: e.target.value };
                            setDraft({ ...draft, features: next });
                          }}
                          placeholder="শিরোনাম"
                          className="sm:col-span-5 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                        />
                        <input
                          type="text"
                          value={f.detail}
                          onChange={(e) => {
                            const next = [...(draft.features || [])];
                            next[idx] = { ...next[idx], detail: e.target.value };
                            setDraft({ ...draft, features: next });
                          }}
                          placeholder="সংক্ষিপ্ত বিবরণ"
                          className="sm:col-span-6 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              features: (draft.features || []).filter((_, i) => i !== idx),
                            })
                          }
                          className="sm:col-span-1 p-2 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer justify-self-end"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Why Choose Us */}
                  <div className="space-y-2 pt-3 border-t border-slate-100">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-extrabold text-slate-900">কেন আমাদের থেকে কিনবেন</h3>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            whyChooseUs: [...(draft.whyChooseUs || []), ''],
                          })
                        }
                        className="h-7 px-2.5 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>পয়েন্ট যোগ</span>
                      </button>
                    </div>
                    {(draft.whyChooseUs || []).map((pt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={pt}
                          onChange={(e) => {
                            const next = [...(draft.whyChooseUs || [])];
                            next[idx] = e.target.value;
                            setDraft({ ...draft, whyChooseUs: next });
                          }}
                          placeholder="যেমন: ১০০% আসল পণ্যের নিশ্চয়তা"
                          className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              whyChooseUs: (draft.whyChooseUs || []).filter((_, i) => i !== idx),
                            })
                          }
                          className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Q&A */}
                  <div className="space-y-2 pt-3 border-t border-slate-100">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-extrabold text-slate-900">প্রশ্নোত্তর</h3>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            qaItems: [
                              ...(draft.qaItems || []),
                              { id: `qa_${Date.now()}`, question: '', answer: '' },
                            ],
                          })
                        }
                        className="h-7 px-2.5 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>প্রশ্ন যোগ</span>
                      </button>
                    </div>
                    {(draft.qaItems || []).map((qa, idx) => (
                      <div key={qa.id} className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={qa.question}
                            onChange={(e) => {
                              const next = [...(draft.qaItems || [])];
                              next[idx] = { ...next[idx], question: e.target.value };
                              setDraft({ ...draft, qaItems: next });
                            }}
                            placeholder="প্রশ্ন লিখুন"
                            className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...draft,
                                qaItems: (draft.qaItems || []).filter((_, i) => i !== idx),
                              })
                            }
                            className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          value={qa.answer}
                          onChange={(e) => {
                            const next = [...(draft.qaItems || [])];
                            next[idx] = { ...next[idx], answer: e.target.value };
                            setDraft({ ...draft, qaItems: next });
                          }}
                          placeholder="উত্তর লিখুন"
                          className="w-full p-2 rounded-lg border border-slate-200 bg-white text-xs"
                        />
                      </div>
                    ))}
                  </div>

                  {/* How to Order 3 steps */}
                  <div className="space-y-2 pt-3 border-t border-slate-100">
                    <h3 className="text-xs font-extrabold text-slate-900">কীভাবে অর্ডার করবেন (৩ ধাপ)</h3>
                    {(draft.howToOrderSteps || []).map((st, idx) => (
                      <div key={st.id} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={st.title}
                          onChange={(e) => {
                            const next = [...(draft.howToOrderSteps || [])];
                            next[idx] = { ...next[idx], title: e.target.value };
                            setDraft({ ...draft, howToOrderSteps: next });
                          }}
                          placeholder={`ধাপ ${idx + 1} শিরোনাম`}
                          className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold"
                        />
                        <input
                          type="text"
                          value={st.detail}
                          onChange={(e) => {
                            const next = [...(draft.howToOrderSteps || [])];
                            next[idx] = { ...next[idx], detail: e.target.value };
                            setDraft({ ...draft, howToOrderSteps: next });
                          }}
                          placeholder="বিস্তারিত"
                          className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Real Trust Strip */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
                  <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
                    <span>ভরসার স্ট্রিপ (স্টোর নীতিমালা থেকে)</span>
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {realTrustFacts.map((fact) => {
                      const active = (draft.trustFacts || []).includes(fact.id);
                      return (
                        <label
                          key={fact.id}
                          className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-2 cursor-pointer ${
                            active
                              ? 'border-[#0F766E] bg-teal-50 text-[#0F766E]'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={(e) => {
                              const prevList = draft.trustFacts || [];
                              const nextList: LandingPageTrustFactId[] = e.target.checked
                                ? Array.from(new Set([...prevList, fact.id]))
                                : prevList.filter((x) => x !== fact.id);
                              setDraft({ ...draft, trustFacts: nextList });
                            }}
                            className="accent-[#0F766E]"
                          />
                          <span>{fact.titleBn}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Reviews: Text / Image / Text+Image + Reorder */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <Star className="w-4 h-4 text-[#F2A007]" />
                      <span>কাস্টমার রিভিউ</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          reviews: [
                            ...(draft.reviews || []),
                            {
                              id: `rev_${Date.now()}`,
                              mode: 'text',
                              name: '',
                              rating: 5,
                              comment: '',
                            },
                          ],
                        })
                      }
                      className="h-8 px-3 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>রিভিউ যোগ</span>
                    </button>
                  </div>
                  {(draft.reviews || []).map((rev, idx) => (
                    <div key={rev.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {(
                            [
                              { id: 'text', label: 'শুধু লেখা' },
                              { id: 'image', label: 'শুধু ছবি' },
                              { id: 'text_image', label: 'লেখা + ছবি' },
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                const next = [...(draft.reviews || [])];
                                next[idx] = { ...next[idx], mode: m.id };
                                setDraft({ ...draft, reviews: next });
                              }}
                              className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                rev.mode === m.id
                                  ? 'bg-[#0F766E] text-white'
                                  : 'bg-white border border-slate-200 text-slate-700'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => {
                              const next = [...(draft.reviews || [])];
                              const [item] = next.splice(idx, 1);
                              next.splice(idx - 1, 0, item);
                              setDraft({ ...draft, reviews: next });
                            }}
                            className="p-1 rounded-lg bg-white border border-slate-200 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === (draft.reviews || []).length - 1}
                            onClick={() => {
                              const next = [...(draft.reviews || [])];
                              const [item] = next.splice(idx, 1);
                              next.splice(idx + 1, 0, item);
                              setDraft({ ...draft, reviews: next });
                            }}
                            className="p-1 rounded-lg bg-white border border-slate-200 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...draft,
                                reviews: (draft.reviews || []).filter((_, i) => i !== idx),
                              })
                            }
                            className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={rev.name}
                          onChange={(e) => {
                            const next = [...(draft.reviews || [])];
                            next[idx] = { ...next[idx], name: e.target.value };
                            setDraft({ ...draft, reviews: next });
                          }}
                          placeholder="কাস্টমারের নাম"
                          className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                        />
                        <select
                          value={rev.rating}
                          onChange={(e) => {
                            const next = [...(draft.reviews || [])];
                            next[idx] = { ...next[idx], rating: Number(e.target.value) };
                            setDraft({ ...draft, reviews: next });
                          }}
                          className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
                        >
                          {[5, 4, 3, 2, 1].map((r) => (
                            <option key={r} value={r}>
                              {toBanglaDigits(r)} স্টার
                            </option>
                          ))}
                        </select>
                      </div>

                      {(rev.mode === 'text' || rev.mode === 'text_image') && (
                        <textarea
                          rows={2}
                          value={rev.comment || ''}
                          onChange={(e) => {
                            const next = [...(draft.reviews || [])];
                            next[idx] = { ...next[idx], comment: e.target.value };
                            setDraft({ ...draft, reviews: next });
                          }}
                          placeholder="রিভিউয়ের লেখা"
                          className="w-full p-2 rounded-lg border border-slate-200 bg-white text-xs"
                        />
                      )}

                      {(rev.mode === 'image' || rev.mode === 'text_image') && (
                        <div className="flex items-center gap-2">
                          <input
                            type="url"
                            value={rev.imageUrl || ''}
                            onChange={(e) => {
                              const next = [...(draft.reviews || [])];
                              next[idx] = { ...next[idx], imageUrl: e.target.value };
                              setDraft({ ...draft, reviews: next });
                            }}
                            placeholder="রিভিউ ছবির লিংক বা আপলোড করুন"
                            className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                          />
                          <label className="h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
                            <Upload className="w-3.5 h-3.5" />
                            <span>আপলোড</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                handleUploadImageFiles(e.target.files, ([url]) => {
                                  const next = [...(draft.reviews || [])];
                                  next[idx] = { ...next[idx], imageUrl: url };
                                  setDraft({ ...draft, reviews: next });
                                });
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Similar Products ON/OFF & Picker */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-extrabold text-slate-900">একই ধরনের আরও পণ্য</h2>
                    <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.similarProducts?.enabled)}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            sectionsEnabled: {
                              ...draft.sectionsEnabled,
                              similar: e.target.checked,
                            },
                            similarProducts: {
                              ...draft.similarProducts,
                              enabled: e.target.checked,
                              title: draft.similarProducts?.title || 'আপনার পছন্দের আরও পণ্য',
                              productIds: draft.similarProducts?.productIds || [],
                            },
                          })
                        }
                        className="accent-[#0F766E] w-4 h-4"
                      />
                      <span>দেখান</span>
                    </label>
                  </div>
                  {draft.similarProducts?.enabled && (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        value={similarProductSearch}
                        onChange={(e) => setSimilarProductSearch(e.target.value)}
                        placeholder="স্টোরের পণ্য খুঁজুন..."
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                      />
                      <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                        {products
                          .filter((p) => p.id !== draft.productId)
                          .filter((p) => {
                            const q = similarProductSearch.trim().toLowerCase();
                            if (!q) return true;
                            return p.name.toLowerCase().includes(q) || (p.banglaName || '').toLowerCase().includes(q);
                          })
                          .slice(0, 20)
                          .map((p) => {
                            const checked = (draft.similarProducts?.productIds || []).includes(p.id);
                            return (
                              <label
                                key={p.id}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs cursor-pointer"
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      const prevIds = draft.similarProducts?.productIds || [];
                                      const nextIds = e.target.checked
                                        ? [...prevIds, p.id]
                                        : prevIds.filter((id) => id !== p.id);
                                      setDraft({
                                        ...draft,
                                        similarProducts: {
                                          ...draft.similarProducts!,
                                          productIds: nextIds,
                                        },
                                      });
                                    }}
                                    className="accent-[#0F766E]"
                                  />
                                  <span className="truncate font-semibold">{p.banglaName || p.name}</span>
                                </span>
                                <span className="font-bold text-slate-600 shrink-0">৳{p.price}</span>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Delivery, Payment, Share */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <h2 className="text-sm font-extrabold text-slate-900">ডেলিভারি, পেমেন্ট ও শেয়ার</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">ডেলিভারি অপশন</label>
                      <select
                        value={draft.delivery?.mode || 'zones'}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            delivery: {
                              ...draft.delivery,
                              mode: e.target.value as 'zones' | 'free',
                            },
                          })
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                      >
                        <option value="zones">স্টোর ডেলিভারি জোন</option>
                        <option value="free">ফ্রি ডেলিভারি (অফার)</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">পেমেন্ট অপশন</label>
                      <select
                        value={draft.payment?.mode || 'store_gateways'}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            payment: {
                              mode: e.target.value as 'cod_only' | 'store_gateways',
                            },
                          })
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                      >
                        <option value="store_gateways">স্টোর পেমেন্ট সেটিংস অনুযায়ী (সব সক্রিয় অপশন)</option>
                        <option value="cod_only">শুধু ক্যাশ অন ডেলিভারি (সক্রিয় থাকলে)</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">শেয়ার শিরোনাম</label>
                      <input
                        type="text"
                        value={draft.share?.title || ''}
                        onChange={(e) =>
                          setDraft({ ...draft, share: { ...draft.share, title: e.target.value } })
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">শেয়ার ছবি লিংক</label>
                      <input
                        type="url"
                        value={draft.share?.imageUrl || ''}
                        onChange={(e) =>
                          setDraft({ ...draft, share: { ...draft.share, imageUrl: e.target.value } })
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Ads Tracking Toggles (Strictly Gated) */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
                  <h2 className="text-sm font-extrabold text-slate-900">বিজ্ঞাপন ট্র্যাকিং</h2>
                  <div className="space-y-2">
                    {(
                      [
                        { key: 'facebook', name: 'Facebook Pixel', status: adsMatrix.facebook },
                        { key: 'tiktok', name: 'TikTok Pixel', status: adsMatrix.tiktok },
                        { key: 'google', name: 'Google Tag / Ads', status: adsMatrix.google },
                      ] as const
                    ).map((item) => {
                      const connected = item.status.connected;
                      const enabled = connected && Boolean(draft.tracking?.[item.key]);
                      return (
                        <div
                          key={item.key}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-800">{item.name}</span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                connected
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-slate-200 text-slate-600 border-slate-300'
                              }`}
                            >
                              {item.status.labelBn}
                            </span>
                          </div>
                          <input
                            type="checkbox"
                            disabled={!connected}
                            checked={enabled}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                tracking: {
                                  ...draft.tracking,
                                  [item.key]: e.target.checked,
                                },
                              })
                            }
                            className="w-4 h-4 accent-[#0F766E] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* RIGHT: STICKY LIVE PREVIEW */}
              <div
                className={`lg:col-span-6 min-w-0 w-full lg:sticky lg:top-4 bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs ${
                  mobileDesignPane === 'editor' ? 'hidden lg:block' : 'block'
                }`}
              >
                <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-800">লাইভ প্রিভিউ</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleChangePreviewDevice('mobile')}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                        previewDevice === 'mobile'
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>মোবাইল</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChangePreviewDevice('desktop')}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                        previewDevice === 'desktop'
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>ডেস্কটপ</span>
                    </button>
                  </div>
                </div>
                <div className="p-3 bg-slate-100 max-h-[78vh] overflow-y-auto overflow-x-hidden min-w-0">
                  <ScaledLivePreviewFrame device={previewDevice}>
                    <ProductLandingPageView
                      landingPage={draft}
                      product={draftEffectiveProduct}
                      allProducts={products}
                      siteSettings={settings}
                      isPreviewMode
                    />
                  </ScaledLivePreviewFrame>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: হিসাব */}
        {detailTab === 'analytics' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs font-semibold text-slate-500">পেজ ভিজিট</p>
                <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                  {toBanglaDigits(pageStats.visits)}
                </p>
                <p className="text-[11px] font-semibold text-[#0F766E] mt-1">
                  নতুন হিসাব (এই আপডেট থেকে)
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs font-semibold text-slate-500">মোট অর্ডার</p>
                <p className="text-2xl font-extrabold text-[#0F766E] mt-1 tabular-nums">
                  {toBanglaDigits(pageStats.totalOrders)}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs font-semibold text-slate-500">কনভার্সন রেট</p>
                <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                  {toBanglaDigits(pageStats.conversionPercent)}%
                </p>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#0F766E]" />
                  <span>গত ৭ দিনের অর্ডার চার্ট</span>
                </h2>
              </div>
              {(() => {
                const maxOrders = Math.max(1, ...pageStats.dailySeries.map((d) => d.count));
                return (
                  <div className="grid grid-cols-7 gap-2 items-end h-44 pt-4">
                    {pageStats.dailySeries.map((day) => {
                      const pct = Math.round((day.count / maxOrders) * 100);
                      return (
                        <div key={day.dateKey} className="flex flex-col items-center justify-end h-full gap-1.5">
                          <span className="text-[11px] font-bold text-slate-700 tabular-nums">
                            {toBanglaDigits(day.count)}
                          </span>
                          <div className="w-full max-w-[44px] flex-1 flex items-end bg-slate-100 rounded-lg overflow-hidden">
                            <div
                              className="w-full rounded-t-lg transition-all"
                              style={{
                                height: `${Math.max(day.count > 0 ? 12 : 4, pct)}%`,
                                backgroundColor: day.count > 0 ? '#0F766E' : '#CBD5E1',
                              }}
                            />
                          </div>
                          <span className="text-[11px] font-semibold text-slate-600">{day.labelBn}</span>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* TAB 4: Incomplete */}
        {detailTab === 'incomplete' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-slate-900">এই পেজের অসম্পূর্ণ অর্ডারসমূহ</h2>
              <span className="text-xs font-semibold text-slate-500">
                {toBanglaDigits(activePageIncompletes.length)}টি
              </span>
            </div>
            {activePageIncompletes.length === 0 ? (
              <div className="p-8 text-center text-xs font-semibold text-slate-500">
                এই পেজে এখনো কোনো অসম্পূর্ণ অর্ডার লিড নেই।
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activePageIncompletes.map((inc) => {
                  const cleanMob = normalizeBDPhoneNumber(inc.customerMobile || '');
                  const waHref = cleanMob
                    ? `https://wa.me/${cleanMob.startsWith('0') ? `88${cleanMob}` : cleanMob}`
                    : '';
                  return (
                    <div key={inc.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-900">
                            {inc.customerName || 'নাম দেওয়া হয়নি'}
                          </span>
                          <span className="text-xs font-mono text-slate-700">
                            {inc.customerMobile || 'নম্বর নেই'}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                            {getIncompleteStageLabelBn(inc.progressStage)}
                          </span>
                          {inc.status === 'converted_later' && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                              পরে অর্ডার করেছে {inc.convertedOrderId ? `(#${inc.convertedOrderId})` : ''}
                            </span>
                          )}
                          {inc.status === 'converted_manual' && (
                            <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-[#0F766E] text-[10px] font-bold">
                              অর্ডারে রূপান্তরিত {inc.convertedOrderId ? `(#${inc.convertedOrderId})` : ''}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {formatBanglaOrderDateTime(inc.updatedAt || inc.createdAt, true)} · {inc.fullAddress || 'ঠিকানা নেই'}
                          {inc.customerIp ? ` · IP: ${inc.customerIp}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {cleanMob && (
                          <a
                            href={`tel:${cleanMob}`}
                            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-800 inline-flex items-center gap-1"
                          >
                            <Phone className="w-3.5 h-3.5 text-[#0F766E]" />
                            <span>কল</span>
                          </a>
                        )}
                        {waHref && (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-bold text-emerald-800 inline-flex items-center gap-1"
                          >
                            <SiWhatsapp className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                        {onConvertIncompleteToOrder && inc.status === 'abandoned' && (
                          <button
                            type="button"
                            onClick={() => onConvertIncompleteToOrder(inc)}
                            className="h-8 px-2.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-[11px] font-bold cursor-pointer"
                          >
                            অর্ডারে রূপান্তর
                          </button>
                        )}
                        {onDeleteIncompleteOrder && (
                          <button
                            type="button"
                            onClick={() => onDeleteIncompleteOrder(inc.id)}
                            className="h-8 px-2.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-[11px] font-bold cursor-pointer"
                          >
                            মুছুন
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Standalone -> Store Promote Modal + Preview Modal reused below */}
        {promotePage && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form
              onSubmit={handleConfirmPromoteToStore}
              className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-slate-900">স্টোরে যোগ করুন</h2>
                <button
                  type="button"
                  onClick={() => setPromotePage(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600">
                "{promotePage.standaloneProduct?.name || promotePage.name}" পণ্যটি স্টোর ক্যাটালগে যোগ হবে এবং এই ল্যান্ডিং পেজের লিংক ও পুরনো অর্ডার সব আগের মতোই থাকবে।
              </p>
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">ক্যাটাগরি বাছাই করুন *</label>
                  <select
                    value={promoteCategory}
                    onChange={(e) => setPromoteCategory(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                  >
                    {(categories.length > 0 ? categories : [{ id: 'gen', name: 'General' } as Category]).map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">শুরুর স্টক</label>
                    <input
                      type="number"
                      min={0}
                      value={promoteStock}
                      onChange={(e) => setPromoteStock(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">SKU</label>
                    <input
                      type="text"
                      value={promoteSku}
                      onChange={(e) => setPromoteSku(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPromotePage(null)}
                  className="h-9 px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isPromoting}
                  className="h-9 px-4 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {isPromoting ? 'যোগ হচ্ছে...' : 'স্টোরে যোগ করুন'}
                </button>
              </div>
            </form>
          </div>
        )}

        {previewModalPage && (
          <div className="fixed inset-0 z-50 bg-slate-950/75 flex flex-col">
            <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-extrabold text-slate-900 truncate">
                  প্রিভিউ: {previewModalPage.name}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleChangePreviewDevice('mobile')}
                  className={`h-8 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                    previewDevice === 'mobile' ? 'bg-[#0F766E] text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>মোবাইল</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleChangePreviewDevice('desktop')}
                  className={`h-8 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                    previewDevice === 'desktop' ? 'bg-[#0F766E] text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>ডেস্কটপ</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewModalPage(null)}
                  className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3 sm:p-6 flex justify-center bg-slate-900/40">
              <div
                className={`bg-white rounded-2xl overflow-hidden shadow-2xl ${
                  previewDevice === 'mobile' ? 'w-[375px] max-w-full' : 'w-full max-w-5xl'
                }`}
              >
                <ProductLandingPageView
                  landingPage={previewModalPage}
                  product={resolveLandingPageEffectiveProduct(previewModalPage, products)}
                  allProducts={products}
                  siteSettings={settings}
                  isPreviewMode
                />
              </div>
            </div>
          </div>
        )}
        {activeConflictModalNode}
      </div>
    );
  }

  // ============================================================================
  // MAIN LANDING PAGES LIST / CLEAN EMPTY STATE
  // ============================================================================
  return (
    <div className="space-y-4">
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-[180] px-4 py-2.5 rounded-xl shadow-lg border text-xs font-bold flex items-center gap-2 ${
            toast.tone === 'error'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'bg-[#0F766E] text-white border-teal-700'
          }`}
        >
          {toast.tone === 'error' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
          ল্যান্ডিং পেজ ও সেলস ফানেল
        </h1>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* View Toggle: কার্ড | টেবিল (remembered per user) */}
          <div
            role="group"
            aria-label="ভিউ নির্বাচন"
            className="inline-flex items-center rounded-xl border border-[#EAE0C8] bg-[#FAF8F2] p-0.5"
          >
            <button
              type="button"
              onClick={() => handleChangeViewMode('card')}
              aria-pressed={viewMode === 'card'}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'card'
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>কার্ড</span>
            </button>
            <button
              type="button"
              onClick={() => handleChangeViewMode('table')}
              aria-pressed={viewMode === 'table'}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'table'
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>টেবিল</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              resetCreateForm();
              setIsCreateModalOpen(true);
            }}
            className="h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-xs cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
            <span>নতুন ল্যান্ডিং পেজ</span>
          </button>
        </div>
      </div>

      {/* Real KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <p className="text-xs font-semibold text-slate-500">মোট পেজ</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {toBanglaDigits(kpiSummary.totalPages)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <p className="text-xs font-semibold text-slate-500">লাইভ পেজ</p>
          <p className="text-2xl font-extrabold text-[#0F766E] mt-1 tabular-nums">
            {toBanglaDigits(kpiSummary.livePages)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <p className="text-xs font-semibold text-slate-500">আজকের অর্ডার (সব পেজ)</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {toBanglaDigits(kpiSummary.todayPageOrders)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <p className="text-xs font-semibold text-slate-500">আজকের incomplete</p>
          <p className="text-2xl font-extrabold text-[#D97706] mt-1 tabular-nums">
            {toBanglaDigits(kpiSummary.todayIncomplete)}
          </p>
        </div>
      </div>

      {/* Clean Empty State vs Populated List */}
      {landingPages.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-12 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FFF9EC] border border-[#F2A007]/40 flex items-center justify-center text-[#0F766E]">
            <LayoutTemplate className="w-7 h-7" />
          </div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
            এখনো কোনো ল্যান্ডিং পেজ তৈরি হয়নি
          </h2>
          <button
            type="button"
            onClick={() => {
              resetCreateForm();
              setIsCreateModalOpen(true);
            }}
            className="h-11 px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
            <span>নতুন ল্যান্ডিং পেজ তৈরি করুন</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Search + Filters Bar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="পেজের নাম, লিংক বা পণ্য দিয়ে খুঁজুন..."
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-xs sm:text-sm focus:border-[#0F766E] outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilterOption)}
                className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
              >
                <option value="all">সব অবস্থা</option>
                <option value="active">লাইভ</option>
                <option value="draft">খসড়া</option>
                <option value="closed">বন্ধ</option>
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
              >
                <option value="newest">নতুন আগে</option>
                <option value="most_orders">বেশি অর্ডার</option>
              </select>
            </div>
          </div>

          {visiblePages.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs font-semibold text-slate-500">
              আপনার খোঁজা তথ্য অনুযায়ী কোনো পেজ পাওয়া যায়নি।
            </div>
          ) : viewMode === 'table' ? (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#FAF8F2] text-xs font-bold text-slate-600">
                      <th className="py-2.5 pl-4 pr-2 whitespace-nowrap">থাম্বনেইল</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap">পেজের নাম</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap">পাবলিক লিংক</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap">পণ্য</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap text-center">অবস্থা</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap text-right">ভিজিট</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap text-right">অর্ডার</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap text-right">আয়</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap text-right">কনভার্সন</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap">শেষ আপডেট</th>
                      <th className="py-2.5 pl-2.5 pr-4 whitespace-nowrap text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visiblePages.map((lp) => {
                      const effProd = resolveLandingPageEffectiveProduct(lp, products);
                      const thumb =
                        lp.hero?.galleryImages?.[0] ||
                        effProd?.images?.[0] ||
                        lp.standaloneProduct?.photos?.[0] ||
                        '';
                      const prodName =
                        effProd?.banglaName ||
                        effProd?.name ||
                        lp.standaloneProduct?.name ||
                        'পণ্য নির্ধারিত নেই';
                      const st =
                        statsByPageId.get(lp.id) ||
                        computeLandingPageStats(lp, orders, incompleteOrders);
                      const sMeta = STATUS_META[lp.status || 'draft'];
                      const updatedText = formatBanglaOrderDateTime(
                        lp.updatedAt || lp.createdAt,
                        true,
                        { includeWeekday: false, includeTime: false }
                      );

                      return (
                        <tr
                          key={lp.id}
                          className="hover:bg-[#FFF9EC]/50 transition-colors"
                        >
                          {/* থাম্বনেইল */}
                          <td className="py-2 pl-4 pr-2 align-middle">
                            <div className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0">
                              {thumb ? (
                                <img
                                  src={getOptimizedImageUrl(thumb, 120)}
                                  alt={lp.name}
                                  className="w-full h-full object-cover"
                                  onError={handleImageError}
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-slate-400">
                                  <ShoppingBag className="w-4 h-4" />
                                </div>
                              )}
                            </div>
                          </td>

                          {/* পেজের নাম */}
                          <td className="py-2 px-2.5 align-middle max-w-[200px]">
                            <button
                              type="button"
                              onClick={() => openLandingPageEditor(lp.id, 'summary')}
                              className="text-left font-bold text-slate-900 hover:text-[#0F766E] transition-colors truncate block max-w-full cursor-pointer"
                              title={lp.name}
                            >
                              {lp.name}
                            </button>
                          </td>

                          {/* পাবলিক লিংক */}
                          <td className="py-2 px-2.5 align-middle max-w-[300px]">
                            {(() => {
                              const fullPublicUrl = buildLandingPagePublicUrl(lp.slug);
                              const badSlug = isGibberishLandingPageSlug(lp.slug);
                              return (
                                <div className="space-y-1">
                                  <div className="inline-flex items-center gap-1.5 max-w-full">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenInStorefront(lp)}
                                      className={`font-mono text-[13px] truncate max-w-[225px] text-left hover:underline cursor-pointer ${
                                        badSlug ? 'text-amber-800 font-semibold' : 'text-slate-700 hover:text-[#0F766E]'
                                      }`}
                                      title={`স্টোরে দেখুন: ${fullPublicUrl}`}
                                    >
                                      {fullPublicUrl}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleCopySlugUrl(lp)}
                                      title="লিংক কপি করুন"
                                      aria-label="লিংক কপি করুন"
                                      className="h-7 px-2 rounded-md border border-slate-300 bg-white text-slate-700 hover:text-[#0F766E] hover:border-[#0F766E] hover:bg-teal-50 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                                    >
                                      {copiedPageId === lp.id ? (
                                        <Check className="w-3 h-3" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                      <span>{copiedPageId === lp.id ? 'কপি হয়েছে' : 'কপি'}</span>
                                    </button>
                                  </div>
                                  {badSlug && (
                                    <button
                                      type="button"
                                      data-testid="lp-slug-warning-badge"
                                      onClick={() => {
                                        openLandingPageEditor(lp.id, 'design');
                                        setIsSlugUnlocked(true);
                                        setDesignSlugError('অর্থবোধক স্লাগ দিন (যেমন: product-offer)');
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 text-[10.5px] font-bold cursor-pointer"
                                    >
                                      <AlertCircle className="w-3 h-3 shrink-0" />
                                      <span>স্লাগ ঠিক করুন</span>
                                    </button>
                                  )}
                                </div>
                              );
                            })()}
                          </td>

                          {/* পণ্য */}
                          <td className="py-2 px-2.5 align-middle max-w-[175px]">
                            <span
                              className="text-slate-700 font-medium truncate block"
                              title={prodName}
                            >
                              {prodName}
                            </span>
                          </td>

                          {/* অবস্থা */}
                          <td className="py-2 px-2.5 align-middle text-center whitespace-nowrap">
                            <div className="inline-flex flex-col items-center gap-1">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold ${sMeta.badgeClass}`}
                              >
                                {sMeta.labelBn}
                              </span>
                              {isLandingPageContentIncomplete(lp).incomplete && (
                                <span
                                  data-testid="lp-content-pending-badge"
                                  title={isLandingPageContentIncomplete(lp).reasonsBn.join(' • ')}
                                  className="inline-block px-2 py-0.5 rounded-md border border-amber-300 bg-amber-50 text-amber-800 text-[10px] font-bold"
                                >
                                  কনটেন্ট বাকি
                                </span>
                              )}
                            </div>
                          </td>

                          {/* ভিজিট */}
                          <td className="py-2 px-2.5 align-middle text-right whitespace-nowrap tabular-nums font-semibold text-slate-800">
                            {toBanglaDigits(st.visits)}
                          </td>

                          {/* অর্ডার */}
                          <td className="py-2 px-2.5 align-middle text-right whitespace-nowrap tabular-nums font-bold text-[#0F766E]">
                            {toBanglaDigits(st.totalOrders)}
                          </td>

                          {/* আয় */}
                          <td className="py-2 px-2.5 align-middle text-right whitespace-nowrap tabular-nums font-bold text-slate-900">
                            ৳{toBanglaDigits(Math.round(st.totalRevenue || 0).toLocaleString())}
                          </td>

                          {/* কনভার্সন */}
                          <td className="py-2 px-2.5 align-middle text-right whitespace-nowrap tabular-nums font-semibold text-slate-800">
                            {toBanglaDigits(st.conversionPercent)}%
                          </td>

                          {/* শেষ আপডেট */}
                          <td className="py-2 px-2.5 align-middle whitespace-nowrap text-xs text-slate-600 tabular-nums">
                            {updatedText}
                          </td>

                          {/* অ্যাকশন (icon buttons) */}
                          <td className="py-2 pl-2.5 pr-4 align-middle text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openLandingPageEditor(lp.id, 'design')}
                                title="সম্পাদনা"
                                aria-label="সম্পাদনা"
                                className="w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-[#0F766E] hover:border-teal-200 hover:bg-teal-50 inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setPreviewModalPage(lp)}
                                title="প্রিভিউ"
                                aria-label="প্রিভিউ"
                                className="w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-[#0F766E] hover:border-teal-200 hover:bg-teal-50 inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenInStorefront(lp)}
                                title="স্টোরে দেখুন"
                                aria-label="স্টোরে দেখুন"
                                className="w-7 h-7 rounded-lg border border-teal-200 bg-teal-50/70 text-[#0F766E] hover:bg-teal-100 inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDuplicatePage(lp)}
                                title="ডুপ্লিকেট"
                                aria-label="ডুপ্লিকেট"
                                className="w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-[#0F766E] hover:border-teal-200 hover:bg-teal-50 inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <CopyPlus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(lp)}
                                title={lp.status === 'active' ? 'বন্ধ করুন' : 'চালু করুন'}
                                aria-label={lp.status === 'active' ? 'বন্ধ করুন' : 'চালু করুন'}
                                className={`w-7 h-7 rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer ${
                                  lp.status === 'active'
                                    ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                }`}
                              >
                                <Power className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTargetPage(lp)}
                                title="মুছুন"
                                aria-label="মুছুন"
                                className="w-7 h-7 rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {visiblePages.map((lp) => {
                const effProd = resolveLandingPageEffectiveProduct(lp, products);
                const thumb =
                  lp.hero?.galleryImages?.[0] ||
                  effProd?.images?.[0] ||
                  lp.standaloneProduct?.photos?.[0] ||
                  '';
                const prodName =
                  effProd?.banglaName ||
                  effProd?.name ||
                  lp.standaloneProduct?.name ||
                  'পণ্য নির্ধারিত নেই';
                const st = statsByPageId.get(lp.id) || computeLandingPageStats(lp, orders, incompleteOrders);
                const sMeta = STATUS_META[lp.status || 'draft'];
                const url = buildLandingPagePublicUrl(lp.slug);
                const cardUpdatedText = formatBanglaOrderDateTime(
                  lp.updatedAt || lp.createdAt,
                  true,
                  { includeWeekday: false, includeTime: false }
                );

                return (
                  <div
                    key={lp.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between gap-3 shadow-2xs hover:border-slate-300 transition-colors"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start gap-3">
                        <div className="w-16 h-16 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden shrink-0">
                          {thumb ? (
                            <img
                              src={getOptimizedImageUrl(thumb, 180)}
                              alt={lp.name}
                              className="w-full h-full object-cover"
                              onError={handleImageError}
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-400">
                              <ShoppingBag className="w-6 h-6" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <h2 className="text-sm font-extrabold text-slate-900 truncate">{lp.name}</h2>
                            <span className={`px-2 py-0.5 rounded-md border text-[10.5px] font-bold shrink-0 ${sMeta.badgeClass}`}>
                              {sMeta.labelBn}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-slate-600 truncate">{prodName}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            শেষ আপডেট: {cardUpdatedText}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                              {lp.productSource === 'store' ? 'স্টোরের পণ্য' : 'আলাদা পণ্য'}
                            </span>
                            {isLandingPageContentIncomplete(lp).incomplete && (
                              <span
                                data-testid="lp-content-pending-badge-mobile"
                                title={isLandingPageContentIncomplete(lp).reasonsBn.join(' • ')}
                                className="px-2 py-0.5 rounded-md border border-amber-300 bg-amber-50 text-amber-800 text-[10px] font-bold"
                              >
                                কনটেন্ট বাকি
                              </span>
                            )}
                            {isGibberishLandingPageSlug(lp.slug) && (
                              <button
                                type="button"
                                data-testid="lp-slug-warning-badge-mobile"
                                onClick={() => {
                                  openLandingPageEditor(lp.id, 'design');
                                  setIsSlugUnlocked(true);
                                  setDesignSlugError('অর্থবোধক স্লাগ দিন (যেমন: product-offer)');
                                }}
                                className="px-2 py-0.5 rounded-md border border-amber-300 bg-amber-50 text-amber-800 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <AlertCircle className="w-3 h-3" />
                                <span>স্লাগ ঠিক করুন</span>
                              </button>
                            )}
                            {lp.promotedFromStandaloneAt && (
                              <span className="px-2 py-0.5 rounded-md bg-teal-50 text-[#0F766E] text-[10px] font-bold">
                                স্টোরে যুক্ত
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Copyable clean /lp/<slug> link */}
                      <div className="flex items-center justify-between gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenInStorefront(lp)}
                          className="text-[13px] font-mono text-slate-700 hover:text-[#0F766E] hover:underline truncate text-left cursor-pointer min-w-0 flex-1"
                          title={`স্টোরে দেখুন: ${url}`}
                        >
                          {url}
                        </button>
                        <div className="inline-flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenInStorefront(lp)}
                            title="স্টোরে দেখুন"
                            aria-label="স্টোরে দেখুন"
                            className="p-1 rounded-lg bg-white border border-slate-300 text-slate-700 hover:text-[#0F766E] hover:border-[#0F766E] hover:bg-teal-50 inline-flex items-center justify-center cursor-pointer"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopySlugUrl(lp)}
                            className="px-2 py-0.5 rounded-lg bg-white border border-slate-300 text-[11px] font-semibold text-slate-700 hover:text-[#0F766E] hover:border-[#0F766E] hover:bg-teal-50 inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedPageId === lp.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            <span>{copiedPageId === lp.id ? 'কপি হয়েছে' : 'কপি'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Real Lifetime Metrics Line */}
                      <div className="bg-[#FFF9EC]/70 rounded-xl border border-[#F2A007]/25 p-2 space-y-1.5">
                        <div className="px-1">
                          <span className="text-[10px] font-bold text-slate-500">সর্বমোট</span>
                        </div>
                        <div className="grid grid-cols-4 gap-2 text-center">
                          <div>
                            <p className="text-[10px] font-semibold text-slate-500">ভিজিট</p>
                            <p className="text-xs font-extrabold text-slate-900 tabular-nums">
                              {toBanglaDigits(st.visits)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] font-semibold text-slate-500">অর্ডার</p>
                            <p className="text-xs font-extrabold text-[#0F766E] tabular-nums">
                              {toBanglaDigits(st.totalOrders)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] font-semibold text-slate-500">আয়</p>
                            <p className="text-xs font-extrabold text-slate-900 tabular-nums">
                              ৳{toBanglaDigits(Math.round(st.totalRevenue || 0).toLocaleString())}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] font-semibold text-slate-500">কনভার্সন</p>
                            <p className="text-xs font-extrabold text-slate-900 tabular-nums">
                              {toBanglaDigits(st.conversionPercent)}%
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="space-y-2 pt-1 border-t border-slate-100">
                      {lp.productSource === 'standalone' && (
                        <button
                          type="button"
                          onClick={() => openPromoteModal(lp)}
                          className="w-full h-8 rounded-xl border border-[#F2A007] bg-[#FFF9EC] hover:bg-amber-100 text-xs font-bold text-amber-900 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <PackagePlus className="w-3.5 h-3.5 text-[#D97706]" />
                          <span>স্টোরে যোগ করুন</span>
                        </button>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            openLandingPageEditor(lp.id, 'design');
                          }}
                          className="flex-1 min-w-[78px] h-8 px-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>সম্পাদনা</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewModalPage(lp)}
                          className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          <span>প্রিভিউ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenInStorefront(lp)}
                          title="স্টোরে দেখুন"
                          aria-label="স্টোরে দেখুন"
                          className="h-8 px-2.5 rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-100 text-[11px] font-bold text-[#0F766E] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>স্টোরে দেখুন</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            openLandingPageEditor(lp.id, 'summary');
                          }}
                          className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer"
                        >
                          সারাংশ
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicatePage(lp)}
                          className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer"
                        >
                          ডুপ্লিকেট
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(lp)}
                          className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold cursor-pointer ${
                            lp.status === 'active'
                              ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          {lp.status === 'active' ? 'বন্ধ' : 'চালু'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTargetPage(lp)}
                          className="h-8 px-2.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-[11px] font-bold cursor-pointer"
                        >
                          মুছুন
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* CREATE NEW LANDING PAGE MODAL */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 overflow-y-auto flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleCreatePageSubmit}
            className="bg-white rounded-2xl max-w-2xl w-full p-5 sm:p-6 space-y-4 border border-slate-200 shadow-2xl my-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">নতুন ল্যান্ডিং পেজ তৈরি</h2>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {createError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{createError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">পেজের নাম *</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewName(val);
                    if (!slugTouched) setNewSlug(generateLandingPageSlug(val));
                  }}
                  placeholder="যেমন: প্রিমিয়াম কম্বো অফার"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs sm:text-sm focus:border-[#0F766E] outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">লিংক *</label>
                <input
                  type="text"
                  value={newSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setNewSlug(sanitizeLandingPageSlugTyping(e.target.value));
                  }}
                  onBlur={(e) => {
                    const trimmed = e.target.value.trim();
                    if (trimmed) setNewSlug(generateLandingPageSlug(trimmed));
                  }}
                  placeholder="premium-combo-offer"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono focus:border-[#0F766E] outline-none"
                />
                {newSlug && (
                  <p className="text-[11px] font-mono text-slate-500 mt-1 truncate">
                    {buildLandingPagePublicUrl(newSlug)}
                  </p>
                )}
              </div>
            </div>

            {/* Product Source Toggle */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 block">কোন পণ্য দেখাবেন?</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setNewProductSource('store')}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                    newProductSource === 'store'
                      ? 'border-[#0F766E] bg-teal-50/70 ring-1 ring-[#0F766E]'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-extrabold text-slate-900">স্টোরের পণ্য</p>
                </button>
                <button
                  type="button"
                  onClick={() => setNewProductSource('standalone')}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                    newProductSource === 'standalone'
                      ? 'border-[#0F766E] bg-teal-50/70 ring-1 ring-[#0F766E]'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-extrabold text-slate-900">আলাদা পণ্য (শুধু এই পেজে)</p>
                </button>
              </div>
            </div>

            {newProductSource === 'store' ? (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={storeSearchQuery}
                    onChange={(e) => setStoreSearchQuery(e.target.value)}
                    placeholder="স্টোরের পণ্য খুঁজুন..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div className="max-h-52 overflow-y-auto space-y-1.5 border border-slate-200 rounded-xl p-2 bg-slate-50">
                  {storeProductsFiltered.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-4">কোনো পণ্য পাওয়া যায়নি</p>
                  ) : (
                    storeProductsFiltered.map((p) => {
                      const picked = pickedStoreProductId === p.id;
                      const existingActiveLp = findActiveLandingPageForProduct(p.id, landingPages);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setPickedStoreProductId(p.id)}
                          className={`w-full flex items-center gap-3 p-2 rounded-xl border text-left cursor-pointer ${
                            picked
                              ? 'border-[#0F766E] bg-teal-50'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <img
                            src={getOptimizedImageUrl(p.images?.[0] || '', 120)}
                            alt={p.name}
                            className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                            onError={handleImageError}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-slate-900 truncate">{p.banglaName || p.name}</p>
                            <p className="text-[11px] text-slate-500">
                              ৳{p.price} · স্টক: {p.stock}
                            </p>
                          </div>
                          {existingActiveLp && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800 shrink-0">
                              চালু পেজ আছে
                            </span>
                          )}
                          {picked && <Check className="w-4 h-4 text-[#0F766E] shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
                {pickedStoreProductId && (() => {
                  const conflictPage = findActiveLandingPageForProduct(pickedStoreProductId, landingPages);
                  if (!conflictPage) return null;
                  return (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        এই পণ্যের জন্য "{conflictPage.name}" ল্যান্ডিং পেজটি ইতিমধ্যে চালু আছে। তৈরি করার সময় কোনটি চালু থাকবে তা বেছে নিতে পারবেন।
                      </span>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="space-y-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-3">
                    <label className="text-xs font-bold text-slate-700 block mb-1">পণ্যের নাম *</label>
                    <input
                      type="text"
                      value={standaloneName}
                      onChange={(e) => setStandaloneName(e.target.value)}
                      placeholder="পণ্যের নাম লিখুন"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">দাম (৳) *</label>
                    <input
                      type="number"
                      value={standalonePrice}
                      onChange={(e) => setStandalonePrice(e.target.value)}
                      placeholder="1250"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">আগের দাম (৳)</label>
                    <input
                      type="number"
                      value={standaloneOldPrice}
                      onChange={(e) => setStandaloneOldPrice(e.target.value)}
                      placeholder="1650"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">স্টক লেখা (ঐচ্ছিক)</label>
                    <input
                      type="text"
                      value={standaloneStockText}
                      onChange={(e) => setStandaloneStockText(e.target.value)}
                      placeholder="সীমিত স্টক"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs"
                    />
                  </div>
                </div>

                {/* Standalone Photos */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700">পণ্যের ছবি</label>
                    <label className="h-8 px-2.5 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>আপলোড</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          handleUploadImageFiles(e.target.files, (urls) =>
                            setStandalonePhotos((prev) => [...prev, ...urls])
                          );
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={standalonePhotoUrlInput}
                      onChange={(e) => setStandalonePhotoUrlInput(e.target.value)}
                      placeholder="অথবা ছবির URL পেস্ট করুন"
                      className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (standalonePhotoUrlInput.trim()) {
                          setStandalonePhotos((prev) => [...prev, standalonePhotoUrlInput.trim()]);
                          setStandalonePhotoUrlInput('');
                        }
                      }}
                      className="h-9 px-3 rounded-lg bg-slate-800 text-white text-xs font-bold cursor-pointer"
                    >
                      যোগ
                    </button>
                  </div>
                  {standalonePhotos.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {standalonePhotos.map((u, idx) => (
                        <div key={`${u}-${idx}`} className="relative w-14 h-14 rounded-lg overflow-hidden border border-slate-200">
                          <img src={u} alt="" className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setStandalonePhotos((prev) => prev.filter((_, i) => i !== idx))}
                            className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Standalone Hand-Typed Variants */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">ভ্যারিয়েন্ট (ঐচ্ছিক)</label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={newVariantLabel}
                      onChange={(e) => setNewVariantLabel(e.target.value)}
                      placeholder="যেমন: কালো · XL বা ৫০০ গ্রাম"
                      className="flex-1 min-w-[140px] h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <input
                      type="number"
                      value={newVariantPrice}
                      onChange={(e) => setNewVariantPrice(e.target.value)}
                      placeholder="দাম (ঐচ্ছিক)"
                      className="w-28 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newVariantLabel.trim()) return;
                        setStandaloneVariants((prev) => [
                          ...prev,
                          {
                            id: `sv_${Date.now()}_${prev.length}`,
                            label: newVariantLabel.trim(),
                            ...(newVariantPrice ? { price: Number(newVariantPrice) } : {}),
                          },
                        ]);
                        setNewVariantLabel('');
                        setNewVariantPrice('');
                      }}
                      className="h-9 px-3 rounded-lg bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
                    >
                      যোগ করুন
                    </button>
                  </div>
                  {standaloneVariants.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {standaloneVariants.map((sv) => (
                        <span
                          key={sv.id}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <span>
                            {sv.label}
                            {sv.price ? ` (৳${sv.price})` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => setStandaloneVariants((prev) => prev.filter((x) => x.id !== sv.id))}
                            className="text-rose-600 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">বিবরণ</label>
                  <textarea
                    rows={2}
                    value={standaloneDescription}
                    onChange={(e) => setStandaloneDescription(e.target.value)}
                    placeholder="পণ্যের বিবরণ লিখুন..."
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-white text-xs"
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="h-10 px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={isCreating}
                className="h-10 px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {isCreating ? 'তৈরি হচ্ছে...' : 'পেজ তৈরি করুন'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* STANDALONE -> STORE PROMOTION MODAL */}
      {promotePage && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmPromoteToStore}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-slate-900">স্টোরে যোগ করুন</h2>
              <button
                type="button"
                onClick={() => setPromotePage(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              "{promotePage.standaloneProduct?.name || promotePage.name}" পণ্যটি স্টোর ক্যাটালগে যোগ হবে এবং এই ল্যান্ডিং পেজ ও এর পুরনো অর্ডারগুলো স্বয়ংক্রিয়ভাবে যুক্ত থাকবে।
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">ক্যাটাগরি বাছাই করুন *</label>
                <select
                  value={promoteCategory}
                  onChange={(e) => setPromoteCategory(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                >
                  {(categories.length > 0 ? categories : [{ id: 'gen', name: 'General' } as Category]).map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">শুরুর স্টক</label>
                  <input
                    type="number"
                    min={0}
                    value={promoteStock}
                    onChange={(e) => setPromoteStock(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">SKU</label>
                  <input
                    type="text"
                    value={promoteSku}
                    onChange={(e) => setPromoteSku(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPromotePage(null)}
                className="h-9 px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={isPromoting}
                className="h-9 px-4 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {isPromoting ? 'যোগ হচ্ছে...' : 'স্টোরে যোগ করুন'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE CONFIRM MODAL */}
      {deleteTargetPage && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 border border-slate-200 shadow-2xl">
            <h2 className="text-base font-extrabold text-slate-900">পেজ মুছে ফেলবেন?</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              "{deleteTargetPage.name}" ল্যান্ডিং পেজটি মুছে যাবে। তবে এই পেজ থেকে আসা পূর্বের অর্ডারগুলো নিরাপদ থাকবে।
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTargetPage(null)}
                className="h-9 px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                না, থাকুক
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDeletePage}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, মুছুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PREVIEW MODAL */}
      {previewModalPage && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex flex-col">
          <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-900 truncate">
              প্রিভিউ: {previewModalPage.name}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleChangePreviewDevice('mobile')}
                className={`h-8 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                  previewDevice === 'mobile' ? 'bg-[#0F766E] text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>মোবাইল</span>
              </button>
              <button
                type="button"
                onClick={() => handleChangePreviewDevice('desktop')}
                className={`h-8 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                  previewDevice === 'desktop' ? 'bg-[#0F766E] text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>ডেস্কটপ</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewModalPage(null)}
                className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-3 sm:p-6 flex justify-center bg-slate-900/40">
            <div
              className={`bg-white rounded-2xl overflow-hidden shadow-2xl ${
                previewDevice === 'mobile' ? 'w-[375px] max-w-full' : 'w-full max-w-5xl'
              }`}
            >
              <ProductLandingPageView
                landingPage={previewModalPage}
                product={resolveLandingPageEffectiveProduct(previewModalPage, products)}
                allProducts={products}
                siteSettings={settings}
                isPreviewMode
              />
            </div>
          </div>
        </div>
      )}
      {activeConflictModalNode}
    </div>
  );
};

export default AdminLandingPages;
