import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  MapPin,
  Minus,
  Package,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Wallet,
} from 'lucide-react';
import type {
  Coupon,
  Order,
  PaymentGatewayConfig,
  Product,
  SiteSettings,
} from '../types';
import {
  buildOrderFormDuplicateKey,
  computeOrderFormPricing,
  MAX_ORDER_FORM_QTY,
  parseOrderFormParams,
  resolveOrderFormProduct,
  type OrderFormArea,
} from '../lib/messengerOrderForm';
import {
  formatBanglaTaka,
  normalizeProductImageUrl,
} from '../lib/chatBotProductCards';
import { getCalibratedNowIso, toBanglaDigits } from '../utils/formatters';
import { cleanBDPhoneNumber, isValidBDMobileNumber } from '../utils/phoneUtils';
import {
  createPayVerifyCheckoutSession,
  fetchPublicPayVerifyNumbers,
  type PayVerifyCheckoutSessionResponse,
} from '../lib/integrationsApiClient';
import {
  matchPayVerifyMethodKey,
  resolveEffectivePaymentGateways,
  type PayVerifyPublicSyncState,
} from '../utils/payverifySyncHelper';
import { recordBotOrderLink } from '../lib/chatBotApiClient';
import { addUnifiedSystemMessage } from '../lib/chatBotUnifiedSync';
import { isPreviewEnvironment } from '../utils/envHelper';

interface MessengerOrderFormPageProps {
  products: Product[];
  productsLoaded?: boolean;
  coupons?: Coupon[];
  siteSettings: SiteSettings;
  paymentGateways?: PaymentGatewayConfig[];
  onAddOrder?: (order: Order) => Promise<Order | void>;
  onNavigateHome?: () => void;
  onTrackOrder?: (orderId: string) => void;
}

type PaymentMode = 'cod' | 'advance_delivery' | 'full_advance';

function extractColorOptions(product?: Product | null): Array<{ name: string; image?: string }> {
  if (!product) return [];
  const rawColors = Array.isArray((product as any).colors) ? (product as any).colors : [];
  const out: Array<{ name: string; image?: string }> = [];
  const seen = new Set<string>();
  for (const c of rawColors) {
    const name = typeof c === 'string' ? c.trim() : String(c?.name || c?.label || '').trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const image =
      typeof c === 'object' && c
        ? normalizeProductImageUrl(c.image || c.imageUrl || c.img)
        : undefined;
    out.push({ name, image });
  }
  return out;
}

