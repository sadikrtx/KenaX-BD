import React, { useState } from 'react';
import {
  formatPercentBn,
  formatTakaBn,
  type MonthlyAccountingPoint,
} from '../../../utils/accountingEngine.ts';
import { useChartTheme } from '../../../utils/chartTheme';

// ============================================================================
// SOFT EYE-CATCHY DISTINCT CHART COLOR PALETTES (Each Chart Its Own Family)
// ============================================================================

export const PARTNER_INVESTMENT_PALETTE = [
  '#6366F1', // Soft Indigo
  '#0EA5E9', // Soft Sky
  '#14B8A6', // Soft Teal
  '#F59E0B', // Soft Amber
  '#EC4899', // Soft Rose Pink
  '#8B5CF6', // Soft Violet
  '#10B981', // Soft Emerald
];

export const SPEND_PARTNER_PALETTE = [
  '#F97316', // Warm Orange
  '#FB7185', // Soft Coral Rose
  '#EAB308', // Warm Gold
  '#EC4899', // Berry Pink
  '#D97706', // Amber
  '#F43F5E', // Crimson Rose
];

export const INCOME_SPLIT_PALETTE = {
  order: '#0F766E', // Deep Teal
  manual: '#8B5CF6', // Soft Violet
  adjustment: '#F2A007', // Marigold
};

export const INVESTMENT_OCEAN_PALETTE = [
  '#0284C7', // Ocean Blue
  '#0D9488', // Deep Cyan-Teal
  '#6366F1', // Periwinkle Indigo
  '#10B981', // Mint Emerald
  '#F59E0B', // Warm Amber
  '#A855F7', // Soft Orchid
];

// ============================================================================
// 1. GROUPED BAR CHART: INCOME VS SPEND PER MONTH (Emerald vs Soft Rose)
// ============================================================================

interface IncomeVsSpendBarChartProps {
  data: MonthlyAccountingPoint[];
}

