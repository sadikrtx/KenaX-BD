import React, { useState } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  AggregatedPerfStaffMember,
  formatDurationMinutesBn,
  StaffMemberFullAnalytics,
  toBnDigitsPerf,
} from '../../utils/staffPerformanceAnalytics';
import { formatPerfNumber, formatPerfTaka } from './AdminPerformanceCharts';

interface StaffCompareModalProps {
  team: AggregatedPerfStaffMember[];
  analyticsByKey: Map<string, StaffMemberFullAnalytics>;
  periodLabel: string;
  isBn: boolean;
  onClose: () => void;
}

export const StaffCompareModal: React.FC<StaffCompareModalProps> = ({
  team,
  analyticsByKey,
  periodLabel,
  onClose,
}) => {
  const { t, language } = useLanguage();
  const isBn = language === 'bn';
  const fmtDigits = (v: string | number) => (isBn ? toBnDigitsPerf(v) : String(v));

  const activeTeam = team.filter((m) => !m.isRemoved);
  const [firstKey, setFirstKey] = useState<string>(activeTeam[0]?.key || '');
  const [secondKey, setSecondKey] = useState<string>(activeTeam[1]?.key || activeTeam[0]?.key || '');

  const firstAnalytics = analyticsByKey.get(firstKey);
  const secondAnalytics = analyticsByKey.get(secondKey);

  const compareRows: Array<{
    label: string;
    valA: string;
    valB: string;
    highlightA?: boolean;
    highlightB?: boolean;
  }> = [
    {
      label: t('হ্যান্ডল করা অর্ডার', 'Orders Handled'),
      valA: formatPerfNumber(firstAnalytics?.confirmedCount ?? 0, isBn),
      valB: formatPerfNumber(secondAnalytics?.confirmedCount ?? 0, isBn),
      highlightA: (firstAnalytics?.confirmedCount ?? 0) > (secondAnalytics?.confirmedCount ?? 0),
      highlightB: (secondAnalytics?.confirmedCount ?? 0) > (firstAnalytics?.confirmedCount ?? 0),
    },
    {
      label: t('ডেলিভার্ড', 'Delivered'),
      valA: formatPerfNumber(firstAnalytics?.deliveredCount ?? 0, isBn),
      valB: formatPerfNumber(secondAnalytics?.deliveredCount ?? 0, isBn),
      highlightA: (firstAnalytics?.deliveredCount ?? 0) > (secondAnalytics?.deliveredCount ?? 0),
      highlightB: (secondAnalytics?.deliveredCount ?? 0) > (firstAnalytics?.deliveredCount ?? 0),
    },
    {
      label: t('ডেলিভার্ড বিক্রি', 'Delivered Sales'),
      valA: formatPerfTaka(firstAnalytics?.deliveredRevenue ?? 0, isBn),
      valB: formatPerfTaka(secondAnalytics?.deliveredRevenue ?? 0, isBn),
      highlightA: (firstAnalytics?.deliveredRevenue ?? 0) > (secondAnalytics?.deliveredRevenue ?? 0),
      highlightB: (secondAnalytics?.deliveredRevenue ?? 0) > (firstAnalytics?.deliveredRevenue ?? 0),
    },
    {
      label: t('সফলতার হার', 'Delivery Rate'),
      valA:
        firstAnalytics?.successRate !== null && firstAnalytics?.successRate !== undefined
          ? `${fmtDigits(firstAnalytics.successRate.toFixed(1))}%`
          : '—',
      valB:
        secondAnalytics?.successRate !== null && secondAnalytics?.successRate !== undefined
          ? `${fmtDigits(secondAnalytics.successRate.toFixed(1))}%`
          : '—',
      highlightA:
        (firstAnalytics?.successRate ?? -1) > (secondAnalytics?.successRate ?? -1) &&
        (firstAnalytics?.successRate ?? 0) > 0,
      highlightB:
        (secondAnalytics?.successRate ?? -1) > (firstAnalytics?.successRate ?? -1) &&
        (secondAnalytics?.successRate ?? 0) > 0,
    },
    {
      label: t('ক্যানসেল', 'Cancelled'),
      valA: formatPerfNumber(firstAnalytics?.cancelledCount ?? 0, isBn),
      valB: formatPerfNumber(secondAnalytics?.cancelledCount ?? 0, isBn),
    },
    {
      label: t('রিটার্ন ও ব্যর্থ', 'Returned & Failed'),
      valA: formatPerfNumber(firstAnalytics?.quality.totalReturnAndFailCount ?? 0, isBn),
      valB: formatPerfNumber(secondAnalytics?.quality.totalReturnAndFailCount ?? 0, isBn),
    },
    {
      label: t('অর্ডার → কনফার্ম', 'Order → Confirm'),
      valA: formatDurationMinutesBn(firstAnalytics?.speed.avgOrderToConfirmMinutes ?? null, isBn),
      valB: formatDurationMinutesBn(secondAnalytics?.speed.avgOrderToConfirmMinutes ?? null, isBn),
    },
    {
      label: t('কনফার্ম → শিপড', 'Confirm → Shipped'),
      valA: formatDurationMinutesBn(firstAnalytics?.speed.avgConfirmToShipMinutes ?? null, isBn),
      valB: formatDurationMinutesBn(secondAnalytics?.speed.avgConfirmToShipMinutes ?? null, isBn),
    },
    {
      label: t('হাতে থাকা অর্ডার', 'In-Hand Orders'),
      valA: formatPerfNumber(firstAnalytics?.workload.inHandCount ?? 0, isBn),
      valB: formatPerfNumber(secondAnalytics?.workload.inHandCount ?? 0, isBn),
    },
    {
      label: t('স্ট্যাটাস সংশোধন', 'Status Corrections'),
      valA: formatPerfNumber(firstAnalytics?.quality.statusCorrectionsCount ?? 0, isBn),
      valB: formatPerfNumber(secondAnalytics?.quality.statusCorrectionsCount ?? 0, isBn),
    },
    {
      label: t('কল ও নোট', 'Calls & Notes'),
      valA: `${fmtDigits(firstAnalytics?.callsAndNotes.callsCount ?? 0)} ${t('কল', 'calls')} · ${fmtDigits(
        firstAnalytics?.callsAndNotes.notesCount ?? 0
      )} ${t('নোট', 'notes')}`,
      valB: `${fmtDigits(secondAnalytics?.callsAndNotes.callsCount ?? 0)} ${t('কল', 'calls')} · ${fmtDigits(
        secondAnalytics?.callsAndNotes.notesCount ?? 0
      )} ${t('নোট', 'notes')}`,
    },
    {
      label: t('সক্রিয় দিন', 'Active Days'),
      valA: `${fmtDigits(firstAnalytics?.activeDaysCount ?? 0)} ${t('দিন', 'days')}`,
      valB: `${fmtDigits(secondAnalytics?.activeDaysCount ?? 0)} ${t('দিন', 'days')}`,
    },
    {
      label: t('কাস্টমার রেটিং', 'Customer Rating'),
      valA:
        firstAnalytics?.customerRating.averageRating !== null &&
        firstAnalytics?.customerRating.averageRating !== undefined
          ? `★ ${fmtDigits(firstAnalytics.customerRating.averageRating)} (${fmtDigits(
              firstAnalytics.customerRating.linkedReviewCount
            )})`
          : '—',
      valB:
        secondAnalytics?.customerRating.averageRating !== null &&
        secondAnalytics?.customerRating.averageRating !== undefined
          ? `★ ${fmtDigits(secondAnalytics.customerRating.averageRating)} (${fmtDigits(
              secondAnalytics.customerRating.linkedReviewCount
            )})`
          : '—',
    },
    {
      label: t('অর্জিত বোনাস', 'Earned Bonus'),
      valA:
        (firstAnalytics?.bonusAndSalary.earnedBonusTaka ?? 0) > 0
          ? formatPerfTaka(firstAnalytics?.bonusAndSalary.earnedBonusTaka ?? 0, isBn)
          : '—',
      valB:
        (secondAnalytics?.bonusAndSalary.earnedBonusTaka ?? 0) > 0
          ? formatPerfTaka(secondAnalytics?.bonusAndSalary.earnedBonusTaka ?? 0, isBn)
          : '—',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#EAE0C8] dark:border-slate-800 flex items-center justify-between gap-2 bg-[#FFF9EC] dark:bg-slate-800/80">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowLeftRight className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              {t('দুই স্টাফের তুলনা', 'Compare Staff')} — {periodLabel}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-white dark:hover:bg-slate-700 dark:text-slate-300 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                {t('প্রথম স্টাফ', 'First Staff')}
              </label>
              <select
                value={firstKey}
                onChange={(e) => setFirstKey(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E] cursor-pointer"
              >
                {activeTeam.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                {t('দ্বিতীয় স্টাফ', 'Second Staff')}
              </label>
              <select
                value={secondKey}
                onChange={(e) => setSecondKey(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E] cursor-pointer"
              >
                {activeTeam.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-xl border border-[#EAE0C8] dark:border-slate-700 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-extrabold border-b border-[#EAE0C8] dark:border-slate-700">
                <tr>
                  <th className="py-2.5 px-3 text-left">{t('বিষয়', 'Metric')}</th>
                  <th className="py-2.5 px-3 text-center text-[#0F766E] dark:text-teal-300">
                    {firstAnalytics?.member.primaryName || '—'}
                  </th>
                  <th className="py-2.5 px-3 text-center text-[#9A5B00] dark:text-[#F2A007]">
                    {secondAnalytics?.member.primaryName || '—'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800 tabular-nums">
                {compareRows.map((row) => (
                  <tr key={row.label} className="hover:bg-[#FFF9EC]/40 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-bold text-slate-700 dark:text-slate-300">
                      {row.label}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-center font-extrabold ${
                        row.highlightA
                          ? 'text-[#047857] dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {row.valA}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-center font-extrabold ${
                        row.highlightB
                          ? 'text-[#047857] dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {row.valB}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
