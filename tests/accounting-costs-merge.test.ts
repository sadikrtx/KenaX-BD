import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AccountingIncome, AccountingSpend, ExpenseRecord, Order, OtherProfitRecord } from '../src/types/index.ts';
import {
  ACCOUNTING_MAIN_TAB_ID,
  ACCOUNTING_PAYMENT_METHODS,
  ACCOUNTING_RECIPIENT_PRESETS,
  ACCOUNTING_SOURCE_ORIGIN_PRESETS,
  EXPENSE_PERMISSION_KEYS,
  LEGACY_COSTS_TAB_ID,
  MERGED_INCOME_SOURCES,
  MERGED_SPEND_CATEGORIES,
  buildAccountingMonthlyStatement,
  buildMigratedIncomeId,
  buildMigratedSpendId,
  computeAccountingMonthlyBudgets,
  formatAccountingPaymentMethodBn,
  isLegacyCostsTab,
  mapLegacyExpenseToAccountingSpend,
  mapLegacyOtherProfitToAccountingIncome,
  normalizeAccountingMergedTab,
  normalizeAccountingPaymentMethod,
  normalizeIncomeSource,
  normalizeSpendCategory,
  resolveAccountingAccess,
  spendCategoryToBudgetKey,
} from '../src/utils/accountingMerge.ts';
import {
  ACCOUNTING_INCOME_SOURCES,
  ACCOUNTING_SPEND_CATEGORIES,
  computeDeliveredOrderIncomes,
} from '../src/utils/accountingEngine.ts';
import { ADMIN_NAV_SECTION_DEFS, getPermittedSearchableTabs } from '../src/utils/adminTabCatalog.ts';
import { filterPermittedGroups, findSectionKeyForTab, isSidebarItemActive } from '../src/utils/adminSidebarNav.ts';
import { ALL_PERMISSIONS, hasPermission } from '../src/lib/permissions.ts';
import { computeDashboardPermissions } from '../src/utils/dashboardOverviewHelpers.ts';

