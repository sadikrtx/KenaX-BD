import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, auth, logActivityToDB } from './firebase.ts';
import { getEnvCollectionName } from '../utils/envHelper.ts';
import type {
  Order,
  OrderPresenceRecord,
  OrderTakeoverRequest,
  OrderWaitQueueEntry,
} from '../types/index.ts';

// ============================================================================
// PART 2: Atomic Order Lock, Waiting Queue, Takeover & Data-Layer Enforcement
// - Lock fields live directly on `/orders/{orderId}`:
//   `lockByStaffId`, `lockByStaffName`, `lockAt`, `lockExpiresAt`, `lockHeartbeatAt`
// - Waiting queue & takeover request live on `/orderPresence/{orderId}`
//   so non-holders never mutate `/orders/{orderId}`.
// - Every lock event writes an Activity Log entry.
// ============================================================================

export const PRESENCE_HEARTBEAT_INTERVAL_MS = 30_000; // 30s
export const PRESENCE_STALE_TIMEOUT_MS = 120_000; // 2 minutes
export const ORDER_IDLE_WARNING_MS = 300_000; // 5 minutes without action
export const ORDER_IDLE_GRACE_MS = 60_000; // 60s to respond to warning
export const TAKEOVER_REQUEST_TTL_MS = 60_000; // 60s request expiry
export const WAIT_QUEUE_TURN_TTL_MS = 30_000; // 30s one-tap entry window

export class OrderLockedError extends Error {
  public readonly holderName: string;
  public readonly holderId: string;
  public readonly orderId: string;

  constructor(orderId: string, holderId: string, holderName: string) {
    const cleanName = holderName || 'অন্য স্টাফ';
    super(`অর্ডারটি এখন ${cleanName}-এর কাছে লক করা আছে`);
    this.name = 'OrderLockedError';
    this.orderId = orderId;
    this.holderId = holderId;
    this.holderName = cleanName;
  }
}

export function buildOrderLockedErrorMessage(holderName?: string | null): string {
  return `অর্ডারটি এখন ${holderName || 'অন্য স্টাফ'}-এর কাছে লক করা আছে`;
}

export interface ActiveOrderLockInfo {
  orderId: string;
  staffId: string;
  staffName: string;
  staffAvatar?: string;
  staffRole?: string;
  sessionId?: string;
  lockAt: string;
  lockExpiresAt: string;
  lockHeartbeatAt: string;
}

export interface PresenceActor {
  staffId: string;
  staffName: string;
  staffRole: string;
  avatar?: string;
  sessionId: string;
}

export function createPresenceSessionId(): string {
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Checks whether an Order document currently has an active (non-expired) lock.
 */
export function getOrderActiveLock(
  order: Partial<Order> | null | undefined,
  nowMs: number = Date.now()
): ActiveOrderLockInfo | null {
  if (!order || !order.lockByStaffId) return null;
  const expiresMs = order.lockExpiresAt
    ? Date.parse(order.lockExpiresAt)
    : order.lockHeartbeatAt
    ? Date.parse(order.lockHeartbeatAt) + PRESENCE_STALE_TIMEOUT_MS
    : NaN;
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) return null;
  return {
    orderId: order.id || '',
    staffId: order.lockByStaffId,
    staffName: order.lockByStaffName || 'স্টাফ',
    staffAvatar: order.lockByStaffAvatar || undefined,
    staffRole: order.lockByStaffRole || undefined,
    sessionId: order.lockBySessionId || undefined,
    lockAt: order.lockAt || order.lockHeartbeatAt || new Date(nowMs).toISOString(),
    lockExpiresAt: order.lockExpiresAt || new Date(expiresMs).toISOString(),
    lockHeartbeatAt: order.lockHeartbeatAt || order.lockAt || new Date(nowMs).toISOString(),
  };
}

export function isOrderLockedByOther(
  order: Partial<Order> | null | undefined,
  myStaffId?: string | null,
  nowMs: number = Date.now()
): boolean {
  const lock = getOrderActiveLock(order, nowMs);
  if (!lock) return false;
  if (!myStaffId) return true;
  return lock.staffId !== myStaffId;
}

