import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgePercent,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Info,
  Loader2,
  Lock,
  MessageSquareHeart,
  Plus,
  Save,
  Search,
  Ticket,
  Trash2,
} from 'lucide-react';
import type {
  ChatBotHumanConversationConfig,
  ChatBotNegotiationConfig,
  Coupon,
  NegotiationDiscountType,
  Order,
  Product,
  ProductNegotiationMode,
  SiteSettings,
} from '../../../types';
import {
  buildNegotiationCoupon,
  computeNegotiationPreview,
  computeProductNegotiationRange,
  extractProductVariantSummary,
  formatNegotiationTakaBn,
  isCouponConsumed,
  isCouponExpired,
  isCouponLiveForAi,
  normalizeHumanConversationConfig,
  normalizeNegotiationConfig,
  validateNegotiationSettings,
  validateProductNegotiation,
} from '../../../lib/negotiationEngine';
import { toBanglaDigits } from '../../../utils/formatters';

export interface ChatBotNegotiationPanelProps {
  siteSettings: SiteSettings;
  products: Product[];
  coupons: Coupon[];
  orders: Order[];
  onSaveNegotiationSettings: (
    nextNegotiation: ChatBotNegotiationConfig,
    nextConversationRules: ChatBotHumanConversationConfig
  ) => Promise<boolean>;
  onUpdateProduct?: (product: Product) => Promise<void> | void;
  onAddCoupon?: (coupon: Coupon) => Promise<void> | void;
  onUpdateCoupon?: (coupon: Coupon) => Promise<void> | void;
  onDeleteCoupon?: (couponId: string) => Promise<void> | void;
}

const FONT_BN = "font-['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif]";

interface RowDraft {
  mode: ProductNegotiationMode;
  discountType: NegotiationDiscountType;
  maxDiscount: string;
  floorPrice: string;
}

