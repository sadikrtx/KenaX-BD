import React, { useEffect, useRef, useState } from 'react';
import { Check, Package } from 'lucide-react';
import type { ChatProductCardSnapshot } from '../../types';
import { buildProductCardHref, formatBanglaTaka } from '../../lib/chatBotProductCards';

interface ChatProductCardRowProps {
  cards: ChatProductCardSnapshot[];
  /**
   * 'storefront': interactive card body opens product page, bottom button triggers order/cart flow.
   * 'admin': read-only card body opens product page in a new tab, no bottom action button.
   */
  mode: 'storefront' | 'admin';
  onOpenProduct?: (card: ChatProductCardSnapshot) => void;
  onOrderProduct?: (card: ChatProductCardSnapshot) => void;
  activeProductIds?: string[];
  className?: string;
}

const ProductCardImage: React.FC<{ src?: string; alt: string; productId?: string }> = ({ src, alt, productId }) => {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [triedFallback, setTriedFallback] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  // Product photos are often base64 in Firestore and get stripped from card
  // snapshots; the Worker serves them as real bytes at /catalog-image/:id/0.
  const fallback = productId ? `https://kenax-bd.sadikrtx3060.workers.dev/catalog-image/${encodeURIComponent(productId)}/0` : '';
  const trimmedSrc = typeof src === 'string' ? src.trim() : '';
  const usable = trimmedSrc && /^(https?:\/\/|data:image\/|\/)/i.test(trimmedSrc) ? trimmedSrc : '';
  const effectiveSrc = usable && !triedFallback ? usable : fallback;

  useEffect(() => {
    setFailed(false);
    setTriedFallback(false);
    const el = imgRef.current;
    if (el && el.complete) {
      if (el.naturalWidth > 0) {
        setLoaded(true);
      } else {
        setLoaded(false);
      }
    } else {
      setLoaded(false);
    }
  }, [src, productId]);

  if (!effectiveSrc || failed) {
    return (
      <div className="w-full aspect-square bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500">
        <Package className="w-8 h-8 stroke-[1.5]" />
      </div>
    );
  }

  return (
    <div className="relative w-full aspect-square bg-slate-100 dark:bg-slate-800 overflow-hidden">
      {!loaded && (
        <div className="absolute inset-0 bg-slate-100 dark:bg-slate-800 animate-pulse" aria-hidden="true" />
      )}
      <img
        ref={imgRef}
        src={effectiveSrc}
        alt={alt}
        loading="eager"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          if (!triedFallback && fallback && effectiveSrc !== fallback) {
            setTriedFallback(true);
            setLoaded(false);
          } else {
            setFailed(true);
          }
        }}
        className={`w-full h-full object-cover transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
};

export const ChatProductCardRow: React.FC<ChatProductCardRowProps> = ({
  cards,
  mode,
  onOpenProduct,
  onOrderProduct,
  activeProductIds,
  className = '',
}) => {
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  if (!Array.isArray(cards) || cards.length === 0) return null;

  const isStorefront = mode === 'storefront';

  const handleOrderClick = (card: ChatProductCardSnapshot) => {
    if (!onOrderProduct) return;
    onOrderProduct(card);
    setJustAddedId(card.id);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setJustAddedId((curr) => (curr === card.id ? null : curr));
    }, 1500);
  };

  return (
    <div
      data-chat-product-row="true"
      className={`mt-2 flex gap-2.5 overflow-x-auto snap-x snap-mandatory pb-1 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
    >
      {cards.map((card, idx) => {
        const key = `${card.id || 'p'}-${idx}`;
        const href = buildProductCardHref(card);
        const hasDiscount = Boolean(card.originalPrice && card.originalPrice > card.price);
        const isOutOfStock = card.inStock === false;
        const isJustAdded = justAddedId === card.id;
        const isActiveInCart = Boolean(
          activeProductIds && activeProductIds.some((id) => String(id) === String(card.id))
        );

        const bodyContent = (
          <>
            <ProductCardImage src={card.image} alt={card.name} productId={card.id} />
            <div className="px-2.5 pt-2.5 pb-2 flex flex-col gap-1 flex-1 min-w-0">
              <p className="text-[12px] font-semibold text-slate-900 dark:text-white leading-snug whitespace-normal break-words">
                {card.name}
              </p>
              <div className="flex items-baseline gap-1.5 flex-wrap pt-0.5 mt-auto">
                <span className="text-[13px] font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatBanglaTaka(card.price)}
                </span>
                {hasDiscount && card.originalPrice ? (
                  <span className="text-[10.5px] font-normal text-slate-400 dark:text-slate-500 line-through tabular-nums">
                    {formatBanglaTaka(card.originalPrice)}
                  </span>
                ) : null}
              </div>
              <span
                className={`text-[11px] font-medium leading-none pt-0.5 ${
                  isOutOfStock
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {isOutOfStock ? 'স্টক আউট' : 'ইন স্টক'}
              </span>
            </div>
          </>
        );

        return (
          <div
            key={key}
            className={`w-[192px] shrink-0 snap-start rounded-2xl border bg-white dark:bg-slate-900 overflow-hidden flex flex-col shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors ${
              isActiveInCart
                ? 'border-[#0F766E] ring-1 ring-[#0F766E]/25'
                : 'border-slate-200/90 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600'
            }`}
          >
            {isStorefront ? (
              <button
                type="button"
                onClick={() => onOpenProduct?.(card)}
                className="flex flex-col flex-1 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
                title={card.name}
              >
                {bodyContent}
              </button>
            ) : (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col flex-1 text-left hover:opacity-95 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
                title={`${card.name} (নতুন ট্যাবে খুলুন)`}
              >
                {bodyContent}
              </a>
            )}

            {!isStorefront && (
              <div className="px-2.5 pb-2.5 pt-1">
                <a href={href} target="_blank" rel="noopener noreferrer" className="w-full py-2 px-3 rounded-xl text-[11.5px] font-semibold leading-none bg-[#0F766E] hover:bg-[#0D655E] text-white flex items-center justify-center">অর্ডার করুন</a>
              </div>
            )}
            {isStorefront && (
              <div className="px-2.5 pb-2.5 pt-1">
                <button
                  type="button"
                  disabled={isOutOfStock}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!isOutOfStock) handleOrderClick(card);
                  }}
                  className={`w-full py-2 px-3 rounded-xl text-[11.5px] font-semibold leading-none transition-all flex items-center justify-center gap-1 ${
                    isOutOfStock
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                      : 'bg-[#0F766E] hover:bg-[#0D655E] active:scale-[0.98] text-white cursor-pointer'
                  }`}
                >
                  {isJustAdded ? (
                    <>
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>যোগ হয়েছে</span>
                    </>
                  ) : isOutOfStock ? (
                    <span>স্টক আউট</span>
                  ) : (
                    <span>অর্ডার করুন</span>
                  )}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
