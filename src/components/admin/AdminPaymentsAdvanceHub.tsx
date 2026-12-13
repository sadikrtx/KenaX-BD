import React, { Suspense, useEffect, useMemo, useState } from 'react';
import {
  BadgePercent,
  CheckCircle2,
  Clock,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import type {
  Order,
  OrderStatus,
  Product,
  SiteSettings,
  StaffUser,
  UserRole,
} from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { formatTakaBn } from '../../utils/formatters';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { CodPaymentsSkeleton } from '../PageSkeletons';
import { AdminPayments } from './AdminPayments';
import type { AdminTab } from './AdminSidebar';

const AdminDeliveryAdvance = lazyWithRetry(() =>
  import('./AdminDeliveryAdvance').then((m) => ({ default: m.AdminDeliveryAdvance }))
);
import {
  computeCombinedPaymentsAdvanceSummary,
  isPaymentsAdvanceSubTabAllowed,
  loadSavedPaymentsAdvanceSubTab,
  resolveAllowedPaymentsAdvanceSubTab,
  resolvePaymentsAdvancePermissions,
  savePaymentsAdvanceSubTab,
  type PaymentsAdvanceSubTab,
} from '../../utils/paymentsAdvanceHub';

export interface AdminPaymentsAdvanceHubProps {
  orders: Order[];
  products?: Product[];
  onVerifyPayment: (orderId: string) => void;
  onUpdateOrderStatus?: (
    orderId: string,
    status: OrderStatus,
    courier?: string,
    tracking?: string,
    staff?: { id?: string; name?: string; role?: string },
    adminNotes?: string,
    trackingUrl?: string,
    options?: any
  ) => void;
  onUpdateOrder?: (orderId: string, updates: Partial<Order>) => void;
  onOpenOrderDetails?: (order: Order) => void;
  onOpenInvoice?: (order: Order) => void;
  currentRole: UserRole;
  currentStaff?: StaffUser | null;
  effectivePermissions?: string[];
  settings?: SiteSettings;
  onUpdateSettings?: (newSettings: SiteSettings) => void;
  onSelectTab?: (tab: AdminTab) => void;
  onOpenCourierKhata?: (courierKey?: 'all' | 'steadfast' | 'pathao' | 'redx' | 'carrybee') => void;
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId: string,
    details: string,
    meta?: Record<string, any>
  ) => void;
  targetSubTab?: PaymentsAdvanceSubTab | null;
  onSubTabChange?: (subTab: PaymentsAdvanceSubTab) => void;
  ordersLoading?: boolean;
}

function formatTaka(amount: number, isBn: boolean): string {
  const safe = Math.max(0, Math.round(Number(amount) || 0));
  return isBn ? formatTakaBn(safe) : `৳${safe.toLocaleString('en-US')}`;
}

