import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  MessageSquare,
  Send,
  RefreshCw,
  Phone,
  Copy,
  Check,
  CheckCheck,
  MoreVertical,
  Paperclip,
  Smile,
  Bot,
  UserCheck,
  ShieldBan,
  Trash2,
  ArrowLeft,
  User,
  X,
  AlertTriangle,
  Loader2,
  Image as ImageIcon,
  ShoppingBag,
  MessageCircle,
} from 'lucide-react';
import type {
  AiBrainConfig,
  ChatBotConversation,
  ChatBotMessage,
  ChatBotRetentionConfig,
} from '../../../types';
import {
  blockConversationCustomer,
  blockVisitorIpViaIpTab,
  deleteSingleConversation,
  ensureServerClockCalibrated,
  fetchChatBotConversations,
  fetchXadikServerOutboxStatus,
  markConversationRead,
  releaseConversationToBot,
  replayXadikServerOutbox,
  sendStaffHumanReply,
  syncInboundXadikMerchantEvents,
  takeoverConversation,
  triggerXadikServerBackfill,
  type XadikServerOutboxStatus,
} from '../../../lib/chatBotApiClient';
import {
  addUnifiedStaffReply,
  computeInboxFilterCounts,
  dedupeConversationMessages,
  filterAndSearchConversations,
  mergeConversationsWithUnified,
  mergeDuplicateCustomerThreads,
  readCachedInboxSnapshot,
  reconcileUnifiedConversationFromServer,
  setUnifiedHumanTakeover,
  subscribeChatBotUnifiedSync,
} from '../../../lib/chatBotUnifiedSync';
import {
  formatDhakaTime,
  getCalibratedNowIso,
  getCalibratedNowMs,
  toBanglaDigits,
} from '../../../utils/formatters';
import { isPreviewEnvironment } from '../../../utils/envHelper';
import { getEngineMeta, getSourceBotBadgeLabel } from '../../../lib/aiEngineRegistry';
import { IntegrationLogo } from '../integrations/IntegrationLogo';
import {
  XADIK_SYNC_STATUS_EVENT,
  flushXadikSyncOutbox,
  getXadikSyncStatusSnapshot,
  maxIsoTimestamp,
  persistMaxLastConfirmedAt,
  readPersistedLastConfirmedAt,
  type XadikSyncStatusSnapshot,
} from '../../../lib/xadikSyncOutbox';
import {
  readXadikHandshakeSnapshot,
  resolveXadikDisplayBotName,
} from '../../../lib/aiStatusSnapshot';

interface ChatBotConversationsPanelProps {
  brains: AiBrainConfig[];
  activeBrain?: AiBrainConfig | null;
  retention: ChatBotRetentionConfig;
  initialOpenConversationId?: string | null;
  currentStaffName?: string;
  onRetentionUpdated: (next: ChatBotRetentionConfig) => void;
  onBlockIp?: (ip: string, reason: string) => Promise<void>;
  onNavigateToCustomers?: () => void;
  onRefreshOverview?: () => Promise<void>;
  onCreateOrderFromChat?: (customer: { name?: string; phone?: string; conversationId: string }) => void;
}

type InboxFilterKey = 'all' | 'unread' | 'human' | 'ai_active';

const QUICK_EMOJIS = ['😊', '🙏', '👍', '❤️', '✅', '🚚', '📦', '🛍️', '💬', '✨', '📞', '🤝'];

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  try {
    return formatDhakaTime(iso);
  } catch {
    return iso;
  }
}

function getInitial(name?: string, phone?: string): string {
  const source = (name || phone || 'V').trim();
  if (!source) return 'V';
  return source.charAt(0).toUpperCase();
}

function getAvatarTone(key: string): string {
  const palettes = [
    'bg-[#FDECEF] text-[#B23A55]',
    'bg-sky-50 text-sky-700',
    'bg-emerald-50 text-emerald-700',
    'bg-amber-50 text-amber-800',
    'bg-violet-50 text-violet-700',
    'bg-slate-100 text-slate-700',
  ];
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) % palettes.length;
  }
  return palettes[Math.abs(hash) % palettes.length];
}

