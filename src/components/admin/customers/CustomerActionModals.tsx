import React, { useEffect, useState } from 'react';
import {
  Check,
  Download,
  Edit,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { CustomerManualTag, CustomerRecord } from '../../../types';
import { cleanBDPhoneNumber, validateBangladeshMobile } from '../../../utils/phoneUtils';
import {
  CUSTOMER_CSV_COLUMNS_BN,
  CUSTOMER_MANUAL_TAGS,
  SUBSCRIBER_CSV_COLUMNS_BN,
  formatCustNum,
  formatCustTaka,
  getDhakaDayKey,
  maskCustomerPhone,
  type CsvExportScope,
} from './customersUtils';

interface EditCustomerModalProps {
  customer: CustomerRecord | null;
  isBn: boolean;
  onClose: () => void;
  onSave: (customerId: string, updatedData: Partial<CustomerRecord>) => void;
}

export const EditCustomerModal: React.FC<EditCustomerModalProps> = ({
  customer,
  isBn,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [manualTag, setManualTag] = useState<CustomerManualTag | ''>('');
  const [isBlocked, setIsBlocked] = useState(false);
  const [blockReason, setBlockReason] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!customer) return;
    setName(customer.name || '');
    setMobile(customer.mobile || customer.phone || '');
    setEmail(customer.email || '');
    const firstAddr =
      (customer.savedAddresses && (customer.savedAddresses[0]?.fullAddress || customer.savedAddresses[0]?.address)) ||
      (customer.addresses && customer.addresses[0]?.fullAddress) ||
      '';
    setAddress(firstAddr);
    setManualTag(
      customer.manualTag === 'vip' || customer.manualTag === 'regular' || customer.manualTag === 'caution'
        ? customer.manualTag
        : ''
    );
    setIsBlocked(Boolean(customer.isBlocked));
    setBlockReason(customer.blockReason || '');
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [customer]);

  if (!customer) return null;

  const handleSave = () => {
    if (!name.trim()) {
      setErrorMsg(isBn ? 'গ্রাহকের নাম দিন।' : 'Please enter customer name.');
      return;
    }
    const cleanMobile = cleanBDPhoneNumber(mobile);
    const phoneVal = validateBangladeshMobile(cleanMobile, { lang: isBn ? 'bn' : 'en' });
    if (!phoneVal.isValid) {
      setErrorMsg(
        phoneVal.error ||
          (isBn
            ? 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।'
            : 'Please enter a valid 11-digit mobile number.')
      );
      return;
    }

    const updatedData: Partial<CustomerRecord> = {
      name: name.trim(),
      mobile: cleanMobile,
      email: email.trim(),
      manualTag: manualTag || '',
      isBlocked,
      blockReason: isBlocked
        ? blockReason.trim() || (isBn ? 'অ্যাডমিন কর্তৃক সীমাবদ্ধ' : 'Manual restriction by admin')
        : '',
    };

    if (address.trim()) {
      const existingAddrs = customer.savedAddresses || [];
      const updatedAddrs =
        existingAddrs.length > 0
          ? existingAddrs.map((a, idx) => (idx === 0 ? { ...a, address: address.trim(), fullAddress: address.trim() } : a))
          : [{ id: 'addr-1', address: address.trim(), fullAddress: address.trim(), isDefault: true }];
      updatedData.savedAddresses = updatedAddrs;
    }

    onSave(customer.id, updatedData);
    setErrorMsg(null);
    setSuccessMsg(isBn ? 'গ্রাহকের তথ্য আপডেট হয়েছে।' : 'Customer profile updated.');
    setTimeout(() => {
      onClose();
    }, 900);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden my-6">
        <div className="bg-[#0F766E] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Edit className="w-4 h-4 text-white" />
            </div>
            <h3 className="text-base font-bold text-white truncate">
              {isBn ? 'গ্রাহকের প্রোফাইল সম্পাদনা' : 'Edit Customer Profile'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-[#B91C1C] text-xs font-semibold">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {isBn ? 'গ্রাহকের নাম' : 'Customer Name'} <span className="text-[#B91C1C]">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn ? 'মোবাইল নম্বর' : 'Mobile Number'} <span className="text-[#B91C1C]">*</span>
              </label>
              <div className="relative">
                <Phone className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={11}
                  value={mobile}
                  onChange={(e) => setMobile(cleanBDPhoneNumber(e.target.value))}
                  placeholder="01XXXXXXXXX"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn ? 'ইমেইল' : 'Email'}
              </label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {isBn ? 'ঠিকানা' : 'Address'}
            </label>
            <div className="relative">
              <MapPin className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" />
              <textarea
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>
          </div>

          {/* H6: Manual Tag Selector */}
          <div className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Tag className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>{isBn ? 'গ্রাহক ট্যাগ' : 'Customer Tag'}</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setManualTag('')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  manualTag === ''
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {isBn ? 'ট্যাগ নেই' : 'None'}
              </button>
              {CUSTOMER_MANUAL_TAGS.map((tag) => {
                const isSelected = manualTag === tag.value;
                return (
                  <button
                    key={tag.value}
                    type="button"
                    onClick={() => setManualTag(tag.value)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      isSelected ? tag.chipClass : `${tag.badgeClass} hover:opacity-85`
                    }`}
                  >
                    {isBn ? tag.bn : tag.en}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <label className="block text-xs font-bold text-slate-800">
              {isBn ? 'অ্যাকাউন্টের অবস্থা' : 'Account Status'}
            </label>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="edit_customer_status"
                  checked={!isBlocked}
                  onChange={() => setIsBlocked(false)}
                  className="accent-[#0F766E]"
                />
                <span className="flex items-center gap-1 text-[#15803D]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {isBn ? 'সক্রিয়' : 'Active'}
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="edit_customer_status"
                  checked={isBlocked}
                  onChange={() => setIsBlocked(true)}
                  className="accent-[#B91C1C]"
                />
                <span className="flex items-center gap-1 text-[#B91C1C]">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {isBn ? 'ব্লক করা' : 'Blocked'}
                </span>
              </label>
            </div>

            {isBlocked && (
              <input
                type="text"
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                placeholder={isBn ? 'ব্লক করার কারণ লিখুন...' : 'Reason for blocking...'}
                className="w-full px-3 py-2 rounded-xl border border-red-200 bg-white text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#B91C1C]"
              />
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
            >
              {isBn ? 'সংরক্ষণ করুন' : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Fix 1 Safe Reset Password Modal (NEVER shows/copies/toggles passwords)
// ---------------------------------------------------------------------------
interface SafeResetPasswordModalProps {
  customer: CustomerRecord | null;
  isBn: boolean;
  onClose: () => void;
  onConfirmReset: (customerId: string, newPassword: string) => void;
}

export const SafeResetPasswordModal: React.FC<SafeResetPasswordModalProps> = ({
  customer,
  isBn,
  onClose,
  onConfirmReset,
}) => {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setNewPassword('');
    setConfirmPassword('');
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [customer]);

  if (!customer) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPassword.trim();
    if (trimmed.length < 8) {
      setErrorMsg(
        isBn
          ? 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।'
          : 'Password must be at least 8 characters.'
      );
      return;
    }
    if (trimmed !== confirmPassword.trim()) {
      setErrorMsg(
        isBn ? 'দুটি পাসওয়ার্ড মেলেনি।' : 'Passwords do not match.'
      );
      return;
    }

    onConfirmReset(customer.id, trimmed);
    setErrorMsg(null);
    setSuccessMsg(
      isBn
        ? `${customer.name}-এর পাসওয়ার্ড রিসেট সম্পন্ন হয়েছে।`
        : `Password updated for ${customer.name}.`
    );
    setNewPassword('');
    setConfirmPassword('');
    setTimeout(() => {
      onClose();
    }, 1100);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-[#0F766E] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4 text-white" />
            </div>
            <h3 className="text-base font-bold text-white truncate">
              {isBn ? 'পাসওয়ার্ড রিসেট' : 'Reset Password'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[#15803D] text-xs font-semibold flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-[#B91C1C] text-xs font-semibold">
              {errorMsg}
            </div>
          )}

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
            <p className="font-bold text-slate-900">{customer.name}</p>
            <p className="font-mono text-slate-600">
              {maskCustomerPhone(customer.mobile || customer.phone)}
            </p>
            <p className="text-[11px] text-slate-500 pt-1">
              {isBn
                ? 'এই অ্যাকশনটি গ্রাহকের লগইন রেকর্ডে সরাসরি নতুন পাসওয়ার্ড সেট করে। নিরাপত্তার জন্য কোনো পাসওয়ার্ড এখানে দেখানো হয় না।'
                : 'This action updates the customer login credential on their account record. Passwords are never displayed here.'}
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {isBn ? 'নতুন পাসওয়ার্ড' : 'New Password'}
            </label>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder={isBn ? 'কমপক্ষে ৮ অক্ষর' : 'Minimum 8 characters'}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {isBn ? 'পাসওয়ার্ড নিশ্চিত করুন' : 'Confirm New Password'}
            </label>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder={isBn ? 'পুনরায় লিখুন' : 'Re-enter password'}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={!newPassword.trim() || !confirmPassword.trim()}
              className="px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {isBn ? 'পাসওয়ার্ড আপডেট করুন' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Block & Delete Confirmations
// ---------------------------------------------------------------------------
interface BlockCustomerModalProps {
  customer: CustomerRecord | null;
  isBn: boolean;
  onClose: () => void;
  onConfirm: (customerId: string, reason: string) => void;
}

export const BlockCustomerModal: React.FC<BlockCustomerModalProps> = ({
  customer,
  isBn,
  onClose,
  onConfirm,
}) => {
  const [reason, setReason] = useState(
    isBn
      ? 'একাধিকবার ভুয়া অর্ডার বা ডেলিভারি বাতিলের কারণে সীমাবদ্ধ'
      : 'Repeated fake order placement or COD cancellation'
  );

  useEffect(() => {
    setReason(
      isBn
        ? 'একাধিকবার ভুয়া অর্ডার বা ডেলিভারি বাতিলের কারণে সীমাবদ্ধ'
        : 'Repeated fake order placement or COD cancellation'
    );
  }, [customer, isBn]);

  if (!customer) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-50 text-[#B91C1C] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <h3 className="text-base font-bold text-slate-900">
            {isBn ? 'গ্রাহককে ব্লক করবেন?' : 'Block Customer?'}
          </h3>
        </div>

        <p className="text-xs text-slate-600">
          <strong className="text-slate-900">{customer.name}</strong> (
          <span className="font-mono">{maskCustomerPhone(customer.mobile || customer.phone)}</span>)
        </p>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            {isBn ? 'ব্লকের কারণ' : 'Reason'}
          </label>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#B91C1C]"
          />
        </div>

        <div className="flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            {isBn ? 'বাতিল' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm(customer.id, reason);
              onClose();
            }}
            className="px-4 py-2 rounded-xl bg-[#B91C1C] hover:bg-red-800 text-white text-xs font-bold cursor-pointer"
          >
            {isBn ? 'নিশ্চিত ব্লক' : 'Confirm Block'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface DeleteCustomerModalProps {
  customer: CustomerRecord | null;
  ordersCount: number;
  totalSpent: number;
  isBn: boolean;
  onClose: () => void;
  onConfirm: (customerId: string) => void;
}

export const DeleteCustomerModal: React.FC<DeleteCustomerModalProps> = ({
  customer,
  ordersCount,
  totalSpent,
  isBn,
  onClose,
  onConfirm,
}) => {
  if (!customer) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-[#B91C1C] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Trash2 className="w-4 h-4 text-white" />
            </div>
            <h3 className="text-base font-bold text-white truncate">
              {isBn ? 'গ্রাহকের অ্যাকাউন্ট মুছবেন?' : 'Delete Customer Account?'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-[#B45309] space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {isBn
                  ? 'অর্ডারের ইতিহাস সম্পূর্ণ সুরক্ষিত থাকবে'
                  : 'Order History Remains Safe'}
              </span>
            </div>
            <p className="leading-relaxed">
              {isBn
                ? `এই গ্রাহকের লগইন প্রোফাইল মুছে ফেলা হলেও পূর্ববর্তী ${formatCustNum(ordersCount, true)}টি অর্ডার ও লেনদেন (${formatCustTaka(totalSpent, true)}) অর্ডার তালিকায় সংরক্ষিত থাকবে।`
                : `Deleting this customer login profile keeps all ${ordersCount} orders (${formatCustTaka(totalSpent, false)}) intact in Admin Orders.`}
            </p>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
            <p className="font-bold text-slate-900">{customer.name}</p>
            <p className="font-mono text-slate-600">
              {maskCustomerPhone(customer.mobile || customer.phone)}
            </p>
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => {
                onConfirm(customer.id);
                onClose();
              }}
              className="px-5 py-2 rounded-xl bg-[#B91C1C] hover:bg-red-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isBn ? 'নিশ্চিত মুছুন' : 'Confirm Delete'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// S6: Smarter CSV Export Choice Modal
// ---------------------------------------------------------------------------
interface CsvExportModalProps {
  isOpen: boolean;
  isBn: boolean;
  defaultScope: CsvExportScope;
  counts: {
    filtered: number;
    all: number;
    registered: number;
    subscribers: number;
  };
  onClose: () => void;
  onExport: (scope: CsvExportScope) => void;
}

export const CsvExportModal: React.FC<CsvExportModalProps> = ({
  isOpen,
  isBn,
  defaultScope,
  counts,
  onClose,
  onExport,
}) => {
  const [selectedScope, setSelectedScope] = useState<CsvExportScope>(defaultScope);

  useEffect(() => {
    if (isOpen) {
      setSelectedScope(defaultScope);
    }
  }, [isOpen, defaultScope]);

  if (!isOpen) return null;

  const options: Array<{
    id: CsvExportScope;
    bn: string;
    en: string;
    count: number;
  }> = [
    { id: 'filtered', bn: 'বর্তমান তালিকা', en: 'Current Filtered List', count: counts.filtered },
    { id: 'all', bn: 'সব কাস্টমার', en: 'All Customers', count: counts.all },
    { id: 'registered', bn: 'শুধু রেজিস্টার্ড', en: 'Registered Only', count: counts.registered },
    { id: 'subscribers', bn: 'শুধু সাবস্ক্রাইবার', en: 'Subscribers Only', count: counts.subscribers },
  ];

  const selectedOpt = options.find((o) => o.id === selectedScope) || options[0];
  const dateStr = getDhakaDayKey(Date.now());
  const filePreview = `customers-${selectedScope}-${dateStr}.csv`;
  const columnsList =
    selectedScope === 'subscribers'
      ? SUBSCRIBER_CSV_COLUMNS_BN
      : CUSTOMER_CSV_COLUMNS_BN;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-[#0F766E] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Download className="w-4 h-4 text-white" />
            </div>
            <h3 className="text-base font-bold text-white truncate">
              {isBn ? 'CSV এক্সপোর্ট' : 'CSV Export'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 gap-2">
            {options.map((opt) => {
              const active = selectedScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedScope(opt.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? 'bg-teal-50 border-[#0F766E] text-[#0F766E]'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>{isBn ? opt.bn : opt.en}</span>
                  <span
                    className={`px-2 py-0.5 rounded-md tabular-nums text-[11px] ${
                      active
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {formatCustNum(opt.count, isBn)} {isBn ? 'টি' : 'rows'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="p-3 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] text-[11px] text-slate-700 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-800">
                {isBn ? 'মোট সারি:' : 'Rows:'}{' '}
                <span className="text-[#0F766E] tabular-nums">
                  {formatCustNum(selectedOpt.count, isBn)}
                </span>
              </span>
              <span className="font-mono text-[10px] text-slate-500 truncate max-w-[200px]">
                {filePreview}
              </span>
            </div>
            <div>
              <span className="font-bold text-slate-800 block mb-0.5">
                {isBn ? 'এক্সপোর্ট কলামসমূহ (পাসওয়ার্ডমুক্ত ও মাস্কড নম্বর):' : 'Safe Columns (No Password, Masked Phone):'}
              </span>
              <p className="text-slate-600 leading-relaxed">{columnsList.join(' • ')}</p>
            </div>
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={selectedOpt.count === 0}
              onClick={() => {
                onExport(selectedScope);
                onClose();
              }}
              className="px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isBn ? 'ডাউনলোড করুন' : 'Download CSV'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
