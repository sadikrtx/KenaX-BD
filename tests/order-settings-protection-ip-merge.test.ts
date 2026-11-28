import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ADMIN_NAV_SECTION_DEFS } from '../src/utils/adminTabCatalog.ts';
import {
  filterPermittedGroups,
  findSectionKeyForTab,
  isSidebarItemActive,
} from '../src/utils/adminSidebarNav.ts';
import {
  isMergedOrderSecurityTab,
  MERGED_ORDER_SECURITY_TAB_ID,
  resolveOrderSecurityPermissions,
  resolveOrderSecurityTargetSection,
} from '../src/utils/orderSecurityHub.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/lib/permissions.ts';

const ROOT = process.cwd();
const readSrc = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

console.log('Running Order Settings + Order Protection + IP Management three-way merge checks...');

// 1. Sidebar catalog: ONE merged entry in sales, old separate entries removed
{
  const salesGroup = ADMIN_NAV_SECTION_DEFS.find((g) => g.key === 'sales');
  const systemGroup = ADMIN_NAV_SECTION_DEFS.find((g) => g.key === 'system');
  assert.ok(salesGroup, 'sales group must exist');
  assert.ok(systemGroup, 'system group must exist');

  const allItems = ADMIN_NAV_SECTION_DEFS.flatMap((g) => g.items);
  const mergedItem = salesGroup.items.find((i) => i.id === 'order-settings');
  assert.ok(mergedItem, 'order-settings must exist in sales group');
  assert.equal(mergedItem.labelBn, 'অর্ডার সেটিংস ও সুরক্ষা');
  assert.equal(mergedItem.labelEn, 'Order Settings & Protection');

  assert.equal(
    allItems.some((i) => i.id === 'order-protection'),
    false,
    'Separate order-protection sidebar entry must be removed'
  );
  assert.equal(
    allItems.some((i) => i.id === 'ip-management'),
    false,
    'Separate ip-management sidebar entry must be removed'
  );
  assert.equal(
    systemGroup.items.some((i) => i.id === 'ip-management'),
    false,
    'ip-management must not remain in system group'
  );
  console.log('  PASS 1: Sidebar has single "অর্ডার সেটিংস ও সুরক্ষা" entry in sales; separate order-protection & ip-management removed');
}

// 2. Legacy route & sidebar active-state resolution
{
  assert.equal(MERGED_ORDER_SECURITY_TAB_ID, 'order-settings');
  assert.equal(isMergedOrderSecurityTab('order-settings'), true);
  assert.equal(isMergedOrderSecurityTab('order-protection'), true);
  assert.equal(isMergedOrderSecurityTab('ip-management'), true);
  assert.equal(isMergedOrderSecurityTab('orders'), false);

  assert.equal(isSidebarItemActive('order-settings', 'order-settings'), true);
  assert.equal(isSidebarItemActive('order-settings', 'order-protection'), true);
  assert.equal(isSidebarItemActive('order-settings', 'ip-management'), true);

  assert.equal(findSectionKeyForTab(ADMIN_NAV_SECTION_DEFS, 'order-settings'), 'sales');
  assert.equal(findSectionKeyForTab(ADMIN_NAV_SECTION_DEFS, 'order-protection'), 'sales');
  assert.equal(findSectionKeyForTab(ADMIN_NAV_SECTION_DEFS, 'ip-management'), 'sales');

  assert.equal(resolveOrderSecurityTargetSection('order-protection'), 'protection');
  assert.equal(resolveOrderSecurityTargetSection('ip-management'), 'ip');
  assert.equal(resolveOrderSecurityTargetSection('order-settings'), null);
  assert.equal(resolveOrderSecurityTargetSection('order-settings', 'settings'), 'settings');
  console.log('  PASS 2: All three legacy routes map cleanly to the merged tab & target sections');
}

