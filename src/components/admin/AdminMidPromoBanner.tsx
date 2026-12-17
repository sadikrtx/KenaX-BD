import React, { useState, useMemo, useRef } from 'react';
import {
  Check,
  Monitor,
  Smartphone,
  Upload,
  Trash2,
  Plus,
  Edit3,
  Copy,
  GripVertical,
  ArrowUp,
  ArrowDown,
  X,
} from 'lucide-react';
import type {
  Category,
  FlashSaleBannerSettings,
  MidPromoDestinationType,
  MidPromoDeviceTarget,
  MidPromoLayoutType,
  MidPromoTextAlign,
  MidPromoTextPosition,
  Product,
  SiteSettings,
} from '../../types/index.ts';
import { DEFAULT_FLASH_SALE_BANNER } from '../../data/defaultPolicies.ts';
import {
  MID_PROMO_COLOR_PRESETS,
  MID_PROMO_LAYOUT_CHOICES,
  MID_PROMO_TEXT_POSITIONS,
  normalizeMidPromoBanner,
  resolveMidPromoColors,
  resolveMidPromoDestinationSummary,
  compressMidPromoImageFile,
} from '../../utils/midPromoBannerEngine.ts';
import {
  resolveMidPromoBannersList,
  type MidPromoBannerRecord,
} from '../../utils/homepageSectionsEngine.ts';
import { saveSettingsToDB } from '../../lib/firebase.ts';
import { BrandColorInput } from './BrandColorInput';

export interface AdminMidPromoBannerProps {
  settings: SiteSettings;
  products: Product[];
  categories: Category[];
  onSaveFlashSaleBanner: (
    banner: FlashSaleBannerSettings,
    allBanners?: MidPromoBannerRecord[]
  ) => Promise<void> | void;
}

