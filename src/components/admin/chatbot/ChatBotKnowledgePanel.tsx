import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Globe,
  Instagram,
  Loader2,
  MessageCircle,
  MessageCircleQuestion,
  MessageSquare,
  Music2,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AiBrainConfig, ChatBotUnansweredItem, StaffUser } from '../../../types';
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
import {
  buildEditedKnowledgePayload,
  buildKnowledgeFullSavePayload,
  buildVerifyKnowledgePayload,
  computeKnowledgeSummaryStats,
  filterKnowledgeItems,
  formatKnowledgeDateBn,
  formatKnowledgeSourceTextParts,
  formatKnowledgeUsageParts,
  isKnowledgePendingVerify,
  normalizeKnowledgeChannel,
  resolveKnowledgeOrigin,
  sortSelfLearnedItems,
  toBnDigits,
  type KnowledgeChannelKey,
  type KnowledgeFilterKey,
} from '../../../lib/chatKnowledgeHelpers';

interface ChatBotKnowledgePanelProps {
  activeBrain?: AiBrainConfig | null;
  loadingOverview?: boolean;
  currentStaff?: StaffUser | null;
  onOpenConversation?: (conversationId: string) => void;
}

type GroupKey = 'self_learned' | 'taught' | 'pending';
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

function renderChannelIcon(channel: KnowledgeChannelKey | null) {
  const cls = 'w-3.5 h-3.5 shrink-0';
  switch (channel) {
    case 'website':
      return <Globe className={cls} strokeWidth={1.8} />;
    case 'messenger':
      return <MessageCircle className={cls} strokeWidth={1.8} />;
    case 'comment':
      return <MessageSquare className={cls} strokeWidth={1.8} />;
    case 'whatsapp':
      return <Phone className={cls} strokeWidth={1.8} />;
    case 'instagram':
      return <Instagram className={cls} strokeWidth={1.8} />;
    case 'tiktok':
      return <Music2 className={cls} strokeWidth={1.8} />;
    default:
      return null;
  }
}

