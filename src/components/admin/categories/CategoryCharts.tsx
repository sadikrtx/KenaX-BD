import React, { useMemo, useState } from 'react';
import { PieChart, Layers, BarChart3 } from 'lucide-react';
import {
  CategoryFilterTarget,
  ResolvedTreeNode,
  TaxonomySummary,
  formatCount,
} from '../../../utils/categoryTaxonomy';
import { getCategoryTint } from './CategoryIconBadge';
import { useChartTheme } from '../../../utils/chartTheme';

interface CategoryChartsProps {
  tree: ResolvedTreeNode[];
  summary: TaxonomySummary;
  isBn: boolean;
  onSelectFilter: (filter: CategoryFilterTarget) => void;
}

const EMPTY_SLICE_COLOR = '#CBD5E1';

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const safeEnd = endAngle - startAngle >= 359.9 ? startAngle + 359.9 : endAngle;
  const startOuter = polarToCartesian(cx, cy, outerR, safeEnd);
  const endOuter = polarToCartesian(cx, cy, outerR, startAngle);
  const startInner = polarToCartesian(cx, cy, innerR, startAngle);
  const endInner = polarToCartesian(cx, cy, innerR, safeEnd);
  const largeArc = safeEnd - startAngle <= 180 ? '0' : '1';
  return [
    'M',
    startOuter.x,
    startOuter.y,
    'A',
    outerR,
    outerR,
    0,
    largeArc,
    0,
    endOuter.x,
    endOuter.y,
    'L',
    startInner.x,
    startInner.y,
    'A',
    innerR,
    innerR,
    0,
    largeArc,
    1,
    endInner.x,
    endInner.y,
    'Z',
  ].join(' ');
}

