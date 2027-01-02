import type { ChatBotConversation, ChatBotMessage } from '../types';
import {
  formatRelativeLastSeenBn,
  resolveCustomerPresence,
} from './inboxPresenceAndTime.ts';
import { parseInboxTimestampMs } from './inboxSortFilterHelpers.ts';

export const TYPING_TTL_MS = 5_000;
export const TYPING_THROTTLE_MS = 1_800;

export type TypingActor = 'customer' | 'staff';

export interface TypingStateLike {
  customerTyping?: boolean;
  customerTypingAt?: string | number | null;
  staffTyping?: boolean;
  staffTypingAt?: string | number | null;
  messages?: ChatBotMessage[];
}

function getLatestActorMessageMs(
  messages: ChatBotMessage[] | undefined,
  actor: TypingActor
): number {
  if (!Array.isArray(messages) || messages.length === 0) return 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (!m) continue;
    const isCustomerMsg = m.sender === 'customer' || m.senderType === 'customer';
    const isStaffMsg = m.sender === 'staff' || m.senderType === 'staff';
    if (actor === 'customer' && !isCustomerMsg) continue;
    if (actor === 'staff' && !isStaffMsg) continue;
    const ms = parseInboxTimestampMs((m as any).rawTimestamp || m.timestamp);
    if (ms > 0) return ms;
  }
  return 0;
}

/**
 * Honest typing indicator check:
 * - Never fakes typing when no signal exists.
 * - Expires automatically after TYPING_TTL_MS (5s).
 * - Clears immediately if that actor already sent a message at or after typingAt.
 */
export function isTypingSignalActive(
  convOrState?: TypingStateLike | Partial<ChatBotConversation> | null,
  actor: TypingActor = 'customer',
  nowMs: number = Date.now()
): boolean {
  if (!convOrState) return false;
  const anyState = convOrState as Record<string, any>;
  const flag = actor === 'customer' ? anyState.customerTyping : anyState.staffTyping;
  const rawAt = actor === 'customer' ? anyState.customerTypingAt : anyState.staffTypingAt;

  if (flag === false) return false;
  if (flag !== true && rawAt == null) return false;

  const typingAtMs = parseInboxTimestampMs(rawAt);
  if (typingAtMs <= 0) {
    // Explicit boolean true without timestamp is only honored if explicitly true
    // (never infer true without timestamp if boolean wasn't true).
    return flag === true && rawAt == null;
  }

  const ageMs = nowMs - typingAtMs;
  if (ageMs > TYPING_TTL_MS || ageMs < -30_000) {
    return false;
  }

  const latestActorMsgMs = getLatestActorMessageMs(convOrState.messages, actor);
  if (latestActorMsgMs > 0 && latestActorMsgMs >= typingAtMs) {
    return false;
  }

  return true;
}

/**
 * Computes milliseconds until the soonest active typing indicator expires (for precision timer scheduling).
 */
export function getNextTypingExpiryDelayMs(
  convs: Array<TypingStateLike | Partial<ChatBotConversation>>,
  nowMs: number = Date.now()
): number | null {
  let minDelay: number | null = null;
  for (const c of convs || []) {
    if (!c) continue;
    for (const actor of ['customer', 'staff'] as const) {
      if (!isTypingSignalActive(c, actor, nowMs)) continue;
      const anyC = c as Record<string, any>;
      const typingAtMs = parseInboxTimestampMs(
        actor === 'customer' ? anyC.customerTypingAt : anyC.staffTypingAt
      );
      if (typingAtMs <= 0) continue;
      const remaining = Math.max(50, typingAtMs + TYPING_TTL_MS - nowMs + 30);
      if (minDelay === null || remaining < minDelay) {
        minDelay = remaining;
      }
    }
  }
  return minDelay;
}

/**
 * Merges customer/staff typing fields between local and remote copies, keeping the fresher state.
 */
export function mergeTypingFields(
  prev?: Partial<ChatBotConversation> | null,
  next?: Partial<ChatBotConversation> | null
): Pick<
  ChatBotConversation,
  'customerTyping' | 'customerTypingAt' | 'staffTyping' | 'staffTypingAt' | 'aiGenerating'
> {
  const pickActor = (actor: TypingActor) => {
    const flagKey = actor === 'customer' ? 'customerTyping' : 'staffTyping';
    const atKey = actor === 'customer' ? 'customerTypingAt' : 'staffTypingAt';
    const pAt = parseInboxTimestampMs((prev as any)?.[atKey]);
    const nAt = parseInboxTimestampMs((next as any)?.[atKey]);
    const pFlag = (prev as any)?.[flagKey];
    const nFlag = (next as any)?.[flagKey];

    if (nAt > pAt) {
      return { flag: typeof nFlag === 'boolean' ? nFlag : undefined, at: (next as any)?.[atKey] };
    }
    if (pAt > nAt) {
      return { flag: typeof pFlag === 'boolean' ? pFlag : undefined, at: (prev as any)?.[atKey] };
    }
    // Equal or missing timestamps: prefer explicit false (stop signal) or defined value
    if (nFlag === false || pFlag === false) {
      return { flag: false, at: (next as any)?.[atKey] ?? (prev as any)?.[atKey] };
    }
    return {
      flag: typeof nFlag === 'boolean' ? nFlag : typeof pFlag === 'boolean' ? pFlag : undefined,
      at: (next as any)?.[atKey] ?? (prev as any)?.[atKey],
    };
  };

  const cState = pickActor('customer');
  const sState = pickActor('staff');
  const aiGen =
    typeof next?.aiGenerating === 'boolean'
      ? next.aiGenerating
      : typeof prev?.aiGenerating === 'boolean'
        ? prev.aiGenerating
        : undefined;

  return {
    ...(cState.flag !== undefined ? { customerTyping: cState.flag } : {}),
    ...(cState.at !== undefined ? { customerTypingAt: cState.at } : {}),
    ...(sState.flag !== undefined ? { staffTyping: sState.flag } : {}),
    ...(sState.at !== undefined ? { staffTypingAt: sState.at } : {}),
    ...(aiGen !== undefined ? { aiGenerating: aiGen } : {}),
  };
}

/**
 * Resolves honest single-line presence text for the admin thread header under customer name:
 * - Active within 5m: "সক্রিয় এখন"
 * - Otherwise with real lastSeen: "শেষ সক্রিয় ... আগে"
 * - No real presence signal: "" (never fake)
 */
export function resolveThreadHeaderPresenceText(
  conv?: Partial<ChatBotConversation> | null,
  nowMs: number = Date.now()
): string {
  const presence = resolveCustomerPresence(conv, nowMs);
  if (presence.isActive) {
    return 'সক্রিয় এখন';
  }
  if (presence.lastSeenMs && presence.lastSeenMs > 0) {
    const diffMs = Math.max(0, nowMs - presence.lastSeenMs);
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 1) {
      return 'শেষ সক্রিয় ১ মিনিট আগে';
    }
    return formatRelativeLastSeenBn(diffMs);
  }
  return '';
}
