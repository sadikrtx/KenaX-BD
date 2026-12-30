import React, { useEffect, useMemo, useRef, useState } from 'react';
import { IS_TEST_ENV } from '../lib/appEnv.ts';
import {
  AlertCircle,
  Banknote,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  CreditCard,
  Lock,
  Minus,
  Phone,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Truck,
  Wallet,
  X,
  ZoomIn,
} from 'lucide-react';
import { WhatsAppIcon as SiWhatsapp } from './common/BrandSocialIcons';
import type {
  IncompleteOrderRecord,
  LandingPageRecord,
  LandingPageSectionKey,
  Order,
  OrderItem,
  PaymentOptionType,
  Product,
  SiteSettings,
  VariantLibraryType,
} from '../types/index.ts';
import {
  DEFAULT_LANDING_PAGE_SECTION_ORDER,
  classifyIncompleteProgressStage,
  computeCountdownRemaining,
  computeLandingPageBundleTotal,
  getDefaultLandingPageDraft,
  getRealStoreTrustFacts,
  resolveAdsConnectionStatus,
  resolveLandingPageDeliveryOptions,
  resolveLandingPagePaymentMethods,
  toBanglaDigits,
} from '../lib/landingPageHelpers.ts';
import { formatTakaBn } from '../utils/formatters.ts';
import {
  isLandingPageContentIncomplete,
} from '../utils/catalogueSanitizer.ts';
import {
  formatStorefrontUnavailableMessage,
  getProductStockStatus,
  getProductTotalStock,
  isProductStockUntracked,
} from '../utils/stockUtils.ts';
import { buildPhoneCustomerId } from '../utils/customerPhoneIdentity.ts';
import {
  checkIpBlockedForCheckout,
  resolveProductOriginalImages,
  incrementLandingPageVisitInDB,
  upsertIncompleteOrderInDB,
} from '../lib/firebase.ts';
import { CHECKOUT_IP_BLOCKED_MESSAGE_BN, detectCustomerPublicIp, getCachedCustomerPublicIp } from '../utils/ipBlockSystem.ts';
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
  type OrderProtectionEvaluation,
} from '../utils/orderProtectionEngine';
import {
  cleanBDPhoneNumber,
  isValidBDMobileNumber,
  normalizeBDPhoneNumber,
  validateBangladeshMobile,
} from '../utils/phoneUtils.ts';
import { getOptimizedImageUrl, handleImageError } from '../utils/imageOptimizer.ts';
import { getAttributionForOrder } from '../utils/attribution.ts';
import { trackPixelPurchase, trackPixelViewContent } from '../utils/pixelTracker.ts';
import { setActiveLandingPageContext } from '../utils/trackingAnalytics.ts';
import { getStorefrontFooterPolicies } from '../utils/policyRichTextEngine.ts';
import {
  DEFAULT_VARIANT_TYPES,
  findMatchingProductVariant,
  formatVariantValueDisplay,
  isColorAxis,
  isSizeAxis,
  isVariantChoiceOutOfStock,
  resolveProductVariantSchema,
  resolveVariantColorHex,
} from '../utils/variantSystem.ts';
import { ProductVideoPlayer } from './ProductVideoPlayer';
import { FormattedText } from './FormattedText';
import { KenaXLogo } from './KenaXLogo';
import { OrderRestrictionModal, RestrictionReason } from './OrderRestrictionModal';
import { TurnstileWidget, verifyTurnstileToken } from './TurnstileWidget';
import { useHistoryModal } from '../utils/navigationHistory';
import {
  clearPayVerifyPendingCheckout,
  createPayVerifyCheckoutSession,
  fetchPayVerifySessionStatus,
  readPayVerifyPendingCheckout,
  redirectToHostedPayVerify,
  usePayVerifyPublicNumbers,
  type PayVerifyCheckoutSessionResponse,
} from '../lib/integrationsApiClient.ts';
import {
  matchPayVerifyMethodKey,
  type EffectivePaymentGatewayConfig,
} from '../utils/payverifySyncHelper.ts';
import { IntegrationLogo } from './admin/integrations/IntegrationLogo';
import { PayVerifyCheckoutModal } from './PayVerifyCheckoutModal';
import { Loader2 } from 'lucide-react';

export interface ProductLandingPageViewProps {
  landingPage?: LandingPageRecord | null;
  product: Product | null;
  allProducts: Product[];
  variantTypes?: VariantLibraryType[];
  siteSettings?: SiteSettings;
  isPreviewMode?: boolean;
  unavailableState?: {
    reasonBn: string;
    linkedStoreProduct?: Product | null;
  } | null;
  onSelectProduct?: (product: Product) => void;
  onOrderPlaced?: (order: Order) => Promise<Order | void> | void;
  onBackToStore?: () => void;
  onOpenPolicy?: (slug: string) => void;
  onAddToCart?: (...args: any[]) => void;
  onBuyNow?: (...args: any[]) => void;
}

