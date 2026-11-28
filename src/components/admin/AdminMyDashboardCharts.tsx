import React, { useState } from 'react';
import { useChartTheme } from '../../utils/chartTheme';

export const MY_DASH_PALETTE = {
  teal: '#0F766E',
  tealDark: '#115E59',
  tealSoft: '#14B8A6',
  marigold: '#F2A007',
  ivory: '#FFF9EC',
  border: '#EAE0C8',
  slate: '#334155',
  slateMuted: '#64748B',
  delivered: '#047857',
  processing: '#0F766E',
  returned: '#B45309',
  cancelled: '#BE123C',
} as const;

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatMyNumber(val: number, isBn: boolean): string {
  const safe = Number.isFinite(val) ? Math.round(val) : 0;
  const formatted = Math.abs(safe).toLocaleString('en-BD');
  const signed = `${safe < 0 ? '−' : ''}${formatted}`;
  return isBn ? toBnDigits(signed) : signed;
}

export function formatMyTaka(val: number, isBn: boolean): string {
  const safe = Number.isFinite(val) ? Math.round(val) : 0;
  const formatted = Math.abs(safe).toLocaleString('en-BD');
  const signed = `${safe < 0 ? '−' : ''}৳${formatted}`;
  return isBn ? toBnDigits(signed) : signed;
}

