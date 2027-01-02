import type {
  ChatBotHumanConversationConfig,
  ChatBotNegotiationConfig,
  Coupon,
  NegotiationDiscountType,
  Order,
  Product,
  ProductNegotiationMode,
} from '../types';
import { toBanglaDigits } from '../utils/formatters';

export const DEFAULT_NEGOTIATION_CONFIG: ChatBotNegotiationConfig = {
  enabled: false,
  discountType: 'fixed',
  maxDiscountValue: 0,
  firstOfferValue: 0,
  allowCouponRoute: true,
  allowOfferCard: false,
  couponExpiryHours: 24,
  oneCouponPerCustomer: true,
};

export const DEFAULT_HUMAN_CONVERSATION_CONFIG: ChatBotHumanConversationConfig = {
  naturalHumanTone: true,
  priceOnlyWhenAsked: true,
  orderFlowOnlyWhenAsked: true,
  cardOnlyWhenRequested: true,
  singleReplyPerMessage: true,
  mirrorCustomerLanguage: true,
  shortReplyDefault: true,
};

const SAFE_COUPON_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function formatNegotiationTakaBn(amount: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0));
  return `৳${toBanglaDigits(safe.toLocaleString('en-US'))}`;
}

export function normalizeNegotiationConfig(
  raw?: Partial<ChatBotNegotiationConfig> | null
): ChatBotNegotiationConfig {
  const discountType: NegotiationDiscountType =
    raw?.discountType === 'percentage' ? 'percentage' : 'fixed';
  const maxDiscountValue =
    typeof raw?.maxDiscountValue === 'number' && Number.isFinite(raw.maxDiscountValue)
      ? Math.max(0, raw.maxDiscountValue)
      : 0;
  const firstOfferValue =
    typeof raw?.firstOfferValue === 'number' && Number.isFinite(raw.firstOfferValue)
      ? Math.max(0, raw.firstOfferValue)
      : 0;
  const couponExpiryHours =
    typeof raw?.couponExpiryHours === 'number' && Number.isFinite(raw.couponExpiryHours)
      ? Math.max(1, Math.round(raw.couponExpiryHours))
      : 24;

  return {
    enabled: raw?.enabled === true,
    discountType,
    maxDiscountValue,
    firstOfferValue,
    allowCouponRoute: raw?.allowCouponRoute !== false,
    allowOfferCard: raw?.allowOfferCard === true,
    couponExpiryHours,
    oneCouponPerCustomer: raw?.oneCouponPerCustomer !== false,
    ...(raw?.updatedAt ? { updatedAt: raw.updatedAt } : {}),
  };
}

export function normalizeHumanConversationConfig(
  raw?: Partial<ChatBotHumanConversationConfig> | null
): ChatBotHumanConversationConfig {
  return {
    // Owner-locked foundation rule
    naturalHumanTone: true,
    priceOnlyWhenAsked: raw?.priceOnlyWhenAsked !== false,
    orderFlowOnlyWhenAsked: raw?.orderFlowOnlyWhenAsked !== false,
    cardOnlyWhenRequested: raw?.cardOnlyWhenRequested !== false,
    singleReplyPerMessage: raw?.singleReplyPerMessage !== false,
    mirrorCustomerLanguage: raw?.mirrorCustomerLanguage !== false,
    shortReplyDefault: raw?.shortReplyDefault !== false,
    ...(raw?.updatedAt ? { updatedAt: raw.updatedAt } : {}),
  };
}

