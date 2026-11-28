import React, { useState, useMemo } from 'react';
import {
  CreditCard,
  CheckCircle2,
  Clock,
  Search,
  User,
  Phone,
  MapPin,
  Copy,
  Check,
  Eye,
  ShieldCheck,
  AlertCircle,
  Download,
  ShoppingBag,
  X,
  FileText,
  Truck,
  Sparkles,
  CheckCheck,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Info,
  ArrowLeft,
  Calendar,
  BarChart3,
  Package,
} from 'lucide-react';
import { Order, UserRole, StaffUser, SiteSettings } from '../../types';
import { ClickableOrderId } from '../common/ClickableOrderId';
import { OrderSourceBadge } from '../common/OrderSourceBadge';
import { useLanguage } from '../../context/LanguageContext';
import { saveSettingsToDB } from '../../lib/firebase';
import {
  patchMasterPaymentOptions,
  resolveMasterPaymentOptions,
  type MasterPaymentOptions,
} from '../../utils/paymentOptionsMaster';

interface AdminDeliveryAdvanceProps {
  orders: Order[];
  onVerifyPayment: (orderId: string) => void;
  onUpdateOrderStatus?: (
    orderId: string,
    status: any,
    courier?: string,
    tracking?: string
  ) => void;
  onOpenInvoice?: (order: Order) => void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  settings?: SiteSettings;
  onUpdateSettings?: (settings: SiteSettings) => void;
}

type AdvanceViewTab = 'all' | 'delivery' | 'full' | 'pending' | 'verified' | 'landing_settings';
type DateRangeFilter = 'all' | 'today' | 'week' | 'month';
type SortOption = 'newest' | 'amount_desc' | 'amount_asc';

const DHAKA_TZ = 'Asia/Dhaka';
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const CANONICAL_GATEWAYS = ['bKash', 'Nagad', 'Rocket', 'Bank Transfer'] as const;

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

function formatAbsoluteDateTime(isoOrDate: string | Date | undefined, isBn: boolean): string {
  if (!isoOrDate) return '—';
  const dt = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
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
    const fallback = `${d}/${m}`;
    return isBn ? toBnDigits(fallback) : fallback;
  }
}

function formatWaitDuration(isoString: string | undefined, isBn: boolean): string {
  if (!isoString) return '';
  const ts = new Date(isoString).getTime();
  if (Number.isNaN(ts)) return '';
  const diffMs = Math.max(0, Date.now() - ts);
  const totalMins = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;

  if (days > 0) {
    return isBn
      ? `${formatNumber(days, true)} দিন${hours > 0 ? ` ${formatNumber(hours, true)} ঘণ্টা` : ''}`
      : `${days}d${hours > 0 ? ` ${hours}h` : ''}`;
  }
  if (hours > 0) {
    return isBn
      ? `${formatNumber(hours, true)} ঘণ্টা${mins > 0 ? ` ${formatNumber(mins, true)} মিনিট` : ''}`
      : `${hours}h${mins > 0 ? ` ${mins}m` : ''}`;
  }
  return isBn ? `${formatNumber(Math.max(1, mins), true)} মিনিট` : `${Math.max(1, mins)}m`;
}

function normalizeGatewayName(method: string | undefined): string {
  const raw = String(method || '').trim();
  const lower = raw.toLowerCase();
  if (lower.includes('bkash')) return 'bKash';
  if (lower.includes('nagad')) return 'Nagad';
  if (lower.includes('rocket')) return 'Rocket';
  if (lower.includes('bank') || lower.includes('transfer') || lower.includes('card') || lower.includes('ssl')) {
    return 'Bank Transfer';
  }
  if (lower.includes('upay')) return 'Upay';
  return raw || 'Bank Transfer';
}

function isDeliveryAdvanceOrder(o: Order): boolean {
  if (o.paymentOptionType === 'delivery_only') return true;
  if (o.paymentMethod === 'Delivery Charge Only') return true;
  if (
    o.paymentOptionType !== 'full' &&
    o.paymentOptionType !== 'cod' &&
    o.paidAmount !== undefined &&
    o.paidAmount > 0 &&
    o.paidAmount === o.deliveryCharge &&
    o.deliveryCharge > 0
  ) {
    return true;
  }
  return false;
}

function isFullAdvanceOrder(o: Order): boolean {
  if (o.paymentOptionType === 'full') return true;
  if (o.paidAmount !== undefined && o.paidAmount >= o.totalAmount && o.totalAmount > 0) {
    return true;
  }
  if (
    o.paymentMethod !== 'Cash on Delivery' &&
    o.paymentMethod !== 'Delivery Charge Only' &&
    o.paymentOptionType !== 'delivery_only' &&
    o.paymentOptionType !== 'cod' &&
    (o.transactionId || (o.paidAmount && o.paidAmount > (o.deliveryCharge || 0)))
  ) {
    return true;
  }
  return false;
}

function isAnyAdvanceOrder(o: Order): boolean {
  return isDeliveryAdvanceOrder(o) || isFullAdvanceOrder(o);
}

function isAdvanceVerified(o: Order): boolean {
  return o.paymentStatus === 'Verified' || o.paymentStatus === 'Paid';
}

function isAdvanceFailedOrRefunded(o: Order): boolean {
  return (
    o.paymentStatus === 'Failed' ||
    o.paymentStatus === 'Refunded' ||
    o.orderStatus === 'Cancelled' ||
    o.orderStatus === 'Returned' ||
    o.orderStatus === 'Rejected' ||
    o.orderStatus === 'Fake Order'
  );
}

function isAdvancePendingVerification(o: Order): boolean {
  if (isAdvanceVerified(o) || isAdvanceFailedOrRefunded(o)) return false;
  return (
    o.paymentStatus === 'Pending Verification' ||
    o.paymentStatus === 'Pending' ||
    o.paymentStatus !== 'Verified'
  );
}

function getAdvanceAmount(o: Order): number {
  if (o.paidAmount !== undefined && o.paidAmount > 0) return Number(o.paidAmount);
  if (isDeliveryAdvanceOrder(o)) return Number(o.deliveryCharge || 0);
  return Number(o.totalAmount || 0);
}

function getAdvanceLinkedCodDue(o: Order): number {
  if (isFullAdvanceOrder(o)) return 0;
  if (o.dueAmount !== undefined) return Math.max(0, Number(o.dueAmount));
  return Math.max(0, Number(o.totalAmount || 0) - getAdvanceAmount(o));
}

function csvEscape(val: string | number | undefined | null): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/* ============================================================================
 * C1: Advance Type & Verification Split Donut Chart
 * ========================================================================== */
interface DonutSlice {
  id: 'delivery' | 'full' | 'pending' | 'failed';
  label: string;
  value: number;
  count: number;
  color: string;
}

