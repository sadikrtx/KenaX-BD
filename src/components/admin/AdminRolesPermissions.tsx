import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  History,
  Info,
  Lock,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  ActivityLog,
  CustomRolePermissionDef,
  RoleDefinition,
  RolePermissionsConfig,
  StaffUser,
  UserRole,
} from '../../types';
import {
  ALL_PERMISSIONS,
  PermissionDefinition,
  buildDefaultRoleDefinitions,
  getLiveCustomPermissions,
  getLiveRoleDefinitions,
  hasPermission,
  mapCustomPermissionsToDefinitions,
} from '../../lib/permissions';
import { saveRolePermissionsToDB } from '../../lib/rolePermissionsStore';
import { useLanguage } from '../../context/LanguageContext';
import {
  formatActivityLogAction,
  formatActivityLogDetails,
} from '../../utils/activityLogFormatter';
import type { AdminTab } from './AdminSidebar';
import { RoleCoverageChart } from './roles/RoleCoverageChart';
import {
  CustomPermissionModal,
  CustomRoleModal,
  DeleteCustomPermissionModal,
  DeleteCustomRoleModal,
  ReverseLookupDrawer,
  SavePermissionsConfirmModal,
} from './roles/RoleModals';
import {
  MatrixViewFilter,
  RoleColorKey,
  buildGroupedPermissions,
  computePermissionChanges,
  computeRoleCoverageStats,
  exportRolesMatrixCsv,
  extractRecentRoleAuditLogs,
  formatRoleAuditDateTime,
  formatRoleNum,
  getPermissionDisplayName,
  getRoleColorTheme,
  getRoleDisplayName,
  isCustomPermission,
  isRoleGranted,
  isSensitivePermission,
  printRolesMatrix,
} from './roles/rolesUtils';
import { useHistoryModal } from '../../utils/navigationHistory';

interface AdminRolesPermissionsProps {
  staffList: StaffUser[];
  activityLogs?: ActivityLog[];
  currentRole: UserRole;
  currentStaff?: StaffUser | null;
  rolePermissionsConfig?: RolePermissionsConfig | null;
  onSelectTab?: (tab: AdminTab) => void;
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId?: string,
    details?: string,
    metadata?: Record<string, any>
  ) => void;
  onReassignStaffRole?: (
    staffIds: string[],
    targetRoleId: string,
    targetPermissions: string[]
  ) => Promise<void> | void;
}

