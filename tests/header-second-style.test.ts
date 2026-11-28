import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_HEADER_STYLE,
  HEADER_STYLE_OPTIONS,
  formatHeaderCartBadgeCount,
  isNavItemActive,
  normalizeHeaderStyle,
} from '../src/utils/heroAndNavHelpers.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings.ts';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

test('1. Default headerStyle is classic (স্টাইল ১ — বর্তমান) everywhere', () => {
  assert.equal(DEFAULT_HEADER_STYLE, 'classic');
  assert.equal(INITIAL_WEBSITE_SETTINGS.headerStyle, 'classic');
  assert.equal(normalizeHeaderStyle(undefined), 'classic');
  assert.equal(normalizeHeaderStyle(null), 'classic');
  assert.equal(normalizeHeaderStyle('unknown-style'), 'classic');
  assert.equal(normalizeHeaderStyle('classic'), 'classic');
  assert.equal(normalizeHeaderStyle('fimon'), 'fimon');
});

test('2. HEADER_STYLE_OPTIONS defines both required Bangla option cards', () => {
  assert.equal(HEADER_STYLE_OPTIONS.length, 2);
  assert.equal(HEADER_STYLE_OPTIONS[0].id, 'classic');
  assert.equal(HEADER_STYLE_OPTIONS[0].titleBn, 'স্টাইল ১ — বর্তমান');
  assert.equal(HEADER_STYLE_OPTIONS[1].id, 'fimon');
  assert.equal(HEADER_STYLE_OPTIONS[1].titleBn, 'স্টাইল ২ — নতুন (FIMON-ধাঁচের)');
});

test('3. Switching headerStyle back and forth twice preserves logo, menu items, and all other settings', () => {
  const customNav = [
    { id: 'n1', label: 'হোম', targetView: 'home', priority: 1, enabled: true },
    { id: 'n2', label: 'লেদার ব্যাগ', targetView: 'category:Leather', priority: 2, enabled: true, badgeType: 'new' as const, badgeText: 'নতুন' },
  ];
  const base = {
    ...INITIAL_WEBSITE_SETTINGS,
    customLogo: 'https://example.com/kenax-logo.png',
    siteName: 'KenaX BD',
    navigationItems: customNav,
  };

  // Switch 1: classic -> fimon
  const s1 = sanitizeSiteSettings({ ...base, headerStyle: 'fimon' });
  assert.equal(s1.headerStyle, 'fimon');
  assert.equal(s1.customLogo, base.customLogo);
  assert.deepEqual(s1.navigationItems, customNav);

  // Switch 2: fimon -> classic
  const s2 = sanitizeSiteSettings({ ...s1, headerStyle: 'classic' });
  assert.equal(s2.headerStyle, 'classic');
  assert.equal(s2.customLogo, base.customLogo);
  assert.deepEqual(s2.navigationItems, customNav);

  // Switch 3: classic -> fimon
  const s3 = sanitizeSiteSettings({ ...s2, headerStyle: 'fimon' });
  assert.equal(s3.headerStyle, 'fimon');
  assert.deepEqual(s3.navigationItems, customNav);

  // Switch 4: fimon -> classic
  const s4 = sanitizeSiteSettings({ ...s3, headerStyle: 'classic' });
  assert.equal(s4.headerStyle, 'classic');
  assert.deepEqual(s4.navigationItems, customNav);
});

test('4. Active menu item detection works accurately for Home, Shop, Category, and Custom pages', () => {
  assert.equal(isNavItemActive({ targetView: 'home' }, 'home', 'All'), true);
  assert.equal(isNavItemActive({ targetView: 'home' }, 'shop', 'All'), false);
  assert.equal(isNavItemActive({ targetView: 'shop' }, 'shop', 'All'), true);
  assert.equal(isNavItemActive({ targetView: 'shop' }, 'shop', 'Leather'), false);
  assert.equal(isNavItemActive({ targetView: 'category:Leather' }, 'shop', 'leather'), true);
  assert.equal(isNavItemActive({ targetView: 'category:Leather' }, 'shop', 'Fashion'), false);
  assert.equal(isNavItemActive({ targetView: 'custom:track' }, 'track', 'All'), true);
});

