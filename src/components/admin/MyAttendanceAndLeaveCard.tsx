import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Send,
  Trophy,
  UserCheck,
} from 'lucide-react';
import {
  ActivityLog,
  Order,
  StaffAttendanceRecord,
  StaffLeaveRequest,
  StaffPerformanceSettings,
  StaffUser,
  UserRole,
} from '../../types';
import {
  DEFAULT_STAFF_PERFORMANCE_SETTINGS,
  logActivityToDB,
  saveStaffAttendanceRecordToDB,
  saveStaffLeaveRequestToDB,
  subscribeToStaffAttendance,
  subscribeToStaffLeaveRequests,
  subscribeToStaffPerformanceSettings,
} from '../../lib/firebase';
import {
  aggregatePerfStaffMembers,
  buildEarliestActivityByDateForMember,
  computeMonthlyAttendanceForMember,
  evaluateLateArrival,
  resolveDayAttendanceForMember,
  toBnDigitsPerf,
  toDhakaDateKey,
} from '../../utils/staffPerformanceAnalytics';

interface MyAttendanceAndLeaveCardProps {
  currentStaff: StaffUser | null;
  currentRole: UserRole;
  staffList: StaffUser[];
  orders: Order[];
  activityLogs: ActivityLog[];
  isBn: boolean;
  onOpenMyPerformanceProfile?: (staffKey: string) => void;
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

export const MyAttendanceAndLeaveCard: React.FC<MyAttendanceAndLeaveCardProps> = ({
  currentStaff,
  currentRole,
  staffList,
  orders,
  activityLogs,
  isBn,
  onOpenMyPerformanceProfile,
}) => {
  const [settings, setSettings] = useState<StaffPerformanceSettings>(
    DEFAULT_STAFF_PERFORMANCE_SETTINGS
  );
  const [attendanceRecords, setAttendanceRecords] = useState<StaffAttendanceRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<StaffLeaveRequest[]>([]);

  const todayKey = useMemo(() => toDhakaDateKey(Date.now()), []);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => todayKey.slice(0, 7));
  const [showCalendar, setShowCalendar] = useState<boolean>(false);
  const [showLeaveForm, setShowLeaveForm] = useState<boolean>(false);

