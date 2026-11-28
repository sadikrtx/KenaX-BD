import React, { useState } from 'react';
import {
  CreditCard,
  Plus,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  X,
  Check,
  AlertCircle,
} from 'lucide-react';
import type { Order, PaymentMethod, SiteSettings } from '../../../../types/index.ts';
import {
  computeOrderFinancials,
  findDuplicateTransactionOrder,
  formatBanglaOrderDateTime,
  formatMoney,
  getNormalizedPaymentRecords,
} from '../../../../utils/orderStatusMachine.ts';
import {
  ORDER_CARD_CLASS,
  ORDER_SECTION_HEADER_CLASS,
  ORDER_SECTION_ICON_CLASS,
  ORDER_SECTION_TITLE_CLASS,
} from './orderDetailTheme.ts';

export interface RecordPaymentPayload {
  amount: number;
  method: PaymentMethod;
  senderNumber?: string;
  transactionId?: string;
  note?: string;
}

export interface RecordRefundPayload {
  amount: number;
  method: PaymentMethod;
  note: string;
}

interface OrderPaymentCardProps {
  order: Order;
  allOrders: Order[];
  settings?: SiteSettings | null;
  canRecordPayment: boolean;
  isReadOnly: boolean;
  isBn: boolean;
  onRecordPayment: (payload: RecordPaymentPayload) => Promise<void> | void;
  onRecordRefund: (payload: RecordRefundPayload) => Promise<void> | void;
  onCollectCustomerDue?: () => Promise<void> | void;
  onOpenOrder: (order: Order) => void;
}

const PAYMENT_METHODS: PaymentMethod[] = [
  'Cash on Delivery',
  'bKash',
  'Nagad',
  'Rocket',
  'Bank Transfer',
];

function isMobileWallet(method: string): boolean {
  const m = method.toLowerCase();
  return m.includes('bkash') || m.includes('nagad') || m.includes('rocket');
}

/**
 * Section 5 + 12 + 13: PAYMENT Card.
 * Independent payment status axis (R12), full transaction & refund history,
 * `+ Payment` flow with TrxID + sender validation AND Duplicate TrxID warning across orders (Sec 12),
 * plus Refund recording flow when R13 "রিফান্ড বাকি" applies.
 */
