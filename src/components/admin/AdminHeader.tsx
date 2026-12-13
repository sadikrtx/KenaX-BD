import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Menu,
  Bell,
  Search,
  Plus,
  Store,
  AlertTriangle,
  ShoppingCart,
  DollarSign,
  Star,
  X,
  Key,
  LogOut,
  Globe,
  ShieldCheck,
  Sun,
  Moon,
} from 'lucide-react';
import { AdminTab } from './AdminSidebar';
import {
  AdminNotification,
  StaffUser,
  UserRole,
  SiteSettings,
  Order,
  Product,
  CustomerRecord,
  CourierFraudReport,
} from '../../types';
import { ThemeToggle } from '../ThemeToggle';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { toBanglaDigits } from '../../utils/formatters';
import {
  CourierFraudCheckSharedView,
  loadCappedRecentChecks,
  saveToCappedRecentChecks,
} from './AdminCourierFraudChecker';
import { HeaderQuickSmsPopup } from './sms/HeaderQuickSmsPopup';
import { AdminGlobalSearchModal } from './AdminGlobalSearchModal';
import { useHistoryModal } from '../../utils/navigationHistory';
import type { LiveTeamMemberStatus } from '../../lib/staffPresenceService';
import { IS_TEST_ENV } from '../../lib/appEnv.ts';
import { EnvironmentBadge } from '../TestEnvironmentBanner.tsx';

interface AdminHeaderProps {
  currentTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  onOpenMobileMenu: () => void;
  isSidebarCollapsed?: boolean;
  onToggleSidebarCollapse?: () => void;
  notifications: AdminNotification[];
  onMarkNotificationRead: (id: string) => void;
  currentStaff: StaffUser | null;
  currentRole: UserRole;
  onLogout: () => void;
  onNavigateToStore: () => void;
  onOpenAddProduct?: () => void;
  onOpenChangePassword?: () => void;
  siteSettings?: SiteSettings;
  orders?: Order[];
  products?: Product[];
  customers?: CustomerRecord[];
  onNavigateToOrdersWithPhone?: (phone: string) => void;
  onOpenCourierFraudWithReport?: (report: CourierFraudReport) => void;
  onOpenPendingOrders?: () => void;
  onOpenLowStockInventory?: () => void;
  onOpenOrder?: (order: Order) => void;
  onOpenProduct?: (product: Product) => void;
  onOpenCustomer?: (customerKey: string) => void;
  liveTeamPresence?: LiveTeamMemberStatus[];
}

