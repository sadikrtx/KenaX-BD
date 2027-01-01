import type { ChatBotConversation, ChatBotMessage } from '../types';
import {
  isGenericCustomerName,
  resolveConversationChannel,
  resolveCustomerDisplayName,
} from './chatBotChannelHelpers.ts';
import { resolveMessagePreviewMedia } from './chatMediaHelpers.ts';
import { getCalibratedNowMs } from '../utils/formatters.ts';

export type InboxSortKey =
  | 'newest'
  | 'oldest'
  | 'unread_first'
  | 'unanswered_first'
  | 'name_az';

export type InboxFilterKey =
  | 'all'
  | 'unread'
  | 'unanswered'
  | 'today'
  | 'ai_active'
  | 'human';

export const INBOX_SORT_STORAGE_PREFIX = 'kenax_admin_inbox_sort_v1';
export const INBOX_FILTER_STORAGE_PREFIX = 'kenax_admin_inbox_filter_v1';

export const INBOX_SORT_OPTIONS: Array<{
  key: InboxSortKey;
  labelBn: string;
  descriptionBn: string;
}> = [
  {
    key: 'newest',
    labelBn: 'নতুন আগে',
    descriptionBn: 'সর্বশেষ মেসেজ অনুযায়ী',
  },
  {
    key: 'oldest',
    labelBn: 'পুরনো আগে',
    descriptionBn: 'আগের মেসেজ উপরে',
  },
  {
    key: 'unread_first',
    labelBn: 'অপঠিত আগে',
    descriptionBn: 'না দেখা চ্যাট প্রথমে',
  },
  {
    key: 'unanswered_first',
    labelBn: 'উত্তর বাকি আগে',
    descriptionBn: 'ক্রেতার অপেক্ষমাণ প্রশ্ন আগে',
  },
  {
    key: 'name_az',
    labelBn: 'নাম অনুযায়ী',
    descriptionBn: 'ক্রেতার নাম অনুসারে (অ–হ / A–Z)',
  },
];

export const INBOX_FILTER_CHIPS: Array<{
  key: InboxFilterKey;
  labelBn: string;
}> = [
  { key: 'all', labelBn: 'সব' },
  { key: 'unread', labelBn: 'অপঠিত' },
  { key: 'unanswered', labelBn: 'উত্তর বাকি' },
  { key: 'today', labelBn: 'আজকের' },
  { key: 'ai_active', labelBn: 'AI সক্রিয়' },
  { key: 'human', labelBn: 'নিজে হ্যান্ডেল' },
];

export interface InboxExtendedFilterCounts {
  all: number;
  unread: number;
  unanswered: number;
  today: number;
  ai_active: number;
  human: number;
  human_needed: number;
  human_takeover: number;
}

const VALID_SORT_KEYS = new Set<string>(INBOX_SORT_OPTIONS.map((o) => o.key));
const VALID_FILTER_KEYS = new Set<string>(INBOX_FILTER_CHIPS.map((c) => c.key));

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;
const BANGLA_WEEKDAYS_SHORT = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'] as const;
const BANGLA_MONTHS_SHORT = [
  'জানু',
  'ফেব্রু',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টে',
  'অক্টো',
  'নভে',
  'ডিসে',
] as const;

function toBnDigits(input: number | string): string {
  return String(input).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}

/**
 * Parses timestamps in any format used across Firestore, Cloudflare Worker, or localStorage:
 * - ISO-8601 / RFC string
 * - Numeric epoch ms (>= 1e12) or epoch seconds (>= 1e9)
 * - Numeric string epoch ms or seconds
 * - Firestore Timestamp-like objects ({ seconds, nanoseconds }, { _seconds, _nanoseconds }, or .toDate())
 * Returns 0 for missing, invalid, or unparseable values (never NaN).
 */