export function validateNegotiationSettings(
  cfg: ChatBotNegotiationConfig
): Record<string, string> {
  const errors: Record<string, string> = {};
  const maxVal = Number(cfg.maxDiscountValue);
  const firstVal = Number(cfg.firstOfferValue);
  const expiry = Number(cfg.couponExpiryHours);

  if (!Number.isFinite(maxVal) || maxVal < 0) {
    errors.maxDiscountValue = 'সর্বোচ্চ ছাড় ০ বা তার বেশি হতে হবে।';
  }
  if (!Number.isFinite(firstVal) || firstVal < 0) {
    errors.firstOfferValue = 'প্রথম অফার ছাড় ০ বা তার বেশি হতে হবে।';
  }
  if (cfg.discountType === 'percentage') {
    if (maxVal > 50) {
      errors.maxDiscountValue = 'শতাংশ ছাড় ০% থেকে ৫০%-এর মধ্যে হতে হবে।';
    }
    if (firstVal > 50) {
      errors.firstOfferValue = 'প্রথম অফার ছাড় ০% থেকে ৫০%-এর মধ্যে হতে হবে।';
    }
  }
  if (Number.isFinite(maxVal) && Number.isFinite(firstVal) && firstVal > maxVal) {
    errors.firstOfferValue = 'প্রথম অফার ছাড় সর্বোচ্চ ছাড়ের চেয়ে বেশি হতে পারবে না।';
  }
  if (!Number.isFinite(expiry) || expiry < 1 || expiry > 24 * 365) {
    errors.couponExpiryHours = 'কুপনের মেয়াদ ১ ঘণ্টা থেকে ৩৬৫ দিনের মধ্যে দিন।';
  }

  return errors;
}

