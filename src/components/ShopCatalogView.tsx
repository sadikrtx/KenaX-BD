import React, { useMemo, useState, useEffect } from 'react';
import {
  SlidersHorizontal,
  X,
  Check,
  ChevronDown,
  RotateCcw,
} from 'lucide-react';
import {
  Product,
  Category,
  UserRole,
  VariantLibraryType,
  CustomerRecord,
  HomeSliderSectionsSettings,
} from '../types';
import { ProductCard, type ProductReviewStats } from './ProductCard';
import { resolveTrueColorHex } from '../utils/storefrontHelpers';
import {
  doesProductMatchHomeCollection,
  getHomeCollectionLabel,
} from '../utils/homeCollectionMatcher';
import { sortProductsByPagePriority } from '../utils/productPriorityUtils';
import {
  DEFAULT_VARIANT_TYPES,
  doesLibraryTypeMatchAxis,
  formatVariantValueDisplay,
  isColorAxis,
  isSizeAxis,
  normalizeNumericDigits,
} from '../utils/variantSystem';
import { useHistoryModal } from '../utils/navigationHistory';
import { toBanglaDigits } from '../lib/landingPageHelpers';
import { useLanguage } from '../context/LanguageContext';

export type ShopSortOption =
  | 'featured'
  | 'price-low'
  | 'price-high'
  | 'name-asc'
  | 'newest'
  | 'rating';

export type ShopViewDensity = 'list' | 'grid-2' | 'grid-3' | 'grid-4' | 'grid-6';

export interface ShopFilterState {
  minPrice: number | null;
  maxPrice: number | null;
  selectedSizes: string[];
  selectedColors: string[];
  inStockOnly: boolean;
  discountedOnly: boolean;
  collection?: string | null;
}

export interface ShopCatalogViewProps {
  products: Product[];
  publishedProducts: Product[];
  categories: Category[];
  variantTypes?: VariantLibraryType[];
  selectedCategory: string;
  selectedSubcategory: string;
  selectedSubSubcategory: string;
  searchQuery: string;
  sortBy: ShopSortOption;
  onChangeSortBy: (sort: ShopSortOption) => void;
  filterState: ShopFilterState;
  onChangeFilterState: (next: ShopFilterState) => void;
  onClearAllFilters: () => void;
  onSelectCategory: (cat: string, sub?: string, subSub?: string) => void;
  onSelectSubcategory: (sub: string) => void;
  onSelectSubSubcategory: (subSub: string) => void;
  onNavigateHome: () => void;
  onAddToCart: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onBuyNow: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onQuickView: (product: Product) => void;
  onToggleWishlist: (product: Product) => void;
  wishlist: Product[];
  currentRole: UserRole;
  currentCustomer: CustomerRecord | null;
  onOpenCustomerAuth: () => void;
  homeSliderSections?: HomeSliderSectionsSettings;
  reviewStatsByProductId?: Record<string, ProductReviewStats>;
  lowStockThreshold?: number;
}

const SIZE_ORDER: Record<string, number> = {
  xxs: 1,
  xs: 2,
  s: 3,
  m: 4,
  l: 5,
  xl: 6,
  xxl: 7,
  '2xl': 7.1,
  xxxl: 8,
  '3xl': 8.1,
  '4xl': 9,
  '5xl': 10,
  'free size': 90,
  free: 91,
};

function sortSizeLabelsNaturally(a: string, b: string): number {
  const la = a.trim().toLowerCase();
  const lb = b.trim().toLowerCase();
  const oa = SIZE_ORDER[la];
  const ob = SIZE_ORDER[lb];
  if (oa !== undefined && ob !== undefined) return oa - ob;
  if (oa !== undefined) return -1;
  if (ob !== undefined) return 1;

  const na = parseFloat(normalizeNumericDigits(la));
  const nb = parseFloat(normalizeNumericDigits(lb));
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) {
    return na - nb;
  }
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
}

function isLightCssColor(color: string): boolean {
  const clean = color.trim().toLowerCase();
  let r = 0;
  let g = 0;
  let b = 0;

  if (clean.startsWith('#')) {
    const hex = clean.slice(1);
    if (hex.length === 3) {
      r = parseInt(hex[0] + hex[0], 16);
      g = parseInt(hex[1] + hex[1], 16);
      b = parseInt(hex[2] + hex[2], 16);
    } else if (hex.length === 6 || hex.length === 8) {
      r = parseInt(hex.slice(0, 2), 16);
      g = parseInt(hex.slice(2, 4), 16);
      b = parseInt(hex.slice(4, 6), 16);
    } else {
      return false;
    }
  } else if (clean.startsWith('rgb')) {
    const nums = clean.match(/\d+/g);
    if (!nums || nums.length < 3) return false;
    r = Number(nums[0]);
    g = Number(nums[1]);
    b = Number(nums[2]);
  } else {
    return false;
  }

  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance > 175;
}

// Helper: extract all authentic sizes directly from product data
export function extractProductSizes(
  product: Product,
  variantTypes: VariantLibraryType[] = DEFAULT_VARIANT_TYPES
): string[] {
  const seen = new Map<string, string>();
  const addSize = (raw?: string) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  };

  if (Array.isArray(product.sizes)) {
    product.sizes.forEach((s) => addSize(s));
  }

  if (Array.isArray(product.variationAxes)) {
    product.variationAxes.forEach((ax) => {
      if (!ax || !Array.isArray(ax.values)) return;
      if (isSizeAxis(ax)) {
        const libMatch = variantTypes.find((lt) => doesLibraryTypeMatchAxis(lt, ax));
        const kind = ax.kind || libMatch?.kind || 'text';
        const unit = ax.unit || libMatch?.unit;
        ax.values.forEach((v) => {
          addSize(formatVariantValueDisplay(v, unit, kind));
        });
      }
    });
  }

  if (Array.isArray(product.variations)) {
    product.variations.forEach((opt) => {
      if (!opt) return;
      if (opt.type === 'size' || isSizeAxis(opt.name)) {
        const list = opt.options || opt.values || [];
        list.forEach((val) => addSize(val));
      }
    });
  }

  if (Array.isArray(product.variants)) {
    product.variants.forEach((v) => {
      if (!v) return;
      if (v.size) addSize(v.size);
      if (v.attributes) {
        Object.entries(v.attributes).forEach(([k, val]) => {
          if (isSizeAxis(k)) addSize(val);
        });
      }
    });
  }

  return Array.from(seen.values());
}

// Helper: extract all authentic colours (name + TRUE stored hex or null — NEVER guessed/invented)
export function extractProductColors(
  product: Product,
  variantTypes: VariantLibraryType[] = DEFAULT_VARIANT_TYPES
): Array<{ name: string; hex: string | null }> {
  const map = new Map<string, { name: string; hex: string | null }>();

  const registerColor = (rawName?: string, rawHex?: string) => {
    const name = String(rawName || '').trim();
    if (!name) return;
    const key = name.toLowerCase();
    const validHex = resolveTrueColorHex(name, rawHex);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { name, hex: validHex });
    } else if (!existing.hex && validHex) {
      map.set(key, { name: existing.name, hex: validHex });
    }
  };

  // 1. Direct `product.colors`
  if (Array.isArray(product.colors)) {
    product.colors.forEach((c) => {
      if (!c) return;
      registerColor(c.name || c.colorName, c.hexCode || c.colorCode);
    });
  }

  // 2. Direct `product.colorVariants`
  if (Array.isArray(product.colorVariants)) {
    product.colorVariants.forEach((cv: any) => {
      if (!cv) return;
      registerColor(cv.colorName || cv.name, cv.colorCode || cv.hexCode);
    });
  }

  // 3. Modern `product.variationAxes` — read ONLY stored colorHex (or real stored hex from store variant library)
  if (Array.isArray(product.variationAxes)) {
    product.variationAxes.forEach((ax) => {
      if (!ax || !Array.isArray(ax.values) || !isColorAxis(ax)) return;
      const libMatch = variantTypes.find((lt) => doesLibraryTypeMatchAxis(lt, ax));
      ax.values.forEach((v) => {
        const label = String(v?.label || '').trim();
        if (!label) return;
        const libVal = libMatch?.values.find(
          (lv) =>
            (v.id && lv.id === v.id) ||
            lv.label.trim().toLowerCase() === label.toLowerCase()
        );
        registerColor(label, v.colorHex || libVal?.colorHex);
      });
    });
  }

  // 4. Legacy `product.variations`
  if (Array.isArray(product.variations)) {
    product.variations.forEach((opt) => {
      if (!opt) return;
      const colorOpt = opt.type === 'color' || isColorAxis(opt.name);
      if (!colorOpt) return;
      if (Array.isArray(opt.colorItems)) {
        opt.colorItems.forEach((ci) => {
          if (!ci) return;
          registerColor(ci.name || ci.colorName, ci.hexCode || ci.colorCode);
        });
      }
      const list = opt.options || opt.values || [];
      list.forEach((val) => {
        registerColor(val, undefined);
      });
    });
  }

  // 5. Legacy `product.variants` rows (registers colour name without inventing hex)
  if (Array.isArray(product.variants)) {
    product.variants.forEach((v) => {
      if (!v) return;
      if (v.color) registerColor(v.color, undefined);
      if (v.attributes) {
        Object.entries(v.attributes).forEach(([k, val]) => {
          if (isColorAxis(k)) registerColor(val, undefined);
        });
      }
    });
  }

  return Array.from(map.values());
}

