import React, { useRef, useMemo, useState, useEffect, useCallback } from 'react';
import { ChevronRight, ChevronLeft } from 'lucide-react';
import { Category, CategoryDisplayStyle, Product } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { countProductsForCategory } from '../utils/storefrontHelpers';
import { getOptimizedImageUrl } from '../utils/imageOptimizer';
import { getSynchronouslyResolvedMedia, resolveOriginalImageMedia } from '../lib/mediaResolverClient';
import { getVisibleStorefrontCategories } from '../utils/categoryTaxonomy';
import {
  DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC,
  computeAutoMoveStepPx,
  normalizeCategoryAutoMoveDuration,
} from '../utils/categoryCarouselSettings';
import { CategoryIconRenderer } from './admin/categories/CategoryIconBadge';
import heroEditorialImg from '../assets/images/hero_editorial_fashion_1795335559008.jpg';
import emptyFlatlayImg from '../assets/images/empty_cart_flatlay_1795335560566.jpg';
import deliveryParcelImg from '../assets/images/delivery_parcel_cod_1795335564061.jpg';
import showroomImg from '../assets/images/contact_dhaka_showroom_1795335564305.jpg';

interface CategoryNavProps {
  categories: Category[];
  products?: Product[];
  selectedCategory: string;
  onSelectCategory: (categoryName: string) => void;
  onNavigate: (view: string) => void;
  displayStyle?: CategoryDisplayStyle;
  hideEmptyCategories?: boolean;
  autoMoveEnabled?: boolean;
  autoMoveDurationSec?: number;
  titleOverride?: string;
  selectedCategoryNames?: string[];
}

const FALLBACK_TILE_PHOTOS = [heroEditorialImg, emptyFlatlayImg, deliveryParcelImg, showroomImg];

