import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  MinusCircle,
  Plus,
  Printer,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  Order,
  StaffPerformanceMemberConfig,
  StaffSalaryRecord,
} from '../../types';
import {
  AggregatedPerfStaffMember,
  computeMonthlyStaffOrderSnapshot,
  computeWorkAgainstSalaryMetrics,
  StaffWorkAgainstSalaryMetrics,
  toBnDigitsPerf,
  toDhakaDateKey,
} from '../../utils/staffPerformanceAnalytics';
import { formatPerfTaka } from './AdminPerformanceCharts';

interface StaffSalarySheetProps {
  isSuperAdmin: boolean;
  team: AggregatedPerfStaffMember[];
  orders: Order[];
  profileConfigsByKey: Map<string, StaffPerformanceMemberConfig>;
  salaryByKey: Map<string, StaffSalaryRecord>;
  onOpenStaffProfile: (staffKey: string) => void;
  onAddDeduction: (params: {
    member: AggregatedPerfStaffMember;
    monthKey: string;
    amount: number;
    note: string;
  }) => Promise<void>;
  onDeleteDeduction: (params: {
    member: AggregatedPerfStaffMember;
    deductionId: string;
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

export const StaffSalarySheet: React.FC<StaffSalarySheetProps> = ({
  isSuperAdmin,
  team,
  orders,
  profileConfigsByKey,
  salaryByKey,
  onOpenStaffProfile,
  onAddDeduction,
  onDeleteDeduction,
}) => {
  const { t, language } = useLanguage();
  const isBn = language === 'bn';

  const todayKey = useMemo(() => toDhakaDateKey(Date.now()), []);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() =>
    todayKey.slice(0, 7)
  );

  // Add manual deduction modal state
  const [deductionModalMember, setDeductionModalMember] =
    useState<AggregatedPerfStaffMember | null>(null);
  const [deductionAmountInput, setDeductionAmountInput] = useState<string>('');
  const [deductionNoteInput, setDeductionNoteInput] = useState<string>('');
  const [deductionError, setDeductionError] = useState<string>('');
  const [savingDeduction, setSavingDeduction] = useState<boolean>(false);
  const [deletingDeductionId, setDeletingDeductionId] = useState<string | null>(
    null
  );

  const [yearNum, monthNum] = useMemo(() => {
    const parts = selectedMonthKey.split('-').map(Number);
    return [parts[0] || 2026, parts[1] || 1];
  }, [selectedMonthKey]);

  const monthLabel = useMemo(() => {
    const idx = (monthNum - 1 + 12) % 12;
    if (isBn) {
      return `${MONTH_NAMES_BN[idx]} ${toBnDigitsPerf(yearNum)}`;
    }
    return `${MONTH_NAMES_EN[idx]} ${yearNum}`;
  }, [isBn, monthNum, yearNum]);

  const activeTeam = useMemo(
    () => (isSuperAdmin ? team.filter((m) => !m.isRemoved) : []),
    [isSuperAdmin, team]
  );

  const fmtDigits = (v: string | number) =>
    isBn ? toBnDigitsPerf(v) : String(v);

  // Build rows per staff for selectedMonthKey
  const rows = useMemo(() => {
    if (!isSuperAdmin) return [];
    // Group all orders once by member key matching analytics rules
    const ordersByMember = new Map<string, Order[]>();
    for (const m of activeTeam) {
      ordersByMember.set(m.key, []);
    }
    for (const o of orders) {
      const staffId = String(
        o.confirmedByStaffId || o.handledByStaffId || o.createdByStaffId || ''
      ).trim();
      const staffName = String(
        o.confirmedByStaffName || o.handledByStaffName || o.createdByStaffName || ''
      )
        .trim()
        .toLowerCase();
      for (const m of activeTeam) {
        const matchId = staffId && m.staffIds.has(staffId);
        const matchName = staffName && m.lowerNames.has(staffName);
        if (matchId || matchName) {
          ordersByMember.get(m.key)?.push(o);
          break;
        }
      }
    }

    return activeTeam.map((member) => {
      const cfg =
        profileConfigsByKey.get(member.key.toLowerCase()) ||
        profileConfigsByKey.get(member.safeDocId) ||
        null;
      const salRec =
        salaryByKey.get(member.key.toLowerCase()) ||
        salaryByKey.get(member.safeDocId) ||
        null;
      const monthSnapshot = computeMonthlyStaffOrderSnapshot(
        ordersByMember.get(member.key) || [],
        selectedMonthKey
      );
      const metrics: StaffWorkAgainstSalaryMetrics =
        computeWorkAgainstSalaryMetrics({
          monthKey: selectedMonthKey,
          salaryRecord: salRec,
          legacyBaseSalary: cfg?.monthlyBaseSalary ?? null,
          monthSnapshot,
          bonusConfig: cfg,
        });
      return { member, metrics };
    });
  }, [isSuperAdmin, activeTeam, orders, profileConfigsByKey, salaryByKey, selectedMonthKey]);

  const totals = useMemo(() => {
    if (!isSuperAdmin) {
      return { baseSalary: 0, bonus: 0, deductions: 0, netPayable: 0, salarySetCount: 0 };
    }
    let baseSalary = 0;
    let bonus = 0;
    let deductions = 0;
    let netPayable = 0;
    let salarySetCount = 0;
    for (const r of rows) {
      if (r.metrics.hasSalary && r.metrics.monthlySalary !== null) {
        baseSalary += r.metrics.monthlySalary;
        salarySetCount++;
        netPayable += r.metrics.netPayableTaka ?? 0;
      } else if (r.metrics.earnedBonusTaka > 0) {
        netPayable += Math.max(
          0,
          r.metrics.earnedBonusTaka - r.metrics.deductionsTotalTaka
        );
      }
      bonus += r.metrics.earnedBonusTaka;
      deductions += r.metrics.deductionsTotalTaka;
    }
    return { baseSalary, bonus, deductions, netPayable, salarySetCount };
  }, [isSuperAdmin, rows]);

  // Hard privacy guard: never render salary sheet UI if viewer is not Super Admin
  if (!isSuperAdmin) return null;

  const handleShiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(yearNum, monthNum - 1 + delta, 1));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    setSelectedMonthKey(`${yy}-${mm}`);
  };

