import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  ShieldCheck,
  CheckCircle,
  Truck,
  CreditCard,
  Eye,
  EyeOff,
  Home,
  Briefcase,
  AlertCircle,
  ArrowRight,
  Trash2,
  Copy,
  Check,
  Smartphone,
  Building,
  ShoppingCart,
  Plus,
  Banknote,
  Wallet,
  FileText,
  Loader2,
  MapPin,
  Pencil,
} from 'lucide-react';
import {
  Order,
  OrderItem,
  PaymentMethod,
  PaymentOptionType,
  DeliveryAddress,
  CustomerRecord,
  SiteSettings,
  PaymentGatewayConfig,
  Product,
  VariantLibraryType,
  ProductVariantAxis,
  IncompleteOrderRecord,
} from '../types';
import { BANGLADESH_LOCATIONS } from '../data/bangladeshData';
import {
  auth,
  saveCustomerToDB,
  getCustomersFromDB,
  checkIpBlockedForCheckout,
  upsertIncompleteOrderInDB,
  registerCustomerViaServer,
  syncGuestCustomerViaServer,
} from '../lib/firebase';
import { detectCustomerPublicIp, getCachedCustomerPublicIp, CHECKOUT_IP_BLOCKED_MESSAGE_BN } from '../utils/ipBlockSystem';
import {
  cleanBDPhoneNumber,
  isValidBDMobileNumber,
  getBDPhoneValidationError,
  normalizeBDPhoneNumber,
} from '../utils/phoneUtils';
import {
  buildPhoneCustomerId,
  isPseudoStaffCustomerId,
  normalizePhoneKey,
} from '../utils/customerPhoneIdentity';
import { classifyIncompleteProgressStage } from '../lib/landingPageHelpers';
import { resolvePageBlocks, type StorePageBlock } from '../utils/storePageBuilder';
import {
  OrderProtectionModal,
  type AdvanceConfirmationPayload,
} from './OrderProtectionModal';
import {
  evaluateOrderProtectionOnServer,
  getOrCreateOrderProtectionDeviceId,
  recordInvalidCheckoutAttemptOnServer,
} from '../lib/orderProtectionClient';
import {
  isGibberishOrTooShortAddress,
  type OrderProtectionAction,
  type OrderProtectionEvaluation,
} from '../utils/orderProtectionEngine';
import { useHistoryModal } from '../utils/navigationHistory';
import { getEmailValidationError } from '../utils/emailValidator';
import { registerCatalogProductSkus, trackPixelInitiateCheckout } from '../utils/pixelTracker';
import { getAttributionForOrder } from '../utils/attribution';
import { CartItemImage } from './CartItemImage';
import { isSameCartItem, sanitizeCart } from '../utils/cartUtils';
import { useLanguage } from '../context/LanguageContext';
import { OrderRestrictionModal, RestrictionReason } from './OrderRestrictionModal';
import { TurnstileWidget, verifyTurnstileToken } from './TurnstileWidget';
import {
  DEFAULT_VARIANT_TYPES,
  findMatchingProductVariant,
  formatOrderItemVariantLabel,
  formatVariantValueDisplay,
  isColorAxis,
  isSizeAxis,
  isVariantChoiceOutOfStock,
  resolveProductVariantSchema,
  resolveVariantColorHex,
} from '../utils/variantSystem';
import {
  getConfiguredDeliveryZones,
  computeUnifiedDeliveryCharge,
  resolveCartItemMaxStock,
} from '../utils/deliveryZoneHelper';
import { formatStorefrontUnavailableMessage } from '../utils/stockUtils';
import {
  evaluateMaintenanceRuntime,
  migrateMaintenanceSettings,
} from '../utils/maintenanceEngine';
import {
  clearPayVerifyPendingCheckout,
  createPayVerifyCheckoutSession,
  fetchPayVerifySessionStatus,
  readPayVerifyPendingCheckout,
  redirectToHostedPayVerify,
  usePayVerifyPublicNumbers,
  type PayVerifyCheckoutSessionResponse,
} from '../lib/integrationsApiClient';
import {
  getCheckoutEligibleGateways,
  matchPayVerifyMethodKey,
  resolveEffectivePaymentGateways,
  type EffectivePaymentGatewayConfig,
} from '../utils/payverifySyncHelper';
import { IntegrationLogo } from './admin/integrations/IntegrationLogo';
import { PayVerifyCheckoutModal } from './PayVerifyCheckoutModal';
import { resolveSurfacePaymentOptions } from '../utils/paymentOptionsMaster';
import { formatTaka } from '../utils/formatters';
import {
  dedupeAddressesForDisplay,
  findMatchingAddress,
  formatShortAddressLine,
  getAddressTypeLabel,
  maskPhoneForDisplay,
} from '../utils/addressUtils';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  cartItems: OrderItem[];
  fullCart?: OrderItem[];
  discountAmount: number;
  couponCode?: string;
  onOrderPlaced: (order: Order) => Promise<Order | void> | void;
  savedAddresses?: DeliveryAddress[];
  onAddAddress?: (addr: DeliveryAddress) => void;
  onUpdateAddress?: (addr: DeliveryAddress) => void;
  onDeleteAddress?: (id: string) => void;
  defaultInsideCityFee?: number;
  defaultOutsideCityFee?: number;
  currentCustomer?: CustomerRecord | null;
  onCustomerCreated?: (customer: CustomerRecord) => void;
  onRemoveItem?: (productId: string, targetVariant?: string) => void;
  onUpdateCartItem?: (productId: string, updates: Partial<OrderItem>, targetVariant?: string) => void;
  products?: Product[];
  variantTypes?: VariantLibraryType[];
  siteSettings?: SiteSettings;
  orderSource?: 'chatbot' | 'manual' | string;
  mode?: 'modal' | 'page';
  onBackToShopping?: () => void;
}

