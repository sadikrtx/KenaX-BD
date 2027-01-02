import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiBrainConfig,
  ChatBotCustomerMemory,
  ChatBotRetentionConfig,
  Order,
  SiteSettings,
} from '../../../types';
import {
  fetchChatBotMemories,
  forgetCustomerMemoryApi,
  syncChatBotMemoryFromOrdersApi,
  updateCustomerMemoryNoteApi,
} from '../../../lib/chatBotApiClient';
import { getUnifiedDeliverySettings } from '../../../utils/deliveryZoneHelper';
import { canonicalizeBdPhone } from '../../../utils/phoneUtils';
import { mergeDuplicateCustomerMemories } from '../../../lib/chatBotUnifiedSync';
import { getEngineMeta } from '../../../lib/aiEngineRegistry';
import { readXadikHandshakeSnapshot } from '../../../lib/aiStatusSnapshot';
import { isPreviewEnvironment } from '../../../utils/envHelper';

interface ChatBotMemoryPanelProps {
  retention: ChatBotRetentionConfig;
  orders?: Order[];
  siteSettings?: SiteSettings;
  activeBrain?: AiBrainConfig | null;
  loadingOverview?: boolean;
  onNavigateToStoreSettings?: () => void;
  onRetentionUpdated?: (next: ChatBotRetentionConfig) => void;
}

type AccordionSectionKey = 'customer' | 'shop';

const BN_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const ENGINE_DISPLAY_NAME: Record<string, string> = {
  kenax_default: 'KenaX Built-in AI',
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  xai: 'xAI Grok',
  anthropic: 'Anthropic Claude',
  custom: 'Muse AI',
  xadik_ai: 'XADIK AI',
  off: 'OFF',
};

function toAsciiDigits(raw: string): string {
  return String(raw || '').replace(/[০-৯]/g, (c) => BN_DIGIT_MAP[c] || c);
}

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] || d);
}

function normalizePhone11(raw: string): string {
  const canon = canonicalizeBdPhone(raw);
  if (canon) return canon;
  const digits = toAsciiDigits(raw).replace(/\D/g, '');
  if (!digits) return '';
  let n = digits;
  if (digits.startsWith('8801') && digits.length >= 13) n = '0' + digits.slice(3, 13);
  else if (digits.startsWith('1') && digits.length === 10) n = '0' + digits;
  else if (digits.length > 11) n = digits.slice(-11);
  return /^01[3-9]\d{8}$/.test(n) ? n : digits;
}

export function maskPhoneForList(raw: string): string {
  const p = normalizePhone11(raw);
  if (p.length >= 5) {
    return `${p.slice(0, 3)}••••${p.slice(-2)}`;
  }
  return raw || '—';
}

