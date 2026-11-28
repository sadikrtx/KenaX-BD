import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  REMOVED_PERMISSION_KEYS,
  buildDefaultRoleDefinitions,
  getAllActivePermissions,
  getEffectiveRolePermissions,
  hasPermission,
  sanitizeRolePermissionKeys,
  sanitizeRolePermissionsConfig,
  setLiveCustomPermissions,
  setLiveRoleDefinitions,
} from '../src/lib/permissions.ts';
import {
  PERMISSION_AREA_GROUPS,
  buildGroupedPermissions,
  computeRoleCoverageStats,
  resolvePermissionDisplayGroupId,
} from '../src/components/admin/roles/rolesUtils.ts';

// 1. Verify phantom permission keys are completely absent from ALL_PERMISSIONS
const builtInIds = new Set(ALL_PERMISSIONS.map((p) => p.id));
assert.equal(builtInIds.size, ALL_PERMISSIONS.length, 'No duplicate built-in permission IDs');
assert.equal(ALL_PERMISSIONS.length, 65, 'Built-in permissions total is 65 (74 - 10 removed + 1 marketing.tiktok)');

const expectedRemovedKeys = [
  'plugins.view',
  'plugins.install',
  'plugins.manage',
  'plugins.settings',
  'plugins.marketplace',
  'plugins.configure',
  'plugins.store_connect',
  'telegram.view',
  'telegram.send',
  'telegram.templates',
  'telegram.rules',
  'telegram.settings',
  'telegram.inbox',
  'telegram.auto_reply',
  'telegram.webhook',
  'telegram.metrics',
  'chatbot.telegram',
  'chatbot.sms',
  'sms.gateway',
  'referral.manage',
];

for (const key of expectedRemovedKeys) {
  assert.equal(builtInIds.has(key), false, `Phantom key "${key}" must not exist in ALL_PERMISSIONS`);
  assert.equal(REMOVED_PERMISSION_KEYS.has(key), true, `Phantom key "${key}" must be in REMOVED_PERMISSION_KEYS`);
}

// 2. Verify removed area groups are gone from PERMISSION_AREA_GROUPS & grouped matrix
const areaIds = new Set(PERMISSION_AREA_GROUPS.map((g) => g.id));
assert.equal(areaIds.has('plugins'), false, 'plugins group removed');
assert.equal(areaIds.has('telegram'), false, 'telegram group removed');
assert.equal(areaIds.has('sms'), false, 'sms group removed');
assert.equal(PERMISSION_AREA_GROUPS.length, 16, '16 active area groups remain');

const grouped = buildGroupedPermissions(ALL_PERMISSIONS);
assert.equal(grouped.some((g) => g.id === 'plugins' || g.id === 'telegram' || g.id === 'sms'), false);

// 3. Verify marketing.tiktok exists in Marketing & Ad Pixels group
const tiktokPerm = ALL_PERMISSIONS.find((p) => p.id === 'marketing.tiktok');
assert.ok(tiktokPerm, 'marketing.tiktok exists in ALL_PERMISSIONS');
assert.equal(resolvePermissionDisplayGroupId(tiktokPerm!), 'marketing', 'marketing.tiktok belongs to marketing group');

// 4. Verify recomputed role counts and percentages
const defaultRoles = buildDefaultRoleDefinitions();
const stats = computeRoleCoverageStats(defaultRoles, [], ALL_PERMISSIONS);

const byRole = Object.fromEntries(stats.map((s) => [s.role.id, s]));
assert.equal(byRole.super_admin.grantedCount, 65);
assert.equal(byRole.super_admin.totalCount, 65);
assert.equal(byRole.super_admin.percent, 100);

assert.equal(byRole.admin.grantedCount, 59);
assert.equal(byRole.admin.totalCount, 65);
assert.equal(byRole.admin.percent, 91);

assert.equal(byRole.manager.grantedCount, 50);
assert.equal(byRole.manager.totalCount, 65);
assert.equal(byRole.manager.percent, 77);

assert.equal(byRole.moderator.grantedCount, 17);
assert.equal(byRole.moderator.totalCount, 65);
assert.equal(byRole.moderator.percent, 26);

// 5. Verify stored role grants sanitizer strips ONLY removed keys without touching any other grant
const legacyStoredConfig = {
  version: 1,
  roles: [
    {
      id: 'super_admin',
      name: 'Super Admin',
      nameBn: 'সুপার অ্যাডমিন',
      colorKey: 'teal' as const,
      isSystem: true,
      isLocked: true,
      permissions: ['orders.view', 'plugins.install', 'telegram.view', 'chatbot.sms', 'referral.manage'],
    },
    {
      id: 'manager',
      name: 'Manager',
      nameBn: 'ম্যানেজার',
      colorKey: 'slate' as const,
      isSystem: true,
      isLocked: false,
      permissions: [
        'orders.view',
        'orders.edit',
        'plugins.view',
        'plugins.marketplace',
        'telegram.view',
        'telegram.inbox',
        'chatbot.sms',
        'sms.gateway',
        'referral.manage',
        'marketing.view',
      ],
    },
    {
      id: 'custom_ops_lead',
      name: 'Ops Lead',
      nameBn: 'অপস লিড',
      colorKey: 'cyan' as const,
      isSystem: false,
      isLocked: false,
      permissions: ['orders.view', 'delivery.manage', 'telegram.send', 'plugins.configure', 'custom_perm_keep_me'],
    },
  ],
  customPermissions: [
    { id: 'referral.manage', name: 'Referral', nameBn: 'রেফারেল', areaGroupId: 'settings' },
    { id: 'custom_perm_keep_me', name: 'Keep Me', nameBn: 'রাখুন', areaGroupId: 'plugins' },
  ],
};

