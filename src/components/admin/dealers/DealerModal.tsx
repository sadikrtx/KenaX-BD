import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Check,
  Building2,
  Phone,
  Mail,
  MapPin,
  CreditCard,
  AlertTriangle,
  User,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
} from 'lucide-react';
import type {
  Dealer,
  DealerBusinessType,
  DealerCategory,
  DealerPaymentTerms,
  DealerStatus,
} from '../../../types/dealer';
import {
  formatBanglaCurrency,
  formatCreditTermsBangla,
  getDealerInitials,
  getDealerAvatarTone,
} from './dealerAnalyticsEngine';

interface DealerModalProps {
  dealer: Dealer | null; // null for new dealer, Dealer for edit
  existingDealers: Dealer[];
  catalogCategories?: string[];
  onSave: (dealerData: Omit<Dealer, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onClose: () => void;
}

function normalizeBdPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) {
    return digits.slice(2);
  }
  return digits;
}

function isValidBdPhone(raw: string): boolean {
  const norm = normalizeBdPhone(raw);
  return /^01[3-9]\d{8}$/.test(norm);
}

export const DealerModal: React.FC<DealerModalProps> = ({
  dealer,
  existingDealers,
  catalogCategories = [],
  onSave,
  onClose,
}) => {
  const [formData, setFormData] = useState<{
    shopName: string;
    name: string;
    contactPerson: string;
    primaryPhone: string;
    alternativePhone: string;
    email: string;
    businessAddress: string;
    district: string;
    area: string;
    businessType: DealerBusinessType;
    category: DealerCategory;
    catalogCategory: string;
    status: DealerStatus;
    paymentTerms: DealerPaymentTerms;
    creditLimit: string;
    openingBalance: string;
    openingBalanceType: 'payable' | 'receivable';
    tradeLicenseNumber: string;
    binOrVatNumber: string;
    bankName: string;
    branchName: string;
    accountName: string;
    accountNumber: string;
    routingNumber: string;
    bkash: string;
    nagad: string;
    rocket: string;
    notes: string;
    privateNote: string;
  }>({
    shopName: '',
    name: '',
    contactPerson: '',
    primaryPhone: '',
    alternativePhone: '',
    email: '',
    businessAddress: '',
    district: 'Dhaka',
    area: '',
    businessType: 'wholesale',
    category: 'General',
    catalogCategory: '',
    status: 'active',
    paymentTerms: 'credit_15',
    creditLimit: '',
    openingBalance: '0',
    openingBalanceType: 'payable',
    tradeLicenseNumber: '',
    binOrVatNumber: '',
    bankName: '',
    branchName: '',
    accountName: '',
    accountNumber: '',
    routingNumber: '',
    bkash: '',
    nagad: '',
    rocket: '',
    notes: '',
    privateNote: '',
  });

  const [showExtraDetails, setShowExtraDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDuplicateProceed, setConfirmDuplicateProceed] = useState(false);
  const [saveSuccessState, setSaveSuccessState] = useState(false);

  useEffect(() => {
    if (dealer) {
      setFormData({
        shopName: dealer.shopName || '',
        name: dealer.name || '',
        contactPerson: dealer.contactPerson || dealer.name || '',
        primaryPhone: dealer.primaryPhone || '',
        alternativePhone: dealer.alternativePhone || '',
        email: dealer.email || '',
        businessAddress: dealer.businessAddress || '',
        district: dealer.district || '',
        area: dealer.area || '',
        businessType: dealer.businessType || 'wholesale',
        category: dealer.category || 'General',
        catalogCategory: dealer.catalogCategory || '',
        status: dealer.status || 'active',
        paymentTerms: dealer.paymentTerms || 'credit_15',
        creditLimit:
          dealer.creditLimit !== undefined && dealer.creditLimit > 0
            ? String(dealer.creditLimit)
            : '',
        openingBalance:
          dealer.openingBalance !== undefined ? String(dealer.openingBalance) : '0',
        openingBalanceType: dealer.openingBalanceType || 'payable',
        tradeLicenseNumber: dealer.tradeLicenseNumber || '',
        binOrVatNumber: dealer.binOrVatNumber || '',
        bankName: dealer.bankAccountDetails?.bankName || '',
        branchName: dealer.bankAccountDetails?.branchName || '',
        accountName: dealer.bankAccountDetails?.accountName || '',
        accountNumber: dealer.bankAccountDetails?.accountNumber || '',
        routingNumber: dealer.bankAccountDetails?.routingNumber || '',
        bkash: dealer.mfsDetails?.bkash || '',
        nagad: dealer.mfsDetails?.nagad || '',
        rocket: dealer.mfsDetails?.rocket || '',
        notes: dealer.notes || '',
        privateNote: dealer.privateNote || '',
      });
    }
  }, [dealer]);

  // Live phone validation & duplicate dealer detection
  const cleanPhone = useMemo(
    () => normalizeBdPhone(formData.primaryPhone),
    [formData.primaryPhone]
  );

  const phoneFormatValid = useMemo(() => {
    if (!formData.primaryPhone.trim()) return true;
    return isValidBdPhone(formData.primaryPhone);
  }, [formData.primaryPhone]);

  const duplicateDealer = useMemo(() => {
    if (!cleanPhone || cleanPhone.length < 10) return null;
    return (
      existingDealers.find(
        (d) =>
          d.id !== dealer?.id &&
          (normalizeBdPhone(d.primaryPhone || '') === cleanPhone ||
            (d.alternativePhone &&
              normalizeBdPhone(d.alternativePhone) === cleanPhone))
      ) || null
    );
  }, [cleanPhone, existingDealers, dealer]);

  const previewName =
    formData.shopName.trim() || formData.name.trim() || 'নতুন ডিলার প্রতিষ্ঠান';
  const previewContact =
    formData.contactPerson.trim() || formData.name.trim() || 'যোগাযোগের ব্যক্তি';
  const initials = getDealerInitials(previewName);
  const avatarTone = getDealerAvatarTone(dealer?.id || previewName);
  const parsedCreditLimit = Number(formData.creditLimit) || 0;

  const executeSave = () => {
    const ownerName = formData.name.trim() || formData.contactPerson.trim() || formData.shopName.trim();
    const enterpriseName = formData.shopName.trim() || ownerName;

    setSaveSuccessState(true);
    setTimeout(() => {
      onSave({
        name: ownerName,
        shopName: enterpriseName,
        contactPerson: formData.contactPerson.trim() || ownerName,
        primaryPhone: formData.primaryPhone.trim(),
        alternativePhone: formData.alternativePhone.trim() || undefined,
        email: formData.email.trim() || undefined,
        businessAddress: formData.businessAddress.trim(),
        district: formData.district.trim() || undefined,
        area: formData.area.trim() || undefined,
        businessType: formData.businessType,
        category: formData.category,
        catalogCategory: formData.catalogCategory.trim() || undefined,
        status: formData.status,
        paymentTerms: formData.paymentTerms,
        creditLimit: parsedCreditLimit > 0 ? parsedCreditLimit : undefined,
        openingBalance: Number(formData.openingBalance) || 0,
        openingBalanceType: formData.openingBalanceType,
        tradeLicenseNumber: formData.tradeLicenseNumber.trim() || undefined,
        binOrVatNumber: formData.binOrVatNumber.trim() || undefined,
        bankAccountDetails: formData.bankName.trim()
          ? {
              bankName: formData.bankName.trim(),
              branchName: formData.branchName.trim() || undefined,
              accountName: formData.accountName.trim() || undefined,
              accountNumber: formData.accountNumber.trim() || undefined,
              routingNumber: formData.routingNumber.trim() || undefined,
            }
          : dealer?.bankAccountDetails,
        mfsDetails:
          formData.bkash.trim() || formData.nagad.trim() || formData.rocket.trim()
            ? {
                bkash: formData.bkash.trim() || undefined,
                nagad: formData.nagad.trim() || undefined,
                rocket: formData.rocket.trim() || undefined,
              }
            : dealer?.mfsDetails,
        notes: formData.notes.trim() || undefined,
        privateNote: formData.privateNote.trim() || undefined,
      });
    }, 320);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!formData.shopName.trim() && !formData.name.trim()) {
      setError('ডিলার প্রতিষ্ঠানের নাম অথবা যোগাযোগের ব্যক্তির নাম লিখুন।');
      return;
    }

    if (!formData.primaryPhone.trim()) {
      setError('ডিলারের মোবাইল নম্বর দেওয়া আবশ্যক।');
      return;
    }

    if (!isValidBdPhone(formData.primaryPhone)) {
      setError('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
      return;
    }

    // Section 10: Duplicate phone warning before saving — owner may proceed or cancel
    if (duplicateDealer && !confirmDuplicateProceed) {
      setConfirmDuplicateProceed(true);
      return;
    }

    executeSave();
  };

  const categoryLabel =
    formData.category === 'VIP'
      ? 'VIP'
      : formData.category === 'Priority'
      ? 'অগ্রাধিকার'
      : formData.category === 'Wholesale'
      ? 'পাইকারি গ্রুপ'
      : formData.category === 'New'
      ? 'নতুন'
      : 'সাধারণ';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Mobile bottom-sheet grab handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-1 bg-white">
          <span className="w-10 h-1 rounded-full bg-slate-200" />
        </div>

        {/* Header — Compact & clean */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </span>
            <h3 className="font-bold text-[15px] sm:text-base text-slate-900 truncate">
              {dealer
                ? `ডিলার সম্পাদনা: ${dealer.shopName || dealer.name}`
                : 'নতুন ডিলার যোগ করুন'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="বন্ধ করুন"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Container with Scrollable Body + Sticky Footer */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5">
            {/* Slim Live Preview Strip */}
            <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-full border ${avatarTone.bg} ${avatarTone.text} ${avatarTone.border} flex items-center justify-center font-bold text-xs shrink-0`}
              >
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-bold text-sm text-slate-900 truncate">
                    {previewName}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-white border border-slate-200 text-slate-600 shrink-0">
                    {categoryLabel}
                  </span>
                </div>
                <div className="text-xs text-slate-500 truncate mt-0.5">
                  {previewContact}
                  {formData.primaryPhone.trim() ? ` · ${formData.primaryPhone.trim()}` : ''}
                  {' · '}
                  <span className="text-[#0F766E] font-medium">
                    {formatCreditTermsBangla(formData.paymentTerms)}
                    {parsedCreditLimit > 0
                      ? ` (${formatBanglaCurrency(parsedCreditLimit)})`
                      : ''}
                  </span>
                </div>
              </div>
            </div>

            {/* Feedback & Warning Banners */}
            {saveSuccessState && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>যোগ হয়ে গেছে</span>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {duplicateDealer && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 space-y-2.5">
                <div className="flex items-start gap-2 text-xs font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    এই নম্বরটি &apos;{duplicateDealer.shopName || duplicateDealer.name}&apos;-এর ডিলারে আগেই আছে
                  </span>
                </div>
                {confirmDuplicateProceed && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={executeSave}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0d645d] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>তবুও সংরক্ষণ করুন</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDuplicateProceed(false)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer transition"
                    >
                      <span>নম্বর পরিবর্তন করুন</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Group 1: প্রতিষ্ঠান */}
            <section className="space-y-3">
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide border-b border-slate-100 pb-1.5">
                প্রতিষ্ঠান
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    নাম (ডিলার / প্রতিষ্ঠানের নাম) <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      placeholder="যেমন: Dhaka Tech Distribution"
                      value={formData.shopName}
                      onChange={(e) =>
                        setFormData({ ...formData, shopName: e.target.value })
                      }
                      className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm font-medium focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    ক্যাটাগরি
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        category: e.target.value as DealerCategory,
                      })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm font-medium focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none cursor-pointer"
                  >
                    <option value="General">সাধারণ</option>
                    <option value="VIP">ভিআইপি</option>
                    <option value="Priority">অগ্রাধিকার</option>
                    <option value="Wholesale">পাইকারি গ্রুপ</option>
                    <option value="New">নতুন</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    ডিলারের ধরন
                  </label>
                  <select
                    value={formData.businessType}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        businessType: e.target.value as DealerBusinessType,
                      })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm font-medium focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none cursor-pointer"
                  >
                    <option value="wholesale">পাইকারি ডিলার</option>
                    <option value="importer">আমদানিকারক</option>
                    <option value="manufacturer">উৎপাদনকারী</option>
                    <option value="exclusive_distributor">
                      এক্সক্লুসিভ ডিস্ট্রিবিউটর
                    </option>
                    <option value="retail_distribution">
                      রিটেইল ডিস্ট্রিবিউটর
                    </option>
                    <option value="corporate">কর্পোরেট ডিলার</option>
                    <option value="other">অন্যান্য</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      পণ্যের ক্যাটাগরি (ঐচ্ছিক)
                    </label>
                    {formData.catalogCategory.trim() &&
                      catalogCategories.length > 0 &&
                      !catalogCategories.some(
                        (c) => c.trim().toLowerCase() === formData.catalogCategory.trim().toLowerCase()
                      ) && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-bold">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>ক্যাটাগরি মিল নেই</span>
                        </span>
                      )}
                  </div>
                  <input
                    type="text"
                    list="dealer-catalog-category-list"
                    placeholder="স্টোরের ক্যাটাগরি বাছাই করুন বা লিখুন"
                    value={formData.catalogCategory}
                    onChange={(e) =>
                      setFormData({ ...formData, catalogCategory: e.target.value })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm font-medium focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                  />
                  {catalogCategories.length > 0 && (
                    <datalist id="dealer-catalog-category-list">
                      {catalogCategories.map((cat) => (
                        <option key={cat} value={cat} />
                      ))}
                    </datalist>
                  )}
                </div>
              </div>
            </section>

            {/* Group 2: যোগাযোগ */}
            <section className="space-y-3">
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide border-b border-slate-100 pb-1.5">
                যোগাযোগ
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    যোগাযোগের ব্যক্তি <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      placeholder="যেমন: Md. Shafiqul Islam"
                      value={formData.name}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          name: e.target.value,
                          contactPerson: e.target.value,
                        })
                      }
                      className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm font-medium focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    ফোন নম্বর <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="tel"
                      required
                      placeholder="017XXXXXXXX"
                      value={formData.primaryPhone}
                      onChange={(e) => {
                        setConfirmDuplicateProceed(false);
                        setFormData({ ...formData, primaryPhone: e.target.value });
                      }}
                      className={`w-full h-10 pl-9 pr-3 rounded-lg border bg-white text-slate-900 text-sm font-mono font-semibold outline-none ${
                        !phoneFormatValid
                          ? 'border-rose-400 focus:ring-2 focus:ring-rose-200'
                          : duplicateDealer
                          ? 'border-amber-400 focus:ring-2 focus:ring-amber-200'
                          : 'border-slate-200 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15'
                      }`}
                    />
                  </div>
                  {!phoneFormatValid && (
                    <span className="text-[11px] text-rose-600 font-semibold mt-1 block">
                      ১১ সংখ্যার সঠিক মোবাইল নম্বর লিখুন (013–019)
                    </span>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    ইমেইল
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      placeholder="dealer@company.com"
                      value={formData.email}
                      onChange={(e) =>
                        setFormData({ ...formData, email: e.target.value })
                      }
                      className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    এলাকা / মার্কেট
                  </label>
                  <input
                    type="text"
                    placeholder="যেমন: New Elephant Road"
                    value={formData.area}
                    onChange={(e) =>
                      setFormData({ ...formData, area: e.target.value })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    শহর / জেলা
                  </label>
                  <input
                    type="text"
                    placeholder="যেমন: Dhaka"
                    value={formData.district}
                    onChange={(e) =>
                      setFormData({ ...formData, district: e.target.value })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    পূর্ণ ঠিকানা
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="দোকান নং, ভবন, রোড"
                      value={formData.businessAddress}
                      onChange={(e) =>
                        setFormData({ ...formData, businessAddress: e.target.value })
                      }
                      className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Group 3: ক্রেডিট */}
            <section className="space-y-3">
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide border-b border-slate-100 pb-1.5">
                ক্রেডিট
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    ক্রেডিট ও পেমেন্ট মেয়াদ
                  </label>
                  <select
                    value={formData.paymentTerms}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        paymentTerms: e.target.value as DealerPaymentTerms,
                      })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm font-medium focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none cursor-pointer"
                  >
                    <option value="cod">নগদ</option>
                    <option value="advance">অগ্রিম পেমেন্ট</option>
                    <option value="credit_7">ক্রেডিট ৭ দিন</option>
                    <option value="credit_15">ক্রেডিট ১৫ দিন</option>
                    <option value="credit_30">ক্রেডিট ৩০ দিন</option>
                    <option value="credit_45">ক্রেডিট ৪৫ দিন</option>
                    <option value="custom">কাস্টম মেয়াদ</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    ক্রেডিট সীমা (৳)
                  </label>
                  <div className="relative">
                    <CreditCard className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="number"
                      min={0}
                      placeholder="যেমন: 500000"
                      value={formData.creditLimit}
                      onChange={(e) =>
                        setFormData({ ...formData, creditLimit: e.target.value })
                      }
                      className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-slate-900 text-sm font-mono font-semibold focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 outline-none"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Group 4: অতিরিক্ত তথ্য (ঐচ্ছিক) */}
            <section className="border border-slate-200 rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowExtraDetails((prev) => !prev)}
                className="w-full min-h-[42px] px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100/80 text-slate-700 text-xs font-bold flex items-center justify-between cursor-pointer transition"
              >
                <span>অতিরিক্ত তথ্য (ঐচ্ছিক)</span>
                {showExtraDetails ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>

              {showExtraDetails && (
                <div className="p-3.5 space-y-3.5 bg-white border-t border-slate-200">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        বিকল্প ফোন নম্বর
                      </label>
                      <input
                        type="tel"
                        placeholder="018XXXXXXXX"
                        value={formData.alternativePhone}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            alternativePhone: e.target.value,
                          })
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono focus:border-[#0F766E] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ট্রেড লাইসেন্স নম্বর
                      </label>
                      <input
                        type="text"
                        placeholder="TRAD/..."
                        value={formData.tradeLicenseNumber}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            tradeLicenseNumber: e.target.value,
                          })
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono focus:border-[#0F766E] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ডিলার স্ট্যাটাস
                      </label>
                      <select
                        value={formData.status}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            status: e.target.value as DealerStatus,
                          })
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold focus:border-[#0F766E] outline-none"
                      >
                        <option value="active">সক্রিয়</option>
                        <option value="inactive">নিষ্ক্রিয়</option>
                        <option value="archived">আর্কাইভ</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ব্যাংকের নাম
                      </label>
                      <input
                        type="text"
                        placeholder="যেমন: City Bank PLC"
                        value={formData.bankName}
                        onChange={(e) =>
                          setFormData({ ...formData, bankName: e.target.value })
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs focus:border-[#0F766E] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ব্যাংক অ্যাকাউন্ট নম্বর
                      </label>
                      <input
                        type="text"
                        placeholder="Account Number"
                        value={formData.accountNumber}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            accountNumber: e.target.value,
                          })
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono focus:border-[#0F766E] outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        বিকাশ
                      </label>
                      <input
                        type="tel"
                        placeholder="017XXXXXXXX"
                        value={formData.bkash}
                        onChange={(e) =>
                          setFormData({ ...formData, bkash: e.target.value })
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono focus:border-[#0F766E] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        নগদ
                      </label>
                      <input
                        type="tel"
                        placeholder="018XXXXXXXX"
                        value={formData.nagad}
                        onChange={(e) =>
                          setFormData({ ...formData, nagad: e.target.value })
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono focus:border-[#0F766E] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        রকেট
                      </label>
                      <input
                        type="tel"
                        placeholder="019XXXXXXXX"
                        value={formData.rocket}
                        onChange={(e) =>
                          setFormData({ ...formData, rocket: e.target.value })
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono focus:border-[#0F766E] outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      সাধারণ বিবরণ / নোট
                    </label>
                    <textarea
                      rows={2}
                      placeholder="ডিলার সম্পর্কিত সাধারণ তথ্য..."
                      value={formData.notes}
                      onChange={(e) =>
                        setFormData({ ...formData, notes: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs resize-none focus:border-[#0F766E] outline-none"
                    />
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Sticky Action Footer */}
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
              <span>{dealer ? 'পরিবর্তন সংরক্ষণ করুন' : 'ডিলার সংরক্ষণ করুন'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
