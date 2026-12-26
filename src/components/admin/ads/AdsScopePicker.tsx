import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Globe, Layers, Package, Search, X } from 'lucide-react';
import type { LandingPageRecord, Product } from '../../../types/index.ts';
import type { AnalyticsScope } from '../../../utils/trackingAnalytics.ts';

export interface AdsScopeSelection {
  scope: AnalyticsScope;
  productId: string;
  landingPageSlug: string;
}

interface AdsScopePickerProps {
  value: AdsScopeSelection;
  onChange: (next: AdsScopeSelection) => void;
  products: Product[];
  landingPages?: LandingPageRecord[];
  isBn: boolean;
}

function isLikelyTestProduct(p: Product): boolean {
  const hay = `${p.name || ''} ${p.sku || ''} ${p.id || ''}`.toLowerCase();
  return /\btest\b|\bdemo\b|\bdummy\b|\bsample\b/.test(hay);
}

export const AdsScopePicker: React.FC<AdsScopePickerProps> = ({
  value,
  onChange,
  products,
  landingPages = [],
  isBn,
}) => {
  const [open, setOpen] = useState(false);
  const [activeGroup, setActiveGroup] = useState<'all' | 'product' | 'landing_page'>(
    value.scope === 'website' ? 'all' : value.scope
  );
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    if (open) {
      document.addEventListener('mousedown', onOutside);
      document.addEventListener('keydown', onEsc);
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const sortedProducts = useMemo(() => {
    return [...products].sort((a, b) => {
      const aTest = isLikelyTestProduct(a) ? 1 : 0;
      const bTest = isLikelyTestProduct(b) ? 1 : 0;
      if (aTest !== bTest) return aTest - bTest;
      return (a.banglaName || a.name || '').localeCompare(b.banglaName || b.name || '');
    });
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sortedProducts;
    return sortedProducts.filter(
      (p) =>
        (p.name || '').toLowerCase().includes(q) ||
        (p.banglaName || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.id || '').toLowerCase().includes(q)
    );
  }, [sortedProducts, query]);

  const filteredLandings = useMemo(() => {
    const valid = landingPages.filter((lp) => lp.slug);
    const q = query.trim().toLowerCase();
    if (!q) return valid;
    return valid.filter(
      (lp) =>
        (lp.name || '').toLowerCase().includes(q) ||
        (lp.slug || '').toLowerCase().includes(q)
    );
  }, [landingPages, query]);

  const selectedProduct = useMemo(
    () =>
      value.scope === 'product'
        ? products.find((p) => p.id === value.productId) || null
        : null,
    [value, products]
  );

  const selectedLanding = useMemo(
    () =>
      value.scope === 'landing_page'
        ? landingPages.find(
            (lp) => (lp.slug || '').toLowerCase() === value.landingPageSlug.toLowerCase()
          ) || null
        : null,
    [value, landingPages]
  );

  const isFiltered = value.scope !== 'website';

  const triggerLabel =
    value.scope === 'product'
      ? selectedProduct?.banglaName || selectedProduct?.name || value.productId
      : value.scope === 'landing_page'
      ? selectedLanding?.name || `/${value.landingPageSlug}`
      : isBn
      ? 'সব পেজ'
      : 'All website';

  const clearSelection = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    onChange({ scope: 'website', productId: '', landingPageSlug: '' });
    setQuery('');
    setActiveGroup('all');
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative flex items-center gap-1.5 min-w-0">
      <button
        type="button"
        onClick={() => {
          setActiveGroup(value.scope === 'website' ? 'product' : value.scope);
          setOpen((prev) => !prev);
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="inline-flex h-9 max-w-[260px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 hover:border-slate-300 transition-colors cursor-pointer"
      >
        {value.scope === 'product' ? (
          selectedProduct?.image || selectedProduct?.images?.[0] ? (
            <img
              src={selectedProduct.image || selectedProduct.images?.[0]}
              alt=""
              referrerPolicy="no-referrer"
              className="h-5 w-5 rounded object-cover shrink-0 bg-slate-100"
            />
          ) : (
            <Package className="h-4 w-4 text-slate-400 shrink-0" />
          )
        ) : value.scope === 'landing_page' ? (
          <Layers className="h-4 w-4 text-slate-400 shrink-0" />
        ) : (
          <Globe className="h-4 w-4 text-slate-400 shrink-0" />
        )}
        <span className="truncate">{triggerLabel}</span>
        {selectedProduct?.sku && (
          <span className="hidden sm:inline text-xs font-mono text-slate-400 shrink-0">
            {selectedProduct.sku}
          </span>
        )}
        <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0 ml-auto" />
      </button>

      {isFiltered && (
        <button
          type="button"
          onClick={clearSelection}
          aria-label={isBn ? 'ফিল্টার সরান' : 'Clear filter'}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label={isBn ? 'রিপোর্ট স্কোপ' : 'Report scope'}
          className="absolute left-0 top-11 z-50 w-[300px] sm:w-[340px] rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden"
        >
          {/* Search Input */}
          <div className="relative border-b border-slate-100 p-2">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isBn ? 'নাম বা SKU খুঁজুন...' : 'Search name or SKU...'}
              className="w-full h-9 rounded-lg bg-slate-50 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
            />
          </div>

          {/* Scope Type Tabs */}
          <div className="flex items-center gap-1 border-b border-slate-100 px-2 py-1.5 bg-slate-50/50">
            {(
              [
                { id: 'all', label: isBn ? 'সব' : 'All' },
                { id: 'product', label: isBn ? 'প্রোডাক্ট' : 'Product' },
                { id: 'landing_page', label: isBn ? 'ল্যান্ডিং' : 'Landing' },
              ] as const
            ).map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  if (g.id === 'all') {
                    clearSelection();
                  } else {
                    setActiveGroup(g.id);
                  }
                }}
                className={`flex-1 h-8 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeGroup === g.id
                    ? 'bg-white text-[#0F766E] shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>

          {/* Results List */}
          <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
            {activeGroup === 'product' && (
              <>
                {filteredProducts.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">
                    {isBn ? 'প্রোডাক্ট পাওয়া যায়নি' : 'No products found'}
                  </div>
                ) : (
                  filteredProducts.map((p) => {
                    const img = p.image || p.images?.[0];
                    const selected = value.scope === 'product' && value.productId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onChange({ scope: 'product', productId: p.id, landingPageSlug: '' });
                          setOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#0F766E]/8 text-[#0F766E]'
                            : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        {img ? (
                          <img
                            src={img}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 rounded-md object-cover shrink-0 bg-slate-100"
                          />
                        ) : (
                          <div className="h-8 w-8 rounded-md bg-slate-100 flex items-center justify-center shrink-0">
                            <Package className="h-4 w-4 text-slate-400" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium truncate">
                            {p.banglaName || p.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 truncate">
                            {p.sku || p.id}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </>
            )}

            {activeGroup === 'landing_page' && (
              <>
                {filteredLandings.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">
                    {isBn ? 'ল্যান্ডিং পেজ নেই' : 'No landing pages'}
                  </div>
                ) : (
                  filteredLandings.map((lp) => {
                    const slug = (lp.slug || '').toLowerCase();
                    const selected =
                      value.scope === 'landing_page' &&
                      value.landingPageSlug.toLowerCase() === slug;
                    return (
                      <button
                        key={lp.id || slug}
                        type="button"
                        onClick={() => {
                          onChange({ scope: 'landing_page', productId: '', landingPageSlug: slug });
                          setOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#0F766E]/8 text-[#0F766E]'
                            : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="h-8 w-8 rounded-md bg-slate-100 flex items-center justify-center shrink-0">
                          <Layers className="h-4 w-4 text-slate-400" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium truncate">{lp.name || slug}</div>
                          <div className="text-[11px] font-mono text-slate-400 truncate">
                            /lp/{slug}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
