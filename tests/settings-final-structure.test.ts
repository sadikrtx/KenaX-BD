import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ADMIN_NAV_SECTION_DEFS, ADMIN_SETTINGS_TAB_DEF } from '../src/utils/adminTabCatalog.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings.ts';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

async function runTests() {
  console.log(
    '1. Verifying সেটিংস (AdminSettings.tsx) has clean 4+1 Bangla tabs (দোকানের তথ্য, ওয়েবসাইট সাজানো, অন্যান্য পেজ, গুগল ও শেয়ার, নীতিমালা) and NO system-only tabs...'
  );
  const settingsSrc = read('src/components/admin/AdminSettings.tsx');

  const orderedSubtabs = [
    'settings-subtab-profile',
    'settings-subtab-hero',
    'settings-subtab-other-pages',
    'settings-subtab-seo',
    'settings-subtab-policies',
  ];

  let prevIdx = -1;
  for (const subtab of orderedSubtabs) {
    const idx = settingsSrc.indexOf(subtab);
    assert.ok(idx > -1, `AdminSettings must include ${subtab}`);
    assert.ok(
      idx > prevIdx,
      `AdminSettings section order mismatch: ${subtab} must appear after previous subtab`
    );
    prevIdx = idx;
  }

  assert.ok(settingsSrc.includes('data-testid="settings-store-design-group"'));
  assert.ok(settingsSrc.includes('দোকানের তথ্য'));
  assert.ok(settingsSrc.includes('ওয়েবসাইট সাজানো'));
  assert.ok(settingsSrc.includes('অন্যান্য পেজ'));
  assert.ok(settingsSrc.includes('গুগল ও শেয়ার'));
  assert.ok(settingsSrc.includes('নীতিমালা'));
  assert.ok(settingsSrc.includes('StoreDesignBuilder'));
  assert.ok(settingsSrc.includes('AdminStoreProfile'));
  assert.ok(settingsSrc.includes('AdminSEOSettings'));
  assert.ok(settingsSrc.includes('AdminPoliciesSettings'));

  // System items & duplicate link cards MUST NOT exist in AdminSettings.tsx
  for (const forbidden of [
    'AdminMusePermissions',
    'AdminAlertCenter',
    'AdminIntegrationSettings',
    'AdminMaintenanceSettings',
    'tab-muse-integration',
    'tab-muse-permissions',
    'tab-alert-center',
    'tab-system-maintenance',
    'settings-policies-link-card',
    'muse_integration',
    'muse_permissions',
    'alert_center',
    'onNavigateToIntegration',
    'onNavigateToPolicies',
  ]) {
    assert.equal(
      settingsSrc.includes(forbidden),
      false,
      `AdminSettings.tsx must NOT contain ${forbidden}`
    );
  }

  console.log('2. Verifying Promo Grid opens with NO card selected and editor CLOSED by default...');
  const promoGridSrc = read('src/components/admin/AdminPromoGridManager.tsx');
  assert.ok(
    promoGridSrc.includes('useState<string | null>(null)'),
    'AdminPromoGridManager must default selectedCardId to null'
  );
  assert.ok(
    promoGridSrc.includes('if (!selectedCardId || !cards.length) return -1;'),
    'AdminPromoGridManager must not auto-select index 0 when selectedCardId is null'
  );
  assert.ok(
    promoGridSrc.includes('data-testid="promo-grid-editor-panel"'),
    'AdminPromoGridManager must render editor panel only when a card is selected'
  );
  assert.ok(
    promoGridSrc.includes('setSelectedCardId(null);'),
    'AdminPromoGridManager must close editor (selectedCardId = null) on close/save'
  );

  console.log('3. Verifying Mid Promo Banner opens with editor CLOSED by default...');
  const midPromoSrc = read('src/components/admin/AdminMidPromoBanner.tsx');
  assert.ok(
    midPromoSrc.includes('const [editingBannerId, setEditingBannerId] = useState<string | null>(null);'),
    'AdminMidPromoBanner must default editingBannerId to null'
  );
  assert.ok(
    midPromoSrc.includes('data-testid={`mid-promo-edit-${b.id}`}'),
    'AdminMidPromoBanner must provide an explicit Edit button to open the editor'
  );
  assert.ok(
    midPromoSrc.includes('if (!editingBannerId) {'),
    'AdminMidPromoBanner must gate editor rendering behind editingBannerId'
  );
  assert.ok(
    midPromoSrc.includes('setEditingBannerId(null);'),
    'AdminMidPromoBanner must close editor on save/close'
  );

  console.log('4. Verifying sidebar top-level সেটিংস and SYSTEM exact section order (other tabs untouched)...');
  assert.equal(ADMIN_SETTINGS_TAB_DEF.id, 'settings');
  assert.equal(ADMIN_SETTINGS_TAB_DEF.labelBn, 'সেটিংস');

  const systemSection = ADMIN_NAV_SECTION_DEFS.find((s) => s.key === 'system');
  assert.ok(systemSection, 'SYSTEM section must exist in ADMIN_NAV_SECTION_DEFS');
  const systemIds = systemSection.items.map((it) => it.id);
  assert.deepEqual(
    systemIds.slice(0, 6),
    ['integration-settings', 'payment-gateways', 'muse-permissions', 'alert-center', 'system-maintenance', 'logs'],
    'SYSTEM order must have Payment Gateways right after Integrations, followed by Permissions, Alert Center, System Maintenance, Activity Logs'
  );
  for (const item of [ADMIN_SETTINGS_TAB_DEF, ...systemSection.items]) {
    assert.equal(
      /[()]/.test(item.labelBn),
      false,
      `Sidebar Bangla label must not contain brackets: ${item.labelBn}`
    );
  }

  console.log('5. Verifying AdminPortal preserves SYSTEM routing and Super Admin gating...');
  const portalSrc = read('src/components/AdminPortal.tsx');
  assert.ok(portalSrc.includes("currentTab === 'integration-settings' && activeRole === 'super_admin'"));
  assert.ok(portalSrc.includes("currentTab === 'muse-permissions' && activeRole === 'super_admin'"));
  assert.ok(portalSrc.includes("currentTab === 'alert-center' && activeRole === 'super_admin'"));
  assert.ok(portalSrc.includes("currentTab === 'system-maintenance' && activeRole === 'super_admin'"));
  assert.ok(portalSrc.includes('isRelocatedSettingsTab(currentTab)'));

  console.log('6. Verifying zero settings data loss across all stored settings objects...');
  const sampleOwnerSettings = {
    ...INITIAL_WEBSITE_SETTINGS,
    siteName: 'KenaX BD Custom',
    tagline: 'Owner Custom Tagline',
    metaTitle: 'Custom SEO Title',
    metaDescription: 'Custom SEO Desc',
    metaKeywords: 'custom, seo, keywords',
    heroBanners: [
      {
        id: 'slide-1',
        title: 'Eid Offer',
        subtitle: 'Up to 40% off',
        image: 'https://example.com/hero.jpg',
        enabled: true,
      },
    ],
    navigationItems: [
      { id: 'nav-1', label: 'হোম', labelEn: 'Home', url: '/', enabled: true },
    ],
    promoGrid: {
      enabled: true,
      banners: [
        {
          id: 'p1',
          title: 'Flash',
          subtitle: 'Deal',
          image: 'https://example.com/p1.jpg',
          link: '/shop',
          enabled: true,
        },
      ],
    },
    flashSaleBanner: {
      enabled: true,
      title: 'Mid Promo',
      subtitle: 'Limited',
      buttonText: 'Shop',
      buttonLink: '/shop',
    },
    maintenanceMode: {
      enabled: true,
      mode: 'orders_only' as const,
      title: 'Scheduled Update',
      message: 'Back soon',
    },
  };
  const preserved = sanitizeSiteSettings(sampleOwnerSettings as any);
  assert.equal(preserved.siteName, 'KenaX BD Custom');
  assert.equal(preserved.metaTitle, 'Custom SEO Title');
  assert.equal(preserved.metaDescription, 'Custom SEO Desc');
  assert.equal(preserved.metaKeywords, 'custom, seo, keywords');
  assert.equal(preserved.heroBanners?.[0]?.title, 'Eid Offer');
  assert.equal(preserved.navigationItems?.[0]?.label, 'হোম');
  assert.equal(preserved.promoGrid?.banners?.[0]?.title, 'Flash');
  assert.equal(preserved.flashSaleBanner?.title, 'Mid Promo');
  assert.equal(preserved.maintenanceMode?.enabled, true);

  console.log('✅ All সেটিংস single Store Design, SEO removal & default-closed editor checks passed!');
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
