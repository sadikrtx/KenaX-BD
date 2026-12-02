import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { ShoppingCart, Heart, CheckCircle2, Star } from 'lucide-react';
import { Product, UserRole } from '../types';
import {
  getOptimizedImageUrl,
  isImagePreloaded,
  markImageLoaded,
  NEUTRAL_PRODUCT_PLACEHOLDER,
  handleImageError,
} from '../utils/imageOptimizer';
import { resolveOriginalImageMedia, getSynchronouslyResolvedMedia } from '../lib/firebase';
import { getProductStockStatus, isPlaceholderStock999 } from '../utils/stockUtils';
import { isGibberishOrEmptyText } from '../utils/catalogueSanitizer';
import {
  doesProductHaveVariants,
  resolveProductVariantSchema,
  isColorAxis,
  isSizeAxis,
} from '../utils/variantSystem';
import { computeProductDiscountPercent } from '../utils/storefrontHelpers';
import { useLanguage } from '../context/LanguageContext';
import {
  DEFAULT_PRODUCT_CARD_CONFIG,
  type ProductCardDesignConfig,
} from '../utils/storePageBuilder';
import { stripHtmlToPlainText } from '../utils/richTextSanitizer';

export interface ProductReviewStats {
  average: number;
  count: number;
}

export const ProductCardDesignContext = createContext<ProductCardDesignConfig>(
  DEFAULT_PRODUCT_CARD_CONFIG
);

/**
 * Shared storefront review stats context computed from live Firestore reviews
 * (the exact same source used by ProductPageView), ensuring every ProductCard
 * across Home, Shop, Search, Tag pages, Related Products, and Recently Viewed
 * shows real review ratings without ever falling back to fabricated product fields.
 */
export const ProductReviewStatsContext = createContext<Record<string, ProductReviewStats>>({});

export const STOREFRONT_TOAST_EVENT = 'kenax:storefront-toast';

export function emitStorefrontToast(message: string): void {
  if (typeof window === 'undefined' || !message) return;
  try {
    window.dispatchEvent(
      new CustomEvent(STOREFRONT_TOAST_EVENT, {
        detail: { message },
      })
    );
  } catch {
    // Ignore custom event dispatch errors in restricted environments
  }
}

