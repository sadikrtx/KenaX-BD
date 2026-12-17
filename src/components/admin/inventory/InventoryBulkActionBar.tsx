import React, { useMemo, useState } from 'react';
import {
  X,
  SlidersHorizontal,
  ShieldCheck,
  Ban,
  CalendarClock,
  FolderTree,
  Building2,
  Download,
  Printer,
  Check,
  Search,
} from 'lucide-react';
import type { Category, Product } from '../../../types';
import {
  EnrichedInventoryRow,
  UnifiedSupplierOption,
  formatInvNumber,
  formatStockChangeSummary,
  getEffectivePhysicalStock,
} from '../../../utils/inventoryEngine';
import {
  BulkStockAdjustMode,
  InventoryBulkExecutionPayload,
  buildBulkCategoryUpdates,
  buildBulkManualStockOutUpdates,
  buildBulkPreOrderUpdates,
  buildBulkStockAdjustUpdates,
  buildBulkSupplierUpdates,
  buildBulkVerifyUpdates,
  computeBulkAdjustedStock,
} from './inventoryBulkEngine';

export type BulkActionModalKind =
  | null
  | 'adjust'
  | 'verify'
  | 'stock_out'
  | 'pre_order'
  | 'category'
  | 'supplier';

interface InventoryBulkActionBarProps {
  selectedRows: EnrichedInventoryRow[];
  categories: Category[];
  existingCategoryNames: string[];
  suppliers: UnifiedSupplierOption[];
  staffName: string;
  isBn: boolean;
  onClearSelection: () => void;
  onExportSelectedCsv: () => void;
  onPrintSelectedSheet: () => void;
  onExecuteBulk: (payload: InventoryBulkExecutionPayload) => Promise<void>;
}

/**
 * Sticky Bulk Action Bar (Desktop bottom floating + Mobile 375px thumb-friendly bottom bar)
 * with confirmation modals & summary previews for all 7 inventory bulk actions.
 */
