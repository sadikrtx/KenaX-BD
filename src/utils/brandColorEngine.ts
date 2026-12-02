import type { BrandColorSettings, SiteSettings } from '../types';

export const DEFAULT_BRAND_COLORS: Required<
  Pick<BrandColorSettings, 'primary' | 'accent' | 'headerBg' | 'footerBg'>
> = {
  primary: '#0F766E',
  accent: '#F2A007',
  headerBg: '#FFFFFF',
  footerBg: '#FFFFFF',
};

export interface BrandColorPreset {
  id: string;
  labelBn: string;
  primary: string;
  accent: string;
  headerBg: string;
  footerBg: string;
}

export const BRAND_COLOR_PRESETS: BrandColorPreset[] = [
  {
    id: 'kenax_default',
    labelBn: 'KenaX ডিফল্ট',
    primary: '#0F766E',
    accent: '#F2A007',
    headerBg: '#FFFFFF',
    footerBg: '#FFFFFF',
  },
  {
    id: 'warm_ivory',
    labelBn: 'ওয়ার্ম আইভরি',
    primary: '#0F766E',
    accent: '#F2A007',
    headerBg: '#FFF9EC',
    footerBg: '#FFF9EC',
  },
  {
    id: 'deep_forest',
    labelBn: 'ডিপ ফরেস্ট',
    primary: '#166534',
    accent: '#D97706',
    headerBg: '#FFFFFF',
    footerBg: '#F8FAF8',
  },
  {
    id: 'classic_navy',
    labelBn: 'ক্লাসিক নেভি',
    primary: '#1E3A8A',
    accent: '#F59E0B',
    headerBg: '#FFFFFF',
    footerBg: '#F8FAFC',
  },
  {
    id: 'royal_crimson',
    labelBn: 'ডিপ ক্রিমসন',
    primary: '#9F1239',
    accent: '#F2A007',
    headerBg: '#FFFFFF',
    footerBg: '#FFFBF7',
  },
];

