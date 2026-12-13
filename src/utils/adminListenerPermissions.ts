import { hasPermission } from '../lib/permissions.ts';
import type { UserRole } from '../types/index.ts';

export type StaffFirebaseAccessLevel =
  | 'moderator'
  | 'manager'
  | 'admin'
  | 'super_admin';

const STAFF_LEVEL_RANK: Record<StaffFirebaseAccessLevel, number> = {
  moderator: 1,
  manager: 2,
  admin: 3,
  super_admin: 4,
};

export function normalizeStaffClaimLevel(
  role?: string | null
): StaffFirebaseAccessLevel | null {
  const clean = String(role || '').trim().toLowerCase();
  if (!clean) return null;
  if (clean === 'super_admin') return 'super_admin';
  if (clean === 'admin') return 'admin';
  if (clean === 'manager') return 'manager';
  if (
    clean === 'moderator' ||
    clean === 'staff' ||
    /^custom_[a-z0-9_]{2,48}$/.test(clean)
  ) {
    return 'moderator';
  }
  return null;
}

export function meetsStaffFirebaseAccessLevel(
  actual: StaffFirebaseAccessLevel | null | undefined,
  required: StaffFirebaseAccessLevel
): boolean {
  if (!actual) return false;
  return STAFF_LEVEL_RANK[actual] >= STAFF_LEVEL_RANK[required];
}

export interface AdminTabDataNeeds {
  isStaffSession: boolean;
  isManagerOrAboveRole: boolean;
  canViewCustomersPerm: boolean;
  canViewSuppliersPerm: boolean;
  canViewFinancialDocsPerm: boolean;
  canViewStockLogsPerm: boolean;
  canViewReviewsPerm: boolean;
  canViewActivityLogsPerm: boolean;
  canListStaffPerm: boolean;
  needsLiveCustomers: boolean;
  needsOverviewSummaryCache: boolean;
  needsOverviewCustomerCache: boolean;
  needsOverviewFinancialCache: boolean;
  needsLiveExpenses: boolean;
  needsLiveOtherProfits: boolean;
  needsLiveSuppliers: boolean;
  needsLiveSourcing: boolean;
  needsLiveReviews: boolean;
  needsLiveActivityLogs: boolean;
  needsStockLogs: boolean;
  needsCustomerStaffNotes: boolean;
  needsStaffFallback: boolean;
  needsCartActivitiesSync: boolean;
  needsIncompleteOrdersSync: boolean;
}

