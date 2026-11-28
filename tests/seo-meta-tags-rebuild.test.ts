import assert from 'node:assert/strict';
import { DEFAULT_SEO_SETTINGS } from '../src/data/initialSettings.ts';
import {
  computeSEOCompleteness,
  evaluateAllKeywords,
  parseKeywordsList,
  formatRobotsDirective,
  applySEOMetaTags,
  applyCategorySEOMetaTags,
  applyProductOpenGraphMeta,
  restoreStoreOpenGraphMeta,
} from '../src/utils/seo.ts';
import type { Product } from '../src/types/index.ts';

// Minimal DOM mock for testing storefront <head> tag injection in Node
class MockElement {
  tagName: string;
  attributes: Map<string, string> = new Map();
  id = '';
  type = '';
  textContent = '';
  removed = false;

  constructor(tagName: string) {
    this.tagName = tagName.toLowerCase();
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
    if (name === 'id') this.id = value;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  remove() {
    this.removed = true;
    mockHeadChildren = mockHeadChildren.filter((el) => el !== this);
  }
}

let mockHeadChildren: MockElement[] = [];

const mockDocument = {
  title: '',
  head: {
    appendChild(el: MockElement) {
      if (!mockHeadChildren.includes(el)) {
        mockHeadChildren.push(el);
      }
      return el;
    },
  },
  createElement(tag: string) {
    return new MockElement(tag);
  },
  getElementById(id: string) {
    return mockHeadChildren.find((el) => el.id === id) || null;
  },
  querySelector(selector: string) {
    // Support meta[name="..."], meta[property="..."], link[rel="canonical"]
    const metaMatch = selector.match(/^meta\[(name|property)="([^"]+)"\]$/);
    if (metaMatch) {
      const [, attr, val] = metaMatch;
      return (
        mockHeadChildren.find(
          (el) => el.tagName === 'meta' && el.getAttribute(attr) === val
        ) || null
      );
    }
    if (selector === 'link[rel="canonical"]') {
      return (
        mockHeadChildren.find(
          (el) => el.tagName === 'link' && el.getAttribute('rel') === 'canonical'
        ) || null
      );
    }
    return null;
  },
};

(globalThis as unknown as { document: typeof mockDocument }).document = mockDocument;

function getMetaContent(attr: 'name' | 'property', key: string): string | null {
  const el = mockDocument.querySelector(`meta[${attr}="${key}"]`);
  return el ? el.getAttribute('content') : null;
}

function getCanonicalHref(): string | null {
  const el = mockDocument.querySelector('link[rel="canonical"]');
  return el ? el.getAttribute('href') : null;
}

console.log('--- Running KenaX BD SEO & Meta Tags Rebuild Verification ---');

// 1. Verify §3 Authorized Value Fixes
assert.equal(
  DEFAULT_SEO_SETTINGS.canonicalUrl,
  'https://gen-lang-client-0077501500.web.app/',
  'Canonical URL must match authorized web.app origin'
);
assert.equal(
  DEFAULT_SEO_SETTINGS.metaTitle,
  'KenaX BD - Fashion & Lifestyle Shopping in Bangladesh',
  'Meta Title must match authorized 53-char title'
);
assert.ok(
  DEFAULT_SEO_SETTINGS.metaTitle.length <= 60,
  `Meta Title length (${DEFAULT_SEO_SETTINGS.metaTitle.length}) must be <= 60`
);
assert.ok(
  DEFAULT_SEO_SETTINGS.metaDescription.length <= 160,
  `Meta Description length (${DEFAULT_SEO_SETTINGS.metaDescription.length}) must be <= 160`
);
assert.ok(
  !/gadget|dropshipping|shopx/i.test(DEFAULT_SEO_SETTINGS.metaDescription),
  'Meta Description must not contain gadget/dropshipping/shopx wording'
);

const kwList = parseKeywordsList(DEFAULT_SEO_SETTINGS.metaKeywords).map((k) => k.toLowerCase());
for (const forbidden of ['shopx', 'shopx bd', 'gadgets bangladesh', 'dropshipping platform']) {
  assert.ok(!kwList.includes(forbidden), `Forbidden keyword "${forbidden}" must be removed`);
}
assert.equal(
  DEFAULT_SEO_SETTINGS.ogImage,
  'https://gen-lang-client-0077501500.web.app/logo.png',
  'OG Image must use store own asset /logo.png'
);
assert.ok(
  !DEFAULT_SEO_SETTINGS.ogImage.includes('images.unsplash.com'),
  'OG Image must never be an Unsplash stock URL'
);
assert.ok(
  typeof DEFAULT_SEO_SETTINGS.googleSiteVerification === 'string' &&
    DEFAULT_SEO_SETTINGS.googleSiteVerification.trim().length > 0,
  'Google site verification tag must remain set and non-empty'
);

console.log('✓ §3 Authorized Value Fixes verified');

// 2. Verify §1 Completeness Donut calculation
const completeness = computeSEOCompleteness(DEFAULT_SEO_SETTINGS);
assert.equal(
  completeness.completed,
  10,
  `Expected 10/10 completeness on DEFAULT_SEO_SETTINGS, got ${completeness.completed}/${completeness.total}`
);
assert.equal(completeness.total, 10);

const overLimitCompleteness = computeSEOCompleteness({
  ...DEFAULT_SEO_SETTINGS,
  metaTitle: 'A'.repeat(65),
  ogImage: 'https://images.unsplash.com/photo-123',
});
assert.equal(
  overLimitCompleteness.completed,
  8,
  'Over-limit title and Unsplash OG image must reduce completeness score to 8/10'
);

console.log(`✓ §1 Completeness Donut verified: ${completeness.completed}/${completeness.total}`);

// 3. Verify §2 Honest Per-Field Keyword Check
const kwChecks = evaluateAllKeywords(
  DEFAULT_SEO_SETTINGS.metaKeywords,
  DEFAULT_SEO_SETTINGS.metaTitle,
  DEFAULT_SEO_SETTINGS.metaDescription
);
assert.equal(kwChecks.length, 7);
const kenaxCheck = kwChecks.find((c) => c.keyword === 'KenaX BD');
assert.ok(kenaxCheck, 'KenaX BD chip must exist');
assert.equal(kenaxCheck.inTitle, true, 'KenaX BD is in metaTitle');
assert.equal(kenaxCheck.inDescription, true, 'KenaX BD is in metaDescription');
assert.equal(kenaxCheck.inKeywords, true);

const banglaCheck = kwChecks.find((c) => c.keyword === 'কেনা এক্স বিডি');
assert.ok(banglaCheck);
assert.equal(banglaCheck.inTitle, false, 'কেনা এক্স বিডি is not in English metaTitle');
assert.equal(banglaCheck.inDescription, false, 'কেনা এক্স বিডি is not in English metaDescription');
assert.equal(banglaCheck.inKeywords, true);

console.log('✓ §2 Honest Per-Field Keyword Checks verified');

// 4. Verify §4 Storefront Rendering — Home, Category, and Product (with & without SEO box)

// 4a. Home Page
applySEOMetaTags(DEFAULT_SEO_SETTINGS);
assert.equal(mockDocument.title, DEFAULT_SEO_SETTINGS.metaTitle);
assert.equal(getMetaContent('name', 'description'), DEFAULT_SEO_SETTINGS.metaDescription);
assert.equal(getMetaContent('name', 'keywords'), DEFAULT_SEO_SETTINGS.metaKeywords);
assert.equal(getMetaContent('name', 'robots'), 'index, follow');
assert.equal(getCanonicalHref(), 'https://gen-lang-client-0077501500.web.app/');
assert.equal(getMetaContent('property', 'og:title'), DEFAULT_SEO_SETTINGS.ogTitle);
assert.equal(getMetaContent('property', 'og:description'), DEFAULT_SEO_SETTINGS.ogDescription);
assert.equal(getMetaContent('property', 'og:image'), DEFAULT_SEO_SETTINGS.ogImage);
assert.equal(getMetaContent('property', 'og:type'), 'website');
assert.equal(getMetaContent('property', 'og:url'), 'https://gen-lang-client-0077501500.web.app/');
assert.equal(getMetaContent('property', 'og:site_name'), 'KenaX BD');
assert.equal(getMetaContent('property', 'og:locale'), 'bn_BD');
assert.equal(getMetaContent('property', 'og:image:alt'), 'KenaX BD Logo');
assert.equal(getMetaContent('name', 'twitter:card'), 'summary_large_image');
assert.equal(
  getMetaContent('name', 'twitter:title'),
  DEFAULT_SEO_SETTINGS.ogTitle,
  'Empty twitter:title must fall back to og:title'
);
assert.equal(
  getMetaContent('name', 'twitter:description'),
  DEFAULT_SEO_SETTINGS.ogDescription,
  'Empty twitter:description must fall back to og:description'
);
assert.equal(
  getMetaContent('name', 'twitter:image'),
  DEFAULT_SEO_SETTINGS.ogImage,
  'Empty twitter:image must fall back to og:image'
);

// 4b. Category Page
applyCategorySEOMetaTags("Men's Fashion", DEFAULT_SEO_SETTINGS, 'Panjabi');
assert.equal(mockDocument.title, "Panjabi - Men's Fashion | KenaX BD");
assert.equal(
  getMetaContent('name', 'description'),
  "Shop Panjabi - Men's Fashion collection in Bangladesh with fast Cash on Delivery across all 64 districts from KenaX BD."
);
assert.equal(
  getCanonicalHref(),
  "https://gen-lang-client-0077501500.web.app/?cat=Men's%20Fashion&sub=Panjabi"
);
assert.equal(getMetaContent('property', 'og:title'), "Panjabi - Men's Fashion | KenaX BD");

// 4c. Product Page — WITH custom product SEO box (product.seoTitle / product.seoDescription)
const productWithCustomSeo: Product = {
  id: 'prod-panjabi-101',
  name: 'Premium Cotton Embroidered Panjabi',
  category: "Men's Fashion",
  brand: 'KenaX',
  price: 1450,
  originalPrice: 1850,
  stock: 25,
  sku: 'KNX-PJ-101',
  images: ['https://gen-lang-client-0077501500.web.app/logo.png'],
  description: 'Regular product description text.',
  productType: 'own_stock',
  rating: 4.9,
  reviewsCount: 18,
  seoTitle: 'Exclusive Eid Cotton Panjabi - Best Price in BD | KenaX BD',
  seoDescription: 'Order Exclusive Eid Cotton Panjabi online with fast Cash on Delivery in Dhaka and all 64 districts.',
};

applyProductOpenGraphMeta(productWithCustomSeo, undefined, undefined, DEFAULT_SEO_SETTINGS);
assert.equal(
  mockDocument.title,
  'Exclusive Eid Cotton Panjabi - Best Price in BD | KenaX BD',
  'Product page must prefer product.seoTitle when set'
);
assert.equal(
  getMetaContent('name', 'description'),
  'Order Exclusive Eid Cotton Panjabi online with fast Cash on Delivery in Dhaka and all 64 districts.',
  'Product page must prefer product.seoDescription when set'
);
assert.equal(getMetaContent('property', 'og:type'), 'product');
assert.equal(
  getCanonicalHref(),
  'https://gen-lang-client-0077501500.web.app/?product=prod-panjabi-101'
);

// 4d. Product Page — WITHOUT custom SEO box (auto-generated from name + description)
const productWithoutCustomSeo: Product = {
  ...productWithCustomSeo,
  id: 'prod-kurti-202',
  name: 'Designer Linen Kurti',
  description: '<p>Soft breathable linen kurti for everyday comfort and style.</p>',
  seoTitle: '',
  seoDescription: '',
};

applyProductOpenGraphMeta(productWithoutCustomSeo, undefined, undefined, DEFAULT_SEO_SETTINGS);
assert.equal(
  mockDocument.title,
  'Designer Linen Kurti | KenaX BD',
  'Product without seoTitle must auto-generate from name | siteName'
);
assert.equal(
  getMetaContent('name', 'description'),
  'KenaX - Soft breathable linen kurti for everyday comfort and style.',
  'Product without seoDescription must auto-generate from stripped description'
);

// 4e. Restore Home SEO when navigating back
restoreStoreOpenGraphMeta(DEFAULT_SEO_SETTINGS);
assert.equal(mockDocument.title, DEFAULT_SEO_SETTINGS.metaTitle);
assert.equal(formatRobotsDirective(true, true), 'index, follow');
assert.equal(formatRobotsDirective(false, true), 'noindex, follow');

console.log('✓ §4 Storefront Rendering (Home, Category, Product custom + auto-fallback) verified');
console.log('ALL SEO & META TAGS REBUILD TESTS PASSED!');
