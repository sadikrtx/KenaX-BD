import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Order, Product } from '../src/types/index.ts';
import {
  addAllStandardSizesToGroup,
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
  mergeSafeDraftWithSavedProduct,
  validateProductForm,
} from '../src/components/admin/products/productEditorPayload.ts';
import { resolveLivePreviewMainImage } from '../src/components/admin/products/ProductLivePreview.tsx';
import {
  applyVariantStockDeltaToProduct,
  countPlaceholderStockProducts,
  formatStorefrontUnavailableMessage,
  getProductStockStatus,
  isProductStockUntracked,
  isVariantStockTracked,
  resolveVariantStockForProduct,
} from '../src/utils/stockUtils.ts';
import {
  DEFAULT_VARIANT_TYPES,
  findMatchingProductVariant,
  generateVariantCombinations,
  isVariantChoiceOutOfStock,
} from '../src/utils/variantSystem.ts';
import { applyOrderPlacementStockDeduction } from '../src/utils/inventoryLifecycle.ts';
import { buildInventoryDataset } from '../src/utils/inventoryEngine.ts';
import { INITIAL_PRODUCTS } from '../src/data/initialProducts.ts';

function readFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('Rule 1: New variation rows start EMPTY (no 10/999/1000 auto-fill) and save with stock: null & publishable', () => {
  const blackRes = createColorGroup({ rawInput: 'কালো', existingGroups: [] });
  assert.ok(blackRes.group);

  let black = toggleSizeInColorGroup({
    group: blackRes.group,
    size: 'M',
    baseSku: 'KX-NEW',
    allUsedSkus: new Set(),
  });
  assert.equal(black.rows.length, 1);
  assert.equal(black.rows[0].stock, '', 'Toggled size must start with EMPTY stock');
  assert.equal(black.rows[0].manualOutOfStock, false, 'Manual stock-out toggle defaults OFF');

  black = addAllStandardSizesToGroup({
    group: black,
    baseSku: 'KX-NEW',
    allUsedSkus: new Set(black.rows.map((r) => r.sku.toLowerCase())),
  });
  assert.equal(black.rows.length, 5);
  assert.ok(
    black.rows.every((r) => r.stock === ''),
    'All added standard sizes must start EMPTY'
  );

  const dup = duplicateColorGroup({
    source: black,
    newColorInput: 'সাদা',
    baseSku: 'KX-NEW',
    existingGroups: [black],
    allUsedSkus: new Set(black.rows.map((r) => r.sku.toLowerCase())),
  });
  assert.ok(dup.group);
  assert.ok(
    dup.group.rows.every((r) => r.stock === ''),
    'Duplicating an untracked colour keeps rows EMPTY'
  );

  const totals = computeMatrixTotals([black, dup.group]);
  assert.equal(totals.totalVariants, 10);
  assert.equal(totals.hasAnyTrackedStock, false);
  assert.equal(totals.totalStock, 0);

  // generateVariantCombinations also defaults to empty string
  const generated = generateVariantCombinations(
    [
      { typeId: 'vt-color', typeName: 'রং', kind: 'color', values: [{ label: 'কালো' }] },
      { typeId: 'vt-size', typeName: 'সাইজ', kind: 'text', values: [{ label: 'L' }] },
    ],
    []
  );
  assert.equal(generated[0].stock, '', 'generateVariantCombinations default stock must be empty');

  // Form serialization & payload save
  const patch = serializeMatrixToFormPatch({
    groups: [black],
    colorAxisMeta: { typeId: 'vt-color', typeName: 'রং' },
    sizeAxisMeta: { typeId: 'vt-size', typeName: 'সাইজ' },
    baseSku: 'KX-NEW',
  });
  assert.ok(patch.variants.every((v) => v.stock === ''));

  const baseForm = createInitialFormState({
    editingProduct: null,
    categories: [{ id: 'cat-1', name: 'Fashion', slug: 'fashion' } as any],
    existingProducts: [],
    defaultLowStockThreshold: 5,
    variantTypes: DEFAULT_VARIANT_TYPES,
  });
  const formWithUntrackedVariants = {
    ...baseForm,
    banglaName: 'প্রিমিয়াম পাঞ্জাবি',
    englishName: 'Premium Panjabi',
    category: 'Fashion',
    price: '1490',
    sku: 'KX-NEW',
    stock: '',
    images: ['https://cdn.test/panjabi.jpg'],
    variationAxes: patch.variationAxes,
    variants: patch.variants,
  };

  const validation = validateProductForm({
    form: formWithUntrackedVariants,
    intent: 'published',
    isBn: true,
  });
  assert.equal(
    validation.errors.stock,
    undefined,
    'Publishing a product with empty/untracked variation stocks must NOT trigger a stock validation error'
  );

  const payload = buildProductPayload({
    form: formWithUntrackedVariants,
    editingProduct: null,
    targetStatus: 'published',
    canManageCostPrice: true,
    existingProducts: [],
  });

  assert.equal(payload.variants?.length, 5);
  assert.ok(
    payload.variants!.every((v) => v.stock === null),
    'Saved untracked variations must store stock: null (never 0 or 999)'
  );
  assert.equal(payload.stockStatus, 'in_stock');
  assert.equal(isProductStockUntracked(payload), true);
  assert.equal(getProductStockStatus(payload), 'in_stock');

  // Re-hydrating back into editor keeps stock as '' (empty)
  const rehydratedForm = createInitialFormState({
    editingProduct: payload,
    categories: [],
    existingProducts: [payload],
    defaultLowStockThreshold: 5,
    variantTypes: DEFAULT_VARIANT_TYPES,
  });
  assert.ok(rehydratedForm.variants.every((v) => v.stock === ''));
  const rehydratedMatrix = hydrateMatrixFromForm({
    variationAxes: rehydratedForm.variationAxes,
    variants: rehydratedForm.variants,
    baseSku: rehydratedForm.sku,
  });
  assert.ok(rehydratedMatrix.groups[0].rows.every((r) => r.stock === ''));
});