export const ProductLandingPageView: React.FC<ProductLandingPageViewProps> = ({
  landingPage,
  product,
  allProducts = [],
  variantTypes = DEFAULT_VARIANT_TYPES,
  siteSettings,
  isPreviewMode = false,
  unavailableState = null,
  onSelectProduct,
  onOrderPlaced,
  onBackToStore,
  onOpenPolicy,
}) => {
  // Effective LandingPageRecord (falls back cleanly when previewing store product directly)
  const page: LandingPageRecord = useMemo(() => {
    if (landingPage) return landingPage;
    if (product) {
      return {
        ...getDefaultLandingPageDraft({
          name: product.banglaName || product.name,
          slug: product.slug || product.id,
          productSource: 'store',
          storeProduct: product,
        }),
        status: 'active',
      };
    }
    return getDefaultLandingPageDraft({
      name: 'অফার পেজ',
      slug: 'offer',
      productSource: 'standalone',
    });
  }, [landingPage, product]);

  const themeHex = page.themeColor || '#0F766E';
  const templateId = page.templateId || 'classic_teal';

  // Distraction-free top brand bar & slim footer policy links
  const publishedPolicies = useMemo(
    () => getStorefrontFooterPolicies(siteSettings?.storePolicies, []),
    [siteSettings?.storePolicies]
  );

  const [resolvedGalleryProduct, setResolvedGalleryProduct] = useState<Product | null>(product);

  useEffect(() => {
    setResolvedGalleryProduct(product);
    if (!product) return;
    const hasUnresolvedMedia =
      (Array.isArray(product.images) &&
        product.images.some((img) => typeof img === 'string' && img.startsWith('media://'))) ||
      (Array.isArray(product.colors) &&
        product.colors.some((c) => typeof c?.imageUrl === 'string' && c.imageUrl.startsWith('media://')));
    if (!hasUnresolvedMedia) return;

    let cancelled = false;
    resolveProductOriginalImages(product)
      .then((hydrated) => {
        if (!cancelled && hydrated) {
          setResolvedGalleryProduct(hydrated);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [product]);

  // Gallery images
  const galleryImages = useMemo(() => {
    const targetProduct = resolvedGalleryProduct || product;
    if (!targetProduct) return [];
    const list: string[] = [];
    const candidates = [
      ...(page.hero?.galleryImages || []),
      ...(targetProduct.images || []),
      ...(targetProduct.colors?.map((c) => c.imageUrl).filter(Boolean) || []),
    ];
    for (const img of candidates) {
      const clean = String(img || '').trim();
      if (clean && !clean.startsWith('media://') && !list.includes(clean)) {
        list.push(clean);
      }
    }
    return list;
  }, [page.hero?.galleryImages, resolvedGalleryProduct, product]);

  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [overrideVariantImage, setOverrideVariantImage] = useState<string | null>(null);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);

  const activeImage =
    overrideVariantImage ||
    galleryImages[selectedImageIdx] ||
    galleryImages[0] ||
    '';

  // Variant resolution (works cleanly for both store & standalone products)
  const variantSchema = useMemo(
    () =>
      product
        ? resolveProductVariantSchema(product, variantTypes)
        : ({ axes: [], variants: [], hasVariants: false } as ReturnType<typeof resolveProductVariantSchema>),
    [product, variantTypes]
  );

  const [selectedAxes, setSelectedAxes] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    if (!product) return initial;
    variantSchema.axes.forEach((ax) => {
      if (ax.values.length > 0) {
        const firstAvailable = ax.values.find(
          (v) =>
            !isVariantChoiceOutOfStock(
              product,
              ax.typeName,
              formatVariantValueDisplay(v, ax.unit, ax.kind),
              initial,
              variantTypes
            )
        );
        const pick = firstAvailable || ax.values[0];
        initial[ax.typeName] = formatVariantValueDisplay(pick, ax.unit, ax.kind);
      }
    });
    return initial;
  });

  useEffect(() => {
    if (!product) return;
    const next: Record<string, string> = {};
    variantSchema.axes.forEach((ax) => {
      if (ax.values.length > 0) {
        const current = selectedAxes[ax.typeName];
        const exists = ax.values.some(
          (v) => formatVariantValueDisplay(v, ax.unit, ax.kind) === current
        );
        if (exists && current) {
          next[ax.typeName] = current;
        } else {
          const firstAvailable = ax.values.find(
            (v) =>
              !isVariantChoiceOutOfStock(
                product,
                ax.typeName,
                formatVariantValueDisplay(v, ax.unit, ax.kind),
                next,
                variantTypes
              )
          );
          const pick = firstAvailable || ax.values[0];
          next[ax.typeName] = formatVariantValueDisplay(pick, ax.unit, ax.kind);
        }
      }
    });
    setSelectedAxes(next);
    setOverrideVariantImage(null);
    setSelectedImageIdx(0);
  }, [product?.id, page.id]);

  const variantEval = useMemo(
    () => (product ? findMatchingProductVariant(product, selectedAxes, variantTypes) : null),
    [product, selectedAxes, variantTypes]
  );

  const handleSelectAxisValue = (axisName: string, label: string, imageUrl?: string) => {
    setSelectedAxes((prev) => ({ ...prev, [axisName]: label }));
    if (imageUrl && imageUrl.trim() && !imageUrl.startsWith('media://')) {
      setOverrideVariantImage(imageUrl.trim());
    }
  };

  // Price & Stock Calculation
  const baseUnitPrice =
    page.productSource === 'standalone'
      ? Number(
          variantEval?.matchedVariant?.priceOverride && variantEval.matchedVariant.priceOverride > 0
            ? variantEval.matchedVariant.priceOverride
            : page.pricing?.price ?? product?.price ?? 0
        )
      : Number(
          variantEval?.matchedVariant?.priceOverride && variantEval.matchedVariant.priceOverride > 0
            ? variantEval.matchedVariant.priceOverride
            : page.pricing?.price && page.pricing.price > 0
            ? page.pricing.price
            : product?.price ?? 0
        );

  const oldPrice = Number(
    page.pricing?.oldPrice ?? product?.originalPrice ?? product?.compareAtPrice ?? 0
  );

  const isPreOrder = Boolean(product?.isPreOrder);

  const storeTrackedStock: number | null =
    page.productSource === 'store'
      ? isPreOrder
        ? null
        : variantEval?.axes && variantEval.axes.length > 0 && variantEval.variants.length > 0
        ? variantEval.effectiveTrackedStock
        : isProductStockUntracked(product)
        ? null
        : getProductTotalStock(product)
      : null;

  const isStoreOutOfStock =
    page.productSource === 'store' &&
    !isPreOrder &&
    (variantEval
      ? variantEval.isMatchedVariantUnavailable
      : getProductStockStatus(product) === 'out_of_stock');

  const stockDisplayText = useMemo(() => {
    const manual = String(page.pricing?.stockMessageOverride || '').trim();
    if (page.productSource === 'store') {
      if (isPreOrder) return 'প্রি অর্ডার চলছে';
      if (isStoreOutOfStock) return 'স্টক আউট';
      if (manual) return manual;
      return '';
    }
    return manual || page.standaloneProduct?.stockText || '';
  }, [
    page.productSource,
    page.pricing?.stockMessageOverride,
    page.standaloneProduct?.stockText,
    isPreOrder,
    isStoreOutOfStock,
  ]);

  // Quantity & Bundle Discount
  const [quantity, setQuantity] = useState(1);
  useEffect(() => {
    if (
      page.productSource === 'store' &&
      !isPreOrder &&
      storeTrackedStock !== null &&
      storeTrackedStock > 0 &&
      quantity > storeTrackedStock
    ) {
      setQuantity(storeTrackedStock);
    }
  }, [page.productSource, isPreOrder, storeTrackedStock, quantity]);
  const bundleResult = useMemo(
    () =>
      computeLandingPageBundleTotal(
        baseUnitPrice,
        quantity,
        page.pricing?.bundleDiscount
      ),
    [baseUnitPrice, quantity, page.pricing?.bundleDiscount]
  );

  // Real-Date Countdown ONLY
  const [countdownNow, setCountdownNow] = useState(() => Date.now());
  const countdown = useMemo(
    () => computeCountdownRemaining(page.pricing?.countdownEndAt, countdownNow),
    [page.pricing?.countdownEndAt, countdownNow]
  );

  useEffect(() => {
    if (!page.pricing?.countdownEndAt) return;
    const timer = window.setInterval(() => setCountdownNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [page.pricing?.countdownEndAt]);

  // Delivery Zones
  const deliveryConfig = useMemo(
    () => resolveLandingPageDeliveryOptions(page, siteSettings),
    [page, siteSettings]
  );
  const [selectedZoneId, setSelectedZoneId] = useState<string>(
    () => deliveryConfig.zones[0]?.id || 'inside_dhaka'
  );
  useEffect(() => {
    if (
      deliveryConfig.zones.length > 0 &&
      !deliveryConfig.zones.some((z) => z.id === selectedZoneId)
    ) {
      setSelectedZoneId(deliveryConfig.zones[0].id);
    }
  }, [deliveryConfig.zones, selectedZoneId]);

  const activeZone = useMemo(
    () =>
      deliveryConfig.zones.find((z) => z.id === selectedZoneId) ||
      deliveryConfig.zones[0] || {
        id: 'inside_dhaka',
        name: 'ঢাকার ভেতরে',
        charge: 60,
        deliveryTime: '১-২ দিন',
      },
    [deliveryConfig.zones, selectedZoneId]
  );

  const deliveryFee = deliveryConfig.isFree ? 0 : Math.max(0, Number(activeZone.charge || 0));
  const finalTotal = Math.max(0, bundleResult.finalSubtotal + deliveryFee);

  // Payment Gateways synced with PayVerify + session snapshot lock (Part C.3)
  const { payverifyState } = usePayVerifyPublicNumbers();
  const lockedGatewayNumbersRef = useRef<Record<string, string>>({});
  const lockedPayverifySyncedAtRef = useRef<string | undefined>(undefined);
  const lockedSettingsUpdatedAtRef = useRef<string | undefined>(undefined);

  const paymentConfig = useMemo(() => {
    const currentSettingsUpdatedAt = siteSettings?.paymentGatewaysUpdatedAt;
    if (lockedSettingsUpdatedAtRef.current !== currentSettingsUpdatedAt) {
      lockedGatewayNumbersRef.current = {};
      lockedSettingsUpdatedAtRef.current = currentSettingsUpdatedAt;
    }

    const resolved = resolveLandingPagePaymentMethods(page, siteSettings, payverifyState);
    const snapshotted: EffectivePaymentGatewayConfig[] = resolved.gateways.map((gw) => {
      if (lockedGatewayNumbersRef.current[gw.id]) {
        return {
          ...gw,
          accountNumber: lockedGatewayNumbersRef.current[gw.id],
          isEnabled: true,
          payverifyHasNumber: true,
        };
      }
      if (gw.accountNumber) {
        lockedGatewayNumbersRef.current[gw.id] = gw.accountNumber;
      }
      return gw;
    });

    if (!lockedPayverifySyncedAtRef.current && payverifyState?.lastSyncedAt) {
      lockedPayverifySyncedAtRef.current = payverifyState.lastSyncedAt;
    }

    return {
      codEnabled: resolved.codEnabled,
      deliveryOnlyEnabled: resolved.deliveryOnlyEnabled,
      fullEnabled: resolved.fullEnabled,
      gateways: snapshotted,
    };
  }, [page, siteSettings, payverifyState]);
  const [selectedPaymentOption, setSelectedPaymentOption] = useState<PaymentOptionType>(() => {
    const initial = resolveLandingPagePaymentMethods(page, siteSettings, payverifyState);
    if (initial.codEnabled) return 'cod';
    if (initial.deliveryOnlyEnabled) return 'delivery_only';
    if (initial.fullEnabled) return 'full';
    return 'cod';
  });
  const [selectedGatewayId, setSelectedGatewayId] = useState<string>('');
  const [senderMobile, setSenderMobile] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [pvModalOpen, setPvModalOpen] = useState(false);
  const [pvSession, setPvSession] = useState<PayVerifyCheckoutSessionResponse | null>(null);
  const [pvSessionLoading, setPvSessionLoading] = useState(false);
  const [pvVerifiedResult, setPvVerifiedResult] = useState<{
    sessionId: string;
    receivingNumber: string;
    syncedAt?: string;
    verified: boolean;
  } | null>(null);

  const allowedPaymentOptionsCount =
    (paymentConfig.codEnabled ? 1 : 0) +
    (paymentConfig.deliveryOnlyEnabled ? 1 : 0) +
    (paymentConfig.fullEnabled ? 1 : 0);

  const isLpCodOnlyMode =
    allowedPaymentOptionsCount === 1 &&
    paymentConfig.codEnabled &&
    !paymentConfig.deliveryOnlyEnabled &&
    !paymentConfig.fullEnabled;
  const isLpSingleAdvanceOnlyMode =
    allowedPaymentOptionsCount === 1 &&
    !paymentConfig.codEnabled &&
    (paymentConfig.deliveryOnlyEnabled || paymentConfig.fullEnabled);
  const showLpPaymentPicker = allowedPaymentOptionsCount >= 2;

  const resolvedLpPaymentOption: PaymentOptionType = isLpCodOnlyMode
    ? 'cod'
    : isLpSingleAdvanceOnlyMode
    ? paymentConfig.deliveryOnlyEnabled
      ? 'delivery_only'
      : 'full'
    : selectedPaymentOption;

  useEffect(() => {
    if (selectedPaymentOption === 'cod' && !paymentConfig.codEnabled) {
      if (paymentConfig.deliveryOnlyEnabled) setSelectedPaymentOption('delivery_only');
      else if (paymentConfig.fullEnabled) setSelectedPaymentOption('full');
    } else if (
      selectedPaymentOption === 'delivery_only' &&
      !paymentConfig.deliveryOnlyEnabled
    ) {
      if (paymentConfig.codEnabled) setSelectedPaymentOption('cod');
      else if (paymentConfig.fullEnabled) setSelectedPaymentOption('full');
    } else if (selectedPaymentOption === 'full' && !paymentConfig.fullEnabled) {
      if (paymentConfig.codEnabled) setSelectedPaymentOption('cod');
      else if (paymentConfig.deliveryOnlyEnabled) setSelectedPaymentOption('delivery_only');
    }
  }, [
    paymentConfig.codEnabled,
    paymentConfig.deliveryOnlyEnabled,
    paymentConfig.fullEnabled,
    selectedPaymentOption,
  ]);

  const activeGateways: EffectivePaymentGatewayConfig[] = useMemo(() => {
    if (resolvedLpPaymentOption === 'cod') return [];
    const matching = paymentConfig.gateways.filter((g) => {
      if (!g.assignedTo || g.assignedTo === 'all') return true;
      return g.assignedTo === resolvedLpPaymentOption;
    });
    return matching.length > 0 ? matching : paymentConfig.gateways;
  }, [paymentConfig.gateways, resolvedLpPaymentOption]);

  useEffect(() => {
    if (
      resolvedLpPaymentOption !== 'cod' &&
      activeGateways.length > 0 &&
      !activeGateways.some((g) => g.id === selectedGatewayId)
    ) {
      setSelectedGatewayId(activeGateways[0].id);
    }
  }, [resolvedLpPaymentOption, activeGateways, selectedGatewayId]);

  const selectedGateway: EffectivePaymentGatewayConfig | undefined = useMemo(
    () => activeGateways.find((g) => g.id === selectedGatewayId) || activeGateways[0],
    [activeGateways, selectedGatewayId]
  );

  const advanceAmountPayable =
    resolvedLpPaymentOption === 'cod'
      ? 0
      : resolvedLpPaymentOption === 'delivery_only'
      ? deliveryFee
      : finalTotal;

  const dueOnDelivery =
    resolvedLpPaymentOption === 'cod'
      ? finalTotal
      : resolvedLpPaymentOption === 'delivery_only'
      ? Math.max(0, finalTotal - deliveryFee)
      : 0;

  const isPayVerifyConnected = Boolean(payverifyState?.connected);
  const isPayVerifyAdvanceMode =
    isPayVerifyConnected &&
    !isLpCodOnlyMode &&
    resolvedLpPaymentOption !== 'cod' &&
    advanceAmountPayable > 0;

  const handleOpenLandingPayVerify = async (gatewayOverride?: EffectivePaymentGatewayConfig) => {
    const targetGw = gatewayOverride || selectedGateway;
    const pvMethodKey =
      targetGw?.payverifyMethodKey || (targetGw ? matchPayVerifyMethodKey(targetGw) : null);
    if (!targetGw || !pvMethodKey || !targetGw.accountNumber) {
      setFormError('PayVerify-তে এখনো কোনো পেমেন্ট নম্বর সেট করা হয়নি। অনুগ্রহ করে ক্যাশ অন ডেলিভারি বেছে নিন।');
      return;
    }
    setFormError('');
    setPvSessionLoading(true);
    try {
      const session = await createPayVerifyCheckoutSession({
        method: pvMethodKey,
        methodName: targetGw.name,
        amount: advanceAmountPayable,
        accountType: targetGw.accountType,
        txType: targetGw.txType,
        customerPhone: cleanBDPhoneNumber(customerMobile.trim()),
        buyerName: customerName,
        snapshotReceivingNumber: targetGw.accountNumber,
      });
      if (gatewayOverride) {
        setSelectedGatewayId(gatewayOverride.id);
      }
      if (redirectToHostedPayVerify(session, { surface: 'landing', paymentOptionType: resolvedLpPaymentOption === 'full' ? 'full' : 'delivery_only', gatewayId: targetGw.id, draft: { customerName, customerMobile, fullAddress, customerNote, quantity, selectedZoneId } })) return;
      setPvSession(session);
      setPvModalOpen(true);
    } catch (err: any) {
      setFormError(
        err?.message ||
          'PayVerify সার্ভারের সাথে এই মুহূর্তে সংযোগ স্থাপন করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।'
      );
    } finally {
      setPvSessionLoading(false);
    }
  };

  // Checkout Form State
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [fullAddress, setFullAddress] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState(false);
  const [openQaId, setOpenQaId] = useState<string | null>(
    () => page.qaItems?.[0]?.id || null
  );

  // Security / Turnstile / Restrictions
  const [restrictionModal, setRestrictionModal] = useState<{
    isOpen: boolean;
    reason: RestrictionReason;
    customerPhone?: string;
    customMessage?: string;
  }>({ isOpen: false, reason: 'duplicate_order' });

  useHistoryModal(Boolean(zoomImageUrl), () => setZoomImageUrl(null), 'lp-zoom-lightbox');
  useHistoryModal(
    restrictionModal.isOpen,
    () => setRestrictionModal((p) => ({ ...p, isOpen: false })),
    'lp-restriction-modal'
  );

  const [turnstileRequired, setTurnstileRequired] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileReset, setTurnstileReset] = useState(0);
  const executeLandingOrderRef = useRef<any>(null);
  const pvReturnHandledRef = useRef(false);
  useEffect(() => {
    if (pvReturnHandledRef.current || isPreviewMode) return;
    const pending = readPayVerifyPendingCheckout();
    if (!pending?.sessionId || pending.surface !== 'landing') return;
    if (!new URLSearchParams(window.location.search).has('payverifyReturn')) return;
    pvReturnHandledRef.current = true;
    const d = pending.draft || {};
    if (d.customerName) setCustomerName(d.customerName);
    if (d.customerMobile) setCustomerMobile(d.customerMobile);
    if (d.fullAddress) setFullAddress(d.fullAddress);
    if (d.customerNote) setCustomerNote(d.customerNote);
    if (d.quantity) setQuantity(d.quantity);
    if (d.selectedZoneId) setSelectedZoneId(d.selectedZoneId);
    if (pending.paymentOptionType) setSelectedPaymentOption(pending.paymentOptionType);
    if (pending.gatewayId) setSelectedGatewayId(pending.gatewayId);
    (async () => {
      const st = await fetchPayVerifySessionStatus(String(pending.sessionId));
      try { window.history.replaceState({}, '', window.location.pathname); } catch {}
      if (st?.status === 'paid' || st?.verified) {
        const doneKey = `kenax_pv_done_${pending.sessionId}`;
        if (sessionStorage.getItem(doneKey)) { clearPayVerifyPendingCheckout(); return; }
        sessionStorage.setItem(doneKey, '1');
        clearPayVerifyPendingCheckout();
        const sender = String(st.sender || d.customerMobile || '');
        const trx = String(st.trxId || pending.sessionId);
        setSenderMobile(sender); setTransactionId(trx);
        setTimeout(() => executeLandingOrderRef.current?.({ skipWarningConfirmation: true, forcedAdvance: { paymentOptionType: pending.paymentOptionType === 'full' ? 'full' : 'delivery_only', gatewayId: pending.gatewayId || 'bkash', gatewayName: pending.methodName || st.methodName || 'bKash', senderMobile: sender, transactionId: trx, receivingNumber: st.receivingNumber || pending.receivingNumber, payverifyPaymentId: String(pending.sessionId), advancePaidVerified: true } }), 350);
      } else {
        clearPayVerifyPendingCheckout();
        setFormError('PayVerify পেমেন্ট সম্পূর্ণ হয়নি — আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।');
      }
    })();
  }, [isPreviewMode]);

  // Visit Tracking + ViewContent Pixel Dispatch (only on live active page, never preview)
  const trackedVisitPageIdRef = useRef<string | null>(null);
  const adsMatrix = useMemo(
    () => resolveAdsConnectionStatus(siteSettings, null),
    [siteSettings]
  );
  const effectiveTrackingFilter = useMemo(
    () => ({
      facebook: Boolean(page.tracking?.facebook && adsMatrix.facebook.connected),
      tiktok: Boolean(page.tracking?.tiktok && adsMatrix.tiktok.connected),
      google: Boolean(page.tracking?.google && adsMatrix.google.connected),
    }),
    [page.tracking, adsMatrix]
  );

  useEffect(() => {
    if (isPreviewMode || page.status !== 'active' || !page.slug) return;
    setActiveLandingPageContext(page.slug);
    return () => {
      setActiveLandingPageContext(null);
    };
  }, [isPreviewMode, page.status, page.slug]);

  useEffect(() => {
    if (isPreviewMode || page.status !== 'active' || !page.id || !product) return;
    if (trackedVisitPageIdRef.current === page.id) return;
    trackedVisitPageIdRef.current = page.id;

    setActiveLandingPageContext(page.slug);
    incrementLandingPageVisitInDB(page.id).catch(() => {});
    try {
      trackPixelViewContent(product, siteSettings, effectiveTrackingFilter);
    } catch {}
  }, [isPreviewMode, page.status, page.id, page.slug, product?.id]);

  // Silent Debounced Incomplete Order Capture (IP + progress + variant)
  const incompleteSessionRef = useRef<{
    id: string;
    sessionKey: string;
    createdAt: string;
    completed: boolean;
    hasCaptured: boolean;
  }>({
    id: `inc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    sessionKey: `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
    createdAt: new Date().toISOString(),
    completed: false,
    hasCaptured: false,
  });

  const cachedIpRef = useRef<string>('');
  useEffect(() => {
    if (isPreviewMode) return;
    detectCustomerPublicIp()
      .then((ip) => {
        if (ip) cachedIpRef.current = ip;
      })
      .catch(() => {});
  }, [isPreviewMode]);

  useEffect(() => {
    if (isPreviewMode || page.status !== 'active' || placedOrder || !product) return;
    if (incompleteSessionRef.current.completed) return;

    const cleanN = customerName.trim();
    const cleanP = customerMobile.trim();
    const cleanA = fullAddress.trim();
    if (!cleanN && !cleanP && !cleanA) return;
    if (cleanN.length < 2 && cleanP.length < 4 && cleanA.length < 4) return;

    const timer = window.setTimeout(() => {
      if (incompleteSessionRef.current.completed) return;
      const ip = cachedIpRef.current || getCachedCustomerPublicIp();
      if (ip && !cachedIpRef.current) cachedIpRef.current = ip;

      const variantSummary = variantSchema.axes
        .map((ax) => selectedAxes[ax.typeName])
        .filter(Boolean)
        .join(' · ');

      const leadPayload: IncompleteOrderRecord = {
        id: incompleteSessionRef.current.id,
        sessionKey: incompleteSessionRef.current.sessionKey,
        customerName: cleanN,
        customerMobile: cleanP,
        fullAddress: cleanA,
        zoneId: activeZone.id,
        sourceType: 'landing_page',
        landingPageId: page.id,
        landingPageSlug: page.slug,
        landingPageName: page.name,
        productId: product.id,
        productName: product.banglaName || product.name,
        variantSummary: variantSummary || undefined,
        quantity,
        estimatedTotal: finalTotal,
        items: [
          {
            productId: product.id,
            productName: product.name,
            productImage: activeImage,
            quantity,
            price: baseUnitPrice,
            total: bundleResult.finalSubtotal,
            ...(variantSummary ? { variant: variantSummary } : {}),
          },
        ],
        ...(ip ? { customerIp: ip } : {}),
        progressStage: classifyIncompleteProgressStage({
          customerName: cleanN,
          customerMobile: cleanP,
          fullAddress: cleanA,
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
    isPreviewMode,
    page.status,
    page.id,
    page.slug,
    page.name,
    product,
    customerName,
    customerMobile,
    fullAddress,
    quantity,
    finalTotal,
    activeZone.id,
    placedOrder,
  ]);

  // Selected similar store products (computed before any early return)
  const similarStoreProducts = useMemo(() => {
    if (!page.similarProducts?.enabled || !Array.isArray(page.similarProducts.productIds)) {
      return [];
    }
    return page.similarProducts.productIds
      .map((id) =>
        allProducts.find(
          (p) => p.id === id && (!p.status || p.status === 'published')
        )
      )
      .filter((p): p is Product => Boolean(p));
  }, [page.similarProducts, allProducts]);

  const [protectionModal, setProtectionModal] = useState<{
    isOpen: boolean;
    evaluation: OrderProtectionEvaluation | null;
  }>({ isOpen: false, evaluation: null });

  // If closed / draft / missing -> render honest non-orderable Bangla unavailable page
  if (unavailableState || !product) {
    return (
      <div className="min-h-screen bg-[#FFF9EC] text-slate-900 flex flex-col">
        <header className="bg-white border-b border-stone-200">
          <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between">
            <button
              type="button"
              onClick={onBackToStore}
              className="flex items-center gap-2 cursor-pointer"
            >
              <KenaXLogo
                customLogoUrl={siteSettings?.customLogo}
                customDarkLogoUrl={siteSettings?.customDarkLogo}
                siteName={siteSettings?.siteName || 'KenaX BD'}
                size="sm"
              />
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="w-full max-w-md bg-white rounded-2xl border border-stone-200 shadow-xs p-6 sm:p-8 text-center space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <AlertCircle className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl font-bold text-slate-900 font-bangla">
                {unavailableState?.reasonBn || 'এই পেজটি এখন উপলব্ধ নয়'}
              </h1>
            </div>
            <div className="flex flex-col gap-2.5 pt-1">
              {unavailableState?.linkedStoreProduct && onSelectProduct && (
                <button
                  type="button"
                  onClick={() => onSelectProduct(unavailableState.linkedStoreProduct!)}
                  className="w-full h-11 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>স্টোরে পণ্যটি দেখুন</span>
                </button>
              )}
              {onBackToStore && (
                <button
                  type="button"
                  onClick={onBackToStore}
                  className="w-full h-11 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-slate-800 text-sm font-semibold cursor-pointer transition-colors"
                >
                  মূল স্টোরে ফিরে যান
                </button>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  const scrollToOrderForm = () => {
    const el = document.getElementById('landing-checkout-form');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeLandingOrder();
  };

  const executeLandingOrder = async (overrideOptions?: {
    skipWarningConfirmation?: boolean;
    forcedAdvance?: AdvanceConfirmationPayload;
  }) => {
    if (isPreviewMode) {
      setFormError('প্রিভিউ মোডে অর্ডার সাবমিট বন্ধ রাখা হয়েছে।');
      return;
    }
    if (page.status !== 'active') {
      setFormError('এই অফার পেজটি বর্তমানে চালু নেই।');
      return;
    }
    if (isStoreOutOfStock) {
      setFormError(formatStorefrontUnavailableMessage(true));
      return;
    }

    setFormError('');
    if (!isPreviewMode && (page.status !== 'active' || isLandingPageContentIncomplete(page).incomplete)) {
      setFormError('এই অফার পেজটি বর্তমানে অর্ডারের জন্য উপলব্ধ নয়।');
      return;
    }
    if (
      page.productSource === 'store' &&
      !isPreOrder &&
      storeTrackedStock !== null &&
      quantity > storeTrackedStock
    ) {
      setQuantity(Math.max(1, storeTrackedStock));
      setFormError(formatStorefrontUnavailableMessage(storeTrackedStock <= 0));
      return;
    }
    const cleanName = customerName.trim();
    const cleanPhone = cleanBDPhoneNumber(customerMobile.trim());
    const cleanAddress = fullAddress.trim();

    if (cleanName.length < 2) {
      setFormError('অনুগ্রহ করে আপনার পুরো নাম লিখুন।');
      return;
    }
    const phoneCheck = validateBangladeshMobile(cleanPhone);
    const invalidPhone = !phoneCheck.isValid || !isValidBDMobileNumber(cleanPhone);
    const invalidAddr = cleanAddress.length < 5 || isGibberishOrTooShortAddress(cleanAddress);
    if (invalidPhone || invalidAddr) {
      recordInvalidCheckoutAttemptOnServer({
        phone: cleanPhone,
        rawPhone: customerMobile.trim(),
        reason: invalidPhone && invalidAddr ? 'both' : invalidPhone ? 'invalid_phone' : 'invalid_address',
      }).catch(() => {});
    }
    if (invalidPhone) {
      setFormError(phoneCheck.error || 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
      return;
    }
    if (cleanAddress.length < 5) {
      setFormError('অনুগ্রহ করে বিস্তারিত ডেলিভারি ঠিকানা লিখুন।');
      return;
    }
    const forcedAdvance = overrideOptions?.forcedAdvance;
    if (!forcedAdvance && allowedPaymentOptionsCount === 0) {
      setFormError('বর্তমানে কোনো পেমেন্ট অপশন চালু নেই। অনুগ্রহ করে পরে চেষ্টা করুন।');
      return;
    }
    if (!forcedAdvance && resolvedLpPaymentOption !== 'cod' && advanceAmountPayable > 0) {
      if (!selectedGateway || !selectedGateway.accountNumber) {
        setFormError(
          isPayVerifyConnected
            ? 'PayVerify-তে এখনো কোনো পেমেন্ট নম্বর সেট করা হয়নি। অনুগ্রহ করে ক্যাশ অন ডেলিভারি বেছে নিন।'
            : 'বর্তমানে কোনো পেমেন্ট নম্বর সক্রিয় নেই — অন্য পেমেন্ট অপশন বেছে নিন।'
        );
        return;
      }
      if (!isPayVerifyAdvanceMode) {
        if (senderMobile.trim().length < 11) {
          setFormError('অনুগ্রহ করে প্রেরকের ১১ ডিজিটের মোবাইল নম্বর দিন।');
          return;
        }
        if (transactionId.trim().length < 4) {
          setFormError('অনুগ্রহ করে সঠিক Transaction ID লিখুন।');
          return;
        }
      }
    }

    // Duplicate check
    const secSettings = siteSettings?.orderSecuritySettings;
    if (secSettings?.duplicateOrderBlock && cleanPhone) {
      const blockMinutes = secSettings.duplicateOrderBlockMinutes || 15;
      try {
        const lastPlaced = localStorage.getItem(`kenax_last_order_time_${cleanPhone}`);
        if (lastPlaced) {
          const elapsed = (Date.now() - parseInt(lastPlaced, 10)) / (1000 * 60);
          if (elapsed < blockMinutes) {
            setRestrictionModal({
              isOpen: true,
              reason: 'duplicate_order',
              customerPhone: cleanPhone,
              customMessage: `এই নম্বর (${cleanPhone}) থেকে কিছুক্ষণ আগেই একটি অর্ডার করা হয়েছে। প্রয়োজনে নিচের WhatsApp বা ফোনে যোগাযোগ করুন।`,
            });
            return;
          }
        }
      } catch {}
    }

    if (!isPreviewMode && turnstileRequired) {
      if (!turnstileToken) {
        setFormError('নিরাপত্তা যাচাই সম্পূর্ণ করুন।');
        return;
      }
      setIsSubmitting(true);
      const tv = await verifyTurnstileToken(turnstileToken);
      if (!tv.ok) {
        setIsSubmitting(false);
        setTurnstileReset((n) => n + 1);
        setFormError(tv.error || 'নিরাপত্তা যাচাই ব্যর্থ হয়েছে — আবার চেষ্টা করুন।');
        return;
      }
    } else {
      setIsSubmitting(true);
    }

    let capturedIp = cachedIpRef.current || getCachedCustomerPublicIp();
    try {
      let ipTimer: ReturnType<typeof setTimeout> | null = null;
      const blockCheck = await Promise.race([
        (async () => {
          if (!capturedIp) {
            const detected = await detectCustomerPublicIp().catch(() => '');
            if (detected) {
              capturedIp = detected;
              cachedIpRef.current = detected;
            }
          }
          return await checkIpBlockedForCheckout(capturedIp);
        })(),
        new Promise<{ isBlocked: boolean; ip: string; message: string }>((resolve) => {
          ipTimer = setTimeout(
            () => resolve({ isBlocked: false, ip: capturedIp, message: '' }),
            1500
          );
        }),
      ]).finally(() => {
        if (ipTimer !== null) clearTimeout(ipTimer);
      });
      if (blockCheck.ip) {
        capturedIp = blockCheck.ip;
        cachedIpRef.current = blockCheck.ip;
      }
      if (blockCheck.isBlocked) {
        setIsSubmitting(false);
        setRestrictionModal({
          isOpen: true,
          reason: 'blocked_ip',
          customMessage: blockCheck.message || CHECKOUT_IP_BLOCKED_MESSAGE_BN,
        });
        return;
      }
    } catch {}

    // Server-backed Order Protection check (bounded 1600ms fail-open cap)
    const effectiveOptionType: PaymentOptionType = forcedAdvance
      ? forcedAdvance.paymentOptionType
      : resolvedLpPaymentOption;
    const effectiveSender = forcedAdvance ? forcedAdvance.senderMobile : senderMobile.trim();
    const effectiveTrx = forcedAdvance ? forcedAdvance.transactionId : transactionId.trim();

    try {
      let opTimer: ReturnType<typeof setTimeout> | null = null;
      const opEval = await Promise.race([
        evaluateOrderProtectionOnServer({
          phone: cleanPhone,
          customerName: cleanName,
          fullAddress: cleanAddress,
          isTestOrder: false,
        }),
        new Promise<null>((resolve) => {
          opTimer = setTimeout(() => resolve(null), 1600);
        }),
      ]).finally(() => {
        if (opTimer !== null) clearTimeout(opTimer);
      });
      if (opEval && opEval.restricted && opEval.action) {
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
          const alreadyPaid =
            effectiveOptionType !== 'cod' &&
            (Boolean(effectiveTrx) || isPayVerifyAdvanceMode) &&
            (opEval.action === 'advance_delivery' || effectiveOptionType === 'full');
          if (!alreadyPaid) {
            setIsSubmitting(false);
            setProtectionModal({ isOpen: true, evaluation: opEval });
            return;
          }
        }
      }
    } catch {}

    // PayVerify connected + advance selected: open PayVerify session for advanceAmountPayable;
    // on failure show honest Bangla message and never silently place an unpaid order.
    if (isPayVerifyAdvanceMode && !forcedAdvance) {
      const pvMethodKey =
        selectedGateway?.payverifyMethodKey ||
        (selectedGateway ? matchPayVerifyMethodKey(selectedGateway) : null);
      if (!selectedGateway || !pvMethodKey || !selectedGateway.accountNumber) {
        setIsSubmitting(false);
        setFormError('PayVerify-তে এখনো কোনো পেমেন্ট নম্বর সেট করা হয়নি। অনুগ্রহ করে ক্যাশ অন ডেলিভারি বেছে নিন।');
        return;
      }
      setPvSessionLoading(true);
      try {
        const session = await createPayVerifyCheckoutSession({
          method: pvMethodKey,
          methodName: selectedGateway.name,
          amount: advanceAmountPayable,
          accountType: selectedGateway.accountType,
          txType: selectedGateway.txType,
          customerPhone: cleanPhone,
          buyerName: customerName,
          snapshotReceivingNumber: selectedGateway.accountNumber,
        });
        if (redirectToHostedPayVerify(session, { surface: 'landing', paymentOptionType: resolvedLpPaymentOption === 'full' ? 'full' : 'delivery_only', gatewayId: selectedGateway.id, draft: { customerName, customerMobile, fullAddress, customerNote, quantity, selectedZoneId } })) return;
        setPvSession(session);
        setPvModalOpen(true);
        setIsSubmitting(false);
        setPvSessionLoading(false);
        return;
      } catch (err: any) {
        setIsSubmitting(false);
        setPvSessionLoading(false);
        setFormError(
          err?.message ||
            'PayVerify সার্ভারের সাথে এই মুহূর্তে সংযোগ স্থাপন করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।'
        );
        return;
      }
    }

    const variantAttributes: Record<string, string> = {};
    variantSchema.axes.forEach((ax) => {
      const val = selectedAxes[ax.typeName]?.trim();
      if (val) variantAttributes[ax.typeName] = val;
    });
    const selectedVariantLabel = Object.values(variantAttributes).join(' · ');

    const colorAxis = variantSchema.axes.find((ax) => isColorAxis(ax));
    const sizeAxis = variantSchema.axes.find((ax) => isSizeAxis(ax));

    const orderItem: OrderItem = {
      productId: product.id,
      ...(product.sku ? { sku: String(product.sku).trim() } : {}),
      productName: product.name,
      productImage: activeImage,
      ...(colorAxis && selectedAxes[colorAxis.typeName]
        ? { selectedColor: selectedAxes[colorAxis.typeName] }
        : {}),
      ...(sizeAxis && selectedAxes[sizeAxis.typeName]
        ? { selectedSize: selectedAxes[sizeAxis.typeName] }
        : {}),
      ...(selectedVariantLabel
        ? { selectedVariation: selectedVariantLabel, variant: selectedVariantLabel }
        : {}),
      ...(variantEval?.matchedVariant?.id ? { variantId: variantEval.matchedVariant.id } : {}),
      ...(Object.keys(variantAttributes).length > 0 ? { variantAttributes } : {}),
      quantity,
      price: baseUnitPrice,
      total: bundleResult.finalSubtotal,
      ...(isPreOrder ? { isPreOrder: true } : {}),
    };

    const isCod = effectiveOptionType === 'cod';
    const paidNow = isCod
      ? 0
      : effectiveOptionType === 'delivery_only'
      ? deliveryFee
      : finalTotal;
    const dueNow = isCod
      ? finalTotal
      : effectiveOptionType === 'delivery_only'
      ? Math.max(0, finalTotal - deliveryFee)
      : 0;
    const hasAdvanceCharge = !isCod && paidNow > 0;
    const nowIso = new Date().toISOString();

    const effectiveReceivingNumber = !hasAdvanceCharge
      ? undefined
      : forcedAdvance?.receivingNumber ||
        pvVerifiedResult?.receivingNumber ||
        selectedGateway?.accountNumber ||
        undefined;
    const effectivePayVerifyPaymentId = !hasAdvanceCharge
      ? undefined
      : forcedAdvance?.payverifyPaymentId || pvVerifiedResult?.sessionId || undefined;
    const effectivePayVerifySyncedAt = !hasAdvanceCharge
      ? undefined
      : forcedAdvance?.payverifySyncedAt ||
        pvVerifiedResult?.syncedAt ||
        lockedPayverifySyncedAtRef.current ||
        payverifyState?.lastSyncedAt ||
        undefined;
    const isPayVerifyVerified =
      hasAdvanceCharge && Boolean(forcedAdvance?.advancePaidVerified || pvVerifiedResult?.verified);

    const orderPayload: Order = {
      id: 'KB-PENDING',
      customerId: buildPhoneCustomerId(cleanPhone) || `cust-phone-${cleanPhone}`,
      customerName: cleanName,
      customerEmail: '',
      customerMobile: cleanPhone,
      customerPhone: cleanPhone,
      deliveryName: cleanName,
      deliveryMobile: cleanPhone,
      fullAddress: cleanAddress,
      deliveryAddress: cleanAddress,
      division: activeZone.id === 'inside_dhaka' ? 'Dhaka' : 'Outside Dhaka',
      district: activeZone.name,
      upazila: activeZone.name,
      area: activeZone.name,
      deliveryZone: activeZone.id,
      deliveryZoneName: activeZone.name,
      items: [orderItem],
      ...(isPreOrder ? { isPreOrder: true } : {}),
      subtotal: bundleResult.rawSubtotal,
      discount: bundleResult.discountAmount,
      ...(bundleResult.bundleSummaryBn ? { discountReason: bundleResult.bundleSummaryBn } : {}),
      deliveryCharge: deliveryFee,
      totalAmount: finalTotal,
      paymentMethod: !hasAdvanceCharge
        ? 'Cash on Delivery'
        : forcedAdvance?.gatewayName || selectedGateway?.name || 'bKash',
      paymentOptionType: effectiveOptionType,
      paymentStatus: !hasAdvanceCharge
        ? 'unpaid'
        : isPayVerifyVerified
        ? 'Verified'
        : 'Pending Verification',
      ...(!hasAdvanceCharge
        ? {}
        : {
            senderMobileNumber: effectiveSender,
            transactionId: effectiveTrx,
            advanceSource: 'landing_page' as const,
          }),
      ...(effectiveReceivingNumber ? { receivingNumber: effectiveReceivingNumber } : {}),
      ...(effectivePayVerifyPaymentId ? { payverifyPaymentId: effectivePayVerifyPaymentId } : {}),
      ...(effectivePayVerifySyncedAt ? { payverifySyncedAt: effectivePayVerifySyncedAt } : {}),
      paidAmount: paidNow,
      dueAmount: dueNow,
      advancePaidVerified: isPayVerifyVerified,
      ...({ deviceId: getOrCreateOrderProtectionDeviceId() } as any),
      orderStatus: 'Pending',
      customerNotes: customerNote.trim() || undefined,
      source: page.name,
      orderSource: 'landing_page',
      sourceChannel: 'landing_page',
      landingPageId: page.id,
      landingPageSlug: page.slug,
      landingPageName: page.name,
      isAiBotOrder: false,
      ...(capturedIp ? { customerIp: capturedIp, ipCapturedAt: nowIso } : {}),
      attribution: getAttributionForOrder(),
      createdAt: nowIso,
      updatedAt: nowIso,
      timeline: [
        {
          status: 'Pending',
          timestamp: nowIso,
          note: `অর্ডার সম্পন্ন হয়েছে (${page.name})`,
        },
      ],
    };

    try {
      const saved = onOrderPlaced ? await Promise.resolve(onOrderPlaced(orderPayload)) : orderPayload;
      const confirmed = (saved && typeof saved === 'object' ? saved : orderPayload) as Order;

      // Mark active incomplete session completed only if a lead doc was previously captured
      incompleteSessionRef.current.completed = true;
      if (incompleteSessionRef.current.hasCaptured) {
        upsertIncompleteOrderInDB({
          id: incompleteSessionRef.current.id,
          sessionKey: incompleteSessionRef.current.sessionKey,
          customerName: cleanName,
          customerMobile: cleanPhone,
          normalizedPhone: normalizeBDPhoneNumber(cleanPhone),
          fullAddress: cleanAddress,
          zoneId: activeZone.id,
          sourceType: 'landing_page',
          landingPageId: page.id,
          landingPageSlug: page.slug,
          landingPageName: page.name,
          productId: product.id,
          productName: product.banglaName || product.name,
          variantSummary: selectedVariantLabel || undefined,
          quantity,
          estimatedTotal: finalTotal,
          items: [orderItem],
          ...(capturedIp ? { customerIp: capturedIp } : {}),
          progressStage: 'address_reached',
          status: 'converted_later',
          convertedOrderId: confirmed.id,
          convertedAt: new Date().toISOString(),
          createdAt: incompleteSessionRef.current.createdAt,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }

      try {
        localStorage.setItem(`kenax_last_order_time_${cleanPhone}`, String(Date.now()));
      } catch {}

      try {
        setActiveLandingPageContext(page.slug);
        trackPixelPurchase(confirmed, siteSettings, effectiveTrackingFilter);
      } catch {}

      setPlacedOrder(confirmed);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      let msg = err?.message || 'অর্ডার জমা দেওয়া যায়নি — আবার চেষ্টা করুন।';
      try {
        const parsed = JSON.parse(msg);
        if (parsed?.error) msg = parsed.error;
      } catch {}

      if (!incompleteSessionRef.current.hasCaptured) {
        incompleteSessionRef.current.hasCaptured = true;
        upsertIncompleteOrderInDB({
          id: incompleteSessionRef.current.id,
          sessionKey: incompleteSessionRef.current.sessionKey,
          customerName: cleanName,
          customerMobile: cleanPhone,
          normalizedPhone: normalizeBDPhoneNumber(cleanPhone),
          fullAddress: cleanAddress,
          zoneId: activeZone.id,
          sourceType: 'landing_page',
          landingPageId: page.id,
          landingPageSlug: page.slug,
          landingPageName: page.name,
          productId: product.id,
          productName: product.banglaName || product.name,
          variantSummary: selectedVariantLabel || undefined,
          quantity,
          estimatedTotal: finalTotal,
          items: [orderItem],
          ...(capturedIp ? { customerIp: capturedIp } : {}),
          progressStage: 'address_reached',
          status: 'abandoned',
          createdAt: incompleteSessionRef.current.createdAt,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }

      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Thank-You Screen after successful order
  if (placedOrder) {
    const rawWa = String(
      siteSettings?.whatsappNumber || siteSettings?.supportPhone || ''
    ).replace(/[^0-9]/g, '');
    const waDigits = rawWa.startsWith('0') ? `88${rawWa}` : rawWa;
    const waText = encodeURIComponent(
      `হ্যালো, আমি ${page.name} পেজ থেকে একটি অর্ডার করেছি। অর্ডার নম্বর: ${placedOrder.id}, নাম: ${placedOrder.customerName}, মোবাইল: ${placedOrder.customerMobile}, মোট: ৳${placedOrder.totalAmount}`
    );

    return (
      <div className="min-h-screen bg-[#FFF9EC] text-slate-900 flex flex-col">
        <header className="bg-white border-b border-stone-200">
          <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between">
            <KenaXLogo
              customLogoUrl={siteSettings?.customLogo}
              customDarkLogoUrl={siteSettings?.customDarkLogo}
              siteName={siteSettings?.siteName || 'KenaX BD'}
              size="sm"
            />
          </div>
        </header>

        <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-8 sm:py-12">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-xs p-5 sm:p-8 space-y-6">
            <div className="text-center space-y-3">
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto text-white"
                style={{ backgroundColor: themeHex }}
              >
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-bangla">
                ধন্যবাদ! আপনার অর্ডার কনফার্ম হয়েছে
              </h1>
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40">
                <span className="text-xs font-semibold text-slate-600 font-bangla">
                  অর্ডার নম্বর:
                </span>
                <span className="text-base font-extrabold text-slate-900 tracking-wide">
                  {placedOrder.id}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(placedOrder.id).catch(() => {});
                    setCopiedOrderId(true);
                    setTimeout(() => setCopiedOrderId(false), 1800);
                  }}
                  className="text-slate-600 hover:text-slate-900 cursor-pointer"
                  aria-label="অর্ডার নম্বর কপি"
                >
                  {copiedOrderId ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
                {(placedOrder.isPreOrder ||
                  (Array.isArray(placedOrder.items) && placedOrder.items.some((i) => i?.isPreOrder))) && (
                  <span
                    data-testid="lp-order-success-preorder-badge"
                    className="inline-flex items-center px-2.5 py-0.5 rounded-md border border-[#0F766E] text-[#0F766E] bg-white text-xs font-bold font-bangla"
                  >
                    প্রি অর্ডার
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-stone-50 border border-stone-200 p-4 space-y-2 text-sm font-bangla">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">ক্রেতার নাম:</span>
                <span className="font-semibold text-slate-900">{placedOrder.customerName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">মোবাইল:</span>
                <span className="font-semibold text-slate-900">{placedOrder.customerMobile}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">ঠিকানা:</span>
                <span className="font-semibold text-slate-900 text-right">{placedOrder.fullAddress}</span>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-stone-200">
                <span className="font-bold text-slate-900">সর্বমোট মূল্য:</span>
                <span className="font-bold text-[#0F766E]">
                  {formatTakaBn(placedOrder.totalAmount)}
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <h2 className="text-sm font-bold text-slate-900 font-bangla">
                এরপর কী হবে
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-bangla">
                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
                  <div className="font-bold text-slate-900 mb-1">১. কল নিশ্চিতকরণ</div>
                  <p className="text-slate-600">আমাদের প্রতিনিধি দ্রুত কল করে তথ্য যাচাই করবেন</p>
                </div>
                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
                  <div className="font-bold text-slate-900 mb-1">২. কুরিয়ারে বুকিং</div>
                  <p className="text-slate-600">পণ্য যত্নসহকারে প্যাক করে কুরিয়ারে পাঠানো হবে</p>
                </div>
                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
                  <div className="font-bold text-slate-900 mb-1">৩. ডোরস্টেপ ডেলিভারি</div>
                  <p className="text-slate-600">হাতে পেয়ে চেক করে মূল্য পরিশোধ করবেন</p>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              {waDigits && (
                <a
                  href={`https://wa.me/${waDigits}?text=${waText}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 h-11 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors font-bangla"
                >
                  <SiWhatsapp className="w-4 h-4" />
                  <span>WhatsApp-এ অর্ডার বার্তা পাঠান</span>
                </a>
              )}
              {onBackToStore && (
                <button
                  type="button"
                  onClick={onBackToStore}
                  className="flex-1 h-11 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-slate-800 text-sm font-semibold cursor-pointer font-bangla"
                >
                  স্টোরে ফিরে যান
                </button>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Real store trust facts filtered by owner selection
  const allRealTrustFacts = getRealStoreTrustFacts(siteSettings);
  const selectedTrustFacts = allRealTrustFacts.filter((f) =>
    (page.trustFacts || ['cod', 'nationwide', 'easy_return']).includes(f.id)
  );

  // Template wrappers
  const pageSurfaceClass =
    templateId === 'editorial_warm'
      ? 'bg-[#FFF9EC]'
      : templateId === 'bold_hero'
      ? 'bg-slate-50'
      : 'bg-[#FAF8F4]';

  const sectionOrder: LandingPageSectionKey[] =
    Array.isArray(page.sectionOrder) && page.sectionOrder.length > 0
      ? page.sectionOrder
      : DEFAULT_LANDING_PAGE_SECTION_ORDER;

  const isSectionVisible = (key: LandingPageSectionKey) =>
    page.sectionsEnabled?.[key] !== false;

  const renderSection = (sectionKey: LandingPageSectionKey) => {
    if (!isSectionVisible(sectionKey)) return null;

    switch (sectionKey) {
      case 'hero': {
        const isBold = templateId === 'bold_hero';
        const isMinimal = templateId === 'minimal_card';
        return (
          <section key="hero" className="w-full">
            <div
              className={`rounded-2xl border overflow-hidden ${
                isBold
                  ? 'text-white border-transparent shadow-md'
                  : 'bg-white border-stone-200 shadow-xs'
              }`}
              style={isBold ? { backgroundColor: themeHex } : undefined}
            >
              <div
                className={`p-4 sm:p-7 grid grid-cols-1 ${
                  isMinimal ? 'lg:grid-cols-1 max-w-2xl mx-auto' : 'lg:grid-cols-12'
                } gap-5 lg:gap-8 items-start`}
              >
                {/* Media Gallery */}
                <div className={isMinimal ? 'space-y-3' : 'lg:col-span-6 space-y-3'}>
                  <div className="relative rounded-xl overflow-hidden bg-stone-50 border border-stone-200 aspect-square flex items-center justify-center">
                    {activeImage ? (
                      <button
                        type="button"
                        onClick={() => setZoomImageUrl(activeImage)}
                        className="w-full h-full flex items-center justify-center cursor-zoom-in group"
                      >
                        <img
                          src={getOptimizedImageUrl(activeImage, 900)}
                          alt={product.name}
                          className="w-full h-full object-contain p-2 transition-transform duration-300 group-hover:scale-[1.03]"
                          onError={(e) => handleImageError(e, activeImage)}
                        />
                        <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-black/65 text-white text-[11px] font-medium flex items-center gap-1">
                          <ZoomIn className="w-3.5 h-3.5" />
                          <span>বড় করে দেখুন</span>
                        </span>
                      </button>
                    ) : (
                      <div className="text-slate-400 text-xs font-bangla">কোনো ছবি যোগ করা হয়নি</div>
                    )}
                    {page.hero?.badgeText?.trim() && (
                      <span
                        className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg text-xs font-bold text-slate-950 bg-[#F2A007] shadow-xs font-bangla"
                      >
                        {page.hero.badgeText}
                      </span>
                    )}
                  </div>

                  {galleryImages.length > 1 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {galleryImages.map((img, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setSelectedImageIdx(idx);
                            setOverrideVariantImage(null);
                          }}
                          className={`w-16 h-16 rounded-xl border-2 overflow-hidden shrink-0 bg-white cursor-pointer ${
                            activeImage === img
                              ? 'border-[#0F766E] ring-2 ring-[#0F766E]/25'
                              : 'border-stone-200 opacity-75 hover:opacity-100'
                          }`}
                        >
                          <img
                            src={getOptimizedImageUrl(img, 180)}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  {page.hero?.videoUrl?.trim() && (
                    <div className="rounded-xl overflow-hidden border border-stone-200 bg-black">
                      <ProductVideoPlayer
                        videoUrl={page.hero.videoUrl}
                        aspectRatio="16:9"
                      />
                    </div>
                  )}
                </div>

                {/* Headline, Variants, Stock & Primary CTA */}
                <div className={isMinimal ? 'space-y-4' : 'lg:col-span-6 space-y-4'}>
                  <div className="space-y-2">
                    <h1
                      className={`text-xl sm:text-2xl lg:text-3xl font-extrabold leading-snug font-bangla ${
                        isBold ? 'text-white' : 'text-slate-900'
                      }`}
                    >
                      {page.hero?.headline || product.banglaName || product.name}
                    </h1>
                    {page.hero?.supportLine?.trim() && (
                      <p
                        className={`text-sm sm:text-base leading-relaxed font-bangla ${
                          isBold ? 'text-white/90' : 'text-slate-600'
                        }`}
                      >
                        {page.hero.supportLine}
                      </p>
                    )}
                  </div>

                  {/* Quick Price Tag & Real Stock Line */}
                  <div
                    className={`rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 border ${
                      isBold
                        ? 'bg-white/10 border-white/20 text-white'
                        : 'bg-[#FFF9EC] border-[#F2A007]/35 text-slate-900'
                    }`}
                  >
                    <div className="flex items-baseline gap-2.5">
                      <span
                        className="text-2xl sm:text-3xl font-extrabold"
                        style={isBold ? { color: '#FDE68A' } : { color: themeHex }}
                      >
                        ৳{toBanglaDigits(baseUnitPrice.toLocaleString())}
                      </span>
                      {oldPrice > baseUnitPrice && (
                        <span
                          className={`text-sm line-through ${
                            isBold ? 'text-white/60' : 'text-slate-400'
                          }`}
                        >
                          ৳{toBanglaDigits(oldPrice.toLocaleString())}
                        </span>
                      )}
                    </div>
                    {stockDisplayText && (
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold font-bangla ${
                          isPreOrder
                            ? 'bg-[#F2A007] text-[#1B1B1B]'
                            : isStoreOutOfStock
                            ? 'bg-red-100 text-red-700'
                            : isBold
                            ? 'bg-white text-slate-900'
                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        {stockDisplayText}
                      </span>
                    )}
                  </div>

                  {/* Variant Pickers */}
                  {variantSchema.axes.length > 0 && (
                    <div className="space-y-3">
                      {variantSchema.axes.map((axis) => (
                        <div key={axis.typeName} className="space-y-1.5">
                          <label
                            className={`text-xs font-bold font-bangla block ${
                              isBold ? 'text-white/90' : 'text-slate-700'
                            }`}
                          >
                            {axis.typeName}: <span className="font-extrabold">{selectedAxes[axis.typeName]}</span>
                          </label>
                          <div className="flex flex-wrap gap-2">
                            {axis.values.map((val) => {
                              const label = formatVariantValueDisplay(val, axis.unit, axis.kind);
                              const active = selectedAxes[axis.typeName] === label;
                              const oos = isVariantChoiceOutOfStock(
                                product,
                                axis.typeName,
                                label,
                                selectedAxes,
                                variantTypes
                              );
                              const colorHex = isColorAxis(axis)
                                ? resolveVariantColorHex(val.label, val.colorHex)
                                : undefined;
                              return (
                                <button
                                  key={label}
                                  type="button"
                                  disabled={oos}
                                  onClick={() => handleSelectAxisValue(axis.typeName, label, val.imageUrl)}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                                    oos
                                      ? 'opacity-45 line-through cursor-not-allowed bg-stone-100 text-slate-400 border-stone-200'
                                      : active
                                      ? 'bg-slate-900 text-white border-slate-900'
                                      : 'bg-white text-slate-800 border-stone-300 hover:border-slate-500'
                                  }`}
                                >
                                  {colorHex && (
                                    <span
                                      className="w-3 h-3 rounded-full border border-black/20 shrink-0"
                                      style={{ backgroundColor: colorHex }}
                                    />
                                  )}
                                  <span>{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Primary CTA */}
                  <button
                    type="button"
                    disabled={isStoreOutOfStock}
                    onClick={scrollToOrderForm}
                    className={`w-full h-12 rounded-xl font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-opacity cursor-pointer font-bangla ${
                      isStoreOutOfStock
                        ? 'bg-stone-300 text-stone-600 cursor-not-allowed'
                        : isBold
                        ? 'bg-[#F2A007] hover:bg-[#D98B00] text-slate-950 shadow-sm'
                        : 'text-white shadow-sm hover:opacity-95'
                    }`}
                    style={!isStoreOutOfStock && !isBold ? { backgroundColor: themeHex } : undefined}
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>
                      {isStoreOutOfStock
                        ? 'স্টক শেষ'
                        : isPreOrder
                        ? 'প্রি অর্ডার করুন'
                        : 'এখনই অর্ডার করুন'}
                    </span>
                  </button>

                  {product.description && (
                    <div
                      className={`text-sm leading-relaxed font-bangla pt-2 border-t ${
                        isBold ? 'border-white/15 text-white/90' : 'border-stone-100 text-slate-700'
                      }`}
                    >
                      <FormattedText content={product.description} />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        );
      }

      case 'pricing': {
        const hasBundle = Boolean(page.pricing?.bundleDiscount?.enabled);
        const hasCountdown = Boolean(countdown && !countdown.expired);
        if (!hasBundle && !hasCountdown) return null;
        return (
          <section key="pricing" className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {hasBundle && page.pricing?.bundleDiscount && (
              <div className="bg-white rounded-2xl border border-[#F2A007]/45 p-4 sm:p-5 flex items-center gap-3.5 shadow-2xs">
                <div className="w-11 h-11 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40 text-amber-700 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="font-bangla">
                  <div className="text-sm font-bold text-slate-900">
                    {toBanglaDigits(page.pricing.bundleDiscount.minQty || 2)}টি নিলে{' '}
                    {toBanglaDigits(page.pricing.bundleDiscount.discountPercent)}% বিশেষ ছাড়
                  </div>
                  {page.pricing.bundleDiscount.labelBn && (
                    <div className="text-xs text-slate-600 mt-0.5">
                      {page.pricing.bundleDiscount.labelBn}
                    </div>
                  )}
                </div>
              </div>
            )}

            {hasCountdown && countdown && (
              <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 flex items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-2.5 font-bangla">
                  <Clock className="w-5 h-5 shrink-0" style={{ color: themeHex }} />
                  <span className="text-sm font-bold text-slate-900">
                    {page.pricing?.countdownTitle || 'অফার শেষ হতে বাকি'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-xs font-extrabold">
                  {countdown.days > 0 && (
                    <span className="px-2 py-1 rounded-lg bg-slate-900 text-white">
                      {toBanglaDigits(countdown.days)}দিন
                    </span>
                  )}
                  <span className="px-2 py-1 rounded-lg bg-slate-900 text-white">
                    {toBanglaDigits(String(countdown.hours).padStart(2, '0'))}ঘ
                  </span>
                  <span className="px-2 py-1 rounded-lg bg-slate-900 text-white">
                    {toBanglaDigits(String(countdown.minutes).padStart(2, '0'))}মি
                  </span>
                  <span className="px-2 py-1 rounded-lg bg-[#0F766E] text-white">
                    {toBanglaDigits(String(countdown.seconds).padStart(2, '0'))}সে
                  </span>
                </div>
              </div>
            )}
          </section>
        );
      }

      case 'trust': {
        if (selectedTrustFacts.length === 0) return null;
        return (
          <section
            key="trust"
            className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
          >
            {selectedTrustFacts.map((fact) => (
              <div
                key={fact.id}
                className="bg-white rounded-xl border border-stone-200 px-4 py-3 flex items-center gap-2.5 shadow-2xs"
              >
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: themeHex }}
                >
                  {fact.id === 'cod' ? (
                    <CreditCard className="w-4 h-4" />
                  ) : fact.id === 'nationwide' ? (
                    <Truck className="w-4 h-4" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                </div>
                <span className="text-xs sm:text-sm font-bold text-slate-800 font-bangla">
                  {fact.titleBn}
                </span>
              </div>
            ))}
          </section>
        );
      }

      case 'features': {
        if (!page.features || page.features.length === 0) return null;
        return (
          <section key="features" className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-7 space-y-4">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-bangla">
              বৈশিষ্ট্য ও সুবিধা
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {page.features.map((feat) => (
                <div
                  key={feat.id}
                  className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 flex items-start gap-2.5"
                >
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" style={{ color: themeHex }} />
                  <div className="font-bangla">
                    <div className="text-sm font-bold text-slate-900">{feat.title}</div>
                    {feat.detail && (
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{feat.detail}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      }

      case 'why_us': {
        if (!page.whyChooseUs || page.whyChooseUs.length === 0) return null;
        return (
          <section key="why_us" className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-7 space-y-3.5">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-bangla">
              কেন আমাদের থেকে কিনবেন
            </h2>
            <ul className="space-y-2">
              {page.whyChooseUs.map((line, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm text-slate-800 font-bangla">
                  <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: themeHex }} />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      }

      case 'how_to_order': {
        if (!page.howToOrderSteps || page.howToOrderSteps.length === 0) return null;
        return (
          <section key="how_to_order" className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-7 space-y-4">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-bangla">
              কীভাবে অর্ডার করবেন
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {page.howToOrderSteps.map((st, idx) => (
                <div
                  key={st.id}
                  className="p-4 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/30 space-y-1 font-bangla"
                >
                  <div
                    className="w-7 h-7 rounded-lg text-white text-xs font-extrabold flex items-center justify-center mb-1.5"
                    style={{ backgroundColor: themeHex }}
                  >
                    {toBanglaDigits(idx + 1)}
                  </div>
                  <div className="text-sm font-bold text-slate-900">{st.title}</div>
                  <p className="text-xs text-slate-600 leading-relaxed">{st.detail}</p>
                </div>
              ))}
            </div>
          </section>
        );
      }

      case 'reviews': {
        if (!page.reviews || page.reviews.length === 0) return null;
        return (
          <section key="reviews" className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-7 space-y-4">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-bangla">
              কাস্টমার রিভিউ
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {page.reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-2.5 font-bangla"
                >
                  {(rev.mode === 'image' || rev.mode === 'text_image') && rev.imageUrl && (
                    <button
                      type="button"
                      onClick={() => setZoomImageUrl(rev.imageUrl!)}
                      className="w-full rounded-lg overflow-hidden border border-stone-200 bg-white block cursor-zoom-in"
                    >
                      <img
                        src={getOptimizedImageUrl(rev.imageUrl, 500)}
                        alt={rev.name || 'রিভিউ'}
                        className="w-full max-h-56 object-contain"
                      />
                    </button>
                  )}
                  {(rev.mode === 'text' || rev.mode === 'text_image') && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">{rev.name}</span>
                        {rev.rating ? (
                          <div className="flex items-center gap-0.5 text-[#F2A007]">
                            {Array.from({ length: Math.min(5, Math.max(1, rev.rating)) }).map((_, idx) => (
                              <Star key={idx} className="w-3.5 h-3.5 fill-current" />
                            ))}
                          </div>
                        ) : null}
                      </div>
                      {rev.comment && (
                        <p className="text-xs text-slate-700 leading-relaxed">{rev.comment}</p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      }

      case 'qa': {
        if (!page.qaItems || page.qaItems.length === 0) return null;
        return (
          <section key="qa" className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-7 space-y-3.5">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-bangla">
              প্রশ্নোত্তর
            </h2>
            <div className="space-y-2">
              {page.qaItems.map((qa) => {
                const open = openQaId === qa.id;
                return (
                  <div
                    key={qa.id}
                    className="rounded-xl border border-stone-200 overflow-hidden bg-stone-50"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenQaId(open ? null : qa.id)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left text-sm font-bold text-slate-900 font-bangla cursor-pointer"
                    >
                      <span>{qa.question}</span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {open && (
                      <div className="px-4 pb-3 text-xs sm:text-sm text-slate-700 font-bangla leading-relaxed border-t border-stone-200 pt-2.5 bg-white">
                        {qa.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      }

      case 'similar': {
        if (similarStoreProducts.length === 0) return null;
        return (
          <section key="similar" className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-7 space-y-4">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-bangla">
              {page.similarProducts?.title || 'একই ধরনের আরও পণ্য'}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {similarStoreProducts.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => onSelectProduct?.(sp)}
                  className="text-left rounded-xl border border-stone-200 bg-white hover:border-[#0F766E] p-2.5 space-y-2 transition-colors cursor-pointer"
                >
                  <div className="aspect-square rounded-lg bg-stone-50 overflow-hidden">
                    {sp.images?.[0] && (
                      <img
                        src={getOptimizedImageUrl(sp.images[0], 320)}
                        alt={sp.name}
                        className="w-full h-full object-contain p-1"
                      />
                    )}
                  </div>
                  <div className="text-xs font-bold text-slate-900 line-clamp-2 font-bangla">
                    {sp.banglaName || sp.name}
                  </div>
                  <div className="text-sm font-extrabold font-bangla" style={{ color: themeHex }}>
                    ৳{toBanglaDigits(sp.price.toLocaleString())}
                  </div>
                </button>
              ))}
            </div>
          </section>
        );
      }

      case 'order_form': {
        return (
          <section
            key="order_form"
            id="landing-checkout-form"
            className="bg-white rounded-2xl border-2 p-4 sm:p-7 shadow-sm space-y-5"
            style={{ borderColor: themeHex }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-bangla">
                অর্ডার করতে নিচের ফর্মটি পূরণ করুন
              </h2>
              <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-[#FFF9EC] text-slate-900 border border-[#F2A007]/40 font-bangla">
                সহজ ও নিরাপদ অর্ডার
              </span>
            </div>

            {isStoreOutOfStock ? (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm font-bold text-center font-bangla">
                দুঃখিত, এই পণ্যটির স্টক বর্তমানে শেষ। স্টক হলে পুনরায় অর্ডার নেওয়া হবে।
              </div>
            ) : (
              <form onSubmit={handleOrderSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Customer Info */}
                <div className="lg:col-span-7 space-y-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 font-bangla">
                      আপনার নাম *
                    </label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="আপনার পুরো নাম লিখুন"
                      className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm font-bangla focus:outline-hidden focus:border-[#0F766E]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 font-bangla">
                      মোবাইল নম্বর *
                    </label>
                    <input
                      type="tel"
                      value={customerMobile}
                      onChange={(e) => setCustomerMobile(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm focus:outline-hidden focus:border-[#0F766E]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 font-bangla">
                      সম্পূর্ণ ডেলিভারি ঠিকানা *
                    </label>
                    <textarea
                      rows={2}
                      value={fullAddress}
                      onChange={(e) => setFullAddress(e.target.value)}
                      placeholder="বাসা/হোল্ডিং নম্বর, রোড, এলাকা, থানা ও জেলা"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm font-bangla focus:outline-hidden focus:border-[#0F766E]"
                    />
                  </div>

                  {/* Delivery Area */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 font-bangla">
                      ডেলিভারি এলাকা *
                    </label>
                    {deliveryConfig.isFree ? (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-between font-bangla">
                        <span>{deliveryConfig.freeNote || 'ফ্রি ডেলিভারি'}</span>
                        <span>৳০</span>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {deliveryConfig.zones.map((z) => {
                          const picked = activeZone.id === z.id;
                          return (
                            <button
                              key={z.id}
                              type="button"
                              onClick={() => setSelectedZoneId(z.id)}
                              className={`p-2.5 rounded-xl border text-left text-xs font-bangla cursor-pointer transition-colors ${
                                picked
                                  ? 'border-[#0F766E] bg-[#0F766E]/5 text-slate-900 font-bold'
                                  : 'border-stone-300 bg-white text-slate-700 hover:border-stone-400'
                              }`}
                            >
                              <div className="truncate">{z.name}</div>
                              <div className="font-extrabold mt-0.5" style={{ color: themeHex }}>
                                {formatTakaBn(z.charge)}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Payment Options (follows unified Store Master Settings, hidden when COD-only per Rule 2) */}
                  {!isLpCodOnlyMode && (
                  <div className="space-y-2.5" data-testid="lp-payment-section">
                    {showLpPaymentPicker ? (
                      <label
                        data-testid="lp-payment-method-heading"
                        className="block text-xs font-bold text-slate-700 font-bangla"
                      >
                        পেমেন্ট মাধ্যম
                      </label>
                    ) : isLpSingleAdvanceOnlyMode ? (
                      <div
                        data-testid="lp-single-advance-heading"
                        className="flex items-center justify-between gap-2 font-bangla"
                      >
                        <span className="text-xs font-bold text-slate-800">
                          {paymentConfig.deliveryOnlyEnabled
                            ? 'শুধু ডেলিভারি চার্জ অগ্রিম'
                            : 'সম্পূর্ণ অগ্রিম পেমেন্ট'}
                        </span>
                        <span className="text-xs font-extrabold" style={{ color: themeHex }}>
                          {advanceAmountPayable === 0
                            ? 'ফ্রি'
                            : `৳${toBanglaDigits(advanceAmountPayable.toLocaleString())}`}
                        </span>
                      </div>
                    ) : null}

                    {allowedPaymentOptionsCount === 0 ? (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800 font-bangla">
                        বর্তমানে কোনো পেমেন্ট অপশন চালু নেই। অনুগ্রহ করে পরে চেষ্টা করুন।
                      </div>
                    ) : showLpPaymentPicker ? (
                      <>
                        <div
                          data-testid="lp-payment-picker"
                          className={`grid gap-2 ${
                            allowedPaymentOptionsCount === 2
                              ? 'grid-cols-1 sm:grid-cols-2'
                              : 'grid-cols-1 sm:grid-cols-3'
                          }`}
                        >
                          {paymentConfig.codEnabled && (
                            <button
                              type="button"
                              data-testid="lp-picker-option-cod"
                              onClick={() => setSelectedPaymentOption('cod')}
                              className={`p-3 rounded-xl border text-left text-xs font-bangla cursor-pointer transition-colors flex flex-col justify-between gap-1.5 ${
                                resolvedLpPaymentOption === 'cod'
                                  ? 'border-[#0F766E] bg-[#0F766E]/5 font-bold text-slate-900'
                                  : 'border-stone-300 bg-white text-slate-700 hover:border-stone-400'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <Banknote className="w-4 h-4 text-[#0F766E] shrink-0" />
                                {resolvedLpPaymentOption === 'cod' && (
                                  <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0" />
                                )}
                              </div>
                              <div>
                                <div className="font-bold leading-snug">ক্যাশ অন ডেলিভারি</div>
                                <div className="text-[11px] font-extrabold mt-0.5" style={{ color: themeHex }}>
                                  ৳{toBanglaDigits(finalTotal.toLocaleString())}
                                </div>
                              </div>
                            </button>
                          )}

                          {paymentConfig.deliveryOnlyEnabled && (
                            <button
                              type="button"
                              data-testid="lp-picker-option-delivery_only"
                              onClick={() => setSelectedPaymentOption('delivery_only')}
                              className={`p-3 rounded-xl border text-left text-xs font-bangla cursor-pointer transition-colors flex flex-col justify-between gap-1.5 ${
                                resolvedLpPaymentOption === 'delivery_only'
                                  ? 'border-[#0F766E] bg-[#0F766E]/5 font-bold text-slate-900'
                                  : 'border-stone-300 bg-white text-slate-700 hover:border-stone-400'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <Truck className="w-4 h-4 text-[#0F766E] shrink-0" />
                                {resolvedLpPaymentOption === 'delivery_only' && (
                                  <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0" />
                                )}
                              </div>
                              <div>
                                <div className="font-bold leading-snug">শুধু ডেলিভারি চার্জ অগ্রিম</div>
                                <div className="text-[11px] font-extrabold mt-0.5" style={{ color: themeHex }}>
                                  {deliveryFee === 0 ? 'ফ্রি' : `৳${toBanglaDigits(deliveryFee.toLocaleString())}`}
                                </div>
                              </div>
                            </button>
                          )}

                          {paymentConfig.fullEnabled && (
                            <button
                              type="button"
                              data-testid="lp-picker-option-full"
                              onClick={() => setSelectedPaymentOption('full')}
                              className={`p-3 rounded-xl border text-left text-xs font-bangla cursor-pointer transition-colors flex flex-col justify-between gap-1.5 ${
                                resolvedLpPaymentOption === 'full'
                                  ? 'border-[#0F766E] bg-[#0F766E]/5 font-bold text-slate-900'
                                  : 'border-stone-300 bg-white text-slate-700 hover:border-stone-400'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <Wallet className="w-4 h-4 text-[#0F766E] shrink-0" />
                                {resolvedLpPaymentOption === 'full' && (
                                  <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0" />
                                )}
                              </div>
                              <div>
                                <div className="font-bold leading-snug">সম্পূর্ণ অগ্রিম পেমেন্ট</div>
                                <div className="text-[11px] font-extrabold mt-0.5" style={{ color: themeHex }}>
                                  ৳{toBanglaDigits(finalTotal.toLocaleString())}
                                </div>
                              </div>
                            </button>
                          )}
                        </div>

                        {/* Rule 4: When picker is visible and COD is selected, show the plain COD line under the picker */}
                        {resolvedLpPaymentOption === 'cod' && (
                          <div
                            data-testid="lp-cod-info-line"
                            className="flex items-start gap-2.5 pt-1 font-bangla"
                          >
                            <Truck className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                            <div>
                              <p className="text-[15px] font-semibold text-slate-900 leading-snug">
                                ক্যাশ অন ডেলিভারি
                              </p>
                              <p className="text-[13px] text-[#6B7280] leading-snug">
                                প্রোডাক্ট হাতে পেয়ে মূল্য পরিশোধ করুন
                              </p>
                            </div>
                          </div>
                        )}
                      </>
                    ) : null}

                    {!isPayVerifyConnected && allowedPaymentOptionsCount > 0 && resolvedLpPaymentOption !== 'cod' && (
                      advanceAmountPayable <= 0 ? (
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 font-bangla">
                          ফ্রি ডেলিভারি প্রযোজ্য — এখন কোনো অগ্রিম পাঠাতে হবে না; পণ্য হাতে পেয়ে ৳{toBanglaDigits(finalTotal.toLocaleString())} পরিশোধ করবেন।
                        </div>
                      ) : activeGateways.length === 0 ? (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800 font-bangla">
                          বর্তমানে কোনো পেমেন্ট গেটওয়ে নম্বর সক্রিয় নেই। অনুগ্রহ করে ক্যাশ অন ডেলিভারি বেছে নিন।
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-2.5 text-xs font-bangla">
                          <div className="flex flex-wrap gap-1.5">
                            {activeGateways.map((gw) => {
                              const pvKey = gw.payverifyMethodKey || matchPayVerifyMethodKey(gw);
                              const isPicked = selectedGateway?.id === gw.id;
                              return (
                                <button
                                  key={gw.id}
                                  type="button"
                                  onClick={() => setSelectedGatewayId(gw.id)}
                                  className={`py-1.5 px-3 rounded-lg border text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
                                    isPicked
                                      ? 'border-[#0F766E] bg-[#0F766E] text-white'
                                      : 'border-stone-300 bg-white text-slate-700 hover:border-[#0F766E]'
                                  }`}
                                >
                                  {pvKey && (
                                    <IntegrationLogo id={pvKey} size="sm" className="!w-4 !h-4 !rounded bg-white shrink-0" />
                                  )}
                                  <span>{gw.name}</span>
                                </button>
                              );
                            })}
                          </div>

                          {selectedGateway && (
                            <>
                              <div className="flex items-center justify-between gap-2 flex-wrap text-slate-700 bg-white p-2.5 rounded-lg border border-stone-200">
                                <div className="flex items-center gap-2 min-w-0">
                                  {(selectedGateway.payverifyMethodKey || matchPayVerifyMethodKey(selectedGateway)) && (
                                    <IntegrationLogo
                                      id={
                                        selectedGateway.payverifyMethodKey ||
                                        matchPayVerifyMethodKey(selectedGateway) ||
                                        ''
                                      }
                                      size="sm"
                                      className="!w-5 !h-5 !rounded-md shrink-0"
                                    />
                                  )}
                                  <p className="min-w-0 break-words">
                                    <strong>{selectedGateway.name}</strong> ({selectedGateway.accountType}):{' '}
                                    <span className="font-bold font-mono text-slate-900 select-all">
                                      {selectedGateway.accountNumber}
                                    </span>{' '}
                                    — {selectedGateway.txType} করে নিচের তথ্য দিন।
                                  </p>
                                </div>
                              </div>

                              <div className="p-2.5 rounded-lg bg-white border border-stone-200 flex items-center justify-between">
                                <span className="font-semibold text-slate-600">এখন প্রদেয়:</span>
                                <span className="font-extrabold text-sm" style={{ color: themeHex }}>
                                  ৳{toBanglaDigits(advanceAmountPayable.toLocaleString())}
                                </span>
                              </div>

                              {resolvedLpPaymentOption === 'delivery_only' && dueOnDelivery > 0 && (
                                <p className="text-[11px] text-slate-700 bg-[#FFF9EC] p-2 rounded-lg border border-[#F2A007]/40">
                                  বাকি <strong>৳{toBanglaDigits(dueOnDelivery.toLocaleString())}</strong> পণ্য পাওয়ার পর ডেলিভারিম্যানকে পরিশোধ করবেন।
                                </p>
                              )}

                              {selectedGateway.instructions && (
                                <div className="text-[11px] text-slate-600 bg-white p-2.5 rounded-lg border border-stone-200 leading-relaxed">
                                  {selectedGateway.instructions}
                                </div>
                              )}

                              {selectedGateway.payverifySynced && selectedGateway.payverifyMethodKey && (
                                <div className="space-y-1.5">
                                  <button
                                    type="button"
                                    disabled={pvSessionLoading}
                                    onClick={() => handleOpenLandingPayVerify()}
                                    className="w-full py-2 px-3 rounded-lg bg-[#ECF5F3] hover:bg-teal-100 border border-[#0F766E]/30 text-[#0F766E] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                                  >
                                    {pvSessionLoading ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <ShieldCheck className="w-3.5 h-3.5" />
                                    )}
                                    <span>PayVerify পেমেন্ট পেজ দিয়ে যাচাই করুন</span>
                                  </button>
                                  {pvVerifiedResult &&
                                    pvVerifiedResult.receivingNumber === selectedGateway.accountNumber && (
                                      <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800 flex items-center gap-1.5">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                        <span>
                                          {pvVerifiedResult.verified
                                            ? 'PayVerify যাচাই সম্পন্ন হয়েছে — নিচে থেকে অর্ডার নিশ্চিত করুন।'
                                            : 'PayVerify-তে জমা হয়েছে — নিচে থেকে অর্ডার নিশ্চিত করুন।'}
                                        </span>
                                      </div>
                                    )}
                                </div>
                              )}

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                  type="tel"
                                  value={senderMobile}
                                  onChange={(e) => setSenderMobile(e.target.value)}
                                  placeholder="প্রেরকের নম্বর (01XXXXXXXXX)"
                                  className="h-10 px-3 rounded-lg border border-stone-300 bg-white text-xs"
                                />
                                <input
                                  type="text"
                                  value={transactionId}
                                  onChange={(e) => setTransactionId(e.target.value)}
                                  placeholder="Transaction ID (TrxID)"
                                  className="h-10 px-3 rounded-lg border border-stone-300 bg-white text-xs"
                                />
                              </div>
                            </>
                          )}
                        </div>
                      )
                    )}
                  </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1 font-bangla">
                      অতিরিক্ত কোনো তথ্য থাকলে লিখুন (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={customerNote}
                      onChange={(e) => setCustomerNote(e.target.value)}
                      placeholder="যেমন: সন্ধ্যার পর ডেলিভারি দিলে ভালো হয়"
                      className="w-full h-10 px-3 rounded-xl border border-stone-300 text-xs font-bangla focus:outline-hidden focus:border-[#0F766E]"
                    />
                  </div>
                </div>

                {/* Live Order Summary & Quantity */}
                <div className="lg:col-span-5">
                  <div className="rounded-xl bg-[#FAF8F4] border border-stone-200 p-4 space-y-4">
                    <div className="flex items-center gap-3">
                      {activeImage && (
                        <img
                          src={getOptimizedImageUrl(activeImage, 160)}
                          alt={product.name}
                          className="w-14 h-14 rounded-lg object-cover border border-stone-200 bg-white shrink-0"
                        />
                      )}
                      <div className="min-w-0 font-bangla">
                        <div className="text-sm font-bold text-slate-900 line-clamp-2">
                          {product.banglaName || product.name}
                        </div>
                        {Object.values(selectedAxes).length > 0 && (
                          <div className="text-xs text-slate-600 mt-0.5">
                            {Object.values(selectedAxes).join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Quantity Stepper */}
                    <div className="flex items-center justify-between pt-2 border-t border-stone-200 font-bangla">
                      <span className="text-xs font-bold text-slate-700">পরিমাণ:</span>
                      <div className="inline-flex items-center rounded-lg border border-stone-300 bg-white overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                          className="w-9 h-9 flex items-center justify-center text-slate-700 hover:bg-stone-100 cursor-pointer"
                          aria-label="কমান"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-10 text-center text-sm font-extrabold text-slate-900">
                          {toBanglaDigits(quantity)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setQuantity((q) =>
                              page.productSource === 'store' &&
                              !isPreOrder &&
                              storeTrackedStock !== null
                                ? Math.min(Math.max(1, storeTrackedStock), q + 1)
                                : q + 1
                            )
                          }
                          className="w-9 h-9 flex items-center justify-center text-slate-700 hover:bg-stone-100 cursor-pointer"
                          aria-label="বাড়ান"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs sm:text-sm font-bangla pt-2 border-t border-stone-200">
                      <div className="flex justify-between text-slate-700">
                        <span>পণ্যের মূল্য</span>
                        <span>৳{toBanglaDigits(bundleResult.rawSubtotal.toLocaleString())}</span>
                      </div>
                      {bundleResult.bundleApplied && (
                        <div className="flex justify-between text-emerald-700 font-semibold">
                          <span>অফার ছাড়</span>
                          <span>-৳{toBanglaDigits(bundleResult.discountAmount.toLocaleString())}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-slate-700">
                        <span>ডেলিভারি চার্জ</span>
                        <span>
                          {deliveryFee === 0 ? 'ফ্রি' : `৳${toBanglaDigits(deliveryFee.toLocaleString())}`}
                        </span>
                      </div>
                      <div className="flex justify-between text-base font-extrabold text-slate-900 pt-2 border-t border-stone-200">
                        <span>সর্বমোট</span>
                        <span style={{ color: themeHex }}>
                          ৳{toBanglaDigits(finalTotal.toLocaleString())}
                        </span>
                      </div>
                    </div>

                    {/* Rule 2: COD-only plain info line directly above the order-place button area */}
                    {isLpCodOnlyMode && (
                      <div
                        data-testid="lp-cod-only-info-line"
                        className="flex items-start gap-2.5 pt-1 font-bangla"
                      >
                        <Truck className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                        <div>
                          <p className="text-[15px] font-semibold text-slate-900 leading-snug">
                            ক্যাশ অন ডেলিভারি
                          </p>
                          <p className="text-[13px] text-[#6B7280] leading-snug">
                            প্রোডাক্ট হাতে পেয়ে মূল্য পরিশোধ করুন
                          </p>
                        </div>
                      </div>
                    )}

                    {!isPreviewMode && (
                      <TurnstileWidget
                        purpose="checkout"
                        onTokenChange={setTurnstileToken}
                        onRequiredChange={setTurnstileRequired}
                        resetSignal={turnstileReset}
                      />
                    )}

                    {formError && (
                      <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold font-bangla">
                        {formError}
                      </div>
                    )}

                    <button
                      type="submit"
                      data-testid="lp-place-order-btn"
                      disabled={isSubmitting || pvSessionLoading}
                      className="w-full h-12 rounded-xl text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60 font-bangla"
                      style={{ backgroundColor: isPayVerifyAdvanceMode ? '#0F766E' : themeHex }}
                    >
                      <Lock className="w-4 h-4" />
                      <span>
                        {isSubmitting || pvSessionLoading
                          ? isPayVerifyAdvanceMode
                            ? 'পেমেন্ট সেশন তৈরি হচ্ছে...'
                            : 'অর্ডার জমা হচ্ছে...'
                          : isPayVerifyAdvanceMode
                          ? 'পেমেন্ট করুন'
                          : isPreOrder
                          ? `প্রি অর্ডার করুন — ৳${toBanglaDigits(finalTotal.toLocaleString())}`
                          : `অর্ডার কনফার্ম করুন — ৳${toBanglaDigits(finalTotal.toLocaleString())}`}
                      </span>
                    </button>
                  </div>
                </div>
              </form>
            )}
          </section>
        );
      }

      default:
        return null;
    }
  };

  const contactPhone = siteSettings?.whatsappNumber || siteSettings?.supportPhone || '';

  executeLandingOrderRef.current = executeLandingOrder;
  return (
    <div
      className={`${
        isPreviewMode ? 'min-h-[520px] pb-6' : 'min-h-screen pb-20 md:pb-8'
      } ${pageSurfaceClass} text-slate-900 flex flex-col overflow-x-clip`}
    >
      {/* Distraction-Free Store Profile Top Bar */}
      <header className={`bg-white border-b border-stone-200 sticky ${IS_TEST_ENV && !isPreviewMode ? 'top-9 md:top-8' : 'top-0'} z-30`}>
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToStore}
            className="flex items-center gap-2 cursor-pointer"
          >
            <KenaXLogo
              customLogoUrl={siteSettings?.customLogo}
              customDarkLogoUrl={siteSettings?.customDarkLogo}
              siteName={siteSettings?.siteName || 'KenaX BD'}
              size="sm"
            />
          </button>
          {contactPhone && (
            <a
              href={`tel:${contactPhone.replace(/[^0-9+]/g, '')}`}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-slate-900"
            >
              <Phone className="w-3.5 h-3.5" style={{ color: themeHex }} />
              <span>{contactPhone}</span>
            </a>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-7">
        {sectionOrder.map((key) => renderSection(key))}
      </main>

      {/* Slim Distraction-Free Footer */}
      <footer className="bg-white border-t border-stone-200 mt-auto">
        <div className="max-w-5xl mx-auto px-4 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600 font-bangla">
          <div className="font-semibold text-slate-800">
            © {siteSettings?.siteName || 'KenaX BD'}
            {contactPhone ? ` · ${contactPhone}` : ''}
          </div>
          {publishedPolicies.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-3">
              {publishedPolicies.slice(0, 4).map((pol) => (
                <button
                  key={pol.id}
                  type="button"
                  onClick={() => onOpenPolicy?.(pol.slug)}
                  className="hover:text-slate-900 underline-offset-2 hover:underline cursor-pointer"
                >
                  {pol.title}
                </button>
              ))}
            </div>
          )}
        </div>
      </footer>

      {/* Mobile Sticky Bottom CTA Bar */}
      {!isStoreOutOfStock && (
        <div
          className={`md:hidden ${
            isPreviewMode ? 'sticky bottom-0 mt-4' : 'fixed bottom-0 inset-x-0 z-40 shadow-lg'
          } bg-white/[0.98] border-t border-stone-200 px-3 py-2.5 flex items-center justify-between gap-3`}
        >
          <div className="font-bangla min-w-0">
            <div className="text-[11px] text-slate-500">সর্বমোট মূল্য</div>
            <div className="text-base font-extrabold" style={{ color: themeHex }}>
              ৳{toBanglaDigits(baseUnitPrice.toLocaleString())}
            </div>
          </div>
          <button
            type="button"
            onClick={scrollToOrderForm}
            className="h-10 px-5 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 font-bangla"
            style={{ backgroundColor: themeHex }}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>{isPreOrder ? 'প্রি অর্ডার করুন' : 'অর্ডার করুন'}</span>
          </button>
        </div>
      )}

      {/* Image Tap-to-Zoom Lightbox */}
      {zoomImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setZoomImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setZoomImageUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
            aria-label="বন্ধ করুন"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={getOptimizedImageUrl(zoomImageUrl, 1400)}
            alt="Zoom preview"
            className="max-w-full max-h-[85vh] object-contain rounded-xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      <OrderRestrictionModal
        isOpen={restrictionModal.isOpen}
        onClose={() => setRestrictionModal((p) => ({ ...p, isOpen: false }))}
        reason={restrictionModal.reason}
        customerPhone={restrictionModal.customerPhone}
        customMessage={restrictionModal.customMessage}
        siteSettings={siteSettings}
      />

      <OrderProtectionModal
        isOpen={protectionModal.isOpen}
        evaluation={protectionModal.evaluation}
        siteSettings={siteSettings}
        deliveryCharge={deliveryFee}
        finalTotal={finalTotal}
        customerPhone={cleanBDPhoneNumber(customerMobile)}
        initialSenderMobile={senderMobile}
        initialTransactionId={transactionId}
        isSubmitting={isSubmitting}
        onClose={() => setProtectionModal({ isOpen: false, evaluation: null })}
        onConfirmWarning={() => {
          setProtectionModal({ isOpen: false, evaluation: null });
          executeLandingOrder({ skipWarningConfirmation: true });
        }}
        onConfirmAdvance={(adv) => {
          setSenderMobile(adv.senderMobile);
          setTransactionId(adv.transactionId);
          setProtectionModal({ isOpen: false, evaluation: null });
          executeLandingOrder({ forcedAdvance: adv });
        }}
      />

      <PayVerifyCheckoutModal
        isOpen={pvModalOpen}
        session={pvSession}
        availableGateways={activeGateways}
        onSwitchGateway={(gw) => handleOpenLandingPayVerify(gw)}
        isSwitchingGateway={pvSessionLoading}
        initialSenderMobile={senderMobile}
        initialTransactionId={transactionId}
        onClose={() => setPvModalOpen(false)}
        onPaymentVerified={(res) => {
          setPvModalOpen(false);
          setSenderMobile(res.senderMobile);
          setTransactionId(res.transactionId);
          const syncedAt = lockedPayverifySyncedAtRef.current || payverifyState?.lastSyncedAt || undefined;
          setPvVerifiedResult({
            sessionId: res.sessionId,
            receivingNumber: res.receivingNumber,
            syncedAt,
            verified: res.verified,
          });
          const matchedGw =
            activeGateways.find(
              (g) => (g.payverifyMethodKey || matchPayVerifyMethodKey(g)) === res.method
            ) || selectedGateway;
          executeLandingOrder({
            skipWarningConfirmation: true,
            forcedAdvance: {
              paymentOptionType: resolvedLpPaymentOption === 'full' ? 'full' : 'delivery_only',
              gatewayId: matchedGw?.id || selectedGatewayId,
              gatewayName: matchedGw?.name || pvSession?.methodName || 'bKash',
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

export default ProductLandingPageView;
