import React from 'react';
import { BarChart3 } from 'lucide-react';
import {
  RoleCoverageStat,
  formatRoleNum,
  getRoleDisplayName,
} from './rolesUtils';
import { useChartTheme } from '../../../utils/chartTheme';

interface RoleCoverageChartProps {
  stats: RoleCoverageStat[];
  selectedRoleId: string | null;
  onSelectRole: (roleId: string) => void;
  isBn: boolean;
}

/**
 * C3: Per-role permission-coverage horizontal bars.
 * Uses Deep Teal (#0F766E) as primary bar colour and Marigold (#F2A007) sparingly
 * to highlight the lowest-coverage role when distinct.
 */
export const RoleCoverageChart: React.FC<RoleCoverageChartProps> = ({
  stats,
  selectedRoleId,
  onSelectRole,
  isBn,
}) => {
  const ct = useChartTheme();
  if (!stats || stats.length === 0) return null;

  const minPercent = Math.min(...stats.map((s) => s.percent));
  const maxPercent = Math.max(...stats.map((s) => s.percent));
  const hasDistinctLowest = stats.length > 1 && minPercent < maxPercent;

  return (
    <section
      aria-label={isBn ? 'রোল অনুযায়ী পারমিশন কভারেজ' : 'Permission Coverage by Role'}
      className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900">
            {isBn ? 'রোল অনুযায়ী পারমিশন কভারেজ' : 'Permission Coverage by Role'}
          </h2>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E] inline-block" />
            <span>{isBn ? 'অনুমতি কভারেজ' : 'Coverage'}</span>
          </span>
          {hasDistinctLowest && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#F2A007] inline-block" />
              <span>{isBn ? 'সর্বনিম্ন কভারেজ' : 'Lowest Coverage'}</span>
            </span>
          )}
        </div>
      </div>

      <div className="space-y-3">
        {stats.map((item) => {
          const isLowest = hasDistinctLowest && item.percent === minPercent;
          const isSelected = selectedRoleId === item.role.id;
          const barColor = isLowest ? ct.marigold : ct.teal;
          const countText = `${formatRoleNum(item.grantedCount, isBn)}/${formatRoleNum(
            item.totalCount,
            isBn
          )} · ${formatRoleNum(item.percent, isBn)}%`;

          return (
            <button
              key={item.role.id}
              type="button"
              onClick={() => onSelectRole(item.role.id)}
              className={`w-full text-left rounded-xl px-3 py-2.5 border transition-all cursor-pointer ${
                isSelected
                  ? 'border-[#0F766E] bg-[#FFF9EC] shadow-xs'
                  : 'border-slate-100 bg-slate-50/60 hover:bg-[#FFF9EC]/60 hover:border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: barColor }}
                  />
                  <span className="text-xs sm:text-sm font-bold text-slate-800 truncate">
                    {getRoleDisplayName(item.role, isBn)}
                  </span>
                </div>

                <span
                  className={`text-xs font-bold tabular-nums shrink-0 ${
                    isLowest ? 'text-amber-800' : 'text-[#0F766E]'
                  }`}
                >
                  {countText}
                </span>
              </div>

              <div className="w-full h-3 rounded-full bg-slate-200/80 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(item.percent > 0 ? 3 : 0, item.percent)}%`,
                    backgroundColor: barColor,
                  }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