export function parseInboxTimestampMs(input: unknown): number {
  if (input === null || input === undefined || input === '') return 0;

  if (input instanceof Date) {
    const ms = input.getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }

  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) return 0;
    if (input >= 1e12) return Math.floor(input);
    if (input >= 1e9) return Math.floor(input * 1000);
    return 0;
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return 0;
    if (/^\d{9,16}(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        if (num >= 1e12) return Math.floor(num);
        if (num >= 1e9) return Math.floor(num * 1000);
      }
      return 0;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  if (typeof input === 'object') {
    const obj = input as Record<string, unknown>;
    if (typeof obj.toDate === 'function') {
      try {
        const d = (obj.toDate as () => unknown)();
        if (d instanceof Date) {
          const ms = d.getTime();
          return Number.isFinite(ms) && ms > 0 ? ms : 0;
        }
      } catch {
        return 0;
      }
    }
    const rawSec = obj.seconds ?? obj._seconds;
    const rawNano = obj.nanoseconds ?? obj._nanoseconds ?? 0;
    if (typeof rawSec === 'number' && Number.isFinite(rawSec) && rawSec > 0) {
      const nanoMs =
        typeof rawNano === 'number' && Number.isFinite(rawNano) && rawNano > 0
          ? Math.floor(rawNano / 1e6)
          : 0;
      return Math.floor(rawSec * 1000) + nanoMs;
    }
    if (typeof rawSec === 'string' && /^\d+$/.test(rawSec.trim())) {
      const sec = Number(rawSec.trim());
      if (Number.isFinite(sec) && sec > 0) return Math.floor(sec * 1000);
    }
  }

  return 0;
}

function getMessageTimestampMs(msg: unknown): number {
  if (!msg || typeof msg !== 'object') return 0;
  const m = msg as Record<string, unknown>;
  return (
    parseInboxTimestampMs(m.timestamp) ||
    parseInboxTimestampMs(m.createdAt) ||
    parseInboxTimestampMs(m.created_at) ||
    parseInboxTimestampMs(m.sentAt) ||
    parseInboxTimestampMs(m.time)
  );
}

/**
 * Returns the canonical chronological last message in a thread (by message timestamp,
 * breaking equal/missing timestamps by array position).
 */
export function getConversationLastMessage(
  conv?: Partial<ChatBotConversation> | null
): ChatBotMessage | null {
  const msgs = Array.isArray(conv?.messages) ? conv.messages.filter(Boolean) : [];
  if (msgs.length === 0) return null;

  let bestMsg = msgs[msgs.length - 1];
  let bestMs = getMessageTimestampMs(bestMsg);

  for (let i = 0; i < msgs.length; i += 1) {
    const candidate = msgs[i];
    const ms = getMessageTimestampMs(candidate);
    if (ms > bestMs || (ms === bestMs && ms > 0)) {
      bestMs = ms;
      bestMsg = candidate;
    }
  }
  return bestMsg;
}

/**
 * Single canonical activity timestamp (in epoch ms) for sorting & display:
 * 1. Maximum valid message timestamp across `conv.messages` (when any timestamped message exists)
 *    — ensures non-message metadata mutations (`updatedAt` from read/takeover/sync) NEVER
 *    outrank a conversation whose actual last message is newer.
 * 2. Fallback when thread has no timestamped messages:
 *    `conv.lastActivityAt` -> `conv.lastMessageAt` -> `conv.lastMessage?.timestamp` -> `conv.updatedAt` -> `conv.createdAt`.
 * Returns 0 if missing/unparseable (never NaN).
 */
export function resolveConversationLastActivityMs(
  conv?: Partial<ChatBotConversation> | null
): number {
  if (!conv) return 0;
  const msgs = Array.isArray(conv.messages) ? conv.messages : [];
  let maxMsgMs = 0;
  for (let i = 0; i < msgs.length; i += 1) {
    const ms = getMessageTimestampMs(msgs[i]);
    if (ms > maxMsgMs) maxMsgMs = ms;
  }
  if (maxMsgMs > 0) return maxMsgMs;

  const ext = conv as Partial<ChatBotConversation> & {
    lastActivityAt?: unknown;
    lastMessageAt?: unknown;
    lastMessage?: { timestamp?: unknown; createdAt?: unknown };
  };
  return (
    parseInboxTimestampMs(ext.lastActivityAt) ||
    parseInboxTimestampMs(ext.lastMessageAt) ||
    parseInboxTimestampMs(ext.lastMessage?.timestamp) ||
    parseInboxTimestampMs(ext.lastMessage?.createdAt) ||
    parseInboxTimestampMs(conv.updatedAt) ||
    parseInboxTimestampMs(conv.createdAt) ||
    0
  );
}

