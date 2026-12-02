import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { Order, StaffUser, UserRole } from '../types/index.ts';
import {
  auth,
  getStaffOrderSeenStateFromDB,
  saveStaffOrderSeenStateToDB,
  subscribeToStaffOrderSeenState,
  type StoredStaffOrderSeenState,
} from './firebase';
import { getStaffAuthBearerToken } from './passwordHash';

export const ORDER_SEEN_UPDATED_EVENT = 'kenax_order_seen_updated';
const STORAGE_PREFIX = 'kenax_order_seen_v1';
const MAX_SEEN_IDS = 600;

export type StaffOrderSeenState = StoredStaffOrderSeenState;

const EMPTY_SEEN_STATE: StaffOrderSeenState = {
  markAllBefore: null,
  seenOrderIds: [],
};

export function resolveSeenStaffKey(
  currentStaff?: StaffUser | null,
  currentRole?: UserRole | string
): string {
  const raw = currentStaff?.id || currentStaff?.email || currentRole || 'default';
  return String(raw).trim().replace(/[^a-zA-Z0-9._@-]/g, '_') || 'default';
}

function getStorageKey(staffKey: string): string {
  return `${STORAGE_PREFIX}:${staffKey}`;
}

export function mergeOrderSeenStates(
  a?: Partial<StaffOrderSeenState> | null,
  b?: Partial<StaffOrderSeenState> | null
): StaffOrderSeenState {
  const aIso = typeof a?.markAllBefore === 'string' && a.markAllBefore ? a.markAllBefore : null;
  const bIso = typeof b?.markAllBefore === 'string' && b.markAllBefore ? b.markAllBefore : null;
  let markAllBefore: string | null = aIso || bIso;
  if (aIso && bIso) {
    const aMs = new Date(aIso).getTime();
    const bMs = new Date(bIso).getTime();
    if (Number.isFinite(aMs) && Number.isFinite(bMs)) {
      markAllBefore = bMs >= aMs ? bIso : aIso;
    }
  }

  const seenSet = new Set<string>();
  for (const id of Array.isArray(a?.seenOrderIds) ? a!.seenOrderIds : []) {
    if (typeof id === 'string' && id.trim()) seenSet.add(id.trim());
  }
  for (const id of Array.isArray(b?.seenOrderIds) ? b!.seenOrderIds : []) {
    if (typeof id === 'string' && id.trim()) seenSet.add(id.trim());
  }
  const seenOrderIds = Array.from(seenSet).slice(-MAX_SEEN_IDS);

  return {
    markAllBefore,
    seenOrderIds,
    updatedAt: new Date().toISOString(),
  };
}

function readLocalSeenState(staffKey: string): StaffOrderSeenState {
  try {
    const raw = localStorage.getItem(getStorageKey(staffKey));
    if (!raw) return EMPTY_SEEN_STATE;
    const parsed = JSON.parse(raw);
    return mergeOrderSeenStates(parsed, null);
  } catch {
    return EMPTY_SEEN_STATE;
  }
}

function writeLocalSeenState(staffKey: string, state: StaffOrderSeenState): void {
  try {
    localStorage.setItem(getStorageKey(staffKey), JSON.stringify(state));
  } catch {}
}

function emitSeenStateUpdated(staffKey: string, state: StaffOrderSeenState): void {
  if (typeof window === 'undefined') return;
  queueMicrotask(() => {
    try {
      window.dispatchEvent(
        new CustomEvent(ORDER_SEEN_UPDATED_EVENT, { detail: { staffKey, state } })
      );
    } catch {}
  });
}

/**
 * Determines whether a given order has already been seen by this staff member.
 * An order is seen if:
 *  - Its ID (or siteOrderNumber) is in `seenOrderIds`, OR
 *  - `markAllBefore` is set and its `createdAt` timestamp <= `markAllBefore` (or has no valid timestamp).
 */
export function isOrderSeenByStaff(
  order: Order | null | undefined,
  state?: StaffOrderSeenState | null
): boolean {
  if (!order) return true;
  if (!state) return false;

  if (Array.isArray(state.seenOrderIds) && state.seenOrderIds.length > 0) {
    if (order.id && state.seenOrderIds.includes(order.id)) return true;
    if (order.siteOrderNumber && state.seenOrderIds.includes(order.siteOrderNumber)) return true;
  }

  if (state.markAllBefore) {
    const cutoffMs = new Date(state.markAllBefore).getTime();
    if (Number.isFinite(cutoffMs)) {
      const createdMs = order.createdAt ? new Date(order.createdAt).getTime() : NaN;
      if (!Number.isFinite(createdMs)) return true;
      return createdMs <= cutoffMs;
    }
  }

  return false;
}

async function fetchServerSeenState(): Promise<StaffOrderSeenState | null> {
  try {
    const token = await getStaffAuthBearerToken(auth);
    if (!token) return null;
    const res = await fetch('/api/orders/seen-state', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.ok && data?.state) {
      return mergeOrderSeenStates(data.state, null);
    }
  } catch {}
  return null;
}