test('Rules 2 & 3: Untracked variations stay orderable & never decrement; tracked variations decrement and only hit unavailable at exactly 0', () => {
  const mixedProduct: Product = {
    id: 'prod-mixed-1',
    name: 'Mixed Stock Shirt',
    category: 'Fashion',
    brand: 'KenaX',
    price: 890,
    originalPrice: 1100,
    stock: 2,
    sku: 'KX-MIX',
    images: ['https://cdn.test/shirt.jpg'],
    description: '<p>Shirt</p>',
    productType: 'own',
    variationAxes: [
      {
        typeId: 'vt-color',
        typeName: 'রং',
        kind: 'color',
        values: [{ label: 'কালো' }, { label: 'সাদা' }],
      },
      {
        typeId: 'vt-size',
        typeName: 'সাইজ',
        kind: 'text',
        values: [{ label: 'M' }, { label: 'L' }],
      },
    ],
    variants: [
      { id: 'v-blk-m', name: 'কালো · M', attributes: { রং: 'কালো', সাইজ: 'M' }, color: 'কালো', size: 'M', stock: null, sku: 'KX-MIX-BLK-M' },
      { id: 'v-blk-l', name: 'কালো · L', attributes: { রং: 'কালো', সাইজ: 'L' }, color: 'কালো', size: 'L', stock: 2, sku: 'KX-MIX-BLK-L' },
      { id: 'v-wht-m', name: 'সাদা · M', attributes: { রং: 'সাদা', সাইজ: 'M' }, color: 'সাদা', size: 'M', stock: 0, sku: 'KX-MIX-WHT-M' },
      { id: 'v-wht-l', name: 'সাদা · L', attributes: { রং: 'সাদা', সাইজ: 'L' }, color: 'সাদা', size: 'L', stock: null, sku: 'KX-MIX-WHT-L' },
    ],
    rating: 5,
    reviewsCount: 0,
  };

  // Untracked কালো · M -> always available, effectiveTrackedStock is null
  const blkM = findMatchingProductVariant(mixedProduct, { রং: 'কালো', সাইজ: 'M' });
  assert.equal(blkM.isMatchedVariantUntracked, true);
  assert.equal(blkM.effectiveTrackedStock, null);
  assert.equal(blkM.isMatchedVariantUnavailable, false);
  assert.equal(isVariantChoiceOutOfStock(mixedProduct, 'সাইজ', 'M', { রং: 'কালো' }), false);
  assert.equal(resolveVariantStockForProduct(mixedProduct, { variantId: 'v-blk-m' }), null);

  // Tracked 0 সাদা · M -> ONLY this combo is unavailable
  const whtM = findMatchingProductVariant(mixedProduct, { রং: 'সাদা', সাইজ: 'M' });
  assert.equal(whtM.isMatchedVariantUntracked, false);
  assert.equal(whtM.effectiveTrackedStock, 0);
  assert.equal(whtM.isMatchedVariantUnavailable, true);
  assert.equal(isVariantChoiceOutOfStock(mixedProduct, 'সাইজ', 'M', { রং: 'সাদা' }), true);
  // Sibling সাদা · L (untracked) stays available, so colour সাদা chip is NOT greyed out
  assert.equal(isVariantChoiceOutOfStock(mixedProduct, 'সাইজ', 'L', { রং: 'সাদা' }), false);
  assert.equal(isVariantChoiceOutOfStock(mixedProduct, 'রং', 'সাদা', {}), false);

  // Placing an order for untracked কালো · M must NOT decrement it into 0 or emit lowStockCrossings
  const untrackedOrder: Order = {
    id: 'ORD-UNTRACKED-1',
    customerName: 'Buyer',
    customerMobile: '01711000000',
    deliveryAddress: 'Dhaka',
    items: [
      {
        productId: mixedProduct.id,
        productName: mixedProduct.name,
        quantity: 3,
        price: 890,
        variantId: 'v-blk-m',
        variant: 'কালো · M',
        selectedColor: 'কালো',
        selectedSize: 'M',
      },
    ],
    totalAmount: 2670,
    deliveryCharge: 0,
    orderStatus: 'Pending',
    paymentMethod: 'COD',
    paymentStatus: 'Unpaid',
    createdAt: new Date().toISOString(),
  };
  const untrackedRes = applyOrderPlacementStockDeduction({
    order: untrackedOrder,
    products: [mixedProduct],
    nowISO: new Date().toISOString(),
  });
  assert.equal(untrackedRes.updatedProducts.length, 0, 'Untracked variant order must not rewrite product stock');
  assert.equal(untrackedRes.lowStockCrossings.length, 0, 'Untracked variant must never fire low-stock alert');

  // Direct delta helper also leaves untracked variant untouched
  const afterDirectDelta = applyVariantStockDeltaToProduct(mixedProduct, -5, { variantId: 'v-blk-m' });
  assert.equal(afterDirectDelta.variants![0].stock, null);

  // Tracked কালো · L (stock 2) decrements to 0 on qty 2 order -> now ONLY কালো · L becomes unavailable
  const trackedOrder: Order = {
    ...untrackedOrder,
    id: 'ORD-TRACKED-1',
    items: [
      {
        productId: mixedProduct.id,
        productName: mixedProduct.name,
        quantity: 2,
        price: 890,
        variantId: 'v-blk-l',
        variant: 'কালো · L',
        selectedColor: 'কালো',
        selectedSize: 'L',
      },
    ],
  };
  const trackedRes = applyOrderPlacementStockDeduction({
    order: trackedOrder,
    products: [mixedProduct],
    nowISO: new Date().toISOString(),
  });
  assert.equal(trackedRes.updatedProducts.length, 1);
  const updatedProd = trackedRes.updatedProducts[0];
  assert.equal(updatedProd.variants![1].stock, 0);
  assert.equal(updatedProd.variants![0].stock, null, 'Untracked sibling stays null');
  assert.equal(isVariantChoiceOutOfStock(updatedProd, 'সাইজ', 'L', { রং: 'কালো' }), true);
  assert.equal(isVariantChoiceOutOfStock(updatedProd, 'সাইজ', 'M', { রং: 'কালো' }), false);
  // Product still orderable because untracked variants exist!
  assert.equal(getProductStockStatus(updatedProd), 'in_stock');
});

