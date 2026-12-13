import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { ChevronLeft, ChevronRight, PackageOpen } from 'lucide-react';
import type { Product, UserRole, Order } from '../types';
import { ProductCard, type ProductReviewStats } from './ProductCard';
import type { HomepageSectionConfig } from '../utils/homepageSectionsEngine';
import { getProductsForProductSliderSection } from '../utils/homeCollectionMatcher';
import { useLanguage } from '../context/LanguageContext';

export interface ProductSliderSectionProps {
  section: HomepageSectionConfig;
  products: Product[];
  orders?: Order[];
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
  onViewAll: (section: HomepageSectionConfig) => void;
}

export const ProductSliderSection: React.FC<ProductSliderSectionProps> = React.memo(
  ({
    section,
    products,
    orders,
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
    onViewAll,
  }) => {
    const { t } = useLanguage();
    const scrollTrackRef = useRef<HTMLDivElement | null>(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);

    const items = useMemo(
      () => getProductsForProductSliderSection(products, section.productSlider, orders),
      [products, section.productSlider, orders]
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

    useEffect(() => {
      const rafId = window.requestAnimationFrame(updateScrollArrows);
      window.addEventListener('resize', updateScrollArrows);
      return () => {
        window.cancelAnimationFrame(rafId);
        window.removeEventListener('resize', updateScrollArrows);
      };
    }, [items.length, updateScrollArrows]);

    const handleSlide = (direction: 'left' | 'right') => {
      const el = scrollTrackRef.current;
      if (!el) return;
      const step = Math.max(280, Math.round(el.clientWidth * 0.78));
      el.scrollBy({
        left: direction === 'left' ? -step : step,
        behavior: 'smooth',
      });
    };

    if (section.removed || section.enabled === false) {
      return null;
    }

    const headingText = (section.nameBn || '').trim() || 'পণ্য স্লাইডার';

    return (
      <section
        data-testid={`home-product-slider-${section.id}`}
        className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8"
      >
        {/* Header Bar: Exact section nameBn + সব দেখুন */}
        <div className="flex items-center justify-between gap-3 border-b border-[#EDE7DD] pb-3 mb-5">
          <div className="relative pb-2.5 -mb-[13px] min-w-0">
            <h2 className="text-base sm:text-xl lg:text-[22px] sf-serif font-bold tracking-tight text-[#1B1B1B] truncate">
              {headingText}
            </h2>
            <span
              aria-hidden="true"
              className="absolute left-0 right-0 bottom-0 h-[2.5px] rounded-full bg-[#0E6B5C]"
            />
          </div>

          {items.length > 0 && (
            <button
              type="button"
              data-testid={`home-product-slider-view-all-${section.id}`}
              onClick={() => onViewAll(section)}
              className="text-xs sm:text-sm font-semibold text-[#0E6B5C] hover:text-[#0B564A] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{t('সব দেখুন', 'View All')}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Clean empty state when source returns 0 products (never shows another slider's products) */}
        {items.length === 0 ? (
          <div
            data-testid={`home-product-slider-empty-${section.id}`}
            className="rounded-2xl border border-[#EDE7DD] bg-white/80 px-6 py-10 text-center flex flex-col items-center justify-center gap-2"
          >
            <PackageOpen className="w-7 h-7 text-[#8B867E]" />
            <p className="text-sm font-semibold text-[#5C5A57]">
              {t('এই সেকশনে এখন কোনো পণ্য নেই', 'No products in this section yet')}
            </p>
          </div>
        ) : (
          <div className="relative group/slider">
            {canScrollLeft && (
              <button
                type="button"
                onClick={() => handleSlide('left')}
                aria-label={t('আগের পণ্য', 'Previous products')}
                data-testid={`home-product-slider-prev-${section.id}`}
                className="hidden md:flex items-center justify-center absolute -left-3 lg:-left-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/95 border border-[#EDE7DD] text-[#1B1B1B] hover:border-[#0E6B5C] hover:text-[#0E6B5C] shadow-md opacity-0 group-hover/slider:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {canScrollRight && (
              <button
                type="button"
                onClick={() => handleSlide('right')}
                aria-label={t('পরের পণ্য', 'Next products')}
                data-testid={`home-product-slider-next-${section.id}`}
                className="hidden md:flex items-center justify-center absolute -right-3 lg:-right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/95 border border-[#EDE7DD] text-[#1B1B1B] hover:border-[#0E6B5C] hover:text-[#0E6B5C] shadow-md opacity-0 group-hover/slider:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}

            <div
              ref={scrollTrackRef}
              onScroll={updateScrollArrows}
              data-testid={`home-product-slider-track-${section.id}`}
              className="flex items-stretch gap-3 sm:gap-5 overflow-x-auto scrollbar-none pb-2"
            >
              {items.map((product, index) => (
                <div
                  key={`${section.id}_${product.id}_${index}`}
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
        )}
      </section>
    );
  }
);
