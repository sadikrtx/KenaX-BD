import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeUnifiedSuppliersData } from '../src/components/admin/dropshipping/analyticsEngine';
import type { Order, Product, SourcingLocation, Supplier } from '../src/types';

const ROOT = process.cwd();
const adminDropshippingSrc = fs.readFileSync(
  path.join(ROOT, 'src/components/admin/AdminDropshipping.tsx'),
  'utf8'
);
const addEditModalSrc = fs.readFileSync(
  path.join(ROOT, 'src/components/admin/dropshipping/AddEditSourceModal.tsx'),
  'utf8'
);
const contactIconsSrc = fs.readFileSync(
  path.join(ROOT, 'src/components/admin/dropshipping/SupplierContactIcons.tsx'),
  'utf8'
);

// ---------------------------------------------------------------------------
// 1. Part 1 — Compact type & spacing scale in AdminDropshipping.tsx
// ---------------------------------------------------------------------------
assert.match(
  adminDropshippingSrc,
  /data-testid="suppliers-compact-page"/,
  'AdminDropshipping should expose compact page root marker'
);
assert.match(
  adminDropshippingSrc,
  /<h1 className="text-\[20px\] font-semibold/,
  'Page heading should use ~20px semibold scale'
);
assert.match(
  adminDropshippingSrc,
  /<h2 className="text-\[15px\] font-semibold/,
  'Section headings should use ~15px semibold scale'
);
assert.match(
  adminDropshippingSrc,
  /text-\[20px\] sm:text-\[22px\] font-bold/,
  'Summary KPI card values should use ~20-22px bold scale'
);
assert.match(
  adminDropshippingSrc,
  /w-10 h-10 rounded-xl/,
  'Supplier cards should use compact 40px (w-10 h-10) avatar'
);
assert.match(
  adminDropshippingSrc,
  /<h3 className="text-\[15px\] font-semibold/,
  'Supplier card titles should use ~15px semibold scale'
);
assert.match(
  adminDropshippingSrc,
  /<tbody className="divide-y divide-slate-100 text-\[13px\]">/,
  'Product table body should use ~13px text'
);
assert.doesNotMatch(
  adminDropshippingSrc,
  /bg-\[#FFF9EC\]/,
  'Heavy cream canvas tint should be removed for calm neutral layout'
);

// ---------------------------------------------------------------------------
// 2. Part 1 — Empty chart cards collapse to slim one-line strips
// ---------------------------------------------------------------------------
assert.match(
  adminDropshippingSrc,
  /data-testid="supplier-chart-c1-empty"[\s\S]*?px-4 py-2\.5[\s\S]*?এখনো অর্ডার নেই/,
  'C1 chart card should collapse to a slim one-line strip when empty'
);
assert.match(
  adminDropshippingSrc,
  /data-testid="supplier-chart-c2-empty"[\s\S]*?px-4 py-2\.5[\s\S]*?এখনো মাসিক তথ্য নেই/,
  'C2 chart card should collapse to a slim one-line strip when empty'
);
assert.doesNotMatch(
  adminDropshippingSrc,
  /border-dashed/,
  'Old large dashed empty chart placeholders should be removed'
);

// ---------------------------------------------------------------------------
// 3. Part 1 — Single-line unsourced rows with right-aligned prices & row actions
// ---------------------------------------------------------------------------
assert.match(
  adminDropshippingSrc,
  /data-testid="unsourced-product-row"[\s\S]*?text-right whitespace-nowrap[\s\S]*?পণ্য দেখুন[\s\S]*?সোর্স যোগ করুন/,
  'Unsourced products list should render compact single-line rows with right-aligned prices and row-end action buttons'
);

// ---------------------------------------------------------------------------
// 4. Part 2 — Redesigned AddEditSourceModal (5 groups + top live preview + sticky footer)
// ---------------------------------------------------------------------------
const previewIdx = addEditModalSrc.indexOf('data-testid="source-live-preview-strip"');
const group1Idx = addEditModalSrc.indexOf('data-testid="source-group-identity"');
const group2Idx = addEditModalSrc.indexOf('data-testid="source-group-address"');
const group3Idx = addEditModalSrc.indexOf('data-testid="source-group-links"');
const group4Idx = addEditModalSrc.indexOf('data-testid="source-group-due"');
const group5Idx = addEditModalSrc.indexOf('data-testid="source-group-products"');
const footerIdx = addEditModalSrc.indexOf('data-testid="source-modal-sticky-footer"');

assert.ok(previewIdx > 0, 'Pinned top live preview strip must exist');
assert.ok(
  previewIdx < group1Idx &&
    group1Idx < group2Idx &&
    group2Idx < group3Idx &&
    group3Idx < group4Idx &&
    group4Idx < group5Idx &&
    group5Idx < footerIdx,
  'Preview strip must sit at top, followed by the 5 groups in exact order, ending with sticky footer'
);

// Collapsible links section with official icons inside each of the 5 inputs
assert.match(
  addEditModalSrc,
  /data-testid="source-links-toggle"[\s\S]*?যোগাযোগের লিংক \(ঐচ্ছিক\)/,
  'Contact links group must be collapsible'
);
for (const iconName of [
  'Globe',
  'FacebookIconSvg',
  'WhatsAppIconSvg',
  'MessengerIconSvg',
  'Mail',
]) {
  assert.match(
    addEditModalSrc,
    new RegExp(`<${iconName}\\s+className=`),
    `Contact links inputs must render ${iconName} inside the field`
  );
}
assert.match(
  contactIconsSrc,
  /export const FacebookIconSvg[\s\S]*?export const WhatsAppIconSvg[\s\S]*?export const MessengerIconSvg/,
  'Official brand icons must be exported from SupplierContactIcons.tsx'
);

// Mobile bottom-sheet & desktop centered modal + sticky footer buttons
assert.match(
  addEditModalSrc,
  /items-end sm:items-center justify-center/,
  'Modal should render as bottom sheet on mobile and centered modal on desktop'
);
assert.match(
  addEditModalSrc,
  /rounded-t-2xl sm:rounded-2xl/,
  'Mobile sheet should use rounded top corners and rounded-2xl on desktop'
);
assert.match(
  addEditModalSrc,
  /data-testid="source-modal-sticky-footer"[\s\S]*?বাতিল[\s\S]*?সোর্স যোগ করুন/,
  'Sticky footer must place বাতিল on the left and সোর্স যোগ করুন on the right'
);

// ---------------------------------------------------------------------------
// 5. Data & Analytics Preservation Check (Haji Fabrics & Embroidery unchanged)
// ---------------------------------------------------------------------------
const sampleLocation: SourcingLocation = {
  id: 'loc-haji',
  vendorName: 'Haji Fabrics & Embroidery',
  marketName: 'Islampur Cloth Market',
  address: 'Shop #28, Islampur, Dhaka',
  phone: '01712894521',
  memo: 'Memo #4829 - Direct Cash',
  status: 'active',
  createdAt: '2026-01-10T00:00:00.000Z',
  updatedAt: '2026-01-10T00:00:00.000Z',
};

const sampleProducts: Product[] = [
  {
    id: 'p-1',
    name: 'Premium Cotton Panjabi',
    sku: 'PNJ-001',
    category: 'Panjabi',
    price: 1800,
    costPrice: 1100,
    stock: 25,
    image: '',
    description: '',
    productType: 'own',
    sourcingLocationId: 'loc-haji',
    sourcingVendorName: 'Haji Fabrics & Embroidery',
    sourcingAddress: 'Shop #28, Islampur, Dhaka',
    sourcingPhone: '01712894521',
  } as Product,
  {
    id: 'p-2',
    name: 'Unsourced Lawn Kurti',
    sku: 'KRT-002',
    category: 'Kurti',
    price: 1250,
    costPrice: 700,
    stock: 10,
    image: '',
    description: '',
  } as Product,
];

const sampleOrders: Order[] = [];
const sampleSuppliers: Supplier[] = [];

const computed = computeUnifiedSuppliersData(
  sampleProducts,
  sampleOrders,
  sampleSuppliers,
  [sampleLocation],
  {},
  {}
);

const hajiSource = computed.sources.find((s) => s.id === 'loc-haji');
assert.ok(hajiSource, 'Haji Fabrics & Embroidery source must be computed intact');
assert.equal(hajiSource.name, 'Haji Fabrics & Embroidery');
assert.equal(hajiSource.productCount, 1);
assert.equal(computed.sourcedProductsCount, 1);
assert.equal(computed.unsourcedProducts.length, 1);
assert.equal(computed.chartBarsBySource.length, 0);
assert.equal(computed.monthlyTrend.length, 0);

console.log('ALL SUPPLIERS COMPACT REDESIGN TESTS PASSED');
