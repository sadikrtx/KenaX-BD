import type {
  SiteSettings,
  FlashSaleBannerSettings,
  HeroBannerItem,
  PromoGridSettings,
  Category,
} from '../types/index.ts';
import { DEFAULT_FLASH_SALE_BANNER } from '../data/defaultPolicies.ts';
import { normalizeMidPromoBanner } from './midPromoBannerEngine.ts';
import { resolveUnifiedTrustStripEnabled } from './homepageSectionsEngine.ts';
import { toBanglaDigits } from './formatters.ts';

// ============================================================================
// EXACT 11 STORE DESIGN PAGE ENTRIES (OWNER'S TREE)
// ============================================================================

export type StoreDesignPageKey =
  | 'home'
  | 'product'
  | 'productCard'
  | 'about'
  | 'contact'
  | 'trackOrder'
  | 'checkout'
  | 'orderSuccess'
  | 'header'
  | 'footer'
  | 'mobileNav';

export interface StoreDesignPageEntryMeta {
  key: StoreDesignPageKey;
  labelBn: string;
}

export const STORE_DESIGN_PAGES: StoreDesignPageEntryMeta[] = [
  { key: 'home', labelBn: 'হোমপেজ' },
  { key: 'product', labelBn: 'প্রোডাক্ট পেজ' },
  { key: 'productCard', labelBn: 'প্রোডাক্ট কার্ড' },
  { key: 'about', labelBn: 'About পেজ' },
  { key: 'contact', labelBn: 'Contact পেজ' },
  { key: 'trackOrder', labelBn: 'ট্র্যাক অর্ডার' },
  { key: 'checkout', labelBn: 'চেকআউট' },
  { key: 'orderSuccess', labelBn: 'অর্ডার সাকসেস' },
  { key: 'header', labelBn: 'হেডার' },
  { key: 'footer', labelBn: 'ফুটার' },
  { key: 'mobileNav', labelBn: 'মোবাইল নেভ (নিচের বার)' },
];

// ============================================================================
// SHARED CONTENT BLOCK TYPES (REUSABLE ACROSS PAGES)
// ============================================================================

export type ProductSliderSource =
  | 'popular'
  | 'trending'
  | 'fashion'
  | 'best_sell'
  | 'hot_deals'
  | 'category'
  | 'hand_picked'
  | 'tabbed_section1'
  | 'tabbed_section2';

export interface ProductSliderBlockData {
  title: string;
  source: ProductSliderSource;
  categoryName?: string;
  pickedProductIds?: string[];
  limit?: number;
}

export interface TextAnnouncementBlockData {
  title?: string;
  body: string;
  bgColor?: string;
  textColor?: string;
  buttonText?: string;
  buttonLink?: string;
  align?: 'left' | 'center';
}

export interface TopOfferBarBlockData {
  text: string;
  bgColor?: string;
  style?: 'normal' | 'urgent';
  link?: string;
}

export interface SimilarProductsBlockData {
  title?: string;
  mode: 'auto' | 'hand_picked';
  pickedProductIds?: string[];
  limit?: number;
}

export interface FooterLinkItem {
  id: string;
  label: string;
  target: string; // 'home' | 'shop' | 'about' | 'contact' | 'track' | 'policy:return' | 'https://...'
}

export interface FooterColumnItem {
  id: string;
  title: string;
  kind?: 'custom' | 'categories' | 'policies';
  links: FooterLinkItem[];
}

export type MobileNavActionType =
  | 'shop'
  | 'search'
  | 'home'
  | 'cart'
  | 'account'
  | 'categories'
  | 'track'
  | 'contact'
  | 'wishlist';

export type PageBlockType =
  // Shared reusable content blocks
  | 'hero_slider'
  | 'top_offer_bar'
  | 'product_slider'
  | 'mid_promo_banner'
  | 'promo_grid'
  | 'text_announcement'
  // Product page native blocks
  | 'product_gallery'
  | 'product_info'
  | 'product_recently_viewed'
  | 'product_similar'
  // About page native blocks
  | 'about_hero'
  | 'about_story'
  | 'about_trust'
  | 'about_categories'
  | 'about_contact'
  // Contact page native blocks
  | 'contact_heading'
  | 'contact_details'
  | 'contact_form'
  // Track Order native blocks
  | 'track_heading'
  | 'track_form'
  | 'track_result'
  // Checkout fields/blocks
  | 'checkout_name'
  | 'checkout_phone'
  | 'checkout_address'
  | 'checkout_payment'
  | 'checkout_division'
  | 'checkout_district'
  | 'checkout_thana'
  | 'checkout_order_note'
  | 'checkout_delivery_instructions'
  | 'checkout_email'
  | 'checkout_delivery_time'
  // Order Success native blocks
  | 'success_product_info'
  | 'success_customer_info'
  | 'success_whats_next'
  | 'success_buttons'
  // Header elements
  | 'header_announcement'
  | 'header_trust_strip'
  | 'header_logo'
  | 'header_search'
  | 'header_icons'
  | 'header_menu'
  // Footer elements
  | 'footer_newsletter'
  | 'footer_brand_info'
  | 'footer_columns'
  | 'footer_payment_logos'
  | 'footer_copyright'
  | 'footer_info_block'
  // Mobile Nav buttons
  | 'mobile_nav_button';

