import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  GripVertical,
  Heart,
  Home,
  LayoutGrid,
  Phone,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Truck,
  Upload,
  User,
  X,
} from 'lucide-react';
import type {
  CategoryItem,
  FooterPaymentMethodId,
  HeroBannerItem,
  NavItem,
  Product,
  PromoGridSettings,
  SiteSettings,
} from '../../types';
import {
  FOOTER_PAYMENT_METHODS_ORDER,
  getUploadedPaymentLogoUrl,
  isMethodSelectedInPaymentBadges,
} from '../../utils/footerPaymentStripHelper';
import {
  buildSliderTabSectionsPatch,
  resolveSliderTabSections,
} from '../../utils/homeCollectionMatcher';
import { compressMidPromoImageFile, normalizeMidPromoBanner } from '../../utils/midPromoBannerEngine';
import {
  DEFAULT_CONTACT_FORM_FIELDS,
  DEFAULT_WHY_SHOP_ITEMS,
  buildDefaultFooterColumns,
  reorderBlocksList,
  type ContactFormFieldKey,
  type FooterColumnItem,
  type MobileNavActionType,
  type MobileNavIconKey,
  type ProductSliderSource,
  type StoreDesignPageKey,
  type StorePageBlock,
  type SuccessButtonDestinationType,
  type WhyShopIconKey,
  type WhyShopItem,
} from '../../utils/storePageBuilder';
import { BrandColorInput } from './BrandColorInput';
import { AdminHeroSlidesManager } from './AdminHeroSlidesManager';
import { AdminMidPromoBanner } from './AdminMidPromoBanner';
import { AdminPromoGridManager } from './AdminPromoGridManager';
import { AdminNavItemsManager } from './AdminNavItemsManager';

export interface StoreDesignBlockEditorProps {
  block: StorePageBlock;
  settings: SiteSettings;
  categories: CategoryItem[];
  products: Product[];
  onUpdateBlock: (updated: StorePageBlock, extraSettingsPatch?: Partial<SiteSettings>) => Promise<void> | void;
  onSavePatch: (patch: Partial<SiteSettings>) => Promise<void>;
  onSaveHeroBanners: (
    slides: HeroBannerItem[],
    extra?: { heroTransition?: 'fade' | 'slide' | 'zoom'; heroRotationSeconds?: number }
  ) => Promise<void>;
  onSaveNavItems: (items: NavItem[], headerStyle?: 'classic' | 'fimon') => Promise<void>;
  onJumpToBlock?: (targetPage: StoreDesignPageKey, targetBlockId: string) => void;
}

const INPUT_CLS =
  'w-full h-10 px-3 rounded-[10px] border border-[#E7E0CF] bg-white text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]';
const TEXTAREA_CLS =
  'w-full px-3 py-2.5 rounded-[10px] border border-[#E7E0CF] bg-white text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]';
const LABEL_CLS = 'block text-xs font-semibold text-slate-700 mb-1';
const SAVE_BTN_CLS =
  'inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-[10px] bg-[#0F766E] hover:bg-[#0B564A] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60';

const PRODUCT_SLIDER_SOURCES: Array<{ value: ProductSliderSource; labelBn: string }> = [
  { value: 'popular', labelBn: 'Popular (জনপ্রিয়)' },
  { value: 'trending', labelBn: 'Trending (ট্রেন্ডিং)' },
  { value: 'fashion', labelBn: 'Fashion (ফ্যাশন)' },
  { value: 'best_sell', labelBn: 'Best Sell (বেস্ট সেল)' },
  { value: 'hot_deals', labelBn: 'Hot Deals (হট ডিল)' },
  { value: 'category', labelBn: 'ক্যাটাগরি' },
  { value: 'hand_picked', labelBn: 'হাতে বাছাই' },
];

const MOBILE_NAV_ACTIONS: Array<{ value: MobileNavActionType; labelBn: string }> = [
  { value: 'home', labelBn: 'হোম' },
  { value: 'shop', labelBn: 'শপ' },
  { value: 'search', labelBn: 'সার্চ' },
  { value: 'cart', labelBn: 'কার্ট' },
  { value: 'account', labelBn: 'প্রোফাইল / লগইন' },
  { value: 'categories', labelBn: 'ক্যাটাগরি' },
  { value: 'track', labelBn: 'অর্ডার ট্র্যাক' },
  { value: 'contact', labelBn: 'যোগাযোগ' },
  { value: 'wishlist', labelBn: 'উইশলিস্ট' },
];

const FOOTER_LINK_TARGETS: Array<{ value: string; labelBn: string }> = [
  { value: 'home', labelBn: 'হোম' },
  { value: 'shop', labelBn: 'শপ' },
  { value: 'about', labelBn: 'আমাদের সম্পর্কে' },
  { value: 'contact', labelBn: 'যোগাযোগ' },
  { value: 'track', labelBn: 'অর্ডার ট্র্যাক' },
  { value: 'profile', labelBn: 'আমার অ্যাকাউন্ট' },
  { value: 'policy:return', labelBn: 'রিটার্ন পলিসি' },
  { value: 'policy:privacy', labelBn: 'প্রাইভেসি পলিসি' },
  { value: 'policy:terms', labelBn: 'শর্তাবলী' },
  { value: 'policy:shipping', labelBn: 'ডেলিভারি তথ্য' },
  { value: 'policy:faq', labelBn: 'প্রশ্ন ও উত্তর' },
];

async function readImageFileAsDataUrl(file: File): Promise<string> {
  try {
    const res = await compressMidPromoImageFile(file);
    if (res?.dataUrl) return res.dataUrl;
  } catch {
    // Fallback to raw FileReader
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি'));
    reader.readAsDataURL(file);
  });
}

// Reusable compact Product Picker (zero helper text)
const InlineProductPicker: React.FC<{
  products: Product[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
}> = ({ products, selectedIds, onChange }) => {
  const [query, setQuery] = useState('');
  const published = useMemo(
    () => products.filter((p) => p.status !== 'draft'),
    [products]
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return published.slice(0, 30);
    return published
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [published, query]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const toggleProduct = (id: string) => {
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="পণ্য খুঁজুন..."
          className={`${INPUT_CLS} pl-9`}
        />
      </div>
      <div className="max-h-52 overflow-y-auto rounded-[10px] border border-[#E7E0CF] bg-white divide-y divide-[#F3EFE4]">
        {filtered.map((p) => {
          const checked = selectedSet.has(p.id);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => toggleProduct(p.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                checked ? 'bg-[#0F766E]/8 text-[#0F766E]' : 'hover:bg-[#FFF9EC] text-slate-800'
              }`}
            >
              <span
                className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                  checked
                    ? 'bg-[#0F766E] border-[#0F766E] text-white'
                    : 'border-slate-300 bg-white'
                }`}
              >
                {checked && <Check className="w-3 h-3" />}
              </span>
              {p.image && (
                <img
                  src={p.image}
                  alt={p.name}
                  className="w-7 h-7 rounded object-cover border border-[#E7E0CF] shrink-0"
                />
              )}
              <span className="truncate font-medium flex-1">{p.name}</span>
              <span className="text-[11px] text-slate-500 shrink-0">৳{p.price}</span>
            </button>
          );
        })}
        {filtered.length === 0 && (
          <div className="py-4 text-center text-xs text-slate-500">কোনো পণ্য পাওয়া যায়নি</div>
        )}
      </div>
    </div>
  );
};