export const AdminHeader: React.FC<AdminHeaderProps> = ({
  currentTab,
  onSelectTab,
  onOpenMobileMenu,
  isSidebarCollapsed = false,
  onToggleSidebarCollapse,
  notifications,
  onMarkNotificationRead,
  currentStaff,
  currentRole,
  onLogout,
  onNavigateToStore,
  onOpenAddProduct,
  onOpenChangePassword,
  siteSettings,
  orders = [],
  products = [],
  customers = [],
  onNavigateToOrdersWithPhone,
  onOpenCourierFraudWithReport,
  onOpenPendingOrders,
  onOpenLowStockInventory,
  onOpenOrder,
  onOpenProduct,
  onOpenCustomer,
  liveTeamPresence = [],
}) => {
  const onlineTeamMembers = liveTeamPresence.filter((m) => m.isOnline);
  const { language, toggleLanguage } = useLanguage();
  const { isDark, toggleTheme } = useTheme();
  const isBn = language === 'bn';

  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isFraudQuickCheckOpen, setIsFraudQuickCheckOpen] = useState(false);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);
  const [quickCheckReport, setQuickCheckReport] = useState<CourierFraudReport | null>(null);

  useHistoryModal(isFraudQuickCheckOpen, () => setIsFraudQuickCheckOpen(false), 'admin-header-fraud-check');
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const fraudQuickRef = useRef<HTMLDivElement>(null);
  const notifHoverTimer = useRef<NodeJS.Timeout | null>(null);

  // Equal 40x40 utility icon button styling
  const UTIL_ICON_BTN =
    'w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-200 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]';

  const handleQuickReportChange = useCallback(
    (report: CourierFraudReport) => {
      setQuickCheckReport(report);
      const current = loadCappedRecentChecks(orders);
      saveToCappedRecentChecks(report, current);
    },
    [orders]
  );

  // Close dropdowns on outside click / Escape, and bind global Ctrl/Cmd+K shortcut
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setIsNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setIsProfileMenuOpen(false);
      }
      if (
        fraudQuickRef.current &&
        !fraudQuickRef.current.contains(e.target as Node) &&
        typeof window !== 'undefined' &&
        window.innerWidth >= 768
      ) {
        setIsFraudQuickCheckOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsNotifOpen(false);
        setIsProfileMenuOpen(false);
        setIsFraudQuickCheckOpen(false);
        setIsGlobalSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        setIsNotifOpen(false);
        setIsProfileMenuOpen(false);
        setIsFraudQuickCheckOpen(false);
        setIsGlobalSearchOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleNotifMouseEnter = () => {
    if (notifHoverTimer.current) {
      clearTimeout(notifHoverTimer.current);
      notifHoverTimer.current = null;
    }
  };

  const handleNotifMouseLeave = () => {
    if (notifHoverTimer.current) clearTimeout(notifHoverTimer.current);
    notifHoverTimer.current = setTimeout(() => {
      setIsNotifOpen(false);
    }, 250);
  };

  const openGlobalSearch = () => {
    setIsNotifOpen(false);
    setIsProfileMenuOpen(false);
    setIsFraudQuickCheckOpen(false);
    setIsGlobalSearchOpen(true);
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const getTabTitle = (tab: AdminTab) => {
    switch (tab) {
      case 'overview': return isBn ? 'ড্যাশবোর্ড ওভারভিউ' : 'Dashboard Overview';
      case 'reports': return isBn ? 'রিপোর্ট ও বিশ্লেষণ' : 'Report & Analytics';
      case 'performance': return isBn ? 'স্টাফ পারফরম্যান্স' : 'Staff Performance';
      case 'my-dashboard': return isBn ? 'আমার ড্যাশবোর্ড' : 'My Dashboard';
      case 'costs':
      case 'accounting': return isBn ? 'হিসাবখাতা' : 'Accounting';
      case 'orders': return isBn ? 'অর্ডার ব্যবস্থাপনা' : 'Order Management';
      case 'confirmed-orders': return isBn ? 'কনফার্মড অর্ডার' : 'Confirmed Orders';
      case 'incomplete-orders': return isBn ? 'অসম্পূর্ণ অর্ডার' : 'Incomplete Orders';
      case 'order-settings':
      case 'order-protection':
      case 'ip-management':
        return isBn ? 'অর্ডার সেটিংস ও সুরক্ষা' : 'Order Settings & Protection';
      case 'cart-activities': return isBn ? 'কার্ট অ্যাক্টিভিটি' : 'Cart Activities';
      case 'wishlist-activities': return isBn ? 'উইশলিস্ট অ্যাক্টিভিটি' : 'Wishlist Activities';
      case 'payments-advance':
      case 'payments':
      case 'delivery-advance':
        return isBn ? 'পেমেন্ট ও অগ্রিম' : 'Payments & Advance';
      case 'products': return isBn ? 'পণ্য ক্যাটালগ' : 'Product Catalog';
      case 'variants': return isBn ? 'ভ্যারিয়েন্ট' : 'Variants';
      case 'brands': return isBn ? 'ব্র্যান্ড' : 'Brands';
      case 'brand-performance': return isBn ? 'ব্র্যান্ড পারফরম্যান্স' : 'Brand Performance';
      case 'product-edit': return isBn ? 'পণ্য যোগ / সম্পাদনা' : 'Add / Edit Product';
      case 'product-performance': return isBn ? 'পণ্যের পারফরম্যান্স' : 'Product Performance';
      case 'price-calculator': return isBn ? 'দাম ক্যালকুলেটর' : 'Price Calculator';
      case 'categories': return isBn ? 'ক্যাটাগরি ব্যবস্থাপনা' : 'Category Management';
      case 'inventory': return isBn ? 'ইনভেন্টরি ও স্টক' : 'Inventory & Stock Control';
      case 'offers-coupons':
      case 'coupons':
      case 'get-offers':
      case 'sales-pop':
        return isBn ? 'অফার ও কুপন' : 'Offers & Coupons';
      case 'payment-gateways': return isBn ? 'পেমেন্ট গেটওয়ে' : 'Payment Gateways';
      case 'facebook-ads': return isBn ? 'Facebook অ্যাডস' : 'Facebook Ads';
      case 'tiktok-ads': return isBn ? 'TikTok অ্যাডস' : 'TikTok Ads';
      case 'google-ads': return isBn ? 'Google অ্যাডস' : 'Google Ads';
      case 'landing-pages': return isBn ? 'ল্যান্ডিং পেজ' : 'Landing Pages';
      case 'dropshipping': return isBn ? 'সরবরাহকারী ব্যবস্থাপনা' : 'Supplier Management';
      case 'dealers': return isBn ? 'ডিলার ব্যবস্থাপনা' : 'Dealer Management';
      case 'customers': return isBn ? 'গ্রাহক ব্যবস্থাপনা' : 'Customer Management';
      case 'customer-performance': return isBn ? 'গ্রাহকের পারফরম্যান্স' : 'Customer Performance';
      case 'reviews': return isBn ? 'রিভিউ মডারেশন' : 'Reviews Moderation';
      case 'delivery': return isBn ? 'ডেলিভারি ও কুরিয়ার' : 'Delivery & Couriers';
      case 'courier-khata': return isBn ? 'কুরিয়ার খাতা' : 'Courier Khata';
      case 'courier-fraud': return isBn ? 'কুরিয়ার ফ্রড চেকার' : 'Courier Fraud Checker';
      case 'chat-bot': return isBn ? 'চ্যাট বট' : 'Chat Bot';
      case 'whatsapp-automation': return isBn ? 'WhatsApp অটোমেশন' : 'WhatsApp Automation';
      case 'telegram-bot': return isBn ? 'Telegram বট' : 'Telegram Bot';
      case 'sms-gateway': return isBn ? 'এসএমএস ও অ্যালার্ট' : 'SMS Gateway & Alerts';
      case 'gmail-alerts': return isBn ? 'Gmail অ্যালার্ট' : 'Gmail Alerts & Templates';
      case 'staff': return isBn ? 'স্টাফ ব্যবস্থাপনা' : 'Staff Management';
      case 'roles': return isBn ? 'রোল ও পারমিশন' : 'Roles & Permissions';
      case 'integration-settings': return isBn ? 'ইন্টিগ্রেশন' : 'Integrations';
      case 'muse-permissions': return isBn ? 'Muse পারমিশন' : 'Muse Permission';
      case 'alert-center': return isBn ? 'অ্যালার্ট সেন্টার' : 'Alert Center';
      case 'system-maintenance': return isBn ? 'সিস্টেম মেইনটেনেন্স' : 'System Maintenance';
      case 'logs': return isBn ? 'অ্যাক্টিভিটি লগ' : 'Activity Logs';
      case 'seo-settings':
      case 'policies':
      case 'settings': return isBn ? 'সেটিংস' : 'Settings';
      default: return isBn ? 'অ্যাডমিন প্যানেল' : 'Admin Panel';
    }
  };

  const getNotifIcon = (type: string) => {
    switch (type) {
      case 'order': return <ShoppingCart className="w-4 h-4 text-sky-500" />;
      case 'payment': return <DollarSign className="w-4 h-4 text-emerald-500" />;
      case 'stock': return <AlertTriangle className="w-4 h-4 text-amber-500" />;
      case 'review': return <Star className="w-4 h-4 text-purple-500" />;
      default: return <Bell className="w-4 h-4 text-slate-500" />;
    }
  };

  const tabTitle = getTabTitle(currentTab);
  const searchPlaceholder = isBn
    ? 'অর্ডার, পণ্য বা কাস্টমার খুঁজুন...'
    : 'Search orders, products, customers...';

  return (
    <header
      data-testid="admin-top-header"
      className={`sticky ${IS_TEST_ENV ? 'top-9 md:top-8' : 'top-0'} z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800`}
    >
      {/* Row 1 (Desktop: Single 56px bar | Mobile: Menu + Title + Bell + Avatar) */}
      <div className="h-14 px-3 md:px-5 lg:px-6 flex items-center gap-2 md:gap-4">
        {/* Left: Sidebar Toggle + Page Title */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1 md:flex-initial">
          {/* Mobile & Tablet Sidebar Drawer Toggle (< lg) */}
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className={`${UTIL_ICON_BTN} lg:hidden`}
            aria-label={isBn ? 'মেনু খুলুন' : 'Open sidebar'}
          >
            <Menu className="w-[18px] h-[18px]" strokeWidth={1.9} />
          </button>

          {/* Desktop Sidebar Collapse Toggle (lg+) */}
          {onToggleSidebarCollapse && (
            <button
              type="button"
              onClick={onToggleSidebarCollapse}
              className="hidden lg:flex w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-200 transition-colors cursor-pointer items-center justify-center shrink-0"
              title={
                isBn
                  ? isSidebarCollapsed
                    ? 'সাইডবার মেনু প্রসারিত করুন'
                    : 'সাইডবার মেনু সংকুচিত করুন'
                  : isSidebarCollapsed
                  ? 'Expand Sidebar'
                  : 'Collapse Sidebar'
              }
              aria-label="Toggle sidebar collapse"
            >
              <Menu className="w-[18px] h-[18px]" strokeWidth={1.9} />
            </button>
          )}

          <div className="flex items-center gap-2 min-w-0">
            <h1
              data-testid="admin-header-title"
              className="text-[15px] md:text-base font-bold text-slate-900 dark:text-white tracking-tight leading-tight truncate md:max-w-[190px] lg:max-w-[230px]"
            >
              {tabTitle}
            </h1>
            <EnvironmentBadge testId="admin-env-badge" />
          </div>
        </div>

        {/* Desktop Search Field (ONE rounded field, flexible width up to ~420px) */}
        <button
          type="button"
          onClick={openGlobalSearch}
          data-testid="admin-header-search-desktop"
          aria-label={isBn ? 'গ্লোবাল সার্চ (Ctrl+K)' : 'Global Search (Ctrl+K)'}
          aria-keyshortcuts="Control+k Meta+k"
          aria-expanded={isGlobalSearchOpen}
          className="hidden md:flex flex-1 max-w-[420px] min-w-[160px] h-10 px-3.5 rounded-full bg-slate-50 dark:bg-slate-800/90 hover:bg-slate-100/90 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 items-center gap-2.5 text-left transition-colors cursor-pointer"
        >
          <Search className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={2} />
          <span className="text-xs text-slate-500 dark:text-slate-400 truncate flex-1">
            {searchPlaceholder}
          </span>
          <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-400 shrink-0">
            Ctrl K
          </kbd>
        </button>

        {/* Right Side: Clear breathing gap + Actions + Utility Group + Profile Avatar */}
        <div className="ml-auto flex items-center gap-2 md:gap-3 shrink-0">
          {/* Desktop "স্টোর দেখুন" Outlined Button with Store Icon */}
          <button
            type="button"
            data-testid="admin-header-view-store"
            onClick={onNavigateToStore}
            className="hidden md:inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Store className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" strokeWidth={1.9} />
            <span>{isBn ? 'স্টোর দেখুন' : 'View Store'}</span>
          </button>

          {/* Desktop Fraud Checker Pill Button with ShieldCheck Icon + Label */}
          <div ref={fraudQuickRef} className="hidden md:block relative shrink-0">
            <button
              type="button"
              data-testid="admin-header-fraud-pill"
              onClick={() => {
                setIsNotifOpen(false);
                setIsProfileMenuOpen(false);
                setIsFraudQuickCheckOpen((prev) => !prev);
              }}
              aria-label={isBn ? 'কুরিয়ার ফ্রড চেকার' : 'Courier Fraud Checker'}
              aria-expanded={isFraudQuickCheckOpen}
              className={`h-10 px-3.5 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isFraudQuickCheckOpen
                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                  : 'bg-[#0F766E]/8 dark:bg-teal-950/50 hover:bg-[#0F766E]/15 dark:hover:bg-teal-950/80 text-[#0F766E] dark:text-teal-300 border-[#0F766E]/30 dark:border-teal-800'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={2} />
              <span>{isBn ? 'ফ্রড চেকার' : 'Fraud Checker'}</span>
            </button>

            {/* Desktop Anchored Compact Dropdown (md+) */}
            {isFraudQuickCheckOpen && (
              <div className="hidden md:block absolute right-0 mt-2 w-[390px] max-h-[82vh] overflow-y-auto bg-[#FFF9EC] rounded-2xl border border-[#EAE0C8] shadow-2xl p-4 space-y-3 z-50">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4" />
                    </span>
                    <h2 className="text-sm font-bold text-slate-900 truncate">
                      {isBn ? 'কুরিয়ার ফ্রড চেকার' : 'Courier Fraud Checker'}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsFraudQuickCheckOpen(false)}
                    className="min-h-[36px] min-w-[36px] rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-[#EAE0C8] flex items-center justify-center cursor-pointer shrink-0"
                    aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <CourierFraudCheckSharedView
                  compact
                  siteSettings={siteSettings}
                  orders={orders}
                  customers={customers}
                  activeReport={quickCheckReport}
                  onReportChange={handleQuickReportChange}
                  selectedCourierId={null}
                  onNavigateToIntegration={() => {
                    setIsFraudQuickCheckOpen(false);
                    onSelectTab('integration-settings');
                  }}
                  onNavigateToOrdersWithPhone={(phone) => {
                    setIsFraudQuickCheckOpen(false);
                    if (onNavigateToOrdersWithPhone) {
                      onNavigateToOrdersWithPhone(phone);
                    } else {
                      onSelectTab('orders');
                    }
                  }}
                  onOpenFullPageWithReport={(report) => {
                    setIsFraudQuickCheckOpen(false);
                    if (onOpenCourierFraudWithReport) {
                      onOpenCourierFraudWithReport(report);
                    } else {
                      onSelectTab('courier-fraud');
                    }
                  }}
                />
              </div>
            )}
          </div>

          {/* Utility Group: Online Staff Stack + Equal 40x40 Icon Buttons */}
          <div
            data-testid="admin-header-utility-group"
            className="flex items-center gap-2 shrink-0"
          >
            {/* Live Online Staff Avatar Stack + Count Badge (clicking opens Staff Management) */}
            {onlineTeamMembers.length > 0 && (
              <button
                type="button"
                data-testid="admin-header-online-staff"
                onClick={() => onSelectTab('staff')}
                title={onlineTeamMembers.map((m) => m.name).join(', ')}
                aria-label={`অনলাইন স্টাফ (${toBanglaDigits(onlineTeamMembers.length)})`}
                className="h-10 px-2 sm:px-2.5 rounded-full border border-[#0F766E]/25 bg-[#FFF9EC] dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <div className="flex items-center -space-x-2">
                  {onlineTeamMembers.slice(0, 3).map((member) => (
                    <span
                      key={member.staffId}
                      className="relative inline-flex w-6 h-6 rounded-full ring-2 ring-white dark:ring-slate-900 bg-[#0F766E] text-white text-[10px] font-bold items-center justify-center overflow-hidden shrink-0"
                    >
                      {member.avatar ? (
                        <img
                          src={member.avatar}
                          alt={member.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        (member.name || 'S').charAt(0).toUpperCase()
                      )}
                      <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-emerald-500 ring-1 ring-white" />
                    </span>
                  ))}
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0F766E] dark:text-teal-300 tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {toBanglaDigits(onlineTeamMembers.length)}
                </span>
              </button>
            )}

            {/* Desktop Quick-SMS (only renders when SMS gateway is connected) */}
            <div className="hidden md:block shrink-0">
              <HeaderQuickSmsPopup
                orders={orders}
                customers={customers}
                siteSettings={siteSettings}
                triggerClassName={UTIL_ICON_BTN}
              />
            </div>

            {/* Desktop Dark Mode Toggle (40x40) */}
            <div className="hidden md:block shrink-0">
              <ThemeToggle variant="compact" className={UTIL_ICON_BTN} />
            </div>

            {/* Desktop Language Switcher (40x40) */}
            <button
              type="button"
              data-testid="admin-header-language-desktop"
              onClick={toggleLanguage}
              className={`hidden md:flex ${UTIL_ICON_BTN} relative`}
              title={isBn ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
              aria-label={isBn ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
            >
              <Globe className="w-[18px] h-[18px] text-[#0F766E] dark:text-teal-400" strokeWidth={1.9} />
              <span className="absolute -bottom-0.5 -right-0.5 px-1 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-[8.5px] font-black leading-[13px] tracking-tight">
                {isBn ? 'BN' : 'EN'}
              </span>
            </button>

            {/* Notifications Bell (40x40, visible on both Mobile Row 1 and Desktop; badge on Bell ONLY) */}
            <div
              ref={notifRef}
              onMouseEnter={handleNotifMouseEnter}
              onMouseLeave={handleNotifMouseLeave}
              className="relative shrink-0"
            >
              <button
                type="button"
                data-testid="admin-header-notifications-btn"
                onClick={() => {
                  setIsProfileMenuOpen(false);
                  setIsNotifOpen((prev) => !prev);
                }}
                className={`relative ${UTIL_ICON_BTN}`}
                aria-label={isBn ? 'বিজ্ঞপ্তি' : 'Notifications'}
                aria-expanded={isNotifOpen}
              >
                <Bell className="w-[18px] h-[18px]" strokeWidth={1.9} />
                {unreadCount > 0 && (
                  <span
                    data-testid="header-notif-badge"
                    className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums ring-2 ring-white dark:ring-slate-900"
                  >
                    {isBn ? toBanglaDigits(unreadCount) : unreadCount}
                  </span>
                )}
              </button>

              {isNotifOpen && (
                <div className="absolute right-0 mt-2 w-[calc(100vw-24px)] max-w-[380px] sm:w-96 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden z-50">
                  <div className="px-4 py-3 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <Bell className="w-4 h-4 text-sky-400" />
                      <span className="font-bold text-xs">{isBn ? 'বিজ্ঞপ্তি' : 'Notifications'}</span>
                      {unreadCount > 0 && (
                        <span className="px-1.5 py-0.5 bg-[#0F766E] text-white text-[10px] font-bold rounded-full tabular-nums">
                          {isBn ? `${toBanglaDigits(unreadCount)}টি নতুন` : `${unreadCount} New`}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsNotifOpen(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                      aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">
                        {isBn ? 'কোনো নতুন বিজ্ঞপ্তি নেই।' : 'No notifications yet.'}
                      </div>
                    ) : (
                      notifications.slice(0, 20).map((n) => {
                        const timeStr = new Date(n.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                        return (
                          <div
                            key={n.id}
                            onClick={() => {
                              onMarkNotificationRead(n.id);
                              if (n.type === 'order') {
                                if (n.id.startsWith('live-pending-') && onOpenPendingOrders) {
                                  onOpenPendingOrders();
                                } else {
                                  onSelectTab('orders');
                                }
                              }
                              if (n.type === 'stock') {
                                if (onOpenLowStockInventory) onOpenLowStockInventory();
                                else onSelectTab('inventory');
                              }
                              if (n.type === 'review') onSelectTab('reviews');
                              if (n.type === 'payment') onSelectTab('payments');
                              setIsNotifOpen(false);
                            }}
                            className={`p-3.5 text-xs transition-colors cursor-pointer flex items-start gap-3 ${
                              n.isRead
                                ? 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                                : 'bg-sky-50/60 dark:bg-sky-950/40 hover:bg-sky-50 dark:hover:bg-sky-950/60 font-medium'
                            }`}
                          >
                            <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
                              {getNotifIcon(n.type)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-1 mb-0.5">
                                <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{n.title}</p>
                                <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                                  {isBn ? toBanglaDigits(timeStr) : timeStr}
                                </span>
                              </div>
                              <p className="text-slate-600 dark:text-slate-300 text-[11px] leading-relaxed line-clamp-2">
                                {n.message}
                              </p>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {notifications.length > 0 && (
                    <div className="p-2 bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          notifications.forEach((n) => onMarkNotificationRead(n.id));
                          setIsNotifOpen(false);
                        }}
                        className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        {isBn ? 'সব পঠিত করুন' : 'Mark All as Read'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Profile Avatar & Dropdown Menu (Mobile houses View Store, Fraud Checker, Dark Mode, Language here) */}
          <div ref={profileRef} className="relative md:pl-2 md:border-l border-slate-200 dark:border-slate-800 shrink-0">
            <button
              type="button"
              data-testid="admin-header-profile-btn"
              onClick={() => {
                setIsNotifOpen(false);
                setIsProfileMenuOpen((prev) => !prev);
              }}
              className="h-10 min-w-[40px] px-1 md:px-1.5 rounded-xl flex items-center justify-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label={isBn ? 'অ্যাকাউন্ট মেনু' : 'Account menu'}
              aria-expanded={isProfileMenuOpen}
            >
              <div className="w-8 h-8 rounded-full bg-[#0F766E] text-white font-bold flex items-center justify-center text-xs shadow-xs shrink-0">
                {currentStaff?.name ? currentStaff.name.charAt(0).toUpperCase() : 'A'}
              </div>
              <div className="hidden xl:block text-left">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-tight truncate max-w-[116px]">
                  {currentStaff?.name || 'Staff User'}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 capitalize">
                  {currentRole.replace('_', ' ')}
                </p>
              </div>
            </button>

            {isProfileMenuOpen && (
              <div
                data-testid="admin-header-profile-menu"
                className="absolute right-0 mt-2 w-64 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden z-50 py-1.5"
              >
                <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {currentStaff?.name || 'Staff User'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {currentStaff?.email || currentRole.replace('_', ' ')}
                  </p>
                </div>

                {/* Mobile & Quick Menu Utility Rows */}
                <div className="py-1 border-b border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    data-testid="profile-menu-view-store"
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      onNavigateToStore();
                    }}
                    className="w-full min-h-[42px] md:min-h-[38px] text-left px-4 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5 cursor-pointer"
                  >
                    <Store className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span>{isBn ? 'স্টোর দেখুন' : 'View Store'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="profile-menu-fraud-checker"
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      setIsFraudQuickCheckOpen(true);
                    }}
                    className="w-full min-h-[42px] md:min-h-[38px] text-left px-4 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                    <span>{isBn ? 'ফ্রড চেকার' : 'Fraud Checker'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="profile-menu-dark-mode"
                    onClick={() => {
                      toggleTheme();
                    }}
                    className="w-full min-h-[42px] md:min-h-[38px] text-left px-4 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      {isDark ? (
                        <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                      ) : (
                        <Moon className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                      )}
                      <span>
                        {isDark
                          ? isBn
                            ? 'লাইট মোড'
                            : 'Light Mode'
                          : isBn
                          ? 'ডার্ক মোড'
                          : 'Dark Mode'}
                      </span>
                    </span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                      {isDark ? (isBn ? 'চালু' : 'On') : isBn ? 'বন্ধ' : 'Off'}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="profile-menu-language"
                    onClick={() => {
                      toggleLanguage();
                    }}
                    className="w-full min-h-[42px] md:min-h-[38px] text-left px-4 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Globe className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                      <span>{isBn ? 'ভাষা পরিবর্তন' : 'Language'}</span>
                    </span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E6F4F1] dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300">
                      {isBn ? 'বাংলা → EN' : 'EN → বাংলা'}
                    </span>
                  </button>

                  {onOpenAddProduct && (
                    <button
                      type="button"
                      data-testid="profile-menu-add-product"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        onOpenAddProduct();
                      }}
                      className="w-full min-h-[42px] md:min-h-[38px] text-left px-4 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4 text-[#F2A007] shrink-0" />
                      <span>{isBn ? 'পণ্য যোগ করুন' : 'Add Product'}</span>
                    </button>
                  )}
                </div>

                {/* Account Actions */}
                <div className="py-1">
                  {onOpenChangePassword && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        onOpenChangePassword();
                      }}
                      className="w-full min-h-[42px] md:min-h-[38px] text-left px-4 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5 cursor-pointer"
                    >
                      <Key className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                      <span>{isBn ? 'পাসওয়ার্ড পরিবর্তন' : 'Change Password'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full min-h-[42px] md:min-h-[38px] text-left px-4 py-2 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-bold flex items-center gap-2.5 cursor-pointer transition-colors"
                    title={isBn ? 'লগ আউট করুন' : 'Log Out & Return to Home'}
                  >
                    <LogOut className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span>{isBn ? 'লগ আউট' : 'Log Out'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Row 2: Full-width rounded search bar (< md only) */}
      <div className="md:hidden px-3 pb-2.5">
        <button
          type="button"
          onClick={openGlobalSearch}
          data-testid="admin-header-search-mobile"
          aria-label={isBn ? 'গ্লোবাল সার্চ' : 'Global Search'}
          aria-expanded={isGlobalSearchOpen}
          className="w-full h-10 px-3.5 rounded-full bg-slate-50 dark:bg-slate-800/90 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
        >
          <Search className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={2} />
          <span className="text-xs text-slate-500 dark:text-slate-400 truncate flex-1">
            {searchPlaceholder}
          </span>
        </button>
      </div>

      {/* Mobile Compact Bottom Sheet (< md only; Desktop md+ uses anchored dropdown above) */}
      {isFraudQuickCheckOpen && (
        <div
          data-testid="admin-header-fraud-mobile-sheet"
          className="md:hidden fixed inset-0 z-50 bg-slate-900/40 flex items-end justify-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsFraudQuickCheckOpen(false);
            }
          }}
        >
          <div className="w-full max-h-[86vh] overflow-y-auto bg-[#FFF9EC] rounded-t-2xl border-t border-[#EAE0C8] shadow-2xl p-4 pb-[calc(env(safe-area-inset-bottom)+16px)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <h2 className="text-base font-bold text-slate-900 truncate">
                  {isBn ? 'কুরিয়ার ফ্রড চেকার' : 'Courier Fraud Checker'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsFraudQuickCheckOpen(false)}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-white hover:bg-slate-100 text-slate-600 border border-[#EAE0C8] flex items-center justify-center cursor-pointer shrink-0"
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <CourierFraudCheckSharedView
              compact
              siteSettings={siteSettings}
              orders={orders}
              customers={customers}
              activeReport={quickCheckReport}
              onReportChange={handleQuickReportChange}
              selectedCourierId={null}
              onNavigateToIntegration={() => {
                setIsFraudQuickCheckOpen(false);
                onSelectTab('integration-settings');
              }}
              onNavigateToOrdersWithPhone={(phone) => {
                setIsFraudQuickCheckOpen(false);
                if (onNavigateToOrdersWithPhone) {
                  onNavigateToOrdersWithPhone(phone);
                } else {
                  onSelectTab('orders');
                }
              }}
              onOpenFullPageWithReport={(report) => {
                setIsFraudQuickCheckOpen(false);
                if (onOpenCourierFraudWithReport) {
                  onOpenCourierFraudWithReport(report);
                } else {
                  onSelectTab('courier-fraud');
                }
              }}
            />
          </div>
        </div>
      )}

      {/* Global Search Spotlight Modal / Mobile Full-Screen Sheet */}
      <AdminGlobalSearchModal
        isOpen={isGlobalSearchOpen}
        onClose={() => setIsGlobalSearchOpen(false)}
        currentRole={currentRole}
        currentStaff={currentStaff}
        orders={orders}
        products={products}
        customers={customers}
        onSelectTab={(tab) => onSelectTab(tab)}
        onOpenOrder={(order) => {
          if (onOpenOrder) onOpenOrder(order);
          else onSelectTab('orders');
        }}
        onOpenProduct={(product) => {
          if (onOpenProduct) onOpenProduct(product);
          else onSelectTab('products');
        }}
        onOpenCustomer={(customerKey) => {
          if (onOpenCustomer) onOpenCustomer(customerKey);
          else onSelectTab('customers');
        }}
      />
    </header>
  );
};