export function resolveConversationLastActivityAt(
  conv?: Partial<ChatBotConversation> | null
): string {
  const ms = resolveConversationLastActivityMs(conv);
  return ms > 0 ? new Date(ms).toISOString() : '';
}

export function isMessageFromCustomer(msg?: Partial<ChatBotMessage> | null): boolean {
  if (!msg) return false;
  const anyM = msg as Partial<ChatBotMessage> & { eventType?: string; role?: string };
  if (anyM.eventType === 'human_reply' || anyM.eventType === 'merchant_reply') return false;
  if (msg.sourceBot === 'xadik_human') return false;
  if (msg.senderType === 'staff' || msg.senderType === 'ai') return false;
  if (msg.sender === 'staff' || msg.sender === 'bot') return false;
  const role = String(anyM.role || '').trim().toLowerCase();
  if (role === 'assistant' || role === 'bot' || role === 'ai' || role === 'staff' || role === 'admin') {
    return false;
  }
  return msg.sender === 'customer' || !msg.sender;
}

/**
 * Unanswered ("উত্তর বাকি"): true iff the chronological last message in the thread
 * was sent by the customer and no staff/AI reply follows it.
 */
export function isConversationUnanswered(conv?: Partial<ChatBotConversation> | null): boolean {
  const last = getConversationLastMessage(conv);
  if (!last) return false;
  return isMessageFromCustomer(last);
}

function getDhakaDayIndex(epochMs: number): number {
  return Math.floor((epochMs + DHAKA_OFFSET_MS) / DAY_MS);
}

export function isConversationTodayDhaka(
  conv?: Partial<ChatBotConversation> | null,
  nowMs: number = getCalibratedNowMs()
): boolean {
  const actMs = resolveConversationLastActivityMs(conv);
  if (actMs <= 0) return false;
  return getDhakaDayIndex(actMs) === getDhakaDayIndex(nowMs);
}

export function isConversationHumanNeededSafe(conv: Partial<ChatBotConversation>): boolean {
  return (
    !conv.humanTakeover &&
    (conv.humanRequested === true || (conv.outcome === 'agent_handoff' && conv.humanRequested !== false))
  );
}

export function isConversationHumanHandling(conv: Partial<ChatBotConversation>): boolean {
  return Boolean(conv.humanTakeover) || isConversationHumanNeededSafe(conv);
}

export function isConversationAiHandling(conv: Partial<ChatBotConversation>): boolean {
  return !isConversationHumanHandling(conv) && conv.aiEnabled !== false;
}

/**
 * Formats an epoch timestamp (ms or ISO/Timestamp input) in clean Messenger-style Asia/Dhaka format:
 * - Today: `7:14 PM`
 * - Yesterday: `গতকাল`
 * - 2–6 days ago: short Bangla weekday (`রবি`, `সোম`, `মঙ্গল`, `বুধ`, `বৃহঃ`, `শুক্র`, `শনি`)
 * - Older: Bangla date (`১ জানু` or `২৫ ডিসে ২০২৬` if previous year)
 */
