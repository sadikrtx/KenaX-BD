import React from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ShieldAlert,
  Truck,
  Activity,
} from 'lucide-react';
import {
  CategoryInventorySummary,
  INVENTORY_LOW_STOCK_THRESHOLD,
  StockMovementBucket,
  formatInvNumber,
} from '../../../utils/inventoryEngine';
import { useChartTheme } from '../../../utils/chartTheme';

// ============================================================================
// C1: Compact Status Summary Strip (Replaces the deleted Warehouse Stock Health Donut)
// Also houses Delivered Units total cleanly (removing the 6th standalone KPI card)
// ============================================================================

interface InventoryStatusStripProps {
  healthyCount: number;
  lowCount: number;
  outCount: number;
  unverifiedCount: number;
  deliveredTotal: number;
  activeStatusFilter: string;
  onSelectStatus: (status: string) => void;
  isBn: boolean;
}

export const InventoryStatusStrip: React.FC<InventoryStatusStripProps> = ({
  healthyCount,
  lowCount,
  outCount,
  unverifiedCount,
  deliveredTotal,
  activeStatusFilter,
  onSelectStatus,
  isBn,
}) => {
  const toggle = (key: string) => {
    onSelectStatus(activeStatusFilter === key ? 'all' : key);
  };

  return (
    <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-3 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Healthy */}
          <button
            type="button"
            onClick={() => toggle('healthy')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeStatusFilter === 'healthy'
                ? 'border-[#15803D] bg-[#15803D] text-white'
                : 'border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{isBn ? 'স্বাভাবিক' : 'Healthy'}</span>
            <span className="font-mono tabular-nums font-bold">
              {formatInvNumber(healthyCount, isBn)}
            </span>
          </button>

          {/* Low Stock — calm neutral when 0 (Fix 7) */}
          <button
            type="button"
            onClick={() => toggle('low')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeStatusFilter === 'low'
                ? 'border-amber-700 bg-amber-700 text-white'
                : lowCount > 0
                ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100/70'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{isBn ? 'কম স্টক' : 'Low Stock'}</span>
            <span className="font-mono tabular-nums font-bold">
              {formatInvNumber(lowCount, isBn)}
            </span>
          </button>

          {/* Out of Stock — calm neutral when 0 (Fix 7) */}
          <button
            type="button"
            onClick={() => toggle('out')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeStatusFilter === 'out'
                ? 'border-rose-700 bg-rose-700 text-white'
                : outCount > 0
                ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 hover:bg-rose-100/70'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
            }`}
          >
            <XCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{isBn ? 'স্টক শেষ' : 'Out of Stock'}</span>
            <span className="font-mono tabular-nums font-bold">
              {formatInvNumber(outCount, isBn)}
            </span>
          </button>

          {/* Unverified (999) — Marigold accent */}
          {unverifiedCount > 0 && (
            <button
              type="button"
              onClick={() => toggle('unverified')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeStatusFilter === 'unverified'
                  ? 'border-[#F2A007] bg-[#F2A007] text-slate-950'
                  : 'border-[#F2A007]/50 bg-[#FEF7E6] dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 hover:bg-[#FDECC4]'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span>{isBn ? 'যাচাই বাকি (৯৯৯)' : 'Verify Stock (999)'}</span>
              <span className="font-mono tabular-nums font-bold">
                {formatInvNumber(unverifiedCount, isBn)}
              </span>
            </button>
          )}
        </div>

        {/* Right: Delivered Units summary + unified threshold stated ONCE (Fix 3 & D) */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
          <div className="inline-flex items-center gap-1.5 font-medium">
            <Truck className="h-3.5 w-3.5 text-[#0F766E] shrink-0" />
            <span>{isBn ? 'ডেলিভার্ড ইউনিট:' : 'Delivered Units:'}</span>
            <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
              {formatInvNumber(deliveredTotal, isBn)}
            </span>
          </div>
          <span className="hidden sm:inline text-slate-300 dark:text-slate-700">|</span>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {isBn
              ? `সীমা: স্বাভাবিক >${formatInvNumber(INVENTORY_LOW_STOCK_THRESHOLD, true)} · কম ১–${formatInvNumber(INVENTORY_LOW_STOCK_THRESHOLD, true)} · শেষ ০`
              : `Rule: Healthy >${INVENTORY_LOW_STOCK_THRESHOLD} · Low 1–${INVENTORY_LOW_STOCK_THRESHOLD} · Out 0`}
          </span>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// C2: Physical vs Reserved Units by Category
// Switches cleanly to Per-Category Summary Table when scale skew > 15x
// (e.g. 6,374 vs 45 where linear bar would be illegible), otherwise SVG Bar Chart
// with Y-axis values, bar data labels, full category names, Deep Teal + Neutral Slate.
// ============================================================================

interface CategoryStockBreakdownCardProps {
  categories: CategoryInventorySummary[];
  useTable: boolean;
  activeCategory: string;
  onSelectCategory: (cat: string) => void;
  isBn: boolean;
}

export const CategoryStockBreakdownCard: React.FC<CategoryStockBreakdownCardProps> = ({
  categories,
  useTable,
  activeCategory,
  onSelectCategory,
  isBn,
}) => {
  const ct = useChartTheme();
  const title = isBn
    ? 'ক্যাটাগরি অনুযায়ী ফিজিক্যাল বনাম রিজার্ভড স্টক'
    : 'Physical vs Reserved Units by Category';

  const handleToggleCategory = (cat: string) => {
    onSelectCategory(activeCategory === cat ? 'all' : cat);
  };

  if (categories.length === 0) {
    return (
      <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 flex flex-col">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">{title}</h3>
        <div className="flex flex-1 min-h-[180px] items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 px-4 py-8 text-center">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isBn ? 'কোনো ক্যাটাগরি ডেটা পাওয়া যায়নি' : 'No category stock data available'}
          </p>
        </div>
      </div>
    );
  }

  if (useTable) {
    const maxPhys = Math.max(1, ...categories.map((c) => c.physicalTotal));
    return (
      <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 flex flex-col">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
          {activeCategory !== 'all' && (
            <button
              type="button"
              onClick={() => onSelectCategory('all')}
              className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer shrink-0"
            >
              {isBn ? 'ফিল্টার সরান' : 'Clear'}
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3">{isBn ? 'ক্যাটাগরি' : 'Category'}</th>
                <th className="py-2 px-2 text-right whitespace-nowrap">
                  {isBn ? 'ফিজিক্যাল' : 'Physical'}
                </th>
                <th className="py-2 px-2 text-right whitespace-nowrap">
                  {isBn ? 'রিজার্ভড' : 'Reserved'}
                </th>
                <th className="py-2 pl-2 text-right whitespace-nowrap">
                  {isBn ? 'বিক্রিযোগ্য' : 'Available'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {categories.map((cat) => {
                const isSelected = activeCategory === cat.category;
                // Log-scaled visual indicator bar so both 45 and 6,374 remain clearly visible
                const visualPct = Math.max(
                  6,
                  Math.round((Math.log10(cat.physicalTotal + 1) / Math.log10(maxPhys + 1)) * 100)
                );
                return (
                  <tr
                    key={cat.category}
                    onClick={() => handleToggleCategory(cat.category)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#0F766E]/8 dark:bg-teal-950/40'
                        : 'hover:bg-[#FFF9EC]/70 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-900 dark:text-white leading-snug">
                        {cat.category}
                      </div>
                      <div className="mt-1 h-1.5 w-full max-w-[180px] rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0F766E]"
                          style={{ width: `${visualPct}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right align-top font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      <div>{formatInvNumber(cat.physicalTotal, isBn)}</div>
                      {cat.unverifiedPhysical > 0 && (
                        <div className="text-[10px] font-medium text-amber-700 dark:text-amber-400">
                          {isBn
                            ? `যাচাই বাকি ${formatInvNumber(cat.unverifiedPhysical, true)}`
                            : `${cat.unverifiedPhysical.toLocaleString()} unverified`}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right align-top font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatInvNumber(cat.reserved, isBn)}
                    </td>
                    <td className="py-2.5 pl-2 text-right align-top font-mono tabular-nums font-bold text-[#0F766E] dark:text-teal-400 whitespace-nowrap">
                      {formatInvNumber(cat.available, isBn)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Balanced scale: Grouped Vertical SVG Bar Chart with Y-axis values, bar data labels, full category names
  const displayCats = categories.slice(0, 7);
  const maxVal = Math.max(
    1,
    ...displayCats.map((c) => Math.max(c.physicalTotal, c.reserved))
  );
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(maxVal * f));
  const chartHeight = 160;
  const chartWidth = Math.max(360, displayCats.length * 96);
  const padLeft = 44;
  const padRight = 14;
  const padTop = 22;
  const padBottom = 42;
  const innerW = chartWidth - padLeft - padRight;
  const innerH = chartHeight - padTop - padBottom;
  const groupW = innerW / displayCats.length;
  const barW = Math.min(26, Math.max(12, groupW * 0.28));

  return (
    <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 flex flex-col">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#0F766E]" />
            {isBn ? 'ফিজিক্যাল' : 'Physical'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#64748B]" />
            {isBn ? 'রিজার্ভড' : 'Reserved'}
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="w-full min-w-[300px] h-auto"
          role="img"
          aria-label={title}
        >
          {/* Y-Axis gridlines & values */}
          {yTicks.map((tick, idx) => {
            const y = padTop + innerH - (tick / maxVal) * innerH;
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={chartWidth - padRight}
                  y2={y}
                  stroke={ct.gridStroke}
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="10"
                  fill={ct.axisTextFill}
                  className="font-mono"
                >
                  {formatInvNumber(tick, isBn)}
                </text>
              </g>
            );
          })}

          {/* Grouped Bars */}
          {displayCats.map((cat, idx) => {
            const cx = padLeft + idx * groupW + groupW / 2;
            const physH = Math.max(cat.physicalTotal > 0 ? 4 : 0, (cat.physicalTotal / maxVal) * innerH);
            const resH = Math.max(cat.reserved > 0 ? 4 : 0, (cat.reserved / maxVal) * innerH);
            const physY = padTop + innerH - physH;
            const resY = padTop + innerH - resH;
            const isSelected = activeCategory === cat.category;

            return (
              <g
                key={cat.category}
                onClick={() => handleToggleCategory(cat.category)}
                className="cursor-pointer"
                opacity={activeCategory !== 'all' && !isSelected ? 0.45 : 1}
              >
                <rect
                  x={cx - barW - 2}
                  y={physY}
                  width={barW}
                  height={physH}
                  rx={3}
                  fill={ct.teal}
                />
                <text
                  x={cx - barW / 2 - 2}
                  y={physY - 4}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="700"
                  fill={ct.axisTextActiveFill}
                >
                  {formatInvNumber(cat.physicalTotal, isBn)}
                </text>

                <rect
                  x={cx + 2}
                  y={resY}
                  width={barW}
                  height={resH}
                  rx={3}
                  fill={ct.series('#64748B')}
                />
                <text
                  x={cx + barW / 2 + 2}
                  y={resY - 4}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="600"
                  fill={ct.axisTextFill}
                >
                  {formatInvNumber(cat.reserved, isBn)}
                </text>

                <text
                  x={cx}
                  y={chartHeight - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="600"
                  fill={ct.isDark ? '#CBD5E1' : '#334155'}
                >
                  {cat.category}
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
// C3: Stock Movement History Chart (Real logs ONLY — honest Bangla empty state when empty)
// Harmonious distinct variation within palette: Soft Sea-Teal (#2A9D8F) + Slate (#94A3B8)
// ============================================================================

interface StockMovementChartCardProps {
  buckets: StockMovementBucket[];
  isBn: boolean;
}

export const StockMovementChartCard: React.FC<StockMovementChartCardProps> = ({
  buckets,
  isBn,
}) => {
  const ct = useChartTheme();
  const title = isBn ? 'দৈনিক স্টক মুভমেন্ট (ইতিহাস)' : 'Daily Stock Movements';

  if (buckets.length === 0) {
    return (
      <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 flex flex-col">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">{title}</h3>
        <div className="flex flex-1 min-h-[180px] flex-col items-center justify-center rounded-lg border border-dashed border-[#DFD6BE] dark:border-slate-700 bg-[#FFF9EC]/60 dark:bg-slate-800/40 px-4 py-8 text-center">
          <Activity className="h-6 w-6 text-[#0F766E]/60 mb-2" />
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 max-w-xs">
            {isBn
              ? 'এখনো কোনো স্টক পরিবর্তনের রেকর্ড নেই'
              : 'No stock movement entries recorded yet'}
          </p>
        </div>
      </div>
    );
  }

  const maxTotal = Math.max(1, ...buckets.map((b) => b.totalEntries));
  const chartHeight = 164;
  const chartWidth = Math.max(340, buckets.length * 46 + 50);
  const padLeft = 34;
  const padRight = 12;
  const padTop = 22;
  const padBottom = 32;
  const innerW = chartWidth - padLeft - padRight;
  const innerH = chartHeight - padTop - padBottom;
  const slotW = innerW / buckets.length;
  const barW = Math.min(24, Math.max(10, slotW * 0.56));
  const yTicks = Array.from(new Set([0, Math.ceil(maxTotal / 2), maxTotal]));

  return (
    <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 flex flex-col">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#2A9D8F]" />
            {isBn ? 'যোগ / যাচাই' : 'In / Verify'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#94A3B8]" />
            {isBn ? 'কর্তন / ডেলিভারি' : 'Out / Delivery'}
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="w-full min-w-[280px] h-auto"
          role="img"
          aria-label={title}
        >
          {yTicks.map((tick) => {
            const y = padTop + innerH - (tick / maxTotal) * innerH;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={chartWidth - padRight}
                  y2={y}
                  stroke={ct.gridStroke}
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="10"
                  fill={ct.axisTextFill}
                  className="font-mono"
                >
                  {formatInvNumber(tick, isBn)}
                </text>
              </g>
            );
          })}

          {buckets.map((b, idx) => {
            const cx = padLeft + idx * slotW + slotW / 2;
            const totalH = Math.max(4, (b.totalEntries / maxTotal) * innerH);
            const inH = b.totalEntries > 0 ? (b.inCount / b.totalEntries) * totalH : 0;
            const outH = totalH - inH;
            const topY = padTop + innerH - totalH;

            return (
              <g key={b.dateKey}>
                {outH > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={topY}
                    width={barW}
                    height={outH}
                    rx={inH === 0 ? 3 : 2}
                    fill="#94A3B8"
                  />
                )}
                {inH > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={topY + outH}
                    width={barW}
                    height={inH}
                    rx={2}
                    fill={ct.isDark ? '#2DD4BF' : '#2A9D8F'}
                  />
                )}
                <text
                  x={cx}
                  y={topY - 5}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="700"
                  fill={ct.axisTextActiveFill}
                >
                  {formatInvNumber(b.totalEntries, isBn)}
                </text>
                <text
                  x={cx}
                  y={chartHeight - 8}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill={ct.axisTextFill}
                  className="font-mono"
                >
                  {isBn ? formatInvNumber(Number(b.label.slice(3)), true) + '/' + formatInvNumber(Number(b.label.slice(0, 2)), true) : b.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
