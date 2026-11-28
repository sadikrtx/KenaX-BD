import React from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  PhoneCall,
  X,
  MessageCircle,
  Send,
  ExternalLink,
  Lock,
  Headphones,
} from 'lucide-react';
import { SiteSettings } from '../types';
import { useLanguage } from '../context/LanguageContext';

export type RestrictionReason = 'blocked_ip' | 'duplicate_order' | 'low_success_rate' | string;

interface OrderRestrictionModalProps {
  isOpen: boolean;
  onClose: () => void;
  reason?: RestrictionReason;
  customMessage?: string;
  siteSettings?: SiteSettings;
  customerPhone?: string;
}

export const OrderRestrictionModal: React.FC<OrderRestrictionModalProps> = ({
  isOpen,
  onClose,
  reason = 'blocked_ip',
  customMessage,
  siteSettings,
  customerPhone,
}) => {
  const { t } = useLanguage();
  if (!isOpen) return null;

  // Resolve official WhatsApp Number
  const rawWaNum =
    siteSettings?.officialWhatsAppAgentNumber ||
    siteSettings?.whatsappNumber ||
    siteSettings?.whatsappSuperAdminNumber ||
    siteSettings?.phone ||
    '+880 1887-713212';

  // Format clean international WhatsApp number digits (e.g., 8801887713212)
  let cleanWaDigits = rawWaNum.replace(/\D/g, '');
  if (cleanWaDigits.startsWith('0')) {
    cleanWaDigits = '88' + cleanWaDigits;
  } else if (!cleanWaDigits.startsWith('880') && cleanWaDigits.length === 10) {
    cleanWaDigits = '880' + cleanWaDigits;
  }

  // Pre-filled WhatsApp message
  let waMessageText = 'হ্যালো KenaX BD! আমি একটি প্রোডাক্ট অর্ডার করতে যোগাযোগ করছি।';
  if (reason === 'duplicate_order') {
    waMessageText = `হ্যালো KenaX BD! আমার মোবাইল (${customerPhone || 'আমার নম্বর'}) দিয়ে অর্ডার প্রক্রিয়া করতে সমস্যা হচ্ছে। সাহায্য করুন।`;
  } else if (reason === 'low_success_rate') {
    waMessageText = 'হ্যালো KenaX BD! আমার অর্ডারটি সরাসরি ভেরিফাই করে কনফার্ম করতে চাই।';
  } else if (reason === 'blocked_ip') {
    waMessageText = 'হ্যালো KenaX BD! আমার আইপি চেকআউট রেস্ট্রিকশন নোটিশ দেখাচ্ছে। দয়া করে আমার অর্ডারটি প্রসেস করে দিন।';
  }

  const waUrl = `https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(waMessageText)}`;

  // Messenger Link
  const rawMessenger = siteSettings?.messengerLink || 'https://m.me/kenaxbd';
  const messengerUrl = rawMessenger.startsWith('http') ? rawMessenger : `https://${rawMessenger}`;

  // Telegram Username / Link
  const rawTgBot = siteSettings?.telegramBotUsername || 'kenaxbd_bot';
  const tgUrl = rawTgBot.startsWith('http')
    ? rawTgBot
    : `https://t.me/${rawTgBot.replace('@', '')}`;

  // Phone Call Hotline
  const hotlinePhone = siteSettings?.phone || '+880 1887-713212';
  const cleanCallNumber = hotlinePhone.replace(/[^0-9+]/g, '');

  // Dynamic Titles & Descriptions based on exact Reason
  const isDuplicate = reason === 'duplicate_order';
  const isLowSuccess = reason === 'low_success_rate';

  const modalTitle = isDuplicate
    ? t('ডুপ্লিকেট অর্ডার সতর্কতা - যোগাযোগ করুন', 'Duplicate Order Notice - Contact Support')
    : isLowSuccess
    ? t('অর্ডার কনফার্মেশনের জন্য যোগাযোগ করুন', 'Contact Support to Confirm Order')
    : t('অর্ডার করতে সরাসরি যোগাযোগ করুন', 'Contact Support Directly to Order');

  const modalBadgeText = isDuplicate
    ? t('ডুপ্লিকেট অর্ডার নোটিশ', 'Duplicate Order Notice')
    : isLowSuccess
    ? t('অর্ডার ভেরিফিকেশন', 'Success Rate Verification')
    : t('অর্ডার যাচাই প্রয়োজন', 'Order Verification Needed');

  const defaultDescription = isDuplicate
    ? t(
        'আপনার প্রদানকৃত মোবাইল নম্বর থেকে ইতিমধ্যে একটি অর্ডার সিস্টেমে জমা হয়েছে। আপনি যদি একই অথবা নতুন কোনো আইটেম যোগ করতে চান, তবে দয়া করে নিচের যেকোনো উপায়ে আমাদের প্রতিনিধিকে মেসেজ বা কল দিন।',
        'An order from your mobile number has already been placed recently. If you wish to add another item or place a new order, please message or call our team via any of the channels below.'
      )
    : isLowSuccess
    ? t(
        'আপনার পূর্ববর্তী ডেলিভারি সাকসেস রেট কম অথবা তথ্য যাচাইকরণের প্রয়োজন রয়েছে। আপনার অর্ডারটি দ্রুত ম্যানুয়ালি কনফার্ম করতে অনুগ্রহ করে মেসেঞ্জার, হোয়াটসঅ্যাপ বা টেলিগ্রামে আমাদের টিমের সাথে যোগাযোগ করুন।',
        'Your delivery verification requires manual confirmation. To quickly confirm your order, please reach out to our team via WhatsApp, Messenger, or Telegram.'
      )
    : t(
        'আপনার এলাকা বা নেটওয়ার্ক থেকে সরাসরি অর্ডার সাময়িকভাবে সীমিত রয়েছে। আপনার পছন্দের পণ্যটির অর্ডার খুব সহজেই সম্পন্ন করতে নিচের যেকোনো মাধ্যমে আমাদের সাপোর্ট টিমে সরাসরি যোগাযোগ করুন।',
        'Direct checkout from your network is temporarily restricted. Please contact our support team through any of the channels below to complete your order right away.'
      );

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-[#1B1B1B]/60 backdrop-blur-xs">
      <div className="relative w-full max-w-lg bg-white rounded-xl shadow-[0_4px_20px_-4px_rgba(27,27,27,0.14)] border border-[#EDE7DD] overflow-hidden text-[#1B1B1B] my-auto">
        {/* Header */}
        <div className="relative px-5 py-5 bg-[#0E6B5C] text-white">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
            title={t('বন্ধ করুন', 'Close')}
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-start gap-3.5 pr-8">
            <div className="p-2.5 bg-white/15 rounded-xl text-[#E9A426] shrink-0">
              {isDuplicate ? (
                <AlertTriangle className="w-6 h-6" />
              ) : isLowSuccess ? (
                <Lock className="w-6 h-6" />
              ) : (
                <ShieldAlert className="w-6 h-6" />
              )}
            </div>
            <div>
              <span className="inline-block px-2 py-0.5 mb-1 text-[10px] font-bold uppercase tracking-wider bg-[#E9A426] text-[#1B1B1B] rounded-md">
                {modalBadgeText}
              </span>
              <h3 className="sf-serif text-lg sm:text-xl font-bold tracking-tight text-white leading-snug">
                {modalTitle}
              </h3>
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 sm:p-6 space-y-5 max-h-[75vh] overflow-y-auto bg-[#FAF6F0]">
          {/* Explanatory Message Box */}
          <div className="p-4 rounded-xl bg-white border border-[#EDE7DD] text-[#1B1B1B] text-sm leading-relaxed space-y-2">
            <p className="font-medium text-[#5C5A57]">{customMessage || defaultDescription}</p>
            <p className="text-xs font-semibold text-[#0E6B5C] flex items-center gap-1.5">
              <Headphones className="w-4 h-4 shrink-0" />
              <span>
                {t(
                  'নিচের যেকোনো একটি মাধ্যমে যোগাযোগ করলেই আপনার অর্ডার কনফার্ম করে দেয়া হবে:',
                  'Contact us through any of the options below and we will confirm your order:'
                )}
              </span>
            </p>
          </div>

          {/* Action Contact Buttons Grid */}
          <div className="space-y-2.5">
            {/* 1. WhatsApp Button (Primary) */}
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between p-3.5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="text-sm font-bold flex items-center gap-1.5">
                    <span>{t('WhatsApp এ অর্ডার করতে মেসেজ দিন', 'Message on WhatsApp to Order')}</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                  </div>
                  <div className="text-xs text-white/80 font-medium">
                    {t('হোয়াটসঅ্যাপ নম্বর:', 'WhatsApp Number:')} {rawWaNum}
                  </div>
                </div>
              </div>
              <span className="px-3 py-1 text-xs font-semibold bg-white/15 rounded-xl shrink-0">
                {t('মেসেজ পাঠান', 'Message')}
              </span>
            </a>

            {/* 2. Facebook Messenger Button (Secondary Teal Outline) */}
            <a
              href={messengerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between p-3.5 rounded-xl bg-white hover:bg-[#ECF5F3] border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#ECF5F3] flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5 text-[#0E6B5C]" />
                </div>
                <div>
                  <div className="text-sm font-bold flex items-center gap-1.5">
                    <span>{t('Facebook Messenger এ কথা বলুন', 'Chat on Facebook Messenger')}</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                  </div>
                  <div className="text-xs text-[#5C5A57] font-medium">
                    {t('KenaX BD অফিশিয়াল পেজ', 'KenaX BD Official Page')}
                  </div>
                </div>
              </div>
              <span className="px-3 py-1 text-xs font-semibold bg-[#ECF5F3] rounded-xl shrink-0">
                {t('কথা বলুন', 'Chat')}
              </span>
            </a>

            {/* 3. Telegram Contact Button (Secondary Teal Outline) */}
            <a
              href={tgUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between p-3.5 rounded-xl bg-white hover:bg-[#ECF5F3] border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#ECF5F3] flex items-center justify-center shrink-0">
                  <Send className="w-5 h-5 text-[#0E6B5C]" />
                </div>
                <div>
                  <div className="text-sm font-bold flex items-center gap-1.5">
                    <span>{t('Telegram এ নক দিন', 'Message on Telegram')}</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                  </div>
                  <div className="text-xs text-[#5C5A57] font-medium">
                    @{rawTgBot.replace('@', '')}
                  </div>
                </div>
              </div>
              <span className="px-3 py-1 text-xs font-semibold bg-[#ECF5F3] rounded-xl shrink-0">
                {t('মেসেজ', 'Message')}
              </span>
            </a>
          </div>

          {/* Hotline Phone Call Alternative */}
          <div className="p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200">
                <PhoneCall className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                  {t('নতুবা সরাসরি কল করুন', 'Or call us directly')}
                </p>
                <p className="text-sm font-black text-slate-900 dark:text-slate-100">
                  {hotlinePhone}
                </p>
              </div>
            </div>
            <a
              href={`tel:${cleanCallNumber}`}
              className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-bold transition-all shrink-0 active:scale-95"
            >
              {t('কল করুন', 'Call Now')}
            </a>
          </div>

          {/* Close Action */}
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs transition-colors cursor-pointer text-center"
          >
            {t('ঠিক আছে, বন্ধ করুন', 'Close')}
          </button>
        </div>
      </div>
    </div>
  );
};
