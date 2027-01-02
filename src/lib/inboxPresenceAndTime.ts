import type { ChatBotConversation, ChatBotMessage } from '../types';
import {
  resolveConversationChannel,
  type InboxChannelKey,
} from './chatBotChannelHelpers.ts';
import { parseInboxTimestampMs } from './inboxSortFilterHelpers.ts';
import { toBanglaDigits } from '../utils/formatters.ts';

export const ACTIVE_PRESENCE_WINDOW_MS = 5 * 60 * 1000;
export const MESSAGE_TIME_GROUP_GAP_MS = 10 * 60 * 1000;

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const BN_MONTHS_SHORT = [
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

export interface CustomerPresenceState {
  isActive: boolean;
  lastSeenMs: number | null;
  tooltipBn: string;
}

function getDhakaDateParts(ms: number): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dayKey: string;
} {
  const shifted = new Date(ms + DHAKA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const dayKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, hour, minute, dayKey };
}

function formatDhakaClockBn(ms: number): string {
  const { hour, minute } = getDhakaDateParts(ms);
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return `${toBanglaDigits(hh)}:${toBanglaDigits(mm)}`;
}

export function formatRelativeLastSeenBn(diffMs: number): string {
  const safeDiff = Math.max(0, diffMs);
  const mins = Math.floor(safeDiff / 60_000);
  if (mins < 1) return 'এইমাত্র';
  if (mins < 60) return `শেষ সক্রিয় ${toBanglaDigits(mins)} মিনিট আগে`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `শেষ সক্রিয় ${toBanglaDigits(hours)} ঘণ্টা আগে`;
  const days = Math.floor(hours / 24);
  return `শেষ সক্রিয় ${toBanglaDigits(days)} দিন আগে`;
}

/**
 * Resolves honest customer presence from real conversation fields only.
 * Never fakes active status: if no presence / customer-activity timestamp exists,
 * returns isActive: false and lastSeenMs: null.
 */
export function resolveCustomerPresence(
  conv?: Partial<ChatBotConversation> | null,
  nowMs: number = Date.now()
): CustomerPresenceState {
  if (!conv) return { isActive: false, lastSeenMs: null, tooltipBn: '' };

  const anyConv = conv as Record<string, any>;
  const presenceObj = anyConv.presence && typeof anyConv.presence === 'object' ? anyConv.presence : null;

  const explicitOnline: boolean | undefined =
    typeof presenceObj?.isOnline === 'boolean'
      ? presenceObj.isOnline
      : typeof anyConv.isOnline === 'boolean'
        ? anyConv.isOnline
        : undefined;

  const candidateTimestamps = [
    presenceObj?.lastSeenAt,
    presenceObj?.lastSeen,
    anyConv.lastSeenAt,
    anyConv.lastSeen,
    anyConv.presenceAt,
    anyConv.customerLastSeenAt,
    anyConv.lastCustomerMessageAt,
    anyConv.lastInboundAt,
  ];

  let bestMs = 0;
  for (const raw of candidateTimestamps) {
    const ms = parseInboxTimestampMs(raw);
    if (ms > bestMs) bestMs = ms;
  }

  // Fallback to real latest customer message timestamp only (never staff/bot replies)
  if (bestMs === 0 && Array.isArray(conv.messages)) {
    for (let i = conv.messages.length - 1; i >= 0; i -= 1) {
      const m = conv.messages[i];
      if (!m || m.sender !== 'customer') continue;
      const ms = parseInboxTimestampMs(m.timestamp);
      if (ms > bestMs) {
        bestMs = ms;
      }
      break;
    }
  }

  // Explicitly offline always overrides recency
  if (explicitOnline === false) {
    return {
      isActive: false,
      lastSeenMs: bestMs > 0 ? bestMs : null,
      tooltipBn: bestMs > 0 ? formatRelativeLastSeenBn(nowMs - bestMs) : '',
    };
  }

  if (bestMs > 0) {
    const diffMs = nowMs - bestMs;
    // Guard against far-future skewed clocks (>5m ahead treated cautiously)
    if (diffMs >= -5 * 60_000 && diffMs <= ACTIVE_PRESENCE_WINDOW_MS) {
      return {
        isActive: true,
        lastSeenMs: bestMs,
        tooltipBn: 'সক্রিয়',
      };
    }
    return {
      isActive: false,
      lastSeenMs: bestMs,
      tooltipBn: formatRelativeLastSeenBn(diffMs),
    };
  }

  // Explicit isOnline === true from trusted Worker heartbeat without timestamp
  if (explicitOnline === true) {
    return {
      isActive: true,
      lastSeenMs: null,
      tooltipBn: 'সক্রিয়',
    };
  }

  // No presence data = no dot
  return {
    isActive: false,
    lastSeenMs: null,
    tooltipBn: '',
  };
}

