import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  LayoutGrid,
  Lock,
  Megaphone,
  Palette,
  PanelBottom,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import type {
  BrandColorSettings,
  CategoryItem,
  HeroBannerItem,
  NavItem,
  Product,
  SiteSettings,
} from '../../types';
import {
  STORE_DESIGN_PAGES,
  buildPageBuilderSettingsPatch,
  buildProductCardSettingsPatch,
  createBlockFromOption,
  duplicatePageBlock,
  getAddableBlockOptions,
  reorderBlocksList,
  resolvePageBlocks,
  resolveProductCardConfig,
  type AddableBlockOption,
  type ProductCardButtonMode,
  type ProductCardDesignConfig,
  type StoreDesignPageKey,
  type StorePageBlock,
} from '../../utils/storePageBuilder';
import {
  BRAND_COLOR_PRESETS,
  DEFAULT_BRAND_COLORS,
  resolveBrandColors,
} from '../../utils/brandColorEngine';
import { BrandColorInput } from './BrandColorInput';
import { StoreDesignBlockEditor } from './StoreDesignBlockEditors';

export interface StoreDesignBuilderProps {
  settings: SiteSettings;
  categories: CategoryItem[];
  products: Product[];
  initialPage?: StoreDesignPageKey;
  onSavePatch: (patch: Partial<SiteSettings>) => Promise<void>;
  onSaveHeroBanners: (
    slides: HeroBannerItem[],
    extra?: { heroTransition?: 'fade' | 'slide' | 'zoom'; heroRotationSeconds?: number }
  ) => Promise<void>;
  onSaveNavItems: (items: NavItem[], headerStyle?: 'classic' | 'fimon') => Promise<void>;
}

function getOptionIcon(opt: AddableBlockOption) {
  switch (opt.type) {
    case 'hero_slider':
      return ImageIcon;
    case 'top_offer_bar':
      return Megaphone;
    case 'product_slider':
      return ShoppingBag;
    case 'mid_promo_banner':
      return Sparkles;
    case 'promo_grid':
      return LayoutGrid;
    case 'text_announcement':
      return Type;
    case 'footer_info_block':
      return Type;
    case 'category_showcase':
      return LayoutGrid;
    case 'why_shop_with_us':
      return ShieldCheck;
    case 'mobile_nav_button':
      return PanelBottom;
    default:
      return Sliders;
  }
}

const PRODUCT_CARD_TOGGLES: Array<{
  key: keyof Pick<
    ProductCardDesignConfig,
    | 'showImage'
    | 'showName'
    | 'showPrice'
    | 'showOriginalPriceAndDiscount'
    | 'showRating'
    | 'showStockText'
  >;
  labelBn: string;
}> = [
  { key: 'showImage', labelBn: 'ছবি' },
  { key: 'showName', labelBn: 'নাম' },
  { key: 'showPrice', labelBn: 'দাম' },
  { key: 'showOriginalPriceAndDiscount', labelBn: 'আগের দাম ও ছাড়ের ব্যাজ' },
  { key: 'showRating', labelBn: 'রেটিং' },
  { key: 'showStockText', labelBn: 'স্টক লেখা' },
];

const BUTTON_MODE_OPTIONS: Array<{ value: ProductCardButtonMode; labelBn: string }> = [
  { value: 'order_only', labelBn: 'অর্ডার করুন' },
  { value: 'cart_only', labelBn: 'কার্টে যোগ করুন' },
  { value: 'both', labelBn: 'দুটোই' },
  { value: 'none', labelBn: 'কোনোটাই না' },
];

