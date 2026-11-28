import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_HERO_BANNERS, HeroBannerItem, NavItem } from '../src/types';
import { DEFAULT_NAV_ITEMS, getEffectiveNavItems } from '../src/data/defaultNavItems';
import {
  checkHeroTextContrastWarning,
  compressAndMeasureImageDataUrl,
  computeNavDistinctCounts,
  describeDestination,
  detectLabelDestinationMismatch,
  filterActiveHeroSlides,
  getHeroSlideLifecycleStatus,
  getNavItemBadgeDisplay,
  HERO_READY_TEMPLATES,
  inferHeroSlideType,
  resolveMobileTextPosition,
} from '../src/utils/heroAndNavHelpers';
import { HeroSlideFrame } from '../src/components/HeroBanner';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function runTests() {
  console.log('=== Prompt A (v5): Hero Slides + Header Navigation Rebuild Verification ===');

  // 1. Data Safety: Existing stored defaults untouched
  assert(DEFAULT_HERO_BANNERS.length === 2, 'DEFAULT_HERO_BANNERS must preserve both stored slides');
  assert(
    DEFAULT_HERO_BANNERS[0].title === 'Smart Shopping' &&
      DEFAULT_HERO_BANNERS[1].title === 'Everyday Fashion & Home',
    'Stored slide titles must not be deleted or overwritten'
  );
  assert(
    DEFAULT_NAV_ITEMS.length === 7 && DEFAULT_NAV_ITEMS[0].label === 'Home',
    'Stored navigation items must migrate untouched'
  );
  console.log('✓ 1. Data Safety: Stored Hero Slides & Navigation Items migrated untouched');

  // 2. FRAME Check: Sidebar "সেটিংস" moved out of SYSTEM & "স্টোর ডিজাইন" shell in AdminSettings
  const sidebarSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminSidebar.tsx'),
    'utf8'
  );
  assert(
    sidebarSrc.includes("id: 'settings'") && sidebarSrc.includes("label: 'সেটিংস'"),
    'AdminSidebar must rename settings entry to সেটিংস'
  );
  assert(
    sidebarSrc.includes('topLevelSettingsItem') &&
      !sidebarSrc.includes("label: 'Store Settings'"),
    'AdminSidebar must move সেটিংস out of SYSTEM to its own top-level position below SYSTEM'
  );

  const settingsSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminSettings.tsx'),
    'utf8'
  );
  assert(
    settingsSrc.includes('স্টোর ডিজাইন') &&
      settingsSrc.includes('হিরো স্লাইড') &&
      settingsSrc.includes('হেডার মেনু ও প্রাধান্য'),
    'AdminSettings must contain স্টোর ডিজাইন section shell holding হিরো স্লাইড and হেডার মেনু ও প্রাধান্য'
  );
  console.log('✓ 2. FRAME Check: "সেটিংস" top-level below SYSTEM + "স্টোর ডিজাইন" section shell verified');

  // 3. Adding a text-over-image slide & an image-only slide, rendering both on Desktop & 360px Mobile
  const textOverImageSlide: HeroBannerItem = {
    id: 'test-slide-text',
    enabled: true,
    slideType: 'text_over_image',
    badge: 'ঈদ স্পেশাল',
    title: 'নতুন ঈদ কালেকশন ২০২৬',
    subtitle: 'সারা দেশে ক্যাশ অন ডেলিভারিতে অর্ডার করুন।',
    buttonText: 'কালেকশন দেখুন',
    buttonLink: 'category:Fashion',
    buttonStyle: 'filled',
    textColorMode: 'light',
    overlayOpacity: 55,
    textPosition: 'center-left',
    contentAlignment: 'left',
    focalPoint: { x: 72, y: 34 },
    durationSeconds: 5,
    image: 'https://images.unsplash.com/photo-1441984904996-e0b6ba687e04?w=1600',
  };

  const imageOnlySlide: HeroBannerItem = {
    id: 'test-slide-img-only',
    enabled: true,
    slideType: 'image_only',
    badge: 'Should Not Render',
    title: 'Should Not Render Headline',
    subtitle: 'Should Not Render Subtitle',
    buttonText: 'Should Not Render Button',
    buttonLink: 'shop',
    focalPoint: { x: 64, y: 42 },
    image: 'https://images.unsplash.com/photo-1441984904996-e0b6ba687e04?w=1600',
  };

  const desktopTextHtml = renderToStaticMarkup(
    React.createElement(HeroSlideFrame, { slide: textOverImageSlide, previewMode: 'desktop' })
  );
  const mobileTextHtml = renderToStaticMarkup(
    React.createElement(HeroSlideFrame, { slide: textOverImageSlide, previewMode: 'mobile' })
  );
  assert(
    desktopTextHtml.includes('নতুন ঈদ কালেকশন ২০২৬') &&
      desktopTextHtml.includes('কালেকশন দেখুন') &&
      mobileTextHtml.includes('নতুন ঈদ কালেকশন ২০২৬'),
    'Text-over-image slide must render headline and CTA on both desktop and mobile'
  );

  const imageOnlyDesktopHtml = renderToStaticMarkup(
    React.createElement(HeroSlideFrame, { slide: imageOnlySlide, previewMode: 'desktop' })
  );
  const imageOnlyMobileHtml = renderToStaticMarkup(
    React.createElement(HeroSlideFrame, { slide: imageOnlySlide, previewMode: 'mobile' })
  );
  assert(
    !imageOnlyDesktopHtml.includes('Should Not Render Headline') &&
      !imageOnlyDesktopHtml.includes('Should Not Render Button') &&
      !imageOnlyMobileHtml.includes('Should Not Render Headline') &&
      inferHeroSlideType(imageOnlySlide) === 'image_only',
    'Image-only (শুধু ছবি) slide must collapse and omit all text/overlay/buttons on desktop and mobile'
  );
  console.log('✓ 3. Text-over-image & Image-only slides verified on Desktop + 360px Mobile');

  // 4. Focal point & Addendum T3 Mobile 360px Sanity fallback
  assert(
    mobileTextHtml.includes('object-position:72% 34%') &&
      imageOnlyMobileHtml.includes('object-position:64% 42%'),
    'Focal point coordinates must be applied to object-position in mobile crop'
  );
  const collisionCheck = resolveMobileTextPosition('center-left', { x: 20, y: 48 });
  assert(
    collisionCheck.didFallbackToBottomCenter && collisionCheck.position === 'bottom-center',
    'T3: Desktop position colliding with focal point must automatically fall back to bottom-center (নিচ-মাঝ) on mobile'
  );
  const topCornerCheck = resolveMobileTextPosition('top-right', { x: 50, y: 50 });
  assert(
    topCornerCheck.didFallbackToBottomCenter && topCornerCheck.position === 'bottom-center',
    'T3: Top-corner desktop position must fall back to bottom-center on 360px mobile'
  );
  console.log('✓ 4. Focal point mobile cropping & T3 360px mobile bottom-center fallback verified');

  // 5. Scheduled slide before start & Expired slide after end
  const nowMs = new Date('2026-11-24T12:00:00Z').getTime();
  const scheduledSlide: HeroBannerItem = {
    ...textOverImageSlide,
    id: 'slide-scheduled',
    startDate: '2026-11-25T00:00:00Z',
  };
  const expiredSlide: HeroBannerItem = {
    ...textOverImageSlide,
    id: 'slide-expired',
    endDate: '2026-11-23T00:00:00Z',
  };
  const disabledSlide: HeroBannerItem = {
    ...textOverImageSlide,
    id: 'slide-disabled',
    enabled: false,
  };

  assert(
    getHeroSlideLifecycleStatus(scheduledSlide, nowMs).labelBn === 'নির্ধারিত',
    'Future startDate must report নির্ধারিত'
  );
  assert(
    getHeroSlideLifecycleStatus(expiredSlide, nowMs).labelBn === 'মেয়াদ শেষ',
    'Past endDate must report মেয়াদ শেষ'
  );
  assert(
    getHeroSlideLifecycleStatus(disabledSlide, nowMs).labelBn === 'বন্ধ',
    'Disabled slide must report বন্ধ'
  );

  const activeForStorefront = filterActiveHeroSlides(
    [textOverImageSlide, scheduledSlide, expiredSlide, disabledSlide],
    nowMs
  );
  assert(
    activeForStorefront.length === 1 && activeForStorefront[0].id === 'test-slide-text',
    'Only active (চলছে) slides may reach the storefront; scheduled, expired, and disabled slides are filtered out'
  );
  console.log('✓ 5. Scheduled (নির্ধারিত), Expired (মেয়াদ শেষ), and Disabled (বন্ধ) lifecycle filtering verified');

  // 6. Image upload compression test (concrete before/after KB)
  const heavySvg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="3200" height="1400">` +
    `<!-- ${'PADDING_METADATA_BLOCK_'.repeat(6500)} -->` +
    `<rect width="3200" height="1400" fill="#0E6B5C"/>` +
    `</svg>`;
  const heavyDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(heavySvg)}`;
  const rawBytes = Buffer.byteLength(heavySvg, 'utf8');
  const compressionResult = await compressAndMeasureImageDataUrl(heavyDataUrl, rawBytes, {
    slot: 'desktop',
    maxWidth: 1600,
    quality: 0.82,
  });
  assert(
    compressionResult.width === 1600 &&
      compressionResult.height === 700 &&
      compressionResult.afterKb < compressionResult.beforeKb,
    `Image compression must resize 3200x1400 -> 1600x700 and reduce KB (${compressionResult.beforeKb} KB -> ${compressionResult.afterKb} KB)`
  );
  console.log(
    `✓ 6. Image Upload Compression verified: 3200×1400 resized to ${compressionResult.width}×${compressionResult.height}, ${compressionResult.beforeKb} KB → ${compressionResult.afterKb} KB`
  );

  // 7. U5 Ready Templates & T1 Contrast Warning
  assert(HERO_READY_TEMPLATES.length === 4, 'U5 must provide 4 ready templates');
  for (const tpl of HERO_READY_TEMPLATES) {
    const created = tpl.createSlide(3);
    assert(created.enabled === false, `Template ${tpl.nameBn} must start inactive (enabled: false)`);
  }
  const lowContrastWarning = checkHeroTextContrastWarning(
    { ...textOverImageSlide, overlayOpacity: 10, textColorMode: 'light' },
    185
  );
  assert(Boolean(lowContrastWarning), 'T1 must warn when white text has <25% overlay on bright image');
  console.log('✓ 7. U5 4 Ready Templates (start inactive) & T1 Contrast Warning verified');

  // 8. Deleted "Synced" badge & deleted charts check
  const heroAdminSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminHeroSlidesManager.tsx'),
    'utf8'
  );
  const navAdminSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminNavItemsManager.tsx'),
    'utf8'
  );
  assert(
    !heroAdminSrc.includes('>Synced<') && !heroAdminSrc.includes('Media Format Mix'),
    'Old unexplained "Synced" badge and "Media Format Mix" donut chart must be deleted from AdminHeroSlidesManager'
  );
  assert(
    !navAdminSrc.includes('Total 20'),
    'Old double-counting chart must be deleted from AdminNavItemsManager'
  );
  console.log('✓ 8. Old "Synced" badge, "Media Format Mix" chart, and double-counted Nav chart deleted');

  // 9. Header Navigation Reorder + "হট" Badge Parity (Desktop Header & Mobile Drawer) + Honest Counts + >7 Warning
  const reorderedNav: NavItem[] = [
    {
      id: 'nav-flash',
      label: 'ফ্ল্যাশ সেল',
      targetView: 'tag:Flash Sale',
      priority: 1,
      isHot: true,
      badgeType: 'hot',
      badgeText: 'হট',
      enabled: true,
    },
    ...DEFAULT_NAV_ITEMS.map((it, idx) => ({
      ...it,
      priority: idx + 2,
      enabled: true, // 1 + 7 = 8 visible items (>7 warning threshold)
    })),
    {
      id: 'nav-hidden-1',
      label: 'লুকানো মেনু ১',
      targetView: 'custom:track',
      priority: 9,
      enabled: false,
    },
    {
      id: 'nav-hidden-2',
      label: 'লুকানো মেনু ২',
      targetView: 'custom:about',
      priority: 10,
      enabled: false,
    },
  ];

  const distinctCounts = computeNavDistinctCounts(reorderedNav);
  assert(
    distinctCounts.total === 10 &&
      distinctCounts.visible === 8 &&
      distinctCounts.hidden === 2 &&
      distinctCounts.hotPriority <= distinctCounts.visible,
    'Distinct nav counts must count each item once with hotPriority as a subset of visible'
  );
  assert(
    distinctCounts.visible > 7 &&
      navAdminSrc.includes('ডেস্কটপে ৭টার বেশি মেনু ভিড় দেখাতে পারে'),
    '>7 visible items must trigger the gentle crowding warning'
  );

  const effectiveForHeader = getEffectiveNavItems(reorderedNav).filter(
    (item) => item.enabled !== false
  );
  assert(
    effectiveForHeader[0].id === 'nav-flash' &&
      getNavItemBadgeDisplay(effectiveForHeader[0]).type === 'hot' &&
      getNavItemBadgeDisplay(effectiveForHeader[0]).textBn === 'হট',
    'Reordered #1 item with "হট" badge must appear first with its exact badge in both Desktop Header and Mobile Drawer'
  );

  // 10. Label / Destination Mismatch Detection
  const mismatchMsg = detectLabelDestinationMismatch('Hot Deals', 'shop', [], []);
  assert(
    Boolean(mismatchMsg),
    'detectLabelDestinationMismatch must flag when "Hot Deals" points to generic "shop" (All Products)'
  );
  const validDesc = describeDestination('tag:Flash Sale', [], []);
  assert(
    validDesc.kind === 'tag' && validDesc.displayLabelBn.includes('ফ্ল্যাশ সেল'),
    'describeDestination must resolve tag collection names in Bangla'
  );
  console.log('✓ 9 & 10. Nav reorder + Desktop/Mobile Drawer parity + Honest counts + >7 warning + Mismatch detector verified');

  console.log('ALL PROMPT A (v5) TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
