import type {
  ChatBotMessage,
  MessageQuoteSnapshot,
  MessageReactionEmoji,
  MessageReactionEntry,
} from '../types';
import { toBanglaDigits } from '../utils/formatters';

export const MESSAGE_REACTION_EMOJIS: readonly MessageReactionEmoji[] = [
  '❤️',
  '👍',
  '😂',
  '😮',
  '😢',
  '🙏',
];

const COMMENT_STAFF_REACTIONS_KEY = 'kenax_comment_staff_reactions_v1';

/**
 * Format seconds cleanly into mm:ss with Bangla digits (e.g. 14 -> "০:১৪").
 */
export function formatQuoteVoiceDuration(sec?: number): string {
  const safe = Number(sec);
  if (!Number.isFinite(safe) || safe <= 0) return '';
  const total = Math.round(safe);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${toBanglaDigits(m)}:${toBanglaDigits(String(s).padStart(2, '0'))}`;
}

/**
 * Safely truncate quote snippet without slicing words harshly.
 */
export function truncateQuoteSnippet(raw: string, maxLen = 110): string {
  const clean = String(raw || '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * Build a lightweight JSON-safe quote reference snapshot from any chat message
 * (text, voice, photo, product card, file). Never duplicates full media blobs.
 */
export function buildMessageQuoteSnapshot(
  msg: {
    id: string;
    sender: 'customer' | 'bot' | 'staff' | 'support';
    text?: string;
    audioUrl?: string;
    mediaUrl?: string;
    mediaType?: string;
    audioTranscript?: string;
    transcript?: string;
    audioDurationSec?: number;
    durationSec?: number;
    imageUrl?: string;
    fileUrl?: string;
    filename?: string;
    productCards?: Array<{ name?: string; image?: string }>;
    suggestedProducts?: Array<{ name?: string; image?: string }>;
  },
  opts: {
    senderName: string;
    hasVoice?: boolean;
    photoUrl?: string;
    durationSec?: number;
  }
): MessageQuoteSnapshot {
  const rawSenderName = String(opts.senderName || '').trim() || (msg.sender === 'customer' ? 'ক্রেতা' : 'সাপোর্ট');
  const cards = Array.isArray(msg.productCards) && msg.productCards.length > 0
    ? msg.productCards
    : Array.isArray(msg.suggestedProducts) && msg.suggestedProducts.length > 0
      ? msg.suggestedProducts
      : [];
  const mediaType = String(msg.mediaType || '').toLowerCase();
  const isVoice =
    Boolean(opts.hasVoice) ||
    Boolean(msg.audioUrl) ||
    mediaType.includes('audio') ||
    mediaType.includes('voice');
  const photoUrl =
    opts.photoUrl ||
    (typeof msg.imageUrl === 'string' && msg.imageUrl.trim() ? msg.imageUrl.trim() : '') ||
    (mediaType.includes('image') && typeof msg.mediaUrl === 'string' ? msg.mediaUrl.trim() : '');
  const usableThumb =
    photoUrl && /^(https?:\/\/|\/|data:image\/)/i.test(photoUrl) && photoUrl.length < 2048
      ? photoUrl
      : undefined;

  if (isVoice) {
    const dur = opts.durationSec ?? msg.audioDurationSec ?? msg.durationSec;
    const durLabel = formatQuoteVoiceDuration(dur);
    const snippet = durLabel ? `ভয়েস মেসেজ (${durLabel})` : 'ভয়েস মেসেজ';
    return {
      messageId: msg.id,
      sender: msg.sender,
      senderName: rawSenderName,
      kind: 'voice',
      snippet,
      ...(Number.isFinite(Number(dur)) && Number(dur) > 0 ? { durationSec: Math.round(Number(dur)) } : {}),
    };
  }

  if (cards.length > 0 && (!msg.text || msg.text.trim().length < 220)) {
    const firstCard = cards[0];
    const cardName = truncateQuoteSnippet(String(firstCard?.name || 'প্রোডাক্ট'), 80) || 'প্রোডাক্ট';
    const cardThumb =
      typeof firstCard?.image === 'string' &&
      /^(https?:\/\/|\/)/i.test(firstCard.image.trim()) &&
      firstCard.image.trim().length < 2048
        ? firstCard.image.trim()
        : undefined;
    return {
      messageId: msg.id,
      sender: msg.sender,
      senderName: rawSenderName,
      kind: 'product_card',
      snippet: cardName,
      ...(cardThumb ? { thumbnailUrl: cardThumb } : {}),
    };
  }

  if (usableThumb && !truncateQuoteSnippet(msg.text || '')) {
    return {
      messageId: msg.id,
      sender: msg.sender,
      senderName: rawSenderName,
      kind: 'photo',
      snippet: 'ছবি',
      thumbnailUrl: usableThumb,
    };
  }

  if (msg.fileUrl && !truncateQuoteSnippet(msg.text || '')) {
    return {
      messageId: msg.id,
      sender: msg.sender,
      senderName: rawSenderName,
      kind: 'file',
      snippet: truncateQuoteSnippet(msg.filename || 'ফাইল', 70) || 'ফাইল',
    };
  }

  const textSnippet = truncateQuoteSnippet(msg.text || '');
  return {
    messageId: msg.id,
    sender: msg.sender,
    senderName: rawSenderName,
    kind: usableThumb ? 'photo' : 'text',
    snippet: textSnippet || (usableThumb ? 'ছবি' : 'মেসেজ'),
    ...(usableThumb ? { thumbnailUrl: usableThumb } : {}),
  };
}

/**
 * Safely resolve an existing reply quote from a message.
 * Never fabricates a quote when fields are absent.
 */
export function resolveMessageQuote(
  msg?: { replyContext?: any; replyTo?: any } | null
): MessageQuoteSnapshot | null {
  if (!msg || typeof msg !== 'object') return null;
  const candidate = msg.replyTo || msg.replyContext;
  if (!candidate || typeof candidate !== 'object') return null;
  const messageId = String(candidate.messageId || candidate.id || '').trim();
  const snippet = String(candidate.snippet || candidate.text || '').trim();
  const senderName = String(candidate.senderName || '').trim();
  if (!messageId && !snippet) return null;
  const rawSender = String(candidate.sender || 'customer');
  const sender: MessageQuoteSnapshot['sender'] =
    rawSender === 'staff' || rawSender === 'bot' || rawSender === 'support'
      ? rawSender
      : 'customer';
  const rawKind = String(candidate.kind || 'text');
  const kind: MessageQuoteSnapshot['kind'] =
    rawKind === 'voice' || rawKind === 'photo' || rawKind === 'product_card' || rawKind === 'file'
      ? rawKind
      : 'text';
  return {
    messageId: messageId || 'unknown',
    sender,
    senderName: senderName || (sender === 'customer' ? 'ক্রেতা' : 'সাপোর্ট'),
    kind,
    snippet: snippet || (kind === 'photo' ? 'ছবি' : kind === 'voice' ? 'ভয়েস মেসেজ' : 'মেসেজ'),
    ...(typeof candidate.thumbnailUrl === 'string' && candidate.thumbnailUrl.trim()
      ? { thumbnailUrl: candidate.thumbnailUrl.trim() }
      : {}),
    ...(Number.isFinite(Number(candidate.durationSec)) && Number(candidate.durationSec) > 0
      ? { durationSec: Math.round(Number(candidate.durationSec)) }
      : {}),
  };
}

/**
 * Merge reactions across optimistic and server copies (latest updatedAt per actorId wins).
 * Never fabricates entries.
 */
export function mergeMessageReactions(
  ...sources: Array<MessageReactionEntry[] | undefined | null>
): MessageReactionEntry[] {
  const byActor = new Map<string, MessageReactionEntry>();
  for (const list of sources) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      const emoji = String(entry.emoji || '').trim();
      const actorId = String(entry.actorId || '').trim();
      if (!emoji || !actorId) continue;
      const prev = byActor.get(actorId);
      const prevMs = prev ? Date.parse(prev.updatedAt || '') || 0 : -1;
      const curMs = Date.parse(entry.updatedAt || '') || 0;
      if (!prev || curMs >= prevMs) {
        byActor.set(actorId, {
          emoji,
          actorId,
          actorType:
            entry.actorType === 'staff' || entry.actorType === 'ai' ? entry.actorType : 'customer',
          actorName: String(entry.actorName || '').trim() || (entry.actorType === 'ai' ? 'AI' : 'ক্রেতা'),
          updatedAt: entry.updatedAt || new Date().toISOString(),
          ...(entry.deliveryStatus ? { deliveryStatus: entry.deliveryStatus } : {}),
        });
      }
    }
  }
  return Array.from(byActor.values());
}

/**
 * Normalize all message-level reaction sources on a ChatBotMessage (thread reactions + optional Worker AI reaction).
 */
export function normalizeMessageReactions(
  msg?: {
    messageReactions?: MessageReactionEntry[];
    aiReaction?: MessageReactionEntry | string;
    timestamp?: string;
  } | null
): MessageReactionEntry[] {
  if (!msg || typeof msg !== 'object') return [];
  const base = Array.isArray(msg.messageReactions) ? msg.messageReactions : [];
  let aiEntries: MessageReactionEntry[] = [];
  if (typeof msg.aiReaction === 'string' && msg.aiReaction.trim()) {
    aiEntries = [
      {
        emoji: msg.aiReaction.trim(),
        actorId: 'ai:assistant',
        actorType: 'ai',
        actorName: 'সাপোর্ট AI',
        updatedAt: msg.timestamp || new Date().toISOString(),
      },
    ];
  } else if (msg.aiReaction && typeof msg.aiReaction === 'object') {
    const r = msg.aiReaction as MessageReactionEntry;
    if (r.emoji) {
      aiEntries = [
        {
          emoji: String(r.emoji).trim(),
          actorId: String(r.actorId || 'ai:assistant').trim(),
          actorType: 'ai',
          actorName: String(r.actorName || 'সাপোর্ট AI').trim(),
          updatedAt: r.updatedAt || msg.timestamp || new Date().toISOString(),
          ...(r.deliveryStatus ? { deliveryStatus: r.deliveryStatus } : {}),
        },
      ];
    }
  }
  return mergeMessageReactions(base, aiEntries);
}

/**
 * Toggle one reaction per actor per message:
 * - Same emoji again removes the actor's reaction.
 * - Different emoji replaces it.
 */
export function toggleMessageReactionList(
  current: MessageReactionEntry[] | undefined | null,
  nextEntry: MessageReactionEntry
): MessageReactionEntry[] {
  const safe = Array.isArray(current) ? current : [];
  const existing = safe.find((e) => e.actorId === nextEntry.actorId);
  if (existing && existing.emoji === nextEntry.emoji) {
    return safe.filter((e) => e.actorId !== nextEntry.actorId);
  }
  const rest = safe.filter((e) => e.actorId !== nextEntry.actorId);
  return [...rest, nextEntry];
}

/**
 * Summarize reactions into ordered unique emojis + counts for compact bubble badge display.
 */
export function summarizeMessageReactions(entries: MessageReactionEntry[]): {
  items: Array<{ emoji: string; count: number }>;
  total: number;
} {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { items: [], total: 0 };
  }
  const counts = new Map<string, number>();
  for (const e of entries) {
    const emoji = String(e?.emoji || '').trim();
    if (!emoji) continue;
    counts.set(emoji, (counts.get(emoji) || 0) + 1);
  }
  const orderIndex = (em: string) => {
    const idx = MESSAGE_REACTION_EMOJIS.indexOf(em as MessageReactionEmoji);
    return idx >= 0 ? idx : 99;
  };
  const items = Array.from(counts.entries())
    .map(([emoji, count]) => ({ emoji, count }))
    .sort((a, b) => b.count - a.count || orderIndex(a.emoji) - orderIndex(b.emoji));
  const total = entries.length;
  return { items, total };
}

/**
 * Decide a tasteful, rare AI auto-reaction on a real customer message (app-side rule/fallback path).
 * - Never reacts twice in a row on consecutive customer messages.
 * - Never reacts to questions, complaints, problems, returns, or price haggling.
 * - Never reacts to empty/unclear transcripts.
 * - Returns null when no reaction fits (majority of messages).
 */
export function decideAiAutoReaction(
  customerText: string,
  opts?: {
    prevCustomerHadAiReaction?: boolean;
    hasPhoto?: boolean;
    isVoiceUnclear?: boolean;
  }
): MessageReactionEmoji | null {
  if (opts?.prevCustomerHadAiReaction) return null;
  if (opts?.isVoiceUnclear) return null;

  const raw = String(customerText || '').trim();
  const lower = raw.toLowerCase();

  // Never react to questions, complaints, problems, or price negotiation
  const negativeOrQuestionRe =
    /\?|কত|দাম|কমা|কম|price|discount|problem|সমস্যা|অভিযোগ|complaint|খারাপ|ভাঙা|ভাঙ্গা|নষ্ট|broken|damage|late|দেরি|কেন|কবে|পাইনি|আসেনি|return|refund|ফেরত|ভুল|wrong|missing|cancel|বাতিল|হয়নি|হয়নি|কোথায়|কোথায়|ট্র্যাক|track/i;
  if (negativeOrQuestionRe.test(lower)) return null;

  if (!raw && opts?.hasPhoto) {
    return '❤️';
  }
  if (!raw) return null;

  // Happy / laughing moments
  if (/(haha|hahaha|hehe|হাহা|হাসি|মজা|😂|🤣|😄)/i.test(raw)) {
    return '😂';
  }

  // Gratitude / praise / order confirmed / received happily
  if (
    /(ধন্যবাদ|থ্যাংকস|অসংখ্য ধন্যবাদ|thanks|thank you|tnx|thnx|আলহামদুলিল্লাহ|alhamdulillah|mashallah|মাশাল্লাহ|দারুণ|অসাধারণ|খুব সুন্দর|ভালো লাগ|ভালো পেয়ে|পেয়েছি|পেয়েছি|হাতে পেয়েছি|order confirm|অর্ডার কনফার্ম|awesome|amazing|love it|super|great|best)/i.test(
      raw
    )
  ) {
    return /(ধন্যবাদ|thanks|thank you|tnx|thnx|আলহামদুলিল্লাহ|alhamdulillah)/i.test(raw)
      ? '🙏'
      : '❤️';
  }

  if (opts?.hasPhoto) {
    return '❤️';
  }

  return null;
}

export interface LocalCommentStaffReaction {
  emoji: MessageReactionEmoji | string;
  staffName: string;
  updatedAt: string;
}

export function loadLocalCommentStaffReactions(): Record<string, LocalCommentStaffReaction> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(COMMENT_STAFF_REACTIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function toggleLocalCommentStaffReaction(
  commentId: string,
  emoji: MessageReactionEmoji,
  staffName: string
): Record<string, LocalCommentStaffReaction> {
  const safeId = String(commentId || '').trim();
  const prev = loadLocalCommentStaffReactions();
  if (!safeId) return prev;
  const next = { ...prev };
  if (next[safeId]?.emoji === emoji) {
    delete next[safeId];
  } else {
    next[safeId] = {
      emoji,
      staffName: String(staffName || 'স্টাফ').trim() || 'স্টাফ',
      updatedAt: new Date().toISOString(),
    };
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(COMMENT_STAFF_REACTIONS_KEY, JSON.stringify(next));
    } catch {}
  }
  return next;
}

export type OutgoingReceiptState = 'sending' | 'failed' | 'sent' | 'delivered' | 'seen';

export interface ResolvedOutgoingReceipt {
  state: OutgoingReceiptState;
  deliveredAt?: string;
  seenAt?: string;
}

const RECEIPT_RANK: Record<OutgoingReceiptState, number> = {
  failed: -1,
  sending: 0,
  sent: 1,
  delivered: 2,
  seen: 3,
};

function parseReceiptMs(raw?: string | number | null): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw > 1e9 ? raw * 1000 : 0;
  }
  if (!raw) return 0;
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : 0;
}

function pickEarliestIso(a?: string, b?: string): string | undefined {
  const aMs = parseReceiptMs(a);
  const bMs = parseReceiptMs(b);
  if (aMs > 0 && bMs > 0) return aMs <= bMs ? a : b;
  if (aMs > 0) return a;
  if (bMs > 0) return b;
  return undefined;
}

type ReceiptMessageLike = Pick<
  Partial<ChatBotMessage>,
  'deliveryStatus' | 'deliveredAt' | 'readAt' | 'seenAt' | 'readStatus' | 'syncStatus' | 'timestamp'
> & {
  status?: string;
  rawTimestamp?: string;
};

/**
 * Monotonically merges message delivery/read receipt fields so status
 * NEVER regresses backwards across polls, optimistic upgrades, or reloads.
 */
export function mergeMessageReceiptFields(
  existing?: ReceiptMessageLike | null,
  incoming?: ReceiptMessageLike | null
): {
  deliveryStatus?: OutgoingReceiptState;
  deliveredAt?: string;
  readAt?: string;
  seenAt?: string;
  readStatus?: ChatBotMessage['readStatus'];
} {
  const deliveredAt = pickEarliestIso(existing?.deliveredAt, incoming?.deliveredAt);
  const seenAt = pickEarliestIso(
    existing?.seenAt || existing?.readAt,
    incoming?.seenAt || incoming?.readAt
  );
  const readAt = pickEarliestIso(existing?.readAt, incoming?.readAt) || seenAt;

  const inferStatus = (m?: ReceiptMessageLike | null): OutgoingReceiptState | undefined => {
    if (!m) return undefined;
    if (m.deliveryStatus === 'failed' || m.syncStatus === 'failed') return 'failed';
    if (m.seenAt || m.readAt || m.readStatus === 'read' || m.deliveryStatus === 'seen') return 'seen';
    if (m.deliveredAt || m.readStatus === 'delivered' || m.deliveryStatus === 'delivered') return 'delivered';
    if (
      m.deliveryStatus === 'sending' ||
      m.deliveryStatus === 'pending' ||
      m.syncStatus === 'sending' ||
      m.syncStatus === 'pending'
    ) {
      return 'sending';
    }
    if (m.deliveryStatus === 'sent' || m.readStatus === 'sent') return 'sent';
    return undefined;
  };

  const aStatus = inferStatus(existing);
  const bStatus = inferStatus(incoming);
  let bestStatus: OutgoingReceiptState | undefined = aStatus;
  if (bStatus) {
    if (!bestStatus) {
      bestStatus = bStatus;
    } else if (bestStatus === 'sending' && bStatus === 'failed') {
      // Failed backend/send attempt MUST override in-flight optimistic 'sending'
      bestStatus = 'failed';
    } else if (bestStatus === 'failed' && bStatus === 'sending') {
      // Retrying resets 'failed' back to 'sending'
      bestStatus = 'sending';
    } else if (RECEIPT_RANK[bStatus] > RECEIPT_RANK[bestStatus]) {
      bestStatus = bStatus;
    } else if (bestStatus === 'failed' && bStatus === 'sent') {
      bestStatus = 'sent';
    }
  }
  if (seenAt && bestStatus !== 'failed' && bestStatus !== 'sending') bestStatus = 'seen';
  else if (
    deliveredAt &&
    bestStatus !== 'failed' &&
    bestStatus !== 'sending' &&
    (!bestStatus || RECEIPT_RANK[bestStatus] < RECEIPT_RANK.delivered)
  ) {
    bestStatus = 'delivered';
  }

  const readStatus: ChatBotMessage['readStatus'] | undefined =
    bestStatus === 'seen'
      ? 'read'
      : bestStatus === 'delivered'
        ? 'delivered'
        : bestStatus === 'sent'
          ? 'sent'
          : undefined;

  return {
    ...(bestStatus ? { deliveryStatus: bestStatus } : {}),
    ...(deliveredAt ? { deliveredAt } : {}),
    ...(readAt ? { readAt } : {}),
    ...(seenAt ? { seenAt } : {}),
    ...(readStatus ? { readStatus } : {}),
  };
}

/**
 * Strictly honest outgoing message status resolver (Prompt 123 Section E & 128 Part B).
 *
 * - Failed send NEVER shows Sent.
 * - Sending/pending/in-flight optimistic message shows Sending.
 * - Messenger/WhatsApp: Delivered/Seen ONLY when real stored receipt fields exist
 *   (from Muse's Worker). NEVER inferred from replies, polls, or timers.
 * - Website/storefront: reads real app-side timestamps written when the opposite
 *   side polls/loads (deliveredAt) or opens the thread (seenAt/readAt).
 */
export function resolveOutgoingMessageStatus(
  msg: ReceiptMessageLike,
  opts: {
    channel: string;
    perspective: 'admin' | 'storefront';
    conv?: {
      lastDeliveredAt?: string;
      lastReadAt?: string;
      lastSeenAt?: string;
      customerLastDeliveredAt?: string;
      customerLastSeenAt?: string;
      staffLastDeliveredAt?: string;
    } | null;
  }
): ResolvedOutgoingReceipt {
  if (msg.deliveryStatus === 'failed' || msg.syncStatus === 'failed') {
    return { state: 'failed' };
  }
  if (
    msg.deliveryStatus === 'sending' ||
    msg.deliveryStatus === 'pending' ||
    msg.syncStatus === 'sending' ||
    msg.syncStatus === 'pending'
  ) {
    return { state: 'sending' };
  }

  const ch = String(opts.channel || 'website').toLowerCase();
  const isExternalChannel = ch === 'messenger' || ch === 'whatsapp';
  const msgMs = parseReceiptMs(msg.rawTimestamp || msg.timestamp);
  const conv = opts.conv;

  const directSeenIso = msg.seenAt || msg.readAt;
  const directDeliveredIso = msg.deliveredAt;

  // Check explicit per-message receipt fields first (all channels)
  if (directSeenIso || msg.readStatus === 'read' || msg.deliveryStatus === 'seen' || msg.status === 'read') {
    return {
      state: 'seen',
      deliveredAt: directDeliveredIso || undefined,
      seenAt: directSeenIso || undefined,
    };
  }
  if (directDeliveredIso || msg.readStatus === 'delivered' || msg.deliveryStatus === 'delivered' || msg.status === 'delivered') {
    // Allow conversation-level real read watermark to promote delivered -> seen
    const readWatermark = isExternalChannel
      ? conv?.lastReadAt
      : opts.perspective === 'admin'
        ? conv?.customerLastSeenAt
        : conv?.lastSeenAt || conv?.lastReadAt;
    const readWmMs = parseReceiptMs(readWatermark);
    if (readWmMs > 0 && msgMs > 0 && readWmMs >= msgMs) {
      return {
        state: 'seen',
        deliveredAt: directDeliveredIso || undefined,
        seenAt: readWatermark,
      };
    }
    return {
      state: 'delivered',
      deliveredAt: directDeliveredIso || undefined,
    };
  }

  // Conversation-level real watermarks
  const readWatermark = isExternalChannel
    ? conv?.lastReadAt
    : opts.perspective === 'admin'
      ? conv?.customerLastSeenAt
      : conv?.lastSeenAt || conv?.lastReadAt;
  const readWmMs = parseReceiptMs(readWatermark);
  if (readWmMs > 0 && msgMs > 0 && readWmMs >= msgMs) {
    return {
      state: 'seen',
      seenAt: readWatermark,
    };
  }

  const deliveredWatermark = isExternalChannel
    ? conv?.lastDeliveredAt
    : opts.perspective === 'admin'
      ? conv?.customerLastDeliveredAt
      : conv?.staffLastDeliveredAt;
  const delWmMs = parseReceiptMs(deliveredWatermark);
  if (delWmMs > 0 && msgMs > 0 && delWmMs >= msgMs) {
    return {
      state: 'delivered',
      deliveredAt: deliveredWatermark,
    };
  }

  return { state: 'sent' };
}

/**
 * Keeps storefront quote identity rules honest: staff quotes display "সাপোর্ট টিম",
 * AI/bot quotes display "সাপোর্ট" (never leaks internal engine names like XADIK AI).
 */
export function normalizeStorefrontQuoteSender(
  quote: MessageQuoteSnapshot
): MessageQuoteSnapshot {
  if (quote.sender === 'staff' || quote.sender === 'support') {
    return { ...quote, senderName: 'সাপোর্ট টিম' };
  }
  if (quote.sender === 'bot') {
    return { ...quote, senderName: 'সাপোর্ট' };
  }
  return quote;
}

