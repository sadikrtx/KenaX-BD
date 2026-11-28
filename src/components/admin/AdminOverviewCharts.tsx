import React, { useState } from 'react';
import {
  formatCompactDashboardTaka,
  formatDashboardNumber,
  formatDashboardTaka,
  toBanglaDigits,
} from '../../utils/dashboardOverviewHelpers';
import { useChartTheme } from '../../utils/chartTheme';

export interface OverviewBarDatum {
  id: string;
  label: string;
  value: number;
  color: string;
  sublabel?: string;
}

export interface OverviewDonutDatum {
  label: string;
  value: number;
  color: string;
}

export interface OverviewTrendDatum {
  label: string;
  fullLabel: string;
  revenue: number;
  orders: number;
}

export const OVERVIEW_PALETTE = {
  teal: '#0F766E',
  tealDark: '#115E59',
  tealMid: '#14B8A6',
  tealSoft: '#2DD4BF',
  marigold: '#F2A007',
  marigoldDark: '#B46900',
  slate: '#334155',
  slateMuted: '#64748B',
  ivory: '#FFF9EC',
} as const;

export const OVERVIEW_DONUT_COLORS = [
  '#0F766E', // Deep Teal
  '#F2A007', // Marigold
  '#14B8A6', // Soft Teal
  '#334155', // Dark Slate
  '#B46900', // Deep Marigold
  '#64748B', // Muted Slate
] as const;

/* ============================================================================
 * 1. Financial Comparison Bar Chart (with explicit Bangla ৳ ticks & empty state)
 * ========================================================================== */
interface OverviewFinancialBarChartProps {
  title: string;
  data: OverviewBarDatum[];
  emptyText: string;
  isBn?: boolean;
  className?: string;
}

