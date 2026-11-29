import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  HelpCircle,
  ChevronDown,
  ArrowLeft,
  Phone,
  Mail,
  MapPin,
  Search,
  Printer,
  Share2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { FAQItem, SiteSettings, StorePolicy } from '../types/index.ts';
import {
  DEFAULT_STORE_POLICIES,
  DEFAULT_FAQS,
  getDynamicDefaultFaqs,
  sanitizeStorefrontPolicyText,
} from '../data/defaultPolicies.ts';
import { getStoreContactInfo } from '../utils/storefrontHelpers.ts';
import {
  preparePolicyStorefrontHtml,
  resolvePublishedPolicyBySlug,
  normalizeStorePolicyRecord,
} from '../utils/policyRichTextEngine.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

export type PolicyTab = string;

interface PolicyViewProps {
  initialTab?: PolicyTab;
  siteSettings?: SiteSettings;
  privacyPolicyText?: string;
  termsOfServiceText?: string;
  refundPolicyText?: string;
  returnPolicyText?: string;
  exchangePolicyText?: string;
  storePolicies?: StorePolicy[];
  faqs?: FAQItem[];
  onNavigate: (view: string) => void;
  onOpenPolicy?: (slug: string) => void;
  onSelectCategory?: (category: string) => void;
}

function formatStorefrontPolicyDate(isoString?: string): string {
  if (!isoString) return '২২ নভেম্বর ২০২৬';
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return d.toLocaleDateString('bn-BD', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return isoString;
  }
}

