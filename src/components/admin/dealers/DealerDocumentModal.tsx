import React, { useState, useRef } from 'react';
import {
  X,
  UploadCloud,
  Check,
  AlertTriangle,
} from 'lucide-react';
import type {
  Dealer,
  DealerDocument,
  DealerDocumentType,
  DealerTransaction,
} from '../../../types/dealer';
import { formatBanglaCurrency, toBanglaDigits } from './dealerAnalyticsEngine';

interface DealerDocumentModalProps {
  dealers: Dealer[];
  transactions: DealerTransaction[];
  selectedDealerId?: string;
  selectedTransactionId?: string;
  onSave: (doc: Omit<DealerDocument, 'id' | 'uploadedAt'>) => void;
  onClose: () => void;
}

export const DealerDocumentModal: React.FC<DealerDocumentModalProps> = ({
  dealers,
  transactions,
  selectedDealerId,
  selectedTransactionId,
  onSave,
  onClose,
}) => {
  const [dealerId, setDealerId] = useState<string>(
    selectedDealerId || dealers[0]?.id || ''
  );
  const [transactionId, setTransactionId] = useState<string>(
    selectedTransactionId || ''
  );
  const [documentType, setDocumentType] =
    useState<DealerDocumentType>('dealer_invoice');
  const [title, setTitle] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [invoiceNumber, setInvoiceNumber] = useState<string>('');
  const [invoiceDate, setInvoiceDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [invoiceTotal, setInvoiceTotal] = useState<number>(0);

  const [fileUrl, setFileUrl] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [fileSize, setFileSize] = useState<number>(0);
  const [fileType, setFileType] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      setError('ফাইলের আকার সর্বোচ্চ ১৫ মেগাবাইট হতে পারবে।');
      return;
    }

    setFileName(file.name);
    setFileSize(file.size);
    setFileType(file.type || 'application/octet-stream');
    if (!title) {
      setTitle(file.name.replace(/\.[^/.]+$/, ''));
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFileUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!dealerId) {
      setError('অনুগ্রহ করে একজন ডিলার নির্বাচন করুন।');
      return;
    }
    if (!fileUrl) {
      setError('অনুগ্রহ করে একটি ইনভয়েস বা ফাইল নির্বাচন করুন।');
      return;
    }

    const selectedDealer = dealers.find((d) => d.id === dealerId);

    onSave({
      dealerId,
      dealerName: selectedDealer?.name,
      dealerShopName: selectedDealer?.shopName,
      transactionId: transactionId || undefined,
      invoiceNumber: invoiceNumber.trim() || undefined,
      invoiceDate: invoiceDate || undefined,
      invoiceTotal: invoiceTotal > 0 ? Number(invoiceTotal) : undefined,
      documentType,
      title: title.trim() || fileName,
      description: description.trim() || undefined,
      fileUrl,
      fileName,
      fileSize,
      fileType,
      uploadedBy: 'Admin',
      verificationStatus: 'unverified',
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-t-3xl sm:rounded-2xl max-w-xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header — Clean, no subtitle */}
        <div className="px-5 py-4 border-b border-slate-200 bg-[#FFF9EC] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center shrink-0">
              <UploadCloud className="w-5 h-5" />
            </span>
            <h3 className="font-bold text-base sm:text-lg text-slate-900">
              ইনভয়েস বা ফাইল যুক্ত করুন
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-5 space-y-4 text-xs"
        >
          {/* File Picker */}
          <div>
            <label className="block font-bold text-slate-800 mb-1">
              ফাইল নির্বাচন করুন (PDF, ছবি বা স্ক্যান){' '}
              <span className="text-rose-600">*</span>
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            <div
              onClick={() => fileInputRef.current?.click()}
              className={`p-5 rounded-xl border-2 border-dashed transition text-center cursor-pointer ${
                fileName
                  ? 'border-[#0F766E] bg-[#0F766E]/5'
                  : 'border-slate-300 hover:border-[#0F766E] bg-[#FFF9EC]/60'
              }`}
            >
              <UploadCloud
                className={`w-7 h-7 mx-auto mb-1.5 ${
                  fileName ? 'text-[#0F766E]' : 'text-slate-400'
                }`}
              />
              {fileName ? (
                <div>
                  <div className="font-bold text-xs text-[#0F766E]">
                    {fileName}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {toBanglaDigits((fileSize / 1024).toFixed(1))} KB · পরিবর্তন করতে ক্লিক করুন
                  </div>
                </div>
              ) : (
                <div>
                  <div className="font-bold text-xs text-slate-800">
                    ফাইল নির্বাচন করতে এখানে ট্যাপ করুন
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    PDF, JPG, PNG বা WebP (সর্বোচ্চ ১৫ মেগাবাইট)
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Dealer & Type */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                ডিলার <span className="text-rose-600">*</span>
              </label>
              <select
                required
                value={dealerId}
                onChange={(e) => setDealerId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-900"
              >
                {dealers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.shopName || d.name} ({d.id})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-800 mb-1">
                ফাইলের ধরন
              </label>
              <select
                value={documentType}
                onChange={(e) =>
                  setDocumentType(e.target.value as DealerDocumentType)
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-900"
              >
                <option value="dealer_invoice">ডিলার ইনভয়েস</option>
                <option value="purchase_bill">ক্রয় বিল</option>
                <option value="payment_receipt">পেমেন্ট রসিদ</option>
                <option value="payment_proof">ব্যাংক / বিকাশ স্লিপ</option>
                <option value="delivery_challan">ডেলিভারি চালান</option>
                <option value="return_note">ফেরত / ক্রেডিট নোট</option>
                <option value="agreement">চুক্তিপত্র</option>
                <option value="other">অন্যান্য</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-800 mb-1">
              ফাইলের শিরোনাম
            </label>
            <input
              type="text"
              placeholder="যেমন: চালান নং ৯৯২৮ ইনভয়েস কপি"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#FFF9EC] border border-slate-200">
            <div>
              <label className="block font-bold text-slate-700 text-[11px] mb-1">
                ইনভয়েস / বিল নং
              </label>
              <input
                type="text"
                placeholder="INV-2026-99"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-mono font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 text-[11px] mb-1">
                বিলের পরিমাণ (৳)
              </label>
              <input
                type="number"
                min={0}
                placeholder="যেমন: 75000"
                value={invoiceTotal || ''}
                onChange={(e) => setInvoiceTotal(Number(e.target.value) || 0)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-[#0F766E]"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 text-[11px] mb-1">
                তারিখ
              </label>
              <input
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-bold"
              />
            </div>
          </div>

          {transactions.filter((t) => t.dealerId === dealerId).length > 0 && (
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                লেনদেনের সাথে যুক্ত করুন (ঐচ্ছিক)
              </label>
              <select
                value={transactionId}
                onChange={(e) => setTransactionId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold"
              >
                <option value="">— কোনো লেনদেন যুক্ত নয় —</option>
                {transactions
                  .filter((t) => t.dealerId === dealerId)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id} · {formatBanglaCurrency(t.totalAmount)} ·{' '}
                      {t.items[0]?.productName || 'ক্রয়'}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-800 mb-1">
              সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)
            </label>
            <textarea
              rows={2}
              placeholder="ফাইল সম্পর্কে সংক্ষিপ্ত নোট..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white resize-none"
            />
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2.5 rounded-full bg-[#FFF9EC] border border-[#0F766E]/30 text-[#0F766E] hover:bg-[#0F766E]/10 text-xs sm:text-sm font-bold transition cursor-pointer"
            >
              বাতিল করুন
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#0F766E] hover:bg-[#0d645d] text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-sm transition cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>ফাইল সংরক্ষণ করুন</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
