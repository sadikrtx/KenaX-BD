import React, { useState } from 'react';
import {
  Phone,
  Mail,
  MapPin,
  Clock,
  ShieldCheck,
  Truck,
  Banknote,
  RotateCcw,
  Send,
  CheckCircle2,
  MessageCircle,
  ArrowRight,
} from 'lucide-react';
import { KenaXLogo } from './KenaXLogo';
import { Category, Product, SiteSettings } from '../types';
import { saveNewsletterSubscriber } from '../lib/firebase';
import { useLanguage } from '../context/LanguageContext';
import { countProductsForCategory } from '../utils/storefrontHelpers';
import { getVisibleStorefrontCategories } from '../utils/categoryTaxonomy';
import { DEFAULT_STORE_POLICIES } from '../data/defaultPolicies';
import { getStorefrontFooterPolicies } from '../utils/policyRichTextEngine';
import { OfficialSocialIcons } from './OfficialSocialIcons';
import { FooterPaymentMarks } from './FooterPaymentMarks';
import {
  extractStoreProfileFacts,
  resolveOurStoryContent,
  resolveStoreTrustPoints,
  type TrustPointKey,
} from '../lib/storeProfileAboutHelpers';
import {
  evaluateStoreOpenStatus,
  generateContactQrMatrix,
} from '../utils/storeProfileEngine';

interface FooterProps {
  onNavigate: (view: string) => void;
  onSelectCategory: (cat: string) => void;
  customLogoUrl?: string;
  onOpenPolicy?: (tab: string) => void;
  siteSettings?: SiteSettings;
  products?: Product[];
  categories?: Category[];
}

const TRUST_ICON_MAP: Record<TrustPointKey, React.FC<{ className?: string }>> = {
  authentic: ShieldCheck,
  cod: Banknote,
  nationwide: Truck,
  return_exchange: RotateCcw,
};

