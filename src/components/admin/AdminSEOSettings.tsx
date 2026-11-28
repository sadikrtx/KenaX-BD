import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Globe,
  Search,
  Share2,
  CheckCircle2,
  Save,
  AlertTriangle,
  Eye,
  RefreshCw,
  ShieldCheck,
  Upload,
  Image as ImageIcon,
  Plus,
  X,
} from 'lucide-react';
import { SEOSettings, WebsiteSettings } from '../../types';
import { DEFAULT_SEO_SETTINGS } from '../../data/initialSettings';
import {
  applySEOMetaTags,
  computeSEOCompleteness,
  evaluateAllKeywords,
  parseKeywordsList,
  formatRobotsDirective,
  isValidCanonicalUrl,
} from '../../utils/seo';

interface AdminSEOSettingsProps {
  siteSettings: WebsiteSettings;
  onUpdateSettings: (newSettings: Partial<WebsiteSettings>) => Promise<boolean | void>;
  canEdit?: boolean;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
export function toBanglaDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function formatBanglaSaveTimestamp(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('bn-BD', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const AdminSEOSettings: React.FC<AdminSEOSettingsProps> = ({
  siteSettings,
  onUpdateSettings,
  canEdit = true,
}) => {
  const currentSeo: SEOSettings = useMemo(
    () => ({
      ...DEFAULT_SEO_SETTINGS,
      ...(siteSettings.seoSettings || {}),
      googleSiteVerification:
        siteSettings.seoSettings?.googleSiteVerification ||
        DEFAULT_SEO_SETTINGS.googleSiteVerification,
      robotsIndex:
        typeof siteSettings.seoSettings?.robotsIndex === 'boolean'
          ? siteSettings.seoSettings.robotsIndex
          : DEFAULT_SEO_SETTINGS.robotsIndex,
      robotsFollow:
        typeof siteSettings.seoSettings?.robotsFollow === 'boolean'
          ? siteSettings.seoSettings.robotsFollow
          : DEFAULT_SEO_SETTINGS.robotsFollow,
    }),
    [siteSettings.seoSettings]
  );

  // Card 1: গুগল সার্চ
  const [metaTitle, setMetaTitle] = useState<string>(
    currentSeo.metaTitle ?? DEFAULT_SEO_SETTINGS.metaTitle
  );
  const [metaDescription, setMetaDescription] = useState<string>(
    currentSeo.metaDescription ?? DEFAULT_SEO_SETTINGS.metaDescription
  );
  const [keywords, setKeywords] = useState<string[]>(() =>
    parseKeywordsList(currentSeo.metaKeywords ?? DEFAULT_SEO_SETTINGS.metaKeywords)
  );
  const [keywordInput, setKeywordInput] = useState<string>('');
  const [canonicalUrl, setCanonicalUrl] = useState<string>(
    currentSeo.canonicalUrl ?? DEFAULT_SEO_SETTINGS.canonicalUrl
  );

  // Card 2: সোশ্যাল শেয়ার
  const [ogTitle, setOgTitle] = useState<string>(
    currentSeo.ogTitle ?? DEFAULT_SEO_SETTINGS.ogTitle
  );
  const [ogDescription, setOgDescription] = useState<string>(
    currentSeo.ogDescription ?? DEFAULT_SEO_SETTINGS.ogDescription
  );
  const [ogImage, setOgImage] = useState<string>(
    currentSeo.ogImage ?? DEFAULT_SEO_SETTINGS.ogImage
  );
  const [ogType, setOgType] = useState<string>(
    currentSeo.ogType || DEFAULT_SEO_SETTINGS.ogType || 'website'
  );
  const [ogUrl, setOgUrl] = useState<string>(
    currentSeo.ogUrl || currentSeo.canonicalUrl || DEFAULT_SEO_SETTINGS.ogUrl
  );
  const [ogSiteName, setOgSiteName] = useState<string>(
    currentSeo.ogSiteName || DEFAULT_SEO_SETTINGS.ogSiteName || 'KenaX BD'
  );
  const [ogLocale, setOgLocale] = useState<string>(
    currentSeo.ogLocale || DEFAULT_SEO_SETTINGS.ogLocale || 'bn_BD'
  );
  const [ogImageAlt, setOgImageAlt] = useState<string>(
    currentSeo.ogImageAlt || DEFAULT_SEO_SETTINGS.ogImageAlt || 'KenaX BD Logo'
  );

  const [twitterCard, setTwitterCard] = useState<string>(
    currentSeo.twitterCard || DEFAULT_SEO_SETTINGS.twitterCard || 'summary_large_image'
  );
  const [twitterTitle, setTwitterTitle] = useState<string>(currentSeo.twitterTitle ?? '');
  const [twitterDescription, setTwitterDescription] = useState<string>(
    currentSeo.twitterDescription ?? ''
  );
  const [twitterImage, setTwitterImage] = useState<string>(currentSeo.twitterImage ?? '');

  // Card 4: যাচাই ও টেকনিক্যাল
  const [robotsIndex, setRobotsIndex] = useState<boolean>(currentSeo.robotsIndex !== false);
  const [robotsFollow, setRobotsFollow] = useState<boolean>(currentSeo.robotsFollow !== false);

  const [lastSavedAt, setLastSavedAt] = useState<string | undefined>(currentSeo.updatedAt);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const ogFileInputRef = useRef<HTMLInputElement | null>(null);

  // Saved baseline snapshot for honest dirty-state tracking
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    JSON.stringify({
      metaTitle: (currentSeo.metaTitle ?? DEFAULT_SEO_SETTINGS.metaTitle).trim(),
      metaDescription: (currentSeo.metaDescription ?? DEFAULT_SEO_SETTINGS.metaDescription).trim(),
      metaKeywords: parseKeywordsList(
        currentSeo.metaKeywords ?? DEFAULT_SEO_SETTINGS.metaKeywords
      ).join(', '),
      canonicalUrl: (currentSeo.canonicalUrl ?? DEFAULT_SEO_SETTINGS.canonicalUrl).trim(),
      ogTitle: (currentSeo.ogTitle ?? DEFAULT_SEO_SETTINGS.ogTitle).trim(),
      ogDescription: (currentSeo.ogDescription ?? DEFAULT_SEO_SETTINGS.ogDescription).trim(),
      ogImage: (currentSeo.ogImage ?? DEFAULT_SEO_SETTINGS.ogImage).trim(),
      ogType: currentSeo.ogType || 'website',
      ogUrl: (currentSeo.ogUrl || currentSeo.canonicalUrl || DEFAULT_SEO_SETTINGS.ogUrl).trim(),
      ogSiteName: (currentSeo.ogSiteName || DEFAULT_SEO_SETTINGS.ogSiteName || 'KenaX BD').trim(),
      ogLocale: (currentSeo.ogLocale || DEFAULT_SEO_SETTINGS.ogLocale || 'bn_BD').trim(),
      ogImageAlt: (
        currentSeo.ogImageAlt ||
        DEFAULT_SEO_SETTINGS.ogImageAlt ||
        'KenaX BD Logo'
      ).trim(),
      twitterCard: currentSeo.twitterCard || 'summary_large_image',
      twitterTitle: (currentSeo.twitterTitle ?? '').trim(),
      twitterDescription: (currentSeo.twitterDescription ?? '').trim(),
      twitterImage: (currentSeo.twitterImage ?? '').trim(),
      robotsIndex: currentSeo.robotsIndex !== false,
      robotsFollow: currentSeo.robotsFollow !== false,
    })
  );

  useEffect(() => {
    if (siteSettings.seoSettings?.updatedAt) {
      setLastSavedAt(siteSettings.seoSettings.updatedAt);
    }
  }, [siteSettings.seoSettings?.updatedAt]);

  const serializedDraft = useMemo(
    () =>
      JSON.stringify({
        metaTitle: metaTitle.trim(),
        metaDescription: metaDescription.trim(),
        metaKeywords: keywords.join(', '),
        canonicalUrl: canonicalUrl.trim(),
        ogTitle: ogTitle.trim(),
        ogDescription: ogDescription.trim(),
        ogImage: ogImage.trim(),
        ogType,
        ogUrl: ogUrl.trim(),
        ogSiteName: ogSiteName.trim(),
        ogLocale: ogLocale.trim(),
        ogImageAlt: ogImageAlt.trim(),
        twitterCard,
        twitterTitle: twitterTitle.trim(),
        twitterDescription: twitterDescription.trim(),
        twitterImage: twitterImage.trim(),
        robotsIndex,
        robotsFollow,
      }),
    [
      metaTitle,
      metaDescription,
      keywords,
      canonicalUrl,
      ogTitle,
      ogDescription,
      ogImage,
      ogType,
      ogUrl,
      ogSiteName,
      ogLocale,
      ogImageAlt,
      twitterCard,
      twitterTitle,
      twitterDescription,
      twitterImage,
      robotsIndex,
      robotsFollow,
    ]
  );

  const isDirty = serializedDraft !== savedSnapshot;

  // Preservation of existing Google verification tag (value is never shown or altered)
  const storedVerificationValue =
    siteSettings.seoSettings?.googleSiteVerification ||
    DEFAULT_SEO_SETTINGS.googleSiteVerification ||
    '';
  const hasGoogleVerification = Boolean(storedVerificationValue.trim().length > 0);

  const draftSeoObject: SEOSettings = useMemo(
    () => ({
      metaTitle: metaTitle.trim(),
      metaDescription: metaDescription.trim(),
      metaKeywords: keywords.join(', '),
      canonicalUrl: canonicalUrl.trim(),
      ogTitle: ogTitle.trim(),
      ogDescription: ogDescription.trim(),
      ogImage: ogImage.trim(),
      ogType,
      ogUrl: ogUrl.trim(),
      ogSiteName: ogSiteName.trim(),
      ogLocale: ogLocale.trim(),
      ogImageAlt: ogImageAlt.trim(),
      twitterCard,
      twitterTitle: twitterTitle.trim(),
      twitterDescription: twitterDescription.trim(),
      twitterImage: twitterImage.trim(),
      googleSiteVerification: storedVerificationValue,
      robotsIndex,
      robotsFollow,
    }),
    [
      metaTitle,
      metaDescription,
      keywords,
      canonicalUrl,
      ogTitle,
      ogDescription,
      ogImage,
      ogType,
      ogUrl,
      ogSiteName,
      ogLocale,
      ogImageAlt,
      twitterCard,
      twitterTitle,
      twitterDescription,
      twitterImage,
      storedVerificationValue,
      robotsIndex,
      robotsFollow,
    ]
  );

  // §1 Completeness Donut ("X/Y সম্পূর্ণ")
  const completeness = useMemo(() => computeSEOCompleteness(draftSeoObject), [draftSeoObject]);

  // §2 Per-chip keyword evaluation against live metaTitle and metaDescription
  const keywordEvaluations = useMemo(
    () => evaluateAllKeywords(keywords.join(', '), metaTitle, metaDescription),
    [keywords, metaTitle, metaDescription]
  );

  const handleAddKeywordChip = () => {
    const parts = parseKeywordsList(keywordInput);
    if (parts.length === 0) return;
    setKeywords((prev) => {
      const existingLower = new Set(prev.map((k) => k.toLowerCase()));
      const next = [...prev];
      for (const p of parts) {
        if (!existingLower.has(p.toLowerCase())) {
          existingLower.add(p.toLowerCase());
          next.push(p);
        }
      }
      return next;
    });
    setKeywordInput('');
  };

  const handleKeywordKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      handleAddKeywordChip();
    }
  };

