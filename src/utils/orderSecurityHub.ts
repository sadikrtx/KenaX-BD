import type { UserRole } from '../types/index.ts';
import { hasPermission } from '../lib/permissions.ts';
import type { AdminTab } from '../components/admin/AdminSidebar.tsx';

export const MERGED_ORDER_SECURITY_TAB_ID: AdminTab = 'order-settings';

export type OrderSecuritySectionKey = 'protection' | 'settings' | 'ip';

export const LEGACY_ORDER_SECURITY_TABS: ReadonlySet<string> = new Set([
  'order-settings',
  'order-protection',
  'ip-management',
]);

export function isMergedOrderSecurityTab(tab: string | null | undefined): boolean {
  return Boolean(tab && LEGACY_ORDER_SECURITY_TABS.has(tab));
}

export function resolveOrderSecurityTargetSection(
  tab: string | null | undefined,
  explicitSection?: string | null
): OrderSecuritySectionKey | null {
  if (explicitSection === 'protection' || explicitSection === 'settings' || explicitSection === 'ip') {
    return explicitSection;
  }
  if (tab === 'order-protection') return 'protection';
  if (tab === 'ip-management') return 'ip';
  return null;
}

export interface OrderSecurityPermissionMatrix {
  canViewProtection: boolean;
  canViewOrderSettings: boolean;
  canViewIpManagement: boolean;
  canViewMergedTab: boolean;
}

/**
 * Resolves section-level visibility for the merged "অর্ডার সেটিংস ও সুরক্ষা" tab:
 * - Section 1 (Order Protection): honors `orders.protection` OR existing `orders.view` gate.
 * - Section 2 (Order Settings): honors `orders.settings` OR existing `orders.view` gate.
 * - Section 3 (IP Management): preserves IP Management's existing `super_admin` + `settings.view` gate.
 * - Merged tab itself: visible if the role has access to AT LEAST ONE of the three sections.
 */
export function resolveOrderSecurityPermissions(
  currentRole: UserRole,
  staffPermissions?: string[]
): OrderSecurityPermissionMatrix {
  const canViewProtection =
    hasPermission(currentRole, staffPermissions, 'orders.protection') ||
    hasPermission(currentRole, staffPermissions, 'orders.view');

  const canViewOrderSettings =
    hasPermission(currentRole, staffPermissions, 'orders.settings') ||
    hasPermission(currentRole, staffPermissions, 'orders.view');

  const canViewIpManagement =
    currentRole === 'super_admin' &&
    hasPermission(currentRole, staffPermissions, 'settings.view');

  return {
    canViewProtection,
    canViewOrderSettings,
    canViewIpManagement,
    canViewMergedTab: canViewProtection || canViewOrderSettings || canViewIpManagement,
  };
}
