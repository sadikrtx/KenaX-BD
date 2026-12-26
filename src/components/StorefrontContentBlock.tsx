import React, { useMemo } from 'react';
import {
  ArrowRight,
  Check,
  Megaphone,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
  Truck,
} from 'lucide-react';
import type {
  CategoryItem,
  Coupon,
  Order,
  Product,
  SiteSettings,
  UserRole,
} from '../types';
import {
  DEFAULT_WHY_SHOP_ITEMS,
  type StorePageBlock,
  type WhyShopIconKey,
} from '../utils/storePageBuilder';
import {
  resolveMidPromoBannersList,
  type HomepageSectionConfig,
} from '../utils/homepageSectionsEngine';
import {
  SECTION_1_TABS,
  SECTION_2_TABS,
  type HomeCollectionTabId,
} from '../utils/homeCollectionMatcher';
import { HeroBanner } from './HeroBanner';
import { CategoryNav } from './CategoryNav';
import { TabbedProductSliderSection } from './TabbedProductSliderSection';
import { ProductSliderSection } from './ProductSliderSection';
import { FlashSaleBanner } from './FlashSaleBanner';
import { PromoGrid } from './PromoGrid';
import type { ProductReviewStats } from './ProductCard';
import heroEditorialImg from '../assets/images/hero_editorial_fashion_1795335559008.jpg';
import deliveryParcelImg from '../assets/images/delivery_parcel_cod_1795335564061.jpg';
import aboutStudioImg from '../assets/images/about_studio_packing_1795335564505.jpg';

const WHY_SHOP_DEFAULT_PHOTOS = [heroEditorialImg, deliveryParcelImg, aboutStudioImg];

const WHY_SHOP_ICON_MAP: Record<WhyShopIconKey, React.ComponentType<{ className?: string }>> = {
  shield: ShieldCheck,
  truck: Truck,
  rotate: RotateCcw,
  star: Star,
  check: Check,
  sparkles: Sparkles,
};

export interface StorefrontContentBlockProps {
  block: StorePageBlock;
  siteSettings: SiteSettings;
  products: Product[];
  categories: CategoryItem[];
  orders?: Order[];
  coupons?: Coupon[];
  wishlist: Product[];
  reviewStatsByProductId?: Record<string, ProductReviewStats>;
  currentRole?: UserRole;
  isLoggedIn?: boolean;
  selectedCategory?: string;
  onSelectCategory: (category: string) => void;
  onNavigate: (view: string, subtab?: string) => void;
  onOpenProductDetail?: (product: Product) => void;
  onAddToCart: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onBuyNow: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onToggleWishlist: (product: Product) => void;
  onOpenCustomerAuth?: () => void;
  onViewAllCollection?: (collectionId: HomeCollectionTabId) => void;
  onViewAllSliderSection?: (section: HomepageSectionConfig) => void;
  onCopyCoupon?: (code: string) => void;
  onRecordSlideMetric?: (slideId: string, metric: 'view' | 'click') => void;
  /** On Home page, native top-offer-bar at index 0/1 is already rendered in the Header announcement slot unless moved down */
  suppressNativeTopOfferBar?: boolean;
  /** Whether to show trust strip below native hero slider */
  showTrustBadgesOnHero?: boolean;
  /** Optional className wrapper for spacing */
  className?: string;
}

export function blockToSliderSectionConfig(
  block: StorePageBlock,
  categories: CategoryItem[]
): HomepageSectionConfig {
  const data = block.sliderData || { title: block.nameBn, source: 'popular' as const, limit: 12 };
  const title = (data.title || block.nameBn || 'পণ্য স্লাইডার').trim();
  const limit = Math.max(1, Math.min(30, Number(data.limit) || 12));

  if (data.source === 'hand_picked') {
    return {
      id: block.id,
      kind: 'product_slider',
      nameBn: title,
      enabled: block.enabled,
      productSlider: {
        sourceMode: 'manual',
        productIds: Array.isArray(data.pickedProductIds) ? data.pickedProductIds : [],
        limit,
      },
    };
  }

  if (data.source === 'category') {
    return {
      id: block.id,
      kind: 'product_slider',
      nameBn: title,
      enabled: block.enabled,
      productSlider: {
        sourceMode: 'categories',
        categoryNames: data.categoryName ? [data.categoryName] : [],
        limit,
      },
    };
  }

  if (data.source === 'fashion') {
    const fashionCat = categories.find((c) => {
      const n = `${c.name} ${c.banglaName || ''}`.toLowerCase();
      return n.includes('fashion') || n.includes('clothing') || n.includes('ফ্যাশন') || n.includes('পোশাক');
    });
    return {
      id: block.id,
      kind: 'product_slider',
      nameBn: title,
      enabled: block.enabled,
      productSlider: {
        sourceMode: 'categories',
        categoryNames: [fashionCat?.name || 'Fashion & Clothing'],
        limit,
      },
    };
  }

  const ruleMap: Record<string, 'popular' | 'trending' | 'best_sales' | 'hot_deals'> = {
    popular: 'popular',
    trending: 'trending',
    best_sell: 'best_sales',
    hot_deals: 'hot_deals',
  };

  return {
    id: block.id,
    kind: 'product_slider',
    nameBn: title,
    enabled: block.enabled,
    productSlider: {
      sourceMode: 'auto_rule',
      autoRule: ruleMap[data.source] || 'popular',
      limit,
    },
  };
}

