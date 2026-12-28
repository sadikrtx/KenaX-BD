import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Heart,
  LayoutDashboard,
  LogOut,
  Search,
  ShoppingBag,
  User,
  X,
} from 'lucide-react';
import { KenaXLogo } from '../../KenaXLogo';
import type {
  Category,
  CustomerRecord,
  Product,
  SiteSettings,
  StaffUser,
  StorefrontTemplateConfig,
} from '../../../types';
import { IS_TEST_ENV } from '../../../lib/appEnv.ts';
import {
  filterSoftvallyProducts,
  formatSoftvallyBdt,
  getSoftvallyAnnouncementText,
  getSoftvallyProductImage,
  getSoftvallyProductTitle,
  getSoftvallyVisibleCategories,
} from './softvallyHelpers';

interface SoftvallyHeaderProps {
  cartCount: number;
  wishlistCount: number;
  currentView: string;
  currentCustomer?: CustomerRecord | null;
  currentStaff?: StaffUser | null;
  customLogoUrl?: string;
  siteName?: string;
  siteSettings?: SiteSettings;
  templateConfig?: StorefrontTemplateConfig;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  products: Product[];
  categories: Category[];
  onNavigate: (view: string) => void;
  onOpenCart: () => void;
  onOpenWishlist: () => void;
  onOpenCustomerAuth: (tab?: 'login' | 'register') => void;
  onCustomerLogout?: () => void;
  onStaffLogout?: () => void;
  onOpenProductDetail: (product: Product) => void;
  onSelectCategory: (cat: string, sub?: string, subSub?: string) => void;
}

