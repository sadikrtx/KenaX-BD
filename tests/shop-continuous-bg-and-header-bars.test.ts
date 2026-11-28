import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';
import { evaluateAnnouncementBar, evaluateStoreOpenStatus } from '../src/utils/storeProfileEngine.ts';
import { ORDERED_SETTINGS_SUBTABS } from '../src/utils/settingsRelocation.ts';

const ROOT = process.cwd();
const readSrc = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

console.log('Running Shop Continuous Background & Header Bar Switches verification...');

// 1. Default ON state & independent persistence in SiteSettings / sanitizeSiteSettings
{
  assert.equal(INITIAL_WEBSITE_SETTINGS.announcementBarEnabled, true);
  assert.equal(INITIAL_WEBSITE_SETTINGS.showHeaderTrustStrip, true);
  assert.equal(INITIAL_WEBSITE_SETTINGS.showHeaderOpenStatusPill, true);

  const defaultSanitized = sanitizeSiteSettings({});
  assert.equal(defaultSanitized.announcementBarEnabled, true);
  assert.equal(defaultSanitized.showHeaderTrustStrip, true);
  assert.equal(defaultSanitized.showHeaderOpenStatusPill, true);

  const offAnnouncement = sanitizeSiteSettings({ announcementBarEnabled: false });
  assert.equal(offAnnouncement.announcementBarEnabled, false);
  assert.equal(offAnnouncement.showHeaderTrustStrip, true);
  assert.equal(offAnnouncement.showHeaderOpenStatusPill, true);
  assert.equal(evaluateAnnouncementBar(offAnnouncement).isEnabled, false);
  assert.equal(evaluateAnnouncementBar(offAnnouncement).isVisible, false);

  const offTrustStrip = sanitizeSiteSettings({ showHeaderTrustStrip: false });
  assert.equal(offTrustStrip.announcementBarEnabled, true);
  assert.equal(offTrustStrip.showHeaderTrustStrip, false);
  assert.equal(offTrustStrip.showHeaderOpenStatusPill, true);

  const offOpenPill = sanitizeSiteSettings({ showHeaderOpenStatusPill: false });
  assert.equal(offOpenPill.announcementBarEnabled, true);
  assert.equal(offOpenPill.showHeaderTrustStrip, true);
  assert.equal(offOpenPill.showHeaderOpenStatusPill, false);

  // Store open status helper still evaluates cleanly regardless of header pill visibility
  assert.equal(typeof evaluateStoreOpenStatus(offOpenPill).badgeTextBn, 'string');
  console.log('  PASS 1: All 3 header bar flags default to ON and toggle independently');
}

// 2. Header.tsx gating for all 3 top bars with zero leftover gap
{
  const headerSrc = readSrc('src/components/Header.tsx');
  assert.ok(headerSrc.includes("const showHeaderTrustStrip = siteSettings?.showHeaderTrustStrip !== false;"));
  assert.ok(headerSrc.includes("const showHeaderOpenStatusPill = siteSettings?.showHeaderOpenStatusPill !== false;"));
  assert.ok(headerSrc.includes('{showHeaderOpenStatusPill && ('));
  assert.ok(headerSrc.includes('data-testid="header-open-status-pill"'));
  assert.ok(headerSrc.includes('{showHeaderTrustStrip && ('));
  assert.ok(headerSrc.includes('data-testid="header-trust-strip"'));
  assert.ok(headerSrc.includes('{announcementEval.isEnabled && ('));
  console.log('  PASS 2: Header.tsx gates announcement bar, trust strip, and open-status pill cleanly');
}

// 3. AdminSettings.tsx "হেডার বার" section inside Store Design (switch + label only, no subtitles)
{
  assert.deepEqual(
    [...ORDERED_SETTINGS_SUBTABS],
    ['hero', 'promo_grid', 'promo', 'nav_items', 'profile', 'seo', 'policies']
  );

  const settingsSrc = readSrc('src/components/admin/AdminSettings.tsx');
  const groupIdx = settingsSrc.indexOf('data-testid="settings-store-design-group"');
  const sectionIdx = settingsSrc.indexOf('data-testid="settings-header-bars-section"');
  const mainBodyIdx = settingsSrc.indexOf('{/* Main Settings Body */}');
  assert.ok(groupIdx > -1 && sectionIdx > groupIdx && sectionIdx < mainBodyIdx, 'হেডার বার section must live inside Store Design area');

  const sectionBlock = settingsSrc.slice(sectionIdx, mainBodyIdx);
  assert.ok(sectionBlock.includes("t('হেডার বার', 'Header Bars')"));
  assert.ok(sectionBlock.includes('header-bar-toggle-announcement'));
  assert.ok(sectionBlock.includes('header-bar-toggle-trust-strip'));
  assert.ok(sectionBlock.includes('header-bar-toggle-open-status'));
  assert.ok(sectionBlock.includes('টপ ঘোষণা বার'));
  assert.ok(sectionBlock.includes('হেডার ট্রাস্ট স্ট্রিপ'));
  assert.ok(sectionBlock.includes('"এখন খোলা আছে" ব্যাজ'));
  assert.equal(sectionBlock.includes('<p'), false, 'হেডার বার section must not have helper/subtitle paragraphs');
  assert.ok(settingsSrc.includes('handleSaveHomepageBarsPatch({ [key]: nextValue })'), 'Toggles must save immediately');
  console.log('  PASS 3: AdminSettings Store Design contains switch-only হেডার বার section with immediate save');
}

// 4. ShopCatalogView.tsx continuous flat background (zero stacked white card wrappers)
{
  const shopSrc = readSrc('src/components/ShopCatalogView.tsx');
  const extractTagClass = (testId: string): string => {
    const idx = shopSrc.indexOf(`data-testid="${testId}"`);
    assert.ok(idx > -1, `ShopCatalogView must include data-testid="${testId}"`);
    const slice = shopSrc.slice(Math.max(0, idx - 120), idx + 220);
    const match = slice.match(/className="([^"]+)"/);
    assert.ok(match, `Could not find className for ${testId}`);
    return match[1];
  };

  for (const tid of [
    'shop-breadcrumb',
    'shop-toolbar',
    'shop-active-filter-chips',
    'shop-filter-sidebar',
  ]) {
    const cls = extractTagClass(tid);
    assert.equal(cls.includes('bg-white'), false, `${tid} must not sit in a white card box (${cls})`);
    assert.equal(cls.includes('shadow-'), false, `${tid} must not have a card shadow (${cls})`);
  }

  // ProductCard rendering remains intact
  assert.ok(shopSrc.includes('<ProductCard'));
  console.log('  PASS 4: ShopCatalogView breadcrumb, toolbar, chips, and filter sidebar sit flat on page background');
}

console.log('ALL SHOP BACKGROUND & HEADER BARS CHECKS PASSED!');
