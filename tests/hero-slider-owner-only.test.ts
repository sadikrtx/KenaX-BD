import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HeroBanner, HeroSlideFrame } from '../src/components/HeroBanner';
import {
  hasValidOwnerHeroImage,
  sanitizeHeroBannersWithStoreProducts,
  sanitizeOwnerHeroBanners,
} from '../src/utils/catalogueSanitizer';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings';
import type { HeroBannerItem, Product } from '../src/types';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'prod-1',
    name: 'প্রিমিয়াম কটন পাঞ্জাবি',
    category: 'Fashion',
    price: 1650,
    image: 'https://cdn.kenaxbd.example/products/panjabi-1.jpg',
    images: ['https://cdn.kenaxbd.example/products/panjabi-1.jpg'],
    status: 'published',
    stock: 25,
  } as Product,
  {
    id: 'prod-2',
    name: 'সিল্ক থ্রি পিস',
    category: 'Women',
    price: 2400,
    image: 'https://cdn.kenaxbd.example/products/threepiece-2.jpg',
    images: ['https://cdn.kenaxbd.example/products/threepiece-2.jpg'],
    status: 'published',
    stock: 14,
  } as Product,
];

test('1. Adding products NEVER injects product images into empty hero slider', () => {
  const html = renderToStaticMarkup(
    React.createElement(HeroBanner, {
      heroBanners: [],
      products: SAMPLE_PRODUCTS,
      onSelectCategory: () => {},
    })
  );

  assert.ok(
    html.includes('data-testid="branded-empty-hero"'),
    'Empty heroBanners must render clean branded empty hero'
  );
  assert.ok(
    !html.includes('panjabi-1.jpg') && !html.includes('threepiece-2.jpg'),
    'Product images must NEVER appear in the hero slider'
  );
});

test('2. Legacy blank-image slides do NOT pull product images; storefront renders branded empty hero', () => {
  const legacyBlankSlides: HeroBannerItem[] = [
    {
      id: 'slide-1',
      title: 'Smart Shopping',
      image: '',
      mobileImage: '',
      enabled: true,
    },
  ];

  const sanitized = sanitizeHeroBannersWithStoreProducts(legacyBlankSlides, SAMPLE_PRODUCTS);
  assert.equal(sanitized[0].image, '', 'Legacy sanitizer must NEVER substitute product images');
  assert.equal(hasValidOwnerHeroImage(sanitized[0]), false);

  const html = renderToStaticMarkup(
    React.createElement(HeroBanner, {
      heroBanners: legacyBlankSlides,
      products: SAMPLE_PRODUCTS,
      onSelectCategory: () => {},
    })
  );
  assert.ok(html.includes('data-testid="branded-empty-hero"'));
  assert.ok(!html.includes('panjabi-1.jpg'));
  assert.ok(!html.includes('Smart Shopping'));
});

test('3. Owner-configured hero slides render with exact owner image, optional title/link, arrows, and dots; unaffected by products', () => {
  const ownerSlides: HeroBannerItem[] = [
    {
      id: 'owner-slide-1',
      enabled: true,
      order: 1,
      slideType: 'text_over_image',
      title: 'ঈদ কালেকশন ২০২৬',
      subtitle: 'সারা দেশে দ্রুত ক্যাশ অন ডেলিভারি',
      buttonText: 'এখনই দেখুন',
      buttonLink: 'shop',
      image: 'https://cdn.kenaxbd.example/hero/owner-eid-banner.jpg',
      focalPoint: { x: 60, y: 40 },
    },
    {
      id: 'owner-slide-2',
      enabled: true,
      order: 2,
      slideType: 'image_only',
      title: '',
      image: 'https://cdn.kenaxbd.example/hero/owner-summer-banner.jpg',
      focalPoint: { x: 50, y: 50 },
    },
    {
      id: 'owner-slide-disabled',
      enabled: false,
      order: 3,
      title: 'বন্ধ স্লাইড',
      image: 'https://cdn.kenaxbd.example/hero/disabled-banner.jpg',
    },
  ];

  const html = renderToStaticMarkup(
    React.createElement(HeroBanner, {
      heroBanners: ownerSlides,
      products: SAMPLE_PRODUCTS,
      onSelectCategory: () => {},
    })
  );

  assert.ok(html.includes('owner-eid-banner.jpg'), 'First owner slide image must render');
  assert.ok(html.includes('ঈদ কালেকশন ২০২৬'), 'Owner Bangla title must render');
  assert.ok(html.includes('object-cover'), 'Hero image must use object-cover');
  assert.ok(html.includes('object-position:60% 40%'), 'Safe focal point must be applied');
  assert.ok(html.includes('aria-label="আগের স্লাইড"'), 'Prev arrow must render for multi-slide');
  assert.ok(html.includes('aria-label="পরের স্লাইড"'), 'Next arrow must render for multi-slide');
  assert.ok(html.includes('role="tablist"'), 'Pagination dots must render for multi-slide');
  assert.ok(!html.includes('disabled-banner.jpg'), 'Disabled slide must not render');
  assert.ok(!html.includes('panjabi-1.jpg'), 'Product image must NEVER enter hero slider');
});