export const CategoryCharts: React.FC<CategoryChartsProps> = React.memo(({
  tree,
  summary,
  isBn,
  onSelectFilter,
}) => {
  const ct = useChartTheme();
  const [hoveredDonutId, setHoveredDonutId] = useState<string | null>(null);
  const [showAllSubs, setShowAllSubs] = useState(false);

  // 1. Products by Category (Donut — includes ALL main categories; empty ones muted as খালি (০))
  const donutData = useMemo(() => {
    const total = tree.reduce((sum, node) => sum + node.totalProductCount, 0);
    return tree.map((node, idx) => {
      const tint = getCategoryTint(idx);
      const isEmpty = node.totalProductCount === 0;
      const pct = total > 0 ? Math.round((node.totalProductCount / total) * 100) : 0;
      return {
        id: node.id,
        name: node.name,
        count: node.totalProductCount,
        directCount: node.directProductCount,
        pct,
        isEmpty,
        color: isEmpty ? EMPTY_SLICE_COLOR : tint.chartHex,
        node,
      };
    });
  }, [tree]);

  const donutTotalProducts = useMemo(
    () => donutData.reduce((sum, item) => sum + item.count, 0),
    [donutData]
  );

  const donutArcs = useMemo(() => {
    const populated = donutData.filter((d) => d.count > 0);
    if (populated.length === 0 || donutTotalProducts === 0) return [];
    let angle = 0;
    return populated.map((item) => {
      const sweep = (item.count / donutTotalProducts) * 360;
      const startAngle = angle;
      const endAngle = angle + sweep;
      angle = endAngle;
      return {
        ...item,
        path: describeDonutArc(92, 92, 78, 52, startAngle, endAngle),
      };
    });
  }, [donutData, donutTotalProducts]);

  const hoveredDonutItem = useMemo(
    () => donutData.find((d) => d.id === hoveredDonutId) || null,
    [donutData, hoveredDonutId]
  );

  // 2. Category Tree Depth (ALL main categories plotted with sub + deeper child counts)
  const depthData = useMemo(() => {
    const countSubAndDeeper = (root: ResolvedTreeNode) => {
      let subs = 0;
      let deeper = 0;
      const walk = (nodes: ResolvedTreeNode[]) => {
        nodes.forEach((n) => {
          if (n.level === 2) subs += 1;
          else if (n.level >= 3) deeper += 1;
          if (n.children.length > 0) walk(n.children);
        });
      };
      walk(root.children);
      return { subs, deeper, total: subs + deeper };
    };

    return tree.map((root, idx) => {
      const counts = countSubAndDeeper(root);
      const tint = getCategoryTint(idx);
      return {
        id: root.id,
        name: root.name,
        subs: counts.subs,
        deeper: counts.deeper,
        total: counts.total,
        color: tint.chartHex,
        node: root,
      };
    });
  }, [tree]);

  const maxDepthTotal = useMemo(
    () => Math.max(1, ...depthData.map((d) => d.total)),
    [depthData]
  );

  // 3. Products per Subcategory (populated subcategories + unused count footer)
  const subcategoryData = useMemo(() => {
    const populated: Array<{
      id: string;
      name: string;
      parentName: string;
      count: number;
      color: string;
      filter: CategoryFilterTarget;
    }> = [];
    let unusedCount = 0;

    tree.forEach((root, rootIdx) => {
      const tint = getCategoryTint(rootIdx);
      root.children.forEach((sub) => {
        if (sub.totalProductCount > 0) {
          populated.push({
            id: sub.id,
            name: sub.name,
            parentName: root.name,
            count: sub.totalProductCount,
            color: tint.chartHex,
            filter: {
              category: root.name,
              subcategory: sub.name,
              label: `${root.name} › ${sub.name}`,
            },
          });
        } else {
          unusedCount += 1;
        }
      });
    });

    populated.sort((a, b) => b.count - a.count);
    return { populated, unusedCount };
  }, [tree]);

  const maxSubProducts = useMemo(
    () => Math.max(1, ...subcategoryData.populated.map((s) => s.count)),
    [subcategoryData.populated]
  );

  const visibleSubRows = showAllSubs
    ? subcategoryData.populated
    : subcategoryData.populated.slice(0, 8);

  return (
    <div className="space-y-4 min-w-0">
      {/* CHART 1: Products by Category (Donut — synced to rotating category tints) */}
      <section className="bg-white dark:bg-[#111827] rounded-2xl border border-[#E6DFD1] dark:border-[#24324A] p-4 min-w-0">
        <div className="flex items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] flex items-center justify-center shrink-0">
              <PieChart className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {isBn ? 'ক্যাটাগরি অনুযায়ী পণ্য' : 'Products by Category'}
            </h3>
          </div>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            {isBn
              ? `${formatCount(summary.mainCount, true)}টি`
              : `${summary.mainCount}`}
          </span>
        </div>

        {donutData.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {isBn ? 'কোনো ক্যাটাগরি নেই' : 'No categories'}
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row lg:flex-col items-center gap-4 min-w-0">
            {/* Responsive Donut Ring */}
            <div className="relative w-[176px] h-[176px] shrink-0">
              <svg
                viewBox="0 0 184 184"
                className="w-full h-full overflow-visible"
                role="img"
                aria-label={isBn ? 'ক্যাটাগরি অনুযায়ী পণ্য ডোনাট চার্ট' : 'Products by category donut chart'}
              >
                <circle
                  cx="92"
                  cy="92"
                  r="65"
                  fill="none"
                  stroke={ct.isDark ? ct.trackStroke : '#F2ECE0'}
                  strokeWidth="26"
                />
                {donutArcs.map((arc) => {
                  const isHovered = hoveredDonutId === arc.id;
                  return (
                    <path
                      key={arc.id}
                      d={arc.path}
                      fill={ct.series(arc.color)}
                      stroke={ct.dotHaloStroke}
                      strokeWidth="2"
                      className="cursor-pointer transition-opacity duration-150"
                      style={{
                        opacity:
                          hoveredDonutId && !isHovered ? 0.45 : 1,
                      }}
                      onMouseEnter={() => setHoveredDonutId(arc.id)}
                      onMouseLeave={() => setHoveredDonutId(null)}
                      onClick={() =>
                        onSelectFilter({
                          category: arc.name,
                          label: arc.name,
                        })
                      }
                    >
                      <title>
                        {`${arc.name}: ${formatCount(arc.count, isBn)} (${formatCount(arc.pct, isBn)}%)`}
                      </title>
                    </path>
                  );
                })}
              </svg>

              {/* Center Metric */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-5 text-center">
                <span className="text-xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                  {formatCount(
                    hoveredDonutItem ? hoveredDonutItem.count : donutTotalProducts,
                    isBn
                  )}
                </span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1 max-w-[96px] truncate">
                  {hoveredDonutItem
                    ? hoveredDonutItem.name
                    : isBn
                    ? 'মোট পণ্য'
                    : 'Products'}
                </span>
              </div>
            </div>

            {/* Interactive Legend — includes empty categories as muted খালি (০) */}
            <div className="w-full space-y-1 min-w-0">
              {donutData.map((item) => {
                const isHovered = hoveredDonutId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setHoveredDonutId(item.id)}
                    onMouseLeave={() => setHoveredDonutId(null)}
                    onClick={() =>
                      onSelectFilter({
                        category: item.name,
                        label: item.name,
                      })
                    }
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-left transition-colors cursor-pointer min-w-0 ${
                      isHovered
                        ? 'bg-[#FFF9EC] dark:bg-[#1A253A]'
                        : 'hover:bg-[#FAF6EC] dark:hover:bg-[#162033]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.isEmpty ? ct.mutedFill : ct.series(item.color) }}
                      />
                      <span
                        className={`text-xs font-medium truncate ${
                          item.isEmpty
                            ? 'text-slate-400 dark:text-slate-400'
                            : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {item.name}
                      </span>
                    </span>
                    <span
                      className={`text-xs font-bold tabular-nums shrink-0 ${
                        item.isEmpty
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {item.isEmpty
                        ? isBn
                          ? 'খালি (০)'
                          : 'Empty (0)'
                        : isBn
                        ? `${formatCount(item.count, true)}টি (${formatCount(item.pct, true)}%)`
                        : `${item.count} (${item.pct}%)`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* CHART 2: Category Tree Depth (ALL main categories with full readable labels + value labels) */}
      <section className="bg-white dark:bg-[#111827] rounded-2xl border border-[#E6DFD1] dark:border-[#24324A] p-4 min-w-0">
        <div className="flex items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-[#FEF5DF] dark:bg-amber-950/50 text-[#A16207] dark:text-[#FBBF24] flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {isBn ? 'ক্যাটাগরি ট্রি গভীরতা' : 'Category Tree Depth'}
            </h3>
          </div>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            {isBn
              ? `${formatCount(summary.subcategoryCount + summary.deeperTagCount, true)}টি`
              : `${summary.subcategoryCount + summary.deeperTagCount}`}
          </span>
        </div>

        {depthData.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {isBn ? 'কোনো ডাটা নেই' : 'No data'}
          </div>
        ) : (
          <div className="space-y-3 min-w-0">
            {depthData.map((row) => {
              const subPct = Math.round((row.subs / maxDepthTotal) * 100);
              const deeperPct = Math.round((row.deeper / maxDepthTotal) * 100);
              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() =>
                    onSelectFilter({
                      category: row.name,
                      label: row.name,
                    })
                  }
                  className="w-full text-left group cursor-pointer rounded-xl p-2 -mx-2 hover:bg-[#FAF6EC] dark:hover:bg-[#162033] transition-colors min-w-0 block"
                >
                  <div className="flex items-baseline justify-between gap-2 mb-1.5 min-w-0">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 group-hover:text-[#0F766E] dark:group-hover:text-[#5EEAD4] break-words min-w-0">
                      {row.name}
                    </span>
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums shrink-0 whitespace-nowrap">
                      {row.total === 0
                        ? isBn
                          ? '০'
                          : '0'
                        : isBn
                        ? `${formatCount(row.subs, true)} সাব · ${formatCount(row.deeper, true)} চাইল্ড`
                        : `${row.subs} sub · ${row.deeper} child`}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#F2ECE0] dark:bg-[#1E293B] overflow-hidden flex">
                    {row.subs > 0 && (
                      <div
                        className="h-full transition-all duration-200"
                        style={{
                          width: `${Math.max(4, subPct)}%`,
                          backgroundColor: ct.series(row.color),
                        }}
                      />
                    )}
                    {row.deeper > 0 && (
                      <div
                        className="h-full transition-all duration-200"
                        style={{
                          width: `${Math.max(4, deeperPct)}%`,
                          backgroundColor: ct.marigold,
                        }}
                      />
                    )}
                  </div>
                </button>
              );
            })}

            {/* Compact Legend */}
            <div className="pt-2 border-t border-[#EFE9DC] dark:border-[#24324A] flex items-center gap-4 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0F766E] dark:bg-teal-500" />
                {isBn ? 'সাব-ক্যাটাগরি' : 'Subcategories'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#F2A007]" />
                {isBn ? 'চাইল্ড ট্যাগ' : 'Child Tags'}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* CHART 3: Products per Subcategory (populated subcategories + unused summary) */}
      <section className="bg-white dark:bg-[#111827] rounded-2xl border border-[#E6DFD1] dark:border-[#24324A] p-4 min-w-0">
        <div className="flex items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-[#EBF5FC] dark:bg-[#132433] text-[#0369A1] dark:text-[#7DD3FC] flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {isBn ? 'সাব-ক্যাটাগরি অনুযায়ী পণ্য' : 'Products per Subcategory'}
            </h3>
          </div>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            {isBn
              ? `${formatCount(subcategoryData.populated.length, true)}টি সক্রিয়`
              : `${subcategoryData.populated.length} active`}
          </span>
        </div>

        {subcategoryData.populated.length === 0 ? (
          <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
            {isBn ? 'কোনো সাব-ক্যাটাগরিতে পণ্য নেই' : 'No products in subcategories'}
          </div>
        ) : (
          <div className="space-y-2.5 min-w-0">
            {visibleSubRows.map((sub) => {
              const barPct = Math.round((sub.count / maxSubProducts) * 100);
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onSelectFilter(sub.filter)}
                  className="w-full text-left group cursor-pointer rounded-xl p-2 -mx-2 hover:bg-[#FAF6EC] dark:hover:bg-[#162033] transition-colors min-w-0 block"
                >
                  <div className="flex items-baseline justify-between gap-2 mb-1 min-w-0">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 group-hover:text-[#0F766E] dark:group-hover:text-[#5EEAD4] break-words min-w-0">
                      {sub.name}{' '}
                      <span className="text-[11px] font-normal text-slate-400 dark:text-slate-400">
                        · {sub.parentName}
                      </span>
                    </span>
                    <span className="text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] tabular-nums shrink-0 whitespace-nowrap">
                      {isBn ? `${formatCount(sub.count, true)}টি` : `${sub.count}`}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#F2ECE0] dark:bg-[#1E293B] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${Math.max(6, barPct)}%`,
                        backgroundColor: ct.series(sub.color),
                      }}
                    />
                  </div>
                </button>
              );
            })}

            {subcategoryData.populated.length > 8 && (
              <button
                type="button"
                onClick={() => setShowAllSubs((v) => !v)}
                className="w-full min-h-[36px] text-xs font-semibold text-[#0F766E] dark:text-[#5EEAD4] hover:bg-[#F1FAF8] dark:hover:bg-[#132B27] rounded-xl transition-colors cursor-pointer"
              >
                {showAllSubs
                  ? isBn
                    ? 'কম দেখান'
                    : 'Show less'
                  : isBn
                  ? `আরও ${formatCount(subcategoryData.populated.length - 8, true)}টি দেখান`
                  : `Show ${subcategoryData.populated.length - 8} more`}
              </button>
            )}
          </div>
        )}

        {/* Unused subcategories summary line */}
        <div className="mt-3 pt-2.5 border-t border-[#EFE9DC] dark:border-[#24324A] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          <span>{isBn ? 'অব্যবহৃত সাব-ক্যাটাগরি (০ পণ্য)' : 'Unused subcategories (0)'}</span>
          <span className="font-bold text-slate-700 dark:text-slate-200">
            {isBn
              ? `${formatCount(subcategoryData.unusedCount, true)}টি`
              : `${subcategoryData.unusedCount}`}
          </span>
        </div>
      </section>
    </div>
  );
});
