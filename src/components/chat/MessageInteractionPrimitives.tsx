import React, { useEffect, useRef, useState } from 'react';
import { CornerUpLeft, Mic, Package, SmilePlus, X } from 'lucide-react';
import type {
  MessageQuoteSnapshot,
  MessageReactionEmoji,
  MessageReactionEntry,
} from '../../types';
import { toBanglaDigits } from '../../utils/formatters';
import {
  MESSAGE_REACTION_EMOJIS,
  summarizeMessageReactions,
} from '../../lib/chatMessageInteractions';

const FONT_BN = "font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif]";
const SWIPE_THRESHOLD_PX = 48;
const SWIPE_MAX_PULL_PX = 76;
const LONG_PRESS_MS = 420;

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
  activeEmoji?: string | null;
  onSelect: (emoji: MessageReactionEmoji) => void;
  onClose: () => void;
}> = ({ align, activeEmoji, onSelect, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="রিঅ্যাকশন বাছুন"
      data-testid="message-reaction-picker"
      onClick={(e) => e.stopPropagation()}
      className={`absolute bottom-full mb-1.5 z-40 max-w-[calc(100vw-24px)] flex items-center gap-0.5 px-1.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-[0_8px_24px_rgba(15,23,42,0.16)] ${
        align === 'right' ? 'right-0' : 'left-0'
      }`}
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
            className={`w-8 h-8 rounded-full text-[18px] leading-none flex items-center justify-center transition-transform hover:scale-125 active:scale-95 cursor-pointer ${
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
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside, { passive: true });
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKey);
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

  return (
    <div ref={popRef} className={`relative inline-flex ${align === 'right' ? 'justify-end' : 'justify-start'}`}>
      <button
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

      {open && (
        <div
          role="dialog"
          aria-label="কে কে রিঅ্যাক্ট করেছেন"
          data-testid="message-reaction-popover"
          onClick={(e) => e.stopPropagation()}
          className={`${FONT_BN} absolute bottom-full mb-1.5 z-50 w-52 max-w-[calc(100vw-24px)] rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-[0_10px_28px_rgba(15,23,42,0.18)] p-2.5 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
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
      )}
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
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY, active: false, cancelled: false };
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      if (touchStartRef.current && !touchStartRef.current.active && !touchStartRef.current.cancelled) {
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
  };

  const pullRatio = Math.min(1, Math.abs(dragX) / SWIPE_THRESHOLD_PX);

  return (
    <div
      data-chat-msg-id={msgId}
      className={`group/msg relative flex flex-col w-full transition-shadow duration-300 rounded-2xl data-[quote-highlight=true]:ring-2 data-[quote-highlight=true]:ring-[#EA580C]/70 data-[quote-highlight=true]:bg-[#FFF7ED]/70 dark:data-[quote-highlight=true]:bg-orange-950/25 ${
        align === 'right' ? 'items-end' : 'items-start'
      }`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {/* Revealed swipe reply arrow */}
      {Math.abs(dragX) > 4 && (
        <span
          aria-hidden="true"
          style={{
            opacity: pullRatio,
            transform: `translateY(-50%) scale(${0.65 + 0.4 * pullRatio})`,
          }}
          className={`pointer-events-none absolute top-1/2 z-10 w-8 h-8 rounded-full flex items-center justify-center shadow-sm border ${
            pullRatio >= 1
              ? 'bg-[#EA580C] text-white border-[#EA580C]'
              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-200 border-slate-200 dark:border-slate-700'
          } ${align === 'left' ? 'left-0' : 'right-0'}`}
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
          className={`relative min-w-0 flex flex-col ${
            align === 'right' ? 'items-end max-w-full' : 'items-start max-w-full'
          }`}
        >
          {pickerOpen && (
            <ReactionPillPicker
              align={align}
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
