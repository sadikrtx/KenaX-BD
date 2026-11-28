import React, { useState } from 'react';
import { CreditCard, Layers, MapPin, TrendingUp } from 'lucide-react';
import {
  formatDashboardNumber,
  formatDashboardTaka,
  formatCompactDashboardTaka,
  toBanglaDigits,
} from '../../utils/dashboardOverviewHelpers';
import type {
  ReportCategoryRow,
  ReportDailyTrendPoint,
  ReportPaymentGatewayRow,
} from '../../utils/reportAnalyticsEngine';
import { useChartTheme } from '../../utils/chartTheme';

export const REPORT_PALETTE = {
  teal: '#0F766E',
  tealDark: '#115E59',
  tealMid: '#14B8A6',
  marigold: '#F2A007',
  marigoldDark: '#B46900',
  slate: '#334155',
  slateMuted: '#64748B',
  slateLight: '#CBD5E1',
  ivory: '#FFF9EC',
  border: '#EAE0C8',
} as const;

export function formatReportTaka(val: number): string {
  return formatDashboardTaka(val, true);
}

export function formatReportCount(val: number): string {
  return formatDashboardNumber(val, true);
}

export function formatCompactTaka(val: number): string {
  return formatCompactDashboardTaka(val, true);
}

function computeNiceRevMax(v: number): number {
  if (v <= 0) return 1000;
  if (v <= 200) return Math.ceil(v / 50) * 50 || 200;
  const magnitude = Math.pow(10, Math.floor(Math.log10(v)));
  const normalized = v / magnitude;
  const step =
    normalized <= 1.2 ? 1.2 : normalized <= 2 ? 2 : normalized <= 4 ? 4 : normalized <= 6 ? 6 : 10;
  return Math.ceil(step * magnitude);
}

function computeNiceOrderMax(maxOrd: number): number {
  if (maxOrd <= 0) return 4;
  if (maxOrd <= 3) return 3;
  if (maxOrd <= 6) return 6;
  if (maxOrd <= 12) return Math.ceil(maxOrd / 3) * 3;
  return Math.ceil(maxOrd / 4) * 4;
}

/* ============================================================================
 * F4. Dual-Axis Daily Trend Line Chart (Revenue ৳ Left + Orders Count Right)
 *     Independent scaled Y-axes so small order counts never flatten out.
 * ========================================================================== */
interface ReportDailyRevenueChartProps {
  title?: string;
  data: ReportDailyTrendPoint[];
  emptyText?: string;
}

