import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { HeroBannerItem, SiteSettings } from '../src/types/index.ts';
import {
  DEFAULT_TEMPLATE_HOME_SECTIONS,
  TEMPLATE_RECOMMENDED_DEFAULTS,
  applyHeroOptionsToBanners,
  applyTemplateConfigToSettings,
  buildDefaultTemplateConfig,
  buildTemplateEditSavePatch,
  buildTemplateResetPatch,
  buildTemplateScopedCss,
  normalizeTemplateHomeSections,
  resolveSingleTemplateConfig,
} from '../src/utils/storefrontTemplates.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings.ts';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

// 1. Recommended defaults match template identities
assert.equal(TEMPLATE_RECOMMENDED_DEFAULTS.current.colors.primary, '#0F766E');
assert.equal(TEMPLATE_RECOMMENDED_DEFAULTS.current.colors.accent, '#F2A007');
assert.equal(TEMPLATE_RECOMMENDED_DEFAULTS.softvally.colors.accent, '#BE3E6D');
assert.equal(TEMPLATE_RECOMMENDED_DEFAULTS.softvally.colors.background, '#FFF7F9');

const banners: HeroBannerItem[] = [
  { id: 'b1', badge: '', title: 'Banner 1', subtitle: '', buttonText: '', image: 'https://example.com/1.jpg' },
  { id: 'b2', badge: '', title: 'Banner 2', subtitle: '', buttonText: '', image: 'https://example.com/2.jpg' },
  { id: 'b3', badge: '', title: 'Banner 3', subtitle: '', buttonText: '', image: 'https://example.com/3.jpg' },
];

const baseSettings = sanitizeSiteSettings({
  ...INITIAL_WEBSITE_SETTINGS,
  siteName: 'KenaX Test',
  heroBanners: banners,
  announcementBarText: 'সারা দেশে ক্যাশ অন ডেলিভারি',
});

// 2. Defaults seeded from live values (never blank)
const svDefault = buildDefaultTemplateConfig('softvally', baseSettings);
assert.equal(svDefault.announcement?.text, 'সারা দেশে ক্যাশ অন ডেলিভারি');
assert.equal(svDefault.heroOptions?.autoplay, true);
assert.equal(svDefault.heroOptions?.showDots, true);
assert.equal(svDefault.productCard?.showDiscountBadge, true);
assert.equal(svDefault.productCard?.showWishlistHeart, true);
assert.equal(svDefault.productCard?.showBuyNowButton, true);
assert.equal(svDefault.widgets?.showMobileBottomNav, true);
assert.equal(svDefault.widgets?.showChatButton, true);
assert.equal(svDefault.homeSections?.length, DEFAULT_TEMPLATE_HOME_SECTIONS.length);

// 3. Edit isolation: editing softvally MUST NOT alter current or live settings
const editedSv = {
  ...svDefault,
  colors: {
    ...svDefault.colors,
    primary: '#9D174D',
    accent: '#9D174D',
    background: '#FFF1F5',
    headerBg: '#FFFFFF',
    footerBg: '#1F1017',
  },
  announcement: { enabled: true, text: 'নতুন ঈদ অফার!', bgColor: '#831843' },
  heroOptions: {
    autoplay: false,
    showDots: false,
    selectedBannerIds: ['b3', 'b1'],
    bannerOrder: ['b3', 'b1', 'b2'],
  },
  homeSections: [
    { id: 'newsletter' as const, enabled: true },
    { id: 'categories' as const, enabled: false },
    { id: 'trending' as const, enabled: true },
    { id: 'promo_strip' as const, enabled: true },
    { id: 'arrivals' as const, enabled: true },
    { id: 'reviews' as const, enabled: false },
  ],
  productCard: {
    showDiscountBadge: false,
    showWishlistHeart: true,
    showBuyNowButton: false,
  },
  widgets: {
    showMobileBottomNav: false,
    showChatButton: false,
  },
};

const savePatch = buildTemplateEditSavePatch(baseSettings, 'softvally', editedSv);
const afterSave: SiteSettings = sanitizeSiteSettings({ ...baseSettings, ...savePatch });