export interface StorePageBlock {
  id: string;
  type: PageBlockType;
  nameBn: string;
  typeLabelBn: string;
  enabled: boolean;
  /** Native blocks cannot be deleted; owner-added blocks can be deleted */
  ownerAdded?: boolean;
  /** Mandatory fields (Checkout: name, phone, address, payment) cannot be toggled off or deleted */
  mandatory?: boolean;
  /** Optional typed payload per block kind */
  sliderData?: ProductSliderBlockData;
  bannerData?: FlashSaleBannerSettings;
  promoGridData?: PromoGridSettings;
  heroSlidesData?: HeroBannerItem[];
  topOfferBarData?: TopOfferBarBlockData;
  textData?: TextAnnouncementBlockData;
  similarData?: SimilarProductsBlockData;
  // Page-specific editable configs
  heading?: string;
  body?: string;
  tagline?: string;
  buttonLabel?: string;
  secondaryButtonLabel?: string;
  maxItems?: number;
  // Contact details override
  address?: string;
  phone?: string;
  secondaryPhone?: string;
  email?: string;
  whatsapp?: string;
  mapUrl?: string;
  customNote?: string;
  showQuickChips?: boolean;
  // Order success "what's next" lines
  steps?: string[];
  // Checkout field label / placeholder
  placeholder?: string;
  // Footer columns / brand config
  columns?: FooterColumnItem[];
  showTrustPoints?: boolean;
  showContactStrip?: boolean;
  showSocialIcons?: boolean;
  // Mobile Nav button
  mobileNavAction?: MobileNavActionType;
  // Use store-level legacy data when true (e.g. home native Hero, Mid Promo, Promo Grid, Sliders)
  useStoreNative?: boolean;
}

export type ProductCardButtonMode = 'order_only' | 'cart_only' | 'both' | 'none';

export interface ProductCardDesignConfig {
  showImage: boolean;
  showName: boolean;
  showPrice: boolean;
  showOriginalPriceAndDiscount: boolean;
  showRating: boolean;
  showStockText: boolean;
  buttonMode: ProductCardButtonMode;
  orderButtonLabel: string;
  cartButtonLabel: string;
}

export interface StorePageBuilderState {
  home?: StorePageBlock[];
  product?: StorePageBlock[];
  productCard?: ProductCardDesignConfig;
  about?: StorePageBlock[];
  contact?: StorePageBlock[];
  trackOrder?: StorePageBlock[];
  checkout?: StorePageBlock[];
  orderSuccess?: StorePageBlock[];
  header?: StorePageBlock[];
  footer?: StorePageBlock[];
  mobileNav?: StorePageBlock[];
  updatedAt?: string;
}

// ============================================================================
// DEFAULT PRODUCT CARD CONFIG (Matches existing live ProductCard behavior)
// ============================================================================

export const DEFAULT_PRODUCT_CARD_CONFIG: ProductCardDesignConfig = {
  showImage: true,
  showName: true,
  showPrice: true,
  showOriginalPriceAndDiscount: true,
  showRating: true,
  showStockText: true,
  buttonMode: 'both',
  orderButtonLabel: 'অর্ডার করুন',
  cartButtonLabel: 'কার্ট',
};

export function resolveProductCardConfig(
  settings?: Partial<SiteSettings> | null
): ProductCardDesignConfig {
  const raw = settings?.storePageBuilder?.productCard;
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PRODUCT_CARD_CONFIG };
  }
  const validModes: ProductCardButtonMode[] = ['order_only', 'cart_only', 'both', 'none'];
  return {
    showImage: raw.showImage !== false,
    showName: raw.showName !== false,
    showPrice: raw.showPrice !== false,
    showOriginalPriceAndDiscount: raw.showOriginalPriceAndDiscount !== false,
    showRating: raw.showRating !== false,
    showStockText: raw.showStockText !== false,
    buttonMode: validModes.includes(raw.buttonMode) ? raw.buttonMode : 'both',
    orderButtonLabel:
      typeof raw.orderButtonLabel === 'string' && raw.orderButtonLabel.trim()
        ? raw.orderButtonLabel
        : DEFAULT_PRODUCT_CARD_CONFIG.orderButtonLabel,
    cartButtonLabel:
      typeof raw.cartButtonLabel === 'string' && raw.cartButtonLabel.trim()
        ? raw.cartButtonLabel
        : DEFAULT_PRODUCT_CARD_CONFIG.cartButtonLabel,
  };
}

// ============================================================================
// ZERO-MIGRATION HYDRATION FROM EXISTING FIRESTORE FIELDS (ONE RECORD PER PAGE)
// ============================================================================

