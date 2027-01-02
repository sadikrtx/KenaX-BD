import React, { useState, useEffect, useMemo } from 'react';
import {
  Settings,
  LogOut,
  ExternalLink,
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
  filterPermittedGroups,
  isSidebarItemActive,
} from '../../utils/adminSidebarNav';
import {
  ADMIN_SETTINGS_TAB_DEF,
  buildSidebarNavGroups,
  type BuiltSidebarNavGroup,
  type BuiltSidebarNavItem,
} from '../../utils/adminTabCatalog';
import { resolveSettingsAreaPermissions } from '../../utils/settingsRelocation';
import { IS_TEST_ENV } from '../../lib/appEnv.ts';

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
  | 'chat-bot-management'
  | 'telegram-bot'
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
  'chat-bot-management',
  'telegram-bot',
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
  chatUnreadCount?: number;
  lowStockCount: number;
  liveCartsCount?: number;
  liveWishlistsCount?: number;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  customLogoUrl?: string;
  siteName?: string;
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
  chatUnreadCount = 0,
  lowStockCount,
  liveCartsCount = 0,
  liveWishlistsCount = 0,
  isMobileOpen,
  onCloseMobile,
  isCollapsed = false,
  customLogoUrl,
  siteName,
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
          chatUnreadCount,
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
      chatUnreadCount,
      liveCartsCount,
      liveWishlistsCount,
      lowStockCount,
      gatedTabs,
      unreadSmsCount,
    ]
  );

  // Permission filtering ALWAYS runs first — every permitted tab reachable exactly once
  const permittedGroups = useMemo(
    () => filterPermittedGroups(navGroups, currentRole, staffPermissions),
    [navGroups, currentRole, staffPermissions]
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

  const handleSelectNavTab = (tabId: AdminTab) => {
    onSelectTab(tabId);
    onCloseMobile();
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const mainEl = document.querySelector('main');
    if (mainEl) mainEl.scrollTop = 0;
  };

  const renderCollapsedDesktop = isCollapsed && !isMobileOpen;

  return (
    <>
      {/* Mobile Drawer Backdrop */}
      {isMobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-[1px] lg:hidden transition-opacity duration-200"
          aria-hidden="true"
        />
      )}

      {/* Fixed Full-Height Light Airy Sidebar (~250px expanded / ~72px collapsed rail) */}
      <aside
        data-testid="admin-sidebar"
        aria-label={isBn ? 'অ্যাডমিন সাইডবার' : 'Admin Sidebar'}
        className={`fixed ${
          IS_TEST_ENV
            ? 'top-9 md:top-8 h-[calc(100dvh-2.25rem)] md:h-[calc(100dvh-2rem)]'
            : 'top-0 h-[100dvh]'
        } bottom-0 left-0 z-50 bg-gradient-to-b from-white to-[#F8FAFC] dark:from-slate-950 dark:to-slate-900 border-r border-[#E5EAF1] dark:border-slate-800 text-[#334155] dark:text-slate-300 flex flex-col overflow-hidden transition-[transform,width] duration-200 ease-out lg:translate-x-0 ${
          isMobileOpen
            ? 'translate-x-0 w-[264px] max-w-[85vw] shadow-[0_18px_42px_-12px_rgba(15,23,42,0.22)]'
            : '-translate-x-full lg:translate-x-0'
        } ${isCollapsed ? 'lg:w-[72px]' : 'lg:w-[250px]'}`}
      >
        {/* Top Brand Row (aligns 1:1 with compact 56px AdminHeader) — NO TEST badge here (lives in header only) */}
        <div
          className={`shrink-0 h-14 border-b border-[#E5EAF1] dark:border-slate-800 flex items-center ${
            renderCollapsedDesktop ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelectNavTab('overview')}
            aria-label={siteName || 'KenaX BD'}
            className="flex items-center min-w-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B23A55]/40 rounded-lg"
          >
            {renderCollapsedDesktop ? (
              <KenaXLogo
                size="sm"
                variant="emblem"
                theme="light"
                customLogoUrl={customLogoUrl}
                siteName={siteName}
                className="w-8 h-8"
              />
            ) : (
              <KenaXLogo
                size="sm"
                variant="horizontal"
                theme="light"
                customLogoUrl={customLogoUrl}
                siteName={siteName}
                className="h-7"
              />
            )}
          </button>

          {/* Mobile Close 'X' Button */}
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-white lg:hidden cursor-pointer transition-colors"
            title={isBn ? 'মেনু বন্ধ করুন' : 'Close menu'}
            aria-label={isBn ? 'মেনু বন্ধ করুন' : 'Close mobile menu'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Independently Scrollable Airy Nav List — whitespace separation, NO divider lines, NO arrows */}
        <nav
          aria-label="Admin navigation"
          className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden admin-sidebar-scroll ${
            renderCollapsedDesktop ? 'px-2 py-3 space-y-1' : 'px-3 pt-1 pb-5'
          }`}
        >
          {permittedGroups.map((group, groupIndex) => (
            <div
              key={group.key}
              className={
                renderCollapsedDesktop
                  ? 'space-y-1'
                  : groupIndex === 0
                    ? 'pt-2.5'
                    : 'pt-5'
              }
            >
              {/* Tiny uppercase letter-spaced slate group label (~10.5px, #7C8DA6) */}
              {!renderCollapsedDesktop && (
                <p
                  data-testid={`sidebar-group-label-${group.key}`}
                  className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#7C8DA6] dark:text-slate-500 select-none"
                >
                  {group.titleEn}
                </p>
              )}

              <div className="space-y-0.5">
                {group.visibleItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = isSidebarItemActive(item.id, currentTab);
                  const showBadge =
                    (item.id === 'orders' || item.id === 'chat-bot') && Boolean(item.badge);

                  if (renderCollapsedDesktop) {
                    return (
                      <div key={item.id} className="relative group/navitem flex justify-center">
                        <button
                          type="button"
                          onClick={() => handleSelectNavTab(item.id)}
                          aria-label={item.label}
                          className={`relative w-10 h-10 rounded-[10px] flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B23A55]/40 ${
                            isActive
                              ? 'bg-[#FFF1F4] dark:bg-[#B23A55]/20 text-[#B23A55] dark:text-[#F48AA4]'
                              : 'text-[#64748B] dark:text-slate-400 hover:bg-[#F1F5F9] dark:hover:bg-slate-800 hover:text-[#334155] dark:hover:text-slate-100'
                          }`}
                        >
                          <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={isActive ? 2 : 1.65} />
                          {showBadge && (
                            <span
                              data-testid={
                                item.id === 'orders'
                                  ? 'sidebar-orders-count-badge-collapsed'
                                  : `sidebar-${item.id}-count-badge-collapsed`
                              }
                              className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#B23A55] text-white text-[9px] font-semibold flex items-center justify-center tabular-nums ring-2 ring-white dark:ring-slate-950"
                            >
                              {item.badge}
                            </span>
                          )}
                        </button>

                        {/* Hover tooltip */}
                        <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2.5 px-2.5 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-lg shadow-lg whitespace-nowrap opacity-0 pointer-events-none group-hover/navitem:opacity-100 transition-opacity z-50 flex items-center gap-1.5">
                          <span>{item.label}</span>
                          {showBadge && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#B23A55] text-white text-[10px] font-semibold leading-none tabular-nums">
                              {item.badge}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectNavTab(item.id)}
                      className={`relative w-full h-[38px] px-3 rounded-[9px] flex items-center justify-between transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B23A55]/35 ${
                        isActive
                          ? 'bg-[#FFF1F4] dark:bg-[#B23A55]/20 text-[#B23A55] dark:text-[#F48AA4] font-semibold'
                          : 'text-[#334155] dark:text-slate-300 font-normal hover:bg-[#F3F6FA] dark:hover:bg-slate-800/70 hover:text-[#1E293B] dark:hover:text-white'
                      }`}
                    >
                      {/* 3px rose left accent bar on active row */}
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#B23A55]"
                        />
                      )}

                      <span className="flex items-center gap-[11px] min-w-0 flex-1">
                        <Icon
                          className={`w-[18px] h-[18px] shrink-0 transition-colors ${
                            isActive
                              ? 'text-[#B23A55] dark:text-[#F48AA4]'
                              : 'text-[#64748B] dark:text-slate-400 group-hover:text-[#334155] dark:group-hover:text-slate-200'
                          }`}
                          strokeWidth={isActive ? 2 : 1.65}
                        />
                        <span className="text-[14px] leading-none truncate whitespace-nowrap">
                          {item.label}
                        </span>
                      </span>

                      {showBadge && (
                        <span
                          data-testid={
                            item.id === 'orders'
                              ? 'sidebar-orders-count-badge'
                              : `sidebar-${item.id}-count-badge`
                          }
                          className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#B23A55] text-white text-[11px] font-semibold leading-none flex items-center justify-center shrink-0 ml-2 tabular-nums"
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Pinned Bottom Zone: Settings (pinned favourite) + View Store + Sign Out */}
        <div
          className={`shrink-0 border-t border-[#E5EAF1] dark:border-slate-800 bg-[#F8FAFC]/90 dark:bg-slate-950/90 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2 ${
            renderCollapsedDesktop ? 'px-2 flex flex-col items-center gap-1' : 'px-3 space-y-1'
          }`}
        >
          {canViewTopLevelSettings &&
            (renderCollapsedDesktop ? (
              <div className="relative group/navitem flex justify-center w-full">
                <button
                  type="button"
                  onClick={() => handleSelectNavTab(topLevelSettingsItem.id)}
                  aria-label={topLevelSettingsItem.label}
                  className={`w-10 h-10 rounded-[10px] flex items-center justify-center transition-colors cursor-pointer ${
                    isSettingsActive
                      ? 'bg-[#FFF1F4] dark:bg-[#B23A55]/20 text-[#B23A55] dark:text-[#F48AA4]'
                      : 'text-[#64748B] dark:text-slate-400 hover:bg-[#F1F5F9] dark:hover:bg-slate-800 hover:text-[#334155]'
                  }`}
                >
                  <Settings className="w-[18px] h-[18px]" strokeWidth={isSettingsActive ? 2 : 1.65} />
                </button>
                <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2.5 px-2.5 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-lg shadow-lg whitespace-nowrap opacity-0 pointer-events-none group-hover/navitem:opacity-100 transition-opacity z-50">
                  {topLevelSettingsItem.label}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => handleSelectNavTab(topLevelSettingsItem.id)}
                className={`relative w-full h-[38px] px-3 rounded-[9px] flex items-center gap-[11px] transition-colors cursor-pointer group ${
                  isSettingsActive
                    ? 'bg-[#FFF1F4] dark:bg-[#B23A55]/20 text-[#B23A55] dark:text-[#F48AA4] font-semibold'
                    : 'text-[#334155] dark:text-slate-300 font-normal hover:bg-[#EEF2F7] dark:hover:bg-slate-800/70'
                }`}
              >
                {isSettingsActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#B23A55]"
                  />
                )}
                <Settings
                  className={`w-[18px] h-[18px] shrink-0 ${
                    isSettingsActive ? 'text-[#B23A55] dark:text-[#F48AA4]' : 'text-[#64748B] dark:text-slate-400'
                  }`}
                  strokeWidth={isSettingsActive ? 2 : 1.65}
                />
                <span className="text-[14px] leading-none truncate">{topLevelSettingsItem.label}</span>
              </button>
            ))}

          {renderCollapsedDesktop ? (
            <>
              <button
                type="button"
                data-testid="sidebar-view-store-btn"
                onClick={onNavigateToStore}
                title={isBn ? 'স্টোর দেখুন' : 'View Store'}
                aria-label={isBn ? 'স্টোর দেখুন' : 'View Store'}
                className="w-10 h-10 rounded-[10px] flex items-center justify-center text-[#64748B] dark:text-slate-400 hover:bg-[#F1F5F9] dark:hover:bg-slate-800 hover:text-[#334155] cursor-pointer transition-colors"
              >
                <ExternalLink className="w-[18px] h-[18px]" strokeWidth={1.65} />
              </button>
              <button
                type="button"
                onClick={onLogout}
                title={isBn ? 'লগ আউট' : 'Sign Out'}
                aria-label={isBn ? 'লগ আউট' : 'Sign Out'}
                className="w-10 h-10 rounded-[10px] flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
              >
                <LogOut className="w-[18px] h-[18px]" strokeWidth={1.65} />
              </button>
            </>
          ) : (
            <div className="flex items-center gap-1 pt-0.5">
              <button
                type="button"
                data-testid="sidebar-view-store-btn"
                onClick={onNavigateToStore}
                className="flex-1 h-[36px] px-3 rounded-[9px] flex items-center gap-2.5 text-[13px] font-medium text-[#475569] dark:text-slate-300 hover:bg-[#EEF2F7] dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
              >
                <ExternalLink className="w-[16px] h-[16px] text-[#64748B] shrink-0" strokeWidth={1.65} />
                <span className="truncate">{isBn ? 'স্টোর দেখুন' : 'View Store'}</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                title={isBn ? 'লগ আউট' : 'Sign Out'}
                aria-label={isBn ? 'লগ আউট' : 'Sign Out'}
                className="w-9 h-9 rounded-[9px] flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-[17px] h-[17px]" strokeWidth={1.65} />
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
