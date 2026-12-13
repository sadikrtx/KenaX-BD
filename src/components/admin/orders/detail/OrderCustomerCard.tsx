import React, { useState, useEffect, useMemo } from 'react';
import {
  User,
  Phone,
  MessageCircle,
  Mail,
  MapPin,
  Copy,
  Check,
  AlertTriangle,
  ExternalLink,
  PhoneCall,
  History,
  Pencil,
  ShieldBan,
  Globe,
  X,
  Navigation,
} from 'lucide-react';
import type { BlockedIpEntry, Order, SiteSettings } from '../../../../types/index.ts';
import {
  STAGE_META,
  computeOrderFinancials,
  findDuplicateOrderMatch,
  formatBanglaOrderDateTime,
  formatCount,
  formatMoney,
  getCustomerOtherOrders,
  normalizeCanonicalStage,
  toBanglaDigits,
} from '../../../../utils/orderStatusMachine.ts';
import { formatBanglaRelativeTime } from '../../../../lib/staffPresenceService.ts';
import { isValidBDMobileNumber, normalizeBDPhoneNumber } from '../../../../utils/phoneUtils.ts';
import { getOrderPrimaryPhone } from '../../customers/customerIdentityEngine.ts';
import { detectCustomerPublicIp, normalizeClientIp } from '../../../../utils/ipBlockSystem.ts';
import {
  ORDER_CARD_CLASS,
  ORDER_SECTION_HEADER_CLASS,
  ORDER_SECTION_ICON_CLASS,
  ORDER_SECTION_TITLE_CLASS,
  getCustomerInitials,
  getSemanticStageStyle,
} from './orderDetailTheme.ts';
import {
  formatCustomerEmailDisplay,
  getRealCustomerEmail,
} from '../../../../utils/customerEmailPlaceholder.ts';

export type QuickCallOutcome =
  | 'called_confirmed'
  | 'no_answer'
  | 'switched_off'
  | 'wrong_number';

export interface InlineCustomerInfoPayload {
  customerName: string;
  customerMobile: string;
  customerEmail: string;
  fullAddress: string;
}

interface OrderCustomerCardProps {
  order: Order;
  allOrders: Order[];
  isReadOnly: boolean;
  canEditCustomer: boolean;
  isSuperAdmin: boolean;
  isBn: boolean;
  nowMs?: number;
  settings?: SiteSettings | null;
  blockedIps?: BlockedIpEntry[];
  onSaveCustomerInfo?: (payload: InlineCustomerInfoPayload) => Promise<void> | void;
  onBlockIp?: (params: {
    ip: string;
    customerName?: string;
    reason?: string;
    sourceOrderId?: string;
  }) => Promise<void>;
  onQuickCallOutcome: (outcome: QuickCallOutcome) => void;
  onOpenCustomerProfile: (customerKey: string) => void;
  onOpenOtherOrder: (otherOrder: Order) => void;
}

/**
 * Right Rail Card 1 (Mobile ③): কাস্টমার (Avatar, Phone + Call/WhatsApp, Quick Call Log,
 * Address + Copy + Google Maps link, IP + Block IP, 7-day Duplicate Warning, Last-3-Orders).
 * All existing logic, validation, IP block confirmation, and inline editing preserved identically.
 */
