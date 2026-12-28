import type { UserRole } from '../types/index.ts';
import { hasPermission } from '../lib/permissions.ts';
import type { AdminTab } from '../components/admin/AdminSidebar.tsx';

export type SettingsSubTab =
  | 'profile'
  | 'hero'
  | 'templates'
  | 'other_pages'
  | 'sections'
  | 'promo_grid'
  | 'promo'
  | 'nav_items'
  | 'seo'
  | 'policies';

export const ORDERED_SETTINGS_SUBTABS: readonly SettingsSubTab[] = [
  'profile',
  'hero',
  'other_pages',
  'seo',
  'policies',
] as const;

export const VALID_SETTINGS_SUBTABS: ReadonlySet<SettingsSubTab> = new Set([
  ...ORDERED_SETTINGS_SUBTABS,
  'templates',
  'sections',
  'nav_items',
  'promo_grid',
  'promo',
]);

export const SETTINGS_MAIN_TAB_ID: AdminTab = 'settings';

export const RELOCATED_SETTINGS_TABS: ReadonlySet<string> = new Set([
  'settings',
  'seo-settings',
  'policies',
]);

export function isRelocatedSettingsTab(tab: string | null | undefined): boolean {
  return Boolean(tab && RELOCATED_SETTINGS_TABS.has(tab));
}

export function normalizeSettingsSubTab(tab?: string | null): SettingsSubTab | null {
  if (!tab) return null;
  if (tab === 'footer' || tab === 'store-profile') return 'profile';
  if (tab === 'seo-settings') return 'seo';
  if (tab === 'header') return 'nav_items';
  if (tab === 'homepage') return 'hero';
  if (tab === 'template' || tab === 'templates') return 'templates';
  if (tab === 'about' || tab === 'contact' || tab === 'trackOrder' || tab === 'checkout' || tab === 'orderSuccess') {
    return 'other_pages';
  }
  if (tab === 'section' || tab === 'sections' || tab === 'promo_grid' || tab === 'promo') {
    return 'sections';
  }
  if (VALID_SETTINGS_SUBTABS.has(tab as SettingsSubTab)) {
    return tab as SettingsSubTab;
  }
  return null;
}

/**
 * Resolves the target Settings sub-tab from a legacy sidebar tab ID or explicit sub-tab query parameter.
 * - `seo-settings` -> `'seo'`
 * - `policies` -> `'policies'`
 * - `settings` + `?subtab=...` -> normalized sub-tab
 */
export function resolveSettingsSubTabFromRoute(
  tab: string | null | undefined,
  explicitSubTab?: string | null
): SettingsSubTab | null {
  if (tab === 'seo-settings') return 'seo';
  if (tab === 'policies') return 'policies';
  return normalizeSettingsSubTab(explicitSubTab);
}

export interface SettingsAreaPermissionMatrix {
  /** Gates the 5 core Store Design / Store Profile sub-tabs */
  canViewCoreSettings: boolean;
  /** Gates the relocated SEO & Meta Tags sub-tab (honors `seo.manage` and any `seo.*` key) */
  canViewSeo: boolean;
  /** Gates editing inside SEO & Meta Tags */
  canEditSeo: boolean;
  /** Gates the relocated Store Policies sub-tab (honors existing `settings.view` or any `policies.*` key) */
  canViewPolicies: boolean;
  /** True when the role can access AT LEAST ONE area inside Settings */
  canViewSettingsTab: boolean;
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
 * Preserves the exact permission gating each area had prior to relocation:
 * - Core Settings (5 areas): `settings.view`
 * - SEO & Meta Tags: `seo.manage` (or any `seo.*` permission)
 * - Store Policies: `settings.view` (or any `policies.*` / `store_policies.*` key)
 * - Top-level Settings entry: visible whenever at least one of the areas is permitted.
 */
export function resolveSettingsAreaPermissions(
  currentRole: UserRole,
  staffPermissions?: string[]
): SettingsAreaPermissionMatrix {
  const canViewCoreSettings = hasPermission(currentRole, staffPermissions, 'settings.view');

  const canViewSeo =
    hasPermission(currentRole, staffPermissions, 'seo.manage') ||
    hasAnyPermissionWithPrefix(currentRole, staffPermissions, 'seo.');

  const canEditSeo =
    canViewSeo &&
    (hasPermission(currentRole, staffPermissions, 'seo.manage') ||
      hasPermission(currentRole, staffPermissions, 'settings.edit') ||
      hasPermission(currentRole, staffPermissions, 'settings.view') ||
      hasAnyPermissionWithPrefix(currentRole, staffPermissions, 'seo.'));

  const canViewPolicies =
    hasPermission(currentRole, staffPermissions, 'settings.view') ||
    hasAnyPermissionWithPrefix(currentRole, staffPermissions, 'policies.') ||
    hasAnyPermissionWithPrefix(currentRole, staffPermissions, 'store_policies.');

  return {
    canViewCoreSettings,
    canViewSeo,
    canEditSeo,
    canViewPolicies,
    canViewSettingsTab: canViewCoreSettings || canViewSeo || canViewPolicies,
  };
}

export function isSettingsSubTabAllowed(
  subTab: SettingsSubTab,
  perms: SettingsAreaPermissionMatrix
): boolean {
  if (subTab === 'seo') return perms.canViewSeo;
  if (subTab === 'policies') return perms.canViewPolicies;
  return perms.canViewCoreSettings;
}

/**
 * Picks the requested sub-tab if permitted; otherwise returns the first permitted sub-tab
 * in canonical order (or null if the role has access to no Settings area).
 */
export function resolveAllowedSettingsSubTab(
  requested: SettingsSubTab | null | undefined,
  perms: SettingsAreaPermissionMatrix
): SettingsSubTab | null {
  if (requested && isSettingsSubTabAllowed(requested, perms)) {
    return requested;
  }
  for (const candidate of ORDERED_SETTINGS_SUBTABS) {
    if (isSettingsSubTabAllowed(candidate, perms)) {
      return candidate;
    }
  }
  return null;
}