export const AdminPaymentsAdvanceHub: React.FC<AdminPaymentsAdvanceHubProps> = ({
  orders,
  products = [],
  onVerifyPayment,
  onUpdateOrderStatus,
  onUpdateOrder,
  onOpenOrderDetails,
  onOpenInvoice,
  currentRole,
  currentStaff = null,
  effectivePermissions,
  settings,
  onUpdateSettings,
  onSelectTab,
  onOpenCourierKhata,
  onRecordAuditLog,
  targetSubTab,
  onSubTabChange,
  ordersLoading = false,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const showOrdersSkeleton = ordersLoading && orders.length === 0;

  const perms = useMemo(
    () =>
      resolvePaymentsAdvancePermissions(
        currentRole,
        effectivePermissions ?? currentStaff?.permissions
      ),
    [currentRole, effectivePermissions, currentStaff?.permissions]
  );

  const [activeSubTab, setActiveSubTab] = useState<PaymentsAdvanceSubTab>(() => {
    const saved = loadSavedPaymentsAdvanceSubTab();
    return resolveAllowedPaymentsAdvanceSubTab(targetSubTab, perms, saved) || 'cod';
  });

  // Sync when legacy route (`tab=payments` or `tab=delivery-advance`) or explicit URL subtab changes
  useEffect(() => {
    if (!targetSubTab) return;
    const allowed = resolveAllowedPaymentsAdvanceSubTab(targetSubTab, perms);
    if (allowed) {
      setActiveSubTab(allowed);
      savePaymentsAdvanceSubTab(allowed);
    }
  }, [targetSubTab, perms]);

  // Ensure activeSubTab stays within user permissions if role/permissions change
  useEffect(() => {
    if (!isPaymentsAdvanceSubTabAllowed(activeSubTab, perms)) {
      const fallback = resolveAllowedPaymentsAdvanceSubTab(
        null,
        perms,
        loadSavedPaymentsAdvanceSubTab()
      );
      if (fallback) {
        setActiveSubTab(fallback);
        savePaymentsAdvanceSubTab(fallback);
      }
    }
  }, [activeSubTab, perms]);

  const handleSelectSubTab = (next: PaymentsAdvanceSubTab) => {
    if (!isPaymentsAdvanceSubTabAllowed(next, perms)) return;
    setActiveSubTab(next);
    savePaymentsAdvanceSubTab(next);
    onSubTabChange?.(next);
  };

  // Exact combined summary strip figures reused directly from the two ledgers
  const summary = useMemo(
    () => computeCombinedPaymentsAdvanceSummary(orders),
    [orders]
  );

  if (!perms.canViewMergedTab) {
    return (
      <div
        data-testid="payments-advance-no-access"
        className="max-w-3xl mx-auto py-14 px-4"
      >
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {isBn ? 'অনুমতি নেই' : 'Access Restricted'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {isBn
              ? 'আপনার একাউন্টে পেমেন্ট ও অগ্রিম দেখার অনুমতি নেই।'
              : 'You do not have permission to view Payments & Advance.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="payments-advance-hub">
      {/* Unified Header + Sub-tab Switcher + Slim Combined Summary Strip */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 px-4 py-3.5 sm:px-5 sm:py-4 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 dark:bg-teal-950/70 text-[#0F766E] dark:text-teal-300 flex items-center justify-center shrink-0">
              <Wallet className="w-4.5 h-4.5" />
            </div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white truncate">
              {isBn ? 'পেমেন্ট ও অগ্রিম' : 'Payments & Advance'}
            </h1>
          </div>

          {/* Sub-tab Segmented Bar — hides any sub-tab user lacks permission for */}
          <div
            role="tablist"
            aria-label={isBn ? 'পেমেন্ট ও অগ্রিম সেকশন' : 'Payments & Advance sections'}
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 self-start sm:self-auto"
          >
            {perms.canViewCodPayments && (
              <button
                type="button"
                role="tab"
                aria-selected={activeSubTab === 'cod'}
                data-testid="payments-advance-subtab-cod"
                onClick={() => handleSelectSubTab('cod')}
                className={`px-3.5 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'cod'
                    ? 'bg-[#0F766E] text-white shadow-2xs'
                    : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>{isBn ? 'পেমেন্ট (COD আদায়)' : 'Payments (COD Collection)'}</span>
              </button>
            )}

            {perms.canViewAdvancePayments && (
              <button
                type="button"
                role="tab"
                aria-selected={activeSubTab === 'advance'}
                data-testid="payments-advance-subtab-advance"
                onClick={() => handleSelectSubTab('advance')}
                className={`px-3.5 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'advance'
                    ? 'bg-[#0F766E] text-white shadow-2xs'
                    : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <BadgePercent className="w-3.5 h-3.5" />
                <span>{isBn ? 'অগ্রিম পেমেন্ট' : 'Advance Payments'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Slim Summary Strip — COD tab shows COD+Advance strip; Advance tab shows ONLY advance figures */}
        {activeSubTab === 'advance' ? (
          <div
            data-testid="payments-advance-summary-strip"
            className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-700/70"
          >
            {/* 1. অগ্রিম গৃহীত (verified + adjusted) */}
            <div
              data-testid="summary-strip-advance"
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-900/60"
            >
              <div className="flex items-center gap-2 min-w-0">
                <BadgePercent className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                  {isBn ? 'অগ্রিম গৃহীত' : 'Advance Received'}
                </span>
              </div>
              <span className="text-sm font-black text-[#0F766E] dark:text-teal-300 tabular-nums shrink-0">
                {showOrdersSkeleton ? (
                  <span className="inline-block h-4 w-16 rounded bg-teal-200/70 dark:bg-teal-800/60 animate-pulse align-middle" />
                ) : (
                  formatTaka(summary.advanceVerifiedTotal, isBn)
                )}
              </span>
            </div>

            {/* 2. যাচাই বাকি (Advance pending verification) */}
            <div
              data-testid="summary-strip-advance-pending"
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/60"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                  {isBn ? 'যাচাই বাকি' : 'Pending Verification'}
                </span>
              </div>
              <span className="text-sm font-black text-amber-700 dark:text-amber-300 tabular-nums shrink-0">
                {showOrdersSkeleton ? (
                  <span className="inline-block h-4 w-16 rounded bg-amber-200/70 dark:bg-amber-800/60 animate-pulse align-middle" />
                ) : (
                  formatTaka(summary.advancePendingTotal, isBn)
                )}
              </span>
            </div>

            {/* 3. সমন্বিত (ডেলিভার্ড অর্ডার) */}
            <div
              data-testid="summary-strip-advance-adjusted"
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/60"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                  {isBn ? 'সমন্বিত (ডেলিভার্ড)' : 'Adjusted (Delivered)'}
                </span>
              </div>
              <span className="text-sm font-black text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                {showOrdersSkeleton ? (
                  <span className="inline-block h-4 w-16 rounded bg-emerald-200/70 dark:bg-emerald-800/60 animate-pulse align-middle" />
                ) : (
                  formatTaka(summary.advanceAdjustedTotal, isBn)
                )}
              </span>
            </div>
          </div>
        ) : (
          <div
            data-testid="payments-advance-summary-strip"
            className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-700/70"
          >
            {/* 1. মোট আদায় হয়েছে (COD collectedTotal) */}
            <div
              data-testid="summary-strip-collected"
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/60"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                  {isBn ? 'মোট আদায় হয়েছে' : 'Total Collected'}
                </span>
              </div>
              <span className="text-sm font-black text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                {showOrdersSkeleton ? (
                  <span className="inline-block h-4 w-16 rounded bg-emerald-200/70 dark:bg-emerald-800/60 animate-pulse align-middle" />
                ) : (
                  formatTaka(summary.collectedTotal, isBn)
                )}
              </span>
            </div>

            {/* 2. অগ্রিম গৃহীত (Advance combinedVerifiedTotal) */}
            <div
              data-testid="summary-strip-advance"
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-900/60"
            >
              <div className="flex items-center gap-2 min-w-0">
                <BadgePercent className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                  {isBn ? 'অগ্রিম গৃহীত' : 'Advance Received'}
                </span>
              </div>
              <span className="text-sm font-black text-[#0F766E] dark:text-teal-300 tabular-nums shrink-0">
                {showOrdersSkeleton ? (
                  <span className="inline-block h-4 w-16 rounded bg-teal-200/70 dark:bg-teal-800/60 animate-pulse align-middle" />
                ) : (
                  formatTaka(summary.advanceVerifiedTotal, isBn)
                )}
              </span>
            </div>

            {/* 3. আদায় বাকি (COD pendingTotal) */}
            <div
              data-testid="summary-strip-pending"
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/60"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                  {isBn ? 'আদায় বাকি' : 'Pending Collection'}
                </span>
              </div>
              <span className="text-sm font-black text-amber-700 dark:text-amber-300 tabular-nums shrink-0">
                {showOrdersSkeleton ? (
                  <span className="inline-block h-4 w-16 rounded bg-amber-200/70 dark:bg-amber-800/60 animate-pulse align-middle" />
                ) : (
                  formatTaka(summary.pendingTotal, isBn)
                )}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Sub-Tab 1: পেমেন্ট (COD আদায়) */}
      {activeSubTab === 'cod' && perms.canViewCodPayments && (
        <AdminPayments
          orders={orders}
          products={products}
          onVerifyPayment={onVerifyPayment}
          onUpdateOrderStatus={onUpdateOrderStatus}
          onUpdateOrder={onUpdateOrder}
          onOpenOrderDetails={onOpenOrderDetails}
          currentRole={currentRole}
          currentStaff={currentStaff}
          effectivePermissions={effectivePermissions ?? currentStaff?.permissions}
          settings={settings}
          onSelectTab={onSelectTab}
          onOpenCourierKhata={onOpenCourierKhata}
          isLoading={showOrdersSkeleton}
        />
      )}

      {/* Sub-Tab 2: অগ্রিম পেমেন্ট */}
      {activeSubTab === 'advance' && perms.canViewAdvancePayments && (
        <Suspense fallback={<CodPaymentsSkeleton />}>
          <AdminDeliveryAdvance
            orders={orders}
            products={products}
            onVerifyPayment={onVerifyPayment}
            onUpdateOrderStatus={onUpdateOrderStatus}
            onUpdateOrder={onUpdateOrder}
            onOpenOrderDetails={onOpenOrderDetails}
            onOpenInvoice={onOpenInvoice}
            onRecordAuditLog={onRecordAuditLog}
            currentRole={currentRole}
            currentStaff={currentStaff}
            effectivePermissions={effectivePermissions ?? currentStaff?.permissions}
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            isLoading={showOrdersSkeleton}
          />
        </Suspense>
      )}
    </div>
  );
};
