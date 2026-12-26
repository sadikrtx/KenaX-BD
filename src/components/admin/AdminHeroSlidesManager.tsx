import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  Clock,
  Copy,
  Crosshair,
  ExternalLink,
  Eye,
  GripVertical,
  Image as ImageIcon,
  Layout,
  Monitor,
  MousePointerClick,
  Palette,
  Plus,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import {
  CategoryItem,
  HeroBannerItem,
  HeroSlideType,
  HeroTextPosition,
  Product,
} from '../../types';
import { HeroSlideFrame } from '../HeroBanner';
import { BrandColorInput } from './BrandColorInput';
import {
  hasValidOwnerHeroImage,
  isDisallowedExternalHeroImage,
} from '../../utils/catalogueSanitizer';
import {
  checkHeroTextContrastWarning,
  compressAndMeasureImageDataUrl,
  describeDestination,
  detectLabelDestinationMismatch,
  getHeroSlideLifecycleStatus,
  getSlideBadgeText,
  getSlideButtonDestination,
  getSlideButtonText,
  getSlideOneLineText,
  HERO_POSITION_GRID,
  HERO_READY_TEMPLATES,
  ImageColorHarmonyAnalysis,
  inferHeroSlideType,
  KNOWN_TAG_COLLECTIONS,
  resolveMobileTextPosition,
  sampleImageBrightnessAndColor,
  toBanglaNumber,
} from '../../utils/heroAndNavHelpers';

const heroEditorialImg = new URL('../../assets/images/hero_editorial_fashion_1795335559008.jpg', import.meta.url).href;

export interface AdminHeroSlidesManagerProps {
  slides?: HeroBannerItem[];
  heroTransition?: 'fade' | 'slide' | 'zoom';
  heroRotationSeconds?: number;
  heroShowDots?: boolean;
  categories?: CategoryItem[];
  products?: Product[];
  onSave: (
    slides: HeroBannerItem[],
    extraSettings?: {
      heroTransition?: 'fade' | 'slide' | 'zoom';
      heroRotationSeconds?: number;
      heroShowDots?: boolean;
    }
  ) => Promise<void> | void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const PANEL_COLOR_PRESETS: { hex: string; labelBn: string; textMode: 'light' | 'dark' }[] = [
  { hex: '#FAF6F0', labelBn: 'ওয়ার্ম আইভরি', textMode: 'dark' },
  { hex: '#FFFFFF', labelBn: 'সাদা', textMode: 'dark' },
  { hex: '#0E6B5C', labelBn: 'ডিপ টিল', textMode: 'light' },
  { hex: '#1B1B1B', labelBn: 'গাঢ় চারকোল', textMode: 'light' },
];

const SLIDES_PER_PAGE = 8;

export const AdminHeroSlidesManager: React.FC<AdminHeroSlidesManagerProps> = ({
  slides,
  heroTransition: initialTransition = 'fade',
  heroRotationSeconds: initialRotationSeconds = 5,
  heroShowDots: initialShowDots = false,
  categories = [],
  products = [],
  onSave,
  showToast,
}) => {
  const [localSlides, setLocalSlides] = useState<HeroBannerItem[]>(() =>
    Array.isArray(slides) ? slides : []
  );
  const [transitionMode, setTransitionMode] = useState<'fade' | 'slide' | 'zoom'>(
    initialTransition || 'fade'
  );
  const [globalDurationSec, setGlobalDurationSec] = useState<number>(
    initialRotationSeconds || 5
  );
  const [showDots, setShowDots] = useState<boolean>(Boolean(initialShowDots));

  const [selectedSlideId, setSelectedSlideId] = useState<string>('');

  const [showSafeZoneGuide, setShowSafeZoneGuide] = useState<boolean>(false);
  const [focalPickMode, setFocalPickMode] = useState<boolean>(true);
  const [confirmCloseUnsaved, setConfirmCloseUnsaved] = useState<boolean>(false);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveErrorBn, setSaveErrorBn] = useState<string | null>(null);
  const [lastSavedTimeBn, setLastSavedTimeBn] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Store media picker modal state
  const [mediaPickerTarget, setMediaPickerTarget] = useState<'desktop' | 'mobile' | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<'desktop' | 'mobile' | null>(null);
  const [aspectWarnings, setAspectWarnings] = useState<{
    desktop?: string | null;
    mobile?: string | null;
  }>({});
  const [colorHarmony, setColorHarmony] = useState<ImageColorHarmonyAnalysis | null>(null);