export const IncomeVsSpendBarChart: React.FC<IncomeVsSpendBarChartProps> = ({ data }) => {
  const ct = useChartTheme();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="h-52 flex items-center justify-center text-xs font-semibold text-slate-400">
        এই সময়কালে কোনো তথ্য নেই
      </div>
    );
  }

  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(Math.abs(d.income), Math.abs(d.spend)))
  );

  const width = 560;
  const height = 220;
  const padLeft = 10;
  const padRight = 10;
  const padTop = 18;
  const padBottom = 34;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const groupW = chartW / data.length;
  const barW = Math.min(20, Math.max(8, groupW * 0.28));

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4 font-semibold text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#10B981]" />
            ইনকাম
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#F43F5E]" />
            স্পেন্ড
          </span>
        </div>
        {hovered && (
          <div className="text-[11px] font-bold text-slate-700 tabular-nums">
            {hovered.labelBn}: <span className="text-emerald-700">{formatTakaBn(hovered.income)}</span> ·{' '}
            <span className="text-rose-600">{formatTakaBn(hovered.spend)}</span>
          </div>
        )}
      </div>

      <div className="w-full overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="মাসভিত্তিক ইনকাম ও স্পেন্ড চার্ট">
          {[0.25, 0.5, 0.75, 1].map((step) => {
            const y = padTop + chartH * (1 - step);
            return (
              <line
                key={step}
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke={ct.gridStroke}
                strokeDasharray="3 3"
                strokeWidth={1}
              />
            );
          })}
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={padTop + chartH}
            y2={padTop + chartH}
            stroke={ct.axisStroke}
            strokeWidth={1}
          />

          {data.map((d, i) => {
            const centerX = padLeft + i * groupW + groupW / 2;
            const incH = Math.max(d.income > 0 ? 3 : 0, (Math.max(0, d.income) / maxVal) * chartH);
            const spH = Math.max(d.spend > 0 ? 3 : 0, (Math.max(0, d.spend) / maxVal) * chartH);
            const isHovered = hoveredIdx === i;

            return (
              <g
                key={d.ym}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                {isHovered && (
                  <rect
                    x={padLeft + i * groupW + 2}
                    y={padTop}
                    width={Math.max(4, groupW - 4)}
                    height={chartH}
                    rx={8}
                    fill={ct.hoverBandFill}
                  />
                )}
                <rect
                  x={centerX - barW - 2}
                  y={padTop + chartH - incH}
                  width={barW}
                  height={incH}
                  rx={4}
                  fill="#10B981"
                  opacity={hoveredIdx === null || isHovered ? 0.92 : 0.45}
                />
                <rect
                  x={centerX + 2}
                  y={padTop + chartH - spH}
                  width={barW}
                  height={spH}
                  rx={4}
                  fill="#F43F5E"
                  opacity={hoveredIdx === null || isHovered ? 0.9 : 0.45}
                />
                <text
                  x={centerX}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight={isHovered ? '700' : '600'}
                  fill={isHovered ? ct.axisTextActiveFill : ct.axisTextFill}
                >
                  {d.labelBn}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

// ============================================================================
// 2. DONUT CHART: REUSABLE WITH DISTINCT COLOR FAMILY PER CALLER
// ============================================================================

export interface DonutSlice {
  id: string;
  label: string;
  value: number;
  color: string;
}

interface AccountingDonutChartProps {
  slices: DonutSlice[];
  centerLabel: string;
  centerValue: string;
  emptyText?: string;
}

export const AccountingDonutChart: React.FC<AccountingDonutChartProps> = ({
  slices,
  centerLabel,
  centerValue,
  emptyText = 'কোনো তথ্য নেই',
}) => {
  const ct = useChartTheme();
  const [activeId, setActiveId] = useState<string | null>(null);
  const validSlices = slices.filter((s) => s.value > 0);
  const total = validSlices.reduce((sum, s) => sum + s.value, 0);

  if (validSlices.length === 0 || total <= 0) {
    return (
      <div className="h-52 flex items-center justify-center text-xs font-semibold text-slate-400">
        {emptyText}
      </div>
    );
  }

  const radius = 64;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * radius;
  let offsetAcc = 0;

  const activeSlice = validSlices.find((s) => s.id === activeId) || null;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative w-44 h-44 shrink-0">
        <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90" role="img" aria-label={centerLabel}>
          <circle
            cx="90"
            cy="90"
            r={radius}
            fill="none"
            stroke={ct.trackStroke}
            strokeWidth={strokeWidth}
          />
          {validSlices.map((slice) => {
            const pct = slice.value / total;
            const dash = pct * circumference;
            const dashOffset = -offsetAcc;
            offsetAcc += dash;
            const isSelected = activeId === slice.id;

            return (
              <circle
                key={slice.id}
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke={ct.series(slice.color)}
                strokeWidth={isSelected ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={`${Math.max(1.5, dash - 1.5)} ${circumference}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="butt"
                onMouseEnter={() => setActiveId(slice.id)}
                onMouseLeave={() => setActiveId(null)}
                className="cursor-pointer transition-all duration-150"
                opacity={activeId && !isSelected ? 0.45 : 1}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4 pointer-events-none">
          <span className="text-[11px] font-semibold text-slate-500 truncate max-w-[100px]">
            {activeSlice ? activeSlice.label : centerLabel}
          </span>
          <span className="text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">
            {activeSlice ? formatPercentBn((activeSlice.value / total) * 100) : centerValue}
          </span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2 min-w-0">
        {validSlices.map((slice) => {
          const pct = (slice.value / total) * 100;
          const isSelected = activeId === slice.id;
          return (
            <div
              key={slice.id}
              onMouseEnter={() => setActiveId(slice.id)}
              onMouseLeave={() => setActiveId(null)}
              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                isSelected ? 'bg-slate-50' : ''
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: ct.series(slice.color) }}
                />
                <span className="font-semibold text-slate-800 truncate">{slice.label}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                <span className="font-bold text-slate-900">{formatTakaBn(slice.value)}</span>
                <span className="text-[11px] font-semibold text-slate-500 w-11 text-right">
                  {formatPercentBn(pct)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// 3. AREA / LINE CHART: MONTHLY NET PROFIT TREND (Soft Royal Indigo)
// ============================================================================

interface NetProfitTrendChartProps {
  data: MonthlyAccountingPoint[];
}

export const NetProfitTrendChart: React.FC<NetProfitTrendChartProps> = ({ data }) => {
  const ct = useChartTheme();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="h-52 flex items-center justify-center text-xs font-semibold text-slate-400">
        এই সময়কালে কোনো তথ্য নেই
      </div>
    );
  }

  const width = 560;
  const height = 210;
  const padX = 24;
  const padTop = 20;
  const padBottom = 32;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const vals = data.map((d) => d.netProfit);
  const maxVal = Math.max(0, ...vals);
  const minVal = Math.min(0, ...vals);
  const span = Math.max(1, maxVal - minVal);

  const toX = (i: number) =>
    data.length === 1 ? padX + chartW / 2 : padX + (i / (data.length - 1)) * chartW;
  const toY = (v: number) => padTop + ((maxVal - v) / span) * chartH;
  const zeroY = toY(0);

  const points = data.map((d, i) => ({ x: toX(i), y: toY(d.netProfit), d }));
  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${points[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
      : '';

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs min-h-[20px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
          <span className="w-2.5 h-2.5 rounded-full bg-[#4F46E5]" />
          মাসিক নেট লাভ / ক্ষতি
        </span>
        {hovered && (
          <span
            className={`text-xs font-bold tabular-nums ${
              hovered.netProfit >= 0 ? 'text-indigo-700' : 'text-rose-600'
            }`}
          >
            {hovered.labelBn}: {formatTakaBn(hovered.netProfit, true)}
          </span>
        )}
      </div>

      <div className="w-full overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="মাসিক নেট লাভের ধারা">
          <defs>
            <linearGradient id="accProfitAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={ct.series('#6366F1')} stopOpacity="0.28" />
              <stop offset="100%" stopColor={ct.series('#6366F1')} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Zero baseline */}
          <line
            x1={padX}
            x2={width - padX}
            y1={zeroY}
            y2={zeroY}
            stroke={ct.axisStroke}
            strokeDasharray="4 4"
            strokeWidth={1.2}
          />

          {areaPath && <path d={areaPath} fill="url(#accProfitAreaGrad)" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={ct.series('#4F46E5')}
              strokeWidth={2.6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {points.map((pt, i) => {
            const isHovered = hoveredIdx === i;
            const dotColor = ct.series(pt.d.netProfit >= 0 ? '#4F46E5' : '#E11D48');
            return (
              <g
                key={pt.d.ym}
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isHovered ? 6 : 4}
                  fill={ct.dotHaloStroke}
                  stroke={dotColor}
                  strokeWidth={2.5}
                />
                <text
                  x={pt.x}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight={isHovered ? '700' : '600'}
                  fill={isHovered ? ct.axisTextActiveFill : ct.axisTextFill}
                >
                  {pt.d.labelBn}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

// ============================================================================
// 4. HORIZONTAL BAR CHART: SPEND PER PARTNER (Warm Terracotta / Coral Family)
// ============================================================================

export interface HorizontalBarItem {
  id: string;
  label: string;
  value: number;
  color: string;
}

interface HorizontalSpendBarChartProps {
  items: HorizontalBarItem[];
  emptyText?: string;
}

export const HorizontalSpendBarChart: React.FC<HorizontalSpendBarChartProps> = ({
  items,
  emptyText = 'কোনো স্পেন্ড নেই',
}) => {
  const ct = useChartTheme();
  const valid = items.filter((i) => i.value > 0);
  if (valid.length === 0) {
    return (
      <div className="py-8 text-center text-xs font-semibold text-slate-400">{emptyText}</div>
    );
  }
  const maxVal = Math.max(1, ...valid.map((i) => i.value));
  const total = valid.reduce((s, i) => s + i.value, 0);

  return (
    <div className="space-y-3">
      {valid.map((item) => {
        const widthPct = Math.max(4, (item.value / maxVal) * 100);
        const sharePct = total > 0 ? (item.value / total) * 100 : 0;
        return (
          <div key={item.id} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800 truncate">{item.label}</span>
              <span className="font-bold text-slate-900 tabular-nums shrink-0">
                {formatTakaBn(item.value)}{' '}
                <span className="text-[11px] font-semibold text-slate-500">
                  ({formatPercentBn(sharePct)})
                </span>
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${widthPct}%`, backgroundColor: ct.series(item.color) }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