export const AdminMidPromoBanner: React.FC<AdminMidPromoBannerProps> = ({
  settings,
  products,
  categories,
  onSaveFlashSaleBanner,
}) => {
  const bannersList = useMemo(() => resolveMidPromoBannersList(settings), [settings]);

  // Locked summary/list view by default; editingBannerId is non-null only when editing
  const [editingBannerId, setEditingBannerId] = useState<string | null>(null);
  const [draft, setDraft] = useState<MidPromoBannerRecord>(() => bannersList[0]);

  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savedTickId, setSavedTickId] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [bannerToDelete, setBannerToDelete] = useState<MidPromoBannerRecord | null>(null);

  const [productSearch, setProductSearch] = useState<string>('');
  const [desktopImgMeta, setDesktopImgMeta] = useState<{ kb: number } | null>(null);
  const [mobileImgMeta, setMobileImgMeta] = useState<{ kb: number } | null>(null);
  const [isUploadingDesktop, setIsUploadingDesktop] = useState<boolean>(false);
  const [isUploadingMobile, setIsUploadingMobile] = useState<boolean>(false);

  const focalPadRef = useRef<HTMLDivElement | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const triggerSavedTick = (id: string) => {
    setSavedTickId(id);
    setTimeout(() => {
      setSavedTickId((prev) => (prev === id ? null : prev));
    }, 1800);
  };

  const commitBannersList = async (nextList: MidPromoBannerRecord[], tickId: string) => {
    const safeList =
      nextList.length > 0
        ? nextList
        : [
            {
              ...normalizeMidPromoBanner(DEFAULT_FLASH_SALE_BANNER),
              id: 'mid-banner-1',
              enabled: false,
            },
          ];
    const primary = safeList[0];
    const nextTask = saveQueueRef.current
      .catch(() => {})
      .then(async () => {
        await saveSettingsToDB({
          flashSaleBanner: primary,
          midPromoBanners: safeList,
        });
        await Promise.resolve(onSaveFlashSaleBanner(primary, safeList));
      });
    saveQueueRef.current = nextTask;
    await nextTask;
    triggerSavedTick(tickId);
  };

  const handleToggleBannerEnabled = (banner: MidPromoBannerRecord) => {
    const nextList = bannersList.map((b) =>
      b.id === banner.id ? { ...b, enabled: !(b.enabled !== false) } : b
    );
    commitBannersList(nextList, banner.id);
  };

  const handleOpenEdit = (banner: MidPromoBannerRecord) => {
    setDraft({ ...normalizeMidPromoBanner(banner), id: banner.id });
    setDesktopImgMeta(null);
    setMobileImgMeta(null);
    setEditingBannerId(banner.id);
  };

  const handleAddBanner = () => {
    const newId = `mid-banner-${Date.now()}`;
    const newBanner: MidPromoBannerRecord = {
      ...normalizeMidPromoBanner(DEFAULT_FLASH_SALE_BANNER),
      id: newId,
      title: 'নতুন প্রোমো ব্যানার',
      enabled: true,
    };
    setDraft(newBanner);
    setDesktopImgMeta(null);
    setMobileImgMeta(null);
    setEditingBannerId(newId);
  };

  const handleDuplicateBanner = (banner: MidPromoBannerRecord) => {
    const newId = `mid-banner-${Date.now()}`;
    const cloned: MidPromoBannerRecord = {
      ...normalizeMidPromoBanner(banner),
      id: newId,
      title: `${banner.title || 'ব্যানার'} (কপি)`,
    };
    const idx = bannersList.findIndex((b) => b.id === banner.id);
    const nextList = [...bannersList];
    nextList.splice(idx + 1, 0, cloned);
    commitBannersList(nextList, newId);
  };

  const handleConfirmDeleteBanner = () => {
    if (!bannerToDelete) return;
    const target = bannerToDelete;
    setBannerToDelete(null);
    if (bannersList.length <= 1) {
      const cleared: MidPromoBannerRecord = {
        ...normalizeMidPromoBanner(DEFAULT_FLASH_SALE_BANNER),
        id: target.id,
        title: '',
        subtitle: '',
        badge: '',
        discountTag: '',
        couponCode: '',
        image: '',
        mobileImage: '',
        enabled: false,
      };
      commitBannersList([cleared], target.id);
      return;
    }
    const nextList = bannersList.filter((b) => b.id !== target.id);
    commitBannersList(nextList, target.id);
  };

  const handleMoveBanner = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= bannersList.length ||
      toIdx >= bannersList.length ||
      fromIdx === toIdx
    ) {
      return;
    }
    const nextList = [...bannersList];
    const [moved] = nextList.splice(fromIdx, 1);
    nextList.splice(toIdx, 0, moved);
    commitBannersList(nextList, moved.id);
  };

  const updateField = <K extends keyof MidPromoBannerRecord>(
    key: K,
    val: MidPromoBannerRecord[K]
  ) => {
    setDraft((prev) => ({
      ...prev,
      [key]: val,
    }));
  };

  const handleSaveEditor = async () => {
    if (!editingBannerId) return;
    setIsSaving(true);
    try {
      const destSummary = resolveMidPromoDestinationSummary(draft, categories, products);
      const payload: MidPromoBannerRecord = {
        ...normalizeMidPromoBanner({
          ...draft,
          destinationLabel: destSummary.labelBn,
          buttonLink: destSummary.resolvedHref,
          updatedAt: new Date().toISOString(),
        }),
        id: editingBannerId,
      };
      const exists = bannersList.some((b) => b.id === editingBannerId);
      const nextList = exists
        ? bannersList.map((b) => (b.id === editingBannerId ? payload : b))
        : [...bannersList, payload];
      await commitBannersList(nextList, editingBannerId);
      setEditingBannerId(null);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancelEditor = () => {
    setEditingBannerId(null);
  };

  const handleUploadDesktop = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingDesktop(true);
    try {
      const res = await compressMidPromoImageFile(file, 1400, 0.84);
      updateField('image', res.dataUrl);
      setDesktopImgMeta({ kb: res.sizeKb });
    } finally {
      setIsUploadingDesktop(false);
      e.target.value = '';
    }
  };

  const handleUploadMobile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingMobile(true);
    try {
      const res = await compressMidPromoImageFile(file, 900, 0.84);
      updateField('mobileImage', res.dataUrl);
      setMobileImgMeta({ kb: res.sizeKb });
    } finally {
      setIsUploadingMobile(false);
      e.target.value = '';
    }
  };

  const handleFocalPadClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!focalPadRef.current) return;
    const rect = focalPadRef.current.getBoundingClientRect();
    const x = Math.round(Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)));
    const y = Math.round(Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)));
    updateField('focalPoint', { x, y });
  };

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products.slice(0, 20);
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.banglaName && p.banglaName.toLowerCase().includes(q)) ||
          String(p.id).toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [products, productSearch]);

  const colors = resolveMidPromoColors(draft);
  const destInfo = resolveMidPromoDestinationSummary(draft, categories, products);
  const layout: MidPromoLayoutType = draft.layout || 'text_over_image';
  const showImageControls = layout !== 'text_only';
  const showTextControls = layout !== 'image_only';
  const focalX = draft.focalPoint?.x ?? 50;
  const focalY = draft.focalPoint?.y ?? 50;
  const activePreviewImage =
    previewDevice === 'mobile' && draft.mobileImage ? draft.mobileImage : draft.image;

  // ============================================================================
  // VIEW 1: LOCKED SUMMARY LIST VIEW (+ ব্যানার, সম্পাদনা, কপি, মুছুন, Drag Reorder)
  // ============================================================================
  if (!editingBannerId) {
    return (
      <div data-testid="admin-mid-promo-banner-manager" className="space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-extrabold text-slate-900">মিড প্রোমো ব্যানার</h2>
            <button
              type="button"
              data-testid="add-mid-promo-banner-btn"
              onClick={handleAddBanner}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
              <span>ব্যানার</span>
            </button>
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
            {bannersList.map((b, idx) => {
              const bDest = resolveMidPromoDestinationSummary(b, categories, products);
              const isEnabled = b.enabled !== false;

              return (
                <div
                  key={b.id}
                  data-testid={`mid-promo-banner-row-${b.id}`}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex !== null && dragIndex !== idx) {
                      handleMoveBanner(dragIndex, idx);
                    }
                    setDragIndex(null);
                  }}
                  onDragEnd={() => setDragIndex(null)}
                  className={`p-3.5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                    dragIndex === idx ? 'bg-[#FFF9EC]' : 'hover:bg-slate-50/70'
                  }`}
                >
                  {/* Left: Drag Handle + Thumbnail + Title + Chips */}
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-600 p-1">
                      <GripVertical className="w-4 h-4" />
                    </span>
                    {bannersList.length > 1 && (
                      <div className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveBanner(idx, idx - 1)}
                          className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === bannersList.length - 1}
                          onClick={() => handleMoveBanner(idx, idx + 1)}
                          className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {b.image ? (
                      <img
                        src={b.image}
                        alt={b.title || 'Banner'}
                        className="w-14 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-10 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/30 flex items-center justify-center text-[10px] font-bold text-[#0F766E] shrink-0">
                        ব্যানার
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 truncate max-w-[240px]">
                          {b.title || 'শিরোনামহীন ব্যানার'}
                        </span>
                        {b.badge && (
                          <span className="px-2 py-0.5 rounded-md bg-[#FFF9EC] border border-[#F2A007]/35 text-[11px] font-bold text-slate-800">
                            {b.badge}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-semibold text-slate-600">
                          {bDest.labelBn}
                        </span>
                        {savedTickId === b.id && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                            সংরক্ষিত ✓
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Switch + সম্পাদনা + কপি + মুছুন */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isEnabled}
                      data-testid="mid-promo-enabled-switch"
                      onClick={() => handleToggleBannerEnabled(b)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                        isEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-2xs transition ${
                          isEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      data-testid={`mid-promo-edit-${b.id}`}
                      onClick={() => handleOpenEdit(b)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#0F766E] text-xs font-bold text-slate-700 hover:text-[#0F766E] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>সম্পাদনা</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`mid-promo-copy-${b.id}`}
                      onClick={() => handleDuplicateBanner(b)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>কপি</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`mid-promo-delete-${b.id}`}
                      onClick={() => setBannerToDelete(b)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-bold text-red-600 cursor-pointer"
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

        {/* Delete Banner Confirmation */}
        {bannerToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900">ব্যানারটি মুছবেন?</h3>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBannerToDelete(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteBanner}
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
  }

  // ============================================================================
  // VIEW 2: FOCUSED EDITOR (Sticky action bar ONLY while editing: সংরক্ষণ করুন / বাতিল)
  // ============================================================================
  return (
    <div data-testid="admin-mid-promo-banner-editor" className="space-y-5 pb-24">
      {/* Live Preview Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-bold text-slate-900">প্রিভিউ</span>
          <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setPreviewDevice('desktop')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                previewDevice === 'desktop'
                  ? 'bg-white text-[#0F766E] shadow-2xs'
                  : 'text-slate-600'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>ডেস্কটপ</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewDevice('mobile')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                previewDevice === 'mobile'
                  ? 'bg-white text-[#0F766E] shadow-2xs'
                  : 'text-slate-600'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>মোবাইল</span>
            </button>
          </div>
        </div>

        <div
          className={`mx-auto transition-all ${
            previewDevice === 'mobile' ? 'max-w-[360px]' : 'w-full'
          }`}
        >
          <div
            className="rounded-xl overflow-hidden border border-[#EDE7DD] relative min-h-[160px] flex items-center p-5"
            style={{ backgroundColor: colors.bgHex, color: colors.textHex }}
          >
            {layout !== 'text_only' && activePreviewImage && (
              <>
                <img
                  src={activePreviewImage}
                  alt={draft.title || 'Preview'}
                  className="absolute inset-0 w-full h-full object-cover"
                  style={{ objectPosition: `${focalX}% ${focalY}%` }}
                />
                {layout === 'text_over_image' && (
                  <div
                    className="absolute inset-0 bg-black"
                    style={{ opacity: (draft.overlayOpacity ?? 45) / 100 }}
                  />
                )}
              </>
            )}
            {layout !== 'image_only' && (
              <div className="relative z-10 space-y-1.5 max-w-lg">
                {(draft.badge || draft.discountTag) && (
                  <div className="flex flex-wrap gap-1.5">
                    {draft.badge && (
                      <span className="px-2 py-0.5 rounded bg-[#F2A007] text-[#1B1B1B] text-[10px] font-bold">
                        {draft.badge}
                      </span>
                    )}
                    {draft.discountTag && (
                      <span className="px-2 py-0.5 rounded bg-white/20 text-[10px] font-bold">
                        {draft.discountTag}
                      </span>
                    )}
                  </div>
                )}
                {draft.title && <h4 className="text-base font-extrabold">{draft.title}</h4>}
                {draft.subtitle && <p className="text-xs opacity-90">{draft.subtitle}</p>}
                {draft.buttonText && (
                  <span className="inline-block mt-1 px-3 py-1 rounded-lg bg-[#F2A007] text-[#1B1B1B] text-xs font-bold">
                    {draft.buttonText}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Layout Picker */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3">
        <span className="block text-sm font-bold text-slate-900">লেআউট</span>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {MID_PROMO_LAYOUT_CHOICES.map((choice) => {
            const isSelected = layout === choice.id;
            return (
              <button
                key={choice.id}
                type="button"
                onClick={() => updateField('layout', choice.id)}
                className={`p-3 rounded-xl border-2 text-left transition-all cursor-pointer ${
                  isSelected
                    ? 'border-[#0F766E] bg-[#FFF9EC]'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <span className="text-xs font-bold text-slate-900">{choice.labelBn}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Editor Two-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {showImageControls && (
          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4">
            <span className="block text-sm font-bold text-slate-900">ছবি</span>

            {/* Desktop Image */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700">ডেস্কটপ ছবি</label>
                {desktopImgMeta && (
                  <span className="text-[11px] font-bold text-[#0F766E]">
                    {desktopImgMeta.kb} KB
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isUploadingDesktop ? '...' : 'আপলোড'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadDesktop}
                    className="hidden"
                  />
                </label>
                <input
                  type="text"
                  value={draft.image || ''}
                  onChange={(e) => updateField('image', e.target.value)}
                  placeholder="ছবির URL"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>

            {/* Mobile Image */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700">মোবাইল ছবি</label>
                {mobileImgMeta && (
                  <span className="text-[11px] font-bold text-[#0F766E]">
                    {mobileImgMeta.kb} KB
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isUploadingMobile ? '...' : 'আপলোড'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadMobile}
                    className="hidden"
                  />
                </label>
                <input
                  type="text"
                  value={draft.mobileImage || ''}
                  onChange={(e) => updateField('mobileImage', e.target.value)}
                  placeholder="মোবাইল ছবির URL"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>

            {/* Focal Point Pad */}
            {draft.image && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">ফোকাল পয়েন্ট</span>
                  <span className="text-[11px] font-bold text-[#0F766E]">
                    {focalX}% × {focalY}%
                  </span>
                </div>
                <div
                  ref={focalPadRef}
                  onClick={handleFocalPadClick}
                  className="relative w-full h-32 rounded-xl overflow-hidden border border-slate-300 cursor-crosshair select-none bg-slate-900"
                >
                  <img
                    src={draft.image}
                    alt="Focal point"
                    className="w-full h-full object-cover opacity-85 pointer-events-none"
                  />
                  <div
                    className="absolute w-5 h-5 -ml-2.5 -mt-2.5 rounded-full border-2 border-white bg-[#F2A007] shadow-md pointer-events-none"
                    style={{ left: `${focalX}%`, top: `${focalY}%` }}
                  />
                </div>
              </div>
            )}

            {layout === 'text_over_image' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700">ওভারলে</label>
                  <span className="text-xs font-bold text-[#0F766E]">
                    {draft.overlayOpacity ?? 45}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={draft.overlayOpacity ?? 45}
                  onChange={(e) => updateField('overlayOpacity', Number(e.target.value))}
                  className="w-full accent-[#0F766E] cursor-pointer"
                />
              </div>
            )}
          </div>
        )}

        {showTextControls && (
          <div
            className={`${
              showImageControls ? 'lg:col-span-6' : 'lg:col-span-12'
            } bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4`}
          >
            <span className="block text-sm font-bold text-slate-900">লেখা ও বাটন</span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ব্যাজ</label>
                <input
                  type="text"
                  value={draft.badge || ''}
                  onChange={(e) => updateField('badge', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ছাড় ট্যাগ</label>
                <input
                  type="text"
                  value={draft.discountTag ?? draft.discount ?? ''}
                  onChange={(e) => {
                    updateField('discountTag', e.target.value);
                    updateField('discount', e.target.value);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">শিরোনাম</label>
              <input
                type="text"
                value={draft.title || ''}
                onChange={(e) => updateField('title', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">বিবরণ</label>
              <textarea
                rows={2}
                value={draft.subtitle || ''}
                onChange={(e) => updateField('subtitle', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">বাটন লেখা</label>
                <input
                  type="text"
                  value={draft.buttonText || ''}
                  onChange={(e) => updateField('buttonText', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">কুপন কোড</label>
                <input
                  type="text"
                  value={draft.couponCode || ''}
                  onChange={(e) => updateField('couponCode', e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono font-bold uppercase"
                />
              </div>
            </div>

            {/* Destination */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700">গন্তব্য</label>
                <span className="text-[11px] font-bold text-[#0F766E]">{destInfo.labelBn}</span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {(
                  [
                    { id: 'shop', label: 'শপ' },
                    { id: 'category', label: 'ক্যাটাগরি' },
                    { id: 'product', label: 'পণ্য' },
                    { id: 'home', label: 'হোম' },
                    { id: 'custom', label: 'URL' },
                    { id: 'none', label: 'লিংক নেই' },
                  ] as Array<{ id: MidPromoDestinationType; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      updateField('destinationType', item.id);
                      if (item.id === 'shop' || item.id === 'home' || item.id === 'none') {
                        updateField('destinationValue', '');
                      }
                    }}
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                      (draft.destinationType || 'shop') === item.id
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {draft.destinationType === 'category' && (
                <select
                  value={draft.destinationValue || ''}
                  onChange={(e) => updateField('destinationValue', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  <option value="">ক্যাটাগরি নির্বাচন করুন</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.banglaName ? `${cat.banglaName} (${cat.name})` : cat.name}
                    </option>
                  ))}
                </select>
              )}

              {draft.destinationType === 'product' && (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="পণ্য খুঁজুন..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                  <select
                    value={draft.destinationValue || ''}
                    onChange={(e) => updateField('destinationValue', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  >
                    <option value="">পণ্য নির্বাচন করুন</option>
                    {filteredProducts.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.banglaName ? `${p.banglaName} — ${p.name}` : p.name} (৳{p.price})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {draft.destinationType === 'custom' && (
                <input
                  type="text"
                  value={draft.destinationValue || ''}
                  onChange={(e) => updateField('destinationValue', e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                />
              )}
            </div>

            {/* Position / Alignment / Color */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              {layout === 'text_over_image' && (
                <div>
                  <span className="block text-xs font-bold text-slate-700 mb-1.5">অবস্থান</span>
                  <div className="grid grid-cols-3 gap-1 w-28 bg-slate-100 p-1 rounded-xl border border-slate-200">
                    {MID_PROMO_TEXT_POSITIONS.map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() =>
                          updateField('textPosition', pos.id as MidPromoTextPosition)
                        }
                        className={`h-6 rounded-md text-[10px] font-bold cursor-pointer ${
                          (draft.textPosition || 'center-left') === pos.id
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-white text-slate-500'
                        }`}
                      >
                        •
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <span className="block text-xs font-bold text-slate-700 mb-1.5">সারিবদ্ধতা</span>
                <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                  {(
                    [
                      { id: 'left', label: 'বাম' },
                      { id: 'center', label: 'মাঝে' },
                      { id: 'right', label: 'ডান' },
                    ] as Array<{ id: MidPromoTextAlign; label: string }>
                  ).map((al) => (
                    <button
                      key={al.id}
                      type="button"
                      onClick={() => updateField('textAlign', al.id)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        (draft.textAlign || 'left') === al.id
                          ? 'bg-white text-[#0F766E] shadow-2xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {al.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Background & Text Colors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <div className="space-y-2">
                <span className="block text-xs font-bold text-slate-700">ব্যাকগ্রাউন্ড রং</span>
                <div className="flex flex-wrap gap-1.5">
                  {MID_PROMO_COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          bgPreset: preset.id,
                          customBgColor: '',
                        }))
                      }
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                        !draft.customBgColor && (draft.bgPreset || 'deep_teal') === preset.id
                          ? 'border-[#0F766E] bg-[#FFF9EC] text-slate-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-black/15"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span>{preset.labelBn}</span>
                    </button>
                  ))}
                </div>
                <BrandColorInput
                  label="কাস্টম ব্যাকগ্রাউন্ড"
                  value={draft.customBgColor || ''}
                  defaultValue="#0E6B5C"
                  onChange={(hex) =>
                    setDraft((prev) => ({
                      ...prev,
                      customBgColor: hex,
                      bgPreset: hex ? 'custom' : prev.bgPreset === 'custom' ? 'deep_teal' : prev.bgPreset,
                    }))
                  }
                  testId="mid-promo-custom-bg-color"
                />
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-bold text-slate-700">লেখার রং</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        textColorPreset: 'white',
                        customTextColor: '',
                      }))
                    }
                    className={`px-3 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                      !draft.customTextColor && (draft.textColorPreset || 'white') === 'white'
                        ? 'border-[#0F766E] bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    সাদা
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        textColorPreset: 'dark',
                        customTextColor: '',
                      }))
                    }
                    className={`px-3 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                      !draft.customTextColor && draft.textColorPreset === 'dark'
                        ? 'border-[#0F766E] bg-[#FFF9EC] text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    গাঢ়
                  </button>
                </div>
                <BrandColorInput
                  label="কাস্টম লেখার রং"
                  value={draft.customTextColor || ''}
                  defaultValue={draft.textColorPreset === 'dark' ? '#1B1B1B' : '#FFFFFF'}
                  onChange={(hex) => updateField('customTextColor', hex)}
                  testId="mid-promo-custom-text-color"
                />
              </div>
            </div>

            {/* Device Target & Countdown */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <div>
                <span className="block text-xs font-bold text-slate-700 mb-1.5">ডিভাইস</span>
                <div className="flex gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'সব' },
                      { id: 'desktop', label: 'ডেস্কটপ' },
                      { id: 'mobile', label: 'মোবাইল' },
                    ] as Array<{ id: MidPromoDeviceTarget; label: string }>
                  ).map((dev) => (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => updateField('deviceTarget', dev.id)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                        (draft.deviceTarget || 'all') === dev.id
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      {dev.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-slate-700">কাউন্টডাউন</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft.countdownEnabled === true}
                    onClick={() => updateField('countdownEnabled', !draft.countdownEnabled)}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      draft.countdownEnabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white transition ${
                        draft.countdownEnabled ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                {draft.countdownEnabled && (
                  <input
                    type="datetime-local"
                    value={draft.countdownEndAt || ''}
                    onChange={(e) => updateField('countdownEndAt', e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* §2 Sticky Action Bar — appears ONLY while editing and has two buttons: "সংরক্ষণ করুন" and "বাতিল" */}
      <div
        data-testid="mid-promo-sticky-action-bar"
        className="sticky bottom-3 z-30 bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl px-4 py-3 shadow-lg flex items-center justify-end gap-2.5"
      >
        <button
          type="button"
          onClick={handleCancelEditor}
          className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
        >
          বাতিল
        </button>
        <button
          type="button"
          data-testid="mid-promo-save-btn"
          disabled={isSaving}
          onClick={handleSaveEditor}
          className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold shadow-xs cursor-pointer"
        >
          <Check className="w-4 h-4" />
          <span>সংরক্ষণ করুন</span>
        </button>
      </div>
    </div>
  );
};
