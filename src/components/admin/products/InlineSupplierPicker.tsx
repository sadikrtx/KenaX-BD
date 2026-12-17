import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { SourcingLocation, Supplier } from '../../../types';
import { saveSupplierToDB } from '../../../lib/firebase';
import { buildUnifiedSupplierDropdownOptions } from '../../../utils/supplierContactUtils';

export interface DuplicateSupplierMatch {
  supplier: Supplier;
  matchedByName: boolean;
  matchedByPhone: boolean;
}

export function normalizeSupplierPhoneDigits(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 13 && digits.startsWith('880')) {
    return digits.slice(2);
  }
  if (digits.length === 14 && digits.startsWith('00880')) {
    return digits.slice(4);
  }
  return digits;
}

export function findDuplicateSupplier(
  suppliers: Supplier[],
  name: string,
  phone?: string
): DuplicateSupplierMatch | null {
  const normName = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const normPhone = normalizeSupplierPhoneDigits(phone);

  if (!normName && !normPhone) return null;

  for (const sup of suppliers) {
    const supName = String(sup.name || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    const matchedByName = Boolean(normName && supName && supName === normName);

    const supPhones = [sup.whatsapp, sup.personalPhone, sup.managerPhone, sup.ceoPhone]
      .map((p) => normalizeSupplierPhoneDigits(p))
      .filter((p) => p.length >= 6);

    const matchedByPhone = Boolean(
      normPhone.length >= 6 &&
        supPhones.some(
          (p) =>
            p === normPhone ||
            (p.length >= 10 && normPhone.length >= 10 && p.slice(-10) === normPhone.slice(-10))
        )
    );

    if (matchedByName || matchedByPhone) {
      return {
        supplier: sup,
        matchedByName,
        matchedByPhone,
      };
    }
  }

  return null;
}

interface InlineSupplierPickerProps {
  suppliers: Supplier[];
  sourcingLocations: SourcingLocation[];
  selectedSupplierId: string;
  fallbackSupplierName?: string;
  defaultSupplierPreFill?: Supplier | null;
  isBn: boolean;
  onSelectSupplier: (supplierId: string) => void;
  onAddSupplier?: (supplier: Supplier) => Promise<void> | void;
  onOpenSuppliersPage?: () => void;
}

export const InlineSupplierPicker: React.FC<InlineSupplierPickerProps> = ({
  suppliers,
  sourcingLocations,
  selectedSupplierId,
  fallbackSupplierName,
  defaultSupplierPreFill = null,
  isBn,
  onSelectSupplier,
  onAddSupplier,
  onOpenSuppliersPage,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  // Optimistic locally-created suppliers so the newly added item displays instantly even before parent props re-render
  const [localCreatedSuppliers, setLocalCreatedSuppliers] = useState<Supplier[]>([]);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supNotes, setSupNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<DuplicateSupplierMatch | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const mergedSuppliers = useMemo(() => {
    const map = new Map<string, Supplier>();
    localCreatedSuppliers.forEach((s) => map.set(s.id, s));
    suppliers.forEach((s) => map.set(s.id, s));
    return Array.from(map.values());
  }, [suppliers, localCreatedSuppliers]);

  const allUnifiedOptions = useMemo(
    () => buildUnifiedSupplierDropdownOptions(mergedSuppliers, sourcingLocations, true),
    [mergedSuppliers, sourcingLocations]
  );

  const selectableOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allUnifiedOptions.filter((opt) => {
      if (opt.isInactive && opt.id !== selectedSupplierId) return false;
      if (!q) return true;
      return (
        opt.name.toLowerCase().includes(q) ||
        opt.typeLabelBn.toLowerCase().includes(q) ||
        (opt.phone && opt.phone.toLowerCase().includes(q))
      );
    });
  }, [allUnifiedOptions, selectedSupplierId, searchQuery]);

  const selectedOption = useMemo(() => {
    if (!selectedSupplierId) return null;
    const matched = allUnifiedOptions.find((opt) => opt.id === selectedSupplierId);
    if (matched) return matched;
    if (defaultSupplierPreFill && defaultSupplierPreFill.id === selectedSupplierId) {
      return {
        id: defaultSupplierPreFill.id,
        name: defaultSupplierPreFill.name,
        sourceType: 'dropshipping' as const,
        typeLabelBn: 'ড্রপশিপিং',
        websiteUrl: defaultSupplierPreFill.websiteUrl,
      };
    }
    if (fallbackSupplierName) {
      return {
        id: selectedSupplierId,
        name: fallbackSupplierName,
        sourceType: 'dropshipping' as const,
        typeLabelBn: 'সাপ্লায়ার',
      };
    }
    return null;
  }, [allUnifiedOptions, selectedSupplierId, defaultSupplierPreFill, fallbackSupplierName]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!dropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [dropdownOpen]);

  // Close modal on Escape
  useEffect(() => {
    if (!isModalOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isModalOpen, isSaving]);

  // Auto-hide toast
  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  const openAddModal = () => {
    setDropdownOpen(false);
    setSupName(searchQuery.trim());
    setSupPhone('');
    setSupAddress('');
    setSupNotes('');
    setFormError(null);
    setDuplicateWarning(null);
    setIsModalOpen(true);
  };

  const commitSaveSupplier = async (ignoreDuplicate = false) => {
    const cleanName = supName.trim();
    const cleanPhone = supPhone.trim();
    const cleanAddress = supAddress.trim();
    const cleanNotes = supNotes.trim();

    if (!cleanName) {
      setFormError(isBn ? 'সাপ্লায়ারের নাম লিখুন।' : 'Supplier name is required.');
      return;
    }

    if (!ignoreDuplicate) {
      const dup = findDuplicateSupplier(mergedSuppliers, cleanName, cleanPhone);
      if (dup) {
        setDuplicateWarning(dup);
        setFormError(null);
        return;
      }
    }

    setIsSaving(true);
    setFormError(null);
    try {
      const nowIso = new Date().toISOString();
      const newSupplier: Supplier = {
        id: `sup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        ...(cleanPhone ? { whatsapp: cleanPhone, personalPhone: cleanPhone } : {}),
        ...(cleanAddress ? { address: cleanAddress } : {}),
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (onAddSupplier) {
        await Promise.resolve(onAddSupplier(newSupplier));
      } else {
        await saveSupplierToDB(newSupplier);
      }

      setLocalCreatedSuppliers((prev) => [
        newSupplier,
        ...prev.filter((item) => item.id !== newSupplier.id),
      ]);
      onSelectSupplier(newSupplier.id);
      setIsModalOpen(false);
      setDuplicateWarning(null);
      setSearchQuery('');
      setToastMsg(
        isBn
          ? `"${cleanName}" সাপ্লায়ার যোগ ও সিলেক্ট করা হয়েছে।`
          : `Supplier "${cleanName}" added and selected.`
      );
    } catch {
      setFormError(
        isBn
          ? 'সাপ্লায়ার সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
          : 'Failed to save supplier. Please try again.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div ref={dropdownRef} className="space-y-1.5 relative">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="block text-xs font-bold text-slate-700">
          {isBn ? 'সাপ্লায়ার' : 'Supplier'}
        </label>
        <button
          type="button"
          onClick={openAddModal}
          className="h-8 px-3 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] active:scale-[0.98] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm shadow-[#0F766E]/20 transition-all cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={2.25} />
          <span>{isBn ? 'সাপ্লায়ার যোগ করুন' : 'Add Supplier'}</span>
        </button>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div className="relative flex-1 min-w-0 flex items-center">
          <button
            type="button"
            onClick={() => setDropdownOpen((prev) => !prev)}
            className={`w-full min-h-[44px] px-3 py-2 text-left text-sm rounded-xl border bg-white text-slate-900 transition-all flex items-center justify-between gap-2 cursor-pointer ${
              dropdownOpen
                ? 'border-[#0F766E] ring-2 ring-[#0F766E]/15 shadow-xs'
                : 'border-slate-200 hover:border-[#0F766E]/60'
            }`}
          >
            <span className="min-w-0 flex items-center gap-2 truncate pr-6">
              {selectedOption ? (
                <>
                  <span className="font-bold text-slate-900 truncate">{selectedOption.name}</span>
                  {'phone' in selectedOption && selectedOption.phone ? (
                    <span className="text-[11px] font-medium text-slate-500 tabular-nums shrink-0 hidden sm:inline">
                      · {selectedOption.phone}
                    </span>
                  ) : null}
                  <span className="text-[11px] font-semibold text-[#0F766E] shrink-0">
                    ({selectedOption.typeLabelBn})
                  </span>
                </>
              ) : (
                <span className="text-slate-400">
                  {isBn ? 'সাপ্লায়ার বাছাই করুন (ঐচ্ছিক)' : 'Select supplier (optional)'}
                </span>
              )}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                dropdownOpen ? 'rotate-180 text-[#0F766E]' : ''
              }`}
            />
          </button>

          {selectedSupplierId && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectSupplier('');
                setDropdownOpen(false);
              }}
              aria-label={isBn ? 'সাপ্লায়ার সরান' : 'Clear supplier'}
              title={isBn ? 'সাপ্লায়ার সরান' : 'Clear supplier'}
              className="absolute right-8 p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Inline Success Toast */}
      {toastMsg && (
        <div
          role="status"
          className="flex items-center gap-2 px-3 py-2 rounded-lg bg-teal-50 border border-[#0F766E]/30 text-xs font-bold text-[#0F766E]"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Searchable Dropdown List */}
      {dropdownOpen && (
        <div className="absolute left-0 right-0 top-[82px] z-30 bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
          <div className="p-2.5 border-b border-slate-100 bg-[#FFF9EC]/75">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isBn ? 'সাপ্লায়ারের নাম বা ফোন খুঁজুন...' : 'Search supplier name or phone...'}
                autoFocus
                className="w-full h-10 pl-9 pr-3 text-xs rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
            <button
              type="button"
              onClick={() => {
                onSelectSupplier('');
                setDropdownOpen(false);
                setSearchQuery('');
              }}
              className={`w-full min-h-[40px] px-3.5 py-2.5 text-left text-xs font-semibold flex items-center justify-between gap-2 hover:bg-[#FFF9EC] cursor-pointer ${
                !selectedSupplierId ? 'bg-teal-50/70 text-[#0F766E]' : 'text-slate-600'
              }`}
            >
              <span>{isBn ? 'সাপ্লায়ার নেই / সাফ করুন' : 'No supplier (Clear)'}</span>
              {!selectedSupplierId && <Check className="w-4 h-4 shrink-0" />}
            </button>

            {selectableOptions.length === 0 ? (
              <div className="px-3.5 py-5 text-center space-y-2.5">
                <div className="text-xs text-slate-500">
                  {isBn ? 'কোনো সাপ্লায়ার পাওয়া যায়নি।' : 'No matching suppliers found.'}
                </div>
              </div>
            ) : (
              selectableOptions.map((opt) => {
                const isSelected = selectedSupplierId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onSelectSupplier(opt.id);
                      setDropdownOpen(false);
                      setSearchQuery('');
                    }}
                    className={`w-full min-h-[46px] px-3.5 py-2.5 text-left text-xs flex items-center justify-between gap-2 transition-colors hover:bg-[#FFF9EC] cursor-pointer ${
                      isSelected ? 'bg-teal-50/90 text-[#0F766E] font-bold' : 'text-slate-800'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold truncate">
                        {opt.name}
                        {opt.isInactive ? (isBn ? ' (নিষ্ক্রিয়)' : ' (Inactive)') : ''}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums truncate">
                        {opt.phone ? opt.phone : opt.typeLabelBn}
                        {opt.phone && opt.typeLabelBn ? ` · ${opt.typeLabelBn}` : ''}
                      </div>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-[#0F766E] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          {/* Dual Footer Actions: Inline Add + Open Suppliers Tab */}
          <div className="p-2.5 border-t border-slate-100 bg-[#FFF9EC]/50 flex flex-col gap-2">
            <button
              type="button"
              onClick={openAddModal}
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] active:scale-[0.99] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm shadow-[#0F766E]/20 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
              <span>{isBn ? 'নতুন সাপ্লায়ার যোগ করুন' : 'Add New Supplier'}</span>
            </button>

            {onOpenSuppliersPage && (
              <button
                type="button"
                onClick={() => {
                  setDropdownOpen(false);
                  onOpenSuppliersPage();
                }}
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#F2A007]/15 hover:bg-[#F2A007]/25 active:scale-[0.99] text-slate-900 border border-[#F2A007]/45 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                <span>{isBn ? 'সাপ্লায়ার পেজে যান' : 'Go to Suppliers Page'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Popup Modal (Centered on Desktop, Bottom-Sheet on 375px Mobile) — Preserves All Product Form Data */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[120] bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (!isSaving) setIsModalOpen(false);
          }}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Mobile drag handle indicator */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-[#FFF9EC]">
              <span className="w-10 h-1 rounded-full bg-slate-300" />
            </div>

            <div className="px-5 py-3.5 sm:py-4 bg-[#FFF9EC] border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
                <h4 className="text-sm font-extrabold text-slate-900">
                  {isBn ? 'নতুন সাপ্লায়ার যোগ করুন' : 'Add New Supplier'}
                </h4>
              </div>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setIsModalOpen(false)}
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                className="w-9 h-9 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-slate-800 inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 overflow-y-auto flex-1">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'সাপ্লায়ারের নাম *' : 'Supplier Name *'}
                </label>
                <input
                  type="text"
                  value={supName}
                  onChange={(e) => {
                    setSupName(e.target.value);
                    setFormError(null);
                    setDuplicateWarning(null);
                  }}
                  placeholder={isBn ? 'যেমন: মিরপুর ফ্যাশন হাউস' : 'e.g. Mirpur Fashion House'}
                  autoFocus
                  className="w-full h-11 px-3.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'ফোন / হোয়াটসঅ্যাপ নম্বর (ঐচ্ছিক)' : 'Phone / WhatsApp (Optional)'}
                </label>
                <input
                  type="tel"
                  value={supPhone}
                  onChange={(e) => {
                    setSupPhone(e.target.value);
                    setDuplicateWarning(null);
                  }}
                  placeholder="017XXXXXXXX"
                  className="w-full h-11 px-3.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 tabular-nums focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'ঠিকানা (ঐচ্ছিক)' : 'Address (Optional)'}
                </label>
                <input
                  type="text"
                  value={supAddress}
                  onChange={(e) => setSupAddress(e.target.value)}
                  placeholder={isBn ? 'মার্কেট বা এলাকার নাম' : 'Market or area address'}
                  className="w-full h-11 px-3.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'নোট (ঐচ্ছিক)' : 'Note (Optional)'}
                </label>
                <textarea
                  rows={2}
                  value={supNotes}
                  onChange={(e) => setSupNotes(e.target.value)}
                  placeholder={isBn ? 'অতিরিক্ত তথ্য বা শর্ত...' : 'Extra details...'}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0F766E] resize-none"
                />
              </div>

              {/* Duplicate Name/Phone Warning */}
              {duplicateWarning && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
                  <div className="flex items-start gap-2 text-xs text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-extrabold">
                        {duplicateWarning.matchedByName && duplicateWarning.matchedByPhone
                          ? isBn
                            ? 'একই নাম ও ফোন নম্বরের সাপ্লায়ার আগেই আছে!'
                            : 'A supplier with the same name and phone already exists!'
                          : duplicateWarning.matchedByPhone
                          ? isBn
                            ? 'এই ফোন নম্বরের সাপ্লায়ার আগেই আছে!'
                            : 'A supplier with this phone number already exists!'
                          : isBn
                          ? 'এই নামের সাপ্লায়ার আগেই আছে!'
                          : 'A supplier with this name already exists!'}
                      </div>
                      <div className="text-[11px] mt-0.5 text-amber-800">
                        {duplicateWarning.supplier.name}
                        {duplicateWarning.supplier.whatsapp || duplicateWarning.supplier.personalPhone
                          ? ` · ${
                              duplicateWarning.supplier.whatsapp ||
                              duplicateWarning.supplier.personalPhone
                            }`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSupplier(duplicateWarning.supplier.id);
                        setIsModalOpen(false);
                        setDuplicateWarning(null);
                        setToastMsg(
                          isBn
                            ? `"${duplicateWarning.supplier.name}" সিলেক্ট করা হয়েছে।`
                            : `Selected existing supplier "${duplicateWarning.supplier.name}".`
                        );
                      }}
                      className="h-9 px-3 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
                    >
                      {isBn ? 'আগেরটি সিলেক্ট করুন' : 'Use Existing'}
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => commitSaveSupplier(true)}
                      className="h-9 px-3 rounded-xl border border-amber-400 bg-white text-amber-900 text-xs font-bold cursor-pointer"
                    >
                      {isBn ? 'তবুও নতুন যোগ করুন' : 'Create Anyway'}
                    </button>
                  </div>
                </div>
              )}

              {formError && (
                <p className="text-xs font-bold text-rose-600">{formError}</p>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setIsModalOpen(false)}
                className="h-11 px-4 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => commitSaveSupplier(false)}
                className="h-11 px-5 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] active:scale-[0.98] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm shadow-[#0F766E]/20 transition-all cursor-pointer disabled:opacity-60"
              >
                <Check className="w-4 h-4" />
                <span>
                  {isSaving
                    ? isBn
                      ? 'সেভ হচ্ছে...'
                      : 'Saving...'
                    : isBn
                    ? 'সেভ ও সিলেক্ট করুন'
                    : 'Save & Select'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