test('Rule 7: Per-variation and whole-product manual stock-out toggles ("স্টক আউট দেখান")', () => {
  const prod: Product = {
    id: 'prod-manual-1',
    name: 'Manual Toggle Kurti',
    category: 'Fashion',
    brand: 'KenaX',
    price: 1200,
    originalPrice: 1500,
    stock: 20,
    sku: 'KX-MAN',
    images: ['https://cdn.test/kurti.jpg'],
    description: '<p>Kurti</p>',
    productType: 'own',
    variationAxes: [
      { typeId: 'vt-color', typeName: 'রং', kind: 'color', values: [{ label: 'নীল' }] },
      { typeId: 'vt-size', typeName: 'সাইজ', kind: 'text', values: [{ label: 'M' }, { label: 'L' }, { label: 'XL' }] },
    ],
    variants: [
      // Untracked + manualOutOfStock = true
      { id: 'm-1', name: 'নীল · M', attributes: { রং: 'নীল', সাইজ: 'M' }, color: 'নীল', size: 'M', stock: null, manualOutOfStock: true, sku: 'KX-MAN-M' },
      // Tracked 20 + manualOutOfStock = true
      { id: 'm-2', name: 'নীল · L', attributes: { রং: 'নীল', সাইজ: 'L' }, color: 'নীল', size: 'L', stock: 20, manualOutOfStock: true, sku: 'KX-MAN-L' },
      // Untracked + manualOutOfStock = false
      { id: 'm-3', name: 'নীল · XL', attributes: { রং: 'নীল', সাইজ: 'XL' }, color: 'নীল', size: 'XL', stock: null, manualOutOfStock: false, sku: 'KX-MAN-XL' },
    ],
    rating: 5,
    reviewsCount: 0,
  };

  // M (untracked + manual toggle ON) -> unavailable
  assert.equal(isVariantChoiceOutOfStock(prod, 'সাইজ', 'M', { রং: 'নীল' }), true);
  assert.equal(findMatchingProductVariant(prod, { রং: 'নীল', সাইজ: 'M' }).isMatchedVariantUnavailable, true);
  assert.equal(resolveVariantStockForProduct(prod, { variantId: 'm-1' }), 0);

  // L (tracked 20 + manual toggle ON) -> unavailable even though stock is 20
  assert.equal(isVariantChoiceOutOfStock(prod, 'সাইজ', 'L', { রং: 'নীল' }), true);
  assert.equal(findMatchingProductVariant(prod, { রং: 'নীল', সাইজ: 'L' }).isMatchedVariantUnavailable, true);
  assert.equal(resolveVariantStockForProduct(prod, { variantId: 'm-2' }), 0);

  // XL (untracked + toggle OFF) -> stays orderable!
  assert.equal(isVariantChoiceOutOfStock(prod, 'সাইজ', 'XL', { রং: 'নীল' }), false);
  assert.equal(findMatchingProductVariant(prod, { রং: 'নীল', সাইজ: 'XL' }).isMatchedVariantUnavailable, false);
  assert.equal(getProductStockStatus(prod), 'in_stock');

  // Whole-product manualOutOfStock toggle ON -> ENTIRE product + every combo unavailable
  const wholeOut: Product = { ...prod, manualOutOfStock: true };
  assert.equal(getProductStockStatus(wholeOut), 'out_of_stock');
  assert.equal(isVariantChoiceOutOfStock(wholeOut, 'সাইজ', 'XL', { রং: 'নীল' }), true);
  assert.equal(findMatchingProductVariant(wholeOut, { রং: 'নীল', সাইজ: 'XL' }).isMatchedVariantUnavailable, true);
  assert.equal(resolveVariantStockForProduct(wholeOut, { variantId: 'm-3' }), 0);
});

