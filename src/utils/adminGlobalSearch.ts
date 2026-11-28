import type { Order, Product, StaffUser, UserRole } from '../types/index.ts';
import { hasPermission } from '../lib/permissions.ts';
import type { AdminTab } from '../components/admin/AdminSidebar.tsx';
import type { ResolvedCustomerIdentity } from '../components/admin/customers/customerIdentityEngine.ts';
import {
  normalizeCustomerPhone,
  getOrderPrimaryPhone,
  getOrderRawPhone,
} from '../components/admin/customers/customerIdentityEngine.ts';
import {
  normalizeSearchText,
  scoreSearchTextMatch,
  scoreSidebarItemMatch,
} from './adminSidebarNav.ts';
import type { SearchableAdminTab } from './adminTabCatalog.ts';

export type GlobalSearchResultKind = 'tab' | 'order' | 'product' | 'customer';

export interface GlobalSearchRecentItem {
  key: string; // e.g. 'tab:courier-khata', 'order:KB-1001', 'product:p-1', 'customer:phone:017...'
  kind: GlobalSearchResultKind;
  targetId: string; // tabId, order.id, product.id, or customer.identityKey
  titleBn: string;
  titleEn: string;
  subtitleBn?: string;
  subtitleEn?: string;
  timestamp: number;
}

export interface GlobalSearchOrderHit {
  order: Order;
  orderNumber: string;
  customerName: string;
  phone: string;
  totalAmount: number;
  status: string;
  score: number;
}

export interface GlobalSearchProductHit {
  product: Product;
  nameBn: string;
  nameEn: string;
  sku: string;
  price: number;
  thumbnail: string;
  score: number;
}

export interface GlobalSearchCustomerHit {
  identity: ResolvedCustomerIdentity;
  displayName: string;
  phone: string;
  totalOrders: number;
  netSpend: number;
  score: number;
}

export interface GlobalSearchTabHit {
  tab: SearchableAdminTab;
  score: number;
}

export interface AdminGlobalSearchResults {
  tabs: GlobalSearchTabHit[];
  orders: GlobalSearchOrderHit[];
  products: GlobalSearchProductHit[];
  customers: GlobalSearchCustomerHit[];
  totalCount: number;
}

export const MAX_RECENT_SEARCH_ITEMS = 8;
export const DEFAULT_RECOMMENDED_TAB_IDS: AdminTab[] = [
  'overview',
  'orders',
  'products',
  'courier-khata',
  'customers',
  'inventory',
];

const RECENT_STORAGE_PREFIX = 'kenax_admin_gs_recent_v1_';
const TAB_FREQ_STORAGE_PREFIX = 'kenax_admin_gs_tab_freq_v1_';

/**
 * Per-user storage scope: strictly isolates recent searches & visited frequencies
 * so no staff account can ever see another user's recent items.
 */
export function getGlobalSearchUserKey(
  currentStaff: Pick<StaffUser, 'id' | 'email'> | null | undefined,
  currentRole: UserRole
): string {
  const idPart = String(currentStaff?.id || '').trim();
  if (idPart) return `staff_${idPart}`;
  const emailPart = String(currentStaff?.email || '').trim().toLowerCase();
  if (emailPart) return `email_${emailPart}`;
  return `role_${String(currentRole || 'guest').trim().toLowerCase()}`;
}

export function getRecentSearchStorageKey(
  currentStaff: Pick<StaffUser, 'id' | 'email'> | null | undefined,
  currentRole: UserRole
): string {
  return `${RECENT_STORAGE_PREFIX}${getGlobalSearchUserKey(currentStaff, currentRole)}`;
}

export function getTabFrequencyStorageKey(
  currentStaff: Pick<StaffUser, 'id' | 'email'> | null | undefined,
  currentRole: UserRole
): string {
  return `${TAB_FREQ_STORAGE_PREFIX}${getGlobalSearchUserKey(currentStaff, currentRole)}`;
}

function getSafeStorage(storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {}
  return null;
}

