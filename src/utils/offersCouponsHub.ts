import type { UserRole } from '../types/index.ts';
import { hasPermission } from '../lib/permissions.ts';
import type { AdminTab } from '../components/admin/AdminSidebar.tsx';

export const MERGED_OFFERS_COUPONS_TAB_ID: AdminTab = 'offers-coupons';

export type OffersCouponsSubTab = 'slides' | 'coupons';

export const ORDERED_OFFERS_COUPONS_SUBTABS: readonly OffersCouponsSubTab[] = [
  'slides',
  'coupons',
] as const;

export const LEGACY_OFFERS_COUPONS_TABS: ReadonlySet<string> = new Set([
  'offers-coupons',
  'get-offers',
  'coupons',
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
  return null;
}

/**
 * Resolves the target sub-tab from a legacy sidebar tab ID or explicit subtab query param:
 * - `get-offers` -> `'slides'`
 * - `coupons` -> `'coupons'`
 * - `offers-coupons` + `?subtab=coupons` -> `'coupons'`
 * - Default when opening `offers-coupons`: `'slides'`
 */
export function resolveOffersCouponsSubTabFromRoute(
  tab: string | null | undefined,
  explicitSubTab?: string | null
): OffersCouponsSubTab | null {
  if (tab === 'coupons') return 'coupons';
  if (tab === 'get-offers') return 'slides';
  if (tab === 'offers-coupons') {
    return normalizeOffersCouponsSubTab(explicitSubTab) || 'slides';
  }
  return normalizeOffersCouponsSubTab(explicitSubTab);
}

export interface OffersCouponsPermissionMatrix {
  canViewPopupSlides: boolean;
  canViewCoupons: boolean;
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
 * Preserves each sub-tab's existing permission gate:
 * - পপআপ স্লাইড: popup tab's existing `coupons.view` gate (or `offer_popup.*` / `get_offers.*` if present)
 * - কুপনসমূহ: `coupons.*` keys (`coupons.view`, `coupons.create`, `coupons.edit`, `coupons.delete`)
 * - Merged tab itself: visible if the user has EITHER permission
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

  const canCreateCoupon = hasPermission(currentRole, staffPermissions, 'coupons.create');
  const canEditCoupon = hasPermission(currentRole, staffPermissions, 'coupons.edit');
  const canDeleteCoupon = hasPermission(currentRole, staffPermissions, 'coupons.delete');

  return {
    canViewPopupSlides,
    canViewCoupons,
    canCreateCoupon,
    canEditCoupon,
    canDeleteCoupon,
    canViewMergedTab: canViewPopupSlides || canViewCoupons,
  };
}

export function isOffersCouponsSubTabAllowed(
  subTab: OffersCouponsSubTab,
  perms: OffersCouponsPermissionMatrix
): boolean {
  if (subTab === 'slides') return perms.canViewPopupSlides;
  if (subTab === 'coupons') return perms.canViewCoupons;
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