export function isOrderLockedByMe(
  order: Partial<Order> | null | undefined,
  myStaffId?: string | null,
  nowMs: number = Date.now()
): boolean {
  const lock = getOrderActiveLock(order, nowMs);
  if (!lock || !myStaffId) return false;
  return lock.staffId === myStaffId;
}

export function isPresenceExpired(
  record: OrderPresenceRecord | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!record) return true;
  if (record.lockExpiresAt) {
    const expMs = Date.parse(record.lockExpiresAt);
    if (Number.isFinite(expMs)) return expMs <= nowMs;
  }
  if (!record.lastHeartbeatAt) return true;
  const beatMs = Date.parse(record.lastHeartbeatAt);
  if (!Number.isFinite(beatMs)) return true;
  return nowMs - beatMs > PRESENCE_STALE_TIMEOUT_MS;
}

export function isTakeoverRequestPending(
  req: OrderTakeoverRequest | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!req || req.status !== 'pending') return false;
  const expMs = Date.parse(req.expiresAt);
  if (!Number.isFinite(expMs)) return false;
  return expMs > nowMs;
}

function getOrderDocRef(orderId: string) {
  return doc(db, getEnvCollectionName('orders'), orderId);
}

function getPresenceDocRef(orderId: string) {
  return doc(db, 'orderPresence', orderId);
}