export function loadRecentSearchItems(
  currentStaff: Pick<StaffUser, 'id' | 'email'> | null | undefined,
  currentRole: UserRole,
  storageOverride?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): GlobalSearchRecentItem[] {
  const store = getSafeStorage(storageOverride);
  if (!store) return [];
  try {
    const raw = store.getItem(getRecentSearchStorageKey(currentStaff, currentRole));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is GlobalSearchRecentItem =>
          Boolean(x && typeof x.key === 'string' && typeof x.kind === 'string' && typeof x.targetId === 'string')
      )
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
      .slice(0, MAX_RECENT_SEARCH_ITEMS);
  } catch {
    return [];
  }
}

export function saveRecentSearchItems(
  items: GlobalSearchRecentItem[],
  currentStaff: Pick<StaffUser, 'id' | 'email'> | null | undefined,
  currentRole: UserRole,
  storageOverride?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): void {
  const store = getSafeStorage(storageOverride);
  if (!store) return;
  try {
    const trimmed = items.slice(0, MAX_RECENT_SEARCH_ITEMS);
    store.setItem(getRecentSearchStorageKey(currentStaff, currentRole), JSON.stringify(trimmed));
  } catch {}
}

export function recordRecentSearchItem(
  item: Omit<GlobalSearchRecentItem, 'timestamp'> & { timestamp?: number },
  currentStaff: Pick<StaffUser, 'id' | 'email'> | null | undefined,
  currentRole: UserRole,
  storageOverride?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): GlobalSearchRecentItem[] {
  const current = loadRecentSearchItems(currentStaff, currentRole, storageOverride);
  const entry: GlobalSearchRecentItem = {
    ...item,
    timestamp: item.timestamp ?? Date.now(),
  };
  const next = [entry, ...current.filter((existing) => existing.key !== entry.key)].slice(
    0,
    MAX_RECENT_SEARCH_ITEMS
  );
  saveRecentSearchItems(next, currentStaff, currentRole, storageOverride);
  return next;
}

export function removeRecentSearchItem(
  key: string,
  currentStaff: Pick<StaffUser, 'id' | 'email'> | null | undefined,
  currentRole: UserRole,
  storageOverride?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): GlobalSearchRecentItem[] {
  const current = loadRecentSearchItems(currentStaff, currentRole, storageOverride);
  const next = current.filter((item) => item.key !== key);
  saveRecentSearchItems(next, currentStaff, currentRole, storageOverride);
  return next;
}

export function clearRecentSearchItems(
  currentStaff: Pick<StaffUser, 'id' | 'email'> | null | undefined,
  currentRole: UserRole,
  storageOverride?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): GlobalSearchRecentItem[] {
  const store = getSafeStorage(storageOverride);
  if (store) {
    try {
      store.removeItem(getRecentSearchStorageKey(currentStaff, currentRole));
    } catch {}
  }
  return [];
}

export function loadTabVisitFrequencies(
  currentStaff: Pick<StaffUser, 'id' | 'email'> | null | undefined,
  currentRole: UserRole,
  storageOverride?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): Record<string, number> {
  const store = getSafeStorage(storageOverride);
  if (!store) return {};
  try {
    const raw = store.getItem(getTabFrequencyStorageKey(currentStaff, currentRole));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, number>;
  } catch {
    return {};
  }
}

export function recordAdminTabVisit(
  tabId: AdminTab,
  currentStaff: Pick<StaffUser, 'id' | 'email'> | null | undefined,
  currentRole: UserRole,
  storageOverride?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): Record<string, number> {
  const store = getSafeStorage(storageOverride);
  const freq = loadTabVisitFrequencies(currentStaff, currentRole, store);
  const next: Record<string, number> = {
    ...freq,
    [tabId]: Math.max(0, Number(freq[tabId]) || 0) + 1,
  };
  if (store) {
    try {
      store.setItem(getTabFrequencyStorageKey(currentStaff, currentRole), JSON.stringify(next));
    } catch {}
  }
  return next;
}

