import React, { useRef, useMemo, useState, useEffect } from 'react';
import { ChevronRight, ChevronLeft } from 'lucide-react';
import { Category, CategoryDisplayStyle, Product } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { countProductsForCategory } from '../utils/storefrontHelpers';
import { getOptimizedImageUrl } from '../utils/imageOptimizer';
import { getSynchronouslyResolvedMedia, resolveOriginalImageMedia } from '../lib/firebase';
import { getVisibleStorefrontCategories } from '../utils/categoryTaxonomy';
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
  onClick: () => void;
}> = ({ category, sampleImage, fallbackIndex, displayName, displayStyle, isSelected, onClick }) => {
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

  if (displayStyle === 'circle') {
    return (
      <button
        type="button"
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
            alt={displayName}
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
          alt={displayName}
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
  titleOverride,
  selectedCategoryNames,
}) => {
  const { t } = useLanguage();
  const scrollContainerRef = useRef<HTMLDivElement>(null);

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

  const handleManualScroll = (direction: 'left' | 'right') => {
    const container = scrollContainerRef.current;
    if (!container) return;
    container.scrollBy({ left: direction === 'left' ? -300 : 300, behavior: 'smooth' });
  };

  if (sortedCategories.length === 0) {
    return null;
  }

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
      <div className="flex items-center justify-between mb-4 sm:mb-6">
        <h2 className="sf-serif text-xl sm:text-2xl lg:text-3xl font-bold text-[#1B1B1B]">
          {titleOverride && titleOverride.trim()
            ? titleOverride.trim()
            : t('ক্যাটাগরি অনুযায়ী শপ করুন', 'Shop by Category')}
        </h2>

        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center gap-1.5 mr-1">
            <button
              type="button"
              onClick={() => handleManualScroll('left')}
              className="w-8 h-8 rounded-xl border border-[#EDE7DD] bg-white hover:border-[#0E6B5C] text-[#5C5A57] hover:text-[#0E6B5C] flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Scroll Left"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleManualScroll('right')}
              className="w-8 h-8 rounded-xl border border-[#EDE7DD] bg-white hover:border-[#0E6B5C] text-[#5C5A57] hover:text-[#0E6B5C] flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Scroll Right"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onSelectCategory('All');
              onNavigate('shop');
            }}
            className="text-xs sm:text-sm font-semibold text-[#0E6B5C] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{t('সব দেখুন', 'View All')}</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        className="flex items-stretch gap-3 sm:gap-5 overflow-x-auto scrollbar-none pb-2 overscroll-x-contain touch-pan-x"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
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
    </section>
  );
});