  const handleRemoveKeywordChip = (targetKw: string) => {
    setKeywords((prev) => prev.filter((k) => k.toLowerCase() !== targetKw.toLowerCase()));
  };

  // Existing app image upload mechanism (FileReader -> DataURL)
  const handleOgImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result;
      if (typeof result === 'string' && result) {
        setOgImage(result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Use Store Profile logo / store share asset (single source, never external stock URL)
  const storeProfileAsset =
    siteSettings.customLogo && !siteSettings.customLogo.includes('images.unsplash.com')
      ? siteSettings.customLogo
      : DEFAULT_SEO_SETTINGS.ogImage;

  const handleUseStoreProfileImage = () => {
    setOgImage(storeProfileAsset);
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canEdit || isSaving) return;

    setIsSaving(true);
    const nowIso = new Date().toISOString();

    const updatedSeo: SEOSettings = {
      ...draftSeoObject,
      // Byte-for-byte untouched preservation of Google verification tag
      googleSiteVerification: storedVerificationValue,
      updatedAt: nowIso,
    };

    try {
      await onUpdateSettings({
        seoSettings: updatedSeo,
      });
      applySEOMetaTags(updatedSeo);
      setLastSavedAt(nowIso);
      setSavedSnapshot(serializedDraft);
    } catch (err) {
      console.error('Failed to save SEO settings:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // Character counter color helper: slate normally, amber near limit, red over
  const getTitleCounterClass = (len: number) => {
    if (len > 60) return 'text-rose-600 font-bold';
    if (len >= 51) return 'text-[#D97706] font-bold';
    return 'text-slate-500 font-medium';
  };

  const getDescCounterClass = (len: number) => {
    if (len > 160) return 'text-rose-600 font-bold';
    if (len >= 145) return 'text-[#D97706] font-bold';
    return 'text-slate-500 font-medium';
  };

  // Effective preview values (with Twitter → OG fallbacks)
  const previewTitle = metaTitle.trim() || DEFAULT_SEO_SETTINGS.metaTitle;
  const previewDescription = metaDescription.trim() || DEFAULT_SEO_SETTINGS.metaDescription;
  const previewCanonical = canonicalUrl.trim() || DEFAULT_SEO_SETTINGS.canonicalUrl;

  const previewOgTitle = ogTitle.trim() || previewTitle;
  const previewOgDescription = ogDescription.trim() || previewDescription;
  const previewOgImage = ogImage.trim() || DEFAULT_SEO_SETTINGS.ogImage;
  const previewOgUrl = ogUrl.trim() || previewCanonical;

  const previewTwitterTitle = twitterTitle.trim() || previewOgTitle;
  const previewTwitterDescription = twitterDescription.trim() || previewOgDescription;
  const previewTwitterImage = twitterImage.trim() || previewOgImage;

  const previewHostname = useMemo(() => {
    try {
      return new URL(previewOgUrl).hostname;
    } catch {
      return 'gen-lang-client-0077501500.web.app';
    }
  }, [previewOgUrl]);

  // SVG Donut metrics (radius 18, circumference ~113.1)
  const donutRadius = 18;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const donutProgress =
    completeness.total > 0 ? completeness.completed / completeness.total : 0;
  const donutDashoffset = donutCircumference * (1 - donutProgress);

  const formattedSaveTime = formatBanglaSaveTimestamp(lastSavedAt);

  return (
    <form onSubmit={handleSave} className="space-y-5 pb-8">
      {/* Top Header Strip: Title + Completeness Donut + True Save State + Save Button */}
      <div className="bg-[#FFF9EC] dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-[#F2A007]/30 dark:border-slate-800 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Left: Heading & Completeness Donut */}
          <div className="flex items-center justify-between sm:justify-start gap-3.5">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                <Globe className="w-5 h-5" />
              </div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                এসইও ও মেটা ট্যাগ
              </h2>
            </div>

            {/* Completeness SVG Donut ("X/Y সম্পূর্ণ") */}
            <div
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              title={completeness.items
                .map((i) => `${i.passed ? '✓' : '✗'} ${i.label}`)
                .join('\n')}
            >
              <svg className="w-9 h-9 -rotate-90 shrink-0" viewBox="0 0 44 44">
                <circle
                  cx="22"
                  cy="22"
                  r={donutRadius}
                  fill="none"
                  className="stroke-[#E2E8F0] dark:stroke-[#24324A]"
                  strokeWidth="4.5"
                />
                <circle
                  cx="22"
                  cy="22"
                  r={donutRadius}
                  fill="none"
                  className={
                    completeness.completed === completeness.total
                      ? 'stroke-[#0F766E] dark:stroke-teal-400'
                      : 'stroke-[#F2A007] dark:stroke-amber-400'
                  }
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={donutCircumference}
                  strokeDashoffset={donutDashoffset}
                />
              </svg>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                {toBanglaDigits(completeness.completed)}/{toBanglaDigits(completeness.total)}{' '}
                সম্পূর্ণ
              </span>
            </div>
          </div>

          {/* Right: Honest Save State + Save Button */}
          <div className="flex items-center justify-between sm:justify-end gap-2.5">
            {isDirty ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#F2A007]/15 text-[#B45309] dark:text-[#F2A007] border border-[#F2A007]/40">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                সেভ করা হয়নি
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E]/10 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/25">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                {formattedSaveTime ? `সর্বশেষ সেভ: ${formattedSaveTime}` : 'সংরক্ষিত'}
              </span>
            )}

            <button
              type="submit"
              disabled={isSaving || !canEdit}
              className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-xs font-bold text-white shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {isSaving ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              সেভ
            </button>
          </div>
        </div>
      </div>

      {/* CARD 1: গুগল সার্চ */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <Search className="w-4 h-4 text-[#0F766E]" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">গুগল সার্চ</h3>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* মেটা টাইটেল */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                মেটা টাইটেল
              </label>
              <span className={`text-xs font-mono ${getTitleCounterClass(metaTitle.length)}`}>
                {toBanglaDigits(metaTitle.length)} / {toBanglaDigits(60)}
              </span>
            </div>
            <input
              type="text"
              value={metaTitle}
              disabled={!canEdit}
              onChange={(e) => setMetaTitle(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                metaTitle.length > 60
                  ? 'border-rose-400 focus:ring-rose-500'
                  : 'border-slate-300 dark:border-slate-700 focus:ring-[#0F766E]'
              }`}
            />
            {metaTitle.length > 60 && (
              <p className="text-xs text-rose-600 font-medium mt-1">
                মেটা টাইটেল ৬০ অক্ষরের বেশি হয়েছে — গুগল সার্চে কেটে যেতে পারে।
              </p>
            )}
          </div>

          {/* ক্যানোনিকাল URL */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                ক্যানোনিকাল URL
              </label>
            </div>
            <input
              type="url"
              value={canonicalUrl}
              disabled={!canEdit}
              onChange={(e) => setCanonicalUrl(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                canonicalUrl.trim() && !isValidCanonicalUrl(canonicalUrl)
                  ? 'border-rose-400 focus:ring-rose-500'
                  : 'border-slate-300 dark:border-slate-700 focus:ring-[#0F766E]'
              }`}
            />
            {canonicalUrl.trim() && !isValidCanonicalUrl(canonicalUrl) && (
              <p className="text-xs text-rose-600 font-medium mt-1">
                সঠিক https:// ক্যানোনিকাল URL দিন।
              </p>
            )}
          </div>

          {/* মেটা বর্ণনা */}
          <div className="lg:col-span-2">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                মেটা বর্ণনা
              </label>
              <span
                className={`text-xs font-mono ${getDescCounterClass(metaDescription.length)}`}
              >
                {toBanglaDigits(metaDescription.length)} / {toBanglaDigits(160)}
              </span>
            </div>
            <textarea
              rows={2}
              value={metaDescription}
              disabled={!canEdit}
              onChange={(e) => setMetaDescription(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                metaDescription.length > 160
                  ? 'border-rose-400 focus:ring-rose-500'
                  : 'border-slate-300 dark:border-slate-700 focus:ring-[#0F766E]'
              }`}
            />
            {metaDescription.length > 160 && (
              <p className="text-xs text-rose-600 font-medium mt-1">
                মেটা বর্ণনা ১৬০ অক্ষরের বেশি হয়েছে — গুগল সার্চে কেটে যেতে পারে।
              </p>
            )}
          </div>

          {/* কীওয়ার্ড (chips + §2 honest per-field check) */}
          <div className="lg:col-span-2 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                কীওয়ার্ড
              </label>
              <span className="text-xs text-slate-500 font-medium">
                {toBanglaDigits(keywords.length)}টি
              </span>
            </div>

            {canEdit && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={keywordInput}
                  onChange={(e) => setKeywordInput(e.target.value)}
                  onKeyDown={handleKeywordKeyDown}
                  placeholder="নতুন কীওয়ার্ড..."
                  className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
                <button
                  type="button"
                  onClick={handleAddKeywordChip}
                  className="px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  যোগ
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {keywordEvaluations.map((item) => (
                <div
                  key={item.keyword}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {item.keyword}
                    </div>
                    <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span
                        className={
                          item.inTitle
                            ? 'text-[#0F766E] dark:text-teal-400 font-semibold'
                            : 'text-slate-400'
                        }
                      >
                        শিরোনামে {item.inTitle ? '✓' : '✗'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span
                        className={
                          item.inDescription
                            ? 'text-[#0F766E] dark:text-teal-400 font-semibold'
                            : 'text-slate-400'
                        }
                      >
                        বর্ণনায় {item.inDescription ? '✓' : '✗'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-[#0F766E] dark:text-teal-400 font-semibold">
                        কীওয়ার্ডে ✓
                      </span>
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => handleRemoveKeywordChip(item.keyword)}
                      aria-label={`Remove ${item.keyword}`}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* CARD 2: সোশ্যাল শেয়ার */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <Share2 className="w-4 h-4 text-[#0F766E]" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">সোশ্যাল শেয়ার</h3>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* OG টাইটেল */}
          <div>
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              OG টাইটেল
            </label>
            <input
              type="text"
              value={ogTitle}
              disabled={!canEdit}
              onChange={(e) => setOgTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          {/* OG টাইপ */}
          <div>
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              OG টাইপ
            </label>
            <select
              value={ogType}
              disabled={!canEdit}
              onChange={(e) => setOgType(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            >
              <option value="website">website</option>
              <option value="product">product</option>
              <option value="article">article</option>
              <option value="store">store</option>
            </select>
          </div>

          {/* OG বর্ণনা */}
          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              OG বর্ণনা
            </label>
            <textarea
              rows={2}
              value={ogDescription}
              disabled={!canEdit}
              onChange={(e) => setOgDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          {/* OG ছবি (Thumbnail + Upload + Use Store Profile Image) */}
          <div className="lg:col-span-2 space-y-2">
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
              OG ছবি
            </label>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 p-3 rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
              <div className="w-20 h-14 rounded-lg overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                {ogImage ? (
                  <img
                    src={ogImage}
                    alt={ogImageAlt || 'OG Image'}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <ImageIcon className="w-5 h-5 text-slate-400" />
                )}
              </div>

              <div className="flex-1 w-full space-y-2">
                <input
                  type="text"
                  value={ogImage}
                  disabled={!canEdit}
                  onChange={(e) => setOgImage(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
                {canEdit && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={ogFileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleOgImageFileUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => ogFileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      ছবি আপলোড
                    </button>
                    <button
                      type="button"
                      onClick={handleUseStoreProfileImage}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      স্টোর প্রোফাইল ছবি
                    </button>
                  </div>
                )}
              </div>
            </div>
            {ogImage.includes('images.unsplash.com') && (
              <p className="text-xs text-rose-600 font-medium">
                বাহ্যিক স্টক ছবি (Unsplash) ব্যবহার করা যাবে না — নিজস্ব স্টোর ছবি ব্যবহার করুন।
              </p>
            )}
          </div>

          {/* og:url, og:site_name, og:locale, og:image:alt */}
          <div>
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              og:url
            </label>
            <input
              type="url"
              value={ogUrl}
              disabled={!canEdit}
              onChange={(e) => setOgUrl(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              og:site_name
            </label>
            <input
              type="text"
              value={ogSiteName}
              disabled={!canEdit}
              onChange={(e) => setOgSiteName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              og:locale
            </label>
            <input
              type="text"
              value={ogLocale}
              disabled={!canEdit}
              onChange={(e) => setOgLocale(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              og:image:alt
            </label>
            <input
              type="text"
              value={ogImageAlt}
              disabled={!canEdit}
              onChange={(e) => setOgImageAlt(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>
        </div>

        {/* Twitter Card Fields */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              Twitter Card টাইপ
            </label>
            <select
              value={twitterCard}
              disabled={!canEdit}
              onChange={(e) => setTwitterCard(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            >
              <option value="summary_large_image">summary_large_image</option>
              <option value="summary">summary</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              twitter:title
            </label>
            <input
              type="text"
              value={twitterTitle}
              disabled={!canEdit}
              onChange={(e) => setTwitterTitle(e.target.value)}
              placeholder={previewOgTitle}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
            {!twitterTitle.trim() && (
              <p className="text-[11px] text-[#0F766E] dark:text-teal-400 font-medium mt-1">
                খালি থাকলে OG মান ব্যবহৃত হবে
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              twitter:description
            </label>
            <input
              type="text"
              value={twitterDescription}
              disabled={!canEdit}
              onChange={(e) => setTwitterDescription(e.target.value)}
              placeholder={previewOgDescription}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
            {!twitterDescription.trim() && (
              <p className="text-[11px] text-[#0F766E] dark:text-teal-400 font-medium mt-1">
                খালি থাকলে OG মান ব্যবহৃত হবে
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              twitter:image
            </label>
            <input
              type="text"
              value={twitterImage}
              disabled={!canEdit}
              onChange={(e) => setTwitterImage(e.target.value)}
              placeholder={previewOgImage}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
            {!twitterImage.trim() && (
              <p className="text-[11px] text-[#0F766E] dark:text-teal-400 font-medium mt-1">
                খালি থাকলে OG মান ব্যবহৃত হবে
              </p>
            )}
          </div>
        </div>
      </div>

      {/* CARD 3: প্রিভিউ (Three live previews side by side on desktop, stacked on mobile) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <Eye className="w-4 h-4 text-[#0F766E]" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">প্রিভিউ</h3>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* 1. Google Search Result Preview */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-4 flex flex-col justify-between space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300 pb-2 border-b border-slate-200/80 dark:border-slate-800">
              গুগল সার্চ
            </div>
            <div className="space-y-1.5 pt-1 flex-1">
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 rounded-full bg-[#0F766E] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                  K
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {ogSiteName || 'KenaX BD'}
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono truncate">
                    {previewCanonical}
                  </div>
                </div>
              </div>
              <div className="text-sm font-semibold text-[#1a0dab] dark:text-blue-400 leading-snug line-clamp-2 break-words">
                {previewTitle}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3 break-words">
                {previewDescription}
              </div>
            </div>
          </div>

          {/* 2. Facebook / WhatsApp Share Card Preview */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-4 flex flex-col space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300 pb-2 border-b border-slate-200/80 dark:border-slate-800">
              ফেসবুক / হোয়াটসঅ্যাপ
            </div>
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-1 flex flex-col">
              <div className="h-36 bg-[#FFF9EC] dark:bg-slate-800 flex items-center justify-center overflow-hidden">
                {previewOgImage ? (
                  <img
                    src={previewOgImage}
                    alt={ogImageAlt || 'OG Preview'}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <ImageIcon className="w-6 h-6 text-slate-400" />
                )}
              </div>
              <div className="p-3 bg-slate-100/80 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-1">
                <div className="text-[10px] font-mono uppercase text-slate-500 truncate">
                  {previewHostname}
                </div>
                <div className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                  {previewOgTitle}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                  {previewOgDescription}
                </div>
              </div>
            </div>
          </div>

          {/* 3. Twitter / X Card Preview */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-4 flex flex-col space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300 pb-2 border-b border-slate-200/80 dark:border-slate-800">
              টুইটার / X ({twitterCard})
            </div>
            {twitterCard === 'summary' ? (
              <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-stretch flex-1">
                <div className="w-24 bg-[#FFF9EC] dark:bg-slate-800 flex items-center justify-center shrink-0 border-r border-slate-200 dark:border-slate-800">
                  {previewTwitterImage ? (
                    <img
                      src={previewTwitterImage}
                      alt={ogImageAlt || 'Twitter Preview'}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-slate-400" />
                  )}
                </div>
                <div className="p-3 flex flex-col justify-center min-w-0 space-y-1">
                  <div className="text-[10px] font-mono text-slate-500 truncate">
                    {previewHostname}
                  </div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                    {previewTwitterTitle}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                    {previewTwitterDescription}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-1 flex flex-col">
                <div className="h-36 bg-[#FFF9EC] dark:bg-slate-800 flex items-center justify-center overflow-hidden">
                  {previewTwitterImage ? (
                    <img
                      src={previewTwitterImage}
                      alt={ogImageAlt || 'Twitter Preview'}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <ImageIcon className="w-6 h-6 text-slate-400" />
                  )}
                </div>
                <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="text-[10px] font-mono text-slate-500 truncate">
                    {previewHostname}
                  </div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                    {previewTwitterTitle}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                    {previewTwitterDescription}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* CARD 4: যাচাই ও টেকনিক্যাল */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">যাচাই ও টেকনিক্যাল</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Google Verification Tag — shown as "সেট আছে" / "নেই" status ONLY; raw value is never displayed */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              গুগল ভেরিফিকেশন ট্যাগ
            </span>
            {hasGoogleVerification ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-[#0F766E]/15 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/30">
                <CheckCircle2 className="w-3.5 h-3.5" />
                সেট আছে
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                নেই
              </span>
            )}
          </div>

          {/* Robots index toggle */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Robots Index
              </span>
              <span className="text-xs font-mono text-slate-500">
                ({robotsIndex ? 'index' : 'noindex'})
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={robotsIndex}
              disabled={!canEdit}
              onClick={() => setRobotsIndex((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                robotsIndex ? 'bg-[#0F766E]' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                  robotsIndex ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Robots follow toggle */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Robots Follow
              </span>
              <span className="text-xs font-mono text-slate-500">
                ({robotsFollow ? 'follow' : 'nofollow'})
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={robotsFollow}
              disabled={!canEdit}
              onClick={() => setRobotsFollow((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                robotsFollow ? 'bg-[#0F766E]' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                  robotsFollow ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            বর্তমান রোবটস মেটা
          </span>
          <code className="font-mono font-bold text-[#0F766E] dark:text-teal-400">
            {formatRobotsDirective(robotsIndex, robotsFollow)}
          </code>
        </div>
      </div>
    </form>
  );
};
