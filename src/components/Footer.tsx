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
import { useLanguage } from '../context/LanguageContext';
import { countProductsForCategory } from '../utils/storefrontHelpers';
import { getVisibleStorefrontCategories } from '../utils/categoryTaxonomy';
import { DEFAULT_STORE_POLICIES } from '../data/defaultPolicies';
import { getStorefrontFooterPoliciesLite as getStorefrontFooterPolicies } from '../utils/policySlugHelper';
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
import {
  buildDefaultFooterColumns,
  resolvePageBlocks,
  type StorePageBlock,
} from '../utils/storePageBuilder';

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

      const fbPromise = import('../lib/firebase').then((m) =>
        m.saveNewsletterSubscriber(cleanEmail, 'footer')
      );
      await Promise.race([
        Promise.allSettled([serverPromise, fbPromise]),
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
    if (!categories || categories.length === 0) return [];
    const hideEmpty = Boolean(siteSettings?.hideEmptyCategoriesInStorefront);
    if (hideEmpty && (!products || products.length === 0)) return [];
    const base = getVisibleStorefrontCategories(categories, products, hideEmpty);
    return (hideEmpty
      ? base.filter((c) => countProductsForCategory(products, c.name) > 0)
      : base
    ).slice(0, 6);
  }, [categories, products, siteSettings?.hideEmptyCategoriesInStorefront]);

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

  const footerBlocks = React.useMemo(
    () => resolvePageBlocks('footer', siteSettings).filter((b) => b.enabled !== false),
    [siteSettings]
  );

  const handleFooterLinkTarget = (rawTarget: string) => {
    const target = (rawTarget || '').trim();
    if (!target) return;
    if (target.startsWith('policy:')) {
      onOpenPolicy?.(target.replace('policy:', '').trim());
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (/^https?:\/\//i.test(target)) {
      window.location.href = target;
      return;
    }
    scrollTopNavigate(target);
  };

  const renderNewsletterBlock = (block: StorePageBlock) => {
    const customPlaceholder = (block.placeholder || '').trim();
    const customBtnLabel = (block.buttonLabel || '').trim();
    const incentiveText = (block.incentiveText || '').trim();

    return (
      <div className="p-4 sm:p-6 mb-8 sm:mb-10 rounded-xl bg-[#FFF9EC] border border-[#EDE7DD] flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-center md:text-left">
          <div className="w-10 h-10 rounded-xl bg-white border border-[#EDE7DD] text-[#0F766E] flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div>
            <h3 className="sf-serif text-base sm:text-lg font-bold text-[#1B1B1B]">
              {(block.heading || '').trim() ||
                t('নতুন কালেকশন ও অফারের খবর পান', 'Get New Arrivals & Offers')}
            </h3>
            {incentiveText && (
              <p
                data-testid="footer-newsletter-incentive"
                className="text-xs font-semibold text-[#0F766E] mt-0.5"
              >
                {incentiveText}
              </p>
            )}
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
                placeholder={
                  customPlaceholder || t('আপনার ইমেইল লিখুন...', 'Enter your email...')
                }
                className="flex-1 min-w-0 sm:w-64 px-3.5 py-2.5 text-xs sm:text-sm rounded-xl bg-white border border-[#EDE7DD] text-[#1B1B1B] placeholder-[#9A968F]"
              />
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 sm:px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {isSubmitting
                    ? t('অপেক্ষা...', 'Wait...')
                    : customBtnLabel || t('সাবস্ক্রাইব', 'Subscribe')}
                </span>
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
    );
  };

  const renderBrandInfoBlock = (block: StorePageBlock, colClass: string) => (
    <div data-testid="footer-about-block" className={`${colClass} space-y-4`}>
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

      {block.showTrustPoints !== false && trustPoints.length > 0 && (
        <div data-testid="footer-trust-points" className="grid grid-cols-2 gap-2 pt-0.5">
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
                <span className="leading-snug">
                  {language === 'bn' ? tp.titleBn : (enTitles[tp.key] || tp.titleBn)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {block.showContactStrip !== false && (facts.primaryPhoneTel || facts.whatsappHref) && (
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

      {(facts.address || facts.primaryEmail || facts.secondaryPhone) && (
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
        </div>
      )}

      {block.showSocialIcons !== false && (
        <OfficialSocialIcons siteSettings={siteSettings} className="pt-1" />
      )}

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
            <p className="font-bold text-[#1B1B1B]">
              {t('স্ক্যান করে যোগাযোগ সেভ করুন', 'Scan to Save Contact')}
            </p>
            <p className="text-[11px] text-[#5C5A57]">{facts.primaryPhone}</p>
          </div>
        </div>
      )}
    </div>
  );

  const renderColumnsBlock = (block: StorePageBlock, colClass: string) => {
    const columns =
      Array.isArray(block.columns) && block.columns.length > 0
        ? block.columns
        : buildDefaultFooterColumns();
    const gridColsClass =
      columns.length <= 2
        ? 'grid-cols-2'
        : columns.length === 3
        ? 'grid-cols-2 lg:grid-cols-3'
        : 'grid-cols-2 lg:grid-cols-4';

    return (
      <div
        data-testid="footer-links-grid"
        className={`${colClass} grid ${gridColsClass} gap-x-4 gap-y-5 lg:gap-6`}
      >
        {columns.map((col) => {
          const kind = col.kind || 'custom';
          return (
            <div key={col.id} className="space-y-2.5">
              <h4 className="sf-serif text-xs sm:text-sm font-bold text-[#1B1B1B] pb-1.5 border-b border-[#EDE7DD]">
                {col.title}
              </h4>

              {kind === 'categories' ? (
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
              ) : kind === 'policies' ? (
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
              ) : (
                <ul className="space-y-1.5 sm:space-y-2 text-xs sm:text-sm">
                  {(col.links || []).map((lnk) => (
                    <li key={lnk.id}>
                      <button
                        type="button"
                        onClick={() => handleFooterLinkTarget(lnk.target)}
                        className="text-[#5C5A57] hover:text-[#0F766E] transition-colors cursor-pointer text-left leading-snug"
                      >
                        {lnk.label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  if (footerBlocks.length === 0) {
    return null;
  }

  const footerNodes: React.ReactNode[] = [];
  for (let i = 0; i < footerBlocks.length; i++) {
    const block = footerBlocks[i];
    const next = footerBlocks[i + 1];

    if (block.type === 'footer_newsletter') {
      footerNodes.push(<React.Fragment key={block.id}>{renderNewsletterBlock(block)}</React.Fragment>);
      continue;
    }

    if (
      (block.type === 'footer_brand_info' && next?.type === 'footer_columns') ||
      (block.type === 'footer_columns' && next?.type === 'footer_brand_info')
    ) {
      footerNodes.push(
        <div
          key={`${block.id}-${next.id}`}
          className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-9 pb-8 border-b border-[#EDE7DD]"
        >
          {block.type === 'footer_brand_info' ? (
            <>
              {renderBrandInfoBlock(block, 'lg:col-span-4')}
              {renderColumnsBlock(next, 'lg:col-span-8')}
            </>
          ) : (
            <>
              {renderColumnsBlock(block, 'lg:col-span-8')}
              {renderBrandInfoBlock(next, 'lg:col-span-4')}
            </>
          )}
        </div>
      );
      i += 1;
      continue;
    }

    if (block.type === 'footer_brand_info') {
      footerNodes.push(
        <div key={block.id} className="pb-8 border-b border-[#EDE7DD]">
          {renderBrandInfoBlock(block, 'w-full')}
        </div>
      );
      continue;
    }

    if (block.type === 'footer_columns') {
      footerNodes.push(
        <div key={block.id} className="pb-8 border-b border-[#EDE7DD]">
          {renderColumnsBlock(block, 'w-full')}
        </div>
      );
      continue;
    }

    if (block.type === 'footer_payment_logos') {
      footerNodes.push(
        <FooterPaymentMarks key={block.id} siteSettings={siteSettings} showBottomDivider />
      );
      continue;
    }

    if (block.type === 'footer_copyright') {
      const resolvedNote = block.useStoreNative
        ? facts.footerNote
        : typeof block.body === 'string' && block.body.trim()
        ? block.body.trim()
        : facts.footerNote;
      const resolvedCopy = block.useStoreNative
        ? facts.copyrightText
        : typeof block.heading === 'string' && block.heading.trim()
        ? block.heading.trim()
        : facts.copyrightText;

      footerNodes.push(
        <div key={block.id} className="pt-4 flex flex-col items-center gap-2.5">
          {facts.tradeLicenceNumber && (
            <p
              data-testid="footer-trade-licence"
              className="text-center text-xs font-semibold text-[#5C5A57]"
            >
              {t('ট্রেড লাইসেন্স:', 'Trade Licence:')} {facts.tradeLicenceNumber}
            </p>
          )}

          {resolvedNote && (
            <p className="text-center text-xs text-[#5C5A57] max-w-2xl leading-relaxed">
              {resolvedNote}
            </p>
          )}

          <div
            className={`w-full text-center text-xs text-[#9A968F] ${
              facts.tradeLicenceNumber || resolvedNote ? 'pt-3 border-t border-[#EDE7DD]' : ''
            }`}
          >
            <p>
              {resolvedCopy ||
                `© ${new Date().getFullYear()} ${facts.siteName}. All Rights Reserved.`}
            </p>
          </div>
        </div>
      );
      continue;
    }

    if (block.type === 'footer_info_block') {
      const title = (block.heading || '').trim();
      const body = (block.body || '').trim();
      if (title || body) {
        footerNodes.push(
          <div
            key={block.id}
            className="my-5 p-4 rounded-xl bg-[#FFF9EC] border border-[#EDE7DD] text-xs sm:text-sm text-[#5C5A57]"
          >
            {title && <h4 className="font-bold text-[#1B1B1B] mb-1">{title}</h4>}
            {body && <p className="leading-relaxed whitespace-pre-line">{body}</p>}
          </div>
        );
      }
    }
  }

  return (
    <footer
      data-storefront-footer="true"
      className="bg-white text-[#5C5A57] border-t border-[#EDE7DD] pt-8 sm:pt-12 pb-24 md:pb-10 overflow-x-clip"
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">{footerNodes}</div>
    </footer>
  );
});
