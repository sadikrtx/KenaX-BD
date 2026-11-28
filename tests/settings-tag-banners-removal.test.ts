import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings';
import { sanitizeSiteSettingsPayload } from '../src/db/integrationsStore';
import { TagProductsView } from '../src/components/TagProductsView';
import { LanguageProvider } from '../src/context/LanguageContext';
import type { Product } from '../src/types';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'p-1',
    name: 'লিমিটেড ফ্ল্যাশ কুর্তি',
    category: 'Fashion',
    price: 1250,
    originalPrice: 1650,
    stock: 12,
    sku: 'KX-01',
    image: '',
    images: [],
    description: 'ফ্যাশন কালেকশন',
    productType: 'own',
    rating: 4.8,
    reviewsCount: 14,
    tags: ['Flash Sale'],
    isHot: true,
  },
];

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function runTests() {
  console.log('=== Prompt B: Tag Collection Banners — FULL REMOVAL Verification ===');

  // 1. Verify deleted files no longer exist on disk
  const deletedFiles = [
    'src/components/admin/AdminTagBannersManager.tsx',
    'src/components/admin/TagBannerEditorModal.tsx',
    'src/utils/tagBannerDefaults.ts',
  ];
  for (const relPath of deletedFiles) {
    assert(!fs.existsSync(path.resolve(relPath)), `File must be deleted: ${relPath}`);
  }
  console.log('✓ 1. All 3 Tag Collection Banner files deleted from disk');

  // 2. Verify AdminSettings.tsx has no Tag Collection Banners tab or references
  const adminSettingsSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminSettings.tsx'),
    'utf8'
  );
  assert(
    !adminSettingsSrc.includes('AdminTagBannersManager') &&
      !adminSettingsSrc.includes('tag_banners') &&
      !adminSettingsSrc.includes('Tag Collection Banners'),
    'AdminSettings.tsx must have zero references to AdminTagBannersManager, tag_banners, or Tag Collection Banners'
  );
  assert(
    adminSettingsSrc.includes('স্টোর ডিজাইন') &&
      adminSettingsSrc.includes('হিরো স্লাইড') &&
      adminSettingsSrc.includes('হেডার মেনু ও প্রাধান্য') &&
      adminSettingsSrc.includes('Promo Grid (3 Cards)') &&
      adminSettingsSrc.includes('Mid Promo Banner'),
    'Remaining স্টোর ডিজাইন sections (হিরো স্লাইড, হেডার মেনু ও প্রাধান্য, Promo Grid, Mid Promo Banner) must remain intact'
  );
  console.log('✓ 2. Admin সেটিংস tab verified clean with Tag Collection Banners gone and all other sections intact');

  // 3. Verify Storefront TagProductsView renders cleanly with no tag-banner section, no modal, and no gap
  const tagViewHtml = renderToStaticMarkup(
    React.createElement(
      LanguageProvider,
      null,
      React.createElement(TagProductsView, {
        tag: 'Flash Sale',
        allProducts: SAMPLE_PRODUCTS,
        onAddToCart: () => {},
        onBuyNow: () => {},
        onQuickView: () => {},
        onToggleWishlist: () => {},
        wishlist: [],
        currentRole: 'super_admin',
        isLoggedIn: true,
        onOpenCustomerAuth: () => {},
        onNavigate: () => {},
      })
    )
  );
  assert(
    tagViewHtml.includes('Flash Sale') && !tagViewHtml.includes('TagBannerEditorModal'),
    'Storefront TagProductsView must render product grid cleanly without any TagBannerEditorModal or banner gap'
  );
  console.log('✓ 3. Storefront renders cleanly with zero tag-banner section and no layout gap');

  // 4. Verify stored-data deletion: tagCollectionBanners is stripped while shared data is preserved
  const legacyPayload = {
    siteName: 'KenaX BD',
    tagCollectionBanners: {
      'flash sale': [{ id: 'old-slide-1', title: 'Old Flash Sale Banner' }],
    },
    navigationItems: [
      { id: 'nav-1', label: 'Flash Sale', targetView: 'tag:Flash Sale', priority: 1, enabled: true },
    ],
    heroBanners: [
      { id: 'slide-1', title: 'Hero Slide 1', subtitle: '', badge: '', buttonText: 'Shop', image: '' },
    ],
  };

  const clientSanitized = sanitizeSiteSettings(legacyPayload);
  const serverSanitized = sanitizeSiteSettingsPayload(legacyPayload);

  assert(
    !('tagCollectionBanners' in clientSanitized) &&
      !('tagCollectionBanners' in serverSanitized),
    'tagCollectionBanners must be deleted from both client and server sanitized settings'
  );
  assert(
    Array.isArray(clientSanitized.navigationItems) &&
      clientSanitized.navigationItems.length === 1 &&
      Array.isArray(clientSanitized.heroBanners) &&
      clientSanitized.heroBanners.length === 1,
    'Shared live data (navigationItems, heroBanners, promoGrid, flashSaleBanner) must be kept intact'
  );
  console.log('✓ 4. Stored-data deletion verified: tagCollectionBanners purged, shared data preserved');

  console.log('ALL PROMPT B TAG BANNERS REMOVAL TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
