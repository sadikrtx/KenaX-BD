import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import {
  DEFAULT_RETENTION_CONFIG,
  isTestOrderRecord,
} from './chatBotBrainEngine';
import {
  evaluateChatBotRules,
  searchCatalogHierarchicalMatrix,
} from './chatBotRuleMatcher';
import { isPreviewEnvironment } from '../utils/envHelper';
import type { ChatBotOverviewResponse } from './chatBotApiClient';
import type {
  AiBrainConfig,
  ChatBotConversation,
  ChatBotDailyAggregate,
  ChatBotMessage,
  ChatBotRuleStat,
  Order,
  Product,
  SiteSettings,
} from '../types';

export const CHATBOT_CONVS_STORAGE_KEY = 'kenax_chatbot_unified_conversations_v1';
export const CHATBOT_INBOX_CACHE_STORAGE_KEY = 'kenax_chatbot_inbox_cache_v1';
export const CHATBOT_RUNTIME_STORAGE_KEY = 'kenax_chatbot_runtime_snapshot_v1';
export const CHATBOT_UNIFIED_UPDATED_EVENT = 'kenax-chatbot-unified-updated';
const CHATBOT_RUNTIME_DOC_ID = 'chatBotRuntime';

export function cacheInboxSnapshot(items: ChatBotConversation[]): void {
  if (typeof window === 'undefined' || !Array.isArray(items)) return;
  try {
    localStorage.setItem(
      CHATBOT_INBOX_CACHE_STORAGE_KEY,
      JSON.stringify({ updatedAt: new Date().toISOString(), items: items.slice(0, 120) })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function readCachedInboxSnapshot(): ChatBotConversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CHATBOT_INBOX_CACHE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
    return list.filter((c: any) => c && typeof c === 'object' && typeof c.id === 'string');
  } catch {
    return [];
  }
}

export interface ChatBotRuntimeSnapshot {
  brains?: AiBrainConfig[];
  connectedCount?: number;
  activeBrainId?: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
  updatedAt?: string;
}

export function notifyChatBotUnifiedUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHATBOT_UNIFIED_UPDATED_EVENT));
  }
}

export function isJsonContentResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.toLowerCase().includes('application/json');
}

export function loadUnifiedBotConversations(): ChatBotConversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CHATBOT_CONVS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c) => c && typeof c === 'object' && typeof c.id === 'string')
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
  } catch {
    return [];
  }
}

export function saveUnifiedBotConversations(convs: ChatBotConversation[]) {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = [...convs]
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      )
      .slice(0, 150);
    localStorage.setItem(CHATBOT_CONVS_STORAGE_KEY, JSON.stringify(trimmed));
    notifyChatBotUnifiedUpdated();
  } catch {
    // Ignore storage quota errors
  }
}

