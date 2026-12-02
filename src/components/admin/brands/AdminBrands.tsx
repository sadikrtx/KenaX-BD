import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Pencil,
  Plus,
  Search,
  Trash2,
  Power,
  AlertTriangle,
  CheckCircle2,
  X,
  Lock,
  LayoutGrid,
  Table2,
  ArrowUpDown,
} from 'lucide-react';
import type { BrandRecord, Order, Product, UserRole } from '../../../types/index.ts';
import {
  computeAllBrandCardMetrics,
  getBrandAvatarStyle,
  getUnbrandedProducts,
} from '../../../utils/brandSystem.ts';
import { hasPermission } from '../../../lib/permissions.ts';
import { useLanguage } from '../../../context/LanguageContext.tsx';
import { BrandFormModal } from './BrandFormModal.tsx';
import { useHistoryModal } from '../../../utils/navigationHistory.ts';
import {
  AdminListViewMode,
  loadUserViewMode,
  saveUserViewMode,
} from '../../../utils/viewModePreference.ts';

export type BrandSortField = 'name' | 'products' | 'sales';
export type BrandStatusFilter = 'all' | 'active' | 'inactive';

export interface AdminBrandsProps {
  brands: BrandRecord[];
  products: Product[];
  orders: Order[];
  currentRole: UserRole;
  staffPermissions?: string[];
  userScope?: string;
  onSaveBrand: (brand: BrandRecord, previousName?: string) => Promise<void> | void;
  onDeleteBrand: (brandId: string) => Promise<void> | void;
  onOpenBrandPerformance: (brand: BrandRecord) => void;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBn(val: string | number): string {
  return String(val).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function fmtNum(val: number, isBn: boolean): string {
  const formatted = Math.round(val).toLocaleString('en-US');
  return isBn ? toBn(formatted) : formatted;
}

function fmtTaka(val: number, isBn: boolean): string {
  return `৳${fmtNum(val, isBn)}`;
}

const BrandLogoTile: React.FC<{ brand: BrandRecord; size?: 'sm' | 'md' }> = ({
  brand,
  size = 'md',
}) => {
  const [failed, setFailed] = useState(false);
  const avatar = getBrandAvatarStyle(brand.name);
  const cleanLogo = (brand.logoUrl || '').trim();

  useEffect(() => {
    setFailed(false);
  }, [cleanLogo]);

  const sizeClass =
    size === 'sm'
      ? 'h-8 w-8 rounded-lg text-xs'
      : 'h-12 w-12 rounded-xl text-lg';

  if (cleanLogo && !failed) {
    return (
      <img
        src={cleanLogo}
        alt={brand.name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeClass} shrink-0 border border-slate-200 bg-white object-contain p-0.5`}
      />
    );
  }

  return (
    <div
      className={`flex ${sizeClass} shrink-0 items-center justify-center border font-bold ${avatar.bg} ${avatar.text}`}
    >
      {avatar.initial}
    </div>
  );
};

export const AdminBrands: React.FC<AdminBrandsProps> = ({
  brands,
  products,
  orders,
  currentRole,
  staffPermissions = [],
  userScope,
  onSaveBrand,
  onDeleteBrand,
  onOpenBrandPerformance,
}) => {
  const { language } = useLanguage();
  const isBn = language !== 'en';
  const effectiveUserScope = userScope || currentRole;

  const canManage =
    currentRole === 'super_admin' ||
    currentRole === 'owner' ||
    currentRole === 'admin' ||
    currentRole === 'manager' ||
    hasPermission(currentRole, staffPermissions, 'products.edit');

  const canDeleteRole =
    currentRole === 'super_admin' ||
    currentRole === 'owner' ||
    currentRole === 'admin' ||
    hasPermission(currentRole, staffPermissions, 'products.delete');

  const [viewMode, setViewMode] = useState<AdminListViewMode>(() =>
    loadUserViewMode('brands', effectiveUserScope)
  );

  useEffect(() => {
    setViewMode(loadUserViewMode('brands', effectiveUserScope));
  }, [effectiveUserScope]);

  const handleChangeViewMode = (mode: AdminListViewMode) => {
    setViewMode(mode);
    saveUserViewMode('brands', mode, effectiveUserScope);
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<BrandStatusFilter>('all');
  const [sortBy, setSortBy] = useState<BrandSortField>('sales');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<BrandRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ brand: BrandRecord; usedCount: number } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useHistoryModal(
    isModalOpen,
    () => {
      setIsModalOpen(false);
      setEditingBrand(null);
    },
    'brands-form-modal'
  );
  useHistoryModal(
    Boolean(deleteTarget),
    () => {
      if (!isDeleting) setDeleteTarget(null);
    },
    'brands-delete-modal'
  );

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3000);
  };

  const activeProducts = useMemo(
    () => (products || []).filter((p) => p && !(p as any).isDeleted),
    [products]
  );

  const unbrandedCount = useMemo(() => getUnbrandedProducts(activeProducts).length, [activeProducts]);
  const brandedProductCount = Math.max(0, activeProducts.length - unbrandedCount);

  const metricsByBrandId = useMemo(
    () => computeAllBrandCardMetrics(brands, activeProducts, orders),
    [brands, activeProducts, orders]
  );

  const statusCounts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    for (const b of brands) {
      if (b.isActive) active += 1;
      else inactive += 1;
    }
    return { all: brands.length, active, inactive };
  }, [brands]);

  const filteredBrands = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = brands.filter((b) => {
      if (statusFilter === 'active' && !b.isActive) return false;
      if (statusFilter === 'inactive' && b.isActive) return false;
      if (q && !b.name.toLowerCase().includes(q)) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      const mA = metricsByBrandId[a.id];
      const mB = metricsByBrandId[b.id];

      if (sortBy === 'name') {
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      if (sortBy === 'products') {
        const diff = (mB?.productCount || 0) - (mA?.productCount || 0);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      // Default: 'sales' (highest sales first, tie-break by product count then name)
      const salesDiff = (mB?.totalSales || 0) - (mA?.totalSales || 0);
      if (salesDiff !== 0) return salesDiff;
      const prodDiff = (mB?.productCount || 0) - (mA?.productCount || 0);
      if (prodDiff !== 0) return prodDiff;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
  }, [brands, searchQuery, statusFilter, sortBy, metricsByBrandId]);

  const handleToggleActive = async (brand: BrandRecord) => {
    if (!canManage) return;
    const nextActive = !brand.isActive;
    await onSaveBrand({ ...brand, isActive: nextActive, updatedAt: new Date().toISOString() });
    showToast(
      nextActive
        ? isBn
          ? `"${brand.name}" চালু করা হয়েছে`
          : `"${brand.name}" activated`
        : isBn
          ? `"${brand.name}" বন্ধ করা হয়েছে — কোনো পণ্যের তথ্য বদলানো হয়নি`
          : `"${brand.name}" deactivated — product records remain untouched`
    );
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleteTarget.usedCount > 0) return;
    setIsDeleting(true);
    try {
      await onDeleteBrand(deleteTarget.brand.id);
      showToast(
        isBn
          ? `"${deleteTarget.brand.name}" মুছে ফেলা হয়েছে`
          : `"${deleteTarget.brand.name}" deleted`
      );
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const editingProductCount = editingBrand
    ? (metricsByBrandId[editingBrand.id]?.productCount ?? 0)
    : 0;

  return (
    <div className="min-h-full bg-[#FFF9EC] rounded-3xl border border-[#EAE0C8] p-3.5 sm:p-6 space-y-5 text-slate-900 max-w-full overflow-x-clip">
      {/* Feedback Toast */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-2 rounded-full bg-[#0F766E] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-lg"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header Row: Title + View Toggle + Primary Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F766E] text-white shadow-sm">
            <Award className="h-5 w-5" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 truncate">
            {isBn ? 'ব্র্যান্ড' : 'Brands'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* View Toggle: Card | Table */}
          <div
            role="group"
            aria-label={isBn ? 'ভিউ নির্বাচন' : 'Select view'}
            className="inline-flex items-center rounded-xl border border-[#EAE0C8] bg-white p-0.5 shadow-xs"
          >
            <button
              type="button"
              onClick={() => handleChangeViewMode('card')}
              aria-pressed={viewMode === 'card'}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'card'
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>{isBn ? 'কার্ড' : 'Card'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleChangeViewMode('table')}
              aria-pressed={viewMode === 'table'}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'table'
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>{isBn ? 'টেবিল' : 'Table'}</span>
            </button>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={() => {
                setEditingBrand(null);
                setIsModalOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0F766E] px-4 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-[#0D655E] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>{isBn ? 'নতুন ব্র্যান্ড' : 'New Brand'}</span>
            </button>
          )}
        </div>
      </div>

      {/* 1a. Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-[#EAE0C8] bg-white px-4 py-3.5 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">
            {isBn ? 'মোট ব্র্যান্ড' : 'Total Brands'}
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {fmtNum(brands.length, isBn)}
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAE0C8] bg-white px-4 py-3.5 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">
            {isBn ? 'মোট পণ্য ব্র্যান্ডসহ' : 'Products With Brand'}
          </div>
          <div className="mt-1 text-2xl font-bold text-[#0F766E] tabular-nums">
            {fmtNum(brandedProductCount, isBn)}
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAE0C8] bg-white px-4 py-3.5 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">
            {isBn ? 'ব্র্যান্ড ছাড়া পণ্য' : 'Products Without Brand'}
          </div>
          <div
            className={`mt-1 text-2xl font-bold tabular-nums ${
              unbrandedCount > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {isBn ? `${fmtNum(unbrandedCount, true)}টি` : fmtNum(unbrandedCount, false)}
          </div>
        </div>
      </div>

      {/* Search + Status Filter + Sort Controls + Sales Counting Rule */}
      <div className="rounded-2xl border border-[#EAE0C8] bg-white px-4 py-3 shadow-sm space-y-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isBn ? 'ব্র্যান্ড খুঁজুন…' : 'Search brands…'}
              aria-label={isBn ? 'ব্র্যান্ড খুঁজুন' : 'Search brands'}
              className="w-full h-9 rounded-xl border border-slate-200 bg-[#FFF9EC]/50 pl-9 pr-8 py-1.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={isBn ? 'অনুসন্ধান মুছুন' : 'Clear search'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Status Filter: All / Active / Inactive */}
          <div
            role="group"
            aria-label={isBn ? 'অবস্থা ফিল্টার' : 'Status filter'}
            className="inline-flex items-center rounded-xl border border-slate-200 bg-[#FAF8F2] p-0.5 shrink-0"
          >
            {(
              [
                { id: 'all', label: isBn ? 'সব' : 'All', count: statusCounts.all },
                { id: 'active', label: isBn ? 'চালু' : 'Active', count: statusCounts.active },
                { id: 'inactive', label: isBn ? 'বন্ধ' : 'Inactive', count: statusCounts.inactive },
              ] as const
            ).map((opt) => {
              const selected = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  aria-pressed={selected}
                  className={`h-8 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    selected
                      ? 'bg-white text-[#0F766E] shadow-xs border border-[#EAE0C8]'
                      : 'text-slate-600 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  {opt.label} ({fmtNum(opt.count, isBn)})
                </button>
              );
            })}
          </div>

          {/* Sort Dropdown */}
          <div className="inline-flex items-center gap-1.5 ml-auto shrink-0">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <label htmlFor="brands-sort-select" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
              {isBn ? 'সাজান:' : 'Sort:'}
            </label>
            <select
              id="brands-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as BrandSortField)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-[#0F766E] focus:outline-none cursor-pointer"
            >
              <option value="sales">{isBn ? 'মোট বিক্রি' : 'Total Sales'}</option>
              <option value="products">{isBn ? 'পণ্য সংখ্যা' : 'Product Count'}</option>
              <option value="name">{isBn ? 'নাম' : 'Name'}</option>
            </select>
          </div>
        </div>

        <div className="text-xs text-slate-500 pt-1 border-t border-slate-100">
          {isBn
            ? 'বিক্রি হিসাব: ডেলিভার্ড ও কনফার্মড অর্ডার (বাতিল, রিটার্ন ও অপেক্ষমাণ বাদে)'
            : 'Sales rule: Delivered & Confirmed orders (excluding cancelled, returned & pending)'}
        </div>
      </div>

      {/* 1b. Brand List (Card View or Table View) */}
      {filteredBrands.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#EAE0C8] bg-white px-5 py-12 text-center space-y-3">
          <Award className="mx-auto h-10 w-10 text-slate-300" />
          <div className="text-sm font-semibold text-slate-700">
            {brands.length === 0
              ? isBn
                ? 'এখনো কোনো ব্র্যান্ড নেই — নতুন ব্র্যান্ড যোগ করে শুরু করুন।'
                : 'No brands yet — add your first brand to get started.'
              : isBn
                ? 'নির্বাচিত ফিল্টারে কোনো ব্র্যান্ড পাওয়া যায়নি।'
                : 'No brands match your search or filter.'}
          </div>
          {brands.length === 0 && canManage && (
            <button
              type="button"
              onClick={() => {
                setEditingBrand(null);
                setIsModalOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0D655E] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{isBn ? 'নতুন ব্র্যান্ড যোগ করুন' : 'Add Brand'}</span>
            </button>
          )}
        </div>
      ) : viewMode === 'table' ? (
        /* Compact Table View */
        <div className="rounded-2xl border border-[#EAE0C8] bg-white shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-[#EAE0C8] bg-[#FAF8F2] text-xs font-bold text-slate-600">
                  <th className="py-2.5 pl-4 pr-2 w-14">{isBn ? 'লোগো' : 'Logo'}</th>
                  <th className="py-2.5 px-3">{isBn ? 'ব্র্যান্ডের নাম' : 'Brand Name'}</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">{isBn ? 'পণ্য সংখ্যা' : 'Products'}</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">{isBn ? 'বিক্রয় (ডেলিভার্ড)' : 'Sales (Delivered)'}</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">{isBn ? 'বিক্রয় (সব অর্ডার)' : 'Sales (All Orders)'}</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap">{isBn ? 'অবস্থা' : 'Status'}</th>
                  <th className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBrands.map((brand) => {
                  const m = metricsByBrandId[brand.id] || {
                    productCount: 0,
                    totalSales: 0,
                    deliveredSales: 0,
                    allOrdersSales: 0,
                    eligibleOrderCount: 0,
                    unitsSold: 0,
                  };
                  const isInactive = !brand.isActive;
                  const lockMessage = isBn
                    ? `${fmtNum(m.productCount, true)}টি পণ্যে ব্যবহৃত — মুছে ফেলা যাবে না, শুধু বন্ধ করা যাবে`
                    : `Used in ${m.productCount} products — cannot be deleted, switch off instead`;

                  return (
                    <tr
                      key={brand.id}
                      className={`transition-colors hover:bg-[#FFF9EC]/60 ${
                        isInactive ? 'bg-amber-50/20' : 'bg-white'
                      }`}
                    >
                      <td className="py-2 pl-4 pr-2 align-middle">
                        <BrandLogoTile brand={brand} size="sm" />
                      </td>

                      <td className="py-2 px-3 align-middle">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-slate-900 truncate max-w-[220px]">
                            {brand.name}
                          </span>
                          {isInactive && (
                            <span className="text-[11px] font-semibold text-amber-700 shrink-0">
                              ({isBn ? 'বন্ধ' : 'Inactive'})
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2 px-3 text-right align-middle tabular-nums font-medium text-slate-700 whitespace-nowrap">
                        {isBn ? `${fmtNum(m.productCount, true)}টি` : fmtNum(m.productCount, false)}
                      </td>

                      <td className="py-2 px-3 text-right align-middle tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                        {fmtTaka(m.deliveredSales, isBn)}
                      </td>

                      <td className="py-2 px-3 text-right align-middle tabular-nums font-semibold text-[#0F766E] whitespace-nowrap">
                        {fmtTaka(m.allOrdersSales, isBn)}
                      </td>

                      <td className="py-2 px-3 text-center align-middle whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={brand.isActive}
                            aria-label={`${brand.name} ${isBn ? 'চালু বা বন্ধ' : 'active toggle'}`}
                            disabled={!canManage}
                            onClick={() => handleToggleActive(brand)}
                            title={brand.isActive ? (isBn ? 'চালু' : 'Active') : isBn ? 'বন্ধ' : 'Inactive'}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                              brand.isActive ? 'bg-[#0F766E]' : 'bg-slate-300'
                            } ${canManage ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                brand.isActive ? 'translate-x-[18px]' : 'translate-x-1'
                              }`}
                            />
                          </button>
                          <span className="text-[11px] font-semibold text-slate-600 min-w-[28px] text-left">
                            {brand.isActive ? (isBn ? 'চালু' : 'On') : isBn ? 'বন্ধ' : 'Off'}
                          </span>
                        </div>
                      </td>

                      <td className="py-2 pl-3 pr-4 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenBrandPerformance(brand)}
                            title={isBn ? 'পারফরম্যান্স' : 'Performance'}
                            aria-label={isBn ? 'পারফরম্যান্স' : 'Performance'}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-teal-200/80 bg-teal-50/70 text-[#0F766E] hover:bg-teal-100 transition-colors cursor-pointer"
                          >
                            <BarChart3 className="h-3.5 w-3.5" />
                          </button>

                          {canManage && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBrand(brand);
                                setIsModalOpen(true);
                              }}
                              title={isBn ? 'এডিট' : 'Edit'}
                              aria-label={isBn ? 'এডিট' : 'Edit'}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 transition-colors cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}

                          {canManage && (
                            <button
                              type="button"
                              onClick={() => handleToggleActive(brand)}
                              title={
                                brand.isActive
                                  ? isBn
                                    ? 'আর্কাইভ / বন্ধ'
                                    : 'Archive / Turn Off'
                                  : isBn
                                    ? 'চালু করুন'
                                    : 'Activate'
                              }
                              aria-label={
                                brand.isActive
                                  ? isBn
                                    ? 'আর্কাইভ / বন্ধ'
                                    : 'Archive / Turn Off'
                                  : isBn
                                    ? 'চালু করুন'
                                    : 'Activate'
                              }
                              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                                brand.isActive
                                  ? 'border-amber-200/90 bg-amber-50/70 text-amber-800 hover:bg-amber-100'
                                  : 'border-emerald-200/90 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                          )}

                          {canDeleteRole && (
                            m.productCount === 0 ? (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget({ brand, usedCount: 0 })}
                                title={isBn ? 'মুছুন' : 'Delete'}
                                aria-label={isBn ? 'মুছুন' : 'Delete'}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200/80 bg-rose-50/70 text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <span
                                title={lockMessage}
                                aria-label={lockMessage}
                                className="inline-flex h-8 w-8 items-center justify-center text-slate-400"
                              >
                                <Lock className="h-3.5 w-3.5" />
                              </span>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Preserved Card View */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredBrands.map((brand) => {
            const m = metricsByBrandId[brand.id] || {
              productCount: 0,
              totalSales: 0,
              deliveredSales: 0,
              allOrdersSales: 0,
              eligibleOrderCount: 0,
              unitsSold: 0,
            };
            const isInactive = !brand.isActive;

            return (
              <article
                key={brand.id}
                className={`rounded-2xl border bg-white p-4 shadow-sm transition-colors space-y-3.5 ${
                  isInactive ? 'border-amber-200/90 bg-amber-50/20' : 'border-[#EAE0C8]'
                }`}
              >
                {/* Top Row: Logo + Name + Counts + Active Toggle */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <BrandLogoTile brand={brand} size="md" />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-slate-900 truncate">{brand.name}</h2>
                        {isInactive && (
                          <span className="text-xs font-bold text-amber-700">
                            ({isBn ? 'বন্ধ' : 'Inactive'})
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-600 tabular-nums">
                        <span>
                          {isBn
                            ? `${fmtNum(m.productCount, true)}টি পণ্যে ব্যবহৃত`
                            : `Used in ${m.productCount} products`}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="font-semibold text-emerald-700">
                          {isBn
                            ? `বিক্রয় (ডেলিভার্ড): ${fmtTaka(m.deliveredSales, true)}`
                            : `Sales (Delivered): ${fmtTaka(m.deliveredSales, false)}`}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="font-semibold text-[#0F766E]">
                          {isBn
                            ? `বিক্রয় (সব অর্ডার): ${fmtTaka(m.allOrdersSales, true)}`
                            : `Sales (All Orders): ${fmtTaka(m.allOrdersSales, false)}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Active Toggle Switch */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-semibold text-slate-600">
                      {brand.isActive ? (isBn ? 'চালু' : 'On') : isBn ? 'বন্ধ' : 'Off'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={brand.isActive}
                      aria-label={`${brand.name} ${isBn ? 'চালু বা বন্ধ' : 'active toggle'}`}
                      disabled={!canManage}
                      onClick={() => handleToggleActive(brand)}
                      className={`relative inline-flex h-11 w-14 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                        canManage ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'
                      }`}
                    >
                      <span
                        className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                          brand.isActive ? 'bg-[#0F766E]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                            brand.isActive ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>
                  </div>
                </div>

                {/* Row Actions */}
                <div className="pt-2.5 border-t border-slate-100 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenBrandPerformance(brand)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/80 px-3 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-teal-100/80 transition-colors cursor-pointer"
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                      <span>{isBn ? 'পারফরম্যান্স' : 'Performance'}</span>
                    </button>

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBrand(brand);
                          setIsModalOpen(true);
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100/80 transition-colors cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>{isBn ? 'এডিট' : 'Edit'}</span>
                      </button>
                    )}

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => handleToggleActive(brand)}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          brand.isActive
                            ? 'border-amber-200 bg-amber-50/80 text-amber-800 hover:bg-amber-100/80'
                            : 'border-emerald-200 bg-emerald-50/80 text-emerald-700 hover:bg-emerald-100/80'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                        <span>
                          {brand.isActive
                            ? isBn
                              ? 'আর্কাইভ / বন্ধ'
                              : 'Archive / Off'
                            : isBn
                              ? 'চালু করুন'
                              : 'Activate'}
                        </span>
                      </button>
                    )}

                    {canDeleteRole && m.productCount === 0 && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ brand, usedCount: 0 })}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/80 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100/80 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{isBn ? 'মুছুন' : 'Delete'}</span>
                      </button>
                    )}
                  </div>

                  {/* Quiet single-line lock note when brand is in use (NOT a disabled pill button) */}
                  {canDeleteRole && m.productCount > 0 && (
                    <p className="flex items-center gap-1.5 text-xs text-slate-500 leading-snug">
                      <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>
                        {isBn
                          ? `${fmtNum(m.productCount, true)}টি পণ্যে ব্যবহৃত — মুছে ফেলা যাবে না, শুধু বন্ধ করা যাবে`
                          : `Used in ${m.productCount} products — cannot be deleted, switch off instead`}
                      </span>
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Brand Popup */}
      <BrandFormModal
        isOpen={isModalOpen}
        editingBrand={editingBrand}
        editingProductCount={editingProductCount}
        existingBrands={brands}
        onClose={() => {
          setIsModalOpen(false);
          setEditingBrand(null);
        }}
        onSave={async (savedBrand, previousName) => {
          await onSaveBrand(savedBrand, previousName);
          showToast(
            editingBrand
              ? isBn
                ? `"${savedBrand.name}" আপডেট হয়েছে`
                : `"${savedBrand.name}" updated`
              : isBn
                ? `"${savedBrand.name}" যুক্ত হয়েছে`
                : `"${savedBrand.name}" added`
          );
        }}
      />

      {/* Delete Confirmation Popup (ONLY for 0-product brands) */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#EAE0C8] bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  {isBn ? 'ব্র্যান্ড মুছে ফেলবেন?' : 'Delete this brand?'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {isBn
                    ? `"${deleteTarget.brand.name}" কোনো পণ্যে ব্যবহৃত নয়। এটি স্থায়ীভাবে মুছে ফেলা হবে।`
                    : `"${deleteTarget.brand.name}" is used by 0 products and will be permanently deleted.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 bg-white px-4 py-1.5 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>
                  {isDeleting
                    ? isBn
                      ? 'মুছছে…'
                      : 'Deleting…'
                    : isBn
                      ? 'হ্যাঁ, মুছুন'
                      : 'Yes, Delete'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
