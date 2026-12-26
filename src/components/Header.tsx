import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Search,
  Heart,
  ShoppingCart,
  ShoppingBag,
  User,
  Menu,
  X,
  ChevronDown,
  ChevronRight,
  Truck,
  ShieldCheck,
  PhoneCall,
  LayoutDashboard,
  LogOut,
  MapPin,
  Layers,
  LogIn,
  UserPlus,
  RotateCcw,
  Globe,
} from 'lucide-react';
import { KenaXLogo } from './KenaXLogo';
import { SmartSearchBar } from './SmartSearchBar';
import { UserRole, CustomerRecord, StaffUser, Category, SubCategoryItem, Product, WebsiteSettings } from '../types';
import { getVisibleStorefrontCategories } from '../utils/categoryTaxonomy';
import { getEffectiveNavItems } from '../data/defaultNavItems';
import { useLanguage } from '../context/LanguageContext';
import {
  computeProductDiscountPercent,
  countProductsForCategory,
  getStoreContactInfo,
} from '../utils/storefrontHelpers';
import {
  formatHeaderCartBadgeCount,
  getNavItemBadgeDisplay,
  isNavItemActive,
  normalizeHeaderStyle,
} from '../utils/heroAndNavHelpers';
import {
  evaluateAnnouncementBar,
  evaluateStoreOpenStatus,
} from '../utils/storeProfileEngine';
import { useHistoryModal } from '../utils/navigationHistory';
import { resolvePageBlocks } from '../utils/storePageBuilder';
import { IS_TEST_ENV } from '../lib/appEnv.ts';

interface HeaderProps {
  cartCount: number;
  wishlistCount: number;
  currentRole: UserRole;
  currentView: string;
  currentCustomer?: CustomerRecord | null;
  onOpenCustomerAuth?: (tab?: 'login' | 'register') => void;
  onCustomerLogout?: () => void;
  currentStaff?: StaffUser | null;
  onStaffLogout?: () => void;
  onNavigate: (view: string) => void;
  onOpenCart: () => void;
  onOpenWishlist: () => void;
  onOpenAIAssistant: () => void;
  onRoleChange: (role: UserRole) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  selectedCategory: string;
  onSelectCategory: (cat: string, subcategory?: string, subSubcategory?: string) => void;
  categories: Category[];
  products?: Product[];
  onOpenProductDetail?: (product: Product) => void;
  onAddToCart?: (product: Product, quantity: number) => void;
  onBuyNow?: (product: Product, quantity: number) => void;
  customLogoUrl?: string;
  siteName?: string;
  siteSettings?: WebsiteSettings;
}