export function buildHomeStartingBlocks(
  settings?: Partial<SiteSettings> | null
): StorePageBlock[] {
  const s = settings || {};
  const blocks: StorePageBlock[] = [
    {
      id: 'home-hero',
      type: 'hero_slider',
      nameBn: 'হিরো স্লাইড',
      typeLabelBn: 'হিরো স্লাইডার',
      enabled: (s as any).heroSectionEnabled !== false,
      useStoreNative: true,
    },
    {
      id: 'home-top-offer-bar',
      type: 'top_offer_bar',
      nameBn: 'টপ অফার বার',
      typeLabelBn: 'অ্যানাউন্সমেন্ট',
      enabled: s.announcementBarEnabled !== false,
      useStoreNative: true,
      topOfferBarData: {
        text: s.announcementBarText ?? '',
        bgColor: s.announcementBarBgColor || '',
        style: s.announcementBarStyle || 'normal',
      },
    },
    {
      id: 'home-slider-1',
      type: 'product_slider',
      nameBn: 'পণ্য স্লাইডার (Popular / Trending / Fashion)',
      typeLabelBn: 'পণ্য স্লাইডার',
      enabled: s.homeSliderSections?.section1?.enabled !== false,
      useStoreNative: true,
      sliderData: {
        title: 'পপুলার / ট্রেন্ডিং / ফ্যাশন',
        source: 'tabbed_section1',
        limit: 12,
      },
    },
    {
      id: 'home-slider-2',
      type: 'product_slider',
      nameBn: 'পণ্য স্লাইডার (Best Sell / Hot Deals)',
      typeLabelBn: 'পণ্য স্লাইডার',
      enabled: s.homeSliderSections?.section2?.enabled !== false,
      useStoreNative: true,
      sliderData: {
        title: 'বেস্ট সেলস / হট ডিল',
        source: 'tabbed_section2',
        limit: 12,
      },
    },
    {
      id: 'home-mid-promo',
      type: 'mid_promo_banner',
      nameBn: 'মিড প্রোমো ব্যানার',
      typeLabelBn: 'প্রোমো ব্যানার',
      enabled: s.flashSaleBanner?.enabled !== false,
      useStoreNative: true,
    },
    {
      id: 'home-promo-grid',
      type: 'promo_grid',
      nameBn: 'প্রোমো কার্ড (গ্রিড)',
      typeLabelBn: 'প্রোমো গ্রিড',
      enabled: s.promoGrid?.enabled !== false,
      useStoreNative: true,
    },
  ];
  return blocks;
}

export function buildProductPageStartingBlocks(): StorePageBlock[] {
  return [
    {
      id: 'prod-gallery',
      type: 'product_gallery',
      nameBn: 'গ্যালারি',
      typeLabelBn: 'প্রোডাক্ট ব্লক',
      enabled: true,
      useStoreNative: true,
    },
    {
      id: 'prod-info',
      type: 'product_info',
      nameBn: 'প্রোডাক্টের তথ্য',
      typeLabelBn: 'প্রোডাক্ট ব্লক',
      enabled: true,
      useStoreNative: true,
    },
    {
      id: 'prod-recently-viewed',
      type: 'product_recently_viewed',
      nameBn: 'সম্প্রতি দেখা',
      typeLabelBn: 'প্রোডাক্ট ব্লক',
      enabled: true,
      heading: 'সম্প্রতি দেখা',
      maxItems: 10,
      useStoreNative: true,
    },
    {
      id: 'prod-similar',
      type: 'product_similar',
      nameBn: 'Similar Products',
      typeLabelBn: 'প্রোডাক্ট ব্লক',
      enabled: true,
      useStoreNative: true,
      similarData: {
        title: 'সম্পর্কিত পণ্যসমূহ',
        mode: 'auto',
        pickedProductIds: [],
        limit: 8,
      },
    },
  ];
}

export function buildAboutPageStartingBlocks(
  settings?: Partial<SiteSettings> | null
): StorePageBlock[] {
  const s = settings || {};
  return [
    {
      id: 'about-hero',
      type: 'about_hero',
      nameBn: 'হিরো সেকশন',
      typeLabelBn: 'About ব্লক',
      enabled: true,
      heading: s.siteNameBn || s.siteName || 'KenaX BD',
      tagline: s.tagline || s.bengaliTagline || '',
      useStoreNative: true,
    },
    {
      id: 'about-story',
      type: 'about_story',
      nameBn: 'আমাদের গল্প',
      typeLabelBn: 'টেক্সট সেকশন',
      enabled: true,
      heading: 'আমাদের গল্প',
      body: s.ourStory || '',
      useStoreNative: true,
    },
    {
      id: 'about-trust',
      type: 'about_trust',
      nameBn: 'কেন আমাদের থেকে কিনবেন',
      typeLabelBn: 'ট্রাস্ট কার্ড',
      enabled: true,
      heading: '',
      useStoreNative: true,
    },
    {
      id: 'about-categories',
      type: 'about_categories',
      nameBn: 'আমরা যা বিক্রি করি',
      typeLabelBn: 'ক্যাটাগরি গ্রিড',
      enabled: true,
      heading: 'আমরা যা বিক্রি করি',
      useStoreNative: true,
    },
    {
      id: 'about-contact',
      type: 'about_contact',
      nameBn: 'যোগাযোগ ব্যান্ড',
      typeLabelBn: 'যোগাযোগ',
      enabled: true,
      heading: 'আমাদের সাথে যোগাযোগ',
      useStoreNative: true,
    },
  ];
}

