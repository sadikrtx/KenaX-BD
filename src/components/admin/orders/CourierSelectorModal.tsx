import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Truck,
  Check,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Copy,
  RefreshCw,
  MessageCircle,
  ExternalLink,
  ArrowRight,
} from 'lucide-react';
import type { Order, SiteSettings } from '../../../types/index.ts';
import {
  getAllRegisteredCouriers,
  type CourierKhataSummaryResult,
  getCourierVerificationState,
  getZoneShortBanglaLabel,
  resolveAreaToDeliveryZone,
  getCourierRateForZone,
  isCourierRateLossForZone,
  getRecommendedCourierForOrder,
  executeCourierBookingForOrder,
  buildOrderWhatsAppTrackingHref,
  getOrderCodCollectible,
} from '../../../utils/deliveryZoneHelper.ts';
import { formatMoney, toBanglaDigits } from '../../../utils/orderStatusMachine.ts';
import { useCourierIntegrationStatus } from '../../../hooks/useCourierIntegrationStatus.ts';
import { buildStaffAuthHeaders } from '../../../lib/firebase.ts';

export interface BulkBookingOutcomeItem {
  orderId: string;
  customerName: string;
  success: boolean;
  trackingNumber?: string;
  trackingUrl?: string;
  errorReason?: string;
  whatsappHref?: string;
}

export interface CourierSelectorModalProps {
  mode?: 'single' | 'bulk';
  order?: Order | null;
  orders?: Order[];
  settings?: SiteSettings | null;
  courierKhataSummary: CourierKhataSummaryResult;
  actor?: { staffId?: string; staffName?: string; staffRole?: string };
  onClose: () => void;
  onBookingOrderUpdate?: (orderId: string, updates: Partial<Order>) => Promise<void> | void;
  onConfirm?: (payload: {
    courierName: string;
    trackingNumber: string;
    trackingUrl: string;
  }) => void;
  onNavigateToIntegration?: () => void;
  onBulkComplete?: (results: BulkBookingOutcomeItem[]) => void;
}

const COURIER_CHIP_STYLES: Record<string, { bg: string; text: string; short: string }> = {
  steadfast: { bg: 'bg-[#0F766E]', text: 'text-white', short: 'SF' },
  pathao: { bg: 'bg-rose-600', text: 'text-white', short: 'PT' },
  redx: { bg: 'bg-red-700', text: 'text-white', short: 'RX' },
  carrybee: { bg: 'bg-[#F2A007]', text: 'text-slate-950', short: 'CB' },
};