  const handleOpenAddDeduction = (member: AggregatedPerfStaffMember) => {
    setDeductionModalMember(member);
    setDeductionAmountInput('');
    setDeductionNoteInput('');
    setDeductionError('');
  };

  const handleSaveDeduction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deductionModalMember || savingDeduction) return;
    const amt = Number(deductionAmountInput);
    const note = deductionNoteInput.trim();
    if (!Number.isFinite(amt) || amt <= 0) {
      setDeductionError(
        t('সঠিক পরিমাণ (০-এর বেশি) লিখুন', 'Enter a valid amount greater than 0')
      );
      return;
    }
    if (!note) {
      setDeductionError(
        t('কর্তনের কারণ/নোট লেখা আবশ্যক', 'A note explaining the deduction is required')
      );
      return;
    }
    setSavingDeduction(true);
    setDeductionError('');
    try {
      await onAddDeduction({
        member: deductionModalMember,
        monthKey: selectedMonthKey,
        amount: Math.round(amt),
        note,
      });
      setDeductionModalMember(null);
    } catch {
      setDeductionError(t('সংরক্ষণ করতে সমস্যা হয়েছে', 'Failed to save deduction'));
    } finally {
      setSavingDeduction(false);
    }
  };

  const handleDeleteDed = async (
    member: AggregatedPerfStaffMember,
    deductionId: string
  ) => {
    if (deletingDeductionId) return;
    setDeletingDeductionId(deductionId);
    try {
      await onDeleteDeduction({ member, deductionId });
    } finally {
      setDeletingDeductionId(null);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Staff Name',
      'Email',
      'Role',
      'Month',
      'Base Salary (BDT)',
      'Earned Bonus (BDT)',
      'Manual Deductions (BDT)',
      'Deduction Notes',
      'Net Payable (BDT)',
      'Delivered Sales (BDT)',
      'Sales to Salary Ratio',
    ];
    const esc = (v: string | number) => {
      const s = String(v ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csvRows = rows.map(({ member, metrics }) => [
      member.primaryName,
      member.email || '—',
      member.role,
      selectedMonthKey,
      metrics.hasSalary && metrics.monthlySalary !== null ? metrics.monthlySalary : 'Not Set',
      metrics.earnedBonusTaka,
      metrics.deductionsTotalTaka,
      metrics.deductionsForMonth.map((d) => `${d.note} (${d.amount})`).join('; ') || '—',
      metrics.netPayableTaka !== null ? metrics.netPayableTaka : '—',
      metrics.monthDeliveredRevenue,
      metrics.salesToSalaryRatio !== null ? `${metrics.salesToSalaryRatio}x` : '—',
    ]);
    const csvContent =
      '\uFEFF' + [headers, ...csvRows].map((r) => r.map(esc).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kenax-salary-sheet-${selectedMonthKey}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-4 min-w-0">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#EAE0C8]/80 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {t('মাসিক বেতন শিট', 'Monthly Salary Sheet')} — {monthLabel}
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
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
            onClick={handleExportCsv}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] rounded-xl text-xs font-bold bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 border border-[#EAE0C8] dark:border-slate-700 hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{t('CSV', 'CSV')}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] rounded-xl text-xs font-bold bg-[#0F766E] text-white hover:bg-[#115E59] transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{t('প্রিন্ট', 'Print')}</span>
          </button>
        </div>
      </div>

      {/* Team Totals Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="p-3 rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {t('মোট মূল বেতন', 'Total Base Salary')}
          </p>
          <p className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
            {formatPerfTaka(totals.baseSalary, isBn)}
          </p>
        </div>
        <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60">
          <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
            {t('মোট অর্জিত বোনাস', 'Total Bonus')}
          </p>
          <p className="text-base sm:text-lg font-extrabold text-[#047857] dark:text-emerald-300 tabular-nums mt-0.5">
            +{formatPerfTaka(totals.bonus, isBn)}
          </p>
        </div>
        <div className="p-3 rounded-xl bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-800/60">
          <p className="text-[11px] font-bold text-rose-800 dark:text-rose-300">
            {t('মোট কর্তন', 'Total Deductions')}
          </p>
          <p className="text-base sm:text-lg font-extrabold text-[#BE123C] dark:text-rose-300 tabular-nums mt-0.5">
            −{formatPerfTaka(totals.deductions, isBn)}
          </p>
        </div>
        <div className="p-3 rounded-xl bg-[#0F766E]/10 dark:bg-teal-950/50 border border-[#0F766E]/30 dark:border-teal-800">
          <p className="text-[11px] font-bold text-[#0F766E] dark:text-teal-300">
            {t('মোট পাওনা', 'Total Net Payable')}
          </p>
          <p className="text-base sm:text-lg font-extrabold text-[#0F766E] dark:text-teal-300 tabular-nums mt-0.5">
            {formatPerfTaka(totals.netPayable, isBn)}
          </p>
        </div>
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto rounded-xl border border-[#EAE0C8] dark:border-slate-800">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-[#FFF9EC] dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 font-bold border-b border-[#EAE0C8] dark:border-slate-700">
            <tr>
              <th className="py-3 px-3.5">{t('স্টাফ', 'Staff')}</th>
              <th className="py-3 px-3 text-right">{t('বেতন', 'Salary')}</th>
              <th className="py-3 px-3 text-right">{t('+ বোনাস', '+ Bonus')}</th>
              <th className="py-3 px-3 text-right">{t('− কর্তন', '− Deductions')}</th>
              <th className="py-3 px-3 text-right">{t('= মোট পাওনা', '= Net Payable')}</th>
              <th className="py-3 px-3 text-center">{t('বিক্রি ÷ বেতন', 'Sales ÷ Salary')}</th>
              <th className="py-3 px-3.5 text-right print:hidden">{t('অ্যাকশন', 'Actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800 tabular-nums">
            {rows.map(({ member, metrics }) => (
              <tr
                key={member.key}
                className="hover:bg-[#FFF9EC]/40 dark:hover:bg-slate-800/40 transition-colors"
              >
                <td className="py-3 px-3.5">
                  <button
                    type="button"
                    onClick={() => onOpenStaffProfile(member.key)}
                    className="font-bold text-slate-900 dark:text-white hover:text-[#0F766E] dark:hover:text-teal-400 text-left inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{member.primaryName}</span>
                  </button>
                  {metrics.deductionsForMonth.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {metrics.deductionsForMonth.map((ded) => (
                        <span
                          key={ded.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/50 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 text-[10px] font-semibold"
                        >
                          <span>
                            {ded.note}: {formatPerfTaka(ded.amount, isBn)}
                          </span>
                          <button
                            type="button"
                            disabled={deletingDeductionId === ded.id}
                            onClick={() => handleDeleteDed(member, ded.id)}
                            className="hover:text-rose-900 dark:hover:text-white print:hidden cursor-pointer"
                            aria-label={t('কর্তন মুছুন', 'Remove deduction')}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </td>

                <td className="py-3 px-3 text-right font-bold text-slate-800 dark:text-slate-100">
                  {metrics.hasSalary && metrics.monthlySalary !== null ? (
                    formatPerfTaka(metrics.monthlySalary, isBn)
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenStaffProfile(member.key)}
                      className="text-[11px] font-bold text-[#0F766E] dark:text-teal-400 underline underline-offset-2 cursor-pointer"
                    >
                      {t('বেতন সেট করা হয়নি', 'Salary not set')}
                    </button>
                  )}
                </td>

                <td className="py-3 px-3 text-right font-bold text-[#047857] dark:text-emerald-400">
                  {metrics.earnedBonusTaka > 0
                    ? `+${formatPerfTaka(metrics.earnedBonusTaka, isBn)}`
                    : '—'}
                </td>

                <td className="py-3 px-3 text-right font-bold text-[#BE123C] dark:text-rose-400">
                  {metrics.deductionsTotalTaka > 0
                    ? `−${formatPerfTaka(metrics.deductionsTotalTaka, isBn)}`
                    : '—'}
                </td>

                <td className="py-3 px-3 text-right font-extrabold text-slate-900 dark:text-white">
                  {metrics.netPayableTaka !== null
                    ? formatPerfTaka(metrics.netPayableTaka, isBn)
                    : '—'}
                </td>

                <td className="py-3 px-3 text-center">
                  {metrics.salesToSalaryRatio !== null ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-[11px] font-bold">
                      {isBn
                        ? `বেতনের ${fmtDigits(metrics.salesToSalaryRatio.toFixed(1))} গুণ`
                        : `${metrics.salesToSalaryRatio.toFixed(1)}×`}
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>

                <td className="py-3 px-3.5 text-right print:hidden">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenAddDeduction(member)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 hover:bg-rose-100 text-[11px] font-bold cursor-pointer"
                      title={t('কর্তন যোগ করুন', 'Add deduction')}
                    >
                      <Plus className="w-3 h-3" />
                      <span>{t('কর্তন', 'Deduction')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenStaffProfile(member.key)}
                      className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 border border-[#EAE0C8] dark:border-slate-700 hover:bg-[#0F766E] hover:text-white cursor-pointer"
                      aria-label={t('প্রোফাইল ও বেতন এডিট', 'Profile & Edit Salary')}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Cards (360px safe, zero overflow) */}
      <div className="md:hidden space-y-3">
        {rows.map(({ member, metrics }) => (
          <div
            key={member.key}
            className="p-3.5 rounded-2xl bg-[#FFF9EC]/50 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onOpenStaffProfile(member.key)}
                className="font-extrabold text-sm text-slate-900 dark:text-white text-left truncate"
              >
                {member.primaryName}
              </button>
              {metrics.salesToSalaryRatio !== null && (
                <span className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-[11px] font-bold shrink-0">
                  {isBn
                    ? `বেতনের ${fmtDigits(metrics.salesToSalaryRatio.toFixed(1))} গুণ`
                    : `${metrics.salesToSalaryRatio.toFixed(1)}×`}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8]/80 dark:border-slate-700">
                <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                  {t('বেতন', 'Salary')}
                </p>
                <p className="font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {metrics.hasSalary && metrics.monthlySalary !== null
                    ? formatPerfTaka(metrics.monthlySalary, isBn)
                    : t('সেট করা হয়নি', 'Not set')}
                </p>
              </div>
              <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8]/80 dark:border-slate-700">
                <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                  {t('+ বোনাস', '+ Bonus')}
                </p>
                <p className="font-extrabold text-[#047857] dark:text-emerald-400 mt-0.5">
                  {metrics.earnedBonusTaka > 0
                    ? `+${formatPerfTaka(metrics.earnedBonusTaka, isBn)}`
                    : '—'}
                </p>
              </div>
              <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-[#EAE0C8]/80 dark:border-slate-700">
                <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                  {t('− কর্তন', '− Deductions')}
                </p>
                <p className="font-extrabold text-[#BE123C] dark:text-rose-400 mt-0.5">
                  {metrics.deductionsTotalTaka > 0
                    ? `−${formatPerfTaka(metrics.deductionsTotalTaka, isBn)}`
                    : '—'}
                </p>
              </div>
              <div className="p-2 rounded-xl bg-[#0F766E]/10 dark:bg-teal-950/50 border border-[#0F766E]/30 dark:border-teal-800">
                <p className="text-[10px] font-bold text-[#0F766E] dark:text-teal-300">
                  {t('মোট পাওনা', 'Net Payable')}
                </p>
                <p className="font-extrabold text-[#0F766E] dark:text-teal-300 mt-0.5">
                  {metrics.netPayableTaka !== null
                    ? formatPerfTaka(metrics.netPayableTaka, isBn)
                    : '—'}
                </p>
              </div>
            </div>

            {metrics.deductionsForMonth.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {metrics.deductionsForMonth.map((ded) => (
                  <span
                    key={ded.id}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 text-[11px] font-semibold"
                  >
                    <span>
                      {ded.note}: {formatPerfTaka(ded.amount, isBn)}
                    </span>
                    <button
                      type="button"
                      disabled={deletingDeductionId === ded.id}
                      onClick={() => handleDeleteDed(member, ded.id)}
                      className="p-0.5 cursor-pointer"
                      aria-label={t('কর্তন মুছুন', 'Remove deduction')}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1 print:hidden">
              <button
                type="button"
                onClick={() => handleOpenAddDeduction(member)}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-[#BE123C] dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 text-xs font-bold cursor-pointer"
              >
                <MinusCircle className="w-3.5 h-3.5" />
                <span>{t('কর্তন যোগ', 'Add Deduction')}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenStaffProfile(member.key)}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
              >
                <span>{t('বেতন এডিট / প্রোফাইল', 'Edit Salary / Profile')}</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Manual Deduction Modal */}
      {deductionModalMember && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeductionModalMember(null)}
        >
          <form
            onSubmit={handleSaveDeduction}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EAE0C8] dark:border-slate-800">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {t('কর্তন যোগ করুন', 'Add Deduction')} —{' '}
                  {deductionModalMember.primaryName}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {monthLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeductionModalMember(null)}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {t('পরিমাণ (৳)', 'Amount (৳)')}
              </label>
              <input
                type="number"
                min={1}
                required
                value={deductionAmountInput}
                onChange={(e) => setDeductionAmountInput(e.target.value)}
                placeholder="500"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {t('কারণ / নোট (আবশ্যক)', 'Note / Reason (Required)')}
              </label>
              <input
                type="text"
                required
                maxLength={250}
                value={deductionNoteInput}
                onChange={(e) => setDeductionNoteInput(e.target.value)}
                placeholder={t(
                  'যেমন: অগ্রিম বেতন / অনুপস্থিতি কর্তন',
                  'e.g. Salary advance / Absence deduction'
                )}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            {deductionError && (
              <p className="text-xs font-bold text-[#BE123C] dark:text-rose-400">
                {deductionError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeductionModalMember(null)}
                className="min-h-[44px] px-4 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={savingDeduction}
                className="min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {savingDeduction
                  ? t('সংরক্ষণ হচ্ছে...', 'Saving...')
                  : t('সংরক্ষণ করুন', 'Save')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
