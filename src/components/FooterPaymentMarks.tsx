import React, { useMemo } from 'react';
import type { SiteSettings } from '../types/index.ts';
import {
  resolveFooterPaymentStrip,
  type FooterPaymentTileId,
  type PublicOnlineGatewaysStatus,
} from '../utils/footerPaymentStripHelper.ts';

export {
  resolveFooterPaymentStrip,
  type FooterPaymentTileId,
  type PublicOnlineGatewaysStatus,
  type ResolvedFooterPaymentStrip,
} from '../utils/footerPaymentStripHelper.ts';

export interface FooterPaymentMarksProps {
  siteSettings?: Partial<SiteSettings> | null;
  enableBkash?: boolean;
  enableNagad?: boolean;
  enableRocket?: boolean;
  enableUpay?: boolean;
  enableCod?: boolean;
  enablePayVerify?: boolean;
  sslcommerzConnected?: boolean;
  /** Light footer (default) or dark preview surface (Store Profile preview) */
  theme?: 'light' | 'dark';
  /** Compact spacing for narrow admin preview cards */
  compact?: boolean;
  /** Render hairline top/bottom dividers around the strip */
  showTopDivider?: boolean;
  showBottomDivider?: boolean;
  /** Skip network fetch (kept for prop compatibility) */
  disableLiveStatusFetch?: boolean;
}

/**
 * Storefront Footer "Pay With" Logo Strip (§4):
 * - Driven by ONE source: `Store Profile → পেমেন্ট ব্যাজ`.
 * - Renders EXACTLY the payment methods selected in `পেমেন্ট ব্যাজ` that have an owner-uploaded logo.
 * - Never draws, generates, or imitates a substitute payment logo (no self-drawn SVGs).
 */
export const FooterPaymentMarks: React.FC<FooterPaymentMarksProps> = ({
  siteSettings,
  enableBkash,
  enableNagad,
  enableRocket,
  enableUpay,
  enableCod,
  enablePayVerify,
  sslcommerzConnected,
  theme = 'light',
  compact = false,
  showTopDivider = false,
  showBottomDivider = false,
}) => {
  const resolved = useMemo(
    () =>
      resolveFooterPaymentStrip(siteSettings, {
        overrides: {
          enableBkash,
          enableNagad,
          enableRocket,
          enableUpay,
          enableCod,
          enablePayVerify,
          sslcommerzConnected,
        },
      }),
    [
      siteSettings,
      enableBkash,
      enableNagad,
      enableRocket,
      enableUpay,
      enableCod,
      enablePayVerify,
      sslcommerzConnected,
    ]
  );

  if (!resolved.hasAnyContent) return null;

  const isDark = theme === 'dark';
  const dividerColor = isDark ? 'border-slate-800/80' : 'border-[#EDE7DD]';
  const labelColor = isDark ? 'text-slate-300' : 'text-[#5C5A57]';
  const tileSurface = isDark
    ? 'bg-white border border-slate-700/60'
    : 'bg-white border border-[#E6E1D8] shadow-[0_1px_2px_rgba(15,23,42,0.03)]';

  return (
    <div
      data-testid="footer-payment-marks"
      aria-label="Pay With"
      className={[
        'w-full',
        showTopDivider ? `border-t ${dividerColor}` : '',
        showBottomDivider ? `border-b ${dividerColor}` : '',
        compact ? 'py-2.5' : 'py-4',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div
        className={
          compact
            ? 'flex flex-col gap-2.5'
            : 'flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-5'
        }
      >
        <span
          data-testid="footer-pay-with-label"
          className={`${labelColor} ${
            compact ? 'text-[11px]' : 'text-xs sm:text-sm'
          } font-semibold tracking-normal whitespace-nowrap shrink-0`}
        >
          Pay With
        </span>

        {resolved.badges.length > 0 && (
          <div
            data-testid="footer-payment-tiles"
            className={[
              'flex flex-wrap items-center min-w-0',
              compact ? 'gap-1.5' : 'gap-2 sm:gap-2.5 flex-1 md:justify-start',
            ].join(' ')}
          >
            {resolved.badges.map((badge) => (
              <span
                key={badge.id}
                data-testid={`footer-payment-tile-${badge.id}`}
                title={badge.titleEn}
                aria-label={badge.titleEn}
                className={[
                  tileSurface,
                  compact ? 'h-[30px] px-2 rounded' : 'h-[36px] sm:h-[38px] px-2.5 rounded-md',
                  'inline-flex items-center justify-center shrink-0 select-none',
                ].join(' ')}
              >
                <img
                  src={badge.logoUrl}
                  alt={badge.titleEn}
                  className={
                    compact
                      ? 'h-[20px] w-auto max-w-[84px] object-contain block'
                      : 'h-[24px] sm:h-[26px] w-auto max-w-[100px] object-contain block'
                  }
                />
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

