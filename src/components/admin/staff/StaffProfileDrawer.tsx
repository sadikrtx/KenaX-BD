import React, { useEffect, useState } from 'react';
import {
  Activity,
  Calendar,
  Check,
  Clock,
  Edit2,
  Lock,
  Mail,
  Phone,
  Power,
  Shield,
  ShoppingBag,
  Wallet,
  X,
} from 'lucide-react';
import { ActivityLog, Order, StaffSalaryRecord, StaffUser, UserRole } from '../../../types';
import { subscribeToStaffSalaryByKey } from '../../../lib/firebase';
import { formatPerfTaka } from '../AdminPerformanceCharts';
import {
  formatActivityLogAction,
  formatActivityLogDetails,
} from '../../../utils/activityLogFormatter';
import {
  computeStaffActivitySnapshot,
  formatNum,
  formatStaffDateOnly,
  formatStaffDateTime,
  formatStaffPhoneDisplay,
  getRoleLabel,
  getRoleMeta,
  getStaffGuardState,
  getStaffInitials,
  getStaffPermissionSummary,
  isStaffActiveStatus,
  isStaffInactive30Days,
  isStaffOnlineNow,
  isStaffSuspendedStatus,
} from './staffUtils';

interface StaffProfileDrawerProps {
  staff: StaffUser | null;
  allStaff: StaffUser[];
  currentStaff?: StaffUser | null;
  currentRole: UserRole;
  orders?: Order[];
  activityLogs?: ActivityLog[];
  isBn: boolean;
  onClose: () => void;
  onEdit: (staff: StaffUser) => void;
  onRequestToggleStatus: (staff: StaffUser) => void;
  onSaveOwnerNote?: (staff: StaffUser, note: string) => Promise<void> | void;
}

