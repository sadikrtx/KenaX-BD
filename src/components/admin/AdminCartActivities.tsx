import React, { useState, useMemo, useEffect } from 'react';
import {
  ShoppingCart,
  Clock,
  Phone,
  Mail,
  Search,
  Eye,
  CheckCircle,
  AlertCircle,
  Package,
  RefreshCw,
  X,
  MessageCircle,
  Check,
  Copy,
  Trash2,
  PhoneCall,
  FileText,
  ChevronDown,
  ChevronUp,
  Calendar,
  ArrowRight,
  BarChart3,
  PieChart as PieChartIcon,
  TrendingUp,
  History,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import { CartActivity, CartActivityItem, Order, UserRole, StaffUser, Product } from '../../types';
import { resolveOriginalImageMedia, getSynchronouslyResolvedMedia } from '../../lib/firebase';
import {
  extractGoogleDriveFileId,
  getOptimizedImageUrl,
} from '../../utils/imageOptimizer';
import { useLanguage } from '../../context/LanguageContext';
import { resolveOrderByAnyId } from '../../utils/orderIntegrityAudit';
import { computeOrderFinancials } from '../../utils/orderStatusMachine';

type CartStatus = 'active' | 'contacted' | 'converted' | 'abandoned';
type DateRangePreset = 'all' | 'today' | '7d' | '30d' | 'custom';

const STATUS_ORDER: CartStatus[] = ['active', 'contacted', 'converted', 'abandoned'];

const STATUS_PALETTE: Record<
  CartStatus,
  {
    chartColor: string;
    textClass: string;
    bgClass: string;
    borderClass: string;
    activeTabClass: string;
    dotColor: string;
  }
> = {
  active: {
    chartColor: '#2F855A',
    textClass: 'text-emerald-800 dark:text-emerald-300',
    bgClass: 'bg-emerald-50/90 dark:bg-emerald-950/40',
    borderClass: 'border-emerald-200 dark:border-emerald-800',
    activeTabClass: 'bg-[#0F766E] text-white border-[#0F766E]',
    dotColor: '#2F855A',
  },
  contacted: {
    chartColor: '#0F766E',
    textClass: 'text-teal-800 dark:text-teal-300',
    bgClass: 'bg-teal-50/90 dark:bg-teal-950/40',
    borderClass: 'border-teal-200 dark:border-teal-800',
    activeTabClass: 'bg-[#0F766E] text-white border-[#0F766E]',
    dotColor: '#0F766E',
  },
  converted: {
    chartColor: '#4A6FA5',
    textClass: 'text-slate-700 dark:text-slate-200',
    bgClass: 'bg-slate-100 dark:bg-slate-800/80',
    borderClass: 'border-slate-300 dark:border-slate-700',
    activeTabClass: 'bg-[#0F766E] text-white border-[#0F766E]',
    dotColor: '#4A6FA5',
  },
  abandoned: {
    chartColor: '#C28228',
    textClass: 'text-amber-800 dark:text-amber-300',
    bgClass: 'bg-amber-50/90 dark:bg-amber-950/40',
    borderClass: 'border-amber-200 dark:border-amber-800',
    activeTabClass: 'bg-[#0F766E] text-white border-[#0F766E]',
    dotColor: '#C28228',
  },
};

const DHAKA_TZ = 'Asia/Dhaka';
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function formatNumber(n: number, isBn: boolean): string {
  const formatted = Math.round(Number.isFinite(n) ? n : 0).toLocaleString('en-BD');
  return isBn ? toBnDigits(formatted) : formatted;
}

function formatTaka(n: number, isBn: boolean): string {
  return `৳${formatNumber(n, isBn)}`;
}

function getDhakaDateKey(isoOrDate: string | Date): string {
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

function formatRelativeTime(isoString: string | undefined, isBn: boolean): string {
  if (!isoString) return '—';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '—';
  const diffMs = Math.max(0, Date.now() - dt.getTime());
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return isBn ? 'এইমাত্র' : 'Just now';
  if (diffMins < 60) return isBn ? `${toBnDigits(diffMins)} মিনিট আগে` : `${diffMins}m ago`;
  if (diffHours < 24) return isBn ? `${toBnDigits(diffHours)} ঘণ্টা আগে` : `${diffHours}h ago`;
  return isBn ? `${toBnDigits(diffDays)} দিন আগে` : `${diffDays}d ago`;
}

function formatDurationAge(isoString: string | undefined, isBn: boolean): string {
  if (!isoString) return '—';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '—';
  const diffMs = Math.max(0, Date.now() - dt.getTime());
  const totalMins = Math.floor(diffMs / (1000 * 60));
  const totalHours = Math.floor(totalMins / 60);
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  const remMins = totalMins % 60;

  if (days >= 1) {
    if (remHours > 0) {
      return isBn
        ? `${toBnDigits(days)} দিন ${toBnDigits(remHours)} ঘণ্টা`
        : `${days}d ${remHours}h`;
    }
    return isBn ? `${toBnDigits(days)} দিন` : `${days}d`;
  }
  if (totalHours >= 1) {
    if (remMins > 0) {
      return isBn
        ? `${toBnDigits(totalHours)} ঘণ্টা ${toBnDigits(remMins)} মি.`
        : `${totalHours}h ${remMins}m`;
    }
    return isBn ? `${toBnDigits(totalHours)} ঘণ্টা` : `${totalHours}h`;
  }
  if (totalMins < 1) return isBn ? '১ মিনিটের কম' : '<1m';
  return isBn ? `${toBnDigits(totalMins)} মিনিট` : `${totalMins}m`;
}

/**
 * Mask customer phone in table/list rows showing last 3 digits only (e.g. 018••• •••212).
 */
function maskPhoneForList(raw: string | undefined, isBn: boolean): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 4) return isBn ? toBnDigits(cleaned) : cleaned;
  const last3 = digits.slice(-3);
  const prefix = digits.length >= 10 ? digits.slice(0, 3) : '';
  const masked = prefix ? `${prefix}••• •••${last3}` : `••••••${last3}`;
  return isBn ? toBnDigits(masked) : masked;
}

/**
 * Extract safe customer first name for recovery messages (never greet by staff role or generic guest label).
 */
