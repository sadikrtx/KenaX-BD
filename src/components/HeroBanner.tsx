import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  ShieldCheck,
  Sparkles,
  Truck,
  Wallet,
} from 'lucide-react';
import {
  CategoryItem,
  HeroBannerItem,
  HeroFeatureTag,
  HeroSideBannerSettings,
  HeroTextPosition,
  Product,
} from '../types';
import {
  filterActiveHeroSlides,
  getSlideBadgeText,
  getSlideButtonDestination,
  getSlideButtonText,
  getSlideOneLineText,
  inferHeroSlideType,
  resolveMobileTextPosition,
} from '../utils/heroAndNavHelpers';
import {
  hasValidOwnerHeroImage,
  sanitizeOwnerHeroBanners,
} from '../utils/catalogueSanitizer';

export interface HeroSlideFrameProps {
  slide: HeroBannerItem;
  previewMode?: 'desktop' | 'mobile' | 'responsive';
  isFirstSlide?: boolean;
  interactiveFocalPicker?: boolean;
  showSafeZoneGuide?: boolean;
  hasBottomDotsOverlay?: boolean;
  onPickFocalPoint?: (focalPoint: { x: number; y: number }) => void;
  onCtaClick?: (destination: string, slide: HeroBannerItem) => void;
}

function getGridPlacementClasses(position: HeroTextPosition): string {
  switch (position) {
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

function getTextAlignClasses(align: 'left' | 'center' | 'right' | undefined): {
  containerAlign: string;
  badgeAlign: string;
} {
  if (align === 'center') {
    return {
      containerAlign: 'text-center items-center',
      badgeAlign: 'mx-auto',
    };
  }
  if (align === 'right') {
    return {
      containerAlign: 'text-right items-end',
      badgeAlign: 'ml-auto',
    };
  }
  return {
    containerAlign: 'text-left items-start',
    badgeAlign: '',
  };
}

/**
 * Shared pixel-faithful Hero Slide renderer used by BOTH the live storefront slider (`HeroBanner`)
 * and the Admin Live Preview (`AdminHeroSlidesManager`).
 */
export const HeroSlideFrame: React.FC<HeroSlideFrameProps> = ({
  slide,
  previewMode = 'responsive',
  isFirstSlide = false,
  interactiveFocalPicker = false,
  showSafeZoneGuide = false,
  hasBottomDotsOverlay = false,
  onPickFocalPoint,
  onCtaClick,
}) => {
  const [desktopImgFailed, setDesktopImgFailed] = useState(false);
  const [mobileImgFailed, setMobileImgFailed] = useState(false);
  const isDraggingFocalRef = useRef(false);

  useEffect(() => {
    setDesktopImgFailed(false);
    setMobileImgFailed(false);
  }, [slide.image, slide.mobileImage]);

  const slideType = inferHeroSlideType(slide);
  const rawFocal = slide.focalPoint || { x: 50, y: 50 };
  const focalPoint = {
    x: Number.isFinite(rawFocal.x) ? Math.max(0, Math.min(100, rawFocal.x)) : 50,
    y: Number.isFinite(rawFocal.y) ? Math.max(0, Math.min(100, rawFocal.y)) : 50,
  };
  const objectPositionStyle = `${focalPoint.x}% ${focalPoint.y}%`;

  const desktopTextPos: HeroTextPosition = slide.textPosition || 'center-left';
  const mobileResolved = resolveMobileTextPosition(desktopTextPos, focalPoint);
  const mobileTextPos = mobileResolved.position;

  const badgeText = getSlideBadgeText(slide).trim();
  const headline = (slide.title || '').trim();
  const oneLine = getSlideOneLineText(slide).trim();
  const buttonText = getSlideButtonText(slide).trim();
  const buttonDestination = getSlideButtonDestination(slide);
  const explicitSlideLink = (slide.buttonLink || slide.buttons?.[0]?.link || '').trim();
  const hasAnyOverlayText = Boolean(badgeText || headline || oneLine || buttonText);

  const overlayOpacity =
    typeof slide.overlayOpacity === 'number'
      ? Math.max(0, Math.min(100, slide.overlayOpacity))
      : 45;

  // U1: Text colour per slide ('light' = সাদা, 'dark' = গাঢ়)
  const textColorMode: 'light' | 'dark' =
    slide.textColorMode ||
    (slideType === 'text_beside_image'
      ? slide.panelColor === '#0E6B5C' || slide.panelColor === '#1B1B1B'
        ? 'light'
        : 'dark'
      : 'light');

  const isLightText = textColorMode === 'light';

  // U2: Button style per slide ('filled' = ভরা, 'outline' = আউটলাইন, 'link' = সাধারণ লিংক)
  const buttonStyle = slide.buttonStyle || 'filled';

  // U4: Ken Burns effect (disabled on image_only if non-centered focal point would be cropped)
  const allowKenBurns =
    Boolean(slide.kenBurns) &&
    !(
      slideType === 'image_only' &&
      (Math.abs(focalPoint.x - 50) > 25 || Math.abs(focalPoint.y - 50) > 25)
    );

  const pickFocalFromClientXY = (clientX: number, clientY: number, el: HTMLElement) => {
    if (!interactiveFocalPicker || !onPickFocalPoint) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
    const y = Math.max(0, Math.min(100, Math.round(((clientY - rect.top) / rect.height) * 100)));
    onPickFocalPoint({ x, y });
  };

  const handleFocalPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactiveFocalPicker || !onPickFocalPoint) return;
    e.stopPropagation();
    isDraggingFocalRef.current = true;
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore in synthetic environments
      }
    }
    pickFocalFromClientXY(e.clientX, e.clientY, e.currentTarget);
  };

  const handleFocalPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactiveFocalPicker || !isDraggingFocalRef.current) return;
    e.stopPropagation();
    pickFocalFromClientXY(e.clientX, e.clientY, e.currentTarget);
  };

  const handleFocalPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingFocalRef.current) return;
    isDraggingFocalRef.current = false;
    if (typeof e.currentTarget.releasePointerCapture === 'function') {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  };

  const handleImageClickForFocal = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!interactiveFocalPicker || !onPickFocalPoint) return;
    e.stopPropagation();
    pickFocalFromClientXY(e.clientX, e.clientY, e.currentTarget);
  };

  const handleCtaTrigger = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (interactiveFocalPicker) return;
    if (onCtaClick) {
      onCtaClick(buttonDestination, slide);
    }
  };

  const desktopSrc = (slide.image || '').trim();
  const mobileSrc = (slide.mobileImage || slide.image || '').trim();
  const desktopZoom = Math.max(1, Math.min(1.8, Number(slide.cropZoom) || 1));
  const mobileZoom = Math.max(1, Math.min(1.8, Number(slide.mobileCropZoom) || 1));
  const computedAlt =
    (slide.altText || '').trim() ||
    (slideType === 'image_only' ? 'KenaX BD Hero Banner' : headline || 'KenaX BD Hero Slide');

  const renderMediaLayer = (forMobileSlot: boolean) => {
    const src = forMobileSlot ? mobileSrc : desktopSrc;
    const failed = forMobileSlot ? mobileImgFailed : desktopImgFailed;
    const zoom = forMobileSlot ? mobileZoom : desktopZoom;

    if (!src || failed) {
      // §5 Fallback: Branded Deep Teal (#0E6B5C) placeholder — never a broken image icon or layout jump
      return (
        <div
          className="w-full h-full bg-[#0E6B5C] flex flex-col items-center justify-center text-white/90 select-none p-6"
          onClick={handleImageClickForFocal}
        >
          <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center mb-2.5">
            <Sparkles className="w-6 h-6 text-[#E9A426]" />
          </div>
          <span className="text-xs font-medium tracking-wider uppercase text-white/80">
            KenaX BD
          </span>
        </div>
      );
    }

    return (
      <img
        src={src}
        alt={computedAlt}
        width={forMobileSlot ? 720 : 1600}
        height={forMobileSlot ? 900 : 700}
        decoding={isFirstSlide ? 'sync' : 'async'}
        loading={isFirstSlide ? 'eager' : 'lazy'}
        fetchPriority={isFirstSlide ? 'high' : 'auto'}
        draggable={false}
        onError={() => {
          if (forMobileSlot) setMobileImgFailed(true);
          else setDesktopImgFailed(true);
        }}
        style={{
          objectPosition: objectPositionStyle,
          ...(zoom > 1
            ? {
                transform: `scale(${zoom})`,
                transformOrigin: objectPositionStyle,
              }
            : {}),
        }}
        className={`w-full h-full object-cover select-none ${
          allowKenBurns && zoom === 1
            ? 'motion-safe:scale-105 motion-safe:transition-transform motion-safe:duration-[7000ms] motion-safe:ease-out'
            : ''
        }`}
      />
    );
  };

  const renderFocalMarker = () => {
    if (!interactiveFocalPicker) return null;
    return (
      <div
        style={{ left: `${focalPoint.x}%`, top: `${focalPoint.y}%` }}
        className="absolute -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none"
      >
        <div className="w-8 h-8 rounded-full bg-[#F2A007] text-slate-950 border-2 border-white shadow-lg flex items-center justify-center">
          <Crosshair className="w-4 h-4" />
        </div>
      </div>
    );
  };

  const renderSafeZoneOverlay = () => {
    if (!showSafeZoneGuide) return null;
    return (
      <div
        data-testid="hero-safe-zone-overlay"
        className="absolute inset-x-[7%] inset-y-[11%] rounded-xl border-2 border-dashed border-[#F2A007] bg-slate-950/10 pointer-events-none z-20 flex items-start justify-start p-2"
      >
        <span className="px-2 py-0.5 rounded-md bg-slate-900/80 text-[#FFF9EC] text-[10px] font-bold tracking-wide shadow-xs">
          টেক্সট এখানে নিরাপদ
        </span>
      </div>
    );
  };

  const renderCtaButton = () => {
    if (!buttonText) return null;

    if (buttonStyle === 'link') {
      return (
        <button
          type="button"
          onClick={handleCtaTrigger}
          className={`inline-flex items-center gap-2 text-sm sm:text-base font-semibold underline underline-offset-4 transition-colors cursor-pointer ${
            isLightText
              ? 'text-white hover:text-[#E9A426]'
              : 'text-[#0E6B5C] hover:text-[#0B564A]'
          }`}
        >
          <span>{buttonText}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      );
    }

    if (buttonStyle === 'outline') {
      return (
        <button
          type="button"
          onClick={handleCtaTrigger}
          className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 sm:px-6 sm:py-3 rounded-xl text-sm font-semibold border-2 transition-all cursor-pointer ${
            isLightText
              ? 'border-white text-white hover:bg-white hover:text-[#1B1B1B]'
              : 'border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#0E6B5C] hover:text-white'
          }`}
        >
          <span>{buttonText}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      );
    }

    // Default: 'filled' (ভরা) using Storefront Primary Deep Teal (#0E6B5C) or Warm Gold (#E9A426) on dark panels
    return (
      <button
        type="button"
        onClick={handleCtaTrigger}
        className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 sm:px-6 sm:py-3 rounded-xl text-sm font-semibold shadow-sm transition-all cursor-pointer ${
          isLightText
            ? 'bg-[#0E6B5C] hover:bg-[#0B564A] text-white border border-white/15'
            : 'bg-[#0E6B5C] hover:bg-[#0B564A] text-white'
        }`}
      >
        <span>{buttonText}</span>
        <ArrowRight className="w-4 h-4" />
      </button>
    );
  };

  const renderTextBlock = (isMobileLayout: boolean) => {
    if (slideType === 'image_only') return null;

    const effectiveAlign: 'left' | 'center' | 'right' =
      isMobileLayout && mobileResolved.didFallbackToBottomCenter
        ? 'center'
        : slide.contentAlignment || 'left';
    const { containerAlign, badgeAlign } = getTextAlignClasses(effectiveAlign);

    return (
      <div
        key={`${slide.id}-${isMobileLayout ? 'm' : 'd'}`}
        className={`flex flex-col ${containerAlign} max-w-xl w-full motion-safe:animate-[fadeIn_220ms_ease-out]`}
      >
        {badgeText && (
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold mb-2.5 border ${badgeAlign} ${
              isLightText
                ? 'bg-black/35 text-[#FDF5E4] border-[#E9A426]/50 backdrop-blur-xs'
                : 'bg-[#FDF5E4] text-[#9A6708] border-[#E9A426]/40'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#E9A426]" />
            <span className="truncate max-w-[240px]">{badgeText}</span>
          </div>
        )}

        {headline && (
          <h2
            style={slide.customTextColor ? { color: slide.customTextColor } : undefined}
            className={`sf-serif font-semibold tracking-tight leading-[1.18] line-clamp-2 break-words ${
              isMobileLayout
                ? 'text-xl sm:text-2xl mb-1.5'
                : 'text-2xl sm:text-3xl lg:text-4xl mb-2.5'
            } ${
              slide.customTextColor
                ? ''
                : isLightText
                ? 'text-white drop-shadow-xs'
                : 'text-[#1B1B1B]'
            }`}
          >
            {headline}
          </h2>
        )}

        {oneLine && (
          <p
            style={
              slide.customTextColor
                ? { color: slide.customTextColor, opacity: 0.9 }
                : undefined
            }
            className={`line-clamp-2 break-words leading-relaxed ${
              isMobileLayout ? 'text-xs sm:text-sm mb-3.5' : 'text-sm sm:text-base mb-5'
            } ${
              slide.customTextColor
                ? ''
                : isLightText
                ? 'text-white/90'
                : 'text-[#5C5A57]'
            }`}
          >
            {oneLine}
          </p>
        )}

        {buttonText && <div className="mt-0.5">{renderCtaButton()}</div>}
      </div>
    );
  };

  // Proportional frame heights matching 1600x700 (16:7) desktop and 900x1200 (3:4) mobile
  const frameHeightClass =
    previewMode === 'mobile'
      ? 'aspect-[3/4] w-full max-w-[260px] mx-auto'
      : previewMode === 'desktop'
      ? 'aspect-[16/7] w-full'
      : 'aspect-[3/4] sm:aspect-[16/7] max-h-[450px] sm:max-h-[480px] w-full';

  // Case (গ): পাশে লেখা ('text_beside_image')
  if (slideType === 'text_beside_image') {
    const panelSide = slide.panelSide || 'left';
    const panelBg = slide.panelColor || '#FAF6F0';
    const isForcedMobile = previewMode === 'mobile';
    const isForcedDesktop = previewMode === 'desktop';

    return (
      <div
        className={`relative rounded-2xl overflow-hidden border border-[#EDE7DD] bg-[#FAF6F0] ${frameHeightClass}`}
      >
        {/* Mobile stacked view (shown when previewMode === 'mobile' or on <md screen in responsive mode) */}
        {!isForcedDesktop && (
          <div
            className={`${
              isForcedMobile ? 'flex' : 'flex md:hidden'
            } flex-col w-full h-full`}
          >
            <div
              onPointerDown={handleFocalPointerDown}
              onPointerMove={handleFocalPointerMove}
              onPointerUp={handleFocalPointerUp}
              onPointerCancel={handleFocalPointerUp}
              onClick={handleImageClickForFocal}
              className={`relative w-full h-[52%] overflow-hidden ${
                interactiveFocalPicker ? 'cursor-crosshair touch-none' : ''
              }`}
            >
              {renderMediaLayer(true)}
              {renderFocalMarker()}
            </div>
            <div
              style={{ backgroundColor: panelBg }}
              className={`w-full h-[48%] px-4 py-3.5 ${
                hasBottomDotsOverlay ? 'pb-8' : ''
              } flex items-center justify-center overflow-hidden`}
            >
              {renderTextBlock(true)}
            </div>
          </div>
        )}

        {/* Desktop side-by-side view */}
        {!isForcedMobile && (
          <div
            className={`${
              isForcedDesktop ? 'grid' : 'hidden md:grid'
            } grid-cols-12 w-full h-full`}
          >
            {panelSide === 'left' ? (
              <>
                <div
                  style={{ backgroundColor: panelBg }}
                  className="col-span-6 lg:col-span-5 h-full px-6 lg:px-10 py-5 flex items-center overflow-hidden border-r border-[#EDE7DD]/60"
                >
                  {renderTextBlock(false)}
                </div>
                <div
                  onPointerDown={handleFocalPointerDown}
                  onPointerMove={handleFocalPointerMove}
                  onPointerUp={handleFocalPointerUp}
                  onPointerCancel={handleFocalPointerUp}
                  onClick={handleImageClickForFocal}
                  className={`relative col-span-6 lg:col-span-7 h-full overflow-hidden ${
                    interactiveFocalPicker ? 'cursor-crosshair touch-none' : ''
                  }`}
                >
                  {renderMediaLayer(false)}
                  {renderFocalMarker()}
                </div>
              </>
            ) : (
              <>
                <div
                  onPointerDown={handleFocalPointerDown}
                  onPointerMove={handleFocalPointerMove}
                  onPointerUp={handleFocalPointerUp}
                  onPointerCancel={handleFocalPointerUp}
                  onClick={handleImageClickForFocal}
                  className={`relative col-span-6 lg:col-span-7 h-full overflow-hidden ${
                    interactiveFocalPicker ? 'cursor-crosshair touch-none' : ''
                  }`}
                >
                  {renderMediaLayer(false)}
                  {renderFocalMarker()}
                </div>
                <div
                  style={{ backgroundColor: panelBg }}
                  className="col-span-6 lg:col-span-5 h-full px-6 lg:px-10 py-5 flex items-center overflow-hidden border-l border-[#EDE7DD]/60"
                >
                  {renderTextBlock(false)}
                </div>
              </>
            )}
          </div>
        )}

        {renderSafeZoneOverlay()}
      </div>
    );
  }

  // Case (ক) শুধু ছবি ('image_only') OR Case (খ) ছবির উপর লেখা ('text_over_image')
  const isForcedMobile = previewMode === 'mobile';
  const isForcedDesktop = previewMode === 'desktop';

  return (
    <div
      onPointerDown={interactiveFocalPicker ? handleFocalPointerDown : undefined}
      onPointerMove={interactiveFocalPicker ? handleFocalPointerMove : undefined}
      onPointerUp={interactiveFocalPicker ? handleFocalPointerUp : undefined}
      onPointerCancel={interactiveFocalPicker ? handleFocalPointerUp : undefined}
      onClick={
        interactiveFocalPicker
          ? handleImageClickForFocal
          : (slideType === 'image_only' || !hasAnyOverlayText) && explicitSlideLink
          ? handleCtaTrigger
          : undefined
      }
      className={`relative rounded-2xl overflow-hidden border border-[#EDE7DD] bg-[#0E6B5C] select-none ${frameHeightClass} ${
        interactiveFocalPicker
          ? 'cursor-crosshair touch-none'
          : (slideType === 'image_only' || !hasAnyOverlayText) && explicitSlideLink
          ? 'cursor-pointer'
          : ''
      }`}
    >
      {/* Background Image Layer (Desktop vs Mobile slot) */}
      {isForcedMobile ? (
        <div className="w-full h-full">{renderMediaLayer(true)}</div>
      ) : isForcedDesktop ? (
        <div className="w-full h-full">{renderMediaLayer(false)}</div>
      ) : (
        <>
          <div className="hidden sm:block w-full h-full">{renderMediaLayer(false)}</div>
          <div className="block sm:hidden w-full h-full">{renderMediaLayer(true)}</div>
        </>
      )}

      {renderFocalMarker()}
      {renderSafeZoneOverlay()}

      {/* Dark Overlay Scrim + 3x3 Text Placement for 'text_over_image' (only when text/CTA exists) */}
      {slideType === 'text_over_image' && hasAnyOverlayText && (
        <>
          <div
            style={{ backgroundColor: `rgba(17, 24, 39, ${overlayOpacity / 100})` }}
            className="absolute inset-0 pointer-events-none transition-colors duration-150"
          />

          {/* Mobile 360px text overlay (uses T3 mobile sanity fallback when needed) */}
          {!isForcedDesktop && (
            <div
              className={`absolute inset-0 p-4 sm:p-6 ${
                hasBottomDotsOverlay ? 'pb-9' : ''
              } ${
                isForcedMobile ? 'flex' : 'flex sm:hidden'
              } ${getGridPlacementClasses(mobileTextPos)}`}
            >
              {renderTextBlock(true)}
            </div>
          )}

          {/* Desktop 3x3 text overlay */}
          {!isForcedMobile && (
            <div
              className={`absolute inset-0 p-6 sm:p-8 lg:p-12 ${
                hasBottomDotsOverlay ? 'pb-10 sm:pb-11' : ''
              } ${
                isForcedDesktop ? 'flex' : 'hidden sm:flex'
              } ${getGridPlacementClasses(desktopTextPos)}`}
            >
              {renderTextBlock(false)}
            </div>
          )}
        </>
      )}
    </div>
  );
};