export function recordStorefrontChatExchange(params: {
  conversationId?: string;
  customerText: string;
  botReplyText: string;
  botId?: string;
  botName?: string;
  sourceBot?: string;
  sourceBotLabel?: string;
  customerName?: string;
  customerPhone?: string;
  outcome?: ChatBotConversation['outcome'];
  orderId?: string;
  matchedRuleId?: string;
  humanRequested?: boolean;
  isTest?: boolean;
}): string {
  const nowIso = new Date().toISOString();
  const convId =
    params.conversationId ||
    `sf-conv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const existingList = loadUnifiedBotConversations();
  const idx = existingList.findIndex((c) => c.id === convId);
  const existing = idx >= 0 ? existingList[idx] : null;
  const srcBot = params.sourceBot || existing?.sourceBot || params.botId || 'kenax';
  const srcLabel = params.sourceBotLabel || existing?.sourceBotLabel || params.botName || 'KenaX Built-in';

  const userItem: ChatBotMessage = {
    id: `msg-u-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    sender: 'customer',
    sourceBot: 'customer',
    sourceBotLabel: 'Customer',
    text: params.customerText,
    timestamp: nowIso,
  };
  const nextMessages: ChatBotMessage[] = [...(existing?.messages || []), userItem];
  if (params.botReplyText && params.botReplyText.trim()) {
    const botItem: ChatBotMessage = {
      id: `msg-b-${Date.now() + 1}-${Math.random().toString(36).slice(2, 5)}`,
      sender: 'bot',
      sourceBot: params.sourceBot || srcBot,
      sourceBotLabel: params.sourceBotLabel || srcLabel,
      text: params.botReplyText,
      ruleMatchedId: params.matchedRuleId,
      readStatus: 'read',
      timestamp: nowIso,
    };
    nextMessages.push(botItem);
  }
  const dedupedMessages = dedupeConversationMessages(nextMessages);

  const humanRequested = Boolean(
    params.humanRequested ||
      params.outcome === 'agent_handoff' ||
      (existing?.humanRequested && !existing?.humanTakeover)
  );

  const nextConv: ChatBotConversation = {
    id: convId,
    customerPhone:
      params.customerPhone || existing?.customerPhone || 'ভিজিটর',
    customerName:
      params.customerName || existing?.customerName || 'স্টোরফ্রন্ট ক্রেতা',
    visitorIp: existing?.visitorIp || 'browser',
    botId: existing?.botId || params.botId || 'brain-kenax-default',
    botName: existing?.botName || params.botName || 'KenaX AI Assistant',
    sourceBot: existing?.sourceBot || srcBot,
    sourceBotLabel: existing?.sourceBotLabel || srcLabel,
    messages: dedupedMessages.slice(-60),
    sessionMemory: existing?.sessionMemory || {},
    outcome:
      params.outcome ||
      (params.orderId ? 'ordered' : humanRequested ? 'agent_handoff' : existing?.outcome || 'inquiry'),
    orderId: params.orderId || existing?.orderId,
    isTest: Boolean(params.isTest || existing?.isTest),
    humanTakeover: existing?.humanTakeover || false,
    takenOverBy: existing?.takenOverBy,
    takenOverAt: existing?.takenOverAt,
    humanRequested,
    humanRequestedAt: humanRequested ? existing?.humanRequestedAt || nowIso : undefined,
    unreadCount:
      dedupedMessages.length > (existing?.messages?.length || 0)
        ? (existing?.unreadCount || 0) + 1
        : existing?.unreadCount || 0,
    customerBlocked: existing?.customerBlocked || false,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  const nextList =
    idx >= 0
      ? existingList.map((item, i) => (i === idx ? nextConv : item))
      : [nextConv, ...existingList];

  saveUnifiedBotConversations(nextList);
  return convId;
}

