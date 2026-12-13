import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import type { Order, StaffPresenceRecord, StaffUser } from '../types/index.ts';
import { toBanglaDigits } from '../utils/orderStatusMachine.ts';

// ============================================================================
// PART 1: Staff Online / Offline Presence Service
// - Heartbeat every 30 seconds updating `lastSeenAt` on `/staff/{staffId}`
//   and mirroring zero-PII live presence on `/staffPresence/{staffId}`.
// - Online = `lastSeenAt` within the last 90 seconds (and `isOnline !== false`).
// ============================================================================

export const STAFF_HEARTBEAT_INTERVAL_MS = 30_000; // 30 seconds
export const STAFF_ONLINE_WINDOW_MS = 90_000; // 90 seconds

export function isStaffPresenceOnline(
  lastSeenAt?: string | null,
  isOnlineFlag?: boolean,
  nowMs: number = Date.now()
): boolean {
  if (isOnlineFlag === false) return false;
  if (!lastSeenAt) return false;
  const seenMs = Date.parse(lastSeenAt);
  if (!Number.isFinite(seenMs)) return false;
  return nowMs - seenMs <= STAFF_ONLINE_WINDOW_MS;
}

/**
 * Formats relative Bangla time for Staff offline status ("২ ঘণ্টা আগে")
 * and Shared Call Log ("১০ মিনিট আগে").
 */
