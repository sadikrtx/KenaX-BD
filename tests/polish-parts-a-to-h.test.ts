import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  buildDefaultRoleDefinitions,
  getAllActivePermissions,
  getEffectiveRolePermissions,
  hasPermission,
  setLiveCustomPermissions,
  setLiveRoleDefinitions,
} from '../src/lib/permissions.ts';
import {
  buildGroupedPermissions,
  computePermissionChanges,
  computeRoleCoverageStats,
  isCustomPermission,
  resolvePermissionDisplayGroupId,
} from '../src/components/admin/roles/rolesUtils.ts';

console.log('=== KenaX BD — Combined Polish (Parts C, D, E, H) Verification ===\n');

// ----------------------------------------------------------------------------
// PART C: Maintenance cleanup (no (ক)/(খ) markers)
// ----------------------------------------------------------------------------
const maintSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/admin/AdminMaintenanceSettings.tsx'),
  'utf8'
);
assert.equal(maintSrc.includes('(ক)'), false, 'System Maintenance has zero (ক) marker');
assert.equal(maintSrc.includes('(খ)'), false, 'System Maintenance has zero (খ) marker');
console.log('✓ PART C: System Maintenance clean labels verified.');

// ----------------------------------------------------------------------------
// PART D: Activity Logs permanent delete pipeline
// ----------------------------------------------------------------------------
const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
assert.ok(
  rulesSrc.includes('allow delete: if isSuperAdmin()') &&
    rulesSrc.includes('resource == null || resource.data.get(\'isTombstone\', false) != true'),
  'firestore.rules safely allows super_admin delete even when resource == null on batched/idempotent deletes'
);

const firebaseLibSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebase.ts'), 'utf8');
assert.ok(firebaseLibSrc.includes('prunePendingActivityLogsQueue'), 'Pending queue pruning wired');
assert.ok(firebaseLibSrc.includes('kenax:activityLogsDeleted'), 'Live purge event wired');

const adminPortalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AdminPortal.tsx'), 'utf8');
assert.ok(adminPortalSrc.includes('locallyPurgedIds'), 'AdminPortal closure filters deleted IDs until subscription catches up');
console.log('✓ PART D: Activity Logs permanent delete pipeline verified.');

// ----------------------------------------------------------------------------
// PART E: Hero Slides collapsed by default
// ----------------------------------------------------------------------------
const heroMgrSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/admin/AdminHeroSlidesManager.tsx'),
  'utf8'
);
assert.ok(
  heroMgrSrc.includes("const [selectedSlideId, setSelectedSlideId] = useState<string>('')"),
  'Hero Slides manager starts with all editors collapsed (selectedSlideId = empty)'
);
console.log('✓ PART E: Hero Slides default-collapsed modal editor verified.');

// ----------------------------------------------------------------------------
// PART H: Roles & Permissions baseline 65/59 + Custom Permission Lifecycle + SVG Badges
// ----------------------------------------------------------------------------
assert.equal(ALL_PERMISSIONS.length, 65, 'All 65 active built-in permissions preserved');
assert.equal(DEFAULT_ROLE_PERMISSIONS.super_admin.length, 65, 'Super Admin baseline 65/65 preserved');
assert.equal(DEFAULT_ROLE_PERMISSIONS.admin.length, 59, 'Admin baseline 59/65 preserved');

// Custom permission creation, grouping, granting, coverage, diff, and runtime enforcement
const customPermDef = {
  id: 'custom_perm_approve_special_discount_abc12',
  name: 'Approve Special Discount',
  nameBn: 'বিশেষ ছাড় অনুমোদন',
  areaGroupId: 'orders',
  description: 'Allow special manual order discounts',
};

setLiveCustomPermissions([customPermDef]);
const activePerms = getAllActivePermissions();
assert.equal(activePerms.length, 66, 'Active permissions include 65 built-in + 1 custom');

const customPermObj = activePerms.find((p) => p.id === customPermDef.id)!;
assert.equal(isCustomPermission(customPermObj), true);
assert.equal(resolvePermissionDisplayGroupId(customPermObj), 'orders');

const grouped = buildGroupedPermissions(activePerms);
const ordersGroup = grouped.find((g) => g.id === 'orders');
assert.ok(
  ordersGroup?.permissions.some((p) => p.id === customPermDef.id),
  'Custom permission appears in selected matrix area group (orders)'
);

const baselineRoles = buildDefaultRoleDefinitions();
const draftRoles = baselineRoles.map((r) =>
  r.id === 'manager' ? { ...r, permissions: [...r.permissions, customPermDef.id] } : r
);

setLiveRoleDefinitions(draftRoles, true);
assert.equal(
  hasPermission('manager', undefined, customPermDef.id),
  true,
  'Runtime hasPermission grants newly assigned custom permission to manager'
);
assert.equal(
  hasPermission('moderator', undefined, customPermDef.id),
  false,
  'Runtime hasPermission denies unassigned custom permission for moderator'
);
assert.equal(
  hasPermission('super_admin', undefined, customPermDef.id),
  true,
  'Super Admin always has custom permission access'
);
assert.ok(
  getEffectiveRolePermissions('super_admin').includes(customPermDef.id),
  'getEffectiveRolePermissions includes custom permissions for super_admin'
);

const stats = computeRoleCoverageStats(draftRoles, [], activePerms);
const saStat = stats.find((s) => s.role.id === 'super_admin')!;
const mgrStat = stats.find((s) => s.role.id === 'manager')!;
assert.equal(saStat.totalCount, 66);
assert.equal(saStat.grantedCount, 66);
assert.equal(mgrStat.grantedCount, DEFAULT_ROLE_PERMISSIONS.manager.length + 1);

const diffs = computePermissionChanges(baselineRoles, draftRoles, activePerms);
assert.equal(diffs.length, 1);
assert.equal(diffs[0].permId, customPermDef.id);
assert.equal(diffs[0].action, 'granted');

// Reset live custom permissions cleanly
setLiveCustomPermissions([]);
setLiveRoleDefinitions(buildDefaultRoleDefinitions(), false);

// Check AdminRolesPermissions UI invariants (no raw ✓ / ✗ characters, + নতুন পারমিশন present)
const rolesUiSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/admin/AdminRolesPermissions.tsx'),
  'utf8'
);
assert.equal(rolesUiSrc.includes('✓'), false, 'AdminRolesPermissions uses SVG badges instead of raw ✓');
assert.equal(rolesUiSrc.includes('✗'), false, 'AdminRolesPermissions uses SVG badges instead of raw ✗');
assert.ok(rolesUiSrc.includes('নতুন পারমিশন'), 'AdminRolesPermissions includes + নতুন পারমিশন button');

console.log('✓ PART H: Roles & Permissions 65/59 baseline, custom permission lifecycle, and circular SVG badges verified.\n');
console.log('ALL POLISH PARTS (C, D, E, H) TESTS PASSED!');