export const ReportDailyRevenueChart: React.FC<ReportDailyRevenueChartProps> = ({
  title = 'দৈনিক বিক্রয় ও অর্ডার ট্রেন্ড',
  data,
  emptyText = 'এই সময়ে কোনো ডেটা নেই',
}) => {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const ct = useChartTheme();
  const hasData = data.length > 0 && data.some((d) => d.revenue > 0 || d.orders > 0);

  const maxRev = Math.max(0, ...data.map((d) => d.revenue));
  const maxOrd = Math.max(0, ...data.map((d) => d.orders));
  const niceRevMax = computeNiceRevMax(maxRev);
  const niceOrdMax = computeNiceOrderMax(maxOrd);

  const revTicks = [niceRevMax, Math.round(niceRevMax * 0.66), Math.round(niceRevMax * 0.33), 0];
  const ordTicks = [
    niceOrdMax,
    Math.round((niceOrdMax * 2) / 3),
    Math.round(niceOrdMax / 3),
    0,
  ];

  // SVG coordinate system
  const svgW = 560;
  const svgH = 210;
  const padL = 12;
  const padR = 12;
  const padT = 16;
  const padB = 14;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const isSinglePoint = data.length === 1;
  const getX = (idx: number) => {
    if (isSinglePoint) return padL + plotW / 2;
    return padL + (idx / Math.max(1, data.length - 1)) * plotW;
  };
  const getRevY = (rev: number) => padT + plotH - (Math.max(0, rev) / niceRevMax) * plotH;
  const getOrdY = (ord: number) => padT + plotH - (Math.max(0, ord) / niceOrdMax) * plotH;

  const revPoints = data.map((d, idx) => ({ x: getX(idx), y: getRevY(d.revenue), d }));
  const ordPoints = data.map((d, idx) => ({ x: getX(idx), y: getOrdY(d.orders), d }));

  const revPolyline = revPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const ordPolyline = ordPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const revAreaPath =
    revPoints.length > 1
      ? `M ${revPoints[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${revPoints
          .map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' L ')} L ${revPoints[revPoints.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const activePoint = activeIdx !== null ? data[activeIdx] : isSinglePoint ? data[0] : null;
  const xLabelStep = data.length <= 7 ? 1 : data.length <= 14 ? 2 : Math.ceil(data.length / 7);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <TrendingUp className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">{title}</h3>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#0F766E] inline-block" />
            <span>বিক্রয় (৳)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#F2A007] inline-block" />
            <span>অর্ডার সংখ্যা</span>
          </span>
        </div>
      </div>

      {!hasData ? (
        <div className="py-10 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/40 border border-dashed border-[#E6DAC0] dark:border-slate-700 my-auto">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{emptyText}</p>
        </div>
      ) : (
        <div className="w-full min-w-0 flex-1 flex flex-col justify-between">
          {/* Interactive Readout / Tooltip Bar */}
          <div className="mb-2 px-3 py-1.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums min-h-[30px]">
            {activePoint ? (
              <>
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  {activePoint.fullLabel}
                </span>
                <div className="flex items-center gap-3 font-bold">
                  <span className="text-[#0F766E] dark:text-teal-400">
                    বিক্রয়: {formatReportTaka(activePoint.revenue)}
                  </span>
                  <span className="text-[#B46900] dark:text-[#F2A007]">
                    অর্ডার: {formatReportCount(activePoint.orders)}টি
                  </span>
                </div>
              </>
            ) : (
              <>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  বিন্দুতে ট্যাপ/হোভার করে দিনের বিস্তারিত দেখুন
                </span>
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  সর্বোচ্চ: {formatReportTaka(maxRev)} · {formatReportCount(maxOrd)}টি অর্ডার
                </span>
              </>
            )}
          </div>

          {/* Dual Y-Axis Line Chart */}
          <div className="flex items-stretch gap-1.5 sm:gap-2 min-w-0">
            {/* Left Y-Axis: Revenue (৳) */}
            <div className="flex flex-col justify-between h-44 py-2 text-[10px] font-semibold text-[#0F766E] dark:text-teal-400 tabular-nums text-right shrink-0 select-none">
              {revTicks.map((tick, idx) => (
                <span key={idx} className="leading-none">
                  {formatCompactTaka(tick)}
                </span>
              ))}
            </div>

            {/* Plot Area */}
            <div className="flex-1 min-w-0">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="w-full h-44 overflow-visible"
                role="img"
                aria-label={title}
              >
                {/* Horizontal gridlines */}
                {[0, 1, 2, 3].map((step) => {
                  const y = padT + (step / 3) * plotH;
                  return (
                    <line
                      key={step}
                      x1={padL}
                      x2={svgW - padR}
                      y1={y}
                      y2={y}
                      stroke={
                        step === 3
                          ? ct.isDark
                            ? ct.axisStroke
                            : '#DFD3B8'
                          : ct.isDark
                          ? ct.gridStroke
                          : '#EFE7D5'
                      }
                      strokeDasharray={step === 3 ? undefined : '4 4'}
                      strokeWidth="1"
                    />
                  );
                })}

                {/* Revenue subtle area fill */}
                {revAreaPath && (
                  <path d={revAreaPath} fill={ct.teal} fillOpacity={ct.isDark ? '0.14' : '0.08'} />
                )}

                {/* Revenue line (Left Y-axis) */}
                {revPoints.length > 1 && (
                  <polyline
                    fill="none"
                    stroke={ct.teal}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={revPolyline}
                  />
                )}

                {/* Orders line (Right Y-axis — independently scaled!) */}
                {ordPoints.length > 1 && (
                  <polyline
                    fill="none"
                    stroke={ct.marigold}
                    strokeWidth="2.25"
                    strokeDasharray="5 3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={ordPolyline}
                  />
                )}

                {/* Interactive hover vertical guide + dual markers */}
                {data.map((pt, idx) => {
                  const rx = revPoints[idx].x;
                  const ry = revPoints[idx].y;
                  const oy = ordPoints[idx].y;
                  const isActive = activeIdx === idx || isSinglePoint;
                  const hitW = Math.max(18, plotW / Math.max(1, data.length));
                  return (
                    <g
                      key={pt.dateKey}
                      className="cursor-pointer"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onMouseLeave={() => setActiveIdx(null)}
                      onClick={() => setActiveIdx(activeIdx === idx ? null : idx)}
                    >
                      {isActive && (
                        <line
                          x1={rx}
                          x2={rx}
                          y1={padT}
                          y2={padT + plotH}
                          stroke="#94A3B8"
                          strokeDasharray="3 3"
                          strokeWidth="1"
                        />
                      )}
                      <circle
                        cx={rx}
                        cy={ry}
                        r={isActive ? 5.5 : 3.5}
                        fill={ct.teal}
                        stroke={ct.dotHaloStroke}
                        strokeWidth="1.5"
                      />
                      <circle
                        cx={rx}
                        cy={oy}
                        r={isActive ? 5 : 3}
                        fill={ct.marigold}
                        stroke={ct.dotHaloStroke}
                        strokeWidth="1.5"
                      />
                      {/* Transparent hit target */}
                      <rect
                        x={rx - hitW / 2}
                        y={padT}
                        width={hitW}
                        height={plotH}
                        fill="transparent"
                      />
                    </g>
                  );
                })}
              </svg>

              {/* X-Axis Dates */}
              <div className="flex items-center justify-between px-1 pt-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                {isSinglePoint ? (
                  <span className="mx-auto text-[#0F766E] dark:text-teal-400">{data[0].label}</span>
                ) : (
                  data.map((pt, idx) => {
                    const show = idx === 0 || idx === data.length - 1 || idx % xLabelStep === 0;
                    if (!show) return null;
                    return (
                      <span
                        key={pt.dateKey}
                        className={
                          activeIdx === idx
                            ? 'text-[#0F766E] dark:text-teal-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {pt.label}
                      </span>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Y-Axis: Orders Count (Independent scale!) */}
            <div className="flex flex-col justify-between h-44 py-2 text-[10px] font-semibold text-[#B46900] dark:text-[#F2A007] tabular-nums text-left shrink-0 select-none">
              {ordTicks.map((tick, idx) => (
                <span key={idx} className="leading-none">
                  {formatReportCount(tick)}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * F3. Category Breakdown Card
 *     - Single category => crisp horizontal bar (NO Donut!)
 *     - 2+ categories => Donut + right-side legend (no horizontal scroll)
 *     - Zero "General" — uses real Product taxonomy ("ক্যাটাগরি নেই" fallback)
 * ========================================================================== */
interface ReportCategoryShareCardProps {
  title?: string;
  categories: ReportCategoryRow[];
  emptyText?: string;
}

export const ReportCategoryShareCard: React.FC<ReportCategoryShareCardProps> = ({
  title = 'ক্যাটাগরি অনুযায়ী বিক্রয়',
  categories,
  emptyText = 'এই সময়ে কোনো ডেটা নেই',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const ct = useChartTheme();
  const nonZero = categories.filter((c) => c.revenue > 0);
  const totalRevenue = nonZero.reduce((s, c) => s + c.revenue, 0);

  const radius = 50;
  const strokeWidth = 17;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  const segments = nonZero.map((cat) => {
    const shareRatio = totalRevenue > 0 ? cat.revenue / totalRevenue : 0;
    const dashLen = Math.min(1, shareRatio) * circumference;
    const seg = {
      ...cat,
      dashArray: `${Math.max(0, dashLen - 1.5)} ${circumference}`,
      dashOffset: -cumulative,
    };
    cumulative += dashLen;
    return seg;
  });

  const activeSeg = hoveredIdx !== null ? segments[hoveredIdx] : null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">{title}</h3>
        </div>
        {nonZero.length > 0 && (
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            {formatReportCount(nonZero.length)}টি ক্যাটাগরি
          </span>
        )}
      </div>

      {nonZero.length === 0 ? (
        <div className="py-10 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/40 border border-dashed border-[#E6DAC0] dark:border-slate-700 my-auto">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{emptyText}</p>
        </div>
      ) : nonZero.length === 1 ? (
        /* Single Category: horizontal bar instead of Donut */
        <div className="flex-1 flex flex-col justify-center">
          <div className="p-4 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
              <div className="min-w-0">
                <span className="text-xs font-extrabold text-[#0F766E] dark:text-teal-400 block">
                  {segments[0].name}
                </span>
                <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {formatReportTaka(segments[0].revenue)}
                </p>
              </div>
              <div className="text-left sm:text-right">
                <span className="text-lg font-extrabold text-[#0F766E] dark:text-teal-400 block">
                  {toBanglaDigits(segments[0].sharePct)}%
                </span>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {formatReportCount(segments[0].unitsSold)}টি পণ্য ·{' '}
                  {formatReportCount(segments[0].ordersCount)}টি অর্ডার
                </span>
              </div>
            </div>
            <div className="w-full h-2.5 rounded-full bg-[#EAE0C8] dark:bg-slate-700 overflow-hidden">
              <div className="h-full bg-[#0F766E] rounded-full" style={{ width: '100%' }} />
            </div>
          </div>
        </div>
      ) : (
        /* 2+ Categories: Donut + Side Legend */
        <div className="flex flex-col sm:flex-row items-center gap-4 min-w-0 flex-1">
          <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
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
                    key={seg.name}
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
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-3 text-center tabular-nums">
              <span className="text-sm font-extrabold text-slate-900 dark:text-white leading-tight">
                {activeSeg ? formatCompactTaka(activeSeg.revenue) : formatCompactTaka(totalRevenue)}
              </span>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[80px]">
                {activeSeg ? `${toBanglaDigits(activeSeg.sharePct)}%` : 'নিট বিক্রয়'}
              </span>
            </div>
          </div>

          <div className="flex-1 w-full min-w-0 space-y-1.5">
            {segments.map((seg, idx) => {
              const isHovered = hoveredIdx === idx;
              return (
                <div
                  key={seg.name}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className={`p-2 rounded-lg border transition-colors ${
                    isHovered
                      ? 'bg-[#FFF9EC] dark:bg-slate-800 border-[#0F766E]/40'
                      : 'bg-[#FFF9EC]/50 dark:bg-slate-800/40 border-[#EAE0C8] dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-2 min-w-0 font-bold text-slate-800 dark:text-slate-100">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: ct.series(seg.color) }}
                      />
                      <span className="truncate">{seg.name}</span>
                    </span>
                    <span className="font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
                      {formatReportTaka(seg.revenue)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    <span>{formatReportCount(seg.unitsSold)}টি পণ্য</span>
                    <span className="font-bold text-[#0F766E] dark:text-teal-400">
                      {toBanglaDigits(seg.sharePct)}% অংশ
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * F2 & F7. Compact Two-Item Split Card
 *     - Used separately for: (1) আদায় বনাম বাকি  (2) ঢাকার ভিতরে বনাম বাইরে
 *     - Collapses zero sides cleanly to a compact 1-line Bangla note (F7)
 * ========================================================================== */
export interface SplitBarItem {
  id: string;
  label: string;
  value: number;
  count: number;
  sharePct: number;
  color: string;
  emptyLineText?: string;
}

interface ReportSplitCardProps {
  title: string;
  icon: 'payment' | 'region';
  items: SplitBarItem[];
  totalAmount: number;
  emptyText?: string;
}

export const ReportSplitCard: React.FC<ReportSplitCardProps> = ({
  title,
  icon,
  items,
  totalAmount,
  emptyText = 'এই সময়ে কোনো ডেটা নেই',
}) => {
  const ct = useChartTheme();
  const activeItems = items.filter((i) => i.value > 0 || i.count > 0);
  const zeroItems = items.filter((i) => i.value <= 0 && i.count <= 0);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          {icon === 'region' ? (
            <MapPin className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          ) : (
            <CreditCard className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          )}
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">{title}</h3>
        </div>
        <span className="text-xs font-extrabold text-[#0F766E] dark:text-teal-400 tabular-nums shrink-0">
          মোট: {formatReportTaka(totalAmount)}
        </span>
      </div>

      {activeItems.length === 0 ? (
        <div className="py-8 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/40 border border-dashed border-[#E6DAC0] dark:border-slate-700 my-auto">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{emptyText}</p>
        </div>
      ) : (
        <div className="space-y-3 flex-1 flex flex-col justify-center">
          {activeItems.map((item) => (
            <div
              key={item.id}
              className="p-3 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 space-y-2 tabular-nums"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-900 dark:text-white">{item.label}</span>
                <span className="font-extrabold text-slate-900 dark:text-white">
                  {formatReportTaka(item.value)}{' '}
                  <span className="font-semibold text-slate-500 dark:text-slate-400">
                    ({formatReportCount(item.count)}টি · {toBanglaDigits(item.sharePct)}%)
                  </span>
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-[#EAE0C8] dark:bg-slate-700 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(4, item.sharePct)}%`,
                    backgroundColor: ct.series(item.color),
                  }}
                />
              </div>
            </div>
          ))}

          {zeroItems.length > 0 && (
            <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70 text-[11px] font-medium text-slate-500 dark:text-slate-400 space-y-0.5">
              {zeroItems.map((zi) => (
                <p key={zi.id}>{zi.emptyLineText || `${zi.label}: এই সময়ে কোনো লেনদেন নেই`}</p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * F7. Payment Gateway Breakdown Card
 *     - Bars ONLY for active gateways (count > 0)
 *     - Zero gateways collapsed to a compact 1-line Bangla note
 * ========================================================================== */
interface ReportPaymentGatewayCardProps {
  title?: string;
  gateways: ReportPaymentGatewayRow[];
  totalOrders: number;
  emptyText?: string;
}

export const ReportPaymentGatewayCard: React.FC<ReportPaymentGatewayCardProps> = ({
  title = 'পেমেন্ট মাধ্যম অনুযায়ী বিভাজন',
  gateways,
  totalOrders,
  emptyText = 'এই সময়ে কোনো ডেটা নেই',
}) => {
  const ct = useChartTheme();
  const activeGateways = gateways.filter((g) => g.isActive);
  const zeroGateways = gateways.filter((g) => !g.isActive);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0 h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <CreditCard className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">{title}</h3>
        </div>
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
          {formatReportCount(totalOrders)}টি সক্রিয় অর্ডার
        </span>
      </div>

      {activeGateways.length === 0 ? (
        <div className="py-8 px-4 text-center rounded-xl bg-[#FFF9EC] dark:bg-slate-800/40 border border-dashed border-[#E6DAC0] dark:border-slate-700 my-auto">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{emptyText}</p>
        </div>
      ) : (
        <div className="space-y-2.5 flex-1 flex flex-col justify-center">
          {activeGateways.map((gw) => (
            <div
              key={gw.key}
              className="p-3 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 space-y-2 tabular-nums"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                <span className="text-slate-900 dark:text-white">{gw.labelBn}</span>
                <span className="text-[#0F766E] dark:text-teal-400">
                  {formatReportTaka(gw.revenue)}{' '}
                  <span className="font-semibold text-slate-500 dark:text-slate-400">
                    ({formatReportCount(gw.count)}টি · {toBanglaDigits(gw.sharePct)}%)
                  </span>
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-[#EAE0C8] dark:bg-slate-700 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(4, gw.sharePct)}%`,
                    backgroundColor: ct.series(gw.color),
                  }}
                />
              </div>
            </div>
          ))}

          {zeroGateways.length > 0 && (
            <p className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {zeroGateways.map((g) => g.labelBn).join(', ')}: এই সময়ে কোনো লেনদেন নেই
            </p>
          )}
        </div>
      )}
    </div>
  );
};