export const InventoryBulkActionBar: React.FC<InventoryBulkActionBarProps> = ({
  selectedRows,
  categories,
  existingCategoryNames,
  suppliers,
  staffName,
  isBn,
  onClearSelection,
  onExportSelectedCsv,
  onPrintSelectedSheet,
  onExecuteBulk,
}) => {
  const [activeModal, setActiveModal] = useState<BulkActionModalKind>(null);
  const [submitting, setSubmitting] = useState(false);

  // Modal 1: Bulk Stock Adjust state
  const [adjustMode, setAdjustMode] = useState<BulkStockAdjustMode>('add');
  const [adjustAmount, setAdjustAmount] = useState<string>('10');
  const [adjustReason, setAdjustReason] = useState<string>('');

  // Modal 2: Bulk Verify state
  const [verifyOverrides, setVerifyOverrides] = useState<Record<string, string>>({});
  const [verifyReason, setVerifyReason] = useState<string>('');

  // Modal 3: Bulk Manual Stock-Out state
  const [stockOutTarget, setStockOutTarget] = useState<boolean>(true);
  const [stockOutReason, setStockOutReason] = useState<string>('');

  // Modal 4: Bulk Pre-Order state
  const [preOrderTarget, setPreOrderTarget] = useState<boolean>(true);
  const [preOrderDate, setPreOrderDate] = useState<string>('');
  const [preOrderReason, setPreOrderReason] = useState<string>('');

  // Modal 5a: Bulk Category state
  const [targetCategory, setTargetCategory] = useState<string>('');
  const [categoryReason, setCategoryReason] = useState<string>('');

  // Modal 5b: Bulk Supplier state
  const [supplierSearch, setSupplierSearch] = useState<string>('');
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');
  const [supplierReason, setSupplierReason] = useState<string>('');

  const selectedProducts: Product[] = useMemo(
    () => selectedRows.map((r) => r.product),
    [selectedRows]
  );

  const allCategoryOptions = useMemo(() => {
    const map = new Map<string, { name: string; slug?: string }>();
    categories.forEach((c) => {
      if (c?.name?.trim()) {
        map.set(c.name.trim().toLowerCase(), { name: c.name.trim(), slug: c.slug });
      }
    });
    existingCategoryNames.forEach((name) => {
      const clean = name.trim();
      if (clean && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), { name: clean });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [categories, existingCategoryNames]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) || (s.phone || '').toLowerCase().includes(q)
    );
  }, [suppliers, supplierSearch]);

  if (selectedRows.length === 0) return null;

  const openModal = (kind: Exclude<BulkActionModalKind, null>) => {
    setSubmitting(false);
    if (kind === 'adjust') {
      setAdjustMode('add');
      setAdjustAmount('10');
      setAdjustReason(isBn ? 'বাল্ক স্টক সমন্বয়' : 'Bulk stock adjustment');
    } else if (kind === 'verify') {
      const prefilled: Record<string, string> = {};
      selectedProducts.forEach((p) => {
        prefilled[p.id] = String(getEffectivePhysicalStock(p));
      });
      setVerifyOverrides(prefilled);
      setVerifyReason(isBn ? 'বাল্ক স্টক যাচাই নিশ্চিতকরণ' : 'Bulk stock verification confirmed');
    } else if (kind === 'stock_out') {
      setStockOutTarget(true);
      setStockOutReason('');
    } else if (kind === 'pre_order') {
      setPreOrderTarget(true);
      setPreOrderDate('');
      setPreOrderReason('');
    } else if (kind === 'category') {
      setTargetCategory(allCategoryOptions[0]?.name || '');
      setCategoryReason('');
    } else if (kind === 'supplier') {
      setSupplierSearch('');
      setSelectedSupplierId(suppliers[0]?.id || '__own__');
      setSupplierReason('');
    }
    setActiveModal(kind);
  };

  const closeModal = () => {
    if (submitting) return;
    setActiveModal(null);
  };

  const handleConfirmModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModal || selectedProducts.length === 0) return;

    const nowISO = new Date().toISOString();
    let payload: InventoryBulkExecutionPayload | null = null;

    if (activeModal === 'adjust') {
      const parsedAmount = Math.max(0, Math.round(Number(adjustAmount) || 0));
      const items = buildBulkStockAdjustUpdates(
        selectedProducts,
        adjustMode,
        parsedAmount,
        adjustReason,
        staffName,
        nowISO
      );
      const modeText =
        adjustMode === 'set'
          ? isBn
            ? `স্টক সেট (${formatInvNumber(parsedAmount, true)})`
            : `Set stock (${parsedAmount})`
          : adjustMode === 'add'
          ? isBn
            ? `স্টক যোগ (+${formatInvNumber(parsedAmount, true)})`
            : `Add stock (+${parsedAmount})`
          : isBn
          ? `স্টক বিয়োগ (-${formatInvNumber(parsedAmount, true)})`
          : `Subtract stock (-${parsedAmount})`;
      payload = {
        actionLabel: `${modeText} (${formatInvNumber(items.length, isBn)})`,
        auditAction: 'Bulk Stock Adjusted',
        items,
      };
    } else if (activeModal === 'verify') {
      const numericOverrides: Record<string, number | undefined> = {};
      selectedProducts.forEach((p) => {
        const raw = verifyOverrides[p.id];
        if (raw !== undefined && raw.trim() !== '') {
          const n = Number(raw);
          if (Number.isFinite(n) && n >= 0) {
            numericOverrides[p.id] = Math.round(n);
          }
        }
      });
      const items = buildBulkVerifyUpdates(
        selectedProducts,
        numericOverrides,
        verifyReason,
        staffName,
        nowISO
      );
      payload = {
        actionLabel: isBn
          ? `বাল্ক স্টক যাচাই (${formatInvNumber(items.length, true)}টি)`
          : `Bulk Stock Verify (${items.length})`,
        auditAction: 'Bulk Stock Verified',
        items,
      };
    } else if (activeModal === 'stock_out') {
      const items = buildBulkManualStockOutUpdates(
        selectedProducts,
        stockOutTarget,
        stockOutReason,
        nowISO
      );
      payload = {
        actionLabel: stockOutTarget
          ? isBn
            ? `বাল্ক স্টক আউট চালু (${formatInvNumber(items.length, true)}টি)`
            : `Bulk Stock-Out ON (${items.length})`
          : isBn
          ? `বাল্ক স্টক আউট বন্ধ (${formatInvNumber(items.length, true)}টি)`
          : `Bulk Stock-Out OFF (${items.length})`,
        auditAction: 'Bulk Stock-Out Updated',
        items,
      };
    } else if (activeModal === 'pre_order') {
      const items = buildBulkPreOrderUpdates(
        selectedProducts,
        preOrderTarget,
        preOrderDate,
        preOrderReason,
        nowISO
      );
      payload = {
        actionLabel: preOrderTarget
          ? isBn
            ? `বাল্ক প্রি-অর্ডার চালু (${formatInvNumber(items.length, true)}টি)`
            : `Bulk Pre-Order ON (${items.length})`
          : isBn
          ? `বাল্ক প্রি-অর্ডার বন্ধ (${formatInvNumber(items.length, true)}টি)`
          : `Bulk Pre-Order OFF (${items.length})`,
        auditAction: 'Bulk Pre-Order Updated',
        items,
      };
    } else if (activeModal === 'category') {
      if (!targetCategory.trim()) return;
      const catMeta = allCategoryOptions.find((c) => c.name === targetCategory.trim());
      const items = buildBulkCategoryUpdates(
        selectedProducts,
        targetCategory.trim(),
        catMeta?.slug,
        categoryReason,
        nowISO
      );
      payload = {
        actionLabel: isBn
          ? `ক্যাটাগরি পরিবর্তন → ${targetCategory.trim()} (${formatInvNumber(items.length, true)}টি)`
          : `Category → ${targetCategory.trim()} (${items.length})`,
        auditAction: 'Bulk Category Changed',
        items,
      };
    } else if (activeModal === 'supplier') {
      const matched =
        selectedSupplierId === '__own__'
          ? null
          : suppliers.find((s) => s.id === selectedSupplierId) || null;
      const items = buildBulkSupplierUpdates(
        selectedProducts,
        matched ? { id: matched.id, name: matched.name, source: matched.source } : null,
        supplierReason,
        nowISO
      );
      payload = {
        actionLabel: matched
          ? isBn
            ? `সাপ্লায়ার → ${matched.name} (${formatInvNumber(items.length, true)}টি)`
            : `Supplier → ${matched.name} (${items.length})`
          : isBn
          ? `নিজস্ব স্টক নির্ধারণ (${formatInvNumber(items.length, true)}টি)`
          : `Assigned Own Stock (${items.length})`,
        auditAction: 'Bulk Supplier Assigned',
        items,
      };
    }

    if (!payload) return;
    setSubmitting(true);
    try {
      await onExecuteBulk(payload);
      setActiveModal(null);
    } finally {
      setSubmitting(false);
    }
  };

  const countText = isBn
    ? `${formatInvNumber(selectedRows.length, true)}টি নির্বাচিত`
    : `${selectedRows.length} selected`;

  return (
    <>
      {/* Sticky / Fixed Bulk Action Bar (Desktop centered floating + Mobile 375px thumb-friendly bottom bar) */}
      <div
        data-testid="inventory-bulk-action-bar"
        className="fixed inset-x-0 bottom-0 md:inset-x-auto md:bottom-5 md:left-1/2 md:-translate-x-1/2 z-40 print:hidden"
      >
        <div className="bg-slate-900/95 dark:bg-slate-900 text-white border-t md:border border-slate-700/80 md:rounded-2xl shadow-2xl px-3 py-2.5 md:px-3.5 md:py-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] md:pb-2.5 max-w-full md:max-w-[calc(100vw-2rem)]">
          {/* Mobile top strip: selected count + clear */}
          <div className="flex items-center justify-between gap-2 mb-2 md:hidden">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-2.5 py-1 text-xs font-extrabold text-white">
              <Check className="h-3.5 w-3.5" />
              <span>{countText}</span>
            </span>
            <button
              type="button"
              onClick={onClearSelection}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>{isBn ? 'নির্বাচন বাতিল' : 'Clear'}</span>
            </button>
          </div>

          {/* Action buttons row (scrollable on 375px mobile, crisp inline on desktop) */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 md:pb-0">
            {/* Desktop selected count */}
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-3 py-1.5 text-xs font-extrabold text-white whitespace-nowrap shrink-0">
              <Check className="h-3.5 w-3.5" />
              <span>{countText}</span>
            </span>

            <span className="hidden md:block h-5 w-px bg-slate-700 mx-0.5 shrink-0" />

            {/* 1. Bulk Stock Adjust */}
            <button
              type="button"
              onClick={() => openModal('adjust')}
              className="min-h-[38px] md:min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] active:scale-[0.98] px-3 py-1.5 text-xs font-bold text-white transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{isBn ? 'স্টক সমন্বয়' : 'Adjust Stock'}</span>
            </button>

            {/* 2. Bulk Stock Verify */}
            <button
              type="button"
              onClick={() => openModal('verify')}
              className="min-h-[38px] md:min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-[#F2A007] hover:bg-[#D98E04] active:scale-[0.98] px-3 py-1.5 text-xs font-bold text-slate-950 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{isBn ? 'স্টক যাচাই' : 'Verify Stock'}</span>
            </button>

            {/* 3. Bulk Stock-Out ON/OFF */}
            <button
              type="button"
              onClick={() => openModal('stock_out')}
              className="min-h-[38px] md:min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Ban className="h-3.5 w-3.5 text-rose-400" />
              <span>{isBn ? 'স্টক আউট' : 'Stock-Out'}</span>
            </button>

            {/* 4. Bulk Pre-Order ON/OFF */}
            <button
              type="button"
              onClick={() => openModal('pre_order')}
              className="min-h-[38px] md:min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <CalendarClock className="h-3.5 w-3.5 text-amber-400" />
              <span>{isBn ? 'প্রি-অর্ডার' : 'Pre-Order'}</span>
            </button>

            {/* 5a. Bulk Category */}
            <button
              type="button"
              onClick={() => openModal('category')}
              className="min-h-[38px] md:min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FolderTree className="h-3.5 w-3.5 text-teal-400" />
              <span>{isBn ? 'ক্যাটাগরি' : 'Category'}</span>
            </button>

            {/* 5b. Bulk Supplier */}
            <button
              type="button"
              onClick={() => openModal('supplier')}
              className="min-h-[38px] md:min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Building2 className="h-3.5 w-3.5 text-teal-400" />
              <span>{isBn ? 'সাপ্লায়ার' : 'Supplier'}</span>
            </button>

            {/* 6a. Export Selected CSV */}
            <button
              type="button"
              onClick={onExportSelectedCsv}
              className="min-h-[38px] md:min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              <span>{isBn ? 'CSV' : 'CSV'}</span>
            </button>

            {/* 6b. Print Selected Stock Sheet */}
            <button
              type="button"
              onClick={onPrintSelectedSheet}
              className="min-h-[38px] md:min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5 text-slate-300" />
              <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
            </button>

            {/* 7. Desktop Clear Selection */}
            <button
              type="button"
              onClick={onClearSelection}
              title={isBn ? 'নির্বাচন বাতিল' : 'Clear selection'}
              aria-label={isBn ? 'নির্বাচন বাতিল' : 'Clear selection'}
              className="hidden md:inline-flex h-[34px] w-[34px] items-center justify-center rounded-xl bg-slate-800 hover:bg-rose-600/80 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0 ml-0.5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation Modal for Active Bulk Action */}
      {activeModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-[1px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-[#E5DEC9] dark:border-slate-800 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
          >
            {/* Mobile drag handle */}
            <div className="flex justify-center pt-2.5 pb-1 sm:hidden bg-[#FFF9EC] dark:bg-slate-800/60">
              <div className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-600" />
            </div>

            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 border-b border-[#E5DEC9] dark:border-slate-800 bg-[#FFF9EC] dark:bg-slate-800/50">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {activeModal === 'adjust'
                    ? isBn
                      ? 'বাল্ক স্টক সমন্বয়'
                      : 'Bulk Stock Adjustment'
                    : activeModal === 'verify'
                    ? isBn
                      ? 'বাল্ক স্টক যাচাই নিশ্চিতকরণ'
                      : 'Bulk Stock Verification'
                    : activeModal === 'stock_out'
                    ? isBn
                      ? 'বাল্ক স্টক আউট সেটিংস'
                      : 'Bulk Stock-Out Toggle'
                    : activeModal === 'pre_order'
                    ? isBn
                      ? 'বাল্ক প্রি-অর্ডার সেটিংস'
                      : 'Bulk Pre-Order Toggle'
                    : activeModal === 'category'
                    ? isBn
                      ? 'বাল্ক ক্যাটাগরি পরিবর্তন'
                      : 'Bulk Category Change'
                    : isBn
                    ? 'বাল্ক সাপ্লায়ার নির্ধারণ'
                    : 'Bulk Supplier Assignment'}
                </h3>
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  {isBn
                    ? `${formatInvNumber(selectedRows.length, true)}টি নির্বাচিত পণ্যে প্রয়োগ হবে`
                    : `Applies to ${selectedRows.length} selected products`}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmModal} className="flex flex-1 flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-4">
                {/* 1. Bulk Stock Adjust */}
                {activeModal === 'adjust' && (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'set', bn: 'নির্দিষ্ট সেট', en: 'Set Exact' },
                          { id: 'add', bn: 'যোগ করুন (+)', en: 'Add (+)' },
                          { id: 'subtract', bn: 'বিয়োগ (-)', en: 'Subtract (-)' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setAdjustMode(opt.id)}
                          className={`h-10 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                            adjustMode === opt.id
                              ? 'border-[#0F766E] bg-[#0F766E] text-white shadow-xs'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {isBn ? opt.bn : opt.en}
                        </button>
                      ))}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                        {adjustMode === 'set'
                          ? isBn
                            ? 'নতুন চূড়ান্ত স্টক সংখ্যা'
                            : 'Final Stock Quantity'
                          : adjustMode === 'add'
                          ? isBn
                            ? 'কত ইউনিট যোগ হবে'
                            : 'Units to Add'
                          : isBn
                          ? 'কত ইউনিট বিয়োগ হবে'
                          : 'Units to Subtract'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={adjustAmount}
                        onChange={(e) => setAdjustAmount(e.target.value)}
                        className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 font-mono text-base font-bold text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                        {isBn ? 'কারণ / নোট' : 'Reason / Note'}
                      </label>
                      <input
                        type="text"
                        required
                        value={adjustReason}
                        onChange={(e) => setAdjustReason(e.target.value)}
                        placeholder={isBn ? 'যেমন: নতুন লট রিসিভ' : 'e.g. New shipment received'}
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                      />
                    </div>

                    {/* Preview Summary */}
                    <div className="rounded-xl border border-[#E5DEC9] dark:border-slate-800 bg-[#FFF9EC]/60 dark:bg-slate-800/40 p-3 space-y-1.5">
                      <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        {isBn ? 'পরিবর্তনের সারসংক্ষেপ:' : 'Summary Preview:'}
                      </div>
                      <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                        {selectedProducts.slice(0, 12).map((p) => {
                          const cur = getEffectivePhysicalStock(p);
                          const next = computeBulkAdjustedStock(
                            cur,
                            adjustMode,
                            Math.max(0, Math.round(Number(adjustAmount) || 0))
                          );
                          return (
                            <div
                              key={p.id}
                              className="flex flex-wrap items-center justify-between gap-1 text-[11px] border-b border-slate-200/60 dark:border-slate-700/60 last:border-b-0 pb-1 last:pb-0"
                            >
                              <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[190px]">
                                {p.name}
                              </span>
                              <span className="font-mono font-bold text-[#0F766E] dark:text-teal-400">
                                {formatStockChangeSummary(cur, next, isBn)}
                              </span>
                            </div>
                          );
                        })}
                        {selectedProducts.length > 12 && (
                          <div className="text-[11px] text-slate-500 font-semibold">
                            {isBn
                              ? `... এবং আরও ${formatInvNumber(selectedProducts.length - 12, true)}টি পণ্য`
                              : `... and ${selectedProducts.length - 12} more products`}
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}

                {/* 2. Bulk Verify */}
                {activeModal === 'verify' && (
                  <>
                    <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-[#FEF7E6] dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-200 font-medium">
                      {isBn
                        ? 'বর্তমান সংখ্যা অপরিবর্তিত রেখেই যাচাই নিশ্চিত করতে পারবেন, অথবা প্রয়োজন হলে যেকোনো পণ্যের সঠিক সংখ্যা (যেমন ৯৯৯, ২০০০, ২০০০০) লিখে দিন।'
                        : 'Confirm as-is to mark verified without changing quantities, or edit any product count below before confirming.'}
                    </div>

                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {selectedProducts.map((p) => {
                        const cur = getEffectivePhysicalStock(p);
                        const rawVal = verifyOverrides[p.id] ?? String(cur);
                        const parsed =
                          rawVal.trim() === '' ? cur : Math.max(0, Math.round(Number(rawVal) || 0));
                        return (
                          <div
                            key={p.id}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 p-2.5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                  {p.name}
                                </div>
                                <div className="text-[10.5px] font-mono text-slate-500">
                                  #{p.sku}
                                </div>
                              </div>
                              <input
                                type="number"
                                min={0}
                                value={rawVal}
                                onChange={(e) =>
                                  setVerifyOverrides((prev) => ({
                                    ...prev,
                                    [p.id]: e.target.value,
                                  }))
                                }
                                className="w-28 h-9 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 text-right font-mono text-sm font-bold text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                              />
                            </div>
                            <div className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                              {formatStockChangeSummary(cur, parsed, isBn)}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        {isBn ? 'কারণ / নোট' : 'Reason / Note'}
                      </label>
                      <input
                        type="text"
                        value={verifyReason}
                        onChange={(e) => setVerifyReason(e.target.value)}
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                      />
                    </div>
                  </>
                )}

                {/* 3. Bulk Stock-Out ON/OFF */}
                {activeModal === 'stock_out' && (
                  <>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setStockOutTarget(true)}
                        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                          stockOutTarget
                            ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 ring-1 ring-rose-500/30'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold">
                          {isBn ? 'স্টক আউট চালু (ON)' : 'Stock-Out ON'}
                        </div>
                        <div className="mt-0.5 text-[11px] opacity-80">
                          {isBn ? 'স্টোরে স্টক আউট দেখাবে' : 'Marks unavailable on store'}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setStockOutTarget(false)}
                        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                          !stockOutTarget
                            ? 'border-[#0F766E] bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-200 ring-1 ring-[#0F766E]/30'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold">
                          {isBn ? 'স্টক আউট বন্ধ (OFF)' : 'Stock-Out OFF'}
                        </div>
                        <div className="mt-0.5 text-[11px] opacity-80">
                          {isBn ? 'স্টোরে আবার ইন স্টক হবে' : 'Restores In Stock on store'}
                        </div>
                      </button>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        {isBn ? 'কারণ / নোট (ঐচ্ছিক)' : 'Reason / Note (Optional)'}
                      </label>
                      <input
                        type="text"
                        value={stockOutReason}
                        onChange={(e) => setStockOutReason(e.target.value)}
                        placeholder={
                          isBn ? 'যেমন: সাপ্লায়ার স্টক শেষ' : 'e.g. Temporarily out from supplier'
                        }
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                      />
                    </div>
                  </>
                )}

                {/* 4. Bulk Pre-Order ON/OFF */}
                {activeModal === 'pre_order' && (
                  <>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setPreOrderTarget(true)}
                        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                          preOrderTarget
                            ? 'border-[#F2A007] bg-[#FEF7E6] dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 ring-1 ring-[#F2A007]/40'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold">
                          {isBn ? 'প্রি-অর্ডার চালু (ON)' : 'Pre-Order ON'}
                        </div>
                        <div className="mt-0.5 text-[11px] opacity-80">
                          {isBn ? 'ক্রেতা প্রি-অর্ডার করতে পারবে' : 'Enable pre-order badge & flow'}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPreOrderTarget(false)}
                        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                          !preOrderTarget
                            ? 'border-[#0F766E] bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-200 ring-1 ring-[#0F766E]/30'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold">
                          {isBn ? 'প্রি-অর্ডার বন্ধ (OFF)' : 'Pre-Order OFF'}
                        </div>
                        <div className="mt-0.5 text-[11px] opacity-80">
                          {isBn ? 'সাধারণ পণ্যে ফিরিয়ে আনবে' : 'Switch back to regular stock'}
                        </div>
                      </button>
                    </div>

                    {preOrderTarget && (
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                          {isBn
                            ? 'সম্ভাব্য ডেলিভারি / রিলিজ তারিখ (ঐচ্ছিক)'
                            : 'Expected Release / Delivery Date (Optional)'}
                        </label>
                        <input
                          type="date"
                          value={preOrderDate}
                          onChange={(e) => setPreOrderDate(e.target.value)}
                          className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        {isBn ? 'কারণ / নোট (ঐচ্ছিক)' : 'Reason / Note (Optional)'}
                      </label>
                      <input
                        type="text"
                        value={preOrderReason}
                        onChange={(e) => setPreOrderReason(e.target.value)}
                        placeholder={
                          isBn ? 'যেমন: ঈদ কালেকশন প্রি-অর্ডার' : 'e.g. Seasonal pre-order batch'
                        }
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                      />
                    </div>
                  </>
                )}

                {/* 5a. Bulk Category */}
                {activeModal === 'category' && (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                        {isBn ? 'নতুন ক্যাটাগরি নির্বাচন করুন' : 'Select Target Category'}
                      </label>
                      <select
                        value={targetCategory}
                        onChange={(e) => setTargetCategory(e.target.value)}
                        required
                        className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                      >
                        {allCategoryOptions.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        {isBn ? 'কারণ / নোট (ঐচ্ছিক)' : 'Reason / Note (Optional)'}
                      </label>
                      <input
                        type="text"
                        value={categoryReason}
                        onChange={(e) => setCategoryReason(e.target.value)}
                        placeholder={
                          isBn ? 'যেমন: ক্যাটাগরি পুনর্বিন্যাস' : 'e.g. Catalog reorganization'
                        }
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                      />
                    </div>
                  </>
                )}

                {/* 5b. Bulk Supplier */}
                {activeModal === 'supplier' && (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                        {isBn ? 'সাপ্লায়ার খুঁজুন ও নির্বাচন করুন' : 'Search & Select Supplier'}
                      </label>
                      <div className="relative mb-2">
                        <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={supplierSearch}
                          onChange={(e) => setSupplierSearch(e.target.value)}
                          placeholder={isBn ? 'সাপ্লায়ারের নাম বা ফোন...' : 'Search name or phone...'}
                          className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-3 text-xs text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                        />
                      </div>

                      <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                        <button
                          type="button"
                          onClick={() => setSelectedSupplierId('__own__')}
                          className={`w-full flex items-center justify-between px-3 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                            selectedSupplierId === '__own__'
                              ? 'bg-[#0F766E]/10 text-[#0F766E] dark:text-teal-300 font-bold'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <span>{isBn ? 'নিজস্ব স্টক (সাপ্লায়ার নেই)' : 'Own Stock (No Supplier)'}</span>
                          {selectedSupplierId === '__own__' && <Check className="h-4 w-4" />}
                        </button>
                        {filteredSuppliers.map((sup) => {
                          const active = selectedSupplierId === sup.id;
                          return (
                            <button
                              key={sup.id}
                              type="button"
                              onClick={() => setSelectedSupplierId(sup.id)}
                              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#0F766E]/10 text-[#0F766E] dark:text-teal-300 font-bold'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="truncate font-semibold">{sup.name}</div>
                                {sup.phone && (
                                  <div className="text-[10.5px] font-mono text-slate-500">
                                    {sup.phone}
                                  </div>
                                )}
                              </div>
                              {active && <Check className="h-4 w-4 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        {isBn ? 'কারণ / নোট (ঐচ্ছিক)' : 'Reason / Note (Optional)'}
                      </label>
                      <input
                        type="text"
                        value={supplierReason}
                        onChange={(e) => setSupplierReason(e.target.value)}
                        placeholder={
                          isBn ? 'যেমন: নতুন সাপ্লায়ার যুক্ত' : 'e.g. Updated primary supplier'
                        }
                        className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white focus:border-[#0F766E] focus:outline-hidden"
                      />
                    </div>
                  </>
                )}

                {/* Confirmation note */}
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {isBn
                    ? `প্রতিটি পরিবর্তনের স্টক ইতিহাস (${staffName}) এবং কারণসহ সংরক্ষিত হবে।`
                    : `Every product change will be recorded in Stock History with user (${staffName}) and reason.`}
                </p>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 px-4 py-3 sm:px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={submitting}
                  className="h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`h-10 inline-flex items-center gap-1.5 rounded-xl px-4 text-xs font-bold shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 ${
                    activeModal === 'verify'
                      ? 'bg-[#F2A007] hover:bg-[#D98E04] text-slate-950'
                      : 'bg-[#0F766E] hover:bg-[#0B5D57] text-white'
                  }`}
                >
                  <Check className="h-4 w-4" />
                  <span>
                    {submitting
                      ? isBn
                        ? 'প্রয়োগ হচ্ছে...'
                        : 'Applying...'
                      : activeModal === 'verify'
                      ? isBn
                        ? `সব যাচাই নিশ্চিত করুন (${formatInvNumber(selectedRows.length, true)})`
                        : `Confirm Verify (${selectedRows.length})`
                      : isBn
                      ? `নিশ্চিত করুন (${formatInvNumber(selectedRows.length, true)})`
                      : `Apply to ${selectedRows.length}`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
