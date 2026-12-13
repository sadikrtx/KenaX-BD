import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Search,
  PlusCircle,
  Columns3,
  X,
  Check,
  RotateCcw,
  Lock,
  GripVertical,
  ChevronUp,
  ChevronDown,
  Calendar,
  ArrowUpDown,
} from 'lucide-react';
import {
  ORDER_COLUMNS_MAP,
  ESSENTIAL_ORDER_COLUMNS,
  type OrderColumnId,
  type OrderFiltersState,
  type OrderDateRangePreset,
} from './orderHelpers';

interface FilterOption {
  value: string;
  label: string;
}

interface FilterConfig {
  key: keyof OrderFiltersState;
  label: string;
  options: FilterOption[];
}

const FILTER_CONFIGS: FilterConfig[] = [
  {
    key: 'payment',
    label: 'Payment',
    options: [
      { value: 'cod', label: 'Cash on Delivery (COD)' },
      { value: 'bkash', label: 'bKash' },
      { value: 'nagad', label: 'Nagad' },
      { value: 'rocket', label: 'Rocket' },
    ],
  },
  {
    key: 'channel',
    label: 'Channel',
    options: [
      { value: 'website_store', label: 'Website Store' },
      { value: 'landing_page', label: 'Landing Page' },
      { value: 'chatbot', label: 'AI Chatbot' },
      { value: 'manual', label: 'Manual Entry' },
    ],
  },
  {
    key: 'address',
    label: 'Address',
    options: [
      { value: 'dhaka', label: 'Inside Dhaka' },
      { value: 'outside_dhaka', label: 'Outside Dhaka' },
      { value: 'incomplete', label: 'Incomplete Address' },
    ],
  },
  {
    key: 'onlinePayment',
    label: 'Online payment',
    options: [
      { value: 'paid', label: 'Paid / Verified' },
      { value: 'pending_verification', label: 'Pending Verification' },
      { value: 'unpaid', label: 'Unpaid / COD Due' },
      { value: 'online_only', label: 'Mobile Banking Only' },
    ],
  },
  {
    key: 'adNetwork',
    label: 'Ad network',
    options: [
      { value: 'meta', label: 'Meta Ads (FB / IG)' },
      { value: 'tiktok', label: 'TikTok Ads' },
      { value: 'google', label: 'Google Ads' },
      { value: 'organic', label: 'Organic / Direct' },
    ],
  },
  {
    key: 'siteUpdate',
    label: 'Site update',
    options: [
      { value: 'synced', label: 'Has Courier / Tracking' },
      { value: 'edited', label: 'Recently Edited' },
      { value: 'incomplete', label: 'Incomplete Checkout' },
    ],
  },
  {
    key: 'duplicates',
    label: 'Duplicates',
    options: [
      { value: 'any_duplicate', label: 'Any Duplicate (Phone/IP)' },
      { value: 'duplicate_phone', label: 'Duplicate Phone Number' },
      { value: 'duplicate_ip', label: 'Duplicate IP Address' },
    ],
  },
  {
    key: 'orderCheck',
    label: 'Order check',
    options: [
      { value: 'safe', label: 'Safe Buyer' },
      { value: 'moderate', label: 'Moderate Risk' },
      { value: 'high_risk', label: 'High Return Risk' },
      { value: 'no_data', label: 'Unchecked / No Data' },
      { value: 'ip_blocked', label: 'Blocked IP Only' },
    ],
  },
];

interface OrderFilterToolbarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  filters: OrderFiltersState;
  onFilterChange: (key: keyof OrderFiltersState, value: string) => void;
  dateRange: OrderDateRangePreset;
  dateFrom: string;
  dateTo: string;
  onDateRangeChange: (preset: OrderDateRangePreset, from?: string, to?: string) => void;
  sortBy: 'createdAt' | 'totalAmount' | 'id';
  sortDir: 'asc' | 'desc';
  onSortSelect: (sortBy: 'createdAt' | 'totalAmount' | 'id', sortDir: 'asc' | 'desc') => void;
  onClearAllFilters: () => void;
  columnOrder: OrderColumnId[];
  hiddenColumns: OrderColumnId[];
  onToggleColumn: (colId: OrderColumnId) => void;
  onReorderColumns: (fromIndex: number, toIndex: number) => void;
  onResetColumns: () => void;
  myOrdersOnly?: boolean;
  onToggleMyOrdersOnly?: () => void;
  myOrdersCount?: number;
  isBn?: boolean;
}

