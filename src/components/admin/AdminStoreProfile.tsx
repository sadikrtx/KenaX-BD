import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Upload,
  Check,
  Copy,
  ExternalLink,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Save,
  Phone,
  Mail,
  MapPin,
  Clock,
  QrCode,
  Crop,
  Trash2,
  Eye,
  Sparkles,
  CheckCircle2,
  X,
  Printer,
} from 'lucide-react';
import type { InvoicePrintTemplate, SiteSettings, StoreDayHours } from '../../types/index.ts';
import {
  AUTHORIZED_STORE_PROFILE_DEFAULTS,
  DEFAULT_WEEKLY_HOURS,
  validateStoreBDPhone,
  buildStoreWaMeLink,
  validateStoreEmail,
  normalizeAndValidateSocialLink,
  evaluateAnnouncementBar,
  evaluateStoreOpenStatus,
  computeStoreProfileMissingFields,
  composeStoreInfoCopyText,
  generateFaviconFromLogoDataUrl,
  compressAndCropLogoImage,
  applyStoreFaviconToDOM,
  generateContactQrMatrix,
  type SocialPlatformKey,
} from '../../utils/storeProfileEngine.ts';
import {
  OfficialSocialIcons,
  FacebookBrandIcon,
  MessengerBrandIcon,
  WhatsAppBrandIcon,
  YouTubeBrandIcon,
  TikTokBrandIcon,
  InstagramBrandIcon,
} from '../OfficialSocialIcons.tsx';
import { FooterPaymentMarks } from '../FooterPaymentMarks.tsx';

export interface AdminStoreProfileProps {
  formData: SiteSettings;
  setFormData: React.Dispatch<React.SetStateAction<SiteSettings>>;
  savedBaseline: SiteSettings;
  onSaveProfile: (nextSettings: SiteSettings) => Promise<void> | void;
  isSaving?: boolean;
  lastSavedTimeLabel?: string | null;
  onOpenStorefront?: () => void;
  showFeedback?: (type: 'success' | 'error', message: string) => void;
}

