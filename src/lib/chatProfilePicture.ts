import type { ChatBotConversation, ChatBotMessage } from '../types';

export const PROFILE_PICTURE_FIELD_PRIORITY = [
  'profilePictureUrl',
  'customerProfilePic',
  'commenterProfilePic',
  'profilePicUrl',
  'avatarUrl',
  'customerAvatarUrl',
  'senderAvatarUrl',
  'profile_picture_url',
  'profile_picture',
  'pictureUrl',
] as const;

const NESTED_OBJECT_PICTURE_FIELDS = [
  'profilePicture',
  'profilePic',
  'avatar',
  'customerAvatar',
  'senderAvatar',
  'picture',
] as const;

/**
 * Validates that a candidate value is a clean http:// or https:// image URL.
 * Accepts string URLs as well as nested `{ url }` / `{ data: { url } }` shapes.
 * Empty strings, null/undefined, "null"/"undefined", and non-http(s) schemes are treated as no picture.
 */
export function extractValidHttpUrl(value: unknown, depth = 0): string | undefined {
  if (value === null || value === undefined || depth > 2) return undefined;

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const low = trimmed.toLowerCase();
    if (low === 'null' || low === 'undefined' || low === 'none' || low === 'n/a') {
      return undefined;
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      return undefined;
    }
    try {
      const parsed = new URL(trimmed);
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname)) {
        return trimmed;
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  if (typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    for (const key of ['url', 'src', 'href', 'pictureUrl', 'profilePictureUrl', 'data']) {
      if (obj[key] !== undefined && obj[key] !== null) {
        const hit = extractValidHttpUrl(obj[key], depth + 1);
        if (hit) return hit;
      }
    }
  }

  return undefined;
}

/**
 * Resolves the first valid http(s) profile picture URL from any single conversation or message record
 * strictly following the priority field contract.
 */
export function resolveProfilePictureFromRecord(record: unknown): string | undefined {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return undefined;
  const rec = record as Record<string, unknown>;

  for (const field of PROFILE_PICTURE_FIELD_PRIORITY) {
    const url = extractValidHttpUrl(rec[field]);
    if (url) return url;
  }

  for (const field of NESTED_OBJECT_PICTURE_FIELDS) {
    const url = extractValidHttpUrl(rec[field]);
    if (url) return url;
  }

  if (rec.from && typeof rec.from === 'object') {
    const nestedFrom = resolveProfilePictureFromRecord(rec.from);
    if (nestedFrom) return nestedFrom;
  }

  if (rec.senderProfile && typeof rec.senderProfile === 'object') {
    const nestedSender = resolveProfilePictureFromRecord(rec.senderProfile);
    if (nestedSender) return nestedSender;
  }

  return undefined;
}

/**
 * Resolves the customer's best valid profile picture URL from a conversation:
 * 1) Conversation-level priority fields
 * 2) Latest incoming customer messages (if backend attached senderAvatarUrl / profilePictureUrl on a message)
 * 3) Optional fallback previous conversation record (so thinner poll updates never drop a known photo)
 */
export function resolveConversationProfilePicture(
  conv?: Partial<ChatBotConversation> | Record<string, unknown> | null,
  fallbackPrev?: Partial<ChatBotConversation> | Record<string, unknown> | null
): string | undefined {
  const direct = resolveProfilePictureFromRecord(conv);
  if (direct) return direct;

  const inspectCustomerMessages = (
    target?: Partial<ChatBotConversation> | Record<string, unknown> | null
  ): string | undefined => {
    const msgs = target && typeof target === 'object' ? (target as Partial<ChatBotConversation>).messages : undefined;
    if (!Array.isArray(msgs) || msgs.length === 0) return undefined;
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      const m = msgs[i];
      if (!m) continue;
      if (m.sender !== 'customer' && m.senderType !== 'customer') continue;
      const fromMsg = resolveProfilePictureFromRecord(m);
      if (fromMsg) return fromMsg;
    }
    return undefined;
  };

  const fromMsg = inspectCustomerMessages(conv);
  if (fromMsg) return fromMsg;

  if (fallbackPrev) {
    const fromPrev = resolveProfilePictureFromRecord(fallbackPrev);
    if (fromPrev) return fromPrev;
    const fromPrevMsg = inspectCustomerMessages(fallbackPrev);
    if (fromPrevMsg) return fromPrevMsg;
  }

  return undefined;
}

/**
 * Resolves avatar URL for an incoming customer message bubble:
 * checks message-level fields first, then falls back to conversation-level photo.
 */
export function resolveMessageProfilePicture(
  msg?: Partial<ChatBotMessage> | Record<string, unknown> | null,
  conv?: Partial<ChatBotConversation> | Record<string, unknown> | null
): string | undefined {
  const directMsg = resolveProfilePictureFromRecord(msg);
  if (directMsg) return directMsg;
  return resolveConversationProfilePicture(conv);
}

/**
 * Normalizes a conversation object so canonical `profilePictureUrl` is populated whenever
 * any supported field exists (on conversation, messages, or fallback previous record),
 * and strips invalid/empty placeholder strings like "" or "null".
 * Never touches unreadCount or timestamps.
 */
export function normalizeConversationProfilePicture<T extends Partial<ChatBotConversation>>(
  conv: T,
  fallbackPrev?: Partial<ChatBotConversation> | null
): T {
  const best = resolveConversationProfilePicture(conv, fallbackPrev);
  if (best) {
    if (conv.profilePictureUrl === best) return conv;
    return {
      ...conv,
      profilePictureUrl: best,
    };
  }
  if (conv.profilePictureUrl !== undefined) {
    const next = { ...conv };
    delete (next as Record<string, unknown>).profilePictureUrl;
    return next;
  }
  return conv;
}

/**
 * Picks the best profile picture URL across multiple candidate conversation/message objects in order.
 */
export function pickBestProfilePictureUrl(
  ...candidates: Array<Partial<ChatBotConversation> | Partial<ChatBotMessage> | Record<string, unknown> | string | null | undefined>
): string | undefined {
  for (const cand of candidates) {
    if (!cand) continue;
    if (typeof cand === 'string') {
      const valid = extractValidHttpUrl(cand);
      if (valid) return valid;
      continue;
    }
    const convOrRec = resolveConversationProfilePicture(cand as Partial<ChatBotConversation>);
    if (convOrRec) return convOrRec;
  }
  return undefined;
}