function formatDateBn(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('bn-BD', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatAmountBn(amount: number): string {
  return toBnDigits(Math.round(amount).toLocaleString('en-US'));
}

interface CollapsiblePanelProps {
  open: boolean;
  panelId: string;
  labelledBy: string;
  children: React.ReactNode;
}

const CollapsiblePanel: React.FC<CollapsiblePanelProps> = ({
  open,
  panelId,
  labelledBy,
  children,
}) => (
  <div
    id={panelId}
    role="region"
    aria-labelledby={labelledBy}
    aria-hidden={!open}
    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
      open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
    }`}
  >
    <div className="overflow-hidden min-h-0">{open ? children : null}</div>
  </div>
);

export const ChatBotMemoryPanel: React.FC<ChatBotMemoryPanelProps> = ({
  orders = [],
  siteSettings,
  activeBrain,
  loadingOverview = false,
  onNavigateToStoreSettings,
}) => {
  const xadikSnapshot = useMemo(() => readXadikHandshakeSnapshot(), []);

  const [memories, setMemories] = useState<ChatBotCustomerMemory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState('');

  // Accordion: ALL closed by default, independent multi-open so both sections can stay open together
  const [openSections, setOpenSections] = useState<Record<AccordionSectionKey, boolean>>({
    customer: false,
    shop: false,
  });
  // In-place row expansion — independent multi-open so owner can compare two customers side by side
  const [expandedPhones, setExpandedPhones] = useState<Record<string, boolean>>({});
  const [revealedPhones, setRevealedPhones] = useState<Record<string, boolean>>({});
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const [openMenuPhone, setOpenMenuPhone] = useState<string | null>(null);
  const [openShopMenuLabel, setOpenShopMenuLabel] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const shopMenuContainerRef = useRef<HTMLDivElement | null>(null);

  // Edit modal state (notes field — exact editable field supported today)
  const [editingCustomer, setEditingCustomer] = useState<ChatBotCustomerMemory | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete confirmation modal state
  const [confirmDeleteCustomer, setConfirmDeleteCustomer] = useState<ChatBotCustomerMemory | null>(null);
  const [deletingPhone, setDeletingPhone] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Authoritative source state (no wrong-source flash)
  const initialXadikHint = useMemo(() => {
    if (activeBrain?.provider) return activeBrain.provider === 'xadik_ai';
    if (siteSettings?.aiBotActiveBrainId) {
      return getEngineMeta(siteSettings.aiBotActiveBrainId).isWidget;
    }
    if (typeof xadikSnapshot?.isActiveBrain === 'boolean') return xadikSnapshot.isActiveBrain;
    return false;
  }, [activeBrain?.provider, siteSettings?.aiBotActiveBrainId, xadikSnapshot?.isActiveBrain]);

  const [serverXadikActive, setServerXadikActive] = useState<boolean | null>(null);
  const [isStale, setIsStale] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const autoBackfillSigRef = useRef<string>('');
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const lastOpenerRef = useRef<HTMLElement | null>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const deleteCancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const xadikActive =
    typeof serverXadikActive === 'boolean'
      ? serverXadikActive
      : activeBrain?.provider
        ? activeBrain.provider === 'xadik_ai'
        : initialXadikHint;

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(
      () => {
        setNotice((cur) => (cur?.text === text ? null : cur));
      },
      type === 'ok' ? 2400 : 4200
    );
  }, []);

  const loadMemories = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const includeTest = isPreviewEnvironment();
      const res = await fetchChatBotMemories(includeTest);
      let loaded = Array.isArray(res.memories) ? res.memories : [];
      const resXadikActive =
        typeof res.xadikActive === 'boolean'
          ? res.xadikActive
          : activeBrain?.provider
            ? activeBrain.provider === 'xadik_ai'
            : initialXadikHint;

      setServerXadikActive(resXadikActive);
      setIsStale(Boolean(res.isStale));

      // When XADIK AI is active, XADIK merchant is the single source of truth — do not mix local order backfill
      const orderSig = `${orders.length}:${orders[0]?.id || ''}`;
      const needsOrderBackfill =
        !resXadikActive &&
        orders.length > 0 &&
        (!res.backfilledAt || loaded.length === 0) &&
        autoBackfillSigRef.current !== orderSig;

      if (needsOrderBackfill) {
        autoBackfillSigRef.current = orderSig;
        const synced = await syncChatBotMemoryFromOrdersApi(orders).catch(() => null);
        if (synced && Array.isArray(synced.memories)) {
          loaded = synced.memories;
          if (typeof synced.xadikActive === 'boolean') {
            setServerXadikActive(synced.xadikActive);
          }
        }
      }

      const mergedLoaded = mergeDuplicateCustomerMemories(loaded);
      setMemories(mergedLoaded);
    } catch (err: any) {
      setLoadError(err?.message || 'মেমরি লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [orders, activeBrain?.provider, initialXadikHint]);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories]);

  // Keep local source aligned immediately if owner switches engine elsewhere and returns
  useEffect(() => {
    if (activeBrain?.provider) {
      setServerXadikActive(activeBrain.provider === 'xadik_ai');
    }
  }, [activeBrain?.provider]);

  // Restore focus & handle Escape cleanly for modals
  useEffect(() => {
    if (editingCustomer) {
      window.setTimeout(() => editTextareaRef.current?.focus(), 40);
    } else if (confirmDeleteCustomer) {
      window.setTimeout(() => deleteCancelBtnRef.current?.focus(), 40);
    }
  }, [editingCustomer, confirmDeleteCustomer]);

  useEffect(() => {
    if (!editingCustomer && !confirmDeleteCustomer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingCustomer && !savingNote) {
          setEditingCustomer(null);
          setEditError(null);
          window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
        } else if (confirmDeleteCustomer && !deletingPhone) {
          setConfirmDeleteCustomer(null);
          setDeleteError(null);
          window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingCustomer, savingNote, confirmDeleteCustomer, deletingPhone]);

  // Close per-row ⋯ action menu on outside click or Escape
  useEffect(() => {
    if (!openMenuPhone && !openShopMenuLabel) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (openMenuPhone && menuContainerRef.current && !menuContainerRef.current.contains(target)) {
        setOpenMenuPhone(null);
      }
      if (
        openShopMenuLabel &&
        shopMenuContainerRef.current &&
        !shopMenuContainerRef.current.contains(target)
      ) {
        setOpenShopMenuLabel(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuPhone(null);
        setOpenShopMenuLabel(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuPhone, openShopMenuLabel]);

  const toggleSection = (key: AccordionSectionKey) => {
    setOpenSections((prev) => {
      const willOpen = !prev[key];
      if (willOpen && typeof window !== 'undefined' && window.innerWidth < 768) {
        window.setTimeout(() => {
          sectionRefs.current[key]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 140);
      }
      return { ...prev, [key]: willOpen };
    });
  };

  const toggleExpandRow = (phone: string) => {
    setExpandedPhones((prev) => ({ ...prev, [phone]: !prev[phone] }));
  };

  const toggleRevealPhone = (phone: string) => {
    setRevealedPhones((prev) => ({ ...prev, [phone]: !prev[phone] }));
  };

  const handleCopyPhone = (phone: string) => {
    if (!navigator?.clipboard) return;
    navigator.clipboard
      .writeText(phone)
      .then(() => {
        setCopiedPhone(phone);
        window.setTimeout(() => {
          setCopiedPhone((cur) => (cur === phone ? null : cur));
        }, 1800);
      })
      .catch(() => {});
  };

  // Search scope & matching preserved identically to previous panel
  const isSearching = search.trim().length > 0;
  const filteredMemories = useMemo(() => {
    const q = toAsciiDigits(search).trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    const qCanon = canonicalizeBdPhone(search);
    if (!q) return memories;
    return memories.filter((m) => {
      const phoneCanon = canonicalizeBdPhone(m.phone);
      const phoneAscii = phoneCanon || normalizePhone11(m.phone);
      const hay = [
        m.name,
        m.phone,
        phoneCanon,
        m.address,
        m.area,
        m.district,
        m.notes,
        ...(m.productsBought || []),
        ...(m.pastOrderIds || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return (
        hay.includes(q) ||
        (Boolean(qCanon) && phoneCanon === qCanon) ||
        (qDigits.length >= 2 && phoneAscii.includes(qDigits))
      );
    });
  }, [memories, search]);

  const liveDelivery = useMemo(() => getUnifiedDeliverySettings(siteSettings), [siteSettings]);

  const shopInfoRows = useMemo(
    () => [
      {
        label: 'ঢাকার ভিতরে ডেলিভারি',
        value: `৳${formatAmountBn(liveDelivery.insideDhakaFee)}`,
      },
      {
        label: 'ঢাকার বাইরে ডেলিভারি',
        value: `৳${formatAmountBn(liveDelivery.outsideDhakaFee)}`,
      },
      {
        label: 'ফ্রি ডেলিভারি শর্ত',
        value: liveDelivery.isFreeDeliveryEnabled
          ? `৳${formatAmountBn(liveDelivery.freeDeliveryThreshold)}+ অর্ডারে`
          : 'চালু নেই',
      },
      {
        label: 'পেমেন্ট ও রিটার্ন নীতি',
        value: 'COD চালু · ডেলিভারির সময় যাচাই ও রিটার্ন',
      },
    ],
    [liveDelivery]
  );

  const handleManualSync = async () => {
    if (syncing || xadikActive) return;
    setSyncing(true);
    try {
      const res = await syncChatBotMemoryFromOrdersApi(orders, { force: true });
      const mergedSynced = Array.isArray(res.memories)
        ? mergeDuplicateCustomerMemories(res.memories)
        : [];
      if (Array.isArray(res.memories)) {
        setMemories(mergedSynced);
      }
      if (typeof res.xadikActive === 'boolean') {
        setServerXadikActive(res.xadikActive);
      }
      const created = Number(res.newlyCreatedCount || 0);
      showToast(
        'ok',
        created > 0
          ? `নতুন ${toBnDigits(created)}টি মেমরি যুক্ত হয়েছে`
          : `মেমরি হালনাগাদ হয়েছে · ${toBnDigits(mergedSynced.length)}টি`
      );
    } catch (err: any) {
      showToast('err', err?.message || 'মেমরি হালনাগাদ করা যায়নি');
    } finally {
      setSyncing(false);
    }
  };

  const openEditModal = (cust: ChatBotCustomerMemory, triggerEl: HTMLElement | null) => {
    lastOpenerRef.current = triggerEl;
    setEditingCustomer(cust);
    setNoteDraft(cust.notes || '');
    setEditError(null);
  };

  const closeEditModal = () => {
    if (savingNote) return;
    setEditingCustomer(null);
    setEditError(null);
    window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer || savingNote) return;

    const trimmed = noteDraft.trim();
    const original = (editingCustomer.notes || '').trim();

    // No-change save writes back safely and closes cleanly
    setSavingNote(true);
    setEditError(null);
    try {
      const res = await updateCustomerMemoryNoteApi(editingCustomer.phone, {
        notes: trimmed,
      });
      if (res.memory) {
        setMemories((prev) =>
          prev.map((m) => (m.phone === res.memory!.phone ? res.memory! : m))
        );
      } else {
        setMemories((prev) =>
          prev.map((m) =>
            m.phone === editingCustomer.phone
              ? { ...m, notes: trimmed, updatedAt: new Date().toISOString() }
              : m
          )
        );
      }
      setEditingCustomer(null);
      window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
      showToast('ok', trimmed === original ? 'সংরক্ষিত' : 'সংরক্ষিত');
    } catch (err: any) {
      setEditError(err?.message || 'নোট সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setSavingNote(false);
    }
  };

  const openDeleteModal = (cust: ChatBotCustomerMemory, triggerEl: HTMLElement | null) => {
    lastOpenerRef.current = triggerEl;
    setConfirmDeleteCustomer(cust);
    setDeleteError(null);
  };

  const closeDeleteModal = () => {
    if (deletingPhone) return;
    setConfirmDeleteCustomer(null);
    setDeleteError(null);
    window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
  };

  const handleConfirmDelete = async () => {
    const target = confirmDeleteCustomer;
    if (!target || deletingPhone) return;
    setDeletingPhone(target.phone);
    setDeleteError(null);
    try {
      const ok = await forgetCustomerMemoryApi(target.phone);
      if (!ok) throw new Error('Delete failed');
      setMemories((prev) => prev.filter((m) => m.phone !== target.phone));
      setExpandedPhones((prev) => {
        if (!prev[target.phone]) return prev;
        const copy = { ...prev };
        delete copy[target.phone];
        return copy;
      });
      setConfirmDeleteCustomer(null);
      window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
      showToast('ok', 'স্মৃতি মুছে ফেলা হয়েছে');
    } catch {
      setDeleteError('মুছে ফেলা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setDeletingPhone(null);
    }
  };

  // Status line derivation (stable, zero wrong-status/wrong-source flash)
  const effectiveEngineProvider =
    activeBrain?.provider ||
    siteSettings?.aiBotActiveBrainId ||
    (xadikActive ? 'xadik_ai' : 'kenax_default');
  const engineMeta = getEngineMeta(effectiveEngineProvider);
  const engineName = ENGINE_DISPLAY_NAME[engineMeta.key] || activeBrain?.name || engineMeta.shortLabel;
  const isEngineOff =
    engineMeta.isOff ||
    (siteSettings?.aiBotEnabled === false && !activeBrain?.isActive);
  const isHydratingHeader = loadingOverview && !activeBrain && serverXadikActive === null;

  const isExternalConnected = xadikActive
    ? Boolean(
        activeBrain?.isConnected ??
          xadikSnapshot?.connected ??
          !isStale
      )
    : Boolean(activeBrain?.isConnected);

  const statusDotCls = isHydratingHeader
    ? 'bg-slate-300 dark:bg-slate-600'
    : isEngineOff
      ? 'bg-[#9CA3AF]'
      : xadikActive
        ? isStale || !isExternalConnected
          ? 'bg-[#F2A007]'
          : 'bg-emerald-500'
        : 'bg-emerald-500';

  const statusWord = isHydratingHeader
    ? 'লোড হচ্ছে'
    : isEngineOff
      ? 'বন্ধ'
      : xadikActive
        ? isStale
          ? 'সংযোগ নেই'
          : isExternalConnected
            ? 'সক্রিয় · সংযুক্ত'
            : 'সক্রিয়'
        : 'সক্রিয়';

  const cardCls =
    'rounded-[14px] bg-white dark:bg-[#111827] border border-[#E7E2D9] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-visible';

  const renderEntryRow = (cust: ChatBotCustomerMemory) => {
    const orderCount = cust.totalOrders || cust.orderCount || cust.pastOrderIds?.length || 0;
    const isExpanded = Boolean(expandedPhones[cust.phone]);
    const isPhoneRevealed = Boolean(revealedPhones[cust.phone]);
    const isCopied = copiedPhone === cust.phone;
    const addressLine =
      cust.address || [cust.area, cust.district].filter(Boolean).join(', ') || '';
    const previewText = cust.notes?.trim() || addressLine || 'ঠিকানা সংরক্ষিত নেই';
    const historyList =
      Array.isArray(cust.orderHistory) && cust.orderHistory.length > 0
        ? cust.orderHistory
        : (cust.pastOrderIds || []).map((oid) => ({
            orderId: oid,
            date: cust.lastOrderDate || cust.lastSeenAt,
            totalAmount: 0,
            items: [] as Array<{ name: string; quantity: number; price: number; variant?: string }>,
          }));
    const hasLongPreview = previewText.length > 100 || Boolean(cust.notes && addressLine) || historyList.length > 0 || (cust.productsBought && cust.productsBought.length > 0);

    return (
      <div
        key={cust.phone}
        className="px-4 py-3.5 transition-colors hover:bg-[#FAF8F4]/70 dark:hover:bg-slate-800/35"
      >
        <div className="flex items-start justify-between gap-3">
          {/* Entry main content (click toggles in-place expansion) */}
          <div className="min-w-0 flex-1 space-y-1">
            <button
              type="button"
              onClick={() => toggleExpandRow(cust.phone)}
              aria-expanded={isExpanded}
              className="w-full text-left cursor-pointer space-y-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35"
            >
              <div className="text-[15px] font-medium text-[#1F2937] dark:text-slate-100 leading-[1.4] truncate">
                {cust.name || 'নাম অজানা ক্রেতা'}
              </div>
              {!isExpanded && (
                <p className="text-[14px] text-[#374151] dark:text-slate-300 leading-[1.6] break-words line-clamp-2">
                  {previewText}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[#6B7280] dark:text-slate-400 leading-[1.5] tabular-nums">
                <span>{toBnDigits(orderCount)}টি অর্ডার</span>
                <span aria-hidden="true">·</span>
                <span>{formatDateBn(cust.lastOrderDate || cust.lastSeenAt)}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[12.5px]">{maskPhoneForList(cust.phone)}</span>
                {(() => {
                  const rawSrc = String(cust.lastSourceBot || cust.sourceBotLabel || '').toLowerCase();
                  const syncVal = String(cust.syncStatus || '').toLowerCase();
                  const rowSourceLabel =
                    syncVal === 'local' || syncVal === 'local_only' || syncVal === 'unsynced' || syncVal === 'pending'
                      ? 'শুধু KenaX-এ'
                      : rawSrc.includes('xadik') || syncVal === 'synced'
                        ? 'XADIK'
                        : 'KenaX';
                  return (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[11.5px] text-[#9CA3AF] dark:text-slate-500">
                        {rowSourceLabel}
                      </span>
                    </>
                  );
                })()}
              </div>
            </button>

            <button
              type="button"
              onClick={() => toggleExpandRow(cust.phone)}
              className="text-[13px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35 rounded"
            >
              {isExpanded ? 'সংক্ষিপ্ত করুন' : hasLongPreview ? 'আরও দেখুন' : 'বিস্তারিত'}
            </button>

            {/* Expanded in-place details — flat, zero nested boxes */}
            {isExpanded && (
              <div className="pt-3 mt-2 border-t border-[#ECE7DD] dark:border-slate-800 space-y-2.5 text-[13.5px] leading-[1.6]">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium text-[#1F2937] dark:text-slate-200">ফোন নম্বর</span>
                  <span className="font-mono text-[13px] text-[#374151] dark:text-slate-300 tabular-nums break-all">
                    {isPhoneRevealed ? cust.phone : maskPhoneForList(cust.phone)}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleRevealPhone(cust.phone)}
                    className="text-[13px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
                  >
                    {isPhoneRevealed ? 'লুকান' : 'দেখান'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyPhone(cust.phone)}
                    className="text-[13px] font-medium text-[#6B7280] dark:text-slate-400 hover:text-[#1F2937] dark:hover:text-white hover:underline underline-offset-4 cursor-pointer"
                  >
                    {isCopied ? 'কপি হয়েছে' : 'কপি'}
                  </button>
                </div>

                {addressLine && (
                  <div className="space-y-0.5">
                    <div className="text-[13px] font-medium text-[#1F2937] dark:text-slate-200">
                      ঠিকানা
                    </div>
                    <p className="text-[#374151] dark:text-slate-300 break-words">
                      {addressLine}
                      {cust.address && (cust.area || cust.district)
                        ? ` (${[cust.area, cust.district].filter(Boolean).join(', ')})`
                        : ''}
                    </p>
                  </div>
                )}

                {((cust.productsBought && cust.productsBought.length > 0) ||
                  (cust.preferredVariants && cust.preferredVariants.length > 0)) && (
                  <div className="space-y-0.5">
                    <div className="text-[13px] font-medium text-[#1F2937] dark:text-slate-200">
                      কেনা পণ্য
                    </div>
                    <p className="text-[#374151] dark:text-slate-300 break-words">
                      {(cust.productsBought || []).join(', ')}
                      {cust.preferredVariants && cust.preferredVariants.length > 0
                        ? ` (${cust.preferredVariants.join(', ')})`
                        : ''}
                    </p>
                  </div>
                )}

                {cust.notes?.trim() && (
                  <div className="space-y-0.5">
                    <div className="text-[13px] font-medium text-[#1F2937] dark:text-slate-200">
                      নোট
                    </div>
                    <p className="text-[#374151] dark:text-slate-300 break-words whitespace-pre-wrap">
                      {cust.notes.trim()}
                    </p>
                  </div>
                )}

                <div className="space-y-1">
                  <div className="text-[13px] font-medium text-[#1F2937] dark:text-slate-200">
                    অর্ডার ইতিহাস
                  </div>
                  {historyList.length === 0 ? (
                    <p className="text-[13px] text-[#6B7280] dark:text-slate-400">
                      এখনো অর্ডার যুক্ত হয়নি।
                    </p>
                  ) : (
                    <div className="divide-y divide-[#ECE7DD] dark:divide-slate-800">
                      {historyList.map((ord) => (
                        <div key={ord.orderId} className="py-1.5 space-y-0.5 text-[13px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[#1F2937] dark:text-slate-200 tabular-nums">
                              #{ord.orderId}
                            </span>
                            <span className="text-[#6B7280] dark:text-slate-400 tabular-nums">
                              {ord.totalAmount > 0 ? `৳${formatAmountBn(ord.totalAmount)} · ` : ''}
                              {formatDateBn(ord.date)}
                            </span>
                          </div>
                          {ord.items && ord.items.length > 0 && (
                            <p className="text-[#374151] dark:text-slate-300 break-words">
                              {ord.items
                                .map(
                                  (it) =>
                                    `${it.name}${it.variant ? ` (${it.variant})` : ''} × ${toBnDigits(it.quantity)}`
                                )
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right per-row ⋯ menu + rotating chevron (40px+ tap targets, stopPropagation so menu never toggles row) */}
          <div
            ref={openMenuPhone === cust.phone ? menuContainerRef : undefined}
            className="relative flex items-center gap-0.5 shrink-0 -mr-1.5"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenuPhone((cur) => (cur === cust.phone ? null : cust.phone));
              }}
              aria-label="অপশন"
              aria-haspopup="menu"
              aria-expanded={openMenuPhone === cust.phone}
              title="অপশন"
              className="w-10 h-10 rounded-[10px] flex items-center justify-center text-[#6B7280] dark:text-slate-400 hover:bg-[#F3F0EA] dark:hover:bg-slate-800 hover:text-[#1F2937] dark:hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
            >
              <MoreHorizontal className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => toggleExpandRow(cust.phone)}
              aria-label={isExpanded ? 'সংক্ষিপ্ত করুন' : 'বিস্তারিত দেখুন'}
              aria-expanded={isExpanded}
              className="w-9 h-10 rounded-[10px] flex items-center justify-center text-[#6B7280] dark:text-slate-400 hover:bg-[#F3F0EA] dark:hover:bg-slate-800 hover:text-[#1F2937] dark:hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
            >
              <ChevronDown
                aria-hidden="true"
                className={`w-4 h-4 transition-transform duration-200 motion-reduce:transition-none ${
                  isExpanded ? 'rotate-180 text-[#0F766E] dark:text-teal-400' : ''
                }`}
              />
            </button>

            {openMenuPhone === cust.phone && (
              <div
                role="menu"
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-[42px] z-30 w-[190px] rounded-[10px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] shadow-[0_8px_24px_rgba(15,23,42,0.12)] py-1"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    toggleRevealPhone(cust.phone);
                    setOpenMenuPhone(null);
                    if (!expandedPhones[cust.phone]) {
                      setExpandedPhones((prev) => ({ ...prev, [cust.phone]: true }));
                    }
                  }}
                  className="w-full min-h-[40px] px-3.5 text-left text-[13.5px] font-medium text-[#1F2937] dark:text-slate-100 hover:bg-[#F9FAFB] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                >
                  {isPhoneRevealed ? (
                    <EyeOff className="w-4 h-4 text-[#6B7280] shrink-0" />
                  ) : (
                    <Eye className="w-4 h-4 text-[#6B7280] shrink-0" />
                  )}
                  <span>{isPhoneRevealed ? 'নম্বর লুকান' : 'নম্বর দেখান'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleCopyPhone(cust.phone);
                    setOpenMenuPhone(null);
                  }}
                  className="w-full min-h-[40px] px-3.5 text-left text-[13.5px] font-medium text-[#1F2937] dark:text-slate-100 hover:bg-[#F9FAFB] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                >
                  <Copy className="w-4 h-4 text-[#6B7280] shrink-0" />
                  <span>{isCopied ? 'কপি হয়েছে' : 'নম্বর কপি করুন'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    setOpenMenuPhone(null);
                    openEditModal(cust, e.currentTarget);
                  }}
                  className="w-full min-h-[40px] px-3.5 text-left text-[13.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:bg-[#F9FAFB] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                >
                  <Pencil className="w-4 h-4 shrink-0" />
                  <span>সম্পাদনা</span>
                </button>
                <div className="my-1 border-t border-[#E5E7EB] dark:border-slate-800" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    setOpenMenuPhone(null);
                    openDeleteModal(cust, e.currentTarget);
                  }}
                  className="w-full min-h-[40px] px-3.5 text-left text-[13.5px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>মুছুন</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="kx-ai-setup-font transition-colors">
      <div className="space-y-3.5">
        {/* 1. ONE COMPACT STATUS LINE (replaces repeated XADIK status box) */}
        <div className="space-y-2">
          <header
            data-testid="memory-status-line"
            className={`${cardCls} px-4 py-3 min-h-[50px] flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full shrink-0 ${statusDotCls}`}
              />
              <span className="text-[15px] font-semibold text-[#1F2937] dark:text-white leading-[1.4] whitespace-nowrap">
                {engineName}
              </span>
              <span className="text-[13px] font-normal text-[#6B7280] dark:text-slate-400 leading-[1.4] truncate">
                {statusWord}
              </span>
            </div>
          </header>

          {/* Honest fallback line when XADIK is offline / stale */}
          {isStale && !loadError && (
            <div
              role="status"
              className="px-1 flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#6B7280] dark:text-slate-400"
            >
              <span>সংযোগ নেই · শেষ সেভ করা তথ্য দেখানো হচ্ছে</span>
              <button
                type="button"
                onClick={() => void loadMemories()}
                className="text-[13px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
              >
                আবার চেষ্টা করুন
              </button>
            </div>
          )}

          {/* Compact load error line */}
          {loadError && (
            <div
              role="alert"
              className={`${cardCls} px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[13.5px] text-rose-700 dark:text-rose-300`}
            >
              <span className="break-words">{loadError}</span>
              <button
                type="button"
                onClick={() => void loadMemories()}
                className="text-[13.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
              >
                আবার চেষ্টা করুন
              </button>
            </div>
          )}

          {/* Transient feedback line */}
          {notice && (
            <div
              role="status"
              className={`px-3.5 py-2 rounded-[10px] border bg-white dark:bg-[#111827] text-[13.5px] font-medium inline-flex items-center gap-2 ${
                notice.type === 'ok'
                  ? 'border-[#E7E2D9] dark:border-slate-700 text-[#0F766E] dark:text-teal-400'
                  : 'border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              }`}
            >
              {notice.type === 'ok' && <Check className="w-4 h-4 shrink-0" />}
              <span>{notice.text}</span>
            </div>
          )}
        </div>

        {/* 2. SEARCH + EXISTING REFRESH ACTION ROW */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              aria-hidden="true"
              className="w-4 h-4 text-[#6B7280] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="স্মৃতি খুঁজুন"
              aria-label="স্মৃতি খুঁজুন"
              className="w-full min-h-[44px] pl-10 pr-10 rounded-[10px] border border-[#DDD6C9] dark:border-slate-700 bg-white dark:bg-[#111827] text-[15px] text-[#1F2937] dark:text-slate-100 leading-[1.5] placeholder:text-[#6B7280] dark:placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 transition-colors"
            />
            {search.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  searchInputRef.current?.focus();
                }}
                aria-label="খোঁজা মুছুন"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#6B7280] hover:text-[#1F2937] dark:text-slate-400 dark:hover:text-white absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/35"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {!xadikActive && (
            <button
              type="button"
              onClick={() => void handleManualSync()}
              disabled={syncing}
              className="min-h-[44px] px-4 rounded-[10px] bg-[#0F766E] hover:bg-[#0D625B] disabled:opacity-60 text-white text-[14px] font-medium inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 focus-visible:ring-offset-2"
            >
              {syncing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span className="sm:hidden">রিফ্রেশ</span>
              <span className="hidden sm:inline">অর্ডার থেকে রিফ্রেশ</span>
            </button>
          )}
        </div>

        {/* 3. BODY — FLAT SEARCH RESULTS (when query present) OR SINGLE-CARD ACCORDIONS (all closed by default) */}
        {isSearching ? (
          <section className={cardCls} aria-label="খোঁজার ফলাফল">
            <div className="px-4 py-3 border-b border-[#E7E2D9] dark:border-slate-800 flex items-center justify-between gap-3">
              <span className="text-[13px] font-normal text-[#6B7280] dark:text-slate-400 tabular-nums">
                {toBnDigits(filteredMemories.length)}টি ফলাফল
              </span>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  searchInputRef.current?.focus();
                }}
                className="text-[13px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
              >
                খোঁজা মুছুন
              </button>
            </div>

            {loading ? (
              <div className="px-4 py-3.5 min-h-[48px] flex items-center gap-2 text-[13.5px] text-[#6B7280] dark:text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" />
                <span>লোড হচ্ছে...</span>
              </div>
            ) : filteredMemories.length === 0 ? (
              <div className="px-4 py-3.5 min-h-[48px] flex flex-wrap items-center justify-between gap-3 text-[14px] text-[#374151] dark:text-slate-300">
                <span>কোনো স্মৃতি পাওয়া যায়নি</span>
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    searchInputRef.current?.focus();
                  }}
                  className="text-[13.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
                >
                  খোঁজা মুছুন
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E7E2D9] dark:divide-slate-800">
                {filteredMemories.map((m) => renderEntryRow(m))}
              </div>
            )}
          </section>
        ) : (
          <div className={`${cardCls} divide-y divide-[#E7E2D9] dark:divide-slate-800`}>
            {/* Accordion 1: কাস্টমার মেমরি */}
            <section
              ref={(el) => {
                sectionRefs.current.customer = el;
              }}
            >
              <button
                id="memory-section-customer-btn"
                type="button"
                aria-expanded={openSections.customer}
                aria-controls="memory-section-customer-panel"
                onClick={() => toggleSection('customer')}
                className="w-full min-h-[52px] px-4 py-3.5 flex items-center justify-between gap-3 text-left bg-white dark:bg-[#111827] hover:bg-[#FAF8F4] dark:hover:bg-slate-800/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40"
              >
                <span className="text-[15px] font-medium text-[#1F2937] dark:text-white leading-[1.5]">
                  কাস্টমার মেমরি
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  <span className="text-[13px] font-normal text-[#6B7280] dark:text-slate-400 tabular-nums">
                    {loading || ((isStale || Boolean(loadError)) && memories.length === 0)
                      ? '—'
                      : `${toBnDigits(memories.length)}টি`}
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`w-4 h-4 text-[#6B7280] dark:text-slate-400 transition-transform duration-200 motion-reduce:transition-none ${
                      openSections.customer ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              <CollapsiblePanel
                open={openSections.customer}
                panelId="memory-section-customer-panel"
                labelledBy="memory-section-customer-btn"
              >
                <div className="border-t border-[#E7E2D9] dark:border-slate-800">
                  {loading ? (
                    <div className="px-4 py-3.5 min-h-[48px] flex items-center gap-2 text-[13.5px] text-[#6B7280] dark:text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" />
                      <span>লোড হচ্ছে...</span>
                    </div>
                  ) : memories.length === 0 ? (
                    <div className="px-4 py-3.5 min-h-[48px] flex flex-wrap items-center justify-between gap-3 text-[14px] text-[#6B7280] dark:text-slate-400">
                      <span>
                        {loadError
                          ? 'মেমরি লোড করা যায়নি — আবার চেষ্টা করুন'
                          : isStale
                            ? 'সংযোগ না থাকায় কাস্টমার মেমরি লোড হয়নি'
                            : 'এই বিভাগে কোনো স্মৃতি নেই'}
                      </span>
                      {loadError || isStale ? (
                        <button
                          type="button"
                          onClick={() => void loadMemories()}
                          className="text-[13.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
                        >
                          আবার চেষ্টা করুন
                        </button>
                      ) : !xadikActive ? (
                        <button
                          type="button"
                          onClick={() => void handleManualSync()}
                          disabled={syncing}
                          className="text-[13.5px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer disabled:opacity-50"
                        >
                          অর্ডার থেকে রিফ্রেশ
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E7E2D9] dark:divide-slate-800">
                      {memories.map((m) => renderEntryRow(m))}
                    </div>
                  )}
                </div>
              </CollapsiblePanel>
            </section>

            {/* Accordion 2: শপ মেমরি (live read-only values, plain 2-col list) */}
            <section
              ref={(el) => {
                sectionRefs.current.shop = el;
              }}
            >
              <button
                id="memory-section-shop-btn"
                type="button"
                aria-expanded={openSections.shop}
                aria-controls="memory-section-shop-panel"
                onClick={() => toggleSection('shop')}
                className="w-full min-h-[52px] px-4 py-3.5 flex items-center justify-between gap-3 text-left bg-white dark:bg-[#111827] hover:bg-[#FAF8F4] dark:hover:bg-slate-800/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]/40"
              >
                <span className="text-[15px] font-medium text-[#1F2937] dark:text-white leading-[1.5]">
                  শপ মেমরি
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  <span className="text-[13px] font-normal text-[#6B7280] dark:text-slate-400 tabular-nums">
                    {toBnDigits(shopInfoRows.length)}টি
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`w-4 h-4 text-[#6B7280] dark:text-slate-400 transition-transform duration-200 motion-reduce:transition-none ${
                      openSections.shop ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              <CollapsiblePanel
                open={openSections.shop}
                panelId="memory-section-shop-panel"
                labelledBy="memory-section-shop-btn"
              >
                <div className="border-t border-[#E7E2D9] dark:border-slate-800">
                  <dl className="divide-y divide-[#ECE7DD] dark:divide-slate-800">
                    {shopInfoRows.map((row) => (
                      <div
                        key={row.label}
                        className="px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-4">
                          <dt className="text-[14px] text-[#6B7280] dark:text-slate-400 leading-[1.5]">
                            {row.label}
                          </dt>
                          <dd className="text-[14.5px] font-medium text-[#1F2937] dark:text-slate-100 leading-[1.5] tabular-nums sm:text-right">
                            {row.value}
                          </dd>
                        </div>

                        {onNavigateToStoreSettings && (
                          <div
                            ref={openShopMenuLabel === row.label ? shopMenuContainerRef : undefined}
                            className="relative shrink-0 -mr-1.5"
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenShopMenuLabel((cur) => (cur === row.label ? null : row.label));
                              }}
                              aria-label="অপশন"
                              aria-haspopup="menu"
                              aria-expanded={openShopMenuLabel === row.label}
                              title="অপশন"
                              className="w-9 h-9 rounded-[10px] flex items-center justify-center text-[#6B7280] dark:text-slate-400 hover:bg-[#F3F0EA] dark:hover:bg-slate-800 hover:text-[#1F2937] dark:hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
                            >
                              <MoreHorizontal className="w-[18px] h-[18px]" />
                            </button>

                            {openShopMenuLabel === row.label && (
                              <div
                                role="menu"
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 top-[40px] z-30 w-[160px] rounded-[10px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] shadow-[0_8px_24px_rgba(15,23,42,0.12)] py-1"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenShopMenuLabel(null);
                                    onNavigateToStoreSettings();
                                  }}
                                  className="w-full min-h-[40px] px-3.5 text-left text-[13.5px] font-medium text-[#1F2937] dark:text-slate-100 hover:bg-[#F9FAFB] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                                >
                                  <Pencil className="w-4 h-4 text-[#6B7280] shrink-0" />
                                  <span>তথ্য বদলান</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </dl>
                </div>
              </CollapsiblePanel>
            </section>
          </div>
        )}
      </div>

      {/* EDIT MODAL DIALOG (centered desktop, bottom sheet mobile) */}
      {editingCustomer && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center sm:p-4"
          onClick={closeEditModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="memory-edit-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-[500px] rounded-t-[16px] sm:rounded-[16px] bg-white dark:bg-[#111827] border border-[#E7E2D9] dark:border-slate-800 shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E7E2D9] dark:border-slate-800 flex items-center justify-between gap-3">
              <h3
                id="memory-edit-dialog-title"
                className="text-[16px] font-semibold text-[#1F2937] dark:text-white leading-[1.4]"
              >
                স্মৃতি সম্পাদনা
              </h3>
              <button
                type="button"
                onClick={closeEditModal}
                disabled={savingNote}
                aria-label="বন্ধ করুন"
                className="w-9 h-9 rounded-[10px] flex items-center justify-center text-[#6B7280] hover:text-[#1F2937] dark:hover:text-white hover:bg-[#F3F0EA] dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-[18px]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] text-[#374151] dark:text-slate-300">
                <span className="font-medium text-[#1F2937] dark:text-slate-100">
                  {editingCustomer.name || 'নাম অজানা ক্রেতা'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[13px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                  {maskPhoneForList(editingCustomer.phone)}
                </span>
              </div>

              <div>
                <label
                  htmlFor="memory-edit-note-field"
                  className="block text-[14px] font-medium text-[#1F2937] dark:text-slate-100 leading-[1.5] mb-2"
                >
                  নোট
                </label>
                <textarea
                  ref={editTextareaRef}
                  id="memory-edit-note-field"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  rows={4}
                  placeholder="নোট লিখুন"
                  className="w-full p-3.5 rounded-[10px] border border-[#DDD6C9] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[15px] text-[#1F2937] dark:text-slate-100 leading-[1.6] placeholder:text-[#6B7280] dark:placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 resize-y"
                />
                {editError && (
                  <p role="alert" className="mt-2 text-[13px] text-rose-600 dark:text-rose-400">
                    {editError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={closeEditModal}
                  disabled={savingNote}
                  className="min-h-[44px] px-4 rounded-[10px] text-[14px] font-medium text-[#374151] dark:text-slate-300 hover:bg-[#F3F0EA] dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingNote}
                  className="min-h-[44px] px-5 rounded-[10px] bg-[#0F766E] hover:bg-[#0D625B] disabled:opacity-60 text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
                >
                  {savingNote && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>পরিবর্তন সংরক্ষণ করুন</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION DIALOG */}
      {confirmDeleteCustomer && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={closeDeleteModal}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="memory-delete-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[420px] rounded-[16px] bg-white dark:bg-[#111827] border border-[#E7E2D9] dark:border-slate-800 shadow-xl p-5 space-y-4"
          >
            <h3
              id="memory-delete-dialog-title"
              className="text-[16px] font-semibold text-[#1F2937] dark:text-white leading-[1.4]"
            >
              স্মৃতি মুছবেন?
            </h3>
            <p className="text-[14.5px] text-[#374151] dark:text-slate-300 leading-[1.6] break-words">
              <span className="font-medium text-[#1F2937] dark:text-white">
                {confirmDeleteCustomer.name || 'নাম অজানা ক্রেতা'} ({confirmDeleteCustomer.phone})
              </span>{' '}
              — এর সংরক্ষিত মেমরি ও নোট মুছে যাবে। অর্ডার ও চ্যাট অক্ষত থাকবে।
            </p>
            {deleteError && (
              <p role="alert" className="text-[13px] text-rose-600 dark:text-rose-400">
                {deleteError}
              </p>
            )}
            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                ref={deleteCancelBtnRef}
                type="button"
                onClick={closeDeleteModal}
                disabled={Boolean(deletingPhone)}
                className="min-h-[44px] px-4 rounded-[10px] text-[14px] font-medium text-[#374151] dark:text-slate-300 hover:bg-[#F3F0EA] dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={Boolean(deletingPhone)}
                className="min-h-[44px] px-5 rounded-[10px] bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
              >
                {deletingPhone && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>মুছে ফেলুন</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
