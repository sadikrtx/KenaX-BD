import assert from 'node:assert/strict';
import {
  parseSafeHttpUrl,
  isValidOptionalHttpUrl,
  buildWhatsAppChatUrl,
  canViewProductSupplierInfo,
  PRIVATE_PRODUCT_SUPPLIER_FIELDS,
  stripPrivateProductSupplierFields,
  stripPrivateProductSupplierFieldsList,
  buildUnifiedSupplierDropdownOptions,
  resolveProductAssignedSupplier,
  doesProductMatchSupplierFilter,
} from '../src/utils/supplierContactUtils.ts';
import {
  createInitialFormState,
  validateProductForm,
  buildProductPayload,
} from '../src/components/admin/products/productEditorPayload.ts';
import { computeUnifiedSuppliersData } from '../src/components/admin/dropshipping/analyticsEngine.ts';
import type { Category, Product, Supplier, SourcingLocation } from '../src/types/index.ts';

const sampleCategories: Category[] = [
  { id: 'cat-1', name: 'Men', slug: 'men', banglaName: 'পুরুষ' },
];

const sampleSuppliers: Supplier[] = [
  {
    id: 'supp-1',
    name: 'Dhaka Fashion Hub',
    personalPhone: '01711223344',
    whatsapp: '01711223344',
    websiteUrl: 'https://dhakafashionhub.example.com',
    facebookUrl: 'https://facebook.com/dhakafashionhub',
    messengerUrl: 'https://m.me/dhakafashionhub',
    email: 'sales@dhakafashionhub.example.com',
    status: 'active',
  },
  {
    id: 'supp-2',
    name: 'Minimal Supplier',
    personalPhone: '01811223344',
    status: 'active',
  },
];

const sampleLocations: SourcingLocation[] = [
  {
    id: 'loc-1',
    vendorName: 'Haji Fabrics Wholesale',
    marketName: 'Islampur',
    address: 'Shop 28, Islampur, Dhaka',
    phone: '01911223344',
    websiteUrl: 'https://hajifabrics.example.com',
    facebookUrl: 'https://facebook.com/hajifabrics',
    whatsapp: '01911223344',
    messengerUrl: 'https://m.me/hajifabrics',
    email: 'info@hajifabrics.example.com',
    status: 'active',
  },
];

// 1. Safe HTTP URL validation & WhatsApp URL generation
assert.equal(parseSafeHttpUrl('https://example.com/item?id=1'), 'https://example.com/item?id=1');
assert.equal(parseSafeHttpUrl('facebook.com/kenaxbd'), 'https://facebook.com/kenaxbd');
assert.equal(parseSafeHttpUrl('javascript:alert(1)'), null);
assert.equal(parseSafeHttpUrl('data:text/html,<script>'), null);
assert.equal(isValidOptionalHttpUrl(''), true);
assert.equal(isValidOptionalHttpUrl('javascript:void(0)'), false);

assert.equal(buildWhatsAppChatUrl('01712-894521'), 'https://wa.me/8801712894521');
assert.equal(buildWhatsAppChatUrl('+8801712894521'), 'https://wa.me/8801712894521');
assert.equal(buildWhatsAppChatUrl(''), '');

// 2. Unified supplier dropdown combines dropshipping & wholesalers cleanly
const dropdownOptions = buildUnifiedSupplierDropdownOptions(sampleSuppliers, sampleLocations);
assert.equal(dropdownOptions.length, 3);
assert.ok(dropdownOptions.some((o) => o.id === 'supp-1' && o.sourceType === 'dropshipping'));
assert.ok(dropdownOptions.some((o) => o.id === 'loc-1' && o.sourceType === 'wholesaler'));

// 3. Add/Edit Product without supplier succeeds cleanly
const noSupplierForm = createInitialFormState({
  categories: sampleCategories,
  existingProducts: [],
  defaultLowStockThreshold: 5,
  suppliers: sampleSuppliers,
  sourcingLocations: sampleLocations,
});
noSupplierForm.englishName = 'Cotton Panjabi';
noSupplierForm.images = ['https://example.com/panjabi.jpg'];
noSupplierForm.price = '1290';
noSupplierForm.stock = '20';
noSupplierForm.descriptionHtml = '<p>Premium cotton panjabi</p>';
noSupplierForm.descriptionTouched = true;

const noSupplierValidation = validateProductForm({
  form: noSupplierForm,
  intent: 'published',
  isBn: true,
});
assert.equal(noSupplierValidation.valid, true);