function recordLockAudit(params: {
  actor: { staffId?: string; staffName: string; staffRole?: string };
  action: string;
  orderId: string;
  details: string;
}): void {
  logActivityToDB({
    id: `log-lock-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    staffId: params.actor.staffId,
    staffName: params.actor.staffName || 'Staff',
    staffRole: params.actor.staffRole || 'moderator',
    action: params.action,
    module: 'Orders',
    targetId: params.orderId,
    orderId: params.orderId,
    entityType: 'order',
    entityId: params.orderId,
    details: params.details,
    timestamp: new Date().toISOString(),
  }).catch(() => {});
}

/**
 * Subscribe to a single `/orderPresence/{orderId}` doc (for wait queue & takeover requests).
 */
export function subscribeToOrderPresence(
  orderId: string,
  onUpdate: (record: OrderPresenceRecord | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!orderId || !auth?.currentUser) {
    onUpdate(null);
    return () => {};
  }
  return onSnapshot(
    getPresenceDocRef(orderId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(snap.data() as OrderPresenceRecord);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

/**
 * Subscribe to ALL `/orderPresence` docs so the logged-in staff receives live:
 * - Incoming takeover requests when they hold a lock
 * - Wait queue turn notifications ("অর্ডার #KB-XXXXXX এখন ফাঁকা" + "ঢুকুন")
 */
export function subscribeToAllOrderPresences(
  onUpdate: (records: Record<string, OrderPresenceRecord>) => void
): Unsubscribe {
  if (!auth?.currentUser) {
    onUpdate({});
    return () => {};
  }
  try {
    return onSnapshot(
      collection(db, 'orderPresence'),
      (snap) => {
        const map: Record<string, OrderPresenceRecord> = {};
        snap.forEach((docSnap) => {
          const data = docSnap.data() as OrderPresenceRecord;
          if (data) {
            map[data.orderId || docSnap.id] = {
              ...data,
              orderId: data.orderId || docSnap.id,
            };
          }
        });
        onUpdate(map);
      },
      (err) => {
        console.warn('[OrderPresence] all listener warning:', err?.message || err);
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Atomically acquires or refreshes the lock on `/orders/{orderId}` via Firestore Transaction.
 * - If another staff holds a non-expired lock, returns `{ acquired: false, holder }`.
 * - If free, expired, or already owned by `actor.staffId`, acquires/extends lock (`+2 min`).
 * - Optionally claims `handledByStaff*` when called from "আমি নিচ্ছি".
 */
export async function acquireOrderLock(
  orderId: string,
  actor: PresenceActor,
  options?: {
    claimHandledBy?: boolean;
    inEditMode?: boolean;
    hasUnsavedChanges?: boolean;
    isHeartbeatRefresh?: boolean;
  }
): Promise<{
  acquired: boolean;
  wasAlreadyOwner?: boolean;
  holder: ActiveOrderLockInfo | null;
}> {
  const nowMs = Date.now();
  const nowISO = new Date(nowMs).toISOString();
  const expiresMs = nowMs + PRESENCE_STALE_TIMEOUT_MS;
  const expiresISO = new Date(expiresMs).toISOString();

  if (!orderId || !auth?.currentUser) {
    return {
      acquired: true,
      holder: {
        orderId,
        staffId: actor.staffId,
        staffName: actor.staffName,
        staffAvatar: actor.avatar,
        staffRole: actor.staffRole,
        sessionId: actor.sessionId,
        lockAt: nowISO,
        lockExpiresAt: expiresISO,
        lockHeartbeatAt: nowISO,
      },
    };
  }

  const orderRef = getOrderDocRef(orderId);
  const presenceRef = getPresenceDocRef(orderId);

  const txResult = await runTransaction(db, async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists()) {
      return { acquired: false, wasAlreadyOwner: false, holder: null as ActiveOrderLockInfo | null };
    }
    const orderData = { id: orderId, ...(orderSnap.data() as Order) };
    const activeLock = getOrderActiveLock(orderData, nowMs);

    if (activeLock && activeLock.staffId !== actor.staffId) {
      return { acquired: false, wasAlreadyOwner: false, holder: activeLock };
    }

    const wasAlreadyOwner = Boolean(activeLock && activeLock.staffId === actor.staffId);
    const lockAt = wasAlreadyOwner && activeLock?.lockAt ? activeLock.lockAt : nowISO;

    const lockPatch: Record<string, any> = {
      lockByStaffId: actor.staffId,
      lockByStaffName: actor.staffName,
      lockByStaffAvatar: actor.avatar || null,
      lockByStaffRole: actor.staffRole,
      lockBySessionId: actor.sessionId,
      lockAt,
      lockHeartbeatAt: nowISO,
      lockExpiresAt: expiresISO,
      lockExpiresAtTs: Timestamp.fromMillis(expiresMs),
    };

    if (options?.claimHandledBy) {
      lockPatch.handledByStaffId = actor.staffId;
      lockPatch.handledByStaffName = actor.staffName;
      lockPatch.handledByStaffRole = actor.staffRole;
    }

    tx.set(orderRef, lockPatch, { merge: true });

    const newHolder: ActiveOrderLockInfo = {
      orderId,
      staffId: actor.staffId,
      staffName: actor.staffName,
      staffAvatar: actor.avatar,
      staffRole: actor.staffRole,
      sessionId: actor.sessionId,
      lockAt,
      lockExpiresAt: expiresISO,
      lockHeartbeatAt: nowISO,
    };

    return { acquired: true, wasAlreadyOwner, holder: newHolder };
  });

  if (txResult.acquired && txResult.holder) {
    // Sync `/orderPresence/{orderId}` (remove self from waitQueue if present, clear stale takeover if new owner)
    try {
      await runTransaction(db, async (tx) => {
        const pSnap = await tx.get(presenceRef);
        const existing = pSnap.exists() ? (pSnap.data() as OrderPresenceRecord) : null;
        const nextQueue = (existing?.waitQueue || []).filter((w) => w.staffId !== actor.staffId);
        const keepTakeover =
          existing?.takeoverRequest &&
          existing.takeoverRequest.toStaffId === actor.staffId &&
          isTakeoverRequestPending(existing.takeoverRequest, nowMs)
            ? existing.takeoverRequest
            : null;

        tx.set(presenceRef, {
          orderId,
          staffId: actor.staffId,
          staffName: actor.staffName,
          staffRole: actor.staffRole,
          avatar: actor.avatar || null,
          sessionId: actor.sessionId,
          openedAt: txResult.holder!.lockAt,
          lastHeartbeatAt: nowISO,
          lockExpiresAt: expiresISO,
          inEditMode: Boolean(options?.inEditMode),
          hasUnsavedChanges: Boolean(options?.hasUnsavedChanges),
          waitQueue: nextQueue,
          takeoverRequest: keepTakeover,
          updatedAtServer: serverTimestamp(),
        });
      });
    } catch {}

    // Activity Log on fresh lock acquisition or claim (not routine 30s heartbeats)
    if (!txResult.wasAlreadyOwner && !options?.isHeartbeatRefresh) {
      recordLockAudit({
        actor,
        action: options?.claimHandledBy ? 'Order Claimed' : 'Order Lock Acquired',
        orderId,
        details: options?.claimHandledBy
          ? `${actor.staffName} অর্ডার #${orderId} ক্লেইম করেছেন (আমি নিচ্ছি)`
          : `${actor.staffName} অর্ডার #${orderId} লক নিয়েছেন`,
      });
    }
  }

  return txResult;
}