export function formatMessengerInboxTime(
  input: unknown,
  nowMs: number = getCalibratedNowMs()
): string {
  const ms = parseInboxTimestampMs(input);
  if (ms <= 0) return '';

  const actDayIdx = getDhakaDayIndex(ms);
  const nowDayIdx = getDhakaDayIndex(nowMs);
  const dayDiff = nowDayIdx - actDayIdx;

  if (dayDiff === 0) {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Dhaka',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(new Date(ms));
    } catch {
      const d = new Date(ms + DHAKA_OFFSET_MS);
      const h24 = d.getUTCHours();
      const mins = String(d.getUTCMinutes()).padStart(2, '0');
      const ampm = h24 >= 12 ? 'PM' : 'AM';
      const h12 = h24 % 12 || 12;
      return `${h12}:${mins} ${ampm}`;
    }
  }

  if (dayDiff === 1) return 'গতকাল';

  const dhakaDate = new Date(ms + DHAKA_OFFSET_MS);
  if (dayDiff >= 2 && dayDiff <= 6) {
    return BANGLA_WEEKDAYS_SHORT[dhakaDate.getUTCDay()] || 'গত সপ্তাহ';
  }

  const nowDhakaYear = new Date(nowMs + DHAKA_OFFSET_MS).getUTCFullYear();
  const msgYear = dhakaDate.getUTCFullYear();
  const msgMonth = BANGLA_MONTHS_SHORT[dhakaDate.getUTCMonth()] || '';
  const msgDay = toBnDigits(dhakaDate.getUTCDate());
  if (msgYear !== nowDhakaYear) {
    return `${msgDay} ${msgMonth} ${toBnDigits(msgYear)}`;
  }
  return `${msgDay} ${msgMonth}`;
}

function getReadableSortName(conv: ChatBotConversation): string {
  const raw = resolveCustomerDisplayName(conv).trim();
  if (!isGenericCustomerName(raw)) return raw;
  return raw || String(conv.id || '');
}

/**
 * Deterministic comparator for all 5 Messenger-style sort options.
 * Comments must be filtered out before sorting inbox lists.
 */