export function normalizeHexColor(value?: string | null, fallback = ''): string {
  const raw = String(value || '').trim();
  if (!raw) return fallback;
  const withHash = raw.startsWith('#') ? raw : `#${raw}`;
  if (/^#[0-9a-fA-F]{6}$/.test(withHash)) {
    return withHash.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(withHash)) {
    const [, r, g, b] = withHash;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function isValidHexColor(value?: string | null): boolean {
  return Boolean(normalizeHexColor(value, ''));
}

export function darkenHex(hex: string, amount = 0.16): string {
  const clean = normalizeHexColor(hex, '#0F766E').slice(1);
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - amount)));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - amount)));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - amount)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
    .toString(16)
    .padStart(2, '0')}`.toUpperCase();
}

export function isLightHexColor(hex: string): boolean {
  const clean = normalizeHexColor(hex, '#FFFFFF').slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

export function resolveBrandColors(settings?: Partial<SiteSettings> | null): {
  primary: string;
  accent: string;
  headerBg: string;
  footerBg: string;
  hasCustomPrimary: boolean;
  hasCustomAccent: boolean;
  hasCustomHeaderBg: boolean;
  hasCustomFooterBg: boolean;
} {
  const raw = settings?.brandColors;
  const primary = normalizeHexColor(raw?.primary, DEFAULT_BRAND_COLORS.primary);
  const accent = normalizeHexColor(raw?.accent, DEFAULT_BRAND_COLORS.accent);
  const headerBg = normalizeHexColor(raw?.headerBg, DEFAULT_BRAND_COLORS.headerBg);
  const footerBg = normalizeHexColor(raw?.footerBg, DEFAULT_BRAND_COLORS.footerBg);

  return {
    primary,
    accent,
    headerBg,
    footerBg,
    hasCustomPrimary: Boolean(raw?.primary) && primary !== DEFAULT_BRAND_COLORS.primary,
    hasCustomAccent: Boolean(raw?.accent) && accent !== DEFAULT_BRAND_COLORS.accent,
    hasCustomHeaderBg: Boolean(raw?.headerBg) && headerBg !== DEFAULT_BRAND_COLORS.headerBg,
    hasCustomFooterBg: Boolean(raw?.footerBg) && footerBg !== DEFAULT_BRAND_COLORS.footerBg,
  };
}

/**
 * Generates scoped storefront CSS overrides ONLY for brand colors the owner explicitly customized.
 * Returns an empty string when using the default palette so nothing recolours until changed.
 */
export function buildStorefrontBrandCss(settings?: Partial<SiteSettings> | null): string {
  const resolved = resolveBrandColors(settings);
  const rules: string[] = [];

  const rootVars: string[] = [
    `--kx-brand-primary: ${resolved.primary};`,
    `--kx-brand-primary-hover: ${darkenHex(resolved.primary, 0.15)};`,
    `--kx-brand-accent: ${resolved.accent};`,
    `--kx-header-bg: ${resolved.headerBg};`,
    `--kx-footer-bg: ${resolved.footerBg};`,
  ];
  rules.push(`:root { ${rootVars.join(' ')} }`);

  if (resolved.hasCustomPrimary) {
    const p = resolved.primary;
    const pHover = darkenHex(p, 0.15);
    const pText = isLightHexColor(p) ? '#1B1B1B' : '#FFFFFF';
    rules.push(`
      .kx-storefront-root .bg-\\[\\#0E6B5C\\],
      .kx-storefront-root .bg-\\[\\#0F766E\\] {
        background-color: ${p} !important;
        color: ${pText};
      }
      .kx-storefront-root .hover\\:bg-\\[\\#0B564A\\]:hover,
      .kx-storefront-root .hover\\:bg-\\[\\#0D655E\\]:hover,
      .kx-storefront-root .hover\\:bg-\\[\\#0E6B5C\\]:hover,
      .kx-storefront-root .hover\\:bg-\\[\\#0F766E\\]:hover {
        background-color: ${pHover} !important;
      }
      .kx-storefront-root .text-\\[\\#0E6B5C\\],
      .kx-storefront-root .text-\\[\\#0F766E\\] {
        color: ${p} !important;
      }
      .kx-storefront-root .hover\\:text-\\[\\#0E6B5C\\]:hover,
      .kx-storefront-root .hover\\:text-\\[\\#0F766E\\]:hover,
      .kx-storefront-root .hover\\:text-\\[\\#0B564A\\]:hover {
        color: ${pHover} !important;
      }
      .kx-storefront-root .border-\\[\\#0E6B5C\\],
      .kx-storefront-root .border-\\[\\#0F766E\\] {
        border-color: ${p} !important;
      }
      .kx-storefront-root .focus\\:border-\\[\\#0E6B5C\\]:focus,
      .kx-storefront-root .focus\\:border-\\[\\#0F766E\\]:focus {
        border-color: ${p} !important;
      }
    `);
  }

  if (resolved.hasCustomAccent) {
    const a = resolved.accent;
    const aHover = darkenHex(a, 0.12);
    const aText = isLightHexColor(a) ? '#1B1B1B' : '#FFFFFF';
    rules.push(`
      .kx-storefront-root .bg-\\[\\#F2A007\\],
      .kx-storefront-root .bg-\\[\\#E9A426\\] {
        background-color: ${a} !important;
        color: ${aText};
      }
      .kx-storefront-root .hover\\:bg-\\[\\#D98F06\\]:hover {
        background-color: ${aHover} !important;
      }
      .kx-storefront-root .text-\\[\\#F2A007\\],
      .kx-storefront-root .text-\\[\\#E9A426\\] {
        color: ${a} !important;
      }
    `);
  }

  if (resolved.hasCustomHeaderBg) {
    const h = resolved.headerBg;
    rules.push(`
      .kx-storefront-root header[data-header-style] {
        background-color: ${h} !important;
      }
      .kx-storefront-root header[data-header-style] > div:not([data-testid="storefront-announcement-bar"]):not([data-testid="storefront-top-offer-bar"]):not([data-testid="header-trust-strip"]) {
        background-color: ${h} !important;
      }
    `);
  }

  if (resolved.hasCustomFooterBg) {
    const f = resolved.footerBg;
    rules.push(`
      .kx-storefront-root footer[data-storefront-footer="true"] {
        background-color: ${f} !important;
      }
    `);
  }

  return rules.join('\n');
}
