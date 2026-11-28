import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_NAV_SECTION_DEFS,
  ADMIN_SETTINGS_TAB_DEF,
  getPermittedSearchableTabs,
} from '../src/utils/adminTabCatalog.ts';
import { isSidebarItemActive } from '../src/utils/adminSidebarNav.ts';
import {
  ORDERED_SETTINGS_SUBTABS,
  isRelocatedSettingsTab,
  resolveAllowedSettingsSubTab,
  resolveSettingsAreaPermissions,
  resolveSettingsSubTabFromRoute,
} from '../src/utils/settingsRelocation.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/lib/permissions.ts';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';

const ROOT = process.cwd();
const readSrc = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

console.log('Running SEO & Store Policies relocation into Settings verification...');

// 1. Both entries removed from সিস্টেম (system) sidebar group; nothing else in system changed
{
  const systemGroup = ADMIN_NAV_SECTION_DEFS.find((g) => g.key === 'system');
  assert.ok(systemGroup, 'system group must exist');
  const systemIds = systemGroup.items.map((i) => i.id);
  assert.deepEqual(
    systemIds,
    [
      'integration-settings',
      'payment-gateways',
      'muse-permissions',
      'alert-center',
      'system-maintenance',
      'logs',
    ],
    'সিস্টেম group must lose ONLY seo-settings and policies; all other items stay in exact order'
  );

  const allSidebarIds = ADMIN_NAV_SECTION_DEFS.flatMap((g) => g.items.map((i) => i.id));
  assert.equal(allSidebarIds.includes('seo-settings'), false, 'seo-settings must not appear in sidebar groups');
  assert.equal(allSidebarIds.includes('policies'), false, 'policies must not appear in sidebar groups');
  assert.equal(ADMIN_SETTINGS_TAB_DEF.id, 'settings');
  console.log('  PASS 1: SEO & Store Policies removed from সিস্টেম; all other System items untouched');
}

// 2. Exact 7-area order inside AdminSettings.tsx + single SEO editor across the entire admin
{
  assert.deepEqual(
    [...ORDERED_SETTINGS_SUBTABS],
    ['hero', 'promo_grid', 'promo', 'nav_items', 'profile', 'seo', 'policies']
  );

  const settingsSrc = readSrc('src/components/admin/AdminSettings.tsx');
  const orderedTestIds = [
    'settings-subtab-hero',
    'settings-subtab-promo-grid',
    'settings-subtab-mid-promo',
    'settings-subtab-nav',
    'settings-subtab-profile',
    'settings-subtab-seo',
    'settings-subtab-policies',
  ];

  let prevIdx = -1;
  for (const tid of orderedTestIds) {
    const idx = settingsSrc.indexOf(tid);
    assert.ok(idx > -1, `AdminSettings must render ${tid}`);
    assert.ok(idx > prevIdx, `Sub-tab order mismatch: ${tid} must follow previous sub-tab`);
    prevIdx = idx;
  }

  // Clean Bangla labels
  assert.ok(settingsSrc.includes('হিরো স্লাইড'));
  assert.ok(settingsSrc.includes('প্রোমো গ্রিড'));
  assert.ok(settingsSrc.includes('মিড প্রোমো ব্যানার'));
  assert.ok(settingsSrc.includes('হেডার মেনু ও প্রাধান্য'));
  assert.ok(settingsSrc.includes('স্টোর প্রোফাইল'));
  assert.ok(settingsSrc.includes('SEO ও মেটা ট্যাগ'));
  assert.ok(settingsSrc.includes('স্টোর পলিসি'));

  // Full SEO and Policies components mounted inside AdminSettings, and NOT duplicated in AdminPortal
  assert.ok(settingsSrc.includes('<AdminSEOSettings'));
  assert.ok(settingsSrc.includes('<AdminPoliciesSettings'));

  const portalSrc = readSrc('src/components/AdminPortal.tsx');
  assert.equal(
    portalSrc.includes('<AdminSEOSettings'),
    false,
    'Exactly ONE SEO editor must exist in the whole admin (inside AdminSettings only)'
  );
  assert.equal(
    portalSrc.includes('<AdminPoliciesSettings'),
    false,
    'Policies editor must live inside AdminSettings only'
  );
  console.log('  PASS 2: All 7 Settings sub-tabs exist in exact order; single SEO & Policies mount inside AdminSettings');
}

// 3. Old routes & links redirect cleanly into Settings sub-tabs (zero dead links)
{
  assert.equal(isRelocatedSettingsTab('settings'), true);
  assert.equal(isRelocatedSettingsTab('seo-settings'), true);
  assert.equal(isRelocatedSettingsTab('policies'), true);
  assert.equal(isRelocatedSettingsTab('orders'), false);

  assert.equal(resolveSettingsSubTabFromRoute('seo-settings'), 'seo');
  assert.equal(resolveSettingsSubTabFromRoute('policies'), 'policies');
  assert.equal(resolveSettingsSubTabFromRoute('settings', 'seo'), 'seo');
  assert.equal(resolveSettingsSubTabFromRoute('settings', 'policies'), 'policies');
  assert.equal(resolveSettingsSubTabFromRoute('settings', 'footer'), 'profile');

  assert.equal(isSidebarItemActive('settings', 'settings'), true);
  assert.equal(isSidebarItemActive('settings', 'seo-settings'), true);
  assert.equal(isSidebarItemActive('settings', 'policies'), true);
  console.log('  PASS 3: Legacy seo-settings and policies routes resolve to Settings sub-tabs with active sidebar state');
}

