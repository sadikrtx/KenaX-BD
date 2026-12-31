import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { ChatBotConversation, ChatBotMessage } from '../types';
import { canonicalizeBdPhone } from '../utils/phoneUtils';
import { getCalibratedNowMs } from '../utils/formatters';
import { resolveConversationChannel } from './chatBotChannelHelpers';

export const CHAT_READ_MARKERS_STORAGE_KEY = 'kenax_chat_read_markers_v1';
export const CHAT_READ_STATE_UPDATED_EVENT = 'kenax-chat-read-state-updated';
const FIRESTORE_READ_STATE_COLLECTION = 'whatsapp_metadata';
const FIRESTORE_READ_STATE_DOC = 'chatbot_read_state_v1';
const MAX_STORED_MARKERS = 450;

export interface ChatReadMarkerEntry {
  lastSeenMessageId: string;
  lastSeenMessageTs: number;
  lastSeenAt: number;
  lastSeenIso: string;
  markedBy?: string;
}

let memoryMarkersCache: Record<string, ChatReadMarkerEntry> | null = null;
let firestoreSyncTimer: ReturnType<typeof setTimeout> | null = null;
let firestoreListenerUnsub: (() => void) | null = null;
let firestoreListenerRefCount = 0;

function isValidNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

function parseTimestampMs(raw?: string | number | null): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (!raw) return 0;
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : 0;
}

function sanitizeMarkerEntry(raw: any): ChatReadMarkerEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const lastSeenAt = isValidNumber(raw.lastSeenAt)
    ? raw.lastSeenAt
    : parseTimestampMs(raw.lastSeenIso);
  const lastSeenMessageTs = isValidNumber(raw.lastSeenMessageTs) ? raw.lastSeenMessageTs : 0;
  const lastSeenMessageId = String(raw.lastSeenMessageId || '').trim();
  if (!lastSeenAt && !lastSeenMessageTs && !lastSeenMessageId) return null;
  const effectiveAt = lastSeenAt || lastSeenMessageTs || Date.now();
  return {
    lastSeenMessageId,
    lastSeenMessageTs,
    lastSeenAt: effectiveAt,
    lastSeenIso:
      typeof raw.lastSeenIso === 'string' && raw.lastSeenIso
        ? raw.lastSeenIso
        : new Date(effectiveAt).toISOString(),
    ...(typeof raw.markedBy === 'string' && raw.markedBy.trim()
      ? { markedBy: raw.markedBy.trim() }
      : {}),
  };
}

function pickNewerMarker(
  a?: ChatReadMarkerEntry | null,
  b?: ChatReadMarkerEntry | null
): ChatReadMarkerEntry | null {
  if (!a) return b || null;
  if (!b) return a;
  if (b.lastSeenAt > a.lastSeenAt) return b;
  if (a.lastSeenAt > b.lastSeenAt) return a;
  if (b.lastSeenMessageTs > a.lastSeenMessageTs) return b;
  if (a.lastSeenMessageTs > b.lastSeenMessageTs) return a;
  return b.lastSeenMessageId ? b : a;
}

function pruneMarkersMap(map: Record<string, ChatReadMarkerEntry>): Record<string, ChatReadMarkerEntry> {
  const entries = Object.entries(map);
  if (entries.length <= MAX_STORED_MARKERS) return map;
  entries.sort(([, a], [, b]) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
  const out: Record<string, ChatReadMarkerEntry> = {};
  for (const [k, v] of entries.slice(0, MAX_STORED_MARKERS)) {
    out[k] = v;
  }
  return out;
}

export function loadReadMarkersMap(): Record<string, ChatReadMarkerEntry> {
  if (memoryMarkersCache) return memoryMarkersCache;
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    memoryMarkersCache = {};
    return memoryMarkersCache;
  }
  try {
    const raw = localStorage.getItem(CHAT_READ_MARKERS_STORAGE_KEY);
    if (!raw) {
      memoryMarkersCache = {};
      return memoryMarkersCache;
    }
    const parsed = JSON.parse(raw);
    const out: Record<string, ChatReadMarkerEntry> = {};
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        const clean = sanitizeMarkerEntry(v);
        if (clean && k) out[k] = clean;
      }
    }
    memoryMarkersCache = out;
    return out;
  } catch {
    memoryMarkersCache = {};
    return memoryMarkersCache;
  }
}

function persistMarkersMap(map: Record<string, ChatReadMarkerEntry>): void {
  const pruned = pruneMarkersMap(map);
  memoryMarkersCache = pruned;
  if (typeof window !== 'undefined') {
    try {
      localStorage?.setItem(CHAT_READ_MARKERS_STORAGE_KEY, JSON.stringify(pruned));
    } catch {
      // Ignore storage quota issues
    }
  }
}

