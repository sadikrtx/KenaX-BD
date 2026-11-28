import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BANGLA_DIGITS,
  formatTakaBn,
  normalizeAsciiDigits,
  toBanglaDigits,
} from '../src/utils/formatters.ts';
import {
  INCOMPLETE_ORDER_RETENTION_DAYS,
  isIncompleteOrderExpired,
  resolveLandingPageRoute,
} from '../src/lib/landingPageRouteUtils.ts';
import { computeSingleLot } from '../src/utils/lotCostEngine.ts';
import { createSampleSingleLot } from '../src/components/admin/LotCostCalculator.tsx';
import {
  validateOrderStatusTransition,
} from '../src/utils/orderStatusMachine.ts';
import { buildCategoryTaxonomy } from '../src/utils/categoryTaxonomy.ts';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel: string) => fs.existsSync(path.join(ROOT, rel));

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

test('1. All 13 provably dead orphan files and empty middleware dir are removed', () => {
  const deleted = [
    'src/components/ProductDetailModal.tsx',
    'src/components/admin/AdminHeroSideBannerManager.tsx',
    'src/components/admin/ProductKeyHighlightsEditor.tsx',
    'src/utils/invoiceGenerator.ts',
    'src/components/common/PhoneInput.tsx',
    'src/components/admin/StoryRichTextEditor.tsx',
    'src/utils/safeFetchJson.ts',
    'src/components/TrustBadges.tsx',
    'src/utils/googleApiLoader.ts',
    'src/components/common/OrderTimeBadge.tsx',
    'src/types/next.d.ts',
    'src/middleware/auth.ts',
    'src/middleware',
    'src/db/users.ts',
  ];
  for (const rel of deleted) {
    assert.equal(exists(rel), false, `Expected dead file/dir to be removed: ${rel}`);
  }
});

test('2. Removed-feature leftovers & unused npm packages are gone', () => {
  const indexHtml = read('index.html');
  assert.equal(indexHtml.includes('telegram-web-app.js'), false, 'Dead Telegram WebApp script must be removed');
  assert.equal(indexHtml.includes('Plus+Jakarta+Sans'), false, 'Unused Plus Jakarta Sans Google Font must be removed');

  const css = read('src/index.css');
  assert.equal(css.includes('.reseller-portal-root'), false, 'Dead .reseller-portal-root CSS must be removed');
  assert.equal(css.includes('.dark-glow-card'), false, 'Dead .dark-glow-card CSS must be removed');

  const pkg = JSON.parse(read('package.json'));
  const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  for (const removedPkg of ['@prisma/client', 'prisma', '@vercel/analytics', '@vercel/speed-insights', 'autoprefixer', 'esbuild']) {
    assert.equal(removedPkg in allDeps, false, `Unused package must be removed: ${removedPkg}`);
  }
});

test('3. Canonical formatters.ts works accurately for Bangla digits, ASCII normalization, and Taka formatting', () => {
  assert.equal(BANGLA_DIGITS.length, 10);
  assert.equal(toBanglaDigits(2026), '২০২৬');
  assert.equal(toBanglaDigits('৳10.35'), '৳১০.৩৫');
  assert.equal(normalizeAsciiDigits('০১৭১২-৩৪৫৬৭৮'), '01712-345678');
  assert.equal(formatTakaBn(1250), '৳১,২৫০');
});

test('4. Home "/" freeze & jank root causes are fixed', () => {
  const imgOpt = read('src/utils/imageOptimizer.ts');
  assert.equal(imgOpt.includes('setInterval('), false, 'preloadProductThumbnailBatch must not spawn runaway setInterval');
  assert.ok(imgOpt.includes('products.slice(0, 4)'), 'Thumbnail preload must be bounded to top 4 products');

  const offerModal = read('src/components/OfferPopupModal.tsx');
  assert.ok(offerModal.includes('[isOpen, isPreview]'), 'OfferPopupModal Escape keydown effect must specify deps');

  const adminPortal = read('src/components/AdminPortal.tsx');
  assert.ok(adminPortal.includes('landingPages?: LandingPageRecord[]'), 'AdminPortal accepts shared landingPages prop');

  const firebaseTs = read('src/lib/firebase.ts');
  assert.ok(firebaseTs.includes('_connectionTestStarted'), 'testConnection must be deduplicated');
  assert.ok(firebaseTs.includes('./landingPageRouteUtils'), 'firebase.ts imports lightweight landingPageRouteUtils');
});

