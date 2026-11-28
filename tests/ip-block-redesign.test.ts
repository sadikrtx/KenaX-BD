import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCustomerIpSuggestions,
  computeIpBlockStats,
  filterAndPaginateBlockedIps,
  resolveEntryUserDisplay,
} from '../src/utils/ipManagementHelpers.ts';
import { isValidIpAddress, normalizeClientIp } from '../src/utils/ipBlockSystem.ts';
import {
  blockIp,
  unblockIp,
  deleteIpRecord,
  isIpBlocked,
} from '../src/db/ipTracker.ts';
import type { BlockedIpEntry, Order } from '../src/types/index.ts';

const readSrc = (relPath: string) => fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');

console.log('Running IP Block Page Redesign & Enforcement verification suite...');

// =========================================================================
// 1. Stat cards compute strictly from real data & match list counts
// =========================================================================
const sampleBlockedIps: BlockedIpEntry[] = [
  {
    id: 'ip_103_145_118_24',
    ip: '103.145.118.24',
    customerName: 'রাহিম উদ্দিন',
    reason: 'ভুয়া অর্ডার',
    status: 'blocked',
    blockedBy: 'Super Admin',
    blockedAt: '2026-11-26T10:00:00Z',
    sourceOrderId: 'ORD-1001',
  },
  {
    id: 'ip_103_145_118_25',
    ip: '103.145.118.25',
    customerName: 'করিম মিয়া (01711223344)',
    reason: 'স্প্যাম',
    status: 'blocked',
    blockedBy: 'Super Admin',
    blockedAt: '2026-11-26T10:05:00Z',
  },
  {
    id: 'ip_103_145_118_99',
    ip: '103.145.118.99',
    customerName: 'জামাল',
    reason: 'সন্দেহজনক',
    status: 'unblocked',
    blockedBy: 'Super Admin',
    blockedAt: '2026-11-25T10:00:00Z',
    unblockedBy: 'Super Admin',
    unblockedAt: '2026-11-26T09:00:00Z',
  },
];

const sampleOrders = [
  {
    id: 'ORD-1001',
    customerName: 'রাহিম উদ্দিন',
    customerMobile: '01712345678',
    customerIp: '103.145.118.24',
  },
  {
    id: 'ORD-1002',
    customerName: 'সাদিয়া আক্তার',
    customerMobile: '01819001122',
    customerIp: '118.179.44.12',
  },
] as unknown as Order[];

{
  const stats = computeIpBlockStats(sampleBlockedIps);
  assert.equal(stats.activeBlockedCount, 2, 'Active blocked count equals 2');
  assert.equal(stats.totalBlockCount, 3, 'Total blocks count equals 3');
}

// =========================================================================
// 2. Customer name/phone auto-suggest resolves real IP from orders
// =========================================================================
{
  const byName = buildCustomerIpSuggestions(sampleOrders, sampleBlockedIps, 'সাদিয়া');
  assert.equal(byName.length, 1);
  assert.equal(byName[0].ip, '118.179.44.12');
  assert.equal(byName[0].displayLabel, 'সাদিয়া আক্তার (01819001122)');

  const byPhone = buildCustomerIpSuggestions(sampleOrders, sampleBlockedIps, '0181900');
  assert.equal(byPhone.length, 1);
  assert.equal(byPhone[0].ip, '118.179.44.12');
}

// =========================================================================
// 3. User display sub-line enriches customerName with phone from orders
// =========================================================================
{
  const enriched = resolveEntryUserDisplay(sampleBlockedIps[0], sampleOrders);
  assert.equal(enriched, 'রাহিম উদ্দিন (01712345678)');

  const alreadyHasPhone = resolveEntryUserDisplay(sampleBlockedIps[1], sampleOrders);
  assert.equal(alreadyHasPhone, 'করিম মিয়া (01711223344)');
}