export const OrderCustomerCard: React.FC<OrderCustomerCardProps> = ({
  order,
  allOrders,
  isReadOnly,
  canEditCustomer,
  isSuperAdmin,
  isBn,
  nowMs,
  settings,
  blockedIps = [],
  onSaveCustomerInfo,
  onBlockIp,
  onQuickCallOutcome,
  onOpenCustomerProfile,
  onOpenOtherOrder,
}) => {
  const [copiedField, setCopiedField] = useState<'phone' | 'address' | 'ip' | null>(null);
  const [showAllOtherOrders, setShowAllOtherOrders] = useState(false);

  // A1: Inline Customer Edit State
  const [isEditingCustomer, setIsEditingCustomer] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);

  // A8: Block IP Confirmation Modal State
  const [showBlockIpModal, setShowBlockIpModal] = useState(false);
  const [blockCustomerName, setBlockCustomerName] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [adminOwnIp, setAdminOwnIp] = useState('');
  const [selfIpAck, setSelfIpAck] = useState(false);
  const [isBlockingIp, setIsBlockingIp] = useState(false);
  const [blockIpFeedback, setBlockIpFeedback] = useState<string | null>(null);

  const customerName =
    order.deliveryName || order.customerName || (isBn ? 'অতিথি কাস্টমার' : 'Guest Customer');
  const initials = getCustomerInitials(customerName);
  const rawPhone = order.deliveryMobile || order.customerMobile || order.phone || '';
  const cleanPhone = normalizeBDPhoneNumber(rawPhone) || rawPhone;
  const email = getRealCustomerEmail(order.customerEmail);
  const emailDisplay = formatCustomerEmailDisplay(order.customerEmail, isBn);
  const fullAddress =
    order.fullAddress ||
    (typeof order.deliveryAddress === 'string' ? order.deliveryAddress : '') ||
    order.address ||
    '';
  const locationTrail = [order.area, order.upazila, order.district, order.division]
    .filter((v, idx, arr) => v && v.trim() && arr.indexOf(v) === idx)
    .join(', ');
  const combinedAddress = [fullAddress, locationTrail].filter(Boolean).join(', ');
  const googleMapsHref = combinedAddress
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(combinedAddress)}`
    : undefined;
  const checkoutNote = (order.deliveryInstructions || order.customerNotes || '').trim();

  // A8: Stored customer IP (never invent one if absent on older orders)
  const storedIp = normalizeClientIp(order.customerIp);
  const activeBlockedEntry = useMemo(() => {
    if (!storedIp) return null;
    return (
      blockedIps.find(
        (e) => e.status === 'blocked' && normalizeClientIp(e.ip) === storedIp
      ) || null
    );
  }, [blockedIps, storedIp]);

  // Reset inline edit form whenever order changes
  useEffect(() => {
    setIsEditingCustomer(false);
    setEditError(null);
    setShowBlockIpModal(false);
    setBlockIpFeedback(null);
  }, [order.id]);

  const startInlineEdit = () => {
    setEditName(order.deliveryName || order.customerName || '');
    setEditPhone(rawPhone);
    setEditEmail(email);
    setEditAddress(fullAddress);
    setEditError(null);
    setIsEditingCustomer(true);
  };

  const handleSaveInlineCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError(null);

    const nextName = editName.trim();
    const nextPhoneRaw = editPhone.trim();
    const nextPhone = normalizeBDPhoneNumber(nextPhoneRaw) || nextPhoneRaw;
    const nextEmail = editEmail.trim();
    const nextAddress = editAddress.trim();

    if (!nextName) {
      setEditError(isBn ? 'কাস্টমারের নাম খালি রাখা যাবে না।' : 'Customer name is required.');
      return;
    }
    if (!nextPhone || !isValidBDMobileNumber(nextPhone)) {
      setEditError(
        isBn
          ? 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।'
          : 'Enter a valid 11-digit Bangladeshi mobile number.'
      );
      return;
    }
    if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      setEditError(isBn ? 'সঠিক ইমেইল ঠিকানা দিন।' : 'Enter a valid email address.');
      return;
    }
    if (nextAddress.length < 4) {
      setEditError(isBn ? 'পূর্ণাঙ্গ ঠিকানা লিখুন।' : 'Enter a valid delivery address.');
      return;
    }

    if (!onSaveCustomerInfo) {
      setIsEditingCustomer(false);
      return;
    }

    setIsSavingCustomer(true);
    try {
      await onSaveCustomerInfo({
        customerName: nextName,
        customerMobile: nextPhone,
        customerEmail: nextEmail,
        fullAddress: nextAddress,
      });
      setIsEditingCustomer(false);
    } catch {
      setEditError(
        isBn ? 'তথ্য সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।' : 'Could not save customer info.'
      );
    } finally {
      setIsSavingCustomer(false);
    }
  };

  const openBlockIpConfirm = () => {
    if (!storedIp) return;
    setBlockCustomerName(customerName);
    setBlockReason('');
    setSelfIpAck(false);
    setShowBlockIpModal(true);
    detectCustomerPublicIp()
      .then((ip) => setAdminOwnIp(ip))
      .catch(() => {});
  };

  const isTargetOwnIp = Boolean(
    storedIp && adminOwnIp && normalizeClientIp(adminOwnIp) === storedIp
  );

  const handleConfirmBlockIp = async () => {
    if (!storedIp || !onBlockIp) return;
    if (isTargetOwnIp && !selfIpAck) return;
    setIsBlockingIp(true);
    try {
      await onBlockIp({
        ip: storedIp,
        customerName: blockCustomerName.trim() || customerName,
        reason: blockReason.trim() || undefined,
        sourceOrderId: order.id,
      });
      setShowBlockIpModal(false);
      setBlockIpFeedback(`IP ${storedIp} ব্লক তালিকায় যোগ হয়েছে।`);
      setTimeout(() => setBlockIpFeedback(null), 4000);
    } catch {
      setBlockIpFeedback('IP ব্লক করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setIsBlockingIp(false);
    }
  };

  const duplicateMatch = findDuplicateOrderMatch(order, allOrders, settings);
  const otherOrders = getCustomerOtherOrders(order, allOrders);
  const repeatSummary = useMemo(() => {
    let delivered = 0;
    let returned = 0;
    for (const o of otherOrders) {
      const st = normalizeCanonicalStage(o.orderStatus);
      if (st === 'Delivered') delivered += 1;
      else if (st === 'Returned') returned += 1;
    }
    return {
      total: otherOrders.length,
      delivered,
      returned,
    };
  }, [otherOrders]);

  const callLogs = useMemo(
    () => (Array.isArray(order.callLogs) ? order.callLogs : []),
    [order.callLogs]
  );

  const latestCallEntry = useMemo(() => {
    if (callLogs.length > 0) {
      return callLogs[callLogs.length - 1];
    }
    if (order.lastCallAt && order.lastCallOutcome) {
      return {
        id: 'last-call',
        staffId: order.lastCallByStaffId || '',
        staffName: order.lastCallByStaffName || 'স্টাফ',
        outcome: order.lastCallOutcome,
        outcomeLabelBn: '',
        timestamp: order.lastCallAt,
      };
    }
    return null;
  }, [callLogs, order.lastCallAt, order.lastCallByStaffId, order.lastCallByStaffName, order.lastCallOutcome]);

  const noAnswerCount = useMemo(() => {
    const countedFromLogs = callLogs.filter((c) => c.outcome === 'no_answer').length;
    return typeof order.noAnswerCount === 'number'
      ? Math.max(order.noAnswerCount, countedFromLogs)
      : countedFromLogs;
  }, [callLogs, order.noAnswerCount]);

  const callOutcomeLabelBn: Record<QuickCallOutcome, string> = {
    called_confirmed: 'কনফার্ম হয়েছে',
    no_answer: 'ধরেনি',
    switched_off: 'ফোন বন্ধ',
    wrong_number: 'ভুল নম্বর',
  };

  const customerKey =
    getOrderPrimaryPhone(order) || order.customerEmail || order.customerId || order.id;

  const telHref = cleanPhone ? `tel:${cleanPhone.replace(/[^+\d]/g, '')}` : undefined;
  const waDigits = cleanPhone.replace(/\D/g, '');
  const waHref = waDigits
    ? `https://wa.me/${waDigits.startsWith('88') ? waDigits : waDigits.startsWith('0') ? `88${waDigits}` : waDigits}`
    : undefined;

  const copyValue = (text: string, field: 'phone' | 'address' | 'ip') => {
    if (!text) return;
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedField(field);
    setTimeout(() => setCopiedField((p) => (p === field ? null : p)), 1500);
  };

  const visibleOtherOrders = showAllOtherOrders ? otherOrders : otherOrders.slice(0, 3);
  const allowInlineEdit = canEditCustomer && !isReadOnly && Boolean(onSaveCustomerInfo);

  return (
    <section id="order-section-customer" className={`${ORDER_CARD_CLASS} space-y-4`}>
      {/* Section Header */}
      <div className={ORDER_SECTION_HEADER_CLASS}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={ORDER_SECTION_ICON_CLASS}>
            <User className="w-4 h-4" />
          </span>
          <h2 className={ORDER_SECTION_TITLE_CLASS}>
            {isBn ? 'কাস্টমার' : 'Customer'}
          </h2>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 print:hidden">
          {allowInlineEdit && !isEditingCustomer && (
            <button
              type="button"
              onClick={startInlineEdit}
              className="min-h-[36px] px-2.5 rounded-xl border border-[#0F766E]/25 bg-white hover:bg-[#0F766E] hover:text-white text-[#0F766E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>{isBn ? 'এডিট' : 'Edit'}</span>
            </button>
          )}
          {customerKey && (
            <button
              type="button"
              onClick={() => onOpenCustomerProfile(customerKey)}
              className="min-h-[36px] px-2.5 rounded-xl border border-[#EAE0C8] bg-[#FFF9EC] hover:bg-[#F2A007]/15 text-[#0F766E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span>{isBn ? 'প্রোফাইল' : 'Profile'}</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Repeat Customer Warning Line */}
      {repeatSummary.total > 0 && (
        <div className="rounded-xl border border-[#F2A007]/45 bg-[#FFF9EC] px-3 py-2 flex items-start gap-2 text-xs text-slate-800">
          <AlertTriangle className="w-3.5 h-3.5 text-[#F2A007] shrink-0 mt-0.5" />
          <span className="font-bold leading-snug break-words">
            {`এই নম্বরে আগে ${toBanglaDigits(repeatSummary.total)}টি অর্ডার আছে (ডেলিভার্ড ${toBanglaDigits(
              repeatSummary.delivered
            )}, রিটার্ন ${toBanglaDigits(repeatSummary.returned)})`}
          </span>
        </div>
      )}

      {/* Order Protection Duplicate Order Warning (same mobile + same product within configured window) */}
      {duplicateMatch && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-start gap-2 text-amber-950 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0 mt-0.5" />
            <p className="font-semibold leading-relaxed break-words">
              {isBn ? duplicateMatch.reasonBn : duplicateMatch.reasonEn}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenOtherOrder(duplicateMatch.matchedOrder)}
            className="min-h-[36px] px-3 rounded-xl bg-white border border-amber-300 text-amber-900 font-bold hover:bg-amber-100 cursor-pointer shrink-0 print:hidden"
          >
            {isBn ? 'দেখুন' : 'View'} #{duplicateMatch.matchedOrderId}
          </button>
        </div>
      )}

      {/* A1: Inline Edit Form OR Clean Customer Identity View */}
      {isEditingCustomer ? (
        <form
          onSubmit={handleSaveInlineCustomer}
          className="rounded-2xl border border-[#0F766E]/30 bg-[#FFF9EC]/75 p-3.5 sm:p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[#0F766E]">
              {isBn ? 'শুধু এই অর্ডারের কাস্টমার তথ্য এডিট' : 'Edit Customer Info (This Order)'}
            </span>
            <button
              type="button"
              onClick={() => setIsEditingCustomer(false)}
              className="w-8 h-8 rounded-xl bg-white border border-[#EAE0C8] text-slate-600 flex items-center justify-center cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                {isBn ? 'কাস্টমারের নাম' : 'Customer Name'} <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#EAE0C8] bg-white text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                {isBn ? 'মোবাইল নম্বর' : 'Phone Number'} <span className="text-rose-600">*</span>
              </label>
              <input
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#EAE0C8] bg-white text-sm font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              {isBn ? 'ইমেইল (ঐচ্ছিক)' : 'Email (Optional)'}
            </label>
            <input
              type="email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#EAE0C8] bg-white text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              {isBn ? 'পূর্ণাঙ্গ ঠিকানা' : 'Full Address'} <span className="text-rose-600">*</span>
            </label>
            <textarea
              rows={2}
              value={editAddress}
              onChange={(e) => setEditAddress(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#EAE0C8] bg-white text-sm text-slate-900 focus:outline-none focus:border-[#0F766E] resize-none"
            />
          </div>

          {editError && (
            <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {editError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isSavingCustomer}
              onClick={() => setIsEditingCustomer(false)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={isSavingCustomer}
              className="min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {isSavingCustomer
                ? isBn
                  ? 'সংরক্ষণ...'
                  : 'Saving...'
                : isBn
                ? 'সংরক্ষণ করুন'
                : 'Save'}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-3.5">
          {/* Avatar + Identity */}
          <div className="flex items-start gap-3 min-w-0">
            <div
              aria-hidden="true"
              className="w-11 h-11 rounded-full bg-[#0F766E]/10 border border-[#0F766E]/20 text-[#0F766E] font-extrabold text-sm flex items-center justify-center shrink-0"
            >
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-base font-extrabold text-slate-900 leading-snug break-words">
                {customerName}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                <span className="font-mono text-sm font-bold text-slate-800 tabular-nums break-all">
                  {cleanPhone || (isBn ? 'ফোন নম্বর নেই' : 'No phone')}
                </span>
                {cleanPhone && (
                  <button
                    type="button"
                    onClick={() => copyValue(cleanPhone, 'phone')}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-[#0F766E] hover:bg-[#0F766E]/10 cursor-pointer transition-colors print:hidden"
                    aria-label={isBn ? 'ফোন কপি করুন' : 'Copy phone'}
                  >
                    {copiedField === 'phone' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
              <p
                className={`text-xs flex items-center gap-1.5 mt-1 break-all ${
                  emailDisplay.isPlaceholder ? 'text-slate-400 italic' : 'text-slate-600'
                }`}
              >
                <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{emailDisplay.text}</span>
              </p>
            </div>
          </div>

          {/* Direct Call + WhatsApp Action Buttons */}
          {cleanPhone && (
            <div className="grid grid-cols-2 gap-2 print:hidden">
              {telHref && (
                <a
                  href={telHref}
                  className="min-h-[44px] px-3 rounded-xl bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Phone className="w-4 h-4 shrink-0" />
                  <span>{isBn ? 'কল করুন' : 'Call'}</span>
                </a>
              )}
              {waHref && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>{isBn ? 'হোয়াটসঅ্যাপ' : 'WhatsApp'}</span>
                </a>
              )}
            </div>
          )}

          {/* Shared Call Log (Visible to ALL staff; chips disabled in read-only mode) */}
          <div className="rounded-2xl border border-[#EAE0C8] bg-[#FFF9EC]/55 p-3 space-y-2.5 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                <PhoneCall className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>কল লগ</span>
              </div>
              {noAnswerCount >= 3 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-extrabold">
                  যোগাযোগ হয়নি
                </span>
              )}
            </div>

            {latestCallEntry && (
              <p className="text-xs font-semibold text-slate-700 leading-snug break-words">
                {`শেষ কল: ${latestCallEntry.staffName}, ${formatBanglaRelativeTime(
                  latestCallEntry.timestamp,
                  nowMs
                )} — ${
                  callOutcomeLabelBn[latestCallEntry.outcome as QuickCallOutcome] ||
                  latestCallEntry.outcomeLabelBn ||
                  latestCallEntry.outcome
                }`}
              </p>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => onQuickCallOutcome('called_confirmed')}
                className="min-h-[40px] sm:min-h-[36px] px-2.5 rounded-xl border border-emerald-200 bg-emerald-50/85 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
              >
                কনফার্ম হয়েছে
              </button>
              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => onQuickCallOutcome('no_answer')}
                className="min-h-[40px] sm:min-h-[36px] px-2.5 rounded-xl border border-amber-200 bg-amber-50/85 hover:bg-amber-100 text-amber-900 text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
              >
                ধরেনি
              </button>
              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => onQuickCallOutcome('switched_off')}
                className="min-h-[40px] sm:min-h-[36px] px-2.5 rounded-xl border border-rose-200 bg-rose-50/85 hover:bg-rose-100 text-rose-800 text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
              >
                ফোন বন্ধ
              </button>
              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => onQuickCallOutcome('wrong_number')}
                className="min-h-[40px] sm:min-h-[36px] px-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
              >
                ভুল নম্বর
              </button>
            </div>
          </div>

          {/* Full Address Block with Copy + Google Maps Link */}
          <div className="rounded-2xl bg-[#FFF9EC]/85 border border-[#EAE0C8] p-3.5 space-y-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                <span>{isBn ? 'ডেলিভারি ঠিকানা' : 'Delivery Address'}</span>
              </span>

              {combinedAddress && (
                <div className="flex items-center gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => copyValue(combinedAddress, 'address')}
                    className="min-h-[30px] px-2 rounded-lg bg-white border border-[#EAE0C8] hover:border-[#0F766E]/40 text-[11px] font-bold text-[#0F766E] inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    {copiedField === 'address' ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>{isBn ? 'কপি' : 'Copy'}</span>
                      </>
                    )}
                  </button>

                  {googleMapsHref && (
                    <a
                      href={googleMapsHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[30px] px-2 rounded-lg bg-white border border-[#EAE0C8] hover:border-[#0F766E]/40 text-[11px] font-bold text-slate-700 hover:text-[#0F766E] inline-flex items-center gap-1 transition-colors"
                    >
                      <Navigation className="w-3 h-3 text-[#0F766E]" />
                      <span>{isBn ? 'ম্যাপ' : 'Map'}</span>
                    </a>
                  )}
                </div>
              )}
            </div>

            <p className="text-sm font-semibold text-slate-900 leading-relaxed break-words">
              {fullAddress || (isBn ? 'পূর্ণাঙ্গ ঠিকানা উল্লেখ নেই' : 'Address not provided')}
            </p>
            {locationTrail && (
              <p className="text-xs font-medium text-slate-600 break-words">{locationTrail}</p>
            )}
            {checkoutNote && (
              <div className="pt-2 border-t border-[#EAE0C8]/80 text-xs text-slate-700 break-words">
                <span className="font-bold text-slate-800">
                  {isBn ? 'কাস্টমার নোট: ' : 'Customer Note: '}
                </span>
                <span>{checkoutNote}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* A8: Customer IP Address + Super Admin Block Action */}
      <div className="rounded-2xl bg-slate-50/85 border border-slate-200/80 p-3 space-y-2 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span className="text-xs font-bold text-slate-600 shrink-0">
              {isBn ? 'কাস্টমার IP:' : 'IP:'}
            </span>
            {storedIp ? (
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-mono text-xs font-extrabold text-slate-900 break-all">
                  {storedIp}
                </span>
                <button
                  type="button"
                  onClick={() => copyValue(storedIp, 'ip')}
                  aria-label="IP কপি করুন"
                  className="p-1 rounded text-slate-400 hover:text-[#0F766E] cursor-pointer print:hidden"
                >
                  {copiedField === 'ip' ? (
                    <Check className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
            ) : (
              <span className="text-xs font-semibold text-slate-500">
                {isBn ? 'IP পাওয়া যায়নি' : 'IP not available'}
              </span>
            )}
          </div>

          {storedIp && (
            <div className="shrink-0 print:hidden">
              {activeBlockedEntry ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[11px] font-bold">
                  <ShieldBan className="w-3 h-3" />
                  <span>{isBn ? 'ব্লক করা আছে' : 'Blocked'}</span>
                </span>
              ) : isSuperAdmin && onBlockIp ? (
                <button
                  type="button"
                  onClick={openBlockIpConfirm}
                  className="min-h-[36px] px-3 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ShieldBan className="w-3.5 h-3.5" />
                  <span>{isBn ? 'ব্লক করুন' : 'Block IP'}</span>
                </button>
              ) : null}
            </div>
          )}
        </div>

        {blockIpFeedback && (
          <p className="text-xs font-bold text-[#0F766E]">{blockIpFeedback}</p>
        )}
      </div>

      {/* Last-3-Orders Mini List */}
      <div className="pt-2 border-t border-[#EAE0C8]/75 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 text-[#0F766E]" />
            <span>{isBn ? 'পূর্ববর্তী অর্ডার' : 'Previous Orders'}</span>
          </span>
          <span className="px-2 py-0.5 rounded-full bg-[#FFF9EC] border border-[#EAE0C8] text-[11px] font-bold text-slate-600 tabular-nums">
            {formatCount(otherOrders.length, isBn)}
          </span>
        </div>

        {otherOrders.length === 0 ? (
          <p className="text-xs text-slate-500 font-medium">
            {isBn ? 'প্রথম অর্ডার — পূর্বে কোনো অর্ডার নেই।' : 'First order — no previous orders.'}
          </p>
        ) : (
          <div className="space-y-1.5">
            {visibleOtherOrders.map((other) => {
              const otherStage = normalizeCanonicalStage(other.orderStatus);
              const otherMeta = STAGE_META[otherStage];
              const semantic = getSemanticStageStyle(otherStage);
              const otherFin = computeOrderFinancials(other);
              return (
                <button
                  key={other.id}
                  type="button"
                  onClick={() => onOpenOtherOrder(other)}
                  className="w-full min-h-[44px] text-left px-3 py-2 rounded-xl border border-slate-200/90 hover:border-[#0F766E]/40 hover:bg-[#FFF9EC]/60 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-slate-900">#{other.id}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${semantic.pillClass}`}
                      >
                        {isBn ? otherMeta.labelBn : otherMeta.labelEn}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {formatBanglaOrderDateTime(other.createdAt, isBn, {
                        includeWeekday: false,
                        includeTime: false,
                      })}
                    </p>
                  </div>
                  <span className="text-xs font-extrabold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                    {formatMoney(otherFin.totalAmount, isBn)}
                  </span>
                </button>
              );
            })}
            {otherOrders.length > 3 && (
              <button
                type="button"
                onClick={() => setShowAllOtherOrders((v) => !v)}
                className="w-full min-h-[40px] text-xs font-bold text-[#0F766E] hover:underline cursor-pointer print:hidden"
              >
                {showAllOtherOrders
                  ? isBn
                    ? 'কম দেখুন'
                    : 'Show less'
                  : isBn
                  ? `আরও ${formatCount(otherOrders.length - 3, true)}টি অর্ডার দেখুন`
                  : `Show ${otherOrders.length - 3} more`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* A8 Block IP Confirmation Modal */}
      {showBlockIpModal && storedIp && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
          onClick={() => !isBlockingIp && setShowBlockIpModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-slate-900">
                IP ব্লক নিশ্চিত করুন
              </h3>
              <button
                type="button"
                onClick={() => setShowBlockIpModal(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-3 text-sm font-mono font-extrabold text-slate-900 break-all">
              IP: {storedIp}
            </div>

            {isTargetOwnIp && (
              <div className="rounded-xl bg-rose-50 border border-rose-300 p-3 space-y-2 text-xs text-rose-900">
                <p className="font-extrabold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>এটি সম্ভবত আপনার নিজের IP!</span>
                </p>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selfIpAck}
                    onChange={(e) => setSelfIpAck(e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-rose-600"
                  />
                  <span className="font-semibold">
                    আমি জেনে-বুঝেই নিজের IP ব্লক করতে চাই।
                  </span>
                </label>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  কাস্টমারের নাম
                </label>
                <input
                  type="text"
                  value={blockCustomerName}
                  onChange={(e) => setBlockCustomerName(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#EAE0C8] bg-[#FFF9EC]/40 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E] focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ব্লক করার কারণ (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={blockReason}
                  onChange={(e) => setBlockReason(e.target.value)}
                  placeholder="যেমন: ভুয়া অর্ডার / স্প্যাম"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#EAE0C8] bg-[#FFF9EC]/40 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E] focus:bg-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isBlockingIp}
                onClick={() => setShowBlockIpModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isBlockingIp || (isTargetOwnIp && !selfIpAck)}
                onClick={handleConfirmBlockIp}
                className="min-h-[44px] px-5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-45 text-white text-sm font-bold cursor-pointer"
              >
                {isBlockingIp ? 'ব্লক হচ্ছে...' : 'ব্লক করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export default OrderCustomerCard;