function notifyReadStateUpdated(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(CHAT_READ_STATE_UPDATED_EVENT));
  } catch {}
}

function scheduleFirestoreReadStateFlush(): void {
  if (!db || typeof window === 'undefined') return;
  if (firestoreSyncTimer) {
    clearTimeout(firestoreSyncTimer);
  }
  firestoreSyncTimer = setTimeout(() => {
    firestoreSyncTimer = null;
    if (!db) return;
    const markers = pruneMarkersMap(loadReadMarkersMap());
    const topEntries = Object.entries(markers)
      .sort(([, a], [, b]) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0))
      .slice(0, 260);
    const compactPayload: Record<string, ChatReadMarkerEntry> = {};
    for (const [k, v] of topEntries) {
      compactPayload[k] = v;
    }
    setDoc(
      doc(db, FIRESTORE_READ_STATE_COLLECTION, FIRESTORE_READ_STATE_DOC),
      {
        markers: compactPayload,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    ).catch(() => {
      // Non-staff storefront visitors or offline mode silently keep local markers
    });
  }, 350);
}

export function subscribeSharedChatReadState(onChange?: () => void): () => void {
  const onLocalEvent = () => {
    onChange?.();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(CHAT_READ_STATE_UPDATED_EVENT, onLocalEvent);
  }

  firestoreListenerRefCount += 1;
  if (db && !firestoreListenerUnsub && firestoreListenerRefCount === 1) {
    try {
      firestoreListenerUnsub = onSnapshot(
        doc(db, FIRESTORE_READ_STATE_COLLECTION, FIRESTORE_READ_STATE_DOC),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data() as { markers?: Record<string, any> } | undefined;
          if (!data?.markers || typeof data.markers !== 'object') return;
          const current = { ...loadReadMarkersMap() };
          let changed = false;
          for (const [k, rawVal] of Object.entries(data.markers)) {
            const incoming = sanitizeMarkerEntry(rawVal);
            if (!incoming || !k) continue;
            const merged = pickNewerMarker(current[k], incoming);
            if (
              merged &&
              (!current[k] ||
                merged.lastSeenAt > current[k].lastSeenAt ||
                merged.lastSeenMessageTs > current[k].lastSeenMessageTs)
            ) {
              current[k] = merged;
              changed = true;
            }
          }
          if (changed) {
            persistMarkersMap(current);
            notifyReadStateUpdated();
          }
        },
        () => {
          // Ignore permission errors when viewing non-admin storefront
        }
      );
    } catch {
      firestoreListenerUnsub = null;
    }
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(CHAT_READ_STATE_UPDATED_EVENT, onLocalEvent);
    }
    firestoreListenerRefCount = Math.max(0, firestoreListenerRefCount - 1);
    if (firestoreListenerRefCount === 0 && firestoreListenerUnsub) {
      try {
        firestoreListenerUnsub();
      } catch {}
      firestoreListenerUnsub = null;
    }
  };
}

export function clearInMemoryReadMarkersForTest(): void {
  memoryMarkersCache = {};
  if (typeof window !== 'undefined') {
    try {
      localStorage?.removeItem(CHAT_READ_MARKERS_STORAGE_KEY);
    } catch {}
  }
}

export function isCustomerChatMessage(msg?: ChatBotMessage | null): boolean {
  if (!msg) return false;
  return msg.sender === 'customer' || msg.senderType === 'customer';
}

export function getMessageStableKey(msg?: ChatBotMessage | null): string {
  if (!msg) return '';
  return String(msg.id || msg.externalMessageId || '').trim();
}

export function getLatestCustomerMessageInfo(conv?: Partial<ChatBotConversation> | null): {
  messageId: string;
  messageTs: number;
  count: number;
  customerMessages: ChatBotMessage[];
} {
  const customerMessages = (conv?.messages || []).filter((m) => isCustomerChatMessage(m));
  if (customerMessages.length === 0) {
    return { messageId: '', messageTs: 0, count: 0, customerMessages: [] };
  }
  let latest = customerMessages[customerMessages.length - 1];
  let latestTs = parseTimestampMs(latest.timestamp);
  for (let i = 0; i < customerMessages.length; i += 1) {
    const m = customerMessages[i];
    const ts = parseTimestampMs(m.timestamp);
    if (ts >= latestTs && ts > 0) {
      latest = m;
      latestTs = ts;
    }
  }
  return {
    messageId: getMessageStableKey(latest),
    messageTs: latestTs,
    count: customerMessages.length,
    customerMessages,
  };
}

