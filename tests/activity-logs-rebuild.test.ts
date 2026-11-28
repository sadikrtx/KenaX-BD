import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ActivityLog, StaffUser } from '../src/types/index.ts';
import {
  buildActivityLogsCsv,
  buildDeletionTombstone,
  computeEntryDateBounds,
  computeRetentionCandidates,
  computeWeeklySummary,
  detectSuspiciousLogs,
  extractBeforeAfterDiff,
  groupConsecutiveBursts,
  isSensitiveActivity,
  resolveEntityJumpTarget,
  toBnNumber,
} from '../src/components/admin/activity-logs/activityLogUtils.ts';
import { ActivityLogCharts } from '../src/components/admin/activity-logs/ActivityLogCharts.tsx';
import { AdminActivityLogs } from '../src/components/admin/AdminActivityLogs.tsx';
import {
  appendActivityLogToStore,
  deleteActivityLogsFromStore,
  getAllActivityLogsFromStore,
  parseUserAgentSummary,
} from '../src/db/activityLogs.ts';

const superAdminStaff: StaffUser = {
  id: 'staff-super-1',
  name: 'Sadikur Rahman',
  email: 'sadikrtx3060@gmail.com',
  role: 'super_admin',
  permissions: [],
  isActive: true,
  status: 'active',
};

const now = Date.now();
const isoAgo = (msAgo: number) => new Date(now - msAgo).toISOString();
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_MS = 60 * 1000;

