import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Product, Supplier } from '../src/types/index.ts';
import {
  autoFillBilingualColor,
  BILINGUAL_COLOR_DICTIONARY,
  getLocalizedColorLabel,
} from '../src/utils/colorBilingual.ts';
import {
  addAllStandardSizesToGroup,
  applySameStockToGroup,
  computeMatrixTotals,
  createColorGroup,
  duplicateColorGroup,
  hydrateMatrixFromForm,
  serializeMatrixToFormPatch,
  toggleSizeInColorGroup,
} from '../src/components/admin/products/variationMatrixUtils.ts';
import {
  buildProductPayload,
  createInitialFormState,
} from '../src/components/admin/products/productEditorPayload.ts';
import {
  buildGalleryAndColorMap,
  resolveColorSwatchGalleryTarget,
} from '../src/utils/productGallerySync.ts';
import {
  sanitizeRichHtml,
  wrapTablesForResponsiveScroll,
} from '../src/utils/richTextSanitizer.ts';
import { findDuplicateSupplier } from '../src/components/admin/products/InlineSupplierPicker.tsx';
import { DEFAULT_VARIANT_TYPES } from '../src/utils/variantSystem.ts';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('1. Compact variation matrix: কালো (M, L, XL) + সাদা (S, M) creates exact 5 rows in 2 colour groups with accurate totals & SKUs', () => {
  const blackRes = createColorGroup({ rawInput: 'কালো', existingGroups: [] });
  assert.ok(blackRes.group);
  assert.equal(blackRes.group.nameBn, 'কালো');
  assert.equal(blackRes.group.nameEn, 'Black');
  assert.equal(blackRes.group.colorHex, '#111827');

  let black = blackRes.group;
  const used = new Set<string>();
  for (const sz of ['M', 'L', 'XL']) {
    black = toggleSizeInColorGroup({
      group: black,
      size: sz,
      baseSku: 'KX-500',
      defaultStock: '12',
      allUsedSkus: used,
    });
    black.rows.forEach((r) => used.add(r.sku.toLowerCase()));
  }
  black = {
    ...black,
    imageUrl: 'https://cdn.test/shirt-black.jpg',
    rows: black.rows.map((r) => (r.size === 'XL' ? { ...r, priceOverride: '1350' } : r)),
  };

  const whiteRes = createColorGroup({ rawInput: 'White', existingGroups: [black] });
  assert.ok(whiteRes.group);
  assert.equal(whiteRes.group.nameBn, 'সাদা');
  assert.equal(whiteRes.group.nameEn, 'White');

  let white = whiteRes.group;
  for (const sz of ['S', 'M']) {
    white = toggleSizeInColorGroup({
      group: white,
      size: sz,
      baseSku: 'KX-500',
      defaultStock: '8',
      allUsedSkus: used,
    });
    white.rows.forEach((r) => used.add(r.sku.toLowerCase()));
  }
  white = { ...white, imageUrl: 'https://cdn.test/shirt-white.jpg' };

  const groups = [black, white];
  const totals = computeMatrixTotals(groups);
  assert.equal(totals.totalColors, 2);
  assert.equal(totals.totalVariants, 5);
  assert.equal(totals.totalStock, 12 * 3 + 8 * 2); // 36 + 16 = 52

  const serialized = serializeMatrixToFormPatch({
    groups,
    colorAxisMeta: { typeId: 'vt-color', typeName: 'রং' },
    sizeAxisMeta: { typeId: 'vt-size', typeName: 'সাইজ' },
    baseSku: 'KX-500',
  });

  assert.equal(serialized.totalVariants, 5);
  assert.equal(serialized.totalStock, 52);
  assert.equal(serialized.variants.length, 5);
  assert.equal(serialized.variationAxes[0].kind, 'color');
  assert.equal(serialized.variationAxes[1].typeName, 'সাইজ');
  assert.equal(serialized.variationAxes[0].values[0].labelBn, 'কালো');
  assert.equal(serialized.variationAxes[0].values[0].labelEn, 'Black');
  assert.equal(serialized.variationAxes[0].values[0].imageUrl, 'https://cdn.test/shirt-black.jpg');
  assert.equal(serialized.variationAxes[0].values[1].imageUrl, 'https://cdn.test/shirt-white.jpg');

  // Verify XL override & unique auto SKUs
  const xlRow = serialized.variants.find((v) => v.attributes['সাইজ'] === 'XL');
  assert.ok(xlRow);
  assert.equal(xlRow.priceOverride, '1350');
  assert.equal(xlRow.sku, 'KX-500-BLK-XL');
  assert.equal(xlRow.image, 'https://cdn.test/shirt-black.jpg');
});

