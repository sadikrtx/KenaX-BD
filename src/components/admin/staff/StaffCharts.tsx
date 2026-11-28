import React from 'react';
import { StaffUser } from '../../../types';
import { ALL_PERMISSIONS } from '../../../lib/permissions';
import {
  STAFF_ROLE_META,
  STAFF_ROLE_ORDER,
  StaffRoleKey,
  formatNum,
  getRoleLabel,
  getStaffPermissionSummary,
  isStaffActiveStatus,
  isStaffSuspendedStatus,
  normalizeRoleKey,
} from './staffUtils';
import { useChartTheme } from '../../../utils/chartTheme';

interface StaffStatusSummaryStripProps {
  activeCount: number;
  suspendedCount: number;
  removedCount: number;
  statusFilter: 'all' | 'active' | 'suspended' | 'removed';
  onSelectStatus: (status: 'all' | 'active' | 'suspended' | 'removed') => void;
  isBn: boolean;
}

/**
 * C3: Compact Status Summary Strip (`সক্রিয় N · স্থগিত N`, plus `অপসারিত N` ONLY if kept).
 * Renders a small proportional horizontal stacked bar ONLY when 2+ statuses are non-zero.
 */
export const StaffStatusSummaryStrip: React.FC<StaffStatusSummaryStripProps> = ({
  activeCount,
  suspendedCount,
  removedCount,
  statusFilter,
  onSelectStatus,
  isBn,
}) => {
  const ct = useChartTheme();
  const segments = [
    {
      key: 'active' as const,
      label: isBn ? 'সক্রিয়' : 'Active',
      count: activeCount,
      barColor: '#059669',
      dotColor: 'bg-emerald-600',
      activeRing: 'border-emerald-600 bg-emerald-50 text-emerald-800',
    },
    {
      key: 'suspended' as const,
      label: isBn ? 'স্থগিত' : 'Suspended',
      count: suspendedCount,
      barColor: '#D97706',
      dotColor: 'bg-amber-600',
      activeRing: 'border-amber-600 bg-amber-50 text-amber-800',
    },
    ...(removedCount > 0
      ? [
          {
            key: 'removed' as const,
            label: isBn ? 'অপসারিত' : 'Removed',
            count: removedCount,
            barColor: '#DC2626',
            dotColor: 'bg-red-600',
            activeRing: 'border-red-600 bg-red-50 text-red-800',
          },
        ]
      : []),
  ];

  const nonZeroCount = segments.filter((s) => s.count > 0).length;
  const total = segments.reduce((sum, s) => sum + s.count, 0);

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 px-4 py-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-sm">
          {segments.map((seg, idx) => {
            const isSelected = statusFilter === seg.key;
            return (
              <React.Fragment key={seg.key}>
                {idx > 0 && <span className="hidden sm:inline text-slate-300 select-none">·</span>}
                <button
                  type="button"
                  onClick={() => onSelectStatus(isSelected ? 'all' : seg.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 sm:px-2.5 sm:py-1 min-h-[44px] sm:min-h-[34px] rounded-xl sm:rounded-lg border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    isSelected
                      ? seg.activeRing
                      : 'border-slate-200/70 sm:border-transparent text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${seg.dotColor}`} />
                  <span>{seg.label}</span>
                  <span className="font-bold tabular-nums">{formatNum(seg.count, isBn)}</span>
                </button>
              </React.Fragment>
            );
          })}
        </div>

        {nonZeroCount >= 2 && total > 0 && (
          <div className="w-full sm:w-52 h-2.5 rounded-full bg-slate-100 overflow-hidden flex">
            {segments
              .filter((s) => s.count > 0)
              .map((seg) => (
                <div
                  key={seg.key}
                  style={{
                    width: `${(seg.count / total) * 100}%`,
                    backgroundColor: ct.series(seg.barColor),
                  }}
                  title={`${seg.label}: ${formatNum(seg.count, isBn)}`}
                />
              ))}
          </div>
        )}
      </div>
    </div>
  );
};

interface StaffRoleBreakdownCardProps {
  staffInScope: StaffUser[];
  allNonRemovedStaff: StaffUser[];
  selectedRole: 'all' | StaffRoleKey;
  onSelectRole: (role: 'all' | StaffRoleKey) => void;
  isBn: boolean;
}

/**
 * C1 & Fix 5: Role Breakdown Card.
 * - Center metric is ALWAYS ONE fixed metric: "মোট স্টাফ" + total in current filter scope.
 * - Legend lists ALL 4 roles (including zero-count roles) with share %.
 * - Collapses cleanly to a plain role-count line when only 1 role is non-zero;
 *   automatically renders the donut when 2+ roles are non-zero.
 * - Zero subtitles, zero "2" card badge, zero purple/indigo.
 */
export const StaffRoleBreakdownCard: React.FC<StaffRoleBreakdownCardProps> = ({
  staffInScope,
  allNonRemovedStaff,
  selectedRole,
  onSelectRole,
  isBn,
}) => {
  const ct = useChartTheme();
  const countsByRole = React.useMemo(() => {
    const map: Record<StaffRoleKey, number> = {
      super_admin: 0,
      admin: 0,
      manager: 0,
      moderator: 0,
    };
    for (const s of allNonRemovedStaff) {
      map[normalizeRoleKey(s.role)] += 1;
    }
    return map;
  }, [allNonRemovedStaff]);

  const totalAll = allNonRemovedStaff.length;
  const totalInScope = staffInScope.length;
  const nonZeroRoles = STAFF_ROLE_ORDER.filter((r) => countsByRole[r] > 0);
  const showDonut = nonZeroRoles.length >= 2 && totalAll > 0;

  // Build SVG donut arcs when 2+ roles are non-zero
  const radius = 56;
  const strokeWidth = 18;
  const circumference = 2 * Math.PI * radius;
  let cumulativeFraction = 0;

  const slices = STAFF_ROLE_ORDER.map((roleKey) => {
    const count = countsByRole[roleKey];
    const fraction = totalAll > 0 ? count / totalAll : 0;
    const dashLength = fraction * circumference;
    const dashOffset = -cumulativeFraction * circumference;
    cumulativeFraction += fraction;
    return {
      roleKey,
      meta: STAFF_ROLE_META[roleKey],
      count,
      sharePct: totalAll > 0 ? Math.round((count / totalAll) * 100) : 0,
      dashLength,
      dashOffset,
    };
  });

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-sm sm:text-base font-bold text-slate-900">
          {isBn ? 'রোল অনুযায়ী স্টাফ' : 'Staff by Role'}
        </h3>
        {selectedRole !== 'all' && (
          <button
            type="button"
            onClick={() => onSelectRole('all')}
            className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
          >
            {isBn ? 'সব রোল দেখুন' : 'Show all roles'}
          </button>
        )}
      </div>

      {showDonut ? (
        <div className="flex flex-col sm:flex-row items-center gap-5">
          <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 150 150" className="w-full h-full -rotate-90" aria-label={isBn ? 'রোল চার্ট' : 'Role chart'}>
              <circle
                cx="75"
                cy="75"
                r={radius}
                fill="none"
                stroke={ct.trackStroke}
                strokeWidth={strokeWidth}
              />
              {slices
                .filter((sl) => sl.count > 0)
                .map((sl) => {
                  const isDimmed = selectedRole !== 'all' && selectedRole !== sl.roleKey;
                  return (
                    <circle
                      key={sl.roleKey}
                      cx="75"
                      cy="75"
                      r={radius}
                      fill="none"
                      stroke={ct.series(sl.meta.chartColor)}
                      strokeWidth={selectedRole === sl.roleKey ? strokeWidth + 2 : strokeWidth}
                      strokeDasharray={`${Math.max(0, sl.dashLength - 2)} ${circumference}`}
                      strokeDashoffset={sl.dashOffset}
                      strokeLinecap="butt"
                      opacity={isDimmed ? 0.28 : 1}
                      className="transition-all duration-200 cursor-pointer"
                      onClick={() =>
                        onSelectRole(selectedRole === sl.roleKey ? 'all' : sl.roleKey)
                      }
                    />
                  );
                })}
            </svg>
            {/* Fix 5: ONE fixed center metric in all states */}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-2">
              <span className="text-[11px] font-semibold text-slate-500 leading-tight">
                {isBn ? 'মোট স্টাফ' : 'Total Staff'}
              </span>
              <span className="text-2xl font-extrabold text-slate-900 tabular-nums leading-tight mt-0.5">
                {formatNum(totalInScope, isBn)}
              </span>
            </div>
          </div>

          <div className="w-full flex-1 space-y-1.5 min-w-0">
            {slices.map((sl) => {
              const isSelected = selectedRole === sl.roleKey;
              return (
                <button
                  key={sl.roleKey}
                  type="button"
                  onClick={() => onSelectRole(isSelected ? 'all' : sl.roleKey)}
                  className={`w-full min-h-[44px] sm:min-h-[38px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#0F766E] bg-[#0F766E]/5'
                      : 'border-transparent hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: ct.series(sl.meta.chartColor) }}
                    />
                    <span className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
                      {isBn ? sl.meta.labelBn : sl.meta.labelEn}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs tabular-nums">
                    <span className="font-bold text-slate-900">
                      {formatNum(sl.count, isBn)}
                    </span>
                    <span className="text-slate-500 w-9 text-right">
                      {formatNum(sl.sharePct, isBn)}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        /* C1 Collapse: plain role-count line when only 1 role (or 0) is non-zero */
        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-2 bg-[#FFF9EC] border border-amber-200/70 rounded-xl px-3.5 py-2.5">
            <span className="text-xs sm:text-sm font-semibold text-slate-700">
              {isBn ? 'মোট স্টাফ' : 'Total Staff'}
            </span>
            <span className="text-lg font-extrabold text-[#0F766E] tabular-nums">
              {formatNum(totalInScope, isBn)}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {slices.map((sl) => {
              const isSelected = selectedRole === sl.roleKey;
              return (
                <button
                  key={sl.roleKey}
                  type="button"
                  onClick={() => onSelectRole(isSelected ? 'all' : sl.roleKey)}
                  className={`min-h-[44px] sm:min-h-[38px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#0F766E] bg-[#0F766E]/5'
                      : 'border-slate-200/80 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: ct.series(sl.meta.chartColor) }}
                    />
                    <span className="text-xs font-semibold text-slate-800 truncate">
                      {isBn ? sl.meta.labelBn : sl.meta.labelEn}
                    </span>
                  </span>
                  <span className="text-xs font-bold text-slate-900 tabular-nums shrink-0">
                    {formatNum(sl.count, isBn)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

interface StaffPermissionsBarCardProps {
  staffInScope: StaffUser[];
  isBn: boolean;
}

/**
 * C2 & Fix 3 & Fix 4: Permissions-per-Staff Horizontal Bar Chart.
 * - True permission count matching the table pill (Super Admin = ALL_PERMISSIONS.length + "সব").
 * - Axis scaled honestly to ALL_PERMISSIONS.length.
 * - Full display names wrapping cleanly (NO .split(' ')[0] truncation).
 * - Deep Teal (#0F766E) bars (muted amber if suspended).
 * - Zero dead "Secondary" legend, zero "2" badge, zero subtitle, zero click-to-edit.
 */
export const StaffPermissionsBarCard: React.FC<StaffPermissionsBarCardProps> = ({
  staffInScope,
  isBn,
}) => {
  const ct = useChartTheme();
  const maxPermissions = ALL_PERMISSIONS.length;
  const rows = React.useMemo(() => {
    return staffInScope
      .filter((s) => !s.isRemoved)
      .slice(0, 10)
      .map((s) => {
        const perm = getStaffPermissionSummary(s);
        const suspended = isStaffSuspendedStatus(s);
        const active = isStaffActiveStatus(s);
        return {
          id: s.id,
          name: s.name || s.email,
          roleLabel: getRoleLabel(s.role, isBn),
          grantedCount: perm.grantedCount,
          isFullAccess: perm.isFullAccess,
          pct: maxPermissions > 0 ? Math.min(100, Math.round((perm.grantedCount / maxPermissions) * 100)) : 0,
          suspended,
          active,
        };
      });
  }, [staffInScope, isBn, maxPermissions]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-sm sm:text-base font-bold text-slate-900">
          {isBn ? 'স্টাফ অনুযায়ী পারমিশন' : 'Permissions per Staff'}
        </h3>
        <span className="text-xs font-semibold text-slate-500 tabular-nums shrink-0">
          {isBn
            ? `সর্বোচ্চ ${formatNum(maxPermissions, true)}টি`
            : `Max ${maxPermissions}`}
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="py-8 text-center text-sm text-slate-500">
          {isBn ? 'কোনো স্টাফ পাওয়া যায়নি' : 'No staff members in current view'}
        </div>
      ) : (
        <div className="space-y-3.5">
          {rows.map((row) => (
            <div key={row.id} className="space-y-1.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-slate-900 break-words leading-snug">
                    {row.name}
                  </p>
                  <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                    {row.roleLabel}
                    {row.suspended ? ` · ${isBn ? 'স্থগিত' : 'Suspended'}` : ''}
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-800 tabular-nums shrink-0 pt-0.5">
                  {row.isFullAccess
                    ? isBn
                      ? `${formatNum(row.grantedCount, true)} (সব)`
                      : `${row.grantedCount} (All)`
                    : `${formatNum(row.grantedCount, isBn)} / ${formatNum(maxPermissions, isBn)}`}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(row.grantedCount > 0 ? 4 : 0, row.pct)}%`,
                    backgroundColor: ct.series(row.suspended ? '#D97706' : '#0F766E'),
                  }}
                />
              </div>
            </div>
          ))}

          {/* Honest axis scale ticks (0 -> half -> max) */}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] font-medium text-slate-400 tabular-nums">
            <span>{formatNum(0, isBn)}</span>
            <span>{formatNum(Math.round(maxPermissions / 2), isBn)}</span>
            <span>{formatNum(maxPermissions, isBn)}</span>
          </div>
        </div>
      )}
    </div>
  );
};
