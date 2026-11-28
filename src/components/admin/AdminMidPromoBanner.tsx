import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Crosshair,
  Edit3,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Link2,
  Monitor,
  Plus,
  Save,
  Smartphone,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CategoryItem,
  Coupon,
  FlashSaleBannerSettings,
  MidPromoDestinationType,
  MidPromoDeviceTarget,
  MidPromoLayoutType,
  MidPromoTextAlign,
  MidPromoTextPosition,
  Product,
} from '../../types';
import {
  resolveOriginalImageMedia,
  saveOriginalImageMedia,
  saveSettingsToDB,
} from '../../lib/firebase';
import { INITIAL_COUPONS } from '../../data/initialSettings';
import { classifyCouponStatus, resolveCouponDiscount } from '../../utils/couponUtils';
import { isProductPublished } from '../../utils/storefrontHelpers';
import {
  MID_PROMO_LAYOUT_OPTIONS,
  MID_PROMO_TEXT_POSITIONS,
  TEXT_ONLY_BG_PRESETS,
  checkBannerImageAspectRatio,
  checkCategoryEmptyWarning,
  checkDiscountTagHonesty,
  compressMidPromoImageFile,
  evaluateMidPromoStatus,
  formatBytesAsKbBn,
  normalizeMidPromoBanner,
  resolveActiveBannerCoupon,
  resolveMobileOverlayPlacement,
  resolveTextOnlyColors,
  toBanglaDigits,
} from '../../utils/midPromoBannerEngine';
import { MidPromoBannerView } from '../MidPromoBannerView';

interface AdminMidPromoBannerProps {
  bannerSettings?: FlashSaleBannerSettings;
  categories?: CategoryItem[];
  products?: Product[];
  coupons?: Coupon[];
  onSaveBanner: (updated: FlashSaleBannerSettings) => Promise<void> | void;
}

