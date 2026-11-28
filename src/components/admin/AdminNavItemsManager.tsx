import React, { useState, useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  Flame,
  GripVertical,
  Menu,
  Monitor,
  Plus,
  Save,
  Search,
  ShoppingBag,
  Smartphone,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { CategoryItem, HeaderStyle, NavItem, Product } from '../../types';
import { getEffectiveNavItems } from '../../data/defaultNavItems';
import {
  computeNavDistinctCounts,
  describeDestination,
  detectLabelDestinationMismatch,
  getNavItemBadgeDisplay,
  getNavItemBadgeType,
  HEADER_STYLE_OPTIONS,
  KNOWN_TAG_COLLECTIONS,
  normalizeHeaderStyle,
  toBanglaNumber,
} from '../../utils/heroAndNavHelpers';

export interface AdminNavItemsManagerProps {
  items?: NavItem[];
  headerStyle?: HeaderStyle;
  categories?: CategoryItem[];
  products?: Product[];
  siteName?: string;
  customLogoUrl?: string;
  onSave: (items: NavItem[], headerStyle?: HeaderStyle) => Promise<void> | void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const AdminNavItemsManager: React.FC<AdminNavItemsManagerProps> = ({
  items,
  headerStyle,
  categories = [],
  products = [],
  siteName = 'KenaX BD',
  customLogoUrl,
  onSave,
  showToast,
}) => {
  const [localItems, setLocalItems] = useState<NavItem[]>(() =>
    getEffectiveNavItems(items).map((it, idx) => ({
      ...it,
      priority: idx + 1,
    }))
  );

  const [localHeaderStyle, setLocalHeaderStyle] = useState<HeaderStyle>(() =>
    normalizeHeaderStyle(headerStyle)
  );
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [previewActiveItemId, setPreviewActiveItemId] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveErrorBn, setSaveErrorBn] = useState<string | null>(null);
  const [lastSavedTimeBn, setLastSavedTimeBn] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  // "+ মেনু যোগ করুন" inline add form state
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [newLabel, setNewLabel] = useState<string>('');
  const [newDestKind, setNewDestKind] = useState<
    'home' | 'shop' | 'category' | 'product' | 'tag' | 'custom'
  >('category');
  const [newDestValue, setNewDestValue] = useState<string>('');
  const [newBadgeType, setNewBadgeType] = useState<'none' | 'new' | 'hot'>('none');
  const [newIsHot, setNewIsHot] = useState<boolean>(false);
  const [addFormError, setAddFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isDirty && Array.isArray(items) && items.length > 0) {
      setLocalItems(
        getEffectiveNavItems(items).map((it, idx) => ({
          ...it,
          priority: idx + 1,
        }))
      );
    }
  }, [items, isDirty]);

  useEffect(() => {
    if (!isDirty) {
      setLocalHeaderStyle(normalizeHeaderStyle(headerStyle));
    }
  }, [headerStyle, isDirty]);

  const markModified = () => {
    setIsDirty(true);
    setSaveErrorBn(null);
  };

  // §8: Honest distinct counts (hotPriority is a subset of visible; never double-counted)
  const counts = useMemo(() => computeNavDistinctCounts(localItems), [localItems]);

  // Visible items in exact editor order for live preview & storefront parity
  const visibleOrderedItems = useMemo(
    () => localItems.filter((item) => item.enabled !== false),
    [localItems]
  );

  const updateItemById = (id: string, updater: (prev: NavItem) => NavItem) => {
    setLocalItems((prev) =>
      prev.map((item, idx) => (item.id === id ? { ...updater(item), priority: idx + 1 } : item))
    );
    markModified();
  };

  const handleMoveItem = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= localItems.length) return;
    const copy = [...localItems];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    setLocalItems(copy.map((it, i) => ({ ...it, priority: i + 1 })));
    markModified();
  };

  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;
    const copy = [...localItems];
    const [moved] = copy.splice(draggedIndex, 1);
    copy.splice(index, 0, moved);
    setLocalItems(copy.map((it, i) => ({ ...it, priority: i + 1 })));
    setDraggedIndex(index);
    markModified();
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
  };

  const handleDeleteItem = (id: string) => {
    if (localItems.length <= 1) {
      showToast?.('হেডারে অন্তত একটি মেনু থাকা প্রয়োজন।', 'error');
      setConfirmDeleteId(null);
      return;
    }
    const next = localItems
      .filter((it) => it.id !== id)
      .map((it, idx) => ({ ...it, priority: idx + 1 }));
    setLocalItems(next);
    setConfirmDeleteId(null);
    markModified();
    showToast?.('মেনু আইটেম মুছে ফেলা হয়েছে।', 'info');
  };

  const buildTargetViewString = (
    kind: 'home' | 'shop' | 'category' | 'product' | 'tag' | 'custom',
    val: string
  ): string => {
    if (kind === 'home') return 'home';
    if (kind === 'shop') return 'shop';
    if (kind === 'category') {
      const c = val || categories[0]?.name || 'Fashion';
      return `category:${c}`;
    }
    if (kind === 'product') {
      const p = val || products[0]?.id || '';
      return `product:${p}`;
    }
    if (kind === 'tag') {
      const t = val || 'Flash Sale';
      return `tag:${t}`;
    }
    const clean = (val || 'track').replace(/^custom:/, '').trim();
    return `custom:${clean}`;
  };

  const handleAddNewNavItem = () => {
    const cleanLabel = newLabel.trim();
    if (!cleanLabel) {
      setAddFormError('মেনুর লেবেল লিখুন।');
      return;
    }
    const targetView = buildTargetViewString(newDestKind, newDestValue);
    if (!targetView) {
      setAddFormError('মেনুর গন্তব্য নির্বাচন করুন।');
      return;
    }

    const badgeText =
      newBadgeType === 'hot' ? 'হট' : newBadgeType === 'new' ? 'নতুন' : '';
    const newItem: NavItem = {
      id: `nav-${Date.now()}`,
      label: cleanLabel,
      targetView,
      priority: localItems.length + 1,
      isHot: newIsHot || newBadgeType === 'hot',
      badgeType: newBadgeType,
      badgeText,
      badgeColor: newBadgeType === 'hot' ? 'amber' : newBadgeType === 'new' ? 'emerald' : '',
      enabled: true,
    };

    setLocalItems((prev) => [...prev, newItem]);
    setNewLabel('');
    setNewDestValue('');
    setNewBadgeType('none');
    setNewIsHot(false);
    setAddFormError(null);
    setShowAddForm(false);
    markModified();
    showToast?.(`"${cleanLabel}" মেনু তালিকায় যোগ হয়েছে।`, 'success');
  };

  const handleSaveAndPublish = async () => {
    setIsSaving(true);
    setSaveErrorBn(null);
    try {
      const ordered = localItems.map((item, idx) => ({
        ...item,
        priority: idx + 1,
      }));
      await onSave(ordered, localHeaderStyle);
      const nowStr = new Date().toLocaleTimeString('bn-BD', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setLastSavedTimeBn(nowStr);
      setIsDirty(false);
      showToast?.('হেডার স্টাইল ও মেনু সেভ ও প্রকাশ করা হয়েছে।', 'success');
    } catch {
      const errMsg =
        'সেভ করতে সমস্যা হয়েছে। আপনার পরিবর্তনগুলো অক্ষত আছে — আবার চেষ্টা করুন।';
      setSaveErrorBn(errMsg);
      showToast?.(errMsg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Bar: Title + Honest Distinct Counts (§8) + Save State + Publish Button */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                হেডার মেনু ও প্রাধান্য
              </h2>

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

            {/* §8: Honest Distinct Priority Counts (Hot priority is a subset of visible, never double-counted) */}
            <p className="text-xs sm:text-sm font-medium text-slate-600">
              মোট মেনু {toBanglaNumber(counts.total)} · দৃশ্যমান {toBanglaNumber(counts.visible)} (এর
              মধ্যে হট প্রাধান্য {toBanglaNumber(counts.hotPriority)}) · লুকানো{' '}
              {toBanglaNumber(counts.hidden)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#F2A007] hover:bg-[#d98e06] text-slate-950 text-sm font-bold shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>+ মেনু যোগ করুন</span>
            </button>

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

        {/* §7: Gentle warning when > 7 visible desktop items */}
        {counts.visible > 7 && (
          <div className="mt-3.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              ডেস্কটপে ৭টার বেশি মেনু ভিড় দেখাতে পারে (বর্তমানে{' '}
              {toBanglaNumber(counts.visible)}টি মেনু দৃশ্যমান আছে)।
            </span>
          </div>
        )}

        {saveErrorBn && (
          <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-medium flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{saveErrorBn}</span>
          </div>
        )}
      </div>

      {/* হেডার স্টাইল — Store-Level Header Style Selection (2 Visual Option Cards) */}
      <div
        data-testid="header-style-selector-section"
        className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">হেডার স্টাইল</h3>
            <p className="text-xs text-slate-600 mt-0.5">
              স্টোরফ্রন্টের সব পেজে গ্রাহকরা যে হেডার লেআউটটি দেখবেন সেটি নির্বাচন করুন। লোগো, মেনু ও কার্টের তথ্য দুটো স্টাইলেই একই থাকে।
            </p>
          </div>
          <span className="text-xs font-semibold text-[#0F766E] shrink-0">
            বর্তমান নির্বাচন:{' '}
            {localHeaderStyle === 'fimon'
              ? 'স্টাইল ২ — নতুন (FIMON-ধাঁচের)'
              : 'স্টাইল ১ — বর্তমান'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {HEADER_STYLE_OPTIONS.map((option) => {
            const isSelected = localHeaderStyle === option.id;
            return (
              <button
                key={option.id}
                type="button"
                data-testid={`header-style-card-${option.id}`}
                aria-pressed={isSelected}
                onClick={() => {
                  if (localHeaderStyle !== option.id) {
                    setLocalHeaderStyle(option.id);
                    markModified();
                  }
                }}
                className={`text-left rounded-xl border-2 p-3.5 transition-all cursor-pointer flex flex-col gap-3 ${
                  isSelected
                    ? 'border-[#0F766E] bg-[#ECF5F3]/35 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                }`}
              >
                {/* Mini Visual Preview Thumbnail */}
                {option.id === 'classic' ? (
                  <div className="w-full rounded-lg border border-slate-200 bg-[#FAF6F0] p-2.5 overflow-hidden">
                    <div className="rounded-md bg-white border border-slate-200/90 overflow-hidden">
                      {/* Style 1 Row 1: Left logo, center search, right cart & account */}
                      <div className="px-2.5 py-2 flex items-center justify-between gap-2 border-b border-slate-100">
                        <span className="text-[10px] font-extrabold text-slate-900 truncate max-w-[68px]">
                          {siteName}
                        </span>
                        <div className="flex-1 h-4 rounded-md bg-slate-100 border border-slate-200 flex items-center px-1.5">
                          <span className="w-2 h-2 rounded-full border border-slate-400 mr-1" />
                          <span className="h-1 w-10 rounded bg-slate-300" />
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="h-4 px-1.5 rounded bg-[#0E6B5C] text-[8px] font-bold text-white flex items-center">
                            কার্ট
                          </span>
                          <span className="w-4 h-4 rounded border border-slate-200 bg-white" />
                        </div>
                      </div>
                      {/* Style 1 Row 2: Categories button + menu row */}
                      <div className="px-2.5 py-1.5 flex items-center gap-1.5">
                        <span className="h-3.5 px-1.5 rounded bg-[#0E6B5C] text-[7px] font-bold text-white flex items-center">
                          ক্যাটাগরি
                        </span>
                        <span className="h-3 px-1.5 rounded bg-[#ECF5F3] text-[7px] font-bold text-[#0E6B5C] flex items-center">
                          হোম
                        </span>
                        <span className="text-[7px] font-semibold text-slate-600">শপ</span>
                        <span className="text-[7px] font-semibold text-slate-600">অফার</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 overflow-hidden">
                    <div className="rounded-md bg-white border border-slate-200/90 overflow-hidden">
                      {/* Style 2 Row 1: Staggered 3-line menu left, centered logo, bag with red 0 badge right */}
                      <div className="px-2.5 py-2 grid grid-cols-[1fr_auto_1fr] items-center">
                        <div className="flex flex-col gap-[2.5px] w-3.5">
                          <span className="h-[1.5px] w-2 bg-slate-900 rounded-full" />
                          <span className="h-[1.5px] w-3.5 bg-slate-900 rounded-full" />
                          <span className="h-[1.5px] w-3.5 bg-slate-900 rounded-full" />
                        </div>
                        <span className="text-[11px] font-extrabold tracking-tight text-slate-950 truncate max-w-[110px]">
                          {siteName}
                        </span>
                        <div className="justify-self-end relative inline-flex items-center justify-center pr-1 pt-0.5">
                          <ShoppingBag className="w-3.5 h-3.5 text-slate-900" strokeWidth={2} />
                          <span className="absolute -top-0.5 right-0 w-3 h-3 rounded-full bg-[#DC2626] text-white text-[7px] font-bold flex items-center justify-center leading-none">
                            ০
                          </span>
                        </div>
                      </div>
                      {/* Style 2 Row 2: Bold uppercase nav row with light-grey active pill + hairline bottom divider */}
                      <div className="px-2.5 py-1.5 border-t border-slate-100 flex items-center justify-center gap-2">
                        <span className="text-[7.5px] font-bold uppercase tracking-wider text-slate-700">
                          HOME
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#EBEBEB] text-[7.5px] font-bold uppercase tracking-wider text-slate-950">
                          {visibleOrderedItems[1]?.label?.slice(0, 10) || 'SHOP'}
                        </span>
                        <span className="text-[7.5px] font-bold uppercase tracking-wider text-slate-700">
                          {visibleOrderedItems[2]?.label?.slice(0, 10) || 'DEALS'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Option Card Text & Selection State */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-900">{option.titleBn}</span>
                      {option.id === 'classic' && (
                        <span className="text-[11px] font-medium text-slate-500">· ডিফল্ট</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      {option.subtitleBn}
                    </p>
                  </div>

                  <span
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                      isSelected
                        ? 'border-[#0F766E] bg-[#0F766E] text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* "+ মেনু যোগ করুন" Add Item Form */}
      {showAddForm && (
        <div className="bg-[#FFF9EC] rounded-2xl border border-[#F2A007]/40 p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-[#F2A007]/25 pb-3">
            <h3 className="text-base font-bold text-slate-900">নতুন মেনু যোগ করুন</h3>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setAddFormError(null);
              }}
              className="p-1 rounded-lg text-slate-500 hover:bg-white/70 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                লেবেল (মেনুর নাম) *
              </label>
              <input
                type="text"
                value={newLabel}
                onChange={(e) => {
                  setNewLabel(e.target.value);
                  setAddFormError(null);
                }}
                placeholder="যেমন: ঈদ কালেকশন"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                গন্তব্যের ধরন *
              </label>
              <select
                value={newDestKind}
                onChange={(e) => {
                  const k = e.target.value as
                    | 'home'
                    | 'shop'
                    | 'category'
                    | 'product'
                    | 'tag'
                    | 'custom';
                  setNewDestKind(k);
                  setNewDestValue('');
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
              >
                <option value="home">হোম পেজ</option>
                <option value="shop">শপ (সব পণ্য)</option>
                <option value="category">নির্দিষ্ট ক্যাটাগরি</option>
                <option value="product">নির্দিষ্ট প্রোডাক্ট</option>
                <option value="tag">ট্যাগ কালেকশন</option>
                <option value="custom">কাস্টম লিংক</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                নির্দিষ্ট গন্তব্য
              </label>
              {newDestKind === 'category' ? (
                <select
                  value={newDestValue || categories[0]?.name || ''}
                  onChange={(e) => setNewDestValue(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : newDestKind === 'product' ? (
                <select
                  value={newDestValue || products[0]?.id || ''}
                  onChange={(e) => setNewDestValue(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              ) : newDestKind === 'tag' ? (
                <select
                  value={newDestValue || 'Flash Sale'}
                  onChange={(e) => setNewDestValue(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                >
                  {KNOWN_TAG_COLLECTIONS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.labelBn}
                    </option>
                  ))}
                </select>
              ) : newDestKind === 'custom' ? (
                <input
                  type="text"
                  value={newDestValue}
                  onChange={(e) => setNewDestValue(e.target.value)}
                  placeholder="track / about / contact"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                />
              ) : (
                <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-sm text-slate-600">
                  {newDestKind === 'home' ? 'হোম পেজ' : 'শপ (সব পণ্য)'}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                ব্যাজ ও প্রাধান্য
              </label>
              <div className="flex items-center gap-2">
                <select
                  value={newBadgeType}
                  onChange={(e) => {
                    const bt = e.target.value as 'none' | 'new' | 'hot';
                    setNewBadgeType(bt);
                    if (bt === 'hot') setNewIsHot(true);
                  }}
                  className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                >
                  <option value="none">ব্যাজ: নেই</option>
                  <option value="new">ব্যাজ: নতুন</option>
                  <option value="hot">ব্যাজ: হট</option>
                </select>

                <label className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newIsHot}
                    onChange={(e) => setNewIsHot(e.target.checked)}
                    className="accent-[#0F766E]"
                  />
                  <span>হট</span>
                </label>
              </div>
            </div>
          </div>

          {addFormError && (
            <p className="text-xs font-semibold text-rose-700">{addFormError}</p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
            >
              বাতিল
            </button>
            <button
              type="button"
              onClick={handleAddNewNavItem}
              className="px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0d645d] text-white text-xs font-bold cursor-pointer"
            >
              তালিকায় যোগ করুন
            </button>
          </div>
        </div>
      )}

      {/* Main Two-Pane Layout: Left = Ordered Menu List (§7), Right = Sticky Desktop & Mobile Drawer Live Preview (§10) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT PANE: Ordered List Editor */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-900">
              মেনুর ক্রম ও গন্তব্য তালিকা
            </h3>
          </div>

          <div className="space-y-3">
            {localItems.map((item, index) => {
              const parsed = describeDestination(item.targetView, categories, products);
              const mismatchWarning = detectLabelDestinationMismatch(
                item.label,
                item.targetView,
                categories,
                products
              );
              const badgeType = getNavItemBadgeType(item);
              const isVisible = item.enabled !== false;

              return (
                <div
                  key={item.id}
                  draggable
                  onDragStart={() => handleDragStart(index)}
                  onDragOver={(e) => handleDragOver(e, index)}
                  onDragEnd={handleDragEnd}
                  className={`rounded-xl border p-3.5 transition-all ${
                    isVisible
                      ? 'bg-white border-slate-200 hover:border-slate-300'
                      : 'bg-slate-50/80 border-slate-200 opacity-75'
                  }`}
                >
                  <div className="flex flex-col gap-3">
                    {/* Top Row of Item Card: Order # + Drag Handle + Label Input + Hot Priority + Badge + Visibility + Delete */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="flex flex-col items-center text-slate-400">
                          <button
                            type="button"
                            aria-label="উপরে নিন"
                            disabled={index === 0}
                            onClick={() => handleMoveItem(index, 'up')}
                            className="min-w-[36px] min-h-[32px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1 hover:text-[#0F766E] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <GripVertical className="w-4 h-4 cursor-grab" />
                          <button
                            type="button"
                            aria-label="নিচে নিন"
                            disabled={index === localItems.length - 1}
                            onClick={() => handleMoveItem(index, 'down')}
                            className="min-w-[36px] min-h-[32px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1 hover:text-[#0F766E] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-100 text-slate-800 text-xs font-bold">
                          #{toBanglaNumber(index + 1)}
                        </span>
                      </div>

                      {/* লেবেল (Label) */}
                      <div className="flex-1 min-w-[150px]">
                        <label className="block text-[11px] font-bold text-slate-500 mb-0.5">
                          লেবেল
                        </label>
                        <input
                          type="text"
                          value={item.label}
                          onChange={(e) =>
                            updateItemById(item.id, (prev) => ({
                              ...prev,
                              label: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 focus:border-[#0F766E] focus:outline-none text-sm font-semibold text-slate-900 bg-white"
                        />
                      </div>

                      {/* "হট" প্রাধান্য Toggle */}
                      <div className="shrink-0">
                        <label className="block text-[11px] font-bold text-slate-500 mb-0.5">
                          "হট" প্রাধান্য
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            updateItemById(item.id, (prev) => ({
                              ...prev,
                              isHot: !prev.isHot,
                            }))
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                            item.isHot
                              ? 'bg-[#FFF9EC] text-amber-900 border-[#F2A007]'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <Flame
                            className={`w-3.5 h-3.5 ${
                              item.isHot ? 'text-[#F2A007] fill-[#F2A007]' : 'text-slate-400'
                            }`}
                          />
                          <span>{item.isHot ? 'হট চালু' : 'সাধারণ'}</span>
                        </button>
                      </div>

                      {/* ব্যাজ (নেই / নতুন / হট) */}
                      <div className="shrink-0">
                        <label className="block text-[11px] font-bold text-slate-500 mb-0.5">
                          ব্যাজ
                        </label>
                        <select
                          value={badgeType}
                          onChange={(e) => {
                            const nextBadge = e.target.value as 'none' | 'new' | 'hot';
                            updateItemById(item.id, (prev) => ({
                              ...prev,
                              badgeType: nextBadge,
                              badgeText:
                                nextBadge === 'hot'
                                  ? 'হট'
                                  : nextBadge === 'new'
                                  ? 'নতুন'
                                  : '',
                              isHot: nextBadge === 'hot' ? true : prev.isHot,
                            }));
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:border-[#0F766E] focus:outline-none"
                        >
                          <option value="none">নেই</option>
                          <option value="new">নতুন</option>
                          <option value="hot">হট</option>
                        </select>
                      </div>

                      {/* দৃশ্যমান (Visibility Switch) */}
                      <div className="shrink-0">
                        <label className="block text-[11px] font-bold text-slate-500 mb-0.5">
                          দৃশ্যমান
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none py-1">
                          <input
                            type="checkbox"
                            checked={isVisible}
                            onChange={(e) =>
                              updateItemById(item.id, (prev) => ({
                                ...prev,
                                enabled: e.target.checked,
                              }))
                            }
                            className="sr-only peer"
                          />
                          <div className="w-9 h-5 bg-slate-200 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all relative peer-checked:bg-[#0F766E]" />
                        </label>
                      </div>

                      {/* মুছুন (Delete with Confirmation) */}
                      <div className="shrink-0 self-end pb-0.5">
                        {confirmDeleteId === item.id ? (
                          <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(item.id)}
                              className="text-xs font-bold text-rose-700 hover:underline cursor-pointer"
                            >
                              নিশ্চিত মুছুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-slate-500 hover:text-slate-800 p-0.5 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            title="মুছুন"
                            aria-label="মুছুন"
                            className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center p-2 rounded-lg text-rose-600 hover:bg-rose-50 border border-slate-200 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Second Row: Real Destination Picker (গন্তব্য: হোম / শপ / নির্দিষ্ট ক্যাটাগরি / নির্দিষ্ট প্রোডাক্ট / ট্যাগ কালেকশন / কাস্টম লিংক) */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2 border-t border-slate-100 items-center">
                      <div className="sm:col-span-5">
                        <label className="block text-[11px] font-bold text-slate-500 mb-0.5">
                          গন্তব্যের ধরন
                        </label>
                        <select
                          value={parsed.kind}
                          onChange={(e) => {
                            const nextKind = e.target.value as
                              | 'home'
                              | 'shop'
                              | 'category'
                              | 'product'
                              | 'tag'
                              | 'custom';
                            const nextTarget = buildTargetViewString(nextKind, '');
                            updateItemById(item.id, (prev) => ({
                              ...prev,
                              targetView: nextTarget,
                            }));
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:border-[#0F766E] focus:outline-none"
                        >
                          <option value="home">হোম</option>
                          <option value="shop">শপ (সব পণ্য)</option>
                          <option value="category">নির্দিষ্ট ক্যাটাগরি</option>
                          <option value="product">নির্দিষ্ট প্রোডাক্ট</option>
                          <option value="tag">ট্যাগ কালেকশন</option>
                          <option value="custom">কাস্টম লিংক</option>
                        </select>
                      </div>

                      <div className="sm:col-span-7">
                        <label className="block text-[11px] font-bold text-slate-500 mb-0.5">
                          গন্তব্য ({parsed.displayLabelBn})
                        </label>
                        {parsed.kind === 'category' ? (
                          <select
                            value={parsed.value}
                            onChange={(e) =>
                              updateItemById(item.id, (prev) => ({
                                ...prev,
                                targetView: `category:${e.target.value}`,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:border-[#0F766E] focus:outline-none"
                          >
                            {categories.map((cat) => (
                              <option key={cat.id} value={cat.name}>
                                {cat.name}
                              </option>
                            ))}
                          </select>
                        ) : parsed.kind === 'product' ? (
                          <select
                            value={parsed.value}
                            onChange={(e) =>
                              updateItemById(item.id, (prev) => ({
                                ...prev,
                                targetView: `product:${e.target.value}`,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:border-[#0F766E] focus:outline-none"
                          >
                            <option value="">-- প্রোডাক্ট নির্বাচন করুন --</option>
                            {products.map((prod) => (
                              <option key={prod.id} value={prod.id}>
                                {prod.name}
                              </option>
                            ))}
                          </select>
                        ) : parsed.kind === 'tag' ? (
                          <select
                            value={parsed.value}
                            onChange={(e) =>
                              updateItemById(item.id, (prev) => ({
                                ...prev,
                                targetView: `tag:${e.target.value}`,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:border-[#0F766E] focus:outline-none"
                          >
                            {KNOWN_TAG_COLLECTIONS.map((t) => (
                              <option key={t.value} value={t.value}>
                                {t.labelBn}
                              </option>
                            ))}
                            {!KNOWN_TAG_COLLECTIONS.some(
                              (t) => t.value.toLowerCase() === parsed.value.toLowerCase()
                            ) && <option value={parsed.value}>{parsed.value}</option>}
                          </select>
                        ) : parsed.kind === 'custom' ? (
                          <input
                            type="text"
                            value={parsed.value}
                            onChange={(e) =>
                              updateItemById(item.id, (prev) => ({
                                ...prev,
                                targetView: `custom:${e.target.value}`,
                              }))
                            }
                            placeholder="track / about / contact বা https://..."
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:border-[#0F766E] focus:outline-none"
                          />
                        ) : (
                          <div className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                            {parsed.displayLabelBn}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Label / Destination Mismatch Warning */}
                    {mismatchWarning && (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <span>{mismatchWarning}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT PANE: §10 Live Preview reflecting the SELECTED Header Style (Desktop & Mobile) */}
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
          <div
            data-testid="header-live-preview-panel"
            data-preview-style={localHeaderStyle}
            className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">হেডার লাইভ প্রিভিউ</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {localHeaderStyle === 'fimon'
                    ? 'স্টাইল ২ — নতুন (FIMON-ধাঁচের)'
                    : 'স্টাইল ১ — বর্তমান'}
                </p>
              </div>

              <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setPreviewMode('desktop')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    previewMode === 'desktop'
                      ? 'bg-[#0F766E] text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>ডেস্কটপ</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('mobile')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    previewMode === 'mobile'
                      ? 'bg-[#0F766E] text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>মোবাইল</span>
                </button>
              </div>
            </div>

            {localHeaderStyle === 'fimon' ? (
              previewMode === 'desktop' ? (
                /* STYLE 2 — DESKTOP LIVE PREVIEW */
                <div className="rounded-2xl border border-slate-200 bg-slate-100/70 p-3.5 space-y-3">
                  <div className="rounded-xl bg-white border border-slate-200 shadow-2xs overflow-hidden">
                    {/* Row 1: Left hamburger | Centered Store Logo | Right Search + Account + Bag with Red 0 Badge */}
                    <div className="px-4 py-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                      <div className="justify-self-start">
                        <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-900 bg-slate-50">
                          <svg width="18" height="14" viewBox="0 0 22 16" fill="none" aria-hidden="true">
                            <line x1="1.5" y1="2" x2="13" y2="2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                            <line x1="1.5" y1="8" x2="20.5" y2="8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                            <line x1="1.5" y1="14" x2="20.5" y2="14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                          </svg>
                        </span>
                      </div>

                      <div className="justify-self-center flex items-center justify-center min-w-0">
                        {customLogoUrl ? (
                          <img
                            src={customLogoUrl}
                            alt={siteName}
                            className="h-7 max-h-[28px] w-auto max-w-[140px] object-contain"
                          />
                        ) : (
                          <span className="text-base font-extrabold tracking-tight text-slate-950 truncate max-w-[150px]">
                            {siteName}
                          </span>
                        )}
                      </div>

                      <div className="justify-self-end flex items-center gap-1.5 text-slate-800">
                        <span className="p-1.5 rounded-lg">
                          <Search className="w-4 h-4" />
                        </span>
                        <span className="p-1.5 rounded-lg">
                          <User className="w-4 h-4" />
                        </span>
                        <span className="relative p-1.5 rounded-lg text-slate-900">
                          <ShoppingBag className="w-4 h-4" />
                          <span className="absolute top-0 right-0 min-w-[15px] h-[15px] px-0.5 rounded-full bg-[#DC2626] text-white text-[9px] font-bold flex items-center justify-center leading-none ring-2 ring-white">
                            ০
                          </span>
                        </span>
                      </div>
                    </div>

                    {/* Row 2: Centered uppercase-look nav items with active light-grey pill + hairline divider */}
                    <nav className="px-4 py-2.5 border-t border-slate-100 border-b border-slate-200 flex items-center justify-center flex-wrap gap-1.5">
                      {visibleOrderedItems.map((item, idx) => {
                        const isSelected = previewActiveItemId
                          ? previewActiveItemId === item.id
                          : idx === 0;
                        const badge = getNavItemBadgeDisplay(item);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setPreviewActiveItemId(item.id)}
                            className={`inline-flex items-center gap-1 rounded-full text-[11px] font-bold uppercase tracking-[0.04em] transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#EBEBEB] text-slate-950 px-3 py-1.5'
                                : 'text-slate-800 hover:bg-slate-100 px-2.5 py-1.5'
                            }`}
                          >
                            <span>{item.label}</span>
                            {badge.type !== 'none' && (
                              <span
                                className={`text-[9px] font-bold normal-case tracking-normal px-1.5 py-0.5 rounded-full leading-none ${
                                  badge.type === 'hot'
                                    ? 'bg-[#FDF5E4] text-[#9A6708]'
                                    : 'bg-[#ECF5F3] text-[#0E6B5C]'
                                }`}
                              >
                                {badge.textBn}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </nav>
                  </div>
                  <p className="text-[11px] text-slate-500 text-center">
                    ডেস্কটপ প্রিভিউ · যেকোনো মেনুতে ক্লিক করে অ্যাক্টিভ পিল দেখুন ({toBanglaNumber(visibleOrderedItems.length)}টি মেনু)
                  </p>
                </div>
              ) : (
                /* STYLE 2 — MOBILE (360px) LIVE PREVIEW + DRAWER ORDER PREVIEW */
                <div className="rounded-2xl border border-slate-200 bg-slate-100/70 p-3.5 space-y-3">
                  <div className="max-w-[360px] mx-auto rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
                    {/* Mobile Row 1 */}
                    <div className="px-3 py-2.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                      <div className="justify-self-start">
                        <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-900">
                          <svg width="20" height="15" viewBox="0 0 22 16" fill="none" aria-hidden="true">
                            <line x1="1.5" y1="2" x2="13" y2="2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                            <line x1="1.5" y1="8" x2="20.5" y2="8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                            <line x1="1.5" y1="14" x2="20.5" y2="14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                          </svg>
                        </span>
                      </div>

                      <div className="justify-self-center flex items-center justify-center min-w-0">
                        {customLogoUrl ? (
                          <img
                            src={customLogoUrl}
                            alt={siteName}
                            className="h-7 max-h-[28px] w-auto max-w-[140px] object-contain"
                          />
                        ) : (
                          <span className="text-[16px] font-extrabold tracking-tight text-slate-950 truncate max-w-[150px]">
                            {siteName}
                          </span>
                        )}
                      </div>

                      <div className="justify-self-end">
                        <span className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-900">
                          <ShoppingBag className="w-[20px] h-[20px]" strokeWidth={1.85} />
                          <span className="absolute top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#DC2626] text-white text-[9px] font-bold flex items-center justify-center leading-none ring-2 ring-white">
                            ০
                          </span>
                        </span>
                      </div>
                    </div>

                    {/* Mobile Row 2: Horizontally scrollable row with active light-grey pill + hairline divider */}
                    <nav className="px-3 pb-2.5 pt-0.5 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                      {visibleOrderedItems.map((item, idx) => {
                        const isSelected = previewActiveItemId
                          ? previewActiveItemId === item.id
                          : idx === 0;
                        const badge = getNavItemBadgeDisplay(item);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setPreviewActiveItemId(item.id)}
                            className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1 rounded-full text-[11px] font-bold uppercase tracking-[0.04em] cursor-pointer ${
                              isSelected
                                ? 'bg-[#EBEBEB] text-slate-950 px-3 py-1.5'
                                : 'text-slate-800 px-2.5 py-1.5'
                            }`}
                          >
                            <span>{item.label}</span>
                            {badge.type !== 'none' && (
                              <span
                                className={`text-[9px] font-bold normal-case tracking-normal px-1.5 py-0.5 rounded-full leading-none ${
                                  badge.type === 'hot'
                                    ? 'bg-[#FDF5E4] text-[#9A6708]'
                                    : 'bg-[#ECF5F3] text-[#0E6B5C]'
                                }`}
                              >
                                {badge.textBn}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </nav>

                    {/* Compact Drawer Preview Note */}
                    <div className="px-3 py-2.5 bg-slate-50/70 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                        <span>হ্যামবার্গার ড্রয়ার মেনু ক্রম</span>
                        <span className="text-[#0F766E]">{toBanglaNumber(visibleOrderedItems.length)}টি আইটেম</span>
                      </div>
                      <div className="max-h-[160px] overflow-y-auto space-y-1">
                        {visibleOrderedItems.map((item, idx) => {
                          const badge = getNavItemBadgeDisplay(item);
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white border border-slate-200/70 text-[11px]"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-semibold text-slate-800 truncate">{item.label}</span>
                                {badge.type !== 'none' && (
                                  <span
                                    className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${
                                      badge.type === 'hot'
                                        ? 'bg-[#FDF5E4] text-[#9A6708]'
                                        : 'bg-[#ECF5F3] text-[#0E6B5C]'
                                    }`}
                                  >
                                    {badge.textBn}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] font-bold text-slate-400">
                                #{toBanglaNumber(idx + 1)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )
            ) : previewMode === 'desktop' ? (
              /* STYLE 1 — Desktop Header Bar Live Preview (Addendum V Storefront Palette) */
              <div className="rounded-2xl border border-[#EDE7DD] bg-[#FAF6F0] p-4 space-y-3">
                <div className="rounded-xl bg-white border border-[#EDE7DD] p-3.5 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between pb-2.5 border-b border-[#EDE7DD]">
                    {customLogoUrl ? (
                      <img
                        src={customLogoUrl}
                        alt={siteName}
                        className="h-7 max-h-[28px] w-auto max-w-[140px] object-contain"
                      />
                    ) : (
                      <span className="sf-serif text-base font-semibold text-[#1B1B1B]">
                        {siteName}
                      </span>
                    )}
                    <span className="text-[11px] font-medium text-[#5C5A57]">
                      ডেস্কটপ নেভিগেশন বার ({toBanglaNumber(visibleOrderedItems.length)}টি মেনু)
                    </span>
                  </div>

                  <nav className="flex items-center gap-1.5 flex-wrap">
                    {visibleOrderedItems.map((item, idx) => {
                      const badge = getNavItemBadgeDisplay(item);
                      return (
                        <div
                          key={item.id}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                            idx === 0
                              ? 'bg-[#ECF5F3] text-[#0E6B5C] font-semibold border-[#0E6B5C]/20'
                              : 'bg-white text-[#1B1B1B] border-[#EDE7DD]'
                          }`}
                        >
                          <span>{item.label}</span>
                          {badge.type !== 'none' && (
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                badge.type === 'hot'
                                  ? 'bg-[#FDF5E4] text-[#9A6708]'
                                  : 'bg-[#ECF5F3] text-[#0E6B5C]'
                              }`}
                            >
                              {badge.textBn}
                            </span>
                          )}
                          {item.isHot && badge.type === 'none' && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[#E9A426]" />
                          )}
                        </div>
                      );
                    })}
                  </nav>
                </div>
              </div>
            ) : (
              /* STYLE 1 — Mobile Hamburger Drawer Live Preview — Exact Same Ordered List & Badges (§9, §10) */
              <div className="rounded-2xl border border-[#EDE7DD] bg-[#FAF6F0] p-4">
                <div className="max-w-[320px] mx-auto rounded-xl bg-white border border-[#EDE7DD] shadow-sm overflow-hidden">
                  <div className="px-4 py-3 bg-[#FAF6F0] border-b border-[#EDE7DD] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Menu className="w-4 h-4 text-[#0E6B5C]" />
                      <span className="sf-serif text-sm font-semibold text-[#1B1B1B]">
                        {siteName} · মোবাইল মেনু
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-[#0E6B5C]">
                      {toBanglaNumber(visibleOrderedItems.length)}টি মেনু
                    </span>
                  </div>

                  <div className="p-2.5 space-y-1 max-h-[340px] overflow-y-auto">
                    {visibleOrderedItems.map((item, idx) => {
                      const badge = getNavItemBadgeDisplay(item);
                      const dest = describeDestination(item.targetView, categories, products);
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center justify-between px-3 py-2.5 rounded-lg text-xs ${
                            idx === 0
                              ? 'bg-[#ECF5F3] text-[#0E6B5C] font-semibold'
                              : 'text-[#1B1B1B] hover:bg-[#FAF6F0]'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-medium">{item.label}</span>
                              {badge.type !== 'none' && (
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                                    badge.type === 'hot'
                                      ? 'bg-[#FDF5E4] text-[#9A6708]'
                                      : 'bg-[#ECF5F3] text-[#0E6B5C]'
                                  }`}
                                >
                                  {badge.textBn}
                                </span>
                              )}
                              {item.isHot && badge.type === 'none' && (
                                <span className="w-1.5 h-1.5 rounded-full bg-[#E9A426] shrink-0" />
                              )}
                            </div>
                            <p className="text-[10px] text-[#5C5A57] truncate mt-0.5">
                              {dest.displayLabelBn}
                            </p>
                          </div>
                          <span className="text-[10px] font-bold text-[#9A968F]">
                            #{toBanglaNumber(idx + 1)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