test('2. Quick actions: applySameStockToGroup, addAllStandardSizesToGroup, duplicateColorGroup', () => {
  const created = createColorGroup({ rawInput: 'লাল', existingGroups: [] });
  assert.ok(created.group);
  let red = addAllStandardSizesToGroup({
    group: created.group,
    baseSku: 'KX-200',
    defaultStock: '5',
    allUsedSkus: new Set(),
  });
  assert.equal(red.rows.length, 5);
  assert.deepEqual(
    red.rows.map((r) => r.size),
    ['S', 'M', 'L', 'XL', 'XXL']
  );

  red = applySameStockToGroup(red, '20');
  assert.equal(
    red.rows.every((r) => r.stock === '20'),
    true
  );

  const dup = duplicateColorGroup({
    source: red,
    newColorInput: 'নেভি',
    baseSku: 'KX-200',
    existingGroups: [red],
    allUsedSkus: new Set(red.rows.map((r) => r.sku.toLowerCase())),
  });
  assert.ok(dup.group);
  assert.equal(dup.group.nameBn, 'নেভি');
  assert.equal(dup.group.nameEn, 'Navy');
  assert.equal(dup.group.rows.length, 5);
  assert.equal(dup.group.rows[0].stock, '20');
  assert.notEqual(dup.group.rows[0].id, red.rows[0].id);
  assert.notEqual(dup.group.rows[0].sku, red.rows[0].sku);
});

test('3. Lossless preservation: opening & saving existing product without editing variations leaves stored variants byte-identical', () => {
  const existingProduct: Product = {
    id: 'prod-legacy-1',
    name: 'Classic Polo',
    banglaName: 'ক্লাসিক পোলো',
    category: 'Fashion',
    brand: 'KenaX',
    price: 950,
    originalPrice: 1200,
    stock: 25,
    sku: 'KX-POLO-1',
    images: ['https://cdn.test/polo-main.jpg'],
    description: '<table><thead><tr><th>Size</th><th>Chest</th></tr></thead><tbody><tr><td>M</td><td>38</td></tr></tbody></table>',
    productType: 'own',
    variationAxes: [
      {
        typeId: 'vt-color',
        typeName: 'রং',
        kind: 'color',
        values: [{ label: 'কালো', labelBn: 'কালো', labelEn: 'Black', colorHex: '#111827', imageUrl: 'https://cdn.test/polo-black.jpg' }],
      },
      {
        typeId: 'vt-size',
        typeName: 'সাইজ',
        kind: 'text',
        values: [{ label: 'M' }, { label: 'L' }],
      },
    ],
    variants: [
      {
        id: 'var-keep-1',
        name: 'কালো · M',
        attributes: { রং: 'কালো', সাইজ: 'M' },
        color: 'কালো',
        size: 'M',
        stock: 10,
        sku: 'CUSTOM-SKU-M',
        priceOverride: 990,
        priceModifier: 40,
        image: 'https://cdn.test/polo-black.jpg',
      },
      {
        id: 'var-keep-2',
        name: 'কালো · L',
        attributes: { রং: 'কালো', সাইজ: 'L' },
        color: 'কালো',
        size: 'L',
        stock: 15,
        sku: 'CUSTOM-SKU-L',
        image: 'https://cdn.test/polo-black.jpg',
      },
    ],
    colors: [{ name: 'কালো', nameBn: 'কালো', nameEn: 'Black', hexCode: '#111827', imageUrl: 'https://cdn.test/polo-black.jpg' }],
    sizes: ['M', 'L'],
    rating: 4.8,
    reviewsCount: 5,
  };

  const form = createInitialFormState({
    editingProduct: existingProduct,
    categories: [],
    existingProducts: [existingProduct],
    defaultLowStockThreshold: 5,
    variantTypes: DEFAULT_VARIANT_TYPES,
  });

  // Hydrating into the matrix retains exact IDs, SKUs, price overrides, and images
  const matrix = hydrateMatrixFromForm({
    variationAxes: form.variationAxes,
    variants: form.variants,
    baseSku: form.sku,
  });
  assert.equal(matrix.groups.length, 1);
  assert.equal(matrix.groups[0].rows.length, 2);
  assert.equal(matrix.groups[0].rows[0].id, 'var-keep-1');
  assert.equal(matrix.groups[0].rows[0].sku, 'CUSTOM-SKU-M');
  assert.equal(matrix.groups[0].rows[0].priceOverride, '990');
  assert.equal(matrix.groups[0].imageUrl, 'https://cdn.test/polo-black.jpg');

  // Saving without touching variations or description keeps them byte-identical
  const saved = buildProductPayload({
    form,
    editingProduct: existingProduct,
    targetStatus: 'published',
    canManageCostPrice: true,
    existingProducts: [existingProduct],
  });

  assert.deepEqual(saved.variants, existingProduct.variants);
  assert.equal(saved.description, existingProduct.description);
});

