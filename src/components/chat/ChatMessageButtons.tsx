import React from 'react';
import {
  ExternalLink,
  MessageCircle,
  Phone,
  ShoppingBag,
} from 'lucide-react';
import type { ChatMessageButtonItem } from '../../types';
import {
  isValidButtonOpenUrl,
  normalizeBangladeshCallNumber,
} from '../../lib/chatButtonSets';

export interface ChatMessageButtonsProps {
  buttons?: ChatMessageButtonItem[] | null;
  mode: 'preview' | 'admin' | 'storefront';
  onReplyText?: (btn: ChatMessageButtonItem) => void;
  onOrderForm?: (btn: ChatMessageButtonItem) => void;
  disabled?: boolean;
  previewText?: string;
}

function getButtonIcon(action: ChatMessageButtonItem['action']) {
  if (action === 'open_link') return ExternalLink;
  if (action === 'order_form') return ShoppingBag;
  if (action === 'call') return Phone;
  return MessageCircle;
}

export const ChatMessageButtons: React.FC<ChatMessageButtonsProps> = ({
  buttons,
  mode,
  onReplyText,
  onOrderForm,
  disabled = false,
  previewText,
}) => {
  const safeButtons = Array.isArray(buttons) ? buttons.slice(0, 3) : [];
  if (safeButtons.length === 0 && !previewText) return null;

  const isPreview = mode === 'preview';
  const isAdmin = mode === 'admin';

  const buttonRowBaseCls =
    'w-full min-h-[38px] px-3 py-2 text-[12.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40';

  const renderButtonItem = (btn: ChatMessageButtonItem, idx: number) => {
    const Icon = getButtonIcon(btn.action);
    const dividerCls = idx > 0 ? 'border-t border-slate-200/90 dark:border-slate-700/80' : '';

    if (isPreview || isAdmin) {
      return (
        <div
          key={btn.id || `${idx}-${btn.label}`}
          data-testid={`chat-msg-btn-item-${idx}`}
          className={`${buttonRowBaseCls} ${dividerCls} text-[#0F766E] dark:text-teal-300 bg-white/95 dark:bg-slate-900/95 cursor-default select-none`}
          title={
            btn.action === 'reply_text'
              ? `উত্তর: ${btn.replyText || btn.label}`
              : btn.action === 'open_link'
                ? btn.url
                : btn.action === 'call'
                  ? btn.phone
                  : btn.productName || 'অর্ডার ফর্ম'
          }
        >
          <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{btn.label}</span>
        </div>
      );
    }

    // Storefront interactive tap actions
    if (btn.action === 'call') {
      const phone = normalizeBangladeshCallNumber(btn.phone);
      if (!phone) return null;
      return (
        <a
          key={btn.id || `${idx}-${btn.label}`}
          href={`tel:${phone}`}
          data-testid={`storefront-chat-btn-${idx}`}
          data-action="call"
          onClick={(e) => e.stopPropagation()}
          className={`${buttonRowBaseCls} ${dividerCls} text-[#0F766E] dark:text-teal-300 bg-white dark:bg-slate-900 hover:bg-teal-50/70 dark:hover:bg-teal-950/35 active:bg-teal-100/70 cursor-pointer`}
        >
          <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{btn.label}</span>
        </a>
      );
    }

    if (btn.action === 'open_link') {
      const safeUrl = isValidButtonOpenUrl(btn.url) ? String(btn.url).trim() : '';
      if (!safeUrl) return null;
      const isInternal = safeUrl.startsWith('/');
      return (
        <a
          key={btn.id || `${idx}-${btn.label}`}
          href={safeUrl}
          target={isInternal ? undefined : '_blank'}
          rel={isInternal ? undefined : 'noopener noreferrer'}
          data-testid={`storefront-chat-btn-${idx}`}
          data-action="open_link"
          onClick={(e) => e.stopPropagation()}
          className={`${buttonRowBaseCls} ${dividerCls} text-[#0F766E] dark:text-teal-300 bg-white dark:bg-slate-900 hover:bg-teal-50/70 dark:hover:bg-teal-950/35 active:bg-teal-100/70 cursor-pointer`}
        >
          <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{btn.label}</span>
        </a>
      );
    }

    if (btn.action === 'order_form') {
      return (
        <button
          key={btn.id || `${idx}-${btn.label}`}
          type="button"
          disabled={disabled}
          data-testid={`storefront-chat-btn-${idx}`}
          data-action="order_form"
          onClick={(e) => {
            e.stopPropagation();
            if (onOrderForm) {
              onOrderForm(btn);
            } else if (isValidButtonOpenUrl(btn.url)) {
              window.location.assign(String(btn.url).trim());
            }
          }}
          className={`${buttonRowBaseCls} ${dividerCls} text-[#0F766E] dark:text-teal-300 bg-white dark:bg-slate-900 hover:bg-teal-50/70 dark:hover:bg-teal-950/35 active:bg-teal-100/70 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
        >
          <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{btn.label}</span>
        </button>
      );
    }

    // Default: reply_text
    return (
      <button
        key={btn.id || `${idx}-${btn.label}`}
        type="button"
        disabled={disabled}
        data-testid={`storefront-chat-btn-${idx}`}
        data-action="reply_text"
        onClick={(e) => {
          e.stopPropagation();
          onReplyText?.(btn);
        }}
        className={`${buttonRowBaseCls} ${dividerCls} text-[#0F766E] dark:text-teal-300 bg-white dark:bg-slate-900 hover:bg-teal-50/70 dark:hover:bg-teal-950/35 active:bg-teal-100/70 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
      >
        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{btn.label}</span>
      </button>
    );
  };

  if (isPreview) {
    return (
      <div
        data-testid="messenger-button-template-preview"
        className="w-full max-w-[300px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden shadow-xs"
      >
        <div className="px-3.5 py-2.5 text-[13px] text-slate-900 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words bg-slate-50/80 dark:bg-slate-800/70">
          {previewText || 'মেসেজ প্রিভিউ এখানে দেখা যাবে...'}
        </div>
        {safeButtons.length > 0 && (
          <div className="border-t border-slate-200 dark:border-slate-700">
            {safeButtons.map((btn, idx) => renderButtonItem(btn, idx))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-no-swipe-reply="true"
      data-testid={isAdmin ? 'admin-chat-message-buttons' : 'storefront-chat-message-buttons'}
      className="mt-2 w-full max-w-[270px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs"
    >
      {safeButtons.map((btn, idx) => renderButtonItem(btn, idx))}
    </div>
  );
};
