import React, { useState, useEffect, useRef } from 'react';
import {
  Copy,
  Check,
  PhoneCall,
  Package,
  Banknote,
  ShoppingBag,
  Truck,
  MapPin,
  User,
  Phone,
  Lock,
  CheckCircle,
  AlertCircle,
  FileDown,
} from 'lucide-react';
import { CustomerRecord, Order, SiteSettings, Product, CategoryItem } from '../types';
import { CartItemImage } from './CartItemImage';
import { formatOrderItemVariantLabel } from '../utils/variantSystem';
import { useLanguage } from '../context/LanguageContext';
import { claimGuestAccountViaServer } from '../lib/firebase';
import { resolvePageBlocks, type SuccessButtonDestinationType } from '../utils/storePageBuilder';
import { StorefrontContentBlock } from './StorefrontContentBlock';
import { formatDeduplicatedAddress } from '../utils/catalogueSanitizer';
import { getUnifiedDeliverySettings } from '../utils/deliveryZoneHelper';
import { printPremiumOrderReceipt } from '../utils/premiumPdfTemplate';
import { OrderSuccessCelebrationBurst } from './OrderSuccessCelebrationBurst';

export interface OrderSuccessPageViewProps {
  order: Order | null;
  onTrackOrder: (order: Order) => void;
  onContinueShopping: () => void;
  currentCustomer?: CustomerRecord | null;
  onCustomerClaimed?: (customer: CustomerRecord) => void;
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
}

const ROTATING_MESSAGES_BN = [
  'রিভিউ দিতে ভুলবেন না',
  'অর্ডার ট্র্যাক করুন যেকোনো সময়',
  'সাহায্যে কল করুন: 01887-713212',
  'আবার স্বাগতম KenaX BD-তে',
] as const;

const ROTATING_MESSAGES_EN = [
  "Don't forget to leave a review",
  'Track your order anytime',
  'Need help? Call 01887-713212',
  'Welcome back to KenaX BD',
] as const;