/**
 * Returns up to `limit` Recommended tabs combining:
 * 1. User's most frequently visited tabs (persisted per user), AND
 * 2. Smart role defaults (overview, orders, products, courier-khata, ...)
 * STRICTLY filtered through `permittedTabs` so locked tabs never appear.
 */
export function getRecommendedAdminTabs(params: {
  permittedTabs: SearchableAdminTab[];
  currentStaff: Pick<StaffUser, 'id' | 'email'> | null | undefined;
  currentRole: UserRole;
  limit?: number;
  storageOverride?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
}): SearchableAdminTab[] {
  const { permittedTabs, currentStaff, currentRole, limit = 6, storageOverride } = params;
  if (permittedTabs.length === 0) return [];

  const tabMap = new Map<AdminTab, SearchableAdminTab>();
  for (const t of permittedTabs) tabMap.set(t.id, t);

  const freq = loadTabVisitFrequencies(currentStaff, currentRole, storageOverride);
  const frequentTabIds = Object.entries(freq)
    .filter(([tabId, count]) => count > 0 && tabMap.has(tabId as AdminTab))
    .sort((a, b) => b[1] - a[1])
    .map(([tabId]) => tabId as AdminTab);

  const result: SearchableAdminTab[] = [];
  const added = new Set<AdminTab>();

  for (const id of frequentTabIds) {
    if (result.length >= limit) break;
    const found = tabMap.get(id);
    if (found && !added.has(id)) {
      result.push(found);
      added.add(id);
    }
  }

  for (const id of DEFAULT_RECOMMENDED_TAB_IDS) {
    if (result.length >= limit) break;
    const found = tabMap.get(id);
    if (found && !added.has(id)) {
      result.push(found);
      added.add(id);
    }
  }

  // If restricted role lacks several defaults, fill cleanly with other permitted tabs
  for (const tab of permittedTabs) {
    if (result.length >= limit) break;
    if (!added.has(tab.id)) {
      result.push(tab);
      added.add(tab.id);
    }
  }

  return result;
}

/**
 * Filters a user's Recent items against live RBAC permissions & live entity existence,
 * ensuring no restricted tab, order, product, or customer ever appears after a permission change.
 */
export function filterValidRecentItems(
  items: GlobalSearchRecentItem[],
  params: {
    permittedTabs: SearchableAdminTab[];
    currentRole: UserRole;
    staffPermissions: string[];
    orders: Order[];
    products: Product[];
    resolvedCustomers: ResolvedCustomerIdentity[];
  }
): GlobalSearchRecentItem[] {
  const { permittedTabs, currentRole, staffPermissions, orders, products, resolvedCustomers } = params;
  const permittedTabIds = new Set(permittedTabs.map((t) => t.id));
  const canViewOrders = hasPermission(currentRole, staffPermissions, 'orders.view');
  const canViewProducts = hasPermission(currentRole, staffPermissions, 'products.view');
  const canViewCustomers = hasPermission(currentRole, staffPermissions, 'customers.view');

  const orderSet = canViewOrders ? new Set(orders.map((o) => o.id)) : new Set<string>();
  const productSet = canViewProducts ? new Set(products.map((p) => p.id)) : new Set<string>();
  const customerSet = canViewCustomers
    ? new Set(resolvedCustomers.map((c) => c.identityKey))
    : new Set<string>();

  return items.filter((item) => {
    if (item.kind === 'tab') return permittedTabIds.has(item.targetId as AdminTab);
    if (item.kind === 'order') return canViewOrders && orderSet.has(item.targetId);
    if (item.kind === 'product') return canViewProducts && productSet.has(item.targetId);
    if (item.kind === 'customer') return canViewCustomers && customerSet.has(item.targetId);
    return false;
  });
}