const noSupplierProduct = buildProductPayload({
  form: noSupplierForm,
  targetStatus: 'published',
  canManageCostPrice: true,
  existingProducts: [],
  suppliers: sampleSuppliers,
  sourcingLocations: sampleLocations,
});
assert.equal(noSupplierProduct.supplierId, undefined);
assert.equal(noSupplierProduct.supplierProductUrl, undefined);

// 4. Add/Edit Product WITH dropshipping supplier + source URL saves cleanly
const withSupplierForm = createInitialFormState({
  categories: sampleCategories,
  existingProducts: [],
  defaultLowStockThreshold: 5,
  suppliers: sampleSuppliers,
  sourcingLocations: sampleLocations,
});
withSupplierForm.englishName = 'Premium Panjabi';
withSupplierForm.images = ['https://example.com/panjabi2.jpg'];
withSupplierForm.price = '1890';
withSupplierForm.stock = '15';
withSupplierForm.descriptionHtml = '<p>Premium embroidered panjabi</p>';
withSupplierForm.descriptionTouched = true;
withSupplierForm.supplierId = 'supp-1';
withSupplierForm.supplierProductUrl = 'https://dhakafashionhub.example.com/panjabi-1';

const withSupplierValidation = validateProductForm({
  form: withSupplierForm,
  intent: 'published',
  isBn: true,
});
assert.equal(withSupplierValidation.valid, true);

const withSupplierProduct = buildProductPayload({
  form: withSupplierForm,
  targetStatus: 'published',
  canManageCostPrice: true,
  existingProducts: [],
  suppliers: sampleSuppliers,
  sourcingLocations: sampleLocations,
});
assert.equal(withSupplierProduct.supplierId, 'supp-1');
assert.equal(withSupplierProduct.supplierName, 'Dhaka Fashion Hub');
assert.equal(
  withSupplierProduct.supplierProductUrl,
  'https://dhakafashionhub.example.com/panjabi-1'
);
assert.equal(
  withSupplierProduct.supplierUrl,
  'https://dhakafashionhub.example.com/panjabi-1'
);

// 5. Invalid supplier product URL is blocked with section 'supplier'
const badUrlForm = { ...withSupplierForm, supplierProductUrl: 'javascript:alert(1)' };
const badUrlValidation = validateProductForm({
  form: badUrlForm,
  intent: 'published',
  isBn: true,
});
assert.equal(badUrlValidation.valid, false);
assert.equal(badUrlValidation.firstErrorSection, 'supplier');

// 6. Clearing supplier & source URL deletes ALL stale supplier/sourcing keys
const existingWithWholesaler: Product = {
  ...withSupplierProduct,
  sourcingLocationId: 'loc-1',
  sourcingVendorName: 'Haji Fabrics Wholesale',
  sourcingAddress: 'Shop 28',
  sourcingPhone: '01911223344',
  sourcingMemo: 'Memo #1',
};
const clearedForm = createInitialFormState({
  editingProduct: existingWithWholesaler,
  categories: sampleCategories,
  existingProducts: [existingWithWholesaler],
  defaultLowStockThreshold: 5,
  suppliers: sampleSuppliers,
  sourcingLocations: sampleLocations,
});
assert.equal(clearedForm.supplierId, 'supp-1');
assert.equal(
  clearedForm.supplierProductUrl,
  'https://dhakafashionhub.example.com/panjabi-1'
);

clearedForm.supplierId = '';
clearedForm.supplierProductUrl = '';
const clearedProduct = buildProductPayload({
  form: clearedForm,
  editingProduct: existingWithWholesaler,
  targetStatus: 'published',
  canManageCostPrice: true,
  existingProducts: [existingWithWholesaler],
  suppliers: sampleSuppliers,
  sourcingLocations: sampleLocations,
});
assert.equal('supplierId' in clearedProduct, false);
assert.equal('supplierName' in clearedProduct, false);
assert.equal('supplierProductUrl' in clearedProduct, false);
assert.equal('supplierUrl' in clearedProduct, false);
assert.equal('sourcingLocationId' in clearedProduct, false);
assert.equal('sourcingVendorName' in clearedProduct, false);
assert.equal('sourcingAddress' in clearedProduct, false);
assert.equal('sourcingPhone' in clearedProduct, false);
assert.equal('sourcingMemo' in clearedProduct, false);

