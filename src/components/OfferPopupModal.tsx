import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Tag,
  Check,
  ArrowRight,
  Gift,
  Truck,
  Sparkles,
} from 'lucide-react';
import {
  OfferPopupSettings,
  DEFAULT_OFFER_POPUP_SETTINGS,
  OfferSlideItem,
  OfferHighlightType,
  SiteSettings,
} from '../types';
import { getOptimizedImageUrl } from '../utils/imageOptimizer';
import {
  filterActiveStorefrontSlides,
  getNormalizedHighlightType,
  isPopupExcludedView,
  canAutoOpenOfferPopup,
  markOfferPopupShown,
  isPopupSuppressedFor30Days,
  suppressPopupFor30Days,
  getEffectivePopupTrigger,
  buildFreeDeliveryHighlightText,
  toBanglaDigits,
  POPUP_SESSION_CTA_CLICKED_KEY,
} from '../utils/offerPopupHelpers';
import {
  saveOfferPopupSettingsToDB,
  getSynchronouslyResolvedMedia,
  resolveOriginalImageMedia,
} from '../lib/firebase';
import { useHistoryModal } from '../utils/navigationHistory';
import { useLanguage } from '../context/LanguageContext';

export interface OfferPopupSlideCardProps {
  slide: OfferSlideItem;
  slideIndex: number;
  onClose: () => void;
  onDontShowFor30Days?: () => void;
  onCtaClick: () => void;
  forceLayout?: 'responsive' | 'desktop' | 'mobile';
  isPreview?: boolean;
}

/**
 * Shared, pixel-accurate Offer Popup Slide Card used by both:
 * 1) Storefront OfferPopupModal
 * 2) Admin Live Preview (Desktop & Mobile modes)
 */
