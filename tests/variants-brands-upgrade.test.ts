import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_VARIANT_TYPES,
  MEASUREMENT_UNITS,
  countProductsUsingVariantType,
  countProductsUsingVariantValue,
  getProductsUsingVariantType,
  removeVariantValueFromProduct,
} from '../src/utils/variantSystem.ts';
import {
  buildUserViewModeKey,
  loadUserViewMode,
  saveUserViewMode,
} from '../src/utils/viewModePreference.ts';
import { INITIAL_PRODUCTS } from '../src/data/initialProducts.ts';
import { computeAllBrandCardMetrics, mergeBrandsWithProducts } from '../src/utils/brandSystem.ts';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

// 1. Verify stored 5 variant types & values are completely untouched
assert.equal(DEFAULT_VARIANT_TYPES.length, 5, 'Should keep all 5 default variant types');
assert.deepEqual(
  DEFAULT_VARIANT_TYPES.map((t) => t.name),
  ['সাইজ', 'রং', 'ওজন', 'পরিমাণ', 'স্টোরেজ'],
  'Variant type names and order must remain unchanged'
);
assert.deepEqual(
  DEFAULT_VARIANT_TYPES[0].values.map((v) => v.label),
  ['S', 'M', 'L', 'XL'],
  'Size values must remain unchanged'
);
assert.deepEqual(
  DEFAULT_VARIANT_TYPES[1].values.map((v) => v.label),
  ['কালো', 'সাদা', 'লাল', 'নীল', 'সবুজ'],
  'Color values must remain unchanged'
);
assert.deepEqual(
  DEFAULT_VARIANT_TYPES[2].values.map((v) => `${v.label} ${v.unit}`),
  ['250 গ্রাম', '500 গ্রাম', '1 কেজি', '2 কেজি'],
  'Weight values & units must remain unchanged'
);
assert.deepEqual(
  DEFAULT_VARIANT_TYPES[3].values.map((v) => `${v.label} ${v.unit}`),
  ['100 মিলি', '250 মিলি', '500 মিলি', '1 লিটার'],
  'Volume values & units must remain unchanged'
);
assert.deepEqual(
  DEFAULT_VARIANT_TYPES[4].values.map((v) => v.label),
  ['8GB/128GB', '8GB/256GB'],
  'Storage values must remain unchanged'
);
assert.ok(
  DEFAULT_VARIANT_TYPES.every((t) => t.isActive === true),
  'Default variant active toggle states must remain unchanged'
);

// Verify all 8 measurement units exist for the New Variant Type modal
assert.deepEqual(
  MEASUREMENT_UNITS.map((u) => u.value),
  ['গ্রাম', 'কেজি', 'মিলি', 'লিটার', 'ইঞ্চি', 'সেমি', 'মিটার', 'পিস'],
  'All 8 measurement units must be available'
);

// 2. Verify KenaX Verified & its 13 products remain intact
const mergedBrands = mergeBrandsWithProducts([], INITIAL_PRODUCTS);
const kenaxBrand = mergedBrands.find((b) => b.name === 'KenaX Verified');
assert.ok(kenaxBrand, 'KenaX Verified brand must exist');
const brandMetrics = computeAllBrandCardMetrics(mergedBrands, INITIAL_PRODUCTS, []);
assert.equal(
  brandMetrics[kenaxBrand.id]?.productCount,
  13,
  'KenaX Verified must remain linked to 13 products'
);

// 3. Verify per-user view mode persistence (default card, remembered per user, isolated per tab)
const storage = createMemoryStorage();
assert.equal(loadUserViewMode('variants', 'staff-a', storage), 'card');
assert.equal(loadUserViewMode('brands', 'staff-a', storage), 'card');
saveUserViewMode('variants', 'table', 'staff-a', storage);
assert.equal(loadUserViewMode('variants', 'staff-a', storage), 'table');
assert.equal(loadUserViewMode('variants', 'staff-b', storage), 'card', 'Different user must default to card');
assert.equal(loadUserViewMode('brands', 'staff-a', storage), 'card', 'Brands tab must be stored independently');
saveUserViewMode('brands', 'table', 'staff-a', storage);
assert.equal(loadUserViewMode('brands', 'staff-a', storage), 'table');
assert.notEqual(
  buildUserViewModeKey('variants', 'staff-a'),
  buildUserViewModeKey('brands', 'staff-a')
);

// 4. Verify per-value usage counting, unused types, and safe value removal from products
const weightType = DEFAULT_VARIANT_TYPES.find((t) => t.id === 'vt-weight')!;
const volumeType = DEFAULT_VARIANT_TYPES.find((t) => t.id === 'vt-volume')!;
const storageType = DEFAULT_VARIANT_TYPES.find((t) => t.id === 'vt-storage')!;
const sizeType = DEFAULT_VARIANT_TYPES.find((t) => t.id === 'vt-size')!;
const colorType = DEFAULT_VARIANT_TYPES.find((t) => t.id === 'vt-color')!;

assert.equal(countProductsUsingVariantType(weightType, INITIAL_PRODUCTS, DEFAULT_VARIANT_TYPES), 0);
assert.equal(countProductsUsingVariantType(volumeType, INITIAL_PRODUCTS, DEFAULT_VARIANT_TYPES), 0);
assert.equal(countProductsUsingVariantType(storageType, INITIAL_PRODUCTS, DEFAULT_VARIANT_TYPES), 0);