test('4. sanitizeSiteSettings & INITIAL_WEBSITE_SETTINGS preserve empty heroBanners and owner slides unchanged', () => {
  assert.deepEqual(
    INITIAL_WEBSITE_SETTINGS.heroBanners,
    [],
    'INITIAL_WEBSITE_SETTINGS must default heroBanners to [] (no seeded stock slides)'
  );

  const emptySanitized = sanitizeSiteSettings({ heroBanners: [] });
  assert.deepEqual(
    emptySanitized.heroBanners,
    [],
    'sanitizeSiteSettings must keep empty heroBanners as []'
  );

  const missingSanitized = sanitizeSiteSettings({});
  assert.deepEqual(
    missingSanitized.heroBanners,
    [],
    'sanitizeSiteSettings must default missing heroBanners to []'
  );

  const ownerSlides: HeroBannerItem[] = [
    {
      id: 'prod-env-1',
      title: 'প্রোডাকশন ব্যানার ১',
      image: 'https://firebasestorage.googleapis.com/v0/b/kenaxbd/o/hero1.jpg',
      enabled: true,
      order: 1,
    },
    {
      id: 'prod-env-2',
      title: 'প্রোডাকশন ব্যানার ২',
      image: 'https://firebasestorage.googleapis.com/v0/b/kenaxbd/o/hero2.jpg',
      enabled: true,
      order: 2,
    },
  ];
  const preserved = sanitizeSiteSettings({ heroBanners: ownerSlides });
  assert.equal(preserved.heroBanners?.length, 2);
  assert.equal(preserved.heroBanners?.[0].id, 'prod-env-1');
  assert.equal(preserved.heroBanners?.[1].id, 'prod-env-2');
  assert.equal(
    preserved.heroBanners?.[0].image,
    'https://firebasestorage.googleapis.com/v0/b/kenaxbd/o/hero1.jpg'
  );
});

test('5. sanitizeOwnerHeroBanners strips disallowed Unsplash URLs without injecting products & HeroSlideFrame omits scrim when text is empty', () => {
  const cleaned = sanitizeOwnerHeroBanners([
    {
      id: 's1',
      image: 'https://images.unsplash.com/photo-1550009158-9ebf69173e03?w=1200',
      enabled: true,
    },
  ]);
  assert.equal(cleaned[0].image, '');

  const imageNoTextHtml = renderToStaticMarkup(
    React.createElement(HeroSlideFrame, {
      slide: {
        id: 'clean-img-only',
        slideType: 'text_over_image',
        title: '',
        subtitle: '',
        badge: '',
        buttonText: '',
        buttonLink: '',
        image: 'https://cdn.kenaxbd.example/hero/clean-banner.jpg',
        focalPoint: { x: 50, y: 50 },
      },
      previewMode: 'desktop',
    })
  );
  assert.ok(imageNoTextHtml.includes('clean-banner.jpg'));
  assert.ok(
    !imageNoTextHtml.includes('rgba(17, 24, 39'),
    'Dark overlay scrim should not darken an owner banner when all text fields are empty'
  );
});