/**
 * Releases the lock on `/orders/{orderId}` ONLY if held by `actor.staffId`,
 * advances the wait queue (notifying the first waiting staff with a 30s window),
 * and logs an Activity Log entry.
 */
export async function releaseOrderLock(
  orderId: string,
  actor: PresenceActor,
  reason: 'manual' | 'leave' | 'idle_auto' = 'leave'
): Promise<boolean> {
  if (!orderId || !actor.staffId || !auth?.currentUser) return false;
  const orderRef = getOrderDocRef(orderId);
  const presenceRef = getPresenceDocRef(orderId);
  const nowMs = Date.now();
  const nowISO = new Date(nowMs).toISOString();

  let released = false;
  try {
    released = await runTransaction(db, async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists()) return false;
      const data = snap.data() as Order;
      if (data.lockByStaffId !== actor.staffId) return false;

      tx.set(
        orderRef,
        {
          lockByStaffId: null,
          lockByStaffName: null,
          lockByStaffAvatar: null,
          lockByStaffRole: null,
          lockBySessionId: null,
          lockAt: null,
          lockExpiresAt: null,
          lockExpiresAtTs: null,
          lockHeartbeatAt: null,
        },
        { merge: true }
      );
      return true;
    });
  } catch {
    return false;
  }

  if (released) {
    // Advance waiting queue: notify first waiter with a 30-second turn
    try {
      await runTransaction(db, async (tx) => {
        const pSnap = await tx.get(presenceRef);
        const existing = pSnap.exists() ? (pSnap.data() as OrderPresenceRecord) : null;
        const queue = (existing?.waitQueue || []).filter((w) => w.staffId !== actor.staffId);
        const nextQueue: OrderWaitQueueEntry[] = queue.map((entry, idx) =>
          idx === 0
            ? {
                ...entry,
                notifiedAt: nowISO,
                expiresAt: new Date(nowMs + WAIT_QUEUE_TURN_TTL_MS).toISOString(),
              }
            : entry
        );

        tx.set(presenceRef, {
          orderId,
          staffId: null,
          staffName: null,
          staffRole: null,
          avatar: null,
          sessionId: null,
          openedAt: null,
          lastHeartbeatAt: null,
          lockExpiresAt: null,
          inEditMode: false,
          hasUnsavedChanges: false,
          waitQueue: nextQueue,
          takeoverRequest: null,
          updatedAtServer: serverTimestamp(),
        });
      });
    } catch {}

    recordLockAudit({
      actor,
      action: reason === 'idle_auto' ? 'Order Lock Auto-Released' : 'Order Lock Released',
      orderId,
      details:
        reason === 'idle_auto'
          ? `নিষ্ক্রিয়তার কারণে ${actor.staffName}-এর অর্ডার #${orderId} লক অটো-রিলিজ হয়েছে`
          : reason === 'manual'
          ? `${actor.staffName} অর্ডার #${orderId}-এর লক ছেড়ে দিয়েছেন`
          : `${actor.staffName} অর্ডার #${orderId} পেজ ছেড়ে লক মুক্ত করেছেন`,
    });
  }

  return released;
}

/**
 * Joins the waiting queue for a locked order ("অপেক্ষা করুন").
 */
export async function joinOrderWaitQueue(
  orderId: string,
  actor: PresenceActor
): Promise<OrderWaitQueueEntry[]> {
  if (!orderId || !actor.staffId || !auth?.currentUser) return [];
  const presenceRef = getPresenceDocRef(orderId);
  const nowISO = new Date().toISOString();

  return await runTransaction(db, async (tx) => {
    const snap = await tx.get(presenceRef);
    const existing = snap.exists() ? (snap.data() as OrderPresenceRecord) : null;
    const queue = Array.isArray(existing?.waitQueue) ? [...existing!.waitQueue] : [];
    const alreadyIn = queue.some((w) => w.staffId === actor.staffId);
    if (!alreadyIn) {
      queue.push({
        staffId: actor.staffId,
        staffName: actor.staffName,
        staffRole: actor.staffRole,
        avatar: actor.avatar,
        joinedAt: nowISO,
        notifiedAt: null,
        expiresAt: null,
      });
    }
    const bounded = queue.slice(0, 20);
    tx.set(
      presenceRef,
      {
        orderId,
        waitQueue: bounded,
        updatedAtServer: serverTimestamp(),
      },
      { merge: true }
    );
    return bounded;
  });
}

