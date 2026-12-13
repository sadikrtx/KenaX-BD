import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Settings,
  LogOut,
  ExternalLink,
  ChevronRight,
  Search,
  X,
} from 'lucide-react';
import { UserRole, StaffUser } from '../../types';
import { KenaXLogo } from '../KenaXLogo';
import { subscribeToRoleDefinitionRegistry } from '../../lib/permissions';
import { useLanguage } from '../../context/LanguageContext';
import { AI_BRAINS_UPDATED_EVENT } from '../../lib/chatBotApiClient';
import { GMAIL_CONNECTION_UPDATED_EVENT } from '../../lib/emailService';
import {
  INTEGRATIONS_UPDATED_EVENT,
  type GatedTabsSnapshot,
} from '../../lib/integrationsApiClient';
import { resolveCanonicalGatedTabs } from '../../lib/notificationChannelsResolver';
import {
  buildSidebarOpenSectionsStorageKey,
  doesSidebarItemMatchQuery,
  ensureActiveSectionOpen,
  filterPermittedGroups,
  filterSidebarGroupsBySearch,
  isSidebarItemActive,
  resolveInitialOpenSectionsWithMeta,
  toggleOpenSection,
  type SidebarSectionKey,
} from '../../utils/adminSidebarNav';
import {
  ADMIN_SETTINGS_TAB_DEF,
  buildSidebarNavGroups,
  type BuiltSidebarNavGroup,
  type BuiltSidebarNavItem,
} from '../../utils/adminTabCatalog';
import { resolveSettingsAreaPermissions } from '../../utils/settingsRelocation';
import { toBanglaDigits } from '../../utils/orderStatusMachine';
import { IS_TEST_ENV } from '../../lib/appEnv.ts';
import { EnvironmentBadge } from '../TestEnvironmentBanner.tsx';

export type AdminTab =
  | 'overview'
  | 'performance'
  | 'my-dashboard'
  | 'orders'
  | 'confirmed-orders'
  | 'incomplete-orders'
  | 'delivery-advance'
  | 'cart-activities'
  | 'wishlist-activities'
  | 'products'
  | 'variants'
  | 'brands'
  | 'brand-performance'
  | 'product-edit'
  | 'product-performance'
  | 'price-calculator'
  | 'landing-pages'
  | 'categories'
  | 'advertiser'
  | 'facebook-ads'
  | 'tiktok-ads'
  | 'google-ads'
  | 'dropshipping'
  | 'dealers'
  | 'costs'
  | 'accounting'
  | 'inventory'
  | 'customers'
  | 'customer-performance'
  | 'delivery'
  | 'courier-khata'
  | 'courier-fraud'
  | 'order-settings'
  | 'order-protection'
  | 'sales-pop'
  | 'payments-advance'
  | 'payments'
  | 'payment-gateways'
  | 'offers-coupons'
  | 'coupons'
  | 'get-offers'
  | 'reviews'
  | 'staff'
  | 'roles'
  | 'reports'
  | 'logs'
  | 'chat-bot'
  | 'telegram-bot'
  | 'whatsapp-automation'
  | 'sms-gateway'
  | 'gmail-alerts'
  | 'seo-settings'
  | 'policies'
  | 'settings'
  | 'integration-settings'
  | 'muse-permissions'
  | 'alert-center'
  | 'system-maintenance'
  | 'ip-management';

export const VALID_ADMIN_TABS: ReadonlySet<string> = new Set<AdminTab>([
  'overview',
  'performance',
  'my-dashboard',
  'orders',
  'confirmed-orders',
  'incomplete-orders',
  'delivery-advance',
  'cart-activities',
  'wishlist-activities',
  'products',
  'variants',
  'brands',
  'brand-performance',
  'product-edit',
  'product-performance',
  'price-calculator',
  'landing-pages',
  'categories',
  'advertiser',
  'facebook-ads',
  'tiktok-ads',
  'google-ads',
  'dropshipping',
  'dealers',
  'costs',
  'accounting',
  'inventory',
  'customers',
  'customer-performance',
  'delivery',
  'courier-khata',
  'courier-fraud',
  'order-settings',
  'order-protection',
  'sales-pop',
  'payments-advance',
  'payments',
  'payment-gateways',
  'offers-coupons',
  'coupons',
  'get-offers',
  'reviews',
  'staff',
  'roles',
  'reports',
  'logs',
  'chat-bot',
  'telegram-bot',
  'whatsapp-automation',
  'sms-gateway',
  'gmail-alerts',
  'seo-settings',
  'policies',
  'settings',
  'integration-settings',
  'muse-permissions',
  'alert-center',
  'system-maintenance',
  'ip-management',
]);

