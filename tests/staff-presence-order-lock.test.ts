import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Polyfill minimal browser globals if imported modules touch window/localStorage
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = {
    location: { hostname: 'localhost', origin: 'http://localhost:3000', href: 'http://localhost:3000' },
  };
}
if (typeof (globalThis as any).localStorage === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
}

import {
  STAFF_HEARTBEAT_INTERVAL_MS,
  STAFF_ONLINE_WINDOW_MS,
  isStaffPresenceOnline,
  formatBanglaRelativeTime,
  formatBanglaLockElapsed,
  buildLiveTeamPresenceList,
  computeSuggestedModerator,
} from '../src/lib/staffPresenceService.ts';
import {
  PRESENCE_HEARTBEAT_INTERVAL_MS,
  PRESENCE_STALE_TIMEOUT_MS,
  ORDER_IDLE_WARNING_MS,
  ORDER_IDLE_GRACE_MS,
  TAKEOVER_REQUEST_TTL_MS,
  WAIT_QUEUE_TURN_TTL_MS,
  OrderLockedError,
  buildOrderLockedErrorMessage,
  getOrderActiveLock,
  isOrderLockedByOther,
  isOrderLockedByMe,
  isTakeoverRequestPending,
} from '../src/lib/orderPresenceService.ts';
import {
  computeOrderListAgeDisplay,
  getCustomerOtherOrders,
  normalizeCanonicalStage,
} from '../src/utils/orderStatusMachine.ts';
import type { Order, StaffUser } from '../src/types/index.ts';

