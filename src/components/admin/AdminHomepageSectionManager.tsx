import React, { useState, useRef } from 'react';
import {
  GripVertical,
  Plus,
  Copy,
  Trash2,
  ArrowUp,
  ArrowDown,
  X,
  Image,
  Megaphone,
  LayoutGrid,
  Sparkles,
  ShieldCheck,
  History,
  SlidersHorizontal,
  Layers,
} from 'lucide-react';
import type { SiteSettings, Product, Category } from '../../types/index.ts';
import {
  HOMEPAGE_SECTION_LIBRARY,
  resolveHomepageSections,
  buildHomepageSectionsPatch,
  resolveMidPromoBannersList,
  createNewHomepageSection,
  duplicateHomepageSection,
  type HomepageSectionConfig,
  type HomepageLibraryItem,
} from '../../utils/homepageSectionsEngine.ts';
import { getCleanPromoGridSettings } from '../../data/defaultPromoBanners.ts';
import { describeProductSliderSourceBn } from '../../utils/homeCollectionMatcher.ts';
import { toBanglaDigits } from '../../utils/formatters.ts';

export interface AdminHomepageSectionManagerProps {
  settings: SiteSettings;
  products: Product[];
  categories: Category[];
  onSavePatch: (patch: Partial<SiteSettings>) => Promise<void>;
  onSaveHeroBanners?: (banners: any[], extraSettings?: Partial<SiteSettings>) => Promise<void>;
  onOpenHeaderBarEditor?: () => void;
  onOpenSectionsLibrary?: () => void;
  initialEditingSectionKind?: 'hero' | 'promo_grid' | 'mid_promo' | null;
}

export const AdminHomepageSectionManager: React.FC<AdminHomepageSectionManagerProps> = ({
  settings,
  categories,
  onSavePatch,
  onOpenSectionsLibrary,
}) => {
  const allSections = resolveHomepageSections(settings, categories);
  const activeSections = allSections.filter((s) => !s.removed);
  const removedBuiltInSections = allSections.filter((s) => s.removed);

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
    } catch (err) {
      console.error('[AdminHomepageSectionManager] Save failed:', err);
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

  const handleAddFromLibrary = (item: HomepageLibraryItem) => {
    setIsLibraryOpen(false);
    // For singleton built-ins (hero / promo_grid), restore if soft-removed;
    // for product_slider and banner, always create a fresh independent section.
    if (item.libraryKey === 'hero' || item.libraryKey === 'promo_grid') {
      const removedMatch = allSections.find((s) => s.removed && s.kind === item.kind);
      if (removedMatch) {
        const restored = allSections.map((s) =>
          s.id === removedMatch.id ? { ...s, removed: false, enabled: true } : s
        );
        commitSectionsUpdate(restored, removedMatch.id);
        return;
      }
    }

    const newSection = createNewHomepageSection(item.libraryKey, allSections, settings);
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

  const getBlockIcon = (sec: HomepageSectionConfig) => {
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

  const getSectionSummaryBadge = (sec: HomepageSectionConfig): string => {
    if (sec.kind === 'hero') {
      const count = (settings.heroBanners || []).filter((b) => b.enabled !== false).length;
      return `${toBanglaDigits(count)} স্লাইড`;
    }
    if (sec.kind === 'top_offer_bar') {
      return settings.announcementBarText?.trim()
        ? settings.announcementBarText.trim().slice(0, 32)
        : 'ফাঁকা';
    }
    if (sec.kind === 'promo_grid') {
      const cleanPromo = getCleanPromoGridSettings(settings.promoGrid);
      const count = (cleanPromo.banners || []).filter((c) => c.enabled !== false).length;
      return `${toBanglaDigits(count)} কার্ড`;
    }
    if (sec.kind === 'mid_promo') {
      const count = resolveMidPromoBannersList(settings).length;
      return `${toBanglaDigits(count)} ব্যানার`;
    }
    if (sec.kind === 'product_slider') {
      const sourceText = describeProductSliderSourceBn(sec.productSlider, categories);
      const limit = sec.productSlider?.limit || 12;
      return `${sourceText} · ${toBanglaDigits(limit)}টি`;
    }
    if (sec.kind === 'trust_strip') {
      return '৪ ব্যাজ';
    }
    if (sec.kind === 'recently_viewed') {
      return 'স্বয়ংক্রিয়';
    }
    if (sec.kind === 'custom_banner') {
      return sec.customBanner?.title?.slice(0, 28) || 'ব্যানার';
    }
    if (sec.kind === 'category_grid') {
      const st = sec.customCategoryGrid?.displayStyle || settings.categoryDisplayStyle || 'box';
      return st === 'circle' ? 'সার্কেল' : st === 'icon' ? 'আইকন' : 'বক্স';
    }
    if (sec.kind === 'image_text') {
      return sec.customImageText?.title || 'ছবি+লেখা';
    }
    return '';
  };

  return (
    <div data-testid="homepage-section-manager" className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-extrabold text-slate-900">হোমপেজ</h3>
          <div className="flex items-center gap-2">
            {onOpenSectionsLibrary && (
              <button
                type="button"
                data-testid="goto-sections-library-btn"
                onClick={onOpenSectionsLibrary}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:border-[#0F766E] text-xs font-bold text-slate-700 hover:text-[#0F766E] transition-colors cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>সেকশন</span>
              </button>
            )}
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
        </div>

        {/* Layout-Only Section List (Same records & exact same names as সেকশন) */}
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
                {/* Left: Drag Handle + Up/Down + Block Icon + Exact Name + Summary Badge */}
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
                    {getBlockIcon(sec)}
                  </span>

                  <span className="text-sm font-bold text-slate-900 truncate">
                    {sec.nameBn}
                  </span>

                  {summaryText && (
                    <span className="px-2 py-0.5 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/30 text-[11px] font-semibold text-slate-700 truncate max-w-[230px]">
                      {summaryText}
                    </span>
                  )}

                  {showSavedTick && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                      <span>সংরক্ষিত ✓</span>
                    </span>
                  )}
                </div>

                {/* Right: On/Off Switch + কপি + মুছুন (Layout Only) */}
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

      {/* Remove Section Confirmation Modal */}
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
    </div>
  );
};
