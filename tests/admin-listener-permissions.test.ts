import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  meetsStaffFirebaseAccessLevel,
  normalizeStaffClaimLevel,
  resolveAdminTabDataNeeds,
} from '../src/utils/adminListenerPermissions.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/lib/permissions.ts';

// 1. normalizeStaffClaimLevel maps every staff role accurately and rejects non-staff roles
{
  assert.equal(normalizeStaffClaimLevel('super_admin'), 'super_admin');
  assert.equal(normalizeStaffClaimLevel('SUPER_ADMIN'), 'super_admin');
  assert.equal(normalizeStaffClaimLevel('admin'), 'admin');
  assert.equal(normalizeStaffClaimLevel('manager'), 'manager');
  assert.equal(normalizeStaffClaimLevel('moderator'), 'moderator');
  assert.equal(normalizeStaffClaimLevel('staff'), 'moderator');
  assert.equal(normalizeStaffClaimLevel('custom_support_lead'), 'moderator');
  assert.equal(normalizeStaffClaimLevel('customer'), null);
  assert.equal(normalizeStaffClaimLevel(''), null);
  assert.equal(normalizeStaffClaimLevel(null), null);
  assert.equal(normalizeStaffClaimLevel(undefined), null);
}

// 2. meetsStaffFirebaseAccessLevel enforces strict hierarchy
{
  assert.equal(meetsStaffFirebaseAccessLevel('moderator', 'moderator'), true);
  assert.equal(meetsStaffFirebaseAccessLevel('moderator', 'manager'), false);
  assert.equal(meetsStaffFirebaseAccessLevel('moderator', 'admin'), false);
  assert.equal(meetsStaffFirebaseAccessLevel('moderator', 'super_admin'), false);

  assert.equal(meetsStaffFirebaseAccessLevel('manager', 'moderator'), true);
  assert.equal(meetsStaffFirebaseAccessLevel('manager', 'manager'), true);
  assert.equal(meetsStaffFirebaseAccessLevel('manager', 'admin'), false);
  assert.equal(meetsStaffFirebaseAccessLevel('manager', 'super_admin'), false);

  assert.equal(meetsStaffFirebaseAccessLevel('admin', 'manager'), true);
  assert.equal(meetsStaffFirebaseAccessLevel('admin', 'admin'), true);
  assert.equal(meetsStaffFirebaseAccessLevel('admin', 'super_admin'), false);

  assert.equal(meetsStaffFirebaseAccessLevel('super_admin', 'super_admin'), true);
  assert.equal(meetsStaffFirebaseAccessLevel(null, 'moderator'), false);
}

// 3. Moderator never triggers suppliers, sourcing, expenses, otherProfits, or staff-list queries
{
  const modPerms = DEFAULT_ROLE_PERMISSIONS.moderator;
  for (const tab of [
    'inventory',
    'products',
    'product-edit',
    'product-performance',
    'overview',
    'reports',
    'staff',
    'roles',
    'dropshipping',
  ]) {
    const needs = resolveAdminTabDataNeeds({
      currentTab: tab,
      activeRole: 'moderator',
      effectivePermissions: modPerms,
      hasPassedStaffList: false,
    });
    assert.equal(needs.isStaffSession, true);
    assert.equal(needs.isManagerOrAboveRole, false);
    assert.equal(needs.canViewSuppliersPerm, false, `moderator must not view suppliers on ${tab}`);
    assert.equal(needs.needsLiveSuppliers, false, `moderator must not listen to suppliers on ${tab}`);
    assert.equal(needs.needsLiveSourcing, false, `moderator must not listen to sourcingLocations on ${tab}`);
    assert.equal(needs.needsLiveExpenses, false, `moderator must not listen to expenses on ${tab}`);
    assert.equal(needs.needsLiveOtherProfits, false, `moderator must not listen to otherProfits on ${tab}`);
    assert.equal(needs.needsOverviewFinancialCache, false, `moderator must not hydrate overview financial cache on ${tab}`);
    assert.equal(needs.needsStaffFallback, false, `moderator must not fetch full staff list on ${tab}`);
  }
}

// 4. Even if a custom moderator role were mistakenly granted 'suppliers.view', manager+ claim gate blocks it
{
  const needs = resolveAdminTabDataNeeds({
    currentTab: 'inventory',
    activeRole: 'moderator',
    effectivePermissions: [...DEFAULT_ROLE_PERMISSIONS.moderator, 'suppliers.view'],
    hasPassedStaffList: false,
  });
  assert.equal(needs.canViewSuppliersPerm, false);
  assert.equal(needs.needsLiveSuppliers, false);
}