const DEFAULT_GATEWAYS: PaymentGatewayConfig[] = [
  {
    id: 'bkash',
    name: 'bKash',
    accountNumber: '01887713212',
    accountType: 'Personal',
    txType: 'Send Money',
    instructions:
      'Send Money from your bKash App or dial *247#. Enter your bKash mobile number and Transaction ID (TrxID) below.',
    isEnabled: true,
    assignedTo: 'all',
  },
  {
    id: 'nagad',
    name: 'Nagad',
    accountNumber: '01887713212',
    accountType: 'Merchant',
    txType: 'Payment',
    instructions:
      'Make Payment or Send Money from your Nagad App or dial *167#. Enter your mobile number and Transaction ID (TrxID) below.',
    isEnabled: true,
    assignedTo: 'all',
  },
  {
    id: 'rocket',
    name: 'Rocket',
    accountNumber: '',
    accountType: 'Personal',
    txType: 'Send Money',
    instructions:
      'Send Money from your Rocket App or dial *322#. Enter your Rocket account number and Transaction ID (TrxID) below.',
    isEnabled: false,
    assignedTo: 'all',
  },
];

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  cartItems,
  fullCart = [],
  discountAmount,
  couponCode,
  onOrderPlaced,
  savedAddresses = [],
  onAddAddress,
  onUpdateAddress,
  onDeleteAddress,
  defaultInsideCityFee = 60,
  defaultOutsideCityFee = 120,
  currentCustomer,
  onCustomerCreated,
  onRemoveItem,
  onUpdateCartItem,
  products = [],
  variantTypes = DEFAULT_VARIANT_TYPES,
  siteSettings,
  orderSource = 'manual',
  mode = 'modal',
  onBackToShopping,
}) => {
  const { t, language } = useLanguage();
  const isBn = language === 'bn';
  const { payverifyState } = usePayVerifyPublicNumbers();

  // Mid-checkout snapshot immutability (Part C.3)
  const lockedGatewayNumbersRef = useRef<Record<string, string>>({});
  const lockedPayverifySyncedAtRef = useRef<string | undefined>(undefined);
  const lockedSettingsUpdatedAtRef = useRef<string | undefined>(undefined);

  // Customer Details
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [guestPassword, setGuestPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [shouldCreateAccount, setShouldCreateAccount] = useState(false);

  const enrichOrderItem = (item: OrderItem): OrderItem => {
    const prod = (products || []).find((p) => p.id === item.productId);
    const schema = resolveProductVariantSchema(prod, variantTypes);

    let productImage =
      item.productImage && item.productImage.trim() !== '' && !item.productImage.startsWith('media://')
        ? item.productImage
        : (prod?.images?.[0] || prod?.colors?.[0]?.imageUrl || '');

    const attrs: Record<string, string> = { ...(item.variantAttributes || {}) };

    // Backfill attributes from legacy fields / variant string when structured attributes aren't present
    if (schema.axes.length > 0 && Object.keys(attrs).length === 0) {
      const tokens = String(item.variant || '')
        .split(/\s*[·\/|]\s*/)
        .map((s) => s.trim())
        .filter(Boolean);

      schema.axes.forEach((ax) => {
        if (isColorAxis(ax) && item.selectedColor) {
          attrs[ax.typeName] = item.selectedColor;
        } else if (isSizeAxis(ax) && item.selectedSize) {
          attrs[ax.typeName] = item.selectedSize;
        } else if (tokens.length > 0) {
          const matchedToken = tokens.find((tok) =>
            ax.values.some(
              (v) =>
                formatVariantValueDisplay(v, ax.unit, ax.kind).toLowerCase() === tok.toLowerCase() ||
                v.label.toLowerCase() === tok.toLowerCase()
            )
          );
          if (matchedToken) attrs[ax.typeName] = matchedToken;
        }

        // Only auto-pick first available option if item has no explicit variant/color/size at all
        if (!attrs[ax.typeName] && !item.variant && !item.selectedColor && !item.selectedSize && ax.values.length > 0) {
          const firstInStock = ax.values.find(
            (v) =>
              !isVariantChoiceOutOfStock(
                prod,
                ax.typeName,
                formatVariantValueDisplay(v, ax.unit, ax.kind),
                attrs,
                variantTypes
              )
          );
          const pick = firstInStock || ax.values[0];
          attrs[ax.typeName] = formatVariantValueDisplay(pick, ax.unit, ax.kind);
        }
      });
    }

    const colorAxis = schema.axes.find((ax) => isColorAxis(ax));
    const sizeAxis = schema.axes.find((ax) => isSizeAxis(ax));

    const resolvedColor =
      (colorAxis ? attrs[colorAxis.typeName] : undefined) || item.selectedColor;
    const resolvedSize =
      (sizeAxis ? attrs[sizeAxis.typeName] : undefined) || item.selectedSize;

    let selectedColorImage = item.selectedColorImage;
    if (colorAxis && resolvedColor) {
      const matchedVal = colorAxis.values.find(
        (v) =>
          formatVariantValueDisplay(v, colorAxis.unit, colorAxis.kind).toLowerCase() === resolvedColor.toLowerCase() ||
          v.label.toLowerCase() === resolvedColor.toLowerCase()
      );
      if (matchedVal?.imageUrl && matchedVal.imageUrl.trim() !== '') {
        selectedColorImage = matchedVal.imageUrl;
        if (!item.productImage || item.productImage.trim() === '' || item.productImage.startsWith('media://')) {
          productImage = matchedVal.imageUrl;
        }
      }
    }

    const variantEval =
      prod && Object.keys(attrs).length > 0
        ? findMatchingProductVariant(prod, attrs, variantTypes)
        : null;

    const resolvedVariantLabel =
      item.variant?.trim() ||
      (schema.axes.length > 0
        ? schema.axes.map((ax) => attrs[ax.typeName]).filter(Boolean).join(' · ')
        : [resolvedColor, resolvedSize].filter(Boolean).join(' · '));

    const resolvedPrice =
      item.price && item.price > 0
        ? item.price
        : variantEval?.effectivePrice || prod?.price || 0;

    const resolvedSku = String(item.sku || prod?.sku || '').trim();

    return {
      ...item,
      ...(resolvedSku ? { sku: resolvedSku } : {}),
      ...(resolvedColor ? { selectedColor: resolvedColor } : {}),
      ...(selectedColorImage ? { selectedColorImage } : {}),
      productImage,
      ...(resolvedSize ? { selectedSize: resolvedSize } : {}),
      ...(resolvedVariantLabel ? { variant: resolvedVariantLabel } : {}),
      ...(item.variantId || variantEval?.matchedVariant?.id
        ? { variantId: item.variantId || variantEval?.matchedVariant?.id }
        : {}),
      ...(Object.keys(attrs).length > 0 ? { variantAttributes: attrs } : {}),
      isPreOrder: Boolean(prod ? prod.isPreOrder : item.isPreOrder),
      price: resolvedPrice,
      total: resolvedPrice * (item.quantity || 1),
    };
  };

  // Internal sync for cart items with variation selection
  const [itemsList, setItemsList] = useState<OrderItem[]>(() => cartItems.map(enrichOrderItem));

  const prevIsOpenRef = useRef(false);
  const checkoutTrackedForOpenRef = useRef(false);

  // Initialize itemsList ONLY when the checkout modal transitions from closed to open
  useEffect(() => {
    if (!isOpen) {
      checkoutTrackedForOpenRef.current = false;
      prevIsOpenRef.current = false;
      return;
    }

    const initial = cartItems.map(enrichOrderItem);
    if (!prevIsOpenRef.current) {
      lockedGatewayNumbersRef.current = {};
      lockedPayverifySyncedAtRef.current = undefined;
      setPayverifyVerifiedResult(null);
      setPayverifyCheckoutOpen(false);
      setPayverifyCheckoutSession(null);
      setItemsList(initial);
    }

    // Track Meta / Google / TikTok InitiateCheckout once per checkout open when cart has items (never blocks guests waiting for settings)
    if (!checkoutTrackedForOpenRef.current && initial.length > 0) {
      checkoutTrackedForOpenRef.current = true;
      try {
        registerCatalogProductSkus(products);
        const checkoutTotal = initial.reduce((sum, item) => sum + item.price * item.quantity, 0);
        trackPixelInitiateCheckout(
          initial.map((i) => ({
            id: i.productId,
            productId: i.productId,
            sku: i.sku || products?.find((p) => p.id === i.productId)?.sku,
            name: i.productName,
            price: i.price,
            quantity: i.quantity,
          })),
          checkoutTotal,
          siteSettings
        );
      } catch (e) {
        console.error('[Meta Pixel] InitiateCheckout tracking error:', e);
      }
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, cartItems, products, siteSettings?.advertiserSettings?.meta?.enabled, siteSettings?.advertiserSettings?.meta?.pixelId]);

  // Non-destructive enricher for product images while modal is open
  useEffect(() => {
    if (isOpen && products && products.length > 0) {
      setItemsList((prevItems) => {
        if (prevItems.length === 0) return prevItems;
        let changed = false;
        const updated = prevItems.map((item) => {
          const prod = products.find((p) => p.id === item.productId);
          if (!prod) return item;
          let productImage = item.productImage;
          let selectedColorImage = item.selectedColorImage;

          if (prod.colors && prod.colors.length > 0) {
            const colorName = item.selectedColor || (item.variant ? item.variant.split('/')[0].trim() : '');
            const matchedColor = colorName ? prod.colors.find((c) => (c.name || '').trim().toLowerCase() === colorName.toLowerCase()) : undefined;
            if (matchedColor?.imageUrl && matchedColor.imageUrl.trim() !== '') {
              if (selectedColorImage !== matchedColor.imageUrl || productImage !== matchedColor.imageUrl) {
                selectedColorImage = matchedColor.imageUrl;
                productImage = matchedColor.imageUrl;
                changed = true;
              }
            }
          }

          if (!productImage || productImage.trim() === '' || productImage.startsWith('media://')) {
            productImage = selectedColorImage || prod.images?.[0] || prod.colors?.[0]?.imageUrl || item.productImage;
            changed = true;
          }
          return {
            ...item,
            selectedColorImage,
            productImage,
          };
        });
        return changed ? updated : prevItems;
      });
    }
  }, [products, isOpen]);

  // Calculate items in user's full cart that are not currently in this checkout order
  const otherCartItems = useMemo(() => {
    if (!fullCart || fullCart.length === 0) return [];
    const filtered = fullCart.filter(
      (cItem) => !itemsList.some((lItem) => isSameCartItem(lItem, cItem))
    );
    return sanitizeCart(filtered);
  }, [fullCart, itemsList]);

  const otherCartItemsTotal = useMemo(() => {
    return otherCartItems.reduce((acc, item) => acc + item.price * item.quantity, 0);
  }, [otherCartItems]);

  const handleAddAllCartItemsToCheckout = () => {
    if (otherCartItems.length === 0) return;
    setItemsList((prev) => {
      const combined = [...prev];
      for (const cItem of otherCartItems) {
        const idx = combined.findIndex((ci) => isSameCartItem(ci, cItem));
        if (idx >= 0) {
          combined[idx] = {
            ...combined[idx],
            quantity: combined[idx].quantity + cItem.quantity,
            total: (combined[idx].quantity + cItem.quantity) * combined[idx].price,
          };
        } else {
          combined.push(enrichOrderItem(cItem));
        }
      }
      return combined;
    });
  };

  const handleAddSingleCartItemToCheckout = (cItem: OrderItem) => {
    setItemsList((prev) => {
      const idx = prev.findIndex((ci) => isSameCartItem(ci, cItem));
      if (idx >= 0) {
        return prev.map((item, i) =>
          i === idx
            ? {
                ...item,
                quantity: item.quantity + cItem.quantity,
                total: (item.quantity + cItem.quantity) * item.price,
              }
            : item
        );
      }
      return [...prev, enrichOrderItem(cItem)];
    });
  };

  const handleSelectAxisValueForProduct = (
    itemIndex: number,
    axis: ProductVariantAxis,
    valueDisplay: string
  ) => {
    const existingItem = itemsList[itemIndex];
    if (!existingItem) return;

    const prod = (products || []).find((p) => p.id === existingItem.productId);
    const schema = resolveProductVariantSchema(prod, variantTypes);
    const prevVariant = existingItem.variant;

    const nextAttrs: Record<string, string> = {
      ...(existingItem.variantAttributes || {}),
      [axis.typeName]: valueDisplay,
    };

    const variantEval = findMatchingProductVariant(prod, nextAttrs, variantTypes);
    const nextVariantLabel = schema.axes
      .map((ax) => nextAttrs[ax.typeName])
      .filter(Boolean)
      .join(' · ');

    const colorAxis = schema.axes.find((ax) => isColorAxis(ax));
    const sizeAxis = schema.axes.find((ax) => isSizeAxis(ax));
    const nextColor = colorAxis ? nextAttrs[colorAxis.typeName] : existingItem.selectedColor;
    const nextSize = sizeAxis ? nextAttrs[sizeAxis.typeName] : existingItem.selectedSize;

    let nextColorImage = existingItem.selectedColorImage;
    let nextProductImage = existingItem.productImage;
    if (isColorAxis(axis)) {
      const valObj = axis.values.find(
        (v) =>
          formatVariantValueDisplay(v, axis.unit, axis.kind).toLowerCase() === valueDisplay.toLowerCase() ||
          v.label.toLowerCase() === valueDisplay.toLowerCase()
      );
      if (valObj?.imageUrl) {
        nextColorImage = valObj.imageUrl;
        nextProductImage = valObj.imageUrl;
      } else if (prod?.images?.[0]) {
        nextProductImage = prod.images[0];
      }
    }

    const nextPrice = variantEval.effectivePrice || existingItem.price;
    const updates: OrderItem = {
      ...existingItem,
      variantAttributes: nextAttrs,
      variant: nextVariantLabel || valueDisplay,
      selectedVariation: nextVariantLabel || valueDisplay,
      ...(variantEval.matchedVariant?.id ? { variantId: variantEval.matchedVariant.id } : {}),
      ...(nextColor ? { selectedColor: nextColor } : {}),
      ...(nextColorImage ? { selectedColorImage: nextColorImage } : {}),
      ...(nextSize ? { selectedSize: nextSize } : {}),
      productImage: nextProductImage,
      price: nextPrice,
      total: nextPrice * existingItem.quantity,
    };

    setItemsList((prev) => prev.map((it, idx) => (idx === itemIndex ? updates : it)));
    if (onUpdateCartItem) {
      onUpdateCartItem(existingItem.productId, updates, prevVariant);
    }
  };

  const handleUpdateItemQuantity = (productId: string, newQty: number, itemIndex?: number) => {
    if (newQty < 1) return;
    const existingItem =
      itemIndex !== undefined
        ? itemsList[itemIndex]
        : itemsList.find((item) => item.productId === productId);
    if (!existingItem) return;

    const maxStock = resolveCartItemMaxStock(existingItem, products);
    const cappedQty = maxStock !== null && maxStock > 0 ? Math.min(newQty, maxStock) : newQty;
    if (cappedQty === existingItem.quantity) return;

    const updates: OrderItem = {
      ...existingItem,
      quantity: cappedQty,
      total: existingItem.price * cappedQty,
    };

    setItemsList((prev) =>
      prev.map((item, idx) =>
        (itemIndex !== undefined ? idx === itemIndex : item.productId === productId)
          ? updates
          : item
      )
    );

    if (onUpdateCartItem) {
      onUpdateCartItem(existingItem.productId, updates, existingItem.variant);
    }
  };

  const handleRemoveProductItem = (productId: string, itemIndex?: number) => {
    if (itemsList.length <= 1) return;
    const targetItem =
      itemIndex !== undefined
        ? itemsList[itemIndex]
        : itemsList.find((item) => item.productId === productId);
    const removedId = targetItem?.productId || productId;
    const removedVariant = targetItem?.variant;

    setItemsList((prev) =>
      prev.filter((_, idx) =>
        itemIndex !== undefined ? idx !== itemIndex : prev[idx].productId !== productId
      )
    );
    if (onRemoveItem) {
      onRemoveItem(removedId, removedVariant);
    }
  };

  // Delivery Address
  const [deliveryName, setDeliveryName] = useState('');
  const [deliveryMobile, setDeliveryMobile] = useState('');
  const [division, setDivision] = useState('Dhaka');
  const [district, setDistrict] = useState('Dhaka');
  const [upazila, setUpazila] = useState('Dhanmondi');
  const [area, setArea] = useState('');
  const [houseRoad, setHouseRoad] = useState('');
  const [fullAddress, setFullAddress] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [deliverySpecialNote, setDeliverySpecialNote] = useState('');
  const [preferredDeliveryTime, setPreferredDeliveryTime] = useState('');
  const [showOrderNote, setShowOrderNote] = useState(false);

  // Store Design Checkout blocks (mandatory fields always enabled; optional fields & order controlled by owner)
  const checkoutBlocks = useMemo(
    () => resolvePageBlocks('checkout', siteSettings),
    [siteSettings]
  );
  const enabledCheckoutBlocks = useMemo(
    () => checkoutBlocks.filter((b) => b.mandatory || b.enabled !== false),
    [checkoutBlocks]
  );
  const showDivisionField = useMemo(
    () => checkoutBlocks.some((b) => b.type === 'checkout_division' && b.enabled !== false),
    [checkoutBlocks]
  );
  const showDistrictField = useMemo(
    () => checkoutBlocks.some((b) => b.type === 'checkout_district' && b.enabled !== false),
    [checkoutBlocks]
  );
  const showThanaField = useMemo(
    () => checkoutBlocks.some((b) => b.type === 'checkout_thana' && b.enabled !== false),
    [checkoutBlocks]
  );
  const showEmailField = useMemo(
    () => checkoutBlocks.some((b) => b.type === 'checkout_email' && b.enabled !== false),
    [checkoutBlocks]
  );
  const phoneBlock = useMemo(
    () => checkoutBlocks.find((b) => b.type === 'checkout_phone'),
    [checkoutBlocks]
  );
  const shouldValidateBdPhone = phoneBlock?.validateBdPhone !== false;

  // Delivery method
  const [selectedDeliveryMethod, setSelectedDeliveryMethod] = useState<'inside' | 'sub_dhaka' | 'outside' | 'express'>(() => {
    try {
      const saved = localStorage.getItem('kenax_cart_delivery_area');
      if (saved === 'outside') return 'outside';
      if (saved === 'inside') return 'inside';
    } catch {}
    return 'inside';
  });

  // Payment Options & Gateways
  const [paymentOptionType, setPaymentOptionType] = useState<PaymentOptionType>(() => {
    const initial = resolveSurfacePaymentOptions(siteSettings);
    if (initial.codAllowed) return 'cod';
    if (initial.deliveryOnlyAllowed) return 'delivery_only';
    if (initial.fullAllowed) return 'full';
    return 'cod';
  });
  const [selectedGatewayId, setSelectedGatewayId] = useState<string>('bkash');
  const [senderMobile, setSenderMobile] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [copiedNumber, setCopiedNumber] = useState(false);
  const [payverifyCheckoutOpen, setPayverifyCheckoutOpen] = useState(false);
  const [payverifyCheckoutSession, setPayverifyCheckoutSession] =
    useState<PayVerifyCheckoutSessionResponse | null>(null);
  const [payverifySessionLoading, setPayverifySessionLoading] = useState(false);
  const [payverifyVerifiedResult, setPayverifyVerifiedResult] = useState<{
    sessionId: string;
    receivingNumber: string;
    syncedAt?: string;
    verified: boolean;
    messageBn?: string;
  } | null>(null);
  const placeOrderRef = useRef<any>(null);
  const payverifyReturnHandledRef = useRef(false);

  // Hosted PayVerify return: restore draft, verify session status server-side,
  // complete order ONLY when PayVerify says paid. Never fake success.
  useEffect(() => {
    if (!isOpen || payverifyReturnHandledRef.current) return;
    const pending = readPayVerifyPendingCheckout();
    if (!pending?.sessionId || pending.surface !== 'checkout') return;
    const isReturn = new URLSearchParams(window.location.search).has('payverifyReturn');
    if (!isReturn) return;
    payverifyReturnHandledRef.current = true;
    const d = pending.draft || {};
    if (d.customerName) setCustomerName(d.customerName);
    if (d.customerMobile) setCustomerMobile(d.customerMobile);
    if (d.customerEmail) setCustomerEmail(d.customerEmail);
    if (d.deliveryName) setDeliveryName(d.deliveryName);
    if (d.deliveryMobile) setDeliveryMobile(d.deliveryMobile);
    if (d.division) setDivision(d.division);
    if (d.district) setDistrict(d.district);
    if (d.upazila) setUpazila(d.upazila);
    if (d.area) setArea(d.area);
    if (d.houseRoad) setHouseRoad(d.houseRoad);
    if (d.fullAddress) setFullAddress(d.fullAddress);
    if (d.postalCode) setPostalCode(d.postalCode);
    if (d.selectedDeliveryMethod) setSelectedDeliveryMethod(d.selectedDeliveryMethod);
    if (pending.paymentOptionType) setPaymentOptionType(pending.paymentOptionType);
    if (pending.gatewayId) setSelectedGatewayId(pending.gatewayId);
    (async () => {
      const st = await fetchPayVerifySessionStatus(String(pending.sessionId));
      try { window.history.replaceState({}, '', window.location.pathname); } catch {}
      if (st?.status === 'paid' || st?.verified) {
        const doneKey = `kenax_pv_done_${pending.sessionId}`;
        if (sessionStorage.getItem(doneKey)) { clearPayVerifyPendingCheckout(); return; }
        sessionStorage.setItem(doneKey, '1');
        clearPayVerifyPendingCheckout();
        const sender = String(st.sender || d.deliveryMobile || d.customerMobile || '');
        const trx = String(st.trxId || pending.sessionId);
        setSenderMobile(sender); setTransactionId(trx);
        setTimeout(() => placeOrderRef.current?.({
          skipWarningConfirmation: true,
          forcedAdvance: {
            paymentOptionType: pending.paymentOptionType === 'full' ? 'full' : 'delivery_only',
            gatewayId: pending.gatewayId || 'bkash',
            gatewayName: pending.methodName || st.methodName || 'bKash',
            senderMobile: sender,
            transactionId: trx,
            receivingNumber: st.receivingNumber || pending.receivingNumber,
            payverifyPaymentId: String(pending.sessionId),
            advancePaidVerified: true,
          },
        }), 350);
      } else {
        clearPayVerifyPendingCheckout();
        setErrors((prev) => ({ ...prev, general: t('PayVerify পেমেন্ট সম্পূর্ণ হয়নি — আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।', 'PayVerify payment was not completed — try again or choose Cash on Delivery.') }));
      }
    })();
  }, [isOpen]);

  // Active Order Protection enforcement state (only populated when a rule matches this customer)
  const [protectionRestrictedAction, setProtectionRestrictedAction] =
    useState<OrderProtectionAction | null>(null);
  const [protectionModal, setProtectionModal] = useState<{
    isOpen: boolean;
    evaluation: OrderProtectionEvaluation | null;
  }>({
    isOpen: false,
    evaluation: null,
  });

  // Unified master payment options (shared across Checkout & Landing Pages)
  const surfacePaymentOptions = resolveSurfacePaymentOptions(siteSettings, {
    protectionRestrictedAction,
  });
  const effectiveCodAllowed = surfacePaymentOptions.codAllowed;
  const effectiveFullAllowed = surfacePaymentOptions.fullAllowed;
  const effectiveDeliveryAllowed = surfacePaymentOptions.deliveryOnlyAllowed;

  const allowedOptionsCount =
    (effectiveCodAllowed ? 1 : 0) +
    (effectiveDeliveryAllowed ? 1 : 0) +
    (effectiveFullAllowed ? 1 : 0);

  const isCodOnlyMode =
    allowedOptionsCount === 1 &&
    effectiveCodAllowed &&
    !effectiveDeliveryAllowed &&
    !effectiveFullAllowed;
  const isSingleAdvanceOnlyMode =
    allowedOptionsCount === 1 &&
    !effectiveCodAllowed &&
    (effectiveDeliveryAllowed || effectiveFullAllowed);
  const showPaymentPicker = allowedOptionsCount >= 2;

  const resolvedPaymentOptionType: PaymentOptionType = isCodOnlyMode
    ? 'cod'
    : isSingleAdvanceOnlyMode
    ? effectiveDeliveryAllowed
      ? 'delivery_only'
      : 'full'
    : paymentOptionType;

  const paymentGridCols =
    allowedOptionsCount <= 1
      ? 'grid-cols-1'
      : allowedOptionsCount === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-3';

  // Automatically switch paymentOptionType if currently selected option is unticked/disabled in admin settings
  useEffect(() => {
    if (paymentOptionType === 'cod' && !effectiveCodAllowed) {
      if (effectiveDeliveryAllowed) setPaymentOptionType('delivery_only');
      else if (effectiveFullAllowed) setPaymentOptionType('full');
    } else if (paymentOptionType === 'delivery_only' && !effectiveDeliveryAllowed) {
      if (effectiveCodAllowed) setPaymentOptionType('cod');
      else if (effectiveFullAllowed) setPaymentOptionType('full');
    } else if (paymentOptionType === 'full' && !effectiveFullAllowed) {
      if (effectiveCodAllowed) setPaymentOptionType('cod');
      else if (effectiveDeliveryAllowed) setPaymentOptionType('delivery_only');
    }
  }, [effectiveCodAllowed, effectiveFullAllowed, effectiveDeliveryAllowed, paymentOptionType]);

  // Validation state
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileRequired, setTurnstileRequired] = useState(false);
  const [turnstileReset, setTurnstileReset] = useState(0);

  // Restriction Contact Modal State (for Blocked IP, Duplicate Orders, Low Success Rate)
  const [restrictionModal, setRestrictionModal] = useState<{
    isOpen: boolean;
    reason: RestrictionReason;
    customMessage?: string;
    customerPhone?: string;
  }>({
    isOpen: false,
    reason: 'blocked_ip',
  });

  useHistoryModal(
    restrictionModal.isOpen,
    () => setRestrictionModal((prev) => ({ ...prev, isOpen: false })),
    'checkout-order-restriction'
  );

  // Address presets
  const [selectedAddressPreset, setSelectedAddressPreset] = useState<string>('custom');
  const [newAddressLabel, setNewAddressLabel] = useState<'Home' | 'Office' | 'Other'>('Home');
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [confirmDeleteAddressId, setConfirmDeleteAddressId] = useState<string | null>(null);
  const [addressActionNotice, setAddressActionNotice] = useState<{
    type: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  const visibleSavedAddresses = useMemo(
    () => dedupeAddressesForDisplay(savedAddresses || []),
    [savedAddresses]
  );

  // Quiet Incomplete Order Lead Capture Session (Store Checkout -> /incompleteOrders)
  const createSessionState = () => {
    const sk = `inc_store_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    return {
      id: sk,
      sessionKey: sk,
      createdAt: new Date().toISOString(),
      completed: false,
      hasCaptured: false,
    };
  };
  const incompleteSessionRef = useRef(createSessionState());
  const cachedCheckoutIpRef = useRef<string>('');
  const userTouchedCheckoutFormRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      incompleteSessionRef.current = createSessionState();
      userTouchedCheckoutFormRef.current = false;
      if (!cachedCheckoutIpRef.current) {
        const cached = getCachedCustomerPublicIp();
        if (cached) {
          cachedCheckoutIpRef.current = cached;
        } else {
          detectCustomerPublicIp()
            .then((ip) => {
              if (ip) cachedCheckoutIpRef.current = ip;
            })
            .catch(() => {});
        }
      }
    }
  }, [isOpen]);

  const fillFormFromAddress = (
    addr: DeliveryAddress,
    fallbackName = '',
    fallbackMobile = ''
  ) => {
    const resolvedName = String(addr.recipientName || addr.fullName || fallbackName || '').trim();
    const resolvedPhone = String(addr.recipientPhone || addr.mobileNumber || fallbackMobile || '').trim();
    setSelectedAddressPreset(addr.id || '');
    setCustomerName(resolvedName);
    setDeliveryName(resolvedName);
    setCustomerMobile(resolvedPhone);
    setDeliveryMobile(resolvedPhone);
    if (addr.division) setDivision(addr.division);
    if (addr.district) setDistrict(addr.district);
    if (addr.upazila) setUpazila(addr.upazila);
    setArea(addr.area || '');
    setHouseRoad(addr.houseRoad || '');
    setFullAddress(addr.fullAddress || '');
    setPostalCode(addr.postalCode || '');
  };

  // Track whether the default saved address has already been applied for this checkout open session
  const prefilledForOpenSessionRef = useRef(false);
  useEffect(() => {
    if (!isOpen) {
      prefilledForOpenSessionRef.current = false;
      return;
    }
    if (userTouchedCheckoutFormRef.current) return;

    const sourceAddrs =
      visibleSavedAddresses.length > 0
        ? visibleSavedAddresses
        : currentCustomer
          ? dedupeAddressesForDisplay(currentCustomer.savedAddresses || [])
          : [];
    const defaultAddr = sourceAddrs.find((a) => a.isDefault) || sourceAddrs[0];

    if (defaultAddr) {
      fillFormFromAddress(
        defaultAddr,
        currentCustomer?.name || '',
        currentCustomer?.mobile || ''
      );
      if (currentCustomer?.email) setCustomerEmail(currentCustomer.email);
      prefilledForOpenSessionRef.current = true;
    } else if (currentCustomer && !prefilledForOpenSessionRef.current) {
      setCustomerName(currentCustomer.name || '');
      setCustomerEmail(currentCustomer.email || '');
      setCustomerMobile(currentCustomer.mobile || '');
      setDeliveryName(currentCustomer.name || '');
      setDeliveryMobile(currentCustomer.mobile || '');
      prefilledForOpenSessionRef.current = true;
    }
  }, [currentCustomer, visibleSavedAddresses, isOpen]);

  const initialDistrictSyncSkippedRef = useRef(false);
  // Auto-calculate delivery fee based on division/district
  useEffect(() => {
    if (!initialDistrictSyncSkippedRef.current) {
      initialDistrictSyncSkippedRef.current = true;
      try {
        const saved = localStorage.getItem('kenax_cart_delivery_area');
        if (saved === 'outside' || saved === 'inside') {
          setSelectedDeliveryMethod(saved);
          return;
        }
      } catch {}
    }
    if (district.toLowerCase().includes('dhaka')) {
      setSelectedDeliveryMethod('inside');
    } else {
      setSelectedDeliveryMethod('outside');
    }
  }, [district]);

  // When division changes, update district to first available
  const handleDivisionChange = (newDivision: string) => {
    setDivision(newDivision);
    const districts = Object.keys(BANGLADESH_LOCATIONS[newDivision]?.districts || {});
    if (districts.length > 0) {
      const firstDistrict = districts[0];
      setDistrict(firstDistrict);
      const upazilas = BANGLADESH_LOCATIONS[newDivision]?.districts[firstDistrict]?.upazilas || [];
      setUpazila(upazilas[0] || '');
    }
  };

  // When district changes, update upazila
  const handleDistrictChange = (newDistrict: string) => {
    setDistrict(newDistrict);
    const upazilas = BANGLADESH_LOCATIONS[division]?.districts[newDistrict]?.upazilas || [];
    setUpazila(upazilas[0] || '');
  };

  // Handle Preset Address Selection from actual saved addresses
  const applyPresetAddress = (addr: DeliveryAddress) => {
    userTouchedCheckoutFormRef.current = true;
    setEditingAddressId(null);
    setConfirmDeleteAddressId(null);
    setAddressActionNotice(null);
    fillFormFromAddress(addr, customerName, customerMobile);
  };

  const handleSaveCurrentAddress = () => {
    const trimmedFull = fullAddress.trim();
    if (trimmedFull.length < 3) {
      setAddressActionNotice({
        type: 'error',
        text: t('সম্পূর্ণ ঠিকানা লিখুন।', 'Please enter the full address.'),
      });
      return;
    }

    const candidate: DeliveryAddress = {
      id: editingAddressId || `addr-${Date.now()}`,
      label: newAddressLabel,
      fullName: (deliveryName || customerName).trim(),
      recipientName: (deliveryName || customerName).trim() || t('ক্রেতা', 'Customer'),
      mobileNumber: (deliveryMobile || customerMobile).trim(),
      recipientPhone: (deliveryMobile || customerMobile).trim(),
      division,
      district,
      upazila,
      area: area.trim(),
      houseRoad: houseRoad.trim(),
      fullAddress: trimmedFull,
      postalCode: postalCode.trim() || undefined,
      isDefault:
        editingAddressId
          ? Boolean(savedAddresses.find((a) => a.id === editingAddressId)?.isDefault)
          : visibleSavedAddresses.length === 0,
    };

    if (editingAddressId && onUpdateAddress) {
      const otherAddrs = savedAddresses.filter((a) => a.id !== editingAddressId);
      const dupMatch = findMatchingAddress(otherAddrs, candidate);
      if (dupMatch) {
        const displayMatch =
          visibleSavedAddresses.find((a) => a.id === dupMatch.id) || dupMatch;
        applyPresetAddress(displayMatch);
        setAddressActionNotice({
          type: 'info',
          text: 'এই ঠিকানা আগেই সেভ করা আছে',
        });
        return;
      }
      onUpdateAddress(candidate);
      setSelectedAddressPreset(candidate.id || '');
      setEditingAddressId(null);
      setAddressActionNotice({
        type: 'success',
        text: t('ঠিকানা আপডেট হয়েছে', 'Address updated'),
      });
      return;
    }

    if (!onAddAddress) return;
    const existingMatch = findMatchingAddress(savedAddresses, candidate);
    if (existingMatch) {
      const displayMatch =
        visibleSavedAddresses.find((a) => a.id === existingMatch.id) ||
        findMatchingAddress(visibleSavedAddresses, candidate) ||
        existingMatch;
      setEditingAddressId(null);
      setConfirmDeleteAddressId(null);
      fillFormFromAddress(displayMatch, customerName, customerMobile);
      setAddressActionNotice({
        type: 'info',
        text: 'এই ঠিকানা আগেই সেভ করা আছে',
      });
      return;
    }

    onAddAddress(candidate);
    setSelectedAddressPreset(candidate.id || '');
    setAddressActionNotice({
      type: 'success',
      text: t('ঠিকানা সেভ হয়েছে', 'Address saved'),
    });
  };

  const subtotal = itemsList.reduce((acc, item) => acc + item.price * item.quantity, 0);

  const configuredZones = getConfiguredDeliveryZones(siteSettings);
  const insideZoneConfig =
    configuredZones.find((z) => z.id === 'inside_dhaka' || z.name.toLowerCase().includes('inside dhaka')) ||
    { id: 'inside_dhaka', name: 'Inside Dhaka', charge: siteSettings?.deliveryInsideDhaka ?? siteSettings?.insideDhakaDeliveryFee ?? defaultInsideCityFee, deliveryTime: '24-48 Hours' };
  const subDhakaZoneConfig =
    configuredZones.find((z) => z.id === 'sub_dhaka' || z.name.toLowerCase().includes('sub-dhaka') || z.name.toLowerCase().includes('adjacent'));
  const outsideZoneConfig =
    configuredZones.find((z) => z.id === 'outside_dhaka' || z.name.toLowerCase().includes('outside dhaka')) ||
    { id: 'outside_dhaka', name: 'Outside Dhaka', charge: siteSettings?.deliveryOutsideDhaka ?? siteSettings?.outsideDhakaDeliveryFee ?? defaultOutsideCityFee, deliveryTime: '2-3 Days' };

  const activeZoneConfig =
    selectedDeliveryMethod === 'inside'
      ? insideZoneConfig
      : selectedDeliveryMethod === 'sub_dhaka' && subDhakaZoneConfig
      ? subDhakaZoneConfig
      : outsideZoneConfig;

  // Free delivery threshold or per-product Free Delivery override (applies to ALL zones when threshold is met)
  const allItemsFreeDelivery =
    itemsList.length > 0 &&
    itemsList.every((item) => {
      const prod = products.find((p) => p.id === item.productId);
      return Boolean(prod?.freeDelivery);
    });

  const unifiedDeliveryCalc = computeUnifiedDeliveryCharge({
    subtotal,
    zoneCharge: Number(activeZoneConfig.charge),
    allItemsFreeDelivery,
    siteSettings,
  });
  const deliveryCharge = unifiedDeliveryCalc.charge;

  const finalTotal = Math.max(0, subtotal - discountAmount + deliveryCharge);

  // Quietly capture abandoned/partial Store Checkout leads (debounced ~650ms, never blocks submit or IP lookup)
  useEffect(() => {
    if (!isOpen || incompleteSessionRef.current.completed) return;
    if (itemsList.length === 0) return;
    const rawName = (deliveryName || customerName || '').trim();
    const rawMobile = (deliveryMobile || customerMobile || '').trim();
    const rawAddr = (fullAddress || '').trim();
    if (rawName.length < 2 && rawMobile.replace(/[^0-9]/g, '').length < 4 && rawAddr.length < 4) return;

    const timer = window.setTimeout(() => {
      if (incompleteSessionRef.current.completed) return;
      const ip = cachedCheckoutIpRef.current || getCachedCustomerPublicIp();
      if (ip && !cachedCheckoutIpRef.current) {
        cachedCheckoutIpRef.current = ip;
      }

      const firstItem = itemsList[0];
      const totalQty = itemsList.reduce((sum, it) => sum + (it.quantity || 1), 0);
      const variantSummary = itemsList
        .map((it) => it.variant || [it.selectedColor, it.selectedSize].filter(Boolean).join(' · '))
        .filter(Boolean)
        .join(', ');

      const leadPayload: IncompleteOrderRecord = {
        id: incompleteSessionRef.current.id,
        sessionKey: incompleteSessionRef.current.sessionKey,
        customerName: rawName,
        customerMobile: rawMobile,
        fullAddress: rawAddr,
        division,
        district,
        upazila,
        zoneId: activeZoneConfig.id,
        sourceType: 'store',
        landingPageName: 'স্টোর',
        productId: firstItem?.productId,
        productName:
          itemsList.length > 1
            ? `${firstItem?.productName || 'পণ্য'} (+${itemsList.length - 1})`
            : firstItem?.productName,
        variantSummary: variantSummary || undefined,
        quantity: totalQty,
        estimatedTotal: finalTotal,
        items: itemsList,
        ...(ip ? { customerIp: ip } : {}),
        progressStage: classifyIncompleteProgressStage({
          customerName: rawName,
          customerMobile: rawMobile,
          fullAddress: rawAddr,
        }),
        status: 'abandoned',
        createdAt: incompleteSessionRef.current.createdAt,
        updatedAt: new Date().toISOString(),
      };

      incompleteSessionRef.current.hasCaptured = true;
      upsertIncompleteOrderInDB(leadPayload).catch(() => {});
    }, 650);

    return () => window.clearTimeout(timer);
  }, [
    isOpen,
    deliveryName,
    customerName,
    deliveryMobile,
    customerMobile,
    fullAddress,
    division,
    district,
    upazila,
    activeZoneConfig.id,
    itemsList,
    finalTotal,
  ]);

  // Gateways lookup dynamically merged with PayVerify (single source of truth when connected) and locked for open checkout session
  const { activeGateways, currentGateway } = useMemo(() => {
    const rawGateways =
      siteSettings?.paymentGateways && siteSettings.paymentGateways.length > 0
        ? siteSettings.paymentGateways
        : payverifyState?.connected
        ? []
        : DEFAULT_GATEWAYS;

    const manualBaseGateways: PaymentGatewayConfig[] = rawGateways.map((g) => {
      let accNum = g.accountNumber;
      let accType = g.accountType;
      const txType = g.txType;
      if (!payverifyState?.connected) {
        if (g.id === 'bkash' || g.name.toLowerCase().includes('bkash')) {
          accNum = g.accountNumber || siteSettings?.bkashNumber || accNum;
          accType = g.accountType || (siteSettings?.bkashType as any) || accType;
        } else if (g.id === 'nagad' || g.name.toLowerCase().includes('nagad')) {
          accNum = g.accountNumber || siteSettings?.nagadNumber || accNum;
          accType = g.accountType || (siteSettings?.nagadType as any) || accType;
        } else if (g.id === 'rocket' || g.name.toLowerCase().includes('rocket')) {
          accNum = g.accountNumber || siteSettings?.rocketNumber || accNum;
        }
      }
      return {
        ...g,
        accountNumber: accNum,
        accountType: accType,
        txType,
        isEnabled: g.isEnabled !== false,
      };
    });

    const effective = resolveEffectivePaymentGateways(manualBaseGateways, payverifyState);

    if (lockedSettingsUpdatedAtRef.current !== siteSettings?.paymentGatewaysUpdatedAt) {
      lockedGatewayNumbersRef.current = {};
      lockedSettingsUpdatedAtRef.current = siteSettings?.paymentGatewaysUpdatedAt;
    }

    // Snapshot lock for open checkout session (Part C.3)
    const snapshotted: EffectivePaymentGatewayConfig[] = effective.map((gw) => {
      if (isOpen) {
        if (lockedGatewayNumbersRef.current[gw.id]) {
          return {
            ...gw,
            accountNumber: lockedGatewayNumbersRef.current[gw.id],
            isEnabled: true,
            payverifyHasNumber: true,
          };
        }
        if (gw.accountNumber && gw.isEnabled !== false) {
          lockedGatewayNumbersRef.current[gw.id] = gw.accountNumber;
        }
      }
      return gw;
    });

    if (isOpen && !lockedPayverifySyncedAtRef.current && payverifyState?.lastSyncedAt) {
      lockedPayverifySyncedAtRef.current = payverifyState.lastSyncedAt;
    }

    const eligibleAll = getCheckoutEligibleGateways(snapshotted);
    const matching = eligibleAll.filter((g) => {
      if (!g.assignedTo || g.assignedTo === 'all') return true;
      return g.assignedTo === resolvedPaymentOptionType;
    });
    const activeList = matching.length > 0 ? matching : eligibleAll;
    const current =
      activeList.find((g) => g.id === selectedGatewayId) || activeList[0] || eligibleAll[0];

    return {
      activeGateways: activeList,
      currentGateway: current,
    };
  }, [siteSettings, payverifyState, isOpen, resolvedPaymentOptionType, selectedGatewayId]);

  useEffect(() => {
    if (
      isOpen &&
      activeGateways.length > 0 &&
      !activeGateways.some((g) => g.id === selectedGatewayId)
    ) {
      setSelectedGatewayId(activeGateways[0].id);
    }
  }, [isOpen, activeGateways, selectedGatewayId]);

  if (!isOpen) return null;

  // Amount payable right now
  const advanceAmountPayable =
    resolvedPaymentOptionType === 'cod'
      ? 0
      : resolvedPaymentOptionType === 'delivery_only'
      ? deliveryCharge
      : finalTotal;

  // Amount due on delivery
  const dueOnDelivery =
    resolvedPaymentOptionType === 'cod'
      ? finalTotal
      : resolvedPaymentOptionType === 'delivery_only'
      ? Math.max(0, finalTotal - deliveryCharge)
      : 0;

  const isPayVerifyConnected = Boolean(payverifyState?.connected);
  const isPayVerifyAdvanceMode =
    isPayVerifyConnected &&
    !isCodOnlyMode &&
    resolvedPaymentOptionType !== 'cod' &&
    advanceAmountPayable > 0;

  const handleCopyNumber = (num: string) => {
    navigator.clipboard.writeText(num);
    setCopiedNumber(true);
    setTimeout(() => setCopiedNumber(false), 2000);
  };

  const buildPayVerifyPendingDraft = (gatewayId: string) => ({
    surface: 'checkout',
    paymentOptionType: resolvedPaymentOptionType === 'full' ? 'full' : 'delivery_only',
    gatewayId,
    draft: { customerName, customerMobile, customerEmail, deliveryName, deliveryMobile, division, district, upazila, area, houseRoad, fullAddress, postalCode, selectedDeliveryMethod },
  });

  const handleOpenPayVerifyCheckout = async (gatewayOverride?: EffectivePaymentGatewayConfig) => {
    const targetGw = gatewayOverride || currentGateway;
    const pvMethodKey =
      targetGw?.payverifyMethodKey || (targetGw ? matchPayVerifyMethodKey(targetGw) : null);
    if (!targetGw || !pvMethodKey || !targetGw.accountNumber) {
      setErrors((prev) => ({
        ...prev,
        general: t(
          'PayVerify-তে এখনো কোনো পেমেন্ট নম্বর সেট করা হয়নি। অনুগ্রহ করে ক্যাশ অন ডেলিভারি বেছে নিন।',
          'No receiving payment number is configured in PayVerify yet. Please use Cash on Delivery.'
        ),
      }));
      return;
    }
    setErrors((prev) => {
      const next = { ...prev };
      delete next.general;
      return next;
    });
    setPayverifySessionLoading(true);
    try {
      const session = await createPayVerifyCheckoutSession({
        method: pvMethodKey,
        methodName: targetGw.name,
        amount: advanceAmountPayable,
        accountType: targetGw.accountType,
        txType: targetGw.txType,
        customerPhone: cleanBDPhoneNumber(deliveryMobile || customerMobile),
        buyerName: deliveryName || customerName,
        buyerEmail: customerEmail,
        snapshotReceivingNumber: targetGw.accountNumber,
      });
      if (gatewayOverride) {
        setSelectedGatewayId(gatewayOverride.id);
      }
      if (redirectToHostedPayVerify(session, buildPayVerifyPendingDraft(targetGw.id))) return;
      setPayverifyCheckoutSession(session);
      setPayverifyCheckoutOpen(true);
    } catch (err: any) {
      setErrors((prev) => ({
        ...prev,
        general:
          err?.message ||
          t(
            'PayVerify সার্ভারের সাথে এই মুহূর্তে সংযোগ স্থাপন করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।',
            'Unable to connect to PayVerify right now. Please try again later or choose Cash on Delivery.'
          ),
      }));
    } finally {
      setPayverifySessionLoading(false);
    }
  };

  // Validate fields per instructions
  const validateForm = (forcedAdvanceOverride?: AdvanceConfirmationPayload) => {
    const errs: Record<string, string> = {};

    const nameToValidate = (deliveryName || customerName).trim();
    if (!nameToValidate) {
      errs.name = t('আপনার পুরো নাম লিখুন', 'Please enter your full name');
    }

    const rawMobileInput = (deliveryMobile || customerMobile || '').trim();
    const mobileToValidate = shouldValidateBdPhone ? cleanBDPhoneNumber(rawMobileInput) : rawMobileInput;
    if (!mobileToValidate) {
      errs.mobile = t('একটি সঠিক মোবাইল নম্বর দিন', 'Please enter a valid mobile number');
    } else if (shouldValidateBdPhone && !isValidBDMobileNumber(mobileToValidate)) {
      errs.mobile = t(
        'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (০১৩ থেকে ০১৯ দিয়ে শুরু)',
        getBDPhoneValidationError(mobileToValidate) || 'Enter a valid 11-digit mobile number starting with 013 to 019'
      );
    }

    // Only default location fields that are enabled in Store Design → Checkout; disabled selectors are never required
    if (showDivisionField && !division) {
      setDivision('Dhaka');
    }
    if (showDistrictField && !district) {
      setDistrict(
        selectedDeliveryMethod === 'inside'
          ? 'Dhaka'
          : selectedDeliveryMethod === 'sub_dhaka'
          ? 'Sub-Dhaka'
          : 'Outside Dhaka'
      );
    }
    if (showThanaField && !upazila) {
      setUpazila(
        selectedDeliveryMethod === 'inside'
          ? 'Dhaka City'
          : selectedDeliveryMethod === 'sub_dhaka'
          ? 'Sub-Dhaka'
          : 'General'
      );
    }

    // Guest email and password check - smart fallback for fast-checkout or explicit account creation
    if (!currentCustomer) {
      if (shouldCreateAccount) {
        if (!customerEmail || !customerEmail.trim()) {
          errs.email = t('ইমেইল অ্যাড্রেস লিখুন', 'Please enter your email address');
        } else {
          const emailValidationError = getEmailValidationError(customerEmail);
          if (emailValidationError) {
            errs.email = t('সঠিক ইমেইল ঠিকানা দিন', emailValidationError);
          }
        }

        if (!guestPassword || guestPassword.trim().length < 4) {
          errs.password = t('কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড দিন', 'Enter at least 4 characters');
        }
      } else {
        if (customerEmail && customerEmail.trim()) {
          const emailValidationError = getEmailValidationError(customerEmail);
          if (emailValidationError) {
            errs.email = t('সঠিক ইমেইল ঠিকানা দিন', emailValidationError);
          }
        }

        if (!guestPassword || guestPassword.trim().length < 4) {
          setGuestPassword('1234');
        }
      }
    }

    if (!fullAddress.trim()) {
      errs.address = t('অনুগ্রহ করে সম্পূর্ণ ডেলিভারি ঠিকানা দিন', 'Please enter your complete delivery address');
    }

    // Check duplicate order blocking rule from Order Settings
    const cleanPhone = cleanBDPhoneNumber(customerMobile || deliveryMobile);
    const secSettings = siteSettings?.orderSecuritySettings;
    if (secSettings?.duplicateOrderBlock && cleanPhone) {
      const blockMinutes = secSettings.duplicateOrderBlockMinutes || 15;
      const lastPlacedTime = localStorage.getItem(`kenax_last_order_time_${cleanPhone}`);
      if (lastPlacedTime) {
        const elapsedMinutes = (Date.now() - parseInt(lastPlacedTime, 10)) / (1000 * 60);
        if (elapsedMinutes < blockMinutes) {
          setRestrictionModal({
            isOpen: true,
            reason: 'duplicate_order',
            customerPhone: cleanPhone,
            customMessage: `এই নম্বর (${cleanPhone}) থেকে ইতিমধ্যে একটি সাম্প্রতিক অর্ডার করা হয়েছে। দয়া করে নিচে মেসেঞ্জারে, হোয়াটসঅ্যাপে বা টেলিগ্রামে আমাদের প্রতিনিধিকে সরাসরি মেসেজ দিন।`,
          });
          errs.phone = t(
            `একই নম্বর থেকে ইতিমধ্যে একটি অর্ডার করা হয়েছে। দয়া করে সাপোর্টে যোগাযোগ করুন।`,
            `An order was recently placed from this number. Please contact support.`
          );
        }
      }
    }

    // Check low delivery success rate restriction
    const custRate = (currentCustomer as any)?.deliverySuccessRate ?? (currentCustomer as any)?.successRate;
    if (currentCustomer && (currentCustomer.isBlocked || (custRate !== undefined && custRate < 50))) {
      setRestrictionModal({
        isOpen: true,
        reason: 'low_success_rate',
        customerPhone: cleanPhone,
        customMessage: 'আপনার প্রোফাইলের ডেলিভারি সাকসেস রেট যাচাইকরণের প্রয়োজন রয়েছে। সরাসরি অর্ডার প্রসেস করতে মেসেঞ্জারে, হোয়াটসঅ্যাপে বা টেলিগ্রামে আমাদের টিমের সাথে যোগাযোগ করুন।',
      });
      errs.phone = t('ডেলিভারি সাকসেস রেট ভেরিফিকেশনের জন্য সরাসরি যোগাযোগ করুন', 'Delivery success verification needed. Please contact support.');
    }

    if (allowedOptionsCount === 0) {
      errs.general = t(
        'বর্তমানে কোনো পেমেন্ট অপশন চালু নেই। অনুগ্রহ করে পরে চেষ্টা করুন বা স্টোরের সাথে যোগাযোগ করুন।',
        'No payment options are currently enabled. Please try again later or contact support.'
      );
    }

    if (allowedOptionsCount > 0 && resolvedPaymentOptionType !== 'cod' && !forcedAdvanceOverride) {
      if (!currentGateway || !currentGateway.accountNumber) {
        errs.general = isPayVerifyConnected
          ? t(
              'PayVerify-তে এখনো কোনো পেমেন্ট নম্বর সেট করা হয়নি। অনুগ্রহ করে ক্যাশ অন ডেলিভারি বেছে নিন।',
              'No receiving payment number is configured in PayVerify yet. Please use Cash on Delivery.'
            )
          : t(
              'বর্তমানে কোনো পেমেন্ট নম্বর সক্রিয় নেই — ক্যাশ অন ডেলিভারি বেছে নিন অথবা পরে চেষ্টা করুন।',
              'No receiving payment number is currently active. Please choose Cash on Delivery or try again later.'
            );
      } else if (!isPayVerifyAdvanceMode) {
        const cleanSender = cleanBDPhoneNumber(senderMobile);
        const gwLabel = currentGateway?.name || 'Mobile Banking';
        if (!cleanSender) {
          errs.senderMobile = t(`যে নম্বর থেকে টাকা পাঠিয়েছেন সেই ১১ ডিজিটের ${gwLabel} নম্বর লিখুন`, `Enter the 11-digit ${gwLabel} number you paid from`);
        } else if (!isValidBDMobileNumber(cleanSender)) {
          errs.senderMobile = t('সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (০১৩ থেকে ০১৯ দিয়ে শুরু)', 'Enter a valid 11-digit mobile number starting with 013 to 019');
        }
        if (!transactionId.trim()) {
          errs.transactionId = t('পেমেন্টের ট্রানজেকশন আইডি (TrxID) লিখুন', 'Enter the payment Transaction ID (TrxID)');
        }
      }
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const maintenanceRuntime = evaluateMaintenanceRuntime(siteSettings?.maintenanceMode);
  const maintenanceConfig = migrateMaintenanceSettings(siteSettings?.maintenanceMode).after;
  const isCheckoutBlockedByMaintenance = maintenanceRuntime.isActive;

  const handlePlaceOrder = async (
    overrideOrEvent?:
      | React.MouseEvent
      | {
          skipWarningConfirmation?: boolean;
          forcedAdvance?: AdvanceConfirmationPayload;
        }
  ) => {
    const overrideOptions =
      overrideOrEvent &&
      typeof overrideOrEvent === 'object' &&
      ('skipWarningConfirmation' in overrideOrEvent || 'forcedAdvance' in overrideOrEvent)
        ? overrideOrEvent
        : undefined;

    if (isCheckoutBlockedByMaintenance) {
      setErrors((prev) => ({
        ...prev,
        general:
          maintenanceConfig.message ||
          maintenanceConfig.title ||
          'মেইনটেনেন্সের কারণে সাময়িকভাবে অর্ডার গ্রহণ বন্ধ আছে।',
      }));
      return;
    }

    const forcedAdvanceOverride = overrideOptions?.forcedAdvance;
    if (!validateForm(forcedAdvanceOverride)) {
      // Record invalid phone / gibberish address attempts for Order Protection rules
      const rawPhoneInput = (deliveryMobile || customerMobile || '').trim();
      const cleanedPhoneInput = cleanBDPhoneNumber(rawPhoneInput);
      const invalidPhoneDetected =
        shouldValidateBdPhone &&
        Boolean(rawPhoneInput) &&
        !isValidBDMobileNumber(cleanedPhoneInput);
      const invalidAddressDetected = isGibberishOrTooShortAddress(fullAddress);
      if (invalidPhoneDetected || invalidAddressDetected) {
        recordInvalidCheckoutAttemptOnServer({
          phone: cleanedPhoneInput,
          rawPhone: rawPhoneInput,
          reason:
            invalidPhoneDetected && invalidAddressDetected
              ? 'both'
              : invalidPhoneDetected
              ? 'invalid_phone'
              : 'invalid_address',
        }).catch(() => {});
      }
      // Quietly flush partial lead to dedicated /incompleteOrders collection (never pollutes /orders)
      const rawMobile = (deliveryMobile || customerMobile || '').trim();
      const rawName = (deliveryName || customerName || '').trim();
      const rawAddress = (fullAddress || '').trim();

      if (itemsList.length > 0 && (rawMobile || rawName || rawAddress)) {
        try {
          const ip = cachedCheckoutIpRef.current || getCachedCustomerPublicIp();
          const firstItem = itemsList[0];
          const totalQty = itemsList.reduce((sum, it) => sum + (it.quantity || 1), 0);
          const variantSummary = itemsList
            .map((it) => it.variant || [it.selectedColor, it.selectedSize].filter(Boolean).join(' · '))
            .filter(Boolean)
            .join(', ');

          incompleteSessionRef.current.hasCaptured = true;
          upsertIncompleteOrderInDB({
            id: incompleteSessionRef.current.id,
            sessionKey: incompleteSessionRef.current.sessionKey,
            customerName: rawName,
            customerMobile: rawMobile,
            fullAddress: rawAddress,
            division,
            district,
            upazila,
            zoneId: activeZoneConfig.id,
            sourceType: 'store',
            landingPageName: 'স্টোর',
            productId: firstItem?.productId,
            productName:
              itemsList.length > 1
                ? `${firstItem?.productName || 'পণ্য'} (+${itemsList.length - 1})`
                : firstItem?.productName,
            variantSummary: variantSummary || undefined,
            quantity: totalQty,
            estimatedTotal: finalTotal,
            items: itemsList,
            ...(ip ? { customerIp: ip } : {}),
            progressStage: classifyIncompleteProgressStage({
              customerName: rawName,
              customerMobile: rawMobile,
              fullAddress: rawAddress,
            }),
            status: 'abandoned',
            createdAt: incompleteSessionRef.current.createdAt,
            updatedAt: new Date().toISOString(),
          }).catch(() => {});
        } catch {}
      }
      return;
    }

    if (itemsList.length === 0) {
      setErrors({ general: 'Cart is empty. Please add items to checkout.' });
      return;
    }

    // Single-source-of-truth stock validation before submitting checkout
    for (const item of itemsList) {
      const maxStock = resolveCartItemMaxStock(item, products);
      if (maxStock !== null && item.quantity > maxStock) {
        setErrors({
          general: formatStorefrontUnavailableMessage(maxStock <= 0),
        });
        return;
      }
    }

    if (turnstileRequired) {
      if (!turnstileToken) {
        setErrors({ general: t('অর্ডার নিশ্চিত করার আগে নিরাপত্তা যাচাই সম্পূর্ণ করুন।', 'Please complete the security check before placing your order.') });
        return;
      }
      setIsSubmitting(true);
      const tv = await verifyTurnstileToken(turnstileToken);
      if (!tv.ok) {
        setIsSubmitting(false);
        setTurnstileReset((r) => r + 1);
        setErrors({ general: tv.error || t('নিরাপত্তা যাচাই ব্যর্থ হয়েছে — আবার চেষ্টা করুন।', 'Security verification failed. Please try again.') });
        return;
      }
    } else {
      setIsSubmitting(true);
    }

    // Part B1 & B3: Bounded IP capture + store block check (1500ms hard cap — never blocks checkout)
    let capturedCustomerIp = cachedCheckoutIpRef.current || getCachedCustomerPublicIp();
    try {
      let ipCheckTimer: ReturnType<typeof setTimeout> | null = null;
      const ipBlockCheck = await Promise.race([
        (async () => {
          if (!capturedCustomerIp) {
            const ip = await detectCustomerPublicIp().catch(() => '');
            if (ip) {
              capturedCustomerIp = ip;
              cachedCheckoutIpRef.current = ip;
            }
          }
          return await checkIpBlockedForCheckout(capturedCustomerIp);
        })(),
        new Promise<{ isBlocked: boolean; ip: string; message: string }>((resolve) => {
          ipCheckTimer = setTimeout(
            () => resolve({ isBlocked: false, ip: capturedCustomerIp, message: '' }),
            1500
          );
        }),
      ]).finally(() => {
        if (ipCheckTimer !== null) clearTimeout(ipCheckTimer);
      });
      if (ipBlockCheck.ip) {
        capturedCustomerIp = ipBlockCheck.ip;
        cachedCheckoutIpRef.current = ipBlockCheck.ip;
      }
      if (ipBlockCheck.isBlocked) {
        setIsSubmitting(false);
        setRestrictionModal({
          isOpen: true,
          reason: 'blocked_ip',
          customMessage: ipBlockCheck.message || CHECKOUT_IP_BLOCKED_MESSAGE_BN,
        });
        return;
      }
    } catch {
      // Never block or break checkout if IP lookup fails
    }

    // Server-backed Order Protection evaluation (bounded 1600ms fail-open cap)
    const effectivePhoneForProtection = cleanBDPhoneNumber(deliveryMobile || customerMobile);
    const effectivePaymentOption: PaymentOptionType =
      forcedAdvanceOverride?.paymentOptionType || resolvedPaymentOptionType;
    const effectiveSenderMobile =
      forcedAdvanceOverride?.senderMobile || senderMobile.trim();
    const effectiveTrxId =
      forcedAdvanceOverride?.transactionId || transactionId.trim();
    let appliedProtectionAction: OrderProtectionAction | undefined;
    let appliedProtectionRuleName: string | undefined;

    try {
      let opTimer: ReturnType<typeof setTimeout> | null = null;
      const opEval = await Promise.race([
        evaluateOrderProtectionOnServer({
          phone: effectivePhoneForProtection,
          customerName: customerName.trim(),
          fullAddress: fullAddress.trim(),
          isTestOrder: false,
        }),
        new Promise<null>((resolve) => {
          opTimer = setTimeout(() => resolve(null), 1600);
        }),
      ]).finally(() => {
        if (opTimer !== null) clearTimeout(opTimer);
      });

      if (opEval && opEval.restricted && opEval.action) {
        appliedProtectionAction = opEval.action;
        appliedProtectionRuleName = opEval.ruleName;

        if (opEval.action === 'block_order') {
          setIsSubmitting(false);
          setProtectionModal({ isOpen: true, evaluation: opEval });
          return;
        }

        if (opEval.action === 'warning_popup' && !overrideOptions?.skipWarningConfirmation) {
          setIsSubmitting(false);
          setProtectionModal({ isOpen: true, evaluation: opEval });
          return;
        }

        if (opEval.action === 'advance_delivery' || opEval.action === 'advance_full') {
          setProtectionRestrictedAction(opEval.action);
          const requiredType: PaymentOptionType =
            opEval.action === 'advance_full' ? 'full' : 'delivery_only';
          const alreadySatisfies =
            effectivePaymentOption !== 'cod' &&
            (Boolean(effectiveTrxId) || isPayVerifyAdvanceMode) &&
            (opEval.action === 'advance_delivery' || effectivePaymentOption === 'full');

          if (!alreadySatisfies) {
            setPaymentOptionType(requiredType);
            setIsSubmitting(false);
            setProtectionModal({ isOpen: true, evaluation: opEval });
            return;
          }
        }
      } else {
        setProtectionRestrictedAction(null);
      }
    } catch {
      // Fail-open on network glitch; order creation proceeds cleanly
    }

    // Rule 3 & 4: When PayVerify is connected and an advance option is selected,
    // tapping "পেমেন্ট করুন" creates the PayVerify payment session for advanceAmountPayable
    // and opens the PayVerify payment session. If session creation fails, show honest Bangla
    // message and do NOT silently place an unpaid order.
    if (isPayVerifyAdvanceMode && !forcedAdvanceOverride) {
      const pvMethodKey =
        currentGateway?.payverifyMethodKey ||
        (currentGateway ? matchPayVerifyMethodKey(currentGateway) : null);
      if (!currentGateway || !pvMethodKey || !currentGateway.accountNumber) {
        setIsSubmitting(false);
        setErrors((prev) => ({
          ...prev,
          general: t(
            'PayVerify-তে এখনো কোনো পেমেন্ট নম্বর সেট করা হয়নি। অনুগ্রহ করে ক্যাশ অন ডেলিভারি বেছে নিন।',
            'No receiving payment number is configured in PayVerify yet. Please use Cash on Delivery.'
          ),
        }));
        return;
      }

      setPayverifySessionLoading(true);
      try {
        const session = await createPayVerifyCheckoutSession({
          method: pvMethodKey,
          methodName: currentGateway.name,
          amount: advanceAmountPayable,
          accountType: currentGateway.accountType,
          txType: currentGateway.txType,
          customerPhone: effectivePhoneForProtection,
          buyerName: deliveryName || customerName,
          buyerEmail: customerEmail,
          snapshotReceivingNumber: currentGateway.accountNumber,
        });
        if (redirectToHostedPayVerify(session, buildPayVerifyPendingDraft(currentGateway.id))) return;
        setPayverifyCheckoutSession(session);
        setPayverifyCheckoutOpen(true);
        setIsSubmitting(false);
        setPayverifySessionLoading(false);
        return;
      } catch (err: any) {
        setIsSubmitting(false);
        setPayverifySessionLoading(false);
        setErrors((prev) => ({
          ...prev,
          general:
            err?.message ||
            t(
              'PayVerify সার্ভারের সাথে এই মুহূর্তে সংযোগ স্থাপন করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।',
              'Unable to connect to PayVerify right now. Please try again later or choose Cash on Delivery.'
            ),
        }));
        return;
      }
    }

    const nowISO = new Date().toISOString();

    // Map payment method name
    let methodTitle: PaymentMethod = 'Cash on Delivery';
    if (effectivePaymentOption !== 'cod') {
      methodTitle =
        (forcedAdvanceOverride?.gatewayName as PaymentMethod) ||
        (currentGateway ? currentGateway.name : selectedGatewayId);
    }

    const finalAdvancePayable =
      effectivePaymentOption === 'cod'
        ? 0
        : effectivePaymentOption === 'delivery_only'
        ? deliveryCharge
        : finalTotal;
    const finalDueOnDelivery =
      effectivePaymentOption === 'cod'
        ? finalTotal
        : effectivePaymentOption === 'delivery_only'
        ? Math.max(0, finalTotal - deliveryCharge)
        : 0;

    // ONE WRITE PATH: Customer = normalized phone number.
    // Never attach staff-cust-* masquerade profiles or random cust-guest-* IDs to orders.
    const checkoutPhone = normalizePhoneKey(customerMobile.trim() || deliveryMobile.trim());
    const currentCustomerIsRealSamePhone = Boolean(
      currentCustomer &&
        currentCustomer.id &&
        !isPseudoStaffCustomerId(currentCustomer.id) &&
        checkoutPhone &&
        normalizePhoneKey(currentCustomer.mobile || currentCustomer.phone) === checkoutPhone
    );
    let finalCustomerId = currentCustomerIsRealSamePhone ? currentCustomer?.id : undefined;

    const guestEmailForSync = customerEmail.trim().toLowerCase();
    const guestPhoneForSync = checkoutPhone || customerMobile.trim() || deliveryMobile.trim();
    const guestNameForSync = customerName.trim() || deliveryName.trim() || 'Guest Customer';
    const defaultAddrObjForSync = {
      id: 'addr-' + Date.now(),
      label: 'Default Address',
      name: deliveryName.trim() || guestNameForSync,
      mobile: deliveryMobile.trim() || guestPhoneForSync,
      division,
      district,
      upazila,
      area: area.trim() || upazila,
      fullAddress: fullAddress.trim(),
      isDefault: true,
    };

    if (!finalCustomerId) {
      if (shouldCreateAccount && guestPassword && guestPassword.trim().length >= 6 && guestEmailForSync) {
        try {
          const regRes = await registerCustomerViaServer({
            name: guestNameForSync,
            email: guestEmailForSync,
            mobile: guestPhoneForSync,
            password: guestPassword.trim(),
          });
          if (regRes.ok && regRes.customer) {
            finalCustomerId = regRes.customer.id;
            localStorage.setItem('kenax_current_customer', JSON.stringify(regRes.customer));
            if (onCustomerCreated) {
              onCustomerCreated(regRes.customer);
            }
          }
        } catch {}
      }

      // Resolve canonical phone-keyed customer ID synchronously so order creation NEVER waits on guest link endpoints
      if (!finalCustomerId) {
        finalCustomerId = buildPhoneCustomerId(guestPhoneForSync) || 'cust-phone-unknown';
      }
    }

    const effectiveReceivingNumber =
      effectivePaymentOption === 'cod'
        ? undefined
        : forcedAdvanceOverride?.receivingNumber ||
          payverifyVerifiedResult?.receivingNumber ||
          currentGateway?.accountNumber ||
          undefined;
    const effectivePayVerifyPaymentId =
      effectivePaymentOption === 'cod'
        ? undefined
        : forcedAdvanceOverride?.payverifyPaymentId ||
          payverifyVerifiedResult?.sessionId ||
          undefined;
    const effectivePayVerifySyncedAt =
      effectivePaymentOption === 'cod'
        ? undefined
        : forcedAdvanceOverride?.payverifySyncedAt ||
          payverifyVerifiedResult?.syncedAt ||
          lockedPayverifySyncedAtRef.current ||
          payverifyState?.lastSyncedAt ||
          undefined;
    const isPayVerifyVerified =
      effectivePaymentOption !== 'cod' &&
      Boolean(forcedAdvanceOverride?.advancePaidVerified || payverifyVerifiedResult?.verified);

    const noteParts = [
      deliveryInstructions.trim(),
      deliverySpecialNote.trim() ? `ডেলিভারি নির্দেশনা: ${deliverySpecialNote.trim()}` : '',
      preferredDeliveryTime.trim() ? `ডেলিভারির সময়: ${preferredDeliveryTime.trim()}` : '',
    ].filter(Boolean);
    const combinedNotes = noteParts.join(' | ');
    const orderDivision = showDivisionField ? division : '';
    const orderDistrict = showDistrictField ? district : '';
    const orderUpazila = showThanaField ? upazila : '';

    const orderData: Order = {
      id: 'KB-PENDING',
      customerId: finalCustomerId || 'cust-guest',
      customerName: customerName.trim() || deliveryName.trim(),
      customerEmail: customerEmail.trim(),
      customerMobile: customerMobile.trim() || deliveryMobile.trim(),
      customerPhone: customerMobile.trim() || deliveryMobile.trim(),
      phone: customerMobile.trim() || deliveryMobile.trim(),
      mobile: customerMobile.trim() || deliveryMobile.trim(),
      ...(capturedCustomerIp
        ? { customerIp: capturedCustomerIp, ipCapturedAt: nowISO }
        : {}),

      // Immutable Delivery Snapshot
      deliveryName: deliveryName.trim() || customerName.trim(),
      deliveryMobile: deliveryMobile.trim() || customerMobile.trim(),
      division: orderDivision,
      district: orderDistrict,
      upazila: orderUpazila,
      area: area.trim() || orderUpazila,
      houseRoad: houseRoad.trim() || '',
      fullAddress: fullAddress.trim(),
      shippingAddress: fullAddress.trim(),
      address: fullAddress.trim(),
      postalCode: postalCode.trim() || '',
      deliveryInstructions: combinedNotes,
      customerNotes: combinedNotes,
      notes: combinedNotes,
      ...(preferredDeliveryTime.trim() ? { preferredDeliveryTime: preferredDeliveryTime.trim() } : {}),

      items: itemsList.map((it) => ({
        ...it,
        isPreOrder: Boolean(it.isPreOrder),
      })),
      isPreOrder: itemsList.some((it) => Boolean(it.isPreOrder)),
      subtotal,
      deliveryCharge,
      discount: discountAmount,
      couponCode: couponCode || '',
      totalAmount: finalTotal,

      // Payment Details
      paymentMethod: methodTitle,
      paymentOptionType: effectivePaymentOption,
      paymentStatus:
        effectivePaymentOption === 'cod'
          ? 'unpaid'
          : isPayVerifyVerified
          ? 'Verified'
          : 'Pending Verification',
      senderMobileNumber: effectivePaymentOption !== 'cod' ? effectiveSenderMobile : undefined,
      transactionId: effectivePaymentOption !== 'cod' ? effectiveTrxId : undefined,
      ...(effectivePaymentOption !== 'cod'
        ? { advanceSource: orderSource === 'landing_page' ? ('landing_page' as const) : ('checkout' as const) }
        : {}),
      ...(effectiveReceivingNumber ? { receivingNumber: effectiveReceivingNumber } : {}),
      ...(effectivePayVerifyPaymentId ? { payverifyPaymentId: effectivePayVerifyPaymentId } : {}),
      ...(effectivePayVerifySyncedAt ? { payverifySyncedAt: effectivePayVerifySyncedAt } : {}),
      advancePaidVerified: isPayVerifyVerified,
      paidAmount: finalAdvancePayable,
      dueAmount: finalDueOnDelivery,
      ...(appliedProtectionAction ? { orderProtectionAction: appliedProtectionAction } : {}),
      ...(appliedProtectionRuleName ? { orderProtectionRuleName: appliedProtectionRuleName } : {}),
      ...({ deviceId: getOrCreateOrderProtectionDeviceId() } as any),

      orderStatus: 'Pending',
      status: 'pending' as any,
      fulfillmentStatus: 'unfulfilled' as any,
      assignedTo: null as any,
      courier: null as any,
      courierName: undefined,
      trackingNumber: null as any,
      trackingUrl: undefined,
      deliveryZone: activeZoneConfig.id,
      estimatedDelivery: `${activeZoneConfig.deliveryTime} (${activeZoneConfig.name})`,

      timeline: [
        {
          status: 'Pending',
          timestamp: nowISO,
          note: `Order received via ${methodTitle} (${
            effectivePaymentOption === 'cod'
              ? 'Cash on Delivery'
              : effectivePaymentOption === 'full'
              ? 'Full Advance'
              : 'Delivery Charge Advance'
          }). Total: ৳${finalTotal}. Awaiting processing.`,
        },
        ...(effectivePaymentOption !== 'cod' && effectiveTrxId
          ? [
              {
                status: 'Payment Verification' as const,
                timestamp: nowISO,
                note: `Payment TrxID ${effectiveTrxId} submitted. Paid: ৳${finalAdvancePayable}`,
              },
            ]
          : []),
      ],
      source: orderSource === 'chatbot' ? 'Ordered by KenaX Bot' : orderSource === 'landing_page' ? 'Landing Page' : 'Website Store',
      orderSource: orderSource === 'chatbot' ? 'chatbot' : orderSource === 'landing_page' ? 'landing_page' : 'website_store',
      sourceChannel: orderSource === 'chatbot' ? 'chatbot' : orderSource === 'landing_page' ? 'landing_page' : 'website',
      isAiBotOrder: orderSource === 'chatbot',
      createdByStaffName: orderSource === 'chatbot' ? 'Ordered by KenaX Bot' : undefined,
      attribution: getAttributionForOrder(),
      createdAt: nowISO,
      updatedAt: nowISO,
    };

    const firstItemForLead = itemsList[0];
    const totalQtyForLead = itemsList.reduce((sum, it) => sum + (it.quantity || 1), 0);
    const variantSummaryForLead = itemsList
      .map((it) => it.variant || [it.selectedColor, it.selectedSize].filter(Boolean).join(' · '))
      .filter(Boolean)
      .join(', ');

    try {
      setErrors((prev) => {
        const next = { ...prev };
        delete next.general;
        return next;
      });
      const saved = await Promise.resolve(onOrderPlaced(orderData));
      const confirmed = (saved && typeof saved === 'object' ? saved : orderData) as Order;

      // Sync guest customer link strictly AFTER order creation succeeds (non-blocking)
      if (!currentCustomerIsRealSamePhone && guestPhoneForSync) {
        syncGuestCustomerViaServer({
          mobile: guestPhoneForSync,
          orderId: confirmed.id,
          name: guestNameForSync,
          email: guestEmailForSync,
          address: defaultAddrObjForSync,
        }).catch(() => {});
      }

      incompleteSessionRef.current.completed = true;
      if (incompleteSessionRef.current.hasCaptured) {
        const cleanMob = cleanBDPhoneNumber(orderData.customerMobile || orderData.deliveryMobile);
        upsertIncompleteOrderInDB({
          id: incompleteSessionRef.current.id,
          sessionKey: incompleteSessionRef.current.sessionKey,
          customerName: orderData.deliveryName || orderData.customerName,
          customerMobile: cleanMob || orderData.deliveryMobile || '',
          normalizedPhone: normalizeBDPhoneNumber(cleanMob || orderData.deliveryMobile || ''),
          fullAddress: orderData.fullAddress || '',
          division,
          district,
          upazila,
          zoneId: activeZoneConfig.id,
          sourceType: 'store',
          landingPageName: 'স্টোর',
          productId: firstItemForLead?.productId,
          productName:
            itemsList.length > 1
              ? `${firstItemForLead?.productName || 'পণ্য'} (+${itemsList.length - 1})`
              : firstItemForLead?.productName,
          variantSummary: variantSummaryForLead || undefined,
          quantity: totalQtyForLead,
          estimatedTotal: finalTotal,
          items: itemsList,
          ...(capturedCustomerIp ? { customerIp: capturedCustomerIp } : {}),
          progressStage: 'address_reached',
          status: 'converted_later',
          convertedOrderId: confirmed.id,
          convertedAt: new Date().toISOString(),
          createdAt: incompleteSessionRef.current.createdAt,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }

      const cleanPhoneForRecord = cleanBDPhoneNumber(orderData.customerMobile || orderData.deliveryMobile);
      if (cleanPhoneForRecord) {
        try {
          localStorage.setItem(`kenax_last_order_time_${cleanPhoneForRecord}`, Date.now().toString());
        } catch {}
      }
    } catch (err: any) {
      let realErrMsg = err?.message || String(err || 'Failed to save order to database.');
      try {
        const parsed = JSON.parse(realErrMsg);
        if (parsed && typeof parsed.error === 'string') {
          realErrMsg = `${parsed.error}${parsed.path ? ` (${parsed.path})` : ''}`;
        }
      } catch {}
      console.error('[CheckoutModal] Order save failed:', err);

      // Ensure failed checkout attempts still preserve an incomplete lead for admin follow-up
      if (!incompleteSessionRef.current.hasCaptured && itemsList.length > 0) {
        incompleteSessionRef.current.hasCaptured = true;
        const cleanMob = cleanBDPhoneNumber(orderData.customerMobile || orderData.deliveryMobile);
        upsertIncompleteOrderInDB({
          id: incompleteSessionRef.current.id,
          sessionKey: incompleteSessionRef.current.sessionKey,
          customerName: orderData.deliveryName || orderData.customerName,
          customerMobile: cleanMob || orderData.deliveryMobile || '',
          normalizedPhone: normalizeBDPhoneNumber(cleanMob || orderData.deliveryMobile || ''),
          fullAddress: orderData.fullAddress || '',
          division,
          district,
          upazila,
          zoneId: activeZoneConfig.id,
          sourceType: 'store',
          landingPageName: 'স্টোর',
          productId: firstItemForLead?.productId,
          productName:
            itemsList.length > 1
              ? `${firstItemForLead?.productName || 'পণ্য'} (+${itemsList.length - 1})`
              : firstItemForLead?.productName,
          variantSummary: variantSummaryForLead || undefined,
          quantity: totalQtyForLead,
          estimatedTotal: finalTotal,
          items: itemsList,
          ...(capturedCustomerIp ? { customerIp: capturedCustomerIp } : {}),
          progressStage: 'address_reached',
          status: 'abandoned',
          createdAt: incompleteSessionRef.current.createdAt,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }

      setErrors((prev) => ({
        ...prev,
        general: realErrMsg,
      }));
    } finally {
      setIsSubmitting(false);
    }
  };

  placeOrderRef.current = handlePlaceOrder;
  const availableDistricts = Object.keys(BANGLADESH_LOCATIONS[division]?.districts || {});
  const availableUpazilas = BANGLADESH_LOCATIONS[division]?.districts[district]?.upazilas || [];

  const isPageView = mode === 'page';

  return (
    <div
      className={
        isPageView
          ? 'w-full relative pb-24 lg:pb-0'
          : 'fixed inset-0 z-50 overflow-y-auto bg-[#1B1B1B]/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 md:p-6 pb-24 lg:pb-6 overscroll-contain'
      }
    >
      <div
        className={
          isPageView
            ? 'relative bg-white rounded-xl max-w-5xl w-full shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] overflow-hidden border border-[#EDE7DD] animate-in fade-in duration-150 mx-auto text-[#1B1B1B]'
            : 'relative bg-white rounded-xl max-w-4xl w-full shadow-[0_12px_40px_-8px_rgba(27,27,27,0.18)] overflow-hidden border border-[#EDE7DD] animate-in fade-in zoom-in-95 duration-150 my-auto text-[#1B1B1B]'
        }
      >
        {/* Header - Shown in Modal mode */}
        {!isPageView && (
          <div className="px-4 sm:px-6 py-4 bg-[#FAF6F0] text-[#1B1B1B] flex items-center justify-between border-b border-[#EDE7DD]">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] text-[#0E6B5C] flex items-center justify-center">
                <Truck className="w-4 h-4" />
              </div>
              <h2 className="sf-serif text-base sm:text-lg font-bold text-[#1B1B1B]">
                {t('চেকআউট ও ডেলিভারি তথ্য', 'Checkout & Delivery')}
              </h2>
            </div>
            <button
              onClick={onBackToShopping || onClose}
              className="p-1.5 rounded-xl text-[#5C5A57] hover:text-[#1B1B1B] hover:bg-white transition-colors cursor-pointer"
              aria-label="Close"
              title={t('বন্ধ করুন', 'Close')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        )}

        <div className={`grid grid-cols-1 lg:grid-cols-12 ${isPageView ? 'overflow-visible' : 'max-h-[84vh] overflow-y-auto'}`}>
          {/* Left / Main Column: Customer & Delivery Form */}
          <div className="lg:col-span-7 p-4 sm:p-6 space-y-5 pb-8 lg:pb-6 bg-white">
            {isCheckoutBlockedByMaintenance && (
              <div
                data-testid="checkout-maintenance-blocked-notice"
                role="alert"
                className="p-4 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/45 text-[#1B1B1B] space-y-1"
              >
                <div className="flex items-center gap-2 text-sm font-bold text-[#9A3412]">
                  <AlertCircle className="w-4 h-4 text-[#D97706] shrink-0" />
                  <span>{maintenanceConfig.title || 'অর্ডার গ্রহণ সাময়িকভাবে বন্ধ আছে'}</span>
                </div>
                <p className="text-xs text-[#4B5563] leading-relaxed pl-6">
                  {maintenanceConfig.message}
                </p>
              </div>
            )}

            {/* Quick Address Presets from deduplicated saved addresses */}
            {visibleSavedAddresses.length > 0 && (
              <div className="space-y-2" data-testid="checkout-saved-addresses">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#5C5A57]">
                    {t('সংরক্ষিত ঠিকানা', 'Saved Address')}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      userTouchedCheckoutFormRef.current = true;
                      setSelectedAddressPreset('custom');
                      setEditingAddressId(null);
                      setConfirmDeleteAddressId(null);
                      setAddressActionNotice(null);
                      setNewAddressLabel('Home');
                      setFullAddress('');
                      setHouseRoad('');
                      setArea('');
                      setPostalCode('');
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      selectedAddressPreset === 'custom' && !editingAddressId
                        ? 'bg-[#0E6B5C] border-[#0E6B5C] text-white'
                        : 'bg-white border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3]'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('নতুন ঠিকানা', 'New Address')}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {visibleSavedAddresses.map((addr, idx) => {
                    const addrKey = addr.id || `saved-addr-${idx}`;
                    const isSelected = selectedAddressPreset === addr.id;
                    const typeLabel = getAddressTypeLabel(addr.label, isBn);
                    const recipient = String(
                      addr.recipientName || addr.fullName || customerName || ''
                    ).trim();
                    const maskedPhone = maskPhoneForDisplay(
                      addr.recipientPhone || addr.mobileNumber || ''
                    );
                    const shortLine = formatShortAddressLine(addr);
                    const isConfirmingDelete = confirmDeleteAddressId === addr.id;
                    const rawLblLow = String(addr.label || '').trim().toLowerCase();

                    return (
                      <div
                        key={addrKey}
                        data-testid={`checkout-saved-address-card-${idx}`}
                        className={`rounded-xl border transition-colors overflow-hidden ${
                          isSelected
                            ? 'bg-[#ECF5F3] border-[#0E6B5C] ring-1 ring-[#0E6B5C]/25'
                            : 'bg-white border-[#EDE7DD] hover:border-[#0E6B5C]/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => applyPresetAddress(addr)}
                          aria-pressed={isSelected}
                          aria-label={[typeLabel, addr.isDefault ? t('ডিফল্ট', 'Default') : '', recipient, maskedPhone, shortLine].filter(Boolean).join(' · ')}
                          className="w-full text-left p-3 space-y-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0E6B5C]/40"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-bold shrink-0 ${
                                  isSelected ? 'text-[#0E6B5C]' : 'text-[#1B1B1B]'
                                }`}
                              >
                                {rawLblLow === 'office' || rawLblLow === 'অফিস' ? (
                                  <Briefcase className="w-3.5 h-3.5 text-[#0E6B5C]" />
                                ) : rawLblLow === 'home' || rawLblLow === 'বাসা' ? (
                                  <Home className="w-3.5 h-3.5 text-[#0E6B5C]" />
                                ) : (
                                  <MapPin className="w-3.5 h-3.5 text-[#0E6B5C]" />
                                )}
                                <span className="truncate">{typeLabel}</span>
                              </span>
                              {addr.isDefault && (
                                <span className="px-1.5 py-0.5 rounded bg-[#0E6B5C]/12 text-[#0E6B5C] text-[10px] font-bold whitespace-nowrap shrink-0">
                                  {t('ডিফল্ট', 'Default')}
                                </span>
                              )}
                            </div>

                            <span
                              className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                isSelected
                                  ? 'bg-[#0E6B5C] border-[#0E6B5C] text-white'
                                  : 'border-[#CBC5BB] bg-white'
                              }`}
                              aria-hidden="true"
                            >
                              {isSelected && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                            </span>
                          </div>

                          {(recipient || maskedPhone) && (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                              {recipient && (
                                <span className="font-semibold text-[#1B1B1B] truncate max-w-full">
                                  {recipient}
                                </span>
                              )}
                              {maskedPhone && (
                                <span className="text-[11px] font-mono text-[#5C5A57] tabular-nums">
                                  {maskedPhone}
                                </span>
                              )}
                            </div>
                          )}

                          <p className="text-[11.5px] leading-[1.45] text-[#5C5A57] line-clamp-2 break-words">
                            {shortLine}
                          </p>
                        </button>

                        {(onUpdateAddress || onDeleteAddress) && addr.id && (
                          <div className="px-3 py-1.5 border-t border-[#EDE7DD]/80 bg-[#FAF6F0]/60 flex items-center justify-between gap-2">
                            {isConfirmingDelete ? (
                              <div className="flex items-center justify-between gap-2 w-full">
                                <span className="text-[11px] font-semibold text-[#9A3412]">
                                  {t('মুছে ফেলবেন?', 'Delete this?')}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteAddressId(null)}
                                    className="px-2 py-1 rounded-md border border-[#EDE7DD] bg-white text-[11px] font-semibold text-[#5C5A57] hover:text-[#1B1B1B] cursor-pointer"
                                  >
                                    {t('না', 'Cancel')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteAddress?.(addr.id!);
                                      setConfirmDeleteAddressId(null);
                                      if (selectedAddressPreset === addr.id) {
                                        setSelectedAddressPreset('custom');
                                      }
                                      if (editingAddressId === addr.id) {
                                        setEditingAddressId(null);
                                      }
                                    }}
                                    className="px-2 py-1 rounded-md bg-[#B91C1C] hover:bg-[#991B1B] text-white text-[11px] font-semibold cursor-pointer"
                                  >
                                    {t('হ্যাঁ, মুছুন', 'Delete')}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-3 w-full">
                                {onUpdateAddress && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      applyPresetAddress(addr);
                                      setEditingAddressId(addr.id || null);
                                      const lblLow = String(addr.label || '').toLowerCase();
                                      setNewAddressLabel(
                                        lblLow === 'office' || lblLow === 'অফিস'
                                          ? 'Office'
                                          : lblLow === 'other' || lblLow === 'অন্যান্য'
                                            ? 'Other'
                                            : 'Home'
                                      );
                                      setAddressActionNotice(null);
                                    }}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E6B5C] hover:underline cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>{t('এডিট', 'Edit')}</span>
                                  </button>
                                )}
                                {onDeleteAddress && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteAddressId(addr.id || null)}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5C5A57] hover:text-[#B91C1C] cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>{t('মুছুন', 'Delete')}</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {addressActionNotice && (
                  <div
                    role="status"
                    data-testid="checkout-address-notice"
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                      addressActionNotice.type === 'error'
                        ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                        : addressActionNotice.type === 'info'
                          ? 'bg-[#FFF9EC] border-[#F2A007]/45 text-[#9A3412]'
                          : 'bg-[#ECF5F3] border-[#0E6B5C]/30 text-[#0E6B5C]'
                    }`}
                  >
                    <span>{addressActionNotice.text}</span>
                    <button
                      type="button"
                      onClick={() => setAddressActionNotice(null)}
                      aria-label={t('বন্ধ করুন', 'Close')}
                      className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 1. Customer Information & Delivery Address */}
            <div className="bg-[#FAF6F0] border border-[#EDE7DD] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#1B1B1B] flex items-center gap-2">
                  <span className="w-5 h-5 rounded-md bg-[#0E6B5C] text-white flex items-center justify-center text-[11px] font-bold">1</span>
                  <span>{t('ক্রেতার তথ্য', 'Customer Details')}</span>
                </h3>
              </div>

              {(() => {
                const paymentIndex = enabledCheckoutBlocks.findIndex((b) => b.type === 'checkout_payment');
                const customerSectionBlocks = enabledCheckoutBlocks.filter((b, idx) => {
                  if (b.type === 'checkout_payment') return false;
                  if (b.type === 'text_announcement' && paymentIndex >= 0 && idx > paymentIndex) {
                    return false;
                  }
                  return true;
                });

                const renderSingleField = (blk: StorePageBlock) => {
                  switch (blk.type) {
                    case 'checkout_name': {
                      const label = blk.nameBn && blk.nameBn !== 'নাম' ? blk.nameBn : t('আপনার নাম', 'Your Name');
                      return (
                        <div key={blk.id}>
                          <label className="text-xs font-semibold text-[#1B1B1B] block mb-1">
                            {label} <span className="text-[#B91C1C]">*</span>
                          </label>
                          <input
                            type="text"
                            value={customerName}
                            onChange={(e) => {
                              userTouchedCheckoutFormRef.current = true;
                              setCustomerName(e.target.value);
                              setDeliveryName(e.target.value);
                            }}
                            placeholder={blk.placeholder?.trim() || t('আপনার সম্পূর্ণ নাম লিখুন', 'Enter your full name')}
                            className={`w-full px-3.5 py-2.5 text-sm rounded-xl border bg-white text-[#1B1B1B] placeholder:text-[#9A968F] ${
                              errors.name ? 'border-[#B91C1C]' : 'border-[#EDE7DD]'
                            } focus:outline-hidden focus:border-[#0E6B5C] transition-colors`}
                          />
                          {errors.name && <p className="text-[11px] text-[#B91C1C] mt-1">{errors.name}</p>}
                        </div>
                      );
                    }
                    case 'checkout_phone': {
                      const label = blk.nameBn && blk.nameBn !== 'ফোন' ? blk.nameBn : t('মোবাইল নম্বর', 'Mobile Number');
                      return (
                        <div key={blk.id}>
                          <label className="text-xs font-semibold text-[#1B1B1B] block mb-1">
                            {label} <span className="text-[#B91C1C]">*</span>
                          </label>
                          <input
                            type="tel"
                            inputMode={shouldValidateBdPhone ? 'numeric' : 'tel'}
                            maxLength={shouldValidateBdPhone ? 11 : 20}
                            value={customerMobile}
                            onChange={(e) => {
                              const nextVal = shouldValidateBdPhone
                                ? cleanBDPhoneNumber(e.target.value)
                                : e.target.value;
                              userTouchedCheckoutFormRef.current = true;
                              setCustomerMobile(nextVal);
                              setDeliveryMobile(nextVal);
                              if (errors.mobile) {
                                setErrors((prev) => {
                                  const n = { ...prev };
                                  delete n.mobile;
                                  return n;
                                });
                              }
                            }}
                            placeholder={blk.placeholder?.trim() || '017XXXXXXXX'}
                            className={`w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border bg-white text-[#1B1B1B] placeholder:text-[#9A968F] ${
                              errors.mobile ? 'border-[#B91C1C]' : 'border-[#EDE7DD]'
                            } focus:outline-hidden focus:border-[#0E6B5C] transition-colors`}
                          />
                          {errors.mobile && <p className="text-[11px] text-[#B91C1C] mt-1">{errors.mobile}</p>}
                        </div>
                      );
                    }
                    case 'checkout_address': {
                      const label =
                        blk.nameBn && blk.nameBn !== 'ঠিকানা'
                          ? blk.nameBn
                          : t('সম্পূর্ণ ডেলিভারি ঠিকানা', 'Full Delivery Address');
                      return (
                        <div key={blk.id}>
                          <label className="text-xs font-semibold text-[#1B1B1B] block mb-1">
                            <span>{label}</span> <span className="text-[#B91C1C]">*</span>
                          </label>
                          <textarea
                            rows={2}
                            value={fullAddress}
                            onChange={(e) => {
                              userTouchedCheckoutFormRef.current = true;
                              setFullAddress(e.target.value);
                              if (errors.address) {
                                setErrors((prev) => {
                                  const n = { ...prev };
                                  delete n.address;
                                  return n;
                                });
                              }
                            }}
                            placeholder={
                              blk.placeholder?.trim() ||
                              t('বাসা নং, রোড, এলাকা, থানা ও জেলা লিখুন...', 'House, road, area, thana & district...')
                            }
                            className={`w-full px-3.5 py-2.5 text-sm rounded-xl border bg-white text-[#1B1B1B] placeholder:text-[#9A968F] ${
                              errors.address ? 'border-[#B91C1C]' : 'border-[#EDE7DD]'
                            } focus:outline-hidden focus:border-[#0E6B5C] transition-colors leading-relaxed`}
                          />
                          {errors.address && <p className="text-[11px] text-[#B91C1C] mt-1">{errors.address}</p>}
                        </div>
                      );
                    }
                    case 'checkout_division': {
                      const label = blk.nameBn && blk.nameBn !== 'Division' ? blk.nameBn : t('বিভাগ', 'Division');
                      return (
                        <div key={blk.id} data-testid="checkout-field-division">
                          <label className="text-[11px] font-semibold text-[#5C5A57] block mb-1">
                            {label}
                          </label>
                          <select
                            value={division}
                            onChange={(e) => handleDivisionChange(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] font-medium focus:outline-hidden focus:border-[#0E6B5C] cursor-pointer"
                          >
                            {Object.keys(BANGLADESH_LOCATIONS).map((div) => (
                              <option key={div} value={div}>
                                {div}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    }
                    case 'checkout_district': {
                      const label = blk.nameBn && blk.nameBn !== 'District' ? blk.nameBn : t('জেলা', 'District');
                      const distOptions =
                        availableDistricts.length > 0
                          ? availableDistricts
                          : Object.keys(BANGLADESH_LOCATIONS.Dhaka?.districts || {});
                      return (
                        <div key={blk.id} data-testid="checkout-field-district">
                          <label className="text-[11px] font-semibold text-[#5C5A57] block mb-1">
                            {label}
                          </label>
                          <select
                            value={district}
                            onChange={(e) => handleDistrictChange(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] font-medium focus:outline-hidden focus:border-[#0E6B5C] cursor-pointer"
                          >
                            {distOptions.map((dist) => (
                              <option key={dist} value={dist}>
                                {dist}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    }
                    case 'checkout_thana': {
                      const label = blk.nameBn && blk.nameBn !== 'Thana' ? blk.nameBn : t('থানা / উপজেলা', 'Thana / Upazila');
                      return (
                        <div key={blk.id} data-testid="checkout-field-thana">
                          <label className="text-[11px] font-semibold text-[#5C5A57] block mb-1">
                            {label}
                          </label>
                          <select
                            value={upazila}
                            onChange={(e) => setUpazila(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] font-medium focus:outline-hidden focus:border-[#0E6B5C] cursor-pointer"
                          >
                            {availableUpazilas.map((upz) => (
                              <option key={upz} value={upz}>
                                {upz}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    }
                    case 'checkout_order_note': {
                      const label = blk.nameBn || t('অর্ডার নোট', 'Order Note');
                      return (
                        <div key={blk.id} className="pt-1" data-testid="checkout-field-order-note">
                          {!showOrderNote && !deliveryInstructions.trim() ? (
                            <button
                              type="button"
                              onClick={() => setShowOrderNote(true)}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0E6B5C] hover:underline cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{t(`${label} যোগ করুন`, 'Add order note')}</span>
                            </button>
                          ) : (
                            <div className="p-3 rounded-xl bg-white border border-[#EDE7DD] space-y-1.5">
                              <div className="flex items-center justify-between">
                                <label className="text-xs font-semibold text-[#1B1B1B] flex items-center gap-1.5">
                                  <FileText className="w-3.5 h-3.5 text-[#0E6B5C]" />
                                  <span>{label}</span>
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeliveryInstructions('');
                                    setShowOrderNote(false);
                                  }}
                                  className="text-[11px] text-[#9A968F] hover:text-[#1B1B1B] transition-colors cursor-pointer font-medium"
                                >
                                  {deliveryInstructions.trim() ? t('মুছুন', 'Remove') : t('লুকান', 'Hide')}
                                </button>
                              </div>
                              <textarea
                                rows={2}
                                value={deliveryInstructions}
                                onChange={(e) => setDeliveryInstructions(e.target.value)}
                                placeholder={
                                  blk.placeholder?.trim() ||
                                  t('ডেলিভারি সময় বা বিশেষ কোনো নির্দেশনা থাকলে লিখুন (ঐচ্ছিক)...', 'Delivery timing or special note (optional)...')
                                }
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#EDE7DD] bg-[#FAF6F0] text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-hidden focus:border-[#0E6B5C]"
                              />
                            </div>
                          )}
                        </div>
                      );
                    }
                    case 'checkout_delivery_instructions': {
                      const label = blk.nameBn || t('ডেলিভারি নির্দেশনা', 'Delivery Instructions');
                      return (
                        <div key={blk.id} data-testid="checkout-field-delivery-instructions">
                          <label className="text-xs font-semibold text-[#1B1B1B] block mb-1">
                            {label}
                          </label>
                          <textarea
                            rows={2}
                            value={deliverySpecialNote}
                            onChange={(e) => setDeliverySpecialNote(e.target.value)}
                            placeholder={
                              blk.placeholder?.trim() ||
                              t('ডেলিভারি ম্যানের জন্য বিশেষ নির্দেশনা (ঐচ্ছিক)', 'Special instructions for delivery rider (optional)')
                            }
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-hidden focus:border-[#0E6B5C] transition-colors"
                          />
                        </div>
                      );
                    }
                    case 'checkout_email': {
                      const label = blk.nameBn || t('ইমেইল', 'Email');
                      return (
                        <div key={blk.id} data-testid="checkout-field-email">
                          <label className="text-xs font-semibold text-[#1B1B1B] block mb-1">
                            {label}
                          </label>
                          <input
                            type="email"
                            value={customerEmail}
                            onChange={(e) => {
                              setCustomerEmail(e.target.value);
                              if (errors.email) {
                                setErrors((prev) => {
                                  const n = { ...prev };
                                  delete n.email;
                                  return n;
                                });
                              }
                            }}
                            placeholder={blk.placeholder?.trim() || 'yourname@gmail.com'}
                            className={`w-full px-3.5 py-2.5 text-sm rounded-xl border bg-white text-[#1B1B1B] placeholder:text-[#9A968F] ${
                              errors.email ? 'border-[#B91C1C]' : 'border-[#EDE7DD]'
                            } focus:outline-hidden focus:border-[#0E6B5C] transition-colors`}
                          />
                          {errors.email && <p className="text-[11px] text-[#B91C1C] mt-1">{errors.email}</p>}
                        </div>
                      );
                    }
                    case 'checkout_delivery_time': {
                      const label = blk.nameBn || t('ডেলিভারির সময়ের পছন্দ', 'Preferred Delivery Time');
                      return (
                        <div key={blk.id} data-testid="checkout-field-delivery-time">
                          <label className="text-xs font-semibold text-[#1B1B1B] block mb-1">
                            {label}
                          </label>
                          <input
                            type="text"
                            value={preferredDeliveryTime}
                            onChange={(e) => setPreferredDeliveryTime(e.target.value)}
                            placeholder={blk.placeholder?.trim() || t('যেমন: বিকাল ৩টা - ৬টা', 'e.g. Afternoon 3 PM - 6 PM')}
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#EDE7DD] bg-white text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-hidden focus:border-[#0E6B5C] transition-colors"
                          />
                        </div>
                      );
                    }
                    case 'text_announcement': {
                      const td = blk.textData;
                      if (!td?.title?.trim() && !td?.body?.trim()) return null;
                      return (
                        <div
                          key={blk.id}
                          className="p-3 rounded-xl border border-[#E7E0CF]"
                          style={{
                            backgroundColor: td?.bgColor || '#FFF9EC',
                            color: td?.textColor || '#1B1B1B',
                          }}
                        >
                          {td?.title?.trim() && (
                            <p className="text-xs font-bold mb-0.5">{td.title}</p>
                          )}
                          {td?.body?.trim() && (
                            <p className="text-xs leading-relaxed whitespace-pre-line">{td.body}</p>
                          )}
                        </div>
                      );
                    }
                    default:
                      return null;
                  }
                };

                const nodes: React.ReactNode[] = [];
                const isLocationType = (type: string) =>
                  type === 'checkout_division' || type === 'checkout_district' || type === 'checkout_thana';

                for (let i = 0; i < customerSectionBlocks.length; i++) {
                  const blk = customerSectionBlocks[i];
                  const next = customerSectionBlocks[i + 1];

                  // Pair adjacent Name + Phone into a clean 2-col row
                  if (
                    next &&
                    ((blk.type === 'checkout_name' && next.type === 'checkout_phone') ||
                      (blk.type === 'checkout_phone' && next.type === 'checkout_name'))
                  ) {
                    nodes.push(
                      <div key={`${blk.id}-${next.id}`} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {renderSingleField(blk)}
                        {renderSingleField(next)}
                      </div>
                    );
                    i++;
                    continue;
                  }

                  // Group contiguous enabled location selectors (Division / District / Thana) on mobile & desktop
                  if (isLocationType(blk.type)) {
                    const group: StorePageBlock[] = [blk];
                    while (i + 1 < customerSectionBlocks.length && isLocationType(customerSectionBlocks[i + 1].type)) {
                      i++;
                      group.push(customerSectionBlocks[i]);
                    }
                    const gridCols =
                      group.length === 1
                        ? 'grid-cols-1'
                        : group.length === 2
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : 'grid-cols-1 sm:grid-cols-3';
                    nodes.push(
                      <div key={group.map((g) => g.id).join('-')} className="pt-2 border-t border-[#EDE7DD]">
                        <div className={`grid ${gridCols} gap-2.5`}>
                          {group.map((g) => renderSingleField(g))}
                        </div>
                      </div>
                    );
                    continue;
                  }

                  nodes.push(renderSingleField(blk));
                }

                return nodes;
              })()}

              {/* Save / Update Address Action Bar (when adding a new address or editing a saved one) */}
              {((onAddAddress && selectedAddressPreset === 'custom' && fullAddress.trim().length > 0) ||
                (onUpdateAddress && editingAddressId)) && (
                <div className="pt-2.5 border-t border-[#EDE7DD] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(['Home', 'Office', 'Other'] as const).map((lbl) => (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => setNewAddressLabel(lbl)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          newAddressLabel === lbl
                            ? 'bg-[#0E6B5C] border-[#0E6B5C] text-white'
                            : 'bg-white border-[#EDE7DD] text-[#5C5A57] hover:border-[#0E6B5C]/60'
                        }`}
                      >
                        {lbl === 'Home'
                          ? t('বাসা', 'Home')
                          : lbl === 'Office'
                            ? t('অফিস', 'Office')
                            : t('অন্যান্য', 'Other')}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {editingAddressId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAddressId(null);
                          setAddressActionNotice(null);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#EDE7DD] bg-white text-xs font-semibold text-[#5C5A57] hover:text-[#1B1B1B] cursor-pointer"
                      >
                        {t('বাতিল', 'Cancel')}
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="checkout-save-address-btn"
                      onClick={handleSaveCurrentAddress}
                      className="px-3.5 py-1.5 rounded-lg bg-[#0E6B5C] hover:bg-[#0B564A] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {editingAddressId
                        ? t('ঠিকানা আপডেট করুন', 'Update Address')
                        : t('ঠিকানা সেভ করুন', 'Save Address')}
                    </button>
                  </div>
                </div>
              )}

              {/* Create an Account Checkbox for Guests */}
              {!currentCustomer ? (
                <div className="pt-2 border-t border-[#EDE7DD]">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={shouldCreateAccount}
                      onChange={(e) => {
                        setShouldCreateAccount(e.target.checked);
                        if (!e.target.checked) {
                          setErrors((prev) => {
                            const n = { ...prev };
                            delete n.email;
                            delete n.password;
                            return n;
                          });
                        }
                      }}
                      className="w-4 h-4 rounded text-[#0E6B5C] border-[#EDE7DD] focus:ring-[#0E6B5C] cursor-pointer accent-[#0E6B5C]"
                    />
                    <span className="text-xs font-semibold text-[#1B1B1B]">
                      {t('একটি অ্যাকাউন্ট তৈরি করুন', 'Create an account for faster checkout')}
                    </span>
                  </label>

                  {shouldCreateAccount && (
                    <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl bg-white border border-[#EDE7DD]">
                      {!showEmailField && (
                        <div>
                          <label className="text-xs font-semibold text-[#1B1B1B] block mb-1">
                            {t('ইমেইল', 'Email Address')} <span className="text-[#B91C1C]">*</span>
                          </label>
                          <input
                            type="email"
                            value={customerEmail}
                            onChange={(e) => {
                              setCustomerEmail(e.target.value);
                              if (errors.email) {
                                setErrors((prev) => {
                                  const n = { ...prev };
                                  delete n.email;
                                  return n;
                                });
                              }
                            }}
                            placeholder="yourname@gmail.com"
                            className={`w-full px-3 py-2 text-xs rounded-xl border bg-[#FAF6F0] text-[#1B1B1B] placeholder:text-[#9A968F] ${
                              errors.email ? 'border-[#B91C1C]' : 'border-[#EDE7DD]'
                            } focus:outline-hidden focus:border-[#0E6B5C]`}
                          />
                          {errors.email && <p className="text-[10px] text-[#B91C1C] mt-0.5">{errors.email}</p>}
                        </div>
                      )}

                      <div>
                        <label className="text-xs font-semibold text-[#1B1B1B] block mb-1">
                          {t('পাসওয়ার্ড', 'Password')} <span className="text-[#B91C1C]">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={guestPassword}
                            onChange={(e) => {
                              setGuestPassword(e.target.value);
                              if (errors.password) {
                                setErrors((prev) => {
                                  const n = { ...prev };
                                  delete n.password;
                                  return n;
                                });
                              }
                            }}
                            placeholder={t('ন্যূনতম ৪ অক্ষর', 'Min. 4 characters')}
                            className={`w-full pl-3 pr-8 py-2 text-xs rounded-xl border bg-[#FAF6F0] text-[#1B1B1B] placeholder:text-[#9A968F] ${
                              errors.password ? 'border-[#B91C1C]' : 'border-[#EDE7DD]'
                            } focus:outline-hidden focus:border-[#0E6B5C]`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9A968F] hover:text-[#1B1B1B] cursor-pointer"
                          >
                            {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        {errors.password && <p className="text-[10px] text-[#B91C1C] mt-0.5">{errors.password}</p>}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="pt-2 border-t border-[#EDE7DD] flex items-center justify-between text-xs">
                  <span className="text-[#5C5A57]">{t('কাস্টমার অ্যাকাউন্ট:', 'Account:')}</span>
                  <span className="font-semibold text-[#1E7A46] flex items-center gap-1">
                    <CheckCircle className="w-3.5 h-3.5" />
                    <span>{currentCustomer.name}</span>
                  </span>
                </div>
              )}
            </div>

            {/* 2. Delivery Method - Inside Dhaka & Outside Dhaka */}
            <div className="bg-[#FAF6F0] border border-[#EDE7DD] rounded-xl p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#1B1B1B] flex items-center gap-2">
                <span className="w-5 h-5 rounded-md bg-[#0E6B5C] text-white flex items-center justify-center text-[11px] font-bold">2</span>
                <span>{t('ডেলিভারি এলাকা', 'Delivery Zone')}</span>
              </h3>

              <div className={`grid ${subDhakaZoneConfig ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'} gap-2.5`}>
                <button
                  type="button"
                  onClick={() => setSelectedDeliveryMethod('inside')}
                  className={`p-3 rounded-xl border-[1.5px] text-left transition-colors cursor-pointer ${
                    selectedDeliveryMethod === 'inside'
                      ? 'border-[#0E6B5C] bg-[#ECF5F3]'
                      : 'border-[#EDE7DD] bg-white hover:border-[#0E6B5C]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs sm:text-sm font-bold text-[#1B1B1B] truncate">{t('ঢাকার ভেতরে', 'Inside Dhaka')}</span>
                    <span className="text-xs sm:text-sm font-bold text-[#0E6B5C] shrink-0">
                      {unifiedDeliveryCalc.isFreeByThreshold ? t('ফ্রি', 'FREE') : formatTaka(insideZoneConfig.charge, isBn)}
                    </span>
                  </div>
                </button>

                {subDhakaZoneConfig && (
                  <button
                    type="button"
                    onClick={() => setSelectedDeliveryMethod('sub_dhaka')}
                    className={`p-3 rounded-xl border-[1.5px] text-left transition-colors cursor-pointer ${
                      selectedDeliveryMethod === 'sub_dhaka'
                        ? 'border-[#0E6B5C] bg-[#ECF5F3]'
                        : 'border-[#EDE7DD] bg-white hover:border-[#0E6B5C]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs sm:text-sm font-bold text-[#1B1B1B] truncate">{t('সাব-ঢাকা', 'Sub-Dhaka')}</span>
                      <span className="text-xs sm:text-sm font-bold text-[#0E6B5C] shrink-0">
                        {unifiedDeliveryCalc.isFreeByThreshold ? t('ফ্রি', 'FREE') : formatTaka(subDhakaZoneConfig.charge, isBn)}
                      </span>
                    </div>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSelectedDeliveryMethod('outside')}
                  className={`p-3 rounded-xl border-[1.5px] text-left transition-colors cursor-pointer ${
                    selectedDeliveryMethod === 'outside'
                      ? 'border-[#0E6B5C] bg-[#ECF5F3]'
                      : 'border-[#EDE7DD] bg-white hover:border-[#0E6B5C]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs sm:text-sm font-bold text-[#1B1B1B] truncate">{t('ঢাকার বাইরে', 'Outside Dhaka')}</span>
                    <span className="text-xs sm:text-sm font-bold text-[#0E6B5C] shrink-0">
                      {unifiedDeliveryCalc.isFreeByThreshold ? t('ফ্রি', 'FREE') : formatTaka(outsideZoneConfig.charge, isBn)}
                    </span>
                  </div>
                </button>
              </div>
            </div>

            {/* 3. Payment Method — hidden completely when COD is the ONLY enabled option (Rule 2) */}
            {!isCodOnlyMode && (
            <div className="bg-[#FAF6F0] border border-[#EDE7DD] rounded-xl p-4 space-y-3" data-testid="checkout-payment-section">
              {showPaymentPicker ? (
                <h3
                  data-testid="checkout-payment-method-heading"
                  className="text-xs font-bold uppercase tracking-wider text-[#1B1B1B] flex items-center gap-2"
                >
                  <span className="w-5 h-5 rounded-md bg-[#0E6B5C] text-white flex items-center justify-center text-[11px] font-bold">3</span>
                  <span>{t('পেমেন্ট মাধ্যম', 'Payment Method')}</span>
                </h3>
              ) : isSingleAdvanceOnlyMode ? (
                <div
                  data-testid="checkout-single-advance-heading"
                  className="flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-md bg-[#0E6B5C] text-white flex items-center justify-center text-[11px] font-bold">3</span>
                    <span className="text-sm font-bold text-[#1B1B1B]">
                      {effectiveDeliveryAllowed
                        ? t('শুধু ডেলিভারি চার্জ অগ্রিম', 'Delivery Charge Advance Only')
                        : t('সম্পূর্ণ অগ্রিম পেমেন্ট', 'Full Advance Payment')}
                    </span>
                  </div>
                  <span className="text-xs font-bold text-[#0E6B5C]">
                    ৳{advanceAmountPayable.toLocaleString('en-BD')}
                  </span>
                </div>
              ) : null}

              {allowedOptionsCount === 0 ? (
                <div className="p-3 rounded-xl bg-[#FFF9EC] border border-[#E9A426]/40 text-xs text-[#92400E] font-medium">
                  {t(
                    'বর্তমানে কোনো পেমেন্ট অপশন চালু নেই। অনুগ্রহ করে পরে চেষ্টা করুন।',
                    'No payment options are currently enabled. Please try again later.'
                  )}
                </div>
              ) : showPaymentPicker ? (
                <>
                  <div className={`grid ${paymentGridCols} gap-2.5`} data-testid="checkout-payment-picker">
                    {/* 1. Cash on Delivery */}
                    {effectiveCodAllowed && (
                      <button
                        type="button"
                        data-testid="checkout-picker-option-cod"
                        onClick={() => {
                          setPaymentOptionType('cod');
                          setErrors((prev) => {
                            if (!prev.general) return prev;
                            const next = { ...prev };
                            delete next.general;
                            return next;
                          });
                        }}
                        className={`p-3 rounded-xl border-[1.5px] text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                          resolvedPaymentOptionType === 'cod'
                            ? 'border-[#0E6B5C] bg-[#ECF5F3]'
                            : 'border-[#EDE7DD] bg-white hover:border-[#0E6B5C]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <div className="w-7 h-7 rounded-lg bg-white border border-[#EDE7DD] text-[#0E6B5C] flex items-center justify-center shrink-0">
                            <Banknote className="w-4 h-4" />
                          </div>
                          {resolvedPaymentOptionType === 'cod' && (
                            <CheckCircle className="w-4 h-4 text-[#0E6B5C] shrink-0" />
                          )}
                        </div>
                        <div>
                          <span className="text-xs font-bold text-[#1B1B1B] leading-tight block">
                            {t('ক্যাশ অন ডেলিভারি', 'Cash on Delivery')}
                          </span>
                          <span className="text-xs font-bold text-[#0E6B5C] mt-0.5 block">
                            ৳{finalTotal.toLocaleString('en-BD')}
                          </span>
                        </div>
                      </button>
                    )}

                    {/* 2. Delivery Charge Advance */}
                    {effectiveDeliveryAllowed && (
                      <button
                        type="button"
                        data-testid="checkout-picker-option-delivery_only"
                        onClick={() => {
                          setPaymentOptionType('delivery_only');
                          setErrors((prev) => {
                            if (!prev.general) return prev;
                            const next = { ...prev };
                            delete next.general;
                            return next;
                          });
                        }}
                        className={`p-3 rounded-xl border-[1.5px] text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                          resolvedPaymentOptionType === 'delivery_only'
                            ? 'border-[#0E6B5C] bg-[#ECF5F3]'
                            : 'border-[#EDE7DD] bg-white hover:border-[#0E6B5C]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <div className="w-7 h-7 rounded-lg bg-white border border-[#EDE7DD] text-[#0E6B5C] flex items-center justify-center shrink-0">
                            <Truck className="w-4 h-4" />
                          </div>
                          {resolvedPaymentOptionType === 'delivery_only' && (
                            <CheckCircle className="w-4 h-4 text-[#0E6B5C] shrink-0" />
                          )}
                        </div>
                        <div>
                          <span className="text-xs font-bold text-[#1B1B1B] leading-tight block">
                            {t('শুধু ডেলিভারি চার্জ অগ্রিম', 'Delivery Charge Advance')}
                          </span>
                          <span className="text-xs font-bold text-[#0E6B5C] mt-0.5 block">
                            ৳{deliveryCharge.toLocaleString('en-BD')}
                          </span>
                        </div>
                      </button>
                    )}

                    {/* 3. Full Advance */}
                    {effectiveFullAllowed && (
                      <button
                        type="button"
                        data-testid="checkout-picker-option-full"
                        onClick={() => {
                          setPaymentOptionType('full');
                          setErrors((prev) => {
                            if (!prev.general) return prev;
                            const next = { ...prev };
                            delete next.general;
                            return next;
                          });
                        }}
                        className={`p-3 rounded-xl border-[1.5px] text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                          resolvedPaymentOptionType === 'full'
                            ? 'border-[#0E6B5C] bg-[#ECF5F3]'
                            : 'border-[#EDE7DD] bg-white hover:border-[#0E6B5C]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <div className="w-7 h-7 rounded-lg bg-white border border-[#EDE7DD] text-[#0E6B5C] flex items-center justify-center shrink-0">
                            <Wallet className="w-4 h-4" />
                          </div>
                          {resolvedPaymentOptionType === 'full' && (
                            <CheckCircle className="w-4 h-4 text-[#0E6B5C] shrink-0" />
                          )}
                        </div>
                        <div>
                          <span className="text-xs font-bold text-[#1B1B1B] leading-tight block">
                            {t('সম্পূর্ণ অগ্রিম পেমেন্ট', 'Full Advance Payment')}
                          </span>
                          <span className="text-xs font-bold text-[#0E6B5C] mt-0.5 block">
                            ৳{finalTotal.toLocaleString('en-BD')}
                          </span>
                        </div>
                      </button>
                    )}
                  </div>

                  {/* Rule 4: When picker is visible and COD is selected, show the plain COD line under the picker */}
                  {resolvedPaymentOptionType === 'cod' && (
                    <div
                      data-testid="checkout-cod-info-line"
                      className="flex items-start gap-2.5 pt-1"
                    >
                      <Truck className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[15px] font-semibold text-slate-900 leading-snug">
                          {t('ক্যাশ অন ডেলিভারি', 'Cash on Delivery')}
                        </p>
                        <p className="text-[13px] text-[#6B7280] leading-snug">
                          {t('প্রোডাক্ট হাতে পেয়ে মূল্য পরিশোধ করুন', 'Pay when you receive your product')}
                        </p>
                      </div>
                    </div>
                  )}
                </>
              ) : null}

              {/* Manual Mobile Banking & Gateway Box ONLY when PayVerify is NOT connected */}
              {!isPayVerifyConnected && allowedOptionsCount > 0 && resolvedPaymentOptionType !== 'cod' && (
                <div className="p-3.5 rounded-xl bg-white border border-[#EDE7DD] text-xs space-y-3">
                  {activeGateways.length === 0 ? (
                    <div className="p-3 rounded-xl bg-[#FFF9EC] border border-[#E9A426]/40 text-xs text-[#92400E]">
                      {t(
                        'PayVerify-তে এখনো কোনো পেমেন্ট নম্বর সেট করা হয়নি। অনুগ্রহ করে ক্যাশ অন ডেলিভারি বেছে নিন।',
                        'No receiving payment number is configured in PayVerify yet. Please use Cash on Delivery.'
                      )}
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="text-[11px] font-semibold text-[#5C5A57] block mb-1.5">
                          {t('গেটওয়ে নির্বাচন করুন:', 'Select Gateway:')}
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {activeGateways.map((gw) => {
                            const pvKey = gw.payverifyMethodKey || matchPayVerifyMethodKey(gw);
                            const isCard =
                              gw.accountType === 'Card' ||
                              gw.name.toLowerCase().includes('card') ||
                              gw.name.toLowerCase().includes('visa') ||
                              gw.name.toLowerCase().includes('master');
                            const isBank =
                              gw.accountType === 'Bank' ||
                              gw.name.toLowerCase().includes('bank') ||
                              gw.name.toLowerCase().includes('cellfin');
                            const isSelected = currentGateway?.id === gw.id;

                            return (
                              <button
                                key={gw.id}
                                type="button"
                                onClick={() => setSelectedGatewayId(gw.id)}
                                className={`py-1.5 px-3 rounded-xl border-[1.5px] text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                                  isSelected
                                    ? 'border-[#0E6B5C] bg-[#0E6B5C] text-white'
                                    : 'border-[#0E6B5C] bg-white text-[#0E6B5C] hover:bg-[#ECF5F3]'
                                }`}
                              >
                                {pvKey ? (
                                  <IntegrationLogo
                                    id={pvKey}
                                    size="sm"
                                    className="!w-5 !h-5 !rounded-md bg-white shrink-0"
                                  />
                                ) : isCard ? (
                                  <CreditCard className="w-3.5 h-3.5 shrink-0" />
                                ) : isBank ? (
                                  <Building className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span>{gw.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {currentGateway && (
                        <div className="p-3 bg-[#FAF6F0] border border-[#EDE7DD] rounded-xl space-y-2">
                          <div className="flex items-center justify-between gap-2 p-2.5 bg-white rounded-xl border border-[#EDE7DD]">
                            <div className="flex items-center gap-2 min-w-0">
                              {(currentGateway.payverifyMethodKey || matchPayVerifyMethodKey(currentGateway)) && (
                                <IntegrationLogo
                                  id={
                                    currentGateway.payverifyMethodKey ||
                                    matchPayVerifyMethodKey(currentGateway) ||
                                    ''
                                  }
                                  size="sm"
                                  className="!w-6 !h-6 !rounded-md shrink-0"
                                />
                              )}
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#9A968F] hidden sm:inline shrink-0">
                                {currentGateway.name}:
                              </span>
                              <span
                                data-testid="checkout-gateway-receiving-number"
                                className="text-xs sm:text-sm font-bold font-mono text-[#1B1B1B] tracking-wider truncate select-all"
                              >
                                {currentGateway.accountNumber}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyNumber(currentGateway.accountNumber)}
                                className="p-1 rounded-md text-[#5C5A57] hover:text-[#0E6B5C] hover:bg-[#ECF5F3] transition-colors cursor-pointer shrink-0"
                                title={copiedNumber ? t('কপি হয়েছে!', 'Copied!') : t('নম্বর কপি করুন', 'Copy number')}
                                aria-label="Copy Account Number"
                              >
                                {copiedNumber ? (
                                  <Check className="w-3.5 h-3.5 text-[#1E7A46]" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>

                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#FDF5E4] text-[#1B1B1B] border border-[#E9A426]/50 whitespace-nowrap shrink-0">
                              {currentGateway.txType || 'Send Money'}
                            </span>
                          </div>

                          <div className="p-2.5 rounded-xl bg-white border border-[#EDE7DD] flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#5C5A57]">{t('এখন প্রদেয়:', 'Payable Now:')}</span>
                            <span className="font-bold text-sm text-[#0E6B5C]">
                              ৳ {advanceAmountPayable.toLocaleString('en-BD')}
                            </span>
                          </div>

                          {currentGateway.payverifySynced && currentGateway.payverifyMethodKey && (
                            <div className="space-y-1.5">
                              <button
                                type="button"
                                data-testid="checkout-open-payverify-btn"
                                disabled={payverifySessionLoading}
                                onClick={() => handleOpenPayVerifyCheckout()}
                                className="w-full py-2 px-3 rounded-xl bg-[#ECF5F3] hover:bg-teal-100 border border-[#0E6B5C]/30 text-[#0E6B5C] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                              >
                                {payverifySessionLoading ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {t(
                                    'PayVerify পেমেন্ট পেজে যান / যাচাই করুন',
                                    'Pay & Verify on PayVerify Page'
                                  )}
                                </span>
                              </button>
                              {payverifyVerifiedResult &&
                                payverifyVerifiedResult.receivingNumber ===
                                  currentGateway.accountNumber && (
                                  <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800 flex items-center gap-1.5">
                                    <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                    <span>
                                      {payverifyVerifiedResult.verified
                                        ? t(
                                            'PayVerify যাচাই সম্পন্ন হয়েছে — এখন অর্ডার নিশ্চিত করুন।',
                                            'Verified by PayVerify — click Place Order to finish.'
                                          )
                                        : t(
                                            'PayVerify-তে পেমেন্ট তথ্য জমা হয়েছে — এখন অর্ডার নিশ্চিত করুন।',
                                            'Submitted to PayVerify — click Place Order to finish.'
                                          )}
                                    </span>
                                  </div>
                                )}
                            </div>
                          )}

                          {resolvedPaymentOptionType === 'delivery_only' && (
                            <p className="text-[11px] text-[#5C5A57] bg-[#FDF5E4] p-2 rounded-xl border border-[#E9A426]/40">
                              {t('বাকি টাকা', 'Remaining balance')} <strong className="text-[#1B1B1B]">৳{dueOnDelivery.toLocaleString('en-BD')}</strong> {t('পণ্য পাওয়ার পর ডেলিভারিম্যানকে পরিশোধ করবেন।', 'payable upon delivery.')}
                            </p>
                          )}

                          {currentGateway.instructions && (
                            <div className="text-[11px] text-[#5C5A57] bg-white p-2.5 rounded-xl border border-[#EDE7DD] leading-relaxed">
                              <span className="font-bold text-[#1B1B1B] block text-[10px] uppercase tracking-wider mb-0.5">
                                {t('নির্দেশনা:', 'Instructions:')}
                              </span>
                              {currentGateway.instructions}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  {/* Sender Number & TrxID inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                    <div>
                      <label className="text-xs font-semibold text-[#1B1B1B] block mb-1">
                        {t('প্রেরকের মোবাইল নম্বর', 'Sender Mobile Number')} <span className="text-[#B91C1C]">*</span>
                      </label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={11}
                        value={senderMobile}
                        onChange={(e) => {
                          const cleaned = cleanBDPhoneNumber(e.target.value);
                          setSenderMobile(cleaned);
                          if (errors.senderMobile) {
                            setErrors((prev) => {
                              const n = { ...prev };
                              delete n.senderMobile;
                              return n;
                            });
                          }
                        }}
                        placeholder="017XXXXXXXX"
                        className={`w-full px-3 py-2 text-xs font-mono rounded-xl border ${
                          errors.senderMobile ? 'border-[#B91C1C]' : 'border-[#EDE7DD]'
                        } bg-[#FAF6F0] text-[#1B1B1B] placeholder:text-[#9A968F] focus:outline-hidden focus:border-[#0E6B5C]`}
                      />
                      {errors.senderMobile && (
                        <p className="text-[10px] text-[#B91C1C] mt-0.5">{errors.senderMobile}</p>
                      )}
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-[#1B1B1B] block mb-1">
                        {t('ট্রানজেকশন আইডি (TrxID)', 'Transaction ID (TrxID)')} <span className="text-[#B91C1C]">*</span>
                      </label>
                      <input
                        type="text"
                        value={transactionId}
                        onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                        placeholder="e.g. 9J2B81X4A"
                        className={`w-full px-3 py-2 text-xs rounded-xl border ${
                          errors.transactionId ? 'border-[#B91C1C]' : 'border-[#EDE7DD]'
                        } bg-[#FAF6F0] text-[#1B1B1B] placeholder:text-[#9A968F] font-mono uppercase focus:outline-hidden focus:border-[#0E6B5C]`}
                      />
                      {errors.transactionId && (
                        <p className="text-[10px] text-[#B91C1C] mt-0.5">{errors.transactionId}</p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Any owner-added text/notice blocks placed after Payment Method */}
            {(() => {
              const paymentIndex = enabledCheckoutBlocks.findIndex((b) => b.type === 'checkout_payment');
              if (paymentIndex < 0) return null;
              const trailingNotices = enabledCheckoutBlocks.filter(
                (b, idx) => b.type === 'text_announcement' && idx > paymentIndex
              );
              if (trailingNotices.length === 0) return null;
              return trailingNotices.map((blk) => {
                const td = blk.textData;
                if (!td?.title?.trim() && !td?.body?.trim()) return null;
                return (
                  <div
                    key={blk.id}
                    className="p-3.5 rounded-xl border border-[#E7E0CF]"
                    style={{
                      backgroundColor: td?.bgColor || '#FFF9EC',
                      color: td?.textColor || '#1B1B1B',
                    }}
                  >
                    {td?.title?.trim() && <p className="text-xs font-bold mb-0.5">{td.title}</p>}
                    {td?.body?.trim() && (
                      <p className="text-xs leading-relaxed whitespace-pre-line">{td.body}</p>
                    )}
                  </div>
                );
              });
            })()}
          </div>

          {/* Right Column: Sticky Order Summary & Placement */}
          <div className="lg:col-span-5 p-4 sm:p-5 md:p-6 bg-[#FAF6F0] border-t lg:border-t-0 lg:border-l border-[#EDE7DD] flex flex-col justify-between pb-20 sm:pb-6 lg:pb-6">
            <div className="lg:sticky lg:top-5 space-y-4">
              {/* Other Cart Items Card (if any) */}
              {otherCartItems.length > 0 && (
                <div className="p-3.5 bg-white border border-[#EDE7DD] rounded-xl shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-xl bg-[#ECF5F3] text-[#0E6B5C] flex items-center justify-center shrink-0">
                        <ShoppingCart className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <h4 className="sf-serif text-xs sm:text-sm font-bold text-[#1B1B1B] leading-tight truncate">
                          {t('আপনার কার্টের পণ্য', 'Items in Your Cart')} ({otherCartItems.length})
                        </h4>
                        <p className="text-[11px] text-[#5C5A57] mt-0.5">
                          {t('একত্রে অর্ডার করুন', 'Combine and checkout together')}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddAllCartItemsToCheckout}
                      className="px-3 py-1.5 bg-[#0E6B5C] hover:bg-[#0B564A] text-white rounded-xl text-[11px] font-semibold transition-colors flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3 h-3 stroke-[2.5]" />
                      <span>{t('সব যোগ করুন', 'Add All')} (+৳{otherCartItemsTotal.toLocaleString('en-BD')})</span>
                    </button>
                  </div>

                  {/* List of other cart items */}
                  <div className="space-y-1.5 max-h-36 sm:max-h-44 overflow-y-auto pr-1">
                    {otherCartItems.map((cItem, idx) => {
                      const p = (products || []).find((pr) => pr.id === cItem.productId);
                      return (
                        <div
                          key={cItem.productId + (cItem.variant || '') + idx}
                          className="flex items-center justify-between gap-2 p-2 bg-[#FAF6F0] rounded-xl border border-[#EDE7DD]"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <CartItemImage
                              item={cItem}
                              product={p}
                              sizeClassName="w-9 h-9 rounded-lg shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-[#1B1B1B] truncate leading-snug" title={cItem.productName}>
                                {cItem.productName}
                              </p>
                              <div className="flex items-center gap-1.5 text-[11px] text-[#5C5A57] mt-0.5">
                                <span className="font-bold text-[#1B1B1B]">
                                  ৳{cItem.price.toLocaleString('en-BD')}
                                </span>
                                <span className="text-[10px] text-[#9A968F]">× {cItem.quantity}</span>
                                {formatOrderItemVariantLabel(cItem) && (
                                  <span className="text-[#0E6B5C] bg-[#ECF5F3] px-1.5 py-0.5 rounded text-[10px] font-medium">
                                    {formatOrderItemVariantLabel(cItem)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAddSingleCartItemToCheckout(cItem)}
                            className="px-2.5 py-1 bg-white hover:bg-[#ECF5F3] text-[#0E6B5C] rounded-xl text-[11px] font-semibold shrink-0 transition-colors border-[1.5px] border-[#0E6B5C] flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3 stroke-[2.5]" />
                            <span>{t('যোগ করুন', 'Add')}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Single Unified Order Summary Card with Inline Color & Size Selectors */}
              <div className="bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] p-4 space-y-3.5">
                <div className="flex items-center justify-between pb-2.5 border-b border-[#EDE7DD]">
                  <h3 className="sf-serif text-sm sm:text-base font-bold text-[#1B1B1B]">
                    {t('অর্ডার বিবরণী', 'Order Summary')} ({itemsList.length})
                  </h3>
                  <span className="text-[11px] text-[#9A968F] font-medium">
                    {t('পরিবর্তনযোগ্য', 'Editable')}
                  </span>
                </div>

                {/* Items List with Inline Variation & Quantity Controls */}
                {itemsList.length === 0 ? (
                  <div className="p-5 text-center bg-[#FAF6F0] rounded-xl border border-[#EDE7DD] text-xs text-[#5C5A57]">
                    <p>{t('আপনার কার্ট খালি আছে।', 'Your cart is empty.')}</p>
                    <button
                      type="button"
                      onClick={onClose}
                      className="mt-3 px-4 py-2 bg-[#0E6B5C] hover:bg-[#0B564A] text-white rounded-xl text-xs font-semibold cursor-pointer transition-colors"
                    >
                      {t('শপিং চালিয়ে যান', 'Continue Shopping')}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {itemsList.map((item, index) => {
                      const prod = (products || []).find((p) => p.id === item.productId);
                      const schema = resolveProductVariantSchema(prod, variantTypes);
                      const variantLabel = formatOrderItemVariantLabel(item);
                      const currentAttrs = item.variantAttributes || {};

                      return (
                        <div
                          key={`${item.productId}_${item.variantId || item.variant || ''}_${index}`}
                          className="p-2.5 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD] space-y-2"
                        >
                          <div className="flex items-start gap-2.5">
                            <CartItemImage
                              item={item}
                              product={prod}
                              sizeClassName="w-11 h-11 rounded-lg shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="text-xs font-semibold text-[#1B1B1B] truncate leading-snug" title={item.productName}>
                                  {item.productName}
                                </p>
                                {Boolean(item.isPreOrder) && (
                                  <span
                                    data-testid="checkout-item-preorder-badge"
                                    className="inline-flex items-center px-1.5 py-0.5 rounded border border-[#0F766E] text-[#0F766E] bg-white text-[10px] font-bold leading-none shrink-0"
                                  >
                                    প্রি অর্ডার
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-2 mt-1.5">
                                <div className="flex items-center gap-1.5">
                                  {(() => {
                                    const itemMaxStock = resolveCartItemMaxStock(item, products);
                                    const atMaxStock = itemMaxStock !== null && item.quantity >= itemMaxStock;
                                    return (
                                      <>
                                        <div className="flex items-center border border-[#EDE7DD] rounded-lg bg-white h-6 px-0.5">
                                          <button
                                            type="button"
                                            onClick={() => handleUpdateItemQuantity(item.productId, Math.max(1, item.quantity - 1), index)}
                                            disabled={item.quantity <= 1}
                                            className="w-5 h-5 flex items-center justify-center text-[#1B1B1B] hover:bg-[#FAF6F0] disabled:opacity-30 rounded text-xs font-bold cursor-pointer"
                                            aria-label="Decrease quantity"
                                          >
                                            -
                                          </button>
                                          <span className="text-[11px] font-bold text-[#1B1B1B] px-1.5 select-none min-w-[18px] text-center">
                                            {item.quantity}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => handleUpdateItemQuantity(item.productId, item.quantity + 1, index)}
                                            disabled={atMaxStock}
                                            title={atMaxStock ? t(`সর্বোচ্চ স্টক ${itemMaxStock}টি`, `Max available stock: ${itemMaxStock}`) : undefined}
                                            className="w-5 h-5 flex items-center justify-center text-[#1B1B1B] hover:bg-[#FAF6F0] disabled:opacity-30 disabled:cursor-not-allowed rounded text-xs font-bold cursor-pointer"
                                            aria-label="Increase quantity"
                                          >
                                            +
                                          </button>
                                        </div>
                                        <span className="text-[11px] text-[#9A968F]">
                                          × ৳{item.price.toLocaleString('en-BD')}
                                        </span>
                                        {atMaxStock && (
                                          <span className="text-[10px] font-semibold text-amber-700">
                                            ({t(`স্টক: ${itemMaxStock}`, `Stock: ${itemMaxStock}`)})
                                          </span>
                                        )}
                                      </>
                                    );
                                  })()}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-xs font-bold text-[#1B1B1B]">
                                    ৳{(item.price * item.quantity).toLocaleString('en-BD')}
                                  </span>
                                  {itemsList.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveProductItem(item.productId, index)}
                                      className="p-1 rounded-lg text-[#9A968F] hover:text-[#B91C1C] hover:bg-white transition-colors cursor-pointer"
                                      title="Remove item"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Compact Inline Unified Per-Axis Variation Selectors */}
                          {schema.axes.length > 0 ? (
                            <div className="pt-2 border-t border-[#EDE7DD] space-y-1.5">
                              {schema.axes.map((axis) => {
                                const isColor = isColorAxis(axis);
                                const selectedVal = currentAttrs[axis.typeName] || '';

                                return (
                                  <div
                                    key={axis.typeId || axis.typeName}
                                    className="flex items-center gap-1.5 flex-wrap"
                                  >
                                    <span className="text-[10px] font-semibold text-[#5C5A57] shrink-0">
                                      {axis.typeName}:
                                    </span>
                                    <div className="flex items-center gap-1 flex-wrap">
                                      {axis.values.map((val, vIdx) => {
                                        const valDisplay = formatVariantValueDisplay(
                                          val,
                                          axis.unit,
                                          axis.kind
                                        );
                                        const isSelected =
                                          selectedVal.toLowerCase() === valDisplay.toLowerCase() ||
                                          selectedVal.toLowerCase() === val.label.toLowerCase();
                                        const outOfStock =
                                          schema.variants.length > 0 &&
                                          isVariantChoiceOutOfStock(
                                            prod,
                                            axis.typeName,
                                            valDisplay,
                                            currentAttrs,
                                            variantTypes
                                          );
                                        const swatchHex = isColor
                                          ? resolveVariantColorHex(val.label, val.colorHex)
                                          : '';

                                        return (
                                          <button
                                            key={valDisplay || vIdx}
                                            type="button"
                                            disabled={outOfStock}
                                            onClick={() =>
                                              !outOfStock &&
                                              handleSelectAxisValueForProduct(index, axis, valDisplay)
                                            }
                                            title={
                                              outOfStock
                                                ? `${valDisplay} (${t('স্টকে নেই', 'Out of stock')})`
                                                : valDisplay
                                            }
                                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold transition-all border ${
                                              outOfStock
                                                ? 'border-[#EDE7DD] bg-[#F3F0EA] text-[#9A968F] opacity-55 line-through cursor-not-allowed'
                                                : isSelected
                                                ? isColor
                                                  ? 'border-[#0E6B5C] bg-[#ECF5F3] text-[#0E6B5C] cursor-pointer'
                                                  : 'border-[#0E6B5C] bg-[#0E6B5C] text-white cursor-pointer'
                                                : 'border-[#EDE7DD] bg-white text-[#1B1B1B] hover:border-[#0E6B5C] cursor-pointer'
                                            }`}
                                          >
                                            {isColor && (
                                              <span
                                                className="w-2.5 h-2.5 rounded-full border border-[#1B1B1B]/15 shrink-0"
                                                style={{ backgroundColor: swatchHex }}
                                              />
                                            )}
                                            <span>{valDisplay}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : variantLabel ? (
                            <p className="text-[10px] font-medium text-[#5C5A57] pt-1 border-t border-[#EDE7DD] truncate">
                              {variantLabel}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Price Calculation in ৳ BDT */}
                <div className="pt-3 border-t border-[#EDE7DD] space-y-2 text-xs">
                  <div className="flex justify-between text-[#5C5A57]">
                    <span>{t('সাবটোটাল', 'Subtotal')}</span>
                    <span className="font-semibold text-[#1B1B1B]">{formatTaka(subtotal, isBn)}</span>
                  </div>

                  {discountAmount > 0 && (
                    <div className="flex justify-between text-[#1E7A46] font-semibold">
                      <span>{t('ডিসকাউন্ট', 'Discount')} ({couponCode})</span>
                      <span>- {formatTaka(discountAmount, isBn)}</span>
                    </div>
                  )}

                  <div className="flex justify-between text-[#5C5A57]">
                    <span>{t('ডেলিভারি চার্জ', 'Delivery Charge')}</span>
                    <span className="font-semibold text-[#1B1B1B]">
                      {deliveryCharge === 0 ? t('ফ্রি', 'FREE') : formatTaka(deliveryCharge, isBn)}
                    </span>
                  </div>

                  <div className="pt-2.5 border-t border-[#EDE7DD] flex justify-between items-baseline text-base font-bold text-[#1B1B1B]">
                    <span>{t('সর্বমোট মূল্য', 'Total Amount')}</span>
                    <span className="text-[#0E6B5C] text-lg font-bold">{formatTaka(finalTotal, isBn)}</span>
                  </div>

                  {/* Dynamic breakdown based on payment method */}
                  {resolvedPaymentOptionType === 'delivery_only' && (
                    <div className="p-2.5 rounded-xl bg-[#FDF5E4] border border-[#E9A426]/40 text-[11px] space-y-1">
                      <div className="flex justify-between text-[#1B1B1B] font-semibold">
                        <span>{t('অগ্রিম (ডেলিভারি চার্জ):', 'Advance (Delivery Charge):')}</span>
                        <span>{formatTaka(advanceAmountPayable, isBn)}</span>
                      </div>
                      <div className="flex justify-between text-[#5C5A57] font-semibold">
                        <span>{t('ডেলিভারিতে প্রদেয়:', 'Due on Delivery:')}</span>
                        <span>{formatTaka(dueOnDelivery, isBn)}</span>
                      </div>
                    </div>
                  )}

                  {resolvedPaymentOptionType === 'full' && (
                    <div className="p-2.5 rounded-xl bg-[#ECF5F3] border border-[#0E6B5C]/20 text-[11px] flex justify-between text-[#1E7A46] font-semibold">
                      <span>{t('সম্পূর্ণ অগ্রিম পরিশোধিত:', 'Full Advance Paid:')}</span>
                      <span>{formatTaka(finalTotal, isBn)} {t('(বাকি: ৳০)', '(Due: ৳0)')}</span>
                    </div>
                  )}
                </div>

                {/* Place Order CTA */}
                <div className="pt-2 space-y-3">
                  {/* Rule 2: COD-only plain info line directly above the order-place button area */}
                  {isCodOnlyMode && (
                    <div
                      data-testid="checkout-cod-only-info-line"
                      className="flex items-start gap-2.5"
                    >
                      <Truck className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[15px] font-semibold text-slate-900 leading-snug">
                          {t('ক্যাশ অন ডেলিভারি', 'Cash on Delivery')}
                        </p>
                        <p className="text-[13px] text-[#6B7280] leading-snug">
                          {t('প্রোডাক্ট হাতে পেয়ে মূল্য পরিশোধ করুন', 'Pay when you receive your product')}
                        </p>
                      </div>
                    </div>
                  )}

                  <TurnstileWidget
                    purpose="checkout"
                    onTokenChange={setTurnstileToken}
                    onRequiredChange={setTurnstileRequired}
                    resetSignal={turnstileReset}
                    className="mb-2"
                  />
                  {errors.general && (
                    <div
                      role="alert"
                      className="mb-3 p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-medium flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="break-words">{errors.general}</span>
                    </div>
                  )}
                  <button
                    type="button"
                    data-testid="checkout-place-order-btn"
                    disabled={isSubmitting || payverifySessionLoading || cartItems.length === 0 || isCheckoutBlockedByMaintenance}
                    onClick={handlePlaceOrder}
                    className="w-full py-3.5 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isCheckoutBlockedByMaintenance ? (
                      <span>{t('অর্ডার সাময়িকভাবে বন্ধ', 'Ordering Paused')}</span>
                    ) : isSubmitting || payverifySessionLoading ? (
                      <span className="flex items-center gap-2">
                        <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        {isPayVerifyAdvanceMode
                          ? t('পেমেন্ট সেশন তৈরি হচ্ছে...', 'Opening Payment Session...')
                          : t('অর্ডার প্রসেস হচ্ছে...', 'Processing Order...')}
                      </span>
                    ) : isPayVerifyAdvanceMode ? (
                      <span className="flex items-center gap-2">
                        <span>{t('পেমেন্ট করুন', 'Pay Now')}</span>
                        <ArrowRight className="w-4 h-4" />
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <span>{t('অর্ডার নিশ্চিত করুন', 'Place Order')} (৳{finalTotal.toLocaleString('en-BD')})</span>
                        <ArrowRight className="w-4 h-4" />
                      </span>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Fixed Bottom Sticky Order Bar */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-[#EDE7DD] p-3 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] shadow-[0_-4px_20px_-4px_rgba(27,27,27,0.08)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <span className="text-[10px] font-semibold text-[#9A968F] uppercase block leading-none">{t('সর্বমোট', 'Total')}</span>
          <span className="text-base font-bold text-[#1B1B1B]">৳{finalTotal.toLocaleString('en-BD')}</span>
        </div>
        <button
          type="button"
          data-testid="checkout-place-order-mobile-btn"
          disabled={isSubmitting || payverifySessionLoading || cartItems.length === 0 || isCheckoutBlockedByMaintenance}
          onClick={handlePlaceOrder}
          className="flex-1 py-3 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isCheckoutBlockedByMaintenance ? (
            <span>{t('অর্ডার সাময়িকভাবে বন্ধ', 'Ordering Paused')}</span>
          ) : isSubmitting || payverifySessionLoading ? (
            <span className="flex items-center gap-1.5">
              <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              <span>
                {isPayVerifyAdvanceMode
                  ? t('পেমেন্ট লোড হচ্ছে...', 'Opening Payment...')
                  : t('অর্ডার হচ্ছে...', 'Processing...')}
              </span>
            </span>
          ) : isPayVerifyAdvanceMode ? (
            <>
              <span>{t('পেমেন্ট করুন', 'Pay Now')}</span>
              <ArrowRight className="w-4 h-4" />
            </>
          ) : (
            <>
              <span>{t('অর্ডার নিশ্চিত করুন', 'Place Order')}</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>
      {/* Order Restriction Contact Popup Modal for Blocked IP / Duplicate Order / Low Success Rate */}
      <OrderRestrictionModal
        isOpen={restrictionModal.isOpen}
        onClose={() => setRestrictionModal((prev) => ({ ...prev, isOpen: false }))}
        reason={restrictionModal.reason}
        customMessage={restrictionModal.customMessage}
        customerPhone={restrictionModal.customerPhone}
        siteSettings={siteSettings}
      />

      {/* Order Protection Polite Bangla Enforcement Modal */}
      <OrderProtectionModal
        isOpen={protectionModal.isOpen}
        evaluation={protectionModal.evaluation}
        siteSettings={siteSettings}
        deliveryCharge={deliveryCharge}
        finalTotal={finalTotal}
        customerPhone={cleanBDPhoneNumber(deliveryMobile || customerMobile)}
        initialSenderMobile={senderMobile}
        initialTransactionId={transactionId}
        isSubmitting={isSubmitting}
        onClose={() => setProtectionModal({ isOpen: false, evaluation: null })}
        onConfirmWarning={() => {
          setProtectionModal({ isOpen: false, evaluation: null });
          handlePlaceOrder({ skipWarningConfirmation: true });
        }}
        onConfirmAdvance={(adv) => {
          setPaymentOptionType(adv.paymentOptionType);
          setSelectedGatewayId(adv.gatewayId);
          setSenderMobile(adv.senderMobile);
          setTransactionId(adv.transactionId);
          setProtectionModal({ isOpen: false, evaluation: null });
          handlePlaceOrder({ forcedAdvance: adv });
        }}
      />

      <PayVerifyCheckoutModal
        isOpen={payverifyCheckoutOpen}
        session={payverifyCheckoutSession}
        availableGateways={activeGateways}
        onSwitchGateway={(gw) => handleOpenPayVerifyCheckout(gw)}
        isSwitchingGateway={payverifySessionLoading}
        initialSenderMobile={senderMobile}
        initialTransactionId={transactionId}
        onClose={() => setPayverifyCheckoutOpen(false)}
        onPaymentVerified={(res) => {
          setPayverifyCheckoutOpen(false);
          setSenderMobile(res.senderMobile);
          setTransactionId(res.transactionId);
          const syncedAt =
            lockedPayverifySyncedAtRef.current || payverifyState?.lastSyncedAt || undefined;
          setPayverifyVerifiedResult({
            sessionId: res.sessionId,
            receivingNumber: res.receivingNumber,
            syncedAt,
            verified: res.verified,
            messageBn: res.messageBn,
          });
          setErrors((prev) => {
            const next = { ...prev };
            delete next.senderMobile;
            delete next.transactionId;
            return next;
          });
          const matchedGw =
            activeGateways.find(
              (g) => (g.payverifyMethodKey || matchPayVerifyMethodKey(g)) === res.method
            ) || currentGateway;
          handlePlaceOrder({
            skipWarningConfirmation: true,
            forcedAdvance: {
              paymentOptionType: resolvedPaymentOptionType === 'full' ? 'full' : 'delivery_only',
              gatewayId: matchedGw?.id || selectedGatewayId,
              gatewayName: matchedGw?.name || payverifyCheckoutSession?.methodName || 'bKash',
              senderMobile: res.senderMobile,
              transactionId: res.transactionId,
              receivingNumber: res.receivingNumber,
              payverifyPaymentId: res.sessionId,
              payverifySyncedAt: syncedAt,
              advancePaidVerified: res.verified,
            },
          });
        }}
      />
    </div>
  );
};
