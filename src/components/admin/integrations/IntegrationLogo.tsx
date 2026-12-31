import React, { useEffect, useState } from 'react';
import {
  SiWhatsapp,
  SiTelegram,
  SiGmail,
  SiMailchimp,
  SiMessenger,
  SiFirebase,
  SiMeta,
  SiTiktok,
  SiGoogle,
  SiGooglegemini,
  SiCloudinary,
  SiGoogledrive,
  SiCloudflare,
  SiResend,
} from 'react-icons/si';
import {
  Bot,
  CreditCard,
  Database,
  Globe,
  Image as ImageIcon,
  MessageSquareText,
  Plug,
  PowerOff,
  Shield,
  Sparkles,
  Truck,
  Webhook,
} from 'lucide-react';

export interface IntegrationLogoProps {
  id: string;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | number;
  uniform?: boolean;
  className?: string;
}

export const CUSTOM_SECTION_ICON_OPTIONS: Array<{ key: string; labelBn: string }> = [
  { key: 'plug', labelBn: 'প্লাগ' },
  { key: 'webhook', labelBn: 'ওয়েবহুক' },
  { key: 'truck', labelBn: 'কুরিয়ার' },
  { key: 'credit_card', labelBn: 'পেমেন্ট' },
  { key: 'message', labelBn: 'যোগাযোগ' },
  { key: 'bot', labelBn: 'AI বট' },
  { key: 'globe', labelBn: 'ওয়েব / অ্যাডস' },
  { key: 'shield', labelBn: 'নিরাপত্তা' },
  { key: 'database', labelBn: 'ডেটা' },
  { key: 'sparkles', labelBn: 'অটোমেশন' },
];

const SIZE_CLASSES: Record<
  'xs' | 'sm' | 'md' | 'lg',
  { box: string; wideBox: string; icon: string }
> = {
  xs: { box: 'w-5 h-5 rounded-md', wideBox: 'w-7 h-5 rounded-md px-0.5', icon: 'w-3 h-3' },
  sm: { box: 'w-9 h-9 rounded-xl', wideBox: 'w-14 h-9 rounded-xl px-1.5 py-1', icon: 'w-5 h-5' },
  md: { box: 'w-11 h-11 rounded-xl', wideBox: 'w-[72px] h-11 rounded-xl px-1.5 py-1', icon: 'w-6 h-6' },
  lg: { box: 'w-12 h-12 rounded-2xl', wideBox: 'w-20 h-12 rounded-2xl px-2 py-1.5', icon: 'w-7 h-7' },
};

function resolveLogoSizeKey(size: IntegrationLogoProps['size']): 'xs' | 'sm' | 'md' | 'lg' {
  if (typeof size === 'number') {
    if (size <= 22) return 'xs';
    if (size <= 36) return 'sm';
    if (size <= 46) return 'md';
    return 'lg';
  }
  if (size === 'xs' || size === 'sm' || size === 'md' || size === 'lg') return size;
  return 'md';
}

const OFFICIAL_IMAGE_LOGOS: Record<
  string,
  { src: string; wide?: boolean; paddingClass?: string }
> = {
  bkash: { src: '/assets/aistudio/bkash_dc5c2426.png', paddingClass: 'p-1.5' },
  nagad: { src: '/assets/aistudio/nagad_f64fb5c7.png', wide: true },
  rocket: { src: '/assets/aistudio/rocket_8bf7ff54.png', wide: true },
  sslcommerz: { src: '/assets/aistudio/sslcommerz_5ea070d9.png', wide: true },
  shurjopay: { src: '/assets/aistudio/shurjopay_8655de17.png', wide: true },
  aamarpay: { src: '/assets/aistudio/aamarpay_7fe2f829.png', wide: true },
  steadfast: { src: '/assets/aistudio/steadfast_e3a08660.png', wide: true },
  payverify: { src: '/assets/aistudio/pay-verify-icon-transparent__1__152f91a2.png', paddingClass: 'p-1' },
  claude: { src: '/assets/aistudio/claude_7e38b5ab.png', paddingClass: 'p-1.5' },
  anthropic: { src: '/assets/aistudio/claude_7e38b5ab.png', paddingClass: 'p-1.5' },
  muse: { src: '/assets/aistudio/claude_7e38b5ab.png', paddingClass: 'p-2' },
  xadik_ai: {
    src: '/assets/aistudio/d681f3163512e0d81fa850a0762e56192343d9122f64fb89eaa9cbe0b044f650_d681f316.png',
    paddingClass: 'p-1',
  },
};

/**
 * Renders official brand logos (attached official brand images + Simple Icons) with ZERO letter tiles.
 */
