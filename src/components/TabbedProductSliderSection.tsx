import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Product, UserRole, HomeSliderSectionConfig, HomeProductTabSection } from '../types';
import { ProductCard, type ProductReviewStats } from './ProductCard';
import {
  type HomeCollectionTabDefinition,
  type HomeCollectionTabId,
  getProductsForHomeCollection,
  getProductsForTabSection,
} from '../utils/homeCollectionMatcher';
import { useLanguage } from '../context/LanguageContext';

export interface TabbedProductSliderSectionProps {
  sectionKey: 'section1' | 'section2';
  tabs: HomeCollectionTabDefinition[];
  sectionConfig?: HomeSliderSectionConfig;
  products: Product[];
  wishlist: Product[];
  reviewStatsByProductId?: Record<string, ProductReviewStats>;
  lowStockThreshold?: number;
  currentRole?: UserRole;
  isLoggedIn?: boolean;
  onAddToCart: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onBuyNow: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onQuickView: (product: Product) => void;
  onToggleWishlist: (product: Product) => void;
  onOpenCustomerAuth?: () => void;
  onViewAllCollection: (collectionId: HomeCollectionTabId) => void;
  maxSlidesPerTab?: number;
}

export const TabbedProductSliderSection: React.FC<TabbedProductSliderSectionProps> = React.memo(
  ({
    sectionKey,
    tabs,
    sectionConfig,
    products,
    wishlist,
    reviewStatsByProductId,
    lowStockThreshold = 5,
    currentRole,
    isLoggedIn,
    onAddToCart,
    onBuyNow,
    onQuickView,
    onToggleWishlist,
    onOpenCustomerAuth,
    onViewAllCollection,
    maxSlidesPerTab = 16,
  }) => {
    const { language, t } = useLanguage();
    const scrollTrackRef = useRef<HTMLDivElement | null>(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);

    // Master section toggle (default ON)
    const isSectionEnabled = sectionConfig?.enabled !== false;

    // Build visible tabs: use `sectionConfig.tabSections` if present, otherwise default `tabs`
    const visibleTabs = useMemo(() => {
      if (!isSectionEnabled) return [];
      const hiddenSet = new Set(
        (sectionConfig?.hiddenTabs || []).map((id) => id.trim().toLowerCase())
      );

      const configuredSections: HomeProductTabSection[] | undefined =
        Array.isArray(sectionConfig?.tabSections) && sectionConfig.tabSections.length > 0
          ? sectionConfig.tabSections
          : undefined;

      if (configuredSections) {
        return configuredSections
          .filter((sec) => sec && sec.enabled !== false && !hiddenSet.has(sec.id.toLowerCase()))
          .map((sec) => {
            const def = tabs.find((d) => d.id === sec.id);
            const rawName = (sec.nameBn || '').trim();
            const isDefaultUnchanged =
              def &&
              (!rawName ||
                rawName.toLowerCase() === def.defaultLabel.toLowerCase() ||
                rawName === def.defaultLabelBn);
            const localizedDefault = def
              ? language === 'bn'
                ? def.defaultLabelBn
                : def.defaultLabel
              : rawName || sec.id;
            const items = getProductsForTabSection(products, sec);
            const tabLimit =
              typeof sec.limit === 'number' && Number.isFinite(sec.limit) && sec.limit > 0
                ? Math.round(sec.limit)
                : maxSlidesPerTab;
            return {
              id: sec.id as HomeCollectionTabId,
              label: isDefaultUnchanged ? localizedDefault : rawName || localizedDefault,
              items,
              limit: tabLimit,
            };
          })
          .filter((tab) => tab.items.length > 0);
      }

      return tabs
        .filter((tab) => !hiddenSet.has(tab.id))
        .map((tab) => {
          const customLabel = sectionConfig?.tabLabels?.[tab.id]?.trim();
          const isDefaultUnchanged =
            !customLabel ||
            customLabel.toLowerCase() === tab.defaultLabel.toLowerCase() ||
            customLabel === tab.defaultLabelBn;
          const localizedDefault = language === 'bn' ? tab.defaultLabelBn : tab.defaultLabel;
          const items = getProductsForHomeCollection(products, tab.id);
          return {
            ...tab,
            label: isDefaultUnchanged ? localizedDefault : customLabel,
            items,
            limit: maxSlidesPerTab,
          };
        })
        .filter((tab) => tab.items.length > 0);
    }, [isSectionEnabled, sectionConfig, tabs, products, language, maxSlidesPerTab]);

    const [activeTabId, setActiveTabId] = useState<HomeCollectionTabId | null>(
      () => visibleTabs[0]?.id ?? null
    );

    // Keep activeTabId valid whenever visibleTabs changes
    useEffect(() => {
      if (visibleTabs.length === 0) {
        setActiveTabId(null);
        return;
      }
      if (!activeTabId || !visibleTabs.some((tab) => tab.id === activeTabId)) {
        setActiveTabId(visibleTabs[0].id);
      }
    }, [visibleTabs, activeTabId]);

    const activeTab = useMemo(
      () => visibleTabs.find((tab) => tab.id === activeTabId) || visibleTabs[0] || null,
      [visibleTabs, activeTabId]
    );

    const activeItems = useMemo(
      () => (activeTab ? activeTab.items.slice(0, activeTab.limit || maxSlidesPerTab) : []),
      [activeTab, maxSlidesPerTab]
    );

    const updateScrollArrows = useCallback(() => {
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        return;
      }
      const el = scrollTrackRef.current;
      if (!el) {
        setCanScrollLeft(false);
        setCanScrollRight(false);
        return;
      }
      const maxScrollLeft = el.scrollWidth - el.clientWidth;
      const nextLeft = el.scrollLeft > 4;
      const nextRight = maxScrollLeft - el.scrollLeft > 4;
      setCanScrollLeft((prev) => (prev === nextLeft ? prev : nextLeft));
      setCanScrollRight((prev) => (prev === nextRight ? prev : nextRight));
    }, []);

    // Reset slider position smoothly when switching tabs
    useEffect(() => {
      const el = scrollTrackRef.current;
      if (el) {
        el.scrollTo({ left: 0, behavior: 'auto' });
      }
      const rafId = window.requestAnimationFrame(updateScrollArrows);
      return () => window.cancelAnimationFrame(rafId);
    }, [activeTab?.id, activeItems.length, updateScrollArrows]);

    useEffect(() => {
      updateScrollArrows();
      window.addEventListener('resize', updateScrollArrows);
      return () => window.removeEventListener('resize', updateScrollArrows);
    }, [updateScrollArrows]);

    const handleSlide = (direction: 'left' | 'right') => {
      const el = scrollTrackRef.current;
      if (!el) return;
      const step = Math.max(280, Math.round(el.clientWidth * 0.78));
      el.scrollBy({
        left: direction === 'left' ? -step : step,
        behavior: 'smooth',
      });
    };

    if (!isSectionEnabled || visibleTabs.length === 0 || !activeTab) {
      return null;
    }

    return (
      <section
        data-testid={`home-tabbed-slider-${sectionKey}`}
        className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8"
      >
        {/* Header Bar: Tabs side-by-side + সব দেখুন action */}
        <div className="flex items-center justify-between gap-3 border-b border-[#EDE7DD] pb-3 mb-5">
          <div
            role="tablist"
            aria-label={sectionConfig?.title || activeTab.label}
            className="flex items-center gap-2 sm:gap-6 overflow-x-auto scrollbar-none min-w-0 -mb-[13px] pb-[11px]"
          >
            {visibleTabs.map((tab) => {
              const isActive = tab.id === activeTab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`home-slider-tab-${tab.id}`}
                  onClick={() => setActiveTabId(tab.id)}
                  className={`relative pb-2.5 px-1 text-base sm:text-xl lg:text-[22px] sf-serif font-bold tracking-tight transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E6B5C]/40 rounded-sm ${
                    isActive
                      ? 'text-[#1B1B1B]'
                      : 'text-[#8B867E] hover:text-[#1B1B1B]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    aria-hidden="true"
                    className={`absolute left-0 right-0 bottom-0 h-[2.5px] rounded-full transition-all duration-200 ${
                      isActive ? 'bg-[#0E6B5C] opacity-100 scale-x-100' : 'bg-transparent opacity-0 scale-x-50'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid={`home-slider-view-all-${sectionKey}`}
            onClick={() => onViewAllCollection(activeTab.id)}
            className="text-xs sm:text-sm font-semibold text-[#0E6B5C] hover:text-[#0B564A] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{t('সব দেখুন', 'View All')}</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Horizontal Product Slider — Desktop arrows on hover ONLY, NO dots, Mobile touch swipe */}
        <div className="relative group/slider">
          {/* Desktop Previous Arrow (appears on hover) */}
          {canScrollLeft && (
            <button
              type="button"
              onClick={() => handleSlide('left')}
              aria-label={t('আগের পণ্য', 'Previous products')}
              data-testid={`home-slider-prev-${sectionKey}`}
              className="hidden md:flex items-center justify-center absolute -left-3 lg:-left-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/95 border border-[#EDE7DD] text-[#1B1B1B] hover:border-[#0E6B5C] hover:text-[#0E6B5C] shadow-md opacity-0 group-hover/slider:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          {/* Desktop Next Arrow (appears on hover) */}
          {canScrollRight && (
            <button
              type="button"
              onClick={() => handleSlide('right')}
              aria-label={t('পরের পণ্য', 'Next products')}
              data-testid={`home-slider-next-${sectionKey}`}
              className="hidden md:flex items-center justify-center absolute -right-3 lg:-right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/95 border border-[#EDE7DD] text-[#1B1B1B] hover:border-[#0E6B5C] hover:text-[#0E6B5C] shadow-md opacity-0 group-hover/slider:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}

          {/* Scrollable Track */}
          <div
            ref={scrollTrackRef}
            onScroll={updateScrollArrows}
            data-testid={`home-slider-track-${sectionKey}`}
            className="flex items-stretch gap-3 sm:gap-5 overflow-x-auto scrollbar-none pb-2"
          >
            {activeItems.map((product, index) => (
              <div
                key={`${activeTab.id}_${product.id}_${index}`}
                className="w-[46.5%] min-w-[164px] sm:w-[calc(33.333%-13.5px)] lg:w-[calc(25%-15px)] shrink-0"
              >
                <ProductCard
                  product={product}
                  onAddToCart={onAddToCart}
                  onBuyNow={onBuyNow}
                  onQuickView={onQuickView}
                  onToggleWishlist={onToggleWishlist}
                  isWishlisted={wishlist.some((w) => w.id === product.id)}
                  currentRole={currentRole}
                  isLoggedIn={isLoggedIn}
                  onOpenCustomerAuth={onOpenCustomerAuth}
                  reviewStats={reviewStatsByProductId?.[product.id] || null}
                  lowStockThreshold={lowStockThreshold}
                />
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }
);
