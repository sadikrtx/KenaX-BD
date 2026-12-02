import React, { useMemo, useState, useEffect } from 'react';
import {
  Heart,
  Search,
  User,
  Package,
  RefreshCw,
  AlertCircle,
  X,
  Eye,
  Calendar,
  Download,
  BarChart3,
  PieChart as PieChartIcon,
  TrendingUp,
  ArrowRightLeft,
  Bell,
} from 'lucide-react';
import { Category, CustomerRecord, Order, Product, UserRole } from '../../types';
import { normalizeCustomerPhone } from './customers/customerIdentityEngine';
import {
  extractGoogleDriveFileId,
  getOptimizedImageUrl,
} from '../../utils/imageOptimizer';
import {
  getSynchronouslyResolvedMedia,
  resolveOriginalImageMedia,
} from '../../lib/firebase';
import { useLanguage } from '../../context/LanguageContext';

type StockFilterValue = 'all' | 'in_stock' | 'out_of_stock';
type DateRangePreset = 'all' | 'today' | '7d' | '30d' | 'custom';

interface WishlistEntryRow {
  rowKey: string;
  customer: CustomerRecord;
  product: Product;
  liveProduct: Product;
  category: string;
  price: number;
  stock: number;
  inStock: boolean;
  referenceDateIso?: string;
}

const DHAKA_TZ = 'Asia/Dhaka';
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function formatNumber(n: number, isBn: boolean): string {
  const safe = Math.round(Number.isFinite(n) ? n : 0).toLocaleString('en-BD');
  return isBn ? toBnDigits(safe) : safe;
}

function formatTaka(n: number, isBn: boolean): string {
  return `৳${formatNumber(n, isBn)}`;
}

function getDhakaDateKey(isoOrDate: string | Date | undefined): string {
  if (!isoOrDate) return '';
  const dt = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(dt.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value || '1970';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    return dt.toISOString().slice(0, 10);
  }
}

function formatFullDateTime(isoString: string | undefined, isBn: boolean): string {
  if (!isoString) return '—';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '—';
  try {
    const datePart = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(dt);
    const timePart = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt);
    return `${datePart}, ${timePart}`;
  } catch {
    const fallback = dt.toLocaleString(isBn ? 'bn-BD' : 'en-GB');
    return isBn ? toBnDigits(fallback) : fallback;
  }
}

function formatShortDateLabel(dateKey: string, isBn: boolean): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
    }).format(dt);
  } catch {
    return isBn ? toBnDigits(`${d}/${m}`) : `${d}/${m}`;
  }
}

function maskPhoneLast3(raw: string | undefined, isBn: boolean): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 4) return isBn ? toBnDigits(cleaned) : cleaned;
  const last3 = digits.slice(-3);
  const prefix = digits.length >= 10 ? digits.slice(0, 3) : '';
  const masked = prefix ? `${prefix}••• •••${last3}` : `••••••${last3}`;
  return isBn ? toBnDigits(masked) : masked;
}

function maskEmailForList(raw: string | undefined): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned || !cleaned.includes('@')) return '';
  const [local, domain] = cleaned.split('@');
  if (!local || !domain) return '';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}•••@${domain}`;
}

function escapeCsvCell(val: string | number | undefined): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/* ============================================================================
 * Resilient Product Thumbnail (real product image + Deep Teal / Ivory fallback)
 * ========================================================================== */
const WishlistProductThumb: React.FC<{
  product: Product;
  sizeClassName?: string;
}> = ({ product, sizeClassName = 'w-10 h-10 rounded-lg' }) => {
  const rawCandidates = useMemo(() => {
    const list: string[] = [];
    const pushIfValid = (u?: string) => {
      if (!u || typeof u !== 'string') return;
      const trimmed = u.trim();
      if (!trimmed) return;
      if (!list.includes(trimmed)) list.push(trimmed);
    };
    (product.images || []).forEach((img) => pushIfValid(img));
    (product.colors || []).forEach((c) => pushIfValid(c.imageUrl));
    return list;
  }, [product.images, product.colors]);

  const [resolvedUrls, setResolvedUrls] = useState<string[]>([]);
  const [candidateIdx, setCandidateIdx] = useState(0);

  useEffect(() => {
    let active = true;
    setCandidateIdx(0);

    const resolveAll = async () => {
      const urls: string[] = [];
      const addUrl = (u: string) => {
        if (!u || u.startsWith('media://')) return;
        if (!urls.includes(u)) urls.push(u);
      };

      for (const raw of rawCandidates) {
        let finalRaw = raw;
        if (raw.startsWith('media://')) {
          const syncVal = getSynchronouslyResolvedMedia(raw);
          if (syncVal && !syncVal.startsWith('media://')) {
            finalRaw = syncVal;
          } else {
            try {
              const asyncVal = await resolveOriginalImageMedia(raw, product.id);
              if (asyncVal && !asyncVal.startsWith('media://')) {
                finalRaw = asyncVal;
              } else {
                continue;
              }
            } catch {
              continue;
            }
          }
        }

        if (finalRaw.startsWith('data:') || finalRaw.startsWith('blob:')) {
          addUrl(finalRaw);
        } else {
          const opt = getOptimizedImageUrl(finalRaw, 180);
          addUrl(opt);
          const fileId = extractGoogleDriveFileId(finalRaw);
          if (fileId) {
            addUrl(`https://drive.google.com/thumbnail?id=${fileId}&sz=w400`);
            addUrl(`https://drive.google.com/uc?export=view&id=${fileId}`);
          } else if (finalRaw !== opt) {
            addUrl(finalRaw);
          }
        }
      }

      if (active) setResolvedUrls(urls);
    };

    resolveAll();
    return () => {
      active = false;
    };
  }, [rawCandidates, product.id]);

  const activeSrc = resolvedUrls[candidateIdx];

  if (!activeSrc) {
    return (
      <div
        className={`${sizeClassName} bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-center shrink-0`}
        aria-label={product.name}
      >
        <Package className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={product.name}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setCandidateIdx((i) => i + 1)}
      className={`${sizeClassName} object-cover bg-white dark:bg-slate-800 shrink-0 border border-[#EAE0C8] dark:border-slate-700`}
    />
  );
};

/* ============================================================================
 * C1: Saved Items Stock Readiness Donut Chart
 * ========================================================================== */
interface StockDonutProps {
  inStockCount: number;
  outOfStockCount: number;
  activeStockFilter: StockFilterValue;
  onSelectStock: (status: 'in_stock' | 'out_of_stock') => void;
  emptyChartText: string;
  isBn: boolean;
}

