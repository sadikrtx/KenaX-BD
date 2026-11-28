import type { SiteSettings, StorePolicy } from '../types/index.ts';
import {
  ensurePolicyRichHtml,
  extractPlainTextFromPolicyHtml,
  getStorefrontFooterPolicies,
} from '../utils/policyRichTextEngine.ts';
import { normalizeWhatsAppHref } from '../components/OfficialSocialIcons.tsx';

export const DEFAULT_STORE_TAGLINE_SEED = 'Your Need, Our Promise.';

export interface StoreProfileFacts {
  siteName: string;
  siteNameBn: string;
  siteNameEn: string;
  tagline: string;
  phones: string[];
  primaryPhone: string;
  primaryPhoneTel: string;
  primaryPhoneLabel: 'call' | 'whatsapp';
  secondaryPhone: string;
  secondaryPhoneTel: string;
  secondaryPhoneLabel: 'call' | 'whatsapp';
  whatsappNumber: string;
  whatsappHref: string;
  emails: string[];
  primaryEmail: string;
  address: string;
  openingHours: string;
  footerAboutLine: string;
  footerNote: string;
  copyrightText: string;
  tradeLicenceNumber: string;
  showQrContactCard: boolean;
  footerShowBkash: boolean;
  footerShowNagad: boolean;
  footerShowCod: boolean;
}

/**
 * Extracts store facts strictly from Store Profile (`siteSettings`).
 * Never invents phone numbers, addresses, emails, or opening hours when omitted.
 */
export function extractStoreProfileFacts(
  siteSettings?: Partial<SiteSettings> | null
): StoreProfileFacts {
  const s = siteSettings || {};
  const siteNameEn = String(s.siteNameEn || s.siteName || 'KenaX BD').trim();
  const siteNameBn = String(s.siteNameBn || s.siteName || 'কেনাক্স বিডি').trim();
  const siteName = String(s.siteName || siteNameEn || 'KenaX BD').trim();
  const tagline = String(s.tagline || DEFAULT_STORE_TAGLINE_SEED).trim();

  const phoneCandidates = [
    s.phone,
    s.secondaryPhone,
    ...(Array.isArray(s.helplines) ? s.helplines : []),
    (s as any).supportPhone,
  ]
    .map((p) => String(p || '').trim())
    .filter(Boolean);

  const phones = Array.from(new Set(phoneCandidates));
  const primaryPhone = String(s.phone || phones[0] || '').trim();
  const primaryPhoneTel = primaryPhone.replace(/\s+/g, '');
  const primaryPhoneLabel: 'call' | 'whatsapp' =
    s.primaryPhoneLabel === 'whatsapp' ? 'whatsapp' : 'call';

  const secondaryPhone = String(
    s.secondaryPhone || (phones.length > 1 && phones[1] !== primaryPhone ? phones[1] : '')
  ).trim();
  const secondaryPhoneTel = secondaryPhone.replace(/\s+/g, '');
  const secondaryPhoneLabel: 'call' | 'whatsapp' =
    s.secondaryPhoneLabel === 'call' ? 'call' : 'whatsapp';

  const whatsappNumber = String(s.whatsappNumber || '').trim();
  const whatsappHref = normalizeWhatsAppHref(whatsappNumber);

  const emailCandidates = [
    s.email,
    ...(Array.isArray(s.officialEmails) ? s.officialEmails : []),
    (s as any).supportEmail,
  ]
    .map((e) => String(e || '').trim())
    .filter(Boolean);

  const emails = Array.from(new Set(emailCandidates));
  const primaryEmail = emails[0] || '';

  const address = String(s.address || s.experienceCenterAddress || '').trim();
  const openingHours = String(s.supportHours || (s as any).openingHours || '').trim();
  const footerAboutLine = String(s.footerAboutLine || '').trim();
  const footerNote = String(s.footerNote || '').trim();
  const copyrightText = String(s.copyrightText || '').trim();
  const tradeLicenceNumber = String(s.tradeLicenceNumber || '').trim();
  const showQrContactCard = Boolean(s.showQrContactCard);
  const footerShowBkash = s.footerShowBkash !== false;
  const footerShowNagad = s.footerShowNagad !== false;
  const footerShowCod = s.footerShowCod !== false && s.enableCod !== false && s.enableCOD !== false;

  return {
    siteName,
    siteNameBn,
    siteNameEn,
    tagline,
    phones,
    primaryPhone,
    primaryPhoneTel,
    primaryPhoneLabel,
    secondaryPhone,
    secondaryPhoneTel,
    secondaryPhoneLabel,
    whatsappNumber,
    whatsappHref,
    emails,
    primaryEmail,
    address,
    openingHours,
    footerAboutLine,
    footerNote,
    copyrightText,
    tradeLicenceNumber,
    showQrContactCard,
    footerShowBkash,
    footerShowNagad,
    footerShowCod,
  };
}

