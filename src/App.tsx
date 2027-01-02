import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Header } from './components/Header';
import {
  ProductReviewStatsContext,
  ProductCardDesignContext,
  STOREFRONT_TOAST_EVENT,
  emitStorefrontToast,
  type ProductReviewStats,
} from './components/ProductCard';
import { StorefrontContentBlock } from './components/StorefrontContentBlock';
import {
  resolvePageBlocks,
  resolveProductCardConfig,
} from './utils/storePageBuilder';
import { buildStorefrontBrandCss } from './utils/brandColorEngine';
import { type HomeCollectionTabId } from './utils/homeCollectionMatcher';
import { resolveCanonicalEnglishPolicySlug } from './utils/policySlugHelper';
import { Footer } from './components/Footer';
import { MobileBottomNav } from './components/MobileBottomNav';
import type {
  ShopFilterState,
  ShopSortOption,
} from './components/ShopCatalogView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { resolveCartItemMaxStock } from './utils/deliveryConfigLite';
import {
  formatStorefrontUnavailableMessage,
  runCatalogStockSingleSourceRepair,
} from './utils/stockUtils';
import {
  AdminShellSkeleton,
  LandingPageSkeleton,
  ProductPageSkeleton,
  StorefrontRouteSkeleton,
} from './components/PageSkeletons';
import {
  clearAllCachedStaffOrders,
  readCachedCategories,
  readCachedLandingPages,
  readCachedProducts,
  readCachedSiteSettings,
  readCachedStaffOrders,
  writeCachedCategories,
  writeCachedLandingPages,
  writeCachedProducts,
  writeCachedSiteSettings,
  writeCachedStaffOrders,
} from './lib/storefrontCache';
import { prefixTitleForEnv } from './lib/appEnv.ts';

const ShopCatalogView = lazyWithRetry(() =>
  import('./components/ShopCatalogView').then((m) => ({ default: m.ShopCatalogView }))
);

const TrackOrderView = lazyWithRetry(() =>
  import('./components/TrackOrderView').then((m) => ({ default: m.TrackOrderView }))
);
const ContactView = lazyWithRetry(() =>
  import('./components/ContactView').then((m) => ({ default: m.ContactView }))
);
const PolicyView = lazyWithRetry(() =>
  import('./components/PolicyView').then((m) => ({ default: m.PolicyView }))
);

// Portals & Core Views: Lazy loaded with suspense to ensure ultra-fast initial storefront load
const AdminPortal = lazyWithRetry(() => import('./components/AdminPortal'));

// Secondary Views & Modals: Lazy-loaded on demand for maximum initial load performance
const ProductPageView = lazyWithRetry(() =>
  import('./components/ProductPageView').then((m) => ({ default: m.ProductPageView }))
);
const AuthPageView = lazyWithRetry(() =>
  import('./components/AuthPageView').then((m) => ({ default: m.AuthPageView }))
);
const CheckoutPageView = lazyWithRetry(() =>
  import('./components/CheckoutPageView').then((m) => ({ default: m.CheckoutPageView }))
);
const CheckoutModal = lazyWithRetry(() =>
  import('./components/CheckoutModal').then((m) => ({ default: m.CheckoutModal }))
);
const CartDrawer = lazyWithRetry(() =>
  import('./components/CartDrawer').then((m) => ({ default: m.CartDrawer }))
);
const OrderSuccessPageView = lazyWithRetry(() =>
  import('./components/OrderSuccessPageView').then((m) => ({ default: m.OrderSuccessPageView }))
);
const MaintenanceModal = lazyWithRetry(() =>
  import('./components/MaintenanceModal').then((m) => ({ default: m.MaintenanceModal }))
);
const StorefrontChatLauncher = lazyWithRetry(() =>
  import('./components/StorefrontChatLauncher').then((m) => ({ default: m.StorefrontChatLauncher }))
);
const StorefrontXadikWidget = lazyWithRetry(() =>
  import('./components/StorefrontXadikWidget').then((m) => ({ default: m.StorefrontXadikWidget }))
);
const OfferPopupModal = lazyWithRetry(() =>
  import('./components/OfferPopupModal').then((m) => ({ default: m.OfferPopupModal }))
);
const SalesPopToast = lazyWithRetry(() =>
  import('./components/SalesPopToast').then((m) => ({ default: m.SalesPopToast }))
);
const CustomerDashboard = lazyWithRetry(() =>
  import('./components/CustomerDashboard').then((m) => ({ default: m.CustomerDashboard }))
);
const AboutView = lazyWithRetry(() =>
  import('./components/AboutView').then((m) => ({ default: m.AboutView }))
);
const PolicyModal = lazyWithRetry(() =>
  import('./components/PolicyModal').then((m) => ({ default: m.PolicyModal }))
);
const ProductLandingPageView = lazyWithRetry(() =>
  import('./components/ProductLandingPageView').then((m) => ({ default: m.ProductLandingPageView }))
);
const MessengerOrderFormPage = lazyWithRetry(() =>
  import('./components/MessengerOrderFormPage').then((m) => ({ default: m.MessengerOrderFormPage }))
);
const TagProductsView = lazyWithRetry(() =>
  import('./components/TagProductsView').then((m) => ({ default: m.TagProductsView }))
);
const AIAssistantModal = lazyWithRetry(() =>
  import('./components/AIAssistantModal').then((m) => ({ default: m.AIAssistantModal }))
);
const CustomerAuthModal = lazyWithRetry(() =>
  import('./components/CustomerAuthModal').then((m) => ({ default: m.CustomerAuthModal }))
);
const AdminLoginModal = lazyWithRetry(() =>
  import('./components/admin/AdminLoginModal').then((m) => ({ default: m.AdminLoginModal }))
);
const SoftvallyHeader = lazyWithRetry(() =>
  import('./components/templates/softvally/SoftvallyHeader').then((m) => ({
    default: m.SoftvallyHeader,
  }))
);
const SoftvallyHome = lazyWithRetry(() =>
  import('./components/templates/softvally/SoftvallyHome').then((m) => ({
    default: m.SoftvallyHome,
  }))
);
const SoftvallyFooter = lazyWithRetry(() =>
  import('./components/templates/softvally/SoftvallyFooter').then((m) => ({
    default: m.SoftvallyFooter,
  }))
);
const SoftvallyBottomNav = lazyWithRetry(() =>
  import('./components/templates/softvally/SoftvallyBottomNav').then((m) => ({
    default: m.SoftvallyBottomNav,
  }))
);
const StorefrontTemplatePreviewOverlay = lazyWithRetry(() =>
  import('./components/templates/StorefrontTemplatePreviewOverlay').then((m) => ({
    default: m.StorefrontTemplatePreviewOverlay,
  }))
);
import { safeSetLocalStorage } from './lib/storage';
import { getEnvStorageKey } from './utils/envHelper';
import { sanitizeCart } from './utils/cartUtils';
import { evaluateCheckoutCoupon } from './lib/negotiationEngine';
import { applySEOMetaTags, applyCategorySEOMetaTags } from './utils/seo';
import { recordProductAction } from './utils/productPopularity';
import { sanitizeSiteSettings } from './utils/sanitizeSiteSettings';
import {
  applyTemplateConfigToSettings,
  buildTemplateScopedCss,
  resolveActiveTemplateId,
  resolveSingleTemplateConfig,
} from './utils/storefrontTemplates';
import type { StorefrontTemplateConfig, StorefrontTemplateId } from './types';
import {
  evaluateMaintenanceRuntime,
  migrateMaintenanceSettings,
} from './utils/maintenanceEngine';
import { isProductPublished } from './utils/storefrontHelpers';
import { normalizeCatalogProduct } from './utils/catalogueSanitizer';
import {
  stripPrivateProductSupplierFields,
  stripPrivateProductSupplierFieldsList,
} from './utils/supplierContactUtils';

import {
  Product,
  ProductHistoryEntry,
  Order,
  OrderItem,
  OrderTimelineEvent,
  Category,
  Coupon,
  UserRole,
  DeliveryAddress,
  SiteSettings,
  OrderStatus,
  CustomerRecord,
  StaffUser,
  CartActivity,
  CartActivityItem,
  VariantLibraryType,
  LandingPageRecord,
  Review,
} from './types';
import {
  LANDING_PAGE_UNAVAILABLE_MESSAGE_BN,
  buildCanonicalLandingPagePath,
  ensureUniqueLandingPageSlugs,
  extractLandingPageRouteParam,
  findActiveLandingPageForProduct,
  resolveLandingPageEffectiveProduct,
  resolveLandingPageRoute,
} from './lib/landingPageRouteUtils';
import { DEFAULT_VARIANT_TYPES, isColorAxis, isSizeAxis } from './utils/variantSystem';
import {
  INITIAL_WEBSITE_SETTINGS,
} from './data/initialSettings';
import {
  resolveOriginalImageMedia,
} from './lib/mediaResolverClient';
import {
  ensureInitialStaffSeeded,
  getProductsFromDB,
  getOrdersFromDB,
  saveOrderToDB,
  createOrderTransactionallyInDB,
  saveProductToDB,
  updateProductStockInDB,
  deleteProductFromDB,
  logStockAdjustmentToDB,
  logActivityToDB,
  subscribeToProducts,
  updateOrderInDB,
  getCartActivitiesFromDB,
  saveCartActivityToDB,
  updateCartActivityStatusInDB,
  subscribeToOrders,
  fetchCustomerOrdersFromDB,
  fetchCustomerRecordFromDB,
  saveCustomerToDB,
  getStaffFromDB,
  subscribeToStaff,
  subscribeToOwnStaffDoc,
  getSettingsFromDB,
  saveSettingsToDB,
  subscribeToSettings,
  getCategoriesFromDB,
  saveCategoryToDB,
  deleteCategoryFromDB,
  subscribeToCategories,
  testConnection,
  signOutStaffAuth,
  revalidateStaffSessionFromDB,
  getLoadedFirebaseAuth,
  subscribeAuthStateLazy,
  ensureDefaultVariantTypesSeeded,
  getVariantTypesFromDB,
  saveVariantTypeToDB,
  deleteVariantTypeFromDB,
  subscribeToVariantTypes,
  subscribeToLandingPages,
  getLandingPagesFromDB,
  saveLandingPageToDB,
  subscribeToReviews,
  clearCustomerSessionToken,
  getCouponsFromDB,
  recordCouponUsageInDB,
} from './lib/firebaseLazy';
import type { User as FirebaseAuthUser } from 'firebase/auth';
import {
  loadStaffSession,
  saveStaffSession,
  clearStaffSession,
  stripStaffSecrets,
  getStaffSessionRemainingMs,
} from './lib/passwordHash';
import { addAddressWithoutDuplicates, isSameAddress } from './utils/addressUtils';
import {
  buildAdminUrlWithDestination,
  isAdminRoutePath,
  parseAdminTabFromLocation,
  resolveAdminGateState,
  resolveAdminPopStateAuth,
} from './utils/adminRoutingGuard';
import {
  buildStorefrontUrl,
  clearAdminSessionHistoryTrail,
  ensureInitialHistoryId,
  getCurrentNavId,
  isPopStateRestoreActive,
  loadNavViewSnapshot,
  navigateBackOrFallback,
  pushNavHistory,
  replaceNavHistory,
  restoreNavScroll,
  saveNavViewSnapshot,
  useHistoryModal,
} from './utils/navigationHistory';
import { preloadProductThumbnailBatch } from './utils/imageOptimizer';
import {
  findCategoryBySlug,
  findProductBySlugOrId,
  parseStorefrontRoute,
  resolveProductSlug,
  updateDocumentCanonical,
} from './utils/urlRouter';
import {
  resolveUnifiedTrustStripEnabled,
  type HomepageSectionConfig,
} from './utils/homepageSectionsEngine';
import { ShieldCheck } from 'lucide-react';
import { getAttributionForOrder } from './utils/attribution';
import type { ReturnStockDisposition } from './utils/inventoryLifecycle';

// Lazy-load analytics/pixel engines after initial paint so storefront core stays lean
const initTrackingPixels = (...args: Parameters<typeof import('./utils/pixelTracker').initTrackingPixels>) => {
  void import('./utils/pixelTracker').then((m) => m.initTrackingPixels(...args)).catch(() => {});
};
const registerCatalogProductSkus = (...args: Parameters<typeof import('./utils/pixelTracker').registerCatalogProductSkus>) => {
  void import('./utils/pixelTracker').then((m) => m.registerCatalogProductSkus(...args)).catch(() => {});
};
const trackPixelPageView = (...args: Parameters<typeof import('./utils/pixelTracker').trackPixelPageView>) => {
  void import('./utils/pixelTracker').then((m) => m.trackPixelPageView(...args)).catch(() => {});
};
const trackPixelAddToCart = (...args: Parameters<typeof import('./utils/pixelTracker').trackPixelAddToCart>) => {
  void import('./utils/pixelTracker').then((m) => m.trackPixelAddToCart(...args)).catch(() => {});
};
const trackPixelPurchase = (...args: Parameters<typeof import('./utils/pixelTracker').trackPixelPurchase>) => {
  void import('./utils/pixelTracker').then((m) => m.trackPixelPurchase(...args)).catch(() => {});
};
const trackOrderConfirmPurchaseCapi = (...args: Parameters<typeof import('./utils/pixelTracker').trackOrderConfirmPurchaseCapi>) =>
  import('./utils/pixelTracker').then((m) => m.trackOrderConfirmPurchaseCapi(...args));
const setActiveLandingPageContext = (...args: Parameters<typeof import('./utils/trackingAnalytics').setActiveLandingPageContext>) => {
  void import('./utils/trackingAnalytics').then((m) => m.setActiveLandingPageContext(...args)).catch(() => {});
};

