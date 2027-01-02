import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  X,
  Clock,
  TrendingUp,
  ArrowRight,
  ShoppingCart,
  ShoppingBag,
  Check,
  Star,
  Trash2,
  SlidersHorizontal,
  CornerDownLeft,
  Package,
  ChevronRight,
} from 'lucide-react';
import { Product, Category, SiteSettings, WebsiteSettings } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { getOptimizedImageUrl } from '../utils/imageOptimizer';
import {
  getRecentSearches,
  addRecentSearch,
  removeRecentSearch,
  clearRecentSearches,
  getRecentSearchProductIds,
  addRecentSearchProductId,
  clearRecentSearchProducts,
  searchProductsSmart,
} from '../utils/smartSearch';

const formatBDT = (amount: number) => `৳ ${Number(amount || 0).toLocaleString('en-BD')}`;

interface SmartSearchBarProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  products: Product[];
  categories: Category[];
  onNavigate: (view: string) => void;
  onSelectCategory: (cat: string, subcategory?: string, subSubcategory?: string) => void;
  onOpenProductDetail?: (product: Product) => void;
  onAddToCart?: (product: Product, quantity: number) => void;
  onBuyNow?: (product: Product, quantity: number) => void;
  variant?: 'desktop' | 'mobile-header' | 'mobile-sheet';
  onCloseMobileSheet?: () => void;
  autoFocus?: boolean;
  placeholder?: string;
  siteSettings?: WebsiteSettings | SiteSettings;
}

