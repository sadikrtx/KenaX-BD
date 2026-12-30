import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AiBrainConfig, ChatBotUnansweredItem } from '../../../types';
import {
  resolveUnansweredItemApi,
  saveChatBotKnowledgeItem,
} from '../../../lib/chatBotApiClient';
import { readXadikHandshakeSnapshot } from '../../../lib/aiStatusSnapshot';
import {
  emitUnansweredTruthUpdated,
  fetchActiveUnansweredTruth,
  readDismissedUnansweredIds,
  writeDismissedUnansweredIds,
} from '../../../lib/chatBotUnansweredTruth';

interface ChatBotUnansweredPanelProps {
  fallbackMessage: string;
  whatsappNumber: string;
  onChangeFallbackMessage: (next: string) => void;
  onSaveFallbackMessage: () => Promise<void>;
  savingFallback: boolean;
  onOpenConversation: (conversationId: string) => void;
  activeBrain?: AiBrainConfig | null;
  storeName?: string;
  loadingOverview?: boolean;
  onUnansweredCountChange?: (count: number) => void;
}

type StatusFilter = 'all' | 'new' | 'seen';
type SortOrder = 'newest' | 'oldest';

const PAGE_SIZE = 30;

// Session-scoped draft & seen persistence across subtab switches (NEVER auto-saved to knowledge)
const sessionDrafts = new Map<string, string>();
const sessionSeenIds = new Set<string>();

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

function formatRelativeBn(iso?: string): string {
  if (!iso) return 'এইমাত্র';
  const d = new Date(iso);
  const ts = d.getTime();
  if (Number.isNaN(ts)) return 'এইমাত্র';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return 'এইমাত্র';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${toBnDigits(diffMin)} মিনিট আগে`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${toBnDigits(diffHr)} ঘণ্টা আগে`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'গতকাল';
  if (diffDay <= 7) return `${toBnDigits(diffDay)} দিন আগে`;
  return `${toBnDigits(d.getDate())} ${BN_MONTHS[d.getMonth()] || ''} ${toBnDigits(d.getFullYear())}`.trim();
}

// Shared dismissed helpers live in lib/chatBotUnansweredTruth.ts

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

const AutoGrowTextarea: React.FC<{
  id?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  disabled?: boolean;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}> = ({ id, value, onChange, placeholder, disabled = false, textareaRef }) => {
  const localRef = useRef<HTMLTextAreaElement | null>(null);
  const resolvedRef = textareaRef || localRef;

  useEffect(() => {
    const el = resolvedRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextH = Math.min(200, Math.max(88, el.scrollHeight));
    el.style.height = `${nextH}px`;
  }, [value, resolvedRef]);

  return (
    <textarea
      ref={resolvedRef}
      id={id}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={3}
      className="w-full min-h-[88px] max-h-[200px] overflow-y-auto p-3 rounded-[10px] border border-[#E7E0CF] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[14.5px] leading-[1.55] font-normal text-[#1F2937] dark:text-slate-100 placeholder:text-[#6B7280] dark:placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 disabled:opacity-60 resize-none transition-colors"
    />
  );
};

