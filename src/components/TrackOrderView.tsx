import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Check,
  MapPin,
  ExternalLink,
  PhoneCall,
  Loader2,
  Copy,
  MessageCircle,
  Package,
  Truck,
  XCircle,
  AlertTriangle,
  RotateCcw,
  History,
} from 'lucide-react';
import { Order, CustomerRecord, SiteSettings, Product, CategoryItem } from '../types';
import { fetchSingleOrderFromDB, trackOrderViaServer } from '../lib/firebase';
import { CartItemImage } from './CartItemImage';
import {
  cleanBDPhoneNumber,
  isValidBDMobileNumber,
  isSameBDPhone,
} from '../utils/phoneUtils';
import { resolveCourierTrackingUrl } from '../utils/courierUtils';
import { getStoreContactInfo } from '../utils/storefrontHelpers';
import { formatOrderItemVariantLabel } from '../utils/variantSystem';
import { formatDeduplicatedAddress } from '../utils/catalogueSanitizer';
import {
  TRACKING_STEPS_V1,
  resolveOrderTrackingProgress,
  formatRealBanglaDateTime,
  formatRealBanglaDateOnly,
  readLastTrackedOrder,
  saveLastTrackedOrder,
  extractOrderCourierTracking,
  toBanglaDigits,
  type LastTrackedOrderRef,
} from '../lib/trackOrderV1Helpers';
import { useLanguage } from '../context/LanguageContext';
import { resolvePageBlocks } from '../utils/storePageBuilder';
import { StorefrontContentBlock } from './StorefrontContentBlock';

export interface TrackOrderViewProps {
  orders: Order[];
  initialOrder?: Order | null;
  currentCustomer?: CustomerRecord | null;
  customers?: CustomerRecord[];
  siteSettings?: SiteSettings;
  products?: Product[];
  categories?: CategoryItem[];
  wishlist?: Product[];
  onNavigate?: (view: string, subtab?: string) => void;
  onSelectCategory?: (cat: string) => void;
  onOpenProductDetail?: (product: Product) => void;
  onAddToCart?: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onBuyNow?: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onToggleWishlist?: (product: Product) => void;
  onNavigateShop?: () => void;
  onNavigateHome?: () => void;
  onSelectTrackOrder?: (order: Order | null) => void;
}

/**
 * UNCHANGED order-to-phone verification logic used by Order Tracking.
 */
export function isOrderMatchingTrackingPhone(
  order: Order,
  searchPhone: string,
  allCustomers: CustomerRecord[] = [],
  loggedInCustomer?: CustomerRecord | null
): boolean {
  if (!order || !searchPhone) return false;
  const cleanSearchPhone = cleanBDPhoneNumber(searchPhone);
  if (!cleanSearchPhone) return false;

  const orderPhones = [
    order.customerMobile,
    order.deliveryMobile,
    order.customerPhone,
    order.phone,
    order.mobile,
  ].filter(Boolean) as string[];

  for (const op of orderPhones) {
    if (isSameBDPhone(op, cleanSearchPhone)) return true;
  }

  if (loggedInCustomer) {
    const loggedInPhones = [
      loggedInCustomer.phone,
      (loggedInCustomer as any).mobile,
      (loggedInCustomer as any).mobileNumber,
      (loggedInCustomer as any).deliveryMobile,
    ].filter(Boolean) as string[];

    const searchMatchesAccountPhone = loggedInPhones.some((lp) =>
      isSameBDPhone(lp, cleanSearchPhone)
    );
    const orderBelongsToAccount =
      (order.customerId && order.customerId !== 'cust-guest' && order.customerId === loggedInCustomer.id) ||
      (order.customerEmail &&
        loggedInCustomer.email &&
        order.customerEmail.toLowerCase().trim() === loggedInCustomer.email.toLowerCase().trim()) ||
      (loggedInCustomer.orderIds &&
        Array.isArray(loggedInCustomer.orderIds) &&
        loggedInCustomer.orderIds.includes(order.id)) ||
      orderPhones.some((op) => loggedInPhones.some((lp) => isSameBDPhone(op, lp)));

    if (searchMatchesAccountPhone && orderBelongsToAccount) {
      return true;
    }
  }

  for (const cust of allCustomers) {
    if (!cust) continue;
    const custPhones = [
      cust.phone,
      (cust as any).mobileNumber,
      (cust as any).mobile,
      (cust as any).deliveryMobile,
    ].filter(Boolean) as string[];

    if (custPhones.some((cp) => isSameBDPhone(cp, cleanSearchPhone))) {
      const isOwner =
        (order.customerId && order.customerId !== 'cust-guest' && order.customerId === cust.id) ||
        (cust.orderIds && Array.isArray(cust.orderIds) && cust.orderIds.includes(order.id)) ||
        (order.customerEmail &&
          cust.email &&
          order.customerEmail.toLowerCase().trim() === cust.email.toLowerCase().trim());
      if (isOwner) return true;
    }
  }

  if (order.customerId && order.customerId !== 'cust-guest') {
    const owner = allCustomers.find((c) => c && c.id === order.customerId);
    if (owner && owner.phone && isSameBDPhone(owner.phone, cleanSearchPhone)) return true;
  }

  if (order.customerEmail && order.customerEmail.trim()) {
    const targetEmail = order.customerEmail.toLowerCase().trim();
    const owner = allCustomers.find(
      (c) => c && c.email && c.email.toLowerCase().trim() === targetEmail
    );
    if (owner && owner.phone && isSameBDPhone(owner.phone, cleanSearchPhone)) return true;
  }

  return false;
}