const DATE_RANGE_OPTIONS: Array<{ value: OrderDateRangePreset; labelBn: string; labelEn: string }> = [
  { value: 'all', labelBn: 'সব তারিখ', labelEn: 'All Dates' },
  { value: 'today', labelBn: 'আজ', labelEn: 'Today' },
  { value: 'yesterday', labelBn: 'গতকাল', labelEn: 'Yesterday' },
  { value: 'last_7_days', labelBn: 'গত ৭ দিন', labelEn: 'Last 7 days' },
  { value: 'last_30_days', labelBn: 'গত ৩০ দিন', labelEn: 'Last 30 days' },
  { value: 'custom', labelBn: 'কাস্টম রেঞ্জ', labelEn: 'Custom range' },
];

interface PopoverCoords {
  top: number;
  left: number;
  maxHeight: number;
}

export const OrderFilterToolbar: React.FC<OrderFilterToolbarProps> = ({
  searchQuery,
  onSearchChange,
  filters,
  onFilterChange,
  dateRange,
  dateFrom,
  dateTo,
  onDateRangeChange,
  sortBy,
  sortDir,
  onSortSelect,
  onClearAllFilters,
  columnOrder,
  hiddenColumns,
  onToggleColumn,
  onReorderColumns,
  onResetColumns,
  myOrdersOnly = false,
  onToggleMyOrdersOnly,
  myOrdersCount,
  isBn = false,
}) => {
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [popoverCoords, setPopoverCoords] = useState<PopoverCoords>({
    top: 0,
    left: 0,
    maxHeight: 380,
  });

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const computePopoverPosition = useCallback((key: string, width = 224) => {
    const btn = triggerRefs.current[key];
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const alignRight = key === 'columns';
    let left = alignRight ? rect.right - width : rect.left;
    left = Math.max(12, Math.min(left, vw - width - 12));

    const spaceBelow = vh - rect.bottom - 16;
    const spaceAbove = rect.top - 16;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
    const cap = key === 'columns' ? 420 : 340;
    const maxHeight = Math.max(180, Math.min(cap, openUpward ? spaceAbove : spaceBelow));
    const top = openUpward
      ? Math.max(12, rect.top - Math.min(cap, maxHeight) - 6)
      : rect.bottom + 6;

    setPopoverCoords({ top, left, maxHeight });
  }, []);

  const toggleDropdown = (key: string) => {
    if (openDropdown === key) {
      setOpenDropdown(null);
      return;
    }
    const width = key === 'columns' ? 288 : key === 'date' ? 256 : 224;
    computePopoverPosition(key, width);
    setOpenDropdown(key);
  };

  useEffect(() => {
    if (!openDropdown) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (popoverRef.current && popoverRef.current.contains(target)) return;
      const activeTrigger = triggerRefs.current[openDropdown];
      if (activeTrigger && activeTrigger.contains(target)) return;
      setOpenDropdown(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenDropdown(null);
    };

    const handleScrollOrResize = (e: Event) => {
      if (popoverRef.current && e.target instanceof Node && popoverRef.current.contains(e.target)) {
        return;
      }
      setOpenDropdown(null);
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [openDropdown]);

  const activeFilterCount =
    Object.values(filters).filter((v) => v !== 'all').length +
    (searchQuery.trim() ? 1 : 0) +
    (dateRange !== 'all' ? 1 : 0) +
    (myOrdersOnly ? 1 : 0);

  const activeDateOption = DATE_RANGE_OPTIONS.find((opt) => opt.value === dateRange);
  const dateButtonLabel =
    dateRange === 'all'
      ? isBn
        ? 'তারিখ'
        : 'Date'
      : dateRange === 'custom' && (dateFrom || dateTo)
      ? `${dateFrom || '...'} → ${dateTo || '...'}`
      : isBn
      ? activeDateOption?.labelBn || 'তারিখ'
      : activeDateOption?.labelEn || 'Date';

  const activeFilterConfig =
    openDropdown && openDropdown !== 'columns' && openDropdown !== 'date'
      ? FILTER_CONFIGS.find((c) => c.key === openDropdown) || null
      : null;

  return (
    <div
      data-testid="order-filter-toolbar"
      className="px-3 sm:px-5 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 space-y-2.5 md:space-y-2"
    >
      {/* Row 1: Search Input (Full width on phones; flexible wrapping on desktop) + Sort & Columns */}
      <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-2">
        {/* Search Input — own full-width row on mobile */}
        <div className="relative w-full md:flex-1 md:min-w-[170px] md:max-w-sm min-w-0">
          <Search className="w-4 h-4 md:w-3.5 md:h-3.5 text-slate-400 absolute left-3 md:left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={
              isBn
                ? 'অর্ডার #, মোবাইল, নাম'
                : 'Order #, phone, name'
            }
            title={
              isBn
                ? 'অর্ডার আইডি, মোবাইল, কাস্টমার, পণ্য, ট্র্যাকিং, ঠিকানা বা মূল্য দিয়ে খুঁজুন'
                : 'Search by Order ID, mobile, customer, product, tracking ID, address or amount'
            }
            className="w-full h-10 md:h-8 pl-9 md:pl-8 pr-8 md:pr-6 rounded-xl md:rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 md:bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 dark:focus:ring-slate-700 transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2.5 md:right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4 md:w-3.5 md:h-3.5" />
            </button>
          )}
        </div>

        {/* Date, Sort & Columns Row (cleanly stacked/wrapped on phone, wrapping on tight desktop) */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 md:ml-auto shrink-0">
          {/* Date Filter Pill */}
          <button
            ref={(el) => {
              triggerRefs.current['date'] = el;
            }}
            type="button"
            onClick={() => toggleDropdown('date')}
            aria-expanded={openDropdown === 'date'}
            className={`h-9 md:h-8 px-2.5 rounded-xl md:rounded-lg border text-xs md:text-[11.5px] font-medium whitespace-nowrap flex items-center justify-center sm:justify-start gap-1.5 transition-all cursor-pointer shrink-0 ${
              dateRange !== 'all'
                ? 'border-[#EA580C]/60 bg-orange-50/70 dark:bg-orange-950/40 text-[#C2410C] dark:text-orange-300 font-semibold'
                : openDropdown === 'date'
                ? 'border-slate-400 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white'
                : 'border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-400'
            }`}
          >
            <Calendar className={`w-3.5 h-3.5 shrink-0 ${dateRange !== 'all' ? 'text-[#EA580C]' : 'text-slate-500'}`} />
            <span className="truncate">{dateButtonLabel}</span>
          </button>

          {/* Columns Button */}
          <button
            ref={(el) => {
              triggerRefs.current['columns'] = el;
            }}
            type="button"
            onClick={() => toggleDropdown('columns')}
            aria-expanded={openDropdown === 'columns'}
            className={`h-9 md:h-8 px-2.5 rounded-xl md:rounded-lg border text-xs md:text-[11.5px] font-medium flex items-center justify-center sm:justify-start gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap sm:order-last ${
              openDropdown === 'columns'
                ? 'border-slate-400 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>{isBn ? 'কলাম' : 'Columns'}</span>
          </button>

          {/* Sort Selector */}
          <div className="relative flex items-center col-span-2 sm:col-span-1 min-w-0">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <select
              value={`${sortBy}:${sortDir}`}
              onChange={(e) => {
                const [f, d] = e.target.value.split(':') as [
                  'createdAt' | 'totalAmount' | 'id',
                  'asc' | 'desc',
                ];
                onSortSelect(f, d);
              }}
              aria-label={isBn ? 'অর্ডার সাজান' : 'Sort orders'}
              className="w-full sm:w-auto h-9 md:h-8 pl-7 pr-2.5 rounded-xl md:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs md:text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer focus:outline-none focus:border-slate-400"
            >
              <option value="createdAt:desc">{isBn ? 'তারিখ (নতুন আগে)' : 'Date: Newest'}</option>
              <option value="createdAt:asc">{isBn ? 'তারিখ (পুরনো আগে)' : 'Date: Oldest'}</option>
              <option value="totalAmount:desc">{isBn ? 'মোট মূল্য (বেশি → কম)' : 'Total: High → Low'}</option>
              <option value="totalAmount:asc">{isBn ? 'মোট মূল্য (কম → বেশি)' : 'Total: Low → High'}</option>
              <option value="id:desc">{isBn ? 'অর্ডার আইডি (Z → A)' : 'Order ID: Desc'}</option>
              <option value="id:asc">{isBn ? 'অর্ডার আইডি (A → Z)' : 'Order ID: Asc'}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Row 2: "আমার অর্ডার" Filter + 8 Compact Multi-Select Dashed Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {onToggleMyOrdersOnly && (
          <button
            type="button"
            data-testid="filter-my-orders-btn"
            onClick={onToggleMyOrdersOnly}
            aria-pressed={myOrdersOnly}
            className={`h-8 px-3 rounded-lg border text-[11.5px] font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
              myOrdersOnly
                ? 'bg-[#0F766E] border-[#0F766E] text-white shadow-xs'
                : 'bg-[#FFF9EC] dark:bg-slate-800 border-[#0F766E]/40 text-[#0F766E] dark:text-teal-300 hover:bg-amber-50 dark:hover:bg-slate-700'
            }`}
          >
            <span>আমার অর্ডার</span>
            {typeof myOrdersCount === 'number' && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                  myOrdersOnly
                    ? 'bg-white/20 text-white'
                    : 'bg-[#0F766E]/10 text-[#0F766E] dark:text-teal-200'
                }`}
              >
                {myOrdersCount}
              </span>
            )}
          </button>
        )}
        {FILTER_CONFIGS.map((cfg) => {
          const currentVal = filters[cfg.key];
          const selectedValues = currentVal === 'all' ? [] : currentVal.split(',').filter(Boolean);
          const isActive = selectedValues.length > 0;
          const isOpen = openDropdown === cfg.key;

          return (
            <button
              key={cfg.key}
              ref={(el) => {
                triggerRefs.current[cfg.key] = el;
              }}
              type="button"
              onClick={() => toggleDropdown(cfg.key)}
              aria-expanded={isOpen}
              className={`h-8 px-2.5 rounded-lg border text-[11.5px] font-medium whitespace-nowrap flex items-center gap-1 transition-all cursor-pointer shrink-0 ${
                isActive
                  ? 'border-[#EA580C]/60 bg-orange-50/70 dark:bg-orange-950/40 text-[#C2410C] dark:text-orange-300 font-semibold'
                  : isOpen
                  ? 'border-slate-400 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white'
                  : 'border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-400'
              }`}
            >
              <PlusCircle className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[#EA580C]' : 'text-slate-500'}`} />
              <span>{cfg.label}</span>
              {isActive && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-[#EA580C] text-white text-[10px] font-bold leading-tight tabular-nums">
                  {selectedValues.length}
                </span>
              )}
            </button>
          );
        })}

        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={onClearAllFilters}
            className="h-8 px-2.5 rounded-lg text-[11.5px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-1 cursor-pointer transition-colors shrink-0 whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" />
            <span>Clear ({activeFilterCount})</span>
          </button>
        )}
      </div>

      {/* Fixed-Position Date Filter Popover */}
      {openDropdown === 'date' && (
        <div
          ref={popoverRef}
          style={{
            top: popoverCoords.top,
            left: popoverCoords.left,
            maxHeight: popoverCoords.maxHeight,
          }}
          className="fixed z-[95] w-64 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xl py-2 overflow-y-auto"
        >
          <div className="px-3 pb-1.5 mb-1 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {isBn ? 'তারিখ অনুযায়ী ফিল্টার' : 'Filter by Order Date'}
            </span>
            {dateRange !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  onDateRangeChange('all', '', '');
                  setOpenDropdown(null);
                }}
                className="text-[11px] text-[#EA580C] hover:underline flex items-center gap-1 cursor-pointer font-medium"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>

          {DATE_RANGE_OPTIONS.map((opt) => {
            const isSelected = dateRange === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  if (opt.value === 'custom') {
                    onDateRangeChange('custom', dateFrom, dateTo);
                  } else {
                    onDateRangeChange(opt.value, '', '');
                    setOpenDropdown(null);
                  }
                }}
                className={`w-full px-3 py-1.5 flex items-center justify-between text-xs cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-orange-50/70 dark:bg-orange-950/30 text-[#C2410C] dark:text-orange-300 font-semibold'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span>{isBn ? opt.labelBn : opt.labelEn}</span>
                {isSelected && <Check className="w-3.5 h-3.5 text-[#EA580C]" />}
              </button>
            );
          })}

          {dateRange === 'custom' && (
            <div className="mt-2 px-3 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div>
                <label className="block text-[10.5px] font-medium text-slate-500 mb-0.5">
                  {isBn ? 'শুরু (From)' : 'From'}
                </label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => onDateRangeChange('custom', e.target.value, dateTo)}
                  className="w-full h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-medium text-slate-500 mb-0.5">
                  {isBn ? 'শেষ (To)' : 'To'}
                </label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => onDateRangeChange('custom', dateFrom, e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-white"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Fixed-Position Popover for Active Filter (Square Multi-Select Checkboxes) */}
      {activeFilterConfig && (
        <div
          ref={popoverRef}
          style={{
            top: popoverCoords.top,
            left: popoverCoords.left,
            maxHeight: popoverCoords.maxHeight,
          }}
          className="fixed z-[95] w-56 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xl py-2 overflow-y-auto"
        >
          <div className="px-3 pb-1.5 mb-1 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Filter by {activeFilterConfig.label}
            </span>
            {filters[activeFilterConfig.key] !== 'all' && (
              <button
                type="button"
                onClick={() => onFilterChange(activeFilterConfig.key, 'all')}
                className="text-[11px] text-[#EA580C] hover:underline flex items-center gap-1 cursor-pointer font-medium"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>

          {activeFilterConfig.options.map((opt) => {
            const currentVal = filters[activeFilterConfig.key];
            const selectedValues = currentVal === 'all' ? [] : currentVal.split(',').filter(Boolean);
            const isChecked = selectedValues.includes(opt.value);

            return (
              <label
                key={opt.value}
                className="px-3 py-1.5 flex items-center gap-2.5 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <span
                  className={`w-4 h-4 rounded-[4px] flex items-center justify-center border transition-colors shrink-0 ${
                    isChecked
                      ? 'bg-[#EA580C] border-[#EA580C] text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => onFilterChange(activeFilterConfig.key, opt.value)}
                  className="sr-only"
                />
                <span
                  className={`${
                    isChecked
                      ? 'text-slate-900 dark:text-white font-semibold'
                      : 'text-slate-700 dark:text-slate-200 font-medium'
                  }`}
                >
                  {opt.label}
                </span>
              </label>
            );
          })}
        </div>
      )}

      {/* Fixed-Position Popover for Columns Customizer (Drag-to-Reorder + Show/Hide + Touch Up/Down) */}
      {openDropdown === 'columns' && (
        <div
          ref={popoverRef}
          style={{
            top: popoverCoords.top,
            left: popoverCoords.left,
            maxHeight: popoverCoords.maxHeight,
          }}
          className="fixed z-[95] w-72 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xl py-2 flex flex-col overflow-hidden"
        >
          <div className="px-3 pb-2 mb-1 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <span className="text-[11.5px] font-semibold text-slate-700 dark:text-slate-200">
              Columns
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onResetColumns}
                className="text-[11px] text-[#EA580C] hover:underline flex items-center gap-1 cursor-pointer font-medium"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset to default</span>
              </button>
              <button
                type="button"
                onClick={() => setOpenDropdown(null)}
                aria-label="Close columns menu"
                title="Close"
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div
            style={{ maxHeight: Math.max(180, popoverCoords.maxHeight - 48) }}
            className="min-h-0 overflow-y-scroll visible-y-scrollbar overscroll-contain flex-1 py-0.5 pr-1"
          >
            {columnOrder.map((colId, index) => {
              const col = ORDER_COLUMNS_MAP[colId];
              if (!col) return null;
              const isEssential = Boolean(col.essential) || ESSENTIAL_ORDER_COLUMNS.includes(col.id);
              const isVisible = isEssential || !hiddenColumns.includes(col.id);
              const isDragging = draggedIndex === index;
              const isDragTarget = dragOverIndex === index && draggedIndex !== null && draggedIndex !== index;

              return (
                <div
                  key={col.id}
                  draggable
                  onDragStart={(e) => {
                    setDraggedIndex(index);
                    e.dataTransfer.effectAllowed = 'move';
                    try {
                      e.dataTransfer.setData('text/plain', String(index));
                    } catch {}
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverIndex !== index) setDragOverIndex(index);
                  }}
                  onDragLeave={() => {
                    if (dragOverIndex === index) setDragOverIndex(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const fromIdx =
                      draggedIndex !== null
                        ? draggedIndex
                        : Number(e.dataTransfer.getData('text/plain'));
                    if (!Number.isNaN(fromIdx) && fromIdx !== index) {
                      onReorderColumns(fromIdx, index);
                    }
                    setDraggedIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDraggedIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={`px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs select-none transition-colors ${
                    isDragging ? 'opacity-40 bg-slate-100 dark:bg-slate-800' : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  } ${
                    isDragTarget
                      ? 'border-t-2 border-[#EA580C]'
                      : 'border-t-2 border-transparent'
                  }`}
                >
                  {/* Drag Handle + Label */}
                  <div
                    onClick={() => {
                      if (!isEssential) onToggleColumn(col.id);
                    }}
                    className={`flex items-center gap-1.5 min-w-0 flex-1 ${
                      isEssential ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                    }`}
                  >
                    <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0 cursor-grab active:cursor-grabbing" />
                    <span
                      className={`truncate font-medium ${
                        isVisible
                          ? 'text-slate-700 dark:text-slate-200'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {col.label}
                    </span>
                  </div>

                  {/* Mobile / Touch Up & Down Reorder Buttons */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        onReorderColumns(index, index - 1);
                      }}
                      aria-label={`Move ${col.label} up`}
                      className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === columnOrder.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onReorderColumns(index, index + 1);
                      }}
                      aria-label={`Move ${col.label} down`}
                      className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Show / Hide Toggle or Locked Required Indicator */}
                  {isEssential ? (
                    <span
                      title={`${col.label} is required`}
                      className="w-8 h-4.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center shrink-0"
                    >
                      <Lock className="w-2.5 h-2.5 text-slate-400" />
                    </span>
                  ) : (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isVisible}
                      aria-label={`Toggle ${col.label} column`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleColumn(col.id);
                      }}
                      className={`relative w-8 h-4.5 rounded-full transition-colors cursor-pointer shrink-0 ${
                        isVisible
                          ? 'bg-[#EA580C]'
                          : 'bg-slate-200 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`block w-3.5 h-3.5 rounded-full bg-white shadow-xs transition-transform ${
                          isVisible ? 'translate-x-4' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
