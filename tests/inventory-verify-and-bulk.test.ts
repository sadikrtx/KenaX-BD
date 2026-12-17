import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Product } from '../src/types/index.ts';
import {
  buildInventoryDataset,
  formatStockChangeSummary,
  groupInventoryVariantsByColor,
  isUnverifiedStock,
} from '../src/utils/inventoryEngine.ts';
import { isPlaceholderStock999 } from '../src/utils/catalogueSanitizer.ts';
import {
  buildProductPayload,
  createInitialFormState,
} from '../src/components/admin/products/productEditorPayload.ts';
import {
  buildBulkCategoryUpdates,
  buildBulkManualStockOutUpdates,
  buildBulkPreOrderUpdates,
  buildBulkStockAdjustUpdates,
  buildBulkSupplierUpdates,
  buildBulkUndoUpdates,
  buildBulkVerifyUpdates,
} from '../src/components/admin/inventory/inventoryBulkEngine.ts';

const baseProduct = (overrides: Partial<Product> = {}): Product => ({
  id: 'prod-inv-1',
  name: 'পোলো টি-শার্ট',
  category: 'Men Fashion',
  brand: 'KenaX',
  price: 890,
  originalPrice: 1100,
  stock: 999,
  sku: 'KX-POLO-1',
  images: ['https://example.com/polo.jpg'],
  description: '<p>Test description</p>',
  productType: 'own',
  rating: 5,
  reviewsCount: 0,
  ...overrides,
});

test('Part 4: Explicit stockVerified persists — verifying 999 keeps 999 and clears unverified badge immediately; 2000/20000 never suspicious', () => {
  // Legacy seed product with 999 and no stockVerified flag -> flagged for initial verify
  const legacySeed = baseProduct({ id: 'seed-999', stock: 999 });
  assert.equal(isUnverifiedStock(legacySeed), true);
  assert.equal(isPlaceholderStock999(legacySeed), true);

  // Confirming without changing quantity -> stays 999 AND verified badge disappears immediately
  const verifiedKeep999: Product = {
    ...legacySeed,
    stock: 999,
    stockVerified: true,
    stockVerifiedAt: '2026-12-14T10:00:00.000Z',
    stockVerifiedBy: 'Owner',
  };
  assert.equal(verifiedKeep999.stock, 999);
  assert.equal(isUnverifiedStock(verifiedKeep999), false);
  assert.equal(isPlaceholderStock999(verifiedKeep999), false);

  const dsAfterVerify = buildInventoryDataset([verifiedKeep999], [], []);
  assert.equal(dsAfterVerify.unverifiedSkuCount, 0);
  assert.equal(dsAfterVerify.rows[0].isUnverified, false);
  assert.equal(dsAfterVerify.rows[0].physical, 999);
  assert.equal(dsAfterVerify.rows[0].status, 'healthy');

  // Large stock values (2000, 20000) are NEVER treated as suspicious by size alone
  const large2000 = baseProduct({ id: 'large-2k', stock: 2000 });
  const large20000 = baseProduct({ id: 'large-20k', stock: 20000 });
  assert.equal(isUnverifiedStock(large2000), false);
  assert.equal(isUnverifiedStock(large20000), false);

  // New product with owner-typed stock (even 999 or 20000) is verified by default
  const form = createInitialFormState({
    editingProduct: null,
    duplicateSource: null,
    categories: [],
    existingProducts: [],
    defaultLowStockThreshold: 5,
  });
  form.englishName = 'নতুন পাঞ্জাবি';
  form.category = 'Men Fashion';
  form.price = '1450';
  form.stock = '999';
  const builtNew = buildProductPayload({
    form,
    targetStatus: 'published',
    editingProduct: null,
    duplicateSource: null,
    existingProducts: [],
    defaultSupplierPreFill: null,
    suppliers: [],
    sourcingLocations: [],
    canManageCostPrice: true,
    nowIso: '2026-12-14T10:00:00.000Z',
  });
  assert.equal(builtNew.stock, 999);
  assert.equal(builtNew.stockVerified, true);
  assert.equal(isUnverifiedStock(builtNew), false);
});