interface HeroBannerProps {
  onSelectCategory: (category: string) => void;
  onNavigate?: (view: string) => void;
  onOpenProductDetail?: (product: Product) => void;
  heroBanners?: HeroBannerItem[];
  heroTransition?: 'fade' | 'slide' | 'zoom';
  heroRotationSeconds?: number;
  heroShowDots?: boolean;
  heroFeatures?: HeroFeatureTag[];
  heroSideBanner?: HeroSideBannerSettings;
  codBannerImage?: string;
  categories?: CategoryItem[];
  products?: Product[];
  siteName?: string;
  showTrustBadgesStrip?: boolean;
  onRecordSlideMetric?: (slideId: string, metric: 'view' | 'click') => void;
}

const DEFAULT_TRUST_ITEMS = [
  { id: 't-1', text: 'সারা দেশে ক্যাশ অন ডেলিভারি', icon: Wallet },
  { id: 't-2', text: '১০০% অরিজিনাল পণ্যের নিশ্চয়তা', icon: ShieldCheck },
  { id: 't-3', text: 'দ্রুত ডেলিভারি (২৪–৭২ ঘণ্টা)', icon: Truck },
  { id: 't-4', text: 'সহজ রিটার্ন ও এক্সচেঞ্জ সুবিধা', icon: Sparkles },
];