function runTests() {
  console.log('=== Activity Logs Full Rebuild Verification Suite ===\n');

  // 1. Worked checks: Product edit, Order status change, Failed login
  const productEditLog: ActivityLog = {
    id: 'log-prod-edit-1',
    staffId: superAdminStaff.id,
    staffName: superAdminStaff.name,
    staffEmail: superAdminStaff.email,
    staffRole: 'super_admin',
    action: 'Product Updated',
    module: 'Products',
    targetId: 'SKU-PRO-99',
    productId: 'prod-99',
    entityType: 'product',
    entityId: 'prod-99',
    before: { price: '৳1200', stock: 10 },
    after: { price: '৳1050', stock: 15 },
    details: 'Updated Wireless Earbuds (SKU-PRO-99): Price: ৳1200 → ৳1050 | Stock: 10 → 15',
    timestamp: isoAgo(15 * MIN_MS),
    ipAddress: '103.92.11.45',
    device: 'Chrome · Windows',
  };

  const orderStatusLog: ActivityLog = {
    id: 'log-ord-status-1',
    staffId: superAdminStaff.id,
    staffName: superAdminStaff.name,
    staffEmail: superAdminStaff.email,
    staffRole: 'super_admin',
    action: 'Order Status Updated',
    module: 'Orders',
    targetId: 'KX-100452',
    orderId: 'KX-100452',
    entityType: 'order',
    entityId: 'KX-100452',
    fromStatus: 'Pending',
    toStatus: 'Confirmed',
    before: { status: 'Pending' },
    after: { status: 'Confirmed', courier: 'Steadfast' },
    details: 'Order #KX-100452: Pending → Confirmed by Sadikur Rahman (super_admin) | Courier: Steadfast',
    timestamp: isoAgo(10 * MIN_MS),
    ipAddress: '103.92.11.45',
    device: 'Chrome · Windows',
  };

  const prodDiff = extractBeforeAfterDiff(productEditLog);
  assert.equal(prodDiff.length, 2, 'Product edit should extract 2 before->after diffs');
  assert.equal(prodDiff[0].before, '৳1200');
  assert.equal(prodDiff[0].after, '৳1050');
  const prodJump = resolveEntityJumpTarget(productEditLog);
  assert.deepEqual(prodJump?.entityType, 'product');
  assert.equal(prodJump?.entityId, 'prod-99');

  const orderDiff = extractBeforeAfterDiff(orderStatusLog);
  assert.ok(orderDiff.some((d) => d.field === 'status' && d.before === 'Pending' && d.after === 'Confirmed'));
  const orderJump = resolveEntityJumpTarget(orderStatusLog);
  assert.equal(orderJump?.entityType, 'order');
  assert.equal(orderJump?.entityId, 'KX-100452');
  console.log('PASS [1]: Product edit & Order status change produce structured before->after diffs + working jump targets');

  // 2. Burst grouping on realistic 48-entry dataset (37 consecutive permission toggles + 1 coupon + 10 consecutive permission toggles)
  const dataset48: ActivityLog[] = [];
  for (let i = 0; i < 37; i++) {
    dataset48.push({
      id: `log-perm-a-${i}`,
      staffId: superAdminStaff.id,
      staffName: superAdminStaff.name,
      staffEmail: superAdminStaff.email,
      staffRole: 'super_admin',
      action: 'Muse Permission Updated',
      module: 'Permissions',
      targetId: `perm_${i}`,
      details: `Permission toggle perm_${i}: ON → OFF`,
      timestamp: isoAgo((100 + i) * MIN_MS),
      ipAddress: '103.92.11.45',
      // Older entries have NO device — must stay blank!
    });
  }
  dataset48.push({
    id: 'log-coupon-1',
    staffId: superAdminStaff.id,
    staffName: superAdminStaff.name,
    staffEmail: superAdminStaff.email,
    staffRole: 'super_admin',
    action: 'Coupon Created',
    module: 'Coupons',
    targetId: 'WELCOME10',
    details: 'Created coupon WELCOME10 (10% discount)',
    timestamp: isoAgo(150 * MIN_MS),
    ipAddress: '103.92.11.45',
  });
  for (let i = 0; i < 10; i++) {
    dataset48.push({
      id: `log-perm-b-${i}`,
      staffId: superAdminStaff.id,
      staffName: superAdminStaff.name,
      staffEmail: superAdminStaff.email,
      staffRole: 'super_admin',
      action: 'Muse Permission Updated',
      module: 'Permissions',
      targetId: `perm_b_${i}`,
      details: `Permission toggle perm_b_${i}: OFF → ON`,
      timestamp: isoAgo((200 + i) * MIN_MS),
      ipAddress: '103.92.11.45',
    });
  }
  assert.equal(dataset48.length, 48);
  const grouped48 = groupConsecutiveBursts(dataset48);
  assert.equal(grouped48.length, 3, '48 entries (37 + 1 + 10) should collapse into exactly 3 display rows');
  assert.equal(grouped48[0].type, 'burst');
  assert.equal((grouped48[0] as any).count, 37);
  assert.equal(grouped48[1].type, 'single');
  assert.equal(grouped48[2].type, 'burst');
  assert.equal((grouped48[2] as any).count, 10);
  // Stored detail sentence must stay verbatim
  assert.equal(dataset48[0].details, 'Permission toggle perm_0: ON → OFF');
  // Legacy arrow parsing still extracts before -> after without rewriting stored text
  const legacyDiff = extractBeforeAfterDiff(dataset48[0]);
  assert.equal(legacyDiff.length, 1);
  assert.equal(legacyDiff[0].after, 'OFF');
  assert.equal(isSensitiveActivity(dataset48[0]).sensitive, true, 'Permission OFF must be marked sensitive');
  console.log('PASS [2]: Burst collapsing on 48 entries (37 + 1 + 10 -> 3 expandable rows) + verbatim details + sensitive permission OFF');

  // 3. Suspicious "নজর দিন" detector: 5+ failed logins/IP/1h & 01:00–05:00 Dhaka delete/money
  const suspiciousLogs: ActivityLog[] = [];
  for (let i = 0; i < 5; i++) {
    suspiciousLogs.push({
      id: `fail-ip-burst-${i}`,
      staffName: 'intruder@example.com',
      staffRole: 'unknown',
      action: 'Failed Login Attempt',
      module: 'Auth',
      targetId: 'intruder@example.com',
      details: 'Failed login attempt for "intruder@example.com": Incorrect password',
      timestamp: isoAgo((20 - i * 3) * MIN_MS),
      ipAddress: '185.220.101.9',
      device: parseUserAgentSummary('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0'),
    });
  }
  // 02:30 Asia/Dhaka = 20:30 UTC previous day
  const lateNightMoney: ActivityLog = {
    id: 'night-money-1',
    staffName: 'Staff A',
    staffRole: 'admin',
    action: 'Expense Deleted',
    module: 'Costs',
    targetId: 'exp-999',
    entityType: 'money',
    details: 'Removed expense record at night',
    timestamp: '2026-11-20T20:30:00.000Z', // 02:30 Asia/Dhaka (+06:00)
    ipAddress: '103.55.12.4',
  };
  const daytimeMoney: ActivityLog = {
    id: 'day-money-1',
    staffName: 'Staff A',
    staffRole: 'admin',
    action: 'Expense Recorded',
    module: 'Costs',
    targetId: 'exp-1000',
    entityType: 'money',
    details: 'Added expense record during day',
    timestamp: '2026-11-20T08:30:00.000Z', // 14:30 Asia/Dhaka (+06:00)
    ipAddress: '103.55.12.4',
  };
  const flags = detectSuspiciousLogs([...suspiciousLogs, lateNightMoney, daytimeMoney]);
  for (let i = 0; i < 5; i++) {
    assert.ok(flags.has(`fail-ip-burst-${i}`), `Failed login #${i} in 5-burst must be flagged`);
  }
  assert.ok(flags.has('night-money-1'), '02:30 Asia/Dhaka delete/money must be flagged');
  assert.equal(flags.has('day-money-1'), false, '14:30 Asia/Dhaka money action must NOT be flagged');
  assert.equal(suspiciousLogs[0].device, 'Chrome · Windows');
  console.log('PASS [3]: Suspicious "নজর দিন" detector verified (5+ failed logins/IP/1h & 01:00-05:00 Dhaka delete/money)');

  // 4. Weekly summary counts
  const museLog: ActivityLog = {
    id: 'muse-log-1',
    staffName: 'Muse AI',
    staffRole: 'integration',
    source: 'muse_integration',
    action: 'Stock Synced',
    module: 'Inventory',
    targetId: 'SKU-1',
    details: 'Synced inventory',
    timestamp: isoAgo(2 * DAY_MS),
  };
  const otherStaffLog: ActivityLog = {
    id: 'other-log-1',
    staffId: 'staff-mod-2',
    staffName: 'Nadia Islam',
    staffEmail: 'nadia@kenaxbd.com',
    staffRole: 'moderator',
    action: 'Order Confirmed',
    module: 'Orders',
    targetId: 'KX-100453',
    details: 'Confirmed order',
    timestamp: isoAgo(1 * DAY_MS),
  };
  const summary = computeWeeklySummary([productEditLog, orderStatusLog, museLog, otherStaffLog], superAdminStaff, now);
  assert.equal(summary.selfCount, 2);
  assert.equal(summary.museCount, 1);
  assert.equal(summary.otherStaffCount, 1);
  assert.equal(summary.textBn, 'এই সপ্তাহে — তুমি ২ টি কাজ · Muse AI ১ টি · অন্য staff ১ টি');
  console.log('PASS [4]: Weekly summary line computed strictly from real counts');

  // 5. Retention = 7 days -> forecast matches manual count -> delete leaves ONE permanent tombstone & nothing else old
  const oldLog1: ActivityLog = {
    ...productEditLog,
    id: 'old-log-1',
    timestamp: isoAgo(12 * DAY_MS),
  };
  const oldLog2: ActivityLog = {
    ...orderStatusLog,
    id: 'old-log-2',
    timestamp: isoAgo(9 * DAY_MS),
  };
  const recentLog: ActivityLog = {
    ...orderStatusLog,
    id: 'recent-log-1',
    timestamp: isoAgo(2 * DAY_MS),
  };
  const existingTombstone: ActivityLog = buildDeletionTombstone({
    deletedCount: 3,
    mode: 'auto',
    retentionDays: 7,
    actorName: superAdminStaff.name,
    actorEmail: superAdminStaff.email,
    actorRole: 'super_admin',
    nowIso: isoAgo(20 * DAY_MS), // Older than 7 days, MUST NOT be counted or deleted!
  });

  const mixedLogs = [recentLog, oldLog2, oldLog1, existingTombstone];
  const forecast7d = computeRetentionCandidates(mixedLogs, 7, now);
  assert.equal(forecast7d.candidates.length, 2, '7-day forecast must count exact 2 old non-tombstone entries and exclude old tombstone');

  // Test server store persistence + tombstone preservation (using isolated preview store file backup/restore)
  const previewFile = path.join(process.cwd(), 'data', 'preview_server_activity_logs.json');
  const prevExisted = fs.existsSync(previewFile);
  const prevBackup = prevExisted ? fs.readFileSync(previewFile, 'utf-8') : null;
  try {
    fs.mkdirSync(path.dirname(previewFile), { recursive: true });
    fs.writeFileSync(previewFile, '[]', 'utf-8');
    for (const entry of mixedLogs) {
      appendActivityLogToStore(entry, true);
    }
    const newTombstone = buildDeletionTombstone({
      deletedCount: forecast7d.candidates.length,
      mode: 'manual_expired',
      retentionDays: 7,
      actorName: superAdminStaff.name,
      actorEmail: superAdminStaff.email,
      actorRole: 'super_admin',
      nowIso: new Date(now).toISOString(),
    });
    const delRes = deleteActivityLogsFromStore(
      {
        ids: forecast7d.candidates.map((c) => c.id),
        tombstone: newTombstone,
      },
      true
    );
    assert.equal(delRes.deletedCount, 2, 'Must delete exactly the 2 expired entries');
    const afterDelete = getAllActivityLogsFromStore(true);
    assert.equal(afterDelete.some((l) => l.id === 'old-log-1'), false);
    assert.equal(afterDelete.some((l) => l.id === 'old-log-2'), false);
    assert.equal(afterDelete.some((l) => l.id === 'recent-log-1'), true);
    assert.equal(afterDelete.some((l) => l.id === existingTombstone.id), true, 'Previous tombstone must remain undeleted');
    assert.equal(afterDelete.some((l) => l.id === newTombstone.id && l.isTombstone), true, 'New tombstone must exist');

    // Even deleteAll must NEVER remove tombstones
    deleteActivityLogsFromStore({ deleteAll: true }, true);
    const afterDeleteAll = getAllActivityLogsFromStore(true);
    assert.equal(afterDeleteAll.length, 2, 'Only the 2 permanent tombstones remain after deleteAll');
    assert.ok(afterDeleteAll.every((l) => l.isTombstone));
  } finally {
    if (prevExisted && prevBackup !== null) {
      fs.writeFileSync(previewFile, prevBackup, 'utf-8');
    } else if (fs.existsSync(previewFile)) {
      fs.unlinkSync(previewFile);
    }
  }
  console.log('PASS [5]: Retention 7-day forecast == manual count, delete leaves permanent tombstone, tombstones never auto/bulk deleted');

  // 6. Role-based visibility & SSR rendering checks (Super Admin vs non-Super-Admin, no Sync button, responsive markup)
  const superAdminHtml = renderToStaticMarkup(
    React.createElement(AdminActivityLogs, {
      logs: dataset48,
      currentRole: 'super_admin',
      currentStaff: superAdminStaff,
    })
  );
  assert.ok(superAdminHtml.includes('Log রাখার মেয়াদ'), 'Super Admin MUST see retention card');
  assert.ok(superAdminHtml.includes('মেয়াদের বাইরের গুলো মুছুন'), 'Super Admin MUST see manual expired delete');
  assert.ok(superAdminHtml.includes('সব মুছুন'), 'Super Admin MUST see delete-all button');
  assert.equal(superAdminHtml.includes('>Sync<'), false, 'Redundant Sync button MUST be removed');
  assert.ok(superAdminHtml.includes('৩৭ টি ধারাবাহিক কাজ'), 'Burst of 37 entries must render collapsed count');
  assert.ok(superAdminHtml.includes('সবচেয়ে সক্রিয়:'), 'Single-actor Top-Active must collapse to plain summary line');
  assert.ok(superAdminHtml.includes('hidden md:block') && superAdminHtml.includes('md:hidden'), 'Desktop table + mobile 360px stacked cards must both be wired');
  assert.ok(superAdminHtml.includes('value="25"') && superAdminHtml.includes('value="50"') && superAdminHtml.includes('value="100"'), '25/50/100 per-page selector preserved');

  for (const role of ['admin', 'manager', 'moderator'] as const) {
    const nonSuperHtml = renderToStaticMarkup(
      React.createElement(AdminActivityLogs, {
        logs: dataset48,
        currentRole: role,
        currentStaff: { ...superAdminStaff, role },
      })
    );
    assert.equal(nonSuperHtml.includes('Log রাখার মেয়াদ'), false, `${role} must NOT see retention card`);
    assert.equal(nonSuperHtml.includes('মেয়াদের বাইরের গুলো মুছুন'), false, `${role} must NOT see expired delete`);
    assert.equal(nonSuperHtml.includes('সব মুছুন'), false, `${role} must NOT see delete-all`);
  }
  console.log('PASS [6]: Super Admin sees retention controls; admin/manager/moderator see ZERO retention/delete controls; no Sync button; single-actor bar collapses; responsive & pagination preserved');

  // 7. Charts strictly follow filtered subset & Export CSV matches filtered view
  const couponsOnly = dataset48.filter((l) => l.module === 'Coupons');
  const filteredChartsHtml = renderToStaticMarkup(
    React.createElement(ActivityLogCharts, {
      filteredLogs: couponsOnly,
      activeModule: 'coupons',
      activeActionType: 'all',
      activeActor: 'all',
      onSelectModule: () => {},
      onSelectActionType: () => {},
      onSelectActor: () => {},
    })
  );
  assert.ok(filteredChartsHtml.includes('কুপন'), 'Filtered chart must reflect Coupons');
  assert.equal(filteredChartsHtml.includes('পারমিশন'), false, 'Filtered chart must NOT include filtered-out Permissions module');

  const csvFiltered = buildActivityLogsCsv([productEditLog, dataset48[0]]);
  const csvLines = csvFiltered.trim().split('\n');
  assert.equal(csvLines.length, 3, 'CSV must have header + exact 2 filtered rows');
  assert.ok(csvLines[1].includes('log-prod-edit-1') && csvLines[1].includes('Chrome · Windows'));
  assert.ok(csvLines[2].includes('log-perm-a-0') && csvLines[2].endsWith('"","NO"'), 'Older entry without device must export blank device (never backfilled)');

  const bounds = computeEntryDateBounds(dataset48);
  assert.ok(bounds.firstDate && bounds.lastDate, 'Entry date bounds must compute cleanly');
  assert.equal(toBnNumber(48), '৪৮');
  console.log('PASS [7]: Charts dynamically follow filter, CSV export matches filtered view, older entries keep blank device');

  console.log('\nALL 7 ACTIVITY LOGS REBUILD CHECKS PASSED!');
}

runTests();
