import type {
  ChatBotConversation,
  ChatBotMessage,
  ChatProductCardSnapshot,
} from '../types';
import {
  isGenericCustomerName,
  resolveConversationChannel,
} from './chatBotChannelHelpers.ts';
import {
  normalizeConversationProfilePicture,
  resolveConversationProfilePicture,
} from './chatProfilePicture.ts';
import { mergeMessageReceiptFields } from './chatMessageInteractions.ts';
import {
  parseInboxTimestampMs,
  resolveConversationLastActivityMs,
  sortInboxConversations,
} from './inboxSortFilterHelpers.ts';

export const FRESH_THREAD_PAYLOAD_KEYS = [
  'recentThreads',
  'threads',
  'recentConversations',
  'conversations',
  'items',
] as const;

export interface InboxFreshnessMeta {
  adminAuthFailed: boolean;
  freshPayloadOk: boolean;
  freshHasThreadsField: boolean;
  freshMatchedKey: string | null;
  consecutiveFailures: number;
  lastSuccessAt: number;
  lastAttemptAt: number;
  checkInFlight?: boolean;
  checkStartedAt?: number;
  lastSettledAt?: number;
}

export interface InboxFreshnessNotice {
  show: boolean;
  tone: 'muted' | 'warning';
  text: string;
}

export interface ExtractedFreshThreadsResult {
  threads: ChatBotConversation[];
  hasRecentThreadsField: boolean;
  matchedKey: string | null;
}

export interface MergeFreshMessagesResult {
  messages: ChatBotMessage[];
  addedCustomerCount: number;
  addedReplyCount: number;
}

export interface MergeFreshThreadsResult {
  items: ChatBotConversation[];
  mergedThreadCount: number;
  addedThreadCount: number;
  addedCustomerMessages: number;
}

type AnyRecord = Record<string, unknown>;
type ExtendedMessage = ChatBotMessage & {
  mid?: string;
  eventId?: string;
  voiceUrl?: string;
  cards?: unknown[];
  attachments?: unknown[];
};

const OPTIMISTIC_ID_PREFIXES = ['temp-', 'tmp-', 'optimistic-', 'pending-', 'local-tmp-'];

function asRecord(value: unknown): AnyRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as AnyRecord)
    : null;
}

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value != null ? String(value).trim() : '';
}

function parseTsMs(value?: unknown): number {
  return parseInboxTimestampMs(value);
}

function toIsoOrFallback(value: unknown, fallback: string): string {
  const ms = parseInboxTimestampMs(value);
  if (ms > 0) return new Date(ms).toISOString();
  return fallback;
}

function normalizeMessageText(text?: string | null): string {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isOptimisticMessageId(id?: string | null): boolean {
  const clean = String(id || '').trim().toLowerCase();
  if (!clean) return true;
  return OPTIMISTIC_ID_PREFIXES.some((prefix) => clean.startsWith(prefix));
}

function normalizeSenderRole(raw: unknown): 'customer' | 'bot' | 'staff' {
  const s = asTrimmedString(raw).toLowerCase();
  if (s === 'staff' || s === 'admin' || s === 'human' || s === 'agent' || s === 'merchant') {
    return 'staff';
  }
  if (s === 'bot' || s === 'ai' || s === 'assistant' || s === 'system' || s === 'auto') {
    return 'bot';
  }
  return 'customer';
}

function toProductCardSnapshot(raw: unknown): ChatProductCardSnapshot | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const name = asTrimmedString(obj.name || obj.title);
  const id = asTrimmedString(obj.id || obj.productId || obj.sku || name);
  if (!id && !name) return null;
  const priceNum = Number(obj.price ?? obj.salePrice ?? obj.amount ?? 0);
  const originalPriceNum = Number(obj.originalPrice ?? obj.regularPrice ?? obj.mrp);
  const card: ChatProductCardSnapshot = {
    id: id || name,
    name: name || id,
    price: Number.isFinite(priceNum) ? priceNum : 0,
    inStock: typeof obj.inStock === 'boolean' ? obj.inStock : true,
    ...(Number.isFinite(originalPriceNum) && originalPriceNum > 0
      ? { originalPrice: originalPriceNum }
      : {}),
    ...(asTrimmedString(obj.image || obj.imageUrl || obj.image_url || obj.thumbnail)
      ? {
          image: asTrimmedString(obj.image || obj.imageUrl || obj.image_url || obj.thumbnail),
        }
      : {}),
    ...(asTrimmedString(obj.slug) ? { slug: asTrimmedString(obj.slug) } : {}),
  };
  return card;
}