function formatSavedTimeBn(date: Date): string {
  const h = date.getHours();
  const m = String(date.getMinutes()).padStart(2, '0');
  const period = h >= 12 ? 'অপরাহ্ণ' : 'পূর্বাহ্ণ';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${toBanglaDigits(h12)}:${toBanglaDigits(m)} ${period}`;
}

function toDatetimeLocalValue(iso?: string): string {
  if (!iso || !iso.trim()) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso.trim())) {
    return iso.trim().slice(0, 16);
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const AdminMidPromoBanner: React.FC<AdminMidPromoBannerProps> = ({
  bannerSettings,
  categories = [],
  products = [],
  coupons: propCoupons,
  onSaveBanner,
}) => {
  const [draft, setDraft] = useState(() => normalizeMidPromoBanner(bannerSettings));
  const lastSyncedRef = useRef<string>(JSON.stringify(normalizeMidPromoBanner(bannerSettings)));
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveErrorBn, setSaveErrorBn] = useState<string | null>(null);
  const [lastSavedLabelBn, setLastSavedLabelBn] = useState<string | null>(() => {
    if (bannerSettings?.updatedAt) {
      const d = new Date(bannerSettings.updatedAt);
      if (!Number.isNaN(d.getTime())) return formatSavedTimeBn(d);
    }
    return null;
  });
  const [justSaved, setJustSaved] = useState(false);
  const [isEditorOpen, setIsEditorOpen] = useState(false);

  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Upload & media picker states
  const [isUploadingDesktop, setIsUploadingDesktop] = useState(false);
  const [isUploadingMobile, setIsUploadingMobile] = useState(false);
  const [desktopCompressionNoteBn, setDesktopCompressionNoteBn] = useState<string | null>(null);
  const [mobileCompressionNoteBn, setMobileCompressionNoteBn] = useState<string | null>(null);
  const [desktopRatioWarningBn, setDesktopRatioWarningBn] = useState<string | null>(null);
  const [mobileRatioWarningBn, setMobileRatioWarningBn] = useState<string | null>(null);
  const [suggestedOverlayHint, setSuggestedOverlayHint] = useState<number | null>(null);
  const hasManuallyAdjustedOverlayRef = useRef<boolean>(false);
  const [resolvedFocalImg, setResolvedFocalImg] = useState<string>(() =>
    normalizeMidPromoBanner(bannerSettings).image
  );

  const [mediaPickerTarget, setMediaPickerTarget] = useState<'desktop' | 'mobile' | null>(null);
  const [mediaSearch, setMediaSearch] = useState('');

  // Resolve media:// references for the focal point picker preview
  useEffect(() => {
    let active = true;
    const raw = (draft.image || '').trim();
    if (!raw) {
      setResolvedFocalImg('');
      return;
    }
    if (raw.startsWith('media://')) {
      resolveOriginalImageMedia(raw)
        .then((url) => {
          if (active) setResolvedFocalImg(url || '');
        })
        .catch(() => {
          if (active) setResolvedFocalImg('');
        });
    } else {
      setResolvedFocalImg(raw);
    }
    return () => {
      active = false;
    };
  }, [draft.image]);

  // Sync from Firestore updates ONLY when user does not have unsaved local edits
  useEffect(() => {
    const incoming = normalizeMidPromoBanner(bannerSettings);
    const serialized = JSON.stringify(incoming);
    if (!hasUnsavedChanges && serialized !== lastSyncedRef.current) {
      setDraft(incoming);
      lastSyncedRef.current = serialized;
      if (incoming.updatedAt) {
        const d = new Date(incoming.updatedAt);
        if (!Number.isNaN(d.getTime())) setLastSavedLabelBn(formatSavedTimeBn(d));
      }
    }
  }, [bannerSettings, hasUnsavedChanges]);

  // Keep status chip live for scheduled/expired transitions
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  // Escape key closes media picker first, then closes editor
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (mediaPickerTarget) {
        setMediaPickerTarget(null);
      } else if (isEditorOpen) {
        setIsEditorOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mediaPickerTarget, isEditorOpen]);

  // Resolve real coupons list (from AdminPortal prop, localStorage, or INITIAL_COUPONS)
  const storeCoupons = useMemo<Coupon[]>(() => {
    if (Array.isArray(propCoupons) && propCoupons.length > 0) return propCoupons;
    if (typeof window !== 'undefined') {
      try {
        const saved = window.localStorage.getItem('kenax_coupons');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {
        // ignore
      }
    }
    return INITIAL_COUPONS;
  }, [propCoupons]);

  const activeCoupons = useMemo(() => {
    const now = new Date(nowMs);
    return storeCoupons.filter((c) => {
      const { status } = classifyCouponStatus(c, now);
      return status === 'active' || status === 'expiring_soon';
    });
  }, [storeCoupons, nowMs]);

  const publishedProducts = useMemo(
    () => products.filter((p) => isProductPublished(p)),
    [products]
  );

  // Store media candidates from products for the "স্টোর থেকে বাছুন" picker
  const storeMediaItems = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ url: string; label: string }> = [];
    for (const p of products) {
      const imgs = [p.image, ...(Array.isArray(p.images) ? p.images : [])].filter(
        (u): u is string => typeof u === 'string' && u.trim().length > 0
      );
      for (const url of imgs) {
        if (seen.has(url)) continue;
        seen.add(url);
        list.push({ url, label: p.name || p.category || 'পণ্য' });
      }
    }
    if (!mediaSearch.trim()) return list.slice(0, 48);
    const q = mediaSearch.trim().toLowerCase();
    return list.filter((i) => i.label.toLowerCase().includes(q)).slice(0, 48);
  }, [products, mediaSearch]);

  const updateDraft = (patch: Partial<typeof draft>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      // Keep legacy discount & discountTag synchronized
      if ('discountTag' in patch) {
        next.discount = patch.discountTag ?? '';
      }
      if ('destinationValue' in patch || 'destinationType' in patch) {
        next.buttonLink =
          next.destinationType === 'none'
            ? ''
            : next.destinationType === 'home'
            ? 'home'
            : next.destinationType === 'shop'
            ? 'shop'
            : next.destinationType === 'category'
            ? `category:${next.destinationValue}`
            : next.destinationType === 'product'
            ? `product:${next.destinationValue}`
            : next.destinationValue;
      }
      return next;
    });
    setHasUnsavedChanges(true);
    setJustSaved(false);
    setSaveErrorBn(null);
  };

  // Real-time evaluations
  const statusInfo = useMemo(() => evaluateMidPromoStatus(draft, nowMs), [draft, nowMs]);
  const discountHonesty = useMemo(
    () =>
      checkDiscountTagHonesty(
        draft.discountTag,
        draft.destinationType,
        draft.destinationValue,
        publishedProducts
      ),
    [draft.discountTag, draft.destinationType, draft.destinationValue, publishedProducts]
  );
  const emptyCategoryCheck = useMemo(
    () =>
      checkCategoryEmptyWarning(
        draft.destinationType,
        draft.destinationValue,
        publishedProducts
      ),
    [draft.destinationType, draft.destinationValue, publishedProducts]
  );
  const selectedCouponCheck = useMemo(
    () => resolveActiveBannerCoupon(draft.couponCode, storeCoupons, new Date(nowMs)),
    [draft.couponCode, storeCoupons, nowMs]
  );
  const textOnlyColorCheck = useMemo(
    () =>
      resolveTextOnlyColors(
        draft.bgPreset,
        draft.customBgColor,
        draft.textColorPreset
      ),
    [draft.bgPreset, draft.customBgColor, draft.textColorPreset]
  );
  const mobileOverlayFallback = useMemo(
    () => resolveMobileOverlayPlacement(draft.textPosition, draft.focalPoint),
    [draft.textPosition, draft.focalPoint]
  );

  // Schedule validity check (end before start)
  const scheduleOrderWarningBn = useMemo(() => {
    if (!draft.scheduleStartAt || !draft.scheduleEndAt) return null;
    const s = new Date(draft.scheduleStartAt).getTime();
    const e = new Date(draft.scheduleEndAt).getTime();
    if (Number.isFinite(s) && Number.isFinite(e) && e <= s) {
      return 'শেষের সময় শুরুর সময়ের পরে হতে হবে';
    }
    return null;
  }, [draft.scheduleStartAt, draft.scheduleEndAt]);

  const handleImageFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'desktop' | 'mobile'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setSaveErrorBn('শুধুমাত্র ছবির ফাইল (JPG, PNG, WebP) আপলোড করুন।');
      return;
    }

    if (target === 'desktop') setIsUploadingDesktop(true);
    else setIsUploadingMobile(true);

    try {
      const result = await compressMidPromoImageFile(
        file,
        target,
        target === 'desktop' ? 1600 : 900,
        0.82
      );

      // Persist large compressed images through Firebase media store if available so settings doc stays light
      let finalImageRef = result.dataUrl;
      try {
        const mediaId = `mid_promo_${target}_${Date.now()}`;
        const savedRef = await saveOriginalImageMedia(mediaId, result.dataUrl);
        if (savedRef) {
          finalImageRef = savedRef;
        }
      } catch {
        // Fallback cleanly to compressed dataUrl
      }

      const compSummary = `${formatBytesAsKbBn(result.originalBytes)} → ${formatBytesAsKbBn(result.compressedBytes)} (${toBanglaDigits(result.width)}×${toBanglaDigits(result.height)})`;

      if (target === 'desktop') {
        updateDraft({
          image: finalImageRef,
          ...(!hasManuallyAdjustedOverlayRef.current
            ? { overlayOpacity: result.suggestedOverlay }
            : {}),
        });
        setDesktopCompressionNoteBn(compSummary);
        setDesktopRatioWarningBn(result.ratioWarningBn);
        setSuggestedOverlayHint(result.suggestedOverlay);
      } else {
        updateDraft({ mobileImage: finalImageRef });
        setMobileCompressionNoteBn(compSummary);
        setMobileRatioWarningBn(result.ratioWarningBn);
      }
    } catch {
      setSaveErrorBn('ছবি প্রক্রিয়া করতে সমস্যা হয়েছে — আবার চেষ্টা করুন।');
    } finally {
      if (target === 'desktop') setIsUploadingDesktop(false);
      else setIsUploadingMobile(false);
    }
  };

  // Probe dimensions when a URL is pasted/picked for aspect ratio feedback
  const probeUrlAspect = (url: string, target: 'desktop' | 'mobile') => {
    if (!url.trim() || url.startsWith('media://') || typeof window === 'undefined') {
      if (target === 'desktop') setDesktopRatioWarningBn(null);
      else setMobileRatioWarningBn(null);
      return;
    }
    const img = new window.Image();
    img.onload = () => {
      const check = checkBannerImageAspectRatio(img.naturalWidth, img.naturalHeight, target);
      if (target === 'desktop') setDesktopRatioWarningBn(check.warningBn);
      else setMobileRatioWarningBn(check.warningBn);
    };
    img.src = url;
  };

  const handleFocalPointTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
    const y = Math.max(0, Math.min(100, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
    updateDraft({ focalPoint: { x, y } });
  };

  const handleDestinationTypeChange = (nextType: MidPromoDestinationType) => {
    if (nextType === 'home') {
      updateDraft({ destinationType: 'home', destinationValue: 'home', destinationLabel: 'হোম' });
    } else if (nextType === 'shop') {
      updateDraft({ destinationType: 'shop', destinationValue: 'shop', destinationLabel: 'শপ' });
    } else if (nextType === 'none') {
      updateDraft({ destinationType: 'none', destinationValue: '', destinationLabel: '' });
    } else if (nextType === 'category') {
      const firstCat = categories[0]?.name || '';
      updateDraft({
        destinationType: 'category',
        destinationValue: firstCat,
        destinationLabel: firstCat,
      });
    } else if (nextType === 'product') {
      const firstProd = publishedProducts[0];
      updateDraft({
        destinationType: 'product',
        destinationValue: firstProd?.id || '',
        destinationLabel: firstProd?.name || '',
      });
    } else {
      updateDraft({ destinationType: 'custom', destinationValue: '', destinationLabel: '' });
    }
  };

  const handleSave = async () => {
    if (scheduleOrderWarningBn) {
      setSaveErrorBn(scheduleOrderWarningBn);
      return;
    }
    setIsSaving(true);
    setSaveErrorBn(null);

    const payload: FlashSaleBannerSettings = {
      ...draft,
      discount: draft.discountTag,
      discountTag: draft.discountTag,
      updatedAt: new Date().toISOString(),
    };

    try {
      await saveSettingsToDB({ flashSaleBanner: payload });
      await Promise.resolve(onSaveBanner(payload));
      lastSyncedRef.current = JSON.stringify(normalizeMidPromoBanner(payload));
      setHasUnsavedChanges(false);
      setJustSaved(true);
      setLastSavedLabelBn(formatSavedTimeBn(new Date()));
      setIsEditorOpen(false);
    } catch (err) {
      console.error('[MidPromoBanner Save Error]:', err);
      setSaveErrorBn('সেভ করা যায়নি — ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন। আপনার লেখা নিরাপদ আছে।');
    } finally {
      setIsSaving(false);
    }
  };

  const showImageSection =
    draft.layout === 'text_over_image' ||
    draft.layout === 'image_beside' ||
    draft.layout === 'image_only';
  const showTextAndOfferSections = draft.layout !== 'image_only';

  const statusChipStyles: Record<typeof statusInfo.status, string> = {
    active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    scheduled: 'bg-amber-50 text-amber-800 border-amber-200',
    expired: 'bg-rose-50 text-rose-800 border-rose-200',
    off: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  return (
    <div id="admin-mid-promo-banner" className="space-y-4">
      {/* 1. TOP STATE ROW */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Master চালু / বন্ধ Switch */}
          <button
            type="button"
            role="switch"
            aria-checked={draft.enabled}
            data-testid="mid-promo-master-switch"
            onClick={() => updateDraft({ enabled: !draft.enabled })}
            className="inline-flex items-center gap-2.5 min-h-[44px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <span
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                draft.enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  draft.enabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </span>
            <span className="text-xs font-bold text-slate-900">
              {draft.enabled ? 'চালু' : 'বন্ধ'}
            </span>
          </button>

          {/* Truthful Status Chip */}
          <span
            data-testid="mid-promo-status-chip"
            className={`inline-flex items-center px-3 py-1.5 rounded-xl border text-xs font-bold ${statusChipStyles[statusInfo.status]}`}
          >
            {statusInfo.labelBn}
          </span>

          {/* Save State Text */}
          <span
            data-testid="mid-promo-save-state"
            className={`text-xs font-semibold ${
              hasUnsavedChanges ? 'text-amber-700' : 'text-slate-500'
            }`}
          >
            {hasUnsavedChanges
              ? 'অসেভ করা পরিবর্তন আছে'
              : lastSavedLabelBn
              ? `সেভ হয়েছে · ${lastSavedLabelBn}`
              : 'সেভ করা আছে'}
          </span>
        </div>

        {/* Save & View Storefront Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {justSaved && !hasUnsavedChanges && (
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="mid-promo-view-storefront"
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-[#0F766E] bg-[#FFF9EC] text-[#0F766E] hover:bg-teal-50 text-xs font-bold transition-colors whitespace-nowrap"
            >
              <span>স্টোরফ্রন্টে দেখুন</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          <button
            type="button"
            data-testid="mid-promo-save-button"
            disabled={isSaving}
            onClick={handleSave}
            className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
              hasUnsavedChanges
                ? 'bg-[#0F766E] hover:bg-[#0B5D56] text-white shadow-xs'
                : 'bg-slate-900 hover:bg-slate-800 text-white'
            }`}
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
          </button>
        </div>
      </div>

      {/* Honest Error Feedback (never silent fake success) */}
      {saveErrorBn && (
        <div
          role="alert"
          data-testid="mid-promo-save-error"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{saveErrorBn}</span>
        </div>
      )}

      {/* CLEAN BANNER SUMMARY ROW (default closed view — editor opens ONLY on explicit Edit/Add click) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
        <div
          data-testid="mid-promo-summary-row"
          className="rounded-xl border border-slate-200 bg-white p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {draft.layout !== 'text_only' && (resolvedFocalImg || draft.image) ? (
              <img
                src={resolvedFocalImg || draft.image}
                alt={draft.title.trim() || 'মিড প্রোমো ব্যানার'}
                referrerPolicy="no-referrer"
                className="w-16 h-12 rounded-lg object-cover border border-slate-200 bg-slate-100 shrink-0"
              />
            ) : (
              <div
                className="w-16 h-12 rounded-lg border border-slate-200 flex items-center justify-center shrink-0"
                style={{ backgroundColor: textOnlyColorCheck.bgHex || '#0E6B5C' }}
              >
                <Tag className="w-4 h-4 text-[#F2A007]" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                {draft.title.trim() || 'মিড প্রোমো ব্যানার'}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-[10px] font-bold text-slate-600">
                  {MID_PROMO_LAYOUT_OPTIONS.find((opt) => opt.id === draft.layout)?.labelBn || 'পাশে ছবি'}
                </span>
                {draft.discountTag.trim() && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#F2A007]/40 bg-[#FFF9EC] text-[10px] font-bold text-slate-800">
                    {draft.discountTag}
                  </span>
                )}
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${statusChipStyles[statusInfo.status]}`}
                >
                  {statusInfo.labelBn}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              data-testid="mid-promo-edit-button"
              onClick={() => setIsEditorOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              {!draft.title.trim() && !draft.image.trim() ? (
                <>
                  <Plus className="w-4 h-4" />
                  <span>নতুন ব্যানার</span>
                </>
              ) : (
                <>
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>সম্পাদনা</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* RESPONSIVE MID PROMO EDITOR MODAL/SHEET — ONLY opens on explicit Edit / Add click */}
      {isEditorOpen && (
        <div
          data-testid="mid-promo-editor-panel"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/60 backdrop-blur-xs md:p-5"
          onClick={() => setIsEditorOpen(false)}
        >
          <div
            className="w-full md:max-w-6xl bg-[#F8FAFC] rounded-t-2xl md:rounded-2xl border border-slate-200 shadow-2xl h-[92vh] md:max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {draft.title.trim() || 'মিড প্রোমো ব্যানার সম্পাদনা'}
                </h3>
                <span
                  className={`hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-bold shrink-0 ${statusChipStyles[statusInfo.status]}`}
                >
                  {statusInfo.labelBn}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="mid-promo-editor-save"
                  disabled={isSaving}
                  onClick={handleSave}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
                </button>
                <button
                  type="button"
                  data-testid="mid-promo-editor-close"
                  onClick={() => setIsEditorOpen(false)}
                  aria-label="বন্ধ করুন"
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              {saveErrorBn && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{saveErrorBn}</span>
                </div>
              )}

              {/* MAIN TWO-COLUMN GRID: Editor Left, Live Preview Right (stacks below on mobile) */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                {/* LEFT COLUMN: SINGLE CLEAN EDITOR FORM */}
                <div className="xl:col-span-7 space-y-4">
                  {/* 2. ধরন (Layout Selector + Layout-Specific Controls) */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Layers className="w-4 h-4 text-[#0F766E]" />
              <span>ধরন</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {MID_PROMO_LAYOUT_OPTIONS.map((opt) => {
                const active = draft.layout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`layout-option-${opt.id}`}
                    onClick={() => updateDraft({ layout: opt.id as MidPromoLayoutType })}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                    }`}
                  >
                    {opt.labelBn}
                  </button>
                );
              })}
            </div>

            {/* Layout (ক): ছবির উপর লেখা — Overlay slider + 3x3 placement pad + Alignment */}
            {draft.layout === 'text_over_image' && (
              <div className="pt-3 border-t border-slate-100 space-y-4">
                {/* Overlay Darkness Slider */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="mid-promo-overlay-slider"
                      className="text-xs font-bold text-slate-700"
                    >
                      ওভারলে অন্ধকার ({toBanglaDigits(draft.overlayOpacity)}%)
                    </label>
                    {suggestedOverlayHint !== null &&
                      suggestedOverlayHint !== draft.overlayOpacity && (
                        <button
                          type="button"
                          onClick={() => updateDraft({ overlayOpacity: suggestedOverlayHint })}
                          className="text-[11px] font-bold text-[#0F766E] hover:underline cursor-pointer"
                        >
                          প্রস্তাবিত {toBanglaDigits(suggestedOverlayHint)}% বসান
                        </button>
                      )}
                  </div>
                  <input
                    id="mid-promo-overlay-slider"
                    data-testid="mid-promo-overlay-slider"
                    type="range"
                    min={0}
                    max={100}
                    value={draft.overlayOpacity}
                    onChange={(e) => {
                      hasManuallyAdjustedOverlayRef.current = true;
                      updateDraft({ overlayOpacity: Number(e.target.value) });
                    }}
                    className="w-full h-2.5 accent-[#0F766E] cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* 3x3 Placement Tap Pad */}
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-700">
                      লেখার অবস্থান
                    </label>
                    <div
                      data-testid="mid-promo-placement-pad"
                      className="grid grid-cols-3 gap-1.5 max-w-[230px]"
                    >
                      {MID_PROMO_TEXT_POSITIONS.map((pos) => {
                        const selected = draft.textPosition === pos.id;
                        return (
                          <button
                            key={pos.id}
                            type="button"
                            data-testid={`pos-${pos.id}`}
                            aria-label={pos.labelBn}
                            title={pos.labelBn}
                            onClick={() =>
                              updateDraft({ textPosition: pos.id as MidPromoTextPosition })
                            }
                            className={`min-h-[44px] rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[#0F766E] text-white border-[#0F766E]'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-[#0F766E]'
                            }`}
                          >
                            {pos.labelBn}
                          </button>
                        );
                      })}
                    </div>
                    {mobileOverlayFallback.fellBackToBottomCenter && (
                      <p className="text-[11px] font-semibold text-amber-700">
                        মোবাইলে ফোকাস বাঁচাতে নিচ-মাঝে দেখাবে
                      </p>
                    )}
                  </div>

                  {/* Separate Text Alignment */}
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-700">
                      লেখার অ্যালাইনমেন্ট
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'left', label: 'বাম' },
                          { id: 'center', label: 'মাঝ' },
                          { id: 'right', label: 'ডান' },
                        ] as Array<{ id: MidPromoTextAlign; label: string }>
                      ).map((al) => (
                        <button
                          key={al.id}
                          type="button"
                          onClick={() => updateDraft({ textAlign: al.id })}
                          className={`min-h-[44px] rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                            draft.textAlign === al.id
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                          }`}
                        >
                          {al.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Layout (খ): পাশে ছবি — Side & Panel Colour */}
            {draft.layout === 'image_beside' && (
              <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">ছবির দিক</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'image_left', label: 'বামে ছবি' },
                        { id: 'image_right', label: 'ডানে ছবি' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => updateDraft({ panelSide: s.id })}
                        className={`min-h-[44px] rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                          draft.panelSide === s.id
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">প্যানেলের রঙ</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'warm_ivory', label: 'ওয়ার্ম আইভরি', swatch: '#FFF9EC' },
                        { id: 'deep_teal', label: 'ডিপ টিল', swatch: '#0E6B5C' },
                      ] as const
                    ).map((th) => (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => updateDraft({ panelTheme: th.id })}
                        className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                          draft.panelTheme === th.id
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                          style={{ backgroundColor: th.swatch }}
                        />
                        <span>{th.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Layout (গ): শুধু লেখা — Background Preset, Text Colour, Contrast Warning */}
            {draft.layout === 'text_only' && (
              <div className="pt-3 border-t border-slate-100 space-y-4">
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">ব্যাকগ্রাউন্ড রঙ</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        { id: 'deep_teal', label: TEXT_ONLY_BG_PRESETS.deep_teal.labelBn, hex: TEXT_ONLY_BG_PRESETS.deep_teal.hex },
                        { id: 'marigold', label: TEXT_ONLY_BG_PRESETS.marigold.labelBn, hex: TEXT_ONLY_BG_PRESETS.marigold.hex },
                        { id: 'warm_ivory', label: TEXT_ONLY_BG_PRESETS.warm_ivory.labelBn, hex: TEXT_ONLY_BG_PRESETS.warm_ivory.hex },
                        { id: 'custom', label: 'কাস্টম', hex: draft.customBgColor },
                      ] as const
                    ).map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() =>
                          updateDraft({
                            bgPreset: bg.id,
                            ...(bg.id !== 'custom'
                              ? { textColorPreset: TEXT_ONLY_BG_PRESETS[bg.id].defaultTextColor }
                              : {}),
                          })
                        }
                        className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer ${
                          draft.bgPreset === bg.id
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                          style={{ backgroundColor: bg.hex }}
                        />
                        <span>{bg.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {draft.bgPreset === 'custom' && (
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700">কাস্টম রঙ কোড</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={draft.customBgColor}
                          onChange={(e) => updateDraft({ customBgColor: e.target.value })}
                          className="w-11 h-11 rounded-lg border border-slate-200 cursor-pointer shrink-0"
                        />
                        <input
                          type="text"
                          value={draft.customBgColor}
                          onChange={(e) => updateDraft({ customBgColor: e.target.value })}
                          placeholder="#0E6B5C"
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs font-mono text-slate-900"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700">লেখার রঙ</label>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'white', label: 'সাদা' },
                          { id: 'dark', label: 'গাঢ়' },
                        ] as const
                      ).map((tc) => (
                        <button
                          key={tc.id}
                          type="button"
                          onClick={() => updateDraft({ textColorPreset: tc.id })}
                          className={`min-h-[44px] rounded-xl border text-xs font-bold cursor-pointer ${
                            draft.textColorPreset === tc.id
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                          }`}
                        >
                          {tc.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700">লেখার অ্যালাইনমেন্ট</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'left', label: 'বাম' },
                          { id: 'center', label: 'মাঝ' },
                          { id: 'right', label: 'ডান' },
                        ] as Array<{ id: MidPromoTextAlign; label: string }>
                      ).map((al) => (
                        <button
                          key={al.id}
                          type="button"
                          onClick={() => updateDraft({ textAlign: al.id })}
                          className={`min-h-[44px] rounded-xl border text-xs font-bold cursor-pointer ${
                            draft.textAlign === al.id
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                          }`}
                        >
                          {al.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {textOnlyColorCheck.lowContrastWarningBn && (
                  <div
                    data-testid="mid-promo-contrast-warning"
                    className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>{textOnlyColorCheck.lowContrastWarningBn}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3. ছবি (Layouts ক / খ / ঘ) */}
          {showImageSection && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <ImageIcon className="w-4 h-4 text-[#0F766E]" />
                  <span>ছবি</span>
                </div>
                <span className="text-[11px] font-semibold text-slate-500">
                  ডেস্কটপ ১৬০০×৫০০
                </span>
              </div>

              {/* Desktop Image Controls */}
              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-700">ডেস্কটপের ছবি</label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploadingDesktop ? 'আপলোড হচ্ছে...' : 'আপলোড'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleImageFileUpload(e, 'desktop')}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setMediaSearch('');
                      setMediaPickerTarget('desktop');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>স্টোর থেকে বাছুন</span>
                  </button>

                  {draft.image && (
                    <button
                      type="button"
                      onClick={() => {
                        updateDraft({ image: '' });
                        setDesktopCompressionNoteBn(null);
                        setDesktopRatioWarningBn(null);
                      }}
                      className="inline-flex items-center gap-1 min-h-[44px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>মুছুন</span>
                    </button>
                  )}
                </div>

                <input
                  type="url"
                  value={draft.image}
                  onChange={(e) => {
                    updateDraft({ image: e.target.value });
                    probeUrlAspect(e.target.value, 'desktop');
                  }}
                  placeholder="https://... ছবির লিংক বসান"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />

                {desktopCompressionNoteBn && (
                  <p className="text-[11px] font-semibold text-emerald-700">
                    অপ্টিমাইজ হয়েছে: {desktopCompressionNoteBn}
                  </p>
                )}

                {desktopRatioWarningBn && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>{desktopRatioWarningBn}</span>
                  </div>
                )}
              </div>

              {/* Focal Point Tap Selector */}
              {draft.image && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                      <Crosshair className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>ছবির ফোকাস</span>
                    </label>
                    <span className="text-[11px] font-mono text-slate-500">
                      {toBanglaDigits(draft.focalPoint.x)}% · {toBanglaDigits(draft.focalPoint.y)}%
                    </span>
                  </div>
                  <div
                    data-testid="mid-promo-focal-picker"
                    onClick={handleFocalPointTap}
                    className="relative w-full h-36 sm:h-40 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 cursor-crosshair select-none"
                  >
                    <img
                      src={resolvedFocalImg || draft.image}
                      alt="ফোকাস"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover pointer-events-none"
                    />
                    <div
                      className="absolute w-7 h-7 -ml-3.5 -mt-3.5 rounded-full border-2 border-white bg-[#F2A007]/90 shadow-md flex items-center justify-center pointer-events-none"
                      style={{
                        left: `${draft.focalPoint.x}%`,
                        top: `${draft.focalPoint.y}%`,
                      }}
                    >
                      <span className="w-2 h-2 rounded-full bg-slate-900" />
                    </div>
                  </div>
                </div>
              )}

              {/* Optional Separate Mobile Portrait Image */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-700">
                  মোবাইলের ছবি (ঐচ্ছিক)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploadingMobile ? 'আপলোড হচ্ছে...' : 'আপলোড'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleImageFileUpload(e, 'mobile')}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMediaSearch('');
                      setMediaPickerTarget('mobile');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>স্টোর থেকে বাছুন</span>
                  </button>
                  {draft.mobileImage && (
                    <button
                      type="button"
                      onClick={() => {
                        updateDraft({ mobileImage: '' });
                        setMobileCompressionNoteBn(null);
                        setMobileRatioWarningBn(null);
                      }}
                      className="inline-flex items-center gap-1 min-h-[44px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>মুছুন</span>
                    </button>
                  )}
                </div>

                <input
                  type="url"
                  value={draft.mobileImage}
                  onChange={(e) => {
                    updateDraft({ mobileImage: e.target.value });
                    probeUrlAspect(e.target.value, 'mobile');
                  }}
                  placeholder="ফাঁকা থাকলে ডেস্কটপের ছবি ও ফোকাস ব্যবহৃত হবে"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />

                {mobileCompressionNoteBn && (
                  <p className="text-[11px] font-semibold text-emerald-700">
                    অপ্টিমাইজ হয়েছে: {mobileCompressionNoteBn}
                  </p>
                )}

                {mobileRatioWarningBn && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>{mobileRatioWarningBn}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4. লেখা (Layouts ক / খ / গ only) */}
          {showTextAndOfferSections && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Tag className="w-4 h-4 text-[#0F766E]" />
                <span>লেখা</span>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    শিরোনাম
                  </label>
                  <input
                    type="text"
                    data-testid="mid-promo-title-input"
                    value={draft.title}
                    onChange={(e) => updateDraft({ title: e.target.value })}
                    placeholder="যেমন: ঈদ কালেকশন — সারাদেশে দ্রুত ডেলিভারি"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    এক লাইনের কথা (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    data-testid="mid-promo-line-input"
                    value={draft.subtitle}
                    onChange={(e) => updateDraft({ subtitle: e.target.value })}
                    placeholder="যেমন: ক্যাশ অন ডেলিভারিতে অর্ডার করুন"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ব্যাজ (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    data-testid="mid-promo-badge-input"
                    value={draft.badge}
                    onChange={(e) => updateDraft({ badge: e.target.value })}
                    placeholder="যেমন: ঈদ অফার"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 5 & 6. ছাড়ের ট্যাগ ও কুপন (Layouts ক / খ / গ only) */}
          {showTextAndOfferSections && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Ticket className="w-4 h-4 text-[#0F766E]" />
                <span>ছাড় ও কুপন</span>
              </div>

              {/* Discount Tag + Honesty Check */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-700">
                    ছাড়ের ট্যাগ (ঐচ্ছিক)
                  </label>
                  {discountHonesty.realMaxPercent > 0 && (
                    <button
                      type="button"
                      data-testid="mid-promo-fill-real-discount"
                      onClick={() => updateDraft({ discountTag: discountHonesty.suggestedTagBn })}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E] hover:underline cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>আসল সর্বোচ্চ ছাড় বসান ({toBanglaDigits(discountHonesty.realMaxPercent)}%)</span>
                    </button>
                  )}
                </div>

                <input
                  type="text"
                  data-testid="mid-promo-discount-input"
                  value={draft.discountTag}
                  onChange={(e) => updateDraft({ discountTag: e.target.value })}
                  placeholder="যেমন: ২০% পর্যন্ত ছাড় (ফাঁকা থাকলে দেখাবে না)"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />

                {discountHonesty.exceedsRealMax && discountHonesty.warningBn && (
                  <div
                    data-testid="mid-promo-discount-warning"
                    className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-800">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                      <span>{discountHonesty.warningBn}</span>
                    </div>
                    {discountHonesty.realMaxPercent > 0 && (
                      <button
                        type="button"
                        onClick={() => updateDraft({ discountTag: discountHonesty.suggestedTagBn })}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                      >
                        আসল সর্বোচ্চ ছাড় বসান
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Coupon Selector */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-700">
                  কুপন (ঐচ্ছিক)
                </label>
                <select
                  data-testid="mid-promo-coupon-select"
                  value={draft.couponCode}
                  onChange={(e) => updateDraft({ couponCode: e.target.value })}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="">কোনো কুপন নয়</option>
                  {activeCoupons.map((c) => {
                    const disc = resolveCouponDiscount(c);
                    return (
                      <option key={c.id} value={c.code}>
                        {c.code} ({disc.headlineLabel(true)})
                      </option>
                    );
                  })}
                  {draft.couponCode &&
                    !activeCoupons.some(
                      (c) => c.code.toUpperCase() === draft.couponCode.toUpperCase()
                    ) && (
                      <option value={draft.couponCode}>
                        {draft.couponCode} (মেয়াদ শেষ / নিষ্ক্রিয়)
                      </option>
                    )}
                </select>

                {selectedCouponCheck.warningBn && (
                  <div
                    data-testid="mid-promo-coupon-warning"
                    className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                    <span>{selectedCouponCheck.warningBn}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 7. বাটন ও গন্তব্য */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Link2 className="w-4 h-4 text-[#0F766E]" />
              <span>{draft.layout === 'image_only' ? 'গন্তব্য' : 'বাটন ও গন্তব্য'}</span>
            </div>

            {showTextAndOfferSections && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  বাটনের লেখা (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  data-testid="mid-promo-button-text-input"
                  value={draft.buttonText}
                  onChange={(e) => updateDraft({ buttonText: e.target.value })}
                  placeholder="যেমন: কালেকশন দেখুন (ফাঁকা থাকলে বাটন দেখাবে না)"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            )}

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-slate-700">গন্তব্য</label>
                {draft.destinationType !== 'none' && (
                  <span
                    data-testid="mid-promo-destination-name"
                    className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/45 text-[11px] font-bold text-slate-800 max-w-[240px] truncate"
                  >
                    {draft.destinationType === 'home'
                      ? 'হোম'
                      : draft.destinationType === 'shop'
                      ? 'শপ'
                      : draft.destinationType === 'product'
                      ? publishedProducts.find((p) => p.id === draft.destinationValue)?.name ||
                        draft.destinationLabel ||
                        draft.destinationValue ||
                        'পণ্য'
                      : draft.destinationLabel || draft.destinationValue || 'নির্বাচিত'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(
                  [
                    { id: 'home', label: 'হোম' },
                    { id: 'shop', label: 'শপ' },
                    { id: 'category', label: 'ক্যাটাগরি' },
                    { id: 'product', label: 'পণ্য' },
                    { id: 'custom', label: 'কাস্টম লিংক' },
                    { id: 'none', label: 'কোনোটিই নয়' },
                  ] as Array<{ id: MidPromoDestinationType; label: string }>
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    data-testid={`dest-type-${d.id}`}
                    onClick={() => handleDestinationTypeChange(d.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                      draft.destinationType === d.id
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              {draft.destinationType === 'category' && (
                <div className="space-y-2">
                  <select
                    data-testid="mid-promo-category-select"
                    value={draft.destinationValue}
                    onChange={(e) =>
                      updateDraft({
                        destinationValue: e.target.value,
                        destinationLabel: e.target.value,
                      })
                    }
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  >
                    <option value="">ক্যাটাগরি বেছে নিন</option>
                    {categories.map((cat) => {
                      const count = publishedProducts.filter(
                        (p) =>
                          String(p.category || '').trim().toLowerCase() ===
                          String(cat.name || '').trim().toLowerCase()
                      ).length;
                      return (
                        <option key={cat.id} value={cat.name}>
                          {cat.name} ({toBanglaDigits(count)} টি পণ্য)
                        </option>
                      );
                    })}
                  </select>

                  {emptyCategoryCheck.isEmptyCategory && emptyCategoryCheck.warningBn && (
                    <div
                      data-testid="mid-promo-empty-category-warning"
                      className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                      <span>{emptyCategoryCheck.warningBn}</span>
                    </div>
                  )}
                </div>
              )}

              {draft.destinationType === 'product' && (
                <select
                  data-testid="mid-promo-product-select"
                  value={draft.destinationValue}
                  onChange={(e) => {
                    const p = publishedProducts.find((item) => item.id === e.target.value);
                    updateDraft({
                      destinationValue: e.target.value,
                      destinationLabel: p?.name || '',
                    });
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="">পণ্য বেছে নিন</option>
                  {publishedProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — ৳{toBanglaDigits(p.price)}
                    </option>
                  ))}
                </select>
              )}

              {draft.destinationType === 'custom' && (
                <input
                  type="text"
                  data-testid="mid-promo-custom-link-input"
                  value={draft.destinationValue}
                  onChange={(e) =>
                    updateDraft({
                      destinationValue: e.target.value,
                      destinationLabel: e.target.value,
                    })
                  }
                  placeholder="https://... বা /shop"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              )}
            </div>
          </div>

          {/* 8. কাউন্টডাউন (Layouts ক / খ / গ only) */}
          {showTextAndOfferSections && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Clock className="w-4 h-4 text-[#0F766E]" />
                  <span>কাউন্টডাউন</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.countdownEnabled}
                  data-testid="mid-promo-countdown-switch"
                  onClick={() => updateDraft({ countdownEnabled: !draft.countdownEnabled })}
                  className="inline-flex items-center gap-2 min-h-[40px] px-3 py-1 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer"
                >
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      draft.countdownEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        draft.countdownEnabled ? 'translate-x-4.5' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                  <span className="text-xs font-bold text-slate-800">
                    {draft.countdownEnabled ? 'চালু' : 'বন্ধ'}
                  </span>
                </button>
              </div>

              {draft.countdownEnabled && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    শেষ সময়
                  </label>
                  <input
                    type="datetime-local"
                    data-testid="mid-promo-countdown-end"
                    value={toDatetimeLocalValue(draft.countdownEndAt)}
                    onChange={(e) => updateDraft({ countdownEndAt: e.target.value })}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              )}
            </div>
          )}

          {/* 9. কখন চলবে ও যেখানে দেখাবে */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Clock className="w-4 h-4 text-[#0F766E]" />
              <span>কখন চলবে ও যেখানে দেখাবে</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  শুরুর সময় (ঐচ্ছিক)
                </label>
                <input
                  type="datetime-local"
                  data-testid="mid-promo-schedule-start"
                  value={toDatetimeLocalValue(draft.scheduleStartAt)}
                  onChange={(e) => updateDraft({ scheduleStartAt: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  শেষ সময় (ঐচ্ছিক)
                </label>
                <input
                  type="datetime-local"
                  data-testid="mid-promo-schedule-end"
                  value={toDatetimeLocalValue(draft.scheduleEndAt)}
                  onChange={(e) => updateDraft({ scheduleEndAt: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>

            {scheduleOrderWarningBn && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{scheduleOrderWarningBn}</span>
              </div>
            )}

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <label className="block text-xs font-bold text-slate-700">যেখানে দেখাবে</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'all', label: 'সব জায়গায়' },
                    { id: 'desktop', label: 'শুধু ডেস্কটপ' },
                    { id: 'mobile', label: 'শুধু মোবাইল' },
                  ] as Array<{ id: MidPromoDeviceTarget; label: string }>
                ).map((dev) => (
                  <button
                    key={dev.id}
                    type="button"
                    data-testid={`device-target-${dev.id}`}
                    onClick={() => updateDraft({ deviceTarget: dev.id })}
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                      draft.deviceTarget === dev.id
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                    }`}
                  >
                    {dev.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: LIVE PREVIEW (stacks below on mobile) */}
        <div className="xl:col-span-5 xl:sticky xl:top-0 space-y-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900">লাইভ প্রিভিউ</span>
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
                <button
                  type="button"
                  data-testid="preview-toggle-desktop"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    previewDevice === 'desktop'
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>ডেস্কটপ</span>
                </button>
                <button
                  type="button"
                  data-testid="preview-toggle-mobile"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    previewDevice === 'mobile'
                      ? 'bg-[#0F766E] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>মোবাইল</span>
                </button>
              </div>
            </div>

            {!draft.enabled && (
              <div className="px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700">
                ব্যানার বন্ধ আছে — স্টোরফ্রন্টে দেখাবে না
              </div>
            )}

            <div
              className={`rounded-xl bg-[#FAF6F0] border border-[#EDE7DD] p-3 ${
                previewDevice === 'mobile' ? 'max-w-[360px] mx-auto' : 'w-full'
              }`}
            >
              <MidPromoBannerView
                settings={draft}
                coupons={storeCoupons}
                isBn={true}
                viewportMode={previewDevice}
                isPreview={true}
              />
            </div>
          </div>
        </div>
      </div>
            </div>
          </div>
        </div>
      )}

      {/* Store Media Picker Modal */}
      {mediaPickerTarget && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setMediaPickerTarget(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900">স্টোর থেকে ছবি বাছুন</span>
              <button
                type="button"
                onClick={() => setMediaPickerTarget(null)}
                className="w-9 h-9 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100">
              <input
                type="text"
                value={mediaSearch}
                onChange={(e) => setMediaSearch(e.target.value)}
                placeholder="পণ্যের নাম দিয়ে খুঁজুন..."
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="p-4 overflow-y-auto grid grid-cols-2 sm:grid-cols-4 gap-3">
              {storeMediaItems.length === 0 ? (
                <div className="col-span-full py-10 text-center text-xs font-semibold text-slate-500">
                  কোনো ছবি পাওয়া যায়নি
                </div>
              ) : (
                storeMediaItems.map((item, idx) => {
                  const activeUrl =
                    mediaPickerTarget === 'desktop' ? draft.image : draft.mobileImage;
                  const isSelected = activeUrl === item.url;
                  return (
                    <button
                      key={`${item.url}-${idx}`}
                      type="button"
                      onClick={() => {
                        if (mediaPickerTarget === 'desktop') {
                          updateDraft({ image: item.url });
                          probeUrlAspect(item.url, 'desktop');
                        } else {
                          updateDraft({ mobileImage: item.url });
                          probeUrlAspect(item.url, 'mobile');
                        }
                        setMediaPickerTarget(null);
                      }}
                      className={`group relative rounded-xl overflow-hidden border text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#0F766E] ring-2 ring-[#0F766E]'
                          : 'border-slate-200 hover:border-[#0F766E]'
                      }`}
                    >
                      <div className="aspect-square bg-slate-100 overflow-hidden">
                        <img
                          src={item.url}
                          alt={item.label}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-1.5 text-[11px] font-semibold text-slate-700 truncate bg-white">
                        {item.label}
                      </div>
                      {isSelected && (
                        <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#0F766E] text-white flex items-center justify-center">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
