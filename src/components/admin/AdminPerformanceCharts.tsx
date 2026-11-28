import React, { useState } from 'react';
import { useChartTheme } from '../../utils/chartTheme';

export const PERF_PALETTE = {
  teal: '#0F766E',
  tealDark: '#115E59',
  tealSoft: '#14B8A6',
  marigold: '#F2A007',
  marigoldDark: '#B46900',
  ivory: '#FFF9EC',
  border: '#EAE0C8',
  slate: '#334155',
  slateMuted: '#64748B',
  statusDelivered: '#047857',
  statusReturned: '#B45309',
  statusCancelled: '#BE123C',
} as const;

export function formatPerfTaka(val: number, isBn = false): string {
  const safe = Number.isFinite(val) ? Math.round(val) : 0;
  const formatted = Math.abs(safe).toLocaleString(isBn ? 'bn-BD' : 'en-BD');
  return `${safe < 0 ? '−' : ''}৳${formatted}`;
}

export function formatPerfNumber(val: number, isBn = false): string {
  const safe = Number.isFinite(val) ? Math.round(val) : 0;
  return safe.toLocaleString(isBn ? 'bn-BD' : 'en-BD');
}

function computeNiceMaxInt(v: number): number {
  if (v <= 0) return 4;
  if (v <= 4) return 4;
  if (v <= 10) return Math.ceil(v / 2) * 2;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const norm = v / mag;
  const step = norm <= 1.2 ? 1.2 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return Math.ceil(step * mag);
}

/* ============================================================================
 * C1. Staff Delivered Revenue & Order Volume (Grouped Bar Chart)
 * ========================================================================== */
export interface StaffVolumeRevenueDatum {
  key: string;
  name: string;
  shortName: string;
  confirmedOrders: number;
  deliveredOrders: number;
  deliveredRevenue: number;
}

interface PerfStaffVolumeRevenueChartProps {
  title: string;
  data: StaffVolumeRevenueDatum[];
  isBn: boolean;
  zeroStateNote: string;
}