export default function App() {
  // Purge any legacy Reseller Hub, Seller Hub, and Partner Login Portal keys during idle time
  useEffect(() => {
    const runPurge = () => {
      try {
        const explicitKeysToPurge = [
          'kenax_current_partner',
          'kenax_partners_v1',
          'kenax_partner_payouts_v1',
          'kenax_sellers_v1',
          'kenax_seller_plans_v1',
          'kenax_seller_payouts_v1',
          'kenax_active_seller_session_v1',
          'kenax_resellers_v1',
          'kenax_reseller_plans_v1',
          'kenax_reseller_payouts_v1',
          'kenax_active_reseller_session_v1',
          'kenax_reseller_campaigns_v1',
          'kenax_reseller_ads_v1',
          'kenax_reseller_landing_pages_v1',
          'kenax_reseller_substores_v1',
          'kenax_reseller_tickets_v1',
          'kenax_reseller_team_chat_v1',
          'kenax_role_permission_matrix_v1',
          'kenax_plan_rule_matrix_seller_v1',
          'kenax_plan_rule_matrix_reseller_v1',
        ];
        explicitKeysToPurge.forEach((k) => {
          localStorage.removeItem(k);
          sessionStorage.removeItem(k);
        });

        const purgeMatchingStorage = (storage: Storage) => {
          const keys = Object.keys(storage);
          for (const key of keys) {
            const lower = key.toLowerCase();
            if (
              lower.includes('reseller') ||
              lower.includes('partner') ||
              lower.includes('permission_matrix') ||
              lower.includes('plan_rule_matrix') ||
              (lower.includes('seller') && !lower.includes('bestseller'))
            ) {
              storage.removeItem(key);
            }
          }
        };
        purgeMatchingStorage(localStorage);
        purgeMatchingStorage(sessionStorage);
      } catch {}
    };

    if (typeof window === 'undefined') return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (h: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(runPurge, { timeout: 2000 });
      return () => {
        win.cancelIdleCallback?.(id);
      };
    }
    const timer = win.setTimeout(runPurge, 200);
    return () => win.clearTimeout(timer);
  }, []);

  // In-flight idempotency lock preventing duplicate stock deductions from rapid double-clicks
  const processingStockOrdersRef = useRef<Set<string>>(new Set());

  // Navigation View State with Full Refresh & Direct Route Persistence
  const [currentView, setCurrentView] = useState<string>(() => {
    try {
      const pathname = (window.location.pathname || '').toLowerCase().replace(/\/$/, '');
      const hash = (window.location.hash || '').toLowerCase();
      const params = new URLSearchParams(window.location.search);
      const urlView = (params.get('view') || '').trim().toLowerCase();

      // 1. Direct Multi-Page URL Pathname Routes
      if (isAdminRoutePath(pathname)) {
        return 'admin-dashboard';
      }
      if (pathname === '/login' || pathname === '/signin' || pathname === '/register' || pathname === '/signup') {
        return 'auth';
      }
      if (pathname === '/cart') return 'home';
      if (pathname === '/checkout') return 'checkout';
      if (pathname === '/order-success') return 'order-success';
      if (pathname === '/order-form' || urlView === 'order-form') return 'order-form';
      if (pathname === '/track' || pathname === '/track-order') return 'track';
      if (pathname === '/about') return 'about';
      if (pathname === '/contact') return 'contact';
      if (pathname === '/shop') return 'shop';
      if (pathname === '/account') return 'customer-dashboard';
      if (pathname.startsWith('/product/')) return 'product';
      if (pathname.startsWith('/category/')) return 'shop';
      if (pathname.startsWith('/policy/') || pathname === '/policies') return 'policy';
      if (pathname.startsWith('/lp/')) return 'landing-page';
      if (params.has('policy') && !urlView) return 'policy';

      // 2. Admin dashboard route (hash or view param)
      if (
        hash === '#admin' ||
        hash === '#admin-dashboard' ||
        hash === '#admin-portal' ||
        urlView === 'admin' ||
        urlView === 'admin-dashboard'
      ) {
        return 'admin-dashboard';
      }

      // 3. Legacy Landing Page route (?lp=slug or ?landing=slug or ?offer=slug)
      if (params.has('lp') || params.has('landing') || params.has('offer')) {
        return 'landing-page';
      }

      // 4. Direct Product route (?product=id or ?p=id or ?id=id)
      if (params.has('product') || params.has('p') || params.has('id')) {
        return 'product';
      }

      // 5. Tag view route (?tag=...)
      if (params.has('tag')) {
        return `tag:${params.get('tag')}`;
      }

      // 6. Explicit view route (?view=...)
      if (urlView) {
        if (urlView === 'home') return 'home';
        if (urlView === 'checkout') return 'checkout';
        if (urlView === 'login' || urlView === 'register' || urlView === 'auth') {
          return 'auth';
        }
        if (
          urlView === 'seller-portal' ||
          urlView === 'seller' ||
          urlView === 'reseller-portal' ||
          urlView === 'reseller' ||
          urlView === 'partner-login' ||
          urlView === 'partner'
        ) {
          return 'home';
        }
        return urlView;
      }

      // 7. Direct persistent saved view (only when landing on bare root with no query params)
      if ((pathname === '' || pathname === '/') && !window.location.search) {
        const savedView = localStorage.getItem('kenax_current_view');
        if (savedView) {
          if (savedView === 'admin-dashboard' || savedView === 'admin') {
            if (loadStaffSession()) {
              return 'admin-dashboard';
            }
            localStorage.setItem('kenax_current_view', 'home');
            return 'home';
          }
          if (
            savedView === 'seller-portal' ||
            savedView === 'reseller-portal' ||
            savedView === 'partner-login' ||
            savedView === 'product' ||
            savedView === 'landing-page' ||
            savedView === 'order-success'
          ) {
            localStorage.setItem('kenax_current_view', 'home');
            return 'home';
          }
          return savedView;
        }
      }
    } catch {}
    return 'home';
  });
  const [selectedTrackOrder, setSelectedTrackOrder] = useState<Order | null>(null);
  const [currentRole, setCurrentRole] = useState<UserRole>(() => {
    const session = loadStaffSession();
    return session?.role || 'customer';
  });
  const [adminInitialTab, setAdminInitialTab] = useState<any>(() => {
    try {
      const urlTab = parseAdminTabFromLocation(window.location.pathname, window.location.search);
      if (urlTab) return urlTab;
      const savedTab = localStorage.getItem('kenax_admin_active_tab');
      if (savedTab) return savedTab;
    } catch {}
    return 'overview';
  });
  const [adminInitialSettingsSubTab] = useState<any>('hero');

  // Customer Authentication state
  const [currentCustomer, setCurrentCustomer] = useState<CustomerRecord | null>(() => {
    try {
      const saved =
        localStorage.getItem(getEnvStorageKey('kenax_current_customer')) ||
        localStorage.getItem('kenax_current_customer');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && (parsed.id || parsed.email || parsed.mobile)) {
          return parsed;
        }
      }
    } catch (e) {}
    return null;
  });
  const [authPageTab, setAuthPageTab] = useState<'login' | 'register'>(() => {
    try {
      const pathname = (window.location.pathname || '').toLowerCase().replace(/\/+$/, '');
      if (pathname === '/register' || pathname === '/signup') return 'register';
      if (pathname === '/login' || pathname === '/signin') return 'login';
      const params = new URLSearchParams(window.location.search);
      const urlView = (params.get('view') || '').toLowerCase();
      const tabParam = (params.get('tab') || '').toLowerCase();
      if (urlView === 'register' || tabParam === 'register') return 'register';
      return 'login';
    } catch {
      return 'login';
    }
  });
  const [returnViewAfterAuth, setReturnViewAfterAuth] = useState<string>('home');
  const [isCustomerAuthOpen, setIsCustomerAuthOpen] = useState(false);
  const [customerAuthInitialTab, setCustomerAuthInitialTab] = useState<'login' | 'register'>('login');

  const handleOpenCustomerAuth = (tab: 'login' | 'register' = 'login') => {
    if (currentCustomer) {
      setIsCustomerAuthOpen(false);
      navigateStorefront('customer-dashboard', { replace: true });
      return;
    }
    setAuthPageTab(tab);
    authPageTabRef.current = tab;
    setCustomerAuthInitialTab(tab);
    if (
      currentViewRef.current !== 'auth' &&
      currentViewRef.current !== 'login' &&
      currentViewRef.current !== 'register'
    ) {
      setReturnViewAfterAuth(currentViewRef.current);
    }
    navigateStorefront('auth', { authTab: tab });
  };

  const handleBackFromAuth = () => {
    const fallbackTarget =
      returnViewAfterAuth &&
      returnViewAfterAuth !== 'auth' &&
      returnViewAfterAuth !== 'login' &&
      returnViewAfterAuth !== 'register'
        ? returnViewAfterAuth
        : 'home';
    navigateBackOrFallback(
      (prev) =>
        prev.routeKey !== 'auth' &&
        prev.routeKey !== 'login' &&
        prev.routeKey !== 'register' &&
        !prev.url.includes('view=login') &&
        !prev.url.includes('view=register'),
      () => {
        navigateStorefront(fallbackTarget, { replace: true });
      }
    );
  };

  // Staff Authentication state (Cloud Firestore Single Source of Truth; localStorage stores ONLY non-secret session metadata)
  const [staffList, setStaffList] = useState<StaffUser[]>([]);

  const [currentStaff, setCurrentStaff] = useState<StaffUser | null>(() => loadStaffSession());

  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState(false);
  const [isAdminPortalAuthenticated, setIsAdminPortalAuthenticated] = useState<boolean>(() => Boolean(loadStaffSession()));
  const [firebaseAuthUser, setFirebaseAuthUser] = useState<FirebaseAuthUser | null>(
    () => getLoadedFirebaseAuth()?.currentUser || null
  );
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);

  const currentStaffRef = useRef<StaffUser | null>(currentStaff);
  useEffect(() => {
    currentStaffRef.current = currentStaff;
  }, [currentStaff]);

  useEffect(() => {
    let settled = false;
    const safetyTimer = window.setTimeout(() => {
      if (!settled) setFirebaseAuthReady(true);
    }, 1500);
    const unsub = subscribeAuthStateLazy((user) => {
      settled = true;
      window.clearTimeout(safetyTimer);
      setFirebaseAuthUser(user);
      setFirebaseAuthReady(true);
    });
    return () => {
      window.clearTimeout(safetyTimer);
      unsub();
    };
  }, []);

  // Defer non-critical storefront floating widgets (Chat & Offer Popup) until after first paint
  const [deferredStorefrontWidgetsReady, setDeferredStorefrontWidgetsReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const enableWidgets = () => {
      if (!cancelled) setDeferredStorefrontWidgetsReady(true);
    };
    const w = window as any;
    if (typeof w.requestIdleCallback === 'function') {
      const idleId = w.requestIdleCallback(enableWidgets, { timeout: 800 });
      return () => {
        cancelled = true;
        if (typeof w.cancelIdleCallback === 'function') w.cancelIdleCallback(idleId);
      };
    }
    const timer = window.setTimeout(enableWidgets, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // Re-validate restored 3-day staff session on load & subscribe to real-time role/status changes
  // without extending the fixed 3-day expiresAt window or falsely clearing the session before Firebase Auth rehydrates.
  useEffect(() => {
    if (!currentStaff?.id) return;

    let isMounted = true;
    let staffSnapshotReceived = false;
    const isSuperAdminSession = currentStaff.role === 'super_admin';
    const activeStaffId = currentStaff.id;
    const activeEmailLower = (currentStaff.email || '').trim().toLowerCase();
    const isBootstrapSuper =
      activeEmailLower === 'sadikrtx3060@gmail.com' || activeStaffId === 'staff-super-2';

    const handleRevokedSession = () => {
      if (!isMounted) return;
      signOutStaffAuth().catch(() => clearStaffSession());
      setIsAdminPortalAuthenticated(false);
      setCurrentRole('customer');
      setCurrentStaff(null);
    };

    const isSameStaffState = (a: StaffUser, b: StaffUser): boolean =>
      a.id === b.id &&
      a.role === b.role &&
      a.name === b.name &&
      a.email === b.email &&
      a.phone === b.phone &&
      a.status === b.status &&
      a.isActive === b.isActive &&
      Boolean(a.isRemoved) === Boolean(b.isRemoved) &&
      (a.avatar || '') === (b.avatar || '') &&
      (a.ownerNote || '') === (b.ownerNote || '') &&
      JSON.stringify(a.permissions || []) === JSON.stringify(b.permissions || []);

    // 1. Authoritative async re-validation against Firestore / server after Firebase Auth rehydration
    revalidateStaffSessionFromDB(currentStaff)
      .then((res) => {
        if (!isMounted) return;
        if (!res.valid) {
          handleRevokedSession();
          return;
        }
        if (res.staff) {
          const clean = stripStaffSecrets(res.staff);
          saveStaffSession(clean, { preserveExpiry: true });
          setCurrentRole(clean.role);
          setCurrentStaff((prev) => (prev && isSameStaffState(prev, clean) ? prev : clean));
          setIsAdminPortalAuthenticated(true);
        }
      })
      .catch(() => {});

    const applyStaffList = (latestStaff: StaffUser[]) => {
      if (!isMounted || !latestStaff) return;
      const sanitizedList = latestStaff.map(stripStaffSecrets);
      setStaffList(sanitizedList);
      setCurrentStaff((prev) => {
        if (!prev) return prev;
        // Match exact document ID FIRST so duplicate records sharing an email never ping-pong `currentStaff.id`
        const matched =
          sanitizedList.find((s) => s.id === prev.id) ||
          sanitizedList.find(
            (s) => s.email && prev.email && s.email.toLowerCase() === prev.email.toLowerCase()
          );
        if (matched) {
          if (matched.isRemoved || matched.isActive === false || matched.status === 'suspended') {
            signOutStaffAuth().catch(() => clearStaffSession());
            setIsAdminPortalAuthenticated(false);
            setCurrentRole('customer');
            return null;
          }
          if (isSameStaffState(prev, matched)) {
            return prev;
          }
          saveStaffSession(matched, { preserveExpiry: true });
          setCurrentRole(matched.role);
          return matched;
        }
        // Account no longer exists in Firestore (permanently deleted by Super Admin)
        // Never revoke the bootstrap Super Admin if the /staff collection hasn't seeded staff-super-2 yet
        if (sanitizedList.length > 0 && !isBootstrapSuper) {
          signOutStaffAuth().catch(() => clearStaffSession());
          setIsAdminPortalAuthenticated(false);
          setCurrentRole('customer');
          return null;
        }
        return prev;
      });
    };

    if (!isSuperAdminSession) {
      // Non-Super-Admin staff: subscribe to own staff document for live suspension / role changes
      const unsubscribeOwn = subscribeToOwnStaffDoc(activeStaffId, (ownDoc) => {
        if (!isMounted) return;
        // Only revoke if ownDoc explicitly reports removed/inactive/suspended;
        // if ownDoc is null before Firestore syncs, revalidateStaffSessionFromDB handles tombstone check
        if (!ownDoc) return;
        if (ownDoc.isRemoved || ownDoc.isActive === false || ownDoc.status === 'suspended') {
          handleRevokedSession();
          return;
        }
        const sanitized = stripStaffSecrets(ownDoc);
        saveStaffSession(sanitized, { preserveExpiry: true });
        setCurrentRole(sanitized.role);
        setCurrentStaff(sanitized);
        setStaffList((prev) => {
          const others = prev.filter((s) => s.id !== sanitized.id);
          return [sanitized, ...others];
        });
      });

      return () => {
        isMounted = false;
        unsubscribeOwn();
      };
    }

    const unsubscribe = subscribeToStaff((latestStaff) => {
      staffSnapshotReceived = true;
      applyStaffList(latestStaff);
    });

    const fallbackTimer = window.setTimeout(() => {
      if (isMounted && !staffSnapshotReceived) {
        getStaffFromDB().then((dbStaff) => {
          if (dbStaff && dbStaff.length > 0) applyStaffList(dbStaff);
        }).catch(() => {});
      }
    }, 1500);

    return () => {
      isMounted = false;
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [currentStaff?.id, currentStaff?.role]);

  // Enforce fixed 3-day auto-logout timer and tab-focus / visibility expiry check
  useEffect(() => {
    if (!currentStaff) return;

    const checkExpiry = () => {
      const remaining = getStaffSessionRemainingMs();
      if (remaining <= 0 || !loadStaffSession()) {
        signOutStaffAuth().catch(() => clearStaffSession());
        setIsAdminPortalAuthenticated(false);
        setCurrentStaff(null);
        setCurrentRole('customer');
        return 0;
      }
      return remaining;
    };

    const remainingMs = checkExpiry();
    if (remainingMs <= 0) return;

    // Schedule auto-logout timer (capped at max 32-bit signed int ~24.8 days, 3 days = 259,200,000 ms fits easily)
    const expiryTimer = window.setTimeout(() => {
      checkExpiry();
    }, Math.min(remainingMs + 250, 2_147_483_647));

    const onVisibilityOrFocus = () => {
      checkExpiry();
    };

    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    return () => {
      window.clearTimeout(expiryTimer);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    };
  }, [currentStaff]);

  // Cart Activities for Admin / Manager / Moderator Tracking (hydrated live from Firestore)
  const [cartActivities, setCartActivities] = useState<CartActivity[]>([]);

  // Persistent Guest Visitor Session ID
  const [visitorSessionId] = useState<string>(() => {
    let id = localStorage.getItem('kenax_visitor_session_id');
    if (!id) {
      id = 'visitor-' + Math.floor(100000 + Math.random() * 900000);
      localStorage.setItem('kenax_visitor_session_id', id);
    }
    return id;
  });

  // Freshly Placed Order State (persisted for /order-success so page refreshes keep the order summary)
  const [justPlacedOrder, setJustPlacedOrder] = useState<Order | null>(() => {
    try {
      const raw = localStorage.getItem('kenax_last_placed_order');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.id) return parsed;
      }
    } catch {}
    return null;
  });

  // Database Data States — Cloud Firestore Single Source of Truth with Stale-While-Revalidate hydration
  // so repeat visits and reloads render real data immediately while live Firestore snapshots refresh silently.
  const initialCachedProductsRef = useRef<Product[] | null>(null);
  if (initialCachedProductsRef.current === null) {
    initialCachedProductsRef.current = readCachedProducts() || [];
  }
  const [products, setProducts] = useState<Product[]>(() =>
    initialCachedProductsRef.current!.map(normalizeCatalogProduct)
  );
  const [productsLoaded, setProductsLoaded] = useState<boolean>(
    () => initialCachedProductsRef.current!.length > 0
  );

  const initialCachedLandingPagesRef = useRef<LandingPageRecord[] | null>(null);
  if (initialCachedLandingPagesRef.current === null) {
    initialCachedLandingPagesRef.current = readCachedLandingPages();
  }
  const [landingPages, setLandingPages] = useState<LandingPageRecord[]>(() => {
    const cached = initialCachedLandingPagesRef.current;
    return cached ? ensureUniqueLandingPageSlugs(cached).pages : [];
  });
  const [landingPagesLoaded, setLandingPagesLoaded] = useState<boolean>(
    () => initialCachedLandingPagesRef.current !== null
  );
  const [activeLandingPageSlug, setActiveLandingPageSlug] = useState<string>(() => {
    try {
      return extractLandingPageRouteParam(window.location.pathname, window.location.search).slug;
    } catch {
      return '';
    }
  });
  const [adminStorefrontLandingPageId, setAdminStorefrontLandingPageId] = useState<string | null>(null);
  const migratedLandingPageSlugIdsRef = useRef<Set<string>>(new Set());
  const applyNormalizedLandingPages = useCallback((rawPages: LandingPageRecord[]) => {
    const normalized = ensureUniqueLandingPageSlugs(rawPages);
    landingPagesRef.current = normalized.pages;
    setLandingPages(normalized.pages);
    writeCachedLandingPages(normalized.pages);
    if (normalized.changedPages.length > 0) {
      for (const changed of normalized.changedPages) {
        if (!migratedLandingPageSlugIdsRef.current.has(changed.id)) {
          migratedLandingPageSlugIdsRef.current.add(changed.id);
          saveLandingPageToDB(changed).catch(() => {});
        }
      }
    }
  }, []);
  const handleLandingPageSaved = useCallback((saved: LandingPageRecord) => {
    if (!saved || !saved.id) return;
    setLandingPages((prev) => {
      const exists = prev.some((p) => p.id === saved.id);
      const next = exists
        ? prev.map((p) => (p.id === saved.id ? saved : p))
        : [saved, ...prev];
      const normalized = ensureUniqueLandingPageSlugs(next).pages;
      landingPagesRef.current = normalized;
      writeCachedLandingPages(normalized);
      return normalized;
    });
    setLandingPagesLoaded(true);
    landingPagesLoadedRef.current = true;
  }, []);
  const handleLandingPageDeleted = useCallback((pageId: string) => {
    if (!pageId) return;
    setLandingPages((prev) => {
      const next = prev.filter((p) => p.id !== pageId);
      landingPagesRef.current = next;
      writeCachedLandingPages(next);
      return next;
    });
  }, []);
  const storefrontProducts = useMemo(
    () => stripPrivateProductSupplierFieldsList(products),
    [products]
  );
  const publishedProducts = useMemo(
    () => storefrontProducts.filter(isProductPublished),
    [storefrontProducts]
  );

  const initialStaffOrderScope = currentStaff ? `${currentStaff.id}:${currentStaff.role}` : '';
  const initialCachedOrdersRef = useRef<Order[] | null>(null);
  if (initialCachedOrdersRef.current === null) {
    initialCachedOrdersRef.current = initialStaffOrderScope
      ? readCachedStaffOrders(initialStaffOrderScope)
      : null;
  }
  const [orders, setOrders] = useState<Order[]>(() => initialCachedOrdersRef.current || []);
  const [ordersLoaded, setOrdersLoaded] = useState<boolean>(
    () => initialCachedOrdersRef.current !== null
  );
  const [categories, setCategories] = useState<Category[]>(
    () => readCachedCategories() || []
  );
  const [variantTypes, setVariantTypes] = useState<VariantLibraryType[]>(DEFAULT_VARIANT_TYPES);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(() => {
    const cached = readCachedSiteSettings();
    return sanitizeSiteSettings(cached ? { ...INITIAL_WEBSITE_SETTINGS, ...cached } : INITIAL_WEBSITE_SETTINGS);
  });

  useEffect(() => {
    registerCatalogProductSkus(products);
  }, [products]);

  // Dynamically sync SEO Meta Tags, Store Profile Favicon/Share Image, and Advertising Pixels to DOM
  useEffect(() => {
    const shareFallback =
      (siteSettings?.shareImageUrl || '').trim() || (siteSettings?.customLogo || '').trim();
    if (siteSettings?.seoSettings) {
      applySEOMetaTags({
        ...siteSettings.seoSettings,
        ogImage: siteSettings.seoSettings.ogImage || shareFallback || '',
      });
    }
    if (siteSettings?.faviconUrl) {
      import('./utils/storeProfileEngine').then(({ applyStoreFaviconToDOM }) => {
        applyStoreFaviconToDOM(siteSettings.faviconUrl!);
      });
    } else if (siteSettings?.customLogo) {
      import('./utils/storeProfileEngine').then(
        ({ generateFaviconFromLogoDataUrl, applyStoreFaviconToDOM }) => {
          generateFaviconFromLogoDataUrl(siteSettings.customLogo!, 64).then((iconUrl) => {
            if (iconUrl) applyStoreFaviconToDOM(iconUrl);
          });
        }
      );
    }
    if (siteSettings?.advertiserSettings) {
      initTrackingPixels(siteSettings);
      trackPixelPageView(document.title, window.location.href, siteSettings);
    }
  }, [
    siteSettings?.seoSettings,
    siteSettings?.shareImageUrl,
    siteSettings?.customLogo,
    siteSettings?.faviconUrl,
    siteSettings?.advertiserSettings,
  ]);

  // Policy & Help Center Page State (Z6: Own separate shareable page per policy slug)
  const [isPolicyModalOpen, setIsPolicyModalOpen] = useState<boolean>(false);
  const [policyPageTab, setPolicyPageTab] = useState<string>(() => {
    try {
      const pathname = (window.location.pathname || '').replace(/\/$/, '');
      if (pathname.toLowerCase().startsWith('/policy/')) {
        const slugFromPath = decodeURIComponent(pathname.slice('/policy/'.length)).trim();
        if (slugFromPath) return slugFromPath;
      }
      const params = new URLSearchParams(window.location.search);
      const policyParam = params.get('policy') || params.get('slug');
      if (policyParam) return policyParam.trim();
      const viewParam = (params.get('view') || '').toLowerCase();
      if (
        ['return', 'exchange', 'privacy', 'terms', 'refund', 'faq', 'help'].includes(
          viewParam
        )
      ) {
        return viewParam === 'help' ? 'faq' : viewParam;
      }
    } catch {}
    return 'return';
  });

  const handleOpenPolicy = (tab: string) => {
    const rawSlug = (tab || 'return').trim();
    const cleanSlug = /[\u0980-\u09FF]/.test(rawSlug)
      ? resolveCanonicalEnglishPolicySlug(rawSlug)
      : rawSlug;
    policyPageTabRef.current = cleanSlug;
    setPolicyPageTab(cleanSlug);
    if (currentViewRef.current === 'policy' && policyPageTab === cleanSlug) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    navigateStorefront('policy', { policySlug: cleanSlug });
  };

  // Keep latest siteSettings in a ref so unrelated settings changes (e.g. hero slide view counters)
  // never restart timers or trigger duplicate PageView analytics events, AND so partial updates merge synchronously.
  const siteSettingsRef = useRef(siteSettings);
  siteSettingsRef.current = siteSettings;
  const settingsSaveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const handleUpdateSettings = async (newSettings: Partial<SiteSettings> | SiteSettings) => {
    const prev = siteSettingsRef.current;
    const mergedRaw: SiteSettings = {
      ...prev,
      ...newSettings,
    };
    if ('showHeaderTrustStrip' in (newSettings || {}) && !('showTrustBadgesStrip' in (newSettings || {}))) {
      mergedRaw.showTrustBadgesStrip = Boolean(newSettings.showHeaderTrustStrip);
    } else if ('showTrustBadgesStrip' in (newSettings || {}) && !('showHeaderTrustStrip' in (newSettings || {}))) {
      mergedRaw.showHeaderTrustStrip = Boolean(newSettings.showTrustBadgesStrip);
    }
    const fullMerged: SiteSettings = sanitizeSiteSettings(
      mergedRaw,
      prev.customLogo
    );
    siteSettingsRef.current = fullMerged;
    setSiteSettings(fullMerged);

    const nextSave = settingsSaveQueueRef.current
      .catch(() => {})
      .then(() => saveSettingsToDB(fullMerged));
    settingsSaveQueueRef.current = nextSave;
    try {
      await nextSave;
    } catch (err) {
      siteSettingsRef.current = prev;
      setSiteSettings(prev);
      throw err;
    }
  };

  // AA4: Session-dismissible Pre-Announcement state for scheduled maintenance windows
  const [dismissedPreAnnouncementKey, setDismissedPreAnnouncementKey] = useState<string>(() => {
    try {
      return sessionStorage.getItem('kenax_maint_pre_dismissed') || '';
    } catch {
      return '';
    }
  });

  // §1 & AA2: Automatic Schedule Turn-ON and Turn-OFF Watcher (runs interval ONLY when a schedule window exists)
  const maintenanceMode = siteSettings.maintenanceMode;
  useEffect(() => {
    const initialMaint = migrateMaintenanceSettings(maintenanceMode).after;
    const hasScheduleWindow = Boolean(
      (initialMaint.scheduleStart && initialMaint.scheduleStart.trim()) ||
        (initialMaint.scheduleEnd && initialMaint.scheduleEnd.trim())
    );
    if (!hasScheduleWindow) return;

    const checkMaintenanceSchedule = () => {
      const latestSettings = siteSettingsRef.current;
      const currentMaint = migrateMaintenanceSettings(latestSettings.maintenanceMode).after;
      const evalResult = evaluateMaintenanceRuntime(currentMaint, new Date());

      if (evalResult.shouldAutoTurnOn) {
        const nowIso = new Date().toISOString();
        const updatedMaint = {
          ...currentMaint,
          enabled: true,
          activatedAt: nowIso,
          activatedBy: 'নির্ধারিত সময়সূচি (Auto Schedule)',
          currentSessionVisitCount: 0,
        };
        handleUpdateSettings({
          ...latestSettings,
          maintenanceMode: updatedMaint,
        }).catch(() => {});
        logActivityToDB({
          staffId: 'system-scheduler',
          staffName: 'নির্ধারিত সময়সূচি (Auto Schedule)',
          staffRole: 'super_admin',
          action: 'মেইনটেনেন্স স্বয়ংক্রিয়ভাবে চালু হয়েছে (Scheduled Start)',
          module: 'System Maintenance',
          targetId: 'maintenanceMode',
          entityType: 'maintenance',
          source: 'admin',
          details: `নির্ধারিত সময়সূচি অনুযায়ী মেইনটেনেন্স চালু হয়েছে (${updatedMaint.mode === 'order_only' ? 'শুধু অর্ডার বন্ধ' : 'পূর্ণ বন্ধ'})`,
        }).catch(() => {});
      } else if (evalResult.shouldAutoTurnOff) {
        const prevVisits = Number(currentMaint.currentSessionVisitCount || 0);
        const updatedMaint = {
          ...currentMaint,
          enabled: false,
          lastSessionVisitCount: prevVisits,
          currentSessionVisitCount: 0,
          scheduleStart: '',
          scheduleEnd: '',
        };
        handleUpdateSettings({
          ...latestSettings,
          maintenanceMode: updatedMaint,
        }).catch(() => {});
        logActivityToDB({
          staffId: 'system-scheduler',
          staffName: 'নির্ধারিত সময়সূচি (Auto Schedule)',
          staffRole: 'super_admin',
          action: 'মেইনটেনেন্স স্বয়ংক্রিয়ভাবে বন্ধ হয়েছে (Scheduled End)',
          module: 'System Maintenance',
          targetId: 'maintenanceMode',
          entityType: 'maintenance',
          source: 'admin',
          details: `নির্ধারিত সময় শেষ হওয়ায় মেইনটেনেন্স স্বয়ংক্রিয়ভাবে বন্ধ হয়েছে (মোট ভিজিটর: ${prevVisits})`,
        }).catch(() => {});
      }
    };

    checkMaintenanceSchedule();
    const timer = window.setInterval(checkMaintenanceSchedule, 5000);
    return () => window.clearInterval(timer);
  }, [maintenanceMode]);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('q') || '';
    } catch {}
    return '';
  });
  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    try {
      const pathname = (window.location.pathname || '').replace(/\/+$/, '');
      if (pathname.toLowerCase().startsWith('/category/')) {
        const slug = decodeURIComponent(pathname.slice('/category/'.length)).trim();
        if (slug) return slug;
      }
      const params = new URLSearchParams(window.location.search);
      const cat = params.get('cat') || params.get('category');
      if (cat) return cat;
      const saved = localStorage.getItem('kenax_selected_category');
      if (saved) return saved;
    } catch {}
    return 'All';
  });
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const sub = params.get('sub') || params.get('subcategory');
      if (sub) return sub;
    } catch {}
    return 'All';
  });
  const [selectedSubSubcategory, setSelectedSubSubcategory] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const subsub = params.get('subsub');
      if (subsub) return subsub;
    } catch {}
    return 'All';
  });
  const [shopPriceRange, setShopPriceRange] = useState<'all' | 'under-1000' | '1000-2500' | 'over-2500'>('all');
  const [shopSelectedSize, setShopSelectedSize] = useState<string>('All');
  const [shopSelectedColor, setShopSelectedColor] = useState<string>('All');
  const [shopInStockOnly, setShopInStockOnly] = useState<boolean>(false);
  const [shopFilterState, setShopFilterState] = useState<ShopFilterState>(() => {
    try {
      const saved = sessionStorage.getItem('kenax_shop_filter_state_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return {
            minPrice: typeof parsed.minPrice === 'number' ? parsed.minPrice : null,
            maxPrice: typeof parsed.maxPrice === 'number' ? parsed.maxPrice : null,
            selectedSizes: Array.isArray(parsed.selectedSizes) ? parsed.selectedSizes : [],
            selectedColors: Array.isArray(parsed.selectedColors) ? parsed.selectedColors : [],
            inStockOnly: Boolean(parsed.inStockOnly),
            discountedOnly: Boolean(parsed.discountedOnly),
            collection: typeof parsed.collection === 'string' && parsed.collection.trim() ? parsed.collection.trim() : null,
          };
        }
      }
    } catch {}
    return {
      minPrice: null,
      maxPrice: null,
      selectedSizes: [],
      selectedColors: [],
      inStockOnly: false,
      discountedOnly: false,
      collection: null,
    };
  });

  // Live approved reviews subscription for real product card rating & count (zero fabricated metrics)
  const [storeReviews, setStoreReviews] = useState<Review[]>([]);
  useEffect(() => {
    const unsub = subscribeToReviews((items) => {
      if (Array.isArray(items)) setStoreReviews(items);
    });
    return () => {
      try {
        unsub();
      } catch {}
    };
  }, []);

  const [storefrontToastMsg, setStorefrontToastMsg] = useState<string | null>(null);
  const [templatePreviewState, setTemplatePreviewState] = useState<{
    templateId: StorefrontTemplateId;
    draftConfig: StorefrontTemplateConfig;
  } | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const handleStorefrontToast = (ev: Event) => {
      const msg = (ev as CustomEvent<{ message?: string }>)?.detail?.message;
      if (!msg) return;
      setStorefrontToastMsg(msg);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setStorefrontToastMsg(null), 2600);
    };
    window.addEventListener(STOREFRONT_TOAST_EVENT, handleStorefrontToast);
    return () => {
      window.removeEventListener(STOREFRONT_TOAST_EVENT, handleStorefrontToast);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  const productCardDesignConfig = useMemo(
    () => resolveProductCardConfig(siteSettings),
    [siteSettings]
  );

  const storefrontBrandCss = useMemo(
    () => buildStorefrontBrandCss(siteSettings),
    [siteSettings]
  );

  const reviewStatsByProductId = useMemo<Record<string, ProductReviewStats>>(() => {
    const productIdsByLowerName = new Map<string, string[]>();
    for (const p of products) {
      if (!p?.id || !p?.name) continue;
      const key = p.name.trim().toLowerCase();
      const arr = productIdsByLowerName.get(key) || [];
      arr.push(p.id);
      productIdsByLowerName.set(key, arr);
    }

    const buckets = new Map<string, { sum: number; count: number; seenReviewIds: Set<string> }>();
    const addReviewToBucket = (prodId: string, reviewId: string, rating: number) => {
      const cur = buckets.get(prodId) || { sum: 0, count: 0, seenReviewIds: new Set<string>() };
      if (reviewId && cur.seenReviewIds.has(reviewId)) return;
      if (reviewId) cur.seenReviewIds.add(reviewId);
      cur.sum += rating;
      cur.count += 1;
      buckets.set(prodId, cur);
    };

    for (const r of storeReviews) {
      if (!r) continue;
      if (r.status === 'rejected' || r.status === 'hidden') continue;
      const rating = Math.max(1, Math.min(5, Number(r.rating) || 0));
      if (!rating) continue;
      const reviewKey = String(r.id || `${r.productId || ''}_${r.createdAt || ''}_${rating}`);
      if (r.productId) {
        addReviewToBucket(r.productId, reviewKey, rating);
      }
      if (r.productName) {
        const matchedIds = productIdsByLowerName.get(r.productName.trim().toLowerCase()) || [];
        for (const matchedId of matchedIds) {
          addReviewToBucket(matchedId, reviewKey, rating);
        }
      }
    }

    const result: Record<string, ProductReviewStats> = {};
    buckets.forEach((v, prodId) => {
      if (v.count > 0) {
        result[prodId] = {
          average: Number((v.sum / v.count).toFixed(1)),
          count: v.count,
        };
      }
    });
    return result;
  }, [storeReviews, products]);

  useEffect(() => {
    try {
      sessionStorage.setItem('kenax_shop_filter_state_v1', JSON.stringify(shopFilterState));
    } catch {}
  }, [shopFilterState]);

  const [selectedTag, setSelectedTag] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tag = params.get('tag');
      if (tag) return tag;
      const saved = localStorage.getItem('kenax_selected_tag');
      if (saved) return saved;
    } catch {}
    return 'Flash Sale';
  });
  const [selectedHomeTab, setSelectedHomeTab] = useState<'all' | 'trending' | 'electronics' | 'fashion' | 'home' | 'bestsellers'>('all');
  const [sortBy, setSortBy] = useState<ShopSortOption>('featured');

  // Synchronous refs so history/popstate callbacks always see fresh state
  const currentViewRef = useRef(currentView);
  currentViewRef.current = currentView;
  const shopStateRef = useRef({
    selectedCategory,
    selectedSubcategory,
    selectedSubSubcategory,
    searchQuery,
    sortBy,
    shopPriceRange,
    shopSelectedSize,
    shopSelectedColor,
    shopInStockOnly,
    shopFilterState,
  });
  shopStateRef.current = {
    selectedCategory,
    selectedSubcategory,
    selectedSubSubcategory,
    searchQuery,
    sortBy,
    shopPriceRange,
    shopSelectedSize,
    shopSelectedColor,
    shopInStockOnly,
    shopFilterState,
  };
  const selectedTagRef = useRef(selectedTag);
  selectedTagRef.current = selectedTag;
  const policyPageTabRef = useRef(policyPageTab);
  policyPageTabRef.current = policyPageTab;
  const authPageTabRef = useRef(authPageTab);
  authPageTabRef.current = authPageTab;
  const activeLandingPageSlugRef = useRef(activeLandingPageSlug);
  activeLandingPageSlugRef.current = activeLandingPageSlug;

  useEffect(() => {
    if (currentView === 'landing-page' && activeLandingPageSlug) {
      setActiveLandingPageContext(activeLandingPageSlug);
    } else if (currentView !== 'landing-page') {
      setActiveLandingPageContext(null);
    }
  }, [currentView, activeLandingPageSlug]);

  useEffect(() => {
    if (siteSettings.homeTabs?.hiddenTabs?.includes(selectedHomeTab)) {
      setSelectedHomeTab('all');
    }
  }, [siteSettings.homeTabs?.hiddenTabs, selectedHomeTab]);

  useEffect(() => {
    if (selectedCategory) {
      safeSetLocalStorage('kenax_selected_category', selectedCategory);
    }
  }, [selectedCategory]);

  useEffect(() => {
    if (currentView !== 'shop') return;
    const navId = getCurrentNavId();
    if (!navId) return;
    saveNavViewSnapshot(navId, {
      view: 'shop',
      category: selectedCategory,
      subcategory: selectedSubcategory,
      subSubcategory: selectedSubSubcategory,
      searchQuery,
      sortBy,
      shopPriceRange,
      shopSelectedSize,
      shopSelectedColor,
      shopInStockOnly,
      shopFilterState,
    });
  }, [
    currentView,
    selectedCategory,
    selectedSubcategory,
    selectedSubSubcategory,
    searchQuery,
    sortBy,
    shopPriceRange,
    shopSelectedSize,
    shopSelectedColor,
    shopInStockOnly,
    shopFilterState,
  ]);

  // §4 Storefront SEO rendering for Home and Category views
  useEffect(() => {
    if (currentView === 'product' || currentView === 'landing-page' || currentView === 'lp') {
      return;
    }
    if (currentView === 'shop' && selectedCategory && selectedCategory !== 'All') {
      applyCategorySEOMetaTags(selectedCategory, siteSettings?.seoSettings, selectedSubcategory);
    } else if (siteSettings?.seoSettings) {
      applySEOMetaTags(siteSettings.seoSettings);
    }
  }, [currentView, selectedCategory, selectedSubcategory, siteSettings?.seoSettings]);

  useEffect(() => {
    if (selectedTag) {
      safeSetLocalStorage('kenax_selected_tag', selectedTag);
    }
  }, [selectedTag]);

  const handleSelectCategory = (catName: string, subcategory = 'All', subSubcategory = 'All') => {
    setSelectedCategory(catName);
    setSelectedSubcategory(subcategory);
    setSelectedSubSubcategory(subSubcategory);
    setSearchQuery(''); // Clear search query on category selection so category products display properly
    setShopFilterState((prev) =>
      prev.collection ? { ...prev, collection: null } : prev
    );
    shopStateRef.current = {
      ...shopStateRef.current,
      selectedCategory: catName,
      selectedSubcategory: subcategory,
      selectedSubSubcategory: subSubcategory,
      searchQuery: '',
    };
    navigateStorefront('shop', {
      category: catName,
      subcategory,
      subSubcategory,
      searchQuery: '',
    });
  };

  const handleOpenHomeCollectionInShop = (collectionId: HomeCollectionTabId) => {
    setSelectedCategory('All');
    setSelectedSubcategory('All');
    setSelectedSubSubcategory('All');
    setSearchQuery('');
    const nextFilter: ShopFilterState = {
      minPrice: null,
      maxPrice: null,
      selectedSizes: [],
      selectedColors: [],
      inStockOnly: false,
      discountedOnly: false,
      collection: collectionId,
    };
    setShopFilterState(nextFilter);
    shopStateRef.current = {
      ...shopStateRef.current,
      selectedCategory: 'All',
      selectedSubcategory: 'All',
      selectedSubSubcategory: 'All',
      searchQuery: '',
      shopFilterState: nextFilter,
    };
    navigateStorefront('shop', {
      category: 'All',
      subcategory: 'All',
      subSubcategory: 'All',
      searchQuery: '',
    });
  };

  const handleOpenProductSliderViewAll = (sec: HomepageSectionConfig) => {
    const cfg = sec.productSlider;
    if (cfg?.sourceMode === 'categories' && cfg.categoryNames && cfg.categoryNames.length === 1) {
      handleSelectCategory(cfg.categoryNames[0], 'All', 'All');
      return;
    }
    if (cfg?.sourceMode === 'auto_rule') {
      if (cfg.autoRule === 'popular') {
        handleOpenHomeCollectionInShop('popular');
        return;
      }
      if (cfg.autoRule === 'trending') {
        handleOpenHomeCollectionInShop('trending');
        return;
      }
      if (cfg.autoRule === 'best_sales') {
        handleOpenHomeCollectionInShop('best-sales');
        return;
      }
      if (cfg.autoRule === 'hot_deals') {
        handleOpenHomeCollectionInShop('hot-deals');
        return;
      }
    }
    handleSelectCategory('All', 'All', 'All');
  };

  const handleSelectSubcategory = (subName: string) => {
    handleSelectCategory(shopStateRef.current.selectedCategory, subName, 'All');
  };

  const handleSelectSubSubcategory = (subSubName: string) => {
    handleSelectCategory(
      shopStateRef.current.selectedCategory,
      shopStateRef.current.selectedSubcategory,
      subSubName
    );
  };

  // Interactive Shopping States
  const [cart, setCart] = useState<OrderItem[]>(() => {
    const saved = localStorage.getItem('kenax_cart');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return sanitizeCart(parsed);
      } catch (e) {
        console.error('Failed to parse cart', e);
      }
    }
    return [];
  });
  const [checkoutItems, setCheckoutItems] = useState<OrderItem[]>(() => {
    try {
      const view = (window.location.pathname || '').toLowerCase();
      if (view.includes('checkout')) {
        const saved = sessionStorage.getItem('kenax_pending_checkout_items');
        if (saved) {
          return sanitizeCart(JSON.parse(saved));
        }
      }
    } catch {}
    return [];
  });
  const checkoutItemsRef = useRef<OrderItem[]>([]);
  useEffect(() => {
    checkoutItemsRef.current = checkoutItems;
    try {
      if (checkoutItems.length > 0) {
        sessionStorage.setItem('kenax_pending_checkout_items', JSON.stringify(checkoutItems));
      } else {
        sessionStorage.removeItem('kenax_pending_checkout_items');
      }
    } catch {}
  }, [checkoutItems]);
  const [wishlist, setWishlist] = useState<Product[]>(() => {
    const saved = localStorage.getItem('kenax_wishlist');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Failed to parse wishlist', e);
      }
    }
    return [];
  });
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const storeCouponsRef = useRef<Coupon[]>([]);

  useEffect(() => {
    let active = true;
    void getCouponsFromDB()
      .then((dbCoupons) => {
        if (!active || dbCoupons.length === 0) return;
        const byId = new Map<string, Coupon>();
        try {
          const cached = localStorage.getItem('kenax_coupons');
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) {
              for (const c of parsed) {
                if (c?.id) byId.set(c.id, c);
              }
            }
          }
        } catch {}
        for (const c of dbCoupons) {
          if (c?.id) byId.set(c.id, c);
        }
        const merged = Array.from(byId.values());
        storeCouponsRef.current = merged;
        try {
          localStorage.setItem('kenax_coupons', JSON.stringify(merged));
        } catch {}
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Sync cart changes to localStorage and Cloud Firestore
  useEffect(() => {
    safeSetLocalStorage('kenax_cart', JSON.stringify(cart));
    if (currentCustomer?.id) {
      const updatedCust = { ...currentCustomer, cart };
      saveCustomerToDB(updatedCust).catch((err) => console.warn('Sync cart to Firestore:', err));
    }
  }, [cart, currentCustomer?.id]);

  // Reconcile Cart Images across reloads, refreshes & offline caching
  useEffect(() => {
    if (cart.length > 0 && products.length > 0) {
      let needsCartUpdate = false;
      const updatedCart = cart.map((item) => {
        const prod = products.find((p) => p.id === item.productId);
        if (!prod) return item;

        let currentImg = item.productImage;
        const defaultProdImg =
          (prod.images && prod.images.find((img) => typeof img === 'string' && img.trim() !== '')) ||
          (prod.colors && prod.colors.find((c) => c.imageUrl && c.imageUrl.trim() !== '')?.imageUrl) ||
          '';

        if (!currentImg || currentImg.trim() === '' || currentImg.startsWith('media://')) {
          if (currentImg && currentImg.startsWith('media://productImageMedia/')) {
            resolveOriginalImageMedia(currentImg).then((resolved) => {
              if (resolved && !resolved.startsWith('media://')) {
                setCart((prev) =>
                  prev.map((it) =>
                    it.productId === item.productId && it.variant === item.variant
                      ? { ...it, productImage: resolved }
                      : it
                  )
                );
              }
            });
          } else if (defaultProdImg) {
            currentImg = defaultProdImg;
            needsCartUpdate = true;
          }
        }

        return currentImg !== item.productImage ? { ...item, productImage: currentImg } : item;
      });

      if (needsCartUpdate) {
        setCart(updatedCart);
      }
    }
  }, [products]);

  // Sync wishlist changes to localStorage and Cloud Firestore
  useEffect(() => {
    safeSetLocalStorage('kenax_wishlist', JSON.stringify(wishlist));
    if (currentCustomer?.id) {
      const updatedCust = { ...currentCustomer, wishlist };
      saveCustomerToDB(updatedCust).catch((err) => console.warn('Sync wishlist to Firestore:', err));
    }
  }, [wishlist, currentCustomer?.id]);

  // Modals
  const [isCartOpen, setIsCartOpen] = useState<boolean>(() => {
    try {
      const p = (window.location.pathname || '').toLowerCase().replace(/\/+$/, '');
      return p === '/cart';
    } catch {
      return false;
    }
  });
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [checkoutOrderSource, setCheckoutOrderSource] = useState<'manual' | 'chatbot' | string>('manual');
  const [returnViewAfterCheckout, setReturnViewAfterCheckout] = useState<string>('home');
  const [isAIAssistantOpen, setIsAIAssistantOpen] = useState(false);
  const [selectedProductForDetail, setSelectedProductForDetailRaw] = useState<Product | null>(() => {
    try {
      const savedProductJson = localStorage.getItem('kenax_selected_product_for_detail');
      if (savedProductJson) {
        const parsed = JSON.parse(savedProductJson);
        if (parsed && parsed.id) return stripPrivateProductSupplierFields(parsed);
      }
    } catch {}
    return null;
  });

  const setSelectedProductForDetail = useCallback((product: Product | null) => {
    setSelectedProductForDetailRaw(
      product ? stripPrivateProductSupplierFields(product) : null
    );
  }, []);

  useEffect(() => {
    if (selectedProductForDetail) {
      try {
        localStorage.setItem(
          'kenax_selected_product_for_detail',
          JSON.stringify(stripPrivateProductSupplierFields(selectedProductForDetail))
        );
      } catch {}
    }
  }, [selectedProductForDetail]);

  // Product Navigation History Stack (supports multi-level product chains e.g. Home -> Product A -> Product B -> Back to A -> Back to Home)
  const [productNavHistory, setProductNavHistory] = useState<ProductHistoryEntry[]>(() => {
    try {
      const saved = sessionStorage.getItem('kenax_product_nav_history');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const saveProductNavHistory = (newStack: ProductHistoryEntry[]) => {
    setProductNavHistory(newStack);
    try {
      sessionStorage.setItem('kenax_product_nav_history', JSON.stringify(newStack));
    } catch {}
  };

  // Customer Saved Addresses (Empty by default, permanently saved in localStorage)
  const [savedAddresses, setSavedAddresses] = useState<DeliveryAddress[]>(() => {
    const saved = localStorage.getItem('kenax_saved_addresses');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Failed to parse saved addresses', e);
      }
    }
    return [];
  });

  useEffect(() => {
    safeSetLocalStorage('kenax_saved_addresses', JSON.stringify(savedAddresses));
    if (currentCustomer) {
      const updatedCust = { ...currentCustomer, addresses: savedAddresses, savedAddresses: savedAddresses };
      saveCustomerToDB(updatedCust).catch((err) => console.warn('Sync address to Firestore:', err));
    }
  }, [savedAddresses, currentCustomer]);

  const handleAddAddress = (newAddr: DeliveryAddress) => {
    setSavedAddresses((prev) => {
      const { addresses } = addAddressWithoutDuplicates(prev, newAddr);
      return addresses;
    });
  };

  const handleUpdateAddress = (updatedAddr: DeliveryAddress) => {
    setSavedAddresses((prev) => {
      let updated = prev.map((a) => (a.id === updatedAddr.id ? updatedAddr : a));
      if (updatedAddr.isDefault) {
        updated = updated.map((a) => (a.id === updatedAddr.id ? a : { ...a, isDefault: false }));
      }
      return updated;
    });
  };

  const handleDeleteAddress = (id: string) => {
    setSavedAddresses((prev) => {
      const target = prev.find((a) => a.id === id);
      if (!target) return prev.filter((a) => a.id !== id);
      // Remove the deleted address and any hidden duplicate of the same physical address
      // so deleting does not resurrect a hidden copy after explicit user confirmation.
      return prev.filter((a) => a.id !== id && !isSameAddress(a, target));
    });
  };

  // Customer Dashboard active tab control (orders / addresses / wishlist / cart)
  const [customerDashboardTab, setCustomerDashboardTab] = useState<'orders' | 'cart' | 'addresses' | 'wishlist'>('orders');

  const captureLeavingSnapshot = useCallback(() => {
    const s = shopStateRef.current;
    return {
      view: currentViewRef.current,
      category: s.selectedCategory,
      subcategory: s.selectedSubcategory,
      subSubcategory: s.selectedSubSubcategory,
      searchQuery: s.searchQuery,
      sortBy: s.sortBy,
      shopPriceRange: s.shopPriceRange,
      shopSelectedSize: s.shopSelectedSize,
      shopSelectedColor: s.shopSelectedColor,
      shopInStockOnly: s.shopInStockOnly,
      shopFilterState: s.shopFilterState,
      tag: selectedTagRef.current,
      policySlug: policyPageTabRef.current,
      productId: selectedProductForDetail?.id || null,
      lpSlug: activeLandingPageSlugRef.current || null,
    };
  }, [selectedProductForDetail?.id]);

  const closeAllOverlays = (opts?: { keepCheckout?: boolean }) => {
    setIsCartOpen(false);
    if (!opts?.keepCheckout) setIsCheckoutOpen(false);
    setIsAIAssistantOpen(false);
    setIsCustomerAuthOpen(false);
    setIsAdminLoginOpen(false);
    setIsPolicyModalOpen(false);
  };

  function navigateStorefront(
    targetView: string,
    opts?: {
      replace?: boolean;
      forcePush?: boolean;
      preserveScroll?: boolean;
      category?: string;
      subcategory?: string;
      subSubcategory?: string;
      searchQuery?: string;
      tag?: string;
      policySlug?: string;
      authTab?: 'login' | 'register';
      productId?: string | null;
      lpSlug?: string | null;
      tab?: string | null;
    }
  ) {
    const cleanTarget = (targetView || 'home').trim();
    closeAllOverlays({ keepCheckout: cleanTarget === 'checkout' });
    const s = shopStateRef.current;

    if (cleanTarget === 'home') {
      setSelectedCategory('All');
      setSelectedSubcategory('All');
      setSelectedSubSubcategory('All');
      setSearchQuery('');
      shopStateRef.current = {
        ...s,
        selectedCategory: 'All',
        selectedSubcategory: 'All',
        selectedSubSubcategory: 'All',
        searchQuery: '',
      };
    }

    const nextCategory = opts?.category !== undefined ? opts.category : shopStateRef.current.selectedCategory;
    const nextSubcategory = opts?.subcategory !== undefined ? opts.subcategory : shopStateRef.current.selectedSubcategory;
    const nextSubSubcategory = opts?.subSubcategory !== undefined ? opts.subSubcategory : shopStateRef.current.selectedSubSubcategory;
    const nextSearch =
      opts?.searchQuery !== undefined
        ? opts.searchQuery
        : cleanTarget === 'shop'
          ? shopStateRef.current.searchQuery
          : '';
    const nextTag = opts?.tag !== undefined ? opts.tag : selectedTagRef.current;
    const nextPolicy = opts?.policySlug !== undefined ? opts.policySlug : policyPageTabRef.current;
    const nextAuthTab = opts?.authTab !== undefined ? opts.authTab : authPageTabRef.current;

    if (cleanTarget !== 'shop' && opts?.searchQuery === undefined) {
      setSearchQuery('');
      shopStateRef.current = { ...shopStateRef.current, searchQuery: '' };
    }

    const resolvedProdForUrl =
      cleanTarget === 'product'
        ? (opts?.productId
            ? productsRef.current.find((p) => p.id === opts.productId) || selectedProductForDetail
            : selectedProductForDetail)
        : null;
    const nextUrl = buildStorefrontUrl(window.location.href, cleanTarget, {
      category: nextCategory,
      subcategory: nextSubcategory,
      subSubcategory: nextSubSubcategory,
      searchQuery: nextSearch,
      tag: nextTag,
      policySlug: nextPolicy,
      authTab: nextAuthTab,
      productId: opts?.productId ?? selectedProductForDetail?.id ?? null,
      productSlug: resolvedProdForUrl ? resolveProductSlug(resolvedProdForUrl) : null,
      lpSlug: opts?.lpSlug ?? activeLandingPageSlugRef.current ?? null,
      tab: opts?.tab,
    });

    const isSameViewAndUrl =
      cleanTarget === currentViewRef.current &&
      typeof window !== 'undefined' &&
      nextUrl === `${window.location.pathname}${window.location.search}${window.location.hash}`;

    if (isSameViewAndUrl && !opts?.replace && !opts?.forcePush) {
      if (!opts?.preserveScroll) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    if (cleanTarget !== 'product' && cleanTarget !== 'landing-page' && cleanTarget !== 'lp') {
      saveProductNavHistory([]);
      setAdminStorefrontLandingPageId(null);
    }

    if (cleanTarget === 'order-success') {
      localStorage.removeItem('kenax_landing_page_active');
    } else if (cleanTarget === 'home') {
      localStorage.removeItem('kenax_landing_page_active');
    }

    if (opts?.replace) {
      replaceNavHistory(nextUrl, {
        routeKey: cleanTarget,
        newNavId: true,
        snapshotPatch: {
          view: cleanTarget,
          category: nextCategory,
          subcategory: nextSubcategory,
          subSubcategory: nextSubSubcategory,
          searchQuery: nextSearch,
          tag: nextTag,
          policySlug: nextPolicy,
          productId: opts?.productId ?? selectedProductForDetail?.id ?? null,
          lpSlug: opts?.lpSlug ?? activeLandingPageSlugRef.current ?? null,
        },
      });
      if (!opts?.preserveScroll && typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    } else {
      pushNavHistory(nextUrl, {
        routeKey: cleanTarget,
        forcePush: opts?.forcePush,
        preserveScroll: opts?.preserveScroll,
        snapshotBeforeLeave: captureLeavingSnapshot(),
      });
    }

    currentViewRef.current = cleanTarget;
    setCurrentView(cleanTarget);
    safeSetLocalStorage('kenax_current_view', cleanTarget);
  }

  // Centralized Navigation Handler with Browser History Entry & State Snapshots
  const handleNavigate = (view: string, tab?: 'orders' | 'cart' | 'addresses' | 'wishlist') => {
    let targetView = view;
    const cleanView = (view || '').trim().toLowerCase();

    if (cleanView === 'admin' || cleanView === '/admin' || cleanView === 'admin-dashboard' || cleanView === 'admin-portal') {
      const hasValidSession = Boolean(currentStaffRef.current && loadStaffSession());
      setIsAdminPortalAuthenticated(hasValidSession);
      pushNavHistory('/admin', {
        routeKey: 'admin-dashboard',
        snapshotBeforeLeave: captureLeavingSnapshot(),
      });
      currentViewRef.current = 'admin-dashboard';
      setCurrentView('admin-dashboard');
      return;
    }

    if (cleanView === 'cart' || cleanView === 'view:cart') {
      setIsCartOpen(true);
      try {
        if ((window.location.pathname || '').replace(/\/+$/, '') !== '/cart') {
          pushNavHistory('/cart', {
            routeKey: 'cart',
            snapshotBeforeLeave: captureLeavingSnapshot(),
          });
        }
      } catch {}
      return;
    }

    if (cleanView === 'cart-items' || cleanView === 'customer-cart') {
      setCustomerDashboardTab('cart');
      if (!currentCustomer) {
        setAuthPageTab('login');
        authPageTabRef.current = 'login';
        setReturnViewAfterAuth('customer-dashboard');
        targetView = 'auth';
      } else {
        targetView = 'customer-dashboard';
      }
    } else if (cleanView === 'saved-addresses' || cleanView === 'addresses') {
      setCustomerDashboardTab('addresses');
      if (!currentCustomer) {
        setAuthPageTab('login');
        authPageTabRef.current = 'login';
        setReturnViewAfterAuth('customer-dashboard');
        targetView = 'auth';
      } else {
        targetView = 'customer-dashboard';
      }
    } else if (cleanView === 'checkout' || cleanView === 'view:checkout') {
      setCheckoutItems(cart.length > 0 ? cart : []);
      if (currentViewRef.current !== 'checkout') {
        setReturnViewAfterCheckout(currentViewRef.current);
      }
      setIsCartOpen(false);
      setIsCheckoutOpen(true);
      navigateStorefront('checkout');
      return;
    } else if (cleanView === 'login' || cleanView === 'auth:login' || cleanView === 'signin') {
      setAuthPageTab('login');
      authPageTabRef.current = 'login';
      if (currentViewRef.current !== 'auth' && currentViewRef.current !== 'login' && currentViewRef.current !== 'register') {
        setReturnViewAfterAuth(currentViewRef.current);
      }
      targetView = 'auth';
    } else if (cleanView === 'register' || cleanView === 'auth:register' || cleanView === 'signup') {
      setAuthPageTab('register');
      authPageTabRef.current = 'register';
      if (currentViewRef.current !== 'auth' && currentViewRef.current !== 'login' && currentViewRef.current !== 'register') {
        setReturnViewAfterAuth(currentViewRef.current);
      }
      targetView = 'auth';
    } else if (cleanView === 'auth') {
      if (currentViewRef.current !== 'auth' && currentViewRef.current !== 'login' && currentViewRef.current !== 'register') {
        setReturnViewAfterAuth(currentViewRef.current);
      }
      targetView = 'auth';
    }

    if (cleanView.startsWith('tag:') || cleanView.startsWith('tag-')) {
      const tagName = (view || '').replace(/^tag[:-]/i, '').trim();
      setSelectedTag(tagName);
      selectedTagRef.current = tagName;
      targetView = `tag:${tagName}`;
    } else if (
      cleanView === 'flash_sale' ||
      cleanView === 'flash-sale' ||
      cleanView === 'flash' ||
      cleanView === 'view:flash_sale'
    ) {
      setSelectedTag('Flash Sale');
      selectedTagRef.current = 'Flash Sale';
      targetView = 'tag:Flash Sale';
    } else if (cleanView === 'trending' || cleanView === 'view:trending') {
      setSelectedTag('Trending');
      selectedTagRef.current = 'Trending';
      targetView = 'tag:Trending';
    } else if (
      cleanView === 'new_arrivals' ||
      cleanView === 'new-arrivals' ||
      cleanView === 'new' ||
      cleanView === 'view:new_arrivals'
    ) {
      setSelectedTag('New Arrivals');
      selectedTagRef.current = 'New Arrivals';
      targetView = 'tag:New Arrivals';
    } else if (
      cleanView === 'deals' ||
      cleanView === 'deal' ||
      cleanView === 'view:deals'
    ) {
      setSelectedTag('Deals');
      selectedTagRef.current = 'Deals';
      targetView = 'tag:Deals';
    } else if (
      cleanView === 'top_rated' ||
      cleanView === 'top-rated' ||
      cleanView === 'bestsellers' ||
      cleanView === 'best' ||
      cleanView === 'view:top_rated'
    ) {
      setSelectedCategory('All');
      setSelectedSubcategory('All');
      setSelectedSubSubcategory('All');
      setSearchQuery('');
      setSortBy('rating');
      shopStateRef.current = {
        ...shopStateRef.current,
        selectedCategory: 'All',
        selectedSubcategory: 'All',
        selectedSubSubcategory: 'All',
        searchQuery: '',
        sortBy: 'rating',
      };
      targetView = 'shop';
    } else if (
      cleanView === 'electronics' ||
      cleanView === 'gadgets' ||
      cleanView === 'category:electronics' ||
      cleanView.includes('electronic')
    ) {
      const elecCat = categories.find(
        (c) =>
          c.name.toLowerCase().includes('electronic') ||
          c.name.toLowerCase().includes('gadget')
      );
      const nextCat = elecCat ? elecCat.name : 'Electronics & Gadgets';
      setSelectedCategory(nextCat);
      setSelectedSubcategory('All');
      setSelectedSubSubcategory('All');
      setSearchQuery('');
      shopStateRef.current = {
        ...shopStateRef.current,
        selectedCategory: nextCat,
        selectedSubcategory: 'All',
        selectedSubSubcategory: 'All',
        searchQuery: '',
      };
      targetView = 'shop';
    } else if (
      cleanView === 'fashion' ||
      cleanView === 'clothing' ||
      cleanView === 'category:fashion' ||
      cleanView.includes('fashion')
    ) {
      const fashCat = categories.find(
        (c) =>
          c.name.toLowerCase().includes('fashion') ||
          c.name.toLowerCase().includes('clothing')
      );
      const nextCat = fashCat ? fashCat.name : 'Fashion & Clothing';
      setSelectedCategory(nextCat);
      setSelectedSubcategory('All');
      setSelectedSubSubcategory('All');
      setSearchQuery('');
      shopStateRef.current = {
        ...shopStateRef.current,
        selectedCategory: nextCat,
        selectedSubcategory: 'All',
        selectedSubSubcategory: 'All',
        searchQuery: '',
      };
      targetView = 'shop';
    } else if (
      cleanView === 'home-living' ||
      cleanView === 'home_living' ||
      cleanView === 'home_kitchen' ||
      cleanView === 'category:home'
    ) {
      const homeCat = categories.find(
        (c) =>
          c.name.toLowerCase().includes('home') ||
          c.name.toLowerCase().includes('living')
      );
      const nextCat = homeCat ? homeCat.name : 'Home & Living';
      setSelectedCategory(nextCat);
      setSelectedSubcategory('All');
      setSelectedSubSubcategory('All');
      setSearchQuery('');
      shopStateRef.current = {
        ...shopStateRef.current,
        selectedCategory: nextCat,
        selectedSubcategory: 'All',
        selectedSubSubcategory: 'All',
        searchQuery: '',
      };
      targetView = 'shop';
    } else if (cleanView === 'shop' || cleanView === 'view:shop' || cleanView === 'products' || cleanView === 'categories') {
      targetView = 'shop';
    } else if (cleanView === 'all' || cleanView === 'all-products') {
      setSelectedCategory('All');
      setSelectedSubcategory('All');
      setSelectedSubSubcategory('All');
      setSearchQuery('');
      shopStateRef.current = {
        ...shopStateRef.current,
        selectedCategory: 'All',
        selectedSubcategory: 'All',
        selectedSubSubcategory: 'All',
        searchQuery: '',
      };
      targetView = 'shop';
    } else if (cleanView === 'mobile' || cleanView === 'smartphones') {
      const elecCat = categories.find(
        (c) =>
          c.name.toLowerCase().includes('electronic') ||
          c.name.toLowerCase().includes('gadget')
      );
      const nextCat = elecCat ? elecCat.name : 'Electronics & Gadgets';
      setSelectedCategory(nextCat);
      setSelectedSubcategory('Smartphones & Tablets');
      setSelectedSubSubcategory('All');
      setSearchQuery('');
      shopStateRef.current = {
        ...shopStateRef.current,
        selectedCategory: nextCat,
        selectedSubcategory: 'Smartphones & Tablets',
        selectedSubSubcategory: 'All',
        searchQuery: '',
      };
      targetView = 'shop';
    } else if (cleanView === 'xiaomi' || cleanView === 'tag:xiaomi') {
      setSelectedCategory('All');
      setSelectedSubcategory('All');
      setSelectedSubSubcategory('All');
      setSearchQuery('Xiaomi');
      shopStateRef.current = {
        ...shopStateRef.current,
        selectedCategory: 'All',
        selectedSubcategory: 'All',
        selectedSubSubcategory: 'All',
        searchQuery: 'Xiaomi',
      };
      targetView = 'shop';
    } else if (cleanView === 'profile' || cleanView === 'customer-dashboard') {
      if (tab) {
        setCustomerDashboardTab(tab);
      } else {
        setCustomerDashboardTab('orders');
      }
      if (!currentCustomer) {
        setAuthPageTab('login');
        authPageTabRef.current = 'login';
        setReturnViewAfterAuth('customer-dashboard');
        targetView = 'auth';
      } else {
        targetView = 'customer-dashboard';
      }
    } else if (cleanView === 'product') {
      targetView = 'product';
    } else if (cleanView === 'track-order' || cleanView === 'track') {
      targetView = 'track';
    } else if (
      cleanView === 'privacy' ||
      cleanView === 'terms' ||
      cleanView === 'refund' ||
      cleanView === 'return' ||
      cleanView === 'exchange' ||
      cleanView === 'faq' ||
      cleanView === 'help' ||
      cleanView === 'policy' ||
      cleanView === 'policies'
    ) {
      const resolvedSlug =
        cleanView === 'terms'
          ? 'terms'
          : cleanView === 'refund'
            ? 'refund'
            : cleanView === 'return'
              ? 'return'
              : cleanView === 'exchange'
                ? 'exchange'
                : cleanView === 'faq' || cleanView === 'help'
                  ? 'faq'
                  : cleanView === 'privacy'
                    ? 'privacy'
                    : policyPageTabRef.current || 'return';
      setPolicyPageTab(resolvedSlug);
      policyPageTabRef.current = resolvedSlug;
      targetView = 'policy';
    } else if (cleanView === 'home' || cleanView === '/') {
      targetView = 'home';
    } else {
      // Check if matching any category name directly
      const matchedCat = categories.find(
        (c) =>
          c.name.toLowerCase() === cleanView ||
          cleanView === `category:${c.name.toLowerCase()}`
      );
      if (matchedCat) {
        setSelectedCategory(matchedCat.name);
        setSelectedSubcategory('All');
        setSelectedSubSubcategory('All');
        setSearchQuery('');
        shopStateRef.current = {
          ...shopStateRef.current,
          selectedCategory: matchedCat.name,
          selectedSubcategory: 'All',
          selectedSubSubcategory: 'All',
          searchQuery: '',
        };
        targetView = 'shop';
      }
    }

    navigateStorefront(targetView, {
      tab: targetView === 'customer-dashboard' ? (tab || customerDashboardTab) : undefined,
      policySlug: targetView === 'policy' ? policyPageTabRef.current : undefined,
      tag: targetView.startsWith('tag:') ? selectedTagRef.current : undefined,
      authTab: targetView === 'auth' ? authPageTabRef.current : undefined,
    });
  };

  const handleOpenProductDetail = (product: Product, forceStandardView = false) => {
    closeAllOverlays();
    const currentScrollY = window.scrollY;

    // Track navigation history: if currently viewing a product and clicking another product (e.g. related/similar products),
    // push current product to history stack. If viewing a page, push current page view to history.
    if ((currentViewRef.current === 'product' || currentViewRef.current === 'landing-page') && selectedProductForDetail) {
      if (selectedProductForDetail.id !== product.id) {
        const productEntry: ProductHistoryEntry = {
          type: 'product',
          view: currentViewRef.current,
          productId: selectedProductForDetail.id,
          productName: selectedProductForDetail.name,
          scrollY: currentScrollY,
        };
        saveProductNavHistory([...productNavHistory, productEntry]);
      }
    } else {
      const s = shopStateRef.current;
      const pageEntry: ProductHistoryEntry = {
        type: 'view',
        view: currentViewRef.current,
        category: s.selectedCategory,
        subcategory: s.selectedSubcategory,
        subSubcategory: s.selectedSubSubcategory,
        tag: selectedTagRef.current,
        searchQuery: s.searchQuery,
        scrollY: currentScrollY,
      };
      saveProductNavHistory([...productNavHistory, pageEntry]);
    }

    // DEFECT 1 FIX: If this store product has an ACTIVE landing page, open its landing page at /lp/<slug>
    if (!forceStandardView) {
      const activeLandingPage = findActiveLandingPageForProduct(product.id, landingPagesRef.current);
      if (activeLandingPage) {
        const effectiveProduct =
          resolveLandingPageEffectiveProduct(activeLandingPage, productsRef.current) || product;
        setActiveLandingPageSlug(activeLandingPage.slug);
        activeLandingPageSlugRef.current = activeLandingPage.slug;
        setSelectedProductForDetail(effectiveProduct);
        const nextLpUrl = buildStorefrontUrl(window.location.href, 'landing-page', {
          lpSlug: activeLandingPage.slug,
        });
        pushNavHistory(nextLpUrl, {
          routeKey: 'landing-page',
          snapshotBeforeLeave: captureLeavingSnapshot(),
        });
        currentViewRef.current = 'landing-page';
        setCurrentView('landing-page');
        safeSetLocalStorage('kenax_current_view', 'landing-page');
        // ViewContent is fired once inside ProductLandingPageView with effective tracking filter
        return;
      }
    }

    setActiveLandingPageSlug('');
    activeLandingPageSlugRef.current = '';
    setSelectedProductForDetail(product);
    const productSlug = resolveProductSlug(product);
    const nextUrl = buildStorefrontUrl(window.location.href, 'product', {
      productId: product.id,
      productSlug,
    });
    pushNavHistory(nextUrl, {
      routeKey: 'product',
      snapshotBeforeLeave: captureLeavingSnapshot(),
    });
    currentViewRef.current = 'product';
    setCurrentView('product');
    safeSetLocalStorage('kenax_current_view', 'product');
    // ViewContent is fired once inside ProductPageView on mount (deduplicated)
  };

  const handleBackFromProduct = () => {
    navigateBackOrFallback(
      (prev) =>
        prev.routeKey !== 'auth' &&
        prev.routeKey !== 'login' &&
        prev.routeKey !== 'register' &&
        !prev.url.includes('view=login') &&
        !prev.url.includes('view=register'),
      () => {
        if (productNavHistory.length > 0) {
          const nextStack = [...productNavHistory];
          const previous = nextStack.pop()!;
          saveProductNavHistory(nextStack);

          if (previous.type === 'product' && previous.productId) {
            const prevProduct = products.find((p) => p.id === previous.productId);
            if (prevProduct) {
              const prevActiveLp = findActiveLandingPageForProduct(prevProduct.id, landingPagesRef.current);
              if (prevActiveLp) {
                const eff = resolveLandingPageEffectiveProduct(prevActiveLp, productsRef.current) || prevProduct;
                setActiveLandingPageSlug(prevActiveLp.slug);
                activeLandingPageSlugRef.current = prevActiveLp.slug;
                setSelectedProductForDetail(eff);
                navigateStorefront('landing-page', {
                  lpSlug: prevActiveLp.slug,
                  preserveScroll: true,
                });
              } else {
                setSelectedProductForDetail(prevProduct);
                navigateStorefront('product', {
                  productId: prevProduct.id,
                  preserveScroll: true,
                });
              }
              restoreNavScroll(previous.scrollY || 0, 0);
              return;
            }
          }

          const targetView =
            previous.view && previous.view !== 'product' && previous.view !== 'landing-page'
              ? previous.view
              : 'shop';
          if (previous.category) setSelectedCategory(previous.category);
          if (previous.subcategory) setSelectedSubcategory(previous.subcategory);
          if (previous.subSubcategory) setSelectedSubSubcategory(previous.subSubcategory);
          if (previous.tag) setSelectedTag(previous.tag);
          if (previous.searchQuery !== undefined) setSearchQuery(previous.searchQuery);

          navigateStorefront(targetView, {
            category: previous.category,
            subcategory: previous.subcategory,
            subSubcategory: previous.subSubcategory,
            searchQuery: previous.searchQuery,
            tag: previous.tag,
            preserveScroll: true,
          });
          restoreNavScroll(previous.scrollY || 0, 0);
          return;
        }

        navigateStorefront('shop');
      }
    );
  };

  // Sync URL pathname & query params with product details (/lp/<slug>, legacy ?lp=, or ?product=prod_1)
  useEffect(() => {
    const handleUrlProductCheck = () => {
      try {
        const parsedRoute = parseStorefrontRoute(
          window.location.pathname,
          window.location.search,
          window.location.hash
        );
        const urlParams = new URLSearchParams(window.location.search);
        const cleanPathname = (window.location.pathname || '').toLowerCase().replace(/\/$/, '') || '/';
        const urlView = (urlParams.get('view') || '').trim().toLowerCase();

        // /order-form or ?view=order-form must render the order form directly and NEVER redirect to /product/... or /lp/...
        if (
          parsedRoute.kind === 'order-form' ||
          cleanPathname === '/order-form' ||
          urlView === 'order-form'
        ) {
          if (parsedRoute.canonicalRedirectPath && cleanPathname !== '/order-form') {
            try {
              window.history.replaceState(window.history.state, '', parsedRoute.canonicalRedirectPath);
            } catch {}
          }
          currentViewRef.current = 'order-form';
          setCurrentView('order-form');
          return;
        }

        const { slug: lpSlug, isLegacyQuery } = extractLandingPageRouteParam(
          window.location.pathname,
          window.location.search
        );
        const prodId =
          parsedRoute.kind === 'product'
            ? parsedRoute.productSlug || ''
            : urlParams.get('product') || urlParams.get('p') || urlParams.get('id');

        // Redirect legacy query routes (?view=login, ?view=register, ?view=checkout, ?view=cart, ?view=shop&cat=..., ?view=policy&policy=...) cleanly
        if (
          parsedRoute.canonicalRedirectPath &&
          parsedRoute.kind !== 'admin' &&
          parsedRoute.kind !== 'product' &&
          parsedRoute.kind !== 'landing-page'
        ) {
          const currentFull = `${window.location.pathname}${window.location.search}`;
          if (currentFull !== parsedRoute.canonicalRedirectPath) {
            try {
              window.history.replaceState(window.history.state, '', parsedRoute.canonicalRedirectPath);
            } catch {}
          }
        }

        // Resolve /category/<slug> to actual category name once categories load
        if (parsedRoute.kind === 'category' && parsedRoute.categorySlug && categories.length > 0) {
          const matchedCat = findCategoryBySlug(parsedRoute.categorySlug, categories);
          if (matchedCat && selectedCategory !== matchedCat.name) {
            setSelectedCategory(matchedCat.name);
            shopStateRef.current = {
              ...shopStateRef.current,
              selectedCategory: matchedCat.name,
            };
          }
        }

        const liveProducts = publishedProducts;

        if (lpSlug) {
          setActiveLandingPageSlug(lpSlug);
          activeLandingPageSlugRef.current = lpSlug;
          if (!landingPagesLoaded) {
            currentViewRef.current = 'landing-page';
            setCurrentView('landing-page');
            return;
          }
          const lpResolution = resolveLandingPageRoute(lpSlug, landingPages, storefrontProducts);
          if (lpResolution.kind === 'active') {
            setActiveLandingPageSlug(lpResolution.page.slug);
            activeLandingPageSlugRef.current = lpResolution.page.slug;
            setSelectedProductForDetail(lpResolution.product);
            currentViewRef.current = 'landing-page';
            setCurrentView('landing-page');
            // Redirect legacy ?lp=<id|slug> (or non-canonical slug) cleanly to /lp/<slug>
            try {
              const canonicalPath = buildCanonicalLandingPagePath(
                lpResolution.page.slug,
                window.location.search
              );
              const currentPathWithSearch = `${window.location.pathname}${window.location.search}`;
              if (isLegacyQuery || currentPathWithSearch !== canonicalPath) {
                window.history.replaceState(window.history.state, '', canonicalPath);
              }
            } catch {}
            return;
          }
          if (lpResolution.kind === 'unavailable') {
            setActiveLandingPageSlug(lpResolution.page.slug);
            activeLandingPageSlugRef.current = lpResolution.page.slug;
            currentViewRef.current = 'landing-page';
            setCurrentView('landing-page');
            return;
          }
          if (lpResolution.kind === 'legacy_product_redirect') {
            setActiveLandingPageSlug('');
            activeLandingPageSlugRef.current = '';
            setSelectedProductForDetail(lpResolution.product);
            currentViewRef.current = 'product';
            setCurrentView('product');
            try {
              const cleanProdUrl = buildStorefrontUrl(window.location.href, 'product', {
                productId: lpResolution.product.id,
                productSlug: resolveProductSlug(lpResolution.product),
              });
              window.history.replaceState(window.history.state, '', cleanProdUrl);
            } catch {}
            return;
          }
          // Wait for products too before concluding not_found (for legacy redirects)
          if (productsLoaded) {
            currentViewRef.current = 'landing-page';
            setCurrentView('landing-page');
          }
          return;
        }

        if (prodId && liveProducts.length > 0) {
          const matchedProduct = findProductBySlugOrId(prodId, liveProducts);
          if (matchedProduct) {
            if (landingPagesLoaded) {
              const activeLp = findActiveLandingPageForProduct(matchedProduct.id, landingPages);
              if (activeLp) {
                const effectiveProduct =
                  resolveLandingPageEffectiveProduct(activeLp, storefrontProducts) || matchedProduct;
                setActiveLandingPageSlug(activeLp.slug);
                activeLandingPageSlugRef.current = activeLp.slug;
                setSelectedProductForDetail(effectiveProduct);
                currentViewRef.current = 'landing-page';
                setCurrentView('landing-page');
                try {
                  const canonicalPath = buildCanonicalLandingPagePath(
                    activeLp.slug,
                    window.location.search
                  );
                  window.history.replaceState(window.history.state, '', canonicalPath);
                } catch {}
                return;
              }
            }
            setSelectedProductForDetail(matchedProduct);
            currentViewRef.current = 'product';
            setCurrentView('product');
            // Canonicalize legacy ?product=<id> or non-canonical slug to /product/<slug> (no IDs)
            try {
              const canonicalProdPath = buildStorefrontUrl(window.location.href, 'product', {
                productId: matchedProduct.id,
                productSlug: resolveProductSlug(matchedProduct),
              });
              const currentFull = `${window.location.pathname}${window.location.search}`;
              if (currentFull !== canonicalProdPath) {
                window.history.replaceState(window.history.state, '', canonicalProdPath);
              }
            } catch {}
          }
        }
      } catch (e) {}
    };

    // When products array is refreshed from DB/subscription, update selectedProductForDetail with latest published product object if set
    if (selectedProductForDetail && storefrontProducts.length > 0) {
      const freshCurrentProduct = storefrontProducts.find((p) => p.id === selectedProductForDetail.id);
      if (freshCurrentProduct && isProductPublished(freshCurrentProduct)) {
        setSelectedProductForDetail(freshCurrentProduct);
      } else if (freshCurrentProduct && !isProductPublished(freshCurrentProduct)) {
        setSelectedProductForDetail(null);
      }
    }
    // Check URL parameters on mount or when products are loaded to display direct product / landing links
    handleUrlProductCheck();
  }, [storefrontProducts, productsLoaded, landingPages, landingPagesLoaded]);

  // Stamp initial history entry once on mount + listen to browser Back/Forward (popstate) with zero stale closures
  const productsRef = useRef(storefrontProducts);
  productsRef.current = storefrontProducts;
  const landingPagesRef = useRef(landingPages);
  landingPagesRef.current = landingPages;
  const landingPagesLoadedRef = useRef(landingPagesLoaded);
  landingPagesLoadedRef.current = landingPagesLoaded;
  const productsLoadedRef = useRef(productsLoaded);
  productsLoadedRef.current = productsLoaded;
  const didInitHistoryRef = useRef(false);

  useEffect(() => {
    if (!didInitHistoryRef.current) {
      didInitHistoryRef.current = true;
      const initialId = ensureInitialHistoryId(currentViewRef.current);
      saveNavViewSnapshot(initialId, {
        view: currentViewRef.current,
        category: shopStateRef.current.selectedCategory,
        subcategory: shopStateRef.current.selectedSubcategory,
        subSubcategory: shopStateRef.current.selectedSubSubcategory,
        searchQuery: shopStateRef.current.searchQuery,
        sortBy: shopStateRef.current.sortBy,
        shopPriceRange: shopStateRef.current.shopPriceRange,
        shopSelectedSize: shopStateRef.current.shopSelectedSize,
        shopSelectedColor: shopStateRef.current.shopSelectedColor,
        shopInStockOnly: shopStateRef.current.shopInStockOnly,
        shopFilterState: shopStateRef.current.shopFilterState,
        tag: selectedTagRef.current,
        policySlug: policyPageTabRef.current,
        productId: selectedProductForDetail?.id || null,
        lpSlug: activeLandingPageSlugRef.current || null,
      });
    }

    const onPopState = (event: PopStateEvent) => {
      try {
        closeAllOverlays();
        const pathname = (window.location.pathname || '').toLowerCase().replace(/\/$/, '');
        const hash = (window.location.hash || '').toLowerCase();
        const urlParams = new URLSearchParams(window.location.search);
        const parsedPopRoute = parseStorefrontRoute(
          window.location.pathname,
          window.location.search,
          window.location.hash
        );
        const prodId =
          parsedPopRoute.kind === 'product'
            ? parsedPopRoute.productSlug || ''
            : urlParams.get('product') || urlParams.get('p') || urlParams.get('id');
        const { slug: lpSlug, isLegacyQuery } = extractLandingPageRouteParam(
          window.location.pathname,
          window.location.search
        );
        const urlTag = urlParams.get('tag');
        const urlView = (urlParams.get('view') || '').trim();

        const snap = loadNavViewSnapshot((event.state as any)?.__knxNavId);

        if (isAdminRoutePath(pathname) || hash === '#admin' || urlView === 'admin' || urlView === 'admin-dashboard') {
          const resolvedAuth = resolveAdminPopStateAuth(currentStaffRef.current, loadStaffSession());
          setIsAdminPortalAuthenticated(resolvedAuth.authenticated);
          if (resolvedAuth.authenticated && resolvedAuth.staff) {
            if (!currentStaffRef.current || currentStaffRef.current.id !== resolvedAuth.staff.id) {
              setCurrentStaff(resolvedAuth.staff);
              setCurrentRole(resolvedAuth.staff.role);
            }
          }
          const popTab = parseAdminTabFromLocation(window.location.pathname, window.location.search);
          if (popTab) {
            setAdminInitialTab(popTab);
          }
          currentViewRef.current = 'admin-dashboard';
          setCurrentView('admin-dashboard');
          if (snap) {
            restoreNavScroll(snap.scrollY ?? 0, snap.mainScrollTop ?? 0);
          }
          return;
        }

        // Restore shop filter state from snapshot or URL params
        const restoredCategory = urlParams.get('cat') || urlParams.get('category') || snap?.category || 'All';
        const restoredSubcategory = urlParams.get('sub') || urlParams.get('subcategory') || snap?.subcategory || 'All';
        const restoredSubSub = urlParams.get('subsub') || snap?.subSubcategory || 'All';
        const restoredSearch = urlParams.get('q') ?? snap?.searchQuery ?? '';

        if (pathname === '/order-success' || urlView === 'order-success') {
          currentViewRef.current = 'order-success';
          setCurrentView('order-success');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (
          parsedPopRoute.kind === 'order-form' ||
          pathname === '/order-form' ||
          urlView.toLowerCase() === 'order-form'
        ) {
          currentViewRef.current = 'order-form';
          setCurrentView('order-form');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (lpSlug) {
          setActiveLandingPageSlug(lpSlug);
          activeLandingPageSlugRef.current = lpSlug;
          if (landingPagesLoadedRef.current) {
            const lpResolution = resolveLandingPageRoute(lpSlug, landingPagesRef.current, productsRef.current);
            if (lpResolution.kind === 'active') {
              setActiveLandingPageSlug(lpResolution.page.slug);
              activeLandingPageSlugRef.current = lpResolution.page.slug;
              setSelectedProductForDetail(lpResolution.product);
              currentViewRef.current = 'landing-page';
              setCurrentView('landing-page');
              const canonicalPath = buildCanonicalLandingPagePath(
                lpResolution.page.slug,
                window.location.search
              );
              const currentPathWithSearch = `${window.location.pathname}${window.location.search}`;
              if (isLegacyQuery || currentPathWithSearch !== canonicalPath) {
                try {
                  window.history.replaceState(window.history.state, '', canonicalPath);
                } catch {}
              }
              restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
              return;
            }
            if (lpResolution.kind === 'legacy_product_redirect') {
              setActiveLandingPageSlug('');
              activeLandingPageSlugRef.current = '';
              setSelectedProductForDetail(lpResolution.product);
              currentViewRef.current = 'product';
              setCurrentView('product');
              restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
              return;
            }
          }
          currentViewRef.current = 'landing-page';
          setCurrentView('landing-page');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (prodId) {
          const liveProducts = productsRef.current.filter(isProductPublished);
          const matchedProduct = findProductBySlugOrId(prodId, liveProducts);
          if (matchedProduct) {
            const activeLp = landingPagesLoadedRef.current
              ? findActiveLandingPageForProduct(matchedProduct.id, landingPagesRef.current)
              : null;
            if (activeLp) {
              const eff = resolveLandingPageEffectiveProduct(activeLp, productsRef.current) || matchedProduct;
              setActiveLandingPageSlug(activeLp.slug);
              activeLandingPageSlugRef.current = activeLp.slug;
              setSelectedProductForDetail(eff);
              currentViewRef.current = 'landing-page';
              setCurrentView('landing-page');
              try {
                const canonicalPath = buildCanonicalLandingPagePath(
                  activeLp.slug,
                  window.location.search
                );
                window.history.replaceState(window.history.state, '', canonicalPath);
              } catch {}
              restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
              return;
            }
            setSelectedProductForDetail(matchedProduct);
          }
          currentViewRef.current = 'product';
          setCurrentView('product');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (urlTag) {
          setSelectedTag(urlTag);
          selectedTagRef.current = urlTag;
          currentViewRef.current = `tag:${urlTag}`;
          setCurrentView(`tag:${urlTag}`);
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (pathname.startsWith('/policy/') || pathname === '/policies' || urlView === 'policy' || urlView === 'policies' || urlParams.has('policy')) {
          const slugFromPath = pathname.startsWith('/policy/')
            ? decodeURIComponent(pathname.slice('/policy/'.length)).trim()
            : '';
          const rawPSlug = urlParams.get('policy') || urlParams.get('slug') || slugFromPath || snap?.policySlug || 'return';
          const canonicalSlug = /[\u0980-\u09FF]/.test(rawPSlug)
            ? resolveCanonicalEnglishPolicySlug(rawPSlug)
            : rawPSlug;
          if (canonicalSlug !== rawPSlug) {
            try {
              const targetUrl = `/policy/${encodeURIComponent(canonicalSlug)}`;
              window.history.replaceState(window.history.state, '', targetUrl);
            } catch {}
          }
          setPolicyPageTab(canonicalSlug);
          policyPageTabRef.current = canonicalSlug;
          currentViewRef.current = 'policy';
          setCurrentView('policy');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (
          pathname === '/login' ||
          pathname === '/signin' ||
          pathname === '/register' ||
          pathname === '/signup' ||
          urlView === 'login' ||
          urlView === 'register' ||
          urlView === 'auth'
        ) {
          const tabMode =
            pathname === '/register' || pathname === '/signup' || urlView === 'register'
              ? 'register'
              : 'login';
          setAuthPageTab(tabMode);
          authPageTabRef.current = tabMode;
          currentViewRef.current = 'auth';
          setCurrentView('auth');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (pathname === '/cart' || urlView === 'cart') {
          setIsCartOpen(true);
          return;
        }

        if (
          pathname === '/shop' ||
          pathname.startsWith('/category/') ||
          urlView === 'shop' ||
          urlParams.has('cat') ||
          urlParams.has('category')
        ) {
          const popCat =
            parsedPopRoute.kind === 'category' && parsedPopRoute.categorySlug
              ? (findCategoryBySlug(parsedPopRoute.categorySlug, categories)?.name || parsedPopRoute.categorySlug)
              : restoredCategory;
          setSelectedCategory(popCat);
          setSelectedSubcategory(restoredSubcategory);
          setSelectedSubSubcategory(restoredSubSub);
          setSearchQuery(restoredSearch);
          if (snap?.sortBy) setSortBy(snap.sortBy as any);
          if (snap?.shopPriceRange) setShopPriceRange(snap.shopPriceRange);
          if (snap?.shopSelectedSize !== undefined) setShopSelectedSize(snap.shopSelectedSize);
          if (snap?.shopSelectedColor !== undefined) setShopSelectedColor(snap.shopSelectedColor);
          if (snap?.shopInStockOnly !== undefined) setShopInStockOnly(snap.shopInStockOnly);
          if (snap?.shopFilterState) setShopFilterState(snap.shopFilterState);
          shopStateRef.current = {
            selectedCategory: restoredCategory,
            selectedSubcategory: restoredSubcategory,
            selectedSubSubcategory: restoredSubSub,
            searchQuery: restoredSearch,
            sortBy: (snap?.sortBy as any) || sortBy,
            shopPriceRange: snap?.shopPriceRange || shopPriceRange,
            shopSelectedSize: snap?.shopSelectedSize ?? shopSelectedSize,
            shopSelectedColor: snap?.shopSelectedColor ?? shopSelectedColor,
            shopInStockOnly: snap?.shopInStockOnly ?? shopInStockOnly,
            shopFilterState: snap?.shopFilterState ?? shopFilterState,
          };
          currentViewRef.current = 'shop';
          setCurrentView('shop');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (pathname === '/checkout' || urlView === 'checkout') {
          currentViewRef.current = 'checkout';
          setCurrentView('checkout');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (pathname === '/track' || pathname === '/track-order' || urlView === 'track' || urlView === 'track-order') {
          currentViewRef.current = 'track';
          setCurrentView('track');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (pathname === '/about' || urlView === 'about') {
          currentViewRef.current = 'about';
          setCurrentView('about');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (pathname === '/contact' || urlView === 'contact') {
          currentViewRef.current = 'contact';
          setCurrentView('contact');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (pathname === '/account' || urlView === 'customer-dashboard') {
          const dashTab = (urlParams.get('tab') || snap?.tab || 'orders') as any;
          if (['orders', 'cart', 'addresses', 'wishlist'].includes(dashTab)) {
            setCustomerDashboardTab(dashTab);
          }
          currentViewRef.current = 'customer-dashboard';
          setCurrentView('customer-dashboard');
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        if (urlView) {
          currentViewRef.current = urlView;
          setCurrentView(urlView);
          restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
          return;
        }

        // Default: home
        setSelectedCategory('All');
        setSelectedSubcategory('All');
        setSelectedSubSubcategory('All');
        setSearchQuery('');
        currentViewRef.current = 'home';
        setCurrentView('home');
        restoreNavScroll(snap?.scrollY ?? 0, snap?.mainScrollTop ?? 0);
      } catch {}
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const lastScrolledViewRef = useRef<string>(currentView);

  // Sync localStorage, document title, and pixels WITHOUT mutating history (never overwrite pushState entries)
  useEffect(() => {
    if (lastScrolledViewRef.current !== currentView) {
      if (!isPopStateRestoreActive()) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      lastScrolledViewRef.current = currentView;
    }
    try {
      localStorage.setItem('kenax_current_view', currentView);
      if (currentView === 'admin-dashboard' || currentView === 'admin' || currentView === 'moderator-dashboard') {
        document.title = prefixTitleForEnv('Admin Portal - KenaX BD Management');
      } else if (document.title) {
        document.title = prefixTitleForEnv(document.title);
      }
      if (currentView !== 'product' && currentView !== 'landing-page' && currentView !== 'lp' && !(currentView === 'shop' && selectedCategory && selectedCategory !== 'All')) {
        const cleanCanonical = `${window.location.origin}${window.location.pathname || '/'}`;
        updateDocumentCanonical(cleanCanonical);
      }
      trackPixelPageView(document.title, window.location.href, siteSettingsRef.current);
    } catch {}
  }, [currentView, policyPageTab, selectedProductForDetail?.id, selectedTag, selectedCategory, authPageTab]);

  // Real-time database listeners (Products, Landing Pages, Settings, Categories) + one-time migration & network reconnect sync
  useEffect(() => {
    let isMounted = true;
    let productsReceived = false;
    let landingPagesReceived = false;
    let settingsReceived = false;
    let categoriesReceived = false;
    let variantTypesReceived = false;

    // Verify Firestore connectivity on boot (migration only runs for authenticated Super Admin)
    testConnection().catch(() => {});

    let seedTimer: number | null = null;

    const applySettings = (incomingSettings: Partial<SiteSettings>) => {
      setSiteSettings((prev) => {
        const prevPgTs = Date.parse(String(prev.paymentGatewaysUpdatedAt || '')) || 0;
        const incPgTs = Date.parse(String(incomingSettings.paymentGatewaysUpdatedAt || '')) || 0;
        const keepPrevGateways =
          prevPgTs > 0 &&
          (incPgTs === 0 || prevPgTs > incPgTs) &&
          Array.isArray(prev.paymentGateways) &&
          prev.paymentGateways.length > 0;

        const merged = keepPrevGateways
          ? {
              ...prev,
              ...incomingSettings,
              paymentGateways: prev.paymentGateways,
              paymentGatewaysUpdatedAt: prev.paymentGatewaysUpdatedAt,
              bkashNumber: prev.bkashNumber,
              bkashType: prev.bkashType,
              nagadNumber: prev.nagadNumber,
              nagadType: prev.nagadType,
              rocketNumber: prev.rocketNumber,
            }
          : { ...prev, ...incomingSettings };
        const clean = sanitizeSiteSettings(merged, prev.customLogo);
        siteSettingsRef.current = clean;
        writeCachedSiteSettings(clean);
        return clean;
      });
    };

    // Attach real-time Firestore listeners immediately (Single Source of Truth)
    const unsubscribeProducts = subscribeToProducts((liveProducts) => {
      productsReceived = true;
      if (isMounted && liveProducts) {
        const normalized = liveProducts.map(normalizeCatalogProduct);
        setProducts(normalized);
        setProductsLoaded(true);
        writeCachedProducts(normalized);
      }
    });

    const unsubscribeLandingPages = subscribeToLandingPages((liveLandingPages) => {
      landingPagesReceived = true;
      if (isMounted && liveLandingPages) {
        applyNormalizedLandingPages(liveLandingPages);
        setLandingPagesLoaded(true);
      }
    });

    const unsubscribeSettings = subscribeToSettings((liveSettings) => {
      settingsReceived = true;
      if (isMounted && liveSettings) {
        applySettings(liveSettings);
      }
    });

    const unsubscribeCategories = subscribeToCategories((liveCategories) => {
      categoriesReceived = true;
      if (isMounted && Array.isArray(liveCategories)) {
        setCategories(liveCategories);
        writeCachedCategories(liveCategories);
      }
    });

    const unsubscribeVariantTypes = subscribeToVariantTypes((liveVariantTypes) => {
      variantTypesReceived = true;
      if (isMounted && liveVariantTypes && liveVariantTypes.length > 0) {
        setVariantTypes(liveVariantTypes);
      }
    });

    // Offline / quota-exceeded safety fallback: fetch in parallel ONLY for collections whose snapshot didn't emit
    const fallbackTimer = window.setTimeout(async () => {
      if (!isMounted) return;
      const tasks: Promise<void>[] = [];
      if (!productsReceived) {
        tasks.push(
          getProductsFromDB()
            .then((dbProducts) => {
              if (!isMounted) return;
              if (Array.isArray(dbProducts)) {
                const normalized = dbProducts.map(normalizeCatalogProduct);
                setProducts(normalized);
                writeCachedProducts(normalized);
              }
              setProductsLoaded(true);
            })
            .catch(() => {
              if (isMounted) setProductsLoaded(true);
            })
        );
      }
      if (!landingPagesReceived) {
        tasks.push(
          getLandingPagesFromDB()
            .then((dbPages) => {
              if (!isMounted) return;
              if (dbPages) applyNormalizedLandingPages(dbPages);
              setLandingPagesLoaded(true);
            })
            .catch(() => {
              if (isMounted) setLandingPagesLoaded(true);
            })
        );
      }
      if (!settingsReceived) {
        tasks.push(
          getSettingsFromDB()
            .then((dbSettings) => {
              if (isMounted && dbSettings) applySettings(dbSettings);
            })
            .catch(() => {})
        );
      }
      if (!categoriesReceived) {
        tasks.push(
          getCategoriesFromDB()
            .then((dbCategories) => {
              if (isMounted && dbCategories && dbCategories.length > 0) setCategories(dbCategories);
            })
            .catch(() => {})
        );
      }
      if (!variantTypesReceived) {
        tasks.push(
          getVariantTypesFromDB()
            .then((dbTypes) => {
              if (isMounted && dbTypes && dbTypes.length > 0) setVariantTypes(dbTypes);
            })
            .catch(() => {})
        );
      }
      if (tasks.length > 0) {
        await Promise.all(tasks);
      }
    }, 3000);

    // Network reconnect handler (replaces unnecessary 10-second full-collection polling)
    const handleSyncOnReconnect = async () => {
      try {
        const [freshProducts, freshLandingPages, freshSettings, freshCategories, freshVariantTypes] = await Promise.all([
          getProductsFromDB().catch(() => null),
          getLandingPagesFromDB().catch(() => null),
          getSettingsFromDB().catch(() => null),
          getCategoriesFromDB().catch(() => null),
          getVariantTypesFromDB().catch(() => null),
        ]);
        if (!isMounted) return;
        if (Array.isArray(freshProducts)) {
          const normalized = freshProducts.map(normalizeCatalogProduct);
          setProducts(normalized);
          writeCachedProducts(normalized);
          setProductsLoaded(true);
        }
        if (freshLandingPages) {
          applyNormalizedLandingPages(freshLandingPages);
          setLandingPagesLoaded(true);
        }
        if (freshSettings) {
          applySettings(freshSettings);
        }
        if (Array.isArray(freshCategories)) {
          setCategories(freshCategories);
          writeCachedCategories(freshCategories);
        }
        if (freshVariantTypes && freshVariantTypes.length > 0) {
          setVariantTypes(freshVariantTypes);
        }
      } catch (e) {}
    };

    const handleProductDeletedEvent = (e: any) => {
      const deletedId = e.detail;
      if (deletedId) {
        setProducts((prev) => prev.filter((p) => p.id !== deletedId));
      }
    };

    const handleSettingsUpdatedEvent = (e: any) => {
      const updated = e.detail;
      if (updated) {
        applySettings(updated);
      }
    };

    window.addEventListener('online', handleSyncOnReconnect);
    window.addEventListener('kenax_product_deleted', handleProductDeletedEvent);
    window.addEventListener('kenax_settings_updated', handleSettingsUpdatedEvent);

    return () => {
      isMounted = false;
      if (seedTimer !== null) window.clearTimeout(seedTimer);
      window.clearTimeout(fallbackTimer);
      window.removeEventListener('online', handleSyncOnReconnect);
      window.removeEventListener('kenax_product_deleted', handleProductDeletedEvent);
      window.removeEventListener('kenax_settings_updated', handleSettingsUpdatedEvent);
      unsubscribeProducts();
      unsubscribeLandingPages();
      unsubscribeSettings();
      unsubscribeCategories();
      unsubscribeVariantTypes();
    };
  }, []);

  // Ensure default 5 starter variant types are seeded to Firestore when Super Admin signs in
  useEffect(() => {
    if (currentStaff?.role === 'super_admin' || currentRole === 'super_admin') {
      ensureDefaultVariantTypesSeeded().catch(() => {});
    }
  }, [currentStaff?.role, currentRole]);

  const handleSaveVariantType = async (variantType: VariantLibraryType) => {
    setVariantTypes((prev) => {
      const exists = prev.some((v) => v.id === variantType.id);
      return exists ? prev.map((v) => (v.id === variantType.id ? variantType : v)) : [...prev, variantType];
    });
    await saveVariantTypeToDB(variantType);
  };

  const handleDeleteVariantType = async (typeId: string) => {
    setVariantTypes((prev) => prev.filter((v) => v.id !== typeId));
    await deleteVariantTypeFromDB(typeId);
  };

  // Preload product thumbnail images in the background for zero-latency card renders
  useEffect(() => {
    if (products && products.length > 0) {
      preloadProductThumbnailBatch(products);
    }
  }, [products]);

  // Fetch customer-specific orders and fresh customer profile whenever customer logs in or is active
  useEffect(() => {
    if (currentCustomer?.id) {
      // 1. Fetch orders
      fetchCustomerOrdersFromDB(currentCustomer).then((custOrders) => {
        if (custOrders && custOrders.length > 0) {
          setOrders((prev) => {
            const merged = [...custOrders];
            prev.forEach((o) => {
              if (!merged.some((m) => m.id === o.id)) {
                merged.push(o);
              }
            });
            return merged;
          });
        }
      }).catch((e) => console.warn('Sync customer orders error:', e));

      // 2. Fetch fresh customer document directly from Cloud Firestore for cross-device consistency
      fetchCustomerRecordFromDB(currentCustomer.id).then((freshCust) => {
        if (freshCust) {
          const custAddrs = freshCust.addresses || freshCust.savedAddresses;
          if (custAddrs && custAddrs.length > 0) {
            setSavedAddresses((prev) => {
              // Merge saved addresses without duplicates
              let currentList = prev;
              custAddrs.forEach((a) => {
                const { addresses } = addAddressWithoutDuplicates(currentList, a);
                currentList = addresses;
              });
              return currentList;
            });
          }
          if (freshCust.wishlist && freshCust.wishlist.length > 0) {
            setWishlist((prevWish) => (prevWish.length === 0 ? freshCust.wishlist! : prevWish));
          }
          if (freshCust.cart && freshCust.cart.length > 0) {
            setCart((prevCart) => (prevCart.length === 0 ? sanitizeCart(freshCust.cart!) : prevCart));
          }
        }
      }).catch((e) => console.warn('Sync customer profile error:', e));
    }
  }, [currentCustomer?.id]);

  // Real-time synchronization for Authorized Staff on Admin Dashboard Only
  // Prioritizes essential Orders immediately; defers non-essential Cart Activities until after first paint
  useEffect(() => {
    const isStaffLoggedIn = Boolean(
      currentStaff && ['super_admin', 'admin', 'manager', 'moderator'].includes(currentStaff.role)
    );
    const isAdminDashboardActive = currentView === 'admin-dashboard';
    if (!isStaffLoggedIn || !isAdminDashboardActive) {
      return;
    }

    let isMounted = true;
    let ordersReceived = false;
    const staffScopeKey = currentStaff ? `${currentStaff.id}:${currentStaff.role}` : '';

    // Hydrate cached staff-scoped orders immediately so admin tab reloads never flash empty/৳০
    if (staffScopeKey) {
      const cachedOrders = readCachedStaffOrders(staffScopeKey);
      if (cachedOrders && cachedOrders.length > 0) {
        setOrders(cachedOrders);
        setOrdersLoaded(true);
      }
    }

    // Essential: Orders listener attaches immediately for Dashboard KPIs, Orders, and Payments tabs.
    // Non-essential Cart Activities listener is now scoped strictly to the Cart Activities tab inside AdminPortal.
    const unsubOrders = subscribeToOrders((liveOrders) => {
      ordersReceived = true;
      if (isMounted) {
        if (liveOrders) {
          setOrders(liveOrders);
          if (staffScopeKey) writeCachedStaffOrders(staffScopeKey, liveOrders);
        }
        setOrdersLoaded(true);
      }
    });

    const ordersFallbackTimer = window.setTimeout(() => {
      if (isMounted && !ordersReceived) {
        getOrdersFromDB()
          .then((dbOrders) => {
            if (isMounted && dbOrders) {
              setOrders(dbOrders);
              if (staffScopeKey) writeCachedStaffOrders(staffScopeKey, dbOrders);
            }
          })
          .catch(() => {})
          .finally(() => {
            if (isMounted) setOrdersLoaded(true);
          });
      }
    }, 1500);

    const handleManualOrdersRefresh = () => {
      getOrdersFromDB()
        .then((dbOrders) => {
          if (isMounted && dbOrders) {
            setOrders(dbOrders);
            if (staffScopeKey) writeCachedStaffOrders(staffScopeKey, dbOrders);
          }
        })
        .catch(() => {});
    };
    window.addEventListener('kenax_orders_manual_refresh', handleManualOrdersRefresh);

    return () => {
      isMounted = false;
      window.removeEventListener('kenax_orders_manual_refresh', handleManualOrdersRefresh);
      window.clearTimeout(ordersFallbackTimer);
      unsubOrders();
    };
  }, [currentStaff?.id, currentStaff?.role, currentView === 'admin-dashboard']);

  // Real-time cart tracking synchronization for Staff (Admin, Manager, Moderator)
  const syncCartActivity = async (updatedItems: OrderItem[], actionProduct?: Product) => {
    const cartActivityId = currentCustomer ? `cart-user-${currentCustomer.id}` : `cart-${visitorSessionId}`;
    const now = new Date().toISOString();

    const activityItems: CartActivityItem[] = updatedItems.map((item) => {
      const prod = products.find((p) => p.id === item.productId) || actionProduct;
      // Strip heavy base64 strings from cart activity history to preserve browser memory & storage
      let img = item.productImage || prod?.images[0] || '';
      if (typeof img === 'string' && img.startsWith('data:') && img.length > 500) {
        const remoteFallback = prod?.images?.find((u) => !u.startsWith('data:'));
        img = remoteFallback || '';
      }
      return {
        productId: item.productId,
        name: item.productName,
        price: item.price,
        originalPrice: prod?.originalPrice,
        quantity: item.quantity,
        image: img,
        sku: prod?.sku || 'SKU-GEN',
        category: prod?.category,
        subcategory: prod?.subcategory,
        brand: prod?.brand,
        supplierUrl: prod?.supplierUrl, // Dropshipping / Sourcing Link strictly visible to staff!
        addedAt: now,
      };
    });

    const totalQty = updatedItems.reduce((sum, it) => sum + it.quantity, 0);
    const totalVal = updatedItems.reduce((sum, it) => sum + it.total, 0);

    const existing = cartActivities.find((c) => c.id === cartActivityId);
    const activityPayload: CartActivity = {
      id: cartActivityId,
      userId: currentCustomer?.id,
      customerName: currentCustomer ? currentCustomer.name : `Guest Visitor (${visitorSessionId.slice(-4)})`,
      customerEmail: currentCustomer ? currentCustomer.email : `visitor-${visitorSessionId.slice(-4)}@guest.bd`,
      customerPhone: currentCustomer?.mobile,
      userType: currentCustomer ? 'registered' : 'guest',
      items: activityItems,
      totalItems: totalQty,
      totalAmount: totalVal,
      status: totalQty > 0 ? 'active' : 'abandoned',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    setCartActivities((prev) => {
      if (totalQty === 0 || activityItems.length === 0) {
        return prev.filter((c) => c.id !== cartActivityId);
      }
      const idx = prev.findIndex((c) => c.id === cartActivityId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = activityPayload;
        return next;
      }
      return [activityPayload, ...prev];
    });

    if (totalQty > 0 && activityItems.length > 0) {
      await saveCartActivityToDB(activityPayload);

      // Automated Add-to-Cart Notification (Customer reminder & Staff lead alert)
      if (actionProduct) {
        const recipientEmail = currentCustomer?.email || (activityPayload.customerEmail.includes('@guest.bd') ? null : activityPayload.customerEmail);
        if (recipientEmail) {
          import('./lib/emailService')
            .then(({ triggerAddToCartWorkflow }) =>
              triggerAddToCartWorkflow(
                {
                  name: currentCustomer?.name || activityPayload.customerName,
                  email: recipientEmail,
                  mobile: currentCustomer?.mobile || activityPayload.customerPhone || '',
                },
                actionProduct,
                totalQty,
                totalVal
              )
            )
            .catch((err) => console.warn('[Add to Cart Email Workflow Warning]:', err));
        }
      }
    }
  };

  // Cart Management
  const resolveVariantSelectionDetails = (
    product: Product,
    variant?: string,
    customImage?: string,
    variantMeta?: {
      variantId?: string;
      variantAttributes?: Record<string, string>;
      selectedColor?: string;
      selectedSize?: string;
      price?: number;
    }
  ) => {
    const exactImage =
      customImage && customImage.trim() !== ''
        ? customImage
        : (product.images && product.images.find((img) => typeof img === 'string' && img.trim() !== '')) ||
          (product.colors && product.colors.find((c) => c.imageUrl && c.imageUrl.trim() !== '')?.imageUrl) ||
          '';

    let detectedColor: string | undefined = variantMeta?.selectedColor;
    let detectedColorImage: string | undefined = undefined;
    let detectedSize: string | undefined = variantMeta?.selectedSize;

    if (!detectedColor && variantMeta?.variantAttributes) {
      for (const [axisKey, axisVal] of Object.entries(variantMeta.variantAttributes)) {
        if (isColorAxis(axisKey) && axisVal) {
          detectedColor = axisVal;
          break;
        }
      }
    }
    if (!detectedSize && variantMeta?.variantAttributes) {
      for (const [axisKey, axisVal] of Object.entries(variantMeta.variantAttributes)) {
        if (isSizeAxis(axisKey) && axisVal) {
          detectedSize = axisVal;
          break;
        }
      }
    }

    if (product.colors && product.colors.length > 0) {
      if (detectedColor) {
        const matchByExplicit = product.colors.find(
          (c) => (c.name || '').trim().toLowerCase() === detectedColor!.trim().toLowerCase()
        );
        if (matchByExplicit) {
          detectedColor = matchByExplicit.name;
          detectedColorImage = matchByExplicit.imageUrl;
        }
      }
      if (!detectedColor && customImage) {
        const matchByImg = product.colors.find((c) => c.imageUrl && c.imageUrl === customImage);
        if (matchByImg) {
          detectedColor = matchByImg.name;
          detectedColorImage = matchByImg.imageUrl;
        }
      }
      if (!detectedColor && variant) {
        const parts = variant.split(/[·/|]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
        const matchByName = product.colors.find((c) =>
          parts.includes((c.name || '').trim().toLowerCase())
        );
        if (matchByName) {
          detectedColor = matchByName.name;
          detectedColorImage = matchByName.imageUrl;
        }
      }
    }

    if (!detectedSize && variant && product.sizes && product.sizes.length > 0) {
      const parts = variant.split(/[·/|]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
      const matchSize = product.sizes.find((s) => parts.includes(s.trim().toLowerCase()));
      if (matchSize) detectedSize = matchSize;
    }

    const resolvedPrice =
      typeof variantMeta?.price === 'number' && !Number.isNaN(variantMeta.price) && variantMeta.price >= 0
        ? variantMeta.price
        : product.price;

    return {
      exactImage,
      detectedColor,
      detectedColorImage,
      detectedSize,
      resolvedPrice,
    };
  };

  const lastAddToCartRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });
  const cartRef = useRef<OrderItem[]>(cart);
  cartRef.current = cart;

  const handleAddToCart = (
    product: Product,
    quantity = 1,
    variant?: string,
    customImage?: string,
    variantMeta?: {
      variantId?: string;
      variantAttributes?: Record<string, string>;
      selectedColor?: string;
      selectedSize?: string;
      price?: number;
    },
    options?: { openDrawer?: boolean }
  ): boolean => {
    // Guard against rapid duplicate clicks / double dispatch within 150ms for the exact same product + variant
    const dedupeKey = `${product.id}|${variant || ''}`;
    const nowTs = Date.now();
    if (lastAddToCartRef.current.key === dedupeKey && nowTs - lastAddToCartRef.current.ts < 150) {
      return false;
    }
    lastAddToCartRef.current = { key: dedupeKey, ts: nowTs };

    const safeQty = Math.max(1, Math.floor(Number(quantity) || 1));
    const { exactImage, detectedColor, detectedColorImage, detectedSize, resolvedPrice } =
      resolveVariantSelectionDetails(product, variant, customImage, variantMeta);

    // If exactImage is a media:// reference, trigger async resolution and cache into cart/localStorage
    if (exactImage && exactImage.startsWith('media://productImageMedia/')) {
      resolveOriginalImageMedia(exactImage).then((resolved) => {
        if (resolved && !resolved.startsWith('media://')) {
          setCart((prev) =>
            prev.map((item) =>
              item.productId === product.id && (item.variant || '') === (variant || '')
                ? { ...item, productImage: resolved, selectedColorImage: detectedColorImage || resolved }
                : item
            )
          );
        }
      });
    }

    const newItem: OrderItem = {
      productId: product.id,
      ...(product.sku ? { sku: String(product.sku).trim() } : {}),
      productName: product.name,
      productImage: customImage || detectedColorImage || exactImage,
      ...(detectedColor ? { selectedColor: detectedColor } : {}),
      ...(detectedSize ? { selectedSize: detectedSize } : {}),
      ...(detectedColorImage || (customImage && customImage.trim() !== '')
        ? { selectedColorImage: detectedColorImage || customImage }
        : {}),
      quantity: safeQty,
      price: resolvedPrice,
      total: resolvedPrice * safeQty,
      ...(variant ? { variant } : {}),
      ...(variantMeta?.variantId ? { variantId: variantMeta.variantId } : {}),
      ...(variantMeta?.variantAttributes && Object.keys(variantMeta.variantAttributes).length > 0
        ? { variantAttributes: variantMeta.variantAttributes }
        : {}),
      ...(product.isPreOrder ? { isPreOrder: true } : {}),
    };

    const itemMaxStock = resolveCartItemMaxStock(newItem, products);
    if (itemMaxStock !== null) {
      if (itemMaxStock <= 0) {
        emitStorefrontToast(formatStorefrontUnavailableMessage(true));
        return false;
      }
      const existingQty = cartRef.current
        .filter((it) => it.productId === newItem.productId && (it.variant || '') === (newItem.variant || ''))
        .reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
      if (existingQty + safeQty > itemMaxStock) {
        emitStorefrontToast(formatStorefrontUnavailableMessage(false));
        if (existingQty >= itemMaxStock) {
          return false;
        }
      }
    }

    const clampCartItemStock = (items: OrderItem[]): OrderItem[] =>
      items.map((it) => {
        const maxStock = resolveCartItemMaxStock(it, products);
        if (maxStock !== null && maxStock > 0 && it.quantity > maxStock) {
          return { ...it, quantity: maxStock, total: it.price * maxStock };
        }
        return it;
      });

    const computedNextCart = clampCartItemStock(sanitizeCart([...cartRef.current, newItem]));
    cartRef.current = computedNextCart;
    setCart((prev) => clampCartItemStock(sanitizeCart([...prev, newItem])));

    if (options?.openDrawer !== false) {
      setIsCartOpen(true);
    }
    syncCartActivity(computedNextCart, product);
    recordProductAction(product.id, 'add_to_cart', safeQty);

    // Multi-Channel AddToCart tracking (Meta Pixel, CAPI, TikTok, GA4)
    trackPixelAddToCart(product, safeQty, variant, siteSettings);
    return true;
  };

  const handleBuyNow = (
    product: Product,
    quantity = 1,
    variant?: string,
    customImage?: string,
    orderSource = 'manual',
    variantMeta?: {
      variantId?: string;
      variantAttributes?: Record<string, string>;
      selectedColor?: string;
      selectedSize?: string;
      price?: number;
    }
  ) => {
    setCheckoutOrderSource(orderSource);
    recordProductAction(product.id, 'buy_now', quantity);
    const { exactImage, detectedColor, detectedColorImage, detectedSize, resolvedPrice } =
      resolveVariantSelectionDetails(product, variant, customImage, variantMeta);

    if (exactImage && exactImage.startsWith('media://productImageMedia/')) {
      resolveOriginalImageMedia(exactImage).then((resolved) => {
        if (resolved && !resolved.startsWith('media://')) {
          setCheckoutItems((prev) =>
            prev.map((item) =>
              item.productId === product.id && (item.variant || '') === (variant || '')
                ? { ...item, productImage: resolved, selectedColorImage: detectedColorImage || resolved }
                : item
            )
          );
        }
      });
    }

    const singleItem: OrderItem = {
      productId: product.id,
      ...(product.sku ? { sku: String(product.sku).trim() } : {}),
      productName: product.name,
      productImage: customImage || detectedColorImage || exactImage,
      ...(detectedColor ? { selectedColor: detectedColor } : {}),
      ...(detectedSize ? { selectedSize: detectedSize } : {}),
      ...(detectedColorImage || (customImage && customImage.trim() !== '')
        ? { selectedColorImage: detectedColorImage || customImage }
        : {}),
      quantity,
      price: resolvedPrice,
      total: resolvedPrice * quantity,
      ...(variant ? { variant } : {}),
      ...(variantMeta?.variantId ? { variantId: variantMeta.variantId } : {}),
      ...(variantMeta?.variantAttributes && Object.keys(variantMeta.variantAttributes).length > 0
        ? { variantAttributes: variantMeta.variantAttributes }
        : {}),
      ...(product.isPreOrder ? { isPreOrder: true } : {}),
    };

    const maxStock = resolveCartItemMaxStock(singleItem, products);
    if (maxStock !== null) {
      if (maxStock <= 0) {
        emitStorefrontToast(formatStorefrontUnavailableMessage(true));
        return;
      }
      if (singleItem.quantity > maxStock) {
        emitStorefrontToast(formatStorefrontUnavailableMessage(false));
        singleItem.quantity = maxStock;
        singleItem.total = resolvedPrice * maxStock;
      }
    }

    checkoutItemsRef.current = [singleItem];
    setCheckoutItems([singleItem]);
    if (currentViewRef.current !== 'checkout') {
      setReturnViewAfterCheckout(currentViewRef.current);
    }
    setIsCartOpen(false);
    setIsAIAssistantOpen(false);
    setSelectedProductForDetail(null);
    setIsCheckoutOpen(true);
    navigateStorefront('checkout');
  };

  const handleUpdateCartQuantity = (productId: string, quantity: number, targetVariant?: string) => {
    if (quantity <= 0) {
      handleRemoveCartItem(productId, targetVariant);
      return;
    }
    const matchesTarget = (item: OrderItem) =>
      targetVariant !== undefined
        ? item.productId === productId && (item.variant || '') === (targetVariant || '')
        : item.productId === productId;

    const applyQty = (list: OrderItem[], notifyOverflow = false) =>
      list.map((item) => {
        if (!matchesTarget(item)) return item;
        const maxStock = resolveCartItemMaxStock(item, products);
        if (maxStock !== null && maxStock > 0 && quantity > maxStock) {
          if (notifyOverflow) {
            emitStorefrontToast(formatStorefrontUnavailableMessage(false));
          }
          return { ...item, quantity: maxStock, total: maxStock * item.price };
        }
        return { ...item, quantity, total: quantity * item.price };
      });

    const computedNext = applyQty(cartRef.current, true);
    cartRef.current = computedNext;
    setCart((prev) => applyQty(prev, false));
    syncCartActivity(computedNext);
  };

  const handleRemoveCartItem = (productId: string, targetVariant?: string) => {
    const keepItem = (item: OrderItem) =>
      targetVariant !== undefined
        ? !(item.productId === productId && (item.variant || '') === (targetVariant || ''))
        : item.productId !== productId;

    const computedNext = cartRef.current.filter(keepItem);
    cartRef.current = computedNext;
    setCart((prev) => prev.filter(keepItem));
    setCheckoutItems((prev) => prev.filter(keepItem));
    syncCartActivity(computedNext);
  };

  const handleUpdateCartItem = (
    productId: string,
    updates: Partial<OrderItem>,
    targetVariant?: string
  ) => {
    const matchesTarget = (item: OrderItem) =>
      targetVariant !== undefined
        ? item.productId === productId && (item.variant || '') === (targetVariant || '')
        : item.productId === productId;

    const applyUpdates = (item: OrderItem): OrderItem => {
      if (!matchesTarget(item)) return item;
      const next = { ...item, ...updates };
      if (updates.quantity !== undefined) {
        const maxStock = resolveCartItemMaxStock(next, products);
        if (maxStock > 0 && next.quantity > maxStock) {
          next.quantity = maxStock;
        }
      }
      if (updates.price !== undefined || updates.quantity !== undefined) {
        next.total = Number(next.price || 0) * Number(next.quantity || 1);
      }
      return next;
    };

    const computedNext = cartRef.current.map(applyUpdates);
    cartRef.current = computedNext;
    setCart((prev) => prev.map(applyUpdates));
    setCheckoutItems((prev) => prev.map(applyUpdates));
    syncCartActivity(computedNext);
  };

  const handleToggleWishlist = (product: Product) => {
    setWishlist((prev) => {
      const exists = prev.some((p) => p.id === product.id);
      if (exists) {
        recordProductAction(product.id, 'unfavorite');
        return prev.filter((p) => p.id !== product.id);
      } else {
        recordProductAction(product.id, 'favorite');
        return [...prev, product];
      }
    });
  };

  // Coupon handling — exact checkout validation (expiry, single-use, product scope, floor, no stacking)
  const readActiveCouponList = (): Coupon[] => {
    const byCode = new Map<string, Coupon>();
    for (const c of storeCouponsRef.current) {
      if (c?.code) byCode.set(c.code.trim().toUpperCase(), c);
    }
    try {
      const savedCoupons = localStorage.getItem('kenax_coupons');
      if (savedCoupons) {
        const parsed = JSON.parse(savedCoupons);
        if (Array.isArray(parsed)) {
          for (const c of parsed) {
            if (c?.code && !byCode.has(String(c.code).trim().toUpperCase())) {
              byCode.set(String(c.code).trim().toUpperCase(), c);
            }
          }
        }
      }
    } catch {}
    return Array.from(byCode.values());
  };

  const handleApplyCoupon = (
    code: string,
    _silent: boolean = false
  ): { ok: boolean; error?: string } => {
    const isEn = (() => {
      try {
        return localStorage.getItem('kenax_language') === 'en';
      } catch {
        return false;
      }
    })();

    const productsById = new Map<string, Product>();
    for (const p of products) {
      if (p?.id) productsById.set(p.id, p);
    }

    const result = evaluateCheckoutCoupon({
      couponList: readActiveCouponList(),
      code,
      cartItems: cart,
      orders,
      productsById,
      globalNegotiationConfig: siteSettings.aiBotNegotiation,
      existingDiscountAmount: appliedCoupon ? discountAmount : 0,
      isEn,
    });

    if (!result.ok || !result.coupon) {
      return {
        ok: false,
        error: result.errorBn || (isEn ? 'Invalid coupon code.' : 'কুপন কোডটি সঠিক নয়।'),
      };
    }

    setAppliedCoupon(result.coupon.code);
    setDiscountAmount(Math.max(0, Math.round(result.discountAmount)));
    return { ok: true };
  };

  // Recalculate discount or auto-apply pending popup coupon when cart changes
  useEffect(() => {
    const codeToTry =
      appliedCoupon ||
      (() => {
        try {
          return sessionStorage.getItem('kenax_pending_coupon_code');
        } catch {
          return null;
        }
      })();
    if (!codeToTry) return;

    const productsById = new Map<string, Product>();
    for (const p of products) {
      if (p?.id) productsById.set(p.id, p);
    }

    const result = evaluateCheckoutCoupon({
      couponList: readActiveCouponList(),
      code: codeToTry,
      cartItems: cart,
      orders,
      productsById,
      globalNegotiationConfig: siteSettings.aiBotNegotiation,
    });

    if (result.ok && result.coupon) {
      const nextCode = result.coupon.code;
      const nextDisc = Math.max(0, Math.round(result.discountAmount));
      setAppliedCoupon((prev) => (prev === nextCode ? prev : nextCode));
      setDiscountAmount((prev) => (prev === nextDisc ? prev : nextDisc));
    } else if (appliedCoupon) {
      setAppliedCoupon(null);
      setDiscountAmount(0);
    }
  }, [cart, appliedCoupon, products, orders, siteSettings.aiBotNegotiation]);

  const handleRecordHeroSlideMetric = useCallback(
    (slideId: string, metric: 'view' | 'click') => {
      setSiteSettings((prev) => {
        const list = Array.isArray(prev.heroBanners) ? prev.heroBanners : [];
        if (!list.some((s) => s.id === slideId)) return prev;
        return {
          ...prev,
          heroBanners: list.map((s) =>
            s.id === slideId
              ? {
                  ...s,
                  viewsCount:
                    metric === 'view' ? (s.viewsCount ?? 0) + 1 : s.viewsCount ?? 0,
                  clicksCount:
                    metric === 'click' ? (s.clicksCount ?? 0) + 1 : s.clicksCount ?? 0,
                }
              : s
          ),
        };
      });
    },
    []
  );

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setDiscountAmount(0);
    try {
      sessionStorage.removeItem('kenax_pending_coupon_code');
    } catch {}
  };

  const handleCloseCheckout = () => {
    setIsCheckoutOpen(false);
    setCheckoutOrderSource('manual');
    // Never merge checkoutItems back into cart — cart already contains the user's cart items and merging doubled quantities
    checkoutItemsRef.current = [];
    setCheckoutItems([]);
    if (currentViewRef.current === 'checkout') {
      navigateBackOrFallback(
        (prev) => prev.routeKey !== 'checkout' && prev.routeKey !== 'order-success',
        () => navigateStorefront(returnViewAfterCheckout || 'home', { replace: true })
      );
    }
  };

  useHistoryModal(isCartOpen, () => setIsCartOpen(false), 'app-cart-drawer');
  useHistoryModal(isCheckoutOpen && currentView !== 'checkout', handleCloseCheckout, 'app-checkout-modal');
  useHistoryModal(isAIAssistantOpen, () => setIsAIAssistantOpen(false), 'app-ai-assistant');
  useHistoryModal(isCustomerAuthOpen, () => setIsCustomerAuthOpen(false), 'app-customer-auth');
  useHistoryModal(isAdminLoginOpen, () => setIsAdminLoginOpen(false), 'app-admin-login');
  useHistoryModal(isPolicyModalOpen, () => setIsPolicyModalOpen(false), 'app-policy-modal');

  // Order Placement Handler — atomically allocates KB-###### & saves to (default) Firestore BEFORE showing success
  const handleOrderPlaced = async (incomingOrder: Order): Promise<Order> => {
    const placementNowIso = new Date().toISOString();
    const previewDeduction = incomingOrder.isIncompleteOrder
      ? null
      : (await import('./utils/inventoryLifecycle')).applyOrderPlacementStockDeduction({
          order: incomingOrder,
          products,
          staffId: incomingOrder.customerId || 'storefront-order',
          staffName: incomingOrder.customerName || incomingOrder.deliveryName || 'অর্ডার প্লেসমেন্ট',
          staffRole: 'Customer',
          nowISO: placementNowIso,
        });

    const preparedOrder: Order = {
      ...incomingOrder,
      attribution: incomingOrder.attribution || getAttributionForOrder(),
      ...(previewDeduction && previewDeduction.action === 'deduct_on_order'
        ? previewDeduction.orderStockUpdates
        : {
            stockLifecycleState: incomingOrder.isIncompleteOrder
              ? incomingOrder.stockLifecycleState
              : 'reserved',
          }),
    };

    // Incomplete lead capture (never closes checkout or shows success modal)
    if (preparedOrder.isIncompleteOrder) {
      const savedIncomplete = await createOrderTransactionallyInDB(preparedOrder, 'INC');
      setOrders((prev) => [savedIncomplete, ...prev.filter((o) => o.id !== savedIncomplete.id)]);
      return savedIncomplete;
    }

    // 1. CRITICAL: Atomically increment system/orderCounter & write orders/{KB-######} FIRST.
    //    If this fails, re-throw the real Firestore error — NEVER show order success or clear cart!
    const newOrder = await createOrderTransactionallyInDB(preparedOrder, 'KB');
    if (!newOrder || !newOrder.id || newOrder.id === 'KB-PENDING') {
      throw new Error('অর্ডার নম্বর তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
    }

    // 1B. Immediately deduct ordered quantity from the exact variant's stock (single source of truth)
    if (previewDeduction && previewDeduction.updatedProducts.length > 0) {
      const updatedMap = new Map(previewDeduction.updatedProducts.map((p) => [p.id, p]));
      setProducts((prev) => prev.map((p) => updatedMap.get(p.id) || p));
      for (const updatedProd of previewDeduction.updatedProducts) {
        updateProductStockInDB(updatedProd).catch((err) =>
          console.warn('[Order Stock Deduction Warning]:', err)
        );
      }
    }

    // 2. Order is now durably saved in (default) Firestore — close checkout & navigate to /order-success (except Landing Page funnels which show their dedicated Thank-You screen)
    checkoutItemsRef.current = [];
    setCheckoutItems([]);
    try {
      sessionStorage.removeItem('kenax_pending_checkout_items');
    } catch {}
    setIsCheckoutOpen(false);
    setJustPlacedOrder(newOrder);
    safeSetLocalStorage('kenax_last_placed_order', JSON.stringify(newOrder));
    if (newOrder.orderSource !== 'landing_page') {
      navigateStorefront('order-success', { replace: true });
    }

    setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)]);

    logActivityToDB({
      staffId: newOrder.customerId || 'customer-storefront',
      staffName: newOrder.customerName || newOrder.deliveryName || 'Storefront Customer',
      staffEmail: newOrder.customerEmail ? newOrder.customerEmail.trim().toLowerCase() : undefined,
      staffRole: 'user',
      action: 'Order Placed',
      module: 'Orders',
      targetId: newOrder.id,
      orderId: newOrder.id,
      toStatus: newOrder.orderStatus || 'Pending',
      source: 'storefront',
      details: `New storefront order ${newOrder.id} by ${newOrder.customerName || newOrder.deliveryName || 'Customer'} (৳${Number(newOrder.totalAmount || 0).toLocaleString()})`,
    }).catch(() => {});

    import('./lib/chatBotApiClient')
      .then(({ captureCustomerMemoryApi }) =>
        captureCustomerMemoryApi({
      phone: newOrder.customerMobile || newOrder.customerPhone || newOrder.deliveryMobile,
      customerName: newOrder.customerName || newOrder.deliveryName,
      customerAddress: newOrder.fullAddress || newOrder.deliveryAddress,
      area: newOrder.upazila || newOrder.area,
      district: newOrder.district || newOrder.division,
      orderId: newOrder.id,
      items: (newOrder.items || []).map((it) => ({
        name: it.productName || it.name,
        quantity: it.quantity,
        price: it.price,
        selectedColor: it.selectedColor,
        selectedSize: it.selectedSize,
        variant: it.variant,
      })),
      totalAmount: newOrder.totalAmount,
      lastOrderDate: newOrder.createdAt || new Date().toISOString(),
      sourceBot: newOrder.orderSource === 'chatbot' ? 'kenax' : undefined,
      isTest: Boolean(newOrder.isTest),
    })).catch(() => {});

    // Clean up ordered items from cart ONLY AFTER confirmed order creation succeeds (outside setCart updater)
    const orderedKeys = new Set(
      (newOrder.items || []).map((i) => `${i.productId}_${i.variant || ''}`)
    );
    const remainingCart = cartRef.current.filter(
      (i) => !orderedKeys.has(`${i.productId}_${i.variant || ''}`)
    );
    cartRef.current = remainingCart;
    setCart(remainingCart);
    safeSetLocalStorage('kenax_cart', JSON.stringify(remainingCart));
    safeSetLocalStorage(getEnvStorageKey('kenax_cart'), JSON.stringify(remainingCart));
    syncCartActivity(remainingCart);
    // Prompt 124: Mark single-use / negotiation coupon consumed after confirmed order creation
    if (newOrder.couponCode) {
      const usedCode = String(newOrder.couponCode).trim().toUpperCase();
      const matchedCoupon = readActiveCouponList().find(
        (c) => c.code && c.code.trim().toUpperCase() === usedCode
      );
      if (matchedCoupon) {
        const nextUsedCount = Math.max(Number(matchedCoupon.usedCount || 0), Number(matchedCoupon.usageCount || 0)) + 1;
        const limitVal =
          matchedCoupon.singleUse === true
            ? 1
            : typeof matchedCoupon.usageLimit === 'number' && matchedCoupon.usageLimit > 0
              ? matchedCoupon.usageLimit
              : null;
        const exhausted = limitVal !== null && nextUsedCount >= limitVal;
        const nowIso = new Date().toISOString();
        const updatedCoupon: Coupon = {
          ...matchedCoupon,
          usedCount: nextUsedCount,
          usageCount: nextUsedCount,
          ...(matchedCoupon.singleUse || exhausted ? { usedOrderId: newOrder.id, usedAt: nowIso, aiOfferEligible: false } : {}),
          updatedAt: nowIso,
        };
        storeCouponsRef.current = storeCouponsRef.current.map((c) =>
          c.id === updatedCoupon.id ? updatedCoupon : c
        );
        try {
          const updatedList = readActiveCouponList().map((c) =>
            c.id === updatedCoupon.id ? updatedCoupon : c
          );
          localStorage.setItem('kenax_coupons', JSON.stringify(updatedList));
        } catch {}
        void recordCouponUsageInDB(updatedCoupon).catch(() => {});
      }
    }

    setAppliedCoupon(null);
    setDiscountAmount(0);

    // Track product order popularity
    (newOrder.items || []).forEach((it) => {
      const pId = it.productId || (it as any).id;
      if (pId) {
        recordProductAction(pId, 'buy_now', it.quantity || 1);
      }
    });

    // Auto-save order delivery location to customer's saved addresses (preventing duplicates)
    if (newOrder.fullAddress && newOrder.fullAddress.trim().length > 3) {
      const orderDeliveryAddr: DeliveryAddress = {
        id: 'addr-' + Date.now(),
        label: 'ডেলিভারি',
        fullName: newOrder.deliveryName || newOrder.customerName,
        recipientName: newOrder.deliveryName || newOrder.customerName,
        mobileNumber: newOrder.deliveryMobile || newOrder.customerMobile,
        recipientPhone: newOrder.deliveryMobile || newOrder.customerMobile,
        division: newOrder.division,
        district: newOrder.district,
        upazila: newOrder.upazila,
        area: newOrder.area,
        houseRoad: newOrder.houseRoad,
        fullAddress: newOrder.fullAddress,
        postalCode: newOrder.postalCode,
        deliveryInstructions: newOrder.deliveryInstructions,
        isDefault: false,
      };

      setSavedAddresses((prev) => {
        const { addresses } = addAddressWithoutDuplicates(prev, orderDeliveryAddr);
        return addresses;
      });

      const isRealMatchingCustomer = Boolean(
        currentCustomer &&
          currentCustomer.id &&
          !currentCustomer.id.startsWith('staff-cust-') &&
          currentCustomer.id === newOrder.customerId
      );

      if (isRealMatchingCustomer && currentCustomer) {
        const currentAddrs = currentCustomer.addresses || currentCustomer.savedAddresses || [];
        const { addresses: updatedAddrs } = addAddressWithoutDuplicates(currentAddrs, orderDeliveryAddr);
        const currentOrderIds = currentCustomer.orderIds || [];
        const updatedOrderIds = currentOrderIds.includes(newOrder.id) ? currentOrderIds : [newOrder.id, ...currentOrderIds];
        const updatedCust: CustomerRecord = {
          ...currentCustomer,
          addresses: updatedAddrs,
          savedAddresses: updatedAddrs,
          orderIds: updatedOrderIds,
          lastOrderDate: newOrder.createdAt,
        };
        setCurrentCustomer(updatedCust);
        safeSetLocalStorage('kenax_current_customer', JSON.stringify(updatedCust));
        safeSetLocalStorage(getEnvStorageKey('kenax_current_customer'), JSON.stringify(updatedCust));
        saveCustomerToDB(updatedCust).catch((err) => console.warn('Sync customer order address:', err));
      }
    } else if (
      currentCustomer &&
      currentCustomer.id &&
      !currentCustomer.id.startsWith('staff-cust-') &&
      currentCustomer.id === newOrder.customerId
    ) {
      const currentOrderIds = currentCustomer.orderIds || [];
      const updatedOrderIds = currentOrderIds.includes(newOrder.id) ? currentOrderIds : [newOrder.id, ...currentOrderIds];
      const updatedCust: CustomerRecord = {
        ...currentCustomer,
        orderIds: updatedOrderIds,
        lastOrderDate: newOrder.createdAt,
      };
      setCurrentCustomer(updatedCust);
      safeSetLocalStorage('kenax_current_customer', JSON.stringify(updatedCust));
      safeSetLocalStorage(getEnvStorageKey('kenax_current_customer'), JSON.stringify(updatedCust));
      saveCustomerToDB(updatedCust).catch((err) => console.warn('Sync customer order record:', err));
    }

    // 3. Fire non-blocking post-order notifications & Purchase tracking AFTER confirmed Firestore write
    import('./lib/emailService')
      .then(({ triggerOrderPlacedWorkflow }) => triggerOrderPlacedWorkflow(newOrder))
      .catch((emailErr) => {
        console.warn('[Order Placed Email Workflow Warning]:', emailErr);
      });
    import('./lib/smsService')
      .then(({ triggerOrderPlacedSMS }) => triggerOrderPlacedSMS(newOrder))
      .catch((smsErr) => {
        console.warn('[Order Placed SMS Warning]:', smsErr);
      });
    import('./lib/telegramBotService')
      .then(({ triggerTelegramNewOrder }) => triggerTelegramNewOrder(newOrder))
      .catch((tgErr) => {
        console.warn('[Telegram New Order Alert Warning]:', tgErr);
      });
    import('./lib/whatsappService')
      .then(({ triggerWhatsAppEvent }) =>
        triggerWhatsAppEvent({
          event: 'order_placed',
          order: newOrder,
          customerPhone: newOrder.customerMobile || newOrder.deliveryMobile,
          user: {
            name: newOrder.customerName,
            email: newOrder.customerEmail,
            phone: newOrder.customerMobile || newOrder.deliveryMobile,
            id: newOrder.customerId,
          },
        })
      )
      .catch((waErr) => {
        console.warn('[Order Placed WhatsApp Event Warning]:', waErr);
      });
    if (newOrder.orderSource !== 'landing_page') {
      trackPixelPurchase(newOrder, siteSettings);
    }

    // 4. Convert active cart activity cleanly in the background (never block checkout confirmation)
    const cartActivityId = currentCustomer ? `cart-user-${currentCustomer.id}` : `cart-${visitorSessionId}`;
    setCartActivities((prev) =>
      prev.map((c) =>
        c.id === cartActivityId ? { ...c, status: 'converted', updatedAt: new Date().toISOString() } : c
      )
    );
    updateCartActivityStatusInDB(cartActivityId, 'converted').catch((err) => {
      console.warn('[KenaX BD] Error updating cart activity status:', err);
    });

    return newOrder;
  };

  // Customer & Staff Logout handlers
  const handleCustomerLogout = () => {
    setCurrentCustomer(null);
    currentStaffRef.current = null;
    setCurrentStaff(null);
    setCurrentRole('customer');
    localStorage.removeItem('kenax_current_customer');
    localStorage.removeItem(getEnvStorageKey('kenax_current_customer'));
    localStorage.removeItem('kenax_last_placed_order');
    clearCustomerSessionToken();
    clearStaffSession();
    localStorage.removeItem('kenax_cart');
    localStorage.removeItem('kenax_wishlist');
    localStorage.removeItem('kenax_saved_addresses');
    setCart([]);
    setWishlist([]);
    setSavedAddresses([]);
    navigateStorefront('home', { replace: true });
  };

  // Redirect already logged-in customers away from login/register/auth routes to their account dashboard
  useEffect(() => {
    if (
      currentCustomer &&
      (currentView === 'auth' || currentView === 'login' || currentView === 'register')
    ) {
      setIsCustomerAuthOpen(false);
      navigateStorefront('customer-dashboard', { replace: true });
    }
  }, [currentCustomer, currentView]);

  // Ensure ONLY the verified owner Super Admin staff auth doc exists when signed in.
  // NEVER auto-seed products/categories/coupons or auto-migrate localStorage into production Firestore.
  useEffect(() => {
    const isActiveSuperAdmin =
      Boolean(isAdminPortalAuthenticated) &&
      currentStaff?.role === 'super_admin' &&
      currentStaff.isActive !== false &&
      currentStaff.status !== 'suspended' &&
      !currentStaff.isRemoved;

    if (!isActiveSuperAdmin || !firebaseAuthReady || !firebaseAuthUser) return;
    ensureInitialStaffSeeded().catch(() => {});
  }, [isAdminPortalAuthenticated, currentStaff, firebaseAuthReady, firebaseAuthUser]);

  // One-time safe idempotent single-source stock repair when an authorized Admin/Manager loads live products
  const stockSingleSourceRepairRanRef = useRef(false);
  useEffect(() => {
    if (stockSingleSourceRepairRanRef.current) return;
    if (!isAdminPortalAuthenticated || !firebaseAuthReady || !firebaseAuthUser) return;
    if (!productsLoaded || products.length === 0) return;
    if (
      !currentStaff ||
      currentStaff.isActive === false ||
      currentStaff.status === 'suspended' ||
      currentStaff.isRemoved
    ) {
      return;
    }
    stockSingleSourceRepairRanRef.current = true;
    void import('./lib/permissions')
      .then(({ hasPermission }) => {
        if (!hasPermission(currentStaff.role, currentStaff.permissions, 'products.edit')) {
          return;
        }
        const { repairedProducts, changedReports } = runCatalogStockSingleSourceRepair(products, {
          libraryTypes: variantTypes,
        });
        if (changedReports.length > 0) {
          setProducts(repairedProducts);
          writeCachedProducts(repairedProducts);
          Promise.allSettled(
            changedReports.map((r) => saveProductToDB(r.repairedProduct))
          ).catch(() => {});
        }
      })
      .catch(() => {});
  }, [
    isAdminPortalAuthenticated,
    currentStaff,
    firebaseAuthReady,
    firebaseAuthUser,
    productsLoaded,
    products,
    variantTypes,
  ]);

  const handleStaffLogout = () => {
    const leavingStaff = currentStaffRef.current;
    currentStaffRef.current = null;
    clearStaffSession();
    clearAllCachedStaffOrders();
    setOrders([]);
    setOrdersLoaded(false);
    setIsAdminPortalAuthenticated(false);
    setCurrentStaff(null);
    setCurrentRole('customer');
    import('./lib/staffPresenceService')
      .then(({ markStaffOfflineNow }) => markStaffOfflineNow(leavingStaff))
      .catch(() => {})
      .finally(() => {
        signOutStaffAuth().catch(() => {});
      });
    localStorage.removeItem('kenax_current_view');
    localStorage.removeItem('kenax_admin_active_tab');
    clearAdminSessionHistoryTrail('/');
    currentViewRef.current = 'home';
    setCurrentView('home');
  };

  // Product addition by admin
  const handleAddProduct = async (newProduct: Product) => {
    setProducts((prev) => {
      const exists = prev.some((p) => p.id === newProduct.id);
      if (exists) {
        return prev.map((p) => (p.id === newProduct.id ? newProduct : p));
      }
      return [newProduct, ...prev];
    });
    await saveProductToDB(newProduct);
  };

  // Product update by admin
  const handleUpdateProduct = async (updatedProduct: Product) => {
    const freshProduct: Product = {
      ...updatedProduct,
      updatedAt: new Date().toISOString(),
    };
    setProducts((prev) => prev.map((p) => (p.id === freshProduct.id ? freshProduct : p)));
    await saveProductToDB(freshProduct);
  };

  // Product deletion
  const handleDeleteProduct = async (productId: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== productId));
    await deleteProductFromDB(productId);
  };

  // Category handlers for Admin (Cloud Firestore Single Source of Truth)
  const handleAddCategory = async (newCat: Category) => {
    setCategories((prev) => {
      const exists = prev.some((c) => c.id === newCat.id);
      return exists ? prev.map((c) => (c.id === newCat.id ? newCat : c)) : [...prev, newCat];
    });
    await saveCategoryToDB(newCat);
  };

  const handleUpdateCategory = async (updatedCat: Category) => {
    const oldCat = categories.find((c) => c.id === updatedCat.id);
    setCategories((prev) => prev.map((c) => (c.id === updatedCat.id ? updatedCat : c)));
    await saveCategoryToDB(updatedCat);

    // Cascade category name change to products if name changed
    if (oldCat && oldCat.name !== updatedCat.name) {
      setProducts((prev) =>
        prev.map((p) =>
          p.category === oldCat.name ? { ...p, category: updatedCat.name, categorySlug: updatedCat.slug || p.categorySlug } : p
        )
      );
      await Promise.allSettled(
        products
          .filter((p) => p.category === oldCat.name)
          .map((p) =>
            saveProductToDB({ ...p, category: updatedCat.name, categorySlug: updatedCat.slug || p.categorySlug })
          )
      );
    }
  };

  const handleDeleteCategory = async (catId: string) => {
    setCategories((prev) => prev.filter((c) => c.id !== catId));
    await deleteCategoryFromDB(catId);
  };

  const handleReorderCategories = async (newCats: Category[]) => {
    setCategories(newCats);
    for (const c of newCats) {
      await saveCategoryToDB(c);
    }
  };

  // Status updates by admin
  const handleUpdateOrderStatus = async (
    orderId: string,
    status: OrderStatus,
    courier?: string,
    tracking?: string,
    handledByStaff?: { id?: string; name?: string; role?: string },
    adminNotes?: string,
    trackingUrl?: string,
    options?: {
      returnDisposition?: ReturnStockDisposition;
      codCollected?: boolean;
      preservePayment?: boolean;
      timelineEvent?: OrderTimelineEvent;
      extraUpdates?: Partial<Order>;
    }
  ) => {
    const existing = orders.find((o) => o.id === orderId);
    const nowISO = new Date().toISOString();
    const currentTimeline = existing?.timeline || [];
    const updatedTimeline = [...currentTimeline];

    const activeStaffName = handledByStaff?.name || currentStaff?.name || 'Staff Admin';
    const activeStaffRole = handledByStaff?.role || currentStaff?.role || 'Super Admin';
    const activeStaffId = handledByStaff?.id || currentStaff?.id || '';

    const effectiveCourier = courier || existing?.courierName;
    const effectiveTracking = tracking !== undefined ? tracking : existing?.trackingNumber;
    let effectiveTrackingUrl = trackingUrl !== undefined ? trackingUrl : existing?.trackingUrl;

    // Auto-generate standard direct courier tracking link if trackingNumber is present and no custom URL
    if (effectiveTracking && (!effectiveTrackingUrl || effectiveTrackingUrl.trim() === '')) {
      const c = (effectiveCourier || '').toLowerCase();
      if (c.includes('steadfast')) {
        effectiveTrackingUrl = `https://steadfast.com.bd/t/${encodeURIComponent(effectiveTracking)}`;
      } else if (c.includes('pathao')) {
        effectiveTrackingUrl = `https://merchant.pathao.com/tracking?consignment_id=${encodeURIComponent(effectiveTracking)}`;
      } else if (c.includes('redx')) {
        effectiveTrackingUrl = `https://redx.com.bd/track-order?trackingId=${encodeURIComponent(effectiveTracking)}`;
      } else if (c.includes('paperfly')) {
        effectiveTrackingUrl = `https://paperfly.com.bd/tracking?id=${encodeURIComponent(effectiveTracking)}`;
      } else if (c.includes('ecourier')) {
        effectiveTrackingUrl = `https://ecourier.com.bd/tracking?ref=${encodeURIComponent(effectiveTracking)}`;
      }
    }

    if (options?.timelineEvent) {
      updatedTimeline.push(options.timelineEvent);
    } else {
      updatedTimeline.push({
        id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        status,
        eventType: status === 'Returned' ? 'return' : 'status',
        fromStatus: existing?.orderStatus,
        toStatus: status,
        timestamp: nowISO,
        note: `Status updated to ${status}${effectiveCourier ? ` via ${effectiveCourier}` : ''}${effectiveTracking ? ` (Tracking: ${effectiveTracking})` : ''}${adminNotes ? ` | Note: ${adminNotes}` : ''}`,
        updatedBy: activeStaffName,
        staffId: activeStaffId,
        staffRole: activeStaffRole,
      });
    }

    const isConfirming =
      status === 'Confirmed' ||
      (status !== 'Pending' &&
        status !== 'Payment Verification' &&
        status !== 'Cancelled' &&
        status !== 'Rejected' &&
        status !== 'Fake Order' &&
        !existing?.confirmedByStaffName);

    const confirmedByStaffName = isConfirming
      ? existing?.confirmedByStaffName || activeStaffName
      : existing?.confirmedByStaffName;
    const confirmedByStaffId = isConfirming
      ? existing?.confirmedByStaffId || activeStaffId
      : existing?.confirmedByStaffId;
    const confirmedByStaffRole = isConfirming
      ? existing?.confirmedByStaffRole || activeStaffRole
      : existing?.confirmedByStaffRole;
    const confirmedAt = isConfirming
      ? existing?.confirmedAt || nowISO
      : existing?.confirmedAt;

    const isDeliveredOrCompleted = status === 'Delivered' || status === 'Completed';
    const isReturnedStatus = status === 'Returned';

    // R6 + R12 + R13: Fulfilment status and Payment status are independent axes.
    // - On Delivered: ONLY mark Paid if codCollected === true (or explicitly unspecified on legacy Completed path).
    //   If codCollected === false, preserve existing paidAmount/dueAmount/paymentStatus so COD pending stays honest.
    // - On Returned: NEVER wipe paidAmount to 0 so R13 "রিফান্ড বাকি" computes accurately until a refund is recorded.
    let paymentUpdates: Partial<Order> = {};
    if (isDeliveredOrCompleted) {
      if (options?.codCollected === true || (options?.codCollected === undefined && status === 'Completed')) {
        paymentUpdates = {
          paymentStatus: 'Paid',
          paidAmount: existing?.totalAmount || 0,
          dueAmount: 0,
          paymentVerifiedAt: existing?.paymentVerifiedAt || nowISO,
        };
      }
    } else if (isReturnedStatus && !options?.preservePayment) {
      // Preserve paidAmount even when returning without explicit flag so paid returns still flag Refund Pending (R13)
      const existingPaid = Math.max(0, Number(existing?.paidAmount || 0));
      if (existingPaid === 0) {
        paymentUpdates = {
          paymentStatus: 'Unpaid',
          dueAmount: 0,
        };
      }
    }

    // ========================================================
    // N3: IDEMPOTENT ORDER -> STOCK LIFECYCLE AUTOMATION
    // Computed OUTSIDE setProducts() to prevent React StrictMode double-fire,
    // guarded by in-flight lock + persisted stockDeducted / stockLifecycleState.
    // ========================================================
    let stockStatusUpdates: Partial<Order> = {};
    const canRunStockTransition =
      Boolean(existing) && !processingStockOrdersRef.current.has(orderId);

    if (canRunStockTransition && existing) {
      processingStockOrdersRef.current.add(orderId);
      try {
        const [
          { deduplicateOrdersById, getCanonicalOrderBucket, isNonRevenueOrder },
          { getNormalizedOrderItems, matchProductForOrderItem },
          { evaluateOrderStockTransition, triggerLowStockAlertIfCrossed },
        ] = await Promise.all([
          import('./utils/salesAnalytics'),
          import('./utils/inventoryEngine'),
          import('./utils/inventoryLifecycle'),
        ]);

        const reservedByProductBefore = new Map<string, number>();
        for (const o of deduplicateOrdersById(orders)) {
          if (isNonRevenueOrder(o) || getCanonicalOrderBucket(o) === 'delivered') continue;
          for (const item of getNormalizedOrderItems(o)) {
            const matched = matchProductForOrderItem(products, item);
            if (!matched) continue;
            reservedByProductBefore.set(
              matched.id,
              (reservedByProductBefore.get(matched.id) || 0) + item.quantity
            );
          }
        }

        const orderForTransition: Order = options?.extraUpdates
          ? {
              ...existing,
              ...(options.extraUpdates.items ? { items: options.extraUpdates.items } : {}),
              ...(options.extraUpdates.returnReason
                ? { returnReason: options.extraUpdates.returnReason }
                : {}),
            }
          : existing;

        const transition = evaluateOrderStockTransition({
          existingOrder: orderForTransition,
          nextStatus: status,
          products,
          staffId: activeStaffId,
          staffName: activeStaffName,
          staffRole: activeStaffRole,
          nowISO,
          returnDisposition: options?.returnDisposition ?? 'restock',
          reservedByProductBefore,
        });

        stockStatusUpdates = transition.orderStockUpdates;

        if (transition.updatedProducts.length > 0) {
          const updatedMap = new Map(transition.updatedProducts.map((p) => [p.id, p]));
          setProducts((currentProducts) =>
            currentProducts.map((p) => updatedMap.get(p.id) || p)
          );
          for (const updatedProd of transition.updatedProducts) {
            saveProductToDB(updatedProd).catch((e) =>
              console.warn('[Inventory Lifecycle] Sync product stock error:', e)
            );
          }
        }

        if (transition.stockLogsToWrite.length > 0) {
          for (const entry of transition.stockLogsToWrite) {
            logStockAdjustmentToDB(entry).catch((err) =>
              console.warn('[Inventory Lifecycle] Sync stock log error:', err)
            );
          }
        }

        if (transition.lowStockCrossings.length > 0) {
          for (const crossing of transition.lowStockCrossings) {
            triggerLowStockAlertIfCrossed({
              product: crossing.product,
              previousAvailable: crossing.previousAvailable,
              newAvailable: crossing.newAvailable,
              threshold: crossing.threshold,
              actorName: activeStaffName,
              actorRole: activeStaffRole,
              movementType: 'sale_delivery',
            }).catch((err) =>
              console.warn('[Inventory Lifecycle] Low-stock alert hook warning:', err)
            );
          }
        }
      } finally {
        processingStockOrdersRef.current.delete(orderId);
      }
    }

    const updates: Partial<Order> = {
      orderStatus: status,
      status: status as any,
      isFakeOrder: status === 'Fake Order' || status === 'Spam',
      isV2Order: true,
      courierName: effectiveCourier,
      trackingNumber: effectiveTracking,
      trackingUrl: effectiveTrackingUrl,
      adminNotes: adminNotes !== undefined ? adminNotes : existing?.adminNotes,
      timeline: updatedTimeline,
      updatedAt: nowISO,
      handledByStaffId: activeStaffId,
      handledByStaffName: activeStaffName,
      handledByStaffRole: activeStaffRole,
      confirmedByStaffId,
      confirmedByStaffName,
      confirmedByStaffRole,
      confirmedAt,
      ...paymentUpdates,
      ...stockStatusUpdates,
      ...(options?.extraUpdates || {}),
      orderVersion:
        options?.extraUpdates?.orderVersion ?? ((existing?.orderVersion || 0) + 1),
    };

    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, ...updates } : o))
    );
    try {
      await updateOrderInDB(orderId, updates);
    } catch (err: any) {
      if (existing) {
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? existing : o))
        );
      }
      if (err?.name === 'OrderLockedError') {
        window.dispatchEvent(
          new CustomEvent('kenax:order-locked-error', {
            detail: { message: err.message, orderId },
          })
        );
      }
      throw err;
    }

    // Trigger Automated SMS & WhatsApp notification to Customer & Pinned Admin for status change
    if (existing) {
      const updatedOrder: Order = {
        ...existing,
        ...updates,
      };

      // Auto-sync order revenue / COD pending / return-cancel reversal into Accounting Ledger
      import('./lib/accountingService')
        .then(({ syncSingleOrderToAccountingLedger }) =>
          syncSingleOrderToAccountingLedger(updatedOrder, {
            staffName: activeStaffName,
            staffEmail: currentStaff?.email,
            staffRole: activeStaffRole,
          })
        )
        .catch((accErr) => {
          console.warn('[Accounting Ledger Sync Warning]:', accErr);
        });

      // Dispatch Server CAPI Purchase on Order Confirm (deduplicated with exact event_id = order.id)
      if (status === 'Confirmed' && !updatedOrder.isIncompleteOrder) {
        trackOrderConfirmPurchaseCapi(updatedOrder, siteSettings, products).catch((capiErr) => {
          console.warn('[Meta CAPI] Order Confirm Purchase dispatch warning:', capiErr);
        });
      }

      // If marked as Fake Order: Dispatch high-priority alert across WhatsApp, Telegram, and Email
      if (status === 'Fake Order') {
        import('./lib/fakeOrderAlertService')
          .then(({ dispatchFakeOrderAlerts }) =>
            dispatchFakeOrderAlerts({
              order: updatedOrder,
              staff: {
                name: activeStaffName,
                role: activeStaffRole,
                id: activeStaffId,
              },
              note: adminNotes || 'Marked as Fake Order by Staff',
            })
          )
          .catch((err) => {
            console.warn('[Dispatch Fake Order Alerts Error]:', err);
          });
      }

      import('./lib/smsService')
        .then(({ triggerOrderStatusSMS }) => triggerOrderStatusSMS(updatedOrder, status))
        .catch((err) => {
          console.warn('[Order Status SMS Warning]:', err);
        });
      import('./lib/telegramBotService')
        .then(({ triggerTelegramOrderStatusChange }) =>
          triggerTelegramOrderStatusChange({
            order: updatedOrder,
            prevStatus: existing.orderStatus || 'Pending',
            newStatus: status,
            staffUser: activeStaffName
              ? {
                  id: activeStaffId,
                  name: activeStaffName,
                  role: activeStaffRole as any,
                  email: '',
                }
              : null,
            courierName: courier,
            trackingNumber: tracking,
          })
        )
        .catch((tgErr) => {
          console.warn('[Telegram Status Change Warning]:', tgErr);
        });
      import('./lib/whatsappService')
        .then(({ triggerWhatsAppEvent }) =>
          triggerWhatsAppEvent({
            event: status === 'Fake Order' ? ('admin_pinned_fake_order_alert' as any) : 'order_status_changed',
            order: updatedOrder,
            customerPhone: updatedOrder.customerMobile || updatedOrder.deliveryMobile,
            user: {
              name: updatedOrder.customerName || updatedOrder.deliveryName,
              email: updatedOrder.customerEmail || '',
              phone: updatedOrder.customerMobile || updatedOrder.deliveryMobile,
              id: updatedOrder.customerId,
            },
            statusChange: {
              oldStatus: existing.orderStatus,
              newStatus: status,
            },
            staff: {
              name: activeStaffName,
              role: activeStaffRole,
              id: activeStaffId,
            },
          })
        )
        .catch((waErr) => {
          console.warn('[WhatsApp Order Status Event Error]:', waErr);
        });
    }
  };

  // Full order editing by Admin (update items, prices, delivery fee, customer info, COD amount, notes)
  const handleUpdateOrder = async (orderId: string, updates: Partial<Order>) => {
    const existing = orders.find((o) => o.id === orderId);
    const nowISO = new Date().toISOString();
    const finalUpdates: Partial<Order> = {
      ...updates,
      orderVersion: updates.orderVersion ?? ((existing?.orderVersion || 0) + 1),
      updatedAt: nowISO,
    };
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, ...finalUpdates } : o))
    );
    try {
      await updateOrderInDB(orderId, finalUpdates);
    } catch (err: any) {
      if (existing) {
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? existing : o))
        );
      }
      if (err?.name === 'OrderLockedError') {
        window.dispatchEvent(
          new CustomEvent('kenax:order-locked-error', {
            detail: { message: err.message, orderId },
          })
        );
      }
      throw err;
    }
  };

  // Manual order creation by Staff (Admin, Moderator, Manager) or Customer Bot
  const handleAddOrder = async (newOrder: Order): Promise<Order> => {
    const rawStatus = (newOrder.orderStatus || (newOrder as any).status || 'Pending').toString().trim();
    const lower = rawStatus.toLowerCase();
    const normalizedStatus: OrderStatus =
      lower === 'pending'
        ? 'Pending'
        : lower === 'confirmed'
        ? 'Confirmed'
        : lower === 'cancelled'
        ? 'Cancelled'
        : lower === 'delivered'
        ? 'Delivered'
        : ((rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1)) as OrderStatus);

    const isBot = newOrder.orderSource === 'chatbot' || newOrder.orderSource === 'ai_bot';
    const placementNowIso = new Date().toISOString();
    const isInitialActiveOrder =
      !newOrder.isIncompleteOrder &&
      normalizedStatus !== 'Cancelled' &&
      normalizedStatus !== 'Rejected' &&
      normalizedStatus !== 'Returned' &&
      normalizedStatus !== 'Refunded';

    const manualStockDeduction = isInitialActiveOrder
      ? (await import('./utils/inventoryLifecycle')).applyOrderPlacementStockDeduction({
          order: newOrder,
          products,
          staffId: currentStaff?.id || (isBot ? 'kenax-bot' : 'staff-order'),
          staffName: currentStaff?.name || (isBot ? 'KenaX Bot' : 'Admin'),
          staffRole: currentStaff?.role || 'Staff',
          nowISO: placementNowIso,
        })
      : null;

    const sanitizedOrder: Order = {
      ...newOrder,
      orderStatus: normalizedStatus,
      status: normalizedStatus as any,
      isV2Order: true,
      ...(manualStockDeduction && manualStockDeduction.action === 'deduct_on_order'
        ? manualStockDeduction.orderStockUpdates
        : {
            stockLifecycleState:
              newOrder.stockLifecycleState || (isInitialActiveOrder ? 'reserved' : undefined),
          }),
      orderSource: isBot ? 'chatbot' : (newOrder.orderSource || 'website_store'),
      isAiBotOrder: isBot,
      createdByStaffName: isBot
        ? 'Ordered by KenaX Bot'
        : newOrder.createdByStaffName === 'Ordered by KenaX Bot'
        ? undefined
        : newOrder.createdByStaffName,
    };

    const rawId = String(sanitizedOrder.id || '').trim();
    const isRealKbId = /^KB-\d{4,}$/i.test(rawId);
    const isIncId = /^INC-\d{4,}$/i.test(rawId);
    const needsAtomicId =
      !rawId ||
      rawId === 'KB-PENDING' ||
      rawId === 'INC-PENDING' ||
      (!sanitizedOrder.isIncompleteOrder && !isRealKbId) ||
      (sanitizedOrder.isIncompleteOrder && !isIncId);

    const savedOrder = needsAtomicId
      ? await createOrderTransactionallyInDB(
          sanitizedOrder,
          sanitizedOrder.isIncompleteOrder || rawId === 'INC-PENDING' ? 'INC' : 'KB'
        )
      : (await saveOrderToDB(sanitizedOrder), sanitizedOrder);

    if (!savedOrder || !savedOrder.id || savedOrder.id.includes('PENDING')) {
      throw new Error('অর্ডারটি ডাটাবেসে সংরক্ষণ করা যায়নি। পুনরায় চেষ্টা করুন।');
    }

    setOrders((prev) => [savedOrder, ...prev.filter((o) => o.id !== savedOrder.id)]);

    // Immediately deduct ordered variant stock & persist to Firestore
    if (manualStockDeduction && manualStockDeduction.updatedProducts.length > 0) {
      const updatedMap = new Map(manualStockDeduction.updatedProducts.map((p) => [p.id, p]));
      setProducts((prev) => prev.map((p) => updatedMap.get(p.id) || p));
      for (const updatedProd of manualStockDeduction.updatedProducts) {
        const persistPromise = currentStaff
          ? saveProductToDB(updatedProd)
          : updateProductStockInDB(updatedProd);
        persistPromise.catch((err) =>
          console.warn('[Inventory Lifecycle] Manual order stock deduct warning:', err)
        );
      }
      if (currentStaff) {
        for (const logEntry of manualStockDeduction.stockLogsToWrite) {
          logStockAdjustmentToDB({
            ...logEntry,
            orderId: savedOrder.id,
            reason: `অর্ডার প্লেস: #${savedOrder.id} (${Math.abs(logEntry.quantityChanged)}টি পণ্য স্টক থেকে কর্তন)`,
          }).catch((err) => console.warn('[Inventory Lifecycle] Stock log warning:', err));
        }
      }
    }

    // Auto-sync newly created order into Accounting Ledger if already in Confirmed/active stage
    if (
      !savedOrder.isIncompleteOrder &&
      (normalizedStatus === 'Confirmed' ||
        normalizedStatus === 'Processing' ||
        normalizedStatus === 'Shipped' ||
        normalizedStatus === 'Delivered')
    ) {
      import('./lib/accountingService')
        .then(({ syncSingleOrderToAccountingLedger }) =>
          syncSingleOrderToAccountingLedger(savedOrder, {
            staffName: currentStaff?.name || 'Admin',
            staffEmail: currentStaff?.email,
            staffRole: currentStaff?.role || 'admin',
          })
        )
        .catch((accErr) => {
          console.warn('[Accounting New Order Sync Warning]:', accErr);
        });
    }

    if (!savedOrder.isIncompleteOrder && normalizedStatus === 'Confirmed') {
      trackOrderConfirmPurchaseCapi(savedOrder, siteSettings, products).catch((capiErr) => {
        console.warn('[Meta CAPI] Manual Confirmed Order Purchase dispatch warning:', capiErr);
      });
    }

    import('./lib/telegramBotService')
      .then(({ triggerTelegramNewOrder }) => triggerTelegramNewOrder(savedOrder))
      .catch((tgErr) => {
        console.warn('[Telegram Manual Order Alert Warning]:', tgErr);
      });
    import('./lib/whatsappService')
      .then(({ triggerWhatsAppEvent }) =>
        triggerWhatsAppEvent({
          event: 'order_placed',
          order: savedOrder,
          customerPhone: savedOrder.customerMobile || savedOrder.deliveryMobile,
          user: {
            name: savedOrder.customerName || savedOrder.deliveryName,
            email: savedOrder.customerEmail || '',
            phone: savedOrder.customerMobile || savedOrder.deliveryMobile,
            id: savedOrder.customerId,
          },
        })
      )
      .catch((waErr) => {
        console.warn('[WhatsApp Manual Order Alert Error]:', waErr);
      });
    return savedOrder;
  };

  const handleNavigateToStoreFromAdmin = () => {
    // Keep the 3-day staff session valid when switching between the storefront and /admin;
    // only manual Logout or the 3-day expiry clears the session.
    if (currentStaff) {
      const adminCustomerProfile: CustomerRecord = {
        id: `staff-cust-${currentStaff.id}`,
        name: currentStaff.name,
        email: currentStaff.email,
        mobile: currentStaff.phone || '01700000000',
        totalOrders: orders.filter(
          (o) => o.customerId === `staff-cust-${currentStaff.id}` || o.customerEmail === currentStaff.email
        ).length,
        totalSpent: 0,
        isBlocked: false,
        status: 'active',
        registeredAt: currentStaff.createdAt,
        createdAt: currentStaff.createdAt,
      };
      setCurrentCustomer(adminCustomerProfile);
      localStorage.setItem('kenax_current_customer', JSON.stringify(adminCustomerProfile));
      localStorage.setItem(getEnvStorageKey('kenax_current_customer'), JSON.stringify(adminCustomerProfile));
    }
    localStorage.setItem('kenax_current_view', 'home');
    setAdminStorefrontLandingPageId(null);
    navigateStorefront('home', { replace: true });
  };

  const handleOpenLandingPageInStore = (page: LandingPageRecord) => {
    if (!page || !page.slug) return;
    if (currentStaff) {
      const adminCustomerProfile: CustomerRecord = {
        id: `staff-cust-${currentStaff.id}`,
        name: currentStaff.name,
        email: currentStaff.email,
        mobile: currentStaff.phone || '01700000000',
        totalOrders: orders.filter(
          (o) => o.customerId === `staff-cust-${currentStaff.id}` || o.customerEmail === currentStaff.email
        ).length,
        totalSpent: 0,
        isBlocked: false,
        status: 'active',
        registeredAt: currentStaff.createdAt,
        createdAt: currentStaff.createdAt,
      };
      setCurrentCustomer(adminCustomerProfile);
      localStorage.setItem('kenax_current_customer', JSON.stringify(adminCustomerProfile));
      localStorage.setItem(getEnvStorageKey('kenax_current_customer'), JSON.stringify(adminCustomerProfile));
    }

    handleLandingPageSaved(page);
    setAdminStorefrontLandingPageId(page.status === 'active' ? null : page.id);
    const effectiveProduct = resolveLandingPageEffectiveProduct(page, productsRef.current);
    setActiveLandingPageSlug(page.slug);
    activeLandingPageSlugRef.current = page.slug;
    if (effectiveProduct) {
      setSelectedProductForDetail(effectiveProduct);
    }

    const nextLpUrl = buildStorefrontUrl(window.location.href, 'landing-page', {
      lpSlug: page.slug,
    });
    pushNavHistory(nextLpUrl, {
      routeKey: 'landing-page',
      snapshotBeforeLeave: captureLeavingSnapshot(),
    });
    currentViewRef.current = 'landing-page';
    setCurrentView('landing-page');
    safeSetLocalStorage('kenax_current_view', 'landing-page');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const isAdminView =
    currentView === 'admin-dashboard' ||
    currentView === 'moderator-dashboard' ||
    currentView === 'admin';

  const isStaff =
    Boolean(currentStaff) &&
    ['super_admin', 'admin', 'manager', 'moderator'].includes(currentStaff.role);

  const adminGateState = resolveAdminGateState({
    isAdminView,
    isAuthHydrating: !firebaseAuthReady,
    isStaff,
    isAdminPortalAuthenticated,
  });

  if (adminGateState === 'loading') {
    return (
      <div data-testid="admin-auth-loading">
        <AdminShellSkeleton />
      </div>
    );
  }

  if (adminGateState === 'login') {
    return (
      <div className="min-h-screen bg-[#FAF6F0] text-stone-900 flex flex-col items-center justify-center p-4">
        <React.Suspense fallback={<div className="min-h-screen bg-[#FAF6F0]" />}>
          <AdminLoginModal
            isOpen={true}
            onClose={handleNavigateToStoreFromAdmin}
            onLoginSuccess={(staff) => {
              const safeStaff = stripStaffSecrets(staff);
              currentStaffRef.current = safeStaff;
              setCurrentStaff(safeStaff);
              setCurrentRole(safeStaff.role);
              setIsAdminPortalAuthenticated(true);
              saveStaffSession(safeStaff, { preserveExpiry: true });
              const cachedStaffOrders = readCachedStaffOrders(`${safeStaff.id}:${safeStaff.role}`);
              if (cachedStaffOrders) {
                setOrders(cachedStaffOrders);
                setOrdersLoaded(true);
              } else {
                setOrders([]);
                setOrdersLoaded(false);
              }
              setIsAdminLoginOpen(false);
              let destUrl = '/admin';
              try {
                const intendedTab = parseAdminTabFromLocation(window.location.pathname, window.location.search);
                if (intendedTab) {
                  setAdminInitialTab(intendedTab);
                  destUrl = buildAdminUrlWithDestination(window.location.href, { tab: intendedTab });
                }
              } catch {}
              replaceNavHistory(destUrl, { routeKey: 'admin-dashboard', newNavId: true });
              currentViewRef.current = 'admin-dashboard';
              setCurrentView('admin-dashboard');
            }}
            staffList={staffList}
          />
        </React.Suspense>
      </div>
    );
  }

  if (adminGateState === 'portal') {

    return (
      <React.Suspense fallback={<AdminShellSkeleton />}>
        <AdminPortal
          products={products}
          orders={orders}
          settings={siteSettings}
          categories={categories}
          landingPages={landingPages}
          onLandingPageSaved={handleLandingPageSaved}
          onLandingPageDeleted={handleLandingPageDeleted}
          onOpenLandingPageInStore={handleOpenLandingPageInStore}
          variantTypes={variantTypes}
          onSaveVariantType={handleSaveVariantType}
          onDeleteVariantType={handleDeleteVariantType}
          onAddCategory={handleAddCategory}
          onUpdateCategory={handleUpdateCategory}
          onDeleteCategory={handleDeleteCategory}
          onReorderCategories={handleReorderCategories}
          cartActivities={cartActivities}
          onUpdateCartActivityStatus={async (cartId, status) => {
            await updateCartActivityStatusInDB(cartId, status);
            setCartActivities((prev) =>
              prev.map((c) => (c.id === cartId ? { ...c, status, updatedAt: new Date().toISOString() } : c))
            );
          }}
          onRefreshCartActivities={async () => {
            const fresh = await getCartActivitiesFromDB();
            if (fresh) setCartActivities(fresh);
          }}
          onUpdateProduct={handleUpdateProduct}
          onAddProduct={handleAddProduct}
          onDeleteProduct={handleDeleteProduct}
          onUpdateOrderStatus={handleUpdateOrderStatus}
          onUpdateOrder={handleUpdateOrder}
          onAddOrder={handleAddOrder}
          onUpdateSettings={handleUpdateSettings}
          currentRole={currentStaff?.role || currentRole}
          currentStaff={currentStaff}
          onNavigateToStore={handleNavigateToStoreFromAdmin}
          onPreviewTemplate={(templateId, draftConfig) =>
            setTemplatePreviewState({ templateId, draftConfig })
          }
          onLogout={handleStaffLogout}
          initialTab={adminInitialTab}
          initialSettingsSubTab={adminInitialSettingsSubTab}
          staffList={staffList}
          onUpdateStaffList={(newList) => {
            const sanitized = newList.map(stripStaffSecrets);
            setStaffList(sanitized);
            if (currentStaff) {
              const matched = sanitized.find(
                (s) => s.id === currentStaff.id || (s.email && currentStaff.email && s.email.toLowerCase() === currentStaff.email.toLowerCase())
              );
              if (matched) {
                setCurrentStaff(matched);
                saveStaffSession(matched, { preserveExpiry: true });
              }
            }
          }}
          onUpdateCurrentStaff={(updated) => {
            const safeUpdated = stripStaffSecrets(updated);
            setCurrentStaff(safeUpdated);
            saveStaffSession(safeUpdated, { preserveExpiry: true });
          }}
          ordersLoaded={ordersLoaded}
          productsLoaded={productsLoaded}
        />
        {templatePreviewState && (
          <StorefrontTemplatePreviewOverlay
            templateId={templatePreviewState.templateId}
            draftConfig={templatePreviewState.draftConfig}
            siteSettings={siteSettings}
            products={publishedProducts}
            categories={categories}
            reviews={storeReviews}
            onClose={() => setTemplatePreviewState(null)}
          />
        )}
      </React.Suspense>
    );
  }

  const maintenanceRuntime = evaluateMaintenanceRuntime(siteSettings.maintenanceMode);
  const maintenanceConfig = migrateMaintenanceSettings(siteSettings.maintenanceMode).after;
  const isMaintenanceActive = maintenanceRuntime.isActive;
  const isFullMaintenanceBlock = maintenanceRuntime.isFullBlock;
  const isOrderOnlyMaintenanceBlock = maintenanceRuntime.isOrderOnlyBlock;
  const preAnnouncementScheduleKey = `${maintenanceConfig.scheduleStart || ''}_${maintenanceConfig.scheduleEnd || ''}`;
  const showPreAnnouncementBanner =
    maintenanceRuntime.isPreAnnouncementActive &&
    Boolean(maintenanceRuntime.preAnnouncementTextBn) &&
    dismissedPreAnnouncementKey !== preAnnouncementScheduleKey;

  const isStaffUser = Boolean(
    currentStaff ||
    (currentRole && ['super_admin', 'admin', 'manager', 'moderator'].includes(currentRole))
  );

  // If full maintenance mode is active for a public visitor, render the calm customer maintenance screen exclusively
  // (ensuring checkout and storefront routes are unreachable in full mode, while admin-dashboard is already returned above and never blocked)
  if (isFullMaintenanceBlock && !isStaffUser) {
    return (
      <div className="storefront-root min-h-screen bg-[#FAF6F0] text-[#1B1B1B] flex flex-col sf-sans selection:bg-[#0F766E] selection:text-white">
        <React.Suspense fallback={<div className="min-h-screen bg-[#FAF6F0]" />}>
          <MaintenanceModal
            siteSettings={siteSettings}
            onOpenAdminLogin={() => setIsAdminLoginOpen(true)}
            onUpdateSettings={handleUpdateSettings}
          />
          {isAdminLoginOpen && (
            <AdminLoginModal
              isOpen={isAdminLoginOpen}
              onClose={() => setIsAdminLoginOpen(false)}
              staffList={staffList}
              onLoginSuccess={(loggedInStaff) => {
                const safeStaff = stripStaffSecrets(loggedInStaff);
                currentStaffRef.current = safeStaff;
                setCurrentStaff(safeStaff);
                setCurrentRole(safeStaff.role);
                setIsAdminPortalAuthenticated(true);
                saveStaffSession(safeStaff);
                setIsAdminLoginOpen(false);
                replaceNavHistory('/admin', { routeKey: 'admin-dashboard', newNavId: true });
                currentViewRef.current = 'admin-dashboard';
                setCurrentView('admin-dashboard');
                safeSetLocalStorage('kenax_current_view', 'admin-dashboard');
              }}
            />
          )}
        </React.Suspense>
      </div>
    );
  }

  const activeStorefrontTemplateId = resolveActiveTemplateId(siteSettings);
  const isSoftvallyTemplate = activeStorefrontTemplateId === 'softvally';
  const activeTemplateConfig = resolveSingleTemplateConfig(
    siteSettings,
    activeStorefrontTemplateId
  );
  const effectiveStorefrontSettings = applyTemplateConfigToSettings(
    siteSettings,
    activeStorefrontTemplateId,
    activeTemplateConfig
  );
  const templateScopedCss = buildTemplateScopedCss(
    activeStorefrontTemplateId,
    activeTemplateConfig
  );
  const showTemplateBottomNav = activeTemplateConfig.widgets?.showMobileBottomNav ?? true;
  const showTemplateChatButton = activeTemplateConfig.widgets?.showChatButton ?? true;

  return (
    <ProductReviewStatsContext.Provider value={reviewStatsByProductId}>
      <ProductCardDesignContext.Provider value={productCardDesignConfig}>
      <div
        data-storefront-template={activeStorefrontTemplateId}
        className={`storefront-root kx-storefront-root min-h-screen flex flex-col sf-sans ${
          isSoftvallyTemplate
            ? 'bg-[#FFF7F9] text-[#2E1E26] selection:bg-[var(--sv-accent,#BE3E6D)] selection:text-white'
            : 'bg-[#FAF6F0] text-[#1B1B1B] selection:bg-[#0E6B5C] selection:text-white'
        }`}
      >
      {!isSoftvallyTemplate && storefrontBrandCss && (
        <style data-testid="storefront-brand-colors">{storefrontBrandCss}</style>
      )}
      {templateScopedCss && (
        <style data-testid="template-edit-theme-vars">{templateScopedCss}</style>
      )}
      {/* Active Maintenance Mode Banner for Logged-in Staff */}
      {isMaintenanceActive && isStaffUser && (
        <div
          data-testid="staff-maintenance-active-banner"
          className="bg-[#FFF9EC] text-[#1B1B1B] px-3 py-2 text-[11px] sm:text-xs font-semibold flex flex-col sm:flex-row items-center justify-between gap-1.5 relative z-50 border-b border-[#F2A007]/40"
        >
          <div className="flex items-center gap-2 text-center sm:text-left">
            <span className="w-2 h-2 rounded-full bg-[#F2A007] shrink-0" />
            <span className="leading-tight">
              <strong>মেইনটেনেন্স চালু আছে ({maintenanceRuntime.mode === 'order_only' ? 'শুধু অর্ডার বন্ধ' : 'পূর্ণ বন্ধ'}):</strong> সাধারণ কাস্টমাররা মেইনটেনেন্স বার্তা দেখছেন।
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setAdminInitialTab('system-maintenance');
              pushNavHistory('/admin?tab=system-maintenance', {
                routeKey: 'admin-dashboard',
                snapshotBeforeLeave: captureLeavingSnapshot(),
              });
              currentViewRef.current = 'admin-dashboard';
              setCurrentView('admin-dashboard');
            }}
            className="px-3 py-1 rounded-xl bg-[#0F766E] text-white hover:bg-[#0D655E] text-[11px] font-semibold cursor-pointer shrink-0 transition-colors"
          >
            সিস্টেম মেইনটেনেন্স দেখুন
          </button>
        </div>
      )}

      {/* AA4. Pre-Announcement Slim Banner when a future maintenance window is scheduled */}
      {showPreAnnouncementBanner && (
        <div
          data-testid="storefront-maintenance-pre-announcement"
          className="bg-[#FFF9EC] text-[#1B1B1B] px-3 sm:px-6 py-2 text-xs font-medium flex items-center justify-between gap-3 border-b border-[#F2A007]/35 relative z-40"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-[#F2A007] shrink-0" />
            <span className="truncate sm:whitespace-normal">
              {maintenanceRuntime.preAnnouncementTextBn}
            </span>
          </div>
          <button
            type="button"
            data-testid="dismiss-maintenance-pre-announcement"
            onClick={() => {
              setDismissedPreAnnouncementKey(preAnnouncementScheduleKey);
              try {
                sessionStorage.setItem('kenax_maint_pre_dismissed', preAnnouncementScheduleKey);
              } catch {}
            }}
            className="text-[11px] font-semibold text-[#5C5A57] hover:text-[#1B1B1B] px-2 py-0.5 rounded-lg hover:bg-black/5 shrink-0 cursor-pointer"
          >
            বন্ধ করুন ✕
          </button>
        </div>
      )}

      {/* §2. Order-Only Mode ("শুধু অর্ডার বন্ধ") Slim Notice Bar on Every Storefront Page */}
      {isOrderOnlyMaintenanceBlock && (
        <div
          data-testid="storefront-order-only-maintenance-bar"
          className="bg-[#FFF9EC] text-[#1B1B1B] px-3 sm:px-6 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-3 border-b border-[#F2A007]/45 relative z-40"
        >
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-md bg-[#F2A007]/20 text-[#9A3412] font-bold text-[11px] shrink-0">
              শুধু অর্ডার বন্ধ
            </span>
            <span className="font-bold text-[#1B1B1B]">
              {maintenanceConfig.title}:
            </span>
            <span className="text-[#4B5563]">
              {maintenanceConfig.message}
            </span>
          </div>
        </div>
      )}

      {/* 1. Main Header (hidden on distraction-free Dedicated Landing Pages & Order Form Webview) */}
      {currentView !== 'landing-page' && currentView !== 'lp' && currentView !== 'order-form' && (
        isSoftvallyTemplate ? (
          <React.Suspense fallback={<div className="h-24 bg-[#FFFBFD] border-b border-[#F1E2E7]" />}>
            <SoftvallyHeader
              cartCount={cart.reduce((sum, item) => sum + item.quantity, 0)}
              wishlistCount={wishlist.length}
              currentView={currentView}
              currentCustomer={currentCustomer}
              currentStaff={currentStaff}
              customLogoUrl={siteSettings.customLogo}
              siteName={effectiveStorefrontSettings.siteName}
              siteSettings={effectiveStorefrontSettings}
              templateConfig={activeTemplateConfig}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              products={publishedProducts}
              categories={categories}
              onNavigate={handleNavigate}
              onOpenCart={() => setIsCartOpen(true)}
              onOpenWishlist={() => handleNavigate('customer-dashboard', 'wishlist')}
              onOpenCustomerAuth={handleOpenCustomerAuth}
              onCustomerLogout={handleCustomerLogout}
              onStaffLogout={handleStaffLogout}
              onOpenProductDetail={(prod) => handleOpenProductDetail(prod)}
              onSelectCategory={handleSelectCategory}
            />
          </React.Suspense>
        ) : (
        <Header
          cartCount={cart.reduce((sum, item) => sum + item.quantity, 0)}
          wishlistCount={wishlist.length}
          currentRole={currentRole}
          currentView={currentView}
          currentCustomer={currentCustomer}
          onOpenCustomerAuth={handleOpenCustomerAuth}
          onCustomerLogout={handleCustomerLogout}
          currentStaff={currentStaff}
          onStaffLogout={handleStaffLogout}
          onNavigate={handleNavigate}
          onOpenCart={() => setIsCartOpen(true)}
          onOpenWishlist={() => {
            handleNavigate('customer-dashboard', 'wishlist');
          }}
          onOpenAIAssistant={() => setIsAIAssistantOpen(true)}
          onRoleChange={setCurrentRole}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          selectedCategory={selectedCategory}
          onSelectCategory={handleSelectCategory}
          categories={categories}
          products={publishedProducts}
          onOpenProductDetail={(prod) => handleOpenProductDetail(prod)}
          onAddToCart={(prod, qty) => handleAddToCart(prod, qty)}
          onBuyNow={(prod, qty) => handleBuyNow(prod, qty)}
          customLogoUrl={effectiveStorefrontSettings.customLogo}
          siteName={effectiveStorefrontSettings.siteName}
          siteSettings={effectiveStorefrontSettings}
        />
        )
      )}

      {/* 2. Main Body Content Based on Active View */}
      <main className="flex-1">
        <div key={currentView} className="w-full kenax-view-fade">
            <React.Suspense fallback={<StorefrontRouteSkeleton view={currentView} />}>
            {/* VIEW: Home — strictly driven by active storefront template */}
        {currentView === 'home' && isSoftvallyTemplate && (
          <SoftvallyHome
            siteSettings={effectiveStorefrontSettings}
            templateConfig={activeTemplateConfig}
            products={publishedProducts}
            categories={categories}
            reviews={storeReviews}
            wishlist={wishlist}
            isLoading={!productsLoaded}
            onNavigate={(view) => handleNavigate(view as any)}
            onSelectCategory={(cat) => {
              handleSelectCategory(cat, 'All', 'All');
            }}
            onOpenProductDetail={handleOpenProductDetail}
            onAddToCart={handleAddToCart}
            onBuyNow={handleBuyNow}
            onToggleWishlist={handleToggleWishlist}
          />
        )}
        {currentView === 'home' && !isSoftvallyTemplate && (() => {
          const homeBlocks = resolvePageBlocks('home', siteSettings).filter(
            (b) => b.enabled !== false
          );
          const unifiedTrustOn = resolveUnifiedTrustStripEnabled(siteSettings);
          const firstHeroIdx = homeBlocks.findIndex((b) => b.type === 'hero_slider');

          return (
            <div className="space-y-6 md:space-y-12 pb-12">
              {homeBlocks.map((block, idx) => (
                <StorefrontContentBlock
                  key={block.id}
                  block={block}
                  siteSettings={effectiveStorefrontSettings}
                  products={publishedProducts}
                  categories={categories}
                  orders={orders}
                  coupons={[]}
                  wishlist={wishlist}
                  reviewStatsByProductId={reviewStatsByProductId}
                  currentRole={currentRole}
                  isLoggedIn={Boolean(currentCustomer)}
                  selectedCategory={selectedCategory}
                  onSelectCategory={(cat) => {
                    handleSelectCategory(cat);
                    handleNavigate('shop');
                  }}
                  onNavigate={(view) => handleNavigate(view as any)}
                  onOpenProductDetail={handleOpenProductDetail}
                  onAddToCart={handleAddToCart}
                  onBuyNow={handleBuyNow}
                  onToggleWishlist={handleToggleWishlist}
                  onOpenCustomerAuth={() => handleOpenCustomerAuth('login')}
                  onViewAllCollection={handleOpenHomeCollectionInShop}
                  onViewAllSliderSection={handleOpenProductSliderViewAll}
                  onCopyCoupon={(code) => handleApplyCoupon(code, true)}
                  onRecordSlideMetric={handleRecordHeroSlideMetric}
                  suppressNativeTopOfferBar={idx <= 1}
                  showTrustBadgesOnHero={unifiedTrustOn && idx === firstHeroIdx}
                />
              ))}
            </div>
          );
        })()}

        {/* VIEW: Shop / Catalog */}
        {currentView === 'shop' && (
          <ShopCatalogView
            products={publishedProducts}
            publishedProducts={publishedProducts}
            categories={categories}
            variantTypes={variantTypes}
            selectedCategory={selectedCategory}
            selectedSubcategory={selectedSubcategory}
            selectedSubSubcategory={selectedSubSubcategory}
            searchQuery={searchQuery}
            sortBy={sortBy}
            onChangeSortBy={(nextSort) => setSortBy(nextSort)}
            filterState={shopFilterState}
            onChangeFilterState={(nextFilter) => setShopFilterState(nextFilter)}
            onClearAllFilters={() => {
              setSearchQuery('');
              setShopPriceRange('all');
              setShopSelectedSize('All');
              setShopSelectedColor('All');
              setShopInStockOnly(false);
              setShopFilterState({
                minPrice: null,
                maxPrice: null,
                selectedSizes: [],
                selectedColors: [],
                inStockOnly: false,
                discountedOnly: false,
                collection: null,
              });
              handleSelectCategory('All', 'All', 'All');
            }}
            onSelectCategory={handleSelectCategory}
            onSelectSubcategory={handleSelectSubcategory}
            onSelectSubSubcategory={handleSelectSubSubcategory}
            onNavigateHome={() => handleNavigate('home')}
            onAddToCart={handleAddToCart}
            onBuyNow={handleBuyNow}
            onQuickView={handleOpenProductDetail}
            onToggleWishlist={handleToggleWishlist}
            wishlist={wishlist}
            currentRole={currentRole}
            currentCustomer={currentCustomer}
            onOpenCustomerAuth={() => handleOpenCustomerAuth('login')}
            homeSliderSections={siteSettings.homeSliderSections}
            reviewStatsByProductId={reviewStatsByProductId}
            lowStockThreshold={siteSettings.lowStockThreshold ?? 5}
            isLoading={!productsLoaded}
          />
        )}

        {/* VIEW: Admin Tag Collection View (Flash Sale, New Arrivals, Deals, Custom Admin Tags) */}
        {(currentView.startsWith('tag:') || currentView.startsWith('tag-') || currentView === 'tag-view') && (
          <TagProductsView
            tag={selectedTag}
            allProducts={publishedProducts}
            onAddToCart={(p, qty) => handleAddToCart(p, qty)}
            onBuyNow={(p, qty) => handleBuyNow(p, qty)}
            onQuickView={(p) => handleOpenProductDetail(p)}
            onToggleWishlist={handleToggleWishlist}
            wishlist={wishlist}
            currentRole={currentRole}
            isLoggedIn={Boolean(currentCustomer)}
            onOpenCustomerAuth={() => handleOpenCustomerAuth('login')}
            onNavigate={handleNavigate}
            siteSettings={siteSettings}
            onUpdateSettings={handleUpdateSettings}
            isLoading={!productsLoaded}
          />
        )}

        {/* VIEW: Dedicated Landing Page (/lp/<slug> & legacy ?lp=<id|slug>) */}
        {(currentView === 'landing-page' || currentView === 'lp') && (() => {
          const urlSlug = (() => {
            try {
              const extracted = extractLandingPageRouteParam(
                window.location.pathname,
                window.location.search
              ).slug;
              return (extracted || activeLandingPageSlug || '').trim();
            } catch {
              return activeLandingPageSlug;
            }
          })();
          const lpResolution = resolveLandingPageRoute(urlSlug, landingPages, storefrontProducts);
          if (!landingPagesLoaded || (lpResolution.kind === 'not_found' && !productsLoaded)) {
            return <LandingPageSkeleton />;
          }
          if (lpResolution.kind === 'active') {
            return (
              <ErrorBoundary
                fallback={
                  <div className="min-h-[60vh] flex items-center justify-center p-6">
                    <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
                      <h2 className="text-xl font-bold text-slate-900 mb-2">{LANDING_PAGE_UNAVAILABLE_MESSAGE_BN}</h2>
                      <p className="text-sm text-slate-600 mb-6">
                        দুঃখিত, এই অফার পেজটি লোড করা যায়নি। আমাদের হোম পেজ থেকে সব পণ্য দেখতে পারেন।
                      </p>
                      <button
                        type="button"
                        onClick={() => handleNavigate('home')}
                        className="px-6 py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm cursor-pointer"
                      >
                        হোম পেজে ফিরুন
                      </button>
                    </div>
                  </div>
                }
              >
                <ProductLandingPageView
                  landingPage={lpResolution.page}
                  product={lpResolution.product}
                  allProducts={publishedProducts}
                  variantTypes={variantTypes}
                  siteSettings={siteSettings}
                  onSelectProduct={(p) => handleOpenProductDetail(p)}
                  onAddToCart={(p, qty, variant, customImg, variantMeta) =>
                    handleAddToCart(p, qty, variant, customImg, variantMeta)
                  }
                  onBuyNow={(p, qty, variant, customImg, variantMeta) =>
                    handleBuyNow(p, qty, variant, customImg, 'landing_page', variantMeta)
                  }
                  onOrderPlaced={handleOrderPlaced}
                  onBackToStore={() => handleNavigate('home')}
                  onOpenPolicy={(slug) => handleOpenPolicy(slug)}
                />
              </ErrorBoundary>
            );
          }
          if (
            lpResolution.kind === 'unavailable' &&
            isStaff &&
            adminStorefrontLandingPageId === lpResolution.page.id
          ) {
            const adminPreviewProduct = resolveLandingPageEffectiveProduct(
              lpResolution.page,
              storefrontProducts
            );
            if (adminPreviewProduct) {
              return (
                <div>
                  <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5">
                    <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-amber-900">
                        এই ল্যান্ডিং পেজটি এখনো {lpResolution.page.status === 'draft' ? 'খসড়া' : 'বন্ধ'} অবস্থায় আছে — পাবলিশ (চালু) করলে স্টোরের কাস্টমাররা দেখতে পারবে।
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAdminStorefrontLandingPageId(null);
                          setAdminInitialTab('landing-pages');
                          navigateStorefront('admin-dashboard');
                        }}
                        className="h-8 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold cursor-pointer shrink-0"
                      >
                        অ্যাডমিনে ফিরুন
                      </button>
                    </div>
                  </div>
                  <ProductLandingPageView
                    landingPage={lpResolution.page}
                    product={adminPreviewProduct}
                    allProducts={publishedProducts}
                    variantTypes={variantTypes}
                    siteSettings={siteSettings}
                    isPreviewMode
                    onSelectProduct={(p) => handleOpenProductDetail(p)}
                    onBackToStore={() => {
                      setAdminStorefrontLandingPageId(null);
                      setAdminInitialTab('landing-pages');
                      navigateStorefront('admin-dashboard');
                    }}
                    onOpenPolicy={(slug) => handleOpenPolicy(slug)}
                  />
                </div>
              );
            }
          }
          return (
            <ErrorBoundary
              fallback={
                <div className="min-h-[60vh] flex items-center justify-center p-6">
                  <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
                    <h2 className="text-xl font-bold text-slate-900 mb-2">{LANDING_PAGE_UNAVAILABLE_MESSAGE_BN}</h2>
                    <button
                      type="button"
                      onClick={() => handleNavigate('home')}
                      className="mt-4 px-6 py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm cursor-pointer"
                    >
                      হোম পেজে ফিরুন
                    </button>
                  </div>
                </div>
              }
            >
              <ProductLandingPageView
                product={null}
                allProducts={publishedProducts}
                variantTypes={variantTypes}
                siteSettings={siteSettings}
                unavailableState={{
                  reasonBn:
                    lpResolution.kind === 'unavailable'
                      ? lpResolution.reasonBn
                      : LANDING_PAGE_UNAVAILABLE_MESSAGE_BN,
                  linkedStoreProduct:
                    lpResolution.kind === 'unavailable'
                      ? lpResolution.linkedStoreProduct
                      : null,
                }}
                onSelectProduct={(p) => handleOpenProductDetail(p, true)}
                onBackToStore={() => handleNavigate('home')}
                onOpenPolicy={(slug) => handleOpenPolicy(slug)}
              />
            </ErrorBoundary>
          );
        })()}

        {/* VIEW: Dedicated Product Page — NEVER fall back to publishedProducts[0] on invalid/missing product IDs */}
        {currentView === 'product' && (() => {
          const urlProdId = (() => {
            try {
              const p = new URLSearchParams(window.location.search);
              return (p.get('product') || p.get('p') || p.get('id') || '').trim();
            } catch {
              return '';
            }
          })();

          let resolvedProduct: Product | null = null;
          if (urlProdId) {
            const lower = urlProdId.toLowerCase();
            resolvedProduct =
              publishedProducts.find(
                (p) =>
                  p.id === urlProdId ||
                  p.id.toLowerCase() === lower ||
                  (p.slug && p.slug.toLowerCase() === lower) ||
                  (p.sku && p.sku.toLowerCase() === lower)
              ) || null;
          } else if (selectedProductForDetail && isProductPublished(selectedProductForDetail)) {
            resolvedProduct = selectedProductForDetail;
          }

          if (resolvedProduct && !landingPagesLoaded) {
            return <ProductPageSkeleton />;
          }

          if (resolvedProduct) {
            const boundActiveLp = findActiveLandingPageForProduct(resolvedProduct.id, landingPages);
            if (boundActiveLp) {
              const effectiveLpProduct =
                resolveLandingPageEffectiveProduct(boundActiveLp, storefrontProducts) || resolvedProduct;
              return (
                <ProductLandingPageView
                  landingPage={boundActiveLp}
                  product={effectiveLpProduct}
                  allProducts={publishedProducts}
                  variantTypes={variantTypes}
                  siteSettings={siteSettings}
                  onSelectProduct={(p) => handleOpenProductDetail(p)}
                  onAddToCart={(p, qty, variant, customImg, variantMeta) =>
                    handleAddToCart(p, qty, variant, customImg, variantMeta)
                  }
                  onBuyNow={(p, qty, variant, customImg, variantMeta) =>
                    handleBuyNow(p, qty, variant, customImg, 'landing_page', variantMeta)
                  }
                  onOrderPlaced={handleOrderPlaced}
                  onBackToStore={() => handleNavigate('home')}
                  onOpenPolicy={(slug) => handleOpenPolicy(slug)}
                />
              );
            }
            return (
              <ProductPageView
                product={resolvedProduct}
                allProducts={publishedProducts}
                categories={categories}
                coupons={[]}
                variantTypes={variantTypes}
                onSelectProduct={(p) => handleOpenProductDetail(p)}
                onAddToCart={(p, qty, variant, customImg, variantMeta) => handleAddToCart(p, qty, variant, customImg, variantMeta)}
                onBuyNow={(p, qty, variant, customImg, variantMeta) => handleBuyNow(p, qty, variant, customImg, 'manual', variantMeta)}
                onToggleWishlist={handleToggleWishlist}
                isWishlisted={wishlist.some((w) => w.id === resolvedProduct!.id)}
                wishlist={wishlist}
                currentRole={currentRole}
                isLoggedIn={Boolean(currentCustomer)}
                onOpenCustomerAuth={() => handleOpenCustomerAuth('login')}
                onNavigate={handleNavigate}
                onSelectCategory={(cat, subcat) => {
                  handleSelectCategory(cat, subcat || 'All');
                }}
                onCopyCoupon={(code) => handleApplyCoupon(code, true)}
                insideDhakaFee={siteSettings.insideDhakaDeliveryFee}
                outsideDhakaFee={siteSettings.outsideDhakaDeliveryFee}
                orders={orders}
                currentCustomer={currentCustomer}
                onBack={handleBackFromProduct}
                previousItem={productNavHistory.length > 0 ? productNavHistory[productNavHistory.length - 1] : null}
                siteSettings={siteSettings}
              />
            );
          }

          if (!productsLoaded) {
            return <ProductPageSkeleton />;
          }

          return (
            <div className="min-h-[55vh] flex items-center justify-center px-4 py-16">
              <div className="max-w-md w-full bg-white rounded-2xl border border-[#EDE7DD] p-8 text-center shadow-sm">
                <h1 className="text-xl font-bold text-[#1B1B1B] mb-2">পণ্যটি পাওয়া যায়নি</h1>
                <p className="text-sm text-[#5C5A57] mb-6">
                  দুঃখিত, আপনি যে পণ্যটি খুঁজছেন তা এখন স্টকে নেই বা সরিয়ে ফেলা হয়েছে।
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleNavigate('shop')}
                    className="px-5 py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    শপে ফিরুন
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigate('home')}
                    className="px-5 py-2.5 rounded-xl border border-[#EDE7DD] bg-white hover:bg-[#FAF6F0] text-[#1B1B1B] text-sm font-semibold transition-colors cursor-pointer"
                  >
                    হোম পেজ
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* VIEW: Messenger Webview Order Form */}
        {currentView === 'order-form' && (
          <MessengerOrderFormPage
            products={publishedProducts}
            productsLoaded={productsLoaded}
            coupons={readActiveCouponList()}
            siteSettings={siteSettings}
            paymentGateways={siteSettings.paymentGateways || []}
            onAddOrder={handleAddOrder}
            onNavigateHome={() => handleNavigate('shop')}
            onTrackOrder={(orderId) => {
              const found = orders.find((o) => o.id === orderId);
              if (found) setSelectedTrackOrder(found);
              handleNavigate('track');
            }}
          />
        )}

        {/* VIEW: Track Order */}
        {(currentView === 'track' || currentView === 'track-order') && (
          <TrackOrderView
            orders={orders}
            initialOrder={selectedTrackOrder}
            currentCustomer={currentCustomer}
            siteSettings={siteSettings}
            products={publishedProducts}
            categories={categories}
            wishlist={wishlist}
            onNavigate={(view) => handleNavigate(view as any)}
            onSelectCategory={(cat) => {
              handleSelectCategory(cat, 'All', 'All');
              handleNavigate('shop');
            }}
            onOpenProductDetail={handleOpenProductDetail}
            onAddToCart={handleAddToCart}
            onBuyNow={(prod, qty, variant, img) => handleBuyNow(prod, qty || 1, variant, img)}
            onToggleWishlist={handleToggleWishlist}
            onNavigateShop={() => handleNavigate('shop')}
            onNavigateHome={() => handleNavigate('home')}
            onSelectTrackOrder={(order) => setSelectedTrackOrder(order)}
          />
        )}

        {/* VIEW: Customer Dashboard (signed-out guests redirected to login) */}
        {currentView === 'customer-dashboard' && (
          currentCustomer ? (
            <CustomerDashboard
              orders={orders}
              savedAddresses={savedAddresses}
              onAddAddress={handleAddAddress}
              onUpdateAddress={handleUpdateAddress}
              onDeleteAddress={handleDeleteAddress}
              wishlist={wishlist}
              cart={cart}
              onUpdateCartQuantity={handleUpdateCartQuantity}
              onRemoveCartItem={handleRemoveCartItem}
              onOpenCheckout={() => {
                setCheckoutItems(cart.length > 0 ? cart : []);
                setIsCheckoutOpen(true);
              }}
              initialTab={customerDashboardTab}
              onTabChange={setCustomerDashboardTab}
              onTrackOrder={(order) => {
                setSelectedTrackOrder(order);
                handleNavigate('track');
              }}
              onNavigate={(view) => {
                if (view === 'customer-dashboard') {
                  setCustomerDashboardTab('orders');
                }
                handleNavigate(view);
              }}
              onSelectProduct={(p) => handleOpenProductDetail(p)}
              onAddToCart={(p) => handleAddToCart(p, 1)}
              onToggleWishlist={handleToggleWishlist}
              products={publishedProducts}
              currentCustomer={currentCustomer}
              onOpenCustomerAuth={() => handleOpenCustomerAuth('login')}
              onLogout={handleCustomerLogout}
            />
          ) : (
            <AuthPageView
              initialTab="login"
              onCustomerLogin={(customer) => {
                setCurrentCustomer(customer);
                localStorage.setItem('kenax_current_customer', JSON.stringify(customer));
                localStorage.setItem(getEnvStorageKey('kenax_current_customer'), JSON.stringify(customer));
                if (customer.cart && Array.isArray(customer.cart)) {
                  const cleanCart = sanitizeCart(customer.cart);
                  setCart(cleanCart);
                  localStorage.setItem('kenax_cart', JSON.stringify(cleanCart));
                }
                if (customer.wishlist && Array.isArray(customer.wishlist)) {
                  setWishlist(customer.wishlist);
                  localStorage.setItem('kenax_wishlist', JSON.stringify(customer.wishlist));
                }
                const addrs = customer.addresses || customer.savedAddresses;
                if (addrs && Array.isArray(addrs) && addrs.length > 0) {
                  setSavedAddresses(addrs);
                  localStorage.setItem('kenax_saved_addresses', JSON.stringify(addrs));
                }
                navigateStorefront('customer-dashboard', { replace: true });
              }}
              onBack={() => handleNavigate('home')}
              onNavigate={handleNavigate}
              customLogoUrl={siteSettings.customLogoUrl}
            />
          )
        )}

        {/* VIEW: About Us */}
        {currentView === 'about' && (
          <AboutView
            onNavigate={(view) => handleNavigate(view as any)}
            onSelectCategory={(cat) => handleSelectCategory(cat, 'All', 'All')}
            onOpenPolicy={handleOpenPolicy}
            onOpenProductDetail={handleOpenProductDetail}
            onAddToCart={handleAddToCart}
            onBuyNow={(prod, qty, variant, img) => handleBuyNow(prod, qty || 1, variant, img)}
            onToggleWishlist={handleToggleWishlist}
            products={publishedProducts}
            categories={categories}
            wishlist={wishlist}
            siteSettings={siteSettings}
          />
        )}

        {/* VIEW: Contact */}
        {currentView === 'contact' && (
          <ContactView
            siteSettings={siteSettings}
            products={publishedProducts}
            categories={categories}
            wishlist={wishlist}
            onNavigate={(view) => handleNavigate(view as any)}
            onSelectCategory={(cat) => {
              handleSelectCategory(cat, 'All', 'All');
              handleNavigate('shop');
            }}
            onOpenProductDetail={handleOpenProductDetail}
            onAddToCart={handleAddToCart}
            onBuyNow={(prod, qty, variant, img) => handleBuyNow(prod, qty || 1, variant, img)}
            onToggleWishlist={handleToggleWishlist}
          />
        )}

        {/* VIEW: Help Center & Policies (Privacy Policy, Terms of Service, Refund Policy, FAQ & Help) */}
        {(currentView === 'policy' ||
          currentView === 'policies' ||
          currentView === 'faq' ||
          currentView === 'help' ||
          currentView === 'terms' ||
          currentView === 'privacy' ||
          currentView === 'refund' ||
          currentView === 'return' ||
          currentView === 'exchange') && (
          <PolicyView
            initialTab={
              currentView === 'return'
                ? 'return'
                : currentView === 'exchange'
                ? 'exchange'
                : currentView === 'terms'
                ? 'terms'
                : currentView === 'refund'
                ? 'refund'
                : currentView === 'faq' || currentView === 'help'
                ? 'faq'
                : currentView === 'privacy'
                ? 'privacy'
                : policyPageTab
            }
            siteSettings={siteSettings}
            privacyPolicyText={siteSettings.privacyPolicy}
            termsOfServiceText={siteSettings.termsOfService}
            refundPolicyText={siteSettings.refundPolicy}
            returnPolicyText={siteSettings.returnPolicy}
            exchangePolicyText={siteSettings.exchangePolicy}
            storePolicies={siteSettings.storePolicies}
            faqs={siteSettings.faqs}
            onNavigate={(view) => handleNavigate(view)}
            onOpenPolicy={handleOpenPolicy}
            onSelectCategory={(cat) => handleSelectCategory(cat, 'All', 'All')}
          />
        )}

        {/* VIEW: Dedicated Customer & Staff Auth Page (signed-in users always see their account) */}
        {(currentView === 'auth' || currentView === 'login' || currentView === 'register') && (
          currentCustomer ? (
            <CustomerDashboard
              orders={orders}
              savedAddresses={savedAddresses}
              onAddAddress={handleAddAddress}
              onUpdateAddress={handleUpdateAddress}
              onDeleteAddress={handleDeleteAddress}
              wishlist={wishlist}
              cart={cart}
              onUpdateCartQuantity={handleUpdateCartQuantity}
              onRemoveCartItem={handleRemoveCartItem}
              onOpenCheckout={() => {
                setCheckoutItems(cart.length > 0 ? cart : []);
                setIsCheckoutOpen(true);
              }}
              initialTab={customerDashboardTab}
              onTabChange={setCustomerDashboardTab}
              onTrackOrder={(order) => {
                setSelectedTrackOrder(order);
                handleNavigate('track');
              }}
              onNavigate={(view) => {
                if (view === 'customer-dashboard') {
                  setCustomerDashboardTab('orders');
                }
                handleNavigate(view);
              }}
              onSelectProduct={(p) => handleOpenProductDetail(p)}
              onAddToCart={(p) => handleAddToCart(p, 1)}
              onToggleWishlist={handleToggleWishlist}
              products={publishedProducts}
              currentCustomer={currentCustomer}
              onOpenCustomerAuth={() => handleOpenCustomerAuth('login')}
              onLogout={handleCustomerLogout}
            />
          ) : (
            <AuthPageView
              initialTab={authPageTab}
              onCustomerLogin={(customer) => {
                setCurrentCustomer(customer);
                localStorage.setItem('kenax_current_customer', JSON.stringify(customer));
                localStorage.setItem(getEnvStorageKey('kenax_current_customer'), JSON.stringify(customer));
                if (customer.cart && Array.isArray(customer.cart)) {
                  const cleanCart = sanitizeCart(customer.cart);
                  setCart(cleanCart);
                  localStorage.setItem('kenax_cart', JSON.stringify(cleanCart));
                }
                if (customer.wishlist && Array.isArray(customer.wishlist)) {
                  setWishlist(customer.wishlist);
                  localStorage.setItem('kenax_wishlist', JSON.stringify(customer.wishlist));
                }
                const addrs = customer.addresses || customer.savedAddresses;
                if (addrs && Array.isArray(addrs) && addrs.length > 0) {
                  setSavedAddresses(addrs);
                  localStorage.setItem('kenax_saved_addresses', JSON.stringify(addrs));
                }
                if (returnViewAfterAuth === 'checkout') {
                  setIsCheckoutOpen(true);
                  navigateStorefront('home', { replace: true });
                } else if (
                  returnViewAfterAuth &&
                  returnViewAfterAuth !== 'auth' &&
                  returnViewAfterAuth !== 'login' &&
                  returnViewAfterAuth !== 'register'
                ) {
                  navigateStorefront(returnViewAfterAuth, { replace: true });
                } else {
                  navigateStorefront('customer-dashboard', { replace: true });
                }
              }}
              onBack={handleBackFromAuth}
              onNavigate={handleNavigate}
              customLogoUrl={siteSettings.customLogoUrl}
            />
          )
        )}

        {/* VIEW: Dedicated Full Checkout Page (Opens on Buy Now or Direct Cart Checkout) */}
        {currentView === 'checkout' && (
          <CheckoutPageView
            cartItems={checkoutItems.length > 0 ? checkoutItems : cart}
            fullCart={cart}
            discountAmount={discountAmount}
            couponCode={appliedCoupon || undefined}
            orderSource={checkoutOrderSource}
            onOrderPlaced={handleOrderPlaced}
            onClose={handleCloseCheckout}
            savedAddresses={savedAddresses}
            onAddAddress={handleAddAddress}
            onUpdateAddress={handleUpdateAddress}
            onDeleteAddress={handleDeleteAddress}
            defaultInsideCityFee={siteSettings.insideDhakaDeliveryFee}
            defaultOutsideCityFee={siteSettings.outsideDhakaDeliveryFee}
            currentCustomer={currentCustomer}
            onCustomerCreated={(newCust) => {
              setCurrentCustomer(newCust);
              try {
                localStorage.setItem('kenax_current_customer', JSON.stringify(newCust));
                localStorage.setItem(getEnvStorageKey('kenax_current_customer'), JSON.stringify(newCust));
              } catch {}
            }}
            onRemoveItem={handleRemoveCartItem}
            onUpdateCartItem={handleUpdateCartItem}
            products={storefrontProducts}
            variantTypes={variantTypes}
            siteSettings={siteSettings}
            onNavigate={handleNavigate}
          />
        )}

        {/* VIEW: Dedicated Order Success Page (/order-success) */}
        {currentView === 'order-success' && (
          <OrderSuccessPageView
            order={justPlacedOrder}
            currentCustomer={currentCustomer}
            siteSettings={siteSettings}
            products={publishedProducts}
            categories={categories}
            wishlist={wishlist}
            onNavigate={(view) => handleNavigate(view as any)}
            onSelectCategory={(cat) => {
              handleSelectCategory(cat, 'All', 'All');
              handleNavigate('shop');
            }}
            onOpenProductDetail={handleOpenProductDetail}
            onAddToCart={handleAddToCart}
            onBuyNow={(prod, qty, variant, img) => handleBuyNow(prod, qty || 1, variant, img)}
            onToggleWishlist={handleToggleWishlist}
            onCustomerClaimed={(claimedCustomer) => {
              setCurrentCustomer(claimedCustomer);
              try {
                localStorage.setItem('kenax_current_customer', JSON.stringify(claimedCustomer));
                localStorage.setItem(getEnvStorageKey('kenax_current_customer'), JSON.stringify(claimedCustomer));
              } catch {}
              fetchCustomerOrdersFromDB(claimedCustomer)
                .then((custOrders) => {
                  if (custOrders && custOrders.length > 0) {
                    setOrders((prev) => {
                      const merged = [...custOrders];
                      prev.forEach((o) => {
                        if (!merged.some((m) => m.id === o.id)) merged.push(o);
                      });
                      return merged;
                    });
                  }
                })
                .catch(() => {});
            }}
            onTrackOrder={(orderToTrack) => {
              setSelectedTrackOrder(orderToTrack);
              navigateStorefront('track');
            }}
            onContinueShopping={() => {
              handleNavigate('home');
            }}
          />
        )}

        {/* VIEW: Clean Not-Found Fallback for unknown ?view= routes (never render blank main) */}
        {(() => {
          const knownViews = new Set([
            'home',
            'shop',
            'tag-view',
            'landing-page',
            'lp',
            'product',
            'track',
            'track-order',
            'customer-dashboard',
            'about',
            'contact',
            'policy',
            'policies',
            'faq',
            'help',
            'terms',
            'privacy',
            'refund',
            'return',
            'exchange',
            'auth',
            'login',
            'register',
            'checkout',
            'order-success',
          ]);
          const isKnown =
            knownViews.has(currentView) ||
            currentView.startsWith('tag:') ||
            currentView.startsWith('tag-');
          if (isKnown) return null;
          return (
            <div className="min-h-[55vh] flex items-center justify-center px-4 py-16">
              <div className="max-w-md w-full bg-white rounded-2xl border border-[#EDE7DD] p-8 text-center shadow-sm">
                <h1 className="text-xl font-bold text-[#1B1B1B] mb-2">পেজটি পাওয়া যায়নি</h1>
                <p className="text-sm text-[#5C5A57] mb-6">
                  দুঃখিত, আপনি যে পেজটি খুঁজছেন তা আমাদের স্টোরে নেই বা সরিয়ে ফেলা হয়েছে।
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleNavigate('home')}
                    className="px-5 py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    হোম পেজে যান
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigate('shop')}
                    className="px-5 py-2.5 rounded-xl border border-[#EDE7DD] bg-white hover:bg-[#FAF6F0] text-[#1B1B1B] text-sm font-semibold transition-colors cursor-pointer"
                  >
                    সব পণ্য দেখুন
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
            </React.Suspense>
        </div>
      </main>

      {/* 3. Global Modals & Drawers */}
      <React.Suspense fallback={null}>
        {/* Cart Drawer */}
        {isCartOpen && (
          <CartDrawer
            isOpen={isCartOpen}
            onClose={() => {
              setIsCartOpen(false);
              try {
                if ((window.location.pathname || '').replace(/\/+$/, '') === '/cart') {
                  replaceNavHistory('/', { routeKey: currentViewRef.current || 'home' });
                }
              } catch {}
            }}
            cartItems={cart}
            onUpdateQuantity={handleUpdateCartQuantity}
            onRemoveItem={handleRemoveCartItem}
            onCheckout={() => {
              checkoutItemsRef.current = cart;
              setCheckoutItems(cart);
              if (currentViewRef.current !== 'checkout') {
                setReturnViewAfterCheckout(currentViewRef.current);
              }
              setIsCartOpen(false);
              setIsCheckoutOpen(true);
              navigateStorefront('checkout');
            }}
            appliedCoupon={appliedCoupon}
            discountAmount={discountAmount}
            onApplyCoupon={handleApplyCoupon}
            onRemoveCoupon={handleRemoveCoupon}
            deliveryCharge={siteSettings.insideDhakaDeliveryFee}
            outsideDeliveryCharge={siteSettings.outsideDhakaDeliveryFee}
            siteSettings={siteSettings}
            products={publishedProducts}
            onSelectProduct={handleOpenProductDetail}
          />
        )}

        {/* Checkout Modal (Used if opened outside dedicated checkout page) */}
        {isCheckoutOpen && currentView !== 'checkout' && (
          <CheckoutModal
            isOpen={isCheckoutOpen}
            onClose={handleCloseCheckout}
            cartItems={checkoutItems.length > 0 ? checkoutItems : cart}
            fullCart={cart}
            discountAmount={discountAmount}
            couponCode={appliedCoupon || undefined}
            orderSource={checkoutOrderSource}
            onOrderPlaced={handleOrderPlaced}
            savedAddresses={savedAddresses}
            onAddAddress={handleAddAddress}
            onUpdateAddress={handleUpdateAddress}
            onDeleteAddress={handleDeleteAddress}
            defaultInsideCityFee={siteSettings.insideDhakaDeliveryFee}
            defaultOutsideCityFee={siteSettings.outsideDhakaDeliveryFee}
            currentCustomer={currentCustomer}
            onCustomerCreated={(newCust) => {
              setCurrentCustomer(newCust);
              try {
                localStorage.setItem('kenax_current_customer', JSON.stringify(newCust));
                localStorage.setItem(getEnvStorageKey('kenax_current_customer'), JSON.stringify(newCust));
              } catch {}
            }}
            onRemoveItem={handleRemoveCartItem}
            onUpdateCartItem={handleUpdateCartItem}
            products={storefrontProducts}
            variantTypes={variantTypes}
            siteSettings={siteSettings}
          />
        )}

        {/* AI Assistant Modal (Gemini 2.5 with Fast & Deep Thinking Modes) */}
        {isAIAssistantOpen && (
          <AIAssistantModal
            isOpen={isAIAssistantOpen}
            onClose={() => setIsAIAssistantOpen(false)}
            products={publishedProducts}
            onSelectProduct={(p) => {
              handleOpenProductDetail(p);
              setIsAIAssistantOpen(false);
            }}
            onAddToCart={(p) => handleAddToCart(p, 1)}
            onBuyNow={(p, qty) => handleBuyNow(p, qty || 1, undefined, undefined, 'chatbot')}
          />
        )}

        {/* Customer & Staff Authentication Modal (Unified Login / Register) */}
        {isCustomerAuthOpen && !currentCustomer && (
          <CustomerAuthModal
            isOpen={isCustomerAuthOpen}
            onClose={() => setIsCustomerAuthOpen(false)}
            initialTab={customerAuthInitialTab}
            customLogoUrl={siteSettings.customLogoUrl}
            onCustomerLogin={(customer) => {
              setCurrentCustomer(customer);
              localStorage.setItem('kenax_current_customer', JSON.stringify(customer));
              localStorage.setItem(getEnvStorageKey('kenax_current_customer'), JSON.stringify(customer));
              if (customer.cart && Array.isArray(customer.cart)) {
                const cleanCart = sanitizeCart(customer.cart);
                setCart(cleanCart);
                localStorage.setItem('kenax_cart', JSON.stringify(cleanCart));
              }
              if (customer.wishlist && Array.isArray(customer.wishlist)) {
                setWishlist(customer.wishlist);
                localStorage.setItem('kenax_wishlist', JSON.stringify(customer.wishlist));
              }
              const addrs = customer.addresses || customer.savedAddresses;
              if (addrs && Array.isArray(addrs) && addrs.length > 0) {
                setSavedAddresses(addrs);
                localStorage.setItem('kenax_saved_addresses', JSON.stringify(addrs));
              }
              setIsCustomerAuthOpen(false);
            }}
          />
        )}

        {/* Dedicated Staff & RBAC Authentication Portal Modal */}
        {isAdminLoginOpen && (
          <AdminLoginModal
            isOpen={isAdminLoginOpen}
            onClose={() => setIsAdminLoginOpen(false)}
            onLoginSuccess={(staff) => {
              const safeStaff = stripStaffSecrets(staff);
              currentStaffRef.current = safeStaff;
              setCurrentStaff(safeStaff);
              setCurrentRole(safeStaff.role);
              setIsAdminPortalAuthenticated(true);
              saveStaffSession(safeStaff, { preserveExpiry: true });
              setIsAdminLoginOpen(false);
              replaceNavHistory('/admin', { routeKey: 'admin-dashboard', newNavId: true });
              currentViewRef.current = 'admin-dashboard';
              setCurrentView('admin-dashboard');
            }}
            staffList={staffList}
          />
        )}
      </React.Suspense>

      {/* 4. Footer (hidden on Order Tracking, Checkout, Order Success, and Landing Pages) */}
      {currentView !== 'track' && currentView !== 'track-order' && currentView !== 'landing-page' && currentView !== 'lp' && currentView !== 'order-form' && currentView !== 'checkout' && currentView !== 'order-success' && !isCheckoutOpen && (
        isSoftvallyTemplate ? (
          <React.Suspense fallback={null}>
            <SoftvallyFooter
              onNavigate={handleNavigate}
              onSelectCategory={(cat) => handleSelectCategory(cat, 'All', 'All')}
              customLogoUrl={siteSettings.customLogo}
              onOpenPolicy={handleOpenPolicy}
              siteSettings={siteSettings}
              products={publishedProducts}
              categories={categories}
            />
          </React.Suspense>
        ) : (
        <Footer
          onNavigate={handleNavigate}
          onSelectCategory={(cat) => handleSelectCategory(cat, 'All', 'All')}
          customLogoUrl={siteSettings.customLogo}
          onOpenPolicy={handleOpenPolicy}
          siteSettings={siteSettings}
          products={publishedProducts}
          categories={categories}
        />
        )
      )}

      {/* 5. Customer Policy & FAQ Help Center Modal & Maintenance Mode Modal */}
      <React.Suspense fallback={null}>
        {isPolicyModalOpen && (
          <PolicyModal
            isOpen={isPolicyModalOpen}
            onClose={() => setIsPolicyModalOpen(false)}
            initialTab={policyPageTab}
            privacyPolicyText={siteSettings.privacyPolicy}
            termsOfServiceText={siteSettings.termsOfService}
            refundPolicyText={siteSettings.refundPolicy}
            faqs={siteSettings.faqs}
            siteSettings={siteSettings}
          />
        )}

        {/* 6. Global Maintenance Mode Modal Popup for Public Visitors (Full Mode fallback) */}
        {isFullMaintenanceBlock && !isStaffUser && currentView !== 'admin-dashboard' && (
          <MaintenanceModal
            siteSettings={siteSettings}
            onOpenAdminLogin={() => setIsAdminLoginOpen(true)}
            onUpdateSettings={handleUpdateSettings}
          />
        )}
      </React.Suspense>

      {/* 7. Mobile Bottom Navigation Bar (Visible exclusively on mobile storefront; respects template edit toggle; hidden on Landing Pages & Checkout) */}
      {showTemplateBottomNav && currentView !== 'admin-dashboard' && currentView !== 'landing-page' && currentView !== 'lp' && currentView !== 'order-form' && (
        isSoftvallyTemplate ? (
          currentView !== 'checkout' && currentView !== 'order-success' && !isCheckoutOpen && (
            <React.Suspense fallback={null}>
              <SoftvallyBottomNav
                currentView={currentView}
                cartCount={cart.reduce((sum, item) => sum + item.quantity, 0)}
                isCartOpen={isCartOpen}
                currentCustomer={currentCustomer}
                categories={categories}
                products={publishedProducts}
                onNavigate={handleNavigate}
                onOpenCart={() => setIsCartOpen(true)}
                onOpenCustomerAuth={() => handleOpenCustomerAuth('login')}
                onSelectCategory={(cat, sub, subSub) => {
                  handleSelectCategory(cat, sub, subSub);
                }}
              />
            </React.Suspense>
          )
        ) : (
        <MobileBottomNav
          currentView={currentView}
          cartCount={cart.reduce((sum, item) => sum + item.quantity, 0)}
          wishlistCount={wishlist.length}
          currentCustomer={currentCustomer}
          currentStaff={currentStaff}
          isCartOpen={isCartOpen}
          siteSettings={siteSettings}
          onNavigate={handleNavigate}
          onOpenCart={() => setIsCartOpen(true)}
          onOpenWishlist={() => handleNavigate('customer-dashboard', 'wishlist')}
          onOpenCustomerAuth={() => handleOpenCustomerAuth('login')}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          onSelectCategory={(cat, sub, subSub) => {
            handleSelectCategory(cat, sub, subSub);
          }}
          categories={categories}
          products={publishedProducts}
          onOpenProductDetail={handleOpenProductDetail}
          onAddToCart={handleAddToCart}
          onBuyNow={(prod, qty) => handleBuyNow(prod, qty)}
        />
        )
      )}

      {/* Storefront Special Offer Popup & Floating Offer Button (P0–P7; lazy-loaded; suppressed on Landing Pages) */}
      {deferredStorefrontWidgetsReady &&
        currentView !== 'admin-dashboard' &&
        currentView !== 'landing-page' &&
        currentView !== 'lp' &&
        currentView !== 'order-form' && (
          <React.Suspense fallback={null}>
            <OfferPopupModal
              popupSettings={siteSettings.offerPopup}
              siteSettings={siteSettings}
              currentView={currentView}
              currentProductId={selectedProductForDetail?.id}
              isCartOpen={isCartOpen}
              isCheckoutOpen={isCheckoutOpen}
              onNavigate={(view) => handleNavigate(view as any)}
              onSelectCategory={(cat) => handleSelectCategory(cat, 'All', 'All')}
              onSelectProduct={(prodId) => {
                const targetProd = publishedProducts.find((p) => p.id === prodId);
                if (targetProd) {
                  handleOpenProductDetail(targetProd);
                } else {
                  handleNavigate('shop');
                }
              }}
              onAutoApplyCoupon={(code) => {
                handleApplyCoupon(code, true);
              }}
              onUpdatePopupSettings={(updatedPopup) => {
                setSiteSettings((prev) => ({
                  ...prev,
                  offerPopup: updatedPopup,
                }));
              }}
            />
          </React.Suspense>
        )}

      {/* Storefront Sales Pop Purchase Notifications ("ক্রয় নোটিফিকেশন") */}
      {currentView !== 'admin-dashboard' && currentView !== 'order-form' && (
        <React.Suspense fallback={null}>
          <SalesPopToast
            currentView={currentView}
            isCheckoutOpen={isCheckoutOpen}
            isCartOpen={isCartOpen}
            products={publishedProducts}
            onSelectProduct={handleOpenProductDetail}
            hasFloatingOfferButton={Boolean(siteSettings.offerPopup?.enabled)}
          />
        </React.Suspense>
      )}

      {/* Deferred Storefront Floating Widgets (Lazy-loaded on first interaction; hidden on Landing Pages) */}
      {showTemplateChatButton && deferredStorefrontWidgetsReady && currentView !== 'admin-dashboard' && currentView !== 'landing-page' && currentView !== 'lp' && currentView !== 'order-form' && (
        <React.Suspense fallback={null}>
          <StorefrontChatLauncher
            currentCustomer={currentCustomer}
            siteSettings={siteSettings}
            onAddOrder={handleAddOrder}
            products={publishedProducts}
            onOpenProductDetail={handleOpenProductDetail}
            orders={orders}
            wishlist={wishlist}
            cart={cart}
            onAddToCart={handleAddToCart}
          />
        </React.Suspense>
      )}

      {/* XADIK AI Storefront Widget (dynamically loaded ONLY when toggled ON with saved Widget ID) */}
      {deferredStorefrontWidgetsReady && currentView !== 'admin-dashboard' && currentView !== 'landing-page' && currentView !== 'lp' && currentView !== 'order-form' && (
        <React.Suspense fallback={null}>
          <StorefrontXadikWidget />
        </React.Suspense>
      )}
      {/* Lightweight Storefront Toast (e.g. "রং / সাইজ বেছে নিন") */}
      {storefrontToastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 bottom-20 md:bottom-6 z-[99999] px-4 py-2.5 rounded-xl bg-[#1B1B1B]/95 text-white text-xs sm:text-sm font-semibold shadow-lg border border-white/10 whitespace-nowrap pointer-events-none"
        >
          {storefrontToastMsg}
        </div>
      )}
    </div>
      </ProductCardDesignContext.Provider>
    </ProductReviewStatsContext.Provider>
  );
}
