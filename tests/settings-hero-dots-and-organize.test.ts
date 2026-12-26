import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';
import {
  DEFAULT_PROMO_BANNERS,
  getCleanPromoGridSettings,
} from '../src/data/defaultPromoBanners.ts';
import { STORE_DESIGN_PAGES, resolvePageBlocks } from '../src/utils/storePageBuilder.ts';
import { ORDERED_SETTINGS_SUBTABS } from '../src/utils/settingsRelocation.ts';

const ROOT = process.cwd();
const readSrc = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

console.log('=== Verifying Hero Dots Toggle, Hero Editor UX, Promo Grid Images & Settings 4+1 Organize ===');

// 1. heroShowDots default false & preserved by sanitizeSiteSettings
{
  assert.equal(INITIAL_WEBSITE_SETTINGS.heroShowDots, false, 'heroShowDots must default to false');

  const sanitizedDefault = sanitizeSiteSettings({ ...INITIAL_WEBSITE_SETTINGS } as any);
  assert.equal(sanitizedDefault.heroShowDots, false);

  const sanitizedEnabled = sanitizeSiteSettings({ ...INITIAL_WEBSITE_SETTINGS, heroShowDots: true } as any);
  assert.equal(sanitizedEnabled.heroShowDots, true);

  const heroBannerSrc = readSrc('src/components/HeroBanner.tsx');
  assert.ok(heroBannerSrc.includes('heroShowDots = false'), 'HeroBanner must default heroShowDots to false');
  assert.ok(
    heroBannerSrc.includes('heroShowDots === true && activeSlides.length > 1'),
    'HeroBanner must gate small dots behind heroShowDots'
  );
  assert.ok(
    heroBannerSrc.includes('h-1.5') &&
      heroBannerSrc.includes('w-[18px]') &&
      heroBannerSrc.includes('w-1.5'),
    'HeroBanner dots must be small overlay pills (w-[18px] active, w-1.5 inactive, h-1.5 tall)'
  );

  const heroMgrSrc = readSrc('src/components/admin/AdminHeroSlidesManager.tsx');
  assert.ok(heroMgrSrc.includes('স্লাইড ডট দেখান'), 'AdminHeroSlidesManager must include heroShowDots toggle');
  assert.ok(heroMgrSrc.includes('ডেস্কটপ'), 'AdminHeroSlidesManager must show live desktop preview');
  assert.ok(heroMgrSrc.includes('মোবাইল'), 'AdminHeroSlidesManager must show live mobile preview');
  assert.ok(heroMgrSrc.includes('মোবাইল ছবি সরান'), 'AdminHeroSlidesManager must support removing mobile image');
  assert.ok(heroMgrSrc.includes('hero-unsaved-close-confirm'), 'AdminHeroSlidesManager must confirm before discarding unsaved edits');
  assert.ok(heroMgrSrc.includes('altText'), 'AdminHeroSlidesManager must support altText field');
  assert.ok(heroMgrSrc.includes('cropZoom'), 'AdminHeroSlidesManager must support cropZoom field');
  console.log('✓ 1. heroShowDots toggle, small HeroBanner dots & Hero Slide Editor UX verified');
}

// 2. Promo Grid bundled fallback images & Mid Promo directional gradient scrim
{
  for (const card of DEFAULT_PROMO_BANNERS) {
    assert.ok(
      typeof card.backgroundImage === 'string' && card.backgroundImage.trim().length > 0,
      `Promo Grid default card "${card.id}" must have a valid backgroundImage`
    );
  }
  const resolved = getCleanPromoGridSettings({
    enabled: true,
    banners: DEFAULT_PROMO_BANNERS.map((b) => ({ ...b, backgroundImage: '' })),
  });
  for (const card of resolved.banners) {
    assert.ok(
      typeof card.backgroundImage === 'string' && card.backgroundImage.trim().length > 0,
      `Resolved promo card "${card.id}" must backfill bundled backgroundImage`
    );
  }

  const midPromoSrc = readSrc('src/components/MidPromoBannerView.tsx');
  assert.ok(
    midPromoSrc.includes('scrimGradient') && midPromoSrc.includes('linear-gradient('),
    'MidPromoBannerView must apply multi-stop directional readability scrim'
  );
  console.log('✓ 2. Promo Grid images & Mid Promo scrim verified');
}