export const CourierSelectorModal: React.FC<CourierSelectorModalProps> = ({
  mode: explicitMode,
  order,
  orders = [],
  settings,
  courierKhataSummary,
  actor,
  onClose,
  onBookingOrderUpdate,
  onConfirm,
  onNavigateToIntegration,
  onBulkComplete,
}) => {
  const isBulkMode = explicitMode === 'bulk' || (orders.length > 0 && !order);
  const bulkList = useMemo(() => (isBulkMode ? orders : order ? [order] : []), [isBulkMode, orders, order]);
  const primaryOrder = bulkList[0];

  const registeredCouriers = useMemo(() => getAllRegisteredCouriers(settings), [settings]);

  const resolvedZone = useMemo(() => {
    if (!primaryOrder) {
      return resolveAreaToDeliveryZone({}, settings);
    }
    return resolveAreaToDeliveryZone(
      {
        division: primaryOrder.division || primaryOrder.customerDivision,
        district: primaryOrder.district,
        upazila: primaryOrder.upazila,
        area: primaryOrder.area,
        address: primaryOrder.fullAddress || primaryOrder.deliveryAddress || primaryOrder.address,
        deliveryZone:
          primaryOrder.deliveryZoneName ||
          (primaryOrder as any).deliveryZone ||
          (primaryOrder as any).deliveryType,
      },
      settings
    );
  }, [primaryOrder, settings]);

  const zoneShortBn = getZoneShortBanglaLabel(resolvedZone);

  const { hubStatusMap, hubCustomCouriers, manualCouriers } = useCourierIntegrationStatus();

  const recommendation = useMemo(() => {
    if (!primaryOrder) return null;
    return getRecommendedCourierForOrder(primaryOrder, courierKhataSummary, settings, hubStatusMap);
  }, [primaryOrder, courierKhataSummary, settings, hubStatusMap]);

  const firstVerifiedCourierId = useMemo(() => {
    const recId = recommendation?.courierId;
    if (recId && getCourierVerificationState(recId, settings, hubStatusMap).status === 'success') {
      return recId;
    }
    const found = registeredCouriers.find(
      (c) => getCourierVerificationState(c.id, settings, hubStatusMap).status === 'success'
    );
    if (found) return found.id;
    const hubFound = hubCustomCouriers.find((c) => c.status === 'connected' && !c.disconnected);
    return hubFound?.id || '';
  }, [registeredCouriers, hubCustomCouriers, recommendation?.courierId, settings, hubStatusMap]);

  const [selectedCourierId, setSelectedCourierId] = useState<string>(firstVerifiedCourierId);
  const [isBooking, setIsBooking] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  const [singleResult, setSingleResult] = useState<{
    success: boolean;
    courierName: string;
    trackingNumber?: string;
    trackingUrl?: string;
    errorReason?: string;
    whatsappHref?: string;
  } | null>(null);
  const [bulkResults, setBulkResults] = useState<BulkBookingOutcomeItem[] | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedManualId, setSelectedManualId] = useState<string>('');

  useEffect(() => {
    setSelectedCourierId(firstVerifiedCourierId);
    setSelectedManualId('');
    setSingleResult(null);
    setBulkResults(null);
    setBulkProgress(null);
  }, [primaryOrder?.id, isBulkMode, bulkList.length, firstVerifiedCourierId]);

  const mergedApiCouriers = useMemo(() => {
    const base = [...registeredCouriers];
    const seen = new Set(base.map((c) => c.id.toLowerCase()));
    for (const hc of hubCustomCouriers) {
      if (!seen.has(hc.id.toLowerCase())) {
        seen.add(hc.id.toLowerCase());
        base.push({
          id: hc.id,
          name: hc.name,
          nameBn: hc.name,
          matchKeys: [hc.name.toLowerCase(), hc.id.toLowerCase()],
          trackingUrlPattern: '',
          portalUrl: '',
          defaultApiBaseUrl: '',
          isCustom: true,
        });
      }
    }
    return base;
  }, [registeredCouriers, hubCustomCouriers]);

  if (!primaryOrder) return null;

  const isCourierHubOrSettingsVerified = (id: string): boolean => {
    if (getCourierVerificationState(id, settings, hubStatusMap).status === 'success') return true;
    const hubMatch = hubCustomCouriers.find((c) => c.id === id);
    return Boolean(hubMatch && hubMatch.status === 'connected' && !hubMatch.disconnected);
  };

  const selectedManualEntry =
    manualCouriers.find((m) => m.id === selectedManualId) || null;
  const selectedEntry =
    !selectedManualEntry ? mergedApiCouriers.find((c) => c.id === selectedCourierId) || null : null;
  const isSelectedVerified = Boolean(
    selectedEntry && isCourierHubOrSettingsVerified(selectedEntry.id)
  );
  const hasAnyVerifiedCourier = mergedApiCouriers.some((c) =>
    isCourierHubOrSettingsVerified(c.id)
  );

  const handleCopy = (val: string, key: string) => {
    if (!val) return;
    navigator.clipboard.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleExecuteManualHandover = async () => {
    if (!selectedManualEntry || isBooking) return;
    setIsBooking(true);
    try {
      const handoverSummary = !isBulkMode
        ? `${selectedManualEntry.name} (${selectedManualEntry.phone || 'ফোন নেই'})\nহাব: ${selectedManualEntry.hubAddress || '—'}\nঅর্ডার #${primaryOrder.id}\nনাম: ${primaryOrder.deliveryName || primaryOrder.customerName || '—'}\nফোন: ${primaryOrder.deliveryMobile || primaryOrder.customerMobile || primaryOrder.phone || '—'}\nCOD: ৳${Math.round(getOrderCodCollectible(primaryOrder))}`
        : `${selectedManualEntry.name} — ${bulkList.length}টি অর্ডার`;
      navigator.clipboard.writeText(handoverSummary).catch(() => {});

      for (const target of bulkList) {
        if (onBookingOrderUpdate) {
          await onBookingOrderUpdate(target.id, {
            courierName: selectedManualEntry.name,
            courierStatus: 'manual_handover',
          });
        } else if (!isBulkMode && onConfirm) {
          onConfirm({
            courierName: selectedManualEntry.name,
            trackingNumber: target.trackingNumber || '',
            trackingUrl: '',
          });
        }
      }

      if (isBulkMode) {
        const outcomes: BulkBookingOutcomeItem[] = bulkList.map((t) => ({
          orderId: t.id,
          customerName: t.deliveryName || t.customerName || 'গ্রাহক',
          success: true,
          trackingNumber: 'ম্যানুয়াল হ্যান্ডওভার',
        }));
        setBulkResults(outcomes);
        onBulkComplete?.(outcomes);
      } else {
        setSingleResult({
          success: true,
          courierName: selectedManualEntry.name,
          trackingNumber: 'ম্যানুয়াল হ্যান্ডওভার (API নেই)',
        });
      }
    } finally {
      setIsBooking(false);
    }
  };

  const handleExecuteBooking = async (retryTargets?: Order[]) => {
    if (selectedManualEntry && !retryTargets) {
      await handleExecuteManualHandover();
      return;
    }
    if (!selectedEntry || !isSelectedVerified || isBooking) return;
    setIsBooking(true);
    if (!retryTargets) setSingleResult(null);

    try {
      const authHeaders = await buildStaffAuthHeaders({});
      if (!isBulkMode && !retryTargets) {
        const res = await executeCourierBookingForOrder({
          order: primaryOrder,
          courierIdOrName: selectedEntry.id,
          settings,
          hubStatusMap,
          authHeaders,
          actor,
        });

        if (onBookingOrderUpdate && Object.keys(res.orderUpdates).length > 0) {
          await onBookingOrderUpdate(primaryOrder.id, res.orderUpdates);
        } else if (res.success && onConfirm) {
          onConfirm({
            courierName: res.courierName,
            trackingNumber: res.trackingNumber || '',
            trackingUrl: res.trackingUrl || '',
          });
        }

        const waHref =
          res.success && res.trackingNumber
            ? buildOrderWhatsAppTrackingHref(
                {
                  ...primaryOrder,
                  courierName: res.courierName,
                  trackingNumber: res.trackingNumber,
                  trackingUrl: res.trackingUrl,
                },
                settings,
                res.courierName,
                res.trackingNumber
              )
            : '';

        setSingleResult({
          success: res.success,
          courierName: res.courierName,
          trackingNumber: res.trackingNumber,
          trackingUrl: res.trackingUrl,
          errorReason: res.errorReason,
          whatsappHref: waHref,
        });
        return;
      }

      // Bulk mode (initial or retry of failed subset)
      const targets = retryTargets || bulkList;
      const outcomes: BulkBookingOutcomeItem[] = [];
      setBulkProgress({ done: 0, total: targets.length });

      for (let i = 0; i < targets.length; i += 1) {
        const target = targets[i];
        const res = await executeCourierBookingForOrder({
          order: target,
          courierIdOrName: selectedEntry.id,
          settings,
          hubStatusMap,
          authHeaders,
          actor,
          isBulk: true,
        });

        if (onBookingOrderUpdate && Object.keys(res.orderUpdates).length > 0) {
          await onBookingOrderUpdate(target.id, res.orderUpdates);
        }

        const waHref =
          res.success && res.trackingNumber
            ? buildOrderWhatsAppTrackingHref(
                {
                  ...target,
                  courierName: res.courierName,
                  trackingNumber: res.trackingNumber,
                  trackingUrl: res.trackingUrl,
                },
                settings,
                res.courierName,
                res.trackingNumber
              )
            : '';

        outcomes.push({
          orderId: target.id,
          customerName: target.deliveryName || target.customerName || 'গ্রাহক',
          success: res.success,
          trackingNumber: res.trackingNumber,
          trackingUrl: res.trackingUrl,
          errorReason: res.errorReason,
          whatsappHref: waHref,
        });
        setBulkProgress({ done: i + 1, total: targets.length });
      }

      if (retryTargets && bulkResults) {
        const byId = new Map(outcomes.map((o) => [o.orderId, o]));
        const merged = bulkResults.map((prev) => byId.get(prev.orderId) || prev);
        setBulkResults(merged);
        onBulkComplete?.(merged);
      } else {
        setBulkResults(outcomes);
        onBulkComplete?.(outcomes);
      }
    } finally {
      setIsBooking(false);
    }
  };

  const singleHandoverText = !isBulkMode
    ? [
        `অর্ডার: #${primaryOrder.id}`,
        `নাম: ${primaryOrder.deliveryName || primaryOrder.customerName || '—'}`,
        `ফোন: ${primaryOrder.deliveryMobile || primaryOrder.customerMobile || primaryOrder.phone || '—'}`,
        `ঠিকানা: ${primaryOrder.fullAddress || primaryOrder.deliveryAddress || '—'}${
          primaryOrder.district ? `, ${primaryOrder.district}` : ''
        }`,
        `COD: ৳${Math.round(getOrderCodCollectible(primaryOrder))}`,
      ].join('\n')
    : '';

  return (
    <div
      className="fixed inset-0 z-[125] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={isBooking ? undefined : onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl flex flex-col"
      >
        <div className="sm:hidden pt-2.5 flex justify-center">
          <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
        </div>

        {/* Clean Header */}
        <div className="px-4 sm:px-5 pt-4 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" />
            </span>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
              {isBulkMode
                ? `কুরিয়ারে বুকিং (${toBanglaDigits(bulkList.length)}টি অর্ডার)`
                : 'কুরিয়ারে বুকিং'}
            </h3>
          </div>
          <button
            type="button"
            disabled={isBooking}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-10 h-10 rounded-xl bg-[#FFF9EC] hover:bg-[#EAE0C8]/60 text-slate-700 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Bulk Outcome Summary Screen */}
          {bulkResults ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                  <div className="text-emerald-700 font-semibold">বুকিং সম্পন্ন</div>
                  <div className="text-xl font-extrabold text-emerald-900 tabular-nums mt-0.5">
                    {toBanglaDigits(bulkResults.filter((r) => r.success).length)}
                  </div>
                </div>
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3">
                  <div className="text-rose-700 font-semibold">ব্যর্থ</div>
                  <div className="text-xl font-extrabold text-rose-900 tabular-nums mt-0.5">
                    {toBanglaDigits(bulkResults.filter((r) => !r.success).length)}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-[#EAE0C8] divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {bulkResults.map((item) => (
                  <div key={item.orderId} className="p-3 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-slate-900">
                        #{item.orderId} · {item.customerName}
                      </div>
                      {item.success ? (
                        <div className="font-mono text-[#0F766E] font-bold">
                          ট্র্যাকিং: {item.trackingNumber}
                        </div>
                      ) : (
                        <div className="text-rose-700 font-semibold">{item.errorReason}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.success ? (
                        <>
                          {item.whatsappHref && (
                            <a
                              href={item.whatsappHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700"
                              title="WhatsApp খসড়া"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[11px]">
                            <CheckCircle2 className="w-3 h-3" />
                            বুকড
                          </span>
                        </>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-bold text-[11px]">
                          <AlertCircle className="w-3 h-3" />
                          ব্যর্থ
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : singleResult?.success ? (
            /* Single Booking Success Screen */
            <div className="bg-white rounded-2xl border border-emerald-200 p-4 space-y-3">
              <div className="flex items-center gap-2 text-emerald-800">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span className="text-sm font-extrabold">
                  {singleResult.courierName}-এ বুকিং সম্পন্ন হয়েছে
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-slate-500 font-semibold">ট্র্যাকিং আইডি</div>
                  <div className="text-base font-mono font-extrabold text-slate-900">
                    {singleResult.trackingNumber}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCopy(singleResult.trackingNumber || '', 'track')}
                    className="p-2 rounded-lg bg-white border border-slate-200 text-slate-700 cursor-pointer"
                  >
                    {copiedKey === 'track' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                  {singleResult.trackingUrl && (
                    <a
                      href={singleResult.trackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 rounded-lg bg-white border border-slate-200 text-[#0F766E]"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}
                </div>
              </div>

              {singleResult.whatsappHref && (
                <a
                  href={singleResult.whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>WhatsApp-এ ট্র্যাকিং খসড়া পাঠান</span>
                </a>
              )}
            </div>
          ) : (
            /* Courier Selection Form */
            <>
              {/* Order / Bulk Summary Strip */}
              <div className="rounded-xl bg-white border border-[#EAE0C8] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                {isBulkMode ? (
                  <div className="space-y-0.5">
                    <p className="font-extrabold text-slate-900">
                      নির্বাচিত অর্ডার: {toBanglaDigits(bulkList.length)}টি
                    </p>
                    <p className="text-slate-600 font-semibold truncate max-w-[360px]">
                      {bulkList.slice(0, 4).map((o) => `#${o.id}`).join(', ')}
                      {bulkList.length > 4 ? ` +আরো ${bulkList.length - 4}টি` : ''}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-extrabold text-slate-900 truncate">
                        অর্ডার #{primaryOrder.id} · {primaryOrder.deliveryName || primaryOrder.customerName}
                      </p>
                      <p className="text-slate-600 font-semibold">
                        জোন: <span className="text-[#0F766E] font-bold">{zoneShortBn}</span> · গ্রাহক চার্জ:{' '}
                        <strong className="text-slate-900 tabular-nums">
                          {formatMoney(resolvedZone.charge, true)}
                        </strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(singleHandoverText, 'info')}
                      className="min-h-[36px] px-3 rounded-lg bg-[#FFF9EC] hover:bg-[#EAE0C8]/60 border border-[#EAE0C8] text-[#0F766E] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedKey === 'info' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === 'info' ? 'কপি হয়েছে' : 'তথ্য কপি'}</span>
                    </button>
                  </>
                )}
              </div>

              {/* Single Failure Banner with Retry Context */}
              {singleResult && !singleResult.success && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 flex items-start gap-2.5 text-xs text-rose-900">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1 flex-1">
                    <div className="font-extrabold">বুকিং ব্যর্থ হয়েছে</div>
                    <div className="font-medium">{singleResult.errorReason}</div>
                  </div>
                </div>
              )}

              {/* No Verified Courier Warning + Direct Link to Integration */}
              {!hasAnyVerifiedCourier && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                  <div className="flex items-center gap-2 font-bold">
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>Integration ট্যাবে অন্তত একটি কুরিয়ার যাচাই করুন</span>
                  </div>
                  {onNavigateToIntegration && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateToIntegration();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Integration-এ যান</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {/* Registered Couriers Grid (Built-in + Custom, Verified-gated) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {mergedApiCouriers.map((entry) => {
                  const isVerified = isCourierHubOrSettingsVerified(entry.id);
                  const isSelected = !selectedManualEntry && selectedCourierId === entry.id && isVerified;
                  const isSuggested = recommendation?.courierId === entry.id;
                  const chip = COURIER_CHIP_STYLES[entry.id] || {
                    bg: 'bg-[#0F766E]',
                    text: 'text-white',
                    short: entry.name.slice(0, 2).toUpperCase(),
                  };

                  const account = (courierKhataSummary.couriers as Record<string, any>)[entry.id];
                  const zonePerf =
                    account?.zonePerformance?.[resolvedZone.id] ||
                    account?.zonePerformance?.[zoneShortBn];
                  const successRate =
                    zonePerf && zonePerf.total > 0 && zonePerf.rate !== null
                      ? zonePerf.rate
                      : account && account.successRatePercent !== null
                      ? account.successRatePercent
                      : null;

                  const ownerRate = getCourierRateForZone(entry.id, resolvedZone.id, settings);
                  const isLoss = isCourierRateLossForZone(ownerRate, resolvedZone.charge);

                  return (
                    <div
                      key={entry.id}
                      onClick={() => {
                        if (isVerified && !isBooking) {
                          setSelectedManualId('');
                          setSelectedCourierId(entry.id);
                        }
                      }}
                      role="button"
                      tabIndex={isVerified ? 0 : -1}
                      aria-disabled={!isVerified}
                      onKeyDown={(e) => {
                        if (isVerified && !isBooking && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          setSelectedManualId('');
                          setSelectedCourierId(entry.id);
                        }
                      }}
                      className={`relative text-left rounded-2xl p-3.5 border-2 transition-all flex flex-col justify-between gap-2.5 ${
                        !isVerified
                          ? 'bg-slate-50 border-slate-200 opacity-75 cursor-not-allowed'
                          : isSelected
                          ? 'bg-teal-50/75 border-[#0F766E] shadow-sm cursor-pointer'
                          : 'bg-white border-[#EAE0C8] hover:border-[#0F766E]/50 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-9 h-9 rounded-xl font-extrabold text-xs flex items-center justify-center shrink-0 ${chip.bg} ${chip.text}`}
                          >
                            {chip.short}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-extrabold text-slate-900 truncate">
                              {entry.name}
                            </p>
                            {!isBulkMode && (
                              <p className="text-[11px] font-semibold text-slate-600 tabular-nums mt-0.5">
                                কুরিয়ার খরচ: ৳{ownerRate}
                              </p>
                            )}
                          </div>
                        </div>

                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                            isSelected
                              ? 'bg-[#0F766E] border-[#0F766E] text-white'
                              : 'bg-white border-slate-300'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3" />}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {isSuggested && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F2A007] text-slate-950 font-extrabold">
                            <Sparkles className="w-3 h-3" />
                            <span>প্রস্তাবিত</span>
                          </span>
                        )}

                        {successRate !== null && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold tabular-nums">
                            সফলতা {toBanglaDigits(Math.round(successRate))}%
                          </span>
                        )}

                        {!isBulkMode && isLoss && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 font-bold">
                            এই জোনে লোকসান
                          </span>
                        )}

                        {isVerified ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold bg-teal-50 text-[#0F766E] border border-teal-200">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>সংযুক্ত</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                            <AlertCircle className="w-3 h-3" />
                            <span>Integration-এ সংযোগ যাচাই বাকি</span>
                          </span>
                        )}
                      </div>

                      {!isVerified && onNavigateToIntegration && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onClose();
                            onNavigateToIntegration();
                          }}
                          className="self-start text-[11px] font-bold text-[#0F766E] hover:underline cursor-pointer"
                        >
                          Integration-এ যান →
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Manual Couriers (No API — Handover Only) */}
              {manualCouriers.length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="text-xs font-extrabold text-slate-700">ম্যানুয়াল কুরিয়ার</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {manualCouriers.map((mc) => {
                      const isSel = selectedManualId === mc.id;
                      return (
                        <button
                          key={mc.id}
                          type="button"
                          onClick={() => {
                            if (!isBooking) {
                              setSelectedCourierId('');
                              setSelectedManualId(mc.id);
                            }
                          }}
                          className={`text-left rounded-2xl p-3.5 border-2 transition-all flex flex-col gap-1.5 cursor-pointer ${
                            isSel
                              ? 'bg-amber-50/70 border-[#F2A007] shadow-sm'
                              : 'bg-white border-[#EAE0C8] hover:border-[#F2A007]/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-extrabold text-slate-900 truncate">
                              {mc.name}
                            </span>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                              ম্যানুয়াল কুরিয়ার (API নেই)
                            </span>
                          </div>
                          {mc.phone && (
                            <p className="text-xs font-mono text-slate-700">ফোন: {mc.phone}</p>
                          )}
                          {mc.hubAddress && (
                            <p className="text-[11px] text-slate-600 line-clamp-2">
                              হাব: {mc.hubAddress}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {bulkProgress && (
                <div className="rounded-xl bg-white border border-[#EAE0C8] p-3 text-xs font-bold text-[#0F766E] flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>
                    বুকিং চলছে ({toBanglaDigits(bulkProgress.done)} / {toBanglaDigits(bulkProgress.total)})
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-5 border-t border-[#EAE0C8] bg-white sm:rounded-b-2xl flex flex-wrap items-center justify-end gap-2.5">
          {bulkResults ? (
            <>
              {bulkResults.some((r) => !r.success) && selectedEntry && isSelectedVerified && (
                <button
                  type="button"
                  disabled={isBooking}
                  onClick={() => {
                    const failedIds = new Set(bulkResults.filter((r) => !r.success).map((r) => r.orderId));
                    const failedOrders = bulkList.filter((o) => failedIds.has(o.id));
                    if (failedOrders.length > 0) {
                      handleExecuteBooking(failedOrders);
                    }
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${isBooking ? 'animate-spin' : ''}`} />
                  <span>ব্যর্থগুলো পুনরায় চেষ্টা করুন</span>
                </button>
              )}
              <button
                type="button"
                disabled={isBooking}
                onClick={onClose}
                className="w-full sm:w-auto min-h-[44px] px-6 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-sm font-extrabold cursor-pointer"
              >
                সম্পন্ন
              </button>
            </>
          ) : singleResult?.success ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto min-h-[44px] px-6 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-sm font-extrabold cursor-pointer"
            >
              সম্পন্ন
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={isBooking}
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-bold cursor-pointer disabled:opacity-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={(!isSelectedVerified && !selectedManualEntry) || isBooking}
                onClick={() => handleExecuteBooking()}
                className="flex-1 sm:flex-none min-h-[44px] px-6 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                {isBooking ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Truck className="w-4 h-4" />
                )}
                <span>
                  {isBooking
                    ? 'বুকিং হচ্ছে...'
                    : selectedManualEntry
                    ? 'ম্যানুয়াল হ্যান্ডওভার সংরক্ষণ ও কপি'
                    : singleResult && !singleResult.success
                    ? 'পুনরায় চেষ্টা করুন'
                    : isBulkMode
                    ? `কুরিয়ারে বুকিং (${toBanglaDigits(bulkList.length)})`
                    : selectedEntry
                    ? `কুরিয়ারে বুকিং (${selectedEntry.name})`
                    : 'কুরিয়ারে বুকিং'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
