import React, { useMemo } from 'react';
import type {
  Product,
  PromoBannerItem,
  PromoCardDestinationType,
  PromoGridSettings,
} from '../types';
import { getCleanPromoGridSettings } from '../data/defaultPromoBanners';
import { PromoGridView } from './PromoGridView';

interface PromoGridProps {
  promoGridSettings?: PromoGridSettings;
  promoBanners?: PromoBannerItem[];
  products?: Product[];
  onSelectCategory: (category: string) => void;
  onNavigate: (view: string, subtab?: string) => void;
  onOpenProductDetail?: (product: Product) => void;
  className?: string;
}

export const PromoGrid: React.FC<PromoGridProps> = React.memo(({
  promoGridSettings,
  promoBanners,
  products = [],
  onSelectCategory,
  onNavigate,
  onOpenProductDetail,
  className = '',
}) => {
  const config = useMemo(
    () =>
      getCleanPromoGridSettings(
        promoGridSettings || (promoBanners ? { banners: promoBanners } : undefined)
      ),
    [promoGridSettings, promoBanners]
  );

  const handleActivateDestination = (
    type: PromoCardDestinationType,
    value: string
  ) => {
    const clean = value.trim();
    if (type === 'none') return;

    if (type === 'home') {
      onNavigate('home');
      return;
    }

    if (type === 'shop') {
      onSelectCategory('All');
      onNavigate('shop');
      return;
    }

    if (type === 'category' && clean) {
      onSelectCategory(clean);
      onNavigate('shop');
      return;
    }

    if (type === 'product' && clean) {
      const match = products.find((p) => p.id === clean);
      if (match && onOpenProductDetail) {
        onOpenProductDetail(match);
        return;
      }
      onNavigate('shop');
      return;
    }

    if (type === 'custom' && clean) {
      if (/^https?:\/\//i.test(clean) || clean.startsWith('/')) {
        if (typeof window !== 'undefined') {
          window.location.href = clean;
        }
        return;
      }
      if (clean.toLowerCase().startsWith('tag:')) {
        onNavigate('tag-products', clean.slice(4).trim());
        return;
      }
      onNavigate(clean);
    }
  };

  return (
    <PromoGridView
      settings={config}
      viewportMode="responsive"
      isPreview={false}
      onActivateDestination={handleActivateDestination}
      className={className}
    />
  );
});
