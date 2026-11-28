import React, { useState, useEffect } from 'react';
import { X, Truck, Percent, Receipt, AlertCircle, Check } from 'lucide-react';
import type { Order } from '../../../../types/index.ts';
import { computeOrderFinancials, formatMoney } from '../../../../utils/orderStatusMachine.ts';

export type InlineAdjustKind = 'delivery' | 'discount' | 'total';

export interface InlineAdjustResult {
  kind: InlineAdjustKind;
  newValue: number;
  note: string;
  couponCode?: string;
}

interface OrderInlineAdjustDrawerProps {
  kind: InlineAdjustKind | null;
  order: Order;
  isBn: boolean;
  isSaving?: boolean;
  onClose: () => void;
  onSave: (result: InlineAdjustResult) => Promise<void> | void;
}

/**
 * Right-side slide-over drawer on desktop / full-screen sheet on mobile (Section 8).
 * NEVER a centered popup box.
 * Strictly requires a reason note for Delivery Charge edit, Discount, and Total override.
 */
export const OrderInlineAdjustDrawer: React.FC<OrderInlineAdjustDrawerProps> = ({
  kind,
  order,
  isBn,
  isSaving = false,
  onClose,
  onSave,
}) => {
  const fin = computeOrderFinancials(order);
  const [amountInput, setAmountInput] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [couponCode, setCouponCode] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!kind) return;
    setError(null);
    setNote('');
    setCouponCode(order.couponCode || '');
    if (kind === 'delivery') {
      setAmountInput(String(fin.deliveryCharge));
    } else if (kind === 'discount') {
      setAmountInput(String(fin.discount));
    } else {
      setAmountInput(String(fin.totalAmount));
    }
  }, [kind, order.id, fin.deliveryCharge, fin.discount, fin.totalAmount, order.couponCode]);

  if (!kind) return null;

  const numericValue = Math.max(0, Number(amountInput) || 0);

  // Live preview of reconciled totals
  let previewDelivery = fin.deliveryCharge;
  let previewDiscount = fin.discount;
  let previewTotal = fin.totalAmount;

  if (kind === 'delivery') {
    previewDelivery = numericValue;
    previewTotal = Math.max(0, fin.subtotal + previewDelivery - previewDiscount);
  } else if (kind === 'discount') {
    previewDiscount = Math.min(numericValue, fin.subtotal + fin.deliveryCharge);
    previewTotal = Math.max(0, fin.subtotal + previewDelivery - previewDiscount);
  } else {
    previewTotal = numericValue;
    // Reconcile discount so subtotal + delivery - discount = total
    const impliedDiscount = Math.max(0, fin.subtotal + previewDelivery - previewTotal);
    previewDiscount = impliedDiscount;
  }

  const previewDue = Math.max(0, previewTotal - fin.paidAmount);

  const title =
    kind === 'delivery'
      ? isBn
        ? 'ডেলিভারি চার্জ পরিবর্তন'
        : 'Edit Delivery Charge'
      : kind === 'discount'
      ? isBn
        ? 'ডিসকাউন্ট যোগ / পরিবর্তন'
        : 'Apply / Edit Discount'
      : isBn
      ? 'সর্বমোট মূল্য সংশোধন'
      : 'Override Final Total';

  const Icon = kind === 'delivery' ? Truck : kind === 'discount' ? Percent : Receipt;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedNote = note.trim();
    if (!trimmedNote) {
      setError(
        isBn
          ? 'পরিবর্তনটি সংরক্ষণ করতে অবশ্যই একটি কারণ লিখুন।'
          : 'A reason note is required before saving this adjustment.'
      );
      return;
    }
    if (amountInput.trim() === '' || Number.isNaN(Number(amountInput)) || Number(amountInput) < 0) {
      setError(isBn ? 'সঠিক ধনাত্মক সংখ্যা লিখুন।' : 'Enter a valid non-negative amount.');
      return;
    }
    setError(null);
    await onSave({
      kind,
      newValue: numericValue,
      note: trimmedNote,
      couponCode: kind === 'discount' ? couponCode.trim() || undefined : undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[140] bg-slate-950/50 backdrop-blur-[1px] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Clickable backdrop */}
      <div className="flex-1 hidden sm:block" onClick={onClose} />

      {/* Right-side drawer on desktop, full-screen sheet on mobile */}
      <div className="w-full sm:w-[440px] max-w-full h-full bg-white shadow-2xl border-l border-[#EAE0C8] flex flex-col">
        <div className="px-5 py-4 border-b border-[#EAE0C8] bg-[#FFF9EC] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <Icon className="w-4.5 h-4.5" />
            </span>
            <h3 className="text-base font-bold text-slate-900 truncate">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-9 h-9 rounded-xl border border-[#EAE0C8] bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Amount Input */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              {kind === 'delivery'
                ? isBn
                  ? 'নতুন ডেলিভারি চার্জ (৳)'
                  : 'New Delivery Charge (৳)'
                : kind === 'discount'
                ? isBn
                  ? 'ডিসকাউন্ট পরিমাণ (৳)'
                  : 'Discount Amount (৳)'
                : isBn
                ? 'নতুন সর্বমোট মূল্য (৳)'
                : 'New Final Total (৳)'}
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-slate-400">
                ৳
              </span>
              <input
                type="number"
                min={0}
                step="1"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  if (error) setError(null);
                }}
                autoFocus
                className="w-full pl-9 pr-4 py-3 rounded-xl border border-slate-300 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 outline-none text-lg font-bold tabular-nums text-slate-900"
              />
            </div>

            {kind === 'delivery' && (
              <div className="flex flex-wrap gap-2 mt-2.5">
                {[0, 60, 70, 120, 130].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountInput(String(preset))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                      numericValue === preset
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]'
                    }`}
                  >
                    {preset === 0 ? (isBn ? 'ফ্রি (৳০)' : 'Free (৳0)') : formatMoney(preset, isBn)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {kind === 'discount' && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {isBn ? 'কুপন কোড (ঐচ্ছিক)' : 'Coupon Code (Optional)'}
              </label>
              <input
                type="text"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder={isBn ? 'যেমন: KENAX10' : 'e.g. KENAX10'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 outline-none text-sm font-mono font-semibold text-slate-900"
              />
            </div>
          )}

          {/* Mandatory Reason Note */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              {isBn ? 'পরিবর্তনের কারণ *' : 'Reason Note *'}
            </label>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                if (error) setError(null);
              }}
              placeholder={
                isBn
                  ? 'কেন এই পরিবর্তন করা হচ্ছে তা স্পষ্টভাবে লিখুন (টাইমলাইনে সংরক্ষিত হবে)...'
                  : 'Write why this adjustment is being made (logged to timeline)...'
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 outline-none text-sm text-slate-900 resize-none"
            />
          </div>

          {/* Live Reconciled Calculation Box */}
          <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between text-slate-600">
              <span>{isBn ? 'সাবটোটাল' : 'Subtotal'}</span>
              <span className="font-semibold tabular-nums">{formatMoney(fin.subtotal, isBn)}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600">
              <span>{isBn ? 'ডেলিভারি চার্জ' : 'Delivery Charge'}</span>
              <span className="font-semibold tabular-nums">{formatMoney(previewDelivery, isBn)}</span>
            </div>
            <div className="flex items-center justify-between text-emerald-700">
              <span>{isBn ? 'ডিসকাউন্ট' : 'Discount'}</span>
              <span className="font-semibold tabular-nums">-{formatMoney(previewDiscount, isBn)}</span>
            </div>
            <div className="pt-2 border-t border-[#EAE0C8] flex items-center justify-between text-sm font-bold text-slate-900">
              <span>{isBn ? 'নতুন সর্বমোট' : 'Updated Total'}</span>
              <span className="text-[#0F766E] tabular-nums">{formatMoney(previewTotal, isBn)}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600">
              <span>{isBn ? 'পরিশোধিত' : 'Already Paid'}</span>
              <span className="font-semibold tabular-nums text-emerald-700">
                {formatMoney(fin.paidAmount, isBn)}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm font-bold text-amber-800">
              <span>{isBn ? 'নতুন বকেয়া' : 'Updated Due'}</span>
              <span className="tabular-nums">{formatMoney(previewDue, isBn)}</span>
            </div>
          </div>
        </form>

        <div className="p-4 border-t border-[#EAE0C8] bg-white flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="flex-1 h-11 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSaving}
            className="flex-1 h-11 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Check className="w-4 h-4" />
            <span>{isSaving ? (isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...') : isBn ? 'সংরক্ষণ করুন' : 'Save Change'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