const syntheticProducts: any[] = [
  {
    id: 'p-1',
    name: 'Shirt A',
    sku: 'SKU-1',
    price: 500,
    originalPrice: 600,
    stock: 10,
    sizes: ['M', 'L'],
    colors: [{ name: 'কালো', hexCode: '#111827' }],
    variants: [
      { id: 'v1', name: 'কালো · M', color: 'কালো', size: 'M', stock: 5 },
      { id: 'v2', name: 'কালো · L', color: 'কালো', size: 'L', stock: 5 },
    ],
  },
  {
    id: 'p-2',
    name: 'Shirt B',
    sku: 'SKU-2',
    price: 700,
    originalPrice: 700,
    stock: 8,
    variationAxes: [
      {
        typeId: 'vt-size',
        typeName: 'সাইজ',
        kind: 'text',
        values: [{ label: 'S' }, { label: 'M' }],
      },
    ],
    variants: [
      { id: 'v3', name: 'S', attributes: { সাইজ: 'S' }, stock: 4 },
      { id: 'v4', name: 'M', attributes: { সাইজ: 'M' }, stock: 4 },
    ],
  },
];

assert.equal(getProductsUsingVariantType(sizeType, syntheticProducts, DEFAULT_VARIANT_TYPES).length, 2);
const valM = sizeType.values.find((v) => v.label === 'M')!;
const valS = sizeType.values.find((v) => v.label === 'S')!;
const valXL = sizeType.values.find((v) => v.label === 'XL')!;
const valBlack = colorType.values.find((v) => v.label === 'কালো')!;

assert.equal(countProductsUsingVariantValue(sizeType, valM, syntheticProducts, DEFAULT_VARIANT_TYPES), 2);
assert.equal(countProductsUsingVariantValue(sizeType, valS, syntheticProducts, DEFAULT_VARIANT_TYPES), 1);
assert.equal(countProductsUsingVariantValue(sizeType, valXL, syntheticProducts, DEFAULT_VARIANT_TYPES), 0);
assert.equal(countProductsUsingVariantValue(colorType, valBlack, syntheticProducts, DEFAULT_VARIANT_TYPES), 1);

const cleanedP1 = removeVariantValueFromProduct(syntheticProducts[0], sizeType, valM, DEFAULT_VARIANT_TYPES);
assert.ok(cleanedP1, 'Removing M from Shirt A should return updated product');
assert.deepEqual(cleanedP1.sizes, ['L'], 'M should be stripped from legacy sizes');
assert.equal(cleanedP1.variants?.length, 1, 'M variant row should be stripped');
assert.deepEqual(syntheticProducts[0].sizes, ['M', 'L'], 'Original product must not be mutated');

const cleanedP2 = removeVariantValueFromProduct(syntheticProducts[1], sizeType, valM, DEFAULT_VARIANT_TYPES);
assert.ok(cleanedP2, 'Removing M from Shirt B should return updated product');
assert.deepEqual(
  cleanedP2.variationAxes?.[0]?.values.map((v) => v.label),
  ['S'],
  'M should be stripped from modern variationAxes'
);
assert.equal(cleanedP2.variants?.length, 1);

// 5. Source verification on AdminVariants, AdminBrands, and BrandFormModal
const variantsSrc = fs.readFileSync(path.resolve('src/components/admin/AdminVariants.tsx'), 'utf8');
const brandsSrc = fs.readFileSync(path.resolve('src/components/admin/brands/AdminBrands.tsx'), 'utf8');
const brandModalSrc = fs.readFileSync(
  path.resolve('src/components/admin/brands/BrandFormModal.tsx'),
  'utf8'
);

// Variants checks
for (const token of [
  'কার্ড',
  'টেবিল',
  'টাইপের নাম',
  'ধরন',
  'মানসমূহ',
  'ব্যবহৃত পণ্য',
  'অবস্থা',
  'অ্যাকশন',
  'অব্যবহৃত',
  'ব্যবহৃত',
  'overflow-x-auto',
  'valueDeleteTarget',
  'MEASUREMENT_UNITS',
]) {
  assert.ok(variantsSrc.includes(token), `AdminVariants.tsx must include "${token}"`);
}
assert.ok(!variantsSrc.includes('window.confirm'), 'AdminVariants must not use window.confirm');
assert.ok(!variantsSrc.includes('window.alert'), 'AdminVariants must not use window.alert');

// Brands checks
for (const token of [
  'কার্ড',
  'টেবিল',
  'লোগো',
  'ব্র্যান্ডের নাম',
  'পণ্য সংখ্যা',
  'মোট বিক্রি',
  'অবস্থা',
  'অ্যাকশন',
  'overflow-x-auto',
  'মুছে ফেলা যাবে না, শুধু বন্ধ করা যাবে',
  'editingProductCount',
]) {
  assert.ok(brandsSrc.includes(token), `AdminBrands.tsx must include "${token}"`);
}
assert.ok(
  !brandsSrc.includes("'মুছতে পারবেন না'"),
  'AdminBrands.tsx must not render old pill button label "মুছতে পারবেন না"'
);
assert.ok(
  brandModalSrc.includes('editingProductCount') && !brandModalSrc.includes("'০টি পণ্যে ব্যবহৃত'"),
  'BrandFormModal.tsx must compute real preview product count instead of hardcoded 0'
);

console.log('ALL VARIANTS + BRANDS VERIFICATION CHECKS PASSED!');
