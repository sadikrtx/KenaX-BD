import assert from 'node:assert/strict';
import type { CustomerRecord, Order, Product, StaffUser } from '../src/types/index.ts';
import { getPermittedSearchableTabs } from '../src/utils/adminTabCatalog.ts';
import {
  clearRecentSearchItems,
  executeAdminGlobalSearch,
  filterValidRecentItems,
  getGlobalSearchUserKey,
  getRecommendedAdminTabs,
  loadRecentSearchItems,
  MAX_RECENT_SEARCH_ITEMS,
  recordAdminTabVisit,
  recordRecentSearchItem,
  removeRecentSearchItem,
} from '../src/utils/adminGlobalSearch.ts';
import { doesSidebarItemMatchQuery } from '../src/utils/adminSidebarNav.ts';
import { resolveCustomerIdentities } from '../src/components/admin/customers/customerIdentityEngine.ts';

console.log('Running Admin Header Global Search Verification Suite...');

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

const fullGates = {
  chatBot: true,
  whatsapp: true,
  telegram: true,
  sms: true,
  gmail: true,
};

const partialGates = {
  chatBot: true,
  whatsapp: false,
  telegram: false,
  sms: false,
  gmail: true,
};

const superAdminStaff: StaffUser = {
  id: 'staff-owner',
  name: 'Owner',
  email: 'owner@kenaxbd.com',
  role: 'super_admin',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const restrictedOrderOnlyStaff: StaffUser = {
  id: 'staff-order-agent',
  name: 'Order Agent',
  email: 'agent@kenaxbd.com',
  role: 'staff',
  permissions: ['my_dashboard.view', 'orders.view'],
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const sampleProducts: Product[] = [
  {
    id: 'prod-watch-1',
    name: 'Smart Chrono Watch Ultra',
    banglaName: 'স্মার্ট ক্রোনো ওয়াচ আল্ট্রা',
    sku: 'KX-WT-8801',
    price: 3450,
    costPrice: 2200,
    stock: 18,
    category: 'Watches',
    images: ['https://example.com/watch.jpg'],
    variants: [{ id: 'v1', name: 'Black', sku: 'KX-WT-8801-BLK', stock: 10 }],
    status: 'Active',
    createdAt: '2026-02-01T10:00:00.000Z',
  } as Product,
  {
    id: 'prod-sharee-2',
    name: 'Jamdani Silk Saree',
    banglaName: 'জামদানি সিল্ক শাড়ি',
    sku: 'KX-SR-102',
    price: 4900,
    costPrice: 3200,
    stock: 7,
    category: 'Fashion',
    images: [],
    status: 'Active',
    createdAt: '2026-02-05T10:00:00.000Z',
  } as Product,
];

const sampleOrders: Order[] = [
  {
    id: 'KB-1042',
    siteOrderNumber: '1042',
    customerId: 'cust-1',
    customerName: 'আরিফুল ইসলাম',
    customerMobile: '01712345678',
    deliveryMobile: '01712345678',
    deliveryName: 'আরিফুল ইসলাম',
    fullAddress: 'Mirpur 10, Dhaka',
    items: [
      {
        productId: 'prod-watch-1',
        productName: 'Smart Chrono Watch Ultra',
        price: 3450,
        quantity: 1,
      },
    ],
    subtotal: 3450,
    deliveryCharge: 70,
    totalAmount: 3520,
    orderStatus: 'Confirmed',
    paymentMethod: 'Cash on Delivery',
    createdAt: '2026-03-10T12:00:00.000Z',
  } as Order,
  {
    id: 'KB-2099',
    siteOrderNumber: '2099',
    customerId: 'cust-2',
    customerName: 'Nusrat Jahan',
    customerMobile: '+8801899887766',
    deliveryMobile: '01899887766',
    deliveryName: 'Nusrat Jahan',
    fullAddress: 'Uttara Sector 7, Dhaka',
    items: [
      {
        productId: 'prod-sharee-2',
        productName: 'Jamdani Silk Saree',
        price: 4900,
        quantity: 1,
      },
    ],
    subtotal: 4900,
    deliveryCharge: 120,
    totalAmount: 5020,
    orderStatus: 'Pending',
    paymentMethod: 'Cash on Delivery',
    createdAt: '2026-03-11T15:00:00.000Z',
  } as Order,
];

const sampleCustomers: CustomerRecord[] = [
  {
    id: 'cust-rec-1',
    name: 'আরিফুল ইসলাম',
    phone: '01712345678',
    address: 'Mirpur 10, Dhaka',
    createdAt: '2026-03-10T12:00:00.000Z',
  } as CustomerRecord,
];

const resolvedCustomers = resolveCustomerIdentities(sampleCustomers, sampleOrders);

// 1. Cross-language & Forgiving Tab Matching (Bangla + English + Typos + Partial)
{
  // Even with English UI (isBn=false), searching Bangla "কুরিয়ার" MUST return courier tabs
  const ownerTabsEn = getPermittedSearchableTabs('super_admin', [], fullGates, false);
  const resBnInEnUi = executeAdminGlobalSearch({
    query: 'কুরিয়ার',
    permittedTabs: ownerTabsEn,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: 'super_admin',
    staffPermissions: [],
  });
  const matchedCourierIds = resBnInEnUi.tabs.map((h) => h.tab.id);
  assert.ok(
    matchedCourierIds.includes('courier-khata') &&
      matchedCourierIds.includes('delivery') &&
      matchedCourierIds.includes('courier-fraud'),
    `Expected Bangla query "কুরিয়ার" in English UI to match courier-khata, delivery, and courier-fraud; got: ${matchedCourierIds.join(', ')}`
  );

  // Even with Bangla UI (isBn=true), searching English "dashboard" MUST match overview & my-dashboard
  const ownerTabsBn = getPermittedSearchableTabs('super_admin', [], fullGates, true);
  const resEnInBnUi = executeAdminGlobalSearch({
    query: 'dashboard',
    permittedTabs: ownerTabsBn,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: 'super_admin',
    staffPermissions: [],
  });
  const dashboardIds = resEnInBnUi.tabs.map((h) => h.tab.id);
  assert.ok(
    dashboardIds.includes('overview') && dashboardIds.includes('my-dashboard'),
    `Expected English query "dashboard" in Bangla UI to match overview & my-dashboard; got: ${dashboardIds.join(', ')}`
  );

  // Partial query ("কুরি")
  const partialRes = executeAdminGlobalSearch({
    query: 'কুরি',
    permittedTabs: ownerTabsBn,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: 'super_admin',
    staffPermissions: [],
  });
  assert.ok(
    partialRes.tabs.some((h) => h.tab.id === 'courier-khata'),
    'Partial Bangla query "কুরি" should match courier-khata'
  );

  // Typo tolerance: "dashbord", "coureir", "prodcut"
  for (const [typoQuery, expectedTab] of [
    ['dashbord', 'overview'],
    ['coureir', 'courier-khata'],
    ['prodcut', 'products'],
    ['setings', 'settings'],
  ] as const) {
    const typoRes = executeAdminGlobalSearch({
      query: typoQuery,
      permittedTabs: ownerTabsEn,
      orders: sampleOrders,
      products: sampleProducts,
      resolvedCustomers,
      currentRole: 'super_admin',
      staffPermissions: [],
    });
    assert.ok(
      typoRes.tabs.some((h) => h.tab.id === expectedTab),
      `Typo query "${typoQuery}" should still match tab "${expectedTab}"`
    );
  }

  // Short 3-char query "ord" must NOT fuzzy-match unrelated 4-char words like "Hold"
  assert.equal(
    doesSidebarItemMatchQuery(
      { id: 'overview', label: 'Hold Queue', requiredPermission: 'overview.view' },
      'ord'
    ),
    false,
    '3-char query "ord" must not fuzzy false-match "Hold Queue"'
  );

  // Sidebar & Global Search share identical catalog including pinned Settings tab
  assert.ok(
    ownerTabsEn.some((t) => t.id === 'settings'),
    'Canonical catalog must include pinned settings tab for permitted users'
  );
}

// 2. Order, Product, and Customer Search (ID, SKU, Bangla/English digits & names)
{
  const ownerTabs = getPermittedSearchableTabs('super_admin', [], fullGates, true);

  // Order by ID with # prefix
  const orderById = executeAdminGlobalSearch({
    query: '#KB-1042',
    permittedTabs: ownerTabs,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: 'super_admin',
    staffPermissions: [],
  });
  assert.equal(orderById.orders.length, 1);
  assert.equal(orderById.orders[0].order.id, 'KB-1042');

  // Order & Customer by Bangla mobile digits
  const phoneSearch = executeAdminGlobalSearch({
    query: '০১৭১২৩৪৫৬৭৮',
    permittedTabs: ownerTabs,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: 'super_admin',
    staffPermissions: [],
  });
  assert.equal(phoneSearch.orders[0]?.order.id, 'KB-1042');
  assert.equal(phoneSearch.customers[0]?.displayName, 'আরিফুল ইসলাম');

  // Product by SKU & variant SKU & Bangla name
  const skuSearch = executeAdminGlobalSearch({
    query: 'KX-WT-8801-BLK',
    permittedTabs: ownerTabs,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: 'super_admin',
    staffPermissions: [],
  });
  assert.equal(skuSearch.products[0]?.product.id, 'prod-watch-1');

  const bnProdSearch = executeAdminGlobalSearch({
    query: 'জামদানি',
    permittedTabs: ownerTabs,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: 'super_admin',
    staffPermissions: [],
  });
  assert.equal(bnProdSearch.products[0]?.product.id, 'prod-sharee-2');

  // Customer by English name
  const custSearch = executeAdminGlobalSearch({
    query: 'Nusrat',
    permittedTabs: ownerTabs,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: 'super_admin',
    staffPermissions: [],
  });
  assert.equal(custSearch.customers.length, 1);
  assert.equal(custSearch.customers[0].displayName, 'Nusrat Jahan');
}

// 3. Hard RBAC & Integration-Gating Enforcement
{
  const agentTabs = getPermittedSearchableTabs(
    restrictedOrderOnlyStaff.role,
    restrictedOrderOnlyStaff.permissions || [],
    partialGates,
    true
  );
  const agentTabIds = new Set(agentTabs.map((t) => t.id));
  assert.ok(agentTabIds.has('my-dashboard'));
  assert.ok(agentTabIds.has('orders'));
  assert.equal(agentTabIds.has('overview'), false, 'Staff without reports.view must NOT see overview');
  assert.equal(agentTabIds.has('settings'), false, 'Staff without settings.view must NOT see settings');
  assert.equal(agentTabIds.has('products'), false, 'Staff without products.view must NOT see products');
  assert.equal(agentTabIds.has('roles'), false, 'Non-super-admin must NOT see superAdminOnly roles tab');
  assert.equal(agentTabIds.has('sms-gateway'), false, 'Disabled gated tab must NOT appear');

  // Querying restricted targets returns ZERO restricted tabs (never settings, integration-settings, roles, or muse)
  const restrictedSettingsQuery = executeAdminGlobalSearch({
    query: 'settings',
    permittedTabs: agentTabs,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: restrictedOrderOnlyStaff.role,
    staffPermissions: restrictedOrderOnlyStaff.permissions || [],
  });
  assert.equal(
    restrictedSettingsQuery.tabs.some((h) => h.tab.id === 'settings' || h.tab.id === 'integration-settings'),
    false,
    'Staff without settings.view must NOT get settings or integration-settings'
  );

  const restrictedSuperAdminQuery = executeAdminGlobalSearch({
    query: 'roles',
    permittedTabs: agentTabs,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: restrictedOrderOnlyStaff.role,
    staffPermissions: restrictedOrderOnlyStaff.permissions || [],
  });
  assert.equal(restrictedSuperAdminQuery.tabs.length, 0, 'Staff without roles.manage must get 0 hits for "roles"');

  const restrictedProductQuery = executeAdminGlobalSearch({
    query: 'KX-WT-8801',
    permittedTabs: agentTabs,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: restrictedOrderOnlyStaff.role,
    staffPermissions: restrictedOrderOnlyStaff.permissions || [],
  });
  assert.equal(restrictedProductQuery.products.length, 0, 'Staff lacking products.view must get 0 product hits');

  const restrictedPhoneQuery = executeAdminGlobalSearch({
    query: '01712345678',
    permittedTabs: agentTabs,
    orders: sampleOrders,
    products: sampleProducts,
    resolvedCustomers,
    currentRole: restrictedOrderOnlyStaff.role,
    staffPermissions: restrictedOrderOnlyStaff.permissions || [],
  });
  assert.equal(restrictedPhoneQuery.orders.length, 1, 'Staff WITH orders.view gets order hit');
  assert.equal(restrictedPhoneQuery.customers.length, 0, 'Staff WITHOUT customers.view gets 0 customer hits');

  // Recommended tabs for restricted agent NEVER include products/customers/courier-khata
  const store = createMemoryStorage();
  const recTabs = getRecommendedAdminTabs({
    permittedTabs: agentTabs,
    currentStaff: restrictedOrderOnlyStaff,
    currentRole: restrictedOrderOnlyStaff.role,
    storageOverride: store,
  });
  assert.ok(recTabs.every((t) => agentTabIds.has(t.id)), 'Recommended tabs strictly obey RBAC');
}

// 4. Per-User Recent & Recommended Isolation + Capping + Revocation Filtering
{
  const storage = createMemoryStorage();
  assert.notEqual(
    getGlobalSearchUserKey(superAdminStaff, 'super_admin'),
    getGlobalSearchUserKey(restrictedOrderOnlyStaff, 'staff'),
    'Different users must derive distinct storage keys'
  );

  // Record visits and recents for Owner
  recordAdminTabVisit('courier-khata', superAdminStaff, 'super_admin', storage);
  recordAdminTabVisit('courier-khata', superAdminStaff, 'super_admin', storage);
  recordRecentSearchItem(
    {
      key: 'product:prod-watch-1',
      kind: 'product',
      targetId: 'prod-watch-1',
      titleBn: 'স্মার্ট ক্রোনো ওয়াচ আল্ট্রা',
      titleEn: 'Smart Chrono Watch Ultra',
    },
    superAdminStaff,
    'super_admin',
    storage
  );

  // Restricted staff user sees ZERO of owner's recent searches
  assert.equal(
    loadRecentSearchItems(restrictedOrderOnlyStaff, 'staff', storage).length,
    0,
    'Recent searches must be strictly isolated per user'
  );

  // Owner's most frequently visited tab bubbles to #1 Recommended
  const ownerTabs = getPermittedSearchableTabs('super_admin', [], fullGates, true);
  const ownerRec = getRecommendedAdminTabs({
    permittedTabs: ownerTabs,
    currentStaff: superAdminStaff,
    currentRole: 'super_admin',
    storageOverride: storage,
  });
  assert.equal(ownerRec[0]?.id, 'courier-khata', 'Frequent tab visits prioritize Recommended list');

  // Capping at 8 items, newest first
  const baseTs = Date.now() + 1000;
  for (let i = 1; i <= 11; i++) {
    recordRecentSearchItem(
      {
        key: `tab:item-${i}`,
        kind: 'tab',
        targetId: 'overview',
        titleBn: `Item ${i}`,
        titleEn: `Item ${i}`,
        timestamp: baseTs + i,
      },
      superAdminStaff,
      'super_admin',
      storage
    );
  }
  const capped = loadRecentSearchItems(superAdminStaff, 'super_admin', storage);
  assert.equal(capped.length, MAX_RECENT_SEARCH_ITEMS);
  assert.equal(capped[0].key, 'tab:item-11');

  // Remove individual + Clear all
  removeRecentSearchItem('tab:item-11', superAdminStaff, 'super_admin', storage);
  assert.equal(loadRecentSearchItems(superAdminStaff, 'super_admin', storage)[0].key, 'tab:item-10');
  clearRecentSearchItems(superAdminStaff, 'super_admin', storage);
  assert.equal(loadRecentSearchItems(superAdminStaff, 'super_admin', storage).length, 0);

  // Live permission revocation hides stale recent items
  const agentTabs = getPermittedSearchableTabs('staff', ['my_dashboard.view'], fullGates, true);
  const filteredAfterRevoke = filterValidRecentItems(
    [
      {
        key: 'order:KB-1042',
        kind: 'order',
        targetId: 'KB-1042',
        titleBn: '#KB-1042',
        titleEn: '#KB-1042',
        timestamp: 10,
      },
      {
        key: 'tab:my-dashboard',
        kind: 'tab',
        targetId: 'my-dashboard',
        titleBn: 'আমার ড্যাশবোর্ড',
        titleEn: 'My Dashboard',
        timestamp: 9,
      },
    ],
    {
      permittedTabs: agentTabs,
      currentRole: 'staff',
      staffPermissions: ['my_dashboard.view'],
      orders: sampleOrders,
      products: sampleProducts,
      resolvedCustomers,
    }
  );
  assert.deepEqual(
    filteredAfterRevoke.map((i) => i.key),
    ['tab:my-dashboard'],
    'Revoking orders.view must immediately strip cached order recent items'
  );
}

console.log('✓ All Admin Header Global Search assertions passed!');
