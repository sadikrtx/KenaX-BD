import React from 'react';
import type { SiteSettings } from '../types/index.ts';

export type SocialPlatformId =
  | 'facebook'
  | 'instagram'
  | 'whatsapp'
  | 'youtube'
  | 'tiktok'
  | 'messenger';

export interface ResolvedSocialLink {
  id: SocialPlatformId;
  name: string;
  href: string;
  brandColor: string;
  svgPath: string;
}

/**
 * Official brand SVG paths (24x24 viewBox, Simple Icons canonical definitions).
 * Never uses letter-in-a-circle substitutes or lookalikes.
 */
export const OFFICIAL_SOCIAL_BRANDS: Record<
  SocialPlatformId,
  { name: string; brandColor: string; svgPath: string }
> = {
  facebook: {
    name: 'Facebook',
    brandColor: '#1877F2',
    svgPath:
      'M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z',
  },
  instagram: {
    name: 'Instagram',
    brandColor: '#E4405F',
    svgPath:
      'M12 0C8.74 0 8.333.015 7.053.072 5.775.132 4.905.333 4.14.63c-.789.306-1.459.717-2.126 1.384S.935 3.35.63 4.14C.333 4.905.131 5.775.072 7.053.012 8.333 0 8.74 0 12s.015 3.667.072 4.947c.06 1.277.261 2.148.558 2.913.306.788.717 1.459 1.384 2.126.667.666 1.336 1.079 2.126 1.384.766.296 1.636.499 2.913.558C8.333 23.988 8.74 24 12 24s3.667-.015 4.947-.072c1.277-.06 2.148-.262 2.913-.558.788-.306 1.459-.718 2.126-1.384.666-.667 1.079-1.335 1.384-2.126.296-.765.499-1.636.558-2.913.06-1.28.072-1.687.072-4.947s-.015-3.667-.072-4.947c-.06-1.277-.262-2.149-.558-2.913-.306-.789-.718-1.459-1.384-2.126C21.319 1.347 20.651.935 19.86.63c-.765-.297-1.636-.499-2.913-.558C15.667.012 15.26 0 12 0zm0 2.16c3.203 0 3.585.016 4.85.071 1.17.055 1.805.249 2.227.415.562.217.96.477 1.382.896.419.42.679.819.896 1.381.164.422.36 1.057.413 2.227.057 1.266.07 1.646.07 4.85s-.015 3.585-.074 4.85c-.061 1.17-.256 1.805-.421 2.227-.224.562-.479.96-.899 1.382-.419.419-.824.679-1.38.896-.42.164-1.065.36-2.235.413-1.274.057-1.649.07-4.859.07-3.211 0-3.586-.015-4.859-.074-1.171-.061-1.816-.256-2.236-.421-.569-.224-.96-.479-1.379-.899-.421-.419-.69-.824-.9-1.38-.165-.42-.359-1.065-.42-2.235-.045-1.26-.061-1.649-.061-4.844 0-3.196.016-3.586.061-4.861.061-1.17.255-1.814.42-2.234.21-.57.479-.96.9-1.381.419-.419.81-.689 1.379-.898.42-.166 1.051-.361 2.221-.421 1.275-.045 1.65-.06 4.859-.06l.045.03zm0 3.678c-3.405 0-6.162 2.76-6.162 6.162 0 3.405 2.76 6.162 6.162 6.162 3.405 0 6.162-2.76 6.162-6.162 0-3.405-2.76-6.162-6.162-6.162zM12 16c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4zm7.846-10.405c0 .795-.646 1.44-1.44 1.44-.795 0-1.44-.646-1.44-1.44 0-.794.646-1.439 1.44-1.439.793-.001 1.44.645 1.44 1.439z',
  },
  whatsapp: {
    name: 'WhatsApp',
    brandColor: '#25D366',
    svgPath:
      'M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.299.045-.677.063-1.092-.069-.252-.08-.575-.187-.988-.365-1.739-.751-2.874-2.502-2.961-2.617-.087-.116-.708-.94-.708-1.793s.448-1.273.607-1.446c.159-.173.346-.217.462-.217l.332.006c.106.005.249-.04.39.298.144.347.491 1.2.534 1.287.043.087.072.188.014.304-.058.116-.087.188-.173.289l-.26.304c-.087.086-.177.18-.076.354.101.174.449.741.964 1.201.662.591 1.221.774 1.394.86s.274.072.376-.043c.101-.116.433-.506.549-.68.116-.173.231-.145.39-.087s1.011.477 1.184.564.289.13.332.202c.045.072.045.419-.1.824zm-3.423-14.416c-6.627 0-12 5.373-12 12s5.373 12 12 12 12-5.373 12-12-5.373-12-12-12zm.029 18.88c-1.161 0-2.305-.292-3.318-.844l-3.677.964.984-3.595c-.607-1.052-.927-2.246-.926-3.468.001-3.825 3.113-6.937 6.937-6.937 1.856.001 3.598.723 4.907 2.034 1.31 1.311 2.031 3.054 2.03 4.908-.001 3.825-3.113 6.938-6.937 6.938z',
  },
  youtube: {
    name: 'YouTube',
    brandColor: '#FF0000',
    svgPath:
      'M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z',
  },
  tiktok: {
    name: 'TikTok',
    brandColor: '#000000',
    svgPath:
      'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z',
  },
  messenger: {
    name: 'Messenger',
    brandColor: '#0084FF',
    svgPath:
      'M12 0C5.24 0 0 4.952 0 11.64c0 3.499 1.434 6.521 3.769 8.61a.96.96 0 0 1 .323.683l.065 2.135a.96.96 0 0 0 1.347.85l2.381-1.053a.96.96 0 0 1 .641-.046A13.175 13.175 0 0 0 12 23.28c6.76 0 12-4.952 12-11.64S18.76 0 12 0zm7.206 8.983-3.524 5.593a1.8 1.8 0 0 1-2.601.481l-2.804-2.103a.72.72 0 0 0-.867.002l-3.788 2.873c-.505.383-1.164-.222-.826-.758l3.524-5.593a1.8 1.8 0 0 1 2.601-.481l2.804 2.103a.72.72 0 0 0 .867-.002l3.788-2.873c.505-.383 1.164.222.826.758z',
  },
};

