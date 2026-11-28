import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_NAV_SECTION_DEFS,
  buildSidebarNavGroups,
  getPermittedSearchableTabs,
} from '../src/utils/adminTabCatalog.ts';
import {
  DEFAULT_OPEN_SIDEBAR_SECTIONS,
  SIDEBAR_OPEN_SECTIONS_STORAGE_KEY,
  buildSidebarOpenSectionsStorageKey,
  ensureActiveSectionOpen,
  parseSavedOpenSections,
  resolveInitialOpenSections,
  resolveInitialOpenSectionsWithMeta,
  toggleOpenSection,
  type SidebarSectionKey,
} from '../src/utils/adminSidebarNav.ts';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function runTests() {
  console.log('1. Verifying ONLY অর্ডারসমূহ has a live new-order count badge and ALL other sidebar badges/dots are gone...');
  const allOnCounts = {
    pendingOrdersCount: 7,
    confirmedOrdersCount: 14,
    incompleteOrdersCount: 5,
    lowStockCount: 9,
    liveCartsCount: 11,
    liveWishlistsCount: 6,
    unreadSmsCount: 4,
  };
  const allGates = {
    chatBot: true,
    whatsapp: true,
    telegram: true,
    sms: true,
    gmail: true,
  };

  const builtBn = buildSidebarNavGroups({ isBn: true, gatedTabs: allGates, counts: allOnCounts });
  const builtEn = buildSidebarNavGroups({ isBn: false, gatedTabs: allGates, counts: allOnCounts });

  const badgedItemsBn = builtBn.flatMap((g) => g.items).filter((it) => it.badge !== undefined);
  assert.equal(badgedItemsBn.length, 1, 'Exactly ONE tab (orders) may carry a badge when pendingOrdersCount > 0');
  assert.equal(badgedItemsBn[0].id, 'orders');
  assert.equal(badgedItemsBn[0].badge, '৭', 'New-order badge must display live Bangla digit count');

  const badgedItemsEn = builtEn.flatMap((g) => g.items).filter((it) => it.badge !== undefined);
  assert.equal(badgedItemsEn.length, 1);
  assert.equal(badgedItemsEn[0].id, 'orders');
  assert.equal(badgedItemsEn[0].badge, 7, 'New-order badge must display live English count');

  // When pendingOrdersCount drops to 0, zero badges remain anywhere
  const zeroOrderGroups = buildSidebarNavGroups({
    isBn: true,
    gatedTabs: allGates,
    counts: { ...allOnCounts, pendingOrdersCount: 0 },
  });
  const badgedWhenZero = zeroOrderGroups.flatMap((g) => g.items).filter((it) => it.badge !== undefined);
  assert.equal(badgedWhenZero.length, 0, 'New-order badge must clear completely when pendingOrdersCount is 0');

  // Verify green group header dot & "নতুন অর্ডার পেন্ডিং রয়েছে" string are completely removed from AdminSidebar.tsx
  const sidebarSrc = read('src/components/admin/AdminSidebar.tsx');
  assert.equal(sidebarSrc.includes('নতুন অর্ডার পেন্ডিং রয়েছে'), false, 'Duplicate pending-order header text must be removed');
  assert.equal(sidebarSrc.includes('hasActiveNotification'), false, 'Group header notification dot logic must be removed');
  assert.equal(sidebarSrc.includes('animate-ping'), false, 'Pulsing green dot must be removed from sidebar');

  // Verify decorative badges are gone from adminTabCatalog.ts
  const catalogSrc = read('src/utils/adminTabCatalog.ts');
  for (const removedBadge of ['সুরক্ষা', 'ফানেল', 'পপআপ', 'CAPI', 'GA4']) {
    // Allow search keywords or labels, but confirm getBadgeForItem has no decorative badge returns
    const fnStart = catalogSrc.indexOf('function getBadgeForItem');
    const fnEnd = catalogSrc.indexOf('export function buildSidebarNavGroups');
    const badgeFnBody = catalogSrc.slice(fnStart, fnEnd);
    assert.equal(
      badgeFnBody.includes(removedBadge),
      false,
      `getBadgeForItem must not return decorative badge ${removedBadge}`
    );
  }

  console.log('2. Verifying full-row header toggles, independent per-user persistence, fresh defaults, and active-tab auto-open...');
  assert.ok(SIDEBAR_OPEN_SECTIONS_STORAGE_KEY.length > 0);
  assert.deepEqual(
    DEFAULT_OPEN_SIDEBAR_SECTIONS,
    ['core', 'sales'],
    'First-visit defaults must be core (মূল প্যানেল) and sales (বিক্রয় ও অর্ডার)'
  );
  const validKeys: SidebarSectionKey[] = builtBn.map((g) => g.key);

  // Part 2a: Independent toggling (no accordion)
  let open: SidebarSectionKey[] = ['core'];
  open = toggleOpenSection(open, 'sales');
  assert.deepEqual(open, ['core', 'sales'], 'Opening sales must NOT close core');

  open = toggleOpenSection(open, 'system');
  assert.deepEqual(open, ['core', 'sales', 'system'], 'Multiple groups must remain open simultaneously');

  open = toggleOpenSection(open, 'sales');
  assert.deepEqual(open, ['core', 'system'], 'Closing one group must NOT affect other open groups');

  // Part 2b: Per-user storage keys stay isolated
  const staffKeyA = buildSidebarOpenSectionsStorageKey('staff-101');
  const staffKeyB = buildSidebarOpenSectionsStorageKey('staff-202');
  const roleFallbackKey = buildSidebarOpenSectionsStorageKey('manager');
  assert.notEqual(staffKeyA, staffKeyB, 'Different staff users must get distinct sidebar storage keys');
  assert.notEqual(staffKeyA, roleFallbackKey);
  assert.equal(
    buildSidebarOpenSectionsStorageKey('  Admin@KenaX.BD '),
    `${SIDEBAR_OPEN_SECTIONS_STORAGE_KEY}:admin@kenax.bd`
  );

  // Persistence round-trip (some open, some closed)
  const serialized = JSON.stringify(open); // ['core', 'system']
  assert.deepEqual(parseSavedOpenSections(serialized, validKeys), ['core', 'system']);

  // On reload with a pinned tab ('settings') outside groups, saved state is restored verbatim
  const restoredWithPinnedTab = resolveInitialOpenSectionsWithMeta(builtBn, 'settings', serialized);
  assert.deepEqual(
    restoredWithPinnedTab,
    { openSections: ['core', 'system'], didAutoOpenActive: false },
    'Saved open/closed groups must come back verbatim without defaults overriding them'
  );

  // On reload when active tab is already inside an open saved group, state is unchanged
  const restoredWithOpenActive = resolveInitialOpenSectionsWithMeta(builtBn, 'overview', serialized);
  assert.deepEqual(restoredWithOpenActive, { openSections: ['core', 'system'], didAutoOpenActive: false });

  // Explicit empty array "[]" (all closed) is respected verbatim when active tab is outside groups ('settings')
  const restoredAllClosed = resolveInitialOpenSections(builtBn, 'settings', '[]', 'sales');
  assert.deepEqual(restoredAllClosed, [], 'All-closed persisted state must be respected verbatim');

  // Part 3: Fresh visit (no saved state) opens মূল প্যানেল ('core') & বিক্রয় ও অর্ডার ('sales') only
  const freshOnOverview = resolveInitialOpenSectionsWithMeta(builtBn, 'overview', null);
  assert.deepEqual(freshOnOverview, {
    openSections: ['core', 'sales'],
    didAutoOpenActive: false,
  });
  const freshOnSettings = resolveInitialOpenSectionsWithMeta(builtBn, 'settings', null);
  assert.deepEqual(freshOnSettings, {
    openSections: ['core', 'sales'],
    didAutoOpenActive: false,
  });

  // Visible-groups filtering: if 'core' is not visible to a user, fresh visit only defaults to permitted visible defaults ('sales')
  const groupsWithoutCore = builtBn.filter((g) => g.key !== 'core');
  const freshWithoutCore = resolveInitialOpenSectionsWithMeta(groupsWithoutCore, 'orders', null);
  assert.deepEqual(freshWithoutCore, {
    openSections: ['sales'],
    didAutoOpenActive: false,
  });

  // Part 4: Active-tab auto-open when active tab lives inside a closed group (direct link / navigation)
  const freshDirectToProducts = resolveInitialOpenSectionsWithMeta(builtBn, 'products', null);
  assert.deepEqual(
    freshDirectToProducts,
    { openSections: ['core', 'sales', 'catalog'], didAutoOpenActive: true },
    'Direct link to a tab inside a closed group on fresh visit must keep defaults open AND auto-open its group'
  );

  const savedDirectToProducts = resolveInitialOpenSectionsWithMeta(builtBn, 'products', serialized);
  assert.deepEqual(
    savedDirectToProducts,
    { openSections: ['core', 'system', 'catalog'], didAutoOpenActive: true },
    'Direct link to a tab inside a closed group must preserve saved open groups AND auto-open its group'
  );

  const savedAllClosedDirectToOrders = resolveInitialOpenSectionsWithMeta(builtBn, 'orders', '[]');
  assert.deepEqual(
    savedAllClosedDirectToOrders,
    { openSections: ['sales'], didAutoOpenActive: true },
    'Opening directly to a tab inside a closed group even when all were closed must reveal that tab group'
  );

  // Subsequent navigation to a tab in a closed group auto-opens without closing existing open groups
  const navResult = ensureActiveSectionOpen(builtBn, 'customers', ['core', 'sales']);
  assert.deepEqual(navResult, { openSections: ['core', 'sales', 'customers'], didAutoOpen: true });
  const navAlreadyOpen = ensureActiveSectionOpen(builtBn, 'orders', ['core', 'sales']);
  assert.deepEqual(navAlreadyOpen, { openSections: ['core', 'sales'], didAutoOpen: false });

  // Part 1 & Wiring in AdminSidebar.tsx:
  // - Single full-row toggle button per group header, no separate arrow button
  // - Visual ChevronRight has pointer-events-none and aria-hidden="true"
  // - Touch-friendly min-h-[44px], touch-manipulation, cursor-pointer
  // - Uses per-user storage key + resolves defaults + persists auto-opened active group
  const toggleBtnCount = (sidebarSrc.match(/data-testid=\{`sidebar-group-toggle-\$\{group\.key\}`\}/g) || []).length;
  assert.equal(toggleBtnCount, 1, 'Each group header must have exactly one full-row toggle button');
  assert.ok(sidebarSrc.includes('min-h-[44px] flex items-center justify-between'), 'Whole header row must be >=44px tap target');
  assert.ok(sidebarSrc.includes('touch-manipulation'), 'Group header button must include touch-manipulation');
  assert.ok(sidebarSrc.includes('pointer-events-none'), 'Visual chevron and label wrapper must not steal pointer events');
  assert.ok(sidebarSrc.includes('buildSidebarOpenSectionsStorageKey'), 'Sidebar must use per-user storage key builder');
  assert.ok(sidebarSrc.includes('resolveInitialOpenSectionsWithMeta'), 'Sidebar must resolve fresh defaults + active auto-open');
  assert.ok(sidebarSrc.includes('ensureActiveSectionOpen'), 'Sidebar must auto-open active tab group on navigation');
  assert.ok(sidebarSrc.includes('openSections.includes(group.key)'));
  assert.equal(sidebarSrc.includes('openSectionKey === group.key'), false);

  console.log('3. Verifying পেমেন্ট গেটওয়ে moved from পণ্য ও ক্যাটালগ to সিস্টেম right after ইন্টিগ্রেশন...');
  const catalogSection = ADMIN_NAV_SECTION_DEFS.find((s) => s.key === 'catalog');
  const systemSection = ADMIN_NAV_SECTION_DEFS.find((s) => s.key === 'system');
  assert.ok(catalogSection && systemSection);

  assert.equal(
    catalogSection.items.some((it) => it.id === 'payment-gateways'),
    false,
    'payment-gateways must no longer be inside পণ্য ও ক্যাটালগ (catalog)'
  );

  const intIdx = systemSection.items.findIndex((it) => it.id === 'integration-settings');
  const pgIdx = systemSection.items.findIndex((it) => it.id === 'payment-gateways');
  assert.ok(intIdx >= 0, 'integration-settings must exist in system');
  assert.equal(pgIdx, intIdx + 1, 'payment-gateways must sit IMMEDIATELY after integration-settings in সিস্টেম');

  const pgItem = systemSection.items[pgIdx];
  assert.equal(pgItem.labelBn, 'পেমেন্ট গেটওয়ে');
  assert.equal(pgItem.requiredPermission, 'payments.gateways', 'Permission key must remain unchanged');
  assert.equal(pgItem.superAdminOnly, undefined, 'Permission gating must remain unchanged (not restricted further)');

  // Permission gating check: staff with payments.gateways sees it in সিস্টেম; staff without it does NOT
  const staffWithPg = getPermittedSearchableTabs('moderator', ['payments.gateways'], allGates, true);
  const foundWithPerm = staffWithPg.find((t) => t.id === 'payment-gateways');
  assert.ok(foundWithPerm, 'Staff with payments.gateways permission must see payment-gateways');
  assert.equal(foundWithPerm.sectionKey, 'system');

  const staffWithoutPg = getPermittedSearchableTabs('moderator', ['orders.view'], allGates, true);
  assert.equal(
    staffWithoutPg.some((t) => t.id === 'payment-gateways'),
    false,
    'Staff without payments.gateways permission must NOT see payment-gateways'
  );

  // Confirm AdminPortal route & page for payment-gateways stayed untouched
  const portalSrc = read('src/components/AdminPortal.tsx');
  assert.ok(portalSrc.includes("'payment-gateways': 'payments.gateways'"));
  assert.ok(portalSrc.includes("currentTab === 'payment-gateways'"));

  console.log('✅ All Admin Sidebar cleanup, independent groups & Payment Gateways move checks passed!');
}

runTests();