test('4. Legacy variants with no colour group cleanly under "সাধারণ"', () => {
  const hydrated = hydrateMatrixFromForm({
    variationAxes: [
      { typeId: 'vt-size', typeName: 'সাইজ', kind: 'text', values: [{ label: 'M' }, { label: 'XL' }] },
    ],
    variants: [
      { id: 'v1', label: 'M', attributes: { সাইজ: 'M' }, stock: '4', priceOverride: '', sku: 'OLD-M' },
      { id: 'v2', label: 'XL', attributes: { সাইজ: 'XL' }, stock: '6', priceOverride: '', sku: 'OLD-XL' },
    ],
    baseSku: 'OLD',
  });

  assert.equal(hydrated.groups.length, 1);
  assert.equal(hydrated.groups[0].canonicalLabel, 'সাধারণ');
  assert.equal(hydrated.groups[0].isGeneral, true);
  assert.equal(hydrated.groups[0].rows.length, 2);
  assert.equal(hydrated.groups[0].rows[0].sku, 'OLD-M');
});

test('5. Bilingual colour dictionary (17 colours) auto-fill & strict single-language storefront display', () => {
  assert.equal(BILINGUAL_COLOR_DICTIONARY.length, 17);

  const fromBn = autoFillBilingualColor('মেরুন');
  assert.equal(fromBn.nameBn, 'মেরুন');
  assert.equal(fromBn.nameEn, 'Maroon');
  assert.equal(fromBn.matched, true);

  const fromEn = autoFillBilingualColor('Golden');
  assert.equal(fromEn.nameBn, 'সোনালি');
  assert.equal(fromEn.nameEn, 'Golden');

  // Storefront NEVER mixes languages
  const axisVal = { label: 'কালো', labelBn: 'কালো', labelEn: 'Black' };
  assert.equal(getLocalizedColorLabel(axisVal, 'bn'), 'কালো');
  assert.equal(getLocalizedColorLabel(axisVal, 'en'), 'Black');
  assert.equal(getLocalizedColorLabel('কালো / Black', 'bn'), 'কালো');
  assert.equal(getLocalizedColorLabel('কালো / Black', 'en'), 'Black');
});

