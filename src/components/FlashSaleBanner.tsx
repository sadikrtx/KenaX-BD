import React, { useMemo } from 'react';
import type { Coupon, FlashSaleBannerSettings, Product } from '../types';
import { INITIAL_COUPONS } from '../data/initialSettings';
import { useLanguage } from '../context/LanguageContext';
import { MidPromoBannerView } from './MidPromoBannerView';

interface FlashSaleBannerProps {
  settings?: FlashSaleBannerSettings;
  products?: Product[];
  coupons?: Coupon[];
  onNavigateToShop: () => void;
  onNavigate?: (view: string) => void;
  onSelectCategory?: (categoryName: string) => void;
  onOpenProductDetail?: (product: Product) => void;
  onCopyCoupon?: (code: string) => void;
}

function readLiveStoreCoupons(propCoupons?: Coupon[]): Coupon[] {
  if (Array.isArray(propCoupons) && propCoupons.length > 0) {
    return propCoupons;
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem('kenax_coupons');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage parse error
    }
  }
  return INITIAL_COUPONS;
}

export const FlashSaleBanner: React.FC<FlashSaleBannerProps> = React.memo(({
  settings,
  products = [],
  coupons,
  onNavigateToShop,
  onNavigate,
  onSelectCategory,
  onOpenProductDetail,
  onCopyCoupon,
}) => {
  const { language } = useLanguage();
  const isBn = language !== 'en';
  const resolvedCoupons = useMemo(() => readLiveStoreCoupons(coupons), [coupons]);

  const handleActivateDestination = (
    destType: NonNullable<FlashSaleBannerSettings['destinationType']>,
    destValue: string
  ) => {
    if (destType === 'none') return;

    if (destType === 'home') {
      if (onNavigate) {
        onNavigate('home');
      } else if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    if (destType === 'shop') {
      onNavigateToShop();
      return;
    }

    if (destType === 'category' && destValue.trim()) {
      if (onSelectCategory) {
        onSelectCategory(destValue.trim());
      }
      if (onNavigate) {
        onNavigate('shop');
      } else {
        onNavigateToShop();
      }
      return;
    }

    if (destType === 'product' && destValue.trim()) {
      const match = products.find((p) => p.id === destValue.trim());
      if (match && onOpenProductDetail) {
        onOpenProductDetail(match);
        return;
      }
      onNavigateToShop();
      return;
    }

    if (destType === 'custom' && destValue.trim()) {
      const clean = destValue.trim();
      if (/^https?:\/\//i.test(clean)) {
        if (typeof window !== 'undefined') {
          window.location.href = clean;
        }
        return;
      }
      if (clean.startsWith('/') && typeof window !== 'undefined') {
        window.location.href = clean;
        return;
      }
      if (onNavigate) {
        onNavigate(clean);
        return;
      }
      onNavigateToShop();
    }
  };

  return (
    <MidPromoBannerView
      settings={settings}
      coupons={resolvedCoupons}
      isBn={isBn}
      viewportMode="responsive"
      isPreview={false}
      onActivateDestination={handleActivateDestination}
      onCopyCoupon={onCopyCoupon}
    />
  );
});