export const Header: React.FC<HeaderProps> = ({
  cartCount,
  wishlistCount,
  currentRole,
  currentView,
  currentCustomer,
  onOpenCustomerAuth,
  onCustomerLogout,
  currentStaff,
  onStaffLogout,
  onNavigate,
  onOpenCart,
  onOpenWishlist,
  searchQuery,
  setSearchQuery,
  selectedCategory,
  onSelectCategory,
  categories,
  products = [],
  onOpenProductDetail,
  onAddToCart,
  onBuyNow,
  customLogoUrl,
  siteName,
  siteSettings,
}) => {
  const { language, toggleLanguage, t } = useLanguage();
  const contactInfo = getStoreContactInfo(siteSettings);

  const mobileBottomNavActions = useMemo(() => {
    const blocks = resolvePageBlocks('mobileNav', siteSettings).filter((b) => b.enabled !== false);
    return new Set(blocks.map((b) => b.mobileNavAction || 'shop'));
  }, [siteSettings]);
  const hasBottomNavSearch = mobileBottomNavActions.has('search');
  const hasBottomNavCart = mobileBottomNavActions.has('cart');
  const hasBottomNavAccount = mobileBottomNavActions.has('account');

  const getLocalizedNavLabel = (label: string) => {
    const trimmed = (label || '').trim();
    const l = trimmed.toLowerCase();

    if (language === 'bn') {
      if (l === 'home' || trimmed === 'হোম') return 'হোম';
      if (l === 'shop' || trimmed === 'শপ') return 'শপ';
      if (l === 'all products' || trimmed === 'সব পণ্য' || trimmed === 'সকল পণ্য') return 'সব পণ্য';
      if (l === 'flash sale' || trimmed === 'ফ্ল্যাশ সেল') return 'ফ্ল্যাশ সেল';
      if (l === 'hot deals' || l === 'deals' || l === 'hot deal' || l === 'hot' || trimmed === 'হট ডিল') return 'হট ডিল';
      if (l === 'new arrivals' || l === 'new arrival' || l === 'new collection' || trimmed === 'নতুন কালেকশন') return 'নতুন কালেকশন';
      if (l === 'trending' || trimmed === 'ট্রেন্ডিং') return 'ট্রেন্ডিং';
      if (l === 'best sell' || l === 'best sellers' || l === 'best seller' || l === 'best sales' || trimmed === 'সেরা বিক্রি' || trimmed === 'বেস্ট সেলার') return 'বেস্ট সেলার';
      if (l === 'track order' || l === 'track' || trimmed === 'অর্ডার ট্র্যাক' || trimmed === 'অর্ডার ট্র্যাক করুন') return 'অর্ডার ট্র্যাক';
      if (l === 'contact' || l === 'contact us' || trimmed === 'যোগাযোগ') return 'যোগাযোগ';
      if (l === 'about' || l === 'about us' || trimmed === 'আমাদের সম্পর্কে') return 'আমাদের সম্পর্কে';
      return trimmed;
    } else {
      if (trimmed === 'হোম' || l === 'home') return 'Home';
      if (trimmed === 'শপ' || l === 'shop') return 'Shop';
      if (trimmed === 'সব পণ্য' || trimmed === 'সকল পণ্য' || l === 'all products') return 'All Products';
      if (trimmed === 'ফ্ল্যাশ সেল' || l === 'flash sale') return 'Flash Sale';
      if (trimmed === 'হট ডিল' || l === 'hot deals' || l === 'deals' || l === 'hot deal' || l === 'hot') return 'Hot Deals';
      if (trimmed === 'নতুন কালেকশন' || l === 'new arrivals' || l === 'new arrival' || l === 'new collection') return 'New Arrivals';
      if (trimmed === 'ট্রেন্ডিং' || l === 'trending') return 'Trending';
      if (trimmed === 'সেরা বিক্রি' || trimmed === 'বেস্ট সেলার' || l === 'best sell' || l === 'best sellers' || l === 'best seller') return 'Best Sellers';
      if (trimmed === 'অর্ডার ট্র্যাক' || trimmed === 'অর্ডার ট্র্যাক করুন' || l === 'track order' || l === 'track') return 'Track Order';
      if (trimmed === 'যোগাযোগ' || l === 'contact' || l === 'contact us') return 'Contact';
      if (trimmed === 'আমাদের সম্পর্কে' || l === 'about' || l === 'about us') return 'About Us';
      return trimmed;
    }
  };

  const getLocalizedBadgeText = (badge: { type: string; textBn: string }) => {
    if (language === 'bn') return badge.textBn;
    if (badge.type === 'hot' || badge.textBn === 'হট') return 'Hot';
    if (badge.type === 'new' || badge.textBn === 'নতুন') return 'New';
    if (badge.textBn === 'ছাড়' || badge.textBn === 'অফার') return 'Sale';
    return badge.textBn;
  };

  const [isCategoryMenuOpen, setIsCategoryMenuOpen] = useState(false);
  const [isAccountDropdownOpen, setIsAccountDropdownOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isStyle2SearchOpen, setIsStyle2SearchOpen] = useState(false);
  const [isClassicMobileSearchOpen, setIsClassicMobileSearchOpen] = useState(false);

  useHistoryModal(isMobileMenuOpen, () => setIsMobileMenuOpen(false), 'header-mobile-menu');
  useHistoryModal(isStyle2SearchOpen, () => setIsStyle2SearchOpen(false), 'header-style2-search');
  useHistoryModal(isClassicMobileSearchOpen, () => setIsClassicMobileSearchOpen(false), 'header-classic-mobile-search');
  const [isHeaderScrolled, setIsHeaderScrolled] = useState(false);
  const [mobileActiveTab, setMobileActiveTab] = useState<'categories' | 'menu'>('menu');
  const [hoveredCatId, setHoveredCatId] = useState<string | null>(null);
  const [mobileExpandedCatIds, setMobileExpandedCatIds] = useState<Record<string, boolean>>({});
  const [mobileExpandedSubKeys, setMobileExpandedSubKeys] = useState<Record<string, boolean>>({});
  const [isOfferDismissed, setIsOfferDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('kenax_top_offer_dismissed') === '1';
    } catch {
      return false;
    }
  });

  const categoryMenuRef = useRef<HTMLDivElement>(null);
  const accountDropdownRef = useRef<HTMLDivElement>(null);
  const categoryHoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const accountHoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const categoryHoverOpenedAtRef = useRef<number>(0);
  const accountHoverOpenedAtRef = useRef<number>(0);

  // Close desktop dropdowns & mobile search whenever route/view changes
  useEffect(() => {
    setIsCategoryMenuOpen(false);
    setIsAccountDropdownOpen(false);
    setIsClassicMobileSearchOpen(false);
  }, [currentView]);

  // Pick ONE real discounted product for the slim dismissible top offer bar (computed strictly from price vs originalPrice)
  const featuredDiscountOffer = useMemo(() => {
    if (!products || products.length === 0) return null;
    let best: { product: Product; discountPercent: number } | null = null;
    for (const p of products) {
      if (!p || p.status === 'draft' || p.status === 'archived') continue;
      const pct = computeProductDiscountPercent(p.price, p.originalPrice);
      if (pct > 0 && (!best || pct > best.discountPercent)) {
        best = { product: p, discountPercent: pct };
      }
    }
    return best;
  }, [products]);

  // Part 2 §9 & Addendum S2: Single Source of Truth — render exact visible items in exact saved order
  const navItems = useMemo(() => {
    return getEffectiveNavItems(siteSettings?.navigationItems).filter(
      (item) => item.enabled !== false
    );
  }, [siteSettings?.navigationItems]);

  const displayedCategories = useMemo(() => {
    const hideEmpty = Boolean(siteSettings?.hideEmptyCategoriesInStorefront);
    if (hideEmpty && (!products || products.length === 0)) return [];
    const list = getVisibleStorefrontCategories(categories, products, hideEmpty);
    return hideEmpty
      ? list.filter((c) => countProductsForCategory(products, c.name) > 0)
      : list;
  }, [categories, products, siteSettings?.hideEmptyCategoriesInStorefront]);

  const normalizeSubs = (subs?: (string | SubCategoryItem)[]): SubCategoryItem[] => {
    if (!subs) return [];
    return subs.map((s, idx) => {
      if (typeof s === 'string') {
        return {
          id: `sub-${idx}-${s}`,
          name: s,
          icon: 'Layers',
          subSubcategories: [],
        };
      }
      return {
        id: s.id || `sub-${idx}-${s.name}`,
        name: s.name,
        icon: s.icon || 'Layers',
        subSubcategories: s.subSubcategories || [],
      };
    });
  };

  const activeHoveredCat = displayedCategories.find((c) => c.id === hoveredCatId) || displayedCategories[0];

  const isStaffLoggedIn =
    !!currentStaff ||
    currentRole === 'super_admin' ||
    currentRole === 'admin' ||
    currentRole === 'manager' ||
    currentRole === 'moderator';

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (categoryMenuRef.current && !categoryMenuRef.current.contains(event.target as Node)) {
        setIsCategoryMenuOpen(false);
      }
      if (accountDropdownRef.current && !accountDropdownRef.current.contains(event.target as Node)) {
        setIsAccountDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (isMobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isMobileMenuOpen]);

  const handleNavClick = (rawTargetView: string) => {
    const targetView = (rawTargetView || 'shop').trim();
    if (targetView === 'home' || targetView === '/') {
      onNavigate('home');
    } else if (targetView === 'shop' || targetView === 'all') {
      onSelectCategory('All');
    } else if (targetView.startsWith('category:')) {
      const catName = targetView.replace('category:', '').trim();
      const matched = categories.find(
        (c) =>
          c.name.toLowerCase() === catName.toLowerCase() ||
          c.id.toLowerCase() === catName.toLowerCase()
      );
      onSelectCategory(matched ? matched.name : catName);
    } else if (targetView.startsWith('product:')) {
      const prodId = targetView.replace('product:', '').trim();
      const matchedProd = products.find((p) => p.id === prodId || p.sku === prodId);
      if (matchedProd && onOpenProductDetail) {
        onOpenProductDetail(matchedProd);
      } else {
        onNavigate('shop');
      }
    } else if (targetView.startsWith('tag:')) {
      onNavigate(targetView);
    } else {
      const cleanCustom = targetView.startsWith('custom:')
        ? targetView.replace('custom:', '').trim()
        : targetView;
      if (cleanCustom.startsWith('http://') || cleanCustom.startsWith('https://')) {
        window.location.href = cleanCustom;
      } else {
        onNavigate(cleanCustom || 'shop');
      }
    }
    setIsMobileMenuOpen(false);
  };

  const dismissOffer = () => {
    setIsOfferDismissed(true);
    try {
      sessionStorage.setItem('kenax_top_offer_dismissed', '1');
    } catch {
      // ignore storage errors
    }
  };

  const announcementEval = useMemo(
    () => evaluateAnnouncementBar(siteSettings as any),
    [siteSettings]
  );
  const openStatusEval = useMemo(
    () => evaluateStoreOpenStatus(siteSettings as any),
    [siteSettings]
  );
  // Language-invariant canonical brand name — logo must NEVER translate or change with language toggle
  const canonicalBrandName = useMemo(() => {
    return (
      siteSettings?.siteNameEn?.trim() ||
      siteSettings?.siteName?.trim() ||
      siteName?.trim() ||
      'KenaX BD'
    );
  }, [siteSettings?.siteNameEn, siteSettings?.siteName, siteName]);

  const effectiveLogoUrl = customLogoUrl || siteSettings?.customLogo;
  const activeHeaderStyle = normalizeHeaderStyle(siteSettings?.headerStyle);
  const fimonCartBadgeText = formatHeaderCartBadgeCount(cartCount, language);
  const showHeaderTrustStrip = siteSettings?.showHeaderTrustStrip !== false;
  const showHeaderOpenStatusPill = siteSettings?.showHeaderOpenStatusPill !== false;

  // Store Design Header blocks: visibility + band ordering + main-row element ordering
  const headerLayoutConfig = useMemo(() => {
    const blocks = resolvePageBlocks('header', siteSettings as any);
    const findBlock = (type: string) => blocks.find((b) => b.type === type);
    const findIdx = (type: string, fallback: number) => {
      const idx = blocks.findIndex((b) => b.type === type);
      return idx >= 0 ? idx : fallback;
    };

    const searchBlock = findBlock('header_search');
    const iconsBlock = findBlock('header_icons');
    const showAnnouncement = findBlock('header_announcement')?.enabled !== false;
    const showLogo = findBlock('header_logo')?.enabled !== false;
    const showSearch = searchBlock?.enabled !== false;
    const showIcons = iconsBlock?.enabled !== false;
    const showTrackOrderBtn = iconsBlock?.showTrackOrderBtn !== false;
    const showWishlistIcon = iconsBlock?.showWishlistIcon !== false;
    const showCartIcon = iconsBlock?.showCartIcon !== false;
    const showAccountIcon = iconsBlock?.showAccountIcon !== false;
    const searchPlaceholder = (searchBlock?.placeholder || '').trim();
    const showMenu = findBlock('header_menu')?.enabled !== false;
    const trustBlock = findBlock('header_trust_strip');
    const showTrustStrip = trustBlock ? trustBlock.enabled !== false : showHeaderTrustStrip;
    const rawTrustText = (trustBlock?.body || siteSettings?.headerTrustStripText || '').trim();
    const trustStripItems = rawTrustText
      ? rawTrustText
          .split('|')
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 4)
      : [];

    const logoIdx = findIdx('header_logo', 1);
    const searchIdx = findIdx('header_search', 2);
    const iconsIdx = findIdx('header_icons', 3);

    const bandEntries: Array<{ key: 'announcement' | 'main' | 'menu' | 'trust'; order: number }> = [
      { key: 'announcement', order: findIdx('header_announcement', 0) },
      { key: 'main', order: Math.min(logoIdx, searchIdx, iconsIdx) },
      { key: 'menu', order: findIdx('header_menu', 4) },
      { key: 'trust', order: findIdx('header_trust_strip', 5) },
    ];
    bandEntries.sort((a, b) => a.order - b.order);

    return {
      showAnnouncement,
      showLogo,
      showSearch,
      showIcons,
      showTrackOrderBtn,
      showWishlistIcon,
      showCartIcon,
      showAccountIcon,
      searchPlaceholder,
      showMenu,
      showTrustStrip,
      trustStripItems,
      logoOrder: logoIdx,
      searchOrder: searchIdx,
      iconsOrder: iconsIdx,
      bandOrder: bandEntries.map((e) => e.key),
    };
  }, [siteSettings, showHeaderTrustStrip]);

  useEffect(() => {
    if (activeHeaderStyle !== 'fimon' || typeof window === 'undefined') {
      setIsHeaderScrolled(false);
      return;
    }
    let rafId: number | null = null;
    const updateScrolled = () => {
      rafId = null;
      const y = window.scrollY || 0;
      setIsHeaderScrolled((prev) => {
        if (!prev && y > 40) return true;
        if (prev && y < 12) return false;
        return prev;
      });
    };
    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateScrolled);
    };
    updateScrolled();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [activeHeaderStyle]);

  // Shared Account Dropdown Panel (identical actions in Style 1 & Style 2)
  const renderAccountDropdownPanel = () => (
    <div className="absolute right-0 mt-2 w-60 bg-white rounded-xl border border-[#EDE7DD] shadow-[0_12px_32px_-8px_rgba(27,27,27,0.12)] py-2 z-50">
      {currentCustomer ? (
        <>
          <div className="px-4 py-2.5 border-b border-[#EDE7DD]">
            <p className="text-xs font-bold text-[#1B1B1B] truncate">{currentCustomer.name}</p>
            <p className="text-[11px] text-[#9A968F] truncate">
              {currentCustomer.phone || currentCustomer.email}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsAccountDropdownOpen(false);
              onNavigate('customer-dashboard');
            }}
            className="w-full px-4 py-2.5 text-left text-xs font-semibold text-[#1B1B1B] hover:bg-[#FAF6F0] hover:text-[#0E6B5C] flex items-center gap-2.5 cursor-pointer"
          >
            <User className="w-4 h-4 text-[#0E6B5C]" />
            <span>{t('আমার অ্যাকাউন্ট', 'My Account')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsAccountDropdownOpen(false);
              onNavigate('track');
            }}
            className="w-full px-4 py-2.5 text-left text-xs font-semibold text-[#1B1B1B] hover:bg-[#FAF6F0] hover:text-[#0E6B5C] flex items-center gap-2.5 cursor-pointer"
          >
            <MapPin className="w-4 h-4 text-[#0E6B5C]" />
            <span>{t('অর্ডার ট্র্যাক করুন', 'Track Order')}</span>
          </button>
          <div className="my-1 border-t border-[#EDE7DD]" />
          <button
            type="button"
            onClick={() => {
              setIsAccountDropdownOpen(false);
              onCustomerLogout?.();
            }}
            className="w-full px-4 py-2.5 text-left text-xs font-semibold text-[#5C5A57] hover:bg-[#FAF6F0] hover:text-[#1B1B1B] flex items-center gap-2.5 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{t('লগআউট', 'Sign Out')}</span>
          </button>
        </>
      ) : (
        <div className="px-3.5 py-2 space-y-2">
          <button
            type="button"
            onClick={() => {
              setIsAccountDropdownOpen(false);
              if (onOpenCustomerAuth) onOpenCustomerAuth('login');
              else onNavigate('login');
            }}
            className="w-full py-2.5 px-3 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>{t('লগইন করুন', 'Sign In')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsAccountDropdownOpen(false);
              if (onOpenCustomerAuth) onOpenCustomerAuth('register');
              else onNavigate('register');
            }}
            className="w-full py-2 px-3 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>{t('নতুন অ্যাকাউন্ট', 'Create Account')}</span>
          </button>
        </div>
      )}

      {isStaffLoggedIn && (
        <>
          <div className="my-1 border-t border-[#EDE7DD]" />
          <button
            type="button"
            onClick={() => {
              setIsAccountDropdownOpen(false);
              onNavigate('admin');
            }}
            className="w-full px-4 py-2.5 text-left text-xs font-semibold text-[#0E6B5C] hover:bg-[#ECF5F3] flex items-center gap-2.5 cursor-pointer"
          >
            <LayoutDashboard className="w-4 h-4" />
            <span>{t('অ্যাডমিন ড্যাশবোর্ড', 'Admin Dashboard')}</span>
          </button>
          {onStaffLogout && (
            <button
              type="button"
              onClick={() => {
                setIsAccountDropdownOpen(false);
                onStaffLogout();
              }}
              className="w-full px-4 py-2 text-left text-xs font-medium text-[#5C5A57] hover:bg-[#FAF6F0] flex items-center gap-2.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>{t('স্টাফ লগআউট', 'Staff Logout')}</span>
            </button>
          )}
        </>
      )}
    </div>
  );

  // Shared Slide-Out Navigation Drawer (identical menu items, order & badges in Style 1 and Style 2)
  const renderNavigationDrawer = (allowDesktopDrawer: boolean) =>
    isMobileMenuOpen ? (
      <div
        onClick={() => setIsMobileMenuOpen(false)}
        data-testid="header-slide-drawer"
        className={`fixed inset-0 z-50 bg-[#1B1B1B]/45 backdrop-blur-[2px] flex ${
          allowDesktopDrawer ? '' : 'lg:hidden'
        }`}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-[86%] max-w-xs bg-white h-full flex flex-col shadow-2xl border-r border-[#EDE7DD]"
        >
          {/* Drawer Header */}
          <div className="px-4 py-3.5 bg-[#FAF6F0] border-b border-[#EDE7DD] flex items-center justify-between gap-2">
            <KenaXLogo
              size="sm"
              theme="auto"
              customLogoUrl={effectiveLogoUrl}
              customDarkLogoUrl={siteSettings?.customDarkLogo}
              siteName={canonicalBrandName}
            />
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(false)}
              className="p-1.5 rounded-xl text-[#5C5A57] hover:bg-white cursor-pointer"
              aria-label="Close menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Search bar inside drawer on mobile so search remains 1 tap away */}
          {headerLayoutConfig.showSearch && (
            <div className="p-3 border-b border-[#EDE7DD] bg-white lg:hidden">
              <SmartSearchBar
                products={products}
                categories={categories}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                siteSettings={siteSettings}
                onOpenProductDetail={(p) => {
                  setIsMobileMenuOpen(false);
                  onOpenProductDetail?.(p);
                }}
                onSelectCategory={(cat) => {
                  onSelectCategory(cat);
                  onNavigate('shop');
                  setIsMobileMenuOpen(false);
                }}
                onNavigate={(v) => {
                  onNavigate(v);
                  setIsMobileMenuOpen(false);
                }}
                onAddToCart={onAddToCart}
                onBuyNow={onBuyNow}
                variant="mobile-header"
              />
            </div>
          )}

          {/* Tab Toggle */}
          <div className="grid grid-cols-2 border-b border-[#EDE7DD] bg-white">
            <button
              type="button"
              onClick={() => setMobileActiveTab('categories')}
              className={`py-3 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                mobileActiveTab === 'categories'
                  ? 'border-[#0E6B5C] text-[#0E6B5C]'
                  : 'border-transparent text-[#5C5A57]'
              }`}
            >
              {t('ক্যাটাগরি', 'Categories')}
            </button>
            <button
              type="button"
              onClick={() => setMobileActiveTab('menu')}
              className={`py-3 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                mobileActiveTab === 'menu'
                  ? 'border-[#0E6B5C] text-[#0E6B5C]'
                  : 'border-transparent text-[#5C5A57]'
              }`}
            >
              {t('মেনু', 'Menu')}
            </button>
          </div>

          {/* Drawer Body */}
          <div className="flex-1 overflow-y-auto p-3 space-y-1">
            {mobileActiveTab === 'categories' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onSelectCategory('All');
                    onNavigate('shop');
                    setIsMobileMenuOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#ECF5F3] text-[#0E6B5C] text-xs font-bold flex items-center justify-between cursor-pointer mb-1.5"
                >
                  <span>{t('সব পণ্য দেখুন', 'Shop All Products')}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>

                {displayedCategories.map((cat) => {
                  const subs = normalizeSubs(cat.subcategories);
                  const isExpanded = !!mobileExpandedCatIds[cat.id];
                  return (
                    <div key={cat.id} className="border-b border-[#EDE7DD]/70 last:border-0">
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectCategory(cat.name);
                            onNavigate('shop');
                            setIsMobileMenuOpen(false);
                          }}
                          className="flex-1 py-2.5 px-2 text-left text-xs font-semibold text-[#1B1B1B] hover:text-[#0E6B5C] cursor-pointer"
                        >
                          {language === 'bn' ? (cat.banglaName || cat.name) : cat.name}
                        </button>
                        {subs.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setMobileExpandedCatIds((prev) => ({ ...prev, [cat.id]: !prev[cat.id] }))
                            }
                            className="p-2 text-[#5C5A57] cursor-pointer"
                            aria-label="Toggle subcategories"
                          >
                            <ChevronDown
                              className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-180 text-[#0E6B5C]' : ''}`}
                            />
                          </button>
                        )}
                      </div>

                      {isExpanded && subs.length > 0 && (
                        <div className="pl-3 pb-2 space-y-1">
                          {subs.map((sub) => {
                            const subKey = `${cat.id}:${sub.id}`;
                            const subOpen = !!mobileExpandedSubKeys[subKey];
                            return (
                              <div key={sub.id}>
                                <div className="flex items-center justify-between">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onSelectCategory(cat.name, sub.name);
                                      onNavigate('shop');
                                      setIsMobileMenuOpen(false);
                                    }}
                                    className="flex-1 py-1.5 px-2 text-left text-xs text-[#5C5A57] hover:text-[#0E6B5C] cursor-pointer"
                                  >
                                    {sub.name}
                                  </button>
                                  {sub.subSubcategories && sub.subSubcategories.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setMobileExpandedSubKeys((prev) => ({
                                          ...prev,
                                          [subKey]: !prev[subKey],
                                        }))
                                      }
                                      className="p-1.5 text-[#9A968F] cursor-pointer"
                                    >
                                      <ChevronDown
                                        className={`w-3.5 h-3.5 transition-transform ${subOpen ? 'rotate-180' : ''}`}
                                      />
                                    </button>
                                  )}
                                </div>
                                {subOpen && sub.subSubcategories && (
                                  <div className="pl-3 space-y-1 border-l border-[#EDE7DD]">
                                    {sub.subSubcategories.map((subSub) => (
                                      <button
                                        key={subSub}
                                        type="button"
                                        onClick={() => {
                                          onSelectCategory(cat.name, sub.name, subSub);
                                          onNavigate('shop');
                                          setIsMobileMenuOpen(false);
                                        }}
                                        className="block w-full py-1 px-2 text-left text-[11px] text-[#9A968F] hover:text-[#0E6B5C] cursor-pointer"
                                      >
                                        {subSub}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            ) : (
              <div className="space-y-1">
                {/* Part 2 §9: Drawer renders from the EXACT same ordered navItems list with the EXACT same badges */}
                {navItems.map((item) => {
                  const isActive = isNavItemActive(item, currentView, selectedCategory);
                  const badge = getNavItemBadgeDisplay(item);

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavClick(item.targetView)}
                      className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#ECF5F3] text-[#0E6B5C] font-semibold'
                          : 'text-[#1B1B1B] hover:bg-[#FAF6F0] hover:text-[#0E6B5C] font-medium'
                      }`}
                    >
                      <span className="truncate">{getLocalizedNavLabel(item.label)}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {badge.type !== 'none' && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none ${
                              badge.type === 'hot'
                                ? 'bg-[#FDF5E4] text-[#9A6708]'
                                : 'bg-[#ECF5F3] text-[#0E6B5C]'
                            }`}
                          >
                            {getLocalizedBadgeText(badge)}
                          </span>
                        )}
                        {item.isHot && badge.type === 'none' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#E9A426]" />
                        )}
                        <ChevronRight className="w-3.5 h-3.5 text-[#9A968F]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Drawer Footer */}
          <div className="p-4 bg-[#FAF6F0] border-t border-[#EDE7DD] space-y-2.5">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EDE7DD]/80">
              <button
                type="button"
                data-testid="drawer-language-toggle"
                onClick={toggleLanguage}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#EDE7DD] bg-white hover:border-[#0E6B5C] text-xs font-semibold text-[#1B1B1B] hover:text-[#0E6B5C] transition-colors cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-[#0E6B5C]" />
                <span>{language === 'bn' ? 'English' : 'বাংলা'}</span>
              </button>

              {currentCustomer && onCustomerLogout ? (
                <button
                  type="button"
                  data-testid="drawer-logout-btn"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    onCustomerLogout();
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-600 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t('লগ আউট', 'Log Out')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    if (currentCustomer) onNavigate('customer-dashboard');
                    else if (onOpenCustomerAuth) onOpenCustomerAuth('login');
                    else onNavigate('login');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0E6B5C] cursor-pointer"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>{currentCustomer ? currentCustomer.name.split(' ')[0] : t('লগইন / অ্যাকাউন্ট', 'Sign In')}</span>
                </button>
              )}
            </div>

            {isStaffLoggedIn && (
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#EDE7DD]/80">
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    onNavigate('admin');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0E6B5C] cursor-pointer"
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  <span>{t('অ্যাডমিন ড্যাশবোর্ড', 'Admin Dashboard')}</span>
                </button>
                {onStaffLogout && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      onStaffLogout();
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5C5A57] hover:text-red-600 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t('স্টাফ লগআউট', 'Staff Logout')}</span>
                  </button>
                )}
              </div>
            )}

            <a
              href={`tel:${contactInfo.phoneRaw}`}
              className="flex items-center gap-2 text-xs font-semibold text-[#0E6B5C]"
            >
              <PhoneCall className="w-4 h-4 shrink-0" />
              <span>{contactInfo.phone}</span>
            </a>
            <p className="text-[11px] text-[#9A968F]">
              {t('সকাল ৯টা – রাত ১০টা (প্রতিদিন)', '9 AM – 10 PM, Every Day')}
            </p>
          </div>
        </div>
      </div>
    ) : null;

  // =========================================================================
  // STYLE 2 — FIMON-STYLE CLEAN TWO-ROW HEADER (same Store Profile & Nav data)
  // =========================================================================
  if (activeHeaderStyle === 'fimon') {
    const fimonAnnouncementBand =
      headerLayoutConfig.showAnnouncement && announcementEval.isEnabled && announcementEval.isVisible ? (
        <div
          key="fimon-announcement"
          data-testid="storefront-announcement-bar"
          className={`transition-colors ${
            announcementEval.isLightBg ? 'text-[#1B1B1B]' : 'text-white'
          }`}
          style={{ backgroundColor: announcementEval.backgroundColorHex }}
        >
          <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-1.5 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center justify-center flex-1 min-w-0 gap-2 flex-wrap">
              {announcementEval.style === 'urgent' && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${
                    announcementEval.isLightBg
                      ? 'bg-black/10 text-[#1B1B1B]'
                      : 'bg-white/20 text-white'
                  }`}
                >
                  {t('জরুরি ঘোষণা', 'Urgent')}
                </span>
              )}
              <span className="font-semibold text-center">{announcementEval.text}</span>
            </div>
          </div>
        </div>
      ) : null;

    const fimonMainBand = (headerLayoutConfig.showLogo || headerLayoutConfig.showSearch || headerLayoutConfig.showIcons || headerLayoutConfig.showMenu) ? (
      <React.Fragment key="fimon-main">
        {/* Row 1: Balanced 3-zone grid — Left staggered hamburger | Centered Store Logo | Right Shopping Bag (+ Desktop Search & Account) */}
        <div className="max-w-[1440px] mx-auto px-2.5 sm:px-6 lg:px-8">
          <div
            className={`grid grid-cols-[1fr_auto_1fr] items-center gap-2 transition-colors duration-150 h-[54px] sm:h-[58px] ${
              isHeaderScrolled ? 'lg:h-[58px]' : 'lg:h-[66px]'
            }`}
          >
            {/* Left Cluster: Staggered 3-line Hamburger (top line shorter) */}
            <div className="justify-self-start flex items-center">
              {headerLayoutConfig.showMenu && (
                <button
                  type="button"
                  data-testid="fimon-menu-btn"
                  onClick={() => {
                    setMobileActiveTab('menu');
                    setIsMobileMenuOpen(true);
                  }}
                  className="min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center rounded-xl text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                  aria-label={t('মেনু খুলুন', 'Open menu')}
                >
                  <svg width="22" height="16" viewBox="0 0 22 16" fill="none" aria-hidden="true">
                    <line x1="1.5" y1="2" x2="13" y2="2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    <line x1="1.5" y1="8" x2="20.5" y2="8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    <line x1="1.5" y1="14" x2="20.5" y2="14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </button>
              )}
            </div>

            {/* Center: Store Logo (max-height 28–32px, never stretched, never collides at 360px) */}
            <div className="justify-self-center flex items-center justify-center min-w-0 px-1">
              {headerLayoutConfig.showLogo && (
                <button
                  type="button"
                  data-testid="fimon-brand-logo"
                  onClick={() => onNavigate('home')}
                  className="inline-flex items-center justify-center max-w-[170px] sm:max-w-[220px] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0E6B5C] rounded-lg"
                  aria-label={`${canonicalBrandName} Home`}
                >
                  <KenaXLogo
                    size="sm"
                    theme="auto"
                    customLogoUrl={effectiveLogoUrl}
                    customDarkLogoUrl={siteSettings?.customDarkLogo}
                    siteName={canonicalBrandName}
                    className="[&_svg]:h-7 sm:[&_svg]:h-8 [&_svg]:max-h-[32px] [&_img]:h-7 sm:[&_img]:h-8 [&_img]:max-h-[32px]"
                  />
                </button>
              )}
            </div>

            {/* Right Cluster: Desktop Search & Account + Shopping Bag with Red Circular Count Badge */}
            <div className="justify-self-end flex items-center gap-0.5 sm:gap-1.5">
              {/* Desktop-only Search Button */}
              {headerLayoutConfig.showSearch && (
                <button
                  type="button"
                  data-testid="fimon-desktop-search-btn"
                  onClick={() => setIsStyle2SearchOpen((prev) => !prev)}
                  className={`hidden lg:inline-flex min-w-[40px] min-h-[40px] items-center justify-center rounded-xl transition-colors cursor-pointer ${
                    isStyle2SearchOpen
                      ? 'bg-slate-100 text-slate-950'
                      : 'text-slate-800 hover:bg-slate-100 hover:text-slate-950'
                  }`}
                  aria-label={t('পণ্য খুঁজুন', 'Search products')}
                >
                  {isStyle2SearchOpen ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" strokeWidth={1.9} />}
                </button>
              )}

              {headerLayoutConfig.showIcons && (
                <>
                  {/* Desktop-only Account Dropdown (exact same actions as Style 1) */}
                  {headerLayoutConfig.showAccountIcon && (
                    <div
                      ref={accountDropdownRef}
                      className="relative hidden lg:block"
                      onMouseEnter={() => {
                        if (accountHoverTimer.current) clearTimeout(accountHoverTimer.current);
                        if (!isAccountDropdownOpen) {
                          accountHoverOpenedAtRef.current = Date.now();
                          setIsAccountDropdownOpen(true);
                        }
                      }}
                      onMouseLeave={() => {
                        accountHoverTimer.current = setTimeout(() => setIsAccountDropdownOpen(false), 180);
                      }}
                    >
                      <button
                        type="button"
                        data-testid="fimon-desktop-account-btn"
                        onClick={() => {
                          if (isAccountDropdownOpen && Date.now() - accountHoverOpenedAtRef.current < 400) {
                            return;
                          }
                          setIsAccountDropdownOpen((prev) => !prev);
                        }}
                        className="inline-flex min-w-[40px] min-h-[40px] items-center justify-center gap-1.5 px-2 rounded-xl text-slate-800 hover:bg-slate-100 hover:text-slate-950 transition-colors cursor-pointer"
                        aria-label={t('অ্যাকাউন্ট', 'Account')}
                      >
                        <User className="w-5 h-5" strokeWidth={1.9} />
                        {(currentStaff || currentCustomer) && (
                          <span className="text-xs font-semibold max-w-[84px] truncate">
                            {currentStaff ? currentStaff.name.split(' ')[0] : currentCustomer?.name.split(' ')[0]}
                          </span>
                        )}
                      </button>
                      {isAccountDropdownOpen && renderAccountDropdownPanel()}
                    </div>
                  )}

                  {/* Track Order + Wishlist on mobile when Cart is already in bottom nav */}
                  {hasBottomNavCart && (headerLayoutConfig.showTrackOrderBtn || headerLayoutConfig.showWishlistIcon) && (
                    <div className="md:hidden flex items-center gap-1 -mr-1">
                      {headerLayoutConfig.showTrackOrderBtn && (
                        <button
                          type="button"
                          data-testid="header-track-order-btn-fimon"
                          onClick={() => onNavigate('track')}
                          className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            currentView === 'track'
                              ? 'bg-[#ECF5F3] border-[#0E6B5C] text-[#0E6B5C]'
                              : 'bg-[#FAF6F0] border-[#EDE7DD] text-[#1B1B1B] hover:border-[#0E6B5C] hover:text-[#0E6B5C]'
                          }`}
                          aria-label={t('অর্ডার ট্র্যাক করুন', 'Track Order')}
                        >
                          <MapPin className="w-3.5 h-3.5 text-[#0E6B5C] shrink-0" />
                          <span>{t('অর্ডার ট্র্যাক', 'Track')}</span>
                        </button>
                      )}
                      {headerLayoutConfig.showWishlistIcon && (
                        <button
                          type="button"
                          onClick={onOpenWishlist}
                          className="relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                          aria-label={t('উইশলিস্ট', 'Wishlist')}
                        >
                          <Heart className="w-[20px] h-[20px]" strokeWidth={1.85} />
                          {wishlistCount > 0 && (
                            <span className="absolute top-1 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E9A426] text-[#1B1B1B] text-[10px] font-bold leading-none flex items-center justify-center tabular-nums ring-2 ring-white">
                              {wishlistCount > 99 ? '99+' : wishlistCount}
                            </span>
                          )}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Shopping Bag Icon + Red Circular Count Badge (hidden on mobile when bottom nav already shows Cart) */}
                  {headerLayoutConfig.showCartIcon && (
                    <button
                      type="button"
                      data-testid="fimon-cart-btn"
                      onClick={onOpenCart}
                      className={`${
                        hasBottomNavCart ? 'hidden md:flex' : 'flex'
                      } relative min-w-[44px] min-h-[44px] -mr-1 items-center justify-center rounded-xl text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer overflow-visible`}
                      aria-label={t('কার্ট', 'Cart')}
                    >
                      <ShoppingBag className="w-[22px] h-[22px]" strokeWidth={1.85} />
                      <span
                        data-testid="fimon-cart-badge"
                        className="absolute top-1 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-bold leading-none flex items-center justify-center tabular-nums ring-2 ring-white"
                      >
                        {fimonCartBadgeText}
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Desktop expandable Smart Search Bar (opens on Search icon click, zero height when closed) */}
        {headerLayoutConfig.showSearch && isStyle2SearchOpen && (
          <div className="hidden lg:block border-t border-slate-100 bg-white">
            <div className="max-w-2xl mx-auto px-6 py-3">
              <SmartSearchBar
                products={products}
                categories={categories}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                siteSettings={siteSettings}
                placeholder={headerLayoutConfig.searchPlaceholder || undefined}
                onOpenProductDetail={(p) => {
                  setIsStyle2SearchOpen(false);
                  onOpenProductDetail?.(p);
                }}
                onSelectCategory={(cat) => {
                  onSelectCategory(cat);
                  onNavigate('shop');
                  setIsStyle2SearchOpen(false);
                }}
                onNavigate={(v) => {
                  onNavigate(v);
                  setIsStyle2SearchOpen(false);
                }}
                onAddToCart={onAddToCart}
                onBuyNow={onBuyNow}
              />
            </div>
          </div>
        )}
      </React.Fragment>
    ) : null;

    const fimonMenuBand = headerLayoutConfig.showMenu ? (
      <div
        key="fimon-menu"
        className="bg-white pt-0.5 pb-2 lg:py-2"
      >
        {/* Mobile Horizontally Scrollable Menu Row */}
        <nav
          data-testid="fimon-mobile-nav"
          aria-label={t('প্রধান মেনু', 'Main navigation')}
          className="lg:hidden flex items-center gap-1.5 overflow-x-auto scrollbar-none px-3"
        >
          {navItems.map((item) => {
            const isActive = isNavItemActive(item, currentView, selectedCategory);
            const badge = getNavItemBadgeDisplay(item);
            return (
              <button
                key={item.id}
                type="button"
                data-active={isActive ? 'true' : 'false'}
                onClick={() => handleNavClick(item.targetView)}
                className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 rounded-full text-[12px] font-bold uppercase tracking-[0.04em] leading-none transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#EBEBEB] text-slate-950 px-3.5 py-2'
                    : 'text-slate-800 hover:text-slate-950 hover:bg-slate-100/80 px-3 py-2'
                }`}
              >
                <span>{getLocalizedNavLabel(item.label)}</span>
                {badge.type !== 'none' && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold normal-case tracking-normal leading-none ${
                      badge.type === 'hot'
                        ? 'bg-[#FDF5E4] text-[#9A6708]'
                        : 'bg-[#ECF5F3] text-[#0E6B5C]'
                    }`}
                  >
                    {getLocalizedBadgeText(badge)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Desktop Centered Menu Row (wraps centered if many items) */}
        <nav
          data-testid="fimon-desktop-nav"
          aria-label={t('প্রধান মেনু', 'Main navigation')}
          className="hidden lg:flex max-w-[1440px] mx-auto px-6 lg:px-8 items-center justify-center flex-wrap gap-x-2 gap-y-1.5"
        >
          {navItems.map((item) => {
            const isActive = isNavItemActive(item, currentView, selectedCategory);
            const badge = getNavItemBadgeDisplay(item);
            return (
              <button
                key={item.id}
                type="button"
                data-active={isActive ? 'true' : 'false'}
                onClick={() => handleNavClick(item.targetView)}
                className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 rounded-full text-[12.5px] font-bold uppercase tracking-[0.05em] leading-none transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#EBEBEB] text-slate-950 px-4 py-2'
                    : 'text-slate-800 hover:text-slate-950 hover:bg-slate-100/80 px-3.5 py-2'
                }`}
              >
                <span>{getLocalizedNavLabel(item.label)}</span>
                {badge.type !== 'none' && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold normal-case tracking-normal leading-none ${
                      badge.type === 'hot'
                        ? 'bg-[#FDF5E4] text-[#9A6708]'
                        : 'bg-[#ECF5F3] text-[#0E6B5C]'
                    }`}
                  >
                    {getLocalizedBadgeText(badge)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    ) : null;

    return (
      <header
        data-header-style="fimon"
        className={`sticky ${IS_TEST_ENV ? 'top-9 md:top-8' : 'top-0'} z-40 bg-white border-b border-slate-200/90 transition-shadow duration-200 ${
          isHeaderScrolled ? 'shadow-[0_2px_10px_rgba(15,23,42,0.06)]' : ''
        }`}
      >
        {headerLayoutConfig.bandOrder.map((band) => {
          if (band === 'announcement') return fimonAnnouncementBand;
          if (band === 'main') return fimonMainBand;
          if (band === 'menu') return fimonMenuBand;
          return null;
        })}
        {/* Shared Slide-Out Drawer (opens from both Mobile & Desktop hamburger in Style 2) */}
        {renderNavigationDrawer(true)}
      </header>
    );
  }

  // =========================================================================
  // STYLE 1 — CLASSIC HEADER (driven by Store Design Header blocks)
  // =========================================================================
  const classicAnnouncementBand =
    headerLayoutConfig.showAnnouncement && announcementEval.isEnabled ? (
      announcementEval.isVisible ? (
        <div
          key="classic-announcement"
          data-testid="storefront-announcement-bar"
          className={`transition-colors ${
            announcementEval.isLightBg ? 'text-[#1B1B1B]' : 'text-white'
          }`}
          style={{ backgroundColor: announcementEval.backgroundColorHex }}
        >
          <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center justify-center flex-1 min-w-0 gap-2 flex-wrap">
              {announcementEval.style === 'urgent' && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${
                    announcementEval.isLightBg
                      ? 'bg-black/10 text-[#1B1B1B]'
                      : 'bg-white/20 text-white'
                  }`}
                >
                  {t('জরুরি ঘোষণা', 'Urgent')}
                </span>
              )}
              <span className="font-semibold text-center">{announcementEval.text}</span>
            </div>
          </div>
        </div>
      ) : (
        /* 1B. Auto Featured Discount Offer Strip when Bar is ON and custom text is left blank */
        !announcementEval.isOutsideSchedule &&
        !isOfferDismissed &&
        featuredDiscountOffer ? (
          <div
            key="classic-announcement"
            data-testid="storefront-top-offer-bar"
            className={`transition-colors ${
              announcementEval.isLightBg ? 'text-[#1B1B1B]' : 'text-white'
            }`}
            style={{ backgroundColor: announcementEval.backgroundColorHex }}
          >
            <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center justify-center flex-1 min-w-0 gap-2 flex-wrap">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#E9A426] text-[#1B1B1B] text-[11px] font-bold shrink-0">
                  -{featuredDiscountOffer.discountPercent}%
                </span>
                <span className="truncate font-medium">
                  {language === 'bn' && featuredDiscountOffer.product.banglaName
                    ? featuredDiscountOffer.product.banglaName
                    : featuredDiscountOffer.product.name}
                  {' — '}
                  <strong className="font-bold">
                    ৳{(featuredDiscountOffer.product.price || 0).toLocaleString('en-BD')}
                  </strong>
                </span>
                {onOpenProductDetail && (
                  <button
                    type="button"
                    onClick={() => onOpenProductDetail(featuredDiscountOffer.product)}
                    className={`underline underline-offset-2 font-semibold transition-colors shrink-0 cursor-pointer ${
                      announcementEval.isLightBg
                        ? 'text-[#1B1B1B] hover:opacity-75'
                        : 'text-white hover:text-[#FDF5E4]'
                    }`}
                  >
                    {t('এখনই দেখুন', 'Shop Offer')}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={dismissOffer}
                className={`p-1 rounded-lg transition-colors shrink-0 cursor-pointer ${
                  announcementEval.isLightBg
                    ? 'text-[#1B1B1B]/75 hover:text-[#1B1B1B] hover:bg-black/10'
                    : 'text-white/80 hover:text-white hover:bg-white/10'
                }`}
                aria-label={t('বন্ধ করুন', 'Dismiss offer')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : null
      )
    ) : null;

  const classicMainBand = (headerLayoutConfig.showLogo || headerLayoutConfig.showSearch || headerLayoutConfig.showIcons) ? (
    <div key="classic-main" className="max-w-[1440px] mx-auto px-2.5 sm:px-6 lg:px-8">
      <div className="h-14 sm:h-[72px] flex items-center justify-between gap-2 sm:gap-5">
        {/* Mobile Menu Trigger + Brand Logo */}
        {(headerLayoutConfig.showLogo || headerLayoutConfig.showMenu) && (
          <div
            className="flex items-center gap-1.5 sm:gap-3 shrink-0"
            style={{ order: headerLayoutConfig.logoOrder }}
          >
            {headerLayoutConfig.showMenu && (
              <button
                type="button"
                onClick={() => {
                  setMobileActiveTab('menu');
                  setIsMobileMenuOpen(true);
                }}
                className="lg:hidden p-1.5 sm:p-2 -ml-1 rounded-xl text-[#1B1B1B] hover:bg-[#FAF6F0] transition-colors cursor-pointer"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}

            {headerLayoutConfig.showLogo && (
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="flex items-center gap-2 cursor-pointer focus:outline-none"
                aria-label={`${canonicalBrandName} Home`}
              >
                <KenaXLogo
                  size="md"
                  theme="auto"
                  customLogoUrl={effectiveLogoUrl}
                  customDarkLogoUrl={siteSettings?.customDarkLogo}
                  siteName={canonicalBrandName}
                  className="[&_svg]:h-8 sm:[&_svg]:h-11 [&_img]:h-8 sm:[&_img]:h-11"
                />
              </button>
            )}
          </div>
        )}

        {/* Smart Search Bar (Desktop & Tablet) */}
        {headerLayoutConfig.showSearch && (
          <div
            className="hidden md:block flex-1 max-w-2xl"
            style={{ order: headerLayoutConfig.searchOrder }}
          >
            <SmartSearchBar
              products={products}
              categories={categories}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              siteSettings={siteSettings}
              placeholder={headerLayoutConfig.searchPlaceholder || undefined}
              onOpenProductDetail={(p) => onOpenProductDetail?.(p)}
              onSelectCategory={(cat) => {
                onSelectCategory(cat);
                onNavigate('shop');
              }}
              onNavigate={onNavigate}
              onAddToCart={onAddToCart}
              onBuyNow={onBuyNow}
            />
          </div>
        )}

        {/* Right: Language Toggle, Mobile Search Icon, Track, Wishlist, Cart, Account */}
        {headerLayoutConfig.showIcons && (
          <div
            className="flex items-center gap-1 sm:gap-2.5 shrink-0"
            style={{ order: headerLayoutConfig.iconsOrder }}
          >
            {/* Language Toggle (Desktop only — mobile users switch language cleanly in Profile, Footer, or Menu Drawer) */}
            <button
              type="button"
              onClick={toggleLanguage}
              className="hidden md:inline-flex items-center px-2.5 py-1.5 rounded-xl border border-[#EDE7DD] bg-[#FAF6F0] hover:border-[#0E6B5C] text-xs font-semibold text-[#1B1B1B] hover:text-[#0E6B5C] transition-colors cursor-pointer"
              title={t('ভাষা পরিবর্তন করুন', 'Switch language')}
            >
              {language === 'bn' ? 'EN' : 'বাংলা'}
            </button>

            {/* Mobile-only Search Trigger (only when bottom nav does NOT already provide Search) */}
            {headerLayoutConfig.showSearch && !hasBottomNavSearch && (
              <button
                type="button"
                data-testid="classic-mobile-search-btn"
                onClick={() => setIsClassicMobileSearchOpen((prev) => !prev)}
                className={`md:hidden p-1.5 sm:p-2 rounded-xl transition-colors cursor-pointer ${
                  isClassicMobileSearchOpen
                    ? 'bg-[#ECF5F3] text-[#0E6B5C]'
                    : 'text-[#1B1B1B] hover:text-[#0E6B5C] hover:bg-[#FAF6F0]'
                }`}
                aria-label={t('পণ্য খুঁজুন', 'Search products')}
                aria-expanded={isClassicMobileSearchOpen}
              >
                {isClassicMobileSearchOpen ? <X className="w-[18px] h-[18px]" /> : <Search className="w-[18px] h-[18px]" />}
              </button>
            )}

            {/* Track Order (always visible right beside Wishlist on mobile & desktop) */}
            {headerLayoutConfig.showTrackOrderBtn && (
              <button
                type="button"
                data-testid="header-track-order-btn"
                onClick={() => onNavigate('track')}
                className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl border text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  currentView === 'track'
                    ? 'bg-[#ECF5F3] border-[#0E6B5C] text-[#0E6B5C]'
                    : 'bg-[#FAF6F0] border-[#EDE7DD] text-[#1B1B1B] hover:border-[#0E6B5C] hover:text-[#0E6B5C]'
                }`}
                aria-label={t('অর্ডার ট্র্যাক করুন', 'Track Order')}
              >
                <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#0E6B5C] shrink-0" />
                <span>{t('অর্ডার ট্র্যাক', 'Track Order')}</span>
              </button>
            )}

            {/* Wishlist (kept cleanly visible in top header on mobile & desktop) */}
            {headerLayoutConfig.showWishlistIcon && (
              <button
                type="button"
                onClick={onOpenWishlist}
                className="relative p-2 rounded-xl text-[#1B1B1B] hover:text-[#0E6B5C] hover:bg-[#FAF6F0] transition-colors cursor-pointer"
                aria-label={t('উইশলিস্ট', 'Wishlist')}
              >
                <Heart className="w-5 h-5" />
                {wishlistCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] sm:min-w-[18px] h-[16px] sm:h-[18px] px-1 rounded-full bg-[#E9A426] text-[#1B1B1B] text-[9.5px] sm:text-[10px] font-bold flex items-center justify-center">
                    {wishlistCount > 99 ? '99+' : wishlistCount}
                  </span>
                )}
              </button>
            )}

            {/* Cart (hidden on mobile when MobileBottomNav already has Cart) */}
            {headerLayoutConfig.showCartIcon && (
              <button
                type="button"
                onClick={onOpenCart}
                className={`${
                  hasBottomNavCart ? 'hidden md:inline-flex' : 'inline-flex'
                } relative items-center gap-1.5 px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-xs font-semibold transition-colors cursor-pointer`}
                aria-label={t('কার্ট', 'Cart')}
              >
                <ShoppingCart className="w-4 h-4" />
                <span className="hidden sm:inline">{t('কার্ট', 'Cart')}</span>
                {cartCount > 0 && (
                  <span className="min-w-[16px] sm:min-w-[18px] h-[16px] sm:h-[18px] px-1 rounded-full bg-[#E9A426] text-[#1B1B1B] text-[9.5px] sm:text-[10px] font-bold flex items-center justify-center">
                    {cartCount > 99 ? '99+' : cartCount}
                  </span>
                )}
              </button>
            )}

            {/* Account Dropdown (hidden on mobile when MobileBottomNav already has Profile/Login) */}
            {headerLayoutConfig.showAccountIcon && (
              <div
                ref={accountDropdownRef}
                className={`relative ${hasBottomNavAccount ? 'hidden md:block' : 'block'}`}
                onMouseEnter={() => {
                  if (accountHoverTimer.current) clearTimeout(accountHoverTimer.current);
                  if (!isAccountDropdownOpen) {
                    accountHoverOpenedAtRef.current = Date.now();
                    setIsAccountDropdownOpen(true);
                  }
                }}
                onMouseLeave={() => {
                  accountHoverTimer.current = setTimeout(() => setIsAccountDropdownOpen(false), 180);
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isAccountDropdownOpen && Date.now() - accountHoverOpenedAtRef.current < 400) {
                      return;
                    }
                    setIsAccountDropdownOpen((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1.5 p-1.5 sm:px-2.5 sm:py-2 rounded-xl border border-[#EDE7DD] bg-white hover:border-[#0E6B5C] text-[#1B1B1B] text-xs font-semibold transition-colors cursor-pointer"
                  aria-label={t('অ্যাকাউন্ট', 'Account')}
                >
                  <User className="w-4 h-4 text-[#0E6B5C]" />
                  <span className="hidden sm:inline max-w-[92px] truncate">
                    {currentStaff
                      ? currentStaff.name.split(' ')[0]
                      : currentCustomer
                      ? currentCustomer.name.split(' ')[0]
                      : t('লগইন', 'Sign In')}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#9A968F] hidden sm:block" />
                </button>

                {isAccountDropdownOpen && renderAccountDropdownPanel()}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Expandable Mobile Search Bar (shown only when user taps Search icon) */}
      {headerLayoutConfig.showSearch && isClassicMobileSearchOpen && (
        <div
          data-testid="classic-mobile-search-panel"
          className="md:hidden pb-2.5 pt-1 border-t border-[#EDE7DD]/70"
        >
          <SmartSearchBar
            products={products}
            categories={categories}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            siteSettings={siteSettings}
            placeholder={headerLayoutConfig.searchPlaceholder || undefined}
            onOpenProductDetail={(p) => {
              setIsClassicMobileSearchOpen(false);
              onOpenProductDetail?.(p);
            }}
            onSelectCategory={(cat) => {
              setIsClassicMobileSearchOpen(false);
              onSelectCategory(cat);
              onNavigate('shop');
            }}
            onNavigate={(v) => {
              setIsClassicMobileSearchOpen(false);
              onNavigate(v);
            }}
            onAddToCart={onAddToCart}
            onBuyNow={onBuyNow}
            variant="mobile-header"
          />
        </div>
      )}
    </div>
  ) : null;

  const classicMenuBand = headerLayoutConfig.showMenu ? (
    <div key="classic-menu" className="border-t border-[#EDE7DD] bg-white">
      {/* Mobile & Tablet Smart Horizontal Menu Strip (replaces the old mobile search bar row) */}
      <nav
        data-testid="classic-mobile-nav"
        aria-label={t('প্রধান মেনু', 'Main navigation')}
        className="lg:hidden flex items-center gap-1 overflow-x-auto scrollbar-none px-2.5 sm:px-6 py-1.5"
      >
        {navItems.map((item) => {
          const isActive = isNavItemActive(item, currentView, selectedCategory);
          const badge = getNavItemBadgeDisplay(item);

          return (
            <button
              key={item.id}
              type="button"
              data-active={isActive ? 'true' : 'false'}
              onClick={() => handleNavClick(item.targetView)}
              className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] leading-none transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#ECF5F3] text-[#0E6B5C] font-semibold'
                  : 'text-[#1B1B1B] hover:text-[#0E6B5C] hover:bg-[#FAF6F0] font-medium'
              }`}
            >
              <span>{getLocalizedNavLabel(item.label)}</span>
              {badge.type !== 'none' && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold leading-none ${
                    badge.type === 'hot'
                      ? 'bg-[#FDF5E4] text-[#9A6708]'
                      : 'bg-[#ECF5F3] text-[#0E6B5C]'
                  }`}
                >
                  {getLocalizedBadgeText(badge)}
                </span>
              )}
              {item.isHot && badge.type === 'none' && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#E9A426]" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Desktop Menu Bar (unchanged) */}
      <div className="hidden lg:flex max-w-[1440px] mx-auto px-6 lg:px-8 h-12 items-center justify-between gap-6">
        {/* Categories Dropdown Trigger */}
        <div
          ref={categoryMenuRef}
          className="relative h-full flex items-center"
          onMouseEnter={() => {
            if (categoryHoverTimer.current) clearTimeout(categoryHoverTimer.current);
            if (!isCategoryMenuOpen) {
              categoryHoverOpenedAtRef.current = Date.now();
              setIsCategoryMenuOpen(true);
            }
          }}
          onMouseLeave={() => {
            categoryHoverTimer.current = setTimeout(() => setIsCategoryMenuOpen(false), 180);
          }}
        >
          <button
            type="button"
            onClick={() => {
              if (isCategoryMenuOpen && Date.now() - categoryHoverOpenedAtRef.current < 400) {
                return;
              }
              setIsCategoryMenuOpen((prev) => !prev);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <Layers className="w-4 h-4" />
            <span>{t('সব ক্যাটাগরি', 'All Categories')}</span>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isCategoryMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {/* Mega Menu Dropdown */}
          {isCategoryMenuOpen && displayedCategories.length > 0 && (
            <div className="absolute left-0 top-full mt-1 w-[680px] bg-white rounded-xl border border-[#EDE7DD] shadow-[0_16px_40px_-10px_rgba(27,27,27,0.14)] overflow-hidden flex z-50">
              {/* Left Column: Primary Categories */}
              <div className="w-60 bg-[#FAF6F0] border-r border-[#EDE7DD] py-2 max-h-[420px] overflow-y-auto">
                {displayedCategories.map((cat) => {
                  const isHovered = activeHoveredCat?.id === cat.id;
                  const count = countProductsForCategory(products, cat.name);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onMouseEnter={() => setHoveredCatId(cat.id)}
                      onClick={() => {
                        onSelectCategory(cat.name);
                        onNavigate('shop');
                        setIsCategoryMenuOpen(false);
                      }}
                      className={`w-full px-4 py-2.5 text-left text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                        isHovered
                          ? 'bg-white text-[#0E6B5C]'
                          : 'text-[#1B1B1B] hover:bg-white/70 hover:text-[#0E6B5C]'
                      }`}
                    >
                      <span className="truncate">{language === 'bn' ? (cat.banglaName || cat.name) : cat.name}</span>
                      <span className="flex items-center gap-1 text-[11px] text-[#9A968F] shrink-0">
                        {count > 0 && <span>{count}</span>}
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Right Column: Subcategories */}
              <div className="flex-1 p-5 bg-white max-h-[420px] overflow-y-auto">
                {activeHoveredCat && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-[#EDE7DD] pb-2.5">
                      <h3 className="sf-serif text-base font-bold text-[#1B1B1B]">
                        {language === 'bn' ? (activeHoveredCat.banglaName || activeHoveredCat.name) : activeHoveredCat.name}
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectCategory(activeHoveredCat.name);
                          onNavigate('shop');
                          setIsCategoryMenuOpen(false);
                        }}
                        className="text-xs font-semibold text-[#0E6B5C] hover:underline cursor-pointer"
                      >
                        {t('সব দেখুন', 'View All')}
                      </button>
                    </div>

                    {normalizeSubs(activeHoveredCat.subcategories).length > 0 ? (
                      <div className="grid grid-cols-2 gap-4">
                        {normalizeSubs(activeHoveredCat.subcategories).map((sub) => (
                          <div key={sub.id} className="space-y-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectCategory(activeHoveredCat.name, sub.name);
                                onNavigate('shop');
                                setIsCategoryMenuOpen(false);
                              }}
                              className="text-xs font-bold text-[#1B1B1B] hover:text-[#0E6B5C] transition-colors cursor-pointer text-left"
                            >
                              {sub.name}
                            </button>
                            {sub.subSubcategories && sub.subSubcategories.length > 0 && (
                              <ul className="space-y-1 pl-2 border-l border-[#EDE7DD]">
                                {sub.subSubcategories.map((subSub) => (
                                  <li key={subSub}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onSelectCategory(activeHoveredCat.name, sub.name, subSub);
                                        onNavigate('shop');
                                        setIsCategoryMenuOpen(false);
                                      }}
                                      className="text-[11px] text-[#5C5A57] hover:text-[#0E6B5C] transition-colors cursor-pointer text-left"
                                    >
                                      {subSub}
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#9A968F]">
                        {t('এই ক্যাটাগরির সব পণ্য দেখতে ক্লিক করুন।', 'Click View All to explore products in this category.')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Primary Navigation Links — Exact Saved Order & Badges (§9) */}
        <nav className="flex items-center gap-1 overflow-x-auto scrollbar-none flex-1">
          {navItems.map((item) => {
            const isActive =
              currentView === item.targetView ||
              (item.targetView === 'shop' && currentView === 'shop' && selectedCategory === 'All') ||
              (item.targetView.startsWith('category:') &&
                currentView === 'shop' &&
                selectedCategory.toLowerCase() ===
                  item.targetView.replace('category:', '').trim().toLowerCase());
            const badge = getNavItemBadgeDisplay(item);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.targetView)}
                className={`px-3 py-1.5 rounded-xl text-xs whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#ECF5F3] text-[#0E6B5C] font-semibold'
                    : 'text-[#1B1B1B] hover:text-[#0E6B5C] hover:bg-[#FAF6F0] font-medium'
                }`}
              >
                <span>{getLocalizedNavLabel(item.label)}</span>
                {badge.type !== 'none' && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none ${
                      badge.type === 'hot'
                        ? 'bg-[#FDF5E4] text-[#9A6708]'
                        : 'bg-[#ECF5F3] text-[#0E6B5C]'
                    }`}
                  >
                    {getLocalizedBadgeText(badge)}
                  </span>
                )}
                {item.isHot && badge.type === 'none' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#E9A426]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Quick Links */}
        <div className="flex items-center gap-4 shrink-0 text-xs font-medium text-[#5C5A57]">
          <button
            type="button"
            onClick={() => onNavigate('about')}
            className={`hover:text-[#0E6B5C] transition-colors cursor-pointer ${
              currentView === 'about' ? 'text-[#0E6B5C] font-semibold' : ''
            }`}
          >
            {t('আমাদের সম্পর্কে', 'About')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('contact')}
            className={`hover:text-[#0E6B5C] transition-colors cursor-pointer ${
              currentView === 'contact' ? 'text-[#0E6B5C] font-semibold' : ''
            }`}
          >
            {t('যোগাযোগ', 'Contact')}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  const classicTrustBand = headerLayoutConfig.showTrustStrip ? (
    <div
      key="classic-trust"
      data-testid="header-trust-strip"
      className="bg-[#FAF6F0] border-t border-[#EDE7DD]"
    >
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-1.5 sm:py-2 flex items-center justify-between gap-4 overflow-x-auto scrollbar-none text-[11px] sm:text-xs text-[#5C5A57]">
        <div className="flex items-center gap-4 sm:gap-7 whitespace-nowrap">
          {headerLayoutConfig.trustStripItems.length > 0 ? (
            headerLayoutConfig.trustStripItems.map((itemText, idx) => {
              const IconComp = idx === 0 ? Truck : idx === 1 ? RotateCcw : ShieldCheck;
              return (
                <span
                  key={`${itemText}-${idx}`}
                  className={`${idx >= 2 ? 'hidden sm:inline-flex' : 'inline-flex'} items-center gap-1.5 font-medium`}
                >
                  <IconComp className="w-3.5 h-3.5 text-[#0E6B5C] shrink-0" />
                  <span>{itemText}</span>
                </span>
              );
            })
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Truck className="w-3.5 h-3.5 text-[#0E6B5C] shrink-0" />
                <span>{t('সারাদেশে ক্যাশ অন ডেলিভারি', 'Cash on Delivery Nationwide')}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <RotateCcw className="w-3.5 h-3.5 text-[#0E6B5C] shrink-0" />
                <span>{t('৭ দিনে সহজ রিটার্ন', '7-Day Easy Return')}</span>
              </span>
              <span className="hidden sm:inline-flex items-center gap-1.5 font-medium">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0E6B5C] shrink-0" />
                <span>{t('১০০% অরিজিনাল কোয়ালিটি', '100% Genuine Quality')}</span>
              </span>
            </>
          )}
        </div>

        <a
          href={`tel:${contactInfo.phoneRaw}`}
          className="inline-flex items-center gap-1.5 font-semibold text-[#0E6B5C] hover:underline whitespace-nowrap shrink-0"
        >
          <PhoneCall className="w-3.5 h-3.5 shrink-0" />
          <span>{contactInfo.phone}</span>
        </a>
      </div>
    </div>
  ) : null;

  return (
    <header data-header-style="classic" className={`sticky ${IS_TEST_ENV ? 'top-9 md:top-8' : 'top-0'} z-40 bg-white border-b border-[#EDE7DD]`}>
      {headerLayoutConfig.bandOrder.map((band) => {
        if (band === 'announcement') return classicAnnouncementBand;
        if (band === 'main') return classicMainBand;
        if (band === 'menu') return classicMenuBand;
        if (band === 'trust') return classicTrustBand;
        return null;
      })}
      {/* 5. Mobile Slide-Out Drawer (shared, lg:hidden preserved for Style 1) */}
      {renderNavigationDrawer(false)}
    </header>
  );
};