// 4. Relocated permission gating preserves exact prior role access
{
  // Super Admin sees everything
  const saPerms = resolveSettingsAreaPermissions('super_admin', DEFAULT_ROLE_PERMISSIONS.super_admin);
  assert.equal(saPerms.canViewCoreSettings, true);
  assert.equal(saPerms.canViewSeo, true);
  assert.equal(saPerms.canEditSeo, true);
  assert.equal(saPerms.canViewPolicies, true);
  assert.equal(saPerms.canViewSettingsTab, true);

  // SEO-only role (has seo.manage, NO settings.view): can open Settings, sees ONLY SEO sub-tab
  const seoOnlyPerms = resolveSettingsAreaPermissions('staff', ['seo.manage']);
  assert.equal(seoOnlyPerms.canViewCoreSettings, false);
  assert.equal(seoOnlyPerms.canViewSeo, true);
  assert.equal(seoOnlyPerms.canEditSeo, true);
  assert.equal(seoOnlyPerms.canViewPolicies, false);
  assert.equal(seoOnlyPerms.canViewSettingsTab, true);
  assert.equal(resolveAllowedSettingsSubTab('hero', seoOnlyPerms), 'seo');
  assert.equal(resolveAllowedSettingsSubTab('policies', seoOnlyPerms), 'seo');
  assert.equal(resolveAllowedSettingsSubTab('seo', seoOnlyPerms), 'seo');

  const seoOnlySearchTabs = getPermittedSearchableTabs('staff', ['seo.manage']);
  assert.equal(
    seoOnlySearchTabs.some((t) => t.id === 'settings'),
    true,
    'SEO-only role must still be able to reach Settings'
  );

  // Custom seo.* key also gates SEO
  const customSeoPerms = resolveSettingsAreaPermissions('staff', ['seo.audit']);
  assert.equal(customSeoPerms.canViewSeo, true);
  assert.equal(customSeoPerms.canViewSettingsTab, true);

  // Settings-view role WITHOUT seo.manage: sees core 5 + Policies, CANNOT see SEO
  const noSeoPerms = resolveSettingsAreaPermissions('staff', ['settings.view']);
  assert.equal(noSeoPerms.canViewCoreSettings, true);
  assert.equal(noSeoPerms.canViewPolicies, true);
  assert.equal(noSeoPerms.canViewSeo, false);
  assert.equal(noSeoPerms.canViewSettingsTab, true);
  assert.equal(resolveAllowedSettingsSubTab('seo', noSeoPerms), 'hero');
  assert.equal(resolveAllowedSettingsSubTab('policies', noSeoPerms), 'policies');

  // Role with neither settings.view nor seo.*: Settings hidden completely
  const nonePerms = resolveSettingsAreaPermissions('staff', ['orders.view']);
  assert.equal(nonePerms.canViewSettingsTab, false);
  assert.equal(resolveAllowedSettingsSubTab('seo', nonePerms), null);

  const noneSearchTabs = getPermittedSearchableTabs('staff', ['orders.view']);
  assert.equal(
    noneSearchTabs.some((t) => t.id === 'settings'),
    false,
    'Role without settings/seo/policies access must not see Settings'
  );
  console.log('  PASS 4: Permission gating for Core Settings, SEO (seo.*), and Store Policies matches prior behavior');
}

// 5. Editors-closed-by-default behavior intact & zero SEO/Policy data loss
{
  const promoGridSrc = readSrc('src/components/admin/AdminPromoGridManager.tsx');
  assert.ok(promoGridSrc.includes('useState<string | null>(null)'));

  const midPromoSrc = readSrc('src/components/admin/AdminMidPromoBanner.tsx');
  assert.ok(midPromoSrc.includes('const [isEditorOpen, setIsEditorOpen] = useState(false);'));

  const policiesSrc = readSrc('src/components/admin/AdminPoliciesSettings.tsx');
  assert.ok(policiesSrc.includes("const [viewMode, setViewMode] = useState<'list' | 'editor'>('list');"));

  const sampleSettings = {
    ...INITIAL_WEBSITE_SETTINGS,
    seoSettings: {
      ...(INITIAL_WEBSITE_SETTINGS.seoSettings || {}),
      metaTitle: 'KenaX BD Official Store',
      metaDescription: 'Trusted online shopping in Bangladesh',
      googleSiteVerification: 'abc-verify-123',
    },
    storePolicies: [
      {
        id: 'privacy-policy',
        title: 'গোপনীয়তা নীতিমালা',
        slug: 'privacy-policy',
        content: '<p>Saved policy body</p>',
        published: true,
        showInFooter: true,
        order: 1,
      },
    ],
  };
  const preserved = sanitizeSiteSettings(sampleSettings as any);
  assert.equal(preserved.seoSettings?.metaTitle, 'KenaX BD Official Store');
  assert.equal(preserved.seoSettings?.googleSiteVerification, 'abc-verify-123');
  assert.equal(preserved.storePolicies?.[0]?.title, 'গোপনীয়তা নীতিমালা');
  assert.ok(String(preserved.storePolicies?.[0]?.content || '').includes('Saved policy body'));
  console.log('  PASS 5: Editors-closed-by-default & SEO/Policies saved data preservation verified');
}

console.log('ALL SEO & STORE POLICIES RELOCATION CHECKS PASSED!');