test('Rule 4: Storefront NEVER leaks stock count numbers to customers', () => {
  const msgZero = formatStorefrontUnavailableMessage(true);
  const msgCap = formatStorefrontUnavailableMessage(false);
  assert.equal(/\d|[০-৯]/.test(msgZero), false, 'Unavailable message must contain zero digits');
  assert.equal(/\d|[০-৯]/.test(msgCap), false, 'Limit message must contain zero digits');

  const productPageSrc = readFile('src/components/ProductPageView.tsx');
  assert.equal(productPageSrc.includes('ইন স্টক:'), false, 'ProductPageView must not render "ইন স্টক: Xটি"');
  assert.equal(productPageSrc.includes('Only ${'), false, 'ProductPageView must not render "Only X left"');
  assert.equal(productPageSrc.includes('মাত্র ${'), false, 'ProductPageView must not render "মাত্র Xটি বাকি"');

  const productCardSrc = readFile('src/components/ProductCard.tsx');
  assert.equal(productCardSrc.includes('মাত্র ${'), false, 'ProductCard must not render "মাত্র Xটি বাকি"');
  assert.equal(productCardSrc.includes('Only ${'), false, 'ProductCard must not render "Only X left"');

  const landingSrc = readFile('src/components/ProductLandingPageView.tsx');
  assert.equal(landingSrc.includes('মাত্র ${'), false, 'ProductLandingPageView must not render stock counts');

  const cartSrc = readFile('src/components/CartDrawer.tsx');
  assert.equal(cartSrc.includes('formatInsufficientStockMessage'), false, 'CartDrawer must use numberless storefront message');

  const checkoutSrc = readFile('src/components/CheckoutModal.tsx');
  assert.equal(checkoutSrc.includes('formatInsufficientStockMessage'), false, 'CheckoutModal must use numberless storefront message');
});