  const desktopInputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);

  // Sync incoming slides when not dirty (including empty [] — never inject defaults)
  useEffect(() => {
    if (!isDirty && Array.isArray(slides)) {
      setLocalSlides(slides);
      if (selectedSlideId && !slides.some((s) => s.id === selectedSlideId)) {
        setSelectedSlideId('');
      }
    }
  }, [slides, isDirty, selectedSlideId]);

  useEffect(() => {
    if (!isDirty && initialTransition) {
      setTransitionMode(initialTransition);
    }
  }, [initialTransition, isDirty]);

  useEffect(() => {
    if (!isDirty) {
      setShowDots(Boolean(initialShowDots));
    }
  }, [initialShowDots, isDirty]);

  const attemptCloseSlideModal = () => {
    if (isDirty) {
      setConfirmCloseUnsaved(true);
      return;
    }
    setConfirmCloseUnsaved(false);
    setSelectedSlideId('');
  };

  const handleDiscardAndCloseModal = () => {
    setLocalSlides(Array.isArray(slides) ? slides : []);
    setTransitionMode(initialTransition || 'fade');
    setGlobalDurationSec(initialRotationSeconds || 5);
    setShowDots(Boolean(initialShowDots));
    setIsDirty(false);
    setConfirmCloseUnsaved(false);
    setSelectedSlideId('');
  };

  const activeSlideIndex = useMemo(() => {
    if (!selectedSlideId) return -1;
    return localSlides.findIndex((s) => s.id === selectedSlideId);
  }, [localSlides, selectedSlideId]);

  const currentSlide: HeroBannerItem | undefined =
    activeSlideIndex >= 0 ? localSlides[activeSlideIndex] : undefined;

  // Sample brightness & dominant color harmony whenever currentSlide.image changes
  useEffect(() => {
    let cancelled = false;
    if (!currentSlide?.image) {
      setColorHarmony(null);
      return;
    }
    sampleImageBrightnessAndColor(currentSlide.image).then((res) => {
      if (!cancelled) {
        setColorHarmony(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentSlide?.image]);

  // Plain summary counts for slides (matches storefront: active AND has owner image)
  const slideCounts = useMemo(() => {
    let imageOnlyCount = 0;
    let withTextCount = 0;
    let activeNowCount = 0;
    const now = Date.now();
    for (const s of localSlides) {
      const st = inferHeroSlideType(s);
      if (st === 'image_only') imageOnlyCount++;
      else withTextCount++;
      if (getHeroSlideLifecycleStatus(s, now).status === 'active' && hasValidOwnerHeroImage(s)) {
        activeNowCount++;
      }
    }
    return {
      total: localSlides.length,
      imageOnlyCount,
      withTextCount,
      activeNowCount,
    };
  }, [localSlides]);

  const markModified = () => {
    setIsDirty(true);
    setSaveErrorBn(null);
  };

  const updateSlideById = (slideId: string, updater: (prev: HeroBannerItem) => HeroBannerItem) => {
    setLocalSlides((prev) => prev.map((s) => (s.id === slideId ? updater(s) : s)));
    markModified();
  };

  const updateCurrentSlide = (patch: Partial<HeroBannerItem>) => {
    if (!currentSlide) return;
    updateSlideById(currentSlide.id, (prev) => {
      const next: HeroBannerItem = { ...prev, ...patch };
      // Keep legacy buttons[0] and subtitle/bengali in sync for backwards compatibility
      if (patch.buttonText !== undefined || patch.buttonLink !== undefined) {
        const text = patch.buttonText !== undefined ? patch.buttonText : getSlideButtonText(prev);
        const link =
          patch.buttonLink !== undefined ? patch.buttonLink : getSlideButtonDestination(prev);
        next.buttonText = text;
        next.buttonLink = link;
        next.buttons = text
          ? [{ id: prev.buttons?.[0]?.id || 'btn-primary', text, link, variant: 'primary' }]
          : [];
      }
      if (patch.subtitle !== undefined) {
        next.bengali = patch.subtitle;
      }
      return next;
    });
  };

  const handleCreateBlankSlide = () => {
    const nextOrder = localSlides.length + 1;
    const newSlide: HeroBannerItem = {
      id: `slide-${Date.now()}`,
      enabled: true,
      order: nextOrder,
      slideType: 'text_over_image',
      badge: '',
      title: '',
      subtitle: '',
      bengali: '',
      buttonText: '',
      buttonLink: '',
      buttonStyle: 'filled',
      textColorMode: 'light',
      overlayOpacity: 45,
      textPosition: 'center-left',
      contentAlignment: 'left',
      focalPoint: { x: 50, y: 50 },
      durationSeconds: globalDurationSec || 5,
      kenBurns: false,
      viewsCount: 0,
      clicksCount: 0,
      image: '',
      mobileImage: '',
      mediaType: 'image',
    };
    const updated = [...localSlides, newSlide];
    setLocalSlides(updated);
    setSelectedSlideId(newSlide.id);
    setCurrentPage(Math.ceil(updated.length / SLIDES_PER_PAGE));
    markModified();
    showToast?.('নতুন স্লাইড যোগ হয়েছে। আপনার নিজের ব্যানার ছবি আপলোড করে সেভ করুন।', 'info');
  };

  const handleApplyReadyTemplate = (templateId: string) => {
    const tpl = HERO_READY_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const nextOrder = localSlides.length + 1;
    const created = tpl.createSlide(nextOrder);
    const updated = [...localSlides, created];
    setLocalSlides(updated);
    setSelectedSlideId(created.id);
    setCurrentPage(Math.ceil(updated.length / SLIDES_PER_PAGE));
    markModified();
    showToast?.(
      `"${tpl.nameBn}" টেমপ্লেট যোগ হয়েছে (এখন বন্ধ আছে — ছবি ও লেখা মিলিয়ে চালু করুন)।`,
      'info'
    );
  };

  const handleDuplicateSlide = (slide: HeroBannerItem) => {
    const copy: HeroBannerItem = {
      ...slide,
      id: `slide-copy-${Date.now()}`,
      title: slide.title ? `${slide.title} (কপি)` : '',
      enabled: false,
      viewsCount: 0,
      clicksCount: 0,
      order: localSlides.length + 1,
    };
    const idx = localSlides.findIndex((s) => s.id === slide.id);
    const updated = [...localSlides];
    updated.splice(idx + 1, 0, copy);
    setLocalSlides(updated.map((s, i) => ({ ...s, order: i + 1 })));
    setSelectedSlideId(copy.id);
    markModified();
    showToast?.('স্লাইডটি ডুপ্লিকেট করা হয়েছে।', 'info');
  };

  const handleDeleteSlide = (slideId: string) => {
    const updated = localSlides
      .filter((s) => s.id !== slideId)
      .map((s, idx) => ({ ...s, order: idx + 1 }));
    setLocalSlides(updated);
    if (selectedSlideId === slideId) {
      setSelectedSlideId('');
    }
    setConfirmDeleteId(null);
    markModified();
    showToast?.(
      updated.length === 0
        ? 'সব স্লাইড মুছে ফেলা হয়েছে। সেভ করলে স্টোরে ব্র্যান্ডেড খালি হিরো দেখাবে।'
        : 'স্লাইড মুছে ফেলা হয়েছে।',
      'info'
    );
  };

  const handleMoveSlide = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= localSlides.length) return;
    const copy = [...localSlides];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    setLocalSlides(copy.map((s, idx) => ({ ...s, order: idx + 1 })));
    markModified();
  };

  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;
    const copy = [...localSlides];
    const [moved] = copy.splice(draggedIndex, 1);
    copy.splice(index, 0, moved);
    setLocalSlides(copy.map((s, idx) => ({ ...s, order: idx + 1 })));
    setDraggedIndex(index);
    markModified();
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
  };

  const handleImageFileUpload = async (file: File, slot: 'desktop' | 'mobile') => {
    if (!currentSlide) return;
    if (!file.type.startsWith('image/')) {
      showToast?.('অনুগ্রহ করে একটি সঠিক ছবির ফাইল (JPG, PNG, WebP) দিন।', 'error');
      return;
    }

    setUploadingSlot(slot);
    try {
      const rawDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('ছবি পড়া যায়নি'));
        reader.readAsDataURL(file);
      });

      const compressed = await compressAndMeasureImageDataUrl(rawDataUrl, file.size, {
        slot,
        maxWidth: slot === 'mobile' ? 900 : 1600,
        quality: 0.82,
      });

      setAspectWarnings((prev) => ({ ...prev, [slot]: compressed.aspectWarning }));

      // Sample brightness & dominant color if desktop image
      let harmonyPatch: Partial<HeroBannerItem> = {};
      if (slot === 'desktop') {
        const harmony = await sampleImageBrightnessAndColor(compressed.dataUrl);
        setColorHarmony(harmony);
        if (currentSlide.overlayOpacity === undefined) {
          harmonyPatch.overlayOpacity = harmony.suggestedOverlayOpacity;
        }
        harmonyPatch.sampledPanelColor = harmony.dominantPanelHex;
      }

      const prevCompression = currentSlide.compressionInfo || {};
      updateCurrentSlide({
        ...(slot === 'desktop'
          ? { image: compressed.dataUrl }
          : { mobileImage: compressed.dataUrl }),
        ...harmonyPatch,
        compressionInfo: {
          ...prevCompression,
          [slot]: {
            beforeKb: compressed.beforeKb,
            afterKb: compressed.afterKb,
            width: compressed.width,
            height: compressed.height,
          },
        },
      });

      showToast?.(
        `${slot === 'desktop' ? 'ডেস্কটপ' : 'মোবাইল'} ছবি ওয়েবের জন্য অপ্টিমাইজ করা হয়েছে (${toBanglaNumber(
          compressed.beforeKb
        )} KB → ${toBanglaNumber(compressed.afterKb)} KB)।`,
        'success'
      );
    } catch {
      showToast?.('ছবি আপলোড করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleSaveAndPublish = async () => {
    setIsSaving(true);
    setSaveErrorBn(null);
    try {
      const normalized = localSlides.map((s, idx) => ({
        ...s,
        order: idx + 1,
        slideType: inferHeroSlideType(s),
      }));
      await onSave(normalized, {
        heroTransition: transitionMode,
        heroRotationSeconds: globalDurationSec,
        heroShowDots: showDots,
      });
      const nowStr = new Date().toLocaleTimeString('bn-BD', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setLastSavedTimeBn(nowStr);
      setIsDirty(false);
      showToast?.('হিরো স্লাইড সেভ ও স্টোরফ্রন্টে প্রকাশ করা হয়েছে।', 'success');
    } catch {
      const errMsg =
        'সেভ করতে সমস্যা হয়েছে। আপনার লেখা পরিবর্তনগুলো অক্ষত আছে — ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।';
      setSaveErrorBn(errMsg);
      showToast?.(errMsg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Pagination for slide list when 10+ slides exist
  const totalPages = Math.max(1, Math.ceil(localSlides.length / SLIDES_PER_PAGE));
  const paginatedSlides = useMemo(() => {
    const start = (currentPage - 1) * SLIDES_PER_PAGE;
    return localSlides.slice(start, start + SLIDES_PER_PAGE).map((slide, idx) => ({
      slide,
      absoluteIndex: start + idx,
    }));
  }, [localSlides, currentPage]);

  // Derived fields for currentSlide
  const currentSlideType: HeroSlideType = currentSlide
    ? inferHeroSlideType(currentSlide)
    : 'text_over_image';
  const currentFocal = currentSlide?.focalPoint || { x: 50, y: 50 };
  const currentTextPos: HeroTextPosition = currentSlide?.textPosition || 'center-left';
  const mobileSanity = resolveMobileTextPosition(currentTextPos, currentFocal);
  const currentButtonText = currentSlide ? getSlideButtonText(currentSlide) : '';
  const currentDestinationRaw = currentSlide ? getSlideButtonDestination(currentSlide) : 'shop';
  const parsedDestination = describeDestination(currentDestinationRaw, categories, products);
  const destinationMismatchWarning = currentSlide
    ? detectLabelDestinationMismatch(
        currentButtonText || currentSlide.title,
        currentDestinationRaw,
        categories,
        products
      )
    : null;
  const contrastWarning = currentSlide
    ? checkHeroTextContrastWarning(currentSlide, colorHarmony?.brightness ?? 155)
    : null;

  const handleDestinationKindChange = (newKind: string) => {
    if (newKind === 'home') {
      updateCurrentSlide({ buttonLink: 'home' });
    } else if (newKind === 'shop') {
      updateCurrentSlide({ buttonLink: 'shop' });
    } else if (newKind === 'category') {
      const firstCat = categories[0]?.name || 'Fashion';
      updateCurrentSlide({ buttonLink: `category:${firstCat}` });
    } else if (newKind === 'product') {
      const firstProd = products[0]?.id || '';
      updateCurrentSlide({ buttonLink: `product:${firstProd}` });
    } else if (newKind === 'tag') {
      updateCurrentSlide({ buttonLink: 'tag:Flash Sale' });
    } else if (newKind === 'custom') {
      updateCurrentSlide({ buttonLink: 'custom:track' });
    }
  };

  // Collect store media gallery from products + default editorial banner
  const storeMediaGallery = useMemo(() => {
    const items: { label: string; url: string }[] = [
      { label: 'KenaX BD এডিটোরিয়াল ব্যানার', url: heroEditorialImg },
    ];
    const seen = new Set<string>([heroEditorialImg]);
    for (const p of products) {
      const img = p.image || p.images?.[0];
      if (img && !seen.has(img)) {
        seen.add(img);
        items.push({ label: p.name, url: img });
      }
      if (items.length >= 24) break;
    }
    return items;
  }, [products]);

  return (
    <div className="space-y-6">
      {/* Top Header Strip: Plain Counts + U3 Hero Transition + Truthful Save State + Publish Button */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">হিরো স্লাইড</h2>
              {/* Truthful Save State Badge */}
              {isDirty ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                  অসেভ করা পরিবর্তন আছে
                </span>
              ) : lastSavedTimeBn ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-teal-50 text-[#0F766E] border border-teal-200">
                  <Check className="w-3.5 h-3.5" />
                  সেভ হয়েছে · {lastSavedTimeBn}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200">
                  সব পরিবর্তন সংরক্ষিত
                </span>
              )}

              {/* Direct link to inspect live storefront after save */}
              <a
                href="/?view=home"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline px-2 py-1 rounded-lg hover:bg-teal-50/70 transition-colors"
              >
                <span>স্টোরফ্রন্টে দেখুন</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {/* Plain count line for slides */}
            <p className="text-xs sm:text-sm font-medium text-slate-600">
              মোট স্লাইড {toBanglaNumber(slideCounts.total)} · ছবির স্লাইড{' '}
              {toBanglaNumber(slideCounts.imageOnlyCount)} · লেখাসহ{' '}
              {toBanglaNumber(slideCounts.withTextCount)} · স্টোরফ্রন্টে চলছে{' '}
              {toBanglaNumber(slideCounts.activeNowCount)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Hero Pagination Dots Toggle ("স্লাইড ডট দেখান") */}
            <label
              data-testid="hero-show-dots-toggle"
              className="min-h-[40px] inline-flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 cursor-pointer select-none"
            >
              <span className="text-xs font-semibold text-slate-700">স্লাইড ডট দেখান</span>
              <input
                type="checkbox"
                checked={showDots}
                onChange={(e) => {
                  setShowDots(e.target.checked);
                  markModified();
                }}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all relative peer-checked:bg-[#0F766E]" />
              <span className="text-[11px] font-bold text-slate-700">
                {showDots ? 'চালু' : 'বন্ধ'}
              </span>
            </label>

            {/* U3: Hero-Level Transition Picker */}
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
              <span className="text-xs font-semibold text-slate-600 px-2">স্লাইড বদল:</span>
              {(
                [
                  { id: 'fade', labelBn: 'ফেড' },
                  { id: 'slide', labelBn: 'স্লাইড' },
                  { id: 'zoom', labelBn: 'হালকা জুম' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTransitionMode(t.id);
                    markModified();
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    transitionMode === t.id
                      ? 'bg-[#0F766E] text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  {t.labelBn}
                </button>
              ))}
            </div>

            {/* ONE Primary Save & Publish Button */}
            <button
              type="button"
              onClick={handleSaveAndPublish}
              disabled={isSaving}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0d645d] disabled:opacity-60 text-white text-sm font-semibold shadow-xs transition-all cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'সেভ হচ্ছে...' : 'সেভ ও প্রকাশ করুন'}</span>
            </button>
          </div>
        </div>

        {saveErrorBn && (
          <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-medium flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{saveErrorBn}</span>
          </div>
        )}
      </div>

      {/* §1 Slide List + "+ নতুন স্লাইড" (Marigold #F2A007) + U5 Ready Templates */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">স্লাইড তালিকা</h3>

          <button
            type="button"
            onClick={handleCreateBlankSlide}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#F2A007] hover:bg-[#d98e06] text-slate-950 text-sm font-bold shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
            <span>নতুন স্লাইড</span>
          </button>
        </div>

        {/* 4 One-Tap Ready Templates with Visual Layout Thumbnails */}
        <div className="bg-[#FFF9EC] border border-[#F2A007]/30 rounded-xl p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Sparkles className="w-3.5 h-3.5 text-[#F2A007]" />
            <span>রেডি টেমপ্লেট (এক ক্লিকে যোগ করুন):</span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {HERO_READY_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleApplyReadyTemplate(tpl.id)}
                className="group text-left rounded-xl bg-white hover:bg-teal-50/70 border border-slate-200 hover:border-[#0F766E] p-2.5 transition-all cursor-pointer flex items-center gap-2.5"
              >
                {/* Miniature visual thumbnail */}
                <div className="w-14 h-10 rounded-lg overflow-hidden border border-slate-200 bg-[#0E6B5C] shrink-0 relative">
                  {tpl.id === 'new_collection' ? (
                    <div className="w-full h-full grid grid-cols-2">
                      <div className="bg-[#FAF6F0] flex flex-col justify-center gap-1 p-1">
                        <span className="h-1 w-4 bg-slate-700 rounded" />
                        <span className="h-1 w-3 bg-[#0E6B5C] rounded" />
                      </div>
                      <img src={heroEditorialImg} alt="" className="w-full h-full object-cover" />
                    </div>
                  ) : tpl.id === 'image_only' ? (
                    <img src={heroEditorialImg} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <>
                      <img src={heroEditorialImg} alt="" className="w-full h-full object-cover opacity-80" />
                      <div className="absolute inset-0 bg-slate-900/40 flex flex-col justify-center p-1.5 gap-1">
                        <span
                          className={`h-1 w-5 rounded ${
                            tpl.id === 'flash_sale' ? 'bg-[#F2A007]' : 'bg-white'
                          }`}
                        />
                        <span className="h-1 w-3 bg-white/75 rounded" />
                      </div>
                    </>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 group-hover:text-[#0F766E] truncate">
                    {tpl.nameBn}
                  </div>
                  <div className="text-[10px] font-medium text-slate-500 truncate">{tpl.tagBn}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Slide Cards Grid/List */}
        {localSlides.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center mx-auto">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <p className="text-sm font-bold text-slate-900">কোনো হিরো স্লাইড যোগ করা হয়নি</p>
              <p className="text-xs text-slate-600 leading-relaxed">
                স্টোরের হোমপেজে এখন পরিষ্কার ব্র্যান্ডেড হিরো দেখাচ্ছে। কোনো পণ্যের ছবি স্বয়ংক্রিয়ভাবে হিরো স্লাইডারে আসবে না — আপনার নিজের ব্যানার ছবি যোগ করতে নিচে ক্লিক করুন।
              </p>
            </div>
            <button
              type="button"
              onClick={handleCreateBlankSlide}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0d645d] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>প্রথম হিরো স্লাইড যোগ করুন</span>
            </button>
          </div>
        ) : (
        <div className="space-y-2.5">
          {paginatedSlides.map(({ slide, absoluteIndex }) => {
            const isSelected = slide.id === currentSlide?.id;
            const lifecycle = getHeroSlideLifecycleStatus(slide);
            const sType = inferHeroSlideType(slide);
            const displayHeadline =
              sType === 'image_only'
                ? 'শুধু ছবি'
                : (slide.title || '').trim() || 'শিরোনামহীন স্লাইড';
            const views = slide.viewsCount ?? 0;
            const clicks = slide.clicksCount ?? 0;
            const isEnabled = slide.enabled !== false;

            return (
              <div
                key={slide.id}
                draggable
                onDragStart={() => handleDragStart(absoluteIndex)}
                onDragOver={(e) => handleDragOver(e, absoluteIndex)}
                onDragEnd={handleDragEnd}
                onClick={() => setSelectedSlideId(slide.id)}
                className={`group rounded-xl border p-3 sm:p-3.5 transition-all cursor-pointer ${
                  isSelected
                    ? 'border-[#0F766E] bg-teal-50/35 ring-2 ring-[#0F766E]/15'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  {/* Left: Drag Handle + Order # + Thumbnail + Headline + Status Chip + Stats */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="flex flex-col items-center gap-0.5 text-slate-400 hover:text-slate-700 cursor-grab"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label="উপরে নিন"
                        disabled={absoluteIndex === 0}
                        onClick={() => handleMoveSlide(absoluteIndex, 'up')}
                        className="min-w-[32px] min-h-[28px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1 hover:text-[#0F766E] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <GripVertical className="w-4 h-4" />
                      <button
                        type="button"
                        aria-label="নিচে নিন"
                        disabled={absoluteIndex === localSlides.length - 1}
                        onClick={() => handleMoveSlide(absoluteIndex, 'down')}
                        className="min-w-[32px] min-h-[28px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1 hover:text-[#0F766E] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-100 text-slate-800 text-xs font-bold shrink-0">
                      #{toBanglaNumber(absoluteIndex + 1)}
                    </span>

                    {/* Real Thumbnail with Deep Teal fallback */}
                    {(() => {
                      const hasValidSlideImg = Boolean(slide.image && !isDisallowedExternalHeroImage(slide.image));
                      return (
                        <div className="w-16 h-11 sm:w-20 sm:h-12 rounded-lg overflow-hidden bg-[#0F766E] border border-slate-200 shrink-0 relative">
                          {hasValidSlideImg ? (
                            <img
                              src={slide.image}
                              alt={displayHeadline}
                              style={{
                                objectPosition: `${slide.focalPoint?.x ?? 50}% ${
                                  slide.focalPoint?.y ?? 50
                                }%`,
                              }}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center text-white/90 px-1 text-center">
                              <ImageIcon className="w-3.5 h-3.5 mb-0.5" />
                              <span className="text-[9px] leading-tight font-bold">ছবি বাকি</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-slate-900 truncate max-w-[240px] sm:max-w-[340px]">
                          {displayHeadline}
                        </p>
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${lifecycle.chipClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${lifecycle.dotClass}`} />
                          {lifecycle.labelBn}
                        </span>
                        {(!slide.image || isDisallowedExternalHeroImage(slide.image)) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            hero ছবি বাকি
                          </span>
                        )}
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-600">
                          {sType === 'image_only'
                            ? 'শুধু ছবি'
                            : sType === 'text_beside_image'
                            ? 'পাশে লেখা'
                            : 'ছবির উপর লেখা'}
                        </span>
                      </div>

                      {/* U7: Honest per-slide views & button clicks */}
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500 font-medium">
                        <span className="inline-flex items-center gap-1">
                          <Eye className="w-3.5 h-3.5 text-slate-400" />
                          দেখা হয়েছে {toBanglaNumber(views)}
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <MousePointerClick className="w-3.5 h-3.5 text-slate-400" />
                          বাটনে ক্লিক {toBanglaNumber(clicks)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Active Switch + Edit / Duplicate / Delete */}
                  <div
                    className="flex flex-wrap items-center justify-end gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <label className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-2 cursor-pointer select-none mr-1">
                      <input
                        type="checkbox"
                        checked={isEnabled}
                        onChange={(e) =>
                          updateSlideById(slide.id, (prev) => ({
                            ...prev,
                            enabled: e.target.checked,
                          }))
                        }
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all relative peer-checked:bg-[#0F766E]" />
                      <span className="text-xs font-semibold text-slate-700">
                        {isEnabled ? 'চালু' : 'বন্ধ'}
                      </span>
                    </label>

                    <button
                      type="button"
                      onClick={() => setSelectedSlideId(slide.id)}
                      className={`min-h-[44px] sm:min-h-[34px] px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      সম্পাদনা
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDuplicateSlide(slide)}
                      title="ডুপ্লিকেট করুন"
                      aria-label="ডুপ্লিকেট করুন"
                      className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center p-2 sm:p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                    </button>

                    {confirmDeleteId === slide.id ? (
                      <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1 min-h-[44px] sm:min-h-0">
                        <button
                          type="button"
                          onClick={() => handleDeleteSlide(slide.id)}
                          className="text-xs font-bold text-rose-700 hover:underline px-1 cursor-pointer"
                        >
                          নিশ্চিত মুছুন
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-slate-500 hover:text-slate-800 p-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(slide.id)}
                        title="মুছুন"
                        aria-label="মুছুন"
                        className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center p-2 sm:p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 border border-slate-200 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        )}

        {/* Clean Pagination when > 8 slides */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs font-semibold text-slate-600">
            <span>
              পৃষ্ঠা {toBanglaNumber(currentPage)} / {toBanglaNumber(totalPages)}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                আগের পৃষ্ঠা
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                পরের পৃষ্ঠা
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Responsive Slide Editor Modal / Sheet — ONLY opens for the clicked slide */}
      {currentSlide && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/60 backdrop-blur-xs md:p-5"
          onClick={attemptCloseSlideModal}
        >
          <div
            className="w-full md:max-w-7xl bg-[#F8FAFC] rounded-t-2xl md:rounded-2xl border border-slate-200 shadow-2xl h-[92vh] md:max-h-[90vh] flex flex-col overflow-hidden relative"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Unsaved Changes Confirmation Guard */}
            {confirmCloseUnsaved && (
              <div
                data-testid="hero-unsaved-close-confirm"
                className="absolute inset-0 z-40 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
              >
                <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-sm font-bold text-slate-900">
                        সংরক্ষণ না করা পরিবর্তন আছে
                      </h4>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        আপনি কি সেভ না করেই স্লাইড এডিটর বন্ধ করতে চান? তাহলে সাম্প্রতিক পরিবর্তনগুলো হারিয়ে যাবে।
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setConfirmCloseUnsaved(false)}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      ফিরে যান
                    </button>
                    <button
                      type="button"
                      onClick={handleDiscardAndCloseModal}
                      className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                    >
                      পরিবর্তন বাদ দিন
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="bg-white px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-xs font-bold shrink-0">
                  #{toBanglaNumber(activeSlideIndex + 1)}
                </span>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {(currentSlide.title || '').trim() || 'স্লাইড সম্পাদনা'}
                </h3>
                {isDirty && (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                    অসেভ করা পরিবর্তন
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    await handleSaveAndPublish();
                  }}
                  disabled={isSaving}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0d645d] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
                </button>
                <button
                  type="button"
                  onClick={attemptCloseSlideModal}
                  aria-label="বন্ধ করুন"
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* LEFT PANE: 3 Calm Steps on One Screen */}
                <div className="lg:col-span-7 space-y-6">
                  {/* STEP (১) ছবি */}
                  <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-lg bg-[#0F766E] text-white text-xs font-bold flex items-center justify-center">
                          ১
                        </span>
                        <h3 className="text-base font-bold text-slate-900">
                          ছবি (স্লাইড #{toBanglaNumber(activeSlideIndex + 1)})
                        </h3>
                      </div>
                    </div>

              {/* Hidden File Inputs */}
              <input
                ref={desktopInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImageFileUpload(file, 'desktop');
                  e.target.value = '';
                }}
              />
              <input
                ref={mobileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImageFileUpload(file, 'mobile');
                  e.target.value = '';
                }}
              />

              {/* Desktop & Mobile Dropzones Side-by-Side */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Desktop Image Slot (1600x700) */}
                <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/60 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Monitor className="w-3.5 h-3.5 text-[#0F766E]" />
                      ডেস্কটপ ছবি
                    </label>
                    <span className="text-[11px] font-medium text-slate-500">
                      প্রস্তাবিত ১৬০০×৭০০
                    </span>
                  </div>

                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleImageFileUpload(file, 'desktop');
                    }}
                    onClick={() => desktopInputRef.current?.click()}
                    className="relative h-32 rounded-xl overflow-hidden border-2 border-dashed border-slate-300 hover:border-[#0F766E] bg-white flex flex-col items-center justify-center cursor-pointer group transition-colors"
                  >
                    {currentSlide.image && !isDisallowedExternalHeroImage(currentSlide.image) ? (
                      <>
                        <img
                          src={currentSlide.image}
                          alt="ডেস্কটপ প্রিভিউ"
                          style={{
                            objectPosition: `${currentFocal.x}% ${currentFocal.y}%`,
                          }}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-semibold gap-1.5">
                          <Upload className="w-4 h-4" />
                          <span>নতুন ছবি আপলোড করুন</span>
                        </div>
                      </>
                    ) : (
                      <div className="text-center p-3">
                        <Upload className="w-6 h-6 text-[#0F766E] mx-auto mb-1" />
                        <p className="text-xs font-bold text-amber-800 mb-0.5">hero ছবি বাকি</p>
                        <p className="text-[11px] font-medium text-slate-600">
                          স্টোর মিডিয়া বা নিজের পণ্যের ছবি আপলোড করুন
                        </p>
                      </div>
                    )}
                  </div>

                  {uploadingSlot === 'desktop' && (
                    <p className="text-xs font-semibold text-[#0F766E]">
                      ছবি রিসাইজ ও কম্প্রেস হচ্ছে...
                    </p>
                  )}

                  {currentSlide.compressionInfo?.desktop && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-[#0F766E] text-[11px] font-semibold">
                      <Check className="w-3 h-3" />
                      <span>
                        ওয়েব অপ্টিমাইজড:{' '}
                        {toBanglaNumber(currentSlide.compressionInfo.desktop.beforeKb)} KB →{' '}
                        {toBanglaNumber(currentSlide.compressionInfo.desktop.afterKb)} KB
                      </span>
                    </div>
                  )}

                  {aspectWarnings.desktop && (
                    <p className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
                      {aspectWarnings.desktop}
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => desktopInputRef.current?.click()}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold cursor-pointer"
                    >
                      ফাইল আপলোড
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaPickerTarget('desktop')}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#0F766E] border border-teal-200 text-xs font-semibold cursor-pointer"
                    >
                      স্টোর মিডিয়া
                    </button>
                    {currentSlide.image && !isDisallowedExternalHeroImage(currentSlide.image) && (
                      <button
                        type="button"
                        onClick={() => updateCurrentSlide({ image: '' })}
                        title="ছবি সরান"
                        aria-label="ডেস্কটপ ছবি সরান"
                        className="py-1.5 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer"
                      >
                        মুছুন
                      </button>
                    )}
                  </div>
                </div>

                {/* Mobile Image Slot (900x1200 optional) */}
                <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/60 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-[#0F766E]" />
                      মোবাইলের ছবি (ঐচ্ছিক)
                    </label>
                    <span className="text-[11px] font-medium text-slate-500">
                      প্রস্তাবিত ৯০০×১২০০
                    </span>
                  </div>

                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleImageFileUpload(file, 'mobile');
                    }}
                    onClick={() => mobileInputRef.current?.click()}
                    className="relative h-32 rounded-xl overflow-hidden border-2 border-dashed border-slate-300 hover:border-[#0F766E] bg-white flex flex-col items-center justify-center cursor-pointer group transition-colors"
                  >
                    {currentSlide.mobileImage ? (
                      <>
                        <img
                          src={currentSlide.mobileImage}
                          alt="মোবাইল প্রিভিউ"
                          style={{
                            objectPosition: `${currentFocal.x}% ${currentFocal.y}%`,
                          }}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-semibold gap-1.5">
                          <Upload className="w-4 h-4" />
                          <span>মোবাইল ছবি বদলান</span>
                        </div>
                      </>
                    ) : (
                      <div className="text-center p-3">
                        <Upload className="w-6 h-6 text-slate-400 mx-auto mb-1" />
                        <p className="text-xs font-semibold text-slate-600">
                          না দিলে ডেস্কটপ ছবি ফোকাস অনুযায়ী দেখাবে
                        </p>
                      </div>
                    )}
                  </div>

                  {uploadingSlot === 'mobile' && (
                    <p className="text-xs font-semibold text-[#0F766E]">
                      মোবাইল ছবি রিসাইজ ও কম্প্রেস হচ্ছে...
                    </p>
                  )}

                  {currentSlide.compressionInfo?.mobile && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-[#0F766E] text-[11px] font-semibold">
                      <Check className="w-3 h-3" />
                      <span>
                        ওয়েব অপ্টিমাইজড:{' '}
                        {toBanglaNumber(currentSlide.compressionInfo.mobile.beforeKb)} KB →{' '}
                        {toBanglaNumber(currentSlide.compressionInfo.mobile.afterKb)} KB
                      </span>
                    </div>
                  )}

                  {aspectWarnings.mobile && (
                    <p className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
                      {aspectWarnings.mobile}
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => mobileInputRef.current?.click()}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold cursor-pointer"
                    >
                      ফাইল আপলোড
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaPickerTarget('mobile')}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#0F766E] border border-teal-200 text-xs font-semibold cursor-pointer"
                    >
                      স্টোর মিডিয়া
                    </button>
                    {currentSlide.mobileImage && (
                      <button
                        type="button"
                        data-testid="hero-mobile-image-delete"
                        onClick={() => updateCurrentSlide({ mobileImage: '' })}
                        title="মোবাইল ছবি সরান"
                        aria-label="মোবাইল ছবি সরান"
                        className="py-1.5 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer"
                      >
                        মুছুন
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Per-Device Crop Zoom + Image Alt Text */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                    <span>ডেস্কটপ জুম</span>
                    <span className="text-[#0F766E]">
                      {toBanglaNumber((currentSlide.cropZoom || 1).toFixed(2))}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={1.8}
                    step={0.05}
                    value={currentSlide.cropZoom ?? 1}
                    onChange={(e) =>
                      updateCurrentSlide({ cropZoom: Number(e.target.value) })
                    }
                    className="w-full accent-[#0F766E] cursor-pointer"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                    <span>মোবাইল জুম</span>
                    <span className="text-[#0F766E]">
                      {toBanglaNumber((currentSlide.mobileCropZoom || 1).toFixed(2))}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={1.8}
                    step={0.05}
                    value={currentSlide.mobileCropZoom ?? 1}
                    onChange={(e) =>
                      updateCurrentSlide({ mobileCropZoom: Number(e.target.value) })
                    }
                    className="w-full accent-[#0F766E] cursor-pointer"
                  />
                </div>

                <div className="sm:col-span-2 pt-1">
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    ছবির বর্ণনা / Alt Text (গুগল ও স্ক্রিন-রিডারের জন্য, ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={currentSlide.altText || ''}
                    onChange={(e) => updateCurrentSlide({ altText: e.target.value })}
                    placeholder="যেমন: ঈদের পাঞ্জাবি ও শাড়ির নতুন কালেকশন ব্যানার"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white focus:border-[#0F766E] focus:outline-none text-xs text-slate-900"
                  />
                </div>
              </div>

              {/* Focal Point Control (ছবির ফোকাস) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Crosshair className="w-4 h-4 text-[#0F766E]" />
                    <span className="text-xs font-bold text-slate-900">
                      ছবির ফোকাস ({toBanglaNumber(currentFocal.x)}% ×{' '}
                      {toBanglaNumber(currentFocal.y)}%)
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    ডানপাশের প্রিভিউ ছবিতে ট্যাপ বা টেনে ফোকাস ঠিক করুন — মূল বিষয় মোবাইলেও কেটে যাবে না।
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setFocalPickMode((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      focalPickMode
                        ? 'bg-[#F2A007] text-slate-950 border-[#F2A007] shadow-xs'
                        : 'bg-white text-slate-800 border-slate-300 hover:border-[#0F766E]'
                    }`}
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>
                      {focalPickMode ? 'ড্র্যাগ ফোকাস চালু' : 'ফোকাস পিকার চালু করুন'}
                    </span>
                  </button>
                  {(currentFocal.x !== 50 || currentFocal.y !== 50) && (
                    <button
                      type="button"
                      onClick={() => updateCurrentSlide({ focalPoint: { x: 50, y: 50 } })}
                      className="px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/70 cursor-pointer"
                    >
                      মাঝখানে রিসেট
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* STEP (২) লেখা ও বাটন */}
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-lg bg-[#0F766E] text-white text-xs font-bold flex items-center justify-center">
                    ২
                  </span>
                  <h3 className="text-base font-bold text-slate-900">লেখা ও বাটন</h3>
                </div>
              </div>

              {/* ধরন (Slide Type) — Clean Option Cards without subtitles */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800">স্লাইডের ধরন</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        id: 'image_only',
                        titleBn: 'শুধু ছবি',
                      },
                      {
                        id: 'text_over_image',
                        titleBn: 'ছবির উপর লেখা',
                      },
                      {
                        id: 'text_beside_image',
                        titleBn: 'পাশে লেখা',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = currentSlideType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateCurrentSlide({ slideType: opt.id })}
                        className={`min-h-[44px] text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                          active
                            ? 'border-[#0F766E] bg-teal-50/50 ring-2 ring-[#0F766E]/15'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <span className="text-xs font-bold text-slate-900">{opt.titleBn}</span>
                        {active && <Check className="w-4 h-4 text-[#0F766E] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* When 'image_only' is selected, ALL text/overlay/button-text fields collapse away! */}
              {currentSlideType === 'image_only' ? (
                <div className="rounded-xl bg-[#FFF9EC] border border-[#F2A007]/30 p-4 space-y-3">
                  <p className="text-xs font-semibold text-slate-800">
                    "শুধু ছবি" মোড চালু আছে — ছবির উপর কোনো অতিরিক্ত লেখা বা বাটন দেখানো হবে না।
                  </p>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700">
                      ছবিতে ক্লিক করলে কোথায় যাবে (ঐচ্ছিক)
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'shop', labelBn: 'শপ (সব পণ্য)' },
                          { id: 'home', labelBn: 'হোম পেজ' },
                          { id: 'category', labelBn: 'নির্দিষ্ট ক্যাটাগরি' },
                          { id: 'product', labelBn: 'নির্দিষ্ট প্রোডাক্ট' },
                          { id: 'tag', labelBn: 'ট্যাগ কালেকশন' },
                          { id: 'custom', labelBn: 'কাস্টম লিংক' },
                        ] as const
                      ).map((k) => (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => handleDestinationKindChange(k.id)}
                          className={`px-3 py-2 rounded-lg text-xs font-semibold border text-left cursor-pointer ${
                            parsedDestination.kind === k.id
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {k.labelBn}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                /* Text & Button Controls for 'text_over_image' and 'text_beside_image' */
                <div className="space-y-5">
                  {/* T1: Overlay Darkness Slider (0-100%) for 'text_over_image' */}
                  {currentSlideType === 'text_over_image' && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-bold text-slate-800">
                          ছবির উপর অন্ধকার ওভারলে ({toBanglaNumber(currentSlide.overlayOpacity ?? 45)}%)
                        </label>
                        {colorHarmony && (
                          <button
                            type="button"
                            onClick={() =>
                              updateCurrentSlide({
                                overlayOpacity: colorHarmony.suggestedOverlayOpacity,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#0F766E] border border-teal-200 text-[11px] font-semibold cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>
                              ছবির উজ্জ্বলতা অনুযায়ী প্রস্তাবিত:{' '}
                              {toBanglaNumber(colorHarmony.suggestedOverlayOpacity)}%
                            </span>
                          </button>
                        )}
                      </div>

                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={currentSlide.overlayOpacity ?? 45}
                        onChange={(e) =>
                          updateCurrentSlide({ overlayOpacity: Number(e.target.value) })
                        }
                        className="w-full accent-[#0F766E] cursor-pointer"
                      />

                      <div className="flex justify-between text-[11px] text-slate-500 font-medium">
                        <span>০% (কোনো ওভারলে নেই)</span>
                        <span>৫০% (মাঝারি)</span>
                        <span>১০০% (সম্পূর্ণ গাঢ়)</span>
                      </div>

                      {contrastWarning && (
                        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <span>{contrastWarning}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* U6: Panel Side & Colour Harmony for 'text_beside_image' */}
                  {currentSlideType === 'text_beside_image' && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <span className="text-xs font-bold text-slate-800">
                          লেখার প্যানেলের অবস্থান
                        </span>
                        <div className="inline-flex rounded-xl bg-white p-1 border border-slate-200">
                          {(
                            [
                              { id: 'left', labelBn: 'বামে প্যানেল' },
                              { id: 'right', labelBn: 'ডানে প্যানেল' },
                            ] as const
                          ).map((side) => (
                            <button
                              key={side.id}
                              type="button"
                              onClick={() => updateCurrentSlide({ panelSide: side.id })}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                                (currentSlide.panelSide || 'left') === side.id
                                  ? 'bg-[#0F766E] text-white'
                                  : 'text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {side.labelBn}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <Palette className="w-3.5 h-3.5 text-[#0F766E]" />
                          প্যানেলের রঙ (ছবির রঙের সাথে মিল রেখে প্রস্তাবিত)
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {colorHarmony?.dominantPanelHex && (
                            <button
                              type="button"
                              onClick={() =>
                                updateCurrentSlide({
                                  panelColor: colorHarmony.dominantPanelHex,
                                  textColorMode: 'dark',
                                })
                              }
                              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                                currentSlide.panelColor === colorHarmony.dominantPanelHex
                                  ? 'border-[#0F766E] ring-2 ring-[#0F766E]/20 bg-white'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                              }`}
                            >
                              <span
                                style={{ backgroundColor: colorHarmony.dominantPanelHex }}
                                className="w-4 h-4 rounded-full border border-slate-300"
                              />
                              <span>{colorHarmony.dominantLabelBn}</span>
                            </button>
                          )}

                          {PANEL_COLOR_PRESETS.map((preset) => (
                            <button
                              key={preset.hex}
                              type="button"
                              onClick={() =>
                                updateCurrentSlide({
                                  panelColor: preset.hex,
                                  textColorMode: preset.textMode,
                                })
                              }
                              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                                (currentSlide.panelColor || '#FAF6F0') === preset.hex
                                  ? 'border-[#0F766E] ring-2 ring-[#0F766E]/20 bg-white'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                              }`}
                            >
                              <span
                                style={{ backgroundColor: preset.hex }}
                                className="w-4 h-4 rounded-full border border-slate-300"
                              />
                              <span>{preset.labelBn}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* T2: 3x3 Text Position Pad + Text Alignment + T3 Mobile 360px Sanity Notice */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 p-4">
                    {currentSlideType === 'text_over_image' && (
                      <div className="space-y-2">
                        <label className="block text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <Layout className="w-3.5 h-3.5 text-[#0F766E]" />
                          ছবির উপর লেখার জায়গা (৩×৩ গ্রিড)
                        </label>
                        <div className="grid grid-cols-3 gap-1.5 max-w-[240px]">
                          {HERO_POSITION_GRID.map((cell) => {
                            const active = currentTextPos === cell.id;
                            return (
                              <button
                                key={cell.id}
                                type="button"
                                onClick={() => updateCurrentSlide({ textPosition: cell.id })}
                                className={`py-2 px-1.5 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                                  active
                                    ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {cell.labelBn}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="space-y-3">
                      {/* Text Alignment: বাম / মাঝ / ডান */}
                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <Type className="w-3.5 h-3.5 text-[#0F766E]" />
                          লেখার অ্যালাইনমেন্ট
                        </label>
                        <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                          {(
                            [
                              { id: 'left', labelBn: 'বাম' },
                              { id: 'center', labelBn: 'মাঝ' },
                              { id: 'right', labelBn: 'ডান' },
                            ] as const
                          ).map((al) => (
                            <button
                              key={al.id}
                              type="button"
                              onClick={() => updateCurrentSlide({ contentAlignment: al.id })}
                              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                                (currentSlide.contentAlignment || 'left') === al.id
                                  ? 'bg-[#0F766E] text-white shadow-xs'
                                  : 'text-slate-700 hover:bg-white'
                              }`}
                            >
                              {al.labelBn}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* U1: Text Colour per slide (সাদা / গাঢ় + কাস্টম রং) */}
                      <div className="space-y-2">
                        <label className="block text-xs font-bold text-slate-800">
                          লেখার রঙ
                        </label>
                        <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                          {(
                            [
                              { id: 'light', labelBn: 'সাদা (হালকা)' },
                              { id: 'dark', labelBn: 'গাঢ় (চারকোল)' },
                            ] as const
                          ).map((tc) => (
                            <button
                              key={tc.id}
                              type="button"
                              onClick={() =>
                                updateCurrentSlide({ textColorMode: tc.id, customTextColor: '' })
                              }
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                                !currentSlide.customTextColor &&
                                (currentSlide.textColorMode ||
                                  (currentSlideType === 'text_beside_image' ? 'dark' : 'light')) ===
                                  tc.id
                                  ? 'bg-[#0F766E] text-white shadow-xs'
                                  : 'text-slate-700 hover:bg-white'
                              }`}
                            >
                              {tc.labelBn}
                            </button>
                          ))}
                        </div>
                        <BrandColorInput
                          label="কাস্টম লেখার রং"
                          value={currentSlide.customTextColor || ''}
                          defaultValue={
                            (currentSlide.textColorMode ||
                              (currentSlideType === 'text_beside_image' ? 'dark' : 'light')) ===
                            'dark'
                              ? '#1B1B1B'
                              : '#FFFFFF'
                          }
                          onChange={(hex) => updateCurrentSlide({ customTextColor: hex })}
                          testId="hero-slide-custom-text-color"
                        />
                      </div>
                    </div>

                    {/* T3 Mobile 360px Sanity Fallback Notice */}
                    {currentSlideType === 'text_over_image' &&
                      mobileSanity.didFallbackToBottomCenter && (
                        <div className="sm:col-span-2 p-2.5 rounded-xl bg-teal-50/80 border border-teal-200 text-[#0F766E] text-xs font-medium">
                          {mobileSanity.reasonBn}
                        </div>
                      )}
                  </div>

                  {/* Headline & One-Line Text Fields */}
                  <div className="grid grid-cols-1 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1.5">
                        শিরোনাম (সর্বোচ্চ ২ লাইন)
                      </label>
                      <input
                        type="text"
                        value={currentSlide.title || ''}
                        onChange={(e) => updateCurrentSlide({ title: e.target.value })}
                        placeholder="যেমন: মৌসুমের নতুন ফ্যাশন ও হোম কালেকশন"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#0F766E] focus:outline-none text-sm text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1.5">
                        এক লাইনের কথা (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        value={getSlideOneLineText(currentSlide)}
                        onChange={(e) => updateCurrentSlide({ subtitle: e.target.value })}
                        placeholder="যেমন: সারা দেশে ক্যাশ অন ডেলিভারি ও সহজ রিটার্ন সুবিধা।"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#0F766E] focus:outline-none text-sm text-slate-900"
                      />
                    </div>
                  </div>

                  {/* Button Text + U2 Button Style + Real Destination Picker */}
                  <div className="rounded-xl border border-slate-200 p-4 space-y-4 bg-slate-50/40">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          বাটনের লেখা (ঐচ্ছিক — ফাঁকা রাখলে বাটন দেখাবে না)
                        </label>
                        <input
                          type="text"
                          value={currentButtonText}
                          onChange={(e) => updateCurrentSlide({ buttonText: e.target.value })}
                          placeholder="যেমন: কালেকশন দেখুন"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#0F766E] focus:outline-none text-sm text-slate-900 bg-white"
                        />
                      </div>

                      {/* U2: Button Style per slide */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          বাটনের ধরন
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: 'filled', labelBn: 'ভরা' },
                              { id: 'outline', labelBn: 'আউটলাইন' },
                              { id: 'link', labelBn: 'সাধারণ লিংক' },
                            ] as const
                          ).map((bs) => (
                            <button
                              key={bs.id}
                              type="button"
                              onClick={() => updateCurrentSlide({ buttonStyle: bs.id })}
                              className={`py-2.5 px-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                                (currentSlide.buttonStyle || 'filled') === bs.id
                                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {bs.labelBn}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Real Destination Picker (বাটন যেখানে যাবে) */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-bold text-slate-800">
                          বাটন যেখানে যাবে
                        </label>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-teal-50 text-[#0F766E] border border-teal-200 text-xs font-semibold">
                          বর্তমান গন্তব্য: {parsedDestination.displayLabelBn}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {(
                          [
                            { id: 'home', labelBn: 'হোম' },
                            { id: 'shop', labelBn: 'শপ' },
                            { id: 'category', labelBn: 'নির্দিষ্ট ক্যাটাগরি' },
                            { id: 'product', labelBn: 'নির্দিষ্ট প্রোডাক্ট' },
                            { id: 'tag', labelBn: 'ট্যাগ কালেকশন' },
                            { id: 'custom', labelBn: 'কাস্টম লিংক' },
                          ] as const
                        ).map((k) => (
                          <button
                            key={k.id}
                            type="button"
                            onClick={() => handleDestinationKindChange(k.id)}
                            className={`px-3 py-2 rounded-xl text-xs font-semibold border text-left transition-all cursor-pointer ${
                              parsedDestination.kind === k.id
                                ? 'bg-[#0F766E] text-white border-[#0F766E]'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {k.labelBn}
                          </button>
                        ))}
                      </div>

                      {/* Secondary Target Selector for Category / Product / Tag / Custom */}
                      {parsedDestination.kind === 'category' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            ক্যাটাগরি বেছে নিন
                          </label>
                          <select
                            value={parsedDestination.value}
                            onChange={(e) =>
                              updateCurrentSlide({ buttonLink: `category:${e.target.value}` })
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                          >
                            {categories.map((cat) => (
                              <option key={cat.id} value={cat.name}>
                                {cat.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {parsedDestination.kind === 'product' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            প্রোডাক্ট বেছে নিন
                          </label>
                          <select
                            value={parsedDestination.value}
                            onChange={(e) =>
                              updateCurrentSlide({ buttonLink: `product:${e.target.value}` })
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                          >
                            <option value="">-- প্রোডাক্ট নির্বাচন করুন --</option>
                            {products.map((prod) => (
                              <option key={prod.id} value={prod.id}>
                                {prod.name} (৳{prod.price})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {parsedDestination.kind === 'tag' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            ট্যাগ কালেকশন বেছে নিন
                          </label>
                          <select
                            value={parsedDestination.value}
                            onChange={(e) =>
                              updateCurrentSlide({ buttonLink: `tag:${e.target.value}` })
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                          >
                            {KNOWN_TAG_COLLECTIONS.map((t) => (
                              <option key={t.value} value={t.value}>
                                {t.labelBn}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {parsedDestination.kind === 'custom' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            কাস্টম পেজ বা লিংক লিখুন (যেমন: track, about, contact বা https://...)
                          </label>
                          <input
                            type="text"
                            value={parsedDestination.value}
                            onChange={(e) =>
                              updateCurrentSlide({ buttonLink: `custom:${e.target.value}` })
                            }
                            placeholder="track অথবা https://..."
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                          />
                        </div>
                      )}

                      {/* Label / Destination Mismatch Warning */}
                      {destinationMismatchWarning && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <span>{destinationMismatchWarning}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* STEP (৩) আচরণ */}
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-lg bg-[#0F766E] text-white text-xs font-bold flex items-center justify-center">
                    ৩
                  </span>
                  <h3 className="text-base font-bold text-slate-900">আচরণ ও সময়সূচি</h3>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* ব্যাজ (Optional short text) */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    ব্যাজ (ঐচ্ছিক ছোট লেখা, যেমন: "নতুন" বা "ঈদ অফার")
                  </label>
                  <input
                    type="text"
                    value={getSlideBadgeText(currentSlide)}
                    onChange={(e) => updateCurrentSlide({ badge: e.target.value })}
                    disabled={currentSlideType === 'image_only'}
                    placeholder={
                      currentSlideType === 'image_only'
                        ? 'শুধু ছবি মোডে ব্যাজ বন্ধ থাকে'
                        : 'যেমন: ঈদ অফার'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#0F766E] focus:outline-none text-sm text-slate-900 disabled:bg-slate-100"
                  />
                </div>

                {/* কতক্ষণ থাকবে (Per-slide duration in seconds) */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#0F766E]" />
                    কতক্ষণ থাকবে (সেকেন্ড)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={30}
                    value={currentSlide.durationSeconds ?? globalDurationSec}
                    onChange={(e) => {
                      const val = Math.max(2, Math.min(30, Number(e.target.value) || 5));
                      updateCurrentSlide({ durationSeconds: val });
                      setGlobalDurationSec(val);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#0F766E] focus:outline-none text-sm text-slate-900"
                  />
                </div>
              </div>

              {/* কখন চলবে (Optional Start & End Date-Times) */}
              <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/60 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#0F766E]" />
                    কখন চলবে (ঐচ্ছিক শুরুর ও শেষের সময়)
                  </span>
                  {(currentSlide.startDate || currentSlide.endDate) && (
                    <button
                      type="button"
                      onClick={() => updateCurrentSlide({ startDate: '', endDate: '' })}
                      className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      সময়সূচি মুছুন
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      শুরুর সময় (নির্ধারিত)
                    </label>
                    <input
                      type="datetime-local"
                      value={currentSlide.startDate || ''}
                      onChange={(e) => updateCurrentSlide({ startDate: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      শেষের সময় (মেয়াদ শেষ)
                    </label>
                    <input
                      type="datetime-local"
                      value={currentSlide.endDate || ''}
                      onChange={(e) => updateCurrentSlide({ endDate: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* U4 Ken Burns Toggle + Slide Active Switch */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="min-h-[48px] flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-white cursor-pointer">
                  <span className="text-xs font-bold text-slate-900 pr-2">হালকা জুম ইফেক্ট</span>
                  <input
                    type="checkbox"
                    checked={Boolean(currentSlide.kenBurns)}
                    onChange={(e) => updateCurrentSlide({ kenBurns: e.target.checked })}
                    className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                  />
                </label>

                <label className="min-h-[48px] flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-white cursor-pointer">
                  <span className="text-xs font-bold text-slate-900 pr-2">স্লাইড চালু</span>
                  <input
                    type="checkbox"
                    checked={currentSlide.enabled !== false}
                    onChange={(e) => updateCurrentSlide({ enabled: e.target.checked })}
                    className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* RIGHT PANE: Side-by-Side Live Desktop (16:7) & Mobile (3:4) Previews */}
          <div className="lg:col-span-5 lg:sticky lg:top-4 space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0F766E]" />
                  <h3 className="text-sm font-bold text-slate-900">পাশাপাশি লাইভ প্রিভিউ</h3>
                  {(() => {
                    const st = getHeroSlideLifecycleStatus(currentSlide);
                    return (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${st.chipClass}`}
                      >
                        {st.labelBn}
                      </span>
                    );
                  })()}
                </div>

                {/* Safe-Zone Guide Toggle */}
                <button
                  type="button"
                  data-testid="hero-safe-zone-toggle"
                  onClick={() => setShowSafeZoneGuide((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    showSafeZoneGuide
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-white'
                  }`}
                >
                  <Layout className="w-3.5 h-3.5" />
                  <span>টেক্সট নিরাপদ জোন</span>
                </button>
              </div>

              {/* Simultaneous Side-by-Side Desktop + Mobile Frames */}
              <div
                data-testid="hero-side-by-side-previews"
                className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start"
              >
                <div className="sm:col-span-7 bg-[#FAF6F0] p-2.5 rounded-xl border border-[#EDE7DD] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 px-0.5">
                    <span className="inline-flex items-center gap-1">
                      <Monitor className="w-3.5 h-3.5 text-[#0F766E]" />
                      ডেস্কটপ (১৬০০×৭০০)
                    </span>
                    <span className="text-[10px] text-slate-500 font-medium">ট্যাপ/ড্র্যাগ ফোকাস</span>
                  </div>
                  <HeroSlideFrame
                    slide={currentSlide}
                    previewMode="desktop"
                    isFirstSlide={true}
                    interactiveFocalPicker={focalPickMode}
                    showSafeZoneGuide={showSafeZoneGuide}
                    hasBottomDotsOverlay={showDots}
                    onPickFocalPoint={(pt) => {
                      updateCurrentSlide({ focalPoint: pt });
                    }}
                  />
                </div>

                <div className="sm:col-span-5 bg-[#FAF6F0] p-2.5 rounded-xl border border-[#EDE7DD] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 px-0.5">
                    <span className="inline-flex items-center gap-1">
                      <Smartphone className="w-3.5 h-3.5 text-[#0F766E]" />
                      মোবাইল (৯০০×১২০০)
                    </span>
                  </div>
                  <HeroSlideFrame
                    slide={currentSlide}
                    previewMode="mobile"
                    isFirstSlide={true}
                    interactiveFocalPicker={focalPickMode}
                    showSafeZoneGuide={showSafeZoneGuide}
                    hasBottomDotsOverlay={showDots}
                    onPickFocalPoint={(pt) => {
                      updateCurrentSlide({ focalPoint: pt });
                    }}
                  />
                </div>
              </div>

              {!hasValidOwnerHeroImage(currentSlide) && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-medium text-amber-800">
                  ছবি আপলোড না করা পর্যন্ত এই স্লাইডটি স্টোরফ্রন্টে দেখাবে না — স্টোরে ব্র্যান্ডেড খালি হিরো দেখাবে।
                </div>
              )}

              {/* Preview Footer Metadata */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-1">
                <span>
                  ফোকাস: {toBanglaNumber(currentFocal.x)}% ×{' '}
                  {toBanglaNumber(currentFocal.y)}%
                </span>
                <span>গন্তব্য: {parsedDestination.displayLabelBn}</span>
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
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[82vh] flex flex-col overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                স্টোরের মিডিয়া থেকে ছবি বেছে নিন (
                {mediaPickerTarget === 'desktop' ? 'ডেস্কটপ' : 'মোবাইল'})
              </h3>
              <button
                type="button"
                onClick={() => setMediaPickerTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-3">
              {storeMediaGallery.map((item, idx) => (
                <button
                  key={`${item.url}-${idx}`}
                  type="button"
                  onClick={async () => {
                    if (mediaPickerTarget === 'desktop') {
                      const harmony = await sampleImageBrightnessAndColor(item.url);
                      setColorHarmony(harmony);
                      updateCurrentSlide({
                        image: item.url,
                        sampledPanelColor: harmony.dominantPanelHex,
                      });
                    } else {
                      updateCurrentSlide({ mobileImage: item.url });
                    }
                    setMediaPickerTarget(null);
                    showToast?.('স্টোর মিডিয়া থেকে ছবি নির্বাচন করা হয়েছে।', 'success');
                  }}
                  className="group text-left rounded-xl border border-slate-200 hover:border-[#0F766E] overflow-hidden bg-slate-50 transition-all cursor-pointer"
                >
                  <div className="h-28 w-full overflow-hidden bg-slate-200">
                    <img
                      src={item.url}
                      alt={item.label}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                  </div>
                  <p className="p-2 text-xs font-semibold text-slate-800 truncate">
                    {item.label}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
