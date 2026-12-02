import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ActivityLog } from '../../../types';
import {
  classifyActionType,
  formatCount,
  formatDhakaShortDate,
  getActorIdentity,
  getDhakaDateKey,
  getModuleColor,
  getModuleLabel,
  normalizeModuleKey,
} from './activityLogUtils';
import { useChartTheme } from '../../../utils/chartTheme';
import { useLanguage } from '../../../context/LanguageContext';

interface ActivityLogChartsProps {
  filteredLogs: ActivityLog[];
  activeModule: string;
  activeActionType: string;
  activeActor: string;
  onSelectModule: (modKey: string) => void;
  onSelectActionType: (actionKey: string) => void;
  onSelectActor: (actorKey: string) => void;
}

export const ActivityLogCharts: React.FC<ActivityLogChartsProps> = ({
  filteredLogs,
  activeModule,
  activeActionType,
  activeActor,
  onSelectModule,
  onSelectActionType,
  onSelectActor,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';
  const ct = useChartTheme();
  const [isOpen, setIsOpen] = useState(true);
  const [hoveredSlice, setHoveredSlice] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

  const analytics = useMemo(() => {
    const modMap = new Map<string, number>();
    const dayMap = new Map<string, number>();
    const actionMap = new Map<string, { labelBn: string; color: string; count: number }>();
    const actorMap = new Map<string, { label: string; isMuse: boolean; count: number }>();

    for (const log of filteredLogs) {
      const modKey = normalizeModuleKey(log.module);
      modMap.set(modKey, (modMap.get(modKey) || 0) + 1);

      const dayKey = getDhakaDateKey(log.timestamp);
      if (dayKey) {
        dayMap.set(dayKey, (dayMap.get(dayKey) || 0) + 1);
      }

      const act = classifyActionType(log, isBn);
      const prevAct = actionMap.get(act.key);
      if (prevAct) {
        prevAct.count += 1;
      } else {
        actionMap.set(act.key, { labelBn: act.label, color: act.color, count: 1 });
      }

      const actor = getActorIdentity(log, isBn);
      const prevActor = actorMap.get(actor.key);
      if (prevActor) {
        prevActor.count += 1;
      } else {
        actorMap.set(actor.key, { label: actor.label, isMuse: actor.isMuse, count: 1 });
      }
    }

    const total = filteredLogs.length;

    const allocateRoundedIntegerPercentages = (counts: number[], denom: number): number[] => {
      if (denom <= 0 || counts.length === 0) return counts.map(() => 0);
      const sumCounts = counts.reduce((s, c) => s + Math.max(0, c), 0);
      if (sumCounts <= 0) return counts.map(() => 0);
      const targetTotal = Math.round((sumCounts / denom) * 100);
      const exact = counts.map((c, idx) => {
        const raw = (Math.max(0, c) / denom) * 100;
        const floor = Math.floor(raw);
        return { idx, count: Math.max(0, c), floor, remainder: raw - floor };
      });
      const result = exact.map((e) => e.floor);
      let remaining = targetTotal - result.reduce((s, v) => s + v, 0);
      const sorted = [...exact].sort(
        (a, b) => b.remainder - a.remainder || b.count - a.count || a.idx - b.idx
      );
      for (let i = 0; i < sorted.length && remaining > 0; i++) {
        result[sorted[i].idx] += 1;
        remaining -= 1;
      }
      return result;
    };

    const sortedModules = Array.from(modMap.entries()).sort((a, b) => b[1] - a[1]);
    const modulePcts = allocateRoundedIntegerPercentages(
      sortedModules.map(([, v]) => v),
      total
    );
    const moduleSlices = sortedModules.map(([key, value], idx) => ({
      key,
      labelBn: getModuleLabel(key, isBn),
      value,
      pct: modulePcts[idx] ?? 0,
      color: getModuleColor(key, idx),
    }));

    const dailyBars = Array.from(dayMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-14)
      .map(([ymd, count]) => ({
        ymd,
        label: formatDhakaShortDate(ymd, isBn),
        count,
      }));

    const actionBars = Array.from(actionMap.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 8)
      .map(([key, info]) => ({
        key,
        labelBn: info.labelBn,
        color: info.color,
        count: info.count,
      }));

    const sortedActors = Array.from(actorMap.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 6);
    const actorPcts = allocateRoundedIntegerPercentages(
      sortedActors.map(([, info]) => info.count),
      total
    );
    const actorBars = sortedActors.map(([key, info], idx) => ({
      key,
      label: info.label,
      isMuse: info.isMuse,
      count: info.count,
      pct: actorPcts[idx] ?? 0,
    }));

    return { total, moduleSlices, dailyBars, actionBars, actorBars };
  }, [filteredLogs, isBn]);

  // Donut geometry with callout labels for small slices (< 8%)
  const donutSize = 164;
  const donutStroke = 22;
  const donutRadius = (donutSize - donutStroke) / 2 - 6;
  const donutCenter = donutSize / 2;
  const circumference = 2 * Math.PI * donutRadius;

  let cumulativeFraction = 0;
  const donutArcs = analytics.moduleSlices.map((slice) => {
    const frac = analytics.total > 0 ? slice.value / analytics.total : 0;
    const startAngle = cumulativeFraction * 2 * Math.PI - Math.PI / 2;
    const midAngle = (cumulativeFraction + frac / 2) * 2 * Math.PI - Math.PI / 2;
    const dashLen = Math.max(frac * circumference, analytics.moduleSlices.length > 1 ? 3 : circumference);
    const offset = cumulativeFraction * circumference;
    cumulativeFraction += frac;
    return {
      ...slice,
      startAngle,
      midAngle,
      dashArray: `${Math.max(dashLen - 1.5, 2)} ${circumference}`,
      dashOffset: -offset,
      isSmall: slice.pct < 8,
    };
  });

  const hoveredSliceObj = donutArcs.find((s) => s.key === hoveredSlice) || null;
  const maxDailyCount = Math.max(1, ...analytics.dailyBars.map((d) => d.count));
  const maxActionCount = Math.max(1, ...analytics.actionBars.map((a) => a.count));
  const maxActorCount = Math.max(1, ...analytics.actorBars.map((a) => a.count));

  return (
    <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 bg-[#FFF9EC]/70 hover:bg-[#FFF9EC] border-b border-slate-200/80 transition-colors cursor-pointer text-left"
        aria-expanded={isOpen}
      >
        <span className="text-sm font-bold text-slate-900">
          {t('চার্ট বিশ্লেষণ', 'Analytics Charts')}
        </span>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E]">
          {isOpen ? t('লুকান', 'Hide') : t('দেখুন', 'Show')}
          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {isOpen && (
        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* 1. Module Donut with small-slice callouts */}
            <div className="rounded-xl border border-slate-200 p-4 flex flex-col justify-between bg-white">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-slate-900">{t('মডিউল অনুযায়ী', 'By Module')}</h3>
                {activeModule !== 'all' && (
                  <button
                    type="button"
                    onClick={() => onSelectModule('all')}
                    className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    {t('সব দেখান', 'Show all')}
                  </button>
                )}
              </div>

              {analytics.total === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">{t('কোনো ডেটা নেই', 'No data')}</div>
              ) : (
                <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-4">
                  <div className="relative shrink-0" style={{ width: donutSize, height: donutSize }}>
                    <svg
                      width={donutSize}
                      height={donutSize}
                      viewBox={`0 0 ${donutSize} ${donutSize}`}
                      className="overflow-visible"
                      role="img"
                      aria-label={t('মডিউল অনুযায়ী কাজের চার্ট', 'Activity chart by module')}
                    >
                      <circle
                        cx={donutCenter}
                        cy={donutCenter}
                        r={donutRadius}
                        fill="none"
                        stroke={ct.trackStroke}
                        strokeWidth={donutStroke}
                      />
                      {donutArcs.map((arc) => {
                        const isSelected = activeModule === arc.key;
                        const isHovered = hoveredSlice === arc.key;
                        return (
                          <circle
                            key={arc.key}
                            cx={donutCenter}
                            cy={donutCenter}
                            r={donutRadius}
                            fill="none"
                            stroke={ct.series(arc.color)}
                            strokeWidth={isHovered || isSelected ? donutStroke + 4 : donutStroke}
                            strokeDasharray={arc.dashArray}
                            strokeDashoffset={arc.dashOffset}
                            transform={`rotate(-90 ${donutCenter} ${donutCenter})`}
                            className="transition-all duration-150 cursor-pointer"
                            opacity={hoveredSlice && !isHovered ? 0.45 : 1}
                            onMouseEnter={() => setHoveredSlice(arc.key)}
                            onMouseLeave={() => setHoveredSlice(null)}
                            onClick={() => onSelectModule(activeModule === arc.key ? 'all' : arc.key)}
                          />
                        );
                      })}
                      {/* Small-slice radial leader dots so 1-entry slices stay visibly pointed out */}
                      {donutArcs
                        .filter((a) => a.isSmall)
                        .map((arc) => {
                          const x1 = donutCenter + (donutRadius + donutStroke / 2 + 2) * Math.cos(arc.midAngle);
                          const y1 = donutCenter + (donutRadius + donutStroke / 2 + 2) * Math.sin(arc.midAngle);
                          const x2 = donutCenter + (donutRadius + donutStroke / 2 + 12) * Math.cos(arc.midAngle);
                          const y2 = donutCenter + (donutRadius + donutStroke / 2 + 12) * Math.sin(arc.midAngle);
                          const col = ct.series(arc.color);
                          return (
                            <g key={`callout-${arc.key}`}>
                              <line
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke={col}
                                strokeWidth={1.5}
                              />
                              <circle cx={x2} cy={y2} r={2.5} fill={col} />
                            </g>
                          );
                        })}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-3">
                      <span className="text-base font-bold text-slate-900 tabular-nums leading-tight">
                        {hoveredSliceObj
                          ? formatCount(hoveredSliceObj.value, isBn)
                          : isBn
                          ? `${formatCount(analytics.moduleSlices.length, true)} টি`
                          : analytics.moduleSlices.length}
                      </span>
                      <span className="text-[10px] font-medium text-slate-500 truncate max-w-[92px]">
                        {hoveredSliceObj ? hoveredSliceObj.labelBn : t('মডিউল', 'Modules')}
                      </span>
                    </div>
                  </div>

                  {/* Interactive legend & small-slice callout list */}
                  <div className="flex-1 w-full space-y-1.5 max-h-[172px] overflow-y-auto pr-1">
                    {donutArcs.map((arc) => {
                      const isSelected = activeModule === arc.key;
                      return (
                        <button
                          key={arc.key}
                          type="button"
                          onMouseEnter={() => setHoveredSlice(arc.key)}
                          onMouseLeave={() => setHoveredSlice(null)}
                          onClick={() => onSelectModule(isSelected ? 'all' : arc.key)}
                          className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#0F766E]/10 text-[#0F766E] font-bold'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: ct.series(arc.color) }}
                            />
                            <span className="truncate font-medium">
                              {arc.labelBn}
                              {arc.isSmall ? t(' (স্বল্প)', ' (low)') : ''}
                            </span>
                          </span>
                          <span className="shrink-0 tabular-nums font-semibold text-[11px] text-slate-600">
                            {formatCount(arc.value, isBn)} ({formatCount(arc.pct, isBn)}%)
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 2. Daily Activity BAR Chart (never a 1-point line chart) */}
            <div className="rounded-xl border border-slate-200 p-4 flex flex-col justify-between bg-white">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-slate-900">{t('দৈনিক কাজের হিসাব', 'Daily Activity')}</h3>
                {hoveredDay && (
                  <span className="text-[11px] font-semibold text-[#0F766E] tabular-nums">
                    {formatDhakaShortDate(hoveredDay, isBn)} ·{' '}
                    {formatCount(analytics.dailyBars.find((d) => d.ymd === hoveredDay)?.count || 0, isBn)}
                    {isBn ? ' টি' : ''}
                  </span>
                )}
              </div>

              {analytics.dailyBars.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">{t('কোনো দৈনিক ডেটা নেই', 'No daily data')}</div>
              ) : (
                <div className="h-[168px] flex items-end gap-2 pt-5 pb-1 px-1">
                  {analytics.dailyBars.map((bar) => {
                    const heightPct = Math.max(12, Math.round((bar.count / maxDailyCount) * 100));
                    const isHovered = hoveredDay === bar.ymd;
                    return (
                      <div
                        key={bar.ymd}
                        onMouseEnter={() => setHoveredDay(bar.ymd)}
                        onMouseLeave={() => setHoveredDay(null)}
                        className="flex-1 min-w-[24px] max-w-[56px] mx-auto h-full flex flex-col items-center justify-end gap-1 group relative"
                      >
                        {isHovered && (
                          <div className="absolute -top-6 left-1/2 -translate-x-1/2 z-10 px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-semibold whitespace-nowrap tabular-nums shadow-sm pointer-events-none">
                            {bar.label}: {formatCount(bar.count, isBn)}{isBn ? ' টি' : ''}
                          </div>
                        )}
                        <span className="text-[10px] font-bold text-slate-700 tabular-nums leading-none">
                          {formatCount(bar.count, isBn)}
                        </span>
                        <div className="w-full flex-1 flex items-end">
                          <div
                            className="w-full rounded-t-md transition-all duration-150"
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: isHovered ? ct.marigold : ct.teal,
                            }}
                          />
                        </div>
                        <span className="text-[10px] text-slate-500 font-medium truncate max-w-full leading-tight">
                          {bar.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 3. Events by Action Type */}
            <div className="rounded-xl border border-slate-200 p-4 flex flex-col justify-between bg-white">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-slate-900">{t('কাজের ধরন অনুযায়ী', 'By Action Type')}</h3>
                {activeActionType !== 'all' && (
                  <button
                    type="button"
                    onClick={() => onSelectActionType('all')}
                    className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    {t('সব দেখান', 'Show all')}
                  </button>
                )}
              </div>

              {analytics.actionBars.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">{t('কোনো ডেটা নেই', 'No data')}</div>
              ) : (
                <div className="space-y-2 max-h-[168px] overflow-y-auto pr-1">
                  {analytics.actionBars.map((item) => {
                    const widthPct = Math.max(6, Math.round((item.count / maxActionCount) * 100));
                    const isSelected = activeActionType === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => onSelectActionType(isSelected ? 'all' : item.key)}
                        className={`w-full text-left p-1.5 rounded-lg transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#0F766E]/10' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs mb-1">
                          <span
                            className={`truncate ${
                              isSelected ? 'font-bold text-[#0F766E]' : 'font-medium text-slate-700'
                            }`}
                          >
                            {item.labelBn}
                          </span>
                          <span className="tabular-nums font-bold text-slate-800 shrink-0">
                            {formatCount(item.count, isBn)}
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-200"
                            style={{ width: `${widthPct}%`, backgroundColor: ct.series(item.color) }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 4. Top-Active Actors: collapses to a plain summary line while only 1 actor exists */}
          {analytics.actorBars.length === 1 ? (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/30 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-800">
              <span>
                {t('সবচেয়ে সক্রিয়:', 'Most active:')}{' '}
                <button
                  type="button"
                  onClick={() =>
                    onSelectActor(activeActor === analytics.actorBars[0].key ? 'all' : analytics.actorBars[0].key)
                  }
                  className="font-bold text-[#0F766E] hover:underline cursor-pointer"
                >
                  {analytics.actorBars[0].label}
                </button>{' '}
                —{' '}
                <span className="tabular-nums font-semibold">
                  {isBn
                    ? `${formatCount(analytics.actorBars[0].count, true)} টি কাজ (১০০%)`
                    : `${analytics.actorBars[0].count} actions (100%)`}
                </span>
              </span>
            </div>
          ) : analytics.actorBars.length > 1 ? (
            <div className="rounded-xl border border-slate-200 p-4 bg-white">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-slate-900">{t('সবচেয়ে সক্রিয় সদস্য', 'Most Active Members')}</h3>
                {activeActor !== 'all' && (
                  <button
                    type="button"
                    onClick={() => onSelectActor('all')}
                    className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    {t('সবাই দেখান', 'Show all')}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {analytics.actorBars.map((actor) => {
                  const widthPct = Math.max(8, Math.round((actor.count / maxActorCount) * 100));
                  const isSelected = activeActor === actor.key;
                  return (
                    <button
                      key={actor.key}
                      type="button"
                      onClick={() => onSelectActor(isSelected ? 'all' : actor.key)}
                      className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#0F766E] bg-[#0F766E]/5'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                        <span className="font-semibold text-slate-800 truncate">{actor.label}</span>
                        <span className="tabular-nums font-bold text-slate-900 shrink-0">
                          {formatCount(actor.count, isBn)} ({formatCount(actor.pct, isBn)}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${widthPct}%`,
                            backgroundColor: actor.isMuse ? ct.marigold : ct.teal,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