/**
 * Removes a staff member from an order's waiting queue.
 */
export async function leaveOrderWaitQueue(orderId: string, staffId: string): Promise<void> {
  if (!orderId || !staffId || !auth?.currentUser) return;
  const presenceRef = getPresenceDocRef(orderId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(presenceRef);
      if (!snap.exists()) return;
      const existing = snap.data() as OrderPresenceRecord;
      const nextQueue = (existing.waitQueue || []).filter((w) => w.staffId !== staffId);
      tx.set(
        presenceRef,
        {
          orderId,
          waitQueue: nextQueue,
          updatedAtServer: serverTimestamp(),
        },
        { merge: true }
      );
    });
  } catch {}
}

/**
 * Advances an expired 30-second wait-queue turn so the next person in line is notified.
 */
export async function advanceExpiredWaitQueueTurn(orderId: string): Promise<void> {
  if (!orderId || !auth?.currentUser) return;
  const presenceRef = getPresenceDocRef(orderId);
  const nowMs = Date.now();
  const nowISO = new Date(nowMs).toISOString();
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(presenceRef);
      if (!snap.exists()) return;
      const existing = snap.data() as OrderPresenceRecord;
      const queue = Array.isArray(existing.waitQueue) ? [...existing.waitQueue] : [];
      if (queue.length === 0) return;

      const head = queue[0];
      if (!head.notifiedAt) {
        // Order became free via timeout; notify head now
        queue[0] = {
          ...head,
          notifiedAt: nowISO,
          expiresAt: new Date(nowMs + WAIT_QUEUE_TURN_TTL_MS).toISOString(),
        };
      } else if (head.expiresAt && Date.parse(head.expiresAt) <= nowMs) {
        // Head's 30s turn expired -> remove head & notify next
        queue.shift();
        if (queue.length > 0) {
          queue[0] = {
            ...queue[0],
            notifiedAt: nowISO,
            expiresAt: new Date(nowMs + WAIT_QUEUE_TURN_TTL_MS).toISOString(),
          };
        }
      } else {
        return;
      }

      tx.set(
        presenceRef,
        {
          orderId,
          waitQueue: queue,
          updatedAtServer: serverTimestamp(),
        },
        { merge: true }
      );
    });
  } catch {}
}

/**
 * Sends a polite takeover request ("টেকওভার চাই") to the current lock holder.
 * Expires in 60 seconds if unanswered — normal moderators can never force-takeover.
 */
export async function sendTakeoverRequest(
  orderId: string,
  requester: PresenceActor,
  holder: { staffId: string; staffName: string }
): Promise<OrderTakeoverRequest> {
  const nowMs = Date.now();
  const requestObj: OrderTakeoverRequest = {
    fromStaffId: requester.staffId,
    fromStaffName: requester.staffName,
    fromStaffRole: requester.staffRole,
    fromSessionId: requester.sessionId,
    toStaffId: holder.staffId,
    toStaffName: holder.staffName,
    requestedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + TAKEOVER_REQUEST_TTL_MS).toISOString(),
    status: 'pending',
  };

  if (!orderId || !auth?.currentUser) return requestObj;

  await setDoc(
    getPresenceDocRef(orderId),
    {
      orderId,
      takeoverRequest: requestObj,
      updatedAtServer: serverTimestamp(),
    },
    { merge: true }
  );

  recordLockAudit({
    actor: requester,
    action: 'Order Takeover Requested',
    orderId,
    details: `${requester.staffName} অর্ডার #${orderId}-এর জন্য ${holder.staffName}-এর কাছে টেকওভার অনুরোধ পাঠিয়েছেন`,
  });

  return requestObj;
}

/**
 * Lock holder responds to an incoming takeover request:
 * - `'accept'` ("ছেড়ে দিন"): atomically transfers lock to requester immediately.
 * - `'decline'` ("আরেকটু সময় দিন"): keeps lock and marks request declined.
 */