export function buildContactPageStartingBlocks(
  settings?: Partial<SiteSettings> | null
): StorePageBlock[] {
  const s = settings || {};
  return [
    {
      id: 'contact-heading',
      type: 'contact_heading',
      nameBn: 'শিরোনাম ও কুইক লিংক',
      typeLabelBn: 'Contact ব্লক',
      enabled: true,
      heading: 'যোগাযোগ ও সহায়তা',
      showQuickChips: true,
      useStoreNative: true,
    },
    {
      id: 'contact-details',
      type: 'contact_details',
      nameBn: 'যোগাযোগের তথ্য',
      typeLabelBn: 'ঠিকানা ও ফোন',
      enabled: true,
      heading: 'কাস্টমার কেয়ার ও শোরুম',
      address: s.address || s.experienceCenterAddress || '',
      phone: s.phone || '',
      secondaryPhone: s.secondaryPhone || '',
      email: s.email || '',
      whatsapp: s.whatsappNumber || '',
      mapUrl: '',
      customNote: '',
      useStoreNative: true,
    },
    {
      id: 'contact-form',
      type: 'contact_form',
      nameBn: 'কন্টাক্ট ফর্ম',
      typeLabelBn: 'ফর্ম',
      enabled: true,
      heading: 'আমাদের মেসেজ পাঠান',
      buttonLabel: 'মেসেজ পাঠান',
      useStoreNative: true,
    },
  ];
}

export function buildTrackOrderStartingBlocks(): StorePageBlock[] {
  return [
    {
      id: 'track-heading',
      type: 'track_heading',
      nameBn: 'শিরোনাম',
      typeLabelBn: 'ট্র্যাক অর্ডার',
      enabled: true,
      heading: 'অর্ডার ট্র্যাক করুন',
      useStoreNative: true,
    },
    {
      id: 'track-form',
      type: 'track_form',
      nameBn: 'ট্র্যাকিং ফর্ম',
      typeLabelBn: 'ট্র্যাক অর্ডার',
      enabled: true,
      buttonLabel: 'ট্র্যাক করুন',
      useStoreNative: true,
    },
    {
      id: 'track-result',
      type: 'track_result',
      nameBn: 'অর্ডার স্ট্যাটাস ও বিবরণ',
      typeLabelBn: 'ট্র্যাক অর্ডার',
      enabled: true,
      useStoreNative: true,
    },
  ];
}

export function buildCheckoutStartingBlocks(): StorePageBlock[] {
  return [
    {
      id: 'chk-name',
      type: 'checkout_name',
      nameBn: 'নাম',
      typeLabelBn: 'আবশ্যিক ফিল্ড',
      enabled: true,
      mandatory: true,
    },
    {
      id: 'chk-phone',
      type: 'checkout_phone',
      nameBn: 'ফোন',
      typeLabelBn: 'আবশ্যিক ফিল্ড',
      enabled: true,
      mandatory: true,
    },
    {
      id: 'chk-address',
      type: 'checkout_address',
      nameBn: 'ঠিকানা',
      typeLabelBn: 'আবশ্যিক ফিল্ড',
      enabled: true,
      mandatory: true,
    },
    {
      id: 'chk-division',
      type: 'checkout_division',
      nameBn: 'Division',
      typeLabelBn: 'লোকেশন সিলেক্টর',
      enabled: true,
    },
    {
      id: 'chk-district',
      type: 'checkout_district',
      nameBn: 'District',
      typeLabelBn: 'লোকেশন সিলেক্টর',
      enabled: true,
    },
    {
      id: 'chk-thana',
      type: 'checkout_thana',
      nameBn: 'Thana',
      typeLabelBn: 'লোকেশন সিলেক্টর',
      enabled: true,
    },
    {
      id: 'chk-order-note',
      type: 'checkout_order_note',
      nameBn: 'অর্ডার নোট',
      typeLabelBn: 'ঐচ্ছিক ফিল্ড',
      enabled: true,
    },
    {
      id: 'chk-delivery-instructions',
      type: 'checkout_delivery_instructions',
      nameBn: 'ডেলিভারি নির্দেশনা',
      typeLabelBn: 'ঐচ্ছিক ফিল্ড',
      enabled: false,
    },
    {
      id: 'chk-email',
      type: 'checkout_email',
      nameBn: 'ইমেইল',
      typeLabelBn: 'ঐচ্ছিক ফিল্ড',
      enabled: false,
    },
    {
      id: 'chk-delivery-time',
      type: 'checkout_delivery_time',
      nameBn: 'ডেলিভারির সময়ের পছন্দ',
      typeLabelBn: 'ঐচ্ছিক ফিল্ড',
      enabled: false,
    },
    {
      id: 'chk-payment',
      type: 'checkout_payment',
      nameBn: 'পেমেন্ট',
      typeLabelBn: 'আবশ্যিক ফিল্ড',
      enabled: true,
      mandatory: true,
    },
  ];
}

export function buildOrderSuccessStartingBlocks(): StorePageBlock[] {
  return [
    {
      id: 'success-product-info',
      type: 'success_product_info',
      nameBn: 'প্রোডাক্টের তথ্য',
      typeLabelBn: 'সাকসেস ব্লক',
      enabled: true,
      heading: 'অর্ডারের বিবরণ',
      useStoreNative: true,
    },
    {
      id: 'success-customer-info',
      type: 'success_customer_info',
      nameBn: 'কাস্টমারের তথ্য',
      typeLabelBn: 'সাকসেস ব্লক',
      enabled: true,
      heading: 'গ্রাহকের তথ্য',
      useStoreNative: true,
    },
    {
      id: 'success-whats-next',
      type: 'success_whats_next',
      nameBn: '"এরপর কী হবে" লেখা',
      typeLabelBn: 'সাকসেস ব্লক',
      enabled: true,
      heading: 'এরপর কী হবে',
      steps: [
        '১) আমরা কল করে আপনার অর্ডারটি নিশ্চিত করব',
        '২) পণ্যটি প্যাক করে কুরিয়ারে পাঠিয়ে দেব',
        '৩) পণ্য হাতে পেয়ে ডেলিভারি ম্যানকে টাকা পরিশোধ করুন',
      ],
      useStoreNative: true,
    },
    {
      id: 'success-buttons',
      type: 'success_buttons',
      nameBn: 'বাটনসমূহ',
      typeLabelBn: 'বাটন',
      enabled: true,
      buttonLabel: 'অর্ডার ট্র্যাক করুন',
      secondaryButtonLabel: 'আরও শপিং করুন',
      useStoreNative: true,
    },
  ];
}