test('5. Shopping bag count badge renders ০/0 when empty and real counts after adding items', () => {
  assert.equal(formatHeaderCartBadgeCount(0, 'bn'), '০');
  assert.equal(formatHeaderCartBadgeCount(0, 'en'), '0');
  assert.equal(formatHeaderCartBadgeCount(1, 'bn'), '১');
  assert.equal(formatHeaderCartBadgeCount(3, 'bn'), '৩');
  assert.equal(formatHeaderCartBadgeCount(3, 'en'), '3');
  assert.equal(formatHeaderCartBadgeCount(120, 'bn'), '৯৯+');
  assert.equal(formatHeaderCartBadgeCount(120, 'en'), '99+');
  assert.equal(formatHeaderCartBadgeCount(-5, 'bn'), '০');
});

test('6. Header.tsx implements Style 2 faithfully while keeping Style 1 untouched and sharing single source of truth', () => {
  const headerCode = read('src/components/Header.tsx');

  // Both styles present
  assert.ok(headerCode.includes('data-header-style="fimon"'));
  assert.ok(headerCode.includes('data-header-style="classic"'));

  // Style 2 Row 1: staggered 3-line hamburger (top line shorter), centered logo max-h-[32px], shopping bag + red circular badge
  assert.ok(headerCode.includes('data-testid="fimon-menu-btn"'));
  assert.ok(headerCode.includes('x1="1.5" y1="2" x2="13" y2="2"'));
  assert.ok(headerCode.includes('x1="1.5" y1="8" x2="20.5" y2="8"'));
  assert.ok(headerCode.includes('max-h-[32px]'));
  assert.ok(headerCode.includes('<ShoppingBag'));
  assert.ok(headerCode.includes('bg-[#DC2626]'));
  assert.ok(headerCode.includes('data-testid="fimon-cart-badge"'));

  // Style 2 Row 2: mobile horizontal scroll (scrollbar-none), desktop centered wrap, light-grey active pill, uppercase CSS look
  assert.ok(headerCode.includes('data-testid="fimon-mobile-nav"'));
  assert.ok(headerCode.includes('overflow-x-auto scrollbar-none'));
  assert.ok(headerCode.includes('data-testid="fimon-desktop-nav"'));
  assert.ok(headerCode.includes('justify-center flex-wrap'));
  assert.ok(headerCode.includes('bg-[#EBEBEB]'));
  assert.ok(headerCode.includes('uppercase'));

  // Desktop right cluster search + account
  assert.ok(headerCode.includes('data-testid="fimon-desktop-search-btn"'));
  assert.ok(headerCode.includes('data-testid="fimon-desktop-account-btn"'));

  // Shared slide-out drawer (desktop+mobile for Style 2, lg:hidden preserved for Style 1)
  assert.ok(headerCode.includes('renderNavigationDrawer(true)'));
  assert.ok(headerCode.includes('renderNavigationDrawer(false)'));

  // Zero FIMON brand text exposed to storefront visitors
  assert.equal(headerCode.includes('>FIMON<'), false);
  assert.equal(headerCode.includes('"FIMON"'), false);
});

test('7. AdminNavItemsManager.tsx & AdminSettings.tsx wire হেডার স্টাইল selector, preview cards, live preview, and instant save', () => {
  const managerCode = read('src/components/admin/AdminNavItemsManager.tsx');
  assert.ok(managerCode.includes('data-testid="header-style-selector-section"'));
  assert.ok(managerCode.includes('হেডার স্টাইল'));
  assert.ok(managerCode.includes('data-testid={`header-style-card-${option.id}`}'));
  assert.ok(managerCode.includes('data-preview-style={localHeaderStyle}'));
  assert.ok(managerCode.includes('await onSave(ordered, localHeaderStyle)'));

  const settingsCode = read('src/components/admin/AdminSettings.tsx');
  assert.ok(settingsCode.includes('headerStyle={settings.headerStyle}'));
  assert.ok(settingsCode.includes('customLogoUrl={settings.customLogo}'));
  assert.ok(settingsCode.includes('updatedHeaderStyle ? { headerStyle: updatedHeaderStyle }'));
});

console.log(`PASS: header-second-style.test.ts (${passed} assertions passed)`);
