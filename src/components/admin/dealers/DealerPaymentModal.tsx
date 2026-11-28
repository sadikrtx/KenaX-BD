import React, { useState } from 'react';
import {
  X,
  Check,
  Wallet,
  AlertTriangle,
  Copy,
} from 'lucide-react';
import type {
  Dealer,
  DealerPayment,
  PaymentDirection,
  PaymentMethod,
  DealerTransaction,
} from '../../../types/dealer';
import { formatBanglaCurrency } from './dealerAnalyticsEngine';

interface DealerPaymentModalProps {
  dealers: Dealer[];
  transactions: DealerTransaction[];
  selectedDealerId?: string;
  selectedTransactionId?: string;
  quickMode?: boolean;
  editingPayment?: DealerPayment | null;
  templatePayment?: DealerPayment | null;
  onSave: (payment: Omit<DealerPayment, 'id' | 'createdAt'>) => void;
  onUpdate?: (id: string, updates: Partial<DealerPayment>) => void;
  onClose: () => void;
}

export const DealerPaymentModal: React.FC<DealerPaymentModalProps> = ({
  dealers,
  transactions,
  selectedDealerId,
  selectedTransactionId,
  quickMode = false,
  editingPayment = null,
  templatePayment = null,
  onSave,
  onUpdate,
  onClose,
}) => {
  const sourcePayment = editingPayment || templatePayment;

  const [dealerId, setDealerId] = useState<string>(
    sourcePayment?.dealerId || selectedDealerId || dealers[0]?.id || ''
  );
  const [paymentDirection, setPaymentDirection] = useState<PaymentDirection>(
    sourcePayment?.paymentDirection || 'paid_to_dealer'
  );
  const [amount, setAmount] = useState<number>(sourcePayment?.amount || 0);
  const [paymentDate, setPaymentDate] = useState<string>(
    editingPayment?.paymentDate || new Date().toISOString().split('T')[0]
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    sourcePayment?.paymentMethod || 'Cash'
  );
  const [transactionReference, setTransactionReference] = useState<string>(
    editingPayment ? editingPayment.transactionReference || '' : ''
  );
  const [relatedTransactionId, setRelatedTransactionId] = useState<string>(
    editingPayment?.relatedTransactionId || selectedTransactionId || ''
  );
  const [relatedInvoiceNumber, setRelatedInvoiceNumber] = useState<string>(
    editingPayment?.relatedInvoiceNumber || ''
  );
  const [notes, setNotes] = useState<string>(sourcePayment?.notes || '');
  const [error, setError] = useState<string | null>(null);
  const [confirmEditStep, setConfirmEditStep] = useState(false);

  const selectedDealer = dealers.find((d) => d.id === dealerId);
  const dealerTxns = transactions.filter(
    (t) => t.dealerId === dealerId && t.remainingAmount > 0
  );

  const handleTransactionSelect = (txnId: string) => {
    setRelatedTransactionId(txnId);
    const target = transactions.find((t) => t.id === txnId);
    if (target) {
      setAmount(target.remainingAmount);
      if (target.referenceNumber) {
        setRelatedInvoiceNumber(target.referenceNumber);
      }
    }
  };

  const executeSave = () => {
    if (editingPayment && onUpdate) {
      onUpdate(editingPayment.id, {
        dealerId,
        dealerName: selectedDealer?.name,
        dealerShopName: selectedDealer?.shopName,
        paymentDate,
        paymentDirection,
        amount: Number(amount),
        paymentMethod,
        transactionReference: transactionReference.trim() || undefined,
        relatedTransactionId: relatedTransactionId || undefined,
        relatedInvoiceNumber: relatedInvoiceNumber.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      onClose();
      return;
    }

    onSave({
      dealerId,
      dealerName: selectedDealer?.name,
      dealerShopName: selectedDealer?.shopName,
      paymentDate,
      paymentDirection,
      amount: Number(amount),
      paymentMethod,
      transactionReference: transactionReference.trim() || undefined,
      relatedTransactionId: relatedTransactionId || undefined,
      relatedInvoiceNumber: relatedInvoiceNumber.trim() || undefined,
      recordedBy: 'Admin',
      notes: notes.trim() || undefined,
      verificationStatus: 'verified',
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!dealerId) {
      setError('অনুগ্রহ করে একজন ডিলার নির্বাচন করুন।');
      return;
    }
    if (amount <= 0) {
      setError('পেমেন্টের পরিমাণ ৳০-এর বেশি হতে হবে।');
      return;
    }

    // Section 4 Correction Rule: confirm before editing an existing payment
    if (editingPayment && !confirmEditStep) {
      setConfirmEditStep(true);
      return;
    }

    executeSave();
  };

  const isDealerFixed = Boolean(quickMode && selectedDealerId);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Mobile bottom-sheet grab handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-1 bg-white">
          <span className="w-10 h-1 rounded-full bg-slate-200" />
        </div>

        {/* Header — Compact & clean */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </span>
            <h3 className="font-bold text-[15px] sm:text-base text-slate-900 truncate">
              {editingPayment
                ? `পেমেন্ট সম্পাদনা (${editingPayment.id})`
                : templatePayment
                ? 'আগের মতো আরেকটা পেমেন্ট'
                : isDealerFixed
                ? `পেমেন্ট দিন: ${selectedDealer?.shopName || selectedDealer?.name || ''}`
                : 'পেমেন্ট রেকর্ড করুন'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Short Form with Scrollable Body + Sticky Footer */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 text-xs">
            {templatePayment && !editingPayment && (
              <div className="p-3 rounded-xl bg-[#0F766E]/10 border border-[#0F766E]/25 text-[#0F766E] text-xs font-semibold flex items-center gap-2">
                <Copy className="w-4 h-4 shrink-0" />
                <span>
                  আগের পেমেন্ট ({templatePayment.id}) থেকে তথ্য প্রি-ফিল করা হয়েছে — নিশ্চিত করে সংরক্ষণ করুন।
                </span>
              </div>
            )}

            {editingPayment && confirmEditStep && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 space-y-2.5">
                <div className="flex items-start gap-2 text-xs font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    আপনি কি নিশ্চিতভাবে এই পেমেন্ট এন্ট্রিটি সংশোধন করতে চান? লেজারে &apos;সংশোধিত&apos; চিহ্ন যুক্ত হবে।
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={executeSave}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0d645d] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>হ্যাঁ, সংশোধন নিশ্চিত করুন</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEditStep(false)}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer transition"
                  >
                    <span>ফিরে যান</span>
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Dealer Display or Select */}
            {isDealerFixed && selectedDealer ? (
              <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-medium text-slate-500 block">
                    ডিলার
                  </span>
                  <span className="font-bold text-sm text-slate-900 truncate block">
                    {selectedDealer.shopName || selectedDealer.name}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono text-[11px] font-semibold text-slate-600 shrink-0">
                  {selectedDealer.id}
                </span>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ডিলার <span className="text-rose-600">*</span>
                </label>
                <select
                  required
                  value={dealerId}
                  onChange={(e) => {
                    setConfirmEditStep(false);
                    setDealerId(e.target.value);
                    setRelatedTransactionId('');
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm font-medium focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none cursor-pointer"
                >
                  {dealers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.shopName || d.name} ({d.id})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Amount & Date side by side */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  পরিমাণ (৳) <span className="text-rose-600">*</span>
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  placeholder="যেমন: 25000"
                  value={amount || ''}
                  onChange={(e) => {
                    setConfirmEditStep(false);
                    setAmount(Number(e.target.value) || 0);
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-[#0F766E]/60 bg-white text-[#0F766E] font-mono font-bold text-sm focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  তারিখ <span className="text-rose-600">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => {
                    setConfirmEditStep(false);
                    setPaymentDate(e.target.value);
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                />
              </div>
            </div>

            {/* Method & Reference side by side */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  পেমেন্ট মাধ্যম
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as PaymentMethod)
                  }
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none cursor-pointer"
                >
                  <option value="Cash">নগদ ক্যাশ</option>
                  <option value="Bank Transfer">ব্যাংক ট্রান্সফার</option>
                  <option value="bKash">বিকাশ</option>
                  <option value="Nagad">নগদ</option>
                  <option value="Rocket">রকেট</option>
                  <option value="Cheque">চেক</option>
                  <option value="Other">অন্যান্য</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  রেফারেন্স / TrxID
                </label>
                <input
                  type="text"
                  placeholder="যেমন: TRX-99281"
                  value={transactionReference}
                  onChange={(e) => setTransactionReference(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white font-mono text-sm font-medium text-slate-900 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                />
              </div>
            </div>

            {/* Optional Bill Allocation */}
            {dealerTxns.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  বকেয়া বিলের সাথে সমন্বয়
                </label>
                <select
                  value={relatedTransactionId}
                  onChange={(e) => handleTransactionSelect(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:border-[#0F766E] outline-none cursor-pointer"
                >
                  <option value="">— সাধারণ পেমেন্ট (নির্দিষ্ট বিল ছাড়া) —</option>
                  {dealerTxns.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id} · বকেয়া: {formatBanglaCurrency(t.remainingAmount)}
                      {t.referenceNumber ? ` · বিল: ${t.referenceNumber}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Segmented Control for Payment Direction */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                পেমেন্টের দিক
              </label>
              <div
                role="radiogroup"
                aria-label="পেমেন্টের দিক"
                className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={paymentDirection === 'paid_to_dealer'}
                  onClick={() => setPaymentDirection('paid_to_dealer')}
                  className={`min-h-[36px] py-1.5 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    paymentDirection === 'paid_to_dealer'
                      ? 'bg-[#0F766E] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ডিলারকে পরিশোধ
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={paymentDirection === 'received_from_dealer'}
                  onClick={() => setPaymentDirection('received_from_dealer')}
                  className={`min-h-[36px] py-1.5 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    paymentDirection === 'received_from_dealer'
                      ? 'bg-[#0F766E] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ডিলার থেকে প্রাপ্ত
                </button>
              </div>
            </div>

            {/* Note */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                নোট
              </label>
              <textarea
                rows={2}
                placeholder="পেমেন্ট সম্পর্কিত সংক্ষিপ্ত নোট..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs resize-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
              />
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-slate-200 bg-white flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs sm:text-sm font-semibold transition cursor-pointer"
            >
              বাতিল করুন
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-4 sm:px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0d645d] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>
                {editingPayment ? 'সংশোধন সংরক্ষণ করুন' : 'পেমেন্ট সংরক্ষণ করুন'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