export function computeActiveChannelsMap(
  conversations: Array<Partial<ChatBotConversation>>,
  nowMs: number = Date.now()
): Record<InboxChannelKey, number> {
  const counts: Record<InboxChannelKey, number> = {
    all: 0,
    website: 0,
    messenger: 0,
    whatsapp: 0,
    instagram: 0,
    tiktok: 0,
    comments: 0,
    other: 0,
  };
  for (const c of conversations || []) {
    if (!c) continue;
    const ch = resolveConversationChannel(c);
    if (ch === 'comments') continue;
    const presence = resolveCustomerPresence(c, nowMs);
    if (!presence.isActive) continue;
    counts[ch] = (counts[ch] || 0) + 1;
    counts.all += 1;
  }
  return counts;
}

/**
 * Formats a compact Bangla Messenger-style divider timestamp in Asia/Dhaka time:
 * - Today: "আজ ১০:১৫"
 * - Yesterday: "গতকাল ১০:১৫"
 * - Older: "২ জানু ১০:১৫"
 */
export function formatMessageGroupDividerLabel(
  tsMs: number,
  nowMs: number = Date.now()
): string {
  if (!Number.isFinite(tsMs) || tsMs <= 0) return '';
  const msgParts = getDhakaDateParts(tsMs);
  const nowParts = getDhakaDateParts(nowMs);
  const clock = formatDhakaClockBn(tsMs);

  if (msgParts.dayKey === nowParts.dayKey) {
    return `আজ ${clock}`;
  }

  const yesterdayParts = getDhakaDateParts(nowMs - DAY_MS);
  if (msgParts.dayKey === yesterdayParts.dayKey) {
    return `গতকাল ${clock}`;
  }

  const dayBn = toBanglaDigits(msgParts.day);
  const monthBn = BN_MONTHS_SHORT[msgParts.month] || '';
  if (msgParts.year !== nowParts.year) {
    return `${dayBn} ${monthBn} ${toBanglaDigits(msgParts.year)} ${clock}`.trim();
  }
  return `${dayBn} ${monthBn} ${clock}`.trim();
}

export interface MessageTimeGroupMeta {
  showDividerAbove: boolean;
  dividerLabel: string;
  exactTimeLabel: string;
  groupIndex: number;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
}

/**
 * Computes Messenger-style time grouping across an ordered message list.
 * Starts a new group (with centered divider above) when:
 * - first message in thread
 * - new calendar day (Asia/Dhaka)
 * - gap >= 10 minutes from previous message
 */
export function computeMessageTimeGroups(
  messages: Array<Pick<ChatBotMessage, 'timestamp'>>,
  nowMs: number = Date.now()
): MessageTimeGroupMeta[] {
  const result: MessageTimeGroupMeta[] = [];
  let prevMs = 0;
  let prevDayKey = '';
  let groupIndex = -1;

  for (let i = 0; i < messages.length; i += 1) {
    const currMs = parseInboxTimestampMs(messages[i]?.timestamp);
    const currDayKey = currMs > 0 ? getDhakaDateParts(currMs).dayKey : prevDayKey;
    const isNewDay = Boolean(currDayKey && prevDayKey && currDayKey !== prevDayKey);
    const isGapLarge = Boolean(
      currMs > 0 && prevMs > 0 && currMs - prevMs >= MESSAGE_TIME_GROUP_GAP_MS
    );
    const showDividerAbove = i === 0 || isNewDay || isGapLarge;

    if (showDividerAbove) {
      groupIndex += 1;
    }

    const label = currMs > 0 ? formatMessageGroupDividerLabel(currMs, nowMs) : '';
    result.push({
      showDividerAbove,
      dividerLabel: showDividerAbove ? label : '',
      exactTimeLabel: label,
      groupIndex: Math.max(0, groupIndex),
      isFirstInGroup: showDividerAbove,
      isLastInGroup: true,
    });

    if (i > 0 && !showDividerAbove) {
      result[i - 1].isLastInGroup = false;
    }

    if (currMs > 0) {
      prevMs = currMs;
      prevDayKey = currDayKey;
    }
  }

  return result;
}
