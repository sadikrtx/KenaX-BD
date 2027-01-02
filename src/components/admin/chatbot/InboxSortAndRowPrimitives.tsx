import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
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
  resolveConversationLastActivityMs,
  type InboxSortKey,
} from '../../../lib/inboxSortFilterHelpers';
import { resolveCustomerPresence } from '../../../lib/inboxPresenceAndTime';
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
        className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center transition-colors motion-reduce:transition-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B23A55]/35 ${
          value !== 'newest'
            ? 'bg-[#FDF2F5] dark:bg-[#B23A55]/18 border-[#F3C5D1] dark:border-[#B23A55]/45 text-[#9F1239] dark:text-[#F48AA4]'
            : 'bg-white dark:bg-slate-900 border-[#E5EAF1] dark:border-slate-700 text-[#475569] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
        }`}
      >
        <ArrowUpDown className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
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
  isCustomerTyping?: boolean;
  onSelect: (conv: ChatBotConversation) => void;
}

export const InboxConversationRow: React.FC<InboxConversationRowProps> = React.memo(
  ({ conv, isSelected, isRecentlyUpdated = false, isCustomerTyping = false, onSelect }) => {
    const unreadCount = Math.max(0, Number(conv.unreadCount || 0) || 0);
    const isUnread = unreadCount > 0;
    const convChannel = resolveConversationChannel(conv);
    const displayName = resolveCustomerDisplayName(conv);
    const preview = getInboxConversationPreview(conv);
    const lastActivityMs = resolveConversationLastActivityMs(conv);
    const timeLabel = formatMessengerInboxTime(lastActivityMs);
    const presence = resolveCustomerPresence(conv);

    return (
      <button
        type="button"
        data-testid={`chat-conv-row-${conv.id}`}
        data-unread={isUnread ? 'true' : 'false'}
        data-active={presence.isActive ? 'true' : 'false'}
        data-last-activity-ms={String(lastActivityMs)}
        data-no-translate="true"
        title={presence.tooltipBn || undefined}
        onClick={() => onSelect(conv)}
        className={`group w-full min-h-[72px] text-left px-3.5 py-3 border-b border-[#EEF2F7] dark:border-slate-800/80 flex items-center gap-3.5 transition-colors duration-150 motion-reduce:transition-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40 ${
          isSelected
            ? 'bg-[#FDF2F5] dark:bg-[#B23A55]/18'
            : isRecentlyUpdated
              ? 'bg-amber-50/70 dark:bg-amber-950/25'
              : isUnread
                ? 'bg-[#FFF7F9] dark:bg-[#B23A55]/10 hover:bg-[#FDF0F3] dark:hover:bg-[#B23A55]/16'
                : 'bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/60'
        }`}
      >
        <CustomerAvatar
          conversation={conv}
          displayName={displayName}
          channel={convChannel}
          size="lg"
          showChannelBadge
          unread={false}
          active={presence.isActive}
          activeTooltip={presence.tooltipBn}
          loading="lazy"
          className="shrink-0"
        />

        <div className="flex-1 min-w-0">
          {/* Top line: Customer Name (bold 15px) + Time on right */}
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-[15px] leading-snug truncate flex items-center gap-1.5 min-w-0 ${
                isUnread
                  ? 'font-bold text-[#0F172A] dark:text-white'
                  : 'font-semibold text-[#1E293B] dark:text-slate-100'
              }`}
            >
              {conv.isPinned && (
                <Pin className="w-3.5 h-3.5 text-[#0F766E] shrink-0" aria-label="পিন করা" />
              )}
              <span className="truncate">{displayName}</span>
            </span>

            <div className="flex items-center gap-1.5 shrink-0">
              {timeLabel && (
                <span
                  data-testid={`chat-conv-time-${conv.id}`}
                  className={`text-[11.5px] tabular-nums ${
                    isUnread
                      ? 'font-bold text-[#B23A55] dark:text-[#F48AA4]'
                      : 'font-normal text-[#64748B] dark:text-slate-400'
                  }`}
                >
                  {timeLabel}
                </span>
              )}
            </div>
          </div>

          {/* Bottom line: 1-line readable preview + Unread dot/badge & tiny AI/human dot */}
          <div className="flex items-center justify-between gap-2 mt-1">
            <div
              className={`flex items-center gap-1 min-w-0 text-[13px] leading-snug ${
                isCustomerTyping
                  ? 'font-semibold text-[#0F766E] dark:text-teal-400'
                  : isUnread
                    ? 'font-semibold text-[#0F172A] dark:text-white'
                    : 'font-normal text-[#64748B] dark:text-slate-400'
              }`}
            >
              {isCustomerTyping ? (
                <span
                  data-testid={`chat-conv-typing-${conv.id}`}
                  className="inline-flex items-center gap-1.5 min-w-0"
                >
                  <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E] dark:bg-teal-400 animate-bounce" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E] dark:bg-teal-400 animate-bounce [animation-delay:0.15s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E] dark:bg-teal-400 animate-bounce [animation-delay:0.3s]" />
                  </span>
                  <span className="truncate">লিখছেন...</span>
                </span>
              ) : (
                <>
                  {preview.prefix && (
                    <span
                      className={`shrink-0 ${
                        isUnread
                          ? 'font-bold text-[#0F172A] dark:text-slate-100'
                          : 'font-medium text-[#475569] dark:text-slate-300'
                      }`}
                    >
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
                </>
              )}
            </div>

            {isUnread && (
              <div className="flex items-center shrink-0">
                <span
                  data-testid={`chat-conv-unread-badge-${conv.id}`}
                  aria-label={`${toBanglaDigits(unreadCount)}টি অপঠিত মেসেজ`}
                  className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#B23A55] text-white text-[10px] font-bold inline-flex items-center justify-center leading-none tabular-nums"
                >
                  {unreadCount > 99 ? '৯৯+' : toBanglaDigits(unreadCount)}
                </span>
              </div>
            )}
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
