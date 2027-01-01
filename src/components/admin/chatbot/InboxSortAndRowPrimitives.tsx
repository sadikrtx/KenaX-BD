import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Mic,
  Pin,
  ShoppingBag,
  X,
} from 'lucide-react';
import type { ChatBotConversation } from '../../../types';
import {
  resolveConversationChannel,
  resolveCustomerDisplayName,
} from '../../../lib/chatBotChannelHelpers';
import {
  formatMessengerInboxTime,
  getInboxConversationPreview,
  INBOX_SORT_OPTIONS,
  isConversationUnanswered,
  resolveConversationLastActivityMs,
  type InboxSortKey,
} from '../../../lib/inboxSortFilterHelpers';
import { toBanglaDigits } from '../../../utils/formatters';
import { CustomerAvatar } from '../../chat/CustomerAvatar';

export interface InboxSortControlProps {
  value: InboxSortKey;
  onChange: (next: InboxSortKey) => void;
}

export const InboxSortControl: React.FC<InboxSortControlProps> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeMeta = INBOX_SORT_OPTIONS.find((o) => o.key === value) || INBOX_SORT_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleSelect = (nextKey: InboxSortKey) => {
    onChange(nextKey);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="inbox-sort-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`চ্যাট সাজানোর ধরন: ${activeMeta.labelBn}`}
        title={`সাজানো: ${activeMeta.labelBn}`}
        onClick={() => setOpen((prev) => !prev)}
        className={`h-10 sm:h-8 min-h-[40px] sm:min-h-[32px] px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-[12px] font-semibold whitespace-nowrap transition-colors motion-reduce:transition-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B23A55]/35 ${
          value !== 'newest'
            ? 'bg-[#FDF2F5] dark:bg-[#B23A55]/15 border-[#F3C5D1] dark:border-[#B23A55]/45 text-[#9F1239] dark:text-[#F48AA4]'
            : 'bg-white dark:bg-slate-900 border-[#E5EAF1] dark:border-slate-700 text-[#334155] dark:text-slate-200 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
        }`}
      >
        <ArrowUpDown className="w-3.5 h-3.5 shrink-0 opacity-80" strokeWidth={1.9} aria-hidden="true" />
        <span className="truncate">{activeMeta.labelBn}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 opacity-65 shrink-0 transition-transform motion-reduce:transition-none ${
            open ? 'rotate-180' : ''
          }`}
          strokeWidth={1.9}
          aria-hidden="true"
        />
      </button>

      {/* Desktop & tablet clean dropdown popover */}
      {open && (
        <div
          role="listbox"
          aria-label="ইনবক্স সাজানোর তালিকা"
          data-testid="inbox-sort-dropdown"
          className="hidden sm:block absolute right-0 top-full mt-1.5 w-60 rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-[0_10px_28px_rgba(15,23,42,0.12)] p-1.5 z-40"
        >
          <div className="px-2.5 py-1 text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
            সাজানোর নিয়ম
          </div>
          <div className="space-y-0.5">
            {INBOX_SORT_OPTIONS.map((opt) => {
              const isSelected = opt.key === value;
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-testid={`inbox-sort-option-${opt.key}`}
                  onClick={() => handleSelect(opt.key)}
                  className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 transition-colors motion-reduce:transition-none cursor-pointer ${
                    isSelected
                      ? 'bg-[#FDF2F5] dark:bg-[#B23A55]/20 text-[#9F1239] dark:text-white'
                      : 'text-[#1E293B] dark:text-slate-200 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-semibold leading-tight">
                      {opt.labelBn}
                    </span>
                    <span className="block text-[11px] text-[#64748B] dark:text-slate-400 truncate mt-0.5">
                      {opt.descriptionBn}
                    </span>
                  </span>
                  {isSelected && (
                    <Check
                      className="w-4 h-4 text-[#B23A55] dark:text-[#F48AA4] shrink-0"
                      strokeWidth={2.2}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Mobile clean bottom sheet (<640px, 360px friendly) */}
      {open && (
        <div
          className="sm:hidden fixed inset-0 z-50 flex items-end bg-slate-950/45"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="চ্যাট সাজান"
          data-testid="inbox-sort-bottom-sheet"
        >
          <div
            className="w-full rounded-t-2xl bg-white dark:bg-slate-900 border-t border-[#E5EAF1] dark:border-slate-800 px-4 pt-2.5 pb-5 shadow-2xl space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto" />
            <div className="flex items-center justify-between py-1">
              <span className="text-[14px] font-bold text-[#0F172A] dark:text-white">
                কথোপকথন সাজান
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="বন্ধ করুন"
                className="w-9 h-9 rounded-full inline-flex items-center justify-center text-[#64748B] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1">
              {INBOX_SORT_OPTIONS.map((opt) => {
                const isSelected = opt.key === value;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-testid={`inbox-sort-sheet-option-${opt.key}`}
                    onClick={() => handleSelect(opt.key)}
                    className={`w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors motion-reduce:transition-none cursor-pointer ${
                      isSelected
                        ? 'bg-[#FDF2F5] dark:bg-[#B23A55]/20 text-[#9F1239] dark:text-white'
                        : 'text-[#1E293B] dark:text-slate-200 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-semibold leading-tight">
                        {opt.labelBn}
                      </span>
                      <span className="block text-[11.5px] text-[#64748B] dark:text-slate-400 mt-0.5">
                        {opt.descriptionBn}
                      </span>
                    </span>
                    {isSelected && (
                      <Check
                        className="w-4 h-4 text-[#B23A55] dark:text-[#F48AA4] shrink-0"
                        strokeWidth={2.2}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export interface InboxConversationRowProps {
  conv: ChatBotConversation;
  isSelected: boolean;
  isRecentlyUpdated?: boolean;
  onSelect: (conv: ChatBotConversation) => void;
}

export const InboxConversationRow: React.FC<InboxConversationRowProps> = React.memo(
  ({ conv, isSelected, isRecentlyUpdated = false, onSelect }) => {
    const unreadCount = Math.max(0, Number(conv.unreadCount || 0) || 0);
    const isUnread = unreadCount > 0;
    const isUnanswered = isConversationUnanswered(conv);
    const convChannel = resolveConversationChannel(conv);
    const displayName = resolveCustomerDisplayName(conv);
    const preview = getInboxConversationPreview(conv);
    const lastActivityMs = resolveConversationLastActivityMs(conv);
    const timeLabel = formatMessengerInboxTime(lastActivityMs);
    const secondaryContact =
      conv.customerPhone || (convChannel === 'website' ? conv.visitorIp : '');

    return (
      <button
        type="button"
        data-testid={`chat-conv-row-${conv.id}`}
        data-unread={isUnread ? 'true' : 'false'}
        data-last-activity-ms={String(lastActivityMs)}
        data-no-translate="true"
        onClick={() => onSelect(conv)}
        className={`group w-full min-h-[68px] text-left px-3 py-2.5 rounded-xl border flex items-start gap-3 transition-colors duration-150 motion-reduce:transition-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B23A55]/40 ${
          isSelected
            ? 'bg-[#FDF2F5] dark:bg-[#B23A55]/18 border-[#F3C5D1] dark:border-[#B23A55]/50 shadow-[0_1px_4px_rgba(15,23,42,0.06)]'
            : isRecentlyUpdated
              ? 'bg-amber-50/75 dark:bg-amber-950/25 border-amber-200/80 dark:border-amber-800/50'
              : isUnread
                ? 'bg-[#FFF5F7] dark:bg-[#B23A55]/10 border-[#F2D5DD] dark:border-[#B23A55]/35 border-l-[3px] border-l-[#B23A55] dark:border-l-[#F48AA4] hover:bg-[#FDF0F3] dark:hover:bg-[#B23A55]/16 shadow-[0_1px_3px_rgba(178,58,85,0.06)]'
                : 'bg-white dark:bg-slate-900/80 border-transparent hover:bg-white dark:hover:bg-slate-900 hover:border-[#E5EAF1] dark:hover:border-slate-800'
        }`}
      >
        <CustomerAvatar
          conversation={conv}
          displayName={displayName}
          channel={convChannel}
          size="md"
          showChannelBadge
          unread={false}
          loading="lazy"
          className="mt-0.5"
        />

        <div className="flex-1 min-w-0">
          {/* Top line: Customer Name + Timestamp */}
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-[13.5px] leading-snug truncate flex items-center gap-1 ${
                isUnread
                  ? 'font-bold text-[#0F172A] dark:text-white'
                  : 'font-semibold text-[#1E293B] dark:text-slate-100'
              }`}
            >
              {conv.isPinned && (
                <Pin className="w-3 h-3 text-[#0F766E] shrink-0" aria-label="পিন করা" />
              )}
              <span className="truncate">{displayName}</span>
            </span>
            {timeLabel && (
              <span
                data-testid={`chat-conv-time-${conv.id}`}
                className={`text-[11px] shrink-0 tabular-nums ${
                  isUnread
                    ? 'font-semibold text-[#B23A55] dark:text-[#F48AA4]'
                    : 'font-normal text-[#64748B] dark:text-slate-400'
                }`}
              >
                {timeLabel}
              </span>
            )}
          </div>

          {/* Optional quiet phone/IP line */}
          {secondaryContact && (
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 truncate mt-0.5 tabular-nums leading-tight">
              {secondaryContact}
            </div>
          )}

          {/* Bottom line: Preview text + Unread badge or Unanswered dot */}
          <div className="flex items-center justify-between gap-2 mt-1">
            <div
              className={`flex items-center gap-1 min-w-0 text-[12px] leading-snug ${
                isUnread
                  ? 'font-bold text-[#0F172A] dark:text-white'
                  : 'font-normal text-[#475569] dark:text-slate-400'
              }`}
            >
              {preview.prefix && (
                <span className="font-semibold text-[#334155] dark:text-slate-200 shrink-0">
                  {preview.prefix}
                </span>
              )}
              {preview.mediaKind === 'voice' && (
                <Mic className="w-3.5 h-3.5 text-[#EA580C] shrink-0" aria-hidden="true" />
              )}
              {preview.mediaKind === 'photo' && (
                <ImageIcon className="w-3.5 h-3.5 text-[#EA580C] shrink-0" aria-hidden="true" />
              )}
              {preview.mediaKind === 'file' && (
                <FileText className="w-3.5 h-3.5 text-[#0F766E] shrink-0" aria-hidden="true" />
              )}
              {preview.mediaKind === 'product' && (
                <ShoppingBag className="w-3.5 h-3.5 text-[#B23A55] shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{preview.text}</span>
            </div>

            {isUnread ? (
              <span
                data-testid={`chat-conv-unread-badge-${conv.id}`}
                aria-label={`${toBanglaDigits(unreadCount)}টি অপঠিত মেসেজ`}
                className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#B23A55] text-white text-[10px] font-bold inline-flex items-center justify-center leading-none tabular-nums shrink-0"
              >
                {unreadCount > 99 ? '৯৯+' : toBanglaDigits(unreadCount)}
              </span>
            ) : isUnanswered ? (
              <span
                data-testid={`chat-conv-unanswered-dot-${conv.id}`}
                title="উত্তর বাকি"
                aria-label="উত্তর বাকি"
                className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
              />
            ) : null}
          </div>

          {(conv.customerBlocked || conv.isBlockedIp) && (
            <div className="mt-1 text-[10.5px] font-semibold text-rose-600 dark:text-rose-400">
              ব্লকড
            </div>
          )}
        </div>
      </button>
    );
  }
);

InboxConversationRow.displayName = 'InboxConversationRow';
