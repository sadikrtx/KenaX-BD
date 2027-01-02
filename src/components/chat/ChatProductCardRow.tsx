import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Loader2, ShoppingBag, ShoppingCart } from 'lucide-react';
import type { ChatProductCardSnapshot } from '../../types';
import { buildProductCardHref } from '../../lib/chatBotProductCards';
import { buildOrderFormUrl } from '../../lib/messengerOrderForm';

interface ChatProductCardRowProps {
  cards: ChatProductCardSnapshot[];
  /**
   * 'storefront': interactive card body opens product page, bottom button triggers order/cart flow.
   * 'admin': card body and bottom button open product page in a new tab (never shows add-to-cart icon).
   */
  mode: 'storefront' | 'admin';
  onOpenProduct?: (card: ChatProductCardSnapshot) => void;
  onOrderProduct?: (card: ChatProductCardSnapshot) => void;
  /** Storefront-only real cart add handler; return false to suppress the brief check success state. */
  onAddToCart?: (card: ChatProductCardSnapshot) => boolean | void;
  /** Optional product id currently opening its order form (instant press/loading feedback). */
  orderingCardId?: string | null;
  /** Optional product id whose cart icon should briefly show success state after async/variant confirm. */
  externalCartAddedId?: string | null;
  activeProductIds?: string[];
  orderFormConvId?: string;
  orderFormChannel?: 'messenger' | 'website' | 'whatsapp';
  className?: string;
}

const FONT_STACK_LATIN_FIRST = "font-['Plus_Jakarta_Sans','Hind_Siliguri',system-ui,sans-serif]";
const FONT_STACK_BN_FIRST = "font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif]";

const ORDER_BUTTON_ORANGE_CLASS =
  `${FONT_STACK_BN_FIRST} w-full min-h-[42px] px-3.5 py-2.5 rounded-xl text-[13.5px] font-semibold leading-none text-white ` +
  'bg-gradient-to-r from-[#F97316] via-[#EA580C] to-[#D9480F] ' +
  'hover:from-[#FB923C] hover:via-[#EA580C] hover:to-[#C2410C] ' +
  'shadow-[0_4px_12px_rgba(234,88,12,0.24)] hover:shadow-[0_6px_16px_rgba(234,88,12,0.34)] ' +
  'transition-all duration-200 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.985] ' +
  'flex items-center justify-center gap-1.5 cursor-pointer ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/55 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-slate-900';

const ORDER_BUTTON_ADDED_CLASS =
  `${FONT_STACK_BN_FIRST} w-full min-h-[42px] px-3.5 py-2.5 rounded-xl text-[13.5px] font-semibold leading-none text-white ` +
  'bg-gradient-to-r from-emerald-600 to-emerald-700 ' +
  'shadow-[0_4px_12px_rgba(5,150,105,0.24)] transition-all duration-200 ' +
  'flex items-center justify-center gap-1.5 cursor-pointer ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-slate-900';

const ORDER_BUTTON_DISABLED_CLASS =
  `${FONT_STACK_BN_FIRST} w-full min-h-[42px] px-3.5 py-2.5 rounded-xl text-[13px] font-semibold leading-none ` +
  'bg-slate-100 dark:bg-slate-800/90 text-slate-400 dark:text-slate-500 ' +
  'border border-slate-200/80 dark:border-slate-700/80 ' +
  'flex items-center justify-center gap-1.5 cursor-not-allowed';

