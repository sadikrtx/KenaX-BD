import React, { useState, useEffect } from 'react';
import {
  X,
  Phone,
  MapPin,
  FileText,
  Package,
  Plus,
  Edit2,
  Trash2,
  BookOpen,
  Image as ImageIcon,
  Check,
  AlertTriangle,
  ExternalLink,
  Calendar,
} from 'lucide-react';
import { Product } from '../../../types';
import {
  UnifiedSourceItem,
  SourceKhataEntry,
  SourceKhataEntryType,
} from './types';
import {
  toBanglaDigits,
  formatBanglaCurrency,
  formatBanglaCount,
  formatBanglaDateShort,
} from './analyticsEngine';
import {
  saveOriginalImageMedia,
  resolveOriginalImageMedia,
  getSynchronouslyResolvedMedia,
} from '../../../lib/firebase';
import { SupplierContactLinks } from './SupplierContactIcons';

export interface SourceDetailModalProps {
  source: UnifiedSourceItem | null;
  onClose: () => void;
  onEditSource: (source: UnifiedSourceItem) => void;
  onDeleteSource?: (source: UnifiedSourceItem) => void;
  onEditProduct?: (product: Product) => void;
  onSaveKhataEntry: (sourceId: string, entry: SourceKhataEntry) => void;
  onDeleteKhataEntry: (sourceId: string, entryId: string) => void;
}

const ResolvedMemoImage: React.FC<{
  mediaUrl: string;
  alt: string;
  className?: string;
  onClick?: () => void;
}> = ({ mediaUrl, alt, className, onClick }) => {
  const [resolvedUrl, setResolvedUrl] = useState<string>(() => {
    return getSynchronouslyResolvedMedia(mediaUrl) || mediaUrl;
  });

  useEffect(() => {
    let active = true;
    if (mediaUrl && mediaUrl.startsWith('media://')) {
      resolveOriginalImageMedia(mediaUrl).then((url) => {
        if (active && url) setResolvedUrl(url);
      });
    } else {
      setResolvedUrl(mediaUrl);
    }
    return () => {
      active = false;
    };
  }, [mediaUrl]);

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      onClick={onClick}
      className={className || 'w-12 h-12 rounded-lg object-cover border border-slate-200'}
    />
  );
};