// 3. Section-level permission gates & sidebar visibility
{
  const superAdminPerms = resolveOrderSecurityPermissions('super_admin', DEFAULT_ROLE_PERMISSIONS.super_admin);
  assert.deepEqual(superAdminPerms, {
    canViewProtection: true,
    canViewOrderSettings: true,
    canViewIpManagement: true,
    canViewMergedTab: true,
  });

  const adminPerms = resolveOrderSecurityPermissions('admin', DEFAULT_ROLE_PERMISSIONS.admin);
  assert.deepEqual(adminPerms, {
    canViewProtection: true,
    canViewOrderSettings: true,
    canViewIpManagement: false,
    canViewMergedTab: true,
  });

  const protectionOnlyPerms = resolveOrderSecurityPermissions('staff', ['orders.protection']);
  assert.deepEqual(protectionOnlyPerms, {
    canViewProtection: true,
    canViewOrderSettings: false,
    canViewIpManagement: false,
    canViewMergedTab: true,
  });

  const settingsOnlyPerms = resolveOrderSecurityPermissions('staff', ['orders.settings']);
  assert.deepEqual(settingsOnlyPerms, {
    canViewProtection: false,
    canViewOrderSettings: true,
    canViewIpManagement: false,
    canViewMergedTab: true,
  });

  const nonePerms = resolveOrderSecurityPermissions('staff', ['inventory.view']);
  assert.deepEqual(nonePerms, {
    canViewProtection: false,
    canViewOrderSettings: false,
    canViewIpManagement: false,
    canViewMergedTab: false,
  });

  // Sidebar filtering: visible when ANY of the three sections is allowed, hidden ONLY when none is allowed
  const groupsProtectionOnly = filterPermittedGroups(ADMIN_NAV_SECTION_DEFS, 'staff', ['orders.protection']);
  assert.equal(
    groupsProtectionOnly.flatMap((g) => g.items).some((i) => i.id === 'order-settings'),
    true,
    'Sidebar must show merged tab when role only has orders.protection'
  );

  const groupsSettingsOnly = filterPermittedGroups(ADMIN_NAV_SECTION_DEFS, 'staff', ['orders.settings']);
  assert.equal(
    groupsSettingsOnly.flatMap((g) => g.items).some((i) => i.id === 'order-settings'),
    true,
    'Sidebar must show merged tab when role only has orders.settings'
  );

  const groupsNone = filterPermittedGroups(ADMIN_NAV_SECTION_DEFS, 'staff', ['inventory.view']);
  assert.equal(
    groupsNone.flatMap((g) => g.items).some((i) => i.id === 'order-settings'),
    false,
    'Sidebar must hide merged tab when role has none of the three permissions'
  );

  console.log('  PASS 3: Section-level permission gates & sidebar visibility behave accurately');
}

// 4. Merged hub component order & AdminPortal / AdminHeader wiring
{
  const hubSrc = readSrc('src/components/admin/AdminOrderSettingsProtectionHub.tsx');
  const idxProtection = hubSrc.indexOf('id="section-order-protection"');
  const idxSettings = hubSrc.indexOf('id="section-order-settings"');
  const idxIp = hubSrc.indexOf('id="section-ip-management"');
  assert.ok(idxProtection > 0 && idxSettings > 0 && idxIp > 0, 'All 3 section anchors must exist');
  assert.ok(
    idxProtection < idxSettings && idxSettings < idxIp,
    'Sections must render in exact order: 1. Order Protection -> 2. Order Settings -> 3. IP Management'
  );

  const portalSrc = readSrc('src/components/AdminPortal.tsx');
  assert.ok(portalSrc.includes('AdminOrderSettingsProtectionHub'), 'AdminPortal must mount AdminOrderSettingsProtectionHub');
  assert.ok(portalSrc.includes('isMergedOrderSecurityTab(currentTab)'), 'AdminPortal must route all legacy tabs to hub');
  assert.equal(portalSrc.includes("currentTab === 'ip-management'"), false, 'No separate ip-management mount');
  assert.equal(portalSrc.includes("currentTab === 'order-protection'"), false, 'No separate order-protection mount');
  assert.equal(portalSrc.includes("currentTab === 'order-settings' &&"), false, 'No separate order-settings mount');

  const headerSrc = readSrc('src/components/admin/AdminHeader.tsx');
  assert.ok(headerSrc.includes("case 'order-settings':"));
  assert.ok(headerSrc.includes("case 'order-protection':"));
  assert.ok(headerSrc.includes("case 'ip-management':"));
  assert.ok(headerSrc.includes('অর্ডার সেটিংস ও সুরক্ষা'));
  console.log('  PASS 4: Hub section ordering, AdminPortal routing, and AdminHeader titles verified');
}

