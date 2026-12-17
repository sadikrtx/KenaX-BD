import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Copy,
  Crosshair,
  Edit3,
  ExternalLink,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Link2,
  Monitor,
  Plus,
  Save,
  Smartphone,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CategoryItem,
  Product,
  PromoCardDestinationType,
  PromoGridLayoutType,
  PromoGridSettings,
} from '../../types';
import {
  resolveOriginalImageMedia,
  saveOriginalImageMedia,
  saveSettingsToDB,
} from '../../lib/firebase';
import { isProductPublished } from '../../utils/storefrontHelpers';
import { BrandColorInput } from './BrandColorInput';
import {
  PROMO_GRID_LAYOUT_OPTIONS,
  buildButtonLinkFromDestination,
  checkPromoCardImageAspectRatio,
  checkPromoDiscountHonesty,
  checkPromoEmptyCategoryWarning,
  compressPromoCardImageFile,
  evaluatePromoCardStatus,
  formatPromoBytesAsKbBn,
  getPromoGridCounts,
  getPromoSlotRecommendedSize,
  normalizePromoCard,
  normalizePromoGridSettings,
  resolvePromoDestinationName,
  toBanglaDigitsPromo,
  type NormalizedPromoCard,
} from '../../utils/promoGridEngine';
import { PromoGridView } from '../PromoGridView';

interface AdminPromoGridManagerProps {
  promoGridSettings?: PromoGridSettings;
  categories?: CategoryItem[];
  products?: Product[];
  onSavePromoGrid: (updated: PromoGridSettings) => Promise<void> | void;
}