test('Part 4: Clear Bangla & English stock change summary ("আগে ৯৯৯ → পরে ১০০০ · পরিবর্তন +১")', () => {
  assert.equal(formatStockChangeSummary(999, 999, true), 'আগে ৯৯৯ → পরে ৯৯৯ · পরিবর্তন ০');
  assert.equal(formatStockChangeSummary(999, 1000, true), 'আগে ৯৯৯ → পরে ১০০০ · পরিবর্তন +১');
  assert.equal(formatStockChangeSummary(999, 990, true), 'আগে ৯৯৯ → পরে ৯৯০ · পরিবর্তন -৯');
  assert.equal(formatStockChangeSummary(999, 20000, true), 'আগে ৯৯৯ → পরে ২০০০০ · পরিবর্তন +১৯০০১');
  assert.equal(formatStockChangeSummary(999, 1000, false), 'Before 999 → After 1000 · Change +1');
});

test('Part 4 & 5: Bulk verify preserves quantities unless edited, and typed count is exact final stock', () => {
  const p1 = baseProduct({ id: 'p1', stock: 999 });
  const p2 = baseProduct({ id: 'p2', stock: 999 });

  // p1 untouched (keeps 999), p2 edited to 1000 (final stock MUST be 1000, NOT 1000 - 999)
  const updates = buildBulkVerifyUpdates(
    [p1, p2],
    { p2: 1000 },
    'ফিজিক্যাল কাউন্ট সম্পন্ন',
    'Sadik',
    '2026-12-14T10:05:00.000Z'
  );

  assert.equal(updates.length, 2);
  assert.equal(updates[0].nextProduct.stock, 999);
  assert.equal(updates[0].nextProduct.stockVerified, true);
  assert.equal(updates[0].log.quantityChanged, 0);
  assert.equal(updates[0].log.isVerification, true);
  assert.equal(isUnverifiedStock(updates[0].nextProduct), false);

  assert.equal(updates[1].nextProduct.stock, 1000);
  assert.equal(updates[1].nextProduct.stockVerified, true);
  assert.equal(updates[1].log.previousStock, 999);
  assert.equal(updates[1].log.newStock, 1000);
  assert.equal(updates[1].log.quantityChanged, 1);
  assert.equal(isUnverifiedStock(updates[1].nextProduct), false);
});

test('Part 5: All bulk actions (stock set/add/subtract, stock-out, pre-order, category, supplier) + safe Undo produce accurate updates & history logs', () => {
  const p1 = baseProduct({ id: 'b1', stock: 25, category: 'Old Cat', stockVerified: true });
  const p2 = baseProduct({ id: 'b2', stock: 5, category: 'Old Cat', stockVerified: true });

  // 1) Stock add / subtract / set
  const added = buildBulkStockAdjustUpdates([p1, p2], 'add', 10, 'নতুন লট', 'Owner');
  assert.equal(added[0].nextProduct.stock, 35);
  assert.equal(added[1].nextProduct.stock, 15);
  assert.equal(added[0].log.quantityChanged, 10);

  const subtracted = buildBulkStockAdjustUpdates([p1, p2], 'subtract', 8, 'ক্ষতিগ্রস্ত বাদ', 'Owner');
  assert.equal(subtracted[0].nextProduct.stock, 17);
  assert.equal(subtracted[1].nextProduct.stock, 0); // clamped at 0

  const setExact = buildBulkStockAdjustUpdates([p1, p2], 'set', 100, 'অডিট সেট', 'Owner');
  assert.equal(setExact[0].nextProduct.stock, 100);
  assert.equal(setExact[1].nextProduct.stock, 100);

  // 3) Bulk manual stock-out ON & OFF
  const outOn = buildBulkManualStockOutUpdates([p1, p2], true, 'সাময়িক বন্ধ');
  assert.equal(outOn[0].nextProduct.manualOutOfStock, true);
  assert.equal(outOn[0].nextProduct.stockStatus, 'out_of_stock');

  const outOff = buildBulkManualStockOutUpdates([outOn[0].nextProduct], false, 'আবার চালু');
  assert.equal(outOff[0].nextProduct.manualOutOfStock, undefined);
  assert.equal(outOff[0].nextProduct.stockStatus, 'in_stock');

  // 4) Bulk pre-order ON (with optional date) & OFF
  const preOn = buildBulkPreOrderUpdates([p1], true, '2026-12-25', 'ঈদ ব্যাচ');
  assert.equal(preOn[0].nextProduct.isPreOrder, true);
  assert.equal(preOn[0].nextProduct.preOrderDate, '2026-12-25');

  const preOff = buildBulkPreOrderUpdates([preOn[0].nextProduct], false, '', 'রেগুলার');
  assert.equal(preOff[0].nextProduct.isPreOrder, false);
  assert.equal(preOff[0].nextProduct.preOrderDate, undefined);

  // 5a) Bulk category change
  const catUpdated = buildBulkCategoryUpdates([p1, p2], 'Winter Collection', 'winter-collection', 'রিব্র্যান্ড');
  assert.equal(catUpdated[0].nextProduct.category, 'Winter Collection');
  assert.equal((catUpdated[0].nextProduct as any).categorySlug, 'winter-collection');

  // 5b) Bulk supplier assign
  const supUpdated = buildBulkSupplierUpdates([p1], { id: 'sup-1', name: 'Dhaka Tex' }, 'সাপ্লায়ার আপডেট');
  assert.equal(supUpdated[0].nextProduct.supplierId, 'sup-1');
  assert.equal(supUpdated[0].nextProduct.supplierName, 'Dhaka Tex');
  assert.equal(supUpdated[0].log.supplierId, 'sup-1');

  // Safe Undo restores exact previous state & writes revert history log
  const undone = buildBulkUndoUpdates(setExact, 'স্টক সেট (১০০)');
  assert.equal(undone[0].nextProduct.stock, 25);
  assert.equal(undone[1].nextProduct.stock, 5);
  assert.ok(undone[0].log.reason.includes('Undo'));
});