// 7. Backward compatibility for legacy product (supplierName + supplierUrl only)
const legacyProduct: Product = {
  id: 'prod-legacy',
  name: 'Legacy Polo',
  category: 'Men',
  price: 750,
  originalPrice: 900,
  stock: 10,
  sku: 'LEG-01',
  images: ['https://example.com/p.jpg'],
  description: 'desc',
  supplierName: 'Dhaka Fashion Hub',
  supplierUrl: 'https://dhakafashionhub.example.com/legacy-polo',
};
const resolvedLegacy = resolveProductAssignedSupplier(legacyProduct, sampleSuppliers, sampleLocations);
assert.equal(resolvedLegacy.supplierId, 'supp-1');
assert.equal(resolvedLegacy.supplierName, 'Dhaka Fashion Hub');
assert.equal(resolvedLegacy.supplierProductUrl, 'https://dhakafashionhub.example.com/legacy-polo');
assert.equal(resolvedLegacy.canNavigateToSupplier, true);

// 8. Supplier filter matching
assert.equal(doesProductMatchSupplierFilter(legacyProduct, 'all', sampleSuppliers, sampleLocations), true);
assert.equal(doesProductMatchSupplierFilter(legacyProduct, 'supp-1', sampleSuppliers, sampleLocations), true);
assert.equal(doesProductMatchSupplierFilter(legacyProduct, '__unsourced__', sampleSuppliers, sampleLocations), false);

// 9. Strict RBAC & Muse gating (requires BOTH products.view AND suppliers.view)
assert.equal(canViewProductSupplierInfo('super_admin', []), true);
assert.equal(canViewProductSupplierInfo('manager', []), true);
assert.equal(canViewProductSupplierInfo('moderator', []), false);
assert.equal(canViewProductSupplierInfo('custom_staff', ['products.view']), false);
assert.equal(
  canViewProductSupplierInfo('custom_staff', ['products.view', 'suppliers.view']),
  true
);
assert.equal(canViewProductSupplierInfo('super_admin', [], { viewProducts: true, viewSuppliers: false }), false);
assert.equal(canViewProductSupplierInfo('super_admin', [], { viewProducts: true, viewSuppliers: true }), true);

// 10. Storefront / public API privacy sanitization strips ALL private supplier/sourcing/cost fields
const sensitiveProduct: Product = {
  ...legacyProduct,
  supplierId: 'supp-1',
  supplierProductUrl: 'https://dhakafashionhub.example.com/secret',
  supplierSku: 'SUP-999',
  sourcingLocationId: 'loc-1',
  sourcingVendorName: 'Haji Fabrics Wholesale',
  sourcingAddress: 'Islampur',
  sourcingPhone: '01911223344',
  sourcingMemo: 'Secret memo',
  lastSupplierId: 'supp-1',
  lastSupplierName: 'Dhaka Fashion Hub',
  costPrice: 420,
};
const sanitizedList = stripPrivateProductSupplierFieldsList([sensitiveProduct]);
const sanitized = stripPrivateProductSupplierFields(sensitiveProduct);
assert.equal(sanitizedList.length, 1);
for (const key of PRIVATE_PRODUCT_SUPPLIER_FIELDS) {
  assert.equal(key in sanitized, false, `Private field ${key} leaked!`);
}
assert.equal(sanitized.name, 'Legacy Polo');
assert.equal(sanitized.price, 750);

// 11. Unified Suppliers computation preserves contact links ONLY when explicitly populated
const unified = computeUnifiedSuppliersData([], [], sampleSuppliers, sampleLocations);
const supp1Card = unified.sources.find((s) => s.id === 'supp-1');
const supp2Card = unified.sources.find((s) => s.id === 'supp-2');
const loc1Card = unified.sources.find((s) => s.id === 'loc-1');

assert.ok(supp1Card);
assert.equal(supp1Card.websiteUrl, 'https://dhakafashionhub.example.com/');
assert.equal(supp1Card.facebookUrl, 'https://facebook.com/dhakafashionhub');
assert.equal(supp1Card.whatsappUrl, 'https://wa.me/8801711223344');
assert.equal(supp1Card.messengerUrl, 'https://m.me/dhakafashionhub');
assert.equal(supp1Card.email, 'sales@dhakafashionhub.example.com');

assert.ok(supp2Card);
assert.equal(supp2Card.websiteUrl, undefined);
assert.equal(supp2Card.facebookUrl, undefined);
assert.equal(supp2Card.whatsappUrl, undefined);
assert.equal(supp2Card.messengerUrl, undefined);

assert.ok(loc1Card);
assert.equal(loc1Card.websiteUrl, 'https://hajifabrics.example.com/');
assert.equal(loc1Card.facebookUrl, 'https://facebook.com/hajifabrics');
assert.equal(loc1Card.whatsappUrl, 'https://wa.me/8801911223344');
assert.equal(loc1Card.messengerUrl, 'https://m.me/hajifabrics');
assert.equal(loc1Card.email, 'info@hajifabrics.example.com');

console.log('ALL PRODUCT SUPPLIER & SUPPLIER CONTACT LINK TESTS PASSED!');
