import React, { useState } from 'react';
import {
  OrdersOverTimePoint,
  formatPerfNumber,
  formatPerfTaka,
} from './productPerformanceEngine';
import { useChartTheme } from '../../../utils/chartTheme';

/* ============================================================================
 * 1. Multi-Series Orders Over Time Graph (Total, Delivered, Cancelled, Returned)
 * ========================================================================== */
interface OrdersTrendGraphProps {
  data: OrdersOverTimePoint[];
  isBn: boolean;
}

const SERIES_META = [
  { key: 'total' as const, bn: 'মোট অর্ডার', en: 'Total', color: '#4F46E5' },
  { key: 'delivered' as const, bn: 'ডেলিভার্ড', en: 'Delivered', color: '#0F766E' },
  { key: 'cancelled' as const, bn: 'বাতিল', en: 'Cancelled', color: '#E11D48' },
  { key: 'returned' as const, bn: 'রিটার্ন', en: 'Returned', color: '#EA580C' },
];

export const OrdersTrendGraph: React.FC<OrdersTrendGraphProps> = ({ data, isBn }) => {
  const ct = useChartTheme();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hiddenSeries, setHiddenSeries] = useState<Record<string, boolean>>({});

  if (!data || data.length === 0) {
    return (
      <div className="py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        {isBn ? 'এই সময়ে কোনো অর্ডার নেই' : 'No orders in this period'}
      </div>
    );
  }

  const toggleSeries = (key: string) => {
    setHiddenSeries((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const width = 560;
  const height = 220;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const activeKeys = SERIES_META.filter((s) => !hiddenSeries[s.key]).map((s) => s.key);
  const maxVal = Math.max(
    1,
    ...data.flatMap((pt) => activeKeys.map((k) => pt[k]))
  );
  const ySteps = [0, Math.ceil(maxVal / 2), maxVal];

  const getX = (idx: number) =>
    data.length === 1 ? padL + plotW / 2 : padL + (idx / (data.length - 1)) * plotW;
  const getY = (val: number) => padT + plotH - (val / maxVal) * plotH;

  const buildPath = (key: 'total' | 'delivered' | 'cancelled' | 'returned') =>
    data
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(pt[key]).toFixed(1)}`)
      .join(' ');

  const buildAreaPath = (key: 'total' | 'delivered') => {
    if (data.length === 0) return '';
    const line = buildPath(key);
    const lastX = getX(data.length - 1).toFixed(1);
    const firstX = getX(0).toFixed(1);
    const baseY = (padT + plotH).toFixed(1);
    return `${line} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;
  };

  const labelStep = Math.max(1, Math.ceil(data.length / 6));
  const hoveredPoint = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="space-y-3">
      {/* Interactive Series Legend */}
      <div className="flex flex-wrap items-center gap-2">
        {SERIES_META.map((s) => {
          const isHidden = Boolean(hiddenSeries[s.key]);
          const sum = data.reduce((acc, pt) => acc + pt[s.key], 0);
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => toggleSeries(s.key)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-opacity cursor-pointer tabular-nums ${
                isHidden
                  ? 'opacity-40 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                  : 'bg-[#FFF9EC]/70 dark:bg-slate-800/80 border-[#EAE0C8] dark:border-slate-700 text-slate-800 dark:text-slate-200'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ct.series(s.color) }} />
              <span>{isBn ? s.bn : s.en}</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {formatPerfNumber(sum, isBn)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Responsive SVG Graph */}
      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto min-w-[300px] select-none"
          role="img"
          aria-label={isBn ? 'সময় অনুযায়ী অর্ডার গ্রাফ' : 'Orders over time graph'}
        >
          <defs>
            <linearGradient id="perfTotalFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={ct.series('#4F46E5')} stopOpacity="0.18" />
              <stop offset="100%" stopColor={ct.series('#4F46E5')} stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="perfDeliveredFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={ct.series('#0F766E')} stopOpacity="0.2" />
              <stop offset="100%" stopColor={ct.series('#0F766E')} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid Lines & Y Labels */}
          {ySteps.map((val, i) => {
            const y = getY(val);
            return (
              <g key={`y-${i}`}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke={val === 0 ? ct.axisStroke : ct.gridStroke}
                  strokeDasharray={val === 0 ? undefined : '3 4'}
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill={ct.axisTextFill}
                  className="text-[10px]"
                >
                  {formatPerfNumber(val, isBn)}
                </text>
              </g>
            );
          })}

          {/* Soft Area Fills */}
          {!hiddenSeries.total && data.length > 1 && (
            <path d={buildAreaPath('total')} fill="url(#perfTotalFill)" />
          )}
          {!hiddenSeries.delivered && data.length > 1 && (
            <path d={buildAreaPath('delivered')} fill="url(#perfDeliveredFill)" />
          )}

          {/* Hover Vertical Guide */}
          {hoveredIdx !== null && (
            <line
              x1={getX(hoveredIdx)}
              x2={getX(hoveredIdx)}
              y1={padT}
              y2={padT + plotH}
              stroke="#94A3B8"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
          )}

          {/* Lines & Points */}
          {SERIES_META.map((s) => {
            if (hiddenSeries[s.key]) return null;
            const strokeColor = ct.series(s.color);
            return (
              <g key={s.key}>
                {data.length > 1 && (
                  <path
                    d={buildPath(s.key)}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={s.key === 'total' ? 2.4 : 2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {data.map((pt, i) => {
                  const isHov = hoveredIdx === i;
                  const showDot = data.length <= 16 || isHov || pt[s.key] > 0;
                  if (!showDot) return null;
                  return (
                    <circle
                      key={`${s.key}-${pt.key}`}
                      cx={getX(i)}
                      cy={getY(pt[s.key])}
                      r={isHov ? 4.5 : data.length <= 12 ? 3 : 2.2}
                      fill={ct.dotHaloStroke}
                      stroke={strokeColor}
                      strokeWidth={isHov ? 2.5 : 2}
                    />
                  );
                })}
              </g>
            );
          })}

          {/* X-axis Labels */}
          {data.map((pt, i) => {
            if (i % labelStep !== 0 && i !== data.length - 1) return null;
            return (
              <text
                key={`x-${pt.key}`}
                x={getX(i)}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-500 dark:fill-slate-400 text-[10px]"
              >
                {pt.label}
              </text>
            );
          })}

          {/* Invisible Hit Targets for Crisp Hover */}
          {data.map((pt, i) => {
            const sliceW = data.length === 1 ? plotW : plotW / data.length;
            const rectX = Math.max(padL, getX(i) - sliceW / 2);
            return (
              <rect
                key={`hit-${pt.key}`}
                x={rectX}
                y={padT}
                width={sliceW}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setHoveredIdx(hoveredIdx === i ? null : i)}
                className="cursor-pointer"
              />
            );
          })}
        </svg>

        {/* Crisp Readout Strip on Hover/Tap */}
        {hoveredPoint && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs tabular-nums">
            <span className="font-bold text-slate-800 dark:text-slate-100">{hoveredPoint.label}</span>
            <div className="flex flex-wrap items-center gap-3">
              {SERIES_META.map((s) => (
                <span key={s.key} className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ct.series(s.color) }} />
                  <span>{isBn ? s.bn : s.en}:</span>
                  <strong className="font-bold">{formatPerfNumber(hoveredPoint[s.key], isBn)}</strong>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. Interactive Soft Donut / Pie Chart
 * ========================================================================== */
export interface SoftDonutSlice {
  id: string;
  label: string;
  value: number;
  color: string;
}

interface SoftDonutChartProps {
  slices: SoftDonutSlice[];
  centerLabel: string;
  valueMode?: 'number' | 'currency';
  isBn: boolean;
  emptyText: string;
}

export const SoftDonutChart: React.FC<SoftDonutChartProps> = ({
  slices,
  centerLabel,
  valueMode = 'number',
  isBn,
  emptyText,
}) => {
  const ct = useChartTheme();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const nonZero = slices.filter((s) => s.value > 0);
  const total = nonZero.reduce((sum, s) => sum + s.value, 0);

  if (total <= 0) {
    return (
      <div className="py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        {emptyText}
      </div>
    );
  }

  const size = 168;
  const strokeWidth = 24;
  const radius = (size - strokeWidth) / 2 - 4;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  let offset = 0;
  const computed = nonZero.map((item, idx) => {
    const ratio = item.value / total;
    const len = ratio * circumference;
    const dashOffset = -offset;
    offset += len;
    return {
      ...item,
      idx,
      pct: Math.round(ratio * 1000) / 10,
      dashArray: `${Math.max(len - 1.5, 0)} ${circumference}`,
      dashOffset,
    };
  });

  const active = hoveredIdx !== null ? computed[hoveredIdx] : null;
  const fmt = (v: number) =>
    valueMode === 'currency' ? formatPerfTaka(v, isBn) : formatPerfNumber(v, isBn);

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={ct.trackStroke}
            strokeWidth={strokeWidth}
          />
          {computed.map((s) => {
            const isHov = hoveredIdx === s.idx;
            return (
              <circle
                key={s.id}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={ct.series(s.color)}
                strokeWidth={isHov ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={s.dashArray}
                strokeDashoffset={s.dashOffset}
                onMouseEnter={() => setHoveredIdx(s.idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="transition-all duration-150 cursor-pointer"
                style={{ opacity: hoveredIdx !== null && !isHov ? 0.45 : 1 }}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate max-w-[96px]">
            {active ? active.label : centerLabel}
          </span>
          <span className="text-base font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
            {active ? fmt(active.value) : fmt(total)}
          </span>
          {active && (
            <span className="text-[11px] font-semibold tabular-nums" style={{ color: ct.series(active.color) }}>
              {isBn ? formatPerfNumber(active.pct, true) : active.pct}%
            </span>
          )}
        </div>
      </div>

      <div className="w-full flex-1 space-y-2">
        {computed.map((s) => {
          const isHov = hoveredIdx === s.idx;
          return (
            <div
              key={s.id}
              onMouseEnter={() => setHoveredIdx(s.idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs transition-colors cursor-default ${
                isHov ? 'bg-[#FFF9EC] dark:bg-slate-800' : ''
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ct.series(s.color) }} />
                <span className="font-medium text-slate-700 dark:text-slate-200 truncate">{s.label}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                <span className="font-bold text-slate-900 dark:text-white">{fmt(s.value)}</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 w-11 text-right">
                  {isBn ? formatPerfNumber(s.pct, true) : s.pct}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. Horizontal Soft Bar Graph (Margin, Variants, Funnel, Rating Breakdown)
 * ========================================================================== */
export interface HorizontalBarDatum {
  id: string;
  label: string;
  value: number;
  displayValue: string;
  color: string;
  muted?: boolean;
}

export const HorizontalMetricBars: React.FC<{
  items: HorizontalBarDatum[];
  maxOverride?: number;
}> = ({ items, maxOverride }) => {
  const ct = useChartTheme();
  const maxVal = maxOverride ?? Math.max(1, ...items.map((i) => Math.max(0, i.value)));

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const pct = item.value > 0 ? Math.max(4, Math.min(100, (item.value / maxVal) * 100)) : 0;
        return (
          <div key={item.id} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                {item.label}
              </span>
              <span
                className={`font-bold tabular-nums shrink-0 ${
                  item.muted
                    ? 'text-slate-400 dark:text-slate-400 font-medium'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {item.displayValue}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${pct}%`,
                  backgroundColor: item.muted ? ct.mutedFill : ct.series(item.color),
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
