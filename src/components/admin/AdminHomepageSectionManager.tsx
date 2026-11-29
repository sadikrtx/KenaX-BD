import React, { useState, useRef } from 'react';
import {
  GripVertical,
  Plus,
  Edit3,
  Copy,
  Trash2,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  Check,
  X,
  Upload,
} from 'lucide-react';
import type { SiteSettings, Product, Category, HomeTabCustomLabels } from '../../types/index.ts';
import {
  HOMEPAGE_SECTION_LIBRARY,
  resolveHomepageSections,
  buildHomepageSectionsPatch,
  resolveMidPromoBannersList,
  type HomepageSectionConfig,
  type HomepageLibraryItem,
} from '../../utils/homepageSectionsEngine.ts';
import { DEFAULT_FLASH_SALE_BANNER } from '../../data/defaultPolicies.ts';
import { normalizeMidPromoBanner } from '../../utils/midPromoBannerEngine.ts';
import { AdminHeroSlidesManager } from './AdminHeroSlidesManager.tsx';
import { AdminPromoGridManager } from './AdminPromoGridManager.tsx';
import { AdminMidPromoBanner } from './AdminMidPromoBanner.tsx';

export interface AdminHomepageSectionManagerProps {
  settings: SiteSettings;
  products: Product[];
  categories: Category[];
  onSavePatch: (patch: Partial<SiteSettings>) => Promise<void>;
  onSaveHeroBanners: (banners: any[], extraSettings?: Partial<SiteSettings>) => Promise<void>;
  onOpenHeaderBarEditor?: () => void;
  initialEditingSectionKind?: 'hero' | 'promo_grid' | 'mid_promo' | null;
}