function extractSizeOptions(product?: Product | null): string[] {
  if (!product) return [];
  const rawSizes = Array.isArray((product as any).sizes) ? (product as any).sizes : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of rawSizes) {
    const name = typeof s === 'string' ? s.trim() : String(s?.name || s?.label || '').trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

export const MessengerOrderFormPage: React.FC<MessengerOrderFormPageProps> = ({
  products,
  productsLoaded = true,
  coupons = [],
  siteSettings,
  paymentGateways = [],
  onAddOrder,
  onNavigateHome,
  onTrackOrder,
}) => {
  const [locationSearch, setLocationSearch] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.search : ''
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncSearch = () => setLocationSearch(window.location.search || '');
    window.addEventListener('popstate', syncSearch);
    return () => window.removeEventListener('popstate', syncSearch);
  }, []);

  const queryParams = useMemo(
    () => parseOrderFormParams(locationSearch),
    [locationSearch]
  );

  const activeProducts = useMemo(
    () =>
      (products || []).filter(
        (p) => p && p.id && p.status !== 'draft' && (p as any).status !== 'archived'
      ),
    [products]
  );

  const [manualProductId, setManualProductId] = useState<string>('');
  const [productPickerQuery, setProductPickerQuery] = useState<string>('');
  const [showProductSwitcher, setShowProductSwitcher] = useState<boolean>(false);

  const urlMatchedProduct = useMemo(
    () => resolveOrderFormProduct(queryParams.product, activeProducts),
    [activeProducts, queryParams.product]
  );

  const selectedProduct = useMemo(() => {
    if (manualProductId) {
      const picked = activeProducts.find((p) => p.id === manualProductId);
      if (picked) return picked;
    }
    return urlMatchedProduct;
  }, [activeProducts, manualProductId, urlMatchedProduct]);

  const isLoadingProduct = Boolean(
    queryParams.product && !selectedProduct && !productsLoaded && activeProducts.length === 0
  );

  const filteredPickerProducts = useMemo(() => {
    const q = productPickerQuery.trim().toLowerCase();
    const list = q
      ? activeProducts.filter(
          (p) =>
            String(p.name || '').toLowerCase().includes(q) ||
            String(p.sku || '').toLowerCase().includes(q) ||
            String(p.category || '').toLowerCase().includes(q)
        )
      : activeProducts;
    return list.slice(0, 18);
  }, [activeProducts, productPickerQuery]);

  const colorOptions = useMemo(
    () => extractColorOptions(selectedProduct),
    [selectedProduct]
  );
  const sizeOptions = useMemo(
    () => extractSizeOptions(selectedProduct),
    [selectedProduct]
  );

  const [selectedColor, setSelectedColor] = useState<string>(queryParams.color || '');
  const [selectedSize, setSelectedSize] = useState<string>(queryParams.size || '');
  const [qty, setQty] = useState<number>(queryParams.qty || 1);
  const [couponInput, setCouponInput] = useState<string>(queryParams.coupon || '');
  const [appliedCouponInput, setAppliedCouponInput] = useState<string>(
    queryParams.coupon || ''
  );

  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [area, setArea] = useState<OrderFormArea>('inside_dhaka');
  const [address, setAddress] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cod');
  const [selectedGatewayId, setSelectedGatewayId] = useState<string>('');

  const [payverifyState, setPayverifyState] = useState<PayVerifyPublicSyncState | null>(null);
  const [payverifySession, setPayverifySession] =
    useState<PayVerifyCheckoutSessionResponse | null>(null);
  const [payverifyError, setPayverifyError] = useState<string | null>(null);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState<{
    orderId: string;
    totalAmount: number;
    payableNow: number;
    paymentMode: PaymentMode;
    productName: string;
    qty: number;
    area: OrderFormArea;
  } | null>(null);
  const [copiedNum, setCopiedNum] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const submitLockRef = useRef(false);

  // Reset variant selections when switching products manually
  const handleSelectManualProduct = (prod: Product) => {
    setManualProductId(prod.id);
    setSelectedColor('');
    setSelectedSize('');
    setShowProductSwitcher(false);
    setFormError(null);
  };

  // Hydrate initial color/size defaults when product loads
  useEffect(() => {
    if (colorOptions.length > 0 && !selectedColor) {
      const fromParam = queryParams.color
        ? colorOptions.find(
            (c) => c.name.toLowerCase() === queryParams.color!.toLowerCase()
          )
        : undefined;
      setSelectedColor((fromParam || colorOptions[0]).name);
    }
  }, [colorOptions, selectedColor, queryParams.color]);

  useEffect(() => {
    if (sizeOptions.length > 0 && !selectedSize) {
      const fromParam = queryParams.size
        ? sizeOptions.find(
            (s) => s.toLowerCase() === queryParams.size!.toLowerCase()
          )
        : undefined;
      setSelectedSize(fromParam || sizeOptions[0]);
    }
  }, [sizeOptions, selectedSize, queryParams.size]);

  // Fetch public PayVerify payment methods once
  useEffect(() => {
    let active = true;
    fetchPublicPayVerifyNumbers()
      .then((res) => {
        if (active && res) setPayverifyState(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const effectiveGateways = useMemo(() => {
    const resolved = resolveEffectivePaymentGateways(paymentGateways, payverifyState);
    return resolved.filter((g) => g.isEnabled !== false && (!g.payverifySynced || g.payverifyHasNumber));
  }, [paymentGateways, payverifyState]);

  useEffect(() => {
    if (!selectedGatewayId && effectiveGateways.length > 0) {
      setSelectedGatewayId(effectiveGateways[0].id);
    }
  }, [effectiveGateways, selectedGatewayId]);

  const activeGateway = useMemo(
    () =>
      effectiveGateways.find((g) => g.id === selectedGatewayId) ||
      effectiveGateways[0] ||
      null,
    [effectiveGateways, selectedGatewayId]
  );

  const pricing = useMemo(
    () =>
      computeOrderFormPricing({
        product: selectedProduct,
        qty,
        area,
        couponCode: appliedCouponInput,
        coupons,
        siteSettings,
      }),
    [selectedProduct, qty, area, appliedCouponInput, coupons, siteSettings]
  );

  const payableNow =
    paymentMode === 'advance_delivery'
      ? pricing.deliveryCharge
      : paymentMode === 'full_advance'
        ? pricing.totalAmount
        : 0;

  const selectedColorImg = colorOptions.find((c) => c.name === selectedColor)?.image;
  const displayImage =
    normalizeProductImageUrl(selectedColorImg) ||
    normalizeProductImageUrl(selectedProduct?.featuredImage) ||
    normalizeProductImageUrl(selectedProduct?.images?.[0]) ||
    (selectedProduct?.id
      ? `https://kenax-bd.sadikrtx3060.workers.dev/catalog-image/${encodeURIComponent(selectedProduct.id)}/0`
      : '');

  useEffect(() => {
    setImgFailed(false);
  }, [displayImage]);

  const originalPrice = Number(selectedProduct?.price ?? 0);
  const hasCompareDiscount =
    Number.isFinite(originalPrice) && originalPrice > pricing.unitPrice && pricing.unitPrice > 0;

  const storeName = String(siteSettings?.storeName || 'KenaX BD').trim() || 'KenaX BD';

  const handleApplyCoupon = () => {
    setAppliedCouponInput(couponInput.trim().toUpperCase());
  };

  const validateForm = (): string | null => {
    const errs: Record<string, string> = {};
    if (!selectedProduct) {
      setFieldErrors({});
      return 'পণ্যটি পাওয়া যায়নি। অনুগ্রহ করে সঠিক লিংক দিয়ে আবার খুলুন।';
    }
    if (customerName.trim().length < 2) {
      errs.name = 'আপনার পূর্ণ নাম লিখুন।';
    }
    const cleanPhone = cleanBDPhoneNumber(customerMobile);
    if (!cleanPhone || !isValidBDMobileNumber(cleanPhone)) {
      errs.phone = 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।';
    }
    if (address.trim().length < 6) {
      errs.address = 'বিস্তারিত ঠিকানা লিখুন (বাসা/রাস্তা/এলাকা)।';
    }
    setFieldErrors(errs);
    const firstKey = Object.keys(errs)[0];
    return firstKey ? errs[firstKey] : null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting || submittedOrder) return;

    setFormError(null);
    setPayverifyError(null);
    const errMsg = validateForm();
    if (errMsg || !selectedProduct) {
      setFormError(errMsg);
      return;
    }

    const cleanPhone = cleanBDPhoneNumber(customerMobile);
    const dupKey = buildOrderFormDuplicateKey({
      phone: cleanPhone,
      productId: selectedProduct.id,
      qty,
      conv: queryParams.conv,
      color: selectedColor,
      size: selectedSize,
    });

    try {
      const existingOrderId = sessionStorage.getItem(dupKey);
      if (existingOrderId) {
        setFormError(
          `এই অর্ডারটি ইতিমধ্যে জমা হয়েছে (অর্ডার #${existingOrderId})। ডুপ্লিকেট অর্ডার প্রতিরোধ করা হয়েছে।`
        );
        return;
      }
    } catch {}

    submitLockRef.current = true;
    setSubmitting(true);

    try {
      const nowIso = getCalibratedNowIso();
      const areaLabel = area === 'inside_dhaka' ? 'ঢাকার ভেতরে' : 'ঢাকার বাইরে';
      const variantLabel = [selectedColor, selectedSize].filter(Boolean).join(' / ');
      const channelLabel =
        queryParams.channel === 'whatsapp'
          ? 'WhatsApp Webview'
          : queryParams.channel === 'messenger'
            ? 'Messenger Webview'
            : 'Website Chat';
      const sourceBotKey =
        queryParams.channel === 'whatsapp'
          ? 'whatsapp_webview'
          : queryParams.channel === 'messenger'
            ? 'messenger_webview'
            : 'web_chat_form';

      // Create PayVerify session BEFORE saving order if advance/full payment chosen and gateway available
      let createdSession: PayVerifyCheckoutSessionResponse | null = null;
      if (paymentMode !== 'cod' && payableNow > 0 && activeGateway) {
        const pvMethodKey =
          activeGateway.payverifyMethodKey || matchPayVerifyMethodKey(activeGateway);
        if (pvMethodKey && activeGateway.accountNumber) {
          try {
            createdSession = await createPayVerifyCheckoutSession({
              method: pvMethodKey,
              methodName: activeGateway.name,
              amount: payableNow,
              accountType: activeGateway.accountType,
              txType: activeGateway.txType,
              customerPhone: cleanPhone,
              buyerName: customerName.trim(),
              snapshotReceivingNumber: activeGateway.accountNumber,
              returnUrl:
                typeof window !== 'undefined'
                  ? `${window.location.origin}${window.location.pathname}${window.location.search}`
                  : undefined,
            });
          } catch (pvErr: any) {
            setPayverifyError(
              pvErr?.message ||
                'PayVerify পেমেন্ট সেশন তৈরি করা যায়নি — অর্ডারটি "unpaid" অবস্থায় সংরক্ষণ করা হয়েছে।'
            );
          }
        } else {
          setPayverifyError(
            'অনলাইন পেমেন্ট নম্বর এখনো সক্রিয় নয় — অর্ডারটি পেমেন্ট বাকি (unpaid) অবস্থায় রাখা হয়েছে।'
          );
        }
      }

      // IMPORTANT: paymentStatus MUST stay 'unpaid' until PayVerify actually settles!
      const newOrder: Order = {
        id: `KB-MV-${Date.now().toString(36).toUpperCase().slice(-6)}`,
        customerId: `cust-phone-${cleanPhone}`,
        customerName: customerName.trim(),
        customerEmail: '',
        customerMobile: cleanPhone,
        deliveryName: customerName.trim(),
        deliveryMobile: cleanPhone,
        deliveryAddress: address.trim(),
        fullAddress: `${address.trim()} (${areaLabel})`,
        division: area === 'inside_dhaka' ? 'Dhaka' : 'Other',
        district: area === 'inside_dhaka' ? 'Dhaka' : 'Outside Dhaka',
        upazila: areaLabel,
        area: areaLabel,
        postalCode: '',
        productName: selectedProduct.name,
        items: [
          {
            productId: selectedProduct.id,
            id: selectedProduct.id,
            name: selectedProduct.name,
            productName: selectedProduct.name,
            price: pricing.unitPrice,
            quantity: qty,
            image: displayImage || undefined,
            ...(selectedColor ? { selectedColor, color: selectedColor } : {}),
            ...(selectedSize ? { selectedSize, size: selectedSize } : {}),
            ...(variantLabel ? { variant: variantLabel } : {}),
          } as any,
        ],
        subtotal: pricing.subtotal,
        discount: pricing.couponDiscount,
        couponDiscount: pricing.couponDiscount,
        ...(pricing.appliedCouponCode ? { couponCode: pricing.appliedCouponCode } : {}),
        deliveryFee: pricing.deliveryCharge,
        deliveryCharge: pricing.deliveryCharge,
        total: pricing.totalAmount,
        totalAmount: pricing.totalAmount,
        paymentMethod:
          paymentMode === 'cod'
            ? 'cod'
            : activeGateway?.name || paymentMode,
        paymentOptionType:
          paymentMode === 'cod'
            ? 'cod'
            : paymentMode === 'full_advance'
              ? 'full'
              : 'delivery_only',
        paymentStatus: 'unpaid',
        advancePaidVerified: false,
        paidAmount: 0,
        dueAmount: pricing.totalAmount,
        ...(createdSession?.sessionId
          ? { payverifyPaymentId: createdSession.sessionId }
          : {}),
        orderStatus: 'Pending',
        status: 'Pending',
        isV2Order: true,
        createdAt: nowIso,
        isAiBotOrder: true,
        orderSource: 'chatbot',
        sourceBot: sourceBotKey,
        sourceBotLabel: channelLabel,
        ...(queryParams.conv ? { botConversationId: queryParams.conv } : {}),
        isTest: isPreviewEnvironment() ? true : undefined,
        source: `${channelLabel} Order Form`,
        sourceChannel: channelLabel,
        createdByStaffName: 'Bot Order Form',
        notes: `${channelLabel} অর্ডার ফর্ম থেকে জমা। এলাকা: ${areaLabel}।${
          pricing.appliedCouponCode ? ` কুপন: ${pricing.appliedCouponCode} (-৳${pricing.couponDiscount})।` : ''
        }${createdSession?.sessionId ? ` PayVerify Session: ${createdSession.sessionId} (unpaid).` : ''}`,
      } as unknown as Order;

      let finalOrderId = newOrder.id;
      if (onAddOrder) {
        const saved = await onAddOrder(newOrder);
        if (saved && saved.id) {
          finalOrderId = saved.id;
          newOrder.id = saved.id;
        }
      }

      try {
        sessionStorage.setItem(dupKey, finalOrderId);
      } catch {}

      // Persist bot order link + server copy best-effort
      void recordBotOrderLink({
        orderId: finalOrderId,
        conversationId: queryParams.conv || `mv-${finalOrderId}`,
        botId: 'messenger_webview',
        botName: channelLabel,
        sourceBot: sourceBotKey,
        sourceBotLabel: channelLabel,
        totalAmount: pricing.totalAmount,
        customerPhone: cleanPhone,
        customerName: customerName.trim(),
        customerAddress: `${address.trim()} (${areaLabel})`,
        items: [
          {
            name: selectedProduct.name,
            quantity: qty,
            price: pricing.unitPrice,
          },
        ],
        isTest: isPreviewEnvironment(),
      }).catch(() => {});

      void fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newOrder),
      }).catch(() => {});

      // Add system message with order ID to linked chat thread
      if (queryParams.conv) {
        addUnifiedSystemMessage(
          queryParams.conv,
          `নতুন অর্ডার জমা হয়েছে — অর্ডার আইডি: #${finalOrderId} (${selectedProduct.name} × ${toBanglaDigits(qty)}, মোট ৳${toBanglaDigits(pricing.totalAmount.toLocaleString('en-US'))}, পেমেন্ট: ${paymentMode === 'cod' ? 'COD' : 'অগ্রিম — যাচাই বাকি'})`,
          {
            orderId: finalOrderId,
            eventType: 'order_submitted',
            timestamp: nowIso,
          }
        );
      }

      if (createdSession) {
        setPayverifySession(createdSession);
      }

      setSubmittedOrder({
        orderId: finalOrderId,
        totalAmount: pricing.totalAmount,
        payableNow,
        paymentMode,
        productName: selectedProduct.name,
        qty,
        area,
      });
    } catch (err: any) {
      setFormError(
        err?.message || 'অর্ডার জমা দিতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
      );
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  };

  const handleCopyNumber = async (num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopiedNum(true);
      window.setTimeout(() => setCopiedNum(false), 1600);
    } catch {}
  };

  // SUCCESS STATE
  if (submittedOrder) {
    return (
      <div className="min-h-[100dvh] bg-[#F4F6FA] dark:bg-slate-950 font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] px-3 py-6 sm:py-10 flex items-start justify-center">
        <div
          data-testid="order-form-success"
          className="w-full max-w-[460px] mx-auto rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden"
        >
          <div className="px-5 py-6 text-center space-y-3 border-b border-slate-100 dark:border-slate-800">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h1 className="text-[20px] font-bold text-slate-900 dark:text-white">
                অর্ডার গ্রহণ করা হয়েছে
              </h1>
              <p className="text-[13px] text-slate-600 dark:text-slate-400">
                আপনার অর্ডার সফলভাবে জমা হয়েছে। আমাদের টিম শীঘ্রই নিশ্চিত করবে।
              </p>
            </div>
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <span className="text-[12px] text-slate-500 dark:text-slate-400">অর্ডার আইডি:</span>
              <span
                data-testid="order-form-success-id"
                className="text-[14px] font-mono font-bold text-slate-900 dark:text-white"
              >
                #{submittedOrder.orderId}
              </span>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div className="space-y-2 text-[13px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">পণ্য</span>
                <span className="font-semibold text-slate-900 dark:text-white text-right">
                  {submittedOrder.productName} × {toBanglaDigits(submittedOrder.qty)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">মোট বিল</span>
                <span className="font-bold text-[#0F766E] dark:text-teal-400 tabular-nums">
                  {formatBanglaTaka(submittedOrder.totalAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">পেমেন্ট অবস্থা</span>
                <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11.5px] font-semibold text-amber-800 dark:text-amber-300">
                  {submittedOrder.paymentMode === 'cod'
                    ? 'ক্যাশ অন ডেলিভারি (বাকি)'
                    : 'যাচাই অপেক্ষমাণ (unpaid)'}
                </span>
              </div>
            </div>

            {payverifySession && (
              <div
                data-testid="order-form-payverify-box"
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-[#0F766E]" />
                    <span>PayVerify পেমেন্ট সেশন</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {payverifySession.sessionId.slice(0, 14)}
                  </span>
                </div>
                <p className="text-[12.5px] text-slate-600 dark:text-slate-400">
                  প্রদেয় পরিমাণ:{' '}
                  <strong className="text-slate-900 dark:text-white tabular-nums">
                    {formatBanglaTaka(submittedOrder.payableNow)}
                  </strong>
                </p>
                {payverifySession.receivingNumber && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <span className="font-mono text-[13px] font-bold text-slate-900 dark:text-white">
                      {payverifySession.receivingNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyNumber(payverifySession.receivingNumber!)}
                      className="text-[11.5px] font-semibold text-[#0F766E] dark:text-teal-400 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedNum ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedNum ? 'কপি হয়েছে' : 'কপি'}</span>
                    </button>
                  </div>
                )}
                {payverifySession.paymentUrl && (
                  <a
                    href={payverifySession.paymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-10 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>এখন পেমেন্ট সম্পন্ন করুন</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  পেমেন্ট যাচাই সম্পন্ন না হওয়া পর্যন্ত অর্ডারটির পেমেন্ট স্ট্যাটাস &ldquo;unpaid&rdquo; থাকবে।
                </p>
              </div>
            )}

            {payverifyError && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[12px] text-amber-800 dark:text-amber-200">
                {payverifyError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              {onTrackOrder && (
                <button
                  type="button"
                  onClick={() => onTrackOrder(submittedOrder.orderId)}
                  className="h-10 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13px] font-semibold cursor-pointer transition-colors"
                >
                  অর্ডার ট্র্যাক করুন
                </button>
              )}
              {onNavigateHome && (
                <button
                  type="button"
                  onClick={onNavigateHome}
                  className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[13px] font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  শপে ফিরুন
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="messenger-order-form-page"
      className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-slate-950 font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] pb-8"
    >
      {/* Minimal Webview Header */}
      <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#111827]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="w-full max-w-[480px] lg:max-w-4xl mx-auto px-3.5 h-12 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <ShoppingBag className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[13.5px] font-bold text-slate-900 dark:text-white leading-tight truncate">
                {storeName} — অর্ডার ফর্ম
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight flex items-center gap-1 whitespace-nowrap">
                <ShieldCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>নিরাপদ দ্রুত অর্ডার</span>
              </p>
            </div>
          </div>
          {selectedProduct && activeProducts.length > 1 && (
            <button
              type="button"
              onClick={() => setShowProductSwitcher((s) => !s)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {showProductSwitcher ? 'বন্ধ করুন' : 'পণ্য বদলান'}
            </button>
          )}
        </div>
      </header>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-[480px] lg:max-w-4xl mx-auto px-3 sm:px-4 pt-3.5 flex-1 grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] gap-3 lg:gap-5 items-start"
        noValidate
      >
        {/* Left Column: Product Summary + Customer Info */}
        <div className="space-y-3 min-w-0">
          {/* 1. Product Summary or Selector */}
          <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            {isLoadingProduct ? (
              <div
                data-testid="order-form-loading"
                className="py-5 flex items-center justify-center gap-2.5 text-[13px] font-medium text-slate-600 dark:text-slate-300"
              >
                <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" />
                <span>পণ্যের তথ্য লোড হচ্ছে...</span>
              </div>
            ) : !selectedProduct || showProductSwitcher ? (
              <div className="space-y-3">
                {!selectedProduct && (
                  <div className="pt-1 text-center space-y-1.5">
                    <Package className="w-7 h-7 text-slate-400 mx-auto" />
                    <p className="text-[14px] font-semibold text-slate-900 dark:text-white">
                      {queryParams.product ? 'পণ্যটি পাওয়া যায়নি' : 'পণ্য নির্বাচন করুন'}
                    </p>
                    <p className="text-[12px] text-slate-500 dark:text-slate-400">
                      {queryParams.product
                        ? 'লিংকের পণ্যটি খুঁজে পাওয়া যায়নি — নিচ থেকে অন্য পণ্য বেছে নিন অথবা ইনবক্স থেকে নতুন লিংক নিন।'
                        : 'অর্ডার করতে নিচের তালিকা থেকে আপনার পছন্দের পণ্যটি বেছে নিন।'}
                    </p>
                  </div>
                )}

                {activeProducts.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={productPickerQuery}
                        onChange={(e) => setProductPickerQuery(e.target.value)}
                        placeholder="পণ্যের নাম লিখে খুঁজুন..."
                        className="w-full h-10 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                      {filteredPickerProducts.length === 0 ? (
                        <p className="py-4 text-center text-[12px] text-slate-500 dark:text-slate-400">
                          কোনো পণ্য পাওয়া যায়নি
                        </p>
                      ) : (
                        filteredPickerProducts.map((p) => {
                          const thumb =
                            normalizeProductImageUrl(p.featuredImage) ||
                            normalizeProductImageUrl(p.images?.[0]);
                          const priceVal = Number((p as any).discountPrice ?? p.price ?? 0);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => handleSelectManualProduct(p)}
                              className="w-full p-2.5 flex items-center gap-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                            >
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 rounded-lg object-cover bg-slate-100 dark:bg-slate-800 shrink-0"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                  <Package className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="text-[13px] font-semibold text-slate-900 dark:text-white truncate">
                                  {p.name}
                                </p>
                                <p className="text-[12px] font-bold text-[#0F766E] dark:text-teal-400 tabular-nums">
                                  {formatBanglaTaka(priceVal)}
                                </p>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-start gap-3">
                  {displayImage && !imgFailed ? (
                    <img
                      src={displayImage}
                      alt={selectedProduct.name}
                      referrerPolicy="no-referrer"
                      onError={() => setImgFailed(true)}
                      className="w-20 h-20 rounded-xl object-cover bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-400 shrink-0">
                      <Package className="w-6 h-6" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <h2
                      data-testid="order-form-product-name"
                      className="text-[15px] font-bold text-slate-900 dark:text-white leading-snug line-clamp-2"
                    >
                      {selectedProduct.name}
                    </h2>
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <p
                        data-testid="order-form-unit-price"
                        className="text-[15.5px] font-extrabold text-[#0F766E] dark:text-teal-400 tabular-nums"
                      >
                        {formatBanglaTaka(pricing.unitPrice)}
                      </p>
                      {hasCompareDiscount && (
                        <span className="text-[12px] text-slate-400 line-through tabular-nums">
                          {formatBanglaTaka(originalPrice)}
                        </span>
                      )}
                    </div>
                    <div className="pt-0.5 flex items-center justify-between gap-2">
                      <span className="text-[12px] text-slate-500 dark:text-slate-400">পরিমাণ</span>
                      <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                        <button
                          type="button"
                          aria-label="পরিমাণ কমান"
                          data-testid="order-form-qty-minus"
                          onClick={() => setQty((q) => Math.max(1, q - 1))}
                          className="w-10 h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 rounded-l-xl transition-colors"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span
                          data-testid="order-form-qty-value"
                          className="w-9 text-center text-[13.5px] font-bold text-slate-900 dark:text-white tabular-nums"
                        >
                          {toBanglaDigits(qty)}
                        </span>
                        <button
                          type="button"
                          aria-label="পরিমাণ বাড়ান"
                          data-testid="order-form-qty-plus"
                          onClick={() => setQty((q) => Math.min(MAX_ORDER_FORM_QTY, q + 1))}
                          className="w-10 h-10 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 rounded-r-xl transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {colorOptions.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="block text-[12px] font-semibold text-slate-700 dark:text-slate-300">
                      রঙ: <span className="text-slate-900 dark:text-white">{selectedColor}</span>
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {colorOptions.map((c) => (
                        <button
                          key={c.name}
                          type="button"
                          onClick={() => setSelectedColor(c.name)}
                          className={`min-h-[40px] px-3 rounded-xl border text-[12.5px] font-medium cursor-pointer transition-colors ${
                            selectedColor === c.name
                              ? 'border-[#0F766E] bg-[#0F766E] text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {sizeOptions.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="block text-[12px] font-semibold text-slate-700 dark:text-slate-300">
                      সাইজ: <span className="text-slate-900 dark:text-white">{selectedSize}</span>
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {sizeOptions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setSelectedSize(s)}
                          className={`min-h-[40px] min-w-[44px] px-3 rounded-xl border text-[12.5px] font-semibold cursor-pointer transition-colors ${
                            selectedSize === s
                              ? 'border-[#0F766E] bg-[#0F766E] text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* 2. Customer Info */}
          <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <h3 className="text-[14px] font-bold text-slate-900 dark:text-white">
              গ্রাহকের তথ্য
            </h3>

            <div className="space-y-1">
              <label htmlFor="mv-name" className="block text-[12px] font-semibold text-slate-700 dark:text-slate-300">
                আপনার নাম <span className="text-rose-500">*</span>
              </label>
              <input
                id="mv-name"
                data-testid="order-form-name"
                type="text"
                autoComplete="name"
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  setFieldErrors((p) => ({ ...p, name: '' }));
                }}
                placeholder="যেমন: রফিকুল ইসলাম"
                className={`w-full h-11 px-3 rounded-xl border bg-slate-50/70 dark:bg-slate-950/70 text-[14px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-950 ${
                  fieldErrors.name ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700 focus:border-[#0F766E]'
                }`}
              />
              {fieldErrors.name && (
                <p className="text-[11.5px] text-rose-600 dark:text-rose-400">{fieldErrors.name}</p>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor="mv-phone" className="block text-[12px] font-semibold text-slate-700 dark:text-slate-300">
                মোবাইল নম্বর <span className="text-rose-500">*</span>
              </label>
              <input
                id="mv-phone"
                data-testid="order-form-phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                value={customerMobile}
                onChange={(e) => {
                  setCustomerMobile(e.target.value);
                  setFieldErrors((p) => ({ ...p, phone: '' }));
                }}
                placeholder="017XXXXXXXX"
                className={`w-full h-11 px-3 rounded-xl border bg-slate-50/70 dark:bg-slate-950/70 text-[14px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-950 ${
                  fieldErrors.phone ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700 focus:border-[#0F766E]'
                }`}
              />
              {fieldErrors.phone && (
                <p className="text-[11.5px] text-rose-600 dark:text-rose-400">{fieldErrors.phone}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                <span>ডেলিভারি এলাকা</span>
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { key: 'inside_dhaka' as OrderFormArea, label: 'ঢাকার ভেতরে' },
                    { key: 'outside_dhaka' as OrderFormArea, label: 'ঢাকার বাইরে' },
                  ]
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    data-testid={`order-form-area-${opt.key}`}
                    onClick={() => setArea(opt.key)}
                    className={`min-h-[44px] px-3 rounded-xl border text-[13px] font-semibold cursor-pointer transition-colors ${
                      area === opt.key
                        ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-950/50 dark:text-teal-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="mv-address" className="block text-[12px] font-semibold text-slate-700 dark:text-slate-300">
                বিস্তারিত ঠিকানা <span className="text-rose-500">*</span>
              </label>
              <textarea
                id="mv-address"
                data-testid="order-form-address"
                rows={2}
                autoComplete="street-address"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setFieldErrors((p) => ({ ...p, address: '' }));
                }}
                placeholder="বাসা/হোল্ডিং, রাস্তা, এলাকা, থানা ও জেলা"
                className={`w-full px-3 py-2.5 rounded-xl border bg-slate-50/70 dark:bg-slate-950/70 text-[13.5px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-950 resize-none ${
                  fieldErrors.address ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700 focus:border-[#0F766E]'
                }`}
              />
              {fieldErrors.address && (
                <p className="text-[11.5px] text-rose-600 dark:text-rose-400">{fieldErrors.address}</p>
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Totals, Payment Mode & Submit CTA */}
        <div className="space-y-3 min-w-0 lg:sticky lg:top-16">
          {/* 3. Coupon + Totals */}
          <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex gap-2">
              <div className="relative flex-1 min-w-0">
                <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="order-form-coupon-input"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="কুপন কোড (ঐচ্ছিক)"
                  className="w-full h-10 pl-8 pr-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/70 text-[12.5px] font-mono text-slate-900 dark:text-white placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E]"
                />
              </div>
              <button
                type="button"
                onClick={handleApplyCoupon}
                className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[12.5px] font-semibold text-slate-800 dark:text-slate-100 cursor-pointer shrink-0 transition-colors"
              >
                প্রয়োগ
              </button>
            </div>
            {pricing.couponError && (
              <p className="text-[11.5px] text-rose-600 dark:text-rose-400">{pricing.couponError}</p>
            )}
            {pricing.appliedCouponCode && pricing.couponDiscount > 0 && (
              <p className="text-[11.5px] text-emerald-700 dark:text-emerald-400 font-medium">
                কুপন {pricing.appliedCouponCode} প্রয়োগ হয়েছে — ছাড় {formatBanglaTaka(pricing.couponDiscount)}
              </p>
            )}

            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[13px]">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>পণ্যের মূল্য ({toBanglaDigits(qty)}টি)</span>
                <span className="tabular-nums font-medium text-slate-900 dark:text-white">
                  {formatBanglaTaka(pricing.subtotal)}
                </span>
              </div>
              {pricing.couponDiscount > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>কুপন ছাড়</span>
                  <span className="tabular-nums font-semibold">
                    −{formatBanglaTaka(pricing.couponDiscount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>ডেলিভারি চার্জ</span>
                <span className="tabular-nums font-medium text-slate-900 dark:text-white">
                  {formatBanglaTaka(pricing.deliveryCharge)}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-700 text-[15.5px] font-bold text-slate-900 dark:text-white">
                <span>সর্বমোট</span>
                <span data-testid="order-form-total" className="tabular-nums text-[#0F766E] dark:text-teal-400">
                  {formatBanglaTaka(pricing.totalAmount)}
                </span>
              </div>
            </div>
          </section>

          {/* 4. Payment Mode */}
          <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <h3 className="text-[14px] font-bold text-slate-900 dark:text-white">
              পেমেন্ট পদ্ধতি
            </h3>
            <div className="space-y-2">
              {(
                [
                  {
                    key: 'cod' as PaymentMode,
                    title: 'ক্যাশ অন ডেলিভারি (COD)',
                    sub: 'পণ্য হাতে পেয়ে টাকা পরিশোধ করুন',
                  },
                  {
                    key: 'advance_delivery' as PaymentMode,
                    title: `ডেলিভারি চার্জ অগ্রিম (${formatBanglaTaka(pricing.deliveryCharge)})`,
                    sub: 'PayVerify সেশনের মাধ্যমে অগ্রিম পেমেন্ট',
                  },
                  {
                    key: 'full_advance' as PaymentMode,
                    title: `সম্পূর্ণ পেমেন্ট (${formatBanglaTaka(pricing.totalAmount)})`,
                    sub: 'PayVerify সেশনের মাধ্যমে পুরো বিল পেমেন্ট',
                  },
                ]
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  data-testid={`order-form-payment-${opt.key}`}
                  onClick={() => setPaymentMode(opt.key)}
                  className={`w-full min-h-[52px] px-3 py-2.5 rounded-xl border text-left flex items-center gap-2.5 cursor-pointer transition-colors ${
                    paymentMode === opt.key
                      ? 'border-[#0F766E] bg-[#0F766E]/[0.06] dark:bg-teal-950/40'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      paymentMode === opt.key ? 'border-[#0F766E]' : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {paymentMode === opt.key && (
                      <span className="w-2 h-2 rounded-full bg-[#0F766E]" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-slate-900 dark:text-white leading-tight">
                      {opt.title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{opt.sub}</p>
                  </div>
                </button>
              ))}
            </div>

            {paymentMode !== 'cod' && effectiveGateways.length > 0 && (
              <div className="pt-1 flex flex-wrap gap-1.5">
                {effectiveGateways.map((gw) => (
                  <button
                    key={gw.id}
                    type="button"
                    onClick={() => setSelectedGatewayId(gw.id)}
                    className={`min-h-[36px] px-3 rounded-lg border text-[12px] font-semibold cursor-pointer transition-colors ${
                      activeGateway?.id === gw.id
                        ? 'border-[#0F766E] bg-[#0F766E] text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {gw.name}
                  </button>
                ))}
              </div>
            )}
          </section>

          {formError && (
            <div
              role="alert"
              data-testid="order-form-error"
              className="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 flex items-start gap-2 text-[12.5px] font-medium text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <button
            type="submit"
            data-testid="order-form-submit-btn"
            disabled={submitting || !selectedProduct}
            className="w-full h-12 rounded-2xl bg-[#EA580C] hover:bg-[#C2410C] active:scale-[0.99] text-white text-[15px] font-bold shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4.5 h-4.5 animate-spin" />
                <span>অর্ডার জমা হচ্ছে...</span>
              </>
            ) : paymentMode === 'cod' ? (
              <span>COD অর্ডার করুন ({formatBanglaTaka(pricing.totalAmount)})</span>
            ) : (
              <span>পে করুন ({formatBanglaTaka(payableNow)})</span>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
