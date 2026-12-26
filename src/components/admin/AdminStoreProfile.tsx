import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Upload,
  Check,
  Copy,
  ExternalLink,
  AlertCircle,
  Edit3,
  Trash2,
  X,
} from 'lucide-react';
import type {
  InvoicePrintTemplate,
  SiteSettings,
  FooterPaymentMethodId,
} from '../../types/index.ts';
import {
  validateStoreBDPhone,
  validateStoreEmail,
  normalizeAndValidateSocialLink,
  computeStoreProfileMissingFields,
  composeStoreInfoCopyText,
  generateFaviconFromLogoDataUrl,
  compressAndCropLogoImage,
  applyStoreFaviconToDOM,
  type SocialPlatformKey,
} from '../../utils/storeProfileEngine.ts';
import {
  FacebookBrandIcon,
  MessengerBrandIcon,
  WhatsAppBrandIcon,
  YouTubeBrandIcon,
  TikTokBrandIcon,
  InstagramBrandIcon,
} from '../OfficialSocialIcons.tsx';
import { FooterPaymentMarks } from '../FooterPaymentMarks.tsx';
import {
  FOOTER_PAYMENT_METHODS_ORDER,
  getUploadedPaymentLogoUrl,
  isMethodSelectedInPaymentBadges,
} from '../../utils/footerPaymentStripHelper.ts';
import { KenaXLogo } from '../KenaXLogo.tsx';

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
  onOpenStorefront,
  showFeedback,
}) => {
  // §2 Locked SUMMARY view by default; fields become editable only when editing is active
  const [isEditing, setIsEditing] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [cropCandidateUrl, setCropCandidateUrl] = useState<string | null>(null);
  const [cropZoom, setCropZoom] = useState<number>(1);
  const [cropOffsetX, setCropOffsetX] = useState<number>(0);
  const [cropOffsetY, setCropOffsetY] = useState<number>(0);
  const [isProcessingLogo, setIsProcessingLogo] = useState(false);

  const primaryLogoInputRef = useRef<HTMLInputElement | null>(null);
  const darkLogoInputRef = useRef<HTMLInputElement | null>(null);
  const faviconInputRef = useRef<HTMLInputElement | null>(null);
  const paymentLogoInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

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

  const updateField = <K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) => {
    setFormData((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const togglePaymentMethodSelection = (methodId: FooterPaymentMethodId) => {
    const currentlySelected = isMethodSelectedInPaymentBadges(formData, methodId);
    const nextVal = !currentlySelected;
    setFormData((prev) => {
      switch (methodId) {
        case 'bkash':
          return { ...prev, footerShowBkash: nextVal };
        case 'nagad':
          return { ...prev, footerShowNagad: nextVal };
        case 'rocket':
          return { ...prev, footerShowRocket: nextVal };
        case 'upay':
          return { ...prev, footerShowUpay: nextVal };
        case 'cod':
          return { ...prev, footerShowCod: nextVal };
        case 'payverify':
          return { ...prev, footerShowPayVerify: nextVal };
        default:
          return prev;
      }
    });
  };

  const handlePaymentLogoUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    methodId: FooterPaymentMethodId
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        try {
          const compressed = await compressAndCropLogoImage(reader.result, {
            maxDimension: 320,
            squareCrop: false,
          });
          setFormData((prev) => ({
            ...prev,
            footerPaymentLogos: {
              ...(prev.footerPaymentLogos || {}),
              [methodId]: compressed,
            },
          }));
        } catch {
          const fallbackUrl = reader.result;
          setFormData((prev) => ({
            ...prev,
            footerPaymentLogos: {
              ...(prev.footerPaymentLogos || {}),
              [methodId]: fallbackUrl,
            },
          }));
        }
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRemovePaymentLogo = (methodId: FooterPaymentMethodId) => {
    setFormData((prev) => {
      const nextLogos = { ...(prev.footerPaymentLogos || {}) };
      delete nextLogos[methodId];
      return {
        ...prev,
        footerPaymentLogos: nextLogos,
      };
    });
  };

  // Validations
  const primaryPhoneValidation = useMemo(
    () => validateStoreBDPhone(formData.phone || '', true),
    [formData.phone]
  );
  const secondaryPhoneValidation = useMemo(
    () => validateStoreBDPhone(formData.secondaryPhone || '', false),
    [formData.secondaryPhone]
  );
  const whatsappValidation = useMemo(
    () => validateStoreBDPhone(formData.whatsappNumber || '', false),
    [formData.whatsappNumber]
  );
  const emailValidation = useMemo(
    () => validateStoreEmail(formData.email || '', true),
    [formData.email]
  );

  const facebookValidation = useMemo(
    () => normalizeAndValidateSocialLink('facebook', formData.facebookUrl || ''),
    [formData.facebookUrl]
  );
  const messengerValidation = useMemo(
    () => normalizeAndValidateSocialLink('messenger', formData.messengerLink || ''),
    [formData.messengerLink]
  );
  const youtubeValidation = useMemo(
    () => normalizeAndValidateSocialLink('youtube', formData.youtubeUrl || ''),
    [formData.youtubeUrl]
  );
  const tiktokValidation = useMemo(
    () => normalizeAndValidateSocialLink('tiktok', formData.tiktokUrl || ''),
    [formData.tiktokUrl]
  );
  const instagramValidation = useMemo(
    () => normalizeAndValidateSocialLink('instagram', formData.instagramUrl || ''),
    [formData.instagramUrl]
  );

  const allValidationErrors = useMemo(() => {
    const errs: string[] = [];
    if (!primaryPhoneValidation.valid && primaryPhoneValidation.errorBn)
      errs.push(primaryPhoneValidation.errorBn);
    if (!secondaryPhoneValidation.valid && secondaryPhoneValidation.errorBn)
      errs.push(`বিকল্প ফোন: ${secondaryPhoneValidation.errorBn}`);
    if (!whatsappValidation.valid && whatsappValidation.errorBn)
      errs.push(`WhatsApp: ${whatsappValidation.errorBn}`);
    if (!emailValidation.valid && emailValidation.errorBn) errs.push(emailValidation.errorBn);
    if (!facebookValidation.valid && facebookValidation.errorBn)
      errs.push(facebookValidation.errorBn);
    if (!messengerValidation.valid && messengerValidation.errorBn)
      errs.push(messengerValidation.errorBn);
    if (!youtubeValidation.valid && youtubeValidation.errorBn)
      errs.push(youtubeValidation.errorBn);
    if (!tiktokValidation.valid && tiktokValidation.errorBn) errs.push(tiktokValidation.errorBn);
    if (!instagramValidation.valid && instagramValidation.errorBn)
      errs.push(instagramValidation.errorBn);
    return errs;
  }, [
    primaryPhoneValidation,
    secondaryPhoneValidation,
    whatsappValidation,
    emailValidation,
    facebookValidation,
    messengerValidation,
    youtubeValidation,
    tiktokValidation,
    instagramValidation,
  ]);

  const completeness = useMemo(
    () => computeStoreProfileMissingFields(formData),
    [formData]
  );

  const handleSocialBlur = (
    platform: SocialPlatformKey,
    fieldKey: 'facebookUrl' | 'messengerLink' | 'youtubeUrl' | 'tiktokUrl' | 'instagramUrl'
  ) => {
    const res = normalizeAndValidateSocialLink(platform, (formData[fieldKey] as string) || '');
    if (res.valid && res.wasAutoFixed) {
      updateField(fieldKey, res.normalizedUrl);
    }
  };

  const handlePrimaryLogoFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCropCandidateUrl(reader.result);
        setCropZoom(1);
        setCropOffsetX(0);
        setCropOffsetY(0);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleApplyLogoCrop = async () => {
    if (!cropCandidateUrl) return;
    setIsProcessingLogo(true);
    try {
      const compressedDataUrl = await compressAndCropLogoImage(cropCandidateUrl, {
        maxDimension: 512,
        squareCrop: true,
        zoom: cropZoom,
        offsetXPercent: cropOffsetX,
        offsetYPercent: cropOffsetY,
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
    } catch {
      updateField('customLogo', cropCandidateUrl);
      setCropCandidateUrl(null);
    } finally {
      setIsProcessingLogo(false);
    }
  };

  const handleDirectImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    targetField: 'customDarkLogo' | 'faviconUrl',
    maxDim: number,
    squareCrop: boolean
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const compressed = await compressAndCropLogoImage(reader.result, {
          maxDimension: maxDim,
          squareCrop,
        });
        updateField(targetField, compressed);
        if (targetField === 'faviconUrl') {
          applyStoreFaviconToDOM(compressed);
        }
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleStartEdit = () => {
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setFormData(savedBaseline);
    setIsEditing(false);
  };

  const handleSave = async () => {
    if (allValidationErrors.length > 0) {
      showFeedback?.('error', allValidationErrors[0]);
      return;
    }

    const effectiveFavicon =
      (formData.faviconUrl || '').trim() || autoFaviconPreview || undefined;

    const payload: SiteSettings = {
      ...formData,
      siteNameBn: (formData.siteNameBn || 'কেনাক্স বিডি').trim(),
      siteNameEn: (formData.siteNameEn || formData.siteName || 'KenaX BD').trim(),
      siteName: (formData.siteNameEn || formData.siteName || 'KenaX BD').trim(),
      tagline: (formData.tagline || '').trim(),
      phone: primaryPhoneValidation.formattedDisplay || (formData.phone || '').trim(),
      secondaryPhone: secondaryPhoneValidation.localDigits
        ? secondaryPhoneValidation.formattedDisplay
        : '',
      whatsappNumber:
        whatsappValidation.localDigits || (formData.whatsappNumber || '').trim(),
      officialWhatsAppAgentNumber:
        whatsappValidation.localDigits ||
        (formData.whatsappNumber || '').trim() ||
        formData.officialWhatsAppAgentNumber,
      email: emailValidation.cleaned || (formData.email || '').trim(),
      address: (formData.address || '').trim(),
      experienceCenterAddress: (formData.address || '').trim(),
      facebookUrl: facebookValidation.normalizedUrl,
      messengerLink: messengerValidation.normalizedUrl,
      youtubeUrl: youtubeValidation.normalizedUrl,
      tiktokUrl: tiktokValidation.normalizedUrl,
      instagramUrl: instagramValidation.normalizedUrl,
      faviconUrl: effectiveFavicon,
      footerPaymentLogos: formData.footerPaymentLogos || {},
      // §6 Permanently remove opening time fields from stored values
      supportHours: '',
      weeklyHours: undefined,
      showHeaderOpenStatusPill: false,
      storeProfileUpdatedAt: new Date().toISOString(),
    };

    if (effectiveFavicon) {
      applyStoreFaviconToDOM(effectiveFavicon);
    }

    await onSaveProfile(payload);
    setIsEditing(false);
  };

  const socialItems = [
    {
      key: 'facebook' as const,
      field: 'facebookUrl' as const,
      label: 'Facebook',
      value: formData.facebookUrl || '',
      icon: <FacebookBrandIcon className="w-4 h-4" />,
      validation: facebookValidation,
    },
    {
      key: 'youtube' as const,
      field: 'youtubeUrl' as const,
      label: 'YouTube',
      value: formData.youtubeUrl || '',
      icon: <YouTubeBrandIcon className="w-4 h-4" />,
      validation: youtubeValidation,
    },
    {
      key: 'tiktok' as const,
      field: 'tiktokUrl' as const,
      label: 'TikTok',
      value: formData.tiktokUrl || '',
      icon: <TikTokBrandIcon className="w-4 h-4" />,
      validation: tiktokValidation,
    },
    {
      key: 'instagram' as const,
      field: 'instagramUrl' as const,
      label: 'Instagram',
      value: formData.instagramUrl || '',
      icon: <InstagramBrandIcon className="w-4 h-4" />,
      validation: instagramValidation,
    },
  ];

  const filledSocials = socialItems.filter((item) => Boolean(item.value.trim()));
  const emptySocials = socialItems.filter((item) => !item.value.trim());

  const activeTemplate: InvoicePrintTemplate = formData.printTemplate || 'brand';
  const templateLabelMap: Record<InvoicePrintTemplate, string> = {
    classic: 'ক্লাসিক',
    brand: 'ব্র্যান্ড',
    minimal: 'মিনিমাল',
  };

  return (
    <div data-testid="admin-store-profile" className="space-y-4 pb-24">
      {/* Top Bar: ONE compact line of missing-item chips only (no paragraph) + Quick Actions + সম্পাদনা Button */}
      <div className="bg-[#FFF9EC] border border-[#F2A007]/35 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div
          data-testid="store-profile-completeness-line"
          className="flex flex-wrap items-center gap-1.5 min-w-0"
        >
          {completeness.isComplete ? (
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
              সম্পূর্ণ ✓
            </span>
          ) : (
            completeness.missingLabelsBn.map((chip) => (
              <span
                key={chip}
                data-testid={`missing-chip-${chip}`}
                className="px-2.5 py-1 rounded-lg bg-white border border-[#F2A007]/45 text-slate-800 text-xs font-bold"
              >
                {chip}
              </span>
            ))
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="copy-all-store-info-btn"
            onClick={() =>
              triggerCopy(
                'all-store-info',
                composeStoreInfoCopyText(formData),
                'কপি হয়েছে'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white text-[#0F766E] border border-[#0F766E]/25 hover:bg-[#0F766E]/5 transition-colors cursor-pointer"
          >
            {copiedKey === 'all-store-info' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>কপি ✓</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>তথ্য কপি</span>
              </>
            )}
          </button>

          {onOpenStorefront && (
            <button
              type="button"
              onClick={onOpenStorefront}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white text-slate-700 border border-slate-200 hover:border-[#0F766E] transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>স্টোরফ্রন্ট</span>
            </button>
          )}

          {!isEditing && (
            <button
              type="button"
              data-testid="store-profile-edit-btn"
              onClick={handleStartEdit}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#0F766E] hover:bg-[#0D655E] text-white transition-colors cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>সম্পাদনা</span>
            </button>
          )}
        </div>
      </div>

      {/* Validation Error Banner (shown ONLY when needed) */}
      {isEditing && allValidationErrors.length > 0 && (
        <div
          data-testid="store-profile-validation-banner"
          className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-2 text-red-700 text-xs font-bold"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            {allValidationErrors.map((err, i) => (
              <p key={i}>{err}</p>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          VIEW 1: LOCKED SUMMARY VIEW (Placement Map Order: পরিচিতি, যোগাযোগ, সোশ্যাল লিংক, পেমেন্ট ব্যাজ, ফুটার পরিচিতি, ইনভয়েস টেমপ্লেট)
          ===================================================================== */}
      {!isEditing ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* (১) পরিচিতি */}
          <section
            data-testid="store-profile-summary-identity"
            className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">পরিচিতি</h3>
              <button
                type="button"
                onClick={handleStartEdit}
                className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
              >
                সম্পাদনা
              </button>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">নাম</span>
                <span className="font-bold text-slate-900">
                  {formData.siteNameBn || 'কেনাক্স বিডি'} ·{' '}
                  {formData.siteNameEn || formData.siteName || 'KenaX BD'}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">ট্যাগলাইন</span>
                <span className="font-bold text-slate-900 truncate max-w-[220px]">
                  {formData.tagline || '—'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">লোগো</span>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                    আপলোড করা আছে
                  </span>
                  <div className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white">
                    <KenaXLogo
                      size="xs"
                      theme="light"
                      customLogoUrl={formData.customLogo}
                      siteName={formData.siteNameEn || formData.siteName}
                    />
                  </div>
                </div>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">dark লোগো</span>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                    আপলোড করা আছে
                  </span>
                  <div className="px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-900">
                    <KenaXLogo
                      size="xs"
                      theme="dark"
                      customLogoUrl={formData.customLogo}
                      customDarkLogoUrl={formData.customDarkLogo}
                      siteName={formData.siteNameEn || formData.siteName}
                    />
                  </div>
                </div>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">favicon</span>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                    আপলোড করা আছে
                  </span>
                  {formData.faviconUrl || autoFaviconPreview ? (
                    <img
                      src={formData.faviconUrl || autoFaviconPreview}
                      alt="favicon"
                      className="w-5 h-5 rounded object-contain border border-slate-200 bg-white"
                    />
                  ) : (
                    <KenaXLogo
                      size="xs"
                      variant="emblem"
                      theme="light"
                      customLogoUrl={formData.customLogo}
                    />
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* (২) যোগাযোগ */}
          <section
            data-testid="store-profile-summary-contact"
            className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">যোগাযোগ</h3>
              <button
                type="button"
                onClick={handleStartEdit}
                className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
              >
                সম্পাদনা
              </button>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">ফোন</span>
                <span className="font-bold text-slate-900">{formData.phone || '—'}</span>
              </div>
              {formData.secondaryPhone && (
                <div className="py-2 flex items-center justify-between gap-2">
                  <span className="text-slate-500 font-semibold">বিকল্প ফোন</span>
                  <span className="font-bold text-slate-900">{formData.secondaryPhone}</span>
                </div>
              )}
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">WhatsApp</span>
                <span className="font-bold text-[#0F766E]">
                  {formData.whatsappNumber || '—'}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">ইমেইল</span>
                <span className="font-bold text-slate-900">{formData.email || '—'}</span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">ঠিকানা</span>
                <span className="font-bold text-slate-900 text-right">
                  {formData.address || '—'}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">Messenger</span>
                <span className="font-bold text-slate-900 truncate max-w-[200px]">
                  {formData.messengerLink || '—'}
                </span>
              </div>
            </div>
          </section>

          {/* (৩) সোশ্যাল লিংক */}
          <section
            data-testid="store-profile-summary-social"
            className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">সোশ্যাল লিংক</h3>
              <button
                type="button"
                onClick={handleStartEdit}
                className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
              >
                সম্পাদনা
              </button>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              {filledSocials.map((soc) => (
                <div key={soc.key} className="py-2 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-semibold text-slate-700">
                    {soc.icon}
                    <span>{soc.label}</span>
                  </span>
                  <span className="font-bold text-[#0F766E] truncate max-w-[210px]">
                    {soc.value}
                  </span>
                </div>
              ))}

              {emptySocials.length > 0 && (
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 font-semibold">
                    {emptySocials.map((s) => s.label).join(' · ')}
                  </span>
                  <button
                    type="button"
                    data-testid="add-empty-socials-btn"
                    onClick={handleStartEdit}
                    className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    যোগ করুন
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* (৪) পেমেন্ট ব্যাজ (§4 — Uploaded Payment Logos Only) */}
          <section
            data-testid="store-profile-summary-payment-badges"
            className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">পেমেন্ট ব্যাজ</h3>
              <button
                type="button"
                onClick={handleStartEdit}
                className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
              >
                সম্পাদনা
              </button>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              {FOOTER_PAYMENT_METHODS_ORDER.map((method) => {
                const selected = isMethodSelectedInPaymentBadges(formData, method.id);
                const logoUrl = getUploadedPaymentLogoUrl(formData, method.id);
                return (
                  <div
                    key={method.id}
                    data-testid={`summary-payment-badge-${method.id}`}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          selected ? 'bg-[#0F766E]' : 'bg-slate-300'
                        }`}
                      />
                      <span className="font-bold text-slate-900 truncate">{method.labelBn}</span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {logoUrl ? (
                        <>
                          <span className="h-7 px-2 rounded border border-slate-200 bg-white inline-flex items-center justify-center">
                            <img
                              src={logoUrl}
                              alt={method.titleEn}
                              className="h-4 w-auto max-w-[64px] object-contain"
                            />
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                            আপলোড করা আছে
                          </span>
                        </>
                      ) : (
                        <span
                          data-testid={`payment-logo-missing-${method.id}`}
                          className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold"
                        >
                          লোগো বাকি
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <FooterPaymentMarks siteSettings={formData} compact />
          </section>

          {/* (৫) ফুটার পরিচিতি */}
          <section
            data-testid="store-profile-summary-footer"
            className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">ফুটার পরিচিতি</h3>
              <button
                type="button"
                onClick={handleStartEdit}
                className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
              >
                সম্পাদনা
              </button>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2 flex items-start justify-between gap-3">
                <span className="text-slate-500 font-semibold shrink-0">পরিচিতি লাইন</span>
                <span className="font-bold text-slate-900 text-right line-clamp-2">
                  {formData.footerAboutLine || '—'}
                </span>
              </div>
              <div className="py-2 flex items-start justify-between gap-3">
                <span className="text-slate-500 font-semibold shrink-0">আমাদের গল্প</span>
                <span className="font-bold text-slate-900 text-right line-clamp-2">
                  {formData.ourStory || '—'}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">কপিরাইট</span>
                <span className="font-bold text-slate-900 text-right truncate max-w-[220px]">
                  {formData.copyrightText || '—'}
                </span>
              </div>
              <div className="py-2 flex items-start justify-between gap-3">
                <span className="text-slate-500 font-semibold shrink-0">ফুটার নোট</span>
                <span className="font-bold text-slate-900 text-right line-clamp-2">
                  {formData.footerNote || '—'}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">ট্রেড লাইসেন্স</span>
                <span className="font-bold text-slate-900">
                  {formData.tradeLicenceNumber || '—'}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">QR কার্ড</span>
                <span className="font-bold text-slate-900">
                  {formData.showQrContactCard ? 'চালু' : 'বন্ধ'}
                </span>
              </div>
            </div>
          </section>

          {/* (৬) ইনভয়েস টেমপ্লেট */}
          <section
            data-testid="store-profile-summary-invoice-template"
            className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">ইনভয়েস টেমপ্লেট</h3>
              <button
                type="button"
                onClick={handleStartEdit}
                className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
              >
                সম্পাদনা
              </button>
            </div>

            <div className="flex items-center justify-between py-2 text-xs">
              <span className="text-slate-500 font-semibold">নির্বাচিত ডিজাইন</span>
              <span className="px-2.5 py-1 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/35 font-extrabold text-[#0F766E]">
                {templateLabelMap[activeTemplate]}
              </span>
            </div>
          </section>
        </div>
      ) : (
        /* =====================================================================
           VIEW 2: FOCUSED EDITOR (Placement Map Order: পরিচিতি, যোগাযোগ, সোশ্যাল লিংক, পেমেন্ট ব্যাজ, ফুটার পরিচিতি, ইনভয়েস টেমপ্লেট)
           ===================================================================== */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* (১) পরিচিতি Editor (§3 — Logo Editor That Shows What Exists) */}
          <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3.5">
            <h3 className="text-sm font-extrabold text-slate-900">পরিচিতি</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  নাম (বাংলা)
                </label>
                <input
                  type="text"
                  data-testid="input-site-name-bn"
                  value={formData.siteNameBn ?? 'কেনাক্স বিডি'}
                  onChange={(e) => updateField('siteNameBn', e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  নাম (English)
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
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">ট্যাগলাইন</label>
              <input
                type="text"
                data-testid="input-tagline"
                value={formData.tagline || ''}
                onChange={(e) => updateField('tagline', e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
              />
            </div>

            {/* লোগো (§3: Preview + আপলোড করা আছে + পরিবর্তন করুন — no empty URL box) */}
            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-xs font-bold text-slate-700">লোগো</span>
                <span
                  data-testid="primary-logo-uploaded-state"
                  className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold"
                >
                  আপলোড করা আছে
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white">
                  <KenaXLogo
                    size="xs"
                    theme="light"
                    customLogoUrl={formData.customLogo}
                    siteName={formData.siteNameEn || formData.siteName}
                  />
                </div>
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
                  className="h-9 px-3 rounded-xl border border-[#0F766E]/30 bg-[#0F766E]/5 hover:bg-[#0F766E]/10 text-[#0F766E] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>পরিবর্তন করুন</span>
                </button>
                {formData.customLogo && (
                  <button
                    type="button"
                    onClick={() => updateField('customLogo', '')}
                    className="h-9 w-9 rounded-xl border border-slate-200 text-red-600 flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="লোগো মুছুন"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* dark লোগো (§3: Preview + আপলোড করা আছে + পরিবর্তন করুন — no empty URL box) */}
            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-xs font-bold text-slate-700">dark লোগো</span>
                <span
                  data-testid="dark-logo-uploaded-state"
                  className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold"
                >
                  আপলোড করা আছে
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-900">
                  <KenaXLogo
                    size="xs"
                    theme="dark"
                    customLogoUrl={formData.customLogo}
                    customDarkLogoUrl={formData.customDarkLogo}
                    siteName={formData.siteNameEn || formData.siteName}
                  />
                </div>
                <input
                  ref={darkLogoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleDirectImageUpload(e, 'customDarkLogo', 512, true)}
                  className="hidden"
                />
                <button
                  type="button"
                  data-testid="upload-dark-logo-btn"
                  onClick={() => darkLogoInputRef.current?.click()}
                  className="h-9 px-3 rounded-xl border border-[#0F766E]/30 bg-[#0F766E]/5 hover:bg-[#0F766E]/10 text-[#0F766E] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>পরিবর্তন করুন</span>
                </button>
                {formData.customDarkLogo && (
                  <button
                    type="button"
                    onClick={() => updateField('customDarkLogo', '')}
                    className="h-9 w-9 rounded-xl border border-slate-200 text-red-600 flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="dark লোগো মুছুন"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* favicon (§3: Preview + আপলোড করা আছে + পরিবর্তন করুন — no empty URL box) */}
            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-xs font-bold text-slate-700">favicon</span>
                <span
                  data-testid="favicon-uploaded-state"
                  className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold"
                >
                  আপলোড করা আছে
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {formData.faviconUrl || autoFaviconPreview ? (
                  <img
                    src={formData.faviconUrl || autoFaviconPreview}
                    alt="favicon"
                    className="w-7 h-7 rounded-lg object-contain border border-slate-200 bg-white p-0.5"
                  />
                ) : (
                  <div className="px-2 py-1 rounded-lg border border-slate-200 bg-white">
                    <KenaXLogo
                      size="xs"
                      variant="emblem"
                      theme="light"
                      customLogoUrl={formData.customLogo}
                    />
                  </div>
                )}
                <input
                  ref={faviconInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleDirectImageUpload(e, 'faviconUrl', 64, true)}
                  className="hidden"
                />
                <button
                  type="button"
                  data-testid="upload-favicon-btn"
                  onClick={() => faviconInputRef.current?.click()}
                  className="h-9 px-3 rounded-xl border border-[#0F766E]/30 bg-[#0F766E]/5 hover:bg-[#0F766E]/10 text-[#0F766E] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>পরিবর্তন করুন</span>
                </button>
                {formData.faviconUrl && (
                  <button
                    type="button"
                    onClick={() => updateField('faviconUrl', '')}
                    className="h-9 w-9 rounded-xl border border-slate-200 text-red-600 flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="favicon মুছুন"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* (২) যোগাযোগ Editor */}
          <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3.5">
            <h3 className="text-sm font-extrabold text-slate-900">যোগাযোগ</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ফোন</label>
                <input
                  type="tel"
                  data-testid="input-primary-phone"
                  value={formData.phone || ''}
                  onChange={(e) => updateField('phone', e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">বিকল্প ফোন</label>
                <input
                  type="tel"
                  value={formData.secondaryPhone || ''}
                  onChange={(e) => updateField('secondaryPhone', e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                  <WhatsAppBrandIcon className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </label>
                <input
                  type="tel"
                  data-testid="input-whatsapp-number"
                  value={formData.whatsappNumber || ''}
                  onChange={(e) => updateField('whatsappNumber', e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ইমেইল</label>
                <input
                  type="email"
                  data-testid="input-primary-email"
                  value={formData.email || ''}
                  onChange={(e) => updateField('email', e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">ঠিকানা</label>
              <input
                type="text"
                data-testid="input-store-address"
                value={formData.address || ''}
                onChange={(e) => updateField('address', e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                <MessengerBrandIcon className="w-3.5 h-3.5" />
                <span>Messenger</span>
              </label>
              <input
                type="text"
                data-testid="input-messenger-link"
                value={formData.messengerLink || ''}
                onChange={(e) => updateField('messengerLink', e.target.value)}
                onBlur={() => handleSocialBlur('messenger', 'messengerLink')}
                placeholder="m.me/kenaxbd"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>
          </section>

          {/* (৩) সোশ্যাল লিংক Editor */}
          <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">সোশ্যাল লিংক</h3>

            {socialItems.map((soc) => (
              <div key={soc.key}>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                  {soc.icon}
                  <span>{soc.label}</span>
                </label>
                <input
                  type="text"
                  data-testid={`input-${soc.key}-url`}
                  value={(formData[soc.field] as string) || ''}
                  onChange={(e) => updateField(soc.field, e.target.value)}
                  onBlur={() => handleSocialBlur(soc.key, soc.field)}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            ))}
          </section>

          {/* (৪) পেমেন্ট ব্যাজ Editor (§4 — One upload slot per method + footer badge selection) */}
          <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">পেমেন্ট ব্যাজ</h3>

            <div className="divide-y divide-slate-100">
              {FOOTER_PAYMENT_METHODS_ORDER.map((method) => {
                const selected = isMethodSelectedInPaymentBadges(formData, method.id);
                const logoUrl = getUploadedPaymentLogoUrl(formData, method.id);
                return (
                  <div
                    key={method.id}
                    data-testid={`edit-payment-badge-row-${method.id}`}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2.5"
                  >
                    {/* Method Selection Toggle + Label */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={selected}
                        data-testid={`toggle-payment-badge-${method.id}`}
                        onClick={() => togglePaymentMethodSelection(method.id)}
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                          selected ? 'bg-[#0F766E]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white transition ${
                            selected ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                      <span className="text-xs font-bold text-slate-900">{method.labelBn}</span>
                    </div>

                    {/* Logo Upload Slot + Status Chip */}
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        ref={(el) => {
                          paymentLogoInputRefs.current[method.id] = el;
                        }}
                        type="file"
                        accept="image/*"
                        onChange={(e) => handlePaymentLogoUpload(e, method.id)}
                        className="hidden"
                      />

                      {logoUrl ? (
                        <>
                          <span className="h-8 px-2 rounded-lg border border-slate-200 bg-white inline-flex items-center justify-center">
                            <img
                              src={logoUrl}
                              alt={method.titleEn}
                              className="h-5 w-auto max-w-[72px] object-contain"
                            />
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                            আপলোড করা আছে
                          </span>
                          <button
                            type="button"
                            data-testid={`change-payment-logo-${method.id}`}
                            onClick={() => paymentLogoInputRefs.current[method.id]?.click()}
                            className="h-8 px-2.5 rounded-xl border border-[#0F766E]/30 bg-[#0F766E]/5 hover:bg-[#0F766E]/10 text-[#0F766E] text-xs font-bold cursor-pointer"
                          >
                            পরিবর্তন করুন
                          </button>
                          <button
                            type="button"
                            data-testid={`remove-payment-logo-${method.id}`}
                            onClick={() => handleRemovePaymentLogo(method.id)}
                            className="h-8 w-8 rounded-xl border border-slate-200 text-red-600 flex items-center justify-center cursor-pointer"
                            aria-label={`${method.labelBn} লোগো মুছুন`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <span
                            data-testid={`payment-logo-missing-${method.id}`}
                            className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold"
                          >
                            লোগো বাকি
                          </span>
                          <button
                            type="button"
                            data-testid={`upload-payment-logo-${method.id}`}
                            onClick={() => paymentLogoInputRefs.current[method.id]?.click()}
                            className="h-8 px-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Upload className="w-3 h-3" />
                            <span>লোগো আপলোড</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <FooterPaymentMarks siteSettings={formData} compact />
          </section>

          {/* (৫) ফুটার পরিচিতি Editor */}
          <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3.5">
            <h3 className="text-sm font-extrabold text-slate-900">ফুটার পরিচিতি</h3>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">পরিচিতি লাইন</label>
              <textarea
                rows={2}
                data-testid="input-footer-about"
                value={formData.footerAboutLine || ''}
                onChange={(e) => updateField('footerAboutLine', e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                আমাদের গল্প (About Us পেজের জন্য)
              </label>
              <textarea
                rows={3}
                data-testid="input-our-story"
                value={formData.ourStory || ''}
                onChange={(e) => updateField('ourStory', e.target.value)}
                placeholder="দোকানের গল্প লিখুন..."
                className="w-full p-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  কপিরাইট লেখা
                </label>
                <input
                  type="text"
                  data-testid="input-copyright-text"
                  value={formData.copyrightText || ''}
                  onChange={(e) => updateField('copyrightText', e.target.value)}
                  placeholder="© ২০২৬ কেনাক্স বিডি"
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ট্রেড লাইসেন্স
                </label>
                <input
                  type="text"
                  value={formData.tradeLicenceNumber || ''}
                  onChange={(e) => updateField('tradeLicenceNumber', e.target.value)}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">ফুটার নোট</label>
              <input
                type="text"
                data-testid="input-footer-note"
                value={formData.footerNote || ''}
                onChange={(e) => updateField('footerNote', e.target.value)}
                placeholder="ঐচ্ছিক ফুটার নোট"
                className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-bold text-slate-700">QR যোগাযোগ কার্ড</span>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(formData.showQrContactCard)}
                onClick={() => updateField('showQrContactCard', !formData.showQrContactCard)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  formData.showQrContactCard ? 'bg-[#0F766E]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white transition ${
                    formData.showQrContactCard ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </section>

          {/* (৬) ইনভয়েস টেমপ্লেট Editor */}
          <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">ইনভয়েস টেমপ্লেট</h3>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'classic' as const, label: 'ক্লাসিক' },
                  { id: 'brand' as const, label: 'ব্র্যান্ড' },
                  { id: 'minimal' as const, label: 'মিনিমাল' },
                ] as const
              ).map((tpl) => {
                const selected = activeTemplate === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    data-testid={`print-template-card-${tpl.id}`}
                    onClick={() => updateField('printTemplate', tpl.id)}
                    className={`py-2.5 px-3 rounded-xl border-2 text-xs font-bold cursor-pointer ${
                      selected
                        ? 'border-[#0F766E] bg-[#FFF9EC] text-[#0F766E]'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {tpl.label}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* §2 Sticky Action Bar — appears ONLY while editing and has two buttons: "সংরক্ষণ করুন" and "বাতিল" */}
      {isEditing && (
        <div
          data-testid="store-profile-sticky-save-bar"
          className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-4 sm:px-8 py-3 shadow-lg"
        >
          <div className="max-w-7xl mx-auto flex items-center justify-end gap-2.5">
            <button
              type="button"
              data-testid="discard-store-profile-btn"
              onClick={handleCancelEdit}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
            >
              বাতিল
            </button>
            <button
              type="button"
              data-testid="save-store-profile-btn"
              disabled={isSaving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>সংরক্ষণ করুন</span>
            </button>
          </div>
        </div>
      )}

      {/* Square-Crop Modal for Primary Logo */}
      {cropCandidateUrl && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">লোগো ক্রপ</h3>
              <button
                type="button"
                onClick={() => setCropCandidateUrl(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mx-auto w-44 h-44 rounded-xl border-2 border-dashed border-[#0F766E] bg-slate-100 overflow-hidden flex items-center justify-center">
              <img
                src={cropCandidateUrl}
                alt="Crop preview"
                style={{
                  transform: `scale(${cropZoom}) translate(${cropOffsetX}%, ${cropOffsetY}%)`,
                }}
                className="max-w-full max-h-full object-contain transition-transform"
              />
            </div>
            <div>
              <label className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1">
                <span>জুম</span>
                <span>{Math.round(cropZoom * 100)}%</span>
              </label>
              <input
                type="range"
                min={1}
                max={2.4}
                step={0.05}
                value={cropZoom}
                onChange={(e) => setCropZoom(parseFloat(e.target.value))}
                className="w-full accent-[#0F766E]"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCropCandidateUrl(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isProcessingLogo}
                onClick={handleApplyLogoCrop}
                className="px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
              >
                প্রয়োগ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