test('Rule 6: Admin inventory marks untracked products as "untracked" (never out/low/unverified) and skips alerts', () => {
  const untrackedProduct: Product = {
    id: 'prod-inv-untracked',
    name: 'Untracked Abaya',
    category: 'Fashion',
    brand: 'KenaX',
    price: 1850,
    originalPrice: 2100,
    stock: 0,
    sku: 'KX-ABY',
    images: ['https://cdn.test/abaya.jpg'],
    description: '<p>Abaya</p>',
    productType: 'own',
    variants: [
      { id: 'a1', name: 'কালো · 52', stock: null, sku: 'KX-ABY-52' },
      { id: 'a2', name: 'কালো · 54', stock: null, sku: 'KX-ABY-54' },
    ],
    rating: 5,
    reviewsCount: 0,
  };

  assert.equal(isVariantStockTracked(untrackedProduct.variants![0]), false);
  const ds = buildInventoryDataset([untrackedProduct], [], []);
  assert.equal(ds.rows.length, 1);
  assert.equal(ds.rows[0].isUntracked, true);
  assert.equal(ds.rows[0].status, 'untracked');
  assert.equal(ds.rows[0].isUnverified, false);
  assert.equal(ds.outCount, 0, 'Untracked product must NEVER count as out-of-stock');
  assert.equal(ds.lowCount, 0, 'Untracked product must NEVER count as low-stock');
  assert.equal(ds.unverifiedSkuCount, 0, 'Untracked product must NEVER flag as unverified 999');
  assert.equal(ds.watchlistRows.length, 0, 'Untracked product must be skipped from low-stock watchlist');
});

test('Rule 5: Placeholder 999/1000 audit reports exact counts without mutating existing products', () => {
  const report = countPlaceholderStockProducts(INITIAL_PRODUCTS);
  assert.equal(report.totalProductsWithPlaceholder, 6, 'Bundled INITIAL_PRODUCTS has 6 product-level 999 placeholders');
  assert.equal(report.variantLevelProductCount, 0, 'Bundled INITIAL_PRODUCTS has 0 variation-level 999/1000 placeholders');
  assert.equal(report.totalPlaceholderVariants, 0);
  assert.equal(report.productLevelCount, 6);

  const serverJson = JSON.parse(readFile('data/server_products.json')) as Product[];
  const serverReport = countPlaceholderStockProducts(serverJson);
  assert.equal(serverReport.totalProductsWithPlaceholder, 5, 'data/server_products.json has 5 untouched 999 placeholder products');
});