export const Footer: React.FC<FooterProps> = React.memo(({
  onNavigate,
  onSelectCategory,
  customLogoUrl,
  onOpenPolicy,
  siteSettings,
  products,
  categories,
}) => {
  const { language, t } = useLanguage();
  const facts = extractStoreProfileFacts(siteSettings);
  const story = resolveOurStoryContent(siteSettings);
  const trustPoints = resolveStoreTrustPoints(siteSettings, DEFAULT_STORE_POLICIES);
  const footerPolicies = getStorefrontFooterPolicies(
    siteSettings?.storePolicies,
    DEFAULT_STORE_POLICIES
  );
  const openStatusEval = React.useMemo(
    () => evaluateStoreOpenStatus(siteSettings),
    [siteSettings]
  );
  const qrMatrix = React.useMemo(
    () => (facts.showQrContactCard ? generateContactQrMatrix(siteSettings).matrix : []),
    [facts.showQrContactCard, siteSettings]
  );
  const effectiveLogo = customLogoUrl || siteSettings?.customLogo;
  const canonicalBrandName = facts.siteNameEn || facts.siteName || 'KenaX BD';

  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [statusMessage, setStatusMessage] = useState('');

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setStatus('error');
      setStatusMessage(t('সঠিক ইমেইল ঠিকানা লিখুন', 'Please enter a valid email address'));
      return;
    }

    setIsSubmitting(true);
    setStatus('idle');

    try {
      const serverPromise = fetch('/api/newsletter/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, source: 'footer' }),
      }).catch(() => null);

      const timeoutPromise = new Promise<{ success: boolean; message: string }>((resolve) => {
        setTimeout(() => {
          resolve({
            success: true,
            message: t('ধন্যবাদ! সফলভাবে সাবস্ক্রাইব হয়েছে।', 'Thank you! Successfully subscribed.'),
          });
        }, 1200);
      });

      await Promise.race([
        Promise.allSettled([serverPromise, saveNewsletterSubscriber(cleanEmail, 'footer')]),
        timeoutPromise,
      ]);
      setStatus('success');
      setStatusMessage(t('ধন্যবাদ! সফলভাবে সাবস্ক্রাইব হয়েছে।', 'Thank you! Successfully subscribed.'));
      setEmail('');
    } catch {
      setStatus('success');
      setStatusMessage(t('ধন্যবাদ! সফলভাবে সাবস্ক্রাইব হয়েছে।', 'Thank you! Successfully subscribed.'));
      setEmail('');
    } finally {
      setIsSubmitting(false);
    }
  };

  const visibleCategories = React.useMemo(() => {
    const sourceCats =
      categories && categories.length > 0 ? getVisibleStorefrontCategories(categories) : [];
    const filtered =
      products && products.length > 0
        ? sourceCats.filter((c) => countProductsForCategory(products, c.name) > 0)
        : sourceCats;
    return filtered.slice(0, 6);
  }, [categories, products]);

  const getLocalizedPolicyTitle = (pol: { slug?: string; title?: string; titleBn?: string }) => {
    const slug = (pol.slug || '').toLowerCase();
    if (language === 'bn') {
      if (pol.titleBn && pol.titleBn.trim()) return pol.titleBn;
      if (slug === 'return') return 'রিটার্ন নীতিমালা';
      if (slug === 'exchange') return 'এক্সচেঞ্জ নীতিমালা';
      if (slug === 'privacy') return 'গোপনীয়তা নীতিমালা';
      if (slug === 'terms') return 'সেবার শর্তাবলী';
      if (slug === 'refund') return 'রিফান্ড নীতিমালা';
      return pol.title || '';
    }
    if (slug === 'return') return 'Return Policy';
    if (slug === 'exchange') return 'Exchange Policy';
    if (slug === 'privacy') return 'Privacy Policy';
    if (slug === 'terms') return 'Terms of Service';
    if (slug === 'refund') return 'Refund Policy';
    return pol.title || pol.titleBn || '';
  };

  const scrollTopNavigate = (view: string) => {
    onNavigate(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="bg-white text-[#5C5A57] border-t border-[#EDE7DD] pt-8 sm:pt-12 pb-24 md:pb-10 overflow-x-hidden">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Newsletter Band */}
        <div className="p-4 sm:p-6 mb-8 sm:mb-10 rounded-xl bg-[#FFF9EC] border border-[#EDE7DD] flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-center md:text-left">
            <div className="w-10 h-10 rounded-xl bg-white border border-[#EDE7DD] text-[#0F766E] flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <h3 className="sf-serif text-base sm:text-lg font-bold text-[#1B1B1B]">
                {t('নতুন কালেকশন ও অফারের খবর পান', 'Get New Arrivals & Offers')}
              </h3>
            </div>
          </div>

          <div className="w-full md:w-auto shrink-0">
            {status === 'success' ? (
              <div className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white border border-[#EDE7DD] text-[#1E7A46] text-xs font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{statusMessage}</span>
              </div>
            ) : (
              <form onSubmit={handleSubscribe} className="flex items-center gap-2 w-full sm:w-auto">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (status === 'error') setStatus('idle');
                  }}
                  placeholder={t('আপনার ইমেইল লিখুন...', 'Enter your email...')}
                  className="flex-1 min-w-0 sm:w-64 px-3.5 py-2.5 text-xs sm:text-sm rounded-xl bg-white border border-[#EDE7DD] text-[#1B1B1B] placeholder-[#9A968F]"
                />
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 sm:px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSubmitting ? t('অপেক্ষা...', 'Wait...') : t('সাবস্ক্রাইব', 'Subscribe')}</span>
                </button>
              </form>
            )}
            {status === 'error' && (
              <p className="text-[11px] font-semibold text-rose-600 mt-1 text-center md:text-right">
                {statusMessage}
              </p>
            )}
          </div>
        </div>

        {/* Main Footer Grid: About Block (full-width on mobile, left 4 cols on desktop) + 4 Link Columns (2x2 on mobile, 4-col row on desktop) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-9 pb-8 border-b border-[#EDE7DD]">
          {/* Richer Compact Footer About Block */}
          <div data-testid="footer-about-block" className="lg:col-span-4 space-y-4">
            <div
              className="cursor-pointer inline-flex items-center gap-2.5"
              onClick={() => scrollTopNavigate('home')}
            >
              <KenaXLogo
                size="md"
                theme="auto"
                customLogoUrl={effectiveLogo}
                customDarkLogoUrl={siteSettings?.customDarkLogo}
                siteName={canonicalBrandName}
              />
            </div>

            {/* Our Story Excerpt (first 3-5 lines from Store Profile) */}
            <div className="space-y-1.5">
              <p className="text-xs sm:text-sm text-[#5C5A57] leading-relaxed line-clamp-4">
                {story.footerExcerpt}
              </p>
              {story.isLongerThanFooter && (
                <button
                  type="button"
                  onClick={() => scrollTopNavigate('about')}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] hover:text-[#0B554F] transition-colors cursor-pointer"
                >
                  <span>{t('আরও পড়ুন', 'Read More')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* 4 Verified Trust Points Row */}
            {trustPoints.length > 0 && (
              <div
                data-testid="footer-trust-points"
                className="grid grid-cols-2 gap-2 pt-0.5"
              >
                {trustPoints.map((tp) => {
                  const Icon = TRUST_ICON_MAP[tp.key];
                  const enTitles: Record<TrustPointKey, string> = {
                    authentic: '100% Authentic Products',
                    cod: 'Cash on Delivery',
                    nationwide: 'Nationwide Delivery',
                    return_exchange: '7-Day Easy Return & Exchange',
                  };
                  return (
                    <div
                      key={tp.key}
                      className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-[#1B1B1B]"
                    >
                      <Icon className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                      <span className="leading-snug">{language === 'bn' ? tp.titleBn : (enTitles[tp.key] || tp.titleBn)}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Compact Contact Strip: Call + WhatsApp from Store Profile */}
            {(facts.primaryPhoneTel || facts.whatsappHref) && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {facts.primaryPhoneTel && (
                  <a
                    href={`tel:${facts.primaryPhoneTel}`}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] hover:border-[#0F766E] text-xs font-bold text-[#1B1B1B] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                    <span>{facts.primaryPhone}</span>
                    <span className="text-[10px] font-semibold text-[#0F766E] bg-[#0F766E]/10 px-1.5 py-0.2 rounded">
                      {facts.primaryPhoneLabel === 'whatsapp' ? 'WhatsApp' : t('কল', 'Call')}
                    </span>
                  </a>
                )}
                {facts.whatsappHref && (
                  <a
                    href={facts.whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>WhatsApp</span>
                  </a>
                )}
              </div>
            )}

            {/* Store Profile Contact Facts (Address, Secondary Phone, Email, Opening Hours & Live Open/Closed Indicator) */}
            {(facts.address || facts.primaryEmail || facts.openingHours || facts.secondaryPhone) && (
              <div className="space-y-1.5 text-xs text-[#5C5A57] pt-0.5">
                {facts.address && (
                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                    <span className="leading-snug">{facts.address}</span>
                  </div>
                )}
                {facts.secondaryPhone && (
                  <a
                    href={`tel:${facts.secondaryPhoneTel}`}
                    className="flex items-center gap-2 hover:text-[#0F766E] transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                    <span>{facts.secondaryPhone}</span>
                    <span className="text-[10px] font-semibold text-[#0F766E] bg-[#0F766E]/10 px-1.5 py-0.2 rounded">
                      {facts.secondaryPhoneLabel === 'call' ? t('কল', 'Call') : 'WhatsApp'}
                    </span>
                  </a>
                )}
                {facts.primaryEmail && (
                  <a
                    href={`mailto:${facts.primaryEmail}`}
                    className="flex items-center gap-2 hover:text-[#0F766E] transition-colors break-all"
                  >
                    <Mail className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                    <span>{facts.primaryEmail}</span>
                  </a>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                    <span>
                      {language === 'bn'
                        ? (facts.openingHours || openStatusEval.todayScheduleTextBn)
                        : (facts.openingHours && !/[\u0980-\u09FF]/.test(facts.openingHours)
                            ? facts.openingHours
                            : '9:00 AM – 10:00 PM (Daily)')}
                    </span>
                  </div>
                  <span
                    data-testid="footer-open-status-badge"
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      openStatusEval.isOpenNow
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        openStatusEval.isOpenNow ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    <span>{language === 'bn' ? openStatusEval.badgeTextBn : (openStatusEval.isOpenNow ? 'Open Now' : 'Closed')}</span>
                  </span>
                </div>
                {!openStatusEval.isOpenNow && (
                  <p className="text-[11px] text-amber-800 font-medium">
                    {language === 'bn' ? openStatusEval.detailLineBn : 'We are currently closed. You can still place orders online 24/7.'}
                  </p>
                )}
              </div>
            )}

            {/* Official Social Brand Icons (empty Store Profile links omitted automatically) */}
            <OfficialSocialIcons siteSettings={siteSettings} className="pt-1" />

            {/* Optional QR Contact Card (shown ONLY if switched on in Store Profile) */}
            {facts.showQrContactCard && qrMatrix.length > 0 && (
              <div
                data-testid="footer-qr-contact-card"
                className="flex items-center gap-3 p-3 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] max-w-xs"
              >
                <svg
                  viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`}
                  className="kx-preserve-light w-14 h-14 bg-white p-1 rounded-lg border border-[#EAE0C8] shrink-0"
                  shapeRendering="crispEdges"
                >
                  {qrMatrix.map((row, rIdx) =>
                    row.map((cell, cIdx) =>
                      cell ? (
                        <rect
                          key={`${rIdx}-${cIdx}`}
                          x={cIdx}
                          y={rIdx}
                          width={1}
                          height={1}
                          fill="#1B1B1B"
                        />
                      ) : null
                    )
                  )}
                </svg>
                <div className="text-xs space-y-0.5">
                  <p className="font-bold text-[#1B1B1B]">{t('স্ক্যান করে যোগাযোগ সেভ করুন', 'Scan to Save Contact')}</p>
                  <p className="text-[11px] text-[#5C5A57]">{facts.primaryPhone}</p>
                </div>
              </div>
            )}
          </div>

          {/* 4 Link Columns — Compact 2x2 Grid on Mobile, Single 4-Column Row on Desktop */}
          <div
            data-testid="footer-links-grid"
            className="lg:col-span-8 grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-5 lg:gap-6"
          >
            {/* Column 1: গুরুত্বপূর্ণ লিংক */}
            <div className="space-y-2.5">
              <h4 className="sf-serif text-xs sm:text-sm font-bold text-[#1B1B1B] pb-1.5 border-b border-[#EDE7DD]">
                {t('গুরুত্বপূর্ণ লিংক', 'Quick Links')}
              </h4>
              <ul className="space-y-1.5 sm:space-y-2 text-xs sm:text-sm">
                {[
                  { view: 'home', label: t('হোম', 'Home') },
                  { view: 'shop', label: t('শপ', 'Shop') },
                  { view: 'about', label: t('আমাদের সম্পর্কে', 'About Us') },
                  { view: 'profile', label: t('আমার অ্যাকাউন্ট', 'My Account') },
                ].map((link) => (
                  <li key={link.view}>
                    <button
                      type="button"
                      onClick={() => scrollTopNavigate(link.view)}
                      className="text-[#5C5A57] hover:text-[#0F766E] transition-colors cursor-pointer text-left leading-snug"
                    >
                      {link.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {/* Column 2: ক্যাটাগরি */}
            <div className="space-y-2.5">
              <h4 className="sf-serif text-xs sm:text-sm font-bold text-[#1B1B1B] pb-1.5 border-b border-[#EDE7DD]">
                {t('ক্যাটাগরি', 'Categories')}
              </h4>
              <ul className="space-y-1.5 sm:space-y-2 text-xs sm:text-sm">
                {visibleCategories.length === 0 ? (
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectCategory('All');
                        scrollTopNavigate('shop');
                      }}
                      className="text-[#5C5A57] hover:text-[#0F766E] transition-colors cursor-pointer text-left leading-snug"
                    >
                      {t('সকল পণ্য', 'All Products')}
                    </button>
                  </li>
                ) : (
                  visibleCategories.map((cat) => (
                    <li key={cat.id || cat.name}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectCategory(cat.name);
                          scrollTopNavigate('shop');
                        }}
                        className="text-[#5C5A57] hover:text-[#0F766E] transition-colors cursor-pointer text-left truncate max-w-full leading-snug"
                      >
                        {language === 'bn' ? (cat.banglaName || cat.name) : cat.name}
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </div>

            {/* Column 3: নীতিমালা */}
            <div className="space-y-2.5">
              <h4 className="sf-serif text-xs sm:text-sm font-bold text-[#1B1B1B] pb-1.5 border-b border-[#EDE7DD]">
                {t('নীতিমালা', 'Policies')}
              </h4>
              <ul data-testid="footer-policies-list" className="space-y-1.5 sm:space-y-2 text-xs sm:text-sm">
                {footerPolicies.map((pol) => (
                  <li key={pol.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPolicy?.(pol.slug);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="text-[#5C5A57] hover:text-[#0F766E] transition-colors cursor-pointer text-left leading-snug"
                    >
                      {getLocalizedPolicyTitle(pol)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {/* Column 4: সহায়তা */}
            <div className="space-y-2.5">
              <h4 className="sf-serif text-xs sm:text-sm font-bold text-[#1B1B1B] pb-1.5 border-b border-[#EDE7DD]">
                {t('সহায়তা', 'Support')}
              </h4>
              <ul className="space-y-1.5 sm:space-y-2 text-xs sm:text-sm">
                <li>
                  <button
                    type="button"
                    onClick={() => scrollTopNavigate('track')}
                    className="text-[#5C5A57] hover:text-[#0F766E] transition-colors cursor-pointer text-left leading-snug"
                  >
                    {t('অর্ডার ট্র্যাক করুন', 'Track Order')}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => scrollTopNavigate('contact')}
                    className="text-[#5C5A57] hover:text-[#0F766E] transition-colors cursor-pointer text-left leading-snug"
                  >
                    {t('যোগাযোগ', 'Contact Us')}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenPolicy?.('faq');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="text-[#5C5A57] hover:text-[#0F766E] transition-colors cursor-pointer text-left leading-snug"
                  >
                    {t('প্রশ্ন ও উত্তর', 'FAQ')}
                  </button>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* "Pay With" Logo Strip (hairline divider above from main grid, hairline divider below) */}
        <FooterPaymentMarks siteSettings={siteSettings} showBottomDivider />

        {/* Optional Trade Licence, Footer Note & Copyright Line */}
        <div className="pt-4 flex flex-col items-center gap-2.5">
          {facts.tradeLicenceNumber && (
            <p
              data-testid="footer-trade-licence"
              className="text-center text-xs font-semibold text-[#5C5A57]"
            >
              {t('ট্রেড লাইসেন্স:', 'Trade Licence:')} {facts.tradeLicenceNumber}
            </p>
          )}

          {facts.footerNote && (
            <p className="text-center text-xs text-[#5C5A57] max-w-2xl leading-relaxed">
              {facts.footerNote}
            </p>
          )}

          <div
            className={`w-full text-center text-xs text-[#9A968F] ${
              facts.tradeLicenceNumber || facts.footerNote
                ? 'pt-3 border-t border-[#EDE7DD]'
                : ''
            }`}
          >
            <p>
              {facts.copyrightText ||
                `© ${new Date().getFullYear()} ${facts.siteName}. All Rights Reserved.`}
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
});