export function isProductDiscounted(product: Product): boolean {
  const price = Number(product.price || 0);
  const orig = Number(product.originalPrice || 0);
  if (orig > price && price > 0) return true;
  if (typeof product.discountPercent === 'number' && product.discountPercent > 0) return true;
  if (product.discountType === 'flat' && Number(product.discountValue || 0) > 0) return true;
  return false;
}

export function isProductInStock(product: Product): boolean {
  if (product.stockStatus === 'out_of_stock' || product.stockStatus === 'upcoming') return false;
  return (product.stock ?? 0) > 0;
}

// Check if a product matches a category (including its nested subcategories)
export function doesProductMatchCategory(
  p: Product,
  targetCategory: string,
  categories: Category[]
): boolean {
  if (!targetCategory || targetCategory === 'All') return true;
  const targetCatLower = targetCategory.trim().toLowerCase();
  const pCat = (p.category || '').trim().toLowerCase();
  if (pCat === targetCatLower) return true;

  const catObj = categories.find((c) => {
    const cName = c.name.trim().toLowerCase();
    const cSlug = (c.slug || '').trim().toLowerCase();
    return (
      cName === targetCatLower ||
      cSlug === targetCatLower ||
      cName.replace(/[^a-z0-9]+/g, '-') === targetCatLower
    );
  });

  if (catObj) {
    if (pCat === catObj.name.trim().toLowerCase()) return true;
    if (catObj.subcategories) {
      const matchedInSub = catObj.subcategories.some((sub) => {
        const subName = (typeof sub === 'string' ? sub : sub.name).toLowerCase();
        if (pCat === subName || (p.subcategory && p.subcategory.toLowerCase() === subName)) {
          return true;
        }
        if (typeof sub === 'object' && sub.subSubcategories) {
          return sub.subSubcategories.some((child) => {
            const childLower = child.toLowerCase();
            return (
              pCat === childLower ||
              (p.subSubcategory && p.subSubcategory.toLowerCase() === childLower) ||
              (p.childSubcategory && p.childSubcategory.toLowerCase() === childLower)
            );
          });
        }
        return false;
      });
      if (matchedInSub) return true;
    }
  }
  return false;
}

// FIMON-style Dot / Bar View Icons (crisp & readable for List, 2, 3, 4, 6)
const ViewToggleIcon: React.FC<{ mode: ShopViewDensity }> = ({ mode }) => {
  if (mode === 'list') {
    return (
      <svg className="w-[18px] h-4" viewBox="0 0 20 16" fill="currentColor" aria-hidden="true">
        <circle cx="3" cy="3.5" r="1.4" />
        <rect x="6.5" y="2.6" width="10.5" height="1.8" rx="0.9" />
        <circle cx="3" cy="8" r="1.4" />
        <rect x="6.5" y="7.1" width="10.5" height="1.8" rx="0.9" />
        <circle cx="3" cy="12.5" r="1.4" />
        <rect x="6.5" y="11.6" width="10.5" height="1.8" rx="0.9" />
      </svg>
    );
  }

  if (mode === 'grid-2') {
    return (
      <svg className="w-[18px] h-4" viewBox="0 0 20 16" fill="currentColor" aria-hidden="true">
        {[4.5, 11.5].map((y, rIdx) =>
          [6.5, 13.5].map((x, cIdx) => <circle key={`${rIdx}_${cIdx}`} cx={x} cy={y} r="2.1" />)
        )}
      </svg>
    );
  }

  if (mode === 'grid-3') {
    return (
      <svg className="w-[18px] h-4" viewBox="0 0 20 16" fill="currentColor" aria-hidden="true">
        {[5, 11].map((y, rIdx) =>
          [4.5, 10, 15.5].map((x, cIdx) => <circle key={`${rIdx}_${cIdx}`} cx={x} cy={y} r="1.75" />)
        )}
      </svg>
    );
  }

  if (mode === 'grid-4') {
    return (
      <svg className="w-[18px] h-4" viewBox="0 0 20 16" fill="currentColor" aria-hidden="true">
        {[5.2, 10.8].map((y, rIdx) =>
          [3.2, 7.7, 12.3, 16.8].map((x, cIdx) => (
            <circle key={`${rIdx}_${cIdx}`} cx={x} cy={y} r="1.45" />
          ))
        )}
      </svg>
    );
  }

  // grid-6: 6 distinct crisp dots per row
  return (
    <svg className="w-5 h-4" viewBox="0 0 24 16" fill="currentColor" aria-hidden="true">
      {[5.5, 10.5].map((y, rIdx) =>
        [2.2, 6.1, 10, 13.9, 17.8, 21.7].map((x, cIdx) => (
          <circle key={`${rIdx}_${cIdx}`} cx={x} cy={y} r="1.2" />
        ))
      )}
    </svg>
  );
};

