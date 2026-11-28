import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Clock,
  Package,
  Search,
  ShoppingCart,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { CustomerRecord, Order, Product, StaffUser, UserRole } from '../../types';
import type { AdminTab } from './AdminSidebar';
import { useLanguage } from '../../context/LanguageContext';
import { subscribeToRoleDefinitionRegistry, hasPermission } from '../../lib/permissions';
import {
  fetchGatedTabs,
  INTEGRATIONS_UPDATED_EVENT,
  type GatedTabsSnapshot,
} from '../../lib/integrationsApiClient';
import { AI_BRAINS_UPDATED_EVENT } from '../../lib/chatBotApiClient';
import { GMAIL_CONNECTION_UPDATED_EVENT } from '../../lib/emailService';
import { useHistoryModal } from '../../utils/navigationHistory';
import {
  getPermittedSearchableTabs,
  type SearchableAdminTab,
} from '../../utils/adminTabCatalog';
import { resolveCustomerIdentities } from './customers/customerIdentityEngine';
import {
  STAGE_META,
  normalizeCanonicalStage,
  toBanglaDigits,
} from '../../utils/orderStatusMachine';
import {
  clearRecentSearchItems,
  executeAdminGlobalSearch,
  filterValidRecentItems,
  getRecommendedAdminTabs,
  loadRecentSearchItems,
  recordRecentSearchItem,
  removeRecentSearchItem,
  type GlobalSearchCustomerHit,
  type GlobalSearchOrderHit,
  type GlobalSearchProductHit,
  type GlobalSearchRecentItem,
  type GlobalSearchTabHit,
} from '../../utils/adminGlobalSearch';

interface AdminGlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  orders: Order[];
  products: Product[];
  customers: CustomerRecord[];
  onSelectTab: (tab: AdminTab) => void;
  onOpenOrder: (order: Order) => void;
  onOpenProduct: (product: Product) => void;
  onOpenCustomer: (customerKey: string) => void;
}

type SelectablePaletteEntry =
  | { key: string; type: 'recommended-tab'; tab: SearchableAdminTab }
  | { key: string; type: 'recent'; recent: GlobalSearchRecentItem }
  | { key: string; type: 'tab'; hit: GlobalSearchTabHit }
  | { key: string; type: 'order'; hit: GlobalSearchOrderHit }
  | { key: string; type: 'product'; hit: GlobalSearchProductHit }
  | { key: string; type: 'customer'; hit: GlobalSearchCustomerHit };

const ProductSearchThumb: React.FC<{ src: string; alt: string }> = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/60 flex items-center justify-center shrink-0">
        <Package className="w-4 h-4" strokeWidth={1.9} />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-9 h-9 rounded-xl object-cover bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shrink-0"
    />
  );
};

