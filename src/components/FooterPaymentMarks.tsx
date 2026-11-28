import React, { useEffect, useMemo, useState } from 'react';
import { Banknote } from 'lucide-react';
import type { SiteSettings } from '../types/index.ts';
import { INTEGRATIONS_UPDATED_EVENT } from '../lib/integrationsApiClient.ts';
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
  sslcommerzConnected?: boolean;
  /** Light footer (default) or dark preview surface (Store Profile preview) */
  theme?: 'light' | 'dark';
  /** Compact spacing for narrow admin preview cards */
  compact?: boolean;
  /** Render hairline top/bottom dividers around the strip */
  showTopDivider?: boolean;
  showBottomDivider?: boolean;
  /** Skip network fetch (useful in isolated tests/previews) */
  disableLiveStatusFetch?: boolean;
}

const CACHE_TTL_MS = 30_000;
let cachedPublicStatus: { data: PublicOnlineGatewaysStatus; fetchedAt: number } | null = null;
let inflightPublicStatus: Promise<PublicOnlineGatewaysStatus | null> | null = null;

async function fetchPublicPaymentGatewaysStatus(
  forceRefresh = false
): Promise<PublicOnlineGatewaysStatus | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;

  if (
    !forceRefresh &&
    cachedPublicStatus &&
    Date.now() - cachedPublicStatus.fetchedAt < CACHE_TTL_MS
  ) {
    return cachedPublicStatus.data;
  }

  if (!forceRefresh && inflightPublicStatus) {
    return inflightPublicStatus;
  }

  inflightPublicStatus = fetch('/api/public/payment-gateways-status', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        sslcommerzConnected?: boolean;
        onlineGateways?: PublicOnlineGatewaysStatus;
      } | null;
      if (!json?.ok) return null;
      const status: PublicOnlineGatewaysStatus = {
        bkash: Boolean(json.onlineGateways?.bkash),
        nagad: Boolean(json.onlineGateways?.nagad),
        rocket: Boolean(json.onlineGateways?.rocket),
        sslcommerz: Boolean(json.sslcommerzConnected ?? json.onlineGateways?.sslcommerz),
        shurjopay: Boolean(json.onlineGateways?.shurjopay),
        aamarpay: Boolean(json.onlineGateways?.aamarpay),
      };
      cachedPublicStatus = { data: status, fetchedAt: Date.now() };
      return status;
    })
    .catch(() => null)
    .finally(() => {
      inflightPublicStatus = null;
    });

  return inflightPublicStatus;
}

const TILE_META: Record<FooterPaymentTileId, { title: string; ariaLabel: string }> = {
  visa: { title: 'Visa', ariaLabel: 'Visa' },
  mastercard: { title: 'Mastercard', ariaLabel: 'Mastercard' },
  amex: { title: 'American Express', ariaLabel: 'American Express' },
  bkash: { title: 'bKash', ariaLabel: 'bKash' },
  nagad: { title: 'Nagad', ariaLabel: 'Nagad' },
  rocket: { title: 'Rocket', ariaLabel: 'Rocket' },
  upay: { title: 'Upay', ariaLabel: 'Upay' },
  cod: { title: 'Cash on Delivery', ariaLabel: 'Cash on Delivery' },
};