export function buildHeaderStartingBlocks(
  settings?: Partial<SiteSettings> | null
): StorePageBlock[] {
  const s = settings || {};
  const trustOn = resolveUnifiedTrustStripEnabled(s);
  return [
    {
      id: 'hdr-announcement',
      type: 'header_announcement',
      nameBn: 'অ্যানাউন্সমেন্ট বার',
      typeLabelBn: 'হেডার এলিমেন্ট',
      enabled: s.announcementBarEnabled !== false,
      useStoreNative: true,
    },
    {
      id: 'hdr-logo',
      type: 'header_logo',
      nameBn: 'লোগো',
      typeLabelBn: 'হেডার এলিমেন্ট',
      enabled: true,
      useStoreNative: true,
    },
    {
      id: 'hdr-search',
      type: 'header_search',
      nameBn: 'সার্চ',
      typeLabelBn: 'হেডার এলিমেন্ট',
      enabled: true,
      useStoreNative: true,
    },
    {
      id: 'hdr-icons',
      type: 'header_icons',
      nameBn: 'আইকনসমূহ',
      typeLabelBn: 'হেডার এলিমেন্ট',
      enabled: true,
      useStoreNative: true,
    },
    {
      id: 'hdr-menu',
      type: 'header_menu',
      nameBn: 'মেনু আইটেম',
      typeLabelBn: 'নেভিগেশন',
      enabled: true,
      useStoreNative: true,
    },
    {
      id: 'hdr-trust-strip',
      type: 'header_trust_strip',
      nameBn: 'ট্রাস্ট স্ট্রিপ',
      typeLabelBn: 'হেডার এলিমেন্ট',
      enabled: trustOn,
      useStoreNative: true,
    },
  ];
}

export function buildDefaultFooterColumns(): FooterColumnItem[] {
  return [
    {
      id: 'col-quick-links',
      title: 'গুরুত্বপূর্ণ লিংক',
      kind: 'custom',
      links: [
        { id: 'lnk-home', label: 'হোম', target: 'home' },
        { id: 'lnk-shop', label: 'শপ', target: 'shop' },
        { id: 'lnk-about', label: 'আমাদের সম্পর্কে', target: 'about' },
        { id: 'lnk-profile', label: 'আমার অ্যাকাউন্ট', target: 'profile' },
      ],
    },
    {
      id: 'col-categories',
      title: 'ক্যাটাগরি',
      kind: 'categories',
      links: [],
    },
    {
      id: 'col-policies',
      title: 'নীতিমালা',
      kind: 'policies',
      links: [],
    },
    {
      id: 'col-support',
      title: 'সহায়তা',
      kind: 'custom',
      links: [
        { id: 'lnk-track', label: 'অর্ডার ট্র্যাক করুন', target: 'track' },
        { id: 'lnk-contact', label: 'যোগাযোগ', target: 'contact' },
        { id: 'lnk-faq', label: 'প্রশ্ন ও উত্তর', target: 'policy:faq' },
      ],
    },
  ];
}

export function buildFooterStartingBlocks(
  settings?: Partial<SiteSettings> | null
): StorePageBlock[] {
  const s = settings || {};
  return [
    {
      id: 'ftr-newsletter',
      type: 'footer_newsletter',
      nameBn: 'নিউজলেটার বার',
      typeLabelBn: 'ফুটার ব্লক',
      enabled: true,
      heading: 'নতুন কালেকশন ও অফারের খবর পান',
      useStoreNative: true,
    },
    {
      id: 'ftr-brand-info',
      type: 'footer_brand_info',
      nameBn: 'স্টোর তথ্য',
      typeLabelBn: 'ফুটার ব্লক',
      enabled: true,
      showTrustPoints: true,
      showContactStrip: true,
      showSocialIcons: true,
      useStoreNative: true,
    },
    {
      id: 'ftr-columns',
      type: 'footer_columns',
      nameBn: 'কলাম ও লিংক',
      typeLabelBn: 'ফুটার কলাম',
      enabled: true,
      columns: buildDefaultFooterColumns(),
      useStoreNative: true,
    },
    {
      id: 'ftr-payment-logos',
      type: 'footer_payment_logos',
      nameBn: 'পেমেন্ট লোগো',
      typeLabelBn: 'পেমেন্ট',
      enabled: true,
      useStoreNative: true,
    },
    {
      id: 'ftr-copyright',
      type: 'footer_copyright',
      nameBn: 'কপিরাইট ও নোট',
      typeLabelBn: 'ফুটার ব্লক',
      enabled: true,
      heading: s.copyrightText || '',
      body: s.footerNote || '',
      useStoreNative: true,
    },
  ];
}