function sanitizeExternalSocialUrl(raw?: string | null): string {
  const val = String(raw || '').trim();
  if (!val || val.startsWith('#') || val === 'https://' || val === 'http://') return '';
  const lower = val.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return '';
  }
  if (lower.startsWith('https://') || lower.startsWith('http://')) {
    return val;
  }
  return `https://${val}`;
}

export function normalizeWhatsAppHref(rawNumber?: string | null): string {
  const raw = String(rawNumber || '').trim();
  if (!raw || raw === '#') return '';
  if (/^https?:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(raw)) return raw;
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length < 8) return '';
  const normalized = digits.startsWith('88')
    ? digits
    : digits.startsWith('0')
    ? `88${digits}`
    : digits;
  return `https://wa.me/${normalized}`;
}

/**
 * Resolves ONLY non-empty social links stored in Store Profile.
 * Empty links produce NO icon — never links to "#".
 */
export function resolveStoreSocialLinks(
  siteSettings?: Partial<SiteSettings> | null
): ResolvedSocialLink[] {
  if (!siteSettings) return [];

  const anySettings = siteSettings as any;
  const candidates: Array<{ id: SocialPlatformId; raw: string }> = [
    {
      id: 'facebook',
      raw: sanitizeExternalSocialUrl(siteSettings.facebookUrl || anySettings.facebookLink),
    },
    {
      id: 'instagram',
      raw: sanitizeExternalSocialUrl(siteSettings.instagramUrl || anySettings.instagramLink),
    },
    {
      id: 'whatsapp',
      raw: normalizeWhatsAppHref(siteSettings.whatsappNumber || anySettings.whatsappUrl),
    },
    {
      id: 'messenger',
      raw: sanitizeExternalSocialUrl(siteSettings.messengerLink || anySettings.messengerUrl),
    },
    {
      id: 'youtube',
      raw: sanitizeExternalSocialUrl(siteSettings.youtubeUrl || anySettings.youtubeLink),
    },
    {
      id: 'tiktok',
      raw: sanitizeExternalSocialUrl(siteSettings.tiktokUrl || anySettings.tiktokLink),
    },
  ];

  const resolved: ResolvedSocialLink[] = [];
  for (const item of candidates) {
    if (!item.raw) continue;
    const meta = OFFICIAL_SOCIAL_BRANDS[item.id];
    resolved.push({
      id: item.id,
      name: meta.name,
      href: item.raw,
      brandColor: meta.brandColor,
      svgPath: meta.svgPath,
    });
  }
  return resolved;
}