interface AdminSidebarProps {
  currentTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  onLogout: () => void;
  onNavigateToStore: () => void;
  unseenOrdersCount?: number;
  confirmedOrdersCount?: number;
  incompleteOrdersCount?: number;
  lowStockCount: number;
  liveCartsCount?: number;
  liveWishlistsCount?: number;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  currentTab,
  onSelectTab,
  currentRole,
  currentStaff,
  onLogout,
  onNavigateToStore,
  unseenOrdersCount = 0,
  confirmedOrdersCount = 0,
  incompleteOrdersCount = 0,
  lowStockCount,
  liveCartsCount = 0,
  liveWishlistsCount = 0,
  isMobileOpen,
  onCloseMobile,
  isCollapsed = false,
  onToggleCollapse,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const staffPermissions = currentStaff?.permissions || [];
  const [, setRoleConfigTick] = useState(0);

  useEffect(() => {
    return subscribeToRoleDefinitionRegistry(() => {
      setRoleConfigTick((n) => n + 1);
    });
  }, []);

  type NavItem = BuiltSidebarNavItem;
  type NavGroup = BuiltSidebarNavGroup;

  // Menu search state (filters already-permission-filtered items live)
  const [menuSearch, setMenuSearch] = useState('');
  const navScrollRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Real-time unread/new SMS count for Automation section
  const [unreadSmsCount, setUnreadSmsCount] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('kenax_unread_sms_count');
      if (saved) return Number(saved) || 0;
    } catch {}
    return 0;
  });

  useEffect(() => {
    const handleUnreadUpdate = () => {
      try {
        const saved = localStorage.getItem('kenax_unread_sms_count');
        setUnreadSmsCount(saved ? Number(saved) || 0 : 0);
      } catch {}
    };
    window.addEventListener('kenax_sms_unread_updated', handleUnreadUpdate);
    window.addEventListener('storage', handleUnreadUpdate);
    return () => {
      window.removeEventListener('kenax_sms_unread_updated', handleUnreadUpdate);
      window.removeEventListener('storage', handleUnreadUpdate);
    };
  }, []);

  useEffect(() => {
    if (currentTab === 'sms-gateway') {
      setUnreadSmsCount(0);
      try {
        localStorage.setItem('kenax_unread_sms_count', '0');
      } catch {}
    }
  }, [currentTab]);

  // Integration-Gated Visibility for all 5 AUTOMATION tabs via single Hub snapshot
  const [gatedTabs, setGatedTabs] = useState<GatedTabsSnapshot['gatedTabs']>({
    chatBot: true,
    whatsapp: true,
    telegram: true,
    sms: true,
    gmail: true,
  });

  useEffect(() => {
    let active = true;
    const syncGates = async () => {
      try {
        const res = await resolveCanonicalGatedTabs();
        if (active && res?.ok && res.gatedTabs) {
          setGatedTabs(res.gatedTabs);
        }
      } catch {
        // Preserve last known visibility on transient network failure
      }
    };
    syncGates();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, syncGates);
    window.addEventListener(AI_BRAINS_UPDATED_EVENT, syncGates);
    window.addEventListener(GMAIL_CONNECTION_UPDATED_EVENT, syncGates);
    return () => {
      active = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, syncGates);
      window.removeEventListener(AI_BRAINS_UPDATED_EVENT, syncGates);
      window.removeEventListener(GMAIL_CONNECTION_UPDATED_EVENT, syncGates);
    };
  }, []);

  const navGroups: NavGroup[] = useMemo(
    () =>
      buildSidebarNavGroups({
        isBn,
        gatedTabs,
        currentRole,
        counts: {
          unseenOrdersCount,
          confirmedOrdersCount,
          incompleteOrdersCount,
          lowStockCount,
          liveCartsCount,
          liveWishlistsCount,
          unreadSmsCount,
        },
      }),
    [
      isBn,
      currentRole,
      unseenOrdersCount,
      confirmedOrdersCount,
      incompleteOrdersCount,
      liveCartsCount,
      liveWishlistsCount,
      lowStockCount,
      gatedTabs,
      unreadSmsCount,
    ]
  );

  // Permission filtering ALWAYS runs first; menu search filters ONLY the permitted menu
  const permittedGroups = useMemo(
    () => filterPermittedGroups(navGroups, currentRole, staffPermissions),
    [navGroups, currentRole, staffPermissions]
  );

  // Per-user storage key so each staff user has independent remembered sidebar state
  const userScope = currentStaff?.id || currentStaff?.email || currentRole || 'default';
  const sidebarStorageKey = useMemo(
    () => buildSidebarOpenSectionsStorageKey(userScope),
    [userScope]
  );

  // Independent multi-open sidebar groups (no accordion):
  // First visit opens মূল প্যানেল ('core') + বিক্রয় ও অর্ডার ('sales');
  // active tab's group auto-opens if closed and is persisted like any user choice.
  const [openSections, setOpenSections] = useState<SidebarSectionKey[]>(() => {
    let savedMulti: string | null = null;
    try {
      savedMulti = localStorage.getItem(sidebarStorageKey);
    } catch {}
    return resolveInitialOpenSectionsWithMeta(permittedGroups, currentTab, savedMulti).openSections;
  });

  // Reload per-user state when switching user/staff, and persist if active tab auto-opened a closed group
  const prevStorageKeyRef = useRef<string>(sidebarStorageKey);
  const didInitialAutoOpenCheckRef = useRef<boolean>(false);
  useEffect(() => {
    const isUserSwitch = prevStorageKeyRef.current !== sidebarStorageKey;
    prevStorageKeyRef.current = sidebarStorageKey;

    let savedMulti: string | null = null;
    try {
      savedMulti = localStorage.getItem(sidebarStorageKey);
    } catch {}

    if (isUserSwitch) {
      const resolved = resolveInitialOpenSectionsWithMeta(permittedGroups, currentTab, savedMulti);
      setOpenSections(resolved.openSections);
      if (resolved.didAutoOpenActive) {
        try {
          localStorage.setItem(sidebarStorageKey, JSON.stringify(resolved.openSections));
        } catch {}
      }
      return;
    }

    if (!didInitialAutoOpenCheckRef.current) {
      didInitialAutoOpenCheckRef.current = true;
      const resolved = resolveInitialOpenSectionsWithMeta(permittedGroups, currentTab, savedMulti);
      if (resolved.didAutoOpenActive) {
        setOpenSections(resolved.openSections);
        try {
          localStorage.setItem(sidebarStorageKey, JSON.stringify(resolved.openSections));
        } catch {}
      }
    }
  }, [sidebarStorageKey, permittedGroups, currentTab]);

  // When navigating to a different tab (e.g. via direct link, search, or shortcut),
  // ensure its group opens automatically without closing any other open groups, and save it.
  const prevTabRef = useRef<AdminTab>(currentTab);
  useEffect(() => {
    if (prevTabRef.current === currentTab) return;
    prevTabRef.current = currentTab;

    setOpenSections((prev) => {
      const ensured = ensureActiveSectionOpen(permittedGroups, currentTab, prev);
      if (!ensured.didAutoOpen) return prev;
      try {
        localStorage.setItem(sidebarStorageKey, JSON.stringify(ensured.openSections));
      } catch {}
      return ensured.openSections;
    });
  }, [currentTab, permittedGroups, sidebarStorageKey]);

  const toggleSection = (sectionKey: SidebarSectionKey) => {
    const scrollEl = navScrollRef.current;
    const prevScrollTop = scrollEl ? scrollEl.scrollTop : 0;

    setOpenSections((prev) => {
      const next = toggleOpenSection(prev, sectionKey);
      try {
        localStorage.setItem(sidebarStorageKey, JSON.stringify(next));
      } catch {}
      return next;
    });

    // Guard against any scroll jump while height animates
    if (scrollEl) {
      requestAnimationFrame(() => {
        if (navScrollRef.current && Math.abs(navScrollRef.current.scrollTop - prevScrollTop) > 1) {
          navScrollRef.current.scrollTop = prevScrollTop;
        }
      });
    }
  };

  const { isSearching, filteredGroups, matchCount } = useMemo(
    () => filterSidebarGroupsBySearch(permittedGroups, menuSearch),
    [permittedGroups, menuSearch]
  );

  const topLevelSettingsItem: NavItem = {
    ...ADMIN_SETTINGS_TAB_DEF,
    label: isBn ? ADMIN_SETTINGS_TAB_DEF.labelBn : ADMIN_SETTINGS_TAB_DEF.labelEn,
  };
  const canViewTopLevelSettings = resolveSettingsAreaPermissions(
    currentRole,
    staffPermissions
  ).canViewSettingsTab;
  const isSettingsActive = isSidebarItemActive(topLevelSettingsItem.id, currentTab);
  const settingsMatchesSearch =
    isSearching &&
    canViewTopLevelSettings &&
    doesSidebarItemMatchQuery(topLevelSettingsItem, menuSearch);
  const totalSearchMatches = matchCount + (settingsMatchesSearch ? 1 : 0);

  const handleSelectNavTab = (tabId: AdminTab) => {
    onSelectTab(tabId);
    onCloseMobile();
    if (menuSearch) {
      setMenuSearch('');
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const mainEl = document.querySelector('main');
    if (mainEl) mainEl.scrollTop = 0;
  };

  const getRoleBadge = (role: UserRole) => {
    switch (role) {
      case 'super_admin':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/40">{isBn ? 'সুপার অ্যাডমিন' : 'SUPER ADMIN'}</span>;
      case 'manager':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-sky-500/20 text-sky-300 border border-sky-500/40">{isBn ? 'ম্যানেজার' : 'MANAGER'}</span>;
      case 'moderator':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">{isBn ? 'মডারেটর' : 'MODERATOR'}</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-700 text-slate-300">{isBn ? 'স্টাফ' : 'USER'}</span>;
    }
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isMobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-xs lg:hidden animate-in fade-in duration-200"
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container: Fixed 3-zone column (Top fixed, Middle scrollable, Bottom pinned) */}
      <aside
        className={`fixed ${IS_TEST_ENV ? 'top-9 md:top-8 h-[calc(100dvh-2.25rem)] md:h-[calc(100dvh-2rem)]' : 'top-0 h-[100dvh]'} bottom-0 left-0 z-50 bg-slate-950 border-r border-slate-800 text-slate-300 flex flex-col overflow-hidden transition-[transform,width] duration-300 ease-in-out lg:translate-x-0 ${
          isMobileOpen
            ? 'translate-x-0 w-[280px] sm:w-80 max-w-[85vw] shadow-2xl'
            : '-translate-x-full lg:translate-x-0'
        } ${isCollapsed ? 'lg:w-20' : 'lg:w-64'}`}
      >
        {/* TOP ZONE (Fixed, never scrolls): Logo + Staff Profile + Menu Search */}
        <div className="shrink-0">
          {/* Logo & Brand Header with 3-line desktop toggle & mobile X close button */}
          <div
            className={`h-16 border-b border-slate-800 bg-slate-950/90 backdrop-blur-md transition-all duration-300 flex items-center ${
              isCollapsed
                ? 'lg:px-2 lg:justify-center px-4 justify-between'
                : 'px-4 justify-between'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isCollapsed && !isMobileOpen ? (
                <KenaXLogo size="sm" variant="emblem" theme="dark" className="w-8 h-8" />
              ) : (
                <>
                  <KenaXLogo size="sm" variant="horizontal" theme="dark" className="h-7" />
                  <EnvironmentBadge testId="admin-sidebar-env-badge" />
                </>
              )}
            </div>

            {/* Mobile Close 'X' Button */}
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 lg:hidden cursor-pointer transition-colors"
              title={isBn ? 'মেনু বন্ধ করুন' : 'Close menu'}
              aria-label={isBn ? 'মেনু বন্ধ করুন' : 'Close mobile menu'}
            >
              <X className="w-4 h-4" />
            </button>

            {/* Desktop 3-Line Collapse/Expand Button */}
            {onToggleCollapse && !isCollapsed && (
              <button
                type="button"
                onClick={onToggleCollapse}
                className="hidden lg:flex p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-sky-400 hover:text-white border border-slate-700/80 transition-all cursor-pointer items-center justify-center shadow-xs group shrink-0"
                title={isBn ? 'সাইডবার মেনু সংকুচিত করুন' : 'Collapse Sidebar'}
                aria-label={isBn ? 'সাইডবার মেনু সংকুচিত করুন' : 'Toggle sidebar collapse'}
              >
                <div className="flex flex-col gap-1 w-4 items-center justify-center">
                  <span className="w-4 h-0.5 bg-sky-400 group-hover:bg-white rounded-full transition-colors" />
                  <span className="w-4 h-0.5 bg-sky-400 group-hover:bg-white rounded-full transition-colors" />
                  <span className="w-4 h-0.5 bg-sky-400 group-hover:bg-white rounded-full transition-colors" />
                </div>
              </button>
            )}
          </div>

          {/* Staff Profile Card */}
          {!isCollapsed || isMobileOpen ? (
            <div className="px-3 pt-2.5 pb-2 space-y-2">
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800/90">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-sky-600 to-indigo-600 flex items-center justify-center font-bold text-white shadow-md text-xs shrink-0 ring-1 ring-white/10">
                    {currentStaff?.name ? currentStaff.name.charAt(0).toUpperCase() : 'A'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white truncate">
                      {currentStaff?.name || (isBn ? 'অ্যাডমিন' : 'Authorized Admin')}
                    </p>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      {getRoleBadge(currentRole)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Slim Menu Search Field (Directly under Profile Block) */}
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && menuSearch) {
                      e.preventDefault();
                      setMenuSearch('');
                    }
                  }}
                  placeholder={isBn ? 'মেনু খুঁজুন' : 'Search menu'}
                  aria-label={isBn ? 'মেনু খুঁজুন' : 'Search menu'}
                  className="w-full h-9 pl-8 pr-8 rounded-xl bg-slate-900/90 dark:bg-slate-900/90 border border-slate-800 dark:border-slate-800 text-xs text-slate-100 dark:text-slate-100 placeholder:text-slate-500 focus:border-sky-500/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 transition-colors"
                />
                {menuSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuSearch('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label={isBn ? 'খোঁজা মুছুন' : 'Clear search'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {isSearching && totalSearchMatches > 0 && (
                <p className="px-1 text-[11px] font-medium text-slate-400 tabular-nums">
                  {isBn
                    ? `${toBanglaDigits(totalSearchMatches)}টি মেনু পাওয়া গেছে`
                    : `${totalSearchMatches} matching ${totalSearchMatches === 1 ? 'item' : 'items'}`}
                </p>
              )}
            </div>
          ) : (
            <div
              className="my-2.5 mx-auto w-10 h-10 rounded-xl bg-gradient-to-tr from-sky-600 to-indigo-600 flex items-center justify-center font-bold text-white shadow-md text-xs shrink-0 cursor-pointer border border-slate-700"
              title={`${currentStaff?.name || (isBn ? 'অ্যাডমিন' : 'Admin')} (${currentRole})`}
            >
              {currentStaff?.name ? currentStaff.name.charAt(0).toUpperCase() : 'A'}
            </div>
          )}
        </div>

        {/* MIDDLE ZONE (Independently scrollable with thin subtle scrollbar & bottom breathing room) */}
        <nav
          ref={navScrollRef}
          aria-label="Admin navigation"
          className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden admin-sidebar-scroll ${
            isCollapsed && !isMobileOpen ? 'px-2' : 'px-3'
          } pt-1 pb-4 space-y-1`}
        >
          {isSearching && totalSearchMatches === 0 ? (
            <div className="py-10 px-3 text-center space-y-2">
              <p className="text-xs font-medium text-slate-400">{isBn ? 'কিছু পাওয়া যায়নি' : 'No matching menu item'}</p>
              <button
                type="button"
                onClick={() => setMenuSearch('')}
                className="text-[11px] font-semibold text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                {isBn ? 'খোঁজা মুছুন' : 'Clear search'}
              </button>
            </div>
          ) : isSearching && filteredGroups.length === 0 && settingsMatchesSearch ? (
            <div className="py-8 px-3 text-center space-y-1.5">
              <p className="text-xs font-medium text-slate-300">
                {isBn ? 'নিচে পিন করা «সেটিংস» দেখুন' : 'See pinned "Settings" below'}
              </p>
            </div>
          ) : (
            filteredGroups.map((group, groupIndex) => {
              const SectionIcon = group.icon;
              const renderCollapsedDesktop = isCollapsed && !isMobileOpen;
              const isSectionOpen = isSearching
                ? true
                : renderCollapsedDesktop
                  ? true
                  : openSections.includes(group.key);
              const hasActiveChild = group.visibleItems.some((it) =>
                isSidebarItemActive(it.id, currentTab)
              );

              const panelId = `admin-sidebar-section-${group.key}`;

              return (
                <div key={group.key} className="space-y-0.5">
                  {!renderCollapsedDesktop ? (
                    <button
                      type="button"
                      data-testid={`sidebar-group-toggle-${group.key}`}
                      onClick={() => {
                        if (!isSearching) {
                          toggleSection(group.key);
                        }
                      }}
                      aria-expanded={isSectionOpen}
                      aria-controls={panelId}
                      className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-wider transition-colors duration-150 touch-manipulation select-none group/sec focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 focus-visible:ring-offset-1 focus-visible:ring-offset-slate-950 ${
                        isSearching ? 'cursor-default' : 'cursor-pointer'
                      } ${
                        hasActiveChild
                          ? 'bg-sky-500/12 hover:bg-sky-500/20 text-sky-300'
                          : isSectionOpen
                            ? 'text-slate-200 hover:bg-slate-800/70'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0 flex-1 pointer-events-none">
                        <SectionIcon
                          className={`w-4 h-4 shrink-0 transition-colors ${
                            hasActiveChild
                              ? 'text-sky-400'
                              : isSectionOpen
                                ? 'text-slate-300'
                                : 'text-slate-500 group-hover/sec:text-slate-300'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="truncate whitespace-nowrap text-left">{group.title}</span>
                      </span>

                      {/* Visual indicator only (not a separate button); entire header row toggles */}
                      <ChevronRight
                        className={`w-4 h-4 shrink-0 pointer-events-none transition-transform duration-200 ease-out motion-reduce:transition-none ${
                          isSectionOpen ? 'rotate-90' : 'rotate-0'
                        } ${
                          hasActiveChild
                            ? 'text-sky-400'
                            : 'text-slate-500 group-hover/sec:text-slate-300'
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    groupIndex > 0 && <div className="h-px bg-slate-800/80 my-2 mx-1" />
                  )}

                  {/* Smooth height + fade collapsible section body (220ms ease-out, zero layout jump) */}
                  {renderCollapsedDesktop ? (
                    <div className="space-y-0.5">
                      {group.visibleItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = isSidebarItemActive(item.id, currentTab);

                        return (
                          <div key={item.id} className="relative group/navitem">
                            <button
                              type="button"
                              onClick={() => handleSelectNavTab(item.id)}
                              className={`w-full flex items-center justify-center p-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
                                isActive
                                  ? 'bg-sky-600 text-white font-semibold shadow-md ring-1 ring-sky-400/50'
                                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
                              }`}
                              aria-label={item.label}
                            >
                              <Icon
                                className={`w-5 h-5 shrink-0 transition-colors ${
                                  isActive
                                    ? 'text-white'
                                    : 'text-slate-400 group-hover/navitem:text-slate-200'
                                }`}
                              />
                              {item.id === 'orders' && item.badge && (
                                <span
                                  data-testid="sidebar-orders-count-badge-collapsed"
                                  className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center tabular-nums ring-2 ring-slate-950"
                                >
                                  {item.badge}
                                </span>
                              )}
                            </button>

                            {/* Floating tooltip on hover */}
                            <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2.5 px-2.5 py-1 bg-slate-900 text-white text-[11px] font-semibold rounded-lg shadow-xl border border-slate-700 whitespace-nowrap opacity-0 pointer-events-none group-hover/navitem:opacity-100 transition-opacity z-50">
                              {item.label}
                              {item.id === 'orders' && item.badge && (
                                <span className="ml-1.5 text-[9px] px-1.5 py-0.5 bg-amber-500 text-white rounded-full font-bold tabular-nums">
                                  {item.badge}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div
                      id={panelId}
                      aria-hidden={!isSectionOpen}
                      className={`grid transition-[grid-template-rows,opacity] duration-[220ms] ease-out motion-reduce:transition-none ${
                        isSectionOpen
                          ? 'grid-rows-[1fr] opacity-100'
                          : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="pt-0.5 pb-1.5 pl-2 space-y-0.5">
                          {group.visibleItems.map((item) => {
                            const Icon = item.icon;
                            const isActive = isSidebarItemActive(item.id, currentTab);

                            return (
                              <button
                                key={item.id}
                                type="button"
                                tabIndex={isSectionOpen ? 0 : -1}
                                onClick={() => handleSelectNavTab(item.id)}
                                className={`w-full min-h-[38px] flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
                                  isActive
                                    ? 'bg-sky-600 text-white font-semibold shadow-xs'
                                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <Icon
                                    className={`w-4 h-4 shrink-0 transition-colors ${
                                      isActive
                                        ? 'text-white'
                                        : 'text-slate-400 group-hover:text-slate-200'
                                    }`}
                                  />
                                  <span className="truncate whitespace-nowrap">{item.label}</span>
                                </div>
                                {item.id === 'orders' && item.badge && (
                                  <span
                                    data-testid="sidebar-orders-count-badge"
                                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ml-1.5 tabular-nums ${
                                      item.badgeColor || 'bg-amber-500 text-white'
                                    }`}
                                  >
                                    {item.badge}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </nav>

        {/* BOTTOM ZONE (Pinned, NEVER scrolls): সেটিংস + Store/Logout Actions */}
        <div
          className={`shrink-0 border-t border-slate-800/90 bg-slate-950 px-2.5 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] space-y-2 ${
            isCollapsed && !isMobileOpen ? 'flex flex-col items-center' : ''
          }`}
        >
          {/* Pinned সেটিংস (Settings) — Always visible at bottom on desktop, short screens, and 360px mobile drawer */}
          {canViewTopLevelSettings && (
            <div className="w-full">
              {isCollapsed && !isMobileOpen ? (
                <div className="relative group/navitem">
                  <button
                    type="button"
                    onClick={() => handleSelectNavTab(topLevelSettingsItem.id)}
                    className={`w-full min-h-[42px] flex items-center justify-center p-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
                      isSettingsActive
                        ? 'bg-sky-600 text-white font-semibold shadow-md ring-1 ring-sky-400/50'
                        : 'text-slate-300 hover:text-white hover:bg-slate-900'
                    }`}
                    aria-label={topLevelSettingsItem.label}
                  >
                    <Settings
                      className={`w-5 h-5 shrink-0 transition-colors ${
                        isSettingsActive
                          ? 'text-white'
                          : 'text-slate-400 group-hover/navitem:text-slate-200'
                      }`}
                    />
                  </button>
                  <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2.5 px-2.5 py-1 bg-slate-900 text-white text-[11px] font-semibold rounded-lg shadow-xl border border-slate-700 whitespace-nowrap opacity-0 pointer-events-none group-hover/navitem:opacity-100 transition-opacity z-50">
                    {topLevelSettingsItem.label}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSelectNavTab(topLevelSettingsItem.id)}
                  className={`w-full min-h-[44px] flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 focus-visible:ring-offset-1 focus-visible:ring-offset-slate-950 ${
                    isSettingsActive
                      ? 'bg-sky-600 text-white shadow-xs'
                      : settingsMatchesSearch
                        ? 'bg-sky-500/15 text-sky-300 hover:bg-sky-500/20'
                        : 'text-slate-200 hover:text-white hover:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <Settings
                      className={`w-4 h-4 shrink-0 transition-colors ${
                        isSettingsActive
                          ? 'text-white'
                          : settingsMatchesSearch
                            ? 'text-sky-400'
                            : 'text-slate-400 group-hover:text-slate-200'
                      }`}
                    />
                    <span className="truncate whitespace-nowrap">{topLevelSettingsItem.label}</span>
                  </div>
                </button>
              )}
            </div>
          )}

          {/* Store & Sign Out Footer Controls */}
          {!isCollapsed || isMobileOpen ? (
            <div className="flex items-center gap-2 pt-1 border-t border-slate-800/60">
              <button
                type="button"
                onClick={onNavigateToStore}
                className="flex-1 min-h-[38px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white text-xs font-medium transition-colors cursor-pointer border border-slate-800"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{isBn ? 'লাইভ স্টোর' : 'Live Store'}</span>
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="min-h-[38px] flex items-center justify-center p-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 hover:text-red-300 transition-colors cursor-pointer border border-red-500/20 shrink-0"
                title={isBn ? 'লগ আউট' : 'Sign Out'}
                aria-label={isBn ? 'লগ আউট' : 'Sign Out'}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 w-full pt-1 border-t border-slate-800/60">
              <button
                type="button"
                onClick={onNavigateToStore}
                className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer border border-slate-800"
                title={isBn ? 'লাইভ স্টোর দেখুন' : 'View Live Store'}
                aria-label={isBn ? 'লাইভ স্টোর দেখুন' : 'View Live Store'}
              >
                <ExternalLink className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="p-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 hover:text-red-300 transition-colors cursor-pointer border border-red-500/20"
                title={isBn ? 'লগ আউট' : 'Sign Out'}
                aria-label={isBn ? 'লগ আউট' : 'Sign Out'}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
