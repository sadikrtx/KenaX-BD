import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Plus,
  Trash2,
  GripVertical,
  Eye,
  EyeOff,
  Edit3,
  Check,
  Monitor,
  Smartphone,
  ArrowUp,
  ArrowDown,
  Search,
  ShoppingCart,
  Heart,
  User,
  Menu,
  X,
} from 'lucide-react';
import type {
  Category,
  HeaderStyle,
  NavBadgeType,
  NavDestinationType,
  NavItem,
  Product,
  SiteSettings,
} from '../../types/index.ts';
import { DEFAULT_NAV_ITEMS } from '../../data/defaultNavItems.ts';
import {
  enforceSingleHotNavItems,
  resolveNavItemBadge,
  resolveNavItemTarget,
  normalizeHeaderStyle,
} from '../../utils/heroAndNavHelpers.ts';
import { evaluateAnnouncementBar } from '../../utils/storeProfileEngine.ts';
import {
  resolveUnifiedTrustStripEnabled,
  resolveHomepageSections,
  buildHomepageSectionsPatch,
} from '../../utils/homepageSectionsEngine.ts';

export interface AdminNavItemsManagerProps {
  items: NavItem[];
  headerStyle?: HeaderStyle;
  categories?: Category[];
  products?: Product[];
  siteName?: string;
  customLogoUrl?: string;
  settings?: SiteSettings;
  onSavePatch?: (patch: Partial<SiteSettings>) => Promise<void>;
  onSave: (items: NavItem[], extraSettings?: { headerStyle?: HeaderStyle }) => Promise<void>;
}

const DESTINATION_TYPE_OPTIONS: { value: NavDestinationType; labelBn: string }[] = [
  { value: 'page', labelBn: 'পেজ' },
  { value: 'category', labelBn: 'ক্যাটাগরি' },
  { value: 'product', labelBn: 'পণ্য' },
  { value: 'tag', labelBn: 'ট্যাগ' },
  { value: 'custom', labelBn: 'কাস্টম লিংক' },
];

const BUILTIN_PAGE_OPTIONS: { value: string; labelBn: string }[] = [
  { value: 'home', labelBn: 'হোম' },
  { value: 'shop', labelBn: 'সকল পণ্য (শপ)' },
  { value: 'about', labelBn: 'আমাদের সম্পর্কে' },
  { value: 'contact', labelBn: 'যোগাযোগ' },
  { value: 'track', labelBn: 'অর্ডার ট্র্যাক' },
];

const ANNOUNCEMENT_COLOR_PRESETS = [
  { hex: '#0E6B5C', label: 'ডিপ টিল' },
  { hex: '#B91C1C', label: 'জরুরি লাল' },
  { hex: '#1E293B', label: 'ডার্ক স্লেট' },
  { hex: '#F2A007', label: 'ম্যারিগোল্ড' },
];

function inferDestinationType(item: NavItem): NavDestinationType {
  if (item.destinationType) return item.destinationType;
  const link = (item.link || '').trim();
  if (link.startsWith('category:')) return 'category';
  if (link.startsWith('product:')) return 'product';
  if (link.startsWith('tag:')) return 'tag';
  if (link.startsWith('custom:') || /^https?:\/\//i.test(link) || link.startsWith('/')) {
    return 'custom';
  }
  return 'page';
}

function inferDestinationValue(item: NavItem, destType: NavDestinationType): string {
  const link = (item.link || '').trim();
  if (destType === 'category') {
    return item.category || (link.startsWith('category:') ? link.slice('category:'.length) : '');
  }
  if (destType === 'product') {
    return item.productId || (link.startsWith('product:') ? link.slice('product:'.length) : '');
  }
  if (destType === 'tag') {
    return item.tag || (link.startsWith('tag:') ? link.slice('tag:'.length) : '');
  }
  if (destType === 'custom') {
    return item.customUrl || (link.startsWith('custom:') ? link.slice('custom:'.length) : link);
  }
  const rawView = item.view || (link.startsWith('view:') ? link.slice('view:'.length) : link);
  return BUILTIN_PAGE_OPTIONS.some((p) => p.value === rawView) ? rawView : 'shop';
}

