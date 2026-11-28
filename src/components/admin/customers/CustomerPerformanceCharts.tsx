import React, { useState } from 'react';
import { MonthlySpendPoint } from './customerIdentityEngine';
import {
  formatPerfNumber,
  formatPerfTaka,
} from '../products/productPerformanceEngine';
export {
  OrdersTrendGraph,
  SoftDonutChart,
  HorizontalMetricBars,
} from '../products/ProductPerformanceCharts';
import { useChartTheme } from '../../../utils/chartTheme';

interface MonthlySpendGraphProps {
  data: MonthlySpendPoint[];
  isBn: boolean;
}

export const MonthlySpendGraph: React.FC<MonthlySpendGraphProps> = ({ data, isBn }) => {
  const ct = useChartTheme();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        {isBn ? 'মাসিক খরচের কোনো তথ্য নেই' : 'No monthly spending data yet'}
      </div>
    );
  }

  const width = 560;
  const height = 230;
  const padL = 56;
  const padR = 18;
  const padT = 20;
  const padB = 38;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = Math.max(100, ...data.map((d) => d.amount));
  const ySteps = [0, Math.round(maxVal / 2), maxVal];
  const slotW = plotW / Math.max(1, data.length);
  const barW = Math.min(44, Math.max(14, slotW * 0.56));
  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="space-y-2.5">
      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto min-w-[300px] select-none"
          role="img"
          aria-label={isBn ? 'মাসিক খরচ গ্রাফ' : 'Monthly spend graph'}
        >
          <defs>
            <linearGradient id="custSpendBarFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#818CF8" stopOpacity="0.65" />
            </linearGradient>
            <linearGradient id="custSpendBarHover" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3730A3" stopOpacity="1" />
              <stop offset="100%" stopColor="#6366F1" stopOpacity="0.85" />
            </linearGradient>
          </defs>

          {/* Horizontal grid lines */}
          {ySteps.map((step, i) => {
            const y = padT + plotH - (step / maxVal) * plotH;
            return (
              <g key={i}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke={step === 0 ? ct.axisStroke : ct.gridStroke}
                  strokeDasharray={step === 0 ? undefined : '3 4'}
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="10"
                  fill={ct.axisTextFill}
                  className="tabular-nums"
                >
                  {formatPerfTaka(step, isBn)}
                </text>
              </g>
            );
          })}

          {/* Bars */}
          {data.map((pt, idx) => {
            const cx = padL + slotW * idx + slotW / 2;
            const barH = Math.max(4, (pt.amount / maxVal) * plotH);
            const x = cx - barW / 2;
            const y = padT + plotH - barH;
            const isHovered = hoveredIdx === idx;
            const showLabel = data.length <= 8 || idx % Math.ceil(data.length / 7) === 0 || idx === data.length - 1;

            return (
              <g
                key={pt.key}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => setHoveredIdx(idx)}
              >
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={barH}
                  rx={6}
                  fill={isHovered ? 'url(#custSpendBarHover)' : 'url(#custSpendBarFill)'}
                />
                {showLabel && (
                  <text
                    x={cx}
                    y={height - 12}
                    textAnchor="middle"
                    fontSize="10"
                    fill={isHovered ? (ct.isDark ? '#A5B4FC' : '#312E81') : ct.axisTextFill}
                    fontWeight={isHovered ? 700 : 500}
                  >
                    {pt.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Hover readout bar */}
      <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/50 text-slate-700 dark:text-slate-200 tabular-nums">
        {hovered ? (
          <>
            <span className="font-semibold text-indigo-900 dark:text-indigo-200">{hovered.label}</span>
            <div className="flex items-center gap-3">
              <span>
                {formatPerfNumber(hovered.ordersCount, isBn)} {isBn ? 'টি অর্ডার' : 'orders'}
              </span>
              <span className="font-bold text-indigo-700 dark:text-indigo-300">
                {formatPerfTaka(hovered.amount, isBn)}
              </span>
            </div>
          </>
        ) : (
          <>
            <span className="text-slate-500 dark:text-slate-400">
              {isBn ? 'মোট মাস' : 'Active months'}: {formatPerfNumber(data.length, isBn)}
            </span>
            <span className="font-bold text-indigo-700 dark:text-indigo-300">
              {formatPerfTaka(
                data.reduce((s, d) => s + d.amount, 0),
                isBn
              )}
            </span>
          </>
        )}
      </div>
    </div>
  );
};
