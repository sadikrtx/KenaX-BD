import React from 'react';

/**
 * Exact shape-matched skeletons so NO page ever shows a blank spinner
 * or flashes a fake empty state ("কোনো COD অর্ডার পাওয়া যায়নি · ৳০").
 */

export const ProductPageSkeleton: React.FC = () => (
  <div
    data-testid="product-page-skeleton"
    className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 animate-pulse"
  >
    <div className="h-4 w-48 rounded bg-slate-200/80 mb-5" />
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10">
      {/* Gallery */}
      <div className="lg:col-span-6 space-y-3">
        <div className="aspect-square w-full rounded-2xl bg-slate-200/80" />
        <div className="grid grid-cols-5 gap-2.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="aspect-square rounded-xl bg-slate-200/70" />
          ))}
        </div>
      </div>
      {/* Details */}
      <div className="lg:col-span-6 space-y-4">
        <div className="h-4 w-28 rounded-full bg-teal-100/80" />
        <div className="h-8 w-4/5 rounded-lg bg-slate-200/90" />
        <div className="h-9 w-40 rounded-lg bg-slate-200/90" />
        <div className="space-y-2 pt-2">
          <div className="h-3.5 w-24 rounded bg-slate-200/70" />
          <div className="flex gap-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-10 w-20 rounded-xl bg-slate-200/70" />
            ))}
          </div>
        </div>
        <div className="space-y-2 pt-1">
          <div className="h-3.5 w-20 rounded bg-slate-200/70" />
          <div className="flex gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-10 w-12 rounded-xl bg-slate-200/70" />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 pt-4">
          <div className="h-12 rounded-xl bg-slate-200/80" />
          <div className="h-12 rounded-xl bg-teal-200/70" />
        </div>
        <div className="h-28 rounded-2xl bg-slate-100 border border-slate-200/70 mt-4" />
      </div>
    </div>
  </div>
);

export const LandingPageSkeleton: React.FC = () => (
  <div
    data-testid="landing-page-skeleton"
    className="min-h-screen bg-[#FFF9EC] py-6 sm:py-10 px-4 animate-pulse"
  >
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="bg-white rounded-3xl border border-[#EDE5D5] p-5 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 space-y-4">
          <div className="h-5 w-32 rounded-full bg-teal-100" />
          <div className="h-9 w-full rounded-xl bg-slate-200/90" />
          <div className="h-6 w-3/4 rounded-lg bg-slate-200/70" />
          <div className="h-10 w-44 rounded-xl bg-amber-100" />
          <div className="h-12 w-full sm:w-56 rounded-xl bg-teal-200/80" />
        </div>
        <div className="lg:col-span-6">
          <div className="aspect-square w-full rounded-2xl bg-slate-200/80" />
        </div>
      </div>
      <div className="bg-white rounded-3xl border border-[#EDE5D5] p-6 space-y-4">
        <div className="h-6 w-48 rounded-lg bg-slate-200/80 mx-auto" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-slate-100" />
          ))}
        </div>
      </div>
    </div>
  </div>
);

export const CheckoutPageSkeleton: React.FC = () => (
  <div
    data-testid="checkout-page-skeleton"
    className="max-w-5xl mx-auto px-4 py-6 sm:py-8 animate-pulse"
  >
    <div className="h-7 w-44 rounded-lg bg-slate-200/90 mb-5" />
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 bg-white rounded-2xl border border-[#EDE7DD] p-5 space-y-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-1.5">
            <div className="h-3.5 w-28 rounded bg-slate-200/80" />
            <div className="h-11 w-full rounded-xl bg-slate-100" />
          </div>
        ))}
        <div className="h-24 rounded-xl bg-slate-100" />
      </div>
      <div className="lg:col-span-5 bg-white rounded-2xl border border-[#EDE7DD] p-5 space-y-4">
        <div className="h-5 w-36 rounded bg-slate-200/80" />
        {[0, 1].map((i) => (
          <div key={i} className="flex gap-3">
            <div className="w-16 h-16 rounded-xl bg-slate-200/80 shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-3/4 rounded bg-slate-200/80" />
              <div className="h-4 w-1/3 rounded bg-slate-200/70" />
            </div>
          </div>
        ))}
        <div className="h-12 w-full rounded-xl bg-teal-200/70 mt-4" />
      </div>
    </div>
  </div>
);

export const TrackOrderSkeleton: React.FC = () => (
  <div
    data-testid="track-order-skeleton"
    className="max-w-3xl mx-auto px-4 py-8 sm:py-12 animate-pulse space-y-6"
  >
    <div className="bg-white rounded-2xl border border-[#EDE7DD] p-6 space-y-4">
      <div className="h-7 w-48 rounded-lg bg-slate-200/90 mx-auto" />
      <div className="h-4 w-72 max-w-full rounded bg-slate-200/70 mx-auto" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
        <div className="h-11 rounded-xl bg-slate-100" />
        <div className="h-11 rounded-xl bg-slate-100" />
      </div>
      <div className="h-11 w-full rounded-xl bg-teal-200/70" />
    </div>
  </div>
);

