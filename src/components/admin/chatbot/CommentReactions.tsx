import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { FacebookReactionType } from '../../../types';
import { toBanglaDigits } from '../../../utils/formatters';
import {
  FACEBOOK_REACTION_META,
  type NormalizedReactionReactor,
  type NormalizedReactionsData,
} from '../../../lib/commentInboxHelpers';

export const ReactionMiniIcon: React.FC<{
  type: FacebookReactionType;
  size?: number;
  className?: string;
}> = ({ type, size = 16, className = '' }) => {
  const bg = FACEBOOK_REACTION_META[type].bgHex;
  const label = FACEBOOK_REACTION_META[type].labelBn;

  return (
    <span
      title={label}
      aria-hidden="true"
      style={{ width: size, height: size, backgroundColor: bg }}
      className={`inline-flex items-center justify-center rounded-full ring-[1.5px] ring-white dark:ring-slate-900 shrink-0 ${className}`}
    >
      {type === 'LIKE' && (
        <svg viewBox="0 0 16 16" className="w-[62%] h-[62%]" fill="white">
          <path d="M5.2 6.8h1.9l1.1-3.3c.2-.6.9-.8 1.4-.5.4.2.6.7.5 1.2L9.7 6.8h2.6c.8 0 1.4.7 1.2 1.5l-.6 3.5c-.1.7-.7 1.2-1.4 1.2H5.2V6.8ZM3 6.8h1.4V13H3V6.8Z" />
        </svg>
      )}
      {type === 'LOVE' && (
        <svg viewBox="0 0 16 16" className="w-[60%] h-[60%]" fill="white">
          <path d="M8 13.1S2.6 9.8 2.6 6.1C2.6 4.4 3.9 3 5.5 3c1 0 1.9.5 2.5 1.3C8.6 3.5 9.5 3 10.5 3c1.6 0 2.9 1.4 2.9 3.1 0 3.7-5.4 7-5.4 7Z" />
        </svg>
      )}
      {type === 'CARE' && (
        <svg viewBox="0 0 16 16" className="w-[74%] h-[74%]">
          <circle cx="5.6" cy="6.2" r="0.9" fill="#3B2314" />
          <circle cx="10.4" cy="6.2" r="0.9" fill="#3B2314" />
          <path d="M6.4 8.2c.9.7 2.3.7 3.2 0" stroke="#3B2314" strokeWidth="1" strokeLinecap="round" fill="none" />
          <path d="M8 13.6s-3-1.8-3-3.7c0-.9.7-1.6 1.6-1.6.5 0 1 .3 1.4.7.4-.4.9-.7 1.4-.7.9 0 1.6.7 1.6 1.6 0 1.9-3 3.7-3 3.7Z" fill="#F33E58" />
        </svg>
      )}
      {type === 'HAHA' && (
        <svg viewBox="0 0 16 16" className="w-[74%] h-[74%]">
          <path d="M4.6 6.1l1.6-1M11.4 6.1l-1.6-1" stroke="#3B2314" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M4.2 8.4h7.6c0 2.5-1.7 4.4-3.8 4.4s-3.8-1.9-3.8-4.4Z" fill="#3B2314" />
          <path d="M5.6 11.4c.7.6 1.5.9 2.4.9s1.7-.3 2.4-.9c-.6-.6-1.5-.9-2.4-.9s-1.8.3-2.4.9Z" fill="#F33E58" />
        </svg>
      )}
      {type === 'WOW' && (
        <svg viewBox="0 0 16 16" className="w-[74%] h-[74%]">
          <circle cx="5.5" cy="5.7" r="1" fill="#3B2314" />
          <circle cx="10.5" cy="5.7" r="1" fill="#3B2314" />
          <ellipse cx="8" cy="10.5" rx="1.9" ry="2.5" fill="#3B2314" />
        </svg>
      )}
      {type === 'SAD' && (
        <svg viewBox="0 0 16 16" className="w-[74%] h-[74%]">
          <circle cx="5.5" cy="6.6" r="0.95" fill="#3B2314" />
          <circle cx="10.5" cy="6.6" r="0.95" fill="#3B2314" />
          <path d="M5.6 11.2c1.2-1.1 3.6-1.1 4.8 0" stroke="#3B2314" strokeWidth="1.2" strokeLinecap="round" fill="none" />
          <path d="M11.6 8.3c0 0 1.2 1.6 1.2 2.4a1.2 1.2 0 1 1-2.4 0c0-.8 1.2-2.4 1.2-2.4Z" fill="#38BDF8" />
        </svg>
      )}
      {type === 'ANGRY' && (
        <svg viewBox="0 0 16 16" className="w-[74%] h-[74%]">
          <path d="M4.2 5.4l2.4 1.3M11.8 5.4L9.4 6.7" stroke="#2D1508" strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="5.7" cy="7.6" r="0.85" fill="#2D1508" />
          <circle cx="10.3" cy="7.6" r="0.85" fill="#2D1508" />
          <path d="M5.4 11.2c1.4-.9 3.8-.9 5.2 0" stroke="#2D1508" strokeWidth="1.2" strokeLinecap="round" fill="none" />
        </svg>
      )}
    </span>
  );
};