function runTests() {
  // 1. Spend categories: exactly 11 canonical categories from Cost & Expense
  assert.equal(MERGED_SPEND_CATEGORIES.length, 11, 'Expected 11 merged spend categories');
  assert.deepEqual(
    [...ACCOUNTING_SPEND_CATEGORIES],
    [...MERGED_SPEND_CATEGORIES],
    'Accounting engine spend categories should match merged 11 categories'
  );
  const expectedCategories = [
    'ডেলিভারি ও কুরিয়ার',
    'প্যাকেজিং ও কার্টন',
    'ফ্রেইট ও শিপিং',
    'পণ্য / সাপ্লায়ার ক্রয়',
    'মার্কেটিং ও বিজ্ঞাপন',
    'অফিস ও গোডাউন ভাড়া',
    'স্টাফ বেতন ও ভাতা',
    'ইউটিলিটি ও ইন্টারনেট',
    'সফটওয়্যার ও ক্লাউড টুলস',
    'ক্ষতিগ্রস্ত ও হারানো পার্সেল',
    'অন্যান্য পরিচালন ব্যয়',
  ];
  assert.deepEqual([...MERGED_SPEND_CATEGORIES], expectedCategories);

  // Legacy ExpenseCategory keys & legacy 8 Accounting categories normalize cleanly
  assert.equal(normalizeSpendCategory('delivery'), 'ডেলিভারি ও কুরিয়ার');
  assert.equal(normalizeSpendCategory('packaging'), 'প্যাকেজিং ও কার্টন');
  assert.equal(normalizeSpendCategory('product_cost'), 'পণ্য / সাপ্লায়ার ক্রয়');
  assert.equal(normalizeSpendCategory('পণ্য ক্রয় / সোর্সিং'), 'পণ্য / সাপ্লায়ার ক্রয়');
  assert.equal(normalizeSpendCategory('অফিস ভাড়া ও ইউটিলিটি'), 'অফিস ও গোডাউন ভাড়া');
  assert.equal(normalizeSpendCategory('বেতন ও ভাতা'), 'স্টাফ বেতন ও ভাতা');
  assert.equal(normalizeSpendCategory('যাতায়াত ও পরিবহন'), 'ফ্রেইট ও শিপিং');
  assert.equal(normalizeSpendCategory('অন্যান্য খরচ'), 'অন্যান্য পরিচালন ব্যয়');
  assert.equal(spendCategoryToBudgetKey('ডেলিভারি ও কুরিয়ার'), 'delivery');
  assert.equal(spendCategoryToBudgetKey('মার্কেটিং ও বিজ্ঞাপন'), 'marketing');

  // 2. Payment methods & presets
  assert.equal(ACCOUNTING_PAYMENT_METHODS.length, 4);
  assert.equal(normalizeAccountingPaymentMethod('bKash'), 'bKash');
  assert.equal(normalizeAccountingPaymentMethod('Bank'), 'Bank Transfer');
  assert.equal(normalizeAccountingPaymentMethod('Cash'), 'Cash');
  assert.equal(normalizeAccountingPaymentMethod('Nagad'), 'Other');
  assert.equal(formatAccountingPaymentMethodBn('bKash'), 'বিকাশ');
  assert.equal(formatAccountingPaymentMethodBn('Bank Transfer'), 'ব্যাংক');
  assert.ok(ACCOUNTING_RECIPIENT_PRESETS.length >= 4);
  assert.ok(ACCOUNTING_SOURCE_ORIGIN_PRESETS.length >= 4);

  // 3. Monthly Category Budgets computation
  const budgetSpends: AccountingSpend[] = [
    {
      id: 'sp-1',
      spenderType: 'business',
      partnerId: 'business',
      spenderName: 'ব্যবসা',
      amount: 12000,
      category: 'ডেলিভারি ও কুরিয়ার',
      purpose: 'SteadFast bill',
      date: '2026-11-10',
      createdBy: 'Admin',
      createdAt: '2026-11-10T10:00:00.000Z',
      updatedAt: '2026-11-10T10:00:00.000Z',
    },
    {
      id: 'sp-2',
      spenderType: 'business',
      partnerId: 'business',
      spenderName: 'ব্যবসা',
      amount: 8500,
      category: 'মার্কেটিং ও বিজ্ঞাপন',
      purpose: 'Meta Ads',
      date: '2026-11-12',
      createdBy: 'Admin',
      createdAt: '2026-11-12T10:00:00.000Z',
      updatedAt: '2026-11-12T10:00:00.000Z',
    },
    {
      id: 'sp-old',
      spenderType: 'business',
      partnerId: 'business',
      spenderName: 'ব্যবসা',
      amount: 50000,
      category: 'ডেলিভারি ও কুরিয়ার',
      purpose: 'Last month bill',
      date: '2026-10-15',
      createdBy: 'Admin',
      createdAt: '2026-10-15T10:00:00.000Z',
      updatedAt: '2026-10-15T10:00:00.000Z',
    },
  ];
  const budgetSummary = computeAccountingMonthlyBudgets(
    budgetSpends,
    { delivery: 10000, marketing: 10000, packaging: 5000 },
    new Date('2026-11-20T12:00:00.000Z')
  );
  assert.equal(budgetSummary.currentMonthYm, '2026-11');
  assert.equal(budgetSummary.items.length, 3);
  const deliveryBudget = budgetSummary.items.find((b) => b.key === 'delivery');
  const adsBudget = budgetSummary.items.find((b) => b.key === 'marketing');
  const packBudget = budgetSummary.items.find((b) => b.key === 'packaging');
  assert.equal(deliveryBudget?.spent, 12000);
  assert.equal(deliveryBudget?.state, 'over');
  assert.equal(adsBudget?.spent, 8500);
  assert.equal(adsBudget?.state, 'warning');
  assert.equal(packBudget?.spent, 0);
  assert.equal(packBudget?.state, 'ok');

  // 4. Merged deduplicated manual income sources
  const uniqueSources = new Set(MERGED_INCOME_SOURCES);
  assert.equal(uniqueSources.size, MERGED_INCOME_SOURCES.length, 'Income sources must be deduplicated');
  assert.deepEqual([...ACCOUNTING_INCOME_SOURCES], [...MERGED_INCOME_SOURCES]);
  assert.ok(MERGED_INCOME_SOURCES.includes('কনসালটেশন আয়'), 'Must retain unique Accounting source');
  assert.equal(normalizeIncomeSource('bulk_resale'), 'হোলসেল / বাল্ক রিসেল মার্জিন');
  assert.equal(normalizeIncomeSource('সার্ভিস আয়'), 'সার্ভিস ও প্রায়োরিটি ফি');
  assert.equal(normalizeIncomeSource('কমিশন আয়'), 'অ্যাফিলিয়েট ও প্রমোশন কমিশন');

  // 5. Monthly Statement calculation (Delivered Orders + Manual Incomes vs Spends + Running Balance)
  const sampleOrders: Order[] = [
    {
      id: 'ORD-101',
      customerName: 'Karim',
      customerMobile: '01700000001',
      address: 'Dhaka',
      items: [],
      subtotal: 2000,
      deliveryCharge: 80,
      totalAmount: 2080,
      paymentMethod: 'COD',
      orderStatus: 'Delivered',
      paymentStatus: 'Paid',
      createdAt: '2026-10-05T12:00:00.000Z',
    },
    {
      id: 'ORD-102',
      customerName: 'Rahim',
      customerMobile: '01700000002',
      address: 'Dhaka',
      items: [],
      subtotal: 1500,
      deliveryCharge: 80,
      totalAmount: 1580,
      paymentMethod: 'COD',
      orderStatus: 'Pending',
      paymentStatus: 'Unpaid',
      createdAt: '2026-10-06T12:00:00.000Z',
    },
    {
      id: 'ORD-103',
      customerName: 'Salma',
      customerMobile: '01700000003',
      address: 'Dhaka',
      items: [],
      subtotal: 3000,
      deliveryCharge: 100,
      totalAmount: 3100,
      paymentMethod: 'COD',
      orderStatus: 'Delivered',
      paymentStatus: 'Paid',
      createdAt: '2026-11-08T12:00:00.000Z',
    },
  ];
  const sampleIncomes: AccountingIncome[] = [
    {
      id: 'inc-1',
      entryKind: 'manual',
      sourceName: 'হোলসেল / বাল্ক রিসেল মার্জিন',
      title: 'Bulk lot',
      amount: 1000,
      date: '2026-10-20',
      createdBy: 'Admin',
      createdAt: '2026-10-20T10:00:00.000Z',
      updatedAt: '2026-10-20T10:00:00.000Z',
    },
    {
      id: 'inc-2',
      entryKind: 'manual',
      sourceName: 'কনসালটেশন আয়',
      amount: 500,
      date: '2026-11-15',
      createdBy: 'Admin',
      createdAt: '2026-11-15T10:00:00.000Z',
      updatedAt: '2026-11-15T10:00:00.000Z',
    },
  ];
  const deliveredIncomes = computeDeliveredOrderIncomes(sampleOrders, sampleIncomes, null);
  assert.equal(deliveredIncomes.rows.length, 2, 'Only Delivered orders count as automatic order income');

  const statementSpends: AccountingSpend[] = [
    {
      id: 'sp-oct',
      spenderType: 'business',
      partnerId: 'business',
      spenderName: 'ব্যবসা',
      amount: 1080,
      category: 'ডেলিভারি ও কুরিয়ার',
      purpose: 'Oct courier',
      date: '2026-10-25',
      createdBy: 'Admin',
      createdAt: '2026-10-25T10:00:00.000Z',
      updatedAt: '2026-10-25T10:00:00.000Z',
    },
    {
      id: 'sp-nov',
      spenderType: 'business',
      partnerId: 'business',
      spenderName: 'ব্যবসা',
      amount: 1600,
      category: 'প্যাকেজিং ও কার্টন',
      purpose: 'Nov boxes',
      date: '2026-11-18',
      createdBy: 'Admin',
      createdAt: '2026-11-18T10:00:00.000Z',
      updatedAt: '2026-11-18T10:00:00.000Z',
    },
  ];

  const stmt = buildAccountingMonthlyStatement(sampleOrders, sampleIncomes, statementSpends, {
    preset: 'custom',
    from: '2026-10-01',
    to: '2026-11-30',
    labelBn: 'অক্টো–নভে ২০২৬',
  });
  assert.equal(stmt.rows.length, 2);
  assert.equal(stmt.rows[0].ym, '2026-10');
  assert.equal(stmt.rows[0].orderIncome, 2080);
  assert.equal(stmt.rows[0].manualIncome, 1000);
  assert.equal(stmt.rows[0].totalIncome, 3080);
  assert.equal(stmt.rows[0].spend, 1080);
  assert.equal(stmt.rows[0].net, 2000);
  assert.equal(stmt.rows[0].runningBalance, 2000);

  assert.equal(stmt.rows[1].ym, '2026-11');
  assert.equal(stmt.rows[1].orderIncome, 3100);
  assert.equal(stmt.rows[1].manualIncome, 500);
  assert.equal(stmt.rows[1].spend, 1600);
  assert.equal(stmt.rows[1].net, 2000);
  assert.equal(stmt.rows[1].runningBalance, 4000);
  assert.equal(stmt.closingBalance, 4000);

  // 6. Legacy Cost & Expense migration mappers (deterministic, idempotent)
  const legacyExp: ExpenseRecord = {
    id: 'exp-55',
    title: 'SteadFast Settlement',
    category: 'delivery',
    amount: 450,
    date: '2026-11-01',
    courier: 'Steadfast',
    paymentMethod: 'bKash',
    reference: 'TRX-889',
    isRecurring: true,
    recurringPeriod: 'monthly',
    receiptPhotoUrl: 'data:image/jpeg;base64,abc',
    recordedBy: 'Manager A',
    createdAt: '2026-11-01T08:00:00.000Z',
  };
  const mappedSpend = mapLegacyExpenseToAccountingSpend(legacyExp);
  assert.ok(mappedSpend);
  assert.equal(mappedSpend.id, buildMigratedSpendId('exp-55'));
  assert.equal(mappedSpend.category, 'ডেলিভারি ও কুরিয়ার');
  assert.equal(mappedSpend.recipient, 'Steadfast');
  assert.equal(mappedSpend.paymentMethod, 'bKash');
  assert.equal(mappedSpend.reference, 'TRX-889');
  assert.equal(mappedSpend.isRecurring, true);
  assert.equal(mappedSpend.recurringPeriod, 'monthly');
  assert.equal(mappedSpend.receiptPhotoUrl, 'data:image/jpeg;base64,abc');
  assert.equal(mappedSpend.createdBy, 'Manager A');
  assert.equal(mappedSpend.migratedFromExpenseId, 'exp-55');

  const legacyProfit: OtherProfitRecord = {
    id: 'prf-77',
    title: 'Partner Wholesale Deal',
    sourceCategory: 'bulk_resale',
    amount: 3200,
    date: '2026-11-02',
    sourceOrigin: 'Mirpur Store',
    paymentMethod: 'Bank',
    reference: 'INV-12',
    receivedBy: 'Admin B',
    createdAt: '2026-11-02T09:00:00.000Z',
  };
  const mappedIncome = mapLegacyOtherProfitToAccountingIncome(legacyProfit);
  assert.ok(mappedIncome);
  assert.equal(mappedIncome.id, buildMigratedIncomeId('prf-77'));
  assert.equal(mappedIncome.sourceName, 'হোলসেল / বাল্ক রিসেল মার্জিন');
  assert.equal(mappedIncome.title, 'Partner Wholesale Deal');
  assert.equal(mappedIncome.sourceOrigin, 'Mirpur Store');
  assert.equal(mappedIncome.paymentMethod, 'Bank Transfer');
  assert.equal(mappedIncome.reference, 'INV-12');
  assert.equal(mappedIncome.createdBy, 'Admin B');
  assert.equal(mappedIncome.migratedFromProfitId, 'prf-77');

  // Demo records skipped by migration
  assert.equal(
    mapLegacyOtherProfitToAccountingIncome({ ...legacyProfit, id: 'demo-p', isDemo: true }),
    null
  );

  // 7. Sidebar catalog & routing: standalone 'costs' tab is gone, legacy 'costs' routes to 'accounting'
  const allCatalogTabIds = ADMIN_NAV_SECTION_DEFS.flatMap((sec) => sec.items.map((it) => it.id));
  assert.ok(!allCatalogTabIds.includes(LEGACY_COSTS_TAB_ID), 'costs tab must be removed from sidebar catalog');
  assert.ok(allCatalogTabIds.includes(ACCOUNTING_MAIN_TAB_ID), 'accounting tab must remain in sidebar catalog');
  assert.equal(isLegacyCostsTab('costs'), true);
  assert.equal(normalizeAccountingMergedTab('costs'), 'accounting');
  assert.equal(isSidebarItemActive('accounting', 'costs'), true);
  const simpleGroups = ADMIN_NAV_SECTION_DEFS.map((s) => ({
    key: s.key,
    title: s.titleBn,
    items: s.items.map((i) => ({ ...i, label: i.labelBn })),
  }));
  assert.equal(findSectionKeyForTab(simpleGroups, 'costs'), 'core');

  // 8. Permission remapping: costs.view, costs.manage, expenses.view, expenses.reports NOT deleted & mapped onto Accounting
  assert.ok(ALL_PERMISSIONS.some((p) => p.id === 'costs.view'), 'costs.view must NOT be deleted');
  assert.ok(ALL_PERMISSIONS.some((p) => p.id === 'costs.manage'), 'costs.manage must NOT be deleted');
  assert.deepEqual([...EXPENSE_PERMISSION_KEYS], ['costs.view', 'costs.manage', 'expenses.view', 'expenses.reports']);

  // Super Admin sees all 6 Accounting sub-tabs
  const superAccess = resolveAccountingAccess('super_admin', []);
  assert.equal(superAccess.canViewTab, true);
  assert.equal(superAccess.isSuperAdmin, true);
  assert.deepEqual(superAccess.allowedSubTabs, [
    'overview',
    'spends',
    'income',
    'partners',
    'investment',
    'profit_rules',
  ]);
  assert.equal(superAccess.canManageSpends, true);
  assert.equal(superAccess.canManageIncomes, true);
  assert.equal(superAccess.canAdjustOrderIncome, true);

  // Manager / custom staff with costs.view + costs.manage see ONLY spends & income (NOT overview/partners/investment/profit_rules)
  const managerAccess = resolveAccountingAccess('manager', ['costs.view', 'costs.manage']);
  assert.equal(managerAccess.canViewTab, true);
  assert.equal(managerAccess.isSuperAdmin, false);
  assert.deepEqual(managerAccess.allowedSubTabs, ['spends', 'income']);
  assert.equal(managerAccess.canManageSpends, true);
  assert.equal(managerAccess.canManageIncomes, true);
  assert.equal(managerAccess.canAdjustOrderIncome, false);
  assert.equal(managerAccess.canPrintStatement, true);

  // Staff with expenses.view or expenses.reports ONLY get read-only spends & income + statement print
  for (const key of ['costs.view', 'expenses.view', 'expenses.reports'] as const) {
    const viewOnlyAccess = resolveAccountingAccess('custom_accountant', [key]);
    assert.equal(viewOnlyAccess.canViewTab, true, `${key} should grant Accounting tab access`);
    assert.deepEqual(viewOnlyAccess.allowedSubTabs, ['spends', 'income']);
    assert.equal(viewOnlyAccess.canManageSpends, false, `${key} alone should be read-only`);
    assert.equal(viewOnlyAccess.canManageIncomes, false);
    assert.equal(viewOnlyAccess.canPrintStatement, true);
    assert.equal(hasPermission('custom_accountant', [key], 'costs.view'), true);
    assert.equal(computeDashboardPermissions('custom_accountant', [key]).canViewFinancials, true);
  }

  // Moderator without expense permissions CANNOT see Accounting in sidebar or global search
  const modAccess = resolveAccountingAccess('moderator', ['orders.view', 'products.view']);
  assert.equal(modAccess.canViewTab, false);
  assert.deepEqual(modAccess.allowedSubTabs, []);

  const modGroups = filterPermittedGroups(simpleGroups, 'moderator', ['orders.view', 'products.view']);
  assert.ok(
    !modGroups.some((g) => g.visibleItems.some((i) => i.id === 'accounting')),
    'Moderator without expense permission must not see Accounting in sidebar'
  );
  const customExpenseTabs = getPermittedSearchableTabs('custom_accountant', ['expenses.view']);
  assert.ok(
    customExpenseTabs.some((t) => t.id === 'accounting'),
    'Staff with expenses.view must see Accounting in global search'
  );

  // 9. Deleted obsolete Costs UI files must not exist
  const rootDir = process.cwd();
  for (const obsoleteRel of [
    'src/components/admin/costs/CostsWorkspace.tsx',
    'src/components/admin/costs/CostEntryDrawer.tsx',
    'src/components/admin/costs/CostsCharts.tsx',
  ]) {
    assert.equal(fs.existsSync(path.join(rootDir, obsoleteRel)), false, `${obsoleteRel} must be deleted`);
  }

  // 10. Accounting components must NOT carry over "অর্ডার থেকে ডেলিভারি চার্জ" strip
  const accountingDir = path.join(rootDir, 'src/components/admin/accounting');
  for (const fname of fs.readdirSync(accountingDir)) {
    if (!fname.endsWith('.tsx')) continue;
    const content = fs.readFileSync(path.join(accountingDir, fname), 'utf8');
    assert.ok(
      !content.includes('অর্ডার থেকে ডেলিভারি চার্জ'),
      `${fname} must NOT contain the removed Costs delivery-charge strip`
    );
  }

  // 11. Firestore rules must accept canonical Cash/bKash/Bank Transfer/Other paymentMethod values
  const rulesText = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
  assert.ok(
    rulesText.includes("'Bank Transfer'"),
    'firestore.rules must accept canonical Bank Transfer paymentMethod'
  );

  console.log('✅ All Accounting × Costs single-ledger merge tests passed!');
}

runTests();