// 3. Settings 4+1 clean Bangla tabs & single-source Store Profile
{
  assert.deepEqual([...ORDERED_SETTINGS_SUBTABS], ['profile', 'hero', 'other_pages', 'seo', 'policies']);

  const websitePages = STORE_DESIGN_PAGES.filter((p) => p.pageGroup === 'website').map((p) => p.key);
  const otherPages = STORE_DESIGN_PAGES.filter((p) => p.pageGroup === 'other').map((p) => p.key);
  assert.deepEqual(websitePages, ['home', 'product', 'productCard', 'header', 'footer', 'mobileNav']);
  assert.deepEqual(otherPages, ['about', 'contact', 'trackOrder', 'checkout', 'orderSuccess']);

  // Single header offer bar (no duplicate top_offer_bar in home)
  const homeBlocks = resolvePageBlocks('home', INITIAL_WEBSITE_SETTINGS as any);
  assert.equal(
    homeBlocks.some((b) => b.type === 'top_offer_bar'),
    false,
    'Home page blocks must not duplicate top_offer_bar'
  );

  const builderSrc = readSrc('src/components/admin/StoreDesignBuilder.tsx');
  assert.ok(builderSrc.includes('প্রোডাক্ট লোডিং স্টাইল'), 'StoreDesignBuilder must use Bangla label প্রোডাক্ট লোডিং স্টাইল');
  assert.ok(builderSrc.includes('দেখাচ্ছে') && builderSrc.includes('লুকানো'), 'Eye toggles must show explicit দেখাচ্ছে / লুকানো state');

  const editorsSrc = readSrc('src/components/admin/StoreDesignBlockEditors.tsx');
  assert.ok(editorsSrc.includes('এখান থেকে আসছে: দোকানের তথ্য'), 'Block editors must show single-source Store Profile link card');
  assert.ok(editorsSrc.includes('showTrackOrderBtn'), 'header_icons editor must expose Track Order sub-toggle');
  assert.ok(editorsSrc.includes('showWishlistIcon'), 'header_icons editor must expose Wishlist sub-toggle');
  assert.ok(editorsSrc.includes('showCartIcon'), 'header_icons editor must expose Cart sub-toggle');
  assert.ok(editorsSrc.includes('showAccountIcon'), 'header_icons editor must expose Account sub-toggle');

  const headerSrc = readSrc('src/components/Header.tsx');
  assert.ok(headerSrc.includes('showTrackOrderBtn') && headerSrc.includes('searchPlaceholder'));

  const seoAdminSrc = readSrc('src/components/admin/AdminSEOSettings.tsx');
  assert.ok(seoAdminSrc.includes('গুগলে যেভাবে দেখাবে'));
  assert.ok(seoAdminSrc.includes('ফেসবুকে শেয়ার করলে যেভাবে দেখাবে'));
  assert.ok(seoAdminSrc.includes('seo-completeness-checklist'));
  assert.equal(seoAdminSrc.includes('seo-completeness-ring'), false, 'Old percent donut ring must be removed');
  assert.ok(seoAdminSrc.includes('resolveOriginalImageMedia'), 'AdminSEOSettings must resolve media:// share images');

  const policiesSrc = readSrc('src/components/admin/AdminPoliciesSettings.tsx');
  assert.ok(policiesSrc.includes('প্রকাশ ও সংরক্ষণ করুন'));
  console.log('✓ 3. Settings 4+1 Bangla organization, single-source profile & plain-Bangla SEO/Policies verified');
}

console.log('ALL HERO DOTS & SETTINGS ORGANIZE CHECKS PASSED!');
