import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Check,
  Search,
  AlertTriangle,
  Store,
  Truck,
  Boxes,
  Phone,
  MapPin,
  Globe,
  Mail,
  Package,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Product } from '../../../types';
import {
  UnifiedSourceItem,
  UnifiedSourceType,
} from './types';
import {
  toBanglaDigits,
  formatBanglaCurrency,
  formatBanglaCount,
  normalizeBDPhoneDigits,
} from './analyticsEngine';
import {
  isValidOptionalHttpUrl,
  parseSafeHttpUrl,
} from '../../../utils/supplierContactUtils';
import {
  FacebookIconSvg,
  WhatsAppIconSvg,
  MessengerIconSvg,
} from './SupplierContactIcons';

export interface SaveSourcePayload {
  id?: string;
  sourceType: UnifiedSourceType;
  name: string;
  phone: string;
  marketName: string;
  address: string;
  email: string;
  websiteUrl: string;
  facebookUrl: string;
  whatsapp: string;
  messengerUrl: string;
  memo: string;
  selectedProductIds: string[];
  customProductCosts: Record<string, number>;
  openingDueAmount: number;
}

export interface AddEditSourceModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingSource: UnifiedSourceItem | null;
  preselectedProductId: string | null;
  products: Product[];
  existingSources: UnifiedSourceItem[];
  onSaveSource: (payload: SaveSourcePayload) => Promise<void> | void;
}

