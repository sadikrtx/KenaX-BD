import React, { useMemo, useState } from 'react';
import { BarChart3, PieChart as PieChartIcon, Repeat, TrendingUp } from 'lucide-react';
import {
  CUSTOMERS_PALETTE,
  formatCustNum,
  formatCustTaka,
  type RegistrationTrendPoint,
} from './customersUtils';
import { useChartTheme } from '../../../utils/chartTheme';

export interface CustomerSegmentSlice {
  id: 'ordered' | 'registered_only' | 'subscribers';
  label: string;
  value: number;
  color: string;
}

export interface TopSpenderBarItem {
  id: string;
  label: string;
  value: number;
  ordersCount: number;
}

interface CustomerTabChartsProps {
  isBn: boolean;
  segmentSlices: CustomerSegmentSlice[];
  topSpenders: TopSpenderBarItem[];
  registrationTrend: RegistrationTrendPoint[];
  repeatBuyerCount: number;
  singleOrderBuyerCount: number;
  onSelectSegmentSlice: (id: CustomerSegmentSlice['id']) => void;
  onSelectCustomer: (identityKey: string) => void;
}

function niceCurrencyAxisMax(maxValue: number, itemCount: number): number {
  const safe = Math.max(0, maxValue);
  if (safe <= 0) return 1000;
  // Give headroom (especially for a single entry so it never stretches blindly to 100%)
  const padded = itemCount <= 1 ? safe * 1.35 : safe * 1.15;
  const magnitude = Math.pow(10, Math.floor(Math.log10(padded)));
  const normalized = padded / magnitude;
  let step = 1;
  if (normalized <= 1.2) step = 1.2;
  else if (normalized <= 1.5) step = 1.5;
  else if (normalized <= 2) step = 2;
  else if (normalized <= 2.5) step = 2.5;
  else if (normalized <= 5) step = 5;
  else step = 10;
  return Math.max(100, Math.round(step * magnitude));
}

function niceCountAxisMax(maxCount: number): number {
  if (maxCount <= 1) return 2;
  if (maxCount <= 4) return 4;
  if (maxCount <= 5) return 5;
  return Math.ceil(maxCount * 1.2);
}

