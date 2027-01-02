export type SystemUserRole = 'super_admin' | 'manager' | 'admin' | 'moderator' | 'customer';
export type UserRole = SystemUserRole | (string & {});

export interface RoleDefinition {
  id: string;
  name: string;
  nameBn: string;
  description?: string;
  colorKey: 'teal' | 'cyan' | 'slate' | 'amber';
  isSystem: boolean;
  isLocked?: boolean;
  permissions: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CustomRolePermissionDef {
  id: string;
  name: string;
  nameBn: string;
  areaGroupId: string;
  description?: string;
  createdAt?: string;
  createdBy?: string;
}

export interface RolePermissionsConfig {
  version: number;
  roles: RoleDefinition[];
  customPermissions?: CustomRolePermissionDef[];
  updatedAt?: string;
  updatedBy?: string;
}

export type ProductType = 'own' | 'dropshipping' | 'aliexpress' | 'alibaba';

export interface ColorVariation {
  colorName?: string; // e.g. "Green", "Red", "Black"
  name: string; // e.g. "Green", "Red", "Black"
  nameBn?: string; // e.g. "কালো"
  nameEn?: string; // e.g. "Black"
  colorCode?: string; // hex code like "#10B981" or "#EF4444"
  hexCode?: string; // hex code like "#10B981" or "#EF4444"
  imageUrl?: string; // specific product image linked to this color!
  inStock?: boolean;
}

export type VariationType = 'color' | 'size' | 'weight' | 'storage' | 'material' | 'custom';

export interface ProductVariationOption {
  id: string;
  type?: VariationType;
  name: string; // "Color", "Size", "Storage", or custom name like "Edition"
  values?: string[]; // ["S", "M", "L", "XL"] or ["128GB", "256GB"]
  options?: string[]; // ["S", "M", "L", "XL"] or ["128GB", "256GB"]
  colorItems?: ColorVariation[]; // If color, stores the colorName + colorCode + linked imageUrl!
}

export interface ProductHighlight {
  id: string;
  text: string;
  icon?: string; // 'check-circle' (default), 'shield-check', 'zap', 'truck', 'sparkles', 'star', 'award', 'heart', 'flame', 'thumbs-up', 'clock', 'badge-percent', 'package-check', 'refresh-cw', 'headphones', 'gift', etc., or custom emoji
  iconColor?: string; // 'emerald' | 'sky' | 'indigo' | 'amber' | 'rose' | 'purple' | 'teal' | 'slate'
  active: boolean; // true = visible, false = hidden/deactivated
}

export type VariantTypeKind = 'text' | 'color' | 'measurement';

export interface VariantLibraryValue {
  id: string;
  label: string;
  unit?: string;
  colorHex?: string;
  order: number;
}

export interface VariantLibraryType {
  id: string;
  name: string;
  kind: VariantTypeKind;
  unit?: string;
  isActive: boolean;
  values: VariantLibraryValue[];
  order: number;
  isDefaultStarter?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface BrandRecord {
  id: string;
  name: string;
  logoUrl?: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProductVariantAxisValue {
  id?: string;
  label: string;
  labelBn?: string;
  labelEn?: string;
  unit?: string;
  colorHex?: string;
  imageUrl?: string;
}

export interface ProductVariantAxis {
  typeId: string;
  typeName: string;
  kind: VariantTypeKind;
  unit?: string;
  values: ProductVariantAxisValue[];
}

export interface ProductVariant {
  id: string;
  name: string; // e.g. "XL · লাল · 1 কেজি" or legacy "Black / XL"
  attributes?: Record<string, string>; // e.g. { "সাইজ": "XL", "রং": "লাল", "ওজন": "1 কেজি" }
  size?: string;
  color?: string;
  colorBn?: string;
  colorEn?: string;
  priceOverride?: number;
  priceModifier?: number;
  stock?: number | null; // null / undefined = stock not tracked for this variation
  stockVerified?: boolean; // Explicit per-variant stock verification flag
  stockVerifiedAt?: string;
  manualOutOfStock?: boolean; // Owner manual "স্টক আউট দেখান" toggle (independent of stock count)
  sku: string;
  image?: string;
}

export interface Product {
  id: string;
  name: string;
  slug?: string; // Custom URL slug (e.g. smart-watch-t800 or offer-t800)
  banglaName?: string;
  category: string;
  categoryName?: string;
  subcategory?: string;
  subSubcategory?: string; // Child subcategory (3rd tier)
  childSubcategory?: string; // Alias for subSubcategory
  brand: string;
  brandId?: string;
  price: number; // in ৳ BDT
  originalPrice: number; // in ৳ BDT
  compareAtPrice?: number;
  costPrice?: number; // internal supplier cost in ৳ BDT
  discountPercent?: number;
  stock: number;
  stockStatus?: 'in_stock' | 'out_of_stock' | 'upcoming';
  manualOutOfStock?: boolean; // Owner manual whole-product "স্টক আউট দেখান" toggle
  stockVerified?: boolean;
  stockVerifiedAt?: string;
  stockVerifiedBy?: string;
  damagedStock?: number;
  lostStock?: number;
  lastSupplierId?: string;
  lastSupplierName?: string;
  lastStockUpdatedAt?: string;
  sku: string;
  images: string[];
  videoUrl?: string;
  videoSourceType?: 'upload' | 'link';
  shortDescription?: string;
  description: string;
  specifications?: Record<string, string>;
  productType: ProductType;
  supplierId?: string;
  supplierName?: string;
  supplierProductUrl?: string;
  supplierUrl?: string;
  supplierSku?: string;
  // Own stock sourcing details (purchase address, vendor contact phone, vendor name, memo)
  sourcingAddress?: string;
  sourcingPhone?: string;
  sourcingVendorName?: string;
  sourcingMemo?: string;
  rating: number;
  reviewsCount: number;
  isBestSeller?: boolean;
  isNew?: boolean;
  isHot?: boolean;
  isTrending?: boolean;
  isFeatured?: boolean;
  saleBadge?: 'Trending' | 'New' | 'Best Seller' | 'Hot' | 'Featured' | 'None' | string;
  discountType?: 'percentage' | 'flat' | 'none';
  discountValue?: number; // e.g. 10 for 10% or 500 for ৳500 flat
  tags?: string[];
  priority?: number; // Global priority ranking (e.g. 1 is highest/top)
  pagePriorities?: Record<string, number>; // Page-specific priority rankings (e.g. { 'home': 1, 'shop': 2, 'category:Smartphones': 1, 'tag:Trending': 3 })
  createdAt?: string;
  updatedAt?: string;
  // Multi-vendor seller & Reseller marketplace fields
  sellerId?: string;
  sellerName?: string;
  sellerShopName?: string;
  sellerRating?: number;
  sellerReviewsCount?: number;
  sellerVerified?: boolean;
  allowReselling?: boolean; // When true, resellers can sell this product
  resellerPrice?: number; // Wholesale cost for resellers (e.g. ৳950)
  suggestedResellerRetailPrice?: number; // Suggested customer price (e.g. ৳1450)
  minResellerRetailPrice?: number; // Minimum price reseller can sell at (e.g. ৳1200)
  resellerCommissionRate?: number; // Estimated profit % or commission
  // Variations & Color-linked images
  variationAxes?: ProductVariantAxis[];
  variations?: ProductVariationOption[];
  colors?: ColorVariation[];
  sizes?: string[];
  variants?: ProductVariant[];
  videoAspectRatio?: 'auto' | '9:16' | '16:9' | '1:1' | '4:3';
  keyHighlights?: ProductHighlight[];
  /** @deprecated Legacy per-product landingPage field superseded by dedicated /landingPages collection. */
  landingPage?: LandingPageConfig;
  // Product Editor page optional fields (backward-compatible)
  status?: 'published' | 'draft' | 'hidden' | 'archived';
  publishStatus?: 'draft' | 'published';
  unit?: string; // e.g. 'পিস' | 'সেট' | 'জোড়া' | 'বক্স'
  lowStockThreshold?: number;
  weightKg?: number;
  freeDelivery?: boolean;
  isPreOrder?: boolean;
  preOrderDate?: string;
  imageAlts?: Record<string, string>;
  seoTitle?: string;
  seoDescription?: string;
  notifyOnPriceDropOrRestock?: boolean;
  // Prompt 124: Optional per-product negotiation range (staff/Worker config; existing products default to 'global')
  negotiationMode?: ProductNegotiationMode;
  negotiationDiscountType?: NegotiationDiscountType;
  negotiationMaxDiscount?: number;
  negotiationFloorPrice?: number;
  [key: string]: any;
}

export type NegotiationDiscountType = 'fixed' | 'percentage';
export type ProductNegotiationMode = 'global' | 'none' | 'custom';

export interface ChatBotNegotiationConfig {
  enabled: boolean; // default false (safe)
  discountType: NegotiationDiscountType;
  maxDiscountValue: number; // default 0
  firstOfferValue: number; // default 0
  allowCouponRoute: boolean;
  allowOfferCard?: boolean; // default false (owner must opt in)
  couponExpiryHours: number; // default 24
  oneCouponPerCustomer: boolean; // default true
  updatedAt?: string;
}

export interface ChatBotHumanConversationConfig {
  naturalHumanTone: boolean; // always ON (locked)
  priceOnlyWhenAsked: boolean; // default true
  orderFlowOnlyWhenAsked: boolean; // default true
  cardOnlyWhenRequested: boolean; // default true
  singleReplyPerMessage: boolean; // default true
  mirrorCustomerLanguage: boolean; // default true
  shortReplyDefault: boolean; // default true
  updatedAt?: string;
}

export interface LandingPageFeature {
  id: string;
  title: string;
  desc: string;
  icon?: string; // 'check-circle', 'shield-check', 'zap', 'truck', 'star', 'sparkles', 'heart', 'award', 'refresh-cw'
}

export interface LandingPageReview {
  id: string;
  name: string;
  rating: number;
  comment: string;
  location?: string;
  date?: string;
  photo?: string;
}

export interface LandingPageTrustBadge {
  id: string;
  title: string;
  subtitle?: string;
  icon?: string;
}

export interface LandingPageConfig {
  enabled: boolean;
  slug?: string;
  headline?: string;
  subHeadline?: string;
  accentColor?: 'emerald' | 'sky' | 'indigo' | 'rose' | 'amber' | 'purple' | 'slate' | string;
  topBannerText?: string;
  topBadgeText?: string;
  showCountdown?: boolean;
  countdownHours?: number;
  countdownEndDate?: string;
  countdownTitle?: string;
  countdownSubtitle?: string;
  priceSectionTitle?: string;
  stockStatusText?: string;
  savingsBadgeText?: string;
  colorSelectLabel?: string;
  variantSelectLabel?: string;
  customColors?: ColorVariation[];
  descriptionSectionTitle?: string;
  descriptionSectionSubtitle?: string;
  customDescription?: string;
  showProductOverview?: boolean;
  videoUrl?: string;
  videoTitle?: string;
  videoSubtitle?: string;
  videoAspectRatio?: 'auto' | '9:16' | '16:9' | '1:1' | '4:3';
  galleryImages?: string[];
  showFeatures?: boolean;
  featuresSectionTitle?: string;
  featuresSectionSubtitle?: string;
  features?: LandingPageFeature[];
  whyUsSectionTitle?: string;
  whyUsSectionSubtitle?: string;
  whyChooseUs?: string[];
  badges?: string[];
  customTrustBadges?: LandingPageTrustBadge[];
  reviewsSectionTitle?: string;
  reviewsSectionSubtitle?: string;
  customReviews?: LandingPageReview[];
  customOrderTitle?: string;
  customOrderSubtitle?: string;
  orderFormBadgeText?: string;
  step1Title?: string;
  step2Title?: string;
  step3Title?: string;
  insideDhakaLabel?: string;
  outsideDhakaLabel?: string;
  nameInputLabel?: string;
  nameInputPlaceholder?: string;
  phoneInputLabel?: string;
  phoneInputPlaceholder?: string;
  addressInputLabel?: string;
  addressInputPlaceholder?: string;
  noteInputLabel?: string;
  noteInputPlaceholder?: string;
  customButtonText?: string;
  orderSecurityNotice?: string;
  orderSuccessTitle?: string;
  orderSuccessSubtitle?: string;
  freeDeliveryNote?: string;
  showSimilarProducts?: boolean;
  similarSectionTitle?: string;
  similarSectionSubtitle?: string;
  similarProductIds?: string[];
  guaranteeText?: string;
  stickyBarButtonText?: string;
  stickyBarSubtext?: string;
  deliveryInsideDhakaFee?: number;
  deliveryOutsideDhakaFee?: number;
  // Landing Page Payment Options Settings
  allowCashOnDelivery?: boolean;
  allowDeliveryAdvance?: boolean;
  allowFullAdvance?: boolean;
  paymentMode?: 'inherit' | 'cod_only' | 'advance_delivery' | 'full_advance' | 'all';
  viewsCount?: number;
  ordersCount?: number;
  updatedAt?: string;
}

export type CategoryDisplayStyle = 'circle' | 'box' | 'icon';

export interface CategoryTreeNode {
  id: string;
  name: string;
  banglaName?: string;
  slug?: string;
  icon?: string;
  featuredImage?: string;
  displayStyle?: CategoryDisplayStyle;
  hidden?: boolean;
  isFeatured?: boolean;
  children?: CategoryTreeNode[];
}

export interface SubCategoryItem {
  id: string;
  name: string;
  banglaName?: string;
  slug?: string;
  icon?: string;
  featuredImage?: string;
  displayStyle?: CategoryDisplayStyle;
  hidden?: boolean;
  isFeatured?: boolean;
  subSubcategories?: string[];
  children?: CategoryTreeNode[];
}

export interface Category {
  id: string;
  name: string;
  banglaName?: string;
  slug: string;
  icon: string;
  itemCount: number;
  featuredImage?: string;
  displayStyle?: CategoryDisplayStyle;
  hidden?: boolean;
  isFeatured?: boolean;
  subcategories?: (string | SubCategoryItem)[];
  priority?: number;
}

export type CategoryItem = Category;

export interface Supplier {
  id: string;
  name: string; // Business name
  email?: string; // Email address
  websiteUrl?: string; // Website link
  facebookUrl?: string; // Facebook page link
  messengerUrl?: string; // Messenger chat link
  tiktokUrl?: string; // TikTok link
  whatsapp?: string; // WhatsApp number or personal number
  personalPhone?: string; // Personal phone
  managerPhone?: string; // CEO number or manager number
  ceoPhone?: string; // CEO number
  address?: string;
  contactPerson?: string;
  notes?: string;
  status?: 'active' | 'inactive';
  createdAt?: string;
  updatedAt?: string;
}

export interface SourcingLocation {
  id: string;
  vendorName: string; // Wholesaler / Vendor name (e.g. Haji Fabrics & Wholesale)
  marketName?: string; // Wholesale market / Area (e.g. Islampur Cloth Market)
  address: string; // Shop / Market physical address
  phone: string; // Contact phone number
  secondaryPhone?: string; // Alternative contact / WhatsApp
  email?: string; // Email address
  websiteUrl?: string; // Website URL
  facebookUrl?: string; // Facebook page/profile link
  whatsapp?: string; // WhatsApp number
  messengerUrl?: string; // Messenger link
  contactPerson?: string; // Shop owner / Manager name
  memo?: string; // Sourcing notes / purchase terms / pricing agreements
  productCategories?: string; // Categories / products sourced from here
  status?: 'active' | 'inactive';
  createdAt?: string;
  updatedAt?: string;
}

export interface DeliveryAddress {
  id?: string;
  label?: 'Home' | 'Office' | 'Other' | string;
  fullName?: string;
  mobileNumber?: string;
  recipientName?: string;
  recipientPhone?: string;
  email?: string;
  division: string;
  district: string;
  upazila: string;
  area?: string;
  houseRoad?: string;
  fullAddress: string;
  postalCode?: string;
  deliveryInstructions?: string;
  isDefault?: boolean;
}

export type OrderStatus =
  | 'Pending'
  | 'Follow Up'
  | 'Payment Verification'
  | 'Incomplete'
  | 'Confirmed'
  | 'Processing'
  | 'Ready to Ship'
  | 'Packed'
  | 'In Transit'
  | 'Shipped'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Completed'
  | 'Hold'
  | 'Cancelled'
  | 'Spam'
  | 'Returned'
  | 'Refunded'
  | 'Rejected'
  | 'Failed Delivery'
  | 'Fake Order'
  | string;

export type PaymentMethod = 'Cash on Delivery' | 'bKash' | 'Nagad' | 'Rocket' | string;

export type PaymentOptionType = 'cod' | 'full' | 'delivery_only';
export type PaymentGatewayAccountType = 'Personal' | 'Merchant' | 'Agent' | 'Card' | 'Bank' | string;
export type PaymentGatewayTxType = 'Send Money' | 'Payment' | 'Cash Out' | 'Card Payment' | 'Bank Transfer' | string;
export type PaymentAssignedCategory = 'all' | 'full' | 'delivery_only' | 'cod';

export interface PaymentGatewayConfig {
  id: string;
  name: string;
  accountNumber: string;
  accountType: PaymentGatewayAccountType;
  txType: PaymentGatewayTxType;
  instructions: string;
  isEnabled: boolean;
  qrCodeUrl?: string;
  assignedTo?: PaymentAssignedCategory; // Where to show: 'all' | 'full' | 'delivery_only' | 'cod'
  accountHolderName?: string;
  isCustom?: boolean;
}

export type PaymentStatus =
  | 'Pending Verification'
  | 'Verified'
  | 'Paid on Delivery'
  | 'Rejected'
  | 'Paid'
  | 'Pending'
  | 'Submitted'
  | string;

export interface OrderItem {
  productId: string;
  id?: string;
  productName: string;
  name?: string;
  productImage: string;
  image?: string;
  sku?: string;
  variant?: string;
  variantId?: string;
  variantAttributes?: Record<string, string>;
  selectedColor?: string;
  selectedSize?: string;
  selectedVariation?: string;
  selectedColorImage?: string;
  quantity: number;
  price: number; // in BDT
  total: number;
  costPrice?: number;
  supplierName?: string;
  supplierUrl?: string;
  supplierId?: string;
  returnReason?: string;
  isPreOrder?: boolean;
}

export type ManualOrderSourceChannel =
  | 'whatsapp'
  | 'messenger'
  | 'facebook'
  | 'phone_call'
  | 'website'
  | 'walk_in'
  | 'other';

export type AdvanceGateway = 'bKash' | 'Nagad' | 'Rocket' | 'Bank Transfer' | 'Cash';
export type AdvanceSource = 'checkout' | 'landing_page' | 'manual';
export type AdvanceEntryStatus =
  | 'pending_verification'
  | 'verified'
  | 'cancelled'
  | 'refunded';

export interface AdvancePaymentEntry {
  id: string;
  orderId: string;
  advanceType: 'delivery_only' | 'full';
  amount: number;
  gateway: AdvanceGateway | string;
  senderNumber?: string;
  transactionId?: string;
  source: AdvanceSource;
  note?: string;
  status: AdvanceEntryStatus;
  recordedById?: string;
  recordedByName: string;
  recordedByRole?: string;
  recordedAt: string;
  verifiedById?: string;
  verifiedByName?: string;
  verifiedByRole?: string;
  verifiedAt?: string;
  cancelledById?: string;
  cancelledByName?: string;
  cancelledByRole?: string;
  cancelledAt?: string;
  cancelReason?: string;
  refundGateway?: AdvanceGateway | string;
  refundNumber?: string;
  refundTrxId?: string;
  refundNote?: string;
  refundedById?: string;
  refundedByName?: string;
  refundedByRole?: string;
  refundedAt?: string;
}

export interface AdvanceHistoryEvent {
  id: string;
  entryId: string;
  action: 'recorded' | 'verified' | 'cancelled' | 'refunded';
  amount: number;
  gateway: string;
  senderNumber?: string;
  transactionId?: string;
  source: AdvanceSource;
  reason?: string;
  note?: string;
  actorId?: string;
  actorName: string;
  actorRole?: string;
  timestamp: string;
}

export interface OrderPaymentRecord {
  id: string;
  type: 'payment' | 'refund';
  amount: number;
  method: PaymentMethod;
  senderNumber?: string;
  transactionId?: string;
  note?: string;
  recordedBy: string;
  recordedById?: string;
  recordedByRole?: string;
  recordedAt: string;
}

export type OrderTimelineEventType =
  | 'status'
  | 'correction'
  | 'payment'
  | 'refund'
  | 'discount'
  | 'adjustment'
  | 'edit'
  | 'courier'
  | 'fraud_check'
  | 'call_log'
  | 'note'
  | 'takeover'
  | 'created'
  | 'return';

export interface OrderTimelineEvent {
  id?: string;
  status: OrderStatus;
  timestamp: string;
  note?: string;
  updatedBy?: string;
  staffId?: string;
  staffRole?: string;
  eventType?: OrderTimelineEventType;
  isCorrection?: boolean;
  fromStatus?: string;
  toStatus?: string;
  amount?: number;
  diffSummary?: string;
}

export type OrderCallOutcome =
  | 'called_confirmed'
  | 'no_answer'
  | 'switched_off'
  | 'wrong_number';

export interface OrderCallLogEntry {
  id: string;
  staffId: string;
  staffName: string;
  staffRole?: string;
  outcome: OrderCallOutcome;
  outcomeLabelBn: string;
  timestamp: string;
}

export interface OrderWaitQueueEntry {
  staffId: string;
  staffName: string;
  staffRole?: string;
  avatar?: string;
  joinedAt: string;
  notifiedAt?: string | null;
  expiresAt?: string | null;
}

export interface OrderTakeoverRequest {
  fromStaffId: string;
  fromStaffName: string;
  fromStaffRole?: string;
  fromSessionId?: string;
  toStaffId: string;
  toStaffName: string;
  requestedAt: string;
  expiresAt: string;
  status: 'pending' | 'accepted' | 'declined' | 'expired';
  respondedAt?: string;
}

export interface StaffPresenceRecord {
  staffId: string;
  staffName: string;
  staffRole: string;
  avatar?: string;
  lastSeenAt: string;
  isOnline?: boolean;
  activeOrderId?: string | null;
}

export interface OrderPresenceRecord {
  orderId: string;
  staffId: string;
  staffName: string;
  staffRole: string;
  avatar?: string;
  sessionId: string;
  openedAt: string;
  lastHeartbeatAt: string;
  lockExpiresAt?: string;
  inEditMode: boolean;
  hasUnsavedChanges: boolean;
  waitQueue?: OrderWaitQueueEntry[];
  takeoverRequest?: OrderTakeoverRequest | null;
}

export interface Order {
  id: string;
  isPreOrder?: boolean;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerMobile: string;
  customerPhone?: string;
  phone?: string;
  mobile?: string;
  address?: string;
  shippingAddress?: string;
  
  // Delivery Address Snapshot (immutable)
  deliveryName: string;
  deliveryMobile: string;
  division: string;
  district: string;
  upazila: string;
  area: string;
  houseRoad?: string;
  fullAddress: string;
  postalCode?: string;
  deliveryInstructions?: string;
  customerDivision?: string;
  deliveryAddress?: string;
  deliveryZoneName?: string;
  deliveryChargeSource?: string;
  
  items: OrderItem[];
  subtotal: number;
  deliveryCharge: number;
  discount: number;
  discountAmount?: number;
  discountReason?: string;
  couponCode?: string;
  totalAmount: number; // in ৳ BDT
  
  // Payment
  paymentMethod: PaymentMethod;
  paymentOptionType?: PaymentOptionType; // 'cod' | 'full' | 'delivery_only'
  paymentStatus: PaymentStatus;
  receivingNumber?: string;
  payverifyPaymentId?: string;
  payverifySyncedAt?: string;
  senderMobileNumber?: string;
  transactionId?: string;
  paidAmount?: number;
  dueAmount?: number;
  refundedAmount?: number;
  paymentRecords?: OrderPaymentRecord[];
  advanceSource?: AdvanceSource;
  advanceEntries?: AdvancePaymentEntry[];
  advanceHistory?: AdvanceHistoryEvent[];
  paymentVerifiedAt?: string;
  advancePaidVerified?: boolean;
  createdAtServer?: any;
  updatedAtServer?: any;
  
  // Shipping & Courier
  orderStatus: OrderStatus;
  holdPreviousStatus?: OrderStatus;
  orderVersion?: number;
  returnReason?: string;
  isFakeOrder?: boolean;
  isIncompleteOrder?: boolean;
  incompleteReason?: string;
  missingFields?: string[];
  courierName?: string; // Steadfast, Pathao, RedX, Carrybee, or custom courier
  courierOrderId?: string;
  courierConsignmentId?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  courierTrackingUrl?: string;
  courierStatus?: string;
  courierBookedAt?: string;
  courierLastSyncedAt?: string;
  courierBookingError?: string;
  courierBookingFailedCourier?: string;
  courierBookingFailedAt?: string;
  courierTrackingEvents?: Array<{
    status: string;
    labelBn?: string;
    timestamp?: string;
    note?: string;
    source?: 'courier_api' | 'webhook' | 'app';
  }>;
  estimatedDelivery?: string;
  
  timeline: OrderTimelineEvent[];
  customerNotes?: string;
  notes?: string;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
  
  // Staff attribution fields for order creation & processing
  orderSource?: 'chatbot' | 'manual' | 'landing_page' | string;
  orderSourceChannel?: ManualOrderSourceChannel;
  orderSourceCustomText?: string;
  landingPageId?: string;
  landingPageSlug?: string;
  landingPageName?: string;
  isAiBotOrder?: boolean;
  botId?: string;
  botName?: string;
  sourceBot?: string;
  sourceBotLabel?: string;
  botConversationId?: string;
  isTest?: boolean;
  isTestOrder?: boolean;
  createdByStaffId?: string;
  createdByStaffName?: string;
  isV2Order?: boolean;
  createdByStaffRole?: string;
  handledByStaffId?: string;
  handledByStaffName?: string;
  handledByStaffRole?: string;
  confirmedByStaffId?: string;
  confirmedByStaffName?: string;
  confirmedByStaffRole?: string;
  confirmedAt?: string;

  // Multi-staff Order Lock fields (Single Source of Truth on order doc)
  lockByStaffId?: string | null;
  lockByStaffName?: string | null;
  lockByStaffAvatar?: string | null;
  lockByStaffRole?: string | null;
  lockBySessionId?: string | null;
  lockAt?: string | null;
  lockExpiresAt?: string | null;
  lockExpiresAtTs?: any;
  lockHeartbeatAt?: string | null;

  // Shared Team Call Log (visible to all staff)
  callLogs?: OrderCallLogEntry[];
  lastCallLog?: OrderCallLogEntry | null;
  noAnswerCount?: number;
  unreachable?: boolean;

  telegramChatId?: string;
  telegramUsername?: string;

  // Meta Ads & Marketing Attribution Fields
  attribution?: {
    firstTouch?: {
      utm_source?: string;
      utm_medium?: string;
      utm_campaign?: string;
      utm_content?: string;
      utm_term?: string;
      fbclid?: string;
      ttclid?: string;
      gclid?: string;
      gbraid?: string;
      wbraid?: string;
      referrer?: string;
      landingUrl?: string;
      landingPage?: string;
      timestamp?: string;
    };
    lastTouch?: {
      utm_source?: string;
      utm_medium?: string;
      utm_campaign?: string;
      utm_content?: string;
      utm_term?: string;
      fbclid?: string;
      ttclid?: string;
      gclid?: string;
      gbraid?: string;
      wbraid?: string;
      referrer?: string;
      landingUrl?: string;
      landingPage?: string;
      timestamp?: string;
    };
    sessionId?: string;
    fbclid?: string;
    ttclid?: string;
    gclid?: string;
    gbraid?: string;
    wbraid?: string;
    fbp?: string;
    fbc?: string;
    capturedAt?: string;
  };
  metaPurchaseEventId?: string;
  metaPurchaseSent?: boolean;
  metaPurchaseSentAt?: string;
  metaPurchaseStatus?: 'sent' | 'skipped' | 'failed' | 'simulated';
  metaPurchaseError?: string;

  // TikTok Ads & Marketing Attribution Fields
  tiktokPurchaseEventId?: string;
  tiktokPurchaseSent?: boolean;
  tiktokPurchaseSentAt?: string;
  tiktokPurchaseStatus?: 'sent' | 'skipped' | 'failed' | 'simulated';
  tiktokPurchaseError?: string;

  // Google Ads & GA4 Tracking Fields
  googlePurchaseTracked?: boolean;
  googlePurchaseTrackedAt?: string;
  googlePurchaseTrackingStatus?: 'sent' | 'skipped' | 'failed' | 'simulated';
  googlePurchaseTransactionId?: string;

  // Customer IP Tracking & Security Fields
  customerIp?: string;
  ipVersion?: 'IPv4' | 'IPv6' | string;
  ipStatus?: 'Active' | 'Blocked' | 'Suspicious' | 'Whitelisted' | string;
  ipBlockReason?: string;
  ipFirstSeen?: string;
  ipLastSeen?: string;
  ipOrdersCount?: number;
  ipCapturedAt?: string;
  ipCaptureSource?: string;
  isTrustedProxy?: boolean;
  ipProxyType?: string;
  
  // IP Approximate Geolocation Intelligence Fields
  ipCountry?: string;
  ipCountryCode?: string;
  ipRegion?: string; // Division / State / Region
  ipCity?: string;
  ipLatitude?: number;
  ipLongitude?: number;
  ipIsp?: string; // ISP / Network Provider
  ipConnectionType?: string; // Connection type e.g. Broadband, Cellular, Datacenter
  ipLocationAccuracy?: string; // Approximate, City-level, Country-level, Unavailable
  ipGeoResolvedAt?: string;
  ipGeoData?: IpGeoLocation;

  // Inventory & Stock Control Fields
  stockDeducted?: boolean;
  stockDeductedAt?: string;
  stockLifecycleState?:
    | 'none'
    | 'reserved'
    | 'deducted'
    | 'released'
    | 'returned_to_stock'
    | 'returned_damaged';
  returnStockDisposition?: 'restocked' | 'damaged';
  returnStockHandledAt?: string;
  returnStockHandledBy?: string;

  // Extended Order Management Dashboard Fields
  siteOrderNumber?: string;
  fulfillmentStatus?: 'Unfulfilled' | 'Processing' | 'Packed' | 'Shipped' | 'Fulfilled' | 'Returned' | 'Failed' | string;
  packagingStatus?: string;
  channel?: string;
  adNetwork?: string;
  isDuplicate?: boolean;
  internalNotesList?: Array<{
    id: string;
    note: string;
    authorName: string;
    authorRole: string;
    createdAt: string;
  }>;
  courierCheckStatus?: 'verified' | 'risky' | 'unverified' | 'no_data';
  courierCheckSummary?: {
    successRate: number;
    totalOrders: number;
    deliveredOrders: number;
    cancelledOrders?: number;
    returnedOrders?: number;
    riskLevel: string;
    checkedAt: string;
  };
  /** A3: Delivery note shown in Delivery card and Packing Slip */
  deliveryNote?: string;
  /** A10: Distinct COD settlement state upon Delivered ('paid' | 'courier_held' | 'customer_due') */
  codCollectionState?: 'paid' | 'courier_held' | 'customer_due';
  /** Amount held by courier awaiting settlement in Courier Khata */
  courierHeldAmount?: number;
  /** Append-only immutable COD collection and reversal history entries */
  codCollections?: CodCollectionEntry[];
  /** Net COD collected amount (derived from codCollections ledger) */
  codCollectedAmount?: number;
  /** Remaining COD collectable amount (derived from codCollections ledger) */
  codRemainingAmount?: number;
  /** ISO timestamp of the latest COD collection/reversal action */
  codLastCollectedAt?: string;
  /** Display name of staff who recorded the latest COD collection/reversal */
  codLastCollectedBy?: string;
  [key: string]: any;
}

export interface CodCollectionEntry {
  id: string;
  type: 'collect' | 'reverse';
  amount: number;
  collectedAt: string;
  collectedDateYmd: string;
  staffId?: string;
  staffName: string;
  staffRole: string;
  reason?: string;
  batchId?: string;
  reversedEntryId?: string;
  accountingIncomeId?: string;
}

export interface IpGeoLocation {
  ip: string;
  ipVersion: 'IPv4' | 'IPv6' | 'Unknown';
  country?: string;
  countryCode?: string;
  region?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  isp?: string;
  org?: string;
  as?: string;
  connectionType?: string;
  accuracyStatus?: 'approximate' | 'city_level' | 'country_level' | 'unavailable' | string;
  detectionSource?: 'server_header' | 'cloudflare' | 'x_forwarded_for' | 'remote_address' | string;
  isTrustedProxy?: boolean;
  proxyType?: 'Cloudflare' | 'Google Cloud Load Balancer / Cloud Run' | 'Nginx' | 'Direct' | 'Unknown' | string;
  resolvedAt?: string;
  isDatacenterOrProxy?: boolean;
}

export type IpStatus = 'Active' | 'Blocked' | 'Suspicious' | 'Whitelisted';

export interface IpActivityHistory {
  action: 'blocked' | 'unblocked' | 'order_placed' | 'checkout_attempt' | 'note_added';
  timestamp: string;
  actor?: string;
  reason?: string;
  details?: string;
  orderId?: string;
}

export interface IpRecord {
  ip: string;
  status: IpStatus;
  blockReason?: string;
  blockedAt?: string;
  blockedBy?: string;
  unblockedAt?: string;
  unblockedBy?: string;
  firstSeen: string;
  lastSeen: string;
  totalOrders: number;
  orderIds: string[];
  customerIds: string[];
  customerNames: string[];
  customerPhones: string[];
  customerEmails: string[];
  locations: string[];
  riskScore?: number;
  notes?: string;
  history: IpActivityHistory[];
  updatedAt?: string;
}

export interface IpSummaryStats {
  totalIps: number;
  totalActive: number;
  totalBlocked: number;
  totalSuspicious: number;
  totalOrdersTracked: number;
}

export interface DeliveryZone {
  id: string;
  name: string;
  division: string;
  charge: number; // BDT
  estimatedTime: string;
  isActive: boolean;
}

export interface Coupon {
  id: string;
  code: string;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
  discountPercent?: number;
  discountAmount?: number;
  minSpend?: number;
  minPurchase?: number;
  maxDiscount?: number;
  expiryDate?: string;
  validUntil?: string;
  usageLimit?: number;
  usedCount?: number;
  usageCount?: number;
  isActive: boolean;
  // Prompt 124: Optional negotiation coupon metadata (backward-compatible)
  source?: 'manual' | 'negotiation_admin' | 'negotiation_ai';
  productId?: string;
  productName?: string;
  customerPhone?: string;
  conversationId?: string;
  singleUse?: boolean;
  usedOrderId?: string;
  usedAt?: string;
  expiresAt?: string; // full ISO timestamp for hour-level expiry (e.g. 24h)
  aiOfferEligible?: boolean; // explicit flag Worker reads; false if expired/used/disabled
  floorPriceSnapshot?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Review {
  id: string;
  productId: string;
  productName?: string;
  customerName: string;
  userName?: string;
  customerEmail?: string;
  orderId?: string;
  customerId?: string;
  customerKey?: string;
  rating: number;
  comment: string;
  photos?: string[];
  verifiedPurchase: boolean;
  status: 'approved' | 'pending' | 'rejected' | 'hidden';
  createdAt: string;
  isDemo?: boolean;
  isAdminAdded?: boolean;
  source?: 'customer' | 'admin_manual' | string;
  sellerReply?: string;
  sellerReplyAt?: string;
  sellerReplyBy?: string;
  hideReason?: string;
  isFeatured?: boolean;
  moderatedBy?: string;
  moderatedByRole?: string;
  moderatedAt?: string;
  moderatedAction?: 'approved' | 'hidden' | 'rejected' | 'edited';
}

export interface CourierInvoiceRecord {
  id: string;
  courierId: string;
  courierName: string;
  settlementId?: string;
  settlementRef?: string;
  settlementTrxId?: string;
  invoiceDate: string;
  note?: string;
  fileName: string;
  mimeType: string;
  fileSize?: number;
  fileSizeBytes?: number;
  dataUrl: string;
  isChunked?: boolean;
  totalChunks?: number;
  uploadedBy?: string;
  createdAt: string;
}

export type EmailTemplateType =
  | 'user_welcome'
  | 'user_add_to_cart'
  | 'user_order_placed'
  | 'user_order_confirmed'
  | 'user_order_processing'
  | 'user_order_picked'
  | 'user_order_delivered'
  | 'user_order_cancelled'
  | 'user_abandoned_cart'
  | 'staff_new_user_registered'
  | 'staff_cart_wishlist_alert'
  | 'staff_new_order_alert'
  | 'super_admin_audit_alert'
  | string;

export interface EmailTemplate {
  id: string;
  title: string;
  banglaTitle?: string;
  category?: 'user' | 'staff' | 'super_admin' | string;
  subject: string;
  description?: string;
  variables?: string[];
  sampleData?: Record<string, string>;
  htmlContent?: string;
  enabled?: boolean;
  isEmptySlot?: boolean;
  isCustomDuplicate?: boolean;
  sourceTemplateId?: string;
  createdAt?: string;
  updatedAt?: string;
  
  // Customizable structured content fields (directly editable by admin)
  headline?: string;
  bodyMessage?: string;
  highlightNote?: string;
  buttonText?: string;
  buttonUrl?: string;
  footerNote?: string;

  // Legacy compatibility fields
  event?: string;
  message?: string;
  isActive?: boolean;
}

export interface EmailLog {
  id: string;
  to?: string;
  recipient?: string;
  recipientRole?: 'Customer' | 'Admin' | 'Super Admin' | 'Moderator' | 'Manager' | string;
  type?: string;
  emailType?: string;
  templateName?: string;
  subject: string;
  html?: string;
  text?: string;
  status: 'Sent' | 'Delivered' | 'Simulated' | 'Failed' | 'Pending';
  actorName?: string;
  actorRole?: string;
  orderId?: string;
  timestamp?: string;
  sentDate?: string;
  error?: string;
  errorMessage?: string;
  attemptNumber?: number;
  retryOfLogId?: string;
  dedupeKey?: string;
  blockedByPermission?: string;
  deliveryMethod?: 'smtp' | 'webhook';
  metadata?: Record<string, any>;
}

export interface GoogleSheetsSyncLog {
  id: string;
  lastSync: string;
  status: 'Success' | 'In Progress' | 'Failed';
  syncedOrders: number;
  syncedProducts: number;
  syncedCustomers: number;
  syncedPayments: number;
  error?: string;
}

export interface AuditLog {
  id: string;
  user: string;
  role: string;
  action: string;
  details: string;
  timestamp: string;
}

export interface MetaPixelEventToggles {
  pageView: boolean;
  viewContent: boolean;
  addToCart: boolean;
  initiateCheckout: boolean;
  purchase: boolean;
  search: boolean;
  contact: boolean;
}

export interface MetaPixelSettings {
  enabled: boolean;
  pixelId: string;
  additionalPixelIds?: string[];
  capiToken?: string;
  capiEnabled?: boolean;
  hasCapiToken?: boolean;
  capiTokenLast4?: string;
  testEventCode?: string;
  datasetId?: string;
  domainVerification?: string;
  enableAdvancedMatching?: boolean;
  excludeAdminStaffTraffic?: boolean;
  events?: MetaPixelEventToggles;
  catalogFeedEnabled?: boolean;
  catalogUpdateFrequency?: 'hourly' | 'daily' | 'realtime';
  catalogBrandFallback?: string;
  apiVersion?: string;
  status?: 'connected' | 'partial' | 'not_configured' | 'error';
  lastCapiEventAt?: string;
  lastCatalogSyncAt?: string;
}

export interface TikTokPixelEventToggles {
  pageView: boolean;
  viewContent: boolean;
  addToCart: boolean;
  initiateCheckout: boolean;
  purchase: boolean;
  search: boolean;
  completeRegistration: boolean;
  contact: boolean;
}

export interface TikTokAdsSettings {
  enabled: boolean;
  pixelId: string;
  additionalPixelIds?: string[];
  eventsApiToken?: string;
  testEventCode?: string;
  appId?: string;
  apiVersion?: string;
  enableAdvancedMatching?: boolean;
  catalogFeedEnabled?: boolean;
  catalogBrandFallback?: string;
  catalogUpdateFrequency?: 'hourly' | 'daily' | 'realtime';
  status?: 'connected' | 'not_configured' | 'error';
  lastEventsApiEventAt?: string;
  lastCatalogSyncAt?: string;
  events?: TikTokPixelEventToggles;
}

export interface GoogleAdsEventToggles {
  pageView: boolean;
  viewItem: boolean;
  viewItemList: boolean;
  selectItem: boolean;
  search: boolean;
  addToCart: boolean;
  removeFromCart: boolean;
  beginCheckout: boolean;
  addPaymentInfo: boolean;
  purchase: boolean;
  signUp: boolean;
  generateLead: boolean;
}

export interface GoogleAdsSettings {
  enabled: boolean;
  gtmContainerId?: string; // GTM-XXXXXX
  ga4MeasurementId?: string; // G-XXXXXXXXXX
  googleTagId?: string; // GT-XXXXXXXXXX or AW-XXXXXXXXX
  googleAdsConversionId?: string; // AW-XXXXXXXXX
  googleAdsPurchaseLabel?: string;
  googleAdsBeginCheckoutLabel?: string;
  googleAdsAddToCartLabel?: string;
  googleAdsViewItemLabel?: string;
  googleAdsSignUpLabel?: string;
  googleAdsLeadLabel?: string;
  enableEnhancedConversions?: boolean;
  enableEnhancedEcommerce?: boolean;
  enableRemarketingTag?: boolean;
  merchantCenterFeedEnabled?: boolean;
  merchantCenterCurrency?: string;
  status?: 'connected' | 'not_configured' | 'error';
  lastConversionAt?: string;
  lastFeedSyncAt?: string;
  events?: GoogleAdsEventToggles;
}

export interface CustomScriptsSettings {
  headerScript?: string;
  footerScript?: string;
}

export interface CampaignAdSpend {
  id: string;
  name: string;
  platform: 'facebook' | 'tiktok' | 'google' | 'youtube' | 'influencer' | 'sms' | 'other';
  spendBDT: number;
  startDate: string;
  endDate?: string;
  targetUrl?: string;
  productId?: string;
  productName?: string;
  utmCampaign?: string;
  notes?: string;
  status: 'active' | 'completed' | 'paused';
  createdAt?: string;
}

export interface SavedUTMLink {
  id: string;
  name: string;
  fullUrl: string;
  platform: string;
  productOrPage: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent?: string;
  utmTerm?: string;
  createdAt: string;
  clicksCount?: number;
}

export interface AdvertiserSettings {
  meta?: MetaPixelSettings;
  tiktok?: TikTokAdsSettings;
  google?: GoogleAdsSettings;
  customScripts?: CustomScriptsSettings;
  adSpends?: CampaignAdSpend[];
  savedUTMs?: SavedUTMLink[];
}

export interface SEOSettings {
  metaTitle?: string;
  metaDescription?: string;
  metaKeywords?: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogType?: string;
  ogUrl?: string;
  ogSiteName?: string;
  ogLocale?: string;
  ogImageAlt?: string;
  twitterCard?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
  googleSiteVerification?: string;
  robotsIndex?: boolean;
  robotsFollow?: boolean;
  robotsTxtContent?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type NavBadgeType = 'none' | 'new' | 'hot';
export type NavDestinationType = 'page' | 'home' | 'shop' | 'category' | 'product' | 'tag' | 'custom';

export interface NavItem {
  id: string;
  label: string;
  banglaLabel?: string;
  targetView?: string; // 'home', 'shop', 'category:<name>', 'product:<id>', 'tag:<name>', 'custom:<url>', etc.
  priority?: number;
  order?: number;
  isHot?: boolean;
  badgeType?: NavBadgeType;
  badgeText?: string;
  badgeColor?: string;
  badge?: NavBadgeType | string;
  destinationType?: NavDestinationType;
  link?: string;
  category?: string;
  productId?: string;
  tag?: string;
  customUrl?: string;
  view?: string;
  enabled: boolean;
}

export type PromoGridLayoutType = 'classic_1_2' | 'three_equal' | 'two_equal';

export type PromoCardDestinationType =
  | 'home'
  | 'shop'
  | 'category'
  | 'product'
  | 'custom'
  | 'none';

export interface PromoBannerItem {
  id: string;
  badge?: string;
  badgeIcon?: 'zap' | 'sparkles' | 'flame' | 'tag' | 'gift' | 'star' | 'shield' | 'check' | 'none' | string;
  badgeColor?: 'sky' | 'rose' | 'amber' | 'emerald' | 'purple' | 'blue' | 'indigo' | string;
  title: string;
  highlightText?: string;
  discountLine?: string;
  subtitle?: string;
  description?: string;

  // Media & Background Image
  backgroundImage?: string;
  mobileBackgroundImage?: string;
  focalPoint?: { x: number; y: number };
  gradientTheme?: string;
  overlayOpacity?: number; // 0-100%
  customBgColor?: string;
  customTextColor?: string;

  // Visibility, Schedule & Device Targeting
  enabled?: boolean; // Overall active/deactivate
  scheduleStartAt?: string;
  scheduleEndAt?: string;
  showOnDesktop?: boolean; // Show on Desktop
  showOnMobile?: boolean; // Show on Mobile

  // Click Destination & Legacy Action Button
  destinationType?: PromoCardDestinationType;
  destinationValue?: string;
  destinationLabel?: string;
  buttonText?: string;
  buttonLink?: string;
  buttonVariant?: 'primary' | 'secondary' | 'dark' | 'whatsapp' | 'emerald' | 'amber' | 'outline';

  // Toggle internal elements
  showBadge?: boolean;
  showButton?: boolean;
  showSubtitle?: boolean;
}

export interface PromoGridPlacementSettings {
  // Homepage
  showOnHomepage?: boolean;
  homepagePosition?: 'after_category_nav' | 'after_popular_products' | 'bottom_before_footer' | string;

  // Shop / All Products Page
  showOnShopPage?: boolean;
  shopPosition?: 'top_above_filters' | 'between_categories_and_products' | 'middle_products' | 'bottom_below_products' | string;

  // Specific / All Category Pages (e.g. Electronics & Gadgets, Fashion, etc.)
  showOnCategoryPages?: boolean;
  categoryFilterMode?: 'all' | 'specific';
  selectedCategoryNames?: string[];
  categoryPosition?: 'top_above_products' | 'middle_products' | 'bottom_below_products' | string;

  // Flash Sale / Deals
  showOnFlashSalePage?: boolean;
  flashSalePosition?: 'top_below_countdown' | 'middle_deals' | 'bottom_below_deals' | string;

  // Other Tag Collection Pages (Trending, New Arrivals, etc.)
  showOnTagPages?: boolean;
  tagFilterMode?: 'all' | 'specific';
  selectedTags?: string[];
  tagPosition?: 'top_above_products' | 'middle_products' | 'bottom_below_products' | string;
}

export interface PromoGridSettings {
  enabled?: boolean;
  layout?: PromoGridLayoutType;
  showOnDesktop?: boolean;
  showOnMobile?: boolean;
  sectionTitle?: string;
  banners?: PromoBannerItem[];
  placements?: PromoGridPlacementSettings;
  updatedAt?: string;
}

export interface HomeTabCustomLabels {
  sectionTitle?: string;
  sectionSubtitle?: string;
  all?: string;
  popular?: string;
  trending?: string;
  bestsellers?: string;
  bestSales?: string;
  hotDeals?: string;
  electronics?: string;
  fashion?: string;
  home?: string;
  hiddenTabs?: string[];
}

export type ProductSectionSourceType =
  | 'auto_popular'
  | 'auto_trending'
  | 'auto_best_sales'
  | 'auto_hot_deals'
  | 'category'
  | 'tag'
  | 'manual';

export interface HomeProductTabSection {
  id: string;
  sliderGroup: 'section1' | 'section2';
  nameBn: string;
  enabled: boolean;
  sourceType: ProductSectionSourceType;
  sourceValue?: string;
  categoryName?: string;
  tagName?: string;
  productIds?: string[];
  limit?: number;
  legacyTabKey?: string;
}

export type FooterPaymentMethodId =
  | 'bkash'
  | 'nagad'
  | 'rocket'
  | 'upay'
  | 'cod'
  | 'payverify';

export type FooterPaymentLogosMap = Partial<Record<FooterPaymentMethodId, string>>;

export interface HomeSliderSectionConfig {
  enabled?: boolean;
  title?: string;
  titleBn?: string;
  titleEn?: string;
  tabLabels?: Record<string, string>;
  hiddenTabs?: string[];
  tabSections?: HomeProductTabSection[];
}

export interface HomeSliderSectionsSettings {
  section1?: HomeSliderSectionConfig;
  section2?: HomeSliderSectionConfig;
  showRecentlyViewedOnHome?: boolean;
}

export type InvoicePrintTemplate = 'classic' | 'brand' | 'minimal';

export type OrderPrintDocumentType =
  | 'invoice'
  | 'order_receipt'
  | 'half_invoice'
  | 'packing_slip'
  | 'shipping_label'
  | 'thermal_receipt'
  | 'handover_manifest';

export interface StoreDayHours {
  day: 'saturday' | 'sunday' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday';
  labelBn: string;
  labelEn: string;
  isOpen: boolean;
  openTime: string; // HH:mm
  closeTime: string; // HH:mm
}

export interface WebsiteSettings {
  id?: string;
  siteName: string;
  siteNameBn?: string;
  siteNameEn?: string;
  tagline?: string;
  bengaliTagline?: string;
  phone?: string;
  primaryPhoneLabel?: 'call' | 'whatsapp';
  secondaryPhone?: string;
  secondaryPhoneLabel?: 'call' | 'whatsapp';
  email?: string;
  address?: string;
  insideDhakaDeliveryCharge?: number;
  outsideDhakaDeliveryCharge?: number;
  insideDhakaDeliveryFee?: number;
  outsideDhakaDeliveryFee?: number;
  deliveryInsideDhaka?: number;
  deliveryOutsideDhaka?: number;
  announcementBarText?: string;
  announcementBarEnabled?: boolean;
  announcementBarStyle?: 'normal' | 'urgent';
  announcementBarBgColor?: string;
  announcementStartAt?: string;
  announcementEndAt?: string;
  showHeaderTrustStrip?: boolean;
  headerTrustStripText?: string;
  showHeaderOpenStatusPill?: boolean;
  showTrustBadgesStrip?: boolean;
  productThumbnailPosition?: 'bottom' | 'left';
  productLoadingStyle?: 'fade_lazy' | 'fade_only' | 'infinite_scroll' | 'none';
  brandColors?: BrandColorSettings;
  freeDeliveryThreshold?: number;
  bkashNumber?: string;
  nagadNumber?: string;
  rocketNumber?: string;
  emailNotificationsEnabled?: boolean;
  heroBanners?: HeroBannerItem[];
  heroFeatures?: HeroFeatureTag[];
  heroSideBanner?: HeroSideBannerSettings;
  codBannerImage?: string;
  flashSaleBanner?: FlashSaleBannerSettings;
  promoGrid?: PromoGridSettings;
  promoBanners?: PromoBannerItem[];
  privacyPolicy?: string;
  termsOfService?: string;
  refundPolicy?: string;
  faqs?: FAQItem[];
  customLogo?: string;
  customDarkLogo?: string;
  faviconUrl?: string;
  shareImageUrl?: string;
  weeklyHours?: StoreDayHours[];
  footerAboutLine?: string;
  footerShowBkash?: boolean;
  footerShowNagad?: boolean;
  footerShowRocket?: boolean;
  footerShowUpay?: boolean;
  footerShowCod?: boolean;
  footerShowPayVerify?: boolean;
  footerPaymentLogos?: FooterPaymentLogosMap;
  storeDesignV2Migrated?: boolean;
  tradeLicenceNumber?: string;
  showQrContactCard?: boolean;
  storeProfileUpdatedAt?: string;
  storeProfilePreviousSnapshot?: Record<string, any>;
  seoSettings?: SEOSettings;
  navigationItems?: NavItem[];
  headerStyle?: HeaderStyle;
  homeTabs?: HomeTabCustomLabels;
  homeSliderSections?: HomeSliderSectionsSettings;
  printTemplate?: InvoicePrintTemplate;
  categoryDisplayStyle?: CategoryDisplayStyle;
  heroTransition?: 'fade' | 'slide' | 'zoom';
  heroRotationSeconds?: number;
  heroShowDots?: boolean;
  [key: string]: any;
}

export type HeaderStyle = 'classic' | 'fimon';

export interface HeroBannerButton {
  id: string;
  text: string;
  link?: string; // e.g. 'shop', 'category:electronics', 'view:checkout', 'whatsapp'
  variant?: 'primary' | 'secondary' | 'dark' | 'whatsapp' | 'emerald' | 'outline';
}

export interface HeroBannerBadge {
  id: string;
  text: string;
  icon?: string; // e.g. 'sparkles', 'shield', 'truck', 'star', 'tag', 'zap', 'check'
  color?: string; // e.g. 'sky', 'emerald', 'amber', 'rose', 'purple'
}

export type HeroSlideType = 'image_only' | 'text_over_image' | 'text_beside_image';

export type HeroTextPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center-center'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface HeroBannerItem {
  id: string;
  badge: string; // legacy fallback badge / optional short chip text
  badges?: HeroBannerBadge[]; // per-slide custom badges array
  title: string;
  subtitle: string;
  description?: string;
  bengali?: string;
  buttonText: string; // primary button text (optional; if empty, no button shown)
  buttonLink?: string; // unified destination target ('home', 'shop', 'category:<name>', 'product:<id>', 'tag:<name>', 'custom:<url>')
  buttons?: HeroBannerButton[]; // per-slide custom action buttons array
  theme?: string;
  image: string; // Desktop View Image (recommended 1600x700)
  mobileImage?: string; // Mobile View Image (recommended 900x1200)
  altText?: string; // Optional image alt text for accessibility & SEO
  cropZoom?: number; // Optional desktop crop zoom (1.0 - 1.8)
  mobileCropZoom?: number; // Optional mobile crop zoom (1.0 - 1.8)
  mediaType?: 'image' | 'video' | 'youtube'; // Type of background media
  videoUrl?: string; // Direct video file Data URL or MP4/WebM URL
  youtubeUrl?: string; // YouTube video link or ID
  soundEnabled?: boolean; // Admin choice to enable video sound/audio
  videoDurationSeconds?: number; // Custom duration in seconds for video slides before advancing
  overlayOpacity?: number; // 0 to 100 overlay darkness percentage
  contentAlignment?: 'left' | 'center' | 'right'; // Slide text & button alignment (left, center, right)

  // Prompt A (v5) Hero Slides Rebuild fields (100% backwards-compatible)
  enabled?: boolean; // Active switch (default true for existing slides)
  order?: number; // Explicit 1-based or 0-based order
  slideType?: HeroSlideType; // 'image_only' | 'text_over_image' | 'text_beside_image'
  focalPoint?: { x: number; y: number }; // 0-100 percentage coordinates for mobile focal crop
  textPosition?: HeroTextPosition; // 3x3 placement pad for 'text_over_image'
  panelSide?: 'left' | 'right'; // For 'text_beside_image'
  panelColor?: string; // Hex color for 'text_beside_image' panel (e.g. '#FAF6F0', '#0E6B5C')
  sampledPanelColor?: string; // Auto-sampled dominant harmony color from image (U6)
  textColorMode?: 'light' | 'dark'; // U1: 'light' (সাদা) or 'dark' (গাঢ়)
  customTextColor?: string; // Optional custom hex text color override per slide
  buttonStyle?: 'filled' | 'outline' | 'link'; // U2: 'filled' (ভরা), 'outline' (আউটলাইন), 'link' (সাধারণ লিংক)
  durationSeconds?: number; // Per-slide rotation duration in seconds (default 5)
  startDate?: string; // Optional ISO/datetime-local start schedule
  endDate?: string; // Optional ISO/datetime-local end schedule
  kenBurns?: boolean; // U4: subtle slow zoom effect (default false)
  viewsCount?: number; // U7: honest storefront slide view counter (starts at 0 from rebuild)
  clicksCount?: number; // U7: honest storefront button click counter (starts at 0 from rebuild)
  compressionInfo?: {
    desktop?: { beforeKb: number; afterKb: number; width: number; height: number };
    mobile?: { beforeKb: number; afterKb: number; width: number; height: number };
  };
}

export type HeroBannerSlide = HeroBannerItem;

export const DEFAULT_HERO_BANNERS: HeroBannerItem[] = [
  {
    id: 'slide-1',
    badge: 'Welcome to KenaX BD',
    title: 'Smart Shopping',
    subtitle: 'Better Living',
    description: 'Your Need, Our Promise. Genuine Products Delivered Nationwide.',
    bengali: 'দেশজুড়ে দ্রুততম ডেলিভারি ও অরিজিনাল কোয়ালিটি নিশ্চয়তা।',
    buttonText: 'Shop Now',
    theme: 'from-blue-900 via-sky-900 to-slate-950',
    image: '',
    mobileImage: '',
    mediaType: 'image',
    badges: [
      { id: 'b-1', text: '🔥 Hot Deals', icon: 'flame', color: 'rose' },
      { id: 'b-2', text: '🚚 Nationwide Delivery', icon: 'truck', color: 'sky' },
    ],
    buttons: [
      { id: 'btn-1', text: 'Shop Deals', link: 'shop', variant: 'primary' },
      { id: 'btn-2', text: 'Trending', link: 'trending', variant: 'secondary' },
    ],
  },
  {
    id: 'slide-2',
    badge: 'Curated Collection',
    title: 'Everyday Fashion & Home',
    subtitle: 'Quality Essentials',
    description: 'Handpicked apparel and home essentials delivered nationwide with Cash on Delivery.',
    bengali: 'ফ্যাশন ও হোম এসেনশিয়ালস দেশজুড়ে দ্রুত ক্যাশ অন ডেলিভারিতে।',
    buttonText: 'Explore Collection',
    theme: 'from-indigo-900 via-slate-900 to-sky-950',
    image: '',
    mobileImage: '',
    mediaType: 'image',
    badges: [
      { id: 'b-3', text: '✨ Fresh Arrivals', icon: 'zap', color: 'amber' },
      { id: 'b-4', text: '⭐ Quality Checked', icon: 'shield', color: 'emerald' },
    ],
    buttons: [
      { id: 'btn-3', text: 'Explore Collection', link: 'shop', variant: 'primary' },
      { id: 'btn-4', text: 'New Arrivals', link: 'new-arrivals', variant: 'secondary' },
    ],
  },
];

export type MidPromoLayoutType =
  | 'text_over_image'
  | 'image_beside'
  | 'text_only'
  | 'image_only';

export type MidPromoTextPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center-center'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export type MidPromoTextAlign = 'left' | 'center' | 'right';

export type MidPromoDestinationType =
  | 'home'
  | 'shop'
  | 'category'
  | 'product'
  | 'custom'
  | 'none';

export type MidPromoDeviceTarget = 'all' | 'desktop' | 'mobile';

export interface FlashSaleBannerSettings {
  badge: string;
  discount?: string;
  discountTag?: string;
  title: string;
  subtitle: string;
  buttonText: string;
  buttonLink?: string;
  image?: string;
  mobileImage?: string;
  enabled?: boolean;
  // Rebuilt Mid Promo Banner fields (single shared object)
  layout?: MidPromoLayoutType;
  overlayOpacity?: number; // 0-100
  textPosition?: MidPromoTextPosition;
  textAlign?: MidPromoTextAlign;
  panelSide?: 'image_left' | 'image_right';
  panelTheme?: 'warm_ivory' | 'deep_teal';
  bgPreset?: 'deep_teal' | 'marigold' | 'warm_ivory' | 'custom';
  customBgColor?: string;
  customTextColor?: string;
  textColorPreset?: 'white' | 'dark';
  focalPoint?: { x: number; y: number }; // 0-100 percentages
  couponCode?: string;
  destinationType?: MidPromoDestinationType;
  destinationValue?: string;
  destinationLabel?: string;
  countdownEnabled?: boolean;
  countdownEndAt?: string;
  scheduleStartAt?: string;
  scheduleEndAt?: string;
  deviceTarget?: MidPromoDeviceTarget;
  updatedAt?: string;
}

export interface FAQItem {
  id: string;
  question: string;
  answer: string;
  category?: string;
}

export interface HeroFeatureTag {
  id: string;
  text: string;
  icon?: 'shield' | 'card' | 'check' | 'truck' | 'star' | string;
  enabled: boolean;
  subtitle?: string;
}

export interface HeroSideBannerSettings {
  enabled: boolean;
  tagText?: string;
  title: string;
  description?: string;
  footerText?: string;
  buttonText?: string;
  buttonLink?: string;
  buttonVariant?: 'primary' | 'secondary' | 'dark' | 'emerald' | 'outline' | 'whatsapp';
  showButton?: boolean;
  bgType?: 'gradient' | 'color' | 'image';
  bgColor?: string;
  bgImage?: string;
}

export const DEFAULT_HERO_SIDE_BANNER: HeroSideBannerSettings = {
  enabled: true,
  tagText: 'Nationwide Delivery',
  title: 'Cash on Delivery Nationwide',
  description: 'Order directly to your doorstep, inspect your package, and pay safely upon delivery anywhere in Bangladesh.',
  footerText: '100% Guaranteed',
  buttonText: 'Order Now',
  buttonLink: 'shop',
  buttonVariant: 'secondary',
  showButton: true,
  bgType: 'gradient',
  bgColor: 'from-sky-700 via-blue-800 to-slate-900',
  bgImage: '',
};

export type MaintenanceOperatingMode = 'full' | 'order_only';

export interface MaintenanceModeSettings {
  enabled: boolean;
  /** (ক) 'full' = পূর্ণ বন্ধ (whole storefront shows maintenance page); (খ) 'order_only' = শুধু অর্ডার বন্ধ (customers browse, checkout blocked with notice) */
  mode?: MaintenanceOperatingMode;
  title?: string;
  message?: string;
  bengaliMessage?: string;
  /** Whether the title/message is the initial polite Bangla suggestion (marked as a suggestion, never forced) */
  isSuggestedText?: boolean;
  /** Optional "আশা করা যায় ফিরবে" ISO date-time string for live countdown */
  expectedReturnAt?: string;
  /** Legacy estimated end time text (migrated gracefully) */
  estimatedEndTime?: string;
  /** Optional scheduled start ISO date-time — maintenance turns ON automatically at this time */
  scheduleStart?: string;
  /** Optional scheduled end ISO date-time — maintenance turns OFF automatically at this time (also used by AA2 one-tap duration chips) */
  scheduleEnd?: string;
  /** Stored record of when maintenance was turned ON (never invented) */
  activatedAt?: string;
  /** Stored record of who turned maintenance ON (never invented) */
  activatedBy?: string;
  /** AA6: Live visit counter while current maintenance session is ON */
  currentSessionVisitCount?: number;
  /** AA6: Stored visit count from the last completed maintenance session ("গতবার M জন এসে এই পেজ দেখেছেন") */
  lastSessionVisitCount?: number;
  /** Legacy contact fields (ignored for rendering — customer page strictly uses Store Profile phone + WhatsApp) */
  contactPhone?: string;
  contactWhatsApp?: string;
  contactEmail?: string;
  allowStaffBypass?: boolean;
}

export interface StorePolicy {
  id: string;
  slug: string; // e.g. 'return', 'exchange', 'privacy', 'terms', 'refund'
  title: string;
  titleBn?: string;
  content: string;
  active: boolean;
  /** Published or draft status (synced with `active`: published === active:true, draft === active:false) */
  status?: 'published' | 'draft';
  /** Whether to show this policy link in the storefront footer (defaults to true) */
  showInFooter?: boolean;
  /** Z1: Admin-only internal note ("কেন এই পলিসি / কার জন্য") — never shown on the storefront */
  internalNote?: string;
  /** Z3: Staff/admin name or email who last saved this policy */
  lastEditedBy?: string;
  badgeText?: string;
  iconName?: string;
  order: number;
  updatedAt?: string;
}

export interface BrandColorSettings {
  primary?: string;
  accent?: string;
  headerBg?: string;
  footerBg?: string;
  presetId?: string;
}

export interface SiteSettings {
  id?: string;
  siteName: string;
  siteNameBn?: string;
  siteNameEn?: string;
  tagline?: string;
  insideDhakaDeliveryFee: number;
  outsideDhakaDeliveryFee: number;
  insideDhakaDeliveryCharge?: number;
  outsideDhakaDeliveryCharge?: number;
  emailNotificationsEnabled?: boolean;
  announcementBarText: string;
  announcementBarEnabled?: boolean;
  announcementBarStyle?: 'normal' | 'urgent';
  announcementBarBgColor?: string;
  announcementStartAt?: string;
  announcementEndAt?: string;
  showHeaderTrustStrip?: boolean;
  showHeaderOpenStatusPill?: boolean;
  showTrustBadgesStrip?: boolean;
  productThumbnailPosition?: 'bottom' | 'left';
  productLoadingStyle?: 'fade_lazy' | 'fade_only' | 'infinite_scroll' | 'none';
  phone?: string;
  primaryPhoneLabel?: 'call' | 'whatsapp';
  secondaryPhone?: string;
  secondaryPhoneLabel?: 'call' | 'whatsapp';
  email?: string;
  address?: string;
  bengaliTagline?: string;
  deliveryInsideDhaka?: number;
  deliveryOutsideDhaka?: number;
  freeDeliveryThreshold?: number;
  bkashNumber?: string;
  nagadNumber?: string;
  rocketNumber?: string;
  enableBkash?: boolean;
  enableNagad?: boolean;
  enableRocket?: boolean;
  enableCOD?: boolean;
  autoConfirmOrders?: boolean;
  paymentGateways?: PaymentGatewayConfig[];
  paymentGatewaysUpdatedAt?: string;
  enableCod?: boolean;
  enableFullPayment?: boolean;
  enableDeliveryOnlyPayment?: boolean;
  paymentInstructionsNotice?: string;
  customLogo?: string;
  customDarkLogo?: string;
  faviconUrl?: string;
  shareImageUrl?: string;
  weeklyHours?: StoreDayHours[];
  footerAboutLine?: string;
  footerShowBkash?: boolean;
  footerShowNagad?: boolean;
  footerShowRocket?: boolean;
  footerShowUpay?: boolean;
  footerShowCod?: boolean;
  footerShowPayVerify?: boolean;
  footerPaymentLogos?: FooterPaymentLogosMap;
  storeDesignV2Migrated?: boolean;
  tradeLicenceNumber?: string;
  showQrContactCard?: boolean;
  storeProfileUpdatedAt?: string;
  storeProfilePreviousSnapshot?: Record<string, any>;
  heroBanners?: HeroBannerItem[];
  heroTransition?: 'fade' | 'slide' | 'zoom';
  heroRotationSeconds?: number;
  heroFeatures?: HeroFeatureTag[];
  heroSideBanner?: HeroSideBannerSettings;
  codBannerImage?: string;
  flashSaleBanner?: FlashSaleBannerSettings;
  privacyPolicy?: string;
  termsOfService?: string;
  refundPolicy?: string;
  returnPolicy?: string;
  exchangePolicy?: string;
  storePolicies?: StorePolicy[];
  faqs?: FAQItem[];
  metaTitle?: string;
  metaDescription?: string;
  metaKeywords?: string;
  seoSettings?: any;
  lowStockThreshold?: number;
  maintenanceMode?: MaintenanceModeSettings;
  // Contact Center & Footer Information Fields (Editable & Deletable by Admin)
  experienceCenterTitle?: string;
  experienceCenterAddress?: string;
  helplines?: string[];
  officialEmails?: string[];
  supportHours?: string;
  nationwideDeliveryText?: string;
  emailFooterHotline?: string;
  emailFooterEmail?: string;
  emailFooterAddress?: string;
  emailFooterTrustText?: string;
  messengerLink?: string;
  whatsappNumber?: string;
  telegramBotUsername?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  youtubeUrl?: string;
  tiktokUrl?: string;
  footerNote?: string;
  copyrightText?: string;
  ourStory?: string;
  aboutTrustLines?: {
    authentic?: string;
    cod?: string;
    nationwide?: string;
    returnExchange?: string;
  };
  // KenaX AI Bot & Channel Numbers Configuration
  aiBotEnabled?: boolean;
  aiBotName?: string;
  aiBotWelcomeMessage?: string;
  aiBotPrompt?: string;
  aiBotAllowOrdering?: boolean;
  aiBotShowExactStock?: boolean;
  aiBotWorkingHours?: ChatBotWorkingHoursConfig;
  aiBotFallbackMessage?: string;
  aiBotOrderFlow?: ChatBotOrderFlowConfig;
  aiBotActiveBrainId?: string;
  aiBotProfiles?: Record<string, ChatBotProfileConfig>;
  engineEnabled?: EngineEnabledMap;
  customAiEngines?: CustomAiEngineConfig[];
  aiChannelRouting?: AiChannelRoutingConfig;
  replyKeyPool?: ReplyKeyPoolEntry[];
  messengerButtons?: MessengerButtonsConfig;
  staffSavedButtonSets?: SavedStaffButtonSet[];
  autoButtonRules?: Partial<Record<AutoButtonRuleCategory, AutoButtonRuleConfig>>;
  aiBotAutoHandover?: ChatBotAutoHandoverConfig;
  aiBotTone?: ChatBotToneConfig;
  aiBotCommentRules?: ChatBotCommentRule[];
  aiBotNegotiation?: ChatBotNegotiationConfig;
  aiBotConversationRules?: ChatBotHumanConversationConfig;
  aiBotPromptLastSavedAt?: string;
  aiAssistantSettings?: AiAssistantSetupConfig;
  chatWidgetAppearance?: ChatWidgetAppearanceConfig;
  chatHandoffSettings?: ChatHandoffConfig;
  telegramStaffAlerts?: TelegramStaffAlertsConfig;
  officialWhatsAppAgentNumber?: string;
  whatsappSuperAdminNumber?: string;
  chatBotRules?: ChatBotRule[];
  chatBotQuickReplies?: ChatBotQuickReply[];
  chatBotQuickRepliesInitialized?: boolean;
  homeTabs?: HomeTabCustomLabels;
  homeSliderSections?: HomeSliderSectionsSettings;
  homepageSections?: any[];
  midPromoBanners?: any[];
  heroSectionEnabled?: boolean;
  storePageBuilder?: any;
  printTemplate?: InvoicePrintTemplate;
  advertiserSettings?: AdvertiserSettings;
  // Courier Fraud & Integration Settings
  steadfastApiKey?: string;
  steadfastSecretKey?: string;
  steadfastWebhookEnabled?: boolean;
  steadfastWebhookSecret?: string;
  autoUpdateOrderStatusFromWebhook?: boolean;
  pathaoApiKey?: string;
  pathaoSecretKey?: string;
  pathaoStoreId?: string;
  fraudAlertThresholdPercent?: number; // e.g. 70 (if success rate < 70%, trigger high risk alert)
  autoFraudCheckOnOrder?: boolean;
  advanceDeliveryFeeAmount?: number;
  courierCredentials?: CourierCredentialsSettings;
  deliveryZones?: DeliveryZoneItem[];
  orderSecuritySettings?: OrderSecuritySettings;
  offerPopup?: OfferPopupSettings;
  categoryDisplayStyle?: CategoryDisplayStyle;
  hideEmptyCategoriesInStorefront?: boolean;
  categoryAutoMoveEnabled?: boolean;
  categoryAutoMoveDurationSec?: number;
  activeStorefrontTemplateId?: StorefrontTemplateId;
  storefrontTemplateSettings?: StorefrontTemplatesMap;
  [key: string]: any;
}

export type StorefrontTemplateId = 'current' | 'softvally';

export type StorefrontTemplateStatus = 'available' | 'coming_soon';

export type StorefrontTemplateHomeSectionId =
  | 'categories'
  | 'trending'
  | 'promo_strip'
  | 'arrivals'
  | 'reviews'
  | 'newsletter';

export interface StorefrontTemplateHomeSectionConfig {
  id: StorefrontTemplateHomeSectionId;
  enabled: boolean;
}

export interface StorefrontTemplateAnnouncementConfig {
  enabled: boolean;
  text: string;
  bgColor: string;
}

export interface StorefrontTemplateHeroOptions {
  autoplay: boolean;
  showDots: boolean;
  selectedBannerIds?: string[];
  bannerOrder?: string[];
}

export interface StorefrontTemplateProductCardOptions {
  showDiscountBadge: boolean;
  showWishlistHeart: boolean;
  showBuyNowButton: boolean;
}

export interface StorefrontTemplateWidgetOptions {
  showMobileBottomNav: boolean;
  showChatButton: boolean;
}

export interface StorefrontTemplateColors {
  primary: string;
  accent: string;
  background?: string;
  headerBg: string;
  footerBg: string;
}

export interface StorefrontTemplateBannerSnapshot {
  heroBanners: HeroBannerItem[];
  flashSaleBanner?: FlashSaleBannerSettings;
  promoGridEnabled?: boolean;
}

export interface StorefrontTemplateConfig {
  templateId: StorefrontTemplateId;
  colors: StorefrontTemplateColors;
  announcement?: StorefrontTemplateAnnouncementConfig;
  heroOptions?: StorefrontTemplateHeroOptions;
  homeSections?: StorefrontTemplateHomeSectionConfig[];
  productCard?: StorefrontTemplateProductCardOptions;
  widgets?: StorefrontTemplateWidgetOptions;
  banner: StorefrontTemplateBannerSnapshot;
  sectionOrder: string[];
  updatedAt?: string;
}

export type StorefrontTemplatesMap = Partial<Record<StorefrontTemplateId, StorefrontTemplateConfig>>;

export interface OrderSecuritySettings {
  mobileNumberVerification: boolean;
  locationFieldsRequired: boolean;
  vpnProtection: boolean;
  orderConfirmationSms: boolean;
  duplicateOrderBlock: boolean;
  duplicateOrderBlockMinutes: number;
  courierProtection: boolean;
  courierSuccessRatioThreshold: number;
  advanceDeliveryFeeForHighRisk?: boolean;
  advanceDeliveryFeeAmount?: number;
  blockFakeMobileNumbers?: boolean;
  minOrderAmount?: number;
  maxOrderQuantity?: number;
  autoConfirmVerifiedOrders?: boolean;
  codMaxLimit?: number;
  codExtraCharge?: number;
  autoCancelUnconfirmedHours?: number;
  orderNumberPrefix?: string;
  invoiceFooterText?: string;
  stockBehaviorMode?: 'on_delivery' | 'on_placement' | 'manual';
  newOrderSoundEnabled?: boolean;
  lastSavedAt?: string;
}

export const DEFAULT_ORDER_SECURITY_SETTINGS: OrderSecuritySettings = {
  mobileNumberVerification: false,
  locationFieldsRequired: true,
  vpnProtection: false,
  orderConfirmationSms: true,
  duplicateOrderBlock: true,
  duplicateOrderBlockMinutes: 15,
  courierProtection: true,
  courierSuccessRatioThreshold: 70,
  advanceDeliveryFeeForHighRisk: false,
  advanceDeliveryFeeAmount: 120,
  blockFakeMobileNumbers: true,
  minOrderAmount: 0,
  maxOrderQuantity: 10,
  autoConfirmVerifiedOrders: false,
  codMaxLimit: 0,
  codExtraCharge: 0,
  autoCancelUnconfirmedHours: 0,
  orderNumberPrefix: 'KB',
  invoiceFooterText: '',
  stockBehaviorMode: 'on_delivery',
  newOrderSoundEnabled: true,
};

export interface DeliveryZoneItem {
  id: string;
  name: string;
  charge: number;
  deliveryTime: string;
  isDefault?: boolean;
}

export interface CustomCourierConfig {
  id: string;
  name: string;
  apiBaseUrl?: string;
  apiKey?: string;
  secretKey?: string;
  webhookUrl?: string;
  webhookSecret?: string;
  trackingUrlPattern?: string;
  enabled?: boolean;
}

export interface CourierCredentialsSettings {
  // SteadFast
  steadfastUrl?: string;
  steadfastBaseUrl?: string;
  steadfastApiKey?: string;
  steadfastSecretKey?: string;
  steadfastWebhookToken?: string;
  steadfastWebhookSecret?: string;
  steadfastEnabled?: boolean;

  // Pathao
  pathaoUrl?: string;
  pathaoBaseUrl?: string;
  pathaoClientId?: string;
  pathaoClientSecret?: string;
  pathaoUsername?: string;
  pathaoPassword?: string;
  pathaoStoreId?: string;
  pathaoWebhookSecret?: string;
  pathaoWebhookCallbackSecret?: string;
  pathaoEnabled?: boolean;

  // Redx
  redxUrl?: string;
  redxBaseUrl?: string;
  redxAccessToken?: string;
  redxApiToken?: string;
  redxStoreId?: string;
  redxEnabled?: boolean;

  // Carrybee
  carrybeeUrl?: string;
  carrybeeBaseUrl?: string;
  carrybeeApiKey?: string;
  carrybeeClientId?: string;
  carrybeeClientSecret?: string;
  carrybeeClientContext?: string;
  carrybeeStoreId?: string;
  carrybeeEnabled?: boolean;

  // Masked Hub presence flags (zero raw secrets exposed to client)
  hasSteadfastKeys?: boolean;
  hasPathaoKeys?: boolean;
  hasRedxToken?: boolean;
  hasCarrybeeKeys?: boolean;

  // Custom Couriers & Shared Setup/Verification State
  customCourierNames?: string[];
  customCouriers?: CustomCourierConfig[];
  verifications?: Record<
    string,
    {
      status: 'untested' | 'success' | 'failed';
      checkedAt?: string;
      message?: string;
      httpStatus?: number;
    }
  >;
  zoneDefaultCouriers?: Record<string, string>;
  subDhakaAreas?: string[];
  khataData?: any;
}

export type OfferHighlightType =
  | 'coupon'
  | 'countdown'
  | 'discount_badge'
  | 'free_delivery'
  | 'hotline'
  | 'custom_text'
  | 'none';

export interface OfferSlideItem {
  id: string;
  enabled: boolean;
  badgeText?: string;
  badgeTextEn?: string;
  title: string;
  titleEn?: string;
  subtitle: string;
  subtitleEn?: string;
  imageUrl?: string;
  // Flexible Highlight Feature
  highlightType: OfferHighlightType;
  couponCode?: string;
  couponDiscountText?: string;
  couponDiscountTextEn?: string;
  countdownHours?: number;
  customHighlightTitle?: string;
  customHighlightTitleEn?: string;
  customHighlightSubtitle?: string;
  customHighlightSubtitleEn?: string;
  hotlineNumber?: string;
  // Schedule (optional start/end date-times)
  startDate?: string;
  endDate?: string;
  // Free Delivery Optional Terms
  freeDeliveryMinOrder?: number | '';
  freeDeliveryTerms?: string;
  // P3 Page Targeting
  pageTarget?: 'all' | 'home' | 'shop' | 'specific_product';
  // P5 Honest Aggregate View & Click Tracking (starting at 0 from rebuild onward)
  viewsCount?: number;
  clicksCount?: number;
  // CTA Action
  buttonText: string;
  buttonTextEn?: string;
  actionType: 'shop' | 'category' | 'product' | 'flash_sale' | 'custom_url' | 'whatsapp';
  actionTarget?: string;
}

export type OfferPopupTriggerType = 'delay' | 'scroll_50' | 'exit_intent';
export type OfferPopupFrequencyType = 'once_per_session' | 'once_per_day' | 'once_per_week' | 'always';

export interface OfferPopupSettings {
  enabled: boolean;
  delaySeconds: number; // e.g. 2, 2.5, 3, 5
  autoSlideInterval?: number; // e.g. 4.5 seconds
  showOncePerSession?: boolean;
  triggerType?: OfferPopupTriggerType; // P2: 'delay' (default), 'scroll_50', 'exit_intent'
  frequency?: OfferPopupFrequencyType; // 'once_per_session' | 'once_per_day' | 'once_per_week' | 'always'
  slides?: OfferSlideItem[];
  badgeText?: string;
  badgeTextEn?: string;
  title?: string;
  titleEn?: string;
  subtitle?: string;
  subtitleEn?: string;
  imageUrl?: string;
  mobileImageUrl?: string;
  couponCode?: string;
  couponDiscountText?: string;
  couponDiscountTextEn?: string;
  buttonText?: string;
  buttonTextEn?: string;
  actionType?: 'shop' | 'category' | 'product' | 'flash_sale' | 'custom_url' | 'whatsapp';
  actionTarget?: string;
  updatedAt?: string;
}

export const DEFAULT_OFFER_SLIDES: OfferSlideItem[] = [
  {
    id: 'slide_1_mega_sale',
    enabled: true,
    badgeText: '🔥 মেগা ফ্ল্যাশ সেল ও সুপার ডিসকাউন্ট',
    badgeTextEn: '🔥 MEGA FLASH SALE & SUPER DEALS',
    title: 'সীমিত সময়ের জন্য বিশেষ এক্সক্লুসিভ অফার!',
    titleEn: 'Limited-Time Exclusive Deal for You!',
    subtitle: 'আমাদের যেকোনো ট্রেন্ডি স্মার্ট গ্যাজেট ও অ্যাক্সেসরিজ অর্ডারে উপভোগ করুন আকর্ষণীয় ক্যাশব্যাক ও ফ্ল্যাট ডিসকাউন্ট।',
    subtitleEn: 'Enjoy massive instant discounts and verified Cash on Delivery across Bangladesh on all original gadgets.',
    imageUrl: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&auto=format&fit=crop&q=80',
    highlightType: 'coupon',
    couponCode: 'OFFER50',
    couponDiscountText: '৫০% পর্যন্ত ছাড়',
    couponDiscountTextEn: 'Up to 50% OFF',
    buttonText: '🛍️ এখনই অফারটি উপভোগ করুন',
    buttonTextEn: '🛍️ Claim Offer Now',
    actionType: 'shop',
    actionTarget: '',
  },
  {
    id: 'slide_2_flash_deal',
    enabled: true,
    badgeText: '⚡ ফ্ল্যাশ সেল কাউন্টডাউন',
    badgeTextEn: '⚡ FLASH SALE COUNTDOWN',
    title: 'আজকের ফ্ল্যাশ সেল অফার শেষ হতে আর কিছুক্ষণ!',
    titleEn: 'Today’s Flash Deals Ending Very Soon!',
    subtitle: 'স্টক সীমিত! আপনার পছন্দের স্মার্ট ওয়াচ ও হেডফোন লুফে নিন সেরা মূল্যে ক্যাশ অন ডেলিভারিতে।',
    subtitleEn: 'Grab top trending smartwatches and audio accessories at unbeatable prices before stock runs out.',
    imageUrl: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800&auto=format&fit=crop&q=80',
    highlightType: 'countdown',
    countdownHours: 12,
    customHighlightTitle: '⚡ অফার শেষ হতে বাকি:',
    customHighlightTitleEn: '⚡ Offer ends in:',
    buttonText: '⚡ ফ্ল্যাশ সেল পণ্যগুলো দেখুন',
    buttonTextEn: '⚡ View Flash Sale Items',
    actionType: 'flash_sale',
    actionTarget: '',
  },
  {
    id: 'slide_3_free_delivery',
    enabled: true,
    badgeText: '🚚 ফ্রি ডেলিভারি অফার',
    badgeTextEn: '🚚 FREE DELIVERY PROMO',
    title: 'সারাদেশে সম্পূর্ণ ফ্রি হোম ডেলিভারি অফার!',
    titleEn: 'Free Express Home Delivery Nationwide!',
    subtitle: 'যেকোনো প্রিমিয়াম গ্যাজেট ও গ্যাজেট এক্সেসরিজ অর্ডারে কোনো ডেলিভারি চার্জ লাগবে না।',
    subtitleEn: 'Zero shipping cost on all orders. Safe packaging and instant verified Cash on Delivery.',
    imageUrl: 'https://images.unsplash.com/photo-1546868871-7041f2a55e12?w=800&auto=format&fit=crop&q=80',
    highlightType: 'free_delivery',
    customHighlightTitle: '🎁 ফ্রি এক্সপ্রেস ডেলিভারি সারা বাংলাদেশ',
    customHighlightTitleEn: '🎁 Free Express Delivery Nationwide',
    customHighlightSubtitle: 'শর্তহীন ফ্রি হোম ডেলিভারি ও দ্রুত সার্ভিস',
    customHighlightSubtitleEn: 'No minimum order required today only',
    buttonText: '📦 ফ্রি ডেলিভারিতে অর্ডার করুন',
    buttonTextEn: '📦 Order with Free Delivery',
    actionType: 'shop',
    actionTarget: '',
  },
];

export const DEFAULT_OFFER_POPUP_SETTINGS: OfferPopupSettings = {
  enabled: true,
  delaySeconds: 2.5,
  autoSlideInterval: 4.5,
  showOncePerSession: true,
  slides: DEFAULT_OFFER_SLIDES,
  badgeText: '🔥 মেগা ফ্ল্যাশ সেল ও সুপার ডিসকাউন্ট',
  badgeTextEn: '🔥 MEGA FLASH SALE & SUPER DEALS',
  title: 'সীমিত সময়ের জন্য বিশেষ এক্সক্লুসিভ অফার!',
  titleEn: 'Limited-Time Exclusive Deal for You!',
  subtitle: 'আমাদের যেকোনো ট্রেন্ডি স্মার্ট গ্যাজেট ও অ্যাক্সেসরিজ অর্ডারে উপভোগ করুন আকর্ষণীয় ক্যাশব্যাক ও ফ্ল্যাট ডিসকাউন্ট।',
  subtitleEn: 'Enjoy massive instant discounts and verified Cash on Delivery across Bangladesh on all original gadgets.',
  imageUrl: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&auto=format&fit=crop&q=80',
  couponCode: 'OFFER50',
  couponDiscountText: '৫০% পর্যন্ত ছাড়',
  couponDiscountTextEn: 'Up to 50% OFF',
  buttonText: '🛍️ এখনই অফারটি উপভোগ করুন',
  buttonTextEn: '🛍️ Claim Offer Now',
  actionType: 'shop',
  actionTarget: '',
};

export interface CourierBreakdownItem {
  courier: string;
  totalOrders: number;
  deliveredOrders: number;
  returnedOrders?: number;
  cancelledOrders: number;
  successRate: number;
  cancelledRate: number;
}

export interface CourierFraudReport {
  phone: string;
  totalOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  returnedOrders?: number;
  successRate: number; // percentage (0 to 100)
  returnedRate?: number; // percentage (0 to 100)
  cancelledRate?: number; // percentage (0 to 100)
  riskLevel: 'safe' | 'moderate' | 'high_risk' | 'unknown';
  riskReason?: string;
  courierSource?: string;
  courierBreakdown?: CourierBreakdownItem[];
  checkedAt: string;
  checkFailed?: boolean;
  httpStatus?: number;
  rawDetails?: any;
}

export interface ChatBotRuleActionData {
  suggestedProductIds?: string[];
  couponCode?: string;
  targetUrl?: string;
  agentPhone?: string;
  telegramUsername?: string;
  prefilledOrderProductId?: string;
  quickButtons?: Array<{
    label: string;
    action: 'open_order' | 'suggest_products' | 'connect_whatsapp' | 'connect_telegram' | 'view_policy' | 'custom_url';
    payload?: string;
    icon?: string;
  }>;
}

export interface ChatBotRule {
  id: string;
  name: string;
  nameBn?: string;
  description?: string;
  enabled: boolean;
  priority: number; // Lower numbers have higher priority (1 is highest)
  matchType: 'contains_any' | 'contains_all' | 'exact' | 'regex' | 'intent';
  keywords: string[]; // List of trigger keywords/phrases
  actionType:
    | 'auto_reply'
    | 'suggest_products'
    | 'open_order_form'
    | 'connect_whatsapp'
    | 'connect_telegram'
    | 'apply_coupon'
    | 'view_policy'
    | 'quick_buttons';
  replyMessage: string;
  replyMessageBn?: string;
  actionData?: ChatBotRuleActionData;
  triggerCount?: number;
  lastTriggeredAt?: string;
  category?: 'Orders' | 'Delivery' | 'Payment' | 'Support' | 'Discount' | 'General' | string;
}

export interface ChatBotToneConfig {
  addressing: 'apni' | 'tumi';
  style: 'polite_humble' | 'friendly';
  length: 'short_clean' | 'detailed';
}

export type ChatBotCommentReplyType =
  | 'price'
  | 'order'
  | 'delivery'
  | 'complaint'
  | 'praise'
  | 'spam'
  | 'other';

export interface ChatBotCommentRule {
  id: string;
  commentType: ChatBotCommentReplyType;
  guidance: string;
  enabled: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type AiBrainProvider =
  | 'gemini_builtin'
  | 'gemini_api'
  | 'openai'
  | 'openai_compatible'
  | 'kenax'
  | 'gemini'
  | 'claude'
  | 'grok'
  | 'custom'
  | 'xadik_ai'
  | 'off';
export type AiBrainConnectionMethod = 'server_env' | 'api_key' | 'custom_endpoint' | 'widget' | 'none';

export type AiRotationEngineKey = 'xadik' | 'gemini' | 'builtin';

export interface EngineEnabledMap {
  xadik: boolean;
  gemini: boolean;
  builtin: boolean;
}

export type ReplyKeyPoolSlot =
  | 'gemini'
  | 'kenax_default'
  | 'replyPool1'
  | 'replyPool2'
  | 'replyPool3'
  | 'replyPool4'
  | 'replyPool5'
  | 'replyPool6'
  | 'replyPool7'
  | 'replyPool8'
  | 'replyPool9'
  | 'replyPool10';

export interface ReplyKeyPoolEntry {
  id: string;
  slot: ReplyKeyPoolSlot;
  label: string;
  enabled: boolean;
  model?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type AiCustomEngineProviderType =
  | 'gemini'
  | 'openai'
  | 'grok'
  | 'claude'
  | 'custom';

export interface CustomAiEngineConfig {
  id: string;
  name: string;
  providerType: AiCustomEngineProviderType;
  model?: string;
  customApiEndpoint?: string;
  enabled: boolean;
  hasKey?: boolean;
  maskedKey?: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type AiGlobalRoutingMode =
  | 'global'
  | 'per_channel_single'
  | 'per_channel_pool';

export type AiRoutingChannelKey =
  | 'storefront'
  | 'messenger'
  | 'comments'
  | 'whatsapp'
  | 'instagram';

export type AiChannelAssignmentMode = 'single' | 'pool';

export interface ChannelEngineAssignment {
  mode: AiChannelAssignmentMode;
  engineIds: string[];
}

export interface AiChannelRoutingConfig {
  mode: AiGlobalRoutingMode;
  globalOrder: string[];
  channels: Record<AiRoutingChannelKey, ChannelEngineAssignment>;
  updatedAt?: string;
}

export type MessengerIceBreakerReplyMode = 'fixed' | 'ai';

export type MessengerButtonsSyncStatus =
  | 'not_synced'
  | 'synced'
  | 'out_of_sync'
  | 'error';

export interface MessengerIceBreakerItem {
  id: string;
  question: string;
  enabled: boolean;
  replyMode: MessengerIceBreakerReplyMode;
  fixedReply: string;
  payload: string;
}

export interface MessengerQuickReplyChip {
  id: string;
  label: string;
  enabled: boolean;
  payload: string;
  isDefault?: boolean;
}

export interface MessengerPersistentMenuItem {
  id: string;
  title: string;
  url: string;
  enabled: boolean;
}

export interface MessengerButtonsConfig {
  iceBreakersEnabled: boolean;
  iceBreakers: MessengerIceBreakerItem[];
  quickRepliesEnabled: boolean;
  quickReplies: MessengerQuickReplyChip[];
  persistentMenuEnabled: boolean;
  persistentMenu: MessengerPersistentMenuItem[];
  updatedAt?: string;
  updatedBy?: string;
  messengerSyncStatus?: MessengerButtonsSyncStatus;
  messengerSyncedAt?: string | null;
  messengerSyncError?: string | null;
  messengerSyncedConfigHash?: string | null;
}

export interface AiBrainConfig {
  id: string;
  name: string;
  shortLabel?: string;
  providerKey?: AiAssistantProviderKey;
  provider: AiBrainProvider;
  connectionMethod: AiBrainConnectionMethod;
  model: string;
  models?: string[];
  baseUrl?: string;
  isConnected: boolean;
  isOff?: boolean;
  isActive?: boolean;
  canActivate?: boolean;
  hasKey: boolean;
  configured?: boolean;
  keyStatus?: 'saved' | 'missing' | 'builtin' | 'connected' | 'not_connected' | 'off';
  maskedKey?: string;
  isBuiltIn?: boolean;
  widgetId?: string;
  botOnline?: boolean;
  cooldownUntil?: number | string | null;
  quotaCooldownUntil?: number | string | null;
  quotaExhausted?: boolean;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatBotProfileTemplateTabs {
  greeting?: string;
  delivery?: string;
  payment?: string;
  orderFlow?: string;
}

export interface ChatBotProfileConfig {
  brainId: string;
  model?: string;
  botNameOverride?: string;
  personaPrompt?: string;
  allowOrdering: boolean;
  showExactStock?: boolean;
  language?: 'bn' | 'en' | 'both';
  greeting?: string;
  templateTabs?: ChatBotProfileTemplateTabs;
  customised?: boolean;
  updatedAt?: string;
}

export interface ChatBotWorkingHoursConfig {
  enabled: boolean;
  startTime: string; // "09:00"
  endTime: string; // "23:00"
  offHoursMessage: string;
}

export interface ChatBotAutoHandoverConfig {
  enabled: boolean;
  timeoutMinutes: number;
}

export interface ChatBotOrderFlowConfig {
  askNamePrompt: string;
  askPhonePrompt: string;
  askAddressPrompt: string;
  confirmSummaryPrompt: string;
  completedPrompt: string;
}

export type ChatBotRetentionPeriod = '1h' | '6h' | '1d' | '7d' | '30d';

export interface ChatBotRetentionConfig {
  autoDeleteEnabled: boolean;
  autoDeletePeriod: ChatBotRetentionPeriod;
  memoryRetentionDays: number;
  lastCleanupAt?: string;
  lastCleanupRemovedCount?: number;
}

export interface ChatProductCardSnapshot {
  id: string;
  name: string;
  price: number;
  originalPrice?: number;
  image?: string;
  slug?: string;
  inStock: boolean;
}

export interface ChatOfferCardSnapshot {
  id: string;
  offerId?: string;
  couponCode: string;
  title: string;
  discountLabel: string;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
  minSpend?: number;
  expiryLabel?: string;
  expiresAt?: string;
  bannerImage?: string;
  ctaUrl?: string;
  ctaLabel?: string;
  source?: 'manual' | 'offer' | 'negotiation_admin' | 'negotiation_ai';
}

export interface ChatBotMessage {
  id: string;
  sender: 'customer' | 'bot' | 'staff';
  senderType?: 'customer' | 'staff' | 'ai';
  text: string;
  timestamp: string;
  staffName?: string;
  staffId?: string;
  aiEngine?: string;
  aiEngineLabel?: string;
  ruleMatchedId?: string;
  ruleMatchedName?: string;
  guardrailTriggered?: boolean;
  savedQaId?: string;
  suggestedProductIds?: string[];
  suggestedProducts?: ChatProductCardSnapshot[];
  productCards?: ChatProductCardSnapshot[];
  offerCard?: ChatOfferCardSnapshot;
  offerCards?: ChatOfferCardSnapshot[];
  orderFormUrl?: string;
  orderFormCard?: {
    productId: string;
    productName: string;
    image?: string;
    formUrl: string;
    ctaLabel?: string;
  };
  imageUrl?: string;
  audioUrl?: string;
  mediaUrl?: string;
  mediaType?: string;
  fileUrl?: string;
  filename?: string;
  audioTranscript?: string;
  transcript?: string;
  mediaCaption?: string;
  messageType?: string;
  sourceBot?: string;
  sourceBotLabel?: string;
  answerSource?: string;
  answerSourceLabel?: string;
  externalMessageId?: string;
  eventType?: string;
  seq?: number;
  syncStatus?: string;
  readStatus?: 'sent' | 'delivered' | 'read';
  /** Optional honest per-message delivery/read receipt fields (Prompt 123 & 128). */
  deliveryStatus?: 'sending' | 'pending' | 'sent' | 'delivered' | 'seen' | 'failed';
  deliveryError?: string;
  messengerDelivered?: boolean;
  messengerError?: string;
  deliveredAt?: string;
  readAt?: string;
  seenAt?: string;
  channel?: string;
  isPrivateReply?: boolean;
  replyVisibility?: 'public' | 'private';
  commentId?: string;
  parentCommentId?: string;
  isCommentReply?: boolean;
  likeCount?: number;
  commentLikeCount?: number;
  likedByPage?: boolean;
  commentLikedByPage?: boolean;
  pageLiked?: boolean;
  profilePictureUrl?: string;
  profilePicUrl?: string;
  avatarUrl?: string;
  customerAvatarUrl?: string;
  senderAvatarUrl?: string;
  profile_picture_url?: string;
  profile_picture?: string | { url?: string };
  pictureUrl?: string;
  reactions?: CommentReactionsSummary;
  reactionSummary?: CommentReactionsSummary;
  commentReactions?: CommentReactionsSummary;
  reactionCounts?: Partial<Record<string, number>>;
  reactors?: CommentReactionUser[];
  /** Optional reply-to reference snapshot for thread swipe-reply quotes (Prompt 121). */
  replyTo?: MessageQuoteSnapshot;
  replyToMessageId?: string;
  replyContext?: MessageQuoteSnapshot;
  /** Optional per-actor emoji reactions on a thread message (separate from comment Facebook reactions). */
  messageReactions?: MessageReactionEntry[];
  /** Optional AI/Worker-provided single auto-reaction on a customer message. */
  aiReaction?: MessageReactionEntry | string;
  /** Optional interactive action buttons attached to bot/staff replies (Prompt 147). */
  buttons?: ChatMessageButtonItem[];
  buttonSetId?: string;
  buttonSetName?: string;
}

export type ChatButtonActionType = 'reply_text' | 'open_link' | 'order_form' | 'call';

export interface ChatMessageButtonItem {
  id: string;
  label: string;
  action: ChatButtonActionType;
  replyText?: string;
  url?: string;
  productId?: string;
  productName?: string;
  phone?: string;
}

export interface SavedStaffButtonSet {
  id: string;
  name: string;
  messageText?: string;
  buttons: ChatMessageButtonItem[];
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type AutoButtonRuleCategory = 'greeting' | 'order' | 'delivery';

export interface AutoButtonRuleConfig {
  enabled: boolean;
  buttonSetId?: string;
  buttons?: ChatMessageButtonItem[];
  updatedAt?: string;
}

export type MessageReactionEmoji = '❤️' | '👍' | '😂' | '😮' | '😢' | '🙏';

export interface MessageQuoteSnapshot {
  messageId: string;
  sender: 'customer' | 'bot' | 'staff' | 'support';
  senderName: string;
  kind: 'text' | 'voice' | 'photo' | 'product_card' | 'file';
  snippet: string;
  thumbnailUrl?: string;
  durationSec?: number;
}

export interface MessageReactionEntry {
  emoji: MessageReactionEmoji | string;
  actorId: string;
  actorType: 'customer' | 'staff' | 'ai';
  actorName: string;
  updatedAt: string;
  /** Optional Worker-confirmed delivery marker (e.g. Messenger Graph). Absent = not confirmed by Worker. */
  deliveryStatus?: 'pending_worker' | 'sent' | 'failed';
}

export type FacebookReactionType =
  | 'LIKE'
  | 'LOVE'
  | 'CARE'
  | 'HAHA'
  | 'WOW'
  | 'SAD'
  | 'ANGRY';

export interface CommentReactionUser {
  id?: string;
  name?: string;
  type?: FacebookReactionType | string;
  avatarUrl?: string;
  profilePictureUrl?: string;
  pictureUrl?: string;
}

export interface CommentReactionsSummary {
  totalCount?: number;
  total?: number;
  byType?: Partial<Record<FacebookReactionType | string, number>>;
  counts?: Partial<Record<FacebookReactionType | string, number>>;
  reactors?: CommentReactionUser[];
  people?: CommentReactionUser[];
  updatedAt?: string;
}

export type AiAssistantProviderKey =
  | 'kenax_default'
  | 'gemini'
  | 'openai'
  | 'xai_grok'
  | 'anthropic'
  | 'muse_custom'
  | 'xadik_ai'
  | 'off';

export interface AiAssistantSetupConfig {
  enabled: boolean;
  assistantName: string;
  welcomeMessage: string;
  systemPrompt: string;
  knowledgeBase?: string;
  provider: AiAssistantProviderKey;
  model: string;
  customApiEndpoint?: string;
  temperature: number;
  maxTokens: number;
  imageUnderstanding: boolean;
  productRecommendations: boolean;
  autoEscalateHuman: boolean;
  typingIndicator: boolean;
  lastSyncedProductCount?: number;
  lastSyncedAt?: string;
  lastTestStatus?: 'ok' | 'error' | 'untested';
  lastTestMessage?: string;
  lastTestedAt?: string;
  autoReplyOnStorefront?: boolean;
  updatedAt?: string;
}

export interface ChatWidgetAppearanceConfig {
  position: 'bottom-right' | 'bottom-left';
  bubbleColor: string;
  bubbleIcon: 'message-circle' | 'bot' | 'sparkles' | 'headphones' | 'message-square';
  headerTitle: string;
  headerSubtitle: string;
  showOnMobile: boolean;
  unreadBadge: boolean;
  autoOpenEnabled: boolean;
  autoOpenDelaySec: number;
  soundEnabled: boolean;
  updatedAt?: string;
}

export interface ChatHandoffConfig {
  enableHumanHandoff: boolean;
  notifyStaffOnHumanRequest: boolean;
  offlineMessage: string;
  businessHoursStart: string;
  businessHoursEnd: string;
  aiRepliesOutsideHours: boolean;
  updatedAt?: string;
}

export interface TelegramStaffAlertsConfig {
  enabled: boolean;
  chatId: string;
  alertNewOrder: boolean;
  alertHumanChatRequest: boolean;
  alertLowStock: boolean;
  alertNewReview: boolean;
  updatedAt?: string;
}

export interface ChatBotSessionMemory {
  viewedProductIds?: string[];
  viewedProductNames?: string[];
  selectedProductId?: string;
  selectedProductName?: string;
  selectedProductPrice?: number;
  selectedVariant?: string;
  collectedName?: string;
  collectedPhone?: string;
  collectedAddress?: string;
  orderStep?: 'idle' | 'ask_name' | 'ask_phone' | 'ask_address' | 'confirm' | 'completed';
}

export type ChatBotOutcome = 'ordered' | 'inquiry' | 'agent_handoff' | 'unanswered';

export interface ChatBotConversation {
  id: string;
  visitorIp: string;
  customerPhone?: string;
  customerName?: string;
  customerAddress?: string;
  botId: string;
  botName: string;
  outcome: ChatBotOutcome;
  orderId?: string;
  humanTakeover: boolean;
  aiEnabled?: boolean;
  takenOverBy?: string;
  takenOverAt?: string;
  /** Backend-provided ISO timestamp or epoch ms when AI auto-resumes after human takeover (Worker v62+). */
  aiResumeAt?: string | number | null;
  lastStaffReplyAt?: string | null;
  isTest?: boolean;
  messages: ChatBotMessage[];
  sessionMemory: ChatBotSessionMemory;
  createdAt: string;
  updatedAt: string;
  isRepeatIp?: boolean;
  isBlockedIp?: boolean;
  isPinned?: boolean;
  unreadCount?: number;
  /** Optional honest receipt watermarks (website app-side + future Worker receipts). */
  lastDeliveredAt?: string;
  lastReadAt?: string;
  customerLastDeliveredAt?: string;
  customerLastSeenAt?: string;
  staffLastDeliveredAt?: string;
  humanRequested?: boolean;
  humanRequestedAt?: string;
  customerBlocked?: boolean;
  sourceBot?: string;
  sourceBotLabel?: string;
  syncStatus?: string;
  sessionId?: string;
  customerKey?: string;
  mergedIds?: string[];
  mergedSources?: string[];
  channel?: string;
  channelLabel?: string;
  messengerPsid?: string;
  pageId?: string;
  profileName?: string;
  username?: string;
  commentId?: string;
  postId?: string;
  postTitle?: string;
  postMessage?: string;
  postImageUrl?: string;
  postUrl?: string;
  commentUrl?: string;
  videoTitle?: string;
  isComment?: boolean;
  commentCreatedAt?: string;
  created_time?: string;
  postLikeCount?: number;
  postCommentCount?: number;
  postShareCount?: number;
  commentLikeCount?: number;
  commentReplyCount?: number;
  commentLikedByPage?: boolean;
  likedByPage?: boolean;
  pageLiked?: boolean;
  reactions?: CommentReactionsSummary;
  reactionSummary?: CommentReactionsSummary;
  commentReactions?: CommentReactionsSummary;
  reactionCounts?: Partial<Record<string, number>>;
  reactors?: CommentReactionUser[];
  postReactions?: CommentReactionsSummary;
  commentReactionCounts?: Record<string, number>;
  commentReactionTotal?: number;
  commentLikers?: Array<{ id: string; name: string; type: string; pictureUrl?: string }>;
  replyStatus?: 'answered' | 'unanswered' | 'private_replied' | 'hidden' | 'unknown';
  postAuthorName?: string;
  pageName?: string;
  commentAttachmentUrl?: string;
  commentAttachmentType?: string;
  privateReplySent?: boolean;
  privateReplySentAt?: string;
  privateReplyBy?: string;
  privateReplyMessage?: string;
  privateReplyConversationId?: string;
  isHidden?: boolean;
  hiddenAt?: string;
  hiddenBy?: string;
  keywordRuleId?: string;
  keywordMatched?: string;
  linkedOrderId?: string;
  linkedOrderNumber?: string;
  orderLinkFailed?: boolean;
  orderLinkError?: string;
  linkedProductId?: string;
  lastSeenMessageId?: string;
  lastSeenAt?: string;
  customerTyping?: boolean;
  customerTypingAt?: string | number;
  staffTyping?: boolean;
  staffTypingAt?: string | number;
  aiGenerating?: boolean;
  profilePictureUrl?: string;
  profilePicUrl?: string;
  avatarUrl?: string;
  customerAvatarUrl?: string;
  senderAvatarUrl?: string;
  profile_picture_url?: string;
  profile_picture?: string | { url?: string };
  pictureUrl?: string;
}

export type CommentKeywordMatchType = 'contains' | 'exact' | 'startsWith';

export interface CommentKeywordRule {
  id: string;
  keyword: string;
  matchType: CommentKeywordMatchType;
  replyText: string;
  enabled: boolean;
  priority: number;
  hideOnMatch?: boolean;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  lastMatchedAt?: string;
  matchCount?: number;
}

export interface ChatBotQuickReply {
  id: string;
  title: string;
  shortcut?: string;
  message: string;
  active: boolean;
  order: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ChatBotCustomerMemory {
  phone: string;
  name?: string;
  address?: string;
  area?: string;
  district?: string;
  lastBotId?: string;
  lastSourceBot?: string;
  sourceBotLabel?: string;
  notes?: string;
  orderCount?: number;
  totalOrders?: number;
  lastOrderDate?: string;
  pastOrderIds: string[];
  orderHistory?: Array<{
    orderId: string;
    date: string;
    totalAmount: number;
    items: Array<{ name: string; quantity: number; price: number; variant?: string }>;
  }>;
  productsBought?: string[];
  preferredVariants?: string[];
  syncStatus?: string;
  lastSeenAt: string;
  updatedAt: string;
  isTest?: boolean;
}

export interface ChatBotUnansweredItem {
  id: string;
  question: string;
  conversationId?: string;
  botId?: string;
  botName?: string;
  visitorIp?: string;
  createdAt: string;
  status: 'open' | 'resolved';
  resolvedPairId?: string;
  isTest?: boolean;
}

export interface ChatBotSavedQA {
  id: string;
  question: string;
  reply: string;
  hitCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatBotRuleStat {
  ruleId: string;
  hitCount: number;
  lastTriggeredAt?: string;
}

export interface ChatBotDailyAggregate {
  date: string; // YYYY-MM-DD (Asia/Dhaka)
  botId: string;
  botName: string;
  conversations: number;
  orders: number;
  unanswered: number;
  agentHandoffs: number;
}

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  password?: string;
  passwordHash?: string;
  role: UserRole;
  status?: 'active' | 'suspended';
  isActive?: boolean;
  isRemoved?: boolean;
  removedAt?: string;
  removedBy?: string;
  permissions: string[];
  phone?: string;
  avatar?: string;
  ownerNote?: string;
  lastLogin?: string;
  lastSeenAt?: string;
  isOnline?: boolean;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  loginAt?: string;
  expiresAt?: string;
}

export type ActivityLogEntityType =
  | 'order'
  | 'product'
  | 'staff'
  | 'setting'
  | 'money'
  | 'integration'
  | 'maintenance'
  | 'permission'
  | 'auth'
  | 'customer'
  | 'coupon'
  | 'review'
  | 'system';

export interface ActivityLogTombstoneMeta {
  deletedCount: number;
  mode: 'auto' | 'manual_expired' | 'manual_all';
  retentionDays: number | null;
  deletedBy: string;
  deletedByEmail?: string;
  deletedAt: string;
  reason?: string;
}

export interface ActivityLog {
  id: string;
  staffId?: string;
  staffName: string;
  staffEmail?: string;
  staffRole: string;
  action: string;
  module:
    | 'Orders'
    | 'Products'
    | 'Inventory'
    | 'Customers'
    | 'Delivery'
    | 'Payments'
    | 'Coupons'
    | 'Reviews'
    | 'Staff'
    | 'Settings'
    | 'Auth'
    | 'Integration'
    | 'Accounting'
    | 'Costs'
    | 'Maintenance'
    | 'Permissions'
    | 'System'
    | string;
  targetId: string;
  orderId?: string;
  productId?: string;
  entityType?: ActivityLogEntityType;
  entityId?: string;
  entityLabel?: string;
  fromStatus?: string;
  toStatus?: string;
  source?: 'admin' | 'muse_integration' | 'system' | string;
  before?: Record<string, any> | string | number | boolean | null;
  after?: Record<string, any> | string | number | boolean | null;
  previousData?: any;
  newData?: any;
  details: string;
  timestamp: string;
  ip?: string;
  ipAddress?: string;
  device?: string;
  isTombstone?: boolean;
  tombstoneMeta?: ActivityLogTombstoneMeta;
}

export type ActivityLogRetentionDays = 0 | 7 | 10 | 30;

export interface ActivityLogRetentionSettings {
  retentionDays: ActivityLogRetentionDays;
  lastAutoCleanupAt?: string;
  updatedAt?: string;
  updatedBy?: string;
  updatedByEmail?: string;
}

export type StockMovementType =
  | 'stock_in'
  | 'sale_delivery'
  | 'damage'
  | 'lost'
  | 'return_to_stock'
  | 'verification_correction'
  | 'order_reserved'
  | 'order_cancelled_release'
  | 'manual_adjustment';

export interface StockLog {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  variantId?: string;
  variantName?: string;
  movementType?: StockMovementType;
  staffId?: string;
  staffName: string;
  staffRole: string;
  previousStock: number;
  newStock: number;
  quantityChanged: number;
  damagedQty?: number;
  supplierId?: string;
  supplierName?: string;
  isVerification?: boolean;
  reason: string;
  orderId?: string;
  timestamp: string;
}

export interface AdminNotification {
  id: string;
  type: 'order' | 'payment' | 'stock' | 'review' | 'system' | 'staff';
  title: string;
  message: string;
  link?: string;
  isRead: boolean;
  createdAt: string;
}

export interface PanelPurchaseInfo {
  id: string;
  panelName: string;
  plan: string;
  purchaseDate: string;
  price: number;
  orderId: string;
  status: 'Active' | 'Pending' | 'Expired';
  domainOrSubdomain?: string;
}

export type CustomerManualTag = 'vip' | 'regular' | 'caution';

export interface CustomerRecord {
  id: string;
  name: string;
  email: string;
  password?: string;
  passwordHash?: string;
  uid?: string;
  mobile: string;
  phone?: string;
  normalizedPhone?: string;
  customerType?: 'guest' | 'registered';
  isGuest?: boolean;
  isGuestAccount?: boolean;
  aliases?: string[];
  previousNames?: string[];
  totalOrders: number;
  ordersCount?: number;
  totalSpent: number;
  lastOrderDate?: string;
  isBlocked: boolean;
  isTest?: boolean;
  status?: string;
  blockReason?: string;
  manualTag?: CustomerManualTag | '';
  registeredAt: string;
  createdAt?: string;
  updatedAt?: string;
  savedAddresses?: any[];
  addresses?: DeliveryAddress[];
  wishlist?: Product[];
  cart?: OrderItem[];
  orderIds?: string[];
  isPanelPurchased?: boolean;
  panelPurchases?: PanelPurchaseInfo[];
  isV2Account?: boolean;
  telegramChatId?: string;
  telegramUsername?: string;
}

export interface CustomerStaffNote {
  id: string;
  identityKey: string;
  normalizedPhone?: string;
  customerEmail?: string;
  text: string;
  authorId: string;
  authorName: string;
  authorRole?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CartActivityItem {
  productId: string;
  name: string;
  price: number;
  originalPrice?: number;
  quantity: number;
  image: string;
  sku: string;
  category?: string;
  subcategory?: string;
  brand?: string;
  supplierUrl?: string;
  addedAt: string;
}

export interface CartActivity {
  id: string;
  userId?: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  customerLocation?: string;
  userType: 'registered' | 'guest';
  items: CartActivityItem[];
  totalItems: number;
  totalAmount: number;
  ipAddress?: string;
  device?: string;
  status: 'active' | 'converted' | 'abandoned' | 'contacted';
  notes?: string;
  lastFollowUpBy?: string;
  lastFollowUpAt?: string;
  convertedByStaffId?: string;
  convertedByStaffName?: string;
  convertedByStaffRole?: string;
  isV2Activity?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RolePermissions {
  role: 'super_admin' | 'admin' | 'manager' | 'moderator';
  permissions: string[];
}

export type PolicyTab = 'return' | 'exchange' | 'privacy' | 'terms' | 'refund' | 'faq' | string;

export type SMSServiceProvider = 'sendx_bd' | 'android_sim' | 'greenweb' | 'mimsms' | 'reve' | 'bulksmsbd' | 'custom';

export type SMSEventType =
  | 'order_placed'
  | 'order_confirmed'
  | 'courier_shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'payment_received'
  | 'order_cancelled';

export type SMSTriggerId =
  | 'admin_new_order'
  | 'customer_order_placed'
  | 'customer_order_confirmed'
  | 'customer_order_shipped'
  | 'customer_out_for_delivery'
  | 'customer_order_delivered'
  | 'customer_payment_verified'
  | 'customer_order_cancelled'
  | 'customer_review_request';

export interface SMSTemplate {
  id: SMSEventType;
  title: string;
  banglaTitle?: string;
  enabled: boolean;
  messageText: string;
  variables: string[];
}

export interface SMSQuietHoursConfig {
  enabled: boolean;
  startHour: string; // HH:mm e.g. '22:00'
  endHour: string;   // HH:mm e.g. '08:00'
}

export interface SMSSettings {
  enabled: boolean;
  provider: SMSServiceProvider;
  senderId?: string;
  apiKey?: string;
  apiSecret?: string;
  apiUrl?: string;
  adminAlertMobile?: string;
  notifyAdminOnNewOrder: boolean;
  notifyCustomerOnOrderPlaced: boolean;
  notifyCustomerOnConfirmed: boolean;
  notifyCustomerOnShipped: boolean;
  notifyCustomerOnDelivered: boolean;
  notifyCustomerOnPayment: boolean;
  notifyCustomerOnOutForDelivery?: boolean;
  notifyCustomerOnCancelled?: boolean;
  notifyCustomerOnReviewRequest?: boolean;
  /** Explicit per-trigger template mapping (resolves orphan templates cleanly) */
  triggerTemplateMap?: Partial<Record<SMSTriggerId, SMSEventType | 'none'>>;
  /** Optional per-SMS part rate in BDT (null/undefined = rate not set) */
  perSmsRateBdt?: number | null;
  /** Monthly cost cap in BDT or parts (when reached, customer SMS pause; admin alerts keep sending) */
  monthlyCapBdt?: number | null;
  monthlyCapParts?: number | null;
  /** Low-balance alert threshold in BDT */
  lowBalanceThresholdBdt?: number | null;
  /** Customer-only quiet hours (admin alerts ignore this window) */
  customerQuietHours?: SMSQuietHoursConfig;
  templates?: Record<SMSEventType, SMSTemplate>;
}

export type SMSLogStatus =
  | 'sent'
  | 'failed'
  | 'queued'
  | 'balance_blocked'
  | 'cap_paused'
  | 'permission_blocked'
  | 'simulated';

export interface SMSLog {
  id: string;
  recipientPhone: string;
  maskedPhone?: string;
  recipientName?: string;
  orderId?: string;
  eventType: SMSEventType | 'test_sms' | 'custom' | 'admin_alert' | 'review_request';
  templateLabelBn?: string;
  message: string;
  parts?: number;
  chars?: number;
  encoding?: 'GSM-7' | 'Unicode';
  estimatedCostBdt?: number | null;
  status: SMSLogStatus;
  provider: string;
  responseMessage?: string;
  isTest?: boolean;
  isManual?: boolean;
  isAdminAlert?: boolean;
  isSandbox?: boolean;
  externalMessageId?: string;
  attemptCount?: number;
  retryAttempted?: boolean;
  retryReason?: string;
  timestamp: string;
}

export type SMSPermissionKey =
  | 'customerOrderPlaced'
  | 'customerOrderConfirmed'
  | 'customerOrderShipped'
  | 'customerOrderDelivered'
  | 'customerOrderCancelled'
  | 'adminAlertSms'
  | 'reviewRequestSms'
  | 'paymentVerificationSms'
  | 'testSms'
  | 'manualQuickSms';

export interface SMSPermissionsConfig {
  customerOrderPlaced: boolean;
  customerOrderConfirmed: boolean;
  customerOrderShipped: boolean;
  customerOrderDelivered: boolean;
  customerOrderCancelled: boolean;
  adminAlertSms: boolean;
  reviewRequestSms: boolean;
  paymentVerificationSms: boolean;
  testSms: boolean;
  manualQuickSms: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface SMSBalanceSnapshot {
  provider: SMSServiceProvider;
  providerNameBn: string;
  integrationId?: 'sendx_bd' | 'sms_gateway';
  supportsBalanceApi: boolean;
  balanceBdt: number | null;
  perSmsRateBdt: number | null;
  estimatedSmsRemaining: number | null;
  remainingSms?: number | null;
  isSandbox?: boolean;
  gatewayOnline?: boolean | null;
  gatewayDeviceLabel?: string | null;
  planName?: string | null;
  lastCheckedAt: string | null;
  lastError?: string | null;
  rawResponse?: string;
  rechargeGuideBn?: string;
  rechargeUrl?: string;
}

export interface SMSMonthlyTally {
  monthKey: string; // YYYY-MM
  totalParts: number;
  customerParts: number;
  adminParts: number;
  estimatedCostBdt: number | null;
  capReached: boolean;
  capReasonBn?: string | null;
}

export interface SMSLogRetentionConfig {
  autoDeleteEnabled: boolean;
  retentionDays: 7 | 14 | 30 | 60;
  lastCleanupAt?: string | null;
  lastDeletedCount?: number;
}

export type GmailConnectionMethod = 'smtp' | 'webhook';

export type GmailDerivedStatus = 'not_connected' | 'partial' | 'unverified' | 'connected';

export interface GmailAlertSettings {
  enabled: boolean;
  senderName: string;
  senderEmail: string;
  superAdminEmail: string; // sadikrtx3060@gmail.com
  staffAlertEmails: string[];
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  webhookUrl?: string; // Google Apps Script Webhook or HTTP Webhook
  connectionMethod?: GmailConnectionMethod;
  isConnected?: boolean;
  smtpVerifiedAt?: string;
  lastSuccessAt?: string;
  lastError?: string;
  lastErrorAt?: string;
  notifyOnUserRegister: boolean;
  notifyOnAddToCart: boolean;
  notifyOnWishlist: boolean;
  notifyOnNewOrder: boolean;
  notifyOnStaffAudit: boolean;
  footerStoreName?: string;
  footerHotline?: string;
  footerEmail?: string;
  footerAddress?: string;
  footerTrustText?: string;
  logRetentionDays?: number | null; // null or 0 = never (OFF)
  lastAutoPurgeAt?: string;
}

export type GmailPermissionTriggerKey =
  | 'notifyOnUserRegister'
  | 'notifyOnNewOrder'
  | 'notifyOnAddToCart'
  | 'notifyOnWishlist'
  | 'notifyOnStaffAudit'
  | 'super_admin_audit'
  | 'order_status_change'
  | 'test_email'
  | 'edit_template';

export interface GmailPermissionItem {
  id: string;
  key: string;
  labelBn: string;
  iconName: string;
  order: number;
  enabled: boolean;
  isBuiltIn: boolean;
  triggerKey: GmailPermissionTriggerKey;
  templateId?: string;
  enforcedBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface GmailPermissionsConfig {
  items: GmailPermissionItem[];
  updatedAt?: string;
  updatedBy?: string;
}

export type ExpenseCategory =
  | 'delivery'
  | 'packaging'
  | 'shipping'
  | 'product_cost'
  | 'marketing'
  | 'office_rent'
  | 'salary'
  | 'utilities'
  | 'software'
  | 'loss_damage'
  | 'other';

export interface ExpenseRecord {
  id: string;
  category: ExpenseCategory;
  title: string;
  amount: number; // in BDT ৳
  date: string; // YYYY-MM-DD
  courier?: string; // e.g. "Steadfast", "Pathao", "RedX", "Paperfly", "Sundarban", "In-House Rider"
  location?: string; // e.g. "Inside Dhaka - Dhanmondi", "Chattogram Hub"
  orderId?: string; // linked order reference if any
  reference?: string; // optional receipt / invoice / order reference
  note?: string; // admin side note / remarks
  paymentMethod?: string; // Cash, bKash, Bank Transfer, etc.
  isRecurring?: boolean; // optional recurring expense flag
  recurringPeriod?: 'monthly' | 'weekly'; // optional recurring cadence
  receiptPhotoUrl?: string; // optional compressed receipt image data URL
  recordedBy: string; // staff name
  recordedByRole?: string; // staff role
  createdAt: string;
  updatedAt?: string;
}

export type OtherProfitSource =
  | 'affiliate_commission'
  | 'delivery_cashback'
  | 'supplier_rebate'
  | 'bulk_resale'
  | 'scrap_carton_sale'
  | 'service_charge'
  | 'bonus_reward'
  | 'investment_return'
  | 'bank_profit'
  | 'other_income';

export interface OtherProfitRecord {
  id: string;
  title: string;
  amount: number; // in BDT ৳
  sourceCategory: OtherProfitSource | string;
  sourceOrigin: string; // কোথা থেকে আসছে: vendor/partner/platform name
  sourceHistory?: string; // হিস্ট্রি ও প্রেক্ষাপট: detailed origin description/breakdown
  reference?: string; // optional receipt / transaction reference
  date: string; // YYYY-MM-DD
  paymentMethod?: string; // bKash, Nagad, Rocket, Bank Transfer, Cash, etc.
  receivedBy: string; // staff name
  receivedByRole?: string; // staff role
  sideNote?: string; // সাইট নোট (special admin note / remarks)
  createdAt: string;
  updatedAt?: string;
}

export const isDemoOtherProfit = (p: any): boolean => {
  if (!p) return true;
  const id = String(p.id || '');
  const title = String(p.title || '').toLowerCase();
  const note = String(p.sideNote || p.note || '').toLowerCase();
  const origin = String(p.sourceOrigin || '').toLowerCase();

  return (
    id.startsWith('PRF-DEMO') ||
    id === 'PRF-1001' ||
    id === 'PRF-1002' ||
    id === 'PRF-1003' ||
    id === 'PRF-1' ||
    id === 'PRF-001' ||
    id === 'PRF-01' ||
    title.includes('demo') ||
    title.includes('sample') ||
    title.includes('cashback') ||
    title.includes('rebate') ||
    title.includes('carton') ||
    title.includes('affiliate') ||
    title.includes('volume cashback') ||
    title.includes('distributor rebate') ||
    origin.includes('steadfast') ||
    origin.includes('xiaomi') ||
    note.includes('petty drawer') ||
    note.includes('bk92842x') ||
    note.includes('demo') ||
    note.includes('sample')
  );
};

export interface WhatsAppMessageRecord {
  id: string; // Meta message ID (wamid) or generated ID
  direction: 'incoming' | 'outgoing';
  from: string;
  to?: string;
  senderName?: string;
  text?: string;
  messageType: 'text' | 'interactive' | 'template' | 'image' | 'video' | 'audio' | 'voice' | 'button' | 'location' | 'document' | 'other';
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'audio' | 'voice' | 'document';
  mediaCaption?: string;
  filename?: string;
  rawPayload?: any;
  status?: 'sending' | 'sent' | 'delivered' | 'read' | 'failed' | 'received';
  timestamp: string;
  orderId?: string;
  error?: string;
  staffMember?: string;
  staffId?: string;
  staffRole?: string;
  readAt?: string;
  readBy?: string;
  updatedAt?: string;
  deliveryMode?: 'cloud_api' | 'direct_link' | 'internal';
  templateId?: string;
}

export interface WhatsAppConversation {
  phoneNumber: string;
  customerName?: string;
  isPinned?: boolean;
  lastMessage?: WhatsAppMessageRecord;
  unreadCount: number;
  totalMessages: number;
  is24hWindowActive: boolean;
  windowExpiresAt?: string;
  messages: WhatsAppMessageRecord[];
}

export type WhatsAppEventType =
  | 'user_registered'
  | 'order_placed'
  | 'order_confirmed'
  | 'order_shipped'
  | 'out_for_delivery'
  | 'order_delivered'
  | 'order_cancelled'
  | 'payment_received'
  | 'payment_number_updated'
  | 'admin_pinned_order_alert'
  | 'admin_pinned_status_alert'
  | 'admin_pinned_fake_order_alert'
  | 'admin_pinned_registration_alert'
  | 'cart_recovery'
  | 'marketing_broadcast';

export type OrderStatusMappingKey =
  | 'new_order'
  | 'confirmed'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'delivery_failed'
  | 'cancelled'
  | 'returned'
  | 'payment_due';

export interface WebhookRetentionConfig {
  autoDeleteEnabled: boolean;
  retentionDays: number;
  lastCleanupAt: string | null;
}

export interface WhatsAppTemplate {
  id: WhatsAppEventType;
  title: string;
  banglaTitle: string;
  category: 'Transactional' | 'Marketing' | 'Support';
  enabled: boolean;
  message: string;
  variables: string[];
  metaApprovalStatus?: 'approved' | 'draft';
  metaTemplateName?: string;
}

export interface WhatsAppSettings {
  enabled: boolean;
  businessNumber: string; // e.g., "8801800000000"
  pinnedAdminNumber?: string; // Pinned WhatsApp number for Admin Alerts
  senderName: string; // e.g. "KenaX BD Official"
  provider: 'direct_link' | 'ultramsg' | 'wasender' | 'green_api' | 'cloud_api';
  instanceId?: string;
  apiKey?: string;
  webhookUrl?: string;
  autoSendOnRegistration?: boolean;
  autoSendOnNewOrder: boolean;
  autoSendOnStatusChange?: boolean;
  autoSendOnShipped: boolean;
  autoSendOnDelivered: boolean;
  autoSendOnPayment: boolean;
  autoSendOnPaymentUpdate?: boolean;
  autoSendToPinnedAdmin?: boolean;
  statusTemplateMap?: Partial<Record<OrderStatusMappingKey, WhatsAppEventType | 'none'>>;
  webhookRetention?: WebhookRetentionConfig;
  templates: Record<WhatsAppEventType, WhatsAppTemplate>;
}

// Telegram Bot Types
export type TelegramEventType =
  | 'admin_new_order'
  | 'admin_user_registered'
  | 'super_admin_staff_activity'
  | 'customer_order_placed'
  | 'customer_order_status_update'
  | 'customer_order_delivered'
  | 'channel_new_product'
  | 'super_admin_product_created'
  | 'channel_discount_alert'
  | 'channel_coupon_alert'
  | 'super_admin_discount_coupon_activity'
  | 'admin_fake_order_alert'
  | 'low_stock_alert'
  | 'high_risk_fraud_order'
  | 'courier_dues_summary'
  | 'daily_sales_summary'
  | 'delivery_failed_alert'
  | 'bad_rating_review'
  | 'incomplete_order_alert'
  | 'chatbot_unanswered'
  | 'large_order_alert'
  | 'return_request_alert';

export type TelegramAlertGroupKey =
  | 'new_order'
  | 'customer_status'
  | 'staff_activity'
  | 'public_channel'
  | 'smart_alerts'
  | 'finance_summary'
  | 'stock_ops';

export interface TelegramTemplate {
  id: TelegramEventType;
  title: string;
  banglaTitle: string;
  recipientType: 'admin' | 'super_admin' | 'staff' | 'customer' | 'channel';
  enabled: boolean;
  message: string;
  variables: string[];
}

export interface TelegramLog {
  id: string;
  timestamp: string;
  eventType: TelegramEventType | 'channel_broadcast' | 'morning_briefing' | 'two_way_command';
  recipientChatId: string;
  maskedDestination?: string;
  recipientType: 'admin' | 'super_admin' | 'staff' | 'customer' | 'channel';
  recipientName?: string;
  orderId?: string;
  status: 'sent' | 'failed' | 'queued';
  errorMessage?: string;
  messagePreview: string;
  isTest?: boolean;
  retryCount?: number;
  nextRetryAt?: string | null;
  queuedReason?: string;
  pinnedMessageId?: number;
}

export interface TelegramLogRetentionConfig {
  autoDeleteEnabled: boolean;
  retentionDays: 3 | 7 | 14 | 30;
  lastCleanupAt?: string | null;
  lastDeletedCount?: number;
}

export interface TelegramQuietHoursConfig {
  enabled: boolean;
  startHour: string; // HH:mm e.g. '23:00'
  endHour: string;   // HH:mm e.g. '08:00'
}

export interface TelegramStaffChatLink {
  staffId: string;
  staffName: string;
  staffEmail?: string;
  staffRole: UserRole;
  chatId: string;
  linkedAt: string;
  approvedBy?: string;
}

export type TelegramPermissionKey =
  | 'viewOrders'
  | 'viewTodaySales'
  | 'viewStock'
  | 'statusConfirm'
  | 'statusPacked'
  | 'statusShipped'
  | 'statusDeliveredPayment'
  | 'statusCancel'
  | 'channelBroadcast'
  | 'testSend';

export interface TelegramPermissionsConfig {
  viewOrders: boolean;
  viewTodaySales: boolean;
  viewStock: boolean;
  statusConfirm: boolean;
  statusPacked: boolean;
  statusShipped: boolean;
  statusDeliveredPayment: boolean;
  statusCancel: boolean;
  channelBroadcast: boolean;
  testSend: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export type TelegramBroadcastApprovalStatus =
  | 'pending_owner_approval'
  | 'approved'
  | 'returned'
  | 'discarded'
  | 'posted';

export interface ScheduledTelegramBroadcast {
  id: string;
  title?: string;
  messageHtml: string;
  photoUrl?: string;
  scheduledAt?: string | null; // ISO timestamp or null for immediate on approval
  status: TelegramBroadcastApprovalStatus;
  createdBy: string;
  createdAt: string;
  approvedBy?: string;
  approvedAt?: string;
  postedAt?: string;
  ownerNote?: string;
  channelId?: string;
  ownerMessageId?: number;
}

export interface TelegramRetryQueueItem {
  id: string;
  eventType: TelegramEventType;
  recipientChatId: string;
  recipientType: 'admin' | 'super_admin' | 'staff' | 'customer' | 'channel';
  recipientName?: string;
  orderId?: string;
  text: string;
  photoUrl?: string;
  pinMessage?: boolean;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string;
  createdAt: string;
  lastError?: string;
}

export interface TelegramBotSettings {
  enabled: boolean;
  botToken: string;
  botUsername?: string;
  superAdminChatId: string; // super admin / owner chatId (synced from Integration)
  testChatId?: string; // dedicated TEST-only Telegram chat ID (never falls back to production recipients)
  adminChatIds: string[]; // admin, manager chat IDs (synced from Integration)
  moderatorChatIds?: string[]; // moderator/staff chat IDs (synced from Integration)
  channelId?: string; // Telegram Channel ID (synced from Integration)
  channelUsername?: string;

  // Existing 18 Migrated Feature Toggles
  notifyAdminOnNewOrder: boolean;
  notifyStaffOnNewOrder: boolean;
  notifyAdminOnUserRegister: boolean;
  notifyCustomerOnOrderPlaced: boolean;
  notifySuperAdminOnStaffActivity: boolean;
  notifyCustomerOnStatusUpdate: boolean;

  postNewProductsToChannel?: boolean;
  postDiscountsToChannel?: boolean;
  postCouponsToChannel?: boolean;
  notifySuperAdminOnProductCreated?: boolean;
  notifySuperAdminOnDiscountCreated?: boolean;
  notifySuperAdminOnCouponCreated?: boolean;

  customerNotifyStatuses: {
    confirmed: boolean;
    processing: boolean;
    picked: boolean;
    shipped: boolean;
    delivered: boolean;
    cancelled: boolean;
    refunded: boolean;
  };

  // 10 Owner-Approved New Alert Toggles (ALL start OFF)
  notifyLowStockAlert?: boolean;
  notifyHighRiskFraudOrder?: boolean;
  notifyCourierDuesSummary?: boolean;
  notifyDailySalesSummary?: boolean;
  notifyDeliveryFailedAlert?: boolean;
  notifyBadRatingReview?: boolean;
  notifyIncompleteOrderAlert?: boolean;
  notifyChatbotUnanswered?: boolean;
  notifyLargeOrderAlert?: boolean;
  notifyReturnRequestAlert?: boolean;

  // Configurable thresholds & schedules
  largeOrderThreshold?: number;
  dailySummaryTime?: string; // HH:mm e.g. '22:00'
  pinDailySalesSummary?: boolean;
  morningBriefingEnabled?: boolean;
  morningBriefingTime?: string; // HH:mm e.g. '09:00'
  newOrderSendProductPhoto?: boolean;

  // Round-2 Extras: Per-Chat Routing, Quiet Hours, Consecutive Failure Alert, Staff Chat Links
  chatRouting?: Record<string, TelegramAlertGroupKey[]>;
  quietHours?: TelegramQuietHoursConfig;
  failureWarningThreshold?: number;
  staffChatLinks?: TelegramStaffChatLink[];

  templates: Record<TelegramEventType, TelegramTemplate>;
}

export interface ProductHistoryEntry {
  type: 'product' | 'view';
  view: string;
  productId?: string;
  productName?: string;
  category?: string;
  subcategory?: string;
  subSubcategory?: string;
  tag?: string;
  searchQuery?: string;
  scrollY?: number;
}

export interface NewsletterSubscriber {
  id: string;
  email: string;
  name?: string;
  subscribedAt: string;
  source?: string;
  status: 'active' | 'unsubscribed';
}

export interface SubscriberEmailTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
}

export interface SubscriberCampaignRecord {
  id: string;
  subject: string;
  bodyPreview: string;
  recipientCount: number;
  excludedUnsubscribed: number;
  deliveredCount: number;
  simulatedCount: number;
  failedCount: number;
  status: 'delivered' | 'partial' | 'blocked_simulated' | 'failed';
  blockerNote?: string;
  mode?: 'all' | 'single' | 'test';
  createdAt: string;
  sentBy?: string;
}

// ============================================================================
// SUPER-ADMIN ACCOUNTING MODULE TYPES (Dedicated Collections — 100% Separate from Costs & Expenses)
// ============================================================================

export type AccountingPeriodPreset = 'this_month' | 'last_month' | 'this_year' | 'custom';

export interface AccountingPartner {
  id: string;
  name: string;
  phone: string;
  photoUrl?: string;
  joinedDate: string; // YYYY-MM-DD
  status: 'active' | 'inactive';
  note?: string;
  createdBy: string;
  createdByEmail?: string;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export type AccountingInvestmentType = 'deposit' | 'withdrawal';

export interface AccountingInvestment {
  id: string;
  partnerId: string;
  partnerName: string;
  /** Positive for capital deposit, negative for capital withdrawal/return */
  amount: number;
  entryType: AccountingInvestmentType;
  date: string; // YYYY-MM-DD
  note?: string;
  createdBy: string;
  createdByEmail?: string;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface AccountingSpend {
  id: string;
  spenderType: 'partner' | 'business';
  /** Partner ID when spenderType === 'partner', or 'business' for non-partner spend */
  partnerId: string;
  spenderName: string;
  amount: number;
  category: string;
  purpose: string;
  date: string; // YYYY-MM-DD
  recipient?: string;
  paymentMethod?: string;
  reference?: string;
  isRecurring?: boolean;
  recurringPeriod?: 'monthly' | 'weekly';
  receiptPhotoUrl?: string;
  migratedFromExpenseId?: string;
  note?: string;
  createdBy: string;
  createdByEmail?: string;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export type AccountingIncomeKind = 'manual' | 'order_adjustment';

export interface AccountingIncome {
  id: string;
  entryKind: AccountingIncomeKind;
  sourceName: string;
  title?: string;
  sourceOrigin?: string;
  paymentMethod?: string;
  reference?: string;
  migratedFromProfitId?: string;
  /** Positive for manual income; positive or negative non-zero for order_adjustment */
  amount: number;
  date: string; // YYYY-MM-DD
  note?: string;
  /** Present when entryKind === 'order_adjustment' */
  linkedOrderId?: string;
  linkedOrderOriginalTotal?: number;
  createdBy: string;
  createdByEmail?: string;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export type AccountingProfitRuleType = 'investment' | 'work' | 'combined' | 'fixed' | 'equal';

export interface AccountingProfitRule {
  id: string;
  name: string;
  ruleType: AccountingProfitRuleType;
  isBuiltIn: boolean;
  isActive: boolean;
  /** Used when ruleType === 'combined' (0–100) */
  investmentWeight?: number;
  /** Used when ruleType === 'combined' (0–100) */
  workWeight?: number;
  /** Partner ID -> percentage (0–100) for 'work', 'combined' (work portion), or 'fixed' */
  partnerShares?: Record<string, number>;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface AccountingDistributionAllocation {
  partnerId: string;
  partnerName: string;
  sharePercent: number;
  amount: number;
}

export interface AccountingDistribution {
  id: string;
  date: string; // YYYY-MM-DD
  periodLabel: string;
  periodPreset: AccountingPeriodPreset;
  ruleId: string;
  ruleName: string;
  totalProfitPool: number;
  roundingRemainder: number;
  allocations: AccountingDistributionAllocation[];
  note?: string;
  createdBy: string;
  createdByEmail?: string;
  createdAt: string;
}

export interface AccountingActivity {
  id: string;
  action: 'add' | 'edit' | 'delete' | 'activate_rule' | 'distribute';
  entityType:
    | 'partner'
    | 'investment'
    | 'spend'
    | 'income'
    | 'order_adjustment'
    | 'profit_rule'
    | 'distribution';
  entityId: string;
  summary: string;
  amount?: number;
  staffName: string;
  staffEmail?: string;
  staffRole: string;
  timestamp: string;
}

// ============================================================================
// IP MANAGEMENT & STORE BLOCK LIST (Super Admin Only)
// ============================================================================

export interface BlockedIpEntry {
  id: string;
  ip: string;
  customerName?: string;
  reason?: string;
  status: 'blocked' | 'unblocked';
  blockedBy: string;
  blockedById?: string;
  blockedAt: string;
  unblockedBy?: string;
  unblockedAt?: string;
  sourceOrderId?: string;
  updatedAt?: string;
}

export interface IpBlockingRule {
  id: string;
  title: string;
  description: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
}

// ============================================================================
// DEDICATED LANDING PAGES & SALES FUNNEL + INCOMPLETE ORDERS SYSTEM
// ============================================================================

export type LandingPageStatus = 'draft' | 'active' | 'closed';

export type LandingPageTemplateId =
  | 'classic_teal'
  | 'bold_hero'
  | 'editorial_warm'
  | 'minimal_card';

export type LandingPageSectionKey =
  | 'hero'
  | 'pricing'
  | 'features'
  | 'why_us'
  | 'qa'
  | 'how_to_order'
  | 'trust'
  | 'reviews'
  | 'similar'
  | 'order_form';

export interface LandingPageStandaloneVariant {
  id: string;
  label: string;
  price?: number;
  stock?: number;
}

export interface LandingPageStandaloneProduct {
  name: string;
  banglaName?: string;
  description: string;
  photos: string[];
  price: number;
  oldPrice?: number;
  variants: LandingPageStandaloneVariant[];
  stockText?: string;
}

export interface LandingPageFeatureItem {
  id: string;
  title: string;
  detail?: string;
}

export interface LandingPageQaItem {
  id: string;
  question: string;
  answer: string;
}

export interface LandingPageHowToStep {
  id: string;
  title: string;
  detail: string;
}

export type LandingPageTrustFactId = 'cod' | 'nationwide' | 'easy_return';

export interface LandingPageReviewItem {
  id: string;
  mode: 'text' | 'image' | 'text_image';
  name: string;
  comment?: string;
  rating?: number;
  imageUrl?: string;
}

export interface LandingPageRecord {
  id: string;
  name: string;
  slug: string;
  previousSlugs?: string[];
  status: LandingPageStatus;
  productSource: 'store' | 'standalone';
  productId?: string;
  standaloneProduct?: LandingPageStandaloneProduct;
  promotedFromStandaloneAt?: string;
  promotedProductId?: string;
  templateId: LandingPageTemplateId;
  themeColor: string;
  sectionOrder: LandingPageSectionKey[];
  sectionsEnabled: Record<LandingPageSectionKey, boolean>;
  hero: {
    headline: string;
    supportLine: string;
    badgeText?: string;
    galleryImages: string[];
    videoUrl?: string;
    videoSourceType?: 'upload' | 'link';
  };
  pricing: {
    price?: number;
    oldPrice?: number;
    bundleDiscount?: {
      enabled: boolean;
      minQty: number;
      discountPercent: number;
      labelBn?: string;
    };
    countdownEndAt?: string;
    countdownTitle?: string;
    stockMessageOverride?: string;
  };
  features: LandingPageFeatureItem[];
  whyChooseUs: string[];
  qaItems: LandingPageQaItem[];
  howToOrderSteps: LandingPageHowToStep[];
  trustFacts: LandingPageTrustFactId[];
  reviews: LandingPageReviewItem[];
  similarProducts: {
    enabled: boolean;
    title?: string;
    productIds: string[];
  };
  delivery: {
    mode: 'zones' | 'free';
    freeNote?: string;
  };
  payment: {
    mode: 'cod_only' | 'store_gateways';
  };
  share: {
    title?: string;
    imageUrl?: string;
  };
  tracking: {
    facebook: boolean;
    tiktok: boolean;
    google: boolean;
  };
  viewsCount: number;
  viewsCountStartedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type IncompleteOrderProgressStage =
  | 'name_only'
  | 'phone_reached'
  | 'address_reached';

export type IncompleteOrderStatus =
  | 'abandoned'
  | 'recovered'
  | 'converted_later'
  | 'converted_manual';

export interface IncompleteOrderRecord {
  id: string;
  sessionKey: string;
  customerName: string;
  customerMobile: string;
  normalizedPhone?: string;
  fullAddress: string;
  division?: string;
  district?: string;
  upazila?: string;
  zoneId?: string;
  sourceType: 'store' | 'landing_page';
  landingPageId?: string;
  landingPageSlug?: string;
  landingPageName: string;
  productId?: string;
  productName?: string;
  variantSummary?: string;
  quantity?: number;
  estimatedTotal?: number;
  items?: OrderItem[];
  customerIp?: string;
  progressStage: IncompleteOrderProgressStage;
  status: IncompleteOrderStatus;
  recoveredAt?: string;
  convertedOrderId?: string;
  convertedAt?: string;
  createdAt: string;
  updatedAt: string;
}

// ==========================================
// STAFF PERFORMANCE, ATTENDANCE & LEAVE TYPES
// ==========================================

export interface StaffPerformanceScoreWeights {
  deliveryRate: number;
  attendanceRate: number;
  targetProgress: number;
}

export interface StaffPerformanceAlertsConfig {
  pendingThresholdEnabled: boolean;
  pendingThresholdCount: number;
  successDropEnabled: boolean;
  successDropPct: number;
  absentAlertEnabled: boolean;
}

export interface StaffPerformanceSettings {
  id: string;
  weeklyOffDay: number; // 0 = Sun ... 5 = Fri (default) ... 6 = Sat
  workStartTime: string; // "HH:mm" in Asia/Dhaka, e.g. "10:00"
  absentAlertCutoffTime: string; // "HH:mm" in Asia/Dhaka, e.g. "12:00"
  scoreWeights: StaffPerformanceScoreWeights;
  alerts: StaffPerformanceAlertsConfig;
  lastAlertFiredByKey?: Record<string, string>; // key -> Dhaka YYYY-MM-DD
  updatedAt?: string;
  updatedBy?: string;
}

export interface StaffPraiseWarningEntry {
  id: string;
  type: 'praise' | 'warning';
  text: string;
  date: string; // YYYY-MM-DD
  createdAt: string;
  createdBy: string;
}

export type StaffBonusRuleType = 'none' | 'per_delivered_order' | 'revenue_percent';

export interface StaffPerformanceMemberConfig {
  id: string; // normalized staffKey (e.g., email lower or id)
  staffKey: string;
  staffId?: string;
  email?: string;
  monthlyOrderTarget?: number | null;
  monthlyRevenueTarget?: number | null;
  bonusType?: StaffBonusRuleType;
  bonusValue?: number | null;
  monthlyBaseSalary?: number | null; // Super Admin only; omitted from report if null/unset
  praiseWarningLogs?: StaffPraiseWarningEntry[];
  updatedAt?: string;
  updatedBy?: string;
}

export type StaffAttendanceStatus =
  | 'present'
  | 'absent'
  | 'leave'
  | 'weekly_off'
  | 'half_day';

export type StaffAttendanceSource =
  | 'auto_login'
  | 'self_checkin'
  | 'owner_override'
  | 'leave_approved'
  | 'weekly_off_auto';

export interface StaffAttendanceRecord {
  id: string; // `${safeStaffKey}__${dateKey}`
  staffKey: string;
  staffId?: string;
  staffEmail?: string;
  staffName: string;
  dateKey: string; // YYYY-MM-DD in Asia/Dhaka
  status: StaffAttendanceStatus;
  source: StaffAttendanceSource;
  checkInTimeIso?: string;
  isLate?: boolean;
  lateMinutes?: number;
  leaveRequestId?: string;
  note?: string;
  updatedAt: string;
  updatedBy?: string;
}

export type StaffLeaveRequestStatus = 'pending' | 'approved' | 'rejected';

export interface StaffLeaveRequest {
  id: string;
  staffKey: string;
  staffId: string;
  staffEmail: string;
  staffName: string;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  reason: string;
  status: StaffLeaveRequestStatus;
  decidedBy?: string;
  decidedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffSalaryHistoryEntry {
  id: string;
  date: string; // ISO string
  previousSalary: number | null;
  newSalary: number | null;
  changedBy: string;
  changedById?: string;
}

export interface StaffSalaryDeduction {
  id: string;
  monthKey: string; // YYYY-MM
  amount: number;
  note: string;
  createdAt: string;
  createdBy: string;
}

export interface StaffSalaryRecord {
  id: string; // safe doc id of staffKey
  staffKey: string;
  staffId?: string;
  staffName?: string;
  email?: string;
  monthlySalary: number | null;
  history: StaffSalaryHistoryEntry[];
  deductions: StaffSalaryDeduction[];
  updatedAt: string;
  updatedBy?: string;
}