function isSafeHref(url: string): boolean {
  if (url.startsWith('/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderRichMessageText(text: string): React.ReactNode {
  if (!text) return null;
  const parts = text.split(/(https?:\/\/[^\s)]+|\/product\/[^\s)]+|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if ((part.startsWith('http://') || part.startsWith('https://') || part.startsWith('/product/')) && isSafeHref(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#B23A55] hover:underline font-medium break-all"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function getPreviewLine(conv: ChatBotConversation): { prefix: string; text: string } {
  const last: ChatBotMessage | undefined = conv.messages?.[conv.messages.length - 1];
  if (!last) return { prefix: '', text: 'কোনো মেসেজ নেই' };
  const cleanText = (last.text || (last.imageUrl ? 'ছবি পাঠিয়েছেন' : '')).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  if (last.sender === 'bot') return { prefix: 'AI: ', text: cleanText };
  if (last.sender === 'staff') return { prefix: 'স্টাফ: ', text: cleanText };
  return { prefix: '', text: cleanText };
}

export const ChatBotConversationsPanel: React.FC<ChatBotConversationsPanelProps> = ({
  brains,
  activeBrain,
  initialOpenConversationId,
  currentStaffName = 'Admin',
  onBlockIp,
  onRefreshOverview,
  onCreateOrderFromChat,
}) => {
  const resolvedActiveBrain = useMemo(
    () => activeBrain || brains.find((b) => b.isActive) || brains.find((b) => b.isConnected) || brains[0] || null,
    [activeBrain, brains]
  );
  const activeEngineMeta = useMemo(
    () => getEngineMeta(resolvedActiveBrain?.provider || resolvedActiveBrain?.id || 'kenax'),
    [resolvedActiveBrain]
  );
  const initialHydration = useMemo(() => {
    const cached = readCachedInboxSnapshot();
    const merged = mergeConversationsWithUnified(cached.length > 0 ? cached : null, {
      page: 1,
      limit: 100,
      filter: 'all',
      includeTest: isPreviewEnvironment(),
    });
    const map = new Map<string, ChatBotConversation>();
    for (const c of merged.items || []) map.set(c.id, c);
    return {
      items: merged.items || [],
      map,
      counts: merged.filterCounts || {
        all: 0,
        unread: 0,
        human_needed: 0,
        ai_active: 0,
        human_takeover: 0,
      },
    };
  }, []);

  const [allConvsById, setAllConvsById] = useState<Map<string, ChatBotConversation>>(
    initialHydration.map
  );
  const [loading, setLoading] = useState(initialHydration.items.length === 0);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{
    synced: number;
    remaining: number;
    round: number;
  } | null>(null);
  const [syncErrorOverride, setSyncErrorOverride] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<InboxFilterKey>('all');
  const [activeConvId, setActiveConvId] = useState<string | null>(
    initialOpenConversationId || null
  );
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(
    Boolean(initialOpenConversationId)
  );
  const isXadikActiveEngine = activeEngineMeta.key === 'xadik_ai';
  const [xadikSnap, setXadikSnap] = useState(() => readXadikHandshakeSnapshot());
  const [serverOutbox, setServerOutbox] = useState<XadikServerOutboxStatus | null>(null);
  const [syncStatus, setSyncStatus] = useState<XadikSyncStatusSnapshot>(() =>
    getXadikSyncStatusSnapshot(readXadikHandshakeSnapshot()?.widgetId || 'default')
  );

  const allConversations = useMemo(() => Array.from(allConvsById.values()), [allConvsById]);
  const filterCounts = useMemo(
    () => computeInboxFilterCounts(allConversations),
    [allConversations]
  );
  const items = useMemo(
    () =>
      filterAndSearchConversations(allConversations, {
        filter: activeFilter,
        search,
      }),
    [allConversations, activeFilter, search]
  );

  const xadikDisplayBotName = isXadikActiveEngine
    ? resolveXadikDisplayBotName(
        serverOutbox?.botName || xadikSnap?.botName,
        activeEngineMeta.shortLabel
      )
    : activeEngineMeta.shortLabel;
  const xadikLogoUrl =
    isXadikActiveEngine && xadikSnap?.botLogoUrl && /^https:\/\//i.test(xadikSnap.botLogoUrl)
      ? xadikSnap.botLogoUrl
      : '';

  const [staffReplyText, setStaffReplyText] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showActionMenu, setShowActionMenu] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteConv, setConfirmDeleteConv] = useState<ChatBotConversation | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const emojiRef = useRef<HTMLDivElement>(null);
  const requestSeqRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const didInitialAutoSelectRef = useRef(false);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice((curr) => (curr?.text === text ? null : curr)), 3500);
  }, []);

  const loadServerOutbox = useCallback(async () => {
    if (!isXadikActiveEngine) return;
    try {
      const st = await fetchXadikServerOutboxStatus();
      const bestServerConfirmed = maxIsoTimestamp(st?.lastConfirmedAt, st?.lastSyncedAt);
      if (bestServerConfirmed) {
        persistMaxLastConfirmedAt(xadikSnap?.widgetId || 'default', bestServerConfirmed);
      }
      setServerOutbox(st);
    } catch {
      // Keep last known server status snapshot on transient network error
    }
  }, [isXadikActiveEngine, xadikSnap?.widgetId]);

  const loadList = useCallback(async (opts?: { silent?: boolean }) => {
    const seq = ++requestSeqRef.current;
    if (!opts?.silent) setLoading(true);
    try {
      // Always fetch the full unfiltered snapshot so filter tab counts never flicker
      const res = await fetchChatBotConversations({
        page: 1,
        limit: 100,
        filter: 'all',
        includeTest: isPreviewEnvironment(),
      });
      if (seq !== requestSeqRef.current) return;
      const list = mergeDuplicateCustomerThreads(res.items || []);
      const fresh = new Map<string, ChatBotConversation>();
      for (const c of list) {
        fresh.set(c.id, { ...c, messages: dedupeConversationMessages(c.messages || []) });
      }
      setAllConvsById(fresh);
      setActiveConvId((prev) => {
        if (initialOpenConversationId && fresh.has(initialOpenConversationId)) {
          didInitialAutoSelectRef.current = true;
          return initialOpenConversationId;
        }
        // Keep the user's currently selected thread locked even when switching filters!
        if (prev && fresh.has(prev)) return prev;
        if (prev) return prev;
        if (
          !didInitialAutoSelectRef.current &&
          typeof window !== 'undefined' &&
          window.innerWidth >= 1024 &&
          list.length > 0
        ) {
          didInitialAutoSelectRef.current = true;
          return list[0].id;
        }
        return null;
      });
    } catch {
      // Hold last valid snapshot on transient fetch errors to avoid count flicker
    } finally {
      if (seq === requestSeqRef.current && !opts?.silent) {
        setLoading(false);
      }
    }
  }, [initialOpenConversationId]);

  useEffect(() => {
    void ensureServerClockCalibrated();
    void loadList();
  }, [loadList]);

  const effectiveXadikWidgetId =
    serverOutbox?.widgetId || xadikSnap?.widgetId || '';

  useEffect(() => {
    const snap = readXadikHandshakeSnapshot();
    const resolvedWidgetId = effectiveXadikWidgetId || snap?.widgetId || '';
    if (!isXadikActiveEngine && !resolvedWidgetId) return;
    setXadikSnap(snap);
    if (isXadikActiveEngine) void loadServerOutbox();
    let cancelled = false;
    const pullInboundMerchantEvents = async (alsoRefreshList = false) => {
      if (cancelled || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
      try {
        const res = await syncInboundXadikMerchantEvents({
          widgetId: resolvedWidgetId || undefined,
          storeKey: resolvedWidgetId || undefined,
          propagateStateToWorker: true,
        });
        if (!cancelled && (res.appliedCount > 0 || alsoRefreshList)) {
          void loadList({ silent: true });
          if (res.appliedCount > 0) void onRefreshOverview?.();
        }
      } catch {}
    };
    void pullInboundMerchantEvents(false);
    const timer = window.setInterval(() => {
      void pullInboundMerchantEvents(true);
    }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isXadikActiveEngine, effectiveXadikWidgetId, loadServerOutbox, loadList, onRefreshOverview]);

  useEffect(() => {
    const onUpdated = () => {
      void loadList({ silent: true });
    };
    const onSyncStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<XadikSyncStatusSnapshot>).detail;
      if (detail) setSyncStatus(detail);
      else setSyncStatus(getXadikSyncStatusSnapshot(xadikSnap?.widgetId || 'default'));
    };
    const unsubscribeUnified = subscribeChatBotUnifiedSync(onUpdated);
    window.addEventListener(XADIK_SYNC_STATUS_EVENT, onSyncStatus);
    return () => {
      unsubscribeUnified();
      window.removeEventListener(XADIK_SYNC_STATUS_EVENT, onSyncStatus);
    };
  }, [loadList, xadikSnap?.widgetId]);

  const handleRetryXadikSync = async () => {
    if (syncInFlightRef.current || syncBusy) return;
    syncInFlightRef.current = true;
    setSyncBusy(true);
    // Clear any stale error immediately when starting a fresh attempt
    setSyncErrorOverride('');
    setSyncProgress({ synced: 0, remaining: serverOutbox?.pendingCount || 0, round: 0 });

    const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
    const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error(label)), ms);
        promise.then(
          (v) => {
            window.clearTimeout(timer);
            resolve(v);
          },
          (e) => {
            window.clearTimeout(timer);
            reject(e);
          }
        );
      });

    try {
      const snap = readXadikHandshakeSnapshot();
      setXadikSnap(snap);
      const widgetId = snap?.widgetId || 'default';
      const ctx = {
        activeProvider: 'xadik_ai',
        xadikConfirmed: Boolean(snap?.xadikConfirmed || serverOutbox?.xadikConnected),
        widgetId,
      };

      let totalServerSynced = 0;
      let latestOutbox: XadikServerOutboxStatus | null = null;
      let latestServerErr = '';
      let disconnected = false;
      let sawHardStop = false;

      // Step 1: Queue missing historical threads/memory once (bounded)
      try {
        const serverBf = await withTimeout(triggerXadikServerBackfill(), 12_000, 'সিঙ্ক সময় শেষ (12s)');
        latestOutbox = serverBf;
        setServerOutbox(serverBf);
        const bfSynced = Number(serverBf.succeeded ?? serverBf.synced ?? 0);
        totalServerSynced += bfSynced;
        setSyncProgress({
          synced: totalServerSynced,
          remaining: Number(serverBf.pendingCount || 0),
          round: 1,
        });
        if (serverBf.remoteStatus === 'disconnected') {
          disconnected = true;
        } else if (bfSynced > 0 && Number(serverBf.pendingCount || 0) === 0) {
          latestServerErr = '';
        } else {
          const bfErr = String(serverBf.lastFailure || serverBf.lastError || '').trim();
          const bfLow = bfErr.toLowerCase();
          if (bfLow.includes('not found') || bfLow.includes('404') || bfLow.includes('not_json')) {
            latestServerErr = bfErr;
            sawHardStop = true;
          }
        }
      } catch (err: any) {
        const msg = String(err?.message || 'সার্ভার ব্যাকফিল অনুরোধ ব্যর্থ হয়েছে');
        latestServerErr = msg;
        if (/failed to fetch|network/i.test(msg)) {
          // Still attempt a replay pass below in case backfill alone hit subrequest limits
          latestServerErr = msg;
        }
      }

      // Step 2: Sequentially drain server outbox until pending === 0 or no progress (zero parallel calls)
      if (!disconnected && !sawHardStop) {
        const MAX_ROUNDS = 12;
        for (let round = 1; round <= MAX_ROUNDS; round++) {
          const prevPending = Number(latestOutbox?.pendingCount ?? serverOutbox?.pendingCount ?? 0);
          if (round > 1 && prevPending <= 0) break;
          if (round > 1) await sleep(650);
          try {
            const rep = await withTimeout(replayXadikServerOutbox(), 15_000, 'রিপ্লে সময় শেষ (15s)');
            const prevOutboxPending = prevPending;
            latestOutbox = rep;
            setServerOutbox(rep);
            const roundSynced = Number(rep.succeeded ?? rep.synced ?? 0);
            const nextPending = Number(rep.pendingCount || 0);
            totalServerSynced += roundSynced;
            setSyncProgress({
              synced: totalServerSynced,
              remaining: nextPending,
              round: round + 1,
            });
            if (rep.remoteStatus === 'disconnected') {
              disconnected = true;
              break;
            }
            if (roundSynced > 0) {
              // Fresh success clears any stale previous error
              latestServerErr = '';
              setSyncErrorOverride('');
            }
            const repErr = String(rep.lastFailure || rep.lastError || '').trim();
            const repLow = repErr.toLowerCase();
            const madeProgress = roundSynced > 0 || (prevOutboxPending > 0 && nextPending < prevOutboxPending);
            if (nextPending === 0) {
              if (Number(rep.failedCount || 0) === 0 || roundSynced > 0) {
                latestServerErr = '';
              }
              break;
            }
            if (repLow.includes('not found') || repLow.includes('404') || repLow.includes('not_json')) {
              latestServerErr = repErr;
              break;
            }
            if (!madeProgress) {
              latestServerErr = repErr || latestServerErr || 'পেন্ডিং ইভেন্টে অগ্রগতি হয়নি';
              break;
            }
          } catch (err: any) {
            latestServerErr = String(err?.message || 'সার্ভার সিঙ্ক পুনরায় চেষ্টা ব্যর্থ হয়েছে');
            break;
          }
        }
      }

      // Step 3: Flush client-side outbox sequentially once (bounded)
      let clientSynced = 0;
      let clientPending = 0;
      let clientFailed = 0;
      let clientErr = '';
      if (!disconnected) {
        try {
          const res = await withTimeout(flushXadikSyncOutbox(ctx, { force: true }), 10_000, 'লোকাল আউটবক্স সময় শেষ');
          setSyncStatus(res.snapshot);
          clientSynced = res.synced;
          clientPending = res.snapshot.pendingCount + res.snapshot.retryingCount;
          clientFailed = res.snapshot.failedCount;
          clientErr = res.snapshot.lastError || '';
        } catch (err: any) {
          clientErr = String(err?.message || '');
        }
      }

      // Step 3b: Also pull inbound merchant/human replies from XADIK storeSyncEvents/{storeKey}/events
      let inboundApplied = 0;
      if (!disconnected) {
        try {
          const resolvedWId = serverOutbox?.widgetId || snap?.widgetId || (widgetId !== 'default' ? widgetId : '');
          const inboundRes = await syncInboundXadikMerchantEvents({
            widgetId: resolvedWId || undefined,
            storeKey: resolvedWId || undefined,
            propagateStateToWorker: true,
          });
          inboundApplied = inboundRes?.appliedCount || 0;
        } catch {}
      }

      const totalConfirmed = totalServerSynced + clientSynced + inboundApplied;
      const remainingPending = Number(latestOutbox?.pendingCount || 0) + clientPending;
      const remainingFailed = Number(latestOutbox?.failedCount || 0) + clientFailed;

      if (disconnected) {
        setSyncErrorOverride('XADIK সংযোগ বিচ্ছিন্ন (disconnected)');
        showToast('err', 'XADIK সংযোগ বিচ্ছিন্ন (disconnected)। আগে Integrations Hub থেকে পুনরায় Connect করুন।');
      } else if (remainingPending === 0 && (totalConfirmed > 0 || remainingFailed === 0)) {
        setSyncErrorOverride('');
        const confirmedIso = maxIsoTimestamp(
          latestOutbox?.lastConfirmedAt,
          latestOutbox?.lastSyncedAt,
          getCalibratedNowIso()
        );
        persistMaxLastConfirmedAt(widgetId, confirmedIso);
        setSyncStatus(getXadikSyncStatusSnapshot(widgetId));
        showToast(
          'ok',
          totalConfirmed > 0
            ? `XADIK সিঙ্ক নিশ্চিত হয়েছে (${toBanglaDigits(totalConfirmed)}টি ইভেন্ট)`
            : 'কোনো পেন্ডিং XADIK ইভেন্ট নেই'
        );
      } else if (totalConfirmed > 0 && remainingPending > 0) {
        const msg = latestServerErr || clientErr || '';
        setSyncErrorOverride(msg || null);
        const confirmedIso = maxIsoTimestamp(
          latestOutbox?.lastConfirmedAt,
          latestOutbox?.lastSyncedAt,
          getCalibratedNowIso()
        );
        persistMaxLastConfirmedAt(widgetId, confirmedIso);
        setSyncStatus(getXadikSyncStatusSnapshot(widgetId));
        showToast(
          'ok',
          `${toBanglaDigits(totalConfirmed)}টি সিঙ্ক হয়েছে, আরও ${toBanglaDigits(remainingPending)}টি বাকি`
        );
      } else {
        const errText = latestServerErr || clientErr || 'মার্চেন্ট এন্ডপয়েন্ট সাড়া দেয়নি';
        setSyncErrorOverride(errText);
        showToast('err', `XADIK সিঙ্ক নিশ্চিত হয়নি: ${errText}`);
      }
      // Refresh inbox snapshot once sync completes
      void loadList({ silent: true });
      void onRefreshOverview?.();
    } finally {
      setSyncProgress(null);
      setSyncBusy(false);
      syncInFlightRef.current = false;
    }
  };

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowActionMenu(false);
      }
      if (emojiRef.current && !emojiRef.current.contains(e.target as Node)) {
        setShowEmojiPicker(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const activeConv = useMemo(() => {
    if (!activeConvId) return null;
    return allConvsById.get(activeConvId) || items.find((c) => c.id === activeConvId) || null;
  }, [allConvsById, items, activeConvId]);

  useEffect(() => {
    // Scroll ONLY the inner messages container so the outer page and sync bar stay put
    const el = messagesScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [activeConv?.id, activeConv?.messages?.length]);

  const handleSelectConversation = async (conv: ChatBotConversation) => {
    setActiveConvId(conv.id);
    setMobileShowThread(true);
    setShowActionMenu(false);
    setShowEmojiPicker(false);
    if ((conv.unreadCount || 0) > 0) {
      const targetIds = conv.mergedIds && conv.mergedIds.length > 0 ? conv.mergedIds : [conv.id];
      await Promise.allSettled(targetIds.map((id) => markConversationRead(id)));
      setAllConvsById((prev) => {
        const cur = prev.get(conv.id);
        if (!cur) return prev;
        const next = new Map(prev);
        next.set(conv.id, { ...cur, unreadCount: 0 });
        return next;
      });
    }
  };

  const handleCopyIp = (ip: string) => {
    if (!ip) return;
    navigator.clipboard?.writeText(ip).catch(() => {});
    setCopiedIp(true);
    window.setTimeout(() => setCopiedIp(false), 1600);
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('err', 'শুধুমাত্র ছবি ফাইল (PNG, JPG, WebP) যুক্ত করা যাবে');
      return;
    }
    if (file.size > 900 * 1024) {
      showToast('err', 'ছবির আকার ৯০০KB এর মধ্যে হতে হবে');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAttachedImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || sendingReply) return;
    const text = staffReplyText.trim();
    const imgToSend = attachedImage || undefined;
    if (!text && !imgToSend) return;

    const targetConvId = activeConv.id;
    const targetMergedIds = activeConv.mergedIds;
    const msgId = `staff-${getCalibratedNowMs()}-${Math.random().toString(36).slice(2, 5)}`;
    const nowIso = getCalibratedNowIso();
    // Instant optimistic update (<100ms): append reply with calibrated Dhaka timestamp & unified messageId
    const optimistic = addUnifiedStaffReply(targetConvId, text, currentStaffName, imgToSend, {
      messageId: msgId,
      timestamp: nowIso,
    });
    if (optimistic) {
      setAllConvsById((prev) => {
        const next = new Map(prev);
        next.set(optimistic.id, { ...(prev.get(optimistic.id) || optimistic), ...optimistic });
        return next;
      });
    }
    setStaffReplyText('');
    setAttachedImage(null);
    setShowEmojiPicker(false);
    setSendingReply(false);
    showToast('ok', 'রিপ্লাই পাঠানো হয়েছে — এই চ্যাটে AI অটো-রিপ্লাই বন্ধ করা হয়েছে');

    // Sync to backend in background without blocking the composer spinner
    void sendStaffHumanReply(targetConvId, text, {
      staffName: currentStaffName,
      imageUrl: imgToSend,
      messageId: msgId,
      timestamp: nowIso,
      mergedIds: targetMergedIds,
    })
      .then((updated) => {
        const confirmedIso = getCalibratedNowIso();
        const widgetId = xadikSnap?.widgetId || 'default';
        persistMaxLastConfirmedAt(widgetId, confirmedIso);
        setSyncStatus(getXadikSyncStatusSnapshot(widgetId));
        if (updated) {
          const reconciled = reconcileUnifiedConversationFromServer(updated) || updated;
          setAllConvsById((prev) => {
            const cur = prev.get(reconciled.id) || prev.get(targetConvId);
            const next = new Map(prev);
            next.set(reconciled.id, {
              ...(cur || reconciled),
              ...reconciled,
              humanTakeover: true,
              aiEnabled: false,
              messages: dedupeConversationMessages([
                ...(cur?.messages || []),
                ...(reconciled.messages || []),
              ]),
            });
            return next;
          });
        }
        void loadServerOutbox();
        void onRefreshOverview?.();
      })
      .catch((err: any) => {
        showToast('err', err?.message || 'সার্ভারে রিপ্লাই সিঙ্ক হয়নি — পরে পুনরায় চেষ্টা করুন');
      });
  };

  const handleTakeOver = async () => {
    if (!activeConv) return;
    setShowActionMenu(false);
    const targetId = activeConv.id;
    const targetMergedIds = activeConv.mergedIds;
    const localUpdated = setUnifiedHumanTakeover(
      targetId,
      true,
      currentStaffName,
      activeConv.customerPhone
    );
    if (localUpdated) {
      setAllConvsById((prev) => {
        const next = new Map(prev);
        next.set(localUpdated.id, { ...(prev.get(localUpdated.id) || localUpdated), ...localUpdated });
        return next;
      });
      showToast('ok', 'চ্যাটটি আপনার অধীনে নেওয়া হয়েছে — AI অটো-রিপ্লাই বন্ধ');
    }
    try {
      const serverUpdated = await takeoverConversation(targetId, currentStaffName, targetMergedIds);
      const widgetId = xadikSnap?.widgetId || 'default';
      persistMaxLastConfirmedAt(widgetId, getCalibratedNowIso());
      setSyncStatus(getXadikSyncStatusSnapshot(widgetId));
      if (serverUpdated) {
        setAllConvsById((prev) => {
          const next = new Map(prev);
          const cur = prev.get(targetId) || prev.get(serverUpdated.id);
          next.set(targetId, {
            ...(cur || serverUpdated),
            ...serverUpdated,
            humanTakeover: true,
            aiEnabled: false,
          });
          return next;
        });
      }
      void loadList({ silent: true });
      void onRefreshOverview?.();
    } catch {}
  };

  const handleReleaseToBot = () => {
    if (!activeConv) return;
    setShowActionMenu(false);
    const targetId = activeConv.id;
    const targetMergedIds = activeConv.mergedIds;
    const localUpdated = setUnifiedHumanTakeover(
      targetId,
      false,
      currentStaffName,
      activeConv.customerPhone
    );
    if (localUpdated) {
      setAllConvsById((prev) => {
        const next = new Map(prev);
        next.set(localUpdated.id, { ...(prev.get(localUpdated.id) || localUpdated), ...localUpdated });
        return next;
      });
      showToast('ok', 'AI অটো-রিপ্লাই পুনরায় চালু করা হয়েছে');
    }
    void releaseConversationToBot(targetId, targetMergedIds)
      .then((serverUpdated) => {
        const widgetId = xadikSnap?.widgetId || 'default';
        persistMaxLastConfirmedAt(widgetId, getCalibratedNowIso());
        setSyncStatus(getXadikSyncStatusSnapshot(widgetId));
        if (serverUpdated) {
          setAllConvsById((prev) => {
            const next = new Map(prev);
            const cur = prev.get(targetId) || prev.get(serverUpdated.id);
            next.set(targetId, {
              ...(cur || serverUpdated),
              ...serverUpdated,
              humanTakeover: false,
              humanRequested: false,
              aiEnabled: true,
              takenOverBy: undefined,
              takenOverAt: undefined,
            });
            return next;
          });
        }
        void loadList({ silent: true });
        void onRefreshOverview?.();
      })
      .catch((err: any) => {
        showToast('err', err?.message || 'সার্ভারে AI চালু সিঙ্ক হয়নি');
      });
  };

  const handleToggleBlockCustomer = async () => {
    if (!activeConv) return;
    setShowActionMenu(false);
    const nextBlocked = !(activeConv.customerBlocked || activeConv.isBlockedIp);
    await blockConversationCustomer(activeConv.id, nextBlocked);
    if (nextBlocked && activeConv.visitorIp && activeConv.visitorIp !== 'unknown' && activeConv.visitorIp !== 'browser') {
      await blockVisitorIpViaIpTab(activeConv.visitorIp, 'চ্যাট ইনবক্স থেকে ব্লক করা হয়েছে').catch(() => {});
      if (onBlockIp) {
        await onBlockIp(activeConv.visitorIp, 'চ্যাট ইনবক্স থেকে ব্লক করা হয়েছে').catch(() => {});
      }
    }
    setAllConvsById((prev) => {
      const cur = prev.get(activeConv.id);
      if (!cur) return prev;
      const next = new Map(prev);
      next.set(activeConv.id, { ...cur, customerBlocked: nextBlocked, isBlockedIp: nextBlocked });
      return next;
    });
    showToast('ok', nextBlocked ? 'কাস্টমার ব্লক করা হয়েছে' : 'কাস্টমার আনব্লক করা হয়েছে');
  };

  const handleDeleteActive = async () => {
    if (!confirmDeleteConv) return;
    const targetIds =
      confirmDeleteConv.mergedIds && confirmDeleteConv.mergedIds.length > 0
        ? confirmDeleteConv.mergedIds
        : [confirmDeleteConv.id];
    await Promise.allSettled(targetIds.map((id) => deleteSingleConversation(id)));
    setAllConvsById((prev) => {
      const next = new Map(prev);
      for (const id of targetIds) next.delete(id);
      next.delete(confirmDeleteConv.id);
      return next;
    });
    if (activeConvId === confirmDeleteConv.id || (activeConvId && targetIds.includes(activeConvId))) {
      setActiveConvId(null);
      setMobileShowThread(false);
    }
    setConfirmDeleteConv(null);
    showToast('ok', 'কথোপকথন মুছে ফেলা হয়েছে');
  };

  const filterTabs: Array<{ key: InboxFilterKey; label: string; count: number }> = [
    { key: 'all', label: 'All', count: filterCounts.all },
    { key: 'unread', label: 'Unread', count: filterCounts.unread },
    {
      key: 'human',
      label: 'Human',
      count: filterCounts.human_needed + filterCounts.human_takeover,
    },
    { key: 'ai_active', label: 'AI Active', count: filterCounts.ai_active },
  ];

  const isCustomerBlocked = Boolean(activeConv?.customerBlocked || activeConv?.isBlockedIp);
  const canSend = Boolean(staffReplyText.trim() || attachedImage) && !sendingReply;

  return (
    <div className="space-y-3">
      {notice && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="বন্ধ করুন"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isXadikActiveEngine && (() => {
        const mergedPending =
          (serverOutbox?.pendingCount || 0) + syncStatus.pendingCount + syncStatus.retryingCount;
        const mergedFailed = Math.max(serverOutbox?.failedCount || 0, syncStatus.failedCount);
        const lastConfirmed = maxIsoTimestamp(
          serverOutbox?.lastConfirmedAt,
          serverOutbox?.lastSyncedAt,
          syncStatus.lastSuccessPushAt,
          readPersistedLastConfirmedAt(xadikSnap?.widgetId || 'default')
        );
        const rawErr =
          syncErrorOverride !== null
            ? syncErrorOverride
            : serverOutbox?.lastFailure ||
              serverOutbox?.lastError ||
              syncStatus.lastError ||
              null;
        const isAllClear = mergedPending === 0 && mergedFailed === 0 && Boolean(lastConfirmed);
        const lastErr = syncBusy || isAllClear ? null : rawErr || null;
        const isDisconnected = serverOutbox?.remoteStatus === 'disconnected';
        const btnLabel = syncBusy
          ? syncProgress
            ? `সিঙ্ক হচ্ছে… (${toBanglaDigits(syncProgress.synced)} সম্পন্ন${
                syncProgress.remaining > 0 ? `, ${toBanglaDigits(syncProgress.remaining)} বাকি` : ''
              })`
            : 'সিঙ্ক হচ্ছে…'
          : 'এখনই সিঙ্ক করুন';
        return (
          <div
            data-testid="xadik-sync-status-bar"
            data-no-translate="true"
            className="relative z-20 shrink-0 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#475569] dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A] dark:text-white">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isDisconnected || (!syncBusy && mergedFailed > 0)
                      ? 'bg-rose-500'
                      : syncBusy || mergedPending > 0
                        ? 'bg-amber-500'
                        : lastConfirmed
                          ? 'bg-emerald-500'
                          : 'bg-slate-400'
                  }`}
                />
                <span>XADIK সিঙ্ক</span>
              </span>
              {isDisconnected && (
                <span className="text-rose-600 font-semibold">সংযোগ বিচ্ছিন্ন</span>
              )}
              <span className="tabular-nums">
                শেষ নিশ্চিত:{' '}
                <strong className="text-[#0F172A] dark:text-slate-100 font-semibold">
                  {lastConfirmed ? formatShortTime(lastConfirmed) : 'এখনো নিশ্চিত নয়'}
                </strong>
              </span>
              <span className="tabular-nums">
                পেন্ডিং: <strong className="text-[#0F172A] dark:text-slate-100 font-semibold">{toBanglaDigits(mergedPending)}</strong>
              </span>
              <span className={`tabular-nums ${mergedFailed > 0 ? 'text-rose-600 font-semibold' : ''}`}>
                ব্যর্থ: <strong>{toBanglaDigits(mergedFailed)}</strong>
              </span>
              <span
                className={`truncate max-w-[260px] ${
                  lastErr ? 'text-rose-600 font-mono text-[10.5px]' : 'text-slate-400'
                }`}
                title={lastErr || 'কোনো ত্রুটি নেই'}
              >
                ত্রুটি: {lastErr || 'নেই'}
              </span>
            </div>
            <button
              type="button"
              disabled={syncBusy}
              onClick={() => void handleRetryXadikSync()}
              className="h-7 px-2.5 rounded-lg border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 hover:border-[#0F766E] text-[11px] font-semibold text-[#0F766E] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3 h-3 ${syncBusy ? 'animate-spin' : ''}`} />
              <span>{btnLabel}</span>
            </button>
          </div>
        );
      })()}

      {/* Two-Pane Full-Height Inbox (no third pane!) */}
      <div className="flex gap-4 h-[calc(100dvh-225px)] min-h-[480px] max-h-[800px]">
        {/* LEFT PANE: Conversation List (~360px on desktop) */}
        <section
          aria-label="চ্যাট তালিকা"
          className={`${
            mobileShowThread ? 'hidden lg:flex' : 'flex'
          } flex-col w-full lg:w-[360px] shrink-0 rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden`}
        >
          {/* Inbox Header */}
          <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#F4F6FA] dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 flex items-center justify-center shrink-0 overflow-hidden">
                {xadikLogoUrl ? (
                  <img src={xadikLogoUrl} alt={xadikDisplayBotName} className="w-full h-full object-cover" />
                ) : (
                  <IntegrationLogo id={activeEngineMeta.logoId} name={xadikDisplayBotName} size={22} />
                )}
              </div>
              <div className="min-w-0">
                <h2 data-no-translate="true" className="text-[15px] font-bold text-[#0F172A] dark:text-white leading-tight truncate">
                  ইনবক্স · {xadikDisplayBotName}
                </h2>
                <p data-no-translate="true" className="text-[11.5px] text-[#64748B] dark:text-slate-400 flex items-center gap-1.5 mt-0.5 tabular-nums truncate">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span>
                    {toBanglaDigits(filterCounts.all)}টি কথোপকথন · সক্রিয় বট: {xadikDisplayBotName}
                  </span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void loadList()}
              title="রিফ্রেশ"
              aria-label="রিফ্রেশ করুন"
              className="w-9 h-9 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-700 text-[#475569] dark:text-slate-300 flex items-center justify-center cursor-pointer transition-colors shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            </button>
          </div>

          {/* Search Input */}
          <div className="px-4 pb-2.5 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="কাস্টমার, ফোন বা মেসেজ খুঁজুন..."
                className="w-full h-9 pl-9 pr-3 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[13px] text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:bg-white focus:border-[#B23A55]/50 focus:ring-2 focus:ring-[#B23A55]/10 transition-colors"
              />
            </div>
          </div>

          {/* Filter Pills with live counts */}
          <div className="px-4 pb-3 border-b border-[#EEF2F7] dark:border-slate-800 shrink-0 overflow-x-auto scrollbar-none">
            <div className="flex items-center gap-1.5 min-w-max">
              {filterTabs.map((tab) => {
                const isActive = activeFilter === tab.key;
                const titleHint =
                  tab.key === 'ai_active'
                    ? `AI চালু (${filterCounts.ai_active}) + মানব (${filterCounts.human_takeover + filterCounts.human_needed}) = সব (${filterCounts.all})`
                    : tab.key === 'unread'
                      ? 'অপঠিত চ্যাট (AI/মানব উভয়ের মধ্যে)'
                      : tab.key === 'human'
                        ? `মানব সক্রিয় (${filterCounts.human_takeover}) + সহায়তা চাওয়া (${filterCounts.human_needed})`
                        : 'মোট কথোপকথন';
                return (
                  <button
                    key={tab.key}
                    type="button"
                    title={titleHint}
                    data-testid={`chat-filter-${tab.key}`}
                    onClick={() => setActiveFilter(tab.key)}
                    className={`h-7 px-2.5 rounded-full text-[11.5px] font-medium whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                      isActive
                        ? 'bg-[#F1F5F9] dark:bg-slate-800 text-[#0F172A] dark:text-white font-semibold'
                        : 'text-[#64748B] dark:text-slate-400 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Independently Scrollable Conversation Rows */}
          <div className="flex-1 min-h-0 overflow-y-auto admin-sidebar-scroll p-2.5 space-y-1.5 bg-[#FAFBFD] dark:bg-slate-950/30">
            {loading && items.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#64748B]">
                <Loader2 className="w-5 h-5 animate-spin text-[#B23A55]" />
                <span>কথোপকথন লোড হচ্ছে...</span>
              </div>
            ) : items.length === 0 ? (
              <div className="py-16 px-6 text-center space-y-2">
                <MessageSquare className="w-8 h-8 mx-auto text-[#CBD5E1]" strokeWidth={1.5} />
                <p className="text-[13px] font-semibold text-[#334155] dark:text-slate-300">
                  কোনো কথোপকথন নেই
                </p>
                <p className="text-[12px] text-[#64748B] dark:text-slate-500">
                  স্টোরফ্রন্ট থেকে কাস্টমার মেসেজ পাঠালে এখানে লাইভ দেখা যাবে।
                </p>
              </div>
            ) : (
              items.map((conv) => {
                const isSelected = activeConv?.id === conv.id;
                const isUnread = (conv.unreadCount || 0) > 0;
                const isHumanReq =
                  Boolean(conv.humanRequested || conv.outcome === 'agent_handoff') &&
                  !conv.humanTakeover;
                const preview = getPreviewLine(conv);
                const displayName = (conv.customerName && conv.customerName !== 'স্টোরফ্রন্ট ক্রেতা') ? conv.customerName : (conv.customerPhone && conv.customerPhone !== 'ভিজিটর' ? conv.customerPhone : `ভিজিটর #${String(conv.id).slice(-4).toUpperCase()}`);

                return (
                  <button
                    key={conv.id}
                    type="button"
                    data-testid={`chat-conv-row-${conv.id}`}
                    data-no-translate="true"
                    onClick={() => handleSelectConversation(conv)}
                    className={`w-full text-left p-3 rounded-xl transition-all cursor-pointer flex items-start gap-3 ${
                      isSelected
                        ? 'bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 border-l-[3px] border-l-[#B23A55] shadow-[0_2px_10px_rgba(15,23,42,0.05)]'
                        : 'bg-white/70 dark:bg-slate-900/60 border border-transparent hover:bg-white dark:hover:bg-slate-900 hover:border-[#E5EAF1] dark:hover:border-slate-800'
                    }`}
                  >
                    {/* Circular Initial Avatar */}
                    <div className="relative shrink-0 mt-0.5">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center text-[14px] font-semibold ${getAvatarTone(
                          displayName + conv.id
                        )}`}
                      >
                        {getInitial(conv.customerName, conv.customerPhone)}
                      </div>
                      {isUnread && (
                        <span
                          aria-label="অপঠিত"
                          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900"
                        />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[13.5px] truncate ${
                            isUnread
                              ? 'font-bold text-[#0F172A] dark:text-white'
                              : 'font-semibold text-[#1E293B] dark:text-slate-100'
                          }`}
                        >
                          {displayName}
                        </span>
                        <span className="text-[11px] text-[#94A3B8] shrink-0 tabular-nums">
                          {formatShortTime(conv.updatedAt)}
                        </span>
                      </div>

                      <div className="text-[11.5px] text-[#64748B] dark:text-slate-400 truncate mt-0.5">
                        {conv.customerPhone || conv.visitorIp}
                      </div>

                      <div className="text-[12px] text-[#475569] dark:text-slate-300 truncate mt-0.5">
                        {preview.prefix && (
                          <span className="font-semibold text-[#334155] dark:text-slate-200">
                            {preview.prefix}
                          </span>
                        )}
                        <span>{preview.text}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {isHumanReq ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                            মানব সহায়তা চাওয়া হয়েছে
                          </span>
                        ) : conv.humanTakeover ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
                            মানব সক্রিয়
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[#F1F5F9] dark:bg-slate-800 text-[#334155] dark:text-slate-300 border border-[#E5EAF1] dark:border-slate-700"
                            title={
                              conv.mergedSources && conv.mergedSources.length > 1
                                ? conv.mergedSources.join(', ')
                                : undefined
                            }
                          >
                            <IntegrationLogo
                              id={getEngineMeta(conv.sourceBot || conv.botId || 'kenax').logoId}
                              name={conv.botName || 'AI'}
                              size={12}
                            />
                            <span>
                              {getSourceBotBadgeLabel(conv.sourceBot || conv.botId, conv.sourceBotLabel)}
                            </span>
                            {conv.mergedSources && conv.mergedSources.length > 1 && (
                              <span className="text-[10px] font-semibold text-[#64748B] dark:text-slate-400">
                                +{conv.mergedSources.length - 1}
                              </span>
                            )}
                          </span>
                        )}

                        {(conv.customerBlocked || conv.isBlockedIp) && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            ব্লকড
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* RIGHT PANE: Active Conversation Thread */}
        <section
          aria-label="মেসেজ থ্রেড"
          className={`${
            mobileShowThread ? 'flex' : 'hidden lg:flex'
          } flex-col flex-1 min-w-0 rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden`}
        >
          {!activeConv ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#F4F6FA] dark:bg-slate-800 flex items-center justify-center text-[#94A3B8] mb-3">
                <MessageSquare className="w-6 h-6" strokeWidth={1.6} />
              </div>
              <p className="text-[14px] font-semibold text-[#334155] dark:text-slate-200">
                একটি কথোপকথন নির্বাচন করুন
              </p>
              <p className="text-[12.5px] text-[#64748B] dark:text-slate-400 mt-1">
                বাম পাশের তালিকা থেকে যেকোনো কাস্টমার চ্যাট খুলে রিপ্লাই দিন।
              </p>
            </div>
          ) : (
            <>
              {/* Message Header */}
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#EEF2F7] dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    className="lg:hidden w-8 h-8 rounded-lg bg-[#F4F6FA] dark:bg-slate-800 flex items-center justify-center text-[#334155] dark:text-slate-200 shrink-0 cursor-pointer"
                    aria-label="তালিকায় ফিরুন"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center text-[14px] font-semibold shrink-0 ${getAvatarTone(
                      (activeConv.customerName || activeConv.customerPhone || 'V') + activeConv.id
                    )}`}
                  >
                    {getInitial(activeConv.customerName, activeConv.customerPhone)}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 data-no-translate="true" className="text-[14.5px] font-bold text-[#0F172A] dark:text-white truncate">
                        {(activeConv.customerName && activeConv.customerName !== 'স্টোরফ্রন্ট ক্রেতা') ? activeConv.customerName : `ভিজিটর #${String(activeConv.id).slice(-4).toUpperCase()}`}
                      </h3>
                      {activeConv.customerPhone && (
                        <a
                          href={`tel:${activeConv.customerPhone.replace(/[^0-9+]/g, '')}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4F6FA] dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 text-[11.5px] font-medium text-[#334155] dark:text-slate-200 hover:border-[#B23A55]/40 transition-colors"
                        >
                          <Phone className="w-3 h-3 text-[#64748B]" />
                          <span className="tabular-nums">{activeConv.customerPhone}</span>
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5 font-mono">
                      <span>IP: {activeConv.visitorIp || 'unknown'}</span>
                      {activeConv.visitorIp && activeConv.visitorIp !== 'unknown' && (
                        <button
                          type="button"
                          onClick={() => handleCopyIp(activeConv.visitorIp)}
                          aria-label="IP কপি করুন"
                          title="IP কপি করুন"
                          className="p-0.5 rounded hover:bg-[#F1F5F9] dark:hover:bg-slate-800 text-[#94A3B8] hover:text-[#334155] cursor-pointer"
                        >
                          {copiedIp ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      )}
                      <span data-no-translate="true" className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#F8FAFC] dark:bg-slate-800 border border-[#E5EAF1] dark:border-slate-700 font-sans text-[10.5px] font-medium text-[#334155] dark:text-slate-300">
                        {xadikLogoUrl ? (
                          <img src={xadikLogoUrl} alt={xadikDisplayBotName} className="w-3 h-3 rounded-xs object-cover" />
                        ) : (
                          <IntegrationLogo id={activeEngineMeta.logoId} name={xadikDisplayBotName} size={12} />
                        )}
                        <span>সক্রিয়: {xadikDisplayBotName}</span>
                      </span>
                      <span data-no-translate="true" className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 font-sans text-[10.5px] font-medium text-[#64748B] dark:text-slate-400">
                        উৎস:{' '}
                        {isXadikActiveEngine && (activeConv.sourceBot === 'xadik_ai' || activeConv.botId === 'xadik_ai')
                          ? xadikDisplayBotName
                          : getSourceBotBadgeLabel(activeConv.sourceBot || activeConv.botId, activeConv.sourceBotLabel)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Single 3-Dot "Chat options" Menu (exact 8 items in exact order) */}
                <div className="relative shrink-0" ref={menuRef}>
                  <button
                    type="button"
                    data-testid="chat-thread-menu-btn"
                    onClick={() => setShowActionMenu((prev) => !prev)}
                    aria-label="Chat options"
                    title="Chat options"
                    className="w-9 h-9 rounded-full border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-700 text-[#475569] dark:text-slate-200 flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {showActionMenu && (() => {
                    const cleanDigits = String(activeConv.customerPhone || '').replace(/[^0-9]/g, '');
                    const hasPhone = cleanDigits.length >= 7;
                    const waDigits = cleanDigits.startsWith('88') ? cleanDigits : `88${cleanDigits.replace(/^0+/, '0')}`;
                    const aiEnabledForChat = !activeConv.humanTakeover;
                    const hasIp = Boolean(activeConv.visitorIp && activeConv.visitorIp !== 'unknown');

                    return (
                      <div
                        role="menu"
                        aria-label="Chat options"
                        className="absolute right-0 top-11 z-40 w-64 rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-lg py-1.5 overflow-hidden"
                      >
                        {/* 1. Create Order */}
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="chat-menu-create-order"
                          onClick={() => {
                            setShowActionMenu(false);
                            onCreateOrderFromChat?.({
                              name: activeConv.customerName,
                              phone: activeConv.customerPhone,
                              conversationId: activeConv.id,
                            });
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#0F172A] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                        >
                          <ShoppingBag className="w-4 h-4 text-[#475569] shrink-0" />
                          <span>Create Order</span>
                        </button>

                        {/* 2. AI Agent — with per-conversation on/off switch */}
                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={aiEnabledForChat}
                          data-testid="chat-menu-ai-toggle"
                          onClick={() => {
                            if (aiEnabledForChat) {
                              void handleTakeOver();
                            } else {
                              void handleReleaseToBot();
                            }
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#0F172A] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 flex items-center justify-between gap-2.5 cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5">
                            <Bot className={`w-4 h-4 shrink-0 ${aiEnabledForChat ? 'text-[#B23A55]' : 'text-[#64748B]'}`} />
                            <span>AI Agent</span>
                          </span>
                          <span
                            aria-hidden="true"
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                              aiEnabledForChat
                                ? 'bg-[#B23A55] border-[#B23A55]'
                                : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                aiEnabledForChat ? 'translate-x-4' : 'translate-x-0.5'
                              }`}
                            />
                          </span>
                        </button>

                        {/* 3. Call (<customer number>) */}
                        {hasPhone ? (
                          <a
                            href={`tel:${String(activeConv.customerPhone || '').replace(/[^0-9+]/g, '')}`}
                            role="menuitem"
                            data-testid="chat-menu-call"
                            onClick={() => setShowActionMenu(false)}
                            className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#0F172A] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                          >
                            <Phone className="w-4 h-4 text-[#475569] shrink-0" />
                            <span className="truncate">Call ({activeConv.customerPhone})</span>
                          </a>
                        ) : (
                          <div
                            role="menuitem"
                            aria-disabled="true"
                            data-testid="chat-menu-call"
                            className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#94A3B8] flex items-center gap-2.5 cursor-not-allowed"
                          >
                            <Phone className="w-4 h-4 shrink-0" />
                            <span className="truncate">Call (No number)</span>
                          </div>
                        )}

                        {/* 4. WhatsApp */}
                        {hasPhone ? (
                          <a
                            href={`https://wa.me/${waDigits}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            role="menuitem"
                            data-testid="chat-menu-whatsapp"
                            onClick={() => setShowActionMenu(false)}
                            className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#0F172A] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                          >
                            <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>WhatsApp</span>
                          </a>
                        ) : (
                          <div
                            role="menuitem"
                            aria-disabled="true"
                            data-testid="chat-menu-whatsapp"
                            className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#94A3B8] flex items-center gap-2.5 cursor-not-allowed"
                          >
                            <MessageCircle className="w-4 h-4 shrink-0" />
                            <span>WhatsApp</span>
                          </div>
                        )}

                        {/* 5. Copy IP */}
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="chat-menu-copy-ip"
                          disabled={!hasIp}
                          onClick={() => {
                            if (activeConv.visitorIp) {
                              void handleCopyIp(activeConv.visitorIp);
                              showToast('ok', `IP copied: ${activeConv.visitorIp}`);
                            }
                            setShowActionMenu(false);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[#0F172A] dark:text-slate-100 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 disabled:text-[#94A3B8] disabled:cursor-not-allowed flex items-center gap-2.5 cursor-pointer"
                        >
                          <Copy className="w-4 h-4 text-[#475569] shrink-0" />
                          <span>Copy IP</span>
                        </button>

                        {/* 6. Divider */}
                        <div className="my-1 border-t border-[#EEF2F7] dark:border-slate-800" />

                        {/* 7. Block Chat */}
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="chat-menu-block"
                          onClick={handleToggleBlockCustomer}
                          className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2.5 cursor-pointer"
                        >
                          <ShieldBan className="w-4 h-4 shrink-0" />
                          <span>{isCustomerBlocked ? 'Unblock Chat' : 'Block Chat'}</span>
                        </button>

                        {/* 8. Delete Chat (always confirm first) */}
                        <button
                          type="button"
                          role="menuitem"
                          data-testid="chat-menu-delete"
                          onClick={() => {
                            setShowActionMenu(false);
                            setConfirmDeleteConv(activeConv);
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2.5 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4 shrink-0" />
                          <span>Delete Chat</span>
                        </button>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Human Takeover Active Strip */}
              {activeConv.humanTakeover && (
                <div className="px-4 sm:px-5 py-2 bg-[#FFF1F4] dark:bg-[#B23A55]/15 border-b border-[#F3D2DA] dark:border-[#B23A55]/30 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#7D2238] dark:text-[#F48AA4]">
                  <span className="flex items-center gap-1.5 font-medium">
                    <UserCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      মানব সাপোর্ট চালু ({activeConv.takenOverBy || 'স্টাফ'}) — এই চ্যাটে AI অটো-রিপ্লাই বন্ধ আছে
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={handleReleaseToBot}
                    className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-[#E5B8C4] dark:border-[#B23A55]/40 text-[#B23A55] text-[11.5px] font-semibold hover:bg-[#FFF8FA] cursor-pointer"
                  >
                    AI চালু করুন
                  </button>
                </div>
              )}

              {/* Messages Canvas */}
              <div
                ref={messagesScrollRef}
                data-no-translate="true"
                data-chat-content="true"
                className="flex-1 min-h-0 overflow-y-auto admin-sidebar-scroll px-4 sm:px-6 py-5 space-y-4 bg-[#F8FAFC] dark:bg-slate-950/60"
              >
                {dedupeConversationMessages(activeConv.messages || []).map((msg) => {
                  const isCustomer = msg.sender === 'customer';
                  const anyMsg = msg as ChatBotMessage & { eventType?: string };
                  const isXadikMerchantHuman =
                    anyMsg.eventType === 'human_reply' ||
                    anyMsg.eventType === 'merchant_reply' ||
                    msg.sourceBot === 'xadik_human' ||
                    String(msg.sourceBotLabel || '').includes('মানুষ · XADIK');
                  const isStaff = msg.sender === 'staff' || isXadikMerchantHuman;
                  const msgSourceKey = isStaff
                    ? isXadikMerchantHuman
                      ? 'xadik_human'
                      : 'human'
                    : msg.sourceBot || activeConv.sourceBot || activeConv.botId || 'kenax';
                  const msgMeta = getEngineMeta(isXadikMerchantHuman ? 'xadik_ai' : msgSourceKey);
                  const msgLabel = isXadikMerchantHuman
                    ? 'মানুষ · XADIK'
                    : isStaff
                      ? `Human${msg.staffName ? ` · ${msg.staffName}` : ''}`
                      : isXadikActiveEngine && msgMeta.key === 'xadik_ai'
                        ? xadikDisplayBotName
                        : getSourceBotBadgeLabel(msgSourceKey, msg.sourceBotLabel || activeConv.sourceBotLabel);
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isCustomer ? 'items-start' : 'items-end'}`}
                    >
                      <div className="flex items-center gap-1 text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1 px-1">
                        {isCustomer ? (
                          <User className="w-3 h-3" />
                        ) : isStaff ? (
                          <UserCheck className="w-3 h-3 text-sky-600" />
                        ) : (
                          <IntegrationLogo id={msgMeta.logoId} name={msgMeta.label} size={13} />
                        )}
                        <span>
                          {isCustomer
                            ? activeConv.customerName || 'কাস্টমার'
                            : msgLabel}
                        </span>
                        {!isCustomer && !isStaff && msg.answerSourceLabel && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                            {msg.answerSourceLabel}
                          </span>
                        )}
                      </div>

                      <div
                        className={`max-w-[82%] sm:max-w-[62%] rounded-2xl px-4 py-2.5 bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] text-[13.5px] leading-relaxed text-[#1E293B] dark:text-slate-100 whitespace-pre-wrap break-words ${
                          isCustomer ? 'rounded-tl-md' : 'rounded-tr-md'
                        }`}
                      >
                        {msg.imageUrl && (
                          <a
                            href={msg.imageUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block mb-2 overflow-hidden rounded-xl border border-[#E5EAF1]"
                          >
                            <img
                              src={msg.imageUrl}
                              alt="সংযুক্ত ছবি"
                              className="max-h-56 w-auto object-cover"
                            />
                          </a>
                        )}
                        {renderRichMessageText(msg.text)}
                      </div>

                      <div className="flex items-center gap-1 text-[10.5px] text-[#94A3B8] mt-1 px-1 tabular-nums">
                        <span>{formatShortTime(msg.timestamp)}</span>
                        {!isCustomer && (
                          <CheckCheck className="w-3.5 h-3.5 text-sky-500" />
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Pending Image Preview Strip */}
              {attachedImage && (
                <div className="px-4 py-2 border-t border-[#EEF2F7] bg-[#FAFBFD] dark:bg-slate-900 flex items-center gap-2.5">
                  <div className="relative w-12 h-12 rounded-lg overflow-hidden border border-[#E5EAF1] shrink-0">
                    <img src={attachedImage} alt="preview" className="w-full h-full object-cover" />
                  </div>
                  <div className="text-xs text-[#475569] flex items-center gap-1.5 flex-1 min-w-0">
                    <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">ছবি সংযুক্ত করা হয়েছে</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachedImage(null)}
                    className="p-1.5 rounded-lg text-[#64748B] hover:bg-slate-200/70 cursor-pointer"
                    aria-label="ছবি সরান"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Composer */}
              <form
                onSubmit={handleSendReply}
                className="px-3 sm:px-4 py-3 border-t border-[#EEF2F7] dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2 shrink-0"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleImagePick}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="ছবি যুক্ত করুন"
                  aria-label="ছবি যুক্ত করুন"
                  className="w-9 h-9 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] text-[#64748B] hover:text-[#334155] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                >
                  <Paperclip className="w-4 h-4" />
                </button>

                <div className="relative shrink-0" ref={emojiRef}>
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker((prev) => !prev)}
                    title="ইমোজি"
                    aria-label="ইমোজি"
                    className="w-9 h-9 rounded-xl border border-[#E5EAF1] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] text-[#64748B] hover:text-[#334155] flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <Smile className="w-4 h-4" />
                  </button>

                  {showEmojiPicker && (
                    <div className="absolute left-0 bottom-11 z-40 p-2 rounded-xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 shadow-lg grid grid-cols-6 gap-1 w-52">
                      {QUICK_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            setStaffReplyText((prev) => prev + emoji);
                            setShowEmojiPicker(false);
                          }}
                          className="h-8 rounded-lg hover:bg-[#F4F6FA] dark:hover:bg-slate-800 text-base flex items-center justify-center cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <input
                  type="text"
                  data-testid="chat-composer-input"
                  value={staffReplyText}
                  onChange={(e) => setStaffReplyText(e.target.value)}
                  placeholder="Type a message... (AI will auto-reply if enabled)"
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-transparent text-[13.5px] text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none"
                />

                <button
                  type="submit"
                  data-testid="chat-composer-send"
                  disabled={!canSend}
                  className={`h-9 px-4 rounded-xl text-[13px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                    canSend
                      ? 'bg-[#B23A55] hover:bg-[#992F47] text-white cursor-pointer'
                      : 'bg-[#E2E8F0] dark:bg-slate-800 text-[#94A3B8] cursor-not-allowed'
                  }`}
                >
                  {sendingReply ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <span>পাঠান</span>
                  )}
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </>
          )}
        </section>
      </div>

      {/* Delete Confirmation Dialog */}
      {confirmDeleteConv && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                  এই কথোপকথন মুছবেন?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteConv(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-[13px] text-[#475569] dark:text-slate-300">
              <p>
                এই চ্যাটটি স্থায়ীভাবে মুছে যাবে। এর সাথে যুক্ত কোনো অর্ডার বা কাস্টমার তথ্য মুছবে না।
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteConv(null)}
                  className="h-9 px-4 rounded-xl border border-[#E5EAF1] dark:border-slate-700 font-semibold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={handleDeleteActive}
                  className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
                >
                  মুছে ফেলুন
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