export const HeroBanner: React.FC<HeroBannerProps> = ({
  onSelectCategory,
  onNavigate,
  onOpenProductDetail,
  heroBanners,
  heroTransition = 'fade',
  heroRotationSeconds = 5,
  heroShowDots = false,
  categories = [],
  products = [],
  showTrustBadgesStrip = true,
  onRecordSlideMetric,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const isTouchPausedRef = useRef(false);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const mouseDragStartXRef = useRef<number | null>(null);
  const mouseDragStartYRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const viewedSlideIdsRef = useRef<Set<string>>(new Set());

  // Re-evaluate scheduled/expired slides every 15s so scheduled slides start & expired slides stop automatically
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  // Owner-Only Single Source of Truth: render ONLY owner-configured slides from siteSettings.heroBanners.
  // Products, categories, and new arrivals are NEVER auto-injected or substituted into hero slides.
  const sourceSlides = useMemo(
    () => sanitizeOwnerHeroBanners(Array.isArray(heroBanners) ? heroBanners : []),
    [heroBanners]
  );

  // Filter to only active (`চলছে`) slides that have an owner-configured image
  const activeSlides = useMemo(
    () =>
      filterActiveHeroSlides(sourceSlides, nowMs).filter((slide) =>
        hasValidOwnerHeroImage(slide)
      ),
    [sourceSlides, nowMs]
  );

  // Keep activeIndex in bounds when slides change
  useEffect(() => {
    if (activeIndex >= activeSlides.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, activeSlides.length]);

  const currentSlide = activeSlides[activeIndex] || activeSlides[0];

  // U7: Record honest slide view once per slide per session
  useEffect(() => {
    if (!currentSlide?.id || !onRecordSlideMetric) return;
    if (!viewedSlideIdsRef.current.has(currentSlide.id)) {
      viewedSlideIdsRef.current.add(currentSlide.id);
      onRecordSlideMetric(currentSlide.id, 'view');
    }
  }, [currentSlide?.id, onRecordSlideMetric]);

  const goToNext = useCallback(() => {
    if (activeSlides.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % activeSlides.length);
  }, [activeSlides.length]);

  const goToPrev = useCallback(() => {
    if (activeSlides.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + activeSlides.length) % activeSlides.length);
  }, [activeSlides.length]);

  // Per-slide rotation timer (pauses on desktop hover & mobile touch)
  useEffect(() => {
    if (activeSlides.length <= 1 || isPaused || !currentSlide) return;
    const durationSec =
      typeof currentSlide.durationSeconds === 'number' && currentSlide.durationSeconds >= 2
        ? currentSlide.durationSeconds
        : heroRotationSeconds >= 2
        ? heroRotationSeconds
        : 5;

    const timer = window.setTimeout(() => {
      if (!isTouchPausedRef.current) {
        goToNext();
      }
    }, durationSec * 1000);

    return () => window.clearTimeout(timer);
  }, [activeSlides.length, isPaused, currentSlide, heroRotationSeconds, goToNext]);

  const handleTouchStart = (e: React.TouchEvent) => {
    isTouchPausedRef.current = true;
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startX = touchStartXRef.current;
    const startY = touchStartYRef.current;
    const endX = e.changedTouches[0]?.clientX ?? null;
    const endY = e.changedTouches[0]?.clientY ?? null;
    if (startX !== null && startY !== null && endX !== null && endY !== null) {
      const deltaX = endX - startX;
      const deltaY = endY - startY;
      if (Math.abs(deltaX) >= 40 && Math.abs(deltaX) > Math.abs(deltaY)) {
        if (deltaX < 0) goToNext();
        else goToPrev();
      }
    }
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    isTouchPausedRef.current = false;
  };

  const handleTouchCancel = () => {
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    isTouchPausedRef.current = false;
  };

  const finishMouseDrag = (endX: number, endY: number) => {
    if (mouseDragStartXRef.current === null || mouseDragStartYRef.current === null) return;
    const deltaX = endX - mouseDragStartXRef.current;
    const deltaY = endY - mouseDragStartYRef.current;
    mouseDragStartXRef.current = null;
    mouseDragStartYRef.current = null;

    if (activeSlides.length > 1 && Math.abs(deltaX) >= 40 && Math.abs(deltaX) > Math.abs(deltaY)) {
      suppressNextClickRef.current = true;
      if (deltaX < 0) goToNext();
      else goToPrev();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goToPrev();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      goToNext();
    }
  };

  const handleSlideDestinationNavigate = useCallback(
    (rawDestination: string, slide: HeroBannerItem) => {
      if (onRecordSlideMetric && slide?.id) {
        onRecordSlideMetric(slide.id, 'click');
      }

      const target = (rawDestination || 'shop').trim();

      if (target === 'home' || target === '/') {
        onNavigate?.('home');
        return;
      }
      if (target === 'shop' || target === 'all') {
        onSelectCategory('All');
        onNavigate?.('shop');
        return;
      }
      if (target.startsWith('category:')) {
        const catName = target.replace('category:', '').trim();
        const matched = categories.find(
          (c) =>
            c.name.toLowerCase() === catName.toLowerCase() ||
            c.id.toLowerCase() === catName.toLowerCase()
        );
        onSelectCategory(matched ? matched.name : catName);
        onNavigate?.('shop');
        return;
      }
      if (target.startsWith('product:')) {
        const prodId = target.replace('product:', '').trim();
        const matchedProd = products.find((p) => p.id === prodId || p.sku === prodId);
        if (matchedProd && onOpenProductDetail) {
          onOpenProductDetail(matchedProd);
          return;
        }
        onNavigate?.('shop');
        return;
      }
      if (target.startsWith('tag:')) {
        onNavigate?.(target);
        return;
      }
      if (
        target === 'trending' ||
        target === 'new-arrivals' ||
        target === 'deals' ||
        target === 'flash-sale'
      ) {
        const tagMap: Record<string, string> = {
          trending: 'tag:Trending',
          'new-arrivals': 'tag:New Arrivals',
          deals: 'tag:Deals',
          'flash-sale': 'tag:Flash Sale',
        };
        onNavigate?.(tagMap[target] || 'shop');
        return;
      }

      const cleanCustom = target.startsWith('custom:')
        ? target.replace('custom:', '').trim()
        : target;
      if (
        cleanCustom === 'track' ||
        cleanCustom === 'about' ||
        cleanCustom === 'contact'
      ) {
        onNavigate?.(cleanCustom);
        return;
      }
      if (cleanCustom.startsWith('http://') || cleanCustom.startsWith('https://')) {
        window.location.href = cleanCustom;
        return;
      }
      onNavigate?.(cleanCustom || 'shop');
    },
    [categories, products, onNavigate, onOpenProductDetail, onRecordSlideMetric, onSelectCategory]
  );

  // U3 transition classes
  const transitionWrapperClass =
    heroTransition === 'zoom'
      ? 'motion-safe:transition-all motion-safe:duration-500 motion-safe:ease-out'
      : heroTransition === 'slide'
      ? 'motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-out'
      : 'motion-safe:transition-opacity motion-safe:duration-500 motion-safe:ease-out';

  return (
    <section
      aria-label="হোমপেজ হিরো ব্যানার"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="w-full bg-[#FAF6F0] border-b border-[#EDE7DD] focus:outline-none"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-6 sm:pt-6 sm:pb-8">
        {activeSlides.length > 0 && currentSlide ? (
          <div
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
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchCancel}
            className="relative group"
          >
            <div className="relative">
              <div key={currentSlide.id} className={transitionWrapperClass}>
                <HeroSlideFrame
                  slide={currentSlide}
                  previewMode="responsive"
                  isFirstSlide={activeIndex === 0}
                  hasBottomDotsOverlay={heroShowDots === true && activeSlides.length > 1}
                  onCtaClick={handleSlideDestinationNavigate}
                />
              </div>

              {/* Clean Prev / Next Slider Arrows (shown only when multiple active owner slides exist) */}
              {activeSlides.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="আগের স্লাইড"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      goToPrev();
                    }}
                    className="absolute left-2.5 sm:left-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/90 hover:bg-white text-slate-900 border border-slate-200/80 shadow-md flex items-center justify-center transition-all sm:opacity-85 sm:group-hover:opacity-100 focus:opacity-100 focus:outline-none focus:ring-2 focus:ring-[#0E6B5C] cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="পরের স্লাইড"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      goToNext();
                    }}
                    className="absolute right-2.5 sm:right-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/90 hover:bg-white text-slate-900 border border-slate-200/80 shadow-md flex items-center justify-center transition-all sm:opacity-85 sm:group-hover:opacity-100 focus:opacity-100 focus:outline-none focus:ring-2 focus:ring-[#0E6B5C] cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}

              {/* Subtle Small Overlay Pagination Dots (only shown when Admin heroShowDots === true) */}
              {heroShowDots === true && activeSlides.length > 1 && (
                <div
                  role="tablist"
                  aria-label="হিরো স্লাইড নির্দেশক"
                  data-testid="hero-pagination-dots"
                  className="absolute bottom-2.5 sm:bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center justify-center gap-1.5 px-2 py-1 rounded-full bg-black/20 backdrop-blur-[2px]"
                >
                  {activeSlides.map((slide, idx) => {
                    const isActiveDot = idx === activeIndex;
                    return (
                      <button
                        key={`${slide.id || 'slide'}-${idx}`}
                        type="button"
                        role="tab"
                        aria-selected={isActiveDot}
                        aria-label={`স্লাইড ${idx + 1}`}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveIndex(idx);
                        }}
                        className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer focus:outline-none focus:ring-1 focus:ring-white ${
                          isActiveDot
                            ? 'w-[18px] bg-white shadow-xs'
                            : 'w-1.5 bg-white/55 hover:bg-white/85'
                        }`}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Clean Branded Empty Hero when owner has no active hero slides configured (never injects products) */
          <div
            data-testid="branded-empty-hero"
            className="h-[280px] sm:h-[380px] lg:h-[440px] rounded-2xl bg-[#0E6B5C] border border-[#EDE7DD] flex flex-col items-center justify-center text-center px-6 py-8 text-white relative overflow-hidden"
          >
            <div className="w-12 h-1 rounded-full bg-[#E9A426] mb-4" aria-hidden="true" />
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/12 text-[#FFF9EC] border border-white/15 mb-3">
              <Sparkles className="w-3.5 h-3.5 text-[#E9A426]" />
              KenaX BD
            </span>
            <h2 className="sf-serif text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight text-[#FFF9EC] mb-2">
              স্বাগতম KenaX BD স্টোরে
            </h2>
            <p className="text-xs sm:text-sm text-white/85 max-w-md mb-6 leading-relaxed">
              সারা দেশে ক্যাশ অন ডেলিভারিতে আপনার পছন্দের পণ্য অর্ডার করুন।
            </p>
            <button
              type="button"
              onClick={() => {
                onSelectCategory('All');
                onNavigate?.('shop');
              }}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#E9A426] hover:bg-[#d8941c] text-[#1B1B1B] text-sm font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <span>শপ দেখুন</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Storefront Reassurance Strip (Admin-toggleable ON/OFF) */}
        {showTrustBadgesStrip !== false && (
          <div
            data-testid="homepage-trust-badges-strip"
            className="mt-4 sm:mt-5 pt-4 border-t border-[#EDE7DD] grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4"
          >
            {DEFAULT_TRUST_ITEMS.map((item) => {
              const IconComp = item.icon;
              return (
                <div
                  key={item.id}
                  className="min-w-0 flex items-center gap-2 sm:gap-2.5 px-2.5 py-2 sm:px-3 rounded-xl bg-white/80 border border-[#EDE7DD]/90"
                >
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#ECF5F3] text-[#0E6B5C] flex items-center justify-center shrink-0">
                    <IconComp className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </div>
                  <span className="min-w-0 text-[11px] sm:text-[13px] font-medium text-[#1B1B1B] leading-snug break-words">
                    {item.text}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