export const AdminRolesPermissions: React.FC<AdminRolesPermissionsProps> = ({
  staffList,
  activityLogs = [],
  currentRole,
  currentStaff,
  rolePermissionsConfig,
  onSelectTab,
  onRecordAuditLog,
  onReassignStaffRole,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  // Super Admin or explicit `roles.manage` holder can edit grants & custom roles (G1, G2)
  const canEditGrants =
    currentRole === 'super_admin' ||
    hasPermission(currentRole, currentStaff?.permissions, 'roles.manage');

  // Baseline custom permissions synced from store
  const baselineCustomPermissions: CustomRolePermissionDef[] = useMemo(() => {
    if (Array.isArray(rolePermissionsConfig?.customPermissions)) {
      return rolePermissionsConfig.customPermissions;
    }
    return getLiveCustomPermissions();
  }, [rolePermissionsConfig]);

  const [customPermissions, setCustomPermissions] = useState<CustomRolePermissionDef[]>(
    baselineCustomPermissions
  );
  useEffect(() => {
    setCustomPermissions(baselineCustomPermissions);
  }, [baselineCustomPermissions]);

  const activePermissions: PermissionDefinition[] = useMemo(
    () => [...ALL_PERMISSIONS, ...mapCustomPermissionsToDefinitions(customPermissions)],
    [customPermissions]
  );

  // Baseline roles synchronized from live Firestore/server store (or seeded 74/64/55/19 defaults)
  const baselineRoles: RoleDefinition[] = useMemo(() => {
    if (rolePermissionsConfig?.roles && rolePermissionsConfig.roles.length > 0) {
      return rolePermissionsConfig.roles;
    }
    const live = getLiveRoleDefinitions();
    return live && live.length > 0 ? live : buildDefaultRoleDefinitions();
  }, [rolePermissionsConfig]);

  // Editable draft copy for batch toggle + sticky save bar (G1)
  const [draftRoles, setDraftRoles] = useState<RoleDefinition[]>(baselineRoles);
  useEffect(() => {
    setDraftRoles(baselineRoles);
  }, [baselineRoles]);

  // UI Controls
  const [searchQuery, setSearchQuery] = useState('');
  const [viewFilter, setViewFilter] = useState<MatrixViewFilter>('all');
  const [focusedRoleId, setFocusedRoleId] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const [compareRoleAId, setCompareRoleAId] = useState<string>('admin');
  const [compareRoleBId, setCompareRoleBId] = useState<string>('manager');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Modals & Drawers
  const [isSaveConfirmOpen, setIsSaveConfirmOpen] = useState(false);
  const [isSavingGrants, setIsSavingGrants] = useState(false);
  const [customRoleModalOpen, setCustomRoleModalOpen] = useState(false);
  const [editingCustomRole, setEditingCustomRole] = useState<RoleDefinition | null>(null);
  const [isSavingCustomRole, setIsSavingCustomRole] = useState(false);
  const [deletingCustomRole, setDeletingCustomRole] = useState<RoleDefinition | null>(null);
  const [isDeletingCustomRole, setIsDeletingCustomRole] = useState(false);
  const [customPermissionModalOpen, setCustomPermissionModalOpen] = useState(false);
  const [isSavingCustomPermission, setIsSavingCustomPermission] = useState(false);
  const [deletingCustomPermission, setDeletingCustomPermission] =
    useState<PermissionDefinition | null>(null);
  const [isDeletingCustomPermission, setIsDeletingCustomPermission] = useState(false);
  const [reverseLookupPerm, setReverseLookupPerm] = useState<PermissionDefinition | null>(null);

  // Register modals & drawer with LIFO history stack
  useHistoryModal(
    isSaveConfirmOpen,
    () => {
      if (!isSavingGrants) setIsSaveConfirmOpen(false);
    },
    'admin-roles-save-confirm'
  );
  useHistoryModal(
    customRoleModalOpen,
    () => {
      if (!isSavingCustomRole) {
        setCustomRoleModalOpen(false);
        setEditingCustomRole(null);
      }
    },
    'admin-roles-custom-role'
  );
  useHistoryModal(
    Boolean(deletingCustomRole),
    () => {
      if (!isDeletingCustomRole) setDeletingCustomRole(null);
    },
    'admin-roles-delete-role'
  );
  useHistoryModal(
    customPermissionModalOpen,
    () => {
      if (!isSavingCustomPermission) setCustomPermissionModalOpen(false);
    },
    'admin-roles-custom-perm'
  );
  useHistoryModal(
    Boolean(deletingCustomPermission),
    () => {
      if (!isDeletingCustomPermission) setDeletingCustomPermission(null);
    },
    'admin-roles-delete-perm'
  );
  useHistoryModal(
    Boolean(reverseLookupPerm),
    () => setReverseLookupPerm(null),
    'admin-roles-reverse-lookup'
  );

  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 4000);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  // Ensure compare selectors always point to valid role IDs
  useEffect(() => {
    if (draftRoles.length >= 2) {
      if (!draftRoles.some((r) => r.id === compareRoleAId)) {
        setCompareRoleAId(draftRoles[0].id);
      }
      if (!draftRoles.some((r) => r.id === compareRoleBId)) {
        setCompareRoleBId(draftRoles[1].id);
      }
    }
  }, [draftRoles, compareRoleAId, compareRoleBId]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToastMessage({ type, text });
  };

  // Single unified computation for Role Cards, Coverage Chart, and Totals Row (Fix 4)
  const coverageStats = useMemo(
    () => computeRoleCoverageStats(draftRoles, staffList, activePermissions),
    [draftRoles, staffList, activePermissions]
  );

  // Dirty changes between baseline and draft (G1)
  const dirtyChanges = useMemo(
    () => computePermissionChanges(baselineRoles, draftRoles, activePermissions),
    [baselineRoles, draftRoles, activePermissions]
  );

  const hasDirtyChanges = dirtyChanges.length > 0;

  // All display groups ordered logically (Fix 2 + Fix 5)
  const allGroups = useMemo(() => buildGroupedPermissions(activePermissions), [activePermissions]);

  const compareRoleA = useMemo(
    () => draftRoles.find((r) => r.id === compareRoleAId) || draftRoles[0],
    [draftRoles, compareRoleAId]
  );
  const compareRoleB = useMemo(
    () => draftRoles.find((r) => r.id === compareRoleBId) || draftRoles[1] || draftRoles[0],
    [draftRoles, compareRoleBId]
  );

  // Scoped matrix groups (Search + G10 view filter + G5 Compare mode)
  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return allGroups
      .map((group) => {
        const matchingPerms = group.permissions.filter((perm) => {
          // 1. Search filter (Fix 2)
          if (q) {
            const matchesText =
              perm.id.toLowerCase().includes(q) ||
              perm.name.toLowerCase().includes(q) ||
              (perm.nameBn || '').toLowerCase().includes(q) ||
              perm.description.toLowerCase().includes(q) ||
              group.titleBn.toLowerCase().includes(q) ||
              group.titleEn.toLowerCase().includes(q);
            if (!matchesText) return false;
          }

          // 2. Compare mode filter (G5)
          if (compareMode && compareRoleA && compareRoleB && compareRoleA.id !== compareRoleB.id) {
            const hasA = isRoleGranted(compareRoleA, perm.id);
            const hasB = isRoleGranted(compareRoleB, perm.id);
            if (hasA === hasB) return false;
          }

          // 3. Matrix view toggles (G10)
          if (viewFilter === 'granted') {
            if (focusedRoleId) {
              const targetRole = draftRoles.find((r) => r.id === focusedRoleId);
              if (targetRole && !isRoleGranted(targetRole, perm.id)) return false;
            } else {
              // At least one editable/defined role or non-super role grants it, or any role grants it
              const anyGranted = draftRoles.some((r) => isRoleGranted(r, perm.id));
              if (!anyGranted) return false;
            }
          } else if (viewFilter === 'diff') {
            const bools = draftRoles.map((r) => isRoleGranted(r, perm.id));
            const first = bools[0];
            if (bools.every((b) => b === first)) return false;
          }

          return true;
        });

        return {
          ...group,
          permissions: matchingPerms,
        };
      })
      .filter((g) => g.permissions.length > 0);
  }, [
    allGroups,
    searchQuery,
    compareMode,
    compareRoleA,
    compareRoleB,
    viewFilter,
    focusedRoleId,
    draftRoles,
  ]);

  // Displayed columns (normal: all roles, compare mode: the two selected roles side-by-side)
  const displayedRoles = useMemo(() => {
    if (compareMode && compareRoleA && compareRoleB) {
      return compareRoleA.id === compareRoleB.id
        ? [compareRoleA]
        : [compareRoleA, compareRoleB];
    }
    return draftRoles;
  }, [compareMode, compareRoleA, compareRoleB, draftRoles]);

  // G8 Recent role permission audit logs
  const recentChanges = useMemo(
    () => extractRecentRoleAuditLogs(activityLogs),
    [activityLogs]
  );

  // Toggle cell in draftRoles (G1)
  const handleToggleCell = (roleId: string, permId: string) => {
    if (!canEditGrants) return;
    if (roleId === 'super_admin') return;

    setDraftRoles((prev) =>
      prev.map((role) => {
        if (role.id !== roleId || role.isLocked) return role;
        const exists = role.permissions.includes(permId);
        const nextPerms = exists
          ? role.permissions.filter((k) => k !== permId)
          : [...role.permissions, permId];
        return {
          ...role,
          permissions: nextPerms,
        };
      })
    );
  };

  const handleDiscardDraft = () => {
    setDraftRoles(baselineRoles);
  };

  // G1 Persist permission grant edits + log every change to Activity Log
  const handleConfirmSaveGrants = async () => {
    if (!canEditGrants || dirtyChanges.length === 0) return;
    setIsSavingGrants(true);
    try {
      const updatedConfig = await saveRolePermissionsToDB(
        draftRoles,
        currentStaff?.name || currentStaff?.email || 'Super Admin',
        customPermissions
      );
      setDraftRoles(updatedConfig.roles);
      if (Array.isArray(updatedConfig.customPermissions)) {
        setCustomPermissions(updatedConfig.customPermissions);
      }

      if (onRecordAuditLog) {
        for (const ch of dirtyChanges) {
          onRecordAuditLog(
            ch.action === 'granted' ? 'Role Permission Granted' : 'Role Permission Revoked',
            'Roles',
            ch.roleId,
            `${currentStaff?.name || 'Super Admin'} ${
              ch.action === 'granted' ? 'granted' : 'revoked'
            } "${ch.permId}" (${ch.permNameBn}) on role "${ch.roleNameBn}" (${ch.roleId})${
              ch.isSensitive ? ' [SENSITIVE]' : ''
            }`,
            {
              roleId: ch.roleId,
              roleName: ch.roleNameBn,
              permissionKey: ch.permId,
              changeType: ch.action,
              sensitive: ch.isSensitive,
            }
          );
        }
      }

      setIsSaveConfirmOpen(false);
      showToast(
        'success',
        isBn
          ? `${formatRoleNum(dirtyChanges.length, true)}টি পারমিশন পরিবর্তন সফলভাবে সংরক্ষিত হয়েছে।`
          : `Saved ${dirtyChanges.length} permission change(s).`
      );
    } catch (err: any) {
      showToast(
        'error',
        err?.message ||
          (isBn ? 'পারমিশন পরিবর্তন সংরক্ষণ করা যায়নি।' : 'Failed to save permission changes.')
      );
    } finally {
      setIsSavingGrants(false);
    }
  };

  // G2 Create / Update Custom Role
  const handleSaveCustomRole = async (payload: {
    id?: string;
    nameBn: string;
    nameEn: string;
    description?: string;
    colorKey: RoleColorKey;
    copyFromRoleId: string | null;
  }) => {
    if (!canEditGrants) return;
    setIsSavingCustomRole(true);
    try {
      const nowIso = new Date().toISOString();
      let nextRoles: RoleDefinition[];
      let createdOrUpdatedId = payload.id || '';

      if (payload.id) {
        nextRoles = draftRoles.map((r) =>
          r.id === payload.id
            ? {
                ...r,
                name: payload.nameEn,
                nameBn: payload.nameBn,
                ...(payload.description ? { description: payload.description } : { description: undefined }),
                colorKey: payload.colorKey,
                updatedAt: nowIso,
              }
            : r
        );
      } else {
        const slugBase = payload.nameEn
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 24);
        const suffix = Date.now().toString(36).slice(-5);
        createdOrUpdatedId = `custom_${slugBase ? `${slugBase}_` : ''}${suffix}`;
        const templateRole = payload.copyFromRoleId
          ? draftRoles.find((r) => r.id === payload.copyFromRoleId)
          : undefined;
        const startingPerms = templateRole
          ? [...templateRole.permissions.filter((k) => k !== '*')]
          : [];

        const newRole: RoleDefinition = {
          id: createdOrUpdatedId,
          name: payload.nameEn,
          nameBn: payload.nameBn,
          ...(payload.description ? { description: payload.description } : {}),
          colorKey: payload.colorKey,
          isSystem: false,
          isLocked: false,
          permissions: startingPerms,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        nextRoles = [...draftRoles, newRole];
      }

      const saved = await saveRolePermissionsToDB(
        nextRoles,
        currentStaff?.name || currentStaff?.email || 'Super Admin',
        customPermissions
      );
      setDraftRoles(saved.roles);

      if (onRecordAuditLog) {
        onRecordAuditLog(
          payload.id ? 'Custom Role Updated' : 'Custom Role Created',
          'Roles',
          createdOrUpdatedId,
          payload.id
            ? `Updated custom role "${payload.nameBn}" (${createdOrUpdatedId})`
            : `Created custom role "${payload.nameBn}" (${createdOrUpdatedId})`,
          { roleId: createdOrUpdatedId, roleName: payload.nameBn }
        );
      }

      setCustomRoleModalOpen(false);
      setEditingCustomRole(null);
      showToast(
        'success',
        payload.id
          ? isBn
            ? 'কাস্টম রোল আপডেট করা হয়েছে।'
            : 'Custom role updated.'
          : isBn
          ? 'নতুন কাস্টম রোল তৈরি হয়েছে। এখন নিচের ম্যাট্রিক্স থেকে অনুমতি নির্ধারণ করতে পারবেন।'
          : 'Custom role created. You can toggle its permissions in the matrix below.'
      );
    } catch (err: any) {
      showToast(
        'error',
        err?.message || (isBn ? 'কাস্টম রোল সংরক্ষণ করা যায়নি।' : 'Failed to save custom role.')
      );
    } finally {
      setIsSavingCustomRole(false);
    }
  };

  // G2 Safe Delete Custom Role (with reassignment if members exist)
  const handleConfirmDeleteCustomRole = async (
    role: RoleDefinition,
    reassignToRoleId?: string
  ) => {
    if (!canEditGrants || role.isSystem) return;
    setIsDeletingCustomRole(true);
    try {
      const affected = staffList.filter(
        (s) => !s.isRemoved && String(s.role || '').toLowerCase() === role.id.toLowerCase()
      );
      if (affected.length > 0 && reassignToRoleId && onReassignStaffRole) {
        const targetRole = draftRoles.find((r) => r.id === reassignToRoleId);
        const targetPerms =
          targetRole?.id === 'super_admin' ? ['*'] : targetRole?.permissions || [];
        await onReassignStaffRole(
          affected.map((s) => s.id),
          reassignToRoleId,
          targetPerms
        );
      }

      const nextRoles = draftRoles.filter((r) => r.id !== role.id);
      const saved = await saveRolePermissionsToDB(
        nextRoles,
        currentStaff?.name || currentStaff?.email || 'Super Admin',
        customPermissions
      );
      setDraftRoles(saved.roles);
      if (focusedRoleId === role.id) setFocusedRoleId(null);

      if (onRecordAuditLog) {
        onRecordAuditLog(
          'Custom Role Deleted',
          'Roles',
          role.id,
          affected.length > 0 && reassignToRoleId
            ? `Reassigned ${affected.length} staff to "${reassignToRoleId}" and deleted custom role "${role.nameBn}" (${role.id})`
            : `Deleted custom role "${role.nameBn}" (${role.id})`,
          { roleId: role.id, reassignedTo: reassignToRoleId }
        );
      }

      setDeletingCustomRole(null);
      showToast(
        'success',
        isBn ? `"${role.nameBn}" রোলটি মুছে ফেলা হয়েছে।` : `Deleted role "${role.name}".`
      );
    } catch (err: any) {
      showToast(
        'error',
        err?.message || (isBn ? 'রোল মুছে ফেলা যায়নি।' : 'Failed to delete role.')
      );
    } finally {
      setIsDeletingCustomRole(false);
    }
  };

  // PART H: Create Custom Permission inside a selected matrix area
  const handleCreateCustomPermission = async (payload: {
    nameBn: string;
    nameEn: string;
    areaGroupId: string;
    description?: string;
  }) => {
    if (!canEditGrants) return;
    setIsSavingCustomPermission(true);
    try {
      const nowIso = new Date().toISOString();
      const slugBase = payload.nameEn
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 28);
      const suffix = Date.now().toString(36).slice(-5);
      const permId = `custom_perm_${slugBase ? `${slugBase}_` : ''}${suffix}`;
      const createdBy = currentStaff?.name || currentStaff?.email || 'Super Admin';

      const newCustomPerm: CustomRolePermissionDef = {
        id: permId,
        name: payload.nameEn,
        nameBn: payload.nameBn,
        areaGroupId: payload.areaGroupId || 'settings',
        ...(payload.description ? { description: payload.description } : {}),
        createdAt: nowIso,
        createdBy,
      };

      const nextCustomPerms = [...customPermissions, newCustomPerm];
      const nextRoles = draftRoles.map((r) =>
        r.id === 'super_admin'
          ? { ...r, permissions: Array.from(new Set([...r.permissions, permId])) }
          : r
      );

      const saved = await saveRolePermissionsToDB(nextRoles, createdBy, nextCustomPerms);
      setCustomPermissions(saved.customPermissions || nextCustomPerms);
      setDraftRoles(saved.roles);

      if (onRecordAuditLog) {
        onRecordAuditLog(
          'Custom Permission Created',
          'Roles',
          permId,
          `Created custom permission "${payload.nameBn}" (${permId}) in area "${payload.areaGroupId}"`,
          { permissionKey: permId, areaGroupId: payload.areaGroupId }
        );
      }

      setCustomPermissionModalOpen(false);
      showToast(
        'success',
        isBn
          ? `"${payload.nameBn}" কাস্টম পারমিশন যোগ করা হয়েছে।`
          : `Custom permission "${payload.nameEn}" added.`
      );
    } catch (err: any) {
      showToast(
        'error',
        err?.message ||
          (isBn ? 'কাস্টম পারমিশন যোগ করা যায়নি।' : 'Failed to create custom permission.')
      );
    } finally {
      setIsSavingCustomPermission(false);
    }
  };

  // PART H: Delete Custom Permission and revoke it from all roles
  const handleConfirmDeleteCustomPermission = async (perm: PermissionDefinition) => {
    if (!canEditGrants || !isCustomPermission(perm)) return;
    setIsDeletingCustomPermission(true);
    try {
      const nextCustomPerms = customPermissions.filter((p) => p.id !== perm.id);
      const nextRoles = draftRoles.map((r) => ({
        ...r,
        permissions: r.permissions.filter((k) => k !== perm.id),
      }));

      const saved = await saveRolePermissionsToDB(
        nextRoles,
        currentStaff?.name || currentStaff?.email || 'Super Admin',
        nextCustomPerms
      );
      setCustomPermissions(saved.customPermissions || nextCustomPerms);
      setDraftRoles(saved.roles);

      if (reverseLookupPerm?.id === perm.id) {
        setReverseLookupPerm(null);
      }

      if (onRecordAuditLog) {
        onRecordAuditLog(
          'Custom Permission Deleted',
          'Roles',
          perm.id,
          `Deleted custom permission "${perm.nameBn || perm.name}" (${perm.id})`,
          { permissionKey: perm.id }
        );
      }

      setDeletingCustomPermission(null);
      showToast(
        'success',
        isBn
          ? `"${getPermissionDisplayName(perm, true)}" পারমিশনটি মুছে ফেলা হয়েছে।`
          : `Deleted custom permission "${getPermissionDisplayName(perm, false)}".`
      );
    } catch (err: any) {
      showToast(
        'error',
        err?.message ||
          (isBn ? 'কাস্টম পারমিশন মুছে ফেলা যায়নি।' : 'Failed to delete custom permission.')
      );
    } finally {
      setIsDeletingCustomPermission(false);
    }
  };

  const toggleGroupCollapsed = (groupId: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const setAllGroupsExpanded = (expanded: boolean) => {
    if (expanded) {
      setCollapsedGroups({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of allGroups) next[g.id] = true;
      setCollapsedGroups(next);
    }
  };

  const handlePrint = () => {
    const filterBits: string[] = [];
    if (searchQuery.trim()) filterBits.push(`"${searchQuery.trim()}"`);
    if (compareMode && compareRoleA && compareRoleB) {
      filterBits.push(
        `${getRoleDisplayName(compareRoleA, isBn)} vs ${getRoleDisplayName(compareRoleB, isBn)}`
      );
    }
    if (viewFilter === 'granted') filterBits.push(isBn ? 'শুধু দেওয়া আছে' : 'Granted Only');
    if (viewFilter === 'diff') filterBits.push(isBn ? 'শুধু পার্থক্য' : 'Differences Only');
    const summary = filterBits.length > 0 ? filterBits.join(' · ') : isBn ? 'পূর্ণ ম্যাট্রিক্স' : 'Full Matrix';

    printRolesMatrix(filteredGroups, displayedRoles, coverageStats, summary, isBn);
  };

  const handleExportCsv = () => {
    exportRolesMatrixCsv(filteredGroups, displayedRoles, isBn);
  };

  const deletingRoleMembers = useMemo(() => {
    if (!deletingCustomRole) return [];
    return staffList.filter(
      (s) =>
        !s.isRemoved &&
        String(s.role || '').toLowerCase() === deletingCustomRole.id.toLowerCase()
    );
  }, [deletingCustomRole, staffList]);

  return (
    <div className="min-h-screen bg-[#FFF9EC] text-slate-900 px-3 sm:px-6 py-5 sm:py-6 pb-24 space-y-5 overflow-x-hidden">
      {/* Toast Feedback */}
      {toastMessage && (
        <div
          role="status"
          className={`fixed top-20 right-4 z-50 max-w-sm rounded-2xl border px-4 py-3 shadow-lg flex items-center gap-2.5 text-xs sm:text-sm font-semibold ${
            toastMessage.type === 'success'
              ? 'bg-white border-[#0F766E]/35 text-[#0F766E]'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Top Page Bar: ONE Heading ("রোল ও পারমিশন"), NO subtitles (Fix 1 + E) */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-[#0F766E] text-white flex items-center justify-center shadow-xs shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 truncate">
            {isBn ? 'রোল ও পারমিশন' : 'Roles & Permissions'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#0F766E]" />
            <span>{isBn ? 'CSV এক্সপোর্ট' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-[#0F766E]" />
            <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
          </button>
          {canEditGrants && (
            <>
              <button
                type="button"
                onClick={() => setCustomPermissionModalOpen(true)}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-[#0F766E] bg-white hover:bg-[#0F766E]/8 text-[#0F766E] text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{isBn ? 'নতুন পারমিশন' : 'New Permission'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingCustomRole(null);
                  setCustomRoleModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{isBn ? 'নতুন কাস্টম রোল' : 'New Custom Role'}</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Role Cards Grid (B + G4) */}
      <section
        aria-label={isBn ? 'সংজ্ঞায়িত রোলসমূহ' : 'Defined Roles'}
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5"
      >
        {coverageStats.map((stat) => {
          const { role, grantedCount, totalCount, percent, memberCount } = stat;
          const theme = getRoleColorTheme(role.colorKey);
          const isFocused = focusedRoleId === role.id;

          return (
            <div
              key={role.id}
              onClick={() =>
                setFocusedRoleId((prev) => (prev === role.id ? null : role.id))
              }
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setFocusedRoleId((prev) => (prev === role.id ? null : role.id));
                }
              }}
              className={`group rounded-2xl bg-white border p-4 transition-all cursor-pointer select-none shadow-xs ${
                isFocused
                  ? `ring-2 ${theme.cardRing}`
                  : 'border-slate-200/90 hover:border-[#0F766E]/45 hover:shadow-sm'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-3">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${theme.chipBg} ${theme.chipText} ${theme.chipBorder}`}
                >
                  <span className={`w-2 h-2 rounded-full ${theme.dotBg}`} />
                  <span className="truncate">{getRoleDisplayName(role, isBn)}</span>
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  {role.isLocked && (
                    <span
                      title={isBn ? 'পূর্ণ অ্যাক্সেস (লকড)' : 'Full Access (Locked)'}
                      className="p-1 rounded-lg bg-[#0F766E]/10 text-[#0F766E]"
                    >
                      <Lock className="w-3.5 h-3.5" />
                    </span>
                  )}
                  {!role.isSystem && canEditGrants && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingCustomRole(role);
                          setCustomRoleModalOpen(true);
                        }}
                        aria-label={isBn ? 'রোল সম্পাদনা' : 'Edit role'}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#0F766E] hover:bg-[#0F766E]/10 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeletingCustomRole(role);
                        }}
                        aria-label={isBn ? 'রোল মুছুন' : 'Delete role'}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-2 mb-2">
                <div className="text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums">
                  {formatRoleNum(grantedCount, isBn)}
                  <span className="text-sm font-semibold text-slate-400">
                    /{formatRoleNum(totalCount, isBn)}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-bold tabular-nums">
                  {formatRoleNum(percent, isBn)}%
                </span>
              </div>

              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden mb-3">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${percent}%`,
                    backgroundColor: theme.chartHex,
                  }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Users className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    {isBn
                      ? `${formatRoleNum(memberCount, true)} জন সদস্য`
                      : `${memberCount} member(s)`}
                  </span>
                </span>
                {isFocused && (
                  <span className="text-[11px] font-bold text-[#0F766E]">
                    {isBn ? 'ফিল্টার সক্রিয়' : 'Focused'}
                  </span>
                )}
              </div>

              {/* Render stored description ONLY if it actually exists (B: custom roles only; system roles stay clean) */}
              {role.description && (
                <p className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500 line-clamp-2">
                  {role.description}
                </p>
              )}
            </div>
          );
        })}
      </section>

      {/* C3 Coverage Bar Chart Directly Beneath Role Cards */}
      <RoleCoverageChart
        stats={coverageStats}
        selectedRoleId={focusedRoleId}
        onSelectRole={(rid) =>
          setFocusedRoleId((prev) => (prev === rid ? null : rid))
        }
        isBn={isBn}
      />

      {/* Functional Lines: Enforcement (Fix 6 + G3) & Muse Separation (Fix 7) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="bg-white rounded-2xl border border-[#0F766E]/25 px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-slate-700 shadow-2xs">
          <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
          <span className="font-medium">
            {isBn
              ? 'এই ম্যাট্রিক্সের অনুমতিগুলো সুপার অ্যাডমিন এখান থেকেই সম্পাদনা করতে পারবেন এবং এগুলো সাইডবার মেনু, ট্যাব রুট গার্ড ও ফিচার অ্যাক্সেস নিয়ন্ত্রণে সরাসরি ব্যবহৃত হয়।'
              : 'Grants here are editable by the Super Admin and are enforced across sidebar navigation, tab route guards, and in-tab feature checks.'}
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-amber-200/90 px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-slate-700 shadow-2xs">
          <Info className="w-4 h-4 text-[#B45309] shrink-0" />
          <span className="font-medium">
            {isBn
              ? `এই ট্যাবের রোল-পারমিশন (অ্যাডমিন প্যানেলের স্টাফদের জন্য · ${formatRoleNum(
                  activePermissions.length,
                  true
                )}টি পারমিশন) Muse Permissions (SYSTEM) থেকে আলাদা।`
              : `Role permissions in this tab (for admin panel staff · ${activePermissions.length} permissions) are separate from Muse Permissions (SYSTEM).`}
          </span>
        </div>
      </div>

      {/* Search, View Filters (G10), Compare Mode (G5) & Legend (Fix 2) */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1 min-w-0 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isBn
                  ? 'পারমিশনের নাম, কী বা মডিউল খুঁজুন...'
                  : 'Search permission label, key, or area...'
              }
              className="w-full h-10 pl-10 pr-9 rounded-xl border border-slate-200 bg-[#FFF9EC]/45 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={isBn ? 'খোঁজা মুছুন' : 'Clear search'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* G10 View Toggles + G5 Compare Mode + Expand/Collapse */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={isBn ? 'ম্যাট্রিক্স ফিল্টার' : 'Matrix filter'}
              className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1"
            >
              {(
                [
                  { id: 'all', bn: 'সব', en: 'All' },
                  { id: 'granted', bn: 'শুধু দেওয়া আছে', en: 'Granted' },
                  { id: 'diff', bn: 'শুধু পার্থক্য', en: 'Differences' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    viewFilter === tab.id
                      ? 'bg-[#0F766E] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isBn ? tab.bn : tab.en}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setCompareMode((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                compareMode
                  ? 'bg-[#F2A007]/15 border-[#F2A007] text-amber-900'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>{isBn ? 'দুটি রোল তুলনা' : 'Compare Roles'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAllGroupsExpanded(true)}
              className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              {isBn ? 'সব খুলুন' : 'Expand All'}
            </button>
            <button
              type="button"
              onClick={() => setAllGroupsExpanded(false)}
              className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              {isBn ? 'সব গুটিয়ে নিন' : 'Collapse All'}
            </button>
          </div>
        </div>

        {/* G5 Compare Role Pickers */}
        {compareMode && (
          <div className="rounded-xl bg-[#FFF9EC] border border-[#F2A007]/45 px-3.5 py-2.5 flex flex-wrap items-center gap-2.5 text-xs">
            <span className="font-bold text-amber-900">
              {isBn ? 'তুলনার রোল:' : 'Comparing:'}
            </span>
            <select
              value={compareRoleAId}
              onChange={(e) => setCompareRoleAId(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
            >
              {draftRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {getRoleDisplayName(r, isBn)}
                </option>
              ))}
            </select>
            <span className="font-bold text-slate-500">vs</span>
            <select
              value={compareRoleBId}
              onChange={(e) => setCompareRoleBId(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
            >
              {draftRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {getRoleDisplayName(r, isBn)}
                </option>
              ))}
            </select>
            {focusedRoleId && (
              <button
                type="button"
                onClick={() => setFocusedRoleId(null)}
                className="ml-auto text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                {isBn ? 'কার্ড ফোকাস সরান' : 'Clear focus'}
              </button>
            )}
          </div>
        )}

        {/* Functional One-Line Legend (Circular SVG icons) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#0F766E] text-white shrink-0">
                <Check className="w-3 h-3 stroke-[3]" />
              </span>
              <span>{isBn ? 'অনুমতি আছে' : 'Granted'}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-slate-100 border border-slate-200 text-slate-400 shrink-0">
                <X className="w-3 h-3 stroke-[2.4]" />
              </span>
              <span>{isBn ? 'অনুমতি নেই' : 'Denied'}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
              <span>{isBn ? 'সংবেদনশীল পারমিশন' : 'Sensitive Permission'}</span>
            </span>
          </div>

          {focusedRoleId && (
            <button
              type="button"
              onClick={() => setFocusedRoleId(null)}
              className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
            >
              {isBn
                ? `ফোকাস: ${getRoleDisplayName(
                    draftRoles.find((r) => r.id === focusedRoleId) || draftRoles[0],
                    true
                  )} (রিসেট করুন)`
                : 'Clear role focus'}
            </button>
          )}
        </div>
      </section>

      {/* Grouped Collapsible Soft Cards Matrix (Fix 2 + Fix 5 + G1 + G4 + G6 + G7) */}
      <section className="space-y-4">
        {filteredGroups.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
            <p className="text-sm font-bold text-slate-800">
              {compareMode && compareRoleAId === compareRoleBId
                ? isBn
                  ? 'তুলনা করার জন্য দুটি ভিন্ন রোল নির্বাচন করুন।'
                  : 'Select two different roles to compare.'
                : compareMode
                ? isBn
                  ? 'নির্বাচিত দুটি রোলের মধ্যে কোনো পার্থক্য নেই।'
                  : 'No differences between the two selected roles.'
                : isBn
                ? 'এই ফিল্টার অনুযায়ী কোনো পারমিশন পাওয়া যায়নি।'
                : 'No permissions match the current filter.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setViewFilter('all');
                setCompareMode(false);
                setFocusedRoleId(null);
              }}
              className="px-4 py-2 rounded-xl bg-[#0F766E]/10 text-[#0F766E] text-xs font-bold cursor-pointer"
            >
              {isBn ? 'সব ফিল্টার রিসেট করুন' : 'Reset filters'}
            </button>
          </div>
        ) : (
          filteredGroups.map((group) => {
            const fullGroup = allGroups.find((g) => g.id === group.id) || group;
            const isCollapsed = !!collapsedGroups[group.id];

            // Per-role subtotals computed from all permissions in this group (Fix 2)
            const subtotalsLine = displayedRoles
              .map((r) => {
                const count = fullGroup.permissions.filter((p) => isRoleGranted(r, p.id)).length;
                return `${getRoleDisplayName(r, isBn)} ${formatRoleNum(
                  count,
                  isBn
                )}/${formatRoleNum(fullGroup.permissions.length, isBn)}`;
              })
              .join(' · ');

            return (
              <div
                key={group.id}
                className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
              >
                {/* Collapsible Group Header with Per-Role Subtotals */}
                <button
                  type="button"
                  onClick={() => toggleGroupCollapsed(group.id)}
                  className="w-full px-4 sm:px-5 py-3.5 bg-slate-50/75 hover:bg-[#FFF9EC]/75 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-[#0F766E] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#0F766E] shrink-0" />
                    )}
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">
                      {isBn ? group.titleBn : group.titleEn}
                    </h2>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-bold text-slate-600 tabular-nums">
                      {formatRoleNum(group.permissions.length, isBn)}
                    </span>
                  </div>

                  <span className="text-xs font-semibold text-slate-600 tabular-nums">
                    {subtotalsLine}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left min-w-[520px] sm:min-w-[600px]">
                      <thead className="sticky top-0 z-10 bg-[#0F766E] text-white">
                        <tr>
                          <th className="sticky left-0 z-20 bg-[#0F766E] px-3 sm:px-4 py-2.5 text-xs font-bold min-w-[165px] sm:min-w-[230px] border-r border-white/15">
                            {isBn ? 'পারমিশন' : 'Permission'}
                          </th>
                          {displayedRoles.map((r) => {
                            const isFocusedCol = focusedRoleId === r.id;
                            return (
                              <th
                                key={r.id}
                                className={`px-2 sm:px-3 py-2.5 text-xs font-bold text-center whitespace-nowrap min-w-[84px] sm:min-w-[105px] ${
                                  isFocusedCol ? 'bg-[#0b5c56]' : ''
                                }`}
                              >
                                <div className="inline-flex items-center gap-1">
                                  <span>{getRoleDisplayName(r, isBn)}</span>
                                  {r.isLocked && <Lock className="w-3 h-3 opacity-80" />}
                                </div>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-slate-100">
                        {group.permissions.map((perm) => {
                          const sensitive = isSensitivePermission(perm);
                          const customPerm = isCustomPermission(perm);
                          const isCompareDiffRow =
                            compareMode &&
                            compareRoleA &&
                            compareRoleB &&
                            isRoleGranted(compareRoleA, perm.id) !==
                              isRoleGranted(compareRoleB, perm.id);

                          return (
                            <tr
                              key={perm.id}
                              className="group hover:bg-[#FFF9EC]/75 transition-colors"
                            >
                              {/* Sticky First Column: Click opens G6 Reverse Lookup Drawer */}
                              <td className="sticky left-0 z-10 bg-white group-hover:bg-[#FFF9EC]/95 px-3 sm:px-4 py-2 border-r border-slate-100">
                                <div className="flex items-center justify-between gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setReverseLookupPerm(perm)}
                                    className="text-left flex-1 min-w-0 group/row cursor-pointer"
                                    title={
                                      isBn
                                        ? 'কার কার এই অনুমতি আছে দেখতে ক্লিক করুন'
                                        : 'Click to inspect roles and staff holding this permission'
                                    }
                                  >
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-xs sm:text-sm font-semibold text-slate-900 group-hover/row:text-[#0F766E] transition-colors">
                                        {getPermissionDisplayName(perm, isBn)}
                                      </span>
                                      {customPerm && (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#0F766E]/10 border border-[#0F766E]/25 text-[10px] font-bold text-[#0F766E]">
                                          {isBn ? 'কাস্টম' : 'Custom'}
                                        </span>
                                      )}
                                      {sensitive && (
                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-300/80 text-[10px] font-bold text-amber-800">
                                          {isBn ? 'সংবেদনশীল' : 'Sensitive'}
                                        </span>
                                      )}
                                    </div>
                                    <span className="block text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                                      {perm.id}
                                    </span>
                                  </button>
                                  {customPerm && canEditGrants && (
                                    <button
                                      type="button"
                                      onClick={() => setDeletingCustomPermission(perm)}
                                      aria-label={isBn ? 'কাস্টম পারমিশন মুছুন' : 'Delete custom permission'}
                                      title={isBn ? 'কাস্টম পারমিশন মুছুন' : 'Delete custom permission'}
                                      className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>

                              {displayedRoles.map((r) => {
                                const granted = isRoleGranted(r, perm.id);
                                const isFocusedCol = focusedRoleId === r.id;
                                const isLocked = r.id === 'super_admin' || r.isLocked;
                                const canToggleThisCell = canEditGrants && !isLocked;

                                const baseRole = baselineRoles.find((b) => b.id === r.id);
                                const wasGranted = baseRole
                                  ? isRoleGranted(baseRole, perm.id)
                                  : granted;
                                const isChangedCell = wasGranted !== granted;

                                return (
                                  <td
                                    key={`${perm.id}:${r.id}`}
                                    className={`px-2 sm:px-3 py-1.5 text-center transition-colors ${
                                      isChangedCell
                                        ? 'bg-[#F2A007]/15'
                                        : isCompareDiffRow
                                        ? granted
                                          ? 'bg-[#0F766E]/8'
                                          : 'bg-[#FFF9EC]'
                                        : isFocusedCol
                                        ? 'bg-[#0F766E]/5'
                                        : ''
                                    }`}
                                  >
                                    {canToggleThisCell ? (
                                      <button
                                        type="button"
                                        onClick={() => handleToggleCell(r.id, perm.id)}
                                        aria-label={`${getRoleDisplayName(r, isBn)}: ${getPermissionDisplayName(
                                          perm,
                                          isBn
                                        )} (${granted ? 'Granted' : 'Denied'})`}
                                        aria-pressed={granted}
                                        className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl hover:bg-slate-100/70 transition-colors cursor-pointer"
                                      >
                                        <span
                                          className={`inline-flex items-center justify-center w-7 h-7 rounded-full transition-all ${
                                            granted
                                              ? 'bg-[#0F766E] text-white shadow-2xs'
                                              : 'bg-slate-100 border border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-600'
                                          }`}
                                        >
                                          {granted ? (
                                            <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                                          ) : (
                                            <X className="w-3.5 h-3.5 stroke-[2.2]" />
                                          )}
                                        </span>
                                      </button>
                                    ) : (
                                      <span className="inline-flex items-center justify-center min-w-[44px] min-h-[44px]">
                                        <span
                                          className={`inline-flex items-center justify-center w-7 h-7 rounded-full ${
                                            granted
                                              ? 'bg-[#0F766E]/90 text-white'
                                              : 'bg-slate-100 text-slate-300'
                                          }`}
                                        >
                                          {granted ? (
                                            <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                                          ) : (
                                            <X className="w-3.5 h-3.5 stroke-[2.2]" />
                                          )}
                                        </span>
                                      </span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* Totals Summary Row Card */}
        <div className="bg-white rounded-2xl border-2 border-[#0F766E]/30 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left min-w-[520px] sm:min-w-[600px]">
              <tbody>
                <tr className="bg-[#FFF9EC]/75">
                  <td className="sticky left-0 z-10 bg-[#FFF9EC] px-3 sm:px-4 py-3.5 text-xs sm:text-sm font-extrabold text-slate-900 min-w-[165px] sm:min-w-[230px] border-r border-slate-200">
                    {isBn
                      ? `সর্বমোট অনুমোদন (${formatRoleNum(activePermissions.length, true)}টি পারমিশন)`
                      : `Total Granted (${activePermissions.length} Permissions)`}
                  </td>
                  {displayedRoles.map((r) => {
                    const stat = coverageStats.find((s) => s.role.id === r.id);
                    const g = stat?.grantedCount ?? 0;
                    const tot = stat?.totalCount ?? activePermissions.length;
                    const pct = stat?.percent ?? 0;

                    return (
                      <td
                        key={`total:${r.id}`}
                        className="px-2 sm:px-3 py-3.5 text-center whitespace-nowrap min-w-[84px] sm:min-w-[105px]"
                      >
                        <div className="text-xs sm:text-sm font-extrabold text-[#0F766E] tabular-nums">
                          {formatRoleNum(g, isBn)}/{formatRoleNum(tot, isBn)}
                        </div>
                        <div className="text-[11px] font-bold text-slate-600 tabular-nums">
                          {formatRoleNum(pct, isBn)}%
                        </div>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* G8: সাম্প্রতিক পরিবর্তন (Recent Grant & Role Changes from Activity Log) */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <History className="w-4 h-4" />
            </div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              {isBn ? 'সাম্প্রতিক পরিবর্তন' : 'Recent Changes'}
            </h2>
          </div>

          {onSelectTab && (
            <button
              type="button"
              onClick={() => onSelectTab('logs')}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
            >
              <span>{isBn ? 'সম্পূর্ণ অ্যাক্টিভিটি লগ দেখুন' : 'View Full Activity Logs'}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {recentChanges.length === 0 ? (
          <p className="text-xs sm:text-sm text-slate-500 py-2">
            {isBn
              ? 'এখনো কোনো রোল বা পারমিশন পরিবর্তনের রেকর্ড নেই।'
              : 'No role or permission changes have been recorded yet.'}
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentChanges.map((log) => (
              <div
                key={log.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900">{log.staffName}</span>
                    <span
                      className={`px-2 py-0.5 rounded-md font-bold ${
                        /revoked|deleted/i.test(log.action || '')
                          ? 'bg-red-50 text-red-700'
                          : 'bg-[#0F766E]/10 text-[#0F766E]'
                      }`}
                    >
                      {formatActivityLogAction(log.action, isBn)}
                    </span>
                  </div>
                  <p className="text-slate-600 break-words">{formatActivityLogDetails(log, isBn)}</p>
                </div>
                <span className="text-[11px] font-medium text-slate-500 tabular-nums shrink-0">
                  {formatRoleAuditDateTime(log.timestamp, isBn)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* G1: Sticky Save Bar on Dirty State */}
      {hasDirtyChanges && canEditGrants && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-xl bg-slate-900 text-white rounded-2xl shadow-2xl border border-slate-700 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
            <span className="w-2.5 h-2.5 rounded-full bg-[#F2A007] animate-pulse shrink-0" />
            <span>
              {isBn
                ? `${formatRoleNum(dirtyChanges.length, true)}টি অসংরক্ষিত পরিবর্তন`
                : `${dirtyChanges.length} unsaved change(s)`}
            </span>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={handleDiscardDraft}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-600 hover:bg-slate-800 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isBn ? 'বাতিল' : 'Discard'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsSaveConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isBn ? 'সংরক্ষণ করুন' : 'Save Changes'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Modals & Drawers (G1 Save Confirm, G2 Custom Role Create/Edit/Delete, G6 Reverse Lookup) */}
      <SavePermissionsConfirmModal
        isOpen={isSaveConfirmOpen}
        changes={dirtyChanges}
        isSaving={isSavingGrants}
        isBn={isBn}
        onClose={() => setIsSaveConfirmOpen(false)}
        onConfirm={handleConfirmSaveGrants}
      />

      <CustomRoleModal
        isOpen={customRoleModalOpen}
        editingRole={editingCustomRole}
        existingRoles={draftRoles}
        isBn={isBn}
        isSaving={isSavingCustomRole}
        onClose={() => {
          setCustomRoleModalOpen(false);
          setEditingCustomRole(null);
        }}
        onSave={handleSaveCustomRole}
      />

      <DeleteCustomRoleModal
        role={deletingCustomRole}
        affectedStaff={deletingRoleMembers}
        availableTargetRoles={draftRoles.filter((r) => r.id !== deletingCustomRole?.id)}
        isBn={isBn}
        isProcessing={isDeletingCustomRole}
        onClose={() => setDeletingCustomRole(null)}
        onConfirmDelete={handleConfirmDeleteCustomRole}
      />

      <ReverseLookupDrawer
        permission={reverseLookupPerm}
        roles={draftRoles}
        staffList={staffList}
        isBn={isBn}
        onClose={() => setReverseLookupPerm(null)}
      />

      <CustomPermissionModal
        isOpen={customPermissionModalOpen}
        existingPermissions={activePermissions}
        isBn={isBn}
        isSaving={isSavingCustomPermission}
        onClose={() => setCustomPermissionModalOpen(false)}
        onSave={handleCreateCustomPermission}
      />

      <DeleteCustomPermissionModal
        permission={deletingCustomPermission}
        isBn={isBn}
        isProcessing={isDeletingCustomPermission}
        onClose={() => setDeletingCustomPermission(null)}
        onConfirmDelete={handleConfirmDeleteCustomPermission}
      />
    </div>
  );
};

export default AdminRolesPermissions;
