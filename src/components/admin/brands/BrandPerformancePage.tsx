import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BarChart3,
  Download,
  Filter,
  LayoutDashboard,
  MessageSquareQuote,
  Package,
  Printer,
  ShieldAlert,
  ShoppingBag,
  Star,
  TrendingDown,
  TrendingUp,
  Users,
  Warehouse,
  AlertTriangle,
  ChevronRight,
} from 'lucide-react';
import type {
  BrandRecord,
  CartActivity,
  CustomerRecord,
  Order,
  Product,
  Review,
  StockLog,
} from '../../../types/index.ts';
import { useLanguage } from '../../../context/LanguageContext.tsx';
import { getBrandAvatarStyle } from '../../../utils/brandSystem.ts';
import {
  getSynchronouslyResolvedMedia,
  resolveOriginalImageMedia,
} from '../../../lib/firebase.ts';
import { getOptimizedImageUrl } from '../../../utils/imageOptimizer.ts';
import {
  formatPerfDate,
  formatPerfDecimal,
  formatPerfNumber,
  formatPerfTaka,
  getStatusLabelAndTone,
  type PerformanceDateRange,
} from '../products/productPerformanceEngine.ts';
import {
  computeBrandPerformance,
  type BrandPerformanceTab,
} from './brandPerformanceEngine.ts';
import {
  getCurrentNavId,
  loadNavViewSnapshot,
  saveNavViewSnapshot,
} from '../../../utils/navigationHistory.ts';

export interface BrandPerformancePageProps {
  brand: BrandRecord | null;
  products: Product[];
  orders: Order[];
  stockLogs: StockLog[];
  reviews: Review[];
  customers: CustomerRecord[];
  cartActivities: CartActivity[];
  onBackToBrands: () => void;
  onOpenProductPerformance: (product: Product) => void;
  onNavigateToOrder: (orderId: string) => void;
}

const DATE_RANGES: Array<{ key: PerformanceDateRange; bn: string; en: string }> = [
  { key: '7d', bn: '৭ দিন', en: '7 Days' },
  { key: '30d', bn: '৩০ দিন', en: '30 Days' },
  { key: '90d', bn: '৯০ দিন', en: '90 Days' },
  { key: 'all', bn: 'সর্বমোট', en: 'All Time' },
];

interface BrandTabDef {
  id: BrandPerformanceTab;
  bn: string;
  en: string;
  icon: React.FC<{ className?: string }>;
  activeBg: string;
  activeText: string;
  activeBorder: string;
  iconColor: string;
}

const BRAND_TABS: BrandTabDef[] = [
  {
    id: 'overview',
    bn: 'সারাংশ',
    en: 'Summary',
    icon: LayoutDashboard,
    activeBg: 'bg-teal-50',
    activeText: 'text-[#0F766E]',
    activeBorder: 'border-[#0F766E]',
    iconColor: 'text-[#0F766E]',
  },
  {
    id: 'products',
    bn: 'পণ্যসমূহ',
    en: 'Products',
    icon: Package,
    activeBg: 'bg-indigo-50',
    activeText: 'text-indigo-700',
    activeBorder: 'border-indigo-500',
    iconColor: 'text-indigo-600',
  },
  {
    id: 'orders',
    bn: 'অর্ডার',
    en: 'Orders',
    icon: ShoppingBag,
    activeBg: 'bg-sky-50',
    activeText: 'text-sky-700',
    activeBorder: 'border-sky-500',
    iconColor: 'text-sky-600',
  },
  {
    id: 'customers',
    bn: 'কাস্টমার',
    en: 'Customers',
    icon: Users,
    activeBg: 'bg-violet-50',
    activeText: 'text-violet-700',
    activeBorder: 'border-violet-500',
    iconColor: 'text-violet-600',
  },
  {
    id: 'stock',
    bn: 'স্টক',
    en: 'Stock',
    icon: Warehouse,
    activeBg: 'bg-emerald-50',
    activeText: 'text-emerald-700',
    activeBorder: 'border-emerald-500',
    iconColor: 'text-emerald-600',
  },
  {
    id: 'losses',
    bn: 'রিটার্ন, ড্যামেজ ও লস্ট',
    en: 'Returns, Damage & Lost',
    icon: ShieldAlert,
    activeBg: 'bg-rose-50',
    activeText: 'text-[#BE123C]',
    activeBorder: 'border-rose-500',
    iconColor: 'text-[#BE123C]',
  },
  {
    id: 'reviews',
    bn: 'রিভিউ',
    en: 'Reviews',
    icon: MessageSquareQuote,
    activeBg: 'bg-yellow-50',
    activeText: 'text-yellow-800',
    activeBorder: 'border-yellow-600',
    iconColor: 'text-yellow-700',
  },
  {
    id: 'traffic',
    bn: 'ট্র্যাফিক',
    en: 'Traffic',
    icon: Filter,
    activeBg: 'bg-amber-50',
    activeText: 'text-amber-800',
    activeBorder: 'border-[#F2A007]',
    iconColor: 'text-amber-600',
  },
];

const ProductThumbSmall: React.FC<{ product: Product }> = ({ product }) => {
  const raw = Array.isArray(product.images) ? product.images.find((u) => u && u.trim()) || '' : '';
  const [src, setSrc] = useState<string>('');
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    let active = true;
    setBroken(false);
    if (!raw) {
      setSrc('');
      return;
    }
    if (raw.startsWith('media://')) {
      const sync = getSynchronouslyResolvedMedia(raw);
      if (sync && !sync.startsWith('media://')) {
        setSrc(sync);
        return;
      }
      resolveOriginalImageMedia(raw, product.id)
        .then((res) => {
          if (active && res && !res.startsWith('media://')) setSrc(res);
        })
        .catch(() => {});
      return;
    }
    setSrc(raw.startsWith('data:') ? raw : getOptimizedImageUrl(raw, 120));
    return () => {
      active = false;
    };
  }, [raw, product.id]);

  if (!src || broken) {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-[#FFF9EC] text-slate-400">
        <Package className="h-4 w-4" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={product.banglaName || product.name}
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 bg-white object-cover"
    />
  );
};