export function buildMobileNavStartingBlocks(): StorePageBlock[] {
  return [
    {
      id: 'mnav-shop',
      type: 'mobile_nav_button',
      nameBn: 'শপ',
      typeLabelBn: 'নেভ বাটন',
      enabled: true,
      mobileNavAction: 'shop',
    },
    {
      id: 'mnav-search',
      type: 'mobile_nav_button',
      nameBn: 'সার্চ',
      typeLabelBn: 'নেভ বাটন',
      enabled: true,
      mobileNavAction: 'search',
    },
    {
      id: 'mnav-home',
      type: 'mobile_nav_button',
      nameBn: 'হোম',
      typeLabelBn: 'নেভ বাটন',
      enabled: true,
      mobileNavAction: 'home',
    },
    {
      id: 'mnav-cart',
      type: 'mobile_nav_button',
      nameBn: 'কার্ট',
      typeLabelBn: 'নেভ বাটন',
      enabled: true,
      mobileNavAction: 'cart',
    },
    {
      id: 'mnav-account',
      type: 'mobile_nav_button',
      nameBn: 'প্রোফাইল / লগইন',
      typeLabelBn: 'নেভ বাটন',
      enabled: true,
      mobileNavAction: 'account',
    },
  ];
}

// ============================================================================
// PER-PAGE RESOLVER (SINGLE SOURCE OF TRUTH FOR ADMIN & STOREFRONT)
// ============================================================================

export function resolvePageBlocks(
  pageKey: Exclude<StoreDesignPageKey, 'productCard'>,
  settings?: Partial<SiteSettings> | null
): StorePageBlock[] {
  const stored = settings?.storePageBuilder?.[pageKey];
  if (Array.isArray(stored) && stored.length > 0) {
    // Sync top-level mirrored switches on native blocks so external edits stay consistent
    return stored.map((block) => {
      if (pageKey === 'checkout' && block.mandatory) {
        return { ...block, enabled: true, mandatory: true };
      }
      if (pageKey === 'home' && block.useStoreNative) {
        if (block.id === 'home-hero' && typeof (settings as any)?.heroSectionEnabled === 'boolean') {
          return { ...block, enabled: (settings as any).heroSectionEnabled };
        }
        if (block.id === 'home-top-offer-bar' && typeof settings?.announcementBarEnabled === 'boolean') {
          return { ...block, enabled: settings.announcementBarEnabled };
        }
        if (block.id === 'home-mid-promo' && typeof settings?.flashSaleBanner?.enabled === 'boolean') {
          return { ...block, enabled: settings.flashSaleBanner.enabled };
        }
        if (block.id === 'home-promo-grid' && typeof settings?.promoGrid?.enabled === 'boolean') {
          return { ...block, enabled: settings.promoGrid.enabled };
        }
      }
      if (pageKey === 'header' && block.useStoreNative) {
        if (block.type === 'header_announcement' && typeof settings?.announcementBarEnabled === 'boolean') {
          return { ...block, enabled: settings.announcementBarEnabled };
        }
        if (block.type === 'header_trust_strip') {
          return { ...block, enabled: resolveUnifiedTrustStripEnabled(settings) };
        }
      }
      return block;
    });
  }

  switch (pageKey) {
    case 'home':
      return buildHomeStartingBlocks(settings);
    case 'product':
      return buildProductPageStartingBlocks();
    case 'about':
      return buildAboutPageStartingBlocks(settings);
    case 'contact':
      return buildContactPageStartingBlocks(settings);
    case 'trackOrder':
      return buildTrackOrderStartingBlocks();
    case 'checkout':
      return buildCheckoutStartingBlocks();
    case 'orderSuccess':
      return buildOrderSuccessStartingBlocks();
    case 'header':
      return buildHeaderStartingBlocks(settings);
    case 'footer':
      return buildFooterStartingBlocks(settings);
    case 'mobileNav':
      return buildMobileNavStartingBlocks();
  }
}

// ============================================================================
// ADDABLE BLOCK LIBRARY PER PAGE
// ============================================================================

export interface AddableBlockOption {
  key: string;
  labelBn: string;
  type: PageBlockType;
  mobileNavAction?: MobileNavActionType;
}