export const SmartSearchBar: React.FC<SmartSearchBarProps> = ({
  searchQuery,
  setSearchQuery,
  products = [],
  categories = [],
  onNavigate,
  onSelectCategory,
  onOpenProductDetail,
  onAddToCart,
  onBuyNow,
  variant = 'desktop',
  siteSettings,
  onCloseMobileSheet,
  autoFocus = false,
  placeholder,
}) => {
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = useState(variant === 'mobile-sheet');
  const [activeCatFilter, setActiveCatFilter] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'relevance' | 'price-asc' | 'price-desc' | 'rating'>('relevance');
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => getRecentSearches());
  const [recentProductIds, setRecentProductIds] = useState<string[]>(() => getRecentSearchProductIds());
  const [addedProductId, setAddedProductId] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const syncRecents = () => {
      setRecentSearches(getRecentSearches());
      setRecentProductIds(getRecentSearchProductIds());
    };
    window.addEventListener('kenax-recent-search-updated', syncRecents);
    window.addEventListener('storage', syncRecents);
    return () => {
      window.removeEventListener('kenax-recent-search-updated', syncRecents);
      window.removeEventListener('storage', syncRecents);
    };
  }, []);

  useEffect(() => {
    if (autoFocus) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    }
  }, [autoFocus]);

  useEffect(() => {
    setActiveCatFilter('All');
    setHighlightedIndex(-1);
  }, [searchQuery]);

  useEffect(() => {
    if (variant === 'mobile-sheet') return;

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        !(document.activeElement as HTMLElement)?.isContentEditable
      ) {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside, { passive: true });
    if (variant === 'desktop') {
      document.addEventListener('keydown', handleGlobalKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      if (variant === 'desktop') {
        document.removeEventListener('keydown', handleGlobalKeyDown);
      }
    };
  }, [variant]);

  const searchResult = useMemo(() => {
    return searchProductsSmart(searchQuery, products, categories, {
      categoryFilter: activeCatFilter,
      sortBy,
      limit: 10,
    });
  }, [searchQuery, products, categories, activeCatFilter, sortBy]);

  const availableResultCategories = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const baseResult = searchProductsSmart(searchQuery, products, categories, {
      categoryFilter: 'All',
      limit: 50,
    });
    const counts = new Map<string, number>();
    baseResult.products.forEach((p) => {
      if (p.category) {
        counts.set(p.category, (counts.get(p.category) || 0) + 1);
      }
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));
  }, [searchQuery, products, categories]);

  const recentProducts = useMemo(() => {
    if (!recentProductIds.length || !products.length) return [];
    return recentProductIds
      .map((id) => products.find((p) => p.id === id))
      .filter((p): p is Product => Boolean(p))
      .slice(0, 4);
  }, [recentProductIds, products]);

  // Fashion & home suggestion keywords matching KenaX BD catalog
  const popularSuggestions = useMemo(() => {
    return [
      'Three Piece',
      'Gown',
      'Panjabi',
      'Bedsheet',
      'Kurti',
      'Cotton',
      'Under 1500',
      'Dupatta',
    ];
  }, []);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = searchQuery.trim();
    const lower = trimmed.toLowerCase();

    if (lower === '/admin' || lower === '/admin-dashboard' || lower === '/admin-portal') {
      setSearchQuery('');
      setIsOpen(false);
      onCloseMobileSheet?.();
      onNavigate('admin');
      return;
    }

    if (highlightedIndex >= 0 && highlightedIndex < searchResult.products.length) {
      handleSelectProduct(searchResult.products[highlightedIndex]);
      return;
    }

    if (trimmed) {
      addRecentSearch(trimmed);
      try {
        void import('../utils/pixelTracker')
          .then((m) => m.trackPixelSearch(trimmed, searchResult.products.length, siteSettings as SiteSettings | undefined))
          .catch(() => {});
      } catch {}
    }
    setIsOpen(false);
    onCloseMobileSheet?.();
    onNavigate('shop');
  };

  const handleSelectProduct = (product: Product) => {
    if (searchQuery.trim()) {
      addRecentSearch(searchQuery.trim());
    }
    addRecentSearchProductId(product.id);
    setIsOpen(false);
    onCloseMobileSheet?.();
    if (onOpenProductDetail) {
      onOpenProductDetail(product);
    } else {
      setSearchQuery(product.name);
      onNavigate('shop');
    }
  };

  const handleOrderProductNow = (e: React.MouseEvent, product: Product) => {
    e.stopPropagation();
    if (searchQuery.trim()) {
      addRecentSearch(searchQuery.trim());
    }
    addRecentSearchProductId(product.id);
    setIsOpen(false);
    onCloseMobileSheet?.();
    if (onBuyNow) {
      onBuyNow(product, 1);
    } else if (onOpenProductDetail) {
      onOpenProductDetail(product);
    }
  };

  const handleQuickAddToCart = (e: React.MouseEvent, product: Product) => {
    e.stopPropagation();
    if (onAddToCart) {
      onAddToCart(product, 1);
      setAddedProductId(product.id);
      setTimeout(() => {
        setAddedProductId((prev) => (prev === product.id ? null : prev));
      }, 1400);
    }
  };

  const handleApplySuggestion = (keyword: string) => {
    setSearchQuery(keyword);
    addRecentSearch(keyword);
    inputRef.current?.focus();
    setIsOpen(true);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const itemsCount = searchResult.products.length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIsOpen(true);
      if (itemsCount > 0) {
        setHighlightedIndex((prev) => (prev + 1) % itemsCount);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIsOpen(true);
      if (itemsCount > 0) {
        setHighlightedIndex((prev) => (prev <= 0 ? itemsCount - 1 : prev - 1));
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      inputRef.current?.blur();
    }
  };

  const renderHighlightedText = (text: string, query: string) => {
    const cleanQ = (searchResult.cleanedKeyword || query).trim();
    if (!cleanQ || cleanQ.length < 2) return text;
    const escaped = cleanQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
    return (
      <>
        {parts.map((part, i) =>
          part.toLowerCase() === cleanQ.toLowerCase() ? (
            <span
              key={i}
              className="text-[#0E6B5C] font-bold underline decoration-[#0E6B5C]/40 underline-offset-2"
            >
              {part}
            </span>
          ) : (
            <React.Fragment key={i}>{part}</React.Fragment>
          )
        )}
      </>
    );
  };

  const hasQuery = searchQuery.trim().length > 0 && !searchQuery.trim().startsWith('/');

  const renderSearchPanelContent = () => (
    <div className="flex flex-col max-h-[76vh] md:max-h-[540px] overflow-hidden bg-white text-[#1B1B1B]">
      {!hasQuery ? (
        <div className="p-4 sm:p-5 overflow-y-auto space-y-5 scrollbar-thin">
          {recentSearches.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5C5A57]">
                  <Clock className="w-3.5 h-3.5 text-[#0E6B5C]" />
                  <span>{t('সাম্প্রতিক সার্চ', 'Recent Searches')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setRecentSearches(clearRecentSearches())}
                  className="text-[11px] font-semibold text-[#9A968F] hover:text-[#0E6B5C] flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{t('সব মুছুন', 'Clear All')}</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {recentSearches.map((item) => (
                  <div
                    key={item}
                    className="group inline-flex items-center bg-[#FAF6F0] hover:bg-[#ECF5F3] border border-[#EDE7DD] hover:border-[#0E6B5C] rounded-xl transition-all"
                  >
                    <button
                      type="button"
                      onClick={() => handleApplySuggestion(item)}
                      className="pl-2.5 pr-1.5 py-1 text-xs font-medium text-[#1B1B1B] group-hover:text-[#0E6B5C] flex items-center gap-1.5 cursor-pointer"
                    >
                      <Clock className="w-3 h-3 text-[#9A968F] group-hover:text-[#0E6B5C] shrink-0" />
                      <span className="truncate max-w-[180px]">{item}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRecentSearches(removeRecentSearch(item));
                      }}
                      className="pr-2 pl-1 py-1 text-[#9A968F] hover:text-[#1B1B1B] transition-colors cursor-pointer"
                      title={t('মুছে ফেলুন', 'Remove')}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {recentProducts.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5C5A57]">
                  <Package className="w-3.5 h-3.5 text-[#0E6B5C]" />
                  <span>{t('সম্প্রতি দেখা পণ্য', 'Recently Viewed')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearRecentSearchProducts();
                    setRecentProductIds([]);
                  }}
                  className="text-[11px] font-semibold text-[#9A968F] hover:text-[#0E6B5C] transition-colors cursor-pointer"
                >
                  {t('মুছুন', 'Clear')}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {recentProducts.map((prod) => (
                  <div
                    key={`recent-${prod.id}`}
                    onClick={() => handleSelectProduct(prod)}
                    className="flex items-center gap-2.5 p-2 rounded-xl border border-[#EDE7DD] hover:border-[#0E6B5C] bg-[#FAF6F0]/60 hover:bg-white transition-all cursor-pointer group"
                  >
                    <div className="w-11 h-11 rounded-lg bg-[#FAF6F0] border border-[#EDE7DD] shrink-0 overflow-hidden">
                      <img
                        src={getOptimizedImageUrl(prod.images?.[0], 120)}
                        alt={prod.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-[#1B1B1B] truncate group-hover:text-[#0E6B5C]">
                        {prod.name}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs font-bold text-[#0E6B5C] tabular-nums">
                          {formatBDT(prod.price)}
                        </span>
                        {prod.stock > 0 && onBuyNow && (
                          <button
                            type="button"
                            onClick={(e) => handleOrderProductNow(e, prod)}
                            className="text-[11px] font-semibold text-[#5C5A57] hover:text-[#0E6B5C] underline underline-offset-2 cursor-pointer"
                          >
                            {t('অর্ডার করুন', 'Order Now')}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5C5A57] mb-2.5">
              <TrendingUp className="w-3.5 h-3.5 text-[#0E6B5C]" />
              <span>{t('জনপ্রিয় সার্চ', 'Popular Searches')}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {popularSuggestions.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => handleApplySuggestion(kw)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-[#0E6B5C]/40 hover:bg-[#0E6B5C] hover:text-white hover:border-[#0E6B5C] text-[#0E6B5C] text-xs font-semibold transition-colors cursor-pointer"
                >
                  {kw}
                </button>
              ))}
            </div>
          </div>

          {categories.length > 0 && (
            <div className="pt-3 border-t border-[#EDE7DD]">
              <p className="text-[11px] font-semibold text-[#9A968F] mb-2">
                {t('ক্যাটাগরি অনুযায়ী খুঁজুন', 'Browse by Category')}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {categories.slice(0, 6).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onCloseMobileSheet?.();
                      onSelectCategory(cat.name, 'All', 'All');
                    }}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#FAF6F0] hover:bg-[#ECF5F3] border border-[#EDE7DD] hover:border-[#0E6B5C] text-xs font-semibold text-[#1B1B1B] hover:text-[#0E6B5C] transition-colors cursor-pointer group"
                  >
                    <span className="truncate">{cat.name}</span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#9A968F] group-hover:text-[#0E6B5C] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="px-4 py-2.5 bg-[#FAF6F0] border-b border-[#EDE7DD] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-xs text-[#5C5A57]">
              <span className="font-bold text-[#1B1B1B] tabular-nums">
                {searchResult.totalMatches}
              </span>
              <span>{t('টি পণ্য পাওয়া গেছে', 'products found')}</span>
              {searchResult.detectedMaxPrice !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#0E6B5C]">
                    {t(`সর্বোচ্চ ৳${searchResult.detectedMaxPrice}`, `Under ৳${searchResult.detectedMaxPrice}`)}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#9A968F] hidden sm:inline" />
              <div className="flex items-center bg-white p-0.5 rounded-xl border border-[#EDE7DD] text-[11px] font-semibold">
                {(
                  [
                    { id: 'relevance', label: t('সেরা মিল', 'Best Match') },
                    { id: 'price-asc', label: t('কম দাম', 'Low Price') },
                    { id: 'price-desc', label: t('বেশি দাম', 'High Price') },
                    { id: 'rating', label: t('রেটিং', 'Top Rated') },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSortBy(opt.id)}
                    className={`px-2 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      sortBy === opt.id
                        ? 'bg-[#0E6B5C] text-white'
                        : 'text-[#5C5A57] hover:text-[#1B1B1B]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {availableResultCategories.length > 1 && (
            <div className="px-4 py-2 border-b border-[#EDE7DD] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 bg-white">
              <button
                type="button"
                onClick={() => setActiveCatFilter('All')}
                className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                  activeCatFilter === 'All'
                    ? 'bg-[#0E6B5C] text-white border-[#0E6B5C]'
                    : 'bg-white text-[#0E6B5C] border-[#0E6B5C]/40 hover:bg-[#ECF5F3]'
                }`}
              >
                {t('সব ক্যাটাগরি', 'All')}
              </button>
              {availableResultCategories.map((cat) => (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => setActiveCatFilter(cat.name)}
                  className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                    activeCatFilter === cat.name
                      ? 'bg-[#0E6B5C] text-white border-[#0E6B5C]'
                      : 'bg-white text-[#0E6B5C] border-[#0E6B5C]/40 hover:bg-[#ECF5F3]'
                  }`}
                >
                  {cat.name} ({cat.count})
                </button>
              ))}
            </div>
          )}

          <div className="flex-1 overflow-y-auto divide-y divide-[#EDE7DD] scrollbar-thin">
            {searchResult.products.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-3">
                <div className="w-12 h-12 rounded-xl bg-[#FAF6F0] text-[#0E6B5C] flex items-center justify-center mx-auto border border-[#EDE7DD]">
                  <Search className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#1B1B1B]">
                    {t(`"${searchQuery}" দিয়ে কোনো পণ্য পাওয়া যায়নি`, `No products found for "${searchQuery}"`)}
                  </p>
                  <p className="text-xs text-[#5C5A57] mt-1">
                    {t(
                      'অন্য কোনো নাম বা ক্যাটাগরি দিয়ে চেষ্টা করুন',
                      'Try searching with a different product name or category'
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                  {popularSuggestions.slice(0, 5).map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => handleApplySuggestion(kw)}
                      className="px-2.5 py-1 rounded-xl bg-white border border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] text-xs font-semibold transition-colors cursor-pointer"
                    >
                      {kw}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              searchResult.products.map((product, index) => {
                const isHighlighted = index === highlightedIndex;
                const isOutOfStock = product.stock <= 0;
                const hasDiscount = Boolean(product.originalPrice && product.originalPrice > product.price);
                const discountPercent = hasDiscount
                  ? Math.round(((product.originalPrice! - product.price) / product.originalPrice!) * 100)
                  : 0;
                const isJustAdded = addedProductId === product.id;

                return (
                  <div
                    key={product.id}
                    onClick={() => handleSelectProduct(product)}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    className={`p-3 sm:px-4 sm:py-3 flex items-center gap-3 sm:gap-3.5 transition-colors cursor-pointer group ${
                      isHighlighted ? 'bg-[#FAF6F0]' : 'hover:bg-[#FAF6F0]/70'
                    }`}
                  >
                    <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD] shrink-0 overflow-hidden">
                      <img
                        src={getOptimizedImageUrl(product.images?.[0], 160)}
                        alt={product.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-150"
                      />
                      {discountPercent > 0 && (
                        <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-[#E9A426] text-[#1B1B1B] text-[9px] font-bold leading-none tabular-nums">
                          -{discountPercent}%
                        </span>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <h4 className="sf-sans text-xs sm:text-sm font-bold text-[#1B1B1B] group-hover:text-[#0E6B5C] truncate transition-colors">
                        {renderHighlightedText(product.name, searchQuery)}
                      </h4>

                      <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-[#5C5A57] mt-0.5">
                        <span className="truncate max-w-[140px]">{product.category}</span>
                        {product.rating > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5 text-[#1B1B1B] font-semibold tabular-nums">
                              <Star className="w-3 h-3 fill-[#E9A426] text-[#E9A426]" />
                              {product.rating.toFixed(1)}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className={isOutOfStock ? 'text-[#9A968F] font-semibold' : 'text-[#1E7A46] font-semibold'}>
                          {isOutOfStock ? t('স্টক আউট', 'Out of Stock') : t('স্টকে আছে', 'In Stock')}
                        </span>
                      </div>

                      <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-xs sm:text-sm font-bold text-[#0E6B5C] tabular-nums">
                          {formatBDT(product.price)}
                        </span>
                        {hasDiscount && (
                          <span className="text-[11px] text-[#9A968F] line-through tabular-nums">
                            {formatBDT(product.originalPrice!)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {onAddToCart && !isOutOfStock && (
                        <button
                          type="button"
                          onClick={(e) => handleQuickAddToCart(e, product)}
                          className={`p-2 rounded-xl border-[1.5px] transition-all cursor-pointer flex items-center justify-center ${
                            isJustAdded
                              ? 'bg-[#0E6B5C] border-[#0E6B5C] text-white'
                              : 'bg-white border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3]'
                          }`}
                          title={t('কার্টে যোগ করুন', 'Add to Cart')}
                        >
                          {isJustAdded ? <Check className="w-4 h-4" /> : <ShoppingCart className="w-4 h-4" />}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isOutOfStock}
                        onClick={(e) => handleOrderProductNow(e, product)}
                        className="px-3 py-2 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] disabled:opacity-45 text-white font-semibold text-xs transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                        <span>{t('অর্ডার করুন', 'Order Now')}</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {searchResult.products.length > 0 && (
            <div className="px-4 py-2.5 bg-[#FAF6F0] border-t border-[#EDE7DD] flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleSubmit()}
                className="text-xs font-bold text-[#0E6B5C] hover:underline flex items-center gap-1.5 cursor-pointer"
              >
                <span>
                  {t(
                    `সব ফলাফল দেখুন (${searchResult.totalMatches}টি পণ্য)`,
                    `View all ${searchResult.totalMatches} results`
                  )}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <div className="hidden sm:flex items-center gap-2 text-[11px] text-[#9A968F]">
                <span className="inline-flex items-center gap-1">
                  <CornerDownLeft className="w-3 h-3" />
                  <span>{t('বিস্তারিত দেখতে ক্লিক করুন', 'Click product to view details')}</span>
                </span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );

  if (variant === 'mobile-sheet') {
    return (
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-white">
        <div className="p-3 bg-white border-b border-[#EDE7DD] flex items-center gap-2 shrink-0">
          <form onSubmit={handleSubmit} className="flex-1 relative flex items-center">
            <Search className="w-4 h-4 absolute left-3.5 text-[#9A968F] pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder={
                placeholder?.trim() ||
                t('থ্রি-পিস, গাউন, পাঞ্জাবি বা পণ্য খুঁজুন...', 'Search three-piece, gowns, panjabi...')
              }
              className="w-full pl-9 pr-8 py-2.5 bg-[#FAF6F0] border border-[#EDE7DD] rounded-xl text-xs sm:text-sm text-[#1B1B1B] placeholder-[#9A968F] transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  inputRef.current?.focus();
                }}
                className="absolute right-2.5 text-[#9A968F] hover:text-[#1B1B1B] p-0.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </form>
          <button
            type="button"
            onClick={onCloseMobileSheet}
            className="px-3 py-2 text-xs font-semibold text-[#0E6B5C] shrink-0 cursor-pointer"
          >
            {t('বন্ধ করুন', 'Close')}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">{renderSearchPanelContent()}</div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative w-full min-w-0">
      <form onSubmit={handleSubmit} className="relative w-full flex items-center min-w-0">
        <div className="relative flex-1 flex items-center min-w-0">
          <Search className="w-4 h-4 absolute left-3.5 text-[#9A968F] pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onFocus={() => setIsOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (!isOpen) setIsOpen(true);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder={
              placeholder?.trim() ||
              t('পণ্য, ফ্যাশন বা ক্যাটাগরি খুঁজুন...', 'Search fashion, apparel, home essentials...')
            }
            className="w-full pl-9 lg:pl-10 pr-12 py-2 sm:py-2.5 rounded-l-xl border border-r-0 border-[#EDE7DD] bg-[#FAF6F0] focus:bg-white text-xs lg:text-sm text-[#1B1B1B] placeholder-[#9A968F] transition-all min-w-0"
          />

          {searchQuery ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                inputRef.current?.focus();
                setIsOpen(true);
              }}
              className="absolute right-2.5 p-1 rounded-lg text-[#9A968F] hover:text-[#1B1B1B] transition-colors cursor-pointer"
              title={t('মুছে ফেলুন', 'Clear search')}
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            variant === 'desktop' && (
              <span className="hidden lg:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-[#9A968F] border border-[#EDE7DD] rounded-md absolute right-2.5 pointer-events-none bg-white">
                /
              </span>
            )
          )}
        </div>

        <button
          type="submit"
          className="bg-[#0E6B5C] hover:bg-[#0B564A] text-white px-4 lg:px-5 py-2 sm:py-2.5 rounded-r-xl font-semibold text-xs lg:text-sm transition-colors flex items-center justify-center shrink-0 cursor-pointer border border-[#0E6B5C]"
        >
          <Search className="w-4 h-4 lg:mr-1.5" />
          <span className="hidden lg:inline whitespace-nowrap">{t('খুঁজুন', 'Search')}</span>
        </button>
      </form>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-2 w-full md:min-w-[540px] lg:min-w-[640px] bg-white rounded-xl shadow-[0_12px_36px_-6px_rgba(27,27,27,0.14)] border border-[#EDE7DD] z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          {renderSearchPanelContent()}
        </div>
      )}
    </div>
  );
};