export const ChatBotUnansweredPanel: React.FC<ChatBotUnansweredPanelProps> = ({
  fallbackMessage,
  onChangeFallbackMessage,
  onSaveFallbackMessage,
  savingFallback,
  activeBrain,
  storeName = 'KenaX BD',
  loadingOverview = false,
  onUnansweredCountChange,
}) => {
  const xadikSnapshot = useMemo(() => readXadikHandshakeSnapshot(), []);

  const [items, setItems] = useState<ChatBotUnansweredItem[]>([]);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => readDismissedUnansweredIds());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [fallbackOpen, setFallbackOpen] = useState(false);

  // Controls
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 220);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  // Row interaction state (ZERO open on initial load, strictly 1 open at a time)
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [draftVersion, setDraftVersion] = useState(0);
  const [seenVersion, setSeenVersion] = useState(0);

  // Busy & modal states
  const [teachingId, setTeachingId] = useState<string | null>(null);
  const [bulkTeachOpen, setBulkTeachOpen] = useState(false);
  const [bulkTeaching, setBulkTeaching] = useState(false);
  const [bulkDismissOpen, setBulkDismissOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ChatBotUnansweredItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Guard against duplicate knowledge creation if a retry runs after save succeeds
  const taughtKnowledgeIdRef = useRef<Record<string, string>>({});

  // Single toast slot
  const [toast, setToast] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const expandedTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const expandedRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const deleteCancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const bulkDismissCancelBtnRef = useRef<HTMLButtonElement | null>(null);

  const showToast = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ text, kind });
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

  const getDraft = useCallback((id: string) => sessionDrafts.get(id) || '', []);
  const setDraft = useCallback((id: string, value: string) => {
    if (value) sessionDrafts.set(id, value);
    else sessionDrafts.delete(id);
    setDraftVersion((v) => v + 1);
  }, []);

  const clearDraft = useCallback((id: string) => {
    sessionDrafts.delete(id);
    setDraftVersion((v) => v + 1);
  }, []);

  const markSeen = useCallback((id: string) => {
    if (!sessionSeenIds.has(id)) {
      sessionSeenIds.add(id);
      setSeenVersion((v) => v + 1);
    }
  }, []);

  const fetchList = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setLoadError(false);
    try {
      // Single source of truth: open, non-test, non-dismissed
      const openReal = await fetchActiveUnansweredTruth();
      setItems(openReal);
      setDismissedIds(readDismissedUnansweredIds());
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev;
        const validSet = new Set(openReal.map((u) => u.id));
        const next = new Set<string>();
        prev.forEach((id) => {
          if (validSet.has(id)) next.add(id);
        });
        return next;
      });
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchList(false);
  }, [fetchList]);

  // Real active items (excluding test & dismissed)
  const activeItems = useMemo(
    () => items.filter((u) => !dismissedIds.has(u.id) && !u.isTest && u.status === 'open'),
    [items, dismissedIds]
  );

  // Keep parent subtab badge, Knowledge tab, and Bot Orders strip synchronized truthfully
  useEffect(() => {
    if (!loading && !loadError) {
      onUnansweredCountChange?.(activeItems.length);
      emitUnansweredTruthUpdated(activeItems.length);
    }
  }, [activeItems.length, loading, loadError, onUnansweredCountChange]);

  // Filtered + sorted list (stable tie-breaker by original index)
  const query = debouncedSearch.trim().toLowerCase();
  const isFiltering = query.length > 0 || statusFilter !== 'all';

  const filteredItems = useMemo(() => {
    // Depend explicitly on seenVersion / draftVersion so filter & draft search update cleanly
    void seenVersion;
    void draftVersion;

    const indexed = activeItems.map((item, idx) => ({ item, idx }));
    const matched = indexed.filter(({ item }) => {
      const seen = sessionSeenIds.has(item.id);
      if (statusFilter === 'new' && seen) return false;
      if (statusFilter === 'seen' && !seen) return false;
      if (query) {
        const qText = (item.question || '').toLowerCase();
        const dText = (sessionDrafts.get(item.id) || '').toLowerCase();
        if (!qText.includes(query) && !dText.includes(query)) return false;
      }
      return true;
    });

    matched.sort((a, b) => {
      const ta = new Date(a.item.createdAt || 0).getTime() || 0;
      const tb = new Date(b.item.createdAt || 0).getTime() || 0;
      if (ta !== tb) return sortOrder === 'newest' ? tb - ta : ta - tb;
      return a.idx - b.idx;
    });

    return matched.map((m) => m.item);
  }, [activeItems, statusFilter, query, sortOrder, seenVersion, draftVersion]);

  const displayedItems = useMemo(
    () => filteredItems.slice(0, visibleLimit),
    [filteredItems, visibleLimit]
  );
  const hasMore = filteredItems.length > displayedItems.length;

  // Select-all indeterminate state
  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((u) => selectedIds.has(u.id));
  const someFilteredSelected =
    filteredItems.some((u) => selectedIds.has(u.id)) && !allFilteredSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  // Clear selection & collapse on search/filter change (keep drafts!)
  const handleSearchChange = (next: string) => {
    setSearchInput(next);
    setExpandedId(null);
    setSelectedIds(new Set());
    setVisibleLimit(PAGE_SIZE);
  };

  const handleFilterChange = (next: StatusFilter) => {
    setStatusFilter(next);
    setExpandedId(null);
    setSelectedIds(new Set());
    setVisibleLimit(PAGE_SIZE);
  };

  const handleSortChange = (next: SortOrder) => {
    setSortOrder(next);
    setExpandedId(null);
    // Selection intentionally preserved on sort change
  };

  const toggleExpand = (id: string) => {
    setExpandedId((prev) => {
      const next = prev === id ? null : id;
      if (next) {
        markSeen(next);
        window.setTimeout(() => {
          expandedRowRefs.current[next]?.scrollIntoView({
            behavior: 'smooth',
            block: 'nearest',
          });
          expandedTextareaRef.current?.focus({ preventScroll: true });
        }, 120);
      }
      return next;
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map((u) => u.id)));
    }
  };

  // Focus & Escape for dialogs
  useEffect(() => {
    if (deleteTarget) {
      window.setTimeout(() => deleteCancelBtnRef.current?.focus(), 30);
    } else if (bulkDismissOpen) {
      window.setTimeout(() => bulkDismissCancelBtnRef.current?.focus(), 30);
    }
  }, [deleteTarget, bulkDismissOpen]);

  useEffect(() => {
    if (!deleteTarget && !bulkDismissOpen && !bulkTeachOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (deleteTarget && !deleting) setDeleteTarget(null);
        else if (bulkDismissOpen) setBulkDismissOpen(false);
        else if (bulkTeachOpen && !bulkTeaching) setBulkTeachOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteTarget, deleting, bulkDismissOpen, bulkTeachOpen, bulkTeaching]);

  // Core single teach path (owner explicit tap only — NEVER auto-saved)
  const teachSingleItem = useCallback(
    async (item: ChatBotUnansweredItem, answerRaw: string): Promise<void> => {
      const trimmed = answerRaw.trim();
      if (!trimmed) throw new Error('EMPTY_ANSWER');

      const existingKbId = taughtKnowledgeIdRef.current[item.id];
      if (!existingKbId) {
        const kbRes = await saveChatBotKnowledgeItem({
          title: item.question,
          content: trimmed,
          category: 'general',
          enabled: true,
        });
        if (kbRes?.item?.id) {
          taughtKnowledgeIdRef.current[item.id] = kbRes.item.id;
        }
      }

      await resolveUnansweredItemApi(item.id, trimmed, item.question);
      delete taughtKnowledgeIdRef.current[item.id];
    },
    []
  );

  const handleSingleTeach = async (item: ChatBotUnansweredItem) => {
    if (teachingId) return;
    const answer = getDraft(item.id).trim();
    if (!answer) return;

    setTeachingId(item.id);
    try {
      await teachSingleItem(item, answer);

      // Compute next item in current visible list order for smooth teach-and-next
      const idx = filteredItems.findIndex((u) => u.id === item.id);
      const nextItem =
        idx >= 0
          ? filteredItems[idx + 1] || filteredItems[idx - 1] || null
          : null;

      clearDraft(item.id);
      setItems((prev) => prev.filter((u) => u.id !== item.id));
      setSelectedIds((prev) => {
        if (!prev.has(item.id)) return prev;
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      if (nextItem) {
        markSeen(nextItem.id);
        setExpandedId(nextItem.id);
        window.setTimeout(() => {
          expandedTextareaRef.current?.focus({ preventScroll: true });
        }, 80);
      } else {
        setExpandedId(null);
      }
      showToast('শেখানো হয়েছে', 'ok');
    } catch {
      showToast('হয়নি, আবার চেষ্টা করুন', 'err');
    } finally {
      setTeachingId(null);
    }
  };

  // Dismiss (no backend dismiss route exists — persisted safely client-side without touching knowledge or server records)
  const applyDismiss = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const nextDismissed = new Set(dismissedIds);
      ids.forEach((id) => {
        nextDismissed.add(id);
        sessionDrafts.delete(id);
      });
      writeDismissedUnansweredIds(nextDismissed);
      setDismissedIds(nextDismissed);
      setDraftVersion((v) => v + 1);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      setExpandedId((prev) => (prev && ids.includes(prev) ? null : prev));
    },
    [dismissedIds]
  );

  const handleSingleDismiss = (item: ChatBotUnansweredItem) => {
    applyDismiss([item.id]);
    showToast('বাদ দেওয়া হয়েছে', 'ok');
  };

  const handleConfirmBulkDismiss = () => {
    const ids = Array.from(selectedIds);
    setBulkDismissOpen(false);
    applyDismiss(ids);
    showToast('বাদ দেওয়া হয়েছে', 'ok');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      applyDismiss([deleteTarget.id]);
      setDeleteTarget(null);
      showToast('বাদ দেওয়া হয়েছে', 'ok');
    } finally {
      setDeleting(false);
    }
  };

  // Selected items list for bulk teach modal
  const selectedItemsList = useMemo(
    () => filteredItems.filter((u) => selectedIds.has(u.id)),
    [filteredItems, selectedIds]
  );

  const hasAnyBulkAnswer = useMemo(() => {
    void draftVersion;
    return selectedItemsList.some((u) => (sessionDrafts.get(u.id) || '').trim().length > 0);
  }, [selectedItemsList, draftVersion]);

  const handleBulkTeachSubmit = async () => {
    if (bulkTeaching) return;
    const answered = selectedItemsList
      .map((item) => ({ item, answer: (sessionDrafts.get(item.id) || '').trim() }))
      .filter((entry) => entry.answer.length > 0);

    if (answered.length === 0) return;

    setBulkTeaching(true);
    const succeededIds: string[] = [];
    let anyFailed = false;

    for (const { item, answer } of answered) {
      try {
        await teachSingleItem(item, answer);
        succeededIds.push(item.id);
        sessionDrafts.delete(item.id);
      } catch {
        anyFailed = true;
      }
    }

    if (succeededIds.length > 0) {
      const doneSet = new Set(succeededIds);
      setItems((prev) => prev.filter((u) => !doneSet.has(u.id)));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        succeededIds.forEach((id) => next.delete(id));
        return next;
      });
      setExpandedId((prev) => (prev && doneSet.has(prev) ? null : prev));
      setDraftVersion((v) => v + 1);
    }

    setBulkTeaching(false);

    if (anyFailed) {
      showToast('হয়নি, আবার চেষ্টা করুন', 'err');
    } else {
      const allSelectedAnswered = succeededIds.length === selectedItemsList.length;
      if (allSelectedAnswered) setBulkTeachOpen(false);
      showToast(`${toBnDigits(succeededIds.length)}টি শেখানো হয়েছে`, 'ok');
    }
  };

  // Real one-line status derivation
  const engineName = activeBrain?.name || (xadikSnapshot?.isActiveBrain ? 'XADIK AI' : 'KenaX Built-in AI');
  const isUnknownStatus = loadingOverview && !activeBrain && !xadikSnapshot?.checked;
  const isConnected = activeBrain
    ? activeBrain.provider === 'xadik_ai'
      ? Boolean(activeBrain.isConnected)
      : activeBrain.provider !== 'off'
    : Boolean(xadikSnapshot?.connected);

  const statusDotCls = isUnknownStatus
    ? 'bg-[#F2A007]'
    : isConnected
      ? 'bg-[#0F766E]'
      : 'bg-[#9CA3AF]';
  const statusWord = isUnknownStatus
    ? 'যাচাই চলছে'
    : isConnected
      ? 'সংযুক্ত'
      : 'সংযোগ নেই';

  const hasSelection = selectedIds.size > 0;

  return (
    <div className="kx-unanswered-font transition-colors">
      <div
        className={`space-y-3.5 ${
          hasSelection ? 'pb-28 md:pb-4' : ''
        }`}
      >
        {/* 1. HEADER ROW */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <h1 className="text-[18px] font-semibold text-[#1F2937] dark:text-white leading-[1.35]">
                উত্তর হয়নি
              </h1>
              <span
                data-testid="unanswered-count-pill"
                className="inline-flex items-center justify-center px-2.5 py-[2px] rounded-full bg-[#F3F4F6] dark:bg-slate-800 text-[#1F2937] dark:text-slate-100 text-[12.5px] font-semibold leading-[1.35] tabular-nums shrink-0"
              >
                {loading || loadError ? '—' : `${toBnDigits(activeItems.length)}টি বাকি`}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void fetchList(true)}
              disabled={refreshing || loading}
              aria-label="রিফ্রেশ"
              title="রিফ্রেশ"
              className="h-9 px-3 rounded-[8px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] inline-flex items-center gap-1.5 text-[13px] font-medium text-[#6B7280] dark:text-slate-300 hover:bg-[#F9FAFB] dark:hover:bg-slate-800 hover:text-[#1F2937] dark:hover:text-white transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin motion-reduce:animate-none' : ''}`}
                strokeWidth={1.8}
              />
              <span className="hidden sm:inline">রিফ্রেশ</span>
            </button>
          </div>

          {/* 2. ONE-LINE READ-ONLY STATUS */}
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-[#6B7280] dark:text-slate-400 whitespace-nowrap overflow-hidden">
            <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${statusDotCls}`} />
            <span className="shrink-0">{statusWord}</span>
            <span aria-hidden="true" className="shrink-0">·</span>
            <span className="shrink-0">{engineName}</span>
            <span aria-hidden="true" className="shrink-0">·</span>
            <span className="truncate">{storeName}</span>
          </div>
        </div>

        {/* 3. SEARCH + FILTER + SORT TOOLBAR — hidden cleanly when count is 0 */}
        {(loading || activeItems.length > 0) && (
          <div className="flex flex-col md:flex-row md:items-center gap-2 pt-0.5">
            <div className="relative flex-1 min-w-0">
              <Search
                aria-hidden="true"
                className="w-[18px] h-[18px] text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                ref={searchRef}
                type="text"
                value={searchInput}
                disabled={loading}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="প্রশ্ন খুঁজুন"
                aria-label="প্রশ্ন খুঁজুন"
                className={`w-full h-[42px] pl-10 ${
                  searchInput ? 'pr-10' : 'pr-3'
                } rounded-[10px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] text-[14.5px] text-[#1F2937] dark:text-slate-100 placeholder:text-[#6B7280] dark:placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 disabled:opacity-60 transition-colors`}
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    handleSearchChange('');
                    searchRef.current?.focus();
                  }}
                  aria-label="নির্বাচন মুছুন"
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-[#6B7280] hover:text-[#1F2937] dark:hover:text-white absolute right-1 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 md:flex items-center gap-2 shrink-0">
              <div className="md:w-[172px]">
                <select
                  aria-label="অবস্থা"
                  value={statusFilter}
                  disabled={loading}
                  onChange={(e) => handleFilterChange(e.target.value as StatusFilter)}
                  className="w-full h-[42px] px-3 rounded-[10px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] text-[14px] font-medium text-[#1F2937] dark:text-slate-100 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 disabled:opacity-60 cursor-pointer"
                >
                  <option value="all">অবস্থা: সব</option>
                  <option value="new">নতুন</option>
                  <option value="seen">দেখা হয়েছে</option>
                </select>
              </div>

              <div className="md:w-[172px]">
                <select
                  aria-label="সাজান"
                  value={sortOrder}
                  disabled={loading}
                  onChange={(e) => handleSortChange(e.target.value as SortOrder)}
                  className="w-full h-[42px] px-3 rounded-[10px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] text-[14px] font-medium text-[#1F2937] dark:text-slate-100 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 disabled:opacity-60 cursor-pointer"
                >
                  <option value="newest">সাজান: নতুন আগে</option>
                  <option value="oldest">পুরনো আগে</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* 4. DESKTOP BULK BAR (only when >=1 selected) */}
        {hasSelection && (
          <div className="hidden md:flex items-center justify-between gap-3 rounded-[12px] bg-white dark:bg-[#111827] border border-[#E7E0CF] dark:border-slate-700 border-t-[3px] border-t-[#F2A007] px-[14px] py-[10px] shadow-[0_1px_2px_rgba(31,41,55,0.04)]">
            <span className="text-[14px] font-semibold text-[#1F2937] dark:text-white tabular-nums">
              {toBnDigits(selectedIds.size)}টি নির্বাচিত
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBulkTeachOpen(true)}
                className="h-[38px] px-4 rounded-[10px] bg-[#0F766E] hover:bg-[#0B5E57] text-white text-[14px] font-semibold cursor-pointer transition-colors"
              >
                একসাথে শেখান
              </button>
              <button
                type="button"
                onClick={() => setBulkDismissOpen(true)}
                className="h-[38px] px-3.5 rounded-[10px] border border-[#E7E0CF] dark:border-slate-700 bg-white dark:bg-[#111827] text-[#1F2937] dark:text-slate-200 hover:bg-[#E6F4F1] dark:hover:bg-slate-800 text-[14px] font-semibold cursor-pointer transition-colors"
              >
                বাদ দিন
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="h-[38px] px-2.5 text-[13.5px] font-medium text-[#6B7280] dark:text-slate-400 hover:text-[#1F2937] dark:hover:text-white cursor-pointer"
              >
                নির্বাচন মুছুন
              </button>
            </div>
          </div>
        )}

        {/* 5. MAIN BODY: LOADING / ERROR / EMPTY / LIST */}
        {loading ? (
          <div className="space-y-2 pt-1" aria-busy="true">
            {[0, 1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-[60px] rounded-[12px] bg-white dark:bg-[#111827] border border-[#E7E0CF] dark:border-slate-800 px-3.5 flex items-center gap-3"
              >
                <div className="w-[18px] h-[18px] rounded bg-slate-200 dark:bg-slate-700 shrink-0 animate-pulse motion-reduce:animate-none" />
                <div className="flex-1 space-y-2 min-w-0">
                  <div className="h-3.5 w-3/4 rounded bg-slate-200 dark:bg-slate-700 animate-pulse motion-reduce:animate-none" />
                  <div className="h-3 w-1/3 rounded bg-slate-100 dark:bg-slate-800 animate-pulse motion-reduce:animate-none" />
                </div>
              </div>
            ))}
            <p className="text-center text-[12.5px] font-medium text-[#6B7280] dark:text-slate-400 pt-1">
              লোড হচ্ছে…
            </p>
          </div>
        ) : loadError ? (
          <div className="py-12 px-4 text-center space-y-3">
            <AlertCircle
              aria-hidden="true"
              className="w-10 h-10 text-[#6B7280] dark:text-slate-400 mx-auto"
              strokeWidth={1.6}
            />
            <h2 className="text-[16px] font-semibold text-[#1F2937] dark:text-white">
              লোড হয়নি
            </h2>
            <button
              type="button"
              onClick={() => void fetchList(false)}
              className="h-[42px] px-5 rounded-[10px] border border-[#0F766E] text-[#0F766E] dark:text-teal-400 hover:bg-[#E6F4F1] dark:hover:bg-teal-950/30 text-[14px] font-semibold cursor-pointer transition-colors"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        ) : activeItems.length === 0 ? (
          <div className="rounded-[10px] border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#111827] py-9 px-4 text-center space-y-2">
            <CheckCircle2
              aria-hidden="true"
              className="w-7 h-7 text-[#0F766E] dark:text-teal-400 mx-auto"
              strokeWidth={1.75}
            />
            <div className="text-[14.5px] font-semibold text-[#1F2937] dark:text-white">
              সব প্রশ্নের উত্তর দেওয়া হয়েছে
            </div>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2.5">
            <Search
              aria-hidden="true"
              className="w-9 h-9 text-[#6B7280] dark:text-slate-400 mx-auto"
              strokeWidth={1.6}
            />
            <h2 className="text-[16px] font-semibold text-[#1F2937] dark:text-white">
              কিছু পাওয়া যায়নি
            </h2>
            <p className="text-[14px] text-[#6B7280] dark:text-slate-400">
              অন্য শব্দ দিয়ে খুঁজুন।
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setStatusFilter('all');
                setExpandedId(null);
                setSelectedIds(new Set());
              }}
              className="mt-1 h-[40px] px-4 rounded-[10px] border border-[#E7E0CF] dark:border-slate-700 bg-white dark:bg-[#111827] text-[14px] font-semibold text-[#0F766E] dark:text-teal-400 hover:bg-[#E6F4F1] dark:hover:bg-slate-800 cursor-pointer"
            >
              সব দেখান
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {/* Select-all row + optional filtered count */}
            <div className="flex items-center justify-between gap-2 px-1 min-h-[32px]">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none min-h-[36px]">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAll}
                  className="w-[18px] h-[18px] rounded accent-[#0F766E] cursor-pointer"
                />
                <span className="text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
                  সব নির্বাচন
                </span>
              </label>

              {isFiltering && (
                <span className="text-[12.5px] font-medium text-[#6B7280] dark:text-slate-400 tabular-nums">
                  {toBnDigits(filteredItems.length)}টি পাওয়া গেছে
                </span>
              )}
            </div>

            {/* List of white cards (collapsed by default, max 1 expanded at a time) */}
            <div className="space-y-2">
              {displayedItems.map((item) => {
                const isExpanded = expandedId === item.id;
                const isSelected = selectedIds.has(item.id);
                const isNew = !sessionSeenIds.has(item.id);
                const draft = getDraft(item.id);
                const isTeachingThis = teachingId === item.id;
                const canTeach = draft.trim().length > 0 && !isTeachingThis;

                return (
                  <div
                    key={item.id}
                    ref={(el) => {
                      expandedRowRefs.current[item.id] = el;
                    }}
                    className={`rounded-[12px] border overflow-hidden transition-colors shadow-[0_1px_2px_rgba(31,41,55,0.04)] ${
                      isSelected
                        ? 'bg-[#E6F4F1] dark:bg-teal-950/40 border-[#0F766E]'
                        : 'bg-white dark:bg-[#111827] border-[#E7E0CF] dark:border-slate-800'
                    } ${isExpanded ? 'border-l-[3px] border-l-[#0F766E]' : ''}`}
                  >
                    {/* Collapsed / Header row */}
                    <div
                      className={`flex items-center gap-1 pr-2 ${
                        !isExpanded ? 'hover:bg-[#FFFCF4] dark:hover:bg-slate-800/40' : ''
                      }`}
                    >
                      <label
                        onClick={(e) => e.stopPropagation()}
                        className="w-10 h-10 ml-1 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(item.id)}
                          aria-label={item.question}
                          className="w-[18px] h-[18px] rounded accent-[#0F766E] cursor-pointer"
                        />
                      </label>

                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleExpand(item.id)}
                        className="flex-1 min-w-0 flex items-center justify-between gap-2.5 py-[11px] px-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]"
                      >
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <span
                            aria-hidden="true"
                            className={`w-2 h-2 rounded-full mt-[7px] shrink-0 ${
                              isNew ? 'bg-[#F2A007]' : 'bg-transparent'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div
                              className={`text-[15px] font-semibold text-[#1F2937] dark:text-slate-100 leading-[1.45] break-words ${
                                isExpanded ? 'hidden' : 'line-clamp-2 md:line-clamp-1'
                              }`}
                            >
                              {item.question}
                            </div>
                            {isExpanded ? (
                              <div className="text-[15px] font-semibold text-[#1F2937] dark:text-slate-100 leading-[1.5] break-words">
                                {item.question}
                              </div>
                            ) : (
                              <div className="text-[12.5px] font-normal text-[#6B7280] dark:text-slate-400 leading-[1.35] truncate mt-0.5">
                                {formatRelativeBn(item.createdAt)} · {storeName}
                              </div>
                            )}
                          </div>
                        </div>

                        <ChevronDown
                          aria-hidden="true"
                          className={`w-[18px] h-[18px] text-[#6B7280] dark:text-slate-400 shrink-0 transition-transform duration-150 motion-reduce:transition-none ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                          strokeWidth={1.75}
                        />
                      </button>
                    </div>

                    {/* Expanded panel — exactly 1 textarea, 1 hint line, action row */}
                    {isExpanded && (
                      <div className="px-[14px] pb-[14px] pt-1 space-y-3 pl-[52px]">
                        <div className="text-[12.5px] font-normal text-[#6B7280] dark:text-slate-400">
                          {formatRelativeBn(item.createdAt)} · {storeName}
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor={`unanswered-reply-${item.id}`}
                            className="block text-[13px] font-semibold text-[#1F2937] dark:text-slate-200"
                          >
                            উত্তর লিখুন
                          </label>
                          <AutoGrowTextarea
                            id={`unanswered-reply-${item.id}`}
                            textareaRef={expandedTextareaRef}
                            value={draft}
                            disabled={isTeachingThis}
                            onChange={(v) => setDraft(item.id, v)}
                            placeholder="এই প্রশ্নের উত্তর লিখুন…"
                          />
                          <p className="text-[12.5px] text-[#6B7280] dark:text-slate-400">
                            শেখালে এই উত্তর জ্ঞানভাণ্ডারে থাকবে।
                          </p>
                        </div>

                        {/* Action row hierarchy: শেখান (primary) > বাদ দিন (outline) > মুছে ফেলুন (quiet) */}
                        <div className="flex flex-col md:flex-row md:items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            disabled={!canTeach}
                            onClick={() => void handleSingleTeach(item)}
                            className="h-[46px] md:h-[42px] md:min-w-[120px] px-5 rounded-[10px] bg-[#0F766E] hover:bg-[#0B5E57] disabled:bg-[#CBD5D1] dark:disabled:bg-slate-700 disabled:text-[#6B7280] dark:disabled:text-slate-400 disabled:cursor-not-allowed text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                          >
                            {isTeachingThis && <Loader2 className="w-4 h-4 animate-spin" />}
                            <span>শেখান</span>
                          </button>

                          <div className="flex items-center justify-between md:justify-start gap-2 md:flex-1">
                            <button
                              type="button"
                              disabled={isTeachingThis}
                              onClick={() => handleSingleDismiss(item)}
                              className="h-[42px] px-4 rounded-[10px] border border-[#E7E0CF] dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-[#E6F4F1] dark:hover:bg-slate-800 text-[#1F2937] dark:text-slate-200 text-[14px] font-semibold cursor-pointer flex-1 md:flex-none disabled:opacity-50 transition-colors"
                            >
                              বাদ দিন
                            </button>

                            <button
                              type="button"
                              disabled={isTeachingThis}
                              onClick={() => setDeleteTarget(item)}
                              className="md:ml-auto h-[40px] px-2.5 inline-flex items-center gap-1.5 text-[13.5px] font-normal text-[#B42318]/85 dark:text-rose-400 hover:underline underline-offset-4 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                              <span>মুছে ফেলুন</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 6. SHOW MORE */}
            {hasMore && (
              <div className="pt-2 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                  className="h-[42px] px-5 rounded-[10px] border border-[#E7E0CF] dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-[#E6F4F1] dark:hover:bg-slate-800 text-[14px] font-semibold text-[#0F766E] dark:text-teal-400 cursor-pointer transition-colors"
                >
                  আরও দেখান
                </button>
              </div>
            )}
          </div>
        )}

        {/* COLLAPSED FALLBACK MESSAGE SETTING (always reachable, even at zero unanswered items) */}
        <section className="rounded-[10px] border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <button
            type="button"
            aria-expanded={fallbackOpen}
            onClick={() => setFallbackOpen((v) => !v)}
            className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F9FAFB] dark:hover:bg-slate-800/40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]"
          >
            <span className="text-[14px] font-semibold text-[#1F2937] dark:text-white">
              ডিফল্ট উত্তর বার্তা
            </span>
            <ChevronDown
              aria-hidden="true"
              className={`w-4 h-4 text-[#6B7280] dark:text-slate-400 transition-transform duration-200 motion-reduce:transition-none ${
                fallbackOpen ? 'rotate-180 text-[#0F766E] dark:text-teal-400' : ''
              }`}
            />
          </button>

          {fallbackOpen && (
            <div className="border-t border-[#E5E7EB] dark:border-slate-800 p-4 space-y-3">
              <label
                htmlFor="kx-fallback-message-input"
                className="block text-[13px] font-medium text-[#6B7280] dark:text-slate-400"
              >
                বট উত্তর না জানলে এই বার্তা পাঠাবে
              </label>
              <AutoGrowTextarea
                id="kx-fallback-message-input"
                value={fallbackMessage}
                disabled={savingFallback}
                onChange={onChangeFallbackMessage}
                placeholder="উদাহরণ: ধন্যবাদ, আমাদের প্রতিনিধি শীঘ্রই উত্তর দেবেন।"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingFallback}
                  onClick={() => void onSaveFallbackMessage()}
                  className="h-[40px] px-4 rounded-[8px] bg-[#0F766E] hover:bg-[#0B5E57] disabled:opacity-50 text-white text-[13.5px] font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  {savingFallback && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>সংরক্ষণ করুন</span>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* MOBILE STICKY BULK BAR (only when >=1 selected) */}
      {hasSelection && (
        <div
          className="fixed bottom-4 left-4 right-4 z-[140] md:hidden rounded-[12px] bg-white dark:bg-[#111827] border border-[#E7E0CF] dark:border-slate-700 border-t-[3px] border-t-[#F2A007] px-3.5 py-2.5 shadow-[0_8px_24px_rgba(31,41,55,0.14)] space-y-2"
          style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[14px] font-semibold text-[#1F2937] dark:text-white tabular-nums">
              {toBnDigits(selectedIds.size)}টি নির্বাচিত
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-[13px] font-medium text-[#6B7280] dark:text-slate-400 cursor-pointer"
            >
              নির্বাচন মুছুন
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setBulkTeachOpen(true)}
              className="h-[42px] rounded-[10px] bg-[#0F766E] hover:bg-[#0B5E57] text-white text-[14px] font-semibold cursor-pointer"
            >
              একসাথে শেখান
            </button>
            <button
              type="button"
              onClick={() => setBulkDismissOpen(true)}
              className="h-[42px] rounded-[10px] border border-[#E7E0CF] dark:border-slate-700 bg-white dark:bg-[#111827] text-[#1F2937] dark:text-slate-200 text-[14px] font-semibold cursor-pointer"
            >
              বাদ দিন
            </button>
          </div>
        </div>
      )}

      {/* BULK TEACH PANEL */}
      {bulkTeachOpen && (
        <div
          className="fixed inset-0 z-[160] bg-[#1F2937]/45 flex items-end md:items-center justify-center md:p-4"
          onClick={() => {
            if (!bulkTeaching) setBulkTeachOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-teach-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-[640px] max-h-[92vh] md:max-h-[85vh] flex flex-col rounded-t-[16px] md:rounded-[16px] bg-white dark:bg-[#111827] shadow-[0_16px_40px_rgba(31,41,55,0.18)] overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E7E0CF] dark:border-slate-800 flex items-center justify-between shrink-0">
              <h2
                id="bulk-teach-title"
                className="text-[17px] font-bold text-[#1F2937] dark:text-white tabular-nums"
              >
                {toBnDigits(selectedItemsList.length)}টি প্রশ্ন
              </h2>
              <button
                type="button"
                disabled={bulkTeaching}
                onClick={() => setBulkTeachOpen(false)}
                aria-label="থাক"
                className="w-9 h-9 rounded-[10px] flex items-center justify-center text-[#6B7280] hover:text-[#1F2937] dark:hover:text-white cursor-pointer disabled:opacity-50"
              >
                <X className="w-[18px] h-[18px]" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {selectedItemsList.map((item) => (
                <div key={item.id} className="space-y-2 pb-4 border-b border-[#E7E0CF] dark:border-slate-800 last:border-b-0 last:pb-0">
                  <div className="text-[15px] font-semibold text-[#1F2937] dark:text-white leading-[1.45] break-words">
                    {item.question}
                  </div>
                  <label
                    htmlFor={`bulk-ans-${item.id}`}
                    className="block text-[13px] font-semibold text-[#1F2937] dark:text-slate-200"
                  >
                    উত্তর লিখুন
                  </label>
                  <AutoGrowTextarea
                    id={`bulk-ans-${item.id}`}
                    value={getDraft(item.id)}
                    disabled={bulkTeaching}
                    onChange={(v) => setDraft(item.id, v)}
                    placeholder="এই প্রশ্নের উত্তর লিখুন…"
                  />
                </div>
              ))}
            </div>

            <div className="px-5 py-4 border-t border-[#E7E0CF] dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                disabled={bulkTeaching}
                onClick={() => setBulkTeachOpen(false)}
                className="h-[42px] px-4 rounded-[10px] border border-[#E7E0CF] dark:border-slate-700 bg-white dark:bg-[#111827] text-[14px] font-semibold text-[#1F2937] dark:text-slate-200 cursor-pointer disabled:opacity-50"
              >
                থাক
              </button>
              <button
                type="button"
                disabled={!hasAnyBulkAnswer || bulkTeaching}
                onClick={() => void handleBulkTeachSubmit()}
                className="h-[42px] px-5 rounded-[10px] bg-[#0F766E] hover:bg-[#0B5E57] disabled:bg-[#CBD5D1] dark:disabled:bg-slate-700 disabled:text-[#6B7280] dark:disabled:text-slate-400 disabled:cursor-not-allowed text-white text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                {bulkTeaching && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>শেখান</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BULK DISMISS CONFIRMATION */}
      {bulkDismissOpen && (
        <div
          className="fixed inset-0 z-[170] bg-[#1F2937]/45 flex items-center justify-center p-4"
          onClick={() => setBulkDismissOpen(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="bulk-dismiss-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] rounded-[16px] bg-white dark:bg-[#111827] p-5 space-y-4 shadow-[0_16px_40px_rgba(31,41,55,0.18)]"
          >
            <div className="space-y-1.5">
              <h2
                id="bulk-dismiss-title"
                className="text-[16px] font-bold text-[#1F2937] dark:text-white"
              >
                বাদ দেবেন?
              </h2>
              <p className="text-[14px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                {toBnDigits(selectedIds.size)}টি প্রশ্ন বাদ যাবে। এগুলো জ্ঞানভাণ্ডারে যাবে না।
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                ref={bulkDismissCancelBtnRef}
                type="button"
                onClick={() => setBulkDismissOpen(false)}
                className="h-[42px] px-4 rounded-[10px] border border-[#E7E0CF] dark:border-slate-700 bg-white dark:bg-[#111827] text-[14px] font-semibold text-[#1F2937] dark:text-slate-200 cursor-pointer"
              >
                থাক
              </button>
              <button
                type="button"
                onClick={handleConfirmBulkDismiss}
                className="h-[42px] px-4 rounded-[10px] bg-[#0F766E] hover:bg-[#0B5E57] text-white text-[14px] font-semibold cursor-pointer"
              >
                বাদ দিন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SINGLE DELETE CONFIRMATION */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[170] bg-[#1F2937]/45 flex items-center justify-center p-4"
          onClick={() => {
            if (!deleting) setDeleteTarget(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="unanswered-delete-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] rounded-[16px] bg-white dark:bg-[#111827] p-5 space-y-4 shadow-[0_16px_40px_rgba(31,41,55,0.18)]"
          >
            <div className="space-y-1.5">
              <h2
                id="unanswered-delete-title"
                className="text-[16px] font-bold text-[#1F2937] dark:text-white"
              >
                মুছে ফেলবেন?
              </h2>
              <p className="text-[14px] text-[#6B7280] dark:text-slate-400">
                এই প্রশ্নটি তালিকা থেকে মুছে যাবে।
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                ref={deleteCancelBtnRef}
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="h-[42px] px-4 rounded-[10px] border border-[#E7E0CF] dark:border-slate-700 bg-white dark:bg-[#111827] text-[14px] font-semibold text-[#1F2937] dark:text-slate-200 cursor-pointer disabled:opacity-50"
              >
                থাক
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="h-[42px] px-4 rounded-[10px] border border-[#B42318]/40 text-[#B42318] dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>মুছে ফেলুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ONE-AT-A-TIME TOAST (positioned above mobile bulk bar when visible) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 -translate-x-1/2 z-[180] px-4 py-2.5 rounded-[12px] bg-[#1F2937] text-white text-[13.5px] font-medium inline-flex items-center gap-2 shadow-[0_8px_24px_rgba(31,41,55,0.2)] max-w-[calc(100vw-32px)] truncate ${
            hasSelection ? 'bottom-32 md:bottom-6' : 'bottom-5'
          }`}
        >
          {toast.kind === 'ok' ? (
            <Check className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={2.2} />
          ) : (
            <X className="w-4 h-4 text-rose-400 shrink-0" strokeWidth={2.2} />
          )}
          <span className="truncate">{toast.text}</span>
        </div>
      )}
    </div>
  );
};
