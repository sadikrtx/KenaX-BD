import React, { useState } from 'react';
import { BarChart3, PieChart as PieChartIcon, Star, TrendingUp, ChevronDown, ChevronUp, ExternalLink } from 'lucide-react';
import type { Product } from '../../../types';
import {
  formatBnDecimal,
  formatBnNumber,
  getReviewStatusMeta,
  type ProductReviewAnalyticsRow,
  type ReviewAnalyticsSummary,
  type ReviewStatus,
} from './reviewUtils';
import { useChartTheme } from '../../../utils/chartTheme';

interface ReviewsAnalyticsProps {
  analytics: ReviewAnalyticsSummary;
  activeStatusFilter: string;
  onSelectStatusFilter: (status: ReviewStatus | 'all') => void;
  onSelectProductFilter: (productId: string) => void;
  onOpenProduct?: (product: Product) => void;
  isBn?: boolean;
}

const ALL_STATUSES: ReviewStatus[] = ['approved', 'pending', 'hidden', 'rejected'];

export const ReviewsAnalytics: React.FC<ReviewsAnalyticsProps> = ({
  analytics,
  activeStatusFilter,
  onSelectStatusFilter,
  onSelectProductFilter,
  onOpenProduct,
  isBn = true,
}) => {
  const ct = useChartTheme();
  const [isOpen, setIsOpen] = useState(true);
  const [hoveredSlice, setHoveredSlice] = useState<ReviewStatus | null>(null);
  const [showAllProducts, setShowAllProducts] = useState(false);

  const nonZeroStatuses = ALL_STATUSES.filter((st) => analytics.statusCounts[st] > 0);
  const showDonut = nonZeroStatuses.length > 1;
  const maxProductReviews = Math.max(1, ...analytics.productRows.map((p) => p.reviewCount));
  const maxMonthlyCount = Math.max(1, ...analytics.monthlyTrend.map((m) => m.count));
  const visibleProductRows: ProductReviewAnalyticsRow[] = showAllProducts
    ? analytics.productRows
    : analytics.productRows.slice(0, 14);

  // Build SVG Donut geometry only when >= 2 non-zero statuses exist (C1 rule)
  const donutSize = 152;
  const strokeWidth = 20;
  const radius = (donutSize - strokeWidth * 2) / 2 + 4;
  const center = donutSize / 2;
  const circumference = 2 * Math.PI * radius;

  let runningOffset = 0;
  const donutSlices = nonZeroStatuses.map((status) => {
    const count = analytics.statusCounts[status];
    const ratio = analytics.totalCount > 0 ? count / analytics.totalCount : 0;
    const dashLen = Math.max(0, ratio * circumference);
    const offset = runningOffset;
    runningOffset += dashLen;
    const meta = getReviewStatusMeta(status, isBn);
    return {
      status,
      label: meta.label,
      color: meta.chartColor,
      count,
      pct: Math.round(ratio * 100),
      dashArray: `${Math.max(dashLen - 1.5, 0)} ${circumference}`,
      dashOffset: -offset,
    };
  });

  const hoveredSliceData = hoveredSlice ? donutSlices.find((s) => s.status === hoveredSlice) || null : null;

  return (
    <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
      {/* Compact Header — Fix 7 & (E): short single heading, NO subtitles */}
      <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
            {isBn ? 'বিশ্লেষণ' : 'Analytics'}
          </h2>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Fix 1: Headline Average Rating + Total Count (lives in header, not repeated on chart cards) */}
          <div className="flex items-center gap-4 text-xs sm:text-sm">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">{isBn ? 'মোট রিভিউ:' : 'Total:'}</span>
              <span className="font-bold text-slate-900 tabular-nums">
                {formatBnNumber(analytics.totalCount)}
              </span>
            </div>
            <span className="h-3.5 w-px bg-slate-200" aria-hidden="true" />
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">{isBn ? 'গড় রেটিং:' : 'Avg Rating:'}</span>
              {analytics.avgRating !== null ? (
                <span className="inline-flex items-center gap-1 font-bold text-slate-900 tabular-nums">
                  <Star className="w-3.5 h-3.5 text-[#F2A007] fill-[#F2A007]" />
                  <span>{formatBnDecimal(analytics.avgRating, 1)}</span>
                </span>
              ) : (
                <span className="font-semibold text-slate-400">
                  {isBn ? 'কোনো তথ্য নেই' : 'No data'}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
            aria-expanded={isOpen}
          >
            <span>{isOpen ? (isBn ? 'সংকুচিত করুন' : 'Collapse') : (isBn ? 'দেখুন' : 'Expand')}</span>
            {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="p-4 sm:p-5 space-y-4">
          {/* Row 1: C1 (Status Donut) + C2 (Star Distribution) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* C1: রিভিউ মডারেশন স্ট্যাটাস */}
            <div className="rounded-xl border border-slate-200 p-4 flex flex-col justify-between bg-white">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <PieChartIcon className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>{isBn ? 'রিভিউ মডারেশন স্ট্যাটাস' : 'Review Moderation Status'}</span>
                </h3>
                {activeStatusFilter !== 'all' && ALL_STATUSES.includes(activeStatusFilter as ReviewStatus) && (
                  <button
                    type="button"
                    onClick={() => onSelectStatusFilter('all')}
                    className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    {isBn ? 'ফিল্টার সরান' : 'Clear'}
                  </button>
                )}
              </div>

              {analytics.totalCount === 0 ? (
                <div className="space-y-3 py-2">
                  <p className="text-xs text-slate-500 bg-[#FFF9EC] border border-slate-200 rounded-lg px-3 py-2.5 text-center">
                    {isBn ? 'এখনো কোনো রিভিউ জমা পড়েনি (মোট: ০)' : 'No reviews submitted yet (Total: 0)'}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {ALL_STATUSES.map((status) => {
                      const meta = getReviewStatusMeta(status, isBn);
                      return (
                        <div
                          key={status}
                          className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-100 bg-slate-50/70 text-xs"
                        >
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: meta.dotColor }} />
                            <span className="text-slate-700 font-medium truncate">{meta.label}</span>
                          </span>
                          <span className="font-bold text-slate-900 tabular-nums">{formatBnNumber(0)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : !showDonut ? (
                /* C1 Rule: When only ONE status is non-zero, collapse donut to plain status summary line */
                <div className="space-y-3 py-2">
                  {(() => {
                    const onlyStatus = nonZeroStatuses[0];
                    const meta = getReviewStatusMeta(onlyStatus, isBn);
                    const count = analytics.statusCounts[onlyStatus];
                    return (
                      <button
                        type="button"
                        onClick={() => onSelectStatusFilter(activeStatusFilter === onlyStatus ? 'all' : onlyStatus)}
                        className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border border-slate-200 bg-[#FFF9EC] hover:border-[#0F766E]/40 text-left transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: meta.dotColor }} />
                          <span className="text-xs sm:text-sm font-bold text-slate-900">
                            {isBn
                              ? `সকল ${formatBnNumber(count)}টি রিভিউ বর্তমানে "${meta.label}" স্ট্যাটাসে রয়েছে`
                              : `All ${count} reviews are currently ${meta.label}`}
                          </span>
                        </div>
                        <span className="text-xs font-bold text-[#0F766E] tabular-nums shrink-0">
                          {formatBnNumber(100)}%
                        </span>
                      </button>
                    );
                  })()}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {ALL_STATUSES.map((status) => {
                      const meta = getReviewStatusMeta(status, isBn);
                      const count = analytics.statusCounts[status];
                      const pct = analytics.totalCount > 0 ? Math.round((count / analytics.totalCount) * 100) : 0;
                      const isActive = activeStatusFilter === status;
                      return (
                        <button
                          key={status}
                          type="button"
                          onClick={() => onSelectStatusFilter(isActive ? 'all' : status)}
                          className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                            isActive
                              ? 'border-[#0F766E] bg-[#0F766E]/5 text-slate-900'
                              : 'border-slate-100 bg-slate-50/70 hover:bg-slate-100 text-slate-700'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: meta.dotColor }} />
                            <span className="font-medium truncate">{meta.label}</span>
                          </span>
                          <span className="font-bold tabular-nums shrink-0">
                            {formatBnNumber(count)} ({formatBnNumber(pct)}%)
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  {/* Interactive SVG Donut (centre total once, slice-click filters) */}
                  <div className="relative shrink-0" style={{ width: donutSize, height: donutSize }}>
                    <svg width={donutSize} height={donutSize} viewBox={`0 0 ${donutSize} ${donutSize}`} className="-rotate-90">
                      <circle
                        cx={center}
                        cy={center}
                        r={radius}
                        fill="none"
                        stroke={ct.trackStroke}
                        strokeWidth={strokeWidth}
                      />
                      {donutSlices.map((s) => {
                        const isHovered = hoveredSlice === s.status || activeStatusFilter === s.status;
                        return (
                          <circle
                            key={s.status}
                            cx={center}
                            cy={center}
                            r={radius}
                            fill="none"
                            stroke={ct.series(s.color)}
                            strokeWidth={isHovered ? strokeWidth + 3 : strokeWidth}
                            strokeDasharray={s.dashArray}
                            strokeDashoffset={s.dashOffset}
                            onMouseEnter={() => setHoveredSlice(s.status)}
                            onMouseLeave={() => setHoveredSlice(null)}
                            onClick={() =>
                              onSelectStatusFilter(activeStatusFilter === s.status ? 'all' : s.status)
                            }
                            className="cursor-pointer transition-all duration-150"
                            style={{
                              opacity:
                                hoveredSlice !== null && hoveredSlice !== s.status ? 0.45 : 1,
                            }}
                          />
                        );
                      })}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
                      <span className="text-[11px] font-medium text-slate-500 truncate max-w-[92px]">
                        {hoveredSliceData ? hoveredSliceData.label : (isBn ? 'মোট' : 'Total')}
                      </span>
                      <span className="text-base font-bold text-slate-900 tabular-nums leading-tight">
                        {formatBnNumber(hoveredSliceData ? hoveredSliceData.count : analytics.totalCount)}
                      </span>
                      {hoveredSliceData && (
                        <span className="text-[10px] font-bold text-[#0F766E] tabular-nums">
                          {formatBnNumber(hoveredSliceData.pct)}%
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Legend — ALWAYS displays all 4 model statuses including zeros */}
                  <div className="w-full flex-1 space-y-1.5">
                    {ALL_STATUSES.map((status) => {
                      const meta = getReviewStatusMeta(status, isBn);
                      const count = analytics.statusCounts[status];
                      const pct = analytics.totalCount > 0 ? Math.round((count / analytics.totalCount) * 100) : 0;
                      const isActive = activeStatusFilter === status;
                      return (
                        <button
                          key={status}
                          type="button"
                          onMouseEnter={() => setHoveredSlice(status)}
                          onMouseLeave={() => setHoveredSlice(null)}
                          onClick={() => onSelectStatusFilter(isActive ? 'all' : status)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#0F766E]/10 border border-[#0F766E]/40 font-semibold'
                              : 'hover:bg-slate-50 border border-transparent'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: meta.dotColor }} />
                            <span className="text-slate-700 font-medium truncate">{meta.label}</span>
                          </span>
                          <span className="tabular-nums shrink-0 text-slate-900 font-semibold">
                            {formatBnNumber(count)}{' '}
                            <span className="text-slate-500 font-normal">({formatBnNumber(pct)}%)</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* C2: রেটিং অনুযায়ী রিভিউ বিতরণ (Deep Teal bars + Marigold ONLY for ★ symbols + Bangla numerals) */}
            <div className="rounded-xl border border-slate-200 p-4 flex flex-col justify-between bg-white">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Star className="w-4 h-4 text-[#F2A007] fill-[#F2A007] shrink-0" />
                  <span>{isBn ? 'রেটিং অনুযায়ী বিতরণ' : 'Rating Distribution'}</span>
                </h3>
                <span className="text-xs font-bold text-slate-800 tabular-nums">
                  {analytics.avgRating !== null
                    ? `${isBn ? 'গড়:' : 'Avg:'} ${formatBnDecimal(analytics.avgRating, 1)} ★`
                    : isBn
                    ? 'গড়: নেই'
                    : 'Avg: —'}
                </span>
              </div>

              <div className="space-y-2.5">
                {analytics.starBreakdown.map((item) => (
                  <div key={item.star} className="flex items-center gap-2.5 text-xs">
                    <div className="w-12 shrink-0 flex items-center gap-1 font-semibold text-slate-700 tabular-nums">
                      <span>{formatBnNumber(item.star)}</span>
                      <span className="text-[#F2A007]" aria-hidden="true">★</span>
                    </div>
                    <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0F766E] dark:bg-teal-500 transition-all duration-300"
                        style={{ width: `${item.count > 0 ? Math.max(4, item.pct) : 0}%` }}
                      />
                    </div>
                    <div className="w-20 shrink-0 text-right tabular-nums text-slate-800 font-semibold">
                      {formatBnNumber(item.count)}{' '}
                      <span className="text-slate-500 font-normal">({formatBnNumber(item.pct)}%)</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Row 2: C3 Part A (Per-Product Review Coverage + R13 Delivery Rate) + C3 Part B (Monthly Trend) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* C3 Part A: পণ্যভিত্তিক রিভিউ (All catalog products incl. ০ + R13 Delivery vs Review) */}
            <div className="xl:col-span-7 rounded-xl border border-slate-200 p-4 bg-white space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <BarChart3 className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>{isBn ? 'পণ্যভিত্তিক রিভিউ ও ডেলিভারি' : 'Reviews & Deliveries by Product'}</span>
                </h3>
                {analytics.productRows.length > 14 && (
                  <button
                    type="button"
                    onClick={() => setShowAllProducts((v) => !v)}
                    className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    {showAllProducts
                      ? (isBn ? 'কম দেখান' : 'Show less')
                      : (isBn
                          ? `সব ${formatBnNumber(analytics.productRows.length)}টি পণ্য দেখুন`
                          : `Show all ${analytics.productRows.length}`)}
                  </button>
                )}
              </div>

              {visibleProductRows.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  {isBn ? 'ক্যাটালগে কোনো পণ্য নেই' : 'No catalog products found'}
                </p>
              ) : (
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {visibleProductRows.map((row) => {
                    const widthPct =
                      row.reviewCount > 0 ? Math.max(4, Math.round((row.reviewCount / maxProductReviews) * 100)) : 0;
                    return (
                      <div
                        key={row.productId}
                        className="p-2 rounded-lg border border-slate-100 hover:border-slate-200 hover:bg-slate-50/70 transition-colors space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => onSelectProductFilter(row.productId)}
                              className="font-semibold text-slate-800 hover:text-[#0F766E] truncate text-left cursor-pointer"
                              title={row.productName}
                            >
                              {row.productName}
                            </button>
                            {row.productObj && onOpenProduct && (
                              <button
                                type="button"
                                onClick={() => onOpenProduct(row.productObj!)}
                                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#0F766E] hover:underline shrink-0 cursor-pointer"
                                title={isBn ? 'পণ্য দেখুন' : 'Open product'}
                              >
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                            {row.avgRating !== null && (
                              <span className="inline-flex items-center gap-0.5 font-semibold text-slate-700">
                                <span className="text-[#F2A007]">★</span>
                                <span>{formatBnDecimal(row.avgRating, 1)}</span>
                              </span>
                            )}
                            <span className="text-[11px] font-medium text-slate-600">
                              {analytics.ordersAvailable
                                ? isBn
                                  ? `${formatBnNumber(row.deliveredOrderCount)}টি ডেলিভারি · ${formatBnNumber(row.reviewCount)}টি রিভিউ`
                                  : `${row.deliveredOrderCount} delivered · ${row.reviewCount} reviews`
                                : isBn
                                ? `${formatBnNumber(row.reviewCount)}টি রিভিউ`
                                : `${row.reviewCount} reviews`}
                            </span>
                          </div>
                        </div>

                        <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0F766E] dark:bg-teal-500 transition-all duration-300"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* C3 Part B: মাসভিত্তিক রেটিং ও রিভিউ প্রবণতা */}
            <div className="xl:col-span-5 rounded-xl border border-slate-200 p-4 bg-white flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>{isBn ? 'মাসভিত্তিক রিভিউ ও গড় রেটিং' : 'Monthly Reviews & Avg Rating'}</span>
                </h3>
              </div>

              {analytics.monthlyTrend.length === 0 ? (
                <div className="py-10 px-4 rounded-xl bg-[#FFF9EC] border border-slate-200 text-center space-y-1">
                  <p className="text-xs font-semibold text-slate-700">
                    {isBn ? 'মাসভিত্তিক ট্রেন্ড দেখানোর জন্য এখনো কোনো রিভিউ নেই' : 'No reviews yet to chart monthly trends'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="h-40 flex items-end gap-2 border-b border-slate-200 pb-2 px-1">
                    {analytics.monthlyTrend.map((point) => {
                      const heightPct = Math.max(12, Math.round((point.count / maxMonthlyCount) * 100));
                      return (
                        <div
                          key={point.monthKey}
                          className="flex-1 h-full flex flex-col items-center justify-end gap-1 min-w-0"
                          title={`${point.label}: ${formatBnNumber(point.count)} (${formatBnDecimal(point.avgRating, 1)} ★)`}
                        >
                          <span className="text-[10px] font-bold text-slate-700 tabular-nums whitespace-nowrap">
                            {formatBnDecimal(point.avgRating, 1)}★
                          </span>
                          <div
                            className="w-full max-w-[26px] rounded-t-md bg-[#0F766E] dark:bg-teal-500 transition-all duration-300"
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2 px-1">
                    {analytics.monthlyTrend.map((point) => (
                      <div key={point.monthKey} className="flex-1 text-center min-w-0">
                        <div className="text-[10px] font-medium text-slate-500 truncate">{point.label}</div>
                        <div className="text-[10px] font-bold text-slate-800 tabular-nums">
                          {formatBnNumber(point.count)}টি
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