export const AddEditSourceModal: React.FC<AddEditSourceModalProps> = ({
  isOpen,
  onClose,
  editingSource,
  preselectedProductId,
  products,
  existingSources,
  onSaveSource,
}) => {
  const [sourceType, setSourceType] = useState<UnifiedSourceType>('wholesaler');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [marketName, setMarketName] = useState('');
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [facebookUrl, setFacebookUrl] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [messengerUrl, setMessengerUrl] = useState('');
  const [memo, setMemo] = useState('');
  const [openingDue, setOpeningDue] = useState('');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [customProductCosts, setCustomProductCosts] = useState<Record<string, string>>({});
  const [productSearch, setProductSearch] = useState('');
  const [linksExpanded, setLinksExpanded] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editingSource) {
      setSourceType(editingSource.sourceType);
      setName(editingSource.name || '');
      setPhone(editingSource.phone || '');
      setMarketName(editingSource.marketName || '');
      setAddress(editingSource.address || '');
      setEmail(editingSource.email || '');
      setWebsiteUrl(editingSource.websiteUrl || '');
      setFacebookUrl(editingSource.facebookUrl || '');
      setWhatsapp(editingSource.whatsapp || '');
      setMessengerUrl(editingSource.messengerUrl || '');
      setMemo(editingSource.memo || '');
      setOpeningDue('');
      setSelectedProductIds(editingSource.products.map((p) => p.id));
      const initialCosts: Record<string, string> = {};
      editingSource.products.forEach((p) => {
        if (p.costPrice) initialCosts[p.id] = String(p.costPrice);
      });
      setCustomProductCosts(initialCosts);
      const hasExistingLinks = Boolean(
        editingSource.websiteUrl ||
          editingSource.facebookUrl ||
          editingSource.whatsapp ||
          editingSource.messengerUrl ||
          editingSource.email
      );
      setLinksExpanded(hasExistingLinks);
    } else {
      setSourceType('wholesaler');
      setName('');
      setPhone('');
      setMarketName('');
      setAddress('');
      setEmail('');
      setWebsiteUrl('');
      setFacebookUrl('');
      setWhatsapp('');
      setMessengerUrl('');
      setMemo('');
      setOpeningDue('');
      setSelectedProductIds(preselectedProductId ? [preselectedProductId] : []);
      setCustomProductCosts({});
      setLinksExpanded(false);
    }
    setProductSearch('');
    setFieldError(null);
    setIsSaving(false);
  }, [isOpen, editingSource, preselectedProductId]);

  // Phone format & duplicate validation as typed
  const phoneValidation = useMemo(() => {
    const trimmed = phone.trim();
    if (!trimmed) {
      return {
        isValidFormat: sourceType === 'in_house',
        formatHint: null as string | null,
        duplicateSourceName: null as string | null,
      };
    }

    const norm = normalizeBDPhoneDigits(trimmed);
    const isValidBD = /^01[3-9]\d{8}$/.test(norm);

    let duplicateSourceName: string | null = null;
    if (norm.length >= 10) {
      const last10 = norm.slice(-10);
      const dup = existingSources.find((src) => {
        if (editingSource && src.id === editingSource.id) return false;
        const sNorm = normalizeBDPhoneDigits(src.phone);
        return sNorm.length >= 10 && sNorm.slice(-10) === last10;
      });
      if (dup) {
        duplicateSourceName = dup.name;
      }
    }

    return {
      isValidFormat: isValidBD,
      formatHint: !isValidBD
        ? '১১ সংখ্যার সঠিক মোবাইল নম্বর লিখুন (যেমন: 01712-894521)'
        : null,
      duplicateSourceName,
    };
  }, [phone, sourceType, existingSources, editingSource]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q))
    );
  }, [products, productSearch]);

  const filledLinksCount = useMemo(
    () =>
      [websiteUrl, facebookUrl, whatsapp, messengerUrl, email].filter((v) => v.trim().length > 0)
        .length,
    [websiteUrl, facebookUrl, whatsapp, messengerUrl, email]
  );

  if (!isOpen) return null;

  const toggleProductSelection = (productId: string) => {
    setSelectedProductIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFieldError(null);

    if (!name.trim()) {
      setFieldError('অনুগ্রহ করে সোর্সের নাম লিখুন।');
      return;
    }

    if (sourceType !== 'in_house' && !phone.trim()) {
      setFieldError('অনুগ্রহ করে যোগাযোগের ফোন নম্বর দিন।');
      return;
    }

    if (phone.trim() && !phoneValidation.isValidFormat) {
      setFieldError('সঠিক ১১ সংখ্যার বাংলাদেশী মোবাইল নম্বর দিন (যেমন: 01712-894521)।');
      return;
    }

    if (sourceType === 'wholesaler' && !address.trim() && !marketName.trim()) {
      setFieldError('পাইকারের বাজার বা দোকানের ঠিকানা লিখুন।');
      return;
    }

    if (!isValidOptionalHttpUrl(websiteUrl)) {
      setLinksExpanded(true);
      setFieldError('সঠিক ওয়েবসাইট লিংক দিন (যেমন: https://example.com)।');
      return;
    }
    if (!isValidOptionalHttpUrl(facebookUrl)) {
      setLinksExpanded(true);
      setFieldError('সঠিক Facebook পেজ বা প্রোফাইল লিংক দিন (যেমন: https://facebook.com/page)।');
      return;
    }
    if (!isValidOptionalHttpUrl(messengerUrl)) {
      setLinksExpanded(true);
      setFieldError('সঠিক Messenger লিংক দিন (যেমন: https://m.me/username)।');
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setLinksExpanded(true);
      setFieldError('সঠিক ইমেইল ঠিকানা দিন অথবা খালি রাখুন।');
      return;
    }

    const numericCosts: Record<string, number> = {};
    for (const [pid, val] of Object.entries(customProductCosts)) {
      const num = Number(String(val).replace(/[^0-9.]/g, ''));
      if (num > 0) numericCosts[pid] = Math.round(num);
    }

    const numericOpeningDue = Math.max(
      0,
      Math.round(Number(openingDue.replace(/[^0-9.]/g, '')) || 0)
    );

    setIsSaving(true);
    try {
      await onSaveSource({
        id: editingSource?.id,
        sourceType,
        name: name.trim(),
        phone: phone.trim(),
        marketName: marketName.trim(),
        address:
          address.trim() ||
          marketName.trim() ||
          (sourceType === 'in_house' ? 'নিজস্ব গুদাম, ঢাকা' : ''),
        email: email.trim(),
        websiteUrl: parseSafeHttpUrl(websiteUrl) || '',
        facebookUrl: parseSafeHttpUrl(facebookUrl) || '',
        whatsapp: whatsapp.trim(),
        messengerUrl: parseSafeHttpUrl(messengerUrl) || '',
        memo: memo.trim(),
        selectedProductIds,
        customProductCosts: numericCosts,
        openingDueAmount: numericOpeningDue,
      });
      onClose();
    } catch {
      setFieldError('সোর্স সেভ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
    } finally {
      setIsSaving(false);
    }
  };

  const typeLabelBn =
    sourceType === 'wholesaler'
      ? 'পাইকার'
      : sourceType === 'dropshipping'
        ? 'ড্রপশিপিং'
        : 'নিজস্ব স্টক';

  const previewInitial = (name.trim() || typeLabelBn).charAt(0).toUpperCase();
  const previewOpeningDue = Math.max(
    0,
    Math.round(Number(openingDue.replace(/[^0-9.]/g, '')) || 0)
  );

  const inputBase =
    'w-full h-10 px-3 text-[13px] bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] transition-colors';

  return (
    <div
      data-testid="add-edit-source-modal"
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-xl max-h-[92vh] sm:max-h-[88vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden text-slate-900">
        {/* Mobile Drag Handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        {/* Modal Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
          <h2 className="text-[16px] font-semibold text-slate-900 truncate">
            {editingSource ? 'সোর্সের তথ্য সম্পাদনা' : 'নতুন সোর্স যোগ করুন'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            aria-label="বন্ধ করুন"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pinned Slim Live Preview Strip (TOP of form) */}
        <div
          data-testid="source-live-preview-strip"
          className="shrink-0 px-4 sm:px-5 py-2 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between gap-2.5"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[#0F766E]/12 text-[#0F766E] text-[12px] font-bold flex items-center justify-center shrink-0">
              {previewInitial}
            </div>
            <span className="text-[13px] font-semibold text-slate-900 truncate">
              {name.trim() || 'নতুন সোর্স'}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#0F766E]/10 text-[#0F766E] shrink-0">
              {typeLabelBn}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-[12px] font-medium text-slate-600">
            <span className="inline-flex items-center gap-1">
              <Package className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>{formatBanglaCount(selectedProductIds.length, 'পণ্য')}</span>
            </span>
            {previewOpeningDue > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                বাকি {formatBanglaCurrency(previewOpeningDue)}
              </span>
            )}
          </div>
        </div>

        {/* Form Body + Sticky Footer */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
            {/* GROUP 1: ধরন ও পরিচিতি */}
            <section data-testid="source-group-identity" className="space-y-3">
              <h3 className="text-[13px] font-semibold text-slate-800">ধরন ও পরিচিতি</h3>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setSourceType('wholesaler')}
                  className={`h-9 px-2.5 rounded-xl text-[12px] sm:text-[13px] font-semibold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                    sourceType === 'wholesaler'
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Store className="w-3.5 h-3.5 shrink-0" />
                  <span>পাইকার</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSourceType('dropshipping')}
                  className={`h-9 px-2.5 rounded-xl text-[12px] sm:text-[13px] font-semibold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                    sourceType === 'dropshipping'
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Truck className="w-3.5 h-3.5 shrink-0" />
                  <span>ড্রপশিপিং</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSourceType('in_house')}
                  className={`h-9 px-2.5 rounded-xl text-[12px] sm:text-[13px] font-semibold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                    sourceType === 'in_house'
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Boxes className="w-3.5 h-3.5 shrink-0" />
                  <span>নিজস্ব স্টক</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-slate-700 mb-1">
                    নাম *
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={
                      sourceType === 'wholesaler'
                        ? 'যেমন: হাজী ফেব্রিক্স অ্যান্ড এমব্রয়ডারি'
                        : sourceType === 'dropshipping'
                          ? 'যেমন: পার্টনার শপের নাম'
                          : 'যেমন: নিজস্ব স্টক'
                    }
                    className={inputBase}
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-slate-700 mb-1">
                    ফোন {sourceType !== 'in_house' ? '*' : '(ঐচ্ছিক)'}
                  </label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01712-894521"
                      className={`${inputBase} pl-9 font-mono`}
                    />
                  </div>
                </div>
              </div>

              {phoneValidation.formatHint && (
                <p className="text-[12px] font-medium text-amber-800">
                  {phoneValidation.formatHint}
                </p>
              )}
              {phoneValidation.duplicateSourceName && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[12px] font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>
                    এই নম্বরটি '{phoneValidation.duplicateSourceName}'-এর সোর্সে আগেই আছে
                  </span>
                </div>
              )}
            </section>

            {/* GROUP 2: বাজার ও ঠিকানা */}
            <section
              data-testid="source-group-address"
              className="pt-3.5 border-t border-slate-100 space-y-3"
            >
              <h3 className="text-[13px] font-semibold text-slate-800">বাজার ও ঠিকানা</h3>

              {sourceType === 'wholesaler' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-semibold text-slate-700 mb-1">
                        বাজারের নাম
                      </label>
                      <input
                        type="text"
                        value={marketName}
                        onChange={(e) => setMarketName(e.target.value)}
                        placeholder="যেমন: Islampur Cloth Market"
                        className={inputBase}
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-slate-700 mb-1">
                        দোকান নম্বর ও ঠিকানা *
                      </label>
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="যেমন: Shop #28, Islampur, Dhaka"
                        className={inputBase}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-slate-700 mb-1">
                      মেমো বা নোট
                    </label>
                    <input
                      type="text"
                      value={memo}
                      onChange={(e) => setMemo(e.target.value)}
                      placeholder="যেমন: Memo #4829 - Direct Cash"
                      className={inputBase}
                    />
                  </div>
                </>
              )}

              {sourceType === 'dropshipping' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-slate-700 mb-1">
                      ঠিকানা
                    </label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="যেমন: গুলশান-১, ঢাকা"
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-slate-700 mb-1">
                      মেমো বা নোট
                    </label>
                    <input
                      type="text"
                      value={memo}
                      onChange={(e) => setMemo(e.target.value)}
                      placeholder="যেমন: ডেলিভারি শর্ত বা নোট"
                      className={inputBase}
                    />
                  </div>
                </div>
              )}

              {sourceType === 'in_house' && (
                <div>
                  <label className="block text-[12px] font-semibold text-slate-700 mb-1">
                    গুদাম বা স্টকের অবস্থান
                  </label>
                  <div className="relative">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="যেমন: নিজস্ব গুদাম, ঢাকা"
                      className={`${inputBase} pl-9`}
                    />
                  </div>
                </div>
              )}
            </section>

            {/* GROUP 3: যোগাযোগের লিংক (ঐচ্ছিক) — COLLAPSIBLE */}
            <section
              data-testid="source-group-links"
              className="pt-3.5 border-t border-slate-100"
            >
              <button
                type="button"
                data-testid="source-links-toggle"
                onClick={() => setLinksExpanded((prev) => !prev)}
                aria-expanded={linksExpanded}
                className="w-full flex items-center justify-between gap-2 py-1 text-left cursor-pointer group"
              >
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-slate-800 group-hover:text-[#0F766E] transition-colors">
                    যোগাযোগের লিংক (ঐচ্ছিক)
                  </span>
                  {filledLinksCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-[#0F766E]/10 text-[#0F766E] text-[11px] font-semibold">
                      {toBanglaDigits(filledLinksCount)}টি
                    </span>
                  )}
                </div>
                {linksExpanded ? (
                  <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                )}
              </button>

              {linksExpanded && (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[12px] font-medium text-slate-600 mb-1">
                      ওয়েবসাইট
                    </label>
                    <div className="relative">
                      <Globe className="w-4 h-4 text-[#0F766E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="url"
                        value={websiteUrl}
                        onChange={(e) => setWebsiteUrl(e.target.value)}
                        placeholder="https://example.com"
                        className={`${inputBase} pl-9`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[12px] font-medium text-slate-600 mb-1">
                      Facebook
                    </label>
                    <div className="relative">
                      <FacebookIconSvg className="w-4 h-4 text-[#1877F2] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="url"
                        value={facebookUrl}
                        onChange={(e) => setFacebookUrl(e.target.value)}
                        placeholder="https://facebook.com/page"
                        className={`${inputBase} pl-9`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[12px] font-medium text-slate-600 mb-1">
                      WhatsApp
                    </label>
                    <div className="relative">
                      <WhatsAppIconSvg className="w-4 h-4 text-[#25D366] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="tel"
                        value={whatsapp}
                        onChange={(e) => setWhatsapp(e.target.value)}
                        placeholder="017XXXXXXXX"
                        className={`${inputBase} pl-9 font-mono`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[12px] font-medium text-slate-600 mb-1">
                      Messenger
                    </label>
                    <div className="relative">
                      <MessengerIconSvg className="w-4 h-4 text-[#0084FF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="url"
                        value={messengerUrl}
                        onChange={(e) => setMessengerUrl(e.target.value)}
                        placeholder="https://m.me/username"
                        className={`${inputBase} pl-9`}
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[12px] font-medium text-slate-600 mb-1">
                      ইমেইল
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="supplier@example.com"
                        className={`${inputBase} pl-9`}
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* GROUP 4: আগের বাকি (ঐচ্ছিক) */}
            {!editingSource && (
              <section
                data-testid="source-group-due"
                className="pt-3.5 border-t border-slate-100 space-y-2"
              >
                <label className="block text-[13px] font-semibold text-slate-800">
                  আগের বাকি (ঐচ্ছিক)
                </label>
                <div className="relative sm:max-w-[220px]">
                  <span className="text-[13px] font-semibold text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    ৳
                  </span>
                  <input
                    type="number"
                    min="0"
                    value={openingDue}
                    onChange={(e) => setOpeningDue(e.target.value)}
                    placeholder="০"
                    className={`${inputBase} pl-7 tabular-nums`}
                  />
                </div>
              </section>
            )}

            {/* GROUP 5: পণ্য বাছাই */}
            <section
              data-testid="source-group-products"
              className="pt-3.5 border-t border-slate-100 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-slate-800">
                  পণ্য বাছাই ({toBanglaDigits(selectedProductIds.length)}টি বাছাইকৃত)
                </h3>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="পণ্যের নাম বা SKU খুঁজুন..."
                  className="w-full h-9 pl-8.5 pr-3 text-[13px] bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F766E]"
                />
              </div>

              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                {filteredProducts.map((prod) => {
                  const isChecked = selectedProductIds.includes(prod.id);
                  const costVal =
                    customProductCosts[prod.id] !== undefined
                      ? customProductCosts[prod.id]
                      : prod.costPrice
                        ? String(prod.costPrice)
                        : '';

                  return (
                    <div
                      key={prod.id}
                      className={`px-2.5 py-2 flex items-center justify-between gap-2 transition-colors ${
                        isChecked ? 'bg-[#0F766E]/[0.05]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleProductSelection(prod.id)}
                          className="w-4 h-4 rounded accent-[#0F766E] shrink-0"
                        />
                        <span className="text-[13px] font-medium text-slate-900 truncate">
                          {prod.name}
                        </span>
                        <span className="text-[12px] text-slate-400 shrink-0 hidden sm:inline">
                          · {prod.sku} · {formatBanglaCurrency(prod.price)}
                        </span>
                        <span className="text-[11px] text-slate-500 shrink-0 sm:hidden">
                          · {formatBanglaCurrency(prod.price)}
                        </span>
                      </label>

                      {isChecked && (
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[11px] text-slate-500">কেনা ৳</span>
                          <input
                            type="number"
                            min="0"
                            value={costVal}
                            onChange={(e) =>
                              setCustomProductCosts((prev) => ({
                                ...prev,
                                [prod.id]: e.target.value,
                              }))
                            }
                            placeholder={String(prod.costPrice || '')}
                            className="w-18 h-7 px-2 text-[12px] font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F766E] tabular-nums"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {fieldError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[12px] font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{fieldError}</span>
              </div>
            )}
          </div>

          {/* Sticky Bottom Footer: বাতিল (left) / সোর্স যোগ করুন (right) */}
          <div
            data-testid="source-modal-sticky-footer"
            className="shrink-0 px-4 sm:px-5 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-2.5"
          >
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-[13px] font-semibold cursor-pointer transition-colors"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="h-10 px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D665F] disabled:opacity-60 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Check className="w-4 h-4" />
              <span>{editingSource ? 'আপডেট সংরক্ষণ করুন' : 'সোর্স যোগ করুন'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