export const AdminNavItemsManager: React.FC<AdminNavItemsManagerProps> = ({
  items,
  headerStyle: initialHeaderStyle,
  categories = [],
  products = [],
  siteName = 'KenaX BD',
  customLogoUrl,
  settings,
  onSavePatch,
  onSave,
}) => {
  const [navItems, setNavItems] = useState<NavItem[]>(() =>
    enforceSingleHotNavItems(items && items.length > 0 ? items : DEFAULT_NAV_ITEMS)
  );
  const [activeHeaderStyle, setActiveHeaderStyle] = useState<HeaderStyle>(() =>
    normalizeHeaderStyle(initialHeaderStyle)
  );
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');

  // Header Bar independent switches (§3 & §8)
  const [announcementOn, setAnnouncementOn] = useState<boolean>(
    () => settings?.announcementBarEnabled !== false
  );
  const [trustStripOn, setTrustStripOn] = useState<boolean>(() =>
    resolveUnifiedTrustStripEnabled(settings)
  );

  // Announcement popup editor state (§8: Announcement text & switch live ONLY in হেডার বার card)
  const [isEditingAnnouncement, setIsEditingAnnouncement] = useState(false);
  const [annTextDraft, setAnnTextDraft] = useState(settings?.announcementBarText || '');
  const [annStyleDraft, setAnnStyleDraft] = useState<'normal' | 'urgent'>(
    settings?.announcementBarStyle === 'urgent' ? 'urgent' : 'normal'
  );
  const [annColorDraft, setAnnColorDraft] = useState(
    settings?.announcementBarBgColor || '#0E6B5C'
  );

  // Sync from upstream settings prop
  useEffect(() => {
    setAnnouncementOn(settings?.announcementBarEnabled !== false);
    setTrustStripOn(resolveUnifiedTrustStripEnabled(settings));
  }, [
    settings?.announcementBarEnabled,
    settings?.showHeaderTrustStrip,
    settings?.showTrustBadgesStrip,
  ]);

  useEffect(() => {
    setActiveHeaderStyle(normalizeHeaderStyle(initialHeaderStyle));
  }, [initialHeaderStyle]);

  useEffect(() => {
    if (items && items.length > 0) {
      setNavItems(enforceSingleHotNavItems(items));
    }
  }, [items]);

  // Menu Item Add/Edit Popup state (§4)
  const [editingModalItem, setEditingModalItem] = useState<{
    isNew: boolean;
    id: string;
    label: string;
    destType: NavDestinationType;
    destValue: string;
    badge: NavBadgeType;
    isHot: boolean;
    enabled: boolean;
  } | null>(null);

  const [itemToDelete, setItemToDelete] = useState<NavItem | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  // Serialized save queue + "সংরক্ষিত ✓" feedback
  const [savedTickKey, setSavedTickKey] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const triggerSavedTick = (key: string) => {
    setSavedTickKey(key);
    setTimeout(() => {
      setSavedTickKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const enqueuePatchSave = async (patch: Partial<SiteSettings>, tickKey: string) => {
    if (!onSavePatch) return;
    setSavingKey(tickKey);
    const nextTask = saveQueueRef.current
      .catch(() => {})
      .then(async () => {
        await onSavePatch(patch);
      });
    saveQueueRef.current = nextTask;
    try {
      await nextTask;
      triggerSavedTick(tickKey);
    } finally {
      setSavingKey((prev) => (prev === tickKey ? null : prev));
    }
  };

  const enqueueMenuSave = async (
    nextItems: NavItem[],
    nextStyle: HeaderStyle,
    tickKey: string
  ) => {
    const cleaned = enforceSingleHotNavItems(
      nextItems.map((it, idx) => ({ ...it, order: idx + 1 }))
    );
    setNavItems(cleaned);
    setSavingKey(tickKey);
    const nextTask = saveQueueRef.current
      .catch(() => {})
      .then(async () => {
        await onSave(cleaned, { headerStyle: nextStyle });
      });
    saveQueueRef.current = nextTask;
    try {
      await nextTask;
      triggerSavedTick(tickKey);
    } finally {
      setSavingKey((prev) => (prev === tickKey ? null : prev));
    }
  };

  // §3 Honest independent header bar switches (both can be OFF together and stay OFF after reload)
  const handleToggleAnnouncementBar = () => {
    const nextVal = !announcementOn;
    setAnnouncementOn(nextVal);
    const currentSections = resolveHomepageSections(settings);
    const syncedSections = currentSections.map((s) =>
      s.kind === 'top_offer_bar' ? { ...s, enabled: nextVal } : s
    );
    enqueuePatchSave(
      {
        announcementBarEnabled: nextVal,
        homepageSections: syncedSections,
      },
      'bar-announcement'
    );
  };

  const handleToggleTrustStrip = () => {
    const nextVal = !trustStripOn;
    setTrustStripOn(nextVal);
    const currentSections = resolveHomepageSections(settings);
    const syncedSections = currentSections.map((s) =>
      s.kind === 'trust_strip' ? { ...s, enabled: nextVal } : s
    );
    enqueuePatchSave(
      {
        showHeaderTrustStrip: nextVal,
        showTrustBadgesStrip: nextVal,
        homepageSections: syncedSections,
      },
      'bar-trust'
    );
  };

  const handleOpenAnnouncementEditor = () => {
    setAnnTextDraft(settings?.announcementBarText || '');
    setAnnStyleDraft(settings?.announcementBarStyle === 'urgent' ? 'urgent' : 'normal');
    setAnnColorDraft(settings?.announcementBarBgColor || '#0E6B5C');
    setIsEditingAnnouncement(true);
  };

  const handleSaveAnnouncementEditor = async () => {
    await enqueuePatchSave(
      {
        announcementBarText: annTextDraft.trim(),
        announcementBarStyle: annStyleDraft,
        announcementBarBgColor: annColorDraft,
      },
      'bar-announcement-edit'
    );
    setIsEditingAnnouncement(false);
  };

  const handleSelectHeaderStyle = (style: HeaderStyle) => {
    if (style === activeHeaderStyle) return;
    setActiveHeaderStyle(style);
    enqueueMenuSave(navItems, style, `style-${style}`);
  };

  // Available tags from products
  const availableTags = useMemo(() => {
    const set = new Set<string>(['new', 'trending', 'best-seller', 'flash-sale']);
    for (const p of products) {
      if (Array.isArray(p.tags)) {
        for (const t of p.tags) {
          if (t && t.trim()) set.add(t.trim());
        }
      }
    }
    return Array.from(set);
  }, [products]);

  const getShortDestinationLabel = (item: NavItem): string => {
    const destType = inferDestinationType(item);
    const destVal = inferDestinationValue(item, destType);
    if (destType === 'category') {
      const found = categories.find(
        (c) => c.name.toLowerCase() === destVal.toLowerCase() || c.id === destVal
      );
      return `ক্যাটাগরি: ${found?.banglaName || found?.name || destVal || 'সব'}`;
    }
    if (destType === 'product') {
      const found = products.find((p) => String(p.id) === String(destVal));
      return `পণ্য: ${found?.banglaName || found?.name || destVal || ''}`;
    }
    if (destType === 'tag') {
      return `ট্যাগ: ${destVal || 'new'}`;
    }
    if (destType === 'custom') {
      return `URL: ${destVal || '/'}`;
    }
    const pageOpt = BUILTIN_PAGE_OPTIONS.find((p) => p.value === destVal);
    return `পেজ: ${pageOpt?.labelBn || 'শপ'}`;
  };

  const handleOpenAddMenuPopup = () => {
    setEditingModalItem({
      isNew: true,
      id: `nav-${Date.now()}`,
      label: '',
      destType: 'page',
      destValue: 'shop',
      badge: 'none',
      isHot: false,
      enabled: true,
    });
  };

  const handleOpenEditMenuPopup = (item: NavItem) => {
    const destType = inferDestinationType(item);
    const destValue = inferDestinationValue(item, destType);
    const badge = resolveNavItemBadge(item);
    const isHot = Boolean(item.isHot || badge === 'hot');
    setEditingModalItem({
      isNew: false,
      id: item.id,
      label: item.banglaLabel || item.label || '',
      destType,
      destValue,
      badge: isHot ? 'hot' : badge,
      isHot,
      enabled: item.enabled !== false,
    });
  };

  const handleSaveMenuPopup = async () => {
    if (!editingModalItem) return;
    const cleanLabel = editingModalItem.label.trim();
    if (!cleanLabel) return;

    const { destType, destValue, isHot } = editingModalItem;
    const effectiveBadge: NavBadgeType = isHot
      ? 'hot'
      : editingModalItem.badge === 'hot'
      ? 'none'
      : editingModalItem.badge;

    const builtItem: NavItem = {
      id: editingModalItem.id,
      label: cleanLabel,
      banglaLabel: cleanLabel,
      destinationType: destType,
      badge: effectiveBadge,
      isHot,
      enabled: editingModalItem.enabled,
      order: navItems.length + 1,
    };

    if (destType === 'category') {
      const catVal = destValue || categories[0]?.name || 'All';
      builtItem.category = catVal;
      builtItem.link = `category:${catVal}`;
    } else if (destType === 'product') {
      const prodVal = destValue || (products[0] ? String(products[0].id) : '');
      builtItem.productId = prodVal;
      builtItem.link = `product:${prodVal}`;
    } else if (destType === 'tag') {
      const tagVal = destValue || 'new';
      builtItem.tag = tagVal;
      builtItem.link = `tag:${tagVal}`;
    } else if (destType === 'custom') {
      const urlVal = destValue || '/';
      builtItem.customUrl = urlVal;
      builtItem.link = `custom:${urlVal}`;
    } else {
      const pageVal = destValue || 'shop';
      builtItem.view = pageVal as any;
      builtItem.link = pageVal;
    }

    let nextList: NavItem[];
    if (editingModalItem.isNew) {
      nextList = [...navItems, builtItem];
    } else {
      nextList = navItems.map((it) => (it.id === builtItem.id ? builtItem : it));
    }

    // §4 Turning "হট" ON for one item automatically turns it OFF on any other item
    if (isHot) {
      nextList = nextList.map((it) =>
        it.id === builtItem.id
          ? { ...it, isHot: true, badge: 'hot' }
          : {
              ...it,
              isHot: false,
              badge: it.badge === 'hot' ? 'none' : it.badge,
            }
      );
    }

    setEditingModalItem(null);
    await enqueueMenuSave(nextList, activeHeaderStyle, builtItem.id);
  };

  const handleToggleItemVisibility = (item: NavItem) => {
    const nextList = navItems.map((it) =>
      it.id === item.id ? { ...it, enabled: !(it.enabled !== false) } : it
    );
    enqueueMenuSave(nextList, activeHeaderStyle, item.id);
  };

  const handleMoveMenuItem = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= navItems.length ||
      toIdx >= navItems.length ||
      fromIdx === toIdx
    ) {
      return;
    }
    const nextList = [...navItems];
    const [moved] = nextList.splice(fromIdx, 1);
    nextList.splice(toIdx, 0, moved);
    enqueueMenuSave(nextList, activeHeaderStyle, moved.id);
  };

  const handleConfirmDeleteItem = () => {
    if (!itemToDelete) return;
    const target = itemToDelete;
    setItemToDelete(null);
    const nextList = navItems.filter((it) => it.id !== target.id);
    enqueueMenuSave(nextList, activeHeaderStyle, target.id);
  };

  const visiblePreviewItems = useMemo(
    () => navItems.filter((it) => it.enabled !== false),
    [navItems]
  );

  const announcementEval = useMemo(
    () =>
      evaluateAnnouncementBar({
        ...settings,
        announcementBarEnabled: announcementOn,
      }),
    [settings, announcementOn]
  );

  return (
    <div className="space-y-5">
      {/* =====================================================================
          CARD 1: হেডার বার (§3, §6, §8 — Honest Independent Switches + Single Home for Announcement Bar)
          ===================================================================== */}
      <div
        data-testid="header-bars-card"
        className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-slate-900">হেডার বার</h3>
          {(savedTickKey === 'bar-announcement' ||
            savedTickKey === 'bar-trust' ||
            savedTickKey === 'bar-announcement-edit') && (
            <span className="px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-xs font-bold">
              সংরক্ষিত ✓
            </span>
          )}
        </div>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {/* Row 1: টপ ঘোষণা বার (Switch + Summary Value + সম্পাদনা button) */}
          <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <span className="text-sm font-bold text-slate-900">টপ ঘোষণা বার</span>
              <span
                className="px-2.5 py-0.5 rounded-lg text-xs font-semibold truncate max-w-[260px] text-white"
                style={{
                  backgroundColor: settings?.announcementBarBgColor || '#0E6B5C',
                }}
              >
                {settings?.announcementBarText?.trim() || 'ফাঁকা'}
              </span>
              {settings?.announcementBarStyle === 'urgent' && (
                <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[11px] font-bold">
                  জরুরি
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                data-testid="edit-announcement-bar-btn"
                onClick={handleOpenAnnouncementEditor}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#0F766E] text-xs font-bold text-slate-700 hover:text-[#0F766E] cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>সম্পাদনা</span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={announcementOn}
                disabled={savingKey === 'bar-announcement'}
                data-testid="header-bar-toggle-announcementBarEnabled"
                onClick={handleToggleAnnouncementBar}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  announcementOn ? 'bg-[#0F766E]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-2xs transition ${
                    announcementOn ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Row 2: হেডার ট্রাস্ট স্ট্রিপ (Unified switch with ট্রাস্ট ব্যাজ স্ট্রিপ) */}
          <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-bold text-slate-900">হেডার ট্রাস্ট স্ট্রিপ</span>
              <span className="px-2 py-0.5 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/30 text-[11px] font-semibold text-slate-700">
                ক্যাশ অন ডেলিভারি · ৭ দিনে রিটার্ন
              </span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={trustStripOn}
              disabled={savingKey === 'bar-trust'}
              data-testid="header-bar-toggle-showHeaderTrustStrip"
              onClick={handleToggleTrustStrip}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                trustStripOn ? 'bg-[#0F766E]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-2xs transition ${
                  trustStripOn ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* =====================================================================
          CARD 2: হেডার স্টাইল + PINNED LIVE PREVIEW (§4)
          ===================================================================== */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-extrabold text-slate-900">হেডার স্টাইল</h3>
            {(savedTickKey === 'style-classic' || savedTickKey === 'style-fimon') && (
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-xs font-bold">
                সংরক্ষিত ✓
              </span>
            )}
          </div>

          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setPreviewDevice('desktop')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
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
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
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

        {/* One-Tap Visual Style Thumbnails (স্টাইল ১ / স্টাইল ২) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            data-testid="header-style-card-classic"
            onClick={() => handleSelectHeaderStyle('classic')}
            className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer space-y-2.5 ${
              activeHeaderStyle === 'classic'
                ? 'border-[#0F766E] bg-[#FFF9EC]'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-900">স্টাইল ১</span>
              {activeHeaderStyle === 'classic' && (
                <span className="w-5 h-5 rounded-full bg-[#0F766E] text-white flex items-center justify-center">
                  <Check className="w-3 h-3" />
                </span>
              )}
            </div>
            {/* Visual Thumbnail for Style 1 */}
            <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="w-10 h-3 rounded bg-[#0F766E]/80" />
                <span className="flex-1 h-3 rounded bg-slate-100 border border-slate-200" />
                <div className="flex gap-1">
                  <span className="w-3 h-3 rounded-full bg-slate-200" />
                  <span className="w-3 h-3 rounded-full bg-[#F2A007]" />
                </div>
              </div>
              <div className="flex gap-1.5 pt-1 border-t border-slate-100">
                <span className="w-12 h-2 rounded bg-[#0F766E]" />
                <span className="w-8 h-2 rounded bg-slate-200" />
                <span className="w-8 h-2 rounded bg-slate-200" />
                <span className="w-8 h-2 rounded bg-slate-200" />
              </div>
            </div>
          </button>

          <button
            type="button"
            data-testid="header-style-card-fimon"
            onClick={() => handleSelectHeaderStyle('fimon')}
            className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer space-y-2.5 ${
              activeHeaderStyle === 'fimon'
                ? 'border-[#0F766E] bg-[#FFF9EC]'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-900">স্টাইল ২</span>
              {activeHeaderStyle === 'fimon' && (
                <span className="w-5 h-5 rounded-full bg-[#0F766E] text-white flex items-center justify-center">
                  <Check className="w-3 h-3" />
                </span>
              )}
            </div>
            {/* Visual Thumbnail for Style 2 */}
            <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2 py-1">
                <span className="w-10 h-3 rounded bg-[#0F766E]" />
                <div className="flex gap-1.5">
                  <span className="w-7 h-2 rounded bg-slate-300" />
                  <span className="w-7 h-2 rounded bg-slate-300" />
                  <span className="w-7 h-2 rounded bg-[#F2A007]" />
                </div>
                <div className="flex gap-1">
                  <span className="w-3 h-3 rounded-full bg-slate-200" />
                  <span className="w-3 h-3 rounded-full bg-[#0F766E]" />
                </div>
              </div>
            </div>
          </button>
        </div>

        {/* Pinned Live Preview above the Menu List */}
        <div
          className={`mx-auto rounded-xl border border-[#EDE7DD] bg-white overflow-hidden shadow-2xs transition-all ${
            previewDevice === 'mobile' ? 'max-w-[360px]' : 'w-full'
          }`}
        >
          {announcementOn && announcementEval.text && (
            <div
              className="px-3 py-1.5 text-[11px] font-semibold text-white text-center truncate"
              style={{ backgroundColor: announcementEval.backgroundColorHex }}
            >
              {announcementEval.text}
            </div>
          )}

          {previewDevice === 'desktop' ? (
            activeHeaderStyle === 'classic' ? (
              <div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-4 border-b border-[#EDE7DD]">
                  <div className="flex items-center gap-2 shrink-0">
                    {customLogoUrl ? (
                      <img src={customLogoUrl} alt={siteName} className="h-7 object-contain" />
                    ) : (
                      <span className="text-sm font-black text-[#0E6B5C]">{siteName}</span>
                    )}
                  </div>
                  <div className="flex-1 max-w-xs h-8 rounded-lg bg-[#FAF6F0] border border-[#EDE7DD] px-2.5 flex items-center gap-1.5 text-slate-400 text-xs">
                    <Search className="w-3.5 h-3.5" />
                    <span>পণ্য খুঁজুন...</span>
                  </div>
                  <div className="flex items-center gap-2.5 text-slate-700">
                    <Heart className="w-4 h-4" />
                    <ShoppingCart className="w-4 h-4 text-[#0E6B5C]" />
                    <User className="w-4 h-4" />
                  </div>
                </div>
                <div className="px-4 py-2 bg-[#FAF6F0]/60 flex items-center gap-4 overflow-x-auto text-xs font-bold text-slate-800">
                  {visiblePreviewItems.map((it) => {
                    const badge = resolveNavItemBadge(it);
                    const isHot = Boolean(it.isHot || badge === 'hot');
                    return (
                      <span
                        key={it.id}
                        className="inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>{it.banglaLabel || it.label}</span>
                        {isHot && (
                          <span className="px-1.5 py-0.2 rounded bg-red-600 text-white text-[9px] font-extrabold">
                            হট
                          </span>
                        )}
                        {!isHot && badge === 'new' && (
                          <span className="px-1.5 py-0.2 rounded bg-[#0F766E] text-white text-[9px] font-extrabold">
                            নতুন
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="px-4 py-3 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 shrink-0">
                  {customLogoUrl ? (
                    <img src={customLogoUrl} alt={siteName} className="h-7 object-contain" />
                  ) : (
                    <span className="text-sm font-black text-[#0E6B5C]">{siteName}</span>
                  )}
                </div>
                <div className="flex items-center gap-4 overflow-x-auto text-xs font-bold text-slate-800">
                  {visiblePreviewItems.map((it) => {
                    const badge = resolveNavItemBadge(it);
                    const isHot = Boolean(it.isHot || badge === 'hot');
                    return (
                      <span
                        key={it.id}
                        className="inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>{it.banglaLabel || it.label}</span>
                        {isHot && (
                          <span className="px-1.5 py-0.2 rounded bg-red-600 text-white text-[9px] font-extrabold">
                            হট
                          </span>
                        )}
                        {!isHot && badge === 'new' && (
                          <span className="px-1.5 py-0.2 rounded bg-[#0F766E] text-white text-[9px] font-extrabold">
                            নতুন
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2.5 text-slate-700 shrink-0">
                  <Search className="w-4 h-4" />
                  <Heart className="w-4 h-4" />
                  <ShoppingCart className="w-4 h-4 text-[#0E6B5C]" />
                </div>
              </div>
            )
          ) : (
            <div className="px-3.5 py-2.5 flex items-center justify-between">
              <Menu className="w-4 h-4 text-slate-700" />
              <span className="text-xs font-black text-[#0E6B5C]">{siteName}</span>
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-slate-700" />
                <ShoppingCart className="w-4 h-4 text-[#0E6B5C]" />
              </div>
            </div>
          )}

          {trustStripOn && (
            <div className="px-3 py-1.5 bg-[#FAF6F0] border-t border-[#EDE7DD] text-[10px] font-semibold text-[#5C5A57] flex items-center justify-between">
              <span>সারাদেশে ক্যাশ অন ডেলিভারি · ৭ দিনে সহজ রিটার্ন</span>
              <span className="text-[#0E6B5C] font-bold">১০০% অরিজিনাল</span>
            </div>
          )}
        </div>
      </div>

      {/* =====================================================================
          CARD 3: হেডার মেনু — Visual List, Drag Order, Single "হট" (§4)
          ===================================================================== */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-extrabold text-slate-900">হেডার মেনু</h3>
          <button
            type="button"
            data-testid="add-header-menu-btn"
            onClick={handleOpenAddMenuPopup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
            <span>মেনু যোগ করুন</span>
          </button>
        </div>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
          {navItems.map((item, idx) => {
            const isVisible = item.enabled !== false;
            const badge = resolveNavItemBadge(item);
            const isHot = Boolean(item.isHot || badge === 'hot');
            const shortDest = getShortDestinationLabel(item);

            return (
              <div
                key={item.id}
                data-testid={`nav-menu-row-${item.id}`}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null && dragIndex !== idx) {
                    handleMoveMenuItem(dragIndex, idx);
                  }
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                  dragIndex === idx ? 'bg-[#FFF9EC]' : 'hover:bg-slate-50/70'
                } ${!isVisible ? 'opacity-60' : ''}`}
              >
                {/* Left: Drag Handle + Label + Short Destination + Badge Chip */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-600 p-1">
                    <GripVertical className="w-4 h-4" />
                  </span>
                  <div className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveMenuItem(idx, idx - 1)}
                      className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === navItems.length - 1}
                      onClick={() => handleMoveMenuItem(idx, idx + 1)}
                      className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>

                  <span className="text-sm font-bold text-slate-900 truncate">
                    {item.banglaLabel || item.label}
                  </span>

                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-[11px] font-semibold text-slate-600 truncate max-w-[180px]">
                    {shortDest}
                  </span>

                  {isHot && (
                    <span
                      data-testid={`nav-badge-hot-${item.id}`}
                      className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[10px] font-extrabold"
                    >
                      হট
                    </span>
                  )}

                  {!isHot && badge === 'new' && (
                    <span
                      data-testid={`nav-badge-new-${item.id}`}
                      className="px-2 py-0.5 rounded-md bg-[#0F766E] text-white text-[10px] font-extrabold"
                    >
                      নতুন
                    </span>
                  )}

                  {savedTickKey === item.id && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                      সংরক্ষিত ✓
                    </span>
                  )}
                </div>

                {/* Right: Eye Toggle + Edit Icon + Delete Icon */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid={`nav-eye-toggle-${item.id}`}
                    onClick={() => handleToggleItemVisibility(item)}
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                      isVisible
                        ? 'border-slate-200 bg-white text-[#0F766E] hover:border-[#0F766E]'
                        : 'border-slate-200 bg-slate-100 text-slate-400'
                    }`}
                    aria-label={isVisible ? 'লুকান' : 'দেখান'}
                  >
                    {isVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  </button>

                  <button
                    type="button"
                    data-testid={`nav-edit-btn-${item.id}`}
                    onClick={() => handleOpenEditMenuPopup(item)}
                    className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:border-[#0F766E] text-slate-700 hover:text-[#0F766E] flex items-center justify-center transition-colors cursor-pointer"
                    aria-label="সম্পাদনা"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    data-testid={`nav-delete-btn-${item.id}`}
                    onClick={() => setItemToDelete(item)}
                    className="w-8 h-8 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-600 flex items-center justify-center transition-colors cursor-pointer"
                    aria-label="মুছুন"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* =====================================================================
          POPUP 1: Announcement Bar Editor (§8 Single Home in হেডার বার)
          ===================================================================== */}
      {isEditingAnnouncement && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">টপ ঘোষণা বার</h3>
              <button
                type="button"
                onClick={() => setIsEditingAnnouncement(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">লেখা</label>
                <input
                  type="text"
                  data-testid="announcement-bar-text-input"
                  value={annTextDraft}
                  onChange={(e) => setAnnTextDraft(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAnnStyleDraft('normal');
                    if (annColorDraft === '#B91C1C') setAnnColorDraft('#0E6B5C');
                  }}
                  className={`py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                    annStyleDraft === 'normal'
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  সাধারণ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAnnStyleDraft('urgent');
                    setAnnColorDraft('#B91C1C');
                  }}
                  className={`py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                    annStyleDraft === 'urgent'
                      ? 'bg-red-700 text-white border-red-700'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  জরুরি
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">রং</label>
                <div className="flex flex-wrap gap-2">
                  {ANNOUNCEMENT_COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => setAnnColorDraft(preset.hex)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                        annColorDraft.toLowerCase() === preset.hex.toLowerCase()
                          ? 'border-[#0F766E] bg-[#FFF9EC] text-slate-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-black/15"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span>{preset.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsEditingAnnouncement(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                data-testid="save-announcement-bar-btn"
                onClick={handleSaveAnnouncementEditor}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>সংরক্ষণ করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          POPUP 2: Menu Item Add / Edit Popup (§4 — Label, Destination Type, Destination Picker, Badge, Single "হট" Switch)
          ===================================================================== */}
      {editingModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            data-testid="header-menu-item-modal"
            className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingModalItem.isNew ? 'নতুন মেনু' : 'মেনু সম্পাদনা'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingModalItem(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              {/* Label */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">নাম</label>
                <input
                  type="text"
                  data-testid="menu-item-label-input"
                  value={editingModalItem.label}
                  onChange={(e) =>
                    setEditingModalItem((prev) =>
                      prev ? { ...prev, label: e.target.value } : null
                    )
                  }
                  placeholder="যেমন: নতুন কালেকশন"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-900"
                />
              </div>

              {/* Destination Type */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">গন্তব্যের ধরন</label>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                  {DESTINATION_TYPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        let defaultVal = '';
                        if (opt.value === 'page') defaultVal = 'shop';
                        else if (opt.value === 'category') defaultVal = categories[0]?.name || 'All';
                        else if (opt.value === 'product')
                          defaultVal = products[0] ? String(products[0].id) : '';
                        else if (opt.value === 'tag') defaultVal = 'new';
                        else defaultVal = '/';
                        setEditingModalItem((prev) =>
                          prev
                            ? { ...prev, destType: opt.value, destValue: defaultVal }
                            : null
                        );
                      }}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-bold cursor-pointer ${
                        editingModalItem.destType === opt.value
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      {opt.labelBn}
                    </button>
                  ))}
                </div>
              </div>

              {/* Destination Picker */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">গন্তব্য</label>
                {editingModalItem.destType === 'page' && (
                  <select
                    value={editingModalItem.destValue}
                    onChange={(e) =>
                      setEditingModalItem((prev) =>
                        prev ? { ...prev, destValue: e.target.value } : null
                      )
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  >
                    {BUILTIN_PAGE_OPTIONS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.labelBn}
                      </option>
                    ))}
                  </select>
                )}

                {editingModalItem.destType === 'category' && (
                  <select
                    value={editingModalItem.destValue}
                    onChange={(e) =>
                      setEditingModalItem((prev) =>
                        prev ? { ...prev, destValue: e.target.value } : null
                      )
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.name}>
                        {cat.banglaName || cat.name}
                      </option>
                    ))}
                  </select>
                )}

                {editingModalItem.destType === 'product' && (
                  <select
                    value={editingModalItem.destValue}
                    onChange={(e) =>
                      setEditingModalItem((prev) =>
                        prev ? { ...prev, destValue: e.target.value } : null
                      )
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  >
                    {products.slice(0, 40).map((prod) => (
                      <option key={prod.id} value={String(prod.id)}>
                        {prod.banglaName || prod.name}
                      </option>
                    ))}
                  </select>
                )}

                {editingModalItem.destType === 'tag' && (
                  <select
                    value={editingModalItem.destValue}
                    onChange={(e) =>
                      setEditingModalItem((prev) =>
                        prev ? { ...prev, destValue: e.target.value } : null
                      )
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  >
                    {availableTags.map((tg) => (
                      <option key={tg} value={tg}>
                        {tg}
                      </option>
                    ))}
                  </select>
                )}

                {editingModalItem.destType === 'custom' && (
                  <input
                    type="text"
                    value={editingModalItem.destValue}
                    onChange={(e) =>
                      setEditingModalItem((prev) =>
                        prev ? { ...prev, destValue: e.target.value } : null
                      )
                    }
                    placeholder="https://... বা /shop"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                )}
              </div>

              {/* Badge & Single "হট" Switch (no explanatory note printed) */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ব্যাজ</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingModalItem((prev) =>
                          prev ? { ...prev, badge: 'none', isHot: false } : null
                        )
                      }
                      className={`h-9 rounded-xl border text-xs font-bold cursor-pointer ${
                        !editingModalItem.isHot && editingModalItem.badge === 'none'
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      নেই
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingModalItem((prev) =>
                          prev ? { ...prev, badge: 'new', isHot: false } : null
                        )
                      }
                      className={`h-9 rounded-xl border text-xs font-bold cursor-pointer ${
                        !editingModalItem.isHot && editingModalItem.badge === 'new'
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      নতুন
                    </button>
                  </div>
                </div>

                <div className="flex flex-col justify-between">
                  <label className="block text-xs font-bold text-slate-700 mb-1">হট</label>
                  <div className="h-9 px-3 rounded-xl border border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-extrabold text-red-600">হট</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={editingModalItem.isHot}
                      data-testid="menu-item-hot-switch"
                      onClick={() =>
                        setEditingModalItem((prev) => {
                          if (!prev) return null;
                          const nextHot = !prev.isHot;
                          return {
                            ...prev,
                            isHot: nextHot,
                            badge: nextHot ? 'hot' : prev.badge === 'hot' ? 'none' : prev.badge,
                          };
                        })
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                        editingModalItem.isHot ? 'bg-red-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white transition ${
                          editingModalItem.isHot ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingModalItem(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                data-testid="save-menu-item-modal-btn"
                onClick={handleSaveMenuPopup}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>সংরক্ষণ করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Menu Item Confirmation */}
      {itemToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900">
              "{itemToDelete.banglaLabel || itemToDelete.label}" মুছবেন?
            </h3>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setItemToDelete(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteItem}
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