export const StorefrontContentBlock: React.FC<StorefrontContentBlockProps> = React.memo(
  ({
    block,
    siteSettings,
    products,
    categories,
    orders,
    coupons,
    wishlist,
    reviewStatsByProductId,
    currentRole,
    isLoggedIn,
    selectedCategory = 'All',
    onSelectCategory,
    onNavigate,
    onOpenProductDetail,
    onAddToCart,
    onBuyNow,
    onToggleWishlist,
    onOpenCustomerAuth,
    onViewAllCollection,
    onViewAllSliderSection,
    onCopyCoupon,
    onRecordSlideMetric,
    suppressNativeTopOfferBar = false,
    showTrustBadgesOnHero = false,
    className = '',
  }) => {
    const publishedProducts = useMemo(
      () => products.filter((p) => p.status !== 'draft'),
      [products]
    );

    if (!block || block.enabled === false) {
      return null;
    }

    const handleLinkNavigate = (rawLink?: string) => {
      const target = (rawLink || '').trim();
      if (!target) return;
      if (/^https?:\/\//i.test(target) || target.startsWith('/')) {
        if (typeof window !== 'undefined') {
          window.location.href = target;
        }
        return;
      }
      if (target.startsWith('category:')) {
        onSelectCategory(target.replace('category:', '').trim());
        onNavigate('shop');
        return;
      }
      onNavigate(target);
    };

    const handleDefaultViewAllSlider = (section: HomepageSectionConfig) => {
      if (onViewAllSliderSection) {
        onViewAllSliderSection(section);
        return;
      }
      const firstCat = section.productSlider?.categoryNames?.[0];
      if (section.productSlider?.sourceMode === 'categories' && firstCat) {
        onSelectCategory(firstCat);
      } else {
        onSelectCategory('All');
      }
      onNavigate('shop');
    };

    switch (block.type) {
      case 'hero_slider': {
        const slides = block.useStoreNative
          ? siteSettings.heroBanners
          : block.heroSlidesData && block.heroSlidesData.length > 0
          ? block.heroSlidesData
          : siteSettings.heroBanners;
        return (
          <div className={className} data-block-id={block.id}>
            <HeroBanner
              onSelectCategory={onSelectCategory}
              onNavigate={onNavigate}
              onOpenProductDetail={onOpenProductDetail}
              heroBanners={slides}
              heroTransition={siteSettings.heroTransition}
              heroRotationSeconds={siteSettings.heroRotationSeconds}
              heroShowDots={Boolean(siteSettings.heroShowDots)}
              categories={categories}
              products={publishedProducts}
              siteName={siteSettings.siteName}
              showTrustBadgesStrip={block.useStoreNative ? showTrustBadgesOnHero : false}
              onRecordSlideMetric={onRecordSlideMetric}
            />
          </div>
        );
      }

      case 'top_offer_bar': {
        if (block.useStoreNative && suppressNativeTopOfferBar) {
          return null;
        }
        const text = block.useStoreNative
          ? (siteSettings.announcementBarText || '').trim()
          : (block.topOfferBarData?.text || '').trim();
        if (!text) return null;
        const styleMode = block.useStoreNative
          ? siteSettings.announcementBarStyle || 'normal'
          : block.topOfferBarData?.style || 'normal';
        const customBg = block.useStoreNative
          ? (siteSettings.announcementBarBgColor || '').trim()
          : (block.topOfferBarData?.bgColor || '').trim();
        const bgColor = customBg || (styleMode === 'urgent' ? '#B91C1C' : '#0F766E');
        const link = block.topOfferBarData?.link?.trim();

        return (
          <div
            data-block-id={block.id}
            style={{ backgroundColor: bgColor }}
            onClick={link ? () => handleLinkNavigate(link) : undefined}
            className={`w-full text-white px-4 py-2.5 text-center text-xs sm:text-sm font-semibold ${
              link ? 'cursor-pointer hover:opacity-95' : ''
            } ${className}`}
          >
            <div className="max-w-7xl mx-auto flex items-center justify-center gap-2">
              <Megaphone className="w-3.5 h-3.5 shrink-0 text-[#F2A007]" />
              <span>{text}</span>
            </div>
          </div>
        );
      }

      case 'product_slider': {
        const src = block.sliderData?.source;
        if (src === 'tabbed_section1') {
          return (
            <div className={className} data-block-id={block.id}>
              <TabbedProductSliderSection
                sectionKey="section1"
                tabs={SECTION_1_TABS}
                sectionConfig={{
                  ...(siteSettings.homeSliderSections?.section1 || {}),
                  enabled: true,
                }}
                products={publishedProducts}
                wishlist={wishlist}
                reviewStatsByProductId={reviewStatsByProductId}
                lowStockThreshold={siteSettings.lowStockThreshold ?? 5}
                currentRole={currentRole}
                isLoggedIn={isLoggedIn}
                onAddToCart={onAddToCart}
                onBuyNow={onBuyNow}
                onQuickView={(p) => onOpenProductDetail?.(p)}
                onToggleWishlist={onToggleWishlist}
                onOpenCustomerAuth={onOpenCustomerAuth}
                onViewAllCollection={(colId) => {
                  if (onViewAllCollection) {
                    onViewAllCollection(colId);
                  } else {
                    onSelectCategory('All');
                    onNavigate('shop');
                  }
                }}
              />
            </div>
          );
        }

        if (src === 'tabbed_section2') {
          return (
            <div className={className} data-block-id={block.id}>
              <TabbedProductSliderSection
                sectionKey="section2"
                tabs={SECTION_2_TABS}
                sectionConfig={{
                  ...(siteSettings.homeSliderSections?.section2 || {}),
                  enabled: true,
                }}
                products={publishedProducts}
                wishlist={wishlist}
                reviewStatsByProductId={reviewStatsByProductId}
                lowStockThreshold={siteSettings.lowStockThreshold ?? 5}
                currentRole={currentRole}
                isLoggedIn={isLoggedIn}
                onAddToCart={onAddToCart}
                onBuyNow={onBuyNow}
                onQuickView={(p) => onOpenProductDetail?.(p)}
                onToggleWishlist={onToggleWishlist}
                onOpenCustomerAuth={onOpenCustomerAuth}
                onViewAllCollection={(colId) => {
                  if (onViewAllCollection) {
                    onViewAllCollection(colId);
                  } else {
                    onSelectCategory('All');
                    onNavigate('shop');
                  }
                }}
              />
            </div>
          );
        }

        const sectionConfig = blockToSliderSectionConfig(block, categories);
        return (
          <div className={className} data-block-id={block.id}>
            <ProductSliderSection
              section={sectionConfig}
              products={publishedProducts}
              orders={orders}
              wishlist={wishlist}
              reviewStatsByProductId={reviewStatsByProductId}
              lowStockThreshold={siteSettings.lowStockThreshold ?? 5}
              currentRole={currentRole}
              isLoggedIn={isLoggedIn}
              onAddToCart={onAddToCart}
              onBuyNow={onBuyNow}
              onQuickView={(p) => onOpenProductDetail?.(p)}
              onToggleWishlist={onToggleWishlist}
              onOpenCustomerAuth={onOpenCustomerAuth}
              onViewAll={handleDefaultViewAllSlider}
            />
          </div>
        );
      }

      case 'mid_promo_banner': {
        const banners = block.useStoreNative
          ? resolveMidPromoBannersList(siteSettings).filter((b) => b.enabled !== false)
          : block.bannerData
          ? [{ ...block.bannerData, enabled: true }]
          : [];
        if (banners.length === 0) return null;
        return (
          <div className={`space-y-6 ${className}`} data-block-id={block.id}>
            {banners.map((banner, idx) => (
              <FlashSaleBanner
                key={`${block.id}-mid-${idx}`}
                settings={banner}
                products={publishedProducts}
                coupons={coupons}
                onNavigateToShop={() => {
                  onSelectCategory('All');
                  onNavigate('shop');
                }}
                onNavigate={onNavigate}
                onSelectCategory={onSelectCategory}
                onOpenProductDetail={onOpenProductDetail}
                onCopyCoupon={onCopyCoupon}
              />
            ))}
          </div>
        );
      }

      case 'promo_grid': {
        const gridData = block.useStoreNative
          ? siteSettings.promoGrid
          : block.promoGridData;
        if (!gridData || gridData.enabled === false) return null;
        return (
          <div className={className} data-block-id={block.id}>
            <PromoGrid
              promoGridSettings={gridData}
              promoBanners={block.useStoreNative ? siteSettings.promoBanners : undefined}
              products={publishedProducts}
              onSelectCategory={onSelectCategory}
              onNavigate={onNavigate}
              onOpenProductDetail={onOpenProductDetail}
            />
          </div>
        );
      }

      case 'text_announcement': {
        const td = block.textData || {
          title: block.heading || '',
          body: block.body || '',
        };
        const title = (td.title || '').trim();
        const body = (td.body || '').trim();
        const btnText = (td.buttonText || '').trim();
        if (!title && !body && !btnText) return null;
        const bgColor = td.bgColor || '#FFF9EC';
        const textColor = td.textColor || '#1B1B1B';
        const isCenter = td.align === 'center';

        return (
          <section
            data-block-id={block.id}
            className={`max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 ${className}`}
          >
            <div
              style={{ backgroundColor: bgColor, color: textColor }}
              className={`rounded-2xl border border-[#E7E0CF] p-5 sm:p-7 ${
                isCenter ? 'text-center flex flex-col items-center' : 'text-left'
              }`}
            >
              {title && (
                <h3 className="text-lg sm:text-xl font-bold tracking-tight mb-2">
                  {title}
                </h3>
              )}
              {body && (
                <p className="text-sm sm:text-base leading-relaxed whitespace-pre-line opacity-90 max-w-3xl">
                  {body}
                </p>
              )}
              {btnText && (
                <button
                  type="button"
                  onClick={() => handleLinkNavigate(td.buttonLink || 'shop')}
                  className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0B564A] text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <span>{btnText}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </section>
        );
      }

      case 'category_showcase': {
        return (
          <div className={className} data-block-id={block.id} data-testid="home-category-showcase">
            <CategoryNav
              categories={categories}
              products={publishedProducts}
              selectedCategory={selectedCategory}
              displayStyle={siteSettings.categoryDisplayStyle || 'box'}
              hideEmptyCategories={Boolean(siteSettings?.hideEmptyCategoriesInStorefront)}
              autoMoveEnabled={Boolean(siteSettings?.categoryAutoMoveEnabled)}
              autoMoveDurationSec={siteSettings?.categoryAutoMoveDurationSec}
              titleOverride={block.heading}
              selectedCategoryNames={block.selectedCategoryNames}
              onSelectCategory={onSelectCategory}
              onNavigate={onNavigate}
            />
          </div>
        );
      }

      case 'why_shop_with_us': {
        const items =
          Array.isArray(block.whyShopItems) && block.whyShopItems.length > 0
            ? block.whyShopItems
            : DEFAULT_WHY_SHOP_ITEMS;
        const heading = (block.heading || '').trim() || 'কেন KenaX BD থেকে কিনবেন';

        return (
          <section
            data-block-id={block.id}
            data-testid="home-why-shop-section"
            className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${className}`}
          >
            <h2 className="sf-serif text-2xl sm:text-3xl font-bold text-[#1B1B1B] tracking-tight mb-6">
              {heading}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
              {items.map((item, idx) => {
                const IconComp = WHY_SHOP_ICON_MAP[item.icon || 'shield'] || ShieldCheck;
                const photoSrc =
                  item.image && !item.image.includes('images.unsplash.com')
                    ? item.image
                    : WHY_SHOP_DEFAULT_PHOTOS[idx % WHY_SHOP_DEFAULT_PHOTOS.length];
                return (
                  <div
                    key={item.id || idx}
                    className="bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] overflow-hidden"
                  >
                    <div className="aspect-[16/10] bg-[#FAF6F0] overflow-hidden">
                      <img
                        src={photoSrc}
                        alt={item.title}
                        width={800}
                        height={500}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-5">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-lg bg-[#FFF9EC] border border-[#E7E0CF] text-[#0F766E] flex items-center justify-center shrink-0">
                          <IconComp className="w-4 h-4" />
                        </span>
                        <h3 className="sf-serif text-lg font-bold text-[#1B1B1B]">
                          {item.title}
                        </h3>
                      </div>
                      {item.description && (
                        <p className="text-sm text-[#5C5A57] mt-1.5 leading-relaxed">
                          {item.description}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      }

      default:
        return null;
    }
  }
);
