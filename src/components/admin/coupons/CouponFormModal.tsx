import React, { useEffect, useState } from 'react';
import { Save, Tag, X } from 'lucide-react';
import type { Coupon } from '../../../types';
import { useLanguage } from '../../../context/LanguageContext';
import {
  getCouponExpiryDate,
  getCouponMinPurchase,
  resolveCouponDiscount,
} from '../../../utils/couponUtils';
import { useHistoryModal } from '../../../utils/navigationHistory';

export interface CouponFormModalProps {
  isOpen: boolean;
  editingCoupon?: Coupon | null;
  initialCode?: string;
  onClose: () => void;
  onSave: (coupon: Coupon, isEdit: boolean) => void;
  zIndexClass?: string;
  historyModalKey?: string;
}

export const CouponFormModal: React.FC<CouponFormModalProps> = ({
  isOpen,
  editingCoupon = null,
  initialCode,
  onClose,
  onSave,
  zIndexClass = 'z-50',
  historyModalKey = 'coupons-form-modal',
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('percent');
  const [discountValue, setDiscountValue] = useState<number>(10);
  const [minSpend, setMinSpend] = useState<number>(1500);
  const [maxDiscount, setMaxDiscount] = useState<number>(500);
  const [usageLimitInput, setUsageLimitInput] = useState<string>('');
  const [expiryDate, setExpiryDate] = useState('2026-12-31');

  useHistoryModal(isOpen, onClose, historyModalKey);

  useEffect(() => {
    if (!isOpen) return;
    if (editingCoupon) {
      const resolved = resolveCouponDiscount(editingCoupon);
      setCode(editingCoupon.code);
      setDiscountType(resolved.type === 'fixed' ? 'fixed' : 'percent');
      setDiscountValue(resolved.value);
      setMinSpend(getCouponMinPurchase(editingCoupon));
      setMaxDiscount(
        typeof editingCoupon.maxDiscount === 'number' ? editingCoupon.maxDiscount : 500
      );
      setUsageLimitInput(
        typeof editingCoupon.usageLimit === 'number' && editingCoupon.usageLimit > 0
          ? String(editingCoupon.usageLimit)
          : ''
      );
      setExpiryDate(getCouponExpiryDate(editingCoupon) || '2026-12-31');
    } else {
      const cleanedInitial = initialCode ? initialCode.trim().toUpperCase() : '';
      setCode(cleanedInitial || 'KENAX' + Math.floor(10 + Math.random() * 90));
      setDiscountType('percent');
      setDiscountValue(10);
      setMinSpend(1500);
      setMaxDiscount(500);
      setUsageLimitInput('');
      setExpiryDate('2026-12-31');
    }
  }, [isOpen, editingCoupon, initialCode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) return;

    const parsedLimit = usageLimitInput.trim()
      ? Math.max(1, Math.round(Number(usageLimitInput)))
      : undefined;

    const baseFields: Omit<Coupon, 'id' | 'isActive' | 'usageCount' | 'usedCount'> = {
      code: cleanCode,
      discountType: discountType === 'percent' ? 'percentage' : 'fixed',
      discountValue,
      discountPercent: discountType === 'percent' ? discountValue : undefined,
      discountAmount: discountType === 'fixed' ? discountValue : undefined,
      minSpend,
      minPurchase: minSpend,
      maxDiscount: discountType === 'percent' ? maxDiscount : undefined,
      expiryDate,
      validUntil: expiryDate,
      usageLimit: parsedLimit && Number.isFinite(parsedLimit) ? parsedLimit : undefined,
    };

    if (editingCoupon) {
      const updatedCoupon: Coupon = {
        ...editingCoupon,
        ...baseFields,
      };
      onSave(updatedCoupon, true);
    } else {
      const newCoupon: Coupon = {
        id: 'cpn-' + Date.now(),
        ...baseFields,
        isActive: true,
        usageCount: 0,
        usedCount: 0,
      };
      onSave(newCoupon, false);
    }
  };

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} bg-slate-950/55 backdrop-blur-[1px] flex items-center justify-center p-4`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={
          editingCoupon
            ? isBn
              ? 'কুপন সম্পাদনা'
              : 'Edit Coupon'
            : isBn
              ? 'নতুন কুপন তৈরি করুন'
              : 'Create Discount Coupon'
        }
        className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full shadow-2xl overflow-hidden border border-[#E5DEC9] dark:border-slate-800 max-h-[92dvh] overflow-y-auto"
      >
        <div className="bg-[#0F766E] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 shrink-0" />
            <h3 className="font-bold text-sm sm:text-base">
              {editingCoupon
                ? isBn
                  ? 'কুপন সম্পাদনা'
                  : 'Edit Coupon'
                : isBn
                  ? 'নতুন কুপন তৈরি করুন'
                  : 'Create Discount Coupon'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/15 cursor-pointer"
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isBn ? 'কুপন কোড *' : 'Coupon Code *'}
            </label>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="KENAX10, EID500"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-mono font-bold text-slate-900 dark:text-white uppercase focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isBn ? 'ডিসকাউন্টের ধরন' : 'Discount Type'}
              </label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as 'percent' | 'fixed')}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
              >
                <option value="percent">{isBn ? 'শতাংশ (%)' : 'Percentage (%)'}</option>
                <option value="fixed">{isBn ? 'নির্দিষ্ট টাকা (৳)' : 'Fixed Amount (৳)'}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {discountType === 'percent'
                  ? isBn
                    ? 'শতাংশ (%)'
                    : 'Discount Percent (%)'
                  : isBn
                    ? 'ছাড়ের পরিমাণ (৳)'
                    : 'Discount Value (৳)'}
              </label>
              <input
                type="number"
                required
                min="1"
                max={discountType === 'percent' ? 100 : undefined}
                value={discountValue}
                onChange={(e) => setDiscountValue(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isBn ? 'ন্যূনতম অর্ডার (৳)' : 'Minimum Order (৳)'}
              </label>
              <input
                type="number"
                required
                min="0"
                value={minSpend}
                onChange={(e) => setMinSpend(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            {discountType === 'percent' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isBn ? 'সর্বোচ্চ ছাড় (৳)' : 'Max Discount Cap (৳)'}
                </label>
                <input
                  type="number"
                  min="0"
                  value={maxDiscount}
                  onChange={(e) => setMaxDiscount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isBn ? 'ব্যবহার সীমা (ঐচ্ছিক)' : 'Usage Limit (optional)'}
                </label>
                <input
                  type="number"
                  min="1"
                  value={usageLimitInput}
                  onChange={(e) => setUsageLimitInput(e.target.value)}
                  placeholder={isBn ? 'যেমন: ৫০০' : 'e.g. 500'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isBn ? 'মেয়াদ শেষের তারিখ' : 'Expiration Date'}
              </label>
              <input
                type="date"
                required
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            {discountType === 'percent' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isBn ? 'ব্যবহার সীমা (ঐচ্ছিক)' : 'Usage Limit (optional)'}
                </label>
                <input
                  type="number"
                  min="1"
                  value={usageLimitInput}
                  onChange={(e) => setUsageLimitInput(e.target.value)}
                  placeholder={isBn ? 'যেমন: ১০০০' : 'e.g. 1000'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold shadow-xs cursor-pointer flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {editingCoupon
                  ? isBn
                    ? 'পরিবর্তন সংরক্ষণ'
                    : 'Save Changes'
                  : isBn
                    ? 'কুপন তৈরি করুন'
                    : 'Create Coupon'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