export function getAddableBlockOptions(
  pageKey: StoreDesignPageKey
): AddableBlockOption[] {
  switch (pageKey) {
    case 'home':
      return [
        { key: 'hero_slider', labelBn: 'হিরো স্লাইডার', type: 'hero_slider' },
        { key: 'top_offer_bar', labelBn: 'টপ অফার বার / অ্যানাউন্সমেন্ট', type: 'top_offer_bar' },
        { key: 'product_slider', labelBn: 'পণ্য স্লাইডার', type: 'product_slider' },
        { key: 'mid_promo_banner', labelBn: 'মিড প্রোমো ব্যানার', type: 'mid_promo_banner' },
        { key: 'promo_grid', labelBn: 'প্রোমো কার্ড (গ্রিড)', type: 'promo_grid' },
        { key: 'text_announcement', labelBn: 'টেক্সট / অ্যানাউন্সমেন্ট ব্লক', type: 'text_announcement' },
      ];
    case 'product':
      return [
        { key: 'mid_promo_banner', labelBn: 'মিড প্রোমো ব্যানার', type: 'mid_promo_banner' },
        { key: 'promo_grid', labelBn: 'প্রোমো কার্ড (গ্রিড)', type: 'promo_grid' },
        { key: 'product_slider', labelBn: 'পণ্য স্লাইডার', type: 'product_slider' },
        { key: 'text_announcement', labelBn: 'টেক্সট / অ্যানাউন্সমেন্ট', type: 'text_announcement' },
      ];
    case 'about':
    case 'contact':
    case 'trackOrder':
      return [
        { key: 'text_announcement', labelBn: 'টেক্সট / অ্যানাউন্সমেন্ট ব্লক', type: 'text_announcement' },
        { key: 'mid_promo_banner', labelBn: 'মিড প্রোমো ব্যানার', type: 'mid_promo_banner' },
        { key: 'promo_grid', labelBn: 'প্রোমো কার্ড (গ্রিড)', type: 'promo_grid' },
        { key: 'product_slider', labelBn: 'পণ্য স্লাইডার', type: 'product_slider' },
      ];
    case 'checkout':
      return [
        { key: 'text_announcement', labelBn: 'টেক্সট / নোটিশ ব্লক', type: 'text_announcement' },
      ];
    case 'orderSuccess':
      return [
        { key: 'text_announcement', labelBn: 'টেক্সট / অ্যানাউন্সমেন্ট ব্লক', type: 'text_announcement' },
        { key: 'mid_promo_banner', labelBn: 'মিড প্রোমো ব্যানার', type: 'mid_promo_banner' },
        { key: 'product_slider', labelBn: 'পণ্য স্লাইডার', type: 'product_slider' },
      ];
    case 'footer':
      return [
        { key: 'footer_info_block', labelBn: 'তথ্য ব্লক', type: 'footer_info_block' },
      ];
    case 'mobileNav':
      return [
        { key: 'mnav_categories', labelBn: 'ক্যাটাগরি', type: 'mobile_nav_button', mobileNavAction: 'categories' },
        { key: 'mnav_track', labelBn: 'অর্ডার ট্র্যাক', type: 'mobile_nav_button', mobileNavAction: 'track' },
        { key: 'mnav_contact', labelBn: 'যোগাযোগ', type: 'mobile_nav_button', mobileNavAction: 'contact' },
        { key: 'mnav_wishlist', labelBn: 'উইশলিস্ট', type: 'mobile_nav_button', mobileNavAction: 'wishlist' },
        { key: 'mnav_shop', labelBn: 'শপ', type: 'mobile_nav_button', mobileNavAction: 'shop' },
        { key: 'mnav_search', labelBn: 'সার্চ', type: 'mobile_nav_button', mobileNavAction: 'search' },
        { key: 'mnav_home', labelBn: 'হোম', type: 'mobile_nav_button', mobileNavAction: 'home' },
        { key: 'mnav_cart', labelBn: 'কার্ট', type: 'mobile_nav_button', mobileNavAction: 'cart' },
        { key: 'mnav_account', labelBn: 'প্রোফাইল / লগইন', type: 'mobile_nav_button', mobileNavAction: 'account' },
      ];
    default:
      return [];
  }
}

