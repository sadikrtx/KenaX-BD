import React, { useState } from 'react';
import { Heart, ShoppingCart } from 'lucide-react';
import type { Product, StorefrontTemplateProductCardOptions } from '../../../types';
import {
  formatSoftvallyBdt,
  formatSoftvallyDiscountBadge,
  getSoftvallyProductImage,
  getSoftvallyProductTitle,
  isSoftvallyOutOfStock,
  productNeedsVariantChoice,
} from './softvallyHelpers';

interface SoftvallyProductCardProps {
  product: Product;
  isWishlisted: boolean;
  cardOptions?: StorefrontTemplateProductCardOptions;
  onOpenProduct: (product: Product) => void;
  onAddToCart: (product: Product, quantity: number) => void;
  onBuyNow: (product: Product, quantity: number) => void;
  onToggleWishlist: (product: Product) => void;
}

export const SoftvallyProductCard: React.FC<SoftvallyProductCardProps> = ({
  product,
  isWishlisted,
  cardOptions,
  onOpenProduct,
  onBuyNow,
  onToggleWishlist,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const showDiscountBadge = cardOptions?.showDiscountBadge ?? true;
  const showWishlistHeart = cardOptions?.showWishlistHeart ?? true;
  const showBuyNowButton = cardOptions?.showBuyNowButton ?? true;
  const title = getSoftvallyProductTitle(product);
  const imageUrl = getSoftvallyProductImage(product);
  const discountBadge = showDiscountBadge
    ? formatSoftvallyDiscountBadge(product.price, product.originalPrice)
    : null;
  const outOfStock = isSoftvallyOutOfStock(product);
  const needsVariantChoice = productNeedsVariantChoice(product);
  const hasComparePrice =
    Number.isFinite(Number(product.originalPrice)) &&
    Number(product.originalPrice) > Number(product.price);

  const handleQuickBuyClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (outOfStock) return;
    if (needsVariantChoice) {
      onOpenProduct(product);
      return;
    }
    onBuyNow(product, 1);
  };

  return (
    <article
      data-testid={`softvally-product-card-${product.id}`}
      className="group bg-white rounded-[16px] border border-[#F2E5E9] shadow-[0_6px_18px_-12px_rgba(122,40,72,0.14)] hover:shadow-[0_12px_26px_-12px_rgba(122,40,72,0.22)] hover:-translate-y-0.5 transition-all duration-200 overflow-hidden flex flex-col h-full"
    >
      {/* Image area */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenProduct(product)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenProduct(product);
          }
        }}
        className="relative aspect-[4/5] w-full bg-[#F8F3F5] overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--sv-accent,#BE3E6D)]"
      >
        {imageUrl && !imgFailed ? (
          <img
            src={imageUrl}
            alt={title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#FAF2F5] text-[#C89BAB]">
            <ShoppingCart className="w-8 h-8 stroke-[1.5]" />
          </div>
        )}

        {/* Top-left small rose pill discount badge — real compare price only */}
        {discountBadge && (
          <span
            data-testid="softvally-discount-badge"
            className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-[var(--sv-accent,#BE3E6D)] text-white text-[10px] sm:text-[11px] font-bold leading-tight tabular-nums shadow-sm"
          >
            {discountBadge}
          </span>
        )}

        {/* Top-right wishlist heart inside white circle */}
        {showWishlistHeart && (
          <button
            type="button"
            data-testid="softvally-wishlist-btn"
            aria-label={isWishlisted ? 'উইশলিস্ট থেকে সরান' : 'উইশলিস্টে যোগ করুন'}
            aria-pressed={isWishlisted}
            onClick={(e) => {
              e.stopPropagation();
              onToggleWishlist(product);
            }}
            className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer shadow-sm border ${
              isWishlisted
                ? 'bg-[var(--sv-accent,#BE3E6D)] text-white border-[var(--sv-accent,#BE3E6D)] opacity-100'
                : 'bg-white/95 text-[#6D4858] border-[#F1E2E7] hover:text-[var(--sv-accent,#BE3E6D)] hover:bg-white sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${isWishlisted ? 'fill-current' : ''}`} strokeWidth={2} />
          </button>
        )}
      </div>

      {/* Compact body: 2-line sans title, rose price + grey strikethrough, single round Buy Now icon button */}
      <div className="p-3 flex flex-col flex-1 justify-between gap-2.5">
        <button
          type="button"
          onClick={() => onOpenProduct(product)}
          className="text-left cursor-pointer focus-visible:outline-none focus-visible:underline"
        >
          <h3 className="text-[12.5px] sm:text-[13px] font-semibold text-[#2E1E26] group-hover:text-[var(--sv-accent,#BE3E6D)] transition-colors leading-snug line-clamp-2 min-h-[2.3rem]">
            {title}
          </h3>
        </button>

        <div className="flex items-center justify-between gap-2 mt-auto">
          <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
            <span className="text-[14px] sm:text-[15px] font-bold text-[var(--sv-accent,#BE3E6D)] tabular-nums">
              {formatSoftvallyBdt(product.price)}
            </span>
            {hasComparePrice && (
              <span className="text-[11px] text-[#9C8B92] line-through tabular-nums">
                {formatSoftvallyBdt(product.originalPrice)}
              </span>
            )}
          </div>

          {showBuyNowButton && (
            <button
              type="button"
              data-testid="softvally-buynow-btn"
              disabled={outOfStock}
              onClick={handleQuickBuyClick}
              aria-label={
                outOfStock
                  ? 'স্টক আউট'
                  : needsVariantChoice
                    ? 'অপশন বেছে কিনুন'
                    : 'এখনই কিনুন'
              }
              title={
                outOfStock
                  ? 'স্টক আউট'
                  : needsVariantChoice
                    ? 'অপশন দেখুন'
                    : 'এখনই কিনুন'
              }
              className="shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[var(--sv-accent,#BE3E6D)] hover:bg-[var(--sv-accent-hover,#A3315B)] disabled:bg-[#E7D6DC] disabled:text-[#8E737E] text-white flex items-center justify-center shadow-sm transition-transform active:scale-95 cursor-pointer disabled:cursor-not-allowed"
            >
              <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={2.1} />
            </button>
          )}
        </div>
      </div>
    </article>
  );
};

export const SoftvallyProductCardSkeleton: React.FC = () => (
  <div
    aria-hidden="true"
    className="bg-white rounded-[16px] border border-[#F2E5E9] overflow-hidden animate-pulse flex flex-col"
  >
    <div className="aspect-[4/5] w-full bg-[#F7EBEF]" />
    <div className="p-3 space-y-2.5">
      <div className="h-3.5 bg-[#F2E4E9] rounded-md w-5/6" />
      <div className="h-3.5 bg-[#F2E4E9] rounded-md w-3/5" />
      <div className="flex items-center justify-between pt-1">
        <div className="h-4 bg-[#F2E4E9] rounded-md w-20" />
        <div className="w-8 h-8 rounded-full bg-[#F2E4E9]" />
      </div>
    </div>
  </div>
);
