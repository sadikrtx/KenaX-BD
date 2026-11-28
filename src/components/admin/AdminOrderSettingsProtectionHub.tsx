import React, { useEffect } from 'react';
import { ShieldAlert } from 'lucide-react';
import type {
  BlockedIpEntry,
  IpBlockingRule,
  Order,
  SiteSettings,
  StaffUser,
  UserRole,
} from '../../types';
import type { AdminTab } from './AdminSidebar';
import { AdminOrderProtection } from './AdminOrderProtection';
import AdminOrderSettings from './AdminOrderSettings';
import { AdminIpManagement } from './AdminIpManagement';
import {
  resolveOrderSecurityPermissions,
  type OrderSecuritySectionKey,
} from '../../utils/orderSecurityHub';
import { useLanguage } from '../../context/LanguageContext';

export interface AdminOrderSettingsProtectionHubProps {
  // Shared auth/role/permissions
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  effectivePermissions?: string[];

  // Navigation & deep-link targeting
  onSelectTab: (tab: AdminTab) => void;
  targetSection?: OrderSecuritySectionKey | null;
  onTargetSectionConsumed?: () => void;

  // Section 1: Order Protection
  orders: Order[];
  onRecordAudit?: (
    action: string,
    module: string,
    targetId?: string,
    details?: string
  ) => void;

  // Section 2: Order Settings
  settings: SiteSettings;
  onUpdateSettings: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  canManageSettings: boolean;

  // Section 3: IP Management
  blockedIps: BlockedIpEntry[];
  ipBlockingRules: IpBlockingRule[];
  onBlockIp: (params: {
    ip: string;
    customerName?: string;
    reason?: string;
    sourceOrderId?: string;
  }) => Promise<void>;
  onUnblockIp: (entry: BlockedIpEntry) => Promise<void>;
  onDeleteBlockedIp: (entry: BlockedIpEntry) => Promise<void>;
  onSaveIpRule: (rule: IpBlockingRule) => Promise<void>;
  onDeleteIpRule: (rule: IpBlockingRule) => Promise<void>;
  onNavigateToOrder?: (orderId: string) => void;
}

const SECTION_ELEMENT_IDS: Record<OrderSecuritySectionKey, string> = {
  protection: 'section-order-protection',
  settings: 'section-order-settings',
  ip: 'section-ip-management',
};

export const AdminOrderSettingsProtectionHub: React.FC<AdminOrderSettingsProtectionHubProps> = ({
  currentRole,
  currentStaff,
  effectivePermissions,
  onSelectTab,
  targetSection,
  onTargetSectionConsumed,
  orders,
  onRecordAudit,
  settings,
  onUpdateSettings,
  canManageSettings,
  blockedIps,
  ipBlockingRules,
  onBlockIp,
  onUnblockIp,
  onDeleteBlockedIp,
  onSaveIpRule,
  onDeleteIpRule,
  onNavigateToOrder,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const perms = resolveOrderSecurityPermissions(
    currentRole,
    effectivePermissions ?? currentStaff?.permissions
  );

  // Smoothly scroll to the requested section when arriving via a legacy route or quick link
  useEffect(() => {
    if (!targetSection) return;
    const targetId = SECTION_ELEMENT_IDS[targetSection];
    if (!targetId) return;

    const timer = window.setTimeout(() => {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      onTargetSectionConsumed?.();
    }, 80);

    return () => window.clearTimeout(timer);
  }, [targetSection, onTargetSectionConsumed]);

  if (!perms.canViewMergedTab) {
    return (
      <div
        data-testid="order-settings-protection-no-access"
        className="max-w-3xl mx-auto py-14 px-4"
      >
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#8B0000] mx-auto flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            {isBn ? 'প্রবেশাধিকার নেই' : 'Access Restricted'}
          </h2>
          <p className="text-sm text-slate-500">
            {isBn
              ? 'এই পেজের কোনো অংশ দেখার অনুমতি আপনার নেই।'
              : 'You do not have permission to view any section of this page.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="order-settings-protection-hub"
      className="max-w-6xl mx-auto space-y-8 sm:space-y-10 pb-10"
    >
      {/* SECTION 1 — সুরক্ষা নিয়ম (Order Protection) */}
      {perms.canViewProtection && (
        <div
          id="section-order-protection"
          data-testid="hub-section-protection"
          className="scroll-mt-6"
        >
          <AdminOrderProtection
            embedded
            orders={orders}
            currentRole={currentRole}
            currentStaff={currentStaff}
            onRecordAudit={onRecordAudit}
          />
        </div>
      )}

      {/* SECTION 2 — অর্ডার সেটিংস (Order Settings) */}
      {perms.canViewOrderSettings && (
        <div
          id="section-order-settings"
          data-testid="hub-section-settings"
          className={`scroll-mt-6 ${
            perms.canViewProtection ? 'pt-8 sm:pt-10 border-t border-slate-200/80' : ''
          }`}
        >
          <AdminOrderSettings
            embedded
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            canManageSettings={canManageSettings}
            onSelectTab={onSelectTab}
          />
        </div>
      )}

      {/* SECTION 3 — আইপি ব্যবস্থাপনা (IP Management) */}
      {perms.canViewIpManagement && (
        <div
          id="section-ip-management"
          data-testid="hub-section-ip"
          className={`scroll-mt-6 ${
            perms.canViewProtection || perms.canViewOrderSettings
              ? 'pt-8 sm:pt-10 border-t border-slate-200/80'
              : ''
          }`}
        >
          <AdminIpManagement
            embedded
            currentRole={currentRole}
            currentStaff={currentStaff}
            blockedIps={blockedIps}
            rules={ipBlockingRules}
            orders={orders}
            onBlockIp={onBlockIp}
            onUnblockIp={onUnblockIp}
            onDeleteBlockedIp={onDeleteBlockedIp}
            onSaveRule={onSaveIpRule}
            onDeleteRule={onDeleteIpRule}
            onNavigateToOrder={onNavigateToOrder}
          />
        </div>
      )}
    </div>
  );
};

export default AdminOrderSettingsProtectionHub;