export function validateProductNegotiation(input: {
  price: number;
  mode: ProductNegotiationMode;
  discountType?: NegotiationDiscountType;
  maxDiscount?: number | null;
  floorPrice?: number | null;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const price = Math.max(0, Number(input.price) || 0);
  const discType: NegotiationDiscountType =
    input.discountType === 'percentage' ? 'percentage' : 'fixed';

  if (input.mode === 'custom') {
    const maxDisc = Number(input.maxDiscount ?? 0);
    if (!Number.isFinite(maxDisc) || maxDisc < 0) {
      errors.negotiationMaxDiscount = 'সর্বোচ্চ ছাড় ০ বা তার বেশি হতে হবে।';
    } else if (discType === 'percentage' && maxDisc > 50) {
      errors.negotiationMaxDiscount = 'শতাংশ ছাড় ০% থেকে ৫০%-এর মধ্যে হতে হবে।';
    } else if (discType === 'fixed' && price > 0 && maxDisc >= price) {
      errors.negotiationMaxDiscount = 'নির্দিষ্ট ছাড় পণ্যের দামের সমান বা বেশি হতে পারবে না।';
    }
  }

  if (input.floorPrice !== null && input.floorPrice !== undefined) {
    const floor = Number(input.floorPrice);
    if (!Number.isFinite(floor) || floor < 0) {
      errors.negotiationFloorPrice = 'সর্বনিম্ন দাম (ফ্লোর) ০ বা তার বেশি হতে হবে।';
    } else if (price > 0 && floor > price) {
      errors.negotiationFloorPrice = 'সর্বনিম্ন দাম (ফ্লোর) বিক্রয় মূল্যের চেয়ে বেশি হতে পারবে না।';
    }
  }

  return errors;
}

export interface ProductNegotiationRangeResult {
  mode: ProductNegotiationMode;
  discountAllowed: boolean;
  reason: 'ok' | 'global_off' | 'product_no_discount' | 'zero_discount' | 'invalid_price';
  discountType: NegotiationDiscountType;
  price: number;
  maxDiscountValue: number;
  maxDiscountAmount: number;
  firstOfferAmount: number;
  floorPrice: number;
  firstOfferPrice: number;
  maxDiscountPrice: number;
}

export function computeProductNegotiationRange(
  product: Pick<
    Product,
    | 'price'
    | 'negotiationMode'
    | 'negotiationDiscountType'
    | 'negotiationMaxDiscount'
    | 'negotiationFloorPrice'
  >,
  rawGlobalConfig?: Partial<ChatBotNegotiationConfig> | null
): ProductNegotiationRangeResult {
  const globalCfg = normalizeNegotiationConfig(rawGlobalConfig);
  const price = Math.max(0, Math.round(Number(product.price) || 0));
  const mode: ProductNegotiationMode =
    product.negotiationMode === 'none' || product.negotiationMode === 'custom'
      ? product.negotiationMode
      : 'global';

  if (price <= 0) {
    return {
      mode,
      discountAllowed: false,
      reason: 'invalid_price',
      discountType: globalCfg.discountType,
      price: 0,
      maxDiscountValue: 0,
      maxDiscountAmount: 0,
      firstOfferAmount: 0,
      floorPrice: 0,
      firstOfferPrice: 0,
      maxDiscountPrice: 0,
    };
  }

  if (mode === 'none') {
    return {
      mode,
      discountAllowed: false,
      reason: 'product_no_discount',
      discountType: globalCfg.discountType,
      price,
      maxDiscountValue: 0,
      maxDiscountAmount: 0,
      firstOfferAmount: 0,
      floorPrice: price,
      firstOfferPrice: price,
      maxDiscountPrice: price,
    };
  }

  if (!globalCfg.enabled) {
    return {
      mode,
      discountAllowed: false,
      reason: 'global_off',
      discountType:
        mode === 'custom'
          ? product.negotiationDiscountType || globalCfg.discountType
          : globalCfg.discountType,
      price,
      maxDiscountValue: 0,
      maxDiscountAmount: 0,
      firstOfferAmount: 0,
      floorPrice: price,
      firstOfferPrice: price,
      maxDiscountPrice: price,
    };
  }

  const discountType: NegotiationDiscountType =
    mode === 'custom'
      ? product.negotiationDiscountType === 'percentage'
        ? 'percentage'
        : 'fixed'
      : globalCfg.discountType;

  const rawMax =
    mode === 'custom'
      ? Math.max(0, Number(product.negotiationMaxDiscount ?? 0) || 0)
      : globalCfg.maxDiscountValue;

  const rawFirst =
    mode === 'custom'
      ? Math.round((rawMax / 2) * 100) / 100
      : Math.min(rawMax, globalCfg.firstOfferValue);

  const clampedMaxVal = discountType === 'percentage' ? Math.min(50, rawMax) : rawMax;
  const clampedFirstVal = discountType === 'percentage' ? Math.min(50, rawFirst) : rawFirst;

  const computedMaxOff = Math.round(
    discountType === 'percentage' ? (price * clampedMaxVal) / 100 : clampedMaxVal
  );
  const computedFirstOff = Math.round(
    discountType === 'percentage' ? (price * clampedFirstVal) / 100 : clampedFirstVal
  );

  // Never let a discount reduce price to 0 or negative
  const maxSafeByPrice = Math.max(0, price - 1);
  const explicitFloorRaw =
    typeof product.negotiationFloorPrice === 'number' &&
    Number.isFinite(product.negotiationFloorPrice) &&
    product.negotiationFloorPrice >= 0
      ? Math.min(price, Math.round(product.negotiationFloorPrice))
      : null;

  const rawFloorFromDiscount = Math.max(1, price - Math.min(computedMaxOff, maxSafeByPrice));
  const floorPrice =
    explicitFloorRaw !== null
      ? Math.max(rawFloorFromDiscount, explicitFloorRaw)
      : rawFloorFromDiscount;

  const effectiveMaxDiscountAmount = Math.max(0, price - floorPrice);
  const effectiveFirstOfferAmount = Math.min(effectiveMaxDiscountAmount, Math.max(0, computedFirstOff));

  if (effectiveMaxDiscountAmount <= 0) {
    return {
      mode,
      discountAllowed: false,
      reason: 'zero_discount',
      discountType,
      price,
      maxDiscountValue: clampedMaxVal,
      maxDiscountAmount: 0,
      firstOfferAmount: 0,
      floorPrice: price,
      firstOfferPrice: price,
      maxDiscountPrice: price,
    };
  }

  return {
    mode,
    discountAllowed: true,
    reason: 'ok',
    discountType,
    price,
    maxDiscountValue: clampedMaxVal,
    maxDiscountAmount: effectiveMaxDiscountAmount,
    firstOfferAmount: effectiveFirstOfferAmount,
    floorPrice,
    firstOfferPrice: price - effectiveFirstOfferAmount,
    maxDiscountPrice: floorPrice,
  };
}

export function computeNegotiationPreview(
  examplePrice: number,
  cfg: ChatBotNegotiationConfig
): {
  price: number;
  floorPrice: number;
  firstOfferPrice: number;
  maxDiscountPrice: number;
  maxDiscountAmount: number;
  firstOfferAmount: number;
} {
  const safePrice = Math.max(0, Math.round(Number(examplePrice) || 0));
  if (safePrice <= 0) {
    return {
      price: 0,
      floorPrice: 0,
      firstOfferPrice: 0,
      maxDiscountPrice: 0,
      maxDiscountAmount: 0,
      firstOfferAmount: 0,
    };
  }
  const discountType: NegotiationDiscountType =
    cfg.discountType === 'percentage' ? 'percentage' : 'fixed';
  const rawMax = Math.max(0, Number(cfg.maxDiscountValue) || 0);
  const rawFirst = Math.min(rawMax, Math.max(0, Number(cfg.firstOfferValue) || 0));
  const clampedMax = discountType === 'percentage' ? Math.min(50, rawMax) : rawMax;
  const clampedFirst = discountType === 'percentage' ? Math.min(50, rawFirst) : rawFirst;

  const maxOff = Math.min(
    Math.max(0, safePrice - 1),
    Math.round(discountType === 'percentage' ? (safePrice * clampedMax) / 100 : clampedMax)
  );
  const firstOff = Math.min(
    maxOff,
    Math.round(discountType === 'percentage' ? (safePrice * clampedFirst) / 100 : clampedFirst)
  );
  const floorPrice = safePrice - maxOff;

  return {
    price: safePrice,
    floorPrice,
    firstOfferPrice: safePrice - firstOff,
    maxDiscountPrice: floorPrice,
    maxDiscountAmount: maxOff,
    firstOfferAmount: firstOff,
  };
}

export function generateReadableNegotiationCode(length = 6): string {
  let suffix = '';
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * SAFE_COUPON_ALPHABET.length);
    suffix += SAFE_COUPON_ALPHABET[idx];
  }
  return `KENAX-${suffix}`;
}