export function addUnifiedStaffReply(
  convId: string,
  text: string,
  staffName = 'Staff',
  imageUrl?: string
): ChatBotConversation | null {
  const list = loadUnifiedBotConversations();
  const idx = list.findIndex((c) => c.id === convId);
  if (idx < 0) return null;
  const nowIso = new Date().toISOString();
  const prev = list[idx];
  const updated: ChatBotConversation = {
    ...prev,
    humanTakeover: true,
    humanRequested: false,
    unreadCount: 0,
    takenOverBy: staffName,
    takenOverAt: prev.takenOverAt || nowIso,
    messages: [
      ...(prev.messages || []),
      {
        id: `staff-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        sender: 'staff' as const,
        sourceBot: 'human',
        sourceBotLabel: 'Human',
        text: text.trim(),
        staffName,
        imageUrl: imageUrl || undefined,
        readStatus: 'read' as const,
        timestamp: nowIso,
      },
    ].slice(-80),
    updatedAt: nowIso,
  };
  saveUnifiedBotConversations(list.map((c, i) => (i === idx ? updated : c)));
  return updated;
}

export function setUnifiedHumanTakeover(
  convId: string,
  takeover: boolean,
  staffName = 'Staff'
): ChatBotConversation | null {
  const list = loadUnifiedBotConversations();
  const idx = list.findIndex((c) => c.id === convId);
  if (idx < 0) return null;
  const nowIso = new Date().toISOString();
  const prev = list[idx];
  const updated: ChatBotConversation = {
    ...prev,
    humanTakeover: takeover,
    humanRequested: false,
    unreadCount: takeover ? 0 : prev.unreadCount,
    takenOverBy: takeover ? staffName : undefined,
    takenOverAt: takeover ? nowIso : undefined,
    updatedAt: nowIso,
  };
  saveUnifiedBotConversations(list.map((c, i) => (i === idx ? updated : c)));
  return updated;
}

export function markUnifiedConversationRead(convId: string): ChatBotConversation | null {
  const list = loadUnifiedBotConversations();
  const idx = list.findIndex((c) => c.id === convId);
  if (idx < 0) return null;
  const prev = list[idx];
  if (!prev.unreadCount) return prev;
  const updated: ChatBotConversation = { ...prev, unreadCount: 0 };
  saveUnifiedBotConversations(list.map((c, i) => (i === idx ? updated : c)));
  return updated;
}

export function flagUnifiedHumanRequest(convId: string): ChatBotConversation | null {
  const list = loadUnifiedBotConversations();
  const idx = list.findIndex((c) => c.id === convId);
  if (idx < 0) return null;
  const nowIso = new Date().toISOString();
  const prev = list[idx];
  const updated: ChatBotConversation = {
    ...prev,
    humanRequested: true,
    humanRequestedAt: nowIso,
    outcome: prev.outcome === 'ordered' ? 'ordered' : 'agent_handoff',
    unreadCount: (prev.unreadCount || 0) + 1,
    updatedAt: nowIso,
  };
  saveUnifiedBotConversations(list.map((c, i) => (i === idx ? updated : c)));
  return updated;
}

export function setUnifiedCustomerBlocked(
  convId: string,
  blocked: boolean
): ChatBotConversation | null {
  const list = loadUnifiedBotConversations();
  const idx = list.findIndex((c) => c.id === convId);
  if (idx < 0) return null;
  const updated: ChatBotConversation = {
    ...list[idx],
    customerBlocked: blocked,
    isBlockedIp: blocked,
    updatedAt: new Date().toISOString(),
  };
  saveUnifiedBotConversations(list.map((c, i) => (i === idx ? updated : c)));
  return updated;
}

export function getUnifiedConversationById(convId: string): ChatBotConversation | null {
  return loadUnifiedBotConversations().find((c) => c.id === convId) || null;
}

export function deleteUnifiedBotConversation(convId: string) {
  const list = loadUnifiedBotConversations().filter((c) => c.id !== convId);
  saveUnifiedBotConversations(list);
}

export function deleteUnifiedBotConversationsByPhone(phone: string) {
  const normalized = String(phone || '').trim();
  const list = loadUnifiedBotConversations().filter(
    (c) => String(c.customerPhone || '').trim() !== normalized
  );
  saveUnifiedBotConversations(list);
}

export function clearUnifiedBotConversations() {
  saveUnifiedBotConversations([]);
}

export function purgeUnifiedBotTestConversations(): number {
  const all = loadUnifiedBotConversations();
  const kept = all.filter((c) => !c.isTest);
  saveUnifiedBotConversations(kept);
  return all.length - kept.length;
}

export interface ChatInboxFilterCounts {
  all: number;
  unread: number;
  human_needed: number;
  ai_active: number;
  human_takeover: number;
}

export function normalizeSearchText(input?: string | null): string {
  return String(input || '').normalize('NFC').toLowerCase().trim();
}

export function dedupeConversationMessages(msgs: ChatBotMessage[] = []): ChatBotMessage[] {
  const out: ChatBotMessage[] = [];
  const seenIds = new Set<string>();
  const seenPairs = new Set<string>();
  const norm = (s?: string) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();

  const getMsgKeys = (m: ChatBotMessage): string[] => {
    const anyM = m as ChatBotMessage & { eventId?: string };
    return [m.externalMessageId, anyM.eventId, m.id]
      .map((v) => String(v || '').trim())
      .filter(Boolean);
  };

  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (!m) continue;
    const keys = getMsgKeys(m);
    if (keys.some((k) => seenIds.has(k))) continue;

    const mNorm = norm(m.text);
    const mMs = Date.parse(m.timestamp || '') || 0;

    // Detect replayed identical (customer -> bot) exchange pair at ANY later timestamp
    const nextMsg = msgs[i + 1];
    if (m.sender === 'customer' && mNorm && nextMsg && nextMsg.sender === 'bot') {
      const nextNorm = norm(nextMsg.text);
      if (nextNorm) {
        const pairKey = `${mNorm}\u0000${nextNorm}`;
        if (seenPairs.has(pairKey)) {
          // Skip both replayed customer and bot messages
          keys.forEach((k) => seenIds.add(k));
          getMsgKeys(nextMsg).forEach((k) => seenIds.add(k));
          i += 1;
          continue;
        }
        seenPairs.add(pairKey);
      }
    }

    const dupIdx = mNorm
      ? out.findIndex((existing) => {
          if (existing.sender !== m.sender) return false;
          const eNorm = norm(existing.text);
          if (!eNorm) return false;
          const isExact = eNorm === mNorm;
          const isSub = eNorm.includes(mNorm) || mNorm.includes(eNorm);
          if (!isExact && !isSub) return false;
          const eMs = Date.parse(existing.timestamp || '') || 0;
          if (!mMs || !eMs) return true;
          const diff = Math.abs(mMs - eMs);
          // Same-exchange replay window (2 min exact/sub; 60 min for truncated parenthetical tail match)
          if (diff <= 120_000) return true;
          if (!isExact && diff <= 3_600_000 && Math.min(eNorm.length, mNorm.length) >= 6) return true;
          return false;
        })
      : -1;

    if (dupIdx >= 0) {
      // Always keep the fuller Bangla/UTF-8 text
      const existing = out[dupIdx];
      if (mNorm.length > norm(existing.text).length) {
        out[dupIdx] = { ...existing, ...m, text: m.text };
      }
      keys.forEach((k) => seenIds.add(k));
      continue;
    }

    keys.forEach((k) => seenIds.add(k));
    out.push(m);
  }
  return out;
}

function dedupeMessagesList(msgs: ChatBotMessage[] = []): ChatBotMessage[] {
  return dedupeConversationMessages(msgs);
}

export function isConversationHumanNeeded(c: ChatBotConversation): boolean {
  return (
    !c.humanTakeover &&
    (c.humanRequested === true || (c.outcome === 'agent_handoff' && c.humanRequested !== false))
  );
}

export function computeInboxFilterCounts(convs: ChatBotConversation[]): ChatInboxFilterCounts {
  const humanTakeoverCount = convs.filter((c) => Boolean(c.humanTakeover)).length;
  return {
    all: convs.length,
    unread: convs.filter((c) => (c.unreadCount || 0) > 0).length,
    human_needed: convs.filter(isConversationHumanNeeded).length,
    ai_active: convs.length - humanTakeoverCount,
    human_takeover: humanTakeoverCount,
  };
}

export function filterAndSearchConversations(
  convs: ChatBotConversation[],
  params: {
    filter?: string;
    search?: string;
    outcome?: string;
    botId?: string;
  }
): ChatBotConversation[] {
  let list = convs;
  if (params.filter === 'unread') {
    list = list.filter((c) => (c.unreadCount || 0) > 0);
  } else if (params.filter === 'human_needed') {
    list = list.filter(isConversationHumanNeeded);
  } else if (params.filter === 'ai_active') {
    list = list.filter((c) => !c.humanTakeover);
  }

  if (params.outcome && params.outcome !== 'all') {
    list = list.filter((c) => c.outcome === params.outcome);
  }
  if (params.botId && params.botId !== 'all') {
    list = list.filter((c) => c.botId === params.botId);
  }
  if (params.search && params.search.trim()) {
    const q = normalizeSearchText(params.search);
    list = list.filter(
      (c) =>
        normalizeSearchText(c.customerName).includes(q) ||
        normalizeSearchText(c.customerPhone).includes(q) ||
        normalizeSearchText(c.visitorIp).includes(q) ||
        normalizeSearchText(c.botName).includes(q) ||
        (c.messages || []).some((m) => normalizeSearchText(m.text).includes(q))
    );
  }

  return [...list].sort(
    (a, b) =>
      new Date(b.updatedAt || b.createdAt || 0).getTime() -
      new Date(a.updatedAt || a.createdAt || 0).getTime()
  );
}

function mergeMessagesPreservingFullText(
  prevMsgs: ChatBotMessage[] = [],
  nextMsgs: ChatBotMessage[] = []
): ChatBotMessage[] {
  if (!prevMsgs.length) return dedupeMessagesList(nextMsgs);
  if (!nextMsgs.length) return dedupeMessagesList(prevMsgs);
  const prevById = new Map<string, ChatBotMessage>();
  for (const m of prevMsgs) {
    if (m?.id) prevById.set(m.id, m);
  }
  const result = nextMsgs.map((nm) => {
    const pm = nm?.id ? prevById.get(nm.id) : undefined;
    if (pm) {
      const prevText = String(pm.text || '');
      const nextText = String(nm.text || '');
      // Never let a truncated server copy overwrite a richer local UTF-8/Bangla message
      const keepPrevText =
        prevText.length > nextText.length &&
        (nextText.length === 0 || prevText.normalize('NFC').includes(nextText.normalize('NFC')));
      return {
        ...pm,
        ...nm,
        text: keepPrevText ? prevText : nextText,
        sourceBot: nm.sourceBot || pm.sourceBot,
        sourceBotLabel: nm.sourceBotLabel || pm.sourceBotLabel,
      };
    }
    // Check if an identical sender message exists locally with fuller Bangla text
    const nextText = String(nm.text || '').normalize('NFC').trim();
    if (nextText) {
      const fullerMatch = prevMsgs.find((pmItem) => {
        if (pmItem.sender !== nm.sender) return false;
        const pNorm = String(pmItem.text || '').normalize('NFC').trim();
        if (pNorm.length <= nextText.length || !pNorm.includes(nextText)) return false;
        const tDiff = Math.abs(
          new Date(pmItem.timestamp || 0).getTime() - new Date(nm.timestamp || 0).getTime()
        );
        return Number.isFinite(tDiff) && tDiff <= 120_000;
      });
      if (fullerMatch) {
        return {
          ...nm,
          text: fullerMatch.text,
          sourceBot: nm.sourceBot || fullerMatch.sourceBot,
          sourceBotLabel: nm.sourceBotLabel || fullerMatch.sourceBotLabel,
        };
      }
    }
    return nm;
  });
  return dedupeMessagesList(result);
}

export function mergeConversationsWithUnified(
  serverItems: ChatBotConversation[] | null,
  params: {
    page?: number;
    limit?: number;
    search?: string;
    outcome?: string;
    filter?: string;
    botId?: string;
    includeTest?: boolean;
    onlyTest?: boolean;
  }
): {
  items: ChatBotConversation[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  filterCounts: ChatInboxFilterCounts;
  storageStartedAt: string;
} {
  const unified = loadUnifiedBotConversations();
  const map = new Map<string, ChatBotConversation>();

  for (const item of unified) {
    map.set(item.id, item);
  }
  for (const item of serverItems || []) {
    if (!item?.id) continue;
    const prev = map.get(item.id);
    if (!prev || (item.messages?.length || 0) >= (prev.messages?.length || 0)) {
      const mergedMessages = mergeMessagesPreservingFullText(prev?.messages || [], item.messages || []);
      map.set(item.id, {
        ...prev,
        ...item,
        messages: mergedMessages,
        sourceBot: item.sourceBot || prev?.sourceBot,
        sourceBotLabel: item.sourceBotLabel || prev?.sourceBotLabel,
        unreadCount: item.unreadCount ?? prev?.unreadCount ?? 0,
        humanRequested: item.humanRequested ?? prev?.humanRequested ?? false,
        customerBlocked: item.customerBlocked ?? prev?.customerBlocked ?? false,
      });
    } else if (prev) {
      map.set(item.id, {
        ...prev,
        messages: mergeMessagesPreservingFullText(prev.messages || [], prev.messages || []),
        unreadCount: item.unreadCount ?? prev.unreadCount ?? 0,
        humanRequested: item.humanRequested ?? prev.humanRequested ?? false,
        customerBlocked: item.customerBlocked ?? prev.customerBlocked ?? false,
      });
    }
  }

  // Collapse stale local sf-conv-* duplicates when a matching server conv-* exists with same customer message
  const serverValues = Array.from(map.values()).filter((c) => !String(c.id || '').startsWith('sf-conv-'));
  const normTxt = (s?: string) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const baseMergedRaw = Array.from(map.values()).filter((c) => {
    if (!String(c.id || '').startsWith('sf-conv-') || serverValues.length === 0) return true;
    const cFirstCust = normTxt((c.messages || []).find((m) => m.sender === 'customer')?.text);
    const cMs = Date.parse(c.createdAt || c.updatedAt || '') || 0;
    if (!cFirstCust) return true;
    const matchedServer = serverValues.some((sc) => {
      const scMs = Date.parse(sc.createdAt || sc.updatedAt || '') || 0;
      if (cMs && scMs && Math.abs(cMs - scMs) > 120_000) return false;
      return (sc.messages || []).some((m) => m.sender === 'customer' && normTxt(m.text).includes(cFirstCust));
    });
    return !matchedServer;
  });
  let baseMerged = baseMergedRaw.map((c) => ({ ...c, messages: dedupeMessagesList(c.messages || []) }));

  const includeTest = params.includeTest ?? isPreviewEnvironment();
  if (params.onlyTest) {
    baseMerged = baseMerged.filter((c) => Boolean(c.isTest));
  } else if (!includeTest) {
    baseMerged = baseMerged.filter((c) => !c.isTest);
  }

  const filterCounts = computeInboxFilterCounts(baseMerged);
  const merged = filterAndSearchConversations(baseMerged, {
    filter: params.filter,
    outcome: params.outcome,
    botId: params.botId,
    search: params.search,
  });

  const page = Math.max(1, params.page || 1);
  const limit = Math.max(1, params.limit || 50);
  const total = merged.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  const paged = merged.slice(start, start + limit);

  const oldest = merged.length > 0 ? merged[merged.length - 1].createdAt : '';

  return {
    items: paged,
    total,
    page,
    limit,
    totalPages,
    filterCounts,
    storageStartedAt: oldest || '',
  };
}

export function loadLocalRuntimeSnapshot(): ChatBotRuntimeSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CHATBOT_RUNTIME_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ChatBotRuntimeSnapshot;
  } catch {
    return null;
  }
}

export async function loadChatBotRuntimeSnapshot(): Promise<ChatBotRuntimeSnapshot | null> {
  const local = loadLocalRuntimeSnapshot();
  try {
    if (db) {
      const snap = await getDoc(doc(db, 'websiteSettings', CHATBOT_RUNTIME_DOC_ID));
      if (snap.exists()) {
        const remote = snap.data() as ChatBotRuntimeSnapshot;
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(CHATBOT_RUNTIME_STORAGE_KEY, JSON.stringify(remote));
          } catch {}
        }
        return remote;
      }
    }
  } catch {
    // Fall back to local cache silently
  }
  return local;
}

export async function saveChatBotRuntimeSnapshot(
  snapshot: ChatBotRuntimeSnapshot
): Promise<void> {
  const nowIso = new Date().toISOString();
  const sanitized: ChatBotRuntimeSnapshot = {
    brains: (snapshot.brains || []).map((b) => ({
      id: b.id,
      name: b.name,
      provider: b.provider,
      connectionMethod: b.connectionMethod,
      model: b.model,
      baseUrl: b.baseUrl,
      isConnected: Boolean(b.isConnected),
      hasKey: Boolean(b.hasKey),
      maskedKey: b.maskedKey,
      lastTestedAt: b.lastTestedAt,
      lastTestOk: b.lastTestOk,
      lastTestMessage: b.lastTestMessage,
      isBuiltIn: b.isBuiltIn,
      createdAt: b.createdAt || snapshot.updatedAt || nowIso,
      updatedAt: b.updatedAt || nowIso,
    })),
    connectedCount: Number(snapshot.connectedCount || 0),
    activeBrainId: snapshot.activeBrainId,
    lastTestedAt: snapshot.lastTestedAt,
    lastTestOk: snapshot.lastTestOk,
    lastTestMessage: snapshot.lastTestMessage,
    updatedAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CHATBOT_RUNTIME_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {}
  }

  try {
    if (db) {
      await setDoc(doc(db, 'websiteSettings', CHATBOT_RUNTIME_DOC_ID), sanitized, {
        merge: true,
      });
    }
  } catch {
    // Expected when non-admin views storefront or offline
  }
}

export function buildUnifiedBotOverviewFallback(params: {
  siteSettings: SiteSettings;
  orders?: Order[];
  runtimeSnapshot?: ChatBotRuntimeSnapshot | null;
  geminiConnectedFromHub?: boolean;
}): ChatBotOverviewResponse {
  const { siteSettings, orders = [], runtimeSnapshot, geminiConnectedFromHub } = params;
  const botEnabled = siteSettings.aiBotEnabled !== false;
  const activeBrainId = siteSettings.aiBotActiveBrainId || 'brain-gemini-default';
  const configuredBotName = (siteSettings.aiBotName || 'KenaX AI Assistant').trim();

  let brains: AiBrainConfig[] = [];
  if (runtimeSnapshot?.brains && runtimeSnapshot.brains.length > 0) {
    brains = runtimeSnapshot.brains.map((b) => ({ ...b }));
  }

  const hasChosenBrain = brains.some((b) => b.id === activeBrainId);
  if (!hasChosenBrain) {
    const hasAiModel = Boolean(geminiConnectedFromHub);
    brains.unshift({
      id: activeBrainId,
      name: configuredBotName,
      provider: 'gemini_builtin',
      connectionMethod: 'api_key',
      model: hasAiModel ? 'gemini-4-hydrogen' : 'rules-catalog-engine',
      isConnected: botEnabled,
      hasKey: botEnabled,
      lastTestedAt:
        runtimeSnapshot?.lastTestedAt ||
        siteSettings.aiBotPromptLastSavedAt ||
        undefined,
      lastTestOk: botEnabled ? (runtimeSnapshot?.lastTestOk ?? true) : false,
      lastTestMessage: botEnabled
        ? runtimeSnapshot?.lastTestMessage ||
          (hasAiModel
            ? 'স্টোরফ্রন্ট বট ও Gemini AI ইঞ্জিন সক্রিয়'
            : 'স্টোরফ্রন্ট রুলস ও ক্যাটালগ বট সক্রিয়')
        : 'বট সেটিংস থেকে বন্ধ রাখা হয়েছে',
      isBuiltIn: true,
      createdAt:
        runtimeSnapshot?.updatedAt ||
        siteSettings.aiBotPromptLastSavedAt ||
        new Date().toISOString(),
      updatedAt: siteSettings.aiBotPromptLastSavedAt || new Date().toISOString(),
    });
  } else if (botEnabled) {
    brains = brains.map((b) =>
      b.id === activeBrainId
        ? {
            ...b,
            name: b.name || configuredBotName,
            isConnected: b.isConnected || botEnabled,
            hasKey: b.hasKey || botEnabled,
            lastTestOk: b.lastTestOk ?? true,
            lastTestMessage:
              b.lastTestMessage || 'স্টোরফ্রন্ট রুলস ও ক্যাটালগ বট সক্রিয়',
          }
        : b
    );
  }

  const connectedCount = brains.filter((b) => b.isConnected).length;
  const allConvs = loadUnifiedBotConversations();
  const isTestEnv = isPreviewEnvironment();
  const realConvs = isTestEnv ? allConvs : allConvs.filter((c) => !c.isTest);
  const testConvs = allConvs.filter((c) => Boolean(c.isTest));

  const botOrders = (orders || []).filter(
    (o: any) =>
      Boolean(o?.isAiBotOrder || o?.orderSource === 'chatbot') &&
      (isTestEnv || !isTestOrderRecord(o))
  );
  const testOrders = (orders || []).filter(
    (o: any) => Boolean(o?.isAiBotOrder || o?.orderSource === 'chatbot') && isTestOrderRecord(o)
  );

  const ruleStats: Record<string, ChatBotRuleStat> = {};
  const byBotMap = new Map<
    string,
    {
      botId: string;
      botName: string;
      conversations: number;
      orders: number;
      unanswered: number;
      agentHandoffs: number;
    }
  >();
  const dailyMap = new Map<string, ChatBotDailyAggregate>();

  for (const conv of realConvs) {
    const bId = conv.botId || activeBrainId;
    const bName = conv.botName || configuredBotName;
    const botBucket = byBotMap.get(bId) || {
      botId: bId,
      botName: bName,
      conversations: 0,
      orders: 0,
      unanswered: 0,
      agentHandoffs: 0,
    };
    botBucket.conversations += 1;
    if (conv.outcome === 'ordered') botBucket.orders += 1;
    if (conv.outcome === 'unanswered') botBucket.unanswered += 1;
    if (conv.outcome === 'agent_handoff') botBucket.agentHandoffs += 1;
    byBotMap.set(bId, botBucket);

    const dateKey = String(conv.createdAt || new Date().toISOString()).slice(0, 10);
    const dailyKey = `${dateKey}__${bId}`;
    const dayBucket = dailyMap.get(dailyKey) || {
      date: dateKey,
      botId: bId,
      botName: bName,
      conversations: 0,
      orders: 0,
      unanswered: 0,
      agentHandoffs: 0,
    };
    dayBucket.conversations += 1;
    if (conv.outcome === 'ordered') dayBucket.orders += 1;
    if (conv.outcome === 'unanswered') dayBucket.unanswered += 1;
    if (conv.outcome === 'agent_handoff') dayBucket.agentHandoffs += 1;
    dailyMap.set(dailyKey, dayBucket);

    for (const m of conv.messages || []) {
      if (m.ruleMatchedId) {
        const cur = ruleStats[m.ruleMatchedId] || {
          ruleId: m.ruleMatchedId,
          hitCount: 0,
        };
        cur.hitCount += 1;
        cur.lastTriggeredAt = m.timestamp || conv.updatedAt;
        ruleStats[m.ruleMatchedId] = cur;
      }
    }
  }

  const totalConversations = realConvs.length;
  const totalOrders = Math.max(
    realConvs.filter((c) => c.outcome === 'ordered').length,
    botOrders.length
  );
  const totalUnanswered = realConvs.filter((c) => c.outcome === 'unanswered').length;
  const totalHandoffs = realConvs.filter((c) => c.outcome === 'agent_handoff').length;

  return {
    brains,
    connectedCount,
    retention: DEFAULT_RETENTION_CONFIG,
    cleanupJustRan: false,
    cleanupJustRemoved: 0,
    ruleStats,
    analytics: {
      daily: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      byBot: Array.from(byBotMap.values()).map((b) => ({
        ...b,
        conversionRate: b.conversations > 0 ? Math.round((b.orders / b.conversations) * 100) : 0,
      })),
      totals: {
        conversations: totalConversations,
        orders: totalOrders,
        unanswered: totalUnanswered,
        agentHandoffs: totalHandoffs,
        conversionRate:
          totalConversations > 0 ? Math.round((totalOrders / totalConversations) * 100) : 0,
      },
      deletedConversationIds: [],
    },
    testSummary: {
      testConversations: testConvs.length,
      testUnanswered: testConvs.filter((c) => c.outcome === 'unanswered').length,
      testMemories: 0,
      testOrderIds: testOrders.map((o) => o.id),
    },
    unansweredOpen: totalUnanswered,
  };
}

export async function runClientStorefrontBotProbe(params: {
  siteSettings: SiteSettings;
  products: Product[];
  activeBrain: AiBrainConfig;
}): Promise<{ ok: boolean; message: string; updatedBrain: AiBrainConfig }> {
  const { siteSettings, products, activeBrain } = params;
  const nowIso = new Date().toISOString();

  if (siteSettings.aiBotEnabled === false) {
    const failedBrain: AiBrainConfig = {
      ...activeBrain,
      isConnected: false,
      lastTestedAt: nowIso,
      lastTestOk: false,
      lastTestMessage: 'চ্যাট বট সেটিংস থেকে বন্ধ আছে',
      updatedAt: nowIso,
    };
    await saveChatBotRuntimeSnapshot({
      brains: [failedBrain],
      connectedCount: 0,
      activeBrainId: failedBrain.id,
      lastTestedAt: nowIso,
      lastTestOk: false,
      lastTestMessage: failedBrain.lastTestMessage,
    });
    return { ok: false, message: failedBrain.lastTestMessage!, updatedBrain: failedBrain };
  }

  // Test local rule + catalog matrix pipeline used live by CustomerFloatingChat
  const ruleProbe = evaluateChatBotRules(
    'ডেলিভারি চার্জ কত',
    siteSettings.chatBotRules,
    siteSettings,
    'bn'
  );
  const catalogProbe = searchCatalogHierarchicalMatrix(
    'product',
    products as any,
    (siteSettings.categories as any) || [],
    'bn'
  );

  // Also probe /api/gemini/chat non-destructively (will succeed on Express, HTML fallback on Hosting)
  let serverAiLive = false;
  try {
    const res = await fetch('/api/gemini/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'ping',
        language: 'bn',
        isTest: true,
        productsList: (products || []).slice(0, 1),
      }),
    });
    if (res.ok && isJsonContentResponse(res)) {
      const data = await res.json();
      if (data?.reply) serverAiLive = true;
    }
  } catch {
    // Ignore when Express backend is absent
  }

  const storefrontReady = Boolean(ruleProbe || catalogProbe || (products && products.length > 0));
  const ok = serverAiLive || storefrontReady;
  const message = serverAiLive
    ? 'সার্ভার AI এবং স্টোরফ্রন্ট বট সফলভাবে যাচাই হয়েছে'
    : storefrontReady
      ? 'স্টোরফ্রন্ট রুলস ও ক্যাটালগ বট যাচাই সম্পন্ন'
      : 'স্টোরফ্রন্ট ক্যাটালগ বা রুল পাওয়া যায়নি';

  const updatedBrain: AiBrainConfig = {
    ...activeBrain,
    isConnected: ok,
    hasKey: ok,
    lastTestedAt: nowIso,
    lastTestOk: ok,
    lastTestMessage: message,
    updatedAt: nowIso,
  };

  await saveChatBotRuntimeSnapshot({
    brains: [updatedBrain],
    connectedCount: ok ? 1 : 0,
    activeBrainId: updatedBrain.id,
    lastTestedAt: nowIso,
    lastTestOk: ok,
    lastTestMessage: message,
  });

  return { ok, message, updatedBrain };
}