// 5. Redesigned Order Settings cards & honest save bar
{
  const settingsSrc = readSrc('src/components/admin/AdminOrderSettings.tsx');
  assert.ok(settingsSrc.includes('data-testid="order-settings-card-security"'), 'Card A must exist');
  assert.ok(settingsSrc.includes('data-testid="order-settings-card-rules"'), 'Card B must exist');
  assert.ok(settingsSrc.includes('data-testid="order-settings-card-links"'), 'Card C must exist');
  assert.ok(settingsSrc.includes('নিরাপত্তা ও জালিয়াতি রোধ'), 'Card A Bangla heading');
  assert.ok(settingsSrc.includes('অর্ডারের নিয়ম'), 'Card B Bangla heading');
  assert.ok(settingsSrc.includes('সংযুক্ত পেজ ও লিংক'), 'Card C Bangla heading');

  // Honest save bar: never contradicts itself
  assert.ok(settingsSrc.includes('সব পরিবর্তন সংরক্ষিত হয়েছে'));
  assert.ok(settingsSrc.includes('সংরক্ষণ করা হয়নি এমন পরিবর্তন আছে'));
  assert.equal(
    settingsSrc.includes('এখনো সেভ করা হয়নি'),
    false,
    'Contradictory "এখনো সেভ করা হয়নি" string must not appear in save bar'
  );

  // Conditional inline inputs only when toggle is ON
  assert.ok(settingsSrc.includes('isDuplicateBlockOn &&'));
  assert.ok(settingsSrc.includes('isCourierProtectionOn &&'));
  assert.ok(settingsSrc.includes('isHighRiskAdvanceOn &&'));
  console.log('  PASS 5: Redesigned Order Settings 3-card layout, conditional inline inputs & honest save bar verified');
}

// 6. Redesigned "নতুন সুরক্ষা নিয়ম" 5-step popup & responsive modal
{
  const protSrc = readSrc('src/components/admin/AdminOrderProtection.tsx');
  assert.ok(protSrc.includes('data-testid="protection-rule-modal"'));
  assert.ok(protSrc.includes('data-testid="protection-rule-modal-footer"'));
  assert.ok(protSrc.includes('items-end sm:items-center'), 'Mobile bottom sheet / desktop centered modal');
  assert.ok(protSrc.includes('rounded-t-2xl sm:rounded-2xl'), 'Bottom sheet rounded top corners on mobile');
  assert.ok(protSrc.includes('কোন ঘটনায় স্ট্রাইক পড়বে'), 'Step 2 heading');
  assert.ok(protSrc.includes('স্ট্রাইক সীমা ও সময়সীমা'), 'Step 3 heading');
  assert.ok(protSrc.includes('সীমা ছাড়ালে যা হবে'), 'Step 4 heading');
  assert.ok(protSrc.includes('grid-cols-2'), 'Step 4 2x2 action grid');
  assert.ok(protSrc.includes('কাস্টমারকে দেখানো বার্তা'), 'Step 5 heading');
  assert.ok(protSrc.includes('ডিফল্ট বার্তা'), 'Restore default message action');
  console.log('  PASS 6: Redesigned 5-step "নতুন সুরক্ষা নিয়ম" popup verified');
}

console.log('ALL ORDER SETTINGS + PROTECTION + IP MERGE CHECKS PASSED!');