export function isCouponExpired(coupon: Coupon, nowMs: number = Date.now()): boolean {
  if (coupon.expiresAt) {
    const ms = Date.parse(coupon.expiresAt);
    if (Number.isFinite(ms)) return ms < nowMs;
  }
  const dateStr = String(coupon.validUntil || coupon.expiryDate || '').trim();
  if (!dateStr) return false;
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const endOfDay = new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
      23,
      59,
      59,
      999
    ).getTime();
    return endOfDay < nowMs;
  }
  const parsed = Date.parse(dateStr);
  return Number.isFinite(parsed) ? parsed < nowMs : false;
}

export function isCouponConsumed(coupon: Coupon, orders: Order[] = []): boolean {
  if (coupon.usedOrderId) return true;
  const limit =
    coupon.singleUse === true
      ? 1
      : typeof coupon.usageLimit === 'number' && coupon.usageLimit > 0
        ? coupon.usageLimit
        : null;
  const storedUsed = Math.max(Number(coupon.usedCount || 0), Number(coupon.usageCount || 0));
  const codeKey = String(coupon.code || '').trim().toUpperCase();
  const orderUsed = orders.filter((o) => {
    const st = String(o.status || '').toLowerCase();
    if (st === 'cancelled' || st === 'returned' || st === 'fake') return false;
    return String(o.couponCode || '').trim().toUpperCase() === codeKey;
  }).length;
  const effectiveUsed = Math.max(storedUsed, orderUsed);
  return limit !== null && effectiveUsed >= limit;
}