interface ProductCardProps {
  product: Product;
  onAddToCart: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onBuyNow?: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onQuickView: (product: Product) => void;
  onToggleWishlist: (product: Product) => void;
  isWishlisted: boolean;
  currentRole?: UserRole;
  isLoggedIn?: boolean;
  onOpenCustomerAuth?: () => void;
  viewMode?: 'grid' | 'list';
  reviewStats?: ProductReviewStats | null;
  lowStockThreshold?: number;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBnDigits(val: string | number): string {
  return String(val).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function resolveInitialImg(raw: string): string {
  if (!raw) return NEUTRAL_PRODUCT_PLACEHOLDER;
  const syncMedia = raw.startsWith('media://') ? getSynchronouslyResolvedMedia(raw) : null;
  const effectiveRaw = syncMedia || raw;
  return effectiveRaw.startsWith('media://')
    ? effectiveRaw
    : getOptimizedImageUrl(effectiveRaw, 600);
}

export const ProductCard: React.FC<ProductCardProps> = React.memo(
  ({
    product,
    onAddToCart,
    onBuyNow,
    onQuickView,
    onToggleWishlist,
    isWishlisted,
    viewMode = 'grid',
    reviewStats,
    lowStockThreshold = 5,
  }) => {
    const { language, t } = useLanguage();
    const isBn = language === 'bn';
    const reviewStatsFromContext = useContext(ProductReviewStatsContext);
    const cardDesign = useContext(ProductCardDesignContext);

    const rawPrimaryImage =
      product.images?.[0] && product.images[0].trim() !== ''
        ? product.images[0].trim()
        : NEUTRAL_PRODUCT_PLACEHOLDER;

    const rawSecondaryImage = useMemo(() => {
      if (!Array.isArray(product.images) || product.images.length < 2) return null;
      const second = product.images.find(
        (img) => typeof img === 'string' && img.trim() !== '' && img.trim() !== rawPrimaryImage
      );
      return second ? second.trim() : null;
    }, [product.images, rawPrimaryImage]);

    const [displayImage, setDisplayImage] = useState<string>(() => resolveInitialImg(rawPrimaryImage));
    const [secondaryDisplayImage, setSecondaryDisplayImage] = useState<string | null>(() =>
      rawSecondaryImage ? resolveInitialImg(rawSecondaryImage) : null
    );
    const [secondaryFailed, setSecondaryFailed] = useState(false);

    useEffect(() => {
      let isMounted = true;
      if (rawPrimaryImage.startsWith('media://')) {
        const syncVal = getSynchronouslyResolvedMedia(rawPrimaryImage);
        if (syncVal) {
          setDisplayImage(syncVal);
          markImageLoaded(syncVal, 600);
        } else {
          resolveOriginalImageMedia(rawPrimaryImage, product.id).then((url) => {
            if (isMounted) {
              const validUrl =
                url && !url.startsWith('media://') ? url : NEUTRAL_PRODUCT_PLACEHOLDER;
              setDisplayImage(validUrl);
              markImageLoaded(validUrl, 600);
            }
          });
        }
      } else {
        const optimized = getOptimizedImageUrl(rawPrimaryImage, 600);
        setDisplayImage(optimized);
        if (isImagePreloaded(optimized, 600)) {
          markImageLoaded(optimized, 600);
        }
      }
      return () => {
        isMounted = false;
      };
    }, [rawPrimaryImage, product.id]);

    useEffect(() => {
      let isMounted = true;
      setSecondaryFailed(false);
      if (!rawSecondaryImage) {
        setSecondaryDisplayImage(null);
        return;
      }
      if (rawSecondaryImage.startsWith('media://')) {
        const syncVal = getSynchronouslyResolvedMedia(rawSecondaryImage);
        if (syncVal) {
          setSecondaryDisplayImage(syncVal);
        } else {
          resolveOriginalImageMedia(rawSecondaryImage, product.id).then((url) => {
            if (isMounted) {
              setSecondaryDisplayImage(url && !url.startsWith('media://') ? url : null);
            }
          });
        }
      } else {
        setSecondaryDisplayImage(getOptimizedImageUrl(rawSecondaryImage, 600));
      }
      return () => {
        isMounted = false;
      };
    }, [rawSecondaryImage, product.id]);

    // ONE badge max per product card: Warm Marigold #E9A426 discount badge computed strictly from price vs originalPrice
    const discountBadgeText = (() => {
      const pct = computeProductDiscountPercent(product.price, product.originalPrice);
      return pct > 0 ? `-${pct}%` : null;
    })();

    // Real review rating & count from the same live reviews source as ProductPageView.
    // Never falls back to static/seeded product.rating (which can show fabricated 4.9 on 0-review products).
    const resolvedReviewStats =
      reviewStats !== undefined ? reviewStats : reviewStatsFromContext?.[product.id] ?? null;

    const effectiveReview = useMemo(() => {
      if (resolvedReviewStats && resolvedReviewStats.count > 0 && resolvedReviewStats.average > 0) {
        return {
          rating: Math.min(5, Math.max(0, Number(resolvedReviewStats.average))),
          count: resolvedReviewStats.count,
        };
      }
      return null;
    }, [resolvedReviewStats]);

    const hasVariants = useMemo(() => doesProductHaveVariants(product), [product]);
    const variantPromptText = useMemo(() => {
      if (!hasVariants) return '';
      const schema = resolveProductVariantSchema(product);
      const hasColor = schema.axes.some((ax) => isColorAxis(ax));
      const hasSize = schema.axes.some((ax) => isSizeAxis(ax));
      if (hasColor && hasSize) return t('রং / সাইজ বেছে নিন', 'Choose colour / size');
      if (hasColor) return t('রং বেছে নিন', 'Choose colour');
      if (hasSize) return t('সাইজ বেছে নিন', 'Choose size');
      return t('ভ্যারিয়েন্ট বেছে নিন', 'Choose variant');
    }, [hasVariants, product, t]);

    const isPreOrder = Boolean(product.isPreOrder);
    const stockStatus = getProductStockStatus(product);
    const isUnverifiedStock = !isPreOrder && isPlaceholderStock999(product);
    const isOutOfStock = !isPreOrder && (stockStatus === 'out_of_stock' || isUnverifiedStock);
    const isLowStock =
      !isPreOrder &&
      !isUnverifiedStock &&
      stockStatus === 'in_stock' &&
      typeof product.stock === 'number' &&
      product.stock > 0 &&
      product.stock <= Math.max(1, lowStockThreshold);

    const showHoverSecondary = Boolean(secondaryDisplayImage) && !secondaryFailed;

    const isList = viewMode === 'list';

    const listShortDescription = useMemo(() => {
      if (!isList || !product.shortDescription || isGibberishOrEmptyText(product.shortDescription)) {
        return '';
      }
      return stripHtmlToPlainText(product.shortDescription);
    }, [isList, product.shortDescription]);

    const handleCardCartClick = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isUnverifiedStock) {
        emitStorefrontToast(t('স্টক যাচাই প্রয়োজন', 'Stock verification pending'));
        return;
      }
      if (hasVariants) {
        emitStorefrontToast(variantPromptText);
        onQuickView(product);
        return;
      }
      onAddToCart(product, 1, undefined, displayImage || product.images?.[0]);
    };

    const handleCardOrderClick = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isUnverifiedStock) {
        emitStorefrontToast(t('স্টক যাচাই প্রয়োজন', 'Stock verification pending'));
        return;
      }
      if (hasVariants) {
        emitStorefrontToast(variantPromptText);
        onQuickView(product);
        return;
      }
      const chosenImage = displayImage || product.images?.[0];
      if (onBuyNow) {
        onBuyNow(product, 1, undefined, chosenImage);
      } else {
        onAddToCart(product, 1, undefined, chosenImage);
      }
    };

    return (
      <div
        className={`product-card-contain cq-product-card bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] hover:border-[#0E6B5C]/50 hover:shadow-[0_10px_28px_-8px_rgba(27,27,27,0.1)] transition-all duration-200 overflow-hidden group ${
          isList
            ? 'h-full flex flex-row items-stretch'
            : 'md:h-full self-start md:self-stretch flex flex-col md:justify-between'
        }`}
      >
        {/* Product Image */}
        {cardDesign.showImage && (
          <div
            onClick={() => onQuickView(product)}
            className={`relative bg-[#FAF6F0] overflow-hidden cursor-pointer ${
              isList
                ? 'w-28 sm:w-44 md:w-48 shrink-0 self-stretch min-h-[124px] sm:min-h-[164px]'
                : 'aspect-square'
            }`}
          >
            {/* Single Discount Badge (Warm Marigold) */}
            {cardDesign.showOriginalPriceAndDiscount && discountBadgeText && !isOutOfStock && (
              <span
                className={`absolute z-10 rounded-lg bg-[#E9A426] text-[#1B1B1B] font-bold tracking-tight ${
                  isList ? 'top-2 left-2 px-1.5 py-0.5 text-[10px]' : 'top-2.5 left-2.5 px-2.5 py-1 text-[11px]'
                }`}
              >
                {discountBadgeText}
              </span>
            )}

            {/* Out of Stock Overlay Badge */}
            {cardDesign.showStockText && isOutOfStock && (
              <span
                className={`absolute z-10 rounded-lg bg-[#1B1B1B]/80 text-white font-semibold tracking-tight ${
                  isList ? 'top-2 left-2 px-2 py-0.5 text-[10px]' : 'top-2.5 left-2.5 px-2.5 py-1 text-[11px]'
                }`}
              >
                {t('স্টক শেষ', 'Out of Stock')}
              </span>
            )}

            {/* Wishlist Toggle */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleWishlist(product);
              }}
              className={`absolute z-10 rounded-full flex items-center justify-center transition-colors cursor-pointer bg-white/95 border border-[#EDE7DD] ${
                isList ? 'top-2 right-2 w-7 h-7' : 'top-2.5 right-2.5 w-8 h-8'
              } ${isWishlisted ? 'text-[#0E6B5C]' : 'text-[#5C5A57] hover:text-[#0E6B5C]'}`}
              aria-label={t('উইশলিস্ট', 'Wishlist')}
            >
              <Heart
                className={`${isList ? 'w-3.5 h-3.5' : 'w-4 h-4'} ${
                  isWishlisted ? 'fill-[#0E6B5C] text-[#0E6B5C]' : ''
                }`}
              />
            </button>

            {/* Primary Image */}
            <img
              src={displayImage}
              alt={product.name}
              referrerPolicy="no-referrer"
              className={`w-full h-full object-cover object-center transition-all duration-300 ${
                isOutOfStock ? 'opacity-65 grayscale-[25%]' : 'group-hover:scale-105'
              } ${showHoverSecondary ? 'md:group-hover:opacity-0' : ''}`}
              loading="lazy"
              decoding="async"
              onLoad={() => markImageLoaded(displayImage, 600)}
              onError={(e) => handleImageError(e, rawPrimaryImage)}
            />

            {/* Real Secondary Image Hover Preview (Desktop only, compositor opacity fade) */}
            {showHoverSecondary && secondaryDisplayImage && (
              <img
                src={secondaryDisplayImage}
                alt={isBn ? `${product.banglaName || product.name} — ছবি ২` : `${product.name} — view 2`}
                referrerPolicy="no-referrer"
                loading="lazy"
                decoding="async"
                onError={() => setSecondaryFailed(true)}
                className="hidden md:block absolute inset-0 w-full h-full object-cover object-center opacity-0 group-hover:opacity-100 group-hover:scale-105 transition-all duration-300 pointer-events-none"
              />
            )}
          </div>
        )}

        {/* Product Details */}
        <div
          className={`flex-1 flex flex-col min-w-0 ${
            isList
              ? 'justify-between p-3 sm:p-4 gap-2 sm:gap-2.5'
              : 'justify-start md:justify-between p-2.5 sm:p-3.5 gap-1.5 md:gap-2'
          }`}
        >
          <div className="space-y-1 min-w-0">
            {cardDesign.showName && (
              <h3
                onClick={() => onQuickView(product)}
                className={`font-semibold text-[#1B1B1B] hover:text-[#0E6B5C] transition-colors line-clamp-2 cursor-pointer leading-snug ${
                  isList ? 'text-xs sm:text-base' : 'text-xs sm:text-sm md:min-h-[2.45rem]'
                }`}
                title={isBn && product.banglaName ? product.banglaName : product.name}
              >
                {isBn && product.banglaName ? product.banglaName : product.name}
              </h3>
            )}

            {/* Real Rating (only when real reviews exist) & Low Stock */}
            {((cardDesign.showRating && effectiveReview) || (cardDesign.showStockText && isLowStock)) && (
              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] leading-tight">
                {cardDesign.showRating && effectiveReview && (
                  <span
                    className="inline-flex items-center gap-1 text-[#5C5A57] font-medium tabular-nums"
                    aria-label={
                      isBn
                        ? `৫ এর মধ্যে ${toBnDigits(effectiveReview.rating.toFixed(1))} রেটিং, ${toBnDigits(effectiveReview.count)}টি রিভিউ`
                        : `Rating ${effectiveReview.rating.toFixed(1)} out of 5 from ${effectiveReview.count} ${
                            effectiveReview.count === 1 ? 'review' : 'reviews'
                          }`
                    }
                  >
                    <Star className="w-3 h-3 fill-[#E9A426] text-[#E9A426] shrink-0" />
                    <span className="font-semibold text-[#1B1B1B]">
                      {effectiveReview.rating.toFixed(1)}
                    </span>
                    <span className="text-[#9A968F]">({effectiveReview.count})</span>
                  </span>
                )}

                {cardDesign.showRating && effectiveReview && cardDesign.showStockText && isLowStock && (
                  <span aria-hidden="true" className="text-[#D4CEC4]">
                    ·
                  </span>
                )}

                {cardDesign.showStockText && isLowStock && (
                  <span className="text-[#B45309] font-semibold tabular-nums">
                    {t(`মাত্র ${product.stock}টি বাকি`, `Only ${product.stock} left`)}
                  </span>
                )}
              </div>
            )}
            {/* Desktop Shop List View Short Description (hidden on mobile) */}
            {isList && listShortDescription && (
              <div className="hidden md:block pt-0.5">
                <p className="text-xs text-[#5C5A57] leading-relaxed line-clamp-2">
                  {listShortDescription}
                </p>
              </div>
            )}
          </div>

          {(cardDesign.showPrice ||
            cardDesign.showOriginalPriceAndDiscount ||
            cardDesign.buttonMode !== 'none') && (
            <div
              className={`border-t border-[#EDE7DD] ${
                isList
                  ? 'pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4'
                  : 'pt-1.5 md:pt-2 space-y-1.5 md:space-y-2'
              }`}
            >
              {/* Price Row + Pre-Order Badge + Quiet Deep Teal Verified Tick */}
              {(cardDesign.showPrice ||
                isPreOrder ||
                (cardDesign.showOriginalPriceAndDiscount &&
                  (product.originalPrice || 0) > (product.price || 0))) && (
                <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0 flex-wrap">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    {cardDesign.showPrice && (
                      <span
                        className={`font-bold text-[#1B1B1B] tracking-tight tabular-nums ${
                          isList ? 'text-sm sm:text-lg' : 'text-sm sm:text-base'
                        }`}
                      >
                        ৳{(product.price || 0).toLocaleString('en-BD')}
                      </span>
                    )}
                    {cardDesign.showOriginalPriceAndDiscount &&
                      (product.originalPrice || 0) > (product.price || 0) && (
                        <span className="text-[11px] sm:text-xs text-[#9A968F] line-through tabular-nums">
                          ৳{(product.originalPrice || 0).toLocaleString('en-BD')}
                        </span>
                      )}
                    {isPreOrder && (
                      <span
                        data-testid="storefront-card-preorder-badge"
                        className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F2A007] text-[#1B1B1B] text-[10px] sm:text-[11px] font-bold shrink-0"
                      >
                        প্রি অর্ডার চলছে
                      </span>
                    )}
                  </div>
                  <CheckCircle2
                    className="w-4 h-4 text-[#0E6B5C] shrink-0"
                    aria-label="KenaX Verified"
                  />
                </div>
              )}

              {/* Action Buttons */}
              {cardDesign.buttonMode !== 'none' &&
                (isOutOfStock ? (
                  <button
                    type="button"
                    disabled
                    className={`w-full py-2.5 px-3 rounded-xl bg-[#FAF6F0] text-[#9A968F] border border-[#EDE7DD] font-semibold text-xs cursor-not-allowed ${
                      isList ? 'sm:w-auto sm:min-w-[160px] shrink-0' : ''
                    }`}
                  >
                    {t('স্টক শেষ', 'Out of Stock')}
                  </button>
                ) : !isPreOrder && stockStatus === 'upcoming' ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onQuickView(product);
                    }}
                    className={`w-full py-2.5 px-3 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] font-semibold text-xs transition-colors cursor-pointer ${
                      isList ? 'sm:w-auto sm:min-w-[160px] shrink-0' : ''
                    }`}
                  >
                    {t('শীঘ্রই আসছে', 'Coming Soon')}
                  </button>
                ) : cardDesign.buttonMode === 'order_only' ? (
                  <button
                    type="button"
                    onClick={handleCardOrderClick}
                    className={`w-full py-2 sm:py-2.5 px-3 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-xs flex items-center justify-center transition-colors cursor-pointer ${
                      isList ? 'sm:w-auto sm:min-w-[160px] shrink-0' : ''
                    }`}
                    title={
                      hasVariants
                        ? variantPromptText
                        : isPreOrder
                        ? 'প্রি অর্ডার করুন'
                        : cardDesign.orderButtonLabel
                    }
                  >
                    <span className="truncate">
                      {isPreOrder ? 'প্রি অর্ডার করুন' : cardDesign.orderButtonLabel}
                    </span>
                  </button>
                ) : cardDesign.buttonMode === 'cart_only' ? (
                  <button
                    type="button"
                    onClick={handleCardCartClick}
                    className={`w-full py-2 sm:py-2.5 px-3 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      isList ? 'sm:w-auto sm:min-w-[160px] shrink-0' : ''
                    }`}
                    title={
                      hasVariants
                        ? variantPromptText
                        : isPreOrder
                        ? 'প্রি অর্ডার করুন'
                        : cardDesign.cartButtonLabel
                    }
                  >
                    <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {isPreOrder ? 'প্রি অর্ডার করুন' : cardDesign.cartButtonLabel}
                    </span>
                  </button>
                ) : (
                  <div
                    className={`grid grid-cols-2 gap-1.5 sm:gap-2 ${
                      isList ? 'w-full sm:w-[240px] shrink-0' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={handleCardCartClick}
                      className="py-2 sm:py-2.5 px-1.5 sm:px-2 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] font-semibold text-[11px] sm:text-xs flex items-center justify-center gap-1 transition-colors cursor-pointer min-w-0"
                      title={hasVariants ? variantPromptText : cardDesign.cartButtonLabel}
                    >
                      <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{cardDesign.cartButtonLabel}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCardOrderClick}
                      className="py-2 sm:py-2.5 px-1.5 sm:px-2 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-[11px] sm:text-xs flex items-center justify-center transition-colors cursor-pointer min-w-0"
                      title={
                        hasVariants
                          ? variantPromptText
                          : isPreOrder
                          ? 'প্রি অর্ডার করুন'
                          : cardDesign.orderButtonLabel
                      }
                    >
                      <span className="truncate">
                        {isPreOrder ? 'প্রি অর্ডার করুন' : cardDesign.orderButtonLabel}
                      </span>
                    </button>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    );
  }
);