// Check survival after sanitize (simulating reload/re-fetch)
const reloadedSv = resolveSingleTemplateConfig(afterSave, 'softvally');
const reloadedCurrent = resolveSingleTemplateConfig(afterSave, 'current');
assert.equal(reloadedSv.colors.accent, '#9D174D');
assert.equal(reloadedSv.announcement?.text, 'নতুন ঈদ অফার!');
assert.equal(reloadedSv.heroOptions?.autoplay, false);
assert.equal(reloadedSv.heroOptions?.showDots, false);
assert.equal(reloadedSv.homeSections?.[0]?.id, 'newsletter');
assert.equal(reloadedSv.homeSections?.[1]?.enabled, false);
assert.equal(reloadedSv.productCard?.showDiscountBadge, false);
assert.equal(reloadedSv.productCard?.showBuyNowButton, false);
assert.equal(reloadedSv.widgets?.showMobileBottomNav, false);
assert.equal(reloadedSv.widgets?.showChatButton, false);

// Current template untouched
assert.notEqual(reloadedCurrent.colors.accent, '#9D174D');
assert.equal(afterSave.announcementBarText, 'সারা দেশে ক্যাশ অন ডেলিভারি');

// 4. Hero ordering & filtering
const orderedBanners = applyHeroOptionsToBanners(banners, reloadedSv.heroOptions);
assert.deepEqual(
  orderedBanners.map((b) => b.id),
  ['b3', 'b1']
);

// 5. Non-mutating settings projection & scoped CSS generation
const projected = applyTemplateConfigToSettings(afterSave, 'softvally', reloadedSv);
assert.equal(projected.announcementBarText, 'নতুন ঈদ অফার!');
assert.equal(projected.heroAutoplay, false);
assert.equal(projected.heroShowDots, false);
assert.equal(afterSave.announcementBarText, 'সারা দেশে ক্যাশ অন ডেলিভারি');

const css = buildTemplateScopedCss('softvally', reloadedSv);
assert.ok(css.includes('--sv-accent: #9D174D;'));
assert.ok(css.includes('--sv-announcement-bg: #831843;'));
assert.ok(css.includes('--sv-footer-bg: #1F1017;'));

// 6. Reset resets ONLY softvally, keeps current edits intact
const withCurrentEdit = sanitizeSiteSettings({
  ...afterSave,
  ...buildTemplateEditSavePatch(afterSave, 'current', {
    ...reloadedCurrent,
    colors: { ...reloadedCurrent.colors, accent: '#1D4ED8', primary: '#1D4ED8' },
  }),
});
const resetSvPatch = buildTemplateResetPatch(withCurrentEdit, 'softvally');
const afterReset = sanitizeSiteSettings({ ...withCurrentEdit, ...resetSvPatch });
assert.equal(resolveSingleTemplateConfig(afterReset, 'softvally').colors.accent, '#BE3E6D');
assert.equal(resolveSingleTemplateConfig(afterReset, 'current').colors.accent, '#1D4ED8');

// 7. Section normalizer always retains missing canonical sections
const normalized = normalizeTemplateHomeSections([{ id: 'trending', enabled: false }]);
assert.equal(normalized.length, DEFAULT_TEMPLATE_HOME_SECTIONS.length);
assert.equal(normalized[0]?.id, 'trending');
assert.equal(normalized[0]?.enabled, false);

// 8. UI static verification
const panelSrc = read('src/components/admin/StorefrontTemplateEditPanel.tsx');
assert.ok(panelSrc.includes('টেমপ্লেট এডিট'));
assert.ok(panelSrc.includes('ডিফল্টে ফিরুন'));
assert.ok(panelSrc.includes('প্রিভিউ'));
assert.ok(panelSrc.includes('বাতিল'));
assert.ok(panelSrc.includes('সেভ করুন'));
assert.ok(panelSrc.includes('isChatConfigured'));

const previewSrc = read('src/components/templates/StorefrontTemplatePreviewOverlay.tsx');
assert.ok(previewSrc.includes('প্রিভিউ মোড'));
assert.ok(previewSrc.includes('অসংরক্ষিত পরিবর্তন'));
assert.ok(previewSrc.includes('এডিটে ফিরুন'));

const appSrc = read('src/App.tsx');
assert.ok(appSrc.includes('template-edit-theme-vars'));
assert.ok(appSrc.includes('showTemplateBottomNav'));
assert.ok(appSrc.includes('showTemplateChatButton'));
assert.ok(appSrc.includes('StorefrontTemplatePreviewOverlay'));

console.log('✅ template-edit-options tests passed!');