export const ShopCatalogSkeleton: React.FC = () => (
  <div
    data-testid="shop-catalog-skeleton"
    className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 animate-pulse"
  >
    <div className="flex items-center justify-between mb-5">
      <div className="h-7 w-44 rounded-lg bg-slate-200/90" />
      <div className="h-9 w-36 rounded-xl bg-slate-200/70" />
    </div>
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <div key={i} className="bg-white rounded-2xl border border-[#EDE7DD] overflow-hidden">
          <div className="aspect-[4/5] bg-slate-200/80" />
          <div className="p-3.5 space-y-2.5">
            <div className="h-4 w-4/5 rounded bg-slate-200/80" />
            <div className="h-5 w-1/2 rounded bg-slate-200/90" />
            <div className="h-9 w-full rounded-xl bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const PolicyPageSkeleton: React.FC = () => (
  <div
    data-testid="policy-page-skeleton"
    className="max-w-4xl mx-auto px-4 py-8 sm:py-10 animate-pulse space-y-5"
  >
    <div className="h-8 w-56 rounded-lg bg-slate-200/90" />
    <div className="bg-white rounded-2xl border border-[#EDE7DD] p-6 space-y-3">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className={`h-4 rounded bg-slate-200/70 ${i % 2 === 0 ? 'w-full' : 'w-5/6'}`} />
      ))}
    </div>
  </div>
);

export const AdminShellSkeleton: React.FC = () => (
  <div
    data-testid="admin-shell-skeleton"
    className="min-h-screen bg-[#F8FAFC] flex animate-pulse"
  >
    <aside className="hidden lg:block w-64 bg-white border-r border-slate-200 p-4 space-y-3 shrink-0">
      <div className="h-9 w-36 rounded-xl bg-slate-200/80 mb-5" />
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
        <div key={i} className="h-9 w-full rounded-xl bg-slate-100" />
      ))}
    </aside>
    <div className="flex-1 min-w-0 flex flex-col">
      <div className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between">
        <div className="h-6 w-40 rounded-lg bg-slate-200/80" />
        <div className="flex items-center gap-2">
          <div className="h-9 w-9 rounded-xl bg-slate-100" />
          <div className="h-9 w-28 rounded-xl bg-slate-100" />
        </div>
      </div>
      <div className="p-4 sm:p-6 space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-white border border-slate-200/80 p-4 space-y-2">
              <div className="h-3.5 w-24 rounded bg-slate-200/80" />
              <div className="h-7 w-28 rounded bg-slate-200" />
            </div>
          ))}
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 rounded-xl bg-slate-100" />
          ))}
        </div>
      </div>
    </div>
  </div>
);

export const CodPaymentsSkeleton: React.FC = () => (
  <div
    data-testid="cod-payments-skeleton"
    className="space-y-4 animate-pulse"
    aria-busy="true"
    aria-label="ক্যাশ অন ডেলিভারি তথ্য লোড হচ্ছে"
  >
    {/* Top 4 KPI Cards */}
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <div className="h-3.5 w-24 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-700/70" />
          </div>
          <div className="h-7 w-28 rounded-lg bg-slate-200 dark:bg-slate-700" />
          <div className="h-3 w-32 rounded bg-slate-100 dark:bg-slate-700/60" />
        </div>
      ))}
    </div>

    {/* Teal COD Banner Shell */}
    <div className="rounded-2xl bg-[#0F766E]/15 border border-[#0F766E]/20 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="space-y-2">
        <div className="h-5 w-48 rounded bg-[#0F766E]/25" />
        <div className="h-3.5 w-64 rounded bg-[#0F766E]/15" />
      </div>
      <div className="flex items-center gap-2">
        <div className="h-9 w-28 rounded-xl bg-white/70 dark:bg-slate-800/70" />
        <div className="h-9 w-28 rounded-xl bg-white/70 dark:bg-slate-800/70" />
      </div>
    </div>

    {/* 2-col Courier & Totals Cards */}
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {[0, 1].map((i) => (
        <div
          key={i}
          className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-7 w-28 rounded-lg bg-slate-100 dark:bg-slate-700/70" />
          </div>
          {[0, 1, 2].map((r) => (
            <div key={r} className="h-10 rounded-xl bg-slate-100 dark:bg-slate-700/50" />
          ))}
        </div>
      ))}
    </div>

    {/* Orders Table Shell */}
    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
        <div className="h-4 w-32 rounded bg-slate-200 dark:bg-slate-700" />
        <div className="h-6 w-14 rounded-full bg-slate-100 dark:bg-slate-700" />
      </div>
      <div className="divide-y divide-slate-100 dark:divide-slate-700/70">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-slate-200 dark:bg-slate-700 shrink-0" />
              <div className="space-y-2 flex-1 max-w-xs">
                <div className="h-3.5 w-32 rounded bg-slate-200 dark:bg-slate-700" />
                <div className="h-3 w-48 rounded bg-slate-100 dark:bg-slate-700/60" />
              </div>
            </div>
            <div className="hidden sm:block h-6 w-20 rounded-full bg-slate-100 dark:bg-slate-700" />
            <div className="h-5 w-16 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-8 w-20 rounded-lg bg-slate-100 dark:bg-slate-700" />
          </div>
        ))}
      </div>
    </div>
  </div>
);

export const StorefrontRouteSkeleton: React.FC<{ view: string }> = ({ view }) => {
  if (view === 'product') return <ProductPageSkeleton />;
  if (view === 'landing-page' || view === 'lp') return <LandingPageSkeleton />;
  if (view === 'checkout') return <CheckoutPageSkeleton />;
  if (view === 'track' || view === 'track-order') return <TrackOrderSkeleton />;
  if (view === 'shop' || view.startsWith('tag:') || view.startsWith('tag-') || view === 'tag-view') {
    return <ShopCatalogSkeleton />;
  }
  if (view === 'policy' || view === 'about' || view === 'contact') return <PolicyPageSkeleton />;
  if (view === 'admin-dashboard' || view === 'admin') return <AdminShellSkeleton />;
  return <ShopCatalogSkeleton />;
};