export const OrderSuccessPageView: React.FC<OrderSuccessPageViewProps> = ({
  order,
  onTrackOrder,
  onContinueShopping,
  currentCustomer,
  onCustomerClaimed,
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
}) => {
  const { language, t } = useLanguage();
  const allSuccessBlocks = React.useMemo(
    () => resolvePageBlocks('orderSuccess', siteSettings),
    [siteSettings]
  );
  const successBlocks = React.useMemo(
    () => allSuccessBlocks.filter((b) => b.enabled !== false),
    [allSuccessBlocks]
  );
  const rotatingMsgBlock = allSuccessBlocks.find((b) => b.type === 'success_rotating_messages');
  const showRotatingMessages = rotatingMsgBlock ? rotatingMsgBlock.enabled !== false : true;
  const configuredRotatingMessages = React.useMemo(() => {
    const customLines = Array.isArray(rotatingMsgBlock?.steps)
      ? rotatingMsgBlock.steps.map((s) => String(s || '').trim()).filter(Boolean)
      : [];
    if (customLines.length > 0 && language !== 'en') {
      return customLines;
    }
    return language === 'en' ? [...ROTATING_MESSAGES_EN] : [...ROTATING_MESSAGES_BN];
  }, [rotatingMsgBlock, language]);
  const headlineBlock = allSuccessBlocks.find((b) => b.type === 'success_headline');
  const orderNumberBlock = allSuccessBlocks.find((b) => b.type === 'success_order_number');
  const showHeadlineBlock = headlineBlock ? headlineBlock.enabled !== false : true;
  const showOrderNumberBlock = orderNumberBlock ? orderNumberBlock.enabled !== false : true;
  const customHeadline = headlineBlock?.heading?.trim();
  const customSubline = headlineBlock?.body?.trim();
  const customOrderLabel = orderNumberBlock?.heading?.trim();

  const buttonsBlock = successBlocks.find((b) => b.type === 'success_buttons');
  const primaryBtnText = buttonsBlock?.buttonLabel?.trim() || t('অর্ডার ট্র্যাক করুন', 'Track Order');
  const secondaryBtnText =
    buttonsBlock?.secondaryButtonLabel?.trim() || t('আরও শপিং করুন', 'Continue Shopping');
  const primaryBtnDest: SuccessButtonDestinationType = buttonsBlock?.primaryButtonDest || 'track';
  const secondaryBtnDest: SuccessButtonDestinationType = buttonsBlock?.secondaryButtonDest || 'shop';

  const handleSuccessButtonAction = (
    dest: SuccessButtonDestinationType,
    customUrl?: string
  ) => {
    switch (dest) {
      case 'track':
        if (order) onTrackOrder(order);
        break;
      case 'shop':
        onContinueShopping();
        break;
      case 'home':
        if (onNavigate) onNavigate('home');
        else onContinueShopping();
        break;
      case 'account':
        if (onNavigate) onNavigate('customer-dashboard');
        else if (order) onTrackOrder(order);
        break;
      case 'contact':
        if (onNavigate) onNavigate('contact');
        else onContinueShopping();
        break;
      case 'custom': {
        const cleanUrl = (customUrl || '').trim();
        if (!cleanUrl) {
          onContinueShopping();
        } else if (/^https?:\/\//i.test(cleanUrl) || cleanUrl.startsWith('/')) {
          if (typeof window !== 'undefined') window.location.href = cleanUrl;
        } else if (onNavigate) {
          onNavigate(cleanUrl);
        }
        break;
      }
      default:
        onContinueShopping();
    }
  };
  const successCardRef = useRef<HTMLDivElement | null>(null);
  const checkCircleOriginRef = useRef<HTMLDivElement | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [activeMsgIndex, setActiveMsgIndex] = useState(0);
  const [msgPhase, setMsgPhase] = useState<'in' | 'out'>('in');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimStatus, setClaimStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [claimFeedback, setClaimFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);

    const listener = (e: MediaQueryListEvent) => {
      setPrefersReducedMotion(e.matches);
    };
    if (mq.addEventListener) {
      mq.addEventListener('change', listener);
      return () => mq.removeEventListener('change', listener);
    }
  }, []);

  const activeOrderId = order?.id || null;

  useEffect(() => {
    if (!activeOrderId || !showRotatingMessages || configuredRotatingMessages.length <= 1) return;
    // 0.45s fade/slide in + 2.6s hold = 3.05s, then 0.45s fade/slide out -> next message immediately
    const delayMs = msgPhase === 'in' ? 3050 : 450;
    const timer = window.setTimeout(() => {
      if (msgPhase === 'in') {
        setMsgPhase('out');
      } else {
        setActiveMsgIndex((prev) => (prev + 1) % configuredRotatingMessages.length);
        setMsgPhase('in');
      }
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [activeOrderId, activeMsgIndex, msgPhase, showRotatingMessages, configuredRotatingMessages.length]);

  // Empty state if someone opens /order-success directly with no fresh order in memory
  if (!order) {
    return (
      <div className="min-h-[75vh] bg-[#FFF9EC] flex items-center justify-center px-4 py-12 font-bangla">
        <div className="w-full max-w-[600px] bg-white rounded-2xl border border-[#EDE5D5] shadow-[0_6px_24px_-6px_rgba(15,118,110,0.08)] p-8 sm:p-10 text-center space-y-6">
          <div className="w-16 h-16 rounded-full bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center mx-auto">
            <ShoppingBag className="w-7 h-7" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#1B1B1B]">
            {t('এখানে দেখানোর মতো নতুন অর্ডার নেই', 'No recent order to display here')}
          </h1>
          <div className="pt-2">
            <button
              type="button"
              onClick={onContinueShopping}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-sm transition-colors cursor-pointer"
            >
              <span>{t('আরও শপিং করুন', 'Continue Shopping')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const items = Array.isArray(order.items) ? order.items : [];
  const computedSubtotal =
    typeof order.subtotal === 'number' && order.subtotal > 0
      ? order.subtotal
      : items.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1), 0);
  const deliveryCharge = Number(order.deliveryCharge ?? 0);
  const discount = Number(order.discount ?? 0);
  const totalAmount = Number(
    order.totalAmount ?? Math.max(0, computedSubtotal + deliveryCharge - discount)
  );

  const isCashOnDelivery =
    order.paymentOptionType === 'cod' ||
    (order.paymentMethod || '').toLowerCase().includes('cash on delivery') ||
    (order.paymentMethod || '').toLowerCase() === 'cod' ||
    (typeof order.dueAmount === 'number' && order.dueAmount > 0);

  const codPayableAmount =
    typeof order.dueAmount === 'number' && order.dueAmount > 0 ? order.dueAmount : totalAmount;

  const customerName = (order.deliveryName || order.customerName || '').trim();
  const customerPhone = (
    order.deliveryMobile ||
    order.customerMobile ||
    order.customerPhone ||
    order.phone ||
    order.mobile ||
    ''
  ).trim();
  const customerAddress = formatDeduplicatedAddress([
    order.fullAddress || order.shippingAddress || order.address,
    order.houseRoad,
    order.area,
    order.upazila,
    order.district,
    order.division,
  ]);

  const handleCopyOrderId = async () => {
    try {
      await navigator.clipboard.writeText(order.id);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {}
  };

  const handleCopyFullSummary = async () => {
    const itemLines = items.map((item) => {
      const variantLabel = formatOrderItemVariantLabel(item);
      const unitPrice = Number(item.price || 0);
      const qty = Number(item.quantity || 1);
      return `• ${item.productName}${variantLabel ? ` (${variantLabel})` : ''} — ${qty} × ৳${unitPrice.toLocaleString('en-BD')}`;
    });

    const summaryLines = [
      `অর্ডার আইডি: ${order.id}`,
      ...itemLines,
      `সাবটোটাল: ৳${computedSubtotal.toLocaleString('en-BD')}`,
      `ডেলিভারি চার্জ: ৳${deliveryCharge.toLocaleString('en-BD')}`,
      ...(discount > 0 ? [`ডিসকাউন্ট: -৳${discount.toLocaleString('en-BD')}`] : []),
      `মোট: ৳${totalAmount.toLocaleString('en-BD')}`,
      ...(isCashOnDelivery
        ? [`ডেলিভারির সময় পরিশোধ করতে হবে: ৳${codPayableAmount.toLocaleString('en-BD')}`]
        : []),
      `নাম: ${customerName}`,
      `ফোন: ${customerPhone}`,
      `ঠিকানা: ${customerAddress}`,
    ];

    try {
      await navigator.clipboard.writeText(summaryLines.join('\n'));
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2200);
    } catch {}
  };

  const handleDownloadOrderReceipt = () => {
    printPremiumOrderReceipt({
      order,
      settings: siteSettings,
      products,
      language: language === 'en' ? 'en' : 'bn',
    });
  };

  const rotatingMessages = configuredRotatingMessages;
  const safeMsgIndex = rotatingMessages.length > 0 ? activeMsgIndex % rotatingMessages.length : 0;
  const activeMessage = rotatingMessages[safeMsgIndex] || rotatingMessages[0];

  return (
    <div className="relative min-h-screen bg-[#FFF9EC] text-[#1B1B1B] py-6 sm:py-10 px-4 pb-28 sm:pb-12 font-bangla overflow-hidden">
      <style>{`
        @keyframes kenaxCheckDraw {
          0% {
            stroke-dashoffset: 48;
          }
          100% {
            stroke-dashoffset: 0;
          }
        }
        @keyframes kenaxCirclePop {
          0% {
            transform: scale(0.82);
            opacity: 0;
          }
          60% {
            transform: scale(1.04);
            opacity: 1;
          }
          100% {
            transform: scale(1);
            opacity: 1;
          }
        }
        @keyframes kenaxMsgEnter {
          0% {
            opacity: 0;
            transform: translateY(8px);
          }
          100% {
            opacity: 1;
            transform: translateY(0);
          }
        }
        @keyframes kenaxMsgExit {
          0% {
            opacity: 1;
            transform: translateY(0);
          }
          100% {
            opacity: 0;
            transform: translateY(-8px);
          }
        }
        @keyframes kenaxMsgFadeIn {
          0% {
            opacity: 0;
          }
          100% {
            opacity: 1;
          }
        }
        @keyframes kenaxMsgFadeOut {
          0% {
            opacity: 1;
          }
          100% {
            opacity: 0;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .kenax-rotating-msg-in {
            animation: kenaxMsgFadeIn 0.45s ease forwards !important;
          }
          .kenax-rotating-msg-out {
            animation: kenaxMsgFadeOut 0.45s ease forwards !important;
          }
        }
      `}</style>

      <div className="relative z-10 max-w-[600px] mx-auto space-y-4 sm:space-y-5">
        {/* 1. Top Celebration & Order ID Card */}
        <div
          ref={successCardRef}
          className="relative overflow-hidden bg-white rounded-2xl border border-[#EDE5D5] shadow-[0_6px_24px_-6px_rgba(15,118,110,0.08)] p-6 sm:p-8 text-center"
        >
          {/* Looping luminous firework glitter burst anchored at the check circle centre, strictly behind text */}
          <OrderSuccessCelebrationBurst
            originRef={checkCircleOriginRef}
            containerRef={successCardRef}
            prefersReducedMotion={prefersReducedMotion}
            triggerKey={order.id}
          />

          {/* Deep Teal Circle + Checkmark */}
          <div
            ref={checkCircleOriginRef}
            className="relative z-10 w-24 h-24 mx-auto flex items-center justify-center mb-4"
          >

            <div
              className="w-20 h-20 rounded-full bg-[#0F766E] shadow-[0_8px_20px_-4px_rgba(15,118,110,0.35)] ring-8 ring-[#0F766E]/10 flex items-center justify-center relative z-10"
              style={
                prefersReducedMotion
                  ? undefined
                  : { animation: 'kenaxCirclePop 0.45s cubic-bezier(0.16, 1, 0.3, 1) 1 forwards' }
              }
            >
              <svg
                viewBox="0 0 36 36"
                className="w-10 h-10 text-white"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M9 18.5L15.2 24.5L27.5 12"
                  stroke="currentColor"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={
                    prefersReducedMotion
                      ? undefined
                      : {
                          strokeDasharray: 48,
                          strokeDashoffset: 48,
                          animation: 'kenaxCheckDraw 0.55s ease-out 0.15s 1 forwards',
                        }
                  }
                />
              </svg>
            </div>
          </div>

          {showHeadlineBlock && (
            <>
              <h1
                data-testid="order-success-headline"
                className="relative z-10 text-2xl sm:text-3xl font-extrabold text-[#1B1B1B] tracking-tight"
              >
                {customHeadline || t('অর্ডার সফল হয়েছে!', 'Order Placed Successfully!')}
              </h1>
              <p
                data-testid="order-success-subline"
                className="relative z-10 mt-1.5 text-sm sm:text-base text-[#4B5563]"
              >
                {customSubline ||
                  t('ধন্যবাদ! আপনার অর্ডারটি আমরা পেয়ে গেছি।', 'Thank you! We have received your order.')}
              </p>
            </>
          )}

          {/* Rotating Message Line + Progress Dots (connected to Store Design Order Success config) */}
          {showRotatingMessages && rotatingMessages.length > 0 && (
            <div
              data-testid="order-success-rotating-message"
              className="relative z-10 mt-3.5 flex flex-col items-center"
            >
              <div className="h-6 w-full overflow-hidden flex items-center justify-center">
                <p
                  key={safeMsgIndex}
                  data-testid="order-success-rotating-text"
                  data-no-translate="true"
                  className={`text-[13px] sm:text-sm font-medium text-[#0F172A] text-center whitespace-nowrap truncate leading-6 ${
                    msgPhase === 'in' ? 'kenax-rotating-msg-in' : 'kenax-rotating-msg-out'
                  }`}
                  style={{
                    animation: prefersReducedMotion
                      ? msgPhase === 'in'
                        ? 'kenaxMsgFadeIn 0.45s ease forwards'
                        : 'kenaxMsgFadeOut 0.45s ease forwards'
                      : msgPhase === 'in'
                        ? 'kenaxMsgEnter 0.45s ease forwards'
                        : 'kenaxMsgExit 0.45s ease forwards',
                  }}
                >
                  {activeMessage}
                </p>
              </div>
              <div
                data-testid="order-success-rotating-dots"
                className="mt-2 flex items-center justify-center gap-1.5"
                aria-hidden="true"
              >
                {rotatingMessages.map((_, idx) => (
                  <span
                    key={idx}
                    data-active={idx === safeMsgIndex ? 'true' : 'false'}
                    className={`w-1.5 h-1.5 rounded-full transition-colors duration-300 ${
                      idx === safeMsgIndex ? 'bg-[#0F766E]' : 'bg-slate-300'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Order ID with Copy Button */}
          {showOrderNumberBlock && (
            <div className="relative z-10 mt-5 pt-5 border-t border-[#F1ECE1] flex items-center justify-center gap-3 flex-wrap">
              <div className="text-left sm:text-center">
                <span className="block text-xs text-[#6B7280]">
                  {customOrderLabel || t('অর্ডার আইডি', 'Order ID')}
                </span>
                <span className="font-mono text-xl sm:text-2xl font-extrabold text-[#0F766E] tracking-wide">
                  {order.id}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopyOrderId}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0F766E]/25 bg-[#FFF9EC] hover:bg-[#0F766E]/10 text-[#0F766E] text-xs font-bold transition-colors cursor-pointer"
              >
                {copiedId ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>{t('কপি হয়েছে', 'Copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{t('কপি', 'Copy')}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                data-testid="order-success-download-receipt"
                onClick={handleDownloadOrderReceipt}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>{t('রসিদ ডাউনলোড', 'Download Receipt')}</span>
              </button>
              {Boolean(order.isPreOrder || items.some((i) => i?.isPreOrder)) && (
                <span
                  data-testid="order-success-preorder-badge"
                  className="inline-flex items-center px-2.5 py-1 rounded-lg border border-[#0F766E] text-[#0F766E] bg-white text-xs font-bold"
                >
                  প্রি অর্ডার
                </span>
              )}
            </div>
          )}
        </div>

        {/* Dynamic Order Success Blocks in Owner's Configured Order */}
        {successBlocks.map((block) => {
          if (
            block.type === 'success_headline' ||
            block.type === 'success_rotating_messages' ||
            block.type === 'success_order_number'
          ) {
            return null;
          }

          if (block.type === 'success_payment_summary') {
            const paidAmt = Number(order.paidAmount ?? 0);
            const paymentMethodLabel =
              order.paymentMethod?.trim() ||
              (isCashOnDelivery ? t('ক্যাশ অন ডেলিভারি', 'Cash on Delivery') : 'Online / Mobile Banking');
            return (
              <div
                key={block.id}
                data-testid="order-success-payment-summary"
                className="bg-white rounded-2xl border border-[#EDE5D5] shadow-[0_6px_24px_-6px_rgba(15,118,110,0.06)] p-5 sm:p-6 space-y-2.5"
              >
                <h2 className="text-base sm:text-lg font-bold text-[#1B1B1B] border-b border-[#F1ECE1] pb-2.5">
                  {block.heading?.trim() || t('পেমেন্ট সারসংক্ষেপ', 'Payment Summary')}
                </h2>
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between text-[#4B5563]">
                    <span>{t('পেমেন্ট মাধ্যম', 'Payment Method')}</span>
                    <span className="font-bold text-[#1B1B1B]">{paymentMethodLabel}</span>
                  </div>
                  <div className="flex items-center justify-between text-[#4B5563]">
                    <span>{t('সর্বমোট বিল', 'Total Bill')}</span>
                    <span className="font-mono font-bold text-[#1B1B1B]">
                      ৳{totalAmount.toLocaleString('en-BD')}
                    </span>
                  </div>
                  {paidAmt > 0 && (
                    <div className="flex items-center justify-between text-[#0F766E]">
                      <span>{t('পরিশোধিত', 'Paid')}</span>
                      <span className="font-mono font-bold">
                        ৳{paidAmt.toLocaleString('en-BD')}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1.5 border-t border-[#F1ECE1] font-bold text-[#1B1B1B]">
                    <span>{t('ডেলিভারিতে বাকি', 'Due on Delivery')}</span>
                    <span className="font-mono text-[#0F766E]">
                      ৳{(isCashOnDelivery ? codPayableAmount : 0).toLocaleString('en-BD')}
                    </span>
                  </div>
                </div>
              </div>
            );
          }

          if (block.type === 'success_delivery_eta') {
            const deliveryCfg = getUnifiedDeliverySettings(siteSettings);
            const locText = `${order.division || ''} ${order.district || ''} ${order.area || ''} ${customerAddress}`.toLowerCase();
            const isDhakaCity =
              locText.includes('dhaka') || locText.includes('ঢাকা');
            const defaultEtaText = isDhakaCity
              ? deliveryCfg.insideDhakaTime || t('১–২ কার্যদিবস', '1–2 working days')
              : deliveryCfg.outsideDhakaTime || t('২–৪ কার্যদিবস', '2–4 working days');
            const etaDisplay = block.body?.trim() || defaultEtaText;

            return (
              <div
                key={block.id}
                data-testid="order-success-delivery-eta"
                className="bg-white rounded-2xl border border-[#EDE5D5] shadow-[0_6px_24px_-6px_rgba(15,118,110,0.06)] p-5 sm:p-6 flex items-center gap-3.5"
              >
                <div className="w-10 h-10 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                  <Truck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-[#1B1B1B]">
                    {block.heading?.trim() || t('সম্ভাব্য ডেলিভারি সময়', 'Estimated Delivery Time')}
                  </h2>
                  <p className="text-xs sm:text-sm font-medium text-[#4B5563] mt-0.5">
                    {etaDisplay}
                  </p>
                </div>
              </div>
            );
          }

          if (block.type === 'success_product_info') {
            return (
              <div
                key={block.id}
                className="bg-white rounded-2xl border border-[#EDE5D5] shadow-[0_6px_24px_-6px_rgba(15,118,110,0.06)] p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-[#F1ECE1] pb-3">
                  <h2 className="text-base sm:text-lg font-bold text-[#1B1B1B]">
                    {block.heading?.trim() || t('অর্ডারের বিবরণ', 'Order Summary')}
                  </h2>
                  <button
                    type="button"
                    onClick={handleCopyFullSummary}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F766E] hover:text-[#0D655E] transition-colors cursor-pointer"
                  >
                    {copiedSummary ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('কপি হয়েছে', 'Copied')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{t('বিবরণ কপি করুন', 'Copy Summary')}</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="divide-y divide-[#F3EFE6]">
                  {items.map((item, idx) => {
                    const variantText = formatOrderItemVariantLabel(item);
                    const unitPrice = Number(item.price || 0);
                    const qty = Number(item.quantity || 1);
                    return (
                      <div
                        key={`${item.productId || idx}_${item.variant || idx}`}
                        className="py-3 first:pt-0 last:pb-0 flex items-start gap-3.5"
                      >
                        <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#FFF9EC] border border-[#EDE5D5] shrink-0">
                          <CartItemImage item={item} className="w-full h-full object-cover" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-sm font-bold text-[#1B1B1B] leading-snug break-words">
                              {item.productName}
                            </p>
                            {Boolean(item.isPreOrder) && (
                              <span
                                data-testid="order-success-item-preorder-badge"
                                className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#0F766E] text-[#0F766E] bg-white text-[10px] font-bold shrink-0"
                              >
                                প্রি অর্ডার
                              </span>
                            )}
                          </div>
                          {variantText && (
                            <p className="text-xs text-[#6B7280] mt-0.5">{variantText}</p>
                          )}
                          <p className="text-xs text-[#4B5563] mt-1 font-medium">
                            {t('পরিমাণ:', 'Qty:')} {qty} ×{' '}
                            <span className="font-mono">৳{unitPrice.toLocaleString('en-BD')}</span>
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono text-sm font-bold text-[#1B1B1B]">
                            ৳{(unitPrice * qty).toLocaleString('en-BD')}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-[#F1ECE1] space-y-2 text-sm">
                  <div className="flex items-center justify-between text-[#4B5563]">
                    <span>{t('সাবটোটাল', 'Subtotal')}</span>
                    <span className="font-mono">৳{computedSubtotal.toLocaleString('en-BD')}</span>
                  </div>
                  <div className="flex items-center justify-between text-[#4B5563]">
                    <span>{t('ডেলিভারি চার্জ', 'Delivery Charge')}</span>
                    <span className="font-mono">৳{deliveryCharge.toLocaleString('en-BD')}</span>
                  </div>
                  {discount > 0 && (
                    <div className="flex items-center justify-between text-[#0F766E]">
                      <span>{t('ডিসকাউন্ট', 'Discount')}</span>
                      <span className="font-mono">-৳{discount.toLocaleString('en-BD')}</span>
                    </div>
                  )}
                  <div className="pt-2.5 border-t border-[#EDE5D5] flex items-center justify-between text-base sm:text-lg font-extrabold text-[#1B1B1B]">
                    <span>{t('মোট', 'Total')}</span>
                    <span className="font-mono text-[#0F766E]">
                      ৳{totalAmount.toLocaleString('en-BD')}
                    </span>
                  </div>
                </div>

                {isCashOnDelivery && (
                  <div className="pt-3 border-t border-[#F1ECE1]">
                    <p className="text-sm font-bold text-[#1B1B1B] bg-[#FFF9EC] border border-[#F2A007]/35 rounded-xl px-3.5 py-2.5">
                      {t('ডেলিভারির সময় পরিশোধ করতে হবে:', 'Payable on Delivery:')} ৳
                      {codPayableAmount.toLocaleString('en-BD')}
                    </p>
                  </div>
                )}
              </div>
            );
          }

          if (block.type === 'success_customer_info') {
            return (
              <div
                key={block.id}
                className="bg-white rounded-2xl border border-[#EDE5D5] shadow-[0_6px_24px_-6px_rgba(15,118,110,0.06)] p-5 sm:p-6 space-y-3"
              >
                <h2 className="text-base sm:text-lg font-bold text-[#1B1B1B] border-b border-[#F1ECE1] pb-2.5">
                  {block.heading?.trim() || t('গ্রাহকের তথ্য', 'Customer Details')}
                </h2>
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-start gap-2.5">
                    <User className="w-4 h-4 text-[#0F766E] mt-0.5 shrink-0" />
                    <div>
                      <span className="text-xs text-[#6B7280] block">{t('নাম', 'Name')}</span>
                      <span className="font-bold text-[#1B1B1B]">{customerName}</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <Phone className="w-4 h-4 text-[#0F766E] mt-0.5 shrink-0" />
                    <div>
                      <span className="text-xs text-[#6B7280] block">
                        {t('ফোন নম্বর', 'Phone Number')}
                      </span>
                      <span className="font-mono font-bold text-[#1B1B1B]">{customerPhone}</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-[#0F766E] mt-0.5 shrink-0" />
                    <div>
                      <span className="text-xs text-[#6B7280] block">{t('ঠিকানা', 'Address')}</span>
                      <span className="font-medium text-[#1B1B1B] leading-relaxed">
                        {customerAddress}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          }

          if (block.type === 'success_whats_next') {
            const stepLines =
              Array.isArray(block.steps) && block.steps.length > 0
                ? block.steps
                : [
                    t('১) আমরা কল করে আপনার অর্ডারটি নিশ্চিত করব', '1) We will call you to confirm your order'),
                    t('২) পণ্যটি প্যাক করে কুরিয়ারে পাঠিয়ে দেব', '2) Your items will be packed and handed over to the courier'),
                    t('৩) পণ্য হাতে পেয়ে ডেলিভারি ম্যানকে টাকা পরিশোধ করুন', '3) Pay the delivery rider upon receiving your parcel'),
                  ];
            const icons = [PhoneCall, Package, Banknote];
            return (
              <div
                key={block.id}
                className="bg-white rounded-2xl border border-[#EDE5D5] shadow-[0_6px_24px_-6px_rgba(15,118,110,0.06)] p-5 sm:p-6 space-y-3.5"
              >
                <h2 className="text-base sm:text-lg font-bold text-[#1B1B1B] border-b border-[#F1ECE1] pb-2.5">
                  {block.heading?.trim() || t('এরপর কী হবে', 'What Happens Next')}
                </h2>
                <div className="space-y-3 text-sm text-[#1B1B1B]">
                  {stepLines.map((line, i) => {
                    const StepIcon = icons[i % icons.length];
                    return (
                      <div key={i} className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                          <StepIcon className="w-4 h-4" />
                        </div>
                        <p className="font-medium">{line}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          }

          if (block.type === 'success_buttons') {
            const blkPrimaryDest = block.primaryButtonDest || primaryBtnDest;
            const blkSecondaryDest = block.secondaryButtonDest || secondaryBtnDest;
            return (
              <div key={block.id} className="hidden sm:flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    handleSuccessButtonAction(blkPrimaryDest, block.primaryButtonCustomUrl)
                  }
                  className="flex-1 inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold text-sm transition-colors cursor-pointer shadow-xs"
                >
                  <Truck className="w-4 h-4" />
                  <span>{block.buttonLabel?.trim() || primaryBtnText}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleSuccessButtonAction(blkSecondaryDest, block.secondaryButtonCustomUrl)
                  }
                  className="flex-1 inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-white hover:bg-[#FAF3E3] text-[#1B1B1B] border border-[#D8CEBE] font-bold text-sm transition-colors cursor-pointer"
                >
                  <ShoppingBag className="w-4 h-4 text-[#0F766E]" />
                  <span>{block.secondaryButtonLabel?.trim() || secondaryBtnText}</span>
                </button>
              </div>
            );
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

        {/* Guest Account Activation Card (lets guest claim their account using order mobile) */}
        {!currentCustomer && customerPhone && onCustomerClaimed && (
          <div className="bg-white rounded-2xl border border-[#EDE5D5] shadow-[0_6px_24px_-6px_rgba(15,118,110,0.06)] p-5 sm:p-6 space-y-3">
            <div className="flex items-center gap-2.5 border-b border-[#F1ECE1] pb-2.5">
              <Lock className="w-4 h-4 text-[#0F766E] shrink-0" />
              <h2 className="text-base font-bold text-[#1B1B1B]">
                {t('এক ক্লিকে অ্যাকাউন্ট চালু করুন', 'Activate Your Account in One Step')}
              </h2>
            </div>
            <p className="text-xs text-[#4B5563] leading-relaxed">
              {t(
                `আপনার অর্ডার মোবাইল নম্বর (${customerPhone}) দিয়ে একটি পাসওয়ার্ড সেট করুন — পরবর্তী সব অর্ডার ড্যাশবোর্ডে দেখতে পারবেন।`,
                `Set a password for your order mobile (${customerPhone}) to view and track all your orders in your dashboard.`
              )}
            </p>
            {claimFeedback && (
              <div
                className={`p-3 rounded-xl text-xs flex items-start gap-2 border ${
                  claimStatus === 'success'
                    ? 'bg-[#ECF5F3] border-[#0F766E]/30 text-[#0F766E]'
                    : 'bg-[#FDF5E4] border-[#E9A426]/50 text-[#1B1B1B]'
                }`}
              >
                {claimStatus === 'success' ? (
                  <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#9A6708]" />
                )}
                <span>{claimFeedback}</span>
              </div>
            )}
            {claimStatus !== 'success' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!claimPassword || claimPassword.length < 6) {
                    setClaimStatus('error');
                    setClaimFeedback(t('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'Password must be at least 6 characters.'));
                    return;
                  }
                  setClaimStatus('submitting');
                  setClaimFeedback(null);
                  const res = await claimGuestAccountViaServer({
                    mobile: customerPhone,
                    orderId: order.id,
                    name: customerName,
                    email: order.customerEmail || '',
                    newPassword: claimPassword,
                  });
                  if (res.ok && res.customer) {
                    setClaimStatus('success');
                    setClaimFeedback(t('অ্যাকাউন্ট সফলভাবে চালু হয়েছে!', 'Account activated successfully!'));
                    localStorage.setItem('kenax_current_customer', JSON.stringify(res.customer));
                    onCustomerClaimed(res.customer);
                  } else {
                    setClaimStatus('error');
                    setClaimFeedback(res.message || t('অ্যাকাউন্ট চালু করতে সমস্যা হয়েছে।', 'Could not activate account.'));
                  }
                }}
                className="flex flex-col sm:flex-row gap-2.5"
              >
                <input
                  type="password"
                  required
                  minLength={6}
                  value={claimPassword}
                  onChange={(e) => setClaimPassword(e.target.value)}
                  placeholder={t('নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)', 'New password (min 6 chars)')}
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#EDE5D5] text-sm text-[#1B1B1B] focus:outline-none focus:border-[#0F766E]"
                />
                <button
                  type="submit"
                  disabled={claimStatus === 'submitting'}
                  className="px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                >
                  {claimStatus === 'submitting'
                    ? t('চালু হচ্ছে...', 'Activating...')
                    : t('পাসওয়ার্ড সেট করুন', 'Set Password')}
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Mobile Sticky Bottom Button Bar */}
      {Boolean(buttonsBlock) && (
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-xs border-t border-[#EDE5D5] px-4 py-3 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              handleSuccessButtonAction(primaryBtnDest, buttonsBlock?.primaryButtonCustomUrl)
            }
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-3 px-3 rounded-xl bg-[#0F766E] active:bg-[#0D655E] text-white font-bold text-xs transition-colors cursor-pointer"
          >
            <Truck className="w-4 h-4 shrink-0" />
            <span>{primaryBtnText}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              handleSuccessButtonAction(secondaryBtnDest, buttonsBlock?.secondaryButtonCustomUrl)
            }
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-3 px-3 rounded-xl bg-white active:bg-[#FAF3E3] text-[#1B1B1B] border border-[#D8CEBE] font-bold text-xs transition-colors cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span>{secondaryBtnText}</span>
          </button>
        </div>
      )}
    </div>
  );
};