// 5. Manager/Admin/SuperAdmin with 'suppliers.view' only subscribes on supplier-aware tabs
{
  for (const role of ['manager', 'admin', 'super_admin'] as const) {
    const perms = DEFAULT_ROLE_PERMISSIONS[role];

    for (const tab of ['products', 'product-edit', 'dropshipping', 'product-performance']) {
      const needs = resolveAdminTabDataNeeds({
        currentTab: tab,
        activeRole: role,
        effectivePermissions: perms,
        hasPassedStaffList: false,
      });
      assert.equal(needs.needsLiveSuppliers, true, `${role} should load suppliers on ${tab}`);
      assert.equal(needs.needsLiveSourcing, true, `${role} should load sourcing on ${tab}`);
    }

    const invNeeds = resolveAdminTabDataNeeds({
      currentTab: 'inventory',
      activeRole: role,
      effectivePermissions: perms,
      hasPassedStaffList: false,
    });
    assert.equal(invNeeds.needsLiveSuppliers, true);
    assert.equal(invNeeds.needsLiveSourcing, false);

    const ordersNeeds = resolveAdminTabDataNeeds({
      currentTab: 'orders',
      activeRole: role,
      effectivePermissions: perms,
      hasPassedStaffList: false,
    });
    assert.equal(ordersNeeds.needsLiveSuppliers, false);
    assert.equal(ordersNeeds.needsLiveSourcing, false);
  }
}

// 6. Manager WITHOUT 'suppliers.view' (customized role matrix) does NOT trigger suppliers or sourcing
{
  const permsWithoutSuppliers = DEFAULT_ROLE_PERMISSIONS.manager.filter(
    (p) => p !== 'suppliers.view'
  );
  for (const tab of ['products', 'inventory', 'dropshipping', 'product-performance']) {
    const needs = resolveAdminTabDataNeeds({
      currentTab: tab,
      activeRole: 'manager',
      effectivePermissions: permsWithoutSuppliers,
      hasPassedStaffList: false,
    });
    assert.equal(needs.canViewSuppliersPerm, false);
    assert.equal(needs.needsLiveSuppliers, false);
    assert.equal(needs.needsLiveSourcing, false);
  }
}

// 7. Customer role on any tab disables all admin data subscriptions & fetches
{
  for (const tab of ['overview', 'products', 'inventory', 'orders', 'reports', 'staff', 'customers']) {
    const needs = resolveAdminTabDataNeeds({
      currentTab: tab,
      activeRole: 'customer',
      effectivePermissions: ['*'],
      hasPassedStaffList: false,
    });
    assert.equal(needs.isStaffSession, false);
    assert.equal(needs.needsLiveCustomers, false);
    assert.equal(needs.needsOverviewSummaryCache, false);
    assert.equal(needs.needsOverviewCustomerCache, false);
    assert.equal(needs.needsOverviewFinancialCache, false);
    assert.equal(needs.needsLiveExpenses, false);
    assert.equal(needs.needsLiveOtherProfits, false);
    assert.equal(needs.needsLiveSuppliers, false);
    assert.equal(needs.needsLiveSourcing, false);
    assert.equal(needs.needsLiveReviews, false);
    assert.equal(needs.needsLiveActivityLogs, false);
    assert.equal(needs.needsStockLogs, false);
    assert.equal(needs.needsCustomerStaffNotes, false);
    assert.equal(needs.needsStaffFallback, false);
    assert.equal(needs.needsCartActivitiesSync, false);
    assert.equal(needs.needsIncompleteOrdersSync, false);
  }
}

// 8. Source guard checks on firebase.ts & AdminPortal.tsx
{
  const root = process.cwd();
  const firebaseSrc = fs.readFileSync(path.join(root, 'src/lib/firebase.ts'), 'utf8');
  assert.ok(firebaseSrc.includes("minStaffLevel: 'manager'"));
  assert.ok(firebaseSrc.includes("hasFirebaseStaffAccess('manager')"));
  assert.ok(firebaseSrc.includes('resolveFirebaseStaffClaimLevel'));

  const adminPortalSrc = fs.readFileSync(path.join(root, 'src/components/AdminPortal.tsx'), 'utf8');
  assert.ok(adminPortalSrc.includes('resolveAdminTabDataNeeds('));
  assert.ok(adminPortalSrc.includes('needsOverviewCustomerCache'));
  assert.ok(adminPortalSrc.includes('needsOverviewFinancialCache'));

  const rulesSrc = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  const invalidListRules = rulesSrc
    .split('\n')
    .filter((line) => /\ballow\s+(read|list)\b/.test(line) && /\bisValidId\s*\(/.test(line));
  assert.deepEqual(
    invalidListRules,
    [],
    `firestore.rules must never use isValidId() on read/list rules: ${invalidListRules.join('; ')}`
  );
  assert.ok(rulesSrc.includes('match /suppliers/{supplierId} {\n      allow get: if isManagerOrAbove() && isValidId(supplierId);\n      allow list: if isManagerOrAbove();'));
  assert.ok(rulesSrc.includes('match /sourcingLocations/{locId} {\n      allow get: if isManagerOrAbove() && isValidId(locId);\n      allow list: if isManagerOrAbove();'));
}

console.log('admin-listener-permissions.test.ts: ALL PASSED');
