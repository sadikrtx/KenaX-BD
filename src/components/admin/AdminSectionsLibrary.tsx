import React, { useState, useRef } from 'react';
import {
  Image,
  Megaphone,
  LayoutGrid,
  Sparkles,
  ShieldCheck,
  History,
  SlidersHorizontal,
  Layers,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Plus,
  Edit3,
  Copy,
  Trash2,
  ArrowLeft,
  Check,
  X,
} from 'lucide-react';
import type { SiteSettings, Product, Category, FlashSaleBannerSettings } from '../../types/index.ts';
import {
  HOMEPAGE_SECTION_LIBRARY,
  resolveHomepageSections,
  buildHomepageSectionsPatch,
  resolveMidPromoBannersList,
  createNewHomepageSection,
  duplicateHomepageSection,
  normalizeProductSliderConfig,
  type HomepageSectionConfig,
  type HomepageLibraryItem,
  type ProductSliderSourceMode,
  type HomepageProductSliderConfig,
} from '../../utils/homepageSectionsEngine.ts';
import {
  PRODUCT_SLIDER_AUTO_RULE_OPTIONS,
  describeProductSliderSourceBn,
  getProductsForProductSliderSection,
} from '../../utils/homeCollectionMatcher.ts';
import { getCleanPromoGridSettings } from '../../data/defaultPromoBanners.ts';
import { DEFAULT_FLASH_SALE_BANNER } from '../../data/defaultPolicies.ts';
import { normalizeMidPromoBanner } from '../../utils/midPromoBannerEngine.ts';
import { toBanglaDigits } from '../../utils/formatters.ts';
import { AdminHeroSlidesManager } from './AdminHeroSlidesManager.tsx';
import { AdminPromoGridManager } from './AdminPromoGridManager.tsx';
import { AdminMidPromoBanner } from './AdminMidPromoBanner.tsx';

export interface AdminSectionsLibraryProps {
  settings: SiteSettings;
  products: Product[];
  categories: Category[];
  onSavePatch: (patch: Partial<SiteSettings>) => Promise<void>;
  onSaveHeroBanners: (banners: any[], extraSettings?: Partial<SiteSettings>) => Promise<void>;
  onOpenHeaderBarEditor?: () => void;
  initialEditingSectionKind?: 'hero' | 'promo_grid' | 'mid_promo' | null;
}

const SLIDER_COUNT_PRESETS = [4, 8, 12, 16, 20];

