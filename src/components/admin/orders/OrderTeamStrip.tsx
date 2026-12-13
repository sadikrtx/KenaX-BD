import React from 'react';
import type { LiveTeamMemberStatus } from '../../../lib/staffPresenceService';
import { toBanglaDigits } from '../../../utils/orderStatusMachine';

interface OrderTeamStripProps {
  teamMembers: LiveTeamMemberStatus[];
  currentStaffId?: string | null;
  onClickLockedOrder?: (orderId: string) => void;
}

export const OrderTeamStrip: React.FC<OrderTeamStripProps> = ({
  teamMembers,
  currentStaffId,
  onClickLockedOrder,
}) => {
  const onlineMembers = teamMembers.filter((m) => m.isOnline);
  if (onlineMembers.length === 0) return null;

  return (
    <div
      data-testid="orders-team-strip"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs px-3 py-2.5"
    >
      <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-0.5">
        {onlineMembers.map((member) => {
          const isSelf = Boolean(currentStaffId && member.staffId === currentStaffId);
          const hasLock = Boolean(member.activeLockedOrderId);
          const lockedLabel = member.activeLockedOrderId
            ? member.activeLockedOrderId.startsWith('#')
              ? member.activeLockedOrderId
              : `#${member.activeLockedOrderId}`
            : 'ফাঁকা';

          return (
            <button
              key={member.staffId}
              type="button"
              onClick={() => {
                if (member.activeLockedOrderId && onClickLockedOrder) {
                  onClickLockedOrder(member.activeLockedOrderId);
                }
              }}
              className={`shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left transition-colors ${
                hasLock
                  ? 'bg-[#FFF9EC] dark:bg-amber-950/20 border-[#F2A007]/45 hover:border-[#F2A007] cursor-pointer'
                  : 'bg-slate-50/80 dark:bg-slate-800/70 border-slate-200/90 dark:border-slate-700 cursor-default'
              }`}
            >
              {/* Avatar + Green Online Dot */}
              <div className="relative shrink-0">
                {member.avatar ? (
                  <img
                    src={member.avatar}
                    alt={member.name}
                    className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#0F766E] text-white text-xs font-bold flex items-center justify-center">
                    {(member.name || 'S').charAt(0).toUpperCase()}
                  </div>
                )}
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" />
              </div>

              {/* Name + Active Order or ফাঁকা + হাতে: Nটি */}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate max-w-[115px]">
                    {member.name}
                  </span>
                  {isSelf && (
                    <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-[#0F766E]/10 text-[#0F766E] dark:text-teal-300 shrink-0">
                      আপনি
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-0.5 text-[11px] tabular-nums whitespace-nowrap">
                  <span
                    className={
                      hasLock
                        ? 'font-bold text-[#0F766E] dark:text-teal-300'
                        : 'font-semibold text-emerald-700 dark:text-emerald-400'
                    }
                  >
                    {lockedLabel}
                  </span>
                  <span className="text-slate-300 dark:text-slate-600">•</span>
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    হাতে: {toBanglaDigits(member.claimedCount)}টি
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
