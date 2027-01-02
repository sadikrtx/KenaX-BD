import React, { useState, useEffect, useMemo } from 'react';
import { ArrowRight, Check, Copy, Tag } from 'lucide-react';
import type {
  Coupon,
  FlashSaleBannerSettings,
  MidPromoTextPosition,
} from '../types';
import { resolveOriginalImageMedia } from '../lib/mediaResolverClient';
import {
  computeCountdownParts,
  evaluateMidPromoStatus,
  matchesMidPromoDevice,
  normalizeMidPromoBanner,
  resolveActiveBannerCoupon,
  resolveMobileOverlayPlacement,
  resolveTextOnlyColors,
  toBanglaDigits,
} from '../utils/midPromoBannerEngine';

export interface MidPromoBannerViewProps {
  settings?: Partial<FlashSaleBannerSettings> | null;
  coupons?: Coupon[];
  isBn?: boolean;
  /**
   * 'responsive' = live storefront behavior (adapts to actual window viewport + CSS visibility).
   * 'desktop' | 'mobile' = forced preview viewport inside the Admin Live Preview.
   */
  viewportMode?: 'responsive' | 'desktop' | 'mobile';
  /**
   * When true (Admin Live Preview), renders even if status is off/scheduled/expired so the owner
   * can still design the banner while seeing the status clearly.
   */
  isPreview?: boolean;
  onActivateDestination?: (
    type: NonNullable<FlashSaleBannerSettings['destinationType']>,
    value: string
  ) => void;
  onCopyCoupon?: (code: string) => void;
}

function getPositionClasses(pos: MidPromoTextPosition): string {
  switch (pos) {
    case 'top-left':
      return 'items-start justify-start';
    case 'top-center':
      return 'items-start justify-center';
    case 'top-right':
      return 'items-start justify-end';
    case 'center-left':
      return 'items-center justify-start';
    case 'center-center':
      return 'items-center justify-center';
    case 'center-right':
      return 'items-center justify-end';
    case 'bottom-left':
      return 'items-end justify-start';
    case 'bottom-center':
      return 'items-end justify-center';
    case 'bottom-right':
      return 'items-end justify-end';
    default:
      return 'items-center justify-start';
  }
}

function getTextAlignClass(align: 'left' | 'center' | 'right'): string {
  if (align === 'center') return 'text-center items-center';
  if (align === 'right') return 'text-right items-end';
  return 'text-left items-start';
}

function padTwo(n: number, isBn: boolean): string {
  const s = String(Math.max(0, Math.floor(n))).padStart(2, '0');
  return isBn ? toBanglaDigits(s) : s;
}

const BrandedTealPlaceholder: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    data-testid="mid-promo-teal-placeholder"
    className={`w-full h-full bg-[#0E6B5C] relative overflow-hidden flex items-center justify-center ${className}`}
    aria-hidden="true"
  >
    <div
      className="absolute inset-0 opacity-15"
      style={{
        backgroundImage:
          'radial-gradient(circle at 22% 28%, #F2A007 0%, transparent 45%), radial-gradient(circle at 82% 76%, #FFF9EC 0%, transparent 50%)',
      }}
    />
    <div className="relative flex flex-col items-center gap-1.5 text-white/75 select-none">
      <div className="w-10 h-10 rounded-xl border border-white/25 bg-white/10 flex items-center justify-center">
        <Tag className="w-5 h-5 text-[#F2A007]" />
      </div>
      <span className="text-xs font-bold tracking-wider uppercase text-white/80">KenaX BD</span>
    </div>
  </div>
);

