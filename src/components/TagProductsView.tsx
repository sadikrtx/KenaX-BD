import React, { useMemo } from 'react';
import { ArrowRight, Package } from 'lucide-react';
import { Product, UserRole, SiteSettings } from '../types';
import { ProductCard } from './ProductCard';
import { sortProductsByPagePriority } from '../utils/productPriorityUtils';
import { getProductComputedDiscountPercent } from '../utils/storefrontHelpers';
import { useLanguage } from '../context/LanguageContext';

interface TagProductsViewProps {
  tag: string;
  allProducts: Product[];
  onAddToCart: (product: Product, quantity?: number) => void;
  onBuyNow: (product: Product, quantity?: number) => void;
  onQuickView: (product: Product) => void;
  onToggleWishlist: (product: Product) => void;
  wishlist: Product[];
  currentRole: UserRole;
  isLoggedIn: boolean;
  onOpenCustomerAuth: () => void;
  onNavigate: (view: string) => void;
  siteSettings?: SiteSettings;
  onUpdateSettings?: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  isLoading?: boolean;
}

export const TagProductsView: React.FC<TagProductsViewProps> = ({
  tag,
  allProducts,
  onAddToCart,
  onBuyNow,
  onQuickView,
  onToggleWishlist,
  wishlist,
  currentRole,
  isLoggedIn,
  onOpenCustomerAuth,
  onNavigate,
  isLoading = false,
}) => {
  const { t } = useLanguage();
  const cleanTag = (tag || '').trim();
  const lowerTag = cleanTag.toLowerCase();

  const taggedProducts = useMemo(() => {
    const filtered = allProducts.filter((p) => {
      if (p.tags && p.tags.some((tItem) => tItem.trim().toLowerCase() === lowerTag)) return true;

      if (lowerTag.includes('flash') || lowerTag.includes('hot')) {
        if (
          p.isHot ||
          p.saleBadge === 'Hot' ||
          (p.tags && p.tags.some((tItem) => tItem.toLowerCase().includes('flash') || tItem.toLowerCase().includes('hot')))
        )
          return true;
      }
      if (lowerTag.includes('new') || lowerTag.includes('arrival')) {
        if (
          p.isNew ||
          p.saleBadge === 'New' ||
          (p.tags && p.tags.some((tItem) => tItem.toLowerCase().includes('new')))
        )
          return true;
      }
      if (lowerTag.includes('deal') || lowerTag.includes('offer')) {
        if (
          getProductComputedDiscountPercent(p) > 0 ||
          p.saleBadge === 'Hot' ||
          (p.tags && p.tags.some((tItem) => tItem.toLowerCase().includes('deal')))
        )
          return true;
      }
      if (lowerTag.includes('bestseller') || lowerTag.includes('best seller')) {
        if (p.isBestSeller || p.saleBadge === 'Best Seller') return true;
      }
      if (lowerTag.includes('trending')) {
        if (p.isTrending || p.saleBadge === 'Trending') return true;
      }
      if (lowerTag.includes('featured')) {
        if (p.isFeatured || p.saleBadge === 'Featured') return true;
      }

      if (p.saleBadge && p.saleBadge.toLowerCase() === lowerTag) return true;
      return false;
    });

    return sortProductsByPagePriority(filtered, `tag:${cleanTag}`);
  }, [allProducts, lowerTag, cleanTag]);

  const remainingProducts = useMemo(() => {
    const taggedIds = new Set(taggedProducts.map((p) => p.id));
    return allProducts.filter((p) => !taggedIds.has(p.id));
  }, [allProducts, taggedProducts]);

  return (
    <div className="bg-[#FAF6F0] py-6 sm:py-10 space-y-8 md:space-y-12">
      {/* Slim Warm Ivory Header Band — Standalone Heading, NO Subtitle */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white rounded-xl border border-[#EDE7DD] px-5 sm:px-8 py-5 sm:py-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)]">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="sf-serif text-2xl sm:text-3xl font-bold text-[#1B1B1B]">
              {cleanTag}
            </h1>
            {!isLoading && (
              <span className="px-3 py-1 rounded-lg bg-[#FDF5E4] text-[#9A6708] border border-[#E9A426]/40 text-xs font-bold">
                {taggedProducts.length} {t('টি পণ্য', taggedProducts.length === 1 ? 'product' : 'products')}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('shop')}
            className="text-xs sm:text-sm font-semibold text-[#0E6B5C] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span>{t('সব পণ্য দেখুন', 'View All Products')}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tagged Products Grid (4 cols desktop, 2 cols mobile) */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
        {isLoading && allProducts.length === 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={`tag-skel-${idx}`}
                className="bg-white rounded-xl border border-[#EDE7DD] overflow-hidden animate-pulse"
              >
                <div className="aspect-square bg-[#F3EEE6]" />
                <div className="p-3 space-y-2">
                  <div className="h-3.5 bg-[#EDE7DD] rounded w-3/4" />
                  <div className="h-3 bg-[#F3EEE6] rounded w-1/2" />
                  <div className="h-8 bg-[#EDE7DD] rounded-lg w-full mt-2" />
                </div>
              </div>
            ))}
          </div>
        ) : taggedProducts.length === 0 ? (
          <div className="bg-white rounded-xl border border-[#EDE7DD] p-10 text-center max-w-md mx-auto space-y-4 shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)]">
            <div className="w-12 h-12 rounded-xl bg-[#ECF5F3] text-[#0E6B5C] flex items-center justify-center mx-auto">
              <Package className="w-6 h-6" />
            </div>
            <h2 className="sf-serif text-lg font-bold text-[#1B1B1B]">
              {t('এই কালেকশনে এখনও কোনো পণ্য নেই', 'No products in this collection yet')}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('shop')}
              className="px-6 py-2.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              {t('সব পণ্য দেখুন', 'Browse All Products')}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
            {taggedProducts.map((product, index) => (
              <ProductCard
                key={`tag_${product.id}_${index}`}
                product={product}
                onAddToCart={(p) => onAddToCart(p, 1)}
                onBuyNow={(p) => onBuyNow(p, 1)}
                onQuickView={(p) => onQuickView(p)}
                onToggleWishlist={onToggleWishlist}
                isWishlisted={wishlist.some((w) => w.id === product.id)}
                currentRole={currentRole}
                isLoggedIn={isLoggedIn}
                onOpenCustomerAuth={onOpenCustomerAuth}
              />
            ))}
          </div>
        )}
      </div>

      {/* Related Products Strip */}
      {remainingProducts.length > 0 && (
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 border-t border-[#EDE7DD] space-y-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="sf-serif text-xl sm:text-2xl font-bold text-[#1B1B1B]">
              {t('আরও পছন্দের পণ্য', 'You May Also Like')}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('shop')}
              className="px-4 py-2 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] font-semibold text-xs sm:text-sm transition-colors cursor-pointer"
            >
              {t('সব পণ্য দেখুন', 'Explore Shop')}
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
            {remainingProducts.slice(0, 8).map((product, index) => (
              <ProductCard
                key={`rem_${product.id}_${index}`}
                product={product}
                onAddToCart={(p) => onAddToCart(p, 1)}
                onBuyNow={(p) => onBuyNow(p, 1)}
                onQuickView={(p) => onQuickView(p)}
                onToggleWishlist={onToggleWishlist}
                isWishlisted={wishlist.some((w) => w.id === product.id)}
                currentRole={currentRole}
                isLoggedIn={isLoggedIn}
                onOpenCustomerAuth={onOpenCustomerAuth}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