export const PerfStaffVolumeRevenueChart: React.FC<PerfStaffVolumeRevenueChartProps> = ({
  title,
  data,
  isBn,
  zeroStateNote,
}) => {
  const rows = data.slice(0, 8);
  const maxOrders = Math.max(0, ...rows.map((r) => r.confirmedOrders));
  const maxRevenue = Math.max(0, ...rows.map((r) => r.deliveredRevenue));
  const hasAnyData = rows.some((r) => r.confirmedOrders > 0 || r.deliveredRevenue > 0);
  const niceOrdersMax = computeNiceMaxInt(maxOrders);
  const niceRevMax = maxRevenue > 0 ? computeNiceMaxInt(maxRevenue) : 1000;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4 min-w-0">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
          {title}
        </h3>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E]" />
            <span>{isBn ? 'নিশ্চিত অর্ডার' : 'Confirmed Orders'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#F2A007]" />
            <span>{isBn ? 'ডেলিভার্ড আয় (৳)' : 'Delivered Revenue (৳)'}</span>
          </span>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="py-10 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/50 border border-dashed border-[#E6DAC0] dark:border-slate-700 my-auto">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{zeroStateNote}</p>
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-between gap-4 min-w-0">
          <div className="space-y-3.5 min-w-0">
            {rows.map((row) => {
              const orderPct =
                maxOrders > 0 ? Math.max(row.confirmedOrders > 0 ? 4 : 0, (row.confirmedOrders / niceOrdersMax) * 100) : 0;
              const revPct =
                maxRevenue > 0 ? Math.max(row.deliveredRevenue > 0 ? 4 : 0, (row.deliveredRevenue / niceRevMax) * 100) : 0;

              return (
                <div key={row.key} className="space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate" title={row.name}>
                      {row.name}
                    </span>
                    <span className="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {formatPerfNumber(row.confirmedOrders, isBn)}{' '}
                      {isBn ? 'অর্ডার' : row.confirmedOrders === 1 ? 'order' : 'orders'}
                      {' · '}
                      <span
                        className={
                          row.deliveredRevenue > 0
                            ? 'text-[#047857] dark:text-emerald-400 font-bold'
                            : 'text-slate-600 dark:text-slate-400 font-semibold'
                        }
                      >
                        {formatPerfTaka(row.deliveredRevenue, isBn)}
                      </span>
                    </span>
                  </div>

                  {/* Bar 1: Confirmed Orders */}
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-16 sm:w-20 text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                      {isBn ? 'নিশ্চিত' : 'Confirmed'}
                    </span>
                    <div className="flex-1 h-2.5 rounded-full bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8]/80 dark:border-slate-700/70 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0F766E] dark:bg-teal-500 transition-all duration-300"
                        style={{ width: `${orderPct}%` }}
                      />
                    </div>
                    <span className="w-12 text-right text-[11px] font-bold tabular-nums text-slate-700 dark:text-slate-200 shrink-0">
                      {formatPerfNumber(row.confirmedOrders, isBn)}
                    </span>
                  </div>

                  {/* Bar 2: Delivered Revenue */}
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-16 sm:w-20 text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                      {isBn ? 'আয়' : 'Revenue'}
                    </span>
                    <div className="flex-1 h-2.5 rounded-full bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8]/80 dark:border-slate-700/70 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#F2A007] transition-all duration-300"
                        style={{ width: `${revPct}%` }}
                      />
                    </div>
                    <span className="w-12 text-right text-[11px] font-bold tabular-nums text-slate-700 dark:text-slate-200 shrink-0">
                      {formatPerfTaka(row.deliveredRevenue, isBn)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Axis Scale Footer */}
          <div className="pt-2.5 border-t border-[#EAE0C8]/80 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-[10px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
              <span>{isBn ? 'অর্ডার স্কেল: ০' : 'Orders axis: 0'}</span>
              <span>{formatPerfNumber(Math.round(niceOrdersMax / 2), isBn)}</span>
              <span>{formatPerfNumber(niceOrdersMax, isBn)}</span>
            </div>

            {!hasAnyData && (
              <div className="px-3 py-2 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                {zeroStateNote}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * C2. Team Order Outcomes Distribution (Donut Chart)
 * ========================================================================== */
export interface OutcomeDonutSlice {
  key: string;
  label: string;
  value: number;
  color: string;
}

interface PerfOrderOutcomesDonutProps {
  title: string;
  centerLabel: string;
  slices: OutcomeDonutSlice[];
  totalConfirmed: number;
  isBn: boolean;
  zeroStateNote: string;
}

export const PerfOrderOutcomesDonut: React.FC<PerfOrderOutcomesDonutProps> = ({
  title,
  centerLabel,
  slices,
  totalConfirmed,
  isBn,
  zeroStateNote,
}) => {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const ct = useChartTheme();
  const sumSlices = slices.reduce((acc, s) => acc + Math.max(0, s.value), 0);
  const hasData = sumSlices > 0;

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let runningOffset = 0;

  const hoveredSlice = hoveredKey ? slices.find((s) => s.key === hoveredKey) : null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 h-full">
      <div className="flex items-center justify-between gap-2 mb-4 min-w-0">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
          {title}
        </h3>
        <span className="text-[11px] font-bold tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
          {isBn ? `মোট: ${formatPerfNumber(totalConfirmed, true)}` : `Total: ${formatPerfNumber(totalConfirmed, false)}`}
        </span>
      </div>

      <div className="flex-1 flex flex-col sm:flex-row items-center justify-center gap-5 min-w-0">
        {/* SVG Donut */}
        <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
          <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90" aria-label={title}>
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="16"
              className="text-[#FFF9EC] dark:text-slate-800"
            />
            {!hasData && (
              <circle
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke="#EAE0C8"
                strokeWidth="16"
                strokeDasharray="6 6"
                className="dark:stroke-slate-700"
              />
            )}
            {hasData &&
              slices
                .filter((s) => s.value > 0)
                .map((slice) => {
                  const fraction = slice.value / sumSlices;
                  const segLength = Math.max(2, fraction * circumference);
                  const dashArray = `${segLength} ${circumference - segLength}`;
                  const dashOffset = -runningOffset;
                  runningOffset += segLength;
                  const isActive = hoveredKey === slice.key;
                  return (
                    <circle
                      key={slice.key}
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke={ct.series(slice.color)}
                      strokeWidth={isActive ? 19 : 16}
                      strokeDasharray={dashArray}
                      strokeDashoffset={dashOffset}
                      className="transition-all duration-200 cursor-pointer"
                      onMouseEnter={() => setHoveredKey(slice.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                    />
                  );
                })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
            <span className="text-xl font-black tabular-nums text-slate-900 dark:text-white leading-none">
              {formatPerfNumber(hoveredSlice ? hoveredSlice.value : totalConfirmed, isBn)}
            </span>
            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 mt-1 leading-tight">
              {hoveredSlice ? hoveredSlice.label : centerLabel}
            </span>
          </div>
        </div>

        {/* Legend */}
        <div className="w-full flex-1 space-y-2 min-w-0">
          {slices.map((slice) => {
            const pct = hasData ? ((slice.value / sumSlices) * 100).toFixed(1) : null;
            return (
              <div
                key={slice.key}
                onMouseEnter={() => setHoveredKey(slice.key)}
                onMouseLeave={() => setHoveredKey(null)}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#FFF9EC]/70 dark:bg-slate-800/50 border border-[#EAE0C8]/70 dark:border-slate-700/60 text-xs transition-colors hover:border-[#0F766E]/40"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: ct.series(slice.color) }}
                  />
                  <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                    {slice.label}
                  </span>
                </div>
                <div className="flex items-center gap-2 tabular-nums shrink-0">
                  <span className="font-extrabold text-slate-900 dark:text-white">
                    {formatPerfNumber(slice.value, isBn)}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 w-10 text-right">
                    {pct !== null ? `${pct}%` : '—'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {!hasData && (
        <div className="mt-4 px-3 py-2 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300">
          {zeroStateNote}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * C3. Orders Handled Per Day (Vertical Bar Trend Chart)
 * ========================================================================== */
export interface DailyOrdersPoint {
  dateKey: string;
  label: string;
  fullLabel: string;
  confirmed: number;
  delivered: number;
}

interface PerfOrdersPerDayChartProps {
  title: string;
  data: DailyOrdersPoint[];
  isBn: boolean;
  zeroStateNote: string;
}

export const PerfOrdersPerDayChart: React.FC<PerfOrdersPerDayChartProps> = ({
  title,
  data,
  isBn,
  zeroStateNote,
}) => {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const maxVal = Math.max(0, ...data.map((d) => d.confirmed));
  const hasData = maxVal > 0;
  const niceMax = computeNiceMaxInt(maxVal);
  const yTicks = [niceMax, Math.round(niceMax / 2), 0];
  const activePoint = activeIdx !== null ? data[activeIdx] : null;
  const displayBars = data.length > 14 ? data.slice(-14) : data;
  const totalInRange = displayBars.reduce((acc, p) => acc + p.confirmed, 0);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-w-0">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
          {title}
        </h3>
        <span className="text-[11px] font-bold tabular-nums text-[#0F766E] dark:text-teal-400 shrink-0">
          {formatPerfNumber(totalInRange, isBn)} {isBn ? 'টি নিশ্চিত অর্ডার' : totalInRange === 1 ? 'confirmed' : 'confirmed'}
        </span>
      </div>

      {/* Hover / summary readout */}
      <div className="min-h-[20px] mb-3 text-xs tabular-nums">
        {activePoint ? (
          <span className="font-bold text-slate-800 dark:text-slate-100">
            {activePoint.fullLabel}:{' '}
            <span className="text-[#0F766E] dark:text-teal-400">
              {formatPerfNumber(activePoint.confirmed, isBn)} {isBn ? 'নিশ্চিত' : 'confirmed'}
            </span>
            {' · '}
            <span className={activePoint.delivered > 0 ? 'text-[#047857] dark:text-emerald-400' : 'text-slate-500'}>
              {formatPerfNumber(activePoint.delivered, isBn)} {isBn ? 'ডেলিভার্ড' : 'delivered'}
            </span>
          </span>
        ) : !hasData ? (
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {zeroStateNote}
          </span>
        ) : null}
      </div>

      {/* Chart Area */}
      <div className="flex items-stretch gap-2.5 flex-1 min-h-[156px] min-w-0">
        {/* Y-Axis ticks */}
        <div className="flex flex-col justify-between text-[10px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums pb-6 pr-1 text-right w-7 shrink-0">
          {yTicks.map((t, i) => (
            <span key={i}>{formatPerfNumber(t, isBn)}</span>
          ))}
        </div>

        {/* Bars */}
        <div className="flex-1 flex flex-col justify-between min-w-0">
          <div className="relative flex-1 flex items-end gap-1.5 sm:gap-2 border-b border-l border-[#EAE0C8] dark:border-slate-700 px-1.5 pt-4">
            {/* Horizontal grid lines */}
            <div className="pointer-events-none absolute inset-x-0 top-4 border-t border-dashed border-[#EAE0C8]/70 dark:border-slate-800" />
            <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#EAE0C8]/70 dark:border-slate-800" />

            {displayBars.map((point, idx) => {
              const barPct = hasData && point.confirmed > 0 ? Math.max(8, (point.confirmed / niceMax) * 100) : 0;
              const isSelected = activeIdx === idx;
              return (
                <button
                  key={point.dateKey}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onMouseLeave={() => setActiveIdx(null)}
                  onFocus={() => setActiveIdx(idx)}
                  onBlur={() => setActiveIdx(null)}
                  className="flex-1 h-full flex flex-col items-center justify-end group focus:outline-hidden min-w-0"
                  aria-label={`${point.fullLabel}: ${point.confirmed}`}
                >
                  <span
                    className={`text-[10px] font-bold tabular-nums mb-1 leading-none ${
                      point.confirmed > 0
                        ? 'text-slate-700 dark:text-slate-200'
                        : 'text-slate-300 dark:text-slate-600'
                    }`}
                  >
                    {formatPerfNumber(point.confirmed, isBn)}
                  </span>
                  <div className="w-full max-w-[28px] flex-1 flex items-end justify-center">
                    <div
                      className={`w-full rounded-t-md transition-all duration-200 ${
                        point.confirmed > 0
                          ? isSelected
                            ? 'bg-[#115E59] dark:bg-teal-400'
                            : 'bg-[#0F766E] dark:bg-teal-500 group-hover:bg-[#115E59] dark:group-hover:bg-teal-400'
                          : 'bg-[#EAE0C8]/70 dark:bg-slate-800 h-[3px]'
                      }`}
                      style={point.confirmed > 0 ? { height: `${barPct}%` } : undefined}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* X-Axis labels */}
          <div className="flex items-center gap-1.5 sm:gap-2 px-1.5 pt-1.5">
            {displayBars.map((point, idx) => {
              const showLabel =
                displayBars.length <= 7 ||
                idx === 0 ||
                idx === displayBars.length - 1 ||
                idx % Math.ceil(displayBars.length / 5) === 0;
              return (
                <div
                  key={point.dateKey}
                  className="flex-1 text-center text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate min-w-0"
                >
                  {showLabel ? point.label : ''}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * C4. Audit Actions Per Staff Member (Horizontal Bar Chart)
 * ========================================================================== */
export interface StaffAuditActionDatum {
  key: string;
  name: string;
  actions: number;
}

interface PerfAuditActionsChartProps {
  title: string;
  data: StaffAuditActionDatum[];
  isBn: boolean;
  zeroStateNote: string;
}

export const PerfAuditActionsChart: React.FC<PerfAuditActionsChartProps> = ({
  title,
  data,
  isBn,
  zeroStateNote,
}) => {
  const rows = [...data].sort((a, b) => b.actions - a.actions).slice(0, 8);
  const maxActions = Math.max(0, ...rows.map((r) => r.actions));
  const totalActions = rows.reduce((sum, r) => sum + r.actions, 0);
  const niceMax = computeNiceMaxInt(maxActions);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4 min-w-0">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
          {title}
        </h3>
        <span className="text-[11px] font-bold tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
          {isBn
            ? `মোট: ${formatPerfNumber(totalActions, true)} অ্যাকশন`
            : `Total: ${formatPerfNumber(totalActions, false)} actions`}
        </span>
      </div>

      {rows.length === 0 || maxActions === 0 ? (
        <div className="py-10 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/50 border border-dashed border-[#E6DAC0] dark:border-slate-700 my-auto">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{zeroStateNote}</p>
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-between gap-4 min-w-0">
          <div className="space-y-3 min-w-0">
            {rows.map((row, idx) => {
              const pct = row.actions > 0 ? Math.max(4, (row.actions / niceMax) * 100) : 0;
              const isLeader = idx === 0 && row.actions > 0 && rows.length > 1;
              return (
                <div key={row.key} className="space-y-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isLeader && <span className="w-2 h-2 rounded-full bg-[#F2A007] shrink-0" />}
                      <span className="font-bold text-slate-800 dark:text-slate-100 truncate" title={row.name}>
                        {row.name}
                      </span>
                    </div>
                    <span className="font-extrabold tabular-nums text-[#0F766E] dark:text-teal-400 shrink-0">
                      {formatPerfNumber(row.actions, isBn)}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8]/80 dark:border-slate-700/70 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0F766E] dark:bg-teal-500 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-2.5 border-t border-[#EAE0C8]/80 dark:border-slate-800 flex items-center justify-between text-[10px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
            <span>{formatPerfNumber(0, isBn)}</span>
            <span>{formatPerfNumber(Math.round(niceMax / 2), isBn)}</span>
            <span>{formatPerfNumber(niceMax, isBn)}</span>
          </div>
        </div>
      )}
    </div>
  );
};