export const BrandPerformancePage: React.FC<BrandPerformancePageProps> = ({
  brand,
  products,
  orders,
  stockLogs,
  reviews,
  customers,
  cartActivities,
  onBackToBrands,
  onOpenProductPerformance,
  onNavigateToOrder,
}) => {
  const { language } = useLanguage();
  const isBn = language !== 'en';

  const [activeTab, setActiveTab] = useState<BrandPerformanceTab>(() => {
    const snap = loadNavViewSnapshot(getCurrentNavId());
    if (snap?.ptab && BRAND_TABS.some((t) => t.id === snap.ptab)) {
      return snap.ptab as BrandPerformanceTab;
    }
    return 'overview';
  });
  const [dateRange, setDateRange] = useState<PerformanceDateRange>(() => {
    const snap = loadNavViewSnapshot(getCurrentNavId());
    if (snap?.pRange && DATE_RANGES.some((d) => d.key === snap.pRange)) {
      return snap.pRange as PerformanceDateRange;
    }
    return '30d';
  });
  const [logoBroken, setLogoBroken] = useState(false);

  useEffect(() => {
    saveNavViewSnapshot(getCurrentNavId(), { ptab: activeTab, pRange: dateRange });
  }, [activeTab, dateRange]);

  useEffect(() => {
    setLogoBroken(false);
  }, [brand?.id]);

  const perf = useMemo(() => {
    if (!brand) return null;
    return computeBrandPerformance({
      brand,
      allProducts: products,
      orders,
      stockLogs,
      reviews,
      customers,
      cartActivities,
      dateRange,
      isBn,
    });
  }, [brand, products, orders, stockLogs, reviews, customers, cartActivities, dateRange, isBn]);

  if (!brand || !perf) {
    return (
      <div className="rounded-3xl border border-[#EAE0C8] bg-[#FFF9EC] p-8 text-center space-y-4">
        <Award className="mx-auto h-10 w-10 text-slate-400" />
        <h2 className="text-base font-bold text-slate-900">
          {isBn ? 'ব্র্যান্ডটি খুঁজে পাওয়া যায়নি' : 'Brand not found'}
        </h2>
        <button
          type="button"
          onClick={onBackToBrands}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#0F766E] px-5 py-2 text-xs sm:text-sm font-semibold text-white cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{isBn ? 'ব্র্যান্ড তালিকায় ফিরুন' : 'Back to Brands'}</span>
        </button>
      </div>
    );
  }

  const avatar = getBrandAvatarStyle(brand.name);

  const handleExportCsv = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const headers = ['Product', 'SKU', 'Category', 'Units Sold', 'Revenue (BDT)', 'Available Stock', 'Stock Value (BDT)'];
    const rows = perf.rankedProducts.map((r) => [
      r.product.name,
      r.product.sku || r.product.id,
      r.product.category || '',
      r.unitsSold,
      Math.round(r.revenue),
      r.availableStock,
      Math.round(r.stockValue),
    ]);
    const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brand-performance-${brand.id}-${dateRange}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-full rounded-3xl border border-[#EAE0C8] bg-[#FFF9EC] p-3 sm:p-5 space-y-4 sm:space-y-5 text-slate-900 overflow-x-hidden">
      {/* HEADER CARD */}
      <section className="rounded-2xl border border-[#EAE0C8] bg-white p-4 sm:p-5 shadow-sm space-y-4">
        {/* Top Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 no-print">
          <button
            type="button"
            onClick={onBackToBrands}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#EAE0C8] bg-[#FFF9EC] px-4 py-1.5 text-xs sm:text-sm font-semibold text-slate-800 hover:border-[#0F766E] transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{isBn ? 'ব্র্যান্ড তালিকায় ফিরুন' : 'Back to Brands'}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {/* Date Filter */}
            <div className="inline-flex items-center rounded-full border border-[#EAE0C8] bg-[#FFF9EC] p-1">
              {DATE_RANGES.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => setDateRange(r.key)}
                  className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    dateRange === r.key
                      ? 'bg-[#0F766E] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isBn ? r.bn : r.en}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50/70 px-3.5 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-teal-100/70 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isBn ? 'CSV এক্সপোর্ট' : 'Export CSV'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
            </button>
          </div>
        </div>

        {/* Brand Identity Strip */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {brand.logoUrl && !logoBroken ? (
              <img
                src={brand.logoUrl}
                alt={brand.name}
                referrerPolicy="no-referrer"
                onError={() => setLogoBroken(true)}
                className="h-14 w-14 sm:h-16 sm:w-16 shrink-0 rounded-2xl border border-[#EAE0C8] bg-white object-contain p-1.5"
              />
            ) : (
              <div
                className={`flex h-14 w-14 sm:h-16 sm:w-16 shrink-0 items-center justify-center rounded-2xl border text-2xl font-bold ${avatar.bg} ${avatar.text}`}
              >
                {avatar.initial}
              </div>
            )}

            <div className="min-w-0 space-y-1">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 truncate">
                {brand.name}
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-600 tabular-nums">
                <span>
                  {isBn
                    ? `মোট পণ্য: ${formatPerfNumber(perf.productCount, true)}টি`
                    : `Products: ${perf.productCount}`}
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className={`font-semibold ${brand.isActive ? 'text-[#0F766E]' : 'text-amber-700'}`}>
                  {brand.isActive ? (isBn ? 'সক্রিয়' : 'Active') : isBn ? 'বন্ধ' : 'Inactive'}
                </span>
              </div>
            </div>
          </div>

          <div className="text-xs text-slate-500">
            {isBn
              ? 'হিসাবের নিয়ম: ডেলিভার্ড ও কনফার্মড অর্ডার'
              : 'Rule: Delivered & Confirmed orders'}
          </div>
        </div>

        {/* 8 TABS STRIP */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-2 border-t border-slate-100 no-print">
          {BRAND_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? `${tab.activeBg} ${tab.activeText} ${tab.activeBorder}`
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${isActive ? tab.iconColor : 'text-slate-400'}`} />
                <span>{isBn ? tab.bn : tab.en}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* =================================================================== */}
      {/* TAB 1: সারাংশ (OVERVIEW)                                              */}
      {/* =================================================================== */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          {/* Primary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'মোট বিক্রি' : 'Total Sales'}</div>
              <div className="mt-1.5 text-2xl font-bold text-[#0F766E] tabular-nums">
                {formatPerfTaka(perf.totalSales, isBn)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                {isBn
                  ? `ডেলিভার্ড: ${formatPerfTaka(perf.deliveredSales, true)}`
                  : `Delivered: ${formatPerfTaka(perf.deliveredSales, false)}`}
              </div>
            </div>

            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'মোট অর্ডার ও ইউনিট' : 'Orders & Units'}</div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {formatPerfNumber(perf.totalOrders, isBn)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                {isBn
                  ? `বিক্রিত ইউনিট: ${formatPerfNumber(perf.totalUnitsSold, true)}টি`
                  : `Units sold: ${perf.totalUnitsSold}`}
              </div>
            </div>

            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'মোট লাভ' : 'Total Profit'}</div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {perf.knownProfit !== null
                  ? formatPerfTaka(perf.knownProfit, isBn)
                  : isBn
                    ? '—'
                    : '—'}
              </div>
              <div className="mt-1 text-[11px] text-amber-700 leading-snug">
                {perf.knownProfit === null
                  ? isBn
                    ? 'এই ব্র্যান্ডের বিক্রিত পণ্যে কেনা দাম দেওয়া নেই'
                    : 'No cost price set for sold products'
                  : perf.soldItemsMissingCostCount > 0 || perf.productsMissingCostCount > 0
                    ? isBn
                      ? `${formatPerfNumber(perf.productsMissingCostCount, true)}টি পণ্যের কেনা দাম নেই — বাকি পণ্যের লাভ`
                      : `${perf.productsMissingCostCount} products missing cost — partial profit`
                    : isBn
                      ? 'সব পণ্যের কেনা দাম থেকে হিসাব করা'
                      : 'Computed from product cost prices'}
              </div>
            </div>

            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'মোট স্টক মূল্য' : 'Total Stock Value'}</div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {formatPerfTaka(perf.totalStockValue, isBn)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                {isBn
                  ? `মোট স্টক: ${formatPerfNumber(perf.totalPhysicalStock, true)}টি`
                  : `Total stock: ${perf.totalPhysicalStock} units`}
              </div>
            </div>
          </div>

          {/* Store Share Donut + Comparison Strip + Month-over-Month Growth */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Brand Share of Total Store Sales */}
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm space-y-3">
              <h2 className="text-sm font-bold text-slate-900">
                {isBn ? 'মোট স্টোর বিক্রিতে এই ব্র্যান্ডের অংশ' : 'Share of Total Store Sales'}
              </h2>
              {perf.storeTotalSales <= 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  {isBn ? 'এই সময়ে দোকানে কোনো বিক্রি রেকর্ড হয়নি' : 'No store sales recorded in this period'}
                </div>
              ) : (
                <div className="flex items-center gap-4">
                  {(() => {
                    const pct = Math.max(0, Math.min(100, perf.brandSharePercent || 0));
                    const radius = 34;
                    const circ = 2 * Math.PI * radius;
                    const dash = (pct / 100) * circ;
                    return (
                      <svg viewBox="0 0 88 88" className="h-24 w-24 shrink-0">
                        <circle cx="44" cy="44" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="10" />
                        <circle
                          cx="44"
                          cy="44"
                          r={radius}
                          fill="none"
                          stroke="#0F766E"
                          strokeWidth="10"
                          strokeDasharray={`${dash} ${circ}`}
                          transform="rotate(-90 44 44)"
                          strokeLinecap="round"
                        />
                        <text
                          x="44"
                          y="48"
                          textAnchor="middle"
                          className="fill-slate-900 text-[13px] font-bold"
                        >
                          {formatPerfDecimal(pct, 1, isBn)}%
                        </text>
                      </svg>
                    );
                  })()}
                  <div className="space-y-1.5 text-xs tabular-nums min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#0F766E]" />
                      <span className="text-slate-600 truncate">{brand.name}:</span>
                      <strong className="text-slate-900">{formatPerfTaka(perf.totalSales, isBn)}</strong>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                      <span className="text-slate-600">{isBn ? 'বাকি দোকান:' : 'Rest of store:'}</span>
                      <strong className="text-slate-900">
                        {formatPerfTaka(Math.max(0, perf.storeTotalSales - perf.totalSales), isBn)}
                      </strong>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Comparison Strip: This Brand vs Other Brands Combined */}
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm space-y-3">
              <h2 className="text-sm font-bold text-slate-900">
                {isBn ? 'অন্যান্য ব্র্যান্ডের সাথে তুলনা' : 'This Brand vs Other Brands'}
              </h2>
              <div className="space-y-2.5 text-xs tabular-nums">
                <div className="rounded-xl bg-teal-50/70 border border-teal-100 p-3 flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#0F766E] truncate">{brand.name}</span>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-slate-900">{formatPerfTaka(perf.totalSales, isBn)}</div>
                    <div className="text-[11px] text-slate-600">
                      {isBn ? `${formatPerfNumber(perf.totalOrders, true)}টি অর্ডার` : `${perf.totalOrders} orders`}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">
                    {isBn ? 'অন্য সব ব্র্যান্ড (মোট)' : 'Other Brands Combined'}
                  </span>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-slate-900">{formatPerfTaka(perf.otherBrandsSales, isBn)}</div>
                    <div className="text-[11px] text-slate-600">
                      {isBn
                        ? `${formatPerfNumber(perf.otherBrandsOrders, true)}টি অর্ডার`
                        : `${perf.otherBrandsOrders} orders`}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Month-over-Month Growth + Best vs Weakest Product */}
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm space-y-3">
              <h2 className="text-sm font-bold text-slate-900">
                {isBn ? 'আগের মাসের তুলনায় বৃদ্ধি' : 'Growth vs Previous Month'}
              </h2>
              {perf.monthOverMonthGrowthPercent === null ? (
                <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                  {isBn
                    ? 'আগের মাসের কোনো বিক্রি তথ্য নেই — তাই বৃদ্ধির হার দেখানো হচ্ছে না।'
                    : 'No previous-month sales data available.'}
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 tabular-nums">
                  <div className="flex items-center gap-2">
                    {perf.monthOverMonthGrowthPercent >= 0 ? (
                      <TrendingUp className="h-5 w-5 text-[#0F766E]" />
                    ) : (
                      <TrendingDown className="h-5 w-5 text-[#BE123C]" />
                    )}
                    <span
                      className={`text-lg font-bold ${
                        perf.monthOverMonthGrowthPercent >= 0 ? 'text-[#0F766E]' : 'text-[#BE123C]'
                      }`}
                    >
                      {perf.monthOverMonthGrowthPercent >= 0 ? '+' : ''}
                      {formatPerfDecimal(perf.monthOverMonthGrowthPercent, 1, isBn)}%
                    </span>
                  </div>
                  <div className="text-right text-[11px] text-slate-600">
                    <div>
                      {isBn ? `চলতি: ${formatPerfTaka(perf.currentMonthSales, true)}` : `Current: ${formatPerfTaka(perf.currentMonthSales, false)}`}
                    </div>
                    <div>
                      {isBn
                        ? `আগের: ${formatPerfTaka(perf.previousMonthSales || 0, true)}`
                        : `Prev: ${formatPerfTaka(perf.previousMonthSales || 0, false)}`}
                    </div>
                  </div>
                </div>
              )}

              {/* Best vs Weakest Product */}
              <div className="space-y-2 border-t border-slate-100 pt-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#0F766E] shrink-0">
                    {isBn ? 'সেরা পণ্য:' : 'Best product:'}
                  </span>
                  {perf.bestProduct ? (
                    <button
                      type="button"
                      onClick={() => onOpenProductPerformance(perf.bestProduct!.product)}
                      className="truncate font-semibold text-slate-900 hover:text-[#0F766E] underline cursor-pointer text-right"
                    >
                      {perf.bestProduct.product.name} ({formatPerfTaka(perf.bestProduct.revenue, isBn)})
                    </button>
                  ) : (
                    <span className="text-slate-400">{isBn ? 'বিক্রি নেই' : 'No sales'}</span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-amber-700 shrink-0">
                    {isBn ? 'সবচেয়ে কম বিক্রি:' : 'Weakest product:'}
                  </span>
                  {perf.weakestProduct ? (
                    <button
                      type="button"
                      onClick={() => onOpenProductPerformance(perf.weakestProduct!.product)}
                      className="truncate font-semibold text-slate-900 hover:text-[#0F766E] underline cursor-pointer text-right"
                    >
                      {perf.weakestProduct.product.name} ({formatPerfTaka(perf.weakestProduct.revenue, isBn)})
                    </button>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Monthly Sales Trend Chart (Deep Teal bars = Sales ৳, Marigold line = Orders) */}
          <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[#0F766E]" />
                <span>{isBn ? 'মাসিক বিক্রির ট্রেন্ড' : 'Monthly Sales Trend'}</span>
              </h2>
              {perf.monthlyTrend.length > 0 && (
                <div className="flex items-center gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[#0F766E]" />
                    <span>{isBn ? 'বিক্রি (৳)' : 'Sales (৳)'}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#F2A007]" />
                    <span>{isBn ? 'অর্ডার সংখ্যা' : 'Orders'}</span>
                  </span>
                </div>
              )}
            </div>

            {perf.monthlyTrend.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-xs sm:text-sm text-slate-500">
                {isBn
                  ? 'এই ব্র্যান্ডের এখনো কোনো ডেলিভার্ড বা কনফার্মড অর্ডার নেই।'
                  : 'No delivered or confirmed orders for this brand yet.'}
              </div>
            ) : (
              <div className="w-full overflow-x-auto">
                {(() => {
                  const pts = perf.monthlyTrend;
                  const maxSales = Math.max(...pts.map((p) => p.sales), 1);
                  const maxOrders = Math.max(...pts.map((p) => p.orders), 1);
                  const svgW = Math.max(540, pts.length * 64 + 84);
                  const svgH = 230;
                  const leftPad = 62;
                  const rightPad = 24;
                  const topPad = 20;
                  const bottomY = 184;
                  const chartH = bottomY - topPad;
                  const slotW = (svgW - leftPad - rightPad) / pts.length;
                  const barW = Math.min(34, Math.max(16, slotW - 18));

                  const linePath = pts
                    .map((pt, i) => {
                      const cx = leftPad + i * slotW + slotW / 2;
                      const cy = bottomY - (pt.orders / maxOrders) * (chartH * 0.85);
                      return `${i === 0 ? 'M' : 'L'} ${cx} ${cy}`;
                    })
                    .join(' ');

                  return (
                    <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full min-w-[340px] h-auto">
                      {[0, 0.5, 1].map((ratio, idx) => {
                        const y = bottomY - ratio * chartH;
                        const val = Math.round(maxSales * ratio);
                        return (
                          <g key={idx}>
                            <line
                              x1={leftPad}
                              y1={y}
                              x2={svgW - rightPad}
                              y2={y}
                              stroke="#E2E8F0"
                              strokeDasharray={idx === 0 ? undefined : '3 3'}
                            />
                            <text
                              x={leftPad - 8}
                              y={y + 4}
                              textAnchor="end"
                              className="fill-slate-500 text-[10px]"
                            >
                              {formatPerfTaka(val, isBn)}
                            </text>
                          </g>
                        );
                      })}

                      {/* Deep Teal Sales Bars */}
                      {pts.map((pt, i) => {
                        const x = leftPad + i * slotW + (slotW - barW) / 2;
                        const h = Math.max(3, (pt.sales / maxSales) * chartH);
                        const y = bottomY - h;
                        return (
                          <g key={pt.monthKey}>
                            <rect x={x} y={y} width={barW} height={h} rx={4} fill="#0F766E">
                              <title>{`${pt.label}: ${formatPerfTaka(pt.sales, isBn)} (${formatPerfNumber(pt.orders, isBn)} orders)`}</title>
                            </rect>
                            <text
                              x={x + barW / 2}
                              y={bottomY + 18}
                              textAnchor="middle"
                              className="fill-slate-600 text-[11px]"
                            >
                              {pt.label}
                            </text>
                          </g>
                        );
                      })}

                      {/* Marigold Orders Line Overlay */}
                      {pts.length > 1 && (
                        <path
                          d={linePath}
                          fill="none"
                          stroke="#F2A007"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}
                      {pts.map((pt, i) => {
                        const cx = leftPad + i * slotW + slotW / 2;
                        const cy = bottomY - (pt.orders / maxOrders) * (chartH * 0.85);
                        return (
                          <circle key={`dot-${pt.monthKey}`} cx={cx} cy={cy} r={4} fill="#F2A007" stroke="#FFFFFF" strokeWidth="1.5">
                            <title>{`${pt.label}: ${formatPerfNumber(pt.orders, isBn)} orders`}</title>
                          </circle>
                        );
                      })}
                    </svg>
                  );
                })()}
              </div>
            )}
          </div>

          {/* Sales Split By Category */}
          <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 sm:p-5 shadow-sm space-y-3">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              {isBn ? 'ক্যাটাগরি অনুযায়ী বিক্রি' : 'Sales by Category'}
            </h2>
            {perf.categorySplit.length === 0 ? (
              <div className="text-xs sm:text-sm text-slate-500">
                {isBn ? 'এই সময়ে ক্যাটাগরি অনুযায়ী কোনো বিক্রি নেই।' : 'No category sales in this period.'}
              </div>
            ) : (
              <div className="space-y-3">
                {perf.categorySplit.map((cat) => (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs sm:text-sm tabular-nums">
                      <span className="font-semibold text-slate-800 truncate">{cat.category}</span>
                      <span className="text-slate-700 shrink-0">
                        <strong className="text-[#0F766E]">{formatPerfTaka(cat.revenue, isBn)}</strong>{' '}
                        <span className="text-slate-500">({formatPerfDecimal(cat.percent, 1, isBn)}%)</span>
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0F766E]"
                        style={{ width: `${Math.max(2, Math.min(100, cat.percent))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: পণ্যসমূহ (PRODUCTS RANKED BY REVENUE)                         */}
      {/* =================================================================== */}
      {activeTab === 'products' && (
        <section className="rounded-2xl border border-[#EAE0C8] bg-white p-4 sm:p-5 shadow-sm space-y-3">
          <h2 className="text-base font-bold text-slate-900">
            {isBn ? 'ব্র্যান্ডের পণ্যসমূহ (আয় অনুযায়ী ক্রম)' : 'Brand Products Ranked by Revenue'}
          </h2>

          {perf.rankedProducts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
              {isBn ? 'এই ব্র্যান্ডে এখনো কোনো পণ্য যুক্ত নেই।' : 'No products are linked to this brand yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 pr-3">{isBn ? 'পণ্য' : 'Product'}</th>
                    <th className="py-2.5 px-3 text-right">{isBn ? 'বিক্রিত ইউনিট' : 'Units Sold'}</th>
                    <th className="py-2.5 px-3 text-right">{isBn ? 'বিক্রি (৳)' : 'Revenue'}</th>
                    <th className="py-2.5 px-3 text-right">{isBn ? 'বাকি স্টক' : 'Stock Left'}</th>
                    <th className="py-2.5 pl-3 text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {perf.rankedProducts.map((row) => (
                    <tr
                      key={row.product.id}
                      onClick={() => onOpenProductPerformance(row.product)}
                      className="hover:bg-[#FFF9EC]/70 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <ProductThumbSmall product={row.product} />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              {isBn ? row.product.banglaName || row.product.name : row.product.name}
                            </div>
                            <div className="text-xs text-slate-500 truncate">
                              {row.product.sku || row.product.id}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-medium text-slate-800 tabular-nums">
                        {formatPerfNumber(row.unitsSold, isBn)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-[#0F766E] tabular-nums whitespace-nowrap">
                        {formatPerfTaka(row.revenue, isBn)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <span
                          className={`font-semibold ${
                            row.isOutOfStock
                              ? 'text-[#BE123C]'
                              : row.isLowStock
                                ? 'text-amber-700'
                                : 'text-slate-800'
                          }`}
                        >
                          {formatPerfNumber(row.availableStock, isBn)}
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 text-right text-slate-400">
                        <ChevronRight className="inline h-4 w-4" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* TAB 3: অর্ডার (ORDERS + CUSTOMERS SECTION INSIDE)                    */}
      {/* =================================================================== */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-[#EAE0C8] bg-white p-4 sm:p-5 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              {isBn ? 'এই ব্র্যান্ডের অর্ডার তালিকা' : 'Orders Containing This Brand'}
            </h2>

            {perf.orders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
                {isBn ? 'নির্বাচিত সময়ে এই ব্র্যান্ডের কোনো অর্ডার নেই।' : 'No orders for this brand in the selected period.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                      <th className="py-2.5 pr-3">{isBn ? 'অর্ডার নং' : 'Order No'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'তারিখ' : 'Date'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'কাস্টমার' : 'Customer'}</th>
                      <th className="py-2.5 px-3 text-right">{isBn ? 'এই ব্র্যান্ডের পরিমাণ' : 'This Brand'}</th>
                      <th className="py-2.5 px-3 text-right">{isBn ? 'সম্পূর্ণ অর্ডার' : 'Order Total'}</th>
                      <th className="py-2.5 pl-3 text-right">{isBn ? 'অবস্থা' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {perf.orders.slice(0, 60).map((row) => {
                      const st = getStatusLabelAndTone(
                        row.order.orderStatus || row.order.status || 'Pending',
                        isBn
                      );
                      return (
                        <tr key={row.orderId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 pr-3 font-mono font-semibold">
                            <button
                              type="button"
                              onClick={() => onNavigateToOrder(row.orderId)}
                              className="text-[#0F766E] hover:underline cursor-pointer"
                            >
                              #{row.order.orderNumber || row.orderId.slice(0, 10)}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap tabular-nums">
                            {formatPerfDate(row.createdAt, isBn)}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900">{row.customerName}</div>
                            <div className="text-xs text-slate-500 font-mono">{row.maskedPhone}</div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-[#0F766E] tabular-nums whitespace-nowrap">
                            {formatPerfTaka(row.brandAmount, isBn)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-700 tabular-nums whitespace-nowrap">
                            {formatPerfTaka(row.orderTotal, isBn)}
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <span className={`font-semibold ${st.text}`}>{st.label}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Customers section inside Orders tab (matching Product Performance pattern) */}
          <section className="rounded-2xl border border-[#EAE0C8] bg-white p-4 sm:p-5 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              {isBn ? 'অর্ডারকারী কাস্টমার' : 'Customers in These Orders'}
            </h2>
            {perf.customers.length === 0 ? (
              <div className="text-xs sm:text-sm text-slate-500">
                {isBn ? 'কোনো কাস্টমার পাওয়া যায়নি।' : 'No buyers in this period.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {perf.customers.slice(0, 10).map((c) => (
                  <div key={c.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs sm:text-sm">
                    <div>
                      <span className="font-semibold text-slate-900">{c.customerName}</span>
                      <span className="mx-2 text-slate-300">·</span>
                      <span className="font-mono text-slate-500">{c.maskedPhone}</span>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="text-slate-600">
                        {isBn ? `${formatPerfNumber(c.ordersCount, true)}টি অর্ডার` : `${c.ordersCount} orders`}
                      </span>
                      <strong className="text-[#0F766E]">{formatPerfTaka(c.totalSpent, isBn)}</strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: কাস্টমার (CUSTOMERS)                                          */}
      {/* =================================================================== */}
      {activeTab === 'customers' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'মোট ক্রেতা' : 'Total Buyers'}</div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {formatPerfNumber(perf.customers.length, isBn)}
              </div>
            </div>
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">
                {isBn ? 'রিপিট ক্রেতা (২+ অর্ডার)' : 'Repeat Buyers (2+ Orders)'}
              </div>
              <div className="mt-1 text-2xl font-bold text-[#0F766E] tabular-nums">
                {formatPerfNumber(perf.repeatBuyers.length, isBn)}
              </div>
            </div>
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">
                {isBn ? 'নতুন বনাম ফিরে আসা ক্রেতা' : 'New vs Returning'}
              </div>
              <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                {isBn
                  ? `নতুন ${formatPerfNumber(perf.newBuyersCount, true)} · ফিরে আসা ${formatPerfNumber(perf.returningBuyersCount, true)}`
                  : `New ${perf.newBuyersCount} · Returning ${perf.returningBuyersCount}`}
              </div>
            </div>
          </div>

          <section className="rounded-2xl border border-[#EAE0C8] bg-white p-4 sm:p-5 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              {isBn ? 'খরচ অনুযায়ী শীর্ষ ক্রেতা' : 'Top Buyers by Spend'}
            </h2>
            {perf.customers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
                {isBn ? 'নির্বাচিত সময়ে এই ব্র্যান্ডের কোনো ক্রেতা নেই।' : 'No buyers in this period.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                      <th className="py-2.5 pr-3">{isBn ? 'কাস্টমার' : 'Customer'}</th>
                      <th className="py-2.5 px-3 text-right">{isBn ? 'অর্ডার' : 'Orders'}</th>
                      <th className="py-2.5 px-3 text-right">{isBn ? 'ইউনিট' : 'Units'}</th>
                      <th className="py-2.5 px-3 text-right">{isBn ? 'মোট খরচ' : 'Total Spend'}</th>
                      <th className="py-2.5 pl-3 text-right">{isBn ? 'ধরন' : 'Type'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {perf.customers.slice(0, 50).map((c) => (
                      <tr key={c.key} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-slate-900">{c.customerName}</div>
                          <div className="text-xs font-mono text-slate-500">{c.maskedPhone}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{formatPerfNumber(c.ordersCount, isBn)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{formatPerfNumber(c.totalUnits, isBn)}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-[#0F766E] tabular-nums whitespace-nowrap">
                          {formatPerfTaka(c.totalSpent, isBn)}
                        </td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                          <span className={`text-xs font-semibold ${c.isRepeat ? 'text-[#0F766E]' : 'text-slate-600'}`}>
                            {c.isRepeat ? (isBn ? 'রিপিট ক্রেতা' : 'Repeat') : isBn ? 'নতুন ক্রেতা' : 'New'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 5: স্টক (STOCK & DEAD STOCK)                                     */}
      {/* =================================================================== */}
      {activeTab === 'stock' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'মোট স্টক মূল্য' : 'Total Stock Value'}</div>
              <div className="mt-1 text-2xl font-bold text-[#0F766E] tabular-nums">
                {formatPerfTaka(perf.totalStockValue, isBn)}
              </div>
            </div>
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'কম স্টক' : 'Low Stock'}</div>
              <div className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">
                {formatPerfNumber(perf.lowStockProducts.length, isBn)}
              </div>
            </div>
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'স্টক শেষ' : 'Out of Stock'}</div>
              <div className="mt-1 text-2xl font-bold text-[#BE123C] tabular-nums">
                {formatPerfNumber(perf.outOfStockProducts.length, isBn)}
              </div>
            </div>
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">
                {isBn ? 'ডেড স্টক (৬০+ দিন বিক্রি নেই)' : 'Dead Stock (60+ Days)'}
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {perf.has60DayOrderHistory ? formatPerfNumber(perf.deadStockProducts.length, isBn) : '—'}
              </div>
              {!perf.has60DayOrderHistory && (
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {isBn ? '৬০ দিনের অর্ডার ইতিহাস নেই' : 'Requires 60+ days of order history'}
                </div>
              )}
            </div>
          </div>

          <section className="rounded-2xl border border-[#EAE0C8] bg-white p-4 sm:p-5 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              {isBn ? 'পণ্যভিত্তিক স্টক তালিকা' : 'Per-Product Stock'}
            </h2>
            {perf.rankedProducts.length === 0 ? (
              <div className="text-sm text-slate-500">{isBn ? 'কোনো পণ্য নেই।' : 'No products.'}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                      <th className="py-2.5 pr-3">{isBn ? 'পণ্য' : 'Product'}</th>
                      <th className="py-2.5 px-3 text-right">{isBn ? 'বাস্তব স্টক' : 'Physical'}</th>
                      <th className="py-2.5 px-3 text-right">{isBn ? 'রিজার্ভড' : 'Reserved'}</th>
                      <th className="py-2.5 px-3 text-right">{isBn ? 'বিক্রির জন্য আছে' : 'Available'}</th>
                      <th className="py-2.5 px-3 text-right">{isBn ? 'স্টক মূল্য' : 'Stock Value'}</th>
                      <th className="py-2.5 pl-3 text-right">{isBn ? 'অবস্থা' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {perf.rankedProducts.map((row) => (
                      <tr key={row.product.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-3 font-medium text-slate-900">
                          {isBn ? row.product.banglaName || row.product.name : row.product.name}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{formatPerfNumber(row.physicalStock, isBn)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">
                          {formatPerfNumber(row.reservedStock, isBn)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                          {formatPerfNumber(row.availableStock, isBn)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          {formatPerfTaka(row.stockValue, isBn)}
                        </td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap text-xs font-semibold">
                          {row.isOutOfStock ? (
                            <span className="text-[#BE123C]">{isBn ? 'স্টক শেষ' : 'Out of stock'}</span>
                          ) : row.isLowStock ? (
                            <span className="text-amber-700">{isBn ? 'কম স্টক' : 'Low stock'}</span>
                          ) : row.isDeadStock60d ? (
                            <span className="text-slate-600">{isBn ? 'ডেড স্টক' : 'Dead stock'}</span>
                          ) : (
                            <span className="text-[#0F766E]">{isBn ? 'স্বাভাবিক' : 'Healthy'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 6: রিটার্ন, ড্যামেজ ও লস্ট (LOSSES)                               */}
      {/* =================================================================== */}
      {activeTab === 'losses' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'মোট রিটার্ন' : 'Total Returns'}</div>
              <div className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">
                {isBn ? `${formatPerfNumber(perf.returnedUnitsTotal, true)}টি` : `${perf.returnedUnitsTotal} units`}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {isBn
                  ? `${formatPerfNumber(perf.returnedOrdersCount, true)}টি অর্ডার`
                  : `${perf.returnedOrdersCount} orders`}
              </div>
            </div>

            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'মোট ড্যামেজ' : 'Total Damaged'}</div>
              <div className="mt-1 text-2xl font-bold text-[#BE123C] tabular-nums">
                {isBn ? `${formatPerfNumber(perf.damagedUnitsTotal, true)}টি` : `${perf.damagedUnitsTotal} units`}
              </div>
              {perf.damagedValueTotal !== null && (
                <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {formatPerfTaka(perf.damagedValueTotal, isBn)}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'মোট লস্ট' : 'Total Lost'}</div>
              <div className="mt-1 text-2xl font-bold text-[#BE123C] tabular-nums">
                {isBn ? `${formatPerfNumber(perf.lostUnitsTotal, true)}টি` : `${perf.lostUnitsTotal} units`}
              </div>
              {perf.lostValueTotal !== null && (
                <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {formatPerfTaka(perf.lostValueTotal, isBn)}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {[
              {
                title: isBn ? 'রিটার্ন হওয়া পণ্য' : 'Returned Products',
                rows: perf.returnedByProduct,
                empty: isBn ? 'এই ব্র্যান্ডে কোনো রিটার্ন রেকর্ড নেই।' : 'No returns recorded.',
              },
              {
                title: isBn ? 'ড্যামেজ হওয়া পণ্য' : 'Damaged Products',
                rows: perf.damagedByProduct,
                empty: isBn ? 'এই ব্র্যান্ডে কোনো ড্যামেজ রেকর্ড নেই।' : 'No damaged items recorded.',
              },
              {
                title: isBn ? 'লস্ট হওয়া পণ্য' : 'Lost Products',
                rows: perf.lostByProduct,
                empty: isBn ? 'এই ব্র্যান্ডে কোনো লস্ট রেকর্ড নেই।' : 'No lost items recorded.',
              },
            ].map((block) => (
              <section key={block.title} className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm space-y-2.5">
                <h3 className="text-sm font-bold text-slate-900">{block.title}</h3>
                {block.rows.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">{block.empty}</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {block.rows.map((r) => (
                      <div key={r.productId} className="flex items-center justify-between gap-2 py-2 text-xs">
                        <span className="font-medium text-slate-800 truncate">{r.productName}</span>
                        <span className="font-bold text-slate-900 shrink-0 tabular-nums">
                          {isBn ? `${formatPerfNumber(r.units, true)}টি` : `${r.units} pcs`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 7: রিভিউ (REVIEWS)                                               */}
      {/* =================================================================== */}
      {activeTab === 'reviews' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-5 shadow-sm flex flex-col justify-center">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'গড় রেটিং' : 'Average Rating'}</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-3xl font-bold text-slate-900 tabular-nums">
                  {perf.averageRating !== null ? formatPerfDecimal(perf.averageRating, 1, isBn) : '—'}
                </span>
                <Star className="h-5 w-5 fill-[#F2A007] text-[#F2A007]" />
              </div>
              <div className="mt-1 text-xs text-slate-600 tabular-nums">
                {isBn
                  ? `মোট রিভিউ: ${formatPerfNumber(perf.reviewCount, true)}টি`
                  : `Total reviews: ${perf.reviewCount}`}
              </div>
            </div>

            <div className="md:col-span-2 rounded-2xl border border-[#EAE0C8] bg-white p-5 shadow-sm space-y-2">
              {perf.ratingDistribution.map((row) => (
                <div key={row.stars} className="flex items-center gap-3 text-xs tabular-nums">
                  <span className="w-10 font-semibold text-slate-700 shrink-0">
                    {formatPerfNumber(row.stars, isBn)}★
                  </span>
                  <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#F2A007]"
                      style={{ width: `${row.percent}%` }}
                    />
                  </div>
                  <span className="w-12 text-right font-semibold text-slate-700 shrink-0">
                    {formatPerfNumber(row.count, isBn)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <section className="rounded-2xl border border-[#EAE0C8] bg-white p-4 sm:p-5 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              {isBn ? 'সর্বশেষ রিভিউ' : 'Latest Reviews'}
            </h2>
            {perf.reviews.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
                {isBn ? 'এই ব্র্যান্ডের পণ্যে এখনো কোনো রিভিউ আসেনি।' : 'No reviews for this brand yet.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {perf.reviews.slice(0, 20).map(({ review, productName }) => (
                  <div key={review.id} className="py-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-slate-900">{review.customerName || 'Customer'}</strong>
                        <span className="text-slate-300">·</span>
                        <span className="font-medium text-[#0F766E]">{productName}</span>
                      </div>
                      <span className="font-bold text-amber-700 tabular-nums">
                        {formatPerfNumber(Number(review.rating) || 0, isBn)}★
                      </span>
                    </div>
                    {review.comment && (
                      <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">{review.comment}</p>
                    )}
                    <div className="text-[11px] text-slate-400">
                      {formatPerfDate(review.createdAt, isBn)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 8: ট্র্যাফিক (TRAFFIC — STRICTLY HONEST)                         */}
      {/* =================================================================== */}
      {activeTab === 'traffic' && (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs sm:text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F2A007]" />
            <span>
              {isBn
                ? 'পণ্যের পেজ ভিউ এই অ্যাপে আলাদাভাবে ট্র্যাক করা নেই — তাই কোনো আনুমানিক ভিজিটর সংখ্যা দেখানো হচ্ছে না। নিচে শুধু বাস্তব কার্ট, উইশলিস্ট ও অর্ডার চ্যানেলের তথ্য দেওয়া হলো।'
                : 'Product page views are not tracked in this app — no estimated views are fabricated. Only real cart, wishlist, and order-channel records appear below.'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'পণ্য ভিউ' : 'Product Views'}</div>
              <div className="mt-1.5 text-base font-bold text-slate-500">
                {isBn ? 'ট্র্যাক করা নেই' : 'Not tracked'}
              </div>
            </div>

            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'কার্টে যোগ (সেশন)' : 'Cart Adds (Sessions)'}</div>
              <div className="mt-1 text-2xl font-bold text-[#0F766E] tabular-nums">
                {formatPerfNumber(perf.cartSessionsCount, isBn)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {isBn
                  ? `মোট ইউনিট: ${formatPerfNumber(perf.cartUnitsCount, true)}টি`
                  : `Total units: ${perf.cartUnitsCount}`}
              </div>
            </div>

            <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">{isBn ? 'উইশলিস্ট সেভ' : 'Wishlist Saves'}</div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {formatPerfNumber(perf.wishlistCount, isBn)}
              </div>
            </div>
          </div>

          <section className="rounded-2xl border border-[#EAE0C8] bg-white p-4 sm:p-5 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              {isBn ? 'অর্ডার চ্যানেল বিভাজন' : 'Order Channel Breakdown'}
            </h2>
            {perf.trafficByChannel.length === 0 ? (
              <div className="text-xs sm:text-sm text-slate-500">
                {isBn ? 'নির্বাচিত সময়ে কোনো অর্ডার চ্যানেল তথ্য নেই।' : 'No order channel records in this period.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {perf.trafficByChannel.map((ch) => (
                  <div key={ch.channel} className="flex items-center justify-between gap-2 py-2.5 text-xs sm:text-sm tabular-nums">
                    <span className="font-semibold text-slate-800">{ch.channel}</span>
                    <div className="flex items-center gap-4">
                      <span className="text-slate-600">
                        {isBn ? `${formatPerfNumber(ch.orders, true)}টি অর্ডার` : `${ch.orders} orders`}
                      </span>
                      <strong className="text-[#0F766E]">{formatPerfTaka(ch.revenue, isBn)}</strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
