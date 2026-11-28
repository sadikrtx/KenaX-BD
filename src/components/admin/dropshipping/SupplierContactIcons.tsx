import React from 'react';
import { Globe, Mail } from 'lucide-react';
import {
  buildWhatsAppChatUrl,
  getSafeExternalHref,
} from '../../../utils/supplierContactUtils';

export interface SupplierContactLinksProps {
  websiteUrl?: string;
  facebookUrl?: string;
  whatsapp?: string;
  messengerUrl?: string;
  email?: string;
  variant?: 'card' | 'detail';
  showEmail?: boolean;
  className?: string;
}

export const FacebookIconSvg: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="currentColor"
      d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.236 2.686.236v2.971H15.83c-1.491 0-1.956.93-1.956 1.886v2.267h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z"
    />
  </svg>
);

export const WhatsAppIconSvg: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="currentColor"
      d="M12.031 2C6.508 2 2.016 6.492 2.016 12.016c0 1.766.461 3.492 1.336 5.016L2 22l5.094-1.336a9.97 9.97 0 004.937 1.305h.004c5.523 0 10.015-4.492 10.015-10.016C22.05 6.492 17.555 2 12.031 2zm5.828 14.227c-.246.691-1.43 1.32-1.984 1.402-.508.074-1.148.105-1.852-.117-.426-.137-.973-.316-1.672-.621-2.945-1.273-4.867-4.242-5.016-4.441-.148-.195-1.2-1.594-1.2-3.043 0-1.449.758-2.164 1.027-2.457.27-.293.59-.367.785-.367.195 0 .391.004.562.012.18.008.422-.07.66.504.246.594.836 2.043.91 2.191.074.148.121.32.023.516-.098.195-.148.316-.293.488-.148.172-.309.383-.441.516-.148.148-.301.309-.129.605.172.297.766 1.266 1.645 2.047 1.133 1.008 2.086 1.32 2.383 1.469.297.148.469.125.641-.074.172-.199.738-.863.938-1.156.195-.293.391-.246.66-.148.27.098 1.719.812 2.016.961.297.148.492.223.566.344.074.125.074.715-.172 1.406z"
    />
  </svg>
);

export const MessengerIconSvg: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="currentColor"
      d="M12 0C5.373 0 0 4.974 0 11.111c0 3.497 1.745 6.616 4.472 8.652V24l4.086-2.242c1.09.301 2.246.464 3.442.464 6.627 0 12-4.974 12-11.111S18.627 0 12 0zm1.191 14.963l-3.055-3.26-5.963 3.26L10.732 8l3.131 3.26L19.752 8l-6.561 6.963z"
    />
  </svg>
);