export const MidPromoBannerView: React.FC<MidPromoBannerViewProps> = ({
  settings,
  coupons = [],
  isBn = true,
  viewportMode = 'responsive',
  isPreview = false,
  onActivateDestination,
  onCopyCoupon,
}) => {
  const banner = useMemo(() => normalizeMidPromoBanner(settings), [settings]);

  // Live clock for schedule expiry and 1-second honest countdown ticking
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const needsLiveTick = Boolean(
    (banner.countdownEnabled && banner.countdownEndAt) ||
      banner.scheduleStartAt ||
      banner.scheduleEndAt
  );

  useEffect(() => {
    if (!needsLiveTick) return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [needsLiveTick]);

  // Track responsive viewport width for storefront mobile focal-point fallback & portrait mobile image
  const [isNarrowScreen, setIsNarrowScreen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768;
  });

  useEffect(() => {
    if (viewportMode !== 'responsive' || typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsNarrowScreen(mq.matches);
    update();
    if (mq.addEventListener) {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, [viewportMode]);

  const effectiveMobile =
    viewportMode === 'mobile' || (viewportMode === 'responsive' && isNarrowScreen);

  // Resolve media:// or URL image sources
  const rawDesktopImg = banner.image.trim();
  const rawMobileImg = banner.mobileImage.trim();
  const desiredRawImg = effectiveMobile && rawMobileImg ? rawMobileImg : rawDesktopImg;

  const [resolvedImg, setResolvedImg] = useState<string>(desiredRawImg);
  const [imgBroken, setImgBroken] = useState<boolean>(false);

  useEffect(() => {
    let mounted = true;
    setImgBroken(false);
    if (!desiredRawImg) {
      setResolvedImg('');
      return;
    }
    if (desiredRawImg.startsWith('media://')) {
      resolveOriginalImageMedia(desiredRawImg)
        .then((url) => {
          if (mounted) {
            setResolvedImg(url || '');
            if (!url) setImgBroken(true);
          }
        })
        .catch(() => {
          if (mounted) {
            setResolvedImg('');
            setImgBroken(true);
          }
        });
    } else {
      setResolvedImg(desiredRawImg);
    }
    return () => {
      mounted = false;
    };
  }, [desiredRawImg]);

  const [copiedCoupon, setCopiedCoupon] = useState(false);

  // Runtime status & schedule check
  const statusInfo = useMemo(() => evaluateMidPromoStatus(banner, nowMs), [banner, nowMs]);

  // Countdown parts (honest, never resets)
  const countdown = useMemo(
    () => computeCountdownParts(banner.countdownEnabled, banner.countdownEndAt, nowMs),
    [banner.countdownEnabled, banner.countdownEndAt, nowMs]
  );

  // Active coupon verification (expired/inactive coupons NEVER render)
  const couponInfo = useMemo(
    () => resolveActiveBannerCoupon(banner.couponCode, coupons, new Date(nowMs)),
    [banner.couponCode, coupons, nowMs]
  );

  // On live storefront: if OFF, scheduled in future, or expired -> disappear completely (no blank space!)
  if (!isPreview && !statusInfo.shouldRenderOnStorefront) {
    return null;
  }

  // Device target check
  if (viewportMode === 'responsive') {
    // Also guard at JS level AND CSS level so zero empty section wrapper stays in DOM if hidden
    if (banner.deviceTarget === 'desktop' && isNarrowScreen) {
      return null;
    }
    if (banner.deviceTarget === 'mobile' && !isNarrowScreen) {
      return null;
    }
  } else {
    // Preview mode: if device target excludes the currently previewed device, show honest hidden notice
    const matchesPreview = matchesMidPromoDevice(
      banner.deviceTarget,
      viewportMode === 'mobile' ? 'mobile' : 'desktop'
    );
    if (!matchesPreview) {
      return (
        <div
          data-testid="mid-promo-preview-device-hidden"
          className="rounded-xl border border-dashed border-slate-300 bg-[#FFF9EC] px-5 py-10 text-center text-xs font-semibold text-slate-600"
        >
          {viewportMode === 'mobile'
            ? 'শুধু ডেস্কটপে দেখানোর জন্য সেট করা — মোবাইলে এই ব্যানার দেখাবে না'
            : 'শুধু মোবাইলে দেখানোর জন্য সেট করা — ডেস্কটপে এই ব্যানার দেখাবে না'}
        </div>
      );
    }
  }

  const responsiveVisibilityClass =
    viewportMode === 'responsive'
      ? banner.deviceTarget === 'desktop'
        ? 'hidden md:block'
        : banner.deviceTarget === 'mobile'
        ? 'block md:hidden'
        : 'block'
      : 'block';

  const hasDestination =
    banner.destinationType !== 'none' &&
    (banner.destinationType === 'home' ||
      banner.destinationType === 'shop' ||
      Boolean(banner.destinationValue.trim()));

  const handleDestinationTrigger = () => {
    if (!hasDestination || isPreview) return;
    if (onActivateDestination) {
      onActivateDestination(banner.destinationType, banner.destinationValue);
    }
  };

  const handleCopyCouponClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!couponInfo.isActive || !couponInfo.coupon) return;
    const code = couponInfo.coupon.code;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCoupon(true);
    onCopyCoupon?.(code);
    window.setTimeout(() => setCopiedCoupon(false), 2000);
  };

  const objectPositionStyle =
    effectiveMobile && rawMobileImg
      ? '50% 50%'
      : `${banner.focalPoint.x}% ${banner.focalPoint.y}%`;

  const renderImageElement = (altText: string) => {
    if (!resolvedImg || imgBroken) {
      return <BrandedTealPlaceholder />;
    }
    return (
      <img
        src={resolvedImg}
        alt={altText || 'KenaX BD'}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgBroken(true)}
        style={{ objectPosition: objectPositionStyle }}
        className="w-full h-full object-cover block"
      />
    );
  };

  const renderCountdownRow = (surface: 'dark' | 'light') => {
    if (!countdown.active) return null;
    const boxCls =
      surface === 'dark'
        ? 'bg-black/35 border-white/25 text-white'
        : 'bg-white border-[#EDE7DD] text-[#1B1B1B]';
    const labelCls = surface === 'dark' ? 'text-white/80' : 'text-[#5C5A57]';

    const items = [
      { value: padTwo(countdown.days, isBn), label: isBn ? 'দিন' : 'Days' },
      { value: padTwo(countdown.hours, isBn), label: isBn ? 'ঘণ্টা' : 'Hrs' },
      { value: padTwo(countdown.minutes, isBn), label: isBn ? 'মিনিট' : 'Min' },
      { value: padTwo(countdown.seconds, isBn), label: isBn ? 'সেকেন্ড' : 'Sec' },
    ];

    return (
      <div
        data-testid="mid-promo-countdown"
        className="flex flex-wrap items-center gap-2 pt-1"
        aria-label={isBn ? 'অফারের বাকি সময়' : 'Offer countdown'}
      >
        {items.map((unit) => (
          <div
            key={unit.label}
            className={`min-w-[48px] sm:min-w-[54px] px-2 py-1.5 rounded-lg border text-center ${boxCls}`}
          >
            <div className="text-sm sm:text-base font-bold leading-none tabular-nums">
              {unit.value}
            </div>
            <div className={`text-[10px] font-medium mt-0.5 leading-none ${labelCls}`}>
              {unit.label}
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderCouponChip = (surface: 'dark' | 'light') => {
    if (!couponInfo.isActive || !couponInfo.coupon) return null;
    const code = couponInfo.coupon.code;
    const chipCls =
      surface === 'dark'
        ? 'bg-white/15 hover:bg-white/25 border-white/35 text-white'
        : 'bg-[#FFF9EC] hover:bg-[#FDF1D6] border-[#F2A007]/60 text-[#1B1B1B]';

    return (
      <button
        type="button"
        data-testid="mid-promo-coupon-chip"
        onClick={handleCopyCouponClick}
        className={`inline-flex items-center gap-2 min-h-[38px] px-3 py-1.5 rounded-lg border border-dashed text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${chipCls}`}
      >
        <span className="font-mono tracking-wider">{code}</span>
        <span className="inline-flex items-center gap-1 opacity-90">
          {copiedCoupon ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>{isBn ? 'কপি' : 'Copy'}</span>
            </>
          )}
        </span>
      </button>
    );
  };

  const renderTextBlock = (
    surface: 'dark' | 'light',
    align: 'left' | 'center' | 'right',
    customTextColor?: string,
    customMutedColor?: string
  ) => {
    const titleColor = customTextColor || (surface === 'dark' ? '#FFFFFF' : '#1B1B1B');
    const lineColor = customMutedColor || (surface === 'dark' ? '#F1F5F9' : '#5C5A57');
    const badgeTrim = banner.badge.trim();
    const discountTrim = banner.discountTag.trim();
    const titleTrim = banner.title.trim();
    const lineTrim = banner.subtitle.trim();
    const btnTrim = banner.buttonText.trim();

    const alignCls = getTextAlignClass(align);
    const flexJustify =
      align === 'center' ? 'justify-center' : align === 'right' ? 'justify-end' : 'justify-start';

    const buttonSurfaceCls =
      surface === 'dark'
        ? 'bg-[#F2A007] hover:bg-[#D98F06] text-[#1B1B1B]'
        : 'bg-[#0E6B5C] hover:bg-[#0B564A] text-white';

    return (
      <div className={`flex flex-col gap-2.5 max-w-xl ${alignCls}`}>
        {(badgeTrim || discountTrim) && (
          <div className={`flex flex-wrap items-center gap-2 ${flexJustify}`}>
            {badgeTrim && (
              <span
                data-testid="mid-promo-badge"
                className={`inline-block px-2.5 py-1 rounded-md text-xs font-bold leading-none ${
                  surface === 'dark'
                    ? 'bg-white/20 text-white border border-white/25'
                    : 'bg-[#0E6B5C]/10 text-[#0E6B5C] border border-[#0E6B5C]/25'
                }`}
              >
                {badgeTrim}
              </span>
            )}
            {discountTrim && (
              <span
                data-testid="mid-promo-discount-tag"
                className="inline-block px-2.5 py-1 rounded-md text-xs font-bold leading-none bg-[#F2A007] text-[#1B1B1B]"
              >
                {discountTrim}
              </span>
            )}
          </div>
        )}

        {titleTrim && (
          <h2
            data-testid="mid-promo-title"
            style={{ color: titleColor }}
            className={`sf-serif font-bold leading-tight text-balance line-clamp-2 ${
              effectiveMobile ? 'text-xl' : 'text-2xl sm:text-3xl lg:text-[34px]'
            }`}
          >
            {titleTrim}
          </h2>
        )}

        {lineTrim && (
          <p
            data-testid="mid-promo-line"
            style={{ color: lineColor }}
            className={`${effectiveMobile ? 'text-xs' : 'text-sm sm:text-base'} leading-relaxed line-clamp-2`}
          >
            {lineTrim}
          </p>
        )}

        {renderCountdownRow(surface)}

        {(btnTrim || (couponInfo.isActive && couponInfo.coupon)) && (
          <div className={`flex flex-wrap items-center gap-2.5 pt-1.5 ${flexJustify}`}>
            {btnTrim &&
              (hasDestination ? (
                <button
                  type="button"
                  data-testid="mid-promo-cta-button"
                  onClick={handleDestinationTrigger}
                  className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-5 sm:px-6 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap ${buttonSurfaceCls}`}
                >
                  <span>{btnTrim}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              ) : (
                <span
                  data-testid="mid-promo-cta-button"
                  className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-5 sm:px-6 py-2.5 rounded-xl font-bold text-xs sm:text-sm whitespace-nowrap ${buttonSurfaceCls}`}
                >
                  <span>{btnTrim}</span>
                </span>
              ))}
            {renderCouponChip(surface)}
          </div>
        )}
      </div>
    );
  };

  // LAYOUT (ঘ): শুধু ছবি — entire banner is one image and one click destination, zero text fields
  const renderImageOnlyLayout = () => {
    const heightCls = effectiveMobile
      ? 'h-[340px]'
      : 'h-[300px] sm:h-[330px] lg:h-[350px]';

    const inner = (
      <div className={`relative w-full ${heightCls} overflow-hidden bg-[#0E6B5C]`}>
        {renderImageElement(banner.title || banner.destinationLabel || 'KenaX BD Promo')}
      </div>
    );

    if (hasDestination && !isPreview) {
      return (
        <button
          type="button"
          data-testid="mid-promo-image-only-link"
          onClick={handleDestinationTrigger}
          aria-label={banner.destinationLabel || banner.title || 'প্রোমো ব্যানার'}
          className="block w-full text-left rounded-xl overflow-hidden border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
        >
          {inner}
        </button>
      );
    }

    return (
      <div
        data-testid="mid-promo-image-only"
        className="w-full rounded-xl overflow-hidden border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)]"
      >
        {inner}
      </div>
    );
  };

  // LAYOUT (গ): শুধু লেখা — clean colour band, no image
  const renderTextOnlyLayout = () => {
    const colors = resolveTextOnlyColors(
      banner.customBgColor ? 'custom' : banner.bgPreset,
      banner.customBgColor,
      banner.textColorPreset
    );
    const surface: 'dark' | 'light' = banner.textColorPreset === 'dark' ? 'light' : 'dark';
    const align = banner.textAlign || 'center';
    const resolvedTextHex = banner.customTextColor || colors.textHex;
    const resolvedMutedHex = banner.customTextColor || colors.mutedTextHex;

    return (
      <div
        data-testid="mid-promo-text-only"
        style={{ backgroundColor: banner.customBgColor || colors.bgHex }}
        className={`w-full rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] ${
          effectiveMobile ? 'px-5 py-7' : 'px-8 py-10 sm:px-12 sm:py-12'
        } flex ${
          align === 'center'
            ? 'justify-center'
            : align === 'right'
            ? 'justify-end'
            : 'justify-start'
        }`}
      >
        {renderTextBlock(surface, align, resolvedTextHex, resolvedMutedHex)}
      </div>
    );
  };

  // LAYOUT (খ): পাশে ছবি — image on one side, text panel (Warm Ivory / Deep Teal) on the other; stacks image-over-panel on mobile
  const renderImageBesideLayout = () => {
    const isDeepTeal = banner.panelTheme === 'deep_teal';
    const surface: 'dark' | 'light' = isDeepTeal ? 'dark' : 'light';
    const panelBgCls = banner.customBgColor
      ? ''
      : isDeepTeal
      ? 'bg-[#0E6B5C]'
      : 'bg-[#FFF9EC]';
    const imageOnLeft = banner.panelSide === 'image_left';

    const imageCol = (
      <div
        className={
          effectiveMobile
            ? 'w-full h-[210px] shrink-0 overflow-hidden bg-[#0E6B5C]'
            : 'lg:col-span-5 h-[260px] lg:h-[340px] overflow-hidden bg-[#0E6B5C]'
        }
      >
        {renderImageElement(banner.title)}
      </div>
    );

    const textCol = (
      <div
        style={banner.customBgColor ? { backgroundColor: banner.customBgColor } : undefined}
        className={`${panelBgCls} ${
          effectiveMobile
            ? 'p-5'
            : 'lg:col-span-7 p-6 sm:p-8 lg:p-10 flex items-center'
        }`}
      >
        {renderTextBlock(
          surface,
          'left',
          banner.customTextColor || undefined,
          banner.customTextColor || undefined
        )}
      </div>
    );

    if (effectiveMobile) {
      return (
        <div
          data-testid="mid-promo-image-beside"
          className="rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] overflow-hidden flex flex-col"
        >
          {imageCol}
          {textCol}
        </div>
      );
    }

    return (
      <div
        data-testid="mid-promo-image-beside"
        className="rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
      >
        {imageOnLeft ? (
          <>
            {imageCol}
            {textCol}
          </>
        ) : (
          <>
            {textCol}
            {imageCol}
          </>
        )}
      </div>
    );
  };

  // LAYOUT (ক): ছবির উপর লেখা — full-width image + live overlay + 3x3 placement + mobile fallback to নিচ-মাঝ
  const renderTextOverImageLayout = () => {
    const mobilePlacement = effectiveMobile
      ? resolveMobileOverlayPlacement(banner.textPosition, banner.focalPoint)
      : { effectivePosition: banner.textPosition, fellBackToBottomCenter: false };

    const effectivePos = mobilePlacement.effectivePosition;
    const effectiveAlign: 'left' | 'center' | 'right' =
      effectiveMobile && mobilePlacement.fellBackToBottomCenter ? 'center' : banner.textAlign;

    const heightCls = effectiveMobile
      ? 'h-[360px]'
      : 'h-[300px] sm:h-[330px] lg:h-[360px]';

    const alpha = Math.max(0, Math.min(1, banner.overlayOpacity / 100));
    const strongStop = Math.max(alpha, 0.56);
    const midStop = Math.max(alpha * 0.72, 0.34);
    const lightStop = Math.max(alpha * 0.38, 0.16);
    const gradientDirection = effectivePos.includes('right')
      ? '270deg'
      : effectivePos.includes('left')
      ? '90deg'
      : effectivePos.startsWith('top')
      ? '180deg'
      : '0deg';
    const scrimGradient = `linear-gradient(${gradientDirection}, rgba(15, 23, 42, ${strongStop}) 0%, rgba(15, 23, 42, ${midStop}) 54%, rgba(15, 23, 42, ${lightStop}) 100%)`;

    return (
      <div
        data-testid="mid-promo-text-over-image"
        data-effective-position={effectivePos}
        data-mobile-fallback={mobilePlacement.fellBackToBottomCenter ? 'true' : 'false'}
        style={banner.customBgColor ? { backgroundColor: banner.customBgColor } : undefined}
        className={`relative w-full ${heightCls} rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] overflow-hidden bg-[#0E6B5C]`}
      >
        {/* Background Image */}
        <div className="absolute inset-0">{renderImageElement(banner.title)}</div>

        {/* Live Overlay Scrim (directional readability gradient) */}
        <div
          data-testid="mid-promo-overlay"
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundColor: `rgba(15, 23, 42, ${Math.max(alpha * 0.4, 0.18)})`,
            backgroundImage: scrimGradient,
          }}
        />

        {/* Positioned Foreground Text Block */}
        <div
          className={`relative z-10 w-full h-full flex ${getPositionClasses(effectivePos)} ${
            effectiveMobile ? 'p-5' : 'p-6 sm:p-9 lg:p-11'
          }`}
        >
          {renderTextBlock(
            'dark',
            effectiveAlign,
            banner.customTextColor || '#FFFFFF',
            banner.customTextColor || '#F8FAFC'
          )}
        </div>
      </div>
    );
  };

  const content =
    banner.layout === 'image_only'
      ? renderImageOnlyLayout()
      : banner.layout === 'text_only'
      ? renderTextOnlyLayout()
      : banner.layout === 'text_over_image'
      ? renderTextOverImageLayout()
      : renderImageBesideLayout();

  if (isPreview) {
    return (
      <div className="w-full" data-testid="mid-promo-preview-canvas">
        {content}
      </div>
    );
  }

  return (
    <section
      data-testid="storefront-mid-promo-banner"
      data-layout={banner.layout}
      className={`max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 ${responsiveVisibilityClass}`}
    >
      {content}
    </section>
  );
};