export function resolveAdminTabDataNeeds(params: {
  currentTab: string;
  activeRole: UserRole;
  effectivePermissions: string[];
  hasPassedStaffList: boolean;
}): AdminTabDataNeeds {
  const { currentTab, activeRole, effectivePermissions, hasPassedStaffList } = params;
  const cleanRole = String(activeRole || 'customer').trim().toLowerCase();
  const isStaffSession = Boolean(normalizeStaffClaimLevel(cleanRole));
  const isManagerOrAboveRole =
    cleanRole === 'super_admin' ||
    cleanRole === 'admin' ||
    cleanRole === 'manager';

  const canViewCustomersPerm =
    isStaffSession &&
    hasPermission(activeRole, effectivePermissions, 'customers.view');
  const canViewSuppliersPerm =
    isManagerOrAboveRole &&
    hasPermission(activeRole, effectivePermissions, 'suppliers.view');
  const canViewFinancialDocsPerm =
    isManagerOrAboveRole &&
    (hasPermission(activeRole, effectivePermissions, 'costs.view') ||
      hasPermission(activeRole, effectivePermissions, 'reports.view'));
  const canViewStockLogsPerm =
    isStaffSession &&
    (hasPermission(activeRole, effectivePermissions, 'inventory.view') ||
      hasPermission(activeRole, effectivePermissions, 'reports.view'));
  const canViewReviewsPerm =
    isStaffSession &&
    (hasPermission(activeRole, effectivePermissions, 'reviews.view') ||
      hasPermission(activeRole, effectivePermissions, 'performance.view') ||
      hasPermission(activeRole, effectivePermissions, 'products.view'));
  const canViewActivityLogsPerm =
    isStaffSession &&
    (hasPermission(activeRole, effectivePermissions, 'logs.view') ||
      hasPermission(activeRole, effectivePermissions, 'orders.view') ||
      hasPermission(activeRole, effectivePermissions, 'my_dashboard.view') ||
      hasPermission(activeRole, effectivePermissions, 'performance.view') ||
      hasPermission(activeRole, effectivePermissions, 'roles.view'));
  const canListStaffPerm = cleanRole === 'super_admin';

  const needsLiveCustomers =
    canViewCustomersPerm &&
    (currentTab === 'customers' ||
      currentTab === 'customer-performance' ||
      currentTab === 'wishlist-activities' ||
      currentTab === 'gmail-alerts' ||
      currentTab === 'product-performance' ||
      currentTab === 'reviews' ||
      currentTab === 'reports');

  const needsOverviewSummaryCache = isStaffSession && currentTab === 'overview';
  const needsOverviewCustomerCache =
    needsOverviewSummaryCache && canViewCustomersPerm;
  const needsOverviewFinancialCache =
    needsOverviewSummaryCache && canViewFinancialDocsPerm;

  const needsLiveExpenses =
    canViewFinancialDocsPerm && currentTab === 'reports';
  const needsLiveOtherProfits =
    canViewFinancialDocsPerm && currentTab === 'reports';

  const needsLiveSuppliers =
    canViewSuppliersPerm &&
    (currentTab === 'products' ||
      currentTab === 'product-edit' ||
      currentTab === 'dropshipping' ||
      currentTab === 'inventory' ||
      currentTab === 'product-performance');

  const needsLiveSourcing =
    canViewSuppliersPerm &&
    (currentTab === 'products' ||
      currentTab === 'product-edit' ||
      currentTab === 'dropshipping' ||
      currentTab === 'product-performance');

  const needsLiveReviews =
    canViewReviewsPerm &&
    (currentTab === 'reviews' ||
      currentTab === 'performance' ||
      currentTab === 'product-performance' ||
      currentTab === 'customer-performance');

  const needsLiveActivityLogs =
    canViewActivityLogsPerm &&
    (currentTab === 'logs' ||
      currentTab === 'roles' ||
      currentTab === 'performance' ||
      currentTab === 'my-dashboard' ||
      currentTab === 'orders' ||
      currentTab === 'confirmed-orders' ||
      currentTab === 'reviews');

  const needsStockLogs =
    canViewStockLogsPerm &&
    (currentTab === 'inventory' ||
      currentTab === 'product-performance' ||
      currentTab === 'customer-performance' ||
      currentTab === 'reports');

  const needsCustomerStaffNotes =
    canViewCustomersPerm && currentTab === 'customer-performance';

  const needsStaffFallback =
    canListStaffPerm &&
    (currentTab === 'staff' ||
      currentTab === 'roles' ||
      currentTab === 'reports') &&
    !hasPassedStaffList;

  const needsCartActivitiesSync =
    isStaffSession &&
    currentTab === 'cart-activities' &&
    hasPermission(activeRole, effectivePermissions, 'orders.cart_activities');

  const needsIncompleteOrdersSync =
    isStaffSession &&
    hasPermission(activeRole, effectivePermissions, 'orders.view') &&
    (currentTab === 'incomplete-orders' ||
      currentTab === 'landing-pages' ||
      currentTab === 'orders' ||
      currentTab === 'confirmed-orders');

  return {
    isStaffSession,
    isManagerOrAboveRole,
    canViewCustomersPerm,
    canViewSuppliersPerm,
    canViewFinancialDocsPerm,
    canViewStockLogsPerm,
    canViewReviewsPerm,
    canViewActivityLogsPerm,
    canListStaffPerm,
    needsLiveCustomers,
    needsOverviewSummaryCache,
    needsOverviewCustomerCache,
    needsOverviewFinancialCache,
    needsLiveExpenses,
    needsLiveOtherProfits,
    needsLiveSuppliers,
    needsLiveSourcing,
    needsLiveReviews,
    needsLiveActivityLogs,
    needsStockLogs,
    needsCustomerStaffNotes,
    needsStaffFallback,
    needsCartActivitiesSync,
    needsIncompleteOrdersSync,
  };
}