export function formatBanglaRelativeTime(
  iso?: string | null,
  nowMs: number = Date.now()
): string {
  if (!iso) return 'অজানা';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'অজানা';
  const diffMs = Math.max(0, nowMs - ts);
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'এইমাত্র';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${toBanglaDigits(diffMin)} মিনিট আগে`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${toBanglaDigits(diffHours)} ঘণ্টা আগে`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${toBanglaDigits(diffDays)} দিন আগে`;
  const diffMonths = Math.floor(diffDays / 30);
  return `${toBanglaDigits(diffMonths)} মাস আগে`;
}

/**
 * Formats live elapsed working duration for the Order Lock popup:
 * e.g. "৩ মিনিট ধরে কাজ করছেন" / "১ মিনিটের কম সময় ধরে কাজ করছেন".
 */
export function formatBanglaLockElapsed(
  lockAt?: string | null,
  nowMs: number = Date.now()
): string {
  if (!lockAt) return 'এইমাত্র শুরু করেছেন';
  const ts = Date.parse(lockAt);
  if (!Number.isFinite(ts)) return 'এইমাত্র শুরু করেছেন';
  const diffMs = Math.max(0, nowMs - ts);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return '১ মিনিটের কম সময় ধরে কাজ করছেন';
  if (diffMin < 60) return `${toBanglaDigits(diffMin)} মিনিট ধরে কাজ করছেন`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (mins === 0) return `${toBanglaDigits(hours)} ঘণ্টা ধরে কাজ করছেন`;
  return `${toBanglaDigits(hours)} ঘণ্টা ${toBanglaDigits(mins)} মিনিট ধরে কাজ করছেন`;
}

/**
 * Sends a live presence heartbeat for the currently logged-in staff member.
 * Updates `/staff/{staffId}.lastSeenAt` AND mirrors zero-PII doc `/staffPresence/{staffId}`.
 */
export async function sendStaffPresenceHeartbeat(
  staff: StaffUser | null | undefined,
  activeOrderId?: string | null
): Promise<string | null> {
  if (!staff?.id || !auth?.currentUser) return null;
  const nowISO = new Date().toISOString();

  // 1. Update `lastSeenAt` directly on `/staff/{staffId}`
  try {
    await updateDoc(doc(db, 'staff', staff.id), {
      lastSeenAt: nowISO,
      lastSeenAtServer: serverTimestamp(),
      isOnline: true,
    });
  } catch {
    // Non-fatal if staff doc is not yet synced or bootstrap super admin uses a different doc ID
  }

  // 2. Mirror zero-PII presence to `/staffPresence/{staffId}` so all moderators see live online team
  try {
    const payload: Record<string, any> = {
      staffId: staff.id,
      staffName: staff.name || staff.email || 'Staff',
      staffRole: String(staff.role || 'moderator'),
      avatar: staff.avatar || null,
      lastSeenAt: nowISO,
      isOnline: true,
      activeOrderId: activeOrderId || null,
      updatedAtServer: serverTimestamp(),
    };
    await setDoc(doc(db, 'staffPresence', staff.id), payload, { merge: true });
  } catch {
    // Non-fatal on network hiccup; next 30s heartbeat will retry
  }

  return nowISO;
}

/**
 * Marks a staff member offline immediately upon explicit logout.
 */
export async function markStaffOfflineNow(staff: StaffUser | null | undefined): Promise<void> {
  if (!staff?.id || !auth?.currentUser) return;
  const nowISO = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'staff', staff.id), {
      lastSeenAt: nowISO,
      lastSeenAtServer: serverTimestamp(),
      isOnline: false,
    });
  } catch {}
  try {
    await setDoc(
      doc(db, 'staffPresence', staff.id),
      {
        staffId: staff.id,
        staffName: staff.name || staff.email || 'Staff',
        staffRole: String(staff.role || 'moderator'),
        avatar: staff.avatar || null,
        lastSeenAt: nowISO,
        isOnline: false,
        activeOrderId: null,
        updatedAtServer: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {}
}

/**
 * Live Firestore listener on `/staffPresence` for real-time team online/offline status.
 */
export function subscribeToStaffPresence(
  onUpdate: (records: Record<string, StaffPresenceRecord>) => void
): Unsubscribe {
  if (!auth?.currentUser) {
    onUpdate({});
    return () => {};
  }
  try {
    return onSnapshot(
      collection(db, 'staffPresence'),
      (snap) => {
        const map: Record<string, StaffPresenceRecord> = {};
        snap.forEach((docSnap) => {
          const raw = docSnap.data() as StaffPresenceRecord;
          const id = raw?.staffId || docSnap.id;
          if (!id) return;
          map[id] = {
            staffId: id,
            staffName: raw.staffName || 'Staff',
            staffRole: raw.staffRole || 'moderator',
            avatar: raw.avatar || undefined,
            lastSeenAt: raw.lastSeenAt || '',
            isOnline: raw.isOnline,
            activeOrderId: raw.activeOrderId || null,
          };
        });
        onUpdate(map);
      },
      (err) => {
        console.warn('[StaffPresence] listener warning:', err?.message || err);
      }
    );
  } catch {
    return () => {};
  }
}

export interface LiveTeamMemberStatus {
  staffId: string;
  name: string;
  role: string;
  avatar?: string;
  isOnline: boolean;
  lastSeenAt?: string;
  activeLockedOrderId: string | null;
  claimedCount: number;
}

const TERMINAL_ORDER_STATUSES = new Set([
  'delivered',
  'completed',
  'cancelled',
  'returned',
  'refunded',
  'spam',
  'fake order',
  'rejected',
]);

function isOrderLockStillValid(order: Order, nowMs: number): boolean {
  if (!order.lockByStaffId) return false;
  if (!order.lockExpiresAt) return false;
  const expMs = Date.parse(order.lockExpiresAt);
  if (!Number.isFinite(expMs)) return false;
  return expMs > nowMs;
}

/**
 * Merges `/staff` + `/staffPresence` + live `/orders` locks into a unified live team view.
 * Works identically for Super Admin (who sees full `/staff`) and Moderators (who see `/staffPresence`).
 */
export function buildLiveTeamPresenceList(params: {
  staffList: StaffUser[];
  presenceMap: Record<string, StaffPresenceRecord>;
  orders: Order[];
  currentStaff?: StaffUser | null;
  nowMs?: number;
}): LiveTeamMemberStatus[] {
  const { staffList, presenceMap, orders, currentStaff, nowMs = Date.now() } = params;

  const byId = new Map<
    string,
    {
      staffId: string;
      name: string;
      role: string;
      avatar?: string;
      lastSeenAt?: string;
      isOnlineFlag?: boolean;
      isSuspendedOrRemoved?: boolean;
    }
  >();

  for (const s of staffList) {
    if (!s?.id || s.isRemoved) continue;
    const isSuspended = s.isActive === false || s.status === 'suspended';
    byId.set(s.id, {
      staffId: s.id,
      name: s.name || s.email || 'Staff',
      role: String(s.role || 'moderator'),
      avatar: s.avatar,
      lastSeenAt: s.lastSeenAt || s.lastLogin,
      isOnlineFlag: s.isOnline,
      isSuspendedOrRemoved: isSuspended,
    });
  }

  for (const rec of Object.values(presenceMap)) {
    if (!rec?.staffId) continue;
    const existing = byId.get(rec.staffId);
    const existingSeenMs = existing?.lastSeenAt ? Date.parse(existing.lastSeenAt) : 0;
    const recSeenMs = rec.lastSeenAt ? Date.parse(rec.lastSeenAt) : 0;
    const latestSeen =
      Number.isFinite(recSeenMs) && recSeenMs >= (Number.isFinite(existingSeenMs) ? existingSeenMs : 0)
        ? rec.lastSeenAt
        : existing?.lastSeenAt || rec.lastSeenAt;
    const latestOnlineFlag =
      Number.isFinite(recSeenMs) && recSeenMs >= (Number.isFinite(existingSeenMs) ? existingSeenMs : 0)
        ? rec.isOnline
        : existing?.isOnlineFlag;

    byId.set(rec.staffId, {
      staffId: rec.staffId,
      name: existing?.name || rec.staffName || 'Staff',
      role: existing?.role || rec.staffRole || 'moderator',
      avatar: existing?.avatar || rec.avatar,
      lastSeenAt: latestSeen,
      isOnlineFlag: latestOnlineFlag,
      isSuspendedOrRemoved: existing?.isSuspendedOrRemoved || false,
    });
  }

  // Ensure current signed-in staff is always present & online
  if (currentStaff?.id && !currentStaff.isRemoved) {
    const existing = byId.get(currentStaff.id);
    byId.set(currentStaff.id, {
      staffId: currentStaff.id,
      name: currentStaff.name || existing?.name || 'Staff',
      role: String(currentStaff.role || existing?.role || 'moderator'),
      avatar: currentStaff.avatar || existing?.avatar,
      lastSeenAt: existing?.lastSeenAt || new Date(nowMs).toISOString(),
      isOnlineFlag: true,
      isSuspendedOrRemoved: false,
    });
  }

  // Compute active locked order and claimed order counts per staffId
  const lockedOrderByStaff = new Map<string, { orderId: string; lockAtMs: number }>();
  const claimedCountByStaff = new Map<string, number>();

  for (const order of orders) {
    if (!order?.id) continue;
    const lockActive = isOrderLockStillValid(order, nowMs);
    if (lockActive && order.lockByStaffId) {
      const lockAtMs = order.lockAt ? Date.parse(order.lockAt) : 0;
      const prev = lockedOrderByStaff.get(order.lockByStaffId);
      if (!prev || lockAtMs >= prev.lockAtMs) {
        lockedOrderByStaff.set(order.lockByStaffId, {
          orderId: order.siteOrderNumber || order.id,
          lockAtMs: Number.isFinite(lockAtMs) ? lockAtMs : 0,
        });
      }
    }

    const statusLower = String(order.orderStatus || '').trim().toLowerCase();
    const isTerminal = TERMINAL_ORDER_STATUSES.has(statusLower);
    if (!isTerminal) {
      const ownerId =
        (lockActive && order.lockByStaffId) ||
        order.handledByStaffId ||
        '';
      if (ownerId) {
        claimedCountByStaff.set(ownerId, (claimedCountByStaff.get(ownerId) || 0) + 1);
      }
    }
  }

  const results: LiveTeamMemberStatus[] = [];
  for (const entry of byId.values()) {
    if (entry.isSuspendedOrRemoved) continue;
    const isSelf = Boolean(currentStaff?.id && currentStaff.id === entry.staffId);
    const online = isSelf
      ? true
      : isStaffPresenceOnline(entry.lastSeenAt, entry.isOnlineFlag, nowMs);
    const locked = lockedOrderByStaff.get(entry.staffId);
    results.push({
      staffId: entry.staffId,
      name: entry.name,
      role: entry.role,
      avatar: entry.avatar,
      isOnline: online,
      lastSeenAt: entry.lastSeenAt,
      activeLockedOrderId: locked ? locked.orderId : null,
      claimedCount: claimedCountByStaff.get(entry.staffId) || 0,
    });
  }

  // Deterministic order: online first, then fewest claimed orders (for easy workload scanning), then name
  return results.sort((a, b) => {
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    if (a.claimedCount !== b.claimedCount) return a.claimedCount - b.claimedCount;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Workload balance suggestion (Part 3.2):
 * Returns the online moderator with the fewest claimed orders.
 * Prefers moderators / non-super_admin online staff; falls back to any online staff if only admins are online.
 * Suggestion ONLY — never auto-assigns.
 */
export function computeSuggestedModerator(
  teamList: LiveTeamMemberStatus[]
): LiveTeamMemberStatus | null {
  const onlineMembers = teamList.filter((m) => m.isOnline);
  if (onlineMembers.length === 0) return null;

  const onlineModerators = onlineMembers.filter((m) => m.role === 'moderator');
  const pool =
    onlineModerators.length > 0
      ? onlineModerators
      : onlineMembers.filter((m) => m.role !== 'super_admin').length > 0
      ? onlineMembers.filter((m) => m.role !== 'super_admin')
      : onlineMembers;

  return [...pool].sort((a, b) => {
    if (a.claimedCount !== b.claimedCount) return a.claimedCount - b.claimedCount;
    // Prefer free (not actively locked on another order) on ties
    const aBusy = a.activeLockedOrderId ? 1 : 0;
    const bBusy = b.activeLockedOrderId ? 1 : 0;
    if (aBusy !== bBusy) return aBusy - bBusy;
    return a.name.localeCompare(b.name);
  })[0] || null;
}