export const OverviewFinancialBarChart: React.FC<OverviewFinancialBarChartProps> = ({
  title,
  data,
  emptyText,
  isBn = true,
  className = '',
}) => {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const ct = useChartTheme();
  const hasAnyNonZero = data.some((d) => Math.abs(d.value) > 0);
  const maxAbs = Math.max(1, ...data.map((d) => Math.abs(d.value)));

  // Nice rounded upper bound for Y-axis ticks
  const computeNiceMax = (v: number): number => {
    if (v <= 100) return Math.ceil(v / 20) * 20 || 100;
    const magnitude = Math.pow(10, Math.floor(Math.log10(v)));
    const normalized = v / magnitude;
    const step =
      normalized <= 1.2 ? 1.2 : normalized <= 2 ? 2 : normalized <= 4 ? 4 : normalized <= 6 ? 6 : 10;
    return Math.ceil(step * magnitude);
  };

  const niceMax = computeNiceMax(maxAbs);
  const yTicks = [niceMax, Math.round(niceMax * 0.66), Math.round(niceMax * 0.33), 0];
  const activeItem = activeIdx !== null ? data[activeIdx] : null;

  return (
    <div
      className={`bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 mb-4 min-w-0">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{title}</h3>
        {activeItem && (
          <span className="text-xs font-bold text-[#0F766E] dark:text-teal-400 tabular-nums shrink-0">
            {activeItem.label}: {formatDashboardTaka(activeItem.value, isBn)}
          </span>
        )}
      </div>

      {!hasAnyNonZero ? (
        <div className="py-10 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/50 border border-dashed border-[#E6DAC0] dark:border-slate-700">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">{emptyText}</p>
        </div>
      ) : (
        <div className="w-full min-w-0">
          <div className="flex items-stretch gap-2 sm:gap-3">
            {/* Y-axis ৳ ticks */}
            <div className="flex flex-col justify-between h-44 text-[10px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums text-right pr-1 shrink-0 select-none">
              {yTicks.map((tick, idx) => (
                <span key={idx} className="leading-none">
                  {formatCompactDashboardTaka(tick, isBn)}
                </span>
              ))}
            </div>

            {/* Plot area */}
            <div className="flex-1 min-w-0 relative">
              {/* Gridlines */}
              <div className="absolute inset-x-0 top-0 h-44 pointer-events-none flex flex-col justify-between">
                {yTicks.map((_, idx) => (
                  <div
                    key={idx}
                    className={`w-full border-t ${
                      idx === yTicks.length - 1
                        ? 'border-[#DFD3B8] dark:border-slate-700'
                        : 'border-dashed border-[#EFE7D5] dark:border-slate-800'
                    }`}
                  />
                ))}
              </div>

              {/* Bars */}
              <div className="relative z-10 h-44 flex items-end justify-between gap-1.5 sm:gap-2.5 px-1">
                {data.map((item, idx) => {
                  const absVal = Math.abs(item.value);
                  const heightPct =
                    absVal > 0 ? Math.max(8, Math.round((absVal / niceMax) * 100)) : 0;
                  const isHovered = activeIdx === idx;
                  const isNegative = item.value < 0;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onMouseLeave={() => setActiveIdx(null)}
                      onFocus={() => setActiveIdx(idx)}
                      onBlur={() => setActiveIdx(null)}
                      onClick={() => setActiveIdx(activeIdx === idx ? null : idx)}
                      className="flex-1 min-w-0 h-full flex flex-col items-center justify-end group cursor-pointer focus:outline-none"
                      aria-label={`${item.label}: ${formatDashboardTaka(item.value, isBn)}`}
                    >
                      <span
                        className={`text-[10px] font-bold tabular-nums mb-1 transition-opacity truncate max-w-full ${
                          isHovered || absVal > 0
                            ? 'text-slate-800 dark:text-slate-200 opacity-100'
                            : 'text-slate-400 opacity-70'
                        }`}
                      >
                        {absVal > 0
                          ? formatCompactDashboardTaka(item.value, isBn)
                          : isBn
                          ? '৳০'
                          : '৳0'}
                      </span>
                      <div className="w-full max-w-[38px] flex-1 flex items-end justify-center">
                        <div
                          className={`w-full rounded-t-lg transition-all duration-200 ${
                            isNegative ? 'ring-1 ring-[#F2A007]' : ''
                          }`}
                          style={{
                            height: absVal > 0 ? `${heightPct}%` : '3px',
                            backgroundColor: absVal > 0 ? ct.series(item.color) : ct.zeroBarFill,
                            opacity: activeIdx !== null && !isHovered ? 0.55 : 1,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* X-axis labels */}
              <div className="flex items-start justify-between gap-1.5 sm:gap-2.5 px-1 pt-2">
                {data.map((item, idx) => (
                  <div key={item.id} className="flex-1 min-w-0 text-center">
                    <span
                      className={`block text-[10px] sm:text-[11px] leading-tight font-semibold truncate ${
                        activeIdx === idx
                          ? 'text-[#0F766E] dark:text-teal-400'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                      title={item.label}
                    >
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 2. Clean Donut Chart (Bangla digits, strict Deep Teal / Marigold / Slate palette)
 * ========================================================================== */
interface OverviewDonutChartProps {
  title: string;
  centerLabel: string;
  data: OverviewDonutDatum[];
  emptyText: string;
  isBn?: boolean;
  onSelectSlice?: (item: OverviewDonutDatum) => void;
  className?: string;
}

export const OverviewDonutChart: React.FC<OverviewDonutChartProps> = ({
  title,
  centerLabel,
  data,
  emptyText,
  isBn = true,
  onSelectSlice,
  className = '',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const ct = useChartTheme();
  const nonZero = data.filter((d) => d.value > 0);
  const total = nonZero.reduce((sum, d) => sum + d.value, 0);

  const radius = 50;
  const strokeWidth = 17;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;
  const segments = nonZero.map((item) => {
    const pct = total > 0 ? item.value / total : 0;
    const dashLen = pct * circumference;
    const seg = {
      ...item,
      pct: Math.round(pct * 100),
      dashArray: `${Math.max(0, dashLen - 1.5)} ${circumference}`,
      dashOffset: -cumulativeOffset,
    };
    cumulativeOffset += dashLen;
    return seg;
  });

  const activeSeg = hoveredIdx !== null ? segments[hoveredIdx] : null;

  return (
    <div
      className={`bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 mb-3 min-w-0">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{title}</h3>
        {total > 0 && (
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            {formatDashboardNumber(total, isBn)}
          </span>
        )}
      </div>

      {total === 0 ? (
        <div className="py-10 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/50 border border-dashed border-[#E6DAC0] dark:border-slate-700">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">{emptyText}</p>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-4 min-w-0">
          <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 132 132" className="w-full h-full -rotate-90" role="img" aria-label={title}>
              <circle
                cx="66"
                cy="66"
                r={radius}
                fill="none"
                stroke="#F3EBD8"
                className="dark:stroke-slate-800"
                strokeWidth={strokeWidth}
              />
              {segments.map((seg, idx) => {
                const isHovered = hoveredIdx === idx;
                return (
                  <circle
                    key={`${seg.label}-${idx}`}
                    cx="66"
                    cy="66"
                    r={radius}
                    fill="none"
                    stroke={ct.series(seg.color)}
                    strokeWidth={isHovered ? strokeWidth + 2.5 : strokeWidth}
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                    strokeLinecap="butt"
                    className="transition-all duration-200 cursor-pointer"
                    style={{ opacity: hoveredIdx !== null && !isHovered ? 0.45 : 1 }}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onClick={() => onSelectSlice?.(seg)}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-3 text-center">
              <span className="text-lg font-extrabold text-slate-900 dark:text-white leading-none tabular-nums">
                {formatDashboardNumber(activeSeg ? activeSeg.value : total, isBn)}
              </span>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-1 truncate max-w-[78px]">
                {activeSeg
                  ? `${isBn ? toBanglaDigits(activeSeg.pct) : activeSeg.pct}%`
                  : centerLabel}
              </span>
            </div>
          </div>

          <div className="flex-1 w-full min-w-0 space-y-1.5">
            {segments.slice(0, 7).map((seg, idx) => {
              const isHovered = hoveredIdx === idx;
              return (
                <button
                  key={`${seg.label}-${idx}`}
                  type="button"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => onSelectSlice?.(seg)}
                  className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-left transition-colors cursor-pointer ${
                    isHovered
                      ? 'bg-[#FFF9EC] dark:bg-slate-800'
                      : 'hover:bg-[#FFF9EC]/70 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: ct.series(seg.color) }}
                    />
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                      {seg.label}
                    </span>
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                    {formatDashboardNumber(seg.value, isBn)}
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 ml-1">
                      ({isBn ? toBanglaDigits(seg.pct) : seg.pct}%)
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 3. Sales Trend Line/Area Chart with Interactive Hover/Tap Tooltip & Bangla Digits
 * ========================================================================== */
interface OverviewSalesTrendChartProps {
  data: OverviewTrendDatum[];
  revenueLabel: string;
  ordersLabel: string;
  emptyText: string;
  isBn: boolean;
}

export const OverviewSalesTrendChart: React.FC<OverviewSalesTrendChartProps> = ({
  data,
  revenueLabel,
  ordersLabel,
  emptyText,
  isBn,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const ct = useChartTheme();
  const totalRevenue = data.reduce((sum, d) => sum + d.revenue, 0);
  const totalOrders = data.reduce((sum, d) => sum + d.orders, 0);
  const hasData = totalRevenue > 0 || totalOrders > 0;

  const rawMax = Math.max(100, ...data.map((d) => d.revenue));
  const computeNiceMax = (v: number): number => {
    if (v <= 500) return Math.ceil(v / 100) * 100;
    const magnitude = Math.pow(10, Math.floor(Math.log10(v)));
    const normalized = v / magnitude;
    const step =
      normalized <= 1.2 ? 1.2 : normalized <= 2 ? 2 : normalized <= 3 ? 3 : normalized <= 5 ? 5 : 10;
    return Math.ceil(step * magnitude);
  };
  const niceMax = computeNiceMax(rawMax);
  const yTickValues = [niceMax, Math.round(niceMax * 0.66), Math.round(niceMax * 0.33), 0];

  const svgWidth = 640;
  const svgHeight = 225;
  const padLeft = 66;
  const padRight = 22;
  const padTop = 28;
  const padBottom = 34;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const count = Math.max(1, data.length);
  const getX = (idx: number) =>
    count === 1 ? padLeft + plotW / 2 : padLeft + (idx / (count - 1)) * plotW;
  const getY = (val: number) => padTop + plotH - (Math.max(0, val) / niceMax) * plotH;

  const points = data.map((d, idx) => ({
    ...d,
    x: getX(idx),
    y: getY(d.revenue),
  }));

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : null;
  const tooltipLeftPct = activePoint ? Math.min(82, Math.max(18, (activePoint.x / svgWidth) * 100)) : 50;

  return (
    <div className="w-full min-w-0">
      {/* Legend & Active Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs">
        <div className="flex items-center gap-4 text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <span className="w-3 h-0.5 rounded-full bg-[#0F766E]" />
            <span>{revenueLabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <span className="w-2.5 h-2.5 rounded-full bg-[#F2A007]" />
            <span>{ordersLabel}</span>
          </span>
        </div>

        {activePoint ? (
          <div className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">
            <span className="text-slate-500 dark:text-slate-400 font-medium mr-1.5">
              {activePoint.fullLabel}:
            </span>
            <span className="text-[#0F766E] dark:text-teal-400">
              {formatDashboardTaka(activePoint.revenue, isBn)}
            </span>
            <span className="text-slate-400 mx-1.5">·</span>
            <span className="text-[#B46900] dark:text-[#F2A007]">
              {formatDashboardNumber(activePoint.orders, isBn)}{' '}
              {isBn ? 'টি অর্ডার' : 'orders'}
            </span>
          </div>
        ) : (
          hasData && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {isBn ? 'সর্বোচ্চ:' : 'Peak:'}{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {formatDashboardTaka(Math.max(...data.map((d) => d.revenue)), isBn)}
              </strong>
            </span>
          )
        )}
      </div>

      {!hasData ? (
        <div className="py-12 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/50 border border-dashed border-[#E6DAC0] dark:border-slate-700">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">{emptyText}</p>
        </div>
      ) : (
        <div className="relative w-full overflow-x-auto scrollbar-none">
          {/* D5: Floating Interactive Tooltip Card (hover on desktop, tap on mobile) */}
          {activePoint && (
            <div
              role="status"
              data-testid="trend-interactive-tooltip"
              className="pointer-events-none absolute top-1 z-20 -translate-x-1/2 px-3 py-2 rounded-xl bg-slate-900/95 text-white shadow-lg border border-slate-700 text-[11px] whitespace-nowrap tabular-nums transition-all duration-150"
              style={{ left: `${tooltipLeftPct}%` }}
            >
              <p className="font-bold text-slate-200 mb-0.5">{activePoint.fullLabel}</p>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-teal-300">
                  {formatDashboardTaka(activePoint.revenue, isBn)}
                </span>
                <span className="text-slate-500">·</span>
                <span className="font-bold text-[#F2A007]">
                  {formatDashboardNumber(activePoint.orders, isBn)}{' '}
                  {isBn ? 'টি অর্ডার' : 'orders'}
                </span>
              </div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-auto min-w-[300px] block select-none"
            role="img"
            aria-label={revenueLabel}
          >
            <defs>
              <linearGradient id="kenaxOverviewTealArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={ct.teal} stopOpacity="0.22" />
                <stop offset="100%" stopColor={ct.teal} stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal Gridlines & Explicit Bangla ৳ Y-Axis Labels */}
            {yTickValues.map((val, idx) => {
              const yPos = getY(val);
              return (
                <g key={idx}>
                  <line
                    x1={padLeft}
                    y1={yPos}
                    x2={svgWidth - padRight}
                    y2={yPos}
                    stroke={
                      idx === yTickValues.length - 1
                        ? ct.isDark
                          ? ct.axisStroke
                          : '#DDD1B6'
                        : ct.isDark
                        ? ct.gridStroke
                        : '#EFE7D5'
                    }
                    strokeDasharray={idx === yTickValues.length - 1 ? undefined : '4 4'}
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 10}
                    y={yPos + 4}
                    textAnchor="end"
                    className="fill-slate-500 dark:fill-slate-400 text-[11px] font-semibold"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatCompactDashboardTaka(val, isBn)}
                  </text>
                </g>
              );
            })}

            {/* Area Fill */}
            <path d={areaPath} fill="url(#kenaxOverviewTealArea)" />

            {/* Revenue Line */}
            <path
              d={linePath}
              fill="none"
              stroke={ct.teal}
              strokeWidth="2.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Interactive Hover Vertical Guide */}
            {activePoint && (
              <line
                x1={activePoint.x}
                y1={padTop}
                x2={activePoint.x}
                y2={padTop + plotH}
                stroke="#F2A007"
                strokeWidth="1.25"
                strokeDasharray="3 3"
              />
            )}

            {/* Data Points, Explicit ৳ Value Labels on Non-Zero Points, and X-Axis Labels */}
            {points.map((pt, idx) => {
              const isHovered = hoveredIdx === idx;
              const showXLabel =
                points.length <= 8 || idx === 0 || idx === points.length - 1 || idx % 2 === 0;
              return (
                <g
                  key={`${pt.label}-${idx}`}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => setHoveredIdx(hoveredIdx === idx ? null : idx)}
                >
                  <rect
                    x={pt.x - Math.max(18, plotW / (count * 2))}
                    y={padTop}
                    width={Math.max(36, plotW / count)}
                    height={plotH + padBottom}
                    fill="transparent"
                  />

                  {(pt.revenue > 0 || isHovered) && (
                    <text
                      x={pt.x}
                      y={Math.max(14, pt.y - 11)}
                      textAnchor="middle"
                      className={`text-[10.5px] font-bold ${
                        isHovered
                          ? 'fill-[#0F766E] dark:fill-teal-300'
                          : 'fill-slate-700 dark:fill-slate-200'
                      }`}
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatCompactDashboardTaka(pt.revenue, isBn)}
                    </text>
                  )}

                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isHovered ? 6 : pt.orders > 0 ? 4.5 : 3}
                    fill={pt.orders > 0 ? ct.marigold : ct.dotHaloStroke}
                    stroke={ct.teal}
                    strokeWidth={isHovered ? 2.5 : 2}
                  />

                  {showXLabel && (
                    <text
                      x={pt.x}
                      y={svgHeight - 10}
                      textAnchor="middle"
                      className={`text-[11px] font-semibold ${
                        isHovered
                          ? 'fill-[#0F766E] dark:fill-teal-400'
                          : 'fill-slate-500 dark:fill-slate-400'
                      }`}
                    >
                      {pt.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};