export const StaffProfileDrawer: React.FC<StaffProfileDrawerProps> = ({
  staff,
  allStaff,
  currentStaff,
  currentRole,
  orders,
  activityLogs,
  isBn,
  onClose,
  onEdit,
  onRequestToggleStatus,
  onSaveOwnerNote,
}) => {
  const [noteDraft, setNoteDraft] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [noteSavedFlag, setNoteSavedFlag] = useState(false);
  const [salaryRecord, setSalaryRecord] = useState<StaffSalaryRecord | null>(null);

  const isSuperAdminViewer = currentRole === 'super_admin';

  useEffect(() => {
    setNoteDraft(staff?.ownerNote || '');
    setNoteSavedFlag(false);
  }, [staff?.id, staff?.ownerNote]);

  useEffect(() => {
    if (!staff || !isSuperAdminViewer) {
      setSalaryRecord(null);
      return;
    }
    const key = staff.email || staff.id;
    return subscribeToStaffSalaryByKey(key, setSalaryRecord, true);
  }, [staff?.id, staff?.email, isSuperAdminViewer]);

  if (!staff) return null;

  const roleMeta = getRoleMeta(staff.role);
  const permSummary = getStaffPermissionSummary(staff);
  const onlineNow = isStaffOnlineNow(staff, currentStaff, allStaff);
  const inactive30d = isStaffInactive30Days(staff, currentStaff, allStaff);
  const active = isStaffActiveStatus(staff);
  const suspended = isStaffSuspendedStatus(staff);
  const guard = getStaffGuardState(staff, allStaff, currentStaff);
  const snapshot = computeStaffActivitySnapshot(staff, orders, activityLogs);

  const handleSaveNote = async () => {
    if (!onSaveOwnerNote || !isSuperAdminViewer) return;
    setIsSavingNote(true);
    setNoteSavedFlag(false);
    try {
      await onSaveOwnerNote(staff, noteDraft.trim());
      setNoteSavedFlag(true);
      window.setTimeout(() => setNoteSavedFlag(false), 2500);
    } finally {
      setIsSavingNote(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? 'স্টাফ প্রোফাইল' : 'Staff Profile'}
    >
      <div
        className="w-full max-w-lg bg-[#FFF9EC] h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="bg-white border-b border-slate-200 px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              {staff.avatar ? (
                <img
                  src={staff.avatar}
                  alt={staff.name}
                  className="w-12 h-12 rounded-2xl object-cover border border-slate-200"
                />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 font-bold text-base flex items-center justify-center">
                  {getStaffInitials(staff.name)}
                </div>
              )}
              {onlineNow && (
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-600 ring-2 ring-white"
                  title={isBn ? 'এখন সক্রিয়' : 'Active now'}
                />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 truncate">
                {staff.name}
              </h3>
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${roleMeta.badgeClass}`}
                >
                  {getRoleLabel(staff.role, isBn)}
                </span>
                {staff.isRemoved ? (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200 text-[11px] font-semibold">
                    {isBn ? 'অপসারিত' : 'Removed'}
                  </span>
                ) : suspended ? (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                    {isBn ? 'স্থগিত' : 'Suspended'}
                  </span>
                ) : (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold">
                    {isBn ? 'সক্রিয়' : 'Active'}
                  </span>
                )}
                {inactive30d && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-semibold">
                    {isBn ? 'নিষ্ক্রিয়' : 'Inactive'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Contact & Account Details */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              {isBn ? 'অ্যাকাউন্ট তথ্য' : 'Account Details'}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="flex items-start gap-2.5 min-w-0">
                <Mail className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-500">
                    {isBn ? 'ইমেইল' : 'Email'}
                  </p>
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 break-all">
                    {staff.email}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5 min-w-0">
                <Phone className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-500">
                    {isBn ? 'ফোন' : 'Phone'}
                  </p>
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 tabular-nums">
                    {formatStaffPhoneDisplay(staff.phone)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5 min-w-0">
                <Calendar className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-500">
                    {isBn ? 'যোগদান' : 'Joined'}
                  </p>
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 tabular-nums">
                    {formatStaffDateOnly(staff.createdAt, isBn)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5 min-w-0">
                <Clock className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-500">
                    {isBn ? 'সর্বশেষ লগইন' : 'Last Login'}
                  </p>
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 tabular-nums">
                    {onlineNow
                      ? isBn
                        ? 'এখন সক্রিয়'
                        : 'Active now'
                      : formatStaffDateTime(staff.lastLogin, isBn)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5 min-w-0 sm:col-span-2 pt-1 border-t border-slate-100">
                <Shield className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-500">
                    {isBn ? 'পারমিশন' : 'Permissions'}
                  </p>
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 tabular-nums">
                    {permSummary.isFullAccess
                      ? isBn
                        ? `${formatNum(permSummary.grantedCount, true)}টি (সব পারমিশন)`
                        : `${permSummary.grantedCount} (All permissions)`
                      : isBn
                      ? `${formatNum(permSummary.totalCount, true)}টির মধ্যে ${formatNum(permSummary.grantedCount, true)}টি`
                      : `${permSummary.grantedCount} of ${permSummary.totalCount}`}
                  </p>
                </div>
              </div>

              {isSuperAdminViewer && (
                <div className="flex items-start gap-2.5 min-w-0 sm:col-span-2 pt-2 border-t border-slate-100">
                  <Wallet className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                  <div className="min-w-0 flex items-center justify-between gap-2 w-full">
                    <div>
                      <p className="text-[11px] font-semibold text-slate-500">
                        {isBn ? 'মাসিক বেতন' : 'Monthly Salary'}
                      </p>
                      <p className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                        {salaryRecord?.monthlySalary && salaryRecord.monthlySalary > 0
                          ? formatPerfTaka(salaryRecord.monthlySalary, isBn)
                          : isBn
                          ? 'বেতন সেট করা হয়নি'
                          : 'Salary not set'}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F766E]">
                      <Lock className="w-3 h-3" />
                      <span>{isBn ? 'সুপার অ্যাডমিন' : 'Super Admin'}</span>
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* F1: Real Activity Snapshot (strictly from stored orders & activityLogs) */}
          {(snapshot.ordersHandledCount !== null || snapshot.recordedActionsCount !== null) && (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                {isBn ? 'কার্যক্রমের সারসংক্ষেপ' : 'Activity Snapshot'}
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {snapshot.ordersHandledCount !== null && (
                  <div className="rounded-xl bg-[#FFF9EC] border border-amber-200/60 p-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                      <ShoppingBag className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{isBn ? 'পরিচালিত অর্ডার' : 'Orders Handled'}</span>
                    </div>
                    <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                      {formatNum(snapshot.ordersHandledCount, isBn)}
                    </p>
                  </div>
                )}
                {snapshot.recordedActionsCount !== null && (
                  <div className="rounded-xl bg-[#FFF9EC] border border-amber-200/60 p-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                      <Activity className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{isBn ? 'রেকর্ডকৃত কাজ' : 'Recorded Actions'}</span>
                    </div>
                    <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                      {formatNum(snapshot.recordedActionsCount, isBn)}
                    </p>
                  </div>
                )}
              </div>

              {snapshot.recentActions.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <p className="text-[11px] font-bold text-slate-500">
                    {isBn ? 'সাম্প্রতিক রেকর্ডকৃত কার্যক্রম' : 'Recent Recorded Actions'}
                  </p>
                  <ul className="space-y-1.5">
                    {snapshot.recentActions.map((log) => (
                      <li
                        key={log.id}
                        className="text-xs bg-slate-50 rounded-xl px-3 py-2 border border-slate-200/70"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800 truncate">
                            {formatActivityLogAction(log.action, isBn)}
                          </span>
                          <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                            {formatStaffDateTime(log.timestamp, isBn)}
                          </span>
                        </div>
                        {log.details && (
                          <p className="text-[11px] text-slate-600 mt-0.5 break-words">
                            {formatActivityLogDetails(log, isBn)}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* F9: Login History — ONLY shown if real login events exist in activityLogs */}
          {snapshot.loginEvents.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                {isBn ? 'লগইন ইতিহাস' : 'Login History'}
              </h4>
              <ul className="space-y-1.5">
                {snapshot.loginEvents.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70"
                  >
                    <span className="font-semibold text-slate-800 truncate">
                      {formatActivityLogAction(ev.action, isBn)}
                    </span>
                    <span className="text-slate-500 shrink-0 tabular-nums">
                      {formatStaffDateTime(ev.timestamp, isBn)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* F10: Owner's Private Note — visible & editable ONLY by super_admin */}
          {isSuperAdminViewer && (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#0F766E]" />
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    {isBn ? 'মালিকের ব্যক্তিগত নোট' : "Owner's Private Note"}
                  </h4>
                </div>
                <span className="text-[11px] font-semibold text-[#0F766E]">
                  {isBn ? 'শুধুমাত্র সুপার অ্যাডমিন' : 'Super Admin only'}
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={2000}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder={
                  isBn
                    ? 'এই স্টাফ সম্পর্কে অভ্যন্তরীণ নোট লিখুন...'
                    : 'Add a private internal note about this staff member...'
                }
                className="w-full rounded-xl border border-slate-200 bg-[#FFF9EC]/50 px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {formatNum(noteDraft.length, isBn)} / {formatNum(2000, isBn)}
                </span>
                <button
                  type="button"
                  disabled={isSavingNote || noteDraft.trim() === (staff.ownerNote || '').trim()}
                  onClick={handleSaveNote}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  {noteSavedFlag ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{isBn ? 'সংরক্ষিত' : 'Saved'}</span>
                    </>
                  ) : (
                    <span>
                      {isSavingNote
                        ? isBn
                          ? 'সংরক্ষণ হচ্ছে...'
                          : 'Saving...'
                        : isBn
                        ? 'নোট সংরক্ষণ করুন'
                        : 'Save Note'}
                    </span>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Bottom action footer */}
        {isSuperAdminViewer && !staff.isRemoved && (
          <div className="bg-white border-t border-slate-200 px-4 sm:px-5 py-3.5 flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(staff);
              }}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>{isBn ? 'সম্পাদনা' : 'Edit'}</span>
            </button>
            <button
              type="button"
              disabled={!guard.canSuspendOrToggle}
              title={
                !guard.canSuspendOrToggle
                  ? isBn
                    ? guard.suspendReasonBn
                    : guard.suspendReasonEn
                  : undefined
              }
              onClick={() => onRequestToggleStatus(staff)}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                active
                  ? 'border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900'
                  : 'border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>
                {active
                  ? isBn
                    ? 'স্থগিত করুন'
                    : 'Suspend'
                  : isBn
                  ? 'সক্রিয় করুন'
                  : 'Reinstate'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
