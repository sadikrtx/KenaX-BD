import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  GitMerge,
  Printer,
  Search,
  Shield,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ActivityLog, Order, StaffUser, UserRole } from '../../types';
import { subscribeToRoleDefinitionRegistry } from '../../lib/permissions';
import { useLanguage } from '../../context/LanguageContext';
import {
  STAFF_ROLE_ORDER,
  StaffRoleKey,
  exportStaffCsv,
  formatNum,
  formatStaffDateOnly,
  formatStaffDateTime,
  formatStaffPhoneDisplay,
  getDuplicateEmailGroups,
  getRoleLabel,
  getRoleMeta,
  getStaffGuardState,
  getStaffInitials,
  getStaffPermissionSummary,
  isStaffActiveStatus,
  isStaffInactive30Days,
  isStaffOnlineNow,
  isStaffSuspendedStatus,
  normalizeRoleKey,
  printStaffList,
  sortStaffDeterministically,
} from './staff/staffUtils';
import {
  StaffPermissionsBarCard,
  StaffRoleBreakdownCard,
  StaffStatusSummaryStrip,
} from './staff/StaffCharts';
import { StaffProfileDrawer } from './staff/StaffProfileDrawer';
import {
  StaffDeleteConfirmModal,
  StaffDuplicateMergeModal,
  StaffFormModal,
  StaffPermissionsMatrixModal,
  StaffSuspendConfirmModal,
} from './staff/StaffModals';
import { StaffRowActions } from './staff/StaffRowActions';
import { useHistoryModal } from '../../utils/navigationHistory';
import {
  formatBanglaRelativeTime,
  isStaffPresenceOnline,
  type LiveTeamMemberStatus,
} from '../../lib/staffPresenceService';

interface AdminStaffProps {
  staffList: StaffUser[];
  onAddStaff: (staff: StaffUser) => Promise<void> | void;
  onUpdateStaff: (staff: StaffUser) => Promise<void> | void;
  onDeleteStaff: (staffId: string) => Promise<void> | void;
  onRestoreStaff?: (staffId: string) => Promise<void> | void;
  onToggleStaffStatus: (staffId: string) => Promise<void> | void;
  onMergeDuplicateStaff?: (mergedSurvivor: StaffUser, removeStaffId: string) => Promise<void> | void;
  orders?: Order[];
  activityLogs?: ActivityLog[];
  currentRole: UserRole;
  currentStaff?: StaffUser | null;
  liveTeamPresence?: LiveTeamMemberStatus[];
  presenceNowTick?: number;
}

const PAGE_SIZE = 10;

