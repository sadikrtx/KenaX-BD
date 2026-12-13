import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type { Order, Product } from '../../types';
import {
  DEFAULT_SALES_POP_CONFIG,
  extractFirstNameOnly,
  extractSafeAreaOnly,
  formatMinutesAgoBn,
  formatRelativeTimeBn,
  isEligibleRealSalesPopOrder,
  parseOrderCreatedMs,
  sanitizeSalesPopConfig,
  type SalesPopConfig,
  type SalesPopCuratedEntry,
  type SalesPopPosition,
  type SalesPopSourceMode,
  type SalesPopTimeUnit,
} from '../../utils/salesPopEngine';
import {
  fetchAdminSalesPopConfig,
  saveAdminSalesPopConfig,
} from '../../lib/salesPopClient';
import { syncOrdersForOrderProtection } from '../../lib/orderProtectionClient';

interface AdminSalesPopProps {
  products: Product[];
  orders: Order[];
  onRecordAudit?: (
    action: string,
    module: string,
    targetId?: string,
    details?: string
  ) => void;
  embeddedInHub?: boolean;
}

const SOURCE_MODES: Array<{ id: SalesPopSourceMode; label: string }> = [
  { id: 'real', label: 'আসল অর্ডার' },
  { id: 'curated', label: 'সাজানো' },
  { id: 'both', label: 'দুটোই' },
];

const POSITIONS: Array<{ id: SalesPopPosition; label: string }> = [
  { id: 'bottom-left', label: 'নিচে বামে' },
  { id: 'bottom-right', label: 'নিচে ডানে' },
];

interface EntryFormState {
  id?: string;
  buyerName: string;
  area: string;
  productId: string;
}