export async function respondToTakeoverRequest(
  orderId: string,
  holderActor: PresenceActor,
  decision: 'accept' | 'decline'
): Promise<{ transferredTo?: { staffId: string; staffName: string } | null }> {
  if (!orderId || !auth?.currentUser) return { transferredTo: null };
  const presenceRef = getPresenceDocRef(orderId);
  const orderRef = getOrderDocRef(orderId);
  const nowMs = Date.now();
  const nowISO = new Date(nowMs).toISOString();
  const expiresMs = nowMs + PRESENCE_STALE_TIMEOUT_MS;
  const expiresISO = new Date(expiresMs).toISOString();

  const pSnap = await getDoc(presenceRef);
  if (!pSnap.exists()) return { transferredTo: null };
  const presenceData = pSnap.data() as OrderPresenceRecord;
  const req = presenceData.takeoverRequest;
  if (!req || !isTakeoverRequestPending(req, nowMs)) {
    return { transferredTo: null };
  }

  if (decision === 'decline') {
    await setDoc(
      presenceRef,
      {
        orderId,
        takeoverRequest: {
          ...req,
          status: 'declined',
          respondedAt: nowISO,
        },
        updatedAtServer: serverTimestamp(),
      },
      { merge: true }
    );
    return { transferredTo: null };
  }

  // ACCEPT: atomically transfer lock on `/orders/{orderId}` from holder to requester
  await runTransaction(db, async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists()) return;
    tx.set(
      orderRef,
      {
        lockByStaffId: req.fromStaffId,
        lockByStaffName: req.fromStaffName,
        lockByStaffAvatar: null,
        lockByStaffRole: req.fromStaffRole || 'moderator',
        lockBySessionId: req.fromSessionId || createPresenceSessionId(),
        lockAt: nowISO,
        lockHeartbeatAt: nowISO,
        lockExpiresAt: expiresISO,
        lockExpiresAtTs: Timestamp.fromMillis(expiresMs),
      },
      { merge: true }
    );
  });

  await setDoc(
    presenceRef,
    {
      orderId,
      staffId: req.fromStaffId,
      staffName: req.fromStaffName,
      staffRole: req.fromStaffRole || 'moderator',
      sessionId: req.fromSessionId || createPresenceSessionId(),
      openedAt: nowISO,
      lastHeartbeatAt: nowISO,
      lockExpiresAt: expiresISO,
      inEditMode: false,
      hasUnsavedChanges: false,
      waitQueue: (presenceData.waitQueue || []).filter((w) => w.staffId !== req.fromStaffId),
      takeoverRequest: {
        ...req,
        status: 'accepted',
        respondedAt: nowISO,
      },
      updatedAtServer: serverTimestamp(),
    },
    { merge: true }
  );

  recordLockAudit({
    actor: holderActor,
    action: 'Order Takeover',
    orderId,
    details: `${holderActor.staffName} অর্ডার #${orderId}-এর লক ${req.fromStaffName}-কে ছেড়ে দিয়েছেন`,
  });

  return {
    transferredTo: {
      staffId: req.fromStaffId,
      staffName: req.fromStaffName,
    },
  };
}

/**
 * Super Admin force takeover ("জোর করে টেকওভার") OR taking over an expired lock ("টেকওভার করুন").
 * Non-Super Admin can ONLY take over if the existing lock is expired.
 */
