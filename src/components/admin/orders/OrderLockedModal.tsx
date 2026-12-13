import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { Order, OrderPresenceRecord } from '../../../types/index.ts';
import type { ActiveOrderLockInfo } from '../../../lib/orderPresenceService';
import { isTakeoverRequestPending } from '../../../lib/orderPresenceService';
import { formatBanglaLockElapsed } from '../../../lib/staffPresenceService';
import { toBanglaDigits } from '../../../utils/orderStatusMachine';

interface OrderLockedModalProps {
  order: Order;
  lock: ActiveOrderLockInfo;
  presenceRecord?: OrderPresenceRecord | null;
  currentStaffId?: string | null;
  isSuperAdmin: boolean;
  nowMs: number;
  busyAction: 'wait' | 'takeover' | 'force' | null;
  onClose: () => void;
  onViewReadOnly: () => void;
  onJoinWaitQueue: () => void;
  onRequestTakeover: () => void;
  onForceTakeover: () => void;
}

export const OrderLockedModal: React.FC<OrderLockedModalProps> = ({
  order,
  lock,
  presenceRecord,
  currentStaffId,
  isSuperAdmin,
  nowMs,
  busyAction,
  onClose,
  onViewReadOnly,
  onJoinWaitQueue,
  onRequestTakeover,
  onForceTakeover,
}) => {
  const [confirmForceOpen, setConfirmForceOpen] = useState(false);

  const waitQueue = Array.isArray(presenceRecord?.waitQueue) ? presenceRecord!.waitQueue! : [];
  const waitPosition = currentStaffId
    ? waitQueue.findIndex((w) => w.staffId === currentStaffId) + 1
    : 0;
  const isWaiting = waitPosition > 0;

  const pendingReq =
    presenceRecord?.takeoverRequest &&
    isTakeoverRequestPending(presenceRecord.takeoverRequest, nowMs)
      ? presenceRecord.takeoverRequest
      : null;
  const isMyTakeoverPending = Boolean(
    pendingReq && currentStaffId && pendingReq.fromStaffId === currentStaffId
  );
  const takeoverRemainingSec = pendingReq
    ? Math.max(1, Math.ceil((Date.parse(pendingReq.expiresAt) - nowMs) / 1000))
    : 0;

  const displayOrderNumber = order.siteOrderNumber ? `#${order.siteOrderNumber}` : `#${order.id}`;

  return (
    <div
      data-testid="order-locked-modal"
      className="fixed inset-0 z-[120] bg-slate-950/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 pb-[calc(env(safe-area-inset-bottom)+20px)] sm:pb-5 space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            {lock.staffAvatar ? (
              <img
                src={lock.staffAvatar}
                alt={lock.staffName}
                className="w-10 h-10 rounded-full object-cover border-2 border-[#F2A007] shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-[#FFF9EC] border-2 border-[#F2A007] text-[#0F766E] font-extrabold text-sm flex items-center justify-center shrink-0">
                {(lock.staffName || 'S').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-[15px] sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                🔒 {lock.staffName} এই অর্ডারটি ম্যানেজ করছেন
              </h3>
              <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                {lock.staffName} • {formatBanglaLockElapsed(lock.lockAt, nowMs)}
              </p>
              <span className="mt-1 inline-block text-[11px] font-bold text-[#0F766E] bg-[#FFF9EC] border border-[#F2A007]/40 px-2 py-0.5 rounded-md tabular-nums">
                {displayOrderNumber}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Force Takeover Confirmation State (Super Admin only) */}
        {confirmForceOpen ? (
          <div className="p-3.5 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 space-y-3">
            <div className="text-xs font-bold text-rose-900 dark:text-rose-200">
              {lock.staffName}-এর কাছ থেকে {displayOrderNumber} জোর করে টেকওভার করবেন?
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={busyAction === 'force'}
                onClick={onForceTakeover}
                className="w-full sm:flex-1 min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-[0.99] text-white text-sm font-bold shadow-xs transition disabled:opacity-50 cursor-pointer"
              >
                জোর করে টেকওভার
              </button>
              <button
                type="button"
                disabled={busyAction === 'force'}
                onClick={() => setConfirmForceOpen(false)}
                className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-bold transition disabled:opacity-50 cursor-pointer"
              >
                বাতিল
              </button>
            </div>
          </div>
        ) : (
          /* Stacked Full-Width Action Buttons (Mobile-First 360px friendly) */
          <div className="flex flex-col gap-2.5">
            {/* 1. Primary (Deep Teal): শুধু দেখুন */}
            <button
              type="button"
              data-testid="order-locked-view-only-btn"
              onClick={onViewReadOnly}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] active:scale-[0.99] text-white text-sm font-bold shadow-xs transition cursor-pointer"
            >
              শুধু দেখুন
            </button>

            {/* 2. Secondary (Teal Outline): অপেক্ষা করুন */}
            <button
              type="button"
              data-testid="order-locked-wait-btn"
              disabled={busyAction !== null || isWaiting}
              onClick={onJoinWaitQueue}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#FFF9EC] hover:bg-amber-50/90 active:scale-[0.99] border border-[#0F766E] text-[#0F766E] text-sm font-bold transition disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
            >
              {isWaiting
                ? `অপেক্ষা তালিকায় (#${toBanglaDigits(waitPosition)})`
                : 'অপেক্ষা করুন'}
            </button>

            {/* 3. Secondary (Teal Outline): টেকওভার চাই */}
            <button
              type="button"
              data-testid="order-locked-takeover-btn"
              disabled={busyAction !== null || isMyTakeoverPending}
              onClick={onRequestTakeover}
              className="w-full min-h-[44px] px-4 rounded-xl bg-white dark:bg-slate-900 hover:bg-[#FFF9EC] active:scale-[0.99] border border-[#0F766E] text-[#0F766E] text-sm font-bold transition disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
            >
              {isMyTakeoverPending
                ? `অনুরোধ পাঠানো হয়েছে (${toBanglaDigits(takeoverRemainingSec)} সে.)`
                : 'টেকওভার চাই'}
            </button>

            {/* 4. Super Admin Only (Soft Red Outline): জোর করে টেকওভার */}
            {isSuperAdmin && (
              <button
                type="button"
                data-testid="order-locked-force-takeover-btn"
                disabled={busyAction !== null}
                onClick={() => setConfirmForceOpen(true)}
                className="w-full min-h-[44px] px-4 rounded-xl bg-rose-50/50 hover:bg-rose-50 active:scale-[0.99] border border-rose-300 text-rose-700 text-sm font-bold transition disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
              >
                জোর করে টেকওভার
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