export const AdminSalesPop: React.FC<AdminSalesPopProps> = ({
  products,
  orders,
  onRecordAudit,
  embeddedInHub = false,
}) => {
  const [rawConfig, setConfigState] = useState<SalesPopConfig>(() =>
    sanitizeSalesPopConfig(DEFAULT_SALES_POP_CONFIG)
  );
  const config = useMemo(() => sanitizeSalesPopConfig(rawConfig), [rawConfig]);
  const setConfig = useCallback(
    (
      next:
        | Partial<SalesPopConfig>
        | ((prev: SalesPopConfig) => Partial<SalesPopConfig>)
        | null
        | undefined
    ) => {
      setConfigState((prev) => {
        const resolved =
          typeof next === 'function' ? next(sanitizeSalesPopConfig(prev)) : next;
        return sanitizeSalesPopConfig(resolved);
      });
    },
    []
  );
  const localEligibleRealCount = useMemo(
    () => (orders || []).filter((o) => o && isEligibleRealSalesPopOrder(o)).length,
    [orders]
  );
  const [serverEligibleRealCount, setServerEligibleRealCount] = useState<number | null>(null);
  const eligibleRealCount =
    serverEligibleRealCount !== null ? serverEligibleRealCount : localEligibleRealCount;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  // Curated entry modal state
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [entryForm, setEntryForm] = useState<EntryFormState>({
    buyerName: '',
    area: '',
    productId: '',
  });
  const [entryFormError, setEntryFormError] = useState('');
  const [productSearch, setProductSearch] = useState('');

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 3200);
  }, []);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products || []) {
      if (p?.id) map.set(p.id, p);
    }
    return map;
  }, [products]);

  const selectableProducts = useMemo(() => {
    const list = (products || []).filter((p) => p && p.id && p.name);
    const q = productSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        String(p.sku || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  const loadConfig = useCallback(
    async (withOrderSync = false) => {
      setLoading(true);
      setErrorMsg('');
      try {
        if (withOrderSync && Array.isArray(orders) && orders.length > 0) {
          await syncOrdersForOrderProtection(orders).catch(() => {});
        }
        const data = await fetchAdminSalesPopConfig();
        setConfig(data?.config);
        if (data?.source === 'api') {
          setServerEligibleRealCount(Math.max(0, Number(data.eligibleRealOrdersCount || 0) || 0));
        } else {
          setServerEligibleRealCount(null);
        }
      } catch (err: any) {
        setConfig((prev) => prev);
        setServerEligibleRealCount(null);
        setErrorMsg(err?.message || 'তথ্য লোড করা যায়নি');
      } finally {
        setLoading(false);
      }
    },
    [orders, setConfig]
  );

  useEffect(() => {
    loadConfig(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders.length]);

  const persistConfig = async (
    nextConfig: SalesPopConfig,
    auditDetail: string,
    successToast: string
  ) => {
    setSaving(true);
    setErrorMsg('');
    try {
      const saved = await saveAdminSalesPopConfig(sanitizeSalesPopConfig(nextConfig));
      setConfig(saved?.config);
      if (saved?.source === 'api') {
        setServerEligibleRealCount(Math.max(0, Number(saved.eligibleRealOrdersCount || 0) || 0));
      } else {
        setServerEligibleRealCount(null);
      }
      onRecordAudit?.('ক্রয় নোটিফিকেশন আপডেট', 'Sales Pop', 'settings', auditDetail);
      showToast(successToast);
    } catch (err: any) {
      setErrorMsg(err?.message || 'সংরক্ষণ ব্যর্থ হয়েছে');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMaster = async () => {
    const next: SalesPopConfig = { ...config, enabled: !config.enabled };
    setConfig(next);
    await persistConfig(
      next,
      next.enabled ? 'ক্রয় নোটিফিকেশন চালু করা হয়েছে' : 'ক্রয় নোটিফিকেশন বন্ধ করা হয়েছে',
      next.enabled ? 'ক্রয় নোটিফিকেশন চালু হয়েছে' : 'ক্রয় নোটিফিকেশন বন্ধ হয়েছে'
    );
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (config.curatedMaxMinutes < config.curatedMinMinutes) {
      setErrorMsg('সর্বোচ্চ মিনিট অবশ্যই সর্বনিম্ন মিনিটের সমান বা বেশি হতে হবে।');
      return;
    }
    const modeLabel =
      SOURCE_MODES.find((m) => m.id === config.sourceMode)?.label || config.sourceMode;
    await persistConfig(
      config,
      `অবস্থা: ${config.enabled ? 'চালু' : 'বন্ধ'}, উৎস: ${modeLabel}`,
      'সেটিংস সংরক্ষিত হয়েছে'
    );
  };

  const handleOpenAddEntry = () => {
    setEntryForm({
      buyerName: '',
      area: 'ঢাকা',
      productId: products[0]?.id || '',
    });
    setProductSearch('');
    setEntryFormError('');
    setEntryModalOpen(true);
  };

  const handleOpenEditEntry = (entry: SalesPopCuratedEntry) => {
    setEntryForm({
      id: entry.id,
      buyerName: entry.buyerName,
      area: entry.area,
      productId: entry.productId,
    });
    setProductSearch('');
    setEntryFormError('');
    setEntryModalOpen(true);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = entryForm.buyerName.trim();
    const cleanArea = entryForm.area.trim();
    if (!cleanName) {
      setEntryFormError('ক্রেতার নাম লিখুন।');
      return;
    }
    if (!cleanArea) {
      setEntryFormError('এলাকা বা জেলার নাম লিখুন।');
      return;
    }
    if (!entryForm.productId) {
      setEntryFormError('একটি পণ্য নির্বাচন করুন।');
      return;
    }
    const prod = productMap.get(entryForm.productId);
    const prodImage =
      (prod && Array.isArray(prod.images) && prod.images[0]) || prod?.image || '';

    const nextEntry: SalesPopCuratedEntry = {
      id:
        entryForm.id ||
        `sp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      buyerName: cleanName,
      area: cleanArea,
      productId: entryForm.productId,
      productNameSnapshot: prod?.name || '',
      productImageSnapshot: prodImage,
      createdAt: new Date().toISOString(),
    };

    const nextEntries = entryForm.id
      ? (config?.entries || []).map((item) => (item.id === entryForm.id ? nextEntry : item))
      : [nextEntry, ...(config?.entries || [])];

    const nextConfig: SalesPopConfig = { ...config, entries: nextEntries };
    setEntryModalOpen(false);
    await persistConfig(
      nextConfig,
      entryForm.id
        ? `সাজানো এন্ট্রি সম্পাদনা: ${cleanName} (${cleanArea})`
        : `সাজানো এন্ট্রি যোগ: ${cleanName} (${cleanArea})`,
      entryForm.id ? 'এন্ট্রি আপডেট হয়েছে' : 'নতুন এন্ট্রি যোগ হয়েছে'
    );
  };

  const handleDeleteEntry = async (entry: SalesPopCuratedEntry) => {
    const nextEntries = (config?.entries || []).filter((e) => e.id !== entry.id);
    const nextConfig: SalesPopConfig = { ...config, entries: nextEntries };
    await persistConfig(
      nextConfig,
      `সাজানো এন্ট্রি মুছে ফেলা: ${entry.buyerName}`,
      'এন্ট্রি মুছে ফেলা হয়েছে'
    );
  };

  // Real-order-first sample preview (never uses fake static buyer placeholder when real orders exist)
  const newestRealOrderPreview = useMemo(() => {
    const eligible = (orders || [])
      .filter((o) => o && isEligibleRealSalesPopOrder(o))
      .map((o) => ({ order: o, ts: parseOrderCreatedMs(o) }))
      .sort((a, b) => b.ts - a.ts);

    for (const { order, ts } of eligible) {
      const firstItem = Array.isArray(order.items) ? order.items[0] : null;
      const pid = String(firstItem?.productId || '');
      const catalogProd = pid ? productMap.get(pid) : undefined;
      const productName =
        catalogProd?.name || String(firstItem?.productName || '').trim();
      if (!productName) continue;
      const productImage =
        (catalogProd && Array.isArray(catalogProd.images) && catalogProd.images[0]) ||
        catalogProd?.image ||
        String(firstItem?.productImage || firstItem?.image || '').trim();
      const buyerName = extractFirstNameOnly(order.customerName || order.deliveryName);
      if (!buyerName) continue;
      return {
        buyerName,
        area: extractSafeAreaOnly(order),
        productName,
        productImage,
        timeAgoBn: ts > 0 ? formatRelativeTimeBn(ts) : 'সম্প্রতি',
        isRealOrder: true,
      };
    }
    return null;
  }, [orders, productMap]);

  const previewSample = useMemo(() => {
    const firstEntry = (config?.entries || [])[0];
    const curatedSample = firstEntry
      ? (() => {
          const prod = productMap.get(firstEntry.productId);
          const img =
            (prod && Array.isArray(prod.images) && prod.images[0]) ||
            prod?.image ||
            firstEntry.productImageSnapshot ||
            '';
          return {
            buyerName: firstEntry.buyerName,
            area: firstEntry.area,
            productName: prod?.name || firstEntry.productNameSnapshot || 'পণ্যের নাম',
            productImage: img,
            timeAgoBn: formatMinutesAgoBn(config.curatedMinMinutes),
            isRealOrder: false,
          };
        })()
      : null;

    if (config.sourceMode === 'curated') {
      return curatedSample || newestRealOrderPreview;
    }
    if (config.sourceMode === 'both') {
      return newestRealOrderPreview || curatedSample;
    }
    return newestRealOrderPreview || curatedSample;
  }, [config?.entries, config.curatedMinMinutes, config.sourceMode, newestRealOrderPreview, productMap]);

  const showCuratedSection =
    config.sourceMode === 'curated' || config.sourceMode === 'both';

  return (
    <div className={`space-y-5 pb-8 ${embeddedInHub ? 'w-full' : 'max-w-5xl mx-auto'}`}>
      {/* Header */}
      {embeddedInHub ? (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight truncate">
              ক্রয় নোটিফিকেশন
            </h2>
          </div>

          <button
            type="button"
            onClick={() => loadConfig(true)}
            disabled={loading}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>রিফ্রেশ</span>
          </button>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              ক্রয় নোটিফিকেশন
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadConfig(true)}
              disabled={loading}
              className="h-10 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>রিফ্রেশ</span>
            </button>
          </div>
        </div>
      )}

      {/* Feedback */}
      {toastMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="p-1 hover:bg-red-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Master ON/OFF Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-sm sm:text-base font-bold text-slate-900">
            ক্রয় নোটিফিকেশন {config.enabled ? 'চালু' : 'বন্ধ'}
          </span>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={config.enabled}
          disabled={saving}
          onClick={handleToggleMaster}
          className={`relative inline-flex h-7 w-13 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
            config.enabled ? 'bg-emerald-600' : 'bg-slate-300'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
              config.enabled ? 'translate-x-7' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      <form onSubmit={handleSaveAll} className="space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Source Mode, Position & Timing */}
          <div className="lg:col-span-7 space-y-5">
            {/* Source Mode & Position Card */}
            <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-5">
              {/* Source Mode */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900">তথ্যের উৎস</h2>
                  <span className="text-xs font-medium text-slate-500">
                    আসল অর্ডার: {eligibleRealCount}টি
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {SOURCE_MODES.map((m) => {
                    const active = config.sourceMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setConfig((p) => ({ ...p, sourceMode: m.id }))}
                        className={`h-10 px-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                          active
                            ? 'border-[#8B0000] bg-[#8B0000]/5 text-[#8B0000]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{m.label}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Position */}
              <div className="space-y-2.5 pt-4 border-t border-slate-100">
                <h2 className="text-sm font-bold text-slate-900">ডেস্কটপ অবস্থান</h2>
                <div className="grid grid-cols-2 gap-2.5">
                  {POSITIONS.map((pos) => {
                    const active = config.position === pos.id;
                    return (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() => setConfig((p) => ({ ...p, position: pos.id }))}
                        className={`h-10 px-3 rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                          active
                            ? 'border-[#8B0000] bg-[#8B0000]/5 text-[#8B0000]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{pos.label}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Timing Controls Card */}
            <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4">
              <h2 className="text-sm font-bold text-slate-900">সময় নির্ধারণ</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    প্রথমবার দেখানোর বিলম্ব (সেকেন্ড)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={600}
                    value={config.initialDelaySeconds}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        initialDelaySeconds: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    প্রতিটি নোটিফিকেশন দেখানোর সময় (সেকেন্ড)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={120}
                    value={config.displayDurationSeconds}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        displayDurationSeconds: Math.max(
                          2,
                          parseInt(e.target.value || '2', 10) || 2
                        ),
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    একটির পর আরেকটির বিরতি
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={1}
                      max={3600}
                      value={config.gapBetweenValue}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          gapBetweenValue: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                        }))
                      }
                      className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000]"
                    />
                    <select
                      value={config.gapBetweenUnit}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          gapBetweenUnit: e.target.value as SalesPopTimeUnit,
                        }))
                      }
                      className="h-10 px-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-700 focus:outline-none focus:border-[#8B0000]"
                    >
                      <option value="seconds">সেকেন্ড</option>
                      <option value="minutes">মিনিট</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    × দিয়ে বন্ধ করলে আবার চালু হওয়ার বিরতি
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={config.snoozeAfterCloseValue}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          snoozeAfterCloseValue: Math.max(
                            1,
                            parseInt(e.target.value || '1', 10) || 1
                          ),
                        }))
                      }
                      className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000]"
                    />
                    <select
                      value={config.snoozeAfterCloseUnit}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          snoozeAfterCloseUnit: e.target.value as SalesPopTimeUnit,
                        }))
                      }
                      className="h-10 px-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-700 focus:outline-none focus:border-[#8B0000]"
                    >
                      <option value="seconds">সেকেন্ড</option>
                      <option value="minutes">মিনিট</option>
                    </select>
                  </div>
                </div>
              </div>

              {showCuratedSection && (
                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <div className="text-xs font-bold text-slate-800">
                    সাজানো এন্ট্রির সময়ের পরিসর (মিনিট আগে)
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        সর্বনিম্ন মিনিট
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={1440}
                        value={config.curatedMinMinutes}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            curatedMinMinutes: Math.max(
                              1,
                              parseInt(e.target.value || '1', 10) || 1
                            ),
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        সর্বোচ্চ মিনিট
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={4320}
                        value={config.curatedMaxMinutes}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            curatedMaxMinutes: Math.max(
                              1,
                              parseInt(e.target.value || '1', 10) || 1
                            ),
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000]"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 px-5 rounded-xl bg-[#8B0000] hover:bg-[#700000] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
                </button>
              </div>
            </section>
          </div>

          {/* Right Column: Live Card Preview */}
          <div className="lg:col-span-5">
            <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">প্রিভিউ</h2>
                <a
                  href="/?previewSalesPop=1"
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="sales-pop-storefront-preview-link"
                  className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F766E] inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>স্টোরফ্রন্টে প্রিভিউ</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              </div>

              <div className="rounded-xl bg-[#FAF6F0] border border-[#EDE7DD] p-5 flex items-center justify-center min-h-[140px]">
                {previewSample ? (
                  <div
                    data-testid="sales-pop-preview-card"
                    className="relative w-full max-w-[310px] flex items-center gap-3 p-2.5 pr-8 bg-white border border-[#EDE7DD] rounded-xl shadow-[0_8px_24px_-6px_rgba(27,27,27,0.14)]"
                  >
                    <div className="w-[52px] h-[52px] rounded-lg bg-[#FAF6F0] border border-[#EDE7DD] overflow-hidden shrink-0 flex items-center justify-center">
                      {previewSample.productImage ? (
                        <img
                          src={previewSample.productImage}
                          alt={previewSample.productName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ShoppingBag className="w-5 h-5 text-[#0E6B5C]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-[12.5px] font-bold text-[#1B1B1B] truncate">
                        {previewSample.buyerName}, {previewSample.area}
                      </div>
                      <div className="text-[12.5px] font-semibold text-[#0E6B5C] truncate">
                        {previewSample.productName}
                      </div>
                      <div className="text-[11px] font-medium text-[#5C5A57] truncate">
                        {previewSample.timeAgoBn} কিনেছেন
                      </div>
                    </div>
                    <span className="absolute top-2 right-2 text-[#7A756D]">
                      <X className="w-3.5 h-3.5" />
                    </span>
                  </div>
                ) : (
                  <div className="text-xs font-medium text-[#5C5A57] text-center">
                    প্রিভিউ দেখানোর মতো কোনো যোগ্য আসল অর্ডার এখনো নেই
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </form>

      {/* Curated Entries Management Section */}
      {showCuratedSection && (
        <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">
              সাজানো তালিকা ({(config?.entries || []).length})
            </h2>
            <button
              type="button"
              onClick={handleOpenAddEntry}
              className="h-9 px-3.5 rounded-xl bg-[#8B0000] hover:bg-[#700000] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>নতুন এন্ট্রি</span>
            </button>
          </div>

          <div className="p-4 sm:p-5">
            {(config?.entries || []).length === 0 ? (
              <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 space-y-3">
                <div className="text-sm font-semibold text-slate-700">
                  এখনো কোনো সাজানো এন্ট্রি যোগ করা হয়নি
                </div>
                <button
                  type="button"
                  onClick={handleOpenAddEntry}
                  className="h-10 px-4 rounded-xl bg-[#8B0000] hover:bg-[#700000] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>প্রথম এন্ট্রি যোগ করুন</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {(config?.entries || []).map((entry) => {
                  const prod = productMap.get(entry.productId);
                  const prodName = prod?.name || entry.productNameSnapshot || 'পণ্য';
                  const prodImg =
                    (prod && Array.isArray(prod.images) && prod.images[0]) ||
                    prod?.image ||
                    entry.productImageSnapshot ||
                    '';
                  return (
                    <div
                      key={entry.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                          {prodImg ? (
                            <img
                              src={prodImg}
                              alt={prodName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ShoppingBag className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 truncate">
                            {entry.buyerName}, {entry.area}
                          </div>
                          <div className="text-xs font-medium text-slate-600 truncate">
                            {prodName}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenEditEntry(entry)}
                          className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>সম্পাদনা</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteEntry(entry)}
                          className="h-9 w-9 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-600 inline-flex items-center justify-center cursor-pointer"
                          aria-label="মুছে ফেলুন"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ADD / EDIT CURATED ENTRY MODAL */}
      {entryModalOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-slate-950/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {entryForm.id ? 'এন্ট্রি সম্পাদনা' : 'নতুন সাজানো এন্ট্রি'}
              </h3>
              <button
                type="button"
                onClick={() => setEntryModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ক্রেতার নাম *
                  </label>
                  <input
                    type="text"
                    value={entryForm.buyerName}
                    onChange={(e) =>
                      setEntryForm((p) => ({ ...p, buyerName: e.target.value }))
                    }
                    placeholder="যেমন: তানভীর"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#8B0000]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    এলাকা / জেলা *
                  </label>
                  <input
                    type="text"
                    value={entryForm.area}
                    onChange={(e) =>
                      setEntryForm((p) => ({ ...p, area: e.target.value }))
                    }
                    placeholder="যেমন: ঢাকা"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#8B0000]"
                  />
                </div>
              </div>

              {/* Real Product Picker */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  পণ্য নির্বাচন করুন *
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="পণ্যের নাম দিয়ে খুঁজুন"
                    className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#8B0000]"
                  />
                </div>

                <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {selectableProducts.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">
                      কোনো পণ্য পাওয়া যায়নি
                    </div>
                  ) : (
                    selectableProducts.slice(0, 60).map((prod) => {
                      const selected = entryForm.productId === prod.id;
                      const thumb =
                        (Array.isArray(prod.images) && prod.images[0]) ||
                        prod.image ||
                        '';
                      return (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() =>
                            setEntryForm((p) => ({ ...p, productId: prod.id }))
                          }
                          className={`w-full p-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                            selected ? 'bg-[#8B0000]/5' : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={prod.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <ShoppingBag className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                              {prod.name}
                            </div>
                          </div>
                          {selected && (
                            <Check className="w-4 h-4 text-[#8B0000] shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {entryFormError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                  {entryFormError}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEntryModalOpen(false)}
                  className="h-10 px-4 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 px-5 rounded-xl bg-[#8B0000] hover:bg-[#700000] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminSalesPop;
