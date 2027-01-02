import React, { useState } from 'react';
import { CalendarClock, Check, Copy, ExternalLink, Tag } from 'lucide-react';
import type { ChatOfferCardSnapshot } from '../../types';
import { buildOfferOrderHref } from '../../lib/chatBotOfferCards';
import { buildOrderFormUrl } from '../../lib/messengerOrderForm';
import { toBanglaDigits } from '../../utils/formatters';

interface ChatOfferCardProps {
  card: ChatOfferCardSnapshot;
  mode?: 'preview' | 'admin' | 'storefront';
  conversationId?: string;
  channel?: 'messenger' | 'website' | 'whatsapp';
  onOrderOffer?: (card: ChatOfferCardSnapshot) => void;
  className?: string;
}

const FONT_STACK_BN_FIRST = "font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif]";

export const ChatOfferCard: React.FC<ChatOfferCardProps> = ({
  card,
  mode = 'storefront',
  conversationId,
  channel,
  onOrderOffer,
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const hasBanner = Boolean(
    card.bannerImage &&
      !imgFailed &&
      /^(https?:\/\/|data:image\/|\/)/i.test(card.bannerImage.trim())
  );

  const href = card.couponCode
    ? buildOrderFormUrl({
        coupon: card.couponCode,
        conv: conversationId,
        channel: channel || 'messenger',
        src: 'offer_card',
      })
    : card.ctaUrl || buildOfferOrderHref(card.couponCode);

  const handleCopyCode = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!card.couponCode) return;
    try {
      await navigator.clipboard.writeText(card.couponCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const handleOrderClick = (e: React.MouseEvent) => {
    if (mode === 'preview') {
      e.preventDefault();
      return;
    }
    if (mode === 'storefront' && onOrderOffer) {
      e.preventDefault();
      onOrderOffer(card);
    }
  };

  return (
    <div
      data-testid="chat-offer-card"
      className={`${FONT_STACK_BN_FIRST} w-full max-w-[268px] rounded-2xl overflow-hidden border border-orange-200/80 dark:border-orange-900/60 bg-white dark:bg-slate-900 shadow-[0_2px_10px_rgba(15,23,42,0.06)] ${className}`}
    >
      {/* Banner Image or clean fallback */}
      <div className="relative w-full aspect-[16/9] overflow-hidden bg-gradient-to-br from-[#FFF7ED] via-[#FFEDD5] to-[#FED7AA]/70 dark:from-slate-800 dark:via-orange-950/50 dark:to-slate-900 border-b border-orange-100 dark:border-slate-800">
        {hasBanner ? (
          <img
            src={card.bannerImage}
            alt={card.title}
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 px-3 text-center">
            <Tag className="w-6 h-6 text-[#EA580C] dark:text-orange-400" strokeWidth={1.9} />
            <span className="text-[20px] font-extrabold text-[#C2410C] dark:text-orange-300 leading-tight">
              {card.discountLabel}
            </span>
          </div>
        )}
      </div>

      {/* Content */}
      <div className="p-3 space-y-2.5">
        <div className="space-y-0.5">
          <h4 className="text-[13.5px] font-bold text-[#0F172A] dark:text-white leading-snug line-clamp-2">
            {card.title}
          </h4>
          <p className="text-[12.5px] font-semibold text-[#C2410C] dark:text-orange-300">
            {card.discountLabel}
            {typeof card.minSpend === 'number' && card.minSpend > 0
              ? ` · ন্যূনতম ৳${toBanglaDigits(card.minSpend.toLocaleString('en-US'))}`
              : ''}
          </p>
        </div>

        {/* Coupon Code Row */}
        {card.couponCode && (
          <div className="rounded-xl bg-[#F8FAFC] dark:bg-slate-800/80 border border-dashed border-[#CBD5E1] dark:border-slate-600 px-2.5 py-1.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="block text-[10px] font-medium text-[#64748B] dark:text-slate-400 leading-none">
                কুপন কোড
              </span>
              <span
                data-testid="chat-offer-card-code"
                className="text-[13px] font-mono font-bold text-[#0F172A] dark:text-white tracking-wide"
              >
                {card.couponCode}
              </span>
            </div>
            {mode !== 'preview' && (
              <button
                type="button"
                onClick={(e) => void handleCopyCode(e)}
                aria-label={`${card.couponCode} কোড কপি করুন`}
                className="h-7 px-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-semibold text-[#334155] dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    <span className="text-emerald-700 dark:text-emerald-400">কপি</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>কপি</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}

        {/* Expiry */}
        {card.expiryLabel && (
          <div className="flex items-center gap-1.5 text-[11.5px] text-[#64748B] dark:text-slate-400">
            <CalendarClock className="w-3.5 h-3.5 shrink-0" />
            <span>{card.expiryLabel}</span>
          </div>
        )}

        {/* CTA */}
        {mode === 'admin' ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="chat-offer-card-cta"
            className="w-full min-h-[38px] px-3 rounded-xl bg-gradient-to-r from-[#F97316] via-[#EA580C] to-[#D9480F] hover:from-[#FB923C] hover:to-[#C2410C] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all"
          >
            <span>{card.ctaLabel || 'অর্ডার করুন'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        ) : mode === 'preview' ? (
          <div
            data-testid="chat-offer-card-cta"
            className="w-full min-h-[38px] px-3 rounded-xl bg-gradient-to-r from-[#F97316] via-[#EA580C] to-[#D9480F] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 select-none"
          >
            <span>{card.ctaLabel || 'অর্ডার করুন'}</span>
          </div>
        ) : (
          <a
            href={href}
            onClick={handleOrderClick}
            data-testid="chat-offer-card-cta"
            className="w-full min-h-[38px] px-3 rounded-xl bg-gradient-to-r from-[#F97316] via-[#EA580C] to-[#D9480F] hover:from-[#FB923C] hover:to-[#C2410C] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer"
          >
            <span>{card.ctaLabel || 'অর্ডার করুন'}</span>
          </a>
        )}
      </div>
    </div>
  );
};