const { config: cleaned, hadRemovedKeys } = sanitizeRolePermissionsConfig(legacyStoredConfig);
assert.equal(hadRemovedKeys, true, 'Detects and flags removed phantom keys');

const cleanedManager = cleaned.roles.find((r) => r.id === 'manager')!;
assert.deepEqual(
  cleanedManager.permissions,
  ['orders.view', 'orders.edit', 'marketing.view'],
  'Strips ONLY phantom keys from manager without altering other grants'
);

const cleanedCustomRole = cleaned.roles.find((r) => r.id === 'custom_ops_lead')!;
assert.deepEqual(
  cleanedCustomRole.permissions,
  ['orders.view', 'delivery.manage', 'custom_perm_keep_me'],
  'Strips ONLY phantom keys from custom role without altering other grants'
);

assert.equal(cleaned.customPermissions.length, 1, 'Strips referral.manage custom permission, keeps valid custom permission');
assert.equal(cleaned.customPermissions[0].id, 'custom_perm_keep_me');
assert.equal(cleaned.customPermissions[0].areaGroupId, 'settings', 'Remaps removed areaGroupId to settings');

const cleanedSuperAdmin = cleaned.roles.find((r) => r.id === 'super_admin')!;
assert.equal(cleanedSuperAdmin.isLocked, true);
assert.equal(cleanedSuperAdmin.permissions.length, 66, 'Super Admin stays locked at 65 built-in + 1 surviving custom');

// 6. Verify setLiveRoleDefinitions strips phantom keys and TikTok Ads permission gate is strictly enforced
setLiveCustomPermissions([]);
setLiveRoleDefinitions(
  defaultRoles.map((r) =>
    r.id === 'manager'
      ? {
          ...r,
          permissions: [...r.permissions.filter((k) => k !== 'marketing.tiktok'), 'plugins.view', 'telegram.view'],
        }
      : r
  ),
  true
);

assert.equal(
  getEffectiveRolePermissions('manager').includes('plugins.view'),
  false,
  'Live registry strips plugins.view'
);
assert.equal(
  getEffectiveRolePermissions('manager').includes('telegram.view'),
  false,
  'Live registry strips telegram.view'
);
assert.equal(
  hasPermission('manager', undefined, 'marketing.view'),
  true,
  'Manager still has marketing.view'
);
assert.equal(
  hasPermission('manager', undefined, 'marketing.tiktok'),
  false,
  'Revoking marketing.tiktok denies TikTok Ads even when marketing.view is granted'
);
assert.equal(
  hasPermission('admin', undefined, 'marketing.tiktok'),
  true,
  'Admin has marketing.tiktok by default'
);
assert.equal(
  hasPermission('moderator', undefined, 'marketing.tiktok'),
  false,
  'Moderator does not have marketing.tiktok by default'
);
assert.equal(
  hasPermission('super_admin', undefined, 'marketing.tiktok'),
  true,
  'Super Admin always has marketing.tiktok'
);

// Reset live state
setLiveCustomPermissions([]);
setLiveRoleDefinitions(buildDefaultRoleDefinitions(), false);
assert.equal(getAllActivePermissions().length, 65);
assert.deepEqual(sanitizeRolePermissionKeys(['orders.view', 'referral.manage', 'marketing.tiktok']), [
  'orders.view',
  'marketing.tiktok',
]);

// 7. Verify adminTabCatalog.ts and AdminPortal.tsx wire tiktok-ads to marketing.tiktok, and muse-permissions is untouched
const catalogSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/adminTabCatalog.ts'), 'utf8');
assert.ok(
  /id:\s*'tiktok-ads'[\s\S]*?requiredPermission:\s*'marketing\.tiktok'/.test(catalogSrc),
  'adminTabCatalog gates tiktok-ads with marketing.tiktok'
);
assert.ok(catalogSrc.includes("id: 'muse-permissions'"), 'Muse Permissions catalog entry untouched');

const portalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AdminPortal.tsx'), 'utf8');
assert.ok(portalSrc.includes("'tiktok-ads': 'marketing.tiktok'"), 'AdminPortal tabPermissionMap gates tiktok-ads with marketing.tiktok');
assert.ok(
  portalSrc.includes("currentTab === 'tiktok-ads'") &&
    portalSrc.includes("hasPermission(activeRole, getEffectiveRolePermissions(activeRole), 'marketing.tiktok')"),
  'AdminPortal render gate guards AdminTikTokAds with marketing.tiktok'
);
assert.ok(portalSrc.includes("currentTab === 'muse-permissions'"), 'Muse Permissions tab untouched in AdminPortal');

console.log('✓ ALL ROLES & PERMISSIONS PHANTOM CLEANUP & TIKTOK GATE TESTS PASSED!');
