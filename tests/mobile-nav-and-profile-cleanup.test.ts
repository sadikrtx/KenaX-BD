import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const headerSrc = fs.readFileSync(path.join(root, 'src/components/Header.tsx'), 'utf8');
const footerSrc = fs.readFileSync(path.join(root, 'src/components/Footer.tsx'), 'utf8');
const profileSrc = fs.readFileSync(path.join(root, 'src/components/CustomerDashboard.tsx'), 'utf8');

// 1. Header deduplicates mobile Search, Cart, Account, and Language against MobileBottomNav
assert.ok(headerSrc.includes("resolvePageBlocks('mobileNav', siteSettings)"));
assert.ok(headerSrc.includes('!hasBottomNavSearch'));
assert.ok(headerSrc.includes("hasBottomNavCart ? 'hidden md:inline-flex' : 'inline-flex'"));
assert.ok(headerSrc.includes("hasBottomNavAccount ? 'hidden md:block' : 'block'"));
assert.ok(headerSrc.includes('data-testid="drawer-language-toggle"'));
assert.ok(headerSrc.includes('data-testid="drawer-logout-btn"'));
assert.ok(headerSrc.includes('data-testid="header-track-order-btn"'));

// 2. Footer stays clean without language switcher (kept inside Account/Profile)
assert.ok(!footerSrc.includes('data-testid="footer-language-switcher"'));

// 3. CustomerDashboard removes redundant top header pills & places Language + Logout cleanly in bottom bar
assert.ok(!profileSrc.includes("t('প্রোফাইল / ঠিকানা যোগ', 'Edit Profile')"));
assert.ok(!profileSrc.includes("t('সংরক্ষিত ঠিকানা', 'Saved Addresses')} ({savedAddresses.length})"));
assert.ok(profileSrc.includes('data-testid="profile-account-footer"'));
assert.ok(profileSrc.includes('data-testid="profile-language-switcher"'));
assert.ok(profileSrc.includes('data-testid="profile-logout-btn"'));

console.log('ALL MOBILE NAV & PROFILE CLEANUP TESTS PASSED');