// =========================================================================
// 4. Filtering & pagination (default 25 per page, search by IP or reason)
// =========================================================================
{
  const activeOnly = sampleBlockedIps.filter((e) => e.status === 'blocked');
  const byReason = filterAndPaginateBlockedIps(activeOnly, {
    query: 'স্প্যাম',
    page: 1,
    perPage: 25,
    orders: sampleOrders,
  });
  assert.equal(byReason.totalFiltered, 1);
  assert.equal(byReason.pageItems[0].ip, '103.145.118.25');

  const byIp = filterAndPaginateBlockedIps(activeOnly, {
    query: '103.145.118.24',
    page: 1,
    perPage: 25,
    orders: sampleOrders,
  });
  assert.equal(byIp.totalFiltered, 1);
  assert.equal(byIp.pageItems[0].id, 'ip_103_145_118_24');

  // Pagination across 30 items with perPage=25 => 2 pages (25 + 5)
  const thirtyEntries: BlockedIpEntry[] = Array.from({ length: 30 }, (_, i) => ({
    id: `ip_198_51_100_${i + 1}`,
    ip: `198.51.100.${i + 1}`,
    reason: 'স্প্যাম',
    status: 'blocked',
    blockedBy: 'Super Admin',
    blockedAt: '2026-11-26T10:00:00Z',
  }));
  const page1 = filterAndPaginateBlockedIps(thirtyEntries, { query: '', page: 1, perPage: 25 });
  const page2 = filterAndPaginateBlockedIps(thirtyEntries, { query: '', page: 2, perPage: 25 });
  assert.equal(page1.totalPages, 2);
  assert.equal(page1.pageItems.length, 25);
  assert.equal(page2.pageItems.length, 5);
  assert.equal(page2.startIndex, 25);
}

// =========================================================================
// 5. Validation check (IPv4 / IPv6 valid vs invalid)
// =========================================================================
{
  assert.equal(isValidIpAddress('103.145.118.24'), true);
  assert.equal(isValidIpAddress('2001:db8::1'), true);
  assert.equal(isValidIpAddress('999.999.1.1'), false);
  assert.equal(isValidIpAddress('not-an-ip'), false);
  assert.equal(normalizeClientIp('::ffff:103.145.118.24'), '103.145.118.24');
}

// =========================================================================
// 6. REAL STOREFRONT ENFORCEMENT TEST (Test IP block -> blocked -> unblock ->
//    re-block 2 test IPs -> bulk delete -> both clean & unblocked)
//    Runs in isolated preview store (isEnvPreview = true) and cleans up after.
// =========================================================================
{
  const testIpA = '203.0.113.77';
  const testIpB = '203.0.113.88';

  try {
    // Clean before test
    deleteIpRecord(testIpA, true);
    deleteIpRecord(testIpB, true);
    assert.equal(isIpBlocked(testIpA, true), false, 'Test IP A starts unblocked');

    // Step A: Block test IP A -> storefront check returns blocked = true
    blockIp(testIpA, 'টেস্ট ব্লক যাচাই', 'Super Admin', true);
    assert.equal(isIpBlocked(testIpA, true), true, 'Blocked test IP A is enforced as blocked');

    // Step B: Unblock test IP A -> storefront check returns blocked = false
    unblockIp(testIpA, 'Super Admin', true);
    assert.equal(isIpBlocked(testIpA, true), false, 'Unblocked test IP A is immediately allowed again');

    // Step C: Re-block A & B, then bulk delete (deleteIpRecord for each) -> both removed & unblocked
    blockIp(testIpA, 'বাল্ক ডিলিট টেস্ট ১', 'Super Admin', true);
    blockIp(testIpB, 'বাল্ক ডিলিট টেস্ট ২', 'Super Admin', true);
    assert.equal(isIpBlocked(testIpA, true), true);
    assert.equal(isIpBlocked(testIpB, true), true);

    for (const ip of [testIpA, testIpB]) {
      const deleted = deleteIpRecord(ip, true);
      assert.equal(deleted, true, `Deleted test IP ${ip}`);
    }
    assert.equal(isIpBlocked(testIpA, true), false, 'Bulk-deleted IP A is unblocked');
    assert.equal(isIpBlocked(testIpB, true), false, 'Bulk-deleted IP B is unblocked');
  } finally {
    deleteIpRecord(testIpA, true);
    deleteIpRecord(testIpB, true);
  }
}

