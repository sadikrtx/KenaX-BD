import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  Calendar,
  CheckCircle,
  X,
  Copy,
  Check,
  Pencil,
  Search,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  ArrowUpDown,
  CalendarClock,
} from 'lucide-react';
import { Coupon, Order, UserRole, StaffUser } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import {
  CouponComputedStatus,
  classifyCouponStatus,
  computeOrderCouponAnalytics,
  formatCouponDateDisplay,
  formatCouponNumber,
  formatCouponTaka,
  getCouponExpiryDate,
  getCouponMinPurchase,
  getCouponUsageCount,
  resolveCouponDiscount,
} from '../../utils/couponUtils';
import {
  CouponStatusStrip,
  CouponUsageBarChart,
  CouponUsageOverTimeChart,
} from './coupons/CouponCharts';
import { CouponFormModal } from './coupons/CouponFormModal';
import { useHistoryModal } from '../../utils/navigationHistory';

interface AdminCouponsProps {
  coupons: Coupon[];
  orders?: Order[];
  onAddCoupon: (coupon: Coupon) => void;
  onUpdateCoupon?: (coupon: Coupon) => void;
  onDeleteCoupon: (couponId: string) => void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
}

type SortKey = 'usage' | 'expiry' | 'discount';

export const AdminCoupons: React.FC<AdminCouponsProps> = ({
  coupons,
  orders = [],
  onAddCoupon,
  onUpdateCoupon,
  onDeleteCoupon,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  // Collapsible overview panel state
  const [overviewOpen, setOverviewOpen] = useState(true);

  // Search, Filter & Sort state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CouponComputedStatus>('all');
  const [sortBy, setSortBy] = useState<SortKey>('usage');

  // Copy feedback state (coupon ID currently showing "Copied")
  const [copiedCouponId, setCopiedCouponId] = useState<string | null>(null);

  // Create / Edit Modal state (shared form)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);

  // Delete confirmation dialog state (Fix 4)
  const [couponToDelete, setCouponToDelete] = useState<Coupon | null>(null);
  const [renewTargetId, setRenewTargetId] = useState<string | null>(null);
  const [renewDateInput, setRenewDateInput] = useState<string>('');

  useHistoryModal(Boolean(couponToDelete), () => setCouponToDelete(null), 'coupons-delete-modal');

  // Toast notice
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage(null), 3500);
  };

  // Close delete dialog on Escape (CouponFormModal handles its own Escape)
  useEffect(() => {
    if (!couponToDelete) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCouponToDelete(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [couponToDelete]);

  // Real order-derived coupon analytics (usage count, total discount given, dated redemptions)
  const orderAnalytics = useMemo(
    () => computeOrderCouponAnalytics(orders, isBn),
    [orders, isBn]
  );

  // Enrich each coupon with runtime status, days remaining, true discount, and order usage
  const enrichedCoupons = useMemo(() => {
    const now = new Date();
    return coupons.map((c) => {
      const discount = resolveCouponDiscount(c);
      const { status, daysRemaining } = classifyCouponStatus(c, now);
      const usageCount = getCouponUsageCount(c, orderAnalytics.usageByCode);
      const codeKey = String(c.code || '').trim().toUpperCase();
      const totalDiscountGiven = orderAnalytics.discountGivenByCode.get(codeKey) || 0;
      const expiryIso = getCouponExpiryDate(c);
      const minPurchase = getCouponMinPurchase(c);
      const usageLimit =
        typeof c.usageLimit === 'number' && c.usageLimit > 0 ? c.usageLimit : null;
      const remainingUses =
        usageLimit !== null ? Math.max(0, usageLimit - usageCount) : null;

      return {
        coupon: c,
        discount,
        status,
        daysRemaining,
        usageCount,
        totalDiscountGiven,
        expiryIso,
        minPurchase,
        usageLimit,
        remainingUses,
      };
    });
  }, [coupons, orderAnalytics]);

  // Status summary counts for C1
  // Every coupon whose switch is ON and not expired (`active` or `expiring_soon`) is currently active.
  const statusCounts = useMemo(() => {
    let active = 0;
    let expiringSoon = 0;
    let expired = 0;
    let disabled = 0;

    for (const item of enrichedCoupons) {
      if (item.status === 'active') {
        active += 1;
      } else if (item.status === 'expiring_soon') {
        active += 1;
        expiringSoon += 1;
      } else if (item.status === 'expired') {
        expired += 1;
      } else {
        disabled += 1;
      }
    }
    return { active, expiringSoon, expired, disabled };
  }, [enrichedCoupons]);

  // Data for rebuilt C2 usage bar chart (single series: usage count, true discount label under bar)
  const usageChartData = useMemo(() => {
    return [...enrichedCoupons]
      .sort((a, b) => b.usageCount - a.usageCount)
      .slice(0, 10)
      .map((item) => ({
        id: item.coupon.id,
        code: item.coupon.code,
        usageCount: item.usageCount,
        discountLabel: item.discount.shortLabel(isBn),
      }));
  }, [enrichedCoupons, isBn]);

  // Filtered & sorted list for cards
  const visibleCoupons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = enrichedCoupons.filter((item) => {
      if (statusFilter === 'active') {
        if (item.status !== 'active' && item.status !== 'expiring_soon') return false;
      } else if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (q && !item.coupon.code.toLowerCase().includes(q)) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'usage') {
        if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
        return a.coupon.code.localeCompare(b.coupon.code);
      }
      if (sortBy === 'expiry') {
        const aDays = a.daysRemaining ?? Number.MAX_SAFE_INTEGER;
        const bDays = b.daysRemaining ?? Number.MAX_SAFE_INTEGER;
        if (aDays !== bDays) return aDays - bDays;
        return a.coupon.code.localeCompare(b.coupon.code);
      }
      // sortBy === 'discount' (group by comparable nominal value; fixed Taka vs percent cleanly ordered)
      if (b.discount.value !== a.discount.value) {
        return b.discount.value - a.discount.value;
      }
      return a.coupon.code.localeCompare(b.coupon.code);
    });
  }, [enrichedCoupons, searchQuery, statusFilter, sortBy]);

  // Open modal in CREATE mode (preserves exact New Coupon defaults in CouponFormModal)
  const openCreateModal = () => {
    setEditingCoupon(null);
    setIsModalOpen(true);
  };

  // Open SAME modal in EDIT mode, prefilled with the coupon's stored values (Fix 4)
  const openEditModal = (coupon: Coupon) => {
    setEditingCoupon(coupon);
    setIsModalOpen(true);
  };

  // Submit handler for both Create and Edit
  const handleSaveCouponFromModal = (savedCoupon: Coupon, isEdit: boolean) => {
    if (isEdit) {
      if (onUpdateCoupon) {
        onUpdateCoupon(savedCoupon);
      }
      showNotice(
        isBn
          ? `কুপন কোড "${savedCoupon.code}" সফলভাবে আপডেট করা হয়েছে।`
          : `Coupon "${savedCoupon.code}" updated successfully.`
      );
    } else {
      onAddCoupon(savedCoupon);
      showNotice(
        isBn
          ? `কুপন কোড "${savedCoupon.code}" সফলভাবে তৈরি ও সক্রিয় করা হয়েছে।`
          : `Coupon "${savedCoupon.code}" created and activated.`
      );
    }

    setIsModalOpen(false);
    setEditingCoupon(null);
  };

  // Toggle active / disabled via existing Coupon.isActive field (Fix 4)
  const handleToggleActive = (coupon: Coupon) => {
    if (!onUpdateCoupon) return;
    const nextActive = !coupon.isActive;
    onUpdateCoupon({
      ...coupon,
      isActive: nextActive,
    });
    showNotice(
      nextActive
        ? isBn
          ? `"${coupon.code}" সক্রিয় করা হয়েছে।`
          : `"${coupon.code}" activated.`
        : isBn
        ? `"${coupon.code}" নিষ্ক্রিয় করা হয়েছে।`
        : `"${coupon.code}" disabled.`
    );
  };

  // Copy coupon code with instant feedback
  const handleCopyCode = async (coupon: Coupon) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(coupon.code);
      } else {
        const el = document.createElement('textarea');
        el.value = coupon.code;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedCouponId(coupon.id);
      window.setTimeout(() => {
        setCopiedCouponId((curr) => (curr === coupon.id ? null : curr));
      }, 2000);
    } catch {
      showNotice(
        isBn ? 'কোড কপি করা যায়নি।' : 'Could not copy code.'
      );
    }
  };

  const handleConfirmDelete = () => {
    if (!couponToDelete) return;
    const codeLabel = couponToDelete.code;
    onDeleteCoupon(couponToDelete.id);
    setCouponToDelete(null);
    showNotice(
      isBn
        ? `কুপন "${codeLabel}" মুছে ফেলা হয়েছে।`
        : `Coupon "${codeLabel}" deleted.`
    );
  };

  const renderStatusBadge = (status: CouponComputedStatus) => {
    if (status === 'active') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">
          {isBn ? 'সক্রিয়' : 'Active'}
        </span>
      );
    }
    if (status === 'expiring_soon') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-[#F2A007]/60 whitespace-nowrap">
          {isBn ? 'শীঘ্রই শেষ' : 'Expiring Soon'}
        </span>
      );
    }
    if (status === 'expired') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800 whitespace-nowrap">
          {isBn ? 'মেয়াদোত্তীর্ণ' : 'Expired'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50/75 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-900 whitespace-nowrap">
        {isBn ? 'নিষ্ক্রিয়' : 'Disabled'}
      </span>
    );
  };

  const formatDaysRemainingText = (
    status: CouponComputedStatus,
    daysRemaining: number | null
  ): string | null => {
    if (daysRemaining === null) return null;
    if (status === 'expired' || daysRemaining < 0) {
      const ago = Math.abs(daysRemaining);
      return isBn
        ? `${formatCouponNumber(ago, true)} দিন আগে শেষ`
        : `expired ${ago}d ago`;
    }
    if (daysRemaining === 0) {
      return isBn ? 'আজই শেষ' : 'expires today';
    }
    return isBn
      ? `${formatCouponNumber(daysRemaining, true)} দিন বাকি`
      : `${daysRemaining} days left`;
  };

  const filterButtons: Array<{ key: 'all' | CouponComputedStatus; label: string }> = [
    { key: 'all', label: isBn ? 'সব' : 'All' },
    { key: 'active', label: isBn ? 'সক্রিয়' : 'Active' },
    { key: 'expiring_soon', label: isBn ? 'শীঘ্রই শেষ' : 'Expiring' },
    { key: 'expired', label: isBn ? 'মেয়াদোত্তীর্ণ' : 'Expired' },
    { key: 'disabled', label: isBn ? 'নিষ্ক্রিয়' : 'Disabled' },
  ];

  const hasDatedTimeSeries = orderAnalytics.dailyRedemptions.length > 0;

  return (
    <div className="rounded-2xl bg-[#FFF9EC] dark:bg-slate-950/60 border border-[#E5DEC9] dark:border-slate-800 p-4 sm:p-6 space-y-5 overflow-x-hidden">
      {/* Toast Feedback */}
      {toastMessage && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-[#0F766E] text-white font-semibold text-xs sm:text-sm flex items-center justify-between gap-3 shadow-sm"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{toastMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="p-1 rounded-lg hover:bg-white/15 transition-colors cursor-pointer shrink-0"
            aria-label={isBn ? 'বন্ধ করুন' : 'Dismiss'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header Bar — Clean H2 ("কুপনসমূহ"), NO repeated count, NO subtitle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
          {isBn ? 'কুপনসমূহ' : 'Coupons'}
        </h2>
        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white font-semibold text-xs sm:text-sm shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{isBn ? 'নতুন কুপন' : 'New Coupon'}</span>
        </button>
      </div>

      {/* Collapsible Overview Section ("কুপনের সারসংক্ষেপ") — plain title + chevron, NO subtitles */}
      <section className="space-y-3">
        <button
          type="button"
          onClick={() => setOverviewOpen((prev) => !prev)}
          aria-expanded={overviewOpen}
          className="w-full flex items-center justify-between gap-2 px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E5DEC9] dark:border-slate-800 hover:border-[#0F766E]/40 transition-colors cursor-pointer text-left"
        >
          <span className="text-sm font-bold text-slate-900 dark:text-white">
            {isBn ? 'কুপনের সারসংক্ষেপ' : 'Coupon Overview'}
          </span>
          {overviewOpen ? (
            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          )}
        </button>

        {overviewOpen && (
          <div className="space-y-3">
            {/* C1: Compact Status Summary Strip (total count kept ONCE here) */}
            <CouponStatusStrip
              totalCoupons={coupons.length}
              activeCount={statusCounts.active}
              expiringSoonCount={statusCounts.expiringSoon}
              expiredCount={statusCounts.expired}
              disabledCount={statusCounts.disabled}
              selectedFilter={statusFilter}
              onSelectFilter={setStatusFilter}
              isBn={isBn}
            />

            {/* C2 (+ C3 ONLY when per-redemption dates exist in orders) */}
            <div
              className={`grid grid-cols-1 ${
                hasDatedTimeSeries ? 'lg:grid-cols-2' : ''
              } gap-3`}
            >
              <CouponUsageBarChart data={usageChartData} isBn={isBn} />
              {hasDatedTimeSeries && (
                <CouponUsageOverTimeChart
                  data={orderAnalytics.dailyRedemptions}
                  isBn={isBn}
                />
              )}
            </div>
          </div>
        )}
      </section>

      {/* Search, Status Filter & Sort Toolbar */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DEC9] dark:border-slate-800 p-3 sm:p-3.5 flex flex-col lg:flex-row lg:items-center gap-3">
        {/* Search by code */}
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isBn ? 'কুপন কোড খুঁজুন...' : 'Search by code...'}
            className="w-full pl-9 pr-8 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800/70 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              aria-label={isBn ? 'অনুসন্ধান মুছুন' : 'Clear search'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Status Filter Buttons */}
        <div className="flex items-center gap-1 flex-wrap">
          {filterButtons.map((btn) => {
            const active = statusFilter === btn.key;
            return (
              <button
                key={btn.key}
                type="button"
                onClick={() => setStatusFilter(btn.key)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>

        {/* Sort Selector */}
        <div className="flex items-center gap-2 shrink-0">
          <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            aria-label={isBn ? 'সাজানোর ক্রম' : 'Sort coupons'}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E] cursor-pointer"
          >
            <option value="usage">
              {isBn ? 'ব্যবহার অনুযায়ী' : 'Sort: Usage'}
            </option>
            <option value="expiry">
              {isBn ? 'মেয়াদ অনুযায়ী' : 'Sort: Expiry'}
            </option>
            <option value="discount">
              {isBn ? 'ডিসকাউন্ট অনুযায়ী' : 'Sort: Discount'}
            </option>
          </select>
        </div>
      </div>

      {/* Coupon Cards Grid */}
      {visibleCoupons.length === 0 ? (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-[#E5DEC9] dark:border-slate-800 p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {coupons.length === 0
              ? isBn
                ? 'এখনো কোনো কুপন তৈরি করা হয়নি'
                : 'No coupons created yet'
              : isBn
              ? 'ফিল্টারের সাথে কোনো কুপন মেলেনি'
              : 'No coupons match your filter'}
          </p>
          {(searchQuery || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
              className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
            >
              {isBn ? 'ফিল্টার রিসেট করুন' : 'Reset filters'}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleCoupons.map(
            ({
              coupon: c,
              discount,
              status,
              daysRemaining,
              usageCount,
              totalDiscountGiven,
              expiryIso,
              minPurchase,
              usageLimit,
              remainingUses,
            }) => {
              const isCopied = copiedCouponId === c.id;
              const daysText = formatDaysRemainingText(status, daysRemaining);
              const limitPct =
                usageLimit && usageLimit > 0
                  ? Math.min(100, Math.round((usageCount / usageLimit) * 100))
                  : 0;

              return (
                <article
                  key={c.id}
                  className={`p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border transition-colors flex flex-col justify-between min-w-0 ${
                    status === 'expiring_soon'
                      ? 'border-[#F2A007]/75 dark:border-amber-700'
                      : status === 'expired' || status === 'disabled'
                      ? 'border-rose-200/80 dark:border-rose-900/60'
                      : 'border-[#E5DEC9] dark:border-slate-800 hover:border-[#0F766E]/45'
                  }`}
                >
                  <div>
                    {/* Top Row: Deep Teal Code Pill + Copy + Status */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono font-bold text-sm sm:text-[15px] text-[#0F766E] dark:text-teal-300 bg-[#0F766E]/10 dark:bg-teal-950/70 px-2.5 py-1 rounded-lg border border-[#0F766E]/25 dark:border-teal-800 truncate">
                          {c.code}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyCode(c)}
                          title={isBn ? 'কোড কপি করুন' : 'Copy code'}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer shrink-0 ${
                            isCopied
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#0F766E]/50 hover:text-[#0F766E]'
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
                            </>
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      {renderStatusBadge(status)}
                    </div>

                    {/* Discount Value & Terms */}
                    <div className="mt-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                      <p className="font-bold text-slate-900 dark:text-white text-base tabular-nums">
                        {discount.headlineLabel(isBn)}
                      </p>

                      <p className="tabular-nums">
                        {isBn ? 'ন্যূনতম অর্ডার: ' : 'Min order: '}
                        <strong className="text-slate-800 dark:text-slate-100">
                          {formatCouponTaka(minPurchase, isBn)}
                        </strong>
                      </p>

                      {discount.type === 'percentage' &&
                        typeof c.maxDiscount === 'number' &&
                        c.maxDiscount > 0 && (
                          <p className="tabular-nums">
                            {isBn ? 'সর্বোচ্চ ছাড়: ' : 'Max discount: '}
                            <strong className="text-slate-800 dark:text-slate-100">
                              {formatCouponTaka(c.maxDiscount, isBn)}
                            </strong>
                          </p>
                        )}

                      {/* Expiry + Runtime Days Remaining (Fix 6 & Fix 7 proper spacing) */}
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pt-1 text-[11.5px] tabular-nums">
                        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="text-slate-600 dark:text-slate-400">
                          {isBn ? 'মেয়াদ: ' : 'Valid until: '}
                          {formatCouponDateDisplay(expiryIso, isBn)}
                        </span>
                        {daysText && (
                          <span
                            className={`font-semibold ${
                              status === 'expiring_soon'
                                ? 'text-amber-800 dark:text-amber-300'
                                : status === 'expired'
                                ? 'text-rose-700 dark:text-rose-300'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            ({daysText})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Usage Context Block (Fix 5 & Fix 7) */}
                    <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs tabular-nums">
                      {usageLimit !== null ? (
                        <>
                          <div className="flex items-center justify-between gap-2 text-[11.5px]">
                            <span className="text-slate-700 dark:text-slate-300 font-medium">
                              {isBn
                                ? `ব্যবহার: ${formatCouponNumber(usageCount, true)} / ${formatCouponNumber(usageLimit, true)}`
                                : `Usage: ${formatCouponNumber(usageCount, false)} / ${formatCouponNumber(usageLimit, false)}`}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">
                              {isBn
                                ? `বাকি ${formatCouponNumber(remainingUses ?? 0, true)}`
                                : `${formatCouponNumber(remainingUses ?? 0, false)} left`}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                limitPct >= 100
                                  ? 'bg-rose-600'
                                  : limitPct >= 80
                                  ? 'bg-[#F2A007]'
                                  : 'bg-[#0F766E]'
                              }`}
                              style={{ width: `${limitPct}%` }}
                            />
                          </div>
                        </>
                      ) : (
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-400">
                          {isBn
                            ? `${formatCouponNumber(usageCount, true)} বার ব্যবহৃত`
                            : `${formatCouponNumber(usageCount, false)} times used`}
                        </p>
                      )}

                      {totalDiscountGiven > 0 && (
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-400">
                          {isBn ? 'মোট ছাড় প্রদান: ' : 'Total discount given: '}
                          <strong className="text-slate-800 dark:text-slate-200">
                            {formatCouponTaka(totalDiscountGiven, isBn)}
                          </strong>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Card Footer: Activate/Deactivate Toggle + Edit + Delete (Fix 4) */}
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    {onUpdateCoupon ? (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={c.isActive && status !== 'expired'}
                        onClick={() => handleToggleActive(c)}
                        className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none"
                      >
                        <span
                          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                            c.isActive && status !== 'expired'
                              ? 'bg-[#0F766E]'
                              : status === 'expired'
                              ? 'bg-rose-300 dark:bg-rose-900'
                              : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                              c.isActive && status !== 'expired' ? 'translate-x-4.5' : 'translate-x-1'
                            }`}
                          />
                        </span>
                        <span>
                          {status === 'expired'
                            ? isBn
                              ? 'মেয়াদোত্তীর্ণ'
                              : 'Expired'
                            : c.isActive
                            ? isBn
                              ? 'সক্রিয়'
                              : 'Active'
                            : isBn
                            ? 'নিষ্ক্রিয়'
                            : 'Disabled'}
                        </span>
                      </button>
                    ) : (
                      <span />
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-1">
                      {onUpdateCoupon && status === 'expired' && (
                        renewTargetId === c.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="date"
                              value={renewDateInput}
                              onChange={(e) => setRenewDateInput(e.target.value)}
                              className="h-7 px-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (!renewDateInput) return;
                                const endOfDay = new Date(`${renewDateInput}T23:59:59.999Z`);
                                if (Number.isNaN(endOfDay.getTime()) || endOfDay.getTime() < Date.now()) {
                                  showNotice(isBn ? 'আজকের পরের তারিখ দিন।' : 'Pick a future date.');
                                  return;
                                }
                                onUpdateCoupon({
                                  ...c,
                                  expiryDate: renewDateInput,
                                  validUntil: renewDateInput,
                                  expiresAt: endOfDay.toISOString(),
                                  isActive: true,
                                  aiOfferEligible: true,
                                  updatedAt: new Date().toISOString(),
                                });
                                setRenewTargetId(null);
                                setRenewDateInput('');
                                showNotice(
                                  isBn
                                    ? `${c.code}-এর মেয়াদ নবায়ন হয়েছে।`
                                    : `${c.code} expiry renewed.`
                                );
                              }}
                              className="px-2 py-1 rounded-md bg-[#0F766E] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              {isBn ? 'সেভ' : 'Save'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenewTargetId(null)}
                              className="px-1.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] cursor-pointer"
                            >
                              {isBn ? 'বাতিল' : 'Cancel'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setRenewTargetId(c.id);
                              setRenewDateInput(
                                new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10)
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold text-[#EA580C] hover:bg-orange-50 dark:hover:bg-orange-950/40 transition-colors cursor-pointer"
                            title={isBn ? 'মেয়াদ নবায়ন' : 'Renew expiry'}
                          >
                            <CalendarClock className="w-3.5 h-3.5" />
                            <span>{isBn ? 'নবায়ন' : 'Renew'}</span>
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => openEditModal(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#0F766E]/10 hover:text-[#0F766E] transition-colors cursor-pointer"
                        title={isBn ? 'কুপন সম্পাদনা' : 'Edit coupon'}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{isBn ? 'সম্পাদনা' : 'Edit'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCouponToDelete(c)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                        title={isBn ? 'কুপন মুছুন' : 'Delete coupon'}
                        aria-label={isBn ? `${c.code} মুছুন` : `Delete ${c.code}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            }
          )}
        </div>
      )}

      {/* Shared Create / Edit Coupon Modal (unchanged New Coupon flow + Edit entry point) */}
      <CouponFormModal
        isOpen={isModalOpen}
        editingCoupon={editingCoupon}
        onClose={() => {
          setIsModalOpen(false);
          setEditingCoupon(null);
        }}
        onSave={handleSaveCouponFromModal}
      />

      {/* Delete Confirmation Dialog (Fix 4 — prevents accidental 1-click deletion) */}
      {couponToDelete && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCouponToDelete(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label={isBn ? 'কুপন মুছে ফেলার নিশ্চিতকরণ' : 'Confirm Coupon Deletion'}
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full shadow-2xl border border-[#E5DEC9] dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isBn ? 'কুপন মুছে ফেলবেন?' : 'Delete this coupon?'}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {isBn
                    ? `আপনি কি "${couponToDelete.code}" কুপন কোডটি মুছে ফেলতে চান? এটি পুনরুদ্ধার করা যাবে না।`
                    : `Are you sure you want to delete coupon "${couponToDelete.code}"? This cannot be undone.`}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCouponToDelete(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer"
              >
                {isBn ? 'মুছে ফেলুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