export const AdminHomepageSectionManager: React.FC<AdminHomepageSectionManagerProps> = ({
  settings,
  products,
  categories,
  onSavePatch,
  onSaveHeroBanners,
  onOpenHeaderBarEditor,
  initialEditingSectionKind = null,
}) => {
  const allSections = resolveHomepageSections(settings);
  const activeSections = allSections.filter((s) => !s.removed);

  // If navigated via legacy deep-link (?subtab=promo_grid or ?subtab=promo), open that section editor
  const [activeEditorSectionId, setActiveEditorSectionId] = useState<string | null>(() => {
    if (initialEditingSectionKind === 'promo_grid') return 'sec-promo-grid';
    if (initialEditingSectionKind === 'mid_promo') return 'sec-mid-promo';
    return null;
  });

  // Popup editors for small sections (slider_1, slider_2, custom_slider, category_grid, image_text)
  const [popupSection, setPopupSection] = useState<HomepageSectionConfig | null>(null);
  const [sliderTitleDraft, setSliderTitleDraft] = useState('');
  const [sliderCategoryDraft, setSliderCategoryDraft] = useState('All');
  const [homeTabsDraft, setHomeTabsDraft] = useState<HomeTabCustomLabels>(settings.homeTabs || {});
  const [catStyleDraft, setCatStyleDraft] = useState<'box' | 'circle' | 'icon'>(
    settings.categoryDisplayStyle || 'box'
  );
  const [imgTextDraft, setImgTextDraft] = useState({
    title: '',
    body: '',
    image: '',
    imageSide: 'left' as 'left' | 'right',
    buttonText: 'শপ দেখুন',
    buttonLink: 'shop',
  });
  const [isPopupSaving, setIsPopupSaving] = useState(false);

  // Add Section Library Modal
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);

  // Remove Confirmation Modal ("মুছবেন? পরে আবার যোগ করা যাবে")
  const [sectionToDelete, setSectionToDelete] = useState<HomepageSectionConfig | null>(null);

  // Drag reorder state
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  // Switch auto-save serialization & "সংরক্ষিত ✓" feedback
  const [savingSwitchId, setSavingSwitchId] = useState<string | null>(null);
  const [savedTickId, setSavedTickId] = useState<string | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const imgUploadRef = useRef<HTMLInputElement | null>(null);

  const triggerSavedTick = (id: string) => {
    setSavedTickId(id);
    setTimeout(() => {
      setSavedTickId((prev) => (prev === id ? null : prev));
    }, 1800);
  };

  const commitSectionsUpdate = async (
    nextAllSections: HomepageSectionConfig[],
    tickId: string,
    extraPatch?: Partial<SiteSettings>
  ) => {
    setSavingSwitchId(tickId);
    const patch = {
      ...buildHomepageSectionsPatch(settings, nextAllSections),
      ...(extraPatch || {}),
    };
    const nextTask = saveQueueRef.current
      .catch(() => {})
      .then(async () => {
        await onSavePatch(patch);
      });
    saveQueueRef.current = nextTask;
    try {
      await nextTask;
      triggerSavedTick(tickId);
    } finally {
      setSavingSwitchId((prev) => (prev === tickId ? null : prev));
    }
  };

  const handleToggleSectionSwitch = (sec: HomepageSectionConfig) => {
    const nextEnabled = !sec.enabled;
    const nextAll = allSections.map((item) =>
      item.id === sec.id ? { ...item, enabled: nextEnabled } : item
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
    const newId = `sec-${sec.kind}-${Date.now()}`;
    const cloned: HomepageSectionConfig = {
      ...JSON.parse(JSON.stringify(sec)),
      id: newId,
      nameBn: `${sec.nameBn} (কপি)`,
      removed: false,
    };
    if (sec.kind === 'mid_promo' && !cloned.customBanner) {
      cloned.kind = 'custom_banner';
      cloned.customBanner = normalizeMidPromoBanner(
        settings.flashSaleBanner || DEFAULT_FLASH_SALE_BANNER
      );
    } else if ((sec.kind === 'slider_1' || sec.kind === 'slider_2') && !cloned.customSlider) {
      cloned.kind = 'custom_slider';
      cloned.customSlider = {
        title: cloned.nameBn,
        categoryFilter: 'All',
        sortBy: 'popular',
        limit: 8,
      };
    }

    const idx = allSections.findIndex((s) => s.id === sec.id);
    const nextAll = [...allSections];
    nextAll.splice(idx + 1, 0, cloned);
    commitSectionsUpdate(nextAll, cloned.id);
  };

  const handleConfirmDeleteSection = () => {
    if (!sectionToDelete) return;
    const target = sectionToDelete;
    setSectionToDelete(null);
    // Keep content by marking removed: true so re-adding restores it
    const nextAll = allSections.map((item) =>
      item.id === target.id ? { ...item, removed: true } : item
    );
    commitSectionsUpdate(nextAll, target.id);
  };

  const handleAddFromLibrary = (item: HomepageLibraryItem) => {
    setIsLibraryOpen(false);
    // If a removed section of this kind exists, restore it with its saved content
    const removedMatch = allSections.find((s) => s.removed && s.kind === item.kind);
    if (removedMatch) {
      const restored = allSections.map((s) =>
        s.id === removedMatch.id ? { ...s, removed: false, enabled: true } : s
      );
      commitSectionsUpdate(restored, removedMatch.id);
      return;
    }

    const newId = `sec-${item.libraryKey}-${Date.now()}`;
    let newSection: HomepageSectionConfig;

    if (item.libraryKey === 'banner') {
      newSection = {
        id: newId,
        kind: 'custom_banner',
        nameBn: 'ব্যানার',
        enabled: true,
        customBanner: normalizeMidPromoBanner(
          settings.flashSaleBanner || DEFAULT_FLASH_SALE_BANNER
        ),
      };
    } else if (item.libraryKey === 'slider') {
      newSection = {
        id: newId,
        kind: 'custom_slider',
        nameBn: 'পণ্য স্লাইডার',
        enabled: true,
        customSlider: {
          title: 'পণ্য স্লাইডার',
          categoryFilter: 'All',
          sortBy: 'popular',
          limit: 8,
        },
      };
    } else if (item.libraryKey === 'category_grid') {
      newSection = {
        id: newId,
        kind: 'category_grid',
        nameBn: 'ক্যাটাগরি গ্রিড',
        enabled: true,
        customCategoryGrid: {
          title: 'ক্যাটাগরি',
          displayStyle: settings.categoryDisplayStyle || 'box',
        },
      };
    } else if (item.libraryKey === 'image_text') {
      newSection = {
        id: newId,
        kind: 'image_text',
        nameBn: 'ছবি+লেখা',
        enabled: true,
        customImageText: {
          title: 'বিশেষ কালেকশন',
          body: '',
          image: '',
          imageSide: 'left',
          buttonText: 'শপ দেখুন',
          buttonLink: 'shop',
        },
      };
    } else {
      newSection = {
        id: newId,
        kind: item.kind,
        nameBn: item.labelBn,
        enabled: true,
      };
    }

    const activeList = allSections.filter((s) => !s.removed);
    const removedList = allSections.filter((s) => s.removed);
    commitSectionsUpdate([...activeList, newSection, ...removedList], newSection.id);
  };

  const handleRestoreRemovedSection = (sec: HomepageSectionConfig) => {
    setIsLibraryOpen(false);
    const nextAll = allSections.map((s) =>
      s.id === sec.id ? { ...s, removed: false, enabled: true } : s
    );
    commitSectionsUpdate(nextAll, sec.id);
  };

  const handleOpenEditSection = (sec: HomepageSectionConfig) => {
    if (sec.kind === 'top_offer_bar') {
      onOpenHeaderBarEditor?.();
      return;
    }
    if (
      sec.kind === 'hero' ||
      sec.kind === 'promo_grid' ||
      sec.kind === 'mid_promo' ||
      sec.kind === 'custom_banner'
    ) {
      setActiveEditorSectionId(sec.id);
      return;
    }

    // Small popup editors
    if (sec.kind === 'slider_1') {
      setSliderTitleDraft(
        settings.homeSliderSections?.section1?.titleBn || sec.nameBn || 'পণ্য স্লাইডার ১'
      );
      setHomeTabsDraft(settings.homeTabs || {});
      setPopupSection(sec);
      return;
    }
    if (sec.kind === 'slider_2') {
      setSliderTitleDraft(
        settings.homeSliderSections?.section2?.titleBn || sec.nameBn || 'পণ্য স্লাইডার ২'
      );
      setHomeTabsDraft(settings.homeTabs || {});
      setPopupSection(sec);
      return;
    }
    if (sec.kind === 'custom_slider') {
      setSliderTitleDraft(sec.customSlider?.title || sec.nameBn || 'পণ্য স্লাইডার');
      setSliderCategoryDraft(sec.customSlider?.categoryFilter || 'All');
      setPopupSection(sec);
      return;
    }
    if (sec.kind === 'category_grid') {
      setCatStyleDraft(
        sec.customCategoryGrid?.displayStyle || settings.categoryDisplayStyle || 'box'
      );
      setPopupSection(sec);
      return;
    }
    if (sec.kind === 'image_text') {
      setImgTextDraft(
        sec.customImageText || {
          title: sec.nameBn || 'ছবি+লেখা',
          body: '',
          image: '',
          imageSide: 'left',
          buttonText: 'শপ দেখুন',
          buttonLink: 'shop',
        }
      );
      setPopupSection(sec);
      return;
    }
    setPopupSection(sec);
  };

  const handleSavePopupEditor = async () => {
    if (!popupSection) return;
    setIsPopupSaving(true);
    try {
      if (popupSection.kind === 'slider_1') {
        const cleanTitle = sliderTitleDraft.trim() || 'পণ্য স্লাইডার ১';
        await onSavePatch({
          homeTabs: homeTabsDraft,
          homeSliderSections: {
            ...(settings.homeSliderSections || {}),
            section1: {
              ...(settings.homeSliderSections?.section1 || { enabled: true }),
              titleBn: cleanTitle,
              titleEn: cleanTitle,
            },
          },
        });
      } else if (popupSection.kind === 'slider_2') {
        const cleanTitle = sliderTitleDraft.trim() || 'পণ্য স্লাইডার ২';
        await onSavePatch({
          homeTabs: homeTabsDraft,
          homeSliderSections: {
            ...(settings.homeSliderSections || {}),
            section2: {
              ...(settings.homeSliderSections?.section2 || { enabled: true }),
              titleBn: cleanTitle,
              titleEn: cleanTitle,
            },
          },
        });
      } else if (popupSection.kind === 'custom_slider') {
        const cleanTitle = sliderTitleDraft.trim() || 'পণ্য স্লাইডার';
        const nextAll = allSections.map((s) =>
          s.id === popupSection.id
            ? {
                ...s,
                nameBn: cleanTitle,
                customSlider: {
                  title: cleanTitle,
                  categoryFilter: sliderCategoryDraft,
                  sortBy: s.customSlider?.sortBy || 'popular',
                  limit: s.customSlider?.limit || 8,
                },
              }
            : s
        );
        await commitSectionsUpdate(nextAll, popupSection.id);
      } else if (popupSection.kind === 'category_grid') {
        const nextAll = allSections.map((s) =>
          s.id === popupSection.id
            ? {
                ...s,
                customCategoryGrid: {
                  title: s.customCategoryGrid?.title || 'ক্যাটাগরি',
                  displayStyle: catStyleDraft,
                },
              }
            : s
        );
        await commitSectionsUpdate(nextAll, popupSection.id, {
          categoryDisplayStyle: catStyleDraft,
        });
      } else if (popupSection.kind === 'image_text') {
        const cleanTitle = imgTextDraft.title.trim() || 'ছবি+লেখা';
        const nextAll = allSections.map((s) =>
          s.id === popupSection.id
            ? {
                ...s,
                nameBn: cleanTitle,
                customImageText: {
                  ...imgTextDraft,
                  title: cleanTitle,
                },
              }
            : s
        );
        await commitSectionsUpdate(nextAll, popupSection.id);
      }
      triggerSavedTick(popupSection.id);
      setPopupSection(null);
    } finally {
      setIsPopupSaving(false);
    }
  };

  const getSectionSummaryBadge = (sec: HomepageSectionConfig): string => {
    if (sec.kind === 'hero') {
      const count = (settings.heroBanners || []).filter((b) => b.enabled !== false).length;
      return `${count} স্লাইড`;
    }
    if (sec.kind === 'top_offer_bar') {
      return settings.announcementBarText?.trim()
        ? settings.announcementBarText.trim().slice(0, 32)
        : 'ফাঁকা';
    }
    if (sec.kind === 'promo_grid') {
      const count = (settings.promoGrid?.cards || []).filter((c) => c.enabled !== false).length;
      return `${count} কার্ড`;
    }
    if (sec.kind === 'mid_promo') {
      const count = resolveMidPromoBannersList(settings).length;
      return `${count} ব্যানার`;
    }
    if (sec.kind === 'slider_1') {
      return settings.homeSliderSections?.section1?.titleBn || 'জনপ্রিয় · ট্রেন্ডিং';
    }
    if (sec.kind === 'slider_2') {
      return settings.homeSliderSections?.section2?.titleBn || 'বেস্ট সেলস · হট ডিল';
    }
    if (sec.kind === 'trust_strip') {
      return '৪ ব্যাজ';
    }
    if (sec.kind === 'recently_viewed') {
      return 'স্বয়ংক্রিয়';
    }
    if (sec.kind === 'category_grid') {
      const st = sec.customCategoryGrid?.displayStyle || settings.categoryDisplayStyle || 'box';
      return st === 'circle' ? 'সার্কেল' : st === 'icon' ? 'আইকন' : 'বক্স';
    }
    if (sec.kind === 'custom_banner') {
      return sec.customBanner?.title?.slice(0, 28) || 'ব্যানার';
    }
    if (sec.kind === 'custom_slider') {
      return sec.customSlider?.categoryFilter && sec.customSlider.categoryFilter !== 'All'
        ? sec.customSlider.categoryFilter
        : 'সব ক্যাটাগরি';
    }
    if (sec.kind === 'image_text') {
      return sec.customImageText?.title || 'ছবি+লেখা';
    }
    return '';
  };

  // Focused sub-page view for Hero Slides, Promo Grid, or Mid Promo Banner
  const activeEditorSection = activeEditorSectionId
    ? allSections.find((s) => s.id === activeEditorSectionId) || null
    : null;

  if (activeEditorSection) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between bg-white rounded-2xl border border-slate-200 px-4 py-3 shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveEditorSectionId(null)}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#0F766E]" />
            <span>হোমপেজ সেকশন</span>
          </button>
          <span className="text-sm font-extrabold text-slate-900">
            {activeEditorSection.nameBn}
          </span>
        </div>

        {activeEditorSection.kind === 'hero' && (
          <AdminHeroSlidesManager
            slides={settings.heroBanners || []}
            heroTransition={settings.heroTransition}
            heroRotationSeconds={settings.heroRotationSeconds}
            products={products}
            categories={categories}
            onSave={onSaveHeroBanners}
          />
        )}

        {activeEditorSection.kind === 'promo_grid' && (
          <AdminPromoGridManager
            promoGridSettings={settings.promoGrid}
            products={products}
            categories={categories}
            onSavePromoGrid={async (promoGrid) => {
              await onSavePatch({ promoGrid });
            }}
          />
        )}

        {(activeEditorSection.kind === 'mid_promo' ||
          activeEditorSection.kind === 'custom_banner') && (
          <AdminMidPromoBanner
            settings={settings}
            products={products}
            categories={categories}
            onSaveFlashSaleBanner={async (flashSaleBanner, midPromoBanners) => {
              if (activeEditorSection.kind === 'custom_banner') {
                const nextAll = allSections.map((s) =>
                  s.id === activeEditorSection.id
                    ? { ...s, customBanner: flashSaleBanner }
                    : s
                );
                await commitSectionsUpdate(nextAll, activeEditorSection.id);
              } else {
                await onSavePatch({
                  flashSaleBanner,
                  ...(midPromoBanners ? { midPromoBanners } : {}),
                });
              }
            }}
          />
        )}
      </div>
    );
  }

  const removedBuiltInSections = allSections.filter((s) => s.removed);

  return (
    <div data-testid="homepage-section-manager" className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-extrabold text-slate-900">হোমপেজ</h3>
          <button
            type="button"
            data-testid="add-homepage-section-btn"
            onClick={() => setIsLibraryOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>+ সেকশন যোগ করুন</span>
          </button>
        </div>

        {/* Ordered Homepage Sections List */}
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
          {activeSections.map((sec, idx) => {
            const summaryText = getSectionSummaryBadge(sec);
            const isSavingThis = savingSwitchId === sec.id;
            const showSavedTick = savedTickId === sec.id;

            return (
              <div
                key={sec.id}
                data-testid={`homepage-section-row-${sec.id}`}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                }}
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
                {/* Left: Drag Handle + Order + Name + Summary Chip */}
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

                  <span className="text-sm font-bold text-slate-900 truncate">
                    {sec.nameBn}
                  </span>

                  {summaryText && (
                    <span className="px-2 py-0.5 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/30 text-[11px] font-semibold text-slate-700 truncate max-w-[180px]">
                      {summaryText}
                    </span>
                  )}

                  {showSavedTick && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                      <span>সংরক্ষিত ✓</span>
                    </span>
                  )}
                </div>

                {/* Right: On/Off Switch + সম্পাদনা + কপি + মুছুন */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={sec.enabled}
                    disabled={isSavingThis}
                    data-testid={`homepage-section-switch-${sec.id}`}
                    onClick={() => handleToggleSectionSwitch(sec)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      sec.enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                    } ${isSavingThis ? 'opacity-60' : ''}`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-2xs transition ${
                        sec.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    data-testid={`homepage-section-edit-${sec.id}`}
                    onClick={() => handleOpenEditSection(sec)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#0F766E] text-xs font-bold text-slate-700 hover:text-[#0F766E] transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>সম্পাদনা</span>
                  </button>

                  <button
                    type="button"
                    data-testid={`homepage-section-copy-${sec.id}`}
                    onClick={() => handleDuplicateSection(sec)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>কপি</span>
                  </button>

                  <button
                    type="button"
                    data-testid={`homepage-section-delete-${sec.id}`}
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

      {/* "+ সেকশন যোগ করুন" Library Modal */}
      {isLibraryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            data-testid="homepage-section-library-modal"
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
                  data-testid={`library-add-${lib.libraryKey}`}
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

      {/* Remove Section Confirmation Modal ("মুছবেন? পরে আবার যোগ করা যাবে") */}
      {sectionToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            data-testid="delete-homepage-section-modal"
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
                data-testid="confirm-delete-homepage-section-btn"
                onClick={handleConfirmDeleteSection}
                className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-bold text-white cursor-pointer"
              >
                মুছুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Small Section Popup Editor */}
      {popupSection && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {popupSection.nameBn}
              </h3>
              <button
                type="button"
                onClick={() => setPopupSection(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(popupSection.kind === 'slider_1' || popupSection.kind === 'slider_2') && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    সেকশন নাম
                  </label>
                  <input
                    type="text"
                    value={sliderTitleDraft}
                    onChange={(e) => setSliderTitleDraft(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
                  />
                </div>
                {popupSection.kind === 'slider_1' ? (
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        ট্যাব ১
                      </label>
                      <input
                        type="text"
                        value={homeTabsDraft.popular || ''}
                        onChange={(e) =>
                          setHomeTabsDraft((prev) => ({ ...prev, popular: e.target.value }))
                        }
                        placeholder="জনপ্রিয়"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        ট্যাব ২
                      </label>
                      <input
                        type="text"
                        value={homeTabsDraft.trending || ''}
                        onChange={(e) =>
                          setHomeTabsDraft((prev) => ({ ...prev, trending: e.target.value }))
                        }
                        placeholder="ট্রেন্ডিং"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        ট্যাব ৩
                      </label>
                      <input
                        type="text"
                        value={homeTabsDraft.fashion || ''}
                        onChange={(e) =>
                          setHomeTabsDraft((prev) => ({ ...prev, fashion: e.target.value }))
                        }
                        placeholder="ফ্যাশন"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        ট্যাব ১
                      </label>
                      <input
                        type="text"
                        value={homeTabsDraft.bestSales || ''}
                        onChange={(e) =>
                          setHomeTabsDraft((prev) => ({ ...prev, bestSales: e.target.value }))
                        }
                        placeholder="বেস্ট সেলস"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        ট্যাব ২
                      </label>
                      <input
                        type="text"
                        value={homeTabsDraft.hotDeals || ''}
                        onChange={(e) =>
                          setHomeTabsDraft((prev) => ({ ...prev, hotDeals: e.target.value }))
                        }
                        placeholder="হট ডিল"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {popupSection.kind === 'custom_slider' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    শিরোনাম
                  </label>
                  <input
                    type="text"
                    value={sliderTitleDraft}
                    onChange={(e) => setSliderTitleDraft(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    ক্যাটাগরি
                  </label>
                  <select
                    value={sliderCategoryDraft}
                    onChange={(e) => setSliderCategoryDraft(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 bg-white"
                  >
                    <option value="All">সব ক্যাটাগরি</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.name}>
                        {cat.banglaName || cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {popupSection.kind === 'category_grid' && (
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">স্টাইল</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'box' as const, label: 'বক্স' },
                    { id: 'circle' as const, label: 'সার্কেল' },
                    { id: 'icon' as const, label: 'আইকন' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCatStyleDraft(opt.id)}
                      className={`py-2.5 rounded-xl border text-xs font-bold cursor-pointer ${
                        catStyleDraft === opt.id
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {popupSection.kind === 'image_text' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    শিরোনাম
                  </label>
                  <input
                    type="text"
                    value={imgTextDraft.title}
                    onChange={(e) =>
                      setImgTextDraft((prev) => ({ ...prev, title: e.target.value }))
                    }
                    className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    লেখা
                  </label>
                  <textarea
                    rows={3}
                    value={imgTextDraft.body}
                    onChange={(e) =>
                      setImgTextDraft((prev) => ({ ...prev, body: e.target.value }))
                    }
                    className="w-full p-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-5">
                    <input
                      ref={imgUploadRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            setImgTextDraft((prev) => ({ ...prev, image: reader.result as string }));
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => imgUploadRef.current?.click()}
                      className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>ছবি আপলোড</span>
                    </button>
                  </div>
                  <div className="col-span-7">
                    <input
                      type="text"
                      value={imgTextDraft.image}
                      onChange={(e) =>
                        setImgTextDraft((prev) => ({ ...prev, image: e.target.value }))
                      }
                      placeholder="ছবির URL"
                      className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      ছবির পাশ
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setImgTextDraft((prev) => ({ ...prev, imageSide: 'left' }))
                        }
                        className={`h-9 rounded-lg border text-xs font-bold cursor-pointer ${
                          imgTextDraft.imageSide === 'left'
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        বামে
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setImgTextDraft((prev) => ({ ...prev, imageSide: 'right' }))
                        }
                        className={`h-9 rounded-lg border text-xs font-bold cursor-pointer ${
                          imgTextDraft.imageSide === 'right'
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        ডানে
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      বাটন লেখা
                    </label>
                    <input
                      type="text"
                      value={imgTextDraft.buttonText}
                      onChange={(e) =>
                        setImgTextDraft((prev) => ({ ...prev, buttonText: e.target.value }))
                      }
                      className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
                </div>
              </div>
            )}

            {(popupSection.kind === 'trust_strip' || popupSection.kind === 'recently_viewed') && (
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-xs font-bold text-slate-800">{popupSection.nameBn}</span>
                <button
                  type="button"
                  onClick={() => {
                    handleToggleSectionSwitch(popupSection);
                    setPopupSection(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    popupSection.enabled
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {popupSection.enabled ? 'চালু আছে' : 'বন্ধ আছে'}
                </button>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPopupSection(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              {popupSection.kind !== 'trust_strip' &&
                popupSection.kind !== 'recently_viewed' && (
                  <button
                    type="button"
                    disabled={isPopupSaving}
                    onClick={handleSavePopupEditor}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>সংরক্ষণ করুন</span>
                  </button>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
