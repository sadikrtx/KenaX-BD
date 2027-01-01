import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, CheckCheck, Clock, CornerUpLeft, Loader2, Mic, Package, RotateCcw, SmilePlus, X } from 'lucide-react';
import type {
  MessageQuoteSnapshot,
  MessageReactionEmoji,
  MessageReactionEntry,
} from '../../types';
import { formatDhakaTime, toBanglaDigits } from '../../utils/formatters';
import {
  MESSAGE_REACTION_EMOJIS,
  summarizeMessageReactions,
  type ResolvedOutgoingReceipt,
} from '../../lib/chatMessageInteractions';

const FONT_BN = "font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif]";
const SWIPE_THRESHOLD_PX = 48;
const SWIPE_MAX_PULL_PX = 76;
const LONG_PRESS_MS = 420;
const VIEWPORT_MARGIN_PX = 8;

function computeFloatingPosition(
  anchorRect: DOMRect,
  floatingWidth: number,
  floatingHeight: number,
  align: 'left' | 'right',
  gap = 8
): { top: number; left: number; placedBelow: boolean } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 360;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 640;

  let left = align === 'right' ? anchorRect.right - floatingWidth : anchorRect.left;
  left = Math.max(VIEWPORT_MARGIN_PX, Math.min(left, vw - floatingWidth - VIEWPORT_MARGIN_PX));

  const topAbove = anchorRect.top - floatingHeight - gap;
  const topBelow = anchorRect.bottom + gap;
  let top = topAbove;
  let placedBelow = false;

  if (topAbove < VIEWPORT_MARGIN_PX && topBelow + floatingHeight <= vh - VIEWPORT_MARGIN_PX) {
    top = topBelow;
    placedBelow = true;
  } else if (topAbove < VIEWPORT_MARGIN_PX) {
    top = Math.max(VIEWPORT_MARGIN_PX, Math.min(topBelow, vh - floatingHeight - VIEWPORT_MARGIN_PX));
    placedBelow = top >= anchorRect.bottom;
  }
  top = Math.max(VIEWPORT_MARGIN_PX, Math.min(top, vh - floatingHeight - VIEWPORT_MARGIN_PX));

  return { top, left, placedBelow };
}