export const AdminStaff: React.FC<AdminStaffProps> = ({
  staffList,
  onAddStaff,
  onUpdateStaff,
  onDeleteStaff,
  onRestoreStaff,
  onToggleStaffStatus,
  onMergeDuplicateStaff,
  orders,
  activityLogs,
  currentRole,
  currentStaff,
  liveTeamPresence = [],
  presenceNowTick = Date.now(),
}) => {
  const presenceByStaffId = useMemo(() => {
    const map = new Map<string, LiveTeamMemberStatus>();
    for (const m of liveTeamPresence) {
      map.set(m.staffId, m);
    }
    return map;
  }, [liveTeamPresence]);

  const { language } = useLanguage();
  const isBn = language === 'bn';
  const isSuperAdmin = currentRole === 'super_admin';

  // Re-render Staff counts immediately when Roles & Permissions config updates
  const [, setRoleConfigRev] = useState(0);
  useEffect(() => {
    return subscribeToRoleDefinitionRegistry(() => setRoleConfigRev((n) => n + 1));
  }, []);

  // Filter & pagination state
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | StaffRoleKey>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended' | 'removed'>('all');
  const [currentPage, setCurrentPage] = useState(1);

  // Modals & Profile Drawer state
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffUser | null>(null);
  const [profileStaffId, setProfileStaffId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<StaffUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StaffUser | null>(null);
  const [mergeRecords, setMergeRecords] = useState<StaffUser[] | null>(null);
  const [isMatrixOpen, setIsMatrixOpen] = useState(false);

  // Register drawer & modals with LIFO history stack
  useHistoryModal(
    Boolean(profileStaffId),
    () => setProfileStaffId(null),
    'admin-staff-profile-drawer'
  );
  useHistoryModal(
    isFormModalOpen,
    () => setIsFormModalOpen(false),
    'admin-staff-form-modal'
  );
  useHistoryModal(
    Boolean(suspendTarget),
    () => {
      if (!isStatusProcessing) setSuspendTarget(null);
    },
    'admin-staff-suspend-modal'
  );
  useHistoryModal(
    Boolean(deleteTarget),
    () => setDeleteTarget(null),
    'admin-staff-delete-modal'
  );
  useHistoryModal(
    Boolean(mergeRecords),
    () => setMergeRecords(null),
    'admin-staff-merge-modal'
  );
  useHistoryModal(
    isMatrixOpen,
    () => setIsMatrixOpen(false),
    'admin-staff-matrix-modal'
  );

  const [actionError, setActionError] = useState<string | null>(null);
  const [isStatusProcessing, setIsStatusProcessing] = useState(false);

  // Partition lists honestly & sort deterministically so rows never jump or flicker
  const nonRemovedStaff = useMemo(
    () => sortStaffDeterministically(staffList.filter((s) => !s.isRemoved)),
    [staffList]
  );
  const removedStaff = useMemo(
    () => sortStaffDeterministically(staffList.filter((s) => Boolean(s.isRemoved))),
    [staffList]
  );
  const activeCount = useMemo(
    () => nonRemovedStaff.filter((s) => isStaffActiveStatus(s)).length,
    [nonRemovedStaff]
  );
  const suspendedCount = useMemo(
    () => nonRemovedStaff.filter((s) => isStaffSuspendedStatus(s)).length,
    [nonRemovedStaff]
  );

  // Duplicate email detection (Fix 1)
  const duplicateEmailGroups = useMemo(
    () => getDuplicateEmailGroups(nonRemovedStaff),
    [nonRemovedStaff]
  );

  // Filtered staff list
  const filteredStaff = useMemo(() => {
    const base =
      statusFilter === 'removed'
        ? removedStaff
        : statusFilter === 'active'
        ? nonRemovedStaff.filter((s) => isStaffActiveStatus(s))
        : statusFilter === 'suspended'
        ? nonRemovedStaff.filter((s) => isStaffSuspendedStatus(s))
        : nonRemovedStaff;

    const q = searchQuery.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');

    return base.filter((s) => {
      if (roleFilter !== 'all' && normalizeRoleKey(s.role) !== roleFilter) {
        return false;
      }
      if (!q) return true;
      const nameMatch = (s.name || '').toLowerCase().includes(q);
      const emailMatch = (s.email || '').toLowerCase().includes(q);
      const rawPhone = (s.phone || '').toLowerCase();
      const displayPhone = formatStaffPhoneDisplay(s.phone).toLowerCase();
      const phoneDigits = rawPhone.replace(/\D/g, '');
      const phoneMatch =
        rawPhone.includes(q) ||
        displayPhone.includes(q) ||
        (qDigits.length >= 3 && phoneDigits.includes(qDigits));
      return nameMatch || emailMatch || phoneMatch;
    });
  }, [nonRemovedStaff, removedStaff, roleFilter, statusFilter, searchQuery]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, roleFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredStaff.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedStaff = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredStaff.slice(start, start + PAGE_SIZE);
  }, [filteredStaff, safePage]);

  const profileStaff = useMemo(
    () => (profileStaffId ? staffList.find((s) => s.id === profileStaffId) || null : null),
    [profileStaffId, staffList]
  );

  // Active filter summary text (Fix 7: clear Bangla words, never "(2 / 2)")
  const hasActiveFilters =
    roleFilter !== 'all' || statusFilter !== 'all' || searchQuery.trim().length > 0;

  const filterTagParts = useMemo(() => {
    const parts: string[] = [];
    if (roleFilter !== 'all') {
      parts.push(getRoleLabel(roleFilter, isBn));
    }
    if (statusFilter !== 'all') {
      const labelMap = {
        active: isBn ? 'সক্রিয়' : 'Active',
        suspended: isBn ? 'স্থগিত' : 'Suspended',
        removed: isBn ? 'অপসারিত' : 'Removed',
      };
      parts.push(labelMap[statusFilter]);
    }
    if (searchQuery.trim()) {
      parts.push(`"${searchQuery.trim()}"`);
    }
    return parts;
  }, [roleFilter, statusFilter, searchQuery, isBn]);

  const totalInStatusPool = statusFilter === 'removed' ? removedStaff.length : nonRemovedStaff.length;

  const filteredSummaryText = useMemo(() => {
    if (!hasActiveFilters) {
      return isBn
        ? `মোট ${formatNum(nonRemovedStaff.length, true)} জন স্টাফ`
        : `${nonRemovedStaff.length} total staff`;
    }
    const filterLabel = filterTagParts.join(' · ');
    return isBn
      ? `${formatNum(totalInStatusPool, true)}টির মধ্যে ${formatNum(filteredStaff.length, true)}টি দেখাচ্ছে — ফিল্টার: ${filterLabel}`
      : `Showing ${filteredStaff.length} of ${totalInStatusPool} — Filter: ${filterLabel}`;
  }, [hasActiveFilters, nonRemovedStaff.length, totalInStatusPool, filteredStaff.length, filterTagParts, isBn]);

  const clearAllFilters = () => {
    setRoleFilter('all');
    setStatusFilter('all');
    setSearchQuery('');
  };

  const openAddModal = () => {
    setEditingStaff(null);
    setIsFormModalOpen(true);
  };

  const openEditModal = (staff: StaffUser) => {
    setEditingStaff(staff);
    setIsFormModalOpen(true);
  };

  const handleConfirmSuspendToggle = async (target: StaffUser) => {
    setActionError(null);
    setIsStatusProcessing(true);
    try {
      await onToggleStaffStatus(target.id);
      setSuspendTarget(null);
    } catch (err: any) {
      setActionError(
        err?.message ||
          (isBn ? 'স্টাফ অবস্থা পরিবর্তন করা যায়নি।' : 'Failed to update staff status.')
      );
      setSuspendTarget(null);
    } finally {
      setIsStatusProcessing(false);
    }
  };

  const handleConfirmDelete = async (target: StaffUser) => {
    setActionError(null);
    try {
      await onDeleteStaff(target.id);
      if (profileStaffId === target.id) setProfileStaffId(null);
      setDeleteTarget(null);
    } catch (err: any) {
      setActionError(
        err?.message ||
          (isBn ? 'স্টাফ অ্যাকাউন্ট মুছে ফেলা যায়নি।' : 'Failed to delete staff account.')
      );
      setDeleteTarget(null);
    }
  };

  const handleRestoreAction = async (staffId: string) => {
    if (!onRestoreStaff) return;
    setActionError(null);
    try {
      await onRestoreStaff(staffId);
    } catch (err: any) {
      setActionError(
        err?.message ||
          (isBn ? 'স্টাফ অ্যাকাউন্ট পুনরুদ্ধার করা যায়নি।' : 'Failed to restore staff account.')
      );
    }
  };

  const handleSaveOwnerNote = async (staff: StaffUser, note: string) => {
    await onUpdateStaff({
      ...staff,
      ownerNote: note,
    });
  };

  return (
    <div className="bg-[#FFF9EC] rounded-2xl p-3 sm:p-5 space-y-4 overflow-x-clip">
      {/* Header Row — NO subtitle anywhere */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
            {isBn ? 'স্টাফ ব্যবস্থাপনা' : 'Staff Management'}
          </h2>

          {/* Fix 7: Clear words + Marigold active filter pill */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] sm:min-h-0 rounded-full bg-[#F2A007]/20 border border-[#F2A007] text-slate-900 text-xs font-bold hover:bg-[#F2A007]/30 transition-colors cursor-pointer max-w-full"
            >
              <span className="truncate">{filterTagParts.join(' · ')}</span>
              <X className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
        </div>

        {/* Action Buttons — >=44px tap targets on mobile, tidy wrap at 360px */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsMatrixOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold transition-colors cursor-pointer flex-1 sm:flex-initial"
          >
            <Shield className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span className="truncate">{isBn ? 'রোল পারমিশন তালিকা' : 'Role Permissions Matrix'}</span>
          </button>

          <button
            type="button"
            onClick={() => exportStaffCsv(filteredStaff, isBn, currentStaff, staffList)}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span>{isBn ? 'এক্সপোর্ট' : 'Export'}</span>
          </button>

          <button
            type="button"
            onClick={() => printStaffList(filteredStaff, filteredSummaryText, isBn, currentStaff, staffList)}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
          </button>

          {isSuperAdmin && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] sm:min-h-[38px] w-full sm:w-auto rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>{isBn ? 'স্টাফ যোগ করুন' : 'Add Staff'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Action error feedback banner (never swallow persistence failures) */}
      {actionError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-2xl px-4 py-3 flex items-start justify-between gap-3 text-xs sm:text-sm text-red-800 font-medium"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            <span className="break-words">{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label={isBn ? 'সতর্কতা বন্ধ করুন' : 'Dismiss error'}
            className="w-8 h-8 rounded-lg hover:bg-red-100 flex items-center justify-center text-red-700 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Fix 1: Duplicate Email Warning Banner (display-only warning + owner-operated Merge F11) */}
      {duplicateEmailGroups.size > 0 && (
        <div className="bg-amber-50 border border-amber-300/90 rounded-2xl p-3.5 sm:p-4 space-y-2.5">
          {Array.from(duplicateEmailGroups.entries()).map(([email, group]) => (
            <div
              key={email}
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <p className="text-xs sm:text-sm font-semibold text-amber-950 break-words">
                  {isBn
                    ? `ডুপ্লিকেট রেকর্ড সতর্কতা: "${email}" ইমেইলটি ${formatNum(group.length, true)}টি আলাদা স্টাফ রেকর্ডে সংরক্ষিত আছে।`
                    : `Duplicate record warning: "${email}" appears in ${group.length} separate stored staff records.`}
                </p>
              </div>
              {isSuperAdmin && onMergeDuplicateStaff && (
                <button
                  type="button"
                  onClick={() => setMergeRecords(group)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-[36px] w-full sm:w-auto rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs sm:text-sm font-semibold shrink-0 cursor-pointer transition-colors"
                >
                  <GitMerge className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  <span>{isBn ? 'মার্জ করুন' : 'Merge'}</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* C3: Compact Status Summary Strip */}
      <StaffStatusSummaryStrip
        activeCount={activeCount}
        suspendedCount={suspendedCount}
        removedCount={removedStaff.length}
        statusFilter={statusFilter}
        onSelectStatus={setStatusFilter}
        isBn={isBn}
      />

      {/* C1 & C2: Charts Grid (2 cards max, responsive stacking) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <StaffRoleBreakdownCard
          staffInScope={filteredStaff}
          allNonRemovedStaff={nonRemovedStaff}
          selectedRole={roleFilter}
          onSelectRole={setRoleFilter}
          isBn={isBn}
        />
        <StaffPermissionsBarCard staffInScope={filteredStaff} isBn={isBn} />
      </div>

      {/* Directory Card: Search + Explicit Role & Status Filters + Table / Mobile Cards */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        {/* Filter Bar */}
        <div className="p-3.5 sm:p-4 border-b border-slate-100 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              {filteredSummaryText}
            </h3>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-xs font-semibold text-[#0F766E] hover:underline self-start sm:self-auto min-h-[36px] sm:min-h-0 flex items-center cursor-pointer"
              >
                {isBn ? 'ফিল্টার রিসেট করুন' : 'Clear filters'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            {/* Search Box */}
            <div className="relative sm:col-span-6">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isBn ? 'নাম, ইমেইল বা ফোন দিয়ে খুঁজুন...' : 'Search by name, email or phone...'
                }
                aria-label={isBn ? 'স্টাফ খুঁজুন' : 'Search staff'}
                className="w-full h-11 sm:h-10 pl-9 pr-10 rounded-xl border border-slate-200 bg-[#FFF9EC]/45 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={isBn ? 'খোঁজা মুছুন' : 'Clear search'}
                  className="absolute right-0.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Role Filter (synced with donut click) */}
            <div className="sm:col-span-3">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | StaffRoleKey)}
                aria-label={isBn ? 'রোল ফিল্টার' : 'Filter by role'}
                className="w-full h-11 sm:h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              >
                <option value="all">{isBn ? 'সব রোল' : 'All Roles'}</option>
                {STAFF_ROLE_ORDER.map((rk) => (
                  <option key={rk} value={rk}>
                    {getRoleLabel(rk, isBn)}
                  </option>
                ))}
              </select>
            </div>

            {/* Status Filter */}
            <div className="sm:col-span-3">
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'active' | 'suspended' | 'removed')
                }
                aria-label={isBn ? 'অবস্থা ফিল্টার' : 'Filter by status'}
                className="w-full h-11 sm:h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              >
                <option value="all">{isBn ? 'সব অবস্থা' : 'All Statuses'}</option>
                <option value="active">{isBn ? 'সক্রিয়' : 'Active'}</option>
                <option value="suspended">{isBn ? 'স্থগিত' : 'Suspended'}</option>
                {removedStaff.length > 0 && (
                  <option value="removed">{isBn ? 'অপসারিত' : 'Removed'}</option>
                )}
              </select>
            </div>
          </div>
        </div>

        {/* Empty State */}
        {paginatedStaff.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">
              {isBn ? 'কোনো স্টাফ পাওয়া যায়নি' : 'No matching staff members found'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                {isBn ? 'সব ফিল্টার মুছে ফেলুন' : 'Reset all filters'}
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop & Tablet Table (md+): fits 768px/1024px/1280px+ cleanly with 3-tier R1 actions */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200 text-xs font-bold text-slate-600">
                    <th className="py-3 px-4">{isBn ? 'স্টাফ' : 'Staff'}</th>
                    <th className="hidden lg:table-cell py-3 px-3">{isBn ? 'ফোন' : 'Phone'}</th>
                    <th className="py-3 px-3">{isBn ? 'রোল' : 'Role'}</th>
                    <th className="hidden xl:table-cell py-3 px-3">{isBn ? 'পারমিশন' : 'Permissions'}</th>
                    <th className="hidden 2xl:table-cell py-3 px-3">{isBn ? 'যোগদান' : 'Joined'}</th>
                    <th className="py-3 px-3">{isBn ? 'সর্বশেষ লগইন' : 'Last Login'}</th>
                    <th className="py-3 px-3">{isBn ? 'অবস্থা' : 'Status'}</th>
                    <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedStaff.map((staff) => {
                    const roleMeta = getRoleMeta(staff.role);
                    const perm = getStaffPermissionSummary(staff);
                    const liveRec = presenceByStaffId.get(staff.id);
                    const onlineNow =
                      liveRec?.isOnline ??
                      (isStaffOnlineNow(staff, currentStaff, staffList) ||
                        isStaffPresenceOnline(staff.lastSeenAt, staff.isOnline, presenceNowTick));
                    const effectiveLastSeen = liveRec?.lastSeenAt || staff.lastSeenAt || staff.lastLogin;
                    const activeLockedOrderId = liveRec?.activeLockedOrderId || null;
                    const inactive30d = isStaffInactive30Days(staff, currentStaff, staffList);
                    const active = isStaffActiveStatus(staff);
                    const suspended = isStaffSuspendedStatus(staff);
                    const guard = getStaffGuardState(staff, staffList, currentStaff);
                    const normEmail = (staff.email || '').trim().toLowerCase();
                    const dupGroup = duplicateEmailGroups.get(normEmail);

                    return (
                      <tr
                        key={staff.id}
                        onClick={() => setProfileStaffId(staff.id)}
                        className="hover:bg-[#FFF9EC]/70 transition-colors cursor-pointer"
                      >
                        {/* Staff Identity */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3 min-w-[180px]">
                            <div className="relative shrink-0">
                              {staff.avatar ? (
                                <img
                                  src={staff.avatar}
                                  alt={staff.name}
                                  className="w-10 h-10 rounded-xl object-cover border border-slate-200"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-xl bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 font-bold text-xs flex items-center justify-center">
                                  {getStaffInitials(staff.name)}
                                </div>
                              )}
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-white ${
                                  onlineNow ? 'bg-emerald-500' : 'bg-slate-400'
                                }`}
                                title={onlineNow ? 'অনলাইন' : 'অফলাইন'}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-slate-900 break-words">
                                  {staff.name}
                                </span>
                                {guard.isSelf && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#0F766E]/10 text-[#0F766E] text-[10px] font-bold">
                                    {isBn ? 'আপনি' : 'You'}
                                  </span>
                                )}
                                {dupGroup && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-300 text-amber-800 text-[10px] font-bold">
                                    <AlertTriangle className="w-3 h-3" />
                                    {isBn ? 'ডুপ্লিকেট' : 'Duplicate'}
                                  </span>
                                )}
                                {inactive30d && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-semibold">
                                    {isBn ? 'নিষ্ক্রিয়' : 'Inactive'}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 break-all mt-0.5">
                                {staff.email}
                              </p>
                              <p className="lg:hidden text-[11px] text-slate-500 tabular-nums mt-0.5">
                                {formatStaffPhoneDisplay(staff.phone)}
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Phone */}
                        <td className="hidden lg:table-cell py-3.5 px-3 text-xs font-semibold text-slate-700 whitespace-nowrap tabular-nums">
                          {formatStaffPhoneDisplay(staff.phone)}
                        </td>

                        {/* Role */}
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-xs font-semibold ${roleMeta.badgeClass}`}
                          >
                            {getRoleLabel(staff.role, isBn)}
                          </span>
                        </td>

                        {/* Permissions */}
                        <td className="hidden xl:table-cell py-3.5 px-3 whitespace-nowrap text-xs font-bold text-slate-800 tabular-nums">
                          {perm.isFullAccess
                            ? isBn
                              ? `${formatNum(perm.grantedCount, true)}/${formatNum(perm.totalCount, true)} (সব)`
                              : `${perm.grantedCount}/${perm.totalCount} (All)`
                            : `${formatNum(perm.grantedCount, isBn)}/${formatNum(perm.totalCount, isBn)}`}
                          {perm.extraOverrideCount > 0 && (
                            <span className="ml-1.5 text-[10.5px] font-semibold text-[#0F766E]">
                              {isBn
                                ? `+${formatNum(perm.extraOverrideCount, true)} অতিরিক্ত`
                                : `+${perm.extraOverrideCount} extra`}
                            </span>
                          )}
                        </td>

                        {/* Joined */}
                        <td className="hidden 2xl:table-cell py-3.5 px-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                          {formatStaffDateOnly(staff.createdAt, isBn)}
                        </td>

                        {/* Live Presence & Active Order */}
                        <td className="py-3.5 px-3 text-xs whitespace-nowrap tabular-nums">
                          {onlineNow ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700">
                                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                অনলাইন
                              </span>
                              {activeLockedOrderId && (
                                <span className="text-[11px] font-semibold text-[#0F766E]">
                                  এখন দেখছেন: #{activeLockedOrderId}
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-col gap-0.5">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-500">
                                <span className="w-2 h-2 rounded-full bg-slate-400" />
                                অফলাইন
                              </span>
                              {effectiveLastSeen && (
                                <span className="text-[11px] text-slate-500">
                                  শেষ সক্রিয়: {formatBanglaRelativeTime(effectiveLastSeen, presenceNowTick)}
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Status */}
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          {staff.isRemoved ? (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-semibold">
                              {isBn ? 'অপসারিত' : 'Removed'}
                            </span>
                          ) : suspended ? (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold">
                              {isBn ? 'স্থগিত' : 'Suspended'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-semibold">
                              {isBn ? 'সক্রিয়' : 'Active'}
                            </span>
                          )}
                        </td>

                        {/* Actions (R1: xl+ labelled single row | lg icon-only + tooltips | md three-dot menu) */}
                        <td
                          className="py-3 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <StaffRowActions
                            staff={staff}
                            isBn={isBn}
                            isSuperAdmin={isSuperAdmin}
                            isActive={active}
                            guard={guard}
                            hasDuplicateMerge={Boolean(dupGroup && onMergeDuplicateStaff)}
                            mode="table"
                            onViewProfile={() => setProfileStaffId(staff.id)}
                            onMerge={dupGroup ? () => setMergeRecords(dupGroup) : undefined}
                            onEdit={() => openEditModal(staff)}
                            onToggleStatus={() => setSuspendTarget(staff)}
                            onDelete={() => setDeleteTarget(staff)}
                            onRestore={onRestoreStaff ? () => handleRestoreAction(staff.id) : undefined}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Cards (< md, zero horizontal overflow at 360px, single ⋯ menu per card) */}
            <div className="md:hidden divide-y divide-slate-100">
              {paginatedStaff.map((staff) => {
                const roleMeta = getRoleMeta(staff.role);
                const perm = getStaffPermissionSummary(staff);
                const liveRec = presenceByStaffId.get(staff.id);
                const onlineNow =
                  liveRec?.isOnline ??
                  (isStaffOnlineNow(staff, currentStaff, staffList) ||
                    isStaffPresenceOnline(staff.lastSeenAt, staff.isOnline, presenceNowTick));
                const effectiveLastSeen = liveRec?.lastSeenAt || staff.lastSeenAt || staff.lastLogin;
                const activeLockedOrderId = liveRec?.activeLockedOrderId || null;
                const inactive30d = isStaffInactive30Days(staff, currentStaff, staffList);
                const active = isStaffActiveStatus(staff);
                const suspended = isStaffSuspendedStatus(staff);
                const guard = getStaffGuardState(staff, staffList, currentStaff);
                const normEmail = (staff.email || '').trim().toLowerCase();
                const dupGroup = duplicateEmailGroups.get(normEmail);

                return (
                  <div
                    key={staff.id}
                    onClick={() => setProfileStaffId(staff.id)}
                    className="p-3.5 sm:p-4 space-y-3 active:bg-[#FFF9EC]/60 cursor-pointer"
                  >
                    {/* Top row: Avatar + Name + Status + Three-dot Actions Menu (44x44px) */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <div className="relative shrink-0">
                          {staff.avatar ? (
                            <img
                              src={staff.avatar}
                              alt={staff.name}
                              className="w-11 h-11 rounded-xl object-cover border border-slate-200"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-xl bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 font-bold text-sm flex items-center justify-center">
                              {getStaffInitials(staff.name)}
                            </div>
                          )}
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-white ${
                              onlineNow ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-bold text-slate-900 break-words leading-snug">
                              {staff.name}
                            </p>
                            {guard.isSelf && (
                              <span className="px-1.5 py-0.5 rounded bg-[#0F766E]/10 text-[#0F766E] text-[10px] font-bold">
                                {isBn ? 'আপনি' : 'You'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 break-all mt-0.5">{staff.email}</p>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {staff.isRemoved ? (
                          <span className="inline-flex px-2 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-[11px] font-semibold">
                            {isBn ? 'অপসারিত' : 'Removed'}
                          </span>
                        ) : suspended ? (
                          <span className="inline-flex px-2 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                            {isBn ? 'স্থগিত' : 'Suspended'}
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold">
                            {isBn ? 'সক্রিয়' : 'Active'}
                          </span>
                        )}

                        <StaffRowActions
                          staff={staff}
                          isBn={isBn}
                          isSuperAdmin={isSuperAdmin}
                          isActive={active}
                          guard={guard}
                          hasDuplicateMerge={Boolean(dupGroup && onMergeDuplicateStaff)}
                          mode="card"
                          onViewProfile={() => setProfileStaffId(staff.id)}
                          onMerge={dupGroup ? () => setMergeRecords(dupGroup) : undefined}
                          onEdit={() => openEditModal(staff)}
                          onToggleStatus={() => setSuspendTarget(staff)}
                          onDelete={() => setDeleteTarget(staff)}
                          onRestore={onRestoreStaff ? () => handleRestoreAction(staff.id) : undefined}
                        />
                      </div>
                    </div>

                    {/* Badges row */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${roleMeta.badgeClass}`}
                      >
                        {getRoleLabel(staff.role, isBn)}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold tabular-nums">
                        {isBn ? 'পারমিশন:' : 'Perms:'}{' '}
                        {perm.isFullAccess
                          ? isBn
                            ? `${formatNum(perm.grantedCount, true)}/${formatNum(perm.totalCount, true)} (সব)`
                            : `${perm.grantedCount}/${perm.totalCount} (All)`
                          : `${formatNum(perm.grantedCount, isBn)}/${formatNum(perm.totalCount, isBn)}`}
                        {perm.extraOverrideCount > 0 &&
                          (isBn
                            ? ` (+${formatNum(perm.extraOverrideCount, true)} অতিরিক্ত)`
                            : ` (+${perm.extraOverrideCount} extra)`)}
                      </span>
                      {dupGroup && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-300 text-amber-800 text-[11px] font-bold">
                          <AlertTriangle className="w-3 h-3" />
                          {isBn ? 'ডুপ্লিকেট' : 'Duplicate'}
                        </span>
                      )}
                      {inactive30d && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold">
                          {isBn ? 'নিষ্ক্রিয়' : 'Inactive'}
                        </span>
                      )}
                    </div>

                    {/* Metadata grid */}
                    <div className="grid grid-cols-2 gap-2 text-xs bg-[#FFF9EC]/70 rounded-xl p-2.5 border border-amber-100">
                      <div className="min-w-0">
                        <span className="text-[11px] text-slate-500 block">
                          {isBn ? 'ফোন' : 'Phone'}
                        </span>
                        <span className="font-semibold text-slate-800 tabular-nums break-all">
                          {formatStaffPhoneDisplay(staff.phone)}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[11px] text-slate-500 block">
                          {isBn ? 'যোগদান' : 'Joined'}
                        </span>
                        <span className="font-semibold text-slate-800 tabular-nums">
                          {formatStaffDateOnly(staff.createdAt, isBn)}
                        </span>
                      </div>
                      <div className="col-span-2 pt-1.5 border-t border-amber-200/40 flex flex-col gap-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {onlineNow ? (
                            <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700">
                              <span className="w-2 h-2 rounded-full bg-emerald-500" />
                              অনলাইন
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-500">
                              <span className="w-2 h-2 rounded-full bg-slate-400" />
                              অফলাইন
                            </span>
                          )}
                          {!onlineNow && effectiveLastSeen && (
                            <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                              শেষ সক্রিয়: {formatBanglaRelativeTime(effectiveLastSeen, presenceNowTick)}
                            </span>
                          )}
                        </div>
                        {onlineNow && activeLockedOrderId && (
                          <span className="text-[11px] font-semibold text-[#0F766E]">
                            এখন দেখছেন: #{activeLockedOrderId}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* F7 concise explanation when protected */}
                    {isSuperAdmin && !staff.isRemoved && (!guard.canSuspendOrToggle || !guard.canDelete) && (
                      <p className="text-[11px] text-slate-500">
                        {isBn
                          ? guard.suspendReasonBn || guard.deleteReasonBn
                          : guard.suspendReasonEn || guard.deleteReasonEn}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Pagination Bar */}
            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-600 tabular-nums">
                  {isBn
                    ? `পৃষ্ঠা ${formatNum(safePage, true)} / ${formatNum(totalPages, true)}`
                    : `Page ${safePage} of ${totalPages}`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl sm:rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    <span>{isBn ? 'পূর্ববর্তী' : 'Prev'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] sm:min-h-[36px] rounded-xl sm:rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <span>{isBn ? 'পরবর্তী' : 'Next'}</span>
                    <ChevronRight className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modals & Profile Drawer */}
      <StaffProfileDrawer
        staff={profileStaff}
        allStaff={staffList}
        currentStaff={currentStaff}
        currentRole={currentRole}
        orders={orders}
        activityLogs={activityLogs}
        isBn={isBn}
        onClose={() => setProfileStaffId(null)}
        onEdit={openEditModal}
        onRequestToggleStatus={(s) => setSuspendTarget(s)}
        onSaveOwnerNote={isSuperAdmin ? handleSaveOwnerNote : undefined}
      />

      <StaffFormModal
        isOpen={isFormModalOpen}
        editingStaff={editingStaff}
        allStaff={staffList}
        currentStaff={currentStaff}
        isBn={isBn}
        onClose={() => setIsFormModalOpen(false)}
        onSaveAdd={onAddStaff}
        onSaveEdit={onUpdateStaff}
      />

      <StaffSuspendConfirmModal
        target={suspendTarget}
        isBn={isBn}
        isProcessing={isStatusProcessing}
        onClose={() => setSuspendTarget(null)}
        onConfirm={handleConfirmSuspendToggle}
      />

      <StaffDeleteConfirmModal
        target={deleteTarget}
        isBn={isBn}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      {onMergeDuplicateStaff && (
        <StaffDuplicateMergeModal
          duplicateRecords={mergeRecords}
          isBn={isBn}
          onClose={() => setMergeRecords(null)}
          onConfirmMerge={onMergeDuplicateStaff}
        />
      )}

      <StaffPermissionsMatrixModal
        isOpen={isMatrixOpen}
        isBn={isBn}
        onClose={() => setIsMatrixOpen(false)}
      />
    </div>
  );
};
