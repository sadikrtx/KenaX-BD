import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Award,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  History,
  Lock,
  MessageSquare,
  MinusCircle,
  PhoneCall,
  Plus,
  Printer,
  ShieldAlert,
  Sparkles,
  Star,
  Target,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  ActivityLog,
  Order,
  StaffAttendanceRecord,
  StaffAttendanceStatus,
  StaffBonusRuleType,
  StaffLeaveRequest,
  StaffPerformanceMemberConfig,
  StaffPerformanceSettings,
  StaffPraiseWarningEntry,
  StaffSalaryRecord,
  StaffUser,
} from '../../types';
import {
  addDaysToDhakaDateKey,
  AggregatedPerfStaffMember,
  buildEarliestActivityByDateForMember,
  computeMonthlyAttendanceForMember,
  computeMonthlyPerformanceScore,
  computeMonthlyStaffOrderSnapshot,
  computeWorkAgainstSalaryMetrics,
  extractOrderLifecycleTimestamps,
  formatDurationMinutesBn,
  PeriodBounds,
  StaffMemberFullAnalytics,
  StaffPerfPeriodKey,
  toBnDigitsPerf,
  toDhakaDateKey,
} from '../../utils/staffPerformanceAnalytics';
import { getCanonicalOrderBucket } from '../../utils/salesAnalytics';
import {
  DailyOrdersPoint,
  formatPerfNumber,
  formatPerfTaka,
  PerfOrdersPerDayChart,
} from './AdminPerformanceCharts';

interface StaffProfileViewProps {
  analytics: StaffMemberFullAnalytics;
  allOrders: Order[];
  allActivityLogs: ActivityLog[];
  period: StaffPerfPeriodKey;
  periodLabel: string;
  periodBounds: PeriodBounds;
  customFrom: string;
  customTo: string;
  onChangePeriod: (p: StaffPerfPeriodKey) => void;
  onChangeCustomFrom: (val: string) => void;
  onChangeCustomTo: (val: string) => void;
  settings: StaffPerformanceSettings;
  memberConfig: StaffPerformanceMemberConfig | null;
  attendanceRecords: StaffAttendanceRecord[];
  leaveRequests: StaffLeaveRequest[];
  salaryRecord?: StaffSalaryRecord | null;
  isSuperAdmin: boolean;
  canSwitchStaff: boolean;
  isBn: boolean;
  onBackToTeam: () => void;
  onOpenOrder?: (orderId: string) => void;
  onSaveMemberConfig: (
    member: AggregatedPerfStaffMember,
    updates: Partial<StaffPerformanceMemberConfig>,
    auditDescription: string
  ) => Promise<void>;
  onSaveStaffOwnerNote?: (staff: StaffUser, note: string) => Promise<void>;
  onSaveAttendanceOverride: (params: {
    member: AggregatedPerfStaffMember;
    dateKey: string;
    status: StaffAttendanceStatus;
    isLate?: boolean;
    note?: string;
  }) => Promise<void>;
  onSaveSalaryAmount?: (
    member: AggregatedPerfStaffMember,
    newSalary: number | null
  ) => Promise<void>;
  onAddSalaryDeduction?: (params: {
    member: AggregatedPerfStaffMember;
    monthKey: string;
    amount: number;
    note: string;
  }) => Promise<void>;
  onDeleteSalaryDeduction?: (params: {
    member: AggregatedPerfStaffMember;
    deductionId: string;
  }) => Promise<void>;
}

const WEEKDAY_EN = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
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

function formatRoleLabel(role: string, isBn: boolean): string {
  switch (String(role || '').toLowerCase()) {
    case 'super_admin':
      return isBn ? 'সুপার অ্যাডমিন' : 'Super Admin';
    case 'admin':
      return isBn ? 'অ্যাডমিন' : 'Admin';
    case 'manager':
      return isBn ? 'ম্যানেজার' : 'Manager';
    case 'moderator':
      return isBn ? 'মডারেটর' : 'Moderator';
    default:
      return isBn ? 'স্টাফ' : 'Staff';
  }
}

function formatDateShort(ms: number | null, isBn: boolean): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-US', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleDateString(isBn ? 'bn-BD' : 'en-US');
  }
}

