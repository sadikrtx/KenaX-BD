import {
  doc,
  getDoc,
  deleteDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, auth } from './firebase.ts';
import { getEnvCollectionName } from '../utils/envHelper.ts';
import type { OrderPresenceRecord } from '../types/index.ts';

// ============================================================================
// Section 14: Order Presence Lock Service (/orderPresence/{orderId})
// + R14: Optimistic Concurrency Guard (live Firestore version/updatedAt check)
// ============================================================================

export const PRESENCE_HEARTBEAT_INTERVAL_MS = 25_000; // 25s
export const PRESENCE_STALE_TIMEOUT_MS = 120_000; // 2 minutes

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo:
        auth?.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isPresenceExpired(
  record: OrderPresenceRecord | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!record || !record.lastHeartbeatAt) return true;
  const beatMs = new Date(record.lastHeartbeatAt).getTime();
  if (Number.isNaN(beatMs)) return true;
  return nowMs - beatMs > PRESENCE_STALE_TIMEOUT_MS;
}

export function createPresenceSessionId(): string {
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getPresenceDocRef(orderId: string) {
  return doc(db, 'orderPresence', orderId);
}

/**
 * Real-time subscription to `/orderPresence/{orderId}`.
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
  const path = `orderPresence/${orderId}`;
  return onSnapshot(
    getPresenceDocRef(orderId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data() as OrderPresenceRecord;
      onUpdate(data);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    }
  );
}

export interface PresenceActor {
  staffId: string;
  staffName: string;
  staffRole: string;
  sessionId: string;
}

/**
 * Attempts to acquire or refresh the presence lock atomically.
 * Succeeds if:
 *  - No lock exists, OR
 *  - Existing lock belongs to this sessionId, OR
 *  - Existing lock is expired (> 2 minutes since lastHeartbeatAt).
 * Returns `{ acquired: boolean, holder: OrderPresenceRecord | null }`.
 */
export async function acquireOrRefreshOrderPresence(
  orderId: string,
  actor: PresenceActor,
  state: { inEditMode: boolean; hasUnsavedChanges: boolean }
): Promise<{ acquired: boolean; holder: OrderPresenceRecord | null }> {
  if (!orderId || !auth?.currentUser) {
    // Fallback offline / non-Firebase-auth preview mode: allow local work without blocking
    return {
      acquired: true,
      holder: {
        orderId,
        staffId: actor.staffId,
        staffName: actor.staffName,
        staffRole: actor.staffRole,
        sessionId: actor.sessionId,
        openedAt: new Date().toISOString(),
        lastHeartbeatAt: new Date().toISOString(),
        inEditMode: state.inEditMode,
        hasUnsavedChanges: state.hasUnsavedChanges,
      },
    };
  }

  const ref = getPresenceDocRef(orderId);
  const path = `orderPresence/${orderId}`;
  const nowISO = new Date().toISOString();

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const existing = snap.exists() ? (snap.data() as OrderPresenceRecord) : null;

      if (
        existing &&
        existing.sessionId !== actor.sessionId &&
        !isPresenceExpired(existing)
      ) {
        return { acquired: false, holder: existing };
      }

      const nextRecord: OrderPresenceRecord = {
        orderId,
        staffId: actor.staffId,
        staffName: actor.staffName,
        staffRole: actor.staffRole,
        sessionId: actor.sessionId,
        openedAt:
          existing && existing.sessionId === actor.sessionId
            ? existing.openedAt
            : nowISO,
        lastHeartbeatAt: nowISO,
        inEditMode: state.inEditMode,
        hasUnsavedChanges: state.hasUnsavedChanges,
      };

      tx.set(ref, {
        ...nextRecord,
        updatedAtServer: serverTimestamp(),
      });

      return { acquired: true, holder: nextRecord };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Atomic Take Over (Section 14): transfers lock from current holder to requesting staff.
 * Returns the previous holder (for timeline logging) and the new holder record.
 */
export async function takeOverOrderPresence(
  orderId: string,
  actor: PresenceActor
): Promise<{ previousHolder: OrderPresenceRecord | null; newHolder: OrderPresenceRecord }> {
  const nowISO = new Date().toISOString();
  const nextRecord: OrderPresenceRecord = {
    orderId,
    staffId: actor.staffId,
    staffName: actor.staffName,
    staffRole: actor.staffRole,
    sessionId: actor.sessionId,
    openedAt: nowISO,
    lastHeartbeatAt: nowISO,
    inEditMode: false,
    hasUnsavedChanges: false,
  };

  if (!orderId || !auth?.currentUser) {
    return { previousHolder: null, newHolder: nextRecord };
  }

  const ref = getPresenceDocRef(orderId);
  const path = `orderPresence/${orderId}`;

  try {
    const previousHolder = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const prev = snap.exists() ? (snap.data() as OrderPresenceRecord) : null;
      tx.set(ref, {
        ...nextRecord,
        updatedAtServer: serverTimestamp(),
      });
      return prev;
    });

    return { previousHolder, newHolder: nextRecord };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Releases the presence lock ONLY if currently held by this sessionId.
 */
export async function releaseOrderPresence(orderId: string, sessionId: string): Promise<void> {
  if (!orderId || !sessionId || !auth?.currentUser) return;
  const ref = getPresenceDocRef(orderId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as OrderPresenceRecord;
      if (data.sessionId === sessionId) {
        await deleteDoc(ref);
      }
    }
  } catch {
    // Non-fatal on unmount/pagehide; 2-minute TTL auto-expires lock safely.
  }
}

/**
 * R14 Optimistic Concurrency Conflict Guard:
 * Reads live Firestore `/orders/{orderId}` before a mutation to confirm the order
 * has not been updated by another session or webhook since it was loaded.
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
    if (
      expectedUpdatedAt &&
      liveUpdatedAt &&
      expectedUpdatedAt !== liveUpdatedAt
    ) {
      const expMs = new Date(expectedUpdatedAt).getTime();
      const liveMs = new Date(liveUpdatedAt).getTime();
      // Tolerance of 1500ms for local optimistic timestamp rounding
      if (!Number.isNaN(expMs) && !Number.isNaN(liveMs) && liveMs - expMs > 1500) {
        return { conflict: true, liveUpdatedAt, liveVersion };
      }
    }
    return { conflict: false, liveUpdatedAt, liveVersion };
  } catch {
    // Do not hard-block saves if offline/network hiccup; proceed gracefully
    return { conflict: false };
  }
}