export async function forceOrExpiredTakeoverOrderLock(
  orderId: string,
  actor: PresenceActor,
  options?: { allowForceAsSuperAdmin?: boolean }
): Promise<{
  success: boolean;
  previousHolder: ActiveOrderLockInfo | null;
  newHolder: ActiveOrderLockInfo | null;
  errorBn?: string;
}> {
  const nowMs = Date.now();
  const nowISO = new Date(nowMs).toISOString();
  const expiresMs = nowMs + PRESENCE_STALE_TIMEOUT_MS;
  const expiresISO = new Date(expiresMs).toISOString();
  const isSuperAdmin = actor.staffRole === 'super_admin' && Boolean(options?.allowForceAsSuperAdmin);

  const nextHolder: ActiveOrderLockInfo = {
    orderId,
    staffId: actor.staffId,
    staffName: actor.staffName,
    staffAvatar: actor.avatar,
    staffRole: actor.staffRole,
    sessionId: actor.sessionId,
    lockAt: nowISO,
    lockExpiresAt: expiresISO,
    lockHeartbeatAt: nowISO,
  };

  if (!orderId || !auth?.currentUser) {
    return { success: true, previousHolder: null, newHolder: nextHolder };
  }

  const orderRef = getOrderDocRef(orderId);
  const presenceRef = getPresenceDocRef(orderId);

  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists()) {
      return {
        success: false,
        previousHolder: null as ActiveOrderLockInfo | null,
        errorBn: 'অর্ডারটি পাওয়া যায়নি',
      };
    }
    const orderData = { id: orderId, ...(snap.data() as Order) };
    const activeLock = getOrderActiveLock(orderData, nowMs);

    if (activeLock && activeLock.staffId !== actor.staffId && !isSuperAdmin) {
      return {
        success: false,
        previousHolder: activeLock,
        errorBn: buildOrderLockedErrorMessage(activeLock.staffName),
      };
    }

    tx.set(
      orderRef,
      {
        lockByStaffId: actor.staffId,
        lockByStaffName: actor.staffName,
        lockByStaffAvatar: actor.avatar || null,
        lockByStaffRole: actor.staffRole,
        lockBySessionId: actor.sessionId,
        lockAt: nowISO,
        lockHeartbeatAt: nowISO,
        lockExpiresAt: expiresISO,
        lockExpiresAtTs: Timestamp.fromMillis(expiresMs),
      },
      { merge: true }
    );

    return {
      success: true,
      previousHolder: activeLock,
    };
  });

  if (!result.success) {
    return {
      success: false,
      previousHolder: result.previousHolder,
      newHolder: null,
      errorBn: result.errorBn,
    };
  }

  // Sync `/orderPresence/{orderId}`
  try {
    const pSnap = await getDoc(presenceRef);
    const existing = pSnap.exists() ? (pSnap.data() as OrderPresenceRecord) : null;
    await setDoc(presenceRef, {
      orderId,
      staffId: actor.staffId,
      staffName: actor.staffName,
      staffRole: actor.staffRole,
      avatar: actor.avatar || null,
      sessionId: actor.sessionId,
      openedAt: nowISO,
      lastHeartbeatAt: nowISO,
      lockExpiresAt: expiresISO,
      inEditMode: false,
      hasUnsavedChanges: false,
      waitQueue: (existing?.waitQueue || []).filter((w) => w.staffId !== actor.staffId),
      takeoverRequest: null,
      updatedAtServer: serverTimestamp(),
    });
  } catch {}

  const prevName = result.previousHolder?.staffName;
  recordLockAudit({
    actor,
    action: isSuperAdmin && prevName ? 'Order Force Takeover' : 'Order Takeover',
    orderId,
    details:
      isSuperAdmin && prevName
        ? `সুপার অ্যাডমিন ${actor.staffName} অর্ডার #${orderId} জোর করে টেকওভার করেছেন (${prevName} থেকে)`
        : prevName
        ? `${actor.staffName} অর্ডার #${orderId} টেকওভার করেছেন (${prevName} থেকে)`
        : `${actor.staffName} মেয়াদোত্তীর্ণ লক থেকে অর্ডার #${orderId} টেকওভার করেছেন`,
  });

  return {
    success: true,
    previousHolder: result.previousHolder,
    newHolder: nextHolder,
  };
}

/**
 * Data-layer lock check invoked before ANY order mutation (status, note, call log,
 * courier booking, COD collection, order edit).
 * Throws `OrderLockedError` with exact Bangla message if another staff owns an active lock.
 */
export async function assertOrderLockOwnershipInDB(
  orderId: string,
  actorStaffId?: string | null
): Promise<void> {
  if (!orderId || !auth?.currentUser) return;
  const orderRef = getOrderDocRef(orderId);
  const snap = await getDoc(orderRef);
  if (!snap.exists()) return;
  const orderData = { id: orderId, ...(snap.data() as Order) };
  const activeLock = getOrderActiveLock(orderData, Date.now());
  if (activeLock && activeLock.staffId && activeLock.staffId !== actorStaffId) {
    throw new OrderLockedError(orderId, activeLock.staffId, activeLock.staffName);
  }
}

/**
 * Backwards-compatible wrapper for legacy callers.
 */
