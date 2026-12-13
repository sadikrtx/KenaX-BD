import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Order, Product } from '../src/types/index.ts';
import {
  applyVariantStockDeltaToProduct,
  formatInsufficientStockMessage,
  getProductStockStatus,
  getProductTotalStock,
  getStockStatusInfo,
  isPlaceholderStock999,
  reconcileProductStockFields,
  repairProductStockSingleSource,
  resolveVariantStockForProduct,
  runCatalogStockSingleSourceRepair,
} from '../src/utils/stockUtils.ts';
import {
  findMatchingProductVariant,
  isVariantChoiceOutOfStock,
} from '../src/utils/variantSystem.ts';
import {
  formatLiveStockLabel,
  resolveLiveProductAnswer,
} from '../src/lib/chatBotBrainEngine.ts';
import {
  applyOrderPlacementStockDeduction,
  evaluateOrderStockTransition,
} from '../src/utils/inventoryLifecycle.ts';
import { resolveCartItemMaxStock } from '../src/utils/deliveryZoneHelper.ts';

function readJsonProducts(relPath: string): Product[] {
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), relPath), 'utf-8')) as Product[];
}

const serverProducts = readJsonProducts('data/server_products.json');
const previewProducts = readJsonProducts('data/preview_server_products.json');

// -----------------------------------------------------------------------------
// CHECK 1: Golap Gown Three Piece (100 across variants) — synced everywhere
// -----------------------------------------------------------------------------
const golap = serverProducts.find((p) => p.id === 'prod-1789353178884');
assert.ok(golap, 'Golap Gown Three Piece must exist in catalog');
assert.ok((golap.variants?.length || 0) === 15, 'Golap Gown Three Piece must have 15 variants (3 colors x 5 sizes)');
assert.equal(getProductTotalStock(golap), 100, 'Total stock must equal sum of all variant stocks (100)');
assert.equal(golap.stock, 100, 'Reconciled product.stock must equal 100');
assert.equal(getProductStockStatus(golap), 'in_stock', 'Stock status must be in_stock');
assert.equal(getStockStatusInfo(getProductStockStatus(golap)).labelBn, 'ইন স্টক');
assert.equal(isPlaceholderStock999(golap), false, '100-stock product is not a 999 placeholder');

const golapMaroonM = findMatchingProductVariant(golap, { রং: 'Maroon', সাইজ: 'M' });
assert.ok(golapMaroonM.matchedVariant, 'Should match Maroon · M variant on Golap Gown');
assert.ok(golapMaroonM.effectiveStock > 0, 'Matched variant stock must be > 0');
assert.equal(
  resolveVariantStockForProduct(golap, {
    variantId: golapMaroonM.matchedVariant!.id,
    variant: golapMaroonM.matchedVariant!.name,
    selectedColor: 'Maroon',
    selectedSize: 'M',
  }),
  golapMaroonM.effectiveStock,
  'Storefront variant resolver and variantSystem must return identical stock'
);

// -----------------------------------------------------------------------------
// CHECK 2: Edit variant stock to 5 -> storefront reads 5, >5 gives exact Bangla error
// -----------------------------------------------------------------------------
const golapEdited: Product = reconcileProductStockFields({
  ...golap,
  variants: golap.variants!.map((v, idx) => (idx === 0 ? { ...v, stock: 5 } : v)),
});
const firstVar = golapEdited.variants![0];
const firstVarMax = resolveVariantStockForProduct(golapEdited, {
  variantId: firstVar.id,
  variant: firstVar.name,
  selectedColor: firstVar.color,
  selectedSize: firstVar.size,
});
assert.equal(firstVarMax, 5, 'Editing variant stock to 5 must immediately reflect as 5 on storefront');
assert.equal(
  resolveCartItemMaxStock(
    { productId: golapEdited.id, variantId: firstVar.id, variant: firstVar.name },
    [golapEdited]
  ),
  5,
  'Cart item max stock resolver must read exact variant stock 5'
);
assert.equal(
  formatInsufficientStockMessage(firstVarMax!),
  'দুঃখিত, এই অপশনে মাত্র ৫টি আছে',
  'Requesting >5 must produce the exact required Bangla validation message'
);

