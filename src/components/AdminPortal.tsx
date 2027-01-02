import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense } from 'react';
import { ShieldAlert } from 'lucide-react';
import '../styles/admin-only.css';
import { loadAdminScopedFonts } from '../utils/lazyGoogleFonts';
import {
  AdminSidebar,
  AdminTab,
  VALID_ADMIN_TABS,
} from './admin/AdminSidebar';
import { AdminHeader } from './admin/AdminHeader';
import { AdminMobileBottomNav } from './admin/AdminMobileBottomNav';
import { AdminSectionSkeleton } from './admin/AdminSectionSkeleton';
import { adminDataCache } from '../lib/adminCache';
import { getCollectionTotalCount } from '../lib/firestorePagination';
import { getEnvCollectionName, isPreviewEnvironment } from '../utils/envHelper';
import {
  CHATBOT_UNIFIED_UPDATED_EVENT,
  loadUnifiedBotConversations,
  patchUnifiedCommentConversationState,
  subscribeChatBotUnifiedSync,
} from '../lib/chatBotUnifiedSync';
import { linkOrderToCommentApi } from '../lib/chatBotApiClient';
import {
  applyPersistentReadState,
  subscribeSharedChatReadState,
} from '../lib/chatReadState';
import {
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
} from '../utils/navigationHistory';

import { lazyWithRetry } from '../utils/lazyWithRetry';
import { reconcileProductStockFields } from '../utils/stockUtils';

// Lazy-loaded Admin Sub-Modules (Zero overhead until opened)
const AdminOrderSettingsProtectionHub = lazyWithRetry(() =>
  import('./admin/AdminOrderSettingsProtectionHub').then((m) => ({
    default: m.AdminOrderSettingsProtectionHub,
  }))
);
import {
  isMergedOrderSecurityTab,
  MERGED_ORDER_SECURITY_TAB_ID,
  resolveOrderSecurityPermissions,
  resolveOrderSecurityTargetSection,
  type OrderSecuritySectionKey,
} from '../utils/orderSecurityHub';
const AdminOverview = lazyWithRetry(() => import('./admin/AdminOverview').then(m => ({ default: m.AdminOverview })));
const AdminOrders = lazyWithRetry(() => import('./admin/AdminOrders').then(m => ({ default: m.AdminOrders })));
const AdminProducts = lazyWithRetry(() => import('./admin/AdminProducts').then(m => ({ default: m.AdminProducts })));
const AdminVariants = lazyWithRetry(() => import('./admin/AdminVariants').then(m => ({ default: m.AdminVariants })));
const AdminBrands = lazyWithRetry(() => import('./admin/brands/AdminBrands').then(m => ({ default: m.AdminBrands })));
const BrandPerformancePage = lazyWithRetry(() => import('./admin/brands/BrandPerformancePage').then(m => ({ default: m.BrandPerformancePage })));
const SellingPriceCalculator = lazyWithRetry(() => import('./admin/SellingPriceCalculator').then(m => ({ default: m.SellingPriceCalculator })));
import type { CategoryFilterTarget } from '../utils/categoryTaxonomy';
import { scopeOrdersForStaff, type OrderTabId } from './admin/orders/orderHelpers';
import { useOrderSeenState } from '../lib/orderSeenService';
import { buildSyncedAdminNotifications } from '../utils/dashboardOverviewHelpers';
import { formatOrderUpdateSummary } from '../utils/activityLogFormatter';
import { sanitizeCustomerEmailForStorage } from '../utils/customerEmailPlaceholder';
import { normalizeCanonicalStage } from '../utils/orderStatusMachine';
import {
  extractOrderAdvanceEntries,
  verifyAdvanceEntry,
} from '../utils/advancePaymentEngine';

const AdminLandingPages = lazyWithRetry(() => import('./admin/AdminLandingPages').then(m => ({ default: m.AdminLandingPages })));
const AdminIncompleteOrders = lazyWithRetry(() => import('./admin/AdminIncompleteOrders').then(m => ({ default: m.AdminIncompleteOrders })));
const CategoriesWorkspace = lazyWithRetry(() => import('./admin/categories/CategoriesWorkspace').then(m => ({ default: m.CategoriesWorkspace })));
const AdminInventory = lazyWithRetry(() => import('./admin/AdminInventory').then(m => ({ default: m.AdminInventory })));
const AdminCustomers = lazyWithRetry(() => import('./admin/AdminCustomers').then(m => ({ default: m.AdminCustomers })));
const AdminDelivery = lazyWithRetry(() => import('./admin/AdminDelivery').then(m => ({ default: m.AdminDelivery })));
const AdminCourierKhata = lazyWithRetry(() => import('./admin/AdminCourierKhata').then(m => ({ default: m.AdminCourierKhata })));
const AdminCourierFraudChecker = lazyWithRetry(() => import('./admin/AdminCourierFraudChecker').then(m => ({ default: m.AdminCourierFraudChecker })));
const AdminPaymentsAdvanceHub = lazyWithRetry(() =>
  import('./admin/AdminPaymentsAdvanceHub').then((m) => ({
    default: m.AdminPaymentsAdvanceHub,
  }))
);
import {
  MERGED_PAYMENTS_ADVANCE_TAB_ID,
  isMergedPaymentsAdvanceTab,
  resolvePaymentsAdvancePermissions,
  resolvePaymentsAdvanceSubTabFromRoute,
  savePaymentsAdvanceSubTab,
  type PaymentsAdvanceSubTab,
} from '../utils/paymentsAdvanceHub';
const AdminOffersCouponsHub = lazyWithRetry(() => import('./admin/AdminOffersCouponsHub').then(m => ({ default: m.AdminOffersCouponsHub })));
import {
  MERGED_OFFERS_COUPONS_TAB_ID,
  isMergedOffersCouponsTab,
  resolveOffersCouponsPermissions,
  resolveOffersCouponsSubTabFromRoute,
  type OffersCouponsSubTab,
} from '../utils/offersCouponsHub';
const AdminReviews = lazyWithRetry(() => import('./admin/AdminReviews').then(m => ({ default: m.AdminReviews })));
const AdminStaff = lazyWithRetry(() => import('./admin/AdminStaff').then(m => ({ default: m.AdminStaff })));
const AdminRolesPermissions = lazyWithRetry(() => import('./admin/AdminRolesPermissions').then(m => ({ default: m.AdminRolesPermissions })));
const AdminActivityLogs = lazyWithRetry(() => import('./admin/AdminActivityLogs').then(m => ({ default: m.AdminActivityLogs })));
const AdminReports = lazyWithRetry(() => import('./admin/AdminReports').then(m => ({ default: m.AdminReports })));
const AccountingWorkspace = lazyWithRetry(() => import('./admin/accounting').then(m => ({ default: m.AccountingWorkspace })));
import {
  ACCOUNTING_MAIN_TAB_ID,
  isLegacyCostsTab,
  resolveAccountingAccess,
} from '../utils/accountingMerge';
const AdminPerformanceOverview = lazyWithRetry(() => import('./admin/AdminPerformanceOverview').then(m => ({ default: m.AdminPerformanceOverview })));
const AdminMyDashboard = lazyWithRetry(() => import('./admin/AdminMyDashboard').then(m => ({ default: m.AdminMyDashboard })));
const AdminSettings = lazyWithRetry(() => import('./admin/AdminSettings').then(m => ({ default: m.AdminSettings })));
const AdminMusePermissions = lazyWithRetry(() => import('./admin/AdminMusePermissions').then(m => ({ default: m.AdminMusePermissions })));
const AdminAlertCenter = lazyWithRetry(() => import('./admin/AdminAlertCenter').then(m => ({ default: m.AdminAlertCenter })));
const AdminMaintenanceSettings = lazyWithRetry(() => import('./admin/AdminMaintenanceSettings').then(m => ({ default: m.AdminMaintenanceSettings })));
const AdminPaymentGateways = lazyWithRetry(() => import('./admin/AdminPaymentGateways').then(m => ({ default: m.AdminPaymentGateways })));
const AdminCartActivities = lazyWithRetry(() => import('./admin/AdminCartActivities').then(m => ({ default: m.AdminCartActivities })));
const AdminWishlistActivities = lazyWithRetry(() => import('./admin/AdminWishlistActivities').then(m => ({ default: m.AdminWishlistActivities })));
const AdminGmailAlerts = lazyWithRetry(() => import('./admin/AdminGmailAlerts').then(m => ({ default: m.AdminGmailAlerts })));
import {
  SETTINGS_MAIN_TAB_ID,
  isRelocatedSettingsTab,
  resolveSettingsAreaPermissions,
  resolveSettingsSubTabFromRoute,
  type SettingsSubTab,
} from '../utils/settingsRelocation';
const AdminIntegrationSettings = lazyWithRetry(() => import('./admin/AdminIntegrationSettings').then(m => ({ default: m.AdminIntegrationSettings })));
const AdminSMSGateway = lazyWithRetry(() => import('./admin/AdminSMSGateway').then(m => ({ default: m.AdminSMSGateway })));
const AdminTelegramBot = lazyWithRetry(() => import('./admin/AdminTelegramBot').then(m => ({ default: m.AdminTelegramBot })));
const AdminChatBot = lazyWithRetry(() => import('./admin/AdminChatBot').then(m => ({ default: m.AdminChatBot })));
const AdminDropshipping = lazyWithRetry(() => import('./admin/AdminDropshipping').then(m => ({ default: m.AdminDropshipping })));
const AdminDealers = lazyWithRetry(() => import('./admin/AdminDealers').then(m => ({ default: m.AdminDealers })));
const AdminFacebookAds = lazyWithRetry(() => import('./admin/AdminFacebookAds').then(m => ({ default: m.AdminFacebookAds })));
const AdminTikTokAds = lazyWithRetry(() => import('./admin/AdminTikTokAds').then(m => ({ default: m.AdminTikTokAds })));
const AdminGoogleAds = lazyWithRetry(() => import('./admin/AdminGoogleAds').then(m => ({ default: m.AdminGoogleAds })));
const InvoiceModal = lazyWithRetry(() => import('./admin/InvoiceModal').then(m => ({ default: m.InvoiceModal })));
const AdminLoginModal = lazyWithRetry(() => import('./admin/AdminLoginModal').then(m => ({ default: m.AdminLoginModal })));
const ProductEditorPage = lazyWithRetry(() => import('./admin/products/ProductEditorPage').then(m => ({ default: m.ProductEditorPage })));
const ProductPerformancePage = lazyWithRetry(() => import('./admin/products/ProductPerformancePage').then(m => ({ default: m.ProductPerformancePage })));
const CustomerPerformancePage = lazyWithRetry(() => import('./admin/customers/CustomerPerformancePage').then(m => ({ default: m.CustomerPerformancePage })));
import { normalizeCustomerPhone } from './admin/customers/customerIdentityEngine';
// Lazy-loaded notification services: keeps ~250 KB out of AdminPortal initial bundle
const triggerOrderStatusChangeWorkflow = (...args: any[]) =>
  import('../lib/emailService').then((m) => (m.triggerOrderStatusChangeWorkflow as any)(...args));
const triggerSuperAdminAuditAlert = (...args: any[]) =>
  import('../lib/emailService').then((m) => (m.triggerSuperAdminAuditAlert as any)(...args));
const triggerTelegramOrderStatusChange = (...args: any[]) =>
  import('../lib/telegramBotService').then((m) => (m.triggerTelegramOrderStatusChange as any)(...args));
const triggerTelegramNewProductWorkflow = (...args: any[]) =>
  import('../lib/telegramBotService').then((m) => (m.triggerTelegramNewProductWorkflow as any)(...args));
const triggerTelegramProductDiscountWorkflow = (...args: any[]) =>
  import('../lib/telegramBotService').then((m) => (m.triggerTelegramProductDiscountWorkflow as any)(...args));
const triggerTelegramCouponWorkflow = (...args: any[]) =>
  import('../lib/telegramBotService').then((m) => (m.triggerTelegramCouponWorkflow as any)(...args));
const triggerWhatsAppEvent = (...args: any[]) =>
  import('../lib/whatsappService').then((m) => (m.triggerWhatsAppEvent as any)(...args));

import {
  Product,
  Order,
  SiteSettings,
  UserRole,
  OrderStatus,
  StaffUser,
  ActivityLog,
  StockLog,
  AdminNotification,
  CustomerRecord,
  CustomerStaffNote,
  Coupon,
  Review,
  Category,
  CartActivity,
  ExpenseRecord,
  OtherProfitRecord,
  isDemoOtherProfit,
  Supplier,
  SourcingLocation,
  RolePermissionsConfig,
  VariantLibraryType,
  BrandRecord,
  CourierFraudReport,
  BlockedIpEntry,
  IpBlockingRule,
  LandingPageRecord,
  IncompleteOrderRecord,
  StaffPresenceRecord,
  OrderPresenceRecord,
} from '../types';
import {
  buildLiveTeamPresenceList,
  markStaffOfflineNow,
  sendStaffPresenceHeartbeat,
  STAFF_HEARTBEAT_INTERVAL_MS,
  subscribeToStaffPresence,
  type LiveTeamMemberStatus,
} from '../lib/staffPresenceService';
import {
  advanceExpiredWaitQueueTurn,
  getOrderActiveLock,
  isTakeoverRequestPending,
  leaveOrderWaitQueue,
  respondToTakeoverRequest,
  subscribeToAllOrderPresences,
  WAIT_QUEUE_TURN_TTL_MS,
} from '../lib/orderPresenceService';
import { playNewOrderSoftChime } from '../lib/newOrderSound';
import { toBanglaDigits } from '../utils/orderStatusMachine';
import {
  findMatchingConvertedOrderForIncomplete,
  isIncompleteOrderExpired,
} from '../lib/landingPageHelpers';
import { DEFAULT_VARIANT_TYPES } from '../utils/variantSystem';
import {
  buildBrandId,
  extractDistinctProductBrands,
  getProductsForBrand,
  mergeBrandsWithProducts,
  normalizeBrandKey,
} from '../utils/brandSystem';
import {
  hasPermission,
  getEffectiveRolePermissions,
} from '../lib/permissions';
import { subscribeToRolePermissions } from '../lib/rolePermissionsStore';
import type { StockAdjustmentPayload, InventoryBulkExecutionPayload } from './admin/AdminInventory';
import {
  triggerLowStockAlertIfCrossed,
  type ReturnStockDisposition,
} from '../utils/inventoryLifecycle';
import {
  getEffectivePhysicalStock,
  getNormalizedOrderItems,
  matchProductForOrderItem,
  resolveProductThreshold,
} from '../utils/inventoryEngine';
import {
  deduplicateOrdersById,
  getCanonicalOrderBucket,
  isNonRevenueOrder,
} from '../utils/salesAnalytics';
import { safeSetLocalStorage } from '../lib/storage';
import {
  loadStaffSession,
  saveStaffSession,
  clearStaffSession,
  stripStaffSecrets,
} from '../lib/passwordHash';
import {
  buildAdminUrlWithDestination,
  hasDeliveryPermission,
  isAdminRoutePath,
  parseAdminTabFromLocation,
  parseChatBotChannelFromLocation,
  resolveAdminTabAlias,
} from '../utils/adminRoutingGuard';
import {
  groupMessagesIntoConversations,
  subscribeToWhatsAppCustomNames,
  subscribeToWhatsAppMessages,
  subscribeToWhatsAppPinnedChats,
} from '../lib/whatsappService';
import { countUnreadUnifiedPlusWhatsApp } from '../lib/whatsappInboxBridge';
import { recordAdminTabVisit } from '../utils/adminGlobalSearch';
import { resolveAdminTabDataNeeds } from '../utils/adminListenerPermissions';

import {
  getStaffFromDB,
  saveStaffToDB,
  deleteStaffFromDB,
  mergeDuplicateStaffInDB,
  changeStaffPasswordInDB,
  signOutStaffAuth,
  getCustomersFromDB,
  saveCustomerToDB,
  updateCustomerInDB,
  deleteCustomerFromDB,
  subscribeToCustomers,
  runCustomerPhoneIdentityMigrationInDB,
  getActivityLogsFromDB,
  fetchServerActivityLogs,
  getClientDeviceSummary,
  logActivityToDB,
  subscribeToActivityLogs,
  getNotificationsFromDB,
  markNotificationReadInDB,
  getStockLogsFromDB,
  logStockAdjustmentToDB,
  saveOrderToDB,
  deleteOrderFromDB,
  updateOrderInDB,
  generateNextOrderId,
  getCartActivitiesFromDB,
  subscribeToCartActivities,
  updateCartActivityStatusInDB,
  deleteCartActivityFromDB,
  saveCategoryToDB,
  deleteCategoryFromDB,
  getExpensesFromDB,
  saveExpenseToDB,
  subscribeToExpenses,
  getOtherProfitsFromDB,
  subscribeToOtherProfits,
  getReviewsFromDB,
  saveReviewToDB,
  deleteReviewFromDB,
  subscribeToReviews,
  getSuppliersFromDB,
  saveSupplierToDB,
  updateSupplierInDB,
  deleteSupplierFromDB,
  subscribeToSuppliers,
  getSourcingLocationsFromDB,
  saveSourcingLocationToDB,
  updateSourcingLocationInDB,
  deleteSourcingLocationFromDB,
  subscribeToSourcingLocations,
  auth,
  subscribeToCustomerStaffNotes,
  addCustomerStaffNoteToDB,
  updateCustomerStaffNoteInDB,
  deleteCustomerStaffNoteFromDB,
  ensureDefaultVariantTypesSeeded,
  getVariantTypesFromDB,
  saveVariantTypeToDB,
  deleteVariantTypeFromDB,
  subscribeToVariantTypes,
  getBrandsFromDB,
  saveBrandToDB,
  deleteBrandFromDB,
  seedMissingBrandsToDB,
  subscribeToBrands,
  subscribeToBlockedIps,
  blockIpEntryInDB,
  unblockIpEntryInDB,
  deleteBlockedIpEntryFromDB,
  subscribeToIpBlockingRules,
  saveIpBlockingRuleToDB,
  deleteIpBlockingRuleFromDB,
  seedDefaultIpBlockingRulesIfEmpty,
  subscribeToLandingPages,
  saveLandingPageToDB,
  deleteLandingPageFromDB,
  subscribeToIncompleteOrders,
  upsertIncompleteOrderInDB,
  deleteIncompleteOrderFromDB,
  purgeExpiredIncompleteOrdersInDB,
  getCouponsFromDB,
  saveCouponToDB,
  deleteCouponFromDB,
} from '../lib/firebase';

interface AdminPortalProps {
  products: Product[];
  orders: Order[];
  settings: SiteSettings;
  categories?: Category[];
  landingPages?: LandingPageRecord[];
  variantTypes?: VariantLibraryType[];
  onSaveVariantType?: (variantType: VariantLibraryType) => Promise<void> | void;
  onDeleteVariantType?: (typeId: string) => Promise<void> | void;
  onAddCategory?: (category: Category) => void;
  onUpdateCategory?: (category: Category) => void;
  onDeleteCategory?: (categoryId: string) => void;
  onReorderCategories?: (categories: Category[]) => void;
  cartActivities?: CartActivity[];
  onUpdateCartActivityStatus?: (cartId: string, status: 'active' | 'converted' | 'abandoned') => void;
  onRefreshCartActivities?: () => void;
  onUpdateProduct: (product: Product) => void;
  onAddProduct: (product: Product) => void;
  onDeleteProduct: (productId: string) => void;
  onUpdateOrderStatus: (
    orderId: string,
    status: OrderStatus,
    courier?: string,
    tracking?: string,
    staff?: { id?: string; name?: string; role?: string },
    adminNotes?: string,
    trackingUrl?: string,
    options?: {
      returnDisposition?: ReturnStockDisposition;
      codCollected?: boolean;
      preservePayment?: boolean;
      timelineEvent?: any;
      extraUpdates?: Partial<Order>;
    }
  ) => void;
  onUpdateOrder?: (orderId: string, updates: Partial<Order>) => void;
  onAddOrder?: (newOrder: Order) => Promise<Order | void> | Order | void;
  onUpdateSettings: (settings: Partial<SiteSettings> | SiteSettings) => void | Promise<void>;
  currentRole: UserRole;
  currentStaff?: StaffUser | null;
  onNavigateToStore?: () => void;
  onPreviewTemplate?: (
    templateId: 'current' | 'softvally',
    draftConfig: import('../types').StorefrontTemplateConfig
  ) => void;
  onLandingPageSaved?: (page: LandingPageRecord) => void;
  onLandingPageDeleted?: (pageId: string) => void;
  onOpenLandingPageInStore?: (page: LandingPageRecord) => void;
  onLogout?: () => void;
  initialTab?: AdminTab;
  initialSettingsSubTab?: SettingsSubTab | 'footer';
  staffList?: StaffUser[];
  onUpdateStaffList?: (newList: StaffUser[]) => void;
  onUpdateCurrentStaff?: (staff: StaffUser) => void;
  ordersLoaded?: boolean;
  productsLoaded?: boolean;
}

