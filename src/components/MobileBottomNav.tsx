import React, { useState, useEffect, useRef } from 'react';
import {
  Home,
  LayoutGrid,
  Search,
  ShoppingCart,
  LogIn,
  User,
  X,
  ChevronRight,
  ChevronDown,
  ArrowRight,
  Heart,
  Truck,
  Phone,
  ListTree,
  ShoppingBag,
  Tag,
  Sparkles,
} from 'lucide-react';
import { Category, Product, CustomerRecord, StaffUser, SiteSettings } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { SmartSearchBar } from './SmartSearchBar';
import { countProductsForCategory } from '../utils/storefrontHelpers';
import { useHistoryModal } from '../utils/navigationHistory';
import { resolvePageBlocks } from '../utils/storePageBuilder';

interface MobileBottomNavProps {
  currentView: string;
  cartCount: number;
  wishlistCount?: number;
  currentCustomer?: CustomerRecord | null;
  currentStaff?: StaffUser | null;
  isCartOpen?: boolean;
  siteSettings?: SiteSettings;
  onNavigate: (view: string) => void;
  onOpenCart: () => void;
  onOpenWishlist?: () => void;
  onOpenCustomerAuth: () => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  onSelectCategory: (cat: string, subcategory?: string, subSubcategory?: string) => void;
  categories: Category[];
  products: Product[];
  onOpenProductDetail: (product: Product) => void;
  onAddToCart?: (product: Product, quantity: number) => void;
  onBuyNow?: (product: Product, quantity: number) => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentView,
  cartCount,
  wishlistCount = 0,
  currentCustomer,
  isCartOpen = false,
  siteSettings,
  onNavigate,
  onOpenCart,
  onOpenWishlist,
  onOpenCustomerAuth,
  searchQuery,
  setSearchQuery,
  onSelectCategory,
  categories,
  products,
  onOpenProductDetail,
  onAddToCart,
  onBuyNow,
}) => {
  const { t } = useLanguage();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(false);
  const navButtons = React.useMemo(
    () => resolvePageBlocks('mobileNav', siteSettings).filter((b) => b.enabled !== false),
    [siteSettings]
  );

  useHistoryModal(isSearchOpen, () => setIsSearchOpen(false), 'mobile-bottom-search');
  useHistoryModal(isCategoriesOpen, () => setIsCategoriesOpen(false), 'mobile-bottom-categories');
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [categoryFilter, setCategoryFilter] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const toggleCategoryExpand = (catId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedCategories((prev) => ({
      ...prev,
      [catId]: !prev[catId],
    }));
  };

  useEffect(() => {
    if (isSearchOpen) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 150);
    }
  }, [isSearchOpen]);

  useEffect(() => {
    if (isSearchOpen || isCategoriesOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isSearchOpen, isCategoriesOpen]);

  const filteredCategories = React.useMemo(() => {
    const q = categoryFilter.trim().toLowerCase();
    const sorted = [...categories]
      .filter((c) => !c.hidden)
      .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
      .map((c) => ({
        ...c,
        subcategories: (c.subcategories || []).filter((s) => typeof s === 'string' || !s.hidden),
      }));
    const hideEmpty = Boolean(siteSettings?.hideEmptyCategoriesInStorefront);
    const nonEmpty =
      hideEmpty && products && products.length > 0
        ? sorted.filter((c) => countProductsForCategory(products, c.name) > 0)
        : sorted;
    if (!q) return nonEmpty;
    return nonEmpty.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.banglaName && c.banglaName.toLowerCase().includes(q))
    );
  }, [categoryFilter, categories, products, siteSettings?.hideEmptyCategoriesInStorefront]);

  const isHomeActive = currentView === 'home';
  const isShopActive = currentView === 'shop';
  const isAccountActive =
    currentView === 'customer-dashboard' ||
    currentView === 'auth' ||
    currentView === 'login' ||
    currentView === 'register';

  return (
    <>
      {navButtons.length > 0 && (
        <nav
          aria-label="Mobile Navigation"
          className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-white/95 backdrop-blur-md border-t border-[#EDE7DD] shadow-[0_-4px_20px_-4px_rgba(27,27,27,0.08)] select-none pb-[env(safe-area-inset-bottom,0px)]"
        >
          <div className="flex items-center justify-around h-15 px-1.5">
            {navButtons.map((btn) => {
              const action = btn.mobileNavAction || 'shop';
              const customLabel = (btn.nameBn || '').trim();

              const isActive =
                (action === 'shop' && isShopActive && !isSearchOpen && !isCategoriesOpen && !isCartOpen) ||
                (action === 'search' && isSearchOpen) ||
                (action === 'categories' && isCategoriesOpen) ||
                (action === 'home' && isHomeActive && !isSearchOpen && !isCategoriesOpen && !isCartOpen) ||
                (action === 'cart' && isCartOpen && !isSearchOpen && !isCategoriesOpen) ||
                (action === 'account' && isAccountActive && !isSearchOpen && !isCategoriesOpen && !isCartOpen) ||
                (action === 'track' && currentView === 'track-order') ||
                (action === 'contact' && currentView === 'contact');

              const handlePress = () => {
                if (action === 'search') {
                  setIsCategoriesOpen(false);
                  setIsSearchOpen((prev) => !prev);
                  return;
                }
                if (action === 'categories') {
                  setIsSearchOpen(false);
                  setIsCategoriesOpen((prev) => !prev);
                  return;
                }
                setIsSearchOpen(false);
                setIsCategoriesOpen(false);
                if (action === 'shop') {
                  onNavigate('all-products');
                  window.scrollTo({ top: 0, behavior: 'instant' });
                } else if (action === 'home') {
                  onNavigate('home');
                  window.scrollTo({ top: 0, behavior: 'instant' });
                } else if (action === 'cart') {
                  onOpenCart();
                } else if (action === 'account') {
                  if (currentCustomer) onNavigate('customer-dashboard');
                  else onOpenCustomerAuth();
                } else if (action === 'track') {
                  onNavigate('track-order');
                  window.scrollTo({ top: 0, behavior: 'instant' });
                } else if (action === 'contact') {
                  onNavigate('contact');
                  window.scrollTo({ top: 0, behavior: 'instant' });
                } else if (action === 'wishlist') {
                  if (onOpenWishlist) onOpenWishlist();
                  else onNavigate('wishlist');
                }
              };

              const labelText =
                action === 'account'
                  ? currentCustomer
                    ? customLabel && customLabel !== 'প্রোফাইল / লগইন'
                      ? customLabel
                      : t('প্রোফাইল', 'Account')
                    : customLabel && customLabel !== 'প্রোফাইল / লগইন'
                    ? customLabel
                    : t('লগইন', 'Login')
                  : customLabel || action;

              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={handlePress}
                  className={`flex-1 flex flex-col items-center justify-center py-1 relative transition-colors cursor-pointer min-w-0 ${
                    isActive ? 'text-[#0E6B5C] font-bold' : 'text-[#5C5A57]'
                  }`}
                >
                  {isActive && (
                    <span className="absolute top-0 w-8 h-0.5 bg-[#0E6B5C] rounded-full" />
                  )}

                  {(() => {
                    const iconKey = btn.mobileNavIcon;
                    const customIconNode =
                      iconKey && iconKey !== 'auto'
                        ? iconKey === 'home' ? <Home className="w-5 h-5 mb-0.5" />
                        : iconKey === 'shop' ? <ShoppingBag className="w-5 h-5 mb-0.5" />
                        : iconKey === 'search' ? <Search className="w-5 h-5 mb-0.5" />
                        : iconKey === 'cart' ? <ShoppingCart className="w-5 h-5 mb-0.5" />
                        : iconKey === 'user' ? <User className="w-5 h-5 mb-0.5" />
                        : iconKey === 'grid' ? <LayoutGrid className="w-5 h-5 mb-0.5" />
                        : iconKey === 'truck' ? <Truck className="w-5 h-5 mb-0.5" />
                        : iconKey === 'phone' ? <Phone className="w-5 h-5 mb-0.5" />
                        : iconKey === 'heart' ? <Heart className="w-5 h-5 mb-0.5" />
                        : iconKey === 'tag' ? <Tag className="w-5 h-5 mb-0.5" />
                        : iconKey === 'sparkles' ? <Sparkles className="w-5 h-5 mb-0.5" />
                        : null
                        : null;

                    if (customIconNode) {
                      if (action === 'cart') {
                        return (
                          <div className="relative">
                            {customIconNode}
                            {cartCount > 0 && (
                              <span className="absolute -top-1.5 -right-2.5 bg-[#0E6B5C] text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                                {cartCount > 99 ? '99+' : cartCount}
                              </span>
                            )}
                          </div>
                        );
                      }
                      if (action === 'wishlist') {
                        return (
                          <div className="relative">
                            {customIconNode}
                            {wishlistCount > 0 && (
                              <span className="absolute -top-1.5 -right-2.5 bg-[#0E6B5C] text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                                {wishlistCount > 99 ? '99+' : wishlistCount}
                              </span>
                            )}
                          </div>
                        );
                      }
                      return customIconNode;
                    }

                    return (
                      <>
                        {action === 'shop' && <LayoutGrid className="w-5 h-5 mb-0.5" />}
                        {action === 'search' && <Search className="w-5 h-5 mb-0.5" />}
                        {action === 'home' && <Home className="w-5 h-5 mb-0.5" />}
                        {action === 'categories' && <ListTree className="w-5 h-5 mb-0.5" />}
                        {action === 'track' && <Truck className="w-5 h-5 mb-0.5" />}
                        {action === 'contact' && <Phone className="w-5 h-5 mb-0.5" />}
                        {action === 'cart' && (
                          <div className="relative">
                            <ShoppingCart className="w-5 h-5 mb-0.5" />
                            {cartCount > 0 && (
                              <span className="absolute -top-1.5 -right-2.5 bg-[#0E6B5C] text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                                {cartCount > 99 ? '99+' : cartCount}
                              </span>
                            )}
                          </div>
                        )}
                        {action === 'wishlist' && (
                          <div className="relative">
                            <Heart className="w-5 h-5 mb-0.5" />
                            {wishlistCount > 0 && (
                              <span className="absolute -top-1.5 -right-2.5 bg-[#0E6B5C] text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                                {wishlistCount > 99 ? '99+' : wishlistCount}
                              </span>
                            )}
                          </div>
                        )}
                        {action === 'account' &&
                          (currentCustomer ? (
                            <div className="w-5 h-5 rounded-full bg-[#0E6B5C] text-white flex items-center justify-center mb-0.5 text-[10px] font-bold">
                              {currentCustomer.name ? (
                                currentCustomer.name.charAt(0).toUpperCase()
                              ) : (
                                <User className="w-3.5 h-3.5" />
                              )}
                            </div>
                          ) : (
                            <LogIn className="w-5 h-5 mb-0.5" />
                          ))}
                      </>
                    );
                  })()}

                  <span className="text-[10px] tracking-tight leading-none truncate max-w-[64px]">
                    {labelText}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Mobile Search Sheet */}
      {isSearchOpen && (
        <div className="fixed top-0 left-0 right-0 bottom-15 sm:bottom-16 z-40 md:hidden flex flex-col justify-start animate-in fade-in duration-200">
          <div
            className="absolute inset-0 bg-[#1B1B1B]/45 backdrop-blur-xs"
            onClick={() => setIsSearchOpen(false)}
          />
          <div className="relative bg-white rounded-b-2xl max-h-[84vh] flex flex-col shadow-xl z-10 animate-in slide-in-from-top duration-300 border-b border-[#EDE7DD] overflow-hidden">
            <SmartSearchBar
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              products={products}
              categories={categories}
              onNavigate={onNavigate}
              onSelectCategory={(cat, sub, subSub) => {
                onSelectCategory(cat, sub, subSub);
                setIsSearchOpen(false);
              }}
              onOpenProductDetail={(prod) => {
                onOpenProductDetail(prod);
                setIsSearchOpen(false);
              }}
              onAddToCart={onAddToCart}
              onBuyNow={(prod, qty) => {
                if (onBuyNow) onBuyNow(prod, qty);
                setIsSearchOpen(false);
              }}
              variant="mobile-sheet"
              onCloseMobileSheet={() => setIsSearchOpen(false)}
              autoFocus={true}
            />
            <div className="py-1.5 flex justify-center shrink-0 border-t border-[#EDE7DD] bg-[#FAF6F0]">
              <div className="w-10 h-1 bg-[#EDE7DD] rounded-full" />
            </div>
          </div>
        </div>
      )}

      {/* Mobile Categories Drawer */}
      {isCategoriesOpen && (
        <div className="fixed inset-0 z-[100] md:hidden flex animate-in fade-in duration-200">
          <div
            className="fixed inset-0 bg-[#1B1B1B]/45 backdrop-blur-xs transition-opacity"
            onClick={() => setIsCategoriesOpen(false)}
          />

          <div className="relative w-[85%] max-w-[320px] h-full bg-white shadow-2xl z-10 flex flex-col animate-in slide-in-from-left duration-300 border-r border-[#EDE7DD]">
            <div className="p-4 border-b border-[#EDE7DD] flex items-center justify-between bg-[#FAF6F0] shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#0E6B5C] text-white flex items-center justify-center">
                  <LayoutGrid className="w-4 h-4" />
                </div>
                <h3 className="sf-serif font-bold text-base text-[#1B1B1B] leading-tight">
                  {t('ক্যাটাগরি', 'Categories')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCategoriesOpen(false)}
                className="w-8 h-8 rounded-xl bg-white border border-[#EDE7DD] flex items-center justify-center text-[#5C5A57] hover:text-[#1B1B1B] transition-colors cursor-pointer"
                title="Close Categories"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-[#EDE7DD] bg-white shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#9A968F]" />
                <input
                  type="text"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  placeholder={t('ক্যাটাগরি খুঁজুন...', 'Filter categories...')}
                  className="w-full pl-8 pr-3 py-2 bg-[#FAF6F0] rounded-xl text-xs text-[#1B1B1B] placeholder-[#9A968F] border border-[#EDE7DD]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2 scrollbar-thin">
              <button
                type="button"
                onClick={() => {
                  onSelectCategory('All', 'All', 'All');
                  setIsCategoriesOpen(false);
                }}
                className="w-full flex items-center justify-between p-3 rounded-xl bg-[#FAF6F0] hover:bg-[#ECF5F3] border border-[#EDE7DD] text-left transition-colors cursor-pointer group"
              >
                <span className="text-xs font-bold text-[#1B1B1B] group-hover:text-[#0E6B5C]">
                  {t('সকল পণ্য দেখুন', 'All Products')}
                </span>
                <ChevronRight className="w-4 h-4 text-[#0E6B5C] shrink-0" />
              </button>

              {filteredCategories.map((cat) => {
                const isExpanded = !!expandedCategories[cat.id];
                const hasSubcategories = !!cat.subcategories && cat.subcategories.length > 0;
                const prodCount = countProductsForCategory(products, cat.name);

                return (
                  <div key={cat.id} className="rounded-xl border border-[#EDE7DD] overflow-hidden bg-white">
                    <div className="flex items-center justify-between p-2.5 hover:bg-[#FAF6F0] transition-colors">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectCategory(cat.name, 'All', 'All');
                          setIsCategoriesOpen(false);
                        }}
                        className="flex-1 flex items-center justify-between text-left group cursor-pointer min-w-0 pr-2"
                      >
                        <div className="min-w-0">
                          <h4 className="sf-sans text-xs font-bold text-[#1B1B1B] group-hover:text-[#0E6B5C] truncate">
                            {cat.name}
                          </h4>
                          {prodCount > 0 && (
                            <span className="text-[10px] text-[#9A968F]">
                              {prodCount} {t('টি পণ্য', 'items')}
                            </span>
                          )}
                        </div>
                      </button>

                      {hasSubcategories && (
                        <button
                          type="button"
                          onClick={(e) => toggleCategoryExpand(cat.id, e)}
                          className="p-1.5 text-[#5C5A57] hover:text-[#0E6B5C] rounded-lg transition-all cursor-pointer shrink-0"
                          title="Toggle Subcategories"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-[#0E6B5C]" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-[#9A968F]" />
                          )}
                        </button>
                      )}
                    </div>

                    {hasSubcategories && isExpanded && (
                      <div className="pl-4 pr-2 py-2 space-y-1 bg-[#FAF6F0] border-t border-[#EDE7DD]">
                        {cat.subcategories!.map((subItem, sIdx) => {
                          const subName = typeof subItem === 'string' ? subItem : subItem.name;
                          const subSubs = typeof subItem === 'object' && subItem.subSubcategories ? subItem.subSubcategories : [];
                          return (
                            <div key={sIdx} className="py-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectCategory(cat.name, subName, 'All');
                                  setIsCategoriesOpen(false);
                                }}
                                className="w-full text-left text-xs font-semibold text-[#5C5A57] hover:text-[#0E6B5C] py-1 px-2 rounded-lg hover:bg-white transition-colors cursor-pointer flex items-center justify-between"
                              >
                                <span>{subName}</span>
                                <ChevronRight className="w-3 h-3 text-[#9A968F]" />
                              </button>
                              {subSubs.length > 0 && (
                                <div className="flex flex-wrap gap-1 pl-2 pr-1 pt-1 pb-0.5">
                                  {subSubs.map((child, cIdx) => (
                                    <button
                                      key={cIdx}
                                      type="button"
                                      onClick={() => {
                                        onSelectCategory(cat.name, subName, child);
                                        setIsCategoriesOpen(false);
                                      }}
                                      className="text-[10px] text-[#0E6B5C] bg-white hover:bg-[#ECF5F3] px-2 py-0.5 rounded-lg border border-[#0E6B5C]/40 transition-colors cursor-pointer"
                                    >
                                      {child}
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
            </div>

            <div className="p-3 border-t border-[#EDE7DD] bg-[#FAF6F0] shrink-0">
              <button
                type="button"
                onClick={() => {
                  onSelectCategory('All', 'All', 'All');
                  setIsCategoriesOpen(false);
                }}
                className="w-full py-2.5 bg-[#0E6B5C] hover:bg-[#0B564A] text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <span>{t('সব পণ্য দেখুন', 'Browse All Products')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
