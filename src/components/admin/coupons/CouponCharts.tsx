import React from 'react';
import {
  CouponComputedStatus,
  CouponDailyRedemption,
  formatCouponNumber,
} from '../../../utils/couponUtils';
import { useChartTheme } from '../../../utils/chartTheme';

/* ============================================================================
 * C1. Compact Status Summary Strip (Replaces the 100% single-slice Donut Chart)
 * Keeps the total coupon count ONCE here and displays Active / Expiring soon /
 * Expired / Disabled counts (zeros shown) in their semantic status colours.
 * ========================================================================== */

export interface CouponStatusStripProps {
  totalCoupons: number;
  activeCount: number;
  expiringSoonCount: number;
  expiredCount: number;
  disabledCount: number;
  selectedFilter: 'all' | CouponComputedStatus;
  onSelectFilter: (filter: 'all' | CouponComputedStatus) => void;
  isBn: boolean;
}

export const CouponStatusStrip: React.FC<CouponStatusStripProps> = ({
  totalCoupons,
  activeCount,
  expiringSoonCount,
  expiredCount,
  disabledCount,
  selectedFilter,
  onSelectFilter,
  isBn,
}) => {
  const items: Array<{
    key: CouponComputedStatus;
    label: string;
    count: number;
    baseClass: string;
    activeRing: string;
    countClass: string;
  }> = [
    {
      key: 'active',
      label: isBn ? 'সক্রিয়' : 'Active',
      count: activeCount,
      baseClass:
        'bg-emerald-50/75 dark:bg-emerald-950/35 border-emerald-200/80 dark:border-emerald-900/70 text-emerald-900 dark:text-emerald-200',
      activeRing: 'ring-2 ring-[#0F766E] border-[#0F766E]',
      countClass: 'text-emerald-800 dark:text-emerald-300',
    },
    {
      key: 'expiring_soon',
      label: isBn ? 'শীঘ্রই শেষ (≤৩০ দিন)' : 'Expiring Soon (≤30d)',
      count: expiringSoonCount,
      baseClass:
        'bg-amber-50/85 dark:bg-amber-950/35 border-[#F2A007]/45 dark:border-amber-800/70 text-amber-950 dark:text-amber-200',
      activeRing: 'ring-2 ring-[#F2A007] border-[#F2A007]',
      countClass: 'text-amber-800 dark:text-amber-300',
    },
    {
      key: 'expired',
      label: isBn ? 'মেয়াদোত্তীর্ণ' : 'Expired',
      count: expiredCount,
      baseClass:
        'bg-rose-50/75 dark:bg-rose-950/35 border-rose-200/80 dark:border-rose-900/70 text-rose-900 dark:text-rose-200',
      activeRing: 'ring-2 ring-rose-600 border-rose-600',
      countClass: 'text-rose-700 dark:text-rose-300',
    },
    {
      key: 'disabled',
      label: isBn ? 'নিষ্ক্রিয়' : 'Disabled',
      count: disabledCount,
      baseClass:
        'bg-rose-50/50 dark:bg-rose-950/25 border-rose-200/60 dark:border-rose-900/50 text-rose-900 dark:text-rose-200',
      activeRing: 'ring-2 ring-rose-600 border-rose-600',
      countClass: 'text-rose-700 dark:text-rose-300',
    },
  ];

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DEC9] dark:border-slate-800 p-3.5 sm:p-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onSelectFilter('all')}
          className={`flex items-center justify-between sm:justify-start gap-2.5 px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer shrink-0 ${
            selectedFilter === 'all'
              ? 'bg-[#0F766E] text-white border-[#0F766E]'
              : 'bg-[#FFF9EC] dark:bg-slate-800/70 text-slate-900 dark:text-slate-100 border-[#E5DEC9] dark:border-slate-700 hover:border-[#0F766E]/50'
          }`}
        >
          <span className="text-xs font-semibold whitespace-nowrap">
            {isBn ? 'মোট কুপন' : 'Total Coupons'}
          </span>
          <span className="text-base font-bold tabular-nums leading-none">
            {formatCouponNumber(totalCoupons, isBn)}
          </span>
        </button>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1">
          {items.map((item) => {
            const isSelected = selectedFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() =>
                  onSelectFilter(isSelected ? 'all' : item.key)
                }
                className={`px-3 py-2 rounded-lg border text-left transition-all cursor-pointer flex items-center justify-between gap-2 min-w-0 ${
                  item.baseClass
                } ${isSelected ? item.activeRing : 'hover:opacity-90'}`}
              >
                <span className="text-[11.5px] font-medium truncate">
                  {item.label}
                </span>
                <span
                  className={`text-sm font-bold tabular-nums shrink-0 ${item.countClass}`}
                >
                  {formatCouponNumber(item.count, isBn)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * C2. Rebuilt Coupon Usage Bar Chart ("কুপন ব্যবহার")
 * - ONE series: Deep Teal (#0F766E) bars showing redemption count per coupon
 * - Labelled Y-axis with clean count ticks and horizontal hairlines
 * - Value label directly above every bar
 * - Each coupon's TRUE discount form ("10%", "৳100", "৳500") shown under its code
 * - NO percentage vs count mixed on one axis, NO orange hover pill, NO subtitles
 * ========================================================================== */

export interface CouponUsageBarDatum {
  id: string;
  code: string;
  usageCount: number;
  discountLabel: string;
}

interface CouponUsageBarChartProps {
  data: CouponUsageBarDatum[];
  isBn: boolean;
}

function buildNiceCountTicks(maxVal: number): { top: number; ticks: number[] } {
  if (maxVal <= 0) {
    return { top: 4, ticks: [0, 1, 2, 3, 4] };
  }
  const rawStep = maxVal / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  let niceNormalized = 1;
  if (normalized > 5) niceNormalized = 10;
  else if (normalized > 2) niceNormalized = 5;
  else if (normalized > 1) niceNormalized = 2;
  const step = Math.max(1, Math.ceil(niceNormalized * magnitude));
  const top = step * 4;
  return { top, ticks: [0, step, step * 2, step * 3, top] };
}

export const CouponUsageBarChart: React.FC<CouponUsageBarChartProps> = ({
  data,
  isBn,
}) => {
  const ct = useChartTheme();
  const maxUsage = data.reduce((m, d) => Math.max(m, d.usageCount), 0);
  const { top, ticks } = buildNiceCountTicks(maxUsage);

  const svgWidth = Math.max(460, data.length * 108 + 72);
  const svgHeight = 248;
  const padLeft = 52;
  const padRight = 20;
  const padTop = 26;
  const padBottom = 56;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;

  const slotWidth = data.length > 0 ? plotWidth / data.length : plotWidth;
  const barWidth = Math.min(52, Math.max(24, slotWidth * 0.48));

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DEC9] dark:border-slate-800 p-4 sm:p-5 flex flex-col">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          {isBn ? 'কুপন ব্যবহার' : 'Coupon Usage'}
        </h3>
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {isBn ? 'ব্যবহার সংখ্যা (অর্ডার)' : 'Redemptions (orders)'}
        </span>
      </div>

      {data.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
          {isBn ? 'এখনো কোনো কুপন তৈরি করা হয়নি' : 'No coupons created yet'}
        </div>
      ) : (
        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-[228px] sm:h-[248px] min-w-[300px]"
            role="img"
            aria-label={isBn ? 'কুপন ব্যবহার চার্ট' : 'Coupon usage chart'}
          >
            {/* Y-Axis gridlines & count labels */}
            {ticks.map((tick) => {
              const y = padTop + plotHeight - (tick / top) * plotHeight;
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    x2={svgWidth - padRight}
                    y1={y}
                    y2={y}
                    stroke={tick === 0 ? ct.axisStroke : ct.gridStroke}
                    strokeDasharray={tick === 0 ? undefined : '3 3'}
                    strokeWidth={1}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize={11}
                    fill={ct.axisTextFill}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatCouponNumber(tick, isBn)}
                  </text>
                </g>
              );
            })}

            {/* Y-Axis baseline */}
            <line
              x1={padLeft}
              x2={padLeft}
              y1={padTop}
              y2={padTop + plotHeight}
              stroke={ct.axisStroke}
              strokeWidth={1}
            />

            {/* Single-series Deep Teal bars */}
            {data.map((item, idx) => {
              const cx = padLeft + slotWidth * idx + slotWidth / 2;
              const rawBarH = top > 0 ? (item.usageCount / top) * plotHeight : 0;
              const barH = item.usageCount > 0 ? Math.max(4, rawBarH) : 2;
              const y = padTop + plotHeight - barH;

              return (
                <g key={item.id}>
                  <rect
                    x={cx - barWidth / 2}
                    y={y}
                    width={barWidth}
                    height={barH}
                    rx={6}
                    ry={6}
                    fill={item.usageCount > 0 ? ct.teal : ct.mutedFill}
                    opacity={item.usageCount > 0 ? 0.92 : 0.7}
                  >
                    <title>
                      {`${item.code} (${item.discountLabel}) — ${formatCouponNumber(
                        item.usageCount,
                        isBn
                      )} ${isBn ? 'বার ব্যবহৃত' : 'uses'}`}
                    </title>
                  </rect>

                  {/* Value label directly on top of every bar */}
                  <text
                    x={cx}
                    y={y - 7}
                    textAnchor="middle"
                    fontSize={11.5}
                    fontWeight={700}
                    fill={item.usageCount > 0 ? ct.axisTextActiveFill : ct.axisTextFill}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatCouponNumber(item.usageCount, isBn)}
                  </text>

                  {/* Coupon Code */}
                  <text
                    x={cx}
                    y={padTop + plotHeight + 18}
                    textAnchor="middle"
                    fontSize={11.5}
                    fontWeight={700}
                    fill={ct.axisTextActiveFill}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  >
                    {item.code.length > 12 ? `${item.code.slice(0, 11)}…` : item.code}
                  </text>

                  {/* True Discount Form Label ("10%", "৳100", "৳500") */}
                  <text
                    x={cx}
                    y={padTop + plotHeight + 35}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={600}
                    fill={ct.isDark ? '#2DD4BF' : '#0F766E'}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {item.discountLabel}
                  </text>
                </g>
              );
            })}
          </svg>
          {maxUsage === 0 && (
            <p className="text-center text-[11.5px] text-slate-500 dark:text-slate-400 mt-1">
              {isBn
                ? 'এখনো কোনো অর্ডারে কুপন ব্যবহৃত হয়নি'
                : 'No coupon redemptions recorded in orders yet'}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * C3. Real Usage-Over-Time Chart (Rendered ONLY when dated order redemptions exist)
 * ========================================================================== */

interface CouponUsageOverTimeChartProps {
  data: CouponDailyRedemption[];
  isBn: boolean;
}

export const CouponUsageOverTimeChart: React.FC<CouponUsageOverTimeChartProps> = ({
  data,
  isBn,
}) => {
  const ct = useChartTheme();
  if (data.length === 0) return null;

  const maxCount = data.reduce((m, d) => Math.max(m, d.count), 0);
  const { top, ticks } = buildNiceCountTicks(maxCount);

  const svgWidth = Math.max(420, data.length * 64 + 68);
  const svgHeight = 248;
  const padLeft = 48;
  const padRight = 18;
  const padTop = 26;
  const padBottom = 44;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;

  const slotWidth = plotWidth / data.length;
  const barWidth = Math.min(34, Math.max(16, slotWidth * 0.52));

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DEC9] dark:border-slate-800 p-4 sm:p-5 flex flex-col">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          {isBn ? 'সময়ের সাথে কুপন ব্যবহার' : 'Coupon Usage Over Time'}
        </h3>
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {isBn ? 'দৈনিক অর্ডার' : 'Daily orders'}
        </span>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-[228px] sm:h-[248px] min-w-[280px]"
          role="img"
          aria-label={isBn ? 'সময়ের সাথে কুপন ব্যবহার চার্ট' : 'Coupon usage over time chart'}
        >
          {ticks.map((tick) => {
            const y = padTop + plotHeight - (tick / top) * plotHeight;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  x2={svgWidth - padRight}
                  y1={y}
                  y2={y}
                  stroke={tick === 0 ? ct.axisStroke : ct.gridStroke}
                  strokeDasharray={tick === 0 ? undefined : '3 3'}
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize={11}
                  fill={ct.axisTextFill}
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatCouponNumber(tick, isBn)}
                </text>
              </g>
            );
          })}

          <line
            x1={padLeft}
            x2={padLeft}
            y1={padTop}
            y2={padTop + plotHeight}
            stroke={ct.axisStroke}
            strokeWidth={1}
          />

          {data.map((pt, idx) => {
            const cx = padLeft + slotWidth * idx + slotWidth / 2;
            const barH = Math.max(4, (pt.count / top) * plotHeight);
            const y = padTop + plotHeight - barH;
            return (
              <g key={pt.dateKey}>
                <rect
                  x={cx - barWidth / 2}
                  y={y}
                  width={barWidth}
                  height={barH}
                  rx={5}
                  ry={5}
                  fill={ct.teal}
                  opacity={0.88}
                >
                  <title>{`${pt.label}: ${formatCouponNumber(pt.count, isBn)}`}</title>
                </rect>
                <text
                  x={cx}
                  y={y - 6}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={700}
                  fill={ct.axisTextActiveFill}
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatCouponNumber(pt.count, isBn)}
                </text>
                <text
                  x={cx}
                  y={padTop + plotHeight + 18}
                  textAnchor="middle"
                  fontSize={10.5}
                  fill={ct.axisTextFill}
                >
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