export const IntegrationLogo: React.FC<IntegrationLogoProps> = ({
  id,
  name,
  size = 'md',
  uniform = false,
  className = '',
}) => {
  const key = String(id || '').trim().toLowerCase();
  const sz = SIZE_CLASSES[resolveLogoSizeKey(size)];
  const officialImg = OFFICIAL_IMAGE_LOGOS[key];
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [officialImg?.src]);

  if (officialImg && !imgError) {
    const boxCls =
      uniform || !officialImg.wide
        ? `${sz.box} ${officialImg.paddingClass || 'p-1.5'}`
        : sz.wideBox;
    return (
      <div
        className={`${boxCls} bg-white dark:bg-white kx-preserve-light border border-stone-200/80 dark:border-stone-700/70 flex items-center justify-center shrink-0 shadow-2xs overflow-hidden ${className}`}
        aria-hidden="true"
      >
        <img
          src={officialImg.src}
          alt={name || ''}
          decoding="async"
          draggable={false}
          onError={() => setImgError(true)}
          className="max-w-full max-h-full w-auto h-auto object-contain select-none pointer-events-none"
        />
      </div>
    );
  }

  if (officialImg && imgError) {
    if (key === 'claude' || key === 'anthropic') {
      return (
        <div
          className={`${sz.box} bg-[#FAF4EE] border border-[#EED9C8] flex items-center justify-center shrink-0 shadow-2xs ${className}`}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className={sz.icon} fill="none">
            <path
              d="M12 3L13.9 9.1L20 7.2L15.4 11.8L20.5 15.6L14.2 15L14.6 21.2L11.2 15.8L6.2 19.6L8.4 13.7L2.5 11.5L8.9 10.2L8.1 3.9L11.6 9.1L12 3Z"
              fill="#D97757"
            />
          </svg>
        </div>
      );
    }
    if (key === 'xadik_ai') {
      return (
        <div
          className={`${sz.box} bg-[#0F766E] text-white border border-[#0F766E] flex items-center justify-center shrink-0 shadow-2xs ${className}`}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className={sz.icon} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 5l14 14M19 5L5 19" />
            <circle cx="12" cy="12" r="2.2" fill="#F2A007" stroke="none" />
          </svg>
        </div>
      );
    }
    if (key === 'muse') {
      return (
        <div
          className={`${sz.box} bg-violet-600/10 border border-violet-200/70 flex items-center justify-center shrink-0 shadow-2xs ${className}`}
          aria-hidden="true"
        >
          <Sparkles className={sz.icon} color="#7C3AED" />
        </div>
      );
    }
  }

  const wrap = (bgClass: string, children: React.ReactNode) => (
    <div
      className={`${sz.box} ${bgClass} border border-stone-200/70 dark:border-stone-700/70 flex items-center justify-center shrink-0 shadow-2xs ${className}`}
      aria-hidden="true"
    >
      {children}
    </div>
  );

  switch (key) {
    case 'whatsapp':
      return wrap('bg-[#25D366]/10', <SiWhatsapp className={sz.icon} color="#25D366" />);

    case 'telegram':
      return wrap('bg-[#26A5E4]/10', <SiTelegram className={sz.icon} color="#26A5E4" />);

    case 'gmail':
      return wrap('bg-[#EA4335]/10', <SiGmail className={sz.icon} color="#EA4335" />);

    case 'resend':
      return wrap('bg-stone-900 text-white', <SiResend className={sz.icon} color="#FFFFFF" />);

    case 'mailchimp':
      return wrap('bg-[#FFE01B]/25', <SiMailchimp className={sz.icon} color="#1C1917" />);

    case 'messenger':
      return wrap('bg-[#0084FF]/10', <SiMessenger className={sz.icon} color="#0084FF" />);

    case 'fcm_push':
      return wrap('bg-[#FFCA28]/15', <SiFirebase className={sz.icon} color="#F57C00" />);

    case 'meta_ads':
    case 'meta_catalogue':
      return wrap('bg-[#0668E1]/10', <SiMeta className={sz.icon} color="#0668E1" />);

    case 'tiktok_ads':
      return wrap('bg-stone-950 text-white', <SiTiktok className={sz.icon} color="#FFFFFF" />);

    case 'google_ads':
      return wrap('bg-white', <SiGoogle className={sz.icon} color="#4285F4" />);

    case 'gemini':
    case 'gemini_ai':
      return wrap('bg-[#4E82EE]/10', <SiGooglegemini className={sz.icon} color="#4E82EE" />);

    case 'kenax':
    case 'kenax_ai':
    case 'kenax_default':
      return wrap('bg-[#0F766E]/10', <Bot className={sz.icon} color="#0F766E" />);

    case 'grok':
    case 'xai_grok':
      return wrap(
        'bg-slate-900 text-white',
        <svg viewBox="0 0 24 24" className={sz.icon} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <path d="M4 4l16 16M20 4L4 20" />
        </svg>
      );

    case 'muse_ai':
    case 'muse_custom':
    case 'custom':
      return wrap('bg-violet-600/10', <Sparkles className={sz.icon} color="#7C3AED" />);

    case 'off':
    case 'power_off':
    case 'brain-off':
      return wrap('bg-slate-100 dark:bg-slate-800 text-slate-600', <PowerOff className={sz.icon} color="#64748B" />);

    case 'openai':
      return wrap(
        'bg-emerald-950 text-white',
        <svg viewBox="0 0 24 24" className={sz.icon} fill="currentColor">
          <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z" />
        </svg>
      );

    case 'cloudinary':
      return wrap('bg-[#3448C5]/10', <SiCloudinary className={sz.icon} color="#3448C5" />);

    case 'google_drive':
      return wrap('bg-white', <SiGoogledrive className={sz.icon} color="#0F9D58" />);

    case 'turnstile':
      return wrap('bg-[#F38020]/10', <SiCloudflare className={sz.icon} color="#F38020" />);

    case 'upay':
      return (
        <div
          className={`${sz.wideBox} bg-white dark:bg-white kx-preserve-light border border-stone-200/80 dark:border-stone-700/70 flex items-center justify-center shrink-0 shadow-2xs overflow-hidden ${className}`}
          aria-hidden="true"
        >
          <svg viewBox="0 0 72 28" className="max-w-full max-h-full w-auto h-5 block" role="img" aria-hidden="true">
            <rect x="4" y="4.5" width="19" height="19" rx="5" fill="#00529B" />
            <path
              fill="#FFD100"
              d="M9.2 9.5h2.9v5.4c0 1.3.7 2.1 1.8 2.1s1.8-.8 1.8-2.1V9.5h2.9v5.6c0 2.9-1.9 4.7-4.7 4.7s-4.7-1.8-4.7-4.7V9.5Z"
            />
            <text
              x="27.5"
              y="18.5"
              fill="#00529B"
              fontSize="13.5"
              fontWeight="800"
              fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
              letterSpacing="-0.2"
            >
              upay
            </text>
          </svg>
        </div>
      );

    case 'pathao':
      // Pathao crimson speed-wing emblem
      return wrap(
        'bg-[#E11D48]/12',
        <svg viewBox="0 0 32 32" className={sz.icon} fill="none">
          <path d="M5 20.5L18.5 6.5L27 11.2L15.5 24.5L5 20.5Z" fill="#E11D48" />
          <path d="M11 22.5L21.5 12L25.5 14.5L15.5 24.5L11 22.5Z" fill="#FDA4AF" />
        </svg>
      );

    case 'redx':
      // RedX bold red parcel-chevron emblem
      return wrap(
        'bg-[#DC2626]/12',
        <svg viewBox="0 0 32 32" className={sz.icon} fill="none">
          <path d="M6 8L14.5 16L6 24H12.2L20.5 16L12.2 8H6Z" fill="#DC2626" />
          <path d="M15.5 8L24 16L15.5 24H21.2L27.5 16L21.2 8H15.5Z" fill="#991B1B" />
        </svg>
      );

    case 'carrybee':
      // CarryBee amber hexagonal parcel-bee mark
      return wrap(
        'bg-[#F59E0B]/15',
        <svg viewBox="0 0 32 32" className={sz.icon} fill="none">
          <path d="M16 4L26 9.8V21.5L16 27.5L6 21.5V9.8L16 4Z" fill="#D97706" />
          <path d="M10 13.5H22M10 17.5H22" stroke="#FFFBEB" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="16" cy="9.2" r="2" fill="#FFFBEB" />
        </svg>
      );

    case 'sendx_bd':
      return wrap(
        'bg-[#0F766E]/12',
        <svg viewBox="0 0 32 32" className={sz.icon} fill="none">
          <path d="M5 9.5L26.5 6L18.5 26L14 17.5L5 9.5Z" fill="#0F766E" />
          <path d="M26.5 6L14 17.5" stroke="#ECFDF5" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'sms_gateway':
      return wrap('bg-emerald-500/12', <MessageSquareText className={sz.icon} color="#059669" />);

    case 'imgbb':
      return wrap('bg-sky-500/12', <ImageIcon className={sz.icon} color="#0284C7" />);

    case 'webhook':
      return wrap('bg-teal-600/12', <Webhook className={sz.icon} color="#0F766E" />);

    case 'truck':
    case 'courier':
      return wrap('bg-teal-600/12', <Truck className={sz.icon} color="#0F766E" />);

    case 'credit_card':
    case 'payment':
      return wrap('bg-indigo-600/12', <CreditCard className={sz.icon} color="#4F46E5" />);

    case 'message':
    case 'communication':
      return wrap('bg-emerald-600/12', <MessageSquareText className={sz.icon} color="#059669" />);

    case 'bot':
    case 'ai':
      return wrap('bg-purple-600/12', <Bot className={sz.icon} color="#7C3AED" />);

    case 'globe':
    case 'ads':
      return wrap('bg-blue-600/12', <Globe className={sz.icon} color="#2563EB" />);

    case 'shield':
    case 'security':
      return wrap('bg-amber-600/12', <Shield className={sz.icon} color="#D97706" />);

    case 'database':
    case 'files':
      return wrap('bg-slate-600/12', <Database className={sz.icon} color="#475569" />);

    case 'sparkles':
      return wrap('bg-amber-500/15', <Sparkles className={sz.icon} color="#D97706" />);

    case 'plug':
    default:
      if (key.startsWith('custom_courier_')) {
        return wrap('bg-teal-600/12', <Truck className={sz.icon} color="#0F766E" />);
      }
      return wrap('bg-[#0F766E]/10', <Plug className={sz.icon} color="#0F766E" />);
  }
};