const ProductCardImage: React.FC<{
  src?: string;
  alt: string;
  productId?: string;
}> = ({ src, alt, productId }) => {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [triedFallback, setTriedFallback] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  // Product photos are often base64 in Firestore and stripped from card
  // snapshots; the Worker serves them as real bytes at /catalog-image/:id/0.
  const fallback = productId
    ? `https://kenax-bd.sadikrtx3060.workers.dev/catalog-image/${encodeURIComponent(productId)}/0`
    : '';
  const trimmedSrc = typeof src === 'string' ? src.trim() : '';
  const usable = trimmedSrc && /^(https?:\/\/|data:image\/|\/)/i.test(trimmedSrc) ? trimmedSrc : '';
  const effectiveSrc = usable && !triedFallback ? usable : fallback;

  useEffect(() => {
    setFailed(false);
    setTriedFallback(false);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src, productId]);

  return (
    <div className="relative w-full aspect-square bg-slate-100/90 dark:bg-slate-800/90 border-b border-slate-100 dark:border-slate-800 overflow-hidden shrink-0">
      {!effectiveSrc || failed ? (
        <div
          data-testid="chat-card-image-placeholder"
          className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-800/80 text-slate-400 dark:text-slate-500 select-none"
        >
          <ShoppingBag className="w-8 h-8 stroke-[1.4] opacity-75" aria-hidden="true" />
          <span className={`${FONT_STACK_BN_FIRST} text-[11px] font-medium leading-none tracking-[0.01em] text-slate-500 dark:text-slate-400`}>
            ছবি নেই
          </span>
        </div>
      ) : (
        <>
          {!loaded && (
            <div
              className="absolute inset-0 bg-gradient-to-r from-slate-100 via-slate-200/75 to-slate-100 dark:from-slate-800 dark:via-slate-700/65 dark:to-slate-800 animate-pulse"
              aria-hidden="true"
            />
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
            className={`w-full h-full object-cover object-center transition-all duration-300 group-hover/card:scale-[1.03] ${
              loaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </>
      )}

    </div>
  );
};

const ChatProductCardRowInner: React.FC<ChatProductCardRowProps> = ({
  cards,
  mode,
  onOpenProduct,
  onOrderProduct,
  onAddToCart,
  orderingCardId,
  externalCartAddedId,
  activeProductIds,
  orderFormConvId,
  orderFormChannel,
  className = '',
}) => {
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [justCartAddedId, setJustCartAddedId] = useState<string | null>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);
  const feedbackTimerRef = useRef<number | null>(null);
  const cartFeedbackTimerRef = useRef<number | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const isMulti = Array.isArray(cards) && cards.length > 1;
  const isStorefront = mode === 'storefront';

  const updateScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el || !isMulti) {
      setCanScrollPrev(false);
      setCanScrollNext(false);
      return;
    }
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanScrollPrev(el.scrollLeft > 4);
    setCanScrollNext(maxScroll > 4 && el.scrollLeft < maxScroll - 4);
  }, [isMulti]);

  useEffect(() => {
    updateScrollState();
    const el = trackRef.current;
    if (!el || !isMulti) return;
    const onResize = () => updateScrollState();
    window.addEventListener('resize', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => updateScrollState());
      ro.observe(el);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [cards.length, isMulti, updateScrollState]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      if (cartFeedbackTimerRef.current) {
        window.clearTimeout(cartFeedbackTimerRef.current);
      }
    };
  }, []);

  if (!Array.isArray(cards) || cards.length === 0) return null;

  const handleOrderClick = (card: ChatProductCardSnapshot) => {
    if (!onOrderProduct) return;
    if (orderingCardId && String(orderingCardId) === String(card.id)) return;
    setJustAddedId(card.id);
    onOrderProduct(card);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setJustAddedId((curr) => (curr === card.id ? null : curr));
    }, 1200);
  };

  const handleCartIconClick = (card: ChatProductCardSnapshot) => {
    if (!onAddToCart) return;
    const result = onAddToCart(card);
    if (result === false) return;
    setJustCartAddedId(card.id);
    if (cartFeedbackTimerRef.current) window.clearTimeout(cartFeedbackTimerRef.current);
    cartFeedbackTimerRef.current = window.setTimeout(() => {
      setJustCartAddedId((curr) => (curr === card.id ? null : curr));
    }, 1200);
  };

  const scrollByCard = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = 260;
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  return (
    <div
      data-chat-product-row="true"
      data-chat-product-count={cards.length}
      className={`group/carousel relative mt-2.5 ${isMulti ? 'w-full min-w-0' : 'w-fit max-w-full'} ${className}`}
    >
      <div
        ref={trackRef}
        onScroll={isMulti ? updateScrollState : undefined}
        className={
          isMulti
            ? 'flex gap-3 items-stretch overflow-x-auto snap-x snap-mandatory scroll-smooth pb-1.5 pt-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
            : 'flex pt-0.5 pb-1'
        }
      >
        {cards.map((card, idx) => {
          const key = `${card.id || 'p'}-${idx}`;
          const href = buildProductCardHref(card);
          const orderFormHref = buildOrderFormUrl({
            product: card.id || card.slug || '',
            conv: orderFormConvId,
            channel: orderFormChannel || 'messenger',
            src: 'product_card',
          });
          const isOutOfStock = card.inStock === false;
          const isOrdering = Boolean(orderingCardId && String(orderingCardId) === String(card.id));
          const isJustAdded = justAddedId === card.id;
          const isActiveInCart = Boolean(
            activeProductIds && activeProductIds.some((id) => String(id) === String(card.id))
          );

          const bodyContent = (
            <>
              <ProductCardImage
                src={card.image}
                alt={card.name}
                productId={card.id}
              />
              <div className="px-3.5 pt-3 pb-2.5 flex flex-col flex-1 min-w-0">
                <p
                  data-testid="chat-card-name"
                  className={`${FONT_STACK_LATIN_FIRST} text-[15px] sm:text-[15.5px] font-semibold tracking-[-0.012em] leading-[1.34] text-[#0F172A] dark:text-white line-clamp-2 break-words`}
                >
                  {card.name}
                </p>

                <div className="mt-auto pt-2 flex items-center">
                  <div
                    data-testid="chat-card-stock-line"
                    className={`${FONT_STACK_BN_FIRST} inline-flex items-center gap-1.5 text-[12px] font-medium leading-none ${
                      isOutOfStock
                        ? 'text-slate-500 dark:text-slate-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        isOutOfStock
                          ? 'bg-slate-300 dark:bg-slate-600'
                          : 'bg-emerald-500 dark:bg-emerald-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{isOutOfStock ? 'স্টক শেষ' : 'ইন স্টক'}</span>
                  </div>
                </div>
              </div>
            </>
          );

          const cardWidthClass = isMulti
            ? 'w-[74%] max-w-[260px] sm:w-[248px] shrink-0 snap-start'
            : 'w-[248px] max-w-full';

          return (
            <div
              key={key}
              data-testid="chat-product-card"
              className={`group/card ${cardWidthClass} rounded-2xl border bg-white dark:bg-slate-900 overflow-hidden flex flex-col transition-all duration-200 ${
                isActiveInCart
                  ? 'border-[#EA580C]/70 ring-1 ring-[#EA580C]/20 shadow-[0_4px_14px_rgba(234,88,12,0.10)]'
                  : 'border-[#E6EAF0] dark:border-slate-700/80 hover:border-[#FDBA74] dark:hover:border-orange-500/45 shadow-[0_2px_12px_rgba(15,23,42,0.06)] dark:shadow-[0_4px_14px_rgba(0,0,0,0.28)] hover:shadow-[0_8px_22px_rgba(15,23,42,0.09)]'
              }`}
            >
              {isStorefront ? (
                <button
                  type="button"
                  onClick={() => onOpenProduct?.(card)}
                  className="flex flex-col flex-1 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#EA580C]/40"
                  title={card.name}
                >
                  {bodyContent}
                </button>
              ) : (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-col flex-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#EA580C]/40"
                  title={`${card.name} (নতুন ট্যাবে খুলুন)`}
                >
                  {bodyContent}
                </a>
              )}

              <div className="px-3.5 pb-3.5 pt-1">
                {isStorefront ? (
                  <div className="flex items-stretch gap-2">
                    {isOutOfStock ? (
                      <button
                        type="button"
                        disabled
                        aria-disabled="true"
                        data-testid="chat-card-order-btn"
                        className={`${ORDER_BUTTON_DISABLED_CLASS} flex-1 min-w-0 whitespace-nowrap`}
                      >
                        <span>স্টক শেষ</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isOrdering}
                        aria-busy={isOrdering ? 'true' : undefined}
                        data-testid="chat-card-order-btn"
                        data-no-swipe-reply="true"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!isOrdering) handleOrderClick(card);
                        }}
                        className={`${
                          isOrdering
                            ? `${ORDER_BUTTON_ORANGE_CLASS} opacity-90 cursor-wait`
                            : isJustAdded
                              ? ORDER_BUTTON_ADDED_CLASS
                              : ORDER_BUTTON_ORANGE_CLASS
                        } flex-1 min-w-0 whitespace-nowrap`}
                      >
                        {isOrdering ? (
                          <>
                            <Loader2 className="w-4 h-4 shrink-0 animate-spin" strokeWidth={2.3} />
                            <span>খুলছে...</span>
                          </>
                        ) : isJustAdded ? (
                          <>
                            <Check className="w-4 h-4 shrink-0" strokeWidth={2.3} />
                            <span>যোগ হয়েছে</span>
                          </>
                        ) : (
                          <>
                            <ShoppingBag className="w-4 h-4 shrink-0" strokeWidth={2.1} />
                            <span>অর্ডার করুন</span>
                          </>
                        )}
                      </button>
                    )}

                    {onAddToCart && (() => {
                      const isJustCartAdded =
                        justCartAddedId === card.id ||
                        Boolean(externalCartAddedId && String(externalCartAddedId) === String(card.id));
                      return (
                        <button
                          type="button"
                          disabled={isOutOfStock}
                          aria-disabled={isOutOfStock ? 'true' : undefined}
                          aria-label="কার্টে যোগ করুন"
                          title="কার্টে যোগ করুন"
                          data-testid="chat-card-add-to-cart-btn"
                          data-no-swipe-reply="true"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!isOutOfStock) handleCartIconClick(card);
                          }}
                          className={
                            isOutOfStock
                              ? 'w-[42px] h-[42px] shrink-0 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-400 dark:text-slate-500 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center cursor-not-allowed'
                              : isJustCartAdded
                                ? 'w-[42px] h-[42px] shrink-0 rounded-xl bg-[#EA580C] border border-[#EA580C] text-white shadow-[0_4px_12px_rgba(234,88,12,0.28)] flex items-center justify-center transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/55 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-slate-900'
                                : 'w-[42px] h-[42px] shrink-0 rounded-xl bg-white dark:bg-slate-800/90 text-[#EA580C] dark:text-orange-400 border border-[#E6EAF0] dark:border-slate-700 hover:border-[#FDBA74] dark:hover:border-orange-500/50 shadow-[0_1px_4px_rgba(15,23,42,0.06)] hover:shadow-[0_4px_10px_rgba(234,88,12,0.14)] hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.96] flex items-center justify-center transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/45 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-slate-900'
                          }
                        >
                          {isJustCartAdded && !isOutOfStock ? (
                            <Check className="w-[18px] h-[18px]" strokeWidth={2.4} />
                          ) : (
                            <ShoppingCart className="w-[18px] h-[18px]" strokeWidth={2.05} />
                          )}
                        </button>
                      );
                    })()}
                  </div>
                ) : isOutOfStock ? (
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    data-testid="chat-card-order-btn"
                    className={ORDER_BUTTON_DISABLED_CLASS}
                  >
                    <span>স্টক শেষ</span>
                  </button>
                ) : (
                  <a
                    href={orderFormHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="chat-card-order-btn"
                    className={ORDER_BUTTON_ORANGE_CLASS}
                  >
                    <ShoppingBag className="w-4 h-4 shrink-0" strokeWidth={2.1} />
                    <span>অর্ডার করুন</span>
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {isMulti && (
        <>
          <button
            type="button"
            onClick={() => scrollByCard(-1)}
            disabled={!canScrollPrev}
            aria-label="আগের প্রোডাক্ট"
            data-testid="chat-card-carousel-prev"
            className={`hidden sm:flex items-center justify-center w-9 h-9 rounded-full bg-white/95 dark:bg-slate-900/95 border border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 shadow-[0_4px_12px_rgba(15,23,42,0.12)] hover:border-orange-300 hover:text-[#EA580C] dark:hover:text-orange-400 transition-all duration-150 absolute left-1.5 top-[106px] z-10 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/50 ${
              canScrollPrev
                ? 'opacity-0 group-hover/carousel:opacity-100 focus-visible:opacity-100'
                : 'opacity-0 pointer-events-none'
            }`}
          >
            <ChevronLeft className="w-4 h-4" strokeWidth={2.2} />
          </button>
          <button
            type="button"
            onClick={() => scrollByCard(1)}
            disabled={!canScrollNext}
            aria-label="পরের প্রোডাক্ট"
            data-testid="chat-card-carousel-next"
            className={`hidden sm:flex items-center justify-center w-9 h-9 rounded-full bg-white/95 dark:bg-slate-900/95 border border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 shadow-[0_4px_12px_rgba(15,23,42,0.12)] hover:border-orange-300 hover:text-[#EA580C] dark:hover:text-orange-400 transition-all duration-150 absolute right-1.5 top-[106px] z-10 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/50 ${
              canScrollNext
                ? 'opacity-0 group-hover/carousel:opacity-100 focus-visible:opacity-100'
                : 'opacity-0 pointer-events-none'
            }`}
          >
            <ChevronRight className="w-4 h-4" strokeWidth={2.2} />
          </button>
        </>
      )}
    </div>
  );
};

export const ChatProductCardRow = React.memo(ChatProductCardRowInner);