export const SourceDetailModal: React.FC<SourceDetailModalProps> = ({
  source,
  onClose,
  onEditSource,
  onDeleteSource,
  onEditProduct,
  onSaveKhataEntry,
  onDeleteKhataEntry,
}) => {
  const [isEntryFormOpen, setIsEntryFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<SourceKhataEntry | null>(null);
  const [entryType, setEntryType] = useState<SourceKhataEntryType>('purchase');
  const [entryDate, setEntryDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [entryAmount, setEntryAmount] = useState<string>('');
  const [entryMemoNumber, setEntryMemoNumber] = useState<string>('');
  const [entryNote, setEntryNote] = useState<string>('');
  const [entryPhotoUrl, setEntryPhotoUrl] = useState<string>('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [entryFormError, setEntryFormError] = useState<string | null>(null);

  // Confirmations
  const [entryIdToDelete, setEntryIdToDelete] = useState<string | null>(null);
  const [confirmDeleteSource, setConfirmDeleteSource] = useState(false);
  const [previewMemoImageUrl, setPreviewMemoImageUrl] = useState<string | null>(null);

  useEffect(() => {
    setIsEntryFormOpen(false);
    setEditingEntry(null);
    setEntryIdToDelete(null);
    setConfirmDeleteSource(false);
    setEntryFormError(null);
  }, [source?.id]);

  if (!source) return null;

  const openAddEntryForm = (type: SourceKhataEntryType) => {
    setEditingEntry(null);
    setEntryType(type);
    setEntryDate(new Date().toISOString().slice(0, 10));
    setEntryAmount('');
    setEntryMemoNumber('');
    setEntryNote('');
    setEntryPhotoUrl('');
    setEntryFormError(null);
    setIsEntryFormOpen(true);
  };

  const openEditEntryForm = (entry: SourceKhataEntry) => {
    setEditingEntry(entry);
    setEntryType(entry.type);
    setEntryDate(entry.date || new Date().toISOString().slice(0, 10));
    setEntryAmount(String(entry.amount || ''));
    setEntryMemoNumber(entry.memoNumber || '');
    setEntryNote(entry.note || '');
    setEntryPhotoUrl(entry.memoPhotoUrl || '');
    setEntryFormError(null);
    setIsEntryFormOpen(true);
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingPhoto(true);
    setEntryFormError(null);

    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('ছবি পড়া যায়নি'));
        reader.readAsDataURL(file);
      });

      const mediaId = `memo_${source.id}_${Date.now()}`;
      const storedRef = await saveOriginalImageMedia(mediaId, base64);
      setEntryPhotoUrl(storedRef);
    } catch {
      setEntryFormError('মেমোর ছবি আপলোড করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleSaveEntrySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(entryAmount.replace(/[^0-9.]/g, ''));
    if (!numericAmount || numericAmount <= 0) {
      setEntryFormError('সঠিক টাকার পরিমাণ লিখুন।');
      return;
    }
    if (!entryDate) {
      setEntryFormError('তারিখ নির্বাচন করুন।');
      return;
    }

    const payload: SourceKhataEntry = {
      id: editingEntry ? editingEntry.id : `khata-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourceId: source.id,
      type: entryType,
      date: entryDate,
      amount: Math.round(numericAmount),
      memoNumber: entryType === 'purchase' ? entryMemoNumber.trim() || undefined : undefined,
      memoPhotoUrl: entryType === 'purchase' ? entryPhotoUrl || undefined : undefined,
      note: entryType === 'payment' ? entryNote.trim() || undefined : undefined,
      createdAt: editingEntry ? editingEntry.createdAt : new Date().toISOString(),
    };

    onSaveKhataEntry(source.id, payload);
    setIsEntryFormOpen(false);
    setEditingEntry(null);
  };

  const cleanPhoneForTel = source.phone ? source.phone.replace(/[^0-9+]/g, '') : '';

  const typeBadgeClasses =
    source.sourceType === 'wholesaler'
      ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
      : source.sourceType === 'in_house'
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : 'bg-amber-50 text-amber-900 border-amber-200';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto bg-[#FFF9EC] rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl p-4 sm:p-6 space-y-5 text-slate-900">
        {/* Top Header */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white font-bold text-base flex items-center justify-center shrink-0">
                {source.name.charAt(0).toUpperCase()}
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 break-words">
                {source.name}
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${typeBadgeClasses}`}
              >
                {source.typeLabelBn}
              </span>
            </div>

            {(source.marketName || source.address) && (
              <div className="flex items-start gap-1.5 text-sm text-slate-700">
                <MapPin className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                <span>
                  {source.marketName && source.address && !source.address.includes(source.marketName)
                    ? `${source.marketName} · ${source.address}`
                    : source.address || source.marketName}
                </span>
              </div>
            )}

            {/* Full Phone Number + Call Button (Only Place Full Number Shows) */}
            {source.phone && (
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-900 font-mono text-sm font-bold">
                  <Phone className="w-3.5 h-3.5 text-[#0F766E]" />
                  <span>{source.phone}</span>
                </div>

                {cleanPhoneForTel && (
                  <a
                    href={`tel:${cleanPhoneForTel}`}
                    className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D665F] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
                    title="কল করুন"
                  >
                    <Phone className="w-4 h-4" />
                    <span>কল করুন</span>
                  </a>
                )}
              </div>
            )}

            {/* Official Contact Links (Website, Facebook, WhatsApp, Messenger, Email) — shown ONLY for populated fields */}
            <SupplierContactLinks
              websiteUrl={source.websiteUrl}
              facebookUrl={source.facebookUrl}
              whatsapp={source.whatsapp}
              messengerUrl={source.messengerUrl}
              email={source.email}
              variant="detail"
              showEmail
              className="pt-1"
            />

            {source.memo && (
              <div className="flex items-start gap-2 text-xs sm:text-sm text-slate-700 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 mt-1">
                <FileText className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                <span>{source.memo}</span>
              </div>
            )}

            {source.lastPurchaseDate && (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <Calendar className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>শেষ কেনা: {formatBanglaDateShort(source.lastPurchaseDate)}</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onEditSource(source)}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>সম্পাদনা</span>
            </button>

            {!source.isVirtualOwnStock && onDeleteSource && (
              <button
                type="button"
                onClick={() => setConfirmDeleteSource(true)}
                className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>মুছুন</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Delete Source Confirmation */}
        {confirmDeleteSource && onDeleteSource && (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-red-900">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
              <span>আপনি কি নিশ্চিতভাবে "{source.name}" সোর্সটি মুছে ফেলতে চান?</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmDeleteSource(false)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white text-slate-700 border border-slate-300 text-xs font-semibold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => onDeleteSource(source)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                হ্যাঁ, মুছে ফেলুন
              </button>
            </div>
          </div>
        )}

        {/* SECTION 4 — খাতা (PER-SOURCE LEDGER) */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[#0F766E]" />
              <h3 className="text-base sm:text-lg font-bold text-slate-900">খাতা</h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openAddEntryForm('purchase')}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D665F] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>কেনা যোগ করুন</span>
              </button>
              <button
                type="button"
                onClick={() => openAddEntryForm('payment')}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-[#0F766E] border border-[#0F766E] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>পরিশোধ যোগ করুন</span>
              </button>
            </div>
          </div>

          {/* Three Ledger Totals: মোট কেনা, মোট পরিশোধ, বড় হাতে বর্তমান বাকি */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
              <div className="text-xs font-semibold text-slate-600">মোট কেনা</div>
              <div className="text-xl font-bold text-slate-900 mt-1">
                {formatBanglaCurrency(source.khata.totalPurchased)}
              </div>
            </div>

            <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-xl p-3.5">
              <div className="text-xs font-semibold text-emerald-800">মোট পরিশোধ</div>
              <div className="text-xl font-bold text-emerald-800 mt-1">
                {formatBanglaCurrency(source.khata.totalPaid)}
              </div>
            </div>

            <div
              className={`rounded-xl p-3.5 border ${
                source.khata.currentDue > 0
                  ? 'bg-amber-50/80 border-amber-200'
                  : 'bg-slate-50 border-slate-200/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">বর্তমান বাকি</span>
                {source.khata.currentDue > 0 && source.khata.dueStandingDays !== null && (
                  <span className="text-xs font-semibold text-amber-900">
                    {toBanglaDigits(source.khata.dueStandingDays)} দিন ধরে
                  </span>
                )}
              </div>
              <div
                className={`text-2xl sm:text-3xl font-extrabold tracking-tight mt-1 ${
                  source.khata.currentDue > 0 ? 'text-amber-900' : 'text-slate-800'
                }`}
              >
                {formatBanglaCurrency(source.khata.currentDue)}
              </div>
            </div>
          </div>

          {/* Add / Edit Khata Entry Form */}
          {isEntryFormOpen && (
            <form
              onSubmit={handleSaveEntrySubmit}
              className="bg-[#FFF9EC] border border-slate-200 rounded-xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEntryType('purchase')}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      entryType === 'purchase'
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-white text-slate-700 border border-slate-200'
                    }`}
                  >
                    কেনা (মাল ক্রয়)
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryType('payment')}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      entryType === 'payment'
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-white text-slate-700 border border-slate-200'
                    }`}
                  >
                    পরিশোধ (টাকা জমা)
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsEntryFormOpen(false);
                    setEditingEntry(null);
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  বাতিল
                </button>
              </div>

              {entryFormError && (
                <div className="text-xs font-semibold text-red-600 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{entryFormError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    তারিখ *
                  </label>
                  <input
                    type="date"
                    required
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    টাকার পরিমাণ (৳) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={entryAmount}
                    onChange={(e) => setEntryAmount(e.target.value)}
                    placeholder="যেমন: 5000"
                    className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                {entryType === 'purchase' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      মেমো নম্বর
                    </label>
                    <input
                      type="text"
                      value={entryMemoNumber}
                      onChange={(e) => setEntryMemoNumber(e.target.value)}
                      placeholder="যেমন: #4830"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ছোট নোট (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={entryNote}
                      onChange={(e) => setEntryNote(e.target.value)}
                      placeholder="যেমন: নগদ বা বিকাশ পরিশোধ"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                )}
              </div>

              {entryType === 'purchase' && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-3">
                    <label className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer">
                      <ImageIcon className="w-4 h-4 text-[#0F766E]" />
                      <span>
                        {isUploadingPhoto
                          ? 'ছবি যুক্ত হচ্ছে...'
                          : entryPhotoUrl
                            ? 'মেমোর ছবি পরিবর্তন করুন'
                            : 'কাগজের মেমোর ছবি যুক্ত করুন (ঐচ্ছিক)'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoFileChange}
                        className="hidden"
                      />
                    </label>

                    {entryPhotoUrl && (
                      <div className="flex items-center gap-2">
                        <ResolvedMemoImage
                          mediaUrl={entryPhotoUrl}
                          alt="মেমোর ছবি"
                          className="w-10 h-10 rounded-lg object-cover border border-slate-300"
                        />
                        <button
                          type="button"
                          onClick={() => setEntryPhotoUrl('')}
                          className="text-xs text-red-600 hover:underline cursor-pointer"
                        >
                          ছবি সরান
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isUploadingPhoto}
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D665F] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>{editingEntry ? 'আপডেট করুন' : 'খাতায় যোগ করুন'}</span>
                  </button>
                </div>
              )}

              {entryType === 'payment' && (
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D665F] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>{editingEntry ? 'আপডেট করুন' : 'খাতায় যোগ করুন'}</span>
                  </button>
                </div>
              )}
            </form>
          )}

          {/* Khata Entries List */}
          {source.khata.entries.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
              এই সোর্সের খাতায় এখনো কোনো কেনা বা পরিশোধের হিসাব লেখা হয়নি।
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
              {source.khata.entries.map((entry) => {
                const isPurchase = entry.type === 'purchase';
                const isConfirmingDelete = entryIdToDelete === entry.id;

                return (
                  <div
                    key={entry.id}
                    className="p-3.5 bg-white hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 ${
                          isPurchase
                            ? 'bg-amber-50 text-amber-900 border border-amber-200'
                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        {isPurchase ? 'কেনা' : 'পরিশোধ'}
                      </span>

                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                          <span>{formatBanglaCurrency(entry.amount)}</span>
                          {isPurchase && entry.memoNumber && (
                            <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                              মেমো: {entry.memoNumber}
                            </span>
                          )}
                          {!isPurchase && entry.note && (
                            <span className="text-xs font-normal text-slate-600">
                              · {entry.note}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          তারিখ: {formatBanglaDateShort(entry.date)}
                        </div>
                      </div>

                      {isPurchase && entry.memoPhotoUrl && (
                        <button
                          type="button"
                          onClick={() => setPreviewMemoImageUrl(entry.memoPhotoUrl || null)}
                          className="shrink-0 cursor-pointer"
                          title="মেমোর ছবি দেখুন"
                        >
                          <ResolvedMemoImage
                            mediaUrl={entry.memoPhotoUrl}
                            alt="মেমো"
                            className="w-10 h-10 rounded-lg object-cover border border-slate-300 hover:opacity-90"
                          />
                        </button>
                      )}
                    </div>

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-semibold text-red-700">মুছে ফেলবেন?</span>
                        <button
                          type="button"
                          onClick={() => setEntryIdToDelete(null)}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          না
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteKhataEntry(source.id, entry.id);
                            setEntryIdToDelete(null);
                          }}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          হ্যাঁ, মুছুন
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditEntryForm(entry)}
                          className="min-h-[38px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>সম্পাদনা</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEntryIdToDelete(entry.id)}
                          className="min-h-[38px] px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>মুছুন</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Linked Products & Per-Product Figures */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="w-5 h-5 text-[#0F766E]" />
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                এই সোর্সের পণ্য ({formatBanglaCount(source.productCount, 'পণ্য')})
              </h3>
            </div>
          </div>

          {source.productRows.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-500">
              এই সোর্সের সাথে এখনো কোনো পণ্য যুক্ত নেই।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-bold text-slate-600">
                    <th className="py-2.5 pr-3">পণ্যের নাম</th>
                    <th className="py-2.5 px-3 text-right">কেনা দাম</th>
                    <th className="py-2.5 px-3 text-right">বিক্রয় মূল্য</th>
                    <th className="py-2.5 px-3 text-right">একক লাভ</th>
                    <th className="py-2.5 px-3 text-right">বিক্রি</th>
                    <th className="py-2.5 px-3 text-right">মোট বিক্রয়</th>
                    <th className="py-2.5 pl-3 text-right">নিট লাভ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {source.productRows.map((row) => (
                    <tr key={row.product.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-slate-900">{row.product.name}</div>
                        <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                          <span>SKU: {row.product.sku}</span>
                          {onEditProduct && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onEditProduct(row.product);
                              }}
                              className="text-[#0F766E] hover:underline font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <span>পণ্য দেখুন</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-medium text-slate-700">
                        {formatBanglaCurrency(row.unitCost)}
                      </td>
                      <td className="py-3 px-3 text-right font-medium text-slate-900">
                        {formatBanglaCurrency(row.unitSelling)}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold text-[#0F766E]">
                        {formatBanglaCurrency(row.unitProfit)} ({toBanglaDigits(row.unitMarginPercent)}%)
                      </td>
                      <td className="py-3 px-3 text-right text-slate-700">
                        {toBanglaDigits(row.unitsSold)}টি
                      </td>
                      <td className="py-3 px-3 text-right font-semibold text-slate-900">
                        {formatBanglaCurrency(row.totalRevenue)}
                      </td>
                      <td className="py-3 pl-3 text-right font-bold text-[#0F766E]">
                        {formatBanglaCurrency(row.totalProfit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen Memo Image Preview Modal */}
      {previewMemoImageUrl && (
        <div
          className="fixed inset-0 z-60 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setPreviewMemoImageUrl(null)}
        >
          <div className="relative max-w-3xl max-h-[88vh] bg-white rounded-2xl p-2 overflow-hidden">
            <button
              type="button"
              onClick={() => setPreviewMemoImageUrl(null)}
              className="absolute top-3 right-3 w-9 h-9 rounded-full bg-slate-900/80 text-white flex items-center justify-center cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>
            <ResolvedMemoImage
              mediaUrl={previewMemoImageUrl}
              alt="কাগজের মেমোর ছবি"
              className="max-w-full max-h-[82vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};
