import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShoppingBag, X } from 'lucide-react';
import type { Product } from '../types';
import {
  formatRelativeTimeBn,
  isSalesPopSuppressedOnView,
  type SalesPopPublicConfig,
  type SalesPopPublicItem,
} from '../utils/salesPopEngine';
import {
  SALES_POP_UPDATED_EVENT,
  fetchPublicSalesPopFeed,
} from '../lib/salesPopClient';
import { useLanguage } from '../context/LanguageContext';

const SNOOZE_STORAGE_KEY = 'kenax_sales_pop_snooze_until_v1';

interface SalesPopToastProps {
  currentView: string;
  isCheckoutOpen?: boolean;
  isCartOpen?: boolean;
  products: Product[];
  onSelectProduct: (product: Product) => void;
  hasFloatingOfferButton?: boolean;
}

type TimerPhase = 'idle' | 'initial_delay' | 'visible' | 'gap' | 'snooze';

function convertRelativeTimeBnToEn(timeAgoBn: string): string {
  if (!timeAgoBn) return 'just now';
  const toEnDigits = (s: string) =>
    s.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  const s = toEnDigits(timeAgoBn.trim());
  if (s.includes('এইমাত্র')) return 'just now';
  return s
    .replace(/মিনিট আগে/g, 'mins ago')
    .replace(/ঘণ্টা আগে/g, 'hours ago')
    .replace(/দিন আগে/g, 'days ago')
    .replace(/সেকেন্ড আগে/g, 'secs ago')
    .replace(/আগে/g, 'ago');
}

