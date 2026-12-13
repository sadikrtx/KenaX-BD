import React, { useEffect, useMemo, useState } from 'react';
import { Bell, Gift, ShieldAlert, Tag } from 'lucide-react';
import type {
  Category,
  Coupon,
  Order,
  Product,
  SiteSettings,
  StaffUser,
  UserRole,
} from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { AdminOfferPopupManager } from './AdminOfferPopupManager';
import { AdminCoupons } from './AdminCoupons';
import { AdminSalesPop } from './AdminSalesPop';
import {
  isOffersCouponsSubTabAllowed,
  resolveAllowedOffersCouponsSubTab,
  resolveOffersCouponsPermissions,
  type OffersCouponsSubTab,
} from '../../utils/offersCouponsHub';

export interface AdminOffersCouponsHubProps {
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  effectivePermissions?: string[];
  targetSubTab?: OffersCouponsSubTab | null;
  onSubTabChange?: (subTab: OffersCouponsSubTab) => void;

  // Popup Slides props
  settings: SiteSettings;
  onUpdateSettings: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  categories?: Category[];
  products?: Product[];

  // Coupons props
  coupons: Coupon[];
  orders?: Order[];
  onAddCoupon: (coupon: Coupon) => void;
  onUpdateCoupon?: (coupon: Coupon) => void;
  onDeleteCoupon: (couponId: string) => void;

  // Sales Notification audit callback
  onRecordAudit?: (
    action: string,
    module: string,
    targetId?: string,
    details?: string
  ) => void;
}

export const AdminOffersCouponsHub: React.FC<AdminOffersCouponsHubProps> = ({
  currentRole,
  currentStaff,
  effectivePermissions,
  targetSubTab,
  onSubTabChange,
  settings,
  onUpdateSettings,
  categories = [],
  products = [],
  coupons,
  orders = [],
  onAddCoupon,
  onUpdateCoupon,
  onDeleteCoupon,
  onRecordAudit,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const perms = useMemo(
    () =>
      resolveOffersCouponsPermissions(
        currentRole,
        effectivePermissions ?? currentStaff?.permissions
      ),
    [currentRole, effectivePermissions, currentStaff?.permissions]
  );

  const [activeSubTab, setActiveSubTab] = useState<OffersCouponsSubTab>(
    () => resolveAllowedOffersCouponsSubTab(targetSubTab, perms) || 'slides'
  );

  // Sync when legacy route or explicit URL subtab changes
  useEffect(() => {
    if (!targetSubTab) return;
    const allowed = resolveAllowedOffersCouponsSubTab(targetSubTab, perms);
    if (allowed) {
      setActiveSubTab(allowed);
    }
  }, [targetSubTab, perms]);

  // Ensure activeSubTab stays within user permissions if role/permissions change
  useEffect(() => {
    if (!isOffersCouponsSubTabAllowed(activeSubTab, perms)) {
      const fallback = resolveAllowedOffersCouponsSubTab(null, perms);
      if (fallback) setActiveSubTab(fallback);
    }
  }, [activeSubTab, perms]);

  const handleSelectSubTab = (next: OffersCouponsSubTab) => {
    if (!isOffersCouponsSubTabAllowed(next, perms)) return;
    setActiveSubTab(next);
    onSubTabChange?.(next);
  };

  if (!perms.canViewMergedTab) {
    return (
      <div
        data-testid="offers-coupons-no-access"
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
              ? 'আপনার একাউন্টে অফার ও কুপন দেখার অনুমতি নেই।'
              : 'You do not have permission to view Offers & Coupons.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="offers-coupons-hub">
      {/* Unified Header + Sub-tab Switcher */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 px-4 py-3.5 sm:px-5 sm:py-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 dark:bg-teal-950/70 text-[#0F766E] dark:text-teal-300 flex items-center justify-center shrink-0">
            <Gift className="w-4.5 h-4.5" />
          </div>
          <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white truncate">
            {isBn ? 'অফার ও কুপন' : 'Offers & Coupons'}
          </h1>
        </div>

        {/* Sub-tab Segmented Bar — hides any sub-tab user lacks permission for */}
        <div
          role="tablist"
          aria-label={isBn ? 'অফার ও কুপন সেকশন' : 'Offers & Coupons sections'}
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 self-start lg:self-auto max-w-full overflow-x-auto scrollbar-none"
        >
          {perms.canViewPopupSlides && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'slides'}
              data-testid="offers-coupons-subtab-slides"
              onClick={() => handleSelectSubTab('slides')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                activeSubTab === 'slides'
                  ? 'bg-[#0F766E] text-white shadow-2xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Gift className="w-3.5 h-3.5" />
              <span>{isBn ? 'পপআপ স্লাইড' : 'Popup Slides'}</span>
            </button>
          )}

          {perms.canViewCoupons && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'coupons'}
              data-testid="offers-coupons-subtab-coupons"
              onClick={() => handleSelectSubTab('coupons')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                activeSubTab === 'coupons'
                  ? 'bg-[#0F766E] text-white shadow-2xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              <span>{isBn ? 'কুপনসমূহ' : 'Coupons'}</span>
            </button>
          )}

          {perms.canViewSalesPop && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'sales-pop'}
              data-testid="offers-coupons-subtab-sales-pop"
              onClick={() => handleSelectSubTab('sales-pop')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                activeSubTab === 'sales-pop'
                  ? 'bg-[#0F766E] text-white shadow-2xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{isBn ? 'ক্রয় নোটিফিকেশন' : 'Sales Notification'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-Tab 1: পপআপ স্লাইড */}
      {activeSubTab === 'slides' && perms.canViewPopupSlides && (
        <AdminOfferPopupManager
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          categories={categories}
          products={products}
          coupons={coupons}
          onAddCoupon={onAddCoupon}
          canCreateCoupon={perms.canCreateCoupon}
          embeddedInHub={true}
        />
      )}

      {/* Sub-Tab 2: কুপনসমূহ */}
      {activeSubTab === 'coupons' && perms.canViewCoupons && (
        <AdminCoupons
          coupons={coupons}
          orders={orders}
          onAddCoupon={onAddCoupon}
          onUpdateCoupon={onUpdateCoupon}
          onDeleteCoupon={onDeleteCoupon}
          currentRole={currentRole}
          currentStaff={currentStaff}
        />
      )}

      {/* Sub-Tab 3: ক্রয় নোটিফিকেশন */}
      {activeSubTab === 'sales-pop' && perms.canViewSalesPop && (
        <AdminSalesPop
          products={products}
          orders={orders}
          onRecordAudit={onRecordAudit}
          embeddedInHub={true}
        />
      )}
    </div>
  );
};