export function getReadMarkerKeysForConv(conv?: Partial<ChatBotConversation> | null): string[] {
  if (!conv) return [];
  const keys = new Set<string>();
  const addId = (raw?: string | null) => {
    const clean = String(raw || '').trim();
    if (clean) keys.add(`id:${clean}`);
  };
  addId(conv.id);
  if (Array.isArray(conv.mergedIds)) {
    for (const mid of conv.mergedIds) addId(mid);
  }
  const canonPhone = canonicalizeBdPhone(conv.customerPhone || conv.visitorIp || '');
  if (canonPhone) {
    const channel = resolveConversationChannel(conv as ChatBotConversation);
    keys.add(`chphone:${channel}:${canonPhone}`);
    if (channel === 'whatsapp') {
      addId(`wa-${canonPhone}`);
    } else {
      addId(`cust-${canonPhone}`);
    }
  }
  return Array.from(keys);
}

export function getBestReadMarkerForConv(
  conv?: Partial<ChatBotConversation> | null,
  extraConv?: Partial<ChatBotConversation> | null
): ChatReadMarkerEntry | null {
  const map = loadReadMarkersMap();
  let best: ChatReadMarkerEntry | null = null;

  const inspectInline = (c?: Partial<ChatBotConversation> | null) => {
    if (!c) return;
    if (c.lastSeenAt || c.lastSeenMessageId) {
      const ts = parseTimestampMs(c.lastSeenAt);
      best = pickNewerMarker(best, {
        lastSeenMessageId: String(c.lastSeenMessageId || '').trim(),
        lastSeenMessageTs: ts,
        lastSeenAt: ts || Date.now(),
        lastSeenIso: c.lastSeenAt || new Date(ts || Date.now()).toISOString(),
      });
    }
  };
  inspectInline(conv);
  inspectInline(extraConv);

  const keySet = new Set<string>([
    ...getReadMarkerKeysForConv(conv),
    ...getReadMarkerKeysForConv(extraConv),
  ]);
  for (const k of keySet) {
    const found = map[k];
    if (found) best = pickNewerMarker(best, found);
  }
  return best;
}

export function markConversationSeenPersistently(
  conv: Partial<ChatBotConversation> | null | undefined,
  options?: { staffName?: string; syncRemote?: boolean }
): ChatReadMarkerEntry | null {
  if (!conv || !conv.id) return null;
  const keys = getReadMarkerKeysForConv(conv);
  if (keys.length === 0) return null;

  const latestCust = getLatestCustomerMessageInfo(conv);
  const nowMs = Math.max(getCalibratedNowMs(), Date.now());
  const convUpdatedMs = parseTimestampMs(conv.updatedAt);
  const prevMarker = getBestReadMarkerForConv(conv);
  const seenMsgTs = Math.max(
    latestCust.messageTs || 0,
    prevMarker?.lastSeenMessageTs || 0,
    latestCust.count === 0 ? convUpdatedMs : 0
  );
  const seenAtMs = Math.max(nowMs, seenMsgTs, prevMarker?.lastSeenAt || 0);
  const seenMsgId =
    latestCust.messageId ||
    conv.lastSeenMessageId ||
    prevMarker?.lastSeenMessageId ||
    '';

  const entry: ChatReadMarkerEntry = {
    lastSeenMessageId: seenMsgId,
    lastSeenMessageTs: seenMsgTs,
    lastSeenAt: seenAtMs,
    lastSeenIso: new Date(seenAtMs).toISOString(),
    ...(options?.staffName ? { markedBy: options.staffName } : {}),
  };

  const currentMap = { ...loadReadMarkersMap() };
  let changed = false;
  for (const k of keys) {
    const existing = currentMap[k];
    const next = pickNewerMarker(existing, entry) || entry;
    if (
      !existing ||
      existing.lastSeenMessageId !== next.lastSeenMessageId ||
      existing.lastSeenAt !== next.lastSeenAt ||
      existing.lastSeenMessageTs !== next.lastSeenMessageTs
    ) {
      currentMap[k] = next;
      changed = true;
    }
  }

  if (changed) {
    persistMarkersMap(currentMap);
    notifyReadStateUpdated();
    if (options?.syncRemote !== false) {
      scheduleFirestoreReadStateFlush();
    }
  }
  return entry;
}

