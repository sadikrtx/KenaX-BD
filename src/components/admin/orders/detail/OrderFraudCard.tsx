import React, { useMemo } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  RefreshCw,
  Truck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
  Phone,
  MessageCircle,
} from 'lucide-react';
import type { CourierFraudReport, Order, SiteSettings } from '../../../../types/index.ts';
import {
  formatBanglaOrderDateTime,
  toBanglaDigits,
} from '../../../../utils/orderStatusMachine.ts';
import {
  buildMergedCourierRegistry,
  buildTelHref,
  buildWhatsAppAdvanceHref,
  computeFraudEvaluation,
  getContactActionsForBand,
  getSharedFraudSettings,
} from '../../AdminCourierFraudChecker.tsx';
import { useCourierIntegrationStatus } from '../../../../hooks/useCourierIntegrationStatus.ts';
import {
  ORDER_CARD_CLASS,
  ORDER_SECTION_HEADER_CLASS,
  ORDER_SECTION_ICON_CLASS,
  ORDER_SECTION_TITLE_CLASS,
} from './orderDetailTheme.ts';

interface OrderFraudCardProps {
  order: Order;
  allOrders?: Order[];
  settings?: SiteSettings | null;
  fraudReport: CourierFraudReport | null;
  isChecking: boolean;
  courierApiConfigured: boolean;
  isBn: boolean;
  onRunCheck: () => void;
}

/**
 * A6 + ADDENDUM FC & FC2: Inline Courier Fraud Check Card (NO pop-up, NO timeline write).
 * Displays the exact same Risk Band, one-line করণীয়, per-courier configured states,
 * and risk-band contact actions (Call / WhatsApp) as the Fraud Checker page.
 */
