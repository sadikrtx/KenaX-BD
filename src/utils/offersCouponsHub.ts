import type { UserRole } from '../types/index.ts';
import { hasPermission } from '../lib/permissions.ts';
import type { AdminTab } from '../components/admin/AdminSidebar.tsx';

export const MERGED_OFFERS_COUPONS_TAB_ID: AdminTab = 'offers-coupons';

export type OffersCouponsSubTab = 'slides' | 'coupons' | 'sales-pop';

export const ORDERED_OFFERS_COUPONS_SUBTABS: readonly OffersCouponsSubTab[] = [
  'slides',
  'coupons',
  'sales-pop',
] as const;

export const LEGACY_OFFERS_COUPONS_TABS: ReadonlySet<string> = new Set([
  'offers-coupons',
  'get-offers',
  'coupons',
  'sales-pop',
]);

export function isMergedOffersCouponsTab(tab: string | null | undefined): boolean {
  return Boolean(tab && LEGACY_OFFERS_COUPONS_TABS.has(tab));
}

export function normalizeOffersCouponsSubTab(
  raw?: string | null
): OffersCouponsSubTab | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'slides' || cleaned === 'get-offers' || cleaned === 'popup') {
    return 'slides';
  }
  if (cleaned === 'coupons') {
    return 'coupons';
  }
  if (cleaned === 'sales-pop' || cleaned === 'salespop' || cleaned === 'sales-notifications') {
    return 'sales-pop';
  }
  return null;
}

/**
 * Resolves the target sub-tab from a legacy sidebar tab ID or explicit subtab query param:
 * - `get-offers` -> `'slides'`
 * - `coupons` -> `'coupons'`
 * - `sales-pop` -> `'sales-pop'`
 * - `offers-coupons` + `?subtab=coupons|sales-pop` -> target sub-tab
 * - Default when opening `offers-coupons`: `'slides'`
 */
export function resolveOffersCouponsSubTabFromRoute(
  tab: string | null | undefined,
  explicitSubTab?: string | null
): OffersCouponsSubTab | null {
  if (tab === 'coupons') return 'coupons';
  if (tab === 'get-offers') return 'slides';
  if (tab === 'sales-pop') return 'sales-pop';
  if (tab === 'offers-coupons') {
    return normalizeOffersCouponsSubTab(explicitSubTab) || 'slides';
  }
  return normalizeOffersCouponsSubTab(explicitSubTab);
}

export interface OffersCouponsPermissionMatrix {
  canViewPopupSlides: boolean;
  canViewCoupons: boolean;
  canViewSalesPop: boolean;
  canCreateCoupon: boolean;
  canEditCoupon: boolean;
  canDeleteCoupon: boolean;
  canViewMergedTab: boolean;
}

function hasAnyPermissionWithPrefix(
  currentRole: UserRole,
  staffPermissions: string[] | undefined,
  prefix: string
): boolean {
  if (currentRole === 'super_admin') return true;
  if (!Array.isArray(staffPermissions)) return false;
  return staffPermissions.some((p) => p === '*' || p.startsWith(prefix));
}

/**
 * Preserves each sub-tab's permission gate:
 * - পপআপ স্লাইড: `coupons.view` or `offer_popup.*` / `get_offers.*`
 * - কুপনসমূহ: `coupons.*`
 * - ক্রয় নোটিফিকেশন: `coupons.view` / `coupons.*` / `offer_popup.*` / `sales_pop.*`
 * - Merged tab itself: visible if the user has ANY sub-tab permission
 */
export function resolveOffersCouponsPermissions(
  currentRole: UserRole,
  staffPermissions?: string[]
): OffersCouponsPermissionMatrix {
  const canViewPopupSlides =
    hasPermission(currentRole, staffPermissions, 'coupons.view') ||
    hasAnyPermissionWithPrefix(currentRole, staffPermissions, 'offer_popup.') ||
    hasAnyPermissionWithPrefix(currentRole, staffPermissions, 'get_offers.');

  const canViewCoupons =
    hasPermission(currentRole, staffPermissions, 'coupons.view') ||
    hasAnyPermissionWithPrefix(currentRole, staffPermissions, 'coupons.');

  const canViewSalesPop =
    hasPermission(currentRole, staffPermissions, 'coupons.view') ||
    hasAnyPermissionWithPrefix(currentRole, staffPermissions, 'coupons.') ||
    hasAnyPermissionWithPrefix(currentRole, staffPermissions, 'offer_popup.') ||
    hasAnyPermissionWithPrefix(currentRole, staffPermissions, 'sales_pop.');

  const canCreateCoupon = hasPermission(currentRole, staffPermissions, 'coupons.create');
  const canEditCoupon = hasPermission(currentRole, staffPermissions, 'coupons.edit');
  const canDeleteCoupon = hasPermission(currentRole, staffPermissions, 'coupons.delete');

  return {
    canViewPopupSlides,
    canViewCoupons,
    canViewSalesPop,
    canCreateCoupon,
    canEditCoupon,
    canDeleteCoupon,
    canViewMergedTab: canViewPopupSlides || canViewCoupons || canViewSalesPop,
  };
}

export function isOffersCouponsSubTabAllowed(
  subTab: OffersCouponsSubTab,
  perms: OffersCouponsPermissionMatrix
): boolean {
  if (subTab === 'slides') return perms.canViewPopupSlides;
  if (subTab === 'coupons') return perms.canViewCoupons;
  if (subTab === 'sales-pop') return perms.canViewSalesPop;
  return false;
}

export function resolveAllowedOffersCouponsSubTab(
  requested: OffersCouponsSubTab | null | undefined,
  perms: OffersCouponsPermissionMatrix
): OffersCouponsSubTab | null {
  if (requested && isOffersCouponsSubTabAllowed(requested, perms)) {
    return requested;
  }
  for (const candidate of ORDERED_OFFERS_COUPONS_SUBTABS) {
    if (isOffersCouponsSubTabAllowed(candidate, perms)) {
      return candidate;
    }
  }
  return null;
}