export const AdminStoreProfile: React.FC<AdminStoreProfileProps> = ({
  formData,
  setFormData,
  savedBaseline,
  onSaveProfile,
  isSaving = false,
  lastSavedTimeLabel,
  onOpenStorefront,
  showFeedback,
}) => {
  // Expanders ("আরও তথ্য")
  const [expandIdentityMore, setExpandIdentityMore] = useState(false);
  const [expandLogoMore, setExpandLogoMore] = useState(false);
  const [expandContactMore, setExpandContactMore] = useState(false);
  const [expandSocialMore, setExpandSocialMore] = useState(false);
  const [expandHoursMore, setExpandHoursMore] = useState(false);
  const [expandFooterMore, setExpandFooterMore] = useState(false);

  // Copy states
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Restore confirmation modal/inline prompt
  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);

  // Preview language toggle (BN / EN)
  const [previewLang, setPreviewLang] = useState<'bn' | 'en'>('bn');

  // Square-crop modal state for primary logo upload
  const [cropCandidateUrl, setCropCandidateUrl] = useState<string | null>(null);
  const [cropZoom, setCropZoom] = useState<number>(1);
  const [cropOffsetX, setCropOffsetX] = useState<number>(0);
  const [cropOffsetY, setCropOffsetY] = useState<number>(0);
  const [isProcessingLogo, setIsProcessingLogo] = useState(false);

  const primaryLogoInputRef = useRef<HTMLInputElement | null>(null);
  const darkLogoInputRef = useRef<HTMLInputElement | null>(null);
  const faviconInputRef = useRef<HTMLInputElement | null>(null);
  const shareImageInputRef = useRef<HTMLInputElement | null>(null);

  // Auto-generate favicon when primary logo changes and faviconUrl is empty
  const [autoFaviconPreview, setAutoFaviconPreview] = useState<string>('');
  useEffect(() => {
    let cancelled = false;
    if (formData.customLogo && !formData.faviconUrl) {
      generateFaviconFromLogoDataUrl(formData.customLogo, 64)
        .then((iconUrl) => {
          if (!cancelled && iconUrl) {
            setAutoFaviconPreview(iconUrl);
          }
        })
        .catch(() => {});
    } else {
      setAutoFaviconPreview('');
    }
    return () => {
      cancelled = true;
    };
  }, [formData.customLogo, formData.faviconUrl]);

  const triggerCopy = (key: string, value: string, successLabel?: string) => {
    if (!value || !value.trim()) return;
    navigator.clipboard?.writeText(value.trim());
    setCopiedKey(key);
    if (successLabel && showFeedback) {
      showFeedback('success', successLabel);
    }
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  // Update field helper
  const updateField = <K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) => {
    setFormData((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  // Weekly hours helper
  const weeklyHours: StoreDayHours[] = useMemo(() => {
    if (Array.isArray(formData.weeklyHours) && formData.weeklyHours.length === 7) {
      return formData.weeklyHours;
    }
    return DEFAULT_WEEKLY_HOURS;
  }, [formData.weeklyHours]);

  const handleUpdateDayHours = (idx: number, patch: Partial<StoreDayHours>) => {
    const next = weeklyHours.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    updateField('weeklyHours', next);
  };

  // Live validations (§2 & Y4)
  const primaryPhoneValidation = useMemo(
    () => validateStoreBDPhone(formData.phone || '', true),
    [formData.phone]
  );
  const secondaryPhoneValidation = useMemo(
    () => validateStoreBDPhone(formData.secondaryPhone || '', false),
    [formData.secondaryPhone]
  );
  const whatsappValidation = useMemo(
    () => validateStoreBDPhone(formData.whatsappNumber || '', true),
    [formData.whatsappNumber]
  );
  const liveWaMeUrl = useMemo(
    () => buildStoreWaMeLink(formData.whatsappNumber || AUTHORIZED_STORE_PROFILE_DEFAULTS.whatsappNumber),
    [formData.whatsappNumber]
  );
  const emailValidation = useMemo(
    () => validateStoreEmail(formData.email || '', true),
    [formData.email]
  );

  const socialValidations = useMemo(() => {
    return {
      facebook: normalizeAndValidateSocialLink('facebook', formData.facebookUrl || ''),
      messenger: normalizeAndValidateSocialLink('messenger', formData.messengerLink || ''),
      youtube: normalizeAndValidateSocialLink('youtube', formData.youtubeUrl || ''),
      tiktok: normalizeAndValidateSocialLink('tiktok', formData.tiktokUrl || ''),
      instagram: normalizeAndValidateSocialLink('instagram', formData.instagramUrl || ''),
    };
  }, [
    formData.facebookUrl,
    formData.messengerLink,
    formData.youtubeUrl,
    formData.tiktokUrl,
    formData.instagramUrl,
  ]);

  const handleSocialBlur = (
    platform: SocialPlatformKey,
    fieldKey: 'facebookUrl' | 'messengerLink' | 'youtubeUrl' | 'tiktokUrl' | 'instagramUrl'
  ) => {
    const rawVal = String(formData[fieldKey] || '').trim();
    if (!rawVal) return;
    const res = normalizeAndValidateSocialLink(platform, rawVal);
    if (res.valid && res.normalizedUrl && res.normalizedUrl !== rawVal) {
      updateField(fieldKey, res.normalizedUrl);
    }
  };

  const allValidationErrors = useMemo(() => {
    const errs: string[] = [];
    if (!primaryPhoneValidation.valid && primaryPhoneValidation.errorBn) {
      errs.push(`প্রাথমিক ফোন: ${primaryPhoneValidation.errorBn}`);
    }
    if (!secondaryPhoneValidation.valid && secondaryPhoneValidation.errorBn) {
      errs.push(`দ্বিতীয় ফোন: ${secondaryPhoneValidation.errorBn}`);
    }
    if (!whatsappValidation.valid && whatsappValidation.errorBn) {
      errs.push(`WhatsApp নম্বর: ${whatsappValidation.errorBn}`);
    }
    if (!emailValidation.valid && emailValidation.errorBn) {
      errs.push(`ইমেইল: ${emailValidation.errorBn}`);
    }
    if (!socialValidations.facebook.valid && socialValidations.facebook.errorBn) {
      errs.push(socialValidations.facebook.errorBn);
    }
    if (!socialValidations.messenger.valid && socialValidations.messenger.errorBn) {
      errs.push(socialValidations.messenger.errorBn);
    }
    if (!socialValidations.youtube.valid && socialValidations.youtube.errorBn) {
      errs.push(socialValidations.youtube.errorBn);
    }
    if (!socialValidations.tiktok.valid && socialValidations.tiktok.errorBn) {
      errs.push(socialValidations.tiktok.errorBn);
    }
    if (!socialValidations.instagram.valid && socialValidations.instagram.errorBn) {
      errs.push(socialValidations.instagram.errorBn);
    }
    return errs;
  }, [
    primaryPhoneValidation,
    secondaryPhoneValidation,
    whatsappValidation,
    emailValidation,
    socialValidations,
  ]);

  // Dirty check for Store Profile fields
  const isProfileDirty = useMemo(() => {
    const keys: Array<keyof SiteSettings> = [
      'siteName',
      'siteNameBn',
      'siteNameEn',
      'tagline',
      'announcementBarText',
      'announcementBarEnabled',
      'announcementBarStyle',
      'announcementStartAt',
      'announcementEndAt',
      'customLogo',
      'customDarkLogo',
      'faviconUrl',
      'shareImageUrl',
      'phone',
      'primaryPhoneLabel',
      'secondaryPhone',
      'secondaryPhoneLabel',
      'whatsappNumber',
      'email',
      'address',
      'officialEmails',
      'facebookUrl',
      'messengerLink',
      'youtubeUrl',
      'tiktokUrl',
      'instagramUrl',
      'supportHours',
      'weeklyHours',
      'footerAboutLine',
      'footerShowBkash',
      'footerShowNagad',
      'footerShowCod',
      'tradeLicenceNumber',
      'showQrContactCard',
      'ourStory',
      'aboutTrustLines',
      'copyrightText',
      'printTemplate',
    ];
    for (const k of keys) {
      const a = JSON.stringify(formData[k] ?? '');
      const b = JSON.stringify(savedBaseline[k] ?? '');
      if (a !== b) return true;
    }
    return false;
  }, [formData, savedBaseline]);

  // Completeness line (Addendum X2 — named missing fields only, NO percentage)
  const completeness = useMemo(
    () =>
      computeStoreProfileMissingFields({
        ...formData,
        faviconUrl: formData.faviconUrl || autoFaviconPreview || undefined,
      }),
    [formData, autoFaviconPreview]
  );

  // Live announcement bar evaluation
  const announcementEval = useMemo(() => evaluateAnnouncementBar(formData), [formData]);

  // Live open/closed status evaluation
  const openStatusEval = useMemo(
    () =>
      evaluateStoreOpenStatus({
        ...formData,
        weeklyHours,
      }),
    [formData, weeklyHours]
  );

  // QR Matrix for Contact Card
  const qrMatrix = useMemo(() => generateContactQrMatrix(formData).matrix, [formData]);

  // Handle Primary Logo file selection -> opens square crop modal
  const handlePrimaryLogoFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showFeedback?.('error', 'শুধুমাত্র ছবির ফাইল (PNG, JPG, WebP, SVG) আপলোড করুন।');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      setCropCandidateUrl(result);
      setCropZoom(1);
      setCropOffsetX(0);
      setCropOffsetY(0);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleConfirmLogoCrop = async () => {
    if (!cropCandidateUrl) return;
    setIsProcessingLogo(true);
    try {
      const compressedDataUrl = await compressAndCropLogoImage(cropCandidateUrl, {
        squareCrop: true,
        zoom: cropZoom,
        offsetXPercent: cropOffsetX,
        offsetYPercent: cropOffsetY,
        maxDimension: 512,
      });
      updateField('customLogo', compressedDataUrl);
      if (!formData.faviconUrl) {
        const autoFav = await generateFaviconFromLogoDataUrl(compressedDataUrl, 64);
        if (autoFav) {
          setAutoFaviconPreview(autoFav);
          applyStoreFaviconToDOM(autoFav);
        }
      }
      setCropCandidateUrl(null);
      showFeedback?.('success', 'লোগো ক্রপ ও অপ্টিমাইজ করা হয়েছে।');
    } catch {
      updateField('customLogo', cropCandidateUrl);
      setCropCandidateUrl(null);
    } finally {
      setIsProcessingLogo(false);
    }
  };

  // Generic direct image upload (dark logo, favicon, share image)
  const handleDirectImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    targetField: 'customDarkLogo' | 'faviconUrl' | 'shareImageUrl',
    maxDim: number,
    squareCrop: boolean
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showFeedback?.('error', 'শুধুমাত্র ছবির ফাইল আপলোড করুন।');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const rawUrl = String(reader.result || '');
      try {
        const processedDataUrl = await compressAndCropLogoImage(rawUrl, {
          squareCrop,
          maxDimension: maxDim,
        });
        updateField(targetField, processedDataUrl);
        if (targetField === 'faviconUrl') {
          applyStoreFaviconToDOM(processedDataUrl);
        }
      } catch {
        updateField(targetField, rawUrl);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Save handler with auto-fix normalization & validation check
  const handleSaveClick = async () => {
    if (allValidationErrors.length > 0) {
      showFeedback?.('error', allValidationErrors[0]);
      return;
    }

    // Apply normalized social URLs and sync derived fields
    const fbNorm = socialValidations.facebook.normalizedUrl;
    const msgNorm = socialValidations.messenger.normalizedUrl;
    const ytNorm = socialValidations.youtube.normalizedUrl;
    const ttNorm = socialValidations.tiktok.normalizedUrl;
    const igNorm = socialValidations.instagram.normalizedUrl;

    const cleanSiteNameEn = (formData.siteNameEn || formData.siteName || 'KenaX BD').trim();
    const cleanSiteNameBn = (formData.siteNameBn || 'কেনাক্স বিডি').trim();
    const cleanPhone = (formData.phone || AUTHORIZED_STORE_PROFILE_DEFAULTS.phone).trim();
    const cleanSecondary = (formData.secondaryPhone || '').trim();
    const cleanWhatsapp = (
      formData.whatsappNumber || AUTHORIZED_STORE_PROFILE_DEFAULTS.whatsappNumber
    ).trim();
    const cleanEmail = (formData.email || AUTHORIZED_STORE_PROFILE_DEFAULTS.email).trim();
    const cleanAddress = (formData.address || AUTHORIZED_STORE_PROFILE_DEFAULTS.address).trim();

    const effectiveFavicon = (formData.faviconUrl || autoFaviconPreview || '').trim();
    if (effectiveFavicon) {
      applyStoreFaviconToDOM(effectiveFavicon);
    }

    const effectiveShareImage =
      (formData.shareImageUrl || '').trim() || (formData.customLogo || '').trim();

    // Save current baseline as storeProfilePreviousSnapshot so W5 "আগের তথ্য ফিরিয়ে আনুন" can restore it
    const previousSnapshot = {
      siteName: savedBaseline.siteName,
      siteNameBn: savedBaseline.siteNameBn,
      siteNameEn: savedBaseline.siteNameEn,
      tagline: savedBaseline.tagline,
      announcementBarText: savedBaseline.announcementBarText,
      announcementBarEnabled: savedBaseline.announcementBarEnabled,
      announcementBarStyle: savedBaseline.announcementBarStyle,
      announcementBarBgColor: savedBaseline.announcementBarBgColor,
      announcementStartAt: savedBaseline.announcementStartAt,
      announcementEndAt: savedBaseline.announcementEndAt,
      customLogo: savedBaseline.customLogo,
      customDarkLogo: savedBaseline.customDarkLogo,
      faviconUrl: savedBaseline.faviconUrl,
      shareImageUrl: savedBaseline.shareImageUrl,
      phone: savedBaseline.phone,
      primaryPhoneLabel: savedBaseline.primaryPhoneLabel,
      secondaryPhone: savedBaseline.secondaryPhone,
      secondaryPhoneLabel: savedBaseline.secondaryPhoneLabel,
      whatsappNumber: savedBaseline.whatsappNumber,
      email: savedBaseline.email,
      address: savedBaseline.address,
      facebookUrl: savedBaseline.facebookUrl,
      messengerLink: savedBaseline.messengerLink,
      youtubeUrl: savedBaseline.youtubeUrl,
      tiktokUrl: savedBaseline.tiktokUrl,
      instagramUrl: savedBaseline.instagramUrl,
      supportHours: savedBaseline.supportHours,
      weeklyHours: savedBaseline.weeklyHours,
      footerAboutLine: savedBaseline.footerAboutLine,
      footerShowBkash: savedBaseline.footerShowBkash,
      footerShowNagad: savedBaseline.footerShowNagad,
      footerShowCod: savedBaseline.footerShowCod,
      tradeLicenceNumber: savedBaseline.tradeLicenceNumber,
      showQrContactCard: savedBaseline.showQrContactCard,
    };

    const helplinesList = [cleanPhone, cleanSecondary].filter(Boolean);

    const nextSettings: SiteSettings = {
      ...formData,
      siteName: cleanSiteNameEn,
      siteNameEn: cleanSiteNameEn,
      siteNameBn: cleanSiteNameBn,
      phone: cleanPhone,
      secondaryPhone: cleanSecondary,
      helplines: helplinesList.length > 0 ? helplinesList : [cleanPhone],
      whatsappNumber: cleanWhatsapp,
      officialWhatsAppAgentNumber: cleanWhatsapp,
      email: cleanEmail,
      address: cleanAddress,
      experienceCenterAddress: cleanAddress,
      emailFooterHotline: cleanPhone,
      emailFooterEmail: cleanEmail,
      emailFooterAddress: cleanAddress,
      facebookUrl: fbNorm,
      messengerLink: msgNorm,
      youtubeUrl: ytNorm,
      tiktokUrl: ttNorm,
      instagramUrl: igNorm,
      faviconUrl: effectiveFavicon || undefined,
      shareImageUrl: (formData.shareImageUrl || '').trim() || undefined,
      weeklyHours,
      storeProfileUpdatedAt: new Date().toISOString(),
      storeProfilePreviousSnapshot: previousSnapshot,
      seoSettings: {
        ...(formData.seoSettings || {}),
        ogImage: effectiveShareImage || formData.seoSettings?.ogImage || '',
      },
    };

    setFormData(nextSettings);
    await onSaveProfile(nextSettings);
  };

  // Restore previous saved version (Addendum W5)
  const handleRestorePreviousVersion = async () => {
    const snap = formData.storeProfilePreviousSnapshot || savedBaseline.storeProfilePreviousSnapshot;
    if (isProfileDirty) {
      // Revert unsaved changes to savedBaseline
      setFormData((prev) => ({
        ...prev,
        ...savedBaseline,
      }));
      setShowRestoreConfirm(false);
      showFeedback?.('success', 'সর্বশেষ সেভ করা তথ্য ফিরিয়ে আনা হয়েছে।');
      return;
    }
    if (snap && typeof snap === 'object') {
      const restored: SiteSettings = {
        ...formData,
        ...snap,
      };
      setFormData(restored);
      setShowRestoreConfirm(false);
      await onSaveProfile(restored);
      showFeedback?.('success', 'আগের সেভ করা ভার্সন ফিরিয়ে আনা হয়েছে।');
    } else {
      setShowRestoreConfirm(false);
      showFeedback?.('error', 'ফিরিয়ে আনার মতো কোনো আগের ভার্সন পাওয়া যায়নি।');
    }
  };

  // Count how many social links are filled
  const filledSocialCount = [
    formData.facebookUrl,
    formData.messengerLink,
    formData.youtubeUrl,
    formData.tiktokUrl,
    formData.instagramUrl,
  ].filter((v) => v && v.trim()).length;

  const displayPreviewBrandName =
    previewLang === 'bn'
      ? (formData.siteNameBn || formData.siteName || 'কেনাক্স বিডি').trim()
      : (formData.siteNameEn || formData.siteName || 'KenaX BD').trim();

  return (
    <div className="space-y-6 pb-24">
      {/* Top Status & Quick Action Strip (X2 Named-Missing Line + Y3 One-Tap Copy) */}
      <div className="bg-[#FFF9EC] border border-[#F2A007]/30 rounded-2xl p-4 sm:px-5 sm:py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {completeness.isComplete ? (
            <span className="w-6 h-6 rounded-full bg-[#0F766E]/15 text-[#0F766E] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          ) : (
            <span className="w-6 h-6 rounded-full bg-[#F2A007]/20 text-[#B45309] flex items-center justify-center shrink-0">
              <Sparkles className="w-3.5 h-3.5" />
            </span>
          )}
          <p
            data-testid="store-profile-completeness-line"
            className="text-sm font-semibold text-slate-800 truncate"
          >
            {completeness.summaryLineBn}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Addendum Y3: One-tap copy of store info */}
          <button
            type="button"
            data-testid="copy-all-store-info-btn"
            onClick={() =>
              triggerCopy(
                'all-store-info',
                composeStoreInfoCopyText(formData),
                'দোকানের সব তথ্য কপি হয়েছে!'
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white text-[#0F766E] border border-[#0F766E]/25 hover:bg-[#0F766E]/5 transition-colors cursor-pointer"
          >
            {copiedKey === 'all-store-info' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>কপি হয়েছে</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>দোকানের তথ্য কপি করুন</span>
              </>
            )}
          </button>

          {onOpenStorefront && (
            <button
              type="button"
              onClick={onOpenStorefront}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#0D655E] transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>স্টোরফ্রন্টে দেখুন</span>
            </button>
          )}
        </div>
      </div>

      {/* Validation Error Banner if any invalid fields exist */}
      {allValidationErrors.length > 0 && (
        <div
          data-testid="store-profile-validation-banner"
          className="bg-red-50 border border-red-200 rounded-xl p-3.5 flex items-start gap-2.5 text-red-700 text-xs font-medium"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            {allValidationErrors.map((err, i) => (
              <p key={i}>{err}</p>
            ))}
          </div>
        </div>
      )}

      {/* Main Responsive Grid: Left = 6 Clean Cards in One Calm Column; Right = Live Storefront Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: 6 Clean Cards */}
        <div className="xl:col-span-7 space-y-5">
          {/* (১) স্টোর পরিচিতি */}
          <section
            data-testid="store-profile-card-identity"
            className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 sm:p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">স্টোর পরিচিতি</h3>

            {/* Bangla + English Brand Name side-by-side */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  দোকানের নাম (বাংলা)
                </label>
                <input
                  type="text"
                  data-testid="input-site-name-bn"
                  value={formData.siteNameBn ?? 'কেনাক্স বিডি'}
                  onChange={(e) => updateField('siteNameBn', e.target.value)}
                  placeholder="যেমন: কেনাক্স বিডি"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  দোকানের নাম (English)
                </label>
                <input
                  type="text"
                  data-testid="input-site-name-en"
                  value={formData.siteNameEn ?? formData.siteName ?? 'KenaX BD'}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFormData((prev) => ({
                      ...prev,
                      siteNameEn: val,
                      siteName: val,
                    }));
                  }}
                  placeholder="যেমন: KenaX BD"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
                />
              </div>
            </div>

            {/* Tagline */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ট্যাগলাইন
              </label>
              <input
                type="text"
                data-testid="input-tagline"
                value={formData.tagline || ''}
                onChange={(e) => updateField('tagline', e.target.value)}
                placeholder="যেমন: সারা বাংলাদেশে দ্রুত ডেলিভারি"
                className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
            </div>

            {/* Announcement Bar + On/Off + Urgent/Normal style (Addendum Y2) */}
            <div className="pt-2 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  অ্যানাউন্সমেন্ট বার
                </label>

                <div className="flex items-center gap-3">
                  {/* Style Toggle: সাধারণ / জরুরি (Addendum Y2) */}
                  <div
                    role="group"
                    aria-label="অ্যানাউন্সমেন্ট ধরন"
                    className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50"
                  >
                    <button
                      type="button"
                      data-testid="announcement-style-normal"
                      onClick={() => updateField('announcementBarStyle', 'normal')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        (formData.announcementBarStyle || 'normal') === 'normal'
                          ? 'bg-[#0F766E] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      সাধারণ
                    </button>
                    <button
                      type="button"
                      data-testid="announcement-style-urgent"
                      onClick={() => updateField('announcementBarStyle', 'urgent')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        formData.announcementBarStyle === 'urgent'
                          ? 'bg-[#B91C1C] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      জরুরি
                    </button>
                  </div>

                  {/* On/Off Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={formData.announcementBarEnabled !== false}
                    data-testid="announcement-bar-toggle"
                    onClick={() =>
                      updateField(
                        'announcementBarEnabled',
                        formData.announcementBarEnabled === false
                      )
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      formData.announcementBarEnabled !== false ? 'bg-[#0F766E]' : 'bg-slate-200'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                        formData.announcementBarEnabled !== false
                          ? 'translate-x-5'
                          : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <input
                type="text"
                data-testid="input-announcement-bar"
                value={formData.announcementBarText || ''}
                onChange={(e) => updateField('announcementBarText', e.target.value)}
                placeholder="যেমন: সারা বাংলাদেশে দ্রুত ক্যাশ অন ডেলিভারি | হটলাইন: +880 1887-713212"
                className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />

              {/* Calm "আরও তথ্য" expander for optional announcement schedule */}
              <div>
                <button
                  type="button"
                  onClick={() => setExpandIdentityMore((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                >
                  <span>আরও তথ্য (অ্যানাউন্সমেন্ট সময়সূচি)</span>
                  {expandIdentityMore ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {expandIdentityMore && (
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/70">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        শুরুর সময় (ঐচ্ছিক)
                      </label>
                      <input
                        type="datetime-local"
                        value={formData.announcementStartAt || ''}
                        onChange={(e) => updateField('announcementStartAt', e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        শেষের সময় (ঐচ্ছিক)
                      </label>
                      <input
                        type="datetime-local"
                        value={formData.announcementEndAt || ''}
                        onChange={(e) => updateField('announcementEndAt', e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* (২) লোগো */}
          <section
            data-testid="store-profile-card-logo"
            className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 sm:p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">লোগো</h3>

            {/* Primary Logo: Light & Dark Preview + Upload (with square crop) + Paste URL */}
            <div className="grid grid-cols-2 gap-3">
              {/* Light background preview */}
              <div className="kx-preserve-light rounded-xl border border-slate-200 bg-white p-3.5 flex flex-col items-center justify-center min-h-[92px]">
                {formData.customLogo ? (
                  <img
                    src={formData.customLogo}
                    alt="Light Logo Preview"
                    className="max-h-12 max-w-[140px] object-contain"
                  />
                ) : (
                  <span className="text-sm font-bold text-slate-900">
                    {formData.siteNameBn || formData.siteName || 'KenaX BD'}
                  </span>
                )}
                <span className="mt-2 text-[11px] font-medium text-slate-400">
                  হালকা ব্যাকগ্রাউন্ড
                </span>
              </div>

              {/* Dark background preview */}
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5 flex flex-col items-center justify-center min-h-[92px]">
                {formData.customDarkLogo || formData.customLogo ? (
                  <img
                    src={formData.customDarkLogo || formData.customLogo}
                    alt="Dark Logo Preview"
                    className="max-h-12 max-w-[140px] object-contain"
                  />
                ) : (
                  <span className="text-sm font-bold text-white">
                    {formData.siteNameBn || formData.siteName || 'KenaX BD'}
                  </span>
                )}
                <span className="mt-2 text-[11px] font-medium text-slate-400">
                  গাঢ় ব্যাকগ্রাউন্ড
                </span>
              </div>
            </div>

            {/* Primary Logo Upload & URL side-by-side */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
              <div className="sm:col-span-5 flex items-center gap-2">
                <input
                  ref={primaryLogoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePrimaryLogoFileSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  data-testid="upload-primary-logo-btn"
                  onClick={() => primaryLogoInputRef.current?.click()}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D655E] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>লোগো আপলোড / ক্রপ</span>
                </button>
                {formData.customLogo && (
                  <button
                    type="button"
                    title="লোগো মুছুন"
                    onClick={() => updateField('customLogo', '')}
                    className="h-10 w-10 rounded-xl border border-slate-200 text-slate-500 hover:text-red-600 hover:border-red-200 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="sm:col-span-7">
                <input
                  type="text"
                  data-testid="input-primary-logo-url"
                  value={formData.customLogo || ''}
                  onChange={(e) => updateField('customLogo', e.target.value)}
                  placeholder="অথবা লোগো ছবির URL পেস্ট করুন (https://...)"
                  className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>

            {/* Addendum Y1: Share Image ("শেয়ার ছবি") */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  শেয়ার ছবি (Facebook / WhatsApp লিংক প্রিভিউ)
                </label>
                <span className="text-[11px] font-medium text-slate-500">
                  ফাঁকা থাকলে লোগোটি শেয়ার ছবি হিসেবে ব্যবহৃত হবে
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <div className="sm:col-span-4 flex items-center gap-2">
                  <input
                    ref={shareImageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) =>
                      handleDirectImageUpload(e, 'shareImageUrl', 1200, false)
                    }
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => shareImageInputRef.current?.click()}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>শেয়ার ছবি আপলোড</span>
                  </button>
                </div>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    data-testid="input-share-image-url"
                    value={formData.shareImageUrl || ''}
                    onChange={(e) => updateField('shareImageUrl', e.target.value)}
                    placeholder="শেয়ার ছবির URL (ফাঁকা থাকলে লোগো ব্যবহৃত হবে)"
                    className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>
            </div>

            {/* Calm "আরও তথ্য" expander for Dark Logo & Favicon */}
            <div>
              <button
                type="button"
                onClick={() => setExpandLogoMore((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                <span>আরও তথ্য (ডার্ক লোগো ও Favicon)</span>
                {expandLogoMore ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {expandLogoMore && (
                <div className="mt-3 space-y-4 p-4 rounded-xl bg-slate-50 border border-slate-200/70">
                  {/* Optional Dark Background Logo */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      গাঢ় ব্যাকগ্রাউন্ডের লোগো (ঐচ্ছিক)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-4">
                        <input
                          ref={darkLogoInputRef}
                          type="file"
                          accept="image/*"
                          onChange={(e) =>
                            handleDirectImageUpload(e, 'customDarkLogo', 512, true)
                          }
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => darkLogoInputRef.current?.click()}
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>ডার্ক লোগো আপলোড</span>
                        </button>
                      </div>
                      <div className="sm:col-span-8">
                        <input
                          type="text"
                          value={formData.customDarkLogo || ''}
                          onChange={(e) => updateField('customDarkLogo', e.target.value)}
                          placeholder="ডার্ক লোগো URL (ঐচ্ছিক)"
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Favicon */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-700">
                        ব্রাউজার ট্যাব আইকন
                      </label>
                      {(formData.faviconUrl || autoFaviconPreview) && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                          <img
                            src={formData.faviconUrl || autoFaviconPreview}
                            alt="Favicon"
                            className="w-4 h-4 rounded-xs object-contain border border-slate-200 bg-white"
                          />
                          <span>
                            {formData.faviconUrl
                              ? 'কাস্টম Favicon'
                              : 'লোগো থেকে স্বয়ংক্রিয় তৈরি'}
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-4">
                        <input
                          ref={faviconInputRef}
                          type="file"
                          accept="image/*"
                          onChange={(e) =>
                            handleDirectImageUpload(e, 'faviconUrl', 64, true)
                          }
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => faviconInputRef.current?.click()}
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Favicon আপলোড</span>
                        </button>
                      </div>
                      <div className="sm:col-span-8">
                        <input
                          type="text"
                          value={formData.faviconUrl || ''}
                          onChange={(e) => updateField('faviconUrl', e.target.value)}
                          placeholder="ফাঁকা থাকলে লোগো থেকে স্বয়ংক্রিয় তৈরি হবে"
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* (৩) যোগাযোগ */}
          <section
            data-testid="store-profile-card-contact"
            className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 sm:p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">যোগাযোগ</h3>

            {/* Primary & Secondary Phone side-by-side on desktop */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Primary Phone */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">
                    প্রাথমিক ফোন নম্বর
                  </label>
                  <div className="inline-flex rounded-md border border-slate-200 p-0.5 bg-slate-50">
                    <button
                      type="button"
                      onClick={() => updateField('primaryPhoneLabel', 'call')}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                        (formData.primaryPhoneLabel || 'call') === 'call'
                          ? 'bg-[#0F766E] text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      কল
                    </button>
                    <button
                      type="button"
                      onClick={() => updateField('primaryPhoneLabel', 'whatsapp')}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                        formData.primaryPhoneLabel === 'whatsapp'
                          ? 'bg-[#0F766E] text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      WhatsApp
                    </button>
                  </div>
                </div>

                <div className="relative flex items-center">
                  <input
                    type="tel"
                    data-testid="input-primary-phone"
                    value={formData.phone || ''}
                    onChange={(e) => updateField('phone', e.target.value)}
                    placeholder="+880 1887-713212"
                    className={`w-full h-10 pl-3.5 pr-9 rounded-xl border text-sm text-slate-900 focus:outline-none ${
                      !primaryPhoneValidation.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-200 focus:border-[#0F766E]'
                    }`}
                  />
                  <button
                    type="button"
                    title="নম্বর কপি করুন"
                    onClick={() => triggerCopy('primary-phone', formData.phone || '')}
                    className="absolute right-2.5 text-slate-400 hover:text-[#0F766E] cursor-pointer"
                  >
                    {copiedKey === 'primary-phone' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {!primaryPhoneValidation.valid && primaryPhoneValidation.errorBn && (
                  <p className="mt-1 text-[11px] font-medium text-red-600">
                    {primaryPhoneValidation.errorBn}
                  </p>
                )}
              </div>

              {/* Secondary Phone */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">
                    দ্বিতীয় ফোন নম্বর (ঐচ্ছিক)
                  </label>
                  <div className="inline-flex rounded-md border border-slate-200 p-0.5 bg-slate-50">
                    <button
                      type="button"
                      onClick={() => updateField('secondaryPhoneLabel', 'call')}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                        formData.secondaryPhoneLabel === 'call'
                          ? 'bg-[#0F766E] text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      কল
                    </button>
                    <button
                      type="button"
                      onClick={() => updateField('secondaryPhoneLabel', 'whatsapp')}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                        (formData.secondaryPhoneLabel || 'whatsapp') === 'whatsapp'
                          ? 'bg-[#0F766E] text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      WhatsApp
                    </button>
                  </div>
                </div>

                <div className="relative flex items-center">
                  <input
                    type="tel"
                    data-testid="input-secondary-phone"
                    value={formData.secondaryPhone || ''}
                    onChange={(e) => updateField('secondaryPhone', e.target.value)}
                    placeholder="দ্বিতীয় নম্বর (ঐচ্ছিক)"
                    className={`w-full h-10 pl-3.5 pr-9 rounded-xl border text-sm text-slate-900 focus:outline-none ${
                      !secondaryPhoneValidation.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-200 focus:border-[#0F766E]'
                    }`}
                  />
                  {formData.secondaryPhone && (
                    <button
                      type="button"
                      title="নম্বর কপি করুন"
                      onClick={() =>
                        triggerCopy('secondary-phone', formData.secondaryPhone || '')
                      }
                      className="absolute right-2.5 text-slate-400 hover:text-[#0F766E] cursor-pointer"
                    >
                      {copiedKey === 'secondary-phone' ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  )}
                </div>
                {!secondaryPhoneValidation.valid && secondaryPhoneValidation.errorBn && (
                  <p className="mt-1 text-[11px] font-medium text-red-600">
                    {secondaryPhoneValidation.errorBn}
                  </p>
                )}
              </div>
            </div>

            {/* WhatsApp Number + Live wa.me preview + "টেস্ট করুন" link (W4) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  WhatsApp নম্বর
                </label>
                <div className="relative flex items-center">
                  <input
                    type="tel"
                    data-testid="input-whatsapp-number"
                    value={formData.whatsappNumber || ''}
                    onChange={(e) => updateField('whatsappNumber', e.target.value)}
                    placeholder="01887713212"
                    className={`w-full h-10 pl-3.5 pr-9 rounded-xl border text-sm text-slate-900 focus:outline-none ${
                      !whatsappValidation.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-200 focus:border-[#0F766E]'
                    }`}
                  />
                  <button
                    type="button"
                    title="WhatsApp নম্বর কপি করুন"
                    onClick={() =>
                      triggerCopy('whatsapp-num', formData.whatsappNumber || '')
                    }
                    className="absolute right-2.5 text-slate-400 hover:text-[#0F766E] cursor-pointer"
                  >
                    {copiedKey === 'whatsapp-num' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {!whatsappValidation.valid && whatsappValidation.errorBn ? (
                  <p className="mt-1 text-[11px] font-medium text-red-600">
                    {whatsappValidation.errorBn}
                  </p>
                ) : (
                  liveWaMeUrl && (
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <span
                        data-testid="live-wame-preview"
                        className="font-mono text-slate-500 truncate"
                      >
                        {liveWaMeUrl}
                      </span>
                      <a
                        href={liveWaMeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="test-wame-link"
                        className="inline-flex items-center gap-1 font-semibold text-[#0F766E] hover:underline shrink-0"
                      >
                        <span>টেস্ট করুন</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )
                )}
              </div>

              {/* Email */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ইমেইল
                </label>
                <div className="relative flex items-center">
                  <input
                    type="email"
                    data-testid="input-store-email"
                    value={formData.email || ''}
                    onChange={(e) => updateField('email', e.target.value)}
                    placeholder="kenaxbd@gmail.com"
                    className={`w-full h-10 pl-3.5 pr-9 rounded-xl border text-sm text-slate-900 focus:outline-none ${
                      !emailValidation.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-200 focus:border-[#0F766E]'
                    }`}
                  />
                  <button
                    type="button"
                    title="ইমেইল কপি করুন"
                    onClick={() => triggerCopy('store-email', formData.email || '')}
                    className="absolute right-2.5 text-slate-400 hover:text-[#0F766E] cursor-pointer"
                  >
                    {copiedKey === 'store-email' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {!emailValidation.valid && emailValidation.errorBn && (
                  <p className="mt-1 text-[11px] font-medium text-red-600">
                    {emailValidation.errorBn}
                  </p>
                )}
              </div>
            </div>

            {/* Plain Address Text Field (No map / location-pin per owner instruction) */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ঠিকানা
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  data-testid="input-store-address"
                  value={formData.address || ''}
                  onChange={(e) => updateField('address', e.target.value)}
                  placeholder="যেমন: Tangail, Bangladesh"
                  className="w-full h-10 pl-3.5 pr-9 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
                <button
                  type="button"
                  title="ঠিকানা কপি করুন"
                  onClick={() => triggerCopy('store-address', formData.address || '')}
                  className="absolute right-2.5 text-slate-400 hover:text-[#0F766E] cursor-pointer"
                >
                  {copiedKey === 'store-address' ? (
                    <Check className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Calm "আরও তথ্য" expander for extra official emails */}
            <div>
              <button
                type="button"
                onClick={() => setExpandContactMore((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                <span>আরও তথ্য (অতিরিক্ত ইমেইল)</span>
                {expandContactMore ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {expandContactMore && (
                <div className="mt-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/70">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    অতিরিক্ত সাপোর্ট ইমেইল (কমা দিয়ে একাধিক লিখতে পারেন)
                  </label>
                  <input
                    type="text"
                    value={
                      Array.isArray(formData.officialEmails)
                        ? formData.officialEmails.join(', ')
                        : ''
                    }
                    onChange={(e) =>
                      updateField(
                        'officialEmails',
                        e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean)
                      )
                    }
                    placeholder="kenaxbd@gmail.com"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                  />
                </div>
              )}
            </div>
          </section>

          {/* (৪) সোশ্যাল লিংক (with Y4 Auto-Fix & Empty Hides Icon) */}
          <section
            data-testid="store-profile-card-social"
            className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">সোশ্যাল লিংক</h3>
              <span className="text-xs font-medium text-slate-500">
                ফাঁকা রাখলে স্টোরফ্রন্টে সেই আইকন লুকানো থাকবে
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Facebook Page */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                  <FacebookBrandIcon className="w-3.5 h-3.5 text-[#1877F2]" />
                  <span>Facebook Page</span>
                </label>
                <input
                  type="text"
                  data-testid="input-social-facebook"
                  value={formData.facebookUrl || ''}
                  onChange={(e) => updateField('facebookUrl', e.target.value)}
                  onBlur={() => handleSocialBlur('facebook', 'facebookUrl')}
                  placeholder="kenaxbd বা https://facebook.com/kenaxbd"
                  className={`w-full h-10 px-3.5 rounded-xl border text-xs text-slate-900 focus:outline-none ${
                    !socialValidations.facebook.valid
                      ? 'border-red-400 bg-red-50/40'
                      : 'border-slate-200 focus:border-[#0F766E]'
                  }`}
                />
                {!socialValidations.facebook.valid && socialValidations.facebook.errorBn ? (
                  <p className="mt-1 text-[11px] font-medium text-red-600">
                    {socialValidations.facebook.errorBn}
                  </p>
                ) : (
                  socialValidations.facebook.wasAutoFixed && (
                    <p className="mt-1 text-[11px] font-mono text-[#0F766E] truncate">
                      → {socialValidations.facebook.normalizedUrl}
                    </p>
                  )
                )}
              </div>

              {/* Messenger */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                  <MessengerBrandIcon className="w-3.5 h-3.5 text-[#0084FF]" />
                  <span>Messenger</span>
                </label>
                <input
                  type="text"
                  data-testid="input-social-messenger"
                  value={formData.messengerLink || ''}
                  onChange={(e) => updateField('messengerLink', e.target.value)}
                  onBlur={() => handleSocialBlur('messenger', 'messengerLink')}
                  placeholder="kenaxbd বা https://m.me/kenaxbd"
                  className={`w-full h-10 px-3.5 rounded-xl border text-xs text-slate-900 focus:outline-none ${
                    !socialValidations.messenger.valid
                      ? 'border-red-400 bg-red-50/40'
                      : 'border-slate-200 focus:border-[#0F766E]'
                  }`}
                />
                {!socialValidations.messenger.valid && socialValidations.messenger.errorBn ? (
                  <p className="mt-1 text-[11px] font-medium text-red-600">
                    {socialValidations.messenger.errorBn}
                  </p>
                ) : (
                  socialValidations.messenger.wasAutoFixed && (
                    <p className="mt-1 text-[11px] font-mono text-[#0F766E] truncate">
                      → {socialValidations.messenger.normalizedUrl}
                    </p>
                  )
                )}
              </div>
            </div>

            {/* Progressive disclosure for YouTube, TikTok, Instagram (shown if filled or when expanded) */}
            {(expandSocialMore ||
              Boolean(
                formData.youtubeUrl?.trim() ||
                  formData.tiktokUrl?.trim() ||
                  formData.instagramUrl?.trim()
              )) && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                {/* YouTube */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                    <YouTubeBrandIcon className="w-3.5 h-3.5 text-[#FF0000]" />
                    <span>YouTube</span>
                  </label>
                  <input
                    type="text"
                    data-testid="input-social-youtube"
                    value={formData.youtubeUrl || ''}
                    onChange={(e) => updateField('youtubeUrl', e.target.value)}
                    onBlur={() => handleSocialBlur('youtube', 'youtubeUrl')}
                    placeholder="@kenaxbd"
                    className={`w-full h-10 px-3.5 rounded-xl border text-xs text-slate-900 focus:outline-none ${
                      !socialValidations.youtube.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-200 focus:border-[#0F766E]'
                    }`}
                  />
                  {!socialValidations.youtube.valid && socialValidations.youtube.errorBn ? (
                    <p className="mt-1 text-[11px] font-medium text-red-600">
                      {socialValidations.youtube.errorBn}
                    </p>
                  ) : (
                    socialValidations.youtube.wasAutoFixed && (
                      <p className="mt-1 text-[11px] font-mono text-[#0F766E] truncate">
                        → {socialValidations.youtube.normalizedUrl}
                      </p>
                    )
                  )}
                </div>

                {/* TikTok */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                    <TikTokBrandIcon className="w-3.5 h-3.5 text-slate-900" />
                    <span>TikTok</span>
                  </label>
                  <input
                    type="text"
                    data-testid="input-social-tiktok"
                    value={formData.tiktokUrl || ''}
                    onChange={(e) => updateField('tiktokUrl', e.target.value)}
                    onBlur={() => handleSocialBlur('tiktok', 'tiktokUrl')}
                    placeholder="@kenaxbd"
                    className={`w-full h-10 px-3.5 rounded-xl border text-xs text-slate-900 focus:outline-none ${
                      !socialValidations.tiktok.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-200 focus:border-[#0F766E]'
                    }`}
                  />
                  {!socialValidations.tiktok.valid && socialValidations.tiktok.errorBn ? (
                    <p className="mt-1 text-[11px] font-medium text-red-600">
                      {socialValidations.tiktok.errorBn}
                    </p>
                  ) : (
                    socialValidations.tiktok.wasAutoFixed && (
                      <p className="mt-1 text-[11px] font-mono text-[#0F766E] truncate">
                        → {socialValidations.tiktok.normalizedUrl}
                      </p>
                    )
                  )}
                </div>

                {/* Instagram */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                    <InstagramBrandIcon className="w-3.5 h-3.5 text-[#E4405F]" />
                    <span>Instagram</span>
                  </label>
                  <input
                    type="text"
                    data-testid="input-social-instagram"
                    value={formData.instagramUrl || ''}
                    onChange={(e) => updateField('instagramUrl', e.target.value)}
                    onBlur={() => handleSocialBlur('instagram', 'instagramUrl')}
                    placeholder="@kenaxbd"
                    className={`w-full h-10 px-3.5 rounded-xl border text-xs text-slate-900 focus:outline-none ${
                      !socialValidations.instagram.valid
                        ? 'border-red-400 bg-red-50/40'
                        : 'border-slate-200 focus:border-[#0F766E]'
                    }`}
                  />
                  {!socialValidations.instagram.valid &&
                  socialValidations.instagram.errorBn ? (
                    <p className="mt-1 text-[11px] font-medium text-red-600">
                      {socialValidations.instagram.errorBn}
                    </p>
                  ) : (
                    socialValidations.instagram.wasAutoFixed && (
                      <p className="mt-1 text-[11px] font-mono text-[#0F766E] truncate">
                        → {socialValidations.instagram.normalizedUrl}
                      </p>
                    )
                  )}
                </div>
              </div>
            )}

            {!(
              formData.youtubeUrl?.trim() &&
              formData.tiktokUrl?.trim() &&
              formData.instagramUrl?.trim()
            ) && (
              <div>
                <button
                  type="button"
                  onClick={() => setExpandSocialMore((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                >
                  <span>
                    {expandSocialMore
                      ? 'অন্যান্য সোশ্যাল লিংক সংক্ষিপ্ত করুন'
                      : `আরও তথ্য (YouTube, TikTok, Instagram · সক্রিয় ${filledSocialCount}/৫)`}
                  </span>
                  {expandSocialMore ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            )}
          </section>

          {/* (৫) খোলার সময় (Addendum X1) */}
          <section
            data-testid="store-profile-card-hours"
            className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">খোলার সময়</h3>
              <span
                data-testid="live-open-status-badge"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                  openStatusEval.isOpenNow
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    openStatusEval.isOpenNow ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span>{openStatusEval.badgeTextBn}</span>
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                কাস্টমার সাপোর্ট সময়
              </label>
              <input
                type="text"
                data-testid="input-support-hours"
                value={formData.supportHours ?? 'সকাল ৯টা – রাত ১০টা'}
                onChange={(e) => updateField('supportHours', e.target.value)}
                placeholder="যেমন: সকাল ৯টা – রাত ১০টা"
                className="w-full h-10 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            {/* Calm "আরও তথ্য" expander for Day-wise Hours */}
            <div>
              <button
                type="button"
                onClick={() => setExpandHoursMore((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                <span>আরও তথ্য (দিনভিত্তিক খোলার সময়সূচি)</span>
                {expandHoursMore ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {expandHoursMore && (
                <div className="mt-3 space-y-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200/70">
                  {weeklyHours.map((dayItem, idx) => (
                    <div
                      key={dayItem.day}
                      className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b border-slate-200/60 last:border-none"
                    >
                      <div className="flex items-center gap-2.5 min-w-[120px]">
                        <input
                          type="checkbox"
                          checked={dayItem.isOpen}
                          onChange={(e) =>
                            handleUpdateDayHours(idx, { isOpen: e.target.checked })
                          }
                          className="w-4 h-4 rounded text-[#0F766E] focus:ring-[#0F766E]"
                        />
                        <span className="text-xs font-semibold text-slate-800">
                          {dayItem.labelBn}
                        </span>
                      </div>

                      {dayItem.isOpen ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="time"
                            value={dayItem.openTime}
                            onChange={(e) =>
                              handleUpdateDayHours(idx, { openTime: e.target.value })
                            }
                            className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                          />
                          <span className="text-xs text-slate-400">–</span>
                          <input
                            type="time"
                            value={dayItem.closeTime}
                            onChange={(e) =>
                              handleUpdateDayHours(idx, { closeTime: e.target.value })
                            }
                            className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                          />
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-rose-600">বন্ধ</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* (৬) ফুটার ও অন্যান্য (Addendum X1) */}
          <section
            data-testid="store-profile-card-footer"
            className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 sm:p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">ফুটার ও অন্যান্য</h3>

            {/* Short "দোকান সম্পর্কে" line for footer */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                দোকান সম্পর্কে (ফুটারের সংক্ষিপ্ত লাইন)
              </label>
              <textarea
                rows={2}
                data-testid="input-footer-about-line"
                value={formData.footerAboutLine ?? ''}
                onChange={(e) => updateField('footerAboutLine', e.target.value)}
                placeholder="যেমন: KenaX BD — সারা বাংলাদেশে বিশ্বস্ত অনলাইন শপিং, অরিজিনাল পণ্য ও দ্রুত ক্যাশ অন ডেলিভারি।"
                className="w-full p-3 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            {/* Display toggles for payment marks shown in footer (bKash, Nagad, Cash on Delivery) */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                ফুটারে পেমেন্ট ব্যাজ প্রদর্শন
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="toggle-footer-bkash"
                    checked={formData.footerShowBkash !== false}
                    onChange={(e) => updateField('footerShowBkash', e.target.checked)}
                    className="w-4 h-4 rounded text-[#0F766E]"
                  />
                  <span>bKash</span>
                </label>

                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="toggle-footer-nagad"
                    checked={formData.footerShowNagad !== false}
                    onChange={(e) => updateField('footerShowNagad', e.target.checked)}
                    className="w-4 h-4 rounded text-[#0F766E]"
                  />
                  <span>Nagad</span>
                </label>

                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="toggle-footer-cod"
                    checked={formData.footerShowCod !== false}
                    onChange={(e) => updateField('footerShowCod', e.target.checked)}
                    className="w-4 h-4 rounded text-[#0F766E]"
                  />
                  <span>Cash on Delivery</span>
                </label>
              </div>
            </div>

            {/* Calm "আরও তথ্য" expander for Trade Licence, QR Contact-Card toggle & About Us story */}
            <div>
              <button
                type="button"
                onClick={() => setExpandFooterMore((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                <span>আরও তথ্য (ট্রেড লাইসেন্স, QR কন্টাক্ট কার্ড ও আমাদের গল্প)</span>
                {expandFooterMore ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {expandFooterMore && (
                <div className="mt-3 space-y-4 p-4 rounded-xl bg-slate-50 border border-slate-200/70">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ট্রেড লাইসেন্স নম্বর (ফুটারে শুধু পূরণ থাকলে দেখাবে)
                      </label>
                      <input
                        type="text"
                        data-testid="input-trade-licence"
                        value={formData.tradeLicenceNumber || ''}
                        onChange={(e) =>
                          updateField('tradeLicenceNumber', e.target.value)
                        }
                        placeholder="যেমন: TRAD/DNCC/000000/2026"
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                      />
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-lg bg-white border border-slate-200">
                      <div className="flex items-center gap-2">
                        <QrCode className="w-4 h-4 text-[#0F766E]" />
                        <span className="text-xs font-semibold text-slate-800">
                          ফুটারে QR কন্টাক্ট কার্ড দেখান
                        </span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(formData.showQrContactCard)}
                        data-testid="toggle-qr-contact-card"
                        onClick={() =>
                          updateField(
                            'showQrContactCard',
                            !formData.showQrContactCard
                          )
                        }
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                          formData.showQrContactCard ? 'bg-[#0F766E]' : 'bg-slate-200'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition ${
                            formData.showQrContactCard
                              ? 'translate-x-4'
                              : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* About Us Page full story field */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      আমাদের গল্প (About Us পেজের বিস্তারিত বিবরণ)
                    </label>
                    <textarea
                      rows={3}
                      value={formData.ourStory || ''}
                      onChange={(e) => updateField('ourStory', e.target.value)}
                      placeholder="আপনার দোকানের বিস্তারিত পরিচিতি..."
                      className="w-full p-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                    />
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Section 7: Invoice & Print Design Template (Classic / Brand / Minimal) */}
          <section
            data-testid="store-profile-print-template"
            className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0 mt-0.5">
                  <Printer className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    প্রিন্ট ও ইনভয়েস টেমপ্লেট
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    চালান (A4) ও হাফ চালানের (A5) ডিজাইন বেছে নিন। প্যাকিং স্লিপ, শিপিং লেবেল ও থার্মাল রসিদ সর্বদা পরিষ্কার স্ট্যান্ডার্ড ফরম্যাটে প্রিন্ট হয়।
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold">
                সক্রিয়: {(formData.printTemplate || 'brand') === 'classic' ? 'Classic' : (formData.printTemplate || 'brand') === 'minimal' ? 'Minimal' : 'Brand'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(
                [
                  {
                    id: 'classic' as InvoicePrintTemplate,
                    name: 'Classic',
                    nameBn: 'ক্লাসিক (সাদাকালো সেরা)',
                    desc: 'পরিষ্কার সাদা ব্যাকগ্রাউন্ড, চিকন বর্ডার ও কালো লেখা — সাদাকালো প্রিন্টারে সবচেয়ে স্পষ্ট।',
                    previewHeader: 'bg-white border-b-2 border-slate-900 text-slate-900',
                    previewAccent: 'bg-slate-900 text-white',
                  },
                  {
                    id: 'brand' as InvoicePrintTemplate,
                    name: 'Brand',
                    nameBn: 'ব্র্যান্ড (ডিপ টিল ও মেরিগোল্ড)',
                    desc: 'ডিপ টিল (#0F766E) হেডার ব্যান্ড, স্টোর লোগো ও মেরিগোল্ড (#F2A007) মোট টাকার হাইলাইট।',
                    previewHeader: 'bg-[#0F766E] text-white',
                    previewAccent: 'bg-[#F2A007] text-slate-950',
                  },
                  {
                    id: 'minimal' as InvoicePrintTemplate,
                    name: 'Minimal',
                    nameBn: 'মিনিমাল (আধুনিক ও হালকা)',
                    desc: 'ন্যূনতম বর্ডার, প্রশস্ত ফাঁকা জায়গা ও পরিচ্ছন্ন আধুনিক টাইপোগ্রাফি।',
                    previewHeader: 'bg-white border-b border-slate-200 text-slate-800',
                    previewAccent: 'bg-slate-100 text-slate-900 border border-slate-300',
                  },
                ]
              ).map((tpl) => {
                const isSelected = (formData.printTemplate || 'brand') === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => updateField('printTemplate', tpl.id)}
                    className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer flex flex-col gap-2.5 ${
                      isSelected
                        ? 'border-[#0F766E] bg-[#0F766E]/[0.04] ring-2 ring-[#0F766E]/20'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    {/* Mini paper layout thumbnail */}
                    <div className="w-full rounded-lg border border-slate-200 bg-white overflow-hidden shadow-2xs">
                      <div className={`px-2.5 py-2 flex items-center justify-between ${tpl.previewHeader}`}>
                        <span className="text-[10px] font-black tracking-tight">
                          {formData.siteNameBn || formData.siteNameEn || 'KenaX BD'}
                        </span>
                        <span className="text-[8px] font-mono opacity-80">#INV</span>
                      </div>
                      <div className="p-2.5 space-y-1.5">
                        <div className="h-1.5 w-2/3 rounded bg-slate-200" />
                        <div className="h-1.5 w-full rounded bg-slate-100" />
                        <div className="h-1.5 w-4/5 rounded bg-slate-100" />
                        <div className="pt-1 flex justify-end">
                          <span className={`px-2 py-0.5 rounded text-[8px] font-bold ${tpl.previewAccent}`}>
                            COD: ৳১,২৫০
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {tpl.name} · {tpl.nameBn}
                        </span>
                        {isSelected && (
                          <span className="w-4 h-4 rounded-full bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                            <Check className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        {tpl.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Quiet "এই তথ্য কোথায় দেখায়" list at the bottom of the page (Addendum X1 & §4) */}
          <section
            data-testid="store-profile-where-it-shows"
            className="bg-slate-50/90 rounded-2xl border border-slate-200/80 p-5 space-y-3"
          >
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              এই তথ্য কোথায় দেখায়
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-600">
              <div className="bg-white rounded-xl p-3 border border-slate-200/60">
                <span className="font-semibold text-slate-800 block">
                  স্টোরফ্রন্ট হেডার ও ট্যাব:
                </span>
                <span>লোগো, দোকানের নাম, Favicon, অ্যানাউন্সমেন্ট বার ও খোলা/বন্ধ স্ট্যাটাস</span>
              </div>
              <div className="bg-white rounded-xl p-3 border border-slate-200/60">
                <span className="font-semibold text-slate-800 block">
                  স্টোরফ্রন্ট ফুটার ও যোগাযোগ পেজ:
                </span>
                <span>লোগো, সংক্ষিপ্ত পরিচিতি, ফোন, ইমেইল, ঠিকানা, সোশ্যাল আইকন, পেমেন্ট ব্যাজ, ট্রেড লাইসেন্স ও QR কার্ড</span>
              </div>
              <div className="bg-white rounded-xl p-3 border border-slate-200/60">
                <span className="font-semibold text-slate-800 block">
                  সব WhatsApp (wa.me) বাটন:
                </span>
                <span>প্রোডাক্ট পেজ, অর্ডার কনফার্মেশন, পপআপ, ফুটার ও মেইনটেন্যান্স পেজ</span>
              </div>
              <div className="bg-white rounded-xl p-3 border border-slate-200/60">
                <span className="font-semibold text-slate-800 block">
                  ইনভয়েস, প্যাকিং স্লিপ ও ইমেইল ফুটার:
                </span>
                <span>দোকানের নাম (English), লোগো, হেল্পলাইন ফোন, ইমেইল ও ঠিকানা</span>
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: Live Storefront Preview Rail (§1 & Y5) */}
        <div className="xl:col-span-5 xl:sticky xl:top-6 space-y-4">
          <div
            data-testid="store-profile-live-preview"
            className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
          >
            {/* Preview Top Bar */}
            <div className="px-4 py-3 bg-[#FFF9EC] border-b border-[#F2A007]/25 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#0F766E]" />
                <span className="text-xs font-bold text-slate-800">
                  লাইভ স্টোরফ্রন্ট প্রিভিউ
                </span>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-white">
                <button
                  type="button"
                  onClick={() => setPreviewLang('bn')}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                    previewLang === 'bn'
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-600'
                  }`}
                >
                  বাংলা
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewLang('en')}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                    previewLang === 'en'
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-600'
                  }`}
                >
                  EN
                </button>
              </div>
            </div>

            {/* 1. Mini Storefront Header Preview */}
            <div className="border-b border-slate-200">
              {/* Announcement Bar Preview (Normal #0E6B5C vs Urgent #B91C1C) */}
              {announcementEval.isVisible && (
                <div
                  data-testid="preview-announcement-bar"
                  className="px-3.5 py-2 text-center text-[11px] font-semibold text-white transition-colors"
                  style={{ backgroundColor: announcementEval.backgroundColorHex }}
                >
                  {announcementEval.style === 'urgent' && (
                    <span className="inline-block px-1.5 py-0.5 mr-1.5 rounded bg-white/20 text-[10px] font-bold uppercase">
                      জরুরি
                    </span>
                  )}
                  <span>{announcementEval.text}</span>
                </div>
              )}

              {/* Header Nav Row */}
              <div className="kx-preserve-light px-4 py-3.5 bg-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {formData.customLogo && (
                    <img
                      src={formData.customLogo}
                      alt={displayPreviewBrandName}
                      className="h-8 w-auto max-w-[110px] object-contain shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <p
                      data-testid="preview-header-brand-name"
                      className="text-sm font-extrabold text-slate-900 truncate"
                    >
                      {displayPreviewBrandName}
                    </p>
                    {formData.tagline && (
                      <p className="text-[11px] text-slate-500 truncate">
                        {formData.tagline}
                      </p>
                    )}
                  </div>
                </div>

                {/* Live Open/Closed pill in header */}
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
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
                  <span>{openStatusEval.badgeTextBn}</span>
                </span>
              </div>
            </div>

            {/* 2. Mini Storefront Footer Preview */}
            <div className="bg-slate-950 text-slate-300 p-5 space-y-4">
              {/* Brand & Footer About Line */}
              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  {(formData.customDarkLogo || formData.customLogo) && (
                    <img
                      src={formData.customDarkLogo || formData.customLogo}
                      alt={displayPreviewBrandName}
                      className="h-7 w-auto max-w-[110px] object-contain"
                    />
                  )}
                  <span className="text-sm font-bold text-white">
                    {displayPreviewBrandName}
                  </span>
                </div>
                <p
                  data-testid="preview-footer-about"
                  className="text-xs text-slate-400 leading-relaxed"
                >
                  {formData.footerAboutLine?.trim() ||
                    formData.tagline?.trim() ||
                    'Your Need, Our Promise.'}
                </p>
              </div>

              {/* Contacts List */}
              <div className="space-y-1.5 text-xs border-t border-slate-800/80 pt-3">
                {formData.phone && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium">
                      <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>{formData.phone}</span>
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                      {formData.primaryPhoneLabel === 'whatsapp' ? 'WhatsApp' : 'কল'}
                    </span>
                  </div>
                )}

                {formData.secondaryPhone && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium">
                      <Phone className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>{formData.secondaryPhone}</span>
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                      {formData.secondaryPhoneLabel === 'call' ? 'কল' : 'WhatsApp'}
                    </span>
                  </div>
                )}

                {liveWaMeUrl && (
                  <div className="flex items-center gap-1.5 text-emerald-400">
                    <WhatsAppBrandIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-mono text-[11px] truncate">{liveWaMeUrl}</span>
                  </div>
                )}

                {formData.email && (
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <Mail className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">{formData.email}</span>
                  </div>
                )}

                {formData.address && (
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <MapPin className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span>{formData.address}</span>
                  </div>
                )}

                <div className="flex items-center gap-1.5 text-slate-400 pt-0.5">
                  <Clock className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                  <span>{openStatusEval.detailLineBn}</span>
                </div>
              </div>

              {/* Active Social Icons (Empty links hidden automatically) */}
              <div className="border-t border-slate-800/80 pt-3">
                <OfficialSocialIcons
                  facebookUrl={
                    socialValidations.facebook.valid
                      ? socialValidations.facebook.normalizedUrl
                      : ''
                  }
                  messengerLink={
                    socialValidations.messenger.valid
                      ? socialValidations.messenger.normalizedUrl
                      : ''
                  }
                  whatsappNumber={
                    whatsappValidation.valid ? formData.whatsappNumber : ''
                  }
                  youtubeUrl={
                    socialValidations.youtube.valid
                      ? socialValidations.youtube.normalizedUrl
                      : ''
                  }
                  tiktokUrl={
                    socialValidations.tiktok.valid
                      ? socialValidations.tiktok.normalizedUrl
                      : ''
                  }
                  instagramUrl={
                    socialValidations.instagram.valid
                      ? socialValidations.instagram.normalizedUrl
                      : ''
                  }
                  size="sm"
                />
              </div>

              {/* Payment Marks & Optional Trade Licence / QR Contact Card */}
              <div className="border-t border-slate-800/80 pt-2 space-y-3">
                <FooterPaymentMarks
                  siteSettings={formData}
                  theme="dark"
                  compact
                />

                {formData.tradeLicenceNumber?.trim() && (
                  <p
                    data-testid="preview-trade-licence"
                    className="text-[11px] font-medium text-slate-400"
                  >
                    ট্রেড লাইসেন্স: {formData.tradeLicenceNumber.trim()}
                  </p>
                )}

                {formData.showQrContactCard && qrMatrix.length > 0 && (
                  <div
                    data-testid="preview-qr-contact-card"
                    className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-900 border border-slate-800"
                  >
                    <svg
                      viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`}
                      className="w-14 h-14 bg-white p-1 rounded-lg shrink-0"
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
                              fill="#0F172A"
                            />
                          ) : null
                        )
                      )}
                    </svg>
                    <div className="text-[11px] text-slate-300 space-y-0.5">
                      <p className="font-bold text-white">স্ক্যান করে যোগাযোগ সেভ করুন</p>
                      <p className="text-slate-400">
                        {formData.phone || AUTHORIZED_STORE_PROFILE_DEFAULTS.phone}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Square-Crop Modal for Logo Upload */}
      {cropCandidateUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Crop className="w-4 h-4 text-[#0F766E]" />
                <h4 className="text-sm font-bold text-slate-900">
                  লোগো স্কয়ার ক্রপ ও অপ্টিমাইজ
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setCropCandidateUrl(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col items-center justify-center bg-slate-100 rounded-xl p-4">
              <div className="w-44 h-44 rounded-xl overflow-hidden border-2 border-[#0F766E] bg-white flex items-center justify-center relative">
                <img
                  src={cropCandidateUrl}
                  alt="Crop Preview"
                  style={{
                    transform: `scale(${cropZoom}) translate(${-cropOffsetX}%, ${-cropOffsetY}%)`,
                  }}
                  className="max-w-full max-h-full object-contain transition-transform"
                />
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <div className="flex justify-between font-medium text-slate-700 mb-1">
                  <span>জুম</span>
                  <span>{Math.round(cropZoom * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={2.5}
                  step={0.05}
                  value={cropZoom}
                  onChange={(e) => setCropZoom(Number(e.target.value))}
                  className="w-full accent-[#0F766E]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    ডানে / বামে
                  </label>
                  <input
                    type="range"
                    min={-40}
                    max={40}
                    step={1}
                    value={cropOffsetX}
                    onChange={(e) => setCropOffsetX(Number(e.target.value))}
                    className="w-full accent-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    উপরে / নিচে
                  </label>
                  <input
                    type="range"
                    min={-40}
                    max={40}
                    step={1}
                    value={cropOffsetY}
                    onChange={(e) => setCropOffsetY(Number(e.target.value))}
                    className="w-full accent-[#0F766E]"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCropCandidateUrl(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isProcessingLogo}
                onClick={handleConfirmLogoCrop}
                className="px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D655E] cursor-pointer"
              >
                {isProcessingLogo ? 'প্রসেস হচ্ছে...' : 'ক্রপ ও ব্যবহার করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restore Previous Version Confirmation Modal (Addendum W5) */}
      {showRestoreConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
            <h4 className="text-sm font-bold text-slate-900">
              আগের তথ্য ফিরিয়ে আনতে চান?
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isProfileDirty
                ? 'আপনার অসংরক্ষিত পরিবর্তনগুলো বাতিল হয়ে সর্বশেষ সেভ করা তথ্য ফিরে আসবে।'
                : 'সর্বশেষ সেভ করার আগের ভার্সনের স্টোর প্রোফাইল তথ্য ফিরিয়ে আনা হবে।'}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRestoreConfirm(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                না, থাকুক
              </button>
              <button
                type="button"
                data-testid="confirm-restore-previous-btn"
                onClick={handleRestorePreviousVersion}
                className="px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D655E] cursor-pointer"
              >
                হ্যাঁ, ফিরিয়ে আনুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Addendum W3 & W5: Sticky Save Bar pinned at the bottom */}
      <div
        data-testid="store-profile-sticky-save-bar"
        className="sticky bottom-3 z-30 bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-lg rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              isProfileDirty ? 'bg-[#F2A007] animate-pulse' : 'bg-emerald-500'
            }`}
          />
          <span
            data-testid="sticky-save-status-text"
            className="text-xs font-semibold text-slate-700"
          >
            {isProfileDirty
              ? 'পরিবর্তন সেভ হয়নি'
              : lastSavedTimeLabel
                ? `সেভ হয়েছে · ${lastSavedTimeLabel}`
                : 'সব তথ্য সেভ করা আছে'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Addendum W5: Restore Previous Saved Version */}
          <button
            type="button"
            data-testid="restore-previous-version-btn"
            onClick={() => setShowRestoreConfirm(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>আগের তথ্য ফিরিয়ে আনুন</span>
          </button>

          {onOpenStorefront && (
            <button
              type="button"
              onClick={onOpenStorefront}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#0F766E]/25 text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/5 transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>স্টোরফ্রন্টে দেখুন</span>
            </button>
          )}

          <button
            type="button"
            data-testid="store-profile-save-btn"
            disabled={isSaving || allValidationErrors.length > 0}
            onClick={handleSaveClick}
            className={`inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              allValidationErrors.length > 0
                ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                : isProfileDirty
                  ? 'bg-[#0F766E] text-white shadow-sm hover:bg-[#0D655E]'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