function runTests() {
  const now = Date.parse('2026-12-11T10:00:00.000Z');

  // 1. Timing constants match exact spec
  assert.equal(STAFF_HEARTBEAT_INTERVAL_MS, 30_000, 'Staff heartbeat must be 30s');
  assert.equal(STAFF_ONLINE_WINDOW_MS, 90_000, 'Staff online window must be 90s');
  assert.equal(PRESENCE_HEARTBEAT_INTERVAL_MS, 30_000, 'Order lock heartbeat must be 30s');
  assert.equal(PRESENCE_STALE_TIMEOUT_MS, 120_000, 'Order lock expiry must be 2m');
  assert.equal(ORDER_IDLE_WARNING_MS, 300_000, 'Idle warning must be 5m');
  assert.equal(ORDER_IDLE_GRACE_MS, 60_000, 'Idle confirmation grace must be 60s');
  assert.equal(TAKEOVER_REQUEST_TTL_MS, 60_000, 'Takeover request expiry must be 60s');
  assert.equal(WAIT_QUEUE_TURN_TTL_MS, 30_000, 'Wait queue turn must be 30s');

  // 2. Staff online/offline 90-second rule
  assert.equal(isStaffPresenceOnline(new Date(now - 30_000).toISOString(), true, now), true);
  assert.equal(isStaffPresenceOnline(new Date(now - 90_000).toISOString(), true, now), true);
  assert.equal(isStaffPresenceOnline(new Date(now - 91_000).toISOString(), true, now), false);
  assert.equal(isStaffPresenceOnline(new Date(now - 5_000).toISOString(), false, now), false);

  // 3. Bangla relative time & elapsed lock time
  assert.equal(formatBanglaRelativeTime(new Date(now - 10 * 60_000).toISOString(), now), '১০ মিনিট আগে');
  assert.equal(formatBanglaRelativeTime(new Date(now - 2 * 3600_000).toISOString(), now), '২ ঘণ্টা আগে');
  assert.equal(formatBanglaLockElapsed(new Date(now - 3 * 60_000).toISOString(), now), '৩ মিনিট ধরে কাজ করছেন');

  // 4. Order lock active / expiry / ownership & exact Bangla error message
  const lockedOrder: Partial<Order> = {
    id: 'KB-900001',
    lockByStaffId: 'staff-raju',
    lockByStaffName: 'রাজু',
    lockAt: new Date(now - 60_000).toISOString(),
    lockHeartbeatAt: new Date(now - 10_000).toISOString(),
    lockExpiresAt: new Date(now + 110_000).toISOString(),
  };
  assert.ok(getOrderActiveLock(lockedOrder, now), 'Active lock should be returned');
  assert.equal(isOrderLockedByMe(lockedOrder, 'staff-raju', now), true);
  assert.equal(isOrderLockedByOther(lockedOrder, 'staff-nabila', now), true);
  assert.equal(isOrderLockedByOther(lockedOrder, 'staff-raju', now), false);

  // After 2-minute lock expiry
  assert.equal(getOrderActiveLock(lockedOrder, now + 120_000), null, 'Expired lock should return null');
  assert.equal(isOrderLockedByOther(lockedOrder, 'staff-nabila', now + 120_000), false);

  // Exact Bangla data-layer rejection message
  const lockErr = new OrderLockedError('KB-900001', 'staff-raju', 'রাজু');
  assert.equal(lockErr.message, 'অর্ডারটি এখন রাজু-এর কাছে লক করা আছে');
  assert.equal(buildOrderLockedErrorMessage('রাজু'), 'অর্ডারটি এখন রাজু-এর কাছে লক করা আছে');

  // 5. Takeover request 60s expiry
  assert.equal(
    isTakeoverRequestPending(
      {
        fromStaffId: 'staff-nabila',
        fromStaffName: 'নাবিলা',
        toStaffId: 'staff-raju',
        toStaffName: 'রাজু',
        requestedAt: new Date(now - 20_000).toISOString(),
        expiresAt: new Date(now + 40_000).toISOString(),
        status: 'pending',
      },
      now
    ),
    true
  );
  assert.equal(
    isTakeoverRequestPending(
      {
        fromStaffId: 'staff-nabila',
        fromStaffName: 'নাবিলা',
        toStaffId: 'staff-raju',
        toStaffName: 'রাজু',
        requestedAt: new Date(now - 70_000).toISOString(),
        expiresAt: new Date(now - 10_000).toISOString(),
        status: 'pending',
      },
      now
    ),
    false
  );

  // 6. Workload balance suggestion (fewest claimed orders among online moderators)
  const staffList: StaffUser[] = [
    {
      id: 'mod-1',
      name: 'রাজু',
      email: 'raju@test.com',
      role: 'moderator',
      lastSeenAt: new Date(now - 10_000).toISOString(),
      isOnline: true,
    },
    {
      id: 'mod-2',
      name: 'নাবিলা',
      email: 'nabila@test.com',
      role: 'moderator',
      lastSeenAt: new Date(now - 15_000).toISOString(),
      isOnline: true,
    },
    {
      id: 'mod-3',
      name: 'করিম',
      email: 'karim@test.com',
      role: 'moderator',
      lastSeenAt: new Date(now - 5 * 60_000).toISOString(),
      isOnline: false,
    },
  ];
  const sampleOrders = [
    { id: 'KB-1', orderStatus: 'Pending', handledByStaffId: 'mod-1', customerMobile: '01711000001' },
    { id: 'KB-2', orderStatus: 'Confirmed', handledByStaffId: 'mod-1', customerMobile: '01711000002' },
    { id: 'KB-3', orderStatus: 'Pending', handledByStaffId: 'mod-2', customerMobile: '01711000001' },
    { id: 'KB-4', orderStatus: 'Delivered', handledByStaffId: 'mod-2', customerMobile: '01711000001' },
    { id: 'KB-5', orderStatus: 'Returned', handledByStaffId: 'mod-2', customerMobile: '01711000001' },
  ] as unknown as Order[];

  const team = buildLiveTeamPresenceList({
    staffList,
    presenceMap: {},
    orders: sampleOrders,
    nowMs: now,
  });
  const suggested = computeSuggestedModerator(team);
  assert.equal(suggested?.staffId, 'mod-2', 'Online moderator with fewest active claimed orders should be suggested');
  assert.equal(team.find((m) => m.staffId === 'mod-3')?.isOnline, false, 'Offline moderator must stay offline');

  // 7. Pending aging thresholds (>6h amber, >24h red)
  const age5h = computeOrderListAgeDisplay(
    { id: 'A1', orderStatus: 'Pending', createdAt: new Date(now - 5 * 3600_000).toISOString() } as Order,
    now
  );
  const age8h = computeOrderListAgeDisplay(
    { id: 'A2', orderStatus: 'Pending', createdAt: new Date(now - 8 * 3600_000).toISOString() } as Order,
    now
  );
  const age26h = computeOrderListAgeDisplay(
    { id: 'A3', orderStatus: 'Pending', createdAt: new Date(now - 26 * 3600_000).toISOString() } as Order,
    now
  );
  assert.equal(age5h.severity, 'normal');
  assert.equal(age8h.severity, 'amber');
  assert.equal(age26h.severity, 'red');

  // 8. Repeat-customer counts (Delivered + Returned)
  const otherForPhone = getCustomerOtherOrders(sampleOrders[0], sampleOrders);
  assert.equal(otherForPhone.length, 3);
  assert.equal(otherForPhone.filter((o) => normalizeCanonicalStage(o.orderStatus) === 'Delivered').length, 1);
  assert.equal(otherForPhone.filter((o) => normalizeCanonicalStage(o.orderStatus) === 'Returned').length, 1);

  // 9. Verify local baseline data untouched
  const dataDir = path.resolve(process.cwd(), 'data');
  const ordersJson = JSON.parse(fs.readFileSync(path.join(dataDir, 'server_orders.json'), 'utf8'));
  const staffJson = JSON.parse(fs.readFileSync(path.join(dataDir, 'server_staff.json'), 'utf8'));
  const settingsJson = JSON.parse(fs.readFileSync(path.join(dataDir, 'server_settings.json'), 'utf8'));
  assert.equal(Array.isArray(ordersJson) ? ordersJson.length : 0, 8, 'Baseline orders count must remain 8');
  assert.equal(Array.isArray(staffJson) ? staffJson.length : 0, 2, 'Baseline staff count must remain 2');
  assert.equal(Object.keys(settingsJson).length, 110, 'Baseline settings keys must remain 110');

  console.log('ALL STAFF PRESENCE & ORDER LOCK CHECKS PASSED!');
}

runTests();