export const PolicyView: React.FC<PolicyViewProps> = ({
  initialTab = 'return',
  siteSettings,
  privacyPolicyText,
  termsOfServiceText,
  refundPolicyText,
  returnPolicyText,
  exchangePolicyText,
  storePolicies,
  faqs = DEFAULT_FAQS,
  onNavigate,
  onOpenPolicy,
}) => {
  const { language, t } = useLanguage();
  const [activeSlug, setActiveSlug] = useState<string>(initialTab || 'return');
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  // FAQ-only state (used only when activeSlug === 'faq')
  const [faqSearch, setFaqSearch] = useState('');
  const [selectedFaqCat, setSelectedFaqCat] = useState<string>('All');
  const [openFaqId, setOpenFaqId] = useState<string | null>(
    faqs[0]?.id || 'faq-1'
  );

  useEffect(() => {
    if (initialTab) {
      setActiveSlug(initialTab);
    }
  }, [initialTab]);

  // Build effective policy list combining storePolicies + legacy text overrides
  const effectivePolicies: StorePolicy[] = useMemo(() => {
    const baseList =
      Array.isArray(storePolicies) && storePolicies.length > 0
        ? storePolicies
        : Array.isArray(siteSettings?.storePolicies) &&
          siteSettings!.storePolicies!.length > 0
        ? siteSettings!.storePolicies!
        : DEFAULT_STORE_POLICIES.map((p) => {
            if (p.slug === 'return' && returnPolicyText) {
              return { ...p, content: returnPolicyText };
            }
            if (p.slug === 'exchange' && exchangePolicyText) {
              return { ...p, content: exchangePolicyText };
            }
            if (p.slug === 'privacy' && privacyPolicyText) {
              return { ...p, content: privacyPolicyText };
            }
            if (p.slug === 'terms' && termsOfServiceText) {
              return { ...p, content: termsOfServiceText };
            }
            if (p.slug === 'refund' && refundPolicyText) {
              return { ...p, content: refundPolicyText };
            }
            return p;
          });

    return baseList.map((p, idx) => normalizeStorePolicyRecord(p, idx));
  }, [
    storePolicies,
    siteSettings?.storePolicies,
    returnPolicyText,
    exchangePolicyText,
    privacyPolicyText,
    termsOfServiceText,
    refundPolicyText,
  ]);

  // All published store policies for the top policy switcher (sorted in admin order)
  const publishedSwitcherPolicies: StorePolicy[] = useMemo(() => {
    return effectivePolicies
      .filter((p) => p.status === 'published' && p.active !== false)
      .sort((a, b) => a.order - b.order);
  }, [effectivePolicies]);

  // §4 Single source of truth for Store Contact Block
  const storeContact = useMemo(
    () => getStoreContactInfo(siteSettings),
    [siteSettings]
  );

  const isFaqPage =
    activeSlug.toLowerCase() === 'faq' || activeSlug.toLowerCase() === 'help';

  // Resolve the requested single published policy (Drafts return null and NEVER render on storefront)
  const activePolicy: StorePolicy | null = useMemo(() => {
    if (isFaqPage) return null;
    return resolvePublishedPolicyBySlug(
      activeSlug,
      { storePolicies: effectivePolicies },
      effectivePolicies
    );
  }, [activeSlug, effectivePolicies, isFaqPage]);

  // Prepare sanitised HTML for single-column reading (with live delivery/contact normalization)
  const preparedPolicy = useMemo(() => {
    if (!activePolicy) return { html: '', toc: [] };
    const normalizedContent = sanitizeStorefrontPolicyText(
      activePolicy.content || '',
      siteSettings
    );
    return preparePolicyStorefrontHtml(normalizedContent);
  }, [activePolicy, siteSettings]);

  const handleSwitchPolicy = (targetSlug: string) => {
    const clean = (targetSlug || '').trim();
    if (!clean) return;
    setActiveSlug(clean);
    if (onOpenPolicy) {
      onOpenPolicy(clean);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleCopyShareLink = () => {
    if (!activePolicy) return;
    try {
      const shareUrl = `${window.location.origin}/policy/${encodeURIComponent(
        activePolicy.slug
      )}`;
      navigator.clipboard?.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {}
  };

  // ============================================================================
  // SEPARATE FAQ PAGE (when user explicitly visits /?view=faq)
  // ============================================================================
  if (isFaqPage) {
    const rawFaqs =
      Array.isArray(faqs) && faqs.length > 0 && faqs !== DEFAULT_FAQS
        ? faqs
        : getDynamicDefaultFaqs(siteSettings);
    const safeFaqs = rawFaqs.map((item) => ({
      ...item,
      question: sanitizeStorefrontPolicyText(item.question, siteSettings),
      answer: sanitizeStorefrontPolicyText(item.answer, siteSettings),
    }));
    const faqCategories = [
      'All',
      ...Array.from(new Set(safeFaqs.map((f) => f.category))),
    ];
    const filteredFaqs = safeFaqs.filter((item) => {
      const matchesCat =
        selectedFaqCat === 'All' || item.category === selectedFaqCat;
      const matchesQuery =
        !faqSearch.trim() ||
        item.question.toLowerCase().includes(faqSearch.toLowerCase()) ||
        item.answer.toLowerCase().includes(faqSearch.toLowerCase());
      return matchesCat && matchesQuery;
    });

    return (
      <div className="min-h-screen bg-slate-50 pb-20">
        <div className="bg-white border-b border-slate-200 py-8 sm:py-10">
          <div className="max-w-3xl mx-auto px-4 sm:px-6">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 mb-4"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t('হোম পাতায় ফিরুন', 'Back to Home')}</span>
            </button>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                <HelpCircle className="w-5 h-5" />
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
                {t('সাধারণ জিজ্ঞাসা', 'Frequently Asked Questions')}
              </h1>
            </div>
          </div>
        </div>

        <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-8 space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={faqSearch}
                onChange={(e) => setFaqSearch(e.target.value)}
                placeholder={t('প্রশ্ন খুঁজুন...', 'Search questions...')}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm text-slate-900 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {faqCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedFaqCat(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    selectedFaqCat === cat
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cat === 'All' ? t('সব', 'All') : cat}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {filteredFaqs.map((faq) => {
              const isOpen = openFaqId === faq.id;
              return (
                <div
                  key={faq.id}
                  className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left"
                  >
                    <span className="text-sm sm:text-base font-bold text-slate-900">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-5 pt-1 text-sm text-slate-600 leading-relaxed border-t border-slate-100">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // DRAFT OR UNPUBLISHED GUARD: Draft policies NEVER appear on the storefront
  // ============================================================================
  if (!activePolicy) {
    return (
      <div className="min-h-[70vh] bg-slate-50 flex items-center justify-center px-4 py-16">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs max-w-md w-full p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900">
            {t('এই পলিসি পাতাটি বর্তমানে উপলব্ধ নয়', 'This policy page is currently unavailable')}
          </h1>
          <p className="text-sm text-slate-600">
            {t('অনুরোধ করা পলিসি পাতাটি খুঁজে পাওয়া যায়নি অথবা এখনও প্রকাশিত হয়নি।', 'The requested policy page could not be found or has not been published yet.')}
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t('হোম পাতায় ফিরুন', 'Back to Home')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // DEDICATED STOREFRONT SINGLE-COLUMN POLICY PAGE (/policy/<slug>)
  // ============================================================================
  return (
    <div
      data-testid={`storefront-policy-page-${activePolicy.slug}`}
      className="min-h-screen bg-slate-50 pb-20 overflow-x-hidden"
    >
      {/* Clean Page Header: Policy Title + Top Policy Switcher Row */}
      <div className="bg-white border-b border-slate-200 py-5 sm:py-8">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2.5 mb-4 no-print">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t('হোম পাতায় ফিরুন', 'Back to Home')}</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{t('লিঙ্ক কপি হয়েছে', 'Link Copied')}</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{t('লিঙ্ক কপি', 'Copy Link')}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{t('প্রিন্ট করুন', 'Print')}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <h1 className="text-xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-snug">
              {activePolicy.title}
            </h1>
          </div>

          {/* PART B — Top Policy Switcher Row (all published store policies, fits 360px cleanly) */}
          {publishedSwitcherPolicies.length > 0 && (
            <nav
              data-testid="policy-top-switcher"
              aria-label="সকল পলিসি পাতা"
              className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2 no-print"
            >
              {publishedSwitcherPolicies.map((pol) => {
                const isCurrent =
                  pol.id === activePolicy.id ||
                  pol.slug.toLowerCase() === activePolicy.slug.toLowerCase();
                const displayName = (pol.title || pol.titleBn || '').trim();
                return (
                  <button
                    key={pol.id}
                    type="button"
                    data-testid={`policy-switcher-tab-${pol.slug}`}
                    aria-current={isCurrent ? 'page' : undefined}
                    onClick={() => handleSwitchPolicy(pol.slug)}
                    className={`px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer text-left leading-snug ${
                      isCurrent
                        ? 'bg-[#0F766E] text-white shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200/80 text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    {displayName}
                  </button>
                );
              })}
            </nav>
          )}
        </div>
      </div>

      {/* PART A & C — Clean Single-Column Reading Layout (No TOC sidebar, responsive text size) */}
      <div className="max-w-3xl mx-auto px-3.5 sm:px-6 pt-5 sm:pt-8 space-y-6">
        {/* Policy Body Article */}
        <article className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-8 md:p-10">
          <div
            data-testid="policy-article-body"
            className="kenax-policy-prose kenax-policy-storefront-prose max-w-[72ch] mx-auto"
            dangerouslySetInnerHTML={{ __html: preparedPolicy.html }}
          />
        </article>

        {/* PART D — Help & Contact Box (email on one clean line without mid-word wrapping) */}
        <section
          data-testid="policy-store-profile-contact-block"
          className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-7 space-y-4"
        >
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            {t('সহায়তা ও যোগাযোগ', 'Help & Contact')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <a
              href={`tel:${storeContact.phone.replace(/\s+/g, '')}`}
              className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100 transition-colors"
            >
              <Phone className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500">{t('ফোন / WhatsApp', 'Phone / WhatsApp')}</p>
                <p className="text-sm font-bold text-slate-900 break-words">
                  {storeContact.phone}
                </p>
              </div>
            </a>

            <a
              href={`mailto:${storeContact.email}`}
              data-testid="policy-contact-email-card"
              className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100 transition-colors"
            >
              <Mail className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-500">{t('ইমেইল', 'Email')}</p>
                <p
                  data-testid="policy-contact-email-value"
                  className="text-xs sm:text-[13px] font-bold text-slate-900 whitespace-nowrap overflow-hidden text-ellipsis"
                  title={storeContact.email}
                >
                  {storeContact.email}
                </p>
              </div>
            </a>

            <div className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
              <MapPin className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500">{t('ঠিকানা', 'Address')}</p>
                <p className="text-sm font-bold text-slate-900 break-words">
                  {storeContact.address}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Small subtle last-updated line at the bottom */}
        <p
          data-testid="policy-last-updated"
          className="text-xs text-slate-400 pt-1 text-right"
        >
          {t('সর্বশেষ হালনাগাদ:', 'Last Updated:')}{' '}
          {language === 'bn'
            ? formatStorefrontPolicyDate(activePolicy.updatedAt)
            : activePolicy.updatedAt
            ? new Date(activePolicy.updatedAt).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'November 22, 2026'}
        </p>
      </div>
    </div>
  );
};