const CategoryPhotoTile: React.FC<{
  category: Category & { liveCount?: number };
  sampleImage?: string;
  fallbackIndex: number;
  displayName: string;
  displayStyle: CategoryDisplayStyle;
  isSelected: boolean;
  isClone?: boolean;
  onClick: () => void;
}> = ({
  category,
  sampleImage,
  fallbackIndex,
  displayName,
  displayStyle,
  isSelected,
  isClone = false,
  onClick,
}) => {
  const { t } = useLanguage();
  const fallbackSrc = FALLBACK_TILE_PHOTOS[fallbackIndex % FALLBACK_TILE_PHOTOS.length];
  const [imgSrc, setImgSrc] = useState<string>(() => {
    if (!sampleImage) return fallbackSrc;
    if (sampleImage.startsWith('media://')) {
      return getSynchronouslyResolvedMedia(sampleImage) || fallbackSrc;
    }
    return getOptimizedImageUrl(sampleImage, 500);
  });

  useEffect(() => {
    let mounted = true;
    if (!sampleImage) {
      setImgSrc(fallbackSrc);
      return;
    }
    if (sampleImage.startsWith('media://')) {
      const cached = getSynchronouslyResolvedMedia(sampleImage);
      if (cached) {
        setImgSrc(cached);
      } else {
        resolveOriginalImageMedia(sampleImage).then((url) => {
          if (mounted) setImgSrc(url && !url.startsWith('media://') ? url : fallbackSrc);
        });
      }
    } else {
      setImgSrc(getOptimizedImageUrl(sampleImage, 500));
    }
    return () => {
      mounted = false;
    };
  }, [sampleImage, fallbackSrc]);

  const tabIndexValue = isClone ? -1 : undefined;

  if (displayStyle === 'circle') {
    return (
      <button
        type="button"
        tabIndex={tabIndexValue}
        onClick={onClick}
        className={`group flex flex-col items-center text-center shrink-0 w-[124px] sm:w-[144px] p-3 rounded-2xl bg-white border transition-all cursor-pointer shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] ${
          isSelected
            ? 'border-[#0E6B5C] ring-2 ring-[#0E6B5C]/25'
            : 'border-[#EDE7DD] hover:border-[#0E6B5C]'
        }`}
      >
        <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden bg-[#FAF6F0] border-2 border-[#EDE7DD] group-hover:border-[#0E6B5C] transition-colors">
          <img
            src={imgSrc}
            alt={isClone ? '' : displayName}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={(e) => {
              if (e.currentTarget.src !== fallbackSrc) {
                e.currentTarget.src = fallbackSrc;
              }
            }}
            className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
          />
        </div>
        <h3 className="sf-serif text-xs sm:text-sm font-bold text-[#1B1B1B] group-hover:text-[#0E6B5C] transition-colors line-clamp-1 mt-2.5">
          {displayName}
        </h3>
        {typeof category.liveCount === 'number' && (
          <p className="text-[11px] text-[#9A968F] mt-0.5 tabular-nums">
            {category.liveCount} {t('টি পণ্য', category.liveCount === 1 ? 'item' : 'items')}
          </p>
        )}
      </button>
    );
  }

  if (displayStyle === 'icon') {
    return (
      <button
        type="button"
        tabIndex={tabIndexValue}
        onClick={onClick}
        className={`group flex flex-col items-center justify-center text-center shrink-0 w-[136px] sm:w-[160px] p-4 rounded-2xl bg-white border transition-all cursor-pointer shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] ${
          isSelected
            ? 'border-[#0E6B5C] ring-2 ring-[#0E6B5C]/25'
            : 'border-[#EDE7DD] hover:border-[#0E6B5C]'
        }`}
      >
        <div className="w-14 h-14 rounded-2xl bg-[#0F766E]/10 text-[#0F766E] group-hover:bg-[#0F766E] group-hover:text-white transition-colors flex items-center justify-center">
          <CategoryIconRenderer iconName={category.icon} className="w-7 h-7" />
        </div>
        <h3 className="sf-serif text-xs sm:text-sm font-bold text-[#1B1B1B] group-hover:text-[#0E6B5C] transition-colors line-clamp-1 mt-3">
          {displayName}
        </h3>
        {typeof category.liveCount === 'number' && (
          <p className="text-[11px] text-[#9A968F] mt-0.5 tabular-nums">
            {category.liveCount} {t('টি পণ্য', category.liveCount === 1 ? 'item' : 'items')}
          </p>
        )}
      </button>
    );
  }

  // Default: 'box' square card
  return (
    <button
      type="button"
      tabIndex={tabIndexValue}
      onClick={onClick}
      className={`group relative rounded-xl overflow-hidden bg-white border transition-all cursor-pointer text-left shrink-0 w-[148px] sm:w-[176px] md:w-[196px] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] ${
        isSelected
          ? 'border-[#0E6B5C] ring-2 ring-[#0E6B5C]/25'
          : 'border-[#EDE7DD] hover:border-[#0E6B5C]'
      }`}
    >
      <div className="aspect-[4/3] w-full overflow-hidden bg-[#FAF6F0]">
        <img
          src={imgSrc}
          alt={isClone ? '' : displayName}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={(e) => {
            if (e.currentTarget.src !== fallbackSrc) {
              e.currentTarget.src = fallbackSrc;
            }
          }}
          className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
        />
      </div>

      <div className="p-3 bg-white border-t border-[#EDE7DD]">
        <h3 className="sf-serif text-sm font-bold text-[#1B1B1B] group-hover:text-[#0E6B5C] transition-colors line-clamp-1">
          {displayName}
        </h3>
        {typeof category.liveCount === 'number' && (
          <p className="text-[11px] text-[#9A968F] mt-0.5 tabular-nums">
            {category.liveCount} {t('টি পণ্য', category.liveCount === 1 ? 'item' : 'items')}
          </p>
        )}
      </div>
    </button>
  );
};

export const CategoryNav: React.FC<CategoryNavProps> = React.memo(({
  categories,
  products = [],
  selectedCategory,
  onSelectCategory,
  onNavigate,
  displayStyle = 'box',
  hideEmptyCategories = false,
  autoMoveEnabled = false,
  autoMoveDurationSec = DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC,
  titleOverride,
  selectedCategoryNames,
}) => {
  const { t } = useLanguage();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const primaryTrackRef = useRef<HTMLDivElement>(null);

  const isHoveredRef = useRef(false);
  const isTouchingRef = useRef(false);
  const isFocusWithinRef = useRef(false);
  const manualPauseUntilRef = useRef(0);
  const fractionalCarryRef = useRef(0);

  const [hasOverflow, setHasOverflow] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const normalizedDurationSec = normalizeCategoryAutoMoveDuration(autoMoveDurationSec);

  const getCategoryDisplayName = (cat: Category) => {
    if (cat.banglaName) return t(cat.banglaName, cat.name);
    const map: Record<string, string> = {
      'Electronics & Gadgets': 'ইলেকট্রনিক্স ও গ্যাজেট',
      'Fashion & Clothing': 'ফ্যাশন ও পোশাক',
      'Fashion & Lifestyle': 'ফ্যাশন ও লাইফস্টাইল',
      'Home & Living': 'হোম ও লিভিং',
      'Beauty & Personal Care': 'বিউটি ও কেয়ার',
      'Sports & Fitness': 'স্পোর্টস ও ফিটনেস',
      'Toys & Kids': 'বেবি ও কিডস',
      'Automotive': 'অটোমোটিভ',
      'Health & Wellness': 'হেলথ ও ওয়েলনেস',
      'Accessories': 'অ্যাক্সেসরিজ',
    };
    return t(map[cat.name] || cat.name, cat.name);
  };

  const sortedCategories = useMemo(() => {
    const hideEmpty = Boolean(hideEmptyCategories);
    if (hideEmpty && (!products || products.length === 0)) return [];
    const visibleBase = getVisibleStorefrontCategories(categories, products, hideEmpty);
    const enriched = visibleBase
      .map((cat) => {
        const lower = cat.name.trim().toLowerCase();
        const matchingProduct = products.find(
          (p) =>
            p.status !== 'draft' &&
            p.status !== 'archived' &&
            ((p.category || '').trim().toLowerCase() === lower ||
              (p.categories || []).some((c) => c.trim().toLowerCase() === lower)) &&
            p.images &&
            p.images[0]
        );
        return {
          ...cat,
          liveCount: countProductsForCategory(products, cat.name),
          sampleImage:
            cat.featuredImage ||
            (cat as { image?: string; imageUrl?: string }).image ||
            (cat as { imageUrl?: string }).imageUrl ||
            matchingProduct?.images?.[0],
        };
      })
      .filter((cat) => (!hideEmpty ? true : cat.liveCount > 0));

    if (Array.isArray(selectedCategoryNames) && selectedCategoryNames.length > 0) {
      const orderMap = new Map<string, number>();
      selectedCategoryNames.forEach((name, idx) => {
        orderMap.set(name.trim().toLowerCase(), idx);
      });
      return enriched
        .filter((cat) => orderMap.has(cat.name.trim().toLowerCase()))
        .sort(
          (a, b) =>
            (orderMap.get(a.name.trim().toLowerCase()) ?? 999) -
            (orderMap.get(b.name.trim().toLowerCase()) ?? 999)
        );
    }

    return enriched;
  }, [categories, products, selectedCategoryNames, hideEmptyCategories]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncPreference = () => setPrefersReducedMotion(mq.matches);
    syncPreference();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', syncPreference);
      return () => mq.removeEventListener('change', syncPreference);
    }
    mq.addListener(syncPreference);
    return () => mq.removeListener(syncPreference);
  }, []);

  const isSeamlessLoopActive =
    Boolean(autoMoveEnabled) && hasOverflow && !prefersReducedMotion && sortedCategories.length > 1;

  const getSingleSetSpanPx = useCallback((): number => {
    const container = scrollContainerRef.current;
    const primary = primaryTrackRef.current;
    if (!container || !primary) return 0;
    const styles = window.getComputedStyle(container);
    const gapPx = parseFloat(styles.columnGap || styles.gap || '12') || 12;
    return primary.offsetWidth + gapPx;
  }, []);

  const updateScrollBounds = useCallback(() => {
    const container = scrollContainerRef.current;
    const primary = primaryTrackRef.current;
    if (!container || !primary) {
      setHasOverflow(false);
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    const overflow = primary.offsetWidth > container.clientWidth + 4;
    setHasOverflow(overflow);
    if (!overflow) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
    setCanScrollLeft(container.scrollLeft > 4);
    setCanScrollRight(container.scrollLeft < maxScroll - 4);
  }, []);

  useEffect(() => {
    const container = scrollContainerRef.current;
    const primary = primaryTrackRef.current;
    if (!container || !primary) return;

    updateScrollBounds();
    const rafId = window.requestAnimationFrame(updateScrollBounds);

    const onScroll = () => updateScrollBounds();
    container.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', updateScrollBounds);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateScrollBounds);
      observer.observe(container);
      observer.observe(primary);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', updateScrollBounds);
      if (observer) observer.disconnect();
    };
  }, [sortedCategories.length, displayStyle, isSeamlessLoopActive, updateScrollBounds]);

  // Continuous seamless auto-scrolling when enabled from Admin Settings
  useEffect(() => {
    if (!isSeamlessLoopActive) {
      fractionalCarryRef.current = 0;
      return;
    }

    let rafId = 0;
    let lastTimestamp = 0;

    const tick = (now: number) => {
      const container = scrollContainerRef.current;
      if (!container) return;

      if (lastTimestamp === 0) {
        lastTimestamp = now;
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      const deltaMs = now - lastTimestamp;
      lastTimestamp = now;

      const isPaused =
        document.hidden ||
        isHoveredRef.current ||
        isTouchingRef.current ||
        isFocusWithinRef.current ||
        now < manualPauseUntilRef.current;

      if (!isPaused) {
        const singleSetSpan = getSingleSetSpanPx();
        if (singleSetSpan > 0) {
          const stepPx = computeAutoMoveStepPx(singleSetSpan, normalizedDurationSec, deltaMs);
          fractionalCarryRef.current += stepPx;
          if (fractionalCarryRef.current >= 0.5) {
            const wholePx = Math.floor(fractionalCarryRef.current);
            fractionalCarryRef.current -= wholePx;
            let nextLeft = container.scrollLeft + wholePx;
            if (nextLeft >= singleSetSpan) {
              nextLeft -= singleSetSpan;
            }
            container.scrollLeft = nextLeft;
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      fractionalCarryRef.current = 0;
    };
  }, [isSeamlessLoopActive, normalizedDurationSec, getSingleSetSpanPx]);

  const handleManualScroll = useCallback(
    (direction: 'left' | 'right') => {
      const container = scrollContainerRef.current;
      const primary = primaryTrackRef.current;
      if (!container) return;

      manualPauseUntilRef.current = performance.now() + 1400;
      fractionalCarryRef.current = 0;

      const firstTile = primary?.firstElementChild as HTMLElement | null;
      const trackGap = primary
        ? parseFloat(window.getComputedStyle(primary).columnGap || '12') || 12
        : 12;
      const singleTileStep = firstTile ? firstTile.offsetWidth + trackGap : 180;
      const tilesPerClick = container.clientWidth >= 768 ? 2 : 1;
      const step = Math.max(
        singleTileStep,
        Math.min(Math.round(container.clientWidth * 0.8), Math.round(singleTileStep * tilesPerClick))
      );

      if (isSeamlessLoopActive) {
        const singleSetSpan = getSingleSetSpanPx();
        if (singleSetSpan > 0) {
          if (direction === 'left' && container.scrollLeft < step) {
            container.scrollLeft += singleSetSpan;
          } else if (
            direction === 'right' &&
            container.scrollLeft + container.clientWidth + step >= singleSetSpan * 2
          ) {
            container.scrollLeft -= singleSetSpan;
          }
        }
      }

      container.scrollBy({
        left: direction === 'left' ? -step : step,
        behavior: 'smooth',
      });
    },
    [isSeamlessLoopActive, getSingleSetSpanPx]
  );

  if (sortedCategories.length === 0) {
    return null;
  }

  const leftDisabled = !isSeamlessLoopActive && !canScrollLeft;
  const rightDisabled = !isSeamlessLoopActive && !canScrollRight;

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
      <div className="flex items-center justify-between gap-3 mb-4 sm:mb-6">
        <h2 className="sf-serif text-xl sm:text-2xl lg:text-3xl font-bold text-[#1B1B1B]">
          {titleOverride && titleOverride.trim()
            ? titleOverride.trim()
            : t('ক্যাটাগরি অনুযায়ী শপ করুন', 'Shop by Category')}
        </h2>

        <button
          type="button"
          onClick={() => {
            onSelectCategory('All');
            onNavigate('shop');
          }}
          className="text-xs sm:text-sm font-semibold text-[#0E6B5C] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>{t('সব দেখুন', 'View All')}</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div
        className="relative"
        onMouseEnter={() => {
          isHoveredRef.current = true;
        }}
        onMouseLeave={() => {
          isHoveredRef.current = false;
        }}
        onTouchStart={() => {
          isTouchingRef.current = true;
        }}
        onTouchEnd={() => {
          isTouchingRef.current = false;
          manualPauseUntilRef.current = performance.now() + 1200;
        }}
        onTouchCancel={() => {
          isTouchingRef.current = false;
        }}
        onFocusCapture={() => {
          isFocusWithinRef.current = true;
        }}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            isFocusWithinRef.current = false;
          }
        }}
      >
        {hasOverflow && !leftDisabled && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-10 sm:w-14 z-10 bg-gradient-to-r from-[#FAF8F5] via-[#FAF8F5]/75 to-transparent"
          />
        )}
        {hasOverflow && !rightDisabled && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-10 sm:w-14 z-10 bg-gradient-to-l from-[#FAF8F5] via-[#FAF8F5]/75 to-transparent"
          />
        )}

        {hasOverflow && (
          <button
            type="button"
            onClick={() => handleManualScroll('left')}
            disabled={leftDisabled}
            data-testid="category-carousel-prev"
            aria-label={t('পূর্বের ক্যাটাগরি দেখুন', 'Scroll categories left')}
            className={`absolute left-1 sm:left-2 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center transition-all shadow-[0_6px_18px_-4px_rgba(27,27,27,0.18)] ${
              leftDisabled
                ? 'bg-white/80 border-[#EDE7DD] text-[#B8B2A8] opacity-40 cursor-not-allowed'
                : 'bg-white/95 hover:bg-[#0E6B5C] active:scale-95 border-[#E2D9C8] hover:border-[#0E6B5C] text-[#1B1B1B] hover:text-white cursor-pointer'
            }`}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {hasOverflow && (
          <button
            type="button"
            onClick={() => handleManualScroll('right')}
            disabled={rightDisabled}
            data-testid="category-carousel-next"
            aria-label={t('পরবর্তী ক্যাটাগরি দেখুন', 'Scroll categories right')}
            className={`absolute right-1 sm:right-2 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center transition-all shadow-[0_6px_18px_-4px_rgba(27,27,27,0.18)] ${
              rightDisabled
                ? 'bg-white/80 border-[#EDE7DD] text-[#B8B2A8] opacity-40 cursor-not-allowed'
                : 'bg-white/95 hover:bg-[#0E6B5C] active:scale-95 border-[#E2D9C8] hover:border-[#0E6B5C] text-[#1B1B1B] hover:text-white cursor-pointer'
            }`}
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        <div
          ref={scrollContainerRef}
          data-testid="category-carousel-track"
          data-auto-move={isSeamlessLoopActive ? 'active' : 'off'}
          data-auto-move-duration={normalizedDurationSec}
          className={`flex items-stretch gap-3 sm:gap-5 overflow-x-auto scrollbar-none pb-2 ${
            hasOverflow ? 'px-1' : ''
          }`}
        >
          <div ref={primaryTrackRef} className="flex items-stretch gap-3 sm:gap-5 shrink-0">
            {sortedCategories.map((cat, idx) => (
              <CategoryPhotoTile
                key={cat.id || cat.slug || idx}
                category={cat}
                sampleImage={(cat as Category & { sampleImage?: string }).sampleImage}
                fallbackIndex={idx}
                displayName={getCategoryDisplayName(cat)}
                displayStyle={displayStyle}
                isSelected={selectedCategory === cat.name}
                onClick={() => {
                  onSelectCategory(cat.name);
                  onNavigate('shop');
                }}
              />
            ))}
          </div>

          {isSeamlessLoopActive && (
            <div aria-hidden="true" className="flex items-stretch gap-3 sm:gap-5 shrink-0">
              {sortedCategories.map((cat, idx) => (
                <CategoryPhotoTile
                  key={`clone-${cat.id || cat.slug || idx}`}
                  category={cat}
                  sampleImage={(cat as Category & { sampleImage?: string }).sampleImage}
                  fallbackIndex={idx}
                  displayName={getCategoryDisplayName(cat)}
                  displayStyle={displayStyle}
                  isSelected={selectedCategory === cat.name}
                  isClone
                  onClick={() => {
                    onSelectCategory(cat.name);
                    onNavigate('shop');
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
});