const BRAND_HOVER_CLASS: Record<SocialPlatformId, string> = {
  facebook:
    'hover:bg-[#1877F2] hover:border-[#1877F2] active:bg-[#1877F2] focus-visible:bg-[#1877F2] hover:text-white active:text-white focus-visible:text-white',
  instagram:
    'hover:bg-[#E4405F] hover:border-[#E4405F] active:bg-[#E4405F] focus-visible:bg-[#E4405F] hover:text-white active:text-white focus-visible:text-white',
  whatsapp:
    'hover:bg-[#25D366] hover:border-[#25D366] active:bg-[#25D366] focus-visible:bg-[#25D366] hover:text-white active:text-white focus-visible:text-white',
  youtube:
    'hover:bg-[#FF0000] hover:border-[#FF0000] active:bg-[#FF0000] focus-visible:bg-[#FF0000] hover:text-white active:text-white focus-visible:text-white',
  tiktok:
    'hover:bg-[#000000] hover:border-[#000000] active:bg-[#000000] focus-visible:bg-[#000000] hover:text-white active:text-white focus-visible:text-white',
  messenger:
    'hover:bg-[#0084FF] hover:border-[#0084FF] active:bg-[#0084FF] focus-visible:bg-[#0084FF] hover:text-white active:text-white focus-visible:text-white',
};

export const FacebookBrandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={`${className} fill-current`} aria-hidden="true">
    <path d={OFFICIAL_SOCIAL_BRANDS.facebook.svgPath} />
  </svg>
);

export const MessengerBrandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={`${className} fill-current`} aria-hidden="true">
    <path d={OFFICIAL_SOCIAL_BRANDS.messenger.svgPath} />
  </svg>
);

export const WhatsAppBrandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={`${className} fill-current`} aria-hidden="true">
    <path d={OFFICIAL_SOCIAL_BRANDS.whatsapp.svgPath} />
  </svg>
);

export const YouTubeBrandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={`${className} fill-current`} aria-hidden="true">
    <path d={OFFICIAL_SOCIAL_BRANDS.youtube.svgPath} />
  </svg>
);

export const TikTokBrandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={`${className} fill-current`} aria-hidden="true">
    <path d={OFFICIAL_SOCIAL_BRANDS.tiktok.svgPath} />
  </svg>
);

export const InstagramBrandIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={`${className} fill-current`} aria-hidden="true">
    <path d={OFFICIAL_SOCIAL_BRANDS.instagram.svgPath} />
  </svg>
);

export interface OfficialSocialIconsProps {
  siteSettings?: Partial<SiteSettings> | null;
  facebookUrl?: string;
  messengerLink?: string;
  whatsappNumber?: string;
  youtubeUrl?: string;
  tiktokUrl?: string;
  instagramUrl?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export const OfficialSocialIcons: React.FC<OfficialSocialIconsProps> = ({
  siteSettings,
  facebookUrl,
  messengerLink,
  whatsappNumber,
  youtubeUrl,
  tiktokUrl,
  instagramUrl,
  size = 'md',
  className = '',
}) => {
  const effectiveSettings: Partial<SiteSettings> = siteSettings || {
    facebookUrl,
    messengerLink,
    whatsappNumber,
    youtubeUrl,
    tiktokUrl,
    instagramUrl,
  };
  const links = resolveStoreSocialLinks(effectiveSettings);
  if (links.length === 0) return null;

  const btnDim = size === 'sm' ? 'w-8 h-8' : 'w-10 h-10';
  const iconDim = size === 'sm' ? 'w-4 h-4' : 'w-[18px] h-[18px]';

  return (
    <div
      data-testid="official-social-icons"
      className={`flex flex-wrap items-center gap-2.5 ${className}`.trim()}
    >
      {links.map((item) => (
        <a
          key={item.id}
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={item.name}
          title={item.name}
          data-social-brand={item.id}
          className={`${btnDim} rounded-full bg-white border border-[#E5DDD0] text-[#3F3E3B] inline-flex items-center justify-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${BRAND_HOVER_CLASS[item.id]}`}
        >
          <svg
            viewBox="0 0 24 24"
            className={`${iconDim} fill-current`}
            aria-hidden="true"
            focusable="false"
          >
            <path d={item.svgPath} />
          </svg>
        </a>
      ))}
    </div>
  );
};
