import React, { useState, useMemo, useRef } from 'react';
import {
  X,
  Trash2,
  ArrowRight,
  Tag,
  ShieldCheck,
  Truck,
  ShoppingBag,
  Minus,
  Plus,
} from 'lucide-react';
import { OrderItem, Product, SiteSettings } from '../types';
import { CartItemImage } from './CartItemImage';
import { useLanguage } from '../context/LanguageContext';
import { getOptimizedImageUrl } from '../utils/imageOptimizer';
import { formatOrderItemVariantLabel } from '../utils/variantSystem';
import {
  getUnifiedDeliverySettings,
  computeUnifiedDeliveryCharge,
  resolveCartItemMaxStock,
} from '../utils/deliveryZoneHelper';
import { toBanglaDigits } from '../lib/landingPageHelpers';
import { getProductTotalStock, formatStorefrontUnavailableMessage } from '../utils/stockUtils';
import { emitStorefrontToast } from './ProductCard';
import emptyCartFlatlayImg from '../assets/images/empty_cart_flatlay_1795335560566.jpg';

export type CouponApplyResult = boolean | { ok: boolean; error?: string };

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  cartItems: OrderItem[];
  onUpdateQuantity: (productId: string, quantity: number, targetVariant?: string) => void;
  onRemoveItem: (productId: string, targetVariant?: string) => void;
  onCheckout: () => void;
  appliedCoupon: string | null;
  discountAmount: number;
  onApplyCoupon: (code: string) => CouponApplyResult;
  onRemoveCoupon: () => void;
  deliveryCharge: number;
  outsideDeliveryCharge?: number;
  siteSettings?: SiteSettings;
  products?: Product[];
  onSelectProduct?: (product: Product) => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  cartItems,
  onUpdateQuantity,
  onRemoveItem,
  onCheckout,
  appliedCoupon,
  discountAmount,
  onApplyCoupon,
  onRemoveCoupon,
  deliveryCharge,
  outsideDeliveryCharge,
  siteSettings,
  products = [],
  onSelectProduct,
}) => {
  const { language, t } = useLanguage();
  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState('');
  const [showCouponForm, setShowCouponForm] = useState(false);

  // Mobile bottom sheet delivery area & swipe-down state
  const [mobileDeliveryArea, setMobileDeliveryArea] = useState<'inside' | 'outside'>(() => {
    try {
      const saved = localStorage.getItem('kenax_cart_delivery_area');
      if (saved === 'outside' || saved === 'inside') return saved;
    } catch {}
    return 'inside';
  });
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const touchStartYRef = useRef<number | null>(null);

  const handleSelectMobileArea = (area: 'inside' | 'outside') => {
    setMobileDeliveryArea(area);
    try {
      localStorage.setItem('kenax_cart_delivery_area', area);
    } catch {}
  };

  const subtotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const allItemsFreeDelivery =
    cartItems.length > 0 &&
    cartItems.every((item) => {
      const prod = products.find((p) => p.id === item.productId);
      return Boolean(prod?.freeDelivery);
    });

  // Resolve unified delivery settings from siteSettings (single source of truth)
  const unifiedDelivery = useMemo(() => getUnifiedDeliverySettings(siteSettings), [siteSettings]);
  const insideFee = Number.isFinite(unifiedDelivery.insideDhakaFee)
    ? unifiedDelivery.insideDhakaFee
    : Number(deliveryCharge ?? 60);
  const outsideFee = Number.isFinite(unifiedDelivery.outsideDhakaFee)
    ? unifiedDelivery.outsideDhakaFee
    : Number(outsideDeliveryCharge ?? 120);

  const desktopDeliveryEval = useMemo(
    () =>
      computeUnifiedDeliveryCharge({
        subtotal,
        zoneCharge: insideFee,
        allItemsFreeDelivery,
        siteSettings,
      }),
    [subtotal, insideFee, allItemsFreeDelivery, siteSettings]
  );

  const effectiveDeliveryCharge = desktopDeliveryEval.charge;
  const finalTotal = Math.max(0, subtotal - discountAmount + effectiveDeliveryCharge);
  const totalItemsCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);
  const showFreeDeliveryBanner = unifiedDelivery.isFreeDeliveryEnabled || allItemsFreeDelivery;
  const freeDeliveryRemaining = desktopDeliveryEval.amountToFreeDelivery;
  const freeDeliveryProgress =
    allItemsFreeDelivery || desktopDeliveryEval.isFreeByThreshold
      ? 100
      : unifiedDelivery.isFreeDeliveryEnabled && unifiedDelivery.freeDeliveryThreshold > 0
        ? Math.min(100, Math.round((subtotal / unifiedDelivery.freeDeliveryThreshold) * 100))
        : 0;

  // Mobile sheet totals based on selected delivery area (with unified free delivery threshold applied)
  const mobileZoneCharge = mobileDeliveryArea === 'inside' ? insideFee : outsideFee;
  const mobileDeliveryEval = useMemo(
    () =>
      computeUnifiedDeliveryCharge({
        subtotal,
        zoneCharge: mobileZoneCharge,
        allItemsFreeDelivery,
        siteSettings,
      }),
    [subtotal, mobileZoneCharge, allItemsFreeDelivery, siteSettings]
  );
  const mobileEffectiveDeliveryCharge = mobileDeliveryEval.charge;
  const mobileFinalTotal = Math.max(0, subtotal - discountAmount + mobileEffectiveDeliveryCharge);

  // Complete the look: 2 related products not already in cart (for desktop drawer)
  const relatedProducts = useMemo(() => {
    const inCartIds = new Set(cartItems.map((i) => i.productId));
    return products
      .filter(
        (p) =>
          p &&
          !inCartIds.has(p.id) &&
          p.status !== 'draft' &&
          p.status !== 'archived' &&
          p.publishStatus !== 'draft' &&
          getProductTotalStock(p) > 0
      )
      .slice(0, 2);
  }, [products, cartItems]);

  if (!isOpen) return null;

  const handleApplyCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponInput.trim()) return;
    const rawResult = onApplyCoupon(couponInput.trim());
    const ok = typeof rawResult === 'boolean' ? rawResult : Boolean(rawResult?.ok);
    const errMsg = typeof rawResult === 'object' && rawResult?.error ? rawResult.error : '';
    if (ok) {
      setCouponError('');
      setCouponInput('');
      setShowCouponForm(false);
    } else {
      setCouponError(errMsg || t('কুপন কোডটি সঠিক নয়।', 'Invalid coupon code.'));
    }
  };

  // Swipe-down gesture handlers for the mobile bottom sheet
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touchStartYRef.current = e.touches[0].clientY;
    setIsDraggingSheet(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null) return;
    const deltaY = e.touches[0].clientY - touchStartYRef.current;
    if (deltaY > 0) {
      setDragOffsetY(deltaY);
    } else {
      setDragOffsetY(0);
    }
  };

  const handleTouchEnd = () => {
    if (dragOffsetY > 90) {
      setDragOffsetY(0);
      setIsDraggingSheet(false);
      touchStartYRef.current = null;
      onClose();
      return;
    }
    setDragOffsetY(0);
    setIsDraggingSheet(false);
    touchStartYRef.current = null;
  };

  return (
    <>
      {/* =====================================================================
          1. MOBILE SLIDE-UP BOTTOM SHEET (Visible only on mobile < 640px)
          ===================================================================== */}
      <div
        onClick={onClose}
        className="fixed inset-0 z-50 sm:hidden bg-[#1B1B1B]/50 backdrop-blur-[2px] flex flex-col justify-end animate-in fade-in duration-200 font-bangla"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
            transition: isDraggingSheet ? 'none' : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className="w-full max-h-[88vh] bg-white rounded-t-3xl shadow-[0_-10px_35px_-5px_rgba(0,0,0,0.2)] flex flex-col overflow-hidden border-t border-[#EDE7DD] animate-in slide-in-from-bottom duration-250 pb-[env(safe-area-inset-bottom,0px)]"
        >
          {/* Swipe Handle + Sheet Header (Touch-draggable to swipe down & close) */}
          <div
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className="pt-2.5 pb-3.5 px-4 bg-white border-b border-[#EDE7DD] shrink-0 select-none touch-none"
          >
            <div className="w-11 h-1.5 bg-[#D8D2C7] rounded-full mx-auto mb-3" />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-lg font-extrabold text-[#1B1B1B] tracking-tight">
                  আপনার কার্ট
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-[#ECF5F3] text-[#0E6B5C] border border-[#0E6B5C]/20 text-xs font-bold shrink-0">
                  {toBanglaDigits(totalItemsCount)}টা পণ্য
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EDE7DD] text-[#5C5A57] active:bg-[#EDE7DD] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {cartItems.length === 0 ? (
            /* Empty Cart State inside Bottom Sheet */
            <div className="px-5 py-10 flex flex-col items-center text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-[#ECF5F3] text-[#0E6B5C] flex items-center justify-center">
                <ShoppingBag className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-[#1B1B1B]">আপনার কার্ট খালি</h3>
                <p className="text-xs text-[#5C5A57] max-w-[240px]">
                  পছন্দের পণ্য কার্টে যোগ করে সহজেই অর্ডার সম্পন্ন করুন।
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full max-w-[220px] py-3 rounded-xl bg-[#0E6B5C] active:bg-[#0B564A] text-white font-bold text-sm transition-colors cursor-pointer"
              >
                কেনাকাটা করুন
              </button>
            </div>
          ) : (
            <>
              {/* Scrollable Cart Items List */}
              <div className="flex-1 overflow-y-auto px-4 py-3 divide-y divide-[#F1ECE3] overscroll-contain">
                {cartItems.map((item, index) => {
                  const matchedProduct = products.find((p) => p.id === item.productId);
                  const variantDisplayLabel = formatOrderItemVariantLabel(item);
                  const lineTotal = item.price * item.quantity;
                  const maxStock = resolveCartItemMaxStock(item, products);
                  const isAtStockCap = maxStock !== null && item.quantity >= maxStock;

                  return (
                    <div
                      key={`${item.productId}_${item.variantId || item.variant || ''}_${item.selectedSize || ''}_${item.selectedColor || ''}_${index}`}
                      className="py-3 first:pt-0.5 last:pb-0.5 flex items-start gap-3"
                    >
                      {/* Thumbnail */}
                      <div
                        onClick={() => {
                          if (matchedProduct && onSelectProduct) {
                            onSelectProduct(matchedProduct);
                            onClose();
                          }
                        }}
                        className="w-15 h-15 rounded-xl overflow-hidden border border-[#EDE7DD] bg-[#FAF6F0] shrink-0 cursor-pointer"
                      >
                        <CartItemImage
                          item={item}
                          product={matchedProduct}
                          sizeClassName="w-15 h-15"
                        />
                      </div>

                      {/* Item Info + Controls */}
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <h4
                            onClick={() => {
                              if (matchedProduct && onSelectProduct) {
                                onSelectProduct(matchedProduct);
                                onClose();
                              }
                            }}
                            className="text-xs font-bold text-[#1B1B1B] leading-snug line-clamp-2 cursor-pointer"
                          >
                            {language === 'bn' && matchedProduct?.banglaName
                              ? matchedProduct.banglaName
                              : item.productName}
                          </h4>

                          {/* "সরান" Remove Action */}
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.productId, item.variant)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold text-[#DC2626] bg-[#FEF2F2] active:bg-[#FEE2E2] transition-colors cursor-pointer shrink-0"
                            aria-label="সরান"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>সরান</span>
                          </button>
                        </div>

                        {(matchedProduct ? matchedProduct.isPreOrder : item.isPreOrder) && (
                          <div className="pt-0.5">
                            <span
                              data-testid="cart-item-preorder-badge"
                              className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#F2A007] text-[#1B1B1B] text-[10px] font-bold leading-none"
                            >
                              প্রি অর্ডার
                            </span>
                          </div>
                        )}

                        {variantDisplayLabel && (
                          <p className="text-[11px] font-medium text-[#5C5A57] truncate">
                            {variantDisplayLabel}
                          </p>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <div className="min-w-0">
                            <span className="text-sm font-extrabold text-[#0E6B5C]">
                              ৳{toBanglaDigits(lineTotal.toLocaleString('en-BD'))}
                            </span>
                            {item.quantity > 1 && (
                              <span className="block text-[10px] text-[#6B7280]">
                                ৳{toBanglaDigits(item.price.toLocaleString('en-BD'))} ×{' '}
                                {toBanglaDigits(item.quantity)}
                              </span>
                            )}
                          </div>

                          {/* Quantity Stepper (− / +) */}
                          <div className="flex flex-col items-end gap-0.5 shrink-0">
                            <div className="inline-flex items-center rounded-xl border border-[#D8D2C7] bg-[#FAF6F0] h-8">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateQuantity(item.productId, item.quantity - 1, item.variant)
                                }
                                className="w-8 h-full flex items-center justify-center text-[#1B1B1B] active:bg-[#EDE7DD] rounded-l-xl cursor-pointer"
                                aria-label="পরিমাণ কমান"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="px-2.5 text-xs font-extrabold text-[#1B1B1B] min-w-[26px] text-center">
                                {toBanglaDigits(item.quantity)}
                              </span>
                              <button
                                type="button"
                                aria-disabled={isAtStockCap}
                                onClick={() => {
                                  if (isAtStockCap && maxStock !== null) {
                                    emitStorefrontToast(formatStorefrontUnavailableMessage(maxStock <= 0));
                                    return;
                                  }
                                  onUpdateQuantity(item.productId, item.quantity + 1, item.variant);
                                }}
                                className={`w-8 h-full flex items-center justify-center text-[#1B1B1B] active:bg-[#EDE7DD] rounded-r-xl ${
                                  isAtStockCap
                                    ? 'opacity-40 cursor-not-allowed'
                                    : 'cursor-pointer'
                                }`}
                                aria-label="পরিমাণ বাড়ান"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {isAtStockCap && maxStock !== null && (
                              <span className="text-[10px] font-semibold text-[#B45309]">
                                {formatStorefrontUnavailableMessage(maxStock <= 0)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pinned Bottom Area: Delivery Area Selector + Summary + Order Button */}
              <div className="p-4 bg-[#FAF6F0] border-t border-[#EDE7DD] shrink-0 space-y-3">
                {/* ডেলিভারি এলাকা Selector */}
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-[#1B1B1B]">ডেলিভারি এলাকা</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectMobileArea('inside')}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
                        mobileDeliveryArea === 'inside'
                          ? 'bg-[#ECF5F3] border-[#0E6B5C] ring-1 ring-[#0E6B5C]'
                          : 'bg-white border-[#DDD6CA]'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="block text-xs font-extrabold text-[#1B1B1B] truncate">
                          ঢাকার ভিতরে
                        </span>
                        <span className="block text-[11px] font-bold text-[#0E6B5C]">
                          {allItemsFreeDelivery || mobileDeliveryEval.isFreeByThreshold
                            ? 'ফ্রি'
                            : `৳${toBanglaDigits(insideFee.toLocaleString('en-BD'))}`}
                        </span>
                      </div>
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          mobileDeliveryArea === 'inside'
                            ? 'border-[#0E6B5C] bg-[#0E6B5C]'
                            : 'border-[#B8B2A8] bg-white'
                        }`}
                      >
                        {mobileDeliveryArea === 'inside' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        )}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectMobileArea('outside')}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
                        mobileDeliveryArea === 'outside'
                          ? 'bg-[#ECF5F3] border-[#0E6B5C] ring-1 ring-[#0E6B5C]'
                          : 'bg-white border-[#DDD6CA]'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="block text-xs font-extrabold text-[#1B1B1B] truncate">
                          ঢাকার বাইরে
                        </span>
                        <span className="block text-[11px] font-bold text-[#0E6B5C]">
                          {allItemsFreeDelivery || mobileDeliveryEval.isFreeByThreshold
                            ? 'ফ্রি'
                            : `৳${toBanglaDigits(outsideFee.toLocaleString('en-BD'))}`}
                        </span>
                      </div>
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          mobileDeliveryArea === 'outside'
                            ? 'border-[#0E6B5C] bg-[#0E6B5C]'
                            : 'border-[#B8B2A8] bg-white'
                        }`}
                      >
                        {mobileDeliveryArea === 'outside' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        )}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Live Cost Summary */}
                <div className="bg-white rounded-xl border border-[#EDE7DD] px-3.5 py-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-[#5C5A57]">
                    <span>পণ্যের দাম</span>
                    <span className="font-bold text-[#1B1B1B]">
                      ৳{toBanglaDigits(subtotal.toLocaleString('en-BD'))}
                    </span>
                  </div>
                  {discountAmount > 0 && (
                    <div className="flex items-center justify-between text-[#1E7A46] font-bold">
                      <span>ডিসকাউন্ট</span>
                      <span>-৳{toBanglaDigits(discountAmount.toLocaleString('en-BD'))}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[#5C5A57]">
                    <span>
                      ডেলিভারি চার্জ ({mobileDeliveryArea === 'inside' ? 'ঢাকার ভিতরে' : 'ঢাকার বাইরে'})
                    </span>
                    <span className="font-bold text-[#1B1B1B]">
                      {mobileEffectiveDeliveryCharge === 0
                        ? 'ফ্রি'
                        : `৳${toBanglaDigits(mobileEffectiveDeliveryCharge.toLocaleString('en-BD'))}`}
                    </span>
                  </div>
                  <div className="pt-1.5 border-t border-[#EDE7DD] flex items-center justify-between">
                    <span className="text-sm font-extrabold text-[#1B1B1B]">মোট</span>
                    <span className="text-base font-extrabold text-[#0E6B5C]">
                      ৳{toBanglaDigits(mobileFinalTotal.toLocaleString('en-BD'))}
                    </span>
                  </div>
                </div>

                {/* Big Full-Width Action Button */}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onCheckout();
                  }}
                  className="w-full py-3.5 px-5 rounded-xl bg-[#0E6B5C] active:bg-[#0B564A] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                >
                  <span>অর্ডার করতে এগিয়ে যান</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* =====================================================================
          2. DESKTOP SIDE DRAWER (Unchanged, visible on >= 640px)
          ===================================================================== */}
      <div
        onClick={onClose}
        className="hidden sm:flex fixed inset-0 z-50 overflow-hidden bg-[#1B1B1B]/45 backdrop-blur-[2px] justify-end transition-all"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full sm:max-w-md bg-white h-full shadow-2xl flex flex-col justify-between border-l border-[#EDE7DD]"
        >
          {/* Warm Ivory Header */}
          <div className="px-5 py-4 bg-[#FAF6F0] border-b border-[#EDE7DD] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <h2 className="sf-serif text-lg font-bold text-[#1B1B1B]">
                {t('আপনার কার্ট', 'Your Cart')}
              </h2>
              <span className="px-2.5 py-0.5 rounded-lg bg-[#FDF5E4] text-[#9A6708] border border-[#E9A426]/40 text-xs font-bold">
                {totalItemsCount} {t('টি', totalItemsCount === 1 ? 'item' : 'items')}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-[#5C5A57] hover:text-[#1B1B1B] hover:bg-white transition-colors cursor-pointer"
              aria-label={t('বন্ধ করুন', 'Close cart')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Thin Deep Teal Free Delivery Progress Bar (ONLY shown when free delivery threshold is configured or product has freeDelivery) */}
          {cartItems.length > 0 && showFreeDeliveryBanner && (
            <div className="px-5 py-3 bg-white border-b border-[#EDE7DD] space-y-1.5 shrink-0">
              <div className="flex items-center gap-2 text-xs text-[#5C5A57]">
                <Truck className="w-4 h-4 text-[#0E6B5C] shrink-0" />
                {freeDeliveryRemaining === 0 || effectiveDeliveryCharge === 0 ? (
                  <span className="font-semibold text-[#1E7A46]">
                    {t('আপনার অর্ডারে ফ্রি ডেলিভারি আনলক হয়েছে!', 'You have unlocked FREE delivery!')}
                  </span>
                ) : (
                  <span>
                    {t(
                      `আরও ৳${freeDeliveryRemaining.toLocaleString('en-BD')} যোগ করলে ফ্রি ডেলিভারি`,
                      `Add ৳${freeDeliveryRemaining.toLocaleString('en-BD')} more for free delivery`
                    )}
                  </span>
                )}
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#EDE7DD] overflow-hidden">
                <div
                  className="h-full bg-[#0E6B5C] rounded-full transition-all duration-300"
                  style={{ width: `${effectiveDeliveryCharge === 0 ? 100 : freeDeliveryProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Cart Items & Complete the Look */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {cartItems.length === 0 ? (
              <div className="py-6 flex flex-col items-center text-center space-y-5">
                <div className="w-full max-w-[260px] aspect-[4/3] rounded-xl overflow-hidden border border-[#EDE7DD] bg-[#FAF6F0]">
                  <img
                    src={emptyCartFlatlayImg}
                    alt={t('খালি কার্ট', 'Empty Cart')}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="space-y-1.5">
                  <h3 className="sf-serif text-xl font-bold text-[#1B1B1B]">
                    {t('আপনার কার্ট এখনও খালি', 'Your cart is empty')}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#5C5A57] max-w-xs">
                    {t(
                      'নতুন কালেকশন থেকে পছন্দের পণ্য বেছে নিন।',
                      'Explore our latest arrivals and pick something you love.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-7 py-3 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm transition-colors cursor-pointer"
                >
                  {t('নতুন কালেকশন দেখুন', 'Shop New Arrivals')}
                </button>
              </div>
            ) : (
              <>
                <div className="divide-y divide-[#EDE7DD]">
                  {cartItems.map((item, index) => {
                    const matchedProduct = products.find((p) => p.id === item.productId);
                    const variantDisplayLabel = formatOrderItemVariantLabel(item);
                    const maxStock = resolveCartItemMaxStock(item, products);
                    const isAtStockCap = maxStock !== null && item.quantity >= maxStock;
                    return (
                      <div
                        key={`${item.productId}_${item.variantId || item.variant || ''}_${item.selectedSize || ''}_${item.selectedColor || ''}_${index}`}
                        className="py-3.5 first:pt-0 flex items-start gap-3.5"
                      >
                        <div
                          onClick={() => {
                            if (matchedProduct && onSelectProduct) {
                              onSelectProduct(matchedProduct);
                              onClose();
                            }
                          }}
                          className="cursor-pointer shrink-0 rounded-xl overflow-hidden border border-[#EDE7DD]"
                        >
                          <CartItemImage
                            item={item}
                            product={matchedProduct}
                            sizeClassName="w-16 h-16 sm:w-20 sm:h-20"
                          />
                        </div>

                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <h4
                              onClick={() => {
                                if (matchedProduct && onSelectProduct) {
                                  onSelectProduct(matchedProduct);
                                  onClose();
                                }
                              }}
                              className="text-xs sm:text-sm font-semibold text-[#1B1B1B] hover:text-[#0E6B5C] line-clamp-2 cursor-pointer"
                            >
                              {item.productName}
                            </h4>
                            <button
                              type="button"
                              onClick={() => onRemoveItem(item.productId, item.variant)}
                              className="p-1 rounded-lg text-[#9A968F] hover:text-[#1B1B1B] hover:bg-[#FAF6F0] transition-colors cursor-pointer shrink-0"
                              aria-label={t('সরান', 'Remove item')}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          {(matchedProduct ? matchedProduct.isPreOrder : item.isPreOrder) && (
                            <div className="pt-0.5">
                              <span
                                data-testid="cart-item-preorder-badge"
                                className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#F2A007] text-[#1B1B1B] text-[10px] font-bold leading-none"
                              >
                                প্রি অর্ডার
                              </span>
                            </div>
                          )}

                          {variantDisplayLabel && (
                            <p className="text-[11px] font-medium text-[#5C5A57] truncate">
                              {variantDisplayLabel}
                            </p>
                          )}

                          <div className="flex items-center justify-between pt-1">
                            <span className="text-sm font-bold text-[#1B1B1B]">
                              ৳{(item.price * item.quantity).toLocaleString('en-BD')}
                            </span>

                            <div className="flex flex-col items-end gap-0.5">
                              <div className="inline-flex items-center rounded-xl border border-[#EDE7DD] bg-[#FAF6F0]">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateQuantity(item.productId, item.quantity - 1, item.variant)
                                  }
                                  className="px-2.5 py-1 text-xs font-bold text-[#1B1B1B] hover:text-[#0E6B5C] cursor-pointer"
                                  aria-label="Decrease quantity"
                                >
                                  -
                                </button>
                                <span className="px-2.5 text-xs font-bold text-[#1B1B1B] min-w-[24px] text-center">
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  aria-disabled={isAtStockCap}
                                  onClick={() => {
                                    if (isAtStockCap && maxStock !== null) {
                                      emitStorefrontToast(formatStorefrontUnavailableMessage(maxStock <= 0));
                                      return;
                                    }
                                    onUpdateQuantity(item.productId, item.quantity + 1, item.variant);
                                  }}
                                  className={`px-2.5 py-1 text-xs font-bold text-[#1B1B1B] hover:text-[#0E6B5C] ${
                                    isAtStockCap
                                      ? 'opacity-40 cursor-not-allowed'
                                      : 'cursor-pointer'
                                  }`}
                                  aria-label="Increase quantity"
                                >
                                  +
                                </button>
                              </div>
                              {isAtStockCap && maxStock !== null && (
                                <span className="text-[10px] font-semibold text-[#B45309]">
                                  {formatStorefrontUnavailableMessage(maxStock <= 0)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Complete the Look: 2 Small Related Product Cards */}
                {relatedProducts.length > 0 && (
                  <div className="pt-4 border-t border-[#EDE7DD] space-y-3">
                    <h3 className="sf-serif text-sm font-bold text-[#1B1B1B]">
                      {t('সাথে মানানসই', 'Complete the look')}
                    </h3>
                    <div className="grid grid-cols-2 gap-3">
                      {relatedProducts.map((rel) => {
                        const img = rel.images?.[0]
                          ? getOptimizedImageUrl(rel.images[0], 300)
                          : emptyCartFlatlayImg;
                        return (
                          <button
                            key={rel.id}
                            type="button"
                            onClick={() => {
                              if (onSelectProduct) {
                                onSelectProduct(rel);
                                onClose();
                              }
                            }}
                            className="text-left bg-[#FAF6F0] rounded-xl border border-[#EDE7DD] hover:border-[#0E6B5C] p-2 transition-colors cursor-pointer space-y-1.5"
                          >
                            <div className="aspect-square rounded-lg overflow-hidden bg-white">
                              <img
                                src={img}
                                alt={rel.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <p className="text-[11px] font-semibold text-[#1B1B1B] line-clamp-1">
                              {language === 'bn' && rel.banglaName ? rel.banglaName : rel.name}
                            </p>
                            <p className="text-xs font-bold text-[#0E6B5C]">
                              ৳{(rel.price || 0).toLocaleString('en-BD')}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Warm Ivory Summary Card Footer */}
          {cartItems.length > 0 && (
            <div className="p-5 bg-[#FAF6F0] border-t border-[#EDE7DD] shrink-0 space-y-3.5">
              {/* Coupon */}
              <div>
                {appliedCoupon ? (
                  <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-white border border-[#EDE7DD] text-xs">
                    <span className="font-semibold text-[#1E7A46] inline-flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5" />
                      {appliedCoupon} (-৳
                      {language === 'bn'
                        ? toBanglaDigits(discountAmount.toLocaleString('en-BD'))
                        : discountAmount.toLocaleString('en-BD')}
                      )
                    </span>
                    <button
                      type="button"
                      onClick={onRemoveCoupon}
                      className="text-[#5C5A57] hover:text-[#1B1B1B] font-semibold underline cursor-pointer"
                    >
                      {t('মুছুন', 'Remove')}
                    </button>
                  </div>
                ) : showCouponForm ? (
                  <form onSubmit={handleApplyCoupon} className="flex gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder={t('কুপন কোড লিখুন', 'Enter promo code')}
                      className="flex-1 px-3 py-2 rounded-xl border border-[#EDE7DD] bg-white text-xs text-[#1B1B1B] placeholder-[#9A968F] focus:outline-none focus:border-[#0E6B5C]"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-xs font-semibold cursor-pointer"
                    >
                      {t('প্রয়োগ', 'Apply')}
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowCouponForm(true)}
                    className="text-xs font-semibold text-[#0E6B5C] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Tag className="w-3.5 h-3.5" />
                    <span>{t('কুপন কোড আছে?', 'Have a promo code?')}</span>
                  </button>
                )}
                {couponError && <p className="text-[11px] text-[#9A6708] mt-1">{couponError}</p>}
              </div>

              {/* Totals */}
              <div className="space-y-1.5 text-xs text-[#5C5A57]">
                <div className="flex justify-between">
                  <span>{t('সাবটোটাল', 'Subtotal')}</span>
                  <span className="font-semibold text-[#1B1B1B]">
                    ৳{subtotal.toLocaleString('en-BD')}
                  </span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between text-[#1E7A46] font-semibold">
                    <span>{t('ডিসকাউন্ট', 'Discount')}</span>
                    <span>-৳{discountAmount.toLocaleString('en-BD')}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>{t('ডেলিভারি চার্জ', 'Delivery')}</span>
                  <span className="font-semibold text-[#1B1B1B]">
                    {effectiveDeliveryCharge === 0
                      ? t('ফ্রি', 'Free')
                      : `৳${effectiveDeliveryCharge}`}
                  </span>
                </div>
                <div className="flex justify-between items-baseline pt-2 border-t border-[#EDE7DD]">
                  <span className="text-sm font-bold text-[#1B1B1B]">
                    {t('সর্বমোট', 'Total')}
                  </span>
                  <span className="sf-serif text-xl font-bold text-[#0E6B5C]">
                    ৳{finalTotal.toLocaleString('en-BD')}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onCheckout();
                }}
                className="w-full py-3.5 px-5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>{t('অর্ডার কনফার্ম করুন', 'Proceed to Checkout')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <p className="flex items-center justify-center gap-1.5 text-[11px] text-[#9A968F]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0E6B5C] shrink-0" />
                <span>
                  {t(
                    'পণ্য হাতে পেয়ে টাকা পরিশোধ করুন',
                    'Cash on Delivery available nationwide'
                  )}
                </span>
              </p>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
