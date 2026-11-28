import React, { useState, useMemo, useEffect } from 'react';
import {
  CreditCard,
  Search,
  CheckCircle2,
  XCircle,
  Package,
  User,
  MapPin,
  Eye,
  Check,
  Clock,
  X,
  FileText,
  Truck,
  Phone,
  Download,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { Order, OrderItem, Product, UserRole, StaffUser, SiteSettings } from '../../types';
import {
  extractGoogleDriveFileId,
  getOptimizedImageUrl,
} from '../../utils/imageOptimizer';
import {
  getSynchronouslyResolvedMedia,
  resolveOriginalImageMedia,
} from '../../lib/firebase';
import { ClickableOrderId } from '../common/ClickableOrderId';
import { useLanguage } from '../../context/LanguageContext';
import { computeOrderFinancials } from '../../utils/orderStatusMachine';
import { computeCourierKhataSummary } from '../../utils/deliveryZoneHelper';

interface AdminPaymentsProps {
  orders: Order[];
  products?: Product[];
  onVerifyPayment: (orderId: string) => void;
  onUpdateOrderStatus?: (
    orderId: string,
    status: any,
    courier?: string,
    tracking?: string,
    staff?: { id?: string; name?: string; role?: string }
  ) => void;
  onOpenInvoice?: (order: Order) => void;
  onOpenOrderDetails?: (order: Order) => void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  settings?: SiteSettings;
  onSelectTab?: (tab: any) => void;
}

type PaymentStatusTab = 'all' | 'pending' | 'collected' | 'cancelled';
type DateRangePreset = 'all' | 'today' | '7d' | '30d' | 'custom';
type SortOption = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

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

function formatAbsoluteDateTime(isoString: string | undefined, isBn: boolean): string {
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

function formatShortDateLabel(dateKey: string, isBn: boolean, includeYear = false): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
      ...(includeYear ? { year: 'numeric' } : {}),
    }).format(dt);
  } catch {
    const fallback = includeYear ? `${d}/${m}/${y}` : `${d}/${m}`;
    return isBn ? toBnDigits(fallback) : fallback;
  }
}

function getPendingAgeDays(createdAt: string | undefined, todayKey: string): number {
  const orderKey = getDhakaDateKey(createdAt);
  if (!orderKey || !todayKey) return 0;
  const [oy, om, od] = orderKey.split('-').map(Number);
  const [ty, tm, td] = todayKey.split('-').map(Number);
  if (!oy || !om || !od || !ty || !tm || !td) return 0;
  const orderUtc = Date.UTC(oy, om - 1, od);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  return Math.max(0, Math.floor((todayUtc - orderUtc) / 86400000));
}

function csvEscape(val: string | number | undefined | null): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function isAdvanceOrder(o: Order): boolean {
  if (o.paymentOptionType === 'delivery_only' || o.paymentOptionType === 'full') return true;
  const methodLower = (o.paymentMethod || '').toLowerCase();
  if (
    methodLower.includes('delivery charge') ||
    methodLower.includes('advance') ||
    methodLower.includes('delivery only')
  ) {
    return true;
  }
  if (
    o.paymentMethod &&
    o.paymentMethod !== 'Cash on Delivery' &&
    !methodLower.includes('cod') &&
    !methodLower.includes('cash')
  ) {
    return true;
  }
  if (o.paidAmount && o.paidAmount > 0) return true;
  return false;
}

function isCODOrder(o: Order): boolean {
  return !isAdvanceOrder(o);
}

function isOrderCollected(o: Order): boolean {
  return o.orderStatus === 'Delivered' || o.orderStatus === 'Completed' || o.paymentStatus === 'Paid';
}

function isOrderCancelledOrReturned(o: Order): boolean {
  return (
    o.orderStatus === 'Cancelled' ||
    o.orderStatus === 'Returned' ||
    o.orderStatus === 'Rejected' ||
    o.orderStatus === 'Fake Order'
  );
}

function isOrderPendingPayment(o: Order): boolean {
  return !isOrderCollected(o) && !isOrderCancelledOrReturned(o);
}

function getOrderFinancials(o: Order) {
  const total = Math.max(0, Number(o.totalAmount || 0));
  const delivery = Math.max(0, Number(o.deliveryCharge ?? 0));
  const discount = Math.max(0, Number(o.discountAmount ?? o.discount ?? 0));
  const rawSubtotal = Number(o.subtotal || 0);
  const subtotal =
    rawSubtotal > 0 ? rawSubtotal : Math.max(0, total - delivery + discount);
  const paidAmount = Math.max(0, Number(o.paidAmount || 0));
  const codDue = isCODOrder(o)
    ? total
    : Math.max(0, Number(o.dueAmount ?? Math.max(0, total - paidAmount)));
  return { total, subtotal, delivery, discount, paidAmount, codDue };
}

function normalizePaymentMethodLabel(raw?: string): string {
  const cleaned = String(raw || 'Cash on Delivery').trim();
  const lower = cleaned.toLowerCase();
  if (lower.includes('bkash')) return 'bKash';
  if (lower.includes('nagad')) return 'Nagad';
  if (lower.includes('rocket')) return 'Rocket';
  if (lower.includes('upay')) return 'Upay';
  if (lower.includes('bank') || lower.includes('card') || lower.includes('ssl')) return 'Bank / Card';
  if (lower.includes('cash') || lower.includes('cod')) return 'Cash on Delivery';
  return cleaned || 'Cash on Delivery';
}

function formatOrderDeliveryStatus(status: Order['orderStatus'] | undefined, isBn: boolean): string {
  const s = status || 'Pending';
  if (!isBn) return s;
  const map: Record<string, string> = {
    Pending: 'অর্ডার পেন্ডিং',
    'In Review': 'রিভিউতে আছে',
    Confirmed: 'কনফার্মড',
    Processing: 'প্রসেসিং',
    'Ready to Ship': 'শিপিংয়ের জন্য প্রস্তুত',
    Shipped: 'শিপড',
    'In Courier': 'কুরিয়ারে আছে',
    Delivered: 'ডেলিভার্ড',
    Completed: 'সম্পন্ন',
    Cancelled: 'বাতিল',
    Returned: 'ফেরত',
    Rejected: 'প্রত্যাখ্যাত',
    'Fake Order': 'ভুয়া অর্ডার',
  };
  return map[s] || s;
}

function formatDeduplicatedLocation(order: Order): {
  districtLabel: string;
  addressLine: string;
  districtKey: string;
} {
  const addrObj =
    order.deliveryAddress && typeof order.deliveryAddress === 'object'
      ? (order.deliveryAddress as { district?: string; division?: string; address?: string })
      : null;

  const rawDistrict = String(order.district || addrObj?.district || '').trim();
  const rawDivision = String(order.division || addrObj?.division || '').trim();

  const distinctGeo: string[] = [];
  const pushGeo = (val: string) => {
    const cleaned = val.trim();
    if (!cleaned) return;
    if (!distinctGeo.some((g) => g.toLowerCase() === cleaned.toLowerCase())) {
      distinctGeo.push(cleaned);
    }
  };
  pushGeo(rawDistrict);
  pushGeo(rawDivision);

  const districtLabel = distinctGeo.join(', ') || '—';
  const districtKey = rawDistrict || rawDivision || 'Dhaka';

  const rawAddress = String(
    order.fullAddress ||
      (typeof order.deliveryAddress === 'string' ? order.deliveryAddress : addrObj?.address || '')
  ).trim();

  if (!rawAddress) {
    return { districtLabel, addressLine: '', districtKey };
  }

  // Split by comma, remove duplicate tokens (e.g. "Dhaka,Dhaka" -> "Dhaka")
  const tokens = rawAddress
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const dedupedTokens: string[] = [];
  for (const tok of tokens) {
    if (!dedupedTokens.some((d) => d.toLowerCase() === tok.toLowerCase())) {
      dedupedTokens.push(tok);
    }
  }

  // Remove tokens that simply repeat district/division if nothing else remains or as trailing repeats
  const geoLowerSet = new Set(distinctGeo.map((g) => g.toLowerCase()));
  const nonGeoTokens = dedupedTokens.filter((t) => !geoLowerSet.has(t.toLowerCase()));

  const addressLine = nonGeoTokens.length > 0 ? nonGeoTokens.join(', ') : '';
  return { districtLabel, addressLine, districtKey };
}

function getCollectionAuditInfo(order: Order): {
  collectedAt?: string;
  collectedBy?: string;
} {
  const timeline = Array.isArray(order.timeline) ? order.timeline : [];
  let collectedAt: string | undefined;
  let collectedBy: string | undefined;

  for (let i = timeline.length - 1; i >= 0; i--) {
    const ev = timeline[i];
    if (ev && (ev.status === 'Completed' || ev.status === 'Delivered')) {
      if (ev.timestamp) collectedAt = ev.timestamp;
      if (ev.updatedBy && ev.updatedBy.trim()) collectedBy = ev.updatedBy.trim();
      break;
    }
  }

  if (!collectedAt && order.paymentVerifiedAt) {
    collectedAt = order.paymentVerifiedAt;
  }
  if (!collectedBy && isOrderCollected(order)) {
    const staffFallback = order.handledByStaffName || order.confirmedByStaffName;
    if (staffFallback && staffFallback.trim()) {
      collectedBy = staffFallback.trim();
    }
  }

  return { collectedAt, collectedBy };
}