export const OfferPopupSlideCard: React.FC<OfferPopupSlideCardProps> = ({
  slide,
  slideIndex,
  onClose,
  onDontShowFor30Days,
  onCtaClick,
  forceLayout = 'responsive',
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';
  const [imageError, setImageError] = useState(false);
  const [copiedCoupon, setCopiedCoupon] = useState(false);
  const [timeLeft, setTimeLeft] = useState<{ h: number; m: number; s: number }>({
    h: 4,
    m: 0,
    s: 0,
  });

  const [resolvedImageSrc, setResolvedImageSrc] = useState<string>(() => {
    const raw = (slide.imageUrl || '').trim();
    if (!raw) return '';
    if (raw.startsWith('media://')) {
      return getSynchronouslyResolvedMedia(raw) || '';
    }
    return raw;
  });

  useEffect(() => {
    setImageError(false);
    const raw = (slide.imageUrl || '').trim();
    if (!raw) {
      setResolvedImageSrc('');
      return;
    }
    if (!raw.startsWith('media://')) {
      setResolvedImageSrc(raw);
      return;
    }
    const syncUrl = getSynchronouslyResolvedMedia(raw);
    if (syncUrl) {
      setResolvedImageSrc(syncUrl);
      return;
    }
    let active = true;
    resolveOriginalImageMedia(raw)
      .then((url) => {
        if (active) setResolvedImageSrc(url || '');
      })
      .catch(() => {
        if (active) setResolvedImageSrc('');
      });
    return () => {
      active = false;
    };
  }, [slide.id, slide.imageUrl]);

  // Countdown calculation to slide's OWN endDate (or rolling fallback when no endDate is set)
  useEffect(() => {
    const computeRemaining = () => {
      if (slide.endDate && slide.endDate.trim() !== '') {
        const endMs = Date.parse(slide.endDate);
        if (!Number.isNaN(endMs)) {
          const diffSec = Math.max(0, Math.floor((endMs - Date.now()) / 1000));
          const h = Math.floor(diffSec / 3600);
          const m = Math.floor((diffSec % 3600) / 60);
          const s = diffSec % 60;
          setTimeLeft({ h, m, s });
          return;
        }
      }
      // Rolling fallback when no endDate is configured
      const hoursBase = slide.countdownHours && slide.countdownHours > 0 ? slide.countdownHours : 12;
      const cycleMs = hoursBase * 3600 * 1000;
      const remSec = Math.floor((cycleMs - (Date.now() % cycleMs)) / 1000);
      const h = Math.floor(remSec / 3600);
      const m = Math.floor((remSec % 3600) / 60);
      const s = remSec % 60;
      setTimeLeft({ h, m, s });
    };

    computeRemaining();
    const timer = setInterval(computeRemaining, 1000);
    return () => clearInterval(timer);
  }, [slide.endDate, slide.countdownHours, slide.id]);

  const handleCopyCoupon = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!slide.couponCode) return;
    try {
      navigator.clipboard.writeText(slide.couponCode);
    } catch {}
    setCopiedCoupon(true);
    setTimeout(() => setCopiedCoupon(false), 2500);
  };

  const highlightType = getNormalizedHighlightType(slide);
  const badgeText = isBn
    ? slide.badgeText || slide.badgeTextEn || ''
    : slide.badgeTextEn || slide.badgeText || '';
  const titleText = isBn
    ? slide.title || slide.titleEn || ''
    : slide.titleEn || slide.title || '';
  const subtitleText = isBn
    ? slide.subtitle || slide.subtitleEn || ''
    : slide.subtitleEn || slide.subtitle || '';
  const buttonText = isBn
    ? slide.buttonText || slide.buttonTextEn || 'অফারটি দেখুন'
    : slide.buttonTextEn || slide.buttonText || 'View Offer';

  // Free delivery line: strictly ONLY entered শর্তের এক লাইন / সর্বনিম্ন অর্ডার (never invented default condition)
  const freeDeliveryLine = useMemo(
    () => buildFreeDeliveryHighlightText(slide, isBn),
    [slide.freeDeliveryMinOrder, slide.freeDeliveryTerms, isBn]
  );

  const isDesktopSplit = forceLayout === 'desktop';
  const isMobileStack = forceLayout === 'mobile';

  const containerFlexClass = isDesktopSplit
    ? 'flex-row min-h-[380px]'
    : isMobileStack
      ? 'flex-col max-h-[82dvh]'
      : 'flex-col max-h-[86dvh] md:max-h-none md:flex-row md:min-h-[410px]';

  const imagePaneClass = isDesktopSplit
    ? 'w-[45%] min-h-[380px]'
    : isMobileStack
      ? 'w-full h-36'
      : 'w-full h-36 sm:h-48 md:w-[45%] md:h-auto md:min-h-[410px]';

  const contentPaneClass = isDesktopSplit
    ? 'w-[55%] p-6 sm:p-7'
    : isMobileStack
      ? 'w-full p-4 flex-1 min-h-0'
      : 'w-full flex-1 min-h-0 p-4 sm:p-6 md:w-[55%] md:p-8';

  return (
    <div
      className={`relative w-full bg-[#FFF9EC] dark:bg-slate-900 rounded-[20px] shadow-[0_24px_64px_-12px_rgba(15,23,42,0.35)] border border-amber-200/70 dark:border-slate-800 overflow-hidden flex ${containerFlexClass} group/popup select-none`}
    >
      {/* Top-Right Close Button (44px x 44px tap target) */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label={t('বন্ধ করুন', 'Close')}
        title={t('বন্ধ করুন', 'Close')}
        className="absolute top-3 right-3 z-30 w-11 h-11 rounded-full bg-white/90 hover:bg-white dark:bg-slate-800/90 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 shadow-md border border-slate-200/80 dark:border-slate-700 flex items-center justify-center transition-all cursor-pointer active:scale-95"
      >
        <X className="w-5 h-5" />
      </button>

      {/* LEFT / TOP: Clean Image Zone (45% on desktop, compact fixed height on mobile so content & CTA fit) */}
      <div
        onClick={onCtaClick}
        className={`relative shrink-0 overflow-hidden cursor-pointer ${imagePaneClass}`}
      >
        {resolvedImageSrc && !imageError ? (
          <img
            key={slide.id || slideIndex}
            src={getOptimizedImageUrl(resolvedImageSrc, 800)}
            alt={titleText || t('স্পেশাল অফার', 'Special Offer')}
            draggable={false}
            onError={() => setImageError(true)}
            className="w-full h-full object-cover object-center transition-transform duration-500 group-hover/popup:scale-[1.03]"
          />
        ) : (
          /* Deep Teal gradient fallback — never a broken-image icon */
          <div className="w-full h-full bg-gradient-to-br from-[#0F766E] via-teal-800 to-slate-900 flex flex-col items-center justify-center p-5 text-center">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white/10 backdrop-blur-xs border border-white/20 flex items-center justify-center mb-2.5 shadow-inner">
              <Gift className="w-6 h-6 sm:w-7 sm:h-7 text-[#F2A007]" />
            </div>
            <span className="text-xs font-bold tracking-wider uppercase text-teal-100/90">
              {t('KenaX স্পেশাল অফার', 'KenaX Special Offer')}
            </span>
          </div>
        )}
        {/* Subtle bottom scrim on mobile so top edge looks crisp */}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/25 via-transparent to-transparent pointer-events-none" />
      </div>

      {/* RIGHT / BOTTOM: Content Zone — scrollable middle content + pinned CTA footer so mobile CTA is NEVER cut off */}
      <div className={`flex flex-col justify-between bg-[#FFF9EC] dark:bg-slate-900 ${contentPaneClass}`}>
        <div className="space-y-3 pr-7 sm:pr-8 overflow-y-auto min-h-0 flex-1">
          {/* (a) One small badge chip in Marigold (#F2A007) */}
          {badgeText && (
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-[#F2A007] text-slate-950 shadow-2xs tracking-wide">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-[230px]">
                  {badgeText.replace(/^[🔥⚡🚚🎁\s]+/, '')}
                </span>
              </span>
            </div>
          )}

          {/* (b) ONE headline, large and bold, max 2 lines */}
          <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white leading-snug line-clamp-2">
            {titleText}
          </h3>

          {/* (c) ONE supporting line, max 2 lines */}
          {subtitleText && (
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
              {subtitleText}
            </p>
          )}

          {/* (d) The slide's ONE highlight element */}
          {highlightType === 'coupon' && slide.couponCode && (
            <div className="pt-1">
              <div className="p-3 sm:p-3.5 rounded-xl bg-white dark:bg-slate-800/90 border-2 border-dashed border-[#F2A007] flex items-center justify-between gap-3 shadow-2xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    <Tag className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
                    <span>{t('কুপন কোড', 'Coupon Code')}</span>
                    {(slide.couponDiscountText || slide.couponDiscountTextEn) && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 text-[10px] font-extrabold">
                        {isBn
                          ? slide.couponDiscountText || slide.couponDiscountTextEn
                          : slide.couponDiscountTextEn || slide.couponDiscountText}
                      </span>
                    )}
                  </div>
                  <p className="text-base sm:text-lg font-black font-mono tracking-wider text-slate-900 dark:text-white mt-0.5 truncate">
                    {slide.couponCode}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleCopyCoupon}
                  className="px-3.5 py-2 rounded-lg bg-[#0F766E]/10 hover:bg-[#0F766E]/20 dark:bg-teal-950/80 text-[#0F766E] dark:text-teal-300 text-xs font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 active:scale-95"
                >
                  {copiedCoupon ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-700 dark:text-emerald-300">
                        {t('কপি হয়েছে', 'Copied')}
                      </span>
                    </>
                  ) : (
                    <span>{t('কপি করুন', 'Copy')}</span>
                  )}
                </button>
              </div>
            </div>
          )}

          {highlightType === 'countdown' && (
            <div className="pt-1">
              <div className="inline-flex items-center gap-2 p-2.5 sm:p-3 rounded-xl bg-white dark:bg-slate-800/90 border border-amber-200/80 dark:border-slate-700 shadow-2xs">
                <div className="px-2.5 py-1.5 rounded-lg bg-[#0F766E] text-white text-center min-w-[52px]">
                  <span className="text-sm sm:text-base font-black font-mono block leading-none">
                    {isBn
                      ? toBanglaDigits(String(timeLeft.h).padStart(2, '0'))
                      : String(timeLeft.h).padStart(2, '0')}
                  </span>
                  <span className="text-[10px] font-semibold text-teal-100 block mt-1">
                    {t('ঘণ্টা', 'Hours')}
                  </span>
                </div>
                <span className="text-base font-black text-[#0F766E] dark:text-teal-400">:</span>
                <div className="px-2.5 py-1.5 rounded-lg bg-[#0F766E] text-white text-center min-w-[52px]">
                  <span className="text-sm sm:text-base font-black font-mono block leading-none">
                    {isBn
                      ? toBanglaDigits(String(timeLeft.m).padStart(2, '0'))
                      : String(timeLeft.m).padStart(2, '0')}
                  </span>
                  <span className="text-[10px] font-semibold text-teal-100 block mt-1">
                    {t('মিনিট', 'Mins')}
                  </span>
                </div>
                <span className="text-base font-black text-[#0F766E] dark:text-teal-400">:</span>
                <div className="px-2.5 py-1.5 rounded-lg bg-[#F2A007] text-slate-950 text-center min-w-[52px]">
                  <span className="text-sm sm:text-base font-black font-mono block leading-none">
                    {isBn
                      ? toBanglaDigits(String(timeLeft.s).padStart(2, '0'))
                      : String(timeLeft.s).padStart(2, '0')}
                  </span>
                  <span className="text-[10px] font-bold text-slate-900 block mt-1">
                    {t('সেকেন্ড', 'Secs')}
                  </span>
                </div>
              </div>
            </div>
          )}

          {highlightType === 'free_delivery' && (
            <div className="pt-1">
              <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 flex items-center gap-2.5 text-emerald-900 dark:text-emerald-200">
                <Truck className="w-4 h-4 text-[#0F766E] dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-bold leading-snug line-clamp-2">
                  {freeDeliveryLine}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* (e) Primary CTA Button (Deep Teal #0F766E) — ALWAYS visible on both desktop and mobile + quiet text links */}
        <div
          className={
            isMobileStack
              ? 'shrink-0 pt-3 mt-2.5 border-t border-amber-200/50 dark:border-slate-800 space-y-2.5'
              : isDesktopSplit
                ? 'shrink-0 pt-5 mt-2 space-y-3'
                : 'shrink-0 pt-3 mt-2.5 border-t border-amber-200/50 dark:border-slate-800 md:border-t-0 md:pt-5 md:mt-2 space-y-2.5 md:space-y-3'
          }
        >
          <button
            type="button"
            data-testid="offer-popup-cta-button"
            onClick={onCtaClick}
            className="flex w-full py-3 sm:py-3.5 px-5 sm:px-6 rounded-xl bg-[#0F766E] hover:bg-[#0d655e] text-white font-extrabold text-sm sm:text-base shadow-md shadow-teal-900/15 items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.99] group/cta"
          >
            <span className="truncate">{buttonText.replace(/^[🛍️⚡📦\s]+/, '')}</span>
            <ArrowRight className="w-4 h-4 shrink-0 group-hover/cta:translate-x-1 transition-transform" />
          </button>

          {/* Quiet text links: "পরে দেখবো" and P4 "আর দেখাবেন না" */}
          <div className="flex items-center justify-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer font-medium"
            >
              {t('পরে দেখবো', 'Maybe Later')}
            </button>
            {onDontShowFor30Days && (
              <>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDontShowFor30Days();
                  }}
                  className="hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer font-medium"
                >
                  {t('আর দেখাবেন না', "Don't Show Again")}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export interface OfferPopupModalProps {
  popupSettings?: OfferPopupSettings;
  siteSettings?: SiteSettings;
  currentView?: string;
  currentProductId?: string;
  isCartOpen?: boolean;
  isCheckoutOpen?: boolean;
  onNavigate: (view: string, target?: string) => void;
  onSelectCategory?: (category: string) => void;
  onSelectProduct?: (productId: string) => void;
  onAutoApplyCoupon?: (couponCode: string) => void;
  onUpdatePopupSettings?: (updated: OfferPopupSettings) => void;
  isPreview?: boolean;
}

export const OfferPopupModal: React.FC<OfferPopupModalProps> = ({
  popupSettings,
  siteSettings,
  currentView = 'home',
  currentProductId,
  isCartOpen = false,
  isCheckoutOpen = false,
  onNavigate,
  onSelectCategory,
  onSelectProduct,
  onAutoApplyCoupon,
  onUpdatePopupSettings,
  isPreview = false,
}) => {
  const { t } = useLanguage();
  const config: OfferPopupSettings = useMemo(
    () => ({
      ...DEFAULT_OFFER_POPUP_SETTINGS,
      ...(popupSettings || siteSettings?.offerPopup || {}),
    }),
    [popupSettings, siteSettings?.offerPopup]
  );

  // All stored slides (fallback to legacy single slide only if slides array is absent)
  const rawSlides: OfferSlideItem[] = useMemo(() => {
    if (config.slides && config.slides.length > 0) {
      return config.slides;
    }
    return [
      {
        id: 'legacy_default_slide',
        enabled: true,
        badgeText: config.badgeText || DEFAULT_OFFER_POPUP_SETTINGS.badgeText,
        badgeTextEn: config.badgeTextEn || DEFAULT_OFFER_POPUP_SETTINGS.badgeTextEn,
        title: config.title || DEFAULT_OFFER_POPUP_SETTINGS.title || '',
        titleEn: config.titleEn || DEFAULT_OFFER_POPUP_SETTINGS.titleEn,
        subtitle: config.subtitle || DEFAULT_OFFER_POPUP_SETTINGS.subtitle || '',
        subtitleEn: config.subtitleEn || DEFAULT_OFFER_POPUP_SETTINGS.subtitleEn,
        imageUrl: config.imageUrl || DEFAULT_OFFER_POPUP_SETTINGS.imageUrl,
        highlightType: (config.couponCode ? 'coupon' : 'none') as OfferHighlightType,
        couponCode: config.couponCode || 'OFFER50',
        couponDiscountText: config.couponDiscountText || '৫০% পর্যন্ত ছাড়',
        couponDiscountTextEn: config.couponDiscountTextEn || 'Up to 50% OFF',
        buttonText: config.buttonText || DEFAULT_OFFER_POPUP_SETTINGS.buttonText || 'অফারটি দেখুন',
        buttonTextEn: config.buttonTextEn || DEFAULT_OFFER_POPUP_SETTINGS.buttonTextEn,
        actionType: (config.actionType as any) || 'shop',
        actionTarget: config.actionTarget || '',
      },
    ];
  }, [config]);

  const excludedView = useMemo(
    () => !isPreview && isPopupExcludedView(currentView, isCartOpen, isCheckoutOpen),
    [isPreview, currentView, isCartOpen, isCheckoutOpen]
  );

  // Filter active slides matching schedule AND P3 page targeting
  const activeSlides: OfferSlideItem[] = useMemo(() => {
    if (isPreview) {
      return rawSlides.filter((s) => s.enabled !== false);
    }
    return filterActiveStorefrontSlides(rawSlides, currentView, currentProductId, Date.now());
  }, [rawSlides, isPreview, currentView, currentProductId]);

  const [isOpen, setIsOpen] = useState(false);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isDocumentHidden, setIsDocumentHidden] = useState(false);

  // P6 Floating "অফার" Button state
  const [hasClosedPopupThisVisit, setHasClosedPopupThisVisit] = useState(false);
  const [hasClickedCtaThisSession, setHasClickedCtaThisSession] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(POPUP_SESSION_CTA_CLICKED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [isSuppressed30d, setIsSuppressed30d] = useState<boolean>(() =>
    isPopupSuppressedFor30Days()
  );

  // Touch swipe & desktop mouse drag tracking
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const mouseDragStartXRef = useRef<number | null>(null);
  const mouseDragStartYRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  // Track viewed slide IDs in this open session so we count 1 view per slide display honestly
  const viewedSlideIdsRef = useRef<Set<string>>(new Set());

  // Close popup immediately if visitor enters Cart or Checkout
  useEffect(() => {
    if (excludedView && isOpen) {
      setIsOpen(false);
    }
  }, [excludedView, isOpen]);

  useHistoryModal(!isPreview && isOpen && !excludedView, () => {
    setIsOpen(false);
    setHasClosedPopupThisVisit(true);
    markOfferPopupShown();
  }, 'offer-popup-modal');

  // Keep currentSlideIndex within bounds
  useEffect(() => {
    if (currentSlideIndex >= activeSlides.length && activeSlides.length > 0) {
      setCurrentSlideIndex(0);
    }
  }, [activeSlides.length, currentSlideIndex]);

  // Pause rotation while browser tab is hidden
  useEffect(() => {
    const onVisChange = () => {
      setIsDocumentHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  // P5: Honest View & Click Counter persistence helper
  const incrementSlideMetric = useCallback(
    (slideId: string, field: 'viewsCount' | 'clicksCount') => {
      if (isPreview || !slideId) return;
      const updatedSlides = rawSlides.map((s) => {
        if (s.id !== slideId) return s;
        const currentVal = Number(s[field] || 0);
        return {
          ...s,
          [field]: currentVal + 1,
        };
      });
      const updatedSettings: OfferPopupSettings = {
        ...config,
        slides: updatedSlides,
      };
      if (onUpdatePopupSettings) {
        onUpdatePopupSettings(updatedSettings);
      }
      saveOfferPopupSettingsToDB(updatedSettings).catch(() => {});
    },
    [isPreview, rawSlides, config, onUpdatePopupSettings]
  );

  // Record a view when popup is open and a slide is shown
  const currentSlide: OfferSlideItem | undefined =
    activeSlides[currentSlideIndex] || activeSlides[0];

  useEffect(() => {
    if (!isOpen || isPreview || excludedView || !currentSlide?.id) return;
    if (!viewedSlideIdsRef.current.has(currentSlide.id)) {
      viewedSlideIdsRef.current.add(currentSlide.id);
      incrementSlideMetric(currentSlide.id, 'viewsCount');
    }
  }, [isOpen, isPreview, excludedView, currentSlide?.id, incrementSlideMetric]);

  // Trigger Logic (Part 1 §3 & Addendum P2: 'delay' | 'scroll_50' | 'exit_intent')
  useEffect(() => {
    if (isPreview) {
      setIsOpen(true);
      return;
    }

    if (!config.enabled || activeSlides.length === 0 || excludedView) {
      setIsOpen(false);
      return;
    }

    if (!canAutoOpenOfferPopup(config)) {
      return;
    }

    let triggered = false;
    let minDelayPassed = false;

    const triggerPopupOpen = () => {
      if (triggered) return;
      if (isPopupExcludedView(currentView, isCartOpen, isCheckoutOpen)) return;
      triggered = true;
      markOfferPopupShown();
      viewedSlideIdsRef.current.clear();
      setCurrentSlideIndex(0);
      setIsOpen(true);
    };

    const delayMs = Math.max(500, (Number(config.delaySeconds) || 2.5) * 1000);
    const triggerMode = getEffectivePopupTrigger(config);

    const delayTimer = window.setTimeout(() => {
      minDelayPassed = true;
      if (triggerMode === 'delay') {
        triggerPopupOpen();
      }
    }, delayMs);

    const handleScroll = () => {
      if (!minDelayPassed || triggered) return;
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      const docHeight =
        document.documentElement.scrollHeight - document.documentElement.clientHeight;
      if (docHeight > 0 && scrollTop / docHeight >= 0.5) {
        triggerPopupOpen();
      }
    };

    let lastScrollY = window.scrollY;
    const handleExitIntentScroll = () => {
      if (!minDelayPassed || triggered) return;
      const currentY = window.scrollY;
      // Rapid scroll-up on mobile as exit intent
      if (lastScrollY - currentY > 120 && currentY < 300) {
        triggerPopupOpen();
      }
      lastScrollY = currentY;
    };

    const handleMouseLeave = (e: MouseEvent) => {
      if (!minDelayPassed || triggered) return;
      if (e.clientY <= 0) {
        triggerPopupOpen();
      }
    };

    if (triggerMode === 'scroll_50') {
      window.addEventListener('scroll', handleScroll, { passive: true });
    } else if (triggerMode === 'exit_intent') {
      document.addEventListener('mouseleave', handleMouseLeave);
      window.addEventListener('scroll', handleExitIntentScroll, { passive: true });
    }

    return () => {
      clearTimeout(delayTimer);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('scroll', handleExitIntentScroll);
      document.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, [
    config,
    isPreview,
    activeSlides.length,
    excludedView,
    currentView,
    isCartOpen,
    isCheckoutOpen,
  ]);

  // Escape key closes popup
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isPreview]);

  // Auto-rotation (pauses on hover, active touch, or hidden tab; resets timer cleanly after manual swipe/drag)
  useEffect(() => {
    if (!isOpen || activeSlides.length <= 1 || isPaused || isDocumentHidden) return;
    const intervalSec = Math.max(2, Number(config.autoSlideInterval) || 4.5);
    const slideTimer = window.setInterval(() => {
      setCurrentSlideIndex((prev) => (prev + 1) % activeSlides.length);
    }, intervalSec * 1000);

    return () => clearInterval(slideTimer);
  }, [isOpen, activeSlides.length, isPaused, isDocumentHidden, config.autoSlideInterval, currentSlideIndex]);

  const handleClose = () => {
    setIsOpen(false);
    if (!isPreview) {
      markOfferPopupShown();
      setHasClosedPopupThisVisit(true);
    }
  };

  // P4: "আর দেখাবেন না" — 30-day suppression
  const handleDontShowFor30Days = () => {
    suppressPopupFor30Days();
    setIsSuppressed30d(true);
    setHasClosedPopupThisVisit(false);
    setIsOpen(false);
  };

  const handlePrevSlide = () => {
    setCurrentSlideIndex((prev) => (prev === 0 ? activeSlides.length - 1 : prev - 1));
  };

  const handleNextSlide = () => {
    setCurrentSlideIndex((prev) => (prev + 1) % activeSlides.length);
  };

  const finishMouseDrag = (endX: number, endY: number) => {
    if (mouseDragStartXRef.current === null || mouseDragStartYRef.current === null) return;
    const deltaX = endX - mouseDragStartXRef.current;
    const deltaY = endY - mouseDragStartYRef.current;
    mouseDragStartXRef.current = null;
    mouseDragStartYRef.current = null;

    if (activeSlides.length > 1 && Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY)) {
      suppressNextClickRef.current = true;
      if (deltaX < 0) {
        handleNextSlide();
      } else {
        handlePrevSlide();
      }
    }
  };

  const handleCtaClick = () => {
    if (!currentSlide) return;

    // P5: Record honest CTA click
    incrementSlideMetric(currentSlide.id, 'clicksCount');

    // P6: Hide floating offer button for the rest of the session after a CTA click
    setHasClickedCtaThisSession(true);
    try {
      sessionStorage.setItem(POPUP_SESSION_CTA_CLICKED_KEY, 'true');
    } catch {}

    // P1: Coupon Auto-Apply when slide's highlight is a coupon
    const highlightType = getNormalizedHighlightType(currentSlide);
    if (highlightType === 'coupon' && currentSlide.couponCode) {
      const code = currentSlide.couponCode.trim().toUpperCase();
      try {
        sessionStorage.setItem('kenax_pending_coupon_code', code);
      } catch {}
      if (onAutoApplyCoupon) {
        onAutoApplyCoupon(code);
      }
    }

    setIsOpen(false);
    if (!isPreview) {
      markOfferPopupShown();
    }

    const action = currentSlide.actionType || 'shop';
    const target = currentSlide.actionTarget || '';

    if (action === 'shop' || action === 'flash_sale') {
      onNavigate('shop');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'category' && target) {
      if (onSelectCategory) {
        onSelectCategory(target);
      } else {
        onNavigate('shop');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'product' && target) {
      if (onSelectProduct) {
        onSelectProduct(target);
      } else {
        onNavigate('product');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'whatsapp') {
      // P7: WhatsApp CTA using store's WhatsApp number from siteSettings
      const storeWhatsApp =
        siteSettings?.whatsappNumber ||
        siteSettings?.phone ||
        target ||
        currentSlide.hotlineNumber ||
        '';
      const cleanNum = storeWhatsApp.replace(/[^0-9]/g, '');
      const prefilledText = encodeURIComponent(
        currentSlide.title || 'স্পেশাল অফার সম্পর্কে জানতে চাই'
      );
      if (cleanNum) {
        window.open(
          `https://wa.me/${cleanNum}?text=${prefilledText}`,
          '_blank',
          'noopener,noreferrer'
        );
      }
    } else if (action === 'custom_url' && target) {
      if (target.startsWith('http://') || target.startsWith('https://')) {
        window.open(target, '_blank', 'noopener,noreferrer');
      } else {
        onNavigate(target.replace(/^\//, '') || 'shop');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else {
      onNavigate('shop');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Reopen popup via P6 Floating Offer Button
  const handleReopenFromFloatingButton = () => {
    viewedSlideIdsRef.current.clear();
    setCurrentSlideIndex(0);
    setIsPaused(false);
    setIsOpen(true);
  };

  const showFloatingButton =
    !isPreview &&
    config.enabled &&
    !isOpen &&
    !excludedView &&
    !isSuppressed30d &&
    !hasClickedCtaThisSession &&
    hasClosedPopupThisVisit &&
    activeSlides.length > 0;

  return (
    <>
      <AnimatePresence>
        {isOpen && currentSlide && !excludedView && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label={t('স্পেশাল অফার', 'Special Offer')}
          >
            {/* Softly dimmed, slightly blurred backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              onClick={handleClose}
              className="fixed inset-0 bg-slate-950/65 backdrop-blur-[3px] cursor-pointer"
            />

            {/* Centred Modal Card — max 92vw / 88vh, smooth 250ms fade + gentle scale-up */}
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              onMouseEnter={() => setIsPaused(true)}
              onMouseLeave={(e) => {
                finishMouseDrag(e.clientX, e.clientY);
                suppressNextClickRef.current = false;
                setIsPaused(false);
              }}
              onMouseDown={(e) => {
                suppressNextClickRef.current = false;
                if (e.button !== 0 || activeSlides.length <= 1) return;
                if ((e.target as HTMLElement | null)?.closest('button')) return;
                mouseDragStartXRef.current = e.clientX;
                mouseDragStartYRef.current = e.clientY;
              }}
              onMouseMove={(e) => {
                if (mouseDragStartXRef.current === null) return;
                if (Math.abs(e.clientX - mouseDragStartXRef.current) > 10) {
                  suppressNextClickRef.current = true;
                }
              }}
              onMouseUp={(e) => {
                finishMouseDrag(e.clientX, e.clientY);
              }}
              onClickCapture={(e) => {
                if (suppressNextClickRef.current) {
                  suppressNextClickRef.current = false;
                  e.stopPropagation();
                  e.preventDefault();
                }
              }}
              onTouchStart={(e) => {
                setIsPaused(true);
                touchStartXRef.current = e.touches[0]?.clientX ?? null;
                touchStartYRef.current = e.touches[0]?.clientY ?? null;
              }}
              onTouchEnd={(e) => {
                setIsPaused(false);
                if (
                  touchStartXRef.current === null ||
                  touchStartYRef.current === null ||
                  activeSlides.length <= 1
                ) {
                  touchStartXRef.current = null;
                  touchStartYRef.current = null;
                  return;
                }
                const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
                const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
                const deltaX = endX - touchStartXRef.current;
                const deltaY = endY - touchStartYRef.current;
                if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY)) {
                  if (deltaX < 0) {
                    handleNextSlide();
                  } else {
                    handlePrevSlide();
                  }
                }
                touchStartXRef.current = null;
                touchStartYRef.current = null;
              }}
              onTouchCancel={() => {
                setIsPaused(false);
                touchStartXRef.current = null;
                touchStartYRef.current = null;
              }}
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 w-full max-w-[92vw] md:max-w-3xl max-h-[88dvh] overflow-hidden my-auto rounded-[20px]"
            >
              <OfferPopupSlideCard
                slide={currentSlide}
                slideIndex={currentSlideIndex}
                onClose={handleClose}
                onDontShowFor30Days={handleDontShowFor30Days}
                onCtaClick={handleCtaClick}
                forceLayout="responsive"
                isPreview={isPreview}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* P6 — Floating "অফার" / "Offers" Button in bottom-left free corner after visitor closes popup */}
      <AnimatePresence>
        {showFloatingButton && (
          <motion.button
            type="button"
            initial={{ opacity: 0, scale: 0.85, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.85, y: 12 }}
            transition={{ duration: 0.2 }}
            onClick={handleReopenFromFloatingButton}
            className="fixed bottom-20 left-4 sm:bottom-6 sm:left-6 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#F2A007] hover:bg-[#d98e06] text-slate-950 font-extrabold text-xs sm:text-sm shadow-lg shadow-amber-900/20 border border-amber-300/80 cursor-pointer active:scale-95 transition-all"
            aria-label={t('অফার দেখুন', 'View Offers')}
            title={t('স্পেশাল অফার দেখুন', 'View Special Offers')}
          >
            <Gift className="w-4 h-4 text-slate-950 shrink-0" />
            <span>{t('অফার', 'Offers')}</span>
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
};
