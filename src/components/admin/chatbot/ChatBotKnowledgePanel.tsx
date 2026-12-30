import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  Loader2,
  MessageCircleQuestion,
  Pencil,
  Plus,
  Search,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import type { AiBrainConfig, ChatBotUnansweredItem } from '../../../types';
import {
  deleteChatBotKnowledgeItem,
  fetchChatBotKnowledge,
  resolveUnansweredItemApi,
  saveChatBotKnowledgeItem,
  type ChatBotKnowledgeItem,
} from '../../../lib/chatBotApiClient';
import { readXadikHandshakeSnapshot } from '../../../lib/aiStatusSnapshot';
import {
  emitUnansweredTruthUpdated,
  fetchActiveUnansweredTruth,
  UNANSWERED_TRUTH_UPDATED_EVENT,
} from '../../../lib/chatBotUnansweredTruth';

interface ChatBotKnowledgePanelProps {
  activeBrain?: AiBrainConfig | null;
  loadingOverview?: boolean;
}

type FilterKey = 'all' | 'auto' | 'taught' | 'pending';
type GroupKey = 'auto' | 'taught' | 'pending';
type ModalMode = 'create' | 'edit' | 'pending';

const CATEGORIES = [
  { key: 'all', label: 'সব' },
  { key: 'general', label: 'সাধারণ' },
  { key: 'delivery', label: 'ডেলিভারি' },
  { key: 'payment', label: 'পেমেন্ট' },
  { key: 'return', label: 'রিটার্ন/এক্সচেঞ্জ' },
  { key: 'product', label: 'পণ্য ও সাইজ' },
  { key: 'offer', label: 'অফার' },
  { key: 'policy', label: 'নীতি' },
];

const CATEGORY_LABEL_MAP: Record<string, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.key, c.label])
);

const AUTO_SOURCE_MARKERS = new Set([
  'auto',
  'auto_store',
  'store',
  'store_auto',
  'system',
  'catalog',
  'product_sync',
  'store_sync',
  'generated',
]);

const BN_MONTHS = [
  'জানু',
  'ফেব্রু',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগ',
  'সেপ্টে',
  'অক্টো',
  'নভে',
  'ডিসে',
];

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] || d);
}

function formatBnShortDate(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const day = toBnDigits(d.getDate());
  const month = BN_MONTHS[d.getMonth()] || '';
  const year = toBnDigits(d.getFullYear());
  return `${day} ${month} ${year}`.trim();
}

function isAutoStoreEntry(item: ChatBotKnowledgeItem): boolean {
  const src = String(item.source || '').trim().toLowerCase();
  if (!src) return false;
  return AUTO_SOURCE_MARKERS.has(src);
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

function trapTabFocus(e: React.KeyboardEvent, container: HTMLElement | null) {
  if (e.key !== 'Tab' || !container) return;
  const focusables = container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  );
  if (focusables.length === 0) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement as HTMLElement | null;
  if (e.shiftKey) {
    if (active === first || !container.contains(active)) {
      e.preventDefault();
      last.focus();
    }
  } else if (active === last || !container.contains(active)) {
    e.preventDefault();
    first.focus();
  }
}

interface AccordionBodyProps {
  open: boolean;
  id: string;
  labelledBy: string;
  children: React.ReactNode;
}