test('Part 5: Variant expand groups variants cleanly by colour with size chips & subtotals', () => {
  const prod = baseProduct({
    id: 'var-prod',
    colors: [
      { name: 'কালো', nameBn: 'কালো', nameEn: 'Black', hexCode: '#111111' },
      { name: 'সাদা', nameBn: 'সাদা', nameEn: 'White', hexCode: '#FFFFFF' },
    ],
    variants: [
      { id: 'v1', name: 'কালো / M', color: 'কালো', size: 'M', stock: 12, sku: 'KX-BM' },
      { id: 'v2', name: 'কালো / L', color: 'কালো', size: 'L', stock: 8, sku: 'KX-BL' },
      { id: 'v3', name: 'সাদা / M', color: 'সাদা', size: 'M', stock: null, sku: 'KX-WM' },
      { id: 'v4', name: 'সাদা / XL', color: 'সাদা', size: 'XL', stock: null, manualOutOfStock: true, sku: 'KX-WXL' },
    ],
  });

  const groups = groupInventoryVariantsByColor(prod, prod.variants!, true);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].colorLabel, 'কালো');
  assert.equal(groups[0].colorHex, '#111111');
  assert.equal(groups[0].trackedTotal, 20);
  assert.deepEqual(
    groups[0].items.map((i) => i.sizeLabel),
    ['M', 'L']
  );

  assert.equal(groups[1].colorLabel, 'সাদা');
  assert.equal(groups[1].trackedTotal, null); // all untracked
  assert.equal(groups[1].outCount, 1); // XL manualOutOfStock
});

test('Part 5 UI Audit: InventoryWorkspace wires universal checkboxes, shift-select, bulk bar, undo toast, and ExpandedVariantPanel', () => {
  const wsPath = path.resolve(process.cwd(), 'src/components/admin/inventory/InventoryWorkspace.tsx');
  const src = fs.readFileSync(wsPath, 'utf8');
  assert.ok(src.includes('InventoryBulkActionBar'), 'InventoryBulkActionBar rendered');
  assert.ok(src.includes('QuickVerifyStockModal'), 'QuickVerifyStockModal rendered');
  assert.ok(src.includes('ExpandedVariantPanel'), 'ExpandedVariantPanel rendered');
  assert.ok(src.includes('shiftKey'), 'Shift-select range support present');
  assert.ok(src.includes('inventory-bulk-undo-toast'), 'Bulk Undo toast present');
  assert.ok(src.includes('kenax-inventory-selected'), 'Selected CSV export present');
});