function PaymentLogoGraphic({ id, compact }: { id: FooterPaymentTileId; compact: boolean }) {
  const logoH = compact ? 'h-[22px]' : 'h-[26px] sm:h-[28px]';

  switch (id) {
    case 'visa':
      return (
        <svg
          viewBox="0 0 76 26"
          className={`${logoH} w-auto block shrink-0`}
          role="img"
          aria-hidden="true"
        >
          {/* Official Visa geometric wordmark vector */}
          <path
            fill="#1434CB"
            d="M31.6 6.1 26.8 20h-4.1l-2.4-9.2c-.1-.5-.3-.7-.7-.9-1-.5-2.6-1-4-1.3l.1-.5h6.6c.8 0 1.6.6 1.8 1.5l1.6 8.5 4-10h4.9ZM47.8 15.5c0-3.7-5.1-3.9-5.1-5.5 0-.5.5-1 1.5-1.2.5-.1 1.9-.1 3.5.6l.6-2.9c-.8-.3-2-.6-3.3-.6-3.5 0-6 1.9-6 4.5 0 2 1.8 3.1 3.1 3.7 1.4.7 1.8 1.1 1.8 1.7 0 .9-1.1 1.3-2.1 1.4-1.8 0-2.8-.5-3.6-.9l-.6 3c.8.4 2.4.7 4 .7 3.7 0 6.2-1.8 6.2-4.5Zm9.5 4.5H61l-3.2-13.9h-3.4c-.8 0-1.4.4-1.7 1.1l-6 12.8h3.7l.7-2.1h4.6l.4 2.1Zm-3.9-4.9 1.9-5.2 1.1 5.2h-3Zm-16.8-9-3 13.9h-3.6l3-13.9h3.6Z"
          />
          <path fill="#F7B600" d="M18.9 6.1H12l-.1.5c5.2 1.3 8.6 4.5 10.1 8.4l-1.4-7.4c-.3-1-.9-1.4-1.7-1.5Z" />
        </svg>
      );

    case 'mastercard':
      return (
        <svg
          viewBox="0 0 46 28"
          className={`${logoH} w-auto block shrink-0`}
          role="img"
          aria-hidden="true"
        >
          {/* Official Mastercard interlocking circles & orange lens */}
          <circle cx="16.5" cy="14" r="10.2" fill="#EB001B" />
          <circle cx="29.5" cy="14" r="10.2" fill="#F79E1B" />
          <path
            fill="#FF5F00"
            d="M23 6.08a10.2 10.2 0 0 0 0 15.84 10.2 10.2 0 0 0 0-15.84Z"
          />
        </svg>
      );

    case 'amex':
      return (
        <svg
          viewBox="0 0 46 28"
          className={`${logoH} w-auto block shrink-0`}
          role="img"
          aria-hidden="true"
        >
          {/* Official American Express blue badge */}
          <rect x="2" y="2" width="42" height="24" rx="3.5" fill="#006FCF" />
          <text
            x="23"
            y="17.5"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="10.5"
            fontWeight="800"
            fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
            letterSpacing="0.4"
          >
            AMEX
          </text>
        </svg>
      );

    case 'bkash':
      return (
        <svg
          viewBox="0 0 76 28"
          className={`${logoH} w-auto block shrink-0`}
          role="img"
          aria-hidden="true"
        >
          {/* Official bKash origami hummingbird emblem + brand lockup */}
          <g transform="translate(3, 3.5)">
            <path fill="#E2136E" d="M1 3.5 9.8 10.3 5.4 12.6 1 3.5Z" />
            <path fill="#D11164" d="M9.8 10.3 18.8 4.8 13.1 13.2 9.8 10.3Z" />
            <path fill="#E2136E" d="M5.4 12.6 13.1 13.2 9.6 18.2 5.4 12.6Z" />
            <path fill="#B30D55" d="M18.8 4.8 21 6.3 17.4 8.8 18.8 4.8Z" />
          </g>
          <text
            x="27.5"
            y="18.6"
            fill="#E2136E"
            fontSize="13.5"
            fontWeight="800"
            fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
            letterSpacing="-0.3"
          >
            bKash
          </text>
        </svg>
      );

    case 'nagad':
      return (
        <svg
          viewBox="0 0 78 28"
          className={`${logoH} w-auto block shrink-0`}
          role="img"
          aria-hidden="true"
        >
          {/* Official Nagad circular flame emblem + brand lockup */}
          <circle cx="13.5" cy="14" r="9.5" fill="#F26522" />
          <path
            fill="#F7941D"
            d="M13.5 4.5a9.5 9.5 0 0 1 9.5 9.5 9.5 9.5 0 0 1-5.4 8.56 8.2 8.2 0 0 0 1.4-11.2c-1.5-2.1-3.6-4.1-5.5-6.86Z"
          />
          <path
            fill="#FFFFFF"
            d="M13.8 8.2c2.2 1.8 3.4 4 3.4 6.2 0 2.3-1.6 4.1-3.8 4.1-2 0-3.4-1.4-3.4-3.5 0-1.7.9-3.2 2.2-4.4-.2 1.1.2 2.1.9 2.5-.3-1.6.1-3.4.7-4.9Z"
          />
          <text
            x="27.5"
            y="18.6"
            fill="#ED1C24"
            fontSize="13.5"
            fontWeight="800"
            fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
            letterSpacing="-0.2"
          >
            Nagad
          </text>
        </svg>
      );

    case 'rocket':
      return (
        <svg
          viewBox="0 0 82 28"
          className={`${logoH} w-auto block shrink-0`}
          role="img"
          aria-hidden="true"
        >
          {/* Official DBBL Rocket geometric mark + brand lockup */}
          <rect x="4" y="4.5" width="19" height="19" rx="5" fill="#8C3494" />
          <path
            fill="#FFFFFF"
            d="M18 9.2c-2.6.2-5 1.3-6.5 3.1l-2.3.5-.7 2.2 2.1.7 1 1 .7 2.1 2.2-.7.5-2.3c1.8-1.5 2.9-4 3-6.6Zm-3.6 3.6a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Z"
          />
          <text
            x="27.5"
            y="18.5"
            fill="#8C3494"
            fontSize="13"
            fontWeight="800"
            fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
            letterSpacing="-0.2"
          >
            Rocket
          </text>
        </svg>
      );

    case 'upay':
      return (
        <svg
          viewBox="0 0 72 28"
          className={`${logoH} w-auto block shrink-0`}
          role="img"
          aria-hidden="true"
        >
          {/* Official UCB Upay mark + brand lockup */}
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
      );

    case 'cod':
      return (
        <span
          className={`${logoH} px-1 inline-flex items-center justify-center gap-1.5 text-[#0F766E]`}
        >
          <Banknote className={compact ? 'w-4 h-4 shrink-0' : 'w-[18px] h-[18px] shrink-0'} aria-hidden="true" />
          <span
            className={
              compact
                ? 'text-[11px] font-extrabold tracking-tight leading-none'
                : 'text-xs font-extrabold tracking-tight leading-none'
            }
          >
            COD
          </span>
        </span>
      );
  }
}

