import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Store,
  Plus,
  Search,
  MapPin,
  Phone,
  Package,
  Download,
  Printer,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  CheckCircle2,
  Calendar,
  X,
  BarChart3,
  TrendingUp,
} from 'lucide-react';
import {
  Product,
  Supplier,
  Order,
  UserRole,
  StaffUser,
  SourcingLocation,
} from '../../types';
import {
  OWN_STOCK_SOURCE_ID,
  UnifiedSourceType,
  UnifiedSourceItem,
  SourceKhataEntry,
} from './dropshipping/types';
import {
  computeUnifiedSuppliersData,
  toBanglaDigits,
  formatBanglaCurrency,
  formatBanglaCount,
  formatBanglaDateShort,
  MultiSourceProductQuotesMap,
} from './dropshipping/analyticsEngine';
import { SourceDetailModal } from './dropshipping/SourceDetailModal';
import {
  AddEditSourceModal,
  SaveSourcePayload,
} from './dropshipping/AddEditSourceModal';
import { SupplierContactLinks } from './dropshipping/SupplierContactIcons';
import { db } from '../../lib/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';

export interface AdminDropshippingProps {
  products: Product[];
  orders: Order[];
  suppliers: Supplier[];
  onAddSupplier: (supplier: Supplier) => Promise<void> | void;
  onUpdateSupplier: (supplier: Supplier) => Promise<void> | void;
  onDeleteSupplier: (supplierId: string) => Promise<void> | void;
  sourcingLocationsList?: SourcingLocation[];
  onAddSourcingLocation?: (location: SourcingLocation) => Promise<void> | void;
  onUpdateSourcingLocation?: (location: SourcingLocation) => Promise<void> | void;
  onDeleteSourcingLocation?: (locationId: string) => Promise<void> | void;
  onEditProduct?: (product: Product) => void;
  onAddProductForSupplier?: (supplier: Supplier) => void;
  onUpdateProduct?: (product: Product) => Promise<void> | void;
  initialSelectedSourceId?: string | null;
  onClearInitialSelectedSource?: () => void;
  currentRole?: UserRole;
  currentStaff?: StaffUser | null;
}

const KHATA_LOCAL_STORAGE_KEY = 'kenax_supplier_khata_ledger_v1';
const MULTI_SOURCE_QUOTES_STORAGE_KEY = 'kenax_supplier_multi_quotes_v1';