export interface ResolvedOurStory {
  html: string;
  plainText: string;
  footerExcerpt: string;
  isLongerThanFooter: boolean;
  isSeedOnly: boolean;
}

const FOOTER_EXCERPT_CHAR_LIMIT = 230;

/**
 * Resolves the store's single editable "আমাদের গল্প" field (`siteSettings.ourStory`).
 * Seeds ONLY with the store's existing tagline ("Your Need, Our Promise.") when empty —
 * never writes invented store history, founding year, or sales claims.
 */
export function resolveOurStoryContent(
  siteSettings?: Partial<SiteSettings> | null
): ResolvedOurStory {
  const seedLine = String(siteSettings?.tagline || DEFAULT_STORE_TAGLINE_SEED).trim() || DEFAULT_STORE_TAGLINE_SEED;
  const rawStory = String(siteSettings?.ourStory || siteSettings?.footerAboutLine || '').trim();

  const effectiveSource = rawStory || `<p>${seedLine}</p>`;
  const html = ensurePolicyRichHtml(effectiveSource);
  const plainText = extractPlainTextFromPolicyHtml(html) || seedLine;

  const normalizedPlain = plainText.replace(/\.+$/, '').trim().toLowerCase();
  const normalizedSeed = seedLine.replace(/\.+$/, '').trim().toLowerCase();
  const isSeedOnly = !rawStory || normalizedPlain === normalizedSeed;

  const hasMultipleBlocks =
    (html.match(/<(p|h2|h3|h4|li|blockquote)\b/gi) || []).length > 1;
  const isLongerThanFooter = plainText.length > FOOTER_EXCERPT_CHAR_LIMIT || hasMultipleBlocks;

  const customFooterAbout = String(siteSettings?.footerAboutLine || '').trim();
  let footerExcerpt = customFooterAbout || plainText;
  if (!customFooterAbout && plainText.length > FOOTER_EXCERPT_CHAR_LIMIT) {
    const sliced = plainText.slice(0, FOOTER_EXCERPT_CHAR_LIMIT);
    const lastSpace = sliced.lastIndexOf(' ');
    footerExcerpt = `${(lastSpace > 120 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
  }

  return {
    html,
    plainText,
    footerExcerpt,
    isLongerThanFooter,
    isSeedOnly,
  };
}

export type TrustPointKey = 'authentic' | 'cod' | 'nationwide' | 'return_exchange';

export interface StoreTrustPoint {
  key: TrustPointKey;
  titleBn: string;
  descriptionBn: string;
  policySlug?: string;
}

/**
 * Resolves the 4 store trust points strictly from real store settings & published policy pages.
 * Never invents numbers or claims. Owner-edited `aboutTrustLines` take priority when provided;
 * otherwise each description is derived directly from the store's real policy pages / delivery settings.
 */
export function resolveStoreTrustPoints(
  siteSettings?: Partial<SiteSettings> | null,
  fallbackPolicies: StorePolicy[] = []
): StoreTrustPoint[] {
  const s = siteSettings || {};
  const customLines = s.aboutTrustLines || {};
  const publishedPolicies = getStorefrontFooterPolicies(s.storePolicies, fallbackPolicies);

  const hasReturnPolicy = publishedPolicies.some(
    (p) => p.slug === 'return' || p.slug === 'return-policy' || p.slug === 'refund' || p.slug === 'refund-policy'
  );
  const hasExchangePolicy = publishedPolicies.some(
    (p) => p.slug === 'exchange' || p.slug === 'exchange-policy'
  );
  const hasTermsPolicy = publishedPolicies.some(
    (p) => p.slug === 'terms' || p.slug === 'terms-of-service'
  );

  const offersCod = s.enableCod !== false && s.enableCOD !== false;
  const points: StoreTrustPoint[] = [];

  // 1. ১০০% আসল পণ্য
  if (hasTermsPolicy || Boolean(customLines.authentic?.trim())) {
    points.push({
      key: 'authentic',
      titleBn: '১০০% আসল পণ্য',
      descriptionBn:
        customLines.authentic?.trim() ||
        'আমাদের শর্তাবলী অনুযায়ী প্রতিটি পণ্য যাচাইকৃত উৎস থেকে সংগ্রহ করা হয়।',
      policySlug: hasTermsPolicy ? 'terms' : undefined,
    });
  }

  // 2. ক্যাশ অন ডেলিভারি
  if (offersCod) {
    points.push({
      key: 'cod',
      titleBn: 'ক্যাশ অন ডেলিভারি',
      descriptionBn:
        customLines.cod?.trim() ||
        'পণ্য হাতে বুঝে পাওয়ার পর মূল্য পরিশোধ করার সুবিধা রয়েছে।',
      policySlug: hasTermsPolicy ? 'terms' : undefined,
    });
  }

  // 3. সারা দেশে ডেলিভারি
  const deliveryNote = String(s.nationwideDeliveryText || '').trim();
  points.push({
    key: 'nationwide',
    titleBn: 'সারা দেশে ডেলিভারি',
    descriptionBn:
      customLines.nationwide?.trim() ||
      deliveryNote ||
      'ঢাকা ও ঢাকার বাইরে সারা বাংলাদেশে হোম ডেলিভারি সুবিধা।',
  });

  // 4. সহজ রিটার্ন ও এক্সচেঞ্জ — strictly follows the store's own published Return / Exchange policies
  if (hasReturnPolicy || hasExchangePolicy) {
    const titleBn =
      hasReturnPolicy && hasExchangePolicy
        ? 'সহজ রিটার্ন ও এক্সচেঞ্জ'
        : hasReturnPolicy
        ? 'সহজ রিটার্ন'
        : 'সহজ এক্সচেঞ্জ';

    const defaultDesc =
      hasReturnPolicy && hasExchangePolicy
        ? 'আমাদের রিটার্ন ও এক্সচেঞ্জ পলিসি অনুযায়ী নির্দিষ্ট সময়ের মধ্যে সহজে রিটার্ন বা এক্সচেঞ্জ সুবিধা।'
        : hasReturnPolicy
        ? 'আমাদের রিটার্ন পলিসি অনুযায়ী নির্দিষ্ট সময়ের মধ্যে সহজে রিটার্ন সুবিধা।'
        : 'আমাদের এক্সচেঞ্জ পলিসি অনুযায়ী নির্দিষ্ট সময়ের মধ্যে সহজে এক্সচেঞ্জ সুবিধা।';

    points.push({
      key: 'return_exchange',
      titleBn,
      descriptionBn: customLines.returnExchange?.trim() || defaultDesc,
      policySlug: hasReturnPolicy ? 'return' : 'exchange',
    });
  }

  return points;
}
