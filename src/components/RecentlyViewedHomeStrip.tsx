import React, { useMemo, useRef, useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import type { Product, UserRole } from '../types';
import { ProductCard, type ProductReviewStats } from './ProductCard';
import { getRecentlyViewedProductIds } from '../utils/recentlyViewed';
import { useLanguage } from '../context/LanguageContext';

export interface RecentlyViewedHomeStripProps {
  enabled?: boolean;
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
}

export const RecentlyViewedHomeStrip: React.FC<RecentlyViewedHomeStripProps> = React.memo(
  ({
    enabled = true,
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
  }) => {
    const { t } = useLanguage();
    const scrollTrackRef = useRef<HTMLDivElement | null>(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);
    const [viewedIds, setViewedIds] = useState<string[]>(() =>
      getRecentlyViewedProductIds(undefined, 10)
    );

    useEffect(() => {
      const refresh = () => setViewedIds(getRecentlyViewedProductIds(undefined, 10));
      refresh();
      window.addEventListener('storage', refresh);
      window.addEventListener('focus', refresh);
      return () => {
        window.removeEventListener('storage', refresh);
        window.removeEventListener('focus', refresh);
      };
    }, []);

    const recentProducts = useMemo(() => {
      if (!enabled || viewedIds.length === 0 || products.length === 0) return [];
      const byId = new Map<string, Product>();
      products.forEach((p) => byId.set(p.id, p));
      const matched: Product[] = [];
      for (const id of viewedIds) {
        const prod = byId.get(id);
        if (prod) matched.push(prod);
      }
      return matched;
    }, [enabled, viewedIds, products]);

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
    }, [recentProducts.length, updateScrollArrows]);

    const handleSlide = (direction: 'left' | 'right') => {
      const el = scrollTrackRef.current;
      if (!el) return;
      const step = Math.max(280, Math.round(el.clientWidth * 0.78));
      el.scrollBy({
        left: direction === 'left' ? -step : step,
        behavior: 'smooth',
      });
    };

    if (!enabled || recentProducts.length === 0) {
      return null;
    }

    return (
      <section
        data-testid="home-recently-viewed-strip"
        className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#EDE7DD] pb-3 mb-5">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 sm:w-5 sm:h-5 text-[#0E6B5C] shrink-0" />
            <h2 className="sf-serif text-xl sm:text-2xl font-bold text-[#1B1B1B] tracking-tight truncate">
              {t('সম্প্রতি দেখা পণ্য', 'Recently Viewed')}
            </h2>
          </div>
          <span className="text-xs text-[#9A968F] tabular-nums whitespace-nowrap shrink-0">
            {recentProducts.length}{' '}
            {t('টি পণ্য', recentProducts.length === 1 ? 'item' : 'items')}
          </span>
        </div>

        <div className="relative group/slider">
          {canScrollLeft && (
            <button
              type="button"
              onClick={() => handleSlide('left')}
              aria-label={t('আগের পণ্য', 'Previous products')}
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
              className="hidden md:flex items-center justify-center absolute -right-3 lg:-right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/95 border border-[#EDE7DD] text-[#1B1B1B] hover:border-[#0E6B5C] hover:text-[#0E6B5C] shadow-md opacity-0 group-hover/slider:opacity-100 focus-visible:opacity-100 transition-opacity duration-200 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}

          <div
            ref={scrollTrackRef}
            onScroll={updateScrollArrows}
            className="flex items-stretch gap-3 sm:gap-5 overflow-x-auto scrollbar-none pb-2"
          >
            {recentProducts.map((product) => (
              <div
                key={`recent_home_${product.id}`}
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