const StockReadinessDonutCard: React.FC<StockDonutProps> = ({
  inStockCount,
  outOfStockCount,
  activeStockFilter,
  onSelectStock,
  emptyChartText,
  isBn,
}) => {
  const [hoveredId, setHoveredId] = useState<'in_stock' | 'out_of_stock' | null>(null);
  const total = inStockCount + outOfStockCount;

  const size = 158;
  const strokeWidth = 22;
  const radius = (size - strokeWidth * 2) / 2 + 4;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  const rawItems: Array<{
    id: 'in_stock' | 'out_of_stock';
    label: string;
    value: number;
    color: string;
  }> = [
    {
      id: 'in_stock',
      label: isBn ? 'স্টকে আছে' : 'In Stock',
      value: inStockCount,
      color: '#0F766E', // Deep Teal
    },
    {
      id: 'out_of_stock',
      label: isBn ? 'স্টক শেষ' : 'Out of Stock',
      value: outOfStockCount,
      color: '#B45309', // Muted amber/terracotta alert
    },
  ];

  let offsetCursor = 0;
  const slices = rawItems.map((item) => {
    const pct = total > 0 ? Math.round((item.value / total) * 1000) / 10 : 0;
    const dashLen = total > 0 ? (item.value / total) * circumference : 0;
    const dashOffset = -offsetCursor;
    offsetCursor += dashLen;
    return {
      ...item,
      pct,
      dashArray: `${Math.max(dashLen - (dashLen > 2 ? 1.5 : 0), 0)} ${circumference}`,
      dashOffset,
    };
  });

  const activeSlice = hoveredId ? slices.find((s) => s.id === hoveredId) : null;
  const centerVal = activeSlice ? activeSlice.value : total;
  const centerText = isBn
    ? `${formatNumber(centerVal, true)}টি পণ্য`
    : `${formatNumber(centerVal, false)} ${centerVal === 1 ? 'Item' : 'Items'}`;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 min-w-0">
          <PieChartIcon className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span className="truncate">
            {isBn ? 'সংরক্ষিত পণ্যের স্টক অবস্থা' : 'Saved Items Stock Readiness'}
          </span>
        </h3>
        {total > 0 && activeStockFilter !== 'all' && (
          <button
            type="button"
            onClick={() => onSelectStock(activeStockFilter)}
            className="text-[11px] font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer shrink-0"
          >
            {isBn ? 'ফিল্টার সরান' : 'Clear'}
          </button>
        )}
      </div>

      {total === 0 ? (
        <div className="py-10 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
          {emptyChartText}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <div className="relative shrink-0" style={{ width: size, height: size }}>
              <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
                <circle
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={strokeWidth}
                  className="text-slate-100 dark:text-slate-800"
                />
                {slices
                  .filter((s) => s.value > 0)
                  .map((s) => {
                    const isHighlighted = hoveredId === s.id || activeStockFilter === s.id;
                    return (
                      <circle
                        key={s.id}
                        cx={center}
                        cy={center}
                        r={radius}
                        fill="none"
                        stroke={s.color}
                        strokeWidth={isHighlighted ? strokeWidth + 4 : strokeWidth}
                        strokeDasharray={s.dashArray}
                        strokeDashoffset={s.dashOffset}
                        strokeLinecap="butt"
                        onMouseEnter={() => setHoveredId(s.id)}
                        onMouseLeave={() => setHoveredId(null)}
                        onClick={() => onSelectStock(s.id)}
                        className="cursor-pointer transition-all duration-150"
                        style={{
                          opacity:
                            (hoveredId && hoveredId !== s.id) ||
                            (activeStockFilter !== 'all' &&
                              activeStockFilter !== s.id &&
                              !hoveredId)
                              ? 0.45
                              : 1,
                        }}
                      />
                    );
                  })}
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
                {activeSlice && (
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 truncate max-w-[92px]">
                    {activeSlice.label}
                  </span>
                )}
                <span className="text-sm font-black text-slate-900 dark:text-white tabular-nums leading-tight">
                  {centerText}
                </span>
                {activeSlice && (
                  <span className="text-[10px] font-bold text-[#0F766E] dark:text-teal-400 tabular-nums mt-0.5">
                    {isBn ? toBnDigits(activeSlice.pct) : activeSlice.pct}%
                  </span>
                )}
              </div>
            </div>

            {/* Both statuses always listed (zeros greyed) */}
            <div className="w-full flex-1 space-y-2 min-w-0">
              {slices.map((s) => {
                const isZero = s.value === 0;
                const isSelected = activeStockFilter === s.id;
                const isHovered = hoveredId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onMouseEnter={() => setHoveredId(s.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => onSelectStock(s.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer border ${
                      isSelected
                        ? 'bg-[#FFF9EC] dark:bg-slate-800 border-[#0F766E]'
                        : isHovered
                        ? 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
                        : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    } ${isZero ? 'opacity-50' : ''}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: isZero ? '#CBD5E1' : s.color }}
                      />
                      <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                        {s.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span className="font-extrabold text-slate-900 dark:text-white">
                        {formatNumber(s.value, isBn)}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 w-10 text-right">
                        {isBn ? toBnDigits(s.pct) : s.pct}%
                      </span>
                    </div>
                  </button>
                );
              })}

              {/* Fix 4: Interactive click-to-filter hint ONLY shown when slices actually render */}
              <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1 pt-1">
                {isBn
                  ? 'স্টক ফিল্টার করতে যেকোনো অংশে ক্লিক করুন'
                  : 'Click any slice or status to filter by stock'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * C2: Most Wishlisted Products Horizontal Bar Chart (Top 5 + ranked stats)
 * ========================================================================== */
interface TopWishlistedProps {
  entries: WishlistEntryRow[];
  emptyChartText: string;
  isBn: boolean;
}

const TopWishlistedProductsCard: React.FC<TopWishlistedProps> = ({
  entries,
  emptyChartText,
  isBn,
}) => {
  const { top5, totalUniqueCount } = useMemo(() => {
    const map = new Map<string, { name: string; count: number; totalValue: number }>();
    entries.forEach((entry) => {
      const key = entry.product.id || entry.product.name;
      const cur = map.get(key) || {
        name: entry.product.name || (isBn ? 'অজানা পণ্য' : 'Product'),
        count: 0,
        totalValue: 0,
      };
      cur.count += 1;
      cur.totalValue += entry.price;
      map.set(key, cur);
    });

    const sorted = Array.from(map.values()).sort(
      (a, b) => b.count - a.count || b.totalValue - a.totalValue
    );

    return {
      top5: sorted.slice(0, 5),
      totalUniqueCount: sorted.length,
    };
  }, [entries, isBn]);

  const maxCount = Math.max(1, ...top5.map((p) => p.count));
  const extraProductsCount = Math.max(0, totalUniqueCount - top5.length);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 min-w-0">
          <BarChart3 className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span className="truncate">
            {isBn ? 'সর্বাধিক উইশলিস্টকৃত পণ্য (শীর্ষ ৫)' : 'Most Wishlisted Products (Top 5)'}
          </span>
        </h3>
      </div>

      {top5.length === 0 ? (
        <div className="py-10 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
          {emptyChartText}
        </div>
      ) : (
        <div className="space-y-3">
          {top5.map((item, idx) => {
            const pctWidth = Math.max(6, Math.round((item.count / maxCount) * 100));
            const barColor = idx === 0 ? '#F2A007' : '#0F766E';
            return (
              <div key={`${item.name}-${idx}`} className="space-y-1 min-w-0">
                <div className="flex items-baseline justify-between gap-2 text-xs min-w-0">
                  <span
                    className="font-bold text-slate-800 dark:text-slate-200 truncate"
                    title={item.name}
                  >
                    {isBn ? `${toBnDigits(idx + 1)}. ` : `${idx + 1}. `}
                    {item.name}
                  </span>
                  <span className="font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0 text-[11px] sm:text-xs">
                    {formatNumber(item.count, isBn)} {isBn ? 'বার সংরক্ষিত' : item.count === 1 ? 'save' : 'saves'}
                    <span className="font-medium text-slate-500 dark:text-slate-400 ml-1.5">
                      · {formatTaka(item.totalValue, isBn)}
                    </span>
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-[#FFF9EC] dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${pctWidth}%`, backgroundColor: barColor }}
                  />
                </div>
              </div>
            );
          })}

          {extraProductsCount > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {isBn
                ? `আরও ${formatNumber(extraProductsCount, true)}টি পণ্য উইশলিস্টে রয়েছে`
                : `+${extraProductsCount} more wishlisted products`}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * C3: Daily Wishlist Trend Chart (items + unique shoppers per day)
 * ========================================================================== */
interface WishlistTrendProps {
  entries: WishlistEntryRow[];
  dateRange: DateRangePreset;
  customFrom: string;
  customTo: string;
  emptyChartText: string;
  isBn: boolean;
}

const WishlistTrendCard: React.FC<WishlistTrendProps> = ({
  entries,
  dateRange,
  customFrom,
  customTo,
  emptyChartText,
  isBn,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const buckets = useMemo(() => {
    const map = new Map<string, { items: number; shoppers: Set<string> }>();
    const todayKey = getDhakaDateKey(new Date());
    const shiftKey = (baseKey: string, delta: number) => {
      const [y, m, d] = baseKey.split('-').map(Number);
      return getDhakaDateKey(new Date(Date.UTC(y, m - 1, d + delta, 12, 0, 0)));
    };

    if (dateRange === 'today') {
      map.set(todayKey, { items: 0, shoppers: new Set() });
    } else if (dateRange === '7d') {
      for (let i = 6; i >= 0; i--) {
        map.set(shiftKey(todayKey, -i), { items: 0, shoppers: new Set() });
      }
    } else if (dateRange === '30d') {
      for (let i = 29; i >= 0; i--) {
        map.set(shiftKey(todayKey, -i), { items: 0, shoppers: new Set() });
      }
    } else if (dateRange === 'custom' && customFrom && customTo && customFrom <= customTo) {
      const [fy, fm, fd] = customFrom.split('-').map(Number);
      const [ty, tm, td] = customTo.split('-').map(Number);
      const span = Math.min(
        31,
        Math.round((Date.UTC(ty, tm - 1, td, 12) - Date.UTC(fy, fm - 1, fd, 12)) / 86400000)
      );
      for (let i = 0; i <= span; i++) {
        map.set(shiftKey(customFrom, i), { items: 0, shoppers: new Set() });
      }
    }

    entries.forEach((e) => {
      const key = getDhakaDateKey(e.referenceDateIso);
      if (!key) return;
      const cur = map.get(key) || { items: 0, shoppers: new Set<string>() };
      cur.items += 1;
      cur.shoppers.add(e.customer.id);
      map.set(key, cur);
    });

    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-30)
      .map(([dateKey, d]) => ({
        dateKey,
        label: formatShortDateLabel(dateKey, isBn),
        items: d.items,
        shoppers: d.shoppers.size,
      }));
  }, [entries, dateRange, customFrom, customTo, isBn]);

  const hasDatedPoints = entries.some((e) => Boolean(getDhakaDateKey(e.referenceDateIso)));
  const maxVal = Math.max(1, ...buckets.map((b) => Math.max(b.items, b.shoppers)));

  const W = 520;
  const H = 170;
  const padLeft = 32;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 26;
  const innerW = W - padLeft - padRight;
  const innerH = H - padTop - padBottom;
  const stepInterval = buckets.length > 14 ? 5 : buckets.length > 8 ? 2 : 1;
  const activePoint = hoveredIdx !== null ? buckets[hoveredIdx] : null;

  const shoppersLine =
    buckets.length > 1
      ? buckets
          .map((b, idx) => {
            const x = padLeft + ((idx + 0.5) / buckets.length) * innerW;
            const y = padTop + innerH - (b.shoppers / maxVal) * innerH;
            return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 min-w-0">
          <TrendingUp className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span className="truncate">
            {isBn ? 'দৈনিক উইশলিস্ট ধারা' : 'Daily Wishlist Trend'}
          </span>
        </h3>

        {hasDatedPoints && (
          <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E]" />
              {isBn ? 'সংরক্ষিত পণ্য' : 'Saved items'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-slate-600 dark:bg-slate-300" />
              {isBn ? 'ক্রেতা' : 'Shoppers'}
            </span>
          </div>
        )}
      </div>

      {!hasDatedPoints || entries.length === 0 ? (
        <div className="py-10 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
          {emptyChartText}
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="min-h-[20px] flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
            {activePoint ? (
              <>
                <span className="font-extrabold text-slate-900 dark:text-white">
                  {activePoint.label}
                </span>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-[#0F766E] dark:text-teal-400">
                    {isBn ? 'পণ্য:' : 'Items:'} {formatNumber(activePoint.items, isBn)}
                  </span>
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    {isBn ? 'ক্রেতা:' : 'Shoppers:'} {formatNumber(activePoint.shoppers, isBn)}
                  </span>
                </div>
              </>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">
                {isBn ? 'অ্যাকাউন্ট আপডেট/নিবন্ধনের তারিখ অনুযায়ী' : 'Grouped by account activity date'}
              </span>
            )}
          </div>

          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40 overflow-visible">
            {[0, 0.5, 1].map((frac, idx) => {
              const y = padTop + innerH * (1 - frac);
              const tick = Math.round(maxVal * frac);
              return (
                <g key={idx}>
                  <line
                    x1={padLeft}
                    x2={W - padRight}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeDasharray="3 3"
                    className="text-slate-200 dark:text-slate-800"
                  />
                  <text
                    x={padLeft - 6}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 text-[9px] font-semibold"
                  >
                    {formatNumber(tick, isBn)}
                  </text>
                </g>
              );
            })}

            {buckets.map((b, idx) => {
              const slotW = innerW / Math.max(1, buckets.length);
              const barW = Math.min(26, Math.max(6, slotW * 0.56));
              const barX = padLeft + idx * slotW + (slotW - barW) / 2;
              const barH = b.items > 0 ? Math.max(4, (b.items / maxVal) * innerH) : 0;
              const barY = padTop + innerH - barH;
              const isHovered = hoveredIdx === idx;
              const showLabel =
                idx === 0 || idx === buckets.length - 1 || idx % stepInterval === 0;

              return (
                <g
                  key={b.dateKey}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => setHoveredIdx(idx)}
                  className="cursor-pointer"
                >
                  <rect
                    x={padLeft + idx * slotW}
                    y={padTop}
                    width={slotW}
                    height={innerH}
                    fill="transparent"
                  />
                  {barH > 0 && (
                    <rect
                      x={barX}
                      y={barY}
                      width={barW}
                      height={barH}
                      rx={4}
                      fill="#0F766E"
                      opacity={hoveredIdx !== null && !isHovered ? 0.5 : 0.92}
                    />
                  )}
                  {showLabel && (
                    <text
                      x={padLeft + (idx + 0.5) * slotW}
                      y={H - 6}
                      textAnchor="middle"
                      className="fill-slate-500 dark:fill-slate-400 text-[9.5px] font-medium"
                    >
                      {b.label}
                    </text>
                  )}
                </g>
              );
            })}

            {shoppersLine && (
              <path
                d={shoppersLine}
                fill="none"
                stroke="#475569"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="pointer-events-none"
              />
            )}
          </svg>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * C4: Wishlist-to-Order Conversion Summary (Computed from real orders)
 * ========================================================================== */
const WishlistConversionCard: React.FC<{
  shoppersCount: number;
  itemsCount: number;
  convertedCount: number | null;
  conversionRatePct: number | null;
  isBn: boolean;
}> = ({ shoppersCount, itemsCount, convertedCount, conversionRatePct, isBn }) => {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 min-w-0">
          <ArrowRightLeft className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span className="truncate">
            {isBn ? 'উইশলিস্ট থেকে অর্ডার রূপান্তর' : 'Wishlist-to-Order Conversion'}
          </span>
        </h3>
      </div>

      <div className="grid grid-cols-2 gap-3 tabular-nums">
        <div className="p-3 rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block">
            {isBn ? 'উইশলিস্ট ক্রেতা' : 'Wishlisted Shoppers'}
          </span>
          <span className="text-lg font-black text-slate-900 dark:text-white mt-1 block">
            {formatNumber(shoppersCount, isBn)}
          </span>
        </div>

        <div className="p-3 rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block">
            {isBn ? 'সংরক্ষিত পণ্য' : 'Wishlisted Items'}
          </span>
          <span className="text-lg font-black text-slate-900 dark:text-white mt-1 block">
            {formatNumber(itemsCount, isBn)}
          </span>
        </div>

        <div className="p-3 rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block">
            {isBn ? 'পরবর্তীতে অর্ডারকৃত' : 'Later Ordered'}
          </span>
          <span className="text-lg font-black text-[#0F766E] dark:text-teal-400 mt-1 block">
            {convertedCount !== null ? formatNumber(convertedCount, isBn) : '—'}
          </span>
        </div>

        <div className="p-3 rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block">
            {isBn ? 'রূপান্তরের হার' : 'Conversion Rate'}
          </span>
          <span className="text-lg font-black text-[#0F766E] dark:text-teal-400 mt-1 block">
            {conversionRatePct !== null
              ? `${isBn ? toBnDigits(conversionRatePct) : conversionRatePct}%`
              : '—'}
          </span>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * Main Component: AdminWishlistActivities
 * ========================================================================== */
interface AdminWishlistActivitiesProps {
  customers: CustomerRecord[];
  products: Product[];
  orders?: Order[];
  categories?: Category[];
  currentRole: UserRole;
  onRefresh?: () => Promise<void> | void;
  onSelectCustomer?: (customer: CustomerRecord) => void;
  onUpdateProduct?: (product: Product) => void;
}

export const AdminWishlistActivities: React.FC<AdminWishlistActivitiesProps> = ({
  customers = [],
  products = [],
  orders = [],
  categories = [],
  onRefresh,
  onSelectCustomer,
  onUpdateProduct,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const [dateRange, setDateRange] = useState<DateRangePreset>('all');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilterValue>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedRow, setSelectedRow] = useState<WishlistEntryRow | null>(null);
  const [notifyOverrideMap, setNotifyOverrideMap] = useState<Record<string, boolean>>({});

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string>(() => new Date().toISOString());

  useEffect(() => {
    setLastUpdatedAt(new Date().toISOString());
  }, [customers]);

  const handleRefresh = async () => {
    if (!onRefresh || isRefreshing) return;
    setIsRefreshing(true);
    setRefreshError(null);
    try {
      await Promise.resolve(onRefresh());
      setLastUpdatedAt(new Date().toISOString());
    } catch (err) {
      console.warn('[Wishlist Activities] Refresh error:', err);
      setRefreshError(
        isBn
          ? 'তথ্য লোড করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
          : 'Failed to refresh wishlist data. Please try again.'
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  // Lookup map to always reflect live product stock/price/category/images
  const liveProductMap = useMemo(() => {
    const map = new Map<string, Product>();
    (products || []).forEach((p) => {
      if (p?.id) map.set(p.id, p);
    });
    return map;
  }, [products]);

  // Flatten all wishlisted entries across all registered customers
  const allEntries = useMemo<WishlistEntryRow[]>(() => {
    const rows: WishlistEntryRow[] = [];
    (customers || []).forEach((cust) => {
      const list = Array.isArray(cust?.wishlist) ? cust.wishlist : [];
      list.forEach((prod, idx) => {
        if (!prod) return;
        const live = (prod.id && liveProductMap.get(prod.id)) || prod;
        const stock = Number(live.stock ?? prod.stock ?? 0);
        const price = Number(live.price ?? prod.price ?? 0);
        const category = String(live.category || prod.category || '').trim();
        const rawDate =
          (prod as Record<string, any>).savedAt ||
          (prod as Record<string, any>).addedAt ||
          (cust as Record<string, any>).wishlistUpdatedAt ||
          (cust as Record<string, any>).updatedAt ||
          cust.registeredAt ||
          cust.createdAt;

        rows.push({
          rowKey: `${cust.id}-${prod.id || idx}-${idx}`,
          customer: cust,
          product: prod,
          liveProduct: live,
          category,
          price,
          stock,
          inStock: stock > 0,
          referenceDateIso: typeof rawDate === 'string' ? rawDate : undefined,
        });
      });
    });
    return rows;
  }, [customers, liveProductMap]);

  // Fix 1: Populate Category filter from the store's real categories (plus product & wishlist categories)
  const categoriesList = useMemo(() => {
    const set = new Set<string>();
    (categories || []).forEach((c) => {
      const name = (c?.name || '').trim();
      if (name) set.add(name);
    });
    (products || []).forEach((p) => {
      const cat = (p?.category || '').trim();
      if (cat) set.add(cat);
    });
    allEntries.forEach((entry) => {
      if (entry.category) set.add(entry.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [categories, products, allEntries]);

  // Date-range scoped entries (scopes KPIs, charts, AND table)
  const dateScopedEntries = useMemo(() => {
    if (dateRange === 'all') return allEntries;
    const todayKey = getDhakaDateKey(new Date());
    const [ty, tm, td] = todayKey.split('-').map(Number);
    const shiftKey = (daysBack: number) =>
      getDhakaDateKey(new Date(Date.UTC(ty, tm - 1, td - daysBack, 12, 0, 0)));

    let startKey = '';
    let endKey = todayKey;

    if (dateRange === 'today') {
      startKey = todayKey;
    } else if (dateRange === '7d') {
      startKey = shiftKey(6);
    } else if (dateRange === '30d') {
      startKey = shiftKey(29);
    } else if (dateRange === 'custom') {
      startKey = customFrom || '';
      endKey = customTo || '';
    }

    return allEntries.filter((entry) => {
      const key = getDhakaDateKey(entry.referenceDateIso);
      if (!key) return false;
      if (startKey && key < startKey) return false;
      if (endKey && key > endKey) return false;
      return true;
    });
  }, [allEntries, dateRange, customFrom, customTo]);

  // KPI metrics (scoped to selected date range)
  const scopedShoppersCount = useMemo(() => {
    const ids = new Set<string>();
    dateScopedEntries.forEach((e) => ids.add(e.customer.id));
    return ids.size;
  }, [dateScopedEntries]);

  const totalSavedItems = dateScopedEntries.length;
  const totalWishlistValue = useMemo(
    () => dateScopedEntries.reduce((sum, e) => sum + e.price, 0),
    [dateScopedEntries]
  );
  const inStockCount = useMemo(
    () => dateScopedEntries.filter((e) => e.inStock).length,
    [dateScopedEntries]
  );
  const outOfStockCount = Math.max(0, totalSavedItems - inStockCount);

  // Real wishlist-to-order conversion computed from orders
  const { entryConvertedMap, productConversionStats, totalConvertedCount, conversionRatePct } =
    useMemo(() => {
      const validOrders = (orders || []).filter(
        (o) =>
          o &&
          !o.isFakeOrder &&
          !o.isTest &&
          !o.isTestOrder &&
          o.orderStatus !== 'Cancelled'
      );

      const matchesCustomerOrder = (cust: CustomerRecord, order: Order): boolean => {
        if (cust.id && order.customerId && cust.id === order.customerId) return true;
        const custPhone = normalizeCustomerPhone(cust.mobile);
        const ordPhone = normalizeCustomerPhone(
          order.customerMobile || order.deliveryMobile || order.phone || ''
        );
        if (custPhone && ordPhone && custPhone === ordPhone) return true;
        const custEmail = (cust.email || '').trim().toLowerCase();
        const ordEmail = (order.customerEmail || '').trim().toLowerCase();
        if (custEmail && ordEmail && custEmail === ordEmail) return true;
        return false;
      };

      const matchesProductInOrder = (prod: Product, order: Order): boolean => {
        return (order.items || []).some(
          (item) =>
            (prod.id && item.productId === prod.id) ||
            (prod.sku && item.sku && prod.sku.toLowerCase() === item.sku.toLowerCase()) ||
            (prod.name &&
              item.productName &&
              prod.name.trim().toLowerCase() === item.productName.trim().toLowerCase())
        );
      };

      const eMap = new Map<string, boolean>();
      const pStats = new Map<string, { saves: number; converted: number; pct: number }>();
      let convertedTotal = 0;

      dateScopedEntries.forEach((entry) => {
        const pid = entry.liveProduct.id || entry.product.id || entry.product.name;
        const cur = pStats.get(pid) || { saves: 0, converted: 0, pct: 0 };
        cur.saves += 1;

        const hasOrdered = validOrders.some(
          (ord) => matchesCustomerOrder(entry.customer, ord) && matchesProductInOrder(entry.liveProduct, ord)
        );
        eMap.set(entry.rowKey, hasOrdered);
        if (hasOrdered) {
          cur.converted += 1;
          convertedTotal += 1;
        }
        cur.pct = cur.saves > 0 ? Math.round((cur.converted / cur.saves) * 1000) / 10 : 0;
        pStats.set(pid, cur);
      });

      const rate =
        dateScopedEntries.length > 0
          ? Math.round((convertedTotal / dateScopedEntries.length) * 1000) / 10
          : null;

      return {
        entryConvertedMap: eMap,
        productConversionStats: pStats,
        totalConvertedCount: dateScopedEntries.length > 0 ? convertedTotal : null,
        conversionRatePct: rate,
      };
    }, [orders, dateScopedEntries]);

  const handleToggleNotifyProduct = (prod: Product) => {
    const pid = prod.id;
    const currentVal =
      pid && pid in notifyOverrideMap
        ? notifyOverrideMap[pid]
        : Boolean(prod.notifyOnPriceDropOrRestock);
    const nextVal = !currentVal;
    if (pid) {
      setNotifyOverrideMap((prev) => ({ ...prev, [pid]: nextVal }));
    }
    if (onUpdateProduct) {
      onUpdateProduct({
        ...prod,
        notifyOnPriceDropOrRestock: nextVal,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  // Filtered table entries
  const filteredEntries = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return dateScopedEntries.filter((entry) => {
      const matchesSearch =
        !term ||
        (entry.customer.name || '').toLowerCase().includes(term) ||
        (entry.customer.mobile || '').toLowerCase().includes(term) ||
        (entry.customer.email || '').toLowerCase().includes(term) ||
        (entry.product.name || '').toLowerCase().includes(term) ||
        (entry.product.sku || '').toLowerCase().includes(term) ||
        entry.category.toLowerCase().includes(term);

      const matchesCategory = categoryFilter === 'all' || entry.category === categoryFilter;
      const matchesStock =
        stockFilter === 'all' ||
        (stockFilter === 'in_stock' && entry.inStock) ||
        (stockFilter === 'out_of_stock' && !entry.inStock);

      return matchesSearch && matchesCategory && matchesStock;
    });
  }, [dateScopedEntries, searchTerm, categoryFilter, stockFilter]);

  const hasActiveFilters = Boolean(
    searchTerm.trim() ||
      categoryFilter !== 'all' ||
      stockFilter !== 'all' ||
      dateRange !== 'all'
  );

  const handleClearFilters = () => {
    setSearchTerm('');
    setCategoryFilter('all');
    setStockFilter('all');
    setDateRange('all');
    setCustomFrom('');
    setCustomTo('');
  };

  // Export currently filtered entries as UTF-8 CSV
  const handleExportCsv = () => {
    if (filteredEntries.length === 0) return;
    const headers = isBn
      ? ['ক্রেতা', 'মোবাইল (মাস্ককৃত)', 'পণ্য', 'SKU', 'ক্যাটাগরি', 'মূল্য (৳)', 'স্টক স্ট্যাটাস']
      : ['Shopper', 'Phone (Masked)', 'Product', 'SKU', 'Category', 'Price (BDT)', 'Stock Status'];

    const rows = filteredEntries.map((entry) => [
      escapeCsvCell(entry.customer.name),
      escapeCsvCell(maskPhoneLast3(entry.customer.mobile, false) || '—'),
      escapeCsvCell(entry.product.name),
      escapeCsvCell(entry.liveProduct.sku || entry.product.sku || ''),
      escapeCsvCell(entry.category || '—'),
      escapeCsvCell(entry.price),
      escapeCsvCell(
        entry.inStock ? (isBn ? 'স্টকে আছে' : 'In Stock') : isBn ? 'স্টক শেষ' : 'Out of Stock'
      ),
    ]);

    const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kenax-wishlist-activities-${getDhakaDateKey(new Date()) || 'export'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Fix 3: ONE consistent empty chart wording
  const emptyChartText = isBn ? 'এখনো কোনো তথ্য নেই' : 'No data available yet';

  const dateRangeOptions: Array<{ id: DateRangePreset; label: string }> = [
    { id: 'all', label: isBn ? 'সব সময়' : 'All time' },
    { id: 'today', label: isBn ? 'আজ' : 'Today' },
    { id: '7d', label: isBn ? '৭ দিন' : '7 days' },
    { id: '30d', label: isBn ? '৩০ দিন' : '30 days' },
    { id: 'custom', label: isBn ? 'কাস্টম' : 'Custom' },
  ];

  const isTrulyEmpty = allEntries.length === 0;

  return (
    <div className="min-w-0 space-y-5 overflow-x-clip">
      {/* Header Bar (Fix 9: freshness + Refresh feedback; Fix 10: single clean heading, Deep Teal heart) */}
      <div className="bg-[#FFF9EC] dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-[#EAE0C8] dark:border-slate-800 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-[#0F766E] text-white rounded-xl shrink-0">
              <Heart className="w-5 h-5" />
            </div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight truncate">
              {isBn ? 'উইশলিস্ট কার্যক্রম' : 'Wishlist Activities'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
              {isBn ? 'সর্বশেষ হালনাগাদ:' : 'Last updated:'}{' '}
              {formatFullDateTime(lastUpdatedAt, isBn)}
            </span>

            {onRefresh && (
              <button
                type="button"
                onClick={handleRefresh}
                disabled={isRefreshing}
                className="px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-55 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>
                  {isRefreshing
                    ? isBn
                      ? 'হালনাগাদ হচ্ছে...'
                      : 'Refreshing...'
                    : isBn
                    ? 'রিফ্রেশ'
                    : 'Refresh'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Date-Range Filter Bar (scopes KPIs, charts, and table) */}
        <div className="pt-2.5 border-t border-[#EAE0C8] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <Calendar className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0 mr-0.5" />
            {dateRangeOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDateRange(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                  dateRange === opt.id
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-[#EAE0C8] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {dateRange === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                aria-label={isBn ? 'শুরুর তারিখ' : 'From date'}
                className="px-2.5 py-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
              />
              <span className="text-slate-400 font-bold">—</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                aria-label={isBn ? 'শেষ তারিখ' : 'To date'}
                className="px-2.5 py-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold text-xs focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>
          )}
        </div>
      </div>

      {/* Refresh Error State (Fix 9) */}
      {refreshError && (
        <div className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="break-words">{refreshError}</span>
          </div>
          <button
            type="button"
            onClick={() => setRefreshError(null)}
            aria-label={isBn ? 'বন্ধ করুন' : 'Dismiss'}
            className="p-1 rounded-lg hover:bg-amber-200/50 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4 KPI Cards (Fix 5: ALL values in ONE colour dark slate; Fix 6 & 7: zero subtitles, zero pink/red dots) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 min-w-0">
          <span className="text-xs font-bold text-slate-600 dark:text-slate-400 block truncate">
            {isBn ? 'উইশলিস্ট ক্রেতা' : 'Wishlist Shoppers'}
          </span>
          <p className="text-2xl font-black text-slate-900 dark:text-white mt-2 tabular-nums">
            {formatNumber(scopedShoppersCount, isBn)}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 min-w-0">
          <span className="text-xs font-bold text-slate-600 dark:text-slate-400 block truncate">
            {isBn ? 'মোট সংরক্ষিত পণ্য' : 'Total Saved Items'}
          </span>
          <p className="text-2xl font-black text-slate-900 dark:text-white mt-2 tabular-nums">
            {formatNumber(totalSavedItems, isBn)}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 min-w-0">
          <span className="text-xs font-bold text-slate-600 dark:text-slate-400 block truncate">
            {isBn ? 'মোট উইশলিস্ট মূল্য' : 'Total Wishlist Value'}
          </span>
          <p className="text-2xl font-black text-slate-900 dark:text-white mt-2 tabular-nums truncate">
            {formatTaka(totalWishlistValue, isBn)}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 min-w-0">
          <span className="text-xs font-bold text-slate-600 dark:text-slate-400 block truncate">
            {isBn ? 'স্টকে থাকা পণ্য' : 'In-Stock Saved Items'}
          </span>
          <p className="text-2xl font-black text-slate-900 dark:text-white mt-2 tabular-nums">
            {formatNumber(inStockCount, isBn)}
          </p>
        </div>
      </div>

      {/* Charts Row 1: C1 Stock Readiness Donut + C2 Most Wishlisted Products */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <StockReadinessDonutCard
          inStockCount={inStockCount}
          outOfStockCount={outOfStockCount}
          activeStockFilter={stockFilter}
          onSelectStock={(st) => setStockFilter((prev) => (prev === st ? 'all' : st))}
          emptyChartText={emptyChartText}
          isBn={isBn}
        />

        <TopWishlistedProductsCard
          entries={dateScopedEntries}
          emptyChartText={emptyChartText}
          isBn={isBn}
        />
      </div>

      {/* Charts Row 2: C3 Daily Wishlist Trend + C4 Wishlist-to-Order Conversion Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <WishlistTrendCard
          entries={dateScopedEntries}
          dateRange={dateRange}
          customFrom={customFrom}
          customTo={customTo}
          emptyChartText={emptyChartText}
          isBn={isBn}
        />

        <WishlistConversionCard
          shoppersCount={scopedShoppersCount}
          itemsCount={totalSavedItems}
          convertedCount={totalConvertedCount}
          conversionRatePct={conversionRatePct}
          isBn={isBn}
        />
      </div>

      {/* Search + Category + Stock Filter Bar (Consistent Deep Teal focus rings) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-[#EAE0C8] dark:border-slate-800 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder={isBn ? 'ক্রেতা, ফোন, SKU বা পণ্য খুঁজুন' : 'Search shopper, phone, SKU or product'}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-8 py-2 text-xs rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E] transition-colors"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label={isBn ? 'খোঁজ মুছুন' : 'Clear search'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
          {/* Fix 1: Populated from real store categories; disabled with short Bangla note if genuinely empty */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 min-w-0">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              disabled={categoriesList.length === 0}
              aria-label={isBn ? 'ক্যাটাগরি ফিল্টার' : 'Filter by category'}
              className="px-3 py-2 text-xs rounded-xl border border-[#EAE0C8] dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-[#0F766E] disabled:opacity-50 disabled:cursor-not-allowed min-w-0"
            >
              <option value="all">
                {categoriesList.length === 0
                  ? isBn
                    ? 'কোনো ক্যাটাগরি নেই'
                    : 'No categories available'
                  : isBn
                  ? 'সব ক্যাটাগরি'
                  : 'All Categories'}
              </option>
              {categoriesList.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <select
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value as StockFilterValue)}
            aria-label={isBn ? 'স্টক স্ট্যাটাস ফিল্টার' : 'Filter by stock status'}
            className="px-3 py-2 text-xs rounded-xl border border-[#EAE0C8] dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-[#0F766E] min-w-0"
          >
            <option value="all">{isBn ? 'সব স্টক স্ট্যাটাস' : 'All Stock Statuses'}</option>
            <option value="in_stock">{isBn ? 'শুধু স্টকে আছে' : 'In Stock Only'}</option>
            <option value="out_of_stock">{isBn ? 'শুধু স্টক শেষ' : 'Out of Stock Only'}</option>
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredEntries.length === 0}
            className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-[#FFF9EC] dark:hover:bg-slate-700 text-[#0F766E] dark:text-teal-400 border border-[#0F766E] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isBn ? 'CSV এক্সপোর্ট' : 'Export CSV'}</span>
          </button>
        </div>
      </div>

      {/* Results Count Bar + Always-Rendered Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
        {/* Result Count Header (Always Visible) */}
        <div className="px-4 py-3 border-b border-[#EAE0C8] dark:border-slate-800 bg-[#FFF9EC]/60 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
            {isBn
              ? `${formatNumber(filteredEntries.length, true)}টি ফলাফল`
              : `${formatNumber(filteredEntries.length, false)} ${filteredEntries.length === 1 ? 'result' : 'results'}`}
            {hasActiveFilters && totalSavedItems > 0 && (
              <span className="font-medium text-slate-500 dark:text-slate-400 ml-1">
                {isBn
                  ? `(মোট ${formatNumber(totalSavedItems, true)}টির মধ্যে)`
                  : `(of ${totalSavedItems} in period)`}
              </span>
            )}
          </span>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
            >
              {isBn ? 'সব ফিল্টার মুছুন' : 'Clear all filters'}
            </button>
          )}
        </div>

        {/* Desktop Table — Headers ALWAYS rendered (Fix 8) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-700 text-[11px] font-extrabold text-slate-700 dark:text-slate-300">
                <th className="py-3 px-4">{isBn ? 'ক্রেতা' : 'Shopper'}</th>
                <th className="py-3 px-4">{isBn ? 'পণ্য' : 'Product'}</th>
                <th className="py-3 px-4">{isBn ? 'ক্যাটাগরি' : 'Category'}</th>
                <th className="py-3 px-4 text-right">{isBn ? 'মূল্য' : 'Price'}</th>
                <th className="py-3 px-4">{isBn ? 'স্টক স্ট্যাটাস' : 'Stock Status'}</th>
                <th className="py-3 px-4">{isBn ? 'রূপান্তর হার' : 'Conversion'}</th>
                <th className="py-3 px-4">{isBn ? 'দাম কমলে/স্টক এলে জানান' : 'Price/Restock Alert'}</th>
                <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs text-slate-700 dark:text-slate-300">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center">
                    {isTrulyEmpty ? (
                      <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                        {isBn
                          ? 'এখনো কোনো উইশলিস্ট কার্যক্রম নেই।'
                          : 'No wishlist activities yet.'}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          {isBn
                            ? 'এই ফিল্টারের সাথে কোনো ফলাফল মেলেনি (০টি ফলাফল)।'
                            : 'No results match these filters (0 results).'}
                        </p>
                        <button
                          type="button"
                          onClick={handleClearFilters}
                          className="px-4 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold cursor-pointer transition-colors"
                        >
                          {isBn ? 'সব ফিল্টার মুছুন' : 'Clear all filters'}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                filteredEntries.map((entry) => {
                  const maskedPhone = maskPhoneLast3(entry.customer.mobile, isBn);
                  const maskedEmail = maskEmailForList(entry.customer.email);

                  return (
                    <tr
                      key={entry.rowKey}
                      className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      {/* Shopper (masked phone & masked email in list rows) */}
                      <td className="py-3.5 px-4 align-middle min-w-[180px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-[#0F766E] dark:text-teal-400 flex items-center justify-center font-black text-xs shrink-0">
                            {(entry.customer.name || '?').charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p
                              className="font-bold text-slate-900 dark:text-white truncate max-w-[155px]"
                              title={entry.customer.name}
                            >
                              {entry.customer.name}
                            </p>
                            {maskedPhone && (
                              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
                                {maskedPhone}
                              </p>
                            )}
                            {maskedEmail && (
                              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate max-w-[155px]">
                                {maskedEmail}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Product */}
                      <td className="py-3.5 px-4 align-middle min-w-[210px] max-w-[300px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <WishlistProductThumb
                            product={entry.liveProduct}
                            sizeClassName="w-10 h-10 rounded-lg"
                          />
                          <div className="min-w-0">
                            <p
                              className="font-bold text-slate-900 dark:text-white truncate"
                              title={entry.product.name}
                            >
                              {entry.product.name}
                            </p>
                            {(entry.liveProduct.sku || entry.product.sku) && (
                              <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                                SKU: {entry.liveProduct.sku || entry.product.sku}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-3.5 px-4 align-middle whitespace-nowrap text-slate-700 dark:text-slate-300 font-medium">
                        {entry.category || '—'}
                      </td>

                      {/* Price */}
                      <td className="py-3.5 px-4 align-middle text-right font-extrabold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                        {formatTaka(entry.price, isBn)}
                      </td>

                      {/* Stock Status */}
                      <td className="py-3.5 px-4 align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                            entry.inStock
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-xs shrink-0"
                            style={{ backgroundColor: entry.inStock ? '#0F766E' : '#B45309' }}
                          />
                          <span>
                            {entry.inStock
                              ? isBn
                                ? 'স্টকে আছে'
                                : 'In Stock'
                              : isBn
                              ? 'স্টক শেষ'
                              : 'Out of Stock'}
                          </span>
                        </span>
                      </td>

                      {/* Conversion % */}
                      <td className="py-3.5 px-4 align-middle whitespace-nowrap tabular-nums">
                        {(() => {
                          const pid = entry.liveProduct.id || entry.product.id || entry.product.name;
                          const stat = productConversionStats.get(pid);
                          const isOrdered = entryConvertedMap.get(entry.rowKey);
                          const pctText = stat
                            ? `${isBn ? toBnDigits(stat.pct) : stat.pct}%`
                            : '0%';
                          return (
                            <div className="flex flex-col gap-0.5">
                              <span className="font-bold text-slate-900 dark:text-white">
                                {pctText}
                              </span>
                              {isOrdered && (
                                <span className="text-[10px] font-semibold text-[#0F766E] dark:text-teal-400">
                                  {isBn ? 'অর্ডারকৃত' : 'Ordered'}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      {/* Per-product Alert Toggle (Default OFF) */}
                      <td className="py-3.5 px-4 align-middle whitespace-nowrap">
                        {(() => {
                          const pid = entry.liveProduct.id;
                          const notifyOn =
                            pid && pid in notifyOverrideMap
                              ? notifyOverrideMap[pid]
                              : Boolean(entry.liveProduct.notifyOnPriceDropOrRestock);
                          return (
                            <button
                              type="button"
                              role="switch"
                              aria-checked={notifyOn}
                              aria-label={isBn ? 'দাম কমলে/স্টক এলে জানান' : 'Notify on price drop or restock'}
                              onClick={() => handleToggleNotifyProduct(entry.liveProduct)}
                              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                                notifyOn
                                  ? 'bg-[#0F766E] border-[#0F766E]'
                                  : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                  notifyOn ? 'translate-x-4' : 'translate-x-0.5'
                                }`}
                              />
                            </button>
                          );
                        })()}
                      </td>

                      {/* Actions (existing quick-view & shopper profile — no new contact actions) */}
                      <td className="py-3.5 px-4 align-middle text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedRow(entry)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white font-bold text-[11px] inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{isBn ? 'বিস্তারিত' : 'Details'}</span>
                          </button>

                          {onSelectCustomer && (
                            <button
                              type="button"
                              onClick={() => onSelectCustomer(entry.customer)}
                              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-[#FFF9EC] dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 font-bold text-[11px] inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <User className="w-3.5 h-3.5" />
                              <span>{isBn ? 'ক্রেতা প্রোফাইল' : 'Profile'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile View (< md) — Column header strip always visible + clean cards / distinct empty states */}
        <div className="block md:hidden">
          <div className="px-4 py-2 bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-700 flex items-center justify-between text-[10.5px] font-extrabold text-slate-600 dark:text-slate-300">
            <span>{isBn ? 'ক্রেতা ও পণ্য' : 'Shopper & Product'}</span>
            <span>{isBn ? 'মূল্য ও স্টক' : 'Price & Stock'}</span>
          </div>

          {filteredEntries.length === 0 ? (
            <div className="p-8 text-center">
              {isTrulyEmpty ? (
                <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  {isBn
                    ? 'এখনো কোনো উইশলিস্ট কার্যক্রম নেই।'
                    : 'No wishlist activities yet.'}
                </p>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {isBn
                      ? 'এই ফিল্টারের সাথে কোনো ফলাফল মেলেনি (০টি ফলাফল)।'
                      : 'No results match these filters (0 results).'}
                  </p>
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
                  >
                    {isBn ? 'সব ফিল্টার মুছুন' : 'Clear all filters'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[#EAE0C8] dark:divide-slate-800">
              {filteredEntries.map((entry) => {
                const maskedPhone = maskPhoneLast3(entry.customer.mobile, isBn);
                return (
                  <div key={entry.rowKey} className="p-4 space-y-3 bg-white dark:bg-slate-900">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-extrabold text-slate-900 dark:text-white text-xs truncate">
                          {entry.customer.name}
                        </p>
                        {maskedPhone && (
                          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                            {maskedPhone}
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className="text-sm font-black text-slate-900 dark:text-white">
                          {formatTaka(entry.price, isBn)}
                        </p>
                        <span
                          className={`text-[11px] font-bold ${
                            entry.inStock
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {entry.inStock
                            ? isBn
                              ? 'স্টকে আছে'
                              : 'In Stock'
                            : isBn
                            ? 'স্টক শেষ'
                            : 'Out of Stock'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 min-w-0">
                      <WishlistProductThumb
                        product={entry.liveProduct}
                        sizeClassName="w-10 h-10 rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-slate-900 dark:text-white text-xs truncate">
                          {entry.product.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {entry.category || '—'}
                          {(entry.liveProduct.sku || entry.product.sku)
                            ? ` · ${entry.liveProduct.sku || entry.product.sku}`
                            : ''}
                          {(() => {
                            const pid = entry.liveProduct.id || entry.product.id || entry.product.name;
                            const stat = productConversionStats.get(pid);
                            return stat
                              ? ` · ${isBn ? 'রূপান্তর' : 'Conv'}: ${isBn ? toBnDigits(stat.pct) : stat.pct}%`
                              : '';
                          })()}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] py-1">
                      <span className="font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                        <Bell className="w-3 h-3 text-[#0F766E]" />
                        {isBn ? 'দাম কমলে/স্টক এলে জানান' : 'Price/Restock Alert'}
                      </span>
                      {(() => {
                        const pid = entry.liveProduct.id;
                        const notifyOn =
                          pid && pid in notifyOverrideMap
                            ? notifyOverrideMap[pid]
                            : Boolean(entry.liveProduct.notifyOnPriceDropOrRestock);
                        return (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={notifyOn}
                            onClick={() => handleToggleNotifyProduct(entry.liveProduct)}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                              notifyOn
                                ? 'bg-[#0F766E] border-[#0F766E]'
                                : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                notifyOn ? 'translate-x-4' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                        );
                      })()}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedRow(entry)}
                        className="flex-1 py-2 px-3 rounded-xl bg-[#0F766E] text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isBn ? 'বিস্তারিত' : 'Details'}</span>
                      </button>

                      {onSelectCustomer && (
                        <button
                          type="button"
                          onClick={() => onSelectCustomer(entry.customer)}
                          className="flex-1 py-2 px-3 rounded-xl bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <User className="w-3.5 h-3.5" />
                          <span>{isBn ? 'ক্রেতা প্রোফাইল' : 'Profile'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Row Detail Modal (Full shopper contact + product details stay here only) */}
      {selectedRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full shadow-2xl border border-[#EAE0C8] dark:border-slate-700 overflow-hidden p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#EAE0C8] dark:border-slate-800">
              <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white">
                {isBn ? 'উইশলিস্ট পণ্যের বিস্তারিত' : 'Wishlist Item Details'}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-3">
              <WishlistProductThumb
                product={selectedRow.liveProduct}
                sizeClassName="w-16 h-16 rounded-xl"
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <h4 className="font-bold text-slate-900 dark:text-white text-sm">
                  {selectedRow.product.name}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {selectedRow.category || '—'}
                  {selectedRow.liveProduct.subcategory
                    ? ` · ${selectedRow.liveProduct.subcategory}`
                    : ''}
                </p>
                <div className="flex items-center gap-2 pt-0.5 tabular-nums">
                  <span className="font-black text-slate-900 dark:text-white text-sm">
                    {formatTaka(selectedRow.price, isBn)}
                  </span>
                  {selectedRow.liveProduct.originalPrice &&
                    selectedRow.liveProduct.originalPrice > selectedRow.price && (
                      <span className="line-through text-slate-400 text-xs">
                        {formatTaka(selectedRow.liveProduct.originalPrice, isBn)}
                      </span>
                    )}
                </div>
              </div>
            </div>

            <div className="p-3.5 bg-[#FFF9EC]/75 dark:bg-slate-800/60 rounded-xl border border-[#EAE0C8] dark:border-slate-700 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400 font-medium">
                  {isBn ? 'ক্রেতা:' : 'Shopper:'}
                </span>
                <span className="font-bold text-slate-900 dark:text-white text-right">
                  {selectedRow.customer.name}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400 font-medium">
                  {isBn ? 'মোবাইল:' : 'Phone:'}
                </span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums text-right">
                  {selectedRow.customer.mobile || '—'}
                </span>
              </div>
              {selectedRow.customer.email && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {isBn ? 'ইমেইল:' : 'Email:'}
                  </span>
                  <span className="font-medium text-slate-800 dark:text-slate-200 break-all text-right">
                    {selectedRow.customer.email}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2 pt-1.5 border-t border-[#EAE0C8] dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400 font-medium">SKU:</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                  {selectedRow.liveProduct.sku || selectedRow.product.sku || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400 font-medium">
                  {isBn ? 'উপলব্ধ স্টক:' : 'Available Stock:'}
                </span>
                <span
                  className={`font-bold tabular-nums ${
                    selectedRow.inStock
                      ? 'text-emerald-800 dark:text-emerald-300'
                      : 'text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {formatNumber(selectedRow.stock, isBn)} {isBn ? 'ইউনিট' : 'units'}
                </span>
              </div>
              {selectedRow.liveProduct.brand && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {isBn ? 'ব্র্যান্ড:' : 'Brand:'}
                  </span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {selectedRow.liveProduct.brand}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              {onSelectCustomer && (
                <button
                  type="button"
                  onClick={() => {
                    const cust = selectedRow.customer;
                    setSelectedRow(null);
                    onSelectCustomer(cust);
                  }}
                  className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  {isBn ? 'ক্রেতা প্রোফাইল' : 'Shopper Profile'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold transition-colors cursor-pointer"
              >
                {isBn ? 'বন্ধ করুন' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
