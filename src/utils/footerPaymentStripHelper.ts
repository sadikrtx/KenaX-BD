import type {
  SiteSettings,
  FooterPaymentMethodId,
  FooterPaymentLogosMap,
} from '../types/index.ts';

export type FooterPaymentTileId = FooterPaymentMethodId;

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
  enablePayVerify?: boolean;
  sslcommerzConnected?: boolean;
}

export interface FooterPaymentBadgeDescriptor {
  id: FooterPaymentMethodId;
  labelBn: string;
  titleEn: string;
  selectedInFooter: boolean;
  logoUrl: string;
  hasUploadedLogo: boolean;
}

export interface ResolvedFooterPaymentStrip {
  tiles: FooterPaymentTileId[];
  badges: FooterPaymentBadgeDescriptor[];
  showSslCommerzBadge: boolean;
  hasAnyContent: boolean;
}

export const FOOTER_PAYMENT_METHODS_ORDER: Array<{
  id: FooterPaymentMethodId;
  labelBn: string;
  titleEn: string;
}> = [
  { id: 'bkash', labelBn: 'বিকাশ', titleEn: 'bKash' },
  { id: 'nagad', labelBn: 'নগদ', titleEn: 'Nagad' },
  { id: 'rocket', labelBn: 'রকেট', titleEn: 'Rocket' },
  { id: 'upay', labelBn: 'Upay', titleEn: 'Upay' },
  { id: 'cod', labelBn: 'ক্যাশ অন ডেলিভারি', titleEn: 'Cash on Delivery' },
  { id: 'payverify', labelBn: 'Pay with PayVerify', titleEn: 'Pay with PayVerify' },
];

export function isMethodSelectedInPaymentBadges(
  siteSettings: Partial<SiteSettings> | null | undefined,
  methodId: FooterPaymentMethodId,
  overrides?: FooterPaymentStripOverrides
): boolean {
  const s = siteSettings || {};
  switch (methodId) {
    case 'bkash':
      return typeof overrides?.enableBkash === 'boolean'
        ? overrides.enableBkash
        : s.footerShowBkash !== false;
    case 'nagad':
      return typeof overrides?.enableNagad === 'boolean'
        ? overrides.enableNagad
        : s.footerShowNagad !== false;
    case 'rocket':
      return typeof overrides?.enableRocket === 'boolean'
        ? overrides.enableRocket
        : Boolean(s.footerShowRocket);
    case 'upay':
      return typeof overrides?.enableUpay === 'boolean'
        ? overrides.enableUpay
        : Boolean(s.footerShowUpay);
    case 'cod':
      return typeof overrides?.enableCod === 'boolean'
        ? overrides.enableCod
        : s.footerShowCod !== false;
    case 'payverify':
      return typeof overrides?.enablePayVerify === 'boolean'
        ? overrides.enablePayVerify
        : Boolean(s.footerShowPayVerify);
    default:
      return false;
  }
}

export function getUploadedPaymentLogoUrl(
  siteSettings: Partial<SiteSettings> | null | undefined,
  methodId: FooterPaymentMethodId
): string {
  const logos: FooterPaymentLogosMap | undefined = siteSettings?.footerPaymentLogos;
  if (!logos || typeof logos !== 'object') return '';
  const raw = logos[methodId];
  return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * Single-source-of-truth resolver for the storefront footer "Pay With" logo strip (§4):
 * - Driven by ONE source: `Store Profile → পেমেন্ট ব্যাজ`.
 * - The footer renders EXACTLY the payment methods selected in `পেমেন্ট ব্যাজ` that have
 *   an owner-uploaded logo — no more, no less.
 * - Never draws, generates, or imitates a substitute payment logo.
 * - Until the owner uploads a method's logo, that method does NOT appear in the footer.
 */
export function resolveFooterPaymentStrip(
  siteSettings?: Partial<SiteSettings> | null,
  options?: {
    onlineGateways?: PublicOnlineGatewaysStatus | null;
    overrides?: FooterPaymentStripOverrides;
  }
): ResolvedFooterPaymentStrip {
  const overrides = options?.overrides;

  const allDescriptors: FooterPaymentBadgeDescriptor[] = FOOTER_PAYMENT_METHODS_ORDER.map(
    (meta) => {
      const selectedInFooter = isMethodSelectedInPaymentBadges(
        siteSettings,
        meta.id,
        overrides
      );
      const logoUrl = getUploadedPaymentLogoUrl(siteSettings, meta.id);
      const hasUploadedLogo = logoUrl.length > 0;
      return {
        id: meta.id,
        labelBn: meta.labelBn,
        titleEn: meta.titleEn,
        selectedInFooter,
        logoUrl,
        hasUploadedLogo,
      };
    }
  );

  // Only methods that are BOTH selected in পেমেন্ট ব্যাজ AND have an uploaded logo appear in the footer
  const renderableBadges = allDescriptors.filter(
    (b) => b.selectedInFooter && b.hasUploadedLogo
  );
  const tiles = renderableBadges.map((b) => b.id);

  return {
    tiles,
    badges: renderableBadges,
    showSslCommerzBadge: false,
    hasAnyContent: renderableBadges.length > 0,
  };
}