const PRODUCT_LOADING_STYLE_OPTIONS: Array<{
  value: 'fade_lazy' | 'fade_only' | 'infinite_scroll' | 'none';
  labelBn: string;
  descBn: string;
}> = [
  {
    value: 'fade_lazy',
    labelBn: 'Fade + Lazy Load (প্রস্তাবিত)',
    descBn: 'প্রোডাক্ট স্ক্রল করার সময় সুন্দরভাবে ফেড/স্লাইড ইন হয়; ইমেজ ভিউপোর্টে আসার ঠিক আগে লোড হয় (ফাস্ট)।',
  },
  {
    value: 'fade_only',
    labelBn: 'শুধু Fade Animation',
    descBn: 'সব প্রোডাক্ট একসাথে লোড হয়, শুধুমাত্র ফেড রিভিল অ্যানিমেশন দেখায়।',
  },
  {
    value: 'infinite_scroll',
    labelBn: 'Infinite Scroll',
    descBn: 'স্ক্রল করার সাথে সাথে প্রোডাক্টগুলো ক্রমান্বয়ে ফেড সহ যোগ হতে থাকে।',
  },
  {
    value: 'none',
    labelBn: 'সাধারণ (কোনো animation নয়)',
    descBn: 'ইনস্ট্যান্ট লোড, কোনো প্রকার অ্যানিমেশন নেই।',
  },
];

