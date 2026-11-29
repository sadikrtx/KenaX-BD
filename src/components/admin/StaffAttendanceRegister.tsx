import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  ActivityLog,
  Order,
  StaffAttendanceRecord,
  StaffAttendanceStatus,
  StaffLeaveRequest,
  StaffPerformanceSettings,
} from '../../types';
import {
  AggregatedPerfStaffMember,
  buildEarliestActivityByDateForMember,
  computeMonthlyAttendanceForMember,
  MonthlyAttendanceSummary,
  ResolvedDayAttendance,
  toBnDigitsPerf,
  toDhakaDateKey,
} from '../../utils/staffPerformanceAnalytics';

interface StaffAttendanceRegisterProps {
  team: AggregatedPerfStaffMember[];
  orders: Order[];
  activityLogs: ActivityLog[];
  settings: StaffPerformanceSettings;
  attendanceRecords: StaffAttendanceRecord[];
  leaveRequests: StaffLeaveRequest[];
  isSuperAdmin: boolean;
  isBn: boolean;
  onSaveAttendanceOverride: (params: {
    member: AggregatedPerfStaffMember;
    dateKey: string;
    status: StaffAttendanceStatus;
    isLate?: boolean;
    note?: string;
  }) => Promise<void>;
}

const MONTH_NAMES_BN = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

const MONTH_NAMES_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_CODE_EN: Record<string, string> = {
  present: 'P',
  half_day: 'H',
  absent: 'A',
  leave: 'L',
  weekly_off: 'W',
  scheduled: 'S',
  not_yet: '—',
};

const LABEL_EN: Record<string, string> = {
  present: 'Present',
  half_day: 'Half-Day',
  absent: 'Absent',
  leave: 'Leave',
  weekly_off: 'Weekly Off',
  scheduled: 'Scheduled (Upcoming)',
  not_yet: '—',
};