// Clean accessible switch for Availability / Offers toggles
const FilterToggleRow: React.FC<{
  label: string;
  count: number;
  checked: boolean;
  isBn?: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, count, checked, isBn = true, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className={`w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border transition-colors cursor-pointer text-left ${
      checked
        ? 'border-[#0E6B5C] bg-[#ECF5F3]/80'
        : 'border-[#DDD6CA] bg-white/75 hover:border-[#0E6B5C]/50'
    }`}
  >
    <div className="flex items-center gap-2 min-w-0">
      <span className={`text-xs font-bold truncate ${checked ? 'text-[#0E6B5C]' : 'text-[#1B1B1B]'}`}>
        {label}
      </span>
      <span className="text-[11px] font-semibold text-[#5C5A57] tabular-nums shrink-0">
        ({isBn ? toBanglaDigits(count) : count})
      </span>
    </div>
    <span
      aria-hidden="true"
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150 ${
        checked ? 'bg-[#0E6B5C]' : 'bg-[#D6CFC3]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform duration-150 ${
          checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
        }`}
      />
    </span>
  </button>
);

export const ShopCatalogView: React.FC<ShopCatalogViewProps> = ({
  products,
  publishedProducts,
  categories,
  variantTypes = DEFAULT_VARIANT_TYPES,
  selectedCategory,
  selectedSubcategory,
  selectedSubSubcategory,
  searchQuery,
  sortBy,
  onChangeSortBy,
  filterState,
  onChangeFilterState,
  onClearAllFilters,
  onSelectCategory,
  onSelectSubcategory,
  onSelectSubSubcategory,
  onNavigateHome,
  onAddToCart,
  onBuyNow,
  onQuickView,
  onToggleWishlist,
  wishlist,
  currentRole,
  currentCustomer,
  onOpenCustomerAuth,
  homeSliderSections,
  reviewStatsByProductId,
  lowStockThreshold = 5,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';
  const fmtNum = (val: string | number) => (isBn ? toBanglaDigits(val) : String(val));

  // Desktop & Mobile View Density (remembered in localStorage)
  const [viewDensity, setViewDensity] = useState<ShopViewDensity>(() => {
    try {
      const saved = localStorage.getItem('kenax_shop_view_density') as ShopViewDensity | null;
      if (
        saved === 'list' ||
        saved === 'grid-2' ||
        saved === 'grid-3' ||
        saved === 'grid-4' ||
        saved === 'grid-6'
      ) {
        return saved;
      }
    } catch {}
    return 'grid-4';
  });

  const handleSelectViewDensity = (mode: ShopViewDensity) => {
    setViewDensity(mode);
    try {
      localStorage.setItem('kenax_shop_view_density', mode);
    } catch {}
  };

  // Mobile Filter Bottom Sheet State
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  useHistoryModal(isMobileFilterOpen, () => setIsMobileFilterOpen(false), 'shop-mobile-filter-sheet');

  // Desktop sidebar open state (default open on desktop)
  const [isDesktopSidebarOpen, setIsDesktopSidebarOpen] = useState(true);

  // Track which dual-slider thumb was last touched so handles never lock together
  const [activePriceThumb, setActivePriceThumb] = useState<'min' | 'max'>('max');

  useEffect(() => {
    if (isMobileFilterOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isMobileFilterOpen]);

  // Helper: search matcher shared across category counts and base listing
  const matchesSearch = (p: Product): boolean => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return Boolean(
      p.name.toLowerCase().includes(q) ||
        (p.banglaName && p.banglaName.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.brand && p.brand.toLowerCase().includes(q)) ||
        (p.subcategory && p.subcategory.toLowerCase().includes(q)) ||
        (p.subSubcategory && p.subSubcategory.toLowerCase().includes(q)) ||
        (p.childSubcategory && p.childSubcategory.toLowerCase().includes(q)) ||
        (p.tags && p.tags.some((t) => t.toLowerCase().includes(q)))
    );
  };

  // 1. Base listing products (filtered by current category/subcategory/sub-subcategory, collection & search query)
  const baseListingProducts = useMemo(() => {
    let list = products.filter(matchesSearch);

    if (filterState.collection) {
      list = list.filter((p) => doesProductMatchHomeCollection(p, filterState.collection));
    }

    if (selectedCategory !== 'All') {
      list = list.filter((p) => doesProductMatchCategory(p, selectedCategory, categories));
    }

    if (selectedSubcategory !== 'All') {
      list = list.filter((p) => p.subcategory === selectedSubcategory);
    }

    if (selectedSubSubcategory !== 'All') {
      const target = selectedSubSubcategory.toLowerCase();
      list = list.filter((p) => {
        const direct = (p.subSubcategory || p.childSubcategory || '').toLowerCase();
        if (direct === target) return true;
        if (p.tags && p.tags.some((t) => t.toLowerCase() === target)) return true;
        if (p.name.toLowerCase().includes(target)) return true;
        if (p.description && p.description.toLowerCase().includes(target)) return true;
        return false;
      });
    }

    return list;
  }, [
    products,
    categories,
    selectedCategory,
    selectedSubcategory,
    selectedSubSubcategory,
    searchQuery,
    filterState.collection,
  ]);

  // 2. Price bounds (actual lowest and highest prices among products currently listed)
  const priceBounds = useMemo(() => {
    if (baseListingProducts.length === 0) {
      return { min: 0, max: 0 };
    }
    let min = Infinity;
    let max = -Infinity;
    for (const p of baseListingProducts) {
      const pr = Number(p.price || 0);
      if (pr < min) min = pr;
      if (pr > max) max = pr;
    }
    return {
      min: Number.isFinite(min) ? Math.floor(min) : 0,
      max: Number.isFinite(max) ? Math.ceil(max) : 0,
    };
  }, [baseListingProducts]);

  const effectiveMinPrice =
    filterState.minPrice !== null
      ? Math.max(priceBounds.min, Math.min(filterState.minPrice, priceBounds.max))
      : priceBounds.min;

  const effectiveMaxPrice =
    filterState.maxPrice !== null
      ? Math.min(priceBounds.max, Math.max(filterState.maxPrice, effectiveMinPrice))
      : priceBounds.max;

  const isPriceFilterActive =
    baseListingProducts.length > 0 &&
    priceBounds.max > priceBounds.min &&
    (effectiveMinPrice > priceBounds.min || effectiveMaxPrice < priceBounds.max);

  // Local draft strings for exact Min / Max input boxes so visitors can clear and type naturally
  const [minPriceDraft, setMinPriceDraft] = useState<string>(String(effectiveMinPrice));
  const [maxPriceDraft, setMaxPriceDraft] = useState<string>(String(effectiveMaxPrice));
  const [editingField, setEditingField] = useState<'min' | 'max' | null>(null);

  useEffect(() => {
    if (editingField !== 'min') {
      setMinPriceDraft(String(effectiveMinPrice));
    }
  }, [effectiveMinPrice, editingField]);

  useEffect(() => {
    if (editingField !== 'max') {
      setMaxPriceDraft(String(effectiveMaxPrice));
    }
  }, [effectiveMaxPrice, editingField]);

  // Helper to test whether a product matches active filter criteria (supports cross-facet counts)
  const matchesFilters = (
    p: Product,
    omitFacet?: 'size' | 'color' | 'inStock' | 'discounted' | 'price'
  ): boolean => {
    if (omitFacet !== 'price' && isPriceFilterActive) {
      const pr = Number(p.price || 0);
      if (pr < effectiveMinPrice || pr > effectiveMaxPrice) return false;
    }

    if (omitFacet !== 'size' && filterState.selectedSizes.length > 0) {
      const pSizes = extractProductSizes(p, variantTypes).map((s) => s.toLowerCase());
      const hasMatch = filterState.selectedSizes.some((sel) =>
        pSizes.includes(sel.toLowerCase())
      );
      if (!hasMatch) return false;
    }

    if (omitFacet !== 'color' && filterState.selectedColors.length > 0) {
      const pColors = extractProductColors(p, variantTypes).map((c) => c.name.toLowerCase());
      const hasMatch = filterState.selectedColors.some((sel) =>
        pColors.includes(sel.toLowerCase())
      );
      if (!hasMatch) return false;
    }

    if (omitFacet !== 'inStock' && filterState.inStockOnly) {
      if (!isProductInStock(p)) return false;
    }

    if (omitFacet !== 'discounted' && filterState.discountedOnly) {
      if (!isProductDiscounted(p)) return false;
    }

    return true;
  };

  // 3. Available Sizes with product counts (only existing sizes; 0-match hidden unless selected)
  const availableSizes = useMemo(() => {
    const pool = baseListingProducts.filter((p) => matchesFilters(p, 'size'));
    const counts = new Map<string, { label: string; count: number }>();

    baseListingProducts.forEach((p) => {
      extractProductSizes(p, variantTypes).forEach((sz) => {
        const key = sz.toLowerCase();
        if (!counts.has(key)) {
          counts.set(key, { label: sz, count: 0 });
        }
      });
    });

    pool.forEach((p) => {
      const seen = new Set<string>();
      extractProductSizes(p, variantTypes).forEach((sz) => {
        const key = sz.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          const item = counts.get(key);
          if (item) item.count += 1;
        }
      });
    });

    return Array.from(counts.values())
      .filter(
        (item) =>
          item.count > 0 ||
          filterState.selectedSizes.some((s) => s.toLowerCase() === item.label.toLowerCase())
      )
      .sort((a, b) => sortSizeLabelsNaturally(a.label, b.label));
  }, [baseListingProducts, filterState, effectiveMinPrice, effectiveMaxPrice, variantTypes]);

  // 4. Available Colors with TRUE stored color hex (or null if genuinely unstored) and product counts
  const availableColors = useMemo(() => {
    const pool = baseListingProducts.filter((p) => matchesFilters(p, 'color'));
    const colorMap = new Map<string, { name: string; hex: string | null; count: number }>();

    baseListingProducts.forEach((p) => {
      extractProductColors(p, variantTypes).forEach((c) => {
        const key = c.name.toLowerCase();
        const existing = colorMap.get(key);
        if (!existing) {
          colorMap.set(key, { name: c.name, hex: c.hex, count: 0 });
        } else if (!existing.hex && c.hex) {
          existing.hex = c.hex;
        }
      });
    });

    pool.forEach((p) => {
      const seen = new Set<string>();
      extractProductColors(p, variantTypes).forEach((c) => {
        const key = c.name.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          const entry = colorMap.get(key);
          if (entry) entry.count += 1;
        }
      });
    });

    return Array.from(colorMap.values()).filter(
      (item) =>
        item.count > 0 ||
        filterState.selectedColors.some((c) => c.toLowerCase() === item.name.toLowerCase())
    );
  }, [baseListingProducts, filterState, effectiveMinPrice, effectiveMaxPrice, variantTypes]);

  // Map color name (lowercase) -> true stored hex for Active Filter Chips
  const colorHexLookup = useMemo(() => {
    const lookup = new Map<string, string | null>();
    availableColors.forEach((c) => lookup.set(c.name.toLowerCase(), c.hex));
    return lookup;
  }, [availableColors]);

  // 5. Categories & Sub-categories derived from real products (hide 0-match categories unless selected)
  const sidebarCategories = useMemo(() => {
    const pool = products.filter((p) => matchesSearch(p) && matchesFilters(p));
    const visibleCats = [...categories]
      .filter((c) => !c.hidden)
      .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));

    const results: Array<{
      id: string;
      name: string;
      banglaName?: string;
      count: number;
      subcategories: Array<{ name: string; count: number }>;
    }> = [];

    const registeredNames = new Set<string>();

    visibleCats.forEach((cat) => {
      registeredNames.add(cat.name.trim().toLowerCase());
      const catProducts = pool.filter((p) => doesProductMatchCategory(p, cat.name, categories));
      const isSelected = selectedCategory.toLowerCase() === cat.name.toLowerCase();

      const subItems = (cat.subcategories || [])
        .filter((s) => typeof s === 'string' || !s.hidden)
        .map((s) => {
          const subName = typeof s === 'string' ? s : s.name;
          const subCount = catProducts.filter((p) => p.subcategory === subName).length;
          return { name: subName, count: subCount };
        })
        .filter(
          (s) =>
            s.count > 0 ||
            (isSelected && selectedSubcategory.toLowerCase() === s.name.toLowerCase())
        );

      if (catProducts.length > 0 || isSelected) {
        results.push({
          id: cat.id,
          name: cat.name,
          banglaName: cat.banglaName,
          count: catProducts.length,
          subcategories: subItems,
        });
      }
    });

    // Also include any real product category that wasn't in the categories registry
    const extraCatMap = new Map<string, { name: string; count: number }>();
    pool.forEach((p) => {
      const catName = String(p.category || '').trim();
      if (!catName) return;
      const lower = catName.toLowerCase();
      if (registeredNames.has(lower)) return;
      const existing = extraCatMap.get(lower);
      if (existing) {
        existing.count += 1;
      } else {
        extraCatMap.set(lower, { name: catName, count: 1 });
      }
    });
    extraCatMap.forEach((item, key) => {
      results.push({
        id: `extra_${key}`,
        name: item.name,
        count: item.count,
        subcategories: [],
      });
    });

    return {
      allCount: pool.length,
      items: results,
    };
  }, [
    categories,
    products,
    searchQuery,
    selectedCategory,
    selectedSubcategory,
    filterState,
    effectiveMinPrice,
    effectiveMaxPrice,
  ]);

  // 6. Availability & Offer counts
  const inStockMatchCount = useMemo(() => {
    return baseListingProducts.filter((p) => matchesFilters(p, 'inStock') && isProductInStock(p))
      .length;
  }, [baseListingProducts, filterState, effectiveMinPrice, effectiveMaxPrice]);

  const discountedMatchCount = useMemo(() => {
    return baseListingProducts.filter(
      (p) => matchesFilters(p, 'discounted') && isProductDiscounted(p)
    ).length;
  }, [baseListingProducts, filterState, effectiveMinPrice, effectiveMaxPrice]);

  // 7. Final filtered & sorted products
  const filteredAndSortedProducts = useMemo(() => {
    let list = baseListingProducts.filter((p) => matchesFilters(p));

    if (sortBy === 'price-low') {
      list.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
    } else if (sortBy === 'price-high') {
      list.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
    } else if (sortBy === 'name-asc') {
      list.sort((a, b) =>
        (a.banglaName || a.name || '').localeCompare(b.banglaName || b.name || '', 'bn')
      );
    } else if (sortBy === 'newest') {
      list.sort((a, b) => {
        const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        if (tB !== tA) return tB - tA;
        return String(b.id || '').localeCompare(String(a.id || ''));
      });
    } else if (sortBy === 'rating') {
      list.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    } else {
      let pageContext = 'shop';
      if (selectedCategory && selectedCategory !== 'All') {
        pageContext = `category:${selectedCategory}`;
      }
      list = sortProductsByPagePriority(list, pageContext);
    }

    return list;
  }, [
    baseListingProducts,
    filterState,
    effectiveMinPrice,
    effectiveMaxPrice,
    sortBy,
    selectedCategory,
  ]);

  // Toggle handlers
  const handleToggleSize = (sizeLabel: string) => {
    const exists = filterState.selectedSizes.some(
      (s) => s.toLowerCase() === sizeLabel.toLowerCase()
    );
    const nextSizes = exists
      ? filterState.selectedSizes.filter((s) => s.toLowerCase() !== sizeLabel.toLowerCase())
      : [...filterState.selectedSizes, sizeLabel];
    onChangeFilterState({ ...filterState, selectedSizes: nextSizes });
  };

  const handleToggleColor = (colorName: string) => {
    const exists = filterState.selectedColors.some(
      (c) => c.toLowerCase() === colorName.toLowerCase()
    );
    const nextColors = exists
      ? filterState.selectedColors.filter((c) => c.toLowerCase() !== colorName.toLowerCase())
      : [...filterState.selectedColors, colorName];
    onChangeFilterState({ ...filterState, selectedColors: nextColors });
  };

  const handleMinPriceChange = (val: number) => {
    const clamped = Math.max(priceBounds.min, Math.min(Math.round(val), effectiveMaxPrice));
    onChangeFilterState({
      ...filterState,
      minPrice: clamped <= priceBounds.min ? null : clamped,
      maxPrice: filterState.maxPrice,
    });
  };

  const handleMaxPriceChange = (val: number) => {
    const clamped = Math.min(priceBounds.max, Math.max(Math.round(val), effectiveMinPrice));
    onChangeFilterState({
      ...filterState,
      minPrice: filterState.minPrice,
      maxPrice: clamped >= priceBounds.max ? null : clamped,
    });
  };

  const commitMinPriceDraft = (raw: string) => {
    const cleaned = normalizeNumericDigits(raw).replace(/[^\d.]/g, '');
    if (!cleaned) {
      onChangeFilterState({ ...filterState, minPrice: null });
      setMinPriceDraft(String(priceBounds.min));
      return;
    }
    const num = Number(cleaned);
    if (!Number.isFinite(num)) {
      setMinPriceDraft(String(effectiveMinPrice));
      return;
    }
    const clamped = Math.max(priceBounds.min, Math.min(Math.round(num), effectiveMaxPrice));
    handleMinPriceChange(clamped);
    setMinPriceDraft(String(clamped));
  };

  const commitMaxPriceDraft = (raw: string) => {
    const cleaned = normalizeNumericDigits(raw).replace(/[^\d.]/g, '');
    if (!cleaned) {
      onChangeFilterState({ ...filterState, maxPrice: null });
      setMaxPriceDraft(String(priceBounds.max));
      return;
    }
    const num = Number(cleaned);
    if (!Number.isFinite(num)) {
      setMaxPriceDraft(String(effectiveMaxPrice));
      return;
    }
    const clamped = Math.min(priceBounds.max, Math.max(Math.round(num), effectiveMinPrice));
    handleMaxPriceChange(clamped);
    setMaxPriceDraft(String(clamped));
  };

  // Active Filter Chips
  const activeFilterChips = useMemo(() => {
    const chips: Array<{
      id: string;
      label: string;
      swatchHex?: string | null;
      onRemove: () => void;
    }> = [];

    if (selectedCategory !== 'All') {
      const catObj = categories.find(
        (c) => c.name.toLowerCase() === selectedCategory.toLowerCase()
      );
      const catLabel = isBn
        ? catObj?.banglaName || selectedCategory
        : catObj?.name || selectedCategory;
      chips.push({
        id: `cat_${selectedCategory}`,
        label: `${t('ক্যাটাগরি', 'Category')}: ${catLabel}`,
        onRemove: () => onSelectCategory('All', 'All', 'All'),
      });
    }

    if (selectedSubcategory !== 'All') {
      chips.push({
        id: `sub_${selectedSubcategory}`,
        label: `${t('সাব-ক্যাটাগরি', 'Subcategory')}: ${selectedSubcategory}`,
        onRemove: () => onSelectSubcategory('All'),
      });
    }

    if (selectedSubSubcategory !== 'All') {
      chips.push({
        id: `subsub_${selectedSubSubcategory}`,
        label: selectedSubSubcategory,
        onRemove: () => onSelectSubSubcategory('All'),
      });
    }

    if (isPriceFilterActive) {
      chips.push({
        id: 'price_range',
        label: `${t('দাম', 'Price')}: ৳${fmtNum(effectiveMinPrice.toLocaleString('en-BD'))} – ৳${fmtNum(effectiveMaxPrice.toLocaleString('en-BD'))}`,
        onRemove: () =>
          onChangeFilterState({
            ...filterState,
            minPrice: null,
            maxPrice: null,
          }),
      });
    }

    filterState.selectedSizes.forEach((sz) => {
      chips.push({
        id: `size_${sz}`,
        label: `${t('সাইজ', 'Size')}: ${sz}`,
        onRemove: () => handleToggleSize(sz),
      });
    });

    filterState.selectedColors.forEach((col) => {
      chips.push({
        id: `color_${col}`,
        label: `${t('রং', 'Color')}: ${col}`,
        swatchHex: colorHexLookup.get(col.toLowerCase()) ?? null,
        onRemove: () => handleToggleColor(col),
      });
    });

    if (filterState.inStockOnly) {
      chips.push({
        id: 'in_stock',
        label: t('শুধু স্টকে আছে', 'In Stock Only'),
        onRemove: () => onChangeFilterState({ ...filterState, inStockOnly: false }),
      });
    }

    if (filterState.collection) {
      const colLabel = getHomeCollectionLabel(filterState.collection, homeSliderSections);
      chips.push({
        id: `collection_${filterState.collection}`,
        label: `${t('কালেকশন', 'Collection')}: ${colLabel}`,
        onRemove: () => onChangeFilterState({ ...filterState, collection: null }),
      });
    }

    if (filterState.discountedOnly) {
      chips.push({
        id: 'discounted',
        label: t('শুধু ছাড়ের পণ্য', 'Discounted Only'),
        onRemove: () => onChangeFilterState({ ...filterState, discountedOnly: false }),
      });
    }

    return chips;
  }, [
    categories,
    selectedCategory,
    selectedSubcategory,
    selectedSubSubcategory,
    isPriceFilterActive,
    effectiveMinPrice,
    effectiveMaxPrice,
    filterState,
    colorHexLookup,
    homeSliderSections,
    language,
    isBn,
  ]);

  const activeFiltersCount = activeFilterChips.length;

  // Slider percentage calculations
  const priceSpan = Math.max(1, priceBounds.max - priceBounds.min);
  const minPercent =
    priceBounds.max > priceBounds.min
      ? Math.max(0, Math.min(100, ((effectiveMinPrice - priceBounds.min) / priceSpan) * 100))
      : 0;
  const maxPercent =
    priceBounds.max > priceBounds.min
      ? Math.max(0, Math.min(100, ((effectiveMaxPrice - priceBounds.min) / priceSpan) * 100))
      : 100;

  const minThumbZIndex = minPercent > 88 || activePriceThumb === 'min' ? 5 : 3;
  const maxThumbZIndex = activePriceThumb === 'max' && minPercent <= 88 ? 5 : 4;

  // Shared Filter Panel Sections (Desktop Sticky Sidebar + Mobile Bottom Sheet)
  // Clean single-language headings only — zero subtitles
  const renderFilterSections = (idPrefix: string) => (
    <div className="space-y-5 font-bangla">
      {/* 1. দাম / Price — Dual Range Price Slider + Exact Min/Max Input Boxes */}
      {baseListingProducts.length > 0 && priceBounds.max > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[#1B1B1B]">{t('দাম', 'Price')}</h3>
            <span className="text-xs font-bold text-[#0E6B5C] tabular-nums whitespace-nowrap">
              ৳{fmtNum(effectiveMinPrice.toLocaleString('en-BD'))} – ৳
              {fmtNum(effectiveMaxPrice.toLocaleString('en-BD'))}
            </span>
          </div>

          {priceBounds.max > priceBounds.min && (
            <div className="relative h-8 flex items-center select-none touch-none">
              {/* Background Track */}
              <div className="w-full h-1.5 rounded-full bg-[#EDE7DD] relative overflow-hidden">
                <div
                  className="absolute top-0 bottom-0 bg-[#0E6B5C] rounded-full"
                  style={{
                    left: `${minPercent}%`,
                    width: `${Math.max(0, maxPercent - minPercent)}%`,
                  }}
                />
              </div>

              {/* Low Handle */}
              <input
                type="range"
                aria-label={t('সর্বনিম্ন দাম', 'Minimum Price')}
                min={priceBounds.min}
                max={priceBounds.max}
                step={1}
                value={effectiveMinPrice}
                onPointerDown={() => setActivePriceThumb('min')}
                onChange={(e) => handleMinPriceChange(Number(e.target.value))}
                className="kenax-dual-range absolute inset-0 w-full h-full appearance-none bg-transparent pointer-events-none cursor-pointer"
                style={{ zIndex: minThumbZIndex }}
              />

              {/* High Handle */}
              <input
                type="range"
                aria-label={t('সর্বোচ্চ দাম', 'Maximum Price')}
                min={priceBounds.min}
                max={priceBounds.max}
                step={1}
                value={effectiveMaxPrice}
                onPointerDown={() => setActivePriceThumb('max')}
                onChange={(e) => handleMaxPriceChange(Number(e.target.value))}
                className="kenax-dual-range absolute inset-0 w-full h-full appearance-none bg-transparent pointer-events-none cursor-pointer"
                style={{ zIndex: maxThumbZIndex }}
              />
            </div>
          )}

          {/* Exact Min / Max Boxes */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor={`${idPrefix}-min-price`}
                className="block text-[11px] font-semibold text-[#5C5A57] mb-1"
              >
                {t('সর্বনিম্ন', 'Min')}
              </label>
              <div className="relative">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#5C5A57] pointer-events-none">
                  ৳
                </span>
                <input
                  id={`${idPrefix}-min-price`}
                  type="text"
                  inputMode="numeric"
                  value={minPriceDraft}
                  onFocus={() => setEditingField('min')}
                  onChange={(e) => {
                    const nextRaw = e.target.value;
                    setMinPriceDraft(nextRaw);
                    const normalized = normalizeNumericDigits(nextRaw).replace(/[^\d]/g, '');
                    if (!normalized) {
                      onChangeFilterState({ ...filterState, minPrice: null });
                      return;
                    }
                    const parsed = Number(normalized);
                    if (
                      Number.isFinite(parsed) &&
                      parsed >= priceBounds.min &&
                      parsed <= effectiveMaxPrice
                    ) {
                      handleMinPriceChange(parsed);
                    }
                  }}
                  onBlur={() => {
                    setEditingField(null);
                    commitMinPriceDraft(minPriceDraft);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-full h-9 pl-6 pr-2.5 rounded-lg border border-[#DDD6CA] bg-white text-xs font-bold text-[#1B1B1B] tabular-nums focus:outline-none focus:border-[#0E6B5C]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor={`${idPrefix}-max-price`}
                className="block text-[11px] font-semibold text-[#5C5A57] mb-1"
              >
                {t('সর্বোচ্চ', 'Max')}
              </label>
              <div className="relative">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#5C5A57] pointer-events-none">
                  ৳
                </span>
                <input
                  id={`${idPrefix}-max-price`}
                  type="text"
                  inputMode="numeric"
                  value={maxPriceDraft}
                  onFocus={() => setEditingField('max')}
                  onChange={(e) => {
                    const nextRaw = e.target.value;
                    setMaxPriceDraft(nextRaw);
                    const normalized = normalizeNumericDigits(nextRaw).replace(/[^\d]/g, '');
                    if (!normalized) {
                      onChangeFilterState({ ...filterState, maxPrice: null });
                      return;
                    }
                    const parsed = Number(normalized);
                    if (
                      Number.isFinite(parsed) &&
                      parsed >= effectiveMinPrice &&
                      parsed <= priceBounds.max
                    ) {
                      handleMaxPriceChange(parsed);
                    }
                  }}
                  onBlur={() => {
                    setEditingField(null);
                    commitMaxPriceDraft(maxPriceDraft);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-full h-9 pl-6 pr-2.5 rounded-lg border border-[#DDD6CA] bg-white text-xs font-bold text-[#1B1B1B] tabular-nums focus:outline-none focus:border-[#0E6B5C]"
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 2. সাইজ / Size — Only sizes present in the listing, with product counts */}
      {availableSizes.length > 0 && (
        <section className="pt-4 border-t border-[#EDE7DD] space-y-2.5">
          <h3 className="text-sm font-extrabold text-[#1B1B1B]">{t('সাইজ', 'Size')}</h3>
          <div className="flex flex-wrap gap-2">
            {availableSizes.map((sz) => {
              const isSelected = filterState.selectedSizes.some(
                (s) => s.toLowerCase() === sz.label.toLowerCase()
              );
              return (
                <button
                  key={sz.label}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleToggleSize(sz.label)}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs transition-colors cursor-pointer border ${
                    isSelected
                      ? 'bg-[#0E6B5C] border-[#0E6B5C] text-white font-extrabold'
                      : 'bg-white border-[#DDD6CA] text-[#1B1B1B] hover:border-[#0E6B5C] font-semibold'
                  }`}
                >
                  <span>{sz.label}</span>
                  <span
                    className={`text-[11px] font-bold tabular-nums ${
                      isSelected ? 'text-white/85' : 'text-[#5C5A57]'
                    }`}
                  >
                    ({fmtNum(sz.count)})
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. রং / Color — Real Colour Swatches (true stored colour) or Named Chip if unstored */}
      {availableColors.length > 0 && (
        <section className="pt-4 border-t border-[#EDE7DD] space-y-2.5">
          <h3 className="text-sm font-extrabold text-[#1B1B1B]">{t('রং', 'Color')}</h3>
          <div className="flex flex-wrap gap-2">
            {availableColors.map((col) => {
              const isSelected = filterState.selectedColors.some(
                (c) => c.toLowerCase() === col.name.toLowerCase()
              );
              const lightSwatch = col.hex ? isLightCssColor(col.hex) : false;
              return (
                <button
                  key={col.name}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleToggleColor(col.name)}
                  className={`min-h-[36px] inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs transition-colors cursor-pointer border ${
                    isSelected
                      ? 'bg-[#ECF5F3] border-[#0E6B5C] text-[#0E6B5C] font-extrabold ring-1 ring-[#0E6B5C]'
                      : 'bg-white border-[#DDD6CA] text-[#1B1B1B] hover:border-[#0E6B5C] font-semibold'
                  }`}
                >
                  {col.hex ? (
                    <span
                      className="w-4 h-4 rounded-full border border-[#1B1B1B]/25 shrink-0 flex items-center justify-center shadow-2xs"
                      style={{ backgroundColor: col.hex }}
                      aria-hidden="true"
                    >
                      {isSelected && (
                        <Check
                          className={`w-2.5 h-2.5 ${
                            lightSwatch ? 'text-[#1B1B1B]' : 'text-white'
                          }`}
                          strokeWidth={3}
                        />
                      )}
                    </span>
                  ) : null}
                  <span className="truncate max-w-[130px]">{col.name}</span>
                  <span className="text-[11px] text-[#5C5A57] font-bold tabular-nums">
                    ({fmtNum(col.count)})
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. ক্যাটাগরি / Category — Real categories & subcategories with product counts */}
      {sidebarCategories.items.length > 0 && (
        <section className="pt-4 border-t border-[#EDE7DD] space-y-2.5">
          <h3 className="text-sm font-extrabold text-[#1B1B1B]">{t('ক্যাটাগরি', 'Category')}</h3>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => onSelectCategory('All', 'All', 'All')}
              className={`w-full min-h-[38px] flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                selectedCategory === 'All'
                  ? 'bg-[#ECF5F3] text-[#0E6B5C] font-extrabold'
                  : 'text-[#1B1B1B] hover:bg-[#FAF6F0] font-semibold'
              }`}
            >
              <span>{t('সব পণ্য', 'All Products')}</span>
              <span className="text-[11px] font-bold text-[#5C5A57] tabular-nums">
                ({fmtNum(sidebarCategories.allCount)})
              </span>
            </button>

            {sidebarCategories.items.map((cat) => {
              const isSelected = selectedCategory.toLowerCase() === cat.name.toLowerCase();
              const catDisplayName = isBn ? cat.banglaName || cat.name : cat.name || cat.banglaName;
              return (
                <div key={cat.id} className="space-y-1">
                  <button
                    type="button"
                    onClick={() =>
                      onSelectCategory(isSelected ? 'All' : cat.name, 'All', 'All')
                    }
                    className={`w-full min-h-[38px] flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#ECF5F3] text-[#0E6B5C] font-extrabold'
                        : 'text-[#1B1B1B] hover:bg-[#FAF6F0] font-semibold'
                    }`}
                  >
                    <span className="truncate pr-2">{catDisplayName}</span>
                    <span className="text-[11px] font-bold text-[#5C5A57] tabular-nums shrink-0">
                      ({fmtNum(cat.count)})
                    </span>
                  </button>

                  {cat.subcategories.length > 0 && (isSelected || selectedCategory === 'All') && (
                    <div className="pl-3 space-y-0.5 border-l border-[#EDE7DD] ml-3">
                      {cat.subcategories.map((sub) => {
                        const isSubSelected =
                          isSelected && selectedSubcategory === sub.name;
                        return (
                          <button
                            key={sub.name}
                            type="button"
                            onClick={() =>
                              onSelectCategory(
                                cat.name,
                                isSubSelected ? 'All' : sub.name,
                                'All'
                              )
                            }
                            className={`w-full min-h-[34px] flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer ${
                              isSubSelected
                                ? 'bg-[#0E6B5C] text-white font-bold'
                                : 'text-[#5C5A57] hover:text-[#0E6B5C] hover:bg-[#FAF6F0] font-medium'
                            }`}
                          >
                            <span className="truncate pr-1.5">{sub.name}</span>
                            <span
                              className={`text-[10px] tabular-nums shrink-0 ${
                                isSubSelected ? 'text-white/90' : 'text-[#9A968F]'
                              }`}
                            >
                              ({fmtNum(sub.count)})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. পাওয়া যাচ্ছে কিনা / Availability — Availability & Offer Toggles */}
      {(inStockMatchCount > 0 ||
        filterState.inStockOnly ||
        discountedMatchCount > 0 ||
        filterState.discountedOnly) && (
        <section className="pt-4 border-t border-[#EDE7DD] space-y-2.5">
          <h3 className="text-sm font-extrabold text-[#1B1B1B]">
            {t('পাওয়া যাচ্ছে কিনা', 'Availability')}
          </h3>
          <div className="space-y-2">
            {(inStockMatchCount > 0 || filterState.inStockOnly) && (
              <FilterToggleRow
                label={t('শুধু স্টকে আছে', 'In Stock Only')}
                count={inStockMatchCount}
                checked={filterState.inStockOnly}
                isBn={isBn}
                onChange={(next) =>
                  onChangeFilterState({ ...filterState, inStockOnly: next })
                }
              />
            )}

            {(discountedMatchCount > 0 || filterState.discountedOnly) && (
              <FilterToggleRow
                label={t('শুধু ছাড়ের পণ্য', 'Discounted Only')}
                count={discountedMatchCount}
                checked={filterState.discountedOnly}
                isBn={isBn}
                onChange={(next) =>
                  onChangeFilterState({ ...filterState, discountedOnly: next })
                }
              />
            )}
          </div>
        </section>
      )}
    </div>
  );

  // Compute responsive grid classes matching desktop (List, 2, 3, 4, 6) and mobile (List, 2)
  const productGridClass = useMemo(() => {
    if (viewDensity === 'list') {
      return 'grid grid-cols-1 gap-3.5 sm:gap-4';
    }
    if (viewDensity === 'grid-2') {
      return 'grid grid-cols-2 gap-3.5 sm:gap-5';
    }
    if (viewDensity === 'grid-3') {
      return 'grid grid-cols-2 md:grid-cols-3 gap-3.5 sm:gap-5';
    }
    if (viewDensity === 'grid-6') {
      return 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3';
    }
    // default grid-4 (2 cols on mobile, 3 on tablet, 4 on desktop)
    return 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4';
  }, [viewDensity]);

  const mobileActiveMode: 'list' | 'grid-2' = viewDensity === 'list' ? 'list' : 'grid-2';

  const currentCategoryObj = useMemo(
    () =>
      selectedCategory !== 'All'
        ? categories.find((c) => c.name.toLowerCase() === selectedCategory.toLowerCase())
        : undefined,
    [categories, selectedCategory]
  );

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 md:py-8 space-y-4 sm:space-y-5 font-bangla overflow-x-clip">
      {/* Custom Dual Range Slider Thumb CSS */}
      <style>{`
        .kenax-dual-range::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          pointer-events: auto;
          width: 20px;
          height: 20px;
          border-radius: 9999px;
          background: #0E6B5C;
          border: 2.5px solid #FFFFFF;
          box-shadow: 0 2px 6px rgba(14, 107, 92, 0.35);
          cursor: pointer;
          transition: transform 0.12s ease;
        }
        .kenax-dual-range::-webkit-slider-thumb:active {
          transform: scale(1.12);
        }
        .kenax-dual-range::-moz-range-thumb {
          pointer-events: auto;
          width: 20px;
          height: 20px;
          border-radius: 9999px;
          background: #0E6B5C;
          border: 2.5px solid #FFFFFF;
          box-shadow: 0 2px 6px rgba(14, 107, 92, 0.35);
          cursor: pointer;
          transition: transform 0.12s ease;
        }
        .kenax-dual-range::-moz-range-thumb:active {
          transform: scale(1.12);
        }
      `}</style>

      {/* Breadcrumb Navigation */}
      <nav
        aria-label="Breadcrumb"
        data-testid="shop-breadcrumb"
        className="flex items-center flex-wrap gap-1.5 text-xs text-[#5C5A57] py-0.5"
      >
        <button
          type="button"
          onClick={onNavigateHome}
          className="hover:text-[#0E6B5C] font-semibold cursor-pointer transition-colors"
        >
          {t('হোম', 'Home')}
        </button>
        <span className="text-[#9A968F]" aria-hidden="true">/</span>
        <button
          type="button"
          onClick={() => onSelectCategory('All', 'All', 'All')}
          className={`font-semibold cursor-pointer transition-colors ${
            selectedCategory === 'All' ? 'text-[#0E6B5C] font-bold' : 'hover:text-[#0E6B5C]'
          }`}
        >
          {t('সব পণ্য', 'All Products')}
        </button>
        {selectedCategory !== 'All' && (
          <>
            <span className="text-[#9A968F]" aria-hidden="true">/</span>
            <button
              type="button"
              onClick={() => onSelectCategory(selectedCategory, 'All', 'All')}
              className={`font-semibold cursor-pointer transition-colors ${
                selectedSubcategory === 'All'
                  ? 'text-[#0E6B5C] font-bold'
                  : 'hover:text-[#0E6B5C]'
              }`}
            >
              {isBn
                ? currentCategoryObj?.banglaName || selectedCategory
                : currentCategoryObj?.name || selectedCategory}
            </button>
          </>
        )}
        {selectedSubcategory !== 'All' && (
          <>
            <span className="text-[#9A968F]" aria-hidden="true">/</span>
            <button
              type="button"
              onClick={() => onSelectCategory(selectedCategory, selectedSubcategory, 'All')}
              className={`font-semibold cursor-pointer transition-colors ${
                selectedSubSubcategory === 'All'
                  ? 'text-[#0E6B5C] font-bold'
                  : 'hover:text-[#0E6B5C]'
              }`}
            >
              {selectedSubcategory}
            </button>
          </>
        )}
        {selectedSubSubcategory !== 'All' && (
          <>
            <span className="text-[#9A968F]" aria-hidden="true">/</span>
            <span className="text-[#0E6B5C] font-bold">{selectedSubSubcategory}</span>
          </>
        )}
      </nav>

      {/* Page Title + Live Result Count */}
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <h1 className="sf-serif text-xl sm:text-3xl font-bold text-[#1B1B1B] tracking-tight">
            {searchQuery.trim()
              ? `“${searchQuery.trim()}”`
              : selectedSubSubcategory !== 'All'
                ? selectedSubSubcategory
                : selectedSubcategory !== 'All'
                  ? selectedSubcategory
                  : selectedCategory !== 'All'
                    ? isBn
                      ? currentCategoryObj?.banglaName || selectedCategory
                      : currentCategoryObj?.name || selectedCategory
                    : filterState.collection
                      ? getHomeCollectionLabel(filterState.collection, homeSliderSections)
                      : t('সব পণ্য', 'All Products')}
          </h1>
          <span className="text-xs sm:text-sm font-semibold text-[#5C5A57] tabular-nums">
            · {fmtNum(filteredAndSortedProducts.length)} {t('টি পণ্য', 'Products')}
          </span>
        </div>
      </div>

      {/* PART E & PART F — Exact Three-Zone Toolbar Row (LEFT: ফিল্টার | CENTRE: View Toggle | RIGHT: সাজান) */}
      <div
        data-testid="shop-toolbar"
        className="pt-1 pb-3 border-b border-[#EDE7DD] grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-4"
      >
        {/* LEFT CORNER: ফিল্টার / Filters Control */}
        <div className="justify-self-start flex items-center min-w-0 max-w-full">
          {/* Mobile ফিল্টার Button (opens bottom sheet) */}
          <button
            type="button"
            onClick={() => setIsMobileFilterOpen(true)}
            className="lg:hidden min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-white/80 hover:bg-[#ECF5F3] border border-[#DDD6CA] text-[#1B1B1B] text-[11px] sm:text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#0E6B5C] shrink-0" />
            <span>{t('ফিল্টার', 'Filters')}</span>
            {activeFiltersCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#0E6B5C] text-white text-[10px] leading-none font-extrabold tabular-nums">
                {fmtNum(activeFiltersCount)}
              </span>
            )}
          </button>

          {/* Desktop ফিল্টার Button (toggles left sidebar) */}
          <button
            type="button"
            onClick={() => setIsDesktopSidebarOpen((prev) => !prev)}
            aria-expanded={isDesktopSidebarOpen}
            className={`hidden lg:inline-flex min-h-[38px] items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isDesktopSidebarOpen
                ? 'bg-[#ECF5F3] border-[#0E6B5C] text-[#0E6B5C]'
                : 'bg-white/80 border-[#DDD6CA] text-[#1B1B1B] hover:border-[#0E6B5C]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#0E6B5C] shrink-0" />
            <span>{t('ফিল্টার', 'Filters')}</span>
            {activeFiltersCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#0E6B5C] text-white text-[10px] leading-none font-extrabold tabular-nums">
                {fmtNum(activeFiltersCount)}
              </span>
            )}
          </button>
        </div>

        {/* CENTRE: FIMON-Style Dot View Toggle */}
        <div className="justify-self-center flex items-center shrink-0">
          {/* Mobile View Options (ONLY List view and 2 products per row) */}
          <div
            role="group"
            aria-label={t('পণ্য দেখার ধরন', 'View Mode')}
            className="flex lg:hidden items-center gap-0.5 bg-white/80 p-0.5 rounded-xl border border-[#DDD6CA]"
          >
            {(
              [
                { id: 'list', title: t('লিস্ট ভিউ', 'List View') },
                { id: 'grid-2', title: t('২টি করে পণ্য', '2 per Row') },
              ] as const
            ).map((opt) => {
              const isSelected = mobileActiveMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.title}
                  aria-label={opt.title}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectViewDensity(opt.id)}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#0E6B5C] text-white shadow-2xs'
                      : 'text-[#5C5A57] hover:text-[#1B1B1B]'
                  }`}
                >
                  <ViewToggleIcon mode={opt.id} />
                </button>
              );
            })}
          </div>

          {/* Desktop View Options (List view + 2, 3, 4 and 6 products per row) */}
          <div
            role="group"
            aria-label={t('পণ্য দেখার ধরন', 'View Mode')}
            className="hidden lg:flex items-center gap-1 bg-white/80 p-1 rounded-xl border border-[#DDD6CA]"
          >
            {(
              [
                { id: 'list', title: t('লিস্ট ভিউ', 'List View') },
                { id: 'grid-2', title: t('২টি করে পণ্য', '2 per Row') },
                { id: 'grid-3', title: t('৩টি করে পণ্য', '3 per Row') },
                { id: 'grid-4', title: t('৪টি করে পণ্য', '4 per Row') },
                { id: 'grid-6', title: t('৬টি করে পণ্য', '6 per Row') },
              ] as const
            ).map((opt) => {
              const isSelected = viewDensity === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.title}
                  aria-label={opt.title}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectViewDensity(opt.id)}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#0E6B5C] text-white shadow-2xs'
                      : 'text-[#5C5A57] hover:text-[#1B1B1B]'
                  }`}
                >
                  <ViewToggleIcon mode={opt.id} />
                </button>
              );
            })}
          </div>
        </div>

        {/* RIGHT CORNER: সাজান (Sort) Control */}
        <div className="justify-self-end flex items-center justify-end gap-1.5 min-w-0 max-w-full">
          <label
            htmlFor="shop-sort-select"
            className="text-xs font-bold text-[#5C5A57] shrink-0 hidden md:inline whitespace-nowrap"
          >
            {t('সাজান:', 'Sort:')}
          </label>
          <div className="relative min-w-0 max-w-[116px] sm:max-w-[195px]">
            <select
              id="shop-sort-select"
              value={sortBy}
              onChange={(e) => onChangeSortBy(e.target.value as ShopSortOption)}
              aria-label={t('পণ্য সাজান', 'Sort Products')}
              className="w-full min-h-[36px] lg:min-h-[38px] appearance-none pl-2.5 pr-6 sm:pl-3.5 sm:pr-8 py-1.5 sm:py-2 bg-white/80 border border-[#DDD6CA] rounded-xl text-[11px] sm:text-xs font-bold text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C] cursor-pointer truncate"
            >
              <option value="featured">{t('সাজানো', 'Featured')}</option>
              <option value="price-low">{t('দাম: কম থেকে বেশি', 'Price: Low to High')}</option>
              <option value="price-high">{t('দাম: বেশি থেকে কম', 'Price: High to Low')}</option>
              <option value="name-asc">{t('নাম (A–Z)', 'Name (A–Z)')}</option>
              <option value="newest">{t('নতুন আগে', 'Newest First')}</option>
              <option value="rating">{t('সেরা রেটিং', 'Top Rated')}</option>
            </select>
            <ChevronDown
              className="w-3.5 h-3.5 text-[#5C5A57] pointer-events-none absolute right-2 sm:right-2.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      {/* Active Filter Chips Row + "সব মুছুন" / "Clear All" */}
      {activeFilterChips.length > 0 && (
        <div
          data-testid="shop-active-filter-chips"
          className="flex items-center flex-wrap gap-2 py-0.5"
        >
          {activeFilterChips.map((chip) => (
            <span
              key={chip.id}
              className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-[#ECF5F3] border border-[#0E6B5C]/30 text-[#0E6B5C] text-xs font-bold"
            >
              {chip.swatchHex ? (
                <span
                  className="w-3 h-3 rounded-full border border-[#1B1B1B]/25 shrink-0"
                  style={{ backgroundColor: chip.swatchHex }}
                  aria-hidden="true"
                />
              ) : null}
              <span>{chip.label}</span>
              <button
                type="button"
                onClick={chip.onRemove}
                aria-label={isBn ? `${chip.label} মুছুন` : `Remove ${chip.label}`}
                className="w-5 h-5 rounded-md hover:bg-[#0E6B5C] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}

          <button
            type="button"
            onClick={onClearAllFilters}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-xs font-extrabold transition-colors cursor-pointer ml-auto"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{t('সব মুছুন', 'Clear All')}</span>
          </button>
        </div>
      )}

      {/* Main Content Layout: Desktop Sticky Sidebar on Left + Product Grid on Right */}
      <div className="flex flex-col lg:flex-row items-start gap-6">
        {/* PART D — Desktop Sticky Filter Sidebar */}
        {isDesktopSidebarOpen && (
          <aside
            aria-label={t('পণ্য ফিল্টার', 'Product Filters')}
            data-testid="shop-filter-sidebar"
            className="hidden lg:block w-60 xl:w-64 shrink-0 sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pr-5 pb-4 border-r border-[#EDE7DD] scrollbar-thin"
          >
            <div className="flex items-center justify-between pb-3.5 mb-4 border-b border-[#EDE7DD]">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#0E6B5C]" />
                <h2 className="text-base font-extrabold text-[#1B1B1B]">
                  {t('ফিল্টার', 'Filters')}
                </h2>
              </div>
              {activeFilterChips.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAllFilters}
                  className="text-xs font-bold text-[#DC2626] hover:underline cursor-pointer"
                >
                  {t('সব মুছুন', 'Clear All')}
                </button>
              )}
            </div>

            {renderFilterSections('desktop')}
          </aside>
        )}

        {/* Product Grid Area */}
        <div className="flex-1 w-full min-w-0">
          {filteredAndSortedProducts.length === 0 ? (
            <div className="py-12 px-4 text-center max-w-md mx-auto space-y-4">
              <p className="sf-serif text-lg font-bold text-[#1B1B1B]">
                {searchQuery.trim()
                  ? isBn
                    ? `“${searchQuery.trim()}” এর জন্য কোনো পণ্য পাওয়া যায়নি`
                    : `No products found for “${searchQuery.trim()}”`
                  : t('কোনো পণ্য পাওয়া যায়নি', 'No products found')}
              </p>
              <p className="text-xs sm:text-sm text-[#5C5A57]">
                {t(
                  'ফিল্টার পরিবর্তন করে বা সব ফিল্টার মুছে আবার চেষ্টা করুন।',
                  'Try adjusting your filters or clear all filters to see more products.'
                )}
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onClearAllFilters}
                  className="px-5 py-2.5 bg-[#0E6B5C] hover:bg-[#0B564A] text-white rounded-xl text-xs font-bold cursor-pointer transition-colors"
                >
                  {t('সব মুছুন', 'Clear All')}
                </button>
              </div>
            </div>
          ) : (
            <div className={productGridClass}>
              {filteredAndSortedProducts.map((product, index) => (
                <ProductCard
                  key={`${product.id}_${index}`}
                  product={product}
                  onAddToCart={onAddToCart}
                  onBuyNow={onBuyNow}
                  onQuickView={onQuickView}
                  onToggleWishlist={onToggleWishlist}
                  isWishlisted={wishlist.some((w) => w.id === product.id)}
                  currentRole={currentRole}
                  isLoggedIn={Boolean(currentCustomer)}
                  onOpenCustomerAuth={onOpenCustomerAuth}
                  viewMode={viewDensity === 'list' ? 'list' : 'grid'}
                  reviewStats={reviewStatsByProductId?.[product.id] || null}
                  lowStockThreshold={lowStockThreshold}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Complete the Look — 3 Curated Items Strip */}
      {publishedProducts.length >= 3 && (
        <section className="pt-8 border-t border-[#EDE7DD]">
          <h2 className="sf-serif text-xl sm:text-2xl font-bold text-[#1B1B1B] tracking-tight mb-5">
            {t('সাথে মানানসই', 'Complete the Look')}
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-6">
            {(() => {
              const shownIds = new Set(filteredAndSortedProducts.slice(0, 6).map((p) => p.id));
              const alternate = publishedProducts.filter((p) => !shownIds.has(p.id));
              const picks = (alternate.length >= 3 ? alternate : publishedProducts).slice(0, 3);
              return picks.map((product) => (
                <ProductCard
                  key={`look_${product.id}`}
                  product={product}
                  onAddToCart={onAddToCart}
                  onBuyNow={onBuyNow}
                  onQuickView={onQuickView}
                  onToggleWishlist={onToggleWishlist}
                  isWishlisted={wishlist.some((w) => w.id === product.id)}
                  currentRole={currentRole}
                  isLoggedIn={Boolean(currentCustomer)}
                  onOpenCustomerAuth={onOpenCustomerAuth}
                  reviewStats={reviewStatsByProductId?.[product.id] || null}
                  lowStockThreshold={lowStockThreshold}
                />
              ));
            })()}
          </div>
        </section>
      )}

      {/* PART D — Mobile Filter Slide-Up Bottom Sheet */}
      {isMobileFilterOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('ফিল্টার', 'Filters')}
          onClick={() => setIsMobileFilterOpen(false)}
          className="fixed inset-0 z-[100000] lg:hidden bg-[#1B1B1B]/50 backdrop-blur-[2px] flex flex-col justify-end animate-in fade-in duration-200 font-bangla"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-h-[88vh] bg-white rounded-t-3xl shadow-[0_-10px_35px_-5px_rgba(0,0,0,0.2)] flex flex-col overflow-hidden border-t border-[#EDE7DD] animate-in slide-in-from-bottom duration-200 pb-[env(safe-area-inset-bottom,0px)]"
          >
            {/* Sheet Header */}
            <div className="pt-2.5 pb-3.5 px-4 bg-white border-b border-[#EDE7DD] shrink-0">
              <div className="w-11 h-1.5 bg-[#D8D2C7] rounded-full mx-auto mb-3" />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#0E6B5C]" />
                  <h2 className="text-lg font-extrabold text-[#1B1B1B]">
                    {t('ফিল্টার', 'Filters')}
                  </h2>
                  {activeFiltersCount > 0 && (
                    <span className="text-xs font-bold text-[#0E6B5C] tabular-nums">
                      ({fmtNum(activeFiltersCount)})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {activeFilterChips.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearAllFilters}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#FEF2F2] text-[#DC2626] text-xs font-extrabold cursor-pointer"
                    >
                      {t('সব মুছুন', 'Clear All')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsMobileFilterOpen(false)}
                    className="w-10 h-10 rounded-full bg-[#FAF6F0] border border-[#EDE7DD] text-[#5C5A57] flex items-center justify-center cursor-pointer"
                    aria-label={t('বন্ধ করুন', 'Close')}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Scrollable Filter Groups */}
            <div className="flex-1 overflow-y-auto px-4 py-4 overscroll-contain">
              {renderFilterSections('mobile')}
            </div>

            {/* Pinned Apply Button */}
            <div className="p-4 bg-[#FAF6F0] border-t border-[#EDE7DD] shrink-0">
              <button
                type="button"
                onClick={() => setIsMobileFilterOpen(false)}
                className="w-full min-h-[48px] py-3.5 px-5 rounded-xl bg-[#0E6B5C] active:bg-[#0B564A] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
              >
                <span className="tabular-nums">
                  {isBn
                    ? `${toBanglaDigits(filteredAndSortedProducts.length)} টি পণ্য দেখুন`
                    : `Show ${filteredAndSortedProducts.length} Products`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
