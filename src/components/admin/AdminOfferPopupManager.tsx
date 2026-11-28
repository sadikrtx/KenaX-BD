import React, { useState, useEffect, useMemo } from 'react';
import {
  Gift,
  Save,
  CheckCircle,
  Eye,
  Upload,
  Tag,
  Clock,
  Smartphone,
  Monitor,
  RotateCcw,
  Plus,
  Trash2,
  Truck,
  MoveUp,
  MoveDown,
  AlertTriangle,
  BarChart3,
  Image as ImageIcon,
  Calendar,
  ArrowLeft,
  Pencil,
  Check,
  Loader2,
  X,
} from 'lucide-react';
import {
  OfferPopupSettings,
  DEFAULT_OFFER_POPUP_SETTINGS,
  DEFAULT_OFFER_SLIDES,
  OfferSlideItem,
  OfferHighlightType,
  OfferPopupTriggerType,
  OfferPopupFrequencyType,
  SiteSettings,
  Category,
  Product,
  Coupon,
} from '../../types';
import { getOptimizedImageUrl } from '../../utils/imageOptimizer';
import {
  saveOfferPopupSettingsToDB,
  saveOriginalImageMedia,
  getSynchronouslyResolvedMedia,
  resolveOriginalImageMedia,
} from '../../lib/firebase';
import { OfferPopupSlideCard } from '../OfferPopupModal';
import {
  getSlideLifecycleStatus,
  getNormalizedHighlightType,
  computeMaxStoreDiscountPercent,
  extractClaimedDiscountPercent,
  isCouponRegisteredInStore,
  isExternalImageUrl,
  getEffectivePopupFrequency,
  getEffectivePopupTrigger,
  isCouponSelectableForPopup,
  getCouponPickerStatusMeta,
  formatCouponAutoDiscountNoteBn,
  validateOfferSlideBeforeSave,
  createBlankOfferSlide,
  toBanglaDigits,
} from '../../utils/offerPopupHelpers';
import { compressMidPromoImageFile } from '../../utils/midPromoBannerEngine';
import { INITIAL_COUPONS } from '../../data/initialSettings';
import { CouponFormModal } from './coupons/CouponFormModal';
import { useHistoryModal } from '../../utils/navigationHistory';

interface AdminOfferPopupManagerProps {
  settings: SiteSettings;
  onUpdateSettings: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  categories?: Category[];
  products?: Product[];
  coupons?: Coupon[];
  onAddCoupon?: (coupon: Coupon) => void;
  canCreateCoupon?: boolean;
  embeddedInHub?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}

const PRESET_DESIGNS = [
  {
    name: 'গ্যাজেট ও অডিও',
    url: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&auto=format&fit=crop&q=80',
  },
  {
    name: 'স্মার্ট ওয়াচ ডিল',
    url: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800&auto=format&fit=crop&q=80',
  },
  {
    name: 'ওয়্যারলেস টেক',
    url: 'https://images.unsplash.com/photo-1546868871-7041f2a55e12?w=800&auto=format&fit=crop&q=80',
  },
  {
    name: 'মেগা ক্যাম্পেইন',
    url: 'https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?w=800&auto=format&fit=crop&q=80',
  },
];

interface ResolvedSlideThumbProps {
  imageUrl?: string;
  title?: string;
}

const ResolvedSlideThumb: React.FC<ResolvedSlideThumbProps> = ({ imageUrl, title }) => {
  const [failed, setFailed] = useState(false);
  const [resolvedSrc, setResolvedSrc] = useState<string>(() => {
    const raw = (imageUrl || '').trim();
    if (!raw) return '';
    if (raw.startsWith('media://')) {
      return getSynchronouslyResolvedMedia(raw) || '';
    }
    return raw;
  });

  useEffect(() => {
    setFailed(false);
    const raw = (imageUrl || '').trim();
    if (!raw) {
      setResolvedSrc('');
      return;
    }
    if (!raw.startsWith('media://')) {
      setResolvedSrc(raw);
      return;
    }
    const syncUrl = getSynchronouslyResolvedMedia(raw);
    if (syncUrl) {
      setResolvedSrc(syncUrl);
      return;
    }
    let mounted = true;
    resolveOriginalImageMedia(raw)
      .then((url) => {
        if (mounted) setResolvedSrc(url || '');
      })
      .catch(() => {
        if (mounted) setResolvedSrc('');
      });
    return () => {
      mounted = false;
    };
  }, [imageUrl]);

  return (
    <div className="w-14 h-12 rounded-lg overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 bg-[#0F766E]">
      {resolvedSrc && !failed ? (
        <img
          src={getOptimizedImageUrl(resolvedSrc, 200)}
          alt={title || 'স্লাইড'}
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-[#0F766E] to-slate-900 flex items-center justify-center">
          <Gift className="w-5 h-5 text-[#F2A007]" />
        </div>
      )}
    </div>
  );
};

interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
}