function SslCommerzLogoGraphic({ compact }: { compact: boolean }) {
  const badgeH = compact ? 'h-[22px]' : 'h-[26px] sm:h-[28px]';
  return (
    <svg
      viewBox="0 0 128 28"
      className={`${badgeH} w-auto block shrink-0`}
      role="img"
      aria-label="SSLCommerz"
    >
      {/* Official SSLCommerz shield + lock + wordmark lockup */}
      <g transform="translate(2, 3)">
        <path
          fill="#1D3C6E"
          d="M10.5 1 2 4.5v6c0 5.3 3.6 9.9 8.5 11.5 4.9-1.6 8.5-6.2 8.5-11.5v-6L10.5 1Z"
        />
        <path
          fill="#29ABE2"
          d="M10.5 3.1v16.7c3.7-1.3 6.5-5 6.5-9.3V5.8l-6.5-2.7Z"
        />
        <path
          fill="#FFFFFF"
          d="M9.4 14.2 6.8 11.6l1.3-1.3 1.3 1.3 3.6-3.6 1.3 1.3-4.9 4.9Z"
        />
      </g>
      <text
        x="26"
        y="18.3"
        fill="#1D3C6E"
        fontSize="12.5"
        fontWeight="900"
        fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
        letterSpacing="0.2"
      >
        SSL
      </text>
      <text
        x="51"
        y="18.3"
        fill="#29ABE2"
        fontSize="12.5"
        fontWeight="800"
        fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
        letterSpacing="0.1"
      >
        COMMERZ
      </text>
    </svg>
  );
}

/**
 * Storefront Footer "Pay With" Logo Strip.
 * - Left: "Pay With" label
 * - Middle: Clean white logo tiles for genuinely enabled payment methods only
 * - Right: "Verified by SSLCommerz" badge shown ONLY when SSLCommerz is genuinely connected/enabled
 */