function mergeKnowledgeByIdPreservingOrder(
  incoming: ChatBotKnowledgeItem[]
): ChatBotKnowledgeItem[] {
  const seen = new Set<string>();
  const out: ChatBotKnowledgeItem[] = [];
  for (const item of incoming) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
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
  currentStaff = null,
  onOpenConversation,
}) => {
  const xadikSnapshot = useMemo(() => readXadikHandshakeSnapshot(), []);

  // Refs keep activeBrain / xadikSnapshot reads stable so overview updates never re-trigger mount fetch
  const activeBrainRef = useRef(activeBrain);
  activeBrainRef.current = activeBrain;
  const xadikConnectedRef = useRef(Boolean(xadikSnapshot?.connected));
  xadikConnectedRef.current = Boolean(xadikSnapshot?.connected);
  const didInitialFetchRef = useRef(false);

  const staffDisplayName = useMemo(
    () => (currentStaff?.name || currentStaff?.email || 'অ্যাডমিন').trim(),
    [currentStaff]
  );

  // Data state
  const [knowledgeItems, setKnowledgeItems] = useState<ChatBotKnowledgeItem[]>([]);
  const [pendingItems, setPendingItems] = useState<ChatBotUnansweredItem[]>([]);
  const [initialLoadDone, setInitialLoadDone] = useState(false);
  const [knowledgeError, setKnowledgeError] = useState(false);
  const [pendingError, setPendingError] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Per-item action busy states
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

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

  // View controls (all groups collapsed by default on initial mount)
  const [searchInput, setSearchInput] = useState('');
  const debouncedQuery = useDebouncedValue(searchInput, 180);
  const [activeFilter, setActiveFilter] = useState<KnowledgeFilterKey>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [openGroup, setOpenGroup] = useState<GroupKey | null>(null);

  // Add / Teach / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>('create');
  const [editingItem, setEditingItem] = useState<ChatBotKnowledgeItem | null>(null);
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

  // Pending row expand state
  const [expandedPendingId, setExpandedPendingId] = useState<string | null>(null);

  // One-line dark toast (live region)
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Focus & modal refs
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

  // Fetch knowledge strictly without identity churn (zero flip guarantee)
  const loadKnowledge = useCallback(async (opts?: { showSyncIndicator?: boolean; silentError?: boolean }) => {
    if (opts?.showSyncIndicator) setSyncing(true);
    try {
      const res = await fetchChatBotKnowledge();
      const incoming = mergeKnowledgeByIdPreservingOrder(
        Array.isArray(res.items) ? res.items : []
      );
      setKnowledgeItems(incoming);
      setKnowledgeError(false);

      const curBrain = activeBrainRef.current;
      if (typeof res.xadikConnected === 'boolean') {
        setXadikConnected(res.xadikConnected);
        setStatusResolved(true);
      } else if (typeof res.xadikActive === 'boolean') {
        setXadikConnected(res.xadikActive && !res.isStale);
        setStatusResolved(true);
      } else if (curBrain) {
        setXadikConnected(
          curBrain.provider === 'xadik_ai'
            ? Boolean(curBrain.isConnected)
            : xadikConnectedRef.current
        );
        setStatusResolved(true);
      }
    } catch {
      if (!opts?.silentError) setKnowledgeError(true);
    } finally {
      if (opts?.showSyncIndicator) setSyncing(false);
    }
  }, []);

  const loadPending = useCallback(async (opts?: { silentError?: boolean }) => {
    try {
      const list = await fetchActiveUnansweredTruth();
      setPendingItems(Array.isArray(list) ? list : []);
      setPendingError(false);
    } catch {
      if (!opts?.silentError) setPendingError(true);
    }
  }, []);

  // Single coordinated initial mount load: neither counts nor empty state render until BOTH resolve
  useEffect(() => {
    if (didInitialFetchRef.current) return;
    didInitialFetchRef.current = true;
    let active = true;
    Promise.allSettled([loadKnowledge(), loadPending()]).finally(() => {
      if (active) setInitialLoadDone(true);
    });
    return () => {
      active = false;
    };
  }, [loadKnowledge, loadPending]);

  // Quiet background poll for newly self-learned items without resetting open group, search, or scroll
  useEffect(() => {
    if (!initialLoadDone) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (modalOpen || confirmDeleteItem || saving || deletingId) return;
      void loadKnowledge({ silentError: true });
      void loadPending({ silentError: true });
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [initialLoadDone, modalOpen, confirmDeleteItem, saving, deletingId, loadKnowledge, loadPending]);

  // Live-sync উত্তর বাকি whenever Unanswered tab teaches, dismisses, or deletes an item
  useEffect(() => {
    const onTruthUpdated = () => {
      void loadPending({ silentError: true });
    };
    window.addEventListener(UNANSWERED_TRUTH_UPDATED_EVENT, onTruthUpdated);
    return () => {
      window.removeEventListener(UNANSWERED_TRUTH_UPDATED_EVENT, onTruthUpdated);
    };
  }, [loadPending]);

  // Keep real XADIK status synced with activeBrain without re-fetching knowledge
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

  // Grouped entries:
  // - নিজে শিখেছে: origin === 'self_learned' (newest learnedAt || createdAt first)
  // - আমি শিখিয়েছি: origin === 'taught' (or legacy items missing origin)
  const selfLearnedEntries = useMemo(
    () =>
      sortSelfLearnedItems(
        knowledgeItems.filter((item) => resolveKnowledgeOrigin(item) === 'self_learned')
      ),
    [knowledgeItems]
  );

  const taughtEntries = useMemo(
    () => knowledgeItems.filter((item) => resolveKnowledgeOrigin(item) === 'taught'),
    [knowledgeItems]
  );

  const summaryStats = useMemo(
    () => computeKnowledgeSummaryStats(knowledgeItems),
    [knowledgeItems]
  );

  const selfLearnedCount = selfLearnedEntries.length;
  const taughtCount = taughtEntries.length;
  const pendingCount = pendingItems.length;
  const totalAllItems = summaryStats.total + pendingCount;

  // Search + filter + category over loaded entries
  const query = debouncedQuery.trim().toLowerCase();
  const isSearching = query.length > 0;

  const visibleSelfLearned = useMemo(
    () =>
      filterKnowledgeItems(selfLearnedEntries, {
        filter: activeFilter,
        category: categoryFilter,
        query,
      }),
    [selfLearnedEntries, activeFilter, categoryFilter, query]
  );

  const visibleTaught = useMemo(
    () =>
      filterKnowledgeItems(taughtEntries, {
        filter: activeFilter,
        category: categoryFilter,
        query,
      }),
    [taughtEntries, activeFilter, categoryFilter, query]
  );

  const visiblePending = useMemo(() => {
    if (activeFilter !== 'all') return [];
    if (categoryFilter !== 'all') return [];
    if (!query) return pendingItems;
    return pendingItems.filter((u) => (u.question || '').toLowerCase().includes(query));
  }, [pendingItems, activeFilter, categoryFilter, query]);

  const showSelfLearnedGroup =
    activeFilter === 'all' ||
    activeFilter === 'self_learned' ||
    activeFilter === 'unverified' ||
    activeFilter === 'disabled';

  const showTaughtGroup =
    activeFilter === 'all' ||
    activeFilter === 'taught' ||
    activeFilter === 'disabled';

  const showPendingGroup = activeFilter === 'all';

  const totalMatches =
    (showSelfLearnedGroup ? visibleSelfLearned.length : 0) +
    (showTaughtGroup ? visibleTaught.length : 0) +
    (showPendingGroup ? visiblePending.length : 0);

  const isGroupOpen = (group: GroupKey): boolean => {
    if (isSearching) {
      if (group === 'self_learned') return showSelfLearnedGroup && visibleSelfLearned.length > 0;
      if (group === 'taught') return showTaughtGroup && visibleTaught.length > 0;
      return showPendingGroup && visiblePending.length > 0;
    }
    return openGroup === group;
  };

  const toggleGroup = (group: GroupKey) => {
    if (isSearching) return;
    setOpenGroup((prev) => (prev === group ? null : group));
  };

  const handleSelectFilterChip = (nextFilter: KnowledgeFilterKey) => {
    setActiveFilter(nextFilter);
    if (nextFilter === 'self_learned' || nextFilter === 'unverified') {
      setOpenGroup('self_learned');
    } else if (nextFilter === 'taught') {
      setOpenGroup('taught');
    } else if (nextFilter === 'disabled') {
      const hasSelfDisabled = selfLearnedEntries.some((i) => i.enabled === false);
      const hasTaughtDisabled = taughtEntries.some((i) => i.enabled === false);
      if (hasSelfDisabled) setOpenGroup('self_learned');
      else if (hasTaughtDisabled) setOpenGroup('taught');
    }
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
    setEditingItem(null);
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
    setEditingItem(item);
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
    setEditingItem(null);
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

  // Verify self-learned item ("ঠিক আছে")
  const handleVerifySelfLearned = async (item: ChatBotKnowledgeItem) => {
    if (verifyingId || togglingId) return;
    setVerifyingId(item.id);
    setSyncing(true);
    const payload = buildVerifyKnowledgePayload(item, staffDisplayName);
    try {
      const res = await saveChatBotKnowledgeItem(payload);
      const updated: ChatBotKnowledgeItem = res.item?.id
        ? { ...payload, ...res.item, verified: true }
        : ({ ...item, ...payload } as ChatBotKnowledgeItem);
      setKnowledgeItems((prev) => prev.map((x) => (x.id === item.id ? updated : x)));
      showToast('যাচাই করা হয়েছে');
    } catch {
      showToast('যাচাই করা যায়নি, আবার চেষ্টা করুন', true);
    } finally {
      setVerifyingId(null);
      setSyncing(false);
    }
  };

  // Enable / Disable toggle switch on item card
  const handleToggleEnabled = async (item: ChatBotKnowledgeItem) => {
    if (togglingId || verifyingId) return;
    const nextEnabled = item.enabled === false;
    setTogglingId(item.id);
    setSyncing(true);

    // Optimistic update with full preserved item payload
    const previousSnapshot = item;
    const payload = buildKnowledgeFullSavePayload(item, {
      id: item.id,
      title: item.title,
      content: item.content,
      enabled: nextEnabled,
    });
    setKnowledgeItems((prev) =>
      prev.map((x) => (x.id === item.id ? { ...x, enabled: nextEnabled } : x))
    );

    try {
      const res = await saveChatBotKnowledgeItem(payload);
      if (res.item?.id) {
        const merged = { ...payload, ...res.item, enabled: res.item.enabled !== false };
        setKnowledgeItems((prev) =>
          prev.map((x) => (x.id === item.id ? (merged as ChatBotKnowledgeItem) : x))
        );
      }
      showToast(nextEnabled ? 'জ্ঞান চালু করা হয়েছে' : 'জ্ঞান বন্ধ করা হয়েছে');
    } catch {
      setKnowledgeItems((prev) =>
        prev.map((x) => (x.id === item.id ? previousSnapshot : x))
      );
      showToast('অবস্থা পরিবর্তন হয়নি, আবার চেষ্টা করুন', true);
    } finally {
      setTogglingId(null);
      setSyncing(false);
    }
  };

  // Save handler (create / edit / teach-from-pending using exact existing APIs)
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
              origin: 'taught',
              verified: true,
            });
        if (saved.item?.id) {
          const itemToInsert: ChatBotKnowledgeItem = {
            ...saved.item,
            origin: saved.item.origin || 'taught',
            verified: true,
          };
          pendingSavedKnowledgeIdRef.current[pendingTarget.id] = itemToInsert.id;
          setKnowledgeItems((prev) =>
            mergeKnowledgeByIdPreservingOrder([itemToInsert, ...prev])
          );
        }
        await resolveUnansweredItemApi(pendingTarget.id, a, q);
        delete pendingSavedKnowledgeIdRef.current[pendingTarget.id];

        setPendingItems((prev) => {
          const next = prev.filter((u) => u.id !== pendingTarget.id);
          emitUnansweredTruthUpdated(next.length);
          return next;
        });
        if (!saved.item) {
          await loadKnowledge({ silentError: true });
        }

        setModalOpen(false);
        setPendingTarget(null);
        showToast('শেখানো হয়েছে');
        window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
      } else if (modalMode === 'edit' && editingItem) {
        const payload = buildEditedKnowledgePayload(
          editingItem,
          {
            title: q,
            content: a,
            category: categoryDraft,
            tags: tagsDraft,
            enabled: enabledDraft,
          },
          staffDisplayName
        );
        const res = await saveChatBotKnowledgeItem(payload);
        if (res.item?.id) {
          const mergedItem: ChatBotKnowledgeItem = {
            ...payload,
            ...res.item,
          } as ChatBotKnowledgeItem;
          setKnowledgeItems((prev) =>
            prev.map((x) => (x.id === editingItem.id ? mergedItem : x))
          );
        } else {
          await loadKnowledge({ silentError: true });
        }

        setModalOpen(false);
        setEditingItem(null);
        showToast(
          resolveKnowledgeOrigin(editingItem) === 'self_learned'
            ? 'সংশোধন ও যাচাই সম্পন্ন'
            : 'সংরক্ষণ হয়েছে'
        );
        window.setTimeout(() => lastOpenerRef.current?.focus(), 20);
      } else {
        const payload = buildEditedKnowledgePayload(
          null,
          {
            title: q,
            content: a,
            category: categoryDraft,
            tags: tagsDraft,
            enabled: enabledDraft,
          },
          staffDisplayName
        );
        const res = await saveChatBotKnowledgeItem(payload);
        if (res.item?.id) {
          const createdItem: ChatBotKnowledgeItem = {
            ...payload,
            ...res.item,
            origin: res.item.origin || 'taught',
          } as ChatBotKnowledgeItem;
          setKnowledgeItems((prev) =>
            mergeKnowledgeByIdPreservingOrder([createdItem, ...prev])
          );
        } else {
          await loadKnowledge({ silentError: true });
        }

        setModalOpen(false);
        setEditingItem(null);
        setOpenGroup('taught');
        showToast('শেখানো হয়েছে');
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

  const renderInitialSkeletonCard = () => (
    <div
      role="status"
      aria-label="জ্ঞান ভান্ডার লোড হচ্ছে"
      className="rounded-[14px] bg-white dark:bg-[#111827] border border-[#E7E2D6] dark:border-slate-800 overflow-hidden divide-y divide-[#EFEADF] dark:divide-slate-800"
    >
      {[0, 1, 2].map((i) => (
        <div key={i} className="px-4 py-4 space-y-2.5">
          <div className="h-4 w-2/5 rounded bg-[#EFEADF] dark:bg-slate-800 animate-pulse motion-reduce:animate-none" />
          <div className="h-3.5 w-3/4 rounded bg-[#F7F3E8] dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
        </div>
      ))}
    </div>
  );

  const renderKnowledgeCard = (item: ChatBotKnowledgeItem) => {
    const origin = resolveKnowledgeOrigin(item);
    const isSelfLearned = origin === 'self_learned';
    const pendingVerify = isKnowledgePendingVerify(item);
    const isVerifiedSelfLearned = isSelfLearned && item.verified === true;
    const isDisabled = item.enabled === false;
    const isBusyVerify = verifyingId === item.id;
    const isBusyToggle = togglingId === item.id;

    const channelKey = normalizeKnowledgeChannel(item.channel);
    const sourceTextParts = formatKnowledgeSourceTextParts(item);
    const usageParts = formatKnowledgeUsageParts(item);
    const catLabel = item.category ? CATEGORY_LABEL_MAP[item.category] || item.category : '';
    const verifiedDateStr = formatKnowledgeDateBn(item.verifiedAt);

    return (
      <article
        key={item.id}
        data-testid={`knowledge-card-${item.id}`}
        className={`px-3.5 sm:px-4 py-4 transition-colors duration-150 ${
          isDisabled
            ? 'bg-slate-50/70 dark:bg-slate-900/60 opacity-70'
            : 'bg-white dark:bg-[#111827]'
        }`}
      >
        <div className="space-y-2.5 min-w-0">
          {/* Top badges / origin & verification status row (clean, restrained, max 2-3 small marks) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {isSelfLearned ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E6F4F1] dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 text-[11.5px] font-semibold">
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>নিজে শিখেছে</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F5F2EB] dark:bg-slate-800 text-[#4B5B58] dark:text-slate-300 text-[11.5px] font-semibold">
                  <BookOpen className="w-3 h-3 shrink-0" />
                  <span>আমি শিখিয়েছি</span>
                </span>
              )}

              {pendingVerify && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#FFF9EC] dark:bg-amber-950/40 border border-[#F2A007]/40 text-[#B45309] dark:text-amber-300 text-[11.5px] font-semibold">
                  যাচাই বাকি
                </span>
              )}

              {isVerifiedSelfLearned && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11.5px] font-semibold">
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span>যাচাই করা</span>
                </span>
              )}

              {catLabel && catLabel !== 'সাধারণ' && (
                <span className="text-[11.5px] font-medium text-[#5C6B68] dark:text-slate-400">
                  · {catLabel}
                </span>
              )}

              {isDisabled && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[11.5px] font-semibold">
                  বন্ধ আছে
                </span>
              )}
            </div>
          </div>

          {/* Question / Title (full text, wrapped, never truncated) */}
          <h3 className="text-[15px] leading-[22px] font-semibold text-[#1C2B29] dark:text-slate-100 break-words whitespace-normal">
            {item.title}
          </h3>

          {/* Answer / Content (full text below) */}
          <p className="text-[14px] leading-[1.6] font-normal text-[#3F4E4B] dark:text-slate-300 whitespace-pre-wrap break-words">
            {item.content}
          </p>

          {/* Tags if present */}
          {Array.isArray(item.tags) && item.tags.length > 0 && (
            <div className="text-[12px] leading-[18px] text-[#5C6B68] dark:text-slate-400 break-words">
              কিওয়ার্ড: {item.tags.join(', ')}
            </div>
          )}

          {/* Source & Usage lines (omit absent fields cleanly) */}
          {(sourceTextParts.length > 0 || isVerifiedSelfLearned || usageParts.length > 0) && (
            <div className="space-y-1 pt-0.5 text-[12px] leading-[18px] text-[#5C6B68] dark:text-slate-400">
              {(sourceTextParts.length > 0 || (isVerifiedSelfLearned && (item.verifiedBy || verifiedDateStr))) && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {sourceTextParts.length > 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      {renderChannelIcon(channelKey)}
                      <span>{sourceTextParts.join(' · ')}</span>
                    </span>
                  )}
                  {isVerifiedSelfLearned && (item.verifiedBy || verifiedDateStr) && (
                    <span>
                      {sourceTextParts.length > 0 ? '· ' : ''}
                      যাচাই করেছেন:{' '}
                      {[item.verifiedBy, verifiedDateStr].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </div>
              )}

              {usageParts.length > 0 && (
                <div className="tabular-nums text-[#5C6B68] dark:text-slate-400">
                  {usageParts.join(' · ')}
                </div>
              )}
            </div>
          )}

          {/* Actions Row (wraps cleanly on 360px mobile, never overflows) */}
          <div className="pt-2 border-t border-[#F2EDE2] dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {pendingVerify && (
                <button
                  type="button"
                  disabled={isBusyVerify || isBusyToggle}
                  onClick={() => void handleVerifySelfLearned(item)}
                  className="kx-kb-focus h-9 px-3 rounded-[9px] bg-[#0F766E] hover:bg-[#0B5F57] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {isBusyVerify ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
                  )}
                  <span>ঠিক আছে</span>
                </button>
              )}

              <button
                type="button"
                onClick={(e) => openEditModal(item, e.currentTarget)}
                className="kx-kb-focus h-9 px-3 rounded-[9px] border border-[#E7E2D6] dark:border-slate-700 bg-white dark:bg-[#0B1120] hover:bg-[#FFF9EC] dark:hover:bg-slate-800 text-[#1C2B29] dark:text-slate-200 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Pencil className="w-3.5 h-3.5" strokeWidth={1.8} />
                <span>সম্পাদনা</span>
              </button>

              {item.conversationId && onOpenConversation && (
                <button
                  type="button"
                  onClick={() => onOpenConversation(item.conversationId!)}
                  className="kx-kb-focus h-9 px-3 rounded-[9px] border border-[#E7E2D6] dark:border-slate-700 bg-white dark:bg-[#0B1120] hover:bg-[#E6F4F1] dark:hover:bg-teal-950/40 text-[#0F766E] dark:text-teal-300 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.8} />
                  <span>কথোপকথন দেখুন</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {/* Explicit Enable/Disable switch */}
              <div className="flex items-center gap-1.5">
                <span className="text-[12px] font-medium text-[#5C6B68] dark:text-slate-400 select-none">
                  {isDisabled ? 'বন্ধ' : 'চালু'}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!isDisabled}
                  aria-label={`${item.title} চালু বা বন্ধ করুন`}
                  disabled={isBusyToggle || isBusyVerify}
                  onClick={() => void handleToggleEnabled(item)}
                  className={`kx-kb-focus relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer disabled:opacity-50 ${
                    !isDisabled ? 'bg-[#0F766E]' : 'bg-[#D8D2C4] dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white transition-transform duration-150 motion-reduce:transition-none ${
                      !isDisabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  lastOpenerRef.current = e.currentTarget;
                  setConfirmDeleteItem(item);
                }}
                aria-label="মুছে ফেলুন"
                title="মুছে ফেলুন"
                className="kx-kb-focus w-9 h-9 rounded-[9px] flex items-center justify-center text-[#5C6B68] dark:text-slate-400 hover:bg-[#FBEAEA] hover:text-[#C0392B] dark:hover:bg-rose-950/40 dark:hover:text-rose-400 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" strokeWidth={1.8} />
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  };

  const renderPendingRow = (item: ChatBotUnansweredItem) => {
    const isExpanded = expandedPendingId === item.id;
    const formattedDate = formatKnowledgeDateBn(item.createdAt);

    return (
      <div
        key={item.id}
        className={`transition-colors duration-150 motion-reduce:transition-none ${
          isExpanded
            ? 'bg-[#FFF9EC] dark:bg-slate-800/50'
            : 'bg-white dark:bg-[#111827]'
        }`}
      >
        <div className="px-3.5 sm:px-4 py-3.5 min-h-[64px] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setExpandedPendingId((cur) => (cur === item.id ? null : item.id))}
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
            className="kx-kb-focus min-h-[40px] px-3 rounded-[9px] text-[13.5px] leading-[20px] font-semibold text-[#0F766E] dark:text-teal-400 hover:bg-[#E6F4F1] dark:hover:bg-teal-900/30 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            উত্তর শেখান
          </button>

          <button
            type="button"
            onClick={() => setExpandedPendingId((cur) => (cur === item.id ? null : item.id))}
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

  const bothFailed = initialLoadDone && knowledgeError && pendingError;

  const filterChips: Array<{ key: KnowledgeFilterKey; label: string; count: number }> = [
    { key: 'all', label: 'সব', count: totalAllItems },
    { key: 'self_learned', label: 'নিজে শিখেছে', count: summaryStats.selfLearned },
    { key: 'taught', label: 'আমি শিখিয়েছি', count: summaryStats.taught },
    { key: 'unverified', label: 'যাচাই বাকি', count: summaryStats.pendingVerify },
    { key: 'disabled', label: 'বন্ধ আছে', count: summaryStats.disabled },
  ];

  // One-line status (hidden while unknown during initial load — never flash wrong state)
  const showStatusLine = syncing || (initialLoadDone && statusResolved && !loadingOverview);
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
        {/* HEADER ROW */}
        <header className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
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

            {initialLoadDone && !bothFailed && summaryStats.total > 0 && (
              <p
                data-testid="knowledge-summary-line"
                className="text-[13px] leading-[18px] font-medium text-[#5C6B68] dark:text-slate-400 tabular-nums pt-0.5"
              >
                মোট জ্ঞান {toBnDigits(summaryStats.total)} · নিজে শিখেছে{' '}
                {toBnDigits(summaryStats.selfLearned)} · যাচাই বাকি{' '}
                {toBnDigits(summaryStats.pendingVerify)}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 w-full md:w-auto">
            {initialLoadDone && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => {
                  void loadKnowledge({ showSyncIndicator: true });
                  void loadPending({ silentError: true });
                }}
                aria-label="জ্ঞান তালিকা রিফ্রেশ করুন"
                title="রিফ্রেশ"
                className="kx-kb-focus h-[48px] md:h-[44px] px-3 rounded-[10px] border border-[#E7E2D6] dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-[#FFF9EC] dark:hover:bg-slate-800 text-[#1C2B29] dark:text-slate-200 inline-flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-4 h-4 ${syncing ? 'animate-spin text-[#0F766E]' : ''}`}
                  strokeWidth={1.8}
                />
              </button>
            )}

            <button
              type="button"
              onClick={(e) => openCreateModal(e.currentTarget)}
              className="kx-kb-focus h-[48px] md:h-[44px] flex-1 md:flex-initial px-4 rounded-[10px] bg-[#0F766E] hover:bg-[#0B5F57] active:scale-[0.99] text-white text-[14px] leading-[20px] font-semibold inline-flex items-center justify-center gap-2 transition-[background-color,transform] duration-150 motion-reduce:transition-none cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" strokeWidth={2.2} />
              <span>নতুন শেখান</span>
            </button>
          </div>
        </header>

        {/* SINGLE STABLE INITIAL LOADING GATE — never renders 0 counts or empty state before both fetches resolve */}
        {!initialLoadDone ? (
          renderInitialSkeletonCard()
        ) : bothFailed ? (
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
                void loadKnowledge({ showSyncIndicator: true });
                void loadPending();
              }}
              className="kx-kb-focus text-[14px] font-semibold text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        ) : totalAllItems === 0 && !knowledgeError && !pendingError && !isSearching ? (
          <div
            className={`${groupCardCls} px-4 py-8 text-center text-[14px] leading-[22px] text-[#5C6B68] dark:text-slate-400`}
          >
            এখনো কোনো তথ্য শেখানো হয়নি
          </div>
        ) : (
          <>
            {/* SEARCH + FILTER CHIPS + CATEGORY TOOLBAR */}
            <div className="flex flex-col lg:flex-row lg:items-center gap-3">
              <div className="relative flex-1 min-w-0 lg:min-w-[240px] lg:max-w-[360px]">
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
                {/* 5 Filter Chips */}
                <div className="kx-kb-no-scrollbar flex items-center gap-2 overflow-x-auto flex-nowrap min-w-0">
                  {filterChips.map((chip) => {
                    const isActive = activeFilter === chip.key;
                    return (
                      <button
                        key={chip.key}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => handleSelectFilterChip(chip.key)}
                        className={`kx-kb-focus h-[40px] sm:h-[36px] px-3.5 rounded-full text-[13px] leading-[18px] font-semibold shrink-0 whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                          isActive
                            ? 'bg-[#0F766E] text-white border border-transparent'
                            : 'bg-white dark:bg-[#111827] text-[#1C2B29] dark:text-slate-200 border border-[#E7E2D6] dark:border-slate-700 hover:bg-[#FFF9EC] dark:hover:bg-slate-800'
                        }`}
                      >
                        {chip.label} {toBnDigits(chip.count)}
                      </button>
                    );
                  })}
                </div>

                {/* Category Select */}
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

            {/* Search no-results */}
            {isSearching && totalMatches === 0 && (
              <div className="py-6 text-center text-[14px] leading-[20px] font-medium text-[#5C6B68] dark:text-slate-400">
                কিছু পাওয়া যায়নি
              </div>
            )}

            {/* THREE COLLAPSED-BY-DEFAULT GROUPS */}
            <div className="space-y-3">
              {/* GROUP 1: নিজে শিখেছে (Self-Learned) */}
              {showSelfLearnedGroup && (
                <section className={groupCardCls} data-testid="knowledge-group-self-learned">
                  <button
                    id="kb-group-self-learned-btn"
                    type="button"
                    aria-expanded={isGroupOpen('self_learned')}
                    aria-controls="kb-group-self-learned-body"
                    onClick={() => toggleGroup('self_learned')}
                    className="kx-kb-focus w-full h-[56px] px-3.5 sm:px-4 flex items-center justify-between gap-3 text-left bg-white dark:bg-[#111827] md:hover:bg-[#FFF9EC] dark:md:hover:bg-slate-800/45 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span
                        aria-hidden="true"
                        className="w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-[10px] bg-[#E6F4F1] dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0"
                      >
                        <Sparkles className="w-[18px] h-[18px]" strokeWidth={1.8} />
                      </span>
                      <span className="text-[16px] leading-[24px] font-semibold text-[#1C2B29] dark:text-white truncate">
                        নিজে শিখেছে
                      </span>
                      <span className="text-[13px] leading-[18px] font-semibold text-[#5C6B68] dark:text-slate-400 shrink-0 tabular-nums">
                        {toBnDigits(
                          activeFilter === 'unverified' || activeFilter === 'disabled'
                            ? visibleSelfLearned.length
                            : selfLearnedCount
                        )}
                      </span>
                    </span>
                    <span className="flex items-center gap-2.5 shrink-0">
                      {summaryStats.pendingVerify > 0 && (
                        <span
                          aria-label={`${toBnDigits(summaryStats.pendingVerify)}টি যাচাই বাকি`}
                          className="w-2 h-2 rounded-full bg-[#F2A007] shrink-0"
                        />
                      )}
                      <ChevronDown
                        aria-hidden="true"
                        className={`w-[18px] h-[18px] text-[#5C6B68] dark:text-slate-400 shrink-0 transition-transform duration-[180ms] ease-out motion-reduce:transition-none ${
                          isGroupOpen('self_learned') ? 'rotate-180' : ''
                        }`}
                        strokeWidth={1.8}
                      />
                    </span>
                  </button>

                  <AccordionBody
                    open={isGroupOpen('self_learned')}
                    id="kb-group-self-learned-body"
                    labelledBy="kb-group-self-learned-btn"
                  >
                    <div className="border-t border-[#EFEADF] dark:border-slate-800">
                      {knowledgeError ? (
                        <div className="px-4 py-5 flex flex-wrap items-center justify-between gap-2 text-[14px]">
                          <span className="text-[#5C6B68] dark:text-slate-400">তথ্য লোড হয়নি</span>
                          <button
                            type="button"
                            onClick={() => void loadKnowledge({ showSyncIndicator: true })}
                            className="kx-kb-focus font-semibold text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
                          >
                            আবার চেষ্টা করুন
                          </button>
                        </div>
                      ) : visibleSelfLearned.length === 0 ? (
                        <div className="px-4 py-5 text-center text-[14px] leading-[20px] font-medium text-[#5C6B68] dark:text-slate-400">
                          {isSearching
                            ? 'কিছু পাওয়া যায়নি'
                            : activeFilter === 'unverified'
                              ? 'সব নিজে শেখা তথ্য যাচাই করা আছে'
                              : activeFilter === 'disabled'
                                ? 'বন্ধ করা কোনো স্বয়ংক্রিয় জ্ঞান নেই'
                                : 'AI এখনো নিজে থেকে কিছু শেখেনি'}
                        </div>
                      ) : (
                        <div className="divide-y divide-[#EFEADF] dark:divide-slate-800">
                          {visibleSelfLearned.map((item) => renderKnowledgeCard(item))}
                        </div>
                      )}
                    </div>
                  </AccordionBody>
                </section>
              )}

              {/* GROUP 2: আমি শিখিয়েছি (Taught + legacy items without origin) */}
              {showTaughtGroup && (
                <section className={groupCardCls} data-testid="knowledge-group-taught">
                  <button
                    id="kb-group-taught-btn"
                    type="button"
                    aria-expanded={isGroupOpen('taught')}
                    aria-controls="kb-group-taught-body"
                    onClick={() => toggleGroup('taught')}
                    className="kx-kb-focus w-full h-[56px] px-3.5 sm:px-4 flex items-center justify-between gap-3 text-left bg-white dark:bg-[#111827] md:hover:bg-[#FFF9EC] dark:md:hover:bg-slate-800/45 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span
                        aria-hidden="true"
                        className="w-[34px] h-[34px] sm:w-9 sm:h-9 rounded-[10px] bg-[#E6F4F1] dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0"
                      >
                        <BookOpen className="w-[18px] h-[18px]" strokeWidth={1.8} />
                      </span>
                      <span className="text-[16px] leading-[24px] font-semibold text-[#1C2B29] dark:text-white truncate">
                        আমি শিখিয়েছি
                      </span>
                      <span className="text-[13px] leading-[18px] font-semibold text-[#5C6B68] dark:text-slate-400 shrink-0 tabular-nums">
                        {toBnDigits(
                          activeFilter === 'disabled' ? visibleTaught.length : taughtCount
                        )}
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
                      {knowledgeError ? (
                        <div className="px-4 py-5 flex flex-wrap items-center justify-between gap-2 text-[14px]">
                          <span className="text-[#5C6B68] dark:text-slate-400">তথ্য লোড হয়নি</span>
                          <button
                            type="button"
                            onClick={() => void loadKnowledge({ showSyncIndicator: true })}
                            className="kx-kb-focus font-semibold text-[#0F766E] dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
                          >
                            আবার চেষ্টা করুন
                          </button>
                        </div>
                      ) : visibleTaught.length === 0 ? (
                        <div className="px-4 py-5 flex flex-wrap items-center justify-center gap-3 text-[14px] leading-[20px] font-medium text-[#5C6B68] dark:text-slate-400">
                          <span>
                            {isSearching
                              ? 'কিছু পাওয়া যায়নি'
                              : activeFilter === 'disabled'
                                ? 'বন্ধ করা কোনো শেখানো জ্ঞান নেই'
                                : 'এখনো কিছু শেখানো হয়নি'}
                          </span>
                          {!isSearching && activeFilter !== 'disabled' && (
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
                          {visibleTaught.map((item) => renderKnowledgeCard(item))}
                        </div>
                      )}
                    </div>
                  </AccordionBody>
                </section>
              )}

              {/* GROUP 3: উত্তর বাকি (Pending Unanswered) */}
              {showPendingGroup && (
                <section className={groupCardCls} data-testid="knowledge-group-pending">
                  <button
                    id="kb-group-pending-btn"
                    type="button"
                    aria-expanded={isGroupOpen('pending')}
                    aria-controls="kb-group-pending-body"
                    onClick={() => toggleGroup('pending')}
                    className="kx-kb-focus w-full h-[56px] px-3.5 sm:px-4 flex items-center justify-between gap-3 text-left bg-white dark:bg-[#111827] md:hover:bg-[#FFF9EC] dark:md:hover:bg-slate-800/45 transition-colors cursor-pointer"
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
                        {toBnDigits(pendingCount)}
                      </span>
                    </span>
                    <span className="flex items-center gap-2.5 shrink-0">
                      {pendingCount > 0 && (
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
                      {pendingError ? (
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
          </>
        )}
      </div>

      {/* ADD / TEACH / EDIT MODAL */}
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
              <p className="text-[14px] leading-[20px] text-[#5C6B68] dark:text-slate-400 break-words">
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