export const SalesPopToast: React.FC<SalesPopToastProps> = ({
  currentView,
  isCheckoutOpen = false,
  isCartOpen = false,
  products,
  onSelectProduct,
  hasFloatingOfferButton = false,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';
  const [config, setConfig] = useState<SalesPopPublicConfig | null>(null);
  const [rawItems, setRawItems] = useState<SalesPopPublicItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isVisible, setIsVisible] = useState(false);
  const [isHoveredOrTouched, setIsHoveredOrTouched] = useState(false);
  const [imgFailedMap, setImgFailedMap] = useState<Record<string, boolean>>({});
  const [timeTick, setTimeTick] = useState(0);
  const isPreviewMode = useMemo(() => {
    try {
      return new URLSearchParams(window.location.search).get('previewSalesPop') === '1';
    } catch {
      return false;
    }
  }, []);

  const suppressed = isSalesPopSuppressedOnView({
    currentView,
    isCheckoutOpen,
    isCartOpen,
  });

  // Enrich items with live published storefront product images/names if available
  const productLookup = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products || []) {
      if (p?.id) map.set(p.id, p);
    }
    return map;
  }, [products]);

  const items = useMemo(() => {
    return rawItems
      .map((item) => {
        const liveProd = item.productId ? productLookup.get(item.productId) : undefined;
        const resolvedImage =
          (liveProd && Array.isArray(liveProd.images) && liveProd.images[0]) ||
          liveProd?.image ||
          item.productImage ||
          '';
        const resolvedName = liveProd?.name || item.productName;
        const resolvedTime =
          item.source === 'real' && item.orderTimestampMs
            ? formatRelativeTimeBn(item.orderTimestampMs, Date.now())
            : item.timeAgoBn;
        return {
          ...item,
          productName: resolvedName,
          productImage: resolvedImage,
          timeAgoBn: resolvedTime,
        };
      })
      .filter((item) => Boolean(item.productName) && Boolean(item.buyerFirstName));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawItems, productLookup, timeTick]);

  // Fetch public feed from server (strictly zero-PII masked items + owner settings)
  const loadFeed = useCallback(async () => {
    const data = await fetchPublicSalesPopFeed(isPreviewMode);
    if (!data) return;
    setConfig(data.config);
    setRawItems(data.items);
  }, [isPreviewMode]);

  useEffect(() => {
    loadFeed();
    const poll = window.setInterval(loadFeed, 90_000);
    const onUpdated = () => {
      loadFeed();
    };
    window.addEventListener(SALES_POP_UPDATED_EVENT, onUpdated);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener(SALES_POP_UPDATED_EVENT, onUpdated);
    };
  }, [loadFeed]);

  // Precision pause-able state machine refs
  const phaseRef = useRef<TimerPhase>('idle');
  const timerIdRef = useRef<number | null>(null);
  const timerStartedAtRef = useRef<number>(0);
  const remainingMsRef = useRef<number>(0);
  const isPausedByInteractionRef = useRef<boolean>(false);
  const isHiddenByTabRef = useRef<boolean>(
    typeof document !== 'undefined' ? document.hidden : false
  );
  const indexRef = useRef<number>(0);
  const configRef = useRef<SalesPopPublicConfig | null>(config);
  const itemsRef = useRef<SalesPopPublicItem[]>(items);

  configRef.current = config;
  itemsRef.current = items;

  const clearActiveTimer = useCallback(() => {
    if (timerIdRef.current !== null) {
      window.clearTimeout(timerIdRef.current);
      timerIdRef.current = null;
    }
  }, []);

  const schedulePhase = useCallback(
    (nextPhase: TimerPhase, durationMs: number) => {
      clearActiveTimer();
      phaseRef.current = nextPhase;
      const safeMs = Math.max(50, Math.round(durationMs));
      remainingMsRef.current = safeMs;

      // If tab is hidden or hovering during visible phase, hold remainingMs without ticking
      const shouldPause =
        isHiddenByTabRef.current ||
        (nextPhase === 'visible' && isPausedByInteractionRef.current);
      if (shouldPause) {
        timerStartedAtRef.current = 0;
        return;
      }

      timerStartedAtRef.current = Date.now();
      timerIdRef.current = window.setTimeout(() => {
        timerIdRef.current = null;
        remainingMsRef.current = 0;
        const cfg = configRef.current;
        const list = itemsRef.current;
        if (!cfg || !cfg.enabled || list.length === 0) {
          setIsVisible(false);
          phaseRef.current = 'idle';
          return;
        }

        if (nextPhase === 'initial_delay' || nextPhase === 'gap' || nextPhase === 'snooze') {
          // Clear expired snooze marker
          if (nextPhase === 'snooze') {
            try {
              sessionStorage.removeItem(SNOOZE_STORAGE_KEY);
            } catch {}
          }
          const showIdx = indexRef.current % list.length;
          setCurrentIndex(showIdx);
          setTimeTick((n) => n + 1);
          setIsVisible(true);
          schedulePhase('visible', Math.max(2, cfg.displayDurationSeconds) * 1000);
        } else if (nextPhase === 'visible') {
          setIsVisible(false);
          indexRef.current = (indexRef.current + 1) % list.length;
          schedulePhase('gap', Math.max(1, cfg.gapBetweenSeconds) * 1000);
        }
      }, safeMs);
    },
    [clearActiveTimer]
  );

  const pauseCurrentTimer = useCallback(() => {
    if (timerIdRef.current !== null && timerStartedAtRef.current > 0) {
      const elapsed = Date.now() - timerStartedAtRef.current;
      remainingMsRef.current = Math.max(50, remainingMsRef.current - elapsed);
      clearActiveTimer();
      timerStartedAtRef.current = 0;
    }
  }, [clearActiveTimer]);

  const resumeCurrentTimer = useCallback(() => {
    const phase = phaseRef.current;
    if (phase === 'idle') return;
    if (isHiddenByTabRef.current) return;
    if (phase === 'visible' && isPausedByInteractionRef.current) return;
    if (timerIdRef.current !== null) return;
    schedulePhase(phase, Math.max(50, remainingMsRef.current));
  }, [schedulePhase]);

  // Start / restart lifecycle whenever enabled, suppressed, timing config, or item availability changes
  useEffect(() => {
    clearActiveTimer();
    isPausedByInteractionRef.current = false;
    setIsHoveredOrTouched(false);

    if (suppressed || !config || !config.enabled || items.length === 0) {
      setIsVisible(false);
      phaseRef.current = 'idle';
      return;
    }

    if (isPreviewMode) {
      setIsVisible(true);
      schedulePhase('visible', Math.max(4, config.displayDurationSeconds) * 1000);
      return () => {
        clearActiveTimer();
      };
    }

    // Check active snooze from sessionStorage
    let snoozeRemainingMs = 0;
    try {
      const rawUntil = sessionStorage.getItem(SNOOZE_STORAGE_KEY);
      if (rawUntil) {
        const until = parseInt(rawUntil, 10);
        if (Number.isFinite(until) && until > Date.now()) {
          snoozeRemainingMs = until - Date.now();
        } else {
          sessionStorage.removeItem(SNOOZE_STORAGE_KEY);
        }
      }
    } catch {}

    setIsVisible(false);
    if (snoozeRemainingMs > 0) {
      schedulePhase('snooze', snoozeRemainingMs);
    } else {
      schedulePhase('initial_delay', Math.max(0, config.initialDelaySeconds) * 1000);
    }

    return () => {
      clearActiveTimer();
    };
  }, [
    isPreviewMode,
    suppressed,
    config?.enabled,
    config?.initialDelaySeconds,
    config?.displayDurationSeconds,
    config?.gapBetweenSeconds,
    config?.snoozeAfterCloseSeconds,
    config?.updatedAt,
    items.length,
    clearActiveTimer,
    schedulePhase,
  ]);

  // Pause automatically when browser tab/app is hidden; resume with exact remaining ms on return
  useEffect(() => {
    const handleVisibilityChange = () => {
      const hidden = document.hidden;
      isHiddenByTabRef.current = hidden;
      if (hidden) {
        pauseCurrentTimer();
      } else {
        resumeCurrentTimer();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [pauseCurrentTimer, resumeCurrentTimer]);

  const handleInteractionStart = () => {
    isPausedByInteractionRef.current = true;
    setIsHoveredOrTouched(true);
    if (phaseRef.current === 'visible') {
      pauseCurrentTimer();
    }
  };

  const handleInteractionEnd = () => {
    isPausedByInteractionRef.current = false;
    setIsHoveredOrTouched(false);
    if (phaseRef.current === 'visible') {
      resumeCurrentTimer();
    }
  };

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation();
    const cfg = configRef.current;
    clearActiveTimer();
    isPausedByInteractionRef.current = false;
    setIsHoveredOrTouched(false);
    setIsVisible(false);

    if (!cfg || !cfg.enabled) {
      phaseRef.current = 'idle';
      return;
    }

    const snoozeMs = Math.max(1, cfg.snoozeAfterCloseSeconds) * 1000;
    try {
      sessionStorage.setItem(SNOOZE_STORAGE_KEY, String(Date.now() + snoozeMs));
    } catch {}

    if (itemsRef.current.length > 0) {
      indexRef.current = (indexRef.current + 1) % itemsRef.current.length;
    }
    schedulePhase('snooze', snoozeMs);
  };

  const activeItem = items[currentIndex % Math.max(1, items.length)] || null;

  if (suppressed || !config || !config.enabled || !activeItem) {
    return null;
  }

  const handleCardClick = () => {
    const matched =
      (activeItem.productId ? productLookup.get(activeItem.productId) : undefined) ||
      products.find(
        (p) => p.name.trim().toLowerCase() === activeItem.productName.trim().toLowerCase()
      );
    if (matched) {
      onSelectProduct(matched);
    }
  };

  const isProductPage = currentView === 'product';
  const isRightDesktop = config.position === 'bottom-right';

  // Position classes engineered to NEVER overlap MobileBottomNav, Product sticky order bar,
  // StorefrontChatLauncher, Back-to-Top button, or Offer floating button.
  const positionClasses = isRightDesktop
    ? isProductPage
      ? 'bottom-[144px] left-3 right-3 sm:left-4 sm:right-auto md:left-auto md:right-[84px] md:bottom-[84px]'
      : 'bottom-[144px] left-3 right-3 sm:left-4 sm:right-auto md:left-auto md:right-[84px] md:bottom-6'
    : isProductPage
    ? 'bottom-[144px] left-3 right-3 sm:left-4 sm:right-auto md:left-5 md:bottom-[84px]'
    : hasFloatingOfferButton
    ? 'bottom-[144px] left-3 right-3 sm:left-4 sm:right-auto md:left-5 md:bottom-[76px]'
    : 'bottom-[144px] left-3 right-3 sm:left-4 sm:right-auto md:left-5 md:bottom-6';

  const imgBroken = !activeItem.productImage || Boolean(imgFailedMap[activeItem.id]);

  return (
    <div
      data-testid="sales-pop-toast"
      data-paused={isHoveredOrTouched ? 'true' : 'false'}
      aria-live="polite"
      className={`fixed z-[38] sm:w-[320px] max-w-[336px] pointer-events-none transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${positionClasses} ${
        isVisible
          ? 'opacity-100 translate-y-0'
          : 'opacity-0 translate-y-4 pointer-events-none'
      }`}
    >
      <div
        role="button"
        tabIndex={isVisible ? 0 : -1}
        onClick={handleCardClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleCardClick();
          }
        }}
        onMouseEnter={handleInteractionStart}
        onMouseLeave={handleInteractionEnd}
        onTouchStart={handleInteractionStart}
        onTouchEnd={handleInteractionEnd}
        onTouchCancel={handleInteractionEnd}
        className={`relative flex items-center gap-3 p-2.5 pr-8 bg-white border border-[#EDE7DD] rounded-xl shadow-[0_10px_30px_-8px_rgba(27,27,27,0.18)] text-left cursor-pointer hover:border-[#D9CFC0] transition-colors ${
          isVisible ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        {/* Product Thumbnail */}
        <div className="w-[52px] h-[52px] rounded-lg bg-[#FAF6F0] border border-[#EDE7DD] overflow-hidden shrink-0 flex items-center justify-center">
          {!imgBroken ? (
            <img
              src={activeItem.productImage}
              alt={activeItem.productName}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() =>
                setImgFailedMap((prev) => ({ ...prev, [activeItem.id]: true }))
              }
              className="w-full h-full object-cover"
            />
          ) : (
            <ShoppingBag className="w-5 h-5 text-[#0E6B5C]" />
          )}
        </div>

        {/* Purchase Info (Single language, Clean, Unboxed) */}
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-[12.5px] font-bold text-[#1B1B1B] truncate leading-tight">
            {activeItem.buyerFirstName}, {activeItem.area}
          </div>
          <div className="text-[12.5px] font-semibold text-[#0E6B5C] truncate leading-snug">
            {activeItem.productName}
          </div>
          <div className="text-[11px] font-medium text-[#5C5A57] truncate leading-tight">
            {isBn
              ? `${activeItem.timeAgoBn} কিনেছেন`
              : `Purchased ${convertRelativeTimeBnToEn(activeItem.timeAgoBn)}`}
          </div>
        </div>

        {/* Dismiss Button */}
        <button
          type="button"
          onClick={handleDismiss}
          aria-label={t('বন্ধ করুন', 'Close')}
          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-md text-[#7A756D] hover:text-[#1B1B1B] hover:bg-[#FAF6F0] flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export default SalesPopToast;