async function postServerMarkOrderSeen(orderId: string): Promise<void> {
  try {
    const token = await getStaffAuthBearerToken(auth);
    if (!token) return;
    await fetch(`/api/orders/${encodeURIComponent(orderId)}/seen`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {}
}

async function postServerMarkAllSeen(upToIso: string): Promise<void> {
  try {
    const token = await getStaffAuthBearerToken(auth);
    if (!token) return;
    await fetch('/api/orders/seen-all', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ upToIso }),
    });
  } catch {}
}

export function useOrderSeenState(
  currentStaff?: StaffUser | null,
  currentRole?: UserRole | string
) {
  const staffKey = useMemo(
    () => resolveSeenStaffKey(currentStaff, currentRole),
    [currentStaff, currentRole]
  );

  const [seenState, setSeenState] = useState<StaffOrderSeenState>(() =>
    readLocalSeenState(staffKey)
  );
  const seenStateRef = useRef<StaffOrderSeenState>(seenState);
  seenStateRef.current = seenState;

  // Sync across staff switch, Firestore, Express server, and intra-tab events
  useEffect(() => {
    let active = true;
    const initialLocal = readLocalSeenState(staffKey);
    seenStateRef.current = initialLocal;
    setSeenState(initialLocal);

    const applyRemoteMerge = (incoming: Partial<StaffOrderSeenState>) => {
      const merged = mergeOrderSeenStates(seenStateRef.current, incoming);
      seenStateRef.current = merged;
      writeLocalSeenState(staffKey, merged);
      setSeenState((prev) => mergeOrderSeenStates(prev, incoming));
    };

    // 1. Hydrate from Firestore staffPreferences/{staffKey}.ordersSeenState
    getStaffOrderSeenStateFromDB(staffKey)
      .then((remote) => {
        if (!active || !remote) return;
        applyRemoteMerge(remote);
      })
      .catch(() => {});

    // 2. Hydrate from Express backend (for local dev / non-Firebase session)
    fetchServerSeenState().then((serverState) => {
      if (!active || !serverState) return;
      applyRemoteMerge(serverState);
    });

    // 3. Live Firestore subscription
    const unsub = subscribeToStaffOrderSeenState(staffKey, (remote) => {
      if (!active) return;
      applyRemoteMerge(remote);
    });

    // 4. Same-tab instant sync between AdminOrders and AdminPortal sidebar
    const onSeenUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail || detail.staffKey !== staffKey || !detail.state) return;
      applyRemoteMerge(detail.state);
    };
    window.addEventListener(ORDER_SEEN_UPDATED_EVENT, onSeenUpdated);

    return () => {
      active = false;
      unsub();
      window.removeEventListener(ORDER_SEEN_UPDATED_EVENT, onSeenUpdated);
    };
  }, [staffKey]);

  const markOrderSeen = useCallback(
    (orderId?: string | null) => {
      const cleanId = String(orderId || '').trim();
      if (!cleanId) return;

      const current = seenStateRef.current;
      if (current.seenOrderIds.includes(cleanId)) return;

      const next = mergeOrderSeenStates(current, { seenOrderIds: [cleanId] });
      seenStateRef.current = next;
      setSeenState((prev) =>
        prev.seenOrderIds.includes(cleanId)
          ? prev
          : mergeOrderSeenStates(prev, { seenOrderIds: [cleanId] })
      );
      writeLocalSeenState(staffKey, next);
      emitSeenStateUpdated(staffKey, next);
      saveStaffOrderSeenStateToDB(staffKey, next).catch(() => {});
      postServerMarkOrderSeen(cleanId).catch(() => {});
    },
    [staffKey]
  );

  const markAllSeen = useCallback(
    (ordersToCover?: Order[]) => {
      let maxMs = Date.now();
      if (Array.isArray(ordersToCover)) {
        for (const ord of ordersToCover) {
          if (!ord?.createdAt) continue;
          const ms = new Date(ord.createdAt).getTime();
          if (Number.isFinite(ms) && ms > maxMs) maxMs = ms;
        }
      }
      const upToIso = new Date(maxMs).toISOString();

      const next = mergeOrderSeenStates(seenStateRef.current, { markAllBefore: upToIso });
      seenStateRef.current = next;
      setSeenState((prev) => mergeOrderSeenStates(prev, { markAllBefore: upToIso }));
      writeLocalSeenState(staffKey, next);
      emitSeenStateUpdated(staffKey, next);
      saveStaffOrderSeenStateToDB(staffKey, next).catch(() => {});
      postServerMarkAllSeen(upToIso).catch(() => {});
    },
    [staffKey]
  );

  const isOrderSeen = useCallback(
    (order: Order | null | undefined) => isOrderSeenByStaff(order, seenState),
    [seenState]
  );

  return {
    seenState,
    isOrderSeen,
    markOrderSeen,
    markAllSeen,
  };
}
