import React, { useState, useEffect, useMemo } from 'react';
import { ArrowRight, Tag } from 'lucide-react';
import type {
  PromoCardDestinationType,
  PromoGridSettings,
} from '../types';
import { resolveOriginalImageMedia } from '../lib/mediaResolverClient';
import {
  getLiveStorefrontPromoCards,
  normalizePromoGridSettings,
  type NormalizedPromoCard,
} from '../utils/promoGridEngine';

export interface PromoGridViewProps {
  settings?: Partial<PromoGridSettings> | null;
  /**
   * 'responsive' = live storefront behavior (adapts to viewport).
   * 'desktop' | 'mobile' = forced preview frame inside Admin Live Preview.
   */
  viewportMode?: 'responsive' | 'desktop' | 'mobile';
  isPreview?: boolean;
  selectedCardId?: string | null;
  onSelectCardInPreview?: (cardId: string) => void;
  onActivateDestination?: (
    type: PromoCardDestinationType,
    value: string
  ) => void;
  className?: string;
}

const BrandedPromoTealPlaceholder: React.FC<{ customBgColor?: string }> = ({
  customBgColor,
}) => (
  <div
    data-testid="promo-card-teal-placeholder"
    style={customBgColor ? { backgroundColor: customBgColor } : undefined}
    className="w-full h-full bg-[#0E6B5C] relative overflow-hidden flex items-center justify-center"
    aria-hidden="true"
  >
    <div
      className="absolute inset-0 opacity-20"
      style={{
        backgroundImage:
          'radial-gradient(circle at 20% 25%, #F2A007 0%, transparent 45%), radial-gradient(circle at 84% 78%, #FFF9EC 0%, transparent 52%)',
      }}
    />
    <div className="relative flex flex-col items-center gap-1.5 text-white/75 select-none">
      <div className="w-9 h-9 rounded-xl border border-white/25 bg-white/10 flex items-center justify-center">
        <Tag className="w-4 h-4 text-[#F2A007]" />
      </div>
      <span className="text-[11px] font-bold tracking-wider uppercase text-white/80">
        KenaX BD
      </span>
    </div>
  </div>
);

interface PromoGridCardTileProps {
  card: NormalizedPromoCard;
  heightClass: string;
  isFeaturedSlot?: boolean;
  isEagerLoad: boolean;
  effectiveMobile: boolean;
  isPreview: boolean;
  isSelectedInPreview: boolean;
  onSelectInPreview?: (id: string) => void;
  onActivateDestination?: (type: PromoCardDestinationType, value: string) => void;
}