test('5. Protected areas remain intact (Orders LIST, Integrations, Firebase config, Firestore rules)', () => {
  assert.equal(exists('src/components/admin/AdminOrders.tsx'), true);
  assert.equal(exists('src/components/admin/integrations/IntegrationLogo.tsx'), true);
  assert.equal(exists('src/components/admin/AdminMusePermissions.tsx'), true);
  assert.equal(exists('firestore.rules'), true);
  assert.equal(exists('firebase.json'), true);
});

test('6. Regression Gate: Price Calculator + Lot sample (৳10.00 / ৳0.35 / ৳10.35)', () => {
  const sample = createSampleSingleLot();
  const res = computeSingleLot(sample);
  assert.equal(res.purchasePerUnit, 10);
  assert.equal(res.bringingPerUnit, 0.35);
  assert.equal(res.totalPerUnit, 10.35);
});

test('7. Regression Gate: Order Details status transition + Categories tree + Landing Page route utils', () => {
  const mockOrder = {
    id: 'ORD-TEST-1',
    orderNumber: 'KX-9001',
    orderStatus: 'Pending',
    paymentMethod: 'COD',
    totalAmount: 1200,
    subtotal: 1120,
    deliveryCharge: 80,
    createdAt: new Date().toISOString(),
    items: [],
    customerName: 'Test Customer',
    customerPhone: '01711111111',
    customerAddress: 'Dhaka',
  } as any;
  const transition = validateOrderStatusTransition(mockOrder, 'Confirmed', {
    isSuperAdmin: true,
  });
  assert.equal(transition.allowed, true, 'Pending -> Confirmed transition must be allowed');

  const taxonomy = buildCategoryTaxonomy(
    [
      {
        id: 'c1',
        name: 'Electronics',
        slug: 'electronics',
        isActive: true,
        order: 1,
        subcategories: [{ id: 's1', name: 'Audio', slug: 'audio', isActive: true }],
      } as any,
    ],
    []
  );
  assert.equal(taxonomy.tree.length, 1);
  assert.equal(taxonomy.tree[0].children.length, 1);
  assert.equal(taxonomy.tree[0].children[0].name, 'Audio');

  assert.equal(INCOMPLETE_ORDER_RETENTION_DAYS, 30);
  assert.equal(isIncompleteOrderExpired({ createdAt: new Date().toISOString() } as any), false);
  const lp = resolveLandingPageRoute(
    'smart-watch',
    [
      {
        id: 'lp1',
        slug: 'smart-watch',
        status: 'active',
        productSource: 'standalone',
        standaloneProduct: { name: 'Smart Watch', price: 1200, stock: 10 },
      } as any,
    ],
    []
  );
  assert.equal(lp.kind, 'active');
  if (lp.kind === 'active') {
    assert.equal(lp.page.id, 'lp1');
  }
});

test('8. Production dist/index.html does not preload heavy lazy vendor chunks on "/"', () => {
  if (exists('dist/index.html')) {
    const distHtml = read('dist/index.html');
    for (const heavy of ['vendor-motion', 'vendor-d3', 'vendor-heavy-tools', 'vendor-react-icons']) {
      assert.equal(distHtml.includes(heavy), false, `dist/index.html must not preload ${heavy} on "/"`);
    }
  }
});

console.log(`PASS: dead-code-and-perf-regression.test.ts (${passed} assertions passed)`);