const AccordionBody: React.FC<AccordionBodyProps> = ({ open, id, labelledBy, children }) => (
  <div
    id={id}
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

export const ChatBotKnowledgePanel: React.FC<ChatBotKnowledgePanelProps> = ({
  activeBrain,
  loadingOverview = false,
}) => {
  const xadikSnapshot = useMemo(() => readXadikHandshakeSnapshot(), []);

  // Data state
  const [knowledgeItems, setKnowledgeItems] = useState<ChatBotKnowledgeItem[]>([]);
  const [pendingItems, setPendingItems] = useState<ChatBotUnansweredItem[]>([]);
  const [loadingKnowledge, setLoadingKnowledge] = useState(true);
  const [loadingPending, setLoadingPending] = useState(true);
  const [knowledgeError, setKnowledgeError] = useState(false);
  const [pendingError, setPendingError] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Real XADIK connection state (null while unknown -> no status flash)
  const [statusResolved, setStatusResolved] = useState<boolean>(
    Boolean(activeBrain) || Boolean(xadikSnapshot?.checked)
  );
  const [xadikConnected, setXadikConnected] = useState<boolean>(
    Boolean(
      activeBrain?.provider === 'xadik_ai'
        ? activeBrain.isConnected
        : xadikSnapshot?.connected
    )
  );

  // View controls (all groups collapsed by default on every load)
  const [searchInput, setSearchInput] = useState('');
  const debouncedQuery = useDebouncedValue(searchInput, 180);
  const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [openGroup, setOpenGroup] = useState<GroupKey | null>(null);
  const [expandedRowByGroup, setExpandedRowByGroup] = useState<Partial<Record<GroupKey, string | null>>>({});

  // Add / Teach / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>('create');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pendingTarget, setPendingTarget] = useState<ChatBotUnansweredItem | null>(null);
  const [questionDraft, setQuestionDraft] = useState('');
  const [answerDraft, setAnswerDraft] = useState('');
  const [categoryDraft, setCategoryDraft] = useState('general');
  const [tagsDraft, setTagsDraft] = useState('');
  const [enabledDraft, setEnabledDraft] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<{ question?: string; answer?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirmation modal state
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<ChatBotKnowledgeItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // One-line dark toast (live region)
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Focus management refs
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const modalBoxRef = useRef<HTMLDivElement | null>(null);
  const deleteBoxRef = useRef<HTMLDivElement | null>(null);
  const questionFieldRef = useRef<HTMLInputElement | null>(null);
  const answerFieldRef = useRef<HTMLTextAreaElement | null>(null);
  const deleteCancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastOpenerRef = useRef<HTMLElement | null>(null);
  const pendingSavedKnowledgeIdRef = useRef<Record<string, string>>({});

  const showToast = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((cur) => (cur?.text === text ? null : cur));
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Load Knowledge entries
  const loadKnowledge = useCallback(async (isRetry = false) => {
    setLoadingKnowledge(true);
    setKnowledgeError(false);
    if (isRetry) setSyncing(true);
    try {
      const res = await fetchChatBotKnowledge();
      setKnowledgeItems(Array.isArray(res.items) ? res.items : []);
      if (typeof res.xadikConnected === 'boolean') {
        setXadikConnected(res.xadikConnected);
        setStatusResolved(true);
      } else if (typeof res.xadikActive === 'boolean') {
        setXadikConnected(res.xadikActive && !res.isStale);
        setStatusResolved(true);
      } else if (activeBrain) {
        setXadikConnected(
          activeBrain.provider === 'xadik_ai'
            ? Boolean(activeBrain.isConnected)
            : Boolean(xadikSnapshot?.connected)
        );
        setStatusResolved(true);
      }
    } catch {
      setKnowledgeError(true);
    } finally {
      setLoadingKnowledge(false);
      if (isRetry) setSyncing(false);
    }
  }, [activeBrain, xadikSnapshot?.connected]);

  // Load real unanswered pending questions (single source of truth: open, non-test, non-dismissed)
  const loadPending = useCallback(async () => {
    setLoadingPending(true);
    setPendingError(false);
    try {
      const list = await fetchActiveUnansweredTruth();
      setPendingItems(list);
    } catch {
      setPendingError(true);
    } finally {
      setLoadingPending(false);
    }
  }, []);

  useEffect(() => {
    void loadKnowledge(false);
    void loadPending();
  }, [loadKnowledge, loadPending]);

  // Live-sync উত্তর বাকি whenever Unanswered tab teaches, dismisses, or deletes an item
  useEffect(() => {
    const onTruthUpdated = () => {
      void loadPending();
    };
    window.addEventListener(UNANSWERED_TRUTH_UPDATED_EVENT, onTruthUpdated);
    return () => {
      window.removeEventListener(UNANSWERED_TRUTH_UPDATED_EVENT, onTruthUpdated);
    };
  }, [loadPending]);

  // Keep real XADIK status synced with activeBrain when overview loads
  useEffect(() => {
    if (!activeBrain) return;
    if (activeBrain.provider === 'xadik_ai') {
      setXadikConnected(Boolean(activeBrain.isConnected));
      setStatusResolved(true);
    } else if (typeof xadikSnapshot?.connected === 'boolean') {
      setXadikConnected(xadikSnapshot.connected);
      setStatusResolved(true);
    }
  }, [activeBrain, xadikSnapshot?.connected]);

  // Split knowledge items into real groups (zero invented items)
  const autoEntries = useMemo(
    () => knowledgeItems.filter((item) => isAutoStoreEntry(item)),
    [knowledgeItems]
  );
  const taughtEntries = useMemo(
    () => knowledgeItems.filter((item) => !isAutoStoreEntry(item)),
    [knowledgeItems]
  );

  // Real counts from loaded data
  const autoCount = autoEntries.length;
  const taughtCount = taughtEntries.length;
  const pendingCount = pendingItems.length;
  const totalCount = autoCount + taughtCount + pendingCount;
  const knowledgeCountsReady = !loadingKnowledge && !knowledgeError;
  const pendingCountsReady = !loadingPending && !pendingError;
  const allCountsReady = knowledgeCountsReady && pendingCountsReady;

  // Search + category filter (client-side over real loaded entries)
  const query = debouncedQuery.trim().toLowerCase();
  const isSearching = query.length > 0;

  const filterKnowledgeList = useCallback(
    (list: ChatBotKnowledgeItem[]) =>
      list.filter((item) => {
        if (categoryFilter !== 'all' && (item.category || 'general') !== categoryFilter) {
          return false;
        }
        if (!query) return true;
        const hay = [item.title, item.content, ...(item.tags || [])]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(query);
      }),
    [categoryFilter, query]
  );

  const visibleAuto = useMemo(
    () => filterKnowledgeList(autoEntries),
    [filterKnowledgeList, autoEntries]
  );
  const visibleTaught = useMemo(
    () => filterKnowledgeList(taughtEntries),
    [filterKnowledgeList, taughtEntries]
  );
  const visiblePending = useMemo(() => {
    if (categoryFilter !== 'all') return [];
    if (!query) return pendingItems;
    return pendingItems.filter((u) => (u.question || '').toLowerCase().includes(query));
  }, [pendingItems, categoryFilter, query]);

  const showAutoGroup = activeFilter === 'all' || activeFilter === 'auto';
  const showTaughtGroup = activeFilter === 'all' || activeFilter === 'taught';
  const showPendingGroup = activeFilter === 'all' || activeFilter === 'pending';

  const totalMatches =
    (showAutoGroup ? visibleAuto.length : 0) +
    (showTaughtGroup ? visibleTaught.length : 0) +
    (showPendingGroup ? visiblePending.length : 0);

  const isGroupOpen = (group: GroupKey): boolean => {
    if (isSearching) {
      if (group === 'auto') return showAutoGroup && visibleAuto.length > 0;
      if (group === 'taught') return showTaughtGroup && visibleTaught.length > 0;
      return showPendingGroup && visiblePending.length > 0;
    }
    return openGroup === group;
  };

  const toggleGroup = (group: GroupKey) => {
    if (isSearching) return;
    setOpenGroup((prev) => (prev === group ? null : group));
  };

  const toggleRowExpand = (group: GroupKey, rowId: string) => {
    setExpandedRowByGroup((prev) => ({
      ...prev,
      [group]: prev[group] === rowId ? null : rowId,
    }));
  };

  // Focus & Escape handling for modals
  useEffect(() => {
    if (modalOpen) {
      window.setTimeout(() => {
        if (modalMode === 'pending') answerFieldRef.current?.focus();
        else questionFieldRef.current?.focus();
      }, 30);
    } else if (confirmDeleteItem) {
      window.setTimeout(() => deleteCancelBtnRef.current?.focus(), 30);
    }
  }, [modalOpen, modalMode, confirmDeleteItem]);

  useEffect(() => {
    if (!modalOpen && !confirmDeleteItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (modalOpen && !saving) {
          setModalOpen(false);
          window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
        } else if (confirmDeleteItem && !deletingId) {
          setConfirmDeleteItem(null);
          window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, saving, confirmDeleteItem, deletingId]);

  // Modal openers
  const openCreateModal = (opener: HTMLElement | null) => {
    lastOpenerRef.current = opener;
    setModalMode('create');
    setEditingId(null);
    setPendingTarget(null);
    setQuestionDraft('');
    setAnswerDraft('');
    setCategoryDraft('general');
    setTagsDraft('');
    setEnabledDraft(true);
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: ChatBotKnowledgeItem, opener: HTMLElement | null) => {
    lastOpenerRef.current = opener;
    setModalMode('edit');
    setEditingId(item.id);
    setPendingTarget(null);
    setQuestionDraft(item.title || '');
    setAnswerDraft(item.content || '');
    setCategoryDraft(item.category || 'general');
    setTagsDraft((item.tags || []).join(', '));
    setEnabledDraft(item.enabled !== false);
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const openTeachFromPending = (pending: ChatBotUnansweredItem, opener: HTMLElement | null) => {
    lastOpenerRef.current = opener;
    setModalMode('pending');
    setEditingId(null);
    setPendingTarget(pending);
    setQuestionDraft(pending.question || '');
    setAnswerDraft('');
    setCategoryDraft('general');
    setTagsDraft('');
    setEnabledDraft(true);
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setFormError(null);
    setFieldErrors({});
    window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
  };

  const closeDeleteDialog = () => {
    if (deletingId) return;
    setConfirmDeleteItem(null);
    window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
  };

  // Save handler (add / edit / teach-from-pending using exact existing APIs)
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const q = questionDraft.trim();
    const a = answerDraft.trim();
    const errs: { question?: string; answer?: string } = {};
    if (!q) errs.question = 'প্রশ্ন লিখুন';
    if (!a) errs.answer = 'উত্তর লিখুন';
    if (errs.question || errs.answer) {
      setFieldErrors(errs);
      return;
    }

    setFieldErrors({});
    setFormError(null);
    setSaving(true);
    setSyncing(true);

    try {
      if (modalMode === 'pending' && pendingTarget) {
        const existingSavedId = pendingSavedKnowledgeIdRef.current[pendingTarget.id];
        const saved = existingSavedId
          ? { item: knowledgeItems.find((x) => x.id === existingSavedId) }
          : await saveChatBotKnowledgeItem({
              title: q,
              content: a,
              category: categoryDraft,
              tags: tagsDraft,
              enabled: enabledDraft,
            });
        if (saved.item?.id) {
          pendingSavedKnowledgeIdRef.current[pendingTarget.id] = saved.item.id;
          setKnowledgeItems((prev) => [
            saved.item!,
            ...prev.filter((x) => x.id !== saved.item!.id),
          ]);
        }
        await resolveUnansweredItemApi(pendingTarget.id, a, q);
        delete pendingSavedKnowledgeIdRef.current[pendingTarget.id];

        // Immediate real state update (keep pending group open if it was open)
        setPendingItems((prev) => {
          const next = prev.filter((u) => u.id !== pendingTarget.id);
          emitUnansweredTruthUpdated(next.length);
          return next;
        });
        if (!saved.item) {
          await loadKnowledge(false);
        }

        setModalOpen(false);
        setPendingTarget(null);
        showToast('শেখানো হয়েছে');
        window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
      } else {
        const res = await saveChatBotKnowledgeItem({
          id: modalMode === 'edit' && editingId ? editingId : undefined,
          title: q,
          content: a,
          category: categoryDraft,
          tags: tagsDraft,
          enabled: enabledDraft,
        });

        if (res.item) {
          if (modalMode === 'edit' && editingId) {
            setKnowledgeItems((prev) =>
              prev.map((x) => (x.id === editingId ? res.item : x))
            );
          } else {
            setKnowledgeItems((prev) => [
              res.item,
              ...prev.filter((x) => x.id !== res.item.id),
            ]);
          }
        } else {
          await loadKnowledge(false);
        }

        setModalOpen(false);
        setEditingId(null);
        showToast(modalMode === 'edit' ? 'সংরক্ষণ হয়েছে' : 'শেখানো হয়েছে');
        window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
      }
    } catch {
      setFormError('সংরক্ষণ হয়নি, আবার চেষ্টা করুন');
    } finally {
      setSaving(false);
      setSyncing(false);
    }
  };

  // Delete handler (confirm-first, never removes row on failure)
  const handleConfirmDelete = async () => {
    if (!confirmDeleteItem || deletingId) return;
    setDeletingId(confirmDeleteItem.id);
    try {
      await deleteChatBotKnowledgeItem(confirmDeleteItem.id);
      setKnowledgeItems((prev) => prev.filter((x) => x.id !== confirmDeleteItem.id));
      setExpandedRowByGroup((prev) => {
        const next = { ...prev };
        if (next.auto === confirmDeleteItem.id) next.auto = null;
        if (next.taught === confirmDeleteItem.id) next.taught = null;
        return next;
      });
      setConfirmDeleteItem(null);
      showToast('মুছে ফেলা হয়েছে');
      window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
    } catch {
      setConfirmDeleteItem(null);
      showToast('মুছে ফেলা হয়নি, আবার চেষ্টা করুন', true);
      window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
    } finally {
      setDeletingId(null);
    }
  };

  const renderSkeletonRows = () => (
    <div className="divide-y divide-[#EFEADF] dark:divide-slate-800" aria-hidden="true">
      {[0, 1].map((i) => (
        <div key={i} className="px-4 py-3.5 space-y-2">
          <div className="h-4 w-3/5 rounded bg-[#EFEADF] dark:bg-slate-800 animate-pulse motion-reduce:animate-none" />
          <div className="h-3.5 w-4/5 rounded bg-[#F7F3E8] dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
        </div>
      ))}
    </div>
  );

  const renderKnowledgeRow = (item: ChatBotKnowledgeItem, group: 'auto' | 'taught') => {
    const isExpanded = expandedRowByGroup[group] === item.id;
    const isInactive = item.enabled === false;
    const formattedDate = formatBnShortDate(item.updatedAt || item.createdAt);
    const catLabel = item.category ? CATEGORY_LABEL_MAP[item.category] || item.category : '';
    const metaParts: string[] = [];
    if (catLabel) metaParts.push(catLabel);
    if (formattedDate) metaParts.push(formattedDate);
    if (isInactive) metaParts.push('বন্ধ');

    return (
      <div
        key={item.id}
        className={`transition-colors duration-150 motion-reduce:transition-none ${
          isExpanded
            ? 'bg-[#FFF9EC] dark:bg-slate-800/50'
            : 'bg-white dark:bg-[#111827]'
        }`}
      >
        <div className="px-3 sm:px-4 py-3.5 min-h-[64px] flex items-start justify-between gap-3">
          {/* Tappable row body to expand/collapse in place */}
          <button
            type="button"
            onClick={() => toggleRowExpand(group, item.id)}
            aria-expanded={isExpanded}
            className={`kx-kb-focus min-w-0 flex-1 text-left space-y-1 rounded cursor-pointer ${
              isInactive ? 'opacity-55' : ''
            }`}
          >
            <div
              className={`text-[15px] leading-[22px] font-semibold text-[#1C2B29] dark:text-slate-100 break-words ${
                isExpanded ? '' : 'truncate'
              }`}
            >
              {item.title}
            </div>
            <p
              className={`text-[14px] leading-[21px] font-normal text-[#5C6B68] dark:text-slate-300 break-words ${
                isExpanded ? 'whitespace-pre-wrap leading-[1.6]' : 'line-clamp-2'
              }`}
            >
              {item.content}
            </p>
            {isExpanded && Array.isArray(item.tags) && item.tags.length > 0 && (
              <p className="text-[12px] leading-[16px] text-[#5C6B68] dark:text-slate-400 pt-1 break-words">
                কিওয়ার্ড: {item.tags.join(', ')}
              </p>
            )}
            {metaParts.length > 0 && (
              <div className="text-[12px] leading-[16px] font-normal text-[#5C6B68] dark:text-slate-400 pt-0.5 truncate">
                {metaParts.join(' · ')}
              </div>
            )}
          </button>

          {/* Right actions: edit & delete icon buttons + subtle expand chevron */}
          <div className="flex flex-col items-end justify-between gap-1 shrink-0">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openEditModal(item, e.currentTarget);
                }}
                aria-label="সম্পাদনা"
                title="সম্পাদনা"
                className="kx-kb-focus w-10 h-10 rounded-[10px] flex items-center justify-center text-[#5C6B68] dark:text-slate-400 hover:bg-[#E6F4F1] hover:text-[#0F766E] dark:hover:bg-teal-900/35 dark:hover:text-teal-300 transition-colors cursor-pointer"
              >
                <Pencil className="w-[18px] h-[18px]" strokeWidth={1.8} />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  lastOpenerRef.current = e.currentTarget;
                  setConfirmDeleteItem(item);
                }}
                aria-label="মুছে ফেলুন"
                title="মুছে ফেলুন"
                className="kx-kb-focus w-10 h-10 rounded-[10px] flex items-center justify-center text-[#5C6B68] dark:text-slate-400 hover:bg-[#FBEAEA] hover:text-[#C0392B] dark:hover:bg-rose-950/40 dark:hover:text-rose-400 transition-colors cursor-pointer"
              >
                <Trash2 className="w-[18px] h-[18px]" strokeWidth={1.8} />
              </button>
            </div>
            <ChevronDown
              aria-hidden="true"
              className={`w-4 h-4 mr-3 text-[#8A9794] transition-transform duration-[180ms] motion-reduce:transition-none pointer-events-none ${
                isExpanded ? 'rotate-180' : ''
              }`}
              strokeWidth={1.8}
            />
          </div>
        </div>
      </div>
    );
  };

  const renderPendingRow = (item: ChatBotUnansweredItem) => {
    const isExpanded = expandedRowByGroup.pending === item.id;
    const formattedDate = formatBnShortDate(item.createdAt);

    return (
      <div
        key={item.id}
        className={`transition-colors duration-150 motion-reduce:transition-none ${
          isExpanded
            ? 'bg-[#FFF9EC] dark:bg-slate-800/50'
            : 'bg-white dark:bg-[#111827]'
        }`}
      >
        <div className="px-3 sm:px-4 py-3.5 min-h-[64px] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => toggleRowExpand('pending', item.id)}
            aria-expanded={isExpanded}
            className="kx-kb-focus min-w-0 flex-1 text-left space-y-1 rounded cursor-pointer"
          >
            <div
              className={`text-[15px] leading-[22px] font-semibold text-[#1C2B29] dark:text-slate-100 break-words ${
                isExpanded ? '' : 'truncate'
              }`}
            >
              {item.question}
            </div>
            {formattedDate && (
              <div className="text-[12px] leading-[16px] font-normal text-[#5C6B68] dark:text-slate-400">
                {formattedDate}
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openTeachFromPending(item, e.currentTarget);
            }}
            className="kx-kb-focus min-h-[44px] px-2.5 rounded-[10px] text-[14px] leading-[20px] font-semibold text-[#0F766E] dark:text-teal-400 hover:bg-[#E6F4F1] dark:hover:bg-teal-900/30 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            উত্তর শেখান
          </button>

          <button
            type="button"
            onClick={() => toggleRowExpand('pending', item.id)}
            aria-label={isExpanded ? 'সংক্ষিপ্ত করুন' : 'বিস্তারিত দেখুন'}
            aria-expanded={isExpanded}
            className="kx-kb-focus w-9 h-9 rounded-[8px] flex items-center justify-center text-[#5C6B68] dark:text-slate-400 hover:bg-[#F3F4F6] dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <ChevronDown
              aria-hidden="true"
              className={`w-[18px] h-[18px] transition-transform duration-[180ms] ease-out motion-reduce:transition-none ${
                isExpanded ? 'rotate-180 text-[#0F766E] dark:text-teal-400' : ''
              }`}
              strokeWidth={1.8}
            />
          </button>
        </div>
      </div>
    );
  };

  const bothFailed = knowledgeError && pendingError;

  const filterChips: Array<{ key: FilterKey; label: string; count: string }> = [
    { key: 'all', label: 'সব', count: allCountsReady ? toBnDigits(totalCount) : '…' },
    { key: 'auto', label: 'অটো স্টোর', count: knowledgeCountsReady ? toBnDigits(autoCount) : '…' },
    { key: 'taught', label: 'শেখানো', count: knowledgeCountsReady ? toBnDigits(taughtCount) : '…' },
    { key: 'pending', label: 'উত্তর বাকি', count: pendingCountsReady ? toBnDigits(pendingCount) : '…' },
  ];

  // One-line status (hidden while unknown during initial load — never flash wrong state)
  const showStatusLine = syncing || (statusResolved && !loadingOverview);
  const statusDotColor = syncing
    ? 'bg-[#F2A007]'
    : xadikConnected
      ? 'bg-[#1E9E6A]'
      : 'bg-[#F2A007]';
  const statusText = syncing
    ? 'সিঙ্ক হচ্ছে…'
    : xadikConnected
      ? 'XADIK সংযুক্ত'
      : 'XADIK সংযুক্ত নয়';

  const groupCardCls =
    'rounded-[14px] bg-white dark:bg-[#111827] border border-[#E7E2D6] dark:border-slate-800 overflow-hidden';

  return (
    <div className="kx-knowledge-font min-h-0">
      <div className="space-y-4">
        {/* [A] COMPACT HEADER ROW + [B] ONE-LINE STATUS (no box, no wrapper card) */}
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h1 className="text-[22px] leading-[30px] font-bold text-[#1C2B29] dark:text-white">
              জ্ঞান ভান্ডার
            </h1>
            <div className="min-h-[18px]">
              {showStatusLine && (
                <div className="inline-flex items-center gap-2 text-[13px] leading-[18px] font-medium text-[#5C6B68] dark:text-slate-400">
                  <span
                    aria-hidden="true"
                    className={`w-2 h-2 rounded-full shrink-0 ${statusDotColor}`}
                  />
                  <span>{statusText}</span>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => openCreateModal(e.currentTarget)}
            className="kx-kb-focus h-[48px] md:h-[44px] w-full md:w-auto px-4 rounded-[10px] bg-[#0F766E] hover:bg-[#0B5F57] active:scale-[0.99] text-white text-[14px] leading-[20px] font-semibold inline-flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 motion-reduce:transition-none cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={2.2} />
            <span>নতুন শেখান</span>
          </button>
        </header>

        {/* [C] TOOLBAR — hidden in quiet zero-state when there is nothing to filter/search */}
        {(() => {
          const isQuietZeroState =
            !loadingKnowledge &&
            !loadingPending &&
            !knowledgeError &&
            !pendingError &&
            totalCount === 0 &&
            !isSearching;
          if (isQuietZeroState) {
            return (
              <div className={`${groupCardCls} px-4 py-8 text-center text-[14px] leading-[22px] text-[#5C6B68] dark:text-slate-400`}>
                এখনো কোনো তথ্য শেখানো হয়নি
              </div>
            );
          }
          return (
            <>
              <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                <div className="relative flex-1 min-w-0 lg:min-w-[260px] lg:max-w-[420px]">
                  <Search
                    aria-hidden="true"
                    className="w-[18px] h-[18px] text-[#8A9794] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={1.8}
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="প্রশ্ন বা উত্তর খুঁজুন"
                    aria-label="জ্ঞান খুঁজুন"
                    className={`kx-kb-focus w-full h-[44px] pl-10 ${
                      searchInput ? 'pr-10' : 'pr-3.5'
                    } rounded-[10px] border border-[#E7E2D6] dark:border-slate-700 bg-white dark:bg-[#111827] text-[15px] leading-[22px] text-[#1C2B29] dark:text-slate-100 placeholder:text-[#8A9794] dark:placeholder:text-slate-500 focus:outline-none focus:border-[#0F766E] focus:ring-[3px] focus:ring-[#0F766E]/15 transition-colors`}
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        searchInputRef.current?.focus();
                      }}
                      aria-label="খোঁজ মুছুন"
                      title="খোঁজ মুছুন"
                      className="kx-kb-focus w-10 h-10 rounded-[10px] flex items-center justify-center text-[#5C6B68] hover:text-[#1C2B29] dark:text-slate-400 dark:hover:text-white absolute right-1 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      <X className="w-4 h-4" strokeWidth={1.8} />
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0 flex-1">
                  {/* Four required filter chips */}
                  <div className="kx-kb-no-scrollbar flex items-center gap-2 overflow-x-auto flex-nowrap min-w-0">
                    {filterChips.map((chip) => {
                      const isActive = activeFilter === chip.key;
                      return (
                        <button
                          key={chip.key}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => setActiveFilter(chip.key)}
                          className={`kx-kb-focus h-[40px] sm:h-[36px] px-3.5 rounded-full text-[13px] leading-[18px] font-semibold shrink-0 whitespace-nowrap transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#0F766E] text-white border border-transparent'
                              : 'bg-white dark:bg-[#111827] text-[#1C2B29] dark:text-slate-200 border border-[#E7E2D6] dark:border-slate-700 hover:bg-[#FFF9EC] dark:hover:bg-slate-800'
                          }`}
                        >
                          {chip.label} {chip.count}
                        </button>
                      );
                    })}
                  </div>

                  {/* Existing category filter preserved as one compact select */}
                  <div className="flex items-center gap-2 shrink-0 sm:ml-auto">
                    <label
                      htmlFor="knowledge-category-filter"
                      className="text-[13px] leading-[18px] font-semibold text-[#5C6B68] dark:text-slate-400 whitespace-nowrap"
                    >
                      বিভাগ
                    </label>
                    <select
                      id="knowledge-category-filter"
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      className="kx-kb-focus h-[44px] sm:h-[36px] px-3 rounded-[10px] border border-[#E7E2D6] dark:border-slate-700 bg-white dark:bg-[#111827] text-[13px] font-semibold text-[#1C2B29] dark:text-slate-100 focus:outline-none focus:border-[#0F766E] focus:ring-[3px] focus:ring-[#0F766E]/15 cursor-pointer"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Search no-results compact line */}
              {isSearching && !loadingKnowledge && !loadingPending && totalMatches === 0 && !bothFailed && (
                <div className="py-6 text-center text-[14px] leading-[20px] font-medium text-[#5C6B68] dark:text-slate-400">
                  কিছু পাওয়া যায়নি
                </div>
              )}
            </>
          );
        })()}

        {/* Full load failure card */}
        {bothFailed ? (
          <div
            role="alert"
            className={`${groupCardCls} p-5 flex flex-wrap items-center justify-between gap-3`}
          >
            <span className="text-[14px] leading-[20px] font-medium text-[#1C2B29] dark:text-slate-100">
              তথ্য লোড হয়নি
            </span>
            <button
              type="button"
              onClick={() => {
                void loadKnowledge(true);
                void loadPending();
              }}
              className="kx-kb-focus text-[14px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        ) : !loadingKnowledge && !loadingPending && !knowledgeError && !pendingError && totalCount === 0 && !isSearching ? null : (
          <div className="space-y-3">
            {/* [D] GROUP 1: অটো স্টোর জ্ঞান */}
            {showAutoGroup && (
              <section className={groupCardCls}>
                <button
                  id="kb-group-auto-btn"
                  type="button"
                  aria-expanded={isGroupOpen('auto')}
                  aria-controls="kb-group-auto-body"
                  onClick={() => toggleGroup('auto')}
                  className="kx-kb-focus w-full h-[56px] px-3 sm:px-4 flex items-center justify-between gap-3 text-left bg-white dark:bg-[#111827] md:hover:bg-[#FFF9EC] dark:md:hover:bg-slate-800/45 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-[10px] bg-[#E6F4F1] dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0"
                    >
                      <Store className="w-[18px] h-[18px]" strokeWidth={1.8} />
                    </span>
                    <span className="text-[16px] leading-[24px] font-semibold text-[#1C2B29] dark:text-white truncate">
                      অটো স্টোর জ্ঞান
                    </span>
                    <span className="text-[13px] leading-[18px] font-semibold text-[#5C6B68] dark:text-slate-400 shrink-0 tabular-nums">
                      {knowledgeCountsReady ? toBnDigits(autoCount) : '…'}
                    </span>
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`w-[18px] h-[18px] text-[#5C6B68] dark:text-slate-400 shrink-0 transition-transform duration-[180ms] ease-out motion-reduce:transition-none ${
                      isGroupOpen('auto') ? 'rotate-180' : ''
                    }`}
                    strokeWidth={1.8}
                  />
                </button>

                <AccordionBody
                  open={isGroupOpen('auto')}
                  id="kb-group-auto-body"
                  labelledBy="kb-group-auto-btn"
                >
                  <div className="border-t border-[#EFEADF] dark:border-slate-800">
                    {loadingKnowledge ? (
                      renderSkeletonRows()
                    ) : knowledgeError ? (
                      <div className="px-4 py-5 flex flex-wrap items-center justify-between gap-2 text-[14px]">
                        <span className="text-[#5C6B68] dark:text-slate-400">তথ্য লোড হয়নি</span>
                        <button
                          type="button"
                          onClick={() => void loadKnowledge(true)}
                          className="kx-kb-focus font-semibold text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
                        >
                          আবার চেষ্টা করুন
                        </button>
                      </div>
                    ) : visibleAuto.length === 0 ? (
                      <div className="px-4 py-5 text-center text-[14px] leading-[20px] font-medium text-[#5C6B68] dark:text-slate-400">
                        {isSearching ? 'কিছু পাওয়া যায়নি' : 'এখনো অটো জ্ঞান নেই'}
                      </div>
                    ) : (
                      <div className="divide-y divide-[#EFEADF] dark:divide-slate-800">
                        {visibleAuto.map((item) => renderKnowledgeRow(item, 'auto'))}
                      </div>
                    )}
                  </div>
                </AccordionBody>
              </section>
            )}

            {/* [E] GROUP 2: শেখানো জ্ঞান */}
            {showTaughtGroup && (
              <section className={groupCardCls}>
                <button
                  id="kb-group-taught-btn"
                  type="button"
                  aria-expanded={isGroupOpen('taught')}
                  aria-controls="kb-group-taught-body"
                  onClick={() => toggleGroup('taught')}
                  className="kx-kb-focus w-full h-[56px] px-3 sm:px-4 flex items-center justify-between gap-3 text-left bg-white dark:bg-[#111827] md:hover:bg-[#FFF9EC] dark:md:hover:bg-slate-800/45 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-[10px] bg-[#E6F4F1] dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0"
                    >
                      <BookOpen className="w-[18px] h-[18px]" strokeWidth={1.8} />
                    </span>
                    <span className="text-[16px] leading-[24px] font-semibold text-[#1C2B29] dark:text-white truncate">
                      শেখানো জ্ঞান
                    </span>
                    <span className="text-[13px] leading-[18px] font-semibold text-[#5C6B68] dark:text-slate-400 shrink-0 tabular-nums">
                      {knowledgeCountsReady ? toBnDigits(taughtCount) : '…'}
                    </span>
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`w-[18px] h-[18px] text-[#5C6B68] dark:text-slate-400 shrink-0 transition-transform duration-[180ms] ease-out motion-reduce:transition-none ${
                      isGroupOpen('taught') ? 'rotate-180' : ''
                    }`}
                    strokeWidth={1.8}
                  />
                </button>

                <AccordionBody
                  open={isGroupOpen('taught')}
                  id="kb-group-taught-body"
                  labelledBy="kb-group-taught-btn"
                >
                  <div className="border-t border-[#EFEADF] dark:border-slate-800">
                    {loadingKnowledge ? (
                      renderSkeletonRows()
                    ) : knowledgeError ? (
                      <div className="px-4 py-5 flex flex-wrap items-center justify-between gap-2 text-[14px]">
                        <span className="text-[#5C6B68] dark:text-slate-400">তথ্য লোড হয়নি</span>
                        <button
                          type="button"
                          onClick={() => void loadKnowledge(true)}
                          className="kx-kb-focus font-semibold text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
                        >
                          আবার চেষ্টা করুন
                        </button>
                      </div>
                    ) : visibleTaught.length === 0 ? (
                      <div className="px-4 py-5 flex flex-wrap items-center justify-center gap-3 text-[14px] leading-[20px] font-medium text-[#5C6B68] dark:text-slate-400">
                        <span>{isSearching ? 'কিছু পাওয়া যায়নি' : 'এখনো কিছু শেখানো হয়নি'}</span>
                        {!isSearching && (
                          <button
                            type="button"
                            onClick={(e) => openCreateModal(e.currentTarget)}
                            className="kx-kb-focus text-[14px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
                          >
                            নতুন শেখান
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="divide-y divide-[#EFEADF] dark:divide-slate-800">
                        {visibleTaught.map((item) => renderKnowledgeRow(item, 'taught'))}
                      </div>
                    )}
                  </div>
                </AccordionBody>
              </section>
            )}

            {/* [F] GROUP 3: উত্তর বাকি */}
            {showPendingGroup && (
              <section className={groupCardCls}>
                <button
                  id="kb-group-pending-btn"
                  type="button"
                  aria-expanded={isGroupOpen('pending')}
                  aria-controls="kb-group-pending-body"
                  onClick={() => toggleGroup('pending')}
                  className="kx-kb-focus w-full h-[56px] px-3 sm:px-4 flex items-center justify-between gap-3 text-left bg-white dark:bg-[#111827] md:hover:bg-[#FFF9EC] dark:md:hover:bg-slate-800/45 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-[10px] bg-[#E6F4F1] dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0"
                    >
                      <MessageCircleQuestion className="w-[18px] h-[18px]" strokeWidth={1.8} />
                    </span>
                    <span className="text-[16px] leading-[24px] font-semibold text-[#1C2B29] dark:text-white truncate">
                      উত্তর বাকি
                    </span>
                    <span className="text-[13px] leading-[18px] font-semibold text-[#5C6B68] dark:text-slate-400 shrink-0 tabular-nums">
                      {pendingCountsReady ? toBnDigits(pendingCount) : '…'}
                    </span>
                  </span>
                  <span className="flex items-center gap-2.5 shrink-0">
                    {pendingCountsReady && pendingCount > 0 && (
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full bg-[#F2A007] shrink-0"
                      />
                    )}
                    <ChevronDown
                      aria-hidden="true"
                      className={`w-[18px] h-[18px] text-[#5C6B68] dark:text-slate-400 transition-transform duration-[180ms] ease-out motion-reduce:transition-none ${
                        isGroupOpen('pending') ? 'rotate-180' : ''
                      }`}
                      strokeWidth={1.8}
                    />
                  </span>
                </button>

                <AccordionBody
                  open={isGroupOpen('pending')}
                  id="kb-group-pending-body"
                  labelledBy="kb-group-pending-btn"
                >
                  <div className="border-t border-[#EFEADF] dark:border-slate-800">
                    {loadingPending ? (
                      renderSkeletonRows()
                    ) : pendingError ? (
                      <div className="px-4 py-5 flex flex-wrap items-center justify-between gap-2 text-[14px]">
                        <span className="text-[#5C6B68] dark:text-slate-400">তথ্য লোড হয়নি</span>
                        <button
                          type="button"
                          onClick={() => void loadPending()}
                          className="kx-kb-focus font-semibold text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
                        >
                          আবার চেষ্টা করুন
                        </button>
                      </div>
                    ) : visiblePending.length === 0 ? (
                      <div className="px-4 py-5 text-center text-[14px] leading-[20px] font-medium text-[#5C6B68] dark:text-slate-400">
                        {isSearching ? 'কিছু পাওয়া যায়নি' : 'উত্তর বাকি নেই'}
                      </div>
                    ) : (
                      <div className="divide-y divide-[#EFEADF] dark:divide-slate-800">
                        {visiblePending.map((item) => renderPendingRow(item))}
                      </div>
                    )}
                  </div>
                </AccordionBody>
              </section>
            )}
          </div>
        )}
      </div>

      {/* ADD / TEACH / EDIT MODAL (Desktop centred) / BOTTOM SHEET (Mobile) */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[160] bg-[#1C2B29]/45 flex items-end md:items-center justify-center md:p-4"
          onClick={closeModal}
        >
          <div
            ref={modalBoxRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="kb-modal-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => trapTabFocus(e, modalBoxRef.current)}
            className="w-full md:max-w-[560px] max-h-[92vh] overflow-y-auto rounded-t-[16px] md:rounded-[16px] bg-white dark:bg-[#111827] shadow-[0_16px_40px_rgba(28,43,41,0.16)] p-4 md:p-5"
          >
            {/* Mobile drag handle */}
            <div
              aria-hidden="true"
              className="w-10 h-1 rounded-full bg-[#E7E2D6] dark:bg-slate-700 mx-auto mb-3 md:hidden"
            />

            <div className="flex items-center justify-between gap-3 mb-4">
              <h2
                id="kb-modal-title"
                className="text-[18px] leading-[26px] font-bold text-[#1C2B29] dark:text-white"
              >
                {modalMode === 'edit'
                  ? 'সম্পাদনা'
                  : modalMode === 'pending'
                    ? 'উত্তর শেখান'
                    : 'নতুন শেখান'}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                disabled={saving}
                aria-label="বন্ধ করুন"
                title="বন্ধ করুন"
                className="kx-kb-focus w-10 h-10 rounded-[10px] flex items-center justify-center text-[#5C6B68] hover:bg-[#FFF9EC] hover:text-[#1C2B29] dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer disabled:opacity-50"
              >
                <X className="w-[18px] h-[18px]" strokeWidth={1.8} />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label
                  htmlFor="kb-question-input"
                  className="block text-[13px] leading-[18px] font-semibold text-[#1C2B29] dark:text-slate-100 mb-1.5"
                >
                  প্রশ্ন
                </label>
                <input
                  ref={questionFieldRef}
                  id="kb-question-input"
                  type="text"
                  value={questionDraft}
                  onChange={(e) => {
                    setQuestionDraft(e.target.value);
                    if (fieldErrors.question) {
                      setFieldErrors((p) => ({ ...p, question: undefined }));
                    }
                  }}
                  placeholder={modalMode === 'create' ? 'কাস্টমার যা জিজ্ঞেস করতে পারে' : undefined}
                  className={`w-full h-[48px] px-3.5 rounded-[10px] border bg-white dark:bg-[#0B1120] text-[15px] leading-[22px] text-[#1C2B29] dark:text-slate-100 placeholder:text-[#8A9794] dark:placeholder:text-slate-500 focus:outline-none focus:ring-[3px] transition-colors ${
                    fieldErrors.question
                      ? 'border-[#C0392B] focus:border-[#C0392B] focus:ring-[#C0392B]/15'
                      : 'border-[#E7E2D6] dark:border-slate-700 focus:border-[#0F766E] focus:ring-[#0F766E]/15'
                  }`}
                />
                {fieldErrors.question && (
                  <p className="mt-1 text-[13px] text-[#C0392B]">{fieldErrors.question}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="kb-answer-input"
                  className="block text-[13px] leading-[18px] font-semibold text-[#1C2B29] dark:text-slate-100 mb-1.5"
                >
                  উত্তর
                </label>
                <textarea
                  ref={answerFieldRef}
                  id="kb-answer-input"
                  rows={4}
                  value={answerDraft}
                  onChange={(e) => {
                    setAnswerDraft(e.target.value);
                    if (fieldErrors.answer) {
                      setFieldErrors((p) => ({ ...p, answer: undefined }));
                    }
                  }}
                  placeholder={modalMode === 'create' ? 'বট যা উত্তর দেবে' : undefined}
                  className={`w-full min-h-[120px] px-3.5 py-3 rounded-[10px] border bg-white dark:bg-[#0B1120] text-[15px] leading-[1.6] text-[#1C2B29] dark:text-slate-100 placeholder:text-[#8A9794] dark:placeholder:text-slate-500 focus:outline-none focus:ring-[3px] resize-y transition-colors ${
                    fieldErrors.answer
                      ? 'border-[#C0392B] focus:border-[#C0392B] focus:ring-[#C0392B]/15'
                      : 'border-[#E7E2D6] dark:border-slate-700 focus:border-[#0F766E] focus:ring-[#0F766E]/15'
                  }`}
                />
                {fieldErrors.answer && (
                  <p className="mt-1 text-[13px] text-[#C0392B]">{fieldErrors.answer}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="kb-category-select"
                  className="block text-[13px] leading-[18px] font-semibold text-[#1C2B29] dark:text-slate-100 mb-1.5"
                >
                  বিভাগ
                </label>
                <select
                  id="kb-category-select"
                  value={categoryDraft}
                  onChange={(e) => setCategoryDraft(e.target.value)}
                  className="w-full h-[48px] px-3.5 rounded-[10px] border border-[#E7E2D6] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[15px] leading-[22px] text-[#1C2B29] dark:text-slate-100 focus:outline-none focus:border-[#0F766E] focus:ring-[3px] focus:ring-[#0F766E]/15"
                >
                  {CATEGORIES.filter((c) => c.key !== 'all').map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="kb-tags-input"
                  className="block text-[13px] leading-[18px] font-semibold text-[#1C2B29] dark:text-slate-100 mb-1.5"
                >
                  কিওয়ার্ড
                </label>
                <input
                  id="kb-tags-input"
                  type="text"
                  value={tagsDraft}
                  onChange={(e) => setTagsDraft(e.target.value)}
                  className="w-full h-[48px] px-3.5 rounded-[10px] border border-[#E7E2D6] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[15px] leading-[22px] text-[#1C2B29] dark:text-slate-100 focus:outline-none focus:border-[#0F766E] focus:ring-[3px] focus:ring-[#0F766E]/15"
                />
              </div>

              <div className="flex items-center justify-between gap-4 min-h-[44px]">
                <label
                  htmlFor="kb-enabled-switch"
                  className="text-[14px] font-semibold text-[#1C2B29] dark:text-slate-100 cursor-pointer select-none"
                >
                  সক্রিয়
                </label>
                <button
                  id="kb-enabled-switch"
                  type="button"
                  role="switch"
                  aria-checked={enabledDraft}
                  aria-label="সক্রিয়"
                  onClick={() => setEnabledDraft((v) => !v)}
                  className={`kx-kb-focus relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer ${
                    enabledDraft ? 'bg-[#0F766E]' : 'bg-[#D8D2C4] dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white transition-transform duration-150 motion-reduce:transition-none ${
                      enabledDraft ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {formError && (
                <p role="alert" className="text-[13px] font-medium text-[#C0392B]">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="kx-kb-focus h-[44px] px-[18px] rounded-[10px] border border-[#E7E2D6] dark:border-slate-700 bg-white dark:bg-[#111827] text-[14px] font-semibold text-[#1C2B29] dark:text-slate-200 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="kx-kb-focus h-[44px] px-5 rounded-[10px] bg-[#0F766E] hover:bg-[#0B5F57] active:scale-[0.99] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{saving ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION DIALOG */}
      {confirmDeleteItem && (
        <div
          className="fixed inset-0 z-[170] bg-[#1C2B29]/45 flex items-center justify-center p-4"
          onClick={closeDeleteDialog}
        >
          <div
            ref={deleteBoxRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="kb-delete-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => trapTabFocus(e, deleteBoxRef.current)}
            className="w-full max-w-[400px] rounded-[16px] bg-white dark:bg-[#111827] shadow-[0_16px_40px_rgba(28,43,41,0.16)] p-5 space-y-4"
          >
            <div className="space-y-1.5">
              <h2
                id="kb-delete-title"
                className="text-[17px] leading-[24px] font-bold text-[#1C2B29] dark:text-white"
              >
                এই জ্ঞানটি মুছে ফেলবেন?
              </h2>
              <p className="text-[14px] leading-[20px] text-[#5C6B68] dark:text-slate-400 truncate">
                {confirmDeleteItem.title}
              </p>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                ref={deleteCancelBtnRef}
                type="button"
                onClick={closeDeleteDialog}
                disabled={Boolean(deletingId)}
                className="kx-kb-focus h-[44px] px-[18px] rounded-[10px] border border-[#E7E2D6] dark:border-slate-700 bg-white dark:bg-[#111827] text-[14px] font-semibold text-[#1C2B29] dark:text-slate-200 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={Boolean(deletingId)}
                className="kx-kb-focus h-[44px] px-5 rounded-[10px] bg-[#C0392B] hover:bg-[#A93226] active:scale-[0.99] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {deletingId && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>মুছে ফেলুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ONE-LINE TOAST */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[180] px-4 py-2.5 rounded-[10px] shadow-[0_16px_40px_rgba(28,43,41,0.16)] text-[14px] leading-[20px] font-medium text-white whitespace-nowrap max-w-[calc(100vw-32px)] truncate ${
            toast.isError ? 'bg-[#C0392B]' : 'bg-[#1C2B29]'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
};