export const StoreDesignBuilder: React.FC<StoreDesignBuilderProps> = ({
  settings,
  categories,
  products,
  initialPage = 'home',
  onSavePatch,
  onSaveHeroBanners,
  onSaveNavItems,
}) => {
  const [activePage, setActivePage] = useState<StoreDesignPageKey>(initialPage);
  const [expandedBlockId, setExpandedBlockId] = useState<string | null>(null);
  const [pendingDeleteBlockId, setPendingDeleteBlockId] = useState<string | null>(null);
  const [brandColorsOpen, setBrandColorsOpen] = useState<boolean>(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'saved' | 'error';
    text: string;
  } | null>(null);

  const resolvedColors = useMemo(() => resolveBrandColors(settings), [settings]);

  // Sync if parent explicitly switches initialPage (e.g. nav_items -> header)
  useEffect(() => {
    setActivePage(initialPage);
    setExpandedBlockId(null);
    setPendingDeleteBlockId(null);
  }, [initialPage]);

  // Drag & Drop state (HTML5 + Pointer/Touch)
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const pointerDragRef = useRef<{
    active: boolean;
    fromIdx: number;
    overIdx: number;
  }>({ active: false, fromIdx: -1, overIdx: -1 });

  // Product card local editable state
  const resolvedProductCard = useMemo(
    () => resolveProductCardConfig(settings),
    [settings]
  );
  const [cardConfig, setCardConfig] = useState<ProductCardDesignConfig>(resolvedProductCard);
  useEffect(() => {
    setCardConfig(resolvedProductCard);
  }, [resolvedProductCard]);

  // Active page's resolved block list
  const activeBlocks = useMemo(() => {
    if (activePage === 'productCard') return [];
    return resolvePageBlocks(activePage, settings);
  }, [activePage, settings]);

  const addableOptions = useMemo(
    () => getAddableBlockOptions(activePage),
    [activePage]
  );

  const flashNotice = (type: 'saved' | 'error', text: string) => {
    setStatusNotice({ type, text });
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev?.text === text ? null : prev));
    }, 2400);
  };

  const persistBlocks = async (
    pageKey: Exclude<StoreDesignPageKey, 'productCard'>,
    nextBlocks: StorePageBlock[],
    extraPatch?: Partial<SiteSettings>,
    newlyDeletedBlockId?: string
  ) => {
    try {
      const builderPatch = buildPageBuilderSettingsPatch(
        settings,
        pageKey,
        nextBlocks,
        newlyDeletedBlockId
      );
      await onSavePatch({ ...builderPatch, ...(extraPatch || {}) });
      flashNotice('saved', 'সংরক্ষিত ✓');
    } catch {
      flashNotice('error', 'সংরক্ষণ করা যায়নি');
    }
  };

  const handleSaveBrandColors = async (nextColors: BrandColorSettings) => {
    try {
      await onSavePatch({ brandColors: nextColors });
      flashNotice('saved', 'রং সংরক্ষিত ✓');
    } catch {
      flashNotice('error', 'সংরক্ষণ করা যায়নি');
    }
  };

  const handleToggleBlock = async (blockId: string) => {
    if (activePage === 'productCard') return;
    const next = activeBlocks.map((b) => {
      if (b.id !== blockId) return b;
      if (b.mandatory) return b;
      return { ...b, enabled: !b.enabled };
    });
    await persistBlocks(activePage, next);
  };

  const handleDeleteBlock = async (blockId: string) => {
    if (activePage === 'productCard') return;
    const target = activeBlocks.find((b) => b.id === blockId);
    if (!target || target.mandatory) return;
    const canDelete = activePage === 'home' || Boolean(target.ownerAdded);
    if (!canDelete) return;
    const next = activeBlocks.filter((b) => b.id !== blockId);
    if (expandedBlockId === blockId) setExpandedBlockId(null);
    setPendingDeleteBlockId(null);
    await persistBlocks(activePage, next, undefined, blockId);
  };

  const handleDuplicateBlock = async (blockId: string) => {
    if (activePage === 'productCard') return;
    const { nextBlocks, duplicatedId } = duplicatePageBlock(activeBlocks, blockId, settings);
    if (!duplicatedId) return;
    setPendingDeleteBlockId(null);
    setExpandedBlockId(duplicatedId);
    await persistBlocks(activePage, nextBlocks);
  };

  const handleJumpToBlock = (
    targetPage: StoreDesignPageKey,
    targetBlockId: string
  ) => {
    setActivePage(targetPage);
    setExpandedBlockId(targetBlockId);
    setPendingDeleteBlockId(null);
  };

  const handleAddBlock = async (opt: AddableBlockOption) => {
    if (activePage === 'productCard') return;
    const newBlock = createBlockFromOption(opt, activeBlocks, settings, categories);
    const next = [...activeBlocks, newBlock];
    setAddModalOpen(false);
    setExpandedBlockId(newBlock.id);
    await persistBlocks(activePage, next);
  };

  const handleReorderCommit = async (fromIndex: number, toIndex: number) => {
    if (activePage === 'productCard') return;
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
    const next = reorderBlocksList(activeBlocks, fromIndex, toIndex);
    await persistBlocks(activePage, next);
  };

  const handleUpdateSingleBlock = async (
    updated: StorePageBlock,
    extraPatch?: Partial<SiteSettings>
  ) => {
    if (activePage === 'productCard') return;
    const next = activeBlocks.map((b) => (b.id === updated.id ? updated : b));
    await persistBlocks(activePage, next, extraPatch);
  };

  const handleSaveProductCard = async (nextCfg: ProductCardDesignConfig) => {
    setCardConfig(nextCfg);
    try {
      const patch = buildProductCardSettingsPatch(settings, nextCfg);
      await onSavePatch(patch);
      flashNotice('saved', 'সংরক্ষিত ✓');
    } catch {
      flashNotice('error', 'সংরক্ষণ করা যায়নি');
    }
  };

  const handleSaveProductLoadingStyle = async (
    style: 'fade_lazy' | 'fade_only' | 'infinite_scroll' | 'none'
  ) => {
    try {
      await onSavePatch({ productLoadingStyle: style });
      flashNotice('saved', 'লোডিং স্টাইল সংরক্ষিত ✓');
    } catch {
      flashNotice('error', 'সংরক্ষণ করা যায়নি');
    }
  };

  // Pointer-based Drag & Drop (works seamlessly on mobile touch + desktop mouse)
  const startPointerDrag = (e: React.PointerEvent, index: number) => {
    // Only handle touch / pen via pointer capture; mouse uses native HTML5 drag or pointer
    if (e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pointerDragRef.current = { active: true, fromIdx: index, overIdx: index };
    setDraggingIdx(index);
    setDragOverIdx(index);
  };

  const movePointerDrag = (e: React.PointerEvent) => {
    if (!pointerDragRef.current.active) return;
    e.preventDefault();
    const clientY = e.clientY;
    let foundIdx = pointerDragRef.current.overIdx;
    for (let i = 0; i < rowRefs.current.length; i++) {
      const el = rowRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientY >= rect.top && clientY <= rect.bottom) {
        foundIdx = i;
        break;
      }
      if (i === 0 && clientY < rect.top) {
        foundIdx = 0;
        break;
      }
      if (i === rowRefs.current.length - 1 && clientY > rect.bottom) {
        foundIdx = rowRefs.current.length - 1;
        break;
      }
    }
    if (foundIdx !== pointerDragRef.current.overIdx) {
      pointerDragRef.current.overIdx = foundIdx;
      setDragOverIdx(foundIdx);
    }
  };

  const endPointerDrag = async () => {
    if (!pointerDragRef.current.active) return;
    const { fromIdx, overIdx } = pointerDragRef.current;
    pointerDragRef.current = { active: false, fromIdx: -1, overIdx: -1 };
    setDraggingIdx(null);
    setDragOverIdx(null);
    if (fromIdx !== overIdx && fromIdx >= 0 && overIdx >= 0) {
      await handleReorderCommit(fromIdx, overIdx);
    }
  };

  const activePageMeta =
    STORE_DESIGN_PAGES.find((p) => p.key === activePage) || STORE_DESIGN_PAGES[0];

  return (
    <div
      data-testid="store-design-builder"
      className="rounded-2xl bg-[#FFF9EC] border border-[#E7E0CF] p-3 sm:p-4 space-y-3"
    >
      {/* Brand Colors Control Group (Part E) */}
      <div
        data-testid="brand-colors-card"
        className="bg-white border border-[#E7E0CF] rounded-[12px] overflow-hidden"
      >
        <button
          type="button"
          data-testid="brand-colors-toggle"
          onClick={() => setBrandColorsOpen((prev) => !prev)}
          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-[#FFF9EC]/60 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Palette className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span className="text-[13px] font-bold text-slate-900">ব্র্যান্ড রং</span>
            <div className="flex items-center gap-1 ml-1">
              {[
                resolvedColors.primary,
                resolvedColors.accent,
                resolvedColors.headerBg,
                resolvedColors.footerBg,
              ].map((hex, i) => (
                <span
                  key={i}
                  className="w-4 h-4 rounded-full border border-slate-300 shrink-0"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>
          {brandColorsOpen ? (
            <ChevronUp className="w-4 h-4 text-[#0F766E] shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          )}
        </button>

        {brandColorsOpen && (
          <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[#E7E0CF] space-y-3">
            {/* Quick Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              {BRAND_COLOR_PRESETS.map((preset) => {
                const isActive =
                  resolvedColors.primary === preset.primary &&
                  resolvedColors.accent === preset.accent &&
                  resolvedColors.headerBg === preset.headerBg &&
                  resolvedColors.footerBg === preset.footerBg;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`brand-color-preset-${preset.id}`}
                    onClick={() =>
                      handleSaveBrandColors({
                        primary: preset.primary,
                        accent: preset.accent,
                        headerBg: preset.headerBg,
                        footerBg: preset.footerBg,
                        presetId: preset.id,
                      })
                    }
                    className={`h-8 px-2.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-white text-slate-700 border-[#E7E0CF] hover:border-[#0F766E]'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-black/15"
                      style={{ backgroundColor: preset.primary }}
                    />
                    <span
                      className="w-3 h-3 rounded-full border border-black/15"
                      style={{ backgroundColor: preset.accent }}
                    />
                    <span>{preset.labelBn}</span>
                  </button>
                );
              })}
            </div>

            {/* 4 Colour Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <BrandColorInput
                label="প্রাইমারি রং (বাটন/লিংক)"
                value={settings.brandColors?.primary}
                defaultValue={DEFAULT_BRAND_COLORS.primary}
                testId="brand-color-primary"
                onChange={(hex) =>
                  handleSaveBrandColors({
                    ...(settings.brandColors || {}),
                    primary: hex,
                    presetId: 'custom',
                  })
                }
                onReset={() =>
                  handleSaveBrandColors({
                    ...(settings.brandColors || {}),
                    primary: DEFAULT_BRAND_COLORS.primary,
                  })
                }
              />
              <BrandColorInput
                label="অ্যাকসেন্ট রং"
                value={settings.brandColors?.accent}
                defaultValue={DEFAULT_BRAND_COLORS.accent}
                testId="brand-color-accent"
                onChange={(hex) =>
                  handleSaveBrandColors({
                    ...(settings.brandColors || {}),
                    accent: hex,
                    presetId: 'custom',
                  })
                }
                onReset={() =>
                  handleSaveBrandColors({
                    ...(settings.brandColors || {}),
                    accent: DEFAULT_BRAND_COLORS.accent,
                  })
                }
              />
              <BrandColorInput
                label="হেডার ব্যাকগ্রাউন্ড"
                value={settings.brandColors?.headerBg}
                defaultValue={DEFAULT_BRAND_COLORS.headerBg}
                testId="brand-color-header-bg"
                onChange={(hex) =>
                  handleSaveBrandColors({
                    ...(settings.brandColors || {}),
                    headerBg: hex,
                    presetId: 'custom',
                  })
                }
                onReset={() =>
                  handleSaveBrandColors({
                    ...(settings.brandColors || {}),
                    headerBg: DEFAULT_BRAND_COLORS.headerBg,
                  })
                }
              />
              <BrandColorInput
                label="ফুটার ব্যাকগ্রাউন্ড"
                value={settings.brandColors?.footerBg}
                defaultValue={DEFAULT_BRAND_COLORS.footerBg}
                testId="brand-color-footer-bg"
                onChange={(hex) =>
                  handleSaveBrandColors({
                    ...(settings.brandColors || {}),
                    footerBg: hex,
                    presetId: 'custom',
                  })
                }
                onReset={() =>
                  handleSaveBrandColors({
                    ...(settings.brandColors || {}),
                    footerBg: DEFAULT_BRAND_COLORS.footerBg,
                  })
                }
              />
            </div>
          </div>
        )}
      </div>

      {/* Mobile: Horizontal Scrollable Page Chips (Exact 11 Names) */}
      <div className="lg:hidden">
        <div
          role="tablist"
          aria-label="পেজ তালিকা"
          className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-1"
        >
          {STORE_DESIGN_PAGES.map((page) => {
            const isSelected = activePage === page.key;
            return (
              <button
                key={page.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                data-testid={`design-page-chip-${page.key}`}
                onClick={() => {
                  setActivePage(page.key);
                  setExpandedBlockId(null);
                }}
                className={`h-9 px-3.5 rounded-[12px] text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                  isSelected
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-white text-slate-800 border-[#E7E0CF] hover:border-[#0F766E]'
                }`}
              >
                {page.labelBn}
              </button>
            );
          })}
        </div>
      </div>

      {/* Desktop: Left Page List + Right Block Workspace */}
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        {/* Desktop Left Column Page List (Exact 11 Names) */}
        <aside className="hidden lg:flex flex-col w-56 shrink-0 bg-white border border-[#E7E0CF] rounded-[12px] p-2 space-y-1 sticky top-4">
          {STORE_DESIGN_PAGES.map((page) => {
            const isSelected = activePage === page.key;
            return (
              <button
                key={page.key}
                type="button"
                data-testid={`design-page-nav-${page.key}`}
                onClick={() => {
                  setActivePage(page.key);
                  setExpandedBlockId(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-[10px] text-[13px] font-semibold text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-800 hover:bg-[#FFF9EC]'
                }`}
              >
                <span className="truncate">{page.labelBn}</span>
                {isSelected && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#F2A007] shrink-0" />
                )}
              </button>
            );
          })}
        </aside>

        {/* Main Per-Page Workspace */}
        <div className="flex-1 min-w-0 w-full space-y-3">
          {/* Top Bar: Active Page Title + Status Pill (No Subtitle) */}
          <div className="flex items-center justify-between gap-2 px-1">
            <h3 className="text-base font-bold text-slate-900">
              {activePageMeta.labelBn}
            </h3>
            {statusNotice && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold ${
                  statusNotice.type === 'saved'
                    ? 'bg-[#0F766E]/10 text-[#0F766E]'
                    : 'bg-red-50 text-red-700'
                }`}
              >
                {statusNotice.text}
              </span>
            )}
          </div>

          {/* Dedicated Editor for প্রোডাক্ট কার্ড */}
          {activePage === 'productCard' ? (
            <div className="space-y-3">
              {/* Visibility Toggles Card */}
              <div className="bg-white border border-[#E7E0CF] rounded-[12px] p-3 space-y-2">
                {PRODUCT_CARD_TOGGLES.map((item) => {
                  const isOn = cardConfig[item.key];
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 py-1.5 border-b border-[#F3EFE4] last:border-b-0"
                    >
                      <span className="text-[14px] font-semibold text-slate-900">
                        {item.labelBn}
                      </span>
                      <button
                        type="button"
                        data-testid={`product-card-toggle-${item.key}`}
                        onClick={() =>
                          handleSaveProductCard({ ...cardConfig, [item.key]: !isOn })
                        }
                        aria-label={item.labelBn}
                        className={`w-9 h-9 rounded-[10px] flex items-center justify-center border transition-colors cursor-pointer ${
                          isOn
                            ? 'bg-[#0F766E]/10 border-[#0F766E]/30 text-[#0F766E]'
                            : 'bg-slate-100 border-slate-200 text-slate-400'
                        }`}
                      >
                        {isOn ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Button Mode & Labels Card */}
              <div className="bg-white border border-[#E7E0CF] rounded-[12px] p-3 space-y-3">
                <div>
                  <span className="block text-[14px] font-semibold text-slate-900 mb-2">
                    কার্ড বাটন
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {BUTTON_MODE_OPTIONS.map((opt) => {
                      const active = cardConfig.buttonMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          data-testid={`product-card-btnmode-${opt.value}`}
                          onClick={() =>
                            handleSaveProductCard({ ...cardConfig, buttonMode: opt.value })
                          }
                          className={`h-10 px-2.5 rounded-[10px] text-xs font-bold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-white text-slate-800 border-[#E7E0CF] hover:border-[#0F766E]'
                          }`}
                        >
                          {opt.labelBn}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {cardConfig.buttonMode !== 'none' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    {(cardConfig.buttonMode === 'order_only' ||
                      cardConfig.buttonMode === 'both') && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          অর্ডার বাটন লেখা
                        </label>
                        <input
                          type="text"
                          value={cardConfig.orderButtonLabel}
                          onChange={(e) =>
                            setCardConfig({
                              ...cardConfig,
                              orderButtonLabel: e.target.value,
                            })
                          }
                          className="w-full h-10 px-3 rounded-[10px] border border-[#E7E0CF] bg-white text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
                        />
                      </div>
                    )}
                    {(cardConfig.buttonMode === 'cart_only' ||
                      cardConfig.buttonMode === 'both') && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          কার্ট বাটন লেখা
                        </label>
                        <input
                          type="text"
                          value={cardConfig.cartButtonLabel}
                          onChange={(e) =>
                            setCardConfig({
                              ...cardConfig,
                              cartButtonLabel: e.target.value,
                            })
                          }
                          className="w-full h-10 px-3 rounded-[10px] border border-[#E7E0CF] bg-white text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
                        />
                      </div>
                    )}
                  </div>
                )}

                {cardConfig.buttonMode !== 'none' && (
                  <button
                    type="button"
                    onClick={() => handleSaveProductCard(cardConfig)}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-[10px] bg-[#0F766E] hover:bg-[#0B564A] text-white text-xs font-bold cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>সংরক্ষণ করুন</span>
                  </button>
                )}
              </div>

              {/* Product Loading Style Card */}
              <div className="bg-white border border-[#E7E0CF] rounded-[12px] p-4 space-y-3">
                <div>
                  <h4 className="text-[14px] font-bold text-slate-900 mb-1">
                    Product লোডিং স্টাইল (Product Loading Style)
                  </h4>
                  <p className="text-xs text-slate-500 mb-3">
                    স্টোরফন্টে প্রোডাক্ট কীভাবে লোড ও অ্যানিমেট হবে তা নির্বাচন করুন। পরিবর্তন করার সাথে সাথে স্টোরফন্টে কার্যকর হবে।
                  </p>
                  <div className="space-y-2.5">
                    {PRODUCT_LOADING_STYLE_OPTIONS.map((opt) => {
                      const selected = (settings.productLoadingStyle || 'fade_lazy') === opt.value;
                      return (
                        <label
                          key={opt.value}
                          onClick={() => handleSaveProductLoadingStyle(opt.value)}
                          className={`flex items-start gap-3 p-3 rounded-[12px] border-2 transition-colors cursor-pointer ${
                            selected
                              ? 'border-[#0F766E] bg-[#0F766E]/5'
                              : 'border-[#E7E0CF] bg-white hover:border-[#0F766E]/50'
                          }`}
                        >
                          <input
                            type="radio"
                            name="productLoadingStyle"
                            checked={selected}
                            onChange={() => handleSaveProductLoadingStyle(opt.value)}
                            className="mt-0.5 accent-[#0F766E]"
                          />
                          <div className="space-y-0.5">
                            <span className="block text-xs font-bold text-slate-900">
                              {opt.labelBn}
                            </span>
                            <span className="block text-[11px] text-slate-600">
                              {opt.descBn}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Block List Workspace for the other 10 pages */
            <div className="space-y-2.5">
              {activeBlocks.map((block, index) => {
                const isExpanded = expandedBlockId === block.id;
                const isDragging = draggingIdx === index;
                const isDropTarget = dragOverIdx === index && draggingIdx !== null && draggingIdx !== index;

                return (
                  <div
                    key={block.id}
                    ref={(el) => {
                      rowRefs.current[index] = el;
                    }}
                    draggable={!isExpanded}
                    onDragStart={(e) => {
                      setDraggingIdx(index);
                      setDragOverIdx(index);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(index));
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverIdx !== index) setDragOverIdx(index);
                    }}
                    onDrop={async (e) => {
                      e.preventDefault();
                      const from = draggingIdx;
                      setDraggingIdx(null);
                      setDragOverIdx(null);
                      if (from !== null && from !== index) {
                        await handleReorderCommit(from, index);
                      }
                    }}
                    onDragEnd={() => {
                      setDraggingIdx(null);
                      setDragOverIdx(null);
                    }}
                    data-testid={`page-block-row-${block.id}`}
                    className={`bg-white border rounded-[12px] p-3 transition-all ${
                      isDragging
                        ? 'opacity-60 border-[#0F766E] shadow-md'
                        : isDropTarget
                        ? 'border-[#F2A007] ring-2 ring-[#F2A007]/30'
                        : 'border-[#E7E0CF]'
                    } ${!block.enabled && !block.mandatory ? 'opacity-70' : ''}`}
                  >
                    {/* Block Row Header */}
                    <div className="flex items-center gap-2.5">
                      {/* ≡ Drag Handle */}
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label="সাজাতে টেনে নিন"
                        onPointerDown={(e) => startPointerDrag(e, index)}
                        onPointerMove={movePointerDrag}
                        onPointerUp={endPointerDrag}
                        onPointerCancel={endPointerDrag}
                        className="w-8 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-[#FFF9EC] cursor-grab active:cursor-grabbing touch-none shrink-0"
                      >
                        <GripVertical className="w-4 h-4" />
                      </div>

                      {/* Block Name (14px semibold) + Type Label (11px grey) — Click to edit in place */}
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBlockId((prev) => (prev === block.id ? null : block.id))
                        }
                        className="flex-1 min-w-0 text-left flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-[14px] font-semibold text-slate-900 truncate">
                            {block.nameBn}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {block.typeLabelBn}
                          </div>
                        </div>
                        <span className="text-slate-400 shrink-0">
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 text-[#0F766E]" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>
                      </button>

                      {/* Eye Toggle OR Lock for Mandatory Checkout Fields */}
                      {block.mandatory ? (
                        <span
                          title="আবশ্যিক"
                          className="w-9 h-9 rounded-[10px] flex items-center justify-center bg-[#FFF9EC] border border-[#E7E0CF] text-[#F2A007] shrink-0"
                        >
                          <Lock className="w-4 h-4" />
                        </span>
                      ) : (
                        <button
                          type="button"
                          data-testid={`block-toggle-${block.id}`}
                          onClick={() => handleToggleBlock(block.id)}
                          aria-label={block.enabled ? 'লুকান' : 'দেখান'}
                          className={`w-9 h-9 rounded-[10px] flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
                            block.enabled
                              ? 'bg-[#0F766E]/10 border-[#0F766E]/30 text-[#0F766E]'
                              : 'bg-slate-100 border-slate-200 text-slate-400'
                          }`}
                        >
                          {block.enabled ? (
                            <Eye className="w-4 h-4" />
                          ) : (
                            <EyeOff className="w-4 h-4" />
                          )}
                        </button>
                      )}

                      {/* Duplicate + Confirm-Guarded Delete (Every Homepage block + owner-added blocks) */}
                      {(activePage === 'home' || block.ownerAdded) && !block.mandatory && (
                        <>
                          {activePage === 'home' && (
                            <button
                              type="button"
                              data-testid={`block-duplicate-${block.id}`}
                              onClick={() => handleDuplicateBlock(block.id)}
                              title="ডুপ্লিকেট করুন"
                              aria-label="ডুপ্লিকেট করুন"
                              className="w-9 h-9 rounded-[10px] flex items-center justify-center border border-[#E7E0CF] bg-white text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E] transition-colors cursor-pointer shrink-0"
                            >
                              <Copy className="w-4 h-4" />
                            </button>
                          )}

                          {pendingDeleteBlockId === block.id ? (
                            <div
                              data-testid={`block-delete-confirm-${block.id}`}
                              className="flex items-center gap-1 shrink-0"
                            >
                              <button
                                type="button"
                                data-testid={`block-delete-yes-${block.id}`}
                                onClick={() => handleDeleteBlock(block.id)}
                                className="h-9 px-2.5 rounded-[10px] bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                              >
                                মুছুন
                              </button>
                              <button
                                type="button"
                                data-testid={`block-delete-no-${block.id}`}
                                onClick={() => setPendingDeleteBlockId(null)}
                                className="h-9 px-2 rounded-[10px] border border-[#E7E0CF] bg-white text-slate-600 text-xs font-bold cursor-pointer"
                              >
                                বাতিল
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              data-testid={`block-delete-${block.id}`}
                              onClick={() => setPendingDeleteBlockId(block.id)}
                              title="মুছুন"
                              aria-label="মুছুন"
                              className="w-9 h-9 rounded-[10px] flex items-center justify-center border border-red-200 bg-white text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </>
                      )}
                    </div>

                    {/* In-Place Expanded Editor */}
                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-[#E7E0CF]">
                        <StoreDesignBlockEditor
                          key={block.id}
                          block={block}
                          settings={settings}
                          categories={categories}
                          products={products}
                          onUpdateBlock={handleUpdateSingleBlock}
                          onSavePatch={onSavePatch}
                          onSaveHeroBanners={onSaveHeroBanners}
                          onSaveNavItems={onSaveNavItems}
                          onJumpToBlock={handleJumpToBlock}
                        />
                      </div>
                    )}
                  </div>
                );
              })}

              {/* "+ ব্লক যোগ করুন" Deep Teal Solid Button */}
              {addableOptions.length > 0 && (
                <button
                  type="button"
                  data-testid="add-block-btn"
                  onClick={() => setAddModalOpen(true)}
                  className="w-full h-11 rounded-[12px] bg-[#0F766E] hover:bg-[#0B564A] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
                >
                  <span>+ ব্লক যোগ করুন</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Add Block Bottom Sheet (mobile) / Popup Modal (desktop) */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setAddModalOpen(false)}
        >
          <div
            data-testid="add-block-modal"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-[#E7E0CF] shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E7E0CF] bg-[#FFF9EC]">
              <span className="text-[14px] font-bold text-slate-900">ব্লক যোগ করুন</span>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="বন্ধ করুন"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 space-y-2 max-h-[70vh] overflow-y-auto">
              {addableOptions.map((opt) => {
                const Icon = getOptionIcon(opt);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    data-testid={`add-block-option-${opt.key}`}
                    onClick={() => handleAddBlock(opt)}
                    className="w-full flex items-center gap-3 p-3 rounded-[12px] border border-[#E7E0CF] bg-white hover:bg-[#FFF9EC] hover:border-[#0F766E] text-left transition-colors cursor-pointer"
                  >
                    <span className="w-9 h-9 rounded-[10px] bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="text-[14px] font-semibold text-slate-900">
                      {opt.labelBn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