export const MessageStatusRow: React.FC<{
  receipt: ResolvedOutgoingReceipt;
  isBotMessage?: boolean;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}> = ({ receipt, isBotMessage = false, onRetry, retrying = false, className = '' }) => {
  const seenTimeLabel = (() => {
    if (receipt.state !== 'seen' || !receipt.seenAt) return '';
    const parsedMs = Date.parse(receipt.seenAt);
    if (!Number.isFinite(parsedMs) || parsedMs <= 0) return '';
    const formatted = formatDhakaTime(receipt.seenAt);
    return formatted && formatted !== 'Invalid Date' ? formatted : '';
  })();

  if (receipt.state === 'sending') {
    return (
      <span
        data-testid="message-status-row"
        data-status-state="sending"
        className={`${FONT_BN} inline-flex items-center gap-1 min-h-[16px] text-[11px] font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap ${className}`}
      >
        <Clock className="w-3 h-3 shrink-0" strokeWidth={2} />
        <span>পাঠানো হচ্ছে…</span>
      </span>
    );
  }

  if (receipt.state === 'failed') {
    if (isBotMessage) {
      return (
        <span
          data-testid="message-status-row"
          data-status-state="failed"
          className={`${FONT_BN} inline-flex items-center gap-1 min-h-[16px] text-[11px] font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap ${className}`}
        >
          <AlertCircle className="w-3 h-3 shrink-0" strokeWidth={2.1} />
          <span>Messenger-এ পৌঁছায়নি</span>
        </span>
      );
    }
    return (
      <span
        data-testid="message-status-row"
        data-status-state="failed"
        data-no-swipe-reply="true"
        className={`${FONT_BN} inline-flex items-center flex-wrap gap-1.5 min-h-[20px] text-[11px] font-semibold text-rose-600 dark:text-rose-400 whitespace-nowrap ${className}`}
      >
        <span className="inline-flex items-center gap-1">
          <AlertCircle className="w-3 h-3 shrink-0" strokeWidth={2.2} />
          <span>পাঠানো যায়নি</span>
        </span>
        {onRetry && (
          <button
            type="button"
            data-testid="message-retry-btn"
            data-no-swipe-reply="true"
            disabled={retrying}
            onClick={(e) => {
              e.stopPropagation();
              if (!retrying) onRetry();
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-[10.5px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer transition-colors motion-reduce:transition-none"
          >
            {retrying ? (
              <>
                <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" strokeWidth={2.2} />
                <span>পাঠানো হচ্ছে…</span>
              </>
            ) : (
              <>
                <RotateCcw className="w-2.5 h-2.5 shrink-0" strokeWidth={2.2} />
                <span>আবার পাঠান</span>
              </>
            )}
          </button>
        )}
      </span>
    );
  }

  if (receipt.state === 'seen') {
    return (
      <span
        data-testid="message-status-row"
        data-status-state="seen"
        className={`${FONT_BN} inline-flex items-center gap-1 min-h-[16px] text-[11px] font-semibold text-[#EA580C] dark:text-orange-400 whitespace-nowrap tabular-nums ${className}`}
      >
        <CheckCheck className="w-3.5 h-3.5 shrink-0 text-[#EA580C] dark:text-orange-400" strokeWidth={2.2} />
        <span>Seen</span>
        {seenTimeLabel && (
          <span className="font-normal text-slate-500 dark:text-slate-400">
            · {seenTimeLabel}
          </span>
        )}
      </span>
    );
  }

  if (receipt.state === 'delivered') {
    return (
      <span
        data-testid="message-status-row"
        data-status-state="delivered"
        className={`${FONT_BN} inline-flex items-center gap-1 min-h-[16px] text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap ${className}`}
      >
        <CheckCheck className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" strokeWidth={2.1} />
        <span>Delivered</span>
      </span>
    );
  }

  return (
    <span
      data-testid="message-status-row"
      data-status-state="sent"
      className={`${FONT_BN} inline-flex items-center gap-1 min-h-[16px] text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap ${className}`}
    >
      <Check className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" strokeWidth={2.2} />
      <span>Sent</span>
    </span>
  );
};

export function scrollToQuotedMessage(messageId: string): boolean {
  if (typeof document === 'undefined' || !messageId) return false;
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(messageId)
      : messageId.replace(/"/g, '\\"');
  const el = document.querySelector<HTMLElement>(`[data-chat-msg-id="${escaped}"]`);
  if (!el) return false;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.setAttribute('data-quote-highlight', 'true');
  window.setTimeout(() => {
    el.removeAttribute('data-quote-highlight');
  }, 1500);
  return true;
}

export const ReplyQuoteBlock: React.FC<{
  quote: MessageQuoteSnapshot;
  isOwnBubble?: boolean;
  onJump?: (messageId: string) => void;
  variant?: 'storefront' | 'admin';
}> = ({ quote, isOwnBubble = false, onJump, variant = 'admin' }) => {
  const isStorefrontOwn = variant === 'storefront' && isOwnBubble;

  return (
    <button
      type="button"
      data-testid="chat-reply-quote-block"
      onClick={(e) => {
        e.stopPropagation();
        if (onJump) {
          onJump(quote.messageId);
        } else {
          scrollToQuotedMessage(quote.messageId);
        }
      }}
      className={`${FONT_BN} group/quote w-full text-left flex items-center gap-2 rounded-xl px-2.5 py-1.5 mb-1.5 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/45 ${
        isStorefrontOwn
          ? 'bg-emerald-700/45 hover:bg-emerald-700/60 border-l-[3px] border-white/85 text-white'
          : 'bg-slate-100/90 dark:bg-slate-800/80 hover:bg-slate-200/75 dark:hover:bg-slate-700/80 border-l-[3px] border-[#EA580C] text-slate-700 dark:text-slate-200'
      }`}
    >
      {quote.thumbnailUrl && (
        <img
          src={quote.thumbnailUrl}
          alt={quote.snippet}
          className="w-8 h-8 rounded-md object-cover shrink-0 border border-black/10 dark:border-white/10"
        />
      )}
      <div className="min-w-0 flex-1">
        <div
          className={`text-[11px] font-semibold leading-tight truncate ${
            isStorefrontOwn ? 'text-emerald-50' : 'text-[#EA580C] dark:text-orange-400'
          }`}
        >
          {quote.senderName}
        </div>
        <div
          className={`text-[11.5px] leading-snug line-clamp-2 flex items-center gap-1 ${
            isStorefrontOwn ? 'text-white/90' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          {quote.kind === 'voice' && <Mic className="w-3 h-3 shrink-0 opacity-85" />}
          {quote.kind === 'product_card' && <Package className="w-3 h-3 shrink-0 opacity-85" />}
          <span className="truncate">{quote.snippet}</span>
        </div>
      </div>
    </button>
  );
};

export const ComposerReplyStrip: React.FC<{
  quote: MessageQuoteSnapshot;
  onCancel: () => void;
  compact?: boolean;
}> = ({ quote, onCancel, compact = false }) => {
  return (
    <div
      data-testid="composer-reply-strip"
      className={`${FONT_BN} flex items-center gap-2.5 border-l-[3px] border-[#EA580C] bg-[#FFF7ED] dark:bg-slate-800/95 border-t border-t-orange-100 dark:border-t-slate-700 ${
        compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
      }`}
    >
      {quote.thumbnailUrl && (
        <img
          src={quote.thumbnailUrl}
          alt={quote.snippet}
          className="w-8 h-8 rounded-lg object-cover shrink-0 border border-orange-200/70 dark:border-slate-700"
        />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[11.5px] font-semibold text-[#C2410C] dark:text-orange-400 leading-tight truncate">
          রিপ্লাই: {quote.senderName}
        </p>
        <p className="text-[12px] text-slate-600 dark:text-slate-300 leading-snug truncate flex items-center gap-1">
          {quote.kind === 'voice' && <Mic className="w-3 h-3 shrink-0 text-[#EA580C]" />}
          {quote.kind === 'product_card' && <Package className="w-3 h-3 shrink-0 text-[#EA580C]" />}
          <span className="truncate">{quote.snippet}</span>
        </p>
      </div>
      <button
        type="button"
        data-testid="composer-reply-cancel"
        aria-label="রিপ্লাই বাতিল করুন"
        title="রিপ্লাই বাতিল করুন"
        onClick={onCancel}
        className="w-7 h-7 rounded-full hover:bg-orange-200/60 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export const ReactionPillPicker: React.FC<{
  align: 'left' | 'right';
  anchorRef?: React.RefObject<HTMLElement | null>;
  activeEmoji?: string | null;
  onSelect: (emoji: MessageReactionEmoji) => void;
  onClose: () => void;
}> = ({ align, anchorRef, activeEmoji, onSelect, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const anchorEl = anchorRef?.current;
    const floatingEl = ref.current;
    if (!anchorEl) {
      setCoords({ top: VIEWPORT_MARGIN_PX, left: VIEWPORT_MARGIN_PX });
      return;
    }
    const anchorRect = anchorEl.getBoundingClientRect();
    const width = floatingEl?.offsetWidth || 268;
    const height = floatingEl?.offsetHeight || 52;
    const pos = computeFloatingPosition(anchorRect, width, height, align, 8);
    setCoords({ top: pos.top, left: pos.left });
  }, [anchorRef, align]);

  useLayoutEffect(() => {
    updatePosition();
  }, [updatePosition]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const onScrollOrResize = () => {
      onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [onClose, anchorRef]);

  const pickerNode = (
    <div
      ref={ref}
      role="dialog"
      aria-label="রিঅ্যাকশন বাছুন"
      data-testid="message-reaction-picker"
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        top: coords ? `${coords.top}px` : '-9999px',
        left: coords ? `${coords.left}px` : '-9999px',
        visibility: coords ? 'visible' : 'hidden',
      }}
      className="z-[9999] max-w-[calc(100vw-16px)] flex items-center gap-0.5 px-1.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-[0_10px_28px_rgba(15,23,42,0.22)] select-none"
    >
      {MESSAGE_REACTION_EMOJIS.map((emoji) => {
        const isActive = activeEmoji === emoji;
        return (
          <button
            key={emoji}
            type="button"
            data-testid={`reaction-pick-${emoji}`}
            aria-label={emoji}
            aria-pressed={isActive}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(emoji);
              onClose();
            }}
            className={`w-10 h-10 min-w-[40px] min-h-[40px] rounded-full text-[20px] leading-none flex items-center justify-center transition-transform hover:scale-115 active:scale-95 cursor-pointer touch-manipulation ${
              isActive
                ? 'bg-[#FFF7ED] dark:bg-orange-950/60 ring-2 ring-[#EA580C]/60'
                : 'hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {emoji}
          </button>
        );
      })}
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(pickerNode, document.body);
  }
  return pickerNode;
};

export const MessageReactionBadge: React.FC<{
  reactions: MessageReactionEntry[];
  align: 'left' | 'right';
  surface: 'storefront' | 'admin';
  isMessengerChannel?: boolean;
  onToggleEmoji?: (emoji: MessageReactionEmoji) => void;
  currentActorId?: string;
}> = ({
  reactions,
  align,
  surface,
  isMessengerChannel = false,
  onToggleEmoji,
  currentActorId,
}) => {
  const [open, setOpen] = useState(false);
  const badgeBtnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [popCoords, setPopCoords] = useState<{ top: number; left: number } | null>(null);

  const updatePopoverPosition = useCallback(() => {
    if (typeof window === 'undefined' || !badgeBtnRef.current) return;
    const anchorRect = badgeBtnRef.current.getBoundingClientRect();
    const width = popRef.current?.offsetWidth || 208;
    const height = popRef.current?.offsetHeight || 120;
    const pos = computeFloatingPosition(anchorRect, width, height, align, 6);
    setPopCoords({ top: pos.top, left: pos.left });
  }, [align]);

  useLayoutEffect(() => {
    if (open) updatePopoverPosition();
    else setPopCoords(null);
  }, [open, updatePopoverPosition]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (popRef.current?.contains(target)) return;
      if (badgeBtnRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => {
      setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside, { passive: true });
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  const summary = summarizeMessageReactions(reactions);
  if (summary.total <= 0) return null;

  const formatActorLabel = (entry: MessageReactionEntry): string => {
    if (surface === 'storefront' && entry.actorType === 'ai') {
      return 'সাপোর্ট';
    }
    if (surface === 'storefront' && entry.actorType === 'staff') {
      return 'সাপোর্ট টিম';
    }
    return entry.actorName || (entry.actorType === 'ai' ? 'AI' : 'ক্রেতা');
  };

  const hasPendingWorker =
    surface === 'admin' &&
    isMessengerChannel &&
    reactions.some((r) => r.deliveryStatus === 'pending_worker');

  const popoverNode = open ? (
    <div
      ref={popRef}
      role="dialog"
      aria-label="কে কে রিঅ্যাক্ট করেছেন"
      data-testid="message-reaction-popover"
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        top: popCoords ? `${popCoords.top}px` : '-9999px',
        left: popCoords ? `${popCoords.left}px` : '-9999px',
        visibility: popCoords ? 'visible' : 'hidden',
      }}
      className={`${FONT_BN} z-[9999] w-52 max-w-[calc(100vw-16px)] rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-[0_12px_32px_rgba(15,23,42,0.22)] p-2.5`}
    >
      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5 px-1">
        রিঅ্যাকশন ({toBanglaDigits(summary.total)})
      </p>
      <ul className="space-y-1 max-h-40 overflow-y-auto">
        {reactions.map((entry) => {
          const isSelf = currentActorId && entry.actorId === currentActorId;
          return (
            <li
              key={`${entry.actorId}-${entry.emoji}`}
              className="flex items-center justify-between gap-2 px-1.5 py-1 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70"
            >
              <span className="text-[12px] font-medium text-slate-800 dark:text-slate-100 truncate">
                {formatActorLabel(entry)}
                {isSelf ? ' (আপনি)' : ''}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[14px] leading-none">{entry.emoji}</span>
                {isSelf && onToggleEmoji && (
                  <button
                    type="button"
                    aria-label="রিঅ্যাকশন সরান"
                    onClick={() => {
                      onToggleEmoji(entry.emoji as MessageReactionEmoji);
                      setOpen(false);
                    }}
                    className="text-[10.5px] text-rose-500 hover:underline cursor-pointer"
                  >
                    সরান
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {hasPendingWorker && (
        <p className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10.5px] leading-snug text-amber-700 dark:text-amber-400 px-1">
          মেসেঞ্জার ডেলিভারি সিঙ্ক বাকি (Worker অপেক্ষমাণ)
        </p>
      )}
    </div>
  ) : null;

  return (
    <div className={`relative inline-flex ${align === 'right' ? 'justify-end' : 'justify-start'}`}>
      <button
        ref={badgeBtnRef}
        type="button"
        data-testid="message-reaction-badge"
        aria-label={`রিঅ্যাকশন ${toBanglaDigits(summary.total)}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`${FONT_BN} inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 shadow-[0_2px_8px_rgba(15,23,42,0.10)] text-[12px] leading-none text-slate-700 dark:text-slate-200 hover:border-orange-300 transition-colors cursor-pointer`}
      >
        <span className="inline-flex items-center gap-0.5">
          {summary.items.slice(0, 3).map((item) => (
            <span key={item.emoji} className="text-[13px] leading-none">
              {item.emoji}
            </span>
          ))}
        </span>
        {summary.total > 1 && (
          <span className="text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">
            {toBanglaDigits(summary.total)}
          </span>
        )}
      </button>

      {popoverNode &&
        (typeof document !== 'undefined' && document.body
          ? createPortal(popoverNode, document.body)
          : popoverNode)}
    </div>
  );
};

export const SwipeReplyMessageWrapper: React.FC<{
  msgId: string;
  align: 'left' | 'right';
  surface: 'storefront' | 'admin';
  onReply: () => void;
  onReact: (emoji: MessageReactionEmoji) => void;
  reactions: MessageReactionEntry[];
  activeActorEmoji?: string | null;
  currentActorId?: string;
  isMessengerChannel?: boolean;
  children: React.ReactNode;
}> = ({
  msgId,
  align,
  surface,
  onReply,
  onReact,
  reactions,
  activeActorEmoji,
  currentActorId,
  isMessengerChannel = false,
  children,
}) => {
  const [dragX, setDragX] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [longPressActive, setLongPressActive] = useState(false);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{ x: number; y: number; active: boolean; cancelled: boolean } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearLongPress();
  }, []);

  const handleTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-swipe-reply="true"]')) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY, active: false, cancelled: false };
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      if (touchStartRef.current && !touchStartRef.current.active && !touchStartRef.current.cancelled) {
        setLongPressActive(true);
        if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
          try {
            window.getSelection()?.removeAllRanges();
          } catch {}
        }
        setPickerOpen(true);
      }
    }, LONG_PRESS_MS);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const st = touchStartRef.current;
    const t = e.touches[0];
    if (!st || !t || st.cancelled) return;
    const dx = t.clientX - st.x;
    const dy = t.clientY - st.y;

    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      clearLongPress();
    }

    // Early vertical-scroll dominance guard: NEVER block vertical scrolling
    if (!st.active && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 0.9) {
      st.cancelled = true;
      setDragX(0);
      return;
    }

    // Swipe right pulls toward reply for left bubbles; swipe left (or right) works smoothly for right bubbles
    const isIntentionalHorizontal = Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.25;
    if (isIntentionalHorizontal) {
      // Natural Messenger swipe: incoming/left drags right (dx > 0); own/right drags left (dx < 0)
      const pull =
        align === 'left'
          ? Math.max(0, Math.min(SWIPE_MAX_PULL_PX, dx))
          : -Math.max(0, Math.min(SWIPE_MAX_PULL_PX, -dx));
      if (pull !== 0) {
        st.active = true;
        setDragX(pull);
      }
    }
  };

  const handleTouchEnd = () => {
    clearLongPress();
    const st = touchStartRef.current;
    touchStartRef.current = null;
    if (st?.active && Math.abs(dragX) >= SWIPE_THRESHOLD_PX) {
      onReply();
    }
    setDragX(0);
    window.setTimeout(() => setLongPressActive(false), 60);
  };

  const pullRatio = Math.min(1, Math.abs(dragX) / SWIPE_THRESHOLD_PX);

  return (
    <div
      data-chat-msg-id={msgId}
      className={`group/msg relative flex flex-col w-full touch-pan-y transition-shadow duration-300 rounded-2xl data-[quote-highlight=true]:ring-2 data-[quote-highlight=true]:ring-[#EA580C]/70 data-[quote-highlight=true]:bg-[#FFF7ED]/70 dark:data-[quote-highlight=true]:bg-orange-950/25 [-webkit-touch-callout:none] ${
        longPressActive || pickerOpen ? 'select-none' : ''
      } ${align === 'right' ? 'items-end' : 'items-start'}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onContextMenu={(e) => {
        if (longPressActive) e.preventDefault();
      }}
    >
      {/* Revealed swipe reply arrow */}
      {Math.abs(dragX) > 4 && (
        <span
          aria-hidden="true"
          style={{
            opacity: pullRatio,
            transform: `translateY(-50%) scale(${0.68 + 0.36 * pullRatio})`,
          }}
          className={`pointer-events-none absolute top-1/2 z-10 w-8 h-8 rounded-full flex items-center justify-center shadow-sm border ${
            pullRatio >= 1
              ? 'bg-[#EA580C] text-white border-[#EA580C]'
              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-200 border-slate-200 dark:border-slate-700'
          } ${align === 'left' ? 'left-1' : 'right-1'}`}
        >
          <CornerUpLeft className="w-4 h-4" strokeWidth={2.2} />
        </span>
      )}

      <div
        style={dragX !== 0 ? { transform: `translateX(${dragX}px)` } : undefined}
        className={`relative flex items-center gap-1.5 max-w-full ${
          dragX === 0 ? 'transition-transform duration-200 ease-out' : ''
        } ${align === 'right' ? 'flex-row-reverse justify-start w-full' : 'flex-row justify-start w-full'}`}
      >
        <div
          ref={bubbleRef}
          className={`relative min-w-0 flex flex-col ${
            align === 'right' ? 'items-end max-w-full' : 'items-start max-w-full'
          }`}
        >
          {pickerOpen && (
            <ReactionPillPicker
              align={align}
              anchorRef={bubbleRef}
              activeEmoji={activeActorEmoji}
              onSelect={onReact}
              onClose={() => setPickerOpen(false)}
            />
          )}
          {children}
          {reactions.length > 0 && (
            <div
              className={`relative z-20 -mt-2 ${
                align === 'right' ? 'mr-2 self-end' : 'ml-2 self-start'
              }`}
            >
              <MessageReactionBadge
                reactions={reactions}
                align={align}
                surface={surface}
                isMessengerChannel={isMessengerChannel}
                onToggleEmoji={onReact}
                currentActorId={currentActorId}
              />
            </div>
          )}
        </div>

        {/* Desktop hover/focus actions: Reply + React */}
        <div
          className={`hidden sm:inline-flex items-center gap-0.5 shrink-0 transition-opacity duration-150 ${
            pickerOpen
              ? 'opacity-100'
              : 'opacity-0 group-hover/msg:opacity-100 focus-within:opacity-100'
          }`}
        >
          <button
            type="button"
            data-testid="msg-action-reply-btn"
            aria-label="রিপ্লাই দিন"
            title="রিপ্লাই দিন"
            onClick={(e) => {
              e.stopPropagation();
              onReply();
            }}
            className="w-7 h-7 rounded-full bg-white/95 dark:bg-slate-800/95 border border-[#E5EAF1] dark:border-slate-700 text-slate-500 hover:text-[#EA580C] hover:border-orange-300 dark:text-slate-400 dark:hover:text-orange-400 shadow-xs flex items-center justify-center cursor-pointer transition-colors"
          >
            <CornerUpLeft className="w-3.5 h-3.5" strokeWidth={2.1} />
          </button>
          <button
            type="button"
            data-testid="msg-action-react-btn"
            aria-label="রিঅ্যাক্ট দিন"
            title="রিঅ্যাক্ট দিন"
            onClick={(e) => {
              e.stopPropagation();
              setPickerOpen((v) => !v);
            }}
            className="w-7 h-7 rounded-full bg-white/95 dark:bg-slate-800/95 border border-[#E5EAF1] dark:border-slate-700 text-slate-500 hover:text-[#EA580C] hover:border-orange-300 dark:text-slate-400 dark:hover:text-orange-400 shadow-xs flex items-center justify-center cursor-pointer transition-colors"
          >
            <SmilePlus className="w-3.5 h-3.5" strokeWidth={2.1} />
          </button>
        </div>
      </div>
    </div>
  );
};
