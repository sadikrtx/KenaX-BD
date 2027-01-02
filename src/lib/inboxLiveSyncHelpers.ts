import type { ChatBotMessage } from '../types';

export type InboxLiveConnectionState = 'live' | 'connecting';

export interface InboxLiveIndicator {
  state: InboxLiveConnectionState;
  label: string;
  detail: string;
}

const DELIVERY_STATUS_RANK: Record<string, number> = {
  queued: 0,
  pending: 1,
  sending: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  seen: 4,
  failed: 5,
};

export function resolveInboxLiveIndicator(input: {
  isOnline: boolean;
  hasSyncedOnce: boolean;
  isCatchingUp: boolean;
  consecutiveErrors: number;
  lastSyncedAtMs?: number | null;
  waListenerLive?: boolean;
}): InboxLiveIndicator {
  if (!input.isOnline) {
    return {
      state: 'connecting',
      label: 'সংযোগ হচ্ছে',
      detail: 'ইন্টারনেট সংযোগ বিচ্ছিন্ন — পুনরায় সংযুক্ত হলে আপডেট হবে',
    };
  }
  if (input.consecutiveErrors > 0) {
    return {
      state: 'connecting',
      label: 'সংযোগ হচ্ছে',
      detail: 'লাইভ সিঙ্ক পুনরায় চেষ্টা করছে…',
    };
  }
  if (input.isCatchingUp || (!input.hasSyncedOnce && !input.waListenerLive)) {
    return {
      state: 'connecting',
      label: 'সংযোগ হচ্ছে',
      detail: 'নতুন মেসেজ আনা হচ্ছে…',
    };
  }
  return {
    state: 'live',
    label: 'লাইভ',
    detail: 'নতুন মেসেজ ও রিপ্লাই স্বয়ংক্রিয়ভাবে আসছে',
  };
}

/**
 * Self-scheduling live poll delay:
 * - Returns null when tab is hidden or browser is offline (paused, catch-up fires on return).
 * - Fast 3s cadence when healthy & visible so Messenger/website/comment messages appear live.
 * - Backs off smoothly on consecutive errors (6s -> 12s -> 20s) to avoid hammering a struggling server.
 */
export function getLivePollDelayMs(input: {
  hidden: boolean;
  online: boolean;
  consecutiveErrors: number;
}): number | null {
  if (input.hidden || !input.online) return null;
  if (input.consecutiveErrors <= 0) return 3_000;
  if (input.consecutiveErrors === 1) return 6_000;
  if (input.consecutiveErrors === 2) return 12_000;
  return 20_000;
}

/**
 * Idempotent messageId-keyed merge for live thread updates.
 * - Never duplicates messages sharing the same id (or channel external mid).
 * - Upgrades delivery/seen status monotonically so live "delivered"/"seen" never regresses.
 * - Keeps chronological timestamp ordering.
 */
export function mergeThreadMessagesLive<T extends Partial<ChatBotMessage> & { id?: string }>(
  existing: T[],
  incoming: T[]
): T[] {
  const byKey = new Map<string, T>();
  const orderKeys: string[] = [];

  const getKey = (m: T): string => {
    const id = String(m?.id || '').trim();
    if (id) return `id:${id}`;
    const extId = String((m as any)?.externalMessageId || (m as any)?.mid || '').trim();
    if (extId) return `ext:${extId}`;
    const ts = String(m?.timestamp || (m as any)?.createdAt || '').trim();
    const sender = String(m?.sender || m?.senderType || '').trim();
    const text = String(m?.text || '').trim().slice(0, 80);
    return `fp:${sender}|${ts}|${text}`;
  };

  const mergeStatus = (prevStatus?: string, nextStatus?: string): string | undefined => {
    const p = String(prevStatus || '').toLowerCase();
    const n = String(nextStatus || '').toLowerCase();
    if (!p) return nextStatus;
    if (!n) return prevStatus;
    // If server explicitly moves failed -> sent/delivered/seen on retry, allow it.
    if (p === 'failed' && (n === 'sent' || n === 'delivered' || n === 'seen' || n === 'read')) {
      return nextStatus;
    }
    const pr = DELIVERY_STATUS_RANK[p] ?? -1;
    const nr = DELIVERY_STATUS_RANK[n] ?? -1;
    return nr >= pr ? nextStatus : prevStatus;
  };

  const upsert = (msg: T) => {
    if (!msg) return;
    const key = getKey(msg);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, msg);
      orderKeys.push(key);
      return;
    }
    const mergedDeliveryStatus = mergeStatus(
      (prev as any).deliveryStatus || (prev as any).status,
      (msg as any).deliveryStatus || (msg as any).status
    );
    const mergedSeenAt = (msg as any).seenAt || (prev as any).seenAt;
    const mergedDeliveredAt = (msg as any).deliveredAt || (prev as any).deliveredAt;
    byKey.set(key, {
      ...prev,
      ...msg,
      ...(mergedDeliveryStatus ? { deliveryStatus: mergedDeliveryStatus } : {}),
      ...(mergedSeenAt ? { seenAt: mergedSeenAt } : {}),
      ...(mergedDeliveredAt ? { deliveredAt: mergedDeliveredAt } : {}),
    });
  };

  for (const m of existing || []) upsert(m);
  for (const m of incoming || []) upsert(m);

  return orderKeys
    .map((k) => byKey.get(k)!)
    .sort((a, b) => {
      const ta = Date.parse(String(a?.timestamp || (a as any)?.createdAt || '')) || 0;
      const tb = Date.parse(String(b?.timestamp || (b as any)?.createdAt || '')) || 0;
      if (ta !== tb) return ta - tb;
      return String(a?.id || '').localeCompare(String(b?.id || ''));
    });
}

export function shouldAutoLoadOlderOnScroll(
  scrollTop: number,
  hiddenCount: number,
  thresholdPx: number = 64
): boolean {
  return hiddenCount > 0 && Number.isFinite(scrollTop) && scrollTop <= thresholdPx;
}