test('Rule 9: Live preview switches image per colour and falls back cleanly to default image when colour has no image', () => {
  const previewForm = {
    images: ['https://cdn.test/default.jpg', 'https://cdn.test/alt.jpg'],
    variationAxes: [
      {
        typeId: 'vt-color',
        typeName: 'রং',
        kind: 'color' as const,
        values: [
          { label: 'কালো', labelBn: 'কালো', labelEn: 'Black', colorHex: '#111827', imageUrl: 'https://cdn.test/black.jpg' },
          { label: 'সাদা', labelBn: 'সাদা', labelEn: 'White', colorHex: '#FFFFFF', imageUrl: 'https://cdn.test/white.jpg' },
          { label: 'লাল', labelBn: 'লাল', labelEn: 'Red', colorHex: '#DC2626' },
        ],
      },
      {
        typeId: 'vt-size',
        typeName: 'সাইজ',
        kind: 'text' as const,
        values: [{ label: 'M' }, { label: 'L' }],
      },
    ],
    variants: [
      { id: 'v1', label: 'কালো · M', attributes: { রং: 'কালো', সাইজ: 'M' }, stock: '', priceOverride: '', sku: 'KX-1' },
      { id: 'v2', label: 'সাদা · M', attributes: { রং: 'সাদা', সাইজ: 'M' }, stock: '', priceOverride: '', sku: 'KX-2' },
      { id: 'v3', label: 'লাল · M', attributes: { রং: 'লাল', সাইজ: 'M' }, stock: '', priceOverride: '', sku: 'KX-3' },
    ],
  };

  assert.equal(
    resolveLivePreviewMainImage(previewForm, { রং: 'কালো', সাইজ: 'M' }),
    'https://cdn.test/black.jpg'
  );
  assert.equal(
    resolveLivePreviewMainImage(previewForm, { রং: 'সাদা', সাইজ: 'M' }),
    'https://cdn.test/white.jpg'
  );
  assert.equal(
    resolveLivePreviewMainImage(previewForm, { রং: 'লাল', সাইজ: 'M' }),
    'https://cdn.test/default.jpg',
    'Colour without an assigned image must cleanly fall back to default product image'
  );
});

test('Rule 10: Storefront product page & cards show uniform "ইন স্টক" label (never counts) and "স্টক আউট" when unavailable', () => {
  const pageSrc = readFile('src/components/ProductPageView.tsx');
  assert.ok(pageSrc.includes("t('ইন স্টক', 'In Stock')"), 'ProductPageView must render uniform ইন স্টক label');
  assert.equal(pageSrc.includes("t('স্টকে নেই', 'Out of Stock')"), false, 'ProductPageView should use consistent স্টক আউট label');

  const cardSrc = readFile('src/components/ProductCard.tsx');
  assert.ok(cardSrc.includes("t('ইন স্টক', 'In Stock')"), 'ProductCard must render uniform ইন স্টক label');
  assert.equal(cardSrc.includes("t('স্টকে নেই', 'Out of Stock')"), false, 'ProductCard should use consistent স্টক আউট label');
});