function loadKhataFromLocal(): Record<string, SourceKhataEntry[]> {
  try {
    const raw = localStorage.getItem(KHATA_LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // Ignore storage read error
  }
  return {};
}

function loadMultiQuotesFromLocal(): MultiSourceProductQuotesMap {
  try {
    const raw = localStorage.getItem(MULTI_SOURCE_QUOTES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // Ignore
  }
  return {};
}

export const AdminDropshipping: React.FC<AdminDropshippingProps> = ({
  products = [],
  orders = [],
  suppliers = [],
  onAddSupplier,
  onUpdateSupplier,
  onDeleteSupplier,
  sourcingLocationsList = [],
  onAddSourcingLocation,
  onUpdateSourcingLocation,
  onDeleteSourcingLocation,
  onEditProduct,
  onUpdateProduct,
  initialSelectedSourceId,
  onClearInitialSelectedSource,
}) => {
  // Section 4 খাতা ledger map — initialized EMPTY ({})
  const [khataBySourceId, setKhataBySourceId] = useState<
    Record<string, SourceKhataEntry[]>
  >(() => loadKhataFromLocal());

  // Multi-source quotes map for T2 same-product price comparison
  const [multiSourceQuotes, setMultiSourceQuotes] =
    useState<MultiSourceProductQuotesMap>(() => loadMultiQuotesFromLocal());

  // Sync khata from Firestore settings/supplierKhataLedger if stored by owner
  useEffect(() => {
    let mounted = true;
    getDoc(doc(db, 'settings', 'supplierKhataLedger'))
      .then((snap) => {
        if (!mounted || !snap.exists()) return;
        const data = snap.data();
        if (data?.khataBySourceId && typeof data.khataBySourceId === 'object') {
          setKhataBySourceId(data.khataBySourceId);
          try {
            localStorage.setItem(
              KHATA_LOCAL_STORAGE_KEY,
              JSON.stringify(data.khataBySourceId)
            );
          } catch {}
        }
        if (data?.multiSourceQuotes && typeof data.multiSourceQuotes === 'object') {
          setMultiSourceQuotes(data.multiSourceQuotes);
          try {
            localStorage.setItem(
              MULTI_SOURCE_QUOTES_STORAGE_KEY,
              JSON.stringify(data.multiSourceQuotes)
            );
          } catch {}
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const persistKhataAndQuotes = useCallback(
    (
      nextKhata: Record<string, SourceKhataEntry[]>,
      nextQuotes: MultiSourceProductQuotesMap
    ) => {
      try {
        localStorage.setItem(KHATA_LOCAL_STORAGE_KEY, JSON.stringify(nextKhata));
        localStorage.setItem(
          MULTI_SOURCE_QUOTES_STORAGE_KEY,
          JSON.stringify(nextQuotes)
        );
      } catch {}
      setDoc(
        doc(db, 'settings', 'supplierKhataLedger'),
        {
          khataBySourceId: nextKhata,
          multiSourceQuotes: nextQuotes,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      ).catch(() => {});
    },
    []
  );

  // Filter & Search state for (b) সব সোর্স
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTypeFilter, setActiveTypeFilter] = useState<
    'all' | UnifiedSourceType
  >('all');

  // Detail modal state (Section 3 & 4)
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);

  // Add / Edit Source Popup state (Section 7)
  const [isAddEditOpen, setIsAddEditOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<UnifiedSourceItem | null>(
    null
  );
  const [preselectedProductId, setPreselectedProductId] = useState<
    string | null
  >(null);

  // Newly added/edited source highlight state
  const [highlightedSourceId, setHighlightedSourceId] = useState<string | null>(
    null
  );

  // Expanded product rows for T2 Same-Product Price Comparison
  const [expandedProductIds, setExpandedProductIds] = useState<Set<string>>(
    () => new Set()
  );

  // Multi-select & bulk source assignment for (d) সোর্সিং তথ্য নেই
  const [selectedUnsourcedIds, setSelectedUnsourcedIds] = useState<string[]>([]);
  const [bulkSourceId, setBulkSourceId] = useState<string>('');
  const [isBulkAssigning, setIsBulkAssigning] = useState(false);

  // Feedback banner
  const [toastText, setToastText] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastText(msg);
    setTimeout(() => {
      setToastText((cur) => (cur === msg ? null : cur));
    }, 3500);
  };

  // ONE SOURCE OF TRUTH COMPUTATION (Section 2)
  const data = useMemo(() => {
    return computeUnifiedSuppliersData(
      products,
      orders,
      suppliers,
      sourcingLocationsList,
      khataBySourceId,
      multiSourceQuotes
    );
  }, [
    products,
    orders,
    suppliers,
    sourcingLocationsList,
    khataBySourceId,
    multiSourceQuotes,
  ]);

  // Deep-link support when navigating from a product's clickable supplier badge/name
  useEffect(() => {
    if (!initialSelectedSourceId) return;
    const match = data.sources.find((s) => s.id === initialSelectedSourceId);
    if (match) {
      setSelectedSourceId(match.id);
      setHighlightedSourceId(match.id);
      onClearInitialSelectedSource?.();
      const timer = setTimeout(() => {
        setHighlightedSourceId((cur) => (cur === match.id ? null : cur));
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [initialSelectedSourceId, data.sources, onClearInitialSelectedSource]);

  // Derive available type filter chips ONLY from types that actually exist, plus "সব"
  const availableTypeChips = useMemo(() => {
    const counts: Record<UnifiedSourceType, number> = {
      wholesaler: 0,
      in_house: 0,
      dropshipping: 0,
    };
    for (const s of data.sources) {
      counts[s.sourceType] = (counts[s.sourceType] || 0) + 1;
    }

    const chips: Array<{
      key: 'all' | UnifiedSourceType;
      label: string;
      count: number;
    }> = [{ key: 'all', label: 'সব', count: data.sources.length }];

    if (counts.wholesaler > 0) {
      chips.push({
        key: 'wholesaler',
        label: 'পাইকার',
        count: counts.wholesaler,
      });
    }
    if (counts.in_house > 0) {
      chips.push({
        key: 'in_house',
        label: 'নিজস্ব স্টক',
        count: counts.in_house,
      });
    }
    if (counts.dropshipping > 0) {
      chips.push({
        key: 'dropshipping',
        label: 'ড্রপশিপিং',
        count: counts.dropshipping,
      });
    }

    return chips;
  }, [data.sources]);

  // Reset filter to 'all' if currently selected type no longer exists
  useEffect(() => {
    if (
      activeTypeFilter !== 'all' &&
      !availableTypeChips.some((c) => c.key === activeTypeFilter)
    ) {
      setActiveTypeFilter('all');
    }
  }, [activeTypeFilter, availableTypeChips]);

  const filteredSources = useMemo(() => {
    return data.sources.filter((src) => {
      if (activeTypeFilter !== 'all' && src.sourceType !== activeTypeFilter) {
        return false;
      }
      const q = searchTerm.trim().toLowerCase();
      if (!q) return true;
      return (
        src.name.toLowerCase().includes(q) ||
        (src.marketName && src.marketName.toLowerCase().includes(q)) ||
        (src.address && src.address.toLowerCase().includes(q)) ||
        (src.memo && src.memo.toLowerCase().includes(q)) ||
        src.products.some(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            (p.sku && p.sku.toLowerCase().includes(q))
        )
      );
    });
  }, [data.sources, activeTypeFilter, searchTerm]);

  const activeDetailSource = useMemo(() => {
    if (!selectedSourceId) return null;
    return data.sources.find((s) => s.id === selectedSourceId) || null;
  }, [selectedSourceId, data.sources]);

  // Khata entry handlers (Section 4)
  const handleSaveKhataEntry = useCallback(
    (sourceId: string, entry: SourceKhataEntry) => {
      setKhataBySourceId((prev) => {
        const list = prev[sourceId] || [];
        const exists = list.some((e) => e.id === entry.id);
        const updatedList = exists
          ? list.map((e) => (e.id === entry.id ? entry : e))
          : [entry, ...list];
        const next = { ...prev, [sourceId]: updatedList };
        persistKhataAndQuotes(next, multiSourceQuotes);
        return next;
      });
      showToast('খাতার হিসাব সংরক্ষিত হয়েছে');
    },
    [multiSourceQuotes, persistKhataAndQuotes]
  );

  const handleDeleteKhataEntry = useCallback(
    (sourceId: string, entryId: string) => {
      setKhataBySourceId((prev) => {
        const list = (prev[sourceId] || []).filter((e) => e.id !== entryId);
        const next = { ...prev, [sourceId]: list };
        persistKhataAndQuotes(next, multiSourceQuotes);
        return next;
      });
      showToast('খাতার এন্ট্রি মুছে ফেলা হয়েছে');
    },
    [multiSourceQuotes, persistKhataAndQuotes]
  );

  // Add / Edit Source handler (Section 7)
  const handleSaveSource = async (payload: SaveSourcePayload) => {
    let savedSourceId = payload.id || '';

    if (payload.sourceType === 'dropshipping') {
      savedSourceId = payload.id || `supp-${Date.now()}`;
      const existingRaw = editingSource?.rawSupplier;
      const supplierRecord: Supplier = {
        ...(existingRaw || {}),
        id: savedSourceId,
        name: payload.name,
        personalPhone: payload.phone,
        email: payload.email || undefined,
        whatsapp: payload.whatsapp || undefined,
        websiteUrl: payload.websiteUrl || undefined,
        facebookUrl: payload.facebookUrl || undefined,
        messengerUrl: payload.messengerUrl || undefined,
        address: payload.address || undefined,
        notes: payload.memo || undefined,
        status: 'active',
        createdAt: existingRaw?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      if (editingSource && editingSource.sourceType === 'dropshipping') {
        await onUpdateSupplier(supplierRecord);
      } else {
        await onAddSupplier(supplierRecord);
      }
    } else {
      // 'wholesaler' (পাইকার) or 'in_house' (নিজস্ব স্টক)
      savedSourceId =
        payload.sourceType === 'in_house'
          ? OWN_STOCK_SOURCE_ID
          : payload.id || `source-${Date.now()}`;
      const existingLoc = editingSource?.rawSourcingLocation;
      const locRecord: SourcingLocation = {
        ...(existingLoc || {}),
        id: savedSourceId,
        vendorName: payload.name,
        marketName:
          payload.sourceType === 'in_house'
            ? 'নিজস্ব স্টক'
            : payload.marketName || undefined,
        address: payload.address,
        phone: payload.phone,
        email: payload.email || undefined,
        websiteUrl: payload.websiteUrl || undefined,
        facebookUrl: payload.facebookUrl || undefined,
        whatsapp: payload.whatsapp || undefined,
        messengerUrl: payload.messengerUrl || undefined,
        memo: payload.memo || undefined,
        status: 'active',
        createdAt: existingLoc?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      if (editingSource && onUpdateSourcingLocation) {
        await onUpdateSourcingLocation(locRecord);
      } else if (onAddSourcingLocation) {
        await onAddSourcingLocation(locRecord);
      }
    }

    // Write product-link selections through the products' existing source mechanism
    if (onUpdateProduct && payload.selectedProductIds.length > 0) {
      for (const pid of payload.selectedProductIds) {
        const prod = products.find((p) => p.id === pid);
        if (!prod) continue;

        const customCost = payload.customProductCosts[pid];
        const nextCostPrice =
          typeof customCost === 'number' && customCost > 0
            ? customCost
            : prod.costPrice;

        // Check if this product already has another active primary source
        const existingPrimaryRow = data.productRows.find(
          (r) => r.product.id === pid
        );
        const hasDifferentExistingSource =
          existingPrimaryRow &&
          existingPrimaryRow.primarySourceId !== savedSourceId &&
          existingPrimaryRow.primarySourceId !== OWN_STOCK_SOURCE_ID;

        if (hasDifferentExistingSource) {
          // Record as an additional source quote on this product for T2 Same-Product Price Comparison
          // without overwriting the existing primary wholesaler/supplier record!
          const quoteCost = Number(nextCostPrice || prod.costPrice || 0);
          setMultiSourceQuotes((prev) => {
            const list = (prev[pid] || []).filter(
              (q) => q.sourceId !== savedSourceId
            );
            const nextQuotes = {
              ...prev,
              [pid]: [...list, { sourceId: savedSourceId, costPrice: quoteCost }],
            };
            persistKhataAndQuotes(khataBySourceId, nextQuotes);
            return nextQuotes;
          });
        } else if (payload.sourceType === 'dropshipping') {
          await onUpdateProduct({
            ...prod,
            productType: 'dropshipping',
            supplierId: savedSourceId,
            supplierName: payload.name,
            supplierUrl: payload.websiteUrl || prod.supplierUrl,
            costPrice: nextCostPrice,
          });
        } else {
          await onUpdateProduct({
            ...prod,
            productType: 'own',
            sourcingLocationId: savedSourceId,
            sourcingVendorName: payload.name,
            sourcingAddress: payload.address,
            sourcingPhone: payload.phone || prod.sourcingPhone,
            sourcingMemo: payload.memo || prod.sourcingMemo,
            costPrice: nextCostPrice,
          });
        }
      }
    }

    // Section 4 & 7: If "আগের বাকি" (openingDueAmount) was filled on add, create opening কেনা entry
    if (!editingSource && payload.openingDueAmount > 0 && savedSourceId) {
      const openingEntry: SourceKhataEntry = {
        id: `khata-opening-${Date.now()}`,
        sourceId: savedSourceId,
        type: 'purchase',
        date: new Date().toISOString().slice(0, 10),
        amount: payload.openingDueAmount,
        memoNumber: 'আগের বাকি',
        createdAt: new Date().toISOString(),
      };
      setKhataBySourceId((prev) => {
        const next = {
          ...prev,
          [savedSourceId]: [openingEntry, ...(prev[savedSourceId] || [])],
        };
        persistKhataAndQuotes(next, multiSourceQuotes);
        return next;
      });
    }

    showToast('যোগ হয়ে গেছে');
    if (savedSourceId) {
      setHighlightedSourceId(savedSourceId);
      setTimeout(() => {
        setHighlightedSourceId((cur) => (cur === savedSourceId ? null : cur));
      }, 4000);
    }
  };

  const handleDeleteSource = async (src: UnifiedSourceItem) => {
    if (src.isVirtualOwnStock) return;
    if (src.sourceType === 'dropshipping') {
      await onDeleteSupplier(src.id);
    } else if (onDeleteSourcingLocation) {
      await onDeleteSourcingLocation(src.id);
    }
    setSelectedSourceId(null);
    showToast(`"${src.name}" সোর্সটি মুছে ফেলা হয়েছে`);
  };

  // CSV Export for (c) পণ্যের হিসাব
  const handleExportProductsCsv = () => {
    const headers = [
      'পণ্যের নাম',
      'SKU',
      'সোর্স',
      'সোর্সের ধরন',
      'কেনা দাম (৳)',
      'বিক্রয় মূল্য (৳)',
      'একক লাভ (৳)',
      'লাভের হার (%)',
      'বিক্রি একক',
      'মোট খরচ (৳)',
      'মোট বিক্রয় (৳)',
      'নিট লাভ (৳)',
    ];
    const rows = data.productRows.map((r) => [
      `"${(r.product.name || '').replace(/"/g, '""')}"`,
      `"${(r.product.sku || '').replace(/"/g, '""')}"`,
      `"${(r.primarySourceName || '').replace(/"/g, '""')}"`,
      `"${r.primarySourceTypeLabelBn}"`,
      r.unitCost,
      r.unitSelling,
      r.unitProfit,
      r.unitMarginPercent,
      r.unitsSold,
      r.totalCost,
      r.totalRevenue,
      r.totalProfit,
    ]);
    const csvContent =
      '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `সরবরাহকারী-পণ্যের-হিসাব-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Print for (c) পণ্যের হিসাব
  const handlePrintProductsTable = () => {
    window.print();
  };

  const toggleProductRowExpand = (productId: string) => {
    setExpandedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const toggleUnsourcedSelect = (productId: string) => {
    setSelectedUnsourcedIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId]
    );
  };

  const handleBulkAssignUnsourced = async () => {
    if (!onUpdateProduct || selectedUnsourcedIds.length === 0 || !bulkSourceId) {
      return;
    }
    const targetSource = data.sources.find((s) => s.id === bulkSourceId);
    if (!targetSource) return;

    setIsBulkAssigning(true);
    try {
      let updatedCount = 0;
      for (const pid of selectedUnsourcedIds) {
        const prod = products.find((p) => p.id === pid);
        if (!prod) continue;
        if (targetSource.sourceType === 'dropshipping') {
          await onUpdateProduct({
            ...prod,
            productType: 'dropshipping',
            supplierId: targetSource.id,
            supplierName: targetSource.name,
            supplierUrl: targetSource.websiteUrl || prod.supplierUrl,
          });
        } else {
          await onUpdateProduct({
            ...prod,
            productType: 'own',
            sourcingLocationId: targetSource.id,
            sourcingVendorName: targetSource.name,
            sourcingAddress: targetSource.address || '',
            sourcingPhone: targetSource.phone || prod.sourcingPhone,
            sourcingMemo: targetSource.memo || prod.sourcingMemo,
          });
        }
        updatedCount += 1;
      }
      setSelectedUnsourcedIds([]);
      setBulkSourceId('');
      if (updatedCount > 0) {
        showToast(
          `${formatBanglaCount(updatedCount, 'টি')} পণ্যে "${targetSource.name}" যুক্ত হয়েছে`
        );
      }
    } finally {
      setIsBulkAssigning(false);
    }
  };

  const activeFilterNameBn = useMemo(() => {
    const chip = availableTypeChips.find((c) => c.key === activeTypeFilter);
    return chip ? chip.label : 'সব';
  }, [availableTypeChips, activeTypeFilter]);

  return (
    <div
      data-testid="suppliers-compact-page"
      className="max-w-6xl mx-auto space-y-5 pb-8 text-slate-900"
    >
      {/* Toast Feedback */}
      {toastText && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-2 text-[13px] font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{toastText}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastText(null)}
            className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* PAGE HEADER — ~20px semibold Bangla heading, no subtitle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <Store className="w-4.5 h-4.5" />
          </div>
          <h1 className="text-[20px] font-semibold text-slate-900 tracking-tight leading-tight">
            সরবরাহকারী
          </h1>
          {data.lastUpdatedAt && (
            <span className="text-[12px] font-medium text-slate-500">
              · হালনাগাদ: {formatBanglaDateShort(data.lastUpdatedAt)}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingSource(null);
            setPreselectedProductId(null);
            setIsAddEditOpen(true);
          }}
          className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D665F] active:scale-[0.98] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm shadow-[#0F766E]/20 transition-all cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
          <span>নতুন সোর্স যোগ করুন</span>
        </button>
      </div>

      {/* ===================================================================== */}
      {/* (a) সারাংশ — COMPACT SUMMARY KPI CARDS & CHARTS (C1, C2, C3)          */}
      {/* ===================================================================== */}
      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold text-slate-900">সারাংশ</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Card 1: Sources & Markets */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col justify-between">
            <div className="text-[12px] font-medium text-slate-500">মোট সোর্স ও বাজার</div>
            <div className="text-[20px] sm:text-[22px] font-bold text-slate-900 mt-1.5 tabular-nums leading-snug">
              {formatBanglaCount(data.sources.length, 'সোর্স')}
            </div>
            <div className="mt-2 pt-2 border-t border-slate-100 text-[12px] text-slate-500 truncate">
              পাইকার {toBanglaDigits(data.wholesalersCount)} · নিজস্ব {toBanglaDigits(data.inHouseSourcesCount)} · ড্রপশিপিং {toBanglaDigits(data.externalSuppliersCount)} · {formatBanglaCount(data.marketsCount, 'বাজার')}
            </div>
          </div>

          {/* Card 2: Sourced Products & Orders */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col justify-between">
            <div className="text-[12px] font-medium text-slate-500">সোর্সযুক্ত পণ্য ও অর্ডার</div>
            <div className="text-[20px] sm:text-[22px] font-bold text-[#0F766E] mt-1.5 tabular-nums leading-snug">
              {formatBanglaCount(data.sourcedProductsCount, 'পণ্য')}
            </div>
            <div className="mt-2 pt-2 border-t border-slate-100 text-[12px] text-slate-500 truncate">
              {formatBanglaCount(data.totalOrdersCount, 'অর্ডার')} · বিক্রি {toBanglaDigits(data.totalUnitsSold)} পিস
            </div>
          </div>

          {/* Card 3: Cost vs Selling */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col justify-between">
            <div className="text-[12px] font-medium text-slate-500">মোট খরচ ও বিক্রয়</div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] text-slate-400 block leading-none">খরচ</span>
                <span className="text-[20px] font-bold text-slate-800 tabular-nums leading-snug">
                  {formatBanglaCurrency(data.totalCost)}
                </span>
              </div>
              <div className="text-right min-w-0">
                <span className="text-[11px] text-slate-400 block leading-none">বিক্রয়</span>
                <span className="text-[20px] font-bold text-[#0F766E] tabular-nums leading-snug">
                  {formatBanglaCurrency(data.totalRevenue)}
                </span>
              </div>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-100 text-[12px] text-slate-500 truncate">
              ক্যাটালগ কেনা {formatBanglaCurrency(data.catalogTotalCost)} · বিক্রয় {formatBanglaCurrency(data.catalogTotalSelling)}
            </div>
          </div>

          {/* Card 4: Net Profit & Khata Due */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col justify-between">
            <div className="text-[12px] font-medium text-slate-500">নিট লাভ</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-[20px] sm:text-[22px] font-bold text-[#0F766E] tabular-nums leading-snug">
                {formatBanglaCurrency(data.totalProfit)}
              </span>
              <span className="text-[12px] font-semibold text-slate-500 tabular-nums">
                ({toBanglaDigits(data.overallMarginPercent)}%)
              </span>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[12px] text-slate-500 truncate">
              <span className="truncate">
                একক মার্জিন {toBanglaDigits(data.catalogMarginPercent)}%
              </span>
              {data.totalKhataDue > 0 && (
                <span className="font-semibold text-amber-700 shrink-0">
                  বাকি {formatBanglaCurrency(data.totalKhataDue)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* CHARTS — Slim one-line strip when empty; full chart card when data exists */}
        <div
          className={`grid grid-cols-1 ${
            data.sourceShareSlices.length >= 2 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
          } gap-3`}
        >
          {/* C1: Source Comparison */}
          {data.chartBarsBySource.length === 0 ? (
            <div
              data-testid="supplier-chart-c1-empty"
              className="bg-white rounded-xl border border-slate-200 px-4 py-2.5 shadow-2xs flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <BarChart3 className="w-4 h-4 text-[#0F766E] shrink-0" />
                <span className="text-[13px] font-medium text-slate-700 truncate">
                  সোর্স অনুযায়ী খরচ ও বিক্রয়
                </span>
              </div>
              <span className="text-[12px] text-slate-400 shrink-0">এখনো অর্ডার নেই</span>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#0F766E]" />
                  <h3 className="text-[14px] font-semibold text-slate-900">
                    সোর্স অনুযায়ী খরচ, বিক্রয় ও নিট লাভ
                  </h3>
                </div>
                <div className="flex items-center gap-2.5 text-[11px] font-medium text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-slate-500" /> খরচ
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-[#0F766E]" /> বিক্রয়
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-[#F2A007]" /> নিট লাভ
                  </span>
                </div>
              </div>

              {(() => {
                const maxVal = Math.max(
                  1,
                  ...data.chartBarsBySource.flatMap((b) => [
                    b.cost,
                    b.revenue,
                    Math.max(0, b.profit),
                  ])
                );
                const ticks = [maxVal, Math.round(maxVal / 2), 0];
                return (
                  <div className="flex gap-3 pt-1">
                    <div className="flex flex-col justify-between text-[11px] font-medium text-slate-500 pb-6 pr-2 border-r border-slate-200 shrink-0">
                      {ticks.map((t, i) => (
                        <span key={i}>{formatBanglaCurrency(t)}</span>
                      ))}
                    </div>
                    <div className="flex-1 overflow-x-auto">
                      <div className="flex items-end gap-5 min-h-[160px] pt-5 pb-1 px-2">
                        {data.chartBarsBySource.map((item) => {
                          const costH = Math.max(6, Math.round((item.cost / maxVal) * 115));
                          const revH = Math.max(6, Math.round((item.revenue / maxVal) * 115));
                          const profH = Math.max(
                            6,
                            Math.round((Math.max(0, item.profit) / maxVal) * 115)
                          );
                          return (
                            <div
                              key={item.sourceId}
                              className="flex flex-col items-center gap-1.5 min-w-[96px]"
                            >
                              <div className="flex items-end gap-1.5 h-[125px]">
                                <div className="flex flex-col items-center gap-1">
                                  <span className="text-[10px] font-semibold text-slate-600">
                                    {formatBanglaCurrency(item.cost)}
                                  </span>
                                  <div
                                    className="w-5 rounded-t-md bg-slate-500"
                                    style={{ height: `${costH}px` }}
                                  />
                                </div>
                                <div className="flex flex-col items-center gap-1">
                                  <span className="text-[10px] font-semibold text-[#0F766E]">
                                    {formatBanglaCurrency(item.revenue)}
                                  </span>
                                  <div
                                    className="w-5 rounded-t-md bg-[#0F766E]"
                                    style={{ height: `${revH}px` }}
                                  />
                                </div>
                                <div className="flex flex-col items-center gap-1">
                                  <span className="text-[10px] font-semibold text-amber-800">
                                    {formatBanglaCurrency(item.profit)}
                                  </span>
                                  <div
                                    className="w-5 rounded-t-md bg-[#F2A007]"
                                    style={{ height: `${profH}px` }}
                                  />
                                </div>
                              </div>
                              <span className="text-[12px] font-medium text-slate-700 text-center truncate max-w-[110px]">
                                {item.sourceName}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* C2: Monthly Trend */}
          {data.monthlyTrend.length === 0 ? (
            <div
              data-testid="supplier-chart-c2-empty"
              className="bg-white rounded-xl border border-slate-200 px-4 py-2.5 shadow-2xs flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <TrendingUp className="w-4 h-4 text-[#0F766E] shrink-0" />
                <span className="text-[13px] font-medium text-slate-700 truncate">
                  মাসিক বিক্রয় ও লাভের প্রবণতা
                </span>
              </div>
              <span className="text-[12px] text-slate-400 shrink-0">এখনো মাসিক তথ্য নেই</span>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#0F766E]" />
                <h3 className="text-[14px] font-semibold text-slate-900">
                  মাসিক বিক্রয় বনাম খরচ বনাম নিট লাভ
                </h3>
              </div>

              {(() => {
                const maxVal = Math.max(
                  1,
                  ...data.monthlyTrend.flatMap((m) => [
                    m.cost,
                    m.revenue,
                    Math.max(0, m.profit),
                  ])
                );
                const ticks = [maxVal, Math.round(maxVal / 2), 0];
                return (
                  <div className="flex gap-3 pt-1">
                    <div className="flex flex-col justify-between text-[11px] font-medium text-slate-500 pb-6 pr-2 border-r border-slate-200 shrink-0">
                      {ticks.map((t, i) => (
                        <span key={i}>{formatBanglaCurrency(t)}</span>
                      ))}
                    </div>
                    <div className="flex-1 overflow-x-auto">
                      <div className="flex items-end gap-5 min-h-[160px] pt-5 pb-1 px-2">
                        {data.monthlyTrend.map((m) => {
                          const costH = Math.max(6, Math.round((m.cost / maxVal) * 115));
                          const revH = Math.max(6, Math.round((m.revenue / maxVal) * 115));
                          const profH = Math.max(
                            6,
                            Math.round((Math.max(0, m.profit) / maxVal) * 115)
                          );
                          return (
                            <div
                              key={m.monthKey}
                              className="flex flex-col items-center gap-1.5 min-w-[96px]"
                            >
                              <div className="flex items-end gap-1.5 h-[125px]">
                                <div className="flex flex-col items-center gap-1">
                                  <span className="text-[10px] font-semibold text-slate-600">
                                    {formatBanglaCurrency(m.cost)}
                                  </span>
                                  <div
                                    className="w-4.5 rounded-t-md bg-slate-500"
                                    style={{ height: `${costH}px` }}
                                  />
                                </div>
                                <div className="flex flex-col items-center gap-1">
                                  <span className="text-[10px] font-semibold text-[#0F766E]">
                                    {formatBanglaCurrency(m.revenue)}
                                  </span>
                                  <div
                                    className="w-4.5 rounded-t-md bg-[#0F766E]"
                                    style={{ height: `${revH}px` }}
                                  />
                                </div>
                                <div className="flex flex-col items-center gap-1">
                                  <span className="text-[10px] font-semibold text-amber-800">
                                    {formatBanglaCurrency(m.profit)}
                                  </span>
                                  <div
                                    className="w-4.5 rounded-t-md bg-[#F2A007]"
                                    style={{ height: `${profH}px` }}
                                  />
                                </div>
                              </div>
                              <span className="text-[12px] font-medium text-slate-700 text-center">
                                {m.monthLabelBn}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* C3: Source Share — ONLY when >= 2 real sources have real revenue */}
          {data.sourceShareSlices.length >= 2 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
              <h3 className="text-[14px] font-semibold text-slate-900">
                সোর্স অনুযায়ী বিক্রয়ের অংশ
              </h3>
              <div className="space-y-2">
                {data.sourceShareSlices.map((slice) => (
                  <div key={slice.sourceId} className="space-y-1">
                    <div className="flex items-center justify-between text-[12px] font-medium text-slate-700">
                      <span className="truncate">{slice.sourceName}</span>
                      <span className="tabular-nums shrink-0">
                        {formatBanglaCurrency(slice.revenue)} ({toBanglaDigits(slice.sharePercent)}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(2, slice.sharePercent))}%`,
                          backgroundColor: slice.color,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ===================================================================== */}
      {/* (b) সব সোর্স — SLIMMER UNIFIED SOURCE CARDS                           */}
      {/* ===================================================================== */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <h2 className="text-[15px] font-semibold text-slate-900">সব সোর্স</h2>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {/* Search Box */}
            <div className="relative min-w-[200px] sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="সোর্স, বাজার বা পণ্য খুঁজুন..."
                className="w-full h-9 pl-8.5 pr-3 text-[13px] bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            {/* Type Filter Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0">
              {availableTypeChips.map((chip) => {
                const isActive = activeTypeFilter === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setActiveTypeFilter(chip.key)}
                    className={`h-9 px-3 rounded-xl text-[12px] font-semibold shrink-0 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {chip.label} ({toBanglaDigits(chip.count)})
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {filteredSources.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-[13px] text-slate-500">
            {searchTerm.trim()
              ? `“${activeFilterNameBn}” তালিকায় “${searchTerm.trim()}” নামে কোনো সোর্স পাওয়া যায়নি।`
              : `“${activeFilterNameBn}” ফিল্টারে কোনো সোর্স নেই।`}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredSources.map((src) => {
              const isHighlighted = highlightedSourceId === src.id;
              const typeBadgeClasses =
                src.sourceType === 'wholesaler'
                  ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/20'
                  : src.sourceType === 'in_house'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-900 border-amber-200';

              const addressDisplay =
                src.marketName && src.address && !src.address.includes(src.marketName)
                  ? `${src.marketName}, ${src.address}`
                  : src.address || src.marketName || '';

              return (
                <div
                  key={src.id}
                  data-testid="supplier-source-card"
                  onClick={() => setSelectedSourceId(src.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedSourceId(src.id);
                    }
                  }}
                  className={`bg-white rounded-2xl p-4 border transition-all cursor-pointer space-y-3 ${
                    isHighlighted
                      ? 'border-[#0F766E] ring-2 ring-[#0F766E]/20 shadow-sm'
                      : 'border-slate-200 hover:border-[#0F766E]/60 shadow-2xs'
                  }`}
                >
                  {/* Top Row: 40px Avatar + 15px Name + Single Meta Line */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-xl bg-[#0F766E]/12 text-[#0F766E] font-bold text-[15px] flex items-center justify-center shrink-0">
                        {src.name.charAt(0).toUpperCase()}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-[15px] font-semibold text-slate-900 leading-snug truncate">
                            {src.name}
                          </h3>
                          {src.isCheapestForAnyProduct && (
                            <span className="px-1.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F2A007]/15 text-amber-900 border border-[#F2A007]/35">
                              সবচেয়ে সস্তা
                            </span>
                          )}
                        </div>

                        {/* Single Compact Meta Line: type chip · address · phone · products */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-500">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border leading-none ${typeBadgeClasses}`}
                          >
                            {src.typeLabelBn}
                          </span>
                          {addressDisplay && (
                            <span className="inline-flex items-center gap-1 min-w-0 max-w-full">
                              <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{addressDisplay}</span>
                            </span>
                          )}
                          {src.maskedPhone && (
                            <span className="inline-flex items-center gap-1 font-mono text-slate-600 shrink-0">
                              <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{src.maskedPhone}</span>
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-slate-600 shrink-0">
                            <Package className="w-3 h-3 text-[#0F766E] shrink-0" />
                            <span>{formatBanglaCount(src.productCount, 'পণ্য')}</span>
                          </span>
                        </div>

                        <SupplierContactLinks
                          websiteUrl={src.websiteUrl}
                          facebookUrl={src.facebookUrl}
                          whatsapp={src.whatsapp}
                          messengerUrl={src.messengerUrl}
                          variant="card"
                          className="pt-0.5"
                        />
                      </div>
                    </div>

                    {src.khata.currentDue > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                        বাকি {formatBanglaCurrency(src.khata.currentDue)}
                        {src.khata.dueStandingDays !== null
                          ? ` · ${toBanglaDigits(src.khata.dueStandingDays)} দিন`
                          : ''}
                      </span>
                    )}
                  </div>

                  {/* Compact Single Row: মোট খরচ / মোট বিক্রয় / নিট লাভ */}
                  <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[12px]">
                    <div className="flex items-center gap-4 sm:gap-5 flex-wrap">
                      <div>
                        <span className="text-slate-400">মোট খরচ </span>
                        <span className="text-[13px] font-semibold text-slate-800 tabular-nums">
                          {formatBanglaCurrency(src.totalCost)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">মোট বিক্রয় </span>
                        <span className="text-[13px] font-semibold text-slate-900 tabular-nums">
                          {formatBanglaCurrency(src.totalRevenue)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">নিট লাভ </span>
                        <span className="text-[13px] font-semibold text-[#0F766E] tabular-nums">
                          {formatBanglaCurrency(src.totalProfit)}
                        </span>
                        <span className="text-[11px] text-slate-500 ml-1 tabular-nums">
                          ({toBanglaDigits(src.profitMarginPercent)}%)
                        </span>
                      </div>
                    </div>

                    {src.lastPurchaseDate && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 shrink-0">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        <span>{formatBanglaDateShort(src.lastPurchaseDate)}</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* (c) পণ্যের হিসাব — COMPACT PER-PRODUCT TABLE (~13px text)             */}
      {/* ===================================================================== */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="text-[15px] font-semibold text-slate-900">
            পণ্যের হিসাব ({formatBanglaCount(data.productRows.length, 'পণ্য')})
          </h2>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportProductsCsv}
              className="h-8 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={handlePrintProductsTable}
              className="h-8 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট</span>
            </button>
          </div>
        </div>

        {data.productRows.length === 0 ? (
          <div className="py-5 text-center text-[13px] text-slate-500">
            কোনো সোর্সযুক্ত পণ্যের হিসাব এখনো পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="border-b border-slate-200 text-[12px] font-semibold text-slate-500">
                  <th className="py-2 pr-3">পণ্য</th>
                  <th className="py-2 px-2.5">সোর্স</th>
                  <th className="py-2 px-2.5 text-right">কেনা দাম</th>
                  <th className="py-2 px-2.5 text-right">বিক্রয় মূল্য</th>
                  <th className="py-2 px-2.5 text-right">একক লাভ ও হার</th>
                  <th className="py-2 px-2.5 text-right">বিক্রি</th>
                  <th className="py-2 px-2.5 text-right">মোট খরচ</th>
                  <th className="py-2 px-2.5 text-right">মোট বিক্রয়</th>
                  <th className="py-2 pl-2.5 text-right">নিট লাভ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {data.productRows.map((row) => {
                  const hasMultipleSources = row.sourceOptions.length >= 2;
                  const isExpanded = expandedProductIds.has(row.product.id);
                  const isPrimaryCheapest =
                    hasMultipleSources && row.cheapestSourceId === row.primarySourceId;

                  return (
                    <React.Fragment key={row.product.id}>
                      <tr className="hover:bg-slate-50/80">
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-slate-900 leading-snug">
                            {row.product.name}
                          </div>
                          <div className="text-[12px] text-slate-500 flex items-center gap-2 mt-0.5">
                            <span>SKU: {row.product.sku}</span>
                            {onEditProduct && (
                              <button
                                type="button"
                                onClick={() => onEditProduct(row.product)}
                                className="text-[#0F766E] hover:underline font-medium inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <span>পণ্য দেখুন</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-2.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-medium text-slate-800">
                              {row.primarySourceName}
                            </span>
                            <span className="text-[12px] text-slate-400">
                              ({row.primarySourceTypeLabelBn})
                            </span>
                            {isPrimaryCheapest && (
                              <span className="px-1.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F2A007]/15 text-amber-900 border border-[#F2A007]/35">
                                সবচেয়ে সস্তা
                              </span>
                            )}
                          </div>

                          {hasMultipleSources && (
                            <button
                              type="button"
                              onClick={() => toggleProductRowExpand(row.product.id)}
                              className="mt-0.5 text-[12px] font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>
                                {toBanglaDigits(row.sourceOptions.length)}টি সোর্সের দাম তুলনা
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </td>

                        <td className="py-2.5 px-2.5 text-right font-medium text-slate-700 tabular-nums">
                          {formatBanglaCurrency(row.unitCost)}
                        </td>

                        <td className="py-2.5 px-2.5 text-right font-medium text-slate-900 tabular-nums">
                          {formatBanglaCurrency(row.unitSelling)}
                        </td>

                        <td className="py-2.5 px-2.5 text-right font-medium text-[#0F766E] tabular-nums">
                          {formatBanglaCurrency(row.unitProfit)} ({toBanglaDigits(row.unitMarginPercent)}%)
                        </td>

                        <td className="py-2.5 px-2.5 text-right text-slate-600 tabular-nums">
                          {toBanglaDigits(row.unitsSold)} পিস
                        </td>

                        <td className="py-2.5 px-2.5 text-right text-slate-600 tabular-nums">
                          {formatBanglaCurrency(row.totalCost)}
                        </td>

                        <td className="py-2.5 px-2.5 text-right font-medium text-slate-900 tabular-nums">
                          {formatBanglaCurrency(row.totalRevenue)}
                        </td>

                        <td className="py-2.5 pl-2.5 text-right font-semibold text-[#0F766E] tabular-nums">
                          {formatBanglaCurrency(row.totalProfit)} ({toBanglaDigits(row.profitMarginPercent)}%)
                        </td>
                      </tr>

                      {hasMultipleSources && isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={9} className="p-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {row.sourceOptions.map((opt) => (
                                <div
                                  key={opt.sourceId}
                                  className={`p-2.5 rounded-xl bg-white border flex items-center justify-between gap-2 ${
                                    opt.isCheapest
                                      ? 'border-[#0F766E] ring-1 ring-[#0F766E]/20'
                                      : 'border-slate-200'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-semibold text-slate-900 text-[13px] truncate">
                                        {opt.sourceName}
                                      </span>
                                      {opt.isCheapest && (
                                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#F2A007]/15 text-amber-900">
                                          সবচেয়ে সস্তা
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[12px] text-slate-500">
                                      কেনা: {formatBanglaCurrency(opt.costPrice)}
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <div className="text-[12px] font-semibold text-[#0F766E] tabular-nums">
                                      লাভ: {formatBanglaCurrency(opt.profitPerUnit)}
                                    </div>
                                    <div className="text-[11px] text-slate-500 tabular-nums">
                                      মার্জিন: {toBanglaDigits(opt.marginPercent)}%
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* (d) সোর্সিং তথ্য নেই — COMPACT SINGLE-LINE ROWS                       */}
      {/* ===================================================================== */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold text-slate-900">
              সোর্সিং তথ্য নেই ({formatBanglaCount(data.unsourcedProducts.length, 'পণ্য')})
            </h2>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
              সোর্স ছাড়া পণ্য
            </span>
          </div>

          {data.unsourcedProducts.length > 0 && onUpdateProduct && data.sources.length > 0 && (
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={
                  data.unsourcedProducts.length > 0 &&
                  data.unsourcedProducts.every((p) => selectedUnsourcedIds.includes(p.id))
                }
                onChange={(e) => {
                  if (e.target.checked) {
                    setSelectedUnsourcedIds(data.unsourcedProducts.map((p) => p.id));
                  } else {
                    setSelectedUnsourcedIds([]);
                  }
                }}
                className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
              />
              <span>সব নির্বাচন</span>
            </label>
          )}
        </div>

        {selectedUnsourcedIds.length > 0 && onUpdateProduct && data.sources.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <span className="text-xs font-bold text-slate-800">
              নির্বাচিত: {formatBanglaCount(selectedUnsourcedIds.length, 'টি পণ্য')}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bulkSourceId}
                onChange={(e) => setBulkSourceId(e.target.value)}
                aria-label="বাল্ক সোর্স বাছাই"
                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:border-[#0F766E] focus:outline-none"
              >
                <option value="">সোর্স বাছাই করুন…</option>
                {data.sources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name} ({src.typeLabelBn})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!bulkSourceId || isBulkAssigning}
                onClick={handleBulkAssignUnsourced}
                className="h-8 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0D665F] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                {isBulkAssigning ? 'যুক্ত হচ্ছে…' : 'একসাথে সোর্স যুক্ত করুন'}
              </button>
            </div>
          </div>
        )}

        {data.unsourcedProducts.length === 0 ? (
          <div className="py-3 text-center text-[13px] text-emerald-800 bg-emerald-50/60 border border-emerald-200 rounded-xl">
            দোকানের সব পণ্যের সোর্সিং তথ্য যুক্ত আছে।
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.unsourcedProducts.map((prod) => (
              <div
                key={prod.id}
                data-testid="unsourced-product-row"
                className="py-2 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                {/* Single compact line: Checkbox + Name + SKU left, কেনা/বিক্রয় prices right-aligned */}
                <div className="flex items-center justify-between gap-3 flex-1 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    {onUpdateProduct && data.sources.length > 0 && (
                      <input
                        type="checkbox"
                        checked={selectedUnsourcedIds.includes(prod.id)}
                        onChange={() => toggleUnsourcedSelect(prod.id)}
                        aria-label={`${prod.name} নির্বাচন করুন`}
                        className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer shrink-0"
                      />
                    )}
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="text-[13px] font-semibold text-slate-900 truncate">
                        {prod.name}
                      </span>
                      <span className="text-[12px] text-slate-400 shrink-0 hidden md:inline">
                        {prod.sku}
                      </span>
                    </div>
                  </div>

                  <div className="text-[12px] text-slate-600 tabular-nums shrink-0 text-right whitespace-nowrap">
                    {prod.costPrice ? (
                      <>
                        <span className="text-slate-400">কেনা </span>
                        <span className="font-medium text-slate-700">
                          {formatBanglaCurrency(prod.costPrice)}
                        </span>
                        <span className="text-slate-300 mx-1">·</span>
                      </>
                    ) : null}
                    <span className="text-slate-400">বিক্রয় </span>
                    <span className="font-semibold text-slate-900">
                      {formatBanglaCurrency(prod.price)}
                    </span>
                  </div>
                </div>

                {/* Compact row actions */}
                <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0">
                  <span className="text-[11px] text-slate-400 md:hidden truncate">
                    SKU: {prod.sku}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onEditProduct && (
                      <button
                        type="button"
                        onClick={() => onEditProduct(prod)}
                        className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <span>পণ্য দেখুন</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setEditingSource(null);
                        setPreselectedProductId(prod.id);
                        setIsAddEditOpen(true);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-[#0F766E] hover:bg-[#0D665F] text-white text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>সোর্স যোগ করুন</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* (e) আবার কিনতে হবে — COMPACT RESTOCK LIST                             */}
      {/* ===================================================================== */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <h2 className="text-[15px] font-semibold text-slate-900">
          আবার কিনতে হবে ({formatBanglaCount(data.restockProducts.length, 'পণ্য')})
        </h2>

        {data.restockProducts.length === 0 ? (
          <div className="py-2.5 px-3 text-[12px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-xl">
            বর্তমানে কোনো পণ্যের স্টক কম বা শেষ নেই।
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.restockProducts.map((item) => (
              <div
                key={item.product.id}
                className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
              >
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                  <span className="text-[13px] font-semibold text-slate-900 truncate">
                    {item.product.name}
                  </span>
                  <span className="text-[12px] text-slate-400">
                    {item.product.sku} ·{' '}
                    <span
                      className={
                        item.hasValidSource
                          ? 'font-medium text-slate-700'
                          : 'font-medium text-amber-700'
                      }
                    >
                      {item.sourceName}
                    </span>
                  </span>
                </div>

                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                    item.isOutOfStock
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {item.isOutOfStock
                    ? 'স্টক শেষ'
                    : `স্টক কম: ${toBanglaDigits(item.currentStock)}টি`}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SOURCE DETAIL + খাতা MODAL (Section 3 & 4) */}
      <SourceDetailModal
        source={activeDetailSource}
        onClose={() => setSelectedSourceId(null)}
        onEditSource={(src) => {
          setSelectedSourceId(null);
          setEditingSource(src);
          setPreselectedProductId(null);
          setIsAddEditOpen(true);
        }}
        onDeleteSource={handleDeleteSource}
        onEditProduct={onEditProduct}
        onSaveKhataEntry={handleSaveKhataEntry}
        onDeleteKhataEntry={handleDeleteKhataEntry}
      />

      {/* ADD / EDIT SOURCE POPUP (Section 7) */}
      <AddEditSourceModal
        isOpen={isAddEditOpen}
        onClose={() => {
          setIsAddEditOpen(false);
          setEditingSource(null);
          setPreselectedProductId(null);
        }}
        editingSource={editingSource}
        preselectedProductId={preselectedProductId}
        products={products}
        existingSources={data.sources}
        onSaveSource={handleSaveSource}
      />
    </div>
  );
};