const PromoGridCardTile: React.FC<PromoGridCardTileProps> = ({
  card,
  heightClass,
  isFeaturedSlot = false,
  isEagerLoad,
  effectiveMobile,
  isPreview,
  isSelectedInPreview,
  onSelectInPreview,
  onActivateDestination,
}) => {
  const rawDesktop = card.backgroundImage.trim();
  const rawMobile = card.mobileBackgroundImage.trim();
  const desiredRaw = effectiveMobile && rawMobile ? rawMobile : rawDesktop;

  const [resolvedImg, setResolvedImg] = useState<string>(desiredRaw);
  const [imgBroken, setImgBroken] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    setImgBroken(false);
    if (!desiredRaw) {
      setResolvedImg('');
      return;
    }
    if (desiredRaw.startsWith('media://')) {
      resolveOriginalImageMedia(desiredRaw)
        .then((url) => {
          if (active) {
            setResolvedImg(url || '');
            if (!url) setImgBroken(true);
          }
        })
        .catch(() => {
          if (active) {
            setResolvedImg('');
            setImgBroken(true);
          }
        });
    } else {
      setResolvedImg(desiredRaw);
    }
    return () => {
      active = false;
    };
  }, [desiredRaw]);

  const badgeTrim = card.badge.trim();
  const discountTrim = card.discountLine.trim();
  const titleTrim = card.title.trim();
  const lineTrim = card.subtitle.trim();
  const hasAnyText = Boolean(badgeTrim || discountTrim || titleTrim || lineTrim);

  const hasDestination =
    card.destinationType !== 'none' &&
    (card.destinationType === 'home' ||
      card.destinationType === 'shop' ||
      Boolean(card.destinationValue.trim()));

  const objectPosition =
    effectiveMobile && rawMobile
      ? '50% 50%'
      : `${card.focalPoint.x}% ${card.focalPoint.y}%`;

  const hasValidImage = Boolean(resolvedImg && !imgBroken);

  const innerContent = (
    <div
      style={card.customBgColor ? { backgroundColor: card.customBgColor } : undefined}
      className={`relative w-full ${heightClass} overflow-hidden bg-[#0E6B5C] transition-transform duration-300 group-hover:scale-[1.01]`}
    >
      {/* Image or Branded Deep Teal Placeholder */}
      <div className="absolute inset-0">
        {hasValidImage ? (
          <img
            src={resolvedImg}
            alt={titleTrim || card.destinationLabel || 'KenaX BD Promo'}
            loading={isEagerLoad ? 'eager' : 'lazy'}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgBroken(true)}
            style={{ objectPosition }}
            className="w-full h-full object-cover block"
          />
        ) : (
          <BrandedPromoTealPlaceholder customBgColor={card.customBgColor} />
        )}
      </div>

      {/* Subtle readability gradient ONLY when text exists over an image */}
      {hasAnyText && hasValidImage && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(15,23,42,0.12) 0%, rgba(15,23,42,0.45) 50%, rgba(15,23,42,0.82) 100%)',
          }}
        />
      )}

      {/* Card Text Content (renders owner's exact saved text — never alters or invents figures) */}
      {hasAnyText && (
        <div
          className={`relative z-10 w-full h-full flex flex-col justify-end text-left ${
            isFeaturedSlot && !effectiveMobile ? 'p-6 sm:p-7' : 'p-4 sm:p-5'
          }`}
        >
          <div className="space-y-1.5 max-w-lg">
            {(badgeTrim || discountTrim) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {badgeTrim && (
                  <span
                    data-testid="promo-card-badge"
                    className="inline-block px-2.5 py-1 rounded-md text-[11px] font-bold leading-none bg-white/20 text-white border border-white/25 backdrop-blur-[2px]"
                  >
                    {badgeTrim}
                  </span>
                )}
                {discountTrim && (
                  <span
                    data-testid="promo-card-discount"
                    className="inline-block px-2.5 py-1 rounded-md text-[11px] font-bold leading-none bg-[#F2A007] text-[#1B1B1B]"
                  >
                    {discountTrim}
                  </span>
                )}
              </div>
            )}

            {titleTrim && (
              <h3
                data-testid="promo-card-title"
                style={card.customTextColor ? { color: card.customTextColor } : undefined}
                className={`sf-serif font-bold leading-snug line-clamp-2 ${
                  card.customTextColor ? '' : 'text-white'
                } ${
                  isFeaturedSlot && !effectiveMobile
                    ? 'text-2xl lg:text-[28px]'
                    : effectiveMobile
                    ? 'text-lg'
                    : 'text-lg sm:text-xl'
                }`}
              >
                {titleTrim}
              </h3>
            )}

            {lineTrim && (
              <p
                data-testid="promo-card-line"
                style={
                  card.customTextColor
                    ? { color: card.customTextColor, opacity: 0.9 }
                    : undefined
                }
                className={`text-xs sm:text-sm leading-snug line-clamp-2 ${
                  card.customTextColor ? '' : 'text-white/90'
                }`}
              >
                {lineTrim}
              </p>
            )}

            {hasDestination && (
              <div
                style={card.customTextColor ? { color: card.customTextColor } : undefined}
                className={`pt-1 inline-flex items-center gap-1.5 text-xs font-bold ${
                  card.customTextColor ? '' : 'text-[#FFF9EC]'
                }`}
              >
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  const frameCls = `group block w-full text-left rounded-xl overflow-hidden border shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] transition-all ${
    isPreview && isSelectedInPreview
      ? 'border-[#0F766E] ring-2 ring-[#0F766E]'
      : 'border-[#EDE7DD]'
  }`;

  if (isPreview) {
    return (
      <button
        type="button"
        data-testid={`promo-preview-card-${card.id}`}
        onClick={() => onSelectInPreview?.(card.id)}
        className={`${frameCls} cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]`}
      >
        {innerContent}
      </button>
    );
  }

  if (hasDestination) {
    return (
      <button
        type="button"
        data-testid={`promo-card-${card.id}`}
        aria-label={titleTrim || card.destinationLabel || 'প্রোমো কার্ড'}
        onClick={() => onActivateDestination?.(card.destinationType, card.destinationValue)}
        className={`${frameCls} cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]`}
      >
        {innerContent}
      </button>
    );
  }

  return (
    <div data-testid={`promo-card-${card.id}`} className={frameCls}>
      {innerContent}
    </div>
  );
};

export const PromoGridView: React.FC<PromoGridViewProps> = ({
  settings,
  viewportMode = 'responsive',
  isPreview = false,
  selectedCardId = null,
  onSelectCardInPreview,
  onActivateDestination,
  className = '',
}) => {
  const normalized = useMemo(() => normalizePromoGridSettings(settings), [settings]);

  // Live clock so scheduled/expired cards enter & leave accurately
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const hasAnySchedule = useMemo(
    () => normalized.banners.some((b) => Boolean(b.scheduleStartAt || b.scheduleEndAt)),
    [normalized.banners]
  );

  useEffect(() => {
    if (!hasAnySchedule) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [hasAnySchedule]);

  // Responsive viewport tracking on live storefront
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

  const liveCards = useMemo(
    () => getLiveStorefrontPromoCards(normalized, nowMs),
    [normalized, nowMs]
  );

  // Storefront disappears completely when OFF or 0 active/in-window cards
  if (liveCards.length === 0) {
    if (!isPreview) return null;
    return (
      <div
        data-testid="promo-grid-preview-empty"
        className="rounded-xl border border-dashed border-slate-300 bg-[#FFF9EC] px-4 py-10 text-center text-xs font-bold text-slate-600"
      >
        {normalized.enabled === false
          ? 'প্রোমো গ্রিড বন্ধ আছে — স্টোরফ্রন্টে দেখাবে না'
          : 'কোনো চালু কার্ড নেই — স্টোরফ্রন্টে এই অংশটি দেখাবে না'}
      </div>
    );
  }

  const renderTile = (
    card: NormalizedPromoCard,
    heightClass: string,
    isFeaturedSlot: boolean,
    isEagerLoad: boolean
  ) => (
    <PromoGridCardTile
      key={card.id}
      card={card}
      heightClass={heightClass}
      isFeaturedSlot={isFeaturedSlot}
      isEagerLoad={isEagerLoad}
      effectiveMobile={effectiveMobile}
      isPreview={isPreview}
      isSelectedInPreview={selectedCardId === card.id}
      onSelectInPreview={onSelectCardInPreview}
      onActivateDestination={onActivateDestination}
    />
  );

  // MOBILE (360px): Clean single column, বড় card first in layout (ক)
  const renderMobileStack = () => (
    <div data-testid="promo-grid-mobile-stack" className="flex flex-col gap-3.5">
      {liveCards.map((card, idx) =>
        renderTile(
          card,
          normalized.layout === 'classic_1_2' && idx === 0 ? 'h-[245px]' : 'h-[205px]',
          normalized.layout === 'classic_1_2' && idx === 0,
          idx === 0
        )
      )}
    </div>
  );

  // DESKTOP LAYOUTS (no holes, no stretched orphan cards for any count 1–6)
  const renderDesktopGrid = () => {
    const count = liveCards.length;
    const layout = normalized.layout;

    // Layout (ক): একটা বড় + দুটো ছোট (classic 1+2)
    if (layout === 'classic_1_2') {
      if (count === 1) {
        return (
          <div className="grid grid-cols-1 gap-4">
            {renderTile(liveCards[0], 'h-[300px]', true, true)}
          </div>
        );
      }
      if (count === 2) {
        return (
          <div className="grid grid-cols-2 gap-4 sm:gap-5">
            {liveCards.map((c, i) => renderTile(c, 'h-[280px]', i === 0, true))}
          </div>
        );
      }
      const topThree = liveCards.slice(0, 3);
      const rest = liveCards.slice(3);
      const restGridCls =
        rest.length === 1
          ? 'grid-cols-1'
          : rest.length === 2
          ? 'grid-cols-2'
          : 'grid-cols-3';

      return (
        <div className="space-y-4 sm:space-y-5">
          <div className="grid grid-cols-12 gap-4 sm:gap-5 items-stretch">
            <div className="col-span-7">
              {renderTile(topThree[0], 'h-[416px]', true, true)}
            </div>
            <div className="col-span-5 flex flex-col gap-4 sm:gap-5">
              {renderTile(topThree[1], 'h-[198px]', false, true)}
              {renderTile(topThree[2], 'h-[198px]', false, true)}
            </div>
          </div>
          {rest.length > 0 && (
            <div className={`grid ${restGridCls} gap-4 sm:gap-5`}>
              {rest.map((c) => renderTile(c, 'h-[225px]', false, false))}
            </div>
          )}
        </div>
      );
    }

    // Layout (খ): তিনটা সমান
    if (layout === 'three_equal') {
      if (count === 1) {
        return (
          <div className="grid grid-cols-1 gap-4">
            {renderTile(liveCards[0], 'h-[290px]', true, true)}
          </div>
        );
      }
      if (count === 2) {
        return (
          <div className="grid grid-cols-2 gap-4 sm:gap-5">
            {liveCards.map((c) => renderTile(c, 'h-[265px]', false, true))}
          </div>
        );
      }
      if (count === 4) {
        return (
          <div className="grid grid-cols-2 gap-4 sm:gap-5">
            {liveCards.map((c, i) => renderTile(c, 'h-[250px]', false, i < 2))}
          </div>
        );
      }
      if (count === 5) {
        return (
          <div className="space-y-4 sm:space-y-5">
            <div className="grid grid-cols-3 gap-4 sm:gap-5">
              {liveCards.slice(0, 3).map((c) => renderTile(c, 'h-[260px]', false, true))}
            </div>
            <div className="grid grid-cols-2 gap-4 sm:gap-5">
              {liveCards.slice(3).map((c) => renderTile(c, 'h-[240px]', false, false))}
            </div>
          </div>
        );
      }
      return (
        <div className="grid grid-cols-3 gap-4 sm:gap-5">
          {liveCards.map((c, i) => renderTile(c, 'h-[265px]', false, i < 3))}
        </div>
      );
    }

    // Layout (গ): দুটো সমান
    if (count === 1) {
      return (
        <div className="grid grid-cols-1 gap-4">
          {renderTile(liveCards[0], 'h-[290px]', true, true)}
        </div>
      );
    }
    if (count % 2 === 1) {
      const pairs = liveCards.slice(0, count - 1);
      const last = liveCards[count - 1];
      return (
        <div className="space-y-4 sm:space-y-5">
          <div className="grid grid-cols-2 gap-4 sm:gap-5">
            {pairs.map((c, i) => renderTile(c, 'h-[265px]', false, i < 2))}
          </div>
          <div className="grid grid-cols-1">
            {renderTile(last, 'h-[240px]', false, false)}
          </div>
        </div>
      );
    }
    return (
      <div className="grid grid-cols-2 gap-4 sm:gap-5">
        {liveCards.map((c, i) => renderTile(c, 'h-[265px]', false, i < 2))}
      </div>
    );
  };

  const gridBody = effectiveMobile ? renderMobileStack() : renderDesktopGrid();

  if (isPreview) {
    return (
      <div
        data-testid="promo-grid-preview-canvas"
        data-layout={normalized.layout}
        className={`w-full ${className}`}
      >
        {gridBody}
      </div>
    );
  }

  return (
    <section
      data-testid="storefront-promo-grid"
      data-layout={normalized.layout}
      className={`max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 ${className}`}
    >
      {gridBody}
    </section>
  );
};
