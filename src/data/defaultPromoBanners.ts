import type { PromoBannerItem, PromoGridPlacementSettings, PromoGridSettings } from '../types/index.ts';
import { normalizePromoGridSettings } from '../utils/promoGridEngine.ts';

const defaultPromoImg1 = new URL('../assets/images/hero_editorial_fashion_1795335559008.jpg', import.meta.url).href;
const defaultPromoImg2 = new URL('../assets/images/contact_dhaka_showroom_1795335564305.jpg', import.meta.url).href;
const defaultPromoImg3 = new URL('../assets/images/about_studio_packing_1795335564505.jpg', import.meta.url).href;

const DEFAULT_PROMO_IMAGE_BY_ID: Record<string, string> = {
  'promo-banner-1': defaultPromoImg1,
  'promo-banner-2': defaultPromoImg2,
  'promo-banner-3': defaultPromoImg3,
};

export const DEFAULT_PROMO_GRID_PLACEMENTS: PromoGridPlacementSettings = {
  // Homepage
  showOnHomepage: true,
  homepagePosition: 'after_category_nav', // 'after_category_nav' | 'after_popular_products' | 'bottom_before_footer'

  // Shop / All Products
  showOnShopPage: false,
  shopPosition: 'between_categories_and_products', // 'top_above_filters' | 'between_categories_and_products' | 'middle_products' | 'bottom_below_products'

  // Category Pages (Electronics, Fashion, etc.)
  showOnCategoryPages: false,
  categoryFilterMode: 'all', // 'all' | 'specific'
  selectedCategoryNames: ['Electronics & Gadgets', 'Fashion & Clothing'],
  categoryPosition: 'top_above_products', // 'top_above_products' | 'middle_products' | 'bottom_below_products'

  // Flash Sale / Deals
  showOnFlashSalePage: false,
  flashSalePosition: 'top_below_countdown', // 'top_below_countdown' | 'middle_deals' | 'bottom_below_deals'

  // Tag Collection Pages
  showOnTagPages: false,
  tagFilterMode: 'all',
  selectedTags: ['Flash Sale', 'Trending', 'New Arrivals'],
  tagPosition: 'top_above_products', // 'top_above_products' | 'middle_products' | 'bottom_below_products'
};

export const DEFAULT_PROMO_BANNERS: PromoBannerItem[] = [
  {
    id: 'promo-banner-1',
    badge: 'Featured Picks',
    badgeIcon: 'zap',
    badgeColor: 'sky',
    title: 'Everyday Essentials',
    highlightText: '',
    discountLine: '',
    subtitle: 'Curated Quality | Nationwide COD',
    description: 'Handpicked fashion and home products delivered across Bangladesh.',
    buttonText: 'Shop Now',
    buttonLink: 'shop',
    destinationType: 'shop',
    destinationValue: 'shop',
    destinationLabel: 'শপ',
    buttonVariant: 'primary',
    gradientTheme: 'from-blue-900 to-sky-900',
    backgroundImage: defaultPromoImg1,
    overlayOpacity: 28,
    enabled: true,
    showOnDesktop: true,
    showOnMobile: true,
    showBadge: true,
    showButton: true,
    showSubtitle: true,
  },
  {
    id: 'promo-banner-2',
    badge: 'Fashion Collection',
    badgeIcon: 'sparkles',
    badgeColor: 'rose',
    title: 'For Everyone',
    highlightText: '',
    discountLine: '',
    subtitle: 'Trendy Styles | Best Quality Bangladeshi Fits',
    description: 'Curated apparel, stylish streetwear, and premium lifestyle choices.',
    buttonText: 'Explore Fashion',
    buttonLink: 'category:Fashion & Clothing',
    destinationType: 'category',
    destinationValue: 'Fashion & Clothing',
    destinationLabel: 'Fashion & Clothing',
    buttonVariant: 'secondary',
    gradientTheme: 'from-slate-900 via-sky-950 to-slate-900',
    backgroundImage: defaultPromoImg2,
    overlayOpacity: 28,
    enabled: true,
    showOnDesktop: true,
    showOnMobile: true,
    showBadge: true,
    showButton: true,
    showSubtitle: true,
  },
  {
    id: 'promo-banner-3',
    badge: 'Home Essentials',
    badgeIcon: 'flame',
    badgeColor: 'amber',
    title: 'For Better Living',
    highlightText: '',
    discountLine: '',
    subtitle: 'Modern Kitchen & Living | Great Deals',
    description: 'Smart appliances, kitchen essentials, and comfort furniture upgrades.',
    buttonText: 'Shop Home',
    buttonLink: 'category:Home & Living',
    destinationType: 'category',
    destinationValue: 'Home & Living',
    destinationLabel: 'Home & Living',
    buttonVariant: 'primary',
    gradientTheme: 'from-amber-700 via-amber-800 to-slate-900',
    backgroundImage: defaultPromoImg3,
    overlayOpacity: 28,
    enabled: true,
    showOnDesktop: true,
    showOnMobile: true,
    showBadge: true,
    showButton: true,
    showSubtitle: true,
  },
];

export const DEFAULT_PROMO_GRID_SETTINGS: PromoGridSettings = {
  enabled: true,
  layout: 'classic_1_2',
  showOnDesktop: true,
  showOnMobile: true,
  sectionTitle: '',
  banners: DEFAULT_PROMO_BANNERS,
  placements: DEFAULT_PROMO_GRID_PLACEMENTS,
};

export function getCleanPromoGridSettings(
  raw?: Partial<PromoGridSettings> | PromoBannerItem[]
): PromoGridSettings {
  let effectiveRaw = raw;
  if (raw && !Array.isArray(raw) && typeof raw === 'object') {
    const rawBanners = Array.isArray(raw.banners) ? raw.banners : [];
    const legacyCards = Array.isArray((raw as any).cards) ? (raw as any).cards : [];
    const recoveredBanners =
      rawBanners.length > 0
        ? rawBanners
        : legacyCards.length > 0
        ? legacyCards
        : DEFAULT_PROMO_BANNERS;
    effectiveRaw = {
      ...raw,
      banners: recoveredBanners,
    };
  }
  const normalized = normalizePromoGridSettings(effectiveRaw, DEFAULT_PROMO_BANNERS);
  const rawPlacements =
    raw && !Array.isArray(raw) && raw.placements ? raw.placements : undefined;

  return {
    ...normalized,
    banners: normalized.banners.map((card) => {
      if (!card.backgroundImage && !card.customBgColor && DEFAULT_PROMO_IMAGE_BY_ID[card.id]) {
        return {
          ...card,
          backgroundImage: DEFAULT_PROMO_IMAGE_BY_ID[card.id],
        };
      }
      return card;
    }),
    placements: {
      ...DEFAULT_PROMO_GRID_PLACEMENTS,
      ...(rawPlacements || {}),
    },
  };
}