// =========================================================================
// 7. Structural & Design Verification of AdminIpManagement.tsx + AdminPortal.tsx
// =========================================================================
{
  const ipPageSrc = readSrc('src/components/admin/AdminIpManagement.tsx');
  const portalSrc = readSrc('src/components/AdminPortal.tsx');

  // Grey-blue background & crisp rounded white cards
  assert.ok(ipPageSrc.includes('bg-[#F1F5F9]'), 'Page background uses light grey-blue');
  assert.ok(ipPageSrc.includes('rounded-[15px]'), 'Cards use 14-16px rounded corners');

  // 2 Stat Cards with Bangla labels & icons
  assert.ok(ipPageSrc.includes('ব্লক করা আইপি'), 'Stat card 1 & list title present');
  assert.ok(ipPageSrc.includes('সর্বমোট ব্লক'), 'Stat card 2 label present');
  assert.ok(ipPageSrc.includes('bg-red-50 text-[#dc2626]'), 'Soft red tint icon chip present');
  assert.ok(ipPageSrc.includes('bg-indigo-50 text-indigo-600'), 'Soft indigo tint icon chip present');

  // Form card: 3 fields in 1 desktop row, lock icon on red submit button, customer auto-suggest
  assert.ok(ipPageSrc.includes('grid-cols-1 md:grid-cols-3'), '3 form fields in single desktop row');
  assert.ok(ipPageSrc.includes('আইপি অ্যাড্রেস'), 'IP Address field label present');
  assert.ok(ipPageSrc.includes('যেমন — স্প্যাম, সন্দেহজনক'), 'Reason placeholder matches spec');
  assert.ok(ipPageSrc.includes('ব্যবহারকারী / কাস্টমার (ঐচ্ছিক)'), 'Optional customer field present');
  assert.ok(ipPageSrc.includes('customer-ip-suggestions'), 'Customer auto-suggest dropdown present');
  assert.ok(ipPageSrc.includes('<Lock '), 'Red block button includes Lock icon');

  // Bulk actions slim card
  assert.ok(ipPageSrc.includes('বাল্ক অ্যাকশন'), 'Bulk actions bar label present');
  assert.ok(ipPageSrc.includes('টি সিলেক্ট'), 'Selected count chip present');
  assert.ok(ipPageSrc.includes('btn-bulk-delete'), 'Bulk delete button present');

  // List card: per-page (default 25), search box, blue Search button, exact columns, soft red IP pill, User sub-line, Unblock & Delete, mobile card view
  assert.ok(ipPageSrc.includes('useState<number>(25)'), 'Default per page is 25');
  assert.ok(ipPageSrc.includes('bg-blue-600 hover:bg-blue-700'), 'Blue Search button present');
  assert.ok(ipPageSrc.includes('খুঁজুন'), 'Bangla Search button label present');
  assert.ok(ipPageSrc.includes('ক্রমিক'), 'Serial column present');
  assert.ok(ipPageSrc.includes('User: {userDisplay}'), 'User sub-line under reason present');
  assert.ok(ipPageSrc.includes('আনব্লক'), 'Unblock button present');
  assert.ok(ipPageSrc.includes('মুছুন'), 'Delete button present');
  assert.ok(ipPageSrc.includes('ip-mobile-cards'), 'Mobile card view present for 360px');

  // Rules card styled cleanly without inventing new rules
  assert.ok(ipPageSrc.includes('নিয়ম ও শর্ত'), 'Rules card present');
  assert.ok(!ipPageSrc.includes('DEFAULT_IP_BLOCKING_RULES'), 'Does not inject invented rules inside UI');

  // AdminPortal passes real orders to AdminIpManagement
  assert.ok(portalSrc.includes('orders={orders}'), 'AdminPortal passes orders to AdminIpManagement');
}

console.log('ALL IP BLOCK REDESIGN & ENFORCEMENT ASSERTIONS PASSED!');