// -----------------------------------------------------------------------------
// CHECK 3: Variant A = 0, Variant B = 10 -> A disabled ("স্টকে নেই"), B buyable, total 10
// -----------------------------------------------------------------------------
const splitProduct: Product = reconcileProductStockFields({
  ...golap,
  id: 'test-split-prod',
  variants: [
    { id: 'v-a', name: 'Red · M', color: 'Red', size: 'M', stock: 0, sku: 'T-A' },
    { id: 'v-b', name: 'Blue · M', color: 'Blue', size: 'M', stock: 10, sku: 'T-B' },
  ],
  variationAxes: [
    {
      typeId: 'vt-color',
      typeName: 'রং',
      kind: 'color',
      values: [{ label: 'Red' }, { label: 'Blue' }],
    },
    {
      typeId: 'vt-size',
      typeName: 'সাইজ',
      kind: 'text',
      values: [{ label: 'M' }],
    },
  ],
});
assert.equal(getProductTotalStock(splitProduct), 10, 'Product total must equal sum (0 + 10 = 10)');
assert.equal(getProductStockStatus(splitProduct), 'in_stock', 'Product total > 0 must remain ইন স্টক');
assert.equal(
  isVariantChoiceOutOfStock(splitProduct, 'রং', 'Red', { সাইজ: 'M' }),
  true,
  '0-stock Variant A must be marked out of stock (স্টকে নেই)'
);
assert.equal(
  isVariantChoiceOutOfStock(splitProduct, 'রং', 'Blue', { সাইজ: 'M' }),
  false,
  '10-stock Variant B must remain buyable'
);
assert.equal(
  resolveVariantStockForProduct(splitProduct, { selectedColor: 'Red', selectedSize: 'M' }),
  0
);
assert.equal(
  resolveVariantStockForProduct(splitProduct, { selectedColor: 'Blue', selectedSize: 'M' }),
  10
);

// Chatbot stock answer reads the same single-source variant stock
assert.equal(formatLiveStockLabel(splitProduct, false), 'ইন স্টক');
assert.equal(formatLiveStockLabel(splitProduct, true), 'আছে (10 টি)');
const botAnswer = resolveLiveProductAnswer(
  `${splitProduct.name} stock`,
  [splitProduct],
  { showExactStock: true }
);
assert.ok(botAnswer.reply && botAnswer.reply.includes('10'), `Chatbot reply must cite variant sum 10, got: ${botAnswer.reply}`);

// -----------------------------------------------------------------------------
// CHECK 4: Order placement deducts exact variant (-2), Delivered never double-deducts,
// Cancelled/Returned restores (+2) to the exact variant, never drops below 0
// -----------------------------------------------------------------------------
const sampleOrder: Order = {
  id: 'KB-99901',
  customerName: 'Test Customer',
  customerMobile: '01700000000',
  deliveryAddress: 'Dhaka',
  items: [
    {
      productId: splitProduct.id,
      productName: splitProduct.name,
      quantity: 2,
      price: 1200,
      variantId: 'v-b',
      variant: 'Blue · M',
      selectedColor: 'Blue',
      selectedSize: 'M',
    },
  ],
  totalAmount: 2400,
  deliveryCharge: 0,
  orderStatus: 'Pending',
  paymentMethod: 'COD',
  paymentStatus: 'Unpaid',
  createdAt: new Date().toISOString(),
};

const placedTransition = applyOrderPlacementStockDeduction({
  order: sampleOrder,
  products: [splitProduct],
  nowISO: new Date().toISOString(),
});
assert.equal(placedTransition.action, 'deduct_on_order');
assert.equal(placedTransition.orderStockUpdates.stockDeducted, true);
const prodAfterPlacement = placedTransition.updatedProducts[0];
assert.equal(prodAfterPlacement.variants![1].stock, 8, 'Placement deducts 2 from exact variant Blue · M (10 -> 8)');
assert.equal(prodAfterPlacement.variants![0].stock, 0, 'Other variant Red · M stays untouched at 0');
assert.equal(prodAfterPlacement.stock, 8, 'Product total syncs to 8');

// Delivering an already-deducted order must NOT double-deduct
const placedOrderRecord: Order = {
  ...sampleOrder,
  ...placedTransition.orderStockUpdates,
};
const deliveredTransition = evaluateOrderStockTransition({
  existingOrder: placedOrderRecord,
  nextStatus: 'Delivered',
  products: [prodAfterPlacement],
  staffId: 'st-1',
  staffName: 'Admin',
  staffRole: 'admin',
  nowISO: new Date().toISOString(),
});
assert.equal(deliveredTransition.action, 'none', 'Delivered must NEVER double-deduct an already-deducted order');
assert.equal(deliveredTransition.updatedProducts.length, 0);

// Cancelling an already-deducted order restores +2 to the EXACT variant
const cancelTransition = evaluateOrderStockTransition({
  existingOrder: placedOrderRecord,
  nextStatus: 'Cancelled',
  products: [prodAfterPlacement],
  staffId: 'st-1',
  staffName: 'Admin',
  staffRole: 'admin',
  nowISO: new Date().toISOString(),
});
assert.equal(cancelTransition.action, 'restore_on_return');
const prodAfterCancel = cancelTransition.updatedProducts[0];
assert.equal(prodAfterCancel.variants![1].stock, 10, 'Cancelled order restores +2 back to Blue · M (8 -> 10)');
assert.equal(prodAfterCancel.stock, 10);