function stripHashPrefix(value: string): string {
  return value.replace(/^#+/, '').trim();
}

function scoreOrderMatch(order: Order, rawQuery: string): number {
  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) return 0;

  const qStripped = stripHashPrefix(qNorm);
  const idNorm = normalizeSearchText(order.id);
  const siteNumNorm = normalizeSearchText(order.siteOrderNumber || '');
  const rawPhone = normalizeSearchText(getOrderRawPhone(order));
  const normPhone = normalizeCustomerPhone(getOrderPrimaryPhone(order));
  const deliveryPhone = normalizeCustomerPhone(order.deliveryMobile);

  let bestScore = 0;

  // 1. Order ID / Site Order Number matching
  if (qStripped) {
    if (idNorm === qStripped || siteNumNorm === qStripped) {
      bestScore = Math.max(bestScore, 140);
    } else if (idNorm.startsWith(qStripped) || siteNumNorm.startsWith(qStripped)) {
      bestScore = Math.max(bestScore, 110);
    } else if (idNorm.includes(qStripped) || (siteNumNorm && siteNumNorm.includes(qStripped))) {
      bestScore = Math.max(bestScore, 85);
    }
  }

  // 2. Customer phone number matching (supports 01..., 8801..., Bangla digits, partial digits >= 3 chars)
  const qDigits = qNorm.replace(/\D/g, '');
  const qPhoneNorm = normalizeCustomerPhone(qNorm);
  if (qDigits.length >= 3) {
    if (
      (normPhone && qPhoneNorm && normPhone === qPhoneNorm) ||
      (deliveryPhone && qPhoneNorm && deliveryPhone === qPhoneNorm) ||
      (normPhone && normPhone === qDigits)
    ) {
      bestScore = Math.max(bestScore, 135);
    } else if (
      (normPhone && normPhone.includes(qDigits)) ||
      (deliveryPhone && deliveryPhone.includes(qDigits)) ||
      rawPhone.replace(/\D/g, '').includes(qDigits)
    ) {
      bestScore = Math.max(bestScore, 95);
    }
  }

  return bestScore;
}

function scoreProductMatch(product: Product, rawQuery: string): number {
  const q = normalizeSearchText(rawQuery);
  if (!q) return 0;

  const variantSkus = Array.isArray(product.variants)
    ? product.variants.map((v) => v?.sku).filter(Boolean).join(' ')
    : '';

  const textScore = scoreSearchTextMatch(
    [product.name, product.banglaName, product.sku, variantSkus, product.category, product.brand],
    q
  );

  // Boost exact SKU matches cleanly
  const skuNorm = normalizeSearchText(product.sku || '');
  if (skuNorm && skuNorm === q) return Math.max(textScore, 150);
  if (skuNorm && skuNorm.startsWith(q)) return Math.max(textScore, 125);

  return textScore;
}

function scoreCustomerMatch(customer: ResolvedCustomerIdentity, rawQuery: string): number {
  const q = normalizeSearchText(rawQuery);
  if (!q) return 0;

  let bestScore = scoreSearchTextMatch(
    [customer.displayName, customer.namesUsed.join(' ')],
    q
  );

  const qDigits = q.replace(/\D/g, '');
  const qPhoneNorm = normalizeCustomerPhone(q);
  if (qDigits.length >= 3) {
    const exactPhone = customer.allPhones.some(
      (p) => p === qDigits || (qPhoneNorm && p === qPhoneNorm)
    );
    if (exactPhone) {
      bestScore = Math.max(bestScore, 140);
    } else if (customer.allPhones.some((p) => p.includes(qDigits))) {
      bestScore = Math.max(bestScore, 100);
    }
  }

  return bestScore;
}

/**
 * Executes Global Search across permitted Tabs, Orders, Products, and Customers.
 * Strict RBAC: if a staff member lacks orders.view / products.view / customers.view,
 * that domain is NEVER searched or returned.
 */