export const SoftvallyHeader: React.FC<SoftvallyHeaderProps> = ({
  cartCount,
  wishlistCount,
  currentCustomer,
  currentStaff,
  customLogoUrl,
  siteName,
  siteSettings,
  templateConfig,
  searchQuery,
  setSearchQuery,
  products,
  categories,
  onNavigate,
  onOpenCart,
  onOpenWishlist,
  onOpenCustomerAuth,
  onCustomerLogout,
  onStaffLogout,
  onOpenProductDetail,
  onSelectCategory,
}) => {
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const mobileSearchWrapRef = useRef<HTMLDivElement>(null);
  const accountWrapRef = useRef<HTMLDivElement>(null);

  const showAnnouncementBar = templateConfig?.announcement?.enabled ?? true;
  const announcementText =
    (templateConfig?.announcement?.text || '').trim() ||
    getSoftvallyAnnouncementText(siteSettings);

  const cleanProducts = useMemo(() => filterSoftvallyProducts(products), [products]);
  const navCategories = useMemo(
    () => getSoftvallyVisibleCategories(categories, cleanProducts).slice(0, 5),
    [categories, cleanProducts]
  );

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktopSearch = searchWrapRef.current?.contains(target);
      const inMobileSearch = mobileSearchWrapRef.current?.contains(target);
      if (!inDesktopSearch && !inMobileSearch) {
        setIsSearchFocused(false);
      }
      if (accountWrapRef.current && !accountWrapRef.current.contains(target)) {
        setIsAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const searchSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { products: [] as Product[], categories: [] as Category[] };
    const matchedProducts = cleanProducts
      .filter((p) => {
        const hay = `${p.name || ''} ${p.banglaName || ''} ${p.category || ''} ${p.sku || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 6);
    const matchedCategories = categories
      .filter((c) => {
        if (c.hidden) return false;
        const hay = `${c.name || ''} ${c.banglaName || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 3);
    return { products: matchedProducts, categories: matchedCategories };
  }, [searchQuery, cleanProducts, categories]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSearchFocused(false);
    onNavigate('shop');
  };

  const renderSearchBar = (compact: boolean) => (
    <form onSubmit={handleSearchSubmit} className="relative w-full">
      <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#8D717D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        type="search"
        value={searchQuery}
        onFocus={() => setIsSearchFocused(true)}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder="পণ্য খুঁজুন..."
        aria-label="পণ্য খুঁজুন"
        className={`w-full rounded-full bg-[#F6F1F3] border border-[#EDE0E5] text-[#2E1E26] placeholder:text-[#8D717D] pl-9 pr-8 focus:outline-none focus:bg-white focus:border-[var(--sv-accent,#BE3E6D)] transition-colors ${
          compact ? 'h-9 text-[13px]' : 'h-9 text-[13px]'
        }`}
      />
      {searchQuery && (
        <button
          type="button"
          onClick={() => setSearchQuery('')}
          aria-label="সার্চ মুছুন"
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#8D717D] hover:text-[var(--sv-accent,#BE3E6D)] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {isSearchFocused && searchQuery.trim().length > 0 && (
        <div className="absolute right-0 left-0 sm:left-auto sm:w-80 top-full mt-2 bg-white rounded-2xl border border-[#F1E2E7] shadow-[0_14px_34px_-12px_rgba(122,40,72,0.22)] overflow-hidden z-50">
          {searchSuggestions.categories.length > 0 && (
            <div className="p-2 border-b border-[#F5E8ED] flex flex-wrap gap-1.5">
              {searchSuggestions.categories.map((cat) => (
                <button
                  key={cat.id || cat.name}
                  type="button"
                  onClick={() => {
                    onSelectCategory(cat.name, 'All', 'All');
                    onNavigate('shop');
                    setIsSearchFocused(false);
                  }}
                  className="px-2.5 py-1 rounded-full bg-[#FFF3F7] text-[var(--sv-accent,#BE3E6D)] text-xs font-semibold hover:bg-[#FDE6EE] cursor-pointer"
                >
                  {cat.banglaName || cat.name}
                </button>
              ))}
            </div>
          )}

          {searchSuggestions.products.length > 0 ? (
            <div className="max-h-72 overflow-y-auto divide-y divide-[#F8EEF1]">
              {searchSuggestions.products.map((prod) => {
                const img = getSoftvallyProductImage(prod);
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => {
                      onOpenProductDetail(prod);
                      setIsSearchFocused(false);
                    }}
                    className="w-full px-3 py-2.5 flex items-center gap-3 text-left hover:bg-[#FFF7F9] transition-colors cursor-pointer"
                  >
                    <div className="w-10 h-10 rounded-lg bg-[#FAF2F5] overflow-hidden shrink-0">
                      {img && (
                        <img
                          src={img}
                          alt={getSoftvallyProductTitle(prod)}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold text-[#2E1E26] truncate">
                        {getSoftvallyProductTitle(prod)}
                      </p>
                      <p className="text-xs font-bold text-[var(--sv-accent,#BE3E6D)] tabular-nums">
                        {formatSoftvallyBdt(prod.price)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="px-4 py-3 text-xs text-[#7F6470]">কোনো পণ্য পাওয়া যায়নি।</p>
          )}
        </div>
      )}
    </form>
  );

  return (
    <header
      data-testid="softvally-header"
      className={`sticky ${IS_TEST_ENV ? 'top-9 md:top-8' : 'top-0'} z-40 w-full`}
    >
      {/* Slim rose COD announcement bar */}
      {showAnnouncementBar && announcementText && (
        <div
          data-testid="softvally-announcement-bar"
          className="w-full bg-[var(--sv-announcement-bg,#BE3E6D)] text-white text-[11px] sm:text-xs font-medium py-1.5 px-3 text-center leading-tight"
        >
          <p className="max-w-[1440px] mx-auto truncate">{announcementText}</p>
        </div>
      )}

      {/* Main sticky header: logo left, category nav + Sale centered, compact search pill + icons right */}
      <div className="bg-[var(--sv-header-bg,#FFFBFD)]/95 backdrop-blur-md border-b border-[#F1E2E7]">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-2 lg:gap-4 h-14 sm:h-16">
            {/* Existing KenaX Logo left (never generated) */}
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label={siteName || 'KenaX BD'}
              className="shrink-0 flex items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent,#BE3E6D)] rounded-lg"
            >
              <KenaXLogo
                size="sm"
                theme="light"
                customLogoUrl={customLogoUrl || siteSettings?.customLogo}
                siteName={siteName || siteSettings?.siteName}
              />
            </button>

            {/* Centre category navigation links + Sale link in rose */}
            <nav
              aria-label="প্রধান ক্যাটাগরি"
              className="hidden lg:flex items-center justify-center gap-5 xl:gap-6 min-w-0"
            >
              {navCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    onSelectCategory(cat.name, 'All', 'All');
                    onNavigate('shop');
                  }}
                  className="text-[13px] font-semibold text-[#2E1E26] hover:text-[var(--sv-accent,#BE3E6D)] whitespace-nowrap transition-colors cursor-pointer"
                >
                  {cat.displayName}
                </button>
              ))}
              <button
                type="button"
                data-testid="softvally-nav-sale"
                onClick={() => {
                  onSelectCategory('All', 'All', 'All');
                  onNavigate('shop');
                }}
                className="text-[13px] font-bold text-[var(--sv-accent,#BE3E6D)] hover:text-[var(--sv-accent-hover,#A3315B)] whitespace-nowrap transition-colors cursor-pointer"
              >
                অফার
              </button>
            </nav>

            {/* Right: compact search pill + wishlist + cart with badge + account */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <div ref={searchWrapRef} className="hidden md:block w-48 lg:w-52 xl:w-60 mr-1">
                {renderSearchBar(false)}
              </div>

              <button
                type="button"
                data-testid="softvally-header-wishlist"
                onClick={onOpenWishlist}
                aria-label="উইশলিস্ট"
                className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-[#3D2530] hover:bg-[#FFF0F5] hover:text-[var(--sv-accent,#BE3E6D)] transition-colors cursor-pointer"
              >
                <Heart className="w-[18px] h-[18px] sm:w-5 sm:h-5" strokeWidth={1.8} />
                {wishlistCount > 0 && (
                  <span className="absolute top-1 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--sv-accent,#BE3E6D)] text-white text-[9px] font-bold leading-none flex items-center justify-center tabular-nums">
                    {wishlistCount > 99 ? '99+' : wishlistCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                data-testid="softvally-header-cart"
                onClick={onOpenCart}
                aria-label="কার্ট"
                className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-[#3D2530] hover:bg-[#FFF0F5] hover:text-[var(--sv-accent,#BE3E6D)] transition-colors cursor-pointer"
              >
                <ShoppingBag className="w-[18px] h-[18px] sm:w-5 sm:h-5" strokeWidth={1.8} />
                <span
                  data-testid="softvally-header-cart-badge"
                  className={`absolute top-1 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full text-[9px] font-bold leading-none flex items-center justify-center tabular-nums ${
                    cartCount > 0
                      ? 'bg-[var(--sv-accent,#BE3E6D)] text-white'
                      : 'bg-[#F3E1E7] text-[var(--sv-accent,#BE3E6D)]'
                  }`}
                >
                  {cartCount > 99 ? '99+' : cartCount}
                </span>
              </button>

              <div ref={accountWrapRef} className="relative">
                <button
                  type="button"
                  data-testid="softvally-header-account"
                  onClick={() => {
                    if (currentCustomer || currentStaff) {
                      setIsAccountOpen((prev) => !prev);
                    } else {
                      onOpenCustomerAuth('login');
                    }
                  }}
                  aria-label="অ্যাকাউন্ট"
                  className="h-9 sm:h-10 min-w-[36px] sm:min-w-[40px] px-1.5 sm:px-2 rounded-full flex items-center justify-center gap-1.5 text-[#3D2530] hover:bg-[#FFF0F5] hover:text-[var(--sv-accent,#BE3E6D)] transition-colors cursor-pointer"
                >
                  <User className="w-[18px] h-[18px] sm:w-5 sm:h-5" strokeWidth={1.8} />
                  {(currentStaff || currentCustomer) && (
                    <span className="hidden xl:inline text-xs font-semibold max-w-[76px] truncate">
                      {currentStaff
                        ? currentStaff.name.split(' ')[0]
                        : currentCustomer?.name?.split(' ')[0]}
                    </span>
                  )}
                </button>

                {isAccountOpen && (currentCustomer || currentStaff) && (
                  <div className="absolute right-0 top-full mt-2 w-48 bg-white rounded-2xl border border-[#F1E2E7] shadow-lg py-1.5 z-50">
                    {currentStaff && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsAccountOpen(false);
                          onNavigate('admin-dashboard');
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[#2E1E26] hover:bg-[#FFF5F8] flex items-center gap-2 cursor-pointer"
                      >
                        <LayoutDashboard className="w-4 h-4 text-[var(--sv-accent,#BE3E6D)]" />
                        অ্যাডমিন প্যানেল
                      </button>
                    )}
                    {currentCustomer && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsAccountOpen(false);
                          onNavigate('customer-dashboard');
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[#2E1E26] hover:bg-[#FFF5F8] flex items-center gap-2 cursor-pointer"
                      >
                        <User className="w-4 h-4 text-[var(--sv-accent,#BE3E6D)]" />
                        আমার অ্যাকাউন্ট
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setIsAccountOpen(false);
                        if (currentStaff && onStaffLogout) onStaffLogout();
                        else if (onCustomerLogout) onCustomerLogout();
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[#9F1239] hover:bg-[#FFF5F8] flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      লগআউট
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Mobile compact search bar */}
          <div ref={mobileSearchWrapRef} className="md:hidden pb-2.5">
            {renderSearchBar(true)}
          </div>
        </div>
      </div>
    </header>
  );
};