export function formatCompactMyTaka(val: number, isBn: boolean): string {
  const abs = Math.abs(Number.isFinite(val) ? val : 0);
  const sign = val < 0 ? '−' : '';
  let out = '';
  if (abs >= 10_000_000) out = `${sign}৳${(abs / 10_000_000).toFixed(1)}Cr`;
  else if (abs >= 100_000) out = `${sign}৳${(abs / 100_000).toFixed(1)}L`;
  else if (abs >= 1_000) out = `${sign}৳${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  else out = `${sign}৳${Math.round(abs)}`;
  return isBn ? toBnDigits(out) : out;
}

function computeNiceMaxMoney(v: number): number {
  if (v <= 0) return 1000;
  if (v <= 500) return Math.ceil(v / 100) * 100 || 500;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const norm = v / mag;
  const step = norm <= 1.2 ? 1.2 : norm <= 2 ? 2 : norm <= 4 ? 4 : norm <= 6 ? 6 : 10;
  return Math.ceil(step * mag);
}

/* ============================================================================
 * C2. Personal Order Outcome Distribution Donut (MY outcomes only)
 * ========================================================================== */
export interface MyOutcomeSlice {
  id: 'delivered' | 'processing' | 'returned' | 'cancelled' | 'confirmed';
  label: string;
  value: number;
  color: string;
}

interface MyOutcomeDonutChartProps {
  title: string;
  rangeLabel: string;
  centerLabel: string;
  slices: MyOutcomeSlice[];
  totalHandled: number;
  isBn: boolean;
  emptyHeadline: string;
  emptyNextStep: string;
  onSelectSlice?: (id: MyOutcomeSlice['id']) => void;
  onJumpToUnassigned?: () => void;
  hasUnassignedOrders?: boolean;
}

export const MyOutcomeDonutChart: React.FC<MyOutcomeDonutChartProps> = ({
  title,
  rangeLabel,
  centerLabel,
  slices,
  totalHandled,
  isBn,
  emptyHeadline,
  emptyNextStep,
  onSelectSlice,
  onJumpToUnassigned,
  hasUnassignedOrders,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const ct = useChartTheme();
  const sumSlices = slices.reduce((acc, s) => acc + Math.max(0, s.value), 0);
  const hasData = sumSlices > 0;

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let runningOffset = 0;

  const hoveredSlice = hoveredId ? slices.find((s) => s.id === hoveredId) : null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4 min-w-0">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
          {title}
        </h3>
        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
          {rangeLabel}
        </span>
      </div>

      <div className="flex-1 flex flex-col sm:flex-row items-center justify-center gap-5 min-w-0">
        {/* Donut SVG */}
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
                  const isActive = hoveredId === slice.id;

                  return (
                    <circle
                      key={slice.id}
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke={ct.series(slice.color)}
                      strokeWidth={isActive ? 19 : 16}
                      strokeDasharray={dashArray}
                      strokeDashoffset={dashOffset}
                      className="transition-all duration-200 cursor-pointer"
                      onMouseEnter={() => setHoveredId(slice.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onClick={() => onSelectSlice?.(slice.id)}
                    />
                  );
                })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
            <span className="text-xl font-black tabular-nums text-slate-900 dark:text-white leading-none">
              {formatMyNumber(hoveredSlice ? hoveredSlice.value : totalHandled, isBn)}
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
            const clickable = slice.id === 'delivered' || slice.id === 'cancelled' || slice.id === 'returned';
            return (
              <button
                key={slice.id}
                type="button"
                onClick={() => clickable && onSelectSlice?.(slice.id)}
                onMouseEnter={() => setHoveredId(slice.id)}
                onMouseLeave={() => setHoveredId(null)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#FFF9EC]/75 dark:bg-slate-800/50 border border-[#EAE0C8]/80 dark:border-slate-700/60 text-xs transition-colors ${
                  clickable ? 'hover:border-[#0F766E]/40 cursor-pointer' : 'cursor-default'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: slice.value > 0 ? ct.series(slice.color) : ct.mutedFill }}
                  />
                  <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                    {slice.label}
                  </span>
                </div>
                <div className="flex items-center gap-2 tabular-nums shrink-0">
                  <span className="font-extrabold text-slate-900 dark:text-white">
                    {formatMyNumber(slice.value, isBn)}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 w-11 text-right">
                    {pct !== null ? `${isBn ? toBnDigits(pct) : pct}%` : '—'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {!hasData && (
        <div className="mt-4 px-3 py-2.5 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-bold text-slate-800 dark:text-slate-100">{emptyHeadline}</span>
            <span className="text-slate-600 dark:text-slate-300"> — {emptyNextStep}</span>
          </div>
          {hasUnassignedOrders && onJumpToUnassigned && (
            <button
              type="button"
              onClick={onJumpToUnassigned}
              className="text-[11px] font-bold text-[#0F766E] dark:text-teal-400 hover:underline whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
            >
              {isBn ? 'অনির্ধারিত কিউ দেখুন ↓' : 'View unassigned queue ↓'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * C3. Order Value by Stage Bar Chart (MY orders only, explicit ৳ Y-axis,
 *     visible ৳0 labels, Gross + Net chips)
 * ========================================================================== */
export interface MyStageBarDatum {
  key: string;
  label: string;
  value: number;
  count: number;
  color: string;
}

interface MyStageValueBarChartProps {
  title: string;
  rangeLabel: string;
  data: MyStageBarDatum[];
  grossTotal: number;
  netTotal: number;
  isBn: boolean;
  emptyNextStep: string;
}

export const MyStageValueBarChart: React.FC<MyStageValueBarChartProps> = ({
  title,
  rangeLabel,
  data,
  grossTotal,
  netTotal,
  isBn,
  emptyNextStep,
}) => {
  const ct = useChartTheme();
  const maxVal = Math.max(0, ...data.map((d) => d.value));
  const hasAny = maxVal > 0;
  const niceMax = computeNiceMaxMoney(maxVal);
  const yTicks = [niceMax, Math.round(niceMax * 0.5), 0];

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 h-full">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-4 min-w-0">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
          {title}
        </h3>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-bold tabular-nums shrink-0">
          <span className="text-slate-600 dark:text-slate-300">
            {isBn ? 'মোট:' : 'Gross:'} {formatMyTaka(grossTotal, isBn)}
          </span>
          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
          <span className="text-[#0F766E] dark:text-teal-400">
            {isBn ? 'নিট:' : 'Net:'} {formatMyTaka(netTotal, isBn)}
          </span>
          <span className="text-slate-300 dark:text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
          <span className="text-slate-400 dark:text-slate-500 font-semibold hidden sm:inline">
            {rangeLabel}
          </span>
        </div>
      </div>

      {/* Vertical Bar Chart with explicit ৳ Y-Axis */}
      <div className="flex items-stretch gap-2 flex-1 min-h-[178px] min-w-0">
        {/* Y-Axis */}
        <div className="flex flex-col justify-between text-[10px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums pb-7 pr-1 text-right w-11 sm:w-12 shrink-0">
          {yTicks.map((tick, idx) => (
            <span key={idx}>{formatCompactMyTaka(tick, isBn)}</span>
          ))}
        </div>

        {/* Bars + Grid */}
        <div className="flex-1 flex flex-col justify-between min-w-0">
          <div className="relative flex-1 flex items-end justify-around gap-1.5 sm:gap-2.5 border-b border-l border-[#EAE0C8] dark:border-slate-700 px-1.5 sm:px-2.5 pt-5">
            <div className="pointer-events-none absolute inset-x-0 top-5 border-t border-dashed border-[#EAE0C8]/75 dark:border-slate-800" />
            <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#EAE0C8]/75 dark:border-slate-800" />

            {data.map((bar) => {
              const barPct = hasAny && bar.value > 0 ? Math.max(8, (bar.value / niceMax) * 100) : 0;
              return (
                <div
                  key={bar.key}
                  className="flex-1 h-full flex flex-col items-center justify-end min-w-0"
                  title={`${bar.label}: ${formatMyTaka(bar.value, isBn)} (${formatMyNumber(bar.count, isBn)})`}
                >
                  <span
                    className={`text-[10px] font-bold tabular-nums mb-1 leading-none text-center truncate max-w-full ${
                      bar.value > 0
                        ? 'text-slate-800 dark:text-slate-100'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {bar.value > 0 ? formatCompactMyTaka(bar.value, isBn) : formatMyTaka(0, isBn)}
                  </span>
                  <div className="w-full max-w-[36px] flex-1 flex items-end justify-center">
                    {bar.value > 0 ? (
                      <div
                        className="w-full rounded-t-md transition-all duration-300"
                        style={{ height: `${barPct}%`, backgroundColor: ct.series(bar.color) }}
                      />
                    ) : (
                      <div className="w-full h-[3px] rounded-t-xs bg-[#EAE0C8] dark:bg-slate-700" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* X-Axis Stage Labels */}
          <div className="flex items-start justify-around gap-1.5 sm:gap-2.5 px-1.5 sm:px-2.5 pt-2">
            {data.map((bar) => (
              <div
                key={bar.key}
                className="flex-1 text-center text-[10px] font-bold text-slate-600 dark:text-slate-300 leading-tight break-words min-w-0"
              >
                {bar.label}
              </div>
            ))}
          </div>
        </div>
      </div>

      {!hasAny && (
        <div className="mt-3 px-3 py-2 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300">
          {emptyNextStep}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * C4. Personal Daily Trend Chart (MY confirmed/delivered orders & delivery revenue)
 * ========================================================================== */
export interface MyDailyTrendPoint {
  dateKey: string;
  label: string;
  fullLabel: string;
  confirmedCount: number;
  deliveredCount: number;
  deliveryRevenue: number;
}

interface MyPersonalTrendChartProps {
  title: string;
  rangeLabel: string;
  data: MyDailyTrendPoint[];
  isBn: boolean;
  emptyHeadline: string;
  emptyNextStep: string;
}

export const MyPersonalTrendChart: React.FC<MyPersonalTrendChartProps> = ({
  title,
  rangeLabel,
  data,
  isBn,
  emptyHeadline,
  emptyNextStep,
}) => {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const displayBars = data.length > 14 ? data.slice(-14) : data;
  const maxRev = Math.max(0, ...displayBars.map((d) => d.deliveryRevenue));
  const maxCount = Math.max(0, ...displayBars.map((d) => d.confirmedCount));
  const hasAnyRevenue = maxRev > 0;
  const hasAnyOrders = maxCount > 0;
  const hasAny = hasAnyRevenue || hasAnyOrders;

  const niceMaxRev = computeNiceMaxMoney(maxRev);
  const yTicks = [niceMaxRev, Math.round(niceMaxRev * 0.5), 0];
  const activePoint = activeIdx !== null ? displayBars[activeIdx] : null;

  const totalRangeRevenue = displayBars.reduce((sum, p) => sum + p.deliveryRevenue, 0);
  const totalRangeConfirmed = displayBars.reduce((sum, p) => sum + p.confirmedCount, 0);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-w-0">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
          {title}
        </h3>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E]" />
            <span>{isBn ? 'ডেলিভারি আয় (৳)' : 'Delivered Revenue (৳)'}</span>
          </span>
          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
          <span className="text-slate-500 dark:text-slate-400">{rangeLabel}</span>
        </div>
      </div>

      {/* Interactive readout */}
      <div className="min-h-[20px] mb-3 text-xs tabular-nums">
        {activePoint ? (
          <span className="font-bold text-slate-800 dark:text-slate-100">
            {activePoint.fullLabel}:{' '}
            <span className="text-[#0F766E] dark:text-teal-400">
              {formatMyTaka(activePoint.deliveryRevenue, isBn)}
            </span>
            <span className="text-slate-300 dark:text-slate-600 mx-1.5">·</span>
            <span>
              {formatMyNumber(activePoint.confirmedCount, isBn)} {isBn ? 'নিশ্চিত' : 'confirmed'}
            </span>
            <span className="text-slate-300 dark:text-slate-600 mx-1.5">·</span>
            <span className={activePoint.deliveredCount > 0 ? 'text-[#047857] dark:text-emerald-400' : 'text-slate-500'}>
              {formatMyNumber(activePoint.deliveredCount, isBn)} {isBn ? 'ডেলিভারি' : 'delivered'}
            </span>
          </span>
        ) : hasAny ? (
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            {isBn
              ? `এই সময়কালে ${formatMyNumber(totalRangeConfirmed, true)} টি নিশ্চিত অর্ডার · ডেলিভারি আয় ${formatMyTaka(totalRangeRevenue, true)}`
              : `${formatMyNumber(totalRangeConfirmed, false)} confirmed orders · ${formatMyTaka(totalRangeRevenue, false)} delivered revenue`}
          </span>
        ) : (
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <strong className="text-slate-700 dark:text-slate-200">{emptyHeadline}</strong> — {emptyNextStep}
          </span>
        )}
      </div>

      {/* Chart Area with ৳ Y-axis */}
      <div className="flex items-stretch gap-2 min-h-[148px] min-w-0">
        <div className="flex flex-col justify-between text-[10px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums pb-6 pr-1 text-right w-11 sm:w-12 shrink-0">
          {yTicks.map((t, i) => (
            <span key={i}>{formatCompactMyTaka(t, isBn)}</span>
          ))}
        </div>

        <div className="flex-1 flex flex-col justify-between min-w-0">
          <div className="relative flex-1 flex items-end gap-1.5 sm:gap-2 border-b border-l border-[#EAE0C8] dark:border-slate-700 px-1.5 pt-4">
            <div className="pointer-events-none absolute inset-x-0 top-4 border-t border-dashed border-[#EAE0C8]/75 dark:border-slate-800" />
            <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#EAE0C8]/75 dark:border-slate-800" />

            {displayBars.map((point, idx) => {
              const barPct =
                hasAnyRevenue && point.deliveryRevenue > 0
                  ? Math.max(8, (point.deliveryRevenue / niceMaxRev) * 100)
                  : point.confirmedCount > 0 && !hasAnyRevenue
                  ? Math.max(12, (point.confirmedCount / Math.max(1, maxCount)) * 45)
                  : 0;
              const isSelected = activeIdx === idx;

              return (
                <button
                  key={point.dateKey}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onMouseLeave={() => setActiveIdx(null)}
                  onFocus={() => setActiveIdx(idx)}
                  onBlur={() => setActiveIdx(null)}
                  className="flex-1 h-full flex flex-col items-center justify-end group focus:outline-hidden min-w-0 cursor-pointer"
                  aria-label={`${point.fullLabel}: ${formatMyTaka(point.deliveryRevenue, isBn)}`}
                >
                  <span
                    className={`text-[10px] font-bold tabular-nums mb-1 leading-none truncate max-w-full ${
                      point.deliveryRevenue > 0 || point.confirmedCount > 0
                        ? 'text-slate-700 dark:text-slate-200'
                        : 'text-slate-300 dark:text-slate-600'
                    }`}
                  >
                    {point.deliveryRevenue > 0
                      ? formatCompactMyTaka(point.deliveryRevenue, isBn)
                      : point.confirmedCount > 0
                      ? `${formatMyNumber(point.confirmedCount, isBn)}`
                      : formatMyTaka(0, isBn)}
                  </span>
                  <div className="w-full max-w-[28px] flex-1 flex items-end justify-center">
                    {barPct > 0 ? (
                      <div
                        className={`w-full rounded-t-md transition-all duration-200 ${
                          point.deliveryRevenue > 0
                            ? isSelected
                              ? 'bg-[#115E59] dark:bg-teal-400'
                              : 'bg-[#0F766E] dark:bg-teal-500 group-hover:bg-[#115E59] dark:group-hover:bg-teal-400'
                            : 'bg-[#14B8A6]/70'
                        }`}
                        style={{ height: `${barPct}%` }}
                      />
                    ) : (
                      <div className="w-full h-[3px] rounded-t-xs bg-[#EAE0C8]/80 dark:bg-slate-800" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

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