export const AdminGlobalSearchModal: React.FC<AdminGlobalSearchModalProps> = ({
  isOpen,
  onClose,
  currentRole,
  currentStaff,
  orders,
  products,
  customers,
  onSelectTab,
  onOpenOrder,
  onOpenProduct,
  onOpenCustomer,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const staffPermissions = currentStaff?.permissions || [];

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [recentRevision, setRecentRevision] = useState(0);
  const [, setRoleConfigTick] = useState(0);
  const [gatedTabs, setGatedTabs] = useState<GatedTabsSnapshot['gatedTabs']>({
    chatBot: true,
    whatsapp: true,
    telegram: true,
    sms: true,
    gmail: true,
  });

  const inputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<Map<number, HTMLElement>>(new Map());

  useHistoryModal(isOpen, onClose, 'admin-global-search');

  useEffect(() => {
    return subscribeToRoleDefinitionRegistry(() => {
      setRoleConfigTick((n) => n + 1);
    });
  }, []);

  useEffect(() => {
    let active = true;
    const syncGates = async () => {
      try {
        const res = await fetchGatedTabs();
        if (active && res?.ok && res.gatedTabs) {
          setGatedTabs(res.gatedTabs);
        }
      } catch {}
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

  // Reset query & autofocus input whenever opened
  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    setActiveIndex(0);
    const frameId = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frameId);
  }, [isOpen]);

  // Permitted tabs (uses exact same catalog & permission rules as AdminSidebar)
  const permittedTabs = useMemo(
    () => getPermittedSearchableTabs(currentRole, staffPermissions, gatedTabs, isBn),
    [currentRole, staffPermissions, gatedTabs, isBn]
  );

  const permittedTabById = useMemo(() => {
    const map = new Map<AdminTab, SearchableAdminTab>();
    for (const tab of permittedTabs) {
      map.set(tab.id, tab);
    }
    return map;
  }, [permittedTabs]);

  const canViewCustomers = hasPermission(currentRole, staffPermissions, 'customers.view');

  // Resolve customer identities ONLY while modal is open and staff has customers.view
  const resolvedCustomers = useMemo(() => {
    if (!isOpen || !canViewCustomers) return [];
    return resolveCustomerIdentities(customers, orders);
  }, [isOpen, canViewCustomers, customers, orders]);

  // Per-user Recent & Recommended lists (strictly scoped by signed-in user & filtered by live RBAC)
  const validRecentItems = useMemo(() => {
    if (!isOpen) return [];
    const raw = loadRecentSearchItems(currentStaff, currentRole);
    return filterValidRecentItems(raw, {
      permittedTabs,
      currentRole,
      staffPermissions,
      orders,
      products,
      resolvedCustomers,
    });
  }, [
    isOpen,
    recentRevision,
    currentStaff,
    currentRole,
    staffPermissions,
    permittedTabs,
    orders,
    products,
    resolvedCustomers,
  ]);

  const recommendedTabs = useMemo(() => {
    if (!isOpen) return [];
    return getRecommendedAdminTabs({
      permittedTabs,
      currentStaff,
      currentRole,
      limit: 6,
    });
  }, [isOpen, recentRevision, permittedTabs, currentStaff, currentRole]);

  // Live grouped search results
  const isSearching = query.trim().length > 0;
  const searchResults = useMemo(() => {
    if (!isOpen || !isSearching) {
      return { tabs: [], orders: [], products: [], customers: [], totalCount: 0 };
    }
    return executeAdminGlobalSearch({
      query,
      permittedTabs,
      orders,
      products,
      resolvedCustomers,
      currentRole,
      staffPermissions,
      maxPerGroup: 8,
    });
  }, [
    isOpen,
    isSearching,
    query,
    permittedTabs,
    orders,
    products,
    resolvedCustomers,
    currentRole,
    staffPermissions,
  ]);

  // Flat navigable list for ArrowUp / ArrowDown / Enter keyboard control
  const flatEntries = useMemo<SelectablePaletteEntry[]>(() => {
    if (!isOpen) return [];
    if (!isSearching) {
      return [
        ...recommendedTabs.map(
          (tab): SelectablePaletteEntry => ({
            key: `rec-tab:${tab.id}`,
            type: 'recommended-tab',
            tab,
          })
        ),
        ...validRecentItems.map(
          (recent): SelectablePaletteEntry => ({
            key: `recent:${recent.key}`,
            type: 'recent',
            recent,
          })
        ),
      ];
    }
    return [
      ...searchResults.tabs.map(
        (hit): SelectablePaletteEntry => ({
          key: `tab:${hit.tab.id}`,
          type: 'tab',
          hit,
        })
      ),
      ...searchResults.orders.map(
        (hit): SelectablePaletteEntry => ({
          key: `order:${hit.order.id}`,
          type: 'order',
          hit,
        })
      ),
      ...searchResults.products.map(
        (hit): SelectablePaletteEntry => ({
          key: `product:${hit.product.id}`,
          type: 'product',
          hit,
        })
      ),
      ...searchResults.customers.map(
        (hit): SelectablePaletteEntry => ({
          key: `customer:${hit.identity.identityKey}`,
          type: 'customer',
          hit,
        })
      ),
    ];
  }, [isOpen, isSearching, recommendedTabs, validRecentItems, searchResults]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, isOpen]);

  useEffect(() => {
    if (flatEntries.length > 0 && activeIndex >= flatEntries.length) {
      setActiveIndex(0);
    }
  }, [flatEntries.length, activeIndex]);

  useEffect(() => {
    const el = rowRefs.current.get(activeIndex);
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  const formatMoney = (amount: number): string => {
    const formatted = Math.round(amount).toLocaleString('en-IN');
    return `৳${isBn ? toBanglaDigits(formatted) : formatted}`;
  };

  const formatDigitsForDisplay = (val: string): string => {
    return isBn ? toBanglaDigits(val) : val;
  };

  const handleOpenTab = useCallback(
    (tab: SearchableAdminTab) => {
      recordRecentSearchItem(
        {
          key: `tab:${tab.id}`,
          kind: 'tab',
          targetId: tab.id,
          titleBn: tab.labelBn,
          titleEn: tab.labelEn,
          subtitleBn: tab.sectionTitleBn,
          subtitleEn: tab.sectionTitleEn,
        },
        currentStaff,
        currentRole
      );
      setRecentRevision((n) => n + 1);
      onClose();
      onSelectTab(tab.id);
    },
    [currentStaff, currentRole, onClose, onSelectTab]
  );

  const handleOpenOrder = useCallback(
    (hit: GlobalSearchOrderHit) => {
      recordRecentSearchItem(
        {
          key: `order:${hit.order.id}`,
          kind: 'order',
          targetId: hit.order.id,
          titleBn: `#${hit.orderNumber} · ${hit.customerName}`,
          titleEn: `#${hit.orderNumber} · ${hit.customerName}`,
          subtitleBn: hit.phone || undefined,
          subtitleEn: hit.phone || undefined,
        },
        currentStaff,
        currentRole
      );
      setRecentRevision((n) => n + 1);
      onClose();
      onOpenOrder(hit.order);
    },
    [currentStaff, currentRole, onClose, onOpenOrder]
  );

  const handleOpenProduct = useCallback(
    (hit: GlobalSearchProductHit) => {
      recordRecentSearchItem(
        {
          key: `product:${hit.product.id}`,
          kind: 'product',
          targetId: hit.product.id,
          titleBn: hit.nameBn,
          titleEn: hit.nameEn,
          subtitleBn: hit.sku ? `SKU: ${hit.sku}` : undefined,
          subtitleEn: hit.sku ? `SKU: ${hit.sku}` : undefined,
        },
        currentStaff,
        currentRole
      );
      setRecentRevision((n) => n + 1);
      onClose();
      onOpenProduct(hit.product);
    },
    [currentStaff, currentRole, onClose, onOpenProduct]
  );

  const handleOpenCustomer = useCallback(
    (hit: GlobalSearchCustomerHit) => {
      recordRecentSearchItem(
        {
          key: `customer:${hit.identity.identityKey}`,
          kind: 'customer',
          targetId: hit.identity.identityKey,
          titleBn: hit.displayName,
          titleEn: hit.displayName,
          subtitleBn: hit.phone || undefined,
          subtitleEn: hit.phone || undefined,
        },
        currentStaff,
        currentRole
      );
      setRecentRevision((n) => n + 1);
      onClose();
      onOpenCustomer(hit.identity.identityKey);
    },
    [currentStaff, currentRole, onClose, onOpenCustomer]
  );

  const handleOpenRecent = useCallback(
    (item: GlobalSearchRecentItem) => {
      if (item.kind === 'tab') {
        const tab = permittedTabById.get(item.targetId as AdminTab);
        if (tab) handleOpenTab(tab);
        return;
      }
      if (item.kind === 'order') {
        const ord = orders.find((o) => o.id === item.targetId);
        if (ord) {
          recordRecentSearchItem(item, currentStaff, currentRole);
          setRecentRevision((n) => n + 1);
          onClose();
          onOpenOrder(ord);
        }
        return;
      }
      if (item.kind === 'product') {
        const prod = products.find((p) => p.id === item.targetId);
        if (prod) {
          recordRecentSearchItem(item, currentStaff, currentRole);
          setRecentRevision((n) => n + 1);
          onClose();
          onOpenProduct(prod);
        }
        return;
      }
      if (item.kind === 'customer') {
        const cust = resolvedCustomers.find((c) => c.identityKey === item.targetId);
        if (cust) {
          recordRecentSearchItem(item, currentStaff, currentRole);
          setRecentRevision((n) => n + 1);
          onClose();
          onOpenCustomer(cust.identityKey);
        }
      }
    },
    [
      permittedTabById,
      handleOpenTab,
      orders,
      products,
      resolvedCustomers,
      currentStaff,
      currentRole,
      onClose,
      onOpenOrder,
      onOpenProduct,
      onOpenCustomer,
    ]
  );

  const activateEntry = useCallback(
    (entry: SelectablePaletteEntry | undefined) => {
      if (!entry) return;
      if (entry.type === 'recommended-tab') handleOpenTab(entry.tab);
      else if (entry.type === 'recent') handleOpenRecent(entry.recent);
      else if (entry.type === 'tab') handleOpenTab(entry.hit.tab);
      else if (entry.type === 'order') handleOpenOrder(entry.hit);
      else if (entry.type === 'product') handleOpenProduct(entry.hit);
      else if (entry.type === 'customer') handleOpenCustomer(entry.hit);
    },
    [
      handleOpenTab,
      handleOpenRecent,
      handleOpenOrder,
      handleOpenProduct,
      handleOpenCustomer,
    ]
  );

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (flatEntries.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatEntries.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatEntries.length) % flatEntries.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      activateEntry(flatEntries[activeIndex] || flatEntries[0]);
    }
  };

  if (!isOpen) return null;

  // Assign deterministic flat indexes matching flatEntries order
  let runningIdx = 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? 'গ্লোবাল সার্চ' : 'Global Search'}
      data-testid="admin-global-search-modal"
      className="fixed inset-0 z-50 flex items-stretch sm:items-start sm:justify-center sm:pt-[8vh] sm:px-4 bg-slate-950/55 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full h-[100dvh] sm:h-auto sm:max-w-2xl sm:max-h-[78vh] sm:rounded-2xl bg-white dark:bg-slate-900 border-0 sm:border sm:border-slate-200 dark:sm:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Search Input Header */}
        <div className="flex items-center gap-2 px-3 sm:px-4 h-16 sm:h-14 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          {/* Mobile Back Control */}
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close search'}
            data-testid="global-search-mobile-back"
            className="sm:hidden min-h-[44px] min-w-[44px] rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={1.9} />
          </button>

          {/* Desktop Leading Search Icon */}
          <span className="hidden sm:flex w-8 h-8 rounded-lg items-center justify-center text-[#0F766E] dark:text-teal-400 shrink-0">
            <Search className="w-5 h-5" strokeWidth={1.9} />
          </span>

          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            autoFocus
            data-testid="global-search-input"
            placeholder={
              isBn
                ? 'ট্যাব, অর্ডার, প্রোডাক্ট বা কাস্টমার খুঁজুন...'
                : 'Search tabs, orders, products, or customers...'
            }
            aria-label={
              isBn
                ? 'ট্যাব, অর্ডার, প্রোডাক্ট বা কাস্টমার খুঁজুন'
                : 'Search tabs, orders, products, or customers'
            }
            className="flex-1 min-w-0 h-11 bg-transparent text-sm sm:text-base font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />

          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label={isBn ? 'লেখা মুছুন' : 'Clear search text'}
              className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl text-slate-400 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            >
              <X className="w-4 h-4" strokeWidth={1.9} />
            </button>
          )}

          {/* Desktop Close / Esc button */}
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white cursor-pointer shrink-0 transition-colors"
          >
            <span>Esc</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-3 space-y-5">
          {!isSearching ? (
            <>
              {/* RECOMMENDED (সাজেস্টেড) */}
              {recommendedTabs.length > 0 && (
                <section aria-label={isBn ? 'সাজেস্টেড' : 'Recommended'} className="space-y-2">
                  <h2 className="px-1 text-xs font-bold tracking-wide text-slate-500 dark:text-slate-400">
                    {isBn ? 'সাজেস্টেড' : 'Recommended'}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {recommendedTabs.map((tab) => {
                      const idx = runningIdx++;
                      const isHighlighted = activeIndex === idx;
                      const Icon = tab.icon;
                      return (
                        <button
                          key={tab.id}
                          ref={(el) => {
                            if (el) rowRefs.current.set(idx, el);
                            else rowRefs.current.delete(idx);
                          }}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => handleOpenTab(tab)}
                          className={`w-full min-h-[48px] px-2.5 py-2 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                            isHighlighted
                              ? 'bg-teal-50/90 dark:bg-teal-950/60 text-slate-900 dark:text-white ring-1 ring-[#0F766E]/35 dark:ring-teal-500/40'
                              : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          <span
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition-colors ${
                              isHighlighted
                                ? 'bg-[#0F766E] text-white border-[#0F766E] dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                                : 'bg-teal-50 dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 border-teal-200/70 dark:border-teal-800/60'
                            }`}
                          >
                            <Icon className="w-4 h-4" strokeWidth={1.9} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold truncate">
                              {isBn ? tab.labelBn : tab.labelEn}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {isBn ? tab.sectionTitleBn : tab.sectionTitleEn}
                            </p>
                          </div>
                          <ChevronRight
                            className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0"
                            strokeWidth={1.9}
                          />
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* RECENT (সাম্প্রতিক) */}
              {validRecentItems.length > 0 && (
                <section aria-label={isBn ? 'সাম্প্রতিক' : 'Recent'} className="space-y-1.5">
                  <div className="px-1 flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold tracking-wide text-slate-500 dark:text-slate-400">
                      {isBn ? 'সাম্প্রতিক' : 'Recent'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        clearRecentSearchItems(currentStaff, currentRole);
                        setRecentRevision((n) => n + 1);
                      }}
                      className="inline-flex items-center gap-1 min-h-[36px] px-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.9} />
                      <span>{isBn ? 'সব মুছুন' : 'Clear all'}</span>
                    </button>
                  </div>

                  <div className="space-y-1">
                    {validRecentItems.map((recent) => {
                      const idx = runningIdx++;
                      const isHighlighted = activeIndex === idx;
                      const matchedTab =
                        recent.kind === 'tab'
                          ? permittedTabById.get(recent.targetId as AdminTab)
                          : undefined;
                      const matchedProduct =
                        recent.kind === 'product'
                          ? products.find((p) => p.id === recent.targetId)
                          : undefined;
                      const IconComponent =
                        recent.kind === 'tab' && matchedTab
                          ? matchedTab.icon
                          : recent.kind === 'order'
                            ? ShoppingCart
                            : recent.kind === 'customer'
                              ? User
                              : Clock;

                      const kindLabel =
                        recent.kind === 'tab'
                          ? isBn
                            ? 'ট্যাব'
                            : 'Tab'
                          : recent.kind === 'order'
                            ? isBn
                              ? 'অর্ডার'
                              : 'Order'
                            : recent.kind === 'product'
                              ? isBn
                                ? 'প্রোডাক্ট'
                                : 'Product'
                              : isBn
                                ? 'কাস্টমার'
                                : 'Customer';

                      const titleText = isBn ? recent.titleBn : recent.titleEn;
                      const subtitleText = isBn ? recent.subtitleBn : recent.subtitleEn;

                      return (
                        <div
                          key={recent.key}
                          ref={(el) => {
                            if (el) rowRefs.current.set(idx, el);
                            else rowRefs.current.delete(idx);
                          }}
                          onMouseEnter={() => setActiveIndex(idx)}
                          className={`group rounded-xl flex items-center gap-2 pr-1 transition-colors ${
                            isHighlighted
                              ? 'bg-teal-50/90 dark:bg-teal-950/60 ring-1 ring-[#0F766E]/35 dark:ring-teal-500/40'
                              : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenRecent(recent)}
                            className="flex-1 min-w-0 min-h-[48px] px-2.5 py-2 flex items-center gap-3 text-left cursor-pointer"
                          >
                            {recent.kind === 'product' && matchedProduct ? (
                              <ProductSearchThumb
                                src={matchedProduct.images?.[0] || ''}
                                alt={titleText}
                              />
                            ) : (
                              <span
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                                  isHighlighted
                                    ? 'bg-[#0F766E] text-white border-[#0F766E] dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200/70 dark:border-slate-700/70'
                                }`}
                              >
                                <IconComponent className="w-4 h-4" strokeWidth={1.9} />
                              </span>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {titleText}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1.5">
                                <span>{kindLabel}</span>
                                {subtitleText && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="truncate font-mono tabular-nums">
                                      {recent.kind === 'order' || recent.kind === 'customer'
                                        ? formatDigitsForDisplay(subtitleText)
                                        : subtitleText}
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeRecentSearchItem(recent.key, currentStaff, currentRole);
                              setRecentRevision((n) => n + 1);
                            }}
                            aria-label={
                              isBn
                                ? `${titleText} সাম্প্রতিক থেকে সরান`
                                : `Remove ${titleText} from recent`
                            }
                            className="min-h-[40px] min-w-[40px] rounded-lg text-slate-400 hover:text-rose-600 dark:text-slate-500 dark:hover:text-rose-400 hover:bg-white/80 dark:hover:bg-slate-900 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                          >
                            <X className="w-4 h-4" strokeWidth={1.9} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          ) : searchResults.totalCount === 0 ? (
            /* Clean Empty State */
            <div
              data-testid="global-search-empty"
              className="py-14 px-4 text-center flex flex-col items-center justify-center gap-3"
            >
              <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center border border-slate-200 dark:border-slate-700">
                <Search className="w-5 h-5" strokeWidth={1.9} />
              </div>
              <div className="space-y-1 max-w-sm">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {isBn ? 'কিছু পাওয়া যায়নি' : 'No results found'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isBn
                    ? 'অন্য ট্যাবের নাম, অর্ডার আইডি, SKU বা ফোন নম্বর লিখে আবার চেষ্টা করুন।'
                    : 'Try another tab name, order ID, product SKU, or customer phone number.'}
                </p>
              </div>
            </div>
          ) : (
            /* Grouped Results in Exact Required Order: Tabs -> Orders -> Products -> Customers */
            <div className="space-y-4">
              {/* 1. ট্যাব / পেজ */}
              {searchResults.tabs.length > 0 && (
                <section aria-label={isBn ? 'ট্যাব / পেজ' : 'Tabs / Pages'} className="space-y-1.5">
                  <div className="px-1 flex items-center justify-between">
                    <h2 className="text-xs font-bold tracking-wide text-slate-500 dark:text-slate-400">
                      {isBn ? 'ট্যাব / পেজ' : 'Tabs / Pages'}
                    </h2>
                    <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                      {formatDigitsForDisplay(String(searchResults.tabs.length))}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {searchResults.tabs.map((hit) => {
                      const idx = runningIdx++;
                      const isHighlighted = activeIndex === idx;
                      const Icon = hit.tab.icon;
                      return (
                        <button
                          key={hit.tab.id}
                          ref={(el) => {
                            if (el) rowRefs.current.set(idx, el);
                            else rowRefs.current.delete(idx);
                          }}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => handleOpenTab(hit.tab)}
                          className={`w-full min-h-[50px] px-2.5 py-2 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                            isHighlighted
                              ? 'bg-teal-50/90 dark:bg-teal-950/60 ring-1 ring-[#0F766E]/35 dark:ring-teal-500/40'
                              : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <span
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition-colors ${
                              isHighlighted
                                ? 'bg-[#0F766E] text-white border-[#0F766E] dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                                : 'bg-teal-50 dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 border-teal-200/70 dark:border-teal-800/60'
                            }`}
                          >
                            <Icon className="w-4 h-4" strokeWidth={1.9} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {isBn ? hit.tab.labelBn : hit.tab.labelEn}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {isBn ? hit.tab.sectionTitleBn : hit.tab.sectionTitleEn}
                            </p>
                          </div>
                          <ChevronRight
                            className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0"
                            strokeWidth={1.9}
                          />
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 2. অর্ডার */}
              {searchResults.orders.length > 0 && (
                <section aria-label={isBn ? 'অর্ডার' : 'Orders'} className="space-y-1.5">
                  <div className="px-1 flex items-center justify-between">
                    <h2 className="text-xs font-bold tracking-wide text-slate-500 dark:text-slate-400">
                      {isBn ? 'অর্ডার' : 'Orders'}
                    </h2>
                    <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                      {formatDigitsForDisplay(String(searchResults.orders.length))}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {searchResults.orders.map((hit) => {
                      const idx = runningIdx++;
                      const isHighlighted = activeIndex === idx;
                      const canonicalStage = normalizeCanonicalStage(hit.status);
                      const stageMeta = STAGE_META[canonicalStage] || STAGE_META.Pending;

                      return (
                        <button
                          key={hit.order.id}
                          ref={(el) => {
                            if (el) rowRefs.current.set(idx, el);
                            else rowRefs.current.delete(idx);
                          }}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => handleOpenOrder(hit)}
                          className={`w-full min-h-[52px] px-2.5 py-2 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                            isHighlighted
                              ? 'bg-teal-50/90 dark:bg-teal-950/60 ring-1 ring-[#0F766E]/35 dark:ring-teal-500/40'
                              : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <span
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                              isHighlighted
                                ? 'bg-[#0F766E] text-white border-[#0F766E] dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200/70 dark:border-amber-800/60'
                            }`}
                          >
                            <ShoppingCart className="w-4 h-4" strokeWidth={1.9} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate flex items-center gap-1.5">
                              <span className="font-mono tabular-nums">
                                #{formatDigitsForDisplay(hit.orderNumber)}
                              </span>
                              <span aria-hidden="true" className="text-slate-400">
                                ·
                              </span>
                              <span className="truncate">{hit.customerName}</span>
                            </p>
                            {hit.phone && (
                              <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                                {formatDigitsForDisplay(hit.phone)}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                              {formatMoney(hit.totalAmount)}
                            </span>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${stageMeta.badgeClass} dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700`}
                            >
                              {isBn ? stageMeta.labelBn : stageMeta.labelEn}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 3. প্রোডাক্ট */}
              {searchResults.products.length > 0 && (
                <section aria-label={isBn ? 'প্রোডাক্ট' : 'Products'} className="space-y-1.5">
                  <div className="px-1 flex items-center justify-between">
                    <h2 className="text-xs font-bold tracking-wide text-slate-500 dark:text-slate-400">
                      {isBn ? 'প্রোডাক্ট' : 'Products'}
                    </h2>
                    <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                      {formatDigitsForDisplay(String(searchResults.products.length))}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {searchResults.products.map((hit) => {
                      const idx = runningIdx++;
                      const isHighlighted = activeIndex === idx;
                      const prodTitle = isBn ? hit.nameBn : hit.nameEn;

                      return (
                        <button
                          key={hit.product.id}
                          ref={(el) => {
                            if (el) rowRefs.current.set(idx, el);
                            else rowRefs.current.delete(idx);
                          }}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => handleOpenProduct(hit)}
                          className={`w-full min-h-[52px] px-2.5 py-2 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                            isHighlighted
                              ? 'bg-teal-50/90 dark:bg-teal-950/60 ring-1 ring-[#0F766E]/35 dark:ring-teal-500/40'
                              : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <ProductSearchThumb src={hit.thumbnail} alt={prodTitle} />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {prodTitle}
                            </p>
                            {hit.sku && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
                                SKU: {hit.sku}
                              </p>
                            )}
                          </div>
                          <span className="text-xs sm:text-sm font-bold text-[#0F766E] dark:text-teal-400 tabular-nums shrink-0">
                            {formatMoney(hit.price)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 4. কাস্টমার */}
              {searchResults.customers.length > 0 && (
                <section aria-label={isBn ? 'কাস্টমার' : 'Customers'} className="space-y-1.5">
                  <div className="px-1 flex items-center justify-between">
                    <h2 className="text-xs font-bold tracking-wide text-slate-500 dark:text-slate-400">
                      {isBn ? 'কাস্টমার' : 'Customers'}
                    </h2>
                    <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                      {formatDigitsForDisplay(String(searchResults.customers.length))}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {searchResults.customers.map((hit) => {
                      const idx = runningIdx++;
                      const isHighlighted = activeIndex === idx;
                      const ordersText = isBn
                        ? `${toBanglaDigits(hit.totalOrders)}টি অর্ডার`
                        : `${hit.totalOrders} ${hit.totalOrders === 1 ? 'order' : 'orders'}`;

                      return (
                        <button
                          key={hit.identity.identityKey}
                          ref={(el) => {
                            if (el) rowRefs.current.set(idx, el);
                            else rowRefs.current.delete(idx);
                          }}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => handleOpenCustomer(hit)}
                          className={`w-full min-h-[52px] px-2.5 py-2 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                            isHighlighted
                              ? 'bg-teal-50/90 dark:bg-teal-950/60 ring-1 ring-[#0F766E]/35 dark:ring-teal-500/40'
                              : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <span
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                              isHighlighted
                                ? 'bg-[#0F766E] text-white border-[#0F766E] dark:bg-teal-500 dark:text-slate-950 dark:border-teal-500'
                                : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200/70 dark:border-sky-800/60'
                            }`}
                          >
                            <User className="w-4 h-4" strokeWidth={1.9} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {hit.displayName}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1.5">
                              {hit.phone && (
                                <span className="font-mono tabular-nums">
                                  {formatDigitsForDisplay(hit.phone)}
                                </span>
                              )}
                              {hit.phone && <span aria-hidden="true">·</span>}
                              <span className="tabular-nums">{ordersText}</span>
                            </p>
                          </div>
                          <span className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                            {formatMoney(hit.netSpend)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>

        {/* Desktop Keyboard Shortcut Footer */}
        <div className="hidden sm:flex items-center justify-between px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
          <div className="flex items-center gap-4">
            <span>{isBn ? '↑↓ নির্বাচন করুন' : '↑↓ Navigate'}</span>
            <span>{isBn ? 'Enter খুলুন' : 'Enter Open'}</span>
            <span>{isBn ? 'Esc বন্ধ করুন' : 'Esc Close'}</span>
          </div>
          <span>{isBn ? 'Ctrl / ⌘ + K' : 'Ctrl / ⌘ + K'}</span>
        </div>
      </div>
    </div>
  );
};