const afterOrder = applyVariantStockDeltaToProduct(splitProduct, -2, {
  variantId: 'v-b',
  variant: 'Blue · M',
  selectedColor: 'Blue',
  selectedSize: 'M',
});
assert.equal(afterOrder.variants![1].stock, 8, 'Ordered variant Blue · M must drop from 10 to 8');
assert.equal(afterOrder.variants![0].stock, 0, 'Unordered variant Red · M must remain 0');
assert.equal(afterOrder.stock, 8, 'Product total must sync to 8');

// Restore on cancellation/return
const afterCancel = applyVariantStockDeltaToProduct(afterOrder, +2, {
  variantId: 'v-b',
  variant: 'Blue · M',
  selectedColor: 'Blue',
  selectedSize: 'M',
});
assert.equal(afterCancel.variants![1].stock, 10, 'Cancelled/returned order must restore +2 to Blue · M (back to 10)');
assert.equal(afterCancel.stock, 10, 'Product total must restore to 10');

// Clamp never below 0
const clamped = applyVariantStockDeltaToProduct(afterOrder, -50, {
  variantId: 'v-b',
  variant: 'Blue · M',
});
assert.equal(clamped.variants![1].stock, 0, 'Variant stock must clamp at 0 and never go negative');
assert.equal(getProductStockStatus(clamped), 'out_of_stock', '0 total stock must flip status to out_of_stock');

// Typo/Bangla cross-matching on Boys Denim Baggy Joggers ("Lite perple" <-> "Light Purple")
const joggers = serverProducts.find((p) => p.id === 'prod-1789488562719');
assert.ok(joggers, 'Boys Denim Baggy Joggers must exist');
assert.equal(getProductTotalStock(joggers), 99, 'Joggers total stock must be 9+49+41 = 99 (not stale 999)');
assert.equal(
  resolveVariantStockForProduct(joggers, { variant: 'Light Purple' }),
  49,
  'Normalized Light Purple must resolve Lite perple variant stock = 49'
);

// -----------------------------------------------------------------------------
// CHECK 5: Full Catalog Consistency across server & preview JSON stores
// -----------------------------------------------------------------------------
for (const [label, list] of [
  ['data/server_products.json', serverProducts],
  ['data/preview_server_products.json', previewProducts],
] as const) {
  for (const p of list) {
    const computed = getProductTotalStock(p);
    assert.equal(p.stock, computed, `${label} ${p.id}: product.stock (${p.stock}) must equal computed total (${computed})`);
    const status = getProductStockStatus(p);
    if (!p.isPreOrder && p.stockStatus !== 'upcoming') {
      assert.equal(
        status,
        computed > 0 ? 'in_stock' : 'out_of_stock',
        `${label} ${p.id}: computed status must match stock > 0`
      );
      assert.equal(
        p.stockStatus,
        status,
        `${label} ${p.id}: persisted stockStatus (${p.stockStatus}) must never contradict computed status (${status})`
      );
    }
  }
}

// -----------------------------------------------------------------------------
// CHECK 6: 999 Placeholder Preservation + Admin Flag + Storefront Buyability
// -----------------------------------------------------------------------------
const placeholder999Products = serverProducts.filter((p) => isPlaceholderStock999(p));
assert.equal(placeholder999Products.length, 5, 'Should preserve all 5 999 placeholder products untouched');
for (const p999 of placeholder999Products) {
  assert.equal(p999.stock, 999, '999 placeholder must never be auto-changed');
  assert.equal(getProductStockStatus(p999), 'in_stock', '999 placeholder must stay buyable on storefront');
  const resolved = resolveVariantStockForProduct(p999);
  assert.ok(resolved === null || resolved > 0, '999 placeholder must be buyable (>0)');
  const repairRes = repairProductStockSingleSource(p999);
  assert.equal(repairRes.changed, false, 'Repair pass must never auto-modify 999 placeholders');
}

// Verify larger admin stock preservation when non-999 fields disagree
const disagreeingProduct: Product = {
  ...golap,
  id: 'disagree-test',
  stock: 60,
  variants: [
    { id: 'd-1', name: 'Maroon · M', stock: 20, sku: 'D-1' },
    { id: 'd-2', name: 'Black · M', stock: 10, sku: 'D-2' },
  ],
};
const preservedReport = repairProductStockSingleSource(disagreeingProduct);
assert.equal(preservedReport.afterVariantSum, 60, 'When non-999 fields disagree, larger admin-entered stock (60) must be preserved');

// Verify idempotency of repair pass on already-repaired catalog
const secondPass = runCatalogStockSingleSourceRepair(serverProducts);
assert.equal(secondPass.changedReports.length, 0, 'Repair pass must be idempotent on already-repaired server_products.json');

console.log('ALL STOCK SINGLE SOURCE OF TRUTH VERIFICATION CHECKS PASSED!');