const ReactorAvatar: React.FC<{ reactor: NormalizedReactionReactor }> = ({ reactor }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const initial = (reactor.name.trim()[0] || '?').toUpperCase();

  return (
    <div className="relative w-9 h-9 shrink-0">
      {reactor.avatarUrl && !imgFailed ? (
        <img
          src={reactor.avatarUrl}
          alt={reactor.name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-9 h-9 rounded-full object-cover border border-[#E5EAF1] dark:border-slate-700"
        />
      ) : (
        <div
          aria-hidden="true"
          className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 text-[#475569] dark:text-slate-300 text-[13px] font-bold flex items-center justify-center"
        >
          {initial}
        </div>
      )}
      <span className="absolute -bottom-0.5 -right-0.5">
        <ReactionMiniIcon type={reactor.type} size={15} />
      </span>
    </div>
  );
};

export interface CommentReactionSummaryProps {
  reactions: NormalizedReactionsData | null;
  testId?: string;
  compact?: boolean;
}

/**
 * Quiet, Facebook-familiar reaction summary (top 3 overlapping icons + total count).
 * Renders NOTHING when synced reaction data is absent (never fabricates zero/icons/names).
 */
export const CommentReactionSummary: React.FC<CommentReactionSummaryProps> = ({
  reactions,
  testId,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [typeFilter, setTypeFilter] = useState<'ALL' | FacebookReactionType>('ALL');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setTypeFilter('ALL');
    window.requestAnimationFrame(() => closeBtnRef.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const filteredReactors = useMemo(() => {
    if (!reactions) return [];
    if (typeFilter === 'ALL') return reactions.reactors;
    return reactions.reactors.filter((r) => r.type === typeFilter);
  }, [reactions, typeFilter]);

  if (!reactions || reactions.totalCount <= 0) {
    return null;
  }

  const topThreeTypes = reactions.types.slice(0, 3);
  const tooltipText =
    reactions.types.length > 0
      ? reactions.types.map((t) => `${t.labelBn} ${toBanglaDigits(t.count)}`).join(' · ')
      : `মোট রিঅ্যাকশন ${toBanglaDigits(reactions.totalCount)}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid={testId || 'comment-reaction-summary'}
        title={tooltipText}
        aria-label={`${tooltipText} — কে কে রিঅ্যাক্ট করেছেন দেখুন`}
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 rounded-full cursor-pointer transition-colors hover:bg-slate-100 dark:hover:bg-slate-800/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1877F2]/40 ${
          compact ? 'px-1.5 py-0.5 text-[11.5px]' : 'px-2 py-0.5 text-[12px]'
        } text-[#475569] dark:text-slate-300 font-medium tabular-nums`}
      >
        {topThreeTypes.length > 0 && (
          <span className="inline-flex items-center -space-x-1">
            {topThreeTypes.map((item, idx) => (
              <ReactionMiniIcon
                key={item.type}
                type={item.type}
                size={compact ? 15 : 17}
                className={idx === 0 ? 'z-30' : idx === 1 ? 'z-20' : 'z-10'}
              />
            ))}
          </span>
        )}
        <span>{toBanglaDigits(reactions.totalCount)}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="রিঅ্যাকশন"
          data-testid="comment-reactions-dialog"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setOpen(false);
              triggerRef.current?.focus();
            }
          }}
          className="font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] [letter-spacing:0] fixed inset-0 z-50 bg-slate-950/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-2xl overflow-hidden max-h-[80vh] flex flex-col">
            {/* Dialog Header */}
            <div className="px-4 py-3 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <h4 className="text-[14px] font-bold text-[#0F172A] dark:text-white">
                  রিঅ্যাকশন
                </h4>
                <span className="text-[12px] font-semibold text-[#64748B] dark:text-slate-400 tabular-nums">
                  ({toBanglaDigits(reactions.totalCount)})
                </span>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                data-testid="comment-reactions-dialog-close"
                aria-label="বন্ধ করুন"
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-[#64748B] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Per-type breakdown chips (only when real breakdown exists) */}
            {reactions.types.length > 0 && (
              <div className="px-3.5 py-2 border-b border-[#EEF2F7] dark:border-slate-800 overflow-x-auto scrollbar-none shrink-0">
                <div className="flex items-center gap-1.5 min-w-max">
                  <button
                    type="button"
                    onClick={() => setTypeFilter('ALL')}
                    className={`h-7 px-2.5 rounded-full text-[11.5px] font-semibold cursor-pointer tabular-nums transition-colors ${
                      typeFilter === 'ALL'
                        ? 'bg-[#0F172A] dark:bg-white text-white dark:text-slate-900'
                        : 'bg-[#F1F5F9] dark:bg-slate-800 text-[#475569] dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                    }`}
                  >
                    সব ({toBanglaDigits(reactions.totalCount)})
                  </button>
                  {reactions.types.map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => setTypeFilter(item.type)}
                      className={`h-7 px-2.5 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer tabular-nums transition-colors ${
                        typeFilter === item.type
                          ? 'bg-[#EFF6FF] dark:bg-sky-950/60 border border-[#93C5FD] dark:border-sky-800 text-[#1D4ED8] dark:text-sky-300'
                          : 'bg-[#F8FAFC] dark:bg-slate-800/70 border border-transparent text-[#475569] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <ReactionMiniIcon type={item.type} size={15} />
                      <span>{toBanglaDigits(item.count)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Reactor List */}
            <div className="flex-1 min-h-0 overflow-y-auto admin-sidebar-scroll p-3">
              {filteredReactors.length > 0 ? (
                <ul className="space-y-1.5">
                  {filteredReactors.map((reactor) => (
                    <li
                      key={reactor.id}
                      className="flex items-center justify-between gap-3 px-2 py-1.5 rounded-xl hover:bg-[#F8FAFC] dark:hover:bg-slate-800/50"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ReactorAvatar reactor={reactor} />
                        <span className="text-[13px] font-semibold text-[#0F172A] dark:text-white truncate">
                          {reactor.name}
                        </span>
                      </div>
                      <span className="text-[11.5px] font-medium text-[#64748B] dark:text-slate-400 shrink-0">
                        {FACEBOOK_REACTION_META[reactor.type].labelBn}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="py-8 px-4 text-center text-[12.5px] text-[#64748B] dark:text-slate-400">
                  রিঅ্যাক্টর তালিকা এখনো সিঙ্ক হয়নি
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const CommentStaffReactControl: React.FC<{
  targetId: string;
  activeEmoji?: string | null;
  onSelect: (emoji: string) => void;
}> = ({ targetId, activeEmoji, onSelect }) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const updatePos = useCallback(() => {
    if (typeof window === 'undefined' || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = pickerRef.current?.offsetWidth || 268;
    const height = pickerRef.current?.offsetHeight || 74;
    const margin = 8;
    let left = rect.right - width;
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
    const topAbove = rect.top - height - 8;
    const topBelow = rect.bottom + 8;
    let top = topAbove < margin && topBelow + height <= window.innerHeight - margin ? topBelow : topAbove;
    top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));
    setCoords({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (open) updatePos();
    else setCoords(null);
  }, [open, updatePos]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (pickerRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClose = () => setOpen(false);
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside, { passive: true });
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
    };
  }, [open]);

  const pickerNode = open ? (
    <div
      ref={pickerRef}
      role="dialog"
      aria-label="কমেন্ট রিঅ্যাকশন"
      style={{
        position: 'fixed',
        top: coords ? `${coords.top}px` : '-9999px',
        left: coords ? `${coords.left}px` : '-9999px',
        visibility: coords ? 'visible' : 'hidden',
      }}
      className="font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif] [letter-spacing:0] z-[9999] rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-[0_12px_32px_rgba(15,23,42,0.22)] p-1.5 w-max max-w-[calc(100vw-16px)] select-none"
    >
      <div className="flex items-center gap-0.5">
        {(['❤️', '👍', '😂', '😮', '😢', '🙏'] as const).map((emoji) => (
          <button
            key={emoji}
            type="button"
            aria-label={emoji}
            aria-pressed={activeEmoji === emoji}
            onClick={() => {
              onSelect(emoji);
              setOpen(false);
            }}
            className={`w-10 h-10 min-w-[40px] min-h-[40px] rounded-full text-[19px] flex items-center justify-center hover:scale-115 active:scale-95 transition-transform cursor-pointer touch-manipulation ${
              activeEmoji === emoji
                ? 'bg-[#FFF7ED] dark:bg-orange-950/60 ring-2 ring-[#EA580C]/60'
                : 'hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {emoji}
          </button>
        ))}
      </div>
      <p className="text-[10px] leading-tight text-amber-700 dark:text-amber-400 px-1 pt-1 border-t border-slate-100 dark:border-slate-800 mt-1 whitespace-nowrap">
        Facebook পেজে শুধু Like পাঠানো যায়
      </p>
    </div>
  ) : null;

  return (
    <div className="relative inline-flex items-center gap-1">
      {activeEmoji && (
        <button
          type="button"
          data-testid={`comment-staff-reaction-active-${targetId}`}
          title="Facebook পেজে শুধু Like পাঠানো যায় — এই রিঅ্যাকশন লোকাল হিসেবে সংরক্ষিত"
          aria-label={`আপনার রিঅ্যাকশন ${activeEmoji} — পরিবর্তন করুন`}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[#FFF7ED] dark:bg-orange-950/50 border border-orange-200/80 dark:border-orange-800/70 text-[12px] leading-none cursor-pointer"
        >
          {activeEmoji}
        </button>
      )}
      <button
        ref={triggerRef}
        type="button"
        data-testid={`comment-staff-react-btn-${targetId}`}
        aria-label="রিঅ্যাক্ট দিন"
        title="রিঅ্যাক্ট দিন (Facebook পেজে শুধু Like পাঠানো যায়)"
        onClick={() => setOpen((v) => !v)}
        className="w-6 h-6 rounded-full inline-flex items-center justify-center text-[#64748B] dark:text-slate-400 hover:text-[#EA580C] hover:bg-orange-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
      >
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M8 14s1.5 2 4 2 4-2 4-2" />
          <line x1="9" y1="9" x2="9.01" y2="9" />
          <line x1="15" y1="9" x2="15.01" y2="9" />
        </svg>
      </button>
      {pickerNode &&
        (typeof document !== 'undefined' && document.body
          ? createPortal(pickerNode, document.body)
          : pickerNode)}
    </div>
  );
};