// Native Tabbed Slider 1 / Slider 2 In-Place Editor (Part A — Full Tab Control)
const NativeTabbedSliderEditor: React.FC<{
  sliderGroup: 'section1' | 'section2';
  settings: SiteSettings;
  categories: CategoryItem[];
  products: Product[];
  onSavePatch: (patch: Partial<SiteSettings>) => Promise<void>;
}> = ({ sliderGroup, settings, categories, products, onSavePatch }) => {
  const initialTabs = useMemo(
    () => resolveSliderTabSections(settings, sliderGroup),
    [settings, sliderGroup]
  );
  const [tabs, setTabs] = useState(initialTabs);
  const [saving, setSaving] = useState(false);
  const [pendingDeleteTabId, setPendingDeleteTabId] = useState<string | null>(null);
  const [draggingTabIdx, setDraggingTabIdx] = useState<number | null>(null);
  const [dragOverTabIdx, setDragOverTabIdx] = useState<number | null>(null);

  useEffect(() => {
    setTabs(initialTabs);
  }, [initialTabs]);

  const handleTabChange = (idx: number, patch: Partial<(typeof tabs)[number]>) => {
    setTabs((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  };

  const handleMoveTab = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= tabs.length || fromIdx === toIdx) return;
    setTabs((prev) => reorderBlocksList(prev, fromIdx, toIdx));
  };

  const handleDeleteTab = (tabId: string) => {
    setTabs((prev) => prev.filter((t) => t.id !== tabId));
    setPendingDeleteTabId(null);
  };

  const handleAddTab = () => {
    const newId = `tab-${sliderGroup}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setTabs((prev) => [
      ...prev,
      {
        id: newId,
        sliderGroup,
        nameBn: 'নতুন ট্যাব',
        enabled: true,
        sourceType: 'auto_popular',
        sourceValue: '',
        productIds: [],
        limit: 16,
      },
    ]);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const patch = buildSliderTabSectionsPatch(settings, sliderGroup, tabs);
      await onSavePatch(patch);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3" data-testid={`native-slider-editor-${sliderGroup}`}>
      {tabs.map((tab, idx) => {
        const isDragging = draggingTabIdx === idx;
        const isDropTarget =
          dragOverTabIdx === idx && draggingTabIdx !== null && draggingTabIdx !== idx;
        return (
          <div
            key={tab.id}
            data-testid={`slider-tab-card-${tab.id}`}
            draggable
            onDragStart={(e) => {
              setDraggingTabIdx(idx);
              setDragOverTabIdx(idx);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (dragOverTabIdx !== idx) setDragOverTabIdx(idx);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (draggingTabIdx !== null && draggingTabIdx !== idx) {
                handleMoveTab(draggingTabIdx, idx);
              }
              setDraggingTabIdx(null);
              setDragOverTabIdx(null);
            }}
            onDragEnd={() => {
              setDraggingTabIdx(null);
              setDragOverTabIdx(null);
            }}
            className={`rounded-[10px] border bg-[#FFF9EC]/50 p-3 space-y-2.5 transition-all ${
              isDragging
                ? 'opacity-60 border-[#0F766E]'
                : isDropTarget
                ? 'border-[#F2A007] ring-2 ring-[#F2A007]/30'
                : 'border-[#E7E0CF]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  title="টেনে সাজান"
                  className="text-slate-400 cursor-grab active:cursor-grabbing shrink-0"
                >
                  <GripVertical className="w-4 h-4" />
                </span>
                <span className="text-xs font-bold text-slate-800 truncate">{tab.nameBn}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => handleMoveTab(idx, idx - 1)}
                  title="উপরে"
                  className="w-7 h-7 rounded-lg border border-[#E7E0CF] bg-white text-slate-600 hover:border-[#0F766E] disabled:opacity-35 flex items-center justify-center cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === tabs.length - 1}
                  onClick={() => handleMoveTab(idx, idx + 1)}
                  title="নিচে"
                  className="w-7 h-7 rounded-lg border border-[#E7E0CF] bg-white text-slate-600 hover:border-[#0F766E] disabled:opacity-35 flex items-center justify-center cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleTabChange(idx, { enabled: tab.enabled === false })}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                    tab.enabled !== false
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {tab.enabled !== false ? 'চালু' : 'বন্ধ'}
                </button>
                {pendingDeleteTabId === tab.id ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid={`slider-tab-delete-yes-${tab.id}`}
                      onClick={() => handleDeleteTab(tab.id)}
                      className="h-7 px-2 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                    >
                      মুছুন
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteTabId(null)}
                      className="h-7 px-1.5 rounded-lg border border-[#E7E0CF] bg-white text-slate-600 text-[11px] font-bold cursor-pointer"
                    >
                      না
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid={`slider-tab-delete-${tab.id}`}
                    onClick={() => setPendingDeleteTabId(tab.id)}
                    title="ট্যাব মুছুন"
                    className="w-7 h-7 rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className={LABEL_CLS}>ট্যাবের নাম</label>
                <input
                  type="text"
                  value={tab.nameBn}
                  onChange={(e) => handleTabChange(idx, { nameBn: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>সোর্স</label>
                <select
                  value={tab.sourceType}
                  onChange={(e) =>
                    handleTabChange(idx, { sourceType: e.target.value as any })
                  }
                  className={INPUT_CLS}
                >
                  <option value="auto_popular">জনপ্রিয়</option>
                  <option value="auto_trending">ট্রেন্ডিং</option>
                  <option value="auto_best_sales">বেস্ট সেলস</option>
                  <option value="auto_hot_deals">হট ডিল</option>
                  <option value="category">ক্যাটাগরি</option>
                  <option value="tag">ট্যাগ</option>
                  <option value="manual">হাতে বাছাই</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>কয়টি পণ্য দেখাবে</label>
                <input
                  type="number"
                  min={1}
                  max={40}
                  value={tab.limit ?? 16}
                  onChange={(e) =>
                    handleTabChange(idx, {
                      limit: Math.max(1, Math.min(40, Number(e.target.value) || 16)),
                    })
                  }
                  className={INPUT_CLS}
                />
              </div>
            </div>
            {tab.sourceType === 'category' && (
              <div>
                <label className={LABEL_CLS}>ক্যাটাগরি</label>
                <select
                  value={tab.sourceValue || tab.categoryName || ''}
                  onChange={(e) =>
                    handleTabChange(idx, {
                      sourceValue: e.target.value,
                      categoryName: e.target.value,
                    })
                  }
                  className={INPUT_CLS}
                >
                  <option value="">বাছাই করুন</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.banglaName || c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {tab.sourceType === 'tag' && (
              <div>
                <label className={LABEL_CLS}>ট্যাগ</label>
                <input
                  type="text"
                  value={tab.sourceValue || tab.tagName || ''}
                  onChange={(e) =>
                    handleTabChange(idx, {
                      sourceValue: e.target.value,
                      tagName: e.target.value,
                    })
                  }
                  className={INPUT_CLS}
                />
              </div>
            )}
            {tab.sourceType === 'manual' && (
              <div>
                <label className={LABEL_CLS}>পণ্য বাছাই করুন</label>
                <InlineProductPicker
                  products={products}
                  selectedIds={tab.productIds || []}
                  onChange={(ids) => handleTabChange(idx, { productIds: ids })}
                />
              </div>
            )}
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid={`slider-add-tab-${sliderGroup}`}
          onClick={handleAddTab}
          className="h-10 px-3.5 rounded-[10px] border border-[#0F766E] bg-white hover:bg-[#FFF9EC] text-[#0F766E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
          <span>নতুন ট্যাব</span>
        </button>

        <button type="button" onClick={handleSave} disabled={saving} className={SAVE_BTN_CLS}>
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    </div>
  );
};

// Footer Columns In-Place Editor
const FooterColumnsEditor: React.FC<{
  block: StorePageBlock;
  onUpdateBlock: (updated: StorePageBlock) => Promise<void> | void;
}> = ({ block, onUpdateBlock }) => {
  const [columns, setColumns] = useState<FooterColumnItem[]>(
    () => (Array.isArray(block.columns) && block.columns.length > 0 ? block.columns : buildDefaultFooterColumns())
  );
  const [saving, setSaving] = useState(false);

  const updateCol = (idx: number, patch: Partial<FooterColumnItem>) => {
    setColumns((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };

  const addColumn = () => {
    setColumns((prev) => [
      ...prev,
      {
        id: `col-${Date.now()}`,
        title: 'নতুন কলাম',
        kind: 'custom',
        links: [{ id: `lnk-${Date.now()}`, label: 'হোম', target: 'home' }],
      },
    ]);
  };

  const removeColumn = (idx: number) => {
    setColumns((prev) => prev.filter((_, i) => i !== idx));
  };

  const moveColumn = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= columns.length) return;
    setColumns((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const addLink = (colIdx: number) => {
    setColumns((prev) =>
      prev.map((col, i) =>
        i === colIdx
          ? {
              ...col,
              links: [
                ...(col.links || []),
                { id: `lnk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, label: 'নতুন লিংক', target: 'shop' },
              ],
            }
          : col
      )
    );
  };

  const updateLink = (colIdx: number, linkIdx: number, field: 'label' | 'target', value: string) => {
    setColumns((prev) =>
      prev.map((col, i) =>
        i === colIdx
          ? {
              ...col,
              links: col.links.map((lnk, j) => (j === linkIdx ? { ...lnk, [field]: value } : lnk)),
            }
          : col
      )
    );
  };

  const removeLink = (colIdx: number, linkIdx: number) => {
    setColumns((prev) =>
      prev.map((col, i) =>
        i === colIdx ? { ...col, links: col.links.filter((_, j) => j !== linkIdx) } : col
      )
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onUpdateBlock({ ...block, columns });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      {columns.map((col, colIdx) => (
        <div
          key={col.id}
          className="rounded-[10px] border border-[#E7E0CF] bg-[#FFF9EC]/45 p-3 space-y-2.5"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={col.title}
              onChange={(e) => updateCol(colIdx, { title: e.target.value })}
              placeholder="কলামের নাম"
              className={`${INPUT_CLS} flex-1`}
            />
            <select
              value={col.kind || 'custom'}
              onChange={(e) => updateCol(colIdx, { kind: e.target.value as any })}
              className="h-10 px-2.5 rounded-[10px] border border-[#E7E0CF] bg-white text-xs font-semibold text-slate-800"
            >
              <option value="custom">কাস্টম লিংক</option>
              <option value="categories">ক্যাটাগরি</option>
              <option value="policies">নীতিমালা</option>
            </select>
            <button
              type="button"
              onClick={() => moveColumn(colIdx, -1)}
              disabled={colIdx === 0}
              aria-label="উপরে নিন"
              className="p-2 rounded-lg border border-[#E7E0CF] bg-white text-slate-600 disabled:opacity-40 cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => moveColumn(colIdx, 1)}
              disabled={colIdx === columns.length - 1}
              aria-label="নিচে নিন"
              className="p-2 rounded-lg border border-[#E7E0CF] bg-white text-slate-600 disabled:opacity-40 cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => removeColumn(colIdx)}
              aria-label="কলাম মুছুন"
              className="p-2 rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {(col.kind || 'custom') === 'custom' && (
            <div className="space-y-2 pl-1">
              {(col.links || []).map((lnk, linkIdx) => (
                <div key={lnk.id} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
                  <input
                    type="text"
                    value={lnk.label}
                    onChange={(e) => updateLink(colIdx, linkIdx, 'label', e.target.value)}
                    placeholder="লিংকের নাম"
                    className={INPUT_CLS}
                  />
                  <div className="flex gap-1.5">
                    <select
                      value={
                        FOOTER_LINK_TARGETS.some((t) => t.value === lnk.target)
                          ? lnk.target
                          : '__custom__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          updateLink(colIdx, linkIdx, 'target', e.target.value);
                        }
                      }}
                      className="h-10 px-2 rounded-[10px] border border-[#E7E0CF] bg-white text-xs text-slate-800 flex-1"
                    >
                      {FOOTER_LINK_TARGETS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.labelBn}
                        </option>
                      ))}
                      <option value="__custom__">কাস্টম URL</option>
                    </select>
                    {!FOOTER_LINK_TARGETS.some((t) => t.value === lnk.target) && (
                      <input
                        type="text"
                        value={lnk.target}
                        onChange={(e) => updateLink(colIdx, linkIdx, 'target', e.target.value)}
                        placeholder="https://..."
                        className={`${INPUT_CLS} flex-1`}
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeLink(colIdx, linkIdx)}
                    aria-label="লিংক মুছুন"
                    className="h-10 w-10 rounded-[10px] border border-red-200 bg-white text-red-600 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => addLink(colIdx)}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>লিংক যোগ করুন</span>
              </button>
            </div>
          )}
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={addColumn}
          className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[10px] border border-[#0F766E] text-[#0F766E] bg-white text-xs font-bold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>কলাম যোগ করুন</span>
        </button>
        <button type="button" onClick={handleSave} disabled={saving} className={SAVE_BTN_CLS}>
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    </div>
  );
};

// Footer Uploaded-Only Payment Logos Editor (NO auto-generated badges)
const FooterPaymentLogosEditor: React.FC<{
  settings: SiteSettings;
  onSavePatch: (patch: Partial<SiteSettings>) => Promise<void>;
}> = ({ settings, onSavePatch }) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const fieldKeyForMethod = (id: FooterPaymentMethodId): keyof SiteSettings => {
    switch (id) {
      case 'bkash':
        return 'footerShowBkash';
      case 'nagad':
        return 'footerShowNagad';
      case 'rocket':
        return 'footerShowRocket';
      case 'upay':
        return 'footerShowUpay';
      case 'cod':
        return 'footerShowCod';
      case 'payverify':
        return 'footerShowPayVerify';
    }
  };

  const handleToggle = async (id: FooterPaymentMethodId) => {
    const currentlyOn = isMethodSelectedInPaymentBadges(settings, id);
    const key = fieldKeyForMethod(id);
    setBusyId(id);
    try {
      await onSavePatch({ [key]: !currentlyOn });
    } finally {
      setBusyId(null);
    }
  };

  const handleUpload = async (id: FooterPaymentMethodId, file: File) => {
    setBusyId(id);
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      const nextLogos = { ...(settings.footerPaymentLogos || {}), [id]: dataUrl };
      const key = fieldKeyForMethod(id);
      await onSavePatch({
        footerPaymentLogos: nextLogos,
        [key]: true,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveLogo = async (id: FooterPaymentMethodId) => {
    setBusyId(id);
    try {
      const nextLogos = { ...(settings.footerPaymentLogos || {}) };
      delete nextLogos[id];
      await onSavePatch({ footerPaymentLogos: nextLogos });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-2">
      {FOOTER_PAYMENT_METHODS_ORDER.map((method) => {
        const isOn = isMethodSelectedInPaymentBadges(settings, method.id);
        const logoUrl = getUploadedPaymentLogoUrl(settings, method.id);
        const busy = busyId === method.id;
        return (
          <div
            key={method.id}
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border border-[#E7E0CF] bg-white p-2.5"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleToggle(method.id)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 ${
                  isOn ? 'bg-[#0F766E] text-white' : 'bg-slate-200 text-slate-600'
                }`}
              >
                {isOn ? 'চালু' : 'বন্ধ'}
              </button>
              <span className="text-xs font-semibold text-slate-900 truncate">
                {method.labelBn}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {logoUrl ? (
                <>
                  <img
                    src={logoUrl}
                    alt={method.labelBn}
                    className="h-7 w-auto max-w-[84px] object-contain rounded border border-[#E7E0CF] bg-white px-1"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRemoveLogo(method.id)}
                    aria-label="লোগো মুছুন"
                    className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : null}

              <input
                ref={(el) => {
                  fileInputRefs.current[method.id] = el;
                }}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUpload(method.id, file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRefs.current[method.id]?.click()}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#E7E0CF] bg-[#FFF9EC] text-slate-800 text-[11px] font-semibold hover:border-[#0F766E] cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{logoUrl ? 'বদলান' : 'লোগো আপলোড'}</span>
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

// Main In-Place Block Editor Dispatcher (ZERO subtitles, ZERO helper paragraphs)
export const StoreDesignBlockEditor: React.FC<StoreDesignBlockEditorProps> = ({
  block,
  settings,
  categories,
  products,
  onUpdateBlock,
  onSavePatch,
  onSaveHeroBanners,
  onSaveNavItems,
  onJumpToBlock,
}) => {
  const [draft, setDraft] = useState<StorePageBlock>(block);
  const [saving, setSaving] = useState(false);
  const logoFileInputRef = useRef<HTMLInputElement | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);

  const commitDraft = async (
    nextBlock: StorePageBlock,
    extraPatch?: Partial<SiteSettings>
  ) => {
    setSaving(true);
    try {
      setDraft(nextBlock);
      await onUpdateBlock(nextBlock, extraPatch);
    } finally {
      setSaving(false);
    }
  };

  // 1. HERO SLIDER (Native -> AdminHeroSlidesManager; Owner-added -> AdminHeroSlidesManager on block)
  if (block.type === 'hero_slider') {
    if (block.useStoreNative) {
      return (
        <AdminHeroSlidesManager
          slides={settings.heroBanners}
          heroTransition={settings.heroTransition}
          heroRotationSeconds={settings.heroRotationSeconds}
          categories={categories}
          products={products}
          onSave={async (slides, extra) => {
            await onSaveHeroBanners(slides, extra);
          }}
        />
      );
    }
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>ব্লকের নাম</label>
          <input
            type="text"
            value={draft.nameBn}
            onChange={(e) => setDraft({ ...draft, nameBn: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <AdminHeroSlidesManager
          slides={draft.heroSlidesData || []}
          heroTransition={settings.heroTransition}
          heroRotationSeconds={settings.heroRotationSeconds}
          categories={categories}
          products={products}
          onSave={async (slides) => {
            await commitDraft({ ...draft, heroSlidesData: slides });
          }}
        />
      </div>
    );
  }

  // 2. TOP OFFER BAR / HEADER ANNOUNCEMENT (Part D: One Offer Bar, One Place in Header)
  if (block.type === 'top_offer_bar' || block.type === 'header_announcement') {
    const isNativeHomeOffer = block.type === 'top_offer_bar' && Boolean(block.useStoreNative);

    if (isNativeHomeOffer) {
      return (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#E7E0CF] bg-[#FFF9EC]/60 p-3">
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-800 truncate">
              {settings.announcementBarText?.trim() || 'অ্যানাউন্সমেন্ট বার'}
            </div>
          </div>
          <button
            type="button"
            data-testid="jump-to-header-announcement"
            onClick={() => onJumpToBlock?.('header', 'hdr-announcement')}
            className="h-9 px-3.5 rounded-[10px] bg-[#0F766E] hover:bg-[#0B564A] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>হেডারের অ্যানাউন্সমেন্ট বারে সম্পাদনা করুন</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }

    const isNative = Boolean(block.useStoreNative);
    const barText =
      draft.topOfferBarData?.text ??
      (isNative ? settings.announcementBarText || '' : '');
    const barBg =
      draft.topOfferBarData?.bgColor ??
      (isNative ? settings.announcementBarBgColor || '#0F766E' : '#0F766E');
    const barStyle =
      draft.topOfferBarData?.style ??
      (isNative ? settings.announcementBarStyle || 'normal' : 'normal');
    const barLink = draft.topOfferBarData?.link ?? '';

    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>অ্যানাউন্সমেন্ট লেখা</label>
          <input
            type="text"
            data-testid="announcement-bar-text-input"
            value={barText}
            onChange={(e) =>
              setDraft({
                ...draft,
                topOfferBarData: {
                  text: e.target.value,
                  bgColor: barBg,
                  style: barStyle,
                  link: barLink,
                },
              })
            }
            placeholder="যেমন: সারা দেশে ক্যাশ অন ডেলিভারি"
            className={INPUT_CLS}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <BrandColorInput
            label="ব্যাকগ্রাউন্ড রং"
            value={barBg}
            defaultValue="#0F766E"
            onChange={(hex) =>
              setDraft({
                ...draft,
                topOfferBarData: {
                  text: barText,
                  bgColor: hex,
                  style: barStyle,
                  link: barLink,
                },
              })
            }
          />
          <div>
            <label className={LABEL_CLS}>স্টাইল</label>
            <select
              value={barStyle}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  topOfferBarData: {
                    text: barText,
                    bgColor: barBg,
                    style: e.target.value as 'normal' | 'urgent',
                    link: barLink,
                  },
                })
              }
              className={INPUT_CLS}
            >
              <option value="normal">স্বাভাবিক</option>
              <option value="urgent">জরুরি</option>
            </select>
          </div>
        </div>
        {!isNative && (
          <div>
            <label className={LABEL_CLS}>লিংক</label>
            <input
              type="text"
              value={barLink}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  topOfferBarData: {
                    text: barText,
                    bgColor: barBg,
                    style: barStyle,
                    link: e.target.value,
                  },
                })
              }
              placeholder="shop বা https://..."
              className={INPUT_CLS}
            />
          </div>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={() =>
            commitDraft(
              {
                ...draft,
                topOfferBarData: {
                  text: barText,
                  bgColor: barBg,
                  style: barStyle,
                  link: barLink,
                },
              },
              isNative
                ? {
                    announcementBarText: barText,
                    announcementBarBgColor: barBg,
                    announcementBarStyle: barStyle,
                  }
                : undefined
            )
          }
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 2B. CATEGORY SHOWCASE (Part C — Missing Homepage Block 1)
  if (block.type === 'category_showcase') {
    const allCatNames = categories.map((c) => c.name);
    const hasExplicitSelection =
      Array.isArray(draft.selectedCategoryNames) && draft.selectedCategoryNames.length > 0;
    const activeNames = hasExplicitSelection ? draft.selectedCategoryNames! : allCatNames;
    const orderedRows = [
      ...activeNames.filter((n) => allCatNames.includes(n)),
      ...allCatNames.filter((n) => !activeNames.includes(n)),
    ];

    const toggleCategory = (catName: string) => {
      const currentSelected = hasExplicitSelection ? [...draft.selectedCategoryNames!] : [...allCatNames];
      const next = currentSelected.includes(catName)
        ? currentSelected.filter((n) => n !== catName)
        : [...currentSelected, catName];
      setDraft({ ...draft, selectedCategoryNames: next });
    };

    const moveCategory = (catName: string, dir: -1 | 1) => {
      const currentSelected = hasExplicitSelection ? [...draft.selectedCategoryNames!] : [...allCatNames];
      const idx = currentSelected.indexOf(catName);
      if (idx < 0) return;
      const toIdx = idx + dir;
      if (toIdx < 0 || toIdx >= currentSelected.length) return;
      setDraft({
        ...draft,
        selectedCategoryNames: reorderBlocksList(currentSelected, idx, toIdx),
      });
    };

    return (
      <div className="space-y-3" data-testid="editor-category-showcase">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={draft.heading ?? 'ক্যাটাগরি অনুযায়ী শপ করুন'}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>

        <div>
          <label className={LABEL_CLS}>ক্যাটাগরি বাছাই ও ক্রম</label>
          <div className="space-y-1.5 max-h-60 overflow-y-auto rounded-[10px] border border-[#E7E0CF] bg-white p-2">
            {orderedRows.map((catName) => {
              const catObj = categories.find((c) => c.name === catName);
              const isSelected = activeNames.includes(catName);
              const selIdx = activeNames.indexOf(catName);
              return (
                <div
                  key={catName}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border border-[#F3EFE4]"
                >
                  <label className="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleCategory(catName)}
                      className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-slate-800 truncate">
                      {catObj?.banglaName || catName}
                    </span>
                  </label>
                  {isSelected && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={selIdx <= 0}
                        onClick={() => moveCategory(catName, -1)}
                        className="w-6 h-6 rounded border border-[#E7E0CF] text-slate-600 hover:border-[#0F766E] disabled:opacity-35 flex items-center justify-center cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={selIdx >= activeNames.length - 1}
                        onClick={() => moveCategory(catName, 1)}
                        className="w-6 h-6 rounded border border-[#E7E0CF] text-slate-600 hover:border-[#0F766E] disabled:opacity-35 flex items-center justify-center cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 2C. WHY SHOP WITH US (Part C — Missing Homepage Block 2)
  if (block.type === 'why_shop_with_us') {
    const items: WhyShopItem[] =
      Array.isArray(draft.whyShopItems) && draft.whyShopItems.length > 0
        ? draft.whyShopItems
        : DEFAULT_WHY_SHOP_ITEMS.map((item) => ({ ...item }));

    const updateWhyItem = (idx: number, patch: Partial<WhyShopItem>) => {
      const next = items.map((it, i) => (i === idx ? { ...it, ...patch } : it));
      setDraft({ ...draft, whyShopItems: next });
    };

    const WHY_ICON_OPTIONS: Array<{ value: WhyShopIconKey; label: string }> = [
      { value: 'shield', label: 'কোয়ালিটি (Shield)' },
      { value: 'truck', label: 'ডেলিভারি (Truck)' },
      { value: 'rotate', label: 'রিটার্ন (Return)' },
      { value: 'star', label: 'স্টার (Star)' },
      { value: 'check', label: 'চেক (Check)' },
      { value: 'sparkles', label: 'প্রিমিয়াম (Sparkles)' },
    ];

    return (
      <div className="space-y-3" data-testid="editor-why-shop">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={draft.heading ?? 'Why Shop at KenaX BD'}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>

        <div className="space-y-2.5">
          {items.map((item, idx) => (
            <div
              key={item.id || idx}
              className="rounded-[10px] border border-[#E7E0CF] bg-[#FFF9EC]/50 p-3 space-y-2"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className={LABEL_CLS}>আইটেম {idx + 1} — আইকন</label>
                  <select
                    value={item.icon || 'shield'}
                    onChange={(e) =>
                      updateWhyItem(idx, { icon: e.target.value as WhyShopIconKey })
                    }
                    className={INPUT_CLS}
                  >
                    {WHY_ICON_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLS}>শিরোনাম</label>
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) => updateWhyItem(idx, { title: e.target.value })}
                    className={INPUT_CLS}
                  />
                </div>
              </div>
              <div>
                <label className={LABEL_CLS}>এক লাইনের বিবরণ</label>
                <input
                  type="text"
                  value={item.description}
                  onChange={(e) => updateWhyItem(idx, { description: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft({ ...draft, whyShopItems: items })}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 3. PRODUCT SLIDER (Native Tabbed Section 1/2 OR Generic Product Slider)
  if (block.type === 'product_slider') {
    const src = draft.sliderData?.source;
    if (block.useStoreNative && (src === 'tabbed_section1' || src === 'tabbed_section2')) {
      return (
        <NativeTabbedSliderEditor
          sliderGroup={src === 'tabbed_section1' ? 'section1' : 'section2'}
          settings={settings}
          categories={categories}
          products={products}
          onSavePatch={onSavePatch}
        />
      );
    }

    const sd = draft.sliderData || {
      title: draft.nameBn,
      source: 'popular' as ProductSliderSource,
      categoryName: categories[0]?.name || '',
      pickedProductIds: [],
      limit: 12,
    };

    const updateSd = (patch: Partial<typeof sd>) => {
      const nextSd = { ...sd, ...patch };
      setDraft({
        ...draft,
        nameBn: patch.title !== undefined ? patch.title || 'পণ্য স্লাইডার' : draft.nameBn,
        sliderData: nextSd,
      });
    };

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>শিরোনাম</label>
            <input
              type="text"
              value={sd.title}
              onChange={(e) => updateSd({ title: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>সোর্স</label>
            <select
              value={sd.source}
              onChange={(e) => updateSd({ source: e.target.value as ProductSliderSource })}
              className={INPUT_CLS}
            >
              {PRODUCT_SLIDER_SOURCES.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.labelBn}
                </option>
              ))}
            </select>
          </div>
        </div>

        {sd.source === 'category' && (
          <div>
            <label className={LABEL_CLS}>ক্যাটাগরি</label>
            <select
              value={sd.categoryName || ''}
              onChange={(e) => updateSd({ categoryName: e.target.value })}
              className={INPUT_CLS}
            >
              <option value="">বাছাই করুন</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.banglaName || c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {sd.source === 'hand_picked' && (
          <div>
            <label className={LABEL_CLS}>পণ্য বাছাই</label>
            <InlineProductPicker
              products={products}
              selectedIds={sd.pickedProductIds || []}
              onChange={(ids) => updateSd({ pickedProductIds: ids })}
            />
          </div>
        )}

        <div className="w-36">
          <label className={LABEL_CLS}>পণ্য সংখ্যা</label>
          <input
            type="number"
            min={2}
            max={24}
            value={sd.limit ?? 12}
            onChange={(e) => updateSd({ limit: Math.max(2, Math.min(24, Number(e.target.value) || 12)) })}
            className={INPUT_CLS}
          />
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 4. MID PROMO BANNER
  if (block.type === 'mid_promo_banner') {
    if (block.useStoreNative) {
      return (
        <AdminMidPromoBanner
          settings={settings}
          products={products}
          categories={categories}
          onSaveFlashSaleBanner={async (banner, allBanners) => {
            await onSavePatch({
              flashSaleBanner: banner,
              ...(allBanners ? { midPromoBanners: allBanners } : {}),
            });
          }}
        />
      );
    }

    const bd = normalizeMidPromoBanner(draft.bannerData);
    const updateBd = (patch: Partial<typeof bd>) => {
      setDraft({
        ...draft,
        nameBn: patch.title !== undefined && patch.title.trim() ? patch.title : draft.nameBn,
        bannerData: { ...bd, ...patch },
      });
    };

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>শিরোনাম</label>
            <input
              type="text"
              value={bd.title || ''}
              onChange={(e) => updateBd({ title: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>ব্যাজ</label>
            <input
              type="text"
              value={bd.badge || ''}
              onChange={(e) => updateBd({ badge: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
        </div>
        <div>
          <label className={LABEL_CLS}>বিবরণ</label>
          <input
            type="text"
            value={bd.subtitle || ''}
            onChange={(e) => updateBd({ subtitle: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>বাটন লেখা</label>
            <input
              type="text"
              value={bd.buttonText || ''}
              onChange={(e) => updateBd({ buttonText: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>ব্যাকগ্রাউন্ড রঙ</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={bd.customBgColor || '#0F766E'}
                onChange={(e) => updateBd({ bgPreset: 'custom', customBgColor: e.target.value })}
                className="w-10 h-10 rounded-[10px] border border-[#E7E0CF] p-1 bg-white cursor-pointer"
              />
              <input
                type="text"
                value={bd.customBgColor || '#0F766E'}
                onChange={(e) => updateBd({ bgPreset: 'custom', customBgColor: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>ছবি URL বা আপলোড</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={bd.image || ''}
                onChange={(e) => updateBd({ image: e.target.value })}
                placeholder="https://..."
                className={INPUT_CLS}
              />
              <label className="h-10 px-3 rounded-[10px] border border-[#E7E0CF] bg-[#FFF9EC] text-xs font-semibold text-slate-800 inline-flex items-center gap-1 cursor-pointer shrink-0">
                <Upload className="w-3.5 h-3.5" />
                <span>আপলোড</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const url = await readImageFileAsDataUrl(file);
                      updateBd({ image: url });
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>
          <div>
            <label className={LABEL_CLS}>লিংক</label>
            <input
              type="text"
              value={bd.destinationValue || ''}
              onChange={(e) =>
                updateBd({
                  destinationType: e.target.value.trim() ? 'custom' : 'shop',
                  destinationValue: e.target.value,
                })
              }
              placeholder="shop বা https://..."
              className={INPUT_CLS}
            />
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 5. PROMO GRID
  if (block.type === 'promo_grid') {
    if (block.useStoreNative) {
      return (
        <AdminPromoGridManager
          promoGridSettings={settings.promoGrid}
          categories={categories}
          products={products}
          onSavePromoGrid={async (updated: PromoGridSettings) => {
            await onSavePatch({ promoGrid: updated });
          }}
        />
      );
    }
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>ব্লকের নাম</label>
          <input
            type="text"
            value={draft.nameBn}
            onChange={(e) => setDraft({ ...draft, nameBn: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <AdminPromoGridManager
          promoGridSettings={draft.promoGridData}
          categories={categories}
          products={products}
          onSavePromoGrid={async (updated: PromoGridSettings) => {
            await commitDraft({ ...draft, promoGridData: updated });
          }}
        />
      </div>
    );
  }

  // 6. TEXT / ANNOUNCEMENT BLOCK
  if (block.type === 'text_announcement') {
    const td = draft.textData || {
      title: draft.heading || '',
      body: draft.body || '',
      bgColor: '#FFF9EC',
      textColor: '#1B1B1B',
      buttonText: '',
      buttonLink: '',
      align: 'left' as const,
    };
    const updateTd = (patch: Partial<typeof td>) => {
      setDraft({
        ...draft,
        nameBn: patch.title !== undefined && patch.title.trim() ? patch.title : draft.nameBn,
        textData: { ...td, ...patch },
      });
    };

    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={td.title || ''}
            onChange={(e) => updateTd({ title: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label className={LABEL_CLS}>লেখা</label>
          <textarea
            rows={3}
            value={td.body || ''}
            onChange={(e) => updateTd({ body: e.target.value })}
            className={TEXTAREA_CLS}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={LABEL_CLS}>ব্যাকগ্রাউন্ড রঙ</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={td.bgColor || '#FFF9EC'}
                onChange={(e) => updateTd({ bgColor: e.target.value })}
                className="w-10 h-10 rounded-[10px] border border-[#E7E0CF] p-1 bg-white cursor-pointer"
              />
              <input
                type="text"
                value={td.bgColor || '#FFF9EC'}
                onChange={(e) => updateTd({ bgColor: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
          </div>
          <div>
            <label className={LABEL_CLS}>বাটন লেখা</label>
            <input
              type="text"
              value={td.buttonText || ''}
              onChange={(e) => updateTd({ buttonText: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>বাটন লিংক</label>
            <input
              type="text"
              value={td.buttonLink || ''}
              onChange={(e) => updateTd({ buttonLink: e.target.value })}
              placeholder="shop বা https://..."
              className={INPUT_CLS}
            />
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 7. PRODUCT PAGE BLOCKS (Part F)
  if (block.type === 'product_gallery') {
    const pos = settings.productThumbnailPosition || 'bottom';
    const zoomEnabled = draft.enableImageZoom !== false;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-700">থাম্বনেইল অবস্থান:</span>
          {(['bottom', 'left'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onSavePatch({ productThumbnailPosition: mode })}
              className={`h-9 px-3.5 rounded-[10px] text-xs font-bold cursor-pointer border ${
                pos === mode
                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                  : 'bg-white text-slate-700 border-[#E7E0CF]'
              }`}
            >
              {mode === 'bottom' ? 'নিচে' : 'বাম পাশে'}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between rounded-[10px] border border-[#E7E0CF] bg-white px-3 py-2">
          <span className="text-xs font-semibold text-slate-800">ছবি জুম</span>
          <button
            type="button"
            data-testid="product-gallery-zoom-toggle"
            onClick={() => {
              const next = { ...draft, enableImageZoom: !zoomEnabled };
              commitDraft(next);
            }}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
              zoomEnabled ? 'bg-[#0F766E] text-white' : 'bg-slate-200 text-slate-600'
            }`}
          >
            {zoomEnabled ? 'চালু' : 'বন্ধ'}
          </button>
        </div>
      </div>
    );
  }

  if (block.type === 'product_info') {
    const variantStyle = draft.variantSelectorStyle || 'button';
    const stockMode = draft.stockDisplayMode || 'exact';
    const lowStockVal =
      typeof draft.lowStockThreshold === 'number'
        ? draft.lowStockThreshold
        : settings.lowStockThreshold ?? 5;
    const showLowStock = draft.showLowStockUrgency !== false;
    const showDelivery = draft.showDeliveryInfo !== false;
    const showShare = draft.showShareButtons !== false;

    return (
      <div className="space-y-3" data-testid="editor-product-info">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>অর্ডার বাটন লেখা</label>
            <input
              type="text"
              value={draft.buttonLabel || ''}
              onChange={(e) => setDraft({ ...draft, buttonLabel: e.target.value })}
              placeholder="অর্ডার করুন"
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>ভ্যারিয়েন্ট সিলেক্টর</label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'button', label: 'বাটন' },
                  { id: 'dropdown', label: 'ড্রপডাউন' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDraft({ ...draft, variantSelectorStyle: opt.id })}
                  className={`h-10 rounded-[10px] text-xs font-bold border cursor-pointer ${
                    variantStyle === opt.id
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white text-slate-700 border-[#E7E0CF]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>স্টক দেখানো</label>
            <select
              value={stockMode}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  stockDisplayMode: e.target.value as 'exact' | 'in_stock_only' | 'hide',
                })
              }
              className={INPUT_CLS}
            >
              <option value="exact">সঠিক সংখ্যা</option>
              <option value="in_stock_only">শুধু "স্টকে আছে"</option>
              <option value="hide">লুকান</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>লো-স্টক সীমা</label>
            <input
              type="number"
              min={0}
              max={100}
              data-testid="product-info-low-stock-threshold"
              value={lowStockVal}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  lowStockThreshold: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                })
              }
              className={INPUT_CLS}
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between rounded-[10px] border border-[#E7E0CF] bg-white px-3 py-2">
            <span className="text-xs font-semibold text-slate-800">"মাত্র Xটি বাকি" দেখান</span>
            <button
              type="button"
              data-testid="product-info-low-stock-toggle"
              onClick={() => setDraft({ ...draft, showLowStockUrgency: !showLowStock })}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                showLowStock ? 'bg-[#0F766E] text-white' : 'bg-slate-200 text-slate-600'
              }`}
            >
              {showLowStock ? 'চালু' : 'বন্ধ'}
            </button>
          </div>
          <div className="flex items-center justify-between rounded-[10px] border border-[#E7E0CF] bg-white px-3 py-2">
            <span className="text-xs font-semibold text-slate-800">ডেলিভারি তথ্য সেকশন</span>
            <button
              type="button"
              onClick={() => setDraft({ ...draft, showDeliveryInfo: !showDelivery })}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                showDelivery ? 'bg-[#0F766E] text-white' : 'bg-slate-200 text-slate-600'
              }`}
            >
              {showDelivery ? 'চালু' : 'বন্ধ'}
            </button>
          </div>
          <div className="flex items-center justify-between rounded-[10px] border border-[#E7E0CF] bg-white px-3 py-2">
            <span className="text-xs font-semibold text-slate-800">শেয়ার বাটন</span>
            <button
              type="button"
              onClick={() => setDraft({ ...draft, showShareButtons: !showShare })}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                showShare ? 'bg-[#0F766E] text-white' : 'bg-slate-200 text-slate-600'
              }`}
            >
              {showShare ? 'চালু' : 'বন্ধ'}
            </button>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() =>
            commitDraft(draft, {
              lowStockThreshold: lowStockVal,
            })
          }
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'product_recently_viewed') {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>শিরোনাম</label>
            <input
              type="text"
              value={draft.heading ?? 'সম্প্রতি দেখা'}
              onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>সর্বোচ্চ পণ্য</label>
            <input
              type="number"
              min={2}
              max={20}
              value={draft.maxItems ?? 10}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  maxItems: Math.max(2, Math.min(20, Number(e.target.value) || 10)),
                })
              }
              className={INPUT_CLS}
            />
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'product_similar') {
    const sim = draft.similarData || {
      title: 'সম্পর্কিত পণ্যসমূহ',
      mode: 'auto' as const,
      pickedProductIds: [],
      limit: 8,
    };
    const updateSim = (patch: Partial<typeof sim>) => {
      setDraft({ ...draft, similarData: { ...sim, ...patch } });
    };

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>শিরোনাম</label>
            <input
              type="text"
              value={sim.title || ''}
              onChange={(e) => updateSim({ title: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>মোড</label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'auto', label: 'অটো' },
                  { id: 'hand_picked', label: 'হাতে বাছাই' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateSim({ mode: opt.id })}
                  className={`h-10 rounded-[10px] text-xs font-bold border cursor-pointer ${
                    sim.mode === opt.id
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white text-slate-700 border-[#E7E0CF]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {sim.mode === 'hand_picked' && (
          <div>
            <label className={LABEL_CLS}>পণ্য বাছাই</label>
            <InlineProductPicker
              products={products}
              selectedIds={sim.pickedProductIds || []}
              onChange={(ids) => updateSim({ pickedProductIds: ids })}
            />
          </div>
        )}

        <div className="w-36">
          <label className={LABEL_CLS}>পণ্য সংখ্যা</label>
          <input
            type="number"
            min={2}
            max={20}
            value={sim.limit ?? 8}
            onChange={(e) =>
              updateSim({ limit: Math.max(2, Math.min(20, Number(e.target.value) || 8)) })
            }
            className={INPUT_CLS}
          />
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 8. ABOUT PAGE BLOCKS
  if (
    block.type === 'about_hero' ||
    block.type === 'about_story' ||
    block.type === 'about_trust' ||
    block.type === 'about_categories' ||
    block.type === 'about_contact'
  ) {
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={draft.heading || ''}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        {block.type === 'about_hero' && (
          <div>
            <label className={LABEL_CLS}>ট্যাগলাইন</label>
            <input
              type="text"
              value={draft.tagline || ''}
              onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
        )}
        {block.type === 'about_story' && (
          <div>
            <label className={LABEL_CLS}>গল্পের লেখা</label>
            <textarea
              rows={4}
              value={draft.body ?? settings.ourStory ?? ''}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              className={TEXTAREA_CLS}
            />
          </div>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={() =>
            commitDraft(
              draft,
              block.type === 'about_story' ? { ourStory: draft.body ?? '' } : undefined
            )
          }
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 9. CONTACT PAGE BLOCKS
  if (block.type === 'contact_heading') {
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={draft.heading || ''}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <div className="flex items-center justify-between rounded-[10px] border border-[#E7E0CF] bg-white px-3 py-2">
          <span className="text-xs font-semibold text-slate-800">কুইক লিংক চিপস</span>
          <button
            type="button"
            onClick={() =>
              setDraft({ ...draft, showQuickChips: draft.showQuickChips === false })
            }
            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
              draft.showQuickChips !== false
                ? 'bg-[#0F766E] text-white'
                : 'bg-slate-200 text-slate-600'
            }`}
          >
            {draft.showQuickChips !== false ? 'চালু' : 'বন্ধ'}
          </button>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'contact_details') {
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={draft.heading || ''}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label className={LABEL_CLS}>ঠিকানা</label>
          <input
            type="text"
            value={draft.address ?? settings.address ?? ''}
            onChange={(e) => setDraft({ ...draft, address: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>ফোন</label>
            <input
              type="text"
              value={draft.phone ?? settings.phone ?? ''}
              onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>দ্বিতীয় ফোন</label>
            <input
              type="text"
              value={draft.secondaryPhone ?? settings.secondaryPhone ?? ''}
              onChange={(e) => setDraft({ ...draft, secondaryPhone: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>ইমেইল</label>
            <input
              type="email"
              value={draft.email ?? settings.email ?? ''}
              onChange={(e) => setDraft({ ...draft, email: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>WhatsApp নম্বর</label>
            <input
              type="text"
              value={draft.whatsapp ?? settings.whatsappNumber ?? ''}
              onChange={(e) => setDraft({ ...draft, whatsapp: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
        </div>
        <div>
          <label className={LABEL_CLS}>ম্যাপ / লোকেশন লিংক</label>
          <input
            type="text"
            value={draft.mapUrl || ''}
            onChange={(e) => setDraft({ ...draft, mapUrl: e.target.value })}
            placeholder="https://maps.google.com/..."
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label className={LABEL_CLS}>অতিরিক্ত লেখা</label>
          <textarea
            rows={2}
            value={draft.customNote || ''}
            onChange={(e) => setDraft({ ...draft, customNote: e.target.value })}
            className={TEXTAREA_CLS}
          />
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() =>
            commitDraft(draft, {
              ...(draft.address !== undefined ? { address: draft.address } : {}),
              ...(draft.phone !== undefined ? { phone: draft.phone } : {}),
              ...(draft.secondaryPhone !== undefined ? { secondaryPhone: draft.secondaryPhone } : {}),
              ...(draft.email !== undefined ? { email: draft.email } : {}),
              ...(draft.whatsapp !== undefined ? { whatsappNumber: draft.whatsapp } : {}),
            })
          }
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'contact_form') {
    const fieldsMap = {
      ...DEFAULT_CONTACT_FORM_FIELDS,
      ...(draft.contactFields || {}),
    };
    const fieldRows: Array<{ key: ContactFormFieldKey; label: string }> = [
      { key: 'name', label: 'নাম' },
      { key: 'phone', label: 'ফোন' },
      { key: 'email', label: 'ইমেইল' },
      { key: 'subject', label: 'বিষয়' },
      { key: 'message', label: 'মেসেজ' },
    ];
    const updateFieldRule = (
      key: ContactFormFieldKey,
      patch: Partial<{ show: boolean; required: boolean }>
    ) => {
      const current = fieldsMap[key];
      const nextRule = { ...current, ...patch };
      if (!nextRule.show) nextRule.required = false;
      setDraft({
        ...draft,
        contactFields: {
          ...fieldsMap,
          [key]: nextRule,
        },
      });
    };

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>শিরোনাম</label>
            <input
              type="text"
              value={draft.heading || ''}
              onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>বাটন লেখা</label>
            <input
              type="text"
              value={draft.buttonLabel || ''}
              onChange={(e) => setDraft({ ...draft, buttonLabel: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
        </div>
        <div>
          <label className={LABEL_CLS}>মেসেজ যাবে (ইমেইল বা WhatsApp নম্বর)</label>
          <input
            type="text"
            value={draft.contactDestination || ''}
            onChange={(e) => setDraft({ ...draft, contactDestination: e.target.value })}
            placeholder={settings.email || settings.whatsappNumber || 'support@kenaxbd.com বা 018...'}
            className={INPUT_CLS}
          />
        </div>
        <div className="space-y-1.5">
          <label className={LABEL_CLS}>ফর্ম ফিল্ডসমূহ</label>
          <div className="rounded-[10px] border border-[#E7E0CF] bg-white divide-y divide-[#F3EFE4]">
            {fieldRows.map((row) => {
              const rule = fieldsMap[row.key];
              return (
                <div
                  key={row.key}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-slate-800">{row.label}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateFieldRule(row.key, { show: !rule.show })}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                        rule.show ? 'bg-[#0F766E] text-white' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {rule.show ? 'দেখান' : 'লুকান'}
                    </button>
                    <button
                      type="button"
                      disabled={!rule.show}
                      onClick={() => updateFieldRule(row.key, { required: !rule.required })}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-40 ${
                        rule.required
                          ? 'bg-[#F2A007] text-slate-900'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {rule.required ? 'আবশ্যিক' : 'ঐচ্ছিক'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 10. TRACK ORDER BLOCKS
  if (
    block.type === 'track_heading' ||
    block.type === 'track_form' ||
    block.type === 'track_result'
  ) {
    return (
      <div className="space-y-3">
        {block.type === 'track_heading' && (
          <div>
            <label className={LABEL_CLS}>শিরোনাম</label>
            <input
              type="text"
              value={draft.heading || ''}
              onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
        )}
        {block.type === 'track_form' && (
          <>
            <div>
              <label className={LABEL_CLS}>বাটন লেখা</label>
              <input
                type="text"
                value={draft.buttonLabel || ''}
                onChange={(e) => setDraft({ ...draft, buttonLabel: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>ফর্মের নিচের সাহায্য লেখা</label>
              <input
                type="text"
                value={draft.helpText || ''}
                onChange={(e) => setDraft({ ...draft, helpText: e.target.value })}
                placeholder="ঐচ্ছিক — ফর্মের নিচে দেখাবে"
                className={INPUT_CLS}
              />
            </div>
          </>
        )}
        {block.type === 'track_result' && (
          <div>
            <label className={LABEL_CLS}>ব্লকের নাম</label>
            <input
              type="text"
              value={draft.nameBn}
              onChange={(e) => setDraft({ ...draft, nameBn: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 11. CHECKOUT FIELD BLOCKS
  if (block.type.startsWith('checkout_')) {
    const bdPhoneValidationOn = draft.validateBdPhone !== false;
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>ফিল্ডের নাম</label>
            <input
              type="text"
              value={draft.nameBn}
              onChange={(e) => setDraft({ ...draft, nameBn: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          {block.type !== 'checkout_payment' && (
            <div>
              <label className={LABEL_CLS}>প্লেসহোল্ডার</label>
              <input
                type="text"
                value={draft.placeholder || ''}
                onChange={(e) => setDraft({ ...draft, placeholder: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
          )}
        </div>
        {block.type === 'checkout_phone' && (
          <div className="flex items-center justify-between rounded-[10px] border border-[#E7E0CF] bg-white px-3 py-2">
            <span className="text-xs font-semibold text-slate-800">১১-সংখ্যার BD নম্বর যাচাই</span>
            <button
              type="button"
              data-testid="checkout-phone-validate-toggle"
              onClick={() => setDraft({ ...draft, validateBdPhone: !bdPhoneValidationOn })}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                bdPhoneValidationOn ? 'bg-[#0F766E] text-white' : 'bg-slate-200 text-slate-600'
              }`}
            >
              {bdPhoneValidationOn ? 'চালু' : 'বন্ধ'}
            </button>
          </div>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 12. ORDER SUCCESS BLOCKS (Part G)
  if (block.type === 'success_headline') {
    return (
      <div className="space-y-3" data-testid="editor-success-headline">
        <div>
          <label className={LABEL_CLS}>সাকসেস শিরোনাম</label>
          <input
            type="text"
            data-testid="success-headline-input"
            value={draft.heading ?? 'অর্ডার সফল হয়েছে!'}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label className={LABEL_CLS}>সাব-লাইন</label>
          <input
            type="text"
            value={draft.body ?? 'ধন্যবাদ! আপনার অর্ডারটি আমরা পেয়ে গেছি।'}
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'success_order_number') {
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>অর্ডার নম্বর লেবেল</label>
          <input
            type="text"
            value={draft.heading ?? 'অর্ডার আইডি'}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'success_payment_summary') {
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={draft.heading ?? 'পেমেন্ট সারসংক্ষেপ'}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'success_delivery_eta') {
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={draft.heading ?? 'সম্ভাব্য ডেলিভারি সময়'}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label className={LABEL_CLS}>ডেলিভারি ETA লেখা</label>
          <input
            type="text"
            value={draft.body || ''}
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            placeholder="খালি রাখলে ডেলিভারি জোন অনুযায়ী দিন দেখাবে"
            className={INPUT_CLS}
          />
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (
    block.type === 'success_product_info' ||
    block.type === 'success_customer_info'
  ) {
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={draft.heading || ''}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'success_whats_next') {
    const steps = draft.steps || [
      '১) আমরা কল করে আপনার অর্ডারটি নিশ্চিত করব',
      '২) পণ্যটি প্যাক করে কুরিয়ারে পাঠিয়ে দেব',
      '৩) পণ্য হাতে পেয়ে ডেলিভারি ম্যানকে টাকা পরিশোধ করুন',
    ];
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={draft.heading || ''}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        {steps.map((line, i) => (
          <div key={i}>
            <label className={LABEL_CLS}>ধাপ {i + 1}</label>
            <input
              type="text"
              value={line}
              onChange={(e) => {
                const next = [...steps];
                next[i] = e.target.value;
                setDraft({ ...draft, steps: next });
              }}
              className={INPUT_CLS}
            />
          </div>
        ))}
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'success_rotating_messages') {
    const messages =
      Array.isArray(draft.steps) && draft.steps.length > 0
        ? draft.steps
        : [
            'রিভিউ দিতে ভুলবেন না',
            'অর্ডার ট্র্যাক করুন যেকোনো সময়',
            'সাহায্যে কল করুন: 01887-713212',
            'আবার স্বাগতম KenaX BD-তে',
          ];
    return (
      <div className="space-y-3">
        <p className="text-xs text-slate-600 leading-relaxed">
          অর্ডার সাকসেস কার্ডের নিচে এক লাইনে ঘূর্ণায়মান বার্তাগুলো একে একে দেখাবে। খালি রাখলে ডিফল্ট বার্তা চলবে।
        </p>
        <div className="space-y-2.5">
          {messages.map((line, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="flex-1">
                <label className={LABEL_CLS}>বার্তা {i + 1}</label>
                <input
                  type="text"
                  value={line}
                  onChange={(e) => {
                    const next = [...messages];
                    next[i] = e.target.value;
                    setDraft({ ...draft, steps: next });
                  }}
                  placeholder="সংক্ষিপ্ত বার্তা লিখুন..."
                  className={INPUT_CLS}
                />
              </div>
              {messages.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const next = messages.filter((_, idx) => idx !== i);
                    setDraft({ ...draft, steps: next });
                  }}
                  className="h-10 px-2.5 rounded-[10px] border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold cursor-pointer shrink-0"
                  title="বার্তা মুছুন"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {messages.length < 8 && (
            <button
              type="button"
              onClick={() => setDraft({ ...draft, steps: [...messages, ''] })}
              className="h-10 px-3.5 rounded-[10px] border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>নতুন বার্তা যোগ করুন</span>
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              const cleaned = messages.map((m) => m.trim()).filter(Boolean);
              commitDraft({ ...draft, steps: cleaned.length > 0 ? cleaned : messages });
            }}
            className={SAVE_BTN_CLS}
          >
            <Check className="w-4 h-4" />
            <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
          </button>
        </div>
      </div>
    );
  }

  if (block.type === 'success_buttons') {
    const destOptions: Array<{ value: SuccessButtonDestinationType; label: string }> = [
      { value: 'track', label: 'অর্ডার ট্র্যাক' },
      { value: 'shop', label: 'শপ' },
      { value: 'home', label: 'হোম' },
      { value: 'account', label: 'আমার অ্যাকাউন্ট' },
      { value: 'contact', label: 'যোগাযোগ' },
      { value: 'custom', label: 'কাস্টম লিংক' },
    ];
    const pDest = draft.primaryButtonDest || 'track';
    const sDest = draft.secondaryButtonDest || 'shop';

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-2 rounded-[10px] border border-[#E7E0CF] bg-[#FFF9EC]/40 p-2.5">
            <div>
              <label className={LABEL_CLS}>প্রথম বাটন</label>
              <input
                type="text"
                value={draft.buttonLabel || ''}
                onChange={(e) => setDraft({ ...draft, buttonLabel: e.target.value })}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>গন্তব্য</label>
              <select
                value={pDest}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    primaryButtonDest: e.target.value as SuccessButtonDestinationType,
                  })
                }
                className={INPUT_CLS}
              >
                {destOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            {pDest === 'custom' && (
              <div>
                <label className={LABEL_CLS}>কাস্টম URL</label>
                <input
                  type="text"
                  value={draft.primaryButtonCustomUrl || ''}
                  onChange={(e) =>
                    setDraft({ ...draft, primaryButtonCustomUrl: e.target.value })
                  }
                  placeholder="https://..."
                  className={INPUT_CLS}
                />
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-[10px] border border-[#E7E0CF] bg-[#FFF9EC]/40 p-2.5">
            <div>
              <label className={LABEL_CLS}>দ্বিতীয় বাটন</label>
              <input
                type="text"
                value={draft.secondaryButtonLabel || ''}
                onChange={(e) =>
                  setDraft({ ...draft, secondaryButtonLabel: e.target.value })
                }
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>গন্তব্য</label>
              <select
                value={sDest}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    secondaryButtonDest: e.target.value as SuccessButtonDestinationType,
                  })
                }
                className={INPUT_CLS}
              >
                {destOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            {sDest === 'custom' && (
              <div>
                <label className={LABEL_CLS}>কাস্টম URL</label>
                <input
                  type="text"
                  value={draft.secondaryButtonCustomUrl || ''}
                  onChange={(e) =>
                    setDraft({ ...draft, secondaryButtonCustomUrl: e.target.value })
                  }
                  placeholder="https://..."
                  className={INPUT_CLS}
                />
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 13. HEADER BLOCKS
  if (block.type === 'header_menu') {
    return (
      <AdminNavItemsManager
        items={settings.navigationItems || []}
        headerStyle={settings.headerStyle}
        categories={categories}
        products={products}
        siteName={settings.siteNameBn || settings.siteName}
        customLogoUrl={settings.customLogo}
        settings={settings}
        onSave={async (updatedItems, extra) => {
          await onSaveNavItems(updatedItems, extra?.headerStyle);
        }}
        onSavePatch={onSavePatch}
      />
    );
  }

  if (block.type === 'header_logo') {
    const style = settings.headerStyle || 'classic';
    const existingLogo = (settings.customLogo || '').trim();

    const handleLogoFilePick = async (file: File | undefined) => {
      if (!file) return;
      setLogoUploading(true);
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('File read failed'));
          reader.readAsDataURL(file);
        });
        if (dataUrl) {
          await onSavePatch({ customLogo: dataUrl });
        }
      } finally {
        setLogoUploading(false);
      }
    };

    return (
      <div className="space-y-3" data-testid="editor-header-logo">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#E7E0CF] bg-[#FFF9EC]/50 p-3">
          <div className="flex items-center gap-3 min-w-0">
            {existingLogo ? (
              <img
                src={existingLogo}
                alt={settings.siteName || 'Logo'}
                className="h-10 max-w-[140px] object-contain rounded-lg bg-white border border-[#E7E0CF] p-1"
              />
            ) : (
              <span className="h-10 px-3 rounded-lg bg-white border border-[#E7E0CF] flex items-center text-xs font-bold text-slate-700">
                {settings.siteName || 'KenaX BD'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={logoFileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                handleLogoFilePick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={logoUploading}
              data-testid="header-logo-change-btn"
              onClick={() => logoFileInputRef.current?.click()}
              className="h-9 px-3.5 rounded-[10px] bg-[#0F766E] hover:bg-[#0B564A] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {logoUploading
                  ? 'আপলোড হচ্ছে...'
                  : existingLogo
                  ? 'পরিবর্তন করুন'
                  : 'লোগো আপলোড'}
              </span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-700">হেডার স্টাইল:</span>
          {(
            [
              { id: 'classic', label: 'ক্লাসিক' },
              { id: 'fimon', label: 'মিনিমাল (Fimon)' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onSavePatch({ headerStyle: opt.id })}
              className={`h-9 px-3.5 rounded-[10px] text-xs font-bold border cursor-pointer ${
                style === opt.id
                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                  : 'bg-white text-slate-700 border-[#E7E0CF]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (block.type === 'header_trust_strip') {
    const stripText = draft.body ?? settings.headerTrustStripText ?? '';
    return (
      <div className="space-y-3" data-testid="editor-header-trust-strip">
        <div>
          <label className={LABEL_CLS}>ট্রাস্ট স্ট্রিপ লেখা (| দিয়ে আলাদা করুন)</label>
          <input
            type="text"
            value={stripText}
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            placeholder="সারাদেশে ক্যাশ অন ডেলিভারি | ৭ দিনে সহজ রিটার্ন | ১০০% অরিজিনাল কোয়ালিটি"
            className={INPUT_CLS}
          />
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() =>
            commitDraft(
              { ...draft, body: stripText },
              { headerTrustStripText: stripText }
            )
          }
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'header_search' || block.type === 'header_icons') {
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>ব্লকের নাম</label>
          <input
            type="text"
            value={draft.nameBn}
            onChange={(e) => setDraft({ ...draft, nameBn: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 14. FOOTER BLOCKS (Part H7)
  if (block.type === 'footer_newsletter') {
    return (
      <div className="space-y-3" data-testid="editor-footer-newsletter">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={draft.heading || ''}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            placeholder="নতুন কালেকশন ও অফারের খবর পান"
            className={INPUT_CLS}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>ইনপুট প্লেসহোল্ডার</label>
            <input
              type="text"
              value={draft.placeholder || ''}
              onChange={(e) => setDraft({ ...draft, placeholder: e.target.value })}
              placeholder="আপনার ইমেইল লিখুন..."
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>বাটন লেখা</label>
            <input
              type="text"
              value={draft.buttonLabel || ''}
              onChange={(e) => setDraft({ ...draft, buttonLabel: e.target.value })}
              placeholder="সাবস্ক্রাইব"
              className={INPUT_CLS}
            />
          </div>
        </div>
        <div>
          <label className={LABEL_CLS}>অফার / ইনসেনটিভ লেখা (ঐচ্ছিক)</label>
          <input
            type="text"
            value={draft.incentiveText || ''}
            onChange={(e) => setDraft({ ...draft, incentiveText: e.target.value })}
            placeholder="যেমন: প্রথম অর্ডারে বিশেষ ছাড় পান"
            className={INPUT_CLS}
          />
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'footer_brand_info') {
    const items: Array<{ key: 'showTrustPoints' | 'showContactStrip' | 'showSocialIcons'; label: string }> = [
      { key: 'showTrustPoints', label: 'ভরসার পয়েন্ট' },
      { key: 'showContactStrip', label: 'যোগাযোগ স্ট্রিপ' },
      { key: 'showSocialIcons', label: 'সোশ্যাল আইকন' },
    ];
    return (
      <div className="space-y-2.5">
        {items.map((it) => {
          const isOn = draft[it.key] !== false;
          return (
            <div
              key={it.key}
              className="flex items-center justify-between rounded-[10px] border border-[#E7E0CF] bg-white px-3 py-2"
            >
              <span className="text-xs font-semibold text-slate-800">{it.label}</span>
              <button
                type="button"
                onClick={() => setDraft({ ...draft, [it.key]: !isOn })}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                  isOn ? 'bg-[#0F766E] text-white' : 'bg-slate-200 text-slate-600'
                }`}
              >
                {isOn ? 'চালু' : 'বন্ধ'}
              </button>
            </div>
          );
        })}
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'footer_columns') {
    return (
      <FooterColumnsEditor
        block={draft}
        onUpdateBlock={(next) => commitDraft(next)}
      />
    );
  }

  if (block.type === 'footer_payment_logos') {
    return <FooterPaymentLogosEditor settings={settings} onSavePatch={onSavePatch} />;
  }

  if (block.type === 'footer_copyright') {
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>কপিরাইট লেখা</label>
          <input
            type="text"
            value={draft.heading ?? settings.copyrightText ?? ''}
            onChange={(e) => setDraft({ ...draft, heading: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label className={LABEL_CLS}>ফুটার নোট</label>
          <input
            type="text"
            value={draft.body ?? settings.footerNote ?? ''}
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            className={INPUT_CLS}
          />
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() =>
            commitDraft(draft, {
              copyrightText: draft.heading ?? '',
              footerNote: draft.body ?? '',
            })
          }
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  if (block.type === 'footer_info_block') {
    return (
      <div className="space-y-3">
        <div>
          <label className={LABEL_CLS}>শিরোনাম</label>
          <input
            type="text"
            value={draft.heading || ''}
            onChange={(e) =>
              setDraft({
                ...draft,
                heading: e.target.value,
                nameBn: e.target.value.trim() || draft.nameBn,
              })
            }
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label className={LABEL_CLS}>লেখা</label>
          <textarea
            rows={3}
            value={draft.body || ''}
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            className={TEXTAREA_CLS}
          />
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  // 15. MOBILE NAV BUTTON (Part H6 — Icon Picker)
  if (block.type === 'mobile_nav_button') {
    const iconOptions: Array<{
      key: MobileNavIconKey;
      label: string;
      Icon?: React.ComponentType<{ className?: string }>;
    }> = [
      { key: 'auto', label: 'অটো' },
      { key: 'home', label: 'হোম', Icon: Home },
      { key: 'shop', label: 'শপ', Icon: ShoppingBag },
      { key: 'search', label: 'সার্চ', Icon: Search },
      { key: 'cart', label: 'কার্ট', Icon: ShoppingCart },
      { key: 'user', label: 'প্রোফাইল', Icon: User },
      { key: 'grid', label: 'ক্যাটাগরি', Icon: LayoutGrid },
      { key: 'truck', label: 'ট্র্যাক', Icon: Truck },
      { key: 'phone', label: 'ফোন', Icon: Phone },
      { key: 'heart', label: 'উইশলিস্ট', Icon: Heart },
      { key: 'tag', label: 'অফার', Icon: Tag },
      { key: 'sparkles', label: 'নতুন', Icon: Sparkles },
    ];
    const selectedIcon = draft.mobileNavIcon || 'auto';

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLS}>বাটনের নাম</label>
            <input
              type="text"
              value={draft.nameBn}
              onChange={(e) => setDraft({ ...draft, nameBn: e.target.value })}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>লিংক / অ্যাকশন</label>
            <select
              value={draft.mobileNavAction || 'shop'}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  mobileNavAction: e.target.value as MobileNavActionType,
                })
              }
              className={INPUT_CLS}
            >
              {MOBILE_NAV_ACTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.labelBn}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className={LABEL_CLS}>আইকন</label>
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
            {iconOptions.map((opt) => {
              const active = selectedIcon === opt.key;
              const IconComp = opt.Icon;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setDraft({ ...draft, mobileNavIcon: opt.key })}
                  className={`h-9 px-2 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white text-slate-700 border-[#E7E0CF] hover:border-[#0F766E]'
                  }`}
                >
                  {IconComp ? <IconComp className="w-3.5 h-3.5 shrink-0" /> : null}
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => commitDraft(draft)}
          className={SAVE_BTN_CLS}
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    );
  }

  return null;
};
