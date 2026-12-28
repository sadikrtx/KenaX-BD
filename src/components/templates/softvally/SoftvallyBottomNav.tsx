import React, { useMemo, useState } from 'react';
import { ChevronRight, Home, LayoutGrid, ShoppingBag, User, X } from 'lucide-react';
import type { Category, CustomerRecord, Product } from '../../../types';
import { filterSoftvallyProducts, getSoftvallyVisibleCategories } from './softvallyHelpers';

interface SoftvallyBottomNavProps {
  currentView: string;
  cartCount: number;
  isCartOpen: boolean;
  currentCustomer?: CustomerRecord | null;
  categories: Category[];
  products: Product[];
  onNavigate: (view: string) => void;
  onOpenCart: () => void;
  onOpenCustomerAuth: () => void;
  onSelectCategory: (cat: string, sub?: string, subSub?: string) => void;
}

export const SoftvallyBottomNav: React.FC<SoftvallyBottomNavProps> = ({
  currentView,
  cartCount,
  isCartOpen,
  currentCustomer,
  categories,
  products,
  onNavigate,
  onOpenCart,
  onOpenCustomerAuth,
  onSelectCategory,
}) => {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const visibleCategories = useMemo(
    () => getSoftvallyVisibleCategories(categories, filterSoftvallyProducts(products)),
    [categories, products]
  );

  const isHomeActive = currentView === 'home' && !isDrawerOpen && !isCartOpen;
  const isAccountActive =
    (currentView === 'customer-dashboard' ||
      currentView === 'auth' ||
      currentView === 'login' ||
      currentView === 'register') &&
    !isDrawerOpen &&
    !isCartOpen;

  return (
    <>
      <nav
        data-testid="softvally-bottom-nav"
        aria-label="মোবাইল নেভিগেশন"
        className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-[#FFFBFD]/95 backdrop-blur-md border-t border-[#F1E2E7] shadow-[0_-6px_22px_-8px_rgba(122,40,72,0.16)] pb-[env(safe-area-inset-bottom,0px)]"
      >
        <div className="grid grid-cols-4 h-16 px-2">
          <button
            type="button"
            onClick={() => {
              setIsDrawerOpen(false);
              onNavigate('home');
              window.scrollTo({ top: 0, behavior: 'instant' });
            }}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer relative ${
              isHomeActive ? 'text-[#BE3E6D] font-bold' : 'text-[#6D4858]'
            }`}
          >
            {isHomeActive && (
              <span className="absolute top-0 w-8 h-0.5 rounded-full bg-[#BE3E6D]" />
            )}
            <Home className="w-5 h-5" strokeWidth={isHomeActive ? 2.2 : 1.85} />
            <span className="text-[11px] leading-none">হোম</span>
          </button>

          <button
            type="button"
            onClick={() => setIsDrawerOpen((prev) => !prev)}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer relative ${
              isDrawerOpen ? 'text-[#BE3E6D] font-bold' : 'text-[#6D4858]'
            }`}
          >
            {isDrawerOpen && (
              <span className="absolute top-0 w-8 h-0.5 rounded-full bg-[#BE3E6D]" />
            )}
            <LayoutGrid className="w-5 h-5" strokeWidth={isDrawerOpen ? 2.2 : 1.85} />
            <span className="text-[11px] leading-none">ক্যাটাগরি</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsDrawerOpen(false);
              onOpenCart();
            }}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer relative ${
              isCartOpen ? 'text-[#BE3E6D] font-bold' : 'text-[#6D4858]'
            }`}
          >
            {isCartOpen && (
              <span className="absolute top-0 w-8 h-0.5 rounded-full bg-[#BE3E6D]" />
            )}
            <div className="relative">
              <ShoppingBag className="w-5 h-5" strokeWidth={isCartOpen ? 2.2 : 1.85} />
              {cartCount > 0 && (
                <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[#BE3E6D] text-white text-[9px] font-bold leading-none flex items-center justify-center tabular-nums">
                  {cartCount > 99 ? '99+' : cartCount}
                </span>
              )}
            </div>
            <span className="text-[11px] leading-none">কার্ট</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsDrawerOpen(false);
              if (currentCustomer) onNavigate('customer-dashboard');
              else onOpenCustomerAuth();
            }}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer relative ${
              isAccountActive ? 'text-[#BE3E6D] font-bold' : 'text-[#6D4858]'
            }`}
          >
            {isAccountActive && (
              <span className="absolute top-0 w-8 h-0.5 rounded-full bg-[#BE3E6D]" />
            )}
            <User className="w-5 h-5" strokeWidth={isAccountActive ? 2.2 : 1.85} />
            <span className="text-[11px] leading-none">অ্যাকাউন্ট</span>
          </button>
        </div>
      </nav>

      {/* Mobile Categories Drawer */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-[95] md:hidden flex">
          <div
            className="fixed inset-0 bg-[#2E1823]/40"
            onClick={() => setIsDrawerOpen(false)}
          />
          <div className="relative w-[82%] max-w-[320px] h-full bg-[#FFFBFD] shadow-2xl z-10 flex flex-col border-r border-[#F1E2E7]">
            <div className="px-4 py-3.5 border-b border-[#F1E2E7] flex items-center justify-between bg-[#FFF4F7]">
              <h3 className="text-base font-bold text-[#2E1E26]">ক্যাটাগরি</h3>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                aria-label="বন্ধ করুন"
                className="w-8 h-8 rounded-full bg-white border border-[#EED9E0] flex items-center justify-center text-[#5E414E] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              <button
                type="button"
                onClick={() => {
                  onSelectCategory('All', 'All', 'All');
                  onNavigate('shop');
                  setIsDrawerOpen(false);
                }}
                className="w-full px-3.5 py-3 rounded-2xl bg-[#FFF3F7] border border-[#F1D2DE] text-[#9E2E58] text-sm font-bold flex items-center justify-between cursor-pointer"
              >
                <span>সব পণ্য দেখুন</span>
                <ChevronRight className="w-4 h-4" />
              </button>

              {visibleCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    onSelectCategory(cat.name, 'All', 'All');
                    onNavigate('shop');
                    setIsDrawerOpen(false);
                  }}
                  className="w-full px-3 py-2.5 rounded-2xl bg-white border border-[#F1E2E7] flex items-center gap-3 text-left cursor-pointer hover:border-[#BE3E6D]/40"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#FAF2F5] overflow-hidden shrink-0 flex items-center justify-center">
                    {cat.image ? (
                      <img
                        src={cat.image}
                        alt={cat.displayName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ShoppingBag className="w-4 h-4 text-[#C89BAB]" />
                    )}
                  </div>
                  <span className="flex-1 text-sm font-semibold text-[#2E1E26] truncate">
                    {cat.displayName}
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#B892A2] shrink-0" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