export function sortInboxConversations(
  convs: ChatBotConversation[],
  sortKey: InboxSortKey = 'newest'
): ChatBotConversation[] {
  return [...convs].sort((a, b) => {
    const aMs = resolveConversationLastActivityMs(a);
    const bMs = resolveConversationLastActivityMs(b);
    const idTie = String(a.id || '').localeCompare(String(b.id || ''));

    switch (sortKey) {
      case 'oldest': {
        // Put missing/unparseable timestamps at bottom so broken records never jump to top
        if (aMs === 0 && bMs === 0) return idTie;
        if (aMs === 0) return 1;
        if (bMs === 0) return -1;
        if (aMs !== bMs) return aMs - bMs;
        return idTie;
      }

      case 'unread_first': {
        const aUnread = (a.unreadCount || 0) > 0 ? 1 : 0;
        const bUnread = (b.unreadCount || 0) > 0 ? 1 : 0;
        if (aUnread !== bUnread) return bUnread - aUnread;
        if (aMs !== bMs) return bMs - aMs;
        return idTie;
      }

      case 'unanswered_first': {
        const aUnans = isConversationUnanswered(a) ? 1 : 0;
        const bUnans = isConversationUnanswered(b) ? 1 : 0;
        if (aUnans !== bUnans) return bUnans - aUnans;
        if (aMs !== bMs) return bMs - aMs;
        return idTie;
      }

      case 'name_az': {
        const aName = getReadableSortName(a);
        const bName = getReadableSortName(b);
        const cmp = aName.localeCompare(bName, ['bn', 'en'], { sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        if (aMs !== bMs) return bMs - aMs;
        return idTie;
      }

      case 'newest':
      default: {
        if (aMs !== bMs) return bMs - aMs;
        return idTie;
      }
    }
  });
}

export function computeExtendedInboxFilterCounts(
  convs: ChatBotConversation[],
  nowMs: number = getCalibratedNowMs()
): InboxExtendedFilterCounts {
  let unread = 0;
  let unanswered = 0;
  let today = 0;
  let aiActive = 0;
  let humanNeeded = 0;
  let humanTakeover = 0;

  // Exclude comments defensively even if caller passes mixed array
  const msgConvs = convs.filter((c) => resolveConversationChannel(c) !== 'comments');

  for (const c of msgConvs) {
    if ((c.unreadCount || 0) > 0) unread += 1;
    if (isConversationUnanswered(c)) unanswered += 1;
    if (isConversationTodayDhaka(c, nowMs)) today += 1;
    if (c.humanTakeover) humanTakeover += 1;
    else if (isConversationHumanNeededSafe(c)) humanNeeded += 1;
    if (isConversationAiHandling(c)) aiActive += 1;
  }

  return {
    all: msgConvs.length,
    unread,
    unanswered,
    today,
    ai_active: aiActive,
    human: humanTakeover + humanNeeded,
    human_needed: humanNeeded,
    human_takeover: humanTakeover,
  };
}

export interface InboxPreviewResult {
  prefix: string;
  text: string;
  mediaKind: 'voice' | 'photo' | 'file' | 'product' | 'none';
  isStaff: boolean;
  isAi: boolean;
}

export function getInboxConversationPreview(conv: ChatBotConversation): InboxPreviewResult {
  const last = getConversationLastMessage(conv);
  if (!last) {
    return {
      prefix: '',
      text: 'কোনো মেসেজ নেই',
      mediaKind: 'none',
      isStaff: false,
      isAi: false,
    };
  }

  const anyLast = last as ChatBotMessage & {
    eventType?: string;
    fileUrl?: string;
    filename?: string;
    mediaUrl?: string;
    mediaType?: string;
    attachments?: Array<{ type?: string; url?: string; name?: string }>;
  };

  const isStaff =
    last.senderType === 'staff' ||
    last.sender === 'staff' ||
    anyLast.eventType === 'human_reply' ||
    anyLast.eventType === 'merchant_reply' ||
    last.sourceBot === 'xadik_human';
  const isAi = !isStaff && (last.senderType === 'ai' || last.sender === 'bot');

  const prefix = isStaff ? 'আপনি: ' : isAi ? 'AI: ' : '';

  const previewMedia = resolveMessagePreviewMedia(last, resolveConversationChannel(conv));
  if (previewMedia.kind === 'voice' || previewMedia.kind === 'photo') {
    return {
      prefix,
      text: previewMedia.cleanText,
      mediaKind: previewMedia.kind,
      isStaff,
      isAi,
    };
  }

  const hasFileAttachment =
    Boolean(anyLast.fileUrl) ||
    (Boolean(anyLast.mediaUrl) && String(anyLast.mediaType || '').toLowerCase() !== 'image') ||
    (Array.isArray(anyLast.attachments) &&
      anyLast.attachments.some((a) => a && a.type !== 'image' && a.type !== 'audio'));

  if (hasFileAttachment) {
    const fileLabel =
      String(anyLast.filename || '').trim() ||
      (previewMedia.cleanText && previewMedia.cleanText !== 'মেসেজ' ? previewMedia.cleanText : 'ফাইল');
    return {
      prefix,
      text: fileLabel,
      mediaKind: 'file',
      isStaff,
      isAi,
    };
  }

  const cards =
    (Array.isArray(last.productCards) && last.productCards.length > 0 && last.productCards) ||
    (Array.isArray(last.suggestedProducts) && last.suggestedProducts.length > 0 && last.suggestedProducts) ||
    null;
  if (cards && cards[0]?.name) {
    const cleanTxt =
      previewMedia.cleanText && previewMedia.cleanText !== 'মেসেজ'
        ? previewMedia.cleanText
        : cards[0].name;
    return {
      prefix,
      text: cleanTxt.includes(cards[0].name) ? cleanTxt : `${cards[0].name} — ${cleanTxt}`,
      mediaKind: 'product',
      isStaff,
      isAi,
    };
  }

  return {
    prefix,
    text: previewMedia.cleanText,
    mediaKind: 'none',
    isStaff,
    isAi,
  };
}

export function getInboxEmptyStateContent(params: {
  filter: InboxFilterKey;
  search?: string;
  channelLabelBn?: string;
}): { title: string; subtitle: string; showReset: boolean } {
  const hasSearch = Boolean(params.search && params.search.trim());
  if (hasSearch) {
    return {
      title: 'খোঁজ অনুযায়ী কোনো চ্যাট মেলেনি',
      subtitle: 'অন্য নাম, ফোন নম্বর বা মেসেজ লিখে খুঁজে দেখুন।',
      showReset: true,
    };
  }

  switch (params.filter) {
    case 'unread':
      return {
        title: 'সব মেসেজ পড়া হয়ে গেছে',
        subtitle: 'এই মুহূর্তে কোনো অপঠিত চ্যাট বাকি নেই।',
        showReset: true,
      };
    case 'unanswered':
      return {
        title: 'উত্তর বাকি এমন কোনো চ্যাট নেই',
        subtitle: 'সকল ক্রেতার সর্বশেষ মেসেজের উত্তর দেওয়া হয়েছে।',
        showReset: true,
      };
    case 'today':
      return {
        title: 'আজ এখনো কোনো চ্যাট আসেনি',
        subtitle: 'আজকের নতুন মেসেজ এলে সাথে সাথেই এখানে দেখা যাবে।',
        showReset: true,
      };
    case 'ai_active':
      return {
        title: 'AI সক্রিয় কোনো চ্যাট নেই',
        subtitle: 'বর্তমানে AI-পরিচালিত কোনো সক্রিয় থ্রেড পাওয়া যায়নি।',
        showReset: true,
      };
    case 'human':
      return {
        title: 'নিজে হ্যান্ডেল করা কোনো চ্যাট নেই',
        subtitle: 'কোনো চ্যাটে "নিজে হ্যান্ডেল করুন" চালু করলে এখানে দেখাবে।',
        showReset: true,
      };
    case 'all':
    default:
      return {
        title: params.channelLabelBn && params.channelLabelBn !== 'সব'
          ? `${params.channelLabelBn}-এ এখনো কোনো মেসেজ নেই`
          : 'কোনো কথোপকথন নেই',
        subtitle: 'স্টোরফ্রন্ট বা মেসেঞ্জার থেকে ক্রেতা মেসেজ পাঠালে এখানে লাইভ দেখা যাবে।',
        showReset: Boolean(params.channelLabelBn && params.channelLabelBn !== 'সব'),
      };
  }
}

export function loadPersistedInboxSortKey(staffScope?: string | null): InboxSortKey {
  if (typeof window === 'undefined') return 'newest';
  const scope = String(staffScope || 'default').trim() || 'default';
  try {
    const raw =
      window.localStorage.getItem(`${INBOX_SORT_STORAGE_PREFIX}:${scope}`) ||
      window.localStorage.getItem(INBOX_SORT_STORAGE_PREFIX);
    if (raw && VALID_SORT_KEYS.has(raw)) return raw as InboxSortKey;
  } catch {
    // ignore storage errors
  }
  return 'newest';
}

export function savePersistedInboxSortKey(
  sortKey: InboxSortKey,
  staffScope?: string | null
): void {
  if (typeof window === 'undefined') return;
  const scope = String(staffScope || 'default').trim() || 'default';
  try {
    window.localStorage.setItem(`${INBOX_SORT_STORAGE_PREFIX}:${scope}`, sortKey);
    window.localStorage.setItem(INBOX_SORT_STORAGE_PREFIX, sortKey);
  } catch {
    // ignore storage errors
  }
}

export function loadPersistedInboxFilterKey(staffScope?: string | null): InboxFilterKey {
  if (typeof window === 'undefined') return 'all';
  const scope = String(staffScope || 'default').trim() || 'default';
  try {
    const raw =
      window.localStorage.getItem(`${INBOX_FILTER_STORAGE_PREFIX}:${scope}`) ||
      window.localStorage.getItem(INBOX_FILTER_STORAGE_PREFIX);
    if (raw && VALID_FILTER_KEYS.has(raw)) return raw as InboxFilterKey;
  } catch {
    // ignore storage errors
  }
  return 'all';
}

export function savePersistedInboxFilterKey(
  filterKey: InboxFilterKey,
  staffScope?: string | null
): void {
  if (typeof window === 'undefined') return;
  const scope = String(staffScope || 'default').trim() || 'default';
  try {
    window.localStorage.setItem(`${INBOX_FILTER_STORAGE_PREFIX}:${scope}`, filterKey);
    window.localStorage.setItem(INBOX_FILTER_STORAGE_PREFIX, filterKey);
  } catch {
    // ignore storage errors
  }
}