export const CustomerTabCharts: React.FC<CustomerTabChartsProps> = ({
  isBn,
  segmentSlices,
  topSpenders,
  registrationTrend,
  repeatBuyerCount,
  singleOrderBuyerCount,
  onSelectSegmentSlice,
  onSelectCustomer,
}) => {
  const ct = useChartTheme();
  const [hoveredSliceIdx, setHoveredSliceIdx] = useState<number | null>(null);
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);

  // C1 calculations
  const nonEmptySlices = useMemo(
    () => segmentSlices.filter((s) => s.value > 0),
    [segmentSlices]
  );
  const segmentTotal = useMemo(
    () => nonEmptySlices.reduce((sum, s) => sum + s.value, 0),
    [nonEmptySlices]
  );

  const donutSize = 152;
  const strokeWidth = 20;
  const radius = (donutSize - strokeWidth * 2) / 2 + 4;
  const center = donutSize / 2;
  const circumference = 2 * Math.PI * radius;

  const computedDonutSlices = useMemo(() => {
    let offsetAcc = 0;
    return nonEmptySlices.map((item, idx) => {
      const pct = segmentTotal > 0 ? item.value / segmentTotal : 0;
      const dashLen = Math.max(0, pct * circumference);
      const offset = offsetAcc;
      offsetAcc += dashLen;
      return {
        ...item,
        idx,
        pctNum: Math.round(pct * 1000) / 10,
        dashArray: `${Math.max(dashLen - 1.5, 0)} ${circumference}`,
        dashOffset: -offset,
      };
    });
  }, [nonEmptySlices, segmentTotal, circumference]);

  const activeDonutSlice =
    hoveredSliceIdx !== null ? computedDonutSlices[hoveredSliceIdx] || null : null;

  // C2 calculations (Top 5 with real ৳ axis + Marigold ONLY for #1)
  const top5 = useMemo(() => topSpenders.slice(0, 5), [topSpenders]);
  const maxSpend = useMemo(
    () => Math.max(0, ...top5.map((t) => t.value)),
    [top5]
  );
  const spendAxisMax = useMemo(
    () => niceCurrencyAxisMax(maxSpend, top5.length),
    [maxSpend, top5.length]
  );
  const spendTicks = useMemo(
    () => [0, Math.round(spendAxisMax / 2), spendAxisMax],
    [spendAxisMax]
  );

  // C3 calculations
  const maxTrendCount = useMemo(
    () => Math.max(0, ...registrationTrend.map((p) => p.count)),
    [registrationTrend]
  );
  const trendAxisMax = useMemo(() => niceCountAxisMax(maxTrendCount), [maxTrendCount]);
  const activeTrendPoint =
    hoveredTrendIdx !== null ? registrationTrend[hoveredTrendIdx] || null : null;

  const totalOrderCustomers = repeatBuyerCount + singleOrderBuyerCount;
  const repeatPct =
    totalOrderCustomers > 0
      ? Math.round((repeatBuyerCount / totalOrderCustomers) * 100)
      : 0;
  const singlePct =
    totalOrderCustomers > 0
      ? Math.max(0, 100 - repeatPct)
      : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* C1: Segment Donut (collapses to plain count line if < 2 non-empty segments) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between min-w-0">
        <div className="flex items-center gap-2.5 mb-3">
          <div className="w-8 h-8 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
            <PieChartIcon className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 truncate">
            {isBn ? 'কাস্টমার সেগমেন্ট বিভাজন' : 'Customer Segments'}
          </h3>
        </div>

        {nonEmptySlices.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            {isBn ? 'এই ফিল্টারে কোনো তথ্য নেই' : 'No data in current filter'}
          </div>
        ) : nonEmptySlices.length < 2 ? (
          /* Collapse strictly to plain count line (no single-slice ring) */
          <div className="my-auto py-4">
            <button
              type="button"
              onClick={() => onSelectSegmentSlice(nonEmptySlices[0].id)}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-slate-50 hover:bg-teal-50/60 border border-slate-200 transition-colors cursor-pointer text-left"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-slate-800 min-w-0 truncate">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: ct.series(nonEmptySlices[0].color) }}
                />
                <span className="truncate">{nonEmptySlices[0].label}</span>
              </span>
              <span className="text-sm font-bold text-[#0F766E] tabular-nums shrink-0">
                {formatCustNum(nonEmptySlices[0].value, isBn)}{' '}
                {isBn ? 'জন' : ''}
              </span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-4 my-auto">
            <div
              className="relative shrink-0"
              style={{ width: donutSize, height: donutSize }}
            >
              <svg
                width={donutSize}
                height={donutSize}
                viewBox={`0 0 ${donutSize} ${donutSize}`}
                className="-rotate-90"
              >
                <circle
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke={ct.trackStroke}
                  strokeWidth={strokeWidth}
                />
                {computedDonutSlices.map((s) => {
                  const isHovered = hoveredSliceIdx === s.idx;
                  return (
                    <circle
                      key={s.id}
                      cx={center}
                      cy={center}
                      r={radius}
                      fill="none"
                      stroke={ct.series(s.color)}
                      strokeWidth={isHovered ? strokeWidth + 3 : strokeWidth}
                      strokeDasharray={s.dashArray}
                      strokeDashoffset={s.dashOffset}
                      strokeLinecap="butt"
                      onMouseEnter={() => setHoveredSliceIdx(s.idx)}
                      onMouseLeave={() => setHoveredSliceIdx(null)}
                      onClick={() => onSelectSegmentSlice(s.id)}
                      className="cursor-pointer transition-all duration-200"
                      style={{
                        opacity:
                          hoveredSliceIdx !== null && !isHovered ? 0.45 : 1,
                      }}
                    />
                  );
                })}
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
                <span className="text-[10px] font-medium text-slate-500 truncate max-w-[84px]">
                  {activeDonutSlice
                    ? activeDonutSlice.label
                    : isBn
                    ? 'মোট'
                    : 'Total'}
                </span>
                <span className="text-base font-bold text-slate-900 tabular-nums leading-tight">
                  {activeDonutSlice
                    ? formatCustNum(activeDonutSlice.value, isBn)
                    : formatCustNum(segmentTotal, isBn)}
                </span>
                {activeDonutSlice && (
                  <span className="text-[10px] font-semibold text-[#0F766E] tabular-nums">
                    {formatCustNum(Math.round(activeDonutSlice.pctNum), isBn)}%
                  </span>
                )}
              </div>
            </div>

            <div className="w-full flex-1 space-y-1.5 min-w-0">
              {computedDonutSlices.map((s) => {
                const isHovered = hoveredSliceIdx === s.idx;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onMouseEnter={() => setHoveredSliceIdx(s.idx)}
                    onMouseLeave={() => setHoveredSliceIdx(null)}
                    onClick={() => onSelectSegmentSlice(s.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                      isHovered ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: ct.series(s.color) }}
                      />
                      <span className="font-medium text-slate-700 truncate">
                        {s.label}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0 tabular-nums">
                      <span className="font-bold text-slate-900">
                        {formatCustNum(s.value, isBn)}
                      </span>
                      <span className="text-[11px] text-slate-500 w-9 text-right">
                        {formatCustNum(Math.round(s.pctNum), isBn)}%
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* C2: Top 5 Spenders Horizontal Bar Chart (Marigold ONLY #1, scaled to ৳ axis) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between min-w-0">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-[#F2A007] flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 truncate">
              {isBn ? 'শীর্ষ কাস্টমার' : 'Top Customers'}
            </h3>
          </div>
          {hoveredBarIdx !== null && top5[hoveredBarIdx] && (
            <span className="text-[11px] font-semibold text-[#0F766E] tabular-nums shrink-0 truncate max-w-[140px]">
              {formatCustTaka(top5[hoveredBarIdx].value, isBn)}
            </span>
          )}
        </div>

        {top5.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            {isBn ? 'কোনো ক্রয়ের তথ্য নেই' : 'No spend records in current filter'}
          </div>
        ) : (
          <div className="space-y-2.5 my-auto">
            {top5.map((item, idx) => {
              const barPct = Math.min(
                100,
                Math.max(4, (item.value / spendAxisMax) * 100)
              );
              const barColor = ct.series(
                idx === 0 ? CUSTOMERS_PALETTE.marigold : CUSTOMERS_PALETTE.teal
              );
              const isHovered = hoveredBarIdx === idx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setHoveredBarIdx(idx)}
                  onMouseLeave={() => setHoveredBarIdx(null)}
                  onClick={() => onSelectCustomer(item.id)}
                  className={`w-full text-left p-1.5 rounded-xl transition-colors cursor-pointer ${
                    isHovered ? 'bg-slate-50' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs mb-1">
                    <span className="font-semibold text-slate-800 truncate flex items-center gap-1.5 min-w-0">
                      <span
                        className="inline-flex items-center justify-center w-4 h-4 rounded-md text-[10px] font-bold text-white shrink-0"
                        style={{ backgroundColor: barColor }}
                      >
                        {formatCustNum(idx + 1, isBn)}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums shrink-0">
                      {formatCustTaka(item.value, isBn)}{' '}
                      <span className="text-[10.5px] font-medium text-slate-500">
                        ({formatCustNum(item.ordersCount, isBn)} {isBn ? 'টি' : 'ord'})
                      </span>
                    </span>
                  </div>

                  <div className="relative w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    {/* Vertical axis guide lines at 50% and 100% */}
                    <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-200/80 pointer-events-none" />
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${barPct}%`,
                        backgroundColor: barColor,
                        opacity:
                          hoveredBarIdx !== null && !isHovered ? 0.65 : 1,
                      }}
                    />
                  </div>
                </button>
              );
            })}

            {/* Scaled Real ৳ Axis */}
            <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-[10px] font-medium text-slate-400 tabular-nums">
              <span>{formatCustTaka(spendTicks[0], isBn)}</span>
              <span>{formatCustTaka(spendTicks[1], isBn)}</span>
              <span>{formatCustTaka(spendTicks[2], isBn)}</span>
            </div>
          </div>
        )}
      </div>

      {/* C3: Registrations Trend + Repeat Buyer Compact Display */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between min-w-0 gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 truncate">
              {isBn ? 'নিবন্ধন প্রবণতা' : 'Registrations Trend'}
            </h3>
          </div>
          {activeTrendPoint && (
            <span className="text-[11px] font-semibold text-[#0F766E] tabular-nums shrink-0">
              {activeTrendPoint.label}: {formatCustNum(activeTrendPoint.count, isBn)}
            </span>
          )}
        </div>

        {registrationTrend.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400">
            {isBn ? 'তারিখভিত্তিক নিবন্ধন তথ্য নেই' : 'No dated registrations in scope'}
          </div>
        ) : (
          <div className="pt-1">
            <div className="relative h-28 flex items-end gap-1.5 border-b border-l border-slate-200 pl-6 pr-1 pb-1">
              {/* Y-Axis Labels */}
              <div className="absolute left-0 top-0 bottom-1 flex flex-col justify-between text-[9.5px] font-medium text-slate-400 tabular-nums pointer-events-none">
                <span>{formatCustNum(trendAxisMax, isBn)}</span>
                <span>{formatCustNum(Math.round(trendAxisMax / 2), isBn)}</span>
                <span>{formatCustNum(0, isBn)}</span>
              </div>

              {/* Dashed Horizontal Guide Lines */}
              <div className="absolute left-6 right-0 top-0 bottom-1 pointer-events-none flex flex-col justify-between">
                <div className="border-t border-dashed border-slate-100 w-full" />
                <div className="border-t border-dashed border-slate-100 w-full" />
                <div className="w-full" />
              </div>

              {registrationTrend.map((pt, idx) => {
                const hPct =
                  pt.count > 0
                    ? Math.min(100, Math.max(8, (pt.count / trendAxisMax) * 100))
                    : 0;
                const isHovered = hoveredTrendIdx === idx;
                return (
                  <div
                    key={pt.key}
                    onMouseEnter={() => setHoveredTrendIdx(idx)}
                    onMouseLeave={() => setHoveredTrendIdx(null)}
                    className="relative z-10 flex-1 h-full flex flex-col items-center justify-end group cursor-pointer"
                  >
                    <span className="text-[9.5px] font-bold text-[#0F766E] tabular-nums mb-0.5">
                      {formatCustNum(pt.count, isBn)}
                    </span>
                    <div
                      className="w-full max-w-[22px] rounded-t-md transition-all duration-200"
                      style={{
                        height: `${hPct}%`,
                        backgroundColor: ct.series(CUSTOMERS_PALETTE.teal),
                        opacity:
                          hoveredTrendIdx !== null && !isHovered ? 0.55 : 1,
                      }}
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex items-start gap-1.5 pl-6 pr-1 pt-1">
              {registrationTrend.map((pt, idx) => (
                <div
                  key={`${pt.key}-lbl-${idx}`}
                  className="flex-1 text-center text-[9.5px] font-medium text-slate-500 truncate"
                  title={pt.label}
                >
                  {pt.label}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Repeat Buyer Compact Display */}
        <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-slate-800 tabular-nums">
            <Repeat className="w-3.5 h-3.5 text-[#0F766E]" />
            <span>
              {isBn
                ? `একাধিক অর্ডার করেছেন ${formatCustNum(repeatBuyerCount, true)} জন (${formatCustNum(repeatPct, true)}%)`
                : `Repeat: ${repeatBuyerCount} (${repeatPct}%)`}
            </span>
          </span>
          <span className="text-slate-600 font-medium tabular-nums">
            {isBn
              ? `একবার অর্ডার করেছেন ${formatCustNum(singleOrderBuyerCount, true)} জন (${formatCustNum(singlePct, true)}%)`
              : `Single: ${singleOrderBuyerCount} (${singlePct}%)`}
          </span>
        </div>
      </div>
    </div>
  );
};