export const AdminPortal: React.FC<AdminPortalProps> = ({
  products,
  orders,
  settings,
  categories: passedCategories,
  landingPages: passedLandingPages,
  variantTypes: passedVariantTypes,
  onSaveVariantType: passedOnSaveVariantType,
  onDeleteVariantType: passedOnDeleteVariantType,
  onAddCategory: passedOnAddCategory,
  onUpdateCategory: passedOnUpdateCategory,
  onDeleteCategory: passedOnDeleteCategory,
  onReorderCategories: passedOnReorderCategories,
  cartActivities,
  onUpdateCartActivityStatus,
  onRefreshCartActivities,
  onUpdateProduct,
  onAddProduct,
  onDeleteProduct,
  onUpdateOrderStatus,
  onUpdateOrder,
  onAddOrder,
  onUpdateSettings,
  currentRole,
  currentStaff: externalStaff,
  onNavigateToStore,
  onPreviewTemplate,
  onLandingPageSaved,
  onLandingPageDeleted,
  onOpenLandingPageInStore,
  onLogout,
  initialTab = 'overview',
  initialSettingsSubTab,
  staffList: passedStaffList,
  onUpdateStaffList,
  onUpdateCurrentStaff,
  ordersLoaded = true,
  productsLoaded = true,
}) => {
  // Navigation & View States
  const [pendingOrderSecuritySection, setPendingOrderSecuritySection] =
    useState<OrderSecuritySectionKey | null>(() => {
      try {
        const params = new URLSearchParams(window.location.search);
        return resolveOrderSecurityTargetSection(params.get('tab'), params.get('section'));
      } catch {
        return null;
      }
    });

  const [currentTab, setCurrentTab] = useState<AdminTab>(() => {
    try {
      const urlTab = parseAdminTabFromLocation(window.location.pathname, window.location.search);
      if (urlTab) {
        if (isMergedOrderSecurityTab(urlTab)) return MERGED_ORDER_SECURITY_TAB_ID;
        if (isRelocatedSettingsTab(urlTab)) return SETTINGS_MAIN_TAB_ID;
        if (isLegacyCostsTab(urlTab)) return ACCOUNTING_MAIN_TAB_ID;
        if (isMergedOffersCouponsTab(urlTab)) return MERGED_OFFERS_COUPONS_TAB_ID;
        if (isMergedPaymentsAdvanceTab(urlTab)) return MERGED_PAYMENTS_ADVANCE_TAB_ID;
        if (VALID_ADMIN_TABS.has(urlTab)) return urlTab as AdminTab;
        localStorage.setItem('kenax_admin_active_tab', 'overview');
        return 'overview';
      }
      const savedTab = resolveAdminTabAlias(localStorage.getItem('kenax_admin_active_tab'));
      if (savedTab) {
        if (isMergedOrderSecurityTab(savedTab)) return MERGED_ORDER_SECURITY_TAB_ID;
        if (isRelocatedSettingsTab(savedTab)) return SETTINGS_MAIN_TAB_ID;
        if (isLegacyCostsTab(savedTab)) return ACCOUNTING_MAIN_TAB_ID;
        if (isMergedOffersCouponsTab(savedTab)) return MERGED_OFFERS_COUPONS_TAB_ID;
        if (isMergedPaymentsAdvanceTab(savedTab)) return MERGED_PAYMENTS_ADVANCE_TAB_ID;
        if (VALID_ADMIN_TABS.has(savedTab)) return savedTab as AdminTab;
        localStorage.setItem('kenax_admin_active_tab', 'overview');
        return 'overview';
      }
    } catch {}
    const normalizedInitial = resolveAdminTabAlias(initialTab) as AdminTab;
    if (isMergedOrderSecurityTab(normalizedInitial)) return MERGED_ORDER_SECURITY_TAB_ID;
    if (isRelocatedSettingsTab(normalizedInitial)) return SETTINGS_MAIN_TAB_ID;
    if (isLegacyCostsTab(normalizedInitial)) return ACCOUNTING_MAIN_TAB_ID;
    if (isMergedOffersCouponsTab(normalizedInitial)) return MERGED_OFFERS_COUPONS_TAB_ID;
    if (isMergedPaymentsAdvanceTab(normalizedInitial)) return MERGED_PAYMENTS_ADVANCE_TAB_ID;
    return normalizedInitial && VALID_ADMIN_TABS.has(normalizedInitial) ? normalizedInitial : 'overview';
  });
  const [chatBotInitialChannel, setChatBotInitialChannel] = useState<string | null>(() => {
    try {
      const fromUrl = parseChatBotChannelFromLocation(window.location.pathname, window.location.search);
      if (fromUrl) return fromUrl;
      const rawSaved = String(localStorage.getItem('kenax_admin_active_tab') || '').trim().toLowerCase();
      if (rawSaved === 'whatsapp' || rawSaved === 'whatsapp-bot' || rawSaved === 'whatsapp-automation') {
        return 'whatsapp';
      }
    } catch {}
    return null;
  });
  const [chatBotManagementTarget, setChatBotManagementTarget] = useState<{
    tab?: 'orders' | 'unanswered' | 'knowledge' | 'memory' | 'settings';
    settingsSection?: 'engine' | 'negotiation' | 'rules';
    rulesSection?: 'quickReplies' | null;
    nonce?: number;
  } | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const sec = String(params.get('section') || '').trim().toLowerCase();
      if (
        sec === 'orders' ||
        sec === 'unanswered' ||
        sec === 'knowledge' ||
        sec === 'memory' ||
        sec === 'settings'
      ) {
        return { tab: sec, nonce: Date.now() };
      }
      if (sec === 'negotiation' || sec === 'rules') {
        return { tab: 'settings', settingsSection: sec, nonce: Date.now() };
      }
    } catch {}
    return null;
  });
  const [chatBotOpenConversationId, setChatBotOpenConversationId] = useState<string | null>(null);
  const [ordersInitialSearch, setOrdersInitialSearch] = useState<string>('');
  const [fraudInitialReport, setFraudInitialReport] = useState<CourierFraudReport | null>(null);
  const [pendingOpenOrderId, setPendingOpenOrderId] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get('tab');
      if (tab === 'orders' || tab === 'confirmed-orders') {
        return params.get('orderId') || null;
      }
    } catch {}
    return null;
  });
  const [pendingOrdersTabOverride, setPendingOrdersTabOverride] = useState<OrderTabId | null>(null);
  const [pendingOpenCreateOrder, setPendingOpenCreateOrder] = useState<boolean>(false);
  const [pendingInventoryFilter, setPendingInventoryFilter] = useState<string | null>(null);
  const [courierKhataInitialFilter, setCourierKhataInitialFilter] = useState<
    'all' | 'steadfast' | 'pathao' | 'redx' | 'carrybee'
  >(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const c = String(params.get('courier') || '').trim().toLowerCase();
      if (c === 'steadfast' || c === 'pathao' || c === 'redx' || c === 'carrybee') {
        return c;
      }
    } catch {}
    return 'all';
  });
  const [localReadNotifIds, setLocalReadNotifIds] = useState<Set<string>>(() => new Set());
  const [settingsSubTabOverride, setSettingsSubTabOverride] = useState<SettingsSubTab | 'footer' | undefined>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = resolveSettingsSubTabFromRoute(params.get('tab'), params.get('subtab'));
      if (fromUrl) return fromUrl;
      const savedTab = localStorage.getItem('kenax_admin_active_tab');
      const fromSaved = resolveSettingsSubTabFromRoute(savedTab);
      if (fromSaved) return fromSaved;
    } catch {}
    return resolveSettingsSubTabFromRoute(initialTab) || undefined;
  });
  const [offersCouponsSubTabOverride, setOffersCouponsSubTabOverride] = useState<OffersCouponsSubTab | undefined>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = resolveOffersCouponsSubTabFromRoute(params.get('tab'), params.get('subtab'));
      if (fromUrl) return fromUrl;
      const savedTab = localStorage.getItem('kenax_admin_active_tab');
      const fromSaved = resolveOffersCouponsSubTabFromRoute(savedTab);
      if (fromSaved) return fromSaved;
    } catch {}
    return resolveOffersCouponsSubTabFromRoute(initialTab) || undefined;
  });
  const [paymentsAdvanceSubTabOverride, setPaymentsAdvanceSubTabOverride] = useState<PaymentsAdvanceSubTab | undefined>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = resolvePaymentsAdvanceSubTabFromRoute(params.get('tab'), params.get('subtab'));
      if (fromUrl) return fromUrl;
      const savedTab = localStorage.getItem('kenax_admin_active_tab');
      const fromSaved = resolvePaymentsAdvanceSubTabFromRoute(savedTab);
      if (fromSaved) return fromSaved;
    } catch {}
    return resolvePaymentsAdvanceSubTabFromRoute(initialTab) || undefined;
  });
  const [focusedPermissionSection, setFocusedPermissionSection] = useState<string>('');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kenax_admin_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('kenax_admin_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  useEffect(() => {
    loadAdminScopedFonts();
  }, []);

  // Sync initialTab prop when passed explicitly (valid tabs only)
  useEffect(() => {
    const resolvedInitial = resolveAdminTabAlias(initialTab) as AdminTab;
    if (!resolvedInitial || !VALID_ADMIN_TABS.has(resolvedInitial)) return;
    if (isMergedOrderSecurityTab(resolvedInitial)) {
      const section = resolveOrderSecurityTargetSection(resolvedInitial);
      if (section) setPendingOrderSecuritySection(section);
      if (currentTab !== MERGED_ORDER_SECURITY_TAB_ID) {
        setCurrentTab(MERGED_ORDER_SECURITY_TAB_ID);
      }
      return;
    }
    if (isRelocatedSettingsTab(resolvedInitial)) {
      const subTab = resolveSettingsSubTabFromRoute(resolvedInitial);
      if (subTab) setSettingsSubTabOverride(subTab);
      if (currentTab !== SETTINGS_MAIN_TAB_ID) {
        setCurrentTab(SETTINGS_MAIN_TAB_ID);
      }
      return;
    }
    if (isLegacyCostsTab(resolvedInitial)) {
      if (currentTab !== ACCOUNTING_MAIN_TAB_ID) {
        setCurrentTab(ACCOUNTING_MAIN_TAB_ID);
      }
      return;
    }
    if (isMergedOffersCouponsTab(resolvedInitial)) {
      const subTab = resolveOffersCouponsSubTabFromRoute(resolvedInitial);
      if (subTab) setOffersCouponsSubTabOverride(subTab);
      if (currentTab !== MERGED_OFFERS_COUPONS_TAB_ID) {
        setCurrentTab(MERGED_OFFERS_COUPONS_TAB_ID);
      }
      return;
    }
    if (isMergedPaymentsAdvanceTab(initialTab)) {
      const subTab = resolvePaymentsAdvanceSubTabFromRoute(initialTab);
      if (subTab) {
        setPaymentsAdvanceSubTabOverride(subTab);
        savePaymentsAdvanceSubTab(subTab);
      }
      if (currentTab !== MERGED_PAYMENTS_ADVANCE_TAB_ID) {
        setCurrentTab(MERGED_PAYMENTS_ADVANCE_TAB_ID);
      }
      return;
    }
    if (initialTab !== currentTab) {
      setCurrentTab(initialTab);
    }
  }, [initialTab]);

  const [editingProductId, setEditingProductId] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('tab') === 'product-edit' ? params.get('id') : null;
    } catch {
      return null;
    }
  });
  const [performanceProductId, setPerformanceProductId] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('tab') === 'product-performance'
        ? params.get('product') || params.get('id')
        : null;
    } catch {
      return null;
    }
  });
  const [performanceCustomerKey, setPerformanceCustomerKey] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('tab') === 'customer-performance'
        ? params.get('customer') || params.get('id')
        : null;
    } catch {
      return null;
    }
  });
  const [performanceBrandId, setPerformanceBrandId] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('tab') === 'brand-performance'
        ? params.get('brand') || params.get('id')
        : null;
    } catch {
      return null;
    }
  });
  const [customerStaffNotes, setCustomerStaffNotes] = useState<CustomerStaffNote[]>([]);
  const [duplicateSourceProduct, setDuplicateSourceProduct] = useState<Product | null>(null);
  const [isProductEditorDirty, setIsProductEditorDirty] = useState(false);
  const [isCourierSettingsDirty, setIsCourierSettingsDirty] = useState(false);
  const [pendingTabNavigation, setPendingTabNavigation] = useState<AdminTab | null>(null);
  const [calculatorReturnContext, setCalculatorReturnContext] = useState<{
    editingProductId: string | null;
    duplicateSource: Product | null;
  } | null>(null);

  const navigateAdminTab = (
    requestedTab: AdminTab,
    options?: {
      replace?: boolean;
      bypassDirtyCheck?: boolean;
      extraParams?: Record<string, string | null | undefined>;
    }
  ) => {
    const aliasedTab = resolveAdminTabAlias(requestedTab);
    const isLegacyWaTab =
      requestedTab === ('whatsapp-automation' as any) ||
      requestedTab === ('whatsapp' as any) ||
      requestedTab === ('whatsapp-bot' as any);
    const effectiveRequestedTab = (aliasedTab || requestedTab) as AdminTab;
    const targetSecuritySection = isMergedOrderSecurityTab(effectiveRequestedTab)
      ? resolveOrderSecurityTargetSection(effectiveRequestedTab, options?.extraParams?.section)
      : null;
    const targetSettingsSubTab = isRelocatedSettingsTab(effectiveRequestedTab)
      ? resolveSettingsSubTabFromRoute(effectiveRequestedTab, options?.extraParams?.subtab)
      : null;
    const targetOffersCouponsSubTab = isMergedOffersCouponsTab(effectiveRequestedTab)
      ? resolveOffersCouponsSubTabFromRoute(effectiveRequestedTab, options?.extraParams?.subtab)
      : null;
    const targetPaymentsAdvanceSubTab = isMergedPaymentsAdvanceTab(effectiveRequestedTab)
      ? resolvePaymentsAdvanceSubTabFromRoute(effectiveRequestedTab, options?.extraParams?.subtab)
      : null;
    const nextTab: AdminTab = isMergedOrderSecurityTab(effectiveRequestedTab)
      ? MERGED_ORDER_SECURITY_TAB_ID
      : isRelocatedSettingsTab(effectiveRequestedTab)
        ? SETTINGS_MAIN_TAB_ID
        : isLegacyCostsTab(effectiveRequestedTab)
          ? ACCOUNTING_MAIN_TAB_ID
          : isMergedOffersCouponsTab(effectiveRequestedTab)
            ? MERGED_OFFERS_COUPONS_TAB_ID
            : isMergedPaymentsAdvanceTab(effectiveRequestedTab)
              ? MERGED_PAYMENTS_ADVANCE_TAB_ID
              : effectiveRequestedTab;
    const requestedChatChannel = isLegacyWaTab
      ? 'whatsapp'
      : options?.extraParams?.channel ?? null;

    if (!options?.bypassDirtyCheck && currentTab === 'product-edit' && nextTab !== 'product-edit' && isProductEditorDirty) {
      setPendingTabNavigation(nextTab);
      return;
    }
    if (
      !options?.bypassDirtyCheck &&
      (currentTab === 'delivery' || currentTab === 'courier-khata') &&
      nextTab !== currentTab &&
      isCourierSettingsDirty
    ) {
      setPendingTabNavigation(nextTab);
      return;
    }
    if (nextTab !== 'price-calculator') {
      setCalculatorReturnContext(null);
    }
    if (nextTab !== 'product-edit') {
      setEditingProductId(null);
      setDuplicateSourceProduct(null);
    }
    if (nextTab !== 'product-performance') {
      setPerformanceProductId(null);
    }
    if (nextTab !== 'customer-performance') {
      setPerformanceCustomerKey(null);
    }
    if (nextTab !== 'brand-performance') {
      setPerformanceBrandId(null);
    }
    if (targetSecuritySection) {
      setPendingOrderSecuritySection(targetSecuritySection);
    } else if (!isMergedOrderSecurityTab(nextTab)) {
      setPendingOrderSecuritySection(null);
    }
    if (targetSettingsSubTab) {
      setSettingsSubTabOverride(targetSettingsSubTab);
    } else if (!isRelocatedSettingsTab(nextTab)) {
      setSettingsSubTabOverride(undefined);
    }
    if (targetOffersCouponsSubTab) {
      setOffersCouponsSubTabOverride(targetOffersCouponsSubTab);
    } else if (!isMergedOffersCouponsTab(nextTab)) {
      setOffersCouponsSubTabOverride(undefined);
    }
    if (targetPaymentsAdvanceSubTab) {
      setPaymentsAdvanceSubTabOverride(targetPaymentsAdvanceSubTab);
      savePaymentsAdvanceSubTab(targetPaymentsAdvanceSubTab);
    } else if (!isMergedPaymentsAdvanceTab(nextTab)) {
      setPaymentsAdvanceSubTabOverride(undefined);
    }

    const isOrdersDestination = nextTab === 'orders' || nextTab === 'confirmed-orders';
    const clearedOrderListParams: Record<string, null> = isOrdersDestination
      ? {}
      : {
          status: null,
          q: null,
          date: null,
          from: null,
          to: null,
          test: null,
          sortBy: null,
          sortDir: null,
          page: null,
          limit: null,
          ipFilter: null,
          payment: null,
          channel: null,
          address: null,
          onlinePayment: null,
          adNetwork: null,
          siteUpdate: null,
          duplicates: null,
          orderCheck: null,
        };

    const extraParams: Record<string, string | null | undefined> = {
      id: nextTab === 'product-edit' ? (options?.extraParams?.id ?? null) : null,
      product: nextTab === 'product-performance' ? (options?.extraParams?.product ?? null) : null,
      ptab: nextTab === 'product-performance' ? (options?.extraParams?.ptab ?? null) : null,
      customer: nextTab === 'customer-performance' ? (options?.extraParams?.customer ?? null) : null,
      brand: nextTab === 'brand-performance' ? (options?.extraParams?.brand ?? null) : null,
      orderId: isOrdersDestination ? (options?.extraParams?.orderId ?? null) : null,
      orderMode: isOrdersDestination ? (options?.extraParams?.orderMode ?? null) : null,
      lpId: nextTab === 'landing-pages' ? (options?.extraParams?.lpId ?? null) : null,
      lpTab: nextTab === 'landing-pages' ? (options?.extraParams?.lpTab ?? null) : null,
      subtab:
        nextTab === SETTINGS_MAIN_TAB_ID
          ? (targetSettingsSubTab ?? options?.extraParams?.subtab ?? null)
          : nextTab === MERGED_OFFERS_COUPONS_TAB_ID
            ? (targetOffersCouponsSubTab ?? options?.extraParams?.subtab ?? null)
            : nextTab === MERGED_PAYMENTS_ADVANCE_TAB_ID
              ? (targetPaymentsAdvanceSubTab ?? options?.extraParams?.subtab ?? null)
              : null,
      ...clearedOrderListParams,
      ...(requestedChatChannel ? { channel: requestedChatChannel } : {}),
      ...(options?.extraParams || {}),
    };
    if (nextTab === 'chat-bot') {
      setChatBotInitialChannel(requestedChatChannel);
    }

    try {
      const nextUrl = buildAdminUrlWithDestination(window.location.href, {
        tab: nextTab,
        section: nextTab === 'delivery' ? (options?.extraParams?.section as any) : null,
        extraParams,
      });
      const currentNavId = getCurrentNavId();
      if (currentNavId) {
        saveNavViewSnapshot(currentNavId, {
          view: 'admin-dashboard',
          tab: currentTab,
        });
      }
      if (options?.replace) {
        replaceNavHistory(nextUrl, {
          routeKey: `admin:${nextTab}`,
          extraState: { adminTab: nextTab },
        });
      } else {
        pushNavHistory(nextUrl, {
          routeKey: `admin:${nextTab}`,
          extraState: { adminTab: nextTab },
          snapshotBeforeLeave: { view: 'admin-dashboard', tab: currentTab },
        });
      }
    } catch {}

    if (
      nextTab !== 'product-edit' &&
      nextTab !== 'product-performance' &&
      nextTab !== 'customer-performance' &&
      nextTab !== 'brand-performance'
    ) {
      recordAdminTabVisit(nextTab, currentStaff, activeRole);
    }

    setCurrentTab(nextTab);
  };

  // Canonicalize initial Admin URL once on mount without clobbering browser history on subsequent transitions
  const didInitAdminUrlRef = useRef(false);
  useEffect(() => {
    if (didInitAdminUrlRef.current) return;
    didInitAdminUrlRef.current = true;
    try {
      const params = new URLSearchParams(window.location.search);
      const initUrl = buildAdminUrlWithDestination(window.location.href, {
        tab: currentTab,
        extraParams: {
          id: currentTab === 'product-edit' ? (editingProductId || params.get('id')) : null,
          product: currentTab === 'product-performance' ? (performanceProductId || params.get('product')) : null,
          ptab: currentTab === 'product-performance' ? params.get('ptab') : null,
          customer: currentTab === 'customer-performance' ? (performanceCustomerKey || params.get('customer')) : null,
          brand: currentTab === 'brand-performance' ? (performanceBrandId || params.get('brand')) : null,
          orderId: (currentTab === 'orders' || currentTab === 'confirmed-orders') ? params.get('orderId') : null,
          orderMode: (currentTab === 'orders' || currentTab === 'confirmed-orders') ? params.get('orderMode') : null,
          lpId: currentTab === 'landing-pages' ? params.get('lpId') : null,
          lpTab: currentTab === 'landing-pages' ? params.get('lpTab') : null,
          channel: currentTab === 'chat-bot' ? (chatBotInitialChannel || params.get('channel')) : null,
          section:
            currentTab === 'chat-bot-management'
              ? (params.get('section') || null)
              : undefined,
          subtab:
            currentTab === SETTINGS_MAIN_TAB_ID
              ? (settingsSubTabOverride || params.get('subtab') || null)
              : currentTab === MERGED_OFFERS_COUPONS_TAB_ID
                ? (offersCouponsSubTabOverride || params.get('subtab') || null)
                : currentTab === MERGED_PAYMENTS_ADVANCE_TAB_ID
                  ? (paymentsAdvanceSubTabOverride || params.get('subtab') || null)
                  : null,
        },
      });
      ensureInitialHistoryId(`admin:${currentTab}`);
      replaceNavHistory(initUrl, {
        routeKey: `admin:${currentTab}`,
        extraState: { adminTab: currentTab },
        snapshotPatch: { view: 'admin-dashboard', tab: currentTab },
      });
    } catch {}
  }, []);

  // Sync admin tab, detail IDs, and scroll position on browser Back/Forward
  useEffect(() => {
    const onAdminPopState = (event: PopStateEvent) => {
      try {
        const pathname = (window.location.pathname || '').toLowerCase().replace(/\/$/, '');
        const hash = (window.location.hash || '').toLowerCase();
        const params = new URLSearchParams(window.location.search);
        const urlView = params.get('view');
        const isStillAdmin =
          isAdminRoutePath(pathname) ||
          hash === '#admin' ||
          urlView === 'admin' ||
          urlView === 'admin-dashboard';
        if (!isStillAdmin) return;

        const urlTab = parseAdminTabFromLocation(window.location.pathname, window.location.search);
        if (urlTab && VALID_ADMIN_TABS.has(urlTab)) {
          const isMergedTarget = isMergedOrderSecurityTab(urlTab);
          const isSettingsTarget = isRelocatedSettingsTab(urlTab);
          const isLegacyCostsTarget = isLegacyCostsTab(urlTab);
          const isOffersCouponsTarget = isMergedOffersCouponsTab(urlTab);
          const isPaymentsAdvanceTarget = isMergedPaymentsAdvanceTab(urlTab);
          const nextTab: AdminTab = isMergedTarget
            ? MERGED_ORDER_SECURITY_TAB_ID
            : isSettingsTarget
              ? SETTINGS_MAIN_TAB_ID
              : isLegacyCostsTarget
                ? ACCOUNTING_MAIN_TAB_ID
                : isOffersCouponsTarget
                  ? MERGED_OFFERS_COUPONS_TAB_ID
                  : isPaymentsAdvanceTarget
                    ? MERGED_PAYMENTS_ADVANCE_TAB_ID
                    : (urlTab as AdminTab);
          if (isMergedTarget) {
            setPendingOrderSecuritySection(
              resolveOrderSecurityTargetSection(urlTab, params.get('section'))
            );
          } else {
            setPendingOrderSecuritySection(null);
          }
          if (isSettingsTarget) {
            setSettingsSubTabOverride(
              resolveSettingsSubTabFromRoute(urlTab, params.get('subtab')) || undefined
            );
          } else {
            setSettingsSubTabOverride(undefined);
          }
          if (isOffersCouponsTarget) {
            setOffersCouponsSubTabOverride(
              resolveOffersCouponsSubTabFromRoute(urlTab, params.get('subtab')) || undefined
            );
          } else {
            setOffersCouponsSubTabOverride(undefined);
          }
          if (isPaymentsAdvanceTarget) {
            setPaymentsAdvanceSubTabOverride(
              resolvePaymentsAdvanceSubTabFromRoute(urlTab, params.get('subtab')) || undefined
            );
          } else {
            setPaymentsAdvanceSubTabOverride(undefined);
          }
          setEditingProductId(nextTab === 'product-edit' ? params.get('id') : null);
          setPerformanceProductId(
            nextTab === 'product-performance' ? (params.get('product') || params.get('id')) : null
          );
          setPerformanceCustomerKey(
            nextTab === 'customer-performance' ? (params.get('customer') || params.get('id')) : null
          );
          setPerformanceBrandId(
            nextTab === 'brand-performance' ? (params.get('brand') || params.get('id')) : null
          );
          setPendingOpenOrderId(
            nextTab === 'orders' || nextTab === 'confirmed-orders' ? params.get('orderId') : null
          );
          if (nextTab === 'chat-bot') {
            setChatBotInitialChannel(
              parseChatBotChannelFromLocation(window.location.pathname, window.location.search)
            );
          }
          if (nextTab === 'chat-bot-management') {
            const sec = String(params.get('section') || '').trim().toLowerCase();
            if (
              sec === 'orders' ||
              sec === 'unanswered' ||
              sec === 'knowledge' ||
              sec === 'memory' ||
              sec === 'settings'
            ) {
              setChatBotManagementTarget({ tab: sec, nonce: Date.now() });
            } else if (sec === 'negotiation' || sec === 'rules') {
              setChatBotManagementTarget({ tab: 'settings', settingsSection: sec, nonce: Date.now() });
            }
          }
          setCurrentTab((prev) => (prev === nextTab ? prev : nextTab));
        }

        const snap = loadNavViewSnapshot((event.state as any)?.__knxNavId || getCurrentNavId());
        if (snap) {
          restoreNavScroll(snap.scrollY ?? 0, snap.mainScrollTop ?? 0);
        }
      } catch {}
    };
    window.addEventListener('popstate', onAdminPopState);
    return () => window.removeEventListener('popstate', onAdminPopState);
  }, []);

  // Persist active tab in localStorage & scroll to top ONLY on forward clicks (never during popstate restore)
  useEffect(() => {
    const isDeliveryParcelRefresh =
      currentTab === 'delivery' &&
      (new URLSearchParams(window.location.search).get('section') === 'parcel-tracking' ||
        window.location.hash.toLowerCase() === '#parcel-tracking');

    if (!isDeliveryParcelRefresh && !isPopStateRestoreActive()) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      const mainEl = document.querySelector('main');
      if (mainEl) mainEl.scrollTop = 0;
    }

    try {
      localStorage.setItem('kenax_admin_active_tab', currentTab);
    } catch {}
  }, [currentTab]);

  // Cart Activities state (hydrated live from Cloud Firestore)
  const [internalCartActivities, setInternalCartActivities] = useState<CartActivity[]>([]);

  const hasParentCartSync = Boolean(onRefreshCartActivities);

  const loadCartActivities = async () => {
    const items = await getCartActivitiesFromDB();
    setInternalCartActivities(items || []);
  };

  // Scope Cart Activities subscription strictly to the Cart Activities tab & permitted staff
  const cartGuardRole: UserRole =
    externalStaff?.role || loadStaffSession()?.role || currentRole || 'customer';
  const needsCartActivitiesSync =
    currentTab === 'cart-activities' &&
    cartGuardRole !== 'customer' &&
    hasPermission(
      cartGuardRole,
      getEffectiveRolePermissions(cartGuardRole),
      'orders.cart_activities'
    );
  useEffect(() => {
    if (!needsCartActivitiesSync) return;

    let isMounted = true;
    let snapshotReceived = false;
    const unsub = subscribeToCartActivities((liveCarts) => {
      snapshotReceived = true;
      if (isMounted && liveCarts) {
        setInternalCartActivities(liveCarts);
      }
    });
    const fallbackTimer = window.setTimeout(() => {
      if (isMounted && !snapshotReceived) {
        loadCartActivities().catch(() => {});
      }
    }, 1500);
    return () => {
      isMounted = false;
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, [needsCartActivitiesSync]);

  const rawCartsList = internalCartActivities.length > 0
    ? internalCartActivities
    : cartActivities || [];
  const activeCartsList = rawCartsList.filter((c) => c && c.items && c.items.length > 0 && (c.totalItems === undefined || c.totalItems > 0));
  const liveCartsCount = activeCartsList.filter((c) => c.status === 'active').length;

  const handleRefreshCartActivities = () => {
    if (onRefreshCartActivities) {
      onRefreshCartActivities();
    } else {
      loadCartActivities();
    }
  };

  const handleUpdateCartStatus = async (
    cartId: string,
    status: 'active' | 'converted' | 'abandoned' | 'contacted',
    extra?: { notes?: string; lastFollowUpBy?: string; lastFollowUpAt?: string }
  ) => {
    if (onUpdateCartActivityStatus) {
      onUpdateCartActivityStatus(cartId, status as any);
    }
    await updateCartActivityStatusInDB(cartId, status, extra);
    setInternalCartActivities((prev) =>
      prev.map((c) =>
        c.id === cartId
          ? {
              ...c,
              status,
              updatedAt: new Date().toISOString(),
              ...(extra || {}),
            }
          : c
      )
    );
  };

  const handleDeleteCartActivity = async (cartId: string) => {
    await deleteCartActivityFromDB(cartId);
    setInternalCartActivities((prev) => prev.filter((c) => c.id !== cartId));
  };

  const handleConvertCartToManualOrder = async (cart: CartActivity) => {
    const newOrderId = await generateNextOrderId('KB');
    const configuredInside = Array.isArray(settings.deliveryZones)
      ? settings.deliveryZones.find((z) => z.id === 'inside_dhaka' || String(z.name || '').toLowerCase().includes('inside dhaka'))?.charge
      : undefined;
    const deliveryFee = configuredInside ?? settings.deliveryInsideDhaka ?? settings.insideDhakaDeliveryFee ?? 60;
    const cartItemsList = Array.isArray(cart?.items) ? cart.items : [];
    const itemsTotal = cartItemsList.reduce((sum, it) => sum + (it.price || 0) * (it.quantity || 1), 0);

    const newOrder: Order = {
      id: newOrderId,
      customerId:
        cart.userId && !String(cart.userId).startsWith('staff-cust-')
          ? cart.userId
          : `cust-phone-${String(cart.customerPhone || '01700000000').replace(/\D/g, '')}`,
      customerName: cart.customerName || 'Customer',
      customerEmail: sanitizeCustomerEmailForStorage(cart.customerEmail),
      customerMobile: cart.customerPhone || '01700000000',
      deliveryName: cart.customerName || 'Customer',
      deliveryMobile: cart.customerPhone || '01700000000',
      division: 'Dhaka',
      district: 'Dhaka',
      upazila: 'Dhaka Sadar',
      area: 'Dhaka City',
      fullAddress: cart.customerLocation || 'Address via Cart Follow-up (Dhaka)',
      items: cartItemsList.map((it) => ({
        productId: it.productId,
        productName: it.name,
        productImage: it.image,
        quantity: it.quantity,
        price: it.price,
        total: it.price * it.quantity,
      })),
      subtotal: itemsTotal,
      deliveryCharge: deliveryFee,
      discount: 0,
      totalAmount: itemsTotal + deliveryFee,
      paymentMethod: 'Cash on Delivery',
      paymentStatus: 'Pending Verification',
      orderStatus: 'Pending',
      timeline: [
        {
          status: 'Pending',
          timestamp: new Date().toISOString(),
          note: `Order converted from live Cart Activity #${cart.id.slice(-6)} by ${currentStaff?.name || 'Admin'}`,
          updatedBy: currentStaff?.name || 'Staff Admin',
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      orderSource: 'manual',
      isAiBotOrder: false,
      source: 'Cart Conversion (Admin)',
      sourceChannel: 'Cart Conversion (Admin)',
      createdByStaffId: currentStaff?.id,
      createdByStaffName: currentStaff?.name,
      createdByStaffRole: activeRole,
    };

    if (onAddOrder) {
      await onAddOrder(newOrder);
    } else {
      await saveOrderToDB(newOrder);
    }
    handleUpdateCartStatus(cart.id, 'converted', {
      notes: `Converted to Order #${newOrderId} by ${currentStaff?.name || 'Admin'}`,
      lastFollowUpBy: currentStaff?.name || 'Admin',
      lastFollowUpAt: new Date().toISOString(),
    });
    recordAuditLog(
      'Cart Converted to Order',
      'orders',
      newOrderId,
      `Converted cart #${cart.id} for ${cart.customerName} into new Order #${newOrderId} (৳${newOrder.totalAmount})`
    );
  };

  // Active Authenticated Staff (hydrated exclusively from Cloud Firestore & passwordless session)
  const [staffList, setStaffList] = useState<StaffUser[]>(() => {
    if (passedStaffList && passedStaffList.length > 0) return passedStaffList.map(stripStaffSecrets);
    return [];
  });

  useEffect(() => {
    if (passedStaffList && passedStaffList.length > 0) {
      setStaffList(passedStaffList.map(stripStaffSecrets));
    }
  }, [passedStaffList]);

  const [authenticatedStaff, setAuthenticatedStaff] = useState<StaffUser | null>(() => {
    if (externalStaff) return stripStaffSecrets(externalStaff);
    return loadStaffSession();
  });

  const [currentStaff, setCurrentStaff] = useState<StaffUser | null>(() => {
    return externalStaff ? stripStaffSecrets(externalStaff) : authenticatedStaff;
  });

  useEffect(() => {
    if (externalStaff) {
      const clean = stripStaffSecrets(externalStaff);
      setCurrentStaff(clean);
      setAuthenticatedStaff(clean);
    }
  }, [externalStaff]);

  const hasActiveSuperAdminAuth =
    authenticatedStaff?.role === 'super_admin' &&
    authenticatedStaff.isActive !== false &&
    authenticatedStaff.status !== 'suspended' &&
    !authenticatedStaff.isRemoved;

  // Change Password Modal State
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [currentStaffPassword, setCurrentStaffPassword] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [confirmStaffPassword, setConfirmStaffPassword] = useState('');
  const [passwordChangeMsg, setPasswordChangeMsg] = useState<string | null>(null);

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentStaff) return;
    if (!currentStaffPassword) {
      setPasswordChangeMsg('Please enter your current password.');
      return;
    }
    if (newStaffPassword.length < 6) {
      setPasswordChangeMsg('New password must be at least 6 characters.');
      return;
    }
    if (newStaffPassword !== confirmStaffPassword) {
      setPasswordChangeMsg('New passwords do not match.');
      return;
    }
    try {
      await changeStaffPasswordInDB(currentStaffPassword, newStaffPassword);
      const safeSession = stripStaffSecrets(currentStaff);
      setCurrentStaff(safeSession);
      saveStaffSession(safeSession, { preserveExpiry: true });
      setPasswordChangeMsg('Password updated securely! All account data preserved.');
      setTimeout(() => {
        setIsChangePasswordOpen(false);
        setPasswordChangeMsg(null);
        setCurrentStaffPassword('');
        setNewStaffPassword('');
        setConfirmStaffPassword('');
      }, 1500);
    } catch (err: any) {
      setPasswordChangeMsg(err?.message || 'Failed to update password.');
    }
  };

  // Effective Role — NEVER defaults to 'super_admin' when unauthenticated
  const activeRole: UserRole = currentStaff?.role || currentRole || 'customer';

  // ============================================================================
  // LIVE STAFF PRESENCE, ORDER LOCK COORDINATION & NEW ORDER ARRIVAL ALERTS
  // ============================================================================
  const [staffPresenceMap, setStaffPresenceMap] = useState<Record<string, StaffPresenceRecord>>({});
  const [allOrderPresencesMap, setAllOrderPresencesMap] = useState<Record<string, OrderPresenceRecord>>({});
  const [presenceNowTick, setPresenceNowTick] = useState<number>(() => Date.now());
  const [lockErrorToast, setLockErrorToast] = useState<string | null>(null);
  const [liveNewOrdersCount, setLiveNewOrdersCount] = useState<number>(0);
  const [takeoverRespondingOrderId, setTakeoverRespondingOrderId] = useState<string | null>(null);

  // 30-second staff online presence heartbeat
  useEffect(() => {
    if (!currentStaff?.id) return;
    let isMounted = true;
    const ping = () => {
      if (!isMounted) return;
      sendStaffPresenceHeartbeat(currentStaff).catch(() => {});
    };
    ping();
    const timer = window.setInterval(ping, STAFF_HEARTBEAT_INTERVAL_MS);
    const onVis = () => {
      if (document.visibilityState === 'visible') ping();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      isMounted = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [currentStaff?.id, currentStaff?.name, currentStaff?.role, currentStaff?.avatar]);

  // Live Firestore subscriptions for team presence and order lock coordination
  useEffect(() => {
    if (!currentStaff?.id) return;
    const unsubStaff = subscribeToStaffPresence((map) => {
      setStaffPresenceMap(map);
    });
    const unsubOrders = subscribeToAllOrderPresences((map) => {
      setAllOrderPresencesMap(map);
    });
    return () => {
      unsubStaff();
      unsubOrders();
    };
  }, [currentStaff?.id]);

  // Listen for data-layer OrderLockedError events across any order mutation
  useEffect(() => {
    const onLockErr = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.message) {
        setLockErrorToast(String(detail.message));
      }
    };
    window.addEventListener('kenax:order-locked-error', onLockErr as EventListener);
    return () => window.removeEventListener('kenax:order-locked-error', onLockErr as EventListener);
  }, []);

  useEffect(() => {
    if (!lockErrorToast) return;
    const t = window.setTimeout(() => setLockErrorToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [lockErrorToast]);

  // Live new-order detection (fires badge + soft chime only for newly arriving orders after initial load)
  const knownOrderIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!ordersLoaded) return;
    const realOrders = orders.filter((o) => o && o.id && !o.isIncompleteOrder);
    if (knownOrderIdsRef.current === null) {
      knownOrderIdsRef.current = new Set(realOrders.map((o) => o.id));
      return;
    }
    let newlyArrived = 0;
    for (const o of realOrders) {
      if (!knownOrderIdsRef.current.has(o.id)) {
        knownOrderIdsRef.current.add(o.id);
        newlyArrived += 1;
      }
    }
    if (newlyArrived > 0) {
      setLiveNewOrdersCount((prev) => prev + newlyArrived);
      if (settings.orderSecuritySettings?.newOrderSoundEnabled !== false) {
        playNewOrderSoftChime();
      }
    }
  }, [orders, ordersLoaded, settings.orderSecuritySettings?.newOrderSoundEnabled]);

  const liveTeamPresence: LiveTeamMemberStatus[] = useMemo(
    () =>
      buildLiveTeamPresenceList({
        staffList,
        presenceMap: staffPresenceMap,
        orders,
        currentStaff,
        nowMs: presenceNowTick,
      }),
    [staffList, staffPresenceMap, orders, currentStaff, presenceNowTick]
  );

  // Incoming takeover request targeted at the currently logged-in staff member
  const activeIncomingTakeover = useMemo(() => {
    if (!currentStaff?.id) return null;
    for (const rec of Object.values(allOrderPresencesMap)) {
      const req = rec?.takeoverRequest;
      if (!req || req.toStaffId !== currentStaff.id) continue;
      if (!isTakeoverRequestPending(req, presenceNowTick)) continue;
      const ord = orders.find((o) => o.id === rec.orderId);
      const activeLock = ord ? getOrderActiveLock(ord, presenceNowTick) : null;
      if (!activeLock || activeLock.staffId !== currentStaff.id) continue;
      return {
        orderId: rec.orderId,
        orderLabel: ord?.siteOrderNumber || rec.orderId,
        request: req,
      };
    }
    return null;
  }, [allOrderPresencesMap, currentStaff?.id, orders, presenceNowTick]);

  // First-in-line wait queue notification when an order becomes free (30s entry window)
  const activeWaitQueueTurn = useMemo(() => {
    if (!currentStaff?.id) return null;
    for (const rec of Object.values(allOrderPresencesMap)) {
      const queue = Array.isArray(rec?.waitQueue) ? rec.waitQueue : [];
      if (queue.length === 0) continue;
      const head = queue[0];
      if (!head || head.staffId !== currentStaff.id) continue;
      const ord = orders.find((o) => o.id === rec.orderId);
      if (!ord) continue;
      const activeLock = getOrderActiveLock(ord, presenceNowTick);
      if (activeLock) continue; // Still locked
      const notifiedMs = head.notifiedAt ? Date.parse(head.notifiedAt) : presenceNowTick;
      const remainingMs = Math.max(0, WAIT_QUEUE_TURN_TTL_MS - (presenceNowTick - notifiedMs));
      if (head.notifiedAt && remainingMs <= 0) continue;
      return {
        orderId: rec.orderId,
        orderLabel: ord.siteOrderNumber || rec.orderId,
        remainingSec: Math.max(1, Math.ceil(remainingMs / 1000)),
      };
    }
    return null;
  }, [allOrderPresencesMap, currentStaff?.id, orders, presenceNowTick]);

  // Auto-advance expired 30s wait-queue turns on free orders
  useEffect(() => {
    if (!currentStaff?.id) return;
    for (const rec of Object.values(allOrderPresencesMap)) {
      const queue = Array.isArray(rec?.waitQueue) ? rec.waitQueue : [];
      if (queue.length === 0) continue;
      const head = queue[0];
      if (!head?.notifiedAt) continue;
      const ord = orders.find((o) => o.id === rec.orderId);
      if (!ord || getOrderActiveLock(ord, presenceNowTick)) continue;
      const notifiedMs = Date.parse(head.notifiedAt);
      if (Number.isFinite(notifiedMs) && presenceNowTick - notifiedMs >= WAIT_QUEUE_TURN_TTL_MS) {
        advanceExpiredWaitQueueTurn(rec.orderId).catch(() => {});
      }
    }
  }, [allOrderPresencesMap, currentStaff?.id, orders, presenceNowTick]);

  // Periodic live clock tick (1s when takeover/wait-queue countdown active, otherwise 15s)
  const hasLiveCountdown = Boolean(activeIncomingTakeover || activeWaitQueueTurn);
  useEffect(() => {
    const intervalMs = hasLiveCountdown ? 1000 : 15_000;
    const timer = window.setInterval(() => {
      setPresenceNowTick(Date.now());
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [hasLiveCountdown]);

  // Sub-entity states (hydrated from Cloud Firestore, never stale browser localStorage caches)
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [totalCustomersCount, setTotalCustomersCount] = useState<number | null>(null);

  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [rolePermissionsConfig, setRolePermissionsConfig] = useState<RolePermissionsConfig | null>(null);

  useEffect(() => {
    return subscribeToRolePermissions((cfg) => {
      setRolePermissionsConfig(cfg);
    });
  }, []);

  const [stockLogs, setStockLogs] = useState<StockLog[]>([]);

  const [notifications, setNotifications] = useState<AdminNotification[]>([]);

  const [coupons, setCoupons] = useState<Coupon[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem('kenax_coupons');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      } catch {
        // fallback to defaults
      }
    }
    return [];
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem('kenax_coupons', JSON.stringify(coupons));
    } catch {
      // ignore storage quota errors
    }
  }, [coupons]);

  // Prompt 124: Hydrate coupons from Firestore so generated/renewed coupons persist across reloads & devices
  useEffect(() => {
    let active = true;
    void getCouponsFromDB()
      .then((dbCoupons) => {
        if (!active || dbCoupons.length === 0) return;
        setCoupons((prev) => {
          const byId = new Map<string, Coupon>();
          for (const c of prev) {
            if (c?.id) byId.set(c.id, c);
          }
          for (const c of dbCoupons) {
            if (c?.id) byId.set(c.id, c);
          }
          return Array.from(byId.values());
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const persistAddCoupon = useCallback(
    async (c: Coupon) => {
      setCoupons((prev) => [c, ...prev.filter((item) => item.id !== c.id)]);
      await saveCouponToDB(c);
      const discText =
        c.discountType === 'fixed' || c.discountAmount
          ? `৳${c.discountAmount ?? c.discountValue ?? 0} flat`
          : `${c.discountPercent ?? c.discountValue ?? 0}%`;
      recordAuditLog('Coupon Created', 'coupons', c.code, `Created coupon ${c.code} (${discText} discount)`);
      triggerTelegramCouponWorkflow({
        coupon: c,
        action: 'create',
        staffUser: currentStaff,
      }).catch((err) => console.error('[Telegram Coupon Workflow Error]:', err));
    },
    [currentStaff]
  );

  const persistUpdateCoupon = useCallback(async (updated: Coupon) => {
    setCoupons((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    await saveCouponToDB(updated);
    const discText =
      updated.discountType === 'fixed' || updated.discountAmount
        ? `৳${updated.discountAmount ?? updated.discountValue ?? 0} flat`
        : `${updated.discountPercent ?? updated.discountValue ?? 0}%`;
    recordAuditLog(
      'Coupon Updated',
      'coupons',
      updated.code,
      `Updated coupon ${updated.code} (${discText}, ${updated.isActive ? 'Active' : 'Disabled'})`
    );
  }, []);

  const persistDeleteCoupon = useCallback(
    async (id: string) => {
      const cpn = coupons.find((c) => c.id === id);
      setCoupons((prev) => prev.filter((c) => c.id !== id));
      await deleteCouponFromDB(id);
      if (cpn) {
        recordAuditLog('Coupon Deleted', 'coupons', cpn.code, `Deleted promo coupon ${cpn.code}`);
      }
    },
    [coupons]
  );

  const [internalCategories, setInternalCategories] = useState<Category[]>([]);

  const categories = Array.isArray(passedCategories) ? passedCategories : internalCategories;

  const handlePersistCategories = (updatedCats: Category[]) => {
    setInternalCategories(updatedCats);
  };

  const [internalVariantTypes, setInternalVariantTypes] = useState<VariantLibraryType[]>(DEFAULT_VARIANT_TYPES);
  const needsVariantTypesSync =
    currentTab === 'variants' || currentTab === 'products' || currentTab === 'product-edit';
  useEffect(() => {
    if (passedVariantTypes && passedVariantTypes.length > 0) return;
    if (!needsVariantTypesSync) return;
    let isMounted = true;
    let snapshotReceived = false;
    if (hasActiveSuperAdminAuth || activeRole === 'super_admin' || activeRole === 'admin') {
      ensureDefaultVariantTypesSeeded().catch(() => {});
    }
    const unsub = subscribeToVariantTypes((live) => {
      snapshotReceived = true;
      if (isMounted && live && live.length > 0) {
        setInternalVariantTypes(live);
      }
    });
    const timer = window.setTimeout(() => {
      if (isMounted && !snapshotReceived) {
        getVariantTypesFromDB()
          .then((list) => {
            if (isMounted && list && list.length > 0) setInternalVariantTypes(list);
          })
          .catch(() => {});
      }
    }, 1500);
    return () => {
      isMounted = false;
      window.clearTimeout(timer);
      unsub();
    };
  }, [passedVariantTypes, needsVariantTypesSync]);

  const variantTypes =
    passedVariantTypes && passedVariantTypes.length > 0 ? passedVariantTypes : internalVariantTypes;

  const handleSaveVariantType = async (variantType: VariantLibraryType) => {
    if (passedOnSaveVariantType) {
      await passedOnSaveVariantType(variantType);
      return;
    }
    setInternalVariantTypes((prev) => {
      const exists = prev.some((v) => v.id === variantType.id);
      return exists ? prev.map((v) => (v.id === variantType.id ? variantType : v)) : [...prev, variantType];
    });
    await saveVariantTypeToDB(variantType);
  };

  const handleDeleteVariantType = async (typeId: string) => {
    if (passedOnDeleteVariantType) {
      await passedOnDeleteVariantType(typeId);
      return;
    }
    setInternalVariantTypes((prev) => prev.filter((v) => v.id !== typeId));
    await deleteVariantTypeFromDB(typeId);
  };

  // Brands Master Library (Firestore single source of truth merged seamlessly with existing product brands)
  const [storedBrands, setStoredBrands] = useState<BrandRecord[]>([]);
  const [brandsHydrated, setBrandsHydrated] = useState(false);

  const needsBrandsSync =
    currentTab === 'brands' ||
    currentTab === 'brand-performance' ||
    currentTab === 'products' ||
    currentTab === 'product-edit';
  useEffect(() => {
    if (!needsBrandsSync) return;
    let isMounted = true;
    let snapshotReceived = false;
    const unsub = subscribeToBrands((live) => {
      snapshotReceived = true;
      if (isMounted) {
        setStoredBrands(live || []);
        setBrandsHydrated(true);
      }
    });
    const timer = window.setTimeout(() => {
      if (isMounted && !snapshotReceived) {
        getBrandsFromDB()
          .then((list) => {
            if (isMounted) {
              if (list && list.length > 0) setStoredBrands(list);
              setBrandsHydrated(true);
            }
          })
          .catch(() => {
            if (isMounted) setBrandsHydrated(true);
          });
      }
    }, 1500);
    return () => {
      isMounted = false;
      window.clearTimeout(timer);
      unsub();
    };
  }, [needsBrandsSync]);

  const brands = useMemo(
    () => mergeBrandsWithProducts(storedBrands, products),
    [storedBrands, products]
  );

  // One-time / incremental seeding: persist every distinct existing product brand into Firestore library without altering any product
  useEffect(() => {
    if (!brandsHydrated || products.length === 0) return;
    const canSeed =
      hasActiveSuperAdminAuth ||
      activeRole === 'super_admin' ||
      activeRole === 'admin' ||
      activeRole === 'manager';
    if (!canSeed) return;

    const extractedNames = extractDistinctProductBrands(products);
    if (extractedNames.length === 0) return;

    const storedKeys = new Set(storedBrands.map((b) => normalizeBrandKey(b.name)));
    const nowIso = new Date().toISOString();
    const missing: BrandRecord[] = extractedNames
      .filter((name) => !storedKeys.has(normalizeBrandKey(name)))
      .map((name) => ({
        id: buildBrandId(name),
        name,
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      }));
    if (missing.length === 0) return;

    seedMissingBrandsToDB(missing).catch(() => {});
  }, [brandsHydrated, products, storedBrands, hasActiveSuperAdminAuth, activeRole]);

  // Part B2: Super-Admin-only IP Management (single store block list + Firestore rules)
  const [blockedIps, setBlockedIps] = useState<BlockedIpEntry[]>([]);
  const [ipBlockingRules, setIpBlockingRules] = useState<IpBlockingRule[]>([]);

  const needsIpSecuritySync =
    isMergedOrderSecurityTab(currentTab) ||
    currentTab === 'orders' ||
    currentTab === 'confirmed-orders';
  useEffect(() => {
    if (activeRole !== 'super_admin' && !hasActiveSuperAdminAuth) {
      setBlockedIps([]);
      setIpBlockingRules([]);
      return;
    }
    if (!needsIpSecuritySync) return;
    const unsubIps = subscribeToBlockedIps((list) => setBlockedIps(list));
    const unsubRules = subscribeToIpBlockingRules((list) => setIpBlockingRules(list));
    seedDefaultIpBlockingRulesIfEmpty(currentStaff?.name || 'Super Admin').catch(() => {});
    return () => {
      unsubIps();
      unsubRules();
    };
  }, [activeRole, hasActiveSuperAdminAuth, currentStaff?.name, needsIpSecuritySync]);

  // Dedicated Landing Pages & Incomplete Orders Subscriptions + 30-day Purge + Auto "পরে অর্ডার করেছে" Sync
  const hasParentLandingPagesSync = Array.isArray(passedLandingPages);
  const [internalLandingPages, setInternalLandingPages] = useState<LandingPageRecord[]>([]);
  const landingPages = hasParentLandingPagesSync ? passedLandingPages : internalLandingPages;
  const [incompleteOrders, setIncompleteOrders] = useState<IncompleteOrderRecord[]>([]);
  const [pendingCreateOrderPrefill, setPendingCreateOrderPrefill] = useState<Order | null>(null);
  const convertingIncompleteLeadRef = useRef<IncompleteOrderRecord | null>(null);
  const creatingOrderFromCommentRef = useRef<{
    conversationId: string;
    commentId: string;
  } | null>(null);
  const purgedExpiredLeadsRef = useRef(false);
  const syncedConvertedLeadKeysRef = useRef<Set<string>>(new Set());

  const needsIncompleteOrdersSync =
    activeRole !== 'customer' &&
    hasPermission(activeRole, getEffectiveRolePermissions(activeRole), 'orders.view') &&
    (currentTab === 'incomplete-orders' ||
      currentTab === 'landing-pages' ||
      currentTab === 'orders' ||
      currentTab === 'confirmed-orders');
  useEffect(() => {
    if (!currentStaff) {
      setInternalLandingPages([]);
      setIncompleteOrders([]);
      return;
    }
    const unsubLp =
      hasParentLandingPagesSync || currentTab !== 'landing-pages'
        ? null
        : subscribeToLandingPages((list) => {
            setInternalLandingPages(list);
          });
    const unsubInc = needsIncompleteOrdersSync
      ? subscribeToIncompleteOrders((list) => {
          setIncompleteOrders(list);
        })
      : null;
    return () => {
      if (unsubLp) unsubLp();
      if (unsubInc) unsubInc();
    };
  }, [currentStaff?.id, hasParentLandingPagesSync, currentTab, needsIncompleteOrdersSync]);

  // Automatic 30-day retention purge once per admin session
  useEffect(() => {
    if (!currentStaff || purgedExpiredLeadsRef.current || incompleteOrders.length === 0) return;
    const hasExpired = incompleteOrders.some((entry) => isIncompleteOrderExpired(entry));
    if (!hasExpired) return;
    purgedExpiredLeadsRef.current = true;
    purgeExpiredIncompleteOrdersInDB(incompleteOrders).catch(() => {});
  }, [currentStaff, incompleteOrders]);

  // Auto-detect same-phone later real order -> mark earlier incomplete lead "converted_later" ("পরে অর্ডার করেছে")
  useEffect(() => {
    if (!currentStaff || incompleteOrders.length === 0 || orders.length === 0) return;
    incompleteOrders.forEach((lead) => {
      if (lead.status !== 'abandoned' || isIncompleteOrderExpired(lead)) return;
      const matched = findMatchingConvertedOrderForIncomplete(lead, orders);
      if (!matched) return;
      const syncKey = `${lead.id}:${matched.id}`;
      if (syncedConvertedLeadKeysRef.current.has(syncKey)) return;
      syncedConvertedLeadKeysRef.current.add(syncKey);
      upsertIncompleteOrderInDB({
        ...lead,
        status: 'converted_later',
        convertedOrderId: matched.id,
        convertedAt: matched.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
    });
  }, [currentStaff, incompleteOrders, orders]);

  const activeIncompleteLeadsCount = useMemo(
    () =>
      incompleteOrders.filter(
        (lead) => !isIncompleteOrderExpired(lead) && lead.status === 'abandoned'
      ).length,
    [incompleteOrders]
  );

  const handleConvertIncompleteToOrder = (lead: IncompleteOrderRecord) => {
    const insideCharge =
      (Array.isArray(settings.deliveryZones)
        ? settings.deliveryZones.find(
            (z) =>
              z.id === (lead.zoneId || 'inside_dhaka') ||
              String(z.name || '').toLowerCase().includes('inside dhaka')
          )?.charge
        : undefined) ??
      settings.deliveryInsideDhaka ??
      settings.insideDhakaDeliveryFee ??
      60;

    const matchedProd = lead.productId
      ? products.find((p) => p.id === lead.productId)
      : undefined;

    const prefillItems =
      Array.isArray(lead.items) && lead.items.length > 0
        ? lead.items
        : matchedProd
          ? [
              {
                productId: matchedProd.id,
                productName: matchedProd.name,
                productImage:
                  matchedProd.images?.[0] ||
                  'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=120',
                quantity: lead.quantity || 1,
                price: matchedProd.price || 0,
                total: (matchedProd.price || 0) * (lead.quantity || 1),
                ...(lead.variantSummary ? { variant: lead.variantSummary } : {}),
              },
            ]
          : [];

    const subtotal = prefillItems.reduce(
      (sum, it) => sum + Number(it.total || Number(it.price || 0) * Number(it.quantity || 1)),
      0
    );

    if (lead.convertedOrderId) {
      const existingConverted = orders.find(
        (o) =>
          o.id === lead.convertedOrderId ||
          o.siteOrderNumber === lead.convertedOrderId
      );
      if (existingConverted) {
        setPendingOpenOrderId(existingConverted.id);
        navigateAdminTab('orders', {
          extraParams: { orderId: existingConverted.id, orderMode: 'view' },
        });
        return;
      }
    }

    const prefillOrder: Order = {
      id: lead.id,
      customerId: `cust-inc-${lead.id}`,
      customerName: lead.customerName || '',
      customerEmail: '',
      customerMobile: lead.customerMobile || '',
      customerPhone: lead.customerMobile || '',
      deliveryName: lead.customerName || '',
      deliveryMobile: lead.customerMobile || '',
      division: 'Dhaka',
      district: lead.zoneId === 'outside_dhaka' ? 'Outside Dhaka' : 'Dhaka',
      upazila: '',
      area: '',
      fullAddress: lead.fullAddress || '',
      deliveryAddress: lead.fullAddress || '',
      deliveryZone: lead.zoneId,
      items: prefillItems,
      subtotal,
      deliveryCharge: insideCharge,
      discount: 0,
      totalAmount: subtotal + insideCharge,
      paymentMethod: 'Cash on Delivery',
      paymentStatus: 'Pending Verification',
      orderStatus: 'Pending',
      timeline: [],
      createdAt: lead.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      orderSource: lead.sourceType === 'landing_page' ? 'landing_page' : 'manual',
      isAiBotOrder: false,
      source: lead.landingPageName || (lead.sourceType === 'landing_page' ? 'Landing Page' : 'Website Store'),
      sourceChannel: lead.sourceType === 'landing_page' ? 'landing_page' : 'website_store',
      ...(lead.landingPageId ? { landingPageId: lead.landingPageId } : {}),
      ...(lead.landingPageSlug ? { landingPageSlug: lead.landingPageSlug } : {}),
      ...(lead.landingPageName ? { landingPageName: lead.landingPageName } : {}),
    };

    convertingIncompleteLeadRef.current = lead;
    setPendingCreateOrderPrefill(prefillOrder);
    navigateAdminTab('orders');
  };

  const handleBlockIpEntry = async (params: {
    ip: string;
    customerName?: string;
    reason?: string;
    sourceOrderId?: string;
  }) => {
    const saved = await blockIpEntryInDB({
      ...params,
      blockedBy: currentStaff?.name || 'Super Admin',
      blockedById: currentStaff?.id,
    });
    recordAuditLog(
      'IP Blocked',
      'Security',
      saved.ip,
      `Blocked IP ${saved.ip}${saved.customerName ? ` (${saved.customerName})` : ''}${saved.reason ? ` — ${saved.reason}` : ''}${saved.sourceOrderId ? ` [Order #${saved.sourceOrderId}]` : ''}`
    );
  };

  const handleUnblockIpEntry = async (entry: BlockedIpEntry) => {
    await unblockIpEntryInDB({
      entryId: entry.id,
      ip: entry.ip,
      unblockedBy: currentStaff?.name || 'Super Admin',
    });
    recordAuditLog(
      'IP Unblocked',
      'Security',
      entry.ip,
      `Unblocked IP ${entry.ip}${entry.customerName ? ` (${entry.customerName})` : ''}`
    );
  };

  const handleDeleteBlockedIpEntry = async (entry: BlockedIpEntry) => {
    await deleteBlockedIpEntryFromDB(entry.id, entry.ip);
    recordAuditLog(
      'IP Entry Deleted',
      'Security',
      entry.ip,
      `Deleted IP entry ${entry.ip}${entry.customerName ? ` (${entry.customerName})` : ''} from block list`
    );
  };

  const handleSaveIpRule = async (rule: IpBlockingRule) => {
    const saved = await saveIpBlockingRuleToDB(rule);
    recordAuditLog(
      'IP Rule Saved',
      'Security',
      saved.id,
      `Saved IP blocking rule: "${saved.title}"`
    );
  };

  const handleDeleteIpRule = async (rule: IpBlockingRule) => {
    await deleteIpBlockingRuleFromDB(rule.id);
    recordAuditLog(
      'IP Rule Deleted',
      'Security',
      rule.id,
      `Deleted IP blocking rule: "${rule.title}"`
    );
  };

  const handleSaveBrand = async (brand: BrandRecord, previousName?: string) => {
    setStoredBrands((prev) => {
      const exists = prev.some((b) => b.id === brand.id);
      return exists ? prev.map((b) => (b.id === brand.id ? brand : b)) : [...prev, brand];
    });
    await saveBrandToDB(brand);

    // If renamed, safely sync linked products so zero products lose their brand association
    if (previousName && normalizeBrandKey(previousName) !== normalizeBrandKey(brand.name)) {
      const linkedProducts = getProductsForBrand(
        {
          ...brand,
          name: previousName,
        },
        products
      );
      for (const prod of linkedProducts) {
        onUpdateProduct({
          ...prod,
          brand: brand.name,
          brandId: brand.id,
        });
      }
      recordAuditLog(
        'Brand Renamed',
        'Products',
        brand.id,
        `Renamed brand "${previousName}" → "${brand.name}" (synced ${linkedProducts.length} products)`
      );
    } else {
      recordAuditLog(
        'Brand Saved',
        'Products',
        brand.id,
        `Saved brand "${brand.name}" (${brand.isActive !== false ? 'Active' : 'Inactive'})`
      );
    }
  };

  const handleDeleteBrand = async (brandId: string) => {
    const target = brands.find((b) => b.id === brandId);
    if (target) {
      const linkedCount = getProductsForBrand(target, products).length;
      if (linkedCount > 0) {
        throw new Error('Cannot delete a brand that is linked to existing products.');
      }
    }
    setStoredBrands((prev) => prev.filter((b) => b.id !== brandId));
    await deleteBrandFromDB(brandId);
    recordAuditLog(
      'Brand Deleted',
      'Products',
      brandId,
      `Deleted unused brand "${target?.name || brandId}"`
    );
  };

  const [reviews, setReviews] = useState<Review[]>([]);

  // Helper to filter out legacy demo/placeholder records
  const isDemoExpense = (e: any) =>
    e?.id === 'EXP-1001' ||
    e?.id === 'EXP-1002' ||
    e?.id === 'EXP-1003' ||
    (typeof e?.title === 'string' && (e.title.includes('Batch #12') || e.title.includes('Security Poly Bags')));

  // Expenses State (Cloud Firestore Single Source of Truth)
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);

  // Other Profits State (Cloud Firestore Single Source of Truth)
  const [otherProfits, setOtherProfits] = useState<OtherProfitRecord[]>([]);

  // Dropshipping Suppliers state (Cloud Firestore Single Source of Truth)
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  // Wholesalers & Sourcing Locations (Cloud Firestore Single Source of Truth)
  const [sourcingLocations, setSourcingLocations] = useState<SourcingLocation[]>([]);
  const [targetSupplierForNewProduct, setTargetSupplierForNewProduct] = useState<Supplier | null>(null);
  const [targetSupplierIdToOpen, setTargetSupplierIdToOpen] = useState<string | null>(null);
  const [targetCategoryFilter, setTargetCategoryFilter] = useState<CategoryFilterTarget | null>(null);
  const [targetVariantTypeFilter, setTargetVariantTypeFilter] = useState<{
    typeId: string;
    typeName: string;
    productIds: string[];
  } | null>(null);

  // Invoice modal state
  const [selectedInvoiceOrder, setSelectedInvoiceOrder] = useState<Order | null>(null);

  // Account- & Role-Scoped In-Memory Cache Scope (isolates cached data across account/role switches)
  const cacheScope = adminDataCache.makeScope(
    currentStaff?.id || currentStaff?.email || authenticatedStaff?.id || 'staff',
    activeRole
  );

  useEffect(() => {
    adminDataCache.enforceScope(cacheScope);
  }, [cacheScope]);

  // Tab requirement flags for demand-driven data loading & permission-scoped Firestore listeners
  const tabDataNeeds = resolveAdminTabDataNeeds({
    currentTab,
    activeRole,
    effectivePermissions: getEffectiveRolePermissions(activeRole),
    hasPassedStaffList: Boolean(passedStaffList && passedStaffList.length > 0),
  });
  const {
    canViewCustomersPerm,
    canViewSuppliersPerm,
    canViewFinancialDocsPerm,
    canViewStockLogsPerm,
    needsLiveCustomers,
    needsOverviewSummaryCache,
    needsOverviewCustomerCache,
    needsOverviewFinancialCache,
    needsLiveExpenses,
    needsLiveOtherProfits,
    needsLiveSuppliers,
    needsLiveSourcing,
    needsLiveReviews,
    needsLiveActivityLogs,
    needsStockLogs,
    needsCustomerStaffNotes,
    needsStaffFallback,
  } = tabDataNeeds;

  // 1. Deferred non-blocking header notifications (never blocks initial Dashboard render)
  useEffect(() => {
    let isMounted = true;
    const timer = window.setTimeout(() => {
      adminDataCache
        .getOrFetch(cacheScope, 'notifications', () => getNotificationsFromDB(), 90_000)
        .then((dbNotifs) => {
          if (isMounted && dbNotifs && dbNotifs.length > 0) {
            setNotifications(dbNotifs);
          }
        })
        .catch(() => {});
    }, 400);
    return () => {
      isMounted = false;
      window.clearTimeout(timer);
    };
  }, [cacheScope]);

  // 2. Staff fallback (only if parent App.tsx did not already supply live staffList)
  useEffect(() => {
    if (!needsStaffFallback) return;
    let isMounted = true;
    adminDataCache
      .getOrFetch(cacheScope, 'staff', () => getStaffFromDB(), 120_000)
      .then((dbStaff) => {
        if (isMounted && dbStaff && dbStaff.length > 0) {
          setStaffList(dbStaff);
        }
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [cacheScope, needsStaffFallback]);

  // 3. Overview non-blocking cached KPI hydration (permission-scoped: customers/expenses/otherProfits only if role permits)
  // Avoids downloading unauthorized collections or opening unnecessary real-time listeners on initial Dashboard login
  useEffect(() => {
    if (!needsOverviewSummaryCache) return;
    let isMounted = true;

    const cachedCust = needsOverviewCustomerCache
      ? adminDataCache.get<CustomerRecord[]>(cacheScope, 'customers')
      : null;
    if (needsOverviewCustomerCache && cachedCust?.data) {
      setCustomers(cachedCust.data);
    } else if (!canViewCustomersPerm) {
      setCustomers([]);
      setTotalCustomersCount(null);
    }

    const cachedExp = needsOverviewFinancialCache
      ? adminDataCache.get<ExpenseRecord[]>(cacheScope, 'expenses')
      : null;
    if (needsOverviewFinancialCache && cachedExp?.data) {
      setExpenses(cachedExp.data);
    } else if (!canViewFinancialDocsPerm) {
      setExpenses([]);
    }

    const cachedProfits = needsOverviewFinancialCache
      ? adminDataCache.get<OtherProfitRecord[]>(cacheScope, 'otherProfits')
      : null;
    if (needsOverviewFinancialCache && cachedProfits?.data) {
      setOtherProfits(cachedProfits.data);
    } else if (!canViewFinancialDocsPerm) {
      setOtherProfits([]);
    }

    const timer = window.setTimeout(() => {
      const tasks: Promise<unknown>[] = [];
      if (needsOverviewCustomerCache) {
        tasks.push(
          getCollectionTotalCount(getEnvCollectionName('customers'), 'customers', cacheScope, 120_000)
            .then((count) => {
              if (isMounted && count !== null) setTotalCustomersCount(count);
            })
            .catch(() => {})
        );
        if (!cachedCust?.data) {
          tasks.push(
            adminDataCache
              .getOrFetch(cacheScope, 'customers', () => getCustomersFromDB(), 120_000)
              .then((dbCustomers) => {
                if (isMounted && dbCustomers && dbCustomers.length > 0) {
                  setCustomers(dbCustomers);
                }
              })
              .catch(() => {})
          );
        }
      }
      if (needsOverviewFinancialCache) {
        tasks.push(
          adminDataCache
            .getOrFetch(
              cacheScope,
              'expenses',
              async () => (await getExpensesFromDB()).filter((e) => !isDemoExpense(e)),
              90_000
            )
            .then((validExpenses) => {
              if (isMounted && validExpenses) {
                setExpenses(validExpenses);
              }
            })
            .catch(() => {}),
          adminDataCache
            .getOrFetch(
              cacheScope,
              'otherProfits',
              async () => (await getOtherProfitsFromDB()).filter((p) => !isDemoOtherProfit(p)),
              90_000
            )
            .then((validProfits) => {
              if (isMounted && validProfits) {
                setOtherProfits(validProfits);
              }
            })
            .catch(() => {})
        );
      }
      if (tasks.length > 0) {
        Promise.all(tasks);
      }
    }, 250);

    return () => {
      isMounted = false;
      window.clearTimeout(timer);
    };
  }, [
    cacheScope,
    needsOverviewSummaryCache,
    needsOverviewCustomerCache,
    needsOverviewFinancialCache,
    canViewCustomersPerm,
    canViewFinancialDocsPerm,
  ]);

  // 4. Tab-Demand Live Customers Listener (customers, wishlist-activities, gmail-alerts)
  const phoneIdentityMigrationRanRef = useRef<string | null>(null);

  useEffect(() => {
    if (!needsLiveCustomers) return;
    let isMounted = true;
    let snapshotReceived = false;

    const cached = adminDataCache.get<CustomerRecord[]>(cacheScope, 'customers');
    if (cached?.data && cached.data.length > 0) {
      setCustomers(cached.data);
    }

    const unsubscribe = subscribeToCustomers((freshCusts) => {
      snapshotReceived = true;
      if (isMounted && Array.isArray(freshCusts)) {
        setCustomers(freshCusts);
        adminDataCache.set(cacheScope, 'customers', freshCusts, 120_000);
      }
    });

    const fallbackTimer = window.setTimeout(() => {
      if (isMounted && !snapshotReceived) {
        adminDataCache
          .getOrFetch(cacheScope, 'customers', () => getCustomersFromDB(), 120_000)
          .then((dbCust) => {
            if (isMounted && Array.isArray(dbCust)) setCustomers(dbCust);
          })
          .catch(() => {});
      }
    }, 1500);

    return () => {
      isMounted = false;
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [cacheScope, needsLiveCustomers]);

  // 4a. Idempotent one-time customer phone-identity deduplication & order-link repair migration
  // Runs once per admin session for manager/admin/super_admin (no-op if data is already clean)
  useEffect(() => {
    const canRepair =
      activeRole === 'super_admin' || activeRole === 'admin' || activeRole === 'manager';
    if (!canRepair) return;
    const migrationSessionKey = `${cacheScope}:${activeRole}`;
    if (phoneIdentityMigrationRanRef.current === migrationSessionKey) return;
    phoneIdentityMigrationRanRef.current = migrationSessionKey;

    let cancelled = false;
    const canDelete = activeRole === 'super_admin' || activeRole === 'admin';
    runCustomerPhoneIdentityMigrationInDB({ canDelete })
      .then((res) => {
        if (cancelled) return;
        if (res.migrated && Array.isArray(res.survivingCustomers)) {
          setCustomers(res.survivingCustomers);
          adminDataCache.invalidateCollection(cacheScope, 'customers');
          adminDataCache.set(cacheScope, 'customers', res.survivingCustomers, 120_000);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [activeRole, cacheScope]);

  // 4b. Tab-Demand Live Customer Staff Notes Listener (customer-performance)
  useEffect(() => {
    if (!needsCustomerStaffNotes) return;
    let isMounted = true;
    const unsubscribe = subscribeToCustomerStaffNotes((notes) => {
      if (isMounted) setCustomerStaffNotes(notes || []);
    });
    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [needsCustomerStaffNotes]);

  // 5. Tab-Demand Live Expenses Listener (costs, reports)
  useEffect(() => {
    if (!needsLiveExpenses) {
      if (!canViewFinancialDocsPerm) setExpenses([]);
      return;
    }
    let isMounted = true;
    let snapshotReceived = false;

    const cached = adminDataCache.get<ExpenseRecord[]>(cacheScope, 'expenses');
    if (cached?.data) setExpenses(cached.data);

    const unsubscribe = subscribeToExpenses((freshExpenses) => {
      snapshotReceived = true;
      if (isMounted && freshExpenses) {
        const validExpenses = freshExpenses.filter((e) => !isDemoExpense(e));
        setExpenses(validExpenses);
        adminDataCache.set(cacheScope, 'expenses', validExpenses, 90_000);
      }
    });

    const fallbackTimer = window.setTimeout(() => {
      if (isMounted && !snapshotReceived) {
        adminDataCache
          .getOrFetch(
            cacheScope,
            'expenses',
            async () => (await getExpensesFromDB()).filter((e) => !isDemoExpense(e)),
            90_000
          )
          .then((valid) => {
            if (isMounted && valid) {
              setExpenses(valid);
            }
          })
          .catch(() => {});
      }
    }, 1500);

    return () => {
      isMounted = false;
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [cacheScope, needsLiveExpenses, canViewFinancialDocsPerm]);

  // 6. Tab-Demand Live Other Profits Listener (costs)
  useEffect(() => {
    if (!needsLiveOtherProfits) {
      if (!canViewFinancialDocsPerm) setOtherProfits([]);
      return;
    }
    let isMounted = true;
    let snapshotReceived = false;

    const cached = adminDataCache.get<OtherProfitRecord[]>(cacheScope, 'otherProfits');
    if (cached?.data) setOtherProfits(cached.data);

    const unsubscribe = subscribeToOtherProfits((freshProfits) => {
      snapshotReceived = true;
      if (isMounted && freshProfits) {
        const cleanProfits = freshProfits.filter((p) => !isDemoOtherProfit(p));
        setOtherProfits(cleanProfits);
        adminDataCache.set(cacheScope, 'otherProfits', cleanProfits, 90_000);
      }
    });

    const fallbackTimer = window.setTimeout(() => {
      if (isMounted && !snapshotReceived) {
        adminDataCache
          .getOrFetch(
            cacheScope,
            'otherProfits',
            async () => (await getOtherProfitsFromDB()).filter((p) => !isDemoOtherProfit(p)),
            90_000
          )
          .then((valid) => {
            if (isMounted && valid) {
              setOtherProfits(valid);
            }
          })
          .catch(() => {});
      }
    }, 1500);

    return () => {
      isMounted = false;
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [cacheScope, needsLiveOtherProfits, canViewFinancialDocsPerm]);

  // 7. Tab-Demand Live Suppliers Listener (products, dropshipping)
  useEffect(() => {
    if (!needsLiveSuppliers) {
      if (!canViewSuppliersPerm) setSuppliers([]);
      return;
    }
    let isMounted = true;
    let snapshotReceived = false;

    const cached = adminDataCache.get<Supplier[]>(cacheScope, 'suppliers');
    if (cached?.data && cached.data.length > 0) setSuppliers(cached.data);

    const unsubscribe = subscribeToSuppliers((freshSuppliers) => {
      snapshotReceived = true;
      if (isMounted && freshSuppliers) {
        setSuppliers(freshSuppliers);
        adminDataCache.set(cacheScope, 'suppliers', freshSuppliers, 120_000);
      }
    });

    const fallbackTimer = window.setTimeout(() => {
      if (isMounted && !snapshotReceived) {
        adminDataCache
          .getOrFetch(cacheScope, 'suppliers', () => getSuppliersFromDB(), 120_000)
          .then((dbSuppliers) => {
            if (isMounted && dbSuppliers && dbSuppliers.length > 0) {
              setSuppliers(dbSuppliers);
            }
          })
          .catch(() => {});
      }
    }, 1500);

    return () => {
      isMounted = false;
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [cacheScope, needsLiveSuppliers, canViewSuppliersPerm]);

  // 8. Tab-Demand Live Sourcing Locations Listener (dropshipping only)
  useEffect(() => {
    if (!needsLiveSourcing) {
      if (!canViewSuppliersPerm) setSourcingLocations([]);
      return;
    }
    let isMounted = true;
    let snapshotReceived = false;

    const cached = adminDataCache.get<SourcingLocation[]>(cacheScope, 'sourcingLocations');
    if (cached?.data && cached.data.length > 0) setSourcingLocations(cached.data);

    const unsubscribe = subscribeToSourcingLocations((freshLocs) => {
      snapshotReceived = true;
      if (isMounted && freshLocs) {
        setSourcingLocations(freshLocs);
        adminDataCache.set(cacheScope, 'sourcingLocations', freshLocs, 120_000);
      }
    });

    const fallbackTimer = window.setTimeout(() => {
      if (isMounted && !snapshotReceived) {
        adminDataCache
          .getOrFetch(cacheScope, 'sourcingLocations', () => getSourcingLocationsFromDB(), 120_000)
          .then((dbSourcing) => {
            if (isMounted && dbSourcing && dbSourcing.length > 0) {
              setSourcingLocations(dbSourcing);
            }
          })
          .catch(() => {});
      }
    }, 1500);

    return () => {
      isMounted = false;
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [cacheScope, needsLiveSourcing, canViewSuppliersPerm]);

  // 9. Tab-Demand Live Reviews Listener (reviews, performance)
  useEffect(() => {
    if (!needsLiveReviews) return;
    let isMounted = true;
    let snapshotReceived = false;

    const cached = adminDataCache.get<Review[]>(cacheScope, 'reviews');
    if (cached?.data && cached.data.length > 0) setReviews(cached.data);

    const unsubscribe = subscribeToReviews((freshReviews) => {
      snapshotReceived = true;
      if (isMounted && Array.isArray(freshReviews)) {
        setReviews(freshReviews);
        adminDataCache.set(cacheScope, 'reviews', freshReviews, 120_000);
      }
    });

    const fallbackTimer = window.setTimeout(() => {
      if (isMounted && !snapshotReceived) {
        adminDataCache
          .getOrFetch(cacheScope, 'reviews', () => getReviewsFromDB(), 120_000)
          .then((dbReviews) => {
            if (isMounted && Array.isArray(dbReviews)) {
              setReviews(dbReviews);
            }
          })
          .catch(() => {});
      }
    }, 1500);

    return () => {
      isMounted = false;
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [cacheScope, needsLiveReviews]);

  // 10. Tab-Demand Live Activity Logs Listener (logs, performance, my-dashboard, costs, orders)
  useEffect(() => {
    if (!needsLiveActivityLogs) return;
    let isMounted = true;
    let snapshotReceived = false;
    let latestServerLogs: ActivityLog[] = [];
    let latestFirestoreLogs: ActivityLog[] = [];
    const locallyPurgedIds = new Set<string>();
    let purgeAllCutoffMs = 0;

    const filterSurviving = (list: ActivityLog[]): ActivityLog[] =>
      list.filter((item) => {
        if (!item || !item.id) return false;
        if (item.isTombstone) return true;
        if (locallyPurgedIds.has(String(item.id))) return false;
        const fsId = (item as any)._firestoreDocId;
        if (fsId && locallyPurgedIds.has(String(fsId))) return false;
        if (purgeAllCutoffMs > 0) {
          const tsMs = Date.parse(item.timestamp || '');
          if (!Number.isNaN(tsMs) && tsMs <= purgeAllCutoffMs) return false;
        }
        return true;
      });

    const mergeAndPublish = () => {
      if (!isMounted) return;
      const byId = new Map<string, ActivityLog>();
      filterSurviving([...latestServerLogs, ...latestFirestoreLogs]).forEach((item) => {
        const prev = byId.get(item.id);
        byId.set(item.id, prev ? { ...prev, ...item } : item);
      });
      const merged = Array.from(byId.values()).sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      setActivityLogs(merged);
      adminDataCache.set(cacheScope, 'activityLogs', merged, 60_000);
    };

    const cached = adminDataCache.get<ActivityLog[]>(cacheScope, 'activityLogs');
    if (cached?.data && cached.data.length > 0) setActivityLogs(cached.data);

    // Fetch authenticated persistent server activity logs (includes failed logins & Muse AI server logs)
    const loadServerLogs = () => {
      fetchServerActivityLogs()
        .then((serverLogs) => {
          if (isMounted && Array.isArray(serverLogs)) {
            latestServerLogs = filterSurviving(serverLogs);
            mergeAndPublish();
          }
        })
        .catch(() => {});
    };
    loadServerLogs();

    const handleWindowFocus = () => {
      if (isMounted) loadServerLogs();
    };
    window.addEventListener('focus', handleWindowFocus);

    const handleLogsDeletedEvent = (ev: Event) => {
      if (!isMounted) return;
      const detail = (ev as CustomEvent<{
        deletedIds?: string[];
        cutoffIso?: string;
        deleteAll?: boolean;
        tombstone?: ActivityLog;
      }>).detail || {};
      if (Array.isArray(detail.deletedIds)) {
        detail.deletedIds.forEach((id) => locallyPurgedIds.add(String(id)));
      }
      if (detail.deleteAll) {
        purgeAllCutoffMs = Math.max(purgeAllCutoffMs, Date.now());
      } else if (detail.cutoffIso) {
        const parsed = Date.parse(detail.cutoffIso);
        if (!Number.isNaN(parsed)) {
          purgeAllCutoffMs = Math.max(purgeAllCutoffMs, parsed);
        }
      }
      latestServerLogs = filterSurviving(latestServerLogs);
      latestFirestoreLogs = filterSurviving(latestFirestoreLogs);
      if (detail.tombstone && detail.tombstone.id) {
        latestFirestoreLogs = [detail.tombstone, ...latestFirestoreLogs.filter((l) => l.id !== detail.tombstone!.id)];
      }
      adminDataCache.invalidateCollection(cacheScope, 'activityLogs');
      adminDataCache.invalidate(cacheScope, 'serverActivityLogs');
      mergeAndPublish();
    };
    window.addEventListener('kenax:activityLogsDeleted', handleLogsDeletedEvent);

    const unsubscribe = subscribeToActivityLogs((freshLogs) => {
      snapshotReceived = true;
      if (isMounted && Array.isArray(freshLogs)) {
        latestFirestoreLogs = filterSurviving(freshLogs);
        mergeAndPublish();
      }
    });

    const fallbackTimer = window.setTimeout(() => {
      if (isMounted && !snapshotReceived) {
        adminDataCache
          .getOrFetch(cacheScope, 'activityLogs', () => getActivityLogsFromDB(), 60_000)
          .then((dbLogs) => {
            if (isMounted && Array.isArray(dbLogs) && dbLogs.length > 0) {
              latestFirestoreLogs = filterSurviving(dbLogs);
              mergeAndPublish();
            }
          })
          .catch(() => {});
      }
    }, 1500);

    return () => {
      isMounted = false;
      window.clearTimeout(fallbackTimer);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('kenax:activityLogsDeleted', handleLogsDeletedEvent);
      unsubscribe();
    };
  }, [cacheScope, needsLiveActivityLogs]);

  // 11. Tab-Demand Stock Logs Loader (inventory tab only + live Firestore refresh on adjustment)
  useEffect(() => {
    let isMounted = true;
    const handleStockLogsUpdated = () => {
      if (!canViewStockLogsPerm) return;
      adminDataCache.invalidateCollection(cacheScope, 'stockLogs');
      getStockLogsFromDB()
        .then((dbStockLogs) => {
          if (isMounted && Array.isArray(dbStockLogs)) {
            setStockLogs(dbStockLogs);
          }
        })
        .catch(() => {});
    };
    window.addEventListener('kenax_stock_logs_updated', handleStockLogsUpdated);

    if (needsStockLogs) {
      adminDataCache
        .getOrFetch(cacheScope, 'stockLogs', () => getStockLogsFromDB(), 60_000)
        .then((dbStockLogs) => {
          if (isMounted && dbStockLogs && dbStockLogs.length > 0) {
            setStockLogs(dbStockLogs);
          }
        })
        .catch(() => {});
    }

    return () => {
      isMounted = false;
      window.removeEventListener('kenax_stock_logs_updated', handleStockLogsUpdated);
    };
  }, [cacheScope, needsStockLogs, canViewStockLogsPerm]);

  // Centralized Audit Logger
  const recordAuditLog = (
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
      before?: Record<string, any> | string | number | boolean | null;
      after?: Record<string, any> | string | number | boolean | null;
      entityType?: ActivityLog['entityType'] | string;
      entityId?: string;
      entityLabel?: string;
    }
  ) => {
    const normalizedModule =
      module.charAt(0).toUpperCase() + module.slice(1);
    const modLow = module.toLowerCase();
    const rawStaffEmail = meta?.staffEmail || currentStaff?.email;
    const inferredEntityType =
      (meta?.entityType as ActivityLog['entityType']) ||
      (meta?.orderId || modLow === 'orders'
        ? 'order'
        : meta?.productId || modLow === 'products' || modLow === 'inventory'
        ? 'product'
        : modLow === 'staff'
        ? 'staff'
        : modLow === 'accounting' || modLow === 'costs' || modLow === 'payments'
        ? 'money'
        : modLow === 'maintenance'
        ? 'maintenance'
        : modLow === 'integration'
        ? 'integration'
        : modLow === 'permissions' || modLow === 'roles'
        ? 'permission'
        : modLow === 'auth'
        ? 'auth'
        : modLow === 'settings'
        ? 'setting'
        : modLow === 'coupons'
        ? 'coupon'
        : modLow === 'customers'
        ? 'customer'
        : undefined);
    const clientDevice = getClientDeviceSummary();
    const newLog: ActivityLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      staffId: currentStaff?.id || 'staff-root',
      staffName: currentStaff?.name || 'System Admin',
      staffEmail: rawStaffEmail ? rawStaffEmail.trim().toLowerCase() : undefined,
      staffRole: activeRole,
      action,
      module: normalizedModule,
      targetId,
      orderId: meta?.orderId || (modLow === 'orders' ? targetId : undefined),
      productId: meta?.productId || (modLow === 'products' || modLow === 'inventory' ? targetId : undefined),
      entityType: inferredEntityType,
      entityId: meta?.entityId || meta?.orderId || meta?.productId || targetId || undefined,
      entityLabel: meta?.entityLabel,
      fromStatus: meta?.fromStatus,
      toStatus: meta?.toStatus,
      before: meta?.before,
      after: meta?.after,
      source: meta?.source || 'admin',
      details,
      timestamp: new Date().toISOString(),
      ...(clientDevice ? { device: clientDevice } : {}),
    };

    setActivityLogs((prev) => [newLog, ...prev]);
    adminDataCache.invalidateCollection(cacheScope, 'activityLogs');
    adminDataCache.invalidate(cacheScope, 'serverActivityLogs');
    logActivityToDB(newLog);
  };

  // Expenses Handlers with Immediate Firestore Sync & Audit Logging
  const handleAddExpense = (expense: ExpenseRecord) => {
    const next = [expense, ...expenses];
    setExpenses(next);
    adminDataCache.set(cacheScope, 'expenses', next, 90_000);
    saveExpenseToDB(expense);

    recordAuditLog(
      'Expense Recorded',
      'costs',
      expense.id,
      `Added ${expense.category.replace('_', ' ')} expense: "${expense.title}" of ৳${expense.amount.toLocaleString()} paid via ${expense.paymentMethod || 'Cash'}${expense.courier ? ` to ${expense.courier}` : ''}${expense.orderId ? ` (Linked Order: ${expense.orderId})` : ''}`,
      {
        entityType: 'money',
        entityId: expense.id,
        after: { title: expense.title, amount: `৳${expense.amount}`, category: expense.category },
      }
    );
  };

  // Orders Handler with Audit
  const handleUpdateOrderStatus = (
    orderId: string,
    newStatus: OrderStatus,
    courierName?: string,
    trackingNumber?: string,
    staff?: { id?: string; name?: string; role?: string },
    adminNotes?: string,
    trackingUrl?: string,
    options?: {
      returnDisposition?: ReturnStockDisposition;
      codCollected?: boolean;
      preservePayment?: boolean;
      timelineEvent?: any;
      extraUpdates?: Partial<Order>;
    }
  ) => {
    const activeStaff = staff || (currentStaff ? {
      id: currentStaff.id,
      name: currentStaff.name,
      role: currentStaff.role,
    } : undefined);

    const targetOrder = orders.find((o) => o.id === orderId);
    const prevStatus = targetOrder?.orderStatus || 'Pending';
    const prevCourier = targetOrder?.courierName || '';

    onUpdateOrderStatus(
      orderId,
      newStatus,
      courierName,
      trackingNumber,
      activeStaff,
      adminNotes,
      trackingUrl,
      options
    );

    const courierNote =
      courierName && courierName !== prevCourier
        ? ` | Courier: ${prevCourier || 'None'} → ${courierName}`
        : courierName
        ? ` | Courier: ${courierName}`
        : '';

    recordAuditLog(
      newStatus === 'Returned' || newStatus === 'Refunded'
        ? `Return / Refund Processed (${newStatus})`
        : 'Order Status Updated',
      'Orders',
      orderId,
      `Order #${orderId}: ${prevStatus} → ${newStatus} by ${activeStaff?.name || 'Staff'} (${activeStaff?.role || 'Admin'})${courierNote}${trackingNumber ? ` | Tracking: ${trackingNumber}` : ''}${adminNotes ? ` | Note: ${adminNotes}` : ''}`,
      {
        orderId,
        entityType: 'order',
        entityId: orderId,
        fromStatus: prevStatus,
        toStatus: newStatus,
        before: {
          status: prevStatus,
          ...(prevCourier ? { courier: prevCourier } : {}),
        },
        after: {
          status: newStatus,
          ...(courierName ? { courier: courierName } : {}),
          ...(trackingNumber ? { tracking: trackingNumber } : {}),
        },
      }
    );

    // Automated Email Notification & Staff Audit Workflow
    if (targetOrder) {
      const isCompletingOrder = newStatus === 'Completed';
      const updatedOrderSnapshot: Order = {
        ...targetOrder,
        orderStatus: newStatus,
        paymentStatus: isCompletingOrder ? 'Paid' : targetOrder.paymentStatus,
        paidAmount: isCompletingOrder ? targetOrder.totalAmount : targetOrder.paidAmount,
        dueAmount: isCompletingOrder ? 0 : targetOrder.dueAmount,
        courierName: courierName || targetOrder.courierName,
        trackingNumber: trackingNumber || targetOrder.trackingNumber,
      };

      // 1. Send Customer Email update for Confirmed, Processing, Picked, Completed, etc.
      triggerOrderStatusChangeWorkflow(
        updatedOrderSnapshot,
        newStatus,
        currentStaff,
        courierName,
        trackingNumber
      ).catch((err) => console.error('[Order Status Email Workflow Error]:', err));

      // 2. If action taken by Moderator or Manager, send audit trail directly to sadikrtx3060@gmail.com
      if (currentStaff && (activeRole === 'moderator' || activeRole === 'manager')) {
        triggerSuperAdminAuditAlert(
          currentStaff,
          `Order Status Changed to ${newStatus}`,
          'Order',
          `Order #${orderId} for ${targetOrder.customerName} (${targetOrder.customerMobile || 'N/A'}) changed from ${targetOrder.orderStatus} to ${newStatus}. Courier: ${courierName || 'N/A'}. Tracking: ${trackingNumber || 'N/A'}`
        ).catch((err) => console.error('[Super Admin Audit Alert Error]:', err));
      }

      // 3. Telegram Bot Automation:
      //    - Notifies Super Admin with Staff Information (who changed what status)
      //    - Notifies Customer without Staff Information (clean order status update)
      triggerTelegramOrderStatusChange({
        order: updatedOrderSnapshot,
        prevStatus: targetOrder.orderStatus,
        newStatus,
        staffUser: currentStaff,
        courierName,
        trackingNumber,
      }).catch((tgErr) => console.error('[Telegram Order Status Alert Error]:', tgErr));

      // 4. WhatsApp Automation Workflow:
      //    - Notifies Customer of order status update (if configured)
      //    - Notifies Pinned Admin (01887713212) with Staff Activity details & transition (e.g. Confirmed ➡️ Processing)
      triggerWhatsAppEvent({
        event: 'order_status_changed',
        order: updatedOrderSnapshot,
        staff: currentStaff
          ? { name: currentStaff.name, role: currentStaff.role, id: currentStaff.id }
          : activeStaff
          ? { name: activeStaff.name, role: activeStaff.role, id: activeStaff.id }
          : { name: 'Admin Staff', role: activeRole },
        statusChange: {
          oldStatus: targetOrder.orderStatus,
          newStatus: newStatus,
        },
      }).catch((waErr) => console.error('[WhatsApp Order Status Alert Error]:', waErr));
    }
  };

  // Payment Verification Handler
  const handleVerifyPayment = (orderId: string) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder) return;

    const isDeliveryOnly = targetOrder.paymentOptionType === 'delivery_only' || targetOrder.paymentMethod === 'Delivery Charge Only';
    const isCOD = targetOrder.paymentOptionType === 'cod' || targetOrder.paymentMethod === 'Cash on Delivery';

    // Strict Delivered-only rule for pure COD collection (never bypass via handleVerifyPayment)
    if (isCOD && !isDeliveryOnly && normalizeCanonicalStage(targetOrder.orderStatus) !== 'Delivered') {
      console.warn(
        `[COD Rule] Refused handleVerifyPayment on non-delivered COD order #${orderId} (${targetOrder.orderStatus}).`
      );
      return;
    }

    const activeStaff = currentStaff || {
      name: 'Admin Staff',
      role: activeRole,
      id: 'staff-admin',
    };
    const canVerifyPay = hasPermission(
      activeRole,
      getEffectiveRolePermissions(activeRole),
      'payments.verify'
    );

    // If non-COD advance order has a pending entry in advancePaymentEngine, enforce all advance rules
    if (!isCOD) {
      const { entries } = extractOrderAdvanceEntries(targetOrder);
      const pendingEntry = entries.find((e) => e.status === 'pending_verification');
      if (pendingEntry) {
        const res = verifyAdvanceEntry({
          order: targetOrder,
          entryId: pendingEntry.id,
          allOrders: orders,
          staff: activeStaff,
          canVerify: canVerifyPay,
        });
        if (res.ok === false) {
          console.warn(`[Advance Verify Blocked] #${orderId}: ${res.errorEn}`);
          return;
        }
        const mergedOrder: Order = { ...targetOrder, ...res.orderUpdates };
        updateOrderInDB(orderId, res.orderUpdates);
        if (mergedOrder.orderStatus !== targetOrder.orderStatus) {
          onUpdateOrderStatus(orderId, mergedOrder.orderStatus);
        }
        recordAuditLog(res.auditAction, 'payments', orderId, res.auditDetails, {
          orderId,
          entityType: 'money',
          entityId: res.entry.id,
        });
        const paymentLabel =
          pendingEntry.advanceType === 'delivery_only'
            ? 'ডেলিভারি চার্জ অগ্রিম'
            : 'সম্পূর্ণ অগ্রিম';
        triggerSuperAdminAuditAlert(
          currentStaff,
          `Payment Verified by Staff: ${activeStaff.name}`,
          'Payment',
          res.auditDetails
        ).catch((err) => console.error('[Payment Super Admin Audit Alert Error]:', err));
        triggerWhatsAppEvent({
          event: 'payment_received' as any,
          order: mergedOrder,
          staff: activeStaff,
          customerPhone: targetOrder.customerMobile || targetOrder.deliveryMobile,
          customVariables: {
            '{{staffName}}': activeStaff.name,
            '{{staffRole}}': activeStaff.role,
            '{{paymentMethod}}': pendingEntry.gateway || targetOrder.paymentMethod || 'bKash / Nagad',
            '{{trxId}}': pendingEntry.transactionId || targetOrder.transactionId || 'Cash',
            '{{paidAmount}}': String(res.orderUpdates.paidAmount ?? pendingEntry.amount),
            '{{dueAmount}}': String(res.orderUpdates.dueAmount ?? 0),
          },
        }).catch((waErr) => console.error('[WhatsApp Payment Verified Alert Error]:', waErr));
        void paymentLabel;
        return;
      }
    }

    const verifiedAdvanceAmount = isDeliveryOnly
      ? (targetOrder.paidAmount !== undefined && targetOrder.paidAmount > 0 ? targetOrder.paidAmount : targetOrder.deliveryCharge)
      : targetOrder.totalAmount;
    const remainingDue = isDeliveryOnly
      ? (targetOrder.dueAmount !== undefined ? targetOrder.dueAmount : Math.max(0, targetOrder.totalAmount - verifiedAdvanceAmount))
      : 0;

    const updatedOrder: Order = {
      ...targetOrder,
      paymentStatus: 'Verified',
      paidAmount: verifiedAdvanceAmount,
      dueAmount: remainingDue,
      paymentVerifiedAt: new Date().toISOString(),
      orderStatus: targetOrder.orderStatus === 'Payment Verification' ? 'Confirmed' : targetOrder.orderStatus,
      handledByStaffId: activeStaff.id,
      handledByStaffName: activeStaff.name,
      handledByStaffRole: activeStaff.role,
      timeline: [
        ...targetOrder.timeline,
        {
          status: 'Payment Verification',
          timestamp: new Date().toISOString(),
          note: isDeliveryOnly
            ? `Delivery advance of ৳${verifiedAdvanceAmount.toLocaleString()} verified by ${activeStaff.name} (${activeStaff.role}). Remaining due on delivery: ৳${remainingDue.toLocaleString()}`
            : isCOD
            ? `Cash on Delivery bill of ৳${targetOrder.totalAmount.toLocaleString()} verified as Collected & Paid by ${activeStaff.name} (${activeStaff.role}). Due: ৳0`
            : `Full payment of ৳${targetOrder.totalAmount.toLocaleString()} verified by ${activeStaff.name} (${activeStaff.role}). Due: ৳0`,
        },
      ],
    };

    updateOrderInDB(updatedOrder.id, updatedOrder);
    onUpdateOrderStatus(orderId, updatedOrder.orderStatus);

    // 1. Audit Log in admin activity logs
    recordAuditLog(
      'Payment Verified',
      'payments',
      orderId,
      `স্টাফ ${activeStaff.name} (${activeStaff.role}) কাস্টমার ${targetOrder.customerName}-এর অর্ডার #${orderId} এর ${isDeliveryOnly ? 'ডেলিভারি অগ্রিম' : 'ফুল পেমেন্ট'} ৳${verifiedAdvanceAmount.toLocaleString()} (${targetOrder.paymentMethod}, TrxID: ${targetOrder.transactionId || 'N/A'}) সফলভাবে ভেরিফাই ও অনুমোদন করেছেন।`
    );

    // 2. Alert to Admin / Super Admin (Email alert with staff details):
    // "স্টাফ এই উনার প্রোডাক্টটা অ্যাডভান্স করছে এবং অ্যাডভান্সটা ভেরিফাইড করছে।"
    const paymentLabel = isDeliveryOnly ? 'ডেলিভারি চার্জ অগ্রিম' : isCOD ? 'ক্যাশ অন ডেলিভারি' : 'সম্পূর্ণ অগ্রিম';
    triggerSuperAdminAuditAlert(
      currentStaff,
      `Payment Verified by Staff: ${activeStaff.name}`,
      'Payment',
      `স্টাফ ${activeStaff.name} (${activeStaff.role}) কাস্টমার ${targetOrder.customerName} (${targetOrder.customerMobile || targetOrder.deliveryMobile})-এর অর্ডার #${orderId} এর ${paymentLabel} ৳${verifiedAdvanceAmount.toLocaleString()} (${targetOrder.paymentMethod}, TrxID: ${targetOrder.transactionId || 'N/A'}) সফলভাবে ভেরিফাই ও অনুমোদন করেছেন। অবশিষ্ট ডিউ: ৳${remainingDue.toLocaleString()}`
    ).catch((err) => console.error('[Payment Super Admin Audit Alert Error]:', err));

    // 3. Notification to Customer & Pinned Admin via WhatsApp Event:
    // "আর কাস্টমারের কাছে যাবে যে তার পেমেন্টটা ভেরিফাই করা হয়েছে।"
    triggerWhatsAppEvent({
      event: 'payment_received' as any,
      order: updatedOrder,
      staff: activeStaff,
      customerPhone: targetOrder.customerMobile || targetOrder.deliveryMobile,
      customVariables: {
        '{{staffName}}': activeStaff.name,
        '{{staffRole}}': activeStaff.role,
        '{{paymentMethod}}': targetOrder.paymentMethod || 'bKash / Nagad',
        '{{trxId}}': targetOrder.transactionId || 'N/A',
        '{{paidAmount}}': String(verifiedAdvanceAmount),
        '{{dueAmount}}': String(remainingDue),
      },
    }).catch((waErr) => console.error('[WhatsApp Payment Verified Alert Error]:', waErr));
  };

  // Stock Adjustment Handler (supports simple delta + rich StockAdjustmentPayload: Verify, Variants, Supplier, Damage routing, N5 Low-Stock Hook)
  const handleAdjustStock = async (
    productId: string,
    changeAmount: number,
    reason: string,
    details?: StockAdjustmentPayload
  ) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;

    const nowISO = new Date().toISOString();
    const staffId = currentStaff?.id || 'staff-root';
    const staffName = currentStaff?.name || 'Admin';
    const prevStock = getEffectivePhysicalStock(prod);
    const newStock = details
      ? Math.max(0, Math.round(details.newStock))
      : Math.max(0, prevStock + changeAmount);
    const effectiveDelta = details ? details.changeAmount : newStock - prevStock;

    // Data-layer guard: refuse 0-change (or non-reducing) damage entries
    if (
      details?.movementType === 'damage' &&
      !details.routeReturnedOrderToDamage &&
      effectiveDelta >= 0
    ) {
      throw new Error(
        'ড্যামেজ এন্ট্রিতে স্টক কমপক্ষে ১টি কমতে হবে — ০ পরিবর্তনে ড্যামেজ সেভ করা যাবে না।'
      );
    }

    const baseVariantsForUpdate = details?.variants ?? prod.variants;
    const verifiedVariantsForUpdate =
      details?.markVerified && Array.isArray(baseVariantsForUpdate) && baseVariantsForUpdate.length > 0
        ? baseVariantsForUpdate.map((v) => ({
            ...v,
            stockVerified: true,
            stockVerifiedAt: nowISO,
          }))
        : details?.variants;

    const updatedProduct: Product = reconcileProductStockFields({
      ...prod,
      stock: newStock,
      lastStockUpdatedAt: nowISO,
      updatedAt: nowISO,
      ...(verifiedVariantsForUpdate ? { variants: verifiedVariantsForUpdate } : {}),
      ...(details?.markVerified
        ? {
            stockVerified: true,
            stockVerifiedAt: nowISO,
            stockVerifiedBy: staffName,
          }
        : {}),
      ...(details?.supplierId || details?.supplierName
        ? {
            lastSupplierId: details.supplierId,
            lastSupplierName: details.supplierName,
          }
        : {}),
      ...(details?.damagedDelta && details.damagedDelta > 0
        ? {
            damagedStock: (Number(prod.damagedStock) || 0) + details.damagedDelta,
          }
        : {}),
      ...(details?.lostDelta && details.lostDelta > 0
        ? {
            lostStock: (Number(prod.lostStock) || 0) + details.lostDelta,
          }
        : {}),
    });

    await onUpdateProduct(updatedProduct);

    // N3: If a Returned order is routed to Damage from the Adjust Stock drawer,
    // persist the return disposition so it cannot be double-counted or re-routed.
    if (details?.routeReturnedOrderToDamage?.orderId) {
      const targetReturnOrder = orders.find(
        (o) => o.id === details.routeReturnedOrderToDamage!.orderId
      );
      if (targetReturnOrder && targetReturnOrder.returnStockDisposition !== 'damaged') {
        const returnOrderUpdates: Partial<Order> = {
          returnStockDisposition: 'damaged',
          stockLifecycleState: 'returned_damaged',
          stockDeducted: true,
          returnStockHandledAt: nowISO,
          returnStockHandledBy: staffName,
          updatedAt: nowISO,
        };
        if (onUpdateOrder) {
          onUpdateOrder(targetReturnOrder.id, returnOrderUpdates);
        } else {
          updateOrderInDB(targetReturnOrder.id, returnOrderUpdates).catch((err) =>
            console.warn('[Inventory Return->Damage] Order update warning:', err)
          );
        }
      }
    }

    const createdLogs: StockLog[] = [];
    if (details?.variantChanges && details.variantChanges.length > 0) {
      for (const vc of details.variantChanges) {
        const entry = await logStockAdjustmentToDB({
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          variantId: vc.variantId,
          variantName: vc.variantName,
          movementType: details.movementType,
          staffId,
          staffName,
          staffRole: activeRole,
          previousStock: vc.previousStock,
          newStock: vc.newStock,
          quantityChanged: vc.changeAmount,
          reason: `${reason} [${vc.variantName}]`,
          supplierId: details.supplierId,
          supplierName: details.supplierName,
          orderId: details.orderId,
          isVerification: Boolean(details.markVerified),
          damagedQty:
            details.movementType === 'damage' ? Math.abs(vc.changeAmount) : undefined,
        });
        createdLogs.push(entry);
      }
    } else {
      const stockEntry = await logStockAdjustmentToDB({
        productId: prod.id,
        productName: prod.name,
        sku: prod.sku,
        movementType: details?.movementType || (effectiveDelta >= 0 ? 'stock_in' : 'damage'),
        staffId,
        staffName,
        staffRole: activeRole,
        previousStock: prevStock,
        newStock,
        quantityChanged: effectiveDelta,
        reason,
        supplierId: details?.supplierId,
        supplierName: details?.supplierName,
        orderId: details?.orderId,
        isVerification: Boolean(details?.markVerified),
        damagedQty: details?.damagedDelta,
      });
      createdLogs.push(stockEntry);
    }

    setStockLogs((prev) => {
      const createdIds = new Set(createdLogs.map((l) => l.id));
      const next = [...createdLogs, ...prev.filter((l) => !createdIds.has(l.id))];
      adminDataCache.invalidateCollection(cacheScope, 'stockLogs');
      adminDataCache.set(cacheScope, 'stockLogs', next, 60_000);
      return next;
    });
    adminDataCache.invalidateCollection(cacheScope, 'products');

    // N5: Low-stock / Out-of-stock alert hook (writes to existing notifications + WhatsApp pinned-admin path)
    let reservedForProduct = 0;
    for (const o of deduplicateOrdersById(orders)) {
      if (isNonRevenueOrder(o) || getCanonicalOrderBucket(o) === 'delivered') continue;
      for (const item of getNormalizedOrderItems(o)) {
        const matched = matchProductForOrderItem([prod], item);
        if (matched) reservedForProduct += item.quantity;
      }
    }
    const prevAvailable = Math.max(0, prevStock - reservedForProduct);
    const nextAvailable = Math.max(0, newStock - reservedForProduct);
    const { threshold } = resolveProductThreshold(updatedProduct);

    triggerLowStockAlertIfCrossed({
      product: updatedProduct,
      previousAvailable: prevAvailable,
      newAvailable: nextAvailable,
      threshold,
      actorName: staffName,
      actorRole: activeRole,
      movementType: details?.movementType,
    })
      .then((alertResult) => {
        if (alertResult.notificationCreated) {
          adminDataCache.invalidateCollection(cacheScope, 'notifications');
          getNotificationsFromDB()
            .then((dbNotifs) => {
              if (dbNotifs && dbNotifs.length > 0) {
                setNotifications(dbNotifs);
                adminDataCache.set(cacheScope, 'notifications', dbNotifs, 90_000);
              }
            })
            .catch(() => {});
        }
      })
      .catch((err) => console.warn('[Inventory Low-Stock Hook Warning]:', err));

    recordAuditLog(
      details?.markVerified ? 'Stock Verified' : 'Stock Adjusted',
      'Inventory',
      prod.sku || prod.id,
      `${effectiveDelta > 0 ? '+' : ''}${effectiveDelta} units for ${prod.name} (${prod.sku}). Stock: ${prevStock} → ${newStock}. Reason: ${reason}${details?.supplierName ? ` | Supplier: ${details.supplierName}` : ''}`,
      { productId: prod.id }
    );
  };

  // Bulk Inventory Update Handler (persists each product + writes per-product Stock History log with staff & reason)
  const handleBulkInventoryUpdate = async (payload: InventoryBulkExecutionPayload) => {
    if (!payload?.items || payload.items.length === 0) return;
    const staffId = currentStaff?.id || 'staff-root';
    const staffName = currentStaff?.name || 'Admin';
    const createdLogs: StockLog[] = [];

    for (const item of payload.items) {
      const reconciled = reconcileProductStockFields(item.nextProduct);
      await onUpdateProduct(reconciled);
      const entry = await logStockAdjustmentToDB({
        productId: reconciled.id,
        productName: reconciled.name,
        sku: reconciled.sku,
        movementType: item.log.movementType,
        staffId,
        staffName,
        staffRole: activeRole,
        previousStock: item.log.previousStock,
        newStock: item.log.newStock,
        quantityChanged: item.log.quantityChanged,
        reason: item.log.reason,
        supplierId: item.log.supplierId,
        supplierName: item.log.supplierName,
        isVerification: Boolean(item.log.isVerification),
      });
      createdLogs.push(entry);
    }

    setStockLogs((prev) => {
      const createdIds = new Set(createdLogs.map((l) => l.id));
      const next = [...createdLogs, ...prev.filter((l) => !createdIds.has(l.id))];
      adminDataCache.invalidateCollection(cacheScope, 'stockLogs');
      adminDataCache.set(cacheScope, 'stockLogs', next, 60_000);
      return next;
    });
    adminDataCache.invalidateCollection(cacheScope, 'products');

    recordAuditLog(
      payload.auditAction,
      'Inventory',
      `${payload.items.length} products`,
      `${payload.actionLabel} by ${staffName}`,
      { entityType: 'inventory', after: { count: payload.items.length } }
    );
  };

  // Customer block toggle
  const handleToggleCustomerStatus = (customerId: string, blockReason?: string) => {
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) return;

    const newBlockedState = !cust.isBlocked;
    const updated = {
      ...cust,
      isBlocked: newBlockedState,
      blockReason: newBlockedState ? blockReason || 'Manual restriction' : undefined,
    };

    setCustomers((prev) => prev.map((c) => (c.id === customerId ? updated : c)));
    adminDataCache.invalidateCollection(cacheScope, 'customers');
    saveCustomerToDB(updated);

    recordAuditLog(
      newBlockedState ? 'Customer Blocked' : 'Customer Unblocked',
      'customers',
      cust.mobile,
      `${newBlockedState ? 'Blocked' : 'Unblocked'} customer ${cust.name} (${cust.mobile}). Reason: ${blockReason || 'Admin Action'}`
    );
  };

  // Customer Password Reset by Admin
  const handleResetCustomerPassword = async (customerId: string, newPassword: string) => {
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) return;

    const updated: CustomerRecord = {
      ...cust,
      password: newPassword,
    };

    setCustomers((prev) => prev.map((c) => (c.id === customerId ? updated : c)));
    adminDataCache.invalidateCollection(cacheScope, 'customers');
    await updateCustomerInDB(customerId, { password: newPassword });

    // Update active logged in customer cache if this customer is currently active
    const cachedCustomer = localStorage.getItem('kenax_current_customer');
    if (cachedCustomer) {
      try {
        const parsed = JSON.parse(cachedCustomer);
        if (parsed.id === customerId) {
          parsed.password = newPassword;
          safeSetLocalStorage('kenax_current_customer', JSON.stringify(parsed));
        }
      } catch {}
    }

    recordAuditLog(
      'Customer Password Reset',
      'customers',
      cust.mobile,
      `Admin (${currentStaff?.name || 'Super Admin'}) reset password for customer ${cust.name} (${cust.mobile})`
    );
  };

  // Customer Profile Edit by Admin
  const handleEditCustomer = async (customerId: string, updatedData: Partial<CustomerRecord>) => {
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) return;

    const mergedCustomer: CustomerRecord = {
      ...cust,
      ...updatedData,
    };

    setCustomers((prev) => prev.map((c) => (c.id === customerId ? mergedCustomer : c)));
    adminDataCache.invalidateCollection(cacheScope, 'customers');
    await updateCustomerInDB(customerId, updatedData);

    recordAuditLog(
      'Customer Profile Updated',
      'customers',
      mergedCustomer.mobile,
      `Admin (${currentStaff?.name || 'Super Admin'}) updated profile details for customer ${mergedCustomer.name} (${mergedCustomer.mobile})`
    );
  };

  // Customer Account Deletion by Admin
  // CRITICAL REQUIREMENT: Customer profile is removed, but all orders/money receipts remain 100% intact and visible to admin!
  const handleDeleteCustomer = async (customerId: string) => {
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) return;

    const custMobile = cust.mobile;
    const custName = cust.name;
    const totalOrdersCount = orders.filter((o) => o.customerMobile === custMobile || o.customerId === customerId).length;

    // Delete customer record from state and database
    setCustomers((prev) => prev.filter((c) => c.id !== customerId));
    adminDataCache.invalidateCollection(cacheScope, 'customers');
    await deleteCustomerFromDB(customerId);

    // CRITICAL: All orders remain intact in state and in Firestore!
    recordAuditLog(
      'Customer Account Deleted',
      'customers',
      custMobile,
      `Admin (${currentStaff?.name || 'Super Admin'}) deleted customer account for ${custName} (${custMobile}). All ${totalOrdersCount} orders and transaction history were preserved for store records.`
    );
  };

  // Notifications (B2: strict 1:1 badge-to-panel parity combining live pending/low-stock alerts + DB notifications)
  const syncedNotifications = useMemo(
    () =>
      buildSyncedAdminNotifications({
        dbNotifications: notifications,
        orders,
        products,
        lowStockThreshold: settings.lowStockThreshold ?? 5,
        localReadIds: localReadNotifIds,
      }),
    [notifications, orders, products, settings.lowStockThreshold, localReadNotifIds]
  );

  const handleMarkNotificationRead = (notifId: string) => {
    setLocalReadNotifIds((prev) => {
      const next = new Set(prev);
      next.add(notifId);
      return next;
    });
    if (notifId.startsWith('live-')) return;
    setNotifications((prev) =>
      prev.map((n) => (n.id === notifId ? { ...n, isRead: true } : n))
    );
    adminDataCache.invalidate(cacheScope, 'notifications');
    markNotificationReadInDB(notifId);
  };

  // Staff Management (Cloud Firestore Single Source of Truth + SHA-256 hashed passwords)
  const handleAddStaff = async (newStaff: StaffUser) => {
    const cleanEmail = (newStaff.email || '').trim().toLowerCase();
    if (!cleanEmail) return;
    const exists = staffList.some(
      (s) => s.id !== newStaff.id && (s.email || '').trim().toLowerCase() === cleanEmail
    );
    if (exists) return;

    const normalizedStaff: StaffUser = { ...newStaff, email: cleanEmail };
    const safeForUi = stripStaffSecrets(normalizedStaff);
    setStaffList((prev) => {
      if (prev.some((s) => s.id !== safeForUi.id && (s.email || '').trim().toLowerCase() === cleanEmail)) {
        return prev;
      }
      const next = [safeForUi, ...prev.filter((s) => s.id !== safeForUi.id)];
      if (onUpdateStaffList) onUpdateStaffList(next);
      return next;
    });
    await saveStaffToDB(normalizedStaff);
    recordAuditLog(
      'New Staff Account Created',
      'staff',
      cleanEmail,
      `Created staff account for ${normalizedStaff.name} with role ${normalizedStaff.role}`
    );
  };

  const handleUpdateStaff = async (updatedStaff: StaffUser) => {
    const prevStaff = staffList.find((s) => s.id === updatedStaff.id);
    const activeSupers = staffList.filter(
      (s) => s.role === 'super_admin' && !s.isRemoved && s.isActive !== false && s.status !== 'suspended'
    );
    const nextIsActive = updatedStaff.isActive !== false && updatedStaff.status !== 'suspended';
    if (
      prevStaff &&
      prevStaff.role === 'super_admin' &&
      activeSupers.length <= 1 &&
      (updatedStaff.role !== 'super_admin' || !nextIsActive || updatedStaff.isRemoved)
    ) {
      return;
    }

    const normalizedForSave: StaffUser = {
      ...updatedStaff,
      isActive: nextIsActive,
      status: nextIsActive ? 'active' : 'suspended',
    };
    const safeForUi = stripStaffSecrets(normalizedForSave);
    setStaffList((prev) => {
      const next = prev.map((s) => (s.id === safeForUi.id ? safeForUi : s));
      if (onUpdateStaffList) onUpdateStaffList(next);
      return next;
    });

    // If the updated staff is currently active or super admin, sync passwordless session metadata only
    const isCurrentActive =
      currentStaff?.id === safeForUi.id ||
      (currentStaff?.email && safeForUi.email && currentStaff.email.toLowerCase() === safeForUi.email.toLowerCase()) ||
      authenticatedStaff?.id === safeForUi.id ||
      (authenticatedStaff?.email && safeForUi.email && authenticatedStaff.email.toLowerCase() === safeForUi.email.toLowerCase());

    if (isCurrentActive) {
      setCurrentStaff(safeForUi);
      setAuthenticatedStaff(safeForUi);
      saveStaffSession(safeForUi);
      if (onUpdateCurrentStaff) {
        onUpdateCurrentStaff(safeForUi);
      }
    }

    const changes: string[] = [];
    if (prevStaff && prevStaff.role !== safeForUi.role) {
      changes.push(`Role: ${prevStaff.role} → ${safeForUi.role}`);
    }
    if (prevStaff && prevStaff.isActive !== safeForUi.isActive) {
      changes.push(`Status: ${safeForUi.isActive ? 'Active' : 'Suspended'}`);
    }
    if (prevStaff && prevStaff.status !== safeForUi.status && safeForUi.status) {
      changes.push(`Account Status: ${prevStaff.status || 'active'} → ${safeForUi.status}`);
    }

    await saveStaffToDB(normalizedForSave);
    recordAuditLog(
      prevStaff && prevStaff.role !== safeForUi.role
        ? 'Staff Role Changed'
        : prevStaff && (prevStaff.isActive !== safeForUi.isActive || prevStaff.status !== safeForUi.status)
        ? safeForUi.isActive === false || safeForUi.status === 'suspended'
          ? 'Staff Suspended'
          : 'Staff Activated'
        : 'Staff Account Updated',
      'Staff',
      safeForUi.email,
      changes.length > 0
        ? `Updated ${safeForUi.name} (${safeForUi.email}): ${changes.join(', ')}`
        : `Updated profile/phone/permissions for ${safeForUi.name} (${safeForUi.email})`,
      {
        entityType: 'staff',
        entityId: safeForUi.id,
        before: prevStaff
          ? {
              role: prevStaff.role,
              status: prevStaff.isActive !== false && prevStaff.status !== 'suspended' ? 'active' : 'suspended',
            }
          : undefined,
        after: {
          role: safeForUi.role,
          status: safeForUi.isActive !== false && safeForUi.status !== 'suspended' ? 'active' : 'suspended',
        },
      }
    );
  };

  const handleDeleteStaff = async (staffId: string) => {
    const target = staffList.find((s) => s.id === staffId);
    if (!target) return;

    // F7: Self-lockout & last active Super Admin logic guard
    const isSelf = Boolean(currentStaff?.id && currentStaff.id === target.id);
    const activeSupers = staffList.filter(
      (s) => s.role === 'super_admin' && !s.isRemoved && s.isActive !== false && s.status !== 'suspended'
    );
    const isLastActiveSuper =
      target.role === 'super_admin' &&
      target.isActive !== false &&
      target.status !== 'suspended' &&
      !target.isRemoved &&
      activeSupers.length <= 1;
    if (isSelf || isLastActiveSuper) return;

    // Hard permanent delete in Cloud Firestore
    setStaffList((prev) => {
      const next = prev.filter((s) => s.id !== staffId);
      if (onUpdateStaffList) onUpdateStaffList(next);
      return next;
    });

    await deleteStaffFromDB(staffId, target.email);

    recordAuditLog(
      'Staff Member Deleted',
      'staff',
      target.email,
      `Super Admin (${currentStaff?.name || 'Super Admin'}) permanently deleted staff account for ${target.name} (${target.email}, role: ${target.role}). Login revoked and account purged.`
    );
  };

  const handleRestoreStaff = async (staffId: string) => {
    const target = staffList.find((s) => s.id === staffId);
    if (!target) return;

    const restoredStaff: StaffUser = {
      ...stripStaffSecrets(target),
      isRemoved: false,
      status: 'active',
      isActive: true,
      removedAt: undefined,
      removedBy: undefined,
    };

    setStaffList((prev) => {
      const next = prev.map((s) => (s.id === staffId ? restoredStaff : s));
      if (onUpdateStaffList) onUpdateStaffList(next);
      return next;
    });

    await saveStaffToDB(restoredStaff);

    recordAuditLog(
      'Staff Member Restored',
      'staff',
      restoredStaff.email,
      `Restored access for staff user ${restoredStaff.name} (${restoredStaff.role}).`
    );
  };

  const handleToggleStaffStatus = async (staffId: string) => {
    const target = staffList.find((s) => s.id === staffId);
    if (!target) return;

    const currentlyActive = target.isActive !== false && target.status !== 'suspended';
    const nextActive = !currentlyActive;

    // F7: Self-lockout & last active Super Admin logic guard
    const isSelf = Boolean(currentStaff?.id && currentStaff.id === target.id);
    const activeSupers = staffList.filter(
      (s) => s.role === 'super_admin' && !s.isRemoved && s.isActive !== false && s.status !== 'suspended'
    );
    const isLastActiveSuper = target.role === 'super_admin' && currentlyActive && activeSupers.length <= 1;
    if (!nextActive && (isSelf || isLastActiveSuper)) return;

    const updated: StaffUser = {
      ...stripStaffSecrets(target),
      isActive: nextActive,
      status: nextActive ? 'active' : 'suspended',
    };
    await handleUpdateStaff(updated);
  };

  const handleMergeDuplicateStaff = async (mergedSurvivor: StaffUser, removeStaffId: string) => {
    const res = await mergeDuplicateStaffInDB(mergedSurvivor, removeStaffId);
    const cleanSurvivor = stripStaffSecrets(res.staff);
    setStaffList((prev) => {
      const withoutRemoved = prev.filter((s) => s.id !== removeStaffId);
      const hasSurvivor = withoutRemoved.some((s) => s.id === cleanSurvivor.id);
      const next = hasSurvivor
        ? withoutRemoved.map((s) => (s.id === cleanSurvivor.id ? cleanSurvivor : s))
        : [cleanSurvivor, ...withoutRemoved];
      if (onUpdateStaffList) onUpdateStaffList(next);
      return next;
    });
    if (
      currentStaff?.id === removeStaffId ||
      currentStaff?.id === cleanSurvivor.id ||
      authenticatedStaff?.id === removeStaffId ||
      authenticatedStaff?.id === cleanSurvivor.id
    ) {
      setCurrentStaff(cleanSurvivor);
      setAuthenticatedStaff(cleanSurvivor);
    }
    recordAuditLog(
      'Duplicate Staff Merged',
      'Staff',
      cleanSurvivor.email,
      `Merged duplicate staff record (${removeStaffId}) into surviving record (${cleanSurvivor.id}) for ${cleanSurvivor.name} (${cleanSurvivor.email}).`
    );
  };

  // Dropshipping & Supplier Management (Cloud Firestore + in-memory cache only)
  const handleAddSupplier = async (supplier: Supplier) => {
    setSuppliers((prev) => {
      const next = [supplier, ...prev.filter((s) => s.id !== supplier.id)];
      adminDataCache.set(cacheScope, 'suppliers', next, 120_000);
      return next;
    });
    await saveSupplierToDB(supplier);
    recordAuditLog(
      'Supplier Added',
      'products',
      supplier.name,
      `Registered sourcing supplier ${supplier.name} for dropshipping`
    );
  };

  const handleUpdateSupplier = async (supplier: Supplier) => {
    setSuppliers((prev) => {
      const next = prev.map((s) => (s.id === supplier.id ? supplier : s));
      adminDataCache.set(cacheScope, 'suppliers', next, 120_000);
      return next;
    });
    await updateSupplierInDB(supplier);
    recordAuditLog(
      'Supplier Updated',
      'products',
      supplier.name,
      `Updated supplier info for ${supplier.name}`
    );
  };

  const handleDeleteSupplier = async (supplierId: string) => {
    const supp = suppliers.find((s) => s.id === supplierId);
    setSuppliers((prev) => {
      const next = prev.filter((s) => s.id !== supplierId);
      adminDataCache.set(cacheScope, 'suppliers', next, 120_000);
      return next;
    });
    await deleteSupplierFromDB(supplierId);
    if (supp) {
      recordAuditLog(
        'Supplier Deleted',
        'products',
        supp.name,
        `Removed supplier ${supp.name} from dropshipping directory`
      );
    }
  };

  // Sourcing Location Handlers (Own Stock Wholesalers)
  const handleAddSourcingLocation = async (location: SourcingLocation) => {
    setSourcingLocations((prev) => {
      const next = [location, ...prev.filter((l) => l.id !== location.id)];
      adminDataCache.set(cacheScope, 'sourcingLocations', next, 120_000);
      return next;
    });
    await saveSourcingLocationToDB(location);
    recordAuditLog(
      'Wholesaler Registered',
      'products',
      location.vendorName,
      `Registered new wholesale sourcing location ${location.vendorName} (${location.marketName || location.address})`
    );
  };

  const handleUpdateSourcingLocation = async (location: SourcingLocation) => {
    setSourcingLocations((prev) => {
      const exists = prev.some((l) => l.id === location.id);
      const next = exists
        ? prev.map((l) => (l.id === location.id ? location : l))
        : [location, ...prev];
      adminDataCache.set(cacheScope, 'sourcingLocations', next, 120_000);
      return next;
    });
    await updateSourcingLocationInDB(location);
    recordAuditLog(
      'Wholesaler Updated',
      'products',
      location.vendorName,
      `Updated wholesaler sourcing details for ${location.vendorName}`
    );
  };

  const handleDeleteSourcingLocation = async (locationId: string) => {
    const loc = sourcingLocations.find((l) => l.id === locationId);
    setSourcingLocations((prev) => {
      const next = prev.filter((l) => l.id !== locationId);
      adminDataCache.set(cacheScope, 'sourcingLocations', next, 120_000);
      return next;
    });
    await deleteSourcingLocationFromDB(locationId);
    if (loc) {
      recordAuditLog(
        'Wholesaler Deleted',
        'products',
        loc.vendorName,
        `Deleted wholesale sourcing location ${loc.vendorName} from directory`
      );
    }
  };

  const openAddProductPage = (supplierPreFill: Supplier | null = null) => {
    setEditingProductId(null);
    setDuplicateSourceProduct(null);
    setTargetSupplierForNewProduct(supplierPreFill);
    setIsProductEditorDirty(false);
    navigateAdminTab('product-edit', { extraParams: { id: null } });
  };

  const openEditProductPage = (product: Product) => {
    setEditingProductId(product.id);
    setDuplicateSourceProduct(null);
    setTargetSupplierForNewProduct(null);
    setIsProductEditorDirty(false);
    navigateAdminTab('product-edit', { extraParams: { id: product.id } });
  };

  const openDuplicateProductPage = (product: Product) => {
    setEditingProductId(null);
    setDuplicateSourceProduct(product);
    setTargetSupplierForNewProduct(null);
    setIsProductEditorDirty(false);
    navigateAdminTab('product-edit', { extraParams: { id: null } });
  };

  const openProductPerformancePage = (product: Product) => {
    setPerformanceProductId(product.id);
    navigateAdminTab('product-performance', { extraParams: { product: product.id, ptab: null } });
  };

  const openSupplierInTab = useCallback(
    (supplierId?: string) => {
      setTargetSupplierIdToOpen(supplierId ? supplierId : null);
      navigateAdminTab('dropshipping');
    },
    [navigateAdminTab]
  );

  const openCustomerPerformancePage = (customerKey: string) => {
    setPerformanceCustomerKey(customerKey);
    navigateAdminTab('customer-performance', { extraParams: { customer: customerKey } });
  };

  const clearPendingOpenOrderId = useCallback(() => setPendingOpenOrderId(null), []);
  const clearPendingCreateOrderPrefill = useCallback(() => {
    setPendingCreateOrderPrefill(null);
    convertingIncompleteLeadRef.current = null;
  }, []);
  const clearPendingOrdersTabOverride = useCallback(() => setPendingOrdersTabOverride(null), []);
  const clearPendingOpenCreateOrder = useCallback(() => setPendingOpenCreateOrder(false), []);

  const openBrandPerformancePage = (brand: BrandRecord) => {
    setPerformanceBrandId(brand.id);
    navigateAdminTab('brand-performance', { extraParams: { brand: brand.id } });
  };

  const handleAddCustomerStaffNote = async (payload: {
    identityKey: string;
    normalizedPhone?: string;
    customerEmail?: string;
    text: string;
  }) => {
    const staffName = currentStaff?.name || authenticatedStaff?.name || 'Admin';
    const staffId = currentStaff?.id || authenticatedStaff?.id || 'staff';
    const authUid = auth?.currentUser?.uid || '';
    const note: CustomerStaffNote = {
      id: `csn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      identityKey: payload.identityKey,
      normalizedPhone: payload.normalizedPhone || undefined,
      customerEmail: payload.customerEmail || undefined,
      text: payload.text.trim(),
      authorId: authUid || staffId,
      authorName: staffName,
      authorRole: activeRole,
      createdAt: new Date().toISOString(),
    };
    const saved = await addCustomerStaffNoteToDB(note);
    setCustomerStaffNotes((prev) =>
      prev.some((n) => n.id === saved.id) ? prev : [saved, ...prev]
    );
    recordAuditLog(
      'Customer Note Added',
      'Customers',
      payload.normalizedPhone || payload.identityKey,
      `Added internal note for customer ${payload.normalizedPhone || payload.identityKey}`
    );
  };

  const handleUpdateCustomerStaffNote = async (noteId: string, text: string) => {
    const trimmed = text.trim();
    const updatedAt = new Date().toISOString();
    await updateCustomerStaffNoteInDB(noteId, trimmed);
    setCustomerStaffNotes((prev) =>
      prev.map((n) => (n.id === noteId ? { ...n, text: trimmed, updatedAt } : n))
    );
  };

  const handleDeleteCustomerStaffNote = async (noteId: string) => {
    await deleteCustomerStaffNoteFromDB(noteId);
    setCustomerStaffNotes((prev) => prev.filter((n) => n.id !== noteId));
  };

  const handleEditProductFromSupplier = (product: Product) => {
    openEditProductPage(product);
  };

  const handleAddProductForSupplier = (supplier: Supplier) => {
    openAddProductPage(supplier);
  };

  // Automatically reset tab to overview if tested role does not have permission to view current tab
  useEffect(() => {
    if (activeRole === 'super_admin') return;
    const permissions = getEffectiveRolePermissions(activeRole);

    const tabPermissionMap: Record<string, string> = {
      overview: 'reports.view',
      performance: 'performance.view',
      'my-dashboard': 'my_dashboard.view',
      orders: 'orders.view',
      'cart-activities': 'orders.cart_activities',
      'wishlist-activities': 'orders.wishlist_activities',
      payments: 'payments.view',
      'payment-gateways': 'payments.gateways',
      'delivery-advance': 'payments.verify',
      reports: 'reports.view',
      products: 'products.view',
      variants: 'products.view',
      'product-edit': 'products.view',
      'product-performance': 'products.view',
      advertiser: 'marketing.view',
      'facebook-ads': 'marketing.view',
      'tiktok-ads': 'marketing.tiktok',
      'google-ads': 'marketing.view',
      dropshipping: 'suppliers.view',
      dealers: 'suppliers.view',
      categories: 'categories.manage',
      inventory: 'inventory.view',
      coupons: 'coupons.view',
      customers: 'customers.view',
      'customer-performance': 'customers.view',
      reviews: 'reviews.view',
      delivery: 'delivery.view',
      staff: 'staff.view',
      roles: 'roles.view',
      'chat-bot': 'chatbot.ai',
      'chat-bot-management': 'chatbot.ai',
      'telegram-bot': 'chatbot.telegram',
      'sms-gateway': 'chatbot.sms',
      'gmail-alerts': 'chatbot.email',
      'seo-settings': 'seo.manage',
      logs: 'logs.view',
      settings: 'settings.view',
    };

    if (
      currentTab === 'integration-settings' ||
      currentTab === 'muse-permissions'
    ) {
      navigateAdminTab('overview', { replace: true, bypassDirtyCheck: true });
      return;
    }

    if (currentTab === ACCOUNTING_MAIN_TAB_ID || isLegacyCostsTab(currentTab)) {
      if (!resolveAccountingAccess(activeRole, permissions).canViewTab) {
        navigateAdminTab('overview', { replace: true, bypassDirtyCheck: true });
      }
      return;
    }

    // Keep delivery / courier-khata in-place so unauthorized staff see "অনুমতি নেই" instead of silent bounce or login redirect
    if (currentTab === 'delivery' || currentTab === 'courier-khata') {
      return;
    }

    if (isMergedOrderSecurityTab(currentTab)) {
      if (!resolveOrderSecurityPermissions(activeRole, permissions).canViewMergedTab) {
        navigateAdminTab('overview', { replace: true, bypassDirtyCheck: true });
      }
      return;
    }

    if (isRelocatedSettingsTab(currentTab)) {
      if (!resolveSettingsAreaPermissions(activeRole, permissions).canViewSettingsTab) {
        navigateAdminTab('overview', { replace: true, bypassDirtyCheck: true });
      }
      return;
    }

    if (isMergedOffersCouponsTab(currentTab)) {
      if (!resolveOffersCouponsPermissions(activeRole, permissions).canViewMergedTab) {
        navigateAdminTab('overview', { replace: true, bypassDirtyCheck: true });
      }
      return;
    }

    if (isMergedPaymentsAdvanceTab(currentTab)) {
      if (!resolvePaymentsAdvancePermissions(activeRole, permissions).canViewMergedTab) {
        navigateAdminTab('overview', { replace: true, bypassDirtyCheck: true });
      }
      return;
    }

    const reqPerm = tabPermissionMap[currentTab];
    if (reqPerm && !hasPermission(activeRole, permissions, reqPerm)) {
      navigateAdminTab('overview', { replace: true, bypassDirtyCheck: true });
    }
  }, [activeRole, currentTab, rolePermissionsConfig]);

  const canViewDelivery = hasDeliveryPermission(
    activeRole,
    getEffectiveRolePermissions(activeRole)
  );

  // Computed counts for badges — sidebar Orders badge shows UNSEEN orders for this staff (0 = hidden)
  const { isOrderSeen } = useOrderSeenState(currentStaff, activeRole);
  const unseenOrdersCount = useMemo(
    () => scopeOrdersForStaff(orders, activeRole, currentStaff).filter((o) => !isOrderSeen(o)).length,
    [orders, activeRole, currentStaff, isOrderSeen]
  );

  const confirmedOrdersCount = orders.filter((o) => {
    const s = (o.orderStatus || (o as any).status || '').toString().trim().toLowerCase();
    return (
      s === 'confirmed' ||
      s === 'processing' ||
      s === 'packed' ||
      s === 'picked' ||
      s === 'shipped' ||
      s === 'out for delivery' ||
      s === 'out_for_delivery' ||
      s === 'delivered'
    );
  }).length;

  const lowStockCount = products.filter((p) => p.stock <= 10).length;

  const [chatUnreadCount, setChatUnreadCount] = useState<number>(() => {
    try {
      return loadUnifiedBotConversations()
        .map((c) => applyPersistentReadState(c))
        .filter((c) => (isPreviewEnvironment() || !c.isTest) && (c.unreadCount || 0) > 0).length;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    let latestWaMessages: any[] = [];
    let latestWaPinned: string[] = [];
    let latestWaCustomNames: Record<string, string> = {};
    const recomputeUnread = () => {
      try {
        const waConvs = groupMessagesIntoConversations(
          latestWaMessages,
          latestWaCustomNames,
          latestWaPinned
        );
        setChatUnreadCount(
          countUnreadUnifiedPlusWhatsApp(loadUnifiedBotConversations(), waConvs)
        );
      } catch {}
    };
    recomputeUnread();
    const unsubWaMsgs = subscribeToWhatsAppMessages((msgs) => {
      latestWaMessages = msgs || [];
      recomputeUnread();
    });
    const unsubWaPin = subscribeToWhatsAppPinnedChats((pinned) => {
      latestWaPinned = pinned || [];
      recomputeUnread();
    });
    const unsubWaNames = subscribeToWhatsAppCustomNames((names) => {
      latestWaCustomNames = names || {};
      recomputeUnread();
    });
    const unsubUnified = subscribeChatBotUnifiedSync(recomputeUnread);
    const unsubReadState = subscribeSharedChatReadState(recomputeUnread);
    return () => {
      unsubWaMsgs();
      unsubWaPin();
      unsubWaNames();
      unsubUnified();
      unsubReadState();
    };
  }, []);

  // Direct Logout Handler - Clears Firebase Auth, session tokens, history trail, and in-memory admin cache completely
  const handleDirectLogout = () => {
    const leavingStaff = currentStaff;
    adminDataCache.clearAll();
    setCurrentStaff(null);
    setAuthenticatedStaff(null);
    markStaffOfflineNow(leavingStaff)
      .catch(() => {})
      .finally(() => {
        signOutStaffAuth().catch(() => {
          clearStaffSession();
        });
      });
    setIsLoginModalOpen(false);
    clearAdminSessionHistoryTrail('/');

    if (onLogout) {
      onLogout();
    } else if (onNavigateToStore) {
      onNavigateToStore();
    }
  };

  // Register top-level AdminPortal modals & mobile drawer with browser Back history stack
  useHistoryModal(Boolean(selectedInvoiceOrder), () => setSelectedInvoiceOrder(null), 'admin-invoice-modal');
  useHistoryModal(isLoginModalOpen, () => setIsLoginModalOpen(false), 'admin-login-modal');
  useHistoryModal(isChangePasswordOpen, () => setIsChangePasswordOpen(false), 'admin-change-password-modal');
  useHistoryModal(Boolean(pendingTabNavigation), () => setPendingTabNavigation(null), 'admin-unsaved-guard-modal');
  useHistoryModal(isMobileMenuOpen, () => setIsMobileMenuOpen(false), 'admin-mobile-sidebar');

  // Keep frequently revisited core tabs mounted in hidden containers once opened
  // so re-opening Overview, Orders, or Payments (COD/Advance) is 0ms instant with preserved state.
  const [visitedCoreTabs, setVisitedCoreTabs] = useState<{
    overview: boolean;
    orders: boolean;
    paymentsAdvance: boolean;
  }>(() => ({
    overview: currentTab === 'overview',
    orders: currentTab === 'orders',
    paymentsAdvance: isMergedPaymentsAdvanceTab(currentTab),
  }));

  useEffect(() => {
    setVisitedCoreTabs((prev) => {
      const nextOverview = prev.overview || currentTab === 'overview';
      const nextOrders = prev.orders || currentTab === 'orders';
      const nextPayments = prev.paymentsAdvance || isMergedPaymentsAdvanceTab(currentTab);
      if (
        nextOverview === prev.overview &&
        nextOrders === prev.orders &&
        nextPayments === prev.paymentsAdvance
      ) {
        return prev;
      }
      return {
        overview: nextOverview,
        orders: nextOrders,
        paymentsAdvance: nextPayments,
      };
    });
  }, [currentTab]);

  const activeSkeletonVariant: 'dashboard' | 'table' | 'settings' | 'cards' =
    currentTab === 'overview' ||
    currentTab === 'performance' ||
    currentTab === 'my-dashboard' ||
    currentTab === 'accounting' ||
    currentTab === 'brand-performance'
      ? 'dashboard'
      : isRelocatedSettingsTab(currentTab) ||
          currentTab === 'integration-settings' ||
          currentTab === 'muse-permissions' ||
          currentTab === 'alert-center' ||
          currentTab === 'system-maintenance' ||
          isMergedOrderSecurityTab(currentTab)
        ? 'settings'
        : isMergedOffersCouponsTab(currentTab) ||
            currentTab === 'categories' ||
            currentTab === 'variants' ||
            currentTab === 'brands' ||
            currentTab === 'payment-gateways'
          ? 'cards'
          : 'table';

  return (
    <div className="admin-portal-root min-h-screen bg-[#F4F6FA] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans">
      {/* Fixed Desktop / Drawer Mobile Sidebar */}
      <AdminSidebar
        currentTab={currentTab}
        onSelectTab={navigateAdminTab}
        currentRole={activeRole}
        currentStaff={currentStaff}
        onLogout={handleDirectLogout}
        onNavigateToStore={() => {
          if (onNavigateToStore) onNavigateToStore();
        }}
        unseenOrdersCount={unseenOrdersCount}
        confirmedOrdersCount={confirmedOrdersCount}
        incompleteOrdersCount={activeIncompleteLeadsCount}
        chatUnreadCount={chatUnreadCount}
        lowStockCount={lowStockCount}
        liveCartsCount={liveCartsCount}
        liveWishlistsCount={customers.filter((c) => c.wishlist && c.wishlist.length > 0).length}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={handleToggleSidebarCollapse}
        customLogoUrl={settings.customLogo}
        siteName={settings.siteName}
      />

      {/* Main Content Area (Offset by 72px/250px for sidebar on lg screens with smooth transition) */}
      <div
        className={`${
          isSidebarCollapsed ? 'lg:pl-[72px]' : 'lg:pl-[250px]'
        } flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ease-out`}
      >
        {/* Top Header */}
        <AdminHeader
          currentTab={currentTab}
          onSelectTab={navigateAdminTab}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebarCollapse={handleToggleSidebarCollapse}
          notifications={syncedNotifications}
          onMarkNotificationRead={handleMarkNotificationRead}
          onOpenPendingOrders={() => {
            setPendingOrdersTabOverride('pending');
            navigateAdminTab('orders');
          }}
          onOpenLowStockInventory={() => {
            setPendingInventoryFilter('low_or_out');
            navigateAdminTab('inventory');
          }}
          currentStaff={currentStaff}
          currentRole={activeRole}
          onLogout={handleDirectLogout}
          onNavigateToStore={() => {
            if (onNavigateToStore) onNavigateToStore();
          }}
          onOpenAddProduct={() => openAddProductPage(null)}
          onOpenChangePassword={() => setIsChangePasswordOpen(true)}
          siteSettings={settings}
          orders={orders}
          products={products}
          customers={customers}
          onNavigateToOrdersWithPhone={(phone) => {
            setOrdersInitialSearch(phone);
            navigateAdminTab('orders');
          }}
          onOpenCourierFraudWithReport={(report) => {
            setFraudInitialReport(report);
            navigateAdminTab('courier-fraud');
          }}
          onOpenOrder={(order) => {
            setPendingOpenOrderId(order.id);
            navigateAdminTab('orders', { extraParams: { orderId: order.id, orderMode: 'view' } });
          }}
          onOpenProduct={(product) => {
            const staffPerms = currentStaff?.permissions || [];
            if (hasPermission(activeRole, staffPerms, 'products.edit')) {
              openEditProductPage(product);
            } else {
              openProductPerformancePage(product);
            }
          }}
          onOpenCustomer={(customerKey) => {
            openCustomerPerformancePage(customerKey);
          }}
          liveTeamPresence={liveTeamPresence}
        />

        {/* Tab Body (extra bottom padding on mobile so fixed bottom nav never covers content) */}
        <main
          className={`flex-1 min-w-0 w-full max-w-[99%] 2xl:max-w-[1720px] mx-auto ${
            currentTab === 'chat-bot'
              ? 'p-1.5 sm:p-2.5 lg:p-3 pb-20 md:pb-3'
              : 'p-2 sm:p-4 lg:p-5 pb-24 md:pb-5'
          }`}
        >
          <Suspense fallback={<AdminSectionSkeleton variant={activeSkeletonVariant} />}>
            {(currentTab === 'overview' || visitedCoreTabs.overview) && (
            <div className={currentTab === 'overview' ? '' : 'hidden'}>
              <AdminOverview
                orders={orders}
                products={products}
                customers={customers}
                activityLogs={activityLogs}
                expenses={expenses}
                otherProfits={otherProfits}
                onAddExpense={handleAddExpense}
                onSelectTab={navigateAdminTab}
                onViewOrder={(order) => {
                  setPendingOpenOrderId(order.id);
                  navigateAdminTab('orders', { extraParams: { orderId: order.id, orderMode: 'view' } });
                }}
                onPrintInvoice={(order) => setSelectedInvoiceOrder(order)}
                onOpenPendingOrders={() => {
                  setPendingOrdersTabOverride('pending');
                  navigateAdminTab('orders');
                }}
                onOpenLowStockInventory={() => {
                  setPendingInventoryFilter('low_or_out');
                  navigateAdminTab('inventory');
                }}
                onOpenCreateOrder={() => {
                  setPendingOpenCreateOrder(true);
                  navigateAdminTab('orders');
                }}
                isInitialLoading={ordersLoaded === false || productsLoaded === false}
                currentRole={activeRole}
                currentStaff={currentStaff}
                lowStockThreshold={settings.lowStockThreshold ?? 5}
                totalCustomersCount={totalCustomersCount}
                settings={settings}
              />
            </div>
          )}

          {currentTab === 'performance' && (
            <AdminPerformanceOverview
              staffList={staffList}
              orders={orders}
              reviews={reviews}
              activityLogs={activityLogs}
              currentRole={activeRole}
              currentStaff={currentStaff}
              onSelectTab={navigateAdminTab}
              onOpenOrder={(orderId) => {
                setPendingOpenOrderId(orderId);
                navigateAdminTab('orders', { extraParams: { orderId, orderMode: 'view' } });
              }}
              onUpdateStaff={handleUpdateStaff}
              onRecordAuditLog={recordAuditLog}
            />
          )}

          {currentTab === 'my-dashboard' && (
            <AdminMyDashboard
              orders={orders}
              staffList={staffList}
              currentStaff={currentStaff}
              currentRole={activeRole}
              activityLogs={activityLogs}
              onUpdateOrderStatus={handleUpdateOrderStatus}
              onPrintInvoice={(order) => setSelectedInvoiceOrder(order)}
              onSelectTab={navigateAdminTab}
              onOpenMyPerformanceProfile={() => {
                navigateAdminTab('performance');
              }}
            />
          )}

          {(currentTab === 'orders' || currentTab === 'confirmed-orders' || visitedCoreTabs.orders) && (
            <div className={currentTab === 'orders' || currentTab === 'confirmed-orders' ? '' : 'hidden'}>
              <AdminOrders
                key={`${currentTab === 'confirmed-orders' ? 'confirmed-orders' : 'orders'}_${ordersInitialSearch}`}
                orders={orders}
                products={products}
                staffList={staffList}
                liveTeamPresence={liveTeamPresence}
                allOrderPresencesMap={allOrderPresencesMap}
                presenceNowTick={presenceNowTick}
                liveNewOrdersCount={liveNewOrdersCount}
                onDismissLiveNewOrders={() => setLiveNewOrdersCount(0)}
                isLoading={ordersLoaded === false}
              initialScope={currentTab === 'confirmed-orders' ? 'confirmed' : 'pending'}
              isConfirmedOrdersTab={currentTab === 'confirmed-orders'}
              initialSearchQuery={currentTab === 'orders' ? ordersInitialSearch : ''}
              initialOpenOrderId={pendingOpenOrderId}
              onClearInitialOpenOrderId={clearPendingOpenOrderId}
              initialCreatePrefill={pendingCreateOrderPrefill}
              onClearInitialCreatePrefill={clearPendingCreateOrderPrefill}
              initialTabOverride={pendingOrdersTabOverride}
              onClearInitialTabOverride={clearPendingOrdersTabOverride}
              initialOpenCreateModal={pendingOpenCreateOrder}
              onClearInitialOpenCreateModal={clearPendingOpenCreateOrder}
              onNavigateToOrdersWithSearch={(searchIp) => {
                setOrdersInitialSearch(searchIp);
                navigateAdminTab('orders');
              }}
              onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
              onOpenProductPerformance={(productId) => {
                const prod = products.find((p) => p.id === productId);
                if (prod) openProductPerformancePage(prod);
              }}
              onOpenCustomerPerformance={(customerKey) => {
                openCustomerPerformancePage(customerKey);
              }}
              onUpdateOrderStatus={(orderId, status, courier, tracking, staff, adminNotes, trackingUrl, options) => {
                adminDataCache.invalidateCollection(cacheScope, 'orders');
                handleUpdateOrderStatus(orderId, status, courier, tracking, staff, adminNotes, trackingUrl, options);
              }}
              onUpdateOrder={(orderId, updates) => {
                adminDataCache.invalidateCollection(cacheScope, 'orders');
                const prevOrder = orders.find((o) => o.id === orderId);
                if (onUpdateOrder) onUpdateOrder(orderId, updates);
                const beforeMap: Record<string, any> = {};
                const afterMap: Record<string, any> = {};
                const keys = Object.keys(updates || {}).filter(Boolean);
                for (const k of keys.slice(0, 8)) {
                  const prevVal = prevOrder ? (prevOrder as any)[k] : undefined;
                  const nextVal = (updates as any)[k];
                  if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
                    beforeMap[k] = prevVal ?? '—';
                    afterMap[k] = nextVal ?? '—';
                  }
                }
                const humanDetails = formatOrderUpdateSummary({
                  orderId,
                  before: beforeMap,
                  after: afterMap,
                  changedKeys: keys,
                  isBn: true,
                });
                recordAuditLog(
                  'Order Updated',
                  'Orders',
                  orderId,
                  humanDetails,
                  {
                    orderId,
                    entityType: 'order',
                    entityId: orderId,
                    before: Object.keys(beforeMap).length > 0 ? beforeMap : undefined,
                    after: Object.keys(afterMap).length > 0 ? afterMap : undefined,
                  }
                );
              }}
              onVerifyPayment={(orderId) => {
                adminDataCache.invalidateCollection(cacheScope, 'orders');
                handleVerifyPayment(orderId);
              }}
              onPrintInvoice={(order) => setSelectedInvoiceOrder(order)}
              onAddOrder={async (newOrd) => {
                adminDataCache.invalidateCollection(cacheScope, 'orders');
                const activeLead = convertingIncompleteLeadRef.current;
                const activeCommentRef = creatingOrderFromCommentRef.current;
                const orderPayload: Order = activeLead
                  ? {
                      ...newOrd,
                      id: 'KB-PENDING',
                      isIncompleteOrder: false,
                      convertedFromIncompleteId: activeLead.id,
                    }
                  : newOrd;
                const saved = onAddOrder ? await onAddOrder(orderPayload) : undefined;
                const persistedId =
                  saved && typeof saved === 'object' && 'id' in saved ? String(saved.id || '').trim() : '';
                if (!persistedId || persistedId.includes('PENDING')) {
                  throw new Error('অর্ডারটি সংরক্ষণ করা যায়নি — পুনরায় চেষ্টা করুন।');
                }
                if (activeLead) {
                  convertingIncompleteLeadRef.current = null;
                  setPendingCreateOrderPrefill(null);
                  upsertIncompleteOrderInDB({
                    ...activeLead,
                    status: 'converted_manual',
                    convertedOrderId: persistedId,
                    convertedAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  }).catch(() => {});
                  recordAuditLog(
                    'Incomplete Order Converted',
                    'orders',
                    persistedId,
                    `অসম্পূর্ণ লিড (${activeLead.customerMobile || activeLead.customerName || activeLead.id}) থেকে অর্ডার ${persistedId} তৈরি করা হয়েছে`
                  );
                } else if (activeCommentRef) {
                  creatingOrderFromCommentRef.current = null;
                  setPendingCreateOrderPrefill(null);
                  const orderNumber =
                    (saved &&
                      typeof saved === 'object' &&
                      'siteOrderNumber' in saved &&
                      String((saved as Order).siteOrderNumber || '').trim()) ||
                    persistedId;
                  patchUnifiedCommentConversationState(activeCommentRef.conversationId, {
                    linkedOrderId: persistedId,
                    linkedOrderNumber: orderNumber,
                    orderId: persistedId,
                    outcome: 'ordered',
                    orderLinkFailed: false,
                    orderLinkError: undefined,
                  });
                  void linkOrderToCommentApi({
                    conversationId: activeCommentRef.conversationId,
                    commentId: activeCommentRef.commentId,
                    orderId: persistedId,
                    orderNumber,
                  }).catch((err: any) => {
                    patchUnifiedCommentConversationState(activeCommentRef.conversationId, {
                      linkedOrderId: persistedId,
                      linkedOrderNumber: orderNumber,
                      orderId: persistedId,
                      outcome: 'ordered',
                      orderLinkFailed: true,
                      orderLinkError:
                        err?.message ||
                        'অর্ডার তৈরি হয়েছে, তবে কমেন্টের সাথে সার্ভারে লিঙ্ক করা যায়নি',
                    });
                  });
                  recordAuditLog(
                    'Comment Order Created',
                    'orders',
                    persistedId,
                    `Facebook কমেন্ট (${activeCommentRef.commentId}) থেকে অর্ডার ${orderNumber} তৈরি করা হয়েছে`
                  );
                } else {
                  recordAuditLog('Manual Order Created', 'orders', persistedId, `Created manual order ${persistedId} for ${newOrd.customerName} (৳${newOrd.totalAmount})`);
                }
                return saved;
              }}
              currentRole={activeRole}
              currentStaff={currentStaff}
              settings={settings}
              onUpdateSettings={onUpdateSettings}
              blockedIps={blockedIps}
              onBlockIp={handleBlockIpEntry}
              activityLogs={activityLogs}
              stockLogs={stockLogs}
              incompleteOrders={incompleteOrders}
              cartActivities={activeCartsList}
              onCancelCreatePrefill={() => {
                convertingIncompleteLeadRef.current = null;
                creatingOrderFromCommentRef.current = null;
                setPendingCreateOrderPrefill(null);
              }}
              onRecordAudit={recordAuditLog}
              cacheScope={cacheScope}
              />
            </div>
          )}

          {isMergedOrderSecurityTab(currentTab) && (
            <AdminOrderSettingsProtectionHub
              currentRole={activeRole}
              currentStaff={currentStaff}
              effectivePermissions={getEffectiveRolePermissions(activeRole)}
              onSelectTab={navigateAdminTab}
              targetSection={pendingOrderSecuritySection}
              onTargetSectionConsumed={() => setPendingOrderSecuritySection(null)}
              orders={orders}
              onRecordAudit={recordAuditLog}
              settings={settings}
              onUpdateSettings={async (newSet) => {
                await onUpdateSettings(newSet);
                recordAuditLog(
                  'Order Settings Updated',
                  'settings',
                  'order-settings',
                  'Updated order verification, fraud prevention, and security rules'
                );
              }}
              canManageSettings={activeRole === 'super_admin' || activeRole === 'manager' || activeRole === 'admin'}
              blockedIps={blockedIps}
              ipBlockingRules={ipBlockingRules}
              onBlockIp={handleBlockIpEntry}
              onUnblockIp={handleUnblockIpEntry}
              onDeleteBlockedIp={handleDeleteBlockedIpEntry}
              onSaveIpRule={handleSaveIpRule}
              onDeleteIpRule={handleDeleteIpRule}
              onNavigateToOrder={(orderId) => {
                setPendingOpenOrderId(orderId);
                navigateAdminTab('orders', { extraParams: { orderId, orderMode: 'view' } });
              }}
            />
          )}

          {currentTab === 'incomplete-orders' && (
            <AdminIncompleteOrders
              incompleteOrders={incompleteOrders}
              landingPages={landingPages}
              orders={orders}
              currentRole={activeRole}
              currentStaff={currentStaff}
              onConvertToOrder={handleConvertIncompleteToOrder}
              onRecoverLead={async (lead) => {
                const nowIso = new Date().toISOString();
                await upsertIncompleteOrderInDB({
                  ...lead,
                  status: 'recovered',
                  recoveredAt: nowIso,
                  updatedAt: nowIso,
                });
              }}
              onDeleteLead={deleteIncompleteOrderFromDB}
              onOpenOrder={(orderId) => {
                setPendingOpenOrderId(orderId);
                navigateAdminTab('orders', { extraParams: { orderId, orderMode: 'view' } });
              }}
            />
          )}

          {currentTab === 'cart-activities' && (
            <AdminCartActivities
              cartActivities={activeCartsList}
              products={products}
              orders={orders}
              currentRole={activeRole}
              currentStaff={currentStaff}
              onRefresh={handleRefreshCartActivities}
              onUpdateStatus={handleUpdateCartStatus}
              onDeleteCart={handleDeleteCartActivity}
              onConvertToOrder={handleConvertCartToManualOrder}
              onOpenOrder={(orderId) => {
                setPendingOpenOrderId(orderId);
                navigateAdminTab('orders', { extraParams: { orderId, orderMode: 'view' } });
              }}
            />
          )}

          {currentTab === 'wishlist-activities' && (
            <AdminWishlistActivities
              customers={customers}
              products={products}
              orders={orders}
              categories={categories}
              currentRole={activeRole}
              onUpdateProduct={onUpdateProduct}
              onRefresh={() =>
                getCustomersFromDB().then((data) => {
                  if (data && data.length > 0) setCustomers(data);
                })
              }
              onSelectCustomer={(cust) => {
                const normPhone = normalizeCustomerPhone(cust.mobile);
                const key = normPhone
                  ? `phone:${normPhone}`
                  : cust.email
                    ? `email:${cust.email.trim().toLowerCase()}`
                    : `account:${cust.id}`;
                openCustomerPerformancePage(key);
              }}
            />
          )}

          {currentTab === 'products' && (
            <AdminProducts
              products={products}
              orders={orders}
              cartActivities={activeCartsList}
              categories={categories}
              brands={brands}
              onUpdateProduct={(p) => {
                adminDataCache.invalidateCollection(cacheScope, 'products');
                const prevProd = products.find((old) => old.id === p.id);
                onUpdateProduct(p);
                recordAuditLog(
                  'Product Updated',
                  'Products',
                  p.sku || p.id,
                  `Updated priority/display for ${p.name} (${p.sku})`,
                  {
                    productId: p.id,
                    entityType: 'product',
                    entityId: p.id,
                    before: prevProd
                      ? { price: prevProd.price, stock: prevProd.stock, status: prevProd.publishStatus || prevProd.status }
                      : undefined,
                    after: { price: p.price, stock: p.stock, status: p.publishStatus || p.status },
                  }
                );
              }}
              onDeleteProduct={(id) => {
                adminDataCache.invalidateCollection(cacheScope, 'products');
                const prod = products.find((p) => p.id === id);
                onDeleteProduct(id);
                if (prod) {
                  recordAuditLog(
                    'Product Deleted',
                    'Products',
                    prod.sku || prod.id,
                    `Removed product ${prod.name} (${prod.sku}) from catalog`,
                    {
                      productId: prod.id,
                      entityType: 'product',
                      entityId: prod.id,
                      before: { name: prod.name, sku: prod.sku, price: `৳${prod.price}`, stock: prod.stock },
                    }
                  );
                }
              }}
              onOpenAddProduct={() => openAddProductPage(null)}
              onOpenEditProduct={(prod) => openEditProductPage(prod)}
              onOpenProductPerformance={(prod) => openProductPerformancePage(prod)}
              onDuplicateProduct={(prod) => openDuplicateProductPage(prod)}
              currentRole={activeRole}
              currentStaff={currentStaff}
              cacheScope={cacheScope}
              lowStockThreshold={settings.lowStockThreshold ?? 5}
              suppliers={suppliers}
              sourcingLocations={sourcingLocations}
              onOpenSupplier={openSupplierInTab}
              targetCategoryFilter={targetCategoryFilter}
              onClearTargetCategoryFilter={() => setTargetCategoryFilter(null)}
              targetVariantTypeFilter={targetVariantTypeFilter}
              onClearTargetVariantTypeFilter={() => setTargetVariantTypeFilter(null)}
            />
          )}

          {currentTab === 'product-edit' && (
            <ProductEditorPage
              products={products}
              categories={categories}
              variantTypes={variantTypes}
              onSaveVariantType={handleSaveVariantType}
              brands={brands}
              onSaveBrand={handleSaveBrand}
              suppliers={suppliers}
              sourcingLocations={sourcingLocations}
              onOpenSupplier={openSupplierInTab}
              onAddSupplier={handleAddSupplier}
              editingProduct={
                editingProductId
                  ? products.find((p) => p.id === editingProductId) || null
                  : null
              }
              duplicateSource={duplicateSourceProduct}
              defaultSupplierPreFill={targetSupplierForNewProduct}
              defaultLowStockThreshold={settings.lowStockThreshold ?? 5}
              currentRole={activeRole}
              currentStaff={currentStaff}
              onAddCategory={(c) => {
                const next = [...categories, c];
                handlePersistCategories(next);
                saveCategoryToDB(c);
                if (passedOnAddCategory) passedOnAddCategory(c);
                recordAuditLog('Category Added', 'products', c.name, `Created store category ${c.name}`);
              }}
              onSaveProduct={(p, isNew) => {
                adminDataCache.invalidateCollection(cacheScope, 'products');
                if (isNew) {
                  onAddProduct(p);
                  recordAuditLog(
                    'Product Created',
                    'Products',
                    p.sku || p.id,
                    `Created product ${p.name} (${p.sku}) at ৳${p.price}, Stock: ${p.stock}`,
                    {
                      productId: p.id,
                      entityType: 'product',
                      entityId: p.id,
                      after: { name: p.name, sku: p.sku, price: `৳${p.price}`, stock: p.stock, category: p.category },
                    }
                  );
                  triggerTelegramNewProductWorkflow({
                    product: p,
                    staffUser: currentStaff,
                    supplierName: p.supplierName,
                  }).catch((err) => console.error('[Telegram New Product Error]:', err));
                } else {
                  const prevProd = products.find((old) => old.id === p.id || old.sku === p.sku);
                  const prevPrice = prevProd?.price ?? p.price;
                  const prevStock = prevProd?.stock ?? p.stock;
                  const diffParts: string[] = [];
                  const beforeFields: Record<string, any> = {};
                  const afterFields: Record<string, any> = {};
                  if (prevProd && prevProd.name !== p.name) {
                    beforeFields.name = prevProd.name;
                    afterFields.name = p.name;
                  }
                  if (prevProd && prevPrice !== p.price) {
                    diffParts.push(`Price: ৳${prevPrice} → ৳${p.price}`);
                    beforeFields.price = `৳${prevPrice}`;
                    afterFields.price = `৳${p.price}`;
                  }
                  if (prevProd && prevStock !== p.stock) {
                    diffParts.push(`Stock: ${prevStock} → ${p.stock}`);
                    beforeFields.stock = prevStock;
                    afterFields.stock = p.stock;
                  }
                  if (prevProd && prevProd.category !== p.category) {
                    beforeFields.category = prevProd.category;
                    afterFields.category = p.category;
                  }
                  if (prevProd && (prevProd.publishStatus || prevProd.status) !== (p.publishStatus || p.status)) {
                    beforeFields.status = prevProd.publishStatus || prevProd.status;
                    afterFields.status = p.publishStatus || p.status;
                  }
                  onUpdateProduct(p);
                  recordAuditLog(
                    'Product Updated',
                    'Products',
                    p.sku || p.id,
                    diffParts.length > 0
                      ? `Updated ${p.name} (${p.sku}): ${diffParts.join(' | ')}`
                      : `Updated product details for ${p.name} (${p.sku})`,
                    {
                      productId: p.id,
                      entityType: 'product',
                      entityId: p.id,
                      before: Object.keys(beforeFields).length > 0 ? beforeFields : undefined,
                      after: Object.keys(afterFields).length > 0 ? afterFields : undefined,
                    }
                  );
                  if (prevProd && p.price < prevPrice) {
                    triggerTelegramProductDiscountWorkflow({
                      product: p,
                      previousPrice: prevPrice,
                      staffUser: currentStaff,
                    }).catch((err) => console.error('[Telegram Discount Alert Error]:', err));
                  }
                }
              }}
              onBackToProducts={() => {
                navigateBackOrFallback(
                  (prev) => prev.routeKey === 'admin:products',
                  () => {
                    setEditingProductId(null);
                    setDuplicateSourceProduct(null);
                    setTargetSupplierForNewProduct(null);
                    setCalculatorReturnContext(null);
                    setIsProductEditorDirty(false);
                    navigateAdminTab('products', { bypassDirtyCheck: true });
                  }
                );
              }}
              onAddAnother={() => openAddProductPage(null)}
              onDuplicateCurrent={(prod) => openDuplicateProductPage(prod)}
              onDirtyChange={setIsProductEditorDirty}
              onOpenPriceCalculator={() => {
                setCalculatorReturnContext({
                  editingProductId,
                  duplicateSource: duplicateSourceProduct,
                });
                setIsProductEditorDirty(false);
                navigateAdminTab('price-calculator', { bypassDirtyCheck: true });
              }}
              onViewPerformance={(prod) => {
                setEditingProductId(null);
                setDuplicateSourceProduct(null);
                setCalculatorReturnContext(null);
                setIsProductEditorDirty(false);
                openProductPerformancePage(prod);
              }}
            />
          )}

          {currentTab === 'product-performance' && (
            <ProductPerformancePage
              product={
                performanceProductId
                  ? products.find((p) => p.id === performanceProductId) || null
                  : null
              }
              orders={orders}
              stockLogs={stockLogs}
              reviews={reviews}
              customers={customers}
              cartActivities={activeCartsList}
              suppliers={suppliers}
              sourcingLocations={sourcingLocations}
              onOpenSupplier={openSupplierInTab}
              currentRole={activeRole}
              currentStaff={currentStaff}
              onBackToProducts={() => {
                navigateBackOrFallback(
                  (prev) => prev.routeKey === 'admin:products',
                  () => {
                    setPerformanceProductId(null);
                    navigateAdminTab('products');
                  }
                );
              }}
              onEditProduct={(prod) => openEditProductPage(prod)}
              onNavigateToOrder={(orderId) => {
                setPendingOpenOrderId(orderId);
                setPerformanceProductId(null);
                navigateAdminTab('orders', { extraParams: { orderId, orderMode: 'view' } });
              }}
              onAdjustStock={handleAdjustStock}
            />
          )}

          {currentTab === 'price-calculator' && (
            <div className="space-y-3">
              {calculatorReturnContext && (
                <div className="bg-white rounded-2xl border border-[#0F766E]/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs sm:text-sm font-semibold text-slate-800">
                    আপনার অর্ধেক পূরণ করা পণ্যের ফর্মটি সংরক্ষিত আছে
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const retId = calculatorReturnContext.editingProductId;
                      setEditingProductId(retId);
                      setDuplicateSourceProduct(calculatorReturnContext.duplicateSource);
                      setCalculatorReturnContext(null);
                      navigateAdminTab('product-edit', { extraParams: { id: retId } });
                    }}
                    className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    পণ্য ফর্মে ফিরে যান
                  </button>
                </div>
              )}
              <SellingPriceCalculator
                mode="standalone"
                products={products}
                settings={settings}
              />
            </div>
          )}

          {currentTab === 'landing-pages' && (
            <AdminLandingPages
              landingPages={landingPages}
              incompleteOrders={incompleteOrders}
              orders={orders}
              products={products}
              categories={categories}
              settings={settings}
              currentRole={activeRole}
              currentStaff={currentStaff}
              onSaveLandingPage={async (page) => {
                const saved = await saveLandingPageToDB(page);
                if (onLandingPageSaved) {
                  onLandingPageSaved(saved);
                } else if (!hasParentLandingPagesSync) {
                  setInternalLandingPages((prev) =>
                    prev.some((p) => p.id === saved.id)
                      ? prev.map((p) => (p.id === saved.id ? saved : p))
                      : [saved, ...prev]
                  );
                }
                recordAuditLog(
                  'Landing Page Saved',
                  'landing_pages',
                  saved.id,
                  `Saved landing page "${saved.name}" (?lp=${saved.slug}, status=${saved.status})`
                );
                return saved;
              }}
              onDeleteLandingPage={async (pageId) => {
                await deleteLandingPageFromDB(pageId);
                if (onLandingPageDeleted) {
                  onLandingPageDeleted(pageId);
                } else if (!hasParentLandingPagesSync) {
                  setInternalLandingPages((prev) => prev.filter((p) => p.id !== pageId));
                }
                recordAuditLog(
                  'Landing Page Deleted',
                  'landing_pages',
                  pageId,
                  `Deleted landing page ${pageId}`
                );
              }}
              onOpenInStore={onOpenLandingPageInStore}
              onCreateStoreProduct={async (prod) => {
                await Promise.resolve(onAddProduct(prod));
                recordAuditLog(
                  'Standalone Product Promoted to Store',
                  'products',
                  prod.id,
                  `Promoted standalone landing page product "${prod.name}" to main store`
                );
                return prod;
              }}
              onOpenOrder={(orderId) => {
                setPendingOpenOrderId(orderId);
                navigateAdminTab('orders', { extraParams: { orderId, orderMode: 'view' } });
              }}
              onConvertIncompleteToOrder={handleConvertIncompleteToOrder}
              onDeleteIncompleteOrder={deleteIncompleteOrderFromDB}
              onRecordAudit={(action, module, targetId, details) => {
                recordAuditLog(action, module, targetId, details);
              }}
            />
          )}

          {currentTab === 'dropshipping' && (
            <AdminDropshipping
              products={products}
              orders={orders}
              suppliers={suppliers}
              onAddSupplier={handleAddSupplier}
              onUpdateSupplier={handleUpdateSupplier}
              onDeleteSupplier={handleDeleteSupplier}
              sourcingLocationsList={sourcingLocations}
              onAddSourcingLocation={handleAddSourcingLocation}
              onUpdateSourcingLocation={handleUpdateSourcingLocation}
              onDeleteSourcingLocation={handleDeleteSourcingLocation}
              onEditProduct={handleEditProductFromSupplier}
              onAddProductForSupplier={handleAddProductForSupplier}
              onUpdateProduct={onUpdateProduct}
              initialSelectedSourceId={targetSupplierIdToOpen}
              onClearInitialSelectedSource={() => setTargetSupplierIdToOpen(null)}
              currentRole={activeRole}
              currentStaff={currentStaff}
            />
          )}

          {currentTab === 'dealers' && (
            <AdminDealers
              products={products}
              currentRole={activeRole}
              currentStaff={currentStaff}
            />
          )}

          {currentTab === 'variants' && (
            <AdminVariants
              variantTypes={variantTypes}
              products={products}
              onSaveVariantType={handleSaveVariantType}
              onDeleteVariantType={handleDeleteVariantType}
              onUpdateProduct={onUpdateProduct}
              onOpenProductsForVariantType={(target) => {
                setTargetVariantTypeFilter(target);
                navigateAdminTab('products');
              }}
              currentRole={activeRole}
              staffPermissions={
                activeRole === 'super_admin' ? ['*'] : getEffectiveRolePermissions(activeRole)
              }
              userScope={currentStaff?.id || currentStaff?.email || activeRole}
              onRecordAuditLog={recordAuditLog}
            />
          )}

          {currentTab === 'brands' && (
            <AdminBrands
              brands={brands}
              products={products}
              orders={orders}
              currentRole={activeRole}
              staffPermissions={
                activeRole === 'super_admin' ? ['*'] : getEffectiveRolePermissions(activeRole)
              }
              userScope={currentStaff?.id || currentStaff?.email || activeRole}
              onSaveBrand={handleSaveBrand}
              onDeleteBrand={handleDeleteBrand}
              onOpenBrandPerformance={openBrandPerformancePage}
            />
          )}

          {currentTab === 'brand-performance' && (
            <BrandPerformancePage
              brand={
                performanceBrandId
                  ? brands.find((b) => b.id === performanceBrandId) || null
                  : null
              }
              products={products}
              orders={orders}
              stockLogs={stockLogs}
              reviews={reviews}
              customers={customers}
              cartActivities={activeCartsList}
              onBackToBrands={() => {
                navigateBackOrFallback(
                  (prev) => prev.routeKey === 'admin:brands',
                  () => {
                    setPerformanceBrandId(null);
                    navigateAdminTab('brands');
                  }
                );
              }}
              onOpenProductPerformance={(prod) => openProductPerformancePage(prod)}
              onNavigateToOrder={(orderId) => {
                setPendingOpenOrderId(orderId);
                setPerformanceBrandId(null);
                navigateAdminTab('orders', { extraParams: { orderId, orderMode: 'view' } });
              }}
            />
          )}

          {currentTab === 'categories' && (
            <CategoriesWorkspace
              categories={categories}
              products={products}
              categoryDisplayStyle={settings.categoryDisplayStyle || 'box'}
              onChangeCategoryDisplayStyle={(style) => {
                onUpdateSettings({
                  ...settings,
                  categoryDisplayStyle: style,
                });
                recordAuditLog(
                  'Category Display Style Updated',
                  'settings',
                  'Storefront Categories',
                  `Changed global category display style to ${style}`
                );
              }}
              onAddCategory={(c) => {
                const next = [...categories, c];
                handlePersistCategories(next);
                saveCategoryToDB(c);
                if (passedOnAddCategory) passedOnAddCategory(c);
                recordAuditLog('Category Added', 'products', c.name, `Created store category ${c.name}`);
              }}
              onUpdateCategory={(c) => {
                const next = categories.map((cat) => (cat.id === c.id ? c : cat));
                handlePersistCategories(next);
                saveCategoryToDB(c);
                if (passedOnUpdateCategory) passedOnUpdateCategory(c);
                recordAuditLog('Category Updated', 'products', c.name, `Updated category ${c.name}`);
              }}
              onReorderCategories={(newCats) => {
                handlePersistCategories(newCats);
                newCats.forEach((c) => saveCategoryToDB(c));
                if (passedOnReorderCategories) passedOnReorderCategories(newCats);
                recordAuditLog('Categories Reordered', 'products', 'Storefront Navigation', `Reordered category priorities (${newCats.length} categories)`);
              }}
              onDeleteCategory={(id) => {
                const next = categories.filter((c) => c.id !== id);
                handlePersistCategories(next);
                deleteCategoryFromDB(id);
                if (passedOnDeleteCategory) passedOnDeleteCategory(id);
                recordAuditLog('Category Deleted', 'products', id, `Removed category ID ${id}`);
              }}
              onNavigateToProducts={(filter) => {
                setTargetCategoryFilter(filter);
                navigateAdminTab('products');
              }}
              onOpenProductEdit={(prod) => {
                openEditProductPage(prod);
              }}
              onReassignProductsCategory={(productIds, targetPath) => {
                const idSet = new Set(productIds);
                products.forEach((p) => {
                  if (!idSet.has(p.id)) return;
                  const updatedProd: Product = {
                    ...p,
                    category: targetPath.category,
                    subcategory: targetPath.subcategory || '',
                    subSubcategory: targetPath.subSubcategory || '',
                    childSubcategory: targetPath.subSubcategory || '',
                    updatedAt: new Date().toISOString(),
                  };
                  onUpdateProduct(updatedProd);
                });
                recordAuditLog(
                  'Products Reassigned Category',
                  'products',
                  targetPath.category,
                  `Moved ${productIds.length} products to ${[targetPath.category, targetPath.subcategory, targetPath.subSubcategory].filter(Boolean).join(' > ')}`
                );
              }}
              hideEmptyCategoriesInStorefront={Boolean(settings.hideEmptyCategoriesInStorefront)}
              onToggleHideEmptyInStorefront={(next) => {
                onUpdateSettings({
                  ...settings,
                  hideEmptyCategoriesInStorefront: next,
                });
                recordAuditLog(
                  'Storefront Empty Category Toggle',
                  'settings',
                  'Categories',
                  `Set hideEmptyCategoriesInStorefront=${next}`
                );
              }}
              categoryAutoMoveEnabled={Boolean(settings.categoryAutoMoveEnabled)}
              categoryAutoMoveDurationSec={settings.categoryAutoMoveDurationSec}
              onToggleCategoryAutoMove={(enabled) => {
                onUpdateSettings({
                  ...settings,
                  categoryAutoMoveEnabled: enabled,
                });
                recordAuditLog(
                  'Category Auto-Move Toggle',
                  'settings',
                  'Storefront Categories',
                  `Set categoryAutoMoveEnabled=${enabled}`
                );
              }}
              onChangeCategoryAutoMoveDuration={(durationSec) => {
                onUpdateSettings({
                  ...settings,
                  categoryAutoMoveDurationSec: durationSec,
                });
                recordAuditLog(
                  'Category Auto-Move Duration Updated',
                  'settings',
                  'Storefront Categories',
                  `Set categoryAutoMoveDurationSec=${durationSec}s`
                );
              }}
              currentRole={activeRole}
              currentStaff={currentStaff}
            />
          )}

          {(currentTab === 'facebook-ads' || currentTab === 'advertiser') && (
            <AdminFacebookAds
              siteSettings={settings}
              onUpdateSettings={onUpdateSettings}
              products={products}
              orders={orders}
              landingPages={landingPages}
              currentRole={activeRole}
              onRecordAudit={recordAuditLog}
              onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
              onEditProduct={(prod) => openEditProductPage(prod)}
            />
          )}

          {currentTab === 'tiktok-ads' &&
            hasPermission(activeRole, getEffectiveRolePermissions(activeRole), 'marketing.tiktok') && (
              <AdminTikTokAds
                siteSettings={settings}
                onUpdateSettings={onUpdateSettings}
                products={products}
                orders={orders}
                landingPages={landingPages}
                currentRole={activeRole}
                onRecordAudit={recordAuditLog}
                onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
              />
            )}

          {currentTab === 'google-ads' && (
            <AdminGoogleAds
              siteSettings={settings}
              onUpdateSettings={onUpdateSettings}
              products={products}
              orders={orders}
              landingPages={landingPages}
              currentRole={activeRole}
              onRecordAudit={recordAuditLog}
              onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
            />
          )}

          {currentTab === 'inventory' && (
            <AdminInventory
              products={products}
              orders={orders}
              stockLogs={stockLogs}
              suppliers={suppliers}
              categories={categories}
              onAdjustStock={handleAdjustStock}
              onBulkUpdateProducts={handleBulkInventoryUpdate}
              currentRole={activeRole}
              currentStaff={currentStaff}
              lowStockThreshold={settings.lowStockThreshold ?? 5}
              onUpdateLowStockThreshold={async (nextThreshold) => {
                await onUpdateSettings({
                  ...settings,
                  lowStockThreshold: nextThreshold,
                });
                recordAuditLog(
                  'Low Stock Threshold Updated',
                  'inventory',
                  'lowStockThreshold',
                  `Updated store low stock threshold to ${nextThreshold} units`
                );
              }}
              onNavigateToOrdersWithSearch={(orderIdOrQuery) => {
                setOrdersInitialSearch(orderIdOrQuery);
                navigateAdminTab('orders');
              }}
              initialStatusFilter={pendingInventoryFilter}
              onClearInitialStatusFilter={() => setPendingInventoryFilter(null)}
              cacheScope={cacheScope}
            />
          )}

          {currentTab === 'customers' && (
            <AdminCustomers
              customers={customers}
              orders={orders}
              onToggleCustomerStatus={handleToggleCustomerStatus}
              onResetCustomerPassword={handleResetCustomerPassword}
              onEditCustomer={handleEditCustomer}
              onDeleteCustomer={handleDeleteCustomer}
              onOpenCustomerPerformance={openCustomerPerformancePage}
              currentRole={activeRole}
              currentStaff={currentStaff}
              cacheScope={cacheScope}
              storeEmail={(settings as any)?.supportEmail || (settings as any)?.email}
            />
          )}

          {currentTab === 'customer-performance' && (
            <CustomerPerformancePage
              customerKey={performanceCustomerKey}
              customers={customers}
              orders={orders}
              products={products}
              reviews={reviews}
              stockLogs={stockLogs}
              staffNotes={customerStaffNotes}
              currentRole={activeRole}
              currentStaff={currentStaff}
              currentAuthUid={auth?.currentUser?.uid || null}
              onBackToCustomers={() => {
                navigateBackOrFallback(
                  (prev) => prev.routeKey === 'admin:customers',
                  () => {
                    setPerformanceCustomerKey(null);
                    navigateAdminTab('customers');
                  }
                );
              }}
              onNavigateToOrder={(orderId) => {
                setPendingOpenOrderId(orderId);
                setPerformanceCustomerKey(null);
                navigateAdminTab('orders', { extraParams: { orderId, orderMode: 'view' } });
              }}
              onNavigateToProduct={(productId) => {
                const prod = products.find((p) => p.id === productId);
                if (prod) {
                  openProductPerformancePage(prod);
                }
              }}
              onEditCustomer={handleEditCustomer}
              onAddStaffNote={handleAddCustomerStaffNote}
              onUpdateStaffNote={handleUpdateCustomerStaffNote}
              onDeleteStaffNote={handleDeleteCustomerStaffNote}
            />
          )}

          {currentTab === 'delivery' &&
            (canViewDelivery ? (
              <AdminDelivery
                orders={orders}
                onUpdateDelivery={(orderId, courier, tracking, status) => {
                  handleUpdateOrderStatus(orderId, status, courier, tracking);
                }}
                onUpdateStatus={(orderId, status) => {
                  handleUpdateOrderStatus(orderId, status);
                }}
                onUpdateOrder={(orderId, updates) => {
                  adminDataCache.invalidateCollection(cacheScope, 'orders');
                  if (onUpdateOrder) onUpdateOrder(orderId, updates);
                }}
                currentRole={activeRole}
                currentStaff={currentStaff}
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
                onRecordAuditLog={recordAuditLog}
                onDirtyStateChange={setIsCourierSettingsDirty}
              />
            ) : (
              <div
                data-testid="delivery-no-permission"
                className="min-h-[50vh] bg-[#FFF9EC] -m-4 sm:-m-6 p-6 flex items-center justify-center"
              >
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm px-6 py-8 max-w-sm w-full text-center space-y-3">
                  <div className="w-11 h-11 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <h2 className="text-lg font-extrabold text-slate-900">অনুমতি নেই</h2>
                  <button
                    type="button"
                    onClick={() => navigateAdminTab('overview')}
                    className="min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
                  >
                    ড্যাশবোর্ডে ফিরুন
                  </button>
                </div>
              </div>
            ))}

          {currentTab === 'courier-khata' &&
            (canViewDelivery ? (
              <AdminCourierKhata
                orders={orders}
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
                onLogActivity={(action, details, orderId) => {
                  recordAuditLog(action, 'Courier Khata', orderId || 'courier-khata', details);
                }}
                onDirtyStateChange={setIsCourierSettingsDirty}
                initialCourierFilter={courierKhataInitialFilter}
              />
            ) : (
              <div
                data-testid="khata-no-permission"
                className="min-h-[50vh] bg-[#FFF9EC] -m-4 sm:-m-6 p-6 flex items-center justify-center"
              >
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm px-6 py-8 max-w-sm w-full text-center space-y-3">
                  <div className="w-11 h-11 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <h2 className="text-lg font-extrabold text-slate-900">অনুমতি নেই</h2>
                  <button
                    type="button"
                    onClick={() => navigateAdminTab('overview')}
                    className="min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
                  >
                    ড্যাশবোর্ডে ফিরুন
                  </button>
                </div>
              </div>
            ))}

          {currentTab === 'courier-fraud' && (
            <AdminCourierFraudChecker
              siteSettings={settings}
              onUpdateSettings={onUpdateSettings}
              canManageSettings={activeRole === 'super_admin' || activeRole === 'manager'}
              orders={orders}
              customers={customers}
              initialReport={fraudInitialReport}
              onNavigateToOrdersWithPhone={(phone) => {
                setOrdersInitialSearch(phone);
                navigateAdminTab('orders');
              }}
              onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
            />
          )}

          {(isMergedPaymentsAdvanceTab(currentTab) || visitedCoreTabs.paymentsAdvance) && (
            <div className={isMergedPaymentsAdvanceTab(currentTab) ? '' : 'hidden'}>
              <AdminPaymentsAdvanceHub
                orders={orders}
                products={products}
                ordersLoading={ordersLoaded === false}
                onVerifyPayment={handleVerifyPayment}
                onUpdateOrderStatus={handleUpdateOrderStatus}
                onUpdateOrder={onUpdateOrder}
                onOpenOrderDetails={(order) => {
                  setPendingOpenOrderId(order.id);
                  navigateAdminTab('orders', { extraParams: { orderId: order.id, orderMode: 'view' } });
                }}
                onOpenInvoice={(ord) => setSelectedInvoiceOrder(ord)}
                currentRole={activeRole}
                currentStaff={currentStaff}
                effectivePermissions={getEffectiveRolePermissions(activeRole)}
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                onRecordAuditLog={recordAuditLog}
                onSelectTab={navigateAdminTab}
                onOpenCourierKhata={(courierKey) => {
                  const targetCourier =
                    courierKey === 'steadfast' ||
                    courierKey === 'pathao' ||
                    courierKey === 'redx' ||
                    courierKey === 'carrybee'
                      ? courierKey
                      : 'all';
                  setCourierKhataInitialFilter(targetCourier);
                  navigateAdminTab('courier-khata', {
                    extraParams: targetCourier !== 'all' ? { courier: targetCourier } : undefined,
                  });
                }}
                targetSubTab={paymentsAdvanceSubTabOverride}
                onSubTabChange={(subTab) => {
                  setPaymentsAdvanceSubTabOverride(subTab);
                  savePaymentsAdvanceSubTab(subTab);
                  try {
                    const syncedUrl = buildAdminUrlWithDestination(window.location.href, {
                      tab: MERGED_PAYMENTS_ADVANCE_TAB_ID,
                      extraParams: { subtab: subTab },
                    });
                    replaceNavHistory(syncedUrl, {
                      routeKey: `admin:${MERGED_PAYMENTS_ADVANCE_TAB_ID}`,
                      extraState: {
                        adminTab: MERGED_PAYMENTS_ADVANCE_TAB_ID,
                        paymentsAdvanceSubTab: subTab,
                      },
                    });
                  } catch {}
                }}
              />
            </div>
          )}

          {currentTab === 'payment-gateways' && (
            <AdminPaymentGateways
              settings={settings}
              orders={orders}
              onUpdateSettings={onUpdateSettings}
              onRecordAudit={recordAuditLog}
              onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
            />
          )}

          {isMergedOffersCouponsTab(currentTab) && (
            <AdminOffersCouponsHub
              currentRole={activeRole}
              currentStaff={currentStaff}
              effectivePermissions={getEffectiveRolePermissions(activeRole)}
              targetSubTab={offersCouponsSubTabOverride}
              onSubTabChange={(subTab) => setOffersCouponsSubTabOverride(subTab)}
              settings={settings}
              onUpdateSettings={async (newSet) => {
                await onUpdateSettings(newSet);
                recordAuditLog(
                  'Offer Popup Updated',
                  'settings',
                  'offer-popup',
                  `Updated Visitor Offer Popup configuration (Status: ${newSet.offerPopup?.enabled ? 'Active' : 'Disabled'})`
                );
              }}
              categories={categories}
              products={products}
              coupons={coupons}
              orders={orders}
              onAddCoupon={(c) => {
                void persistAddCoupon(c).catch((err) =>
                  console.error('[Coupon DB Save Error]:', err)
                );
              }}
              onUpdateCoupon={(updated) => {
                void persistUpdateCoupon(updated).catch((err) =>
                  console.error('[Coupon DB Update Error]:', err)
                );
              }}
              onDeleteCoupon={(id) => {
                void persistDeleteCoupon(id).catch((err) =>
                  console.error('[Coupon DB Delete Error]:', err)
                );
              }}
              onRecordAudit={recordAuditLog}
            />
          )}

          {currentTab === 'reviews' && (
            <AdminReviews
              reviews={reviews}
              products={products}
              orders={orders}
              customers={customers}
              activityLogs={activityLogs}
              onApproveReview={async (id) => {
                const target = reviews.find((r) => r.id === id);
                if (target) {
                  const actorName = currentStaff?.name || authenticatedStaff?.name || 'Admin';
                  const updated: Review = {
                    ...target,
                    status: 'approved',
                    hideReason: undefined,
                    moderatedBy: actorName,
                    moderatedByRole: activeRole,
                    moderatedAt: new Date().toISOString(),
                    moderatedAction: 'approved',
                  };
                  setReviews((prev) => prev.map((r) => (r.id === id ? updated : r)));
                  adminDataCache.invalidate(cacheScope, 'reviews');
                  await saveReviewToDB(updated);
                }
                recordAuditLog('Review Approved', 'reviews', id, `Approved public display for review #${id}`);
              }}
              onHideReview={async (id, hideReason) => {
                const target = reviews.find((r) => r.id === id);
                if (target) {
                  const actorName = currentStaff?.name || authenticatedStaff?.name || 'Admin';
                  const updated: Review = {
                    ...target,
                    status: 'hidden',
                    hideReason: hideReason || undefined,
                    moderatedBy: actorName,
                    moderatedByRole: activeRole,
                    moderatedAt: new Date().toISOString(),
                    moderatedAction: 'hidden',
                  };
                  setReviews((prev) => prev.map((r) => (r.id === id ? updated : r)));
                  adminDataCache.invalidate(cacheScope, 'reviews');
                  await saveReviewToDB(updated);
                }
                recordAuditLog('Review Hidden', 'reviews', id, `Hidden review #${id}`);
              }}
              onRejectReview={async (id) => {
                const target = reviews.find((r) => r.id === id);
                if (target) {
                  const actorName = currentStaff?.name || authenticatedStaff?.name || 'Admin';
                  const updated: Review = {
                    ...target,
                    status: 'rejected',
                    moderatedBy: actorName,
                    moderatedByRole: activeRole,
                    moderatedAt: new Date().toISOString(),
                    moderatedAction: 'rejected',
                  };
                  setReviews((prev) => prev.map((r) => (r.id === id ? updated : r)));
                  adminDataCache.invalidate(cacheScope, 'reviews');
                  await saveReviewToDB(updated);
                }
                recordAuditLog('Review Rejected', 'reviews', id, `Rejected review #${id}`);
              }}
              onBulkModerateReviews={async (reviewIds, targetStatus, hideReason) => {
                const actorName = currentStaff?.name || authenticatedStaff?.name || 'Admin';
                const nowIso = new Date().toISOString();
                const idSet = new Set(reviewIds);
                const updatedTargets: Review[] = [];
                setReviews((prev) =>
                  prev.map((r) => {
                    if (!idSet.has(r.id)) return r;
                    const next: Review = {
                      ...r,
                      status: targetStatus,
                      hideReason: targetStatus === 'hidden' ? (hideReason || undefined) : undefined,
                      moderatedBy: actorName,
                      moderatedByRole: activeRole,
                      moderatedAt: nowIso,
                      moderatedAction: targetStatus,
                    };
                    updatedTargets.push(next);
                    return next;
                  })
                );
                adminDataCache.invalidate(cacheScope, 'reviews');
                await Promise.all(updatedTargets.map((item) => saveReviewToDB(item)));
                recordAuditLog(
                  targetStatus === 'approved' ? 'Bulk Reviews Approved' : 'Bulk Reviews Hidden',
                  'reviews',
                  `${reviewIds.length} reviews`,
                  `${targetStatus === 'approved' ? 'Approved' : 'Hidden'} ${reviewIds.length} reviews in bulk`
                );
              }}
              onDeleteReview={async (id) => {
                setReviews((prev) => prev.filter((r) => r.id !== id));
                adminDataCache.invalidate(cacheScope, 'reviews');
                await deleteReviewFromDB(id);
                recordAuditLog('Review Deleted', 'reviews', id, `Permanently removed review #${id}`);
              }}
              onUpdateReview={async (updated) => {
                setReviews((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
                adminDataCache.invalidate(cacheScope, 'reviews');
                await saveReviewToDB(updated).catch((e) => console.warn('[Review DB Sync]', e));
                recordAuditLog('Review Edited', 'reviews', updated.id, `Edited review content/rating/photos for #${updated.id}`);
              }}
              onAddDemoReview={async (newDemo) => {
                setReviews((prev) => [newDemo, ...prev]);
                adminDataCache.invalidate(cacheScope, 'reviews');
                await saveReviewToDB(newDemo);
                recordAuditLog('Demo Review Created', 'reviews', newDemo.id, `Added demo review for ${newDemo.productName}`);
              }}
              onOpenOrder={(orderId) => {
                setPendingOpenOrderId(orderId);
                navigateAdminTab('orders', { extraParams: { orderId, orderMode: 'view' } });
              }}
              onOpenCustomer={(customerKey) => openCustomerPerformancePage(customerKey)}
              onOpenProduct={(prod) => openProductPerformancePage(prod)}
              currentRole={activeRole}
              currentStaff={currentStaff}
            />
          )}

          {currentTab === 'staff' && (
            <AdminStaff
              staffList={staffList}
              onAddStaff={handleAddStaff}
              onUpdateStaff={handleUpdateStaff}
              onDeleteStaff={handleDeleteStaff}
              onRestoreStaff={handleRestoreStaff}
              onToggleStaffStatus={handleToggleStaffStatus}
              onMergeDuplicateStaff={handleMergeDuplicateStaff}
              orders={orders}
              activityLogs={activityLogs}
              currentRole={activeRole}
              currentStaff={currentStaff}
              liveTeamPresence={liveTeamPresence}
              presenceNowTick={presenceNowTick}
            />
          )}

          {currentTab === 'roles' && (
            <AdminRolesPermissions
              staffList={staffList}
              activityLogs={activityLogs}
              currentRole={activeRole}
              currentStaff={currentStaff}
              rolePermissionsConfig={rolePermissionsConfig}
              onSelectTab={navigateAdminTab}
              onRecordAuditLog={recordAuditLog}
              onReassignStaffRole={async (staffIds, targetRoleId, targetPermissions) => {
                for (const id of staffIds) {
                  const target = staffList.find((s) => s.id === id);
                  if (!target) continue;
                  await handleUpdateStaff({
                    ...target,
                    role: targetRoleId as UserRole,
                    permissions: targetPermissions,
                  });
                }
              }}
            />
          )}

          {currentTab === 'reports' && (
            <AdminReports
              orders={orders}
              products={products}
              categories={categories}
              expenses={expenses}
              otherProfits={otherProfits}
              customers={customers}
              stockLogs={stockLogs}
              staffList={staffList}
              settings={settings}
              currentRole={activeRole}
              onSelectTab={navigateAdminTab}
              onOpenProductPerformance={openProductPerformancePage}
            />
          )}

          {currentTab === 'logs' && (
            <AdminActivityLogs
              logs={activityLogs}
              orders={orders}
              currentRole={activeRole}
              currentStaff={currentStaff}
              cacheScope={cacheScope}
              onNavigateToEntity={({ entityType, entityId }) => {
                if (entityType === 'order') {
                  setPendingOpenOrderId(entityId);
                  navigateAdminTab('orders', { extraParams: { orderId: entityId, orderMode: 'view' } });
                } else if (entityType === 'product') {
                  const targetProd = products.find(
                    (p) => p.id === entityId || (p.sku && p.sku === entityId)
                  );
                  if (targetProd) {
                    openEditProductPage(targetProd);
                  } else {
                    navigateAdminTab('products');
                  }
                } else if (entityType === 'staff') {
                  navigateAdminTab('staff');
                } else if (entityType === 'money') {
                  navigateAdminTab('accounting');
                } else if (entityType === 'maintenance') {
                  navigateAdminTab('system-maintenance');
                } else if (entityType === 'permission') {
                  navigateAdminTab(activeRole === 'super_admin' && entityId.toLowerCase().includes('muse') ? 'muse-permissions' : 'roles');
                } else if (entityType === 'integration') {
                  navigateAdminTab('integration-settings');
                } else if (entityType === 'setting') {
                  setSettingsSubTabOverride(undefined);
                  navigateAdminTab('settings');
                } else if (entityType === 'coupon') {
                  navigateAdminTab('coupons');
                } else if (entityType === 'customer') {
                  navigateAdminTab('customers');
                }
              }}
              onLogsDeleted={(deletedIds, tombstone) => {
                const deletedSet = new Set(deletedIds);
                adminDataCache.invalidateCollection(cacheScope, 'activityLogs');
                adminDataCache.invalidate(cacheScope, 'serverActivityLogs');
                setActivityLogs((prev) => {
                  const remaining = prev.filter((l) => l.isTombstone || !deletedSet.has(l.id));
                  const hasTombstone = remaining.some((l) => l.id === tombstone.id);
                  const next = hasTombstone ? remaining : [tombstone, ...remaining];
                  adminDataCache.set(cacheScope, 'activityLogs', next, 60_000);
                  return next;
                });
              }}
            />
          )}

          {(currentTab === 'chat-bot' || currentTab === 'chat-bot-management') && (
            <AdminChatBot
              mode={currentTab === 'chat-bot-management' ? 'management' : 'inbox'}
              initialManagementTarget={chatBotManagementTarget}
              onManagementTargetHandled={() => setChatBotManagementTarget(null)}
              initialOpenConversationId={chatBotOpenConversationId}
              onInitialOpenConversationHandled={() => setChatBotOpenConversationId(null)}
              onNavigateToBotManagement={(target) => {
                if (target) {
                  setChatBotManagementTarget({ ...target, nonce: Date.now() });
                } else {
                  setChatBotManagementTarget(null);
                }
                navigateAdminTab('chat-bot-management', {
                  extraParams: {
                    section: target?.tab || null,
                    channel: null,
                  },
                });
              }}
              onBackToInbox={(conversationId) => {
                if (conversationId) {
                  setChatBotOpenConversationId(conversationId);
                }
                navigateAdminTab('chat-bot', {
                  extraParams: {
                    section: null,
                  },
                });
              }}
              currentRole={activeRole}
              currentStaff={currentStaff}
              staffList={staffList}
              initialChannel={chatBotInitialChannel}
              siteSettings={settings}
              onUpdateSettings={async (newSet) => {
                await onUpdateSettings(newSet);
                recordAuditLog(
                  'Chat Bot Settings Updated',
                  'settings',
                  'site-settings-chatbot',
                  'চ্যাট বট সেটিংস ও নির্দেশনা হালনাগাদ করা হয়েছে'
                );
              }}
              orders={orders}
              products={products}
              coupons={coupons}
              onUpdateProduct={onUpdateProduct}
              onAddCoupon={persistAddCoupon}
              onUpdateCoupon={persistUpdateCoupon}
              onDeleteCoupon={persistDeleteCoupon}
              onUpdateOrderStatus={onUpdateOrderStatus}
              onAddOrder={onAddOrder}
              onDeleteTestOrders={async (orderIds) => {
                for (const oid of orderIds) {
                  try {
                    await deleteOrderFromDB(oid);
                  } catch {}
                }
              }}
              onPrintInvoice={(order) => setSelectedInvoiceOrder(order)}
              onNavigateToConfirmedOrders={() => navigateAdminTab('confirmed-orders')}
              onNavigateToOrders={() => navigateAdminTab('orders')}
              onNavigateToCustomers={() => navigateAdminTab('customers')}
              onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
              onNavigateToStoreSettings={() => navigateAdminTab('settings')}
              onViewOrder={(orderId) => {
                const matched = orders.find(
                  (o) => o.id === orderId || o.siteOrderNumber === orderId
                );
                const targetId = matched?.id || orderId;
                setPendingOpenOrderId(targetId);
                navigateAdminTab('orders', {
                  extraParams: { orderId: targetId, orderMode: 'view' },
                });
              }}
              onCreateOrderFromChat={(cust) => {
                const nowIso = new Date().toISOString();
                const isFromComment = cust.source === 'comment';
                const matchedProd =
                  isFromComment && cust.linkedProductId
                    ? products.find((p) => p && p.id === cust.linkedProductId)
                    : undefined;
                const prefillItems = matchedProd
                  ? [
                      {
                        productId: matchedProd.id,
                        productName: matchedProd.name,
                        productImage: matchedProd.images?.[0] || '',
                        quantity: 1,
                        price: matchedProd.price || 0,
                        total: matchedProd.price || 0,
                      },
                    ]
                  : [];
                const subtotal = prefillItems.reduce(
                  (sum, it) => sum + Number(it.total || 0),
                  0
                );
                const insideCharge =
                  (Array.isArray(settings.deliveryZones)
                    ? settings.deliveryZones.find(
                        (z) =>
                          z.id === 'inside_dhaka' ||
                          String(z.name || '').toLowerCase().includes('inside dhaka')
                      )?.charge
                    : undefined) ??
                  settings.deliveryInsideDhaka ??
                  settings.insideDhakaDeliveryFee ??
                  60;

                convertingIncompleteLeadRef.current = null;
                if (isFromComment) {
                  creatingOrderFromCommentRef.current = {
                    conversationId: cust.conversationId,
                    commentId: cust.commentId || cust.conversationId,
                  };
                } else {
                  creatingOrderFromCommentRef.current = null;
                }

                setPendingCreateOrderPrefill({
                  id: `chat-${cust.conversationId}-${Date.now()}`,
                  customerId: `cust-chat-${cust.conversationId}`,
                  customerName: cust.name || '',
                  customerEmail: '',
                  customerMobile: cust.phone || '',
                  customerPhone: cust.phone || '',
                  deliveryName: cust.name || '',
                  deliveryMobile: cust.phone || '',
                  division: isFromComment ? '' : 'Dhaka',
                  district: isFromComment ? '' : 'Dhaka',
                  upazila: '',
                  area: '',
                  fullAddress: '',
                  deliveryAddress: '',
                  ...(cust.note ? { deliveryInstructions: cust.note } : {}),
                  items: prefillItems,
                  subtotal,
                  deliveryCharge: insideCharge,
                  discount: 0,
                  totalAmount: subtotal + insideCharge,
                  paymentMethod: 'Cash on Delivery',
                  paymentStatus: 'Pending Verification',
                  orderStatus: 'Pending',
                  timeline: [],
                  createdAt: nowIso,
                  updatedAt: nowIso,
                  orderSource: 'manual',
                  isAiBotOrder: false,
                  source: isFromComment ? 'Facebook Comment' : 'Chat Inbox',
                  sourceChannel: isFromComment ? 'facebook_comment' : 'chat_inbox',
                  ...(isFromComment ? { orderSourceChannel: 'facebook' as const } : {}),
                });
                navigateAdminTab('orders');
              }}
              onBlockIp={async (ip, reason) => {
                try {
                  await blockIpEntryInDB({
                    ip,
                    reason,
                    blockedBy: currentStaff?.name || 'Admin',
                  });
                } catch {}
              }}
            />
          )}

          {currentTab === 'telegram-bot' && (
            <AdminTelegramBot
              currentRole={activeRole}
              currentStaff={currentStaff}
              orders={orders}
              products={products}
              staffMembers={staffList}
              onRecordAudit={recordAuditLog}
              onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
            />
          )}

          {currentTab === 'sms-gateway' && (
            <AdminSMSGateway
              currentRole={activeRole}
              currentStaff={currentStaff}
              orders={orders}
              siteSettings={settings}
              onUpdateSiteSettings={onUpdateSettings}
              onRecordAudit={recordAuditLog}
              onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
              onOpenCourierFraudWithPhone={(phone) => {
                try {
                  sessionStorage.setItem('kenax_prefill_fraud_phone', phone);
                } catch {}
                navigateAdminTab('courier-fraud');
              }}
            />
          )}

          {currentTab === 'gmail-alerts' && (
            <AdminGmailAlerts
              currentRole={activeRole}
              currentStaff={currentStaff}
              orders={orders}
              customers={customers}
              onRecordAudit={recordAuditLog}
              onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
            />
          )}

          {isRelocatedSettingsTab(currentTab) && (
            <AdminSettings
              settings={settings}
              categories={categories}
              products={products}
              coupons={coupons}
              onUpdateSettings={async (newSettings) => {
                const beforeSettings: Record<string, any> = {};
                const afterSettings: Record<string, any> = {};
                const watchKeys: (keyof SiteSettings)[] = [
                  'siteName',
                  'phone',
                  'email',
                  'deliveryInsideDhaka',
                  'deliveryOutsideDhaka',
                  'freeDeliveryThreshold',
                  'enableBkash',
                  'enableNagad',
                  'enableCOD',
                  'autoConfirmOrders',
                ];
                for (const key of watchKeys) {
                  if (key in newSettings && (newSettings as any)[key] !== (settings as any)[key]) {
                    beforeSettings[key] = (settings as any)[key];
                    afterSettings[key] = (newSettings as any)[key];
                  }
                }
                await Promise.resolve(onUpdateSettings(newSettings));
                if (!('seoSettings' in newSettings) && !('storePolicies' in newSettings)) {
                  recordAuditLog(
                    'Store Settings Updated',
                    'settings',
                    'site-settings',
                    `Updated hotline, delivery rates (Dhaka: ৳${newSettings.deliveryInsideDhaka ?? settings.deliveryInsideDhaka}, Outside: ৳${newSettings.deliveryOutsideDhaka ?? settings.deliveryOutsideDhaka})`,
                    {
                      entityType: 'setting',
                      entityId: 'site-settings',
                      before: Object.keys(beforeSettings).length > 0 ? beforeSettings : undefined,
                      after: Object.keys(afterSettings).length > 0 ? afterSettings : undefined,
                    }
                  );
                }
              }}
              currentRole={activeRole}
              currentStaff={currentStaff}
              effectivePermissions={getEffectiveRolePermissions(activeRole)}
              onRecordAuditLog={recordAuditLog}
              initialSubTab={settingsSubTabOverride || initialSettingsSubTab}
              onSubTabChange={(nextSubTab) => {
                setSettingsSubTabOverride(nextSubTab);
                try {
                  const syncedUrl = buildAdminUrlWithDestination(window.location.href, {
                    tab: SETTINGS_MAIN_TAB_ID,
                    extraParams: { subtab: nextSubTab },
                  });
                  replaceNavHistory(syncedUrl, {
                    routeKey: `admin:${SETTINGS_MAIN_TAB_ID}`,
                    extraState: { adminTab: SETTINGS_MAIN_TAB_ID, settingsSubTab: nextSubTab },
                  });
                } catch {}
              }}
              onPreviewTemplate={onPreviewTemplate}
            />
          )}

          {currentTab === 'integration-settings' && activeRole === 'super_admin' && (
            <AdminIntegrationSettings
              settings={settings}
              orders={orders}
              products={products}
              onUpdateSettings={onUpdateSettings}
              currentUserRole={activeRole}
              currentStaff={currentStaff}
              onRecordAuditLog={recordAuditLog}
              onNavigateToPermissions={(sec) => {
                setFocusedPermissionSection(sec || '');
                navigateAdminTab('muse-permissions');
              }}
              onNavigateToTab={(tab) => navigateAdminTab(tab as AdminTab)}
            />
          )}

          {currentTab === 'muse-permissions' && activeRole === 'super_admin' && (
            <AdminMusePermissions
              currentUserRole={activeRole}
              currentStaff={currentStaff}
              onRecordAuditLog={recordAuditLog}
              focusSectionKey={focusedPermissionSection}
              onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
            />
          )}

          {currentTab === 'alert-center' && activeRole === 'super_admin' && (
            <AdminAlertCenter
              settings={settings}
              currentUserRole={activeRole}
              currentStaff={currentStaff}
              onRecordAuditLog={recordAuditLog}
              onNavigateToIntegration={() => navigateAdminTab('integration-settings')}
            />
          )}

          {currentTab === 'system-maintenance' && activeRole === 'super_admin' && (
            <AdminMaintenanceSettings
              settings={settings}
              orders={orders}
              onUpdateSettings={onUpdateSettings}
              currentUserRole={activeRole}
              currentStaff={currentStaff}
              onRecordAuditLog={recordAuditLog}
            />
          )}

          {(currentTab === ACCOUNTING_MAIN_TAB_ID || isLegacyCostsTab(currentTab)) &&
            resolveAccountingAccess(activeRole, getEffectiveRolePermissions(activeRole)).canViewTab && (
              <AccountingWorkspace
                orders={orders}
                currentRole={activeRole}
                currentStaff={currentStaff}
                effectivePermissions={getEffectiveRolePermissions(activeRole)}
                settings={settings}
              />
            )}
          </Suspense>
        </main>
      </div>

      {/* Fixed Phone-Only Bottom Navigation Bar (Dashboard, Orders, Products) */}
      <AdminMobileBottomNav
        currentTab={currentTab}
        onSelectTab={navigateAdminTab}
      />

      {/* Printable Invoice Modal (Mounted lazily only when an invoice is opened) */}
      {selectedInvoiceOrder && (
        <Suspense fallback={null}>
          <InvoiceModal
            order={selectedInvoiceOrder}
            products={products}
            settings={settings}
            onClose={() => setSelectedInvoiceOrder(null)}
          />
        </Suspense>
      )}

      {/* Staff Login / Role Switcher Modal (Mounted lazily only when opened) */}
      {isLoginModalOpen && (
        <Suspense fallback={null}>
          <AdminLoginModal
            isOpen={isLoginModalOpen}
            onClose={() => setIsLoginModalOpen(false)}
            onLoginSuccess={(staff) => {
              const safeStaff = stripStaffSecrets(staff);
              adminDataCache.clearAll();
              setAuthenticatedStaff(safeStaff);
              setCurrentStaff(safeStaff);
              saveStaffSession(safeStaff, { preserveExpiry: true });
              recordAuditLog(
                'Staff Logged In',
                'Auth',
                safeStaff.email,
                `${safeStaff.name} logged into Admin Portal as ${safeStaff.role}`,
                {
                  entityType: 'auth',
                  entityId: safeStaff.id,
                  staffEmail: safeStaff.email,
                  after: { role: safeStaff.role, email: safeStaff.email },
                }
              );
              setIsLoginModalOpen(false);
            }}
            staffList={staffList}
          />
        </Suspense>
      )}

      {/* Change Password Modal */}
      {isChangePasswordOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800">
            <div className="bg-slate-900 dark:bg-slate-950 text-white px-6 py-4 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center font-bold">🔑</span>
                <h3 className="font-bold text-base text-white">Change Staff Password</h3>
              </div>
              <button
                onClick={() => setIsChangePasswordOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleChangePasswordSubmit} className="p-6 space-y-4">
              {passwordChangeMsg && (
                <div className={`p-3 rounded-xl text-xs font-semibold ${passwordChangeMsg.includes('success') ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'}`}>
                  {passwordChangeMsg}
                </div>
              )}

              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl text-xs text-slate-600 dark:text-slate-300 border border-slate-100 dark:border-slate-700 mb-2">
                Changing password for: <b className="text-slate-900 dark:text-white">{currentStaff?.name}</b> ({currentStaff?.email})
                <span className="block text-[10px] text-slate-400 dark:text-slate-400 mt-0.5">Your dashboard, role, permissions, and all data remain fully intact and secure.</span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Current Password *</label>
                <input
                  type="password"
                  required
                  value={currentStaffPassword}
                  onChange={(e) => setCurrentStaffPassword(e.target.value)}
                  placeholder="Enter your current password"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">New Password *</label>
                <input
                  type="password"
                  required
                  value={newStaffPassword}
                  onChange={(e) => setNewStaffPassword(e.target.value)}
                  placeholder="Enter new password (min 6 chars)"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Confirm New Password *</label>
                <input
                  type="password"
                  required
                  value={confirmStaffPassword}
                  onChange={(e) => setConfirmStaffPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsChangePasswordOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Unsaved Changes Navigation Guard */}
      {pendingTabNavigation && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setPendingTabNavigation(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4"
          >
            <div className="space-y-1.5">
              <h4 className="text-base font-extrabold text-slate-900">
                {currentTab === 'delivery' || currentTab === 'courier-khata'
                  ? 'পরিবর্তন সেভ করা হয়নি — রেখে যাবেন?'
                  : 'অসংরক্ষিত পরিবর্তন রয়েছে'}
              </h4>
              {currentTab !== 'delivery' && currentTab !== 'courier-khata' && (
                <p className="text-xs text-slate-600 leading-relaxed">
                  আপনি এখনো পণ্যের পরিবর্তনগুলো সংরক্ষণ করেননি। অন্য ট্যাবে গেলে অসংরক্ষিত তথ্য হারিয়ে যাবে।
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPendingTabNavigation(null)}
                className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
              >
                থাকুন
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingTabNavigation;
                  setPendingTabNavigation(null);
                  setIsProductEditorDirty(false);
                  setIsCourierSettingsDirty(false);
                  setEditingProductId(null);
                  setDuplicateSourceProduct(null);
                  navigateAdminTab(target, { bypassDirtyCheck: true });
                }}
                className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold cursor-pointer"
              >
                {currentTab === 'delivery' || currentTab === 'courier-khata'
                  ? 'ছেড়ে যান'
                  : 'বেরিয়ে যান'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Data-Layer Order Lock Error Notice */}
      {lockErrorToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[75] w-[calc(100%-24px)] max-w-md pointer-events-auto">
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#FFF9EC] border border-[#F2A007] shadow-lg text-slate-900">
            <span className="text-xs sm:text-sm font-bold leading-snug">{lockErrorToast}</span>
            <button
              type="button"
              onClick={() => setLockErrorToast(null)}
              className="shrink-0 text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
            >
              বন্ধ
            </button>
          </div>
        </div>
      )}

      {/* Global Waiting Queue Notification ("অর্ডার #KB-XXXXXX এখন ফাঁকা" + one-tap "ঢুকুন") */}
      {activeWaitQueueTurn && (
        <div className="fixed bottom-20 md:bottom-5 right-3 sm:right-5 z-[72] w-[calc(100%-24px)] max-w-sm">
          <div className="bg-white rounded-2xl border border-[#0F766E]/30 shadow-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-slate-900">
                অর্ডার #{activeWaitQueueTurn.orderLabel} এখন ফাঁকা
              </div>
              <span className="shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FFF9EC] text-[#0F766E] border border-[#F2A007]/40">
                {toBanglaDigits(activeWaitQueueTurn.remainingSec)} সে.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const targetId = activeWaitQueueTurn.orderId;
                  setPendingOpenOrderId(targetId);
                  navigateAdminTab('orders', {
                    extraParams: { orderId: targetId, orderMode: 'view' },
                  });
                }}
                className="flex-1 min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] active:scale-[0.99] text-white text-xs font-bold shadow-xs transition cursor-pointer"
              >
                ঢুকুন
              </button>
              <button
                type="button"
                onClick={() => {
                  if (currentStaff?.id) {
                    leaveOrderWaitQueue(activeWaitQueueTurn.orderId, currentStaff.id).catch(() => {});
                  }
                }}
                className="min-h-[40px] px-3 rounded-xl bg-[#FFF9EC] hover:bg-amber-50 border border-[#0F766E]/40 text-[#0F766E] text-xs font-bold transition cursor-pointer"
              >
                বাদ দিন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Incoming Takeover Request Popup ("<নাম> টেকওভার চাইছেন") */}
      {activeIncomingTakeover && currentStaff && (
        <div className="fixed inset-0 z-[80] bg-slate-950/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h4 className="text-base font-extrabold text-slate-900">
                  {activeIncomingTakeover.request.fromStaffName} টেকওভার চাইছেন
                </h4>
                <div className="mt-1 text-xs font-semibold text-slate-600">
                  #{activeIncomingTakeover.orderLabel} •{' '}
                  {toBanglaDigits(
                    Math.max(
                      1,
                      Math.ceil(
                        (Date.parse(activeIncomingTakeover.request.expiresAt) - presenceNowTick) /
                          1000
                      )
                    )
                  )}{' '}
                  সে.
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                disabled={takeoverRespondingOrderId === activeIncomingTakeover.orderId}
                onClick={async () => {
                  setTakeoverRespondingOrderId(activeIncomingTakeover.orderId);
                  try {
                    await respondToTakeoverRequest(
                      activeIncomingTakeover.orderId,
                      {
                        staffId: currentStaff.id,
                        staffName: currentStaff.name || currentStaff.email || 'Staff',
                        staffRole: String(currentStaff.role || currentRole || 'moderator'),
                        avatar: currentStaff.avatar,
                        sessionId: `portal-${currentStaff.id}`,
                      },
                      'accept'
                    );
                  } finally {
                    setTakeoverRespondingOrderId(null);
                  }
                }}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] active:scale-[0.99] text-white text-sm font-bold shadow-xs transition disabled:opacity-50 cursor-pointer"
              >
                ছেড়ে দিন
              </button>
              <button
                type="button"
                disabled={takeoverRespondingOrderId === activeIncomingTakeover.orderId}
                onClick={async () => {
                  setTakeoverRespondingOrderId(activeIncomingTakeover.orderId);
                  try {
                    await respondToTakeoverRequest(
                      activeIncomingTakeover.orderId,
                      {
                        staffId: currentStaff.id,
                        staffName: currentStaff.name || currentStaff.email || 'Staff',
                        staffRole: String(currentStaff.role || currentRole || 'moderator'),
                        avatar: currentStaff.avatar,
                        sessionId: `portal-${currentStaff.id}`,
                      },
                      'decline'
                    );
                  } finally {
                    setTakeoverRespondingOrderId(null);
                  }
                }}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#FFF9EC] hover:bg-amber-50 border border-[#0F766E] text-[#0F766E] text-sm font-bold transition disabled:opacity-50 cursor-pointer"
              >
                আরেকটু সময় দিন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminPortal;