export const OrderFraudCard: React.FC<OrderFraudCardProps> = ({
  order,
  allOrders,
  settings,
  fraudReport,
  isChecking,
  courierApiConfigured,
  isBn,
  onRunCheck,
}) => {
  const { hubStatusMap, hubCustomCouriers } = useCourierIntegrationStatus();
  const { threshold, advanceFee } = useMemo(
    () => getSharedFraudSettings(settings),
    [settings]
  );

  const registeredCouriers = useMemo(
    () => buildMergedCourierRegistry(settings, hubCustomCouriers),
    [settings, hubCustomCouriers]
  );

  const customerPhone =
    order.deliveryMobile || order.customerMobile || order.phone || '';

  // Build effective report ONLY from a genuine completed check (never a failed/fabricated fallback)
  const effectiveReport = useMemo<CourierFraudReport | null>(() => {
    if (fraudReport && !fraudReport.checkFailed && Boolean(fraudReport.checkedAt)) {
      return fraudReport;
    }
    const stored = order.courierCheckSummary;
    if (!stored || !stored.checkedAt) return null;
    const total = Number(stored.totalOrders || 0);
    const delivered = Number(stored.deliveredOrders || 0);
    const cancelled = Number(stored.cancelledOrders ?? stored.returnedOrders ?? 0);
    return {
      phone: customerPhone,
      totalOrders: total,
      deliveredOrders: delivered,
      cancelledOrders: cancelled,
      returnedOrders: Number(stored.returnedOrders ?? cancelled),
      successRate: Number(stored.successRate || 0),
      cancelledRate: total > 0 ? Math.round((cancelled / total) * 100) : 0,
      riskLevel: (stored.riskLevel as any) || 'no_data',
      courierSource: order.courierName || 'SteadFast',
      checkedAt: stored.checkedAt,
    };
  }, [fraudReport, order, customerPhone]);

  const evaluation = useMemo(
    () =>
      effectiveReport
        ? computeFraudEvaluation(effectiveReport, threshold, advanceFee, {
            registeredCouriers,
            hubStatusMap,
            settings,
            orders: allOrders,
          })
        : null,
    [effectiveReport, threshold, advanceFee, registeredCouriers, hubStatusMap, settings, allOrders]
  );

  const contactActions = useMemo(
    () =>
      evaluation
        ? getContactActionsForBand(evaluation.bandKey, evaluation.noConfiguredCouriers)
        : { showCall: false, showWhatsApp: false },
    [evaluation]
  );

  const telHref = useMemo(() => buildTelHref(customerPhone), [customerPhone]);
  const whatsappHref = useMemo(
    () =>
      buildWhatsAppAdvanceHref(
        customerPhone,
        order.customerName || (order as any).deliveryName || null,
        advanceFee,
        settings
      ),
    [customerPhone, order, advanceFee, settings]
  );

  const bandStyles = useMemo(() => {
    if (!evaluation) {
      return {
        badge: 'bg-slate-100 text-slate-700 border-slate-200',
        adviceBox: 'bg-slate-50 border-slate-200 text-slate-700',
        headerIcon: <ShieldQuestion className="w-4.5 h-4.5" />,
        adviceIcon: <Info className="w-4 h-4 text-slate-500 shrink-0" />,
      };
    }
    if (evaluation.noConfiguredCouriers || evaluation.bandKey === 'no_data') {
      return {
        badge: 'bg-slate-100 text-slate-700 border-slate-200',
        adviceBox: 'bg-slate-50 border-slate-200 text-slate-800',
        headerIcon: <ShieldQuestion className="w-4.5 h-4.5 text-slate-600" />,
        adviceIcon: <Info className="w-4 h-4 text-slate-500 shrink-0" />,
      };
    }
    if (evaluation.bandKey === 'safe') {
      return {
        badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        adviceBox: 'bg-emerald-50/70 border-emerald-200 text-emerald-900',
        headerIcon: <ShieldCheck className="w-4.5 h-4.5 text-emerald-700" />,
        adviceIcon: <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />,
      };
    }
    if (evaluation.bandKey === 'caution') {
      return {
        badge: 'bg-amber-50 text-amber-900 border-amber-300',
        adviceBox: 'bg-amber-50 border-amber-300 text-amber-950',
        headerIcon: <AlertTriangle className="w-4.5 h-4.5 text-[#F2A007]" />,
        adviceIcon: <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0" />,
      };
    }
    return {
      badge: 'bg-rose-50 text-rose-800 border-rose-200',
      adviceBox: 'bg-rose-50 border-rose-200 text-rose-900',
      headerIcon: <ShieldAlert className="w-4.5 h-4.5 text-rose-600" />,
      adviceIcon: <XCircle className="w-4 h-4 text-rose-600 shrink-0" />,
    };
  }, [evaluation]);

  const checkedAt =
    effectiveReport && !effectiveReport.checkFailed && effectiveReport.checkedAt
      ? effectiveReport.checkedAt
      : undefined;
  const hasAnyHubConfigured = Object.values(hubStatusMap).some(
    (entry) => entry.status === 'connected' && !entry.disconnected
  );
  const isEffectiveConfigured = courierApiConfigured || hasAnyHubConfigured;

  return (
    <section id="order-section-fraud" className={`${ORDER_CARD_CLASS} space-y-3.5`}>
      {/* Header */}
      <div className={ORDER_SECTION_HEADER_CLASS}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={ORDER_SECTION_ICON_CLASS}>
            {bandStyles.headerIcon}
          </span>
          <h2 className={ORDER_SECTION_TITLE_CLASS}>
            {isBn ? 'ফ্রড চেক' : 'Fraud Check'}
          </h2>
        </div>

        <button
          type="button"
          disabled={isChecking}
          onClick={onRunCheck}
          className="min-h-[40px] sm:min-h-[36px] px-3 rounded-xl border border-[#0F766E]/25 bg-white hover:bg-[#0F766E] hover:text-white text-[#0F766E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 shrink-0 print:hidden"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
          <span>
            {isChecking
              ? isBn
                ? 'চেক হচ্ছে...'
                : 'Checking...'
              : evaluation
                ? isBn
                  ? 'আবার চেক'
                  : 'Re-check'
                : isBn
                  ? 'চেক করুন'
                  : 'Check'}
          </span>
        </button>
      </div>

      {/* Honest Error State when Worker check fails */}
      {fraudReport?.checkFailed && !isChecking ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800 space-y-0.5"
        >
          <div className="font-semibold flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
            <span>{isBn ? 'ফ্রড চেক ব্যর্থ হয়েছে' : 'Fraud check failed'}</span>
          </div>
          <p className="font-mono text-[11px] text-red-700 break-words">
            {fraudReport.riskReason || (isBn ? 'Worker থেকে সাড়া পাওয়া যায়নি।' : 'Worker request failed.')}
          </p>
        </div>
      ) : null}

      {/* Inline Loading State */}
      {isChecking && !evaluation ? (
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 flex items-center gap-2.5 text-xs font-medium text-slate-700">
          <RefreshCw className="w-4 h-4 text-[#0F766E] animate-spin shrink-0" />
          <span>
            {isBn ? 'কুরিয়ার ইতিহাস যাচাই করা হচ্ছে...' : 'Checking courier delivery history...'}
          </span>
        </div>
      ) : !evaluation ? (
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600">
          <p className="font-medium">
            {isEffectiveConfigured
              ? isBn
                ? 'ফলাফল এখনো লোড হয়নি — উপরের বাটনে ক্লিক করে ইনলাইনে চেক করুন।'
                : 'Not checked yet — click above to run inline check.'
              : isBn
                ? 'কোনো কুরিয়ার ইন্টিগ্রেশন কনফিগার করা নেই — Integration থেকে সংযোগ দিন।'
                : 'No courier integration configured yet.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Risk Band + Real 4-Metric Summary */}
          {(() => {
            const isLiveSource =
              Boolean(effectiveReport?.checkedAt) &&
              typeof effectiveReport?.courierSource === 'string' &&
              effectiveReport.courierSource.trim().length > 0 &&
              !effectiveReport.courierSource.toLowerCase().includes('kenax') &&
              !effectiveReport.courierSource.toLowerCase().includes('order history') &&
              effectiveReport.courierSource !== 'unconfigured';
            const showUnconfiguredNotice = evaluation.noConfiguredCouriers && !isLiveSource;
            const liveSuccessRate = effectiveReport?.successRate ?? 0;
            const liveBadgeLabel = showUnconfiguredNotice
              ? 'কনফিগার করা নেই'
              : effectiveReport && effectiveReport.totalOrders > 0
                ? liveSuccessRate < threshold
                  ? 'উচ্চ ঝুঁকি'
                  : liveSuccessRate < Math.min(100, threshold + 10)
                    ? 'সতর্ক'
                    : 'নিরাপদ'
                : evaluation.bandLabel;
            return (
              <div className="rounded-lg bg-slate-50/70 border border-slate-200 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border ${bandStyles.badge}`}
                  >
                    {liveBadgeLabel}
                  </span>
                  {!showUnconfiguredNotice && effectiveReport && (
                    <span className="text-[11px] font-mono text-slate-500">
                      Total: {effectiveReport.totalOrders}
                    </span>
                  )}
                </div>

                {showUnconfiguredNotice ? (
                  <p className="text-xs font-medium text-slate-600">
                    কোনো কুরিয়ার ইন্টিগ্রেশন কনফিগার করা নেই।
                  </p>
                ) : effectiveReport && effectiveReport.totalOrders > 0 ? (
                  <div className="grid grid-cols-4 gap-1.5 text-center tabular-nums font-mono">
                    <div className="rounded-md bg-white border border-slate-200 py-1.5 px-1">
                      <span className="text-[10px] font-sans font-medium text-slate-500 block">Delivered</span>
                      <span className="text-sm font-bold text-emerald-700">
                        {effectiveReport.deliveredOrders}
                      </span>
                    </div>
                    <div className="rounded-md bg-white border border-slate-200 py-1.5 px-1">
                      <span className="text-[10px] font-sans font-medium text-slate-500 block">Return</span>
                      <span className="text-sm font-bold text-amber-700">
                        {effectiveReport.returnedOrders ?? 0}
                      </span>
                    </div>
                    <div className="rounded-md bg-white border border-slate-200 py-1.5 px-1">
                      <span className="text-[10px] font-sans font-medium text-slate-500 block">Cancel</span>
                      <span className="text-sm font-bold text-red-600">
                        {effectiveReport.cancelledOrders}
                      </span>
                    </div>
                    <div className="rounded-md bg-white border border-slate-200 py-1.5 px-1">
                      <span className="text-[10px] font-sans font-medium text-slate-500 block">Success</span>
                      <span className="text-sm font-bold text-slate-900">
                        {effectiveReport.successRate}%
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs font-medium text-slate-600">
                    এই নম্বরের কোনো ডেলিভারি ইতিহাস পাওয়া যায়নি।
                  </p>
                )}
              </div>
            );
          })()}

          {/* One-line করণীয় Advice + Risk-Band Contact Icon Actions (ADDENDUM FC2) */}
          <div
            className={`rounded-xl border p-3 flex items-center justify-between gap-2 text-xs font-bold ${bandStyles.adviceBox}`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {bandStyles.adviceIcon}
              <p className="leading-relaxed">
                <span className="mr-1">করণীয়:</span>
                <span>{evaluation.adviceText}</span>
              </p>
            </div>

            {(contactActions.showWhatsApp || contactActions.showCall) && customerPhone && (
              <div className="flex items-center gap-1.5 shrink-0">
                {contactActions.showWhatsApp && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="হোয়াটসঅ্যাপ মেসেজ"
                    title="হোয়াটসঅ্যাপ মেসেজ"
                    className="min-h-[36px] min-w-[36px] rounded-lg bg-[#0F766E] hover:bg-[#0D665F] text-white flex items-center justify-center transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                  </a>
                )}
                {contactActions.showCall && (
                  <a
                    href={telHref}
                    aria-label="কল করুন"
                    title="কল করুন"
                    className="min-h-[36px] min-w-[36px] rounded-lg bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 flex items-center justify-center transition-colors"
                  >
                    <Phone className="w-4 h-4 text-[#0F766E]" />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Per-Courier Breakdown (Configured vs Unconfigured) */}
          {!evaluation.noConfiguredCouriers && (
            <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
              {evaluation.courierRows.map((row) => (
                <div
                  key={row.courierId}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Truck className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                    <span className="font-bold text-slate-800 truncate">
                      {row.courierName}
                    </span>
                  </div>

                  {row.state === 'data' ? (
                    <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0 tabular-nums">
                      <span className="text-slate-600 font-semibold">
                        {toBanglaDigits(row.deliveredOrders)}/
                        {toBanglaDigits(row.totalOrders)}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 font-bold">
                        {toBanglaDigits(row.successRate)}%
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 font-bold">
                        বাতিল {toBanglaDigits(row.cancelledRate)}%
                      </span>
                    </div>
                  ) : row.state === 'no_data' ? (
                    <span className="text-[11px] font-medium text-slate-400">তথ্য নেই</span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-semibold">
                      কনফিগার করা নেই
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {checkedAt && (
            <p className="text-[11px] text-slate-500">
              সর্বশেষ যাচাই:{' '}
              {formatBanglaOrderDateTime(checkedAt, true, { includeWeekday: false })}
            </p>
          )}
        </div>
      )}
    </section>
  );
};