function formatDateTime(ms: number | null, isBn: boolean): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    const d = new Date(ms);
    const locale = isBn ? 'bn-BD' : 'en-US';
    const dPart = new Intl.DateTimeFormat(locale, {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
    const tPart = new Intl.DateTimeFormat(locale, {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
    return `${dPart} · ${tPart}`;
  } catch {
    return new Date(ms).toLocaleString(isBn ? 'bn-BD' : 'en-US');
  }
}

function formatHourRange(hourStart: number | null, isBn: boolean): string {
  if (hourStart === null) return '—';
  const next = (hourStart + 1) % 24;
  if (!isBn) {
    const fmt = (h: number) => {
      const suffix = h >= 12 ? 'PM' : 'AM';
      const h12 = h % 12 === 0 ? 12 : h % 12;
      return `${h12} ${suffix}`;
    };
    return `${fmt(hourStart)} – ${fmt(next)}`;
  }
  const fmtBn = (h: number) => {
    const period = h < 12 ? 'সকাল' : h < 16 ? 'দুপুর' : h < 19 ? 'বিকাল' : 'রাত';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${period} ${toBnDigitsPerf(h12)}টা`;
  };
  return `${fmtBn(hourStart)} – ${fmtBn(next)}`;
}

function getOrderBucketChip(order: Order, isBn: boolean): { label: string; className: string } {
  const b = getCanonicalOrderBucket(order);
  switch (b) {
    case 'delivered':
      return {
        label: isBn ? 'ডেলিভার্ড' : 'Delivered',
        className: 'bg-emerald-50 text-[#047857] border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
      };
    case 'processing':
    case 'ready_to_ship':
    case 'in_transit':
      return {
        label: isBn ? 'প্রসেসিং / শিপিং' : 'Processing / Shipping',
        className: 'bg-teal-50 text-[#0F766E] border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800',
      };
    case 'confirmed':
      return {
        label: isBn ? 'কনফার্মড' : 'Confirmed',
        className: 'bg-[#FFF9EC] text-[#0F766E] border-[#EAE0C8] dark:bg-slate-800 dark:text-teal-300 dark:border-slate-700',
      };
    case 'returned':
    case 'failed_delivery':
      return {
        label:
          b === 'failed_delivery'
            ? isBn
              ? 'ডেলিভারি ব্যর্থ'
              : 'Failed Delivery'
            : isBn
            ? 'রিটার্ন'
            : 'Returned',
        className: 'bg-amber-50 text-[#B45309] border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
      };
    case 'cancelled':
      return {
        label: isBn ? 'ক্যানসেল' : 'Cancelled',
        className: 'bg-rose-50 text-[#BE123C] border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
      };
    default:
      return {
        label: isBn ? 'পেন্ডিং' : 'Pending',
        className: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      };
  }
}

export const StaffProfileView: React.FC<StaffProfileViewProps> = ({
  analytics,
  allOrders,
  allActivityLogs,
  period,
  periodLabel,
  periodBounds,
  customFrom,
  customTo,
  onChangePeriod,
  onChangeCustomFrom,
  onChangeCustomTo,
  settings,
  memberConfig,
  attendanceRecords,
  leaveRequests,
  salaryRecord,
  isSuperAdmin,
  canSwitchStaff,
  onBackToTeam,
  onOpenOrder,
  onSaveMemberConfig,
  onSaveStaffOwnerNote,
  onSaveAttendanceOverride,
  onSaveSalaryAmount,
  onAddSalaryDeduction,
  onDeleteSalaryDeduction,
}) => {
  const { t, language } = useLanguage();
  const isBn = language === 'bn';
  const fmtDigits = (v: string | number) => (isBn ? toBnDigitsPerf(v) : String(v));

  const { member } = analytics;
  const todayKey = useMemo(() => toDhakaDateKey(Date.now()), []);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => todayKey.slice(0, 7));
  const [showAllOrders, setShowAllOrders] = useState<boolean>(false);

  // Target & Bonus editor state (Super Admin only; base salary is managed in its own locked card)
  const [editingTargets, setEditingTargets] = useState<boolean>(false);
  const [orderTargetInput, setOrderTargetInput] = useState<string>('');
  const [revenueTargetInput, setRevenueTargetInput] = useState<string>('');
  const [bonusTypeInput, setBonusTypeInput] = useState<StaffBonusRuleType>('none');
  const [bonusValueInput, setBonusValueInput] = useState<string>('');
  const [savingConfig, setSavingConfig] = useState<boolean>(false);

  // Super Admin ONLY: Locked Salary Lock/Edit state + History + Deduction inline/modal
  const [isEditingSalary, setIsEditingSalary] = useState<boolean>(false);
  const [salaryDraftInput, setSalaryDraftInput] = useState<string>('');
  const [savingSalary, setSavingSalary] = useState<boolean>(false);
  const [showSalaryHistory, setShowSalaryHistory] = useState<boolean>(false);
  const [showDeductionForm, setShowDeductionForm] = useState<boolean>(false);
  const [deductionAmtInput, setDeductionAmtInput] = useState<string>('');
  const [deductionNoteInput, setDeductionNoteInput] = useState<string>('');
  const [deductionErr, setDeductionErr] = useState<string>('');
  const [savingDeduction, setSavingDeduction] = useState<boolean>(false);

  // Praise / Warning log editor state
  const [praiseType, setPraiseType] = useState<'praise' | 'warning'>('praise');
  const [praiseText, setPraiseText] = useState<string>('');
  const [praiseDate, setPraiseDate] = useState<string>(() => todayKey);
  const [savingPraise, setSavingPraise] = useState<boolean>(false);

  // Owner Private Note from Staff Management
  const [privateNoteDraft, setPrivateNoteDraft] = useState<string>(member.ownerNote || '');
  const [savingPrivateNote, setSavingPrivateNote] = useState<boolean>(false);
  const [privateNoteSaved, setPrivateNoteSaved] = useState<boolean>(false);

  useEffect(() => {
    setOrderTargetInput(
      memberConfig?.monthlyOrderTarget ? String(memberConfig.monthlyOrderTarget) : ''
    );
    setRevenueTargetInput(
      memberConfig?.monthlyRevenueTarget ? String(memberConfig.monthlyRevenueTarget) : ''
    );
    setBonusTypeInput(memberConfig?.bonusType || 'none');
    setBonusValueInput(memberConfig?.bonusValue ? String(memberConfig.bonusValue) : '');
    setIsEditingSalary(false);
    setShowDeductionForm(false);
    setShowSalaryHistory(false);
  }, [memberConfig, member.key]);

  useEffect(() => {
    setPrivateNoteDraft(member.ownerNote || '');
  }, [member.key, member.ownerNote]);

  // Earliest activity by date for attendance & active span
  const earliestActivityMsByDate = useMemo(
    () => buildEarliestActivityByDateForMember(member, allOrders, allActivityLogs),
    [member, allOrders, allActivityLogs]
  );

  // Monthly Attendance summary for selected month
  const monthlyAttendance = useMemo(
    () =>
      computeMonthlyAttendanceForMember({
        member,
        monthKey: selectedMonthKey,
        todayKey,
        settings,
        attendanceRecords,
        leaveRequests,
        earliestActivityMsByDate,
      }),
    [
      member,
      selectedMonthKey,
      todayKey,
      settings,
      attendanceRecords,
      leaveRequests,
      earliestActivityMsByDate,
    ]
  );

  // Monthly Performance Score (0–100)
  const scoreBreakdown = useMemo(
    () =>
      computeMonthlyPerformanceScore({
        deliveryRatePct: analytics.successRate,
        attendanceRatePct: monthlyAttendance.attendanceRatePct,
        orderTargetProgressPct: analytics.orderTargetProgressPct,
        revenueTargetProgressPct: analytics.revenueTargetProgressPct,
        weights: settings.scoreWeights,
      }),
    [
      analytics.successRate,
      monthlyAttendance.attendanceRatePct,
      analytics.orderTargetProgressPct,
      analytics.revenueTargetProgressPct,
      settings.scoreWeights,
    ]
  );

  // Month order snapshot & Work Against Salary (STRICTLY Super Admin ONLY)
  const memberAllTimeOrders = useMemo(
    () =>
      allOrders.filter((o) => {
        const sid = String(
          o.confirmedByStaffId || o.handledByStaffId || o.createdByStaffId || ''
        ).trim();
        const sname = String(
          o.confirmedByStaffName || o.handledByStaffName || o.createdByStaffName || ''
        )
          .trim()
          .toLowerCase();
        return (sid && member.staffIds.has(sid)) || (sname && member.lowerNames.has(sname));
      }),
    [allOrders, member]
  );

  const workAgainstSalary = useMemo(() => {
    if (!isSuperAdmin) return null;
    const monthSnapshot = computeMonthlyStaffOrderSnapshot(
      memberAllTimeOrders,
      selectedMonthKey
    );
    return computeWorkAgainstSalaryMetrics({
      monthKey: selectedMonthKey,
      salaryRecord: salaryRecord || null,
      legacyBaseSalary: memberConfig?.monthlyBaseSalary ?? null,
      monthSnapshot,
      bonusConfig: memberConfig,
    });
  }, [isSuperAdmin, memberAllTimeOrders, selectedMonthKey, salaryRecord, memberConfig]);

  // Daily Bar Chart
  const dailyChartData = useMemo<DailyOrdersPoint[]>(() => {
    const numDays =
      period === 'today'
        ? 1
        : period === '7d'
        ? 7
        : period === '30d' || period === 'this_month'
        ? Math.min(31, Math.max(7, periodBounds.dayCount))
        : 14;

    const endKey = periodBounds.endDateKey || todayKey;
    const buckets = new Map<string, DailyOrdersPoint>();
    for (let i = numDays - 1; i >= 0; i--) {
      const dk = addDaysToDhakaDateKey(endKey, -i);
      const [, mm, dd] = dk.split('-').map(Number);
      const dt = new Date(Date.UTC(2026, (mm || 1) - 1, dd || 1));
      const shortLabel = dt.toLocaleDateString(isBn ? 'bn-BD' : 'en-US', {
        day: '2-digit',
        month: 'short',
      });
      buckets.set(dk, {
        dateKey: dk,
        label: shortLabel,
        fullLabel: dk,
        confirmed: 0,
        delivered: 0,
      });
    }

    for (const order of analytics.handledOrders) {
      const { primaryEventMs } = extractOrderLifecycleTimestamps(order);
      if (primaryEventMs === null) continue;
      const dk = toDhakaDateKey(primaryEventMs);
      const pt = buckets.get(dk);
      if (!pt) continue;
      pt.confirmed++;
      if (getCanonicalOrderBucket(order) === 'delivered') {
        pt.delivered++;
      }
    }

    return Array.from(buckets.values());
  }, [analytics.handledOrders, period, periodBounds, todayKey, isBn]);

  const praiseWarningList = useMemo<StaffPraiseWarningEntry[]>(
    () =>
      [...(memberConfig?.praiseWarningLogs || [])].sort((a, b) =>
        String(b.date || b.createdAt).localeCompare(String(a.date || a.createdAt))
      ),
    [memberConfig?.praiseWarningLogs]
  );

  const praiseCount = useMemo(
    () => praiseWarningList.filter((e) => e.type === 'praise').length,
    [praiseWarningList]
  );
  const warningCount = useMemo(
    () => praiseWarningList.filter((e) => e.type === 'warning').length,
    [praiseWarningList]
  );

  const handleSaveTargetsAndBonus = async () => {
    if (!isSuperAdmin || savingConfig) return;
    setSavingConfig(true);
    try {
      const ordT = Number(orderTargetInput);
      const revT = Number(revenueTargetInput);
      const bonV = Number(bonusValueInput);

      const nextOrderTarget = Number.isFinite(ordT) && ordT > 0 ? Math.round(ordT) : null;
      const nextRevenueTarget = Number.isFinite(revT) && revT > 0 ? Math.round(revT) : null;
      const nextBonusValue =
        bonusTypeInput !== 'none' && Number.isFinite(bonV) && bonV > 0 ? bonV : null;

      await onSaveMemberConfig(
        member,
        {
          monthlyOrderTarget: nextOrderTarget,
          monthlyRevenueTarget: nextRevenueTarget,
          bonusType: bonusTypeInput,
          bonusValue: nextBonusValue,
        },
        `${member.primaryName}: Monthly targets/bonus updated`
      );
      setEditingTargets(false);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleStartEditSalary = () => {
    if (!isSuperAdmin || !workAgainstSalary) return;
    setSalaryDraftInput(
      workAgainstSalary.hasSalary && workAgainstSalary.monthlySalary !== null
        ? String(workAgainstSalary.monthlySalary)
        : ''
    );
    setIsEditingSalary(true);
  };

  const handleSaveSalary = async () => {
    if (!isSuperAdmin || !onSaveSalaryAmount || savingSalary) return;
    const raw = Number(salaryDraftInput);
    const nextSalary =
      salaryDraftInput.trim() === ''
        ? null
        : Number.isFinite(raw) && raw > 0
        ? Math.round(raw)
        : null;
    setSavingSalary(true);
    try {
      await onSaveSalaryAmount(member, nextSalary);
      setIsEditingSalary(false);
    } finally {
      setSavingSalary(false);
    }
  };

  const handleSubmitDeduction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !onAddSalaryDeduction || savingDeduction) return;
    const amt = Number(deductionAmtInput);
    const note = deductionNoteInput.trim();
    if (!Number.isFinite(amt) || amt <= 0) {
      setDeductionErr(t('সঠিক পরিমাণ লিখুন', 'Enter a valid amount'));
      return;
    }
    if (!note) {
      setDeductionErr(t('কারণ/নোট আবশ্যক', 'Note is required'));
      return;
    }
    setSavingDeduction(true);
    setDeductionErr('');
    try {
      await onAddSalaryDeduction({
        member,
        monthKey: selectedMonthKey,
        amount: Math.round(amt),
        note,
      });
      setDeductionAmtInput('');
      setDeductionNoteInput('');
      setShowDeductionForm(false);
    } finally {
      setSavingDeduction(false);
    }
  };

  const handleAddPraiseOrWarning = async () => {
    if (!isSuperAdmin || savingPraise || !praiseText.trim()) return;
    setSavingPraise(true);
    try {
      const entry: StaffPraiseWarningEntry = {
        id: `pw_${Date.now()}`,
        type: praiseType,
        text: praiseText.trim(),
        date: praiseDate || todayKey,
        createdAt: new Date().toISOString(),
        createdBy: 'Super Admin',
      };
      const nextLogs = [entry, ...(memberConfig?.praiseWarningLogs || [])];
      await onSaveMemberConfig(
        member,
        { praiseWarningLogs: nextLogs },
        `${member.primaryName}: ${praiseType} entry added — "${entry.text}"`
      );
      setPraiseText('');
    } finally {
      setSavingPraise(false);
    }
  };

  const handleDeletePraiseWarning = async (entryId: string) => {
    if (!isSuperAdmin) return;
    const nextLogs = (memberConfig?.praiseWarningLogs || []).filter((x) => x.id !== entryId);
    await onSaveMemberConfig(
      member,
      { praiseWarningLogs: nextLogs },
      `${member.primaryName}: Praise/warning entry deleted`
    );
  };

  const handleSavePrivateNote = async () => {
    if (!isSuperAdmin || !onSaveStaffOwnerNote || savingPrivateNote) return;
    setSavingPrivateNote(true);
    setPrivateNoteSaved(false);
    try {
      await onSaveStaffOwnerNote(member.rawStaffRecord, privateNoteDraft.trim());
      setPrivateNoteSaved(true);
      window.setTimeout(() => setPrivateNoteSaved(false), 2500);
    } finally {
      setSavingPrivateNote(false);
    }
  };

  const handleToggleLeaveDay = async (dateKey: string, currentStatus: string, labelBn?: string) => {
    if (!isSuperAdmin) return;
    if (dateKey > todayKey || labelBn === 'যোগদানের পূর্বে') return;
    const nextStatus: StaffAttendanceStatus = currentStatus === 'leave' ? 'present' : 'leave';
    await onSaveAttendanceOverride({
      member,
      dateKey,
      status: nextStatus,
      isLate: false,
      note: nextStatus === 'leave' ? 'Owner override: Leave' : 'Owner override: Present',
    });
  };

  const periodOptions: Array<{ key: StaffPerfPeriodKey; label: string }> = [
    { key: 'all', label: t('সব সময়', 'All Time') },
    { key: 'today', label: t('আজ', 'Today') },
    { key: '7d', label: t('৭ দিন', '7 Days') },
    { key: '30d', label: t('৩০ দিন', '30 Days') },
    { key: 'this_month', label: t('এই মাস', 'This Month') },
    { key: 'custom', label: t('কাস্টম', 'Custom') },
  ];

  const displayedOrders = showAllOrders
    ? analytics.handledOrders
    : analytics.handledOrders.slice(0, 12);

  const renderDeltaBadge = (delta: number | null, suffix = '%') => {
    if (delta === null || !Number.isFinite(delta) || delta === 0) return null;
    const isUp = delta > 0;
    return (
      <span
        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums ${
          isUp
            ? 'bg-emerald-50 text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300'
            : 'bg-rose-50 text-[#BE123C] dark:bg-rose-950/60 dark:text-rose-300'
        }`}
      >
        {isUp ? '↑' : '↓'} {fmtDigits(Math.abs(delta).toFixed(1))}
        {suffix}
      </span>
    );
  };

  const bestWeekdayText =
    analytics.peakPattern.bestWeekdayIndex !== null
      ? isBn
        ? `${analytics.peakPattern.bestWeekdayLabelBn} (${fmtDigits(analytics.peakPattern.bestWeekdayCount)})`
        : `${WEEKDAY_EN[analytics.peakPattern.bestWeekdayIndex] || '—'} (${analytics.peakPattern.bestWeekdayCount})`
      : '—';

  return (
    <div className="space-y-4 sm:space-y-5 min-w-0 max-w-full pb-24 md:pb-0">
      {/* Top Action Bar */}
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3.5 sm:p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          {canSwitchStaff && (
            <button
              type="button"
              onClick={onBackToTeam}
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:border-[#0F766E] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
              <span>{t('দলের তালিকায় ফিরুন', 'Back to Team')}</span>
            </button>
          )}

          {/* Period Pills */}
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700">
            {periodOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => onChangePeriod(opt.key)}
                className={`px-2.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  period === opt.key
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F766E] dark:hover:text-teal-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => onChangeCustomFrom(e.target.value)}
                className="px-2.5 py-2 min-h-[40px] rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
              />
              <span className="text-slate-500">–</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => onChangeCustomTo(e.target.value)}
                className="px-2.5 py-2 min-h-[40px] rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
              />
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="hidden md:inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-extrabold transition-colors cursor-pointer shrink-0"
        >
          <Printer className="w-4 h-4" />
          <span>{t('রিপোর্ট প্রিন্ট', 'Print Report')}</span>
        </button>
      </div>

      {/* Profile Header & Core 6 KPI Grid */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            {member.avatar ? (
              <img
                src={member.avatar}
                alt={member.primaryName}
                className="w-14 h-14 rounded-2xl object-cover border border-[#EAE0C8] dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-[#0F766E] text-white font-black text-xl flex items-center justify-center shrink-0">
                {member.primaryName.charAt(0).toUpperCase()}
              </div>
            )}

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white break-words">
                  {member.displayName}
                </h2>
                <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-950/60 dark:text-teal-300 border border-[#0F766E]/20 dark:border-teal-800">
                  {formatRoleLabel(member.role, isBn)}
                </span>
                {analytics.isInactive7d && (
                  <span className="px-2.5 py-0.5 rounded-md text-xs font-extrabold bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700">
                    {t('নিষ্ক্রিয়', 'Inactive')}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                <span>
                  {t('যোগদান', 'Joined')}: {formatDateShort(member.joinedAtMs, isBn)}
                </span>
                <span>
                  {t('শেষ অ্যাক্টিভ', 'Last active')}: {formatDateTime(analytics.lastActiveMs, isBn)}
                </span>
                <span className="font-extrabold text-[#0F766E] dark:text-teal-400">
                  {t('সক্রিয় দিন', 'Active days')} ({periodLabel}): {fmtDigits(analytics.activeDaysCount)}
                </span>
              </div>
            </div>
          </div>

          {analytics.vsTeamAvgHandledDiffPct !== null && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold shrink-0">
              <span className="text-slate-600 dark:text-slate-300">
                {t('দলের গড় থেকে', 'Vs Team Avg')}:{' '}
              </span>
              <span
                className={
                  analytics.vsTeamAvgHandledDiffPct >= 0
                    ? 'text-[#047857] dark:text-emerald-400 font-extrabold'
                    : 'text-[#B45309] dark:text-amber-400 font-extrabold'
                }
              >
                {analytics.vsTeamAvgHandledDiffPct >= 0
                  ? `+${fmtDigits(Math.abs(analytics.vsTeamAvgHandledDiffPct).toFixed(1))}%`
                  : `-${fmtDigits(Math.abs(analytics.vsTeamAvgHandledDiffPct).toFixed(1))}%`}
              </span>
            </div>
          )}
        </div>

        {/* Core 6 Numbers */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-[#EAE0C8]/80 dark:border-slate-800">
          <div className="p-3.5 rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                {t('হ্যান্ডল করা অর্ডার', 'Orders Handled')}
              </span>
              {renderDeltaBadge(analytics.confirmedDeltaPct)}
            </div>
            <div className="text-xl font-black text-slate-900 dark:text-white tabular-nums">
              {formatPerfNumber(analytics.confirmedCount, isBn)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                {t('ডেলিভার্ড', 'Delivered')}
              </span>
              {renderDeltaBadge(analytics.deliveredDeltaPct)}
            </div>
            <div className="text-xl font-black text-[#047857] dark:text-emerald-400 tabular-nums">
              {formatPerfNumber(analytics.deliveredCount, isBn)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 space-y-1">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
              {t('ক্যানসেল', 'Cancelled')}
            </span>
            <div className="text-xl font-black text-[#BE123C] dark:text-rose-400 tabular-nums">
              {formatPerfNumber(analytics.cancelledCount, isBn)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 space-y-1">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
              {t('রিটার্ন', 'Returned')}
            </span>
            <div className="text-xl font-black text-[#B45309] dark:text-amber-400 tabular-nums">
              {formatPerfNumber(analytics.returnedCount, isBn)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                {t('ডেলিভার্ড বিক্রি', 'Delivered Sales')}
              </span>
              {renderDeltaBadge(analytics.revenueDeltaPct)}
            </div>
            <div className="text-xl font-black text-[#047857] dark:text-emerald-400 tabular-nums">
              {formatPerfTaka(analytics.deliveredRevenue, isBn)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                {t('সফলতার হার', 'Delivery Rate')}
              </span>
              {renderDeltaBadge(analytics.successRateDeltaPts, 'pt')}
            </div>
            <div className="text-xl font-black text-[#0F766E] dark:text-teal-400 tabular-nums">
              {analytics.successRate !== null
                ? `${fmtDigits(analytics.successRate.toFixed(1))}%`
                : '—'}
            </div>
          </div>
        </div>

        {/* Targets & Bonus Rule (no base salary field here) */}
        {(analytics.orderTarget !== null ||
          analytics.revenueTarget !== null ||
          isSuperAdmin) && (
          <div className="pt-3 border-t border-[#EAE0C8]/80 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-slate-100">
                <Target className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                <span>{t('মাসিক টার্গেট ও বোনাস', 'Monthly Targets & Bonus')}</span>
              </div>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => setEditingTargets((prev) => !prev)}
                  className="print:hidden px-3.5 min-h-[40px] rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-[#0F766E] dark:text-teal-300 hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
                >
                  {editingTargets
                    ? t('বন্ধ করুন', 'Close')
                    : t('টার্গেট ও বোনাস সেট করুন', 'Set Targets & Bonus')}
                </button>
              )}
            </div>

            {(analytics.orderTarget !== null || analytics.revenueTarget !== null) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {analytics.orderTarget !== null && (
                  <div className="p-3 rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-slate-700 dark:text-slate-200">
                        {t('অর্ডার টার্গেট', 'Order Target')}
                      </span>
                      <span className="text-[#0F766E] dark:text-teal-300 tabular-nums">
                        {formatPerfNumber(analytics.confirmedCount, isBn)} /{' '}
                        {formatPerfNumber(analytics.orderTarget, isBn)}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0F766E] transition-all"
                        style={{
                          width: `${Math.min(100, analytics.orderTargetProgressPct ?? 0)}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {analytics.revenueTarget !== null && (
                  <div className="p-3 rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-slate-700 dark:text-slate-200">
                        {t('বিক্রি টার্গেট', 'Sales Target')}
                      </span>
                      <span className="text-[#047857] dark:text-emerald-300 tabular-nums">
                        {formatPerfTaka(analytics.deliveredRevenue, isBn)} /{' '}
                        {formatPerfTaka(analytics.revenueTarget, isBn)}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#F2A007] transition-all"
                        style={{
                          width: `${Math.min(100, analytics.revenueTargetProgressPct ?? 0)}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {editingTargets && isSuperAdmin && (
              <div className="print:hidden p-4 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('মাসিক অর্ডার টার্গেট', 'Monthly Order Target')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={orderTargetInput}
                      onChange={(e) => setOrderTargetInput(e.target.value)}
                      placeholder="0"
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('মাসিক বিক্রি টার্গেট (৳)', 'Monthly Sales Target (৳)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={revenueTargetInput}
                      onChange={(e) => setRevenueTargetInput(e.target.value)}
                      placeholder="0"
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('বোনাস নিয়ম', 'Bonus Rule')}
                    </label>
                    <select
                      value={bonusTypeInput}
                      onChange={(e) => setBonusTypeInput(e.target.value as StaffBonusRuleType)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
                    >
                      <option value="none">{t('কোনো বোনাস নেই', 'No Bonus')}</option>
                      <option value="per_delivered_order">
                        {t('প্রতি ডেলিভার্ড অর্ডার (৳)', 'Per Delivered Order (৳)')}
                      </option>
                      <option value="revenue_percent">
                        {t('ডেলিভার্ড বিক্রির %', '% of Delivered Sales')}
                      </option>
                    </select>
                  </div>

                  {bonusTypeInput !== 'none' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        {bonusTypeInput === 'per_delivered_order'
                          ? t('বোনাস পরিমাণ (৳)', 'Bonus Amount (৳)')
                          : t('বোনাস হার (%)', 'Bonus Rate (%)')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        value={bonusValueInput}
                        onChange={(e) => setBonusValueInput(e.target.value)}
                        placeholder={bonusTypeInput === 'per_delivered_order' ? '20' : '2'}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white"
                      />
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingTargets(false)}
                    className="min-h-[44px] px-4 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    {t('বাতিল', 'Cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={savingConfig}
                    onClick={handleSaveTargetsAndBonus}
                    className="min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>{savingConfig ? t('সংরক্ষণ হচ্ছে...', 'Saving...') : t('সেভ করুন', 'Save')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* UNIFIED CARD: Monthly Score (0-100) + Super Admin ONLY Salary & Work Against Salary */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EAE0C8]/80 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#F2A007]" />
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {isSuperAdmin
                ? t('মাসিক স্কোর ও বেতনের বিপরীতে কাজ', 'Monthly Score & Work Against Salary')
                : t('মাসিক পারফরম্যান্স স্কোর', 'Monthly Performance Score')}
            </h3>
          </div>
          <input
            type="month"
            value={selectedMonthKey}
            onChange={(e) => e.target.value && setSelectedMonthKey(e.target.value)}
            className="px-3 min-h-[38px] rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
          />
        </div>

        <div className={`grid grid-cols-1 ${isSuperAdmin ? 'lg:grid-cols-2' : ''} gap-4`}>
          {/* Left Side: Monthly Score (0-100) */}
          <div className="p-4 rounded-2xl bg-[#FFF9EC]/60 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                {t('মাসিক স্কোর', 'Monthly Score')}
              </span>
              <span className="text-2xl font-black text-[#0F766E] dark:text-teal-300 tabular-nums">
                {scoreBreakdown.totalScore !== null
                  ? `${fmtDigits(scoreBreakdown.totalScore)} / ${fmtDigits(100)}`
                  : '—'}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                <span>
                  {t('ডেলিভারি হার', 'Delivery Rate')} ({fmtDigits(scoreBreakdown.deliveryWeight)}%)
                </span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                  {scoreBreakdown.deliveryRatePct !== null
                    ? `${fmtDigits(scoreBreakdown.deliveryRatePct)}%`
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                <span>
                  {t('হাজিরা হার', 'Attendance Rate')} ({fmtDigits(scoreBreakdown.attendanceWeight)}%)
                </span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                  {scoreBreakdown.attendanceRatePct !== null
                    ? `${fmtDigits(scoreBreakdown.attendanceRatePct)}%`
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                <span>
                  {t('টার্গেট অগ্রগতি', 'Target Progress')} ({fmtDigits(scoreBreakdown.targetWeight)}%)
                </span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                  {scoreBreakdown.targetProgressPct !== null
                    ? `${fmtDigits(scoreBreakdown.targetProgressPct)}%`
                    : '—'}
                </span>
              </div>
            </div>

            {!isSuperAdmin && (
              <div className="pt-2.5 border-t border-[#EAE0C8] dark:border-slate-700 flex items-center justify-between text-xs font-extrabold">
                <span className="text-slate-700 dark:text-slate-200">
                  {t('অর্জিত বোনাস', 'Earned Bonus')}
                </span>
                <span className="text-[#047857] dark:text-emerald-400 tabular-nums">
                  {formatPerfTaka(analytics.bonusAndSalary.earnedBonusTaka, isBn)}
                </span>
              </div>
            )}
          </div>

          {/* Right Side: STRICTLY Super Admin ONLY — Locked Salary, History, Work Against Salary & Month-End Payable */}
          {isSuperAdmin && workAgainstSalary && (
            <div className="p-4 rounded-2xl bg-[#FFF9EC]/75 dark:bg-slate-800/80 border border-[#EAE0C8] dark:border-slate-700 space-y-3.5">
              {/* Locked Salary Header Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#EAE0C8] dark:border-slate-700">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                  <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                    {t('মাসিক বেতন', 'Monthly Salary')}
                  </span>
                </div>

                {!isEditingSalary ? (
                  <div className="flex items-center gap-2">
                    {workAgainstSalary.hasSalary && workAgainstSalary.monthlySalary !== null ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-sm font-black text-slate-900 dark:text-white tabular-nums">
                        <Lock className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                        <span>{formatPerfTaka(workAgainstSalary.monthlySalary, isBn)}</span>
                      </span>
                    ) : (
                      <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                        {t('বেতন সেট করা হয়নি', 'Salary not set')}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={handleStartEditSalary}
                      className="print:hidden inline-flex items-center gap-1 px-3 min-h-[36px] rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>
                        {workAgainstSalary.hasSalary
                          ? t('এডিট', 'Edit')
                          : t('বেতন সেট করুন', 'Set Salary')}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                    <input
                      type="number"
                      min={0}
                      value={salaryDraftInput}
                      onChange={(e) => setSalaryDraftInput(e.target.value)}
                      placeholder="15000"
                      className="flex-1 sm:w-32 min-h-[40px] px-3 rounded-xl border border-[#0F766E] bg-white dark:bg-slate-900 text-sm font-black text-slate-900 dark:text-white tabular-nums"
                      autoFocus
                    />
                    <button
                      type="button"
                      disabled={savingSalary}
                      onClick={handleSaveSalary}
                      className="min-h-[40px] px-3 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {savingSalary ? t('সেভ...', 'Saving...') : t('সেভ', 'Save')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingSalary(false)}
                      className="min-h-[40px] px-2.5 rounded-xl border border-[#EAE0C8] dark:border-slate-600 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Work Against Salary Ratios */}
              {workAgainstSalary.hasSalary ? (
                <div className="space-y-2.5 text-xs">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-600 dark:text-slate-300">
                        {t('বিক্রি ÷ বেতন', 'Sales ÷ Salary')}
                      </span>
                      <span className="font-extrabold text-[#0F766E] dark:text-teal-300 tabular-nums">
                        {workAgainstSalary.salesToSalaryRatio !== null
                          ? isBn
                            ? `বেতনের ${fmtDigits(workAgainstSalary.salesToSalaryRatio.toFixed(1))} গুণ বিক্রি`
                            : `${workAgainstSalary.salesToSalaryRatio.toFixed(1)}× salary`
                          : '—'}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0F766E] transition-all"
                        style={{
                          width: `${
                            workAgainstSalary.salesToSalaryRatio !== null
                              ? Math.min(100, (workAgainstSalary.salesToSalaryRatio / 15) * 100)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-600 dark:text-slate-300">
                      {t('প্রতি অর্ডারে খরচ', 'Cost per Order')}
                    </span>
                    <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                      {workAgainstSalary.costPerOrderTaka !== null
                        ? formatPerfTaka(workAgainstSalary.costPerOrderTaka, isBn)
                        : '—'}
                    </span>
                  </div>

                  {/* Month-End Salary Ready Summary */}
                  <div className="pt-2 border-t border-[#EAE0C8] dark:border-slate-700 space-y-1.5 tabular-nums">
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span>{t('বোনাস (এই মাস)', 'Bonus (this month)')}</span>
                      <span className="font-bold text-[#047857] dark:text-emerald-400">
                        +{formatPerfTaka(workAgainstSalary.earnedBonusTaka, isBn)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <div className="flex items-center gap-1.5">
                        <span>{t('মাসিক কর্তন', 'Deductions')}</span>
                        <button
                          type="button"
                          onClick={() => setShowDeductionForm((v) => !v)}
                          className="print:hidden inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/60 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10px] font-bold cursor-pointer"
                        >
                          <MinusCircle className="w-3 h-3" />
                          <span>{t('+ কর্তন', '+ Add')}</span>
                        </button>
                      </div>
                      <span className="font-bold text-[#BE123C] dark:text-rose-400">
                        −{formatPerfTaka(workAgainstSalary.deductionsTotalTaka, isBn)}
                      </span>
                    </div>

                    {workAgainstSalary.deductionsForMonth.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {workAgainstSalary.deductionsForMonth.map((ded) => (
                          <span
                            key={ded.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/50 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 text-[10px] font-semibold"
                          >
                            <span>
                              {ded.note}: {formatPerfTaka(ded.amount, isBn)}
                            </span>
                            {onDeleteSalaryDeduction && (
                              <button
                                type="button"
                                onClick={() =>
                                  onDeleteSalaryDeduction({ member, deductionId: ded.id })
                                }
                                className="print:hidden hover:text-rose-900 dark:hover:text-white cursor-pointer"
                                aria-label={t('কর্তন মুছুন', 'Remove deduction')}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}

                    {showDeductionForm && (
                      <form
                        onSubmit={handleSubmitDeduction}
                        className="print:hidden p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 space-y-2 mt-1"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="number"
                            min={1}
                            required
                            value={deductionAmtInput}
                            onChange={(e) => setDeductionAmtInput(e.target.value)}
                            placeholder={t('পরিমাণ (৳)', 'Amount (৳)')}
                            className="min-h-[38px] px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                          />
                          <input
                            type="text"
                            required
                            maxLength={200}
                            value={deductionNoteInput}
                            onChange={(e) => setDeductionNoteInput(e.target.value)}
                            placeholder={t('নোট (আবশ্যক)', 'Note (required)')}
                            className="min-h-[38px] px-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                          />
                        </div>
                        {deductionErr && (
                          <p className="text-[11px] font-bold text-[#BE123C] dark:text-rose-400">
                            {deductionErr}
                          </p>
                        )}
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setShowDeductionForm(false)}
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-500 cursor-pointer"
                          >
                            {t('বাতিল', 'Cancel')}
                          </button>
                          <button
                            type="submit"
                            disabled={savingDeduction}
                            className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {savingDeduction ? t('সেভ...', 'Saving...') : t('যোগ করুন', 'Add')}
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="pt-1.5 border-t border-[#EAE0C8] dark:border-slate-700 flex items-center justify-between font-black text-slate-900 dark:text-white">
                      <span>{t('মোট প্রাপ্য', 'Net Payable')}</span>
                      <span className="text-sm text-[#0F766E] dark:text-teal-300">
                        {workAgainstSalary.netPayableTaka !== null
                          ? formatPerfTaka(workAgainstSalary.netPayableTaka, isBn)
                          : '—'}
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Collapsible Salary Edit History */}
              {(salaryRecord?.history?.length || 0) > 0 && (
                <div className="pt-1 print:hidden">
                  <button
                    type="button"
                    onClick={() => setShowSalaryHistory((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>
                      {t('বেতন পরিবর্তনের ইতিহাস', 'Salary History')} (
                      {fmtDigits(salaryRecord!.history.length)})
                    </span>
                    {showSalaryHistory ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {showSalaryHistory && (
                    <ul className="mt-2 space-y-1.5 max-h-36 overflow-y-auto text-[11px]">
                      {salaryRecord!.history.map((h) => (
                        <li
                          key={h.id}
                          className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-[#EAE0C8]/80 dark:border-slate-700 flex flex-wrap items-center justify-between gap-1 tabular-nums"
                        >
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            {h.previousSalary !== null
                              ? formatPerfTaka(h.previousSalary, isBn)
                              : t('নেই', 'None')}{' '}
                            →{' '}
                            {h.newSalary !== null
                              ? formatPerfTaka(h.newSalary, isBn)
                              : t('নেই', 'None')}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {h.changedBy} · {formatDateShort(Date.parse(h.date), isBn)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 6 Detail Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
            <Clock className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
            <span>{t('গতি', 'Speed')}</span>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-[#EAE0C8]/60 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-300">
                {t('অর্ডার → কনফার্ম', 'Order → Confirm')}
              </span>
              <span className="font-extrabold text-[#0F766E] dark:text-teal-300 tabular-nums">
                {formatDurationMinutesBn(analytics.speed.avgOrderToConfirmMinutes, isBn)}
              </span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-slate-600 dark:text-slate-300">
                {t('কনফার্ম → শিপড', 'Confirm → Shipped')}
              </span>
              <span className="font-extrabold text-[#0F766E] dark:text-teal-300 tabular-nums">
                {formatDurationMinutesBn(analytics.speed.avgConfirmToShipMinutes, isBn)}
              </span>
            </div>
          </div>
        </div>

        <div
          className={`p-4 rounded-2xl bg-white dark:bg-slate-900 border space-y-2.5 ${
            analytics.workload.hasOver24h
              ? 'border-[#BE123C] dark:border-rose-500'
              : 'border-[#EAE0C8] dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
              <Activity className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
              <span>{t('কাজের চাপ', 'Current Workload')}</span>
            </div>
            {analytics.workload.hasOver24h && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 text-[#BE123C] border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800 text-[10px] font-extrabold">
                <AlertTriangle className="w-3 h-3" />
                <span>
                  {t('২৪ঘণ্টা+', '24h+')} ({fmtDigits(analytics.workload.over24hCount)})
                </span>
              </span>
            )}
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-[#EAE0C8]/60 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-300">
                {t('হাতে থাকা অর্ডার', 'In-Hand Orders')}
              </span>
              <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                {formatPerfNumber(analytics.workload.inHandCount, isBn)}
              </span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-slate-600 dark:text-slate-300">
                {t('সবচেয়ে পুরনো অর্ডার', 'Oldest Pending')}
              </span>
              <span
                className={`font-extrabold tabular-nums ${
                  analytics.workload.hasOver24h
                    ? 'text-[#BE123C] dark:text-rose-400'
                    : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {analytics.workload.oldestOrderAgeHours !== null
                  ? `${fmtDigits(analytics.workload.oldestOrderAgeHours)} ${t('ঘণ্টা', 'hrs')}`
                  : '—'}
              </span>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
            <ShieldAlert className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
            <span>{t('মান', 'Quality')}</span>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-[#EAE0C8]/60 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-300">
                {t('রিটার্ন ও ব্যর্থ', 'Returned & Failed')}
              </span>
              <span className="font-extrabold text-[#B45309] dark:text-amber-400 tabular-nums">
                {formatPerfNumber(analytics.quality.totalReturnAndFailCount, isBn)}
              </span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-slate-600 dark:text-slate-300">
                {t('স্ট্যাটাস সংশোধন', 'Status Corrections')}
              </span>
              <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                {formatPerfNumber(analytics.quality.statusCorrectionsCount, isBn)}
              </span>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
            <PhoneCall className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
            <span>{t('কল ও নোট', 'Calls & Notes')}</span>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-[#EAE0C8]/60 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-300">
                {t('কাস্টমার কল', 'Customer Calls')}
              </span>
              <span className="font-extrabold text-[#0F766E] dark:text-teal-300 tabular-nums">
                {formatPerfNumber(analytics.callsAndNotes.callsCount, isBn)}
              </span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-slate-600 dark:text-slate-300">
                {t('অর্ডার নোট', 'Order Notes')}
              </span>
              <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                {formatPerfNumber(analytics.callsAndNotes.notesCount, isBn)}
              </span>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
            <Sparkles className="w-4 h-4 text-[#F2A007]" />
            <span>{t('সেরা দিন ও সময়', 'Best Day & Hours')}</span>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-[#EAE0C8]/60 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-300">
                {t('সেরা বার', 'Best Weekday')}
              </span>
              <span className="font-extrabold text-slate-900 dark:text-white">{bestWeekdayText}</span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-slate-600 dark:text-slate-300">
                {t('ব্যস্ত সময়', 'Peak Hours')}
              </span>
              <span className="font-extrabold text-[#0F766E] dark:text-teal-300">
                {formatHourRange(analytics.peakPattern.peakHourStart, isBn)}
              </span>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
            <Star className="w-4 h-4 text-[#F2A007]" />
            <span>{t('কাস্টমার রেটিং', 'Customer Rating')}</span>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-[#EAE0C8]/60 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-300">
                {t('গড় রেটিং', 'Avg Rating')}
              </span>
              <span className="font-extrabold text-[#9A5B00] dark:text-[#F2A007] tabular-nums">
                {analytics.customerRating.averageRating !== null
                  ? `★ ${fmtDigits(analytics.customerRating.averageRating)} / ${fmtDigits(5)}`
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-slate-600 dark:text-slate-300">
                {t('রিভিউ সংখ্যা', 'Reviews')}
              </span>
              <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                {formatPerfNumber(analytics.customerRating.linkedReviewCount, isBn)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Daily Orders & 6-Month Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <PerfOrdersPerDayChart
          title={`${t('দৈনিক হ্যান্ডল করা অর্ডার', 'Daily Handled Orders')} (${periodLabel})`}
          data={dailyChartData}
          isBn={isBn}
          zeroStateNote={t('কোনো হ্যান্ডল করা অর্ডার নেই।', 'No handled orders in this period.')}
        />

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
              <span>{t('৬ মাসের অর্ডার ট্রেন্ড', '6-Month Order Trend')}</span>
            </h3>
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
              {t('মোট', 'Total')}:{' '}
              {formatPerfNumber(
                analytics.sixMonthTrend.reduce((s, b) => s + b.handledCount, 0),
                isBn
              )}
            </span>
          </div>

          <div className="flex items-end gap-2.5 h-40 pt-4 px-2 border-b border-[#EAE0C8] dark:border-slate-700">
            {(() => {
              const maxM = Math.max(1, ...analytics.sixMonthTrend.map((b) => b.handledCount));
              return analytics.sixMonthTrend.map((b) => {
                const pct = b.handledCount > 0 ? Math.max(10, (b.handledCount / maxM) * 100) : 0;
                const mLabel = isBn ? b.labelBn : b.labelEn;
                return (
                  <div
                    key={b.monthKey}
                    className="flex-1 h-full flex flex-col items-center justify-end gap-1 min-w-0"
                  >
                    <span className="text-[10px] font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">
                      {formatPerfNumber(b.handledCount, isBn)}
                    </span>
                    <div className="w-full max-w-[36px] flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-lg transition-all ${
                          b.handledCount > 0
                            ? 'bg-[#0F766E] dark:bg-teal-500'
                            : 'bg-[#EAE0C8]/70 dark:bg-slate-800 h-[3px]'
                        }`}
                        style={b.handledCount > 0 ? { height: `${pct}%` } : undefined}
                        title={`${mLabel}: ${b.handledCount}`}
                      />
                    </div>
                  </div>
                );
              });
            })()}
          </div>

          <div className="flex items-center gap-2.5 pt-2 px-2">
            {analytics.sixMonthTrend.map((b) => (
              <div
                key={b.monthKey}
                className="flex-1 text-center text-[10px] font-bold text-slate-600 dark:text-slate-400 truncate"
              >
                {isBn ? b.labelBn : b.labelEn}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Monthly Attendance & Leave Calendar + Honest Active Span */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#EAE0C8]/80 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {t('মাসিক হাজিরা ও ছুটি', 'Monthly Attendance & Leave')}
            </h3>
          </div>
          <span className="text-xs font-extrabold text-[#0F766E] dark:text-teal-300 tabular-nums">
            {t('দৈনিক সক্রিয় সময়', 'Avg Active Span')}:{' '}
            {analytics.avgDailySpanMinutes !== null
              ? formatDurationMinutesBn(analytics.avgDailySpanMinutes, isBn)
              : '—'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-bold tabular-nums">
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-[#047857] border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
            {t('হাজির', 'Present')} {fmtDigits(monthlyAttendance.presentDays)}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-teal-50 text-[#0F766E] border border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800">
            {t('অর্ধদিবস', 'Half')} {fmtDigits(monthlyAttendance.halfDays)}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-[#BE123C] border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800">
            {t('অনুপস্থিত', 'Absent')} {fmtDigits(monthlyAttendance.absentDays)}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[#F2A007]/15 text-[#9A5B00] border border-[#F2A007]/40 dark:text-[#F2A007]">
            {t('ছুটি', 'Leave')} {fmtDigits(monthlyAttendance.leaveDays)}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700">
            {t('দেরি', 'Late')} {fmtDigits(monthlyAttendance.lateDays)}
          </span>
        </div>

        <div className="grid grid-cols-7 sm:grid-cols-10 md:grid-cols-16 gap-1.5">
          {monthlyAttendance.days.map((d) => {
            const dayNum = Number(d.dateKey.slice(-2));
            const code = isBn ? d.shortCodeBn : SHORT_CODE_EN[d.status] || '—';
            const lbl = isBn ? d.labelBn : LABEL_EN[d.status] || '—';
            const canToggle = isSuperAdmin && d.dateKey <= todayKey && d.labelBn !== 'যোগদানের পূর্বে';
            const colorCls =
              d.status === 'present'
                ? d.isLate
                  ? 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700'
                  : 'bg-emerald-50 text-[#047857] border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                : d.status === 'half_day'
                ? 'bg-teal-50 text-[#0F766E] border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800'
                : d.status === 'leave'
                ? 'bg-[#F2A007]/20 text-[#9A5B00] border-[#F2A007] dark:text-[#F2A007]'
                : d.status === 'weekly_off'
                ? 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                : d.status === 'absent'
                ? 'bg-rose-50 text-[#BE123C] border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                : d.status === 'scheduled'
                ? 'bg-indigo-50 text-indigo-700 border-indigo-200 border-dashed dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-700'
                : 'bg-slate-50 text-slate-400 border-slate-200 dark:bg-slate-800/40 dark:text-slate-500 dark:border-slate-700';
            return (
              <button
                key={d.dateKey}
                type="button"
                disabled={!canToggle}
                onClick={() => handleToggleLeaveDay(d.dateKey, d.status, d.labelBn)}
                title={`${d.dateKey}: ${lbl}`}
                className={`p-1.5 rounded-xl border text-center flex flex-col items-center justify-center ${colorCls} ${
                  canToggle ? 'hover:scale-105 cursor-pointer' : 'cursor-default opacity-80'
                }`}
              >
                <span className="text-[10px] font-bold opacity-80">{fmtDigits(dayNum)}</span>
                <span className="text-[11px] font-black">{code}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Praise / Warning Log & Owner Private Note */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#EAE0C8]/80 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {t('প্রশংসা ও সতর্কতা', 'Praise & Warnings')}
              </h3>
            </div>
            <div className="flex items-center gap-2 text-xs font-bold tabular-nums">
              <span className="px-2 py-0.5 rounded bg-emerald-50 text-[#047857] border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
                {t('প্রশংসা', 'Praise')}: {fmtDigits(praiseCount)}
              </span>
              <span className="px-2 py-0.5 rounded bg-rose-50 text-[#BE123C] border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800">
                {t('সতর্কতা', 'Warning')}: {fmtDigits(warningCount)}
              </span>
            </div>
          </div>

          {isSuperAdmin && (
            <div className="print:hidden flex flex-col sm:flex-row gap-2">
              <select
                value={praiseType}
                onChange={(e) => setPraiseType(e.target.value as 'praise' | 'warning')}
                className="min-h-[42px] px-2.5 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
              >
                <option value="praise">{t('প্রশংসা', 'Praise')}</option>
                <option value="warning">{t('সতর্কতা', 'Warning')}</option>
              </select>
              <input
                type="date"
                value={praiseDate}
                onChange={(e) => setPraiseDate(e.target.value)}
                className="min-h-[42px] px-2.5 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
              />
              <input
                type="text"
                value={praiseText}
                onChange={(e) => setPraiseText(e.target.value)}
                placeholder={t('নোট লিখুন...', 'Enter note...')}
                className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={savingPraise || !praiseText.trim()}
                onClick={handleAddPraiseOrWarning}
                className="min-h-[42px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                <span>{t('যোগ', 'Add')}</span>
              </button>
            </div>
          )}

          {praiseWarningList.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center bg-[#FFF9EC]/50 dark:bg-slate-800/40 rounded-xl border border-dashed border-[#EAE0C8] dark:border-slate-700">
              {t('কোনো রেকর্ড নেই।', 'No records yet.')}
            </p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {praiseWarningList.map((entry) => (
                <div
                  key={entry.id}
                  className="p-2.5 rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold shrink-0 ${
                        entry.type === 'praise'
                          ? 'bg-emerald-50 text-[#047857] border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                          : 'bg-rose-50 text-[#BE123C] border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                      }`}
                    >
                      {entry.type === 'praise'
                        ? t('প্রশংসা', 'Praise')
                        : t('সতর্কতা', 'Warning')}
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100 break-words">
                      {entry.text}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {entry.date}
                    </span>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => handleDeletePraiseWarning(entry.id)}
                        className="print:hidden text-rose-500 hover:text-rose-700 p-1 cursor-pointer"
                        title={t('মুছুন', 'Delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {isSuperAdmin && (
          <div className="print:hidden p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#EAE0C8]/80 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {t('মালিকের ব্যক্তিগত নোট', "Owner's Private Note")}
                </h3>
              </div>
            </div>

            <textarea
              rows={4}
              value={privateNoteDraft}
              onChange={(e) => setPrivateNoteDraft(e.target.value)}
              placeholder={t('ব্যক্তিগত নোট লিখুন...', 'Write private note...')}
              className="w-full rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 p-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
            />

            <div className="flex items-center justify-end">
              <button
                type="button"
                disabled={
                  savingPrivateNote ||
                  privateNoteDraft.trim() === (member.ownerNote || '').trim()
                }
                onClick={handleSavePrivateNote}
                className="min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {privateNoteSaved ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{t('সংরক্ষিত', 'Saved')}</span>
                  </>
                ) : (
                  <span>
                    {savingPrivateNote
                      ? t('সংরক্ষণ হচ্ছে...', 'Saving...')
                      : t('নোট সেভ করুন', 'Save Note')}
                  </span>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Handled Orders List */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#EAE0C8]/80 dark:border-slate-800">
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            {t('হ্যান্ডল করা অর্ডার', 'Handled Orders')} (
            {formatPerfNumber(analytics.handledOrders.length, isBn)})
          </h3>
          {analytics.handledOrders.length > 12 && (
            <button
              type="button"
              onClick={() => setShowAllOrders((prev) => !prev)}
              className="print:hidden text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
            >
              {showAllOrders
                ? t('কম দেখুন', 'Show Less')
                : t(
                    `সব ${formatPerfNumber(analytics.handledOrders.length, isBn)}টি দেখুন`,
                    `View All (${analytics.handledOrders.length})`
                  )}
            </button>
          )}
        </div>

        {displayedOrders.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center bg-[#FFF9EC]/50 dark:bg-slate-800/40 rounded-xl border border-dashed border-[#EAE0C8] dark:border-slate-700">
            {t('কোনো হ্যান্ডল করা অর্ডার নেই।', 'No handled orders.')}
          </p>
        ) : (
          <div className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
            {displayedOrders.map((order) => {
              const chip = getOrderBucketChip(order, isBn);
              const { primaryEventMs } = extractOrderLifecycleTimestamps(order);
              return (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => onOpenOrder && onOpenOrder(order.id)}
                  className="w-full py-2.5 px-2 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#FFF9EC]/60 dark:hover:bg-slate-800/50 rounded-xl transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-mono font-extrabold text-xs text-[#0F766E] dark:text-teal-300 inline-flex items-center gap-1">
                      <span>#{order.siteOrderNumber || order.id}</span>
                      <ArrowUpRight className="w-3.5 h-3.5 print:hidden" />
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${chip.className}`}
                    >
                      {chip.label}
                    </span>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                      {order.deliveryName || order.customerName || t('গ্রাহক', 'Customer')}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-xs tabular-nums shrink-0">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {formatDateTime(primaryEventMs, isBn)}
                    </span>
                    <span className="font-black text-slate-900 dark:text-white">
                      {formatPerfTaka(order.totalAmount || 0, isBn)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Mobile Sticky Bottom Action Bar (<= 15% height) */}
      <div className="print:hidden fixed bottom-0 inset-x-0 z-30 md:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-[#EAE0C8] dark:border-slate-800 px-3 py-2 flex items-center gap-2 shadow-lg">
        {canSwitchStaff && (
          <button
            type="button"
            onClick={onBackToTeam}
            className="min-h-[44px] px-3.5 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs font-extrabold text-slate-800 dark:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
            <span>{t('তালিকা', 'Team')}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => window.print()}
          className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          <span>{t('মাসিক রিপোর্ট প্রিন্ট', 'Print Monthly Report')}</span>
        </button>
      </div>
    </div>
  );
};