const AdvanceSplitDonutChart: React.FC<{
  slices: DonutSlice[];
  verifiedCount: number;
  activeTab: AdvanceViewTab;
  onSelectSlice: (id: 'delivery' | 'full' | 'pending') => void;
  isBn: boolean;
}> = ({ slices, verifiedCount, activeTab, onSelectSlice, isBn }) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const nonZeroSlices = slices.filter((s) => s.value > 0);
  const totalValue = slices.reduce((sum, s) => sum + s.value, 0);
  const hasData = totalValue > 0;

  const size = 168;
  const strokeWidth = 24;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulativeFraction = 0;
  const segments = nonZeroSlices.map((s) => {
    const fraction = totalValue > 0 ? s.value / totalValue : 0;
    const dashLength = Math.max(fraction * circumference - 2, 2);
    const dashOffset = -cumulativeFraction * circumference;
    cumulativeFraction += fraction;
    return { ...s, dashLength, dashOffset };
  });

  const hoveredSlice = hoveredId ? slices.find((s) => s.id === hoveredId) : null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
          {isBn ? 'অগ্রিম ধরন ও যাচাই বিভাজন' : 'Advance Type & Verification Split'}
        </h3>
        {hasData && (
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {isBn ? 'ফিল্টার করতে অংশে ক্লিক করুন' : 'Click a slice to filter'}
          </span>
        )}
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-5">
        {/* Donut SVG (real ring even at zero) */}
        <div className="relative w-[168px] h-[168px] shrink-0">
          <svg
            viewBox={`0 0 ${size} ${size}`}
            className="w-full h-full -rotate-90"
            role="img"
            aria-label={isBn ? 'অগ্রিম ধরন ও যাচাই বিভাজন' : 'Advance Type & Verification Split'}
          >
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="currentColor"
              className="text-[#EAE0C8] dark:text-slate-800"
              strokeWidth={strokeWidth}
            />
            {segments.map((seg) => {
              const isClickable = seg.id === 'delivery' || seg.id === 'full' || seg.id === 'pending';
              const isSelected = activeTab === seg.id;
              const isHovered = hoveredId === seg.id;
              return (
                <circle
                  key={seg.id}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={isHovered || isSelected ? strokeWidth + 3 : strokeWidth}
                  strokeDasharray={`${seg.dashLength} ${circumference}`}
                  strokeDashoffset={seg.dashOffset}
                  strokeLinecap="butt"
                  className={isClickable ? 'cursor-pointer transition-all duration-150' : 'transition-all duration-150'}
                  onMouseEnter={() => setHoveredId(seg.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => {
                    if (isClickable) onSelectSlice(seg.id as 'delivery' | 'full' | 'pending');
                  }}
                />
              );
            })}
          </svg>

          {/* Center Total */}
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              {hoveredSlice
                ? hoveredSlice.label
                : isBn
                ? 'মোট অগ্রিম'
                : 'Total Advance'}
            </span>
            <span className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
              {formatTaka(hoveredSlice ? hoveredSlice.value : totalValue, isBn)}
            </span>
          </div>
        </div>

        {/* Legend + Zero State Notice */}
        <div className="flex-1 w-full space-y-2">
          {!hasData && (
            <div className="rounded-xl bg-[#FFF9EC] dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              {isBn
                ? 'এই সময়সীমায় এখনো কোনো অগ্রিম লেনদেন নেই।'
                : 'No advance transactions in this date range yet.'}
            </div>
          )}

          <div className="space-y-1.5">
            {slices.map((s) => {
              const canFilter = hasData && s.value > 0 && (s.id === 'delivery' || s.id === 'full' || s.id === 'pending');
              const isSelected = activeTab === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={!canFilter}
                  onClick={() => {
                    if (canFilter) onSelectSlice(s.id as 'delivery' | 'full' | 'pending');
                  }}
                  onMouseEnter={() => s.value > 0 && setHoveredId(s.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                    isSelected
                      ? 'bg-[#FFF9EC] dark:bg-slate-800 border border-[#0F766E]'
                      : 'border border-transparent'
                  } ${canFilter ? 'hover:bg-[#FFF9EC] dark:hover:bg-slate-800 cursor-pointer' : 'cursor-default'}`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                      {s.label}
                    </span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="text-slate-500 dark:text-slate-400">
                      {isBn ? `${formatNumber(s.count, true)}টি` : s.count}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {formatTaka(s.value, isBn)}
                    </span>
                  </span>
                </button>
              );
            })}

            {/* Verified Summary Row in Legend */}
            <div className="pt-1.5 mt-1 border-t border-[#EAE0C8]/70 dark:border-slate-800 flex items-center justify-between px-2.5 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-semibold">{isBn ? 'মোট যাচাইকৃত' : 'Total Verified'}</span>
              <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {isBn ? `${formatNumber(verifiedCount, true)}টি অর্ডার` : `${verifiedCount} orders`}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * C2: Advance Collections by Payment Gateway Bar Chart + Per-Gateway Totals List
 * ========================================================================== */
interface GatewayRow {
  gateway: string;
  filterKey: string;
  amount: number;
  count: number;
}

const AdvanceGatewayBarChart: React.FC<{
  rows: GatewayRow[];
  gatewayFilter: string;
  onSelectGateway: (filterKey: string) => void;
  isBn: boolean;
}> = ({ rows, gatewayFilter, onSelectGateway, isBn }) => {
  const maxVal = Math.max(...rows.map((r) => r.amount), 0);
  const hasData = maxVal > 0;
  const topGateway = hasData
    ? rows.reduce((best, cur) => (cur.amount > best.amount ? cur : best), rows[0]).gateway
    : null;

  // Compute clean ৳ axis ticks when data exists
  const niceMax = hasData
    ? (() => {
        const mag = Math.pow(10, Math.floor(Math.log10(Math.max(maxVal, 10))));
        return Math.ceil((maxVal * 1.1) / (mag / 2)) * (mag / 2);
      })()
    : 0;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
          {isBn ? 'গেটওয়ে অনুযায়ী অগ্রিম সংগ্রহ' : 'Advance Collections by Gateway'}
        </h3>
        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-[#0F766E] dark:text-teal-400">
          {isBn ? 'শুধু অগ্রিম' : 'Advances Only'}
        </span>
      </div>

      {!hasData && (
        <div className="mb-3 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300">
          {isBn
            ? 'এই সময়সীমায় কোনো গেটওয়ে অগ্রিম সংগ্রহ নেই।'
            : 'No advance gateway collections in this date range.'}
        </div>
      )}

      {/* Horizontal Bars (labelled zero bars when empty, real ৳ bars when populated) */}
      <div className="space-y-3">
        {rows.map((row) => {
          const pct = hasData && niceMax > 0 ? Math.max(row.amount > 0 ? 4 : 0, (row.amount / niceMax) * 100) : 0;
          const isTop = topGateway === row.gateway && row.amount > 0;
          const isSelected = gatewayFilter === row.filterKey;

          return (
            <button
              key={row.gateway}
              type="button"
              disabled={!hasData || row.amount === 0}
              onClick={() => {
                if (hasData && row.amount > 0) {
                  onSelectGateway(isSelected ? 'all' : row.filterKey);
                }
              }}
              className={`w-full text-left space-y-1 rounded-lg p-1 -m-1 transition-colors ${
                isSelected ? 'bg-[#FFF9EC] dark:bg-slate-800' : ''
              } ${hasData && row.amount > 0 ? 'hover:bg-[#FFF9EC]/70 dark:hover:bg-slate-800/60 cursor-pointer' : 'cursor-default'}`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-800 dark:text-slate-100">{row.gateway}</span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatTaka(row.amount, isBn)}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8]/80 dark:border-slate-700 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: isTop ? '#F2A007' : '#0F766E',
                  }}
                />
              </div>
            </button>
          );
        })}

        {/* ৳ X-Axis Scale when data exists */}
        {hasData && niceMax > 0 && (
          <div className="flex items-center justify-between text-[10px] font-medium text-slate-400 dark:text-slate-500 pt-1 border-t border-[#EAE0C8]/60 dark:border-slate-800 tabular-nums">
            <span>{formatTaka(0, isBn)}</span>
            <span>{formatTaka(Math.round(niceMax / 2), isBn)}</span>
            <span>{formatTaka(niceMax, isBn)}</span>
          </div>
        )}
      </div>

      {/* Per-Gateway Totals Text List (always readable, even at 0) */}
      <div className="mt-4 pt-3 border-t border-[#EAE0C8] dark:border-slate-800">
        <div className="grid grid-cols-2 gap-2">
          {rows.map((row) => (
            <div
              key={`${row.gateway}-summary`}
              className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#FFF9EC]/70 dark:bg-slate-800/60 border border-[#EAE0C8]/70 dark:border-slate-800 text-[11px]"
            >
              <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                {row.gateway}
              </span>
              <span className="tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                <span className="text-slate-400 dark:text-slate-500">
                  {isBn ? `${formatNumber(row.count, true)}টি` : row.count}
                </span>
                {' · '}
                <strong className="text-slate-900 dark:text-white">{formatTaka(row.amount, isBn)}</strong>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * C3: Daily Advance Collection Trend Chart (Verified vs Pending Verification)
 * ========================================================================== */
interface DailyAdvancePoint {
  dateKey: string;
  label: string;
  verifiedAmount: number;
  pendingAmount: number;
}

const DailyAdvanceTrendChart: React.FC<{
  data: DailyAdvancePoint[];
  rangeLabel: string;
  isBn: boolean;
}> = ({ data, rangeLabel, isBn }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
            {isBn ? 'দৈনিক অগ্রিম সংগ্রহের ধারা' : 'Daily Advance Collection Trend'}
          </h3>
          <div className="flex items-center gap-3 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#0F766E]" />
              {isBn ? 'যাচাইকৃত' : 'Verified'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#D97706]" />
              {isBn ? 'যাচাই বাকি' : 'Pending Verification'}
            </span>
          </div>
        </div>
        <div className="rounded-xl bg-[#FFF9EC] dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700 py-8 px-4 text-center text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300">
          {isBn
            ? `নির্বাচিত সময়সীমায় (${rangeLabel}) কোনো দৈনিক অগ্রিম সংগ্রহ নেই।`
            : `No daily advance collections in the selected range (${rangeLabel}).`}
        </div>
      </div>
    );
  }

  const maxDayVal = Math.max(
    ...data.map((d) => Math.max(d.verifiedAmount, d.pendingAmount)),
    100
  );
  const mag = Math.pow(10, Math.floor(Math.log10(maxDayVal)));
  const niceMax = Math.ceil((maxDayVal * 1.15) / (mag / 2)) * (mag / 2);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(niceMax * r));

  const svgWidth = 680;
  const svgHeight = 220;
  const padLeft = 72;
  const padRight = 20;
  const padTop = 24;
  const padBottom = 36;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;
  const slotW = plotW / Math.max(data.length, 1);
  const pairBarW = Math.min(20, Math.max(8, slotW * 0.28));

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
          {isBn ? 'দৈনিক অগ্রিম সংগ্রহের ধারা' : 'Daily Advance Collection Trend'}
        </h3>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {hovered ? (
            <span className="inline-flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 font-semibold">
              <span className="text-slate-800 dark:text-slate-100">{hovered.label}</span>
              <span className="text-[#0F766E] dark:text-teal-400 tabular-nums">
                {isBn ? 'যাচাইকৃত:' : 'Verified:'} {formatTaka(hovered.verifiedAmount, isBn)}
              </span>
              <span className="text-amber-700 dark:text-amber-400 tabular-nums">
                {isBn ? 'যাচাই বাকি:' : 'Pending:'} {formatTaka(hovered.pendingAmount, isBn)}
              </span>
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0F766E]" />
                {isBn ? 'যাচাইকৃত' : 'Verified'}
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#D97706]" />
                {isBn ? 'যাচাই বাকি' : 'Pending Verification'}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-slate-600 dark:text-slate-300 font-medium">
                {rangeLabel}
              </span>
            </>
          )}
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full min-w-[320px] h-auto select-none"
          role="img"
          aria-label={isBn ? 'দৈনিক অগ্রিম সংগ্রহের ধারা' : 'Daily Advance Collection Trend'}
        >
          <text
            x={padLeft - 10}
            y={14}
            textAnchor="end"
            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-semibold"
          >
            {isBn ? 'সংগ্রহ (৳)' : 'Amount (৳)'}
          </text>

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

          {data.map((d, idx) => {
            const cx = padLeft + slotW * idx + slotW / 2;
            const vH = d.verifiedAmount > 0 ? Math.max(3, (d.verifiedAmount / niceMax) * plotH) : 0;
            const pH = d.pendingAmount > 0 ? Math.max(3, (d.pendingAmount / niceMax) * plotH) : 0;
            const showDate =
              data.length <= 8 || idx === 0 || idx === data.length - 1 || idx % Math.ceil(data.length / 6) === 0;

            return (
              <g
                key={d.dateKey}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <rect
                  x={padLeft + slotW * idx}
                  y={padTop}
                  width={slotW}
                  height={plotH + padBottom}
                  fill="transparent"
                />
                {/* Verified bar (Deep Teal) */}
                {vH > 0 && (
                  <rect
                    x={cx - pairBarW - 1.5}
                    y={padTop + plotH - vH}
                    width={pairBarW}
                    height={vH}
                    rx={4}
                    fill="#0F766E"
                    fillOpacity={hoveredIdx === idx ? 1 : 0.9}
                  />
                )}
                {/* Pending Verification bar (Muted Amber) */}
                {pH > 0 && (
                  <rect
                    x={cx + 1.5}
                    y={padTop + plotH - pH}
                    width={pairBarW}
                    height={pH}
                    rx={4}
                    fill="#D97706"
                    fillOpacity={hoveredIdx === idx ? 1 : 0.9}
                  />
                )}
                {showDate && (
                  <text
                    x={cx}
                    y={padTop + plotH + 19}
                    textAnchor="middle"
                    className="fill-slate-700 dark:fill-slate-300 text-[10.5px] font-semibold"
                  >
                    {d.label}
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
 * Main AdminDeliveryAdvance Component
 * ========================================================================== */
export const AdminDeliveryAdvance: React.FC<AdminDeliveryAdvanceProps> = ({
  orders,
  onVerifyPayment,
  onOpenInvoice,
  settings,
  onUpdateSettings,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const [activeTab, setActiveTab] = useState<AdvanceViewTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [gatewayFilter, setGatewayFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [chartsOpen, setChartsOpen] = useState<boolean>(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const masterPaymentOptions = useMemo(
    () => resolveMasterPaymentOptions(settings),
    [settings]
  );

  const handleToggleMasterPaymentOption = async (
    key: keyof MasterPaymentOptions,
    checked: boolean
  ) => {
    const baseSettings = settings || ({} as SiteSettings);
    const updated = patchMasterPaymentOptions(baseSettings, { [key]: checked });
    if (onUpdateSettings) {
      await Promise.resolve(onUpdateSettings(updated));
    } else {
      await saveSettingsToDB(updated);
    }
  };

  const safeOrders = useMemo(() => (Array.isArray(orders) ? orders : []), [orders]);

  // All advance orders across all dates (used to distinguish true empty state vs filtered empty state)
  const allAdvanceOrders = useMemo(
    () => safeOrders.filter((o) => isAnyAdvanceOrder(o)),
    [safeOrders]
  );

  // Freshness timestamp: latest updatedAt / paymentVerifiedAt / createdAt across orders, or current render time
  const lastUpdatedText = useMemo(() => {
    let latestTs = 0;
    allAdvanceOrders.forEach((o) => {
      [o.paymentVerifiedAt, o.updatedAt, o.createdAt].forEach((iso) => {
        if (!iso) return;
        const t = new Date(iso).getTime();
        if (!Number.isNaN(t) && t > latestTs) latestTs = t;
      });
    });
    const refDate = latestTs > 0 ? new Date(latestTs) : new Date();
    return formatAbsoluteDateTime(refDate, isBn);
  }, [allAdvanceOrders, isBn]);

  // Date-scoped advance orders (drives KPI cards, charts, and ledger consistently — Fix 9)
  const dateScopedOrders = useMemo(() => {
    if (dateFilter === 'all') return allAdvanceOrders;

    const todayKey = getDhakaDateKey(new Date());
    const [ty, tm, td] = todayKey.split('-').map(Number);

    let minKey = '';
    if (dateFilter === 'today') {
      minKey = todayKey;
    } else if (dateFilter === 'week') {
      minKey = new Date(Date.UTC(ty, tm - 1, td - 6)).toISOString().slice(0, 10);
    } else if (dateFilter === 'month') {
      minKey = `${ty}-${String(tm).padStart(2, '0')}-01`;
    }

    return allAdvanceOrders.filter((o) => {
      const k = getDhakaDateKey(o.createdAt);
      if (!k) return false;
      return k >= minKey && k <= todayKey;
    });
  }, [allAdvanceOrders, dateFilter]);

  const dateRangeLabel = useMemo(() => {
    if (dateFilter === 'today') return isBn ? 'আজ' : 'Today';
    if (dateFilter === 'week') return isBn ? 'বিগত ৭ দিন' : 'Past 7 Days';
    if (dateFilter === 'month') return isBn ? 'এই মাস' : 'This Month';
    return isBn ? 'সব তারিখ' : 'All Dates';
  }, [dateFilter, isBn]);

  // Categorized lists within selected date range
  const deliveryAdvanceOrders = useMemo(
    () => dateScopedOrders.filter(isDeliveryAdvanceOrder),
    [dateScopedOrders]
  );
  const fullAdvanceOrders = useMemo(
    () => dateScopedOrders.filter(isFullAdvanceOrder),
    [dateScopedOrders]
  );
  const verifiedOrders = useMemo(
    () => dateScopedOrders.filter(isAdvanceVerified),
    [dateScopedOrders]
  );
  const pendingOrders = useMemo(
    () => dateScopedOrders.filter(isAdvancePendingVerification),
    [dateScopedOrders]
  );
  const failedOrders = useMemo(
    () => dateScopedOrders.filter(isAdvanceFailedOrRefunded),
    [dateScopedOrders]
  );

  // Scoped financial KPIs
  const metrics = useMemo(() => {
    const verifiedDeliveryOrders = deliveryAdvanceOrders.filter(isAdvanceVerified);
    const verifiedFullOrders = fullAdvanceOrders.filter(isAdvanceVerified);

    const verifiedDeliveryTotal = verifiedDeliveryOrders.reduce(
      (sum, o) => sum + getAdvanceAmount(o),
      0
    );
    const verifiedFullTotal = verifiedFullOrders.reduce(
      (sum, o) => sum + getAdvanceAmount(o),
      0
    );
    const combinedVerifiedTotal = verifiedDeliveryTotal + verifiedFullTotal;

    const pendingTotal = pendingOrders.reduce((sum, o) => sum + getAdvanceAmount(o), 0);
    const failedTotal = failedOrders.reduce((sum, o) => sum + getAdvanceAmount(o), 0);

    // COD Due strictly on advance-linked (delivery advance) orders — never store-wide COD
    const advanceLinkedCodDue = deliveryAdvanceOrders
      .filter((o) => !isAdvanceFailedOrRefunded(o))
      .reduce((sum, o) => sum + getAdvanceLinkedCodDue(o), 0);

    // Oldest pending order for pending-age display
    let oldestPending: Order | null = null;
    let oldestTs = Infinity;
    pendingOrders.forEach((o) => {
      const ts = o.createdAt ? new Date(o.createdAt).getTime() : NaN;
      if (!Number.isNaN(ts) && ts < oldestTs) {
        oldestTs = ts;
        oldestPending = o;
      }
    });

    return {
      verifiedDeliveryCount: verifiedDeliveryOrders.length,
      verifiedDeliveryTotal,
      verifiedFullCount: verifiedFullOrders.length,
      verifiedFullTotal,
      combinedVerifiedTotal,
      verifiedCount: verifiedOrders.length,
      pendingTotal,
      pendingCount: pendingOrders.length,
      failedTotal,
      failedCount: failedOrders.length,
      advanceLinkedCodDue,
      oldestPending,
    };
  }, [deliveryAdvanceOrders, fullAdvanceOrders, verifiedOrders, pendingOrders, failedOrders]);

  // Charts Data (C1 Donut, C2 Gateway Bars + Totals, C3 Daily Trend)
  const analytics = useMemo(() => {
    const donutSlices: DonutSlice[] = [
      {
        id: 'delivery',
        label: isBn ? 'ডেলিভারি অগ্রিম' : 'Delivery Advance',
        value: metrics.verifiedDeliveryTotal,
        count: metrics.verifiedDeliveryCount,
        color: '#0F766E',
      },
      {
        id: 'full',
        label: isBn ? 'সম্পূর্ণ অগ্রিম (১০০%)' : 'Full Advance (100%)',
        value: metrics.verifiedFullTotal,
        count: metrics.verifiedFullCount,
        color: '#15803D',
      },
      {
        id: 'pending',
        label: isBn ? 'যাচাই বাকি' : 'Pending Verification',
        value: metrics.pendingTotal,
        count: metrics.pendingCount,
        color: '#D97706',
      },
      ...(metrics.failedCount > 0
        ? [
            {
              id: 'failed' as const,
              label: isBn ? 'বাতিল / ফেরত' : 'Failed / Refunded',
              value: metrics.failedTotal,
              count: metrics.failedCount,
              color: '#BE123C',
            },
          ]
        : []),
    ];

    // C2: Canonical gateways always present (labelled zero bars when empty)
    const gwMap = new Map<string, { filterKey: string; amount: number; count: number }>();
    CANONICAL_GATEWAYS.forEach((gw) => {
      const fk = gw === 'Bank Transfer' ? 'bank' : gw.toLowerCase();
      gwMap.set(gw, { filterKey: fk, amount: 0, count: 0 });
    });

    dateScopedOrders.forEach((o) => {
      if (isAdvanceFailedOrRefunded(o)) return;
      const gw = normalizeGatewayName(o.paymentMethod);
      const fk = gw === 'Bank Transfer' ? 'bank' : gw.toLowerCase();
      const prev = gwMap.get(gw) || { filterKey: fk, amount: 0, count: 0 };
      prev.amount += getAdvanceAmount(o);
      prev.count += 1;
      gwMap.set(gw, prev);
    });

    const gatewayRows: GatewayRow[] = Array.from(gwMap.entries()).map(([gateway, val]) => ({
      gateway,
      filterKey: val.filterKey,
      amount: val.amount,
      count: val.count,
    }));

    // C3: Daily trend (Verified vs Pending Verification)
    const dailyMap = new Map<string, { verifiedAmount: number; pendingAmount: number }>();
    dateScopedOrders.forEach((o) => {
      if (isAdvanceFailedOrRefunded(o)) return;
      const dateKey = getDhakaDateKey(o.createdAt);
      if (!dateKey) return;
      const amt = getAdvanceAmount(o);
      const prev = dailyMap.get(dateKey) || { verifiedAmount: 0, pendingAmount: 0 };
      if (isAdvanceVerified(o)) {
        prev.verifiedAmount += amt;
      } else {
        prev.pendingAmount += amt;
      }
      dailyMap.set(dateKey, prev);
    });

    const dailyTrend: DailyAdvancePoint[] = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([dateKey, vals]) => ({
        dateKey,
        label: formatShortDateLabel(dateKey, isBn),
        verifiedAmount: vals.verifiedAmount,
        pendingAmount: vals.pendingAmount,
      }));

    return { donutSlices, gatewayRows, dailyTrend };
  }, [dateScopedOrders, metrics, isBn]);

  // Filtered & sorted ledger orders
  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return dateScopedOrders
      .filter((o) => {
        if (activeTab === 'delivery' && !isDeliveryAdvanceOrder(o)) return false;
        if (activeTab === 'full' && !isFullAdvanceOrder(o)) return false;
        if (activeTab === 'pending' && !isAdvancePendingVerification(o)) return false;
        if (activeTab === 'verified' && !isAdvanceVerified(o)) return false;

        if (gatewayFilter !== 'all') {
          const norm = normalizeGatewayName(o.paymentMethod).toLowerCase();
          if (gatewayFilter === 'bank') {
            if (!norm.includes('bank')) return false;
          } else if (!norm.includes(gatewayFilter.toLowerCase())) {
            return false;
          }
        }

        if (q) {
          const matches =
            (o.id || '').toLowerCase().includes(q) ||
            (o.customerName || '').toLowerCase().includes(q) ||
            (o.customerMobile || '').toLowerCase().includes(q) ||
            (o.deliveryMobile || '').toLowerCase().includes(q) ||
            (o.senderMobileNumber || '').toLowerCase().includes(q) ||
            (o.transactionId || '').toLowerCase().includes(q) ||
            (o.district || '').toLowerCase().includes(q) ||
            (o.division || '').toLowerCase().includes(q) ||
            normalizeGatewayName(o.paymentMethod).toLowerCase().includes(q);
          if (!matches) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'amount_desc') {
          return getAdvanceAmount(b) - getAdvanceAmount(a);
        }
        if (sortBy === 'amount_asc') {
          return getAdvanceAmount(a) - getAdvanceAmount(b);
        }
        return (new Date(b.createdAt || 0).getTime() || 0) - (new Date(a.createdAt || 0).getTime() || 0);
      });
  }, [dateScopedOrders, activeTab, gatewayFilter, searchQuery, sortBy]);

  const hasActiveFilters =
    (activeTab !== 'all' && activeTab !== 'landing_settings') ||
    searchQuery.trim() !== '' ||
    gatewayFilter !== 'all' ||
    dateFilter !== 'all' ||
    sortBy !== 'newest';

  const handleResetFilters = () => {
    setActiveTab('all');
    setSearchQuery('');
    setGatewayFilter('all');
    setDateFilter('all');
    setSortBy('newest');
  };

  const handleCopyText = (val: string) => {
    try {
      navigator.clipboard.writeText(val);
      setCopiedKey(val);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  };

  const handleDirectVerify = async (orderId: string) => {
    setVerifyingId(orderId);
    try {
      await onVerifyPayment(orderId);
      if (selectedOrder && selectedOrder.id === orderId) {
        const isDeliv = isDeliveryAdvanceOrder(selectedOrder);
        const paidAmt = getAdvanceAmount(selectedOrder);
        const dueAmt = isDeliv ? getAdvanceLinkedCodDue(selectedOrder) : 0;

        setSelectedOrder({
          ...selectedOrder,
          paymentStatus: 'Verified',
          paymentVerifiedAt: new Date().toISOString(),
          paidAmount: paidAmt,
          dueAmount: dueAmt,
        });
      }
    } finally {
      setVerifyingId(null);
    }
  };

  const handleExportCSV = () => {
    if (filteredOrders.length === 0) return;
    const headers = isBn
      ? [
          'অর্ডার আইডি',
          'ক্রেতার নাম',
          'মোবাইল',
          'অগ্রিম ধরন',
          'অগ্রিম পরিমাণ (৳)',
          'মোট অর্ডার বিল (৳)',
          'COD বাকি (৳)',
          'গেটওয়ে',
          'সেন্ডার নম্বর',
          'TrxID',
          'যাচাই অবস্থা',
          'যাচাইয়ের সময়',
          'অর্ডার অবস্থা',
          'ঠিকানা',
          'জেলা',
          'অর্ডারের তারিখ',
        ]
      : [
          'Order ID',
          'Customer Name',
          'Contact Mobile',
          'Advance Type',
          'Advance Paid (BDT)',
          'Total Order Amount (BDT)',
          'COD Due (BDT)',
          'Payment Gateway',
          'Sender Mobile',
          'TrxID',
          'Verification Status',
          'Verified At',
          'Order Status',
          'Address',
          'District',
          'Order Date',
        ];

    const rows = filteredOrders.map((o) => {
      const isDeliv = isDeliveryAdvanceOrder(o);
      const advancePaid = getAdvanceAmount(o);
      const due = getAdvanceLinkedCodDue(o);
      const statusLabel = isAdvanceVerified(o)
        ? isBn
          ? 'যাচাইকৃত'
          : 'Verified'
        : isAdvanceFailedOrRefunded(o)
        ? isBn
          ? 'বাতিল / ফেরত'
          : 'Failed / Refunded'
        : isBn
        ? 'যাচাই বাকি'
        : 'Pending Verification';

      return [
        o.id,
        o.customerName || '',
        o.customerMobile || o.deliveryMobile || '',
        isDeliv
          ? isBn
            ? 'ডেলিভারি অগ্রিম'
            : 'Delivery Advance'
          : isBn
          ? 'সম্পূর্ণ অগ্রিম (১০০%)'
          : 'Full Advance (100%)',
        advancePaid,
        o.totalAmount,
        due,
        normalizeGatewayName(o.paymentMethod),
        o.senderMobileNumber || '',
        o.transactionId || '',
        statusLabel,
        o.paymentVerifiedAt ? formatAbsoluteDateTime(o.paymentVerifiedAt, isBn) : isBn ? 'অযাচাইকৃত' : 'Unverified',
        o.orderStatus,
        o.fullAddress || '',
        o.district || '',
        formatAbsoluteDateTime(o.createdAt, isBn),
      ]
        .map(csvEscape)
        .join(',');
    });

    const csv = '\uFEFF' + [headers.map(csvEscape).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kenax-advance-payments-ledger-${getDhakaDateKey(new Date()) || 'export'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderStatusBadge = (o: Order) => {
    if (isAdvanceVerified(o)) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{isBn ? 'যাচাইকৃত' : 'Verified'}</span>
        </span>
      );
    }
    if (isAdvanceFailedOrRefunded(o)) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-[#BE123C] border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800 whitespace-nowrap">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{isBn ? 'বাতিল / ফেরত' : 'Failed / Refunded'}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600" />
        <span>{isBn ? 'যাচাই বাকি' : 'Pending Verification'}</span>
      </span>
    );
  };

  const renderGatewayBadge = (method: string | undefined) => {
    const label = normalizeGatewayName(method);
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#FFF9EC] dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-[#EAE0C8] dark:border-slate-700 whitespace-nowrap">
        {label}
      </span>
    );
  };

  // Consistent rule across ALL 5 filter pills (E): show count ONLY when > 0
  const filterPills: { key: Exclude<AdvanceViewTab, 'landing_settings'>; label: string; count: number }[] = [
    { key: 'all', label: isBn ? 'সকল অগ্রিম' : 'All Advance', count: dateScopedOrders.length },
    { key: 'delivery', label: isBn ? 'ডেলিভারি অগ্রিম' : 'Delivery Advance', count: deliveryAdvanceOrders.length },
    { key: 'full', label: isBn ? 'সম্পূর্ণ অগ্রিম (১০০%)' : 'Full Advance (100%)', count: fullAdvanceOrders.length },
    { key: 'pending', label: isBn ? 'যাচাই বাকি' : 'Pending Verification', count: pendingOrders.length },
    { key: 'verified', label: isBn ? 'যাচাইকৃত' : 'Verified', count: verifiedOrders.length },
  ];

  const ledgerHeaders = [
    isBn ? 'অর্ডার' : 'Order',
    isBn ? 'ক্রেতা' : 'Customer',
    'TrxID',
    isBn ? 'পরিমাণ' : 'Amount',
    isBn ? 'গেটওয়ে' : 'Gateway',
    isBn ? 'ধরন' : 'Type',
    isBn ? 'অবস্থা' : 'Status',
    isBn ? 'অ্যাকশন' : 'Actions',
  ];

  const exportDisabled = filteredOrders.length === 0;
  const exportDisabledHint = isBn
    ? 'কোনো রেকর্ড না থাকায় এক্সপোর্ট বন্ধ আছে'
    : 'Disabled because there are no records to export';

  const isLandingSettings = activeTab === 'landing_settings';

  return (
    <div className="bg-[#FFF9EC] dark:bg-slate-950/60 rounded-3xl border border-[#EAE0C8] dark:border-slate-800 p-3 sm:p-5 space-y-5 min-w-0 max-w-full overflow-x-hidden">
      {/* ====================================================================
       * TOP HEADER BANNER — SOLID Deep Teal #0F766E (no gradient, no LIVE badge, no subtitle)
       * Landing Page Payment Settings moved here from filter-pill row
       * ================================================================== */}
      <div className="bg-[#0F766E] rounded-2xl p-4 sm:p-6 text-white">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <CreditCard className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-white truncate">
                {isBn ? 'অগ্রিম পেমেন্ট' : 'Advance Payment'}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Landing Page Payment Settings (moved here — unchanged destination & behavior) */}
            <button
              type="button"
              onClick={() => setActiveTab(isLandingSettings ? 'all' : 'landing_settings')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 border ${
                isLandingSettings
                  ? 'bg-white text-[#0F766E] border-white'
                  : 'bg-white/10 hover:bg-white/20 text-white border-white/25'
              }`}
            >
              {isLandingSettings ? (
                <>
                  <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                  <span>{isBn ? 'অগ্রিম লেজারে ফিরুন' : 'Back to Advance Ledger'}</span>
                </>
              ) : (
                <>
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                  <span>{isBn ? 'পেমেন্ট অপশন সেটিংস' : 'Payment Option Settings'}</span>
                </>
              )}
            </button>

            {/* Export Ledger (CSV) with explicit disabled tooltip & hint */}
            {!isLandingSettings && (
              <div className="inline-flex flex-col items-start sm:items-end">
                <button
                  type="button"
                  onClick={handleExportCSV}
                  disabled={exportDisabled}
                  title={exportDisabled ? exportDisabledHint : isBn ? 'লেজার CSV ডাউনলোড করুন' : 'Export Ledger (CSV)'}
                  aria-describedby={exportDisabled ? 'advance-export-disabled-hint' : undefined}
                  className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors border border-white/25 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>{isBn ? 'লেজার এক্সপোর্ট (CSV)' : 'Export Ledger (CSV)'}</span>
                </button>
                {exportDisabled && (
                  <span
                    id="advance-export-disabled-hint"
                    className="mt-1 text-[10px] text-white/80"
                  >
                    {exportDisabledHint}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ====================================================================
       * UNIFIED PAYMENT OPTION SETTINGS VIEW (bound to single master SiteSettings)
       * ================================================================== */}
      {isLandingSettings ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-6 space-y-4 max-w-4xl">
          <div className="border-b border-[#EAE0C8] dark:border-slate-800 pb-3.5 space-y-1.5">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              {isBn ? 'পেমেন্ট অপশন সেটিংস' : 'Payment Option Settings'}
            </h2>
            <p className="text-xs font-medium text-[#0F766E] dark:text-teal-300">
              {isBn
                ? 'এই সেটিংস চেকআউট ও ল্যান্ডিং পেজ — দুটোতেই প্রযোজ্য।'
                : 'These settings apply to both Checkout and Landing Pages.'}
            </p>
          </div>

          <div className="space-y-3">
            {/* Option 1: Cash on Delivery */}
            <label className="flex items-start justify-between gap-4 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/40 dark:bg-slate-800/40 hover:border-[#0F766E] transition-colors cursor-pointer">
              <div className="space-y-1 min-w-0">
                <span className="text-sm font-bold text-slate-900 dark:text-white block">
                  {isBn ? '১. ক্যাশ অন ডেলিভারি' : '1. Cash on Delivery'}
                </span>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {isBn
                    ? 'ক্রেতা পার্সেল হাতে পেয়ে ডেলিভারি রাইডারের কাছে সম্পূর্ণ টাকা পরিশোধ করবেন।'
                    : 'Customer pays 100% of the order amount upon doorstep parcel delivery.'}
                </p>
              </div>
              <input
                type="checkbox"
                checked={masterPaymentOptions.enableCod}
                onChange={(e) => {
                  handleToggleMasterPaymentOption('enableCod', e.target.checked);
                }}
                className="w-5 h-5 rounded accent-[#0F766E] mt-0.5 cursor-pointer shrink-0"
              />
            </label>

            {/* Option 2: Delivery Charge Advance Only */}
            <label className="flex items-start justify-between gap-4 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/40 dark:bg-slate-800/40 hover:border-[#0F766E] transition-colors cursor-pointer">
              <div className="space-y-1 min-w-0">
                <span className="text-sm font-bold text-slate-900 dark:text-white block">
                  {isBn ? '২. শুধু ডেলিভারি চার্জ অগ্রিম' : '2. Delivery Charge Advance Only'}
                </span>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {isBn
                    ? 'ক্রেতা শুধু ডেলিভারি চার্জ অগ্রিম পরিশোধ করবেন এবং পণ্যের মূল্য ডেলিভারির সময় দেবেন।'
                    : 'Customer pays only the delivery fee in advance, with product cost due upon delivery.'}
                </p>
              </div>
              <input
                type="checkbox"
                checked={masterPaymentOptions.enableDeliveryOnlyPayment}
                onChange={(e) => {
                  handleToggleMasterPaymentOption('enableDeliveryOnlyPayment', e.target.checked);
                }}
                className="w-5 h-5 rounded accent-[#0F766E] mt-0.5 cursor-pointer shrink-0"
              />
            </label>

            {/* Option 3: Full Advance Payment (100%) */}
            <label className="flex items-start justify-between gap-4 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/40 dark:bg-slate-800/40 hover:border-[#0F766E] transition-colors cursor-pointer">
              <div className="space-y-1 min-w-0">
                <span className="text-sm font-bold text-slate-900 dark:text-white block">
                  {isBn ? '৩. সম্পূর্ণ অগ্রিম পেমেন্ট (১০০%)' : '3. Full Advance Payment (100%)'}
                </span>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {isBn
                    ? 'ক্রেতা সক্রিয় পেমেন্ট গেটওয়ের মাধ্যমে মোট টাকার ১০০% অগ্রিম পরিশোধ করবেন।'
                    : 'Customer pays 100% total amount in advance using configured payment gateways.'}
                </p>
              </div>
              <input
                type="checkbox"
                checked={masterPaymentOptions.enableFullPayment}
                onChange={(e) => {
                  handleToggleMasterPaymentOption('enableFullPayment', e.target.checked);
                }}
                className="w-5 h-5 rounded accent-[#0F766E] mt-0.5 cursor-pointer shrink-0"
              />
            </label>
          </div>
        </div>
      ) : (
        <>
          {/* Freshness Line + Visible Date-Range Scope Bar (Fix 9) */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 px-1">
            <div className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
              <Calendar className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
              <span>
                {isBn ? `সময়সীমা: ${dateRangeLabel}` : `Range: ${dateRangeLabel}`}
              </span>
            </div>
            <div className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                {isBn
                  ? `সর্বশেষ হালনাগাদ: ${lastUpdatedText}`
                  : `Last updated: ${lastUpdatedText}`}
              </span>
            </div>
          </div>

          {/* ================================================================
           * 4 KPI SUMMARY CARDS (always rendered, zero subtitles, no purple, no duplicate zeros)
           * ============================================================== */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {/* Card 1: Total Verified Advance — SOLID Deep Teal #0F766E, no duplicate Confirmed badge */}
            <div className="p-4 sm:p-5 rounded-2xl bg-[#0F766E] text-white flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white/90 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-white/90 shrink-0" />
                  <span>{isBn ? 'মোট যাচাইকৃত অগ্রিম' : 'Total Verified Advance'}</span>
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <p className="text-2xl sm:text-3xl font-bold tracking-tight text-white tabular-nums">
                  {formatTaka(metrics.combinedVerifiedTotal, isBn)}
                </p>
                <span className="text-xs font-semibold text-white/85 tabular-nums">
                  · {isBn ? `${formatNumber(metrics.verifiedCount, true)}টি অর্ডার` : `${metrics.verifiedCount} orders`}
                </span>
              </div>
            </div>

            {/* Card 2: Delivery Advance — explicit scope label for advance-linked COD due (no purple!) */}
            <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-[#0F766E] shrink-0" />
                    <span>{isBn ? 'ডেলিভারি অগ্রিম' : 'Delivery Advance'}</span>
                  </span>
                  {deliveryAdvanceOrders.length > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-400 border border-[#EAE0C8] dark:border-slate-700 tabular-nums">
                      {isBn
                        ? `${formatNumber(deliveryAdvanceOrders.length, true)}টি অর্ডার`
                        : `${deliveryAdvanceOrders.length} orders`}
                    </span>
                  )}
                </div>
                <p className="mt-3 text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatTaka(metrics.verifiedDeliveryTotal, isBn)}
                </p>
              </div>
              <div className="mt-3 pt-2.5 border-t border-[#EAE0C8]/70 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">
                  {isBn ? 'অগ্রিম-সংযুক্ত অর্ডারে COD বাকি' : 'COD Due on Advance Orders'}
                </span>
                <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums shrink-0">
                  {formatTaka(metrics.advanceLinkedCodDue, isBn)}
                </span>
              </div>
            </div>

            {/* Card 3: Full Advance (100%) — NO contradictory "Courier Collection ৳0 Due (Paid)" footer (Fix 1) */}
            <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#0F766E] shrink-0" />
                    <span>{isBn ? 'সম্পূর্ণ অগ্রিম (১০০%)' : 'Full Advance (100%)'}</span>
                  </span>
                  {fullAdvanceOrders.length > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 tabular-nums">
                      {isBn
                        ? `${formatNumber(fullAdvanceOrders.length, true)}টি অর্ডার`
                        : `${fullAdvanceOrders.length} orders`}
                    </span>
                  )}
                </div>
                <p
                  className={`mt-3 text-2xl sm:text-3xl font-bold tabular-nums ${
                    metrics.verifiedFullTotal > 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatTaka(metrics.verifiedFullTotal, isBn)}
                </p>
              </div>
              {metrics.verifiedFullCount > 0 && (
                <div className="mt-3 pt-2.5 border-t border-[#EAE0C8]/70 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>{isBn ? 'যাচাইকৃত সম্পূর্ণ অগ্রিম' : 'Verified Full Advance'}</span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {isBn
                      ? `${formatNumber(metrics.verifiedFullCount, true)}টি অর্ডার`
                      : `${metrics.verifiedFullCount} orders`}
                  </span>
                </div>
              )}
            </div>

            {/* Card 4: Pending Verification — "Action Required" ONLY when pending > 0 (Fix 2); no ↗ arrow (Fix 4); pending age when > 0 */}
            <div
              className={`p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border flex flex-col justify-between ${
                metrics.pendingCount > 0
                  ? 'border-[#F2A007]/60 dark:border-amber-700'
                  : 'border-[#EAE0C8] dark:border-slate-800'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>{isBn ? 'যাচাই বাকি' : 'Pending Verification'}</span>
                  </span>
                  {metrics.pendingCount > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 tabular-nums">
                      {isBn
                        ? `${formatNumber(metrics.pendingCount, true)}টি বাকি`
                        : `${metrics.pendingCount} awaiting`}
                    </span>
                  )}
                </div>
                <p
                  className={`mt-3 text-2xl sm:text-3xl font-bold tabular-nums ${
                    metrics.pendingTotal > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatTaka(metrics.pendingTotal, isBn)}
                </p>

                {/* Pending-age display ONLY when pending items exist (B) */}
                {metrics.oldestPending && (
                  <p className="mt-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    {isBn
                      ? `সবচেয়ে পুরোনো: ${formatAbsoluteDateTime(metrics.oldestPending.createdAt, true)} (${formatWaitDuration(metrics.oldestPending.createdAt, true)})`
                      : `Oldest: ${formatAbsoluteDateTime(metrics.oldestPending.createdAt, false)} (${formatWaitDuration(metrics.oldestPending.createdAt, false)})`}
                  </p>
                )}
              </div>

              <div className="mt-3 pt-2.5 border-t border-[#EAE0C8]/70 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                {metrics.pendingCount > 0 ? (
                  <span className="font-semibold text-amber-800 dark:text-amber-300">
                    {isBn ? 'পদক্ষেপ প্রয়োজন' : 'Action Required'}
                  </span>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('pending')}
                  className="text-[#0F766E] dark:text-teal-400 font-bold hover:underline cursor-pointer"
                >
                  {isBn ? 'যাচাই বাকি ফিল্টার' : 'Filter Pending'}
                </button>
              </div>
            </div>
          </div>

          {/* ================================================================
           * COLLAPSIBLE ANALYTICS SECTION (C1 Donut, C2 Gateway Bars + List, C3 Daily Trend)
           * ============================================================== */}
          <div className="bg-white/70 dark:bg-slate-900/60 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setChartsOpen((v) => !v)}
              className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-[#FFF9EC]/60 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <BarChart3 className="w-4 h-4 text-[#0F766E] shrink-0" />
                <span>{isBn ? 'অগ্রিম পেমেন্ট বিশ্লেষণ' : 'Advance Payment Analytics'}</span>
              </span>
              {chartsOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
              )}
            </button>

            {chartsOpen && (
              <div className="p-4 sm:p-5 pt-1 space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* C1: Donut */}
                  <AdvanceSplitDonutChart
                    slices={analytics.donutSlices}
                    verifiedCount={metrics.verifiedCount}
                    activeTab={activeTab}
                    onSelectSlice={(id) => setActiveTab((prev) => (prev === id ? 'all' : id))}
                    isBn={isBn}
                  />

                  {/* C2: Gateway Bar Chart + Per-Gateway Totals List */}
                  <AdvanceGatewayBarChart
                    rows={analytics.gatewayRows}
                    gatewayFilter={gatewayFilter}
                    onSelectGateway={(fk) => setGatewayFilter(fk)}
                    isBn={isBn}
                  />
                </div>

                {/* C3: Daily Advance Collection Trend */}
                <DailyAdvanceTrendChart
                  data={analytics.dailyTrend}
                  rangeLabel={dateRangeLabel}
                  isBn={isBn}
                />
              </div>
            )}
          </div>

          {/* Downstream-effect factual note (verified directly in handleVerifyPayment) */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 px-4 py-2.5 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Info className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
            <span>
              {isBn
                ? 'অগ্রিম যাচাই করলে অর্ডারের পেমেন্ট অবস্থা যাচাইকৃত হয়, অবশিষ্ট COD বাকি হালনাগাদ হয়, অডিট লগ সংরক্ষিত হয় এবং কাস্টমারকে হোয়াটসঅ্যাপ নোটিফিকেশন পাঠানো হয়।'
                : 'Verifying an advance marks payment as Verified, updates the order’s remaining COD due, logs the audit entry, and sends a WhatsApp notification to the customer.'}
            </span>
          </div>

          {/* ================================================================
           * FILTER BAR + LEDGER TABLE (always rendered WITH headers — Fix 10)
           * ============================================================== */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
            {/* Filter Controls */}
            <div className="p-4 sm:p-5 border-b border-[#EAE0C8] dark:border-slate-800 space-y-3.5">
              {/* 5 Filter Pills + Single Record Count + Reset Filters (Fix 8) */}
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {filterPills.map((pill) => {
                    const isActive = activeTab === pill.key;
                    return (
                      <button
                        key={pill.key}
                        type="button"
                        onClick={() => setActiveTab(pill.key)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                          isActive
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]'
                        }`}
                      >
                        <span>{pill.label}</span>
                        {pill.count > 0 && (
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                              isActive
                                ? 'bg-white/20 text-white'
                                : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {formatNumber(pill.count, isBn)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#0F766E]/40 text-[#0F766E] dark:text-teal-400 font-semibold hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isBn ? 'সব ফিল্টার মুছুন' : 'Clear All Filters'}</span>
                    </button>
                  )}

                  {/* Single result count */}
                  <span className="text-slate-600 dark:text-slate-400 font-medium tabular-nums">
                    {isBn
                      ? `${formatNumber(filteredOrders.length, true)}টি রেকর্ড দেখানো হচ্ছে`
                      : `${filteredOrders.length} records shown`}
                  </span>
                </div>
              </div>

              {/* Search + Gateway / Date / Sort Dropdowns */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
                <div className="lg:col-span-5 relative min-w-0">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      isBn
                        ? 'অর্ডার আইডি, নাম, ফোন বা TrxID খুঁজুন'
                        : 'Search order ID, name, phone or TrxID'
                    }
                    className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label={isBn ? 'অনুসন্ধান মুছুন' : 'Clear search'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={gatewayFilter}
                    onChange={(e) => setGatewayFilter(e.target.value)}
                    aria-label={isBn ? 'পেমেন্ট গেটওয়ে ফিল্টার' : 'Payment gateway filter'}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E] cursor-pointer"
                  >
                    <option value="all">{isBn ? 'সকল পেমেন্ট গেটওয়ে' : 'All Payment Gateways'}</option>
                    <option value="bkash">bKash</option>
                    <option value="nagad">Nagad</option>
                    <option value="rocket">Rocket</option>
                    <option value="bank">Bank Transfer</option>
                  </select>

                  <select
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value as DateRangeFilter)}
                    aria-label={isBn ? 'তারিখের সময়সীমা' : 'Date range'}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E] cursor-pointer"
                  >
                    <option value="all">{isBn ? 'সব তারিখ' : 'All Dates'}</option>
                    <option value="today">{isBn ? 'আজ' : 'Today'}</option>
                    <option value="week">{isBn ? 'বিগত ৭ দিন' : 'Past 7 Days'}</option>
                    <option value="month">{isBn ? 'এই মাস' : 'This Month'}</option>
                  </select>

                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    aria-label={isBn ? 'সাজানোর ধরন' : 'Sort order'}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E] cursor-pointer"
                  >
                    <option value="newest">{isBn ? 'নতুন আগে' : 'Newest First'}</option>
                    <option value="amount_desc">{isBn ? 'বেশি পরিমাণ আগে' : 'Highest Amount'}</option>
                    <option value="amount_asc">{isBn ? 'কম পরিমাণ আগে' : 'Lowest Amount'}</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Desktop Ledger Table — ALWAYS rendered WITH its 8 column headers (Fix 10) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">
                    <th className="py-3 px-4">{ledgerHeaders[0]}</th>
                    <th className="py-3 px-4">{ledgerHeaders[1]}</th>
                    <th className="py-3 px-4">{ledgerHeaders[2]}</th>
                    <th className="py-3 px-4 text-right">{ledgerHeaders[3]}</th>
                    <th className="py-3 px-4">{ledgerHeaders[4]}</th>
                    <th className="py-3 px-4">{ledgerHeaders[5]}</th>
                    <th className="py-3 px-4">{ledgerHeaders[6]}</th>
                    <th className="py-3 px-4 text-right">{ledgerHeaders[7]}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                  {allAdvanceOrders.length === 0 ? (
                    /* Fix 3: Default empty state (no advance records exist at all) */
                    <tr>
                      <td colSpan={8} className="py-12 px-6 text-center">
                        <div className="max-w-xl mx-auto space-y-2">
                          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                            {isBn
                              ? 'এখনো কোনো অগ্রিম পেমেন্ট রেকর্ড নেই।'
                              : 'No advance payment records yet.'}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            {isBn
                              ? 'কাস্টমার চেকআউট বা ল্যান্ডিং পেজে ডেলিভারি অগ্রিম অথবা সম্পূর্ণ অগ্রিম বেছে নিয়ে bKash, Nagad, Rocket বা Bank Transfer-এ সেন্ডার নম্বর ও TrxID জমা দিলে রেকর্ড এখানে তৈরি হয়; এরপর স্টাফ TrxID মিলিয়ে যাচাই করুন বাটনে অনুমোদন করেন।'
                              : 'Records appear here when customers choose Delivery Advance or Full Advance at checkout or on a product landing page and submit their sender mobile and TrxID; staff then review the TrxID and click Verify to approve.'}
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : filteredOrders.length === 0 ? (
                    /* Fix 3: Filtered empty state (filters/search active, no match) */
                    <tr>
                      <td colSpan={8} className="py-12 px-6 text-center">
                        <div className="max-w-md mx-auto space-y-3">
                          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                            {isBn
                              ? 'বর্তমান ফিল্টার বা অনুসন্ধানে কোনো অগ্রিম পেমেন্ট পাওয়া যায়নি।'
                              : 'No advance payment records match your current filters.'}
                          </p>
                          {hasActiveFilters && (
                            <button
                              type="button"
                              onClick={handleResetFilters}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-semibold transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{isBn ? 'সব ফিল্টার মুছুন' : 'Clear All Filters'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((o) => {
                      const isVerified = isAdvanceVerified(o);
                      const isFailed = isAdvanceFailedOrRefunded(o);
                      const isFull = isFullAdvanceOrder(o);
                      const advanceAmt = getAdvanceAmount(o);
                      const dueAmt = getAdvanceLinkedCodDue(o);

                      return (
                        <tr
                          key={o.id}
                          onClick={() => setSelectedOrder(o)}
                          className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                        >
                          {/* Order */}
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <ClickableOrderId
                                orderId={o.id}
                                className="text-xs font-bold text-[#0F766E] dark:text-teal-400"
                              />
                              <OrderSourceBadge order={o} compact />
                            </div>
                            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              {formatAbsoluteDateTime(o.createdAt, isBn)}
                            </p>
                          </td>

                          {/* Customer */}
                          <td className="py-3.5 px-4 align-top max-w-[200px]">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              {o.customerName || o.deliveryName || '—'}
                            </p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                              {o.customerMobile || o.deliveryMobile || '—'}
                            </p>
                            {(o.district || o.division) && (
                              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                {o.district || o.division}
                              </p>
                            )}
                          </td>

                          {/* TrxID */}
                          <td
                            className="py-3.5 px-4 align-top whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {o.transactionId || '—'}
                              </span>
                              {o.transactionId && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyText(o.transactionId!)}
                                  title={isBn ? 'TrxID কপি করুন' : 'Copy TrxID'}
                                  className="text-slate-400 hover:text-[#0F766E] cursor-pointer p-0.5"
                                >
                                  {copiedKey === o.transactionId ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                              {isBn ? 'সেন্ডার:' : 'Sender:'} {o.senderMobileNumber || o.customerMobile || '—'}
                            </p>
                          </td>

                          {/* Amount (dark slate / Deep Teal / muted green — NEVER purple) */}
                          <td className="py-3.5 px-4 align-top text-right whitespace-nowrap tabular-nums">
                            <p
                              className={`font-bold text-sm ${
                                isVerified
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-[#0F766E] dark:text-teal-400'
                              }`}
                            >
                              {formatTaka(advanceAmt, isBn)}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {isBn ? 'মোট:' : 'Total:'} {formatTaka(o.totalAmount, isBn)}
                            </p>
                            {!isFull && dueAmt > 0 && (
                              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                {isBn ? 'COD বাকি:' : 'COD Due:'} {formatTaka(dueAmt, isBn)}
                              </p>
                            )}
                          </td>

                          {/* Gateway */}
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            {renderGatewayBadge(o.paymentMethod)}
                          </td>

                          {/* Type */}
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FFF9EC] dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700">
                              {isFull
                                ? isBn
                                  ? 'সম্পূর্ণ অগ্রিম (১০০%)'
                                  : 'Full Advance (100%)'
                                : isBn
                                ? 'ডেলিভারি অগ্রিম'
                                : 'Delivery Advance'}
                            </span>
                          </td>

                          {/* Status */}
                          <td className="py-3.5 px-4 align-top whitespace-nowrap">
                            {renderStatusBadge(o)}
                            {isVerified && o.paymentVerifiedAt && (
                              <p className="text-[10px] text-slate-400 mt-1">
                                {formatAbsoluteDateTime(o.paymentVerifiedAt, isBn)}
                              </p>
                            )}
                          </td>

                          {/* Actions */}
                          <td
                            className="py-3.5 px-4 align-top text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {!isVerified && !isFailed && (
                                <button
                                  type="button"
                                  disabled={verifyingId === o.id}
                                  onClick={() => handleDirectVerify(o.id)}
                                  className="px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0B5D56] text-white font-semibold text-xs transition-colors cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>
                                    {verifyingId === o.id
                                      ? isBn
                                        ? 'যাচাই হচ্ছে...'
                                        : 'Verifying...'
                                      : isBn
                                      ? 'যাচাই করুন'
                                      : 'Verify'}
                                  </span>
                                </button>
                              )}
                              {isVerified && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                                  <CheckCheck className="w-3.5 h-3.5" />
                                  <span>{isBn ? 'অনুমোদিত' : 'Approved'}</span>
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setSelectedOrder(o)}
                                title={isBn ? 'বিস্তারিত দেখুন' : 'View details'}
                                className="p-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-[#0F766E] hover:text-[#0F766E] cursor-pointer"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile View (< md, 360px safe, zero horizontal page overflow) */}
            <div className="md:hidden">
              {allAdvanceOrders.length === 0 ? (
                <div>
                  {/* Compact scrollable column headers so headers remain present even when empty on mobile */}
                  <div className="overflow-x-auto bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 px-3 py-2.5">
                    <div className="flex items-center gap-4 text-[11px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {ledgerHeaders.map((h) => (
                        <span key={h}>{h}</span>
                      ))}
                    </div>
                  </div>
                  <div className="p-6 text-center space-y-2">
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      {isBn
                        ? 'এখনো কোনো অগ্রিম পেমেন্ট রেকর্ড নেই।'
                        : 'No advance payment records yet.'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {isBn
                        ? 'কাস্টমার চেকআউট বা ল্যান্ডিং পেজে ডেলিভারি অগ্রিম অথবা সম্পূর্ণ অগ্রিম বেছে নিয়ে bKash, Nagad, Rocket বা Bank Transfer-এ সেন্ডার নম্বর ও TrxID জমা দিলে রেকর্ড এখানে তৈরি হয়; এরপর স্টাফ TrxID মিলিয়ে যাচাই করুন বাটনে অনুমোদন করেন।'
                        : 'Records appear here when customers choose Delivery Advance or Full Advance at checkout or on a product landing page and submit their sender mobile and TrxID; staff then review the TrxID and click Verify to approve.'}
                    </p>
                  </div>
                </div>
              ) : filteredOrders.length === 0 ? (
                <div className="p-6 text-center space-y-3">
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {isBn
                      ? 'বর্তমান ফিল্টার বা অনুসন্ধানে কোনো অগ্রিম পেমেন্ট পাওয়া যায়নি।'
                      : 'No advance payment records match your current filters.'}
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isBn ? 'সব ফিল্টার মুছুন' : 'Clear All Filters'}</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#EAE0C8] dark:divide-slate-800">
                  {filteredOrders.map((o) => {
                    const isVerified = isAdvanceVerified(o);
                    const isFailed = isAdvanceFailedOrRefunded(o);
                    const isFull = isFullAdvanceOrder(o);
                    const advanceAmt = getAdvanceAmount(o);
                    const dueAmt = getAdvanceLinkedCodDue(o);

                    return (
                      <div
                        key={o.id}
                        onClick={() => setSelectedOrder(o)}
                        className="p-4 space-y-3 cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <ClickableOrderId
                                orderId={o.id}
                                className="text-xs font-bold text-[#0F766E] dark:text-teal-400"
                              />
                              <OrderSourceBadge order={o} compact />
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {formatAbsoluteDateTime(o.createdAt, isBn)}
                            </p>
                          </div>
                          {renderStatusBadge(o)}
                        </div>

                        <div className="flex items-start justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 dark:text-white truncate">
                              {o.customerName || o.deliveryName || '—'}
                            </p>
                            <p className="text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                              {o.customerMobile || o.deliveryMobile || '—'}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {isFull
                                ? isBn
                                  ? 'সম্পূর্ণ অগ্রিম (১০০%)'
                                  : 'Full Advance (100%)'
                                : isBn
                                ? 'ডেলিভারি অগ্রিম'
                                : 'Delivery Advance'}
                            </p>
                          </div>

                          <div className="text-right shrink-0 tabular-nums">
                            <p
                              className={`text-sm font-bold ${
                                isVerified
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-[#0F766E] dark:text-teal-400'
                              }`}
                            >
                              {formatTaka(advanceAmt, isBn)}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {isBn ? 'মোট:' : 'Total:'} {formatTaka(o.totalAmount, isBn)}
                            </p>
                            {!isFull && dueAmt > 0 && (
                              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                {isBn ? 'COD বাকি:' : 'COD Due:'} {formatTaka(dueAmt, isBn)}
                              </p>
                            )}
                          </div>
                        </div>

                        <div
                          className="p-2.5 rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="min-w-0">
                            {renderGatewayBadge(o.paymentMethod)}
                            <p className="font-mono font-bold text-slate-800 dark:text-slate-100 mt-1 truncate">
                              TrxID: {o.transactionId || '—'}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {o.transactionId && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(o.transactionId!)}
                                className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                                aria-label={isBn ? 'TrxID কপি করুন' : 'Copy TrxID'}
                              >
                                {copiedKey === o.transactionId ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                            {!isVerified && !isFailed && (
                              <button
                                type="button"
                                disabled={verifyingId === o.id}
                                onClick={() => handleDirectVerify(o.id)}
                                className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
                              >
                                {verifyingId === o.id
                                  ? '...'
                                  : isBn
                                  ? 'যাচাই করুন'
                                  : 'Verify'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* ====================================================================
       * ORDER & ADVANCE DETAIL MODAL (Bangla-first, zero subtitles, no purple)
       * ================================================================== */}
      {selectedOrder && (() => {
        const isVerified = isAdvanceVerified(selectedOrder);
        const isFailed = isAdvanceFailedOrRefunded(selectedOrder);
        const isFull = isFullAdvanceOrder(selectedOrder);
        const advanceAmt = getAdvanceAmount(selectedOrder);
        const dueAmt = getAdvanceLinkedCodDue(selectedOrder);
        const gwLabel = normalizeGatewayName(selectedOrder.paymentMethod);

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4"
            onClick={() => setSelectedOrder(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-xl overflow-hidden border border-[#EAE0C8] dark:border-slate-800"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header — SOLID Deep Teal #0F766E, no subtitle */}
              <div className="bg-[#0F766E] text-white px-5 py-4 flex items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h3 className="text-base sm:text-lg font-bold text-white truncate">
                    {isBn ? `অগ্রিম পেমেন্ট #${selectedOrder.id}` : `Advance Payment #${selectedOrder.id}`}
                  </h3>
                  <span className="text-xs px-2 py-0.5 rounded-md bg-white/15 text-white font-semibold">
                    {isFull
                      ? isBn
                        ? 'সম্পূর্ণ অগ্রিম (১০০%)'
                        : 'Full Advance (100%)'
                      : isBn
                      ? 'ডেলিভারি অগ্রিম'
                      : 'Delivery Advance'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-5 overflow-y-auto space-y-5 text-sm">
                {/* Verification Status Banner */}
                <div
                  className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    isVerified
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                      : isFailed
                      ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-[#BE123C] dark:text-rose-200'
                      : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {isVerified ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    ) : isFailed ? (
                      <AlertCircle className="w-5 h-5 text-[#BE123C] shrink-0 mt-0.5" />
                    ) : (
                      <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold">
                        {isVerified
                          ? isBn
                            ? 'অগ্রিম পেমেন্ট যাচাইকৃত'
                            : 'Advance Payment Verified'
                          : isFailed
                          ? isBn
                            ? 'অর্ডার বাতিল / ফেরত'
                            : 'Order Cancelled / Refunded'
                          : isBn
                          ? 'TrxID যাচাই বাকি'
                          : 'TrxID Verification Pending'}
                      </p>
                      <p className="text-xs opacity-90">
                        {isVerified && selectedOrder.paymentVerifiedAt
                          ? isBn
                            ? `যাচাইয়ের সময়: ${formatAbsoluteDateTime(selectedOrder.paymentVerifiedAt, true)}`
                            : `Verified at: ${formatAbsoluteDateTime(selectedOrder.paymentVerifiedAt, false)}`
                          : isBn
                          ? `জমাকৃত TrxID: ${selectedOrder.transactionId || 'নেই'}`
                          : `Submitted TrxID: ${selectedOrder.transactionId || 'None'}`}
                      </p>
                    </div>
                  </div>

                  {!isVerified && !isFailed && (
                    <button
                      type="button"
                      disabled={verifyingId === selectedOrder.id}
                      onClick={() => handleDirectVerify(selectedOrder.id)}
                      className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-semibold shrink-0 cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Check className="w-4 h-4" />
                      <span>
                        {verifyingId === selectedOrder.id
                          ? isBn
                            ? 'যাচাই হচ্ছে...'
                            : 'Verifying...'
                          : isBn
                          ? 'যাচাই ও অনুমোদন করুন'
                          : 'Verify & Approve'}
                      </span>
                    </button>
                  )}
                </div>

                {/* Financial Breakdown (No purple!) */}
                <div className={`grid gap-2.5 ${isFull ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'}`}>
                  <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 text-center">
                    <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                      {isBn ? 'অগ্রিম পরিমাণ' : 'Advance Paid'}
                    </span>
                    <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                      {formatTaka(advanceAmt, isBn)}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-center">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      {isBn ? 'মোট অর্ডার বিল' : 'Order Total'}
                    </span>
                    <p className="text-lg font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                      {formatTaka(selectedOrder.totalAmount, isBn)}
                    </p>
                  </div>

                  {!isFull && (
                    <div className="p-3.5 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-center">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        {isBn ? 'ডেলিভারিতে COD বাকি' : 'COD Due on Delivery'}
                      </span>
                      <p className="text-lg font-bold text-[#0F766E] dark:text-teal-400 mt-1 tabular-nums">
                        {formatTaka(dueAmt, isBn)}
                      </p>
                    </div>
                  )}
                </div>

                {/* Gateway, Sender & TrxID Card */}
                <div className="p-4 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/80 border border-[#EAE0C8] dark:border-slate-700 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#EAE0C8] dark:border-slate-700">
                    <span className="font-semibold text-slate-600 dark:text-slate-400">
                      {isBn ? 'পেমেন্ট গেটওয়ে' : 'Payment Gateway'}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">{gwLabel}</span>
                  </div>

                  <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700">
                    <div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                        {isBn ? 'সেন্ডার মোবাইল নম্বর' : 'Sender Mobile'}
                      </span>
                      <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                        {selectedOrder.senderMobileNumber || selectedOrder.customerMobile || '—'}
                      </span>
                    </div>
                    {(selectedOrder.senderMobileNumber || selectedOrder.customerMobile) && (
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyText(selectedOrder.senderMobileNumber || selectedOrder.customerMobile!)
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-[#0F766E] dark:text-teal-400 font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === (selectedOrder.senderMobileNumber || selectedOrder.customerMobile) ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>{isBn ? 'কপি' : 'Copy'}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700">
                    <div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                        TrxID
                      </span>
                      <span className="font-mono font-bold text-sm text-[#0F766E] dark:text-teal-400">
                        {selectedOrder.transactionId || '—'}
                      </span>
                    </div>
                    {selectedOrder.transactionId && (
                      <button
                        type="button"
                        onClick={() => handleCopyText(selectedOrder.transactionId!)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0B5D56] text-white font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === selectedOrder.transactionId ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>{isBn ? 'TrxID কপি' : 'Copy TrxID'}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Customer Info */}
                <div className="rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">
                      {isBn ? 'ক্রেতার নাম' : 'Customer Name'}
                    </span>
                    <p className="font-bold text-slate-900 dark:text-white mt-0.5 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{selectedOrder.customerName || '—'}</span>
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">
                      {isBn ? 'মোবাইল নম্বর' : 'Mobile'}
                    </span>
                    <p className="font-bold text-slate-900 dark:text-white mt-0.5 flex items-center gap-1.5 tabular-nums">
                      <Phone className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{selectedOrder.customerMobile || selectedOrder.deliveryMobile || '—'}</span>
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">
                      {isBn ? 'অর্ডারের তারিখ' : 'Order Date'}
                    </span>
                    <p className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                      {formatAbsoluteDateTime(selectedOrder.createdAt, isBn)}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">
                      {isBn ? 'এলাকা / জেলা' : 'District'}
                    </span>
                    <p className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        {[selectedOrder.district, selectedOrder.division]
                          .filter(Boolean)
                          .filter((v, i, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i)
                          .join(', ') || '—'}
                      </span>
                    </p>
                  </div>
                  {selectedOrder.fullAddress && (
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 dark:text-slate-400 block">
                        {isBn ? 'সম্পূর্ণ ঠিকানা' : 'Full Address'}
                      </span>
                      <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                        {selectedOrder.fullAddress}
                      </p>
                    </div>
                  )}
                </div>

                {/* Ordered Items */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <ShoppingBag className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>
                      {isBn
                        ? `অর্ডারকৃত পণ্য (${formatNumber(selectedOrder.items?.length || 0, true)}টি)`
                        : `Ordered Items (${selectedOrder.items?.length || 0})`}
                    </span>
                  </h4>
                  <div className="divide-y divide-[#EAE0C8] dark:divide-slate-800 rounded-xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
                    {(selectedOrder.items || []).map((item, idx) => (
                      <div key={idx} className="p-3 flex items-center justify-between gap-3 text-xs bg-white dark:bg-slate-900">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {item.productImage ? (
                            <img
                              src={item.productImage}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-lg object-cover border border-[#EAE0C8] dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-center shrink-0">
                              <Package className="w-4 h-4 text-[#0F766E]" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              {item.productName || item.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {isBn
                                ? `পরিমাণ: ${formatNumber(item.quantity, true)}টি · একক মূল্য: ${formatTaka(item.price, true)}`
                                : `Qty: ${item.quantity} · Unit: ${formatTaka(item.price, false)}`}
                            </p>
                          </div>
                        </div>
                        <span className="font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                          {formatTaka(item.total, isBn)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3.5 border-t border-[#EAE0C8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900">
                <div>
                  {onOpenInvoice && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenInvoice(selectedOrder);
                        setSelectedOrder(null);
                      }}
                      className="px-3.5 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC] dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#0F766E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{isBn ? 'ইনভয়েস দেখুন' : 'View Invoice'}</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="px-4 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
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