export async function acquireOrRefreshOrderPresence(
  orderId: string,
  actor: PresenceActor,
  state: { inEditMode: boolean; hasUnsavedChanges: boolean }
): Promise<{ acquired: boolean; holder: OrderPresenceRecord | null }> {
  const res = await acquireOrderLock(orderId, actor, {
    inEditMode: state.inEditMode,
    hasUnsavedChanges: state.hasUnsavedChanges,
    isHeartbeatRefresh: true,
  });
  return {
    acquired: res.acquired,
    holder: res.holder
      ? {
          orderId,
          staffId: res.holder.staffId,
          staffName: res.holder.staffName,
          staffRole: res.holder.staffRole || 'moderator',
          avatar: res.holder.staffAvatar,
          sessionId: res.holder.sessionId || actor.sessionId,
          openedAt: res.holder.lockAt,
          lastHeartbeatAt: res.holder.lockHeartbeatAt,
          lockExpiresAt: res.holder.lockExpiresAt,
          inEditMode: state.inEditMode,
          hasUnsavedChanges: state.hasUnsavedChanges,
        }
      : null,
  };
}

export async function takeOverOrderPresence(
  orderId: string,
  actor: PresenceActor
): Promise<{ previousHolder: OrderPresenceRecord | null; newHolder: OrderPresenceRecord }> {
  const res = await forceOrExpiredTakeoverOrderLock(orderId, actor, {
    allowForceAsSuperAdmin: actor.staffRole === 'super_admin',
  });
  const nowISO = new Date().toISOString();
  return {
    previousHolder: res.previousHolder
      ? {
          orderId,
          staffId: res.previousHolder.staffId,
          staffName: res.previousHolder.staffName,
          staffRole: res.previousHolder.staffRole || 'moderator',
          sessionId: res.previousHolder.sessionId || '',
          openedAt: res.previousHolder.lockAt,
          lastHeartbeatAt: res.previousHolder.lockHeartbeatAt,
          lockExpiresAt: res.previousHolder.lockExpiresAt,
          inEditMode: false,
          hasUnsavedChanges: false,
        }
      : null,
    newHolder: {
      orderId,
      staffId: actor.staffId,
      staffName: actor.staffName,
      staffRole: actor.staffRole,
      avatar: actor.avatar,
      sessionId: actor.sessionId,
      openedAt: nowISO,
      lastHeartbeatAt: nowISO,
      lockExpiresAt: new Date(Date.now() + PRESENCE_STALE_TIMEOUT_MS).toISOString(),
      inEditMode: false,
      hasUnsavedChanges: false,
    },
  };
}

export async function releaseOrderPresence(orderId: string, _sessionId: string): Promise<void> {
  // Backwards-compatible no-op; use releaseOrderLock(orderId, actor, reason)
  void orderId;
}

/**
 * R14 Optimistic Concurrency Conflict Guard
 */
export async function checkOrderConcurrencyConflict(
  orderId: string,
  expectedUpdatedAt?: string,
  expectedVersion?: number
): Promise<{ conflict: boolean; liveUpdatedAt?: string; liveVersion?: number }> {
  if (!orderId || !auth?.currentUser) {
    return { conflict: false };
  }
  const collectionName = getEnvCollectionName('orders');
  try {
    const snap = await getDoc(doc(db, collectionName, orderId));
    if (!snap.exists()) return { conflict: false };
    const data = snap.data() as { updatedAt?: string; orderVersion?: number };
    const liveVersion = typeof data.orderVersion === 'number' ? data.orderVersion : undefined;
    const liveUpdatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : undefined;

    if (
      expectedVersion !== undefined &&
      liveVersion !== undefined &&
      liveVersion !== expectedVersion
    ) {
      return { conflict: true, liveUpdatedAt, liveVersion };
    }
    if (expectedUpdatedAt && liveUpdatedAt && expectedUpdatedAt !== liveUpdatedAt) {
      const expMs = new Date(expectedUpdatedAt).getTime();
      const liveMs = new Date(liveUpdatedAt).getTime();
      if (!Number.isNaN(expMs) && !Number.isNaN(liveMs) && liveMs - expMs > 1500) {
        return { conflict: true, liveUpdatedAt, liveVersion };
      }
    }
    return { conflict: false, liveUpdatedAt, liveVersion };
  } catch {
    return { conflict: false };
  }
}
