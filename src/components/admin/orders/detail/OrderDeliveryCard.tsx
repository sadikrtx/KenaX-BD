import React, { useState, useEffect, useMemo } from 'react';
import {
  Truck,
  Copy,
  Check,
  ExternalLink,
  MapPin,
  RotateCcw,
  PackageCheck,
  Send,
  StickyNote,
  Pencil,
  AlertCircle,
  CheckCircle2,
  X,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import type { Order, SiteSettings } from '../../../../types/index.ts';
import {
  buildCourierHandoverText,
  computeOrderFinancials,
  formatMoney,
  normalizeCanonicalStage,
} from '../../../../utils/orderStatusMachine.ts';
import {
  buildOrderWhatsAppTrackingHref,
  getCourierRegistryEntry,
  getCourierVerificationState,
  getZoneShortBanglaLabel,
  normalizeCourierBrandName,
  resolveAreaToDeliveryZone,
  getOrderCodCollectible,
} from '../../../../utils/deliveryZoneHelper.ts';
import { useCourierIntegrationStatus } from '../../../../hooks/useCourierIntegrationStatus.ts';
import {
  ORDER_CARD_CLASS,
  ORDER_SECTION_HEADER_CLASS,
  ORDER_SECTION_ICON_CLASS,
  ORDER_SECTION_TITLE_CLASS,
} from './orderDetailTheme.ts';

interface OrderDeliveryCardProps {
  order: Order;
  allOrders?: Order[];
  settings?: SiteSettings | null;
  canManageDelivery: boolean;
  canChangeStatus: boolean;
  isSuperAdmin: boolean;
  isReadOnly: boolean;
  isBn: boolean;
  onOpenCourierBooking: () => void;
  onSendToCourier?: () => Promise<{ success: boolean; trackingCode?: string; message?: string }>;
  onRetryBooking?: (courierName?: string) => Promise<{ success: boolean; trackingCode?: string; message?: string }>;
  onNavigateToIntegration?: () => void;
  onSaveDeliveryNote?: (note: string) => Promise<void> | void;
  onStartReturn: () => void;
}

/**
 * Delivery & Courier Card with:
 * - A2: Delivery charge source from single zone settings (`settings.deliveryZones`), showing live zone rate & mismatch notice
 * - A3: Delivery note ("নোট যোগ করুন") saved onto order and included on Packing Slip print
 * - A4: Primary "কুরিয়ারে পাঠান" consignment button gated on assigned courier + verified connection with 1-step confirmation
 */
export const OrderDeliveryCard: React.FC<OrderDeliveryCardProps> = ({
  order,
  allOrders,
  settings,
  canManageDelivery,
  canChangeStatus,
  isSuperAdmin,
  isReadOnly,
  isBn,
  onOpenCourierBooking,
  onSendToCourier,
  onRetryBooking,
  onNavigateToIntegration,
  onSaveDeliveryNote,
  onStartReturn,
}) => {
  const [copiedHandover, setCopiedHandover] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);

  // A3: Delivery Note editor state
  const existingNote = (order.deliveryNote || order.deliveryInstructions || '').trim();
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(existingNote);
  const [isSavingNote, setIsSavingNote] = useState(false);

  // A4: Consignment Send confirmation state
  const [showSendConfirm, setShowSendConfirm] = useState(false);
  const [isSendingConsignment, setIsSendingConsignment] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    setIsEditingNote(false);
    setNoteDraft((order.deliveryNote || order.deliveryInstructions || '').trim());
    setShowSendConfirm(false);
    setSendFeedback(null);
  }, [order.id, order.deliveryNote, order.deliveryInstructions]);

  const canonicalStage = normalizeCanonicalStage(order.orderStatus);
  const fin = useMemo(() => computeOrderFinancials(order, settings), [order, settings]);

  // A2: Single authoritative Delivery Zone source
  const resolvedZone = useMemo(
    () =>
      resolveAreaToDeliveryZone(
        {
          division: order.division || order.customerDivision,
          district: order.district,
          upazila: order.upazila,
          area: order.area,
          address: order.fullAddress || order.deliveryAddress || order.address,
          deliveryZone:
            order.deliveryZoneName || (order as any).deliveryZone || (order as any).deliveryType,
        },
        settings
      ),
    [order, settings]
  );

  const zoneShortBn = getZoneShortBanglaLabel(resolvedZone);
  const liveZoneRate = Number(resolvedZone.charge || 0);
  const chargedDelivery = Number(fin.deliveryCharge || 0);
  const isRateDifferent = Math.round(chargedDelivery) !== Math.round(liveZoneRate);

  // A4: Courier assignment + verified connection check (built-in + custom via live Integration Hub)
  const { hubStatusMap, hubCustomCouriers } = useCourierIntegrationStatus();
  const courierName = normalizeCourierBrandName(order.courierName);
  const courierEntry = getCourierRegistryEntry(courierName, settings);
  const hubCustomMatch = !courierEntry
    ? hubCustomCouriers.find((c) => c.name.toLowerCase() === courierName.toLowerCase())
    : null;
  const trackingId = (order.trackingNumber || order.courierConsignmentId || '').trim();
  const trackingUrl = (order.trackingUrl || order.courierTrackingUrl || '').trim();
  const verification = courierEntry
    ? getCourierVerificationState(courierEntry.id, settings, hubStatusMap, allOrders)
    : hubCustomMatch
    ? getCourierVerificationState(hubCustomMatch.id, settings, hubStatusMap, allOrders)
    : { status: 'untested' as const };
  const isCourierVerified = Boolean((courierEntry || hubCustomMatch) && verification.status === 'success');
  const whatsappDraftHref = useMemo(
    () => (trackingId ? buildOrderWhatsAppTrackingHref(order, settings) : ''),
    [order, settings, trackingId]
  );

  const isTerminalOrShipped =
    canonicalStage === 'Cancelled' || canonicalStage === 'Returned';
  const canSendConsignment =
    canManageDelivery &&
    !isReadOnly &&
    !isTerminalOrShipped &&
    Boolean(courierName) &&
    isCourierVerified &&
    !trackingId &&
    Boolean(onSendToCourier);

  const sendDisabledReasonBn = !courierName
    ? 'বুকিং করতে কুরিয়ার নির্বাচন করুন'
    : !isCourierVerified
    ? 'Integration-এ সংযোগ যাচাই বাকি'
    : trackingId
    ? 'এই অর্ডারের কনসাইনমেন্ট ইতিমধ্যে তৈরি হয়েছে'
    : '';

  const showReturnBlock =
    canonicalStage === 'Delivered' &&
    !isReadOnly &&
    (canChangeStatus || isSuperAdmin);

  const handleCopyHandover = () => {
    const text = buildCourierHandoverText(order);
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedHandover(true);
    setTimeout(() => setCopiedHandover(false), 1800);
  };

  const handleCopyTracking = () => {
    if (!trackingId) return;
    navigator.clipboard.writeText(trackingId).catch(() => {});
    setCopiedTracking(true);
    setTimeout(() => setCopiedTracking(false), 1800);
  };

  const handleSaveNote = async () => {
    if (!onSaveDeliveryNote) {
      setIsEditingNote(false);
      return;
    }
    setIsSavingNote(true);
    try {
      await onSaveDeliveryNote(noteDraft.trim());
      setIsEditingNote(false);
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleConfirmSendConsignment = async () => {
    if (!onSendToCourier) return;
    setIsSendingConsignment(true);
    setSendFeedback(null);
    try {
      const result = await onSendToCourier();
      setShowSendConfirm(false);
      if (result.success) {
        setSendFeedback({
          type: 'success',
          text:
            result.message ||
            `কুরিয়ারে পাঠানো হয়েছে! ট্র্যাকিং আইডি: ${result.trackingCode || ''}`,
        });
      } else {
        setSendFeedback({
          type: 'error',
          text: result.message || 'কুরিয়ারে কনসাইনমেন্ট তৈরি ব্যর্থ হয়েছে।',
        });
      }
    } catch {
      setShowSendConfirm(false);
      setSendFeedback({
        type: 'error',
        text: 'কুরিয়ার সার্ভারে সংযোগ করা যায়নি।',
      });
    } finally {
      setIsSendingConsignment(false);
    }
  };

  const codCollectible = getOrderCodCollectible(order);

  return (
    <section id="order-section-delivery" className={`${ORDER_CARD_CLASS} space-y-4`}>
      {/* Header */}
      <div className={ORDER_SECTION_HEADER_CLASS}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={ORDER_SECTION_ICON_CLASS}>
            <Truck className="w-4 h-4" />
          </span>
          <h2 className={ORDER_SECTION_TITLE_CLASS}>
            {isBn ? 'ডেলিভারি ও কুরিয়ার' : 'Delivery & Courier'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 shrink-0 print:hidden">
          <button
            type="button"
            onClick={handleCopyHandover}
            className="min-h-[40px] sm:min-h-[36px] px-3 rounded-xl border border-[#EAE0C8] bg-[#FFF9EC] hover:bg-[#EAE0C8]/50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {copiedHandover ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#0F766E]" />
            )}
            <span>
              {copiedHandover
                ? isBn
                  ? 'কপি হয়েছে'
                  : 'Copied'
                : isBn
                ? 'কপি'
                : 'Copy'}
            </span>
          </button>

          {canManageDelivery && !isReadOnly && !isTerminalOrShipped && !trackingId && (
            <button
              type="button"
              onClick={onOpenCourierBooking}
              className="min-h-[40px] sm:min-h-[36px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>{isBn ? 'কুরিয়ার বুকিং' : 'Book Courier'}</span>
            </button>
          )}
        </div>
      </div>

      {/* A2: Delivery Charge Source from Live Delivery Zone Settings */}
      <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-3.5 space-y-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <MapPin className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
            <div className="min-w-0">
              {!isRateDifferent ? (
                <p className="text-xs sm:text-sm font-bold text-slate-900 break-words">
                  {isBn
                    ? `ডেলিভারি চার্জ — ${zoneShortBn} (জোন রেট ${formatMoney(liveZoneRate, true)}): ${formatMoney(chargedDelivery, true)}`
                    : `Delivery Charge — ${resolvedZone.name} (Zone Rate ${formatMoney(liveZoneRate, false)}): ${formatMoney(chargedDelivery, false)}`}
                </p>
              ) : (
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-slate-700">
                    {isBn ? `ডেলিভারি চার্জ — ${zoneShortBn}` : `Delivery Charge — ${resolvedZone.name}`}
                  </p>
                  <p className="text-base font-extrabold text-slate-900 tabular-nums">
                    {formatMoney(chargedDelivery, isBn)}
                  </p>
                  <p className="text-xs font-semibold text-amber-800">
                    {isBn
                      ? `জোন রেট এখন ${formatMoney(liveZoneRate, true)}`
                      : `Current zone rate is ${formatMoney(liveZoneRate, false)}`}
                  </p>
                </div>
              )}
            </div>
          </div>
          {!isRateDifferent && (
            <span className="text-sm font-extrabold text-[#0F766E] tabular-nums shrink-0">
              {formatMoney(chargedDelivery, isBn)}
            </span>
          )}
        </div>
      </div>

      {/* Courier Partner & Tracking Info */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
          <span className="text-[11px] font-semibold text-slate-500 block">
            {isBn ? 'নির্ধারিত কুরিয়ার' : 'Assigned Courier'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-extrabold text-slate-900">
              {courierName || (isBn ? 'এখনো নির্ধারিত নয়' : 'Not assigned yet')}
            </span>
            {courierName && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                  isCourierVerified
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {isCourierVerified ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <AlertCircle className="w-3 h-3" />
                )}
                <span>{isCourierVerified ? 'যাচাইকৃত' : 'সংযোগ অযাচাইকৃত'}</span>
              </span>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
          <span className="text-[11px] font-semibold text-slate-500 block">
            {isBn ? 'ট্র্যাকিং আইডি' : 'Tracking ID'}
          </span>
          {trackingId ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-extrabold text-slate-900 truncate">
                  {trackingId}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyTracking}
                    aria-label="ট্র্যাকিং আইডি কপি করুন"
                    className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-[#0F766E] cursor-pointer"
                  >
                    {copiedTracking ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  {trackingUrl && (
                    <a
                      href={trackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="কুরিয়ার ট্র্যাক করুন"
                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-[#0F766E] hover:bg-teal-50"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
              {whatsappDraftHref && (
                <a
                  href={whatsappDraftHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp ট্র্যাকিং খসড়া</span>
                </a>
              )}
            </div>
          ) : (
            <span className="text-sm font-bold text-slate-400">—</span>
          )}
        </div>
      </div>

      {/* Persisted Booking Failure Reason + Retry Button */}
      {!trackingId && order.courierBookingError && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 space-y-2.5 text-xs text-rose-900">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5 flex-1">
              <div className="font-extrabold">
                বুকিং ব্যর্থ{order.courierBookingFailedCourier ? ` (${order.courierBookingFailedCourier})` : ''}
              </div>
              <div className="font-medium break-words">{order.courierBookingError}</div>
            </div>
          </div>
          {canManageDelivery && !isReadOnly && !isTerminalOrShipped && (
            <button
              type="button"
              disabled={isSendingConsignment}
              onClick={async () => {
                const retryTarget = order.courierBookingFailedCourier || courierName;
                if (retryTarget && onRetryBooking) {
                  setIsSendingConsignment(true);
                  setSendFeedback(null);
                  try {
                    const res = await onRetryBooking(retryTarget);
                    setSendFeedback({
                      type: res.success ? 'success' : 'error',
                      text:
                        res.message ||
                        (res.success
                          ? `বুকিং সফল · ট্র্যাকিং: ${res.trackingCode || ''}`
                          : 'বুকিং পুনরায় ব্যর্থ হয়েছে'),
                    });
                  } finally {
                    setIsSendingConsignment(false);
                  }
                } else {
                  onOpenCourierBooking();
                }
              }}
              className="min-h-[38px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSendingConsignment ? 'animate-spin' : ''}`} />
              <span>পুনরায় চেষ্টা করুন</span>
            </button>
          )}
        </div>
      )}

      {/* A4: Primary Booking / Send Consignment Bar */}
      {!isTerminalOrShipped && !trackingId && canManageDelivery && !isReadOnly && (
        <div className="space-y-2">
          {canSendConsignment ? (
            <button
              type="button"
              disabled={isSendingConsignment}
              onClick={() => setShowSendConfirm(true)}
              className="w-full min-h-[44px] px-4 rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors bg-[#0F766E] hover:bg-[#0b5d56] text-white cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>
                {isSendingConsignment
                  ? isBn
                    ? 'কুরিয়ারে বুকিং হচ্ছে...'
                    : 'Booking Courier...'
                  : isBn
                  ? `কুরিয়ারে বুকিং (${courierName})`
                  : `Book ${courierName}`}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCourierBooking}
              className="w-full min-h-[44px] px-4 rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors bg-[#0F766E] hover:bg-[#0b5d56] text-white cursor-pointer"
            >
              <Truck className="w-4 h-4" />
              <span>{isBn ? 'কুরিয়ারে বুকিং করুন' : 'Book Courier'}</span>
            </button>
          )}

          {!canSendConsignment && sendDisabledReasonBn && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <p className="text-xs font-semibold text-amber-800 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-[#F2A007] shrink-0" />
                <span>{sendDisabledReasonBn}</span>
              </p>
              {courierName && !isCourierVerified && onNavigateToIntegration && (
                <button
                  type="button"
                  onClick={onNavigateToIntegration}
                  className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
                >
                  Integration-এ যান →
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {sendFeedback && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-bold border ${
            sendFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {sendFeedback.text}
        </div>
      )}

      {/* A3: Delivery Note ("নোট যোগ করুন") — saved on order & printed on Packing Slip */}
      <div className="rounded-xl border border-[#EAE0C8] bg-[#FFF9EC]/40 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <StickyNote className="w-3.5 h-3.5 text-[#0F766E]" />
            <span>{isBn ? 'ডেলিভারি নোট (প্যাকিং স্লিপে যাবে)' : 'Delivery Note (Prints on Packing Slip)'}</span>
          </span>
          {!isReadOnly && onSaveDeliveryNote && !isEditingNote && (
            <button
              type="button"
              onClick={() => {
                setNoteDraft(existingNote);
                setIsEditingNote(true);
              }}
              className="min-h-[34px] px-2.5 rounded-lg bg-white border border-[#EAE0C8] hover:border-[#0F766E] text-[#0F766E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Pencil className="w-3 h-3" />
              <span>
                {existingNote
                  ? isBn
                    ? 'এডিট'
                    : 'Edit'
                  : isBn
                  ? 'নোট যোগ করুন'
                  : 'Add Note'}
              </span>
            </button>
          )}
        </div>

        {isEditingNote ? (
          <div className="space-y-2.5">
            <textarea
              rows={2}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder={
                isBn
                  ? 'যেমন: ডেলিভারির আগে কল করবেন / ভঙ্গুর পণ্য সাবধানে নেবেন...'
                  : 'e.g. Call before delivery / Fragile parcel...'
              }
              className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] bg-white text-sm text-slate-900 focus:outline-none focus:border-[#0F766E] resize-none"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSavingNote}
                onClick={() => setIsEditingNote(false)}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isSavingNote}
                onClick={handleSaveNote}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {isSavingNote
                  ? isBn
                    ? 'সংরক্ষণ হচ্ছে...'
                    : 'Saving...'
                  : isBn
                  ? 'নোট সেভ করুন'
                  : 'Save Note'}
              </button>
            </div>
          </div>
        ) : existingNote ? (
          <p className="text-xs sm:text-sm font-medium text-slate-800 leading-relaxed break-words">
            {existingNote}
          </p>
        ) : (
          <p className="text-xs text-slate-500">
            {isBn ? 'কোনো ডেলিভারি নির্দেশনা যোগ করা হয়নি।' : 'No delivery instructions added.'}
          </p>
        )}
      </div>

      {/* Return Stock Disposition Info (when already Returned) */}
      {canonicalStage === 'Returned' && order.returnStockDisposition && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center gap-2 text-xs text-slate-700">
          <PackageCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
          <span>
            {order.returnStockDisposition === 'restocked'
              ? isBn
                ? 'রিটার্ন স্টক: ভালো অবস্থায় স্টকে ফেরত যোগ হয়েছে'
                : 'Return Stock: Restocked in sellable condition'
              : isBn
              ? 'রিটার্ন স্টক: ক্ষতিগ্রস্ত হিসেবে চিহ্নিত (স্টকে যোগ হয়নি)'
              : 'Return Stock: Marked damaged (not added back to sellable stock)'}
          </span>
        </div>
      )}

      {/* A7: Return button ONLY after Delivered — NEVER before */}
      {showReturnBlock && (
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-600">
            {isBn ? 'পণ্য ফেরত এলে রিটার্ন প্রক্রিয়া শুরু করুন' : 'Start return flow if parcel came back'}
          </span>
          <button
            type="button"
            onClick={onStartReturn}
            className="min-h-[44px] px-4 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isBn ? 'রিটার্ন শুরু করুন' : 'Start Return'}</span>
          </button>
        </div>
      )}

      {/* A4: One-Step Confirmation Modal for Sending Consignment */}
      {showSendConfirm && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !isSendingConsignment && setShowSendConfirm(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-slate-900">
                কুরিয়ারে পাঠানো নিশ্চিত করুন
              </h3>
              <button
                type="button"
                onClick={() => setShowSendConfirm(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-3.5 space-y-1.5 text-xs text-slate-800">
              <p>
                কুরিয়ার: <strong className="text-[#0F766E]">{courierName}</strong>
              </p>
              <p>
                অর্ডার: <strong className="font-mono">#{order.id}</strong> ·{' '}
                <strong>{order.deliveryName || order.customerName}</strong>
              </p>
              <p>
                COD সংগ্রহযোগ্য: <strong className="tabular-nums">{formatMoney(codCollectible, true)}</strong>
              </p>
              {existingNote && (
                <p className="break-words">
                  ডেলিভারি নোট: <strong>{existingNote}</strong>
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isSendingConsignment}
                onClick={() => setShowSendConfirm(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isSendingConsignment}
                onClick={handleConfirmSendConsignment}
                className="min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{isSendingConsignment ? 'পাঠানো হচ্ছে...' : 'নিশ্চিত পাঠান'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