export const AdminOfferPopupManager: React.FC<AdminOfferPopupManagerProps> = ({
  settings,
  onUpdateSettings,
  categories = [],
  products = [],
  coupons = INITIAL_COUPONS,
  onAddCoupon,
  canCreateCoupon = true,
  embeddedInHub = false,
  onDirtyChange,
}) => {
  const initialConfig: OfferPopupSettings = useMemo(
    () => ({
      ...DEFAULT_OFFER_POPUP_SETTINGS,
      ...(settings?.offerPopup || {}),
    }),
    [settings?.offerPopup]
  );

  const initialSlides: OfferSlideItem[] = useMemo(
    () =>
      settings?.offerPopup?.slides && settings.offerPopup.slides.length > 0
        ? settings.offerPopup.slides
        : DEFAULT_OFFER_SLIDES,
    [settings?.offerPopup?.slides]
  );

  const [popupState, setPopupState] = useState<OfferPopupSettings>({
    ...initialConfig,
    slides: initialSlides,
  });
  const [slides, setSlides] = useState<OfferSlideItem[]>(initialSlides);
  const [isOverviewDirty, setIsOverviewDirty] = useState(false);

  // Focused Slide Editor state — CLOSED by default (no slide selected)
  const [editingSlideIndex, setEditingSlideIndex] = useState<number | null>(null);
  const [editorDraft, setEditorDraft] = useState<OfferSlideItem | null>(null);
  const [isEditorDirty, setIsEditorDirty] = useState(false);
  const [editorSaveError, setEditorSaveError] = useState<string | null>(null);
  const [showMobilePreview, setShowMobilePreview] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');

  // Upload status state
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Shortcut "+ নতুন কুপন" modal inside Coupon Picker
  const [isCouponModalOpen, setIsCouponModalOpen] = useState(false);
  const [couponModalInitialCode, setCouponModalInitialCode] = useState<string | undefined>(
    undefined
  );

  // In-app confirm modal state
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  useHistoryModal(Boolean(confirmDialog), () => setConfirmDialog(null), 'offer-popup-confirm');

  // Sync incoming external settings ONLY when neither overview nor editor is dirty
  useEffect(() => {
    if (!isOverviewDirty && editorDraft === null && settings?.offerPopup) {
      const sList =
        settings.offerPopup.slides && settings.offerPopup.slides.length > 0
          ? settings.offerPopup.slides
          : DEFAULT_OFFER_SLIDES;

      setPopupState({
        ...DEFAULT_OFFER_POPUP_SETTINGS,
        ...settings.offerPopup,
        slides: sList,
      });
      setSlides(sList);
    }
  }, [settings?.offerPopup, isOverviewDirty, editorDraft]);

  useEffect(() => {
    onDirtyChange?.(isOverviewDirty || isEditorDirty);
  }, [isOverviewDirty, isEditorDirty, onDirtyChange]);

  const showToastMessage = (msg: string) => {
    setSaveToast(msg);
    window.setTimeout(() => setSaveToast(null), 3500);
  };

  // Escape closes confirm dialog cleanly
  useEffect(() => {
    if (!confirmDialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmDialog(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmDialog]);

  // Store-wide maximum actual discount percentage across products
  const maxStoreDiscountPct = useMemo(
    () => computeMaxStoreDiscountPercent(products),
    [products]
  );

  // Claimed discount-% warning for the active editorDraft
  const claimedDiscountWarning = useMemo(() => {
    if (!editorDraft) return null;
    const combinedText = [
      editorDraft.title,
      editorDraft.subtitle,
      editorDraft.couponDiscountText,
    ]
      .filter(Boolean)
      .join(' ');
    const claimedPct = extractClaimedDiscountPercent(combinedText);
    if (claimedPct !== null && claimedPct > maxStoreDiscountPct) {
      return {
        claimedPct,
        maxStoreDiscountPct,
      };
    }
    return null;
  }, [
    editorDraft?.title,
    editorDraft?.subtitle,
    editorDraft?.couponDiscountText,
    maxStoreDiscountPct,
  ]);

  const editorHighlightType = editorDraft ? getNormalizedHighlightType(editorDraft) : 'none';

  const isEditorCouponRegistered = useMemo(
    () =>
      editorDraft
        ? isCouponRegisteredInStore(editorDraft.couponCode, coupons)
        : false,
    [editorDraft?.couponCode, coupons]
  );

  const matchedEditorCoupon = useMemo(() => {
    if (!editorDraft?.couponCode) return null;
    const target = editorDraft.couponCode.trim().toUpperCase();
    return coupons.find((c) => c.code && c.code.trim().toUpperCase() === target) || null;
  }, [editorDraft?.couponCode, coupons]);

  // Analytics & lifecycle summary
  const analyticsSummary = useMemo(() => {
    const nowMs = Date.now();
    let activeCount = 0;
    let scheduledCount = 0;
    let expiredCount = 0;
    let disabledCount = 0;

    slides.forEach((s) => {
      const st = getSlideLifecycleStatus(s, nowMs).status;
      if (st === 'active') activeCount++;
      else if (st === 'scheduled') scheduledCount++;
      else if (st === 'expired') expiredCount++;
      else disabledCount++;
    });

    const targetLabels: Record<string, string> = {
      shop: 'শপ পেজ',
      flash_sale: 'শপ পেজ',
      product: 'নির্দিষ্ট প্রোডাক্ট',
      category: 'নির্দিষ্ট ক্যাটাগরি',
      whatsapp: 'WhatsApp-এ মেসেজ',
      custom_url: 'কাস্টম লিংক',
    };

    const targetCounts: Record<string, number> = {};
    slides.forEach((s) => {
      const rawType = s.actionType || 'shop';
      const normalizedKey = rawType === 'flash_sale' ? 'shop' : rawType;
      const label = targetLabels[normalizedKey] || 'শপ পেজ';
      targetCounts[label] = (targetCounts[label] || 0) + 1;
    });

    const targetBars = Object.entries(targetCounts).map(([label, count], idx) => ({
      label,
      count,
      color: idx % 2 === 0 ? '#0F766E' : '#F2A007',
    }));

    const maxBarValue = Math.max(1, ...targetBars.map((b) => b.count));

    return {
      activeCount,
      scheduledCount,
      expiredCount,
      disabledCount,
      totalCount: slides.length,
      targetBars,
      maxBarValue,
    };
  }, [slides]);

  const persistPopupPayload = async (
    nextConfig: OfferPopupSettings,
    nextSlides: OfferSlideItem[],
    toastMsg: string
  ) => {
    setIsSaving(true);
    try {
      const firstActive = nextSlides.find((s) => s.enabled !== false) || nextSlides[0];
      const effectiveFreq = getEffectivePopupFrequency(nextConfig);
      const updatedPayload: OfferPopupSettings = {
        ...nextConfig,
        frequency: effectiveFreq,
        showOncePerSession: effectiveFreq === 'once_per_session',
        triggerType: getEffectivePopupTrigger(nextConfig),
        slides: nextSlides,
        badgeText: firstActive?.badgeText,
        badgeTextEn: firstActive?.badgeTextEn,
        title: firstActive?.title,
        titleEn: firstActive?.titleEn,
        subtitle: firstActive?.subtitle,
        subtitleEn: firstActive?.subtitleEn,
        imageUrl: firstActive?.imageUrl,
        couponCode: firstActive?.couponCode,
        couponDiscountText: firstActive?.couponDiscountText,
        couponDiscountTextEn: firstActive?.couponDiscountTextEn,
        buttonText: firstActive?.buttonText,
        buttonTextEn: firstActive?.buttonTextEn,
        actionType: firstActive?.actionType,
        actionTarget: firstActive?.actionTarget,
        updatedAt: new Date().toISOString(),
      };

      try {
        const cached =
          localStorage.getItem('kenax_settings_cache') ||
          localStorage.getItem('kenax_site_settings') ||
          '{}';
        const parsed = JSON.parse(cached);
        parsed.offerPopup = updatedPayload;
        localStorage.setItem('kenax_settings_cache', JSON.stringify(parsed));
        localStorage.setItem('kenax_site_settings', JSON.stringify(parsed));
        window.dispatchEvent(new CustomEvent('kenax_settings_updated', { detail: parsed }));
      } catch {}

      await onUpdateSettings({
        offerPopup: updatedPayload,
      });
      await saveOfferPopupSettingsToDB(updatedPayload).catch(() => {});

      setPopupState(updatedPayload);
      setSlides(nextSlides);
      setIsOverviewDirty(false);
      showToastMessage(toastMsg);
    } catch (err) {
      console.error('Failed to save Offer Popup settings:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const updatePopupSetting = (updates: Partial<OfferPopupSettings>) => {
    setPopupState((prev) => ({ ...prev, ...updates }));
    setIsOverviewDirty(true);
  };

  // Open focused editor for an existing slide
  const handleOpenEditSlide = (index: number) => {
    const target = slides[index];
    if (!target) return;
    setEditingSlideIndex(index);
    setEditorDraft({ ...target });
    setIsEditorDirty(false);
    setEditorSaveError(null);
    setUploadStatus(null);
    setShowMobilePreview(false);
  };

  // Open focused editor for a brand-new BLANK slide (nothing pre-loaded from Slide #1)
  const handleOpenNewSlide = () => {
    setEditingSlideIndex(null);
    setEditorDraft(createBlankOfferSlide());
    setIsEditorDirty(false);
    setEditorSaveError(null);
    setUploadStatus(null);
    setShowMobilePreview(false);
  };

  const handleUpdateDraft = (updates: Partial<OfferSlideItem>) => {
    setEditorDraft((prev) => (prev ? { ...prev, ...updates } : prev));
    setIsEditorDirty(true);
    if (editorSaveError) {
      setEditorSaveError(null);
    }
  };

  const closeEditorToOverview = () => {
    setEditorDraft(null);
    setEditingSlideIndex(null);
    setIsEditorDirty(false);
    setEditorSaveError(null);
    setUploadStatus(null);
    setShowMobilePreview(false);
  };

  const handleRequestCloseEditor = () => {
    if (isEditorDirty) {
      setConfirmDialog({
        title: 'পরিবর্তন বাতিল করবেন?',
        message: 'আপনার অসংরক্ষিত পরিবর্তনগুলো মুছে যাবে এবং তালিকায় ফিরে যাবেন।',
        confirmLabel: 'হ্যাঁ, বাতিল করুন',
        cancelLabel: 'এখানেই থাকুন',
        tone: 'danger',
        onConfirm: () => {
          setConfirmDialog(null);
          closeEditorToOverview();
        },
      });
      return;
    }
    closeEditorToOverview();
  };

  // Save THIS slide and return to overview with NO slide selected
  const handleSaveSlideEditor = async () => {
    if (!editorDraft) return;
    const validation = validateOfferSlideBeforeSave(editorDraft, coupons);
    if (!validation.valid) {
      setEditorSaveError(validation.errorBn || 'কুপনটি তালিকায় নেই');
      return;
    }

    const nextSlides =
      editingSlideIndex === null
        ? [...slides, editorDraft]
        : slides.map((s, idx) => (idx === editingSlideIndex ? editorDraft : s));

    await persistPopupPayload(
      popupState,
      nextSlides,
      'স্লাইড সফলভাবে সংরক্ষণ ও প্রকাশ করা হয়েছে।'
    );
    closeEditorToOverview();
  };

  const handleDeleteCurrentSlide = () => {
    if (editingSlideIndex === null) return;
    if (slides.length <= 1) {
      setEditorSaveError('কমপক্ষে একটি অফার স্লাইড থাকতে হবে।');
      return;
    }
    const targetTitle =
      editorDraft?.title || `স্লাইড #${toBanglaDigits(editingSlideIndex + 1)}`;
    setConfirmDialog({
      title: 'স্লাইড মুছে ফেলবেন?',
      message: `আপনি কি নিশ্চিতভাবে "${targetTitle}" মুছে ফেলতে চান?`,
      confirmLabel: 'মুছে ফেলুন',
      cancelLabel: 'বাতিল',
      tone: 'danger',
      onConfirm: async () => {
        setConfirmDialog(null);
        const nextSlides = slides.filter((_, idx) => idx !== editingSlideIndex);
        await persistPopupPayload(popupState, nextSlides, 'স্লাইড মুছে ফেলা হয়েছে।');
        closeEditorToOverview();
      },
    });
  };

  const handleToggleSlideEnabled = (indexToToggle: number) => {
    const targetSlide = slides[indexToToggle];
    if (!targetSlide) return;

    const applyToggle = () => {
      setSlides((prev) =>
        prev.map((s, idx) =>
          idx === indexToToggle ? { ...s, enabled: s.enabled === false } : s
        )
      );
      setIsOverviewDirty(true);
    };

    if (targetSlide.enabled !== false) {
      setConfirmDialog({
        title: 'স্লাইড বন্ধ করবেন?',
        message: `আপনি কি "${targetSlide.title || `স্লাইড #${toBanglaDigits(indexToToggle + 1)}`}" নিষ্ক্রিয় (বন্ধ) করতে চান?`,
        confirmLabel: 'বন্ধ করুন',
        cancelLabel: 'বাতিল',
        tone: 'danger',
        onConfirm: () => {
          setConfirmDialog(null);
          applyToggle();
        },
      });
      return;
    }
    applyToggle();
  };

  const handleMoveSlide = (index: number, direction: 'up' | 'down') => {
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === slides.length - 1) return;

    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const copy = [...slides];
    const temp = copy[index];
    copy[index] = copy[targetIndex];
    copy[targetIndex] = temp;

    setSlides(copy);
    setIsOverviewDirty(true);
  };

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setUploadStatus({
        type: 'error',
        message: 'শুধুমাত্র ছবির ফাইল (JPG, PNG, WebP) আপলোড করুন।',
      });
      return;
    }

    setIsUploadingImage(true);
    setUploadStatus(null);
    try {
      const compressed = await compressMidPromoImageFile(file, 'desktop', 1200, 0.84);
      let finalUrl = compressed.dataUrl;
      try {
        const mediaId = `offer_popup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const storedMediaRef = await saveOriginalImageMedia(mediaId, compressed.dataUrl);
        if (storedMediaRef) {
          finalUrl = storedMediaRef;
        }
      } catch {
        // Fallback cleanly to compressed dataUrl
      }
      handleUpdateDraft({ imageUrl: finalUrl });
      setUploadStatus({
        type: 'success',
        message: 'ছবি সফলভাবে আপলোড হয়েছে।',
      });
    } catch {
      setUploadStatus({
        type: 'error',
        message: 'ছবি আপলোড করা যায়নি — আবার চেষ্টা করুন।',
      });
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handlePickProductImage = (productId: string) => {
    if (!productId) return;
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;
    const img =
      (prod.images && prod.images.find((u) => u && u.trim() !== '')) ||
      (prod.colors && prod.colors.find((c) => c.imageUrl)?.imageUrl) ||
      '';
    if (img) {
      handleUpdateDraft({ imageUrl: img });
      setUploadStatus(null);
    }
  };

  const handleSaveAndPublishOverview = async () => {
    await persistPopupPayload(
      popupState,
      slides,
      'অফার ও কুপন পপআপ সেটিংস সফলভাবে সেভ ও প্রকাশ করা হয়েছে।'
    );
  };

  const handleResetToDefault = () => {
    setConfirmDialog({
      title: 'ডিফল্ট সেটিংসে ফিরবেন?',
      message:
        'আপনি কি নিশ্চিতভাবে ডিফল্ট স্লাইড ও পপআপ সেটিংসে ফিরে যেতে চান? অসংরক্ষিত পরিবর্তন মুছে যাবে।',
      confirmLabel: 'রিসেট করুন',
      cancelLabel: 'বাতিল',
      tone: 'danger',
      onConfirm: () => {
        setConfirmDialog(null);
        setPopupState(DEFAULT_OFFER_POPUP_SETTINGS);
        setSlides(DEFAULT_OFFER_SLIDES);
        setIsOverviewDirty(true);
      },
    });
  };

  const handleSelectCouponInPicker = (coupon: Coupon) => {
    if (!isCouponSelectableForPopup(coupon)) return;
    handleUpdateDraft({
      couponCode: coupon.code,
      couponDiscountText: formatCouponAutoDiscountNoteBn(coupon),
    });
  };

  const handleSaveCouponFromShortcut = (newCoupon: Coupon) => {
    onAddCoupon?.(newCoupon);
    setIsCouponModalOpen(false);
    setCouponModalInitialCode(undefined);
    handleUpdateDraft({
      couponCode: newCoupon.code,
      couponDiscountText: formatCouponAutoDiscountNoteBn(newCoupon),
    });
  };

  const effectiveFrequency = getEffectivePopupFrequency(popupState);
  const effectiveTrigger = getEffectivePopupTrigger(popupState);
  const draftActionType =
    editorDraft?.actionType === 'flash_sale' ? 'shop' : editorDraft?.actionType || 'shop';

  const badgeLen = (editorDraft?.badgeText || '').length;
  const titleLen = (editorDraft?.title || '').length;
  const subtitleLen = (editorDraft?.subtitle || '').length;

  return (
    <div className="space-y-6">
      {/* Save Toast Banner */}
      {saveToast && (
        <div
          role="status"
          className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center justify-between gap-2 shadow-2xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate">{saveToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveToast(null)}
            className="p-1 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer shrink-0"
            aria-label="বন্ধ করুন"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 1: OVERVIEW (Default when opened — Editor CLOSED, nothing selected) */}
      {/* ===================================================================== */}
      {editorDraft === null ? (
        <>
          {/* HEADER & "কখন দেখাবে" CARD */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 sm:p-5 shadow-2xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-700/70">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="w-10 h-10 rounded-xl bg-[#0F766E]/10 dark:bg-teal-950/70 text-[#0F766E] dark:text-teal-300 flex items-center justify-center shrink-0">
                  <Gift className="w-5 h-5" />
                </div>
                {embeddedInHub ? (
                  <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                    পপআপ স্লাইড ও সময়
                  </h2>
                ) : (
                  <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                    অফার ও কুপন
                  </h1>
                )}

                {/* Master Switch: "পপআপ চালু" */}
                <label className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer ml-0 sm:ml-2">
                  <input
                    type="checkbox"
                    checked={Boolean(popupState.enabled)}
                    onChange={(e) => updatePopupSetting({ enabled: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="relative w-10 h-5 bg-slate-300 peer-focus:outline-hidden rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#0F766E]" />
                  <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                    পপআপ চালু
                  </span>
                </label>

                {isOverviewDirty && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#F2A007]" />
                    অপ্রকাশিত পরিবর্তন আছে
                  </span>
                )}
              </div>

              {/* Actions: Reset + ONE "সেভ ও প্রকাশ করুন" */}
              <div className="flex items-center gap-2.5 flex-wrap shrink-0">
                <button
                  type="button"
                  onClick={handleResetToDefault}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>ডিফল্ট রিসেট</span>
                </button>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveAndPublishOverview}
                  className="px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0d655e] text-white font-extrabold text-xs sm:text-sm shadow-sm flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? 'সংরক্ষণ হচ্ছে...' : 'সেভ ও প্রকাশ করুন'}</span>
                </button>
              </div>
            </div>

            {/* Compact "কখন দেখাবে" settings row */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  কখন দেখাবে
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    দেরি
                  </label>
                  <select
                    value={popupState.delaySeconds ?? 2.5}
                    onChange={(e) =>
                      updatePopupSetting({ delaySeconds: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                  >
                    <option value={1}>১ সেকেন্ড</option>
                    <option value={2}>২ সেকেন্ড</option>
                    <option value={2.5}>২.৫ সেকেন্ড</option>
                    <option value={3}>৩ সেকেন্ড</option>
                    <option value={5}>৫ সেকেন্ড</option>
                    <option value={8}>৮ সেকেন্ড</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    কীভাবে দেখাবে
                  </label>
                  <select
                    value={effectiveTrigger}
                    onChange={(e) =>
                      updatePopupSetting({
                        triggerType: e.target.value as OfferPopupTriggerType,
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                  >
                    <option value="delay">সময় পরে</option>
                    <option value="scroll_50">পেজের অর্ধেক স্ক্রল করলে</option>
                    <option value="exit_intent">পেজ ছাড়ার সময়</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    স্লাইড বদল
                  </label>
                  <select
                    value={popupState.autoSlideInterval ?? 4.5}
                    onChange={(e) =>
                      updatePopupSetting({ autoSlideInterval: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                  >
                    <option value={3}>প্রতি ৩ সেকেন্ডে</option>
                    <option value={4}>প্রতি ৪ সেকেন্ডে</option>
                    <option value={4.5}>প্রতি ৪.৫ সেকেন্ডে</option>
                    <option value={6}>প্রতি ৬ সেকেন্ডে</option>
                    <option value={8}>প্রতি ৮ সেকেন্ডে</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    কতবার দেখাবে
                  </label>
                  <select
                    value={effectiveFrequency}
                    onChange={(e) => {
                      const freq = e.target.value as OfferPopupFrequencyType;
                      updatePopupSetting({
                        frequency: freq,
                        showOncePerSession: freq === 'once_per_session',
                      });
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                  >
                    <option value="once_per_session">প্রতি ভিজিটে ১ বার</option>
                    <option value="once_per_day">দিনে ১ বার</option>
                    <option value="once_per_week">সপ্তাহে ১ বার</option>
                    <option value="always">সবসময়</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* SLIDE LIST (No slide selected by default, clicking row does NOT open inline editor) */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                অফার স্লাইড তালিকা ({toBanglaDigits(slides.length)}টি)
              </h3>

              <button
                type="button"
                data-testid="add-new-slide-btn"
                onClick={handleOpenNewSlide}
                className="px-4 py-2 rounded-xl bg-[#F2A007] hover:bg-[#d98e06] text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>+ নতুন স্লাইড</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {slides.map((slide, idx) => {
                const statusMeta = getSlideLifecycleStatus(slide);
                const normHighlight = getNormalizedHighlightType(slide);
                const hasUnregisteredCoupon =
                  normHighlight === 'coupon' &&
                  !isCouponRegisteredInStore(slide.couponCode, coupons);

                return (
                  <div
                    key={slide.id || idx}
                    data-testid={`offer-slide-row-${idx}`}
                    className="p-3 sm:p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {/* Reorder Controls */}
                      <div className="flex flex-col items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveSlide(idx, 'up')}
                          className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-25 cursor-pointer"
                          title="উপরে নিন"
                          aria-label="উপরে নিন"
                        >
                          <MoveUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === slides.length - 1}
                          onClick={() => handleMoveSlide(idx, 'down')}
                          className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 disabled:opacity-25 cursor-pointer"
                          title="নিচে নিন"
                          aria-label="নিচে নিন"
                        >
                          <MoveDown className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Real Thumbnail with media:// + Deep Teal fallback */}
                      <ResolvedSlideThumb imageUrl={slide.imageUrl} title={slide.title} />

                      {/* Headline, status chip, coupon warning & highlight indicator */}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black text-slate-900 dark:text-white truncate max-w-[210px] sm:max-w-[320px]">
                            {slide.title || `স্লাইড #${toBanglaDigits(idx + 1)}`}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusMeta.chipClass}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`}
                            />
                            {statusMeta.labelBn}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                            {normHighlight === 'coupon' && (
                              <>
                                <Tag className="w-3 h-3 text-[#0F766E]" />
                                <span>কুপন ({slide.couponCode || '—'})</span>
                              </>
                            )}
                            {normHighlight === 'countdown' && (
                              <>
                                <Clock className="w-3 h-3 text-[#F2A007]" />
                                <span>কাউন্টডাউন</span>
                              </>
                            )}
                            {normHighlight === 'free_delivery' && (
                              <>
                                <Truck className="w-3 h-3 text-[#0F766E]" />
                                <span>ফ্রি ডেলিভারি</span>
                              </>
                            )}
                            {normHighlight === 'none' && <span>সাধারণ স্লাইড</span>}
                          </span>

                          {hasUnregisteredCoupon && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-300 text-[10px] font-bold">
                              <AlertTriangle className="w-3 h-3 text-[#F2A007] shrink-0" />
                              <span>কুপনটি তালিকায় নেই</span>
                            </span>
                          )}

                          {(slide.startDate || slide.endDate) && (
                            <span className="inline-flex items-center gap-1 text-[10px] text-slate-500">
                              <Calendar className="w-3 h-3" />
                              {slide.startDate
                                ? new Date(slide.startDate).toLocaleDateString('bn-BD')
                                : 'এখন'}{' '}
                              →{' '}
                              {slide.endDate
                                ? new Date(slide.endDate).toLocaleDateString('bn-BD')
                                : 'চলমান'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right Actions: Explicit "সম্পাদনা" button + Per-slide active toggle */}
                    <div className="flex items-center gap-2.5 shrink-0 ml-auto">
                      <button
                        type="button"
                        data-testid={`edit-slide-${idx}`}
                        onClick={() => handleOpenEditSlide(idx)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#0F766E] hover:text-[#0F766E] text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>সম্পাদনা</span>
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={slide.enabled !== false}
                        aria-label={
                          slide.enabled !== false ? 'স্লাইড বন্ধ করুন' : 'স্লাইড চালু করুন'
                        }
                        title={slide.enabled !== false ? 'স্লাইড বন্ধ করুন' : 'স্লাইড চালু করুন'}
                        onClick={() => handleToggleSlideEnabled(idx)}
                        className="p-1 cursor-pointer shrink-0"
                      >
                        <span
                          className={`block relative w-9 h-5 rounded-full transition-colors ${
                            slide.enabled !== false
                              ? 'bg-[#0F766E]'
                              : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`absolute top-[2px] left-[2px] w-4 h-4 rounded-full bg-white transition-transform ${
                              slide.enabled !== false ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* POPUP ANALYTICS (Overview only) */}
          <div className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-[#0F766E]" />
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  পপআপ অ্যানালিটিক্স
                </h3>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                নতুন ট্র্যাকিং — রিবিল্ডের পর থেকে গণনা শুরু
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60">
                <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 block">
                  সক্রিয়
                </span>
                <span className="text-2xl font-black text-emerald-900 dark:text-emerald-200 mt-1 block">
                  {toBanglaDigits(analyticsSummary.activeCount)}
                </span>
              </div>

              <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60">
                <span className="text-xs font-bold text-amber-800 dark:text-amber-300 block">
                  নির্ধারিত
                </span>
                <span className="text-2xl font-black text-amber-900 dark:text-amber-200 mt-1 block">
                  {toBanglaDigits(analyticsSummary.scheduledCount)}
                </span>
              </div>

              <div className="p-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-800/60">
                <span className="text-xs font-bold text-rose-800 dark:text-rose-300 block">
                  মেয়াদোত্তীর্ণ
                </span>
                <span className="text-2xl font-black text-rose-900 dark:text-rose-200 mt-1 block">
                  {toBanglaDigits(analyticsSummary.expiredCount)}
                </span>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400 block">
                  মোট
                </span>
                <span className="text-2xl font-black text-slate-900 dark:text-white mt-1 block">
                  {toBanglaDigits(analyticsSummary.totalCount)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Per-Slide Performance Table — clicking a row opens that slide in focused editor */}
              <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700">
                  <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                    স্লাইডভিত্তিক পারফরম্যান্স
                  </h4>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 bg-slate-50/50 dark:bg-slate-900/40">
                        <th className="py-2.5 px-3.5 font-bold">স্লাইড</th>
                        <th className="py-2.5 px-3 text-right font-bold">দেখা হয়েছে</th>
                        <th className="py-2.5 px-3 text-right font-bold">ক্লিক</th>
                        <th className="py-2.5 px-3.5 text-right font-bold">ক্লিক হার (%)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {slides.map((s, idx) => {
                        const views = Number(s.viewsCount || 0);
                        const clicks = Number(s.clicksCount || 0);
                        const ctr = views > 0 ? ((clicks / views) * 100).toFixed(1) : '0.0';
                        return (
                          <tr
                            key={s.id || idx}
                            onClick={() => handleOpenEditSlide(idx)}
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                          >
                            <td className="py-2.5 px-3.5 font-bold text-slate-900 dark:text-white truncate max-w-[200px]">
                              #{toBanglaDigits(idx + 1)} {s.title || `স্লাইড #${toBanglaDigits(idx + 1)}`}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-700 dark:text-slate-300">
                              {toBanglaDigits(views)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-[#0F766E] dark:text-teal-400">
                              {toBanglaDigits(clicks)}
                            </td>
                            <td className="py-2.5 px-3.5 text-right font-mono font-extrabold text-slate-900 dark:text-white">
                              {toBanglaDigits(ctr)}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Target Bar Chart */}
              <div className="lg:col-span-5 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                    বাটনের গন্তব্য অনুযায়ী স্লাইড
                  </h4>
                  <span className="text-[11px] font-bold text-slate-500">
                    মোট: {toBanglaDigits(analyticsSummary.totalCount)}টি
                  </span>
                </div>

                <div className="flex items-end gap-3 pt-4 pb-2 px-2 h-44 border-b border-l border-slate-300 dark:border-slate-700 relative">
                  <div className="absolute -left-1 top-0 bottom-2 flex flex-col justify-between text-[10px] font-mono text-slate-400 pr-1">
                    <span>{toBanglaDigits(analyticsSummary.maxBarValue)}</span>
                    <span>{toBanglaDigits(Math.ceil(analyticsSummary.maxBarValue / 2))}</span>
                    <span>০</span>
                  </div>

                  <div className="flex-1 flex items-end justify-around gap-3 h-full pl-5">
                    {analyticsSummary.targetBars.map((bar) => {
                      const heightPct = Math.max(
                        12,
                        Math.round((bar.count / analyticsSummary.maxBarValue) * 100)
                      );
                      return (
                        <div
                          key={bar.label}
                          className="flex flex-col items-center justify-end h-full flex-1 max-w-[90px]"
                        >
                          <span className="text-xs font-black text-slate-800 dark:text-slate-200 mb-1">
                            {toBanglaDigits(bar.count)}
                          </span>
                          <div
                            className="w-full rounded-t-lg transition-all"
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: bar.color,
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-around gap-2 pl-5">
                  {analyticsSummary.targetBars.map((bar) => (
                    <div
                      key={bar.label}
                      className="text-[11px] font-bold text-slate-700 dark:text-slate-300 text-center truncate flex-1"
                    >
                      {bar.label}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        /* ===================================================================== */
        /* VIEW 2: FOCUSED SLIDE EDITOR VIEW                                     */
        /* ===================================================================== */
        <div data-testid="focused-slide-editor" className="space-y-5">
          {/* Top Bar: Back + Slide Title + Mobile Preview Toggle */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-center gap-3 flex-wrap min-w-0">
              <button
                type="button"
                data-testid="slide-editor-back"
                onClick={handleRequestCloseEditor}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-[#0F766E] hover:text-[#0F766E] text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>← তালিকায় ফিরুন</span>
              </button>

              <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                {editingSlideIndex === null
                  ? 'নতুন স্লাইড'
                  : `স্লাইড #${toBanglaDigits(editingSlideIndex + 1)} সম্পাদনা`}
              </h2>

              {isEditorDirty && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#F2A007]" />
                  অসংরক্ষিত
                </span>
              )}
            </div>

            {/* Mobile (< lg) Live Preview Toggle */}
            <button
              type="button"
              data-testid="mobile-preview-toggle"
              onClick={() => setShowMobilePreview((prev) => !prev)}
              className={`lg:hidden px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                showMobilePreview
                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{showMobilePreview ? 'প্রিভিউ লুকান' : 'প্রিভিউ'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT COLUMN (7 Cols): 3 Tidy Editor Cards */}
            <div className="lg:col-span-7 space-y-5 order-2 lg:order-1">
              {/* Card (ক): "ছবি ও লেখা" */}
              <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs space-y-4">
                <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-700">
                  <ImageIcon className="w-4 h-4 text-[#0F766E]" />
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    ছবি ও লেখা
                  </h3>
                </div>

                {/* Image Upload OR Pick from Store Products */}
                <div className="space-y-2.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    স্লাইডের ছবি
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label
                      className={`px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                        isUploadingImage ? 'opacity-60 pointer-events-none' : ''
                      }`}
                    >
                      {isUploadingImage ? (
                        <Loader2 className="w-4 h-4 text-[#0F766E] animate-spin" />
                      ) : (
                        <Upload className="w-4 h-4 text-[#0F766E]" />
                      )}
                      <span>
                        {isUploadingImage ? 'আপলোড হচ্ছে...' : 'ডিভাইস থেকে ছবি আপলোড'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageFileUpload}
                        className="hidden"
                      />
                    </label>

                    <select
                      value=""
                      onChange={(e) => handlePickProductImage(e.target.value)}
                      className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                    >
                      <option value="">স্টোরের প্রোডাক্ট থেকে ছবি নিন...</option>
                      {products.map((prod) => (
                        <option key={prod.id} value={prod.id}>
                          {prod.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {uploadStatus && (
                    <div
                      className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                        uploadStatus.type === 'success'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      {uploadStatus.type === 'success' ? (
                        <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{uploadStatus.message}</span>
                    </div>
                  )}

                  <input
                    type="text"
                    value={editorDraft.imageUrl || ''}
                    onChange={(e) => {
                      setUploadStatus(null);
                      handleUpdateDraft({ imageUrl: e.target.value });
                    }}
                    placeholder="ছবির লিংক (ঐচ্ছিক)"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white font-medium focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                  />

                  {/* External image hotlink warning — 1 compact line */}
                  {isExternalImageUrl(editorDraft.imageUrl) && (
                    <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 flex items-center gap-2 text-amber-900 dark:text-amber-300 text-xs font-semibold">
                      <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0" />
                      <span className="truncate">
                        বাইরের ছবির লিংক — সাইট বন্ধ হলে পপআপে ছবি আসবে না
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                    <span className="text-[11px] font-bold text-slate-500 mr-1">প্রিসেট ছবি:</span>
                    {PRESET_DESIGNS.map((preset, pIdx) => (
                      <button
                        key={pIdx}
                        type="button"
                        onClick={() => {
                          setUploadStatus(null);
                          handleUpdateDraft({ imageUrl: preset.url });
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                          editorDraft.imageUrl === preset.url
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#0F766E]'
                        }`}
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* ব্যাজ & শিরোনাম with live character counts */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        ব্যাজ
                      </label>
                      <span
                        data-testid="badge-char-count"
                        className={`text-[11px] font-semibold tabular-nums ${
                          badgeLen > 28
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {toBanglaDigits(badgeLen)} অক্ষর
                      </span>
                    </div>
                    <input
                      type="text"
                      value={editorDraft.badgeText || ''}
                      onChange={(e) => handleUpdateDraft({ badgeText: e.target.value })}
                      placeholder="ফ্ল্যাশ সেল"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        শিরোনাম
                      </label>
                      <span
                        data-testid="title-char-count"
                        className={`text-[11px] font-semibold tabular-nums ${
                          titleLen > 60
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {toBanglaDigits(titleLen)} অক্ষর
                      </span>
                    </div>
                    <input
                      type="text"
                      value={editorDraft.title || ''}
                      onChange={(e) => handleUpdateDraft({ title: e.target.value })}
                      placeholder="সীমিত সময়ের জন্য বিশেষ অফার!"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>
                </div>

                {/* এক লাইনের বিবরণ with live character count */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      এক লাইনের বিবরণ
                    </label>
                    <span
                      data-testid="subtitle-char-count"
                      className={`text-[11px] font-semibold tabular-nums ${
                        subtitleLen > 95
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {toBanglaDigits(subtitleLen)} অক্ষর
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    value={editorDraft.subtitle || ''}
                    onChange={(e) => handleUpdateDraft({ subtitle: e.target.value })}
                    placeholder="সংক্ষিপ্ত অফার বিবরণ লিখুন..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white font-medium focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>

                {/* Claimed discount-% warning — 1 compact line, clean spacing */}
                {claimedDiscountWarning && (
                  <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 flex items-center gap-2 text-amber-900 dark:text-amber-300 text-xs font-semibold">
                    <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0" />
                    <span className="truncate">
                      {`লেখায় ${toBanglaDigits(claimedDiscountWarning.claimedPct)}% ছাড়ের কথা বলা হয়েছে, কিন্তু স্টোরের প্রোডাক্টে সর্বোচ্চ আসল ছাড় ${toBanglaDigits(claimedDiscountWarning.maxStoreDiscountPct)}%`}
                    </span>
                  </div>
                )}

                {/* বাটনের লেখা & বাটন যেখানে যাবে */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      বাটনের লেখা
                    </label>
                    <input
                      type="text"
                      value={editorDraft.buttonText || ''}
                      onChange={(e) => handleUpdateDraft({ buttonText: e.target.value })}
                      placeholder="অফারটি দেখুন"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      বাটন যেখানে যাবে
                    </label>
                    <select
                      value={draftActionType}
                      onChange={(e) =>
                        handleUpdateDraft({
                          actionType: e.target.value as OfferSlideItem['actionType'],
                          actionTarget: '',
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                    >
                      <option value="shop">শপ পেজ</option>
                      <option value="product">নির্দিষ্ট প্রোডাক্ট</option>
                      <option value="category">নির্দিষ্ট ক্যাটাগরি</option>
                      <option value="whatsapp">WhatsApp-এ মেসেজ</option>
                      <option value="custom_url">কাস্টম লিংক</option>
                    </select>
                  </div>
                </div>

                {draftActionType === 'product' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      প্রোডাক্ট নির্বাচন করুন
                    </label>
                    <select
                      value={editorDraft.actionTarget || ''}
                      onChange={(e) => handleUpdateDraft({ actionTarget: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                    >
                      <option value="">-- প্রোডাক্ট বেছে নিন --</option>
                      {products.map((prod) => (
                        <option key={prod.id} value={prod.id}>
                          {prod.name} (৳{toBanglaDigits(prod.price)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {draftActionType === 'category' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      ক্যাটাগরি নির্বাচন করুন
                    </label>
                    <select
                      value={editorDraft.actionTarget || ''}
                      onChange={(e) => handleUpdateDraft({ actionTarget: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                    >
                      <option value="">-- ক্যাটাগরি বেছে নিন --</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.name}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {draftActionType === 'custom_url' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      কাস্টম লিংক
                    </label>
                    <input
                      type="text"
                      value={editorDraft.actionTarget || ''}
                      onChange={(e) => handleUpdateDraft({ actionTarget: e.target.value })}
                      placeholder="https://... অথবা /shop"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white font-medium focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>
                )}

                {draftActionType === 'whatsapp' && (
                  <div className="p-2.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200/80 dark:border-teal-800/70 text-xs text-teal-900 dark:text-teal-200 font-medium">
                    স্টোর সেটিংসের WhatsApp নম্বর ({settings?.whatsappNumber || settings?.phone || 'সেট করা নম্বর'}) ব্যবহার করে স্লাইডের শিরোনামসহ চ্যাট খুলবে।
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    কোন পেজে দেখাবে
                  </label>
                  <select
                    value={editorDraft.pageTarget || 'all'}
                    onChange={(e) =>
                      handleUpdateDraft({
                        pageTarget: e.target.value as OfferSlideItem['pageTarget'],
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                  >
                    <option value="all">সব পেজে</option>
                    <option value="home">শুধু হোম পেজে</option>
                    <option value="shop">শুধু শপ পেজে</option>
                    <option value="specific_product">নির্দিষ্ট প্রোডাক্ট পেজে</option>
                  </select>
                </div>
              </div>

              {/* Card (খ): "অফার" */}
              <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs space-y-4">
                <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-700">
                  <Tag className="w-4 h-4 text-[#0F766E]" />
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">অফার</h3>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { type: 'coupon' as OfferHighlightType, label: 'কুপন' },
                    { type: 'countdown' as OfferHighlightType, label: 'কাউন্টডাউন' },
                    { type: 'free_delivery' as OfferHighlightType, label: 'ফ্রি ডেলিভারি' },
                    { type: 'none' as OfferHighlightType, label: 'কিছু না' },
                  ].map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => handleUpdateDraft({ highlightType: item.type })}
                      className={`px-3 py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer text-center border ${
                        editorHighlightType === item.type
                          ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-2xs'
                          : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#0F766E]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* Coupon Picker (No free-text input!) + "+ নতুন কুপন" shortcut */}
                {editorHighlightType === 'coupon' && (
                  <div className="space-y-3.5 pt-1" data-testid="offer-slide-coupon-picker">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        কুপন নির্বাচন করুন
                      </label>
                      {canCreateCoupon && onAddCoupon && (
                        <button
                          type="button"
                          data-testid="picker-new-coupon-btn"
                          onClick={() => {
                            setCouponModalInitialCode(undefined);
                            setIsCouponModalOpen(true);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#0F766E]/10 hover:bg-[#0F766E]/20 text-[#0F766E] dark:text-teal-300 text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>+ নতুন কুপন</span>
                        </button>
                      )}
                    </div>

                    {/* Missing / Unregistered Coupon Warning (e.g. legacy OFFER50) */}
                    {(!editorDraft.couponCode || !isEditorCouponRegistered) && (
                      <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 flex items-center justify-between gap-2 text-amber-900 dark:text-amber-300 text-xs font-semibold">
                        <div className="flex items-center gap-2 min-w-0">
                          <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0" />
                          <span className="truncate">
                            {editorDraft.couponCode
                              ? `কুপনটি তালিকায় নেই (${editorDraft.couponCode})`
                              : 'কুপনটি তালিকায় নেই'}
                          </span>
                        </div>
                        {editorDraft.couponCode && canCreateCoupon && onAddCoupon && (
                          <button
                            type="button"
                            onClick={() => {
                              setCouponModalInitialCode(editorDraft.couponCode);
                              setIsCouponModalOpen(true);
                            }}
                            className="px-2 py-1 rounded-lg bg-amber-200/70 hover:bg-amber-200 text-amber-950 text-[11px] font-bold shrink-0 cursor-pointer"
                          >
                            তৈরি করুন
                          </button>
                        )}
                      </div>
                    )}

                    {/* Disabled / Expired Selected Coupon Warning */}
                    {matchedEditorCoupon &&
                      !isCouponSelectableForPopup(matchedEditorCoupon) && (
                        <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 flex items-center gap-2 text-rose-800 dark:text-rose-200 text-xs font-semibold">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span className="truncate">
                            নির্বাচিত কুপনটি সক্রিয় নয় — সক্রিয় কুপন বেছে নিন
                          </span>
                        </div>
                      )}

                    {/* Real Coupons List (Active selectable; Expired/Disabled visible & disabled) */}
                    {coupons.length === 0 ? (
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 text-center">
                        কোনো কুপন নেই — উপরের &ldquo;+ নতুন কুপন&rdquo; থেকে তৈরি করুন।
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                        {coupons.map((c) => {
                          const meta = getCouponPickerStatusMeta(c);
                          const isSelected =
                            Boolean(editorDraft.couponCode) &&
                            editorDraft.couponCode?.trim().toUpperCase() ===
                              c.code.trim().toUpperCase();
                          const discNote = formatCouponAutoDiscountNoteBn(c);

                          return (
                            <button
                              key={c.id}
                              type="button"
                              disabled={!meta.selectable}
                              data-testid={`coupon-picker-option-${c.code}`}
                              onClick={() => handleSelectCouponInPicker(c)}
                              className={`w-full px-3 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all ${
                                !meta.selectable
                                  ? 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 opacity-55 cursor-not-allowed'
                                  : isSelected
                                    ? 'bg-[#0F766E]/10 dark:bg-teal-950/50 border-[#0F766E] ring-1 ring-[#0F766E]/40 cursor-pointer'
                                    : 'bg-slate-50/70 dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-[#0F766E] cursor-pointer'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                    isSelected
                                      ? 'bg-[#0F766E] border-[#0F766E] text-white'
                                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                                  }`}
                                >
                                  {isSelected && <Check className="w-2.5 h-2.5" />}
                                </span>
                                <span className="font-mono font-bold text-xs text-slate-900 dark:text-white truncate">
                                  {c.code}
                                </span>
                                <span className="text-xs font-semibold text-[#0F766E] dark:text-teal-300 truncate">
                                  {discNote}
                                </span>
                              </div>

                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${
                                  meta.tone === 'active'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                    : meta.tone === 'expired'
                                      ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                                }`}
                              >
                                {meta.labelBn}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Editable ছাড়ের নোট (auto-filled when selecting/creating a coupon) */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        ছাড়ের নোট (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        value={editorDraft.couponDiscountText || ''}
                        onChange={(e) =>
                          handleUpdateDraft({ couponDiscountText: e.target.value })
                        }
                        placeholder="যেমন: ১০% ছাড়"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                      />
                    </div>
                  </div>
                )}

                {editorHighlightType === 'countdown' && (
                  <div className="space-y-2.5 pt-1">
                    <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                      কাউন্টডাউনটি নিচের &ldquo;কখন চলবে&rdquo; অংশের শেষ তারিখ ও সময় পর্যন্ত গণনা করবে।
                    </p>
                    {(!editorDraft.endDate || editorDraft.endDate.trim() === '') && (
                      <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 flex items-center gap-2 text-amber-900 dark:text-amber-300 text-xs font-semibold">
                        <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0" />
                        <span className="truncate">
                          শেষ তারিখ নেই — কাউন্টডাউনটি ঘুরে ঘুরে চলবে
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {editorHighlightType === 'free_delivery' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        সর্বনিম্ন অর্ডার ৳ (ঐচ্ছিক)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={editorDraft.freeDeliveryMinOrder ?? ''}
                        onChange={(e) =>
                          handleUpdateDraft({
                            freeDeliveryMinOrder:
                              e.target.value === '' ? '' : Number(e.target.value),
                          })
                        }
                        placeholder="যেমন: ১০০০"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        শর্তের এক লাইন (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        value={editorDraft.freeDeliveryTerms ?? ''}
                        onChange={(e) =>
                          handleUpdateDraft({ freeDeliveryTerms: e.target.value })
                        }
                        placeholder="যেমন: শুধু ঢাকার ভেতরে প্রযোজ্য"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Card (গ): "কখন চলবে" — Schedule + Delete Slide ONLY (no duplicate active checkbox) */}
              <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs space-y-4">
                <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-700">
                  <Calendar className="w-4 h-4 text-[#0F766E]" />
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    কখন চলবে
                  </h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      শুরুর তারিখ ও সময় (ঐচ্ছিক)
                    </label>
                    <input
                      type="datetime-local"
                      value={editorDraft.startDate || ''}
                      onChange={(e) => handleUpdateDraft({ startDate: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      শেষ তারিখ ও সময় (ঐচ্ছিক)
                    </label>
                    <input
                      type="datetime-local"
                      value={editorDraft.endDate || ''}
                      onChange={(e) => handleUpdateDraft({ endDate: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>
                </div>

                {editingSlideIndex !== null && slides.length > 1 && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-700 flex justify-end">
                    <button
                      type="button"
                      data-testid="delete-slide-btn"
                      onClick={handleDeleteCurrentSlide}
                      className="px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>স্লাইড মুছে ফেলুন</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN (5 Cols on lg+, toggleable on mobile): Sticky LIVE PREVIEW */}
            <div
              className={`lg:col-span-5 lg:sticky lg:top-6 order-1 lg:order-2 ${
                showMobilePreview ? 'block' : 'hidden lg:block'
              }`}
            >
              <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-[#0F766E]" />
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      লাইভ প্রিভিউ
                    </h3>
                  </div>

                  <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('desktop')}
                      className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                        previewDevice === 'desktop'
                          ? 'bg-[#0F766E] text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>ডেস্কটপ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('mobile')}
                      className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                        previewDevice === 'mobile'
                          ? 'bg-[#0F766E] text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>মোবাইল</span>
                    </button>
                  </div>
                </div>

                {/* Live Preview Stage rendering exact shared OfferPopupSlideCard */}
                <div className="p-3 sm:p-4 rounded-2xl bg-slate-900/95 flex items-center justify-center min-h-[380px] overflow-x-auto">
                  <div
                    className={
                      previewDevice === 'mobile'
                        ? 'w-full max-w-[330px] mx-auto'
                        : 'w-full min-w-[520px] max-w-[660px]'
                    }
                  >
                    <OfferPopupSlideCard
                      slide={editorDraft}
                      slideIndex={editingSlideIndex ?? slides.length}
                      onClose={() => {}}
                      onDontShowFor30Days={() => {}}
                      onCtaClick={() => {}}
                      forceLayout={previewDevice}
                      isPreview={true}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* STICKY EDITOR FOOTER: বাতিল + স্লাইড সংরক্ষণ করুন */}
          <div className="sticky bottom-3 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs rounded-2xl border border-slate-200 dark:border-slate-700 shadow-lg p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              {editorSaveError ? (
                <div
                  role="alert"
                  className="inline-flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{editorSaveError}</span>
                </div>
              ) : (
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {editingSlideIndex === null
                    ? 'নতুন স্লাইড সংরক্ষণ করলে তালিকায় যুক্ত হবে'
                    : `স্লাইড #${toBanglaDigits(editingSlideIndex + 1)} পরিবর্তন সংরক্ষণ`}
                </span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                data-testid="slide-editor-cancel"
                onClick={handleRequestCloseEditor}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                data-testid="slide-editor-save"
                disabled={isSaving}
                onClick={handleSaveSlideEditor}
                className="px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0d655e] text-white font-extrabold text-xs sm:text-sm shadow-sm flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? 'সংরক্ষণ হচ্ছে...' : 'স্লাইড সংরক্ষণ করুন'}</span>
              </button>
            </div>
          </div>

          {/* Shortcut "+ নতুন কুপন" Modal over the Slide Editor */}
          <CouponFormModal
            isOpen={isCouponModalOpen}
            initialCode={couponModalInitialCode}
            onClose={() => {
              setIsCouponModalOpen(false);
              setCouponModalInitialCode(undefined);
            }}
            onSave={(coupon) => handleSaveCouponFromShortcut(coupon)}
            zIndexClass="z-[60]"
            historyModalKey="offer-popup-new-coupon-modal"
          />
        </div>
      )}

      {/* In-App Confirm Dialog */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/55 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDialog(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label={confirmDialog.title}
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full shadow-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {confirmDialog.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {confirmDialog.message}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {confirmDialog.cancelLabel || 'বাতিল'}
              </button>
              <button
                type="button"
                onClick={confirmDialog.onConfirm}
                className={`px-3.5 py-2 rounded-xl text-white text-xs font-semibold cursor-pointer ${
                  confirmDialog.tone === 'danger'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-[#0F766E] hover:bg-[#0D625B]'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
