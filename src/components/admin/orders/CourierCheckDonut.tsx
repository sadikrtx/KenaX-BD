import React from 'react';
import { RefreshCw, X, Loader2 } from 'lucide-react';
import { WhatsAppIcon as SiWhatsapp } from '../../common/BrandSocialIcons';
import type { CourierBreakdownItem, CourierFraudReport, Order } from '../../../types/index.ts';
import { useChartTheme } from '../../../utils/chartTheme';

interface CourierCheckDonutProps {
  totalOrders?: number;
  deliveredOrders?: number;
  cancelledOrders?: number;
  successRate?: number;
  cancelledRate?: number;
  isConfigured?: boolean;
  isLoading?: boolean;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

/**
 * Clean fixed-size SVG donut ring for Courier Check performance.
 * Green = delivered/success share, Red = cancelled share, Neutral grey = no data / unconfigured.
 * Renders ZERO numbers, percentages, or labels inside or beside the ring.
 */
export const CourierCheckDonut: React.FC<CourierCheckDonutProps> = ({
  totalOrders = 0,
  deliveredOrders = 0,
  cancelledOrders = 0,
  successRate,
  cancelledRate,
  isConfigured = true,
  isLoading = false,
  size = 28,
  strokeWidth = 4.5,
  className = '',
}) => {
  const ct = useChartTheme();
  const radius = (size - strokeWidth) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  const hasHistory = isConfigured && !isLoading && totalOrders > 0;

  let greenRatio = 0;
  let redRatio = 0;

  if (hasHistory) {
    if (deliveredOrders > 0 || cancelledOrders > 0) {
      const denom = Math.max(totalOrders, deliveredOrders + cancelledOrders);
      greenRatio = Math.max(0, Math.min(1, deliveredOrders / denom));
      redRatio = Math.max(0, Math.min(1 - greenRatio, cancelledOrders / denom));
    } else if (typeof successRate === 'number' || typeof cancelledRate === 'number') {
      const s = Math.max(0, Math.min(100, successRate ?? 0));
      const c = Math.max(0, Math.min(100 - s, cancelledRate ?? (100 - s)));
      greenRatio = s / 100;
      redRatio = c / 100;
    }
  }

  const greenLength = greenRatio * circumference;
  const redLength = redRatio * circumference;

  return (
    <span
      style={{ width: size, height: size }}
      className={`inline-flex items-center justify-center shrink-0 select-none ${
        isLoading ? 'animate-pulse' : ''
      } ${className}`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="block -rotate-90"
        aria-hidden="true"
      >
        {/* Base neutral ring */}
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className={
            hasHistory
              ? 'stroke-slate-200 dark:stroke-slate-700'
              : 'stroke-slate-300 dark:stroke-slate-600'
          }
        />

        {/* Green arc: delivery success rate */}
        {hasHistory && greenLength > 0.01 && (
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={ct.series('#16A34A')}
            strokeWidth={strokeWidth}
            strokeDasharray={`${greenLength} ${Math.max(0, circumference - greenLength)}`}
            strokeDashoffset={0}
            strokeLinecap="butt"
          />
        )}

        {/* Red arc: cancelled rate */}
        {hasHistory && redLength > 0.01 && (
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={ct.series('#DC2626')}
            strokeWidth={strokeWidth}
            strokeDasharray={`${redLength} ${Math.max(0, circumference - redLength)}`}
            strokeDashoffset={-greenLength}
            strokeLinecap="butt"
          />
        )}
      </svg>
    </span>
  );
};

interface CourierCheckDetailsModalProps {
  order: Order;
  report: CourierFraudReport | null;
  isConfigured: boolean;
  isRefreshing?: boolean;
  onRefresh?: () => void;
  onSendAdvanceFeeWhatsApp?: (order: Order, e?: React.MouseEvent) => void;
  onClose: () => void;
}

export const CourierCheckDetailsModal: React.FC<CourierCheckDetailsModalProps> = ({
  order,
  report,
  isConfigured,
  isRefreshing = false,
  onRefresh,
  onSendAdvanceFeeWhatsApp,
  onClose,
}) => {
  const customerName = order.deliveryName || order.customerName || 'Guest Customer';
  const phone = report?.phone || order.deliveryMobile || order.customerMobile || order.phone || '';

  const totalOrders = report?.totalOrders ?? order.courierCheckSummary?.totalOrders ?? 0;
  const deliveredOrders = report?.deliveredOrders ?? order.courierCheckSummary?.deliveredOrders ?? 0;
  const cancelledOrders =
    report?.cancelledOrders ??
    report?.returnedOrders ??
    order.courierCheckSummary?.cancelledOrders ??
    order.courierCheckSummary?.returnedOrders ??
    0;

  const successRate =
    totalOrders > 0
      ? Math.max(
          0,
          Math.min(
            100,
            typeof report?.successRate === 'number'
              ? Math.round(report.successRate)
              : typeof order.courierCheckSummary?.successRate === 'number'
              ? Math.round(order.courierCheckSummary.successRate)
              : Math.round((deliveredOrders / totalOrders) * 100)
          )
        )
      : 0;

  const cancelledRate =
    totalOrders > 0
      ? Math.max(
          0,
          Math.min(
            100,
            typeof report?.cancelledRate === 'number'
              ? Math.round(report.cancelledRate)
              : Math.round((cancelledOrders / totalOrders) * 100)
          )
        )
      : 0;

  const breakdown: CourierBreakdownItem[] = Array.isArray(report?.courierBreakdown)
    ? report!.courierBreakdown.filter((item) => item && item.totalOrders > 0)
    : [];

  const hasData = totalOrders > 0;

  return (
    <div
      className="fixed inset-0 z-[130] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
              Courier Check
            </h4>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
              {customerName}
              {phone ? ` · ${phone}` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close courier check details"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {!hasData ? (
            <div className="py-6 flex flex-col items-center justify-center text-center gap-3">
              <CourierCheckDonut
                totalOrders={0}
                isConfigured={isConfigured}
                isLoading={isRefreshing}
                size={68}
                strokeWidth={9}
              />
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {!isConfigured
                  ? 'No courier API configured.'
                  : isRefreshing
                  ? 'Checking courier history...'
                  : 'No delivery history found for this phone number.'}
              </p>
            </div>
          ) : (
            <>
              {/* Donut + Legend Summary */}
              <div className="flex items-center gap-5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
                <CourierCheckDonut
                  totalOrders={totalOrders}
                  deliveredOrders={deliveredOrders}
                  cancelledOrders={cancelledOrders}
                  successRate={successRate}
                  cancelledRate={cancelledRate}
                  isConfigured={true}
                  isLoading={isRefreshing}
                  size={68}
                  strokeWidth={10}
                />
                <div className="flex-1 grid grid-cols-2 gap-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A] shrink-0" />
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Success</div>
                      <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {successRate}%
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626] shrink-0" />
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Cancelled</div>
                      <div className="text-sm font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                        {cancelledRate}%
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Counts Grid */}
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Total Checked
                  </div>
                  <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {totalOrders}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Delivered
                  </div>
                  <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                    {deliveredOrders}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-400">
                    Cancelled
                  </div>
                  <div className="text-lg font-bold text-rose-700 dark:text-rose-400 tabular-nums mt-0.5">
                    {cancelledOrders}
                  </div>
                </div>
              </div>

              {/* Per-Courier Breakdown (when > 1 courier has data) */}
              {breakdown.length > 1 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Per-Courier Breakdown
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800 text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-1.5 px-3">Courier</th>
                        <th className="py-1.5 px-2 text-right">Total</th>
                        <th className="py-1.5 px-2 text-right">Delivered</th>
                        <th className="py-1.5 px-2 text-right">Cancelled</th>
                        <th className="py-1.5 px-3 text-right">Success</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {breakdown.map((item) => (
                        <tr key={item.courier} className="text-slate-700 dark:text-slate-200">
                          <td className="py-1.5 px-3 font-medium">{item.courier}</td>
                          <td className="py-1.5 px-2 text-right">{item.totalOrders}</td>
                          <td className="py-1.5 px-2 text-right text-emerald-700 dark:text-emerald-400 font-medium">
                            {item.deliveredOrders}
                          </td>
                          <td className="py-1.5 px-2 text-right text-rose-600 dark:text-rose-400 font-medium">
                            {item.cancelledOrders}
                          </td>
                          <td className="py-1.5 px-3 text-right font-semibold">
                            {item.successRate}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-slate-800/40 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {isConfigured && onRefresh && (
              <button
                type="button"
                disabled={isRefreshing}
                onClick={onRefresh}
                className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isRefreshing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Refresh</span>
              </button>
            )}
            {hasData && onSendAdvanceFeeWhatsApp && phone && (
              <button
                type="button"
                onClick={(e) => onSendAdvanceFeeWhatsApp(order, e)}
                className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <SiWhatsapp className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