export function executeAdminGlobalSearch(params: {
  query: string;
  permittedTabs: SearchableAdminTab[];
  orders: Order[];
  products: Product[];
  resolvedCustomers: ResolvedCustomerIdentity[];
  currentRole: UserRole;
  staffPermissions: string[];
  maxPerGroup?: number;
}): AdminGlobalSearchResults {
  const {
    query,
    permittedTabs,
    orders,
    products,
    resolvedCustomers,
    currentRole,
    staffPermissions,
    maxPerGroup = 8,
  } = params;

  const trimmed = normalizeSearchText(query);
  if (!trimmed) {
    return { tabs: [], orders: [], products: [], customers: [], totalCount: 0 };
  }

  // 1. Tabs / Pages (already permission-filtered & gated via permittedTabs)
  const tabs: GlobalSearchTabHit[] = [];
  for (const tab of permittedTabs) {
    const score = scoreSidebarItemMatch(tab, trimmed);
    if (score > 0) {
      tabs.push({ tab, score });
    }
  }
  tabs.sort((a, b) => b.score - a.score);
  const topTabs = tabs.slice(0, maxPerGroup);

  // 2. Orders — hard permission gate
  const canViewOrders = hasPermission(currentRole, staffPermissions, 'orders.view');
  const orderHits: GlobalSearchOrderHit[] = [];
  if (canViewOrders) {
    const seenOrderIds = new Set<string>();
    for (const order of orders) {
      if (!order || !order.id || seenOrderIds.has(order.id)) continue;
      seenOrderIds.add(order.id);
      const score = scoreOrderMatch(order, trimmed);
      if (score > 0) {
        orderHits.push({
          order,
          orderNumber: String(order.siteOrderNumber || order.id),
          customerName: String(order.customerName || order.deliveryName || 'Customer').trim(),
          phone: getOrderRawPhone(order) || getOrderPrimaryPhone(order),
          totalAmount: Math.max(0, Number(order.totalAmount) || 0),
          status: String(order.orderStatus || 'Pending'),
          score,
        });
      }
    }
    orderHits.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const tsB = new Date(b.order.createdAt || b.order.updatedAt || 0).getTime() || 0;
      const tsA = new Date(a.order.createdAt || a.order.updatedAt || 0).getTime() || 0;
      return tsB - tsA;
    });
  }
  const topOrders = orderHits.slice(0, maxPerGroup);

  // 3. Products — hard permission gate
  const canViewProducts = hasPermission(currentRole, staffPermissions, 'products.view');
  const productHits: GlobalSearchProductHit[] = [];
  if (canViewProducts) {
    for (const product of products) {
      if (!product || !product.id) continue;
      const score = scoreProductMatch(product, trimmed);
      if (score > 0) {
        productHits.push({
          product,
          nameBn: String(product.banglaName || product.name || '').trim(),
          nameEn: String(product.name || product.banglaName || '').trim(),
          sku: String(product.sku || '').trim(),
          price: Math.max(0, Number(product.price) || 0),
          thumbnail: Array.isArray(product.images) && product.images[0] ? product.images[0] : '',
          score,
        });
      }
    }
    productHits.sort((a, b) => b.score - a.score);
  }
  const topProducts = productHits.slice(0, maxPerGroup);

  // 4. Customers — hard permission gate
  const canViewCustomers = hasPermission(currentRole, staffPermissions, 'customers.view');
  const customerHits: GlobalSearchCustomerHit[] = [];
  if (canViewCustomers) {
    for (const identity of resolvedCustomers) {
      const score = scoreCustomerMatch(identity, trimmed);
      if (score > 0) {
        customerHits.push({
          identity,
          displayName: identity.displayName,
          phone: identity.primaryPhone,
          totalOrders: identity.totalOrders,
          netSpend: identity.netSpend,
          score,
        });
      }
    }
    customerHits.sort((a, b) => b.score - a.score || b.totalOrders - a.totalOrders);
  }
  const topCustomers = customerHits.slice(0, maxPerGroup);

  return {
    tabs: topTabs,
    orders: topOrders,
    products: topProducts,
    customers: topCustomers,
    totalCount: topTabs.length + topOrders.length + topProducts.length + topCustomers.length,
  };
}