  const [leaveFrom, setLeaveFrom] = useState<string>(todayKey);
  const [leaveTo, setLeaveTo] = useState<string>(todayKey);
  const [leaveReason, setLeaveReason] = useState<string>('');
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [submittingCheckIn, setSubmittingCheckIn] = useState<boolean>(false);
  const [submittingLeave, setSubmittingLeave] = useState<boolean>(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsubSettings = subscribeToStaffPerformanceSettings((s) => setSettings(s));
    const unsubAtt = subscribeToStaffAttendance((a) => setAttendanceRecords(a));
    const unsubLeave = subscribeToStaffLeaveRequests((l) => setLeaveRequests(l));
    return () => {
      unsubSettings();
      unsubAtt();
      unsubLeave();
    };
  }, []);

  const myMember = useMemo(() => {
    const baseList =
      staffList && staffList.length > 0
        ? staffList
        : currentStaff
        ? [currentStaff]
        : [
            {
              id: 'admin-root',
              name: 'Super Admin',
              email: 'admin@kenax.com',
              role: currentRole || 'super_admin',
              createdAt: new Date().toISOString(),
            } as StaffUser,
          ];
    const team = aggregatePerfStaffMembers(baseList);
    if (!currentStaff) return team[0] || null;
    const normEmail = String(currentStaff.email || '').trim().toLowerCase();
    return (
      team.find(
        (m) => (normEmail && m.email.toLowerCase() === normEmail) || m.staffIds.has(currentStaff.id)
      ) ||
      team[0] ||
      null
    );
  }, [staffList, currentStaff, currentRole]);

  const earliestActivityByDate = useMemo(() => {
    if (!myMember) return new Map<string, number>();
    return buildEarliestActivityByDateForMember(myMember, orders, activityLogs);
  }, [myMember, orders, activityLogs]);

  const todayResolved = useMemo(() => {
    if (!myMember) return null;
    const attendanceByKeyAndDate = new Map<string, StaffAttendanceRecord>();
    for (const rec of attendanceRecords) {
      attendanceByKeyAndDate.set(`${rec.staffKey.toLowerCase()}__${rec.dateKey}`, rec);
    }
    const approvedLeaves = leaveRequests.filter((r) => r.status === 'approved');
    return resolveDayAttendanceForMember({
      member: myMember,
      dateKey: todayKey,
      todayKey,
      settings,
      attendanceByKeyAndDate,
      approvedLeaves,
      earliestActivityMsByDate: earliestActivityByDate,
    });
  }, [myMember, attendanceRecords, leaveRequests, todayKey, settings, earliestActivityByDate]);

  const monthlySummary = useMemo(() => {
    if (!myMember) return null;
    return computeMonthlyAttendanceForMember({
      member: myMember,
      monthKey: selectedMonthKey,
      todayKey,
      settings,
      attendanceRecords,
      leaveRequests,
      earliestActivityMsByDate: earliestActivityByDate,
    });
  }, [
    myMember,
    selectedMonthKey,
    todayKey,
    settings,
    attendanceRecords,
    leaveRequests,
    earliestActivityByDate,
  ]);

  const myLeaveRequests = useMemo(() => {
    if (!myMember) return [];
    const k = myMember.key.toLowerCase();
    return leaveRequests
      .filter((r) => r.staffKey.toLowerCase() === k || (myMember.email && r.staffEmail.toLowerCase() === myMember.email.toLowerCase()))
      .slice(0, 5);
  }, [myMember, leaveRequests]);

  const showNotice = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(null), 3500);
  };

  // §8.1 (খ) Check-in button "আজকের হাজিরা দিন" — one tap a day
  const handleCheckInToday = async () => {
    if (!myMember || submittingCheckIn) return;
    // Owner override or approved leave cannot be overwritten by self check-in
    if (
      todayResolved?.source === 'owner_override' ||
      todayResolved?.source === 'leave_approved' ||
      todayResolved?.source === 'self_checkin'
    ) {
      return;
    }

    setSubmittingCheckIn(true);
    try {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const { isLate } = evaluateLateArrival(nowMs, settings.workStartTime);
      const record: StaffAttendanceRecord = {
        id: `${myMember.safeDocId}__${todayKey}`,
        staffKey: myMember.key.toLowerCase(),
        staffId: myMember.primaryStaffId,
        staffEmail: myMember.email,
        staffName: myMember.primaryName,
        dateKey: todayKey,
        status: 'present',
        source: 'self_checkin',
        checkInTimeIso: nowIso,
        isLate,
        updatedAt: nowIso,
        updatedBy: myMember.primaryName,
      };
      await saveStaffAttendanceRecordToDB(record);
      await logActivityToDB({
        id: `att-checkin-${nowMs}`,
        staffId: myMember.primaryStaffId,
        staffName: myMember.primaryName,
        staffEmail: myMember.email,
        staffRole: myMember.role,
        action: 'আজকের হাজিরা প্রদান',
        module: 'Staff',
        targetId: todayKey,
        details: `${myMember.primaryName} আজকের হাজিরা দিয়েছেন (${isLate ? 'দেরি' : 'সময়মতো'})।`,
        timestamp: nowIso,
      });
      showNotice('আজকের হাজিরা সফলভাবে রেকর্ড হয়েছে');
    } finally {
      setSubmittingCheckIn(false);
    }
  };

  // §9.2 Leave request submission
  const handleSubmitLeaveRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myMember || submittingLeave) return;
    setLeaveError(null);

    const cleanReason = leaveReason.trim();
    if (!leaveFrom || !leaveTo) {
      setLeaveError('শুরুর এবং শেষ তারিখ নির্বাচন করুন।');
      return;
    }
    if (leaveTo < leaveFrom) {
      setLeaveError('শেষ তারিখ শুরুর তারিখের আগে হতে পারবে না।');
      return;
    }
    if (!cleanReason) {
      setLeaveError('অনুগ্রহ করে ১ লাইনে ছুটির কারণ লিখুন।');
      return;
    }

    setSubmittingLeave(true);
    try {
      const nowIso = new Date().toISOString();
      const req: StaffLeaveRequest = {
        id: `leave-${myMember.safeDocId}-${Date.now()}`,
        staffKey: myMember.key.toLowerCase(),
        staffId: myMember.primaryStaffId,
        staffEmail: myMember.email,
        staffName: myMember.primaryName,
        fromDate: leaveFrom,
        toDate: leaveTo,
        reason: cleanReason,
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await saveStaffLeaveRequestToDB(req);
      await logActivityToDB({
        id: `leave-req-${Date.now()}`,
        staffId: myMember.primaryStaffId,
        staffName: myMember.primaryName,
        staffEmail: myMember.email,
        staffRole: myMember.role,
        action: 'ছুটির আবেদন জমা',
        module: 'Staff',
        targetId: `${leaveFrom}..${leaveTo}`,
        details: `${myMember.primaryName} ছুটির আবেদন করেছেন (${leaveFrom} থেকে ${leaveTo}): "${cleanReason}"`,
        timestamp: nowIso,
      });
      setLeaveReason('');
      setShowLeaveForm(false);
      showNotice('ছুটির আবেদন জমা হয়েছে');
    } finally {
      setSubmittingLeave(false);
    }
  };

  const shiftMonth = (delta: number) => {
    const [y, m] = selectedMonthKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    const ny = dt.getUTCFullYear();
    const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    setSelectedMonthKey(`${ny}-${nm}`);
  };

  if (!myMember) return null;

  const isCheckedInOrPresentToday =
    todayResolved?.status === 'present' || todayResolved?.status === 'half_day';
  const isSelfCheckedIn = todayResolved?.source === 'self_checkin';
  const isLockedByOwnerOrLeave =
    todayResolved?.source === 'owner_override' || todayResolved?.source === 'leave_approved';

  const [selY, selM] = selectedMonthKey.split('-').map(Number);
  const monthLabelBn = `${MONTH_NAMES_BN[(selM || 1) - 1]} ${toBnDigitsPerf(selY)}`;

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-4 min-w-0">
      {feedbackMsg && (
        <div className="px-3.5 py-2.5 rounded-xl bg-[#047857]/10 text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300 border border-[#047857]/25 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Top Row: Today's Attendance Status + Check-In Button + My Performance Profile Link + Leave Request Toggle */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-center text-[#0F766E] dark:text-teal-400 shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                আজকের হাজিরা ও ছুটি
              </h2>
              {todayResolved && (
                <span
                  className={`px-2.5 py-0.5 rounded-lg text-xs font-extrabold border ${
                    todayResolved.status === 'present'
                      ? 'bg-[#047857]/10 text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300 border-[#047857]/25'
                      : todayResolved.status === 'leave'
                      ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200'
                      : todayResolved.status === 'half_day'
                      ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-200'
                  }`}
                >
                  {todayResolved.labelBn}
                  {todayResolved.isLate ? ' · দেরি' : ''}
                </span>
              )}
              {todayResolved?.source && (
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  (
                  {todayResolved.source === 'auto_login'
                    ? 'লগইন থেকে'
                    : todayResolved.source === 'self_checkin'
                    ? 'চেক-ইন'
                    : todayResolved.source === 'owner_override'
                    ? 'মালিক নির্ধারিত'
                    : todayResolved.source === 'leave_approved'
                    ? 'অনুমোদিত ছুটি'
                    : 'স্বয়ংক্রিয়'}
                  )
                </span>
              )}
            </div>
            {monthlySummary && (
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                এই মাসে: হাজির {toBnDigitsPerf(monthlySummary.presentDays)} দিন · অনুপস্থিত{' '}
                {toBnDigitsPerf(monthlySummary.absentDays)} দিন · ছুটি{' '}
                {toBnDigitsPerf(monthlySummary.leaveDays)} দিন
                {monthlySummary.lateDays > 0 ? ` · দেরি ${toBnDigitsPerf(monthlySummary.lateDays)} দিন` : ''}
              </div>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isLockedByOwnerOrLeave && !isSelfCheckedIn ? (
            <button
              type="button"
              disabled={submittingCheckIn}
              onClick={handleCheckInToday}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-extrabold hover:bg-[#0D665F] disabled:opacity-50 transition-colors min-h-[40px] cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{submittingCheckIn ? 'রেকর্ড হচ্ছে...' : 'আজকের হাজিরা দিন'}</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#047857]/10 text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300 border border-[#047857]/25 text-xs font-extrabold min-h-[40px]">
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {todayResolved?.status === 'leave'
                  ? 'আজ ছুটিতে আছেন'
                  : isCheckedInOrPresentToday
                  ? 'আজকের হাজিরা সম্পন্ন'
                  : todayResolved?.labelBn}
              </span>
            </span>
          )}

          <button
            type="button"
            onClick={() => setShowLeaveForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E] text-xs font-bold transition-colors min-h-[40px] cursor-pointer"
          >
            <Calendar className="w-3.5 h-3.5 text-[#0F766E]" />
            <span>ছুটির আবেদন</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCalendar((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E] text-xs font-bold transition-colors min-h-[40px] cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-[#0F766E]" />
            <span>আমার হাজিরা ক্যালেন্ডার</span>
            {showCalendar ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {onOpenMyPerformanceProfile && (
            <button
              type="button"
              onClick={() => onOpenMyPerformanceProfile(myMember.key)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/30 hover:bg-[#0F766E] hover:text-white text-xs font-extrabold transition-colors min-h-[40px] cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>আমার পারফরম্যান্স প্রোফাইল</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* §9.2 Leave Request Form & Recent Leave Decisions */}
      {(showLeaveForm || myLeaveRequests.length > 0) && (
        <div className="pt-3 border-t border-[#EAE0C8]/80 dark:border-slate-800 space-y-3">
          {showLeaveForm && (
            <form
              onSubmit={handleSubmitLeaveRequest}
              className="p-3.5 rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 space-y-3"
            >
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                নতুন ছুটির আবেদন
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    শুরুর তারিখ
                  </label>
                  <input
                    type="date"
                    value={leaveFrom}
                    onChange={(e) => setLeaveFrom(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    শেষ তারিখ
                  </label>
                  <input
                    type="date"
                    value={leaveTo}
                    onChange={(e) => setLeaveTo(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    ১ লাইনের কারণ
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={leaveReason}
                    onChange={(e) => setLeaveReason(e.target.value)}
                    placeholder="যেমন: পারিবারিক কাজ / অসুস্থতা"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-medium min-h-[40px]"
                  />
                </div>
              </div>
              {leaveError && (
                <p className="text-xs font-bold text-[#BE123C] dark:text-rose-400">{leaveError}</p>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLeaveForm(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="submit"
                  disabled={submittingLeave}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0D665F] disabled:opacity-50 min-h-[38px]"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{submittingLeave ? 'জমা হচ্ছে...' : 'আবেদন জমা দিন'}</span>
                </button>
              </div>
            </form>
          )}

          {myLeaveRequests.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                সাম্প্রতিক ছুটির আবেদন:
              </span>
              {myLeaveRequests.map((req) => {
                const statusLabel =
                  req.status === 'approved'
                    ? 'অনুমোদিত'
                    : req.status === 'rejected'
                    ? 'বাতিল'
                    : 'অপেক্ষমাণ';
                const statusClass =
                  req.status === 'approved'
                    ? 'bg-[#047857]/10 text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300 border-[#047857]/25'
                    : req.status === 'rejected'
                    ? 'bg-rose-50 text-[#BE123C] dark:bg-rose-950/60 dark:text-rose-300 border-rose-200'
                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200';
                return (
                  <div
                    key={req.id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold ${statusClass}`}
                  >
                    <span className="tabular-nums">
                      {toBnDigitsPerf(req.fromDate)} → {toBnDigitsPerf(req.toDate)}
                    </span>
                    <span>· {req.reason}</span>
                    <span className="font-black">({statusLabel})</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* §9.7 Staff's Own Read-Only Attendance Calendar */}
      {showCalendar && monthlySummary && (
        <div className="pt-3 border-t border-[#EAE0C8]/80 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                আমার হাজিরা ক্যালেন্ডার ({monthLabelBn})
              </span>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                (শুধু দেখার জন্য)
              </span>
            </div>
            <div className="inline-flex items-center gap-1 bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 rounded-xl p-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 text-xs font-extrabold text-slate-900 dark:text-white">
                {monthLabelBn}
              </span>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 sm:grid-cols-10 md:grid-cols-16 gap-1.5">
            {monthlySummary.days.map((d) => {
              const dayNum = Number(d.dateKey.slice(-2));
              let cellBg =
                'bg-slate-50 text-slate-400 dark:bg-slate-800/50 dark:text-slate-500 border-slate-200 dark:border-slate-700';
              if (d.status === 'present') {
                cellBg =
                  'bg-[#047857]/10 text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300 border-[#047857]/30';
              } else if (d.status === 'half_day') {
                cellBg =
                  'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200';
              } else if (d.status === 'absent') {
                cellBg =
                  'bg-rose-50 text-[#BE123C] dark:bg-rose-950/60 dark:text-rose-300 border-rose-200';
              } else if (d.status === 'leave') {
                cellBg =
                  'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200';
              } else if (d.status === 'weekly_off') {
                cellBg =
                  'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 border-slate-200';
              }

              return (
                <div
                  key={d.dateKey}
                  title={`${d.dateKey}: ${d.labelBn}${d.isLate ? ' (দেরি)' : ''}`}
                  className={`p-1.5 rounded-xl border text-center flex flex-col items-center justify-center ${cellBg}`}
                >
                  <span className="text-[10px] font-bold opacity-75 tabular-nums">
                    {toBnDigitsPerf(dayNum)}
                  </span>
                  <span className="text-xs font-black">{d.shortCodeBn}</span>
                  {d.isLate && (
                    <span className="text-[9px] font-extrabold text-amber-700 dark:text-amber-300">
                      দেরি
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