export function markWhatsAppPhoneSeenPersistently(
  phone: string,
  latestIncomingMsg?: { id?: string; timestamp?: string },
  staffName?: string
): void {
  const canon = canonicalizeBdPhone(phone) || String(phone || '').replace(/\D/g, '');
  if (!canon) return;
  const msgTs = parseTimestampMs(latestIncomingMsg?.timestamp);
  const nowMs = Math.max(getCalibratedNowMs(), Date.now(), msgTs);
  const entry: ChatReadMarkerEntry = {
    lastSeenMessageId: String(latestIncomingMsg?.id || '').trim(),
    lastSeenMessageTs: msgTs,
    lastSeenAt: nowMs,
    lastSeenIso: new Date(nowMs).toISOString(),
    ...(staffName ? { markedBy: staffName } : {}),
  };
  const map = { ...loadReadMarkersMap() };
  const keys = [`id:wa-${canon}`, `chphone:whatsapp:${canon}`];
  for (const k of keys) {
    map[k] = pickNewerMarker(map[k], entry) || entry;
  }
  persistMarkersMap(map);
  notifyReadStateUpdated();
  scheduleFirestoreReadStateFlush();
}

/**
 * Pure, deterministic reconciliation rule:
 * Once a conversation has been opened/seen, `unreadCount` stays 0 forever across polling,
 * server snapshots, AI replies, staff replies, echoes, or reloads—ONLY increasing if a
 * genuinely NEW customer message arrives AFTER the saved seen marker.
 */
export function resolveEffectiveUnreadCount(
  conv: Partial<ChatBotConversation>,
  extraConv?: Partial<ChatBotConversation> | null
): number {
  const marker = getBestReadMarkerForConv(conv, extraConv);
  const rawUnread = Math.max(0, Number(conv.unreadCount ?? 0) || 0);
  const msgs = conv.messages || [];

  // No messages loaded yet: fall back to timestamp comparison if we have a marker
  if (msgs.length === 0) {
    if (!marker) return rawUnread;
    const updatedMs = parseTimestampMs(conv.updatedAt || conv.createdAt);
    if (updatedMs > 0 && updatedMs <= marker.lastSeenAt + 1500) {
      return 0;
    }
    return rawUnread;
  }

  const latestCust = getLatestCustomerMessageInfo(conv);

  // Never mark a thread unread when there are zero customer messages (e.g. bot/system only)
  if (latestCust.count === 0) {
    return 0;
  }

  if (!marker) {
    return rawUnread;
  }

  // Exact ID match: staff already viewed this exact customer message
  if (marker.lastSeenMessageId && latestCust.messageId === marker.lastSeenMessageId) {
    return 0;
  }

  // Check if the seen message ID still exists earlier in the thread -> count strictly later customer msgs
  if (marker.lastSeenMessageId) {
    const seenCustIdx = latestCust.customerMessages.findIndex(
      (m) => getMessageStableKey(m) === marker.lastSeenMessageId
    );
    if (seenCustIdx >= 0) {
      const newerCustomerCount = latestCust.customerMessages.length - 1 - seenCustIdx;
      return newerCustomerCount > 0 ? Math.max(1, newerCustomerCount) : 0;
    }
  }

  // Fallback when message IDs changed during server reconciliation/backfill:
  // Only count as unread if latest customer message timestamp is strictly newer than seenAt / seenMsgTs
  const cutoffMs = Math.max(marker.lastSeenAt || 0, marker.lastSeenMessageTs || 0);
  if (latestCust.messageTs > 0) {
    if (latestCust.messageTs <= cutoffMs + 1500) {
      return 0;
    }
    const newerByTs = latestCust.customerMessages.filter(
      (m) => parseTimestampMs(m.timestamp) > cutoffMs + 1500
    ).length;
    return Math.max(1, newerByTs || rawUnread || 1);
  }

  // If latest message timestamp is missing/unparseable and rawUnread is already 0, keep 0
  return rawUnread;
}

export function applyPersistentReadState(
  conv: ChatBotConversation,
  extraConv?: Partial<ChatBotConversation> | null
): ChatBotConversation {
  const marker = getBestReadMarkerForConv(conv, extraConv);
  const effectiveUnread = resolveEffectiveUnreadCount(conv, extraConv);
  const needsUpdate =
    (conv.unreadCount || 0) !== effectiveUnread ||
    (marker?.lastSeenIso && conv.lastSeenAt !== marker.lastSeenIso) ||
    (marker?.lastSeenMessageId && conv.lastSeenMessageId !== marker.lastSeenMessageId);
  if (!needsUpdate) return conv;
  return {
    ...conv,
    unreadCount: effectiveUnread,
    ...(marker?.lastSeenMessageId ? { lastSeenMessageId: marker.lastSeenMessageId } : {}),
    ...(marker?.lastSeenIso ? { lastSeenAt: marker.lastSeenIso } : {}),
  };
}

export function applyPersistentReadStateList(
  list: ChatBotConversation[]
): ChatBotConversation[] {
  return (list || []).map((c) => applyPersistentReadState(c));
}