export function isCouponLiveForAi(
  coupon: Coupon,
  orders: Order[] = [],
  nowMs: number = Date.now()
): boolean {
  if (!coupon.isActive) return false;
  if (coupon.aiOfferEligible === false) return false;
  if (isCouponExpired(coupon, nowMs)) return false;
  if (isCouponConsumed(coupon, orders)) return false;
  return true;
}

export function buildNegotiationCoupon(input: {
  product: Product;
  discountType: NegotiationDiscountType;
  discountValue: number;
  globalConfig: ChatBotNegotiationConfig;
  expiryHours?: number;
  singleUse?: boolean;
  customerPhone?: string;
  conversationId?: string;
  source?: 'negotiation_admin' | 'negotiation_ai';
  existingCodes?: string[];
  nowMs?: number;
}): { ok: true; coupon: Coupon } | { ok: false; errorBn: string } {
  const range = computeProductNegotiationRange(input.product, input.globalConfig);
  if (!range.discountAllowed) {
    return {
      ok: false,
      errorBn:
        range.reason === 'product_no_discount'
          ? 'এই প্রোডাক্টে ছাড় নিষিদ্ধ (ছাড় নেই মোড চালু)।'
          : range.reason === 'global_off'
            ? 'আগে গ্লোবাল দরদাম চালু করুন এবং সর্বোচ্চ ছাড় সেট করুন।'
            : 'এই প্রোডাক্টের জন্য কোনো ছাড় দেওয়া সম্ভব নয়।',
    };
  }

  const rawVal = Math.max(0, Number(input.discountValue) || 0);
  if (rawVal <= 0) {
    return { ok: false, errorBn: 'ছাড়ের পরিমাণ ০-এর বেশি হতে হবে।' };
  }
  if (input.discountType === 'percentage' && rawVal > 50) {
    return { ok: false, errorBn: 'শতাংশ ছাড় ৫০%-এর বেশি হতে পারবে না।' };
  }

  const effectiveOff = Math.round(
    input.discountType === 'percentage' ? (range.price * rawVal) / 100 : rawVal
  );
  if (effectiveOff > range.maxDiscountAmount || range.price - effectiveOff < range.floorPrice) {
    return {
      ok: false,
      errorBn: `সর্বোচ্চ ছাড় ${formatNegotiationTakaBn(range.maxDiscountAmount)}-এর বেশি হতে পারবে না (ফ্লোর: ${formatNegotiationTakaBn(range.floorPrice)})।`,
    };
  }

  const existingSet = new Set(
    (input.existingCodes || []).map((c) => String(c || '').trim().toUpperCase())
  );
  let code = generateReadableNegotiationCode();
  for (let i = 0; i < 12 && existingSet.has(code); i++) {
    code = generateReadableNegotiationCode();
  }

  const nowMs = input.nowMs ?? Date.now();
  const hours = Math.max(1, Math.round(input.expiryHours ?? input.globalConfig.couponExpiryHours ?? 24));
  const expiresMs = nowMs + hours * 3600 * 1000;
  const expiresAt = new Date(expiresMs).toISOString();
  const expiryDate = expiresAt.slice(0, 10);
  const singleUse = input.singleUse ?? input.globalConfig.oneCouponPerCustomer ?? true;
  const cleanPhone = String(input.customerPhone || '').trim();
  const cleanConv = String(input.conversationId || '').trim();

  const coupon: Coupon = {
    id: `cpn-neg-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    code,
    discountType: input.discountType,
    discountValue: rawVal,
    ...(input.discountType === 'fixed'
      ? { discountAmount: effectiveOff }
      : { discountPercent: rawVal, maxDiscount: range.maxDiscountAmount }),
    minSpend: 0,
    minPurchase: 0,
    expiryDate,
    validUntil: expiryDate,
    expiresAt,
    usageLimit: singleUse ? 1 : undefined,
    usedCount: 0,
    usageCount: 0,
    isActive: true,
    source: input.source || 'negotiation_admin',
    productId: input.product.id,
    productName: input.product.banglaName || input.product.name,
    ...(cleanPhone ? { customerPhone: cleanPhone } : {}),
    ...(cleanConv ? { conversationId: cleanConv } : {}),
    singleUse,
    aiOfferEligible: true,
    floorPriceSnapshot: range.floorPrice,
    createdAt: new Date(nowMs).toISOString(),
    updatedAt: new Date(nowMs).toISOString(),
  };

  return { ok: true, coupon };
}

export interface CheckoutCouponEvaluation {
  ok: boolean;
  coupon?: Coupon;
  discountAmount: number;
  messageBn?: string;
  errorBn?: string;
  reason?:
    | 'empty'
    | 'not_found'
    | 'inactive'
    | 'expired'
    | 'used'
    | 'wrong_product'
    | 'min_spend'
    | 'floor_blocked'
    | 'better_discount_active';
}

/**
 * Exact checkout validation for both regular and negotiation-generated coupons.
 * - Never stacks two discounts (chooses the single best one and notifies in Bangla).
 * - Never lets a product's final price drop below its floor price.
 * - Never modifies delivery charge.
 * - Never returns a negative order total.
 */
export function evaluateCheckoutCoupon(input: {
  couponList: Coupon[];
  code: string;
  cartItems: Array<{ id?: string; productId?: string; price: number; quantity: number }>;
  orders?: Order[];
  productsById?: Map<string, Product>;
  globalNegotiationConfig?: Partial<ChatBotNegotiationConfig> | null;
  existingDiscountAmount?: number;
  isEn?: boolean;
  nowMs?: number;
}): CheckoutCouponEvaluation {
  const isEn = Boolean(input.isEn);
  const trimmedCode = String(input.code || '').trim().toUpperCase();
  if (!trimmedCode) {
    return {
      ok: false,
      discountAmount: 0,
      reason: 'empty',
      errorBn: isEn ? 'Please enter a coupon code.' : 'অনুগ্রহ করে কুপন কোড লিখুন।',
    };
  }

  const coupon = (input.couponList || []).find(
    (c) => c.code && c.code.trim().toUpperCase() === trimmedCode
  );
  if (!coupon) {
    return {
      ok: false,
      discountAmount: 0,
      reason: 'not_found',
      errorBn: isEn ? 'Invalid coupon code.' : 'কুপন কোডটি সঠিক নয়।',
    };
  }

  if (coupon.isActive === false) {
    return {
      ok: false,
      discountAmount: 0,
      reason: 'inactive',
      errorBn: isEn ? 'This coupon is currently inactive.' : 'এই কুপনটি বর্তমানে সক্রিয় নয়।',
    };
  }

  if (isCouponExpired(coupon, input.nowMs ?? Date.now())) {
    return {
      ok: false,
      discountAmount: 0,
      reason: 'expired',
      errorBn: isEn ? 'This coupon has expired.' : 'এই কুপনটির মেয়াদ শেষ হয়ে গেছে।',
    };
  }

  if (isCouponConsumed(coupon, input.orders || [])) {
    return {
      ok: false,
      discountAmount: 0,
      reason: 'used',
      errorBn: isEn
        ? 'This coupon has already been used.'
        : 'এই কুপন কোডটি ইতোমধ্যে ব্যবহার করা হয়েছে।',
    };
  }

  const cartItems = Array.isArray(input.cartItems) ? input.cartItems : [];
  const subtotal = cartItems.reduce(
    (sum, item) => sum + Math.max(0, Number(item.price) || 0) * Math.max(1, Number(item.quantity) || 1),
    0
  );

  // Product-scoped coupon check (negotiation coupons bind to a single product)
  let eligibleSubtotal = subtotal;
  let scopedItem: { id?: string; productId?: string; price: number; quantity: number } | undefined;
  const resolveCartProdId = (item: { id?: string; productId?: string }) =>
    String(item.productId || item.id || '').trim();
  if (coupon.productId) {
    scopedItem = cartItems.find((item) => resolveCartProdId(item) === coupon.productId);
    if (!scopedItem) {
      return {
        ok: false,
        discountAmount: 0,
        reason: 'wrong_product',
        errorBn: coupon.productName
          ? `এই কুপনটি শুধু "${coupon.productName}" প্রোডাক্টের জন্য প্রযোজ্য।`
          : 'এই কুপনটি কার্টের এই প্রোডাক্টের জন্য প্রযোজ্য নয়।',
      };
    }
    const unit = Math.max(0, Number(scopedItem.price) || 0);
    const qty = Math.max(1, Number(scopedItem.quantity) || 1);
    eligibleSubtotal = unit * qty;
  }

  const minSpend = Math.max(0, Number(coupon.minSpend ?? coupon.minPurchase ?? 0) || 0);
  if (minSpend > 0 && subtotal < minSpend) {
    return {
      ok: false,
      discountAmount: 0,
      reason: 'min_spend',
      errorBn: isEn
        ? `Minimum spend of ৳${minSpend.toLocaleString('en-BD')} is required for coupon ${coupon.code}.`
        : `এই কুপনের জন্য কমপক্ষে ৳${toBanglaDigits(minSpend.toLocaleString('en-US'))} কিনতে হবে।`,
    };
  }

  const isFixed =
    coupon.discountType === 'fixed' ||
    (typeof coupon.discountAmount === 'number' && coupon.discountAmount > 0 && coupon.discountType !== 'percentage');

  let rawDiscount = 0;
  if (eligibleSubtotal > 0) {
    if (isFixed) {
      rawDiscount = Math.max(0, Number(coupon.discountAmount ?? coupon.discountValue ?? 0) || 0);
    } else {
      const pct = Math.max(0, Number(coupon.discountPercent ?? coupon.discountValue ?? 0) || 0);
      rawDiscount = (eligibleSubtotal * pct) / 100;
      if (coupon.maxDiscount && coupon.maxDiscount > 0 && rawDiscount > coupon.maxDiscount) {
        rawDiscount = coupon.maxDiscount;
      }
    }
  }

  let finalDiscount = Math.min(Math.round(rawDiscount), Math.max(0, Math.round(eligibleSubtotal)));

  // Floor clamping for scoped negotiation coupon OR product with explicit floor / no-discount mode
  let floorClamped = false;
  if (scopedItem) {
    const unitPrice = Math.max(0, Math.round(Number(scopedItem.price) || 0));
    const qty = Math.max(1, Number(scopedItem.quantity) || 1);
    const prod = input.productsById?.get(resolveCartProdId(scopedItem));
    const snapshotFloor =
      typeof coupon.floorPriceSnapshot === 'number' && Number.isFinite(coupon.floorPriceSnapshot)
        ? Math.round(coupon.floorPriceSnapshot)
        : null;
    const rangeFloor = prod
      ? computeProductNegotiationRange(prod, input.globalNegotiationConfig).floorPrice
      : null;
    const effectiveUnitFloor =
      snapshotFloor !== null && rangeFloor !== null
        ? Math.max(snapshotFloor, rangeFloor)
        : snapshotFloor ?? rangeFloor;

    if (effectiveUnitFloor !== null && effectiveUnitFloor > 0) {
      const maxAllowedPerUnit = Math.max(0, unitPrice - effectiveUnitFloor);
      // Negotiation coupons apply per single unit/product negotiation offer unless fixed discount fits line
      const maxAllowedTotal = maxAllowedPerUnit * qty;
      if (finalDiscount > maxAllowedTotal) {
        finalDiscount = maxAllowedTotal;
        floorClamped = true;
      }
    }
  } else if (input.productsById && cartItems.length > 0) {
    // Cart-wide coupon: verify no product drops below its floor
    let maxTotalAllowed = 0;
    let hasFloorRule = false;
    for (const item of cartItems) {
      const prod = input.productsById.get(resolveCartProdId(item));
      const unit = Math.max(0, Math.round(Number(item.price) || 0));
      const qty = Math.max(1, Number(item.quantity) || 1);
      if (prod && (prod.negotiationMode === 'none' || typeof prod.negotiationFloorPrice === 'number')) {
        hasFloorRule = true;
        const unitFloor =
          prod.negotiationMode === 'none'
            ? unit
            : Math.min(unit, Math.max(0, Math.round(prod.negotiationFloorPrice ?? 0)));
        maxTotalAllowed += Math.max(0, unit - unitFloor) * qty;
      } else {
        maxTotalAllowed += Math.max(0, unit - 1) * qty;
      }
    }
    if (hasFloorRule && finalDiscount > maxTotalAllowed) {
      finalDiscount = Math.max(0, maxTotalAllowed);
      floorClamped = true;
    }
  }

  if (finalDiscount <= 0 && floorClamped) {
    return {
      ok: false,
      discountAmount: 0,
      reason: 'floor_blocked',
      errorBn: 'এই প্রোডাক্টের সর্বনিম্ন দামের (ফ্লোর) নিচে আর ছাড় দেওয়া যাবে না।',
    };
  }

  // No-stacking rule: keep single best discount only
  const existingDisc = Math.max(0, Math.round(Number(input.existingDiscountAmount) || 0));
  if (existingDisc > finalDiscount) {
    return {
      ok: false,
      discountAmount: existingDisc,
      reason: 'better_discount_active',
      errorBn: `একাধিক ছাড় একসাথে যোগ হয় না। বর্তমান ${formatNegotiationTakaBn(existingDisc)} ছাড়টি এই কুপনের চেয়ে বেশি, তাই সেরা ছাড়টিই রাখা হয়েছে।`,
    };
  }

  const messageBn = floorClamped
    ? `সর্বনিম্ন দামের (ফ্লোর) নিয়ম অনুযায়ী সর্বোচ্চ ${formatNegotiationTakaBn(finalDiscount)} ছাড় প্রয়োগ হয়েছে।`
    : existingDisc > 0 && finalDiscount >= existingDisc
      ? `একাধিক ছাড় একসাথে যোগ হয় না — সেরা ছাড় হিসেবে ${formatNegotiationTakaBn(finalDiscount)} প্রয়োগ হয়েছে।`
      : `কুপন ${coupon.code} প্রয়োগ হয়েছে (-${formatNegotiationTakaBn(finalDiscount)})।`;

  return {
    ok: true,
    coupon,
    discountAmount: finalDiscount,
    messageBn,
  };
}

/**
 * Exposes REAL colours & sizes strictly from product data (never invents defaults).
 * Empty arrays stay empty so the Worker honestly says no other colour/size exists.
 */
export function extractProductVariantSummary(product: Product): {
  colors: string[];
  sizes: string[];
} {
  const colorSet = new Set<string>();
  const sizeSet = new Set<string>();

  if (Array.isArray(product.colors)) {
    for (const c of product.colors as unknown[]) {
      const name = typeof c === 'string' ? c.trim() : String((c as { name?: string })?.name || '').trim();
      if (name) colorSet.add(name);
    }
  }
  if (Array.isArray(product.sizes)) {
    for (const s of product.sizes) {
      const label = String(s || '').trim();
      if (label) sizeSet.add(label);
    }
  }
  if (Array.isArray(product.variationAxes)) {
    for (const axis of product.variationAxes) {
      const kind = String(axis?.kind || axis?.typeName || '').toLowerCase();
      if (kind.includes('color') || kind.includes('colour') || kind.includes('রঙ') || kind.includes('কালার')) {
        for (const v of axis.values || []) {
          const val = String(v?.labelBn || v?.label || v?.labelEn || '').trim();
          if (val) colorSet.add(val);
        }
      }
      if (kind.includes('size') || kind.includes('সাইজ')) {
        for (const v of axis.values || []) {
          const val = String(v?.labelBn || v?.label || v?.labelEn || '').trim();
          if (val) sizeSet.add(val);
        }
      }
    }
  }

  return {
    colors: Array.from(colorSet),
    sizes: Array.from(sizeSet),
  };
}