function extractCustomerFirstName(rawName: string | undefined, isBn: boolean): string {
  const cleaned = String(rawName || '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const lower = cleaned.toLowerCase();
  const forbiddenRoleOrGeneric = [
    '',
    'super admin',
    'superadmin',
    'admin',
    'administrator',
    'manager',
    'moderator',
    'staff',
    'owner',
    'guest',
    'guest visitor',
    'visitor',
    'unknown',
    'customer',
    'user',
  ];

  if (
    forbiddenRoleOrGeneric.includes(lower) ||
    lower.startsWith('guest visitor') ||
    lower.startsWith('super admin') ||
    lower.startsWith('staff ')
  ) {
    return isBn ? 'প্রিয় গ্রাহক' : 'Valued Customer';
  }

  const firstWord = cleaned.split(' ')[0]?.trim();
  if (!firstWord || forbiddenRoleOrGeneric.includes(firstWord.toLowerCase())) {
    return isBn ? 'প্রিয় গ্রাহক' : 'Valued Customer';
  }
  return firstWord;
}

/**
 * Extract stored Order reference if present on a converted cart (never invented).
 */
function extractConvertedOrderId(cart: CartActivity): string | null {
  const direct = (cart as Record<string, any>).convertedOrderId || (cart as Record<string, any>).orderId;
  if (typeof direct === 'string' && direct.trim()) {
    return direct.trim();
  }
  if (cart.status === 'converted' && typeof cart.notes === 'string') {
    const match = cart.notes.match(/Order\s+#([A-Za-z0-9_-]+)/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return null;
}

function getCartUnitCount(cart: CartActivity): number {
  const summed = (cart.items || []).reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
  return summed > 0 ? summed : Number(cart.totalItems) || 0;
}

function getStatusLabel(status: CartStatus, isBn: boolean): string {
  switch (status) {
    case 'active':
      return isBn ? 'সক্রিয়' : 'Active';
    case 'contacted':
      return isBn ? 'যোগাযোগকৃত' : 'Contacted';
    case 'converted':
      return isBn ? 'রূপান্তরিত' : 'Converted';
    case 'abandoned':
      return isBn ? 'পরিত্যক্ত' : 'Abandoned';
  }
}

/* ============================================================================
 * Resilient Product Thumbnail (Fix 1: real product image + branded placeholder)
 * ========================================================================== */
interface CartActivityProductImageProps {
  item: CartActivityItem;
  products?: Product[];
  sizeClassName?: string;
}

const CartActivityProductImage: React.FC<CartActivityProductImageProps> = ({
  item,
  products = [],
  sizeClassName = 'w-10 h-10 rounded-lg',
}) => {
  const matchedProd = useMemo(() => {
    return products.find(
      (p) =>
        p.id === item.productId ||
        (p.sku && item.sku && p.sku.toLowerCase() === item.sku.toLowerCase()) ||
        (p.name && item.name && p.name.trim().toLowerCase() === item.name.trim().toLowerCase())
    );
  }, [products, item.productId, item.sku, item.name]);

  const rawCandidates = useMemo(() => {
    const list: string[] = [];
    const pushIfValid = (u?: string) => {
      if (!u || typeof u !== 'string') return;
      const trimmed = u.trim();
      if (!trimmed) return;
      if (trimmed.includes('photo-1598327105666-5b89351aff97')) return;
      if (!list.includes(trimmed)) list.push(trimmed);
    };

    // Prefer live catalog product images first, then item snapshot image
    if (matchedProd?.images) {
      matchedProd.images.forEach((img) => pushIfValid(img));
    }
    if (matchedProd?.colors) {
      matchedProd.colors.forEach((c) => pushIfValid(c.imageUrl));
    }
    pushIfValid(item.image);
    return list;
  }, [matchedProd, item.image]);

  const [resolvedUrls, setResolvedUrls] = useState<string[]>([]);
  const [candidateIdx, setCandidateIdx] = useState(0);

  useEffect(() => {
    let active = true;
    setCandidateIdx(0);

    const expandAndResolve = async () => {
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
              const asyncVal = await resolveOriginalImageMedia(raw, matchedProd?.id || item.productId);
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

      if (active) {
        setResolvedUrls(urls);
      }
    };

    expandAndResolve();
    return () => {
      active = false;
    };
  }, [rawCandidates, matchedProd?.id, item.productId]);

  const activeSrc = resolvedUrls[candidateIdx];

  if (!activeSrc) {
    return (
      <div
        className={`${sizeClassName} bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 flex flex-col items-center justify-center shrink-0 select-none`}
        aria-label={item.name}
      >
        <Package className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={item.name}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setCandidateIdx((i) => i + 1)}
      className={`${sizeClassName} object-cover bg-white dark:bg-slate-800 shrink-0 border border-[#EAE0C8] dark:border-slate-700`}
    />
  );
};

/* ============================================================================
 * C1: Status Split Donut Chart (all 4 statuses, singular/plural, click-to-filter)
 * ========================================================================== */
interface StatusDonutProps {
  counts: Record<CartStatus, number>;
  activeFilter: 'all' | CartStatus;
  onSelectStatus: (status: CartStatus) => void;
  isBn: boolean;
}

const CartStatusDonutCard: React.FC<StatusDonutProps> = ({
  counts,
  activeFilter,
  onSelectStatus,
  isBn,
}) => {
  const [hoveredStatus, setHoveredStatus] = useState<CartStatus | null>(null);
  const total = STATUS_ORDER.reduce((sum, st) => sum + (counts[st] || 0), 0);

  const size = 160;
  const strokeWidth = 22;
  const radius = (size - strokeWidth * 2) / 2 + 4;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  let offsetCursor = 0;
  const segments = STATUS_ORDER.map((status) => {
    const value = counts[status] || 0;
    const pct = total > 0 ? (value / total) * 100 : 0;
    const dashLen = total > 0 ? (value / total) * circumference : 0;
    const dashOffset = -offsetCursor;
    offsetCursor += dashLen;
    return {
      status,
      label: getStatusLabel(status, isBn),
      value,
      pct: Math.round(pct * 10) / 10,
      color: STATUS_PALETTE[status].chartColor,
      dashArray: `${Math.max(dashLen - (dashLen > 2 ? 1.5 : 0), 0)} ${circumference}`,
      dashOffset,
    };
  });

  const activeSeg = hoveredStatus ? segments.find((s) => s.status === hoveredStatus) : null;
  const centerCount = activeSeg ? activeSeg.value : total;
  const centerUnitText = isBn
    ? `${formatNumber(centerCount, true)}টি কার্ট`
    : `${formatNumber(centerCount, false)} ${centerCount === 1 ? 'Cart' : 'Carts'}`;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 min-w-0">
          <PieChartIcon className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span className="truncate">
            {isBn ? 'কার্ট স্ট্যাটাস বিভাজন' : 'Cart Session Status Split'}
          </span>
        </h3>
        {activeFilter !== 'all' && (
          <button
            type="button"
            onClick={() => onSelectStatus(activeFilter)}
            className="text-[11px] font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer shrink-0"
          >
            {isBn ? 'ফিল্টার সরান' : 'Clear filter'}
          </button>
        )}
      </div>

      {total === 0 ? (
        <div className="py-10 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
          {isBn
            ? 'নির্বাচিত সময়সীমায় কোনো কার্ট সেশন নেই'
            : 'No cart sessions in the selected period'}
        </div>
      ) : (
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
              {segments
                .filter((s) => s.value > 0)
                .map((s) => {
                  const isHighlighted = hoveredStatus === s.status || activeFilter === s.status;
                  return (
                    <circle
                      key={s.status}
                      cx={center}
                      cy={center}
                      r={radius}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={isHighlighted ? strokeWidth + 4 : strokeWidth}
                      strokeDasharray={s.dashArray}
                      strokeDashoffset={s.dashOffset}
                      strokeLinecap="butt"
                      onMouseEnter={() => setHoveredStatus(s.status)}
                      onMouseLeave={() => setHoveredStatus(null)}
                      onClick={() => onSelectStatus(s.status)}
                      className="cursor-pointer transition-all duration-150"
                      style={{
                        opacity:
                          (hoveredStatus && hoveredStatus !== s.status) ||
                          (activeFilter !== 'all' && activeFilter !== s.status && !hoveredStatus)
                            ? 0.45
                            : 1,
                      }}
                    />
                  );
                })}
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
              {activeSeg && (
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 truncate max-w-[92px]">
                  {activeSeg.label}
                </span>
              )}
              <span className="text-sm font-black text-slate-900 dark:text-white tabular-nums leading-tight">
                {centerUnitText}
              </span>
              {activeSeg && (
                <span className="text-[10px] font-bold text-[#0F766E] dark:text-teal-400 tabular-nums mt-0.5">
                  {isBn ? toBnDigits(activeSeg.pct) : activeSeg.pct}%
                </span>
              )}
            </div>
          </div>

          {/* All 4 statuses always listed in exact order (zeros greyed out) */}
          <div className="w-full flex-1 space-y-1.5 min-w-0">
            {segments.map((s) => {
              const isZero = s.value === 0;
              const isSelected = activeFilter === s.status;
              const isHovered = hoveredStatus === s.status;
              return (
                <button
                  key={s.status}
                  type="button"
                  onMouseEnter={() => setHoveredStatus(s.status)}
                  onMouseLeave={() => setHoveredStatus(null)}
                  onClick={() => onSelectStatus(s.status)}
                  title={isBn ? 'ফিল্টার করতে ক্লিক করুন' : 'Click to filter'}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-left text-xs transition-colors cursor-pointer border ${
                    isSelected
                      ? 'bg-[#FFF9EC] dark:bg-slate-800 border-[#0F766E] dark:border-teal-500'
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
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * C2: Top 5 Most Carted Products Horizontal Bar Chart
 * (Deep Teal bars, Marigold #F2A007 ONLY for #1 bar, % share + scale, NO header total chip)
 * ========================================================================== */
interface TopProductsBarProps {
  carts: CartActivity[];
  isBn: boolean;
}

const TopCartedProductsCard: React.FC<TopProductsBarProps> = ({ carts, isBn }) => {
  const { items, totalValue } = useMemo(() => {
    const prodMap = new Map<string, { value: number; units: number }>();
    let grandTotal = 0;
    carts.forEach((c) => {
      (c.items || []).forEach((it) => {
        const name = (it.name || (isBn ? 'অজানা পণ্য' : 'Product')).trim();
        const lineVal = (Number(it.price) || 0) * (Number(it.quantity) || 1);
        const cur = prodMap.get(name) || { value: 0, units: 0 };
        cur.value += lineVal;
        cur.units += Number(it.quantity) || 1;
        prodMap.set(name, cur);
        grandTotal += lineVal;
      });
    });

    const top5 = Array.from(prodMap.entries())
      .sort((a, b) => b[1].value - a[1].value)
      .slice(0, 5)
      .map(([label, d]) => ({
        label,
        value: d.value,
        units: d.units,
        sharePct: grandTotal > 0 ? Math.round((d.value / grandTotal) * 1000) / 10 : 0,
      }));

    return { items: top5, totalValue: grandTotal };
  }, [carts, isBn]);

  const maxVal = Math.max(1, ...items.map((i) => i.value));

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between min-w-0">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 min-w-0">
          <BarChart3 className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span className="truncate">
            {isBn ? 'সর্বাধিক কার্টকৃত পণ্য (শীর্ষ ৫)' : 'Most Carted Products (Top 5)'}
          </span>
        </h3>
      </div>

      {items.length === 0 || totalValue <= 0 ? (
        <div className="py-10 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
          {isBn
            ? 'নির্বাচিত সময়সীমায় কোনো পণ্যের তথ্য নেই'
            : 'No carted products in the selected period'}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item, idx) => {
            const barWidthPct = Math.max(4, Math.round((item.value / maxVal) * 100));
            const barColor = idx === 0 ? '#F2A007' : '#0F766E';
            return (
              <div key={`${item.label}-${idx}`} className="space-y-1 min-w-0">
                <div className="flex items-baseline justify-between gap-2 text-xs min-w-0">
                  <span
                    className="font-bold text-slate-800 dark:text-slate-200 truncate"
                    title={item.label}
                  >
                    {isBn ? `${toBnDigits(idx + 1)}. ` : `${idx + 1}. `}
                    {item.label}
                  </span>
                  <span className="font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0 text-[11px] sm:text-xs">
                    {formatTaka(item.value, isBn)}
                    <span className="font-medium text-slate-500 dark:text-slate-400 ml-1">
                      · {formatNumber(item.units, isBn)} {isBn ? 'ইউনিট' : item.units === 1 ? 'unit' : 'units'} ·{' '}
                      {isBn ? toBnDigits(item.sharePct) : item.sharePct}%
                    </span>
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-[#FFF9EC] dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${barWidthPct}%`, backgroundColor: barColor }}
                  />
                </div>
              </div>
            );
          })}

          {/* Subtle % share scale */}
          <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] font-medium text-slate-400 tabular-nums">
            <span>{isBn ? '০%' : '0%'}</span>
            <span>{isBn ? '৫০% (সর্বোচ্চের তুলনায়)' : '50% of top item'}</span>
            <span>{isBn ? '১০০%' : '100%'}</span>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * C3: Daily Carts + Abandoned Value (৳) Trend Chart + Active -> Contacted -> Converted Summary
 * ========================================================================== */
interface DailyTrendProps {
  carts: CartActivity[];
  dateRange: DateRangePreset;
  customFrom: string;
  customTo: string;
  counts: Record<CartStatus, number>;
  isBn: boolean;
}

const DailyCartTrendCard: React.FC<DailyTrendProps> = ({
  carts,
  dateRange,
  customFrom,
  customTo,
  counts,
  isBn,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const buckets = useMemo(() => {
    const map = new Map<string, { carts: number; abandonedValue: number }>();

    // Determine day keys to plot cleanly for fixed windows
    const todayKey = getDhakaDateKey(new Date());
    const addDaysToKey = (baseKey: string, delta: number): string => {
      const [y, m, d] = baseKey.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + delta, 12, 0, 0));
      return getDhakaDateKey(dt);
    };

    if (dateRange === 'today') {
      map.set(todayKey, { carts: 0, abandonedValue: 0 });
    } else if (dateRange === '7d') {
      for (let i = 6; i >= 0; i--) {
        map.set(addDaysToKey(todayKey, -i), { carts: 0, abandonedValue: 0 });
      }
    } else if (dateRange === '30d') {
      for (let i = 29; i >= 0; i--) {
        map.set(addDaysToKey(todayKey, -i), { carts: 0, abandonedValue: 0 });
      }
    } else if (dateRange === 'custom' && customFrom && customTo && customFrom <= customTo) {
      const [fy, fm, fd] = customFrom.split('-').map(Number);
      const [ty, tm, td] = customTo.split('-').map(Number);
      const startUtc = Date.UTC(fy, fm - 1, fd, 12, 0, 0);
      const endUtc = Date.UTC(ty, tm - 1, td, 12, 0, 0);
      const daySpan = Math.min(31, Math.round((endUtc - startUtc) / 86400000));
      for (let i = 0; i <= daySpan; i++) {
        map.set(addDaysToKey(customFrom, i), { carts: 0, abandonedValue: 0 });
      }
    }

    carts.forEach((c) => {
      const key = getDhakaDateKey(c.createdAt || c.updatedAt);
      if (!key) return;
      const entry = map.get(key) || { carts: 0, abandonedValue: 0 };
      entry.carts += 1;
      if (c.status === 'abandoned') {
        entry.abandonedValue += Number(c.totalAmount) || 0;
      }
      map.set(key, entry);
    });

    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-30)
      .map(([dateKey, d]) => ({
        dateKey,
        label: formatShortDateLabel(dateKey, isBn),
        carts: d.carts,
        abandonedValue: d.abandonedValue,
      }));
  }, [carts, dateRange, customFrom, customTo, isBn]);

  const hasAnyCart = carts.length > 0;
  const maxCarts = Math.max(1, ...buckets.map((b) => b.carts));
  const maxAbandonedVal = Math.max(0, ...buckets.map((b) => b.abandonedValue));
  const totalAbandonedVal = buckets.reduce((s, b) => s + b.abandonedValue, 0);

  const W = 560;
  const H = 175;
  const padLeft = 34;
  const padRight = maxAbandonedVal > 0 ? 52 : 16;
  const padTop = 18;
  const padBottom = 26;
  const innerW = W - padLeft - padRight;
  const innerH = H - padTop - padBottom;

  const activePoint = hoveredIdx !== null ? buckets[hoveredIdx] : null;
  const stepLabelInterval = buckets.length > 14 ? 5 : buckets.length > 8 ? 2 : 1;

  const abandonedLinePoints =
    maxAbandonedVal > 0
      ? buckets
          .map((b, idx) => {
            const x =
              buckets.length === 1
                ? padLeft + innerW / 2
                : padLeft + ((idx + 0.5) / buckets.length) * innerW;
            const y = padTop + innerH - (b.abandonedValue / maxAbandonedVal) * innerH;
            return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 min-w-0">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 min-w-0">
          <TrendingUp className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span className="truncate">
            {isBn ? 'দৈনিক কার্ট ও পরিত্যক্ত মূল্যের ধারা' : 'Daily Carts & Abandoned Value Trend'}
          </span>
        </h3>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E]" />
            {isBn ? 'কার্ট সংখ্যা' : 'Carts/day'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#C28228]" />
            {isBn ? 'পরিত্যক্ত মূল্য (৳)' : 'Abandoned value (৳)'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        {/* Left: Trend Chart */}
        <div className="lg:col-span-8 min-w-0">
          {!hasAnyCart ? (
            <div className="py-10 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
              {isBn
                ? 'নির্বাচিত সময়সীমায় দৈনিক ধারার কোনো তথ্য নেই'
                : 'No daily trend data in the selected period'}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="min-h-[24px] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                {activePoint ? (
                  <>
                    <span className="font-extrabold text-slate-900 dark:text-white">
                      {activePoint.label}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-[#0F766E] dark:text-teal-400">
                        {isBn ? 'কার্ট:' : 'Carts:'} {formatNumber(activePoint.carts, isBn)}
                      </span>
                      <span className="font-bold text-amber-700 dark:text-amber-400">
                        {isBn ? 'পরিত্যক্ত:' : 'Abandoned:'}{' '}
                        {formatTaka(activePoint.abandonedValue, isBn)}
                      </span>
                    </div>
                  </>
                ) : (
                  <span className="text-slate-500 dark:text-slate-400">
                    {isBn
                      ? `মোট পরিত্যক্ত মূল্য: ${formatTaka(totalAbandonedVal, true)}`
                      : `Total abandoned value: ${formatTaka(totalAbandonedVal, false)}`}
                  </span>
                )}
              </div>

              <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44 overflow-visible">
                {/* Horizontal gridlines + Left Y axis (Carts count) + Right Y axis (৳ when > 0) */}
                {[0, 0.5, 1].map((frac, idx) => {
                  const y = padTop + innerH * (1 - frac);
                  const countTick = Math.round(maxCarts * frac);
                  const moneyTick = Math.round(maxAbandonedVal * frac);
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
                        {formatNumber(countTick, isBn)}
                      </text>
                      {maxAbandonedVal > 0 && (
                        <text
                          x={W - padRight + 6}
                          y={y + 3}
                          textAnchor="start"
                          className="fill-amber-700 dark:fill-amber-400 text-[9px] font-semibold"
                        >
                          {formatTaka(moneyTick, isBn)}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Deep Teal Daily Cart Bars */}
                {buckets.map((b, idx) => {
                  const slotW = innerW / Math.max(1, buckets.length);
                  const barW = Math.min(28, Math.max(6, slotW * 0.56));
                  const barX = padLeft + idx * slotW + (slotW - barW) / 2;
                  const barH = b.carts > 0 ? Math.max(4, (b.carts / maxCarts) * innerH) : 0;
                  const barY = padTop + innerH - barH;
                  const isHovered = hoveredIdx === idx;
                  const showLabel =
                    idx === 0 || idx === buckets.length - 1 || idx % stepLabelInterval === 0;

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
                          className="fill-[#0F766E] dark:fill-teal-500"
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

                {/* Abandoned Value (৳) line overlay when abandoned value > 0 */}
                {abandonedLinePoints && (
                  <>
                    <path
                      d={abandonedLinePoints}
                      fill="none"
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="pointer-events-none stroke-[#C28228] dark:stroke-amber-400"
                    />
                    {buckets.map((b, idx) => {
                      if (b.abandonedValue <= 0) return null;
                      const x =
                        buckets.length === 1
                          ? padLeft + innerW / 2
                          : padLeft + ((idx + 0.5) / buckets.length) * innerW;
                      const y = padTop + innerH - (b.abandonedValue / maxAbandonedVal) * innerH;
                      return (
                        <circle
                          key={`dot-${b.dateKey}`}
                          cx={x}
                          cy={y}
                          r={hoveredIdx === idx ? 4.5 : 3}
                          strokeWidth={1.5}
                          className="pointer-events-none fill-[#C28228] dark:fill-amber-400 stroke-white dark:stroke-[#111827]"
                        />
                      );
                    })}
                  </>
                )}
              </svg>
            </div>
          )}
        </div>

        {/* Right: Active -> Contacted -> Converted Period Summary */}
        <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-[#EAE0C8] dark:border-slate-800 pt-4 lg:pt-0 lg:pl-5 space-y-2.5">
          <h4 className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
            {isBn ? 'সময়সীমার অগ্রগতি' : 'Period Recovery Flow'}
          </h4>

          <div className="grid grid-cols-3 lg:grid-cols-1 gap-2">
            {(
              [
                { status: 'active' as CartStatus, count: counts.active },
                { status: 'contacted' as CartStatus, count: counts.contacted },
                { status: 'converted' as CartStatus, count: counts.converted },
              ] as const
            ).map((step, i) => (
              <div
                key={step.status}
                className="flex flex-col lg:flex-row lg:items-center justify-between gap-1 px-3 py-2.5 rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: STATUS_PALETTE[step.status].dotColor }}
                  />
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                    {getStatusLabel(step.status, isBn)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 tabular-nums">
                  <span className="text-base font-black text-slate-900 dark:text-white">
                    {formatNumber(step.count, isBn)}
                  </span>
                  {i < 2 && (
                    <ArrowRight className="w-3 h-3 text-slate-400 hidden lg:inline shrink-0" />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * Main Component: AdminCartActivities
 * ========================================================================== */
interface AdminCartActivitiesProps {
  cartActivities: CartActivity[];
  products?: Product[];
  orders?: Order[];
  currentRole: UserRole;
  currentStaff?: StaffUser | null;
  onRefresh?: () => void;
  onUpdateStatus?: (
    cartId: string,
    status: CartStatus,
    extra?: {
      notes?: string;
      lastFollowUpBy?: string;
      lastFollowUpAt?: string;
      convertedByStaffId?: string;
      convertedByStaffName?: string;
      convertedByStaffRole?: string;
      [key: string]: any;
    }
  ) => void;
  onDeleteCart?: (cartId: string) => void;
  onConvertToOrder?: (cart: CartActivity) => void;
  onOpenOrder?: (orderId: string) => void;
}

export const AdminCartActivities: React.FC<AdminCartActivitiesProps> = ({
  cartActivities = [],
  products = [],
  orders = [],
  currentRole,
  currentStaff,
  onRefresh,
  onUpdateStatus,
  onDeleteCart,
  onConvertToOrder,
  onOpenOrder,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const [dateRange, setDateRange] = useState<DateRangePreset>('all');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CartStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'registered' | 'guest'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'highest_value' | 'most_items'>('newest');
  const [selectedCart, setSelectedCart] = useState<CartActivity | null>(null);
  const [expandedCartItems, setExpandedCartItems] = useState<Record<string, boolean>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>(() => new Date().toISOString());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // In-table status change confirmation state (Fix 12)
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    cart: CartActivity;
    nextStatus: CartStatus;
  } | null>(null);

  // Delete confirmation modal state (replaces window.confirm)
  const [pendingDeleteCart, setPendingDeleteCart] = useState<CartActivity | null>(null);

  // Modal state
  const [modalNote, setModalNote] = useState('');
  const [activeTemplate, setActiveTemplate] = useState<number>(1);
  const [recoveryMessage, setRecoveryMessage] = useState<string>('');
  const [recipientEmail, setRecipientEmail] = useState<string>('');
  const [emailSubject, setEmailSubject] = useState<string>('');

  // Keep lastRefreshedAt updated when stream updates
  useEffect(() => {
    setLastRefreshedAt(new Date().toISOString());
  }, [cartActivities]);

  // Keep selectedCart synced if cartActivities updates from parent
  useEffect(() => {
    if (!selectedCart) return;
    const fresh = (cartActivities || []).find((c) => c.id === selectedCart.id);
    if (fresh) setSelectedCart(fresh);
  }, [cartActivities, selectedCart?.id]);

  const showToast = (msg: string) => {
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(null), 3200);
  };

  const handleRefreshClick = () => {
    setIsRefreshing(true);
    if (onRefresh) onRefresh();
    setTimeout(() => {
      setIsRefreshing(false);
      setLastRefreshedAt(new Date().toISOString());
      showToast(isBn ? 'কার্ট কার্যক্রম হালনাগাদ করা হয়েছে।' : 'Cart activities refreshed.');
    }, 500);
  };

  // Only valid carts with 1+ items
  const validCartActivities = useMemo(() => {
    return (cartActivities || []).filter(
      (cart) =>
        cart &&
        Array.isArray(cart.items) &&
        cart.items.length > 0 &&
        (cart.totalItems === undefined || cart.totalItems > 0)
    );
  }, [cartActivities]);

  // Date-range scoped carts (scopes KPIs, all 3 charts, AND table)
  const dateScopedCarts = useMemo(() => {
    if (dateRange === 'all') return validCartActivities;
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

    return validCartActivities.filter((cart) => {
      const key = getDhakaDateKey(cart.updatedAt || cart.createdAt);
      if (!key) return false;
      if (startKey && key < startKey) return false;
      if (endKey && key > endKey) return false;
      return true;
    });
  }, [validCartActivities, dateRange, customFrom, customTo]);

  // Period metrics (uniformly scoped to selected date range)
  const periodCounts = useMemo<Record<CartStatus, number>>(() => {
    const counts: Record<CartStatus, number> = {
      active: 0,
      contacted: 0,
      converted: 0,
      abandoned: 0,
    };
    dateScopedCarts.forEach((c) => {
      if (c.status in counts) {
        counts[c.status] += 1;
      }
    });
    return counts;
  }, [dateScopedCarts]);

  const totalPeriodCarts = dateScopedCarts.length;
  const totalActiveCartValue = useMemo(
    () =>
      dateScopedCarts
        .filter((c) => c.status === 'active')
        .reduce((sum, c) => sum + (Number(c.totalAmount) || 0), 0),
    [dateScopedCarts]
  );
  const conversionRate =
    totalPeriodCarts > 0 ? Math.round((periodCounts.converted / totalPeriodCarts) * 100) : 0;

  // Table-level filters (status, search, visitor type) + sort
  const filteredCarts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const list = dateScopedCarts.filter((cart) => {
      const matchesSearch =
        !term ||
        (cart.customerName || '').toLowerCase().includes(term) ||
        (cart.customerEmail || '').toLowerCase().includes(term) ||
        (cart.customerPhone && cart.customerPhone.toLowerCase().includes(term)) ||
        (cart.customerLocation && cart.customerLocation.toLowerCase().includes(term)) ||
        cart.items.some(
          (item) =>
            (item.name || '').toLowerCase().includes(term) ||
            (item.sku && item.sku.toLowerCase().includes(term)) ||
            (item.category && item.category.toLowerCase().includes(term))
        );

      const matchesStatus = statusFilter === 'all' || cart.status === statusFilter;
      const matchesType = typeFilter === 'all' || cart.userType === typeFilter;
      return matchesSearch && matchesStatus && matchesType;
    });

    return list.sort((a, b) => {
      if (sortBy === 'highest_value') {
        return (Number(b.totalAmount) || 0) - (Number(a.totalAmount) || 0);
      }
      if (sortBy === 'most_items') {
        return getCartUnitCount(b) - getCartUnitCount(a);
      }
      const timeA = new Date(a.updatedAt || a.createdAt).getTime();
      const timeB = new Date(b.updatedAt || b.createdAt).getTime();
      return timeB - timeA;
    });
  }, [dateScopedCarts, searchTerm, statusFilter, typeFilter, sortBy]);

  const hasTableFilters = Boolean(searchTerm.trim() || statusFilter !== 'all' || typeFilter !== 'all');

  // Recovery message generator (Fix 4: customer first name only; Fix 5: zero internal hints inside message)
  const generateRecoveryMessage = (cart: CartActivity, templateIndex = 1): string => {
    const greetingName = extractCustomerFirstName(cart.customerName, isBn);
    const firstItem = cart.items[0]?.name || (isBn ? 'আপনার নির্বাচিত পণ্য' : 'your selected item');
    const otherCount = cart.items.length > 1 ? cart.items.length - 1 : 0;
    const totalStr = formatTaka(cart.totalAmount || 0, isBn);

    if (isBn) {
      const extraText = otherCount > 0 ? ` এবং আরও ${toBnDigits(otherCount)}টি পণ্য` : '';
      if (templateIndex === 1) {
        return `আসসালামু আলাইকুম ${greetingName},\n\nKenaX BD-এর পক্ষ থেকে শুভেচ্ছা। আপনার কার্টে "${firstItem}"${extraText} (মোট ${totalStr}) যুক্ত আছে।\n\nক্যাশ অন ডেলিভারিতে অর্ডারটি সম্পূর্ণ করতে কোনো সহায়তা লাগলে আমাদের জানান। ধন্যবাদ।`;
      }
      if (templateIndex === 2) {
        return `আসসালামু আলাইকুম ${greetingName},\n\nআপনার KenaX BD কার্টে থাকা "${firstItem}"${extraText} পণ্যের জন্য আজ বিশেষ ডেলিভারি সুবিধা চালু আছে।\n\nদ্রুত হোম ডেলিভারির জন্য আপনার ঠিকানা ও মোবাইল নম্বর পাঠিয়ে অর্ডার নিশ্চিত করুন।\n— KenaX BD সাপোর্ট`;
      }
      return `আসসালামু আলাইকুম ${greetingName},\n\nআপনার কার্টে থাকা "${firstItem}" পণ্যটির স্টক সীমিত। দ্রুত ডেলিভারি নিশ্চিত করতে এখনই অর্ডার সম্পূর্ণ করুন।\n\nসহায়তার জন্য রিপ্লাই করুন — KenaX BD`;
    }

    const extraText = otherCount > 0 ? ` and ${otherCount} more item${otherCount > 1 ? 's' : ''}` : '';
    if (templateIndex === 1) {
      return `Hello ${greetingName},\n\nGreetings from KenaX BD. We noticed you added "${firstItem}"${extraText} (Total ${totalStr}) to your cart.\n\nWould you like any assistance completing your order with Cash on Delivery? We are here to help.`;
    }
    if (templateIndex === 2) {
      return `Hello ${greetingName},\n\nA special delivery offer is active today for "${firstItem}"${extraText} in your KenaX BD cart.\n\nReply with your delivery address and phone number to confirm fast home delivery.\n— KenaX BD Support`;
    }
    return `Hello ${greetingName},\n\nStock is limited for "${firstItem}" in your KenaX BD cart. Complete your order now to secure fast delivery.\n\nReply anytime if you need help — KenaX BD`;
  };

  const handleOpenWhatsApp = (cart: CartActivity, customTextOrTemplate?: string | number) => {
    if (!cart.customerPhone) {
      showToast(isBn ? 'এই গ্রাহকের কোনো মোবাইল নম্বর পাওয়া যায়নি।' : 'No phone number found for this customer.');
      return;
    }
    const cleanPhone = cart.customerPhone.replace(/\D/g, '');
    const formattedPhone = cleanPhone.startsWith('880')
      ? cleanPhone
      : cleanPhone.startsWith('0')
      ? `88${cleanPhone}`
      : `880${cleanPhone}`;

    let textToSend = '';
    if (typeof customTextOrTemplate === 'string') {
      textToSend = customTextOrTemplate;
    } else if (typeof customTextOrTemplate === 'number') {
      textToSend = generateRecoveryMessage(cart, customTextOrTemplate);
    } else {
      textToSend = recoveryMessage || generateRecoveryMessage(cart, activeTemplate);
    }

    const url = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(textToSend)}`;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    if (onUpdateStatus && cart.status === 'active') {
      const nowIso = new Date().toISOString();
      const staffName = currentStaff?.name || 'Staff';
      onUpdateStatus(cart.id, 'contacted', {
        notes: `WhatsApp Follow-up initiated by ${staffName}`,
        lastFollowUpBy: staffName,
        lastFollowUpAt: nowIso,
      });
      if (selectedCart && selectedCart.id === cart.id) {
        setSelectedCart({
          ...selectedCart,
          status: 'contacted',
          notes: `WhatsApp Follow-up initiated by ${staffName}`,
          lastFollowUpBy: staffName,
          lastFollowUpAt: nowIso,
        });
      }
    }
    showToast(isBn ? 'হোয়াটসঅ্যাপ চ্যাট খোলা হয়েছে।' : 'WhatsApp chat opened.');
  };

  const handleSendEmail = (cart: CartActivity) => {
    const targetEmail = recipientEmail.trim() || cart.customerEmail?.trim();
    if (!targetEmail) {
      showToast(isBn ? 'গ্রাহকের ইমেইল ঠিকানা পাওয়া যায়নি।' : 'No email address found for this customer.');
      return;
    }
    const textToSend = recoveryMessage || generateRecoveryMessage(cart, activeTemplate);
    const subject = encodeURIComponent(
      emailSubject.trim() || (isBn ? 'KenaX BD — আপনার কার্টের পণ্য' : 'KenaX BD — Items in your cart')
    );
    const body = encodeURIComponent(textToSend);
    const mailtoUrl = `mailto:${encodeURIComponent(targetEmail)}?subject=${subject}&body=${body}`;

    const link = document.createElement('a');
    link.href = mailtoUrl;
    link.target = '_blank';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    if (onUpdateStatus && cart.status === 'active') {
      const nowIso = new Date().toISOString();
      const staffName = currentStaff?.name || 'Staff';
      onUpdateStatus(cart.id, 'contacted', {
        notes: `Recovery Email initiated by ${staffName} to ${targetEmail}`,
        lastFollowUpBy: staffName,
        lastFollowUpAt: nowIso,
      });
      if (selectedCart && selectedCart.id === cart.id) {
        setSelectedCart({
          ...selectedCart,
          status: 'contacted',
          notes: `Recovery Email initiated by ${staffName} to ${targetEmail}`,
          lastFollowUpBy: staffName,
          lastFollowUpAt: nowIso,
        });
      }
    }
    showToast(
      isBn
        ? `ইমেইল অ্যাপ চালু করা হয়েছে (${targetEmail})।`
        : `Email app launched (${targetEmail}).`
    );
  };

  const handleCopyRecoveryMessage = () => {
    if (!recoveryMessage) return;
    navigator.clipboard.writeText(recoveryMessage);
    showToast(isBn ? 'বার্তা কপি করা হয়েছে।' : 'Recovery message copied.');
  };

  const handleCopyCartSummary = (cart: CartActivity) => {
    const unitCount = getCartUnitCount(cart);
    const itemsText = cart.items
      .map(
        (it) =>
          `• ${it.name} (${isBn ? 'পরিমাণ' : 'Qty'}: ${formatNumber(it.quantity, isBn)}, ${
            isBn ? 'মূল্য' : 'Price'
          }: ${formatTaka(it.price, isBn)}${it.sku ? `, SKU: ${it.sku}` : ''})`
      )
      .join('\n');

    const summary = isBn
      ? `KenaX BD কার্ট সারাংশ\nগ্রাহক: ${cart.customerName}\nমোবাইল: ${cart.customerPhone || 'দেওয়া হয়নি'}\nইমেইল: ${cart.customerEmail || 'দেওয়া হয়নি'}\nমোট মূল্য: ${formatTaka(cart.totalAmount, true)} (${formatNumber(cart.items.length, true)}টি পণ্য · মোট ${formatNumber(unitCount, true)} ইউনিট)\nস্ট্যাটাস: ${getStatusLabel(cart.status, true)}\n\nপণ্য তালিকা:\n${itemsText}`
      : `KenaX BD Cart Summary\nCustomer: ${cart.customerName}\nPhone: ${cart.customerPhone || 'N/A'}\nEmail: ${cart.customerEmail || 'N/A'}\nTotal: ${formatTaka(cart.totalAmount, false)} (${cart.items.length} products · ${unitCount} units)\nStatus: ${getStatusLabel(cart.status, false)}\n\nProducts:\n${itemsText}`;

    navigator.clipboard.writeText(summary);
    setCopiedId(cart.id);
    showToast(isBn ? 'কার্ট সারাংশ কপি করা হয়েছে।' : 'Cart summary copied.');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleOpenModal = (cart: CartActivity) => {
    setSelectedCart(cart);
    setModalNote(cart.notes || '');
    setActiveTemplate(1);
    setRecoveryMessage(generateRecoveryMessage(cart, 1));
    setRecipientEmail(cart.customerEmail || '');
    const firstItem = cart.items[0]?.name || (isBn ? 'পণ্য' : 'items');
    setEmailSubject(
      isBn
        ? `KenaX BD — আপনার কার্টে থাকা "${firstItem}" সম্পর্কে সহায়তা`
        : `KenaX BD — Assistance regarding "${firstItem}" in your cart`
    );
  };

  const handleSelectTemplate = (templateIdx: number) => {
    setActiveTemplate(templateIdx);
    if (selectedCart) {
      setRecoveryMessage(generateRecoveryMessage(selectedCart, templateIdx));
    }
  };

  const handleSaveModalNote = () => {
    if (!selectedCart || !onUpdateStatus) return;
    const nowIso = new Date().toISOString();
    const staffName = currentStaff?.name || 'Staff';
    onUpdateStatus(selectedCart.id, selectedCart.status, {
      notes: modalNote,
      lastFollowUpBy: staffName,
      lastFollowUpAt: nowIso,
    });
    setSelectedCart({
      ...selectedCart,
      notes: modalNote,
      lastFollowUpBy: staffName,
      lastFollowUpAt: nowIso,
    });
    showToast(isBn ? 'ফলো-আপ নোট সংরক্ষণ করা হয়েছে।' : 'Follow-up note saved.');
  };

  const handleDirectConvertToOrder = (cart: CartActivity) => {
    if (!onConvertToOrder) return;
    const staffName = currentStaff?.name || 'Super Admin';
    const staffRole = currentStaff?.role || currentRole || 'super_admin';
    const nowIso = new Date().toISOString();
    const updatedCart: CartActivity = {
      ...cart,
      status: 'converted',
      convertedByStaffId: currentStaff?.id || 'staff-root',
      convertedByStaffName: staffName,
      convertedByStaffRole: staffRole,
      lastFollowUpBy: staffName,
      lastFollowUpAt: nowIso,
    };
    if (onUpdateStatus) {
      onUpdateStatus(cart.id, 'converted', {
        notes: `Converted to order by ${staffName} (${staffRole})`,
        lastFollowUpBy: staffName,
        lastFollowUpAt: nowIso,
        convertedByStaffId: currentStaff?.id || 'staff-root',
        convertedByStaffName: staffName,
        convertedByStaffRole: staffRole,
      });
    }
    onConvertToOrder(updatedCart);
    showToast(
      isBn
        ? `কার্ট সফলভাবে অর্ডারে রূপান্তরিত হয়েছে (${staffName})।`
        : `Cart converted to order by ${staffName}.`
    );
    if (selectedCart?.id === cart.id) {
      setSelectedCart(null);
    }
  };

  const confirmTableStatusChange = () => {
    if (!pendingStatusChange || !onUpdateStatus) {
      setPendingStatusChange(null);
      return;
    }
    const { cart, nextStatus } = pendingStatusChange;
    const nowIso = new Date().toISOString();
    const staffName = currentStaff?.name || 'Staff';
    onUpdateStatus(cart.id, nextStatus, {
      lastFollowUpBy: staffName,
      lastFollowUpAt: nowIso,
      convertedByStaffId: nextStatus === 'converted' ? currentStaff?.id || 'staff-root' : undefined,
      convertedByStaffName: nextStatus === 'converted' ? staffName : undefined,
      convertedByStaffRole:
        nextStatus === 'converted' ? currentStaff?.role || currentRole || 'super_admin' : undefined,
    });
    showToast(
      isBn
        ? `স্ট্যাটাস "${getStatusLabel(nextStatus, true)}" হিসেবে আপডেট করা হয়েছে।`
        : `Status updated to "${getStatusLabel(nextStatus, false)}".`
    );
    setPendingStatusChange(null);
  };

  const confirmDeleteSession = () => {
    if (!pendingDeleteCart || !onDeleteCart) {
      setPendingDeleteCart(null);
      return;
    }
    onDeleteCart(pendingDeleteCart.id);
    if (selectedCart?.id === pendingDeleteCart.id) {
      setSelectedCart(null);
    }
    showToast(isBn ? 'কার্ট সেশন মুছে ফেলা হয়েছে।' : 'Cart session deleted.');
    setPendingDeleteCart(null);
  };

  const renderStatusTextIndicator = (status: CartStatus) => {
    const pal = STATUS_PALETTE[status];
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-xs font-bold ${pal.textClass}`}
      >
        <span
          className="w-2 h-2 rounded-xs shrink-0"
          style={{ backgroundColor: pal.dotColor }}
        />
        <span>{getStatusLabel(status, isBn)}</span>
      </span>
    );
  };

  // Build per-cart follow-up history entries for Details modal (display only, strictly from existing data)
  const buildFollowUpHistory = (cart: CartActivity) => {
    const entries: Array<{
      id: string;
      kind: 'note' | 'recovery' | 'converted' | 'created';
      title: string;
      detail?: string;
      actor?: string;
      timestamp?: string;
    }> = [];

    if (cart.notes && cart.notes.trim()) {
      const lower = cart.notes.toLowerCase();
      const isRecoverySend =
        lower.includes('whatsapp follow-up') || lower.includes('recovery email');
      const isConversion = lower.includes('converted to order');
      entries.push({
        id: 'latest-note',
        kind: isConversion ? 'converted' : isRecoverySend ? 'recovery' : 'note',
        title: isConversion
          ? isBn
            ? 'অর্ডারে রূপান্তরিত'
            : 'Converted to order'
          : isRecoverySend
          ? isBn
            ? 'রিকভারি বার্তা পাঠানো হয়েছে'
            : 'Recovery message sent'
          : isBn
          ? 'সংরক্ষিত স্টাফ নোট'
          : 'Saved staff note',
        detail: cart.notes,
        actor: cart.lastFollowUpBy,
        timestamp: cart.lastFollowUpAt || cart.updatedAt,
      });
    } else if (cart.lastFollowUpBy || cart.lastFollowUpAt) {
      entries.push({
        id: 'last-followup',
        kind: 'note',
        title: isBn ? 'সর্বশেষ ফলো-আপ' : 'Last follow-up',
        actor: cart.lastFollowUpBy,
        timestamp: cart.lastFollowUpAt,
      });
    }

    if (
      cart.status === 'converted' &&
      cart.convertedByStaffName &&
      !(cart.notes || '').toLowerCase().includes('converted to order')
    ) {
      entries.push({
        id: 'conversion-record',
        kind: 'converted',
        title: isBn ? 'অর্ডারে রূপান্তরিত' : 'Converted to order',
        actor: cart.convertedByStaffName,
        timestamp: cart.lastFollowUpAt || cart.updatedAt,
      });
    }

    entries.push({
      id: 'cart-created',
      kind: 'created',
      title: isBn ? 'কার্ট সেশন শুরু হয়েছে' : 'Cart session created',
      timestamp: cart.createdAt,
    });

    return entries;
  };

  const convertCtaLabel = isBn ? 'অর্ডার তৈরি করুন' : 'Convert to Order';
  const abandonedRuleLabel = isBn ? 'ম্যানুয়ালি চিহ্নিত' : 'Marked manually';

  const dateRangeOptions: Array<{ id: DateRangePreset; label: string }> = [
    { id: 'all', label: isBn ? 'সব সময়' : 'All time' },
    { id: 'today', label: isBn ? 'আজ' : 'Today' },
    { id: '7d', label: isBn ? '৭ দিন' : '7 days' },
    { id: '30d', label: isBn ? '৩০ দিন' : '30 days' },
    { id: 'custom', label: isBn ? 'কাস্টম' : 'Custom' },
  ];

  const selectedModalOrderId = selectedCart ? extractConvertedOrderId(selectedCart) : null;

  return (
    <div className="min-w-0 space-y-5 overflow-x-clip">
      {/* Toast Notification */}
      {successToast && (
        <div className="fixed bottom-5 right-4 sm:right-6 z-50 max-w-[calc(100vw-2rem)] bg-[#0F766E] text-white text-xs font-bold px-4 py-3 rounded-xl shadow-lg flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span className="break-words">{successToast}</span>
        </div>
      )}

      {/* Header Bar (Fix 10: drops "& Live Sessions", shows honest "Last updated", removes "Role:" chip) */}
      <div className="bg-[#FFF9EC] dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-[#EAE0C8] dark:border-slate-800 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-[#0F766E] text-white rounded-xl shrink-0">
              <ShoppingCart className="w-5 h-5" />
            </div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight truncate">
              {isBn ? 'কার্ট কার্যক্রম' : 'Cart Activities'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
              {isBn ? 'সর্বশেষ হালনাগাদ:' : 'Last updated:'}{' '}
              {formatFullDateTime(lastRefreshedAt, isBn)}
            </span>
            <button
              type="button"
              onClick={handleRefreshClick}
              disabled={isRefreshing}
              className="px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isBn ? 'রিফ্রেশ' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Date-Range Filter Bar (scopes KPIs, all 3 charts, and table) */}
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

      {/* Fix 13: Clear scope indicator whenever table filters are active so KPI/chart totals never look contradictory */}
      {hasTableFilters && (
        <div className="px-3.5 py-2 rounded-xl bg-[#FFF9EC] dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            {isBn
              ? `নিচের সারণিতে ফিল্টার চালু আছে (${formatNumber(filteredCarts.length, true)} / ${formatNumber(totalPeriodCarts, true)}টি) · উপরের সূচক ও চার্ট নির্বাচিত সময়সীমার মোট হিসাব দেখাচ্ছে`
              : `Table filtered (${filteredCarts.length} of ${totalPeriodCarts}) · KPIs and charts reflect overall totals for the selected date range`}
          </span>
          <button
            type="button"
            onClick={() => {
              setSearchTerm('');
              setStatusFilter('all');
              setTypeFilter('all');
            }}
            className="text-[#0F766E] dark:text-teal-400 font-bold hover:underline cursor-pointer shrink-0"
          >
            {isBn ? 'সব ফিল্টার মুছুন' : 'Clear table filters'}
          </button>
        </div>
      )}

      {/* 5 KPI Cards (ZERO subtitles, unified status vocabulary, exact abandoned rule tag) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        {/* 1. Active */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400 truncate">
              {getStatusLabel('active', isBn)}
            </span>
            <span
              className="w-2.5 h-2.5 rounded-xs shrink-0"
              style={{ backgroundColor: STATUS_PALETTE.active.dotColor }}
            />
          </div>
          <p className="text-2xl font-black text-emerald-800 dark:text-emerald-300 mt-2 tabular-nums">
            {formatNumber(periodCounts.active, isBn)}
          </p>
        </div>

        {/* 2. Total Value in Active Carts (Fix 10: honest label) */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 min-w-0">
          <span className="text-xs font-bold text-slate-600 dark:text-slate-400 block truncate">
            {isBn ? 'কার্টে থাকা পণ্যের মোট মূল্য' : 'Total Value in Carts'}
          </span>
          <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-2 tabular-nums truncate">
            {formatTaka(totalActiveCartValue, isBn)}
          </p>
        </div>

        {/* 3. Contacted (Fix 8: same word as filter/donut/dropdown) */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400 truncate">
              {getStatusLabel('contacted', isBn)}
            </span>
            <PhoneCall className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
          </div>
          <p className="text-2xl font-black text-[#0F766E] dark:text-teal-400 mt-2 tabular-nums">
            {formatNumber(periodCounts.contacted, isBn)}
          </p>
        </div>

        {/* 4. Converted */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400 truncate">
              {getStatusLabel('converted', isBn)}
            </span>
            <CheckCircle className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 shrink-0" />
          </div>
          <div className="flex items-baseline gap-2 mt-2 flex-wrap tabular-nums">
            <p className="text-2xl font-black text-slate-800 dark:text-slate-100">
              {formatNumber(periodCounts.converted, isBn)}
            </p>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              {isBn ? `${toBnDigits(conversionRate)}%` : `${conversionRate}%`}
            </span>
          </div>
        </div>

        {/* 5. Abandoned (with verified rule label: "ম্যানুয়ালি চিহ্নিত") */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 col-span-2 lg:col-span-1 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400 truncate">
              {getStatusLabel('abandoned', isBn)}
            </span>
            <span className="text-[10px] font-semibold text-amber-800 dark:text-amber-300 shrink-0">
              {abandonedRuleLabel}
            </span>
          </div>
          <p className="text-2xl font-black text-amber-800 dark:text-amber-300 mt-2 tabular-nums">
            {formatNumber(periodCounts.abandoned, isBn)}
          </p>
        </div>
      </div>

      {/* Charts Row 1: C1 Status Split Donut + C2 Top 5 Most Carted Products */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <CartStatusDonutCard
          counts={periodCounts}
          activeFilter={statusFilter}
          onSelectStatus={(st) => setStatusFilter((prev) => (prev === st ? 'all' : st))}
          isBn={isBn}
        />

        <TopCartedProductsCard carts={dateScopedCarts} isBn={isBn} />
      </div>

      {/* Chart Row 2: C3 Daily Carts & Abandoned Value Trend + Active -> Contacted -> Converted Summary */}
      <DailyCartTrendCard
        carts={dateScopedCarts}
        dateRange={dateRange}
        customFrom={customFrom}
        customTo={customTo}
        counts={periodCounts}
        isBn={isBn}
      />

      {/* Filter & Search Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-[#EAE0C8] dark:border-slate-800 flex flex-col gap-3">
        {/* Status Filter Buttons (exact same order & vocabulary everywhere) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 border ${
              statusFilter === 'all'
                ? 'bg-[#0F766E] text-white border-[#0F766E]'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-[#EAE0C8] dark:border-slate-700 hover:bg-[#FFF9EC] dark:hover:bg-slate-700'
            }`}
          >
            <span>{isBn ? 'সব কার্ট' : 'All Carts'}</span>
            <span className="tabular-nums opacity-85">({formatNumber(totalPeriodCarts, isBn)})</span>
          </button>

          {STATUS_ORDER.map((st) => {
            const isSelected = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 border ${
                  isSelected
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-[#EAE0C8] dark:border-slate-700 hover:bg-[#FFF9EC] dark:hover:bg-slate-700'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-xs shrink-0"
                  style={{ backgroundColor: isSelected ? '#FFFFFF' : STATUS_PALETTE[st].dotColor }}
                />
                <span>{getStatusLabel(st, isBn)}</span>
                <span className="tabular-nums opacity-85">
                  ({formatNumber(periodCounts[st], isBn)})
                </span>
              </button>
            );
          })}
        </div>

        {/* Search & Secondary Dropdowns (Fix 14: concise, untruncated placeholder) */}
        <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center justify-between">
          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder={isBn ? 'নাম, ফোন, SKU বা পণ্য খুঁজুন' : 'Search name, phone, SKU or product'}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-8 py-2 text-xs rounded-xl border border-[#EAE0C8] dark:border-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E] bg-[#FFF9EC]/50 dark:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 text-slate-900 dark:text-white transition-colors"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 md:flex items-center gap-2 w-full md:w-auto">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | 'registered' | 'guest')}
              aria-label={isBn ? 'ভিজিটরের ধরন' : 'Visitor type'}
              className="px-3 py-2 text-xs rounded-xl border border-[#EAE0C8] dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-[#0F766E] min-w-0"
            >
              <option value="all">{isBn ? 'সব গ্রাহক ও অতিথি' : 'All Visitors & Customers'}</option>
              <option value="registered">{isBn ? 'নিবন্ধিত গ্রাহক' : 'Registered Customers'}</option>
              <option value="guest">{isBn ? 'অতিথি ভিজিটর' : 'Guest Visitors'}</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'newest' | 'highest_value' | 'most_items')
              }
              aria-label={isBn ? 'সাজানোর ক্রম' : 'Sort by'}
              className="px-3 py-2 text-xs rounded-xl border border-[#EAE0C8] dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-[#0F766E] min-w-0"
            >
              <option value="newest">{isBn ? 'সর্বশেষ কার্যক্রম আগে' : 'Sort: Newest Activity'}</option>
              <option value="highest_value">{isBn ? 'সর্বোচ্চ কার্ট মূল্য' : 'Sort: Highest Value'}</option>
              <option value="most_items">{isBn ? 'সর্বোচ্চ পণ্য-ইউনিট' : 'Sort: Most Units'}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Table (Desktop) + Cards (Mobile) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
        {filteredCarts.length === 0 ? (
          <div className="p-10 text-center">
            <div className="w-14 h-14 bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-400 rounded-2xl flex items-center justify-center mx-auto mb-3 border border-[#EAE0C8] dark:border-slate-700">
              <ShoppingCart className="w-7 h-7" />
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {isBn ? 'কোনো কার্ট কার্যক্রম পাওয়া যায়নি' : 'No Cart Activities Found'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
              {hasTableFilters || dateRange !== 'all'
                ? isBn
                  ? 'নির্বাচিত ফিল্টার বা সময়সীমায় কোনো কার্ট সেশন মেলেনি।'
                  : 'No cart sessions match the selected filters or date range.'
                : isBn
                ? 'গ্রাহকরা ওয়েবসাইটে কার্টে পণ্য যোগ করলে এখানে তালিকাভুক্ত হবে।'
                : 'When customers add items to their cart, sessions will appear here.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-700 text-[11px] font-extrabold text-slate-700 dark:text-slate-300">
                    <th className="py-3 px-4">{isBn ? 'গ্রাহক' : 'Customer'}</th>
                    <th className="py-3 px-4">{isBn ? 'কার্টের পণ্য' : 'Products in Cart'}</th>
                    <th className="py-3 px-4">{isBn ? 'মোট মূল্য' : 'Total'}</th>
                    <th className="py-3 px-4">{isBn ? 'কার্টের বয়স' : 'Cart Age'}</th>
                    <th className="py-3 px-4">{isBn ? 'সর্বশেষ কার্যক্রম' : 'Last Activity'}</th>
                    <th className="py-3 px-4">{isBn ? 'স্ট্যাটাস' : 'Status'}</th>
                    <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs text-slate-700 dark:text-slate-300">
                  {filteredCarts.map((cart) => {
                    const isExpanded = Boolean(expandedCartItems[cart.id]);
                    const itemsToShow = isExpanded ? cart.items : cart.items.slice(0, 2);
                    const hasMoreItems = cart.items.length > 2;
                    const unitCount = getCartUnitCount(cart);
                    const linkedOrderId = extractConvertedOrderId(cart);
                    const linkedOrder = linkedOrderId
                      ? resolveOrderByAnyId(orders, linkedOrderId)
                      : null;
                    const linkedOrderRealTotal = linkedOrder
                      ? computeOrderFinancials(linkedOrder).totalAmount
                      : null;
                    const hasOrderValueDiff =
                      linkedOrderRealTotal !== null &&
                      Math.round(Number(cart.totalAmount || 0)) !==
                        Math.round(linkedOrderRealTotal);

                    return (
                      <tr
                        key={cart.id}
                        className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        {/* Customer (masked phone only, no tel: link, no email in list) */}
                        <td className="py-3.5 px-4 align-top min-w-[190px]">
                          <div className="flex items-start gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-[#0F766E] dark:text-teal-400 flex items-center justify-center font-black text-xs shrink-0 mt-0.5">
                              {(cart.customerName || '?').charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="font-extrabold text-slate-900 dark:text-white text-xs truncate max-w-[155px]" title={cart.customerName}>
                                {cart.customerName}
                              </div>
                              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                {cart.userType === 'registered'
                                  ? isBn
                                    ? 'নিবন্ধিত গ্রাহক'
                                    : 'Registered'
                                  : isBn
                                  ? 'অতিথি'
                                  : 'Guest'}
                              </div>
                              <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                                {cart.customerPhone
                                  ? maskPhoneForList(cart.customerPhone, isBn)
                                  : isBn
                                  ? 'নম্বর নেই'
                                  : 'No phone'}
                              </div>
                              {cart.customerLocation && (
                                <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate max-w-[165px]">
                                  {cart.customerLocation}
                                </div>
                              )}
                              {cart.notes && (
                                <div
                                  className="text-[10.5px] text-amber-800 dark:text-amber-300 truncate max-w-[175px]"
                                  title={cart.notes}
                                >
                                  {isBn ? 'নোট:' : 'Note:'} {cart.notes}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Products in Cart (product name appears ONCE, no Source link, resilient thumbnail) */}
                        <td className="py-3.5 px-4 align-top min-w-[240px] max-w-[310px]">
                          <div className="space-y-2">
                            {itemsToShow.map((item, idx) => (
                              <div
                                key={`${item.productId || idx}-${idx}`}
                                className="flex items-center gap-2.5 min-w-0"
                              >
                                <CartActivityProductImage
                                  item={item}
                                  products={products}
                                  sizeClassName="w-9 h-9 rounded-lg"
                                />
                                <div className="min-w-0 flex-1">
                                  <p
                                    className="font-bold text-slate-900 dark:text-white truncate text-xs"
                                    title={item.name}
                                  >
                                    {item.name}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                    <span className="font-bold text-slate-800 dark:text-slate-200">
                                      {formatTaka(item.price, isBn)}
                                    </span>
                                    <span>·</span>
                                    <span>
                                      {formatNumber(item.quantity, isBn)}{' '}
                                      {isBn ? 'ইউনিট' : item.quantity === 1 ? 'unit' : 'units'}
                                    </span>
                                    {item.sku && (
                                      <>
                                        <span>·</span>
                                        <span className="font-mono text-[10px]">{item.sku}</span>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ))}

                            {hasMoreItems && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedCartItems((prev) => ({
                                    ...prev,
                                    [cart.id]: !prev[cart.id],
                                  }))
                                }
                                className="text-[11px] font-bold text-[#0F766E] dark:text-teal-400 hover:underline flex items-center gap-1 cursor-pointer"
                              >
                                {isExpanded ? (
                                  <>
                                    <ChevronUp className="w-3.5 h-3.5" />
                                    <span>{isBn ? 'কম দেখুন' : 'Show fewer'}</span>
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="w-3.5 h-3.5" />
                                    <span>
                                      {isBn
                                        ? `আরও ${formatNumber(cart.items.length - 2, true)}টি পণ্য দেখুন`
                                        : `+${cart.items.length - 2} more products`}
                                    </span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </td>

                        {/* Total Amount & Distinct Products vs Units (Fix 2 & Fix 3) */}
                        <td className="py-3.5 px-4 align-top whitespace-nowrap tabular-nums">
                          <div className="text-sm font-black text-slate-900 dark:text-white">
                            {formatTaka(cart.totalAmount, isBn)}
                          </div>
                          {linkedOrder && linkedOrderRealTotal !== null && (
                            <div
                              className={`mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-bold border ${
                                hasOrderValueDiff
                                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                                  : 'bg-teal-50 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800 text-[#0F766E] dark:text-teal-300'
                              }`}
                              title={
                                hasOrderValueDiff
                                  ? isBn
                                    ? `কার্টের মোট মূল্য ও প্রকৃত অর্ডারের মূল্য ভিন্ন (পার্থক্য ${formatTaka(Math.abs(cart.totalAmount - linkedOrderRealTotal), true)})`
                                    : `Cart value differs from actual order total (diff ${formatTaka(Math.abs(cart.totalAmount - linkedOrderRealTotal), false)})`
                                  : isBn
                                  ? 'প্রকৃত অর্ডারের মোট মূল্য'
                                  : 'Actual linked order total'
                              }
                            >
                              {hasOrderValueDiff
                                ? isBn
                                  ? `কার্ট ${formatTaka(cart.totalAmount, true)} → অর্ডার ${formatTaka(linkedOrderRealTotal, true)}`
                                  : `Cart ${formatTaka(cart.totalAmount, false)} → Order ${formatTaka(linkedOrderRealTotal, false)}`
                                : isBn
                                ? `অর্ডার ${formatTaka(linkedOrderRealTotal, true)}`
                                : `Order ${formatTaka(linkedOrderRealTotal, false)}`}
                            </div>
                          )}
                          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                            {isBn
                              ? `${formatNumber(cart.items.length, true)}টি পণ্য · ${formatNumber(unitCount, true)} ইউনিট`
                              : `${cart.items.length} ${cart.items.length === 1 ? 'product' : 'products'} · ${unitCount} ${unitCount === 1 ? 'unit' : 'units'}`}
                          </div>
                        </td>

                        {/* Cart Age (New Column: created date + age) */}
                        <td className="py-3.5 px-4 align-top whitespace-nowrap tabular-nums">
                          <div className="font-bold text-xs text-slate-900 dark:text-white">
                            {formatDurationAge(cart.createdAt, isBn)}
                          </div>
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {formatFullDateTime(cart.createdAt, isBn)}
                          </div>
                        </td>

                        {/* Last Activity (Fix 11: full date + time alongside relative time) */}
                        <td className="py-3.5 px-4 align-top whitespace-nowrap tabular-nums">
                          <div className="flex items-center gap-1 font-bold text-xs text-slate-900 dark:text-white">
                            <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>{formatRelativeTime(cart.updatedAt || cart.createdAt, isBn)}</span>
                          </div>
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {formatFullDateTime(cart.updatedAt || cart.createdAt, isBn)}
                          </div>
                        </td>

                        {/* Status (ONE clean status display + dropdown with confirmation, plus Converted order link if stored) */}
                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <div className="space-y-1.5">
                            {renderStatusTextIndicator(cart.status)}

                            {onUpdateStatus && (
                              <select
                                value={cart.status}
                                aria-label={isBn ? 'স্ট্যাটাস পরিবর্তন করুন' : 'Change status'}
                                onChange={(e) => {
                                  const next = e.target.value as CartStatus;
                                  if (next !== cart.status) {
                                    setPendingStatusChange({ cart, nextStatus: next });
                                  }
                                }}
                                className="block text-[11px] font-bold px-2 py-1 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                              >
                                {STATUS_ORDER.map((st) => (
                                  <option key={st} value={st}>
                                    {getStatusLabel(st, isBn)}
                                  </option>
                                ))}
                              </select>
                            )}

                            {cart.status === 'converted' && linkedOrderId && (
                              linkedOrder ? (
                                onOpenOrder ? (
                                  <button
                                    type="button"
                                    onClick={() => onOpenOrder(linkedOrder.id)}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                                  >
                                    <span>
                                      {isBn ? `অর্ডার #${linkedOrder.id}` : `Order #${linkedOrder.id}`}
                                    </span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-[#0F766E] dark:text-teal-400">
                                    #{linkedOrder.id}
                                  </span>
                                )
                              ) : (
                                <span
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-300 text-amber-900 text-[10.5px] font-bold"
                                  title={
                                    isBn
                                      ? `অর্ডার #${linkedOrderId} অর্ডার তালিকায় পাওয়া যাচ্ছে না`
                                      : `Order #${linkedOrderId} not found in Orders`
                                  }
                                >
                                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                  <span className="font-mono">#{linkedOrderId}</span>
                                  <span>{isBn ? 'পাওয়া যাচ্ছে না' : 'Not found'}</span>
                                </span>
                              )
                            )}
                          </div>
                        </td>

                        {/* Direct Actions */}
                        <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenModal(cart)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white font-bold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                              title={isBn ? 'বিস্তারিত দেখুন' : 'View details'}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>{isBn ? 'বিস্তারিত' : 'Details'}</span>
                            </button>

                            {cart.customerPhone && (
                              <button
                                type="button"
                                onClick={() => handleOpenWhatsApp(cart, 1)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 font-bold text-[11px] flex items-center gap-1 transition-colors cursor-pointer border border-emerald-200 dark:border-emerald-800"
                                title={isBn ? 'হোয়াটসঅ্যাপ পাঠান' : 'Send WhatsApp'}
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span className="hidden xl:inline">
                                  {isBn ? 'হোয়াটসঅ্যাপ' : 'WhatsApp'}
                                </span>
                              </button>
                            )}

                            {onConvertToOrder && cart.status !== 'converted' && (
                              <button
                                type="button"
                                onClick={() => handleDirectConvertToOrder(cart)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#F2A007] hover:bg-[#D98E06] text-slate-950 font-extrabold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                                title={convertCtaLabel}
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>{convertCtaLabel}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleCopyCartSummary(cart)}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer border border-slate-200 dark:border-slate-700"
                              title={isBn ? 'সারাংশ কপি করুন' : 'Copy Summary'}
                              aria-label={isBn ? 'সারাংশ কপি করুন' : 'Copy Summary'}
                            >
                              {copiedId === cart.id ? (
                                <Check className="w-3.5 h-3.5 text-[#0F766E]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {onDeleteCart && (
                              <button
                                type="button"
                                onClick={() => setPendingDeleteCart(cart)}
                                className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-400 hover:text-[#BE123C] transition-colors cursor-pointer"
                                title={isBn ? 'সেশন মুছুন' : 'Delete Session'}
                                aria-label={isBn ? 'সেশন মুছুন' : 'Delete Session'}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Responsive Card View (< md, zero horizontal overflow at 360px) */}
            <div className="block md:hidden divide-y divide-[#EAE0C8] dark:divide-slate-800">
              {filteredCarts.map((cart) => {
                const isExpanded = Boolean(expandedCartItems[cart.id]);
                const itemsToShow = isExpanded ? cart.items : cart.items.slice(0, 2);
                const hasMoreItems = cart.items.length > 2;
                const unitCount = getCartUnitCount(cart);
                const linkedOrderId = extractConvertedOrderId(cart);
                const linkedOrder = linkedOrderId
                  ? resolveOrderByAnyId(orders, linkedOrderId)
                  : null;
                const linkedOrderRealTotal = linkedOrder
                  ? computeOrderFinancials(linkedOrder).totalAmount
                  : null;
                const hasOrderValueDiff =
                  linkedOrderRealTotal !== null &&
                  Math.round(Number(cart.totalAmount || 0)) !==
                    Math.round(linkedOrderRealTotal);

                return (
                  <div key={cart.id} className="p-4 space-y-3 bg-white dark:bg-slate-900">
                    {/* Customer Header + Total */}
                    <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-[#0F766E] dark:text-teal-400 flex items-center justify-center font-black text-xs shrink-0">
                          {(cart.customerName || '?').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="font-extrabold text-slate-900 dark:text-white text-xs truncate">
                            {cart.customerName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {cart.userType === 'registered'
                              ? isBn
                                ? 'নিবন্ধিত'
                                : 'Registered'
                              : isBn
                              ? 'অতিথি'
                              : 'Guest'}
                            {cart.customerPhone
                              ? ` · ${maskPhoneForList(cart.customerPhone, isBn)}`
                              : ''}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-sm font-black text-slate-900 dark:text-white">
                          {formatTaka(cart.totalAmount, isBn)}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          {isBn
                            ? `${formatNumber(cart.items.length, true)}টি পণ্য · ${formatNumber(unitCount, true)} ইউনিট`
                            : `${cart.items.length}p · ${unitCount}u`}
                        </div>
                      </div>
                    </div>

                    {linkedOrder && linkedOrderRealTotal !== null && (
                      <div
                        className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold tabular-nums flex items-center justify-between gap-2 ${
                          hasOrderValueDiff
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                            : 'bg-teal-50 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800 text-[#0F766E] dark:text-teal-300'
                        }`}
                      >
                        <span>
                          {hasOrderValueDiff
                            ? isBn
                              ? `কার্ট ${formatTaka(cart.totalAmount, true)} → অর্ডার ${formatTaka(linkedOrderRealTotal, true)}`
                              : `Cart ${formatTaka(cart.totalAmount, false)} → Order ${formatTaka(linkedOrderRealTotal, false)}`
                            : isBn
                            ? `অর্ডার মূল্য: ${formatTaka(linkedOrderRealTotal, true)}`
                            : `Order Total: ${formatTaka(linkedOrderRealTotal, false)}`}
                        </span>
                        <span className="font-mono text-[10.5px]">#{linkedOrder.id}</span>
                      </div>
                    )}

                    {/* Labelled Age & Last Activity (Full date + time) */}
                    <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums bg-[#FFF9EC]/60 dark:bg-slate-800/60 p-2.5 rounded-xl border border-[#EAE0C8]/80 dark:border-slate-700">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">
                          {isBn ? 'কার্টের বয়স' : 'Cart Age'}
                        </span>
                        <span className="font-bold text-slate-900 dark:text-white block">
                          {formatDurationAge(cart.createdAt, isBn)}
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate">
                          {formatFullDateTime(cart.createdAt, isBn)}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">
                          {isBn ? 'সর্বশেষ কার্যক্রম' : 'Last Activity'}
                        </span>
                        <span className="font-bold text-slate-900 dark:text-white block">
                          {formatRelativeTime(cart.updatedAt || cart.createdAt, isBn)}
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate">
                          {formatFullDateTime(cart.updatedAt || cart.createdAt, isBn)}
                        </span>
                      </div>
                    </div>

                    {/* Products List */}
                    <div className="space-y-2">
                      {itemsToShow.map((item, idx) => (
                        <div
                          key={`${item.productId || idx}-${idx}`}
                          className="flex items-center gap-2.5 min-w-0"
                        >
                          <CartActivityProductImage
                            item={item}
                            products={products}
                            sizeClassName="w-10 h-10 rounded-lg"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-slate-900 dark:text-white text-xs truncate">
                              {item.name}
                            </p>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              <span className="font-bold text-slate-800 dark:text-slate-200">
                                {formatTaka(item.price, isBn)}
                              </span>{' '}
                              · {formatNumber(item.quantity, isBn)}{' '}
                              {isBn ? 'ইউনিট' : item.quantity === 1 ? 'unit' : 'units'}
                              {item.sku ? ` · ${item.sku}` : ''}
                            </div>
                          </div>
                        </div>
                      ))}

                      {hasMoreItems && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCartItems((prev) => ({ ...prev, [cart.id]: !prev[cart.id] }))
                          }
                          className="text-[11px] font-bold text-[#0F766E] dark:text-teal-400 flex items-center gap-1 cursor-pointer"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp className="w-3.5 h-3.5" />
                              <span>{isBn ? 'কম দেখুন' : 'Show fewer'}</span>
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3.5 h-3.5" />
                              <span>
                                {isBn
                                  ? `আরও ${formatNumber(cart.items.length - 2, true)}টি পণ্য দেখুন`
                                  : `+${cart.items.length - 2} more products`}
                              </span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {/* Status + Converted Order Link */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        {renderStatusTextIndicator(cart.status)}
                        {cart.status === 'converted' && linkedOrderId && (
                          linkedOrder ? (
                            onOpenOrder ? (
                              <button
                                type="button"
                                onClick={() => onOpenOrder(linkedOrder.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E] dark:text-teal-400 underline cursor-pointer"
                              >
                                #{linkedOrder.id}
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            ) : (
                              <span className="text-[11px] font-mono font-bold text-[#0F766E] dark:text-teal-400">
                                #{linkedOrder.id}
                              </span>
                            )
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 border border-amber-300 text-amber-900 text-[10.5px] font-bold">
                              <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                              <span className="font-mono">#{linkedOrderId}</span>
                              <span>{isBn ? 'পাওয়া যাচ্ছে না' : 'Not found'}</span>
                            </span>
                          )
                        )}
                      </div>

                      {onUpdateStatus && (
                        <select
                          value={cart.status}
                          aria-label={isBn ? 'স্ট্যাটাস পরিবর্তন করুন' : 'Change status'}
                          onChange={(e) => {
                            const next = e.target.value as CartStatus;
                            if (next !== cart.status) {
                              setPendingStatusChange({ cart, nextStatus: next });
                            }
                          }}
                          className="text-[11px] font-bold px-2 py-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          {STATUS_ORDER.map((st) => (
                            <option key={st} value={st}>
                              {getStatusLabel(st, isBn)}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {/* Mobile Actions Row */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenModal(cart)}
                        className="flex-1 min-w-[92px] py-2 px-2.5 rounded-xl bg-[#0F766E] text-white font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isBn ? 'বিস্তারিত' : 'Details'}</span>
                      </button>

                      {cart.customerPhone && (
                        <button
                          type="button"
                          onClick={() => handleOpenWhatsApp(cart, 1)}
                          className="py-2 px-2.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>{isBn ? 'হোয়াটসঅ্যাপ' : 'WhatsApp'}</span>
                        </button>
                      )}

                      {onConvertToOrder && cart.status !== 'converted' && (
                        <button
                          type="button"
                          onClick={() => handleDirectConvertToOrder(cart)}
                          className="flex-1 min-w-[115px] py-2 px-2.5 rounded-xl bg-[#F2A007] text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{convertCtaLabel}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleCopyCartSummary(cart)}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                        aria-label={isBn ? 'সারাংশ কপি করুন' : 'Copy Summary'}
                      >
                        {copiedId === cart.id ? (
                          <Check className="w-4 h-4 text-[#0F766E]" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>

                      {onDeleteCart && (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteCart(cart)}
                          className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-[#BE123C] border border-rose-200 dark:border-rose-900 cursor-pointer"
                          aria-label={isBn ? 'সেশন মুছুন' : 'Delete Session'}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* =====================================================================
       * In-Table Status Change Confirmation Modal (Fix 12)
       * =================================================================== */}
      {pendingStatusChange && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 p-5 shadow-2xl space-y-4">
            <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
              {isBn ? 'স্ট্যাটাস পরিবর্তন নিশ্চিত করুন' : 'Confirm Status Change'}
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {isBn
                ? `"${pendingStatusChange.cart.customerName}"-এর কার্ট স্ট্যাটাস "${getStatusLabel(
                    pendingStatusChange.cart.status,
                    true
                  )}" থেকে "${getStatusLabel(
                    pendingStatusChange.nextStatus,
                    true
                  )}"-এ পরিবর্তন করবেন?`
                : `Change cart status for "${pendingStatusChange.cart.customerName}" from "${getStatusLabel(
                    pendingStatusChange.cart.status,
                    false
                  )}" to "${getStatusLabel(pendingStatusChange.nextStatus, false)}"?`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingStatusChange(null)}
                className="px-4 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={confirmTableStatusChange}
                className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold cursor-pointer"
              >
                {isBn ? 'নিশ্চিত করুন' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
       * Delete Cart Session Confirmation Modal (Muted Red for Delete Only)
       * =================================================================== */}
      {pendingDeleteCart && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-[#BE123C] flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                  {isBn ? 'কার্ট সেশন মুছে ফেলবেন?' : 'Delete cart session?'}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {isBn
                    ? `"${pendingDeleteCart.customerName}"-এর এই কার্ট সেশনটি স্থায়ীভাবে মুছে ফেলা হবে।`
                    : `The cart session for "${pendingDeleteCart.customerName}" will be permanently removed.`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteCart(null)}
                className="px-4 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={confirmDeleteSession}
                className="px-4 py-2 rounded-xl bg-[#BE123C] hover:bg-[#9F1239] text-white text-xs font-bold cursor-pointer"
              >
                {isBn ? 'মুছে ফেলুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
       * Cart Details Modal (100% Bangla in BN mode, zero subtitles, phone-friendly)
       * =================================================================== */}
      {selectedCart && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl max-w-2xl w-full border border-[#EAE0C8] dark:border-slate-700 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            {/* Modal Header (ONE status indicator only, no redundant badge+status line) */}
            <div className="p-4 sm:p-5 border-b border-[#EAE0C8] dark:border-slate-800 flex items-center justify-between gap-3 bg-[#FFF9EC] dark:bg-slate-900">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-xl bg-[#0F766E] text-white shrink-0">
                  <ShoppingCart className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                      {selectedCart.customerName}
                    </h3>
                    {renderStatusTextIndicator(selectedCart.status)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate mt-0.5">
                    {isBn ? 'সেশন:' : 'Session:'} {selectedCart.id}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCart(null)}
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="p-4 sm:p-6 overflow-y-auto space-y-5">
              {/* Customer Information (Full phone & email visible ONLY inside Details; labelled cart age & counts) */}
              <div className="bg-[#FFF9EC]/60 dark:bg-slate-800/50 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-[#0F766E] dark:text-teal-400">
                    {isBn ? 'গ্রাহকের তথ্য' : 'Customer Information'}
                  </h4>
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    {selectedCart.userType === 'registered'
                      ? isBn
                        ? 'নিবন্ধিত গ্রাহক'
                        : 'Registered Customer'
                      : isBn
                      ? 'অতিথি ভিজিটর'
                      : 'Guest Visitor'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[11px]">
                      {isBn ? 'নাম' : 'Full Name'}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {selectedCart.customerName}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[11px]">
                      {isBn ? 'মোবাইল নম্বর' : 'Mobile Number'}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                      {selectedCart.customerPhone || (isBn ? 'দেওয়া হয়নি' : 'Not provided')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[11px]">
                      {isBn ? 'ইমেইল' : 'Email Address'}
                    </span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 break-all">
                      {selectedCart.customerEmail || (isBn ? 'দেওয়া হয়নি' : 'Not provided')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[11px]">
                      {isBn ? 'ঠিকানা / এলাকা' : 'Location / Address'}
                    </span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {selectedCart.customerLocation || (isBn ? 'উল্লেখ নেই' : 'Not provided')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[11px]">
                      {isBn ? 'কার্ট তৈরির সময় ও বয়স' : 'Cart Created & Age'}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                      {formatFullDateTime(selectedCart.createdAt, isBn)} (
                      {formatDurationAge(selectedCart.createdAt, isBn)})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[11px]">
                      {isBn ? 'সর্বশেষ কার্যক্রম' : 'Last Activity'}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                      {formatFullDateTime(selectedCart.updatedAt || selectedCart.createdAt, isBn)} (
                      {formatRelativeTime(selectedCart.updatedAt || selectedCart.createdAt, isBn)})
                    </span>
                  </div>
                </div>

                {/* Direct Contact Row (Call Customer stays available here in Details) */}
                <div className="pt-3 border-t border-[#EAE0C8] dark:border-slate-700 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {selectedCart.customerPhone && (
                    <a
                      href={`tel:${selectedCart.customerPhone}`}
                      className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5 shrink-0" />
                      <span>{isBn ? 'কল করুন' : 'Call Customer'}</span>
                    </a>
                  )}
                  {selectedCart.customerPhone && (
                    <button
                      type="button"
                      onClick={() => handleOpenWhatsApp(selectedCart, activeTemplate)}
                      className="px-3 py-2 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{isBn ? 'হোয়াটসঅ্যাপ' : 'WhatsApp'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleCopyCartSummary(selectedCart)}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>{isBn ? 'সারাংশ কপি করুন' : 'Copy Summary'}</span>
                  </button>
                </div>

                {selectedCart.status === 'converted' && selectedModalOrderId && onOpenOrder && (
                  <div className="pt-2 border-t border-[#EAE0C8] dark:border-slate-700 flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-600 dark:text-slate-400">
                      {isBn ? 'রূপান্তরিত অর্ডার:' : 'Converted Order:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCart(null);
                        onOpenOrder(selectedModalOrderId);
                      }}
                      className="inline-flex items-center gap-1 font-extrabold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      <span>
                        {isBn
                          ? `অর্ডার #${selectedModalOrderId} দেখুন`
                          : `View Order #${selectedModalOrderId}`}
                      </span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Products Breakdown (Fix 3: distinct products vs units clearly labelled; Fix 11: full date+time on addedAt) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-[#0F766E] dark:text-teal-400">
                    {isBn
                      ? `কার্টের পণ্য (${formatNumber(selectedCart.items.length, true)}টি পণ্য · মোট ${formatNumber(getCartUnitCount(selectedCart), true)} ইউনিট)`
                      : `Products in Cart (${selectedCart.items.length} ${selectedCart.items.length === 1 ? 'product' : 'products'} · ${getCartUnitCount(selectedCart)} ${getCartUnitCount(selectedCart) === 1 ? 'unit' : 'units'})`}
                  </h4>
                  <span className="text-xs font-black text-slate-900 dark:text-white tabular-nums">
                    {isBn ? 'মোট:' : 'Total:'} {formatTaka(selectedCart.totalAmount, isBn)}
                  </span>
                </div>

                <div className="space-y-2">
                  {selectedCart.items.map((item, idx) => (
                    <div
                      key={`${item.productId || idx}-${idx}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-2xl bg-white dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <CartActivityProductImage
                          item={item}
                          products={products}
                          sizeClassName="w-12 h-12 rounded-xl"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <h5
                            className="font-bold text-slate-900 dark:text-white text-xs truncate"
                            title={item.name}
                          >
                            {item.name}
                          </h5>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {item.sku && <span className="font-mono">SKU: {item.sku}</span>}
                            {item.category && <span>· {item.category}</span>}
                          </div>
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {isBn ? 'যুক্ত হয়েছে:' : 'Added:'}{' '}
                            {formatFullDateTime(item.addedAt, isBn)} (
                            {formatRelativeTime(item.addedAt, isBn)})
                          </div>
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-700 tabular-nums">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          {formatTaka(item.price, isBn)} × {formatNumber(item.quantity, isBn)}
                        </span>
                        <span className="text-xs font-black text-slate-900 dark:text-white">
                          {formatTaka(item.price * item.quantity, isBn)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recovery Center (Fix 6: clean numbered steps 1 -> 2 -> 3, zero subtitles, Bangla UI) */}
              <div className="bg-[#FFF9EC]/75 dark:bg-slate-800/50 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-700 space-y-4">
                <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                  <span>{isBn ? 'গ্রাহক রিকভারি বার্তা' : 'Customer Recovery Message'}</span>
                </h4>

                {/* Step 1: Choose Template */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                    {isBn ? '১. টেমপ্লেট নির্বাচন করুন' : '1. Choose Template'}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[
                      {
                        idx: 1,
                        label: isBn ? 'অর্ডার সহায়তা' : 'Order Assistance',
                      },
                      {
                        idx: 2,
                        label: isBn ? 'ডেলিভারি অফার' : 'Delivery Offer',
                      },
                      {
                        idx: 3,
                        label: isBn ? 'সীমিত স্টক সতর্কতা' : 'Limited Stock Alert',
                      },
                    ].map((tpl) => {
                      const isSelected = activeTemplate === tpl.idx;
                      return (
                        <button
                          key={tpl.idx}
                          type="button"
                          onClick={() => handleSelectTemplate(tpl.idx)}
                          className={`px-3 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5 border ${
                            isSelected
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                          <span className="truncate">{tpl.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 2: Edit Message */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="cart-recovery-message"
                      className="text-xs font-bold text-slate-800 dark:text-slate-200"
                    >
                      {isBn ? '২. বার্তা সম্পাদনা করুন' : '2. Edit Message'}
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectTemplate(activeTemplate)}
                        className="text-[11px] font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{isBn ? 'রিসেট' : 'Reset'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyRecoveryMessage}
                        className="text-[11px] font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 px-2 py-0.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E] cursor-pointer flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{isBn ? 'বার্তা কপি' : 'Copy Message'}</span>
                      </button>
                    </div>
                  </div>

                  <textarea
                    id="cart-recovery-message"
                    value={recoveryMessage}
                    onChange={(e) => setRecoveryMessage(e.target.value)}
                    rows={5}
                    placeholder={isBn ? 'এখানে বার্তা লিখুন...' : 'Type your message here...'}
                    className="w-full p-3 bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-700 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 text-xs text-slate-800 dark:text-slate-100 focus:outline-hidden leading-relaxed"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                        {isBn ? 'প্রাপকের ইমেইল' : 'Recipient Email'}
                      </label>
                      <input
                        type="email"
                        value={recipientEmail}
                        onChange={(e) => setRecipientEmail(e.target.value)}
                        placeholder="customer@example.com"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                        {isBn ? 'ইমেইলের বিষয়' : 'Email Subject'}
                      </label>
                      <input
                        type="text"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        placeholder={isBn ? 'ইমেইলের বিষয় লিখুন' : 'Enter email subject'}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                      />
                    </div>
                  </div>
                </div>

                {/* Step 3: Send */}
                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                    {isBn ? '৩. পাঠান' : '3. Send'}
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenWhatsApp(selectedCart, recoveryMessage)}
                      className="w-full py-2.5 px-3 bg-[#0F766E] hover:bg-[#115E59] text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>{isBn ? 'হোয়াটসঅ্যাপে পাঠান' : 'Send via WhatsApp'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSendEmail(selectedCart)}
                      className="w-full py-2.5 px-3 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-[#0F766E] font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Mail className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
                      <span>{isBn ? 'ইমেইলে পাঠান' : 'Send via Email'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Staff Notes & Per-Cart Follow-up History (B: Improvements) */}
              <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-700 space-y-4">
                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                    <span>{isBn ? 'স্টাফ নোট' : 'Staff Notes'}</span>
                  </h4>
                  <textarea
                    value={modalNote}
                    onChange={(e) => setModalNote(e.target.value)}
                    placeholder={
                      isBn
                        ? 'গ্রাহকের সাথে কথোপকথন বা ফলো-আপ নোট লিখুন...'
                        : 'Write follow-up notes for this cart...'
                    }
                    rows={2}
                    className="w-full p-2.5 text-xs rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/40 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveModalNote}
                      className="px-4 py-1.5 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold rounded-xl cursor-pointer transition-colors"
                    >
                      {isBn ? 'নোট সেভ করুন' : 'Save Note'}
                    </button>
                  </div>
                </div>

                {/* Follow-up History Display */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <h5 className="text-xs font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                    <span>{isBn ? 'ফলো-আপ ইতিহাস' : 'Follow-up History'}</span>
                  </h5>
                  <div className="space-y-2">
                    {buildFollowUpHistory(selectedCart).map((ev) => (
                      <div
                        key={ev.id}
                        className="p-2.5 rounded-xl bg-[#FFF9EC]/50 dark:bg-slate-800/60 border border-[#EAE0C8]/75 dark:border-slate-700 text-xs space-y-0.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            {ev.title}
                            {ev.actor ? ` · ${ev.actor}` : ''}
                          </span>
                          <span className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatFullDateTime(ev.timestamp, isBn)}
                          </span>
                        </div>
                        {ev.detail && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 break-words">
                            {ev.detail}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Single Status Switcher Control in Modal (keeps existing immediate behaviour) */}
              {onUpdateStatus && (
                <div className="p-4 rounded-2xl bg-[#FFF9EC] dark:bg-slate-800/80 border border-[#EAE0C8] dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
                      {isBn ? 'কার্টের স্ট্যাটাস' : 'Cart Status'}
                    </span>
                    <span className="text-base font-black text-slate-900 dark:text-white tabular-nums">
                      {formatTaka(selectedCart.totalAmount, isBn)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={selectedCart.status}
                      aria-label={isBn ? 'স্ট্যাটাস নির্বাচন করুন' : 'Select status'}
                      onChange={(e) => {
                        const next = e.target.value as CartStatus;
                        onUpdateStatus(selectedCart.id, next, {
                          lastFollowUpBy: currentStaff?.name || 'Staff',
                          lastFollowUpAt: new Date().toISOString(),
                        });
                        setSelectedCart({ ...selectedCart, status: next });
                        showToast(
                          isBn
                            ? `স্ট্যাটাস "${getStatusLabel(next, true)}" হিসেবে আপডেট করা হয়েছে।`
                            : `Status updated to "${getStatusLabel(next, false)}".`
                        );
                      }}
                      className="px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                    >
                      {STATUS_ORDER.map((st) => (
                        <option key={st} value={st}>
                          {getStatusLabel(st, isBn)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer (Fix 8: exact same Convert CTA label as table; Marigold accent) */}
            <div className="p-4 border-t border-[#EAE0C8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-[#FFF9EC]/60 dark:bg-slate-900">
              {onConvertToOrder && selectedCart.status !== 'converted' ? (
                <button
                  type="button"
                  onClick={() => handleDirectConvertToOrder(selectedCart)}
                  className="px-4 py-2 rounded-xl bg-[#F2A007] hover:bg-[#D98E06] text-slate-950 font-extrabold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>{convertCtaLabel}</span>
                </button>
              ) : (
                <div />
              )}

              <button
                type="button"
                onClick={() => setSelectedCart(null)}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 font-bold text-xs transition-colors cursor-pointer"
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