export const SupplierContactLinks: React.FC<SupplierContactLinksProps> = ({
  websiteUrl,
  facebookUrl,
  whatsapp,
  messengerUrl,
  email,
  variant = 'card',
  showEmail = false,
  className = '',
}) => {
  const safeWebsite = getSafeExternalHref(websiteUrl);
  const safeFacebook = getSafeExternalHref(facebookUrl);
  const safeWhatsApp = buildWhatsAppChatUrl(whatsapp);
  const safeMessenger = getSafeExternalHref(messengerUrl);
  const trimmedEmail = String(email || '').trim();
  const hasValidEmail = showEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);

  const hasAnyLink = Boolean(
    safeWebsite || safeFacebook || safeWhatsApp || safeMessenger || hasValidEmail
  );
  if (!hasAnyLink) return null;

  const stopProp = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  if (variant === 'detail') {
    return (
      <div className={`flex flex-wrap items-center gap-2 ${className}`}>
        {safeWebsite && (
          <a
            href={safeWebsite}
            target="_blank"
            rel="noopener noreferrer"
            onClick={stopProp}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0F766E]/10 hover:bg-[#0F766E]/15 text-[#0F766E] border border-[#0F766E]/25 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            title="ওয়েবসাইট খুলুন"
            aria-label="ওয়েবসাইট খুলুন"
          >
            <Globe className="w-4 h-4 shrink-0" />
            <span>ওয়েবসাইট</span>
          </a>
        )}
        {safeFacebook && (
          <a
            href={safeFacebook}
            target="_blank"
            rel="noopener noreferrer"
            onClick={stopProp}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#1877F2]/10 hover:bg-[#1877F2]/15 text-[#1877F2] border border-[#1877F2]/25 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            title="Facebook পেজ খুলুন"
            aria-label="Facebook পেজ খুলুন"
          >
            <FacebookIconSvg className="w-4 h-4 shrink-0" />
            <span>Facebook</span>
          </a>
        )}
        {safeWhatsApp && (
          <a
            href={safeWhatsApp}
            target="_blank"
            rel="noopener noreferrer"
            onClick={stopProp}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#25D366]/12 hover:bg-[#25D366]/20 text-emerald-700 dark:text-emerald-300 border border-[#25D366]/35 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            title="WhatsApp চ্যাট খুলুন"
            aria-label="WhatsApp চ্যাট খুলুন"
          >
            <WhatsAppIconSvg className="w-4 h-4 shrink-0 text-[#25D366]" />
            <span>WhatsApp</span>
          </a>
        )}
        {safeMessenger && (
          <a
            href={safeMessenger}
            target="_blank"
            rel="noopener noreferrer"
            onClick={stopProp}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0084FF]/10 hover:bg-[#0084FF]/15 text-[#0084FF] border border-[#0084FF]/25 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            title="Messenger খুলুন"
            aria-label="Messenger খুলুন"
          >
            <MessengerIconSvg className="w-4 h-4 shrink-0" />
            <span>Messenger</span>
          </a>
        )}
        {hasValidEmail && (
          <a
            href={`mailto:${trimmedEmail}`}
            onClick={stopProp}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            title={`ইমেইল: ${trimmedEmail}`}
            aria-label="ইমেইল পাঠান"
          >
            <Mail className="w-4 h-4 shrink-0 text-slate-600" />
            <span>{trimmedEmail}</span>
          </a>
        )}
      </div>
    );
  }

  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 ${className}`}
      onClick={stopProp}
    >
      {safeWebsite && (
        <a
          href={safeWebsite}
          target="_blank"
          rel="noopener noreferrer"
          onClick={stopProp}
          title="ওয়েবসাইট"
          aria-label="ওয়েবসাইট খুলুন"
          className="w-8 h-8 rounded-lg bg-[#0F766E]/10 hover:bg-[#0F766E]/20 text-[#0F766E] border border-[#0F766E]/20 inline-flex items-center justify-center transition-colors"
        >
          <Globe className="w-4 h-4" />
        </a>
      )}
      {safeFacebook && (
        <a
          href={safeFacebook}
          target="_blank"
          rel="noopener noreferrer"
          onClick={stopProp}
          title="Facebook"
          aria-label="Facebook খুলুন"
          className="w-8 h-8 rounded-lg bg-[#1877F2]/10 hover:bg-[#1877F2]/20 text-[#1877F2] border border-[#1877F2]/20 inline-flex items-center justify-center transition-colors"
        >
          <FacebookIconSvg className="w-4 h-4" />
        </a>
      )}
      {safeWhatsApp && (
        <a
          href={safeWhatsApp}
          target="_blank"
          rel="noopener noreferrer"
          onClick={stopProp}
          title="WhatsApp"
          aria-label="WhatsApp চ্যাট খুলুন"
          className="w-8 h-8 rounded-lg bg-[#25D366]/12 hover:bg-[#25D366]/22 text-[#128C7E] dark:text-[#25D366] border border-[#25D366]/25 inline-flex items-center justify-center transition-colors"
        >
          <WhatsAppIconSvg className="w-4 h-4 text-[#25D366]" />
        </a>
      )}
      {safeMessenger && (
        <a
          href={safeMessenger}
          target="_blank"
          rel="noopener noreferrer"
          onClick={stopProp}
          title="Messenger"
          aria-label="Messenger খুলুন"
          className="w-8 h-8 rounded-lg bg-[#0084FF]/10 hover:bg-[#0084FF]/20 text-[#0084FF] border border-[#0084FF]/20 inline-flex items-center justify-center transition-colors"
        >
          <MessengerIconSvg className="w-4 h-4" />
        </a>
      )}
    </div>
  );
};