test('Rule 11: Rich text description (with table) survives publish -> edit -> save unchanged, safe draft merge, and empty-overwrite guard', () => {
  const richDescWithTable =
    '<p>প্রিমিয়াম কটন পাঞ্জাবি — আরামদায়ক এবং টেকসই।</p><table><thead><tr><th>সাইজ</th><th>বুক</th></tr></thead><tbody><tr><td>M</td><td>৪০ ইঞ্চি</td></tr><tr><td>L</td><td>৪২ ইঞ্চি</td></tr></tbody></table>';

  // 1. Publish a product with text + table
  const baseForm = createInitialFormState({
    editingProduct: null,
    categories: [],
    existingProducts: [],
    defaultLowStockThreshold: 5,
    variantTypes: DEFAULT_VARIANT_TYPES,
  });
  const published = buildProductPayload({
    form: {
      ...baseForm,
      banglaName: 'টেস্ট পাঞ্জাবি',
      category: 'Fashion',
      price: '1290',
      sku: 'KX-DESC-1',
      images: ['https://cdn.test/p.jpg'],
      descriptionHtml: richDescWithTable,
      descriptionTouched: true,
    },
    editingProduct: null,
    targetStatus: 'published',
    canManageCostPrice: true,
    existingProducts: [],
  });
  assert.ok(published.description.includes('<table>'), 'Published product keeps table HTML');
  assert.ok(published.description.includes('৪০ ইঞ্চি'), 'Published product keeps Bangla table content');

  // 2. Reopen in Edit Product -> description loads fully into form state
  const reopenedForm = createInitialFormState({
    editingProduct: published,
    categories: [],
    existingProducts: [published],
    defaultLowStockThreshold: 5,
    variantTypes: DEFAULT_VARIANT_TYPES,
  });
  assert.equal(reopenedForm.descriptionHtml, published.description);
  assert.equal(reopenedForm.descriptionTouched, false);

  // 3. Save untouched -> description round-trips byte-identical
  const savedUntouched = buildProductPayload({
    form: reopenedForm,
    editingProduct: published,
    targetStatus: 'published',
    canManageCostPrice: true,
    existingProducts: [published],
  });
  assert.equal(savedUntouched.description, published.description);

  // 4. Stale/empty autosave draft NEVER overwrites saved description
  const staleEmptyDraft = {
    ...reopenedForm,
    descriptionHtml: '',
    descriptionTouched: true,
  };
  const mergedDraft = mergeSafeDraftWithSavedProduct(staleEmptyDraft, published);
  assert.equal(mergedDraft.descriptionHtml, published.description);

  // 5. Empty editor state NEVER saves over non-empty stored description without explicit confirmation
  const blockedEmptySave = buildProductPayload({
    form: staleEmptyDraft,
    editingProduct: published,
    targetStatus: 'draft',
    canManageCostPrice: true,
    existingProducts: [published],
    allowEmptyDescriptionOverwrite: false,
  });
  assert.equal(
    blockedEmptySave.description,
    published.description,
    'Empty description must NEVER silently overwrite a non-empty stored description'
  );

  // 6. Explicit owner confirmation allows clearing when intended
  const confirmedEmptySave = buildProductPayload({
    form: staleEmptyDraft,
    editingProduct: published,
    targetStatus: 'draft',
    canManageCostPrice: true,
    existingProducts: [published],
    allowEmptyDescriptionOverwrite: true,
  });
  assert.equal(confirmedEmptySave.description, '');

  // 7. RichTextEditor initializes lastEmittedRef as null so mount ALWAYS hydrates DOM
  const rteSrc = readFile('src/components/admin/products/RichTextEditor.tsx');
  assert.ok(
    rteSrc.includes('useRef<string | null>(null)'),
    'RichTextEditor must initialize lastEmittedRef as null so initial mount hydrates DOM'
  );
});

test('Part 2: Zero duplicate plus icons across ALL admin files & InlineSupplierPicker has dual actions + mobile bottom-sheet', () => {
  function walkTsx(dir: string): string[] {
    let out: string[] = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) out = out.concat(walkTsx(p));
      else if (p.endsWith('.tsx')) out.push(p);
    }
    return out;
  }

  const adminFiles = [
    ...walkTsx(path.resolve(process.cwd(), 'src/components/admin')),
    path.resolve(process.cwd(), 'src/components/AdminPortal.tsx'),
  ];
  const duplicates: string[] = [];
  for (const absPath of adminFiles) {
    const lines = fs.readFileSync(absPath, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (/<Plus\b/.test(lines[i])) {
        const win = lines.slice(i, Math.min(lines.length, i + 8)).join('\n');
        const beforeClose = win.split(/<\/(button|a)/)[0];
        if (/(>|\?|:)\s*['"`]?\s*\+\s*\S/.test(beforeClose)) {
          duplicates.push(`${path.relative(process.cwd(), absPath)}:${i + 1}`);
        }
      }
    }
  }
  assert.deepEqual(duplicates, [], `Duplicate plus icons found: ${duplicates.join(', ')}`);

  const pickerSrc = readFile('src/components/admin/products/InlineSupplierPicker.tsx');
  assert.ok(pickerSrc.includes('নতুন সাপ্লায়ার যোগ করুন'), 'Inline add action present');
  assert.ok(pickerSrc.includes('সাপ্লায়ার পেজে যান'), 'Suppliers page link action present');
  assert.ok(pickerSrc.includes('items-end sm:items-center'), 'Mobile 375px bottom-sheet layout present');
});