export const StaffAttendanceRegister: React.FC<StaffAttendanceRegisterProps> = ({
  team,
  orders,
  activityLogs,
  settings,
  attendanceRecords,
  leaveRequests,
  isSuperAdmin,
  onSaveAttendanceOverride,
}) => {
  const { t, language } = useLanguage();
  const isBn = language === 'bn';
  const fmtDigits = (v: string | number) => (isBn ? toBnDigitsPerf(v) : String(v));

  const todayKey = useMemo(() => toDhakaDateKey(Date.now()), []);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => todayKey.slice(0, 7));
  const [editingCell, setEditingCell] = useState<{
    member: AggregatedPerfStaffMember;
    day: ResolvedDayAttendance;
  } | null>(null);
  const [editStatus, setEditStatus] = useState<StaffAttendanceStatus>('present');
  const [editLate, setEditLate] = useState<boolean>(false);
  const [editNote, setEditNote] = useState<string>('');
  const [savingCell, setSavingCell] = useState<boolean>(false);

  const [yearNum, monthNum] = useMemo(() => {
    const parts = selectedMonthKey.split('-').map(Number);
    return [parts[0] || 2026, parts[1] || 1];
  }, [selectedMonthKey]);

  const daysInMonth = useMemo(
    () => new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate(),
    [yearNum, monthNum]
  );

  const monthLabel = useMemo(() => {
    const idx = (monthNum - 1 + 12) % 12;
    return isBn
      ? `${MONTH_NAMES_BN[idx]} ${toBnDigitsPerf(yearNum)}`
      : `${MONTH_NAMES_EN[idx]} ${yearNum}`;
  }, [isBn, monthNum, yearNum]);

  const activeTeam = useMemo(() => team.filter((m) => !m.isRemoved), [team]);

  const summaryByMemberKey = useMemo(() => {
    const map = new Map<string, MonthlyAttendanceSummary>();
    for (const member of activeTeam) {
      const earliestMap = buildEarliestActivityByDateForMember(member, orders, activityLogs);
      const summary = computeMonthlyAttendanceForMember({
        member,
        monthKey: selectedMonthKey,
        todayKey,
        settings,
        attendanceRecords,
        leaveRequests,
        earliestActivityMsByDate: earliestMap,
      });
      map.set(member.key, summary);
    }
    return map;
  }, [activeTeam, orders, activityLogs, selectedMonthKey, todayKey, settings, attendanceRecords, leaveRequests]);

  const handleShiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(yearNum, monthNum - 1 + delta, 1));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    setSelectedMonthKey(`${yy}-${mm}`);
  };

  const isDayEditable = (day: ResolvedDayAttendance): boolean => {
    if (!isSuperAdmin) return false;
    if (day.dateKey > todayKey) return false;
    if (day.labelBn === 'যোগদানের পূর্বে') return false;
    return true;
  };

  const handleOpenCellEdit = (member: AggregatedPerfStaffMember, day: ResolvedDayAttendance) => {
    if (!isDayEditable(day)) return;
    setEditingCell({ member, day });
    setEditStatus(
      day.status === 'not_yet' || day.status === 'scheduled' ? 'present' : day.status
    );
    setEditLate(day.isLate);
    setEditNote(day.note || '');
  };

  const handleConfirmCellSave = async () => {
    if (!editingCell || savingCell) return;
    if (editingCell.day.dateKey > todayKey) {
      setEditingCell(null);
      return;
    }
    setSavingCell(true);
    try {
      await onSaveAttendanceOverride({
        member: editingCell.member,
        dateKey: editingCell.day.dateKey,
        status: editStatus,
        isLate: editStatus === 'present' || editStatus === 'half_day' ? editLate : false,
        note: editNote.trim(),
      });
      setEditingCell(null);
    } finally {
      setSavingCell(false);
    }
  };

  const handleExportAttendanceCsv = () => {
    const dayHeaders = Array.from({ length: daysInMonth }, (_, i) =>
      String(i + 1).padStart(2, '0')
    );
    const headers = [
      'Staff Name',
      'Email',
      'Role',
      ...dayHeaders.map((d) => `${selectedMonthKey}-${d}`),
      'Present',
      'Half-Day',
      'Absent',
      'Leave',
      'Weekly Off',
      'Late',
    ];

    const csvEscape = (v: string | number) => {
      const s = String(v ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const rows = activeTeam.map((member) => {
      const sum = summaryByMemberKey.get(member.key);
      const dayCells =
        sum?.days.map((d) => {
          const code = isBn ? d.shortCodeBn : SHORT_CODE_EN[d.status] || '—';
          return d.isLate ? `${code} (${t('দেরি', 'Late')})` : code;
        }) || dayHeaders.map(() => '—');
      return [
        member.primaryName,
        member.email || '—',
        member.role,
        ...dayCells,
        sum?.presentDays ?? 0,
        sum?.halfDays ?? 0,
        sum?.absentDays ?? 0,
        sum?.leaveDays ?? 0,
        sum?.weeklyOffDays ?? 0,
        sum?.lateDays ?? 0,
      ];
    });

    const csvContent =
      '\uFEFF' + [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kenax-attendance-${selectedMonthKey}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderBadgeClass = (day: ResolvedDayAttendance) => {
    switch (day.status) {
      case 'present':
        return day.isLate
          ? 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700'
          : 'bg-emerald-50 text-[#047857] border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
      case 'half_day':
        return 'bg-teal-50 text-[#0F766E] border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800';
      case 'leave':
        return 'bg-[#F2A007]/15 text-[#9A5B00] border-[#F2A007]/40 dark:bg-[#F2A007]/15 dark:text-[#F2A007] dark:border-[#F2A007]/40';
      case 'weekly_off':
        return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';
      case 'absent':
        return 'bg-rose-50 text-[#BE123C] border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
      case 'scheduled':
        return 'bg-indigo-50 text-indigo-700 border-indigo-200 border-dashed dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-700';
      default:
        return 'bg-slate-50 text-slate-400 border-slate-200/70 dark:bg-slate-800/40 dark:text-slate-500 dark:border-slate-700/60';
    }
  };

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-4 min-w-0">
      {/* Top Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#EAE0C8]/80 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2.5">
          <Calendar className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            {t('হাজিরা খাতা', 'Attendance Register')} — {monthLabel}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 p-1">
            <button
              type="button"
              onClick={() => handleShiftMonth(-1)}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
              aria-label={t('আগের মাস', 'Previous month')}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              type="month"
              value={selectedMonthKey}
              onChange={(e) => e.target.value && setSelectedMonthKey(e.target.value)}
              className="px-2 py-1 text-xs font-bold bg-transparent text-slate-900 dark:text-white focus:outline-none cursor-pointer"
            />
            <button
              type="button"
              onClick={() => handleShiftMonth(1)}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
              aria-label={t('পরের মাস', 'Next month')}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportAttendanceCsv}
            className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-xl text-xs font-bold bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 border border-[#EAE0C8] dark:border-slate-700 hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{t('CSV এক্সপোর্ট', 'Export CSV')}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-xl text-xs font-bold bg-[#0F766E] text-white hover:bg-[#115E59] transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{t('প্রিন্ট', 'Print')}</span>
          </button>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
        <span className="px-2 py-0.5 rounded border bg-emerald-50 text-[#047857] border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
          {t('হা = হাজির', 'P = Present')}
        </span>
        <span className="px-2 py-0.5 rounded border bg-teal-50 text-[#0F766E] border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800">
          {t('অ = অর্ধদিবস', 'H = Half-Day')}
        </span>
        <span className="px-2 py-0.5 rounded border bg-rose-50 text-[#BE123C] border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800">
          {t('অন = অনুপস্থিত', 'A = Absent')}
        </span>
        <span className="px-2 py-0.5 rounded border bg-[#F2A007]/15 text-[#9A5B00] border-[#F2A007]/40 dark:text-[#F2A007] dark:border-[#F2A007]/40">
          {t('ছু = ছুটি', 'L = Leave')}
        </span>
        <span className="px-2 py-0.5 rounded border bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
          {t('সা = সাপ্তাহিক ছুটি', 'W = Weekly Off')}
        </span>
        <span className="px-2 py-0.5 rounded border border-dashed bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-700">
          {t('নি = নির্ধারিত (আসন্ন)', 'S = Scheduled')}
        </span>
        <span className="px-2 py-0.5 rounded border bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700">
          {t(
            `হলুদ = দেরি (${settings.workStartTime}-এর পরে)`,
            `Amber = Late (after ${settings.workStartTime})`
          )}
        </span>
      </div>

      {/* Desktop Monthly Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse min-w-[980px]">
          <thead className="bg-[#FFF9EC] dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 font-bold border-y border-[#EAE0C8] dark:border-slate-700 text-[11px]">
            <tr>
              <th className="py-2.5 px-3 sticky left-0 bg-[#FFF9EC] dark:bg-slate-800 z-10 min-w-[160px]">
                {t('স্টাফ সদস্য', 'Staff Member')}
              </th>
              {Array.from({ length: daysInMonth }, (_, i) => (
                <th key={i + 1} className="py-2 px-1 text-center min-w-[28px] tabular-nums">
                  {fmtDigits(i + 1)}
                </th>
              ))}
              <th className="py-2.5 px-2 text-center text-[#047857] dark:text-emerald-400">
                {t('হাজির', 'Pres')}
              </th>
              <th className="py-2.5 px-2 text-center text-[#0F766E] dark:text-teal-400">
                {t('অর্ধ', 'Half')}
              </th>
              <th className="py-2.5 px-2 text-center text-[#BE123C] dark:text-rose-400">
                {t('অনু', 'Abs')}
              </th>
              <th className="py-2.5 px-2 text-center text-[#9A5B00] dark:text-[#F2A007]">
                {t('ছুটি', 'Leave')}
              </th>
              <th className="py-2.5 px-2 text-center text-amber-800 dark:text-amber-300">
                {t('দেরি', 'Late')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
            {activeTeam.map((member) => {
              const sum = summaryByMemberKey.get(member.key);
              return (
                <tr
                  key={member.key}
                  className="hover:bg-[#FFF9EC]/40 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-2.5 px-3 sticky left-0 bg-white dark:bg-slate-900 z-10 font-bold text-slate-900 dark:text-white border-r border-[#EAE0C8]/60 dark:border-slate-800">
                    <div className="truncate max-w-[150px]" title={member.displayName}>
                      {member.primaryName}
                    </div>
                  </td>
                  {(sum?.days || []).map((day) => {
                    const code = isBn ? day.shortCodeBn : SHORT_CODE_EN[day.status] || '—';
                    const lbl = isBn ? day.labelBn : LABEL_EN[day.status] || '—';
                    const canEdit = isDayEditable(day);
                    return (
                      <td key={day.dateKey} className="p-1 text-center">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => handleOpenCellEdit(member, day)}
                          title={`${day.dateKey}: ${lbl}${
                            day.source === 'owner_override'
                              ? isBn
                                ? ' (মালিক কর্তৃক নির্ধারিত)'
                                : ' (Owner override)'
                              : ''
                          }`}
                          className={`w-6 h-6 rounded-md border text-[10px] font-extrabold inline-flex items-center justify-center transition-transform ${renderBadgeClass(
                            day
                          )} ${canEdit ? 'hover:scale-110 cursor-pointer' : 'cursor-default opacity-80'}`}
                        >
                          {code}
                        </button>
                      </td>
                    );
                  })}
                  <td className="py-2 px-2 text-center font-extrabold text-[#047857] dark:text-emerald-400 tabular-nums">
                    {fmtDigits(sum?.presentDays ?? 0)}
                  </td>
                  <td className="py-2 px-2 text-center font-bold text-[#0F766E] dark:text-teal-400 tabular-nums">
                    {fmtDigits(sum?.halfDays ?? 0)}
                  </td>
                  <td className="py-2 px-2 text-center font-bold text-[#BE123C] dark:text-rose-400 tabular-nums">
                    {fmtDigits(sum?.absentDays ?? 0)}
                  </td>
                  <td className="py-2 px-2 text-center font-bold text-[#9A5B00] dark:text-[#F2A007] tabular-nums">
                    {fmtDigits(sum?.leaveDays ?? 0)}
                  </td>
                  <td className="py-2 px-2 text-center font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                    {fmtDigits(sum?.lateDays ?? 0)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards with Horizontally Scrollable Day-Chips (360px safe) */}
      <div className="md:hidden space-y-3">
        {activeTeam.map((member) => {
          const sum = summaryByMemberKey.get(member.key);
          return (
            <div
              key={member.key}
              className="p-3.5 rounded-2xl bg-[#FFF9EC]/50 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 space-y-2.5 min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                  {member.primaryName}
                </p>
                <div className="flex items-center gap-2 text-[11px] font-bold tabular-nums shrink-0">
                  <span className="text-[#047857] dark:text-emerald-400">
                    {t('হাজির', 'P')}: {fmtDigits(sum?.presentDays ?? 0)}
                  </span>
                  <span className="text-[#BE123C] dark:text-rose-400">
                    {t('অনু', 'A')}: {fmtDigits(sum?.absentDays ?? 0)}
                  </span>
                  <span className="text-amber-700 dark:text-amber-300">
                    {t('দেরি', 'L')}: {fmtDigits(sum?.lateDays ?? 0)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {(sum?.days || []).map((day, idx) => {
                  const code = isBn ? day.shortCodeBn : SHORT_CODE_EN[day.status] || '—';
                  const canEdit = isDayEditable(day);
                  return (
                    <button
                      key={day.dateKey}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => handleOpenCellEdit(member, day)}
                      className={`shrink-0 flex flex-col items-center justify-center w-9 py-1 rounded-xl border text-[10px] font-extrabold tabular-nums ${renderBadgeClass(
                        day
                      )} ${canEdit ? 'cursor-pointer' : 'cursor-default opacity-80'}`}
                    >
                      <span className="text-[9px] opacity-70">{fmtDigits(idx + 1)}</span>
                      <span>{code}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Super Admin Cell Override Modal */}
      {editingCell && isSuperAdmin && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingCell(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EAE0C8] dark:border-slate-800">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {t('হাজিরা সংশোধন', 'Edit Attendance')} — {editingCell.member.primaryName}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {editingCell.day.dateKey}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'present', label: t('হাজির', 'Present') },
                  { id: 'half_day', label: t('অর্ধদিবস', 'Half-Day') },
                  { id: 'absent', label: t('অনুপস্থিত', 'Absent') },
                  { id: 'leave', label: t('ছুটি', 'Leave') },
                  { id: 'weekly_off', label: t('সাপ্তাহিক ছুটি', 'Weekly Off') },
                ] as Array<{ id: StaffAttendanceStatus; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setEditStatus(opt.id)}
                  className={`min-h-[40px] py-2 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    editStatus === opt.id
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-[#EAE0C8] dark:border-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {(editStatus === 'present' || editStatus === 'half_day') && (
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editLate}
                  onChange={(e) => setEditLate(e.target.checked)}
                  className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                />
                <span>{t('দেরিতে উপস্থিত (দেরি মার্ক)', 'Mark as Late')}</span>
              </label>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {t('নোট (ঐচ্ছিক)', 'Note (Optional)')}
              </label>
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder={t('সংক্ষিপ্ত কারণ...', 'Brief reason...')}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="min-h-[44px] px-4 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={savingCell}
                onClick={handleConfirmCellSave}
                className="min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{savingCell ? t('সংরক্ষণ হচ্ছে...', 'Saving...') : t('সংরক্ষণ করুন', 'Save')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
