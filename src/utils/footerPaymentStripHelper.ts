import type { PaymentGatewayConfig, SiteSettings } from '../types/index.ts';

export type FooterPaymentTileId =
  | 'visa'
  | 'mastercard'
  | 'amex'
  | 'bkash'
  | 'nagad'
  | 'rocket'
  | 'upay'
  | 'cod';

export interface PublicOnlineGatewaysStatus {
  bkash?: boolean;
  nagad?: boolean;
  rocket?: boolean;
  sslcommerz?: boolean;
  shurjopay?: boolean;
  aamarpay?: boolean;
}

export interface FooterPaymentStripOverrides {
  enableBkash?: boolean;
  enableNagad?: boolean;
  enableRocket?: boolean;
  enableUpay?: boolean;
  enableCod?: boolean;
  sslcommerzConnected?: boolean;
}

export interface ResolvedFooterPaymentStrip {
  tiles: FooterPaymentTileId[];
  showSslCommerzBadge: boolean;
  hasAnyContent: boolean;
}

function normalizeToken(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

function matchesGateway(
  gateway: PaymentGatewayConfig,
  tokens: string[]
): boolean {
  const id = normalizeToken(gateway.id);
  const name = normalizeToken(gateway.name);
  return tokens.some((tok) => id === tok || id.includes(tok) || name.includes(tok));
}

function isGatewayEnabledInList(
  gateways: PaymentGatewayConfig[],
  tokens: string[]
): boolean {
  return gateways.some(
    (g) => g && g.isEnabled !== false && matchesGateway(g, tokens)
  );
}

/**
 * Single-source-of-truth resolver for the storefront footer "Pay With" logo strip.
 *
 * Honesty Rules:
 * 1. A payment method tile ONLY appears if its gateway is genuinely enabled in
 *    `siteSettings.paymentGateways` (or connected in the online Integration Hub).
 *    Disabling/removing a gateway immediately hides its tile — even if a Store
 *    Profile toggle is ON.
 * 2. Store Profile footer toggles (`footerShowBkash`, `footerShowNagad`, `footerShowCod`)
 *    allow the owner to hide an enabled method from the footer without disabling it at Checkout.
 * 3. Card brand tiles (VISA, Mastercard, AMEX) and the "Verified by SSLCommerz" badge
 *    ONLY render when SSLCommerz (or an explicit card gateway for that card brand)
 *    is genuinely enabled/connected. Never fake SSLCommerz or card acceptance.
 */
export function resolveFooterPaymentStrip(
  siteSettings?: Partial<SiteSettings> | null,
  options?: {
    onlineGateways?: PublicOnlineGatewaysStatus | null;
    overrides?: FooterPaymentStripOverrides;
  }
): ResolvedFooterPaymentStrip {
  const online = options?.onlineGateways ?? null;
  const overrides = options?.overrides;
  const hasExplicitGatewayList = Array.isArray(siteSettings?.paymentGateways);
  const configuredGateways: PaymentGatewayConfig[] = hasExplicitGatewayList
    ? (siteSettings?.paymentGateways ?? [])
    : [];

  // 1. SSLCommerz connected/enabled state
  const sslInSettings =
    hasExplicitGatewayList &&
    isGatewayEnabledInList(configuredGateways, ['sslcommerz', 'ssl commerz']);
  const sslInHub = Boolean(online?.sslcommerz);
  const sslExplicitFlag = Boolean((siteSettings as Record<string, unknown> | null | undefined)?.sslcommerzEnabled);
  const showSslCommerzBadge =
    typeof overrides?.sslcommerzConnected === 'boolean'
      ? overrides.sslcommerzConnected
      : Boolean(sslInSettings || sslInHub || sslExplicitFlag);

  // 2. Card brands — ONLY when SSLCommerz is connected/enabled, or explicit card gateway enabled
  const visaExplicit =
    hasExplicitGatewayList &&
    isGatewayEnabledInList(configuredGateways, ['visa']);
  const mastercardExplicit =
    hasExplicitGatewayList &&
    isGatewayEnabledInList(configuredGateways, ['mastercard', 'master card']);
  const amexExplicit =
    hasExplicitGatewayList &&
    isGatewayEnabledInList(configuredGateways, ['amex', 'american express']);

  const showVisa = showSslCommerzBadge || visaExplicit;
  const showMastercard = showSslCommerzBadge || mastercardExplicit;
  const showAmex = showSslCommerzBadge || amexExplicit;

  // 3. Mobile Financial Services (MFS)
  const bkashGatewayActive = hasExplicitGatewayList
    ? isGatewayEnabledInList(configuredGateways, ['bkash', 'বিকাশ']) || Boolean(online?.bkash)
    : siteSettings?.enableBkash !== false || Boolean(online?.bkash);
  const bkashProfileVisible = siteSettings?.footerShowBkash !== false;
  const showBkash =
    typeof overrides?.enableBkash === 'boolean'
      ? overrides.enableBkash && (siteSettings ? bkashGatewayActive : true)
      : bkashGatewayActive && bkashProfileVisible;

  const nagadGatewayActive = hasExplicitGatewayList
    ? isGatewayEnabledInList(configuredGateways, ['nagad', 'নগদ']) || Boolean(online?.nagad)
    : siteSettings?.enableNagad !== false || Boolean(online?.nagad);
  const nagadProfileVisible = siteSettings?.footerShowNagad !== false;
  const showNagad =
    typeof overrides?.enableNagad === 'boolean'
      ? overrides.enableNagad && (siteSettings ? nagadGatewayActive : true)
      : nagadGatewayActive && nagadProfileVisible;

  const rocketGatewayActive = hasExplicitGatewayList
    ? isGatewayEnabledInList(configuredGateways, ['rocket', 'রকেট', 'dbbl']) || Boolean(online?.rocket)
    : Boolean(siteSettings?.enableRocket) || Boolean(online?.rocket);
  const rocketProfileVisible =
    (siteSettings as Record<string, unknown> | null | undefined)?.footerShowRocket !== false;
  const showRocket =
    typeof overrides?.enableRocket === 'boolean'
      ? overrides.enableRocket && (siteSettings ? rocketGatewayActive : true)
      : rocketGatewayActive && rocketProfileVisible;

  const upayGatewayActive = hasExplicitGatewayList
    ? isGatewayEnabledInList(configuredGateways, ['upay', 'উপায়', 'উপায়'])
    : false;
  const upayProfileVisible =
    (siteSettings as Record<string, unknown> | null | undefined)?.footerShowUpay !== false;
  const showUpay =
    typeof overrides?.enableUpay === 'boolean'
      ? overrides.enableUpay && (siteSettings ? upayGatewayActive : true)
      : upayGatewayActive && upayProfileVisible;

  // 4. Cash on Delivery (COD)
  const codGatewayActive =
    siteSettings?.enableCod !== false && siteSettings?.enableCOD !== false;
  const codProfileVisible = siteSettings?.footerShowCod !== false;
  const showCod =
    typeof overrides?.enableCod === 'boolean'
      ? overrides.enableCod && (siteSettings ? codGatewayActive : true)
      : codGatewayActive && codProfileVisible;

  const tiles: FooterPaymentTileId[] = [];
  if (showVisa) tiles.push('visa');
  if (showMastercard) tiles.push('mastercard');
  if (showAmex) tiles.push('amex');
  if (showBkash) tiles.push('bkash');
  if (showNagad) tiles.push('nagad');
  if (showRocket) tiles.push('rocket');
  if (showUpay) tiles.push('upay');
  if (showCod) tiles.push('cod');

  return {
    tiles,
    showSslCommerzBadge,
    hasAnyContent: tiles.length > 0 || showSslCommerzBadge,
  };
}