test('6. Storefront colour image switching switches main image & falls back to default image when colour has no photo', () => {
  const product: Product = {
    id: 'prod-col-img',
    name: 'Cotton Tee',
    category: 'Fashion',
    brand: 'KenaX',
    price: 500,
    originalPrice: 650,
    stock: 30,
    sku: 'KX-TEE',
    images: ['https://cdn.test/default-tee.jpg'],
    description: '<p>Test</p>',
    productType: 'own',
    variationAxes: [
      {
        typeId: 'vt-color',
        typeName: 'রং',
        kind: 'color',
        values: [
          { label: 'কালো', labelBn: 'কালো', labelEn: 'Black', colorHex: '#111827', imageUrl: 'https://cdn.test/black-tee.jpg' },
          { label: 'সাদা', labelBn: 'সাদা', labelEn: 'White', colorHex: '#F8FAFC', imageUrl: 'https://cdn.test/white-tee.jpg' },
          { label: 'লাল', labelBn: 'লাল', labelEn: 'Red', colorHex: '#DC2626' },
        ],
      },
    ],
    rating: 5,
    reviewsCount: 0,
  };

  const map = buildGalleryAndColorMap(product, DEFAULT_VARIANT_TYPES);
  assert.equal(map.galleryImages.length, 3);

  const clickBlack = resolveColorSwatchGalleryTarget({
    colorDisplayValue: 'কালো',
    colorToImageMap: map.colorToImageMap,
    galleryImages: map.galleryImages,
    currentImageIndex: 0,
  });
  assert.equal(clickBlack.nextActiveColorImage, 'https://cdn.test/black-tee.jpg');
  assert.equal(clickBlack.nextImageIndex, 1);

  const clickWhite = resolveColorSwatchGalleryTarget({
    colorDisplayValue: 'সাদা',
    colorToImageMap: map.colorToImageMap,
    galleryImages: map.galleryImages,
    currentImageIndex: clickBlack.nextImageIndex,
  });
  assert.equal(clickWhite.nextActiveColorImage, 'https://cdn.test/white-tee.jpg');
  assert.equal(clickWhite.nextImageIndex, 2);

  // Clicking a colour without an image returns cleanly to default product image (index 0)
  const clickRedNoImg = resolveColorSwatchGalleryTarget({
    colorDisplayValue: 'লাল',
    colorToImageMap: map.colorToImageMap,
    galleryImages: map.galleryImages,
    currentImageIndex: clickWhite.nextImageIndex,
  });
  assert.equal(clickRedNoImg.nextActiveColorImage, null);
  assert.equal(clickRedNoImg.nextImageIndex, 0);
});

test('7. Description table HTML sanitization + responsive storefront container wrapper', () => {
  const html = '<table><thead><tr><th>সাইজ</th><th>বুক (ইঞ্চি)</th></tr></thead><tbody><tr><td>M</td><td>38</td></tr><tr><td>L</td><td>40</td></tr></tbody></table>';
  const clean = sanitizeRichHtml(html);
  assert.ok(clean.includes('<table>'));
  assert.ok(clean.includes('<thead>'));
  assert.ok(clean.includes('<th>সাইজ</th>'));
  assert.ok(clean.includes('<td>38</td>'));

  const wrapped = wrapTablesForResponsiveScroll(clean);
  assert.ok(wrapped.includes('<div class="kenax-rt-table-wrap"><table>'));

  const css = read('src/index.css');
  assert.ok(css.includes('overflow-x: auto;'));
  assert.ok(css.includes('background-color: #0f766e;'));
  assert.ok(css.includes('color: #fff9ec;'));
});

test('8. Inline supplier duplicate detection catches duplicate name or phone (including +880 normalization)', () => {
  const existingSuppliers: Supplier[] = [
    {
      id: 'sup-1',
      name: 'Mirpur Fashion House',
      whatsapp: '01712-345678',
      status: 'active',
    },
  ];

  const dupName = findDuplicateSupplier(existingSuppliers, '  mirpur fashion house  ', '');
  assert.ok(dupName);
  assert.equal(dupName.matchedByName, true);
  assert.equal(dupName.supplier.id, 'sup-1');

  const dupPhone = findDuplicateSupplier(existingSuppliers, 'Different Name', '+8801712345678');
  assert.ok(dupPhone);
  assert.equal(dupPhone.matchedByPhone, true);
  assert.equal(dupPhone.supplier.id, 'sup-1');

  const noDup = findDuplicateSupplier(existingSuppliers, 'Uttara Textiles', '01819000000');
  assert.equal(noDup, null);
});
