import React from 'react';
import { LayoutDashboard, ReceiptText, Package } from 'lucide-react';
import { AdminTab } from './AdminSidebar';
import { useLanguage } from '../../context/LanguageContext';

interface AdminMobileBottomNavProps {
  currentTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
}

export const AdminMobileBottomNav: React.FC<AdminMobileBottomNavProps> = ({
  currentTab,
  onSelectTab,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const items: Array<{
    id: 'overview' | 'orders' | 'products';
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    isActive: boolean;
  }> = [
    {
      id: 'overview',
      label: isBn ? 'ড্যাশবোর্ড' : 'Dashboard',
      icon: LayoutDashboard,
      isActive: currentTab === 'overview',
    },
    {
      id: 'orders',
      label: isBn ? 'অর্ডার' : 'Orders',
      icon: ReceiptText,
      isActive: currentTab === 'orders' || currentTab === 'confirmed-orders',
    },
    {
      id: 'products',
      label: isBn ? 'পণ্য' : 'Products',
      icon: Package,
      isActive:
        currentTab === 'products' ||
        currentTab === 'product-edit' ||
        currentTab === 'product-performance',
    },
  ];

  return (
    <nav
      data-testid="admin-mobile-bottom-nav"
      aria-label={isBn ? 'অ্যাডমিন মোবাইল নেভিগেশন' : 'Admin mobile navigation'}
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(15,23,42,0.06)]"
    >
      <div className="grid grid-cols-3">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`mobile-bottom-nav-${item.id}`}
              aria-current={item.isActive ? 'page' : undefined}
              onClick={() => onSelectTab(item.id)}
              className={`relative min-h-[56px] w-full flex flex-col items-center justify-center gap-1 px-2 py-1.5 transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E] ${
                item.isActive
                  ? 'text-[#0F766E] dark:text-teal-400 font-bold'
                  : 'text-slate-500 dark:text-slate-400 font-medium hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {item.isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-0.5 rounded-full bg-[#0F766E] dark:bg-teal-400"
                />
              )}
              <Icon
                className="w-5 h-5 shrink-0"
                strokeWidth={item.isActive ? 2.4 : 1.9}
              />
              <span className="text-[11.5px] leading-tight truncate max-w-full">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