/* ============================================================================
 * Resilient Product Thumbnail (real image + catalog fallback + clean icon tile)
 * ========================================================================== */
const PaymentProductThumb: React.FC<{
  item?: OrderItem;
  liveProduct?: Product;
  sizeClassName?: string;
}> = ({ item, liveProduct, sizeClassName = 'w-11 h-11 rounded-lg' }) => {
  const rawCandidates = useMemo(() => {
    const list: string[] = [];
    const pushIfValid = (u?: string) => {
      if (!u || typeof u !== 'string') return;
      const trimmed = u.trim();
      if (!trimmed) return;
      if (!list.includes(trimmed)) list.push(trimmed);
    };

    pushIfValid(item?.productImage);
    pushIfValid(item?.image);
    pushIfValid(item?.selectedColorImage);
    (liveProduct?.images || []).forEach((img) => pushIfValid(img));
    (liveProduct?.colors || []).forEach((c) => pushIfValid(c.imageUrl));
    return list;
  }, [item?.productImage, item?.image, item?.selectedColorImage, liveProduct?.images, liveProduct?.colors]);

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

      const productId = item?.productId || liveProduct?.id;

      for (const raw of rawCandidates) {
        let finalRaw = raw;
        if (raw.startsWith('media://')) {
          const syncVal = getSynchronouslyResolvedMedia(raw);
          if (syncVal && !syncVal.startsWith('media://')) {
            finalRaw = syncVal;
          } else {
            try {
              const asyncVal = await resolveOriginalImageMedia(raw, productId);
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
  }, [rawCandidates, item?.productId, liveProduct?.id]);

  const activeSrc = resolvedUrls[candidateIdx];

  if (!activeSrc) {
    return (
      <div
        className={`${sizeClassName} bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-center shrink-0`}
        aria-hidden="true"
      >
        <Package className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => {
        setCandidateIdx((prev) => prev + 1);
      }}
      className={`${sizeClassName} object-cover border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 shrink-0`}
    />
  );
};

/* ============================================================================
 * C2: Daily COD Billing Trend Chart (৳ ONLY on Y-axis, Bengali dates, labels)
 * ========================================================================== */
interface DailyTrendPoint {
  dateKey: string;
  label: string;
  amount: number;
  count: number;
}

const DailyCodBillingChart: React.FC<{
  data: DailyTrendPoint[];
  dateRangeLabel: string;
  isBn: boolean;
}> = ({ data, dateRangeLabel, isBn }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
            {isBn ? 'দৈনিক COD বিলিং ট্রেন্ড' : 'Daily COD Billing Trend'}
          </h3>
        </div>
        <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
          {isBn ? 'এই সময়সীমায় কোনো COD বিলিং তথ্য নেই' : 'No COD billing data in this date range'}
        </div>
      </div>
    );
  }

  const maxAmount = Math.max(...data.map((d) => d.amount), 100);
  // Nice rounded upper tick
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxAmount)));
  const niceMax = Math.ceil((maxAmount * 1.15) / (magnitude / 2)) * (magnitude / 2);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(niceMax * r));

  const svgWidth = 640;
  const svgHeight = 232;
  const padLeft = 72;
  const padRight = 22;
  const padTop = 26;
  const padBottom = 42;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const slotW = plotW / Math.max(data.length, 1);
  const barW = Math.min(44, Math.max(16, slotW * 0.46));

  const activePoint = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
          {isBn ? 'দৈনিক COD বিলিং ট্রেন্ড' : 'Daily COD Billing Trend'}
        </h3>
        <div className="flex items-center gap-2 text-xs">
          {activePoint ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-100">
              <span>{activePoint.label}</span>
              <span className="text-slate-400">·</span>
              <span className="text-[#0F766E] dark:text-teal-400 font-bold">
                {formatTaka(activePoint.amount, isBn)}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-500 dark:text-slate-400">
                {isBn
                  ? `${formatNumber(activePoint.count, true)}টি অর্ডার`
                  : `${activePoint.count} ${activePoint.count === 1 ? 'order' : 'orders'}`}
              </span>
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-slate-600 dark:text-slate-300 font-medium">
              {dateRangeLabel}
            </span>
          )}
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full min-w-[320px] h-auto select-none"
          role="img"
          aria-label={isBn ? 'দৈনিক COD বিলিং ট্রেন্ড' : 'Daily COD Billing Trend'}
        >
          {/* Y-axis unit label */}
          <text
            x={padLeft - 10}
            y={14}
            textAnchor="end"
            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-semibold"
          >
            {isBn ? 'বিল (৳)' : 'Billing (৳)'}
          </text>

          {/* Horizontal grid lines & Y-axis ৳ ticks */}
          {yTicks.map((val, idx) => {
            const y = padTop + plotH - (val / niceMax) * plotH;
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={svgWidth - padRight}
                  y2={y}
                  stroke="currentColor"
                  className={
                    idx === 0
                      ? 'text-slate-300 dark:text-slate-700'
                      : 'text-slate-200/80 dark:text-slate-800'
                  }
                  strokeWidth={idx === 0 ? 1.2 : 1}
                  strokeDasharray={idx === 0 ? undefined : '3 3'}
                />
                <text
                  x={padLeft - 10}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[10.5px] font-medium"
                >
                  {formatTaka(val, isBn)}
                </text>
              </g>
            );
          })}

          {/* Bars + Value labels + Bengali X-axis dates */}
          {data.map((d, idx) => {
            const cx = padLeft + slotW * idx + slotW / 2;
            const barH = Math.max(3, (d.amount / niceMax) * plotH);
            const y = padTop + plotH - barH;
            const isHovered = hoveredIdx === idx;
            const showDateTick =
              data.length <= 8 || idx === 0 || idx === data.length - 1 || idx % Math.ceil(data.length / 6) === 0;

            return (
              <g
                key={d.dateKey}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                {/* Invisible hit target for clean hover */}
                <rect
                  x={padLeft + slotW * idx}
                  y={padTop}
                  width={slotW}
                  height={plotH + padBottom}
                  fill="transparent"
                />
                <rect
                  x={cx - barW / 2}
                  y={y}
                  width={barW}
                  height={barH}
                  rx={6}
                  fill={isHovered ? '#0B5D56' : '#0F766E'}
                  fillOpacity={isHovered ? 1 : 0.88}
                />
                {/* Value label above bar */}
                {(data.length <= 10 || isHovered) && (
                  <text
                    x={cx}
                    y={Math.max(padTop - 4, y - 6)}
                    textAnchor="middle"
                    className="fill-slate-800 dark:fill-slate-100 text-[10.5px] font-bold"
                  >
                    {formatTaka(d.amount, isBn)}
                  </text>
                )}
                {/* X-axis Bengali date label */}
                {showDateTick && (
                  <text
                    x={cx}
                    y={padTop + plotH + 17}
                    textAnchor="middle"
                    className="fill-slate-700 dark:fill-slate-300 text-[10.5px] font-semibold"
                  >
                    {d.label}
                  </text>
                )}
                {/* Separate tiny muted order count caption (never sharing the ৳ axis) */}
                {data.length <= 10 && (
                  <text
                    x={cx}
                    y={padTop + plotH + 32}
                    textAnchor="middle"
                    className="fill-slate-400 dark:fill-slate-500 text-[9.5px] font-medium"
                  >
                    {isBn ? `${formatNumber(d.count, true)}টি` : `${d.count}x`}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

/* ============================================================================
 * C3: District COD Display (1-line summary for <=1 district; bar chart for 2+)
 * ========================================================================== */
interface DistrictStat {
  district: string;
  total: number;
  collected: number;
  pending: number;
  count: number;
}

const DistrictCodPanel: React.FC<{
  stats: DistrictStat[];
  isBn: boolean;
}> = ({ stats, isBn }) => {
  if (stats.length === 0) return null;

  // Compact single-line summary when only 1 district has data (NOT a full chart card)
  if (stats.length === 1) {
    const only = stats[0];
    return (
      <div className="bg-[#FFF9EC] dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
        <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-200">
          <MapPin className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          <span className="font-semibold text-slate-600 dark:text-slate-400">
            {isBn ? 'জেলা অনুযায়ী COD:' : 'COD by District:'}
          </span>
          <span className="font-bold text-slate-900 dark:text-white">{only.district}</span>
          <span className="text-slate-400">·</span>
          <span className="font-semibold">
            {isBn
              ? `${formatNumber(only.count, true)}টি অর্ডার`
              : `${only.count} ${only.count === 1 ? 'order' : 'orders'}`}
          </span>
          <span className="text-slate-400">·</span>
          <span className="font-bold text-[#0F766E] dark:text-teal-400">
            {formatTaka(only.total, isBn)}
          </span>
        </div>
        {only.collected > 0 && only.pending > 0 && (
          <div className="flex items-center gap-3 text-xs font-semibold">
            <span className="text-emerald-700 dark:text-emerald-400">
              {isBn ? 'আদায় সম্পন্ন:' : 'Collected:'} {formatTaka(only.collected, isBn)}
            </span>
            <span className="text-[#B45309] dark:text-amber-400">
              {isBn ? 'আদায় বাকি:' : 'Pending:'} {formatTaka(only.pending, isBn)}
            </span>
          </div>
        )}
      </div>
    );
  }

  // Horizontal bar chart when 2+ districts have data
  const maxVal = Math.max(...stats.map((s) => s.total), 1);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
          {isBn ? 'জেলা অনুযায়ী COD' : 'COD by District'}
        </h3>
        <div className="flex items-center gap-3 text-xs font-medium text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#0F766E]" />
            {isBn ? 'আদায় সম্পন্ন' : 'Collected'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#F2A007]" />
            {isBn ? 'আদায় বাকি' : 'Pending'}
          </span>
        </div>
      </div>

      <div className="space-y-3">
        {stats.slice(0, 8).map((row) => {
          const totalPct = Math.max(4, (row.total / maxVal) * 100);
          const collectedPct = row.total > 0 ? (row.collected / row.total) * 100 : 0;
          const pendingPct = row.total > 0 ? (row.pending / row.total) * 100 : 0;

          return (
            <div key={row.district} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-bold text-slate-900 dark:text-white truncate">
                    {row.district}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                    ({isBn ? `${formatNumber(row.count, true)}টি` : row.count})
                  </span>
                </div>
                <span className="font-bold text-slate-900 dark:text-white shrink-0">
                  {formatTaka(row.total, isBn)}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-[#FFF9EC] dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full flex rounded-full overflow-hidden"
                  style={{ width: `${totalPct}%` }}
                >
                  {collectedPct > 0 && (
                    <div
                      className="h-full bg-[#0F766E]"
                      style={{ width: `${collectedPct}%` }}
                    />
                  )}
                  {pendingPct > 0 && (
                    <div
                      className="h-full bg-[#F2A007]"
                      style={{ width: `${pendingPct}%` }}
                    />
                  )}
                  {collectedPct === 0 && pendingPct === 0 && (
                    <div className="h-full w-full bg-slate-300 dark:bg-slate-600" />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
 * Main AdminPayments Component
 * ========================================================================== */
export const AdminPayments: React.FC<AdminPaymentsProps> = ({
  orders,
  products = [],
  onVerifyPayment,
  onUpdateOrderStatus,
  onOpenInvoice,
  onOpenOrderDetails,
  currentRole,
  currentStaff,
  settings,
  onSelectTab,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const [datePreset, setDatePreset] = useState<DateRangePreset>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const [activeTab, setActiveTab] = useState<PaymentStatusTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Conditional Section 2 filter (only rendered if non-COD orders exist)
  const [nonCodMethodFilter, setNonCodMethodFilter] = useState<string>('all');

  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [confirmCollectOrder, setConfirmCollectOrder] = useState<Order | null>(null);
  const [notificationMsg, setNotificationMsg] = useState<string | null>(null);

  const safeOrders = useMemo(() => (Array.isArray(orders) ? orders : []), [orders]);
  const courierKhataSummary = useMemo(
    () => computeCourierKhataSummary(safeOrders, settings),
    [safeOrders, settings]
  );

  // Catalog lookup for resilient product thumbnails
  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => {
      if (p?.id) map.set(p.id, p);
    });
    return map;
  }, [products]);

  const productByName = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => {
      if (p?.name) map.set(p.name.trim().toLowerCase(), p);
    });
    return map;
  }, [products]);

  const findLiveProduct = (item?: OrderItem): Product | undefined => {
    if (!item) return undefined;
    if (item.productId && productById.has(item.productId)) {
      return productById.get(item.productId);
    }
    const nameKey = (item.productName || item.name || '').trim().toLowerCase();
    if (nameKey && productByName.has(nameKey)) {
      return productByName.get(nameKey);
    }
    return undefined;
  };

  const todayKey = useMemo(() => getDhakaDateKey(new Date()), []);

  // Compute date-range filter bounds (Asia/Dhaka)
  const dateFilteredOrders = useMemo(() => {
    if (datePreset === 'all') return safeOrders;

    const now = new Date();
    const todayDhaka = getDhakaDateKey(now);
    const [ty, tm, td] = todayDhaka.split('-').map(Number);

    let minKey = '';
    let maxKey = todayDhaka;

    if (datePreset === 'today') {
      minKey = todayDhaka;
    } else if (datePreset === '7d') {
      const dt = new Date(Date.UTC(ty, tm - 1, td - 6));
      minKey = dt.toISOString().slice(0, 10);
    } else if (datePreset === '30d') {
      const dt = new Date(Date.UTC(ty, tm - 1, td - 29));
      minKey = dt.toISOString().slice(0, 10);
    } else if (datePreset === 'custom') {
      minKey = customFrom || '';
      maxKey = customTo || '';
    }

    return safeOrders.filter((o) => {
      const k = getDhakaDateKey(o.createdAt);
      if (!k) return false;
      if (minKey && k < minKey) return false;
      if (maxKey && k > maxKey) return false;
      return true;
    });
  }, [safeOrders, datePreset, customFrom, customTo]);

  // Split strictly: Section 1 = COD, Section 2 = Non-COD / Advance (rendered ONLY when records exist)
  const codOrders = useMemo(() => dateFilteredOrders.filter(isCODOrder), [dateFilteredOrders]);
  const allNonCodOrdersCount = useMemo(
    () => safeOrders.filter((o) => !isCODOrder(o)).length,
    [safeOrders]
  );
  const nonCodOrders = useMemo(
    () => dateFilteredOrders.filter((o) => !isCODOrder(o)),
    [dateFilteredOrders]
  );

  // Reset pagination when filters/sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, searchQuery, sortBy, datePreset, customFrom, customTo, pageSize]);

  // COD Summary Metrics (scoped by date filter)
  const codMetrics = useMemo(() => {
    let grossTotal = 0;
    let netSubtotal = 0;
    let deliveryTotal = 0;
    let collectedTotal = 0;
    let collectedCount = 0;
    let pendingTotal = 0;
    let pendingCount = 0;
    let cancelledCount = 0;

    // Pending ageing buckets
    const ageing = {
      today: { count: 0, amount: 0 },
      d1to3: { count: 0, amount: 0 },
      d4to7: { count: 0, amount: 0 },
      d7plus: { count: 0, amount: 0 },
    };

    codOrders.forEach((o) => {
      const fin = getOrderFinancials(o);
      grossTotal += fin.total;
      netSubtotal += fin.subtotal;
      deliveryTotal += fin.delivery;

      if (isOrderCollected(o)) {
        collectedTotal += fin.total;
        collectedCount += 1;
      } else if (isOrderCancelledOrReturned(o)) {
        cancelledCount += 1;
      } else {
        // Strictly pending COD due (never includes advance paidAmount)
        pendingTotal += fin.codDue;
        pendingCount += 1;
        const days = getPendingAgeDays(o.createdAt, todayKey);
        if (days <= 0) {
          ageing.today.count += 1;
          ageing.today.amount += fin.codDue;
        } else if (days <= 3) {
          ageing.d1to3.count += 1;
          ageing.d1to3.amount += fin.codDue;
        } else if (days <= 7) {
          ageing.d4to7.count += 1;
          ageing.d4to7.amount += fin.codDue;
        } else {
          ageing.d7plus.count += 1;
          ageing.d7plus.amount += fin.codDue;
        }
      }
    });

    return {
      totalCount: codOrders.length,
      grossTotal,
      netSubtotal,
      deliveryTotal,
      collectedTotal,
      collectedCount,
      pendingTotal,
      pendingCount,
      cancelledCount,
      ageing,
    };
  }, [codOrders, todayKey]);

  // C2 Daily Billing Trend + visible date range + C3 District stats
  const chartData = useMemo(() => {
    const dailyMap = new Map<string, { amount: number; count: number }>();
    const districtMap = new Map<string, DistrictStat>();

    codOrders.forEach((o) => {
      const fin = getOrderFinancials(o);
      const dateKey = getDhakaDateKey(o.createdAt);
      if (dateKey) {
        const prev = dailyMap.get(dateKey) || { amount: 0, count: 0 };
        prev.amount += fin.total;
        prev.count += 1;
        dailyMap.set(dateKey, prev);
      }

      const { districtKey } = formatDeduplicatedLocation(o);
      const distPrev = districtMap.get(districtKey) || {
        district: districtKey,
        total: 0,
        collected: 0,
        pending: 0,
        count: 0,
      };
      distPrev.total += fin.total;
      distPrev.count += 1;
      if (isOrderCollected(o)) {
        distPrev.collected += fin.total;
      } else if (isOrderPendingPayment(o)) {
        distPrev.pending += fin.codDue;
      }
      districtMap.set(districtKey, distPrev);
    });

    const sortedKeys = Array.from(dailyMap.keys()).sort();
    const visibleKeys = sortedKeys.slice(-14);

    const dailyTrend: DailyTrendPoint[] = visibleKeys.map((k) => {
      const entry = dailyMap.get(k)!;
      return {
        dateKey: k,
        label: formatShortDateLabel(k, isBn, false),
        amount: entry.amount,
        count: entry.count,
      };
    });

    let dateRangeLabel = '';
    if (visibleKeys.length === 1) {
      dateRangeLabel = formatShortDateLabel(visibleKeys[0], isBn, true);
    } else if (visibleKeys.length > 1) {
      dateRangeLabel = `${formatShortDateLabel(visibleKeys[0], isBn, false)} – ${formatShortDateLabel(
        visibleKeys[visibleKeys.length - 1],
        isBn,
        true
      )}`;
    }

    const districtStats = Array.from(districtMap.values()).sort((a, b) => b.total - a.total);

    return { dailyTrend, dateRangeLabel, districtStats };
  }, [codOrders, isBn]);

  // Filtered & sorted COD orders for the table
  const filteredCodOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return codOrders
      .filter((o) => {
        if (!o) return false;

        if (activeTab === 'pending' && !isOrderPendingPayment(o)) return false;
        if (activeTab === 'collected' && !isOrderCollected(o)) return false;
        if (activeTab === 'cancelled' && !isOrderCancelledOrReturned(o)) return false;

        if (!q) return true;
        const idMatch = (o.id || '').toLowerCase().includes(q);
        const nameMatch = (o.customerName || o.deliveryName || '').toLowerCase().includes(q);
        const phoneMatch = (o.customerMobile || o.deliveryMobile || '').toLowerCase().includes(q);
        const productMatch = (o.items || []).some((it) =>
          (it.productName || it.name || '').toLowerCase().includes(q)
        );
        return idMatch || nameMatch || phoneMatch || productMatch;
      })
      .sort((a, b) => {
        if (sortBy === 'date_asc') {
          return (new Date(a.createdAt || 0).getTime() || 0) - (new Date(b.createdAt || 0).getTime() || 0);
        }
        if (sortBy === 'amount_desc') {
          return (b.totalAmount || 0) - (a.totalAmount || 0);
        }
        if (sortBy === 'amount_asc') {
          return (a.totalAmount || 0) - (b.totalAmount || 0);
        }
        return (new Date(b.createdAt || 0).getTime() || 0) - (new Date(a.createdAt || 0).getTime() || 0);
      });
  }, [codOrders, activeTab, searchQuery, sortBy]);

  // Footer totals for filtered COD orders
  const filteredTotals = useMemo(() => {
    return filteredCodOrders.reduce(
      (acc, o) => {
        const fin = getOrderFinancials(o);
        acc.subtotal += fin.subtotal;
        acc.delivery += fin.delivery;
        acc.total += fin.total;
        return acc;
      },
      { subtotal: 0, delivery: 0, total: 0 }
    );
  }, [filteredCodOrders]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filteredCodOrders.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCodOrders = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredCodOrders.slice(start, start + pageSize);
  }, [filteredCodOrders, safePage, pageSize]);

  // Conditional Non-COD section computed list
  const nonCodMethods = useMemo(() => {
    const set = new Set<string>();
    nonCodOrders.forEach((o) => set.add(normalizePaymentMethodLabel(o.paymentMethod)));
    return Array.from(set);
  }, [nonCodOrders]);

  const filteredNonCodOrders = useMemo(() => {
    return nonCodOrders
      .filter((o) => {
        if (nonCodMethodFilter !== 'all') {
          if (normalizePaymentMethodLabel(o.paymentMethod) !== nonCodMethodFilter) return false;
        }
        const q = searchQuery.trim().toLowerCase();
        if (!q) return true;
        return (
          (o.id || '').toLowerCase().includes(q) ||
          (o.customerName || o.deliveryName || '').toLowerCase().includes(q) ||
          (o.customerMobile || o.deliveryMobile || '').toLowerCase().includes(q) ||
          (o.transactionId || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (new Date(b.createdAt || 0).getTime() || 0) - (new Date(a.createdAt || 0).getTime() || 0));
  }, [nonCodOrders, nonCodMethodFilter, searchQuery]);

  // Mark COD collected / Complete Order (exact same behavior as before, guarded by confirmation modal)
  const handleMarkCollected = (order: Order) => {
    if (onUpdateOrderStatus) {
      const activeStaff = currentStaff
        ? { id: currentStaff.id, name: currentStaff.name, role: currentStaff.role }
        : undefined;
      onUpdateOrderStatus(order.id, 'Completed', order.courierName, order.trackingNumber, activeStaff);
      const fin = getOrderFinancials(order);
      const msg = isBn
        ? `অর্ডার #${order.id} এর ${formatTaka(fin.total, true)} আদায় সম্পন্ন হয়েছে।`
        : `Order #${order.id} payment (${formatTaka(fin.total, false)}) marked as collected.`;
      setNotificationMsg(msg);
      setTimeout(() => setNotificationMsg(null), 4000);
      if (selectedOrder && selectedOrder.id === order.id) {
        setSelectedOrder((prev) =>
          prev ? { ...prev, orderStatus: 'Completed', paymentStatus: 'Paid', dueAmount: 0 } : null
        );
      }
    }
  };

  const handleExportCsv = () => {
    const headers = isBn
      ? [
          'অর্ডার আইডি',
          'তারিখ ও সময়',
          'ক্রেতার নাম',
          'ফোন',
          'জেলা',
          'ঠিকানা',
          'পণ্য',
          'পণ্যের মূল্য (নিট)',
          'ডেলিভারি চার্জ',
          'সর্বমোট বিল',
          'পেমেন্ট অবস্থা',
          'বাকি দিন',
        ]
      : [
          'Order ID',
          'Date & Time',
          'Customer',
          'Phone',
          'District',
          'Address',
          'Products',
          'Product Subtotal',
          'Delivery Charge',
          'Total Bill',
          'Payment Status',
          'Pending Days',
        ];

    const rows = filteredCodOrders.map((o) => {
      const fin = getOrderFinancials(o);
      const loc = formatDeduplicatedLocation(o);
      const statusText = isOrderCollected(o)
        ? isBn
          ? 'আদায় সম্পন্ন'
          : 'Collected'
        : isOrderCancelledOrReturned(o)
        ? isBn
          ? 'বাতিল / ফেরত'
          : 'Cancelled / Returned'
        : isBn
        ? 'আদায় বাকি'
        : 'Pending';
      const pendingDays = isOrderPendingPayment(o) ? getPendingAgeDays(o.createdAt, todayKey) : '';
      const productList = (o.items || [])
        .map((it) => {
          const nm = it.productName || it.name || 'Product';
          const parts = [`পরিমাণ: ${it.quantity || 1}`];
          if (it.selectedSize) parts.push(`সাইজ: ${it.selectedSize}`);
          if (it.selectedColor) parts.push(`রঙ: ${it.selectedColor}`);
          return `${nm} (${parts.join(', ')})`;
        })
        .join(' | ');

      return [
        o.id,
        formatAbsoluteDateTime(o.createdAt, isBn),
        o.customerName || o.deliveryName || '',
        o.customerMobile || o.deliveryMobile || '',
        loc.districtLabel,
        loc.addressLine,
        productList,
        fin.subtotal,
        fin.delivery,
        fin.total,
        statusText,
        pendingDays,
      ]
        .map(csvEscape)
        .join(',');
    });

    const csv = '\uFEFF' + [headers.map(csvEscape).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kenax-cod-payments-${todayKey || 'export'}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const renderStatusBadge = (order: Order) => {
    const fin = computeOrderFinancials(order);
    const refundFlag = fin.refundPending ? (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300 whitespace-nowrap">
        <AlertCircle className="w-3 h-3 shrink-0" />
        {isBn ? 'রিফান্ড বাকি' : 'Refund Pending'}
      </span>
    ) : null;

    if (isOrderCancelledOrReturned(order)) {
      const label =
        order.orderStatus === 'Returned'
          ? isBn
            ? 'ফেরত'
            : 'Returned'
          : isBn
          ? 'বাতিল / ফেরত'
          : 'Cancelled / Returned';
      return (
        <div className="flex flex-col items-start gap-1">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-[#BE123C] border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800 whitespace-nowrap">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            {label}
          </span>
          {refundFlag}
        </div>
      );
    }
    if (isOrderCollected(order)) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          {isBn ? 'আদায় সম্পন্ন' : 'Collected'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0 text-[#F2A007]" />
        {isBn ? 'আদায় বাকি' : 'Pending'}
      </span>
    );
  };

  const renderProductCell = (order: Order) => {
    const items = order.items || [];
    if (items.length === 0) {
      return <span className="text-xs text-slate-400">—</span>;
    }
    const first = items[0];
    const extraCount = items.length - 1;
    const title = first.productName || first.name || (isBn ? 'পণ্য' : 'Product');
    const qty = Number(first.quantity || 1);
    const size = first.selectedSize ? String(first.selectedSize).trim() : '';
    const color = first.selectedColor ? String(first.selectedColor).trim() : '';
    const liveProduct = findLiveProduct(first);

    return (
      <div className="flex items-start gap-2.5 min-w-0 max-w-[260px]">
        <PaymentProductThumb item={first} liveProduct={liveProduct} sizeClassName="w-10 h-10 rounded-lg" />
        <div className="min-w-0 flex-1">
          <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
            {title}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            <span>
              {isBn ? `পরিমাণ: ${formatNumber(qty, true)}টি` : `Qty: ${qty}`}
            </span>
            {size && (
              <span>
                {isBn ? `সাইজ: ${size}` : `Size: ${size}`}
              </span>
            )}
            {color && (
              <span>
                {isBn ? `রঙ: ${color}` : `Color: ${color}`}
              </span>
            )}
          </div>
          {extraCount > 0 && (
            <p className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-400 mt-0.5">
              {isBn
                ? `+ আরও ${formatNumber(extraCount, true)}টি পণ্য`
                : `+ ${extraCount} more`}
            </p>
          )}
        </div>
      </div>
    );
  };

  const formatAgeBadge = (days: number) => {
    if (days <= 0) {
      return isBn ? 'আজ' : 'Today';
    }
    return isBn ? `${formatNumber(days, true)} দিন বাকি` : `${days}d pending`;
  };

  const canManage =
    currentRole === 'super_admin' ||
    currentRole === 'admin' ||
    currentRole === 'manager' ||
    currentRole === 'moderator';

  const datePresetOptions: { key: DateRangePreset; label: string }[] = [
    { key: 'all', label: isBn ? 'সব সময়' : 'All Time' },
    { key: 'today', label: isBn ? 'আজ' : 'Today' },
    { key: '7d', label: isBn ? '৭ দিন' : '7 Days' },
    { key: '30d', label: isBn ? '৩০ দিন' : '30 Days' },
    { key: 'custom', label: isBn ? 'কাস্টম' : 'Custom' },
  ];

  const statusTabs: { key: PaymentStatusTab; label: string; count: number }[] = [
    { key: 'all', label: isBn ? 'সকল' : 'All', count: codMetrics.totalCount },
    { key: 'pending', label: isBn ? 'আদায় বাকি' : 'Pending', count: codMetrics.pendingCount },
    { key: 'collected', label: isBn ? 'আদায় সম্পন্ন' : 'Collected', count: codMetrics.collectedCount },
    { key: 'cancelled', label: isBn ? 'বাতিল ও ফেরত' : 'Cancelled & Returned', count: codMetrics.cancelledCount },
  ];

  const ageingBuckets = [
    {
      key: 'today',
      label: isBn ? 'আজ' : 'Today',
      count: codMetrics.ageing.today.count,
      amount: codMetrics.ageing.today.amount,
      urgent: false,
    },
    {
      key: 'd1to3',
      label: isBn ? '১–৩ দিন' : '1–3 Days',
      count: codMetrics.ageing.d1to3.count,
      amount: codMetrics.ageing.d1to3.amount,
      urgent: false,
    },
    {
      key: 'd4to7',
      label: isBn ? '৪–৭ দিন' : '4–7 Days',
      count: codMetrics.ageing.d4to7.count,
      amount: codMetrics.ageing.d4to7.amount,
      urgent: codMetrics.ageing.d4to7.count > 0,
    },
    {
      key: 'd7plus',
      label: isBn ? '৭+ দিন' : '7+ Days',
      count: codMetrics.ageing.d7plus.count,
      amount: codMetrics.ageing.d7plus.amount,
      urgent: codMetrics.ageing.d7plus.count > 0,
    },
  ];

  const startIndex = filteredCodOrders.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(safePage * pageSize, filteredCodOrders.length);

  return (
    <div className="space-y-6 pb-10 min-w-0 max-w-full overflow-x-hidden">
      {/* Toast Notification */}
      {notificationMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 max-w-sm bg-[#0F766E] text-white px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 text-sm font-medium"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notificationMsg}</span>
        </div>
      )}

      {/* Top Page Header (Single H1, zero subtitles, zero header pills) */}
      <div className="bg-[#FFF9EC] dark:bg-slate-900/90 border border-[#EAE0C8] dark:border-slate-800 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">
              {isBn ? 'পেমেন্ট ও লেনদেন' : 'Payments & Transactions'}
            </h1>
          </div>

          {/* Date-Range Filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            {datePresetOptions.map((opt) => {
              const active = datePreset === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setDatePreset(opt.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Date Range Pickers */}
        {datePreset === 'custom' && (
          <div className="mt-3 pt-3 border-t border-[#EAE0C8] dark:border-slate-800 flex flex-wrap items-center gap-2.5 text-xs">
            <Calendar className="w-4 h-4 text-[#0F766E] shrink-0" />
            <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-medium">
              <span>{isBn ? 'শুরু' : 'From'}</span>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-slate-900 dark:text-white text-xs"
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-medium">
              <span>{isBn ? 'শেষ' : 'To'}</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-slate-900 dark:text-white text-xs"
              />
            </label>
            {(customFrom || customTo) && (
              <button
                type="button"
                onClick={() => {
                  setCustomFrom('');
                  setCustomTo('');
                }}
                className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                {isBn ? 'রিসেট' : 'Reset'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* ====================================================================
       * D22 READ-ONLY COURIER KHATA MONEY SUMMARY (Shared Ledger Single Source)
       * ================================================================== */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Truck className="w-4 h-4 text-[#0F766E] shrink-0" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              {isBn
                ? `কুরিয়ারদের কাছে মোট পাওনা: ${formatTaka(
                    courierKhataSummary.totalNetReceivableAllCouriers,
                    true
                  )}`
                : `Total Held by Couriers: ${formatTaka(
                    courierKhataSummary.totalNetReceivableAllCouriers,
                    false
                  )}`}
            </h2>
            <span className="px-2 py-0.5 rounded-md bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {isBn
                ? `Gross COD জমা: ${formatTaka(
                    courierKhataSummary.totalGrossHeldAllCouriers,
                    true
                  )} · আদায় সম্পন্ন: ${formatTaka(
                    courierKhataSummary.totalSettledAllTimeAllCouriers,
                    true
                  )}`
                : `Gross COD Held: ${formatTaka(
                    courierKhataSummary.totalGrossHeldAllCouriers,
                    false
                  )} · Settled: ${formatTaka(
                    courierKhataSummary.totalSettledAllTimeAllCouriers,
                    false
                  )}`}
            </span>
          </div>
          {onSelectTab && (
            <button
              type="button"
              onClick={() => onSelectTab('courier-khata')}
              className="self-start sm:self-auto px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              {isBn ? 'কুরিয়ার খাতা খুলুন →' : 'Open Courier Khata →'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {courierKhataSummary.courierList.map((c) => (
            <div
              key={c.courierId}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#FFF9EC]/60 dark:bg-slate-800/50 p-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                  {c.courierName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {isBn
                    ? `${formatNumber(c.heldOrders.length, true)}টি পার্সেল বাকি`
                    : `${c.heldOrders.length} parcels due`}
                </p>
              </div>
              <p
                className={`text-sm sm:text-base font-extrabold tabular-nums shrink-0 ${
                  c.netReceivableNow > 0
                    ? 'text-[#0F766E] dark:text-teal-400'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {formatTaka(c.netReceivableNow, isBn)}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* ====================================================================
       * SECTION 1: ক্যাশ অন ডেলিভারি (COD)
       * ================================================================== */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
            {isBn ? 'ক্যাশ অন ডেলিভারি' : 'Cash on Delivery'}
          </h2>
        </div>

        {/* 5 Clean Summary Cards (Gross, Net Product Subtotal, Delivery Charge, Collected, Pending) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* 1. Gross Bill */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isBn ? 'সর্বমোট বিল (পণ্য + ডেলিভারি)' : 'Total Bill (Product + Delivery)'}
            </p>
            <p className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {formatTaka(codMetrics.grossTotal, isBn)}
            </p>
          </div>

          {/* 2. Product Subtotal (Net) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isBn ? 'পণ্যের মূল্য (নিট)' : 'Product Value (Net)'}
            </p>
            <p className="mt-1.5 text-xl sm:text-2xl font-bold text-[#0F766E] dark:text-teal-400 tabular-nums">
              {formatTaka(codMetrics.netSubtotal, isBn)}
            </p>
          </div>

          {/* 3. Delivery Charge */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isBn ? 'ডেলিভারি চার্জ' : 'Delivery Charge'}
            </p>
            <p className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {formatTaka(codMetrics.deliveryTotal, isBn)}
            </p>
          </div>

          {/* 4. Collected (muted green ONLY when > 0) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isBn ? 'আদায় সম্পন্ন' : 'Collected'}
            </p>
            <p
              className={`mt-1.5 text-xl sm:text-2xl font-bold tabular-nums ${
                codMetrics.collectedTotal > 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-800 dark:text-slate-200'
              }`}
            >
              {formatTaka(codMetrics.collectedTotal, isBn)}
            </p>
          </div>

          {/* 5. Pending (Marigold #F2A007 accent for pending meaning ONLY) */}
          <div className="bg-[#FFF9EC] dark:bg-slate-900 rounded-2xl border border-[#F2A007]/50 dark:border-amber-700/60 p-4">
            <p className="text-xs font-semibold text-amber-900 dark:text-amber-300">
              {isBn ? 'আদায় বাকি' : 'Pending Collection'}
            </p>
            <p className="mt-1.5 text-xl sm:text-2xl font-bold text-[#B45309] dark:text-[#F2A007] tabular-nums">
              {formatTaka(codMetrics.pendingTotal, isBn)}
            </p>
          </div>
        </div>

        {/* Pending Ageing Summary (Today / 1-3d / 4-7d / 7+d — compact labelled list, no extra chart) */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#F2A007] shrink-0" />
              {isBn ? 'আদায় বাকি সময়কাল' : 'Pending Ageing'}
            </h3>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {ageingBuckets.map((bucket) => (
              <div
                key={bucket.key}
                className={`rounded-xl px-3 py-2.5 border ${
                  bucket.urgent
                    ? 'bg-[#FFF9EC] dark:bg-amber-950/20 border-[#F2A007]/50 dark:border-amber-800/60'
                    : 'bg-[#FFF9EC]/50 dark:bg-slate-800/60 border-[#EAE0C8] dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {bucket.label}
                  </span>
                  <span className="font-bold text-slate-500 dark:text-slate-400">
                    {isBn ? `${formatNumber(bucket.count, true)}টি` : bucket.count}
                  </span>
                </div>
                <p
                  className={`mt-1 text-sm sm:text-base font-bold tabular-nums ${
                    bucket.amount > 0
                      ? 'text-[#B45309] dark:text-[#F2A007]'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {formatTaka(bucket.amount, isBn)}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Charts Area: C2 Daily COD Billing Trend + C3 District COD (compact 1-line for 1 district, bar chart for 2+) */}
        <div className="space-y-3">
          <DailyCodBillingChart
            data={chartData.dailyTrend}
            dateRangeLabel={chartData.dateRangeLabel}
            isBn={isBn}
          />
          <DistrictCodPanel stats={chartData.districtStats} isBn={isBn} />
        </div>

        {/* Table Toolbar: Status Tabs + Search + Sort + CSV Export */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
          <div className="p-4 border-b border-[#EAE0C8] dark:border-slate-800 space-y-3">
            {/* Status Filter Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {statusTabs.map((tab) => {
                  const isActive = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveTab(tab.key)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {formatNumber(tab.count, isBn)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* CSV Export */}
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredCodOrders.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-400 hover:bg-[#0F766E] hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isBn ? 'CSV এক্সপোর্ট' : 'Export CSV'}</span>
              </button>
            </div>

            {/* Search + Sort Row */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isBn
                      ? 'অর্ডার আইডি, নাম বা ফোন খুঁজুন'
                      : 'Search order ID, name or phone'
                  }
                  className="w-full pl-9 pr-8 py-2 rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <ArrowUpDown className="w-4 h-4 text-slate-400 shrink-0 hidden sm:block" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  aria-label={isBn ? 'সাজানোর ধরন' : 'Sort orders'}
                  className="w-full sm:w-auto px-3 py-2 rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E] cursor-pointer"
                >
                  <option value="date_desc">
                    {isBn ? 'তারিখ: নতুন থেকে পুরাতন' : 'Date: Newest first'}
                  </option>
                  <option value="date_asc">
                    {isBn ? 'তারিখ: পুরাতন থেকে নতুন' : 'Date: Oldest first'}
                  </option>
                  <option value="amount_desc">
                    {isBn ? 'টাকা: বেশি থেকে কম' : 'Amount: Highest first'}
                  </option>
                  <option value="amount_asc">
                    {isBn ? 'টাকা: কম থেকে বেশি' : 'Amount: Lowest first'}
                  </option>
                </select>
              </div>
            </div>
          </div>

          {/* Empty State */}
          {filteredCodOrders.length === 0 ? (
            <div className="py-12 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
              {isBn
                ? 'এই ফিল্টারে কোনো ক্যাশ অন ডেলিভারি অর্ডার পাওয়া যায়নি।'
                : 'No Cash on Delivery orders match this filter.'}
            </div>
          ) : (
            <>
              {/* Desktop Table (md and up) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                      <th className="py-3 px-4">{isBn ? 'অর্ডার ও তারিখ' : 'Order & Date'}</th>
                      <th className="py-3 px-4">{isBn ? 'ক্রেতা ও ঠিকানা' : 'Customer & Location'}</th>
                      <th className="py-3 px-4">{isBn ? 'পণ্য' : 'Product'}</th>
                      <th className="py-3 px-4 text-right">{isBn ? 'পণ্যের মূল্য' : 'Product'}</th>
                      <th className="py-3 px-4 text-right">{isBn ? 'ডেলিভারি' : 'Delivery'}</th>
                      <th className="py-3 px-4 text-right">{isBn ? 'সর্বমোট বিল' : 'Total Bill'}</th>
                      <th className="py-3 px-4">{isBn ? 'অবস্থা' : 'Status'}</th>
                      <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800 text-sm">
                    {paginatedCodOrders.map((order) => {
                      const fin = getOrderFinancials(order);
                      const loc = formatDeduplicatedLocation(order);
                      const isPending = isOrderPendingPayment(order);
                      const pendingDays = isPending ? getPendingAgeDays(order.createdAt, todayKey) : 0;

                      return (
                        <tr
                          key={order.id}
                          className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          {/* Order ID + Absolute Date & Time */}
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <ClickableOrderId
                              orderId={order.id}
                              className="text-xs font-bold text-[#0F766E] dark:text-teal-400"
                            />
                            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                              {formatAbsoluteDateTime(order.createdAt, isBn)}
                            </p>
                          </td>

                          {/* Customer + Deduplicated District & Address */}
                          <td className="py-3.5 px-4 align-top max-w-[220px]">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {order.customerName || order.deliveryName || '—'}
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                              {order.customerMobile || order.deliveryMobile || '—'}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              {loc.districtLabel}
                            </p>
                            {loc.addressLine && (
                              <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                                {loc.addressLine}
                              </p>
                            )}
                          </td>

                          {/* Product */}
                          <td className="py-3.5 px-4 align-top">{renderProductCell(order)}</td>

                          {/* Product Subtotal */}
                          <td className="py-3.5 px-4 align-top text-right whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300 font-medium">
                            {formatTaka(fin.subtotal, isBn)}
                          </td>

                          {/* Delivery Charge */}
                          <td className="py-3.5 px-4 align-top text-right whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-400">
                            {formatTaka(fin.delivery, isBn)}
                          </td>

                          {/* Total Bill */}
                          <td className="py-3.5 px-4 align-top text-right whitespace-nowrap tabular-nums font-bold text-slate-900 dark:text-white">
                            {formatTaka(fin.total, isBn)}
                          </td>

                          {/* Status + Pending Age */}
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1">
                              {renderStatusBadge(order)}
                              {isPending && (
                                <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                                  {formatAgeBadge(pendingDays)}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Actions: View + Collect (Deep Teal #0F766E) */}
                          <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenOrderDetails ? onOpenOrderDetails(order) : setSelectedOrder(order)
                                }
                                title={isBn ? 'বিস্তারিত দেখুন' : 'View details'}
                                className="p-2 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-[#0F766E] hover:text-[#0F766E] transition-colors cursor-pointer"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {isPending && canManage && onUpdateOrderStatus && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmCollectOrder(order)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>{isBn ? 'আদায়' : 'Collect'}</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>

                  {/* Table Totals Footer (Filtered COD Totals) */}
                  <tfoot>
                    <tr className="bg-[#FFF9EC] dark:bg-slate-800/90 border-t-2 border-[#EAE0C8] dark:border-slate-700 font-bold text-sm text-slate-900 dark:text-white">
                      <td colSpan={3} className="py-3 px-4">
                        {isBn
                          ? `ফিল্টারকৃত মোট (${formatNumber(filteredCodOrders.length, true)}টি অর্ডার)`
                          : `Filtered Total (${filteredCodOrders.length} orders)`}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-[#0F766E] dark:text-teal-400">
                        {formatTaka(filteredTotals.subtotal, isBn)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {formatTaka(filteredTotals.delivery, isBn)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {formatTaka(filteredTotals.total, isBn)}
                      </td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Mobile Stacked Cards (< md, 360px safe, zero horizontal overflow) */}
              <div className="md:hidden divide-y divide-[#EAE0C8] dark:divide-slate-800">
                {paginatedCodOrders.map((order) => {
                  const fin = getOrderFinancials(order);
                  const loc = formatDeduplicatedLocation(order);
                  const isPending = isOrderPendingPayment(order);
                  const pendingDays = isPending ? getPendingAgeDays(order.createdAt, todayKey) : 0;

                  return (
                    <div key={order.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <ClickableOrderId
                            orderId={order.id}
                            className="text-xs font-bold text-[#0F766E] dark:text-teal-400"
                          />
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {formatAbsoluteDateTime(order.createdAt, isBn)}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {renderStatusBadge(order)}
                          {isPending && (
                            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                              {formatAgeBadge(pendingDays)}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Product */}
                      <div>{renderProductCell(order)}</div>

                      {/* Customer & Deduplicated Location */}
                      <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5 bg-[#FFF9EC]/60 dark:bg-slate-800/50 rounded-xl p-2.5 border border-[#EAE0C8]/70 dark:border-slate-800">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {order.customerName || order.deliveryName || '—'}
                          </span>
                          <span className="tabular-nums text-slate-600 dark:text-slate-400">
                            {order.customerMobile || order.deliveryMobile || '—'}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-400">
                          {loc.districtLabel}
                          {loc.addressLine ? ` · ${loc.addressLine}` : ''}
                        </p>
                      </div>

                      {/* Amount Breakdown + Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="text-xs space-y-0.5">
                          <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                            {isBn ? 'পণ্য:' : 'Product:'} {formatTaka(fin.subtotal, isBn)} ·{' '}
                            {isBn ? 'ডেলিভারি:' : 'Delivery:'} {formatTaka(fin.delivery, isBn)}
                          </p>
                          <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                            {isBn ? 'সর্বমোট বিল:' : 'Total:'} {formatTaka(fin.total, isBn)}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenOrderDetails ? onOpenOrderDetails(order) : setSelectedOrder(order)
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{isBn ? 'বিস্তারিত' : 'Details'}</span>
                          </button>
                          {isPending && canManage && onUpdateOrderStatus && (
                            <button
                              type="button"
                              onClick={() => setConfirmCollectOrder(order)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-semibold cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{isBn ? 'আদায়' : 'Collect'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Mobile Filtered Totals Footer */}
                <div className="p-4 bg-[#FFF9EC] dark:bg-slate-800/80 space-y-1 text-xs">
                  <p className="font-bold text-slate-900 dark:text-white">
                    {isBn
                      ? `ফিল্টারকৃত মোট (${formatNumber(filteredCodOrders.length, true)}টি অর্ডার)`
                      : `Filtered Total (${filteredCodOrders.length} orders)`}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                    <span className="text-slate-600 dark:text-slate-300">
                      {isBn ? 'পণ্যের মূল্য:' : 'Product:'}{' '}
                      <strong className="text-[#0F766E] dark:text-teal-400">
                        {formatTaka(filteredTotals.subtotal, isBn)}
                      </strong>
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {isBn ? 'ডেলিভারি:' : 'Delivery:'}{' '}
                      <strong>{formatTaka(filteredTotals.delivery, isBn)}</strong>
                    </span>
                    <span className="text-slate-900 dark:text-white font-bold">
                      {isBn ? 'মোট:' : 'Total:'} {formatTaka(filteredTotals.total, isBn)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Pagination Controls */}
              <div className="px-4 py-3 border-t border-[#EAE0C8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <span>
                    {isBn
                      ? `${formatNumber(startIndex, true)}–${formatNumber(endIndex, true)} / মোট ${formatNumber(filteredCodOrders.length, true)}টি`
                      : `${startIndex}–${endIndex} of ${filteredCodOrders.length}`}
                  </span>
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    aria-label={isBn ? 'প্রতি পৃষ্ঠায় সারি' : 'Rows per page'}
                    className="px-2 py-1 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <option value={10}>{isBn ? '১০ / পৃষ্ঠা' : '10 / page'}</option>
                    <option value={25}>{isBn ? '২৫ / পৃষ্ঠা' : '25 / page'}</option>
                    <option value={50}>{isBn ? '৫০ / পৃষ্ঠা' : '50 / page'}</option>
                  </select>
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="p-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 hover:border-[#0F766E] cursor-pointer"
                      aria-label={isBn ? 'পূর্ববর্তী পৃষ্ঠা' : 'Previous page'}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-2.5 font-semibold text-slate-800 dark:text-slate-200">
                      {isBn
                        ? `পৃষ্ঠা ${formatNumber(safePage, true)} / ${formatNumber(totalPages, true)}`
                        : `Page ${safePage} / ${totalPages}`}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="p-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 hover:border-[#0F766E] cursor-pointer"
                      aria-label={isBn ? 'পরবর্তী পৃষ্ঠা' : 'Next page'}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {/* ====================================================================
       * SECTION 2 (CONDITIONAL): অগ্রিম ও ডিজিটাল পেমেন্ট
       * Rendered ONLY when non-COD / advance payment records actually exist.
       * Never mixes advance paid amounts into COD pending totals.
       * ================================================================== */}
      {allNonCodOrdersCount > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              {isBn ? 'অগ্রিম ও ডিজিটাল পেমেন্ট' : 'Advance & Digital Payments'}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setNonCodMethodFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  nonCodMethodFilter === 'all'
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {isBn ? 'সকল' : 'All'}
              </button>
              {nonCodMethods.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setNonCodMethodFilter(m)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    nonCodMethodFilter === m
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
            {filteredNonCodOrders.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {isBn ? 'এই ফিল্টারে কোনো ডিজিটাল পেমেন্ট নেই।' : 'No digital payments match this filter.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">
                      <th className="py-3 px-4">{isBn ? 'অর্ডার ও তারিখ' : 'Order & Date'}</th>
                      <th className="py-3 px-4">{isBn ? 'ক্রেতা' : 'Customer'}</th>
                      <th className="py-3 px-4">{isBn ? 'মাধ্যম ও ট্রানজেকশন' : 'Method & TrxID'}</th>
                      <th className="py-3 px-4 text-right">{isBn ? 'অগ্রিম' : 'Advance'}</th>
                      <th className="py-3 px-4 text-right">{isBn ? 'বাকি' : 'Due'}</th>
                      <th className="py-3 px-4">{isBn ? 'অবস্থা' : 'Status'}</th>
                      <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                    {filteredNonCodOrders.map((o) => {
                      const fin = getOrderFinancials(o);
                      const isVerified = o.paymentStatus === 'Paid' || o.paymentStatus === 'Verified';
                      return (
                        <tr key={o.id} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <ClickableOrderId
                              orderId={o.id}
                              className="text-xs font-bold text-[#0F766E] dark:text-teal-400"
                            />
                            <p className="text-xs text-slate-500 mt-0.5">
                              {formatAbsoluteDateTime(o.createdAt, isBn)}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {o.customerName || o.deliveryName || '—'}
                            </p>
                            <p className="text-xs text-slate-500">
                              {o.customerMobile || o.deliveryMobile || '—'}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-800 dark:text-slate-100">
                              {normalizePaymentMethodLabel(o.paymentMethod)}
                            </p>
                            {o.transactionId && (
                              <p className="text-xs font-mono text-slate-500">{o.transactionId}</p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                            {formatTaka(fin.paidAmount, isBn)}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                            {formatTaka(fin.codDue, isBn)}
                          </td>
                          <td className="py-3 px-4">{renderStatusBadge(o)}</td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedOrder(o)}
                                className="p-2 rounded-lg border border-[#EAE0C8] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#0F766E] hover:text-[#0F766E] cursor-pointer"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {!isVerified && canManage && (
                                <button
                                  type="button"
                                  onClick={() => onVerifyPayment(o.id)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-semibold cursor-pointer"
                                >
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                  <span>{isBn ? 'যাচাই' : 'Verify'}</span>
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
            )}
          </div>
        </section>
      )}

      {/* ====================================================================
       * Collection Confirmation Modal (Fix 7)
       * ================================================================== */}
      {confirmCollectOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setConfirmCollectOrder(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 max-w-md w-full p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-center text-[#0F766E] shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {isBn ? 'টাকা আদায় নিশ্চিত করুন' : 'Confirm Payment Collection'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmCollectOrder(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#FFF9EC] dark:bg-slate-800/80 border border-[#EAE0C8] dark:border-slate-700 p-4 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400">
                  {isBn ? 'অর্ডার আইডি' : 'Order ID'}
                </span>
                <span className="font-bold text-slate-900 dark:text-white">
                  #{confirmCollectOrder.id}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400">
                  {isBn ? 'ক্রেতা' : 'Customer'}
                </span>
                <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[60%]">
                  {confirmCollectOrder.customerName || confirmCollectOrder.deliveryName || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EAE0C8] dark:border-slate-700">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {isBn ? 'আদায়যোগ্য টাকা' : 'Collectible Amount'}
                </span>
                <span className="text-lg font-bold text-[#0F766E] dark:text-teal-400 tabular-nums">
                  {formatTaka(getOrderFinancials(confirmCollectOrder).codDue, isBn)}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmCollectOrder(null)}
                className="px-4 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmCollectOrder;
                  setConfirmCollectOrder(null);
                  handleMarkCollected(target);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs sm:text-sm font-semibold cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{isBn ? 'আদায় নিশ্চিত করুন' : 'Confirm Collected'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
       * Enriched Order Payment Detail Modal (Fix 8 — zero subtitles)
       * ================================================================== */}
      {selectedOrder && (() => {
        const fin = getOrderFinancials(selectedOrder);
        const loc = formatDeduplicatedLocation(selectedOrder);
        const isPending = isOrderPendingPayment(selectedOrder);
        const isCollected = isOrderCollected(selectedOrder);
        const pendingDays = isPending ? getPendingAgeDays(selectedOrder.createdAt, todayKey) : 0;
        const audit = getCollectionAuditInfo(selectedOrder);

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4"
            onClick={() => setSelectedOrder(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 max-w-2xl w-full max-h-[90vh] flex flex-col shadow-xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header (no subtitle) */}
              <div className="px-5 py-4 bg-[#FFF9EC] dark:bg-slate-800/90 border-b border-[#EAE0C8] dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                    {isBn ? `অর্ডার #${selectedOrder.id}` : `Order #${selectedOrder.id}`}
                  </h3>
                  {renderStatusBadge(selectedOrder)}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-5 overflow-y-auto space-y-5 text-sm">
                {/* Order Metadata Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-800 p-3.5 space-y-1.5">
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-[#0F766E]" />
                      {isBn ? 'ক্রেতার তথ্য' : 'Customer'}
                    </p>
                    <p className="font-bold text-slate-900 dark:text-white">
                      {selectedOrder.customerName || selectedOrder.deliveryName || '—'}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5 tabular-nums">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {selectedOrder.customerMobile || selectedOrder.deliveryMobile || '—'}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span>
                        {loc.districtLabel}
                        {loc.addressLine ? `, ${loc.addressLine}` : ''}
                      </span>
                    </p>
                  </div>

                  <div className="rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-800 p-3.5 space-y-1.5">
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-[#0F766E]" />
                      {isBn ? 'অর্ডার ও ডেলিভারি তথ্য' : 'Order & Delivery'}
                    </p>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        {isBn ? 'অর্ডারের তারিখ' : 'Order Date'}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {formatAbsoluteDateTime(selectedOrder.createdAt, isBn)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        {isBn ? 'ডেলিভারি অবস্থা' : 'Delivery Status'}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {formatOrderDeliveryStatus(selectedOrder.orderStatus, isBn)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        {isBn ? 'পেমেন্ট মাধ্যম' : 'Method'}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {normalizePaymentMethodLabel(selectedOrder.paymentMethod)}
                      </span>
                    </div>
                    {isPending && (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          {isBn ? 'আদায় বাকি সময়' : 'Pending Age'}
                        </span>
                        <span className="font-semibold text-amber-700 dark:text-amber-400">
                          {formatAgeBadge(pendingDays)}
                        </span>
                      </div>
                    )}
                    {selectedOrder.courierName && (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          {isBn ? 'কুরিয়ার' : 'Courier'}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {selectedOrder.courierName}
                        </span>
                      </div>
                    )}
                    {selectedOrder.trackingNumber && (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          {isBn ? 'ট্র্যাকিং নম্বর' : 'Tracking'}
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">
                          {selectedOrder.trackingNumber}
                        </span>
                      </div>
                    )}
                    {selectedOrder.transactionId && (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">TrxID</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">
                          {selectedOrder.transactionId}
                        </span>
                      </div>
                    )}
                    {selectedOrder.senderMobileNumber && (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          {isBn ? 'প্রেরকের নম্বর' : 'Sender Mobile'}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {selectedOrder.senderMobileNumber}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Collection Audit (shown once collected when data exists) */}
                {isCollected && (audit.collectedAt || audit.collectedBy) && (
                  <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/60 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    {audit.collectedAt && (
                      <div>
                        <span className="text-emerald-800 dark:text-emerald-300 font-semibold">
                          {isBn ? 'আদায়ের তারিখ:' : 'Collected At:'}
                        </span>{' '}
                        <span className="font-bold text-slate-900 dark:text-white">
                          {formatAbsoluteDateTime(audit.collectedAt, isBn)}
                        </span>
                      </div>
                    )}
                    {audit.collectedBy && (
                      <div>
                        <span className="text-emerald-800 dark:text-emerald-300 font-semibold">
                          {isBn ? 'আদায়কারী:' : 'Collected By:'}
                        </span>{' '}
                        <span className="font-bold text-slate-900 dark:text-white">
                          {audit.collectedBy}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Product List with Quantities, Sizes & Unit Prices */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {isBn ? 'পণ্যের তালিকা' : 'Ordered Products'}
                  </h4>
                  <div className="divide-y divide-[#EAE0C8] dark:divide-slate-800 rounded-xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
                    {(selectedOrder.items || []).map((item, idx) => {
                      const qty = Number(item.quantity || 1);
                      const unitPrice = Number(item.price || 0);
                      const lineTotal = Number(item.total || unitPrice * qty);
                      const liveProduct = findLiveProduct(item);
                      const title = item.productName || item.name || (isBn ? 'পণ্য' : 'Product');

                      return (
                        <div
                          key={`${item.productId || idx}-${idx}`}
                          className="p-3 flex items-center justify-between gap-3 bg-white dark:bg-slate-900"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <PaymentProductThumb
                              item={item}
                              liveProduct={liveProduct}
                              sizeClassName="w-11 h-11 rounded-lg"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {title}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                <span>
                                  {isBn ? `পরিমাণ: ${formatNumber(qty, true)}টি` : `Qty: ${qty}`}
                                </span>
                                {item.selectedSize && (
                                  <span>
                                    {isBn ? `সাইজ: ${item.selectedSize}` : `Size: ${item.selectedSize}`}
                                  </span>
                                )}
                                {item.selectedColor && (
                                  <span>
                                    {isBn ? `রঙ: ${item.selectedColor}` : `Color: ${item.selectedColor}`}
                                  </span>
                                )}
                                <span>
                                  {isBn
                                    ? `একক মূল্য: ${formatTaka(unitPrice, true)}`
                                    : `Unit: ${formatTaka(unitPrice, false)}`}
                                </span>
                              </div>
                            </div>
                          </div>
                          <span className="font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                            {formatTaka(lineTotal, isBn)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Financial Breakdown */}
                <div className="rounded-xl bg-[#FFF9EC] dark:bg-slate-800/80 border border-[#EAE0C8] dark:border-slate-700 p-4 space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-400">
                      {isBn ? 'পণ্যের মূল্য (নিট)' : 'Product Subtotal (Net)'}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                      {formatTaka(fin.subtotal, isBn)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-400">
                      {isBn ? 'ডেলিভারি চার্জ' : 'Delivery Charge'}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                      {formatTaka(fin.delivery, isBn)}
                    </span>
                  </div>
                  {fin.discount > 0 && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">
                        {isBn ? 'ডিসকাউন্ট' : 'Discount'}
                      </span>
                      <span className="font-semibold text-[#0F766E] dark:text-teal-400 tabular-nums">
                        -{formatTaka(fin.discount, isBn)}
                      </span>
                    </div>
                  )}
                  {fin.paidAmount > 0 && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">
                        {isBn ? 'অগ্রিম পরিশোধ' : 'Advance Paid'}
                      </span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {formatTaka(fin.paidAmount, isBn)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-2 border-t border-[#EAE0C8] dark:border-slate-700 font-bold text-base">
                    <span className="text-slate-900 dark:text-white">
                      {isBn ? 'সর্বমোট বিল' : 'Total Bill'}
                    </span>
                    <span className="text-[#0F766E] dark:text-teal-400 tabular-nums">
                      {formatTaka(fin.total, isBn)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3.5 border-t border-[#EAE0C8] dark:border-slate-800 flex flex-wrap items-center justify-end gap-2.5 bg-white dark:bg-slate-900">
                {onOpenInvoice && (
                  <button
                    type="button"
                    onClick={() => onOpenInvoice(selectedOrder)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-[#0F766E] cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-[#0F766E]" />
                    <span>{isBn ? 'ইনভয়েস' : 'Invoice'}</span>
                  </button>
                )}
                {isPending && canManage && onUpdateOrderStatus && isCODOrder(selectedOrder) && (
                  <button
                    type="button"
                    onClick={() => setConfirmCollectOrder(selectedOrder)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs sm:text-sm font-semibold cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>{isBn ? 'আদায়' : 'Collect'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="px-4 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {isBn ? 'বন্ধ করুন' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
