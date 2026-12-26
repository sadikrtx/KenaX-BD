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

export type StoreDesignPageGroup = 'website' | 'other';

export interface StoreDesignPageEntryMeta {
  key: StoreDesignPageKey;
  labelBn: string;
  pageGroup: StoreDesignPageGroup;
}

export const STORE_DESIGN_PAGES: StoreDesignPageEntryMeta[] = [
  { key: 'home', labelBn: 'হোমপেজ', pageGroup: 'website' },
  { key: 'product', labelBn: 'প্রোডাক্ট পেজ', pageGroup: 'website' },
  { key: 'productCard', labelBn: 'প্রোডাক্ট কার্ড', pageGroup: 'website' },
  { key: 'header', labelBn: 'হেডার', pageGroup: 'website' },
  { key: 'footer', labelBn: 'ফুটার', pageGroup: 'website' },
  { key: 'mobileNav', labelBn: 'মোবাইল নেভ (নিচের বার)', pageGroup: 'website' },
  { key: 'about', labelBn: 'আমাদের সম্পর্কে', pageGroup: 'other' },
  { key: 'contact', labelBn: 'যোগাযোগ পেজ', pageGroup: 'other' },
  { key: 'trackOrder', labelBn: 'ট্র্যাক অর্ডার', pageGroup: 'other' },
  { key: 'checkout', labelBn: 'চেকআউট', pageGroup: 'other' },
  { key: 'orderSuccess', labelBn: 'অর্ডার সফল পেজ', pageGroup: 'other' },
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
  | 'category_showcase'
  | 'product_slider'
  | 'mid_promo_banner'
  | 'promo_grid'
  | 'why_shop_with_us'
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
  | 'success_headline'
  | 'success_rotating_messages'
  | 'success_order_number'
  | 'success_payment_summary'
  | 'success_delivery_eta'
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

export type WhyShopIconKey = 'shield' | 'truck' | 'rotate' | 'star' | 'check' | 'sparkles';

export interface WhyShopItem {
  id: string;
  icon: WhyShopIconKey;
  title: string;
  titleBn?: string;
  description: string;
  descriptionBn?: string;
  image?: string;
}

export type ContactFormFieldKey = 'name' | 'phone' | 'email' | 'subject' | 'message';

export interface ContactFormFieldConfig {
  show: boolean;
  required: boolean;
}

export type SuccessButtonDestinationType =
  | 'track'
  | 'shop'
  | 'home'
  | 'account'
  | 'contact'
  | 'custom';

export type MobileNavIconKey =
  | 'auto'
  | 'home'
  | 'shop'
  | 'search'
  | 'cart'
  | 'user'
  | 'grid'
  | 'truck'
  | 'phone'
  | 'heart'
  | 'tag'
  | 'sparkles';

export const DEFAULT_WHY_SHOP_ITEMS: WhyShopItem[] = [
  {
    id: 'why-quality',
    icon: 'shield',
    title: 'Curated Quality',
    titleBn: 'যাচাইকৃত কোয়ালিটি',
    description: 'Every single product is personally quality-checked before dispatch.',
    descriptionBn: 'পাঠানোর আগে প্রতিটি পণ্যের মান ব্যক্তিগতভাবে যাচাই করা হয়।',
    image: 'https://images.unsplash.com/photo-1616401784845-180882ba9ba8?auto=format&fit=crop&w=900&q=80',
  },
  {
    id: 'why-cod',
    icon: 'truck',
    title: 'Cash on Delivery Nationwide',
    titleBn: 'সারাদেশে ক্যাশ অন ডেলিভারি',
    description: 'Order with confidence — inspect your package and pay at your doorstep.',
    descriptionBn: 'নিশ্চিন্তে অর্ডার করুন — পণ্য হাতে পেয়ে দেখে টাকা পরিশোধ করুন।',
    image: 'https://images.unsplash.com/photo-1566576912321-d58ddd7a6088?auto=format&fit=crop&w=900&q=80',
  },
  {
    id: 'why-return',
    icon: 'rotate',
    title: '7-Day Easy Return',
    titleBn: '৭ দিনে সহজ রিটার্ন',
    description: 'No-hassle exchange or refund within 7 days if something isn’t right.',
    descriptionBn: 'কোনো সমস্যা হলে ৭ দিনের মধ্যে ঝামেলামুক্ত এক্সচেঞ্জ বা রিফান্ড।',
    image: 'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=900&q=80',
  },
];

export const DEFAULT_CONTACT_FORM_FIELDS: Record<ContactFormFieldKey, ContactFormFieldConfig> = {
  name: { show: true, required: true },
  phone: { show: true, required: true },
  email: { show: true, required: false },
  subject: { show: true, required: false },
  message: { show: true, required: true },
};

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
  mobileNavIcon?: MobileNavIconKey;
  // Category showcase (selected/ordered category names; empty = all visible categories)
  selectedCategoryNames?: string[];
  // Why Shop With Us items
  whyShopItems?: WhyShopItem[];
  // Product page controls (Part F)
  variantSelectorStyle?: 'button' | 'dropdown';
  stockDisplayMode?: 'exact' | 'in_stock_only' | 'hide';
  lowStockThreshold?: number;
  showLowStockUrgency?: boolean;
  showDeliveryInfo?: boolean;
  showShareButtons?: boolean;
  enableImageZoom?: boolean;
  // Order Success controls (Part G)
  primaryButtonDest?: SuccessButtonDestinationType;
  primaryButtonCustomUrl?: string;
  secondaryButtonDest?: SuccessButtonDestinationType;
  secondaryButtonCustomUrl?: string;
  // Contact form controls (Part H3)
  contactDestination?: string;
  contactFields?: Partial<Record<ContactFormFieldKey, ContactFormFieldConfig>>;
  // Track form help text (Part H4)
  helpText?: string;
  // Checkout phone validation toggle (Part H5)
  validateBdPhone?: boolean;
  // Footer newsletter incentive line (Part H7)
  incentiveText?: string;
  // Header icon & track-order sub-toggles
  showWishlistIcon?: boolean;
  showAccountIcon?: boolean;
  showTrackOrderBtn?: boolean;
  showCartIcon?: boolean;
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
  deletedBlockIds?: Partial<Record<Exclude<StoreDesignPageKey, 'productCard'>, string[]>>;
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
      id: 'home-category-showcase',
      type: 'category_showcase',
      nameBn: 'ক্যাটাগরি অনুযায়ী শপ করুন',
      typeLabelBn: 'ক্যাটাগরি শোকেস',
      enabled: true,
      heading: 'ক্যাটাগরি অনুযায়ী শপ করুন',
      selectedCategoryNames: [],
      useStoreNative: true,
    },
    {
      id: 'home-slider-1',
      type: 'product_slider',
      nameBn: 'পণ্য স্লাইডার (জনপ্রিয় ও ট্রেন্ডিং)',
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
      nameBn: 'পণ্য স্লাইডার (সেরা বিক্রয় ও হট ডিল)',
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
    {
      id: 'home-why-shop',
      type: 'why_shop_with_us',
      nameBn: 'কেন KenaX BD থেকে কিনবেন',
      typeLabelBn: 'ট্রাস্ট সেকশন',
      enabled: true,
      heading: 'কেন KenaX BD থেকে কিনবেন',
      whyShopItems: DEFAULT_WHY_SHOP_ITEMS.map((item) => ({ ...item })),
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
      enableImageZoom: true,
      useStoreNative: true,
    },
    {
      id: 'prod-info',
      type: 'product_info',
      nameBn: 'প্রোডাক্টের তথ্য',
      typeLabelBn: 'প্রোডাক্ট ব্লক',
      enabled: true,
      variantSelectorStyle: 'button',
      stockDisplayMode: 'exact',
      lowStockThreshold: 5,
      showLowStockUrgency: true,
      showDeliveryInfo: true,
      showShareButtons: true,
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
      nameBn: 'একই ধরনের পণ্য',
      typeLabelBn: 'প্রোডাক্ট ব্লক',
      enabled: true,
      useStoreNative: true,
      similarData: {
        title: 'একই ধরনের পণ্য',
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
      validateBdPhone: true,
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
      nameBn: 'বিভাগ',
      typeLabelBn: 'লোকেশন সিলেক্টর',
      enabled: true,
    },
    {
      id: 'chk-district',
      type: 'checkout_district',
      nameBn: 'জেলা',
      typeLabelBn: 'লোকেশন সিলেক্টর',
      enabled: true,
    },
    {
      id: 'chk-thana',
      type: 'checkout_thana',
      nameBn: 'থানা/উপজেলা',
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
      id: 'success-headline',
      type: 'success_headline',
      nameBn: 'সাকসেস শিরোনাম',
      typeLabelBn: 'সাকসেস ব্লক',
      enabled: true,
      heading: 'অর্ডার সফল হয়েছে!',
      body: 'ধন্যবাদ! আপনার অর্ডারটি আমরা পেয়ে গেছি।',
      useStoreNative: true,
    },
    {
      id: 'success-rotating-messages',
      type: 'success_rotating_messages',
      nameBn: 'ঘূর্ণায়মান বার্তা (সাকসেস কার্ড)',
      typeLabelBn: 'সাকসেস ব্লক',
      enabled: true,
      heading: 'ঘূর্ণায়মান বার্তা',
      steps: [
        'রিভিউ দিতে ভুলবেন না',
        'অর্ডার ট্র্যাক করুন যেকোনো সময়',
        'সাহায্যে কল করুন: 01887-713212',
        'আবার স্বাগতম KenaX BD-তে',
      ],
      useStoreNative: true,
    },
    {
      id: 'success-order-number',
      type: 'success_order_number',
      nameBn: 'অর্ডার নম্বর',
      typeLabelBn: 'সাকসেস ব্লক',
      enabled: true,
      heading: 'অর্ডার আইডি',
      useStoreNative: true,
    },
    {
      id: 'success-payment-summary',
      type: 'success_payment_summary',
      nameBn: 'পেমেন্ট সারসংক্ষেপ',
      typeLabelBn: 'সাকসেস ব্লক',
      enabled: true,
      heading: 'পেমেন্ট সারসংক্ষেপ',
      useStoreNative: true,
    },
    {
      id: 'success-delivery-eta',
      type: 'success_delivery_eta',
      nameBn: 'ডেলিভারি সময় (ETA)',
      typeLabelBn: 'সাকসেস ব্লক',
      enabled: true,
      heading: 'সম্ভাব্য ডেলিভারি সময়',
      body: '',
      useStoreNative: true,
    },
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
      primaryButtonDest: 'track',
      secondaryButtonLabel: 'আরও শপিং করুন',
      secondaryButtonDest: 'shop',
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
      body: s.headerTrustStripText || '',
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
    const LEGACY_BLOCK_NAME_BN: Record<string, string> = {
      'Why Shop at KenaX BD': 'কেন KenaX BD থেকে কিনবেন',
      'Similar Products': 'একই ধরনের পণ্য',
      Division: 'বিভাগ',
      District: 'জেলা',
      Thana: 'থানা/উপজেলা',
      'পণ্য স্লাইডার (Popular / Trending / Fashion)': 'পণ্য স্লাইডার (জনপ্রিয় ও ট্রেন্ডিং)',
      'পণ্য স্লাইডার (Best Sell / Hot Deals)': 'পণ্য স্লাইডার (সেরা বিক্রয় ও হট ডিল)',
    };

    // Sync top-level mirrored switches on native blocks so external edits stay consistent
    const mapped = stored.map((rawBlock) => {
      const block =
        LEGACY_BLOCK_NAME_BN[rawBlock.nameBn] || rawBlock.heading === 'Why Shop at KenaX BD'
          ? {
              ...rawBlock,
              nameBn: LEGACY_BLOCK_NAME_BN[rawBlock.nameBn] || rawBlock.nameBn,
              ...(rawBlock.heading === 'Why Shop at KenaX BD'
                ? { heading: 'কেন KenaX BD থেকে কিনবেন' }
                : {}),
            }
          : rawBlock;

      if (pageKey === 'checkout' && block.mandatory) {
        return { ...block, enabled: true, mandatory: true };
      }
      if (pageKey === 'home' && block.useStoreNative) {
        if (block.id === 'home-hero' && typeof (settings as any)?.heroSectionEnabled === 'boolean') {
          return { ...block, enabled: (settings as any).heroSectionEnabled };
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
    const deletedForPage = new Set<string>(
      settings?.storePageBuilder?.deletedBlockIds?.[pageKey] || []
    );

    if (pageKey === 'home') {
      // Remove duplicate native top offer bar (Header owns hdr-announcement)
      let nextHome = mapped.filter(
        (b) => !(b.id === 'home-top-offer-bar' && b.useStoreNative)
      );
      if (
        !nextHome.some((b) => b.type === 'category_showcase') &&
        !deletedForPage.has('home-category-showcase')
      ) {
        const defaultCat = buildHomeStartingBlocks(settings).find(
          (b) => b.id === 'home-category-showcase'
        );
        if (defaultCat) {
          const heroIdx = nextHome.findIndex((b) => b.type === 'hero_slider');
          if (heroIdx >= 0) {
            nextHome.splice(heroIdx + 1, 0, defaultCat);
          } else {
            nextHome.unshift(defaultCat);
          }
        }
      }
      if (
        !nextHome.some((b) => b.type === 'why_shop_with_us') &&
        !deletedForPage.has('home-why-shop')
      ) {
        const defaultWhy = buildHomeStartingBlocks(settings).find(
          (b) => b.id === 'home-why-shop'
        );
        if (defaultWhy) {
          nextHome.push(defaultWhy);
        }
      }
      return nextHome;
    }

    // Ensure newly added native Order Success blocks are present for existing stores (unless deleted)
    if (pageKey === 'orderSuccess') {
      const defaults = buildOrderSuccessStartingBlocks();
      const missingPrefix: StorePageBlock[] = [];
      for (const def of defaults) {
        if (
          (def.type === 'success_headline' ||
            def.type === 'success_rotating_messages' ||
            def.type === 'success_order_number' ||
            def.type === 'success_payment_summary' ||
            def.type === 'success_delivery_eta') &&
          !mapped.some((b) => b.type === def.type) &&
          !deletedForPage.has(def.id)
        ) {
          missingPrefix.push(def);
        }
      }
      if (missingPrefix.length > 0) {
        return [...missingPrefix, ...mapped];
      }
    }

    if (pageKey === 'header') {
      return mapped.map((blk) =>
        blk.type === 'header_trust_strip' &&
        blk.body === undefined &&
        typeof settings?.headerTrustStripText === 'string'
          ? { ...blk, body: settings.headerTrustStripText }
          : blk
      );
    }

    return mapped;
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
        { key: 'category_showcase', labelBn: 'ক্যাটাগরি অনুযায়ী শপ করুন', type: 'category_showcase' },
        { key: 'product_slider', labelBn: 'পণ্য স্লাইডার', type: 'product_slider' },
        { key: 'mid_promo_banner', labelBn: 'মিড প্রোমো ব্যানার', type: 'mid_promo_banner' },
        { key: 'promo_grid', labelBn: 'প্রোমো কার্ড (গ্রিড)', type: 'promo_grid' },
        { key: 'why_shop_with_us', labelBn: 'কেন KenaX BD থেকে কিনবেন', type: 'why_shop_with_us' },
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
    case 'category_showcase':
      return {
        id: uid,
        type: 'category_showcase',
        nameBn: `ক্যাটাগরি অনুযায়ী শপ করুন${suffix}`,
        typeLabelBn: 'ক্যাটাগরি শোকেস',
        enabled: true,
        ownerAdded: true,
        heading: 'ক্যাটাগরি অনুযায়ী শপ করুন',
        selectedCategoryNames: [],
      };
    case 'why_shop_with_us':
      return {
        id: uid,
        type: 'why_shop_with_us',
        nameBn: `কেন KenaX BD থেকে কিনবেন${suffix}`,
        typeLabelBn: 'ট্রাস্ট সেকশন',
        enabled: true,
        ownerAdded: true,
        heading: 'কেন KenaX BD থেকে কিনবেন',
        whyShopItems: DEFAULT_WHY_SHOP_ITEMS.map((item, i) => ({
          ...item,
          id: `${uid}-w${i + 1}`,
        })),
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
 * Duplicates a block right beneath the original with an independent ID and cloned payload.
 */
export function duplicatePageBlock(
  blocks: StorePageBlock[],
  blockId: string,
  settings?: Partial<SiteSettings> | null
): { nextBlocks: StorePageBlock[]; duplicatedId: string | null } {
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx < 0) return { nextBlocks: blocks, duplicatedId: null };
  const orig = blocks[idx];
  const uid = `blk-copy-${orig.type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const cloned: StorePageBlock = JSON.parse(JSON.stringify(orig));
  cloned.id = uid;
  cloned.nameBn = `${orig.nameBn} (কপি)`;
  cloned.ownerAdded = true;
  cloned.mandatory = false;

  // Hydrate standalone payload when duplicating a native homepage block so the copy can be edited independently
  if (orig.useStoreNative) {
    cloned.useStoreNative = false;
    if (orig.type === 'hero_slider' && !cloned.heroSlidesData) {
      cloned.heroSlidesData = Array.isArray(settings?.heroBanners)
        ? settings!.heroBanners!.map((slide, sIdx) => ({ ...slide, id: `${uid}-s${sIdx + 1}` }))
        : [];
    } else if (orig.type === 'mid_promo_banner' && !cloned.bannerData) {
      cloned.bannerData = normalizeMidPromoBanner(
        settings?.flashSaleBanner || DEFAULT_FLASH_SALE_BANNER
      );
    } else if (orig.type === 'promo_grid' && !cloned.promoGridData) {
      cloned.promoGridData = settings?.promoGrid
        ? JSON.parse(JSON.stringify(settings.promoGrid))
        : { enabled: true, layout: 'classic_1_2', showOnDesktop: true, showOnMobile: true, banners: [] };
    } else if (orig.type === 'top_offer_bar' && !cloned.topOfferBarData) {
      cloned.topOfferBarData = {
        text: settings?.announcementBarText || '',
        bgColor: settings?.announcementBarBgColor || '#0F766E',
        style: settings?.announcementBarStyle || 'normal',
      };
    } else if (orig.type === 'product_slider') {
      const src = cloned.sliderData?.source;
      if (src === 'tabbed_section1' || src === 'tabbed_section2') {
        cloned.sliderData = {
          title: cloned.sliderData?.title || orig.nameBn,
          source: src === 'tabbed_section2' ? 'best_sell' : 'popular',
          limit: cloned.sliderData?.limit || 12,
        };
      }
    }
  }

  const nextBlocks = [...blocks];
  nextBlocks.splice(idx + 1, 0, cloned);
  return { nextBlocks, duplicatedId: uid };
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
  nextBlocks: StorePageBlock[],
  newlyDeletedBlockId?: string
): Partial<SiteSettings> {
  const currentBuilder: StorePageBuilderState = currentSettings.storePageBuilder || {};
  const prevDeletedMap = currentBuilder.deletedBlockIds || {};
  const prevDeletedForPage = Array.isArray(prevDeletedMap[pageKey]) ? prevDeletedMap[pageKey]! : [];
  const nextDeletedForPage = newlyDeletedBlockId
    ? Array.from(new Set([...prevDeletedForPage, newlyDeletedBlockId]))
    : prevDeletedForPage;

  const patch: Partial<SiteSettings> = {
    storePageBuilder: {
      ...currentBuilder,
      [pageKey]: nextBlocks,
      ...(nextDeletedForPage.length > 0
        ? {
            deletedBlockIds: {
              ...prevDeletedMap,
              [pageKey]: nextDeletedForPage,
            },
          }
        : {}),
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
        if (typeof blk.body === 'string') {
          patch.headerTrustStripText = blk.body;
        }
      }
    }
  }

  if (pageKey === 'product') {
    const infoBlk = nextBlocks.find((b) => b.type === 'product_info');
    if (
      infoBlk &&
      typeof infoBlk.lowStockThreshold === 'number' &&
      Number.isFinite(infoBlk.lowStockThreshold) &&
      infoBlk.lowStockThreshold >= 0
    ) {
      patch.lowStockThreshold = Math.round(infoBlk.lowStockThreshold);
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