export const TrackOrderView: React.FC<TrackOrderViewProps> = ({
  orders,
  initialOrder,
  currentCustomer,
  customers = [],
  siteSettings,
  products = [],
  categories = [],
  wishlist = [],
  onNavigate,
  onSelectCategory,
  onOpenProductDetail,
  onAddToCart,
  onBuyNow,
  onToggleWishlist,
  onSelectTrackOrder,
}) => {
  const { language, t } = useLanguage();
  const trackBlocks = React.useMemo(
    () => resolvePageBlocks('trackOrder', siteSettings).filter((b) => b.enabled !== false),
    [siteSettings]
  );
  const isBn = language === 'bn';
  const contact = getStoreContactInfo(siteSettings);
  const realPhoneDisplay = contact.phone || '';
  const realPhoneTel = realPhoneDisplay.replace(/\s+/g, '');
  const realWaDigits = realPhoneDisplay.replace(/[^0-9]/g, '');
  const whatsappHref = realWaDigits
    ? `https://wa.me/${realWaDigits.startsWith('88') ? realWaDigits : `88${realWaDigits}`}`
    : '';

  const [orderIdInput, setOrderIdInput] = useState(initialOrder?.id || '');
  const [phoneInput, setPhoneInput] = useState(() => {
    const initialPhone =
      initialOrder?.deliveryMobile ||
      initialOrder?.customerMobile ||
      currentCustomer?.phone ||
      currentCustomer?.mobile ||
      '';
    return initialPhone ? cleanBDPhoneNumber(initialPhone) : '';
  });
  const [searchedOrder, setSearchedOrder] = useState<Order | null>(initialOrder || null);
  const [notFound, setNotFound] = useState(false);
  const [orderIdError, setOrderIdError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [customerRecords, setCustomerRecords] = useState<CustomerRecord[]>(customers);
  const [lastTracked, setLastTracked] = useState<LastTrackedOrderRef | null>(() =>
    readLastTrackedOrder()
  );
  const [copiedTracking, setCopiedTracking] = useState(false);

  useEffect(() => {
    if (customers && customers.length > 0) setCustomerRecords(customers);
  }, [customers]);

  // Arriving from Order Success page auto-populates and displays result immediately
  useEffect(() => {
    if (initialOrder) {
      const cleanPhone = cleanBDPhoneNumber(
        initialOrder.deliveryMobile || initialOrder.customerMobile || ''
      );
      setSearchedOrder(initialOrder);
      setOrderIdInput(initialOrder.id);
      if (cleanPhone) {
        setPhoneInput(cleanPhone);
      }
      const ref: LastTrackedOrderRef = {
        id: initialOrder.id,
        status: initialOrder.orderStatus || (initialOrder as any).status,
        updatedAt: initialOrder.updatedAt || initialOrder.createdAt,
      };
      saveLastTrackedOrder(ref);
      setLastTracked(ref);
      setNotFound(false);
      setOrderIdError('');
      setPhoneError('');
    }
  }, [initialOrder]);

  useEffect(() => {
    const custPhone = currentCustomer?.phone || currentCustomer?.mobile;
    if (custPhone && !phoneInput) {
      setPhoneInput(cleanBDPhoneNumber(custPhone));
    }
  }, [currentCustomer]);

  // Keep currently displayed order live-updated when orders state refreshes
  useEffect(() => {
    if (searchedOrder) {
      const liveOrder = orders.find((o) => o.id === searchedOrder.id);
      if (
        liveOrder &&
        (liveOrder.orderStatus !== searchedOrder.orderStatus ||
          liveOrder.updatedAt !== searchedOrder.updatedAt)
      ) {
        setSearchedOrder(liveOrder);
      }
    }
  }, [orders, searchedOrder]);

  // Exact lookup logic preserved unchanged
  const executeLookup = useCallback(
    async (rawOrderIdInput: string, rawPhoneInput: string) => {
      setOrderIdError('');
      setPhoneError('');
      setNotFound(false);

      const rawOrderId = rawOrderIdInput.trim();
      const rawPhone = cleanBDPhoneNumber(rawPhoneInput);

      let hasErr = false;
      if (!rawOrderId) {
        setOrderIdError(t('অর্ডার নম্বর লিখুন (যেমন: KB-404400)', 'Enter your Order ID (e.g. KB-404400)'));
        hasErr = true;
      }
      if (!rawPhone || !isValidBDMobileNumber(rawPhone)) {
        setPhoneError(t('সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন', 'Enter a valid 11-digit mobile number'));
        hasErr = true;
      }
      if (hasErr) {
        setSearchedOrder(null);
        return;
      }

      setIsSearching(true);
      const cleanQuery = rawOrderId.toUpperCase();
      const queryWithoutPrefix = cleanQuery.replace(/^KB-/, '');
      let matchedOrder: Order | null = null;

      for (const ord of orders) {
        const ordIdUpper = (ord.id || '').toUpperCase();
        const ordIdWithoutPrefix = ordIdUpper.replace(/^KB-/, '');
        const trackingUpper = (ord.trackingNumber || '').toUpperCase();
        const isIdMatch =
          ordIdUpper === cleanQuery ||
          ordIdUpper === `KB-${cleanQuery}` ||
          ordIdWithoutPrefix === queryWithoutPrefix ||
          trackingUpper === cleanQuery;

        if (isIdMatch && isOrderMatchingTrackingPhone(ord, rawPhone, customerRecords, currentCustomer)) {
          matchedOrder = ord;
          break;
        }
      }

      if (!matchedOrder) {
        try {
          const verifiedServerOrder = await trackOrderViaServer(cleanQuery, rawPhone, {
            accountPhone:
              currentCustomer?.phone ||
              (currentCustomer as any)?.mobile ||
              (currentCustomer as any)?.mobileNumber ||
              undefined,
            customerId: currentCustomer?.id || undefined,
            customerEmail: currentCustomer?.email || undefined,
          });
          if (verifiedServerOrder) {
            matchedOrder = verifiedServerOrder;
          } else {
            const cloudOrder = await fetchSingleOrderFromDB(cleanQuery);
            if (
              cloudOrder &&
              isOrderMatchingTrackingPhone(cloudOrder, rawPhone, customerRecords, currentCustomer)
            ) {
              matchedOrder = cloudOrder;
            }
          }
        } catch (err) {
          console.warn('Track order lookup error:', err);
        }
      }

      setIsSearching(false);

      if (matchedOrder) {
        setSearchedOrder(matchedOrder);
        setNotFound(false);
        onSelectTrackOrder?.(matchedOrder);
        const ref: LastTrackedOrderRef = {
          id: matchedOrder.id,
          status: matchedOrder.orderStatus || (matchedOrder as any).status,
          updatedAt: matchedOrder.updatedAt || matchedOrder.createdAt,
        };
        saveLastTrackedOrder(ref);
        setLastTracked(ref);
      } else {
        setSearchedOrder(null);
        setNotFound(true);
      }
    },
    [orders, customerRecords, currentCustomer, onSelectTrackOrder]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeLookup(orderIdInput, phoneInput);
  };

  const handleQuickLastTracked = () => {
    if (!lastTracked || isSearching) return;
    setOrderIdInput(lastTracked.id);
    setPhoneInput('');
    setSearchedOrder(null);
    setNotFound(false);
    setOrderIdError('');
    setPhoneError(
      t(
        'নিরাপত্তার জন্য অর্ডারের মোবাইল নম্বরটি আবার দিন',
        'For your privacy, please re-enter the order mobile number'
      )
    );
    window.setTimeout(() => {
      document.getElementById('track-order-phone')?.focus();
    }, 30);
  };

  const handleCopyTracking = (code: string) => {
    if (!code) return;
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedTracking(true);
    setTimeout(() => setCopiedTracking(false), 1800);
  };

  const progress = searchedOrder ? resolveOrderTrackingProgress(searchedOrder) : null;
  const courierInfo = searchedOrder ? extractOrderCourierTracking(searchedOrder) : null;
  const courierTrackingUrl =
    courierInfo?.trackingCode
      ? resolveCourierTrackingUrl(courierInfo.courierName, courierInfo.trackingCode)
      : '';

  const orderItems = Array.isArray(searchedOrder?.items) ? searchedOrder.items : [];
  const totalQuantity = orderItems.reduce((sum, item) => sum + Number(item.quantity || 1), 0);
  const orderDateText = searchedOrder
    ? formatRealBanglaDateOnly(searchedOrder.createdAt || searchedOrder.orderDate)
    : '';
  const deliveryAddressText = searchedOrder
    ? formatDeduplicatedAddress([
        searchedOrder.shippingAddress || searchedOrder.fullAddress,
        searchedOrder.area,
        searchedOrder.thana || searchedOrder.upazila,
        searchedOrder.district || searchedOrder.city,
      ])
    : '';

  const getPaymentBadgeLabel = (order: Order) => {
    const ps = String(order.paymentStatus || '').toLowerCase();
    if (ps === 'paid') return t('পরিশোধিত', 'Paid');
    if (ps === 'partial') return t('আংশিক পরিশোধিত', 'Partially Paid');
    if (String(order.paymentMethod || '').toLowerCase().includes('cod')) {
      return t('ক্যাশ অন ডেলিভারি', 'Cash on Delivery');
    }
    return t('অপরিশোধিত', 'Unpaid');
  };

  const getStepLabel = (key: string, labelBn: string) => {
    if (isBn) return labelBn;
    switch (key) {
      case 'ordered':
      case 'placed': return 'Order Placed';
      case 'confirmed': return 'Confirmed';
      case 'shipped': return 'Handed to Courier';
      case 'delivered': return 'Delivered';
      default: return labelBn;
    }
  };

  const getSpecialStateMessage = (kind: string, messageBn: string) => {
    if (isBn) return messageBn;
    switch (kind) {
      case 'cancelled': return 'This order has been cancelled.';
      case 'delivery_failed': return 'Delivery attempt was unsuccessful.';
      case 'returned': return 'This parcel has been returned.';
      default: return messageBn;
    }
  };

  const renderHeadingBlock = (headingOverride?: string) => (
    <div className="text-center">
      <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
        {headingOverride?.trim() || t('অর্ডার ট্র্যাক করুন', 'Track Order')}
      </h1>
    </div>
  );

  const renderFormBlock = (buttonLabelOverride?: string, helpTextOverride?: string) => (
    <section className="bg-white rounded-2xl border border-[#EAE0C8] shadow-sm p-4 sm:p-6">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="min-w-0">
            <label
              htmlFor="track-order-id"
              className="block text-xs font-bold text-slate-800 mb-1.5"
            >
              {t('অর্ডার নম্বর', 'Order Number')}
            </label>
            <input
              id="track-order-id"
              type="text"
              value={orderIdInput}
              onChange={(e) => {
                setOrderIdInput(e.target.value);
                if (orderIdError) setOrderIdError('');
              }}
              placeholder={t('যেমন: KB-404400', 'e.g. KB-404400')}
              autoComplete="off"
              className={`w-full min-h-[48px] px-3.5 py-2.5 text-sm font-semibold rounded-xl border bg-slate-50/70 focus:bg-white focus:outline-none transition-colors ${
                orderIdError
                  ? 'border-rose-400 focus:border-rose-500'
                  : 'border-slate-200 focus:border-[#0F766E]'
              }`}
            />
            {orderIdError && (
              <p role="alert" className="mt-1 text-xs font-semibold text-rose-600">
                {orderIdError}
              </p>
            )}
          </div>

          <div className="min-w-0">
            <label
              htmlFor="track-order-phone"
              className="block text-xs font-bold text-slate-800 mb-1.5"
            >
              {t('মোবাইল নম্বর', 'Mobile Number')}
            </label>
            <input
              id="track-order-phone"
              type="tel"
              inputMode="tel"
              value={phoneInput}
              onChange={(e) => {
                setPhoneInput(e.target.value);
                if (phoneError) setPhoneError('');
              }}
              placeholder={t('যেমন: 017XXXXXXXX', 'e.g. 017XXXXXXXX')}
              autoComplete="tel"
              className={`w-full min-h-[48px] px-3.5 py-2.5 text-sm font-semibold rounded-xl border bg-slate-50/70 focus:bg-white focus:outline-none transition-colors ${
                phoneError
                  ? 'border-rose-400 focus:border-rose-500'
                  : 'border-slate-200 focus:border-[#0F766E]'
              }`}
            />
            {phoneError && (
              <p role="alert" className="mt-1 text-xs font-semibold text-rose-600">
                {phoneError}
              </p>
            )}
          </div>
        </div>

        <button
          type="submit"
          disabled={isSearching}
          className="w-full min-h-[48px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] active:bg-[#0B554F] disabled:opacity-60 text-white text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          {isSearching ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t('খোঁজা হচ্ছে...', 'Searching...')}</span>
            </>
          ) : (
            <>
              <Search className="w-4 h-4" />
              <span>{buttonLabelOverride?.trim() || t('ট্র্যাক করুন', 'Track Now')}</span>
            </>
          )}
        </button>
      </form>

      {helpTextOverride?.trim() && (
        <p data-testid="track-form-help-text" className="mt-3 text-xs text-slate-600 leading-relaxed">
          {helpTextOverride.trim()}
        </p>
      )}

      {/* Last Tracked Order Quick Chip */}
      {lastTracked && (!searchedOrder || searchedOrder.id !== lastTracked.id) && (
        <div className="mt-3.5 pt-3.5 border-t border-slate-100 flex items-center justify-center sm:justify-start">
          <button
            type="button"
            onClick={handleQuickLastTracked}
            disabled={isSearching}
            className="min-h-[38px] max-w-full px-3.5 py-1.5 rounded-xl bg-[#FFF9EC] hover:bg-amber-50 border border-[#EAE0C8] text-xs font-bold text-[#0F766E] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-[#F2A007] shrink-0" />
            <span className="truncate">{t('শেষ ট্র্যাক করা অর্ডার:', 'Last Tracked Order:')} #{lastTracked.id}</span>
          </button>
        </div>
      )}
    </section>
  );

  const renderResultBlock = () => (
    <>

        {/* 2. NOT FOUND CARD */}
        {notFound && !isSearching && (
          <section className="bg-white rounded-2xl border border-[#EAE0C8] shadow-sm p-5 sm:p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#FFF9EC] border border-[#EAE0C8] text-[#F2A007] mx-auto flex items-center justify-center">
              <Package className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {t('এই তথ্য দিয়ে কোনো অর্ডার পাওয়া যায়নি', 'No order found with these details')}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                {t(
                  'অর্ডার নম্বর এবং অর্ডার করার সময় দেওয়া মোবাইল নম্বরটি আবার যাচাই করে চেষ্টা করুন।',
                  'Please double-check your Order ID and the mobile number used during checkout.'
                )}
              </p>
            </div>

            {(whatsappHref || realPhoneTel) && (
              <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
                {whatsappHref && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>{t('WhatsApp-এ যোগাযোগ', 'Contact on WhatsApp')}</span>
                  </a>
                )}
                {realPhoneTel && (
                  <a
                    href={`tel:${realPhoneTel}`}
                    className="min-h-[44px] px-4 rounded-xl border border-[#EAE0C8] bg-[#FFF9EC] hover:bg-amber-50 text-slate-800 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <PhoneCall className="w-4 h-4 text-[#0F766E]" />
                    <span>{t('কল করুন', 'Call Us')} ({realPhoneDisplay})</span>
                  </a>
                )}
              </div>
            )}
          </section>
        )}

        {/* 3. RESULT AREA: STEPPER (OR SPECIAL STATE) + SUMMARY CARD */}
        {searchedOrder && progress && !isSearching && (
          <div className="space-y-4">
            {/* 3A. 4-STEP RESPONSIVE STEPPER OR SPECIAL STATE CARD */}
            <section className="bg-white rounded-2xl border border-[#EAE0C8] shadow-sm p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-5 border-b border-slate-100">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="text-sm sm:text-base font-extrabold text-slate-900">
                    {t('অর্ডার', 'Order')} #{searchedOrder.id}
                  </div>
                  {Boolean(searchedOrder.isPreOrder || orderItems.some((i) => i?.isPreOrder)) && (
                    <span
                      data-testid="track-order-preorder-badge"
                      className="inline-flex items-center px-2.5 py-0.5 rounded-lg border border-[#0F766E] text-[#0F766E] bg-white text-xs font-bold"
                    >
                      প্রি অর্ডার
                    </span>
                  )}
                </div>
                {orderDateText && (
                  <div className="text-xs font-semibold text-slate-500">{orderDateText}</div>
                )}
              </div>

              {progress.specialState ? (
                /* Special State Card REPLACES stepper completely */
                <div
                  role="status"
                  className={`rounded-xl border p-4 sm:p-5 flex items-start gap-3.5 ${
                    progress.specialState.kind === 'cancelled'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : progress.specialState.kind === 'delivery_failed'
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-slate-50 border-slate-200 text-slate-800'
                  }`}
                >
                  <span
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      progress.specialState.kind === 'cancelled'
                        ? 'bg-rose-100 text-rose-600'
                        : progress.specialState.kind === 'delivery_failed'
                        ? 'bg-amber-100 text-[#F2A007]'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {progress.specialState.kind === 'cancelled' ? (
                      <XCircle className="w-5 h-5" />
                    ) : progress.specialState.kind === 'delivery_failed' ? (
                      <AlertTriangle className="w-5 h-5" />
                    ) : (
                      <RotateCcw className="w-5 h-5" />
                    )}
                  </span>
                  <div className="min-w-0 pt-1">
                    <p className="text-sm sm:text-base font-extrabold leading-snug">
                      {getSpecialStateMessage(progress.specialState.kind, progress.specialState.messageBn)}
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {/* DESKTOP HORIZONTAL STEPPER (sm and up) */}
                  <div className="hidden sm:block" data-testid="stepper-desktop">
                    <ol className="grid grid-cols-4 gap-2 relative">
                      {TRACKING_STEPS_V1.map((step, idx) => {
                        const isDone =
                          progress.isCompleted || idx < progress.currentStepIndex;
                        const isCurrent =
                          !progress.isCompleted && idx === progress.currentStepIndex;
                        const isConnectorFilled =
                          progress.isCompleted || idx < progress.currentStepIndex;
                        const realDate = formatRealBanglaDateTime(
                          progress.stepTimestamps[step.key]
                        );

                        return (
                          <li
                            key={step.key}
                            className="relative flex flex-col items-center text-center"
                          >
                            {/* Connector line to next step */}
                            {idx < TRACKING_STEPS_V1.length - 1 && (
                              <span
                                aria-hidden="true"
                                className={`absolute top-5 left-1/2 w-full h-0.5 transition-colors ${
                                  isConnectorFilled ? 'bg-[#0F766E]' : 'bg-slate-200'
                                }`}
                              />
                            )}

                            {/* Step Circle */}
                            <span
                              className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center text-xs font-extrabold transition-all ${
                                isDone
                                  ? 'bg-[#0F766E] text-white'
                                  : isCurrent
                                  ? 'bg-white border-2 border-[#F2A007] ring-4 ring-[#F2A007]/25 text-[#0F766E]'
                                  : 'bg-slate-100 border border-slate-200 text-slate-400'
                              }`}
                            >
                              {isDone ? (
                                <Check className="w-5 h-5 stroke-[2.5]" />
                              ) : isCurrent ? (
                                <span className="w-3 h-3 rounded-full bg-[#F2A007]" />
                              ) : (
                                <span>{isBn ? toBanglaDigits(idx + 1) : idx + 1}</span>
                              )}
                            </span>

                            {/* Step Name */}
                            <span
                              className={`mt-2.5 text-xs font-bold leading-snug px-1 ${
                                isDone || isCurrent ? 'text-slate-900' : 'text-slate-400'
                              }`}
                            >
                              {getStepLabel(step.key, step.labelBn)}
                            </span>

                            {/* Real Date/Time ONLY when present on order */}
                            {(isDone || isCurrent) && realDate && (
                              <span className="mt-1 text-[11px] font-medium text-slate-500 leading-tight">
                                {realDate}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </div>

                  {/* MOBILE VERTICAL TIMELINE (<sm, cleanly readable at 360px) */}
                  <div className="sm:hidden" data-testid="stepper-mobile">
                    <ol className="space-y-0">
                      {TRACKING_STEPS_V1.map((step, idx) => {
                        const isDone =
                          progress.isCompleted || idx < progress.currentStepIndex;
                        const isCurrent =
                          !progress.isCompleted && idx === progress.currentStepIndex;
                        const isLast = idx === TRACKING_STEPS_V1.length - 1;
                        const isConnectorFilled =
                          progress.isCompleted || idx < progress.currentStepIndex;
                        const realDate = formatRealBanglaDateTime(
                          progress.stepTimestamps[step.key]
                        );

                        return (
                          <li key={step.key} className="relative flex items-start gap-3.5">
                            {/* Left vertical rail + circle */}
                            <div className="flex flex-col items-center shrink-0">
                              <span
                                className={`relative z-10 w-9 h-9 rounded-full flex items-center justify-center text-xs font-extrabold ${
                                  isDone
                                    ? 'bg-[#0F766E] text-white'
                                    : isCurrent
                                    ? 'bg-white border-2 border-[#F2A007] ring-4 ring-[#F2A007]/25 text-[#0F766E]'
                                    : 'bg-slate-100 border border-slate-200 text-slate-400'
                                }`}
                              >
                                {isDone ? (
                                  <Check className="w-4 h-4 stroke-[2.5]" />
                                ) : isCurrent ? (
                                  <span className="w-2.5 h-2.5 rounded-full bg-[#F2A007]" />
                                ) : (
                                  <span>{isBn ? toBanglaDigits(idx + 1) : idx + 1}</span>
                                )}
                              </span>
                              {!isLast && (
                                <span
                                  aria-hidden="true"
                                  className={`w-0.5 h-8 my-0.5 ${
                                    isConnectorFilled ? 'bg-[#0F766E]' : 'bg-slate-200'
                                  }`}
                                />
                              )}
                            </div>

                            {/* Right step text */}
                            <div className={`min-w-0 pt-1.5 ${isLast ? '' : 'pb-4'}`}>
                              <div
                                className={`text-sm font-bold leading-snug ${
                                  isDone || isCurrent ? 'text-slate-900' : 'text-slate-400'
                                }`}
                              >
                                {getStepLabel(step.key, step.labelBn)}
                              </div>
                              {(isDone || isCurrent) && realDate && (
                                <div className="mt-0.5 text-xs font-medium text-slate-500">
                                  {realDate}
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                </>
              )}
            </section>

            {/* 3B. RESULT SUMMARY CARD */}
            <section className="bg-white rounded-2xl border border-[#EAE0C8] shadow-sm p-4 sm:p-6 space-y-5">
              {/* Products */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold text-slate-900">{t('অর্ডার বিবরণ', 'Order Details')}</h2>
                  <span className="px-2.5 py-0.5 rounded-lg bg-[#FFF9EC] border border-[#EAE0C8] text-xs font-bold text-[#0F766E]">
                    {getPaymentBadgeLabel(searchedOrder)}
                  </span>
                </div>

                {orderItems.length > 0 && (
                  <ul className="divide-y divide-slate-100">
                    {orderItems.map((item, idx) => {
                      const variantLabel = formatOrderItemVariantLabel(item);
                      const qty = Number(item.quantity || 1);
                      const lineTotal = Number(item.price || 0) * qty;
                      return (
                        <li
                          key={`${item.productId || item.name}-${idx}`}
                          className="py-3 first:pt-1 last:pb-1 flex items-center gap-3"
                        >
                          <CartItemImage
                            item={item}
                            alt={item.name}
                            sizeClassName="w-14 h-14"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-sm font-bold text-slate-900 leading-snug break-words">
                                {item.name || item.productName}
                              </p>
                              {Boolean(item.isPreOrder) && (
                                <span
                                  data-testid="track-order-item-preorder-badge"
                                  className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#0F766E] text-[#0F766E] bg-white text-[10px] font-bold shrink-0"
                                >
                                  প্রি অর্ডার
                                </span>
                              )}
                            </div>
                            {variantLabel && (
                              <p className="text-xs text-slate-500 mt-0.5">{variantLabel}</p>
                            )}
                            <p className="text-xs font-semibold text-slate-600 mt-0.5">
                              {isBn ? `পরিমাণ: ${toBanglaDigits(qty)}টি` : `Qty: ${qty}`}
                            </p>
                          </div>
                          <div className="text-sm font-extrabold text-slate-900 shrink-0 tabular-nums">
                            ৳{isBn ? toBanglaDigits(lineTotal.toLocaleString('en-US')) : lineTotal.toLocaleString('en-US')}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Totals */}
              <div className="pt-3.5 border-t border-slate-100 space-y-1.5 text-sm">
                {totalQuantity > 0 && (
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>{t('মোট পণ্য', 'Total Items')}</span>
                    <span className="font-bold text-slate-800">
                      {isBn ? `${toBanglaDigits(totalQuantity)}টি` : totalQuantity}
                    </span>
                  </div>
                )}
                {Number(searchedOrder.deliveryCharge || 0) > 0 && (
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>{t('ডেলিভারি চার্জ', 'Delivery Charge')}</span>
                    <span className="font-bold text-slate-800 tabular-nums">
                      ৳{isBn ? toBanglaDigits(Number(searchedOrder.deliveryCharge).toLocaleString('en-US')) : Number(searchedOrder.deliveryCharge).toLocaleString('en-US')}
                    </span>
                  </div>
                )}
                {Number(searchedOrder.discountAmount || 0) > 0 && (
                  <div className="flex items-center justify-between text-xs text-emerald-700">
                    <span>{t('ছাড়', 'Discount')}</span>
                    <span className="font-bold tabular-nums">
                      -৳{isBn ? toBanglaDigits(Number(searchedOrder.discountAmount).toLocaleString('en-US')) : Number(searchedOrder.discountAmount).toLocaleString('en-US')}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-base font-extrabold text-slate-900">
                  <span>{t('মোট মূল্য', 'Total Amount')}</span>
                  <span className="text-[#0F766E] tabular-nums">
                    ৳{isBn ? toBanglaDigits(Number(searchedOrder.totalAmount || 0).toLocaleString('en-US')) : Number(searchedOrder.totalAmount || 0).toLocaleString('en-US')}
                  </span>
                </div>
              </div>

              {/* Delivery Address */}
              {deliveryAddressText && (
                <div className="pt-3.5 border-t border-slate-100 flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                  <div className="min-w-0 text-xs sm:text-sm">
                    <div className="font-bold text-slate-800 mb-0.5">{t('ডেলিভারি ঠিকানা', 'Delivery Address')}</div>
                    <p className="text-slate-600 break-words leading-relaxed">
                      {deliveryAddressText}
                    </p>
                  </div>
                </div>
              )}

              {/* Courier Tracking Number + Copy (ONLY when real tracking data exists) */}
              {courierInfo && (courierInfo.trackingCode || courierInfo.courierName) && (
                <div className="pt-3.5 border-t border-slate-100 space-y-2">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-800">
                    <Truck className="w-4 h-4 text-[#0F766E] shrink-0" />
                    <span>
                      {t('কুরিয়ার ট্র্যাকিং', 'Courier Tracking')}
                      {courierInfo.courierName ? ` (${courierInfo.courierName})` : ''}
                    </span>
                  </div>
                  {courierInfo.trackingCode && (
                    <div className="flex flex-wrap items-center gap-2 bg-[#FFF9EC] border border-[#EAE0C8] rounded-xl px-3 py-2.5">
                      <code className="text-xs sm:text-sm font-mono font-bold text-slate-900 break-all flex-1 min-w-[140px]">
                        {courierInfo.trackingCode}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyTracking(courierInfo.trackingCode)}
                        className="min-h-[36px] px-3 rounded-lg bg-white border border-slate-200 hover:border-[#0F766E] text-xs font-bold text-[#0F766E] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        {copiedTracking ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>{t('কপি হয়েছে', 'Copied')}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>{t('কপি', 'Copy')}</span>
                          </>
                        )}
                      </button>
                      {courierTrackingUrl && (
                        <a
                          href={courierTrackingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[36px] px-3 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                        >
                          <span>{t('ট্র্যাক লিংক', 'Track Link')}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
    </>
  );

  return (
    <div className="min-h-[calc(100vh-72px)] bg-[#FFF9EC] py-6 sm:py-10 px-3.5 sm:px-6 overflow-x-hidden">
      <div className="w-full max-w-[640px] mx-auto space-y-5">
        {trackBlocks.map((block) => {
          if (block.type === 'track_heading') {
            return <React.Fragment key={block.id}>{renderHeadingBlock(block.heading)}</React.Fragment>;
          }
          if (block.type === 'track_form') {
            return <React.Fragment key={block.id}>{renderFormBlock(block.buttonLabel, block.helpText)}</React.Fragment>;
          }
          if (block.type === 'track_result') {
            return <React.Fragment key={block.id}>{renderResultBlock()}</React.Fragment>;
          }
          if (siteSettings) {
            return (
              <StorefrontContentBlock
                key={block.id}
                block={block}
                siteSettings={siteSettings}
                products={products}
                categories={categories}
                wishlist={wishlist}
                onSelectCategory={(cat) => onSelectCategory?.(cat)}
                onNavigate={(view, subtab) => onNavigate?.(view, subtab)}
                onOpenProductDetail={onOpenProductDetail}
                onAddToCart={(p, q, v, img) => onAddToCart?.(p, q, v, img)}
                onBuyNow={(p, q, v, img) => onBuyNow?.(p, q, v, img)}
                onToggleWishlist={(p) => onToggleWishlist?.(p)}
              />
            );
          }
          return null;
        })}
      </div>
    </div>
  );
};