const MODE_LABELS: Record<ProductNegotiationMode, string> = {
  global: 'গ্লোবাল',
  none: 'ছাড় নেই',
  custom: 'কাস্টম',
};

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
  testId?: string;
}> = ({ checked, onChange, disabled = false, label, testId }) => (
  <button
    type="button"
    role="switch"
    data-testid={testId}
    aria-label={label}
    aria-checked={checked}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    className={`relative inline-flex h-6 w-11 min-w-[44px] min-h-[24px] shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/50 ${
      disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
    } ${checked ? 'bg-[#EA580C]' : 'bg-slate-300 dark:bg-slate-700'}`}
  >
    <span
      className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
        checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
      }`}
    />
  </button>
);

export const ChatBotNegotiationPanel: React.FC<ChatBotNegotiationPanelProps> = ({
  siteSettings,
  products,
  coupons,
  orders,
  onSaveNegotiationSettings,
  onUpdateProduct,
  onAddCoupon,
  onUpdateCoupon,
  onDeleteCoupon,
}) => {
  // Section A — Global negotiation config draft
  const [negDraft, setNegDraft] = useState<ChatBotNegotiationConfig>(() =>
    normalizeNegotiationConfig(siteSettings.aiBotNegotiation)
  );
  const [expiryUnit, setExpiryUnit] = useState<'hours' | 'days'>(() =>
    (siteSettings.aiBotNegotiation?.couponExpiryHours ?? 24) >= 48 &&
    (siteSettings.aiBotNegotiation?.couponExpiryHours ?? 24) % 24 === 0
      ? 'days'
      : 'hours'
  );
  const [expiryInput, setExpiryInput] = useState<string>(() => {
    const hrs = normalizeNegotiationConfig(siteSettings.aiBotNegotiation).couponExpiryHours;
    return hrs >= 48 && hrs % 24 === 0 ? String(hrs / 24) : String(hrs);
  });
  const [examplePriceInput, setExamplePriceInput] = useState<string>('700');

  // Section D — Human conversation rules draft
  const [convDraft, setConvDraft] = useState<ChatBotHumanConversationConfig>(() =>
    normalizeHumanConversationConfig(siteSettings.aiBotConversationRules)
  );

  const [savingGlobal, setSavingGlobal] = useState(false);
  const [globalErrors, setGlobalErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Section B — Per-product bulk table state
  const [prodSearch, setProdSearch] = useState('');
  const [prodFilter, setProdFilter] = useState<'all' | ProductNegotiationMode>('all');
  const [rowDrafts, setRowDrafts] = useState<Record<string, RowDraft>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, Record<string, string>>>({});
  const [savingProdId, setSavingProdId] = useState<string | null>(null);
  const [savingBulk, setSavingBulk] = useState(false);

  // Section C — Coupon generator & renew state
  const [genProductId, setGenProductId] = useState<string>(() => products[0]?.id || '');
  const [genDiscountType, setGenDiscountType] = useState<NegotiationDiscountType>('fixed');
  const [genDiscountValue, setGenDiscountValue] = useState<string>('');
  const [genCustomerPhone, setGenCustomerPhone] = useState<string>('');
  const [genConvId, setGenConvId] = useState<string>('');
  const [genSingleUse, setGenSingleUse] = useState<boolean>(true);
  const [genError, setGenError] = useState<string | null>(null);
  const [generatingCoupon, setGeneratingCoupon] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [renewTargetId, setRenewTargetId] = useState<string | null>(null);
  const [renewDateInput, setRenewDateInput] = useState<string>('');

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4000);
  };

  const resolvedExpiryHours = useMemo(() => {
    const n = Math.max(0, Number(expiryInput) || 0);
    return expiryUnit === 'days' ? Math.round(n * 24) : Math.round(n);
  }, [expiryInput, expiryUnit]);

  const effectiveNegConfig: ChatBotNegotiationConfig = useMemo(
    () => ({
      ...negDraft,
      couponExpiryHours: resolvedExpiryHours || 24,
    }),
    [negDraft, resolvedExpiryHours]
  );

  const livePreview = useMemo(
    () => computeNegotiationPreview(Number(examplePriceInput) || 0, effectiveNegConfig),
    [examplePriceInput, effectiveNegConfig]
  );

  const handleSaveGlobalAndConv = async () => {
    const nextNeg: ChatBotNegotiationConfig = {
      ...negDraft,
      maxDiscountValue: Number(negDraft.maxDiscountValue) || 0,
      firstOfferValue: Number(negDraft.firstOfferValue) || 0,
      couponExpiryHours: resolvedExpiryHours,
      updatedAt: new Date().toISOString(),
    };
    const errs = validateNegotiationSettings(nextNeg);
    setGlobalErrors(errs);
    if (Object.keys(errs).length > 0) {
      showNotice('err', 'সেটিংস সেভ হয়নি — লাল চিহ্নিত ঘরগুলো ঠিক করুন।');
      return;
    }
    setSavingGlobal(true);
    try {
      const ok = await onSaveNegotiationSettings(nextNeg, {
        ...convDraft,
        naturalHumanTone: true,
        updatedAt: new Date().toISOString(),
      });
      if (ok) {
        showNotice('ok', 'দরদাম ও কথোপকথন সেটিংস সংরক্ষিত হয়েছে।');
      } else {
        showNotice('err', 'সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।');
      }
    } finally {
      setSavingGlobal(false);
    }
  };

  // Helpers for per-product row drafts (single source of truth: Product fields)
  const getRowDraft = (p: Product): RowDraft => {
    const existing = rowDrafts[p.id];
    if (existing) return existing;
    return {
      mode:
        p.negotiationMode === 'none' || p.negotiationMode === 'custom'
          ? p.negotiationMode
          : 'global',
      discountType: p.negotiationDiscountType === 'percentage' ? 'percentage' : 'fixed',
      maxDiscount:
        typeof p.negotiationMaxDiscount === 'number' && p.negotiationMaxDiscount > 0
          ? String(p.negotiationMaxDiscount)
          : '',
      floorPrice:
        typeof p.negotiationFloorPrice === 'number' && p.negotiationFloorPrice > 0
          ? String(p.negotiationFloorPrice)
          : '',
    };
  };

  const updateRowDraft = (p: Product, patch: Partial<RowDraft>) => {
    setRowDrafts((prev) => ({
      ...prev,
      [p.id]: { ...getRowDraft(p), ...patch },
    }));
  };

  const buildUpdatedProductFromDraft = (
    p: Product,
    draft: RowDraft
  ): { ok: true; product: Product } | { ok: false; errors: Record<string, string> } => {
    const maxDiscNum = draft.maxDiscount.trim() === '' ? null : Number(draft.maxDiscount);
    const floorNum = draft.floorPrice.trim() === '' ? null : Number(draft.floorPrice);
    const errs = validateProductNegotiation({
      price: p.price,
      mode: draft.mode,
      discountType: draft.discountType,
      maxDiscount: draft.mode === 'custom' ? maxDiscNum ?? 0 : null,
      floorPrice: floorNum,
    });
    if (Object.keys(errs).length > 0) {
      return { ok: false, errors: errs };
    }
    const nextProduct: Product = {
      ...p,
      negotiationMode: draft.mode,
      ...(draft.mode === 'custom'
        ? {
            negotiationDiscountType: draft.discountType,
            negotiationMaxDiscount: Math.max(0, maxDiscNum ?? 0),
          }
        : {
            negotiationDiscountType: undefined,
            negotiationMaxDiscount: undefined,
          }),
      ...(floorNum !== null && floorNum > 0
        ? { negotiationFloorPrice: Math.round(floorNum) }
        : { negotiationFloorPrice: undefined }),
      updatedAt: new Date().toISOString(),
    };
    return { ok: true, product: nextProduct };
  };

  const handleSaveRow = async (p: Product) => {
    if (!onUpdateProduct) return;
    const draft = getRowDraft(p);
    const res = buildUpdatedProductFromDraft(p, draft);
    if (res.ok === false) {
      setRowErrors((prev) => ({ ...prev, [p.id]: res.errors }));
      showNotice('err', Object.values(res.errors)[0] || 'ভুল ইনপুট।');
      return;
    }
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[p.id];
      return next;
    });
    setSavingProdId(p.id);
    try {
      await onUpdateProduct(res.product);
      setRowDrafts((prev) => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
      showNotice('ok', `"${p.banglaName || p.name}"-এর দরদাম রেঞ্জ সেভ হয়েছে।`);
    } catch {
      showNotice('err', 'প্রোডাক্ট আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setSavingProdId(null);
    }
  };

  const dirtyProductIds = Object.keys(rowDrafts);

  const handleBulkSave = async () => {
    if (!onUpdateProduct || dirtyProductIds.length === 0) return;
    setSavingBulk(true);
    let savedCount = 0;
    const nextErrs: Record<string, Record<string, string>> = {};
    try {
      for (const id of dirtyProductIds) {
        const prod = products.find((x) => x.id === id);
        if (!prod) continue;
        const res = buildUpdatedProductFromDraft(prod, rowDrafts[id]);
        if (res.ok === false) {
          nextErrs[id] = res.errors;
          continue;
        }
        await onUpdateProduct(res.product);
        savedCount += 1;
      }
      setRowErrors(nextErrs);
      if (Object.keys(nextErrs).length === 0) {
        setRowDrafts({});
        showNotice('ok', `${toBanglaDigits(savedCount)}টি প্রোডাক্টের দরদাম রেঞ্জ সংরক্ষিত হয়েছে।`);
      } else {
        showNotice(
          'err',
          `${toBanglaDigits(savedCount)}টি সেভ হয়েছে; লাল চিহ্নিত সারিগুলো ঠিক করুন।`
        );
      }
    } finally {
      setSavingBulk(false);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (!p) return false;
      const effMode: ProductNegotiationMode =
        rowDrafts[p.id]?.mode ||
        (p.negotiationMode === 'none' || p.negotiationMode === 'custom'
          ? p.negotiationMode
          : 'global');
      if (prodFilter !== 'all' && effMode !== prodFilter) return false;
      if (!q) return true;
      return (
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.banglaName || '').toLowerCase().includes(q) ||
        String(p.sku || '').toLowerCase().includes(q)
      );
    });
  }, [products, prodSearch, prodFilter, rowDrafts]);

  // Coupon generation handler
  const selectedGenProduct = useMemo(
    () => products.find((p) => p.id === genProductId) || products[0] || null,
    [products, genProductId]
  );

  const selectedGenRange = useMemo(
    () =>
      selectedGenProduct
        ? computeProductNegotiationRange(selectedGenProduct, effectiveNegConfig)
        : null,
    [selectedGenProduct, effectiveNegConfig]
  );

  const handleGenerateCoupon = async () => {
    if (!onAddCoupon || !selectedGenProduct) return;
    setGenError(null);
    const val = Number(genDiscountValue);
    const built = buildNegotiationCoupon({
      product: selectedGenProduct,
      discountType: genDiscountType,
      discountValue: val,
      globalConfig: effectiveNegConfig,
      expiryHours: resolvedExpiryHours || 24,
      singleUse: genSingleUse,
      customerPhone: genCustomerPhone,
      conversationId: genConvId,
      source: 'negotiation_admin',
      existingCodes: coupons.map((c) => c.code),
    });
    if (built.ok === false) {
      setGenError(built.errorBn);
      return;
    }
    setGeneratingCoupon(true);
    try {
      await onAddCoupon(built.coupon);
      setGenDiscountValue('');
      setGenCustomerPhone('');
      setGenConvId('');
      showNotice('ok', `কুপন ${built.coupon.code} তৈরি ও সংরক্ষণ হয়েছে।`);
    } catch {
      setGenError('কুপন সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setGeneratingCoupon(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 1800);
    } catch {}
  };

  const handleToggleCouponActive = async (c: Coupon) => {
    if (!onUpdateCoupon) return;
    const nextActive = !c.isActive;
    const expired = isCouponExpired(c);
    const consumed = isCouponConsumed(c, orders);
    try {
      await onUpdateCoupon({
        ...c,
        isActive: nextActive,
        aiOfferEligible: nextActive && !expired && !consumed,
        updatedAt: new Date().toISOString(),
      });
      showNotice('ok', nextActive ? `${c.code} চালু করা হয়েছে।` : `${c.code} নিষ্ক্রিয় করা হয়েছে।`);
    } catch {
      showNotice('err', 'কুপন স্ট্যাটাস সংরক্ষণ করা যায়নি। পুনরায় লগইন করে চেষ্টা করুন।');
    }
  };

  const handleRenewCoupon = async (c: Coupon) => {
    if (!onUpdateCoupon || !renewDateInput) return;
    const endOfDay = new Date(`${renewDateInput}T23:59:59.999Z`);
    if (Number.isNaN(endOfDay.getTime()) || endOfDay.getTime() < Date.now()) {
      showNotice('err', 'আজকের পরের একটি সঠিক তারিখ নির্বাচন করুন।');
      return;
    }
    const consumed = isCouponConsumed(c, orders);
    try {
      await onUpdateCoupon({
        ...c,
        expiryDate: renewDateInput,
        validUntil: renewDateInput,
        expiresAt: endOfDay.toISOString(),
        isActive: true,
        aiOfferEligible: !consumed,
        updatedAt: new Date().toISOString(),
      });
      setRenewTargetId(null);
      setRenewDateInput('');
      showNotice('ok', `${c.code}-এর মেয়াদ ${toBanglaDigits(renewDateInput)} পর্যন্ত নবায়ন হয়েছে।`);
    } catch {
      showNotice('err', 'কুপনের মেয়াদ নবায়ন সংরক্ষণ করা যায়নি। পুনরায় লগইন করে চেষ্টা করুন।');
    }
  };

  const sortedCoupons = useMemo(() => {
    return [...coupons].sort((a, b) => {
      const aGen = a.source?.startsWith('negotiation') ? 1 : 0;
      const bGen = b.source?.startsWith('negotiation') ? 1 : 0;
      if (aGen !== bGen) return bGen - aGen;
      const aMs = Date.parse(a.createdAt || a.updatedAt || '') || 0;
      const bMs = Date.parse(b.createdAt || b.updatedAt || '') || 0;
      return bMs - aMs;
    });
  }, [coupons]);

  const variantSamples = useMemo(() => products.slice(0, 3), [products]);

  const conversationToggleRows: Array<{
    key: keyof Omit<ChatBotHumanConversationConfig, 'updatedAt'>;
    label: string;
    locked?: boolean;
    note?: string;
  }> = [
    {
      key: 'naturalHumanTone',
      label: 'মানুষের মতো স্বাভাবিক কথা',
      locked: true,
      note: 'ভিত্তি নিয়ম — বন্ধ করা যায় না',
    },
    { key: 'priceOnlyWhenAsked', label: 'দাম শুধু জিজ্ঞেস করলে বলবে' },
    { key: 'orderFlowOnlyWhenAsked', label: 'অর্ডার ফ্লো শুধু চাইলে বলবে' },
    { key: 'cardOnlyWhenRequested', label: 'কার্ড শুধু দেখতে/ছবি/popular চাইলে — প্রতিবার repeat না' },
    { key: 'singleReplyPerMessage', label: 'এক message-এ এক reply' },
    { key: 'mirrorCustomerLanguage', label: 'কাস্টমারের ভাষা/স্টাইল mirror (বাংলা/Banglish/English)' },
    { key: 'shortReplyDefault', label: 'ছোট reply (১–২ বাক্য, detail চাইলে বড়)' },
  ];

  return (
    <div
      data-testid="chatbot-negotiation-panel"
      className={`${FONT_BN} w-full max-w-[1040px] mx-auto space-y-5 pb-8`}
    >
      {/* Feedback Toast */}
      {toast && (
        <div
          role="status"
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Honest Architecture Notice */}
      <div className="rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#EA580C]" />
        <p className="leading-relaxed">
          এই প্যানেল থেকে সেভ করা নিয়মগুলো ডাটাবেসে সংরক্ষিত থাকে। চ্যাট ও মেসেঞ্জারে AI প্রয়োগ করার
          অংশটি আলাদা Worker সিঙ্কের উপর নির্ভরশীল — চেকআউটে কুপন যাচাই ও ফ্লোর নিয়ম সরাসরি কার্যকর।
        </p>
      </div>

      {/* SECTION A — GLOBAL NEGOTIATION SETTINGS */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-[0_1px_4px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] dark:bg-orange-950/60 border border-[#FED7AA] dark:border-orange-700/40 text-[#EA580C] flex items-center justify-center shrink-0">
              <BadgePercent className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
                গ্লোবাল দরদাম সেটিংস
              </h2>
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                চালু না করা পর্যন্ত AI কোনো ছাড় বা কুপন দেবে না (ডিফল্ট: বন্ধ)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {negDraft.enabled ? 'দরদাম চালু' : 'দরদাম বন্ধ'}
            </span>
            <ToggleSwitch
              checked={negDraft.enabled}
              onChange={(next) => setNegDraft((p) => ({ ...p, enabled: next }))}
              label="দরদাম চালু/বন্ধ"
              testId="neg-global-enabled-toggle"
            />
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 lg:grid-cols-5 gap-5">
          <div className="lg:col-span-3 space-y-4">
            {/* Discount type */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                সর্বোচ্চ ছাড়ের ধরন
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['fixed', 'percentage'] as const).map((dt) => (
                  <button
                    key={dt}
                    type="button"
                    data-testid={`neg-type-${dt}`}
                    onClick={() => setNegDraft((p) => ({ ...p, discountType: dt }))}
                    className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      negDraft.discountType === dt
                        ? 'bg-[#FFF7ED] dark:bg-orange-950/60 border-[#EA580C] text-[#C2410C] dark:text-orange-300'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                    }`}
                  >
                    {dt === 'fixed' ? 'টাকা (৳)' : 'শতাংশ (%)'}
                  </button>
                ))}
              </div>
            </div>

            {/* Max + First Offer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  সর্বোচ্চ ছাড় ({negDraft.discountType === 'fixed' ? '৳' : '%'})
                </label>
                <input
                  type="number"
                  min={0}
                  max={negDraft.discountType === 'percentage' ? 50 : undefined}
                  step="1"
                  data-testid="neg-max-discount-input"
                  value={negDraft.maxDiscountValue}
                  onChange={(e) =>
                    setNegDraft((p) => ({
                      ...p,
                      maxDiscountValue: e.target.value === '' ? 0 : Number(e.target.value),
                    }))
                  }
                  className={`w-full min-h-[42px] px-3 rounded-xl border text-sm tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#EA580C]/30 ${
                    globalErrors.maxDiscountValue
                      ? 'border-rose-400'
                      : 'border-slate-200 dark:border-slate-700 focus:border-[#EA580C]'
                  }`}
                />
                {globalErrors.maxDiscountValue && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    {globalErrors.maxDiscountValue}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  প্রথম অফার ছাড় ({negDraft.discountType === 'fixed' ? '৳' : '%'})
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  data-testid="neg-first-offer-input"
                  value={negDraft.firstOfferValue}
                  onChange={(e) =>
                    setNegDraft((p) => ({
                      ...p,
                      firstOfferValue: e.target.value === '' ? 0 : Number(e.target.value),
                    }))
                  }
                  className={`w-full min-h-[42px] px-3 rounded-xl border text-sm tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#EA580C]/30 ${
                    globalErrors.firstOfferValue
                      ? 'border-rose-400'
                      : 'border-slate-200 dark:border-slate-700 focus:border-[#EA580C]'
                  }`}
                />
                {globalErrors.firstOfferValue && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    {globalErrors.firstOfferValue}
                  </p>
                )}
              </div>
            </div>

            {/* Coupon Expiry & Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  কুপনের মেয়াদ
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    data-testid="neg-coupon-expiry-input"
                    value={expiryInput}
                    onChange={(e) => setExpiryInput(e.target.value)}
                    className={`flex-1 min-w-0 min-h-[42px] px-3 rounded-xl border text-sm tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#EA580C]/30 ${
                      globalErrors.couponExpiryHours
                        ? 'border-rose-400'
                        : 'border-slate-200 dark:border-slate-700 focus:border-[#EA580C]'
                    }`}
                  />
                  <select
                    value={expiryUnit}
                    onChange={(e) => setExpiryUnit(e.target.value as 'hours' | 'days')}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    <option value="hours">ঘণ্টা</option>
                    <option value="days">দিন</option>
                  </select>
                </div>
                {globalErrors.couponExpiryHours && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    {globalErrors.couponExpiryHours}
                  </p>
                )}
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between gap-2 min-h-[36px]">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    কুপন দিয়ে ছাড় চালু
                  </span>
                  <ToggleSwitch
                    checked={negDraft.allowCouponRoute}
                    onChange={(next) => setNegDraft((p) => ({ ...p, allowCouponRoute: next }))}
                    label="কুপন দিয়ে ছাড়"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 min-h-[36px]">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    এক কাস্টমার একবারই
                  </span>
                  <ToggleSwitch
                    checked={negDraft.oneCouponPerCustomer}
                    onChange={(next) => setNegDraft((p) => ({ ...p, oneCouponPerCustomer: next }))}
                    label="এক কাস্টমার একবারই"
                  />
                </div>
                <div className="flex items-start justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                  <div className="min-w-0 pr-2">
                    <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      অফার কার্ড পাঠাতে পারবে
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                      চালু করলে গ্রাহক অফার/ছাড় চাইলে শর্ত পূরণ সাপেক্ষে AI অফার কার্ড পাঠাতে পারবে
                    </span>
                  </div>
                  <ToggleSwitch
                    checked={negDraft.allowOfferCard === true}
                    onChange={(next) => setNegDraft((p) => ({ ...p, allowOfferCard: next }))}
                    label="অফার কার্ড পাঠাতে পারবে"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Live Calculation Preview */}
          <div className="lg:col-span-2 rounded-2xl border border-orange-200/80 dark:border-orange-900/50 bg-[#FFF7ED]/70 dark:bg-orange-950/20 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#9A3412] dark:text-orange-300">
                  লাইভ হিসাব প্রিভিউ
                </span>
                <span className="text-[10.5px] font-medium text-[#C2410C]/80 dark:text-orange-400">
                  শুধু উদাহরণ
                </span>
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  উদাহরণ পণ্যের দাম (৳)
                </label>
                <input
                  type="number"
                  min={1}
                  data-testid="neg-preview-price-input"
                  value={examplePriceInput}
                  onChange={(e) => setExamplePriceInput(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-orange-200 dark:border-orange-800/60 bg-white dark:bg-slate-900 text-sm font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-[#EA580C]"
                />
              </div>

              <dl className="space-y-2 text-xs pt-1 tabular-nums" data-testid="neg-live-preview-box">
                <div className="flex items-center justify-between py-1.5 border-b border-orange-200/60 dark:border-orange-900/40">
                  <dt className="text-slate-600 dark:text-slate-400">প্রথম অফার দাম</dt>
                  <dd className="font-bold text-slate-900 dark:text-white">
                    {formatNegotiationTakaBn(livePreview.firstOfferPrice)}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-orange-200/60 dark:border-orange-900/40">
                  <dt className="text-slate-600 dark:text-slate-400">সর্বোচ্চ ছাড়ে দাম</dt>
                  <dd className="font-bold text-slate-900 dark:text-white">
                    {formatNegotiationTakaBn(livePreview.maxDiscountPrice)}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <dt className="font-semibold text-[#C2410C] dark:text-orange-300">সর্বনিম্ন ফ্লোর</dt>
                  <dd className="text-sm font-extrabold text-[#EA580C] dark:text-orange-400">
                    {formatNegotiationTakaBn(livePreview.floorPrice)}
                  </dd>
                </div>
              </dl>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              এই হিসাব কোনো প্রোডাক্টের দাম পরিবর্তন করে না; AI কখনো ফ্লোরের নিচে যাবে না।
            </p>
          </div>
        </div>
      </section>

      {/* SECTION D — HUMAN CONVERSATION SETTINGS */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-[0_1px_4px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/50 text-[#0F766E] dark:text-teal-300 flex items-center justify-center shrink-0">
            <MessageSquareHeart className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
              মানুষের মতো কথোপকথন সেটিংস
            </h2>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
              দাম বা অর্ডার ফ্লো অযথা চাপিয়ে না দিয়ে স্বাভাবিক কথোপকথনের নিয়ম
            </p>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-800">
            {conversationToggleRows.map((row) => (
              <div
                key={row.key}
                className="px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs sm:text-[13px] font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    {row.locked && <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                    <span>{row.label}</span>
                  </p>
                  {row.note && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{row.note}</p>
                  )}
                </div>
                <ToggleSwitch
                  checked={convDraft[row.key]}
                  disabled={row.locked}
                  onChange={(next) => setConvDraft((p) => ({ ...p, [row.key]: next }))}
                  label={row.label}
                  testId={`conv-rule-${row.key}`}
                />
              </div>
            ))}
          </div>

          {/* Read-only Colour & Size Truth Rules */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 p-4 space-y-2.5">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              রঙ ও সাইজ সত্যতা নিয়ম (অপরিবর্তনীয়)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              পণ্যের আসল <code className="px-1 py-0.5 rounded bg-white dark:bg-slate-900 text-[11px]">colors</code> ও{' '}
              <code className="px-1 py-0.5 rounded bg-white dark:bg-slate-900 text-[11px]">sizes</code> ডেটাই Worker পড়বে।
              একটি কালার থাকলে বলবে <em>“এই কালারটাই আছে, অন্য কালার নেই”</em>; সাইজ না থাকলে বলবে সাইজ অপশন নেই। খালি তথ্য কখনো বানিয়ে পূরণ করা হয় না।
            </p>
            {variantSamples.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                {variantSamples.map((p) => {
                  const summary = extractProductVariantSummary(p);
                  return (
                    <div
                      key={p.id}
                      className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 px-3 py-2 text-[11px]"
                    >
                      <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {p.banglaName || p.name}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        রঙ: {summary.colors.length > 0 ? summary.colors.join(', ') : 'নেই (খালি)'}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate">
                        সাইজ: {summary.sizes.length > 0 ? summary.sizes.join(', ') : 'নেই (খালি)'}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Primary Save for Global + Conversation Settings */}
          <div className="flex justify-end pt-1">
            <button
              type="button"
              data-testid="neg-save-settings-btn"
              disabled={savingGlobal}
              onClick={() => void handleSaveGlobalAndConv()}
              className="min-h-[42px] px-5 rounded-xl bg-[#EA580C] hover:bg-[#DC4A0F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shadow-[0_2px_8px_rgba(234,88,12,0.22)] transition-colors cursor-pointer"
            >
              {savingGlobal ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>দরদাম ও কথোপকথন সেটিংস সেভ করুন</span>
            </button>
          </div>
        </div>
      </section>

      {/* SECTION B — PER-PRODUCT BULK TABLE ("দরদাম রেঞ্জ") */}
      <section
        data-testid="negotiation-products-table-section"
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-[0_1px_4px_rgba(15,23,42,0.04)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
              দরদাম রেঞ্জ (প্রোডাক্ট তালিকা)
            </h2>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
              প্রোডাক্ট এডিটর ও এই টেবিল একই ডেটা ব্যবহার করে
            </p>
          </div>
          {dirtyProductIds.length > 0 && onUpdateProduct && (
            <button
              type="button"
              data-testid="neg-bulk-save-btn"
              disabled={savingBulk}
              onClick={() => void handleBulkSave()}
              className="min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {savingBulk ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>সব পরিবর্তন সেভ ({toBanglaDigits(dirtyProductIds.length)})</span>
            </button>
          )}
        </div>

        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={prodSearch}
              onChange={(e) => setProdSearch(e.target.value)}
              placeholder="প্রোডাক্টের নাম বা SKU খুঁজুন..."
              className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#EA580C]"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'সব'],
                ['none', 'ছাড় নেই'],
                ['custom', 'কাস্টম'],
                ['global', 'গ্লোবাল'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setProdFilter(key)}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                  prodFilter === key
                    ? 'bg-[#EA580C] text-white border-[#EA580C]'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            কোনো প্রোডাক্ট পাওয়া যায়নি।
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                    <th className="py-3 px-4 font-semibold">প্রোডাক্ট</th>
                    <th className="py-3 px-3 font-semibold text-right">দাম</th>
                    <th className="py-3 px-3 font-semibold">মোড</th>
                    <th className="py-3 px-3 font-semibold">সর্বোচ্চ ছাড়</th>
                    <th className="py-3 px-3 font-semibold">ফ্লোর (ঐচ্ছিক)</th>
                    <th className="py-3 px-3 font-semibold text-right">হিসাবকৃত ফ্লোর</th>
                    <th className="py-3 px-4 font-semibold text-right">সেভ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredProducts.map((p) => {
                    const draft = getRowDraft(p);
                    const isDirty = Boolean(rowDrafts[p.id]);
                    const errMap = rowErrors[p.id];
                    const previewRange = computeProductNegotiationRange(
                      {
                        price: p.price,
                        negotiationMode: draft.mode,
                        negotiationDiscountType: draft.discountType,
                        negotiationMaxDiscount:
                          draft.maxDiscount.trim() === '' ? undefined : Number(draft.maxDiscount),
                        negotiationFloorPrice:
                          draft.floorPrice.trim() === '' ? undefined : Number(draft.floorPrice),
                      },
                      effectiveNegConfig
                    );
                    const thumb = Array.isArray(p.images) ? p.images[0] : '';
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5 max-w-[240px]">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={p.banglaName || p.name}
                                className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center text-[10px] font-bold shrink-0">
                                KX
                              </div>
                            )}
                            <span className="font-semibold text-slate-800 dark:text-slate-100 line-clamp-2">
                              {p.banglaName || p.name}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-bold tabular-nums text-slate-800 dark:text-slate-100 whitespace-nowrap">
                          {formatNegotiationTakaBn(p.price)}
                        </td>
                        <td className="py-3 px-3">
                          <select
                            aria-label={`${p.name} দরদাম মোড`}
                            value={draft.mode}
                            onChange={(e) =>
                              updateRowDraft(p, { mode: e.target.value as ProductNegotiationMode })
                            }
                            className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-100"
                          >
                            <option value="global">{MODE_LABELS.global}</option>
                            <option value="none">{MODE_LABELS.none}</option>
                            <option value="custom">{MODE_LABELS.custom}</option>
                          </select>
                        </td>
                        <td className="py-3 px-3">
                          {draft.mode === 'custom' ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                value={draft.maxDiscount}
                                onChange={(e) => updateRowDraft(p, { maxDiscount: e.target.value })}
                                placeholder="0"
                                className="w-20 min-h-[38px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs tabular-nums"
                              />
                              <select
                                value={draft.discountType}
                                onChange={(e) =>
                                  updateRowDraft(p, {
                                    discountType: e.target.value as NegotiationDiscountType,
                                  })
                                }
                                className="min-h-[38px] px-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                              >
                                <option value="fixed">৳</option>
                                <option value="percentage">%</option>
                              </select>
                            </div>
                          ) : (
                            <span className="text-slate-400">
                              {draft.mode === 'none' ? '০ (ছাড় নেই)' : 'গ্লোবাল অনুযায়ী'}
                            </span>
                          )}
                          {errMap?.negotiationMaxDiscount && (
                            <p className="text-[10.5px] text-rose-600 mt-0.5">
                              {errMap.negotiationMaxDiscount}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="number"
                            min={0}
                            disabled={draft.mode === 'none'}
                            value={draft.floorPrice}
                            onChange={(e) => updateRowDraft(p, { floorPrice: e.target.value })}
                            placeholder="ফ্লোর ৳"
                            className="w-24 min-h-[38px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs tabular-nums disabled:opacity-50"
                          />
                          {errMap?.negotiationFloorPrice && (
                            <p className="text-[10.5px] text-rose-600 mt-0.5">
                              {errMap.negotiationFloorPrice}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                          <span
                            className={`font-bold ${
                              draft.mode === 'none'
                                ? 'text-slate-500 dark:text-slate-400'
                                : 'text-[#EA580C] dark:text-orange-400'
                            }`}
                          >
                            {formatNegotiationTakaBn(previewRange.floorPrice)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            disabled={!isDirty || !onUpdateProduct || savingProdId === p.id}
                            onClick={() => void handleSaveRow(p)}
                            className="min-h-[36px] px-3 rounded-lg bg-[#EA580C] hover:bg-[#DC4A0F] disabled:bg-slate-200 disabled:dark:bg-slate-800 disabled:text-slate-400 text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-default"
                          >
                            {savingProdId === p.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            <span>সেভ</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List (no crush on 360px) */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredProducts.map((p) => {
                const draft = getRowDraft(p);
                const isDirty = Boolean(rowDrafts[p.id]);
                const errMap = rowErrors[p.id];
                const previewRange = computeProductNegotiationRange(
                  {
                    price: p.price,
                    negotiationMode: draft.mode,
                    negotiationDiscountType: draft.discountType,
                    negotiationMaxDiscount:
                      draft.maxDiscount.trim() === '' ? undefined : Number(draft.maxDiscount),
                    negotiationFloorPrice:
                      draft.floorPrice.trim() === '' ? undefined : Number(draft.floorPrice),
                  },
                  effectiveNegConfig
                );
                const thumb = Array.isArray(p.images) ? p.images[0] : '';
                return (
                  <div key={p.id} className="p-4 space-y-3">
                    <div className="flex items-center gap-3">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={p.banglaName || p.name}
                          className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center text-[10px] font-bold shrink-0">
                          KX
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                          {p.banglaName || p.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          দাম: {formatNegotiationTakaBn(p.price)} · ফ্লোর:{' '}
                          <strong className="text-[#EA580C]">
                            {formatNegotiationTakaBn(previewRange.floorPrice)}
                          </strong>
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={draft.mode}
                        onChange={(e) =>
                          updateRowDraft(p, { mode: e.target.value as ProductNegotiationMode })
                        }
                        className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                      >
                        <option value="global">গ্লোবাল</option>
                        <option value="none">ছাড় নেই</option>
                        <option value="custom">কাস্টম</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        disabled={draft.mode === 'none'}
                        value={draft.floorPrice}
                        onChange={(e) => updateRowDraft(p, { floorPrice: e.target.value })}
                        placeholder="ফ্লোর ৳ (ঐচ্ছিক)"
                        className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs tabular-nums disabled:opacity-50"
                      />
                    </div>
                    {draft.mode === 'custom' && (
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min={0}
                          value={draft.maxDiscount}
                          onChange={(e) => updateRowDraft(p, { maxDiscount: e.target.value })}
                          placeholder="সর্বোচ্চ ছাড়"
                          className="flex-1 min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs tabular-nums"
                        />
                        <select
                          value={draft.discountType}
                          onChange={(e) =>
                            updateRowDraft(p, {
                              discountType: e.target.value as NegotiationDiscountType,
                            })
                          }
                          className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                        >
                          <option value="fixed">৳</option>
                          <option value="percentage">%</option>
                        </select>
                      </div>
                    )}
                    {(errMap?.negotiationMaxDiscount || errMap?.negotiationFloorPrice) && (
                      <p className="text-[11px] text-rose-600">
                        {errMap.negotiationMaxDiscount || errMap.negotiationFloorPrice}
                      </p>
                    )}
                    {isDirty && onUpdateProduct && (
                      <button
                        type="button"
                        disabled={savingProdId === p.id}
                        onClick={() => void handleSaveRow(p)}
                        className="w-full min-h-[40px] rounded-xl bg-[#EA580C] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {savingProdId === p.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        <span>সেভ করুন</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* SECTION C — NEGOTIATION COUPON GENERATOR & LIST */}
      <section
        data-testid="negotiation-coupons-section"
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-[0_1px_4px_rgba(15,23,42,0.04)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] dark:bg-orange-950/60 border border-[#FED7AA] dark:border-orange-700/40 text-[#EA580C] flex items-center justify-center shrink-0">
            <Ticket className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
              দরদাম কুপন জেনারেটর ও তালিকা
            </h2>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
              প্রতিটি দরদাম কুপন একটি নির্দিষ্ট প্রোডাক্টে সীমাবদ্ধ; মেয়াদ শেষ হলে AI কখনো দেবে না
            </p>
          </div>
        </div>

        {/* Manual Test Generator */}
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/25 space-y-3.5">
          <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
            নতুন টেস্ট কুপন তৈরি করুন (প্রোডাক্ট-স্কোপ)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                প্রোডাক্ট
              </label>
              <select
                value={genProductId}
                onChange={(e) => setGenProductId(e.target.value)}
                data-testid="neg-gen-product-select"
                className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.banglaName || p.name} ({formatNegotiationTakaBn(p.price)})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                ছাড়ের পরিমাণ
              </label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={1}
                  data-testid="neg-gen-discount-input"
                  value={genDiscountValue}
                  onChange={(e) => setGenDiscountValue(e.target.value)}
                  placeholder={selectedGenRange ? `সর্বোচ্চ ${selectedGenRange.maxDiscountAmount}` : '0'}
                  className="flex-1 min-w-0 min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs tabular-nums"
                />
                <select
                  value={genDiscountType}
                  onChange={(e) => setGenDiscountType(e.target.value as NegotiationDiscountType)}
                  className="min-h-[40px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                >
                  <option value="fixed">৳</option>
                  <option value="percentage">%</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                কাস্টমার মোবাইল (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={genCustomerPhone}
                onChange={(e) => setGenCustomerPhone(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                কনভারসেশন রেফ (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={genConvId}
                onChange={(e) => setGenConvId(e.target.value)}
                placeholder="conv-id"
                className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={genSingleUse}
                  onChange={(e) => setGenSingleUse(e.target.checked)}
                  className="w-4 h-4 accent-[#EA580C]"
                />
                <span>একবার ব্যবহারযোগ্য</span>
              </label>
              {selectedGenRange && (
                <span className="tabular-nums">
                  ফ্লোর: <strong className="text-[#EA580C]">{formatNegotiationTakaBn(selectedGenRange.floorPrice)}</strong>{' '}
                  (সর্বোচ্চ ছাড়: {formatNegotiationTakaBn(selectedGenRange.maxDiscountAmount)})
                </span>
              )}
            </div>
            <button
              type="button"
              data-testid="neg-gen-coupon-btn"
              disabled={generatingCoupon || !onAddCoupon || !selectedGenProduct}
              onClick={() => void handleGenerateCoupon()}
              className="min-h-[40px] px-4 rounded-xl bg-[#EA580C] hover:bg-[#DC4A0F] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {generatingCoupon ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>কুপন তৈরি করুন</span>
            </button>
          </div>
          {genError && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{genError}</span>
            </p>
          )}
        </div>

        {/* Coupons List (Generated + Existing) */}
        <div className="p-5">
          {sortedCoupons.length === 0 ? (
            <p className="text-center text-xs text-slate-500 dark:text-slate-400 py-6">
              এখনো কোনো কুপন নেই।
            </p>
          ) : (
            <div className="space-y-2.5">
              {sortedCoupons.map((c) => {
                const expired = isCouponExpired(c);
                const consumed = isCouponConsumed(c, orders);
                const liveForAi = isCouponLiveForAi(c, orders);
                const statusBadge = consumed
                  ? { label: 'ব্যবহৃত', cls: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' }
                  : expired
                    ? { label: 'মেয়াদ শেষ', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800' }
                    : !c.isActive
                      ? { label: 'নিষ্ক্রিয়', cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' }
                      : { label: 'চালু', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' };

                const discountText =
                  c.discountType === 'fixed' || (typeof c.discountAmount === 'number' && c.discountAmount > 0 && c.discountType !== 'percentage')
                    ? formatNegotiationTakaBn(c.discountAmount ?? c.discountValue ?? 0)
                    : `${toBanglaDigits(c.discountPercent ?? c.discountValue ?? 0)}%`;
                const expiryStr = (c.expiresAt || c.validUntil || c.expiryDate || '').slice(0, 10);

                return (
                  <div
                    key={c.id}
                    data-testid={`neg-coupon-row-${c.code}`}
                    className="rounded-xl border border-slate-200/90 dark:border-slate-800 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs sm:text-sm font-bold text-[#0F766E] dark:text-teal-300 bg-[#0F766E]/10 dark:bg-teal-950/60 px-2.5 py-0.5 rounded-lg border border-[#0F766E]/20">
                          {c.code}
                        </span>
                        <button
                          type="button"
                          aria-label={`${c.code} কপি করুন`}
                          onClick={() => void handleCopyCode(c.code)}
                          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                        >
                          {copiedCode === c.code ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusBadge.cls}`}>
                          {statusBadge.label}
                        </span>
                        {!liveForAi && (
                          <span className="text-[10.5px] font-medium text-rose-600 dark:text-rose-400">
                            AI দেবে না
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                        ছাড়: <strong>{discountText}</strong>
                        {c.productName ? ` · প্রোডাক্ট: ${c.productName}` : ' · সব পণ্য (কার্ট)'}
                        {expiryStr ? ` · মেয়াদ: ${toBanglaDigits(expiryStr)}` : ''}
                        {c.usedOrderId ? ` · অর্ডার: ${c.usedOrderId}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {onUpdateCoupon && (
                        <>
                          {renewTargetId === c.id ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="date"
                                value={renewDateInput}
                                onChange={(e) => setRenewDateInput(e.target.value)}
                                className="min-h-[36px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => void handleRenewCoupon(c)}
                                className="min-h-[36px] px-2.5 rounded-lg bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                              >
                                সেভ
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenewTargetId(null)}
                                className="min-h-[36px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                              >
                                বাতিল
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setRenewTargetId(c.id);
                                const d = new Date(Date.now() + 7 * 86400_000);
                                setRenewDateInput(d.toISOString().slice(0, 10));
                              }}
                              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CalendarClock className="w-3.5 h-3.5" />
                              <span>মেয়াদ নবায়ন</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void handleToggleCouponActive(c)}
                            className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                              c.isActive
                                ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                            }`}
                          >
                            {c.isActive ? 'নিষ্ক্রিয়' : 'চালু করুন'}
                          </button>
                        </>
                      )}
                      {onDeleteCoupon && c.source?.startsWith('negotiation') && (
                        <button
                          type="button"
                          aria-label={`${c.code} মুছুন`}
                          onClick={() => void onDeleteCoupon(c.id)}
                          className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 hover:border-rose-200 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