function formatSavedTimeBn(date: Date): string {
  const h = date.getHours();
  const m = String(date.getMinutes()).padStart(2, '0');
  const period = h >= 12 ? 'অপরাহ্ণ' : 'পূর্বাহ্ণ';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${toBanglaDigitsPromo(h12)}:${toBanglaDigitsPromo(m)} ${period}`;
}

function toDatetimeLocalValue(iso?: string): string {
  if (!iso || !iso.trim()) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso.trim())) {
    return iso.trim().slice(0, 16);
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

/**
 * Small helper thumbnail that resolves media:// URIs cleanly or falls back to Deep Teal placeholder.
 */
const CardRowThumb: React.FC<{ src?: string; alt: string }> = ({ src, alt }) => {
  const [resolved, setResolved] = useState<string>(src || '');
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    let mounted = true;
    setBroken(false);
    const raw = (src || '').trim();
    if (!raw) {
      setResolved('');
      return;
    }
    if (raw.startsWith('media://')) {
      resolveOriginalImageMedia(raw)
        .then((url) => {
          if (mounted) setResolved(url || '');
        })
        .catch(() => {
          if (mounted) setResolved('');
        });
    } else {
      setResolved(raw);
    }
    return () => {
      mounted = false;
    };
  }, [src]);

  if (!resolved || broken) {
    return (
      <div className="w-14 h-11 rounded-lg bg-[#0E6B5C] border border-slate-200 flex items-center justify-center shrink-0">
        <Tag className="w-4 h-4 text-[#F2A007]" />
      </div>
    );
  }

  return (
    <img
      src={resolved}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className="w-14 h-11 rounded-lg object-cover border border-slate-200 bg-slate-100 shrink-0"
    />
  );
};

export const AdminPromoGridManager: React.FC<AdminPromoGridManagerProps> = ({
  promoGridSettings,
  categories = [],
  products = [],
  onSavePromoGrid,
}) => {
  const [draft, setDraft] = useState(() => normalizePromoGridSettings(promoGridSettings));
  const lastSyncedRef = useRef<string>(
    JSON.stringify(normalizePromoGridSettings(promoGridSettings))
  );
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveErrorBn, setSaveErrorBn] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [lastSavedLabelBn, setLastSavedLabelBn] = useState<string | null>(() => {
    if (promoGridSettings?.updatedAt) {
      const d = new Date(promoGridSettings.updatedAt);
      if (!Number.isNaN(d.getTime())) return formatSavedTimeBn(d);
    }
    return null;
  });

  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [deleteCandidateId, setDeleteCandidateId] = useState<string | null>(null);

  // Drag reorder state (desktop HTML5 + touch pointer)
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const cardRowRefs = useRef<Array<HTMLDivElement | null>>([]);

  // Per-card upload / aspect feedback
  const [uploadingField, setUploadingField] = useState<'desktop' | 'mobile' | null>(null);
  const [compressionNotes, setCompressionNotes] = useState<
    Record<string, { desktop?: string; mobile?: string }>
  >({});
  const [ratioWarnings, setRatioWarnings] = useState<
    Record<string, { desktop?: string | null; mobile?: string | null }>
  >({});

  // Media picker modal
  const [mediaPickerTarget, setMediaPickerTarget] = useState<'desktop' | 'mobile' | null>(null);
  const [mediaSearch, setMediaSearch] = useState('');

  // Focal picker resolved image
  const [resolvedFocalImg, setResolvedFocalImg] = useState<string>('');

  // Sync from Firestore updates ONLY when there are no unsaved local edits
  useEffect(() => {
    const incoming = normalizePromoGridSettings(promoGridSettings);
    const serialized = JSON.stringify(incoming);
    if (!hasUnsavedChanges && serialized !== lastSyncedRef.current) {
      setDraft(incoming);
      lastSyncedRef.current = serialized;
      if (incoming.updatedAt) {
        const d = new Date(incoming.updatedAt);
        if (!Number.isNaN(d.getTime())) setLastSavedLabelBn(formatSavedTimeBn(d));
      }
      setSelectedCardId((prev) =>
        prev && incoming.banners.some((b) => b.id === prev) ? prev : null
      );
    }
  }, [promoGridSettings, hasUnsavedChanges]);

  // Live clock for schedule status chips
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  // Escape key closes nested picker/delete modal first, then closes card editor
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (mediaPickerTarget) {
        setMediaPickerTarget(null);
      } else if (deleteCandidateId) {
        setDeleteCandidateId(null);
      } else if (selectedCardId) {
        setSelectedCardId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mediaPickerTarget, deleteCandidateId, selectedCardId]);

  const cards = draft.banners;
  const selectedIndex = useMemo(() => {
    if (!selectedCardId || !cards.length) return -1;
    return cards.findIndex((c) => c.id === selectedCardId);
  }, [cards, selectedCardId]);

  const selectedCard: NormalizedPromoCard | null =
    selectedIndex >= 0 ? cards[selectedIndex] : null;

  // Clear selection only if the currently open card was removed
  useEffect(() => {
    if (selectedCardId && selectedIndex < 0) {
      setSelectedCardId(null);
    }
  }, [selectedCardId, selectedIndex]);

  // Resolve media:// for the focal point tap image
  useEffect(() => {
    let active = true;
    const raw = (selectedCard?.backgroundImage || '').trim();
    if (!raw) {
      setResolvedFocalImg('');
      return;
    }
    if (raw.startsWith('media://')) {
      resolveOriginalImageMedia(raw)
        .then((url) => {
          if (active) setResolvedFocalImg(url || '');
        })
        .catch(() => {
          if (active) setResolvedFocalImg('');
        });
    } else {
      setResolvedFocalImg(raw);
    }
    return () => {
      active = false;
    };
  }, [selectedCard?.backgroundImage]);

  const publishedProducts = useMemo(
    () => products.filter((p) => isProductPublished(p)),
    [products]
  );

  // Store media candidates from real products
  const storeMediaItems = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ url: string; label: string }> = [];
    for (const p of products) {
      const imgs = [p.image, ...(Array.isArray(p.images) ? p.images : [])].filter(
        (u): u is string => typeof u === 'string' && u.trim().length > 0
      );
      for (const url of imgs) {
        if (seen.has(url)) continue;
        seen.add(url);
        list.push({ url, label: p.name || p.category || 'পণ্য' });
      }
    }
    if (!mediaSearch.trim()) return list.slice(0, 48);
    const q = mediaSearch.trim().toLowerCase();
    return list.filter((i) => i.label.toLowerCase().includes(q)).slice(0, 48);
  }, [products, mediaSearch]);

  const counts = useMemo(() => getPromoGridCounts(cards, nowMs), [cards, nowMs]);

  const markDirty = () => {
    setHasUnsavedChanges(true);
    setJustSaved(false);
    setSaveErrorBn(null);
  };

  const updateGrid = (patch: Partial<typeof draft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    markDirty();
  };

  const updateCardAt = (index: number, patch: Partial<NormalizedPromoCard>) => {
    setDraft((prev) => {
      const nextBanners = [...prev.banners];
      const current = nextBanners[index];
      if (!current) return prev;
      const merged: NormalizedPromoCard = { ...current, ...patch };
      if ('discountLine' in patch) {
        merged.highlightText = patch.discountLine ?? '';
      }
      if ('destinationType' in patch || 'destinationValue' in patch) {
        merged.buttonLink = buildButtonLinkFromDestination(
          merged.destinationType,
          merged.destinationValue
        );
      }
      nextBanners[index] = merged;
      return { ...prev, banners: nextBanners };
    });
    markDirty();
  };

  const handleAddCard = () => {
    if (cards.length >= 6) return;
    const newId = `promo-card-${Date.now()}`;
    const freshCard = normalizePromoCard(
      {
        id: newId,
        title: '',
        subtitle: '',
        badge: '',
        discountLine: '',
        backgroundImage: '',
        mobileBackgroundImage: '',
        focalPoint: { x: 50, y: 50 },
        enabled: true,
        destinationType: 'shop',
        destinationValue: 'shop',
        destinationLabel: 'শপ',
        buttonLink: 'shop',
        scheduleStartAt: '',
        scheduleEndAt: '',
      },
      cards.length
    );
    updateGrid({ banners: [...cards, freshCard] });
    setSelectedCardId(newId);
  };

  const handleDuplicateCard = (index: number) => {
    if (cards.length >= 6 || !cards[index]) return;
    const src = cards[index];
    const copyId = `promo-card-${Date.now()}`;
    const copyCard: NormalizedPromoCard = {
      ...src,
      id: copyId,
    };
    const next = [...cards];
    next.splice(index + 1, 0, copyCard);
    updateGrid({ banners: next });
  };

  const handleConfirmDeleteCard = () => {
    if (!deleteCandidateId || cards.length <= 1) {
      setDeleteCandidateId(null);
      return;
    }
    const next = cards.filter((c) => c.id !== deleteCandidateId);
    updateGrid({ banners: next });
    if (selectedCardId === deleteCandidateId) {
      setSelectedCardId(null);
    }
    setDeleteCandidateId(null);
  };

  const reorderCards = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= cards.length ||
      toIdx >= cards.length
    ) {
      return;
    }
    const next = [...cards];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    updateGrid({ banners: next });
  };

  // Touch drag handler for 360px mobile reorder via drag handle
  const handleTouchMoveDrag = (e: React.TouchEvent) => {
    if (dragIndex === null) return;
    const touch = e.touches[0];
    if (!touch) return;
    for (let i = 0; i < cardRowRefs.current.length; i++) {
      const el = cardRowRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (touch.clientY >= rect.top && touch.clientY <= rect.bottom) {
        setDragOverIndex(i);
        break;
      }
    }
  };

  const handleTouchEndDrag = () => {
    if (dragIndex !== null && dragOverIndex !== null && dragIndex !== dragOverIndex) {
      reorderCards(dragIndex, dragOverIndex);
    }
    setDragIndex(null);
    setDragOverIndex(null);
  };

  // Image upload + auto compression (max 1200px desktop / 900px mobile)
  const handleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'desktop' | 'mobile'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedCard || selectedIndex < 0) return;

    if (!file.type.startsWith('image/')) {
      setSaveErrorBn('শুধুমাত্র ছবির ফাইল (JPG, PNG, WebP) আপলোড করুন।');
      return;
    }

    setUploadingField(target);
    try {
      const result = await compressPromoCardImageFile(
        file,
        draft.layout,
        selectedIndex,
        target,
        target === 'desktop' ? 1200 : 900,
        0.82
      );

      let storedRef = result.dataUrl;
      try {
        const mediaId = `promo_grid_${selectedCard.id}_${target}_${Date.now()}`;
        const uri = await saveOriginalImageMedia(mediaId, result.dataUrl);
        if (uri) storedRef = uri;
      } catch {
        // Fallback to compressed dataUrl cleanly
      }

      const summary = `${formatPromoBytesAsKbBn(result.originalBytes)} → ${formatPromoBytesAsKbBn(
        result.compressedBytes
      )} (${toBanglaDigitsPromo(result.width)}×${toBanglaDigitsPromo(result.height)})`;

      if (target === 'desktop') {
        updateCardAt(selectedIndex, { backgroundImage: storedRef });
        setCompressionNotes((prev) => ({
          ...prev,
          [selectedCard.id]: { ...prev[selectedCard.id], desktop: summary },
        }));
        setRatioWarnings((prev) => ({
          ...prev,
          [selectedCard.id]: { ...prev[selectedCard.id], desktop: result.ratioWarningBn },
        }));
      } else {
        updateCardAt(selectedIndex, { mobileBackgroundImage: storedRef });
        setCompressionNotes((prev) => ({
          ...prev,
          [selectedCard.id]: { ...prev[selectedCard.id], mobile: summary },
        }));
        setRatioWarnings((prev) => ({
          ...prev,
          [selectedCard.id]: { ...prev[selectedCard.id], mobile: result.ratioWarningBn },
        }));
      }
    } catch {
      setSaveErrorBn('ছবি অপ্টিমাইজ করতে সমস্যা হয়েছে — আবার চেষ্টা করুন।');
    } finally {
      setUploadingField(null);
    }
  };

  const probeUrlAspect = (
    url: string,
    cardId: string,
    cardIdx: number,
    target: 'desktop' | 'mobile'
  ) => {
    if (!url.trim() || url.startsWith('media://') || typeof window === 'undefined') {
      setRatioWarnings((prev) => ({
        ...prev,
        [cardId]: { ...prev[cardId], [target]: null },
      }));
      return;
    }
    const img = new window.Image();
    img.onload = () => {
      const check = checkPromoCardImageAspectRatio(
        img.naturalWidth,
        img.naturalHeight,
        draft.layout,
        cardIdx,
        target
      );
      setRatioWarnings((prev) => ({
        ...prev,
        [cardId]: { ...prev[cardId], [target]: check.warningBn },
      }));
    };
    img.src = url;
  };

  const handleFocalTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (selectedIndex < 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
    const y = Math.max(0, Math.min(100, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
    updateCardAt(selectedIndex, { focalPoint: { x, y } });
  };

  const handleDestinationTypeChange = (nextType: PromoCardDestinationType) => {
    if (selectedIndex < 0) return;
    if (nextType === 'home') {
      updateCardAt(selectedIndex, {
        destinationType: 'home',
        destinationValue: 'home',
        destinationLabel: 'হোম',
      });
    } else if (nextType === 'shop') {
      updateCardAt(selectedIndex, {
        destinationType: 'shop',
        destinationValue: 'shop',
        destinationLabel: 'শপ',
      });
    } else if (nextType === 'none') {
      updateCardAt(selectedIndex, {
        destinationType: 'none',
        destinationValue: '',
        destinationLabel: '',
      });
    } else if (nextType === 'category') {
      const firstCat = categories[0]?.name || '';
      updateCardAt(selectedIndex, {
        destinationType: 'category',
        destinationValue: firstCat,
        destinationLabel: firstCat,
      });
    } else if (nextType === 'product') {
      const firstProd = publishedProducts[0];
      updateCardAt(selectedIndex, {
        destinationType: 'product',
        destinationValue: firstProd?.id || '',
        destinationLabel: firstProd?.name || '',
      });
    } else {
      updateCardAt(selectedIndex, {
        destinationType: 'custom',
        destinationValue: '',
        destinationLabel: '',
      });
    }
  };

  // Validate schedule order across all cards before saving
  const scheduleOrderWarningBn = useMemo(() => {
    if (!selectedCard?.scheduleStartAt || !selectedCard?.scheduleEndAt) return null;
    const s = new Date(selectedCard.scheduleStartAt).getTime();
    const e = new Date(selectedCard.scheduleEndAt).getTime();
    if (Number.isFinite(s) && Number.isFinite(e) && e <= s) {
      return 'শেষের সময় শুরুর সময়ের পরে হতে হবে';
    }
    return null;
  }, [selectedCard?.scheduleStartAt, selectedCard?.scheduleEndAt]);

  const handleSave = async () => {
    for (const c of cards) {
      if (c.scheduleStartAt && c.scheduleEndAt) {
        const s = new Date(c.scheduleStartAt).getTime();
        const e = new Date(c.scheduleEndAt).getTime();
        if (Number.isFinite(s) && Number.isFinite(e) && e <= s) {
          setSelectedCardId(c.id);
          setSaveErrorBn('শেষের সময় শুরুর সময়ের পরে হতে হবে।');
          return;
        }
      }
    }

    setIsSaving(true);
    setSaveErrorBn(null);

    const payload: PromoGridSettings = {
      ...draft,
      banners: cards.map((c) => ({
        ...c,
        highlightText: c.discountLine,
        discountLine: c.discountLine,
        buttonLink: buildButtonLinkFromDestination(c.destinationType, c.destinationValue),
      })),
      updatedAt: new Date().toISOString(),
    };

    try {
      await saveSettingsToDB({ promoGrid: payload });
      await Promise.resolve(onSavePromoGrid(payload));
      lastSyncedRef.current = JSON.stringify(normalizePromoGridSettings(payload));
      setHasUnsavedChanges(false);
      setJustSaved(true);
      setLastSavedLabelBn(formatSavedTimeBn(new Date()));
      setSelectedCardId(null);
    } catch (err) {
      console.error('[PromoGrid Save Error]:', err);
      setSaveErrorBn(
        'সেভ করা যায়নি — ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন। আপনার লেখা নিরাপদ আছে।'
      );
    } finally {
      setIsSaving(false);
    }
  };

  // Active card evaluations
  const selectedSlotRec = useMemo(
    () => getPromoSlotRecommendedSize(draft.layout, Math.max(0, selectedIndex), 'desktop'),
    [draft.layout, selectedIndex]
  );

  const discountHonesty = useMemo(() => {
    if (!selectedCard) return null;
    return checkPromoDiscountHonesty(
      selectedCard.discountLine,
      selectedCard.destinationType,
      selectedCard.destinationValue,
      publishedProducts
    );
  }, [selectedCard, publishedProducts]);

  const emptyCategoryWarning = useMemo(() => {
    if (!selectedCard) return null;
    return checkPromoEmptyCategoryWarning(
      selectedCard.destinationType,
      selectedCard.destinationValue,
      publishedProducts
    );
  }, [selectedCard, publishedProducts]);

  const statusChipStyles: Record<'active' | 'scheduled' | 'expired' | 'off', string> = {
    active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    scheduled: 'bg-amber-50 text-amber-800 border-amber-200',
    expired: 'bg-rose-50 text-rose-800 border-rose-200',
    off: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  const deleteCandidateCard = cards.find((c) => c.id === deleteCandidateId) || null;

  return (
    <div id="admin-promo-grid-manager" className="space-y-4">
      {/* TOP STATE & SINGLE SAVE BAR (Plain count line replaces deleted donut & bar charts) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Master চালু / বন্ধ Switch */}
          <button
            type="button"
            role="switch"
            aria-checked={draft.enabled}
            data-testid="promo-grid-master-switch"
            onClick={() => updateGrid({ enabled: !draft.enabled })}
            className="inline-flex items-center gap-2.5 min-h-[44px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <span
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                draft.enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  draft.enabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </span>
            <span className="text-xs font-bold text-slate-900">
              {draft.enabled ? 'চালু' : 'বন্ধ'}
            </span>
          </button>

          {/* Plain Count Line (replaces deleted charts) */}
          <span
            data-testid="promo-grid-count-line"
            className="inline-flex items-center px-3 py-1.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40 text-xs font-bold text-slate-900"
          >
            {counts.summaryBn}
          </span>

          {/* Save Status */}
          <span
            data-testid="promo-grid-save-state"
            className={`text-xs font-semibold ${
              hasUnsavedChanges ? 'text-amber-700' : 'text-slate-500'
            }`}
          >
            {hasUnsavedChanges
              ? 'অসেভ করা পরিবর্তন আছে'
              : lastSavedLabelBn
              ? `সেভ হয়েছে · ${lastSavedLabelBn}`
              : 'সেভ করা আছে'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {justSaved && !hasUnsavedChanges && (
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="promo-grid-view-storefront"
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-[#0F766E] bg-[#FFF9EC] text-[#0F766E] hover:bg-teal-50 text-xs font-bold transition-colors whitespace-nowrap"
            >
              <span>স্টোরফ্রন্টে দেখুন</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          <button
            type="button"
            data-testid="promo-grid-save-button"
            disabled={isSaving}
            onClick={handleSave}
            className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
              hasUnsavedChanges
                ? 'bg-[#0F766E] hover:bg-[#0B5D56] text-white shadow-xs'
                : 'bg-slate-900 hover:bg-slate-800 text-white'
            }`}
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
          </button>
        </div>
      </div>

      {/* Honest Error Feedback */}
      {saveErrorBn && (
        <div
          role="alert"
          data-testid="promo-grid-save-error"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{saveErrorBn}</span>
        </div>
      )}

      {/* 3. LAYOUT CHOICE (one setting for the whole grid) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Layers className="w-4 h-4 text-[#0F766E]" />
          <span>ধরন</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {PROMO_GRID_LAYOUT_OPTIONS.map((opt) => {
            const active = draft.layout === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`promo-layout-${opt.id}`}
                onClick={() => updateGrid({ layout: opt.id as PromoGridLayoutType })}
                className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                }`}
              >
                {opt.labelBn}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. CARD LIST */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-bold text-slate-900">
            কার্ড তালিকা ({toBanglaDigitsPromo(cards.length)}/৬)
          </span>

          <button
            type="button"
            data-testid="promo-grid-add-card"
            disabled={cards.length >= 6}
            onClick={handleAddCard}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[#F2A007] hover:bg-[#D98F06] text-[#1B1B1B] text-xs font-bold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
            <span>নতুন কার্ড</span>
          </button>
        </div>

        {/* Gentle warning beyond 4 cards (never blocks) */}
        {cards.length > 4 && (
          <div
            data-testid="promo-grid-over-4-warning"
            className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
            <span>বেশি কার্ডে হোমপেজ লম্বা হয়ে যাবে</span>
          </div>
        )}

        <div className="space-y-2">
          {cards.map((card, idx) => {
            const st = evaluatePromoCardStatus(card, nowMs);
            const isSelected = selectedCard?.id === card.id;
            const destName = resolvePromoDestinationName(card, publishedProducts);
            const displayTitle = card.title.trim() || 'শুধু ছবি';

            return (
              <div
                key={card.id}
                ref={(el) => {
                  cardRowRefs.current[idx] = el;
                }}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverIndex(idx);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIndex !== null && dragIndex !== idx) {
                    reorderCards(dragIndex, idx);
                  }
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                data-testid={`promo-card-row-${card.id}`}
                className={`rounded-xl border p-3 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  dragOverIndex === idx && dragIndex !== idx
                    ? 'border-[#F2A007] bg-[#FFF9EC]'
                    : isSelected
                    ? 'border-[#0F766E] bg-teal-50/40'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                {/* Left: Drag Handle + Thumb + Headline + Destination + Status */}
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="ক্রম পরিবর্তন করুন"
                    onTouchStart={() => {
                      setDragIndex(idx);
                      setDragOverIndex(idx);
                    }}
                    onTouchMove={handleTouchMoveDrag}
                    onTouchEnd={handleTouchEndDrag}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-grab active:cursor-grabbing touch-none shrink-0"
                  >
                    <GripVertical className="w-4 h-4" />
                  </div>

                  <CardRowThumb src={card.backgroundImage} alt={displayTitle} />

                  <div className="min-w-0 flex-1 text-left">
                    <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                      {displayTitle}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="text-[11px] font-semibold text-slate-500 truncate max-w-[180px]">
                        {destName}
                      </span>
                      <span
                        data-testid={`promo-card-status-${card.id}`}
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${statusChipStyles[st.status]}`}
                      >
                        {st.labelBn}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right: Active Switch + Move Up/Down (mobile accessible) + Edit / Duplicate / Delete */}
                <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={card.enabled}
                    aria-label={card.enabled ? 'কার্ড বন্ধ করুন' : 'কার্ড চালু করুন'}
                    data-testid={`promo-card-toggle-${card.id}`}
                    onClick={() => updateCardAt(idx, { enabled: !card.enabled })}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer mr-1 ${
                      card.enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        card.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    aria-label="উপরে নিন"
                    disabled={idx === 0}
                    onClick={() => reorderCards(idx, idx - 1)}
                    className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="নিচে নিন"
                    disabled={idx === cards.length - 1}
                    onClick={() => reorderCards(idx, idx + 1)}
                    className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    data-testid={`promo-card-edit-${card.id}`}
                    onClick={() => setSelectedCardId(card.id)}
                    className={`inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                      isSelected
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                    }`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>সম্পাদনা</span>
                  </button>

                  <button
                    type="button"
                    aria-label="কপি করুন"
                    title="কপি"
                    disabled={cards.length >= 6}
                    onClick={() => handleDuplicateCard(idx)}
                    className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    aria-label="মুছুন"
                    title="মুছুন"
                    disabled={cards.length <= 1}
                    onClick={() => setDeleteCandidateId(card.id)}
                    className="w-9 h-9 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2 & 4. RESPONSIVE CARD EDITOR + LIVE PREVIEW — ONLY opens on explicit Edit / Add New click */}
      {selectedCard && selectedIndex >= 0 && (
        <div
          data-testid="promo-grid-editor-panel"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/60 backdrop-blur-xs md:p-5"
          onClick={() => setSelectedCardId(null)}
        >
          <div
            className="w-full md:max-w-6xl bg-[#F8FAFC] rounded-t-2xl md:rounded-2xl border border-slate-200 shadow-2xl h-[92vh] md:max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="px-2.5 py-1 rounded-lg bg-[#0F766E] text-white text-xs font-bold shrink-0">
                  #{toBanglaDigitsPromo(selectedIndex + 1)}
                </span>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {selectedCard.title.trim() || 'কার্ড সম্পাদনা'}
                </h3>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="promo-grid-editor-save"
                  disabled={isSaving}
                  onClick={handleSave}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
                </button>
                <button
                  type="button"
                  data-testid="promo-grid-editor-close"
                  onClick={() => setSelectedCardId(null)}
                  aria-label="বন্ধ করুন"
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              {saveErrorBn && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{saveErrorBn}</span>
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                {/* LEFT COLUMN: SELECTED CARD EDITOR */}
                <div className="xl:col-span-6 space-y-4">
                  {/* Image Card */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <ImageIcon className="w-4 h-4 text-[#0F766E]" />
                  <span>
                    কার্ড {toBanglaDigitsPromo(selectedIndex + 1)} · ছবি
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-slate-500">
                  {selectedSlotRec.labelBn}
                </span>
              </div>

              {/* Desktop Image */}
              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-700">ডেস্কটপের ছবি</label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingField === 'desktop' ? 'আপলোড হচ্ছে...' : 'আপলোড'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleImageUpload(e, 'desktop')}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setMediaSearch('');
                      setMediaPickerTarget('desktop');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>স্টোর থেকে বাছুন</span>
                  </button>

                  {selectedCard.backgroundImage && (
                    <button
                      type="button"
                      onClick={() => {
                        updateCardAt(selectedIndex, { backgroundImage: '' });
                        setRatioWarnings((prev) => ({
                          ...prev,
                          [selectedCard.id]: { ...prev[selectedCard.id], desktop: null },
                        }));
                      }}
                      className="inline-flex items-center gap-1 min-h-[44px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>মুছুন</span>
                    </button>
                  )}
                </div>

                <input
                  type="url"
                  value={selectedCard.backgroundImage}
                  onChange={(e) => {
                    updateCardAt(selectedIndex, { backgroundImage: e.target.value });
                    probeUrlAspect(e.target.value, selectedCard.id, selectedIndex, 'desktop');
                  }}
                  placeholder="https://... ছবির লিংক বসান"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />

                {compressionNotes[selectedCard.id]?.desktop && (
                  <p className="text-[11px] font-semibold text-emerald-700">
                    অপ্টিমাইজ হয়েছে: {compressionNotes[selectedCard.id]?.desktop}
                  </p>
                )}

                {ratioWarnings[selectedCard.id]?.desktop && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>{ratioWarnings[selectedCard.id]?.desktop}</span>
                  </div>
                )}
              </div>

              {/* Focal Point Tap Selector */}
              {selectedCard.backgroundImage && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                      <Crosshair className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>ছবির ফোকাস</span>
                    </label>
                    <span className="text-[11px] font-mono text-slate-500">
                      {toBanglaDigitsPromo(selectedCard.focalPoint.x)}% ·{' '}
                      {toBanglaDigitsPromo(selectedCard.focalPoint.y)}%
                    </span>
                  </div>
                  <div
                    data-testid="promo-card-focal-picker"
                    onClick={handleFocalTap}
                    className="relative w-full h-36 sm:h-40 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 cursor-crosshair select-none"
                  >
                    <img
                      src={resolvedFocalImg || selectedCard.backgroundImage}
                      alt="ফোকাস"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover pointer-events-none"
                    />
                    <div
                      className="absolute w-7 h-7 -ml-3.5 -mt-3.5 rounded-full border-2 border-white bg-[#F2A007]/90 shadow-md flex items-center justify-center pointer-events-none"
                      style={{
                        left: `${selectedCard.focalPoint.x}%`,
                        top: `${selectedCard.focalPoint.y}%`,
                      }}
                    >
                      <span className="w-2 h-2 rounded-full bg-slate-900" />
                    </div>
                  </div>
                </div>
              )}

              {/* Optional Mobile Portrait Image */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-700">
                  মোবাইলের ছবি (ঐচ্ছিক)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingField === 'mobile' ? 'আপলোড হচ্ছে...' : 'আপলোড'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleImageUpload(e, 'mobile')}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMediaSearch('');
                      setMediaPickerTarget('mobile');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>স্টোর থেকে বাছুন</span>
                  </button>
                  {selectedCard.mobileBackgroundImage && (
                    <button
                      type="button"
                      onClick={() => updateCardAt(selectedIndex, { mobileBackgroundImage: '' })}
                      className="inline-flex items-center gap-1 min-h-[44px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>মুছুন</span>
                    </button>
                  )}
                </div>

                <input
                  type="url"
                  value={selectedCard.mobileBackgroundImage}
                  onChange={(e) => {
                    updateCardAt(selectedIndex, { mobileBackgroundImage: e.target.value });
                    probeUrlAspect(e.target.value, selectedCard.id, selectedIndex, 'mobile');
                  }}
                  placeholder="ফাঁকা থাকলে ডেস্কটপের ছবি ও ফোকাস ব্যবহৃত হবে"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />

                {compressionNotes[selectedCard.id]?.mobile && (
                  <p className="text-[11px] font-semibold text-emerald-700">
                    অপ্টিমাইজ হয়েছে: {compressionNotes[selectedCard.id]?.mobile}
                  </p>
                )}

                {ratioWarnings[selectedCard.id]?.mobile && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>{ratioWarnings[selectedCard.id]?.mobile}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Text & Discount Line Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Tag className="w-4 h-4 text-[#0F766E]" />
                <span>লেখা ও ছাড়</span>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">শিরোনাম</label>
                  <input
                    type="text"
                    data-testid="promo-card-title-input"
                    value={selectedCard.title}
                    onChange={(e) => updateCardAt(selectedIndex, { title: e.target.value })}
                    placeholder="ফাঁকা থাকলে শুধু ছবি দেখাবে"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    এক লাইনের কথা (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    data-testid="promo-card-line-input"
                    value={selectedCard.subtitle}
                    onChange={(e) => updateCardAt(selectedIndex, { subtitle: e.target.value })}
                    placeholder="যেমন: সারাদেশে ক্যাশ অন ডেলিভারি"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ব্যাজ (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    data-testid="promo-card-badge-input"
                    value={selectedCard.badge}
                    onChange={(e) => updateCardAt(selectedIndex, { badge: e.target.value })}
                    placeholder="যেমন: নতুন / ঈদ অফার"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                {/* Discount Line + Real Max-Discount Honesty Check */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700">
                      ছাড়ের লেখা (ঐচ্ছিক)
                    </label>
                    {discountHonesty && discountHonesty.realMaxPercent > 0 && (
                      <button
                        type="button"
                        data-testid="promo-card-fill-real-discount"
                        onClick={() =>
                          updateCardAt(selectedIndex, {
                            discountLine: discountHonesty.suggestedLineBn,
                          })
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E] hover:underline cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          আসল সর্বোচ্চ ছাড় বসান ({toBanglaDigitsPromo(discountHonesty.realMaxPercent)}%)
                        </span>
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    data-testid="promo-card-discount-input"
                    value={selectedCard.discountLine}
                    onChange={(e) => updateCardAt(selectedIndex, { discountLine: e.target.value })}
                    placeholder="যেমন: ২০% পর্যন্ত ছাড়"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />

                  {discountHonesty?.exceedsRealMax && discountHonesty.warningBn && (
                    <div
                      data-testid="promo-card-discount-warning"
                      className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-800">
                        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                        <span>{discountHonesty.warningBn}</span>
                      </div>
                      {discountHonesty.realMaxPercent > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateCardAt(selectedIndex, {
                              discountLine: discountHonesty.suggestedLineBn,
                            })
                          }
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                        >
                          আসল সর্বোচ্চ ছাড় বসান
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Card Background & Text Colors */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                  <BrandColorInput
                    label="কার্ডের ব্যাকগ্রাউন্ড রং"
                    value={selectedCard.customBgColor || ''}
                    defaultValue="#0E6B5C"
                    onChange={(hex) => updateCardAt(selectedIndex, { customBgColor: hex })}
                    testId="promo-card-custom-bg-color"
                  />
                  <BrandColorInput
                    label="লেখার রং"
                    value={selectedCard.customTextColor || ''}
                    defaultValue="#FFFFFF"
                    onChange={(hex) => updateCardAt(selectedIndex, { customTextColor: hex })}
                    testId="promo-card-custom-text-color"
                  />
                </div>
              </div>
            </div>

            {/* Destination Picker Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Link2 className="w-4 h-4 text-[#0F766E]" />
                  <span>ক্লিক গন্তব্য</span>
                </div>
                <span
                  data-testid="promo-card-destination-name"
                  className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/45 text-[11px] font-bold text-slate-800 max-w-[220px] truncate"
                >
                  {resolvePromoDestinationName(selectedCard, publishedProducts)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(
                  [
                    { id: 'home', label: 'হোম' },
                    { id: 'shop', label: 'শপ' },
                    { id: 'category', label: 'ক্যাটাগরি' },
                    { id: 'product', label: 'পণ্য' },
                    { id: 'custom', label: 'কাস্টম লিংক' },
                    { id: 'none', label: 'কোনোটিই নয়' },
                  ] as Array<{ id: PromoCardDestinationType; label: string }>
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    data-testid={`promo-dest-${d.id}`}
                    onClick={() => handleDestinationTypeChange(d.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                      selectedCard.destinationType === d.id
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              {selectedCard.destinationType === 'category' && (
                <div className="space-y-2">
                  <select
                    data-testid="promo-card-category-select"
                    value={selectedCard.destinationValue}
                    onChange={(e) =>
                      updateCardAt(selectedIndex, {
                        destinationValue: e.target.value,
                        destinationLabel: e.target.value,
                      })
                    }
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  >
                    <option value="">ক্যাটাগরি বেছে নিন</option>
                    {categories.map((cat) => {
                      const count = publishedProducts.filter(
                        (p) =>
                          String(p.category || '').trim().toLowerCase() ===
                          String(cat.name || '').trim().toLowerCase()
                      ).length;
                      return (
                        <option key={cat.id} value={cat.name}>
                          {cat.name} ({toBanglaDigitsPromo(count)} টি পণ্য)
                        </option>
                      );
                    })}
                    {selectedCard.destinationValue &&
                      !categories.some(
                        (c) =>
                          c.name.trim().toLowerCase() ===
                          selectedCard.destinationValue.trim().toLowerCase()
                      ) && (
                        <option value={selectedCard.destinationValue}>
                          {selectedCard.destinationValue} (০ টি পণ্য)
                        </option>
                      )}
                  </select>

                  {emptyCategoryWarning?.isEmptyCategory && emptyCategoryWarning.warningBn && (
                    <div
                      data-testid="promo-card-empty-category-warning"
                      className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                      <span>{emptyCategoryWarning.warningBn}</span>
                    </div>
                  )}
                </div>
              )}

              {selectedCard.destinationType === 'product' && (
                <select
                  data-testid="promo-card-product-select"
                  value={selectedCard.destinationValue}
                  onChange={(e) => {
                    const p = publishedProducts.find((item) => item.id === e.target.value);
                    updateCardAt(selectedIndex, {
                      destinationValue: e.target.value,
                      destinationLabel: p?.name || '',
                    });
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                >
                  <option value="">পণ্য বেছে নিন</option>
                  {publishedProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — ৳{toBanglaDigitsPromo(p.price)}
                    </option>
                  ))}
                </select>
              )}

              {selectedCard.destinationType === 'custom' && (
                <input
                  type="text"
                  data-testid="promo-card-custom-link-input"
                  value={selectedCard.destinationValue}
                  onChange={(e) =>
                    updateCardAt(selectedIndex, {
                      destinationValue: e.target.value,
                      destinationLabel: e.target.value,
                    })
                  }
                  placeholder="https://... বা /shop"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              )}
            </div>

            {/* Schedule Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5 shadow-2xs">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Clock className="w-4 h-4 text-[#0F766E]" />
                <span>কখন চলবে (ঐচ্ছিক)</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    শুরুর সময়
                  </label>
                  <input
                    type="datetime-local"
                    data-testid="promo-card-schedule-start"
                    value={toDatetimeLocalValue(selectedCard.scheduleStartAt)}
                    onChange={(e) => updateCardAt(selectedIndex, { scheduleStartAt: e.target.value })}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    শেষ সময়
                  </label>
                  <input
                    type="datetime-local"
                    data-testid="promo-card-schedule-end"
                    value={toDatetimeLocalValue(selectedCard.scheduleEndAt)}
                    onChange={(e) => updateCardAt(selectedIndex, { scheduleEndAt: e.target.value })}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>

              {scheduleOrderWarningBn && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{scheduleOrderWarningBn}</span>
                </div>
              )}
            </div>
          </div>

                {/* RIGHT COLUMN: PIXEL-FAITHFUL LIVE PREVIEW */}
                <div className="xl:col-span-6 xl:sticky xl:top-0 space-y-3">
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">লাইভ প্রিভিউ</span>
                      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
                        <button
                          type="button"
                          data-testid="promo-preview-toggle-desktop"
                          onClick={() => setPreviewDevice('desktop')}
                          className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                            previewDevice === 'desktop'
                              ? 'bg-[#0F766E] text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Monitor className="w-3.5 h-3.5" />
                          <span>ডেস্কটপ</span>
                        </button>
                        <button
                          type="button"
                          data-testid="promo-preview-toggle-mobile"
                          onClick={() => setPreviewDevice('mobile')}
                          className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                            previewDevice === 'mobile'
                              ? 'bg-[#0F766E] text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Smartphone className="w-3.5 h-3.5" />
                          <span>মোবাইল</span>
                        </button>
                      </div>
                    </div>

                    <div
                      className={`rounded-xl bg-[#FAF6F0] border border-[#EDE7DD] p-3 ${
                        previewDevice === 'mobile' ? 'max-w-[360px] mx-auto' : 'w-full'
                      }`}
                    >
                      <PromoGridView
                        settings={draft}
                        viewportMode={previewDevice}
                        isPreview={true}
                        selectedCardId={selectedCard.id}
                        onSelectCardInPreview={(id) => setSelectedCardId(id)}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal (clean Bangla modal — never window.confirm) */}
      {deleteCandidateCard && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setDeleteCandidateId(null)}
        >
          <div
            data-testid="promo-grid-delete-dialog"
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-sm p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <h4 className="text-sm font-bold text-slate-900">
                "{deleteCandidateCard.title.trim() || 'শুধু ছবি'}" কার্ডটি মুছবেন?
              </h4>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteCandidateId(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                data-testid="promo-grid-confirm-delete"
                onClick={handleConfirmDeleteCard}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                হ্যাঁ, মুছুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Store Media Picker Modal */}
      {mediaPickerTarget && selectedCard && selectedIndex >= 0 && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setMediaPickerTarget(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900">স্টোর থেকে ছবি বাছুন</span>
              <button
                type="button"
                onClick={() => setMediaPickerTarget(null)}
                className="w-9 h-9 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100">
              <input
                type="text"
                value={mediaSearch}
                onChange={(e) => setMediaSearch(e.target.value)}
                placeholder="পণ্যের নাম দিয়ে খুঁজুন..."
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="p-4 overflow-y-auto grid grid-cols-2 sm:grid-cols-4 gap-3">
              {storeMediaItems.length === 0 ? (
                <div className="col-span-full py-10 text-center text-xs font-semibold text-slate-500">
                  কোনো ছবি পাওয়া যায়নি
                </div>
              ) : (
                storeMediaItems.map((item, idx) => {
                  const activeUrl =
                    mediaPickerTarget === 'desktop'
                      ? selectedCard.backgroundImage
                      : selectedCard.mobileBackgroundImage;
                  const isSelected = activeUrl === item.url;
                  return (
                    <button
                      key={`${item.url}-${idx}`}
                      type="button"
                      onClick={() => {
                        if (mediaPickerTarget === 'desktop') {
                          updateCardAt(selectedIndex, { backgroundImage: item.url });
                          probeUrlAspect(item.url, selectedCard.id, selectedIndex, 'desktop');
                        } else {
                          updateCardAt(selectedIndex, { mobileBackgroundImage: item.url });
                          probeUrlAspect(item.url, selectedCard.id, selectedIndex, 'mobile');
                        }
                        setMediaPickerTarget(null);
                      }}
                      className={`group relative rounded-xl overflow-hidden border text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#0F766E] ring-2 ring-[#0F766E]'
                          : 'border-slate-200 hover:border-[#0F766E]'
                      }`}
                    >
                      <div className="aspect-square bg-slate-100 overflow-hidden">
                        <img
                          src={item.url}
                          alt={item.label}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-1.5 text-[11px] font-semibold text-slate-700 truncate bg-white">
                        {item.label}
                      </div>
                      {isSelected && (
                        <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#0F766E] text-white flex items-center justify-center">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