export function createBlockFromOption(
  option: AddableBlockOption,
  existingBlocks: StorePageBlock[],
  settings?: Partial<SiteSettings> | null,
  categories?: Category[]
): StorePageBlock {
  const uid = `blk-${option.key}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const sameCount = existingBlocks.filter((b) => b.type === option.type).length;
  const suffix = sameCount > 0 ? ` ${toBanglaDigits(sameCount + 1)}` : '';

  switch (option.type) {
    case 'hero_slider':
      return {
        id: uid,
        type: 'hero_slider',
        nameBn: `হিরো স্লাইডার${suffix}`,
        typeLabelBn: 'হিরো স্লাইডার',
        enabled: true,
        ownerAdded: true,
        heroSlidesData: Array.isArray(settings?.heroBanners)
          ? settings!.heroBanners!.map((slide, idx) => ({ ...slide, id: `${uid}-s${idx + 1}` }))
          : [],
      };
    case 'top_offer_bar':
      return {
        id: uid,
        type: 'top_offer_bar',
        nameBn: `অফার বার${suffix}`,
        typeLabelBn: 'অ্যানাউন্সমেন্ট',
        enabled: true,
        ownerAdded: true,
        topOfferBarData: {
          text: '',
          bgColor: '#0F766E',
          style: 'normal',
          link: '',
        },
      };
    case 'product_slider':
      return {
        id: uid,
        type: 'product_slider',
        nameBn: `পণ্য স্লাইডার${suffix}`,
        typeLabelBn: 'পণ্য স্লাইডার',
        enabled: true,
        ownerAdded: true,
        sliderData: {
          title: `পণ্য স্লাইডার${suffix}`,
          source: 'popular',
          categoryName: categories?.[0]?.name || '',
          pickedProductIds: [],
          limit: 12,
        },
      };
    case 'mid_promo_banner':
      return {
        id: uid,
        type: 'mid_promo_banner',
        nameBn: `মিড প্রোমো ব্যানার${suffix}`,
        typeLabelBn: 'প্রোমো ব্যানার',
        enabled: true,
        ownerAdded: true,
        bannerData: normalizeMidPromoBanner({
          ...DEFAULT_FLASH_SALE_BANNER,
          title: `প্রোমো ব্যানার${suffix}`,
          subtitle: '',
          enabled: true,
        }),
      };
    case 'promo_grid':
      return {
        id: uid,
        type: 'promo_grid',
        nameBn: `প্রোমো কার্ড (গ্রিড)${suffix}`,
        typeLabelBn: 'প্রোমো গ্রিড',
        enabled: true,
        ownerAdded: true,
        promoGridData: {
          enabled: true,
          layout: 'classic_1_2',
          showOnDesktop: true,
          showOnMobile: true,
          banners: [],
        },
      };
    case 'text_announcement':
      return {
        id: uid,
        type: 'text_announcement',
        nameBn: `টেক্সট ব্লক${suffix}`,
        typeLabelBn: 'টেক্সট / অ্যানাউন্সমেন্ট',
        enabled: true,
        ownerAdded: true,
        textData: {
          title: '',
          body: '',
          bgColor: '#FFF9EC',
          textColor: '#1B1B1B',
          buttonText: '',
          buttonLink: '',
          align: 'left',
        },
      };
    case 'footer_info_block':
      return {
        id: uid,
        type: 'footer_info_block',
        nameBn: `তথ্য ব্লক${suffix}`,
        typeLabelBn: 'ফুটার ব্লক',
        enabled: true,
        ownerAdded: true,
        heading: `তথ্য${suffix}`,
        body: '',
      };
    case 'mobile_nav_button':
      return {
        id: uid,
        type: 'mobile_nav_button',
        nameBn: option.labelBn,
        typeLabelBn: 'নেভ বাটন',
        enabled: true,
        ownerAdded: true,
        mobileNavAction: option.mobileNavAction || 'shop',
      };
    default:
      return {
        id: uid,
        type: option.type,
        nameBn: `${option.labelBn}${suffix}`,
        typeLabelBn: option.labelBn,
        enabled: true,
        ownerAdded: true,
      };
  }
}

/**
 * Reorders an array immutably (used by drag & drop).
 */
export function reorderBlocksList<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length
  ) {
    return list;
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Builds the SiteSettings patch when a single page's block list is saved,
 * keeping existing legacy Firestore fields in sync without migrating or overwriting unrelated keys.
 */
export function buildPageBuilderSettingsPatch(
  currentSettings: SiteSettings,
  pageKey: Exclude<StoreDesignPageKey, 'productCard'>,
  nextBlocks: StorePageBlock[]
): Partial<SiteSettings> {
  const currentBuilder: StorePageBuilderState = currentSettings.storePageBuilder || {};
  const patch: Partial<SiteSettings> = {
    storePageBuilder: {
      ...currentBuilder,
      [pageKey]: nextBlocks,
      updatedAt: new Date().toISOString(),
    },
  };

  if (pageKey === 'home') {
    for (const blk of nextBlocks) {
      if (!blk.useStoreNative) continue;
      if (blk.id === 'home-hero') {
        (patch as any).heroSectionEnabled = blk.enabled;
      } else if (blk.id === 'home-top-offer-bar') {
        patch.announcementBarEnabled = blk.enabled;
      } else if (blk.id === 'home-slider-1') {
        patch.homeSliderSections = {
          ...(currentSettings.homeSliderSections || {}),
          ...(patch.homeSliderSections || {}),
          section1: {
            ...(currentSettings.homeSliderSections?.section1 || {}),
            enabled: blk.enabled,
          },
        };
      } else if (blk.id === 'home-slider-2') {
        patch.homeSliderSections = {
          ...(currentSettings.homeSliderSections || {}),
          ...(patch.homeSliderSections || {}),
          section2: {
            ...(currentSettings.homeSliderSections?.section2 || {}),
            enabled: blk.enabled,
          },
        };
      } else if (blk.id === 'home-mid-promo') {
        const baseFlash = normalizeMidPromoBanner(
          currentSettings.flashSaleBanner || DEFAULT_FLASH_SALE_BANNER
        );
        patch.flashSaleBanner = {
          ...baseFlash,
          enabled: blk.enabled,
        };
      } else if (blk.id === 'home-promo-grid') {
        patch.promoGrid = {
          ...(currentSettings.promoGrid || {
            enabled: true,
            layout: 'classic_1_2',
            showOnDesktop: true,
            showOnMobile: true,
            banners: [],
          }),
          enabled: blk.enabled,
        };
      }
    }
  }

  if (pageKey === 'header') {
    for (const blk of nextBlocks) {
      if (blk.type === 'header_announcement') {
        patch.announcementBarEnabled = blk.enabled;
      } else if (blk.type === 'header_trust_strip') {
        patch.showHeaderTrustStrip = blk.enabled;
        patch.showTrustBadgesStrip = blk.enabled;
      }
    }
  }

  return patch;
}

export function buildProductCardSettingsPatch(
  currentSettings: SiteSettings,
  nextConfig: ProductCardDesignConfig
): Partial<SiteSettings> {
  return {
    storePageBuilder: {
      ...(currentSettings.storePageBuilder || {}),
      productCard: nextConfig,
      updatedAt: new Date().toISOString(),
    },
  };
}

/**
 * Helper to check if a specific block type is enabled on a page.
 */
export function isPageBlockEnabled(
  blocks: StorePageBlock[],
  type: PageBlockType
): boolean {
  const found = blocks.find((b) => b.type === type);
  return found ? found.enabled !== false : true;
}