export const FooterPaymentMarks: React.FC<FooterPaymentMarksProps> = ({
  siteSettings,
  enableBkash,
  enableNagad,
  enableRocket,
  enableUpay,
  enableCod,
  sslcommerzConnected,
  theme = 'light',
  compact = false,
  showTopDivider = false,
  showBottomDivider = false,
  disableLiveStatusFetch = false,
}) => {
  const [onlineGateways, setOnlineGateways] = useState<PublicOnlineGatewaysStatus | null>(
    () => cachedPublicStatus?.data ?? null
  );

  useEffect(() => {
    if (disableLiveStatusFetch) return;
    let active = true;
    fetchPublicPaymentGatewaysStatus().then((status) => {
      if (active && status) setOnlineGateways(status);
    });

    const handleUpdated = () => {
      fetchPublicPaymentGatewaysStatus(true).then((status) => {
        if (active && status) setOnlineGateways(status);
      });
    };

    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, handleUpdated);
    return () => {
      active = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, handleUpdated);
    };
  }, [disableLiveStatusFetch]);

  const resolved = useMemo(
    () =>
      resolveFooterPaymentStrip(siteSettings, {
        onlineGateways,
        overrides: {
          enableBkash,
          enableNagad,
          enableRocket,
          enableUpay,
          enableCod,
          sslcommerzConnected,
        },
      }),
    [
      siteSettings,
      onlineGateways,
      enableBkash,
      enableNagad,
      enableRocket,
      enableUpay,
      enableCod,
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
        {/* Left: "Pay With" label */}
        <span
          data-testid="footer-pay-with-label"
          className={`${labelColor} ${
            compact ? 'text-[11px]' : 'text-xs sm:text-sm'
          } font-semibold tracking-normal whitespace-nowrap shrink-0`}
        >
          Pay With
        </span>

        {/* Middle: Clean uniform logo tiles for enabled payment methods */}
        {resolved.tiles.length > 0 && (
          <div
            data-testid="footer-payment-tiles"
            className={[
              'flex flex-wrap items-center min-w-0',
              compact ? 'gap-1.5' : 'gap-2 sm:gap-2.5 flex-1',
              !compact && resolved.showSslCommerzBadge ? 'md:justify-center' : 'md:justify-start',
            ].join(' ')}
          >
            {resolved.tiles.map((tileId) => {
              const meta = TILE_META[tileId];
              return (
                <span
                  key={tileId}
                  data-testid={`footer-payment-tile-${tileId}`}
                  title={meta.title}
                  aria-label={meta.ariaLabel}
                  className={[
                    tileSurface,
                    compact ? 'h-[30px] px-2 rounded' : 'h-[36px] sm:h-[38px] px-2.5 rounded-md',
                    'inline-flex items-center justify-center shrink-0 select-none',
                  ].join(' ')}
                >
                  <PaymentLogoGraphic id={tileId} compact={compact} />
                </span>
              );
            })}
          </div>
        )}

        {/* Right: "Verified by SSLCommerz" badge — ONLY when SSLCommerz is genuinely connected/enabled */}
        {resolved.showSslCommerzBadge && (
          <div
            data-testid="footer-sslcommerz-verified"
            className={[
              'flex items-center gap-2 shrink-0',
              compact ? 'justify-end' : 'self-end md:self-auto',
            ].join(' ')}
          >
            <span
              className={`${labelColor} ${
                compact ? 'text-[10px]' : 'text-[11px] sm:text-xs'
              } font-medium whitespace-nowrap`}
            >
              Verified by
            </span>
            <span
              title="Verified by SSLCommerz"
              className={[
                tileSurface,
                compact ? 'h-[30px] px-2 rounded' : 'h-[36px] sm:h-[38px] px-2.5 rounded-md',
                'inline-flex items-center justify-center shrink-0 select-none',
              ].join(' ')}
            >
              <SslCommerzLogoGraphic compact={compact} />
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