export const AdminSectionsLibrary: React.FC<AdminSectionsLibraryProps> = ({
  settings,
  products,
  categories,
  onSavePatch,
  onSaveHeroBanners,
  onOpenHeaderBarEditor,
  initialEditingSectionKind = null,
}) => {
  const allSections = resolveHomepageSections(settings, categories);
  const activeSections = allSections.filter((s) => !s.removed);
  const removedBuiltInSections = allSections.filter((s) => s.removed);

  const [activeFullEditorKind, setActiveFullEditorKind] = useState<
    'hero' | 'promo_grid' | 'mid_promo' | null
  >(initialEditingSectionKind);

  // "+ সেকশন যোগ করুন" Picker Modal
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);

  // Focused modal editor for Top Offer Bar
  const [isOfferBarModalOpen, setIsOfferBarModalOpen] = useState(false);
  const [offerBarTextDraft, setOfferBarTextDraft] = useState(
    settings.announcementBarText || ''
  );
  const [offerBarEnabledDraft, setOfferBarEnabledDraft] = useState(
    settings.announcementBarEnabled !== false
  );

  // Focused modal editor for ANY `product_slider` section (unlimited sliders)
  const [editingSliderSection, setEditingSliderSection] = useState<{
    id: string;
    nameBn: string;
    enabled: boolean;
    productSlider: HomepageProductSliderConfig;
  } | null>(null);
  const [productSearchQuery, setProductSearchQuery] = useState('');

  // Focused modal editor for a `custom_banner` section
  const [editingBannerSection, setEditingBannerSection] = useState<{
    id: string;
    nameBn: string;
    enabled: boolean;
    banner: FlashSaleBannerSettings;
  } | null>(null);

  // Delete confirmation modal
  const [sectionToDelete, setSectionToDelete] = useState<HomepageSectionConfig | null>(null);

  // Drag reorder across the unified section list
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedTickId, setSavedTickId] = useState<string | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const latestSectionsRef = useRef<HomepageSectionConfig[]>(allSections);
  latestSectionsRef.current = allSections;

  const triggerSavedTick = (id: string) => {
    setSavedTickId(id);
    setTimeout(() => {
      setSavedTickId((prev) => (prev === id ? null : prev));
    }, 1800);
  };

  const enqueueSave = async (patch: Partial<SiteSettings>, tickId: string) => {
    setSavingId(tickId);
    const nextTask = saveQueueRef.current
      .catch(() => {})
      .then(async () => {
        await onSavePatch(patch);
      });
    saveQueueRef.current = nextTask;
    try {
      await nextTask;
      triggerSavedTick(tickId);
    } catch (err) {
      console.error('[AdminSectionsLibrary] Save failed:', err);
    } finally {
      setSavingId((prev) => (prev === tickId ? null : prev));
    }
  };

  const commitSectionsUpdate = async (
    nextAllSections: HomepageSectionConfig[],
    tickId: string,
    extraPatch?: Partial<SiteSettings>
  ) => {
    latestSectionsRef.current = nextAllSections;
    const patch = {
      ...buildHomepageSectionsPatch(settings, nextAllSections),
      ...(extraPatch || {}),
    };
    await enqueueSave(patch, tickId);
  };

  const handleToggleSection = (sec: HomepageSectionConfig) => {
    const nextAll = allSections.map((item) =>
      item.id === sec.id ? { ...item, enabled: !item.enabled } : item
    );
    commitSectionsUpdate(nextAll, sec.id);
  };

  const handleMoveActiveSection = (fromActiveIdx: number, toActiveIdx: number) => {
    if (
      fromActiveIdx < 0 ||
      toActiveIdx < 0 ||
      fromActiveIdx >= activeSections.length ||
      toActiveIdx >= activeSections.length ||
      fromActiveIdx === toActiveIdx
    ) {
      return;
    }
    const reorderedActive = [...activeSections];
    const [moved] = reorderedActive.splice(fromActiveIdx, 1);
    reorderedActive.splice(toActiveIdx, 0, moved);
    const removedSections = allSections.filter((s) => s.removed);
    commitSectionsUpdate([...reorderedActive, ...removedSections], moved.id);
  };

  const handleDuplicateSection = (sec: HomepageSectionConfig) => {
    const { nextSections, clonedSection } = duplicateHomepageSection(allSections, sec.id);
    if (!clonedSection) return;
    commitSectionsUpdate(nextSections, clonedSection.id);
  };

  const handleConfirmDeleteSection = () => {
    if (!sectionToDelete) return;
    const target = sectionToDelete;
    setSectionToDelete(null);
    const nextAll = allSections.map((item) =>
      item.id === target.id ? { ...item, removed: true } : item
    );
    commitSectionsUpdate(nextAll, target.id);
  };

  const openProductSliderEditor = (sec: HomepageSectionConfig) => {
    setProductSearchQuery('');
    setEditingSliderSection({
      id: sec.id,
      nameBn: sec.nameBn || 'পণ্য স্লাইডার',
      enabled: sec.enabled !== false,
      productSlider: normalizeProductSliderConfig(sec.productSlider, sec.customSlider),
    });
  };

  const openCustomBannerEditor = (sec: HomepageSectionConfig) => {
    setEditingBannerSection({
      id: sec.id,
      nameBn: sec.nameBn || 'ব্যানার',
      enabled: sec.enabled !== false,
      banner: normalizeMidPromoBanner(
        sec.customBanner || settings.flashSaleBanner || DEFAULT_FLASH_SALE_BANNER
      ),
    });
  };

  const handleAddFromLibrary = async (item: HomepageLibraryItem) => {
    setIsLibraryOpen(false);
    if (item.libraryKey === 'hero' || item.libraryKey === 'promo_grid') {
      const removedMatch = allSections.find((s) => s.removed && s.kind === item.kind);
      if (removedMatch) {
        const restored = allSections.map((s) =>
          s.id === removedMatch.id ? { ...s, removed: false, enabled: true } : s
        );
        await commitSectionsUpdate(restored, removedMatch.id);
        return;
      }
    }

    const newSection = createNewHomepageSection(item.libraryKey, allSections, settings);
    const activeList = allSections.filter((s) => !s.removed);
    const removedList = allSections.filter((s) => s.removed);
    const nextAll = [...activeList, newSection, ...removedList];
    await commitSectionsUpdate(nextAll, newSection.id);

    if (newSection.kind === 'product_slider') {
      openProductSliderEditor(newSection);
    } else if (newSection.kind === 'custom_banner') {
      openCustomBannerEditor(newSection);
    }
  };

  const handleRestoreRemovedSection = (sec: HomepageSectionConfig) => {
    setIsLibraryOpen(false);
    const nextAll = allSections.map((s) =>
      s.id === sec.id ? { ...s, removed: false, enabled: true } : s
    );
    commitSectionsUpdate(nextAll, sec.id);
  };

  const handleSaveOfferBarModal = async () => {
    const nextAll = allSections.map((item) =>
      item.id === 'sec-top-offer-bar'
        ? { ...item, enabled: offerBarEnabledDraft }
        : item
    );
    const patch: Partial<SiteSettings> = {
      ...buildHomepageSectionsPatch(settings, nextAll),
      announcementBarText: offerBarTextDraft.trim(),
      announcementBarEnabled: offerBarEnabledDraft,
    };
    setIsOfferBarModalOpen(false);
    await enqueueSave(patch, 'sec-top-offer-bar');
  };

  const handleSaveSliderModal = async () => {
    if (!editingSliderSection) return;
    const cleanName = editingSliderSection.nameBn.trim() || 'পণ্য স্লাইডার';
    const normalizedCfg = normalizeProductSliderConfig(editingSliderSection.productSlider);
    const targetId = editingSliderSection.id;
    const baseSections = latestSectionsRef.current;

    const updatedRecord: HomepageSectionConfig = {
      id: targetId,
      kind: 'product_slider',
      nameBn: cleanName,
      enabled: editingSliderSection.enabled,
      productSlider: normalizedCfg,
    };

    const exists = baseSections.some((item) => item.id === targetId);
    const nextAll = exists
      ? baseSections.map((item) => (item.id === targetId ? { ...item, ...updatedRecord } : item))
      : [
          ...baseSections.filter((s) => !s.removed),
          updatedRecord,
          ...baseSections.filter((s) => s.removed),
        ];

    setEditingSliderSection(null);
    await commitSectionsUpdate(nextAll, targetId);
  };

  const handleSaveBannerModal = async () => {
    if (!editingBannerSection) return;
    const cleanName = editingBannerSection.nameBn.trim() || 'ব্যানার';
    const targetId = editingBannerSection.id;
    const baseSections = latestSectionsRef.current;
    const normalizedBanner = normalizeMidPromoBanner({
      ...editingBannerSection.banner,
      enabled: editingBannerSection.enabled,
    });

    const exists = baseSections.some((item) => item.id === targetId);
    const nextAll = exists
      ? baseSections.map((item) =>
          item.id === targetId
            ? {
                ...item,
                nameBn: cleanName,
                enabled: editingBannerSection.enabled,
                customBanner: normalizedBanner,
              }
            : item
        )
      : [
          ...baseSections.filter((s) => !s.removed),
          {
            id: targetId,
            kind: 'custom_banner' as const,
            nameBn: cleanName,
            enabled: editingBannerSection.enabled,
            customBanner: normalizedBanner,
          },
          ...baseSections.filter((s) => s.removed),
        ];

    setEditingBannerSection(null);
    await commitSectionsUpdate(nextAll, targetId);
  };

  // Full-page editors for Hero Slides, Promo Grid, and Mid Promo Banner
  if (activeFullEditorKind) {
    const titleBn =
      activeFullEditorKind === 'hero'
        ? 'স্লাইড ব্যানার'
        : activeFullEditorKind === 'promo_grid'
        ? 'প্রোমো গ্রিড'
        : 'মিড প্রোমো ব্যানার';

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between bg-white rounded-2xl border border-slate-200 px-4 py-3 shadow-2xs">
          <button
            type="button"
            data-testid="back-to-sections-library-btn"
            onClick={() => setActiveFullEditorKind(null)}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#0F766E]" />
            <span>সেকশন</span>
          </button>
          <span className="text-sm font-extrabold text-slate-900">{titleBn}</span>
        </div>

        {activeFullEditorKind === 'hero' && (
          <AdminHeroSlidesManager
            slides={settings.heroBanners || []}
            heroTransition={settings.heroTransition}
            heroRotationSeconds={settings.heroRotationSeconds}
            products={products}
            categories={categories}
            onSave={onSaveHeroBanners}
          />
        )}

        {activeFullEditorKind === 'promo_grid' && (
          <AdminPromoGridManager
            promoGridSettings={settings.promoGrid}
            products={products}
            categories={categories}
            onSavePromoGrid={async (promoGrid) => {
              await onSavePatch({ promoGrid });
            }}
          />
        )}

        {activeFullEditorKind === 'mid_promo' && (
          <AdminMidPromoBanner
            settings={settings}
            products={products}
            categories={categories}
            onSaveFlashSaleBanner={async (flashSaleBanner, midPromoBanners) => {
              await onSavePatch({
                flashSaleBanner,
                ...(midPromoBanners ? { midPromoBanners } : {}),
              });
            }}
          />
        )}
      </div>
    );
  }

  const getSectionIcon = (sec: HomepageSectionConfig) => {
    switch (sec.kind) {
      case 'hero':
        return <Image className="w-4 h-4 text-[#0F766E]" />;
      case 'top_offer_bar':
        return <Megaphone className="w-4 h-4 text-[#0F766E]" />;
      case 'promo_grid':
        return <LayoutGrid className="w-4 h-4 text-[#0F766E]" />;
      case 'mid_promo':
      case 'custom_banner':
        return <Sparkles className="w-4 h-4 text-[#0F766E]" />;
      case 'product_slider':
      case 'slider_1':
      case 'slider_2':
      case 'custom_slider':
        return <SlidersHorizontal className="w-4 h-4 text-[#0F766E]" />;
      case 'trust_strip':
        return <ShieldCheck className="w-4 h-4 text-[#0F766E]" />;
      case 'recently_viewed':
        return <History className="w-4 h-4 text-[#0F766E]" />;
      default:
        return <Layers className="w-4 h-4 text-[#0F766E]" />;
    }
  };

  const getSectionPreviewBn = (sec: HomepageSectionConfig): string => {
    if (sec.kind === 'hero') {
      const count = (settings.heroBanners || []).filter((b) => b.enabled !== false).length;
      return `${toBanglaDigits(count)} স্লাইড`;
    }
    if (sec.kind === 'top_offer_bar') {
      return settings.announcementBarText?.trim()
        ? settings.announcementBarText.trim().slice(0, 38)
        : 'ঘোষণা বার';
    }
    if (sec.kind === 'promo_grid') {
      const cleanPromo = getCleanPromoGridSettings(settings.promoGrid);
      const count = (cleanPromo.banners || []).filter((c) => c.enabled !== false).length;
      return `${toBanglaDigits(count)} কার্ড`;
    }
    if (sec.kind === 'mid_promo') {
      const midList = resolveMidPromoBannersList(settings);
      const title = midList[0]?.title?.trim() || 'মিড প্রোমো ব্যানার';
      return `${toBanglaDigits(midList.length)} ব্যানার · ${title.slice(0, 22)}`;
    }
    if (sec.kind === 'custom_banner') {
      return sec.customBanner?.title?.trim().slice(0, 32) || 'ব্যানার';
    }
    if (sec.kind === 'product_slider') {
      const cfg = normalizeProductSliderConfig(sec.productSlider, sec.customSlider);
      const sourceLabel = describeProductSliderSourceBn(cfg, categories);
      const matchedCount = getProductsForProductSliderSection(products, cfg).length;
      return `${sourceLabel} · ${toBanglaDigits(matchedCount)} পণ্য (সর্বোচ্চ ${toBanglaDigits(cfg.limit)})`;
    }
    if (sec.kind === 'trust_strip') {
      return '৪ ব্যাজ';
    }
    if (sec.kind === 'recently_viewed') {
      return 'স্বয়ংক্রিয়';
    }
    return '';
  };

  const getEditHandler = (sec: HomepageSectionConfig): (() => void) | null => {
    if (sec.kind === 'hero') return () => setActiveFullEditorKind('hero');
    if (sec.kind === 'promo_grid') return () => setActiveFullEditorKind('promo_grid');
    if (sec.kind === 'mid_promo') return () => setActiveFullEditorKind('mid_promo');
    if (sec.kind === 'top_offer_bar') {
      return () => {
        setOfferBarTextDraft(settings.announcementBarText || '');
        setOfferBarEnabledDraft(settings.announcementBarEnabled !== false);
        setIsOfferBarModalOpen(true);
      };
    }
    if (sec.kind === 'product_slider') {
      return () => openProductSliderEditor(sec);
    }
    if (sec.kind === 'custom_banner') {
      return () => openCustomBannerEditor(sec);
    }
    if (sec.kind === 'trust_strip' && onOpenHeaderBarEditor) {
      return onOpenHeaderBarEditor;
    }
    return null;
  };

  const liveModalMatchedCount = editingSliderSection
    ? getProductsForProductSliderSection(products, editingSliderSection.productSlider).length
    : 0;

  return (
    <div data-testid="admin-sections-library" className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-extrabold text-slate-900">সেকশন</h3>
          <button
            type="button"
            data-testid="sections-library-add-section-btn"
            onClick={() => setIsLibraryOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>+ সেকশন যোগ করুন</span>
          </button>
        </div>

        {/* Unified List of ALL Homepage Sections (1-to-1 with হোমপেজ) */}
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
          {activeSections.map((sec, idx) => {
            const previewBn = getSectionPreviewBn(sec);
            const editFn = getEditHandler(sec);
            const isSavingThis = savingId === sec.id;
            const showSaved = savedTickId === sec.id;

            return (
              <div
                key={sec.id}
                data-testid={`section-library-card-${sec.id}`}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null && dragIndex !== idx) {
                    handleMoveActiveSection(dragIndex, idx);
                  }
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className={`px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                  dragIndex === idx ? 'bg-[#FFF9EC]' : 'hover:bg-slate-50/70'
                }`}
              >
                {/* Left: Drag + Up/Down + Type Icon + Exact Name + Source/Preview Badge */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-600 p-1"
                    title="ড্র্যাগ করুন"
                  >
                    <GripVertical className="w-4 h-4" />
                  </span>
                  <div className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveActiveSection(idx, idx - 1)}
                      className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-25 cursor-pointer"
                      aria-label="উপরে"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === activeSections.length - 1}
                      onClick={() => handleMoveActiveSection(idx, idx + 1)}
                      className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-25 cursor-pointer"
                      aria-label="নিচে"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>

                  <span className="w-8 h-8 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/35 flex items-center justify-center shrink-0">
                    {getSectionIcon(sec)}
                  </span>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {sec.nameBn}
                      </span>
                      {showSaved && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                          সংরক্ষিত ✓
                        </span>
                      )}
                    </div>
                    {previewBn && (
                      <span
                        data-testid={`section-library-preview-${sec.id}`}
                        className="inline-block mt-0.5 px-2 py-0.5 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/30 text-[11px] font-semibold text-slate-700 truncate max-w-[280px]"
                      >
                        {previewBn}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right: চালু/বন্ধ + সম্পাদনা + কপি + মুছুন */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={sec.enabled !== false}
                    disabled={isSavingThis}
                    data-testid={`section-library-switch-${sec.id}`}
                    onClick={() => handleToggleSection(sec)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      sec.enabled !== false ? 'bg-[#0F766E]' : 'bg-slate-300'
                    } ${isSavingThis ? 'opacity-60' : ''}`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-2xs transition ${
                        sec.enabled !== false ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>

                  {editFn && (
                    <button
                      type="button"
                      data-testid={`section-library-edit-${sec.id}`}
                      onClick={editFn}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#0F766E] text-xs font-bold text-slate-700 hover:text-[#0F766E] transition-colors cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>সম্পাদনা</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid={`section-library-copy-${sec.id}`}
                    onClick={() => handleDuplicateSection(sec)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>কপি</span>
                  </button>

                  <button
                    type="button"
                    data-testid={`section-library-delete-${sec.id}`}
                    onClick={() => setSectionToDelete(sec)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-bold text-red-600 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>মুছুন</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* "+ সেকশন যোগ করুন" Section-Type Picker Modal */}
      {isLibraryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            data-testid="sections-library-add-modal"
            className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">সেকশন যোগ করুন</h3>
              <button
                type="button"
                onClick={() => setIsLibraryOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {HOMEPAGE_SECTION_LIBRARY.map((lib) => (
                <button
                  key={lib.libraryKey}
                  type="button"
                  data-testid={`sections-library-picker-${lib.libraryKey}`}
                  onClick={() => handleAddFromLibrary(lib)}
                  className="p-3.5 rounded-xl border border-slate-200 bg-[#FFF9EC]/60 hover:border-[#0F766E] hover:bg-[#FFF9EC] text-left font-bold text-xs text-slate-900 flex items-center justify-between transition-all cursor-pointer"
                >
                  <span>{lib.labelBn}</span>
                  <Plus className="w-4 h-4 text-[#0F766E]" />
                </button>
              ))}
            </div>

            {removedBuiltInSections.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex flex-wrap gap-2">
                  {removedBuiltInSections.map((rem) => (
                    <button
                      key={rem.id}
                      type="button"
                      onClick={() => handleRestoreRemovedSection(rem)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#0F766E]/30 bg-teal-50/60 text-xs font-bold text-[#0F766E] hover:bg-teal-50 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{rem.nameBn}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full Editor Modal for ANY `product_slider` section */}
      {editingSliderSection && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4">
          <div
            data-testid="product-slider-editor-modal"
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full p-5 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900 truncate">
                {editingSliderSection.nameBn || 'পণ্য স্লাইডার'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingSliderSection(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* চালু / বন্ধ */}
            <div className="flex items-center justify-between py-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-700">চালু / বন্ধ</span>
              <button
                type="button"
                role="switch"
                aria-checked={editingSliderSection.enabled}
                data-testid="slider-modal-switch"
                onClick={() =>
                  setEditingSliderSection((prev) =>
                    prev ? { ...prev, enabled: !prev.enabled } : null
                  )
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  editingSliderSection.enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white transition ${
                    editingSliderSection.enabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* নাম */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">নাম</label>
              <input
                type="text"
                data-testid="slider-modal-name-input"
                value={editingSliderSection.nameBn}
                onChange={(e) =>
                  setEditingSliderSection((prev) =>
                    prev ? { ...prev, nameBn: e.target.value } : null
                  )
                }
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-900"
              />
            </div>

            {/* পণ্যের উৎস — 4 modes */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700">পণ্যের উৎস</label>
                <span className="px-2 py-0.5 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/30 text-[11px] font-bold text-[#0F766E]">
                  {toBanglaDigits(liveModalMatchedCount)} পণ্য
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'categories', labelBn: 'ক্যাটাগরি' },
                    { id: 'auto_rule', labelBn: 'অটো নিয়ম' },
                    { id: 'manual', labelBn: 'হাতে বাছাই' },
                    { id: 'all', labelBn: 'সব পণ্য' },
                  ] as Array<{ id: ProductSliderSourceMode; labelBn: string }>
                ).map((mode) => {
                  const active = editingSliderSection.productSlider.sourceMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      data-testid={`slider-source-mode-${mode.id}`}
                      onClick={() =>
                        setEditingSliderSection((prev) => {
                          if (!prev) return null;
                          const cur = prev.productSlider;
                          const nextCfg: HomepageProductSliderConfig = {
                            sourceMode: mode.id,
                            limit: cur.limit || 12,
                            categoryNames:
                              mode.id === 'categories'
                                ? cur.categoryNames && cur.categoryNames.length > 0
                                  ? cur.categoryNames
                                  : categories[0]?.name
                                  ? [categories[0].name]
                                  : []
                                : cur.categoryNames,
                            autoRule:
                              mode.id === 'auto_rule'
                                ? cur.autoRule || 'popular'
                                : cur.autoRule,
                            productIds:
                              mode.id === 'manual' ? cur.productIds || [] : cur.productIds,
                          };
                          return { ...prev, productSlider: nextCfg };
                        })
                      }
                      className={`px-3 py-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer text-left ${
                        active
                          ? 'border-[#0F766E] bg-[#FFF9EC] text-[#0F766E]'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {mode.labelBn}
                    </button>
                  );
                })}
              </div>

              {/* (ক) ক্যাটাগরি — Multi-select */}
              {editingSliderSection.productSlider.sourceMode === 'categories' && (
                <div className="pt-1 space-y-2">
                  <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto p-2 rounded-xl border border-slate-200 bg-slate-50/40">
                    {categories.length === 0 ? (
                      <span className="text-xs text-slate-500 px-1 py-1">কোনো ক্যাটাগরি নেই</span>
                    ) : (
                      categories.map((cat) => {
                        const selectedList =
                          editingSliderSection.productSlider.categoryNames || [];
                        const isSelected = selectedList.includes(cat.name);
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            data-testid={`slider-category-chip-${cat.id}`}
                            onClick={() =>
                              setEditingSliderSection((prev) => {
                                if (!prev) return null;
                                const cur = prev.productSlider.categoryNames || [];
                                const next = cur.includes(cat.name)
                                  ? cur.filter((n) => n !== cat.name)
                                  : [...cur, cat.name];
                                return {
                                  ...prev,
                                  productSlider: {
                                    ...prev.productSlider,
                                    categoryNames: next,
                                  },
                                };
                              })
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#0F766E] border-[#0F766E] text-white'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-[#0F766E]'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3" />}
                            <span>{cat.banglaName || cat.name}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* (খ) অটো নিয়ম — পপুলার / ট্রেন্ডিং / বেস্ট সেলস / হট ডিল / নতুন পণ্য */}
              {editingSliderSection.productSlider.sourceMode === 'auto_rule' && (
                <div className="pt-1 flex flex-wrap gap-1.5">
                  {PRODUCT_SLIDER_AUTO_RULE_OPTIONS.map((opt) => {
                    const active = editingSliderSection.productSlider.autoRule === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`slider-autorule-${opt.id}`}
                        onClick={() =>
                          setEditingSliderSection((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  productSlider: {
                                    ...prev.productSlider,
                                    autoRule: opt.id,
                                  },
                                }
                              : null
                          )
                        }
                        className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0F766E] border-[#0F766E] text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-[#0F766E]'
                        }`}
                      >
                        {opt.labelBn}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* (গ) হাতে বাছাই — Product picker */}
              {editingSliderSection.productSlider.sourceMode === 'manual' && (
                <div className="pt-1 space-y-2">
                  <input
                    type="text"
                    value={productSearchQuery}
                    onChange={(e) => setProductSearchQuery(e.target.value)}
                    placeholder="পণ্য খুঁজুন..."
                    className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                  />
                  <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                    {products
                      .filter((p) => {
                        const q = productSearchQuery.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          p.name.toLowerCase().includes(q) ||
                          (p.sku || '').toLowerCase().includes(q)
                        );
                      })
                      .slice(0, 40)
                      .map((p) => {
                        const pickedIds = editingSliderSection.productSlider.productIds || [];
                        const isPicked = pickedIds.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              setEditingSliderSection((prev) => {
                                if (!prev) return null;
                                const cur = prev.productSlider.productIds || [];
                                const nextIds = cur.includes(p.id)
                                  ? cur.filter((id) => id !== p.id)
                                  : [...cur, p.id];
                                return {
                                  ...prev,
                                  productSlider: {
                                    ...prev.productSlider,
                                    productIds: nextIds,
                                  },
                                };
                              })
                            }
                            className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50 cursor-pointer"
                          >
                            <span className="text-xs font-semibold text-slate-800 truncate">
                              {p.name}
                            </span>
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                isPicked
                                  ? 'bg-[#0F766E] border-[#0F766E] text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {isPicked && <Check className="w-3.5 h-3.5" />}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>

            {/* কয়টা পণ্য দেখাবে */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                কয়টা পণ্য দেখাবে
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {SLIDER_COUNT_PRESETS.map((n) => {
                  const active = editingSliderSection.productSlider.limit === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() =>
                        setEditingSliderSection((prev) =>
                          prev
                            ? {
                                ...prev,
                                productSlider: { ...prev.productSlider, limit: n },
                              }
                            : null
                        )
                      }
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                        active
                          ? 'bg-[#0F766E] border-[#0F766E] text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-[#0F766E]'
                      }`}
                    >
                      {toBanglaDigits(n)}
                    </button>
                  );
                })}
                <input
                  type="number"
                  min={1}
                  max={30}
                  data-testid="slider-modal-limit-input"
                  value={editingSliderSection.productSlider.limit}
                  onChange={(e) => {
                    const val = Math.max(1, Math.min(30, Number(e.target.value) || 1));
                    setEditingSliderSection((prev) =>
                      prev
                        ? {
                            ...prev,
                            productSlider: { ...prev.productSlider, limit: val },
                          }
                        : null
                    );
                  }}
                  className="w-20 h-9 px-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 text-center"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingSliderSection(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                data-testid="save-product-slider-modal-btn"
                onClick={handleSaveSliderModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>সংরক্ষণ করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Focused Editor Modal for Custom Banner */}
      {editingBannerSection && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4">
          <div
            data-testid="custom-banner-editor-modal"
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingBannerSection.nameBn || 'ব্যানার'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingBannerSection(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">নাম</label>
                <input
                  type="text"
                  value={editingBannerSection.nameBn}
                  onChange={(e) =>
                    setEditingBannerSection((prev) =>
                      prev ? { ...prev, nameBn: e.target.value } : null
                    )
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">শিরোনাম</label>
                <input
                  type="text"
                  value={editingBannerSection.banner.title || ''}
                  onChange={(e) =>
                    setEditingBannerSection((prev) =>
                      prev
                        ? { ...prev, banner: { ...prev.banner, title: e.target.value } }
                        : null
                    )
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">বাটন লেখা</label>
                <input
                  type="text"
                  value={editingBannerSection.banner.buttonText || ''}
                  onChange={(e) =>
                    setEditingBannerSection((prev) =>
                      prev
                        ? { ...prev, banner: { ...prev.banner, buttonText: e.target.value } }
                        : null
                    )
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ছবির লিংক</label>
                <input
                  type="text"
                  value={editingBannerSection.banner.image || ''}
                  onChange={(e) =>
                    setEditingBannerSection((prev) =>
                      prev
                        ? { ...prev, banner: { ...prev.banner, image: e.target.value } }
                        : null
                    )
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingBannerSection(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleSaveBannerModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>সংরক্ষণ করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Focused Editor Modal for Top Offer Bar */}
      {isOfferBarModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            data-testid="top-offer-bar-editor-modal"
            className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">টপ অফার বার</h3>
              <button
                type="button"
                onClick={() => setIsOfferBarModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between py-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-700">চালু / বন্ধ</span>
              <button
                type="button"
                role="switch"
                aria-checked={offerBarEnabledDraft}
                onClick={() => setOfferBarEnabledDraft((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  offerBarEnabledDraft ? 'bg-[#0F766E]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white transition ${
                    offerBarEnabledDraft ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                ঘোষণা লেখা
              </label>
              <input
                type="text"
                value={offerBarTextDraft}
                onChange={(e) => setOfferBarTextDraft(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsOfferBarModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleSaveOfferBarModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>সংরক্ষণ করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {sectionToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            data-testid="delete-section-library-modal"
            className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4"
          >
            <h3 className="text-sm font-extrabold text-slate-900">
              মুছবেন? পরে আবার যোগ করা যাবে
            </h3>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSectionToDelete(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                data-testid="confirm-delete-section-library-btn"
                onClick={handleConfirmDeleteSection}
                className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-bold text-white cursor-pointer"
              >
                মুছুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
