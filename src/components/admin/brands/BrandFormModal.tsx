import React, { useEffect, useRef, useState } from 'react';
import { Upload, X, Trash2, Check, AlertCircle, Image as ImageIcon } from 'lucide-react';
import type { BrandRecord } from '../../../types/index.ts';
import { compressImage } from '../../../lib/firebase.ts';
import { buildBrandId, getBrandAvatarStyle, normalizeBrandKey } from '../../../utils/brandSystem.ts';
import { useLanguage } from '../../../context/LanguageContext.tsx';

export interface BrandFormModalProps {
  isOpen: boolean;
  editingBrand?: BrandRecord | null;
  editingProductCount?: number;
  existingBrands: BrandRecord[];
  onClose: () => void;
  onSave: (brand: BrandRecord, previousName?: string) => Promise<void> | void;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBnDigits(val: number | string): string {
  return String(val).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export const BrandFormModal: React.FC<BrandFormModalProps> = ({
  isOpen,
  editingBrand = null,
  editingProductCount = 0,
  existingBrands,
  onClose,
  onSave,
}) => {
  const { language } = useLanguage();
  const isBn = language !== 'en';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [logoBroken, setLogoBroken] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editingBrand) {
      setName(editingBrand.name || '');
      setLogoUrl(editingBrand.logoUrl || '');
      setIsActive(editingBrand.isActive !== false);
    } else {
      setName('');
      setLogoUrl('');
      setIsActive(true);
    }
    setErrorMsg(null);
    setLogoBroken(false);
  }, [isOpen, editingBrand]);

  if (!isOpen) return null;

  const trimmedName = name.trim();
  const normalizedTarget = normalizeBrandKey(trimmedName);

  const isDuplicate = Boolean(
    normalizedTarget &&
      existingBrands.some((b) => {
        if (editingBrand && b.id === editingBrand.id) return false;
        return normalizeBrandKey(b.name) === normalizedTarget;
      })
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg(isBn ? 'অনুগ্রহ করে একটি ছবির ফাইল নির্বাচন করুন।' : 'Please select an image file.');
      return;
    }
    setIsUploading(true);
    setErrorMsg(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('File read failed'));
        reader.readAsDataURL(file);
      });
      const compressed = await compressImage(dataUrl, 360, 360, 0.85);
      setLogoUrl(compressed);
      setLogoBroken(false);
    } catch {
      setErrorMsg(isBn ? 'লোগো প্রসেস করা যায়নি — আবার চেষ্টা করুন।' : 'Could not process logo image.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedName) {
      setErrorMsg(isBn ? 'ব্র্যান্ডের নাম লিখুন।' : 'Please enter a brand name.');
      return;
    }
    if (isDuplicate) {
      setErrorMsg(isBn ? 'এই নামের ব্র্যান্ড আগেই আছে' : 'A brand with this name already exists');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const nowIso = new Date().toISOString();
      const brandPayload: BrandRecord = {
        id: editingBrand?.id || buildBrandId(trimmedName),
        name: trimmedName,
        ...(logoUrl.trim() ? { logoUrl: logoUrl.trim() } : {}),
        isActive,
        createdAt: editingBrand?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      await onSave(brandPayload, editingBrand?.name);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || (isBn ? 'সংরক্ষণ করা যায়নি।' : 'Failed to save brand.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const previewName = trimmedName || (isBn ? 'ব্র্যান্ডের নাম' : 'Brand Name');
  const avatar = getBrandAvatarStyle(previewName);
  const previewProductCount = editingBrand ? Math.max(0, Math.round(editingProductCount || 0)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="brand-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#EAE0C8] bg-white shadow-xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 id="brand-modal-title" className="text-base font-bold text-slate-900">
            {editingBrand
              ? isBn
                ? 'ব্র্যান্ড সম্পাদনা'
                : 'Edit Brand'
              : isBn
                ? 'নতুন ব্র্যান্ড যোগ করুন'
                : 'Add New Brand'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Live Card Preview */}
          <div className="rounded-xl border border-[#EAE0C8] bg-[#FFF9EC] p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 mb-2">
              {isBn ? 'কার্ড প্রিভিউ' : 'Card Preview'}
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-sm">
              <div className="flex items-center gap-3 min-w-0">
                {logoUrl.trim() && !logoBroken ? (
                  <img
                    src={logoUrl.trim()}
                    alt={previewName}
                    referrerPolicy="no-referrer"
                    onError={() => setLogoBroken(true)}
                    className="h-11 w-11 rounded-xl border border-slate-200 bg-white object-contain p-1 shrink-0"
                  />
                ) : (
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-base font-bold ${avatar.bg} ${avatar.text}`}
                  >
                    {avatar.initial}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="font-bold text-sm text-slate-900 truncate">{previewName}</div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    {isBn
                      ? `${toBnDigits(previewProductCount.toLocaleString('en-US'))}টি পণ্যে ব্যবহৃত`
                      : `Used in ${previewProductCount.toLocaleString('en-US')} products`}
                  </div>
                </div>
              </div>
              <span
                className={`text-xs font-semibold shrink-0 ${
                  isActive ? 'text-[#0F766E]' : 'text-amber-700'
                }`}
              >
                {isActive ? (isBn ? 'চালু' : 'Active') : isBn ? 'বন্ধ' : 'Inactive'}
              </span>
            </div>
          </div>

          {/* Name Input */}
          <div className="space-y-1.5">
            <label htmlFor="brand-name-input" className="block text-sm font-semibold text-slate-800">
              {isBn ? 'ব্র্যান্ডের নাম' : 'Brand Name'} <span className="text-red-600">*</span>
            </label>
            <input
              id="brand-name-input"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrorMsg(null);
              }}
              maxLength={120}
              placeholder={isBn ? 'বাংলা বা ইংরেজিতে ব্র্যান্ডের নাম লিখুন' : 'Enter brand name'}
              className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
            />
            {isDuplicate && (
              <p className="flex items-center gap-1.5 text-xs font-semibold text-red-600">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{isBn ? 'এই নামের ব্র্যান্ড আগেই আছে' : 'A brand with this name already exists'}</span>
              </p>
            )}
          </div>

          {/* Logo Upload + Optional URL */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-slate-800">
              {isBn ? 'লোগো (ঐচ্ছিক)' : 'Logo (Optional)'}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50/70 px-4 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-teal-100/70 transition-colors cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>
                  {isUploading
                    ? isBn
                      ? 'আপলোড হচ্ছে…'
                      : 'Uploading…'
                    : isBn
                      ? 'লোগো আপলোড'
                      : 'Upload Logo'}
                </span>
              </button>

              {logoUrl.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setLogoUrl('');
                    setLogoBroken(false);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{isBn ? 'লোগো সরান' : 'Remove'}</span>
                </button>
              )}
            </div>

            <div className="relative">
              <ImageIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={logoUrl.startsWith('data:') ? '' : logoUrl}
                onChange={(e) => {
                  setLogoUrl(e.target.value);
                  setLogoBroken(false);
                }}
                placeholder={
                  logoUrl.startsWith('data:')
                    ? isBn
                      ? 'লোগো ছবি যুক্ত হয়েছে (নতুন লিংক দিতে এখানে লিখুন)'
                      : 'Image uploaded (paste URL to replace)'
                    : isBn
                      ? 'অথবা লোগোর ছবির লিংক পেস্ট করুন'
                      : 'Or paste logo image URL'
                }
                className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50/60 pl-9 pr-3.5 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0F766E] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {errorMsg && !isDuplicate && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[42px] items-center justify-center rounded-full border border-slate-200 bg-white px-5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isUploading || !trimmedName || isDuplicate}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full bg-[#0F766E] px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#0D655E] disabled:cursor-not-allowed disabled:bg-slate-300 transition-colors cursor-pointer"
            >
              <Check className="h-4 w-4" />
              <span>
                {isSubmitting
                  ? isBn
                    ? 'সেভ হচ্ছে…'
                    : 'Saving…'
                  : editingBrand
                    ? isBn
                      ? 'পরিবর্তন সেভ করুন'
                      : 'Save Changes'
                    : isBn
                      ? 'ব্র্যান্ড সেভ করুন'
                      : 'Save Brand'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