function extractProductCardsFromMessage(raw: AnyRecord): ChatProductCardSnapshot[] {
  const sources = [raw.productCards, raw.suggestedProducts, raw.cards];
  const out: ChatProductCardSnapshot[] = [];
  const seen = new Set<string>();
  for (const src of sources) {
    if (!Array.isArray(src)) continue;
    for (const entry of src) {
      const card = toProductCardSnapshot(entry);
      if (!card) continue;
      const key = `${card.id}|${card.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(card);
    }
  }
  return out;
}

function normalizeIncomingMessage(raw: unknown, convId: string, idx: number, fallbackIso: string): ChatBotMessage | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const sender = normalizeSenderRole(obj.sender ?? obj.senderType ?? obj.role ?? obj.from);
  const text = String(obj.text ?? obj.message ?? obj.body ?? '').trim();
  const externalMessageId = asTrimmedString(obj.externalMessageId || obj.mid || obj.messageId);
  const eventId = asTrimmedString(obj.eventId || obj.event_id);
  const id =
    asTrimmedString(obj.id) ||
    externalMessageId ||
    eventId ||
    `fresh-${convId}-${idx}-${Date.now()}`;
  const timestamp = toIsoOrFallback(
    obj.timestamp ?? obj.createdAt ?? obj.created_at ?? obj.sentAt ?? obj.time,
    fallbackIso
  );
  const cards = extractProductCardsFromMessage(obj);
  const audioUrl = asTrimmedString(obj.audioUrl || obj.voiceUrl);
  const imageUrl = asTrimmedString(obj.imageUrl || obj.image_url);
  const mediaUrl = asTrimmedString(obj.mediaUrl || obj.media_url || obj.fileUrl);
  const attachments = Array.isArray(obj.attachments) ? obj.attachments : undefined;
  const hasContent =
    Boolean(text) ||
    cards.length > 0 ||
    Boolean(audioUrl) ||
    Boolean(imageUrl) ||
    Boolean(mediaUrl) ||
    Boolean(attachments && attachments.length > 0);
  if (!hasContent) return null;

  const msg: ExtendedMessage = {
    id,
    sender,
    text,
    timestamp,
    ...(externalMessageId ? { externalMessageId, mid: externalMessageId } : {}),
    ...(eventId ? { eventId } : {}),
    ...(asTrimmedString(obj.senderType)
      ? { senderType: obj.senderType as ChatBotMessage['senderType'] }
      : {}),
    ...(asTrimmedString(obj.staffName) ? { staffName: asTrimmedString(obj.staffName) } : {}),
    ...(asTrimmedString(obj.staffId) ? { staffId: asTrimmedString(obj.staffId) } : {}),
    ...(asTrimmedString(obj.sourceBot) ? { sourceBot: asTrimmedString(obj.sourceBot) } : {}),
    ...(asTrimmedString(obj.sourceBotLabel)
      ? { sourceBotLabel: asTrimmedString(obj.sourceBotLabel) }
      : {}),
    ...(asTrimmedString(obj.aiEngine) ? { aiEngine: asTrimmedString(obj.aiEngine) } : {}),
    ...(asTrimmedString(obj.aiEngineLabel)
      ? { aiEngineLabel: asTrimmedString(obj.aiEngineLabel) }
      : {}),
    ...(asTrimmedString(obj.answerSource)
      ? { answerSource: asTrimmedString(obj.answerSource) }
      : {}),
    ...(asTrimmedString(obj.answerSourceLabel)
      ? { answerSourceLabel: asTrimmedString(obj.answerSourceLabel) }
      : {}),
    ...(asTrimmedString(obj.channel) ? { channel: asTrimmedString(obj.channel) } : {}),
    ...(asTrimmedString(obj.deliveryStatus)
      ? { deliveryStatus: asTrimmedString(obj.deliveryStatus) as ChatBotMessage['deliveryStatus'] }
      : {}),
    ...(asTrimmedString(obj.deliveryError || obj.messengerError)
      ? {
          deliveryError: asTrimmedString(obj.deliveryError || obj.messengerError),
          ...(asTrimmedString(obj.messengerError)
            ? { messengerError: asTrimmedString(obj.messengerError) }
            : {}),
        }
      : {}),
    ...(typeof obj.messengerDelivered === 'boolean'
      ? { messengerDelivered: obj.messengerDelivered }
      : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(audioUrl ? { audioUrl } : {}),
    ...(mediaUrl ? { mediaUrl } : {}),
    ...(asTrimmedString(obj.mediaType) ? { mediaType: asTrimmedString(obj.mediaType) } : {}),
    ...(asTrimmedString(obj.fileUrl) ? { fileUrl: asTrimmedString(obj.fileUrl) } : {}),
    ...(asTrimmedString(obj.filename) ? { filename: asTrimmedString(obj.filename) } : {}),
    ...(asTrimmedString(obj.transcript) ? { transcript: asTrimmedString(obj.transcript) } : {}),
    ...(asTrimmedString(obj.audioTranscript)
      ? { audioTranscript: asTrimmedString(obj.audioTranscript) }
      : {}),
    ...(asTrimmedString(obj.profilePictureUrl || obj.avatarUrl || obj.pictureUrl)
      ? {
          profilePictureUrl: asTrimmedString(
            obj.profilePictureUrl || obj.avatarUrl || obj.pictureUrl
          ),
        }
      : {}),
    ...(cards.length > 0
      ? {
          productCards: cards,
          suggestedProducts: cards,
          suggestedProductIds: cards.map((c) => c.id),
        }
      : {}),
    ...(attachments && attachments.length > 0 ? { attachments } : {}),
    ...(Array.isArray(obj.suggestedProductIds)
      ? {
          suggestedProductIds: Array.from(
            new Set([
              ...cards.map((c) => c.id),
              ...obj.suggestedProductIds.map((v) => asTrimmedString(v)).filter(Boolean),
            ])
          ),
        }
      : {}),
  };

  return msg;
}

function normalizeIncomingThread(raw: unknown): ChatBotConversation | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const psid = asTrimmedString(obj.messengerPsid || obj.psid);
  const commentId = asTrimmedString(obj.commentId);
  const rawId = asTrimmedString(obj.id || obj.conversationId || obj.threadId);
  const id = rawId || (psid ? `messenger-${psid}` : commentId ? `comment-${commentId}` : '');
  if (!id) return null;

  const fallbackIso = new Date().toISOString();
  const rawUpdated = obj.updatedAt ?? obj.lastMessageAt ?? obj.lastActivityAt ?? obj.createdAt;
  const rawCreated = obj.createdAt ?? rawUpdated;
  const createdAt = toIsoOrFallback(rawCreated, fallbackIso);
  const updatedAtInitial = toIsoOrFallback(rawUpdated, createdAt);

  const rawMessages = Array.isArray(obj.messages)
    ? obj.messages
    : Array.isArray(obj.recentMessages)
      ? obj.recentMessages
      : [];
  const messages: ChatBotMessage[] = [];
  rawMessages.forEach((m, idx) => {
    const norm = normalizeIncomingMessage(m, id, idx, updatedAtInitial);
    if (norm) messages.push(norm);
  });

  // Synthesize preview message only if payload explicitly supplied lastMessage text and zero messages
  if (messages.length === 0) {
    const lastMsgObj = asRecord(obj.lastMessage);
    const lastMsgText = asTrimmedString(
      lastMsgObj ? lastMsgObj.text ?? lastMsgObj.message : obj.lastMessage
    );
    if (lastMsgText) {
      const synthesized = normalizeIncomingMessage(
        lastMsgObj || {
          id: `last-${id}-${parseTsMs(updatedAtInitial) || '0'}`,
          sender: obj.lastMessageSender || 'customer',
          text: lastMsgText,
          timestamp: updatedAtInitial,
        },
        id,
        0,
        updatedAtInitial
      );
      if (synthesized) messages.push(synthesized);
    }
  }

  let latestMsgMs = 0;
  let latestMsgIso = updatedAtInitial;
  for (const m of messages) {
    const ms = parseTsMs(m.timestamp);
    if (ms > latestMsgMs) {
      latestMsgMs = ms;
      latestMsgIso = m.timestamp;
    }
  }
  const updatedAt = latestMsgMs > parseTsMs(updatedAtInitial) ? latestMsgIso : updatedAtInitial;

  const rawChannel = asTrimmedString(obj.channel || obj.channelLabel).toLowerCase();
  const resolvedChannel =
    rawChannel ||
    (commentId || obj.isComment
      ? 'comment'
      : psid || id.startsWith('messenger-')
        ? 'messenger'
        : 'website');

  const rawUnread = Number(obj.unreadCount);
  const unreadCount = Number.isFinite(rawUnread) && rawUnread >= 0 ? Math.floor(rawUnread) : undefined;

  const base: ChatBotConversation = {
    ...(obj as unknown as ChatBotConversation),
    id,
    visitorIp: asTrimmedString(obj.visitorIp || 'unknown'),
    botId: asTrimmedString(obj.botId || obj.sourceBot || 'default'),
    botName: asTrimmedString(obj.botName || obj.sourceBotLabel || 'AI'),
    outcome: (asTrimmedString(obj.outcome) || 'inquiry') as ChatBotConversation['outcome'],
    humanTakeover: Boolean(obj.humanTakeover),
    sessionMemory: asRecord(obj.sessionMemory)
      ? (obj.sessionMemory as ChatBotConversation['sessionMemory'])
      : {},
    channel: resolvedChannel,
    ...(psid ? { messengerPsid: psid } : {}),
    ...(commentId ? { commentId } : {}),
    ...(asTrimmedString(obj.customerName || obj.profileName || obj.senderName)
      ? {
          customerName: asTrimmedString(obj.customerName || obj.profileName || obj.senderName),
        }
      : {}),
    ...(asTrimmedString(obj.profileName || obj.customerName || obj.senderName)
      ? {
          profileName: asTrimmedString(obj.profileName || obj.customerName || obj.senderName),
        }
      : {}),
    createdAt,
    updatedAt,
    messages,
    ...(obj.aiResumeAt !== undefined ? { aiResumeAt: obj.aiResumeAt as ChatBotConversation['aiResumeAt'] } : {}),
    ...(obj.lastStaffReplyAt !== undefined
      ? { lastStaffReplyAt: obj.lastStaffReplyAt as ChatBotConversation['lastStaffReplyAt'] }
      : {}),
    ...(unreadCount !== undefined ? { unreadCount } : {}),
  };

  return normalizeConversationProfilePicture(base);
}

/**
 * Extracts any recent conversations/threads list from `/api/messenger/webhook?profile_pics=1`
 * (or compatible admin payload). Handles `recentThreads`, `threads`, `recentConversations`,
 * `conversations`, and `items` without assuming a single key name.
 */
export function extractFreshRecentThreads(payload: unknown): ExtractedFreshThreadsResult {
  const obj = asRecord(payload);
  if (!obj) {
    return { threads: [], hasRecentThreadsField: false, matchedKey: null };
  }

  for (const key of FRESH_THREAD_PAYLOAD_KEYS) {
    const val = obj[key];
    if (Array.isArray(val)) {
      const threads: ChatBotConversation[] = [];
      for (const entry of val) {
        const norm = normalizeIncomingThread(entry);
        if (norm) threads.push(norm);
      }
      return {
        threads,
        hasRecentThreadsField: true,
        matchedKey: key,
      };
    }
  }

  return { threads: [], hasRecentThreadsField: false, matchedKey: null };
}

/**
 * Stable deduplication key priority:
 * 1) `externalMessageId` / `mid`
 * 2) `eventId`
 * 3) non-optimistic `id`
 * 4) normalized `${convId}|${timestamp}|${sender}|${text}`
 */
export function getMessageStableDedupeKey(convId: string, msg: ChatBotMessage): string {
  const ext = msg as ExtendedMessage;
  const externalId = asTrimmedString(ext.externalMessageId || ext.mid);
  if (externalId) return `ext:${convId}:${externalId}`;

  const eventId = asTrimmedString(ext.eventId);
  if (eventId) return `evt:${convId}:${eventId}`;

  const id = asTrimmedString(ext.id);
  if (id && !isOptimisticMessageId(id)) return `id:${convId}:${id}`;

  const ts = parseTsMs(ext.timestamp) || asTrimmedString(ext.timestamp);
  const normText = normalizeMessageText(ext.text);
  return `fb:${convId}|${ts}|${ext.sender}|${normText}`;
}

function mergeMessagePair(existing: ChatBotMessage, incoming: ChatBotMessage): ChatBotMessage {
  const prev = existing as ExtendedMessage;
  const next = incoming as ExtendedMessage;

  const prevMs = parseTsMs(prev.timestamp);
  const nextMs = parseTsMs(next.timestamp);
  const newer = nextMs >= prevMs ? next : prev;
  const older = nextMs >= prevMs ? prev : next;

  const productCards =
    (Array.isArray(next.productCards) && next.productCards.length > 0 && next.productCards) ||
    (Array.isArray(prev.productCards) && prev.productCards.length > 0 && prev.productCards) ||
    undefined;
  const suggestedProducts =
    (Array.isArray(next.suggestedProducts) && next.suggestedProducts.length > 0 && next.suggestedProducts) ||
    (Array.isArray(prev.suggestedProducts) && prev.suggestedProducts.length > 0 && prev.suggestedProducts) ||
    productCards;
  const suggestedProductIds = Array.from(
    new Set([
      ...(Array.isArray(prev.suggestedProductIds) ? prev.suggestedProductIds : []),
      ...(Array.isArray(next.suggestedProductIds) ? next.suggestedProductIds : []),
      ...(Array.isArray(suggestedProducts) ? suggestedProducts.map((p) => p.id) : []),
    ].filter(Boolean))
  );
  const attachments =
    (Array.isArray(next.attachments) && next.attachments.length > 0 && next.attachments) ||
    (Array.isArray(prev.attachments) && prev.attachments.length > 0 && prev.attachments) ||
    undefined;

  const bestText =
    (next.text && next.text.trim().length >= (prev.text || '').trim().length ? next.text : prev.text) ||
    newer.text ||
    older.text ||
    '';

  const bestExternalId = asTrimmedString(
    next.externalMessageId || next.mid || prev.externalMessageId || prev.mid
  );
  const bestEventId = asTrimmedString(next.eventId || prev.eventId);
  const bestId =
    (!isOptimisticMessageId(next.id) && next.id) ||
    (!isOptimisticMessageId(prev.id) && prev.id) ||
    newer.id;

  const merged: ExtendedMessage = {
    ...older,
    ...newer,
    id: bestId,
    text: bestText,
    timestamp: newer.timestamp || older.timestamp,
    ...(bestExternalId ? { externalMessageId: bestExternalId, mid: bestExternalId } : {}),
    ...(bestEventId ? { eventId: bestEventId } : {}),
    ...(productCards ? { productCards } : {}),
    ...(suggestedProducts ? { suggestedProducts } : {}),
    ...(suggestedProductIds.length > 0 ? { suggestedProductIds } : {}),
    ...(attachments ? { attachments } : {}),
    ...(asTrimmedString(next.audioUrl || next.voiceUrl || prev.audioUrl || prev.voiceUrl)
      ? { audioUrl: asTrimmedString(next.audioUrl || next.voiceUrl || prev.audioUrl || prev.voiceUrl) }
      : {}),
    ...(asTrimmedString(next.transcript || next.audioTranscript || prev.transcript || prev.audioTranscript)
      ? {
          transcript: asTrimmedString(
            next.transcript || next.audioTranscript || prev.transcript || prev.audioTranscript
          ),
        }
      : {}),
    ...(asTrimmedString(next.imageUrl || prev.imageUrl)
      ? { imageUrl: asTrimmedString(next.imageUrl || prev.imageUrl) }
      : {}),
    ...(asTrimmedString(next.mediaUrl || prev.mediaUrl)
      ? { mediaUrl: asTrimmedString(next.mediaUrl || prev.mediaUrl) }
      : {}),
    ...(asTrimmedString(next.sourceBot || prev.sourceBot)
      ? { sourceBot: asTrimmedString(next.sourceBot || prev.sourceBot) }
      : {}),
    ...(asTrimmedString(next.sourceBotLabel || prev.sourceBotLabel)
      ? { sourceBotLabel: asTrimmedString(next.sourceBotLabel || prev.sourceBotLabel) }
      : {}),
    ...(asTrimmedString(next.aiEngine || prev.aiEngine)
      ? { aiEngine: asTrimmedString(next.aiEngine || prev.aiEngine) }
      : {}),
    ...(asTrimmedString(next.aiEngineLabel || prev.aiEngineLabel)
      ? { aiEngineLabel: asTrimmedString(next.aiEngineLabel || prev.aiEngineLabel) }
      : {}),
    ...(asTrimmedString(next.staffName || prev.staffName)
      ? { staffName: asTrimmedString(next.staffName || prev.staffName) }
      : {}),
    ...(asTrimmedString(next.staffId || prev.staffId)
      ? { staffId: asTrimmedString(next.staffId || prev.staffId) }
      : {}),
    ...(asTrimmedString(next.profilePictureUrl || prev.profilePictureUrl)
      ? { profilePictureUrl: asTrimmedString(next.profilePictureUrl || prev.profilePictureUrl) }
      : {}),
    ...mergeMessageReceiptFields(prev, next),
  };

  return merged;
}

/**
 * Merges incoming messages onto existing messages with strict deduplication
 * and newest-wins resolution while preserving product cards, attachments,
 * voice transcripts, AI/staff labels, and profile pictures.
 */
export function mergeFreshMessagesNewestWins(
  existing: ChatBotMessage[],
  incoming: ChatBotMessage[],
  convId: string
): MergeFreshMessagesResult {
  const byKey = new Map<string, ChatBotMessage>();
  const existingKeys = new Set<string>();
  const existingExternalIds = new Set<string>();

  for (const m of existing || []) {
    if (!m) continue;
    const key = getMessageStableDedupeKey(convId, m);
    const prev = byKey.get(key);
    byKey.set(key, prev ? mergeMessagePair(prev, m) : m);
    existingKeys.add(key);
    const extId = asTrimmedString((m as ExtendedMessage).externalMessageId || (m as ExtendedMessage).mid);
    if (extId) existingExternalIds.add(extId);
  }

  let addedCustomerCount = 0;
  let addedReplyCount = 0;

  for (const m of incoming || []) {
    if (!m) continue;
    const key = getMessageStableDedupeKey(convId, m);
    const ext = m as ExtendedMessage;
    const extId = asTrimmedString(ext.externalMessageId || ext.mid);

    if (byKey.has(key)) {
      byKey.set(key, mergeMessagePair(byKey.get(key)!, m));
      continue;
    }

    // Secondary soft match: upgrade a prior non-external/optimistic bubble with same sender & text within 10s
    const normTxt = normalizeMessageText(m.text);
    const mMs = parseTsMs(m.timestamp);
    let softMatchKey: string | null = null;
    if (normTxt && mMs > 0) {
      for (const [k, cand] of byKey.entries()) {
        if (cand.sender !== m.sender) continue;
        if (normalizeMessageText(cand.text) !== normTxt) continue;
        const candExtId = asTrimmedString(
          (cand as ExtendedMessage).externalMessageId || (cand as ExtendedMessage).mid
        );
        if (extId && candExtId && extId !== candExtId) continue;
        const candMs = parseTsMs(cand.timestamp);
        if (candMs > 0 && Math.abs(candMs - mMs) <= 10_000) {
          softMatchKey = k;
          break;
        }
      }
    }

    if (softMatchKey) {
      const mergedMsg = mergeMessagePair(byKey.get(softMatchKey)!, m);
      byKey.delete(softMatchKey);
      byKey.set(key, mergedMsg);
      if (extId) existingExternalIds.add(extId);
      continue;
    }

    byKey.set(key, m);
    const isGenuinelyNew = !existingKeys.has(key) && (!extId || !existingExternalIds.has(extId));
    if (isGenuinelyNew) {
      if (m.sender === 'customer') addedCustomerCount += 1;
      else addedReplyCount += 1;
      existingKeys.add(key);
      if (extId) existingExternalIds.add(extId);
    }
  }

  const messages = Array.from(byKey.values()).sort((a, b) => {
    const diff = parseTsMs(a.timestamp) - parseTsMs(b.timestamp);
    if (diff !== 0) return diff;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });

  return { messages, addedCustomerCount, addedReplyCount };
}

function getConversationActivityMs(conv: ChatBotConversation): number {
  return resolveConversationLastActivityMs(conv);
}

function getChannelScopedThreadKey(conv: ChatBotConversation): string {
  const ch = resolveConversationChannel(conv);
  return `${ch}::${String(conv.id || '').trim()}`;
}

function getChannelScopedPsidKey(conv: ChatBotConversation): string | null {
  const ch = resolveConversationChannel(conv);
  const psid = asTrimmedString(conv.messengerPsid);
  if (ch !== 'messenger' || !psid) return null;
  return `${ch}::psid:${psid}`;
}

function choosePreferredName(
  incoming?: string | null,
  existing?: string | null
): string | undefined {
  const inc = asTrimmedString(incoming);
  const ex = asTrimmedString(existing);
  const incReal = Boolean(inc) && !isGenericCustomerName(inc);
  const exReal = Boolean(ex) && !isGenericCustomerName(ex);
  if (incReal) return inc;
  if (exReal) return ex;
  return inc || ex || undefined;
}

function countTrailingCustomerMessages(messages: ChatBotMessage[]): number {
  let count = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.sender === 'customer') count += 1;
    else break;
  }
  return count;
}

function mergeConversationPair(
  existing: ChatBotConversation,
  incoming: ChatBotConversation
): { merged: ChatBotConversation; addedCustomerMessages: number } {
  const { messages, addedCustomerCount } = mergeFreshMessagesNewestWins(
    existing.messages || [],
    incoming.messages || [],
    incoming.id || existing.id
  );

  const existingActivityMs = getConversationActivityMs(existing);
  const incomingActivityMs = getConversationActivityMs(incoming);
  const latestMsgIso = messages.length ? messages[messages.length - 1].timestamp : '';
  const maxMs = Math.max(existingActivityMs, incomingActivityMs, parseTsMs(latestMsgIso));
  const updatedAt =
    maxMs > 0
      ? new Date(maxMs).toISOString()
      : incoming.updatedAt || existing.updatedAt || existing.createdAt;

  const existingUnread = Math.max(0, Number(existing.unreadCount || 0) || 0);
  const hasIncomingUnread =
    typeof incoming.unreadCount === 'number' && Number.isFinite(incoming.unreadCount);
  const incomingUnread = hasIncomingUnread ? Math.max(0, Math.floor(incoming.unreadCount!)) : 0;

  let unreadCount: number;
  if (addedCustomerCount > 0) {
    unreadCount = Math.max(incomingUnread, existingUnread + addedCustomerCount);
  } else if (existingUnread === 0) {
    // AI/staff reply alone (or identical replay) never creates unread on an already-read thread.
    unreadCount = 0;
  } else {
    unreadCount = hasIncomingUnread
      ? incomingActivityMs > existingActivityMs
        ? incomingUnread
        : Math.max(existingUnread, incomingUnread)
      : existingUnread;
  }

  const bestPic = resolveConversationProfilePicture(
    { ...incoming, messages },
    existing
  );
  const bestName = choosePreferredName(incoming.customerName, existing.customerName);
  const bestProfileName = choosePreferredName(incoming.profileName, existing.profileName);

  const mergedIds = Array.from(
    new Set([
      incoming.id || existing.id,
      existing.id,
      ...(existing.mergedIds || []),
      ...(incoming.mergedIds || []),
    ].filter(Boolean))
  );

  const newerIsIncoming = incomingActivityMs >= existingActivityMs;
  const preferred = newerIsIncoming ? incoming : existing;
  const fallback = newerIsIncoming ? existing : incoming;

  const merged: ChatBotConversation = normalizeConversationProfilePicture({
    ...fallback,
    ...preferred,
    id: existing.id && !existing.id.startsWith('sf-conv-') ? existing.id : incoming.id || existing.id,
    channel: preferred.channel || fallback.channel,
    messengerPsid: incoming.messengerPsid || existing.messengerPsid,
    ...(bestName ? { customerName: bestName } : {}),
    ...(bestProfileName ? { profileName: bestProfileName } : {}),
    ...(bestPic ? { profilePictureUrl: bestPic } : {}),
    createdAt:
      parseTsMs(existing.createdAt) > 0 &&
      (parseTsMs(incoming.createdAt) === 0 || parseTsMs(existing.createdAt) <= parseTsMs(incoming.createdAt))
        ? existing.createdAt
        : incoming.createdAt || existing.createdAt,
    updatedAt,
    unreadCount,
    isPinned: Boolean(existing.isPinned || incoming.isPinned),
    humanTakeover:
      incoming.humanTakeover !== undefined && newerIsIncoming
        ? incoming.humanTakeover
        : existing.humanTakeover,
    aiResumeAt: (() => {
      const effectiveHuman =
        incoming.humanTakeover !== undefined && newerIsIncoming
          ? Boolean(incoming.humanTakeover)
          : Boolean(existing.humanTakeover);
      if (!effectiveHuman) return null;
      if (incoming.aiResumeAt !== undefined && incoming.aiResumeAt !== null && incoming.aiResumeAt !== '') {
        return incoming.aiResumeAt;
      }
      if ('aiResumeAt' in incoming && incoming.aiResumeAt === null && newerIsIncoming) {
        return null;
      }
      return existing.aiResumeAt ?? incoming.aiResumeAt;
    })(),
    ...(preferred.lastStaffReplyAt || fallback.lastStaffReplyAt
      ? { lastStaffReplyAt: preferred.lastStaffReplyAt || fallback.lastStaffReplyAt }
      : {}),
    ...(preferred.sourceBot || fallback.sourceBot
      ? { sourceBot: preferred.sourceBot || fallback.sourceBot }
      : {}),
    ...(preferred.sourceBotLabel || fallback.sourceBotLabel
      ? { sourceBotLabel: preferred.sourceBotLabel || fallback.sourceBotLabel }
      : {}),
    ...(preferred.takenOverBy || fallback.takenOverBy
      ? { takenOverBy: preferred.takenOverBy || fallback.takenOverBy }
      : {}),
    ...(preferred.linkedOrderId || fallback.linkedOrderId
      ? {
          linkedOrderId: preferred.linkedOrderId || fallback.linkedOrderId,
          orderId: preferred.linkedOrderId || fallback.linkedOrderId,
        }
      : {}),
    // Preserve comment metadata when incoming omits it
    ...(existing.postId && !incoming.postId ? { postId: existing.postId } : {}),
    ...(existing.postTitle && !incoming.postTitle ? { postTitle: existing.postTitle } : {}),
    ...(existing.postMessage && !incoming.postMessage ? { postMessage: existing.postMessage } : {}),
    ...(existing.postImageUrl && !incoming.postImageUrl ? { postImageUrl: existing.postImageUrl } : {}),
    ...(existing.postUrl && !incoming.postUrl ? { postUrl: existing.postUrl } : {}),
    ...(existing.postLikeCount !== undefined && incoming.postLikeCount === undefined
      ? { postLikeCount: existing.postLikeCount }
      : {}),
    ...(existing.postCommentCount !== undefined && incoming.postCommentCount === undefined
      ? { postCommentCount: existing.postCommentCount }
      : {}),
    ...(existing.postShareCount !== undefined && incoming.postShareCount === undefined
      ? { postShareCount: existing.postShareCount }
      : {}),
    ...(() => {
      const pickMaxIso = (a?: string, b?: string) => {
        const am = parseTsMs(a);
        const bm = parseTsMs(b);
        if (am > 0 && bm > 0) return am >= bm ? a : b;
        return am > 0 ? a : bm > 0 ? b : undefined;
      };
      const lastDeliveredAt = pickMaxIso(existing.lastDeliveredAt, incoming.lastDeliveredAt);
      const lastReadAt = pickMaxIso(existing.lastReadAt, incoming.lastReadAt);
      const customerLastDeliveredAt = pickMaxIso(
        existing.customerLastDeliveredAt,
        incoming.customerLastDeliveredAt
      );
      const customerLastSeenAt = pickMaxIso(existing.customerLastSeenAt, incoming.customerLastSeenAt);
      const staffLastDeliveredAt = pickMaxIso(
        existing.staffLastDeliveredAt,
        incoming.staffLastDeliveredAt
      );
      return {
        ...(lastDeliveredAt ? { lastDeliveredAt } : {}),
        ...(lastReadAt ? { lastReadAt } : {}),
        ...(customerLastDeliveredAt ? { customerLastDeliveredAt } : {}),
        ...(customerLastSeenAt ? { customerLastSeenAt } : {}),
        ...(staffLastDeliveredAt ? { staffLastDeliveredAt } : {}),
      };
    })(),
    mergedIds,
    messages,
  });

  return { merged, addedCustomerMessages: addedCustomerCount };
}

/**
 * Merges fresh threads from the backend/webhook feed into cached inbox state.
 * - Newest wins per `(channel, id)` (or `(messenger, psid)`).
 * - Strict channel separation: Messenger NEVER merges into Website or Comments.
 * - Preserves cached conversations absent from the fresh window.
 * - Increments unread only on genuinely new customer messages.
 * - Re-sorts newest last-activity first.
 */
export function mergeFreshThreadsIntoInbox(
  cached: ChatBotConversation[],
  freshThreads: ChatBotConversation[]
): MergeFreshThreadsResult {
  const byKey = new Map<string, ChatBotConversation>();
  const keyByPsid = new Map<string, string>();
  const keyByMergedId = new Map<string, string>();

  const registerAliases = (key: string, conv: ChatBotConversation) => {
    const psidKey = getChannelScopedPsidKey(conv);
    if (psidKey) keyByPsid.set(psidKey, key);
    const ch = resolveConversationChannel(conv);
    keyByMergedId.set(`${ch}::${conv.id}`, key);
    for (const mid of conv.mergedIds || []) {
      if (mid) keyByMergedId.set(`${ch}::${mid}`, key);
    }
  };

  for (const c of cached || []) {
    if (!c || !c.id) continue;
    const norm = normalizeConversationProfilePicture(c);
    const key = getChannelScopedThreadKey(norm);
    if (byKey.has(key)) {
      const { merged } = mergeConversationPair(byKey.get(key)!, norm);
      byKey.set(key, merged);
      registerAliases(key, merged);
    } else {
      byKey.set(key, norm);
      registerAliases(key, norm);
    }
  }

  let mergedThreadCount = 0;
  let addedThreadCount = 0;
  let addedCustomerMessages = 0;

  for (const rawFresh of freshThreads || []) {
    if (!rawFresh || !rawFresh.id) continue;
    const fresh = normalizeConversationProfilePicture(rawFresh);
    const ch = resolveConversationChannel(fresh);
    const directKey = getChannelScopedThreadKey(fresh);
    const psidKey = getChannelScopedPsidKey(fresh);
    const existingKey =
      (byKey.has(directKey) && directKey) ||
      (psidKey && keyByPsid.get(psidKey)) ||
      keyByMergedId.get(`${ch}::${fresh.id}`) ||
      (fresh.mergedIds || []).map((id) => keyByMergedId.get(`${ch}::${id}`)).find(Boolean) ||
      null;

    if (existingKey && byKey.has(existingKey)) {
      const { merged, addedCustomerMessages: delta } = mergeConversationPair(
        byKey.get(existingKey)!,
        fresh
      );
      byKey.set(existingKey, merged);
      registerAliases(existingKey, merged);
      mergedThreadCount += 1;
      addedCustomerMessages += delta;
    } else {
      const unreadCount =
        typeof fresh.unreadCount === 'number' && Number.isFinite(fresh.unreadCount)
          ? Math.max(0, Math.floor(fresh.unreadCount))
          : countTrailingCustomerMessages(fresh.messages || []);
      const added: ChatBotConversation = {
        ...fresh,
        unreadCount,
      };
      byKey.set(directKey, added);
      registerAliases(directKey, added);
      addedThreadCount += 1;
      addedCustomerMessages += added.unreadCount && added.unreadCount > 0 ? added.unreadCount : 0;
    }
  }

  const items = sortInboxConversations(Array.from(byKey.values()), 'newest');

  return {
    items,
    mergedThreadCount,
    addedThreadCount,
    addedCustomerMessages,
  };
}

export const INBOX_CHECKING_NOTICE_DELAY_MS = 2_000;

/**
 * Quiet, honest Bangla connection/freshness notice. Never emits raw English
 * errors (`missing_bearer`, `unauthorized`, HTTP status codes, etc.).
 *
 * Rules:
 * - Connected / fresh: hidden (no persistent banner).
 * - Checking (`সংযোগ যাচাই হচ্ছে…`): ONLY while a real request is in flight
 *   AND has been running for >= 2s (avoids flicker on normal polls, clears
 *   immediately when settled).
 * - Delayed / degraded (`নতুন মেসেজ আনতে দেরি হচ্ছে`): after >= 2 consecutive
 *   failures, OR after a settled check where admin auth failed AND the
 *   fallback feed genuinely lacks a threads payload.
 */
export function getInboxFreshnessNotice(
  meta: InboxFreshnessMeta,
  nowMs: number = Date.now()
): InboxFreshnessNotice {
  if (meta.consecutiveFailures >= 2) {
    return {
      show: true,
      tone: 'warning',
      text: 'নতুন মেসেজ আনতে দেরি হচ্ছে',
    };
  }
  if (
    meta.checkInFlight &&
    typeof meta.checkStartedAt === 'number' &&
    meta.checkStartedAt > 0 &&
    nowMs - meta.checkStartedAt >= INBOX_CHECKING_NOTICE_DELAY_MS
  ) {
    return {
      show: true,
      tone: 'muted',
      text: 'সংযোগ যাচাই হচ্ছে…',
    };
  }
  if (!meta.checkInFlight && meta.adminAuthFailed && !meta.freshHasThreadsField && meta.lastAttemptAt > 0) {
    return {
      show: true,
      tone: 'warning',
      text: 'নতুন মেসেজ আনতে দেরি হচ্ছে',
    };
  }
  return { show: false, tone: 'muted', text: '' };
}
