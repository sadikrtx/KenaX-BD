import React, { useState, useEffect } from 'react';
import {
  X,
  Plus,
  Trash2,
  Check,
  ShoppingCart,
  FileText,
  AlertTriangle,
  Copy,
  Package,
} from 'lucide-react';
import type {
  Dealer,
  DealerTransaction,
  DealerTransactionItem,
  DealerTransactionType,
  DealerTransactionStatus,
} from '../../../types/dealer';
import type { Product } from '../../../types';
import { formatBanglaCurrency, toBanglaDigits } from './dealerAnalyticsEngine';

interface DealerTransactionModalProps {
  dealers: Dealer[];
  products?: Product[];
  selectedDealerId?: string;
  editingTransaction?: DealerTransaction | null;
  templateTransaction?: DealerTransaction | null;
  onSave: (txn: Omit<DealerTransaction, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdate?: (
    id: string,
    updates: Partial<DealerTransaction>
  ) => void;
  onClose: () => void;
}

export const DealerTransactionModal: React.FC<DealerTransactionModalProps> = ({
  dealers,
  products = [],
  selectedDealerId,
  editingTransaction = null,
  templateTransaction = null,
  onSave,
  onUpdate,
  onClose,
}) => {
  const sourceTxn = editingTransaction || templateTransaction;

  const [dealerId, setDealerId] = useState<string>(
    sourceTxn?.dealerId || selectedDealerId || dealers[0]?.id || ''
  );
  const [transactionType, setTransactionType] = useState<DealerTransactionType>(
    sourceTxn?.transactionType || 'purchase'
  );
  const [transactionDate, setTransactionDate] = useState<string>(
    editingTransaction?.transactionDate ||
      new Date().toISOString().split('T')[0]
  );
  const [referenceNumber, setReferenceNumber] = useState<string>(
    editingTransaction ? editingTransaction.referenceNumber || '' : ''
  );
  const [paymentDueDate, setPaymentDueDate] = useState<string>(
    editingTransaction?.paymentDueDate || ''
  );
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState<string>(
    editingTransaction?.expectedDeliveryDate || ''
  );
  const [notes, setNotes] = useState<string>(sourceTxn?.notes || '');
  const [status] = useState<DealerTransactionStatus>(
    editingTransaction?.status || 'pending'
  );

  // Line items
  const [items, setItems] = useState<DealerTransactionItem[]>(() => {
    if (sourceTxn && sourceTxn.items && sourceTxn.items.length > 0) {
      return sourceTxn.items.map((it, idx) => ({
        ...it,
        id: `item-${Date.now()}-${idx + 1}`,
      }));
    }
    return [
      {
        id: `item-${Date.now()}-1`,
        productName: '',
        quantity: 1,
        unit: 'pcs',
        unitPrice: 0,
        lineTotal: 0,
      },
    ];
  });

  const [discount, setDiscount] = useState<number>(sourceTxn?.discount || 0);
  const [transportCharge, setTransportCharge] = useState<number>(
    sourceTxn?.transportCharge || 0
  );
  const [otherCharges] = useState<number>(
    sourceTxn?.otherCharges || 0
  );
  const [amountPaid, setAmountPaid] = useState<number>(
    editingTransaction ? editingTransaction.amountPaid || 0 : 0
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmEditStep, setConfirmEditStep] = useState(false);

  useEffect(() => {
    if (selectedDealerId && !sourceTxn) {
      setDealerId(selectedDealerId);
    }
  }, [selectedDealerId, sourceTxn]);

  const subtotal = items.reduce(
    (sum, item) => sum + (Number(item.lineTotal) || 0),
    0
  );
  const totalAmount = Math.max(
    0,
    subtotal - discount + transportCharge + otherCharges
  );
  const remainingAmount = Math.max(0, totalAmount - amountPaid);

  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${prev.length + 1}`,
        productName: '',
        quantity: 1,
        unit: 'pcs',
        unitPrice: 0,
        lineTotal: 0,
      },
    ]);
  };

  const handleRemoveItem = (index: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleItemChange = (
    index: number,
    field: keyof DealerTransactionItem,
    val: string | number
  ) => {
    setItems((prev) => {
      const copy = [...prev];
      const item = { ...copy[index], [field]: val };

      // Section 6: Optional product picker links productId & fills product name + unit cost
      if (field === 'productId') {
        if (!val) {
          item.productId = undefined;
        } else {
          const prod = products.find((p) => String(p.id) === String(val));
          if (prod) {
            item.productId = String(prod.id);
            item.productName = prod.name || (prod as any).title || '';
            if (prod.costPrice && Number(prod.costPrice) > 0) {
              item.unitPrice = Number(prod.costPrice);
            } else if (prod.price && Number(prod.price) > 0 && !item.unitPrice) {
              item.unitPrice = Number(prod.price);
            }
          }
        }
      }

      const qty = Number(item.quantity) || 0;
      const price = Number(item.unitPrice) || 0;
      item.lineTotal = qty * price;

      copy[index] = item;
      return copy;
    });
  };

  const executeSave = () => {
    const validItems = items.filter(
      (i) => i.productName.trim() && i.quantity > 0
    );
    const selectedDealer = dealers.find((d) => d.id === dealerId);
    const computedStatus: DealerTransactionStatus =
      remainingAmount === 0 && totalAmount > 0
        ? 'completed'
        : amountPaid > 0
        ? 'partially_paid'
        : status;

    if (editingTransaction && onUpdate) {
      onUpdate(editingTransaction.id, {
        dealerId,
        dealerName: selectedDealer?.name,
        dealerShopName: selectedDealer?.shopName,
        transactionDate,
        transactionType,
        referenceNumber: referenceNumber.trim() || undefined,
        items: validItems,
        subtotal,
        discount,
        transportCharge,
        otherCharges,
        totalAmount,
        amountPaid,
        remainingAmount,
        paymentDueDate: paymentDueDate || undefined,
        expectedDeliveryDate: expectedDeliveryDate || undefined,
        status: computedStatus,
        notes: notes.trim() || undefined,
      });
      onClose();
      return;
    }

    onSave({
      dealerId,
      dealerName: selectedDealer?.name,
      dealerShopName: selectedDealer?.shopName,
      transactionDate,
      transactionType,
      referenceNumber: referenceNumber.trim() || undefined,
      items: validItems,
      subtotal,
      discount,
      transportCharge,
      otherCharges,
      totalAmount,
      amountPaid,
      remainingAmount,
      paymentDueDate: paymentDueDate || undefined,
      expectedDeliveryDate: expectedDeliveryDate || undefined,
      status: computedStatus,
      notes: notes.trim() || undefined,
      createdBy: 'Admin',
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!dealerId) {
      setError('অনুগ্রহ করে একজন ডিলার নির্বাচন করুন।');
      return;
    }

    const validItems = items.filter(
      (i) => i.productName.trim() && i.quantity > 0
    );
    if (validItems.length === 0) {
      setError('কমপক্ষে একটি পণ্যের নাম এবং পরিমাণ উল্লেখ করুন।');
      return;
    }

    // Section 4 Correction Rule: Editing an existing entry requires confirmation
    if (editingTransaction && !confirmEditStep) {
      setConfirmEditStep(true);
      return;
    }

    executeSave();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Mobile bottom-sheet grab handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-1 bg-white">
          <span className="w-10 h-1 rounded-full bg-slate-200" />
        </div>

        {/* Header — Compact & clean */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center shrink-0">
              <ShoppingCart className="w-4 h-4" />
            </span>
            <h3 className="font-bold text-[15px] sm:text-base text-slate-900 truncate">
              {editingTransaction
                ? `লেনদেন সম্পাদনা (${editingTransaction.id})`
                : templateTransaction
                ? 'আগের মতো আরেকটা নতুন লেনদেন'
                : 'নতুন ক্রয় / লেনদেন যোগ করুন'}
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

        {/* Form with Scrollable Fields + Sticky Summary Bar + Sticky Footer */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5">
            {/* Template Copy Notice */}
            {templateTransaction && !editingTransaction && (
              <div className="p-3 rounded-xl bg-[#0F766E]/10 border border-[#0F766E]/25 text-[#0F766E] text-xs font-semibold flex items-center gap-2">
                <Copy className="w-4 h-4 shrink-0" />
                <span>
                  আগের লেনদেন ({templateTransaction.id}) থেকে তথ্য কপি করা হয়েছে — যাচাই করে নতুন এন্ট্রি হিসেবে সংরক্ষণ করুন।
                </span>
              </div>
            )}

            {/* Edit Confirmation Step */}
            {editingTransaction && confirmEditStep && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 space-y-2.5">
                <div className="flex items-start gap-2 text-xs font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    আপনি কি নিশ্চিতভাবে এই লেনদেনটি সংশোধন করতে চান? সংরক্ষণের পর লেজারে &apos;সংশোধিত&apos; চিহ্ন যুক্ত হবে।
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

            {/* Group 1: লেনদেনের তথ্য */}
            <section className="space-y-2.5">
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide border-b border-slate-100 pb-1.5">
                লেনদেনের তথ্য
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ডিলার <span className="text-rose-600">*</span>
                  </label>
                  <select
                    required
                    value={dealerId}
                    onChange={(e) => {
                      setConfirmEditStep(false);
                      setDealerId(e.target.value);
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-semibold focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none cursor-pointer"
                  >
                    {dealers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.shopName || d.name} ({d.id})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    লেনদেনের ধরন
                  </label>
                  <select
                    value={transactionType}
                    onChange={(e) => {
                      setConfirmEditStep(false);
                      setTransactionType(e.target.value as DealerTransactionType);
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-semibold focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none cursor-pointer"
                  >
                    <option value="purchase">ক্রয়</option>
                    <option value="sale_to_dealer">বিক্রি</option>
                    <option value="return_outward">ফেরত</option>
                    <option value="adjustment_credit">সমন্বয় — ছাড়/ক্রেডিট</option>
                    <option value="adjustment_debit">সমন্বয় — ডেবিট/চার্জ</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    তারিখ <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={transactionDate}
                    onChange={(e) => {
                      setConfirmEditStep(false);
                      setTransactionDate(e.target.value);
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-semibold focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    বিল / চালান রেফারেন্স
                  </label>
                  <input
                    type="text"
                    placeholder="যেমন: INV-88219"
                    value={referenceNumber}
                    onChange={(e) => {
                      setConfirmEditStep(false);
                      setReferenceNumber(e.target.value);
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-mono font-semibold focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                  />
                </div>
              </div>
            </section>

            {/* Group 2: পণ্য ও আইটেম */}
            <section className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                <div className="flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#0F766E]" />
                  <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                    পণ্য ও আইটেম ({toBanglaDigits(items.length)})
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={handleAddItem}
                  className="min-h-[34px] px-3 py-1 rounded-lg border border-dashed border-[#0F766E]/45 bg-[#0F766E]/5 text-[#0F766E] hover:bg-[#0F766E]/10 text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>আরেকটি পণ্য যোগ করুন</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/40 space-y-2.5"
                  >
                    {products.length > 0 && (
                      <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
                        <label className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1 shrink-0">
                          <Package className="w-3.5 h-3.5 text-[#0F766E]" />
                          <span>ক্যাটালগ:</span>
                        </label>
                        <select
                          value={item.productId || ''}
                          onChange={(e) =>
                            handleItemChange(idx, 'productId', e.target.value)
                          }
                          className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium focus:border-[#0F766E] outline-none cursor-pointer"
                        >
                          <option value="">— ক্যাটালগ থেকে পণ্য বাছাই (ঐচ্ছিক) —</option>
                          {products.map((p) => (
                            <option key={p.id} value={String(p.id)}>
                              {p.name}
                              {p.costPrice
                                ? ` (${formatBanglaCurrency(p.costPrice)})`
                                : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
                      <div className="col-span-2 sm:col-span-4">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          পণ্যের নাম #{toBanglaDigits(idx + 1)}{' '}
                          <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="পণ্যের নাম লিখুন"
                          value={item.productName}
                          onChange={(e) =>
                            handleItemChange(idx, 'productName', e.target.value)
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:border-[#0F766E] outline-none"
                        />
                      </div>

                      <div className="col-span-2 sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          ভ্যারিয়েন্ট / SKU
                        </label>
                        <input
                          type="text"
                          placeholder="ঐচ্ছিক"
                          value={item.variant || item.sku || ''}
                          onChange={(e) =>
                            handleItemChange(idx, 'variant', e.target.value)
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:border-[#0F766E] outline-none"
                        />
                      </div>

                      <div className="col-span-1 sm:col-span-1">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          পরিমাণ
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={item.quantity}
                          onChange={(e) =>
                            handleItemChange(
                              idx,
                              'quantity',
                              Number(e.target.value) || 1
                            )
                          }
                          className="w-full h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs font-mono font-bold text-center focus:border-[#0F766E] outline-none"
                        />
                      </div>

                      <div className="col-span-1 sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          একক
                        </label>
                        <select
                          value={item.unit}
                          onChange={(e) =>
                            handleItemChange(idx, 'unit', e.target.value)
                          }
                          className="w-full h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold focus:border-[#0F766E] outline-none"
                        >
                          <option value="pcs">পিস</option>
                          <option value="box">বক্স</option>
                          <option value="pack">প্যাক</option>
                          <option value="set">সেট</option>
                          <option value="dozen">ডজন</option>
                          <option value="kg">কেজি</option>
                        </select>
                      </div>

                      <div className="col-span-1 sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          একক মূল্য (৳)
                        </label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={item.unitPrice}
                          onChange={(e) =>
                            handleItemChange(
                              idx,
                              'unitPrice',
                              Number(e.target.value) || 0
                            )
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono font-bold text-right focus:border-[#0F766E] outline-none"
                        />
                      </div>

                      <div className="col-span-1 sm:col-span-1 flex items-center justify-end gap-1.5 h-9">
                        <span className="text-xs font-bold text-slate-900 font-mono tabular-nums">
                          {formatBanglaCurrency(item.lineTotal)}
                        </span>
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            className="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer transition"
                            title="মুছুন"
                            aria-label="আইটেম মুছুন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Group 3: তারিখ ও নোট */}
            <section className="space-y-3">
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide border-b border-slate-100 pb-1.5">
                তারিখ ও নোট
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    বকেয়া পরিশোধের শেষ তারিখ
                  </label>
                  <input
                    type="date"
                    value={paymentDueDate}
                    onChange={(e) => setPaymentDueDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs focus:border-[#0F766E] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ডেলিভারির সম্ভাব্য তারিখ
                  </label>
                  <input
                    type="date"
                    value={expectedDeliveryDate}
                    onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs focus:border-[#0F766E] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  নোট / চালানের বিবরণ
                </label>
                <textarea
                  rows={2}
                  placeholder="চালান বা লেনদেন সম্পর্কিত সংক্ষিপ্ত নোট..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs resize-none focus:border-[#0F766E] outline-none"
                />
              </div>
            </section>
          </div>

          {/* Sticky Totals Summary Bar — Always Visible While Scrolling Items */}
          <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 sm:px-5 py-3 space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end text-xs">
              <div>
                <span className="block text-[11px] font-medium text-slate-500">
                  সাবটোটাল ({toBanglaDigits(items.length)}টি)
                </span>
                <span className="block text-sm font-bold font-mono text-slate-900 tabular-nums mt-0.5">
                  {formatBanglaCurrency(subtotal)}
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                  ডিসকাউন্ট (৳)
                </label>
                <input
                  type="number"
                  min={0}
                  value={discount}
                  onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                  className="w-full h-8 px-2.5 text-right rounded-lg border border-slate-200 bg-white font-mono font-bold text-slate-800 focus:border-[#0F766E] outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                  পরিবহন (৳)
                </label>
                <input
                  type="number"
                  min={0}
                  value={transportCharge}
                  onChange={(e) =>
                    setTransportCharge(Number(e.target.value) || 0)
                  }
                  className="w-full h-8 px-2.5 text-right rounded-lg border border-slate-200 bg-white font-mono font-bold text-slate-800 focus:border-[#0F766E] outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#0F766E] mb-0.5">
                  তাৎক্ষণিক পরিশোধ (৳)
                </label>
                <input
                  type="number"
                  min={0}
                  max={totalAmount}
                  value={amountPaid}
                  onChange={(e) => setAmountPaid(Number(e.target.value) || 0)}
                  className="w-full h-8 px-2.5 text-right rounded-lg border border-[#0F766E]/50 bg-white font-mono font-bold text-[#0F766E] focus:border-[#0F766E] outline-none"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-600">সর্বমোট বিল:</span>
                <span className="font-extrabold font-mono text-[#0F766E] tabular-nums">
                  {formatBanglaCurrency(totalAmount)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-600">অবশিষ্ট বকেয়া:</span>
                <span
                  className={`font-extrabold font-mono tabular-nums ${
                    remainingAmount > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {formatBanglaCurrency(remainingAmount)}
                </span>
              </div>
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
                {editingTransaction
                  ? 'সংশোধন সংরক্ষণ করুন'
                  : 'লেনদেন সংরক্ষণ করুন'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
