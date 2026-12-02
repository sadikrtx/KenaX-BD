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
  Edit3,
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

export const AdminSEOSettings: React.FC<AdminSEOSettingsProps> = ({
  siteSettings,
  onUpdateSettings,
  canEdit = true,
}) => {
  const currentSeo: SEOSettings = useMemo(() => {
    const unifiedShareImg =
      (siteSettings.seoSettings?.ogImage || '').trim() ||
      (siteSettings.shareImageUrl || '').trim() ||
      DEFAULT_SEO_SETTINGS.ogImage;
    return {
      ...DEFAULT_SEO_SETTINGS,
      ...(siteSettings.seoSettings || {}),
      ogImage: unifiedShareImg,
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
    };
  }, [siteSettings.seoSettings, siteSettings.shareImageUrl]);

  const [isEditing, setIsEditing] = useState<boolean>(false);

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

  // Card 2: সোশ্যাল শেয়ার (ONE share/OG image for the whole store)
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

  // Card 4: যাচাই ও ইনডেক্সিং
  const [robotsIndex, setRobotsIndex] = useState<boolean>(currentSeo.robotsIndex !== false);
  const [robotsFollow, setRobotsFollow] = useState<boolean>(currentSeo.robotsFollow !== false);

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savedTick, setSavedTick] = useState<boolean>(false);

  const ogFileInputRef = useRef<HTMLInputElement | null>(null);

  const resetDraftFromSaved = () => {
    setMetaTitle(currentSeo.metaTitle ?? DEFAULT_SEO_SETTINGS.metaTitle);
    setMetaDescription(currentSeo.metaDescription ?? DEFAULT_SEO_SETTINGS.metaDescription);
    setKeywords(parseKeywordsList(currentSeo.metaKeywords ?? DEFAULT_SEO_SETTINGS.metaKeywords));
    setKeywordInput('');
    setCanonicalUrl(currentSeo.canonicalUrl ?? DEFAULT_SEO_SETTINGS.canonicalUrl);
    setOgTitle(currentSeo.ogTitle ?? DEFAULT_SEO_SETTINGS.ogTitle);
    setOgDescription(currentSeo.ogDescription ?? DEFAULT_SEO_SETTINGS.ogDescription);
    setOgImage(currentSeo.ogImage ?? DEFAULT_SEO_SETTINGS.ogImage);
    setOgType(currentSeo.ogType || DEFAULT_SEO_SETTINGS.ogType || 'website');
    setOgUrl(currentSeo.ogUrl || currentSeo.canonicalUrl || DEFAULT_SEO_SETTINGS.ogUrl);
    setOgSiteName(currentSeo.ogSiteName || DEFAULT_SEO_SETTINGS.ogSiteName || 'KenaX BD');
    setOgLocale(currentSeo.ogLocale || DEFAULT_SEO_SETTINGS.ogLocale || 'bn_BD');
    setOgImageAlt(currentSeo.ogImageAlt || DEFAULT_SEO_SETTINGS.ogImageAlt || 'KenaX BD Logo');
    setTwitterCard(currentSeo.twitterCard || DEFAULT_SEO_SETTINGS.twitterCard || 'summary_large_image');
    setTwitterTitle(currentSeo.twitterTitle ?? '');
    setTwitterDescription(currentSeo.twitterDescription ?? '');
    setTwitterImage(currentSeo.twitterImage ?? '');
    setRobotsIndex(currentSeo.robotsIndex !== false);
    setRobotsFollow(currentSeo.robotsFollow !== false);
  };

  useEffect(() => {
    if (!isEditing) {
      resetDraftFromSaved();
    }
  }, [currentSeo, isEditing]);

  // Preservation of existing Google verification tag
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

  // §7 Completeness as a small percent ring only (no prose)
  const completeness = useMemo(() => computeSEOCompleteness(draftSeoObject), [draftSeoObject]);
  const completenessPercent = useMemo(() => {
    if (completeness.total <= 0) return 100;
    return Math.round((completeness.completed / completeness.total) * 100);
  }, [completeness.completed, completeness.total]);

  // Per-chip keyword evaluation against live metaTitle and metaDescription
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

  const storeProfileAsset =
    siteSettings.customLogo && !siteSettings.customLogo.includes('images.unsplash.com')
      ? siteSettings.customLogo
      : DEFAULT_SEO_SETTINGS.ogImage;

  const handleUseStoreProfileImage = () => {
    setOgImage(storeProfileAsset);
  };

  const handleStartEdit = () => {
    resetDraftFromSaved();
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    resetDraftFromSaved();
    setIsEditing(false);
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canEdit || isSaving) return;

    setIsSaving(true);
    const nowIso = new Date().toISOString();
    const cleanShareImage = draftSeoObject.ogImage || DEFAULT_SEO_SETTINGS.ogImage;

    const updatedSeo: SEOSettings = {
      ...draftSeoObject,
      ogImage: cleanShareImage,
      googleSiteVerification: storedVerificationValue,
      updatedAt: nowIso,
    };

    try {
      await onUpdateSettings({
        seoSettings: updatedSeo,
        shareImageUrl: cleanShareImage,
      });
      applySEOMetaTags(updatedSeo);
      setIsEditing(false);
      setSavedTick(true);
      window.setTimeout(() => setSavedTick(false), 2200);
    } catch (err) {
      console.error('Failed to save SEO settings:', err);
    } finally {
      setIsSaving(false);
    }
  };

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

  // Effective preview values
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

  const donutRadius = 18;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const donutProgress = completenessPercent / 100;
  const donutDashoffset = donutCircumference * (1 - donutProgress);

  const robotsDirectiveString = formatRobotsDirective(robotsIndex, robotsFollow);

  return (
    <div className="space-y-5 pb-24">
      {/* Top Bar: Title + Small Percent Ring Only + Edit Button */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <Globe className="w-5 h-5" />
          </div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
            SEO ও শেয়ার
          </h2>

          {/* §7 Completeness as a small percent ring only (no prose) */}
          <div
            data-testid="seo-completeness-ring"
            className="relative inline-flex items-center justify-center w-11 h-11 shrink-0"
            title={completeness.items
              .map((i) => `${i.passed ? '✓' : '✗'} ${i.label}`)
              .join('\n')}
          >
            <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44">
              <circle
                cx="22"
                cy="22"
                r={donutRadius}
                fill="none"
                className="stroke-slate-200 dark:stroke-slate-700"
                strokeWidth="4"
              />
              <circle
                cx="22"
                cy="22"
                r={donutRadius}
                fill="none"
                className={
                  completenessPercent === 100
                    ? 'stroke-[#0F766E] dark:stroke-teal-400'
                    : 'stroke-[#F2A007] dark:stroke-amber-400'
                }
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={donutCircumference}
                strokeDashoffset={donutDashoffset}
              />
            </svg>
            <span className="absolute text-[10px] font-extrabold text-slate-900 dark:text-white">
              {toBanglaDigits(completenessPercent)}%
            </span>
          </div>

          {savedTick && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
              সংরক্ষিত ✓
            </span>
          )}
        </div>

        {canEdit && !isEditing && (
          <button
            type="button"
            data-testid="seo-edit-btn"
            onClick={handleStartEdit}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>সম্পাদনা</span>
          </button>
        )}
      </div>

      {/* LOCKED SUMMARY VIEW (Default per §2 & §7) */}
      {!isEditing ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Summary Card 1: গুগল সার্চ */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <Search className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">গুগল সার্চ</h3>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex flex-col gap-0.5">
                  <span className="text-slate-500 font-semibold">মেটা টাইটেল</span>
                  <span className="font-bold text-slate-900 dark:text-white break-words">
                    {previewTitle}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-slate-500 font-semibold">মেটা বর্ণনা</span>
                  <span className="text-slate-700 dark:text-slate-300 break-words">
                    {previewDescription}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-slate-500 font-semibold">ক্যানোনিকাল URL</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                    {previewCanonical}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-slate-500 font-semibold">
                    কীওয়ার্ড ({toBanglaDigits(keywords.length)})
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {keywords.map((kw) => (
                      <span
                        key={kw}
                        className="px-2.5 py-1 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/30 text-slate-800 font-semibold text-[11px]"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Summary Card 2: সোশ্যাল শেয়ার ও OG ছবি */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <Share2 className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">সোশ্যাল শেয়ার</h3>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-24 h-16 rounded-xl overflow-hidden bg-[#FFF9EC] border border-slate-200 flex items-center justify-center shrink-0">
                  {previewOgImage ? (
                    <img
                      src={previewOgImage}
                      alt={ogImageAlt || 'OG'}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-slate-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1 text-xs">
                  <div className="font-bold text-slate-900 dark:text-white truncate">
                    {previewOgTitle}
                  </div>
                  <div className="text-slate-600 dark:text-slate-400 line-clamp-2">
                    {previewOgDescription}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10px]">
                      {ogType}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10px]">
                      {ogLocale}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10px]">
                      {twitterCard}
                    </span>
                  </div>
                </div>
              </div>

              {/* Technical status chips */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 text-[#0F766E] border border-teal-200 font-bold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {hasGoogleVerification ? 'গুগল যাচাই সংযুক্ত ✓' : 'গুগল যাচাই নেই'}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-mono font-bold">
                  robots: {robotsDirectiveString}
                </span>
              </div>
            </div>
          </div>

          {/* Summary Card 3: শেয়ার প্রিভিউ */}
          <div
            data-testid="seo-share-preview"
            className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-3"
          >
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <Eye className="w-4 h-4 text-[#0F766E]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">শেয়ার প্রিভিউ</h3>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* 1. Google Search Result Preview */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3.5 flex flex-col justify-between space-y-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300 pb-1.5 border-b border-slate-200/80 dark:border-slate-800">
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
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3.5 flex flex-col space-y-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300 pb-1.5 border-b border-slate-200/80 dark:border-slate-800">
                  ফেসবুক / হোয়াটসঅ্যাপ
                </div>
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-1 flex flex-col">
                  <div className="h-32 bg-[#FFF9EC] dark:bg-slate-800 flex items-center justify-center overflow-hidden">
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
                  <div className="p-2.5 bg-slate-100/80 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-0.5">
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
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3.5 flex flex-col space-y-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300 pb-1.5 border-b border-slate-200/80 dark:border-slate-800">
                  টুইটার / X
                </div>
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-1 flex flex-col">
                  <div className="h-32 bg-[#FFF9EC] dark:bg-slate-800 flex items-center justify-center overflow-hidden">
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
                  <div className="p-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-0.5">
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
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* EDIT MODE (Unlocked when "সম্পাদনা" is tapped) */
        <form onSubmit={handleSave} className="space-y-5">
          {/* CARD 1: গুগল সার্চ */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-4">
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
                  onChange={(e) => setMetaTitle(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                    metaTitle.length > 60
                      ? 'border-rose-400 focus:ring-rose-500'
                      : 'border-slate-300 dark:border-slate-700 focus:ring-[#0F766E]'
                  }`}
                />
                {metaTitle.length > 60 && (
                  <p className="text-xs text-rose-600 font-medium mt-1">
                    মেটা টাইটেল ৬০ অক্ষরের বেশি হয়েছে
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
                  onChange={(e) => setCanonicalUrl(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                    canonicalUrl.trim() && !isValidCanonicalUrl(canonicalUrl)
                      ? 'border-rose-400 focus:ring-rose-500'
                      : 'border-slate-300 dark:border-slate-700 focus:ring-[#0F766E]'
                  }`}
                />
                {canonicalUrl.trim() && !isValidCanonicalUrl(canonicalUrl) && (
                  <p className="text-xs text-rose-600 font-medium mt-1">
                    সঠিক https:// ক্যানোনিকাল URL দিন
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
                  onChange={(e) => setMetaDescription(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                    metaDescription.length > 160
                      ? 'border-rose-400 focus:ring-rose-500'
                      : 'border-slate-300 dark:border-slate-700 focus:ring-[#0F766E]'
                  }`}
                />
                {metaDescription.length > 160 && (
                  <p className="text-xs text-rose-600 font-medium mt-1">
                    মেটা বর্ণনা ১৬০ অক্ষরের বেশি হয়েছে
                  </p>
                )}
              </div>

              {/* কীওয়ার্ড */}
              <div className="lg:col-span-2 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    কীওয়ার্ড
                  </label>
                  <span className="text-xs text-slate-500 font-medium">
                    {toBanglaDigits(keywords.length)}টি
                  </span>
                </div>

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
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveKeywordChip(item.keyword)}
                        aria-label={`Remove ${item.keyword}`}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* CARD 2: সোশ্যাল শেয়ার */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-5">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <Share2 className="w-4 h-4 text-[#0F766E]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">সোশ্যাল শেয়ার</h3>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  OG টাইটেল
                </label>
                <input
                  type="text"
                  value={ogTitle}
                  onChange={(e) => setOgTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  OG টাইপ
                </label>
                <select
                  value={ogType}
                  onChange={(e) => setOgType(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                >
                  <option value="website">website</option>
                  <option value="product">product</option>
                  <option value="article">article</option>
                  <option value="store">store</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  OG বর্ণনা
                </label>
                <textarea
                  rows={2}
                  value={ogDescription}
                  onChange={(e) => setOgDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              {/* ONE Share / OG Image for the whole store (§7, §8) */}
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
                      onChange={(e) => setOgImage(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                    />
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
                        স্টোর লোগো
                      </button>
                    </div>
                  </div>
                </div>
                {ogImage.includes('images.unsplash.com') && (
                  <p className="text-xs text-rose-600 font-medium">
                    নিজস্ব স্টোর ছবি ব্যবহার করুন
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  og:url
                </label>
                <input
                  type="url"
                  value={ogUrl}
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
                  onChange={(e) => setTwitterTitle(e.target.value)}
                  placeholder={previewOgTitle}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  twitter:description
                </label>
                <input
                  type="text"
                  value={twitterDescription}
                  onChange={(e) => setTwitterDescription(e.target.value)}
                  placeholder={previewOgDescription}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  twitter:image
                </label>
                <input
                  type="text"
                  value={twitterImage}
                  onChange={(e) => setTwitterImage(e.target.value)}
                  placeholder={previewOgImage}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>
            </div>
          </div>

          {/* CARD 3: যাচাই ও ইনডেক্সিং */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                যাচাই ও ইনডেক্সিং
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Google Verification Status */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/60 dark:bg-slate-950 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  গুগল যাচাই ট্যাগ
                </span>
                {hasGoogleVerification ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F766E]/10 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/25 text-xs font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    সংযুক্ত ✓
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 text-xs font-bold">
                    সংযুক্ত নেই
                  </span>
                )}
              </div>

              {/* robots index switch */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/60 dark:bg-slate-950 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  সার্চ ইনডেক্স (index)
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={robotsIndex}
                  onClick={() => setRobotsIndex((prev) => !prev)}
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                    robotsIndex ? 'bg-[#0F766E]' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white shadow-sm transform transition-transform ${
                      robotsIndex ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* robots follow switch */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/60 dark:bg-slate-950 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  লিংক অনুসরণ (follow)
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={robotsFollow}
                  onClick={() => setRobotsFollow((prev) => !prev)}
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                    robotsFollow ? 'bg-[#0F766E]' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white shadow-sm transform transition-transform ${
                      robotsFollow ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {!robotsIndex && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>noindex চালু থাকলে গুগল সার্চে স্টোর দেখা যাবে না</span>
              </div>
            )}
          </div>

          {/* LIVE SHARE PREVIEW CARD WHILE EDITING */}
          <div
            data-testid="seo-share-preview"
            className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-3"
          >
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <Eye className="w-4 h-4 text-[#0F766E]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">শেয়ার প্রিভিউ</h3>
            </div>

            <div className="max-w-md rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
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
              <div className="p-3 bg-slate-100/80 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 space-y-0.5">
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

          {/* STICKY ACTION BAR ONLY WHILE EDITING (§2) */}
          <div
            data-testid="seo-sticky-save-bar"
            className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-t border-slate-200 dark:border-slate-800 px-4 py-3 shadow-lg"
          >
            <div className="max-w-5xl mx-auto flex items-center justify-end gap-3">
              <button
                type="button"
                data-testid="seo-cancel-btn"
                disabled={isSaving}
                onClick={handleCancelEdit}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                data-testid="seo-save-btn"
                disabled={isSaving}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isSaving ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>সংরক্ষণ করুন</span>
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};
