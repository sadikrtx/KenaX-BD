import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_STOREFRONT_TEMPLATE_ID,
  STOREFRONT_TEMPLATE_REGISTRY,
  buildTemplateSwitchPatch,
  isSelectableStorefrontTemplate,
  resolveActiveTemplateId,
  resolveTemplateSettingsMap,
  updateSingleTemplateSettings,
} from '../src/utils/storefrontTemplates.ts';
import {
  carryAcrossStoreDesignMigration,
  sanitizeSiteSettings,
} from '../src/utils/sanitizeSiteSettings.ts';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings.ts';
import { normalizeSettingsSubTab, ORDERED_SETTINGS_SUBTABS } from '../src/utils/settingsRelocation.ts';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

// 1. Registry entries & status
assert.equal(DEFAULT_STOREFRONT_TEMPLATE_ID, 'current');
assert.equal(STOREFRONT_TEMPLATE_REGISTRY.length, 2);

const currentTpl = STOREFRONT_TEMPLATE_REGISTRY.find((t) => t.id === 'current');
const softvallyTpl = STOREFRONT_TEMPLATE_REGISTRY.find((t) => t.id === 'softvally');
assert.ok(currentTpl);
assert.equal(currentTpl.nameBn, 'বর্তমান ডিজাইন');
assert.equal(currentTpl.status, 'available');
assert.ok(softvallyTpl);
assert.equal(softvallyTpl.nameBn, 'Softvally স্টাইল');
assert.equal(softvallyTpl.status, 'available');

assert.equal(isSelectableStorefrontTemplate('current'), true);
assert.equal(isSelectableStorefrontTemplate('softvally'), true);
assert.equal(isSelectableStorefrontTemplate('unknown_tpl'), false);

// 2. Resolver defaults safely & accepts available templates, rejects invalid IDs
assert.equal(resolveActiveTemplateId(undefined), 'current');
assert.equal(resolveActiveTemplateId({}), 'current');
assert.equal(resolveActiveTemplateId({ activeStorefrontTemplateId: 'current' }), 'current');
assert.equal(resolveActiveTemplateId({ activeStorefrontTemplateId: 'softvally' }), 'softvally');
assert.equal(resolveActiveTemplateId({ activeStorefrontTemplateId: 'bad' as any }), 'current');

// 3. Builds switch patch for available templates and rejects unknown template
const toSoftvallyPatch = buildTemplateSwitchPatch(INITIAL_WEBSITE_SETTINGS, 'softvally');
assert.ok(toSoftvallyPatch);
assert.equal(toSoftvallyPatch.activeStorefrontTemplateId, 'softvally');
const backToCurrentPatch = buildTemplateSwitchPatch(
  { ...INITIAL_WEBSITE_SETTINGS, ...toSoftvallyPatch },
  'current'
);
assert.ok(backToCurrentPatch);
assert.equal(backToCurrentPatch.activeStorefrontTemplateId, 'current');
assert.equal(buildTemplateSwitchPatch(INITIAL_WEBSITE_SETTINGS, 'missing'), null);

// 4. Per-template settings seeded from live values & strictly isolated
const liveSettings = sanitizeSiteSettings({
  ...INITIAL_WEBSITE_SETTINGS,
  siteName: 'KenaX Live Test',
  brandColors: { primary: '#1E3A8A', accent: '#F59E0B', headerBg: '#FFFFFF', footerBg: '#F8FAFC' },
  heroBanners: [{ id: 'hero-1', title: 'Live Eid Banner', subtitle: '40% Off', image: 'https://example.com/h.jpg' }],
  promoGrid: { enabled: false, banners: [] },
});

const seededMap = resolveTemplateSettingsMap(liveSettings);
assert.equal(seededMap.current?.colors.primary, '#1E3A8A');
assert.equal(seededMap.softvally?.colors.primary, '#BE3E6D');
assert.equal(seededMap.current?.banner.heroBanners[0]?.title, 'Live Eid Banner');
assert.equal(seededMap.current?.banner.promoGridEnabled, false);

// Editing softvally config MUST NOT alter current config or live top-level fields
const editedMap = updateSingleTemplateSettings(liveSettings, 'softvally', {
  colors: { primary: '#9F1239', accent: '#F2A007', headerBg: '#FFFBF7', footerBg: '#FFFBF7' },
  sectionOrder: ['hero', 'slider_1'],
});
assert.equal(editedMap.softvally?.colors.primary, '#9F1239');
assert.deepEqual(editedMap.softvally?.sectionOrder, ['hero', 'slider_1']);
assert.equal(editedMap.current?.colors.primary, '#1E3A8A');
assert.notDeepEqual(editedMap.current?.sectionOrder, ['hero', 'slider_1']);

// 5. Sanitizer & migration preserve isolated template settings & live data verbatim
const switchedPatch = buildTemplateSwitchPatch(
  { ...liveSettings, storefrontTemplateSettings: editedMap },
  'current'
);
assert.ok(switchedPatch);
const afterSanitize = sanitizeSiteSettings({
  ...liveSettings,
  storefrontTemplateSettings: editedMap,
  ...switchedPatch,
});
assert.equal(afterSanitize.activeStorefrontTemplateId, 'current');
assert.equal(afterSanitize.storefrontTemplateSettings?.softvally?.colors.primary, '#9F1239');
assert.equal(afterSanitize.storefrontTemplateSettings?.current?.colors.primary, '#1E3A8A');
assert.equal(afterSanitize.heroBanners?.[0]?.title, 'Live Eid Banner');
assert.equal(afterSanitize.brandColors?.primary, '#1E3A8A');

const afterMigration = carryAcrossStoreDesignMigration(afterSanitize, { siteName: 'KenaX Live Test' });
assert.equal(afterMigration.activeStorefrontTemplateId, 'current');
assert.equal(afterMigration.storefrontTemplateSettings?.softvally?.colors.primary, '#9F1239');

// 6. Settings relocation & UI integration checks
assert.equal(normalizeSettingsSubTab('templates'), 'templates');
assert.equal(normalizeSettingsSubTab('template'), 'templates');
assert.deepEqual([...ORDERED_SETTINGS_SUBTABS], ['profile', 'hero', 'other_pages', 'seo', 'policies']);

const adminSettingsSrc = read('src/components/admin/AdminSettings.tsx');
assert.ok(adminSettingsSrc.includes('data-testid="settings-subtab-templates"'));
assert.ok(adminSettingsSrc.includes('StorefrontTemplatePicker'));
assert.ok(adminSettingsSrc.includes('টেমপ্লেট'));

const pickerSrc = read('src/components/admin/StorefrontTemplatePicker.tsx');
assert.ok(pickerSrc.includes('সক্রিয়'));
assert.ok(pickerSrc.includes('ব্যবহার করুন'));
assert.ok(pickerSrc.includes('শীঘ্রই আসছে'));
assert.ok(pickerSrc.includes('টেমপ্লেট পরিবর্তন করবেন?'));
assert.ok(pickerSrc.includes('বাতিল'));
assert.ok(pickerSrc.includes('নিশ্চিত করুন'));

const appSrc = read('src/App.tsx');
assert.ok(appSrc.includes('resolveActiveTemplateId(siteSettings)'));
assert.ok(appSrc.includes('data-storefront-template={activeStorefrontTemplateId}'));
assert.ok(appSrc.includes('setSiteSettings(prev)'));

console.log('✅ storefront-template-system-core tests passed!');