export const OrderPaymentCard: React.FC<OrderPaymentCardProps> = ({
  order,
  allOrders,
  settings,
  canRecordPayment,
  isReadOnly,
  isBn,
  onRecordPayment,
  onRecordRefund,
  onCollectCustomerDue,
  onOpenOrder,
}) => {
  const fin = computeOrderFinancials(order, settings);
  const records = getNormalizedPaymentRecords(order);
  const [isCollectingDue, setIsCollectingDue] = useState(false);

  // + Payment form state
  const [showAddPayment, setShowAddPayment] = useState(false);
  const [payAmount, setPayAmount] = useState<string>('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('bKash');
  const [senderNumber, setSenderNumber] = useState<string>('');
  const [trxId, setTrxId] = useState<string>('');
  const [payNote, setPayNote] = useState<string>('');
  const [confirmDuplicateTrx, setConfirmDuplicateTrx] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [isSubmittingPay, setIsSubmittingPay] = useState(false);

  // Refund form state (R13)
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [refundAmount, setRefundAmount] = useState<string>('');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('bKash');
  const [refundNote, setRefundNote] = useState<string>('');
  const [refundError, setRefundError] = useState<string | null>(null);
  const [isSubmittingRefund, setIsSubmittingRefund] = useState(false);

  const duplicateTrxOrder = trxId.trim()
    ? findDuplicateTransactionOrder(trxId.trim(), order.id, allOrders)
    : null;

  const paymentBadgeLabel =
    fin.codMoneyState === 'courier_held'
      ? isBn
        ? `কুরিয়ারের কাছে জমা (${formatMoney(fin.courierHeldAmount, true)})`
        : `Held by Courier (${formatMoney(fin.courierHeldAmount, false)})`
      : fin.codMoneyState === 'customer_due'
      ? isBn
        ? `বকেয়া ${formatMoney(fin.customerDueAmount, true)}`
        : `Due ${formatMoney(fin.customerDueAmount, false)}`
      : fin.paymentState === 'Paid'
      ? fin.isSettledInCourierKhata
        ? isBn
          ? 'পরিশোধিত (কুরিয়ার সেটেল্ড)'
          : 'Paid (Courier Settled)'
        : isBn
        ? 'পরিশোধিত'
        : 'Paid'
      : fin.paymentState === 'Partial'
      ? isBn
        ? 'আংশিক পরিশোধিত'
        : 'Partial'
      : isBn
      ? 'অপরিশোধিত'
      : 'Unpaid';

  const paymentBadgeClass =
    fin.codMoneyState === 'courier_held'
      ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
      : fin.codMoneyState === 'customer_due'
      ? 'bg-rose-50 text-rose-800 border-rose-300'
      : fin.paymentState === 'Paid'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : fin.paymentState === 'Partial'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : 'bg-rose-50 text-rose-800 border-rose-200';

  const openAddPayment = () => {
    setPayAmount(String(fin.dueAmount > 0 ? fin.dueAmount : ''));
    setPayMethod(order.paymentMethod && PAYMENT_METHODS.includes(order.paymentMethod) ? order.paymentMethod : 'bKash');
    setSenderNumber(order.senderMobileNumber || '');
    setTrxId('');
    setPayNote('');
    setConfirmDuplicateTrx(false);
    setPayError(null);
    setShowAddPayment(true);
    setShowRefundForm(false);
  };

  const openRefundForm = () => {
    setRefundAmount(String(fin.refundDueAmount));
    setRefundMethod(
      order.paymentMethod && order.paymentMethod !== 'Cash on Delivery'
        ? order.paymentMethod
        : 'bKash'
    );
    setRefundNote('');
    setRefundError(null);
    setShowRefundForm(true);
    setShowAddPayment(false);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayError(isBn ? 'সঠিক টাকার পরিমাণ লিখুন।' : 'Enter a valid payment amount.');
      return;
    }
    if (isMobileWallet(payMethod)) {
      if (!senderNumber.trim()) {
        setPayError(
          isBn
            ? `${payMethod} পেমেন্টের জন্য প্রেরকের নম্বর আবশ্যক।`
            : `Sender number is required for ${payMethod}.`
        );
        return;
      }
      if (!trxId.trim()) {
        setPayError(
          isBn
            ? `${payMethod} পেমেন্টের জন্য TrxID আবশ্যক।`
            : `Transaction ID (TrxID) is required for ${payMethod}.`
        );
        return;
      }
    }

    // Section 12: Duplicate TrxID guard requires explicit confirmation
    if (duplicateTrxOrder && !confirmDuplicateTrx) {
      setPayError(
        isBn
          ? `এই TrxID ইতিমধ্যে অর্ডার #${duplicateTrxOrder.id}-এ ব্যবহৃত হয়েছে। নিশ্চিত হলে নিচের চেকবক্সে টিক দিন।`
          : `This TrxID is already used on Order #${duplicateTrxOrder.id}. Check the confirmation box to proceed.`
      );
      return;
    }

    setPayError(null);
    setIsSubmittingPay(true);
    try {
      await onRecordPayment({
        amount: amt,
        method: payMethod,
        senderNumber: senderNumber.trim() || undefined,
        transactionId: trxId.trim() || undefined,
        note: payNote.trim() || undefined,
      });
      setShowAddPayment(false);
    } finally {
      setIsSubmittingPay(false);
    }
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(refundAmount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > fin.refundDueAmount) {
      setRefundError(
        isBn
          ? `সঠিক রিফান্ড পরিমাণ লিখুন (সর্বোচ্চ ${formatMoney(fin.refundDueAmount, true)})।`
          : `Enter a valid refund amount (max ${formatMoney(fin.refundDueAmount, false)}).`
      );
      return;
    }
    if (!refundNote.trim()) {
      setRefundError(isBn ? 'রিফান্ডের কারণ বা রেফারেন্স নোট আবশ্যক।' : 'A refund note is required.');
      return;
    }
    setRefundError(null);
    setIsSubmittingRefund(true);
    try {
      await onRecordRefund({
        amount: amt,
        method: refundMethod,
        note: refundNote.trim(),
      });
      setShowRefundForm(false);
    } finally {
      setIsSubmittingRefund(false);
    }
  };

  return (
    <section id="order-section-payment" className={`${ORDER_CARD_CLASS} space-y-4`}>
      {/* Header */}
      <div className={ORDER_SECTION_HEADER_CLASS}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={ORDER_SECTION_ICON_CLASS}>
            <CreditCard className="w-4 h-4" />
          </span>
          <h2 className={ORDER_SECTION_TITLE_CLASS}>
            {isBn ? 'পেমেন্ট' : 'Payment'}
          </h2>
        </div>

        <span
          className={`px-2.5 py-1 rounded-full border text-[11px] font-extrabold shrink-0 ${paymentBadgeClass}`}
        >
          {paymentBadgeLabel}
        </span>
      </div>

      {canRecordPayment && !isReadOnly && (
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={openAddPayment}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isBn ? 'পেমেন্ট যোগ করুন' : 'Add Payment'}</span>
          </button>
        </div>
      )}

      {/* R13: Refund Pending Banner */}
      {fin.refundPending && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <RotateCcw className="w-4.5 h-4.5 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-900 font-semibold">
              {isBn
                ? `রিফান্ড বাকি: ${formatMoney(fin.refundDueAmount, true)} কাস্টমারকে ফেরত দিতে হবে`
                : `Refund Pending: ${formatMoney(fin.refundDueAmount, false)} owed to customer`}
            </div>
          </div>

          {canRecordPayment && !isReadOnly && (
            <button
              type="button"
              onClick={openRefundForm}
              className="min-h-[40px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer print:hidden"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isBn ? 'রিফান্ড রেকর্ড করুন' : 'Record Refund'}</span>
            </button>
          )}
        </div>
      )}

      {/* A10: Distinct Courier-Held vs Customer-Due Status Banner */}
      {fin.codMoneyState === 'courier_held' && fin.courierHeldAmount > 0 && (
        <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-bold text-indigo-900">
            {isBn
              ? `${order.courierName ? `${order.courierName} ` : ''}কুরিয়ারের কাছে জমা: ${formatMoney(
                  fin.courierHeldAmount,
                  true
                )}`
              : `Held by ${order.courierName || 'Courier'}: ${formatMoney(
                  fin.courierHeldAmount,
                  false
                )}`}
          </div>
          <span className="text-[11px] font-semibold text-indigo-700">
            {isBn ? 'কুরিয়ার খাতায় সেটেল হলে স্বয়ংক্রিয় পরিশোধিত হবে' : 'Auto-marks Paid once settled in Courier Khata'}
          </span>
        </div>
      )}

      {fin.codMoneyState === 'customer_due' && fin.customerDueAmount > 0 && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-extrabold text-rose-900">
            {isBn
              ? `কাস্টমারের কাছে বকেয়া: ${formatMoney(fin.customerDueAmount, true)}`
              : `Customer Due Open: ${formatMoney(fin.customerDueAmount, false)}`}
          </div>
          {canRecordPayment && !isReadOnly && onCollectCustomerDue && (
            <button
              type="button"
              disabled={isCollectingDue}
              onClick={async () => {
                setIsCollectingDue(true);
                try {
                  await onCollectCustomerDue();
                } finally {
                  setIsCollectingDue(false);
                }
              }}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {isCollectingDue
                  ? isBn
                    ? 'সংরক্ষণ...'
                    : 'Saving...'
                  : isBn
                  ? 'বকেয়া সংগ্রহ করুন'
                  : 'Collect Due'}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Key Payment KPIs */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-3">
          <span className="text-[11px] font-semibold text-slate-500 block">
            {isBn ? 'পেমেন্ট মাধ্যম' : 'Method'}
          </span>
          <p className="text-xs sm:text-sm font-extrabold text-slate-900 mt-1 truncate">
            {order.paymentMethod || 'Cash on Delivery'}
          </p>
        </div>

        <div className="rounded-xl bg-emerald-50/50 border border-emerald-200/80 p-3">
          <span className="text-[11px] font-semibold text-emerald-700 block">
            {isBn ? 'পরিশোধিত' : 'Paid'}
          </span>
          <p className="text-sm sm:text-base font-extrabold text-emerald-800 tabular-nums mt-0.5">
            {formatMoney(fin.paidAmount, isBn)}
          </p>
        </div>

        {fin.codMoneyState === 'courier_held' ? (
          <div className="rounded-xl bg-indigo-50/70 border border-indigo-200 p-3">
            <span className="text-[11px] font-semibold text-indigo-800 block">
              {isBn ? 'কুরিয়ারে জমা' : 'Courier Held'}
            </span>
            <p className="text-sm sm:text-base font-extrabold text-indigo-900 tabular-nums mt-0.5">
              {formatMoney(fin.courierHeldAmount, isBn)}
            </p>
          </div>
        ) : (
          <div
            className={`rounded-xl p-3 border ${
              fin.codMoneyState === 'customer_due'
                ? 'bg-rose-50/70 border-rose-300'
                : 'bg-amber-50/60 border-amber-200'
            }`}
          >
            <span
              className={`text-[11px] font-semibold block ${
                fin.codMoneyState === 'customer_due' ? 'text-rose-800' : 'text-amber-800'
              }`}
            >
              {isBn ? 'বকেয়া' : 'Due'}
            </span>
            <p
              className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                fin.codMoneyState === 'customer_due' ? 'text-rose-900' : 'text-amber-900'
              }`}
            >
              {formatMoney(fin.dueAmount, isBn)}
            </p>
          </div>
        )}
      </div>

      {/* Inline + Payment Panel */}
      {showAddPayment && (
        <form
          onSubmit={handleSubmitPayment}
          className="rounded-xl border-2 border-[#0F766E]/30 bg-[#FFF9EC] p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {isBn ? 'নতুন পেমেন্ট রেকর্ড করুন' : 'Record New Payment'}
            </h3>
            <button
              type="button"
              onClick={() => setShowAddPayment(false)}
              className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {payError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{payError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn ? 'পরিমাণ (৳) *' : 'Amount (৳) *'}
              </label>
              <input
                type="number"
                min={1}
                step="1"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold tabular-nums focus:border-[#0F766E] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn ? 'পেমেন্ট মাধ্যম *' : 'Method *'}
              </label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold focus:border-[#0F766E] outline-none"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isMobileWallet(payMethod) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'প্রেরকের নম্বর *' : 'Sender Number *'}
                </label>
                <input
                  type="tel"
                  value={senderNumber}
                  onChange={(e) => setSenderNumber(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-mono focus:border-[#0F766E] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'ট্রানজেকশন আইডি (TrxID) *' : 'Transaction ID (TrxID) *'}
                </label>
                <input
                  type="text"
                  value={trxId}
                  onChange={(e) => {
                    setTrxId(e.target.value);
                    setConfirmDuplicateTrx(false);
                  }}
                  placeholder="e.g. 9A7B6C5D"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-mono uppercase focus:border-[#0F766E] outline-none"
                />
              </div>
            </div>
          )}

          {/* Section 12: Red Duplicate TrxID Warning */}
          {duplicateTrxOrder && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 space-y-2">
              <div className="flex items-start gap-2 text-xs text-rose-900 font-bold">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <span>
                    {isBn
                      ? `সতর্কতা: এই TrxID ইতিমধ্যে অর্ডার #${duplicateTrxOrder.id}-এ পাওয়া গেছে!`
                      : `Warning: This TrxID was already used on Order #${duplicateTrxOrder.id}!`}
                  </span>{' '}
                  <button
                    type="button"
                    onClick={() => onOpenOrder(duplicateTrxOrder)}
                    className="underline text-rose-700 cursor-pointer"
                  >
                    {isBn ? 'অর্ডার দেখুন' : 'View order'}
                  </button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-rose-900 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmDuplicateTrx}
                  onChange={(e) => setConfirmDuplicateTrx(e.target.checked)}
                  className="w-4 h-4 accent-rose-600"
                />
                <span>
                  {isBn
                    ? 'আমি যাচাই করেছি এবং তবুও এই পেমেন্টটি সংরক্ষণ করতে চাই'
                    : 'I verified this transaction and confirm saving anyway'}
                </span>
              </label>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {isBn ? 'নোট (ঐচ্ছিক)' : 'Note (Optional)'}
            </label>
            <input
              type="text"
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              placeholder={isBn ? 'পেমেন্ট সংক্রান্ত মন্তব্য...' : 'Optional payment reference...'}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs focus:border-[#0F766E] outline-none"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddPayment(false)}
              className="h-9 px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={isSubmittingPay}
              className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isSubmittingPay ? (isBn ? 'সংরক্ষণ...' : 'Saving...') : isBn ? 'পেমেন্ট সংরক্ষণ' : 'Save Payment'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Inline Refund Form (R13) */}
      {showRefundForm && (
        <form
          onSubmit={handleSubmitRefund}
          className="rounded-xl border-2 border-rose-200 bg-rose-50/50 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-rose-900">
              {isBn ? 'রিফান্ড রেকর্ড করুন' : 'Record Refund'}
            </h3>
            <button
              type="button"
              onClick={() => setShowRefundForm(false)}
              className="w-7 h-7 rounded-lg bg-white border border-rose-200 flex items-center justify-center text-rose-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {refundError && (
            <div className="p-2.5 rounded-xl bg-rose-100 text-rose-900 text-xs font-semibold">
              {refundError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-rose-900 mb-1">
                {isBn ? 'রিফান্ড পরিমাণ (৳) *' : 'Refund Amount (৳) *'}
              </label>
              <input
                type="number"
                min={1}
                max={fin.refundDueAmount}
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-rose-300 bg-white text-sm font-bold tabular-nums outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-rose-900 mb-1">
                {isBn ? 'রিফান্ড মাধ্যম *' : 'Refund Method *'}
              </label>
              <select
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2.5 rounded-xl border border-rose-300 bg-white text-sm font-semibold outline-none"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-rose-900 mb-1">
              {isBn ? 'রিফান্ড নোট / TrxID *' : 'Refund Note / Reference *'}
            </label>
            <input
              type="text"
              value={refundNote}
              onChange={(e) => setRefundNote(e.target.value)}
              placeholder={isBn ? 'যেমন: bKash-এ ফেরত পাঠানো হয়েছে (TrxID...)' : 'e.g. Refunded via bKash TrxID...'}
              className="w-full px-3 py-2.5 rounded-xl border border-rose-300 bg-white text-xs outline-none"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowRefundForm(false)}
              className="h-9 px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={isSubmittingRefund}
              className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isSubmittingRefund ? (isBn ? 'সংরক্ষণ...' : 'Saving...') : isBn ? 'রিফান্ড নিশ্চিত করুন' : 'Confirm Refund'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Transaction History List */}
      <div className="space-y-2">
        <span className="text-xs font-bold text-slate-700 block">
          {isBn ? 'লেনদেনের তালিকা' : 'Transaction History'}
        </span>

        {records.length === 0 ? (
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs text-slate-500 font-medium">
            {isBn ? 'এখনো কোনো পেমেন্ট লেনদেন রেকর্ড হয়নি।' : 'No payment transactions recorded yet.'}
          </div>
        ) : (
          <div className="space-y-2">
            {records.map((rec) => {
              const isRefund = rec.type === 'refund';
              return (
                <div
                  key={rec.id}
                  className={`p-3 rounded-xl border text-xs flex flex-wrap items-start justify-between gap-2 ${
                    isRefund
                      ? 'bg-rose-50/40 border-rose-200'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md font-bold text-[11px] ${
                          isRefund
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-teal-50 text-[#0F766E]'
                        }`}
                      >
                        {isRefund ? (isBn ? 'রিফান্ড' : 'Refund') : rec.method}
                      </span>
                      {rec.transactionId && (
                        <span className="font-mono text-[11px] font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded-md">
                          {rec.transactionId}
                        </span>
                      )}
                      {rec.senderNumber && (
                        <span className="font-mono text-[11px] text-slate-600">{rec.senderNumber}</span>
                      )}
                    </div>
                    {rec.note && <p className="text-slate-600 break-words">{rec.note}</p>}
                    <p className="text-[11px] text-slate-500">
                      {rec.recordedBy} · {formatBanglaOrderDateTime(rec.recordedAt, isBn, { includeWeekday: false })}
                    </p>
                  </div>

                  <span
                    className={`text-sm font-extrabold tabular-nums shrink-0 ${
                      isRefund ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {isRefund ? '-' : '+'}
                    {formatMoney(rec.amount, isBn)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
